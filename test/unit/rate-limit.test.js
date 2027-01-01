import { expect } from 'chai';
import sinon from 'sinon';
import { createRateLimiter } from '../../src/middleware/rate-limit.js';

describe('rate limiter cleanup', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('drops expired buckets and clears the cleanup timer', () => {
    const clock = { now: 1_000 };
    const limiter = createRateLimiter({
      windowMs: 1000,
      max: 2,
      now: () => clock.now,
    });

    limiter.buckets.set('max@example.com', { count: 2, resetAt: 1500 });
    limiter.startCleanup();
    expect(limiter.getTimer()).to.not.equal(null);

    clock.now = 1500;
    limiter.cleanup();
    expect(limiter.buckets.size).to.equal(0);

    limiter.stopCleanup();
    expect(limiter.getTimer()).to.equal(null);
  });
});
