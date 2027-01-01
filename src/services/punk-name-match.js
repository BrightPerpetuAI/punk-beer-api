/**
 * Punk API v3 does not treat `beer_name` as a raw user regex. It builds a
 * fuzzy pattern by interpolating each character:
 *
 *   ''.join(f'[^ {b}]*{b}' for b in pattern)
 *
 * Backslash escapes are not honoured: `\\.` still behaves like `.`, and `\\`
 * still fails to compile. Safe searches keep using Punk. Terms that contain
 * regex metacharacters are matched locally with the same fuzzy rule, except
 * each character is matched literally.
 */

const PUNK_REGEX_META = /[.*+?^${}()|[\]\\]/;

/**
 * @param {string} term
 * @returns {boolean}
 */
export function needsLiteralPunkSearch(term) {
  return PUNK_REGEX_META.test(term);
}

/**
 * Escape regex metacharacters in a user search term.
 * Kept as a named helper so tests can document the escape set. Punk itself
 * does not honour these escapes, so searchAllBeers does not send them.
 *
 * @param {string} term
 * @returns {string}
 */
export function escapePunkBeerName(term) {
  return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeCharClass(value) {
  return value.replace(/[\\\]^-]/g, '\\$&');
}

/**
 * Same fuzzy name match Punk uses, with every user character treated literally.
 *
 * @param {string} name
 * @param {string} term
 * @returns {boolean}
 */
export function literalPunkNameMatch(name, term) {
  if (typeof name !== 'string' || typeof term !== 'string') return false;

  const parsedName = name.toLowerCase();
  const parsedTerm = term.toLowerCase().replace(/_/g, ' ');
  let pattern = '';
  for (const character of parsedTerm) {
    pattern += `[^ ${escapeCharClass(character)}]*${escapeRegExp(character)}`;
  }
  return new RegExp(pattern).test(parsedName);
}
