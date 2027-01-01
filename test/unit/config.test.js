import path from 'node:path';
import { expect } from 'chai';
import { loadConfig, rootDir } from '../../src/config.js';

describe('loadConfig', () => {
  it('uses documented defaults', () => {
    const config = loadConfig({});
    expect(config.port).to.equal(3000);
    expect(config.databasePath).to.equal(path.join(rootDir, 'data', 'app.db'));
    expect(config.punkApiBaseUrl).to.equal('https://punkapi.dev/api/v3');
    expect(config.cacheTtlMs).to.equal(600_000);
    expect(config.serveClient).to.equal(true);
    expect(config.logRetentionDays).to.equal(30);
    expect(config.logCleanupIntervalMs).to.equal(3_600_000);
    expect(config.rateLimitWindowMs).to.equal(60_000);
    expect(config.rateLimitMax).to.equal(60);
  });

  it('allows log retention and rate limiting to be disabled with zero', () => {
    const config = loadConfig({
      LOG_RETENTION_DAYS: '0',
      RATE_LIMIT_MAX: '0',
    });
    expect(config.logRetentionDays).to.equal(0);
    expect(config.rateLimitMax).to.equal(0);
  });

  it('keeps :memory: as a SQLite in-memory path', () => {
    expect(loadConfig({ DATABASE_PATH: ':memory:' }).databasePath).to.equal(':memory:');
  });

  it('falls back when numeric env vars are invalid and strips a trailing slash from the Punk URL', () => {
    const config = loadConfig({
      PORT: 'nope',
      CACHE_TTL_SECONDS: '0',
      PUNK_API_BASE_URL: 'https://punkapi.dev/api/v3/',
      SERVE_CLIENT: 'false',
    });
    expect(config.port).to.equal(3000);
    expect(config.cacheTtlMs).to.equal(1000);
    expect(config.punkApiBaseUrl).to.equal('https://punkapi.dev/api/v3');
    expect(config.serveClient).to.equal(false);
  });
});
