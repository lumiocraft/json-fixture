# Changelog

## Unreleased

- `_page` and `_limit` reject values that are not whole numbers with a 400 (they used to be ignored and return everything).
- `PATCH` and `PUT` can no longer give a row an id that another row already has (409).
- Rows with a missing or null sort field come last in both directions.
- Equality filters match any element of an array field.

## Unreleased

- Docs: README screenshot and transcript recaptured from a new real run, drawn on a warm charcoal background with no blue or purple. No code change.

## 0.1.0 - 2026-11-30

First release.

- Serve every top-level array in a JSON file as a collection with full CRUD.
- Query options: equality and `ne`/`gt`/`gte`/`lt`/`lte`/`like`/`in`/`exists` filters, `_sort`/`_order`, `_page`/`_limit` with `x-total-count`, `_fields` projection, `_q` search and `_embed`.
- Nested routes by `<parent>Id` convention.
- OpenAPI 3 spec generated from the data, request stats and a reset endpoint.
- CORS and `OPTIONS` for browser apps, `--delay` for loading states, `--read-only`, `--quiet`, `--host`, `--port`.
