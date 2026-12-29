import { ErrorCodes, errorBody } from '../errors.js';
import { isValidUserEmail } from '../validation/email.js';

/**
 * @param {import('express').Request} req
 */
function requestUrl(req) {
  return req.originalUrl || req.url || '';
}

/**
 * @param {string} url
 */
function pathnameOf(url) {
  const q = url.indexOf('?');
  return q === -1 ? url : url.slice(0, q);
}

/**
 * Authenticate `/api` requests with `x-user` and persist a request log for
 * every call, including rejected ones. The store is injected so unit tests
 * can stub persistence with sinon.
 *
 * Logging failures are swallowed so a store outage cannot take down the API.
 *
 * @param {{ store: { insertRequestLog: Function }, now?: () => number, logger?: { error: Function } }} deps
 */
export function createAuthAndLogMiddleware({ store, now = Date.now, logger = console }) {
  return function authAndLog(req, res, next) {
    const startedAt = now();
    const rawUser = req.get('x-user');
    const userEmail = rawUser === undefined ? null : rawUser;
    const url = requestUrl(req);

    res.on('finish', () => {
      try {
        store.insertRequestLog({
          timestamp: new Date(startedAt).toISOString(),
          userEmail,
          method: req.method,
          path: pathnameOf(url) || req.path,
          url,
          query: req.query ?? {},
          statusCode: res.statusCode,
          responseTimeMs: Math.max(0, now() - startedAt),
          ip: req.ip || req.socket?.remoteAddress || null,
          userAgent: req.get('user-agent') || null,
        });
      } catch (error) {
        logger.error('Failed to persist request log', error);
      }
    });

    if (!isValidUserEmail(rawUser)) {
      const missing = rawUser === undefined || rawUser === '';
      res.status(401).json(
        errorBody(
          401,
          ErrorCodes.UNAUTHORIZED,
          missing
            ? 'Missing x-user header; a valid email is required'
            : 'Invalid x-user header; a valid email is required',
        ),
      );
      return;
    }

    req.userEmail = rawUser.trim();
    next();
  };
}
