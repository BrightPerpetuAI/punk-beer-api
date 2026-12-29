/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown, user: string }} options
 */
export async function apiRequest(path, { method = 'GET', body, user }) {
  const headers = {
    Accept: 'application/json',
    'x-user': user,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = new Error(payload?.error?.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.body = payload;
    throw error;
  }

  return payload;
}

/**
 * @param {unknown} error
 * @returns {string}
 */
export function formatApiError(error) {
  const details = error?.body?.error?.details;
  if (Array.isArray(details) && details.length > 0) {
    return details
      .map((item) => (item.field ? `${item.field}: ${item.message}` : item.message))
      .join(' ');
  }
  return error?.message || 'Something went wrong';
}

/**
 * Minimum check matching the API: "@" plus a period in the domain.
 * @param {string} value
 */
export function isValidUserEmail(value) {
  if (typeof value !== 'string') return false;
  const email = value.trim();
  if (!email || /\s/.test(email)) return false;
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@')) return false;
  const domain = email.slice(at + 1);
  const dot = domain.indexOf('.');
  return Boolean(email.slice(0, at) && domain && dot > 0 && dot < domain.length - 1);
}
