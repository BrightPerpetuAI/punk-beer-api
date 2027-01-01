import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {string | undefined} value
 * @param {number} fallback
 */
function intFromEnv(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * @typedef {object} AppConfig
 * @property {number} port
 * @property {string} nodeEnv
 * @property {string} databasePath
 * @property {string} punkApiBaseUrl
 * @property {number} punkTimeoutMs
 * @property {number} cacheTtlMs
 * @property {boolean} serveClient
 * @property {string} clientDistPath
 * @property {number} logRetentionDays
 * @property {number} logCleanupIntervalMs
 * @property {number} rateLimitWindowMs
 * @property {number} rateLimitMax
 */

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {AppConfig}
 */
export function loadConfig(env = process.env) {
  const cacheTtlSeconds = intFromEnv(env.CACHE_TTL_SECONDS, 600);

  return {
    port: intFromEnv(env.PORT, 3000),
    nodeEnv: env.NODE_ENV || 'development',
    databasePath:
      env.DATABASE_PATH === ':memory:'
        ? ':memory:'
        : env.DATABASE_PATH
          ? path.resolve(env.DATABASE_PATH)
          : path.join(rootDir, 'data', 'app.db'),
    punkApiBaseUrl: (env.PUNK_API_BASE_URL || 'https://punkapi.dev/api/v3').replace(/\/$/, ''),
    punkTimeoutMs: intFromEnv(env.PUNK_TIMEOUT_MS, 8000),
    cacheTtlMs: Math.max(cacheTtlSeconds, 1) * 1000,
    serveClient: env.SERVE_CLIENT !== 'false',
    clientDistPath: path.join(rootDir, 'client', 'dist'),
    logRetentionDays: nonNegativeInt(env.LOG_RETENTION_DAYS, 30),
    logCleanupIntervalMs: positiveInt(env.LOG_CLEANUP_INTERVAL_MS, 3_600_000),
    rateLimitWindowMs: positiveInt(env.RATE_LIMIT_WINDOW_MS, 60_000),
    rateLimitMax: nonNegativeInt(env.RATE_LIMIT_MAX, 60),
  };
}

/**
 * @param {string | undefined} value
 * @param {number} fallback
 */
function nonNegativeInt(value, fallback) {
  const parsed = intFromEnv(value, fallback);
  return parsed >= 0 ? parsed : fallback;
}

/**
 * @param {string | undefined} value
 * @param {number} fallback
 */
function positiveInt(value, fallback) {
  const parsed = intFromEnv(value, fallback);
  return parsed > 0 ? parsed : fallback;
}

export { rootDir };
