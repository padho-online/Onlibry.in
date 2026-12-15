import { auth } from './firebase-admin.js';
import { verifyIndexXAdmin } from './indexx-auth.js';

function accountView(account, protectedIds) {
  return {
    uid: account.uid,
    email: account.email || '',
    displayName: account.displayName || '',
    emailVerified: account.emailVerified,
    disabled: account.disabled,
    protected: protectedIds.has(account.uid) || account.customClaims?.admin === true,
    createdAt: account.metadata.creationTime || null,
    lastSignInAt: account.metadata.lastSignInTime || null
  };
}

export default async function usersAdmin(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const admin = await verifyIndexXAdmin(req);
  if (!admin.allowed) return res.status(admin.status).json({ error: 'Admin access required' });

  const { action, cursor, query, uid, disabled } = req.body || {};
  const protectedIds = new Set((process.env.INDEXX_ADMIN_UIDS || '').split(',').map(value => value.trim()).filter(Boolean));
  protectedIds.add(admin.uid);
  try {
    if (action === 'list') {
      if (cursor != null && (typeof cursor !== 'string' || cursor.length > 2048)) {
        return res.status(400).json({ error: 'Invalid page cursor' });
      }
      const page = await auth.listUsers(1000, cursor || undefined);
      const accounts = page.users
        .map(account => accountView(account, protectedIds))
        .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
      return res.json({ accounts, cursor: page.pageToken || null });
    }
    if (action === 'search') {
      if (typeof query !== 'string' || !query.trim() || query.trim().length > 320) {
        return res.status(400).json({ error: 'Enter an exact email address or UID' });
      }
      const value = query.trim();
      const account = value.includes('@') ? await auth.getUserByEmail(value) : await auth.getUser(value);
      return res.json({ accounts: [accountView(account, protectedIds)] });
    }
    if (action !== 'setDisabled' && action !== 'revokeSessions') {
      return res.status(400).json({ error: 'Unsupported action' });
    }
    if (typeof uid !== 'string' || !uid.trim() || uid.length > 128 ||
        (action === 'setDisabled' && typeof disabled !== 'boolean')) {
      return res.status(400).json({ error: 'Invalid account action' });
    }
    const account = await auth.getUser(uid);
    if (accountView(account, protectedIds).protected) {
      return res.status(403).json({ error: 'This administrator account is protected' });
    }
    if (action === 'revokeSessions') {
      await auth.revokeRefreshTokens(uid);
      return res.json({ account: accountView(account, protectedIds) });
    }
    const updated = await auth.updateUser(uid, { disabled });
    return res.json({ account: accountView(updated, protectedIds) });
  } catch (error) {
    if (error.code === 'auth/user-not-found') {
      return action === 'search' ? res.json({ accounts: [] }) : res.status(404).json({ error: 'Account not found' });
    }
    if (['auth/invalid-page-token', 'auth/invalid-email', 'auth/invalid-uid'].includes(error.code)) {
      return res.status(400).json({ error: 'Invalid email, UID, or page cursor' });
    }
    console.error('User management request failed', error.code);
    return res.status(503).json({ error: 'Account service unavailable. Try again.' });
  }
}
