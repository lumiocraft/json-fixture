import assert from "node:assert/strict";
import { test } from "node:test";

import { applyQuery, matchesFilter, parseQuery } from "../src/query.js";

const rows = [
  { id: 1, title: "Hello world", views: 12, authorId: 1, nested: { tag: "a" } },
  { id: 2, title: "Second post", views: 3, authorId: 1, nested: { tag: "b" } },
  { id: 3, title: "Gadget review", views: 47, authorId: 2, nested: { tag: "a" } },
];

function query(search) {
  return parseQuery(new URLSearchParams(search));
}

test("an unprefixed key is an equality filter", () => {
  const parsed = query("authorId=1");
  assert.deepEqual(parsed.filters, [{ field: "authorId", operator: "eq", value: "1" }]);
  assert.equal(applyQuery(rows, parsed).rows.length, 2);
});

test("operator suffixes filter the way they are named", () => {
  assert.equal(applyQuery(rows, query("views_gt=10")).rows.length, 2);
  assert.equal(applyQuery(rows, query("views_lte=3")).rows.length, 1);
  assert.equal(applyQuery(rows, query("title_like=gadget")).rows.length, 1);
  assert.equal(applyQuery(rows, query("authorId_in=2,3")).rows.length, 1);
  assert.equal(applyQuery(rows, query("title_ne=Hello world")).rows.length, 2);
  assert.equal(applyQuery(rows, query("views_exists=true")).rows.length, 3);
  assert.equal(applyQuery(rows, query("missing_exists=true")).rows.length, 0);
});

test("dot paths reach into nested objects", () => {
  assert.equal(applyQuery(rows, query("nested.tag=a")).rows.length, 2);
});

test("sort is stable and honours order", () => {
  assert.deepEqual(applyQuery(rows, query("_sort=views")).rows.map((row) => row.id), [2, 1, 3]);
  assert.deepEqual(applyQuery(rows, query("_sort=views&_order=desc")).rows.map((row) => row.id), [3, 1, 2]);
  assert.deepEqual(applyQuery(rows, query("_sort=authorId&_order=desc")).rows.map((row) => row.id), [3, 1, 2]);
});

test("pagination keeps the total and slices the page", () => {
  const result = applyQuery(rows, query("_limit=2&_page=2&_sort=id"));
  assert.equal(result.total, 3);
  assert.deepEqual(result.rows.map((row) => row.id), [3]);
});

test("_fields projects only the requested keys", () => {
  const result = applyQuery(rows, query("_fields=id,title&_limit=1&_sort=id"));
  assert.deepEqual(result.rows, [{ id: 1, title: "Hello world" }]);
});

test("_q searches string and number values, case insensitively", () => {
  assert.equal(applyQuery(rows, query("_q=GADGET")).rows.length, 1);
  assert.equal(applyQuery(rows, query("_q=47")).rows.length, 1);
  assert.equal(applyQuery(rows, query("_q=nothing")).rows.length, 0);
});

test("unknown underscore keys are ignored, not treated as filters", () => {
  assert.equal(parseQuery(new URLSearchParams("_nonsense=1")).filters.length, 0);
});

test("matchesFilter handles a missing field without throwing", () => {
  assert.equal(matchesFilter({}, { field: "nope", operator: "eq", value: "x" }), false);
  assert.equal(matchesFilter({}, { field: "nope", operator: "exists", value: "false" }), true);
});

import { applyQuery as applyQ2, parseQuery as parseQ2 } from "../src/query.js";
import assert2 from "node:assert/strict";
import { test as test2 } from "node:test";

test2("bad paging values are rejected instead of silently ignored", () => {
  for (const q of ["_limit=abc", "_limit=-1", "_page=0", "_page=1.5", "_limit="]) {
    assert2.throws(() => parseQ2(new URLSearchParams(q)), /must be a whole number/);
  }
});

test2("missing values sort last in both directions, and array fields match any element", () => {
  const rows = [{ id: 1, v: null }, { id: 2, v: 5 }, { id: 3, v: 9, tags: ["a", "b"] }];
  const asc = applyQ2(rows, parseQ2(new URLSearchParams("_sort=v")));
  const desc = applyQ2(rows, parseQ2(new URLSearchParams("_sort=v&_order=desc")));
  assert2.deepEqual(asc.rows.map((r) => r.id), [2, 3, 1]);
  assert2.deepEqual(desc.rows.map((r) => r.id), [3, 2, 1]);
  assert2.deepEqual(applyQ2(rows, parseQ2(new URLSearchParams("tags=b"))).rows.map((r) => r.id), [3]);
});
