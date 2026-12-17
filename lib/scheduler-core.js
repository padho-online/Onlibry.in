import {isProductionDeployment} from './deployment-environment.js';
import {settingsRef,defaultSettings,validPublishTime} from './currentaffairs-mode.js';
import {cutoffAt} from './currentaffairs-plan.js';
import {facebookStage,jobPlatforms,platformSettings} from './instagram-platforms.js';
import {assertSlidesAvailable} from './instagram-media-cleanup.js';
import {publishedLink} from './published-media.js';
import {verifyQueuedApproval} from './autopublish-core.js';
import {evaluateIndividualJob,evaluateIndividualJobTx,publicationEvidence,stopBlockedIndividual,stopBlockedIndividualTx} from './currentaffairs-guard.js';
import { firestore, auth } from './firebase-admin.js';
import { createHash, randomUUID } from 'node:crypto';
const END=8640000000000000;
export const queue=()=>firestore.collection(isProductionDeployment()?'instagramSchedule':'instagramSchedulePreview');
const history=()=>firestore.collection('instagramJobs');
const hash=s=>createHash('sha256').update(s).digest('hex');
const ig=()=>{const id=process.env.INSTAGRAM_USER_ID;if(!/^\d{5,30}$/.test(id||''))throw Error('Instagram ID missing');return id;};
const key=(j,id)=>hash(j.sourceKey?`${ig()}:notice:${j.sourceKey}`:`${ig()}:scheduled:${id}`);
function templateMeta(value){
 if(value===undefined||value===null)return null;
 if(typeof value!=='object'||Array.isArray(value))throw Error('Invalid template metadata');
 const text=(input,max)=>typeof input==='string'?input.slice(0,max):'';
 const meta={
  templateId:text(value.templateId,80),
  templateName:text(value.templateName,120),
  templateRevision:text(value.templateRevision,80),
  slideRoles:Array.isArray(value.slideRoles)?value.slideRoles.slice(0,10).map(role=>text(role,30)):[],
  pages:Number.isInteger(value.pages)?Math.max(0,Math.min(60,value.pages)):0
 };
 return meta.templateId||meta.templateName?meta:null;
}
export function validate(b){
 if(!Array.isArray(b.urls)||b.urls.length<1||b.urls.length>10||typeof b.caption!=='string'||b.caption.length>2200||typeof b.sourceKey!=='string'||b.sourceKey.length>500)throw Error('Invalid images, caption or source key');
 const urls=b.urls.map(x=>{if(typeof x!=='string'||x.length>2048)throw Error('Invalid URL');const u=new URL(x);if(u.protocol!=='https:'||u.hostname!=='res.cloudinary.com'||u.username||u.password||u.port)throw Error('Use public Cloudinary HTTPS URLs');return u.href;});
 const immediate=b.immediate===true&&b.scheduledAt===0;const scheduledAt=b.status==='draft'?0:immediate?Date.now():Number(b.scheduledAt);if(b.status!=='draft'&&!immediate&&(!Number.isSafeInteger(scheduledAt)||scheduledAt<Date.now()+30000||scheduledAt>Date.now()+366*86400000))throw Error('Schedule 30 seconds to 366 days in the future');
 return {urls,caption:b.caption,sourceKey:b.sourceKey,templateMeta:templateMeta(b.templateMeta),scheduledAt,status:b.status==='draft'?'draft':'scheduled',nextAt:b.status==='draft'?END:scheduledAt};
}
export async function save(b,uid){const v=validate({...b,immediate:false});const id=b.id|| (v.sourceKey?hash(`${ig()}:${v.sourceKey}`):randomUUID());if(!/^[a-zA-Z0-9-]{8,80}$/.test(id))throw Error('Invalid job ID');const ref=queue().doc(id);await firestore.runTransaction(async tx=>{const guard=await evaluateIndividualJobTx(tx,v);if(guard.block)throw Error(guard.message);await assertSlidesAvailable(v.urls,tx);const old=await tx.get(ref);const platforms=old.data()?.platforms||jobPlatforms(await platformSettings(tx),{manual:true});if(Object.values(platforms).every(x=>x.status==='skipped'))throw Error('No publishing platform is enabled');const h=await tx.get(history().doc(key(v,id)));if(h.exists)throw Error('Already published or attempted; check history');if(old.data()?.platforms?.facebook?.media?.length||['publishing','published','uncertain'].includes(old.data()?.platforms?.facebook?.status))throw Error('Facebook publishing already started; use the queue retry action');if(old.data()?.approvalLink)throw Error('AutoPublishX job cannot be edited; cancel instead');if(old.exists&&(!b.id||!['draft','scheduled','failed','cancelled'].includes(old.data().status)))throw Error('Job already exists or is processing; edit from queue');if(b.id&&!old.exists)throw Error('Job not found');if(old.exists&&old.data().sourceKey!==v.sourceKey)throw Error('Source identity cannot change; create a new job');tx.set(ref,{...v,platforms,uid,createdAt:old.exists?old.data().createdAt:Date.now(),updatedAt:Date.now(),attempts:0,children:[],containerId:'',phase:'create',error:''});});return id;}
export async function cancel(id){if(typeof id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(id))throw Error('Invalid job ID');const ref=queue().doc(id);await firestore.runTransaction(async tx=>{const s=await tx.get(ref);if(!s.exists||!['draft','scheduled','failed'].includes(s.data().status))throw Error('Cannot cancel processing or completed job');tx.update(ref,{status:'cancelled',nextAt:END,updatedAt:Date.now()});});}
export async function retryFacebook(id){
 if(typeof id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(id))throw Error('Invalid job ID');
 const ref=queue().doc(id);
 return firestore.runTransaction(async tx=>{
   const [snap,policy]=await Promise.all([tx.get(ref),platformSettings(tx)]);
   const job=snap.data(),facebook=job?.platforms?.facebook;
   const instagramDone=job?.platforms?.instagram?.status==='published'||Boolean(job?.mediaId);
   const followUp=job?.combined&&job.status==='published'&&job.urls?.length&&
     instagramDone&&(!facebook||facebook.status==='skipped');
   if(!followUp&&!(['failed','cancelled','blocked'].includes(job?.status)&&instagramDone&&
     ['failed','blocked','uncertain'].includes(facebook?.status)))
     throw Error('Facebook job is not eligible for retry');
   if(policy.facebook!==true)throw Error('Enable Facebook publishing first');
   const guard=await evaluateIndividualJobTx(tx,job);
   if(guard.block && !publicationEvidence(job))throw Error(guard.message);
   await assertSlidesAvailable(job.urls,tx);
   const now=Date.now();
   const platforms={instagram:job.platforms?.instagram||{status:'published',id:job.mediaId},
     facebook:{media:[],...facebook,status:facebook?.status==='uncertain'?'publishing':'pending',attempts:0,retryAt:0,error:''}};
   tx.update(ref,{platforms,status:'processing',nextAt:now,updatedAt:now});
   return true;
 });
}
export async function retryInstagram(id,{confirmedUncertain=false}={}){
 if(typeof id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(id))throw Error('Invalid job ID');
 const ref=queue().doc(id);
 return firestore.runTransaction(async tx=>{
   const [snap,policy]=await Promise.all([tx.get(ref),platformSettings(tx)]);
   const job=snap.data(),instagram=job?.platforms?.instagram,facebook=job?.platforms?.facebook;
   if(!job)throw Error('Job not found');
   if(policy.instagram===false)throw Error('Enable Instagram publishing first');
   if(job.combined?.released===true)throw Error('This cancelled part cannot be retried');
   if(!['failed','cancelled','blocked'].includes(job.status)||facebook?.status!=='published'||
     !['failed','blocked','uncertain'].includes(instagram?.status))
     throw Error('Instagram job is not eligible for retry');
   if(instagram.status==='uncertain'&&confirmedUncertain!==true)
     throw Error('Confirm that you checked Instagram before retrying this uncertain result');
   const historyRef=history().doc(key(job,id));
   const previous=await tx.get(historyRef);
   if(previous.exists&&previous.get('status')==='published')throw Error('Instagram is already published');
   if(previous.exists)tx.delete(historyRef);
   const now=Date.now();
   tx.update(ref,{status:'processing',nextAt:now,updatedAt:now,attempts:0,phase:'create',children:[],
     containerId:'',startedAt:0,error:'','platforms.instagram':{status:'pending'}});
   return true;
 });
}
export async function deleteDraft(id){
 if(typeof id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(id))throw Error('Invalid job ID');
 const ref=queue().doc(id);
 return firestore.runTransaction(async tx=>{
   const doc=await tx.get(ref);
   const job=doc.data();
   if(!job)return true;
   if(job.status!=='draft'||job.scheduledAt!==0||job.approvalLink)throw Error('Only unscheduled standalone drafts can be deleted here');
   const previous=await tx.get(history().doc(key(job,id)));
   if(previous.exists)throw Error('This draft has publishing history');
   tx.delete(ref);
   return true;
 });
}
async function graph(path,body){const token=process.env.INSTAGRAM_ACCESS_TOKEN;if(!token)throw Error('Instagram token missing');let r;try{r=await fetch(`https://graph.facebook.com/${path}`,{headers:{Authorization:`Bearer ${token}`},...(body?{method:'POST',body:new URLSearchParams(body)}:{}),signal:AbortSignal.timeout(25000)});}catch(err){const timedOut=err?.name==='TimeoutError'||err?.name==='AbortError'||/abort|timeout/i.test(String(err?.message||''));const e=Error(timedOut?'Instagram Graph request timed out':'Instagram network error');e.transient=true;throw e;}const d=await r.json();if(!r.ok||d.error)throw Error(`Meta request failed (${d.error?.code||r.status}, subcode ${d.error?.error_subcode||0}): ${String(d.error?.message||r.statusText).replace(/https?:\/\/\S+/g, "[URL]").slice(0,180)}`);return d;}
async function checkOwner(uid){const ids=(process.env.INDEXX_ADMIN_UIDS||'').split(',').map(x=>x.trim());if(!ids.includes(uid))throw Error('Scheduling admin no longer authorized');const [u,s]=await Promise.all([auth.getUser(uid),firestore.collection('users').doc(uid).get()]);if(u.disabled||s.data()?.isAdmin!==true)throw Error('Scheduling admin no longer authorized');}
async function reservePublishSlot(tx,ref,job,clock){
 if(!job.automaticPublishing||job.publishSlotAt)return 0;
 // Read the same document the admin settings form writes, including in preview.
 const config=firestore.collection(isProductionDeployment()?'instagramDetect':'instagramDetectPreview').doc('autoapproval-settings');
 const policy=(await tx.get(config)).data()||{};
 const gap=Number(policy.publishGap);
 const limit=Number(policy.publishLimit);
 const day=new Date(clock+19800000).toISOString().slice(0,10);
 const used=policy.publishDay===day?(policy.publishUsed||0):0;
 const nextDay=Date.parse(day+'T00:00:00+05:30')+86400000;
 const next=Math.max((policy.lastPublishAttempt||0)+(Number.isFinite(gap)?gap:0)*60000,used>=(Number.isInteger(limit)&&limit>0?limit:25)?nextDay:0);
 if(next>clock)return next;
 tx.set(config,{publishDay:day,publishUsed:used+1,lastPublishAttempt:clock},{merge:true});
 if(job.platforms)tx.update(ref,{publishSlotAt:clock});
 return 0;
}
async function combinedNextAt(tx,job,now){
 if(!job.combined)return 0;
 const settings=(await tx.get(settingsRef())).data()||{};
 if(settings.mode!=='combined'&&!publicationEvidence(job))return now+60000;
 const time=validPublishTime(settings.publishTime)?settings.publishTime:defaultSettings.publishTime;
 const cutoff=cutoffAt(job.combined.batch,time);
 return cutoff>now?cutoff:0;
}
export async function tick(){const now=Date.now();const due=await queue().where('nextAt','<=',now).orderBy('nextAt').limit(1).get();if(due.empty)return {idle:true};const ref=due.docs[0].ref;const lease=randomUUID();const j=await firestore.runTransaction(async tx=>{const s=await tx.get(ref);const d=s.data();if(!d||d.nextAt>now)return null;if(d.status==='publishing'){tx.update(ref,{status:d.platforms?'processing':'uncertain',...(d.platforms?{'platforms.instagram.status':'uncertain'}:{}),nextAt:d.platforms?now:END,error:'Previous publish interrupted; inspect Instagram',updatedAt:now});return null;}if(!['scheduled','processing'].includes(d.status))return null;tx.update(ref,{status:'processing',lease,nextAt:now+120000,updatedAt:now});return d;});if(!j)return {skipped:true};
 // Combined Current Affairs mode must never be bypassed by a job queued earlier.
 let guard;
 try{guard=await evaluateIndividualJob(j);}catch{return {deferred:true};}
 if(guard.block){await stopBlockedIndividual(ref,j).catch(()=>{});return {blocked:guard.reason};}
 const update=async fields=>firestore.runTransaction(async tx=>{const s=await tx.get(ref);if(s.data()?.lease!==lease)throw Error('Lease lost');tx.update(ref,{...fields,updatedAt:Date.now()});});
 const advance=fields=>update({status:'processing',nextAt:Date.now(),...fields});
 let publishing=false;
 try{await checkOwner(j.uid);await firestore.runTransaction(tx=>verifyQueuedApproval(tx,j));
 const wait=await firestore.runTransaction(tx=>combinedNextAt(tx,j,Date.now()));
 if(wait){await advance({nextAt:wait});return {deferred:true};}
 if(j.platforms||j.combined){
   const policy=await platformSettings();
   if(j.combined){
     const platforms=j.platforms||jobPlatforms(policy,{manual:true});
     if(policy.facebook===true&&platforms.facebook.status==='skipped'){
       platforms.facebook={status:'pending',media:[],attempts:0};
       await update({platforms});
     }else if(!j.platforms){
       await update({platforms});
     }
     j.platforms=platforms;
   }
   const instagram=j.platforms.instagram.status;
   const facebook=j.platforms.facebook;
   if(j.automaticTransfer&&policy.enabled!==true){
     await advance({nextAt:now+60000});
     return {deferred:true};
   }
   if(policy.facebook===true&&['pending','publishing'].includes(facebook.status)&&!(facebook.retryAt>now)){
     if(facebook.status==='pending'&&facebook.media.length===j.urls.length&&(!facebook.lastUploadAt||now-facebook.lastUploadAt<=20*3600000)&&j.automaticPublishing&&!j.publishSlotAt){
       const next=await firestore.runTransaction(async tx=>{
         const current=(await tx.get(ref)).data();
         if(current?.lease!==lease)throw Error('Lease lost');
         await verifyQueuedApproval(tx,j);
         return reservePublishSlot(tx,ref,current,Date.now());
       });
       if(next){await advance({nextAt:next});return {deferred:true};}
     }
     return facebookStage(j,async fields=>{
       await update(fields);
       if(fields.status==='published'&&isProductionDeployment()&&j.approvalLink?.id)
         await firestore.collection('instagramMediaCleanup').doc(j.approvalLink.id).set({nextAt:Date.now()},{merge:true});
     },undefined,()=>firestore.runTransaction(async tx=>{
       const current=(await tx.get(ref)).data();
       if(current?.lease!==lease)throw Error('Lease lost');
       await verifyQueuedApproval(tx,current);
       const guard=await evaluateIndividualJobTx(tx,current);
       if(guard.block){await stopBlockedIndividualTx(tx,ref,current,guard);return false;}
       const wait=await combinedNextAt(tx,current,Date.now());
       if(wait){tx.update(ref,{nextAt:wait});return false;}
       tx.update(ref,{'platforms.facebook.status':'publishing',nextAt:Date.now()+120000,updatedAt:Date.now()});
       return true;
     }));
   }
   if(instagram==='skipped'||instagram==='published'||instagram==='failed'||instagram==='uncertain'){
     if(['pending','publishing'].includes(facebook.status)){
       await advance({nextAt:Math.max(now+30000,facebook.retryAt||0)});
       return {deferred:true};
     }
     const complete=['published','skipped'].includes(instagram)&&['published','skipped'].includes(facebook.status);
     await update({status:complete?'published':'failed',nextAt:END});
     return {processed:ref.id};
   }
   if(policy.instagram===false){await advance({nextAt:now+60000});return {deferred:true};}
 }
 const account=ig();const h=history().doc(key(j,ref.id));if((await h.get()).exists){await update({status:'blocked',nextAt:END,error:'Existing publishing history; check Instagram'});return {blocked:true};}
 if(j.startedAt&&now-j.startedAt>20*3600000){await advance({phase:'create',children:[],containerId:'',startedAt:now});return {reset:true};}
 if(j.phase==='create'){const children=j.children||[];const url=j.urls[children.length];const c=await graph(`${account}/media`,{image_url:url,...(j.urls.length>1?{is_carousel_item:'true'}:{caption:j.caption})});if(!/^\d{5,30}$/.test(c.id||''))throw Error('Missing media ID');await advance({children:[...children,c.id],phase:'waitChild',startedAt:j.startedAt||now});}
 else if(j.phase==='waitChild'){const s=await graph(`${j.children.at(-1)}?fields=status_code`);if(s.status_code==='FINISHED'){if(j.children.length<j.urls.length)await advance({phase:'create'});else if(j.urls.length===1)await advance({phase:'publish',containerId:j.children[0]});else await advance({phase:'combine'});}else if(['ERROR','EXPIRED','PUBLISHED'].includes(s.status_code))throw Error('Child container '+s.status_code);else await advance({});}
 else if(j.phase==='combine'){const c=await graph(`${account}/media`,{media_type:'CAROUSEL',children:j.children.join(','),caption:j.caption});if(!/^\d{5,30}$/.test(c.id||''))throw Error('Missing carousel ID');await advance({phase:'waitParent',containerId:c.id});}
 else if(j.phase==='waitParent'){const s=await graph(`${j.containerId}?fields=status_code`);if(s.status_code==='FINISHED')await advance({phase:'publish'});else if(['ERROR','EXPIRED','PUBLISHED'].includes(s.status_code))throw Error('Carousel '+s.status_code);else await advance({});}
 else if(j.phase==='publish'){const locked=await firestore.runTransaction(async tx=>{const s=await tx.get(ref),old=await tx.get(h);if(s.data()?.lease!==lease||old.exists)throw Error('Publish lock unavailable');await verifyQueuedApproval(tx,j);const guard=await evaluateIndividualJobTx(tx,j);if(guard.block){await stopBlockedIndividualTx(tx,ref,s.data(),guard,Date.now());return 'blocked';}const next=(await combinedNextAt(tx,s.data(),Date.now()))||await reservePublishSlot(tx,ref,j,Date.now());if(next){tx.update(ref,{status:'processing',nextAt:next,updatedAt:Date.now()});return false;}tx.create(h,{jobId:ref.id,containerId:j.containerId,sourceKey:j.sourceKey,uid:j.uid,status:'publishing',createdAt:Date.now()});tx.update(ref,{status:'publishing',nextAt:Date.now()+120000});return true;});if(locked==='blocked')return {blocked:true};if(!locked)return {deferred:true};publishing=true;const p=await graph(`${account}/media_publish`,{creation_id:j.containerId});if(!p.id)throw Error('Missing published ID');const batch=firestore.batch();const facebookDone=!j.platforms||['published','skipped'].includes(j.platforms.facebook.status);if(facebookDone&&isProductionDeployment()&&j.approvalLink?.id)batch.set(firestore.collection('instagramMediaCleanup').doc(j.approvalLink.id),{nextAt:Date.now()},{merge:true});batch.update(h,{status:'published',mediaId:p.id});batch.update(ref,{status:facebookDone?'published':'processing',mediaId:p.id,nextAt:facebookDone?END:Date.now(),updatedAt:Date.now(),...(j.platforms?{'platforms.instagram':{status:'published',id:p.id,publishedAt:Date.now()}}:{})});await batch.commit();
 const permalink=await publishedLink(p.id).catch(()=>null);
 if(permalink){const links=firestore.batch();links.update(h,{permalink});links.update(ref,{permalink,...(j.platforms?{'platforms.instagram.permalink':permalink}:{})});await links.commit().catch(()=>{});}}
 else throw Error('Invalid phase');return {processed:ref.id};
 }catch(e){
  if(!publishing&&e.code==='STALE_INSTAGRAM_APPROVAL'){
    await update({status:'blocked',nextAt:END,error:e.message}).catch(()=>{});
    return {blocked:'stale-approval'};
  }
  if(publishing){await history().doc(key(j,ref.id)).update({status:'uncertain'}).catch(()=>{});await update({status:j.platforms?'processing':'uncertain',nextAt:j.platforms?Date.now():END,error:'Check Instagram before any retry',...(j.platforms?{'platforms.instagram.status':'uncertain'}:{})}).catch(()=>{});}else{const attempts=(j.attempts||0)+1;const isTransient=e.transient===true||/timed out|timeout|aborted|network/i.test(String(e.message||''));const retryDelay=Math.min(attempts,4)*60000;const keepProgress=isTransient&&j.phase!=='publish';await update({attempts,status:attempts>=5&&!j.platforms?'failed':'processing',nextAt:attempts>=5&&!j.platforms?END:Date.now()+retryDelay,...(attempts>=5&&j.platforms?{'platforms.instagram.status':'failed'}:{}),...(keepProgress?{}:{phase:'create',children:[],containerId:'',startedAt:0}),error:String(e.message).slice(0,300)}).catch(()=>{});}return {failed:true};}}
