import { verifyIndexXAdmin } from './indexx-auth.js';
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(!['GET','POST'].includes(req.method)) return res.status(405).json({success:false,error:'Method not allowed'});
  if(req.method==='POST' && req.query?.pdfExtract==='1') {
    const {timingSafeEqual}=await import('node:crypto');
    const a=Buffer.from(req.headers.authorization||''), b=Buffer.from('Bearer '+(process.env.RFX_AI_ADMIN_SECRET||''));
    if(!process.env.RFX_AI_ADMIN_SECRET||a.length!==b.length||!timingSafeEqual(a,b))return res.status(401).json({success:false});
    try {const body=typeof req.body==='string'?JSON.parse(req.body):req.body;const {url,domain}=body;const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port||!(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(domain))||!(u.hostname===domain||u.hostname.endsWith('.'+domain)))throw Error('Invalid URL');
      const r=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('PDF unavailable');const reader=r.body.getReader();let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8*1024*1024){await reader.cancel();throw Error('PDF too large');}chunks.push(Buffer.from(value));}const bytes=Buffer.concat(chunks);if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Not PDF');
      const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');const doc=await pdfjs.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:false,disableFontFace:true}).promise;try{if(doc.numPages>40)throw Error('Too many pages');let text='';for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i);const c=await page.getTextContent();text+=c.items.map(x=>x.str||'').join(' ')+'\n';if(text.length>60000)throw Error('Text limit');}return res.json({success:true,text});}finally{await doc.destroy();}
    }catch{return res.status(422).json({success:false,error:'PDF extraction unavailable'});}
  }
  const permission=await verifyIndexXAdmin(req);
  if(!permission.allowed) return res.status(permission.status).json({success:false,error:'Access denied'});
  try {
    const secret=process.env.RFX_AI_ADMIN_SECRET;
    if(!secret) throw Error('Missing Worker secret');
    const base='https://onlibry-recruitfetchx-ai.mdhabibul12212141.workers.dev';
    if(req.method==='POST') {
      const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
      const path=body?.target;
      if(!['control','blog-control','publish-control','publish-all-control','post-action','schedule-control','run-now','research-now','generate-now'].includes(path))return res.status(400).json({success:false,error:'Invalid action'});
      const r=await fetch(`${base}/${path}`,{method:'POST',headers:{Authorization:`Bearer ${secret}`,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(12000)});
      return res.status(r.status).json(await r.json());
    }
    const view=req.query?.view;const paths=view==='logs'?['run-logs']:view==='posts'?['health','posts']:['health','posts','run-logs'];const params=new URLSearchParams();for(const k of ['page','status','search','kind'])if(typeof req.query?.[k]==='string')params.set(k,req.query[k]);
    const results=await Promise.all(paths.map(async path=>{
      const r=await fetch(`${base}/${path}${path!=='health'&&view?'?'+params.toString():''}`,{headers:{Authorization:`Bearer ${secret}`},redirect:'error',signal:AbortSignal.timeout(12000)});
      const x=await r.json(); if(!r.ok||!x.success)throw Error('Worker unavailable'); return [path,x];
    }));
    return res.status(200).json({success:true,data:Object.fromEntries(results)});
  } catch {return res.status(502).json({success:false,error:'AutoBlogX unavailable. Check Worker and RFX_AI_ADMIN_SECRET.'});}
}
