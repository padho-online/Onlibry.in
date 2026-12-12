export const booksEnabled = typeof import.meta.env !== 'undefined' && import.meta.env.VITE_BOOKS_ENGINE_ENABLED === 'true';

export async function requestBooks(action, { params, body, user, signal } = {}) {
  const query = new URLSearchParams({ action, ...params });
  const headers = {};
  if (user) headers.Authorization = 'Bearer ' + await user.getIdToken();
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/books?' + query, {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, signal,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || 'Could not load Onlibry Books'), { status: response.status });
  return result;
}
