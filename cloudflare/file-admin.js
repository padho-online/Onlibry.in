const upstream = 'https://onlibry.mdhabibul12212141.workers.dev';
const prefix = '/api/file-admin';

export async function routeFileAdmin(request, env, { verifyAdmin, forward = fetch }) {
  const url = new URL(request.url);
  const path = url.pathname.slice(prefix.length);
  const upload = path === '/upload' && request.method === 'POST';
  const list = path === '/list' && request.method === 'GET';
  const remove = /^\/delete\/(?:[a-z0-9_.!~*'()-]|%[0-9a-f]{2}){1,750}$/i.test(path) && request.method === 'DELETE';
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  const error = (status, message) => Response.json({ error: message }, { status, headers });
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
    return new Response(response.body, {
      status: response.status,
      headers: { ...headers, 'Content-Type': response.headers.get('Content-Type') || 'application/json' },
    });
  } catch {
    return error(502, 'File storage is temporarily unavailable');
  }
}
