import {isProductionDeployment} from './deployment-environment.js';
import {platformSettings} from './instagram-platforms.js';
import {firestore} from './firebase-admin.js';
import {config as detectConfig} from './autodetect-core.js';
import {autoApprovalSettings} from './autoapproval-core.js';
import {approvalItems,approvalRefs} from './approval-core.js';
import {publishItems,publishRefs} from './autopublish-core.js';
import {composeItems} from './autocompose-core.js';
import {queue} from './scheduler-core.js';
import {dashboardPost,matchesPost} from './dashboard-post.js';
import {combinedMode} from './currentaffairs-mode.js';
import {isCurrentAffairs} from './currentaffairs-plan.js';

const production=()=>isProductionDeployment();
const collection=()=>firestore.collection(production()?'instagramDetect':'instagramDetectPreview');
const cache=new Map();
const ttl=30000;
export const invalidateDashboard=()=>cache.set(collection().id,{time:0});

export async function dashboardSettings(){
  const [detect,auto,...settings]=await Promise.all([
    detectConfig(),autoApprovalSettings(),...['render-settings','compose-settings','publish-settings']
      .map(name=>collection().doc(name).get())
  ]);
  const [render,compose,transfer]=settings.map(doc=>doc.get('enabled')===true);
  const platforms=await platformSettings();
  return {...detect,render,compose,transfer,instagram:platforms.instagram!==false,facebook:platforms.facebook===true,auto:auto.enabled,gap:auto.gap,limit:auto.limit};
}

async function enrich(docs,jobs){
  const refs=new Map();
  for(const doc of docs){
    const r=doc.data();
    for(const ref of [...approvalRefs(r),...publishRefs(r)])refs.set(ref.path,ref);
  }
  const ordered=[...refs.values()];
  const states=new Map();
  for(let i=0;i<ordered.length;i+=100){
    const batch=await firestore.getAll(...ordered.slice(i,i+100),{fieldMask:['status']});
    for(const snap of batch)states.set(snap.ref.path,snap);
  }
  const read=(...refs)=>refs.map(ref=>states.get(ref.path));
  const [a,c,t]=await Promise.all([approvalItems(docs,read),composeItems(docs),publishItems(docs,read)]);
  const data={approval:{items:a},compose:{items:c},autopublish:{items:t},queue:jobs};
  return docs.map(doc=>dashboardPost({...doc.data(),id:doc.id},data));
}

async function buildIndex(){
  // Keep only metadata for sorting, filtering and counts between page requests.
  const [snapshot,combined]=await Promise.all([queue().orderBy('createdAt','desc')
    .select('approvalLink','sourceKey','status','scheduledAt','error','permalink','mediaId','platforms').get(),combinedMode()]);
  const jobs=snapshot.docs.map(doc=>({...doc.data(),id:doc.id}));
  const rows=[];
  const counts={all:0,active:0,review:0,scheduled:0,attention:0,archived:0,published:0,render:0,compose:0};
  let last;
  for(;;){
    let query=collection().where('status','==','detected').orderBy('__name__').limit(100);
    if(last)query=query.startAfter(last);
    const batch=await query.get();
    const visible=batch.docs.filter(doc=>!combined||!isCurrentAffairs(doc.data())||['published','archived'].includes(doc.get('renderDisposition')));
    for(const post of await enrich(visible,jobs)){
      rows.push({id:post.id,title:post.title||'',status:post.status,detectedAt:post.detectedAt||0});
      counts.all++;
      counts[post.status]++;
      if(post.status!=='archived'&&post.status!=='published')counts.active++;
    }
    if(batch.size<100)break;
    last=batch.docs.at(-1);
  }
  rows.sort((a,b)=>b.detectedAt-a.detectedAt||b.id.localeCompare(a.id));
  return {rows,counts,jobs};
}

async function index(fresh){
  const key=collection().id;
  const entry=cache.get(key);
  if(entry&&!fresh&&Date.now()-entry.time<ttl)return entry.result;
  // Never share an in-flight I/O promise between Worker requests.
  const result=await buildIndex();
  // An invalidation or newer completed request must not be overwritten.
  if(cache.get(key)===entry)cache.set(key,{time:Date.now(),result});
  return result;
}

export async function dashboardAttentionCount(){
  const {counts}=await index(false);
  return {count:counts.attention};
}

export async function dashboardPage({tab,filter,search,page,fresh}){
  const {rows,counts,jobs}=await index(fresh);
  const matches=rows.filter(row=>matchesPost(row,tab,filter,search));
  const current=Math.min(page,Math.max(0,Math.ceil(matches.length/25)-1));
  const ids=matches.slice(current*25,current*25+25);
  const docs=ids.length?await firestore.getAll(...ids.map(row=>collection().doc(row.id))):[];
  const items=await enrich(docs.filter(doc=>doc.exists),jobs);
  return {items,counts,page:current,hasNext:(current+1)*25<matches.length,
    environment:production()?'Production':'Preview'};
}
