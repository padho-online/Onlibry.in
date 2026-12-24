import { auth } from '../config/firebase';
import { adminApiFetch } from './adminApiClient.js';

export async function requestFileAdmin(path, options = {}, requestOptions = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in again to use file administration.');
  const token = await user.getIdToken();
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return adminApiFetch('/api/file-admin' + path, { ...options, headers }, { module: 'Files', ...requestOptions });
}
