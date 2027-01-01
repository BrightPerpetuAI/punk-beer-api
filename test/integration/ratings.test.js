import { expect } from 'chai';
import sinon from 'sinon';
import request from 'supertest';
import { AppError } from '../../src/errors.js';
import { COMMENTS_MAX_LENGTH } from '../../src/validation/beers.js';
import { createTestContext, sampleBeer, VALID_USER } from '../helpers.js';

function beerExistsClient(id = 1) {
  return {
    searchAllBeers: sinon.stub(),
    getBeerById: sinon.stub().callsFake(async (beerId) => (beerId === id ? sampleBeer({ id }) : null)),
  };
}

describe('ratings edge cases', () => {
  afterEach(() => {
    sinon.restore();
  });

  describe('beer id validation', () => {
    const invalidIds = ['0', '-1', '1.5', '007', ' 1', '1e2', '0x1', 'abc', '9'.repeat(40)];

    for (const id of invalidIds) {
      it(`rejects id ${JSON.stringify(id)} with 400`, async () => {
        const { app } = createTestContext({ punkClient: beerExistsClient() });
        const res = await request(app)
          .post(`/api/beers/${encodeURIComponent(id)}/ratings`)
          .set('x-user', VALID_USER)
          .send({ rating: 4 });
        expect(res.status).to.equal(400);
        expect(res.body.error.code).to.equal('VALIDATION_ERROR');
      });
    }

    it('accepts ids 1 and 415 when Punk knows the beer', async () => {
      for (const id of [1, 415]) {
        const { app } = createTestContext({ punkClient: beerExistsClient(id) });
        const res = await request(app)
          .post(`/api/beers/${id}/ratings`)
          .set('x-user', VALID_USER)
          .send({ rating: 5 });
        expect(res.status, String(id)).to.equal(201);
      }
    });

    it('returns 404 for id 416 when Punk treats it as missing', async () => {
      const { app } = createTestContext({ punkClient: beerExistsClient(1) });
      const res = await request(app)
        .post('/api/beers/416/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 5 });
      expect(res.status).to.equal(404);
    });

    it('distinguishes Punk not-found from a Punk outage', async () => {
      const missing = createTestContext({
        punkClient: { searchAllBeers: sinon.stub(), getBeerById: sinon.stub().resolves(null) },
      });
      const outage = createTestContext({
        punkClient: {
          searchAllBeers: sinon.stub(),
          getBeerById: sinon
            .stub()
            .rejects(new AppError(503, 'SERVICE_UNAVAILABLE', 'Punk API is unavailable')),
        },
      });

      const notFound = await request(missing.app)
        .post('/api/beers/12/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4 });
      const unavailable = await request(outage.app)
        .post('/api/beers/12/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4 });

      expect(notFound.status).to.equal(404);
      expect(unavailable.status).to.equal(503);
    });
  });

  describe('rating payload', () => {
    it('accepts bound ratings 1 and 5', async () => {
      const { app } = createTestContext({ punkClient: beerExistsClient() });
      for (const rating of [1, 5]) {
        const res = await request(app)
          .post('/api/beers/1/ratings')
          .set('x-user', VALID_USER)
          .send({ rating });
        expect(res.status, String(rating)).to.equal(201);
        expect(res.body.rating).to.equal(rating);
      }
    });

    const invalidRatings = [0, 6, 3.5, '5', true, null, [5], { value: 5 }];
    for (const rating of invalidRatings) {
      it(`rejects rating ${JSON.stringify(rating)}`, async () => {
        const { app } = createTestContext({ punkClient: beerExistsClient() });
        const res = await request(app)
          .post('/api/beers/1/ratings')
          .set('x-user', VALID_USER)
          .send({ rating });
        expect(res.status).to.equal(400);
      });
    }

    it('accepts missing, null, empty, whitespace, max-length, unicode, HTML, and SQL-like comments', async () => {
      const { app, store } = createTestContext({ punkClient: beerExistsClient() });
      const comments = [
        undefined,
        null,
        '',
        '   ',
        'x'.repeat(COMMENTS_MAX_LENGTH),
        '好喝 🍺',
        '<script>alert(1)</script>',
        "'; DROP TABLE ratings; --",
      ];

      for (const value of comments) {
        const body = value === undefined ? { rating: 4 } : { rating: 4, comments: value };
        const res = await request(app)
          .post('/api/beers/1/ratings')
          .set('x-user', VALID_USER)
          .send(body);
        expect(res.status, JSON.stringify(value)).to.equal(201);
        expect(res.body.comments).to.equal(value === undefined || value === null ? null : value);
      }

      expect(store.listRatings(1)).to.have.length(comments.length);
    });

    it('rejects comments longer than the maximum and non-string comments', async () => {
      const { app } = createTestContext({ punkClient: beerExistsClient() });
      const tooLong = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4, comments: 'x'.repeat(COMMENTS_MAX_LENGTH + 1) });
      const notString = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4, comments: 12 });

      expect(tooLong.status).to.equal(400);
      expect(notString.status).to.equal(400);
    });
  });

  describe('request body', () => {
    it('rejects a missing body, empty object, and array body', async () => {
      const { app } = createTestContext({ punkClient: beerExistsClient() });

      const missing = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .set('Content-Type', 'application/json');
      const empty = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({});
      const array = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send([{ rating: 5 }]);

      expect(missing.status).to.equal(400);
      expect(empty.status).to.equal(400);
      expect(array.status).to.equal(400);
    });

    it('rejects unknown fields, malformed JSON, wrong content type, and oversized bodies', async () => {
      const { app } = createTestContext({ punkClient: beerExistsClient() });

      const unknown = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4, extra: true });
      const malformed = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .set('Content-Type', 'application/json')
        .send('{');
      const wrongType = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .set('Content-Type', 'text/plain')
        .send('rating=5');
      const oversized = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating: 4, comments: 'x'.repeat(40_000) });

      expect(unknown.status).to.equal(400);
      expect(malformed.status).to.equal(400);
      expect(malformed.body.error.code).to.equal('INVALID_JSON');
      expect(wrongType.status).to.equal(415);
      expect(oversized.status).to.equal(413);
      expect(oversized.body.error.code).to.equal('PAYLOAD_TOO_LARGE');
    });
  });

  describe('persistence and averages', () => {
    it('returns the stored row, user email, and an ISO timestamp', async () => {
      const { app, store } = createTestContext({ punkClient: beerExistsClient(12) });
      const res = await request(app)
        .post('/api/beers/12/ratings')
        .set('x-user', '  MAX@EXAMPLE.COM  ')
        .send({ rating: 5, comments: 'Saved' });

      expect(res.status).to.equal(201);
      expect(res.body.user_email).to.equal('MAX@EXAMPLE.COM');
      expect(res.body.created_at).to.match(/^\d{4}-\d{2}-\d{2}T/);
      expect(store.listRatings(12)[0]).to.deep.equal(res.body);
    });

    it('returns count 0 and average null when a beer has no ratings', async () => {
      const { app } = createTestContext({ punkClient: beerExistsClient() });
      const res = await request(app).get('/api/beers/1/ratings').set('x-user', VALID_USER);

      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({
        beer_id: 1,
        count: 0,
        average: null,
        limit: 20,
        offset: 0,
        next_offset: null,
        ratings: [],
      });
    });

    it('rounds the average to two decimal places and keeps every rating from the same user', async () => {
      const { app } = createTestContext({ punkClient: beerExistsClient() });
      for (const rating of [5, 4, 4]) {
        await request(app).post('/api/beers/1/ratings').set('x-user', VALID_USER).send({ rating });
      }

      const res = await request(app).get('/api/beers/1/ratings').set('x-user', VALID_USER);
      expect(res.body.count).to.equal(3);
      expect(res.body.average).to.equal(4.33);
      expect(res.body.ratings.map((item) => item.rating)).to.deep.equal([4, 4, 5]);
    });
  });
});
