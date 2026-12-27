import { createHash } from 'node:crypto';
import { auth } from './firebase-admin.js';
import { isLegacyActivityExcluded } from './subscriptionx-core.js';

export default async function activityIngest(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const token = req.headers.authorization;
  if (!token?.startsWith('Bearer ')) return res.status(401).json({ error: 'Sign-in required' });
  let uid;
  try {
    ({uid} = await auth.verifyIdToken(token.slice(7), true));
  } catch {
    return res.status(401).json({ error: 'Sign-in required' });
  }
  const { EXAM_ADMIN_URL, EXAM_GATEWAY_SECRET } = process.env;
  if (!/^https:\/\/examenginex\.[a-z0-9-]+\.workers\.dev\/?$/.test(EXAM_ADMIN_URL || '') || !EXAM_GATEWAY_SECRET) {
    return res.status(503).json({ error: 'Activity service unavailable' });
  }
  const body = JSON.stringify(req.body || {});
  if (body.length > 1500) return res.status(413).json({ error: 'Activity is too large' });
  try {
    if (await isLegacyActivityExcluded(uid)) return res.json({ ok: true });
    const response = await fetch(new URL('/activity', EXAM_ADMIN_URL), {
      method:'POST',body,redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{Authorization:'Bearer '+EXAM_GATEWAY_SECRET,'Content-Type':'application/json',
        'X-Exam-Owner':'firebase:'+createHash('sha256').update(uid).digest('hex')}
    });
    return res.status(response.status).json(await response.json());
  } catch {
    return res.status(503).json({ error: 'Activity service unavailable' });
  }
}
