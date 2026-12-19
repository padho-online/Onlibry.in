import { guestSampleRequest } from '../services/guestSampleRequest.js';

export const booksEnabled = typeof import.meta.env !== 'undefined' && import.meta.env.VITE_BOOKS_ENGINE_ENABLED === 'true';

export async function requestBooks(action, { params, body, user, signal } = {}) {
  const query = new URLSearchParams({ action, ...params });
  const headers = {};
  if (user) headers.Authorization = 'Bearer ' + await user.getIdToken();
  if (body) headers['Content-Type'] = 'application/json';
  const request = () => fetch('/api/books?' + query, {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, signal,
  });
  const canConsume = ['book', 'manifest', 'topic', 'search', 'offline-package'].includes(action) && !params?.details;
  const response = await (!user && canConsume ? guestSampleRequest(request, signal) : request());
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || 'Could not load Onlibry Books'), { status: response.status, code: result.code });
  return result;
}
