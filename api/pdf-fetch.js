import { createSign } from "node:crypto";
const allowed = new Set(['www.kuonline.co.in','kuonline.co.in','ouexams.in','www.ouexams.in','exams1.jntuh.ac.in','www.mgu.ac.in','mgu.ac.in','mguniversity.in','www.mguniversity.in','satavahana.ac.in','www.satavahana.ac.in','www.palamuruuniversity.com','palamuruuniversity.com','www.knruhs.telangana.gov.in','ucwexb.com','www.ucwexb.com','drive.google.com','drive.usercontent.google.com']);
function checked(value){const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||!allowed.has(u.hostname))throw Error('PDF host not supported');return u;}
export default async function handler(req,res){res.setHeader('Cache-Control','no-store');try{const {verifyIndexXAdmin}=await import('../lib/indexx-auth.js');const a=await verifyIndexXAdmin(req);if(!a.allowed)return res.status(a.status).json({error:'Admin access required'});if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});let u=checked(req.query.url);const signal=AbortSignal.timeout(20000);let r;
if(['drive.google.com','drive.usercontent.google.com'].includes(u.hostname)){
 const id=u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1]||u.searchParams.get('id');
 const key=u.searchParams.get('resourcekey');
 if(!id||! /^[\w-]{1,200}$/.test(id)|| (key&&!/^[\w-]{1,200}$/.test(key)))throw Error('Invalid Drive file link');
 const token=await driveToken();
 r=await fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true',{redirect:'error',signal,headers:{Authorization:'Bearer '+token,...(key?{'X-Goog-Drive-Resource-Keys':id+'/'+key}:{})}});
 if(!r.ok){await r.body?.cancel();throw Error(r.status===404||r.status===403?'Drive access denied or file unavailable. Share PDF with IndexX service account and check download permissions / API enablement.':'Drive download failed (HTTP '+r.status+')');}
}else{for(let i=0;i<5;i++){r=await fetch(u,{redirect:'manual',signal});if(r.status>=300&&r.status<400){const loc=r.headers.get('location');await r.body?.cancel();if(!loc)throw Error('Invalid PDF redirect');u=checked(new URL(loc,u).href);r=null;continue;}break;}}
if(!r?.ok||!r.body)throw Error('Remote PDF unavailable');const limit=4*1024*1024;const reader=r.body.getReader();let size=0;const chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw Error('Remote PDF exceeds 4 MB; use local upload');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}const data=Buffer.concat(chunks);if(!data.subarray(0,1024).includes(Buffer.from('%PDF-')))throw Error('Source did not return a PDF; check file type or use local upload');res.setHeader('Content-Type','application/pdf');return res.status(200).send(data);}catch(e){return res.status(502).json({error:e.message||'PDF fetch failed'});}}

let cachedToken, expiresAt=0;
async function driveToken(){
 if(cachedToken&&Date.now()<expiresAt)return cachedToken;
 const email=process.env.INDEXX_CLIENT_EMAIL?.trim();
 const key=process.env.INDEXX_PRIVATE_KEY?.replace(/\\n/g,'\n').trim();
 if(!email||!key)throw Error('IndexX Drive credentials missing');
 const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const now=Math.floor(Date.now()/1000);
 const unsigned=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:email,scope:'https://www.googleapis.com/auth/drive.readonly',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 let signature;try{signature=createSign('RSA-SHA256').update(unsigned).end().sign(key,'base64url');}catch{throw Error('IndexX private key format invalid');}
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+signature}),signal:AbortSignal.timeout(8000)});
 const data=await response.json();if(!response.ok||!data.access_token)throw Error('IndexX Google authentication failed');
 cachedToken=data.access_token;expiresAt=Date.now()+Math.max(0,(Number(data.expires_in)||3600)-60)*1000;return cachedToken;
}
