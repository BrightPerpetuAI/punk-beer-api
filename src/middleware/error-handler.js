import { AppError, ErrorCodes, errorBody } from '../errors.js';

/**
 * Convert body-parser / Express JSON failures into AppError instances.
 *
 * @type {import('express').ErrorRequestHandler}
 */
export function jsonErrorHandler(err, _req, _res, next) {
  if (err instanceof SyntaxError && 'body' in err) {
    next(new AppError(400, ErrorCodes.INVALID_JSON, 'Request body must be valid JSON'));
    return;
  }

  if (err?.type === 'entity.too.large') {
    next(new AppError(413, ErrorCodes.PAYLOAD_TOO_LARGE, 'Request body is too large'));
    return;
  }

  next(err);
}

/**
 * @type {import('express').RequestHandler}
 */
export function notFoundHandler(req, _res, next) {
  next(new AppError(404, ErrorCodes.NOT_FOUND, `Route ${req.method} ${req.path} was not found`));
}

/**
 * Central error handler. Never leaks stack traces to clients.
 *
 * @param {{ logger?: { error: Function }, nodeEnv?: string }} [options]
 * @returns {import('express').ErrorRequestHandler}
 */
export function createErrorHandler({ logger = console, nodeEnv = 'development' } = {}) {
  return function errorHandler(err, _req, res, _next) {
    if (res.headersSent) {
      logger.error('Error after headers were sent', err);
      return;
    }

    if (err instanceof AppError) {
      res.status(err.status).json(errorBody(err.status, err.code, err.message, err.details));
      return;
    }

    if (nodeEnv !== 'test') {
      logger.error(err);
    }

    res
      .status(500)
      .json(errorBody(500, ErrorCodes.INTERNAL_ERROR, 'An unexpected error occurred'));
  };
}
