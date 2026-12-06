import { auth, firestore } from './firebase-admin.js';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const D1_API_URL = process.env.D1_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');

function signGuestToken(guestId, secret) {
  const sig = createHmac('sha256', secret).update('guest:' + guestId).digest('hex');
  return `${guestId}.${sig}`;
}

function verifyGuestToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [guestId, sig] = token.split('.');
  if (!/^[a-f0-9-]{36}$/i.test(guestId) || !/^[a-f0-9]{64}$/.test(sig || '')) return null;
  const expected = createHmac('sha256', secret).update('guest:' + guestId).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return guestId;
}

async function resolveSubject(req, secret) {
  const authorization = req.headers.authorization || '';
  if (authorization.startsWith('Bearer ')) {
    try {
      const decoded = await auth.verifyIdToken(authorization.slice(7), true);
      return { kind: 'firebase', uid: decoded.uid, owner: 'firebase:' + sha256(decoded.uid) };
    } catch {
      return { error: 'Invalid session token', status: 401 };
    }
  }
  const guestHeader = req.headers['x-exam-guest'] || req.body?.guestToken || '';
  const verifiedGuest = verifyGuestToken(guestHeader, secret);
  if (verifiedGuest) {
    return { kind: 'guest', guestId: verifiedGuest, owner: 'guest:' + sha256(verifiedGuest), guestToken: guestHeader };
  }
  const newGuestId = randomUUID();
  return {
    kind: 'guest',
    guestId: newGuestId,
    owner: 'guest:' + sha256(newGuestId),
    guestToken: signGuestToken(newGuestId, secret),
    issuedGuestToken: true
  };
}

async function checkEntitlement(uid, kind, paperId) {
  try {
    const snap = await firestore.collection('users').doc(uid).get();
    const data = snap.exists ? snap.data() : {};
    if (data?.subscription?.isActive === true) {
      const end = data.subscription.endDate;
      if (!end || new Date(end) > new Date()) return true;
    }
    if (data?.isSubscribed === true) return true;
    const list = kind === 'quiz' ? data?.purchasedQuizzes : data?.purchasedMockTests;
    if (list === 'all' || (Array.isArray(list) && list.includes(paperId))) return true;
  } catch {
    // Fall through to D1 purchase verification
  }
  try {
    const url = `${D1_API_URL}/api/purchase/check?userId=${encodeURIComponent(uid)}&fileId=${encodeURIComponent(paperId)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const json = await res.json();
      if (json?.success && json?.purchased) return true;
    }
  } catch {
    // Fail closed if both entitlement stores cannot verify
  }
  return false;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const endpointUrl = process.env.EXAM_ENGINE_URL || process.env.EXAM_STAGING_URL;
  const secret = process.env.EXAM_GATEWAY_SECRET;
  if (!endpointUrl || !secret) {
    return res.status(503).json({ error: 'ExamEngineX service is not configured' });
  }

  let target;
  try {
    target = new URL(endpointUrl);
    if (target.protocol !== 'https:' || target.username || target.password || target.port ||
      !/^examenginex(?:-staging)?\.[a-z0-9-]+\.workers\.dev$/.test(target.hostname)) {
      return res.status(503).json({ error: 'Invalid ExamEngineX endpoint' });
    }
  } catch {
    return res.status(503).json({ error: 'Invalid ExamEngineX endpoint' });
  }

  const input = req.body || {};
  const pathFor = {
    catalog: () => '/catalog?' + new URLSearchParams({ kind: String(input.kind || '') }),
    crop: () => (/^crop\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(input.id) ? '/admin/assets/' + input.id : null),
    start: () => '/attempts',
    attempt: () => (/^[a-f0-9-]{36}$/i.test(input.id) ? '/attempts/' + input.id : null),
    save: () => (/^[a-f0-9-]{36}$/i.test(input.id) ? '/attempts/' + input.id + '/answers' : null),
    submit: () => (/^[a-f0-9-]{36}$/i.test(input.id) ? '/attempts/' + input.id + '/submit' : null)
  };

  if (!Object.hasOwn(pathFor, input.action)) return res.status(400).json({ error: 'Unsupported operation' });
  const path = pathFor[input.action]();
  if (!path) return res.status(400).json({ error: 'Invalid ID' });

  const subject = await resolveSubject(req, secret);
  if (subject.error) return res.status(subject.status).json({ error: subject.error });

  let entitled = 'no';
  if (input.action === 'start' && subject.kind === 'firebase' && input.data?.kind && input.data?.paperId) {
    if (await checkEntitlement(subject.uid, input.data.kind, input.data.paperId)) entitled = 'yes';
  }

  const method = ['catalog', 'attempt', 'crop'].includes(input.action) ? 'GET' : input.action === 'save' ? 'PUT' : 'POST';
  const body = method === 'GET' ? undefined : JSON.stringify(input.data || {});

  try {
    const response = await fetch(new URL(path, target), {
      method,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
      headers: {
        Authorization: 'Bearer ' + secret,
        'Content-Type': 'application/json',
        'X-Exam-Owner': subject.owner,
        'X-Exam-Entitled': entitled
      }
    });
    const payload = await response.json();
    if (subject.guestToken && response.ok && typeof payload === 'object' && payload !== null) {
      payload.guestToken = subject.guestToken;
    }
    return res.status(response.status).json(payload);
  } catch {
    return res.status(502).json({ error: 'ExamEngineX service did not respond' });
  }
}
