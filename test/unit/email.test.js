import { expect } from 'chai';
import { isValidUserEmail } from '../../src/validation/email.js';

describe('isValidUserEmail', () => {
  it('accepts a typical email address', () => {
    expect(isValidUserEmail('lucien@example.com')).to.equal(true);
  });

  it('accepts a short address that still has @ and a domain period', () => {
    expect(isValidUserEmail('a@b.c')).to.equal(true);
  });

  it('rejects missing, empty, and non-string values', () => {
    expect(isValidUserEmail(undefined)).to.equal(false);
    expect(isValidUserEmail('')).to.equal(false);
    expect(isValidUserEmail(null)).to.equal(false);
  });

  it('rejects values without @ or without a domain period', () => {
    expect(isValidUserEmail('lucien.example.com')).to.equal(false);
    expect(isValidUserEmail('lucien@localhost')).to.equal(false);
  });
});
