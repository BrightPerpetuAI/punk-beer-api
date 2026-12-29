import { expect } from 'chai';
import { AppError } from '../../src/errors.js';
import {
  COMMENTS_MAX_LENGTH,
  parseBeerId,
  parseRatingBody,
  parseSearchName,
  requireJsonContentType,
} from '../../src/validation/beers.js';

describe('request validation', () => {
  describe('parseSearchName', () => {
    it('trims a valid name', () => {
      expect(parseSearchName('  ipa  ')).to.equal('ipa');
    });

    it('keeps special characters, unicode, and emoji', () => {
      expect(parseSearchName('100% IPA & "Hops"')).to.equal('100% IPA & "Hops"');
      expect(parseSearchName("O'Hara")).to.equal("O'Hara");
      expect(parseSearchName('啤酒 🍺')).to.equal('啤酒 🍺');
    });

    it('rejects missing, empty, or blank names', () => {
      expect(() => parseSearchName(undefined)).to.throw(AppError);
      expect(() => parseSearchName('')).to.throw(AppError);
      expect(() => parseSearchName('   ')).to.throw(AppError);
    });

    it('rejects name when it is passed twice as an array', () => {
      expect(() => parseSearchName(['ipa', 'stout'])).to.throw(AppError);
    });
  });

  describe('parseBeerId', () => {
    it('accepts the catalog bounds 1 and 415', () => {
      expect(parseBeerId('1')).to.equal(1);
      expect(parseBeerId('415')).to.equal(415);
    });

    it('accepts 416 as a syntactically valid id; existence is checked later', () => {
      expect(parseBeerId('416')).to.equal(416);
    });

    it('rejects malformed ids', () => {
      for (const value of [
        '0',
        '-1',
        '01',
        '007',
        '1.5',
        'abc',
        '',
        ' 1',
        '1 ',
        '1e2',
        '0x1',
        '9007199254740993',
        '9'.repeat(40),
      ]) {
        expect(() => parseBeerId(value), value).to.throw(AppError);
      }
    });
  });

  describe('parseRatingBody', () => {
    it('accepts bound ratings 1 and 5', () => {
      expect(parseRatingBody({ rating: 1 }).rating).to.equal(1);
      expect(parseRatingBody({ rating: 5 }).rating).to.equal(5);
    });

    it('treats missing or null comments as null and keeps empty or whitespace comments', () => {
      expect(parseRatingBody({ rating: 3 }).comments).to.equal(null);
      expect(parseRatingBody({ rating: 3, comments: null }).comments).to.equal(null);
      expect(parseRatingBody({ rating: 3, comments: '' }).comments).to.equal('');
      expect(parseRatingBody({ rating: 3, comments: '   ' }).comments).to.equal('   ');
    });

    it('accepts comments at the maximum length, including unicode and emoji', () => {
      const max = 'x'.repeat(COMMENTS_MAX_LENGTH);
      expect(parseRatingBody({ rating: 4, comments: max }).comments).to.equal(max);
      expect(parseRatingBody({ rating: 4, comments: '好喝 🍺' }).comments).to.equal('好喝 🍺');
    });

    it('stores HTML and SQL-like comments verbatim', () => {
      const html = '<script>alert(1)</script>';
      const sql = "'; DROP TABLE ratings; --";
      expect(parseRatingBody({ rating: 2, comments: html }).comments).to.equal(html);
      expect(parseRatingBody({ rating: 2, comments: sql }).comments).to.equal(sql);
    });

    it('rejects non-integer, out-of-range, and missing ratings', () => {
      for (const rating of [3.5, '5', 0, 6, undefined, null, true, [5], { value: 5 }, Number.NaN]) {
        expect(() => parseRatingBody({ rating }), String(rating)).to.throw(AppError);
      }
    });

    it('rejects a missing body, array body, unknown fields, and oversized comments', () => {
      expect(() => parseRatingBody(undefined)).to.throw(AppError);
      expect(() => parseRatingBody([])).to.throw(AppError);
      expect(() => parseRatingBody({ rating: 4, extra: true })).to.throw(AppError);
      expect(() =>
        parseRatingBody({ rating: 4, comments: 'x'.repeat(COMMENTS_MAX_LENGTH + 1) }),
      ).to.throw(AppError);
      expect(() => parseRatingBody({ rating: 4, comments: 12 })).to.throw(AppError);
    });
  });

  describe('requireJsonContentType', () => {
    it('accepts application/json with a charset', () => {
      expect(() =>
        requireJsonContentType({ get: () => 'application/json; charset=utf-8' }),
      ).to.not.throw();
    });

    it('rejects a missing or non-JSON content type', () => {
      expect(() => requireJsonContentType({ get: () => undefined })).to.throw(AppError);
      expect(() => requireJsonContentType({ get: () => 'text/plain' })).to.throw(AppError);
    });
  });
});
