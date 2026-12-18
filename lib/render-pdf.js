import { createSign } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import http from "node:http";
import https from "node:https";
import { readPdfBytes } from '../cloudflare/recruit-pdf-guard.js';

const LIMIT = 4 * 1024 * 1024;
const DRIVE = new Set(['drive.google.com', 'drive.usercontent.google.com']);
const FILE_HOSTS = new Set(['dropbox.com', 'www.dropbox.com', 'dl.dropboxusercontent.com']);
const NOTICE_HOSTS = new Set([
  'palamuruuniversity.com', 'www.palamuruuniversity.com',
  'mguniversity.in', 'www.mguniversity.in',
  'ucwexb.com', 'www.ucwexb.com',
  'kuonline.co.in', 'www.kuonline.co.in',
  'ouexams.in', 'www.ouexams.in',
]);
const WORKERS = typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || '');
const ACCEPT = 'application/pdf, application/octet-stream;q=0.9, */*;q=0.1';
const REDIRECT = new Set([301, 302, 303, 307, 308]);
// IPv4-only public connections: reject special-use ranges and pin DNS to the socket.
function publicIPv4(ip) {
  if (isIP(ip) !== 4) return false;
  const [a,b,c] = ip.split('.').map(Number);
  return !(a===0 || a===10 || a===127 || a>=224 ||
    (a===100 && b>=64 && b<=127) || (a===169 && b===254) ||
    (a===172 && b>=16 && b<=31) || (a===192 && (b===168 || b===0 || (b===88 && c===99))) ||
    (a===198 && (b===18 || b===19 || (b===51 && c===100))) ||
    (a===203 && b===0 && c===113));
}
function checked(value) {
  const u = new URL(value);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.port ||
      !u.hostname.includes('.') || u.hostname.endsWith('.') || isIP(u.hostname) || u.hostname.includes(':')) {
    throw Error('Unsafe PDF URL');
  }
  u.hash = '';
  return u;
}
const TRANSIENT_LOOKUP = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ETIMEOUT', 'ESERVFAIL']);
async function publicRecords(hostname) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const records = await lookup(hostname, {family:4, all:true});
      if (!records.length || records.some(r => !publicIPv4(r.address))) throw Error('PDF host resolves to a non-public address');
      return records;
    } catch (error) {
      lastError = error;
      if (!TRANSIENT_LOOKUP.has(error?.code) || attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 300 * attempt));
    }
  }
  throw lastError;
}
async function publicRequest(u, signal) {
  const records = await publicRecords(u.hostname);
  signal.throwIfAborted();
  const address = records[0].address;
  return new Promise((resolve,reject) => {
    const req = (u.protocol==='https:' ? https : http).get(u, {
      agent:false, family:4, signal, autoSelectFamily:false,
      lookup:(_host,opts,cb) => opts.all ? cb(null,[{address,family:4}]) : cb(null,address,4),
      headers:{Accept:ACCEPT,'Accept-Encoding':'identity'}
    }, resolve);
    req.on('error',reject);
  });
}
async function workerPublicRequest(url, signal) {
  // Workers fetch cannot pin an external hostname to a DNS answer. Limit
  // native fetch to official education/government and managed file hosts.
  if (!NOTICE_HOSTS.has(url.hostname) && !FILE_HOSTS.has(url.hostname) &&
      !/\.(?:ac\.in|edu\.in|gov\.in|nic\.in|edu)$/.test(url.hostname)) {
    throw Error('Unsupported notice host on Cloudflare. Use a local upload or a supported file link.');
  }
  await publicRecords(url.hostname);
  return fetch(url, { redirect: 'manual', signal, headers: { Accept: ACCEPT } });
}
function verifyPdf(data) {
  if (!data.subarray(0,1024).includes(Buffer.from('%PDF-'))) throw Error('Source did not return a PDF; check file type or use local upload');
  return data;
}
async function readPublic(r, raw=false) {
  if (Number(r.headers['content-length']) > LIMIT) {r.destroy(); throw Error('Remote PDF exceeds 4 MB; use local upload');}
  let size=0; const chunks=[];
  try {for await (const chunk of r) {size+=chunk.length; if(size>LIMIT) throw Error('Remote PDF exceeds 4 MB; use local upload'); chunks.push(chunk);}}
  finally {r.destroy();}
  const data=Buffer.concat(chunks); return raw ? data : verifyPdf(data);
}
async function readDrive(u,signal,raw=false) {
  const id=u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1]||u.searchParams.get('id');
  const key=u.searchParams.get('resourcekey');
  if(!id||! /^[\w-]{1,200}$/.test(id)|| (key&&!/^[\w-]{1,200}$/.test(key)))throw Error('Invalid Drive file link');
  const token=await driveToken();
  const r=await fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true',{redirect:'error',signal,headers:{Authorization:'Bearer '+token,...(key?{'X-Goog-Drive-Resource-Keys':id+'/'+key}:{})}});
  if(!r.ok||!r.body){await r.body?.cancel();throw Error(r.status===404||r.status===403?'Drive access denied or file unavailable. Share PDF with IndexX service account and check download permissions / API enablement.':'Drive download failed (HTTP '+r.status+')');}
  const reader=r.body.getReader();let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>LIMIT)throw Error('Remote PDF exceeds 4 MB; use local upload');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  const data=Buffer.concat(chunks); return raw ? data : verifyPdf(data);
}
export async function fetchPdf(url, {raw=false}={}) {
  let u=checked(url); const signal=AbortSignal.timeout(20000);
  if (u.hostname==='www.dropbox.com' || u.hostname==='dropbox.com') {u.searchParams.delete('raw');u.searchParams.set('dl','1');}
  for(let i=0;i<=5;i++) {
    if(DRIVE.has(u.hostname)) return readDrive(u,signal,raw);
    if (WORKERS) {
      const response = await workerPublicRequest(u, signal);
      if (REDIRECT.has(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw Error('Invalid PDF redirect');
        u = checked(new URL(location, u));
        continue;
      }
      if (response.status !== 200 || !response.body) {
        await response.body?.cancel();
        throw Error('Remote PDF unavailable (HTTP ' + response.status + ')');
      }
      if (Number(response.headers.get('content-length')) > LIMIT) {
        await response.body.cancel();
        throw Error('Remote PDF exceeds 4 MB; use local upload');
      }
      const data = Buffer.from(await readPdfBytes(response, LIMIT));
      return raw ? data : verifyPdf(data);
    }
    const r=await publicRequest(u,signal);
    if(REDIRECT.has(r.statusCode)) {
      const loc=r.headers.location;r.destroy();if(!loc)throw Error('Invalid PDF redirect');
      u=checked(new URL(loc,u));continue;
    }
    if(r.statusCode!==200){r.destroy();throw Error('Remote PDF unavailable (HTTP '+r.statusCode+')');}
    return readPublic(r,raw);
  }
  throw Error('Too many PDF redirects');
}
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
