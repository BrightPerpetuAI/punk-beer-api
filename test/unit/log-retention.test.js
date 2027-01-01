import { expect } from 'chai';
import sinon from 'sinon';
import { createStore } from '../../src/db/store.js';
import { createLogRetention } from '../../src/services/log-retention.js';

describe('log retention', () => {
  afterEach(() => {
    sinon.restore();
  });

  function insertLog(store, timestamp) {
    store.insertRequestLog({
      timestamp,
      userEmail: 'max@example.com',
      method: 'GET',
      path: '/api/beers',
      url: '/api/beers?name=ipa',
      query: { name: 'ipa' },
      statusCode: 200,
      responseTimeMs: 4,
      ip: '127.0.0.1',
      userAgent: 'mocha',
    });
  }

  it('deletes only rows older than the retention window', () => {
    const store = createStore(':memory:');
    const now = Date.parse('2026-12-31T00:00:00.000Z');
    insertLog(store, '2026-11-01T00:00:00.000Z');
    insertLog(store, '2026-12-15T00:00:00.000Z');
    insertLog(store, '2026-12-30T00:00:00.000Z');

    const retention = createLogRetention({
      store,
      retentionDays: 30,
      intervalMs: 60_000,
      now: () => now,
      logger: { error() {} },
    });

    expect(retention.run()).to.equal(1);
    expect(store.listRequestLogs().map((row) => row.timestamp)).to.deep.equal([
      '2026-12-15T00:00:00.000Z',
      '2026-12-30T00:00:00.000Z',
    ]);
    store.close();
  });

  it('does nothing when retention is disabled', () => {
    const store = createStore(':memory:');
    insertLog(store, '2020-01-01T00:00:00.000Z');
    const retention = createLogRetention({
      store,
      retentionDays: 0,
      intervalMs: 60_000,
      now: () => Date.parse('2026-12-31T00:00:00.000Z'),
      logger: { error() {} },
    });

    retention.start();
    expect(retention.getTimer()).to.equal(null);
    expect(store.listRequestLogs()).to.have.length(1);
    store.close();
  });

  it('clears the cleanup timer on shutdown', () => {
    const clock = sinon.useFakeTimers({ now: Date.parse('2026-12-31T00:00:00.000Z') });
    const store = createStore(':memory:');
    insertLog(store, '2020-01-01T00:00:00.000Z');
    const retention = createLogRetention({
      store,
      retentionDays: 30,
      intervalMs: 1000,
      now: () => Date.now(),
      logger: { error() {} },
    });

    retention.start();
    expect(store.listRequestLogs()).to.have.length(0);
    expect(retention.getTimer()).to.not.equal(null);

    insertLog(store, '2020-01-02T00:00:00.000Z');
    retention.stop();
    expect(retention.getTimer()).to.equal(null);
    clock.tick(5000);
    expect(store.listRequestLogs()).to.have.length(1);

    clock.restore();
    store.close();
  });
});
