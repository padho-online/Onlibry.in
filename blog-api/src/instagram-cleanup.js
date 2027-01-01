import {instagramSlide} from './instagram-slide.js';

const json=(status,code=200)=>Response.json({status},{status:code});
export async function cleanupSlide(request,env){
  if(request.method!=='POST'||!env.INSTAGRAM_CLEANUP_SECRET)return json('unavailable',403);
  const signature=request.headers.get('X-Cleanup-Signature')||'';
  if(!/^[a-f0-9]{64}$/.test(signature))return json('forbidden',403);
  const body=await request.text();
  if(body.length>25000)return json('invalid',400);
  const bytes=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',bytes.encode(env.INSTAGRAM_CLEANUP_SECRET.trim()),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const mac=Uint8Array.from(signature.match(/../g),x=>parseInt(x,16));
  if(!await crypto.subtle.verify('HMAC',key,mac,bytes.encode(body)))return json('forbidden',403);
  const {urls,at,mode}=JSON.parse(body);
  if(!Array.isArray(urls)||!urls.length||urls.length>10||!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>60000||
    !['check','delete'].includes(mode))return json('invalid',400);
  const assets=urls.map(url=>instagramSlide(url,env.CLOUDINARY_CLOUD_NAME));
  if(assets.some(a=>!a))return json('invalid asset',400);
  const ids=JSON.stringify(assets.map(a=>a.publicId));
  const [blog,image,article]=await Promise.all([
    env.DB.prepare("SELECT 1 FROM posts WHERE (instr(content,'onlibry-instagram/')>0 OR instr(og_image,'onlibry-instagram/')>0) AND EXISTS(SELECT 1 FROM json_each(?) AS a WHERE instr(content,a.value)>0 OR instr(og_image,a.value)>0) LIMIT 1").bind(ids).first(),
    env.DB.prepare("SELECT 1 FROM images,json_each(?) AS a WHERE (public_id=a.value OR instr(url,a.value)>0) AND coalesce(post_id,'')<>'' LIMIT 1").bind(ids).first(),
    env.DB.prepare("SELECT 1 FROM release_images WHERE instr(images,'onlibry-instagram/')>0 AND EXISTS(SELECT 1 FROM json_each(?) AS a WHERE instr(images,a.value)>0) LIMIT 1").bind(ids).first()
  ]);
  if(blog||image||article)return json('in use',409);
  const base='https://api.cloudinary.com/v1_1/'+env.CLOUDINARY_CLOUD_NAME;
  const headers={Authorization:'Basic '+btoa(env.CLOUDINARY_API_KEY.trim()+':'+env.CLOUDINARY_API_SECRET.trim())};
  const query=new URLSearchParams({max_results:'100'});
  for(const asset of assets)query.append('public_ids[]',asset.publicId);
  const res=await fetch(base+'/resources/image/upload?'+query,{headers});
  if(!res.ok)return json('asset lookup '+res.status,502);
  const page=await res.json();
  if(!Array.isArray(page.resources)||page.next_cursor)return json('incomplete lookup',502);
  const byId=new Map(page.resources.map(r=>[r.public_id,r]));
  if (page.resources.some(row=>!assets.some(asset=>asset.publicId===row.public_id))) return json('unexpected resource',502);
  // Confirm apparent misses against the prefix lookup and the delivery URL.
  const misses=await Promise.all(assets.map(async (asset,i)=>{
    if(byId.has(asset.publicId))return null;
    const params=new URLSearchParams({prefix:asset.publicId,max_results:'100'});
    const response=await fetch(base+'/resources/image/upload?'+params,{headers});
    if(!response.ok)throw Error('prefix lookup '+response.status);
    const page=await response.json();
    if(!Array.isArray(page.resources)||page.next_cursor)throw Error('incomplete prefix lookup');
    const match=page.resources.find(record=>record.public_id===asset.publicId);
    if(match)return match;
    const exact=await fetch(base+'/resources/image/upload/'+encodeURIComponent(asset.publicId),{headers});
    if(exact.ok){
      const record=await exact.json();
      if(record.public_id!==asset.publicId)return Promise.reject(Error('asset identity mismatch'));
      return record;
    }
    const url=new URL(urls[i]);
    url.searchParams.set('_cleanup_check',String(Date.now()));
    const cdn=await fetch(url,{method:'HEAD',redirect:'manual'});
    if(cdn.status!==404)throw Error('Cloudinary lookup '+exact.status+'; delivery HTTP '+cdn.status);
    return null;
  })).catch(error=>error);
  if(misses instanceof Error)return json(misses.message,502);
  for(const record of misses)if(record)byId.set(record.public_id,record);
  for(const asset of assets){
    const found=byId.get(asset.publicId);
    if(found&&(String(found.version)!==asset.version||!found.asset_id))return json('asset changed',409);
  }
  if(mode==='check')return Response.json({status:'eligible',found:byId.size});
  if (byId.size) {
    const query=new URLSearchParams({invalidate:'true'});
    for(const asset of byId.values()) query.append('asset_ids[]',asset.asset_id);
    const result=await fetch(base+'/resources?'+query,{method:'DELETE',headers});
    if(!result.ok)return json('delete unconfirmed '+result.status,502);
    const confirmation=await result.json();
    if(!Array.isArray(confirmation.deleted_counts)&&!confirmation.deleted)return json('delete unconfirmed',502);
    if(confirmation.partial)return json('incomplete deletion',502);
    const verifyQuery=new URLSearchParams();
    for(const asset of byId.values())verifyQuery.append('asset_ids[]',asset.asset_id);
    const remaining=await fetch(base+'/resources/by_asset_ids?'+verifyQuery,{headers});
    const after=remaining.ok?await remaining.json():null;
    if(!Array.isArray(after?.resources)||after.resources.length||after.next_cursor)return json('delete unconfirmed',502);
  }
  await env.DB.batch(assets.map((a,i)=>env.DB.prepare("DELETE FROM images WHERE url=? AND public_id=? AND coalesce(post_id,'')=''").bind(urls[i],a.publicId)));
  return Response.json({status:'removed',found:byId.size});
}
