export function isAuthorRoute(path, method) {
  if (method === 'GET') return path === '/api/admin/posts' || /^\/api\/(post\/id|user\/posts)\/[^/]+$/.test(path);
  if (method === 'PUT' || method === 'DELETE') return /^\/api\/posts\/[^/]+$/.test(path);
  return method === 'POST' && ['/api/posts', '/api/upload'].includes(path);
}

export function authorMessage(request, identity, timestamp) {
  const url = new URL(request.url);
  return JSON.stringify(['blog-author-v1', request.method, url.pathname + url.search, identity, timestamp]);
}

export async function verifiedAuthor(request, secret) {
  const identity = request.headers.get('X-Blog-Identity') || '';
  const timestamp = request.headers.get('X-Blog-Time') || '';
  const signature = request.headers.get('X-Blog-Signature') || '';
  if (!secret || identity.length > 4096 || !/^\d{13}$/.test(timestamp) ||
      Math.abs(Date.now() - Number(timestamp)) > 60000 || !/^[a-f0-9]{64}$/.test(signature)) return null;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const mac = Uint8Array.from(signature.match(/../g), byte => parseInt(byte, 16));
  if (!await crypto.subtle.verify('HMAC', key, mac, encoder.encode(authorMessage(request, identity, timestamp)))) return null;

  const author = JSON.parse(decodeURIComponent(identity));
  return typeof author.uid === 'string' && author.uid.length > 0 && author.uid.length <= 128 ? author : null;
}
