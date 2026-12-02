import { verifyIndexXAdmin } from './indexx-auth.js';
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(req.method !== 'GET') return res.status(405).json({success:false,error:'Method not allowed'});
  const permission=await verifyIndexXAdmin(req);
  if(!permission.allowed) return res.status(permission.status).json({success:false,error:'Access denied'});
  try {
    const secret=process.env.RFX_AI_ADMIN_SECRET;
    if(!secret) throw Error('Missing Worker secret');
    const base='https://onlibry-recruitfetchx-ai.mdhabibul12212141.workers.dev';
    const paths=['health','sources','usage','candidates','automation'];
    const results=await Promise.all(paths.map(async path=>{
      const r=await fetch(`${base}/${path}`,{headers:{Authorization:`Bearer ${secret}`},redirect:'error',signal:AbortSignal.timeout(12000)});
      const x=await r.json(); if(!r.ok||!x.success)throw Error('Worker unavailable'); return [path,x];
    }));
    return res.status(200).json({success:true,data:Object.fromEntries(results)});
  } catch {return res.status(502).json({success:false,error:'RecruitFetchX AI unavailable. Check Worker and RFX_AI_ADMIN_SECRET.'});}
}
