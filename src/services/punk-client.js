import { AppError, ErrorCodes } from '../errors.js';
import { literalPunkNameMatch, needsLiteralPunkSearch } from './punk-name-match.js';

export const PUNK_PER_PAGE = 80;

/**
 * @typedef {object} PunkBeer
 * @property {number} id
 * @property {string} name
 * @property {string} description
 * @property {string} first_brewed
 * @property {string[]} food_pairing
 */

export class PunkClientError extends AppError {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {{ cause?: unknown }} [options]
   */
  constructor(status, code, message, options = {}) {
    super(status, code, message);
    this.name = 'PunkClientError';
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/**
 * HTTP client for Punk API v3. Uses global fetch and AbortController timeouts
 * so tests can stub `fetch` or inject a fake client at the app boundary.
 */
export class PunkClient {
  /**
   * @param {{ baseUrl: string, timeoutMs: number, fetchImpl?: typeof fetch }} options
   */
  constructor({ baseUrl, timeoutMs, fetchImpl } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  /**
   * @param {string} pathname
   * @param {Record<string, string | number | undefined>} [query]
   */
  buildUrl(pathname, query = {}) {
    const url = new URL(`${this.baseUrl}${pathname}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
    return url;
  }

  /**
   * @param {URL} url
   * @returns {Promise<{ status: number, body: unknown }>}
   */
  async request(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      let body = null;
      const text = await response.text();
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          throw new PunkClientError(
            502,
            ErrorCodes.BAD_GATEWAY,
            'Punk API returned a non-JSON response',
          );
        }
      }

      return { status: response.status, body };
    } catch (error) {
      if (error instanceof PunkClientError) throw error;

      const aborted = error instanceof Error && error.name === 'AbortError';
      throw new PunkClientError(
        503,
        ErrorCodes.SERVICE_UNAVAILABLE,
        aborted ? 'Punk API request timed out' : 'Punk API is unavailable',
        { cause: error },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetch a single page of beers.
   *
   * @param {{ page: number, perPage?: number, beerName?: string }} params
   * @returns {Promise<PunkBeer[]>}
   */
  async listBeers({ page, perPage = PUNK_PER_PAGE, beerName }) {
    const url = this.buildUrl('/beers', {
      page,
      per_page: perPage,
      beer_name: beerName,
    });
    const { status, body } = await this.request(url);

    if (status >= 500) {
      throw new PunkClientError(502, ErrorCodes.BAD_GATEWAY, 'Punk API returned an error');
    }
    if (status !== 200 || !Array.isArray(body)) {
      throw new PunkClientError(502, ErrorCodes.BAD_GATEWAY, 'Punk API returned an unexpected response');
    }

    return /** @type {PunkBeer[]} */ (body);
  }

  /**
   * Fetch every matching beer by walking pages until a short page arrives.
   *
   * @param {string} beerName
   * @returns {Promise<PunkBeer[]>}
   */
  async searchAllBeers(beerName) {
    // Punk interpolates each beer_name character into a regex and ignores
    // backslash escapes, so metacharacter searches are filtered locally.
    if (needsLiteralPunkSearch(beerName)) {
      const catalog = await this.listAllBeers();
      return catalog.filter((beer) => literalPunkNameMatch(beer.name, beerName));
    }

    return this.listAllBeers(beerName);
  }

  /**
   * Walk every Punk page. Omit beerName to read the full catalog.
   *
   * @param {string} [beerName]
   * @returns {Promise<PunkBeer[]>}
   */
  async listAllBeers(beerName) {
    /** @type {PunkBeer[]} */
    const beers = [];
    let page = 1;

    while (true) {
      const batch = await this.listBeers({
        page,
        perPage: PUNK_PER_PAGE,
        beerName,
      });
      beers.push(...batch);
      if (batch.length < PUNK_PER_PAGE) break;
      page += 1;
    }

    return beers;
  }

  /**
   * @param {number} beerId
   * @returns {Promise<PunkBeer | null>} Null when Punk reports the id as missing or out of range.
   */
  async getBeerById(beerId) {
    const url = this.buildUrl(`/beers/${beerId}`);
    const { status, body } = await this.request(url);

    if (status === 200 && body && typeof body === 'object' && !Array.isArray(body)) {
      return /** @type {PunkBeer} */ (body);
    }

    // Punk v3 returns 422 for ids outside 1..415; treat 404 the same way.
    if (status === 404 || status === 422) {
      return null;
    }

    if (status >= 500) {
      throw new PunkClientError(502, ErrorCodes.BAD_GATEWAY, 'Punk API returned an error');
    }

    throw new PunkClientError(502, ErrorCodes.BAD_GATEWAY, 'Punk API returned an unexpected response');
  }
}

/**
 * @param {{ punkApiBaseUrl: string, punkTimeoutMs: number }} config
 * @param {typeof fetch} [fetchImpl]
 */
export function createPunkClient(config, fetchImpl) {
  return new PunkClient({
    baseUrl: config.punkApiBaseUrl,
    timeoutMs: config.punkTimeoutMs,
    fetchImpl,
  });
}

/**
 * Keep only the five fields required by the public search contract.
 *
 * @param {PunkBeer} beer
 */
export function toPublicBeer(beer) {
  return {
    id: beer.id,
    name: beer.name,
    description: beer.description,
    first_brewed: beer.first_brewed,
    food_pairing: Array.isArray(beer.food_pairing) ? beer.food_pairing : [],
  };
}
