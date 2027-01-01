import { expect } from 'chai';
import sinon from 'sinon';
import request from 'supertest';
import { PunkClient } from '../../src/services/punk-client.js';
import { createTestContext, jsonResponse, sampleBeer, VALID_USER } from '../helpers.js';

describe('GET /api/beers edge cases', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('rejects a missing, empty, or whitespace-only name', async () => {
    const { app } = createTestContext();

    for (const query of [{}, { name: '' }, { name: '   ' }]) {
      const res = await request(app).get('/api/beers').query(query).set('x-user', VALID_USER);
      expect(res.status, JSON.stringify(query)).to.equal(400);
      expect(res.body.error.code).to.equal('VALIDATION_ERROR');
    }
  });

  it('rejects name when it is supplied twice', async () => {
    const { app } = createTestContext();
    const res = await request(app)
      .get('/api/beers?name=ipa&name=stout')
      .set('x-user', VALID_USER);

    expect(res.status).to.equal(400);
    expect(res.body.error.details[0].field).to.equal('name');
  });

  it('ignores unknown query parameters', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([sampleBeer()]),
      getBeerById: sinon.stub(),
    };
    const { app } = createTestContext({ punkClient });

    const res = await request(app)
      .get('/api/beers')
      .query({ name: 'ipa', page: 2, extra: 'nope' })
      .set('x-user', VALID_USER);

    expect(res.status).to.equal(200);
    expect(punkClient.searchAllBeers.calledOnceWith('ipa')).to.equal(true);
  });

  it('accepts special characters, unicode, emoji, and a very long term', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([]),
      getBeerById: sinon.stub(),
    };
    const { app } = createTestContext({ punkClient });
    const terms = ['100% IPA', 'hops & malt', "O'Hara", '"quoted"', '啤酒', '🍺', 'x'.repeat(500)];

    for (const name of terms) {
      const res = await request(app).get('/api/beers').query({ name }).set('x-user', VALID_USER);
      expect(res.status, name).to.equal(200);
      expect(res.body.query).to.equal(name);
    }
  });

  it('returns count 0 and an empty array when nothing matches', async () => {
    const { app } = createTestContext();
    const res = await request(app)
      .get('/api/beers')
      .query({ name: 'zzzznotabeer' })
      .set('x-user', VALID_USER);

    expect(res.status).to.equal(200);
    expect(res.body).to.deep.equal({ query: 'zzzznotabeer', count: 0, beers: [] });
  });

  it('caches a literal metacharacter search under the normalized user term', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([sampleBeer({ id: 2, name: 'This. Is. Lager.' })]),
      getBeerById: sinon.stub(),
    };
    const { app } = createTestContext({ punkClient });

    await request(app).get('/api/beers').query({ name: '.' }).set('x-user', VALID_USER);
    const second = await request(app).get('/api/beers').query({ name: ' . ' }).set('x-user', VALID_USER);

    expect(second.headers['x-cache']).to.equal('HIT');
    expect(punkClient.searchAllBeers.calledOnceWith('.')).to.equal(true);
  });

  it('shares a cache key across case and surrounding whitespace', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([sampleBeer()]),
      getBeerById: sinon.stub(),
    };
    const { app } = createTestContext({ punkClient });

    await request(app).get('/api/beers').query({ name: 'IPA' }).set('x-user', VALID_USER);
    const second = await request(app)
      .get('/api/beers')
      .query({ name: '  ipa  ' })
      .set('x-user', VALID_USER);

    expect(second.headers['x-cache']).to.equal('HIT');
    expect(punkClient.searchAllBeers.calledOnce).to.equal(true);
  });

  it('strips extra Punk fields and normalizes missing food_pairing', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([
        sampleBeer({ food_pairing: null, ibu: 60 }),
        sampleBeer({ id: 2, food_pairing: undefined }),
      ]),
      getBeerById: sinon.stub(),
    };
    const { app } = createTestContext({ punkClient });

    const res = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);

    expect(res.body.beers[0]).to.deep.equal({
      id: 1,
      name: 'Punk IPA 2007 - 2010',
      description: 'A hoppy IPA.',
      first_brewed: '04/2007',
      food_pairing: [],
    });
    expect(res.body.beers[1].food_pairing).to.deep.equal([]);
    expect(res.body.beers[0]).to.not.have.property('abv');
  });

  it('refetches after the cache TTL expires', async () => {
    const punkClient = {
      searchAllBeers: sinon.stub().resolves([sampleBeer()]),
      getBeerById: sinon.stub(),
    };
    const { app } = createTestContext({ punkClient, cacheTtlMs: 40 });

    const first = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const second = await request(app)
      .get('/api/beers')
      .query({ name: 'ipa' })
      .set('x-user', VALID_USER);

    expect(first.headers['x-cache']).to.equal('MISS');
    expect(second.headers['x-cache']).to.equal('MISS');
    expect(punkClient.searchAllBeers.calledTwice).to.equal(true);
  });
});

describe('GET /api/beers with a stubbed Punk HTTP client', () => {
  afterEach(() => {
    sinon.restore();
  });

  function appWithFetch(fetchImpl) {
    const punkClient = new PunkClient({
      baseUrl: 'https://punkapi.dev/api/v3',
      timeoutMs: 50,
      fetchImpl,
    });
    return createTestContext({ punkClient });
  }

  it('fetches a second page when the first page has exactly 80 beers', async () => {
    const page1 = Array.from({ length: 80 }, (_, i) => sampleBeer({ id: i + 1, name: `Ale ${i + 1}` }));
    const fetchImpl = sinon.stub();
    fetchImpl.onCall(0).resolves(jsonResponse(200, page1));
    fetchImpl.onCall(1).resolves(jsonResponse(200, []));
    const { app } = appWithFetch(fetchImpl);

    const res = await request(app).get('/api/beers').query({ name: 'ale' }).set('x-user', VALID_USER);

    expect(res.status).to.equal(200);
    expect(res.body.count).to.equal(80);
    expect(fetchImpl.calledTwice).to.equal(true);
  });

  it('merges more than 80 beers in page order', async () => {
    const page1 = Array.from({ length: 80 }, (_, i) => sampleBeer({ id: i + 1, name: `Ale ${i + 1}` }));
    const page2 = [sampleBeer({ id: 81, name: 'Ale 81' }), sampleBeer({ id: 82, name: 'Ale 82' })];
    const fetchImpl = sinon.stub();
    fetchImpl.onCall(0).resolves(jsonResponse(200, page1));
    fetchImpl.onCall(1).resolves(jsonResponse(200, page2));
    const { app } = appWithFetch(fetchImpl);

    const res = await request(app).get('/api/beers').query({ name: 'ale' }).set('x-user', VALID_USER);

    expect(res.body.count).to.equal(82);
    expect(res.body.beers.map((beer) => beer.id)).to.deep.equal(
      Array.from({ length: 82 }, (_, i) => i + 1),
    );
  });

  const failureCases = [
    ['non-array payload', jsonResponse(200, { nope: true }), 502, 'BAD_GATEWAY'],
    ['malformed JSON', jsonResponse(200, '{bad'), 502, 'BAD_GATEWAY'],
    ['Punk 500', jsonResponse(500, { error: 'nope' }), 502, 'BAD_GATEWAY'],
  ];

  for (const [label, response, status, code] of failureCases) {
    it(`maps ${label} to ${status} and does not cache the failure`, async () => {
      const fetchImpl = sinon.stub().resolves(response);
      const { app } = appWithFetch(fetchImpl);

      const first = await request(app)
        .get('/api/beers')
        .query({ name: 'ipa' })
        .set('x-user', VALID_USER);
      const second = await request(app)
        .get('/api/beers')
        .query({ name: 'ipa' })
        .set('x-user', VALID_USER);

      expect(first.status).to.equal(status);
      expect(first.body.error.code).to.equal(code);
      expect(first.body.error).to.have.keys(['code', 'message', 'details']);
      expect(second.status).to.equal(status);
      expect(fetchImpl.callCount).to.equal(2);
    });
  }

  it('maps a timeout to 503 and does not cache it', async () => {
    const fetchImpl = sinon.stub().callsFake((_url, options) => {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    });
    const { app } = appWithFetch(fetchImpl);

    const first = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);
    expect(first.status).to.equal(503);
    expect(first.body.error.code).to.equal('SERVICE_UNAVAILABLE');
  });

  it('matches a literal dot instead of treating it as a Punk wildcard', async () => {
    const fetchImpl = sinon.stub().resolves(
      jsonResponse(200, [
        sampleBeer({ id: 1, name: 'Punk IPA' }),
        sampleBeer({ id: 2, name: 'This. Is. Lager.' }),
        sampleBeer({ id: 3, name: 'Tokyo*' }),
      ]),
    );
    const { app } = appWithFetch(fetchImpl);

    const res = await request(app).get('/api/beers').query({ name: '.' }).set('x-user', VALID_USER);
    expect(res.status).to.equal(200);
    expect(res.body.query).to.equal('.');
    expect(res.body.count).to.equal(1);
    expect(res.body.beers[0].name).to.equal('This. Is. Lager.');
    expect(String(fetchImpl.firstCall.args[0])).to.not.include('beer_name');
  });

  it('returns an empty list for a backslash instead of a Punk regex failure', async () => {
    const fetchImpl = sinon.stub().resolves(jsonResponse(200, [sampleBeer({ id: 1, name: 'Punk IPA' })]));
    const { app } = appWithFetch(fetchImpl);

    const res = await request(app).get('/api/beers').query({ name: '\\' }).set('x-user', VALID_USER);
    expect(res.status).to.equal(200);
    expect(res.body).to.deep.equal({ query: '\\', count: 0, beers: [] });
  });

  it('maps a network error to 503', async () => {
    const fetchImpl = sinon.stub().rejects(new Error('ECONNRESET'));
    const { app } = appWithFetch(fetchImpl);

    const res = await request(app).get('/api/beers').query({ name: 'ipa' }).set('x-user', VALID_USER);
    expect(res.status).to.equal(503);
    expect(res.body.error.code).to.equal('SERVICE_UNAVAILABLE');
  });
});
