# Load test

`scripts/load-test.js` hits a running local API with autocannon. Start the server first:

```bash
RATE_LIMIT_MAX=0 npm start
node scripts/load-test.js
```

The API rate-limits each `x-user` (default 60 requests per minute). Disable that limit for a load run, otherwise cache-hit, write, and soak scenarios will turn into 429s.

Optional env:

- `BASE_URL` (default `http://127.0.0.1:3000`)
- `DATABASE_PATH` (default `./data/app.db`) so the script can count SQLite rows

## What it measures

1. Cache-hit searches for `ipa` after one warm request
2. Cache-miss searches for a handful of different names
3. Concurrent `POST` ratings to one beer and to several beers
4. A burst of missing/invalid `x-user` headers
5. Malformed JSON, invalid ratings, and oversized bodies
6. A 60s soak of mixed local traffic, sampling API RSS and SQLite row counts

Results are printed and written to `scripts/load-test-results.json` (gitignored).

## Punk politeness

Cache-miss searches are the only traffic that should reach Punk, and only on a cold cache:

- 1 connection
- 2 requests/second
- 8 seconds
- at most 8 distinct terms

That is about 16 Punk-bound searches, not a flood. Cache-hit, rating, auth, and soak traffic stay on localhost after those misses. Do not raise the miss rate against the public Punk API.
