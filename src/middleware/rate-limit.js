import { ErrorCodes, errorBody } from '../errors.js';

/**
 * Fixed-window per-user rate limit. In-memory and therefore per process.
 * max === 0 disables the limiter.
 *
 * @param {{
 *   windowMs: number,
 *   max: number,
 *   now?: () => number,
 *   setIntervalFn?: typeof setInterval,
 *   clearIntervalFn?: typeof clearInterval,
 * }} options
 */
export function createRateLimiter({
  windowMs,
  max,
  now = Date.now,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const buckets = new Map();
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  function cleanup() {
    const current = now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= current) buckets.delete(key);
    }
  }

  function startCleanup() {
    if (!max || timer) return;
    timer = setIntervalFn(cleanup, windowMs);
    timer.unref?.();
  }

  function stopCleanup() {
    if (!timer) return;
    clearIntervalFn(timer);
    timer = null;
  }

  /**
   * @type {import('express').RequestHandler}
   */
  function middleware(req, res, next) {
    if (!max) {
      next();
      return;
    }

    const key = String(req.userEmail || '')
      .trim()
      .toLowerCase();
    const current = now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= current) {
      bucket = { count: 0, resetAt: current + windowMs };
      buckets.set(key, bucket);
    }

    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - current) / 1000));
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Reset', String(resetSeconds));

    if (bucket.count >= max) {
      res.set('RateLimit-Remaining', '0');
      res.set('Retry-After', String(resetSeconds));
      res.status(429).json(
        errorBody(429, ErrorCodes.RATE_LIMITED, 'Too many requests; try again later'),
      );
      return;
    }

    bucket.count += 1;
    res.set('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    next();
  }

  return {
    middleware,
    startCleanup,
    stopCleanup,
    cleanup,
    buckets,
    getTimer() {
      return timer;
    },
  };
}
