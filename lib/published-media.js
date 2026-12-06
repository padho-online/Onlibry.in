import {createHmac} from 'node:crypto';
export {instagramSlide as slideAsset} from '../blog-api/src/instagram-slide.js';

export function instagramPermalink(value){
  try {
    const url=new URL(value);
    if(url.protocol==='https:' && ['www.instagram.com','instagram.com'].includes(url.hostname)
      && !url.username && !url.password && !url.port && /^\/(p|reel|tv)\/[\w-]+\/?$/.test(url.pathname)){
      return 'https://www.instagram.com'+url.pathname.replace(/\/?$/,'/');
    }
  } catch {}
  return null;
}

export async function publishedLink(mediaId){
  if(!/^\d{5,30}$/.test(mediaId||''))throw Error('Invalid published media ID');
  const token=process.env.INSTAGRAM_ACCESS_TOKEN;
  if(!token)throw Error('Instagram token missing');
  const response=await fetch('https://graph.facebook.com/'+mediaId+'?fields=id,permalink',{
    headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)
  });
  const data=await response.json();
  const link=instagramPermalink(data.permalink);
  if(!response.ok||String(data.id)!==String(mediaId)||!link)throw Error('Instagram permalink unavailable');
  return link;
}

// Only the blog Worker holds Cloudinary management credentials.
export async function deleteSlides(urls,mode='delete'){
  const secret=process.env.INSTAGRAM_CLEANUP_SECRET?.trim();
  if(!secret||secret.length<32)throw Error('Cleanup credential unavailable');
  const body=JSON.stringify({urls,mode,at:Date.now()});
  const signature=createHmac('sha256',secret).update(body).digest('hex');
  const response=await fetch('https://onlibry-blog-api.mdhabibul12212141.workers.dev/internal/instagram-slide',{
    method:'POST',headers:{'Content-Type':'application/json','X-Cleanup-Signature':signature},
    body,signal:AbortSignal.timeout(20000)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error('Slide cleanup worker '+response.status+' '+String(result.status||'').slice(0,70));
  if(result.status!==(mode==='check'?'eligible':'removed'))throw Error('Slide cleanup unconfirmed');
  return result;
}
