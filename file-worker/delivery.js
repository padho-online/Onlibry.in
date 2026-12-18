import { deliverySecrets } from './secrets.js';
import { PREVIEW_POLICY, previewCacheKey } from '../lib/file-preview-pattern.js';

const encoder = new TextEncoder();
const noStore = 'private, no-store, max-age=0';
export const validDeliveryKey = key => typeof key === 'string' &&
  /^[a-z0-9][a-z0-9._&'()+,\p{L}\p{M}\p{S}\u2013-]{0,240}$/iu.test(key);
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

// Grants issued by the previous signer stay valid while the overlap binding is
// configured, so short-lived links and in-flight reads are not broken by the
// rotation. See docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan.
async function verifyAnyGrant(secrets, token, id, mode) {
  for (const secret of secrets) {
    if (await verifyGrant(secret, token, id, mode)) return true;
  }
  return false;
}

export default async function deliverPdf(request, env) {
  const url = new URL(request.url);
  if (!['GET','HEAD','OPTIONS'].includes(request.method)) return reply(405);
  const path = /^\/(?:(preview|view|download)\/)?([^/]+)$/.exec(url.pathname);
  if (!path) return reply(404);
  let key;
  try {
    key = decodeURIComponent(path[2]);
  } catch {
    return reply(404);
  }
  if (!validDeliveryKey(key)) return reply(404);
  const mode = path[1] === 'download' ? 'download' : path[1] === 'preview' ? 'preview' : 'view';
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, If-Range',
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, ETag'
  };
  if (request.method === 'OPTIONS') return reply(204, cors);

  const statement = env.CATALOG.prepare(
    "SELECT id, price, is_premium, show_on_website FROM files WHERE COALESCE(NULLIF(cloudflare_key,''),id)=? AND status='active' LIMIT 2"
  );
  let row = await statement.bind(key).all();
  if (row.results.length === 0 && /\.pdf$/i.test(key)) {
    key = key.slice(0, -4);
    row = await statement.bind(key).all();
  }
  if (row.results.length !== 1 || row.results[0].show_on_website !== 1) return reply(404, cors);
  const file = row.results[0];
  if (file.is_premium !== 0 && file.is_premium !== 1) return reply(403, cors);
  if ((file.is_premium === 1 || mode === 'download' || mode === 'preview') &&
      !(await verifyAnyGrant(deliverySecrets(env), url.searchParams.get('grant'), file.id, mode))) {
    return reply(403, cors);
  }

  const objectKey = key + '.pdf';
  const original = await env.MY_BUCKET.head(objectKey);
  if (!original) return reply(404, cors);
  let readKey = objectKey;
  let object = original;
  if (mode === 'preview') {
    // Preview requests only ever read the cached preview PDF. The original
    // protected PDF is never served through this route.
    const version = String(original.etag || original.httpEtag || '');
    if (!version) return reply(404, cors);
    readKey = previewCacheKey({ id: file.id, version, policy: PREVIEW_POLICY });
    object = await env.MY_BUCKET.head(readKey);
    if (!object) return reply(404, cors);
  }
  const ifRange = request.headers.get('If-Range');
  const range = deliveryRange(!ifRange || ifRange === object.httpEtag ? request.headers.get('Range') : null, object.size);
  if (range === false) return reply(416, {...cors, 'Content-Range': 'bytes */' + object.size});
  const headers = {
    ...cors,
    'Cache-Control': noStore,
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'application/pdf',
    'Content-Disposition': mode === 'download' ? "attachment; filename*=UTF-8''" +
      encodeURIComponent(key + '.pdf').replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16)) : 'inline',
    'Accept-Ranges': 'bytes',
    'ETag': object.httpEtag,
    'Content-Length': String(range?.length ?? object.size)
  };
  if (range) headers['Content-Range'] = 'bytes ' + range.offset + '-' + (range.offset + range.length - 1) + '/' + object.size;
  if (request.method === 'HEAD') return new Response(null, {status: range ? 206 : 200, headers});
  const data = await env.MY_BUCKET.get(readKey, {onlyIf:{etagMatches:object.etag}, ...(range ? {range} : {})});
  if (!data) return reply(404, cors);
  if (!data.body) return reply(412, cors);
  return new Response(data.body, {status: range ? 206 : 200, headers});
}
