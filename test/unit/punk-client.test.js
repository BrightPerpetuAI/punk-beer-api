import { expect } from 'chai';
import sinon from 'sinon';
import { createPunkClient, PunkClient, toPublicBeer } from '../../src/services/punk-client.js';
import { jsonResponse } from '../helpers.js';

describe('PunkClient', () => {
  afterEach(() => {
    sinon.restore();
  });

  function clientWith(fetchImpl, timeoutMs = 1000) {
    return new PunkClient({
      baseUrl: 'https://punkapi.dev/api/v3/',
      timeoutMs,
      fetchImpl,
    });
  }

  it('builds URLs and encodes beer_name special characters', async () => {
    const fetchImpl = sinon.stub().resolves(jsonResponse(200, [{ id: 1, name: 'Punk IPA' }]));
    const client = clientWith(fetchImpl);

    await client.listBeers({ page: 1, perPage: 80, beerName: 'punk ipa & co/?' });

    const url = String(fetchImpl.firstCall.args[0]);
    expect(url).to.equal(
      'https://punkapi.dev/api/v3/beers?page=1&per_page=80&beer_name=punk+ipa+%26+co%2F%3F',
    );
  });

  it('requests Punk with page, per_page, and beer_name', async () => {
    const fetchImpl = sinon.stub().resolves(jsonResponse(200, [{ id: 1, name: 'Punk IPA' }]));
    const client = clientWith(fetchImpl);

    const beers = await client.listBeers({ page: 1, perPage: 80, beerName: 'ipa' });

    expect(beers).to.have.length(1);
    expect(String(fetchImpl.firstCall.args[0])).to.equal(
      'https://punkapi.dev/api/v3/beers?page=1&per_page=80&beer_name=ipa',
    );
  });

  it('walks every page until a short page is returned', async () => {
    const page1 = Array.from({ length: 80 }, (_, i) => ({ id: i + 1 }));
    const page2 = [{ id: 81 }, { id: 82 }];
    const fetchImpl = sinon.stub();
    fetchImpl.onCall(0).resolves(jsonResponse(200, page1));
    fetchImpl.onCall(1).resolves(jsonResponse(200, page2));

    const beers = await clientWith(fetchImpl).searchAllBeers('ale');
    expect(beers.map((beer) => beer.id)).to.deep.equal([
      ...page1.map((beer) => beer.id),
      81,
      82,
    ]);
    expect(fetchImpl.calledTwice).to.equal(true);
    expect(String(fetchImpl.secondCall.args[0])).to.include('page=2');
  });

  it('fetches a second page when the first page has exactly 80 beers', async () => {
    const page1 = Array.from({ length: 80 }, (_, i) => ({ id: i + 1 }));
    const fetchImpl = sinon.stub();
    fetchImpl.onCall(0).resolves(jsonResponse(200, page1));
    fetchImpl.onCall(1).resolves(jsonResponse(200, []));

    const beers = await clientWith(fetchImpl).searchAllBeers('ale');
    expect(beers).to.have.length(80);
    expect(fetchImpl.calledTwice).to.equal(true);
  });

  it('treats Punk 422 and 404 as a missing beer', async () => {
    const fetchImpl = sinon.stub();
    fetchImpl.onCall(0).resolves(jsonResponse(422, { detail: [] }));
    fetchImpl.onCall(1).resolves(jsonResponse(404, { detail: 'missing' }));

    const client = clientWith(fetchImpl);
    expect(await client.getBeerById(999)).to.equal(null);
    expect(await client.getBeerById(12)).to.equal(null);
  });

  it('filters metacharacter searches locally instead of sending them to Punk', async () => {
    const fetchImpl = sinon.stub().resolves(
      jsonResponse(200, [
        { id: 1, name: 'Punk IPA' },
        { id: 2, name: 'This. Is. Lager.' },
        { id: 3, name: 'Tokyo*' },
      ]),
    );
    const beers = await clientWith(fetchImpl).searchAllBeers('.');

    expect(beers.map((beer) => beer.id)).to.deep.equal([2]);
    expect(String(fetchImpl.firstCall.args[0])).to.equal(
      'https://punkapi.dev/api/v3/beers?page=1&per_page=80',
    );
    expect(String(fetchImpl.firstCall.args[0])).to.not.include('beer_name');
  });

  it('maps Punk 5xx responses to 502', async () => {
    const fetchImpl = sinon.stub().resolves(jsonResponse(503, { error: 'down' }));
    try {
      await clientWith(fetchImpl).getBeerById(1);
      expect.fail('expected getBeerById to throw');
    } catch (error) {
      expect(error.status).to.equal(502);
      expect(error.code).to.equal('BAD_GATEWAY');
    }
  });

  it('maps a non-array list payload and malformed JSON to 502', async () => {
    const objectFetch = sinon.stub().resolves(jsonResponse(200, { beers: [] }));
    const badJsonFetch = sinon.stub().resolves(jsonResponse(200, '{nope'));

    try {
      await clientWith(objectFetch).listBeers({ page: 1 });
      expect.fail('expected non-array to throw');
    } catch (error) {
      expect(error.status).to.equal(502);
    }

    try {
      await clientWith(badJsonFetch).listBeers({ page: 1 });
      expect.fail('expected malformed JSON to throw');
    } catch (error) {
      expect(error.status).to.equal(502);
      expect(error.message).to.match(/non-JSON/);
    }
  });

  it('maps timeouts to 503 and aborts the request', async () => {
    const fetchImpl = sinon.stub().callsFake((_url, options) => {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    });

    try {
      await clientWith(fetchImpl, 20).listBeers({ page: 1 });
      expect.fail('expected listBeers to throw');
    } catch (error) {
      expect(error.status).to.equal(503);
      expect(error.code).to.equal('SERVICE_UNAVAILABLE');
      expect(error.message).to.match(/timed out/);
    }
  });

  it('maps network errors to 503', async () => {
    const fetchImpl = sinon.stub().rejects(new Error('ECONNREFUSED'));
    try {
      await clientWith(fetchImpl).listBeers({ page: 1 });
      expect.fail('expected listBeers to throw');
    } catch (error) {
      expect(error.status).to.equal(503);
      expect(error.message).to.match(/unavailable/);
    }
  });

  it('strips every field except the five public beer fields', () => {
    expect(
      toPublicBeer({
        id: 1,
        name: 'Punk IPA',
        description: 'Hoppy',
        first_brewed: '04/2007',
        food_pairing: null,
        abv: 6,
      }),
    ).to.deep.equal({
      id: 1,
      name: 'Punk IPA',
      description: 'Hoppy',
      first_brewed: '04/2007',
      food_pairing: [],
    });
  });

  it('createPunkClient uses config values', () => {
    const client = createPunkClient({
      punkApiBaseUrl: 'https://example.test/api/v3',
      punkTimeoutMs: 1234,
    });
    expect(client.baseUrl).to.equal('https://example.test/api/v3');
    expect(client.timeoutMs).to.equal(1234);
  });
});
