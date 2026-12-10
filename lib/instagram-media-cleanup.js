import {isProductionDeployment} from './deployment-environment.js';
import {firestore} from './firebase-admin.js';
import {instagramPermalink,publishedLink,slideAsset,deleteSlides} from './published-media.js';
import {createHash} from 'node:crypto';

const production=()=>isProductionDeployment();
const cloud=()=>process.env.VITE_CLOUDINARY_CLOUD_NAME||'djnwoi3hk';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const references=[
  ['instagramDetect','renderParts'],['instagramDetectPreview','renderParts'],
  ['instagramDetect','carouselUndoUrls'],['instagramDetectPreview','carouselUndoUrls'],
  ['instagramSchedule','urls'],['instagramSchedulePreview','urls']
];
const protectedId=url=>{
  try{
    const u=new URL(url);
    if(u.hostname!=='res.cloudinary.com'||u.pathname.split('/')[1]!==cloud())return null;
    const match=decodeURIComponent(u.pathname).match(/\/(onlibry-instagram\/[\w-]+)(?:\.\w+)?$/);
    return match?.[1]||null;
  }catch{return null;}
};
const digest=value=>createHash('sha256').update(value).digest('hex');
const lockRef=id=>firestore.collection('instagramRemovedAssets').doc(digest(id));

export async function assertSlidesAvailable(urls,tx){
  const ids=[...new Set(urls.map(protectedId).filter(Boolean))];
  if(!ids.length)return;
  const refs=ids.map(lockRef);
  const records=tx?await tx.getAll(...refs):await firestore.getAll(...refs);
  if(records.some(d=>d.exists))throw Error('Published media retired; generate new images');
}

async function confirmedParts(record,id){
  const groups=record.renderParts||[];
  if(!groups.length||groups.some(urls=>!urls.length))return null;
  const schedule=await firestore.collection('instagramSchedule').where('approvalLink.id','==',id).get();
  const parts=[];
  for(const [part,urls] of groups.entries()){
    const found=schedule.docs.filter(doc=>doc.get('approvalLink.part')===part && doc.get('status')==='published'&&equal(doc.get('urls'),urls));
    if(found.length!==1)return null;
    const job=found[0],mediaId=job.get('mediaId'),source=job.get('sourceKey');
    const facebook=job.get('platforms.facebook');
    const facebookId=facebook?.status==='published'?facebook.id:null;
    const validFacebook=typeof facebookId==='string'&&/^\d{5,30}(?:_\d{5,30})?$/.test(facebookId);
    if(job.get('platforms')&&(!['published','skipped'].includes(facebook?.status)||(facebook?.status==='published'&&!validFacebook)))return null;
    const facebookUrl=validFacebook?'https://www.facebook.com/'+facebookId:null;
    if(source&&job.get('platforms.instagram.status')==='skipped'&&validFacebook){
      parts.push({part,urls,mediaId:null,permalink:null,job,history:null,facebookId,facebookUrl});
      continue;
    }
    if(!source||!/^\d{5,30}$/.test(mediaId||''))return null;
    const historyRows=await firestore.collection('instagramJobs').where('jobId','==',job.id).get();
    const proofs=historyRows.docs.filter(row=>row.get('status')==='published'&&row.get('mediaId')===mediaId&&row.get('sourceKey')===source);
    if(proofs.length!==1)return null;
    const history=proofs[0];
    const permalink=instagramPermalink(history.get('permalink'))||await publishedLink(mediaId);
    parts.push({part,urls,mediaId,permalink,job,history,facebookId,facebookUrl});
  }
  return parts;
}

async function sharedAssets(parent,parts){
  const own=new Set([parent.path,...parts.map(p=>p.job.ref.path)]);
  const used=new Set();
  for(const [name,field] of references){
    const rows=await firestore.collection(name).select(field).get();
    for(const row of rows.docs){
      if(own.has(row.ref.path))continue;
      for(const url of (row.get(field)||[]).flat())used.add(protectedId(url));
    }
  }
  return used;
}

export async function cleanPublishedPost(id,{apply=false}={}){
  if(!production()||!/^([a-f0-9]{64})$/.test(id))throw Error('Invalid production post');
  const ref=firestore.collection('instagramDetect').doc(id);
  const record=(await ref.get()).data();
  if(!record||record.status!=='detected'||record.renderDisposition==='archived'||record.renderStatus!=='rendered')return {skipped:'ineligible'};
  if(record.mediaCleanupAt)return {skipped:'done'};
  const parts=await confirmedParts(record,id);
  if(!parts)return {skipped:'incomplete publishing evidence'};
  const urls=[...new Set(parts.flatMap(p=>p.urls))];
  const assets=urls.map(url=>slideAsset(url,cloud()));
  if(assets.some(a=>!a))return {skipped:'unmanaged image'};
  const used=await sharedAssets(ref,parts);
  if(assets.some(a=>used.has(a.publicId)))return {skipped:'shared media'};
  if(!apply)return {parts:parts.length,assets:urls.length};
  if(process.env.INSTAGRAM_CLEANUP_ENABLED!=='true')throw Error('Deletion disabled');
  // Include a fresh proof and every target before remotely deleting a single slide.
  for(let i=0;i<urls.length;i+=10)await deleteSlides(urls.slice(i,i+10),'check');
  const links=parts.map(({part,mediaId,permalink,urls,facebookUrl})=>({part,mediaId,permalink,facebookUrl,slideCount:urls.length}));
  await firestore.runTransaction(async tx=>{
    const [latest,...copies]=await tx.getAll(ref,...parts.map(p=>p.job.ref),...parts.flatMap(p=>p.history?[p.history.ref]:[]));
    if(latest.get('mediaCleanupAt'))return;
    if(!equal(latest.get('renderParts'),record.renderParts)||latest.get('renderDisposition')==='archived')throw Error('Post changed');
    const historyByPath=new Map(copies.slice(parts.length).map(copy=>[copy.ref.path,copy]));
    for(const p of parts){
      const job=copies[p.part];
      if(job.get('status')!=='published'||!equal(job.get('urls'),p.urls))throw Error('Publication changed');
      if(p.facebookId&&(job.get('platforms.facebook.status')!=='published'||job.get('platforms.facebook.id')!==p.facebookId))throw Error('Facebook publication changed');
      if(p.history){
        const history=historyByPath.get(p.history.ref.path);
        if(history.get('status')!=='published'||job.get('mediaId')!==p.mediaId||history.get('mediaId')!==p.mediaId)throw Error('Instagram publication changed');
      }else if(job.get('platforms.instagram.status')!=='skipped')throw Error('Instagram publication changed');
    }
    for(const asset of assets)tx.set(lockRef(asset.publicId),{postId:id});
    tx.update(ref,{publishedParts:links,renderDisposition:'published'});
    for(const p of parts)if(p.history){tx.update(p.history.ref,{permalink:p.permalink});tx.update(p.job.ref,{permalink:p.permalink});}
  });
  const changed=await sharedAssets(ref,parts);
  if(assets.some(a=>changed.has(a.publicId)))return {skipped:'shared media'};
  let deleted=0;
  for(let i=0;i<urls.length;i+=10)deleted+=(await deleteSlides(urls.slice(i,i+10))).found||0;
  const batch=firestore.batch();
  batch.update(ref,{renderParts:[],mediaCleanupAt:Date.now()});
  for(const p of parts)batch.update(p.job.ref,{urls:[],mediaCleanupAt:Date.now()});
  await batch.commit();
  return {removed:urls.length,deleted,parts:links.length};
}

export async function cleanupTick(){
  if(!production()||process.env.INSTAGRAM_CLEANUP_ENABLED!=='true')return;
  const due=await firestore.collection('instagramMediaCleanup').where('nextAt','<=',Date.now()).orderBy('nextAt').limit(1).get();
  if(due.empty)return;
  const ref=due.docs[0].ref;
  const claimed=await firestore.runTransaction(async tx=>{
    const row=await tx.get(ref);
    if(!row.exists||row.get('nextAt')>Date.now())return false;
    tx.update(ref,{nextAt:Date.now()+600000});return true;
  });
  if(!claimed)return;
  try{
    const result=await cleanPublishedPost(ref.id,{apply:true});
    if(result.removed||result.skipped==='done')await ref.delete();
    else await ref.set({nextAt:Date.now()+86400000,reason:result.skipped});
  }catch(error){await ref.set({nextAt:Date.now()+3600000,reason:String(error.message).slice(0,100)});}
}
