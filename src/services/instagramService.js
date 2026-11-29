import { auth } from '../config/firebase';
export async function instagramRequest(action, body, id) {
  if (!auth.currentUser) throw Error('Admin login required');
  const token=await auth.currentUser.getIdToken();
  const q=new URLSearchParams({action,...(id?{id}:{})});
  const r=await fetch(`/api/instagram?${q}`,{cache:'no-store',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify({action,...body})}:{})});
  const x=await r.json();if(!r.ok)throw Error(x.error||'Request failed');return x.data;
}
