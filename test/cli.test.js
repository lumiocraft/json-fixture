import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const binary = path.join(here, "..", "bin", "json-fixture.js");
const fixture = path.join(here, "fixture.json");

async function run(args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [binary, ...args]);
    return { status: 0, stdout, stderr };
  } catch (error) {
    return { status: error.code ?? 1, stdout: error.stdout || "", stderr: error.stderr || "" };
  }
}

test("--help prints the usage and exits 0", async () => {
  const result = await run(["--help"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /json-fixture <data\.json>/);
});

test("--version prints the version", async () => {
  const result = await run(["--version"]);
  assert.equal(result.stdout.trim(), "0.1.0");
});

test("no file exits 1", async () => {
  const result = await run([]);
  assert.equal(result.status, 1);
});

test("an unknown option exits 1", async () => {
  const result = await run([fixture, "--nope"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unknown option --nope/);
});

test("a bad port exits 1", async () => {
  const result = await run([fixture, "--port", "99999"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--port/);
});

test("a missing data file exits 2", async () => {
  const result = await run(["/tmp/definitely-not-here.json"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read/);
});

test("a JSON file that is not an object exits 2", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fixture-"));
  const file = path.join(dir, "array.json");
  fs.writeFileSync(file, "[1,2,3]");
  const result = await run([file, "--port", "0"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /JSON object/);
  fs.rmSync(dir, { recursive: true, force: true });
});
