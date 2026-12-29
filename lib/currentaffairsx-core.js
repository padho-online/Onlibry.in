import { auth, firestore } from './firebase-admin.js';

const FORWARDED_QUERY_KEYS = [
  'view', 'page', 'search', 'id', 'limit', 'before', 'afterPublished', 'afterId',
  'day', 'sort', 'category', 'date', 'dateFrom', 'dateTo', 'range', 'filter',
  'cursor', 'projection'
];

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = String(req.headers.authorization || '');
  if (!token.startsWith('Bearer ')) return res.status(401).json({ error: 'Login required' });
  let user;
  try {
    user = await auth.verifyIdToken(token.slice(7), true);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session. Sign in again.' });
  }

  try {
    const profile = await firestore.collection('users').doc(user.uid).get();
    if (profile.data()?.isAdmin !== true) return res.status(403).json({ error: 'Forbidden' });
  } catch {
    return res.status(503).json({ error: 'Current Affairs admin access is temporarily unavailable' });
  }

  const secret = process.env.CAX_ADMIN_SECRET;
  const base = process.env.CAX_WORKER_URL;
  let endpoint;
  try {
    const configured = new URL(base);
    if (configured.protocol !== 'https:' || configured.username || configured.password || !secret) {
      throw Error('Invalid Current Affairs configuration');
    }
    endpoint = new URL('/admin', configured);
  } catch {
    return res.status(503).json({ error: 'Current Affairs admin service is unconfigured' });
  }

  for (const key of FORWARDED_QUERY_KEYS) {
    if (typeof req.query?.[key] === 'string') endpoint.searchParams.set(key, req.query[key]);
  }
  try {
    const response = await fetch(endpoint, {
      method: req.method,
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      ...(req.method === 'POST' ? { body: typeof req.body === 'string' ? req.body : JSON.stringify(req.body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(req.method === 'GET' ? 12000 : 25000)
    });
    let payload;
    try {
      payload = await response.json();
    } catch {
      return res.status(502).json({ success: false, error: 'Current Affairs Worker did not return a valid response' });
    }
    if ([401, 403].includes(response.status)) {
      return res.status(502).json({ success: false, error: 'Current Affairs Worker rejected the server credential' });
    }
    return res.status(response.status).json(payload);
  } catch {
    return res.status(502).json({ success: false, error: 'Current Affairs Worker did not return a valid response' });
  }
}
