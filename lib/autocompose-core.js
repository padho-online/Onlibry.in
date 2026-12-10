import {isProductionDeployment} from './deployment-environment.js';
import {firestore} from './firebase-admin.js';
import {createHash} from 'node:crypto';
import {composeCaption} from './caption-template.js';
import {combinedMode} from './currentaffairs-mode.js';
import {isCurrentAffairs} from './currentaffairs-plan.js';
const db=()=>firestore.collection(isProductionDeployment()?'instagramDetect':'instagramDetectPreview');
const settings=()=>db().doc('compose-settings');
const version=r=>createHash('sha256').update(JSON.stringify([r.renderedAt,r.renderParts,r.title,r.url,r.slug,r.university,r.courses,r.semester])).digest('hex');
const eligible=r=>r?.status==='detected'&&!r.deletionRequested&&r.renderStatus==='rendered'&&!['archived','published'].includes(r.renderDisposition)&&Array.isArray(r.renderParts)&&r.renderParts.length>0&&!r.combined;
const current=r=>r.composeVersion===version(r)&&Array.isArray(r.composeDrafts)&&r.composeDrafts.length===r.renderParts.length;
const config=async()=>({enabled:false,...(await settings().get()).data()});
async function* records(){let cursor;for(;;){let q=db().where('status','==','detected').orderBy('__name__').limit(100);if(cursor)q=q.startAfter(cursor);const s=await q.get();for(const d of s.docs)yield d;if(s.size<100)return;cursor=s.docs.at(-1);}}
export async function composeItems(docs){const items=[];for await(const d of docs){const r=d.data();if(eligible(r))items.push({id:d.id,title:r.title,kind:r.kind,version:version(r),revision:r.composeRevision||0,parts:r.renderParts.map(p=>p.length),drafts:current(r)?r.composeDrafts:[],detectedAt:r.detectedAt});}return items;}
export async function composeOverview(){const items=await composeItems(records());return {environment:isProductionDeployment()?'Production':'Preview',config:await config(),items:items.sort((a,b)=>b.detectedAt-a.detectedAt)};}
export async function composeAction(b,manual=true){if(b.action==='compose-configure'){if(typeof b.enabled!=='boolean')throw Error('Invalid setting');await settings().set({enabled:b.enabled});return true;}
 if(!manual&&!(await config()).enabled)return {skipped:true};let id=b.id;if(!id&&!manual){const skipCurrent=await combinedMode();for await(const d of records()){const r=d.data();if(eligible(r)&&!current(r)&&!(skipCurrent&&isCurrentAffairs(r))){id=d.id;break;}}if(!id)return {idle:true};}if(!/^[a-f0-9]{64}$/.test(id||''))throw Error('Invalid record');
 return firestore.runTransaction(async tx=>{const ref=db().doc(id),r=(await tx.get(ref)).data();if(!eligible(r))throw Error('Carousel not ready');const v=version(r);if(manual&&b.version!==v)throw Error('Carousel changed; refresh');let drafts=current(r)?r.composeDrafts:null;
 if(b.action==='compose-save'){if(!drafts||!Number.isInteger(b.part)||!drafts[b.part]||typeof b.caption!=='string'||!b.caption.trim()||b.caption.length>2200||!Number.isFinite(b.suggestedAt)||b.suggestedAt<0)throw Error('Invalid draft');if(b.revision!==r.composeRevision)throw Error('Draft changed; refresh');drafts=drafts.map((d,i)=>i===b.part?{...d,caption:b.caption,suggestedAt:b.suggestedAt}:d);}
 else if(b.action==='compose-generate'){if(drafts&&!manual)return {skipped:true};if(drafts&&b.revision!==r.composeRevision)throw Error('Draft changed; refresh');drafts=r.renderParts.map((p,i)=>({caption:composeCaption(r,i,r.renderParts.length),suggestedAt:0}));}else throw Error('Unknown composition action');
 const revision=(r.composeRevision||0)+1;tx.update(ref,{composeVersion:v,composeDrafts:drafts,composeRevision:revision,composedAt:Date.now(),...(b.action==='compose-save'?{approvals:{...r.approvals,[b.part]:{status:'pending',at:Date.now()}}}:{})});return {id,parts:drafts.length,revision};});}
