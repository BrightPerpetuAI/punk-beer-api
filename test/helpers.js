import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createStore } from '../src/db/store.js';
import { BeerService } from '../src/services/beer-service.js';
import { createCache } from '../src/services/cache.js';

export const VALID_USER = 'max@example.com';

/**
 * @param {Partial<{ id: number, name: string, description: string, first_brewed: string, food_pairing: string[] }>} [overrides]
 */
export function sampleBeer(overrides = {}) {
  return {
    id: 1,
    name: 'Punk IPA 2007 - 2010',
    description: 'A hoppy IPA.',
    first_brewed: '04/2007',
    food_pairing: ['Spicy carne asada'],
    abv: 6,
    ...overrides,
  };
}

/**
 * @param {object} [options]
 * @param {object} [options.punkClient]
 * @param {object} [options.store]
 * @param {object} [options.cache]
 */
export function jsonResponse(status, body) {
  return {
    status,
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

/**
 * @param {object} [options]
 * @param {object} [options.punkClient]
 * @param {object} [options.store]
 * @param {object} [options.cache]
 * @param {number} [options.cacheTtlMs]
 * @param {object} [options.config]
 * @param {object} [options.rateLimiter]
 */
export function createTestContext(options = {}) {
  const config =
    options.config ??
    loadConfig({
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      CACHE_TTL_SECONDS: '600',
      SERVE_CLIENT: 'false',
      RATE_LIMIT_MAX: '0',
      LOG_RETENTION_DAYS: '0',
    });
  const store = options.store ?? createStore(':memory:');
  const cache = options.cache ?? createCache({ ttlMs: options.cacheTtlMs ?? config.cacheTtlMs });
  const punkClient = options.punkClient ?? {
    searchAllBeers: async () => [],
    getBeerById: async () => null,
  };
  const beerService = new BeerService({ punkClient, cache });
  const app = createApp({
    config,
    store,
    cache,
    punkClient,
    beerService,
    rateLimiter: options.rateLimiter,
    logger: { error() {} },
  });

  return { app, store, cache, punkClient, beerService, config };
}
