import {isProductionDeployment} from './deployment-environment.js';
import {firestore} from './firebase-admin.js';
import {hash,version,stamp,matchesApprovalStamp} from './approval-stamp.js';
import {queue,validate} from './scheduler-core.js';
import {assertSlidesAvailable} from './instagram-media-cleanup.js';
const db=()=>firestore.collection(isProductionDeployment()?'instagramDetect':'instagramDetectPreview');
const editable=r=>r?.status==='detected'&&r.renderStatus==='rendered'&&!['archived','published'].includes(r.renderDisposition)&&Array.isArray(r.renderParts)&&r.renderParts.length>0;
const ready=r=>editable(r)&&r.composeVersion===version(r)&&r.composeDrafts?.length===r.renderParts.length;
const editMatches=(r,item,deleting)=>editable(r)&&r.renderParts[item.part]&&item.revision===(r.approvalRevision||0)&&
  (ready(r)?matchesApprovalStamp(r,item.stamp):deleting&&!item.stamp);
const source=(r,i)=>r.kind==='currentaffairs'?`currentaffairs:${r.identity}:${i+1}`:r.kind==='exam'?`${r.identity}:${i+1}`:i===0?`blog:${r.slug}`:`blog:${r.slug}:part:${i+1}`;
function refs(r,i){const ig=process.env.INSTAGRAM_USER_ID;if(!/^\d{5,30}$/.test(ig||''))throw Error('Instagram ID missing');const k=source(r,i);return [firestore.collection('instagramJobs').doc(hash(`${ig}:notice:${k}`)),queue().doc(hash(`${ig}:${k}`))];}
const historyRefs=(r,i)=>r.kind==='currentaffairs'
  ?[...refs(r,i),...refs({...r,kind:'blog'},i)]:refs(r,i);
function state(r,i,h,q){if(h.exists)return h.data().status==='published'?'published':'blocked';if(q.exists&&q.data().status!=='cancelled')return 'blocked';return matchesApprovalStamp(r,r.approvals?.[i]?.stamp)?r.approvals[i].status:'pending';}
const carouselRefs=r=>r.renderParts.flatMap((_,i)=>historyRefs(r,i));
export function approvalRefs(r){
  if(!ready(r))return [];
  return carouselRefs(r);
}
export async function approvalItems(docs,read=(...refs)=>firestore.getAll(...refs)){
  const items=[];
  for(const d of docs){const r=d.data();if(!ready(r))continue;const parts=await Promise.all(r.renderParts.map(async(urls,i)=>{const [h,j]=await read(...refs(r,i));return {urls,...r.composeDrafts[i],sourceKey:source(r,i),status:state(r,i,h,j),decision:r.approvals?.[i]||null,canUndo:r.carouselUndoPart===i&&!!r.carouselUndoUrls?.length};}));items.push({id:d.id,title:r.title,kind:r.kind,stamp:stamp(r),revision:r.approvalRevision||0,parts});}
  return items;
}
export async function approvalOverview(){const items=[];let cursor;for(;;){let q=db().where('status','==','detected').orderBy('__name__').limit(100);if(cursor)q=q.startAfter(cursor);const s=await q.get();items.push(...await approvalItems(s.docs));if(s.size<100)break;cursor=s.docs.at(-1);}return {environment:isProductionDeployment()?'Production':'Preview',items};}
async function editCarousel(body,uid) {
  const item=body.items?.[0];
  const deleting=body.action==='delete-carousel-image';
  if(body.items?.length!==1||!item||!/^[a-f0-9]{64}$/.test(item.id||'')||
      !Number.isInteger(item.part)||item.part<0)throw Error('Choose one carousel');
  const ref=db().doc(item.id);
  const recipeRef=ref.collection('carouselRecipes').doc(String(item.part));
  let adjusted=null;
  if(body.action==='delete-carousel-image'||body.action==='edit-carousel'){
    const [snapshot,recipeSnapshot]=await firestore.getAll(ref,recipeRef);
    const record=snapshot.data(),entries=recipeSnapshot.get('entries')||[];
    const before=record?.renderParts?.[item.part];
    if(entries.length&&before?.length>1&&editMatches(record,item,deleting)&&!Object.keys(record.transfers||{}).length&&
        !(await firestore.getAll(...carouselRefs(record))).some(row=>row.exists)){
      const request=body.action==='delete-carousel-image'
        ?before[item.index]===item.url?before.filter((_,index)=>index!==item.index):null:item.urls;
      if(Array.isArray(request)&&request.length&&request.length<=10&&new Set(request).size===request.length){
        const known=new Map(entries.map(entry=>[entry.url,entry.recipe]));
        const {renumberCarousel}=await import('./autorender-core.js');
        const replacements=await renumberCarousel(request.map(url=>({url,recipe:known.get(url)||null})));
        adjusted={urls:replacements.map(entry=>entry.url),entries:[
          ...entries.filter(entry=>before.includes(entry.url)),
          ...replacements.filter(entry=>!before.includes(entry.url))
        ]};
      }
    }
  }
  return firestore.runTransaction(async tx=>{
    const record=(await tx.get(ref)).data();
    if(!editMatches(record,item,deleting))throw Error('Draft changed; refresh');
    const composed=ready(record);
    if(Object.keys(record.transfers||{}).length||
        (await tx.getAll(...carouselRefs(record))).some(row=>row.exists))throw Error('Scheduling or publishing has already started');
    const before=record.renderParts[item.part];
    const undo=body.action==='undo-carousel';
    if(deleting&&(!Number.isInteger(item.index)||item.index<0||item.index>=before.length||before[item.index]!==item.url))
      throw Error('This image has changed; refresh before removing it');
    if(deleting&&before.length===1)throw Error('Keep at least one image in the carousel');
    const requested=deleting?before.filter((_,index)=>index!==item.index):item.urls;

    if(undo&&record.carouselUndoPart!==item.part)throw Error('No carousel change to undo');
    const {urls}=validate({urls:undo?record.carouselUndoUrls:adjusted?.urls||requested,caption:composed?record.composeDrafts[item.part].caption:'',
      sourceKey:source(record,item.part),status:'draft'});
    if(new Set(urls).size!==urls.length)throw Error('Remove duplicate slides before saving');
    await assertSlidesAvailable(urls,tx);
    const renderParts=record.renderParts.map((part,index)=>index===item.part?urls:part);
    const revision=(record.approvalRevision||0)+1;
    const fields={renderParts,composeVersion:composed?version({...record,renderParts}):'',composeRevision:(record.composeRevision||0)+1,
      approvalRevision:revision,approvals:{[item.part]:{status:'pending',uid,at:Date.now()}},
      carouselUndoPart:undo?null:item.part,carouselUndoUrls:undo?[]:before};
    tx.update(ref,fields);
    if(adjusted)tx.set(recipeRef,{entries:adjusted.entries});
    tx.create(db().doc('approval-event-'+ref.id+'-'+revision+'-'+item.part),
      {part:item.part,action:body.action,uid,at:Date.now(),stamp:composed?stamp(record):version(record)});
    return {updated:1};
  });
}
export async function approvalAction(b,uid){if(['edit-carousel','undo-carousel','delete-carousel-image'].includes(b.action))return editCarousel(b,uid);if(!['approve','reject','revoke','edit'].includes(b.action)||!Array.isArray(b.items)||!b.items.length||b.items.length>20)throw Error('Invalid approval request');const groups=new Map();for(const x of b.items){if(!/^[a-f0-9]{64}$/.test(x.id||'')||!Number.isInteger(x.part)||x.part<0)throw Error('Invalid part');if(!groups.has(x.id))groups.set(x.id,[]);if(groups.get(x.id).some(y=>y.part===x.part))throw Error('Duplicate selection');groups.get(x.id).push(x);}return firestore.runTransaction(async tx=>{const updates=[];for(const [id,items] of groups){const ref=db().doc(id),r=(await tx.get(ref)).data();if(!ready(r))throw Error('Draft not ready');const approvals={...r.approvals},drafts=[...r.composeDrafts];for(const x of items){if(!matchesApprovalStamp(r,x.stamp)||x.revision!==(r.approvalRevision||0)||!drafts[x.part])throw Error('Draft changed; refresh');const [h,q]=await tx.getAll(...refs(r,x.part));if(['published','blocked'].includes(state(r,x.part,h,q)))throw Error('Existing publishing history or queue job');if(b.action==='edit'){if(items.length!==1||typeof x.caption!=='string'||!x.caption.trim()||x.caption.length>2200||!Number.isSafeInteger(x.suggestedAt)||x.suggestedAt<0)throw Error('Invalid draft');drafts[x.part]={caption:x.caption,suggestedAt:x.suggestedAt};approvals[x.part]={status:'pending',uid,at:Date.now(),stamp:stamp(r)};}else{if(b.action==='approve')validate({urls:r.renderParts[x.part],caption:drafts[x.part].caption,sourceKey:source(r,x.part),scheduledAt:drafts[x.part].suggestedAt,status:'scheduled',immediate:drafts[x.part].suggestedAt===0});approvals[x.part]={status:b.action==='approve'?'approved':b.action==='reject'?'rejected':'pending',stamp:stamp(r),uid,at:Date.now()};}}const revision=(r.approvalRevision||0)+1;updates.push({ref,fields:{approvals,approvalRevision:revision,...(b.action==='edit'?{composeDrafts:drafts,composeRevision:r.composeRevision+1}: {})},events:items.map(x=>({part:x.part,action:b.action,uid,at:Date.now(),stamp:stamp(r)}))});}for(const u of updates){tx.update(u.ref,u.fields);for(const e of u.events)tx.create(db().doc('approval-event-'+u.ref.id+'-'+u.fields.approvalRevision+'-'+e.part),e);}return {updated:b.items.length};});}
