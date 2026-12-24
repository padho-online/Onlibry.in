import { auth } from '../config/firebase';
import { adminApiFetch } from './adminApiClient.js';

export async function indexxRequest(
  action,
  params = {}
) {
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Admin login required');
  }

  const token = await user.getIdToken();

  const query = new URLSearchParams({
    action,
    ...params
  });

  const response = await adminApiFetch(
    `/api/indexx?${query.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${token}`
      },
      cache: 'no-store'
    },
    { module: 'IndexX SEO' }
  );

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result.error || 'IndexX request failed'
    );
  }

  return result.data;
}
