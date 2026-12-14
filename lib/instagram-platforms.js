import {isProductionDeployment} from './deployment-environment.js';
import {firestore} from './firebase-admin.js';

const prod=()=>isProductionDeployment();
const END=8640000000000000;
const settings=()=>firestore.collection(prod()?'instagramDetect':'instagramDetectPreview').doc('publish-settings');
export const platformSettings=async tx=>(await (tx?tx.get(settings()):settings().get())).data()||{};

export function jobPlatforms(settings,{manual=false,detectedAt=0}={}){
  const instagram=settings.instagram!==false;
  const facebook=settings.facebook===true && Number.isFinite(settings.facebookActivatedAt) &&
    (manual||detectedAt>=settings.facebookActivatedAt);
  return {instagram:{status:instagram?'pending':'skipped'},facebook:{status:facebook?'pending':'skipped',media:[],attempts:0}};
}

export async function facebookBridge(action,body={}){
  const configured=process.env.FACEBOOK_PUBLISH_WORKER_URL||'https://onlibry-schedulerx.mdhabibul12212141.workers.dev';
  const url=new URL('/facebook',configured);
  const secret=process.env.FACEBOOK_BRIDGE_SECRET||process.env.SCHEDULERX_SECRET;
  if(url.protocol!=='https:'||url.username||url.password||url.port||
    !/^onlibry-schedulerx(?:-preview)?\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname)||!secret)
    throw Error('Facebook publisher is unavailable');
  let response;
  try {
    response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',
      'X-Scheduler-Secret':secret},body:JSON.stringify({action,...body}),
      redirect:'error',signal:AbortSignal.timeout(30000)});
  } catch(err) {
    const timedOut=err?.name==='TimeoutError'||err?.name==='AbortError'||/abort|timeout/i.test(String(err?.message||''));
    const error=Error(timedOut?'Facebook publisher timed out':'Facebook publisher connection failed');
    error.transient=true;
    error.uncertain=action==='publish';
    if(action!=='publish')error.definiteRejected=true;
    throw error;
  }
  if(response.status===401){
    const error=Error('Facebook publisher connection is not authorized');
    error.blocked=true;
    error.definiteRejected=true;
    throw error;
  }
  const result=await response.json();
  if(!response.ok){
    const error=Error(/^Facebook [\w .-]{1,100}$/.test(result.error||'')?result.error:'Facebook publisher failed');
    error.blocked=result.blocked===true;
    error.uncertain=result.uncertain===true;
    error.definiteRejected=result.blocked===true||result.uncertain===false;
    throw error;
  }
  return result;
}

export async function facebookStage(job, update, gateway=facebookBridge,beforePublish=async()=>true){
  const facebook=job.platforms.facebook;
  const media=facebook.media||[];
  const now=Date.now();
  const instagramDone=['published','skipped','failed','uncertain'].includes(job.platforms.instagram.status);
  const complete=job.platforms.instagram.status==='published'||job.platforms.instagram.status==='skipped';
  const save=async(state,fields={})=>update({'platforms.facebook':{...facebook,...state},...fields});
  const published=async result=>save({status:'published',id:result.id,permalink:result.permalink||null,publishedAt:now,error:''},
    instagramDone?{status:complete?'published':'failed',nextAt:END}:{status:'processing',nextAt:now});
  let accepted=false;
  try {
    if(facebook.status==='publishing'||facebook.status==='uncertain'){
      const remote=await gateway('reconcile',{media});
      if(remote.id)await published(remote);
      else await save({status:'uncertain',error:'No exact Facebook match found. Inspect the Page before retrying.'},
        instagramDone?{status:'failed',nextAt:END}:{status:'processing',nextAt:now});
      return {handled:true,reconciled:Boolean(remote.id)};
    }
    if(media.length<job.urls.length){
      const result=await gateway('upload',{url:job.urls[media.length]});
      await save({status:'pending',media:[...media,result.id],lastUploadAt:now},{status:'processing',nextAt:now});
      return {handled:true};
    }
    if(facebook.lastUploadAt&&now-facebook.lastUploadAt>20*3600000){
      await save({status:'pending',media:[]},{status:'processing',nextAt:now});
      return {handled:true};
    }
    if(!await beforePublish())return {handled:true,deferred:true};
    await save({status:'publishing'},{status:'processing',nextAt:now+120000});
    let result;
    try {result=await gateway('publish',{media,caption:job.caption});}
    catch(error){
      if(error.definiteRejected) throw error;
      accepted=true;
      await save({status:'publishing',error:'Facebook result is uncertain; checking Page history.'},{status:'processing',nextAt:now+60000});
      return {handled:true};
    }
    accepted=true;
    await published(result);
    return {handled:true};
  }catch(error){
    if(accepted)throw error;
    const attempts=(facebook.attempts||0)+1;
    const reconciling=['publishing','uncertain'].includes(facebook.status);
    const terminal=reconciling||error.blocked||attempts>=5;
    const retryDelay=Math.min(attempts,4)*60000;
    await save({status:reconciling?'uncertain':error.blocked?'blocked':terminal?'failed':'pending',
      attempts,error:String(error.message).slice(0,160),retryAt:terminal?0:now+retryDelay},
      terminal&&instagramDone?{status:'failed',nextAt:END}:{status:'processing',nextAt:terminal||!instagramDone?now:now+retryDelay});
    return {handled:true,failed:true};
  }
}
