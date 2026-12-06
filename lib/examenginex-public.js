import { verifyExamPurchase } from './exam-paid-access.js';
import { auth } from './firebase-admin.js';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const WORKER_HOST = /^examenginex(?:-staging)?\.[a-z0-9-]+\.workers\.dev$/;
const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');

function engineUrl() {
  return process.env.EXAM_ENGINE_URL || process.env.EXAM_STAGING_URL;
}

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

function inputFrom(req) {
  if (req.method !== 'GET') return req.body || {};
  const query = req.query || {};
  return {
    action: String(query.action || ''),
    id: String(query.id || ''),
    questionId: String(query.questionId || ''),
    language: String(query.language || 'en'),
    kind: String(query.kind || '')
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });

  if (process.env.EXAM_STUDENT_CUTOVER !== 'true') return res.status(503).json({ error: 'ExamEngineX student cutover is disabled' });
  const endpointUrl = engineUrl();
  const secret = process.env.EXAM_GATEWAY_SECRET;
  if (!endpointUrl || !secret) {
    return res.status(503).json({ error: 'ExamEngineX service is not configured' });
  }

  let target;
  try {
    target = new URL(endpointUrl);
    if (target.protocol !== 'https:' || target.username || target.password || target.port || !WORKER_HOST.test(target.hostname)) {
      return res.status(503).json({ error: 'Invalid ExamEngineX endpoint' });
    }
  } catch {
    return res.status(503).json({ error: 'Invalid ExamEngineX endpoint' });
  }

  const input = inputFrom(req);
  const idOk = /^[a-f0-9-]{36}$/i.test(input.id || '');
  const query = new URLSearchParams({
    questionId: String(input.data?.questionId || input.questionId || ''),
    language: String(input.data?.language || input.language || 'en')
  });
  const pathFor = {
    catalog: () => '/catalog?' + new URLSearchParams({ kind: String(input.data?.kind || input.kind || '') }),
    start: () => '/attempts',
    attempt: () => (idOk ? '/attempts/' + input.id : null),
    save: () => (idOk ? '/attempts/' + input.id + '/answers' : null),
    submit: () => (idOk ? '/attempts/' + input.id + '/submit' : null),
    explanation: () => (idOk ? '/attempts/' + input.id + '/explanations?' + query : null)
  };

  if (!Object.hasOwn(pathFor, input.action)) return res.status(400).json({ error: 'Unsupported operation' });
  const path = pathFor[input.action]();
  if (!path) return res.status(400).json({ error: 'Invalid ID' });

  const subject = await resolveSubject(req, secret);
  if (subject.error) return res.status(subject.status).json({ error: subject.error });

  const getAction = ['catalog', 'attempt'].includes(input.action) || (input.action === 'explanation' && req.method === 'GET');
  const method = getAction ? 'GET' : input.action === 'save' ? 'PUT' : 'POST';
  const body = method === 'GET' ? undefined : JSON.stringify(
    input.action === 'explanation'
      ? { questionId: String(input.data?.questionId || input.questionId || ''), language: String(input.data?.language || input.language || 'en') }
      : (input.data || {})
  );

  try {
    const forward = (entitled) => fetch(new URL(path, target), {
      method,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
      headers: {
        Authorization: 'Bearer ' + secret,
        'Content-Type': 'application/json',
        'X-Exam-Owner': subject.owner,
        'X-Exam-Entitled': entitled ? 'yes' : 'no',
        ...(subject.guestToken ? { 'X-Exam-Guest': subject.guestToken } : {})
      }
    });
    let response = await forward(false);
    let payload = await response.json();
    if (input.action === 'start' && subject.kind === 'firebase' && response.status === 403 && payload.error === 'Paper access required' &&
        await verifyExamPurchase(subject.uid, input.data?.kind, input.data?.paperId)) {
      response = await forward(true);
      payload = await response.json();
    }
    if (subject.guestToken && response.ok && typeof payload === 'object' && payload !== null) {
      payload.guestToken = subject.guestToken;
    }
    return res.status(response.status).json(payload);
  } catch {
    return res.status(502).json({ error: 'ExamEngineX service did not respond' });
  }
}
