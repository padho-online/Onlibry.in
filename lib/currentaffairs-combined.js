import {isProductionDeployment} from './deployment-environment.js';
import {FieldPath,FieldValue} from './firestore-fields.js';
import {retryRenderAt} from '../cloudflare/render-queue.js';
import {firestore} from './firebase-admin.js';
import {createHash,randomUUID} from 'node:crypto';
import {assertSlidesAvailable} from './instagram-media-cleanup.js';
import {deleteSlides,slideAsset} from './published-media.js';
import {jobPlatforms,platformSettings} from './instagram-platforms.js';
import {selectTemplate} from './instagram-template-store.js';
import {loadTemplateImage,renderNumberedSlide} from '#instagram-template-render';
import {sectionVisibility,slideForEntry,visibleSlide} from './instagram-section-plan.js';
import {templateImageUrl} from './instagram-template.js';
import {templateLogo,uploadSlide} from './autorender-core.js';
import {currentAffairsSettings,settingsRef,validMode} from './currentaffairs-mode.js';
import {deletedPostRef} from './autodetect-core.js';
import {publicationEvidence,reconcileIndividualCurrentAffairs,stopBlockedIndividual} from './currentaffairs-guard.js';
import {
  articleSummary,combinedCaption,combinedCapacity,combinedSourceKey,coverLine,cutoffAt,dateLabel,dayStart,dueBatchDate,
  eligibleRecords,isCurrentAffairs,istDate,partCount,publishedAt,retryAction,shiftDate
} from './currentaffairs-plan.js';
import {
  CANDIDATE_KINDS,CANDIDATE_PAGE_SIZE,MAX_CANDIDATE_RECORDS,SCAN_OP_BUDGET,addScanIds,matchesBatchScan,newBatchScan
} from './currentaffairs-scan-state.js';

const production=()=>isProductionDeployment();
const detect=()=>firestore.collection(production()?'instagramDetect':'instagramDetectPreview');
const queue=()=>firestore.collection(production()?'instagramSchedule':'instagramSchedulePreview');
const END=8640000000000000;
const hash=value=>createHash('sha256').update(value).digest('hex');
const ig=()=>{const id=process.env.INSTAGRAM_USER_ID;if(!/^\d{5,30}$/.test(id||''))throw Error('Instagram ID missing');return id;};
const clean=value=>String(value??'').replace(/\s+/g,' ').trim();
// Firestore work is bounded per scheduled tick. Candidate scans and
// reconciliation keep a cursor in the existing Current Affairs settings
// document so a large backlog continues on the next tick instead of being
// truncated or silently skipped.
const BATCH_LOOKUP_PAGE_SIZE=100;
const BATCH_LOOKUP_MAX_PAGES=10;
const RECONCILE_PAGE_SIZE=20;
const RECONCILE_MAX_PAGES=2;
const RECONCILE_MAX_CHANGES=10;
const MODE_SWITCH_PAGE_SIZE=50;
const MODE_SWITCH_MAX_PAGES=4;

function scanCursorOf(snapshot,field='detectedAt'){
  const raw=snapshot.get(field);
  const value=typeof raw==='number'?raw:Number(raw&&typeof raw.toMillis==='function'?raw.toMillis():raw)||0;
  return {[field]:value,id:snapshot.id};
}

async function collectAllBounded(baseQuery,{pageSize=BATCH_LOOKUP_PAGE_SIZE,maxPages=BATCH_LOOKUP_MAX_PAGES}={}){
  const docs=[];
  let last=null;
  for(let page=0;page<maxPages;page++){
    let query=baseQuery.orderBy(FieldPath.documentId());
    if(last)query=query.startAfter(last);
    const snapshot=await query.limit(pageSize).get();
    docs.push(...snapshot.docs);
    if(snapshot.size<pageSize)return {docs,complete:true};
    last=snapshot.docs.at(-1);
  }
  return {docs,complete:false};
}

async function saveBatchScan(scan,{manualId,activation}){
  return firestore.runTransaction(async tx=>{
    const current=(await tx.get(settingsRef())).data()||{};
    if(current.mode!=='combined')return false;
    if((Number(current.combinedAt)||0)!==Number(activation||0))return false;
    if(manualId&&current.manualScan?.id!==manualId)return false;
    tx.set(settingsRef(),{batchScan:scan},{merge:true});
    return true;
  });
}

async function scanCandidatePage(scan,kind,{delta=false}={}){
  const cursor=delta?scan.deltaCursors[kind]:scan.candidateCursors[kind];
  // Uses the deployed status+detectedAt index; kind is checked after the
  // bounded page read so no undeployed composite index is required.
  let query=detect().where('status','==','detected');
  if(delta)query=query.where('detectedAt','>=',Number(scan.startedAt)||0);
  query=query.orderBy('detectedAt','desc').orderBy(FieldPath.documentId(),'desc');
  if(cursor)query=query.startAfter(Number(cursor.detectedAt)||0,cursor.id);
  const snapshot=await query.limit(CANDIDATE_PAGE_SIZE).get();
  const eligible=[];
  for(const doc of snapshot.docs){
    const record={id:doc.id,...doc.data()};
    if(record.kind!==kind)continue;
    if(eligibleRecords([record],Number(scan.cutoff),Number(scan.floor)).length)eligible.push(doc.id);
  }
  addScanIds(scan,eligible);
  if(snapshot.size<CANDIDATE_PAGE_SIZE){
    if(delta){scan.deltaDone[kind]=true;scan.deltaCursors[kind]=null;}
    else{scan.candidateDone[kind]=true;scan.candidateCursors[kind]=null;}
  }else{
    const next=scanCursorOf(snapshot.docs.at(-1));
    if(delta)scan.deltaCursors[kind]=next;
    else scan.candidateCursors[kind]=next;
  }
  return snapshot.size;
}

async function scanPublishedDayPage(scan,day,now){
  const endpoint=new URL('/admin',process.env.CAX_WORKER_URL);
  const secret=process.env.CAX_ADMIN_SECRET;
  if(endpoint.protocol!=='https:'||!secret)throw Error('Current Affairs service is unavailable');
  endpoint.searchParams.set('view','published-day');
  endpoint.searchParams.set('day',day);
  const cursor=scan.dayCursors[day];
  if(cursor){
    endpoint.searchParams.set('afterPublished',cursor.published);
    endpoint.searchParams.set('afterId',cursor.id);
  }
  const response=await fetch(endpoint,{headers:{Authorization:'Bearer '+secret},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Published Current Affairs feed HTTP '+response.status);
  const page=await response.json();
  if(!Array.isArray(page.articles))throw Error('Invalid published Current Affairs day feed');
  const next=page.next&&typeof page.next==='object'&&typeof page.next.published==='string'&&typeof page.next.id==='string'
    ?{published:page.next.published,id:String(page.next.id)}:null;
  if(next&&cursor&&next.published===cursor.published&&next.id===cursor.id)
    throw Error('Current Affairs feed cursor did not advance');
  const records=[];
  for(const row of page.articles){
    if(!/^\d{1,20}$/.test(String(row?.id||''))||!row.slug||!row.title)continue;
    const raw=String(row.published||'').replace(' ','T');
    const published=/(?:z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw:raw+'Z';
    records.push({kind:'currentaffairs',identity:String(row.id),slug:row.slug,title:row.title,
      published,url:'https://onlibry.in/current-affairs/article/'+encodeURIComponent(row.slug),status:'detected',detectedAt:now});
  }
  const savedIds=[];
  for(let offset=0;offset<records.length;offset+=50){
    const group=records.slice(offset,offset+50);
    const refs=group.map(row=>detect().doc(hash('currentaffairs:'+row.identity)));
    const ids=await firestore.runTransaction(async tx=>{
      const current=(await tx.get(settingsRef())).data()||{};
      if(current.mode!=='combined')throw Error('Current Affairs mode or scan request changed');
      if(scan.manualId?current.manualScan?.id!==scan.manualId:(Number(current.combinedAt)||0)!==Number(scan.activation||0))
        throw Error('Current Affairs mode or scan request changed');
      const snapshots=await tx.getAll(...refs,...refs.map(ref=>deletedPostRef(ref.id)));
      const eligible=[];
      group.forEach((row,index)=>{
        if(snapshots[index+refs.length].exists)return;
        if(!snapshots[index].exists)tx.create(refs[index],{...row,combinedPool:true});
        eligible.push(refs[index].id);
      });
      return eligible;
    });
    savedIds.push(...ids);
  }
  addScanIds(scan,savedIds);
  if(next)scan.dayCursors[day]=next;
  else{scan.dayDone[day]=true;scan.dayCursors[day]=null;}
  return {rows:records.length,next:Boolean(next)};
}

function firstImage(article){
  let list=article?.images;
  if(typeof list==='string'){try{list=JSON.parse(list);}catch{list=[];}}
  return (Array.isArray(list)?list:[]).map(templateImageUrl).find(Boolean)||templateImageUrl(article?.image)||'';
}
function blogImage(post){
  return [post?.coverImage,post?.featuredImage,post?.cover_image,post?.meta?.ogImage,post?.og_image]
    .map(templateImageUrl).find(Boolean)||'';
}
const plainHtml=value=>String(value??'').replace(/<(script|style)[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&[a-z]+;/gi,' ').replace(/\s+/g,' ').trim();

async function currentAffairsFeed(ids){
  if(!process.env.CAX_WORKER_URL)throw Error('Current affairs feed is not configured');
  const base=new URL(process.env.CAX_WORKER_URL);
  if(base.protocol!=='https:')throw Error('Invalid current affairs feed');
  const endpoint=new URL('/public',base);endpoint.searchParams.set('ids',ids.join(','));
  const response=await fetch(endpoint,{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Current affairs unavailable');
  const rows=await response.json();
  if(!Array.isArray(rows))throw Error('Invalid current affairs feed');
  return new Map(rows.map(article=>[String(article.id),article]));
}

async function blogPost(slug){
  if(!process.env.VITE_BLOG_API_URL)throw Error('Blog API is not configured');
  const base=new URL(process.env.VITE_BLOG_API_URL||'');
  if(base.protocol!=='https:')throw Error('Blog API must use HTTPS');
  const response=await fetch(new URL('/api/post/'+encodeURIComponent(slug),base),{signal:AbortSignal.timeout(20000)});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result?.success||!result.post)throw Error('Blog article unavailable');
  return result.post;
}

/** Pull the fields the carousel needs from the existing article sources. */
async function articleContent(records){
  const ids=records.filter(record=>record.kind==='currentaffairs').map(record=>String(record.identity)).filter(id=>/^\d{1,20}$/.test(id));
  const feed=ids.length?await currentAffairsFeed(ids):new Map();
  const articles=[],stale=[];
  for(const record of records){
    if(record.kind==='currentaffairs'){
      const article=feed.get(String(record.identity))||[...feed.values()].find(row=>row.slug===record.slug);
      if(!article){stale.push(record.id);continue;}
      articles.push({
        id:record.id,kind:'currentaffairs',identity:String(article.id),slug:article.slug,
        title:clean(article.title)||clean(record.title),description:clean(article.description),
        body:String(article.body||''),image:firstImage(article),published:article.published||record.published
      });
      continue;
    }
    const post=await blogPost(record.slug);
    articles.push({
      id:record.id,kind:record.kind,identity:String(post.id||record.identity),slug:post.slug||record.slug,
      title:clean(post.title)||clean(record.title),
      description:clean(post.description||post.excerpt||post.meta_description),
      body:plainHtml(post.content),image:blogImage(post),published:post.published_at||record.published
    });
  }
  return {articles,stale};
}

function coverSlide(pack,{hasImage}){
  const slide=visibleSlide(slideForEntry(pack,{role:'cover'}),sectionVisibility(pack));
  if(hasImage)return slide;
  return {...slide,layers:slide.layers.filter(layer=>layer.type!=='image').map(layer=>
    layer.type==='text'&&/\{\{\s*title\s*\}\}/.test(layer.value||'')?{...layer,align:'center',x:80,w:920}:layer)};
}
const coverUsesDescription=slide=>slide.layers.some(layer=>!/\{\{\s*title\s*\}\}/.test(layer.value||'')&&
  /\{\{\s*(description|date)\s*\}\}/.test(layer.value||''));
const clipTitle=(value,limit=180)=>{
  const title=clean(value);
  return title.length>limit?title.slice(0,limit-1).trimEnd()+'\u2026':title;
};
// Long summaries are tried first; shorter ones keep a small text box usable.
function articleVariants(article,base){
  return [640,480,360,260,180,120].map(limit=>{
    const title=clipTitle(article.title,limit<360?120:180);
    const summary=articleSummary(article,limit)||title;
    return {...base,title,heading:title,content:summary,description:summary,date:article.published,source:'PIB',
      article_image:article.image,article_featured_image:article.image,article_thumbnail:article.image,
      article_original_image:article.image,pib_image:article.image};
  });
}

async function renderPart({pack,articles,batch,part,total}){
  const visibility=sectionVisibility(pack);
  const dateText=dateLabel(batch);
  const cache=new Map();
  const load=async url=>{
    if(url==='onlibry-logo')return templateLogo;
    if(cache.has(url))return cache.get(url);
    const image=await loadTemplateImage(url,templateLogo);
    cache.set(url,image);
    return image;
  };
  // Drop an unreachable article image instead of failing the whole part.
  for(const article of articles){
    if(!article.image)continue;
    try{await load(article.image);}catch{article.image='';}
  }
  const image=articles.map(article=>article.image).find(Boolean)||'';
  const base={
    category:'Current Affairs',website:'onlibry.in',logo:'onlibry-logo',source:'PIB',qr_code:'',
    date:batch,article_image:image,article_featured_image:image,article_thumbnail:image,
    article_original_image:image,pib_image:image
  };
  const plan=[];
  const cover=coverSlide(pack,{hasImage:!!image});
  const line=coverLine({dateLabel:dateText,part,total});
  plan.push({slide:cover,data:{
    ...base,date:dateText,
    title:coverUsesDescription(cover)?'DAILY CURRENT AFFAIRS':['DAILY CURRENT AFFAIRS',...line.split('\n')].join('\n'),
    heading:'DAILY CURRENT AFFAIRS',description:line,content:line
  }});
  const body=visibleSlide(slideForEntry(pack,{role:'section:current-affairs'}),visibility);
  for(const article of articles)plan.push({slide:body,variants:articleVariants(article,base)});
  const closing=visibleSlide(slideForEntry(pack,{role:'closing'}),visibility);
  plan.push({slide:closing,data:{
    ...base,title:'Follow Onlibry',heading:'Read the Full Article',
    content:'Read the complete article and attempt the MCQs on Onlibry.',
    description:'Follow @onlibry.in for daily exam-ready current affairs.'
  }});
  const urls=[];
  for(const [index,item] of plan.entries()){
    const number=index+1,totalSlides=plan.length;
    let canvas=null,overflow=null;
    // Templates differ in text-box size, so fall back to a shorter summary
    // instead of failing the whole part when a slide cannot fit.
    for(const data of item.variants||[item.data]){
      try{canvas=await renderNumberedSlide({slide:item.slide,data},number,totalSlides,load);overflow=null;break;}
      catch(error){if(!/Text overflow/i.test(String(error?.message)))throw error;overflow=error;}
    }
    if(!canvas)throw overflow||Error('Slide could not be rendered');
    urls.push(await uploadSlide(canvas));
  }
  return {urls,total:plan.length,dateText,caption:combinedCaption({dateLabel:dateText,part,total,titles:articles.map(article=>article.title)})};
}

export async function queueCurrentAffairsScan(now=Date.now()){
  return firestore.runTransaction(async tx=>{
    const ref=settingsRef();
    const current=(await tx.get(ref)).data()||{};
    if(current.mode!=='combined')return null;
    if(!current.uid)throw Error('Save the Current Affairs publishing settings first');
    const day=istDate(now);
    if(current.manualScan?.day===day&&current.manualScan.status==='queued')return {queued:true,day,existing:true};
    const platforms=jobPlatforms(await platformSettings(tx),{manual:true});
    if(Object.values(platforms).every(platform=>platform.status==='skipped'))throw Error('Enable a publishing platform first');
    tx.set(ref,{manualScan:{id:randomUUID(),day,requestedAt:now,status:'queued'}},{merge:true});
    return {queued:true,day};
  });
}

async function createPlan({batch,cutoff,settings,now,manual}){
  const activation=Number(settings.combinedAt)||0;
  const floor=manual?dayStart(batch):activation;
  const manualId=manual?.id||null;
  const mayRecord = current => {
    if(current.get('mode')!=='combined')return false;
    const plan = current.get('plan');
    return (Number(current.get('combinedAt')) || 0) === activation &&
      !(plan && plan.nextPart < plan.parts) &&
      (manual?current.get('manualScan')?.id===manual.id:current.get('lastBatchDate')!==batch);
  };
  const resumed=matchesBatchScan(settings.batchScan,{batch,cutoff,floor,manualId,activation});
  const scan=resumed?settings.batchScan:newBatchScan({batch,cutoff,floor,manual,activation,now});
  let budget=SCAN_OP_BUDGET;
  while(scan.phase!=='ready'&&budget>0){
    if(scan.phase==='candidates'){
      const kind=CANDIDATE_KINDS.find(item=>!scan.candidateDone[item]);
      if(!kind){scan.phase='delta';continue;}
      await scanCandidatePage(scan,kind,{delta:false});
      budget--;
    }else if(scan.phase==='delta'){
      const kind=CANDIDATE_KINDS.find(item=>!scan.deltaDone[item]);
      if(!kind){scan.phase='days';continue;}
      await scanCandidatePage(scan,kind,{delta:true});
      budget--;
    }else if(scan.phase==='days'){
      const day=scan.days.find(item=>!scan.dayDone[item]);
      if(!day){scan.phase='ready';break;}
      await scanPublishedDayPage(scan,day,now);
      budget--;
    }else{
      throw Error('Invalid Current Affairs batch scan state');
    }
  }
  if(scan.phase!=='ready'){
    const saved=await saveBatchScan(scan,{manualId,activation});
    if(!saved)return {skipped:true,batch};
    return {pending:true,batch,phase:scan.phase,scanned:scan.ids.length};
  }
  if(!resumed||settings.batchScan?.phase!=='ready'){
    const saved=await saveBatchScan(scan,{manualId,activation});
    if(!saved)return {skipped:true,batch};
  }
  const refs=scan.ids.map(id=>detect().doc(id));
  const snapshots=[];
  for(let offset=0;offset<refs.length;offset+=100){
    snapshots.push(...await firestore.getAll(...refs.slice(offset,offset+100)));
  }
  const candidates=snapshots.filter(snapshot=>snapshot.exists).map(snapshot=>({id:snapshot.id,...snapshot.data()}));
  const records=eligibleRecords(candidates,cutoff,floor);
  if(!records.length){
    const recorded=await firestore.runTransaction(async tx=>{
      const current=await tx.get(settingsRef());
      if(!mayRecord(current))return false;
      if(manual)tx.set(settingsRef(),{manualScan:{...manual,status:'complete',articles:0},batchScan:null},{merge:true});
      else tx.set(settingsRef(),{lastBatchDate:batch,lastBatchAt:now,
        lastBatch:{date:batch,articles:0,parts:0,empty:true,at:now},batchScan:null},{merge:true});
      return true;
    });
    return recorded?{empty:true,batch}:{skipped:true,batch};
  }
  const pack=await selectTemplate('currentaffairs',records[0].id);
  if(!pack)throw Error('No carousel template is available');
  const capacity=combinedCapacity(pack);
  const parts=partCount(records.length,capacity);
  const [jobsResult,removedResult]=await Promise.all([
    collectAllBounded(queue().where('combined.batch','==',batch)),
    collectAllBounded(detect().where('combinedDeletedBatch','==',batch))
  ]);
  if(!jobsResult.complete||!removedResult.complete)
    throw Error('Too many combined Current Affairs records for this batch; resolve before planning');
  const basePart=Math.max(0,...jobsResult.docs.map(job=>Number(job.get('combined.part'))||0),
    ...removedResult.docs.map(marker=>Number(marker.get('combinedDeletedPart'))||0));
  const plan={
    batch,createdAt:now,cutoff,floor,capacity,parts,basePart,manual:Boolean(manual),nextPart:0,templateId:pack.id,
    articles:records.map(record=>({
      id:record.id,kind:record.kind,identity:String(record.identity||''),slug:record.slug||'',
      title:clean(record.title),at:publishedAt(record)
    }))
  };
  // The saved mode is authoritative: a tick that started in Combined mode must
  // not write a plan after the admin switched to Individual Post.
  const created=await firestore.runTransaction(async tx=>{
    const current=await tx.get(settingsRef());
    if(!mayRecord(current))return false;
    tx.set(settingsRef(),{plan,...(!manual?{lastBatchDate:batch}:{}),lastBatchAt:now,
      ...(manual?{manualScan:{...manual,status:'complete',articles:records.length}}:{}),
      lastBatch:{date:batch,articles:records.length,parts,empty:false,at:now},batchScan:null},{merge:true});
    return true;
  });
  if(!created)return {skipped:true,batch};
  return {plan,template:pack};
}

async function buildPart({plan,pack,index,now,uid}){
  const basePart=plan.basePart||0;
  const part=basePart+index+1,total=basePart+plan.parts;
  const slice=plan.articles.slice(index*plan.capacity,(index+1)*plan.capacity);
  if(!slice.length)return {empty:true};
  const sourceKey=combinedSourceKey(plan.batch,part);
  const jobRef=queue().doc(hash(`${ig()}:${sourceKey}`));
  const [queued,deleted]=await firestore.getAll(jobRef,detect().doc('combined-deleted-'+jobRef.id));
  if(deleted.exists)return {duplicate:true,part,total,sourceKey};
  const previous=queued.data();
  // A cancelled part never reached Instagram, so this batch may reuse its
  // deterministic history slot. Anything else is already handled.
  if(previous&&previous.status!=='cancelled')return {duplicate:true,part,total,sourceKey,jobId:jobRef.id};
  const platforms=jobPlatforms(await platformSettings(),{manual:plan.manual,detectedAt:now});
  if(Object.values(platforms).every(platform=>platform.status==='skipped'))throw Error('Enable a publishing platform for Combined Current Affairs');
  const refs=slice.map(article=>detect().doc(article.id));
  const snapshots=await firestore.getAll(...refs);
  const records=snapshots.filter(snapshot=>snapshot.exists&&eligibleRecords([{id:snapshot.id,...snapshot.data()}],plan.cutoff,plan.floor).length)
    .map(snapshot=>({id:snapshot.id,...snapshot.data()}));
  const validIds=new Set(records.map(record=>record.id));
  const stale=slice.filter(article=>!validIds.has(article.id)).map(article=>article.id);
  if(!records.length)return {stale};
  const content=await articleContent(records);
  if(content.stale.length)return {stale:[...stale,...content.stale]};
  const articles=content.articles;
  const rendered=await renderPart({pack,articles,batch:plan.batch,part,total});
  const scheduledAt=Math.max(now+60000,plan.cutoff);
  const claimRefs=records.map(record=>detect().doc(record.id));
  const claimed=await firestore.runTransaction(async tx=>{
    const active=(await tx.get(settingsRef())).data();
    if(active?.mode!=='combined'||active.plan?.createdAt!==plan.createdAt||active.plan?.batch!==plan.batch)return {stale:true,conflict:true};
    const fresh=await tx.getAll(...claimRefs);
    if(fresh.some(snapshot=>!snapshot.exists||eligibleRecords([{id:snapshot.id,...snapshot.data()}],plan.cutoff,plan.floor).length!==1)||
      fresh.length!==claimRefs.length)return {stale:true,conflict:true};
    const [current,removed]=await tx.getAll(jobRef,detect().doc('combined-deleted-'+jobRef.id));
    if(removed.exists)return {duplicate:true};
    if(current.exists&&current.data().status!=='cancelled')return {duplicate:true};
    await assertSlidesAvailable(rendered.urls,tx);
    const job={
      urls:rendered.urls,caption:rendered.caption,sourceKey,status:'scheduled',nextAt:scheduledAt,scheduledAt,
      templateMeta:{templateId:pack.id||'',templateName:pack.name||'',templateRevision:pack.revision||'',
        slideRoles:['cover','section:current-affairs','closing'],pages:rendered.urls.length},
      combined:{batch:plan.batch,date:plan.batch,part,total,articleIds:records.map(record=>record.id),retries:0},
      uid,createdAt:now,updatedAt:now,attempts:0,children:[],containerId:'',phase:'create',error:'',
      platforms,automaticPublishing:true,automaticTransfer:false
    };
    if(current.exists)tx.set(jobRef,job);else tx.create(jobRef,job);
    for(const ref of claimRefs){
      tx.update(ref,{combined:{batch:plan.batch,part,total,sourceKey,queuedAt:now}});
    }
    return {created:true,part,total,slides:rendered.urls.length,sourceKey,jobId:jobRef.id};
  });
  return {...claimed,stale};
}

function keepProtected(plan,stale){
  const protectedCount=plan.nextPart*plan.capacity;
  const removed=new Set(stale);
  return plan.articles.filter((article,index)=>index<protectedCount||!removed.has(article.id));
}

async function markPublished(jobRef,now){
  return firestore.runTransaction(async tx=>{
    const job=await tx.get(jobRef);
    const data=job.data();
    if(!data||data.status!=='published'||!data.combined)return false;
    const refs=(data.combined.articleIds||[]).map(id=>detect().doc(id));
    if(!refs.length)return false;
    const snapshots=await tx.getAll(...refs);
    const publishedAtValue=data.updatedAt||now;
    let changed=false;
    for(const snapshot of snapshots){
      if(!snapshot.exists)continue;
      const record=snapshot.data();
      const same=record.combined?.status==='published'&&record.combined?.mediaId===(data.mediaId||'')&&
        record.combined?.permalink===(data.permalink||'')&&record.renderDisposition==='published';
      if(same)continue;
      changed=true;
      tx.update(snapshot.ref,{
        renderDisposition:'published',publishedAt:publishedAtValue,
        publishedMediaId:data.mediaId||'',publishedPermalink:data.permalink||'',
        combined:{...(record.combined||{}),status:'published',mediaId:data.mediaId||'',
          permalink:data.permalink||'',publishedAt:publishedAtValue}
      });
    }
    const jobSame=data.combined.status==='published'&&data.combined.mediaId===(data.mediaId||'')&&
      data.combined.permalink===(data.permalink||'');
    if(!jobSame){
      changed=true;
      tx.update(jobRef,{combined:{...data.combined,status:'published',mediaId:data.mediaId||'',permalink:data.permalink||''}});
    }
    return changed;
  });
}

async function releasePart(jobRef,{retry=false,now=Date.now()}={}){
  return firestore.runTransaction(async tx=>{
    const job=await tx.get(jobRef);
    const data=job.data();
    if(!data?.combined)return 'none';
    const refs=(data.combined.articleIds||[]).map(id=>detect().doc(id));
    const snapshots=refs.length?await tx.getAll(...refs):[];
    const released=data.combined.released===true;
    for(const snapshot of snapshots){
      if(!snapshot.exists)continue;
      const record=snapshot.data();
      if(record.combined?.batch===data.combined.batch&&record.combined?.part===data.combined.part&&record.combined?.status!=='published')
        tx.update(snapshot.ref,{combined:FieldValue.delete()});
    }
    tx.update(jobRef,{combined:{...data.combined,released:true,retry}});
    return released?'none':'released';
  });
}

async function retryOrRelease(jobRef,now){
  return firestore.runTransaction(async tx=>{
    const job=await tx.get(jobRef);
    const data=job.data();
    if(!data||data.status!=='failed'||!data.combined||data.combined.released===true)return 'none';
    const action=retryAction(data);
    if(action==='none')return 'none';
    if(action==='release'){
      const refs=(data.combined.articleIds||[]).map(id=>detect().doc(id));
      const snapshots=refs.length?await tx.getAll(...refs):[];
      for(const snapshot of snapshots){
        if(!snapshot.exists)continue;
        const record=snapshot.data();
        if(record.combined?.batch===data.combined.batch&&record.combined?.part===data.combined.part&&record.combined?.status!=='published')
          tx.update(snapshot.ref,{combined:FieldValue.delete()});
      }
      tx.update(jobRef,{combined:{...data.combined,released:true,retry:false}});
      return 'released';
    }
    tx.update(jobRef,{
      status:'scheduled',nextAt:now+60000,scheduledAt:Math.max(now+60000,data.scheduledAt||0),
      attempts:0,phase:'create',children:[],containerId:'',startedAt:0,error:'',
      'platforms.instagram':{status:'pending'},
      'platforms.facebook':{...(data.platforms?.facebook||{status:'skipped',media:[]}),status:
        ['published','skipped'].includes(data.platforms?.facebook?.status)?data.platforms.facebook.status:'pending',attempts:0,retryAt:0,error:''},
      'combined.retries':(data.combined.retries||0)+1
    });
    return 'retry';
  });
}

/** Mark finished parts, retry failed parts and release cancelled ones. */
async function cleanupPart(jobRef,now){
  if(!production()||process.env.INSTAGRAM_CLEANUP_ENABLED!=='true')return 0;
  const job=(await jobRef.get()).data();
  if(!job?.combined||job.status!=='published'||job.combined.cleanupAt||
    !Array.isArray(job.urls)||!job.urls.length)return 0;
  // Bounded batch check: if a large batch exceeds the page window, defer the
  // cleanup to the next reconcile tick instead of guessing or deleting early.
  const batch=await collectAllBounded(queue().where('combined.batch','==',job.combined.batch),{pageSize:100,maxPages:5});
  if(!batch.complete)return 0;
  if(batch.docs.some(doc=>!['published','cancelled','failed','blocked'].includes(doc.data().status)))return 0;
  const cloud=process.env.VITE_CLOUDINARY_CLOUD_NAME||'djnwoi3hk';
  const assets=job.urls.map(url=>slideAsset(url,cloud));
  if(assets.some(asset=>!asset))return 0;
  for(const url of job.urls){
    const holders=await queue().where('urls','array-contains',url).limit(2).get();
    if(holders.docs.some(doc=>doc.id!==jobRef.id))return 0;
  }
  await deleteSlides(job.urls,'check');
  await deleteSlides(job.urls);
  await jobRef.update({urls:[],slideCount:job.urls.length,mediaCleanupAt:now,'combined.cleanupAt':now});
  return job.urls.length;
}

async function reconcileJobSnapshot(snapshot,{settings,now,summary}){
  if(!snapshot.exists)return false;
  const job=snapshot.data();
  if(!job?.combined)return false;
  if(job.status==='published'){
    if(job.combined.status!=='published'||job.combined.mediaId!==(job.mediaId||'')||job.combined.permalink!==(job.permalink||'')){
      if(await markPublished(snapshot.ref,now).catch(()=>false))summary.published++;
      return true;
    }
    if(production()&&process.env.INSTAGRAM_CLEANUP_ENABLED==='true'&&!job.combined.cleanupAt&&job.urls?.length){
      if(await cleanupPart(snapshot.ref,now).catch(()=>0))summary.cleaned++;
      return true;
    }
    return false;
  }
  if(settings.mode!=='combined'){
    // Individual Post mode is saved: a part that never reached a platform must
    // be cancelled (and its articles released), never deferred or retried.
    // Published or in-flight parts keep their history.
    if(job.combined.released!==true&&!publicationEvidence(job)){
      if(await stopBlockedIndividual(snapshot.ref,job,now).catch(()=>null))summary.cancelled++;
      return true;
    }
    return false;
  }
  if(job.status==='cancelled'){
    if(job.combined.released!==true){
      if(await releasePart(snapshot.ref,{now}).catch(()=>null)==='released')summary.released++;
      return true;
    }
    return false;
  }
  if(job.status==='failed'){
    if(retryAction(job)==='none')return false;
    const result=await retryOrRelease(snapshot.ref,now).catch(()=>null);
    if(result==='retry')summary.retried++;
    if(result==='released')summary.released++;
    return true;
  }
  return false;
}

export async function reconcileCombined(now=Date.now(),maxChanges=Infinity){
  const summary={published:0,retried:0,released:0,cleaned:0,cancelled:0};
  const settings=await currentAffairsSettings();
  const previous=settings.combinedReconcile&&typeof settings.combinedReconcile==='object'?settings.combinedReconcile:{};
  let scanCursor=previous.cursor?.batch&&previous.cursor?.id
    ?{batch:String(previous.cursor.batch),id:String(previous.cursor.id)}:null;
  const limit=Math.max(0,Math.min(Number.isFinite(maxChanges)?Math.max(0,Math.floor(maxChanges)):RECONCILE_MAX_CHANGES,RECONCILE_MAX_CHANGES));
  let attempted=0;
  const seen=new Set();
  const process=async(document)=>{
    if(seen.has(document.ref.path))return;
    seen.add(document.ref.path);
    if(attempted>=limit)return;
    if(await reconcileJobSnapshot(document,{settings,now,summary}))attempted++;
  };
  // Always check the newest jobs and the active batch before continuing a
  // bounded history scan, so a new pending part is never starved by old work.
  const latest=await queue().orderBy('createdAt','desc').limit(20).get().catch(()=>({docs:[]}));
  for(const doc of latest.docs){
    if(attempted>=limit)break;
    await process(doc);
  }
  if(attempted<limit){
    const ids=Array.isArray(settings.jobs)?settings.jobs.slice(0,20):[];
    const refs=ids.filter(id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)).map(id=>queue().doc(id));
    if(refs.length){
      const snapshots=await firestore.getAll(...refs).catch(()=>[]);
      for(const snapshot of snapshots){
        if(attempted>=limit)break;
        await process(snapshot);
      }
    }
  }
  let complete=false;
  let pages=0;
  while(attempted<limit&&pages<RECONCILE_MAX_PAGES){
    pages++;
    let query=queue().where('combined.batch','>=',istDate(now-2*86400000))
      .orderBy('combined.batch').orderBy(FieldPath.documentId()).limit(RECONCILE_PAGE_SIZE);
    if(scanCursor)query=query.startAfter(scanCursor.batch,scanCursor.id);
    const page=await query.get().catch(()=>null);
    if(!page)break;
    if(!page.docs.length){complete=true;break;}
    for(const doc of page.docs){
      if(attempted>=limit)break;
      if(doc.data()?.combined)await process(doc);
      const batch=doc.get('combined.batch');
      scanCursor={batch:typeof batch==='string'?batch:String(batch||''),id:doc.id};
    }
    if(attempted>=limit)break;
    if(page.size<RECONCILE_PAGE_SIZE){complete=true;break;}
  }
  // Continue a bounded mode-switch sweep on scheduled ticks instead of
  // scanning the whole queue in one admin request.
  if(settings.mode==='individual'&&settings.modeSwitchReconcile&&
    settings.modeSwitchReconcile.to==='individual'&&settings.modeSwitchReconcile.complete!==true){
    const continuation=await runModeSwitchScan({to:'individual',now,settings,maxPages:1}).catch(()=>null);
    if(continuation)summary.cancelled+=continuation.cancelled||0;
  }
  const nextState=complete?{cursor:null,completedAt:now,updatedAt:now}:{cursor:scanCursor,updatedAt:now};
  await settingsRef().set({combinedReconcile:nextState},{merge:true}).catch(()=>{});
  return summary;
}

async function acquireLease(now){
  const lease=randomUUID();
  const claimed=await firestore.runTransaction(async tx=>{
    const ref=settingsRef();
    const settings=(await tx.get(ref)).data()||{};
    if(!validMode(settings.mode)||settings.mode!=='combined')return null;
    if((settings.tickLeaseUntil||0)>now)return null;
    tx.set(ref,{tickLease:lease,tickLeaseUntil:now+600000},{merge:true});
    return settings;
  });
  return claimed?{lease,settings:claimed}:null;
}
async function releaseLease(lease){
  await firestore.runTransaction(async tx=>{
    const ref=settingsRef();
    const settings=(await tx.get(ref)).data()||{};
    if(settings.tickLease===lease)tx.set(ref,{tickLease:'',tickLeaseUntil:0},{merge:true});
  }).catch(()=>{});
}

/**
 * Scheduled entry point. Runs from the existing AutoComposeX tick, so the
 * existing Worker cron, queue and scheduler stay the only moving parts.
 */
export async function currentAffairsTick({now=Date.now()}={}){
  const lease=await acquireLease(now);
  if(!lease)return {skipped:true,mode:(await currentAffairsSettings()).mode};
  const result={mode:'combined'};
  try{
    const settings=await currentAffairsSettings();
    const uid=settings.uid;
    if(!uid)throw Error('Save the Current Affairs settings first');
    let plan=settings.plan&&Array.isArray(settings.plan.articles)&&settings.plan.nextPart<settings.plan.parts
      ?settings.plan:null;
    if(!plan){
      const manual=settings.manualScan?.status==='queued'?settings.manualScan:null;
      const due=manual?.day||dueBatchDate({now,time:settings.publishTime,lastBatchDate:settings.lastBatchDate});
      if(!due)return {...result,waiting:true};
      const cutoff=manual?Math.min(now,dayStart(shiftDate(due,1))-1):cutoffAt(due,settings.publishTime);
      let created;
      try{
        created=await createPlan({batch:due,cutoff,settings,now,manual});
      }catch(error){
        if(manual)await firestore.runTransaction(async tx=>{
          const ref=settingsRef(),current=(await tx.get(ref)).data()||{};
          if(current.manualScan?.id===manual.id)tx.set(ref,{manualScan:{...manual,status:'failed',error:clean(error.message).slice(0,200)}},{merge:true});
        });
        throw error;
      }
      if(created.pending)return {...result,scanning:true,batch:created.batch,phase:created.phase,scanned:created.scanned};
      if(created.empty)return {...result,empty:created.batch};
      if(created.skipped)return {...result,skipped:'mode-changed'};
      plan=created.plan;
      return {...result,batch:plan.batch,planned:plan.parts,articles:plan.articles.length};
    }
    if ((plan.renderRetryAt || 0) > Date.now()) return { ...result, deferred: true, retryAt: plan.renderRetryAt };
    let pack=await selectTemplate('currentaffairs',plan.articles[0]?.id);
    if(!pack)throw Error('No carousel template is available');
    let built=0;
    if(plan&&plan.nextPart<plan.parts){
      const index=plan.nextPart;
      let part;
      try {
        part=await buildPart({plan,pack,index,now,uid});
      } catch (error) {
        const attempts = (plan.renderAttempts || 0) + 1;
        const retryAt = retryRenderAt(error, attempts);
        if (!retryAt) throw error;
        await settingsRef().set({ plan: { ...plan, renderAttempts: attempts, renderRetryAt: retryAt } }, { merge: true });
        return { ...result, built, deferred: true, retryAt };
      }
      plan={...plan,renderAttempts:0,renderRetryAt:0};
      if(part.duplicate){plan={...plan,nextPart:index+1};}
      else if(part.created){
        plan={...plan,nextPart:index+1};
        built++;
        result.created=[...(result.created||[]),part.part];
        await settingsRef().set({jobs:[part.jobId,...(settings.jobs||[])].filter(Boolean).slice(0,20)},{merge:true});
      }else if(part.stale?.length){
        const articles=keepProtected(plan,part.stale);
        const parts=Math.max(plan.nextPart,partCount(articles.length,plan.capacity));
        plan={...plan,articles,parts};
        if(!articles.slice(index*plan.capacity,(index+1)*plan.capacity).length)plan={...plan,nextPart:index+1};
      }else if(part.empty||part.skipped){
        plan={...plan,nextPart:index+1};
      }else return {...result,built,pending:{batch:plan.batch,nextPart:index+1,parts:plan.parts}};
      await settingsRef().set({plan,...(!plan.manual?{lastBatchDate:plan.batch}:{})},{merge:true});
    }
    if(plan&&plan.nextPart>=plan.parts){
      await settingsRef().set({plan:{...plan,nextPart:plan.parts},...(!plan.manual?{lastBatchDate:plan.batch}:{}),lastBatchAt:now,
        lastBatch:{date:plan.batch,articles:plan.articles.length,parts:plan.parts,empty:false,at:now}},{merge:true});
      result.batch=plan.batch;
      result.parts=plan.parts;
    }else if(plan){
      result.pending={batch:plan.batch,nextPart:plan.nextPart+1,parts:plan.parts};
    }
    result.built=built;
    return result;
  }finally{
    await releaseLease(lease.lease);
  }
}

export async function cancelPart(ref,now=Date.now()){
  return firestore.runTransaction(async tx=>{
    const job=await tx.get(ref);
    const data=job.data();
    if(!data?.combined||publicationEvidence(data)||!['scheduled','draft','failed','blocked'].includes(data.status))return 'none';
    const snapshots=(data.combined.articleIds||[]).length
      ?await tx.getAll(...data.combined.articleIds.map(id=>detect().doc(id))):[];
    tx.update(ref,{status:'cancelled',nextAt:END,updatedAt:now,combined:{...data.combined,released:true}});
    for(const snapshot of snapshots){
      if(!snapshot.exists)continue;
      const record=snapshot.data();
      if(record.combined?.batch===data.combined.batch&&record.combined?.part===data.combined.part&&record.combined?.status!=='published')
        tx.update(snapshot.ref,{combined:FieldValue.delete()});
    }
    return 'cancelled';
  });
}

async function cancelIndividual(ref,now){
  return firestore.runTransaction(async tx=>{
    const job=await tx.get(ref);
    const data=job.data();
    if(!data||data.combined||!['scheduled','draft'].includes(data.status)||!data.approvalLink?.id)return 'none';
    const recordRef=detect().doc(data.approvalLink.id);
    const record=await tx.get(recordRef);
    if(!record.exists||!isCurrentAffairs(record.data()))return 'none';
    tx.update(ref,{status:'cancelled',nextAt:END,updatedAt:now});
    tx.update(recordRef,{approvals:{},transfers:{},approvalRevision:(record.data().approvalRevision||0)+1});
    return 'cancelled';
  });
}

/**
 * Bounded, resumable queue sweep for a mode switch. Progress is stored in the
 * existing settings document so large queues finish over scheduled reconcile
 * ticks rather than being truncated to the newest 300 jobs.
 */
async function runModeSwitchScan({to,now,settings,maxPages=MODE_SWITCH_MAX_PAGES}){
  const current=settings||await currentAffairsSettings();
  const previous=current.modeSwitchReconcile&&current.modeSwitchReconcile.to===to
    ?current.modeSwitchReconcile:null;
  if(previous?.complete)return {cancelled:0,pending:false,scanned:Number(previous.scanned)||0};
  if(current.mode!==to)return {cancelled:0,pending:false,scanned:0,skipped:true};
  const state={
    to,cursor:previous?.cursor&&previous.cursor.id
      ?{createdAt:Number(previous.cursor.createdAt)||0,id:String(previous.cursor.id)}:null,
    complete:false,startedAt:previous?.startedAt||now,updatedAt:now,
    scanned:Number(previous?.scanned)||0
  };
  let cancelled=0,pages=0;
  while(pages<maxPages&&!state.complete){
    pages++;
    let query=queue().orderBy('createdAt','desc').orderBy(FieldPath.documentId(),'desc').limit(MODE_SWITCH_PAGE_SIZE);
    if(state.cursor)query=query.startAfter(state.cursor.createdAt,state.cursor.id);
    const page=await query.get().catch(()=>null);
    if(!page)break;
    if(!page.docs.length){state.complete=true;state.cursor=null;break;}
    for(const doc of page.docs){
      const data=doc.data()||{};
      if(to==='individual'){
        if(data.combined&&await cancelPart(doc.ref,now).catch(()=>null)==='cancelled')cancelled++;
      }else if(!data.combined&&await cancelIndividual(doc.ref,now).catch(()=>null)==='cancelled')cancelled++;
      const createdAt=doc.get('createdAt');
      state.cursor={
        createdAt:typeof createdAt==='number'?createdAt:
          Number(createdAt&&typeof createdAt.toMillis==='function'?createdAt.toMillis():createdAt)||0,
        id:doc.id
      };
    }
    state.scanned+=page.size;
    if(page.size<MODE_SWITCH_PAGE_SIZE){state.complete=true;state.cursor=null;}
  }
  let saved=false;
  try{
    saved=await firestore.runTransaction(async tx=>{
      const fresh=(await tx.get(settingsRef())).data()||{};
      if(fresh.mode!==to)return false;
      tx.set(settingsRef(),{modeSwitchReconcile:{...state,updatedAt:now}},{merge:true});
      return true;
    });
  }catch{/* the next reconcile tick retries the stored cursor */}
  return {cancelled,scanned:state.scanned,pending:!state.complete||!saved};
}

/** Safe hand-off when the admin changes the Current Affairs mode. */
export async function reconcileModeSwitch({to,now=Date.now()}){
  if(to==='combined'){
    // Stop every legacy individual job that can no longer publish, and release
    // its article so the combined planner can claim it (persisted cursor
    // continues on the individual-reconcile tick).
    const result=await reconcileIndividualCurrentAffairs({now,maxChanges:2}).catch(()=>null);
    if(result)return {cancelled:result.stopped,released:result.released,held:result.held};
  }
  const settings=await currentAffairsSettings();
  if(to==='individual'){
    return runModeSwitchScan({to:'individual',now,settings,maxPages:MODE_SWITCH_MAX_PAGES});
  }
  // Fallback only when individual reconciliation could not start: process a
  // bounded page and resume from the saved cursor on the next reconcile tick.
  return runModeSwitchScan({to:'combined',now,settings,maxPages:1});
}

const PART_TONES={published:'emerald',cancelled:'slate',failed:'red',attention:'red',partial:'amber',publishing:'amber',rendering:'amber',planned:'blue',waiting:'blue'};
function partState(data,now){
  const platforms=data.platforms||{};
  const instagram=platforms.instagram?.status,facebook=platforms.facebook?.status;
  const released=data.combined?.released===true;
  const retries=data.combined?.retries||0;
  if(data.status==='published')return {key:'published',tone:'emerald'};
  if(data.status==='cancelled')return {key:released?'cancelled':'cancelled',tone:'slate'};
  if(data.status==='failed'){
    if(instagram==='uncertain'||facebook==='uncertain')return {key:'attention',tone:'red'};
    if(instagram==='published'&&['failed','blocked'].includes(facebook))return {key:'partial',tone:'amber'};
    return {key:'failed',tone:'red',exhausted:retries>=3,released};
  }
  if(data.status==='publishing'||instagram==='publishing'||facebook==='publishing')return {key:'publishing',tone:'amber'};
  if(data.status==='processing')return {key:'rendering',tone:'amber'};
  if(data.status==='blocked')return {key:'attention',tone:'red'};
  if(data.status==='draft')return {key:'planned',tone:'blue'};
  if(data.status==='scheduled')return {key:(data.scheduledAt||0)>now?'planned':'waiting',tone:'blue'};
  return {key:'unknown',tone:'slate'};
}
const PART_LABELS={published:'Published',cancelled:'Cancelled',failed:'Failed',attention:'Attention needed',partial:'Partially failed',publishing:'Publishing',rendering:'Rendering slides',planned:'Planned',waiting:'Waiting for scheduler',unknown:'Unknown'};
function batchStatus({settings,parts,now}){
  if(settings.mode!=='combined')return {key:'individual',tone:'slate',label:'Individual Post mode',
    detail:'Each detected Current Affairs article uses the existing separate publishing workflow.'};
  const active=parts.filter(part=>!['published','cancelled'].includes(part.state.key));
  if(active.some(part=>part.state.key==='attention'))return {key:'attention',tone:'red',label:'Attention needed',
    detail:'A combined part may have reached Instagram. Inspect it before retrying anything.'};
  if(active.some(part=>part.state.key==='publishing'))return {key:'publishing',tone:'amber',label:'Publishing now',
    detail:'The scheduled batch is publishing to the connected platforms.'};
  if(active.some(part=>part.state.key==='partial'))return {key:'partial',tone:'amber',label:'Partially failed',
    detail:'Instagram published but another platform still needs attention.'};
  if(active.some(part=>part.state.key==='failed'))return {key:'failed',tone:'red',label:'Part failed, retry scheduled',
    detail:'Only parts that definitely did not reach Instagram are retried automatically.'};
  if(active.some(part=>part.state.key==='rendering'))return {key:'rendering',tone:'amber',label:'Rendering the batch',
    detail:'Slides are being rendered and queued for the next publish window.'};
  if(active.length||settings.plan&&settings.plan.nextPart<settings.plan.parts)return {key:'waiting',tone:'blue',label:'Waiting for the publish window',
    detail:'The batch is planned and will publish at the configured IST time.'};
  if(settings.lastBatch?.skipped)return {key:'skipped',tone:'slate',label:'Last batch skipped',
    detail:`The ${settings.lastBatch.date} publishing slot was skipped. The next scheduled slot remains active.`};
  if(settings.lastBatch?.empty)return {key:'no-articles',tone:'slate',label:'No eligible articles',
    detail:`The ${settings.lastBatch.date||'last'} run found no new Current Affairs articles. Nothing was published.`};
  if(settings.lastBatch)return {key:'completed',tone:'emerald',label:'Last batch completed',
    detail:`${settings.lastBatch.articles||0} article${settings.lastBatch.articles===1?'':'s'} in ${settings.lastBatch.parts||0} part${settings.lastBatch.parts===1?'':'s'}.`};
  return {key:'waiting',tone:'blue',label:'Waiting for the first batch',
    detail:'No combined batch has been planned yet. The scheduler runs on the existing Worker cron.'};
}

export async function currentAffairsOverview(){
  const now=Date.now();
  const settings=await currentAffairsSettings();
  const refs=new Map();
  const recent=await queue().where('combined.batch','>=',istDate(now-2*86400000))
    .orderBy('combined.batch').limit(120).get().catch(()=>({docs:[]}));
  for(const doc of recent.docs){
    if(doc.data().combined)refs.set(doc.id,doc.ref);
  }
  for(const doc of (await queue().orderBy('createdAt','desc').limit(40).get()).docs){
    if(doc.data().combined)refs.set(doc.id,doc.ref);
  }
  for(const id of Array.isArray(settings.jobs)?settings.jobs:[]){
    if(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id))refs.set(id,queue().doc(id));
  }
  const jobs=refs.size?(await firestore.getAll(...refs.values()))
    .filter(doc=>doc.exists&&doc.data().combined)
    .sort((a,b)=>(b.data().createdAt||0)-(a.data().createdAt||0)).slice(0,12)
    .map(doc=>{
      const data=doc.data();
      const state=partState(data,now);
      return {
        id:doc.id,status:data.status,part:data.combined.part,total:data.combined.total,batch:data.combined.batch,
        slides:(data.urls||[]).length,articles:(data.combined.articleIds||[]).length,
        scheduledAt:data.scheduledAt||0,mediaId:data.mediaId||'',permalink:data.permalink||'',
        error:data.error||'',retries:data.combined.retries||0,released:data.combined.released===true,
        caption:data.caption||'',state:{...state,label:PART_LABELS[state.key]||data.status}
      };
    }):[];
  const today=istDate(now);
  const cutoff=cutoffAt(today,settings.publishTime);
  let pendingArticles=0;
  try{
    const records=(await detect().where('status','==','detected')
      .orderBy('detectedAt','desc').orderBy(FieldPath.documentId(),'desc').limit(300).get()).docs
      .map(doc=>({id:doc.id,...doc.data()}))
      .filter(record=>record.kind==='currentaffairs');
    pendingArticles=eligibleRecords(records,cutoff,Number(settings.combinedAt)||0).length;
  }catch{/* status must never fail because the count could not be read */}
  const status=batchStatus({settings,parts:jobs,now});
  return {
    settings:{mode:settings.mode,publishTime:settings.publishTime,lastBatchDate:settings.lastBatchDate||null,
      lastBatchAt:settings.lastBatchAt||0,lastBatch:settings.lastBatch||null,
      plan:settings.plan?{batch:settings.plan.batch,nextPart:settings.plan.nextPart,parts:settings.plan.parts,articles:settings.plan.articles?.length||0}:null},
    status,
    manualScan:settings.manualScan||null,
    pendingArticles,
    nextBatchAt:cutoff>now&&(!settings.lastBatchDate||settings.lastBatchDate<today)
      ?cutoff:cutoffAt(shiftDate(today,1),settings.publishTime),
    parts:jobs
  };
}
