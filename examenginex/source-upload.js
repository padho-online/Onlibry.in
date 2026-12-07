export const MAX_SOURCE_BYTES=14*1024*1024;
export const SOURCE_TYPES=new Set(['application/pdf','image/jpeg','image/png','image/webp','text/plain']);
const origins=new Set(['https://onlibry.in','https://www.onlibry.in']);
const hexPattern=/^[a-f0-9]{64}$/;
const encoder=new TextEncoder();

async function hmac(secret){
  return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}

export function uploadOrigin(value){return origins.has(value)?value:null;}

function checked(grant){
  return uploadOrigin(grant.origin)&&SOURCE_TYPES.has(grant.mime)&&Number.isSafeInteger(grant.size)&&grant.size>0&&grant.size<=MAX_SOURCE_BYTES&&hexPattern.test(grant.hash);
}

export async function issueUploadGrant(secret,{origin,mime,size,hash,examHint}){
  const grant={origin,mime,size,hash,expires:Date.now()+10*60_000};
  if(mime==='application/pdf'&&examHint==='cuet-ug-2025')grant.examHint=examHint;
  if(typeof secret!=='string'||secret.length<32||!checked(grant))throw Error('Invalid source metadata');
  const payload=btoa(JSON.stringify(grant)).replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_');
  const signature=await crypto.subtle.sign('HMAC',await hmac(secret),encoder.encode('exam-upload-v1:'+payload));
  const hex=Array.from(new Uint8Array(signature),v=>v.toString(16).padStart(2,'0')).join('');
  return payload+'.'+hex;
}

export async function verifyUploadGrant(secret,token,origin,mime){
  if(typeof secret!=='string'||secret.length<32||typeof token!=='string'||token.length>1024)return null;
  const match=/^([\w-]+)\.([a-f0-9]{64})$/.exec(token);
  if(!match)return null;
  try{
    const [,payload,hex]=match;
    const signature=Uint8Array.from(hex.match(/../g),v=>parseInt(v,16));
    if(!await crypto.subtle.verify('HMAC',await hmac(secret),signature,encoder.encode('exam-upload-v1:'+payload)))return null;
    const grant=JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));
    if(!checked(grant)||!Number.isSafeInteger(grant.expires)||grant.expires<=Date.now()||grant.origin!==origin||grant.mime!==mime)return null;
    return grant;
  }catch{return null;}
}
