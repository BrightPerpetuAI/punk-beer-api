import { AppError, ErrorCodes } from '../errors.js';

export const COMMENTS_MAX_LENGTH = 1000;
const ALLOWED_RATING_FIELDS = new Set(['rating', 'comments']);

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * Parse a beer id path parameter. Must be a positive integer with no leading zeros.
 *
 * @param {unknown} raw
 * @returns {number}
 */
export function parseBeerId(raw) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) {
    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      'Beer id must be a positive integer',
      [{ field: 'id', message: 'Must be a positive integer' }],
    );
  }

  const id = Number(raw);
  if (!Number.isSafeInteger(id)) {
    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      'Beer id must be a positive integer',
      [{ field: 'id', message: 'Must be a positive integer' }],
    );
  }
  return id;
}

export const RATINGS_DEFAULT_LIMIT = 20;
export const RATINGS_MAX_LIMIT = 100;

/**
 * @param {unknown} raw
 * @param {string} field
 * @param {{ min: number, max?: number, fallback: number }} bounds
 * @returns {number}
 */
function parseNonNegativeInt(raw, field, { min, max, fallback }) {
  if (raw === undefined) return fallback;
  if (Array.isArray(raw) || typeof raw !== 'string' || !/^(0|[1-9]\d*)$/.test(raw)) {
    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      `Query parameter "${field}" is invalid`,
      [{ field, message: 'Must be a non-negative integer' }],
    );
  }

  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || (max !== undefined && value > max)) {
    const message =
      max === undefined ? `Must be an integer >= ${min}` : `Must be an integer from ${min} to ${max}`;
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, `Query parameter "${field}" is invalid`, [
      { field, message },
    ]);
  }
  return value;
}

/**
 * @param {Record<string, unknown>} query
 * @returns {{ limit: number, offset: number }}
 */
export function parseRatingsPage(query = {}) {
  return {
    limit: parseNonNegativeInt(query.limit, 'limit', {
      min: 1,
      max: RATINGS_MAX_LIMIT,
      fallback: RATINGS_DEFAULT_LIMIT,
    }),
    offset: parseNonNegativeInt(query.offset, 'offset', {
      min: 0,
      fallback: 0,
    }),
  };
}

/**
 * @param {unknown} queryName
 * @returns {string}
 */
export function parseSearchName(queryName) {
  if (Array.isArray(queryName)) {
    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      'Query parameter "name" must be a single string',
      [{ field: 'name', message: 'Must be a single string' }],
    );
  }

  if (!isNonEmptyString(queryName)) {
    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      'Query parameter "name" is required',
      [{ field: 'name', message: 'Must be a non-empty string' }],
    );
  }

  return queryName.trim();
}

/**
 * @param {unknown} body
 * @returns {{ rating: number, comments: string | null }}
 */
export function parseRatingBody(body) {
  if (body === undefined || body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      'Request body must be a JSON object',
      [{ field: 'body', message: 'Must be a JSON object' }],
    );
  }

  /** @type {{ field: string, message: string }[]} */
  const details = [];
  const unknown = Object.keys(body).filter((key) => !ALLOWED_RATING_FIELDS.has(key));
  if (unknown.length > 0) {
    details.push({
      field: unknown.join(', '),
      message: 'Unknown field(s) are not allowed',
    });
  }

  const { rating, comments } = /** @type {{ rating?: unknown, comments?: unknown }} */ (body);

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    details.push({
      field: 'rating',
      message: 'Must be an integer between 1 and 5',
    });
  }

  /** @type {string | null} */
  let normalizedComments = null;
  if (comments !== undefined && comments !== null) {
    if (typeof comments !== 'string') {
      details.push({ field: 'comments', message: 'Must be a string' });
    } else if (comments.length > COMMENTS_MAX_LENGTH) {
      details.push({
        field: 'comments',
        message: `Must be at most ${COMMENTS_MAX_LENGTH} characters`,
      });
    } else {
      normalizedComments = comments;
    }
  }

  if (details.length > 0) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Rating payload is invalid', details);
  }

  return {
    rating: /** @type {number} */ (rating),
    comments: normalizedComments,
  };
}

/**
 * @param {import('express').Request} req
 */
export function requireJsonContentType(req) {
  const contentType = req.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new AppError(
      415,
      ErrorCodes.UNSUPPORTED_MEDIA_TYPE,
      'Content-Type must be application/json',
    );
  }
}
