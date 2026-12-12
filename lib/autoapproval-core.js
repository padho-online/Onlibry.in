import {isProductionDeployment} from './deployment-environment.js';
import {firestore,auth} from './firebase-admin.js';
import {hash,version,stamp} from './approval-stamp.js';
import {queue,validate} from './scheduler-core.js';
import {combinedMode} from './currentaffairs-mode.js';
import {isCurrentAffairs} from './currentaffairs-plan.js';
const db=()=>firestore.collection(isProductionDeployment()?'instagramDetect':'instagramDetectPreview');
const cfg=()=>db().doc('autoapproval-settings');
// The settings document is written by an admin JSON POST and read again by the
// scheduler. Both sides must agree on the stored field names and types.
export const publishGaps=[0,1,5,15,30,60];
export const defaultPublishLimit=25;
const number=value=>{
  if(typeof value==='number')return Number.isFinite(value)?value:null;
  if(typeof value==='string'&&/^-?\d+(?:\.\d+)?$/.test(value.trim()))return Number(value.trim());
  return null;
};
/**
 * Normalize an admin payload. JSON from the form already carries real booleans
 * and numbers, but older callers/forms sent 'true'/'false' and numeric strings;
 * those are valid values and must keep saving. Anything else is rejected with a
 * message that names the field.
 */
export function normalizeAutoApproval(input={}){
  const raw=input?.enabled;
  const enabled=typeof raw==='boolean'?raw:
    raw===1||raw==='1'||raw==='true'||raw==='on'?true:
    raw===0||raw==='0'||raw==='false'||raw==='off'?false:null;
  if(enabled===null)throw Error('Invalid auto approval settings: "enabled" must be true or false');
  const gap=number(input?.gap);
  if(gap===null||!publishGaps.includes(gap))
    throw Error(`Invalid auto approval settings: "gap" must be one of ${publishGaps.join(', ')} minutes`);
  const limit=number(input?.limit);
  if(limit===null||!Number.isInteger(limit)||limit<1||limit>50)
    throw Error('Invalid auto approval settings: "limit" must be a whole number from 1 to 50');
  return {enabled,gap,limit};
}
/** The exact document fields saved for a normalized payload. */
export function autoApprovalFields({enabled,gap,limit},uid){
  return {enabled,publishGap:gap,publishLimit:limit,uid};
}
/** Read the saved document back into the shape the admin form and scheduler use. */
export function savedAutoApproval(data={}){
  const gap=number(data?.publishGap);
  const limit=number(data?.publishLimit);
  return {
    enabled:data?.enabled===true||data?.enabled==='true',
    gap:gap!==null&&publishGaps.includes(gap)?gap:0,
    limit:limit!==null&&Number.isInteger(limit)&&limit>=1&&limit<=50?limit:defaultPublishLimit
  };
}
const eligible=r=>r?.status==='detected'&&r.renderStatus==='rendered'&&!['archived','published'].includes(r.renderDisposition)&&Array.isArray(r.renderParts)&&r.renderParts.length>0&&r.composeVersion===version(r)&&r.composeDrafts?.length===r.renderParts.length&&!r.combined&&!Object.keys(r.approvals||{}).length&&!Object.keys(r.transfers||{}).length;
const source=(r,i)=>r.kind==='currentaffairs'?`currentaffairs:${r.identity}:${i+1}`:r.kind==='exam'?`${r.identity}:${i+1}`:i===0?`blog:${r.slug}`:`blog:${r.slug}:part:${i+1}`;
export async function autoApprovalSettings(){return savedAutoApproval((await cfg().get()).data()||{});}
export async function configureAutoApproval(b,uid){const settings=normalizeAutoApproval(b);await cfg().set(autoApprovalFields(settings,uid),{merge:true});return true;}
export async function autoApproveTick(){const c=(await cfg().get()).data();if(!c?.enabled)return {skipped:true};const uid=c.uid;if(!uid||!(process.env.INDEXX_ADMIN_UIDS||'').split(',').map(x=>x.trim()).includes(uid)||(await auth.getUser(uid)).disabled)return {blocked:true};const ig=process.env.INSTAGRAM_USER_ID;if(!/^\d{5,30}$/.test(ig||''))throw Error('Instagram ID missing');const skipCurrent=await combinedMode();let cursor;for(;;){let q=db().where('status','==','detected').orderBy('__name__').limit(100);if(cursor)q=q.startAfter(cursor);const page=await q.get();for(const doc of page.docs){if(!eligible(doc.data()))continue;if(skipCurrent&&isCurrentAffairs(doc.data()))continue;const result=await firestore.runTransaction(async tx=>{const r=(await tx.get(doc.ref)).data(),s=(await tx.get(cfg())).data(),owner=(await tx.get(firestore.collection('users').doc(uid))).data();if(!s?.enabled||s.uid!==uid||owner?.isAdmin!==true||!eligible(r))return null;const now=Date.now();const refs=r.renderParts.flatMap((_,i)=>{const k=source(r,i);return [firestore.collection('instagramJobs').doc(hash(`${ig}:notice:${k}`)),queue().doc(hash(`${ig}:${k}`))];});if((await tx.getAll(...refs)).some(x=>x.exists))return null;const drafts=r.composeDrafts.map(d=>({caption:d.caption,suggestedAt:0}));try{drafts.forEach((d,i)=>{if(!d.caption.trim())throw Error('Empty caption');validate({urls:r.renderParts[i],caption:d.caption,sourceKey:source(r,i),scheduledAt:d.suggestedAt,status:'scheduled',immediate:true});});}catch{return null;}const next={...r,approvalStampVersion:2,composeDrafts:drafts,composeRevision:(r.composeRevision||0)+1};const revision=(r.approvalRevision||0)+1;const approvals=Object.fromEntries(drafts.map((_,i)=>[i,{status:'approved',stamp:stamp(next),uid,at:now,automatic:true}]));tx.update(doc.ref,{approvalStampVersion:2,composeDrafts:drafts,composeRevision:next.composeRevision,approvalRevision:revision,approvals});drafts.forEach((_,i)=>tx.create(db().doc(`approval-event-${doc.id}-${revision}-${i}`),{part:i,action:'auto-approve',uid,at:now,stamp:stamp(next)}));return {id:doc.id,parts:drafts.length};});if(result)return result;}if(page.size<100)return {idle:true};cursor=page.docs.at(-1);}}
