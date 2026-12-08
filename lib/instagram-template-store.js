import {contentSlideCapacity,layerFields,registeredSections} from './instagram-section-plan.js';
import {randomUUID,createHash} from 'node:crypto';
import {firestore} from './firebase-admin.js';
import {categories,roles,stock} from './instagram-template.js';

const library=()=>firestore.collection(process.env.VERCEL_ENV==='production'?'instagramTemplates':'instagramTemplatesPreview');
const config=()=>library().doc('_settings');
const validId=id=>typeof id==='string'&&/^(stock-([1-9]|[12]\d|30)|custom-[a-f0-9-]{36})$/.test(id);
const color=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
const str=(v,n)=>typeof v==='string'&&v.length<=n;
const number=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const original=id=>stock.find(p=>p.id===id);
function validate(pack) {
  if (!str(pack?.name,100)||!pack.name.trim()||!Number.isInteger(pack.maxSlides)||!number(pack.maxSlides,1,10)) throw Error('Invalid template name or slide limit');
  contentSlideCapacity(pack);
  const slides={};
  const dynamic=Object.keys(pack.slides||{}).filter(key=>/^section:[\p{L}\p{N}-]{1,110}$/u.test(key));
  if(dynamic.length>120)throw Error('Too many customized sections');
  for (const role of [...roles,...dynamic]) {
    const slide=pack.slides?.[role];
    if (!color(slide?.background)||(slide.gradient&&!color(slide.gradient))||!Array.isArray(slide.layers)||slide.layers.length>24) throw Error('Invalid '+role+' slide');
    slides[role]={background:slide.background,gradient:slide.gradient||'',layers:slide.layers.map(l=>{
      if (!['text','shape','image'].includes(l?.type)||!str(l.label,80)||!color(l.color)||!number(l.x,0,1080)||!number(l.y,0,1350)||!number(l.w,1,1080)||!number(l.h,1,1350)||!number(l.rotation??0,-360,360)||!str(l.value??'',1000)||!str(l.fallback??'',400)) throw Error('Invalid layer in '+role);
      if (!Number.isInteger(l.size??40)||!number(l.size??40,12,200)||!['left','center','right'].includes(l.align??'left')||!['sans-serif','serif'].includes(l.font??'sans-serif')) throw Error('Invalid typography');
      if(l.type==='image'&&(!['contain','cover','fill'].includes(l.fit??'contain')||
        !number(l.opacity??1,0,1)||!number(l.radius??0,0,540)))throw Error('Invalid image styling');
      return {type:l.type,label:l.label,color:l.color,x:l.x,y:l.y,w:l.w,h:l.h,rotation:l.rotation??0,value:l.value??'',fallback:l.fallback??'',size:l.size??40,align:l.align??'left',font:l.font??'sans-serif',bold:l.bold===true,hidden:l.hidden===true,locked:l.locked===true,...(l.type==='image'?{fit:l.fit??'contain',opacity:l.opacity??1,radius:l.radius??0}:{})};
    })};
  }
  const sections=Object.fromEntries(Object.entries(pack.sections||{}).filter(([key,value])=>
    /^[\p{L}\p{N}-]{1,110}$/u.test(key)&&typeof value==='boolean').slice(0,3500));
  const visibility=Object.fromEntries(Object.entries(pack.visibility||{}).filter(([key,value])=>
    Object.hasOwn(layerFields,key)&&typeof value==='boolean'));
  return {name:pack.name.trim(),maxSlides:pack.maxSlides,slides,sections,visibility,
    layout:{cover:pack.layout?.cover!==false,closing:pack.layout?.closing!==false}};
}

export async function templateLibrary() {
  const registry=(await library().doc('_sections').get()).data()?.sections||{};
  const snapshot=await library().select('name','archived','updatedAt','selection').get();
  const saved=new Map(snapshot.docs.map(doc=>[doc.id,doc.data()]));
  return {
    sections:registeredSections(Object.values(registry)),
    selection:saved.get('_settings')?.selection||{mode:'global',global:'',categories:{},rotation:[]},
    packs:[...stock.map(p=>({id:p.id,name:p.name,...saved.get(p.id)})),...snapshot.docs.filter(d=>d.id.startsWith('custom-')).map(d=>({id:d.id,...d.data()}))]
  };
}

export async function recordTemplateSections(blocks) {
  const defaults=new Set(registeredSections().map(section=>section.id));
  const found=registeredSections(blocks).filter(section=>!defaults.has(section.id));
  if(!found.length)return;
  const ref=library().doc('_sections');
  await firestore.runTransaction(async tx=>{
    const old=(await tx.get(ref)).data()?.sections||{};
    const next=Object.fromEntries(found.filter(section=>!Object.hasOwn(old,section.id))
      .slice(0,Math.max(0,3500-Object.keys(old).length)).map(section=>[section.id,section]));
    if(Object.keys(next).length)tx.set(ref,{sections:next},{merge:true});
  });
}

export async function readTemplate(id, history=false) {
  if (!validId(id)) throw Error('Invalid template ID');
  const ref=library().doc(id);
  const saved=(await ref.get()).data();
  const pack=saved||original(id);
  if (!pack) throw Error('Template missing');
  const versions=history?(await ref.collection('versions').orderBy('updatedAt','desc').limit(20).get()).docs.map(d=>({id:d.id,updatedAt:d.data().updatedAt})):[];
  return {...pack,id,versions};
}

const defaultTemplates={blog:'stock-1',currentaffairs:'stock-3',exam:'stock-29',quiz:'stock-30',manual:'stock-1'};

export async function selectTemplate(kind, identity, explicit) {
  if (explicit) {
    const pack=await readTemplate(explicit);
    if (pack.archived) throw Error('Template is archived');
    return pack;
  }
  const selection=(await config().get()).data()?.selection;
  const ids=[];
  if (selection) {
    ids.push(...[selection.global].filter(Boolean));
    if (selection.mode==='category'&&selection.categories[kind]) ids.unshift(selection.categories[kind]);
    if (selection.mode==='rotation'&&selection.rotation.length) {
      const start=createHash('sha256').update(String(identity)).digest().readUInt32BE(0)%selection.rotation.length;
      ids.push(...selection.rotation.slice(start),...selection.rotation.slice(0,start));
    }
  }
  for (const id of new Set(ids)) {
    try {
      const pack=await readTemplate(id);
      if (pack && !pack.archived) return pack;
    } catch { /* skip templates removed from the library */ }
  }
  // Every carousel is template-driven. The stock library is the documented
  // fallback, so rendering never silently switches to a hardcoded canvas.
  if (defaultTemplates[kind]) return readTemplate(defaultTemplates[kind]);
  return null;
}

export async function writeTemplate(body,uid) {
  if (body.action==='configure') {
    const {mode,global='',categories:assignments={},rotation=[]}=body.selection||{};
    if (!Array.isArray(rotation)||!assignments||typeof assignments!=='object'||Array.isArray(assignments)) throw Error('Invalid template assignments');
    const ids=[global,...Object.values(assignments),...rotation].filter(id=>id!=='');
    if (!['global','category','rotation'].includes(mode)||!Array.isArray(rotation)||ids.length>60||Object.keys(assignments).some(k=>!Object.hasOwn(categories,k))||ids.some(id=>!validId(id))) throw Error('Invalid template assignments');
    for (const id of new Set(ids)) await readTemplate(id);
    const selection={mode,global,categories:assignments,rotation:[...new Set(rotation.filter(Boolean))]};
    await config().set({selection,uid});
    return selection;
  }
  const id=body.id||'custom-'+randomUUID();
  if (!validId(id)||!['save','archive','reset','restore','delete'].includes(body.action)) throw Error('Invalid template action');
  const ref=library().doc(id);
  if (body.action==='delete') {
    if (!id.startsWith('custom-')) throw Error('Only custom templates can be deleted; stock templates can be archived or reset');
    const old=(await ref.get()).data();
    if (!old) throw Error('Template missing');
    if ((old.revision||'')!==(body.revision||'')) throw Error('Template changed. Reload it before deleting.');
    await ref.delete();
    return {id,deleted:true};
  }
  await firestore.runTransaction(async tx=>{
    const old=(await tx.get(ref)).data();
    let pack;
    if (body.action==='restore') {
      if (!/^[\w-]{1,80}$/.test(body.version||'')) throw Error('Invalid version');
      pack=(await tx.get(ref.collection('versions').doc(body.version))).data();
    } else if (body.action==='reset') pack=original(id);
    else if (body.action==='archive') pack=old||original(id);
    else pack=body.pack;
    if (!pack) throw Error('Template version missing');
    if ((old?.revision||'')!==(body.revision||'')) throw Error('Template changed. Reload it before saving.');
    if (old) tx.create(ref.collection('versions').doc(old.revision),old);
    const archived=body.action==='archive'?body.archived===true:old?.archived===true;
    tx.set(ref,{...validate(pack),archived,uid,updatedAt:Date.now(),revision:randomUUID()});
  });
  return readTemplate(id,true);
}
