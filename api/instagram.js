import {assertSlidesAvailable} from '../lib/instagram-media-cleanup.js';
import {publishedLink} from '../lib/published-media.js';
import { verifyIndexXAdmin } from '../lib/indexx-auth.js';
import { firestore } from '../lib/firebase-admin.js';
import { createHash } from 'node:crypto';
import { evaluateIndividualJobTx } from '../lib/currentaffairs-guard.js';

const base = 'https://graph.facebook.com';
async function graph(path, body) {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  if (!token || !process.env.INSTAGRAM_USER_ID) throw Error('Instagram credentials missing');
  const response = await fetch(`${base}/${path}`, {headers:{Authorization:`Bearer ${token}`}, ...(body ? {method:'POST',body:new URLSearchParams(body)} : {}),signal:AbortSignal.timeout(15000)});
  const data = await response.json();
  if (!response.ok || data.error) throw Error(`Meta request failed (${data.error?.code || response.status}, subcode ${data.error?.error_subcode || 0}): ${String(data.error?.message || response.statusText).replace(/https?:\/\/\S+/g, "[URL]").slice(0,180)}`);
  return data;
}
const validId = x => /^\d{5,30}$/.test(String(x));
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  const admin = await verifyIndexXAdmin(req);
  if (!admin.allowed) return res.status(admin.status).json({error:'Admin access required'});
  const ig = process.env.INSTAGRAM_USER_ID;
  try {
    if (!validId(ig)) throw Error('Instagram user ID missing or invalid');
    if (req.method === 'GET') {
      if (req.query.action === 'history') {
        const rows = await firestore.collection('instagramJobs').orderBy('createdAt','desc').limit(30).get();
        return res.json({data:rows.docs.map(d=>({id:d.id,...d.data()}))});
      }
      if (req.query.action === 'status' && validId(req.query.id)) return res.json({data:await graph(`${req.query.id}?fields=status_code,status`)});
      const [account,media] = await Promise.all([graph(`${ig}?fields=id,username,media_count`),graph(`${ig}/media?fields=id,caption,media_type,permalink,timestamp&limit=12`)]);
      return res.json({data:{account,media:media.data}});
    }
    if (req.method !== 'POST') return res.status(405).json({error:'Method not allowed'});
    const {action, urls, caption, jobId, containerId, children, sourceKey} = req.body || {};
    if (action === 'prepare') {
      if (!Array.isArray(urls) || urls.length !== 1 || typeof caption !== 'string' || caption.length > 2200) return res.status(400).json({error:'Invalid image or caption'});
      const u = new URL(urls[0]);
      if (u.protocol !== 'https:' || u.hostname !== 'res.cloudinary.com' || u.username || u.password) return res.status(400).json({error:'Use public Cloudinary HTTPS image URLs'});
      await assertSlidesAvailable(urls);
      const data = await graph(`${ig}/media`,{image_url:u.href,...(req.body.carousel ? {is_carousel_item:'true'}:{caption})});
      return res.json({data});
    }
    if (action === 'combine') {
      if (!Array.isArray(children) || children.length < 2 || children.length > 10 || !children.every(validId) || typeof caption !== 'string' || caption.length > 2200) return res.status(400).json({error:'Invalid carousel'});
      return res.json({data:await graph(`${ig}/media`,{media_type:'CAROUSEL',children:children.join(','),caption})});
    }
    if (action === 'publish') {
      if (!validId(containerId) || typeof jobId !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(jobId)) return res.status(400).json({error:'Invalid publish request'});
      if (sourceKey != null && (typeof sourceKey !== 'string' || sourceKey.length > 500)) return res.status(400).json({error:'Invalid notice key'});
      const key = createHash('sha256').update(sourceKey ? `${ig}:notice:${sourceKey}` : `${ig}:${containerId}`).digest('hex');
      const ref = firestore.collection('instagramJobs').doc(key);
      const state = await graph(`${containerId}?fields=status_code`);
      if (state.status_code !== 'FINISHED') return res.status(409).json({error:'Container is not ready to publish'});
      const acquired = await firestore.runTransaction(async tx=>{
        const old=await tx.get(ref);
        if(old.exists)return false;
        const guard=await evaluateIndividualJobTx(tx,{sourceKey});
        if(guard.block)return guard.message;
        tx.create(ref,{jobId,containerId,sourceKey:sourceKey||'',uid:admin.uid,status:'publishing',createdAt:Date.now()});
        return true;
      });
      if (typeof acquired === 'string') return res.status(409).json({error:acquired});
      if (!acquired) return res.status(409).json({error:'Already attempted; check history and Instagram before retrying'});
      try {
        const published=await graph(`${ig}/media_publish`,{creation_id:containerId});
        await ref.update({status:'published',mediaId:published.id});
        const permalink=await publishedLink(published.id).catch(()=>null);
        if(permalink)await ref.update({permalink}).catch(()=>{});
        return res.json({data:{...published,permalink}});
      } catch(e) {await ref.update({status:'uncertain'}).catch(()=>{});throw Error('Publish outcome uncertain; check Instagram before retrying');}
    }
    return res.status(400).json({error:'Unknown action'});
  } catch(e) {return res.status(502).json({error:e.message || 'Instagram request failed'});}
}
