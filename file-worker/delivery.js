import { contentPrice } from '../lib/content-price.js';
const encoder = new TextEncoder();
const noStore = 'private, no-store, max-age=0';
const validKey = key => /^[a-z0-9][a-z0-9._-]{0,240}$/i.test(key);
const reply = (status, headers = {}) => new Response(null, {
  status,
  headers: {'Cache-Control': noStore, 'X-Robots-Tag': 'noindex, nofollow', ...headers}
});

export function deliveryRange(value, size) {
  if (!value) return null;
  const parts = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!parts || (!parts[1] && !parts[2]) || size === 0) return false;
  const start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]));
  const end = parts[1] && parts[2] ? Math.min(size - 1, Number(parts[2])) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end
    ? {offset: start, length: end - start + 1}
    : false;
}

async function verifyGrant(secret, token, id, mode) {
  const [expires, signature, extra] = (token || '').split('.');
  const expiry = Number(expires);
  const now = Math.floor(Date.now() / 1000);
  if (!secret || extra !== undefined || !/^\d{10}$/.test(expires) ||
      !/^[a-f0-9]{64}$/.test(signature || '') || expiry <= now || expiry > now + 900) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC',hash:'SHA-256'}, false, ['verify']);
  const bytes = Uint8Array.from(signature.match(/../g), byte => parseInt(byte, 16));
  return crypto.subtle.verify('HMAC', key, bytes, encoder.encode(JSON.stringify([id,mode,expiry])));
}

export default async function deliverPdf(request, env) {
  const url = new URL(request.url);
  if (!['GET','HEAD','OPTIONS'].includes(request.method)) return reply(405);
  const path = /^\/(?:(view|download)\/)?([^/]+)$/.exec(url.pathname);
  if (!path) return reply(404);
  let key;
  try {
    key = decodeURIComponent(path[2]).replace(/\.pdf$/i, '');
  } catch {
    return reply(404);
  }
  if (!validKey(key)) return reply(404);
  const mode = path[1] === 'download' ? 'download' : 'view';
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, If-Range',
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, ETag'
  };
  if (request.method === 'OPTIONS') return reply(204, cors);

  const row = await env.CATALOG.prepare(
    "SELECT id, price, show_on_website FROM files WHERE COALESCE(NULLIF(cloudflare_key,''),id)=? AND status='active' LIMIT 2"
  ).bind(key).all();
  if (row.results.length !== 1 || row.results[0].show_on_website !== 1) return reply(404, cors);
  const file = row.results[0];
  if (contentPrice(file.price) === null) return reply(403, cors);
  if ((contentPrice(file.price) !== 0 || mode === 'download') &&
      !(await verifyGrant(env.FILE_DELIVERY_SECRET, url.searchParams.get('grant'), file.id, mode))) {
    return reply(403, cors);
  }

  const objectKey = key + '.pdf';
  const object = await env.MY_BUCKET.head(objectKey);
  if (!object) return reply(404, cors);
  const ifRange = request.headers.get('If-Range');
  const range = deliveryRange(!ifRange || ifRange === object.httpEtag ? request.headers.get('Range') : null, object.size);
  if (range === false) return reply(416, {...cors, 'Content-Range': 'bytes */' + object.size});
  const headers = {
    ...cors,
    'Cache-Control': noStore,
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'application/pdf',
    'Content-Disposition': mode === 'download' ? 'attachment; filename="' + key + '.pdf"' : 'inline',
    'Accept-Ranges': 'bytes',
    'ETag': object.httpEtag,
    'Content-Length': String(range?.length ?? object.size)
  };
  if (range) headers['Content-Range'] = 'bytes ' + range.offset + '-' + (range.offset + range.length - 1) + '/' + object.size;
  if (request.method === 'HEAD') return new Response(null, {status: range ? 206 : 200, headers});
  const data = await env.MY_BUCKET.get(objectKey, {onlyIf:{etagMatches:object.etag}, ...(range ? {range} : {})});
  if (!data) return reply(404, cors);
  if (!data.body) return reply(412, cors);
  return new Response(data.body, {status: range ? 206 : 200, headers});
}
