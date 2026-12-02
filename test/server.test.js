import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "../src/server.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(fs.readFileSync(path.join(here, "fixture.json"), "utf8"));

let server;
let base;

before(async () => {
  server = createServer(fixture, {});
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => {
    server.closeAllConnections?.();
    server.close(resolve);
  });
});

const get = async (route, init) => {
  const response = await fetch(`${base}${route}`, init);
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : undefined };
};

test("the index lists collections, singletons and counts", async () => {
  const result = await get("/");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.collections, ["posts", "authors"]);
  assert.deepEqual(result.body.singletons, ["settings"]);
  assert.deepEqual(result.body.counts, { posts: 3, authors: 2 });
});

test("a collection supports filters, sort and pagination together", async () => {
  const result = await get("/posts?published=true&_sort=views&_order=desc&_limit=1");
  assert.equal(result.status, 200);
  assert.equal(result.body.length, 1);
  assert.equal(result.body[0].id, 3);
  assert.equal(result.headers.get("x-total-count"), "2");
});

test("one row by id, and a 404 for a missing id", async () => {
  assert.equal((await get("/posts/2")).body.title, "Second post");
  const missing = await get("/posts/99");
  assert.equal(missing.status, 404);
  assert.match(missing.body.error, /no posts with id 99/);
});

test("a singleton is readable and not writable", async () => {
  assert.equal((await get("/settings")).body.siteName, "Widget Weekly");
  const write = await get("/settings", { method: "PUT", body: "{}" });
  assert.equal(write.status, 405);
});

test("nested routes follow the parentId convention", async () => {
  const posts = await get("/authors/1/posts");
  assert.deepEqual(posts.body.map((row) => row.id), [1, 2]);
  const one = await get("/authors/1/posts/2");
  assert.equal(one.body.title, "Second post");
  const wrongParent = await get("/authors/2/posts/2");
  assert.equal(wrongParent.status, 404);
});

test("_embed pulls child rows into one row", async () => {
  const result = await get("/authors/2?_embed=posts");
  assert.equal(result.body.posts.length, 1);
  assert.equal(result.body.posts[0].id, 3);
});

test("POST assigns the next id, rejects a duplicate id, and validates the body", async () => {
  const created = await get("/authors", { method: "POST", body: JSON.stringify({ name: "Linus" }) });
  assert.equal(created.status, 201);
  assert.equal(created.body.id, 3);
  assert.equal(created.headers.get("location"), "/authors/3");

  const duplicate = await get("/authors", { method: "POST", body: JSON.stringify({ id: 1, name: "Dup" }) });
  assert.equal(duplicate.status, 409);

  const bad = await get("/authors", { method: "POST", body: "{not json" });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /not valid JSON/);

  const array = await get("/authors", { method: "POST", body: "[1,2]" });
  assert.equal(array.status, 400);
});

test("PUT replaces, PATCH merges, DELETE removes", async () => {
  const put = await get("/posts/1", { method: "PUT", body: JSON.stringify({ title: "Replaced" }) });
  assert.equal(put.status, 200);
  assert.equal(put.body.title, "Replaced");
  assert.equal(put.body.id, 1);

  const patch = await get("/posts/1", { method: "PATCH", body: JSON.stringify({ views: 99 }) });
  assert.equal(patch.body.title, "Replaced");
  assert.equal(patch.body.views, 99);

  const removed = await get("/posts/1", { method: "DELETE" });
  assert.equal(removed.status, 204);
  assert.equal((await get("/posts/1")).status, 404);
});

test("the OpenAPI spec is generated from the data", async () => {
  const spec = await get("/__openapi.json");
  assert.equal(spec.body.openapi, "3.0.3");
  assert.ok(spec.body.paths["/posts"]);
  assert.equal(spec.body.components.schemas.posts.properties.views.type, "number");
});

test("__reset restores the file as loaded", async () => {
  await get("/posts/3", { method: "DELETE" });
  assert.equal((await get("/posts/3")).status, 404);
  const reset = await get("/__reset", { method: "POST" });
  assert.equal(reset.body.reset, true);
  assert.equal((await get("/posts/3")).status, 200);
});

test("CORS preflight is answered and every response carries the header", async () => {
  const preflight = await get("/posts", { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
  assert.equal((await get("/posts")).headers.get("access-control-allow-origin"), "*");
});

test("--read-only refuses writes but keeps reads", async () => {
  const readOnly = createServer(fixture, { readOnly: true });
  await new Promise((resolve) => readOnly.listen(0, "127.0.0.1", resolve));
  const port = readOnly.address().port;
  try {
    const write = await fetch(`http://127.0.0.1:${port}/posts`, { method: "POST", body: JSON.stringify({ title: "no" }) });
    assert.equal(write.status, 403);
    const read = await fetch(`http://127.0.0.1:${port}/posts`);
    assert.equal(read.status, 200);
  } finally {
    await new Promise((resolve) => {
      readOnly.closeAllConnections?.();
      readOnly.close(resolve);
    });
  }
});

test("an unknown collection is a 404 that names the known ones", async () => {
  const result = await get("/nope");
  assert.equal(result.status, 404);
  assert.deepEqual(result.body.collections, ["posts", "authors"]);
});

test("PATCH cannot take another row's id", async () => {
  const created = await (await fetch(`${base}/__stats`)).json();
  const name = Object.keys(created.collections)[0];
  const rows = await (await fetch(`${base}/${name}?_limit=2`)).json();
  if (rows.length < 2 || rows[0].id === undefined) return;
  const response = await fetch(`${base}/${name}/${rows[0].id}`, { method: "PATCH", body: JSON.stringify({ id: rows[1].id }) });
  assert.equal(response.status, 409);
});
