import { expect } from 'chai';
import sinon from 'sinon';
import request from 'supertest';
import { AppError } from '../../src/errors.js';
import { BeerService } from '../../src/services/beer-service.js';
import { createCache } from '../../src/services/cache.js';
import { PunkClient } from '../../src/services/punk-client.js';
import { createTestContext, sampleBeer, VALID_USER } from '../helpers.js';

describe('HTTP API', () => {
  afterEach(() => {
    sinon.restore();
  });

  describe('GET /health', () => {
    it('is unauthenticated and is not written to the request log', async () => {
      const { app, store } = createTestContext();

      const res = await request(app).get('/health');

      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ status: 'ok' });
      expect(store.listRequestLogs()).to.deep.equal([]);
    });
  });

  describe('x-user middleware', () => {
    it('rejects API calls without a valid x-user header and still logs them', async () => {
      const { app, store } = createTestContext();

      const missing = await request(app).get('/api/beers').query({ name: 'ipa' });
      const invalid = await request(app)
        .get('/api/beers')
        .query({ name: 'ipa' })
        .set('x-user', 'not-an-email');

      expect(missing.status).to.equal(401);
      expect(missing.body.error.code).to.equal('UNAUTHORIZED');
      expect(invalid.status).to.equal(401);

      const logs = store.listRequestLogs();
      expect(logs).to.have.length(2);
      expect(logs[0].status_code).to.equal(401);
      expect(logs[0].user_email).to.equal(null);
      expect(logs[1].user_email).to.equal('not-an-email');
    });
  });

  describe('GET /api/beers', () => {
    it('returns 400 when name is missing or blank', async () => {
      const { app } = createTestContext();

      const missing = await request(app).get('/api/beers').set('x-user', VALID_USER);
      const blank = await request(app)
        .get('/api/beers')
        .query({ name: '   ' })
        .set('x-user', VALID_USER);

      expect(missing.status).to.equal(400);
      expect(missing.body.error.code).to.equal('VALIDATION_ERROR');
      expect(blank.status).to.equal(400);
    });

    it('returns only the five public fields for each beer', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub().resolves([
          sampleBeer({ id: 1, name: 'Punk IPA' }),
          sampleBeer({ id: 2, name: 'Punker IPA', food_pairing: ['Steak'] }),
        ]),
        getBeerById: sinon.stub(),
      };
      const { app } = createTestContext({ punkClient });

      const res = await request(app)
        .get('/api/beers')
        .query({ name: 'ipa' })
        .set('x-user', VALID_USER);

      expect(res.status).to.equal(200);
      expect(res.headers['x-cache']).to.equal('MISS');
      expect(res.body).to.deep.equal({
        query: 'ipa',
        count: 2,
        beers: [
          {
            id: 1,
            name: 'Punk IPA',
            description: 'A hoppy IPA.',
            first_brewed: '04/2007',
            food_pairing: ['Spicy carne asada'],
          },
          {
            id: 2,
            name: 'Punker IPA',
            description: 'A hoppy IPA.',
            first_brewed: '04/2007',
            food_pairing: ['Steak'],
          },
        ],
      });
      expect(Object.keys(res.body.beers[0])).to.deep.equal([
        'id',
        'name',
        'description',
        'first_brewed',
        'food_pairing',
      ]);
      expect(punkClient.searchAllBeers.calledOnceWith('ipa')).to.equal(true);
    });

    it('serves a repeated search from cache without calling Punk again', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub().resolves([sampleBeer()]),
        getBeerById: sinon.stub(),
      };
      const { app } = createTestContext({ punkClient });

      const first = await request(app)
        .get('/api/beers')
        .query({ name: 'IPA' })
        .set('x-user', VALID_USER);
      const second = await request(app)
        .get('/api/beers')
        .query({ name: ' ipa ' })
        .set('x-user', VALID_USER);

      expect(first.status).to.equal(200);
      expect(first.headers['x-cache']).to.equal('MISS');
      expect(second.status).to.equal(200);
      expect(second.headers['x-cache']).to.equal('HIT');
      expect(second.body.count).to.equal(1);
      expect(punkClient.searchAllBeers.calledOnce).to.equal(true);
    });

    it('maps a Punk outage to 503', async () => {
      const punkClient = {
        searchAllBeers: sinon
          .stub()
          .rejects(new AppError(503, 'SERVICE_UNAVAILABLE', 'Punk API is unavailable')),
        getBeerById: sinon.stub(),
      };
      const { app } = createTestContext({ punkClient });

      const res = await request(app)
        .get('/api/beers')
        .query({ name: 'ipa' })
        .set('x-user', VALID_USER);

      expect(res.status).to.equal(503);
      expect(res.body.error.code).to.equal('SERVICE_UNAVAILABLE');
    });
  });

  describe('POST /api/beers/:id/ratings', () => {
    it('creates a rating and returns 201 with a Location header', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub(),
        getBeerById: sinon.stub().resolves(sampleBeer({ id: 12 })),
      };
      const { app, store } = createTestContext({ punkClient });

      const res = await request(app)
        .post('/api/beers/12/ratings')
        .set('x-user', VALID_USER)
        .set('Content-Type', 'application/json')
        .send({ rating: 5, comments: 'Brilliant' });

      expect(res.status).to.equal(201);
      expect(res.headers.location).to.equal('/api/beers/12/ratings');
      expect(res.body).to.include({
        beer_id: 12,
        rating: 5,
        comments: 'Brilliant',
        user_email: VALID_USER,
      });
      expect(res.body.id).to.be.a('number');
      expect(store.listRatings(12)).to.have.length(1);
    });

    it('keeps repeat ratings from the same user', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub(),
        getBeerById: sinon.stub().resolves(sampleBeer({ id: 1 })),
      };
      const { app } = createTestContext({ punkClient });

      await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4 });
      await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 2, comments: 'Changed my mind' });

      const list = await request(app).get('/api/beers/1/ratings').set('x-user', VALID_USER);

      expect(list.status).to.equal(200);
      expect(list.body.count).to.equal(2);
      expect(list.body.average).to.equal(3);
      expect(list.body.ratings).to.have.length(2);
    });

    it('rejects malformed ids with 400', async () => {
      const { app } = createTestContext();

      const res = await request(app)
        .post('/api/beers/abc/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 5 });

      expect(res.status).to.equal(400);
      expect(res.body.error.code).to.equal('VALIDATION_ERROR');
    });

    it('returns 404 when Punk does not know the beer', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub(),
        getBeerById: sinon.stub().resolves(null),
      };
      const { app } = createTestContext({ punkClient });

      const res = await request(app)
        .post('/api/beers/999/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 5 });

      expect(res.status).to.equal(404);
      expect(res.body.error.code).to.equal('NOT_FOUND');
    });

    it('rejects invalid ratings with 400', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub(),
        getBeerById: sinon.stub().resolves(sampleBeer()),
      };
      const { app } = createTestContext({ punkClient });

      const cases = [{ rating: 3.5 }, { rating: '5' }, { rating: 0 }, { rating: 6 }, {}];
      for (const body of cases) {
        const res = await request(app)
          .post('/api/beers/1/ratings')
          .set('x-user', VALID_USER)
          .send(body);
        expect(res.status).to.equal(400);
        expect(res.body.error.code).to.equal('VALIDATION_ERROR');
      }
    });

    it('returns 415 when Content-Type is not JSON', async () => {
      const { app } = createTestContext();

      const res = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .set('Content-Type', 'text/plain')
        .send('rating=5');

      expect(res.status).to.equal(415);
      expect(res.body.error.code).to.equal('UNSUPPORTED_MEDIA_TYPE');
    });

    it('returns 400 for malformed JSON', async () => {
      const { app } = createTestContext();

      const res = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .set('Content-Type', 'application/json')
        .send('{');

      expect(res.status).to.equal(400);
      expect(res.body.error.code).to.equal('INVALID_JSON');
    });

    it('maps a Punk outage during id lookup to 502', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub(),
        getBeerById: sinon
          .stub()
          .rejects(new AppError(502, 'BAD_GATEWAY', 'Punk API returned an error')),
      };
      const { app } = createTestContext({ punkClient });

      const res = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4 });

      expect(res.status).to.equal(502);
      expect(res.body.error.code).to.equal('BAD_GATEWAY');
    });

    it('reuses a cached existence lookup on a second rating', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub(),
        getBeerById: sinon.stub().resolves(sampleBeer({ id: 1 })),
      };
      const { app } = createTestContext({ punkClient });

      const first = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 5 });
      const second = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4 });

      expect(first.headers['x-cache']).to.equal('MISS');
      expect(second.headers['x-cache']).to.equal('HIT');
      expect(punkClient.getBeerById.calledOnce).to.equal(true);
    });
  });

  describe('GET /api/beers/:id/ratings', () => {
    it('returns 400 for a malformed id and 404 for an unknown beer', async () => {
      const punkClient = {
        searchAllBeers: sinon.stub(),
        getBeerById: sinon.stub().resolves(null),
      };
      const { app } = createTestContext({ punkClient });

      const malformed = await request(app)
        .get('/api/beers/0/ratings')
        .set('x-user', VALID_USER);
      const unknown = await request(app)
        .get('/api/beers/999/ratings')
        .set('x-user', VALID_USER);

      expect(malformed.status).to.equal(400);
      expect(unknown.status).to.equal(404);
    });
  });

  describe('unknown routes', () => {
    it('returns the standard 404 error body', async () => {
      const { app } = createTestContext();

      const res = await request(app).get('/nope');

      expect(res.status).to.equal(404);
      expect(res.body.error.code).to.equal('NOT_FOUND');
      expect(res.body.error).to.have.keys(['code', 'message', 'details']);
    });
  });
});

describe('Punk page merge via BeerService', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('walks every Punk page and merges the results', async () => {
    const page1 = Array.from({ length: 80 }, (_, i) =>
      sampleBeer({ id: i + 1, name: `Ale ${i + 1}` }),
    );
    const page2 = [sampleBeer({ id: 81, name: 'Ale 81' })];

    const fetchImpl = sinon.stub();
    fetchImpl.onCall(0).resolves({
      status: 200,
      async text() {
        return JSON.stringify(page1);
      },
    });
    fetchImpl.onCall(1).resolves({
      status: 200,
      async text() {
        return JSON.stringify(page2);
      },
    });

    const punkClient = new PunkClient({
      baseUrl: 'https://punkapi.dev/api/v3',
      timeoutMs: 1000,
      fetchImpl,
    });
    const cache = createCache({ ttlMs: 60_000 });
    const service = new BeerService({ punkClient, cache });
    const result = await service.searchByName('ale');

    expect(result.count).to.equal(81);
    expect(result.beers[80].id).to.equal(81);
    expect(fetchImpl.calledTwice).to.equal(true);
  });
});
