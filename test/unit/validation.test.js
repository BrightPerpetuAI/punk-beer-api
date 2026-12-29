import { expect } from 'chai';
import { AppError } from '../../src/errors.js';
import {
  parseBeerId,
  parseRatingBody,
  parseSearchName,
} from '../../src/validation/beers.js';

describe('request validation', () => {
  describe('parseSearchName', () => {
    it('trims a valid name', () => {
      expect(parseSearchName('  ipa  ')).to.equal('ipa');
    });

    it('rejects missing or blank names', () => {
      expect(() => parseSearchName(undefined)).to.throw(AppError);
      expect(() => parseSearchName('   ')).to.throw(AppError);
    });
  });

  describe('parseBeerId', () => {
    it('accepts a positive integer string', () => {
      expect(parseBeerId('12')).to.equal(12);
    });

    it('rejects malformed ids', () => {
      for (const value of ['0', '-1', '01', '1.5', 'abc', '']) {
        expect(() => parseBeerId(value)).to.throw(AppError);
      }
    });
  });

  describe('parseRatingBody', () => {
    it('accepts an integer rating and optional comments', () => {
      expect(parseRatingBody({ rating: 5, comments: 'Hoppy' })).to.deep.equal({
        rating: 5,
        comments: 'Hoppy',
      });
      expect(parseRatingBody({ rating: 1 })).to.deep.equal({
        rating: 1,
        comments: null,
      });
    });

    it('rejects non-integer, out-of-range, and missing ratings', () => {
      for (const rating of [3.5, '5', 0, 6, undefined, null]) {
        expect(() => parseRatingBody({ rating })).to.throw(AppError);
      }
    });

    it('rejects unknown fields and oversized comments', () => {
      expect(() => parseRatingBody({ rating: 4, extra: true })).to.throw(AppError);
      expect(() => parseRatingBody({ rating: 4, comments: 'x'.repeat(1001) })).to.throw(AppError);
    });
  });
});
