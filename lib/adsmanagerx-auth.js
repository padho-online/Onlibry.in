import {auth} from './firebase-admin.js';
export async function verifyAdsAdmin(req){
 const token=req.headers.authorization;
 if(typeof token!=='string'||!token.startsWith('Bearer ')) return 401;
 try {const decoded=await auth.verifyIdToken(token.slice(7),true);
 return (process.env.ADSMANAGERX_ADMIN_UIDS||'').split(',').map(x=>x.trim()).filter(Boolean).includes(decoded.uid)?200:403;
 }catch{return 401;}
}
