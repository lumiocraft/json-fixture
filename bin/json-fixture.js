#!/usr/bin/env node
import fs from "node:fs";

import { createServer } from "../src/server.js";

const USAGE = `json-fixture <data.json> [options]

Serve a mock REST API from one JSON file: every top-level array is a
collection with full CRUD, filtering, sorting, pagination and search.

Usage
  json-fixture data.json [--port 4010] [--host 127.0.0.1] [--delay 0]
                         [--read-only] [--quiet]

Options
  --port <n>      port to listen on (default 4010, 0 picks a free port)
  --host <addr>   address to bind (default 127.0.0.1)
  --delay <ms>    wait this long before answering every request (default 0)
  --read-only     refuse POST, PUT, PATCH and DELETE
  --quiet         do not log requests
  --version       print the version
  --help          print this text

Routes
  GET    /                      collections and counts
  GET    /:collection           ?field=value  ?field_ne=  ?field_gt=  ?field_like=
                                ?_sort=  ?_order=  ?_page=  ?_limit=  ?_q=  ?_fields=
                                ?_embed=
  GET    /:collection/:id
  POST   /:collection
  PUT    /:collection/:id
  PATCH  /:collection/:id
  DELETE /:collection/:id
  GET    /:parent/:id/:child    child rows whose <parent>Id matches
  GET    /__openapi.json        OpenAPI 3 spec generated from the data
  GET    /__stats               request count and collection sizes
  POST   /__reset               restore the file as loaded

Exit codes
  0 stopped cleanly, 1 bad arguments, 2 the data file could not be read
`;

function parseArgs(argv) {
  const options = { file: "", port: 4010, host: "127.0.0.1", delay: 0, readOnly: false, quiet: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[index];
    };
    if (arg === "--port") options.port = Number(next());
    else if (arg === "--host") options.host = next();
    else if (arg === "--delay") options.delay = Number(next());
    else if (arg === "--read-only") options.readOnly = true;
    else if (arg === "--quiet") options.quiet = true;
    else if (arg === "--version") options.version = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("-")) throw new Error(`unknown option ${arg}`);
    else if (!options.file) options.file = arg;
  }
  return options;
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`json-fixture: ${error.message}\n\n${USAGE}`);
  process.exit(1);
}

if (options.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}
if (options.version) {
  process.stdout.write("0.1.0\n");
  process.exit(0);
}
if (!options.file) {
  process.stderr.write(`json-fixture: give a JSON file\n\n${USAGE}`);
  process.exit(1);
}
if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
  process.stderr.write("json-fixture: --port must be an integer between 0 and 65535\n");
  process.exit(1);
}

let data;
try {
  data = JSON.parse(fs.readFileSync(options.file, "utf8"));
} catch (error) {
  process.stderr.write(`json-fixture: cannot read ${options.file}: ${error.message}\n`);
  process.exit(2);
}

let server;
try {
  server = createServer(data, options);
} catch (error) {
  process.stderr.write(`json-fixture: ${error.message}\n`);
  process.exit(2);
}

server.on("request", (request, response) => {
  if (options.quiet) return;
  response.on("finish", () => {
    process.stdout.write(`${request.method} ${request.url} ${response.statusCode}\n`);
  });
});

server.listen(options.port, options.host, () => {
  const { port } = server.address();
  process.stdout.write("json-fixture 0.1.0\n");
  process.stdout.write(`file       ${options.file}\n`);
  process.stdout.write(`listening  http://${options.host}:${port}\n`);
  process.stdout.write(`collections ${[...server.store.collections.keys()].join(", ") || "(none)"}\n`);
});

const stop = () => {
  server.closeAllConnections?.();
  server.close(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
