import { auth } from '../config/firebase';

const gateway = import.meta.env.VITE_FILE_ADMIN_GATEWAY;
const origin = import.meta.env.VITE_CLOUDFLARE_WORKER_URL;
const legacyAdminKey = import.meta.env.VITE_CLOUDFLARE_ADMIN_KEY;

export async function requestFileAdmin(path, options) {
  if (!gateway) {
    return fetch(origin + path, { ...options, headers: { 'X-Admin-Key': legacyAdminKey } });
  }
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in again to use file administration.');
  const token = await user.getIdToken();
  return fetch(gateway + path, { ...options, headers: { Authorization: `Bearer ${token}` } });
}
