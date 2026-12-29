# Punk Beer API

A portfolio-style RESTful API in Express.js (plain JavaScript, ES modules) that searches the [Punk API v3](https://punkapi.dev/docs) catalog, stores beer ratings, authenticates callers with an `x-user` email header, logs every `/api` request, and caches Punk lookups in memory. A Vue 3 + Vite + PrimeVue 4 client lives in `client/`.

## Requirements

- Node.js 22 LTS or newer (`node:sqlite` is built in)
- npm 10+

## Setup

```bash
npm install
```

Root `npm install` also installs the Vue client (`postinstall`). Copy `.env.example` to `.env` if you want to override defaults. The API reads process environment variables; it does not load `.env` automatically. Example:

```bash
export PORT=3000
export DATABASE_PATH=./data/app.db
```

## Run

API only:

```bash
npm start
```

The server listens on [http://localhost:3000](http://localhost:3000). `GET /health` is unauthenticated.

API and client together (Vite on port 5173, proxying `/api` to Express):

```bash
npm run dev
```

Or separately:

```bash
npm run dev:api
npm run dev:client
```

Production client build:

```bash
npm run build
npm start
```

If `client/dist` exists, Express also serves the built SPA.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `NODE_ENV` | `development` | Runtime mode (`test` silences unexpected-error logs) |
| `DATABASE_PATH` | `./data/app.db` | SQLite file. Use `:memory:` in tests |
| `PUNK_API_BASE_URL` | `https://punkapi.dev/api/v3` | Punk API root |
| `PUNK_TIMEOUT_MS` | `8000` | Outbound Punk timeout |
| `CACHE_TTL_SECONDS` | `600` | TTL for search results and beer-id existence |
| `SERVE_CLIENT` | `true` | Serve `client/dist` when the folder exists. Set `false` to disable |

## API reference

All `/api` routes require an `x-user` header whose value is an email: it must contain `@` and a period in the domain (for example `max@example.com`). Missing or invalid values return **401**.

Errors share one JSON shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Query parameter \"name\" is required",
    "details": [{ "field": "name", "message": "Must be a non-empty string" }]
  }
}
```

`details` is always an array (empty when there is nothing extra to say). Stack traces are never returned.

### `GET /health`

Unauthenticated. Not written to the request log.

**200**

```json
{ "status": "ok" }
```

### `GET /api/beers?name=<term>`

Search beers by name. The server walks every Punk page (`page` starting at 1, `per_page=80`) until a page returns fewer than 80 items, then returns one merged list. Matching is whatever Punk does for `beer_name` (partial, case-insensitive). The `name` query parameter is required.

| Status | When |
| --- | --- |
| 200 | Search succeeded (including zero matches) |
| 400 | `name` missing or blank, or the term uses characters Punk cannot process |
| 401 | Missing/invalid `x-user` |
| 502 | Punk returned an unexpected/5xx response |
| 503 | Punk timed out or was unreachable |

Successful responses include `X-Cache: HIT` or `X-Cache: MISS`. Each beer contains only `id`, `name`, `description`, `first_brewed`, and `food_pairing`.

```bash
curl -sS -H 'x-user: max@example.com' \
  'http://localhost:3000/api/beers?name=ipa'
```

**200**

```json
{
  "query": "ipa",
  "count": 34,
  "beers": [
    {
      "id": 1,
      "name": "Punk IPA 2007 - 2010",
      "description": "Our flagship beer that kick started the craft beer revolution. ...",
      "first_brewed": "04/2007",
      "food_pairing": [
        "Spicy carne asada with a pico de gallo sauce",
        "Shredded chicken tacos with a mango chilli lime salsa",
        "Cheesecake with a passion fruit swirl sauce"
      ]
    }
  ]
}
```

### `POST /api/beers/:id/ratings`

Add a rating. Repeat ratings from the same user are appended, not replaced.

Body:

```json
{ "rating": 5, "comments": "Brilliantly hoppy" }
```

- `id` must be a positive integer (`400` otherwise) and must exist in Punk (`404` if Punk returns 404/422 or an empty miss).
- `rating` must be an integer from 1 to 5. `3.5`, `"5"`, and a missing rating are `400`.
- `comments` is optional. If present it must be a string of at most 1000 characters.
- Unknown body fields are rejected with `400`.
- `Content-Type` must be `application/json` (`415` otherwise). Malformed JSON is `400`.

| Status | When |
| --- | --- |
| 201 | Rating stored |
| 400 | Invalid id or body |
| 401 | Missing/invalid `x-user` |
| 404 | Beer id is not in the Punk catalog |
| 415 | Wrong Content-Type |
| 502/503 | Punk error or outage (never reported as 404) |

**201** includes a `Location: /api/beers/:id/ratings` header:

```json
{
  "id": 1,
  "beer_id": 12,
  "rating": 5,
  "comments": "Brilliantly hoppy",
  "user_email": "max@example.com",
  "created_at": "2026-12-29T03:00:00.000Z"
}
```

```bash
curl -sS -X POST 'http://localhost:3000/api/beers/12/ratings' \
  -H 'x-user: max@example.com' \
  -H 'Content-Type: application/json' \
  -d '{"rating":5,"comments":"Brilliantly hoppy"}'
```

### `GET /api/beers/:id/ratings`

Returns every stored rating for a beer, plus `count` and `average` (rounded to 2 decimal places, or `null` when there are no ratings). The beer id is validated the same way as POST.

```bash
curl -sS -H 'x-user: max@example.com' \
  'http://localhost:3000/api/beers/12/ratings'
```

**200**

```json
{
  "beer_id": 12,
  "count": 1,
  "average": 5,
  "ratings": [
    {
      "id": 1,
      "beer_id": 12,
      "rating": 5,
      "comments": "Brilliantly hoppy",
      "user_email": "max@example.com",
      "created_at": "2026-12-29T03:00:00.000Z"
    }
  ]
}
```

### Other status codes

| Status | When |
| --- | --- |
| 404 | Unknown route |
| 413 | JSON body larger than 32kb |

## Design decisions

**Why `node:sqlite`.** The brief asked for an embedded store. Node 22 ships SQLite, so ratings and request logs survive process restarts without a native addon or a separate database server. The file path is configurable; tests use `:memory:`. File databases use WAL and a 5s busy timeout so concurrent rating writes wait instead of failing with `SQLITE_BUSY`.

**Why merge every Punk page.** Punk v3 requires `page` and caps `per_page` at 80. The public search endpoint is meant to return *all* matches for a name, so the server hides pagination and concatenates pages until a short page arrives.

**Caching.** Search results are keyed by the trimmed, lowercased term. Beer-id existence checks used by rating routes are cached separately. TTL defaults to 10 minutes. Cache hits skip the Punk HTTP call. Failures are not cached. `X-Cache` reports HIT/MISS.

**Logging rejected requests.** Auth failures still hit the request log, including the raw `x-user` value as sent. That makes it possible to see who (or what) was turned away. A log-write failure is printed and swallowed so it cannot crash the request.

**Validation rules.** Search names are trimmed and must be non-empty. Beer ids must match `^[1-9]\d*$`. Ratings must be JSON integers in 1..5. Comments are optional strings up to 1000 characters. Extra body fields are rejected so clients notice typos.

**Punk outages vs missing beers.** Punk uses 422 for ids outside 1..415. Those become 404. Timeouts become 503; Punk 5xx becomes 502. A missing beer is never used as a stand-in for an upstream failure. Punk treats `beer_name` as a regular expression, so a few searches such as `\` come back as Punk 500s; those regex failures are mapped to 400 with a message the UI can show.

**Auth is intentionally minimal.** The brief only requires `@` and a domain period. The implementation also rejects whitespace and a leading/trailing domain dot.

## Project layout

```
src/app.js              Express app factory (used by tests)
src/server.js           Process entrypoint
src/config.js           Env defaults
src/db/store.js         SQLite ratings + request logs
src/middleware/         x-user auth/logging, errors
src/routes/             /health and /api/beers
src/services/           Punk client, cache, beer service
src/validation/         Email and request validation
test/unit/              Middleware, client, cache, validation
test/integration/       HTTP tests with a stubbed Punk client
client/                 Vue 3 + Vite + PrimeVue 4 UI
```

`src/app.js` accepts injected `store`, `cache`, and `punkClient` so tests never need the network.

## Testing

```bash
npm test
npm run coverage
```

`npm test` runs mocha + chai + sinon (and supertest for HTTP). It stubs Punk and uses an in-memory SQLite database, so it passes offline.

The suite is split into:

- `test/unit/` — middleware, validation, cache, Punk client, SQLite store, config, and error handling
- `test/integration/` — HTTP endpoints, auth/logging, search pagination, ratings persistence, and process startup

`npm run coverage` runs the same suite under [c8](https://www.npmjs.com/package/c8) and prints a coverage summary for `src/`.

Local load testing against a running server is documented in `scripts/LOAD_TEST.md`:

```bash
npm start
node scripts/load-test.js
```

Lint:

```bash
npm run lint
```

## What I would do next

- Persist the cache or move it to Redis if the API is ever run as more than one process.
- Add rate limiting per `x-user`.
- Return a dedicated `GET /api/beers/:id` resource.
- Add OpenAPI for this API, not only Punk’s.
- Paginate ratings on the API if a beer accumulates a large history. The client currently shows the latest 20.
- Add request-log retention. Every `/api` call, including 401s, is stored forever.
- Escape or reject Punk regex metacharacters before they reach `beer_name`, so `.` is a literal dot.
