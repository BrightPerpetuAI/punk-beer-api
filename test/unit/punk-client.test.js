import { expect } from 'chai';
import sinon from 'sinon';
import { PunkClient } from '../../src/services/punk-client.js';

function jsonResponse(status, body) {
  return {
    status,
    async text() {
      return JSON.stringify(body);
    },
  };
}

describe('PunkClient', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('requests Punk with page, per_page, and beer_name', async () => {
    const fetchImpl = sinon.stub().resolves(jsonResponse(200, [{ id: 1, name: 'Punk IPA' }]));
    const client = new PunkClient({
      baseUrl: 'https://punkapi.dev/api/v3',
      timeoutMs: 1000,
      fetchImpl,
    });

    const beers = await client.listBeers({ page: 1, perPage: 80, beerName: 'ipa' });

    expect(beers).to.have.length(1);
    const url = fetchImpl.firstCall.args[0];
    expect(String(url)).to.equal(
      'https://punkapi.dev/api/v3/beers?page=1&per_page=80&beer_name=ipa',
    );
  });

  it('walks every page until a short page is returned', async () => {
    const page1 = Array.from({ length: 80 }, (_, i) => ({ id: i + 1 }));
    const page2 = [{ id: 81 }, { id: 82 }];
    const fetchImpl = sinon.stub();
    fetchImpl.onCall(0).resolves(jsonResponse(200, page1));
    fetchImpl.onCall(1).resolves(jsonResponse(200, page2));

    const client = new PunkClient({
      baseUrl: 'https://punkapi.dev/api/v3',
      timeoutMs: 1000,
      fetchImpl,
    });

    const beers = await client.searchAllBeers('ale');
    expect(beers).to.have.length(82);
    expect(fetchImpl.calledTwice).to.equal(true);
    expect(String(fetchImpl.secondCall.args[0])).to.include('page=2');
  });

  it('treats Punk 422 and 404 as a missing beer', async () => {
    const fetchImpl = sinon.stub();
    fetchImpl.onCall(0).resolves(jsonResponse(422, { detail: [] }));
    fetchImpl.onCall(1).resolves(jsonResponse(404, { detail: 'missing' }));

    const client = new PunkClient({
      baseUrl: 'https://punkapi.dev/api/v3',
      timeoutMs: 1000,
      fetchImpl,
    });

    expect(await client.getBeerById(999)).to.equal(null);
    expect(await client.getBeerById(12)).to.equal(null);
  });

  it('maps Punk 5xx responses to 502', async () => {
    const fetchImpl = sinon.stub().resolves(jsonResponse(503, { error: 'down' }));
    const client = new PunkClient({
      baseUrl: 'https://punkapi.dev/api/v3',
      timeoutMs: 1000,
      fetchImpl,
    });

    try {
      await client.getBeerById(1);
      expect.fail('expected getBeerById to throw');
    } catch (error) {
      expect(error.status).to.equal(502);
      expect(error.code).to.equal('BAD_GATEWAY');
    }
  });

  it('maps timeouts to 503', async () => {
    const fetchImpl = sinon.stub().callsFake((_url, options) => {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    });

    const client = new PunkClient({
      baseUrl: 'https://punkapi.dev/api/v3',
      timeoutMs: 20,
      fetchImpl,
    });

    try {
      await client.listBeers({ page: 1 });
      expect.fail('expected listBeers to throw');
    } catch (error) {
      expect(error.status).to.equal(503);
      expect(error.code).to.equal('SERVICE_UNAVAILABLE');
    }
  });
});
