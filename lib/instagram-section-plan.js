const aliases = {
  overview:['overview','introduction','about this recruitment'],
  'important-dates':['important dates','key dates','application dates','schedule','deadline'],
  'application-fees':['application fee','application fees','fee details','exam fee'],
  eligibility:['eligibility','eligibility criteria'], 'age-limit':['age limit','age criteria'],
  'educational-qualifications':['educational qualification','educational qualifications','qualification'],
  'vacancy-details':['vacancies','vacancy details','post wise vacancy'],
  'selection-process':['selection process','selection procedure'],
  salary:['salary','pay scale'], 'application-process':['how to apply','application process'],
  'important-links':['important links','useful links'], 'key-highlights':['key facts','key highlights','highlights'],
  'current-affairs':['current affairs'], conclusion:['conclusion','summary']
};
const normalize = value => String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const canonical = new Map(Object.entries(aliases).flatMap(([id,heads])=>[id,...heads].map(head=>[normalize(head),id])));
const label = id => id.replaceAll('-',' ').replace(/(^| )\p{L}/gu,value=>value.toUpperCase());

export function sectionId(heading) {
  const key=normalize(heading).slice(0,110);
  return canonical.get(key)||key.replaceAll(' ','-')||'key-highlights';
}
export function registeredSections(blocks=[]) {
  const entries=new Map(Object.keys(aliases).map(id=>[id,{id,label:label(id)}]));
  for (const block of blocks) {
    const heading=String(block.heading||block.label||'').trim().slice(0,120);
    const id=sectionId(block.id||heading);
    if (heading&&!entries.has(id)) entries.set(id,{id,label:heading});
  }
  return [...entries.values()];
}

export const layerFields = {
  article_image:'Article image', logo:'Logo', website:'Website name', category:'Category',
  title:'Main heading', heading:'Section heading', description:'Description',
  slide_number:'Page number', total_slides:'Total slides', footer:'Footer',
  content:'Section body', date:'Publication date', source:'Source', organization:'Organization',
  vacancies:'Vacancies', last_date:'Last date', qr_code:'QR code'
};
const articleImages=new Set(['article_image','article_featured_image','article_thumbnail','article_original_image','pib_image']);
export function visibleSlide(slide, settings={}) {
  if (!slide) return slide;
  return {...slide,layers:slide.layers.filter(layer=>{
    const fields=[...(layer.value||'').matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match=>match[1]);
    if (settings.footer===false && /footer/i.test(layer.label)) return false;
    if (settings.heading===false && !fields.length && /^(heading|headline|section heading)$/i.test(layer.label)) return false;
    if (settings.article_image===false && fields.some(field=>articleImages.has(field))) return false;
    return !fields.length||fields.some(field=>settings[field]!==false);
  }).map(layer=>{
    if (![...(layer.value||'').matchAll(/\{\{\s*(\w+)\s*\}\}/g)].some(match=>settings[match[1]]===false)) return layer;
    const value=(layer.value||'').replace(/\{\{\s*(\w+)\s*\}\}/g,(original,field)=>settings[field]===false?'':original)
      .replace(/\s*[â€¢/]\s*$/,'').replace(/^\s*[â€¢/]\s*/,'');
    return value===layer.value?layer:{...layer,value};
  })};
}

export function contentSlideCapacity(pack) {
  const limit=pack.maxSlides;
  const cover=pack.layout?.cover!==false, closing=pack.layout?.closing!==false;
  const slots=limit-Number(cover)-Number(closing);
  if (!Number.isInteger(limit)||limit<1||limit>10||slots<0) throw Error('Cover and closing slides must fit within the carousel limit.');
  return slots;
}

function excerpt(text,length) {
  if (text.length<=length) return text;
  const chunks=text.split(/(?<=[.!?;])\s+|\s+[â€¢|]\s+/);
  const ranked=chunks.map((chunk,index)=>({chunk,index,score:
    (index===0?1:0)+( /\d/.test(chunk)?2:0)+(/\b(required|must|eligible|minimum|maximum|deadline|closing|qualification)\b/i.test(chunk)?3:0)
  })).sort((a,b)=>b.score-a.score||a.index-b.index);
  const chosen=[];
  let left=length;
  for(const entry of ranked){
    if(entry.chunk.length>left)continue;
    chosen.push(entry);
    left-=entry.chunk.length+1;
  }
  if(chosen.length)return chosen.sort((a,b)=>a.index-b.index).map(entry=>entry.chunk).join(' ');
  const best=ranked[0].chunk;
  const end=best.lastIndexOf(' ',length-1);
  return best.slice(0,end>0?end:length-1).trimEnd()+'â€¦';
}

export function carouselPlan(pack, sections=[], pages=[]) {
  const capacity=contentSlideCapacity(pack);
  const selected=[];
  const seen=new Set();
  for (const section of sections) {
    const heading=String(section.heading||'').trim();
    const id=sectionId(heading);
    const content=String(section.content||'').replace(/\s+/g,' ').trim();
    if (!content||pack.sections?.[id]===false||seen.has(content)) continue;
    seen.add(content);
    const custom='section:'+id;
    selected.push({type:'template',role:pack.slides?.[custom]?custom:pack.slides?.[section.role]?section.role:'content',heading,content});
  }
  let middle=pages.length?pages.slice(0,capacity).map(page=>({type:'page',page})):selected;
  if (!pages.length && middle.length>capacity && capacity>0) {
    middle=Array.from({length:capacity},(_,index)=>{
      const group=selected.slice(Math.floor(index*selected.length/capacity),Math.floor((index+1)*selected.length/capacity));
      const width=Math.floor(460/group.length);
      return {...group[0],role:group.length>1?'content':group[0].role,
        heading:group.length>1?group.map(entry=>entry.heading).filter(Boolean).slice(0,2).join(' / '):group[0].heading,
        content:group.map(entry=>excerpt((group.length>1&&entry.heading?entry.heading+': ':'')+entry.content,width)).join(' â€¢ ')};
    });
  } else if (!capacity) middle=[];
  const plan=[...(pack.layout?.cover===false?[]:[{type:'template',role:'cover'}]),...middle,
    ...(pack.layout?.closing===false?[]:[{type:'template',role:'closing'}])];
  if (!plan.length) throw Error('Enable at least one slide or a populated article section.');
  return plan;
}
