import { expect } from 'chai';
import sinon from 'sinon';
import request from 'supertest';
import { loadConfig } from '../../src/config.js';
import { createRateLimiter } from '../../src/middleware/rate-limit.js';
import { createTestContext, sampleBeer, VALID_USER } from '../helpers.js';

describe('per-user rate limit', () => {
  afterEach(() => {
    sinon.restore();
  });

  function limitedContext(max = 2) {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([sampleBeer()]),
      getBeerById: sinon.stub(),
    };
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      SERVE_CLIENT: 'false',
      RATE_LIMIT_MAX: String(max),
      RATE_LIMIT_WINDOW_MS: '60000',
      LOG_RETENTION_DAYS: '0',
    });
    const clock = { now: Date.parse('2026-12-31T00:00:00.000Z') };
    const rateLimiter = createRateLimiter({
      windowMs: config.rateLimitWindowMs,
      max: config.rateLimitMax,
      now: () => clock.now,
    });
    return {
      ...createTestContext({ punkClient, config, rateLimiter }),
      clock,
      rateLimiter,
    };
  }

  it('lets invalid x-user requests through as 401 without consuming the limit', async () => {
    const { app } = limitedContext(1);

    const missing = await request(app).get('/api/beers').query({ name: 'ipa' });
    const invalid = await request(app)
      .get('/api/beers')
      .query({ name: 'ipa' })
      .set('x-user', 'not-an-email');
    const ok = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);

    expect(missing.status).to.equal(401);
    expect(invalid.status).to.equal(401);
    expect(ok.status).to.equal(200);
    expect(ok.headers['ratelimit-limit']).to.equal('1');
    expect(ok.headers['ratelimit-remaining']).to.equal('0');
  });

  it('returns 429 with the standard error body, Retry-After, and a request log', async () => {
    const { app, store } = limitedContext(1);

    const first = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);
    const second = await request(app)
      .get('/api/beers')
      .query({ name: 'ipa' })
      .set('x-user', 'MAX@EXAMPLE.COM');

    expect(first.status).to.equal(200);
    expect(second.status).to.equal(429);
    expect(second.body.error.code).to.equal('RATE_LIMITED');
    expect(second.body.error).to.have.keys(['code', 'message', 'details']);
    expect(second.headers['retry-after']).to.equal('60');
    expect(second.headers['ratelimit-remaining']).to.equal('0');
    expect(store.listRequestLogs().map((row) => row.status_code)).to.deep.equal([200, 429]);
  });

  it('keys the limit by normalized email and resets after the window', async () => {
    const { app, clock } = limitedContext(1);

    await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);
    const other = await request(app)
      .get('/api/beers')
      .query({ name: 'ipa' })
      .set('x-user', 'alex@example.com');
    expect(other.status).to.equal(200);

    clock.now += 60_000;
    const again = await request(app)
      .get('/api/beers')
      .query({ name: 'ipa' })
      .set('x-user', VALID_USER);
    expect(again.status).to.equal(200);
  });

  it('does not limit requests when RATE_LIMIT_MAX is 0', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([sampleBeer()]),
      getBeerById: sinon.stub(),
    };
    const { app } = createTestContext({ punkClient });

    for (let i = 0; i < 3; i += 1) {
      const res = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);
      expect(res.status).to.equal(200);
      expect(res.headers['ratelimit-limit']).to.equal(undefined);
    }
  });
});
