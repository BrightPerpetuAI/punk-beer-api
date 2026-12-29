import { expect } from 'chai';
import { isValidUserEmail } from '../../src/validation/email.js';

describe('isValidUserEmail', () => {
  it('accepts a typical email address', () => {
    expect(isValidUserEmail('max@example.com')).to.equal(true);
  });

  it('accepts a short address that still has @ and a domain period', () => {
    expect(isValidUserEmail('a@b.c')).to.equal(true);
  });

  it('accepts leading and trailing spaces around an otherwise valid address', () => {
    expect(isValidUserEmail('  max@example.com  ')).to.equal(true);
  });

  it('accepts uppercase addresses', () => {
    expect(isValidUserEmail('MAX@EXAMPLE.COM')).to.equal(true);
  });

  it('accepts unicode local parts and IDN domains that still contain a dot', () => {
    expect(isValidUserEmail('用户@例子.公司')).to.equal(true);
    expect(isValidUserEmail('max@exämple.com')).to.equal(true);
  });

  it('rejects missing, empty, whitespace-only, and non-string values', () => {
    expect(isValidUserEmail(undefined)).to.equal(false);
    expect(isValidUserEmail('')).to.equal(false);
    expect(isValidUserEmail('   ')).to.equal(false);
    expect(isValidUserEmail(null)).to.equal(false);
    expect(isValidUserEmail(['max@example.com'])).to.equal(false);
  });

  it('rejects values without @ or without a domain period', () => {
    expect(isValidUserEmail('max.example.com')).to.equal(false);
    expect(isValidUserEmail('max@localhost')).to.equal(false);
  });

  it('rejects missing local part, missing domain, and multiple @', () => {
    expect(isValidUserEmail('@example.com')).to.equal(false);
    expect(isValidUserEmail('max@')).to.equal(false);
    expect(isValidUserEmail('max@@example.com')).to.equal(false);
  });

  it('rejects a domain dot at the start or end, and consecutive dots', () => {
    expect(isValidUserEmail('max@.example.com')).to.equal(false);
    expect(isValidUserEmail('max@example.')).to.equal(false);
    expect(isValidUserEmail('max@example..com')).to.equal(false);
  });
});
