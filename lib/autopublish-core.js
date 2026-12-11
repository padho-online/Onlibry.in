import {isProductionDeployment} from './deployment-environment.js';
import {facebookBridge,jobPlatforms} from './instagram-platforms.js';
import {assertSlidesAvailable} from './instagram-media-cleanup.js';
import {firestore,auth} from './firebase-admin.js';
import {hash,version,stamp} from './approval-stamp.js';
import {queue,validate} from './scheduler-core.js';
import {combinedMode,settingsRef} from './currentaffairs-mode.js';
import {individualGuardDecision} from './currentaffairs-guard.js';
import {isCurrentAffairs} from './currentaffairs-plan.js';
import {readGoLiveCutoff} from './instagram-go-live.js';
const prod=()=>isProductionDeployment();
const db=()=>firestore.collection(prod()?'instagramDetect':'instagramDetectPreview');
const settings=()=>db().doc('publish-settings');
const ready=r=>r?.status==='detected'&&r.renderStatus==='rendered'&&!['archived','published'].includes(r.renderDisposition)&&r.composeVersion===version(r)&&Array.isArray(r.renderParts)&&r.composeDrafts?.length===r.renderParts.length;
const source=(r,i)=>r.kind==='currentaffairs'?`currentaffairs:${r.identity}:${i+1}`:r.kind==='exam'?`${r.identity}:${i+1}`:i===0?`blog:${r.slug}`:`blog:${r.slug}:part:${i+1}`;
// Current Affairs jobs created before this release used the blog key shape.
const legacySource=(r,i)=>r.kind==='currentaffairs'?(i===0?`blog:${r.slug}`:`blog:${r.slug}:part:${i+1}`):source(r,i);
const approved=(r,i)=>ready(r)&&!r.deletionRequested&&r.approvals?.[i]?.status==='approved'&&r.approvals[i].stamp===stamp(r);
function refs(r,i){const ig=process.env.INSTAGRAM_USER_ID;if(!/^\d{5,30}$/.test(ig||''))throw Error('Instagram ID missing');const k=source(r,i),l=legacySource(r,i);const existing=r.transfers?.[i]?.jobId;return [firestore.collection('instagramJobs').doc(hash(`${ig}:notice:${k}`)),queue().doc(/^[a-f0-9]{64}$/.test(existing||'')?existing:hash(`${ig}:${k}`)),...(l!==k?[firestore.collection('instagramJobs').doc(hash(`${ig}:notice:${l}`))]:[])];}
async function* records(){let cursor;for(;;){let q=db().where('status','==','detected').orderBy('__name__').limit(100);if(cursor)q=q.startAfter(cursor);const s=await q.get();for(const d of s.docs)yield d;if(s.size<100)return;cursor=s.docs.at(-1);}}
export function publishRefs(r){
  if(!ready(r))return [];
  return r.renderParts.flatMap((_,i)=>approved(r,i)||r.transfers?.[i]?refs(r,i):[]);
}
export async function publishItems(docs,read=(...refs)=>firestore.getAll(...refs)){const items=[];for await(const d of docs){const r=d.data();if(!ready(r))continue;for(let i=0;i<r.renderParts.length;i++){if(!approved(r,i)&&!r.transfers?.[i])continue;const [h,q]=await read(...refs(r,i));const time=r.composeDrafts[i].suggestedAt;items.push({id:d.id,part:i,title:r.title,kind:r.kind,currentAffairs:isCurrentAffairs(r),time,detectedAt:r.detectedAt||0,stamp:stamp(r),status:q.data()?.platforms?q.data().status:h.exists?(h.data().status==='published'?'published':'blocked'):q.exists?q.data().status:!approved(r,i)?'stale':time!==0&&time<Date.now()+30000?'expired':'ready',transfer:r.transfers?.[i]||null});}}return items;}
async function publishingControls(){
 const cfg=(await settings().get()).data()||{};
 return {enabled:cfg.enabled===true,instagram:cfg.instagram!==false,facebook:cfg.facebook===true,
  facebookActivatedAt:cfg.facebookActivatedAt||null};
}
async function configurePublishing(body){
 if(typeof body.enabled!=='boolean')throw Error('Invalid setting');
 const current=await publishingControls();
 const facebook=typeof body.facebook==='boolean'?body.facebook:current.facebook;
 if(facebook&&!current.facebook)await facebookBridge('verify');
 return firestore.runTransaction(async tx=>{
  const ref=settings(),previous=(await tx.get(ref)).data()||{};
  if(facebook&&!current.facebook && previous.facebook===true)throw Error('Publishing settings changed; reload and try again');
  tx.set(ref,{enabled:body.enabled,...(typeof body.instagram==='boolean'?{instagram:body.instagram}:{}),
    ...(typeof body.facebook==='boolean'?{facebook,...(facebook&&previous.facebook!==true?{facebookActivatedAt:Date.now()}: {})}: {})},{merge:true});
  return true;
 });
}
export async function publishOverview(){const items=await publishItems(records());return {environment:prod()?'Production':'Preview',...await publishingControls(),items};}
export async function publishAction(b,manual=true){if(b.action==='check-facebook'&&manual)return facebookBridge('verify');if(b.action==='configure'&&manual)return configurePublishing(b);if(!manual&&!(await settings().get()).data()?.enabled)return {skipped:true};let id=b.id,i=b.part;if(!manual){const overview=await publishOverview();const skipCurrent=await combinedMode();const cutoff=await readGoLiveCutoff();const row=overview.items.find(x=>x.status==='ready'&&x.detectedAt>=cutoff&&!(skipCurrent&&x.currentAffairs)&&Object.values(jobPlatforms(overview,{detectedAt:x.detectedAt})).some(platform=>platform.status==='pending'));if(!row)return {idle:true};({id,part:i}=row);}if(!/^[a-f0-9]{64}$/.test(id||'')||!Number.isInteger(i)||i<0)throw Error('Invalid part');const ref=db().doc(id);const initial=(await ref.get()).data();if(!approved(initial,i))throw Error('Approval no longer valid');const uid=initial.approvals[i].uid;const user=await auth.getUser(uid);if(user.disabled||!(process.env.INDEXX_ADMIN_UIDS||'').split(',').map(x=>x.trim()).includes(uid))throw Error('Approving admin no longer authorized');return firestore.runTransaction(async tx=>{const r=(await tx.get(ref)).data();const owner=await tx.get(firestore.collection('users').doc(uid));const cfg=await tx.get(settings());if(!manual&&cfg.data()?.enabled!==true)return {skipped:true};if(!approved(r,i)||r.approvals[i].uid!==uid||owner.data()?.isAdmin!==true||(manual&&b.stamp!==stamp(r)))throw Error('Approval changed; refresh');const [hr,qr]=refs(r,i);const [h,q]=await tx.getAll(hr,qr);if(h.exists||q.exists)throw Error('Existing publishing history or queue job');const d=r.composeDrafts[i];const caGuard=individualGuardDecision({mode:(await tx.get(settingsRef())).get('mode'),record:r});if(caGuard.block)throw Error(caGuard.message);const v=validate({urls:r.renderParts[i],caption:d.caption,sourceKey:source(r,i),scheduledAt:d.suggestedAt,status:'scheduled',immediate:d.suggestedAt===0});await assertSlidesAvailable(v.urls,tx);const platforms=jobPlatforms(cfg.data()||{},{manual,detectedAt:r.detectedAt||0});if(Object.values(platforms).every(item=>item.status==='skipped'))return {skipped:true};const now=Date.now();tx.create(qr,{...v,platforms,...(!prod()?{status:'draft',nextAt:8640000000000000}:{}),uid,createdAt:now,updatedAt:now,attempts:0,children:[],containerId:'',phase:'create',error:'',approvalLink:{id,part:i,stamp:stamp(r),at:r.approvals[i].at},automaticPublishing:d.suggestedAt===0,automaticTransfer:!manual});tx.update(ref,{transfers:{...r.transfers,[i]:{jobId:qr.id,at:now,uid}}});return {id:qr.id,status:prod()?'scheduled':'draft'};});}
export async function verifyQueuedApproval(tx,j){if(!j.approvalLink)return;const a=j.approvalLink;const r=(await tx.get(db().doc(a.id))).data();if(!prod()||!approved(r,a.part)||stamp(r)!==a.stamp||r.approvals[a.part].at!==a.at||r.approvals[a.part].uid!==j.uid||(source(r,a.part)!==j.sourceKey&&legacySource(r,a.part)!==j.sourceKey)||JSON.stringify(r.renderParts[a.part])!==JSON.stringify(j.urls)||r.composeDrafts[a.part].caption!==j.caption||r.composeDrafts[a.part].suggestedAt!==(j.automaticPublishing?0:j.scheduledAt))throw Error('Queued approval no longer valid');}
