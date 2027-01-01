import { expect } from 'chai';
import sinon from 'sinon';
import request from 'supertest';
import { createTestContext, sampleBeer, VALID_USER } from '../helpers.js';

describe('GET /api/beers/:id/ratings paging', () => {
  afterEach(() => {
    sinon.restore();
  });

  function beerExistsClient() {
    return {
      searchAllBeers: sinon.stub(),
      getBeerById: sinon.stub().resolves(sampleBeer({ id: 1 })),
    };
  }

  async function seed(app, ratings) {
    for (const rating of ratings) {
      const res = await request(app)
        .post('/api/beers/1/ratings')
        .set('x-user', VALID_USER)
        .send({ rating });
      expect(res.status).to.equal(201);
    }
  }

  it('defaults to the newest 20 ratings and keeps the full-set average', async () => {
    const { app } = createTestContext({ punkClient: beerExistsClient() });
    const ratings = Array.from({ length: 22 }, (_, i) => (i % 5) + 1);
    await seed(app, ratings);

    const res = await request(app).get('/api/beers/1/ratings').set('x-user', VALID_USER);
    const expectedAverage =
      Math.round((ratings.reduce((sum, value) => sum + value, 0) / ratings.length) * 100) / 100;

    expect(res.status).to.equal(200);
    expect(res.body.limit).to.equal(20);
    expect(res.body.offset).to.equal(0);
    expect(res.body.count).to.equal(22);
    expect(res.body.average).to.equal(expectedAverage);
    expect(res.body.ratings).to.have.length(20);
    expect(res.body.next_offset).to.equal(20);
    expect(res.body.ratings[0].id).to.be.greaterThan(res.body.ratings[1].id);
    expect(res.headers.link).to.equal('</api/beers/1/ratings?limit=20&offset=20>; rel="next"');
  });

  it('returns the last page and a null next_offset', async () => {
    const { app } = createTestContext({ punkClient: beerExistsClient() });
    await seed(app, [1, 2, 3, 4, 5]);

    const res = await request(app)
      .get('/api/beers/1/ratings')
      .query({ limit: 2, offset: 4 })
      .set('x-user', VALID_USER);

    expect(res.status).to.equal(200);
    expect(res.body.ratings).to.have.length(1);
    expect(res.body.ratings[0].rating).to.equal(1);
    expect(res.body.count).to.equal(5);
    expect(res.body.average).to.equal(3);
    expect(res.body.next_offset).to.equal(null);
    expect(res.headers.link).to.equal(undefined);
  });

  it('keeps count and average when the page itself is empty', async () => {
    const { app } = createTestContext({ punkClient: beerExistsClient() });
    await seed(app, [5, 1]);

    const res = await request(app)
      .get('/api/beers/1/ratings')
      .query({ limit: 20, offset: 10 })
      .set('x-user', VALID_USER);

    expect(res.body.ratings).to.deep.equal([]);
    expect(res.body.count).to.equal(2);
    expect(res.body.average).to.equal(3);
    expect(res.body.next_offset).to.equal(null);
  });

  it('accepts limit bounds 1 and 100', async () => {
    const { app } = createTestContext({ punkClient: beerExistsClient() });
    await seed(app, [4]);

    for (const limit of [1, 100]) {
      const res = await request(app)
        .get('/api/beers/1/ratings')
        .query({ limit, offset: 0 })
        .set('x-user', VALID_USER);
      expect(res.status, String(limit)).to.equal(200);
      expect(res.body.limit).to.equal(limit);
    }
  });

  const invalid = [
    { limit: '0' },
    { limit: '101' },
    { limit: '-1' },
    { limit: '1.5' },
    { limit: 'abc' },
    { offset: '-1' },
    { offset: '1.5' },
    { offset: 'nope' },
  ];

  for (const query of invalid) {
    it(`rejects paging query ${JSON.stringify(query)}`, async () => {
      const { app } = createTestContext({ punkClient: beerExistsClient() });
      const res = await request(app)
        .get('/api/beers/1/ratings')
        .query(query)
        .set('x-user', VALID_USER);
      expect(res.status).to.equal(400);
      expect(res.body.error.code).to.equal('VALIDATION_ERROR');
      expect(res.body.error.details).to.be.an('array');
    });
  }
});
