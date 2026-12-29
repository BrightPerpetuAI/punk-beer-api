import { expect } from 'chai';
import sinon from 'sinon';
import { beerExistsCacheKey, createCache, searchCacheKey } from '../../src/services/cache.js';

describe('memory cache wrapper', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('normalizes search keys by trimming and lowercasing', () => {
    expect(searchCacheKey('  IPA ')).to.equal('search:ipa');
    expect(beerExistsCacheKey(12)).to.equal('beer:exists:12');
  });

  it('stores and retrieves values until cleared or deleted', () => {
    const cache = createCache({ ttlMs: 60_000 });
    cache.set('search:ipa', { count: 34 });
    expect(cache.get('search:ipa')).to.deep.equal({ count: 34 });
    cache.del('search:ipa');
    expect(cache.get('search:ipa')).to.equal(undefined);
    cache.set('search:ipa', { count: 34 });
    cache.clear();
    expect(cache.get('search:ipa')).to.equal(undefined);
  });

  it('expires entries after the configured TTL', () => {
    const clock = sinon.useFakeTimers();
    const cache = createCache({ ttlMs: 1000 });

    cache.set('search:ipa', { count: 1 });
    expect(cache.get('search:ipa')).to.deep.equal({ count: 1 });

    clock.tick(1001);
    expect(cache.get('search:ipa')).to.equal(undefined);
    clock.restore();
  });
});
