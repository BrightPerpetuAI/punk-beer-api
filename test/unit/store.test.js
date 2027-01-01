import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { createStore } from '../../src/db/store.js';

describe('SqliteStore', () => {
  it('creates the schema idempotently on the same file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'punk-beer-'));
    const dbPath = path.join(dir, 'app.db');

    const first = createStore(dbPath);
    first.insertRating({
      beerId: 1,
      rating: 5,
      comments: 'one',
      userEmail: 'max@example.com',
      createdAt: '2026-12-29T03:00:00.000Z',
    });
    first.close();

    const second = createStore(dbPath);
    expect(second.listRatings(1)).to.have.length(1);
    expect(second.db.prepare('PRAGMA journal_mode').get().journal_mode).to.equal('wal');
    expect(second.db.prepare('PRAGMA busy_timeout').get().timeout).to.equal(5000);
    const indexes = second.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`)
      .all()
      .map((row) => row.name);
    expect(indexes).to.include('idx_ratings_beer_created_id');
    expect(indexes).to.include('idx_request_logs_timestamp');
    second.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('stores ratings and request logs in memory', () => {
    const store = createStore(':memory:');
    const created = store.insertRating({
      beerId: 7,
      rating: 4,
      comments: null,
      userEmail: 'max@example.com',
      createdAt: '2026-12-29T03:00:00.000Z',
    });

    expect(created).to.include({
      beer_id: 7,
      rating: 4,
      comments: null,
      user_email: 'max@example.com',
    });
    expect(store.listRatings(7)).to.deep.equal([created]);
    expect(store.listRatings(8)).to.deep.equal([]);
    expect(store.db.prepare('PRAGMA busy_timeout').get().timeout).to.equal(5000);

    store.insertRequestLog({
      timestamp: '2026-12-29T03:00:00.000Z',
      userEmail: 'max@example.com',
      method: 'GET',
      path: '/api/beers',
      url: '/api/beers?name=ipa',
      query: { name: 'ipa' },
      statusCode: 200,
      responseTimeMs: 12,
      ip: '127.0.0.1',
      userAgent: 'mocha',
    });

    const logs = store.listRequestLogs();
    expect(logs).to.have.length(1);
    expect(logs[0].query).to.equal(JSON.stringify({ name: 'ipa' }));
    store.close();
  });
});
