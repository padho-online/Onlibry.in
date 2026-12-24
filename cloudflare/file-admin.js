const upstream = 'https://onlibry.mdhabibul12212141.workers.dev';
const prefix = '/api/file-admin';

export async function routeFileAdmin(request, env, { verifyAdmin, forward = fetch }) {
  const url = new URL(request.url);
  const path = url.pathname.slice(prefix.length);
  const upload = path === '/upload' && request.method === 'POST';
  const list = path === '/list' && request.method === 'GET';
  const remove = /^\/delete\/(?:[a-z0-9_.!~*'()-]|%[0-9a-f]{2}){1,750}$/i.test(path) && request.method === 'DELETE';
  const requestId = /^[a-z0-9-]{8,80}$/i.test(request.headers.get('X-Request-ID') || '')
    ? request.headers.get('X-Request-ID') : crypto.randomUUID();
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Request-ID': requestId };
  const error = (status, message) => Response.json({ error: message, requestId }, { status, headers });
  if (!upload && !list && !remove) return error(404, 'File administration route not found');
  if (!request.headers.get('Authorization')?.startsWith('Bearer ')) return error(401, 'Admin access required');
  if (!env.FILE_ADMIN_UPSTREAM_SECRET) return error(503, 'File administration is unavailable');
  try {
    const admin = await verifyAdmin({ headers: Object.fromEntries(request.headers) });
    if (!admin.allowed) return error(admin.status, 'Admin access required');
    if (remove && /(?:^\.{1,2}$|[\/\\\x00-\x1f])/.test(decodeURIComponent(path.slice('/delete/'.length)))) {
      return error(400, 'Invalid file identifier');
    }
    const target = new URL(path, upstream);
    const cursor = url.searchParams.get('cursor');
    if (list && cursor) target.searchParams.set('cursor', cursor);
    const outgoing = new Headers({ 'X-Admin-Key': env.FILE_ADMIN_UPSTREAM_SECRET });
    outgoing.set('X-Request-ID', requestId);
    const idempotencyKey = request.headers.get('Idempotency-Key');
    if (upload && /^[a-z0-9_-]{8,200}$/i.test(idempotencyKey || '')) outgoing.set('Idempotency-Key', idempotencyKey);
    if (upload) {
      const type = request.headers.get('Content-Type') || '';
      if (!type.startsWith('multipart/form-data;')) return error(415, 'Expected a multipart upload');
      outgoing.set('Content-Type', type);
    }
    const response = await forward(target, {
      method: request.method,
      body: upload ? request.body : undefined,
      headers: outgoing,
      redirect: 'error',
    });
    const contentType = response.headers.get('Content-Type') || '';
    const text = await response.text();
    let body;
    try {
      if (!/^(application\/json|[\w.+-]+\/[\w.+-]+\+json)(?:\s*;|$)/i.test(contentType) || !text.trim()) throw new Error('invalid upstream response');
      body = JSON.parse(text);
    } catch {
      const rayId = response.headers.get('cf-ray');
      console.warn('[Onlibry file admin upstream]', { requestId, route: path.replace(/\/delete\/.*$/, '/delete/:file'), status: response.status, contentType: contentType.split(';')[0] || 'unknown', rayId });
      const status = response.status >= 400 ? response.status : 502;
      return Response.json({ error: 'File storage returned an invalid response', requestId, diagnostics: { status, contentType: contentType.split(';')[0] || 'unknown', rayId } }, {
        status, headers: { ...headers, ...(rayId ? { 'CF-Ray': rayId } : {}) },
      });
    }
    return Response.json(body, {
      status: response.status,
      headers: { ...headers, ...(response.headers.get('Retry-After') ? { 'Retry-After': response.headers.get('Retry-After') } : {}) },
    });
  } catch (cause) {
    console.warn('[Onlibry file admin upstream]', { requestId, route: path.replace(/\/delete\/.*$/, '/delete/:file'), issue: cause?.name || 'upstream' });
    return error(502, 'File storage is temporarily unavailable');
  }
}
