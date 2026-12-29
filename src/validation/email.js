/**
 * Minimum rule from the brief: the header must contain "@" and a period that
 * denotes a domain. The implementation also rejects whitespace, a missing
 * local part, and a domain whose dot is leading or trailing.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidUserEmail(value) {
  if (typeof value !== 'string') return false;

  const email = value.trim();
  if (!email || /\s/.test(email)) return false;

  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@')) return false;

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!local || !domain) return false;

  const dot = domain.indexOf('.');
  return dot > 0 && dot < domain.length - 1 && !domain.includes('..');
}
