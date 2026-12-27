import { createHmac } from 'node:crypto';
import { authorMessage, isAuthorRoute } from '../blog-api/src/author-access.js';
import { realBlogOrigin } from './public-origins.js';

const prefix = '/api/blog-author';
const headers = { 'Cache-Control': 'private, no-store' };

export async function routeBlogAuthor(request, env, verifyToken, verifyAdmin) {
  const url = new URL(request.url);
  const path = url.pathname.slice(prefix.length);
  if (!isAuthorRoute(path, request.method)) return Response.json({ error: 'Blog route not found' }, { status: 404, headers });
  const token = request.headers.get('Authorization');
  if (!token?.startsWith('Bearer ')) return Response.json({ error: 'Sign in required' }, { status: 401, headers });

  let author;
  try {
    author = await verifyToken(token.slice(7));
    if (!author?.uid) throw new Error('Missing Firebase UID');
  } catch {
    return Response.json({ error: 'Sign in required' }, { status: 401, headers });
  }

  let isAdmin = false;
  const mayNeedAdmin = path === '/api/admin/posts' || path.startsWith('/api/post/id/') || (path.startsWith('/api/posts/') && ['PUT', 'DELETE'].includes(request.method));
  if (mayNeedAdmin && typeof verifyAdmin === 'function') {
    try {
      const permission = await verifyAdmin({ headers: { authorization: token } });
      isAdmin = Boolean(permission?.allowed);
    } catch {
      isAdmin = false;
    }
  }

  const secret = env.INSTAGRAM_CLEANUP_SECRET?.trim();
  if (!secret || !env.BLOG_SERVICE) return Response.json({ error: 'Blog service unavailable' }, { status: 503, headers });
  const target = new URL(realBlogOrigin);
  target.pathname = path;
  target.search = url.search;
  const forwarded = new Headers();
  const contentType = request.headers.get('Content-Type');
  if (contentType) forwarded.set('Content-Type', contentType);
  const upstream = new Request(new Request(target, request), { headers: forwarded, redirect: 'error' });
  const identity = encodeURIComponent(JSON.stringify({
    uid: author.uid,
    name: String(author.name || '').slice(0, 160),
    email: String(author.email || '').slice(0, 254),
    ...(isAdmin ? { isAdmin: true } : {}),
  }));
  const timestamp = String(Date.now());
  upstream.headers.set('X-Blog-Identity', identity);
  upstream.headers.set('X-Blog-Time', timestamp);
  upstream.headers.set('X-Blog-Signature', createHmac('sha256', secret).update(authorMessage(upstream, identity, timestamp)).digest('hex'));
  try {
    const response = await env.BLOG_SERVICE.fetch(upstream);
    const outgoing = new Headers(response.headers);
    outgoing.set('Cache-Control', headers['Cache-Control']);
    return new Response(response.body, { status: response.status, headers: outgoing });
  } catch {
    return Response.json({ error: 'Blog service unavailable' }, { status: 502, headers });
  }
}
