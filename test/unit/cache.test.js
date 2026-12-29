import { expect } from 'chai';
import { beerExistsCacheKey, createCache, searchCacheKey } from '../../src/services/cache.js';

describe('memory cache wrapper', () => {
  it('normalizes search keys by trimming and lowercasing', () => {
    expect(searchCacheKey('  IPA ')).to.equal('search:ipa');
    expect(beerExistsCacheKey(12)).to.equal('beer:exists:12');
  });

  it('stores and retrieves values until cleared', () => {
    const cache = createCache({ ttlMs: 60_000 });
    cache.set('search:ipa', { count: 34 });
    expect(cache.get('search:ipa')).to.deep.equal({ count: 34 });
    cache.clear();
    expect(cache.get('search:ipa')).to.equal(undefined);
  });
});
