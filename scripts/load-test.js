#!/usr/bin/env node
/**
 * Local API load test. Cache-hit and write paths can run harder.
 * Cache-miss searches are capped so we do not hammer the public Punk API.
 *
 * Usage:
 *   node scripts/load-test.js
 *   BASE_URL=http://127.0.0.1:3000 node scripts/load-test.js
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import autocannon from 'autocannon';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'loadtest@example.com';
const DB_PATH = process.env.DATABASE_PATH || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'app.db');

const LIMITS = {
  cacheHit: { connections: 20, duration: 10 },
  cacheMiss: { connections: 1, duration: 8, overallRate: 2, uniqueTerms: 8 },
  ratingsSameBeer: { connections: 10, duration: 8 },
  ratingsManyBeers: { connections: 10, duration: 8 },
  badAuth: { connections: 20, duration: 5 },
  badBodies: { connections: 10, duration: 5 },
  soak: { connections: 8, duration: 60 },
};

function percentile(latency, key) {
  return latency?.[key] ?? null;
}

function summarize(name, result) {
  return {
    name,
    requests: result.requests.total,
    throughput_rps: Number(result.requests.average.toFixed(2)),
    latency_ms: {
      p50: percentile(result.latency, 'p50'),
      p95: percentile(result.latency, 'p97_5') ?? percentile(result.latency, 'p95'),
      p99: percentile(result.latency, 'p99'),
      average: Number(result.latency.average.toFixed(2)),
    },
    errors: result.errors,
    timeouts: result.timeouts,
    non2xx: result.non2xx,
    statusCodes: result.statusCodeStats,
  };
}

function run(opts) {
  return new Promise((resolve, reject) => {
    const instance = autocannon(
      {
        url: BASE_URL,
        ...opts,
      },
      (err, result) => {
        if (err) reject(err);
        else resolve(result);
      },
    );
    autocannon.track(instance, { renderProgressBar: false, renderResultsTable: false });
  });
}

async function json(pathname, options = {}) {
  const response = await fetch(`${BASE_URL}${pathname}`, options);
  const body = await response.json().catch(() => null);
  return { status: response.status, body, headers: response.headers };
}

function sqliteCounts() {
  if (!fs.existsSync(DB_PATH)) return null;
  const out = execSync(
    `python3 - <<'PY'
import sqlite3
con = sqlite3.connect(${JSON.stringify(DB_PATH)})
print(con.execute('select count(*) from ratings').fetchone()[0])
print(con.execute('select count(*) from request_logs').fetchone()[0])
print(con.execute('pragma journal_mode').fetchone()[0])
PY`,
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n');
  return { ratings: Number(out[0]), logs: Number(out[1]), journal: out[2] };
}

function apiPid() {
  try {
    const out = execSync("pgrep -n -f '^node src/server.js$'", { encoding: 'utf8' }).trim();
    return out || null;
  } catch {
    try {
      const out = execSync("ps -eo pid,cmd | awk '/node src\\/server.js$/ {print $1}'", {
        encoding: 'utf8',
      }).trim();
      return out.split('\n').filter(Boolean).at(-1) || null;
    } catch {
      return null;
    }
  }
}

function rssMb(pid) {
  if (!pid) return null;
  try {
    const rss = execSync(`ps -o rss= -p ${pid}`, { encoding: 'utf8' }).trim();
    return Number((Number(rss) / 1024).toFixed(2));
  } catch {
    return null;
  }
}

async function main() {
  const health = await json('/health');
  if (health.status !== 200) {
    throw new Error(`API is not healthy at ${BASE_URL}`);
  }

  const probe = await json('/api/beers?name=ipa', { headers: { 'x-user': USER } });
  if (probe.status === 429) {
    throw new Error('API rate limit is enabled; restart with RATE_LIMIT_MAX=0 before load testing');
  }

  const pid = apiPid();
  const before = {
    memory_rss_mb: rssMb(pid),
    sqlite: sqliteCounts(),
  };

  // Warm the cache-hit path with one real Punk search.
  const warm = await json('/api/beers?name=ipa', { headers: { 'x-user': USER } });
  if (warm.status !== 200) {
    throw new Error(`Warm search failed: ${warm.status}`);
  }

  const cacheHit = await run({
    connections: LIMITS.cacheHit.connections,
    duration: LIMITS.cacheHit.duration,
    headers: { 'x-user': USER },
    requests: [{ method: 'GET', path: '/api/beers?name=ipa' }],
  });

  const missTerms = ['lager', 'stout', 'porter', 'wheat', 'saison', 'pils', 'amber', 'brown'].slice(
    0,
    LIMITS.cacheMiss.uniqueTerms,
  );
  const cacheMiss = await run({
    connections: LIMITS.cacheMiss.connections,
    duration: LIMITS.cacheMiss.duration,
    overallRate: LIMITS.cacheMiss.overallRate,
    headers: { 'x-user': USER },
    requests: missTerms.map((term) => ({ method: 'GET', path: `/api/beers?name=${encodeURIComponent(term)}` })),
  });

  const ratingsBefore = sqliteCounts();

  const sameBeer = await run({
    connections: LIMITS.ratingsSameBeer.connections,
    duration: LIMITS.ratingsSameBeer.duration,
    headers: {
      'x-user': USER,
      'content-type': 'application/json',
    },
    requests: [
      {
        method: 'POST',
        path: '/api/beers/1/ratings',
        body: JSON.stringify({ rating: 4, comments: 'load-same' }),
      },
    ],
  });

  const manyBeers = await run({
    connections: LIMITS.ratingsManyBeers.connections,
    duration: LIMITS.ratingsManyBeers.duration,
    headers: {
      'x-user': USER,
      'content-type': 'application/json',
    },
    requests: [1, 2, 3, 4, 5, 12, 21, 88].map((id) => ({
      method: 'POST',
      path: `/api/beers/${id}/ratings`,
      body: JSON.stringify({ rating: 5, comments: `load-${id}` }),
    })),
  });

  const ratingsAfter = sqliteCounts();
  const beer1 = await json('/api/beers/1/ratings', { headers: { 'x-user': USER } });

  const badAuth = await run({
    connections: LIMITS.badAuth.connections,
    duration: LIMITS.badAuth.duration,
    requests: [
      { method: 'GET', path: '/api/beers?name=ipa' },
      { method: 'GET', path: '/api/beers?name=ipa', headers: { 'x-user': 'not-an-email' } },
    ],
  });

  const badBodies = await run({
    connections: LIMITS.badBodies.connections,
    duration: LIMITS.badBodies.duration,
    headers: { 'x-user': USER, 'content-type': 'application/json' },
    requests: [
      { method: 'POST', path: '/api/beers/1/ratings', body: '{' },
      { method: 'POST', path: '/api/beers/1/ratings', body: JSON.stringify({ rating: 9 }) },
      {
        method: 'POST',
        path: '/api/beers/1/ratings',
        body: JSON.stringify({ rating: 4, comments: 'x'.repeat(40_000) }),
      },
    ],
  });

  const soakSamples = [];
  const soakPromise = run({
    connections: LIMITS.soak.connections,
    duration: LIMITS.soak.duration,
    headers: { 'x-user': USER },
    requests: [
      { method: 'GET', path: '/api/beers?name=ipa' },
      { method: 'GET', path: '/api/beers?name=lager' },
      { method: 'GET', path: '/health' },
    ],
  });

  const soakStarted = Date.now();
  while (Date.now() - soakStarted < LIMITS.soak.duration * 1000) {
    soakSamples.push({
      t_s: Math.round((Date.now() - soakStarted) / 1000),
      memory_rss_mb: rssMb(pid),
      sqlite: sqliteCounts(),
    });
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  const soak = await soakPromise;

  const after = {
    memory_rss_mb: rssMb(pid),
    sqlite: sqliteCounts(),
  };

  const report = {
    baseUrl: BASE_URL,
    limits: LIMITS,
    notes: [
      'Cache-miss traffic was capped at 1 connection and 2 requests/second for 8 seconds.',
      'Cache-hit, rating, auth, and soak traffic stays on the local API after the warm/miss searches.',
      'p95 is reported from autocannon p97.5 when p95 is not present.',
    ],
    before,
    scenarios: [
      summarize('cache_hit_search_ipa', cacheHit),
      summarize('cache_miss_unique_terms', cacheMiss),
      summarize('post_ratings_same_beer', sameBeer),
      summarize('post_ratings_many_beers', manyBeers),
      summarize('bad_or_missing_x_user', badAuth),
      summarize('malformed_or_invalid_bodies', badBodies),
      summarize('soak_60s_mixed', soak),
    ],
    sqlite: {
      ratings_before_writes: ratingsBefore,
      ratings_after_writes: ratingsAfter,
      beer1_count_after: beer1.body?.count ?? null,
      expected_min_new_ratings:
        (sameBeer.requests.total - sameBeer.non2xx) + (manyBeers.requests.total - manyBeers.non2xx),
    },
    soakSamples,
    after,
    memory_growth_mb:
      before.memory_rss_mb != null && after.memory_rss_mb != null
        ? Number((after.memory_rss_mb - before.memory_rss_mb).toFixed(2))
        : null,
  };

  const outPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'load-test-results.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
