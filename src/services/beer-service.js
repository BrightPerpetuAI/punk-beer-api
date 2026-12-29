import { AppError, ErrorCodes } from '../errors.js';
import { beerExistsCacheKey, searchCacheKey } from './cache.js';
import { toPublicBeer } from './punk-client.js';

/**
 * @typedef {import('./punk-client.js').PunkBeer} PunkBeer
 * @typedef {ReturnType<typeof toPublicBeer>} PublicBeer
 */

export class BeerService {
  /**
   * @param {{ punkClient: { searchAllBeers: Function, getBeerById: Function }, cache: { get: Function, set: Function } }} deps
   */
  constructor({ punkClient, cache }) {
    this.punkClient = punkClient;
    this.cache = cache;
  }

  /**
   * @param {string} name
   * @returns {Promise<{ query: string, count: number, beers: PublicBeer[], cacheHit: boolean }>}
   */
  async searchByName(name) {
    const query = name.trim();
    const key = searchCacheKey(query);
    const cached = this.cache.get(key);

    if (cached) {
      return { ...cached, cacheHit: true };
    }

    const rawBeers = await this.punkClient.searchAllBeers(query);
    const beers = rawBeers.map(toPublicBeer);
    const payload = { query, count: beers.length, beers };

    this.cache.set(key, payload);

    for (const beer of beers) {
      this.cache.set(beerExistsCacheKey(beer.id), true);
    }

    return { ...payload, cacheHit: false };
  }

  /**
   * Confirm the beer exists in Punk. Existence lookups are cached; outages are not.
   *
   * @param {number} beerId
   * @returns {Promise<{ exists: boolean, cacheHit: boolean }>}
   */
  async ensureBeerExists(beerId) {
    const key = beerExistsCacheKey(beerId);
    const cached = this.cache.get(key);

    if (cached === true) {
      return { exists: true, cacheHit: true };
    }
    if (cached === false) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, `Beer ${beerId} was not found`);
    }

    const beer = await this.punkClient.getBeerById(beerId);
    if (!beer) {
      this.cache.set(key, false);
      throw new AppError(404, ErrorCodes.NOT_FOUND, `Beer ${beerId} was not found`);
    }

    this.cache.set(key, true);
    return { exists: true, cacheHit: false };
  }
}
