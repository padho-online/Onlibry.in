import { auth } from '../config/firebase';
import { adminApiFetch } from './adminApiClient.js';
export async function instagramRequest(action, body, id) {
  if (!auth.currentUser) throw Error('Admin login required');
  const token=await auth.currentUser.getIdToken(true);
  const q=new URLSearchParams({action,...(id?{id}:{})});
  const r=await adminApiFetch(`/api/instagram?${q}`,{cache:'no-store',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify({action,...body})}:{})},{module:'InstaPublishX'});
  const x=await r.json().catch(()=>null);if(!r.ok||!x)throw Error(x?.error||`Server returned an invalid response (HTTP ${r.status}). Check Vercel runtime logs.`);return x.data;
}
