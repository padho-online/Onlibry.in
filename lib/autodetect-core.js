import {isProductionDeployment} from './deployment-environment.js';
import {firestore} from './firebase-admin.js';
import {createHash,randomUUID} from 'node:crypto';
import {readUniversityExamUpdates} from '../api/exam-updates.js';
import {dayStart,isCurrentAffairs,istDate} from './currentaffairs-plan.js';
import {combinedMode,settingsRef as modeSettings} from './currentaffairs-mode.js';
const db=()=>firestore.collection(isProductionDeployment()?'instagramDetect':'instagramDetectPreview');
export const deletedPostRef=id=>firestore.collection(
  isProductionDeployment()?'instagramDeletedPosts':'instagramDeletedPostsPreview').doc(id);
const settings=()=>db().doc('settings');
const state=kind=>db().doc('state-'+kind);
const hash=s=>createHash('sha256').update(s).digest('hex');
const text=(v,n=500)=>String(v??'').slice(0,n);
export const detectionKinds=['exam','blog','currentaffairs'];
const defaults={enabled:false,exam:true,blog:true,currentaffairs:false,interval:15};
const fingerprint=identity=>hash(identity).slice(0,24);
export async function config() {
  const [snapshot,...states]=await Promise.all([settings().get(),...detectionKinds.map(kind=>state(kind).get())]);
  return {...defaults,...snapshot.data(),activation:Object.fromEntries(detectionKinds.map((kind,index)=>
    [kind,states[index].data()?.activatedAt??states[index].data()?.baselineAt??null]))};
}

export async function configure(body) {
  if (typeof body.enabled!=='boolean'||typeof body.exam!=='boolean'||typeof body.blog!=='boolean'||
      ![5,15,30,60].includes(body.interval)) throw Error('Invalid settings');
  const previous=(await settings().get()).data()||{};
  const next={...defaults,...previous,enabled:body.enabled,exam:body.exam,blog:body.blog,interval:body.interval};
  if (typeof body.currentaffairs==='boolean') next.currentaffairs=body.currentaffairs;
  const before={...defaults,...previous};
  const changed=detectionKinds.filter(kind=>(before.enabled&&before[kind])!==(next.enabled&&next[kind]));
  const baselines=new Map(await Promise.all(changed.filter(kind=>next.enabled&&next[kind]).map(async kind=>{
    const rows=await readSource(kind);
    return [kind,rows.map(row=>fingerprint(row.identity))];
  })));
  const now=Date.now();
  await firestore.runTransaction(async tx=>{
    const latest=(await tx.get(settings())).data()||{};
    if ((latest.revision||0)!==(previous.revision||0)) throw Error('Detection settings changed; reload and try again');
    tx.set(settings(),{enabled:next.enabled,interval:next.interval,revision:(latest.revision||0)+1,
      ...Object.fromEntries(detectionKinds.map(kind=>[kind,next[kind]]))},{merge:true});
    for (const kind of changed) {
      const baseline=baselines.get(kind);
      tx.set(state(kind),{lease:'',leaseUntil:0,...(baseline?{activatedAt:now,activationIds:baseline,
        initialized:true,lastScan:0,error:''}:{})},{merge:true});
    }
  });
}
async function json(url){const r=await fetch(url,{signal:AbortSignal.timeout(20000),cache:'no-store'});if(!r.ok)throw Error('Source HTTP '+r.status);return r.json();}
function publishedAt(value){
  const raw=text(value,80).trim().replace(' ','T');
  return raw.includes('T')&&!/(?:z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw+'Z':raw;
}
async function source(kind){if(kind==='currentaffairs'){const u=new URL(process.env.CAX_WORKER_URL);if(u.protocol!=='https:')throw Error('Invalid current affairs feed');const rows=await json(new URL('/public?recent=25',u));if(!Array.isArray(rows))throw Error('Invalid current affairs feed');return rows.filter(r=>r.id&&r.slug&&r.title).map(r=>({identity:text(r.id),slug:text(r.slug),title:text(r.title),published:publishedAt(r.published),url:'https://onlibry.in/current-affairs/article/'+encodeURIComponent(r.slug)}));}if(kind==='exam'){const rows=await readUniversityExamUpdates();return rows.filter(r=>r.id&&r.title).map(r=>({identity:text(r.id,500),title:text(r.title),university:text(r.university),published:text(r.published,80),url:text(r.url,2048),courses:text(r.courses),semester:text(r.semester),type:text(r.type),examPeriod:text(r.examPeriod),source:text(r.source,2048)}));}const base=new URL(process.env.VITE_BLOG_API_URL||'');if(base.protocol!=='https:')throw Error('Blog API must use HTTPS');const j=await json(new URL('/api/posts?limit=100',base));if(!j.success||!Array.isArray(j.posts))throw Error('Invalid blog feed');return j.posts.filter(r=>r.id&&r.slug&&r.title).map(r=>({identity:text(r.id,500),slug:text(r.slug),title:text(r.title),category:text(r.category),tags:Array.isArray(r.tags)?r.tags.slice(0,25).map(tag=>text(tag,100)):text(r.tags),source:text(r.source),author_name:text(r.author_name),published:publishedAt(r.publishedAt||r.published_at),url:'https://onlibry.in/blog/'+encodeURIComponent(r.slug)}));}
async function readSource(kind) {
  const rows=[...new Map((await source(kind)).map(row=>[row.identity,row])).values()];
  if (rows.length>20000) throw Error('Feed too large');
  return rows;
}

export function shouldDetect(kind,row,cutoff,baseline) {
  if (baseline.has(fingerprint(row.identity))) return false;
  if (kind==='exam') {
    if(row.examPeriod||!/^\d{4}-\d{2}-\d{2}$/.test(row.published))return false;
    const day=new Date(cutoff+19800000).toISOString().slice(0,10);
    return row.published>=day;
  }
  const date=Date.parse(row.published);
  return Number.isFinite(date)&&date>cutoff;
}

export async function scan(kind,manual=false) {
  if(!detectionKinds.includes(kind)) throw Error('Invalid source');
  const ref=state(kind),lease=randomUUID(),now=Date.now();
  const prior=await firestore.runTransaction(async tx=>{
    const c={...defaults,...(await tx.get(settings())).data()};
    const s=(await tx.get(ref)).data()||{};
    if((!manual&&(!c.enabled||!c[kind]))||(s.leaseUntil||0)>now||
      (!manual&&(s.lastScan||0)+c.interval*60000>now))return null;
    tx.set(ref,{lease,leaseUntil:now+240000},{merge:true});
    return s;
  });
  if(!prior)return {skipped:true};
  try {
    const rows=await readSource(kind);
    const baseline=new Set(manual?[]:prior.activationIds||[]);
    const cutoff=prior.activatedAt||prior.baselineAt||now;
    const candidates=manual
      ?rows.filter(row=>kind==='exam'
        ?row.published===istDate(now)&&!row.examPeriod
        :Date.parse(row.published)>=dayStart(istDate(now))&&Date.parse(row.published)<=now)
      :prior.initialized?rows.filter(row=>shouldDetect(kind,row,cutoff,baseline)):[];
    let added=0;
    for(let i=0;i<candidates.length;i+=100){
      const group=candidates.slice(i,i+100);
      added+=await firestore.runTransaction(async tx=>{
        const lock=(await tx.get(ref)).data();
        const c={...defaults,...(await tx.get(settings())).data()};
        if(lock?.lease!==lease||(!manual&&(!c.enabled||!c[kind])))throw Error('Detection changed; scan stopped');
        const selected=kind==='exam'?'individual':(await tx.get(modeSettings())).get('mode');
        const refs=group.map(row=>db().doc(hash(kind+':'+row.identity)));
        const existing=await tx.getAll(...refs,...refs.map(ref=>deletedPostRef(ref.id)));
        let count=0;
        group.forEach((row,index)=>{if(!existing[index].exists&&!existing[index+refs.length].exists){
          tx.create(refs[index],{...row,kind,status:'detected',detectedAt:now,
            ...(selected==='combined'&&isCurrentAffairs({...row,kind})?{combinedPool:true}:{})});
          count++;
        }});
        return count;
      });
    }
    await firestore.runTransaction(async tx=>{
      if((await tx.get(ref)).data()?.lease!==lease)throw Error('Detection changed; scan stopped');
      tx.set(ref,{...(!manual?{initialized:true}:{}),...(!manual&&!prior.initialized?{activatedAt:now,activationIds:rows.map(row=>fingerprint(row.identity))}:{}),
        lastScan:now,leaseUntil:0,error:'',total:rows.length,added},{merge:true});
    });
    return {kind,baseline:!manual&&!prior.initialized,added,total:rows.length};
  } catch(error) {
    await firestore.runTransaction(async tx=>{
      if((await tx.get(ref)).data()?.lease===lease)
        tx.set(ref,{lastScan:now,leaseUntil:0,error:text(error.message,300)},{merge:true});
    });
    throw error;
  }
}
export async function overview() {
  const [c,rows,combined,...states]=await Promise.all([config(),db().where('status','==','detected').limit(200).get(),combinedMode(),
    ...detectionKinds.map(kind=>state(kind).get())]);
  const summaries=Object.fromEntries(detectionKinds.map((kind,index)=>{
    const {activationIds,lease,...summary}=states[index].data()||{};
    return [kind,summary];
  }));
  return {config:c,...summaries,items:rows.docs.map(d=>({id:d.id,...d.data()}))
    .filter(r=>!['published','archived'].includes(r.renderDisposition)&&!(combined&&isCurrentAffairs(r))).sort((a,b)=>b.detectedAt-a.detectedAt)};
}
