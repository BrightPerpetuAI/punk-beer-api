import { expect } from 'chai';
import {
  escapePunkBeerName,
  literalPunkNameMatch,
  needsLiteralPunkSearch,
} from '../../src/services/punk-name-match.js';

describe('Punk name matching', () => {
  it('escapes regex metacharacters in a user term', () => {
    expect(escapePunkBeerName('ipa')).to.equal('ipa');
    expect(escapePunkBeerName('punk ipa')).to.equal('punk ipa');
    expect(escapePunkBeerName('.')).to.equal('\\.');
    expect(escapePunkBeerName('2.0')).to.equal('2\\.0');
    expect(escapePunkBeerName('a+b?(c)[d]*')).to.equal('a\\+b\\?\\(c\\)\\[d\\]\\*');
    expect(escapePunkBeerName('\\')).to.equal('\\\\');
  });

  it('flags only terms that Punk would treat as regex syntax', () => {
    expect(needsLiteralPunkSearch('ipa')).to.equal(false);
    expect(needsLiteralPunkSearch('punk ipa')).to.equal(false);
    expect(needsLiteralPunkSearch('.')).to.equal(true);
    expect(needsLiteralPunkSearch('\\')).to.equal(true);
    expect(needsLiteralPunkSearch('Tokyo*')).to.equal(true);
  });

  it('matches metacharacters literally with the same fuzzy rule Punk uses', () => {
    expect(literalPunkNameMatch('This. Is. Lager.', '.')).to.equal(true);
    expect(literalPunkNameMatch('Punk IPA 2007 - 2010', '.')).to.equal(false);
    expect(literalPunkNameMatch('Prototype Pils 2.0', '2.0')).to.equal(true);
    expect(literalPunkNameMatch('Punk IPA 2007 - 2010', '2.0')).to.equal(false);
    expect(literalPunkNameMatch('Tokyo*', '*')).to.equal(true);
    expect(literalPunkNameMatch('Punk IPA', '\\')).to.equal(false);
    expect(literalPunkNameMatch("Mr.Miyagi's Wasabi Stout", 'mr.miyagi')).to.equal(true);
  });
});
