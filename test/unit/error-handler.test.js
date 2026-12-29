import { expect } from 'chai';
import sinon from 'sinon';
import { AppError } from '../../src/errors.js';
import {
  createErrorHandler,
  jsonErrorHandler,
  notFoundHandler,
} from '../../src/middleware/error-handler.js';

function createResponse() {
  return {
    headersSent: false,
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('error handling', () => {
  it('converts malformed JSON into a 400 AppError', () => {
    const next = sinon.stub();
    const err = new SyntaxError('Unexpected token');
    err.body = '{';
    jsonErrorHandler(err, {}, {}, next);
    expect(next.firstCall.args[0]).to.be.instanceOf(AppError);
    expect(next.firstCall.args[0].status).to.equal(400);
    expect(next.firstCall.args[0].code).to.equal('INVALID_JSON');
  });

  it('converts oversized bodies into a 413 AppError', () => {
    const next = sinon.stub();
    jsonErrorHandler({ type: 'entity.too.large' }, {}, {}, next);
    expect(next.firstCall.args[0].status).to.equal(413);
  });

  it('returns the standard body for AppError and never includes a stack', () => {
    const handler = createErrorHandler({ logger: { error() {} }, nodeEnv: 'test' });
    const res = createResponse();
    handler(new AppError(404, 'NOT_FOUND', 'missing'), {}, res, () => {});

    expect(res.statusCode).to.equal(404);
    expect(res.body).to.deep.equal({
      error: { code: 'NOT_FOUND', message: 'missing', details: [] },
    });
    expect(JSON.stringify(res.body)).to.not.match(/stack/i);
  });

  it('hides unexpected error details from the client', () => {
    const logger = { error: sinon.stub() };
    const handler = createErrorHandler({ logger, nodeEnv: 'development' });
    const res = createResponse();
    handler(new Error('secret boom'), {}, res, () => {});

    expect(res.statusCode).to.equal(500);
    expect(res.body.error.code).to.equal('INTERNAL_ERROR');
    expect(res.body.error.message).to.equal('An unexpected error occurred');
    expect(JSON.stringify(res.body)).to.not.include('secret boom');
    expect(logger.error.calledOnce).to.equal(true);
  });

  it('forwards unknown routes as a 404 AppError', () => {
    const next = sinon.stub();
    notFoundHandler({ method: 'DELETE', path: '/api/beers' }, {}, next);
    expect(next.firstCall.args[0].status).to.equal(404);
  });
});
