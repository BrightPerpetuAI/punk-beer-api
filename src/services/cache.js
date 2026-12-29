import memoryCache from 'memory-cache';

/**
 * Thin wrapper around memory-cache so tests can inject a fake or a fresh instance.
 */
export class MemoryCache {
  /**
   * @param {{ ttlMs: number, cache?: { get: Function, put: Function, del: Function, clear: Function } }} options
   */
  constructor({ ttlMs, cache } = { ttlMs: 600_000 }) {
    this.ttlMs = ttlMs;
    this.cache = cache ?? new memoryCache.Cache();
  }

  /**
   * @param {string} key
   * @returns {unknown}
   */
  get(key) {
    const value = this.cache.get(key);
    return value === null || value === undefined ? undefined : value;
  }

  /**
   * @param {string} key
   * @param {unknown} value
   */
  set(key, value) {
    this.cache.put(key, value, this.ttlMs);
  }

  /**
   * @param {string} key
   */
  del(key) {
    this.cache.del(key);
  }

  clear() {
    this.cache.clear();
  }
}

/**
 * @param {string} term
 */
export function searchCacheKey(term) {
  return `search:${term.trim().toLowerCase()}`;
}

/**
 * @param {number} beerId
 */
export function beerExistsCacheKey(beerId) {
  return `beer:exists:${beerId}`;
}

/**
 * @param {{ ttlMs: number }} options
 */
export function createCache(options) {
  return new MemoryCache(options);
}
