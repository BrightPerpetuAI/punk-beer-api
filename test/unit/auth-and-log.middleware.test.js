import { expect } from 'chai';
import sinon from 'sinon';
import { createAuthAndLogMiddleware } from '../../src/middleware/auth-and-log.js';

/**
 * Minimal Express-like response double that records status/body and can fire `finish`.
 */
function createResponse() {
  /** @type {Record<string, Function[]>} */
  const listeners = {};
  return {
    statusCode: 200,
    body: undefined,
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.headersSent = true;
      this.emit('finish');
      return this;
    },
    on(event, handler) {
      listeners[event] = listeners[event] || [];
      listeners[event].push(handler);
      return this;
    },
    emit(event) {
      for (const handler of listeners[event] || []) handler();
    },
  };
}

/**
 * @param {Record<string, string | string[] | undefined>} headers
 * @param {Partial<import('express').Request>} [overrides]
 */
function createRequest(headers = {}, overrides = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );

  return {
    method: 'GET',
    path: '/beers',
    originalUrl: '/api/beers?name=ipa',
    url: '/beers?name=ipa',
    query: { name: 'ipa' },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    get(name) {
      return normalized[name.toLowerCase()];
    },
    ...overrides,
  };
}

describe('Task 3 auth and request-logging middleware', () => {
  /** @type {sinon.SinonStub} */
  let insertRequestLog;
  /** @type {ReturnType<typeof createAuthAndLogMiddleware>} */
  let middleware;
  let clock;

  beforeEach(() => {
    insertRequestLog = sinon.stub();
    clock = sinon.useFakeTimers({ now: Date.parse('2026-12-29T03:00:00.000Z') });
    middleware = createAuthAndLogMiddleware({
      store: { insertRequestLog },
      now: () => Date.now(),
      logger: { error: sinon.stub() },
    });
  });

  afterEach(() => {
    clock.restore();
    sinon.restore();
  });

  it('calls next() when x-user is a valid email', () => {
    const req = createRequest({ 'x-user': 'max@example.com', 'user-agent': 'mocha' });
    const res = createResponse();
    const next = sinon.stub();

    middleware(req, res, next);

    expect(next.calledOnce).to.equal(true);
    expect(req.userEmail).to.equal('max@example.com');
    expect(res.body).to.equal(undefined);
  });

  it('returns 401 when the x-user header is missing', () => {
    const req = createRequest();
    const res = createResponse();
    const next = sinon.stub();

    middleware(req, res, next);

    expect(next.called).to.equal(false);
    expect(res.statusCode).to.equal(401);
    expect(res.body).to.deep.equal({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Missing x-user header; a valid email is required',
        details: [],
      },
    });
  });

  it('accepts a valid email with leading and trailing spaces and trims req.userEmail', () => {
    const req = createRequest({ 'x-user': '  max@example.com  ' });
    const res = createResponse();
    const next = sinon.stub();

    middleware(req, res, next);

    expect(next.calledOnce).to.equal(true);
    expect(req.userEmail).to.equal('max@example.com');
  });

  it('accepts an uppercase email and a unicode/IDN email', () => {
    for (const value of ['MAX@EXAMPLE.COM', '用户@例子.公司']) {
      const req = createRequest({ 'x-user': value });
      const res = createResponse();
      const next = sinon.stub();
      middleware(req, res, next);
      expect(next.calledOnce, value).to.equal(true);
    }
  });

  it('treats the header name as case-insensitive', () => {
    const req = createRequest({ 'X-User': 'max@example.com' });
    const res = createResponse();
    const next = sinon.stub();

    middleware(req, res, next);

    expect(next.calledOnce).to.equal(true);
  });

  const invalidEmails = [
    ['no-at-sign.example.com', 'missing @'],
    ['max@localhost', 'domain without a period'],
    ['max@example.', 'trailing dot'],
    ['max@.example.com', 'dot at start of domain'],
    ['max@example..com', 'consecutive dots'],
    ['@example.com', 'missing local part'],
    ['max@', 'no domain'],
    ['max@@example.com', 'multiple @'],
    ['max example@mail.com', 'whitespace'],
    ['', 'empty string'],
    ['   ', 'whitespace-only'],
    ['x'.repeat(5000), 'very long value'],
    [['max@example.com', 'other@example.com'], 'array / repeated header value'],
  ];

  for (const [value, label] of invalidEmails) {
    it(`returns 401 for an invalid x-user (${label})`, () => {
      const req = createRequest({ 'x-user': value });
      const res = createResponse();
      const next = sinon.stub();

      middleware(req, res, next);

      expect(next.called).to.equal(false);
      expect(res.statusCode).to.equal(401);
      expect(res.body.error.code).to.equal('UNAUTHORIZED');
    });
  }

  it('logs request details after a successful request finishes', () => {
    const req = createRequest({
      'x-user': 'max@example.com',
      'user-agent': 'Supertest',
    });
    const res = createResponse();
    const next = sinon.stub();

    middleware(req, res, next);
    clock.tick(25);
    res.statusCode = 200;
    res.emit('finish');

    expect(insertRequestLog.calledOnce).to.equal(true);
    expect(insertRequestLog.firstCall.args[0]).to.deep.include({
      timestamp: '2026-12-29T03:00:00.000Z',
      userEmail: 'max@example.com',
      method: 'GET',
      path: '/api/beers',
      url: '/api/beers?name=ipa',
      statusCode: 200,
      responseTimeMs: 25,
      ip: '127.0.0.1',
      userAgent: 'Supertest',
    });
    expect(insertRequestLog.firstCall.args[0].query).to.deep.equal({ name: 'ipa' });
  });

  it('logs rejected requests, including the raw invalid x-user value', () => {
    const req = createRequest({ 'x-user': 'not-an-email' });
    const res = createResponse();
    const next = sinon.stub();

    middleware(req, res, next);

    expect(insertRequestLog.calledOnce).to.equal(true);
    expect(insertRequestLog.firstCall.args[0]).to.include({
      userEmail: 'not-an-email',
      statusCode: 401,
      method: 'GET',
      url: '/api/beers?name=ipa',
    });
  });

  it('logs a missing x-user as null', () => {
    const req = createRequest();
    const res = createResponse();

    middleware(req, res, sinon.stub());

    expect(insertRequestLog.firstCall.args[0].userEmail).to.equal(null);
    expect(insertRequestLog.firstCall.args[0].statusCode).to.equal(401);
  });

  it('does not crash the request when logging fails', () => {
    insertRequestLog.throws(new Error('disk full'));
    const logger = { error: sinon.stub() };
    middleware = createAuthAndLogMiddleware({
      store: { insertRequestLog },
      logger,
    });

    const req = createRequest({ 'x-user': 'max@example.com' });
    const res = createResponse();
    const next = sinon.stub();

    expect(() => middleware(req, res, next)).to.not.throw();
    expect(next.calledOnce).to.equal(true);

    res.statusCode = 200;
    expect(() => res.emit('finish')).to.not.throw();
    expect(logger.error.calledOnce).to.equal(true);
  });

  it('does not log until the response finish event fires', () => {
    const req = createRequest({ 'x-user': 'max@example.com' });
    const res = createResponse();
    const next = sinon.stub();

    middleware(req, res, next);
    expect(insertRequestLog.called).to.equal(false);

    res.statusCode = 204;
    clock.tick(10);
    res.emit('finish');

    expect(insertRequestLog.calledOnce).to.equal(true);
    expect(insertRequestLog.firstCall.args[0].statusCode).to.equal(204);
    expect(insertRequestLog.firstCall.args[0].responseTimeMs).to.equal(10);
  });

  it('logs the raw x-user value even when it has surrounding spaces', () => {
    const req = createRequest({ 'x-user': '  max@example.com  ' });
    const res = createResponse();

    middleware(req, res, sinon.stub());
    res.statusCode = 200;
    res.emit('finish');

    expect(insertRequestLog.firstCall.args[0].userEmail).to.equal('  max@example.com  ');
  });

  it('does not crash a 401 response when logging fails', () => {
    insertRequestLog.throws(new Error('disk full'));
    const logger = { error: sinon.stub() };
    middleware = createAuthAndLogMiddleware({
      store: { insertRequestLog },
      logger,
    });

    const req = createRequest();
    const res = createResponse();

    expect(() => middleware(req, res, sinon.stub())).to.not.throw();
    expect(res.statusCode).to.equal(401);
    expect(logger.error.calledOnce).to.equal(true);
  });
});
