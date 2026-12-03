# json-fixture

[![CI](https://github.com/lumiocraft/json-fixture/actions/workflows/ci.yml/badge.svg)](https://github.com/lumiocraft/json-fixture/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)](LICENSE) ![node](https://img.shields.io/badge/node-%3E%3D18-339933) ![dependencies](https://img.shields.io/badge/dependencies-none-brightgreen)

One JSON file in, a working mock REST API out. CRUD, filtering, sorting, pagination, search, nested routes, an OpenAPI spec generated from your data, and a reset endpoint, in a single command with no dependencies.

Front-end work stalls waiting for a backend. `json-fixture` takes the file you already have and serves it the way a real API would, so a list page, a form and a delete button can all be built and tested before anyone writes a route.

**1. Input.** One JSON file, two arrays.

![Input: db.json](docs/1-input.png)

**2. Run.** Start the server and read a collection and one row.

![Run: json-fixture serving db.json](docs/2-run.png)

**3. Result.** Filter, sort, project fields and create a row with the next free id.

![Result: query, POST and stats](docs/3-result.png)

Real run against a 72-row export of the lumiocraft account's GitHub repositories:

```console
$ json-fixture repos.json
json-fixture 0.1.0
file       repos.json
listening  http://127.0.0.1:4010
collections repos

$ curl localhost:4010/
{"collections":["repos"],"singletons":[],"counts":{"repos":72}}

$ curl 'localhost:4010/repos?fork=false&_sort=name&_limit=3&_fields=name,language'
[{"name":"aimflick","language":"JavaScript"},{"name":"aquarium","language":"Go"},{"name":"beatcat","language":"Go"}]

$ curl 'localhost:4010/repos?_q=cat&_limit=2&_fields=name,created'
[{"name":"beatcat","created":"2026-11-30"},{"name":"tapcat","created":"2026-11-30"}]

$ curl -X POST -d '{"name":"json-fixture-demo","language":"JSON"}' localhost:4010/repos
{"name":"json-fixture-demo","language":"JSON","id":1}

$ curl localhost:4010/__stats
{"requests":5,"collections":{"repos":73}}
```

Filter, sort, page and project in one query string; the new row got the next free id without being told one.

## Start here

1. Install it:

   ```sh
   npm install --global github:lumiocraft/json-fixture
   ```

2. Serve a JSON file as a REST API:

   ```sh
   json-fixture data.json
   ```

3. It prints the URL and the routes it built from your arrays. [Routes](#routes) lists what each one answers.

## Install

```console
$ npm install --global github:lumiocraft/json-fixture
```

or without installing:

```console
$ npx github:lumiocraft/json-fixture data.json
```

Node 18 or newer. No dependencies.

## The data file

Every top-level array becomes a collection. Everything else is a read-only singleton.

```json
{
  "posts": [
    { "id": 1, "title": "Hello", "views": 12, "published": true, "authorId": 1 }
  ],
  "authors": [
    { "id": 1, "name": "Ada" }
  ],
  "settings": { "siteName": "Widget Weekly" }
}
```

Rows do not need an `id`: a created row gets the next free integer after the highest numeric id in its collection.

## Routes

| Method | Route | What it does |
| --- | --- | --- |
| `GET` | `/` | Collections, singletons and row counts. |
| `GET` | `/:collection` | List, with the query options below. `x-total-count` carries the unpaged total. |
| `GET` | `/:collection/:id` | One row, or a 404 naming the collection. |
| `POST` | `/:collection` | Create. `201`, `Location` header, next free id. `409` if the id exists. |
| `PUT` | `/:collection/:id` | Replace the row, keeping its id unless the body sets one. |
| `PATCH` | `/:collection/:id` | Merge the body into the row. `409` if the body sets an id that another row already has (same for `PUT`). |
| `DELETE` | `/:collection/:id` | Remove it. `204`. |
| `GET` | `/:parent/:id/:child` | Child rows whose `<parent>Id` matches the parent id (`/authors/1/posts` reads `posts[].authorId`). |
| `GET` | `/:parent/:id/:child/:childId` | One child, only if it belongs to that parent. |
| `GET` | `/__openapi.json` | OpenAPI 3 spec generated from the data, one schema per collection. |
| `GET` | `/__stats` | Request count and collection sizes. |
| `POST` | `/__reset` | Restore the file exactly as it was loaded. |

Every response carries permissive CORS headers and `OPTIONS` is answered, so a browser app on another port can call it without a proxy.

## Query options

| Key | Example | Meaning |
| --- | --- | --- |
| `field=value` | `?published=true` | Equality. On an array field, matches when any element equals the value (`?tags=a`). |
| `field_ne=` | `?title_ne=Draft` | Not equal. |
| `field_gt=` `_gte=` `_lt=` `_lte=` | `?views_gt=10` | Numeric comparison. |
| `field_like=` | `?title_like=gadget` | Case-insensitive substring. |
| `field_in=` | `?language_in=Go,Rust` | One of a comma list. |
| `field_exists=` | `?body_exists=false` | Field present (`true`) or missing/empty (`false`). |
| `_sort` `_order` | `?_sort=views&_order=desc` | Sort one field, `asc` (default) or `desc`. Rows without the field always come last. |
| `_page` `_limit` | `?_limit=20&_page=2` | Paging, 1-based, with `x-total-count` for the total. A value that is not a whole number gets a `400`. |
| `_fields` | `?_fields=id,name` | Project the listed fields only. |
| `_q` | `?_q=widget` | Case-insensitive search across every string and number field. |
| `_embed` | `/authors/2?_embed=posts` | Add the child rows for one row. |

`field.gt=10` and nested keys (`author.name=Ada`) work too. A key that starts with `_` and is not in this table is ignored rather than treated as a filter, so tracking parameters do not empty your results.

## Options

```console
json-fixture <data.json> [--port 4010] [--host 127.0.0.1] [--delay 0]
                         [--read-only] [--quiet]
```

| Flag | What it does |
| --- | --- |
| `--port` | Port to listen on (default 4010; `0` picks a free one and prints it). |
| `--host` | Address to bind (default `127.0.0.1`; `--host 0.0.0.0` to reach it from a phone or a container). |
| `--delay` | Wait this many milliseconds before every response, for loading states and timeouts. |
| `--read-only` | Refuse `POST`, `PUT`, `PATCH` and `DELETE` with a `403`. |
| `--quiet` | Do not log requests. |

Exit codes: `0` stopped cleanly, `1` bad arguments, `2` the data file could not be read.

## In a test suite

The server is exported, so a test can start it on a free port and reset it between cases without touching the file:

```js
import { createServer } from "json-fixture";

const server = createServer({ posts: [{ id: 1, title: "Hello" }] });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

// later, between tests:
await fetch(`${base}/__reset`, { method: "POST" });
```

## Limits

- Everything is in memory. Changes are never written back to the file; restart or `__reset` to get the original data.
- No auth, no rate limiting, no TLS. It binds to `127.0.0.1` by default for that reason.
- Filters are evaluated row by row with no index, which is fine for fixtures and wrong for millions of rows.
- Nested routes use the `<parent>Id` naming convention (`authorId` for `/authors`), singularised by dropping a trailing `s`. A collection whose name does not pluralise that way needs an explicit field.
- Request bodies are capped at 8 MB.

## Tests

```console
$ npm test
```

32 tests on the Node built-in test runner: query parsing and every operator, sorting, paging, projection, search, nested and embedded routes, CRUD with id assignment and conflict handling, invalid bodies, the OpenAPI output, reset, CORS, read-only mode and the CLI exit codes.

## License

MIT. See [LICENSE](LICENSE).

---

Made by Lumiocraft - https://github.com/lumiocraft
