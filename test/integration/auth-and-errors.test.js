import http from 'node:http';
import { expect } from 'chai';
import sinon from 'sinon';
import request from 'supertest';
import { createTestContext, sampleBeer, VALID_USER } from '../helpers.js';

describe('auth, logging, and HTTP errors', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('rejects missing, empty, and whitespace-only x-user headers and still logs them', async () => {
    const { app, store } = createTestContext();

    const missing = await request(app).get('/api/beers').query({ name: 'ipa' });
    const empty = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', '');
    const blank = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', '   ');

    expect(missing.status).to.equal(401);
    expect(empty.status).to.equal(401);
    expect(blank.status).to.equal(401);
    expect(store.listRequestLogs().map((row) => row.status_code)).to.deep.equal([401, 401, 401]);
  });

  it('accepts a trimmed email, uppercase email, and mixed-case header name', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([sampleBeer()]),
      getBeerById: sinon.stub(),
    };
    const { app } = createTestContext({ punkClient });

    const trimmed = await request(app)
      .get('/api/beers')
      .query({ name: 'ipa' })
      .set('x-user', '  max@example.com  ');
    const upper = await request(app)
      .get('/api/beers')
      .query({ name: 'ipa' })
      .set('X-User', 'MAX@EXAMPLE.COM');

    expect(trimmed.status).to.equal(200);
    expect(upper.status).to.equal(200);
  });

  it('rejects unicode-invalid shapes, very long values, and a repeated header value', async () => {
    const { app } = createTestContext();
    const cases = [
      'max@@example.com',
      '@example.com',
      'max@',
      'max@localhost',
      'max@.example.com',
      'max@example.',
      'max@example..com',
      'x'.repeat(4000),
    ];

    for (const value of cases) {
      const res = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', value);
      expect(res.status, value.slice(0, 40)).to.equal(401);
    }
  });

  it('rejects a request that sends the x-user header twice', async () => {
    const { app, store } = createTestContext();
    const server = app.listen(0);
    const { port } = server.address();

    const status = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/beers?name=ipa',
          method: 'GET',
          headers: { 'x-user': ['max@example.com', 'other@example.com'] },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        },
      );
      req.on('error', reject);
      req.end();
    });

    await new Promise((resolve) => server.close(resolve));
    expect(status).to.equal(401);
    expect(store.listRequestLogs()[0].status_code).to.equal(401);
  });

  it('does not require auth or write logs for /health', async () => {
    const { app, store } = createTestContext();
    const res = await request(app).get('/health');
    expect(res.status).to.equal(200);
    expect(store.listRequestLogs()).to.deep.equal([]);
  });

  it('requires auth for an unknown /api route and logs the 404', async () => {
    const { app, store } = createTestContext();

    const unauthenticated = await request(app).get('/api/does-not-exist');
    const authenticated = await request(app).get('/api/does-not-exist').set('x-user', VALID_USER);

    expect(unauthenticated.status).to.equal(401);
    expect(authenticated.status).to.equal(404);
    expect(authenticated.body.error.code).to.equal('NOT_FOUND');

    const logs = store.listRequestLogs();
    expect(logs).to.have.length(2);
    expect(logs[0].status_code).to.equal(401);
    expect(logs[1].status_code).to.equal(404);
    expect(logs[1].path).to.equal('/api/does-not-exist');
  });

  it('returns 404 for unsupported methods such as DELETE /api/beers', async () => {
    const { app } = createTestContext();
    const res = await request(app).delete('/api/beers').set('x-user', VALID_USER);
    expect(res.status).to.equal(404);
    expect(res.body.error.code).to.equal('NOT_FOUND');
  });

  it('does not leak stack traces and does not advertise x-powered-by', async () => {
    const { app } = createTestContext();
    const res = await request(app).get('/nope');

    expect(res.status).to.equal(404);
    expect(res.body.error).to.have.keys(['code', 'message', 'details']);
    expect(JSON.stringify(res.body)).to.not.match(/at\s+\S+\s+\(/);
    expect(res.headers['x-powered-by']).to.equal(undefined);
  });

  it('records status and response time after the response finishes', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([sampleBeer()]),
      getBeerById: sinon.stub(),
    };
    const { app, store } = createTestContext({ punkClient });

    const res = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);
    const log = store.listRequestLogs()[0];

    expect(res.status).to.equal(200);
    expect(log.status_code).to.equal(200);
    expect(log.response_time_ms).to.be.a('number');
    expect(log.response_time_ms).to.be.at.least(0);
    expect(log.user_email).to.equal(VALID_USER);
  });
});
