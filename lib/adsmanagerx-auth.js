import {auth} from './firebase-admin.js';

export async function verifyAdsAdminIdentity(req) {
  const token = req.headers.authorization;
  if (typeof token !== 'string' || !token.startsWith('Bearer ')) return { status: 401 };
  try {
    const decoded = await auth.verifyIdToken(token.slice(7), true);
    const allowed = (globalThis.process?.env?.ADSMANAGERX_ADMIN_UIDS || '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean);
    if (!allowed.includes(decoded.uid)) return { status: 403 };
    return {
      status: 200,
      uid: decoded.uid,
      email: decoded.email || null,
      name: decoded.name || null
    };
  } catch {
    return { status: 401 };
  }
}

export async function verifyAdsAdmin(req) {
  return (await verifyAdsAdminIdentity(req)).status;
}
