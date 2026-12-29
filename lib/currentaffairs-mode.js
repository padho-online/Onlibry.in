import {isProductionDeployment} from './deployment-environment.js';
import {firestore} from './firebase-admin.js';
import {hash} from './approval-stamp.js';
import {combinedSourceKey,dayStart,istDate,shiftDate} from './currentaffairs-plan.js';

const collection=()=>firestore.collection(isProductionDeployment()?'instagramDetect':'instagramDetectPreview');
export const settingsRef=()=>collection().doc('currentaffairs-settings');

export function plannedCombinedParts(settings){
  const plan=settings.plan;
  const account=process.env.INSTAGRAM_USER_ID;
  if(settings.mode!=='combined'||!Array.isArray(plan?.articles)||!/^\d{5,30}$/.test(account||''))return [];
  return Array.from({length:Math.max(0,plan.parts-plan.nextPart)},(_,offset)=>{
    const index=plan.nextPart+offset;
    const part=(plan.basePart||0)+index+1;
    const sourceKey=combinedSourceKey(plan.batch,part);
    return {id:hash(account+':'+sourceKey),sourceKey,planned:true,createdAt:plan.createdAt,
      status:index===plan.nextPart&&plan.renderRetryAt?'failed':'planned',
      combined:{batch:plan.batch,part,total:(plan.basePart||0)+plan.parts,
        articleIds:plan.articles.slice(index*plan.capacity,(index+1)*plan.capacity).map(article=>article.id)}};
  });
}

export const defaultSettings={mode:'individual',publishTime:'18:00'};
export const validMode=mode=>mode==='combined'||mode==='individual';
export const validPublishTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export async function currentAffairsSettings(){
  const data=(await settingsRef().get()).data()||{};
  return {
    ...defaultSettings,...data,
    mode:validMode(data.mode)?data.mode:defaultSettings.mode,
    publishTime:validPublishTime(data.publishTime)?data.publishTime:defaultSettings.publishTime
  };
}

let cached=null;
/** Cheap read used by the existing per-article automation to stand down. */
export async function currentAffairsMode(){
  if(cached&&cached.at>Date.now()-5000)return cached.mode;
  const settings=await currentAffairsSettings();
  cached={at:Date.now(),mode:settings.mode};
  return settings.mode;
}
export const combinedMode=async()=>await currentAffairsMode()==='combined';
export const resetModeCache=()=>{cached=null;};

/**
 * Persist the mode and daily time in the existing InstaPublishX database.
 * Switching modes resets the batch plan so a stale plan can never publish.
 */
export async function configureCurrentAffairs(body,uid){
  if(!validMode(body?.mode))throw Error('Select Combined Post or Individual Post');
  const publishTime=body?.publishTime??defaultSettings.publishTime;
  if(!validPublishTime(publishTime))throw Error('Choose a valid IST publishing time');
  const result=await firestore.runTransaction(async tx=>{
    const ref=settingsRef();
    const previous=(await tx.get(ref)).data()||{};
    const before=validMode(previous.mode)?previous.mode:defaultSettings.mode;
    const changed=before!==body.mode;
    const needWindow=body.mode==='combined'&&!(Number(previous.combinedAt)>0);
    const now=Date.now();
    const reset=changed||needWindow;
    const next={
      mode:body.mode,
      publishTime,
      uid,
      updatedAt:now,
      revision:(previous.revision||0)+1,
      ...(reset?{
        plan:null,
        manualScan:null,
        batchScan:null,
        combinedReconcile:null,
        individualReconcile:null,
        modeSwitchReconcile:null,
        lastBatchDate:body.mode==='combined'?shiftDate(istDate(now),-1):null,
        combinedAt:body.mode==='combined'?dayStart(istDate(now)):null,
        tickLease:'',
        tickLeaseUntil:0
      }:{})
    };
    tx.set(ref,next,{merge:true});
    return {before,after:body.mode,changed};
  });
  resetModeCache();
  return result;
}
