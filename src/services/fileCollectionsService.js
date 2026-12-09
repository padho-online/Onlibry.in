import { catalogAdminFetch } from './catalogAdminService';

const catalogOrigin = import.meta.env.VITE_D1_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';

async function read(response) {
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw Object.assign(Error(result?.error || 'Collections are temporarily unavailable'), { status: response.status });
  }
  return result;
}

export async function collectionsRequest(slug, params, signal) {
  const url = new URL('/api/collections' + (slug ? '/' + encodeURIComponent(slug) : ''), catalogOrigin);
  for (const [key, value] of Object.entries(params || {})) if (value) url.searchParams.set(key, value);
  return read(await fetch(url, { signal }));
}

export async function collectionAdmin(path = '', { method = 'GET', body } = {}) {
  return read(await catalogAdminFetch('/api/admin/collections' + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined
  }));
}
