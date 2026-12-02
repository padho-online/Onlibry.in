import { verifyIndexXAdmin } from '../lib/indexx-auth.js';
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(req.method !== 'GET') return res.status(405).json({success:false,error:'Method not allowed'});
  const permission=await verifyIndexXAdmin(req);
  if(!permission.allowed) return res.status(permission.status).json({success:false,error:'Access denied'});
  try {
    const url=new URL(process.env.RFX17_GAS_URL);
    const secret=process.env.RFX17_ADMIN_SECRET;
    if(url.origin!=='https://script.google.com'||!/^\/macros\/s\/[\w-]+\/exec$/.test(url.pathname)||url.search||url.hash||!secret||secret.length<32) throw Error('Configuration missing');
    const upstream=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'snapshot',secret}),redirect:'manual',signal:AbortSignal.timeout(20000)});
    let response=upstream;
    if([301,302,303].includes(upstream.status)) {
      const target=new URL(upstream.headers.get('location'));
      if(target.origin!=='https://script.googleusercontent.com') throw Error('Unexpected redirect');
      response=await fetch(target,{redirect:'error',signal:AbortSignal.timeout(15000)});
    }
    const result=await response.json();
    if(!response.ok||result.success!==true||!result.data) throw Error('Bridge unavailable');
    return res.status(200).json(result);
  } catch { return res.status(502).json({success:false,error:'RecruitFetchX bridge unavailable. Check deployment and environment settings.'}); }
}
