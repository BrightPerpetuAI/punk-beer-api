import { expect } from 'chai';
import sinon from 'sinon';
import { AppError } from '../../src/errors.js';
import { BeerService } from '../../src/services/beer-service.js';
import { createCache } from '../../src/services/cache.js';
import { sampleBeer } from '../helpers.js';

describe('BeerService', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('caches empty search results so a repeat lookup does not call Punk', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([]),
      getBeerById: sinon.stub(),
    };
    const service = new BeerService({ punkClient, cache: createCache({ ttlMs: 60_000 }) });

    const first = await service.searchByName('zzzz');
    const second = await service.searchByName('zzzz');

    expect(first).to.include({ count: 0, cacheHit: false });
    expect(first.beers).to.deep.equal([]);
    expect(second.cacheHit).to.equal(true);
    expect(punkClient.searchAllBeers.calledOnce).to.equal(true);
  });

  it('does not cache a failed search', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().rejects(new AppError(503, 'SERVICE_UNAVAILABLE', 'down')),
      getBeerById: sinon.stub(),
    };
    const cache = createCache({ ttlMs: 60_000 });
    const service = new BeerService({ punkClient, cache });

    try {
      await service.searchByName('ipa');
      expect.fail('expected search to throw');
    } catch (error) {
      expect(error.status).to.equal(503);
    }

    punkClient.searchAllBeers.resolves([sampleBeer()]);
    const result = await service.searchByName('ipa');
    expect(result.cacheHit).to.equal(false);
    expect(punkClient.searchAllBeers.calledTwice).to.equal(true);
  });

  it('caches a missing beer as not found without calling Punk again', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub(),
      getBeerById: sinon.stub().resolves(null),
    };
    const service = new BeerService({ punkClient, cache: createCache({ ttlMs: 60_000 }) });

    try {
      await service.ensureBeerExists(999);
      expect.fail('expected first lookup to throw');
    } catch (error) {
      expect(error.status).to.equal(404);
    }

    try {
      await service.ensureBeerExists(999);
      expect.fail('expected cached lookup to throw');
    } catch (error) {
      expect(error.status).to.equal(404);
    }

    expect(punkClient.getBeerById.calledOnce).to.equal(true);
  });

  it('does not cache a Punk outage during existence checks', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub(),
      getBeerById: sinon.stub().rejects(new AppError(502, 'BAD_GATEWAY', 'Punk down')),
    };
    const service = new BeerService({ punkClient, cache: createCache({ ttlMs: 60_000 }) });

    try {
      await service.ensureBeerExists(1);
      expect.fail('expected outage to throw');
    } catch (error) {
      expect(error.status).to.equal(502);
    }

    punkClient.getBeerById.resolves(sampleBeer());
    const result = await service.ensureBeerExists(1);
    expect(result).to.deep.equal({ exists: true, cacheHit: false });
    expect(punkClient.getBeerById.calledTwice).to.equal(true);
  });
});
