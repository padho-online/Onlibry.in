import {createHmac} from 'node:crypto';
import {auth} from './firebase-admin.js';

export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  const authorization=req.headers.authorization||'';
  if(!authorization.startsWith('Bearer '))return res.status(401).json({error:'Sign in to delete a draft'});
  let uid;
  try{({uid}=await auth.verifyIdToken(authorization.slice(7),true));}
  catch{return res.status(401).json({error:'Sign in to delete a draft'});}
  const id=req.body?.id;
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(id)||id.startsWith('rfx_'))
    return res.status(400).json({error:'Invalid draft'});
  const secret=process.env.INSTAGRAM_CLEANUP_SECRET?.trim();
  if(!secret)return res.status(503).json({error:'Blog draft deletion unavailable'});
  const body=JSON.stringify({operation:'delete-blog-draft',id,uid,at:Date.now()});
  const signature=createHmac('sha256',secret).update(body).digest('hex');
  try{
    const upstream=await fetch('https://onlibry-blog-api.mdhabibul12212141.workers.dev/internal/blog-draft',{
      method:'POST',body,redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json','X-Cleanup-Signature':signature}
    });
    return res.status(upstream.status).json(await upstream.json());
  }catch{return res.status(502).json({error:'Blog draft deletion unavailable'});}
}
