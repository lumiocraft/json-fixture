import http from "node:http";

import { applyQuery, parseQuery } from "./query.js";
import { loadStore, resetStore } from "./store.js";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type,authorization",
  "access-control-max-age": "600",
};

function send(response, status, body, headers = {}) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    ...CORS,
    ...headers,
  });
  response.end(payload);
}

function fail(response, status, message, extra = {}) {
  send(response, status, { error: message, ...extra });
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) throw new Error("body larger than 8 MB");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("body is not valid JSON");
  }
}

function openapi(store, options) {
  const paths = {};
  const components = {};
  for (const [name, rows] of store.collections) {
    const sample = rows[0] || { id: 1 };
    const properties = {};
    for (const [field, value] of Object.entries(sample)) {
      properties[field] = { type: value === null ? "string" : typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string" };
    }
    components[name] = { type: "object", properties };
    paths[`/${name}`] = {
      get: {
        summary: `List ${name}`,
        parameters: [
          { name: "_sort", in: "query", schema: { type: "string" } },
          { name: "_order", in: "query", schema: { type: "string", enum: ["asc", "desc"] } },
          { name: "_page", in: "query", schema: { type: "integer" } },
          { name: "_limit", in: "query", schema: { type: "integer" } },
          { name: "_q", in: "query", schema: { type: "string" } },
        ],
        responses: { 200: { description: "OK", content: { "application/json": { schema: { type: "array", items: { $ref: `#/components/schemas/${name}` } } } } } },
      },
      post: {
        summary: `Create one ${name}`,
        requestBody: { required: true, content: { "application/json": { schema: { $ref: `#/components/schemas/${name}` } } } },
        responses: { 201: { description: "Created" } },
      },
    };
    paths[`/${name}/{id}`] = {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      get: { summary: `Read one ${name}`, responses: { 200: { description: "OK" }, 404: { description: "Not found" } } },
      put: { summary: `Replace one ${name}`, responses: { 200: { description: "OK" } } },
      patch: { summary: `Update one ${name}`, responses: { 200: { description: "OK" } } },
      delete: { summary: `Delete one ${name}`, responses: { 204: { description: "Deleted" } } },
    };
  }
  return {
    openapi: "3.0.3",
    info: { title: options.title || "json-fixture mock API", version: "0.1.0" },
    servers: [{ url: `http://${options.host || "127.0.0.1"}:${options.port || 4010}` }],
    paths,
    components: { schemas: components },
  };
}

export function createServer(data, options = {}) {
  const store = loadStore(data);
  const state = { requests: 0, store, options };

  const server = http.createServer(async (request, response) => {
    state.requests += 1;
    if (options.delay) await new Promise((resolve) => setTimeout(resolve, options.delay));
    const url = new URL(request.url || "/", "http://fixture.local");
    const method = request.method || "GET";

    if (method === "OPTIONS") {
      response.writeHead(204, CORS);
      return response.end();
    }

    try {
      if (url.pathname === "/__openapi.json") {
        return send(response, 200, openapi(store, { ...options, port: server.address()?.port }));
      }
      if (url.pathname === "/__stats") {
        const counts = {};
        for (const [name, rows] of store.collections) counts[name] = rows.length;
        return send(response, 200, { requests: state.requests, collections: counts });
      }
      if (url.pathname === "/__reset" && (method === "POST" || method === "DELETE")) {
        resetStore(store);
        return send(response, 200, { reset: true });
      }

      const segments = url.pathname.split("/").filter(Boolean);
      if (!segments.length) {
        const index = {};
        for (const [name, rows] of store.collections) index[name] = rows.length;
        return send(response, 200, {
          collections: [...store.collections.keys()],
          singletons: [...store.singletons.keys()],
          counts: index,
        });
      }

      const [resource, id, child, childId] = segments;

      if (store.singletons.has(resource) && segments.length === 1) {
        if (method !== "GET" && method !== "HEAD") return fail(response, 405, "this resource is read-only");
        return send(response, 200, store.singletons.get(resource));
      }

      const rows = store.collections.get(resource);
      if (!rows) return fail(response, 404, `no collection named ${resource}`, { collections: [...store.collections.keys()] });

      if (segments.length === 1) {
        if (method === "GET" || method === "HEAD") {
          const query = parseQuery(url.searchParams);
          const { rows: page, total } = applyQuery(rows, query);
          return send(response, 200, page, { "x-total-count": String(total) });
        }
        if (method === "POST") {
          if (options.readOnly) return fail(response, 403, "server started with --read-only");
          const body = await readJson(request);
          if (!body || typeof body !== "object" || Array.isArray(body)) return fail(response, 400, "expected a JSON object");
          const row = { ...body };
          if (row.id === undefined) row.id = store.nextId(resource);
          if (rows.some((existing) => String(existing.id) === String(row.id))) return fail(response, 409, `id ${row.id} already exists`);
          rows.push(row);
          return send(response, 201, row, { location: `/${resource}/${row.id}` });
        }
        return fail(response, 405, `${method} is not allowed on a collection`);
      }

      const row = rows.find((entry) => String(entry.id) === String(id));
      if (!row) return fail(response, 404, `no ${resource} with id ${id}`);

      if (child !== undefined && store.collections.has(child)) {
        const childRows = store.collections.get(child);
        const foreignKey = `${resource.replace(/s$/, "")}Id`;
        if (childId !== undefined) {
          const found = childRows.find((entry) => String(entry.id) === String(childId) && String(entry[foreignKey]) === String(id));
          if (!found) return fail(response, 404, `no ${child} ${childId} for ${resource} ${id}`);
          return send(response, 200, found);
        }
        const related = childRows.filter((entry) => String(entry[foreignKey]) === String(id));
        return send(response, 200, related, { "x-total-count": String(related.length) });
      }

      if (child !== undefined) return fail(response, 404, `no collection named ${child}`);

      if (method === "GET" || method === "HEAD") {
        const query = parseQuery(url.searchParams);
        if (query.options.embed.length) {
          const embedded = { ...row };
          for (const name of query.options.embed) {
            const childRows = store.collections.get(name);
            if (!childRows) continue;
            const foreignKey = `${resource.replace(/s$/, "")}Id`;
            embedded[name] = childRows.filter((entry) => String(entry[foreignKey]) === String(id));
          }
          return send(response, 200, embedded);
        }
        return send(response, 200, row);
      }
      if (method === "PUT" || method === "PATCH") {
        if (options.readOnly) return fail(response, 403, "server started with --read-only");
        const body = await readJson(request);
        if (!body || typeof body !== "object" || Array.isArray(body)) return fail(response, 400, "expected a JSON object");
        const index = rows.indexOf(row);
        const next = method === "PUT" ? { ...body, id: body.id ?? row.id } : { ...row, ...body };
        if (String(next.id) !== String(row.id) && rows.some((other) => other !== row && String(other.id) === String(next.id))) {
          return fail(response, 409, `id ${next.id} already exists`);
        }
        rows[index] = next;
        return send(response, 200, next);
      }
      if (method === "DELETE") {
        if (options.readOnly) return fail(response, 403, "server started with --read-only");
        rows.splice(rows.indexOf(row), 1);
        return send(response, 204);
      }
      return fail(response, 405, `${method} is not allowed here`);
    } catch (error) {
      return fail(response, 400, error.message);
    }
  });

  server.store = store;
  server.state = state;
  return server;
}
