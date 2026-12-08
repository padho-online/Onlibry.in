import {templateImageUrl} from './instagram-template.js';

const definitions = [
  ['title','Title','headline','article title'],
  ['description','Description','excerpt','article description'],
  ['article-image','Article Image','featured image','cover image'],
  ['overview','Overview','introduction','about this recruitment','at a glance','background'],
  ['important-dates','Important Dates','key dates','application dates','schedule','deadline','timeline'],
  ['application-fees','Application Fees','application fee','fee details','exam fee','registration fee'],
  ['eligibility','Eligibility','eligibility criteria','who can apply','requirements'],
  ['age-limit','Age Limit','age criteria','age relaxation'],
  ['educational-qualifications','Educational Qualifications','educational qualification','qualification','education requirements'],
  ['vacancy-details','Vacancy Details','vacancies','post wise vacancy','number of posts'],
  ['selection-process','Selection Process','selection procedure','recruitment process'],
  ['salary','Salary','pay scale','remuneration','emoluments','stipend'],
  ['application-process','Application Process','how to apply','how to fill form','application steps','steps to apply'],
  ['important-links','Important Links','useful links','quick links','official links'],
  ['key-highlights','Key Highlights','key facts','highlights','important exam facts','key takeaways'],
  ['current-affairs','Current Affairs Content','current affairs','why in news','why is it in the news','current affairs article'],
  ['current-affairs-mock-test','Current Affairs Mock Test','mock test','practice test','current affairs quiz','mcqs','quiz','multiple choice questions','practice questions'],
  ['faqs','FAQs','faq','frequently asked questions','questions and answers','q a'],
  ['conclusion','Conclusion','summary','final thoughts','way forward'],
  ['other-content-sections','Other Content Sections','other content','other sections']
];
export const contentSections = Object.freeze(definitions.map(([id,label])=>Object.freeze({id,label})));

const normalize=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const canonical=new Map(definitions.flatMap(([id,...heads])=>[id,...heads].map(head=>[normalize(head),id])));
const similar = [
  ['current-affairs-mock-test',/\b(mock test|practice (test|quiz|questions)|mcqs?|multiple choice|current affairs quiz)\b/],
  ['faqs',/\b(faqs?|frequently asked questions|questions and answers)\b/],
  ['important-links',/\b(important|official|useful|quick|application|download)\s+links?\b/],
  ['application-fees',/\b(fees?|charges?)\b/],
  ['age-limit',/\b(age limit|age criteria|age relaxation|minimum age|maximum age)\b/],
  ['educational-qualifications',/\b(qualifications?|education requirements|educational criteria)\b/],
  ['important-dates',/\b(dates?|deadlines?|timeline|schedule|last date)\b/],
  ['eligibility',/\b(eligibility|eligible|who can apply)\b/],
  ['vacancy-details',/\b(vacanc(?:y|ies)|number of posts)\b/],
  ['selection-process',/\b(selection|shortlisting)\b/],
  ['salary',/\b(salary|pay scale|stipend|remuneration|emoluments)\b/],
  ['application-process',/\b(how to (apply|register)|application process|application procedure|registration process|steps to apply)\b/],
  ['key-highlights',/\b(key (highlights|facts|takeaways|points)|exam facts)\b/],
  ['current-affairs',/\b(current affairs|why (is it )?in (the )?news)\b/],
  ['overview',/\b(overview|introduction|at a glance)\b/],
  ['conclusion',/\b(conclusion|summary|final thoughts)\b/]
];
const question=/^(?:q(?:uestion)?\s*\d+|q)\s*[:.)–-]?\s+/i;
const metadataFields={title:'title',description:'description','article-image':'article_image'};
const groups=new Set(['faqs','current-affairs-mock-test']);
const sectionIds=new Set(contentSections.map(({id})=>id));

export function sectionId(heading, parent) {
  if(groups.has(parent)) return parent;
  const original=String(heading||'').trim();
  const key=normalize(original).replace(/^\d+\s+/,'');
  if(question.test(original))return 'faqs';
  return canonical.get(key)||similar.find(([,pattern])=>pattern.test(key))?.[0]||
    (original.endsWith('?')?'faqs':'other-content-sections');
}

export function fixedSectionSettings(pack) {
  const settings={};
  const slides=Object.fromEntries(Object.entries(pack.slides||{}).filter(([role])=>!role.startsWith('section:')));
  for(const [old,value] of Object.entries(pack.sections||{})){
    const id=canonical.get(normalize(old));
    if(id&&typeof value==='boolean'&&!(id in settings))settings[id]=value;
  }
  for(const [old,slide] of Object.entries(pack.slides||{})){
    if(!old.startsWith('section:'))continue;
    const id=canonical.get(normalize(old.slice(8)));
    if(id&&!slides['section:'+id])slides['section:'+id]=slide;
  }
  for(const {id} of contentSections){
    if(typeof pack.sections?.[id]==='boolean')settings[id]=pack.sections[id];
    if(pack.slides?.['section:'+id])slides['section:'+id]=pack.slides['section:'+id];
  }
  for(const [id,field] of Object.entries(metadataFields)){
    if(!(id in settings)&&pack.visibility?.[field]===false)settings[id]=false;
  }
  return {...pack,sections:settings,slides};
}
const sectionEnabled=(pack,id)=>pack.sections?.[id]!==false&&(typeof pack.sections?.[id]==='boolean'||
  !metadataFields[id]||pack.visibility?.[metadataFields[id]]!==false);
export function sectionVisibility(pack){
  return {...pack.visibility,...Object.fromEntries(Object.entries(metadataFields).map(([id,field])=>[field,sectionEnabled(pack,id)]))};
}

export function articleBlocks(parts, initialHeading='') {
  const blocks=[];
  const parents=[];
  let block={heading:initialHeading,sectionId:sectionId(initialHeading),content:'',html:''};
  for(const input of parts){
    const part=!input.level&&question.test(input.content||'')?{heading:input.content,level:6}:input;
    if(part.level){
      if(block.content.trim())blocks.push(block);
      let parent=parents.at(-1);
      const sameLevelGroup=parent?.level===part.level&&groups.has(parent.id)&&question.test(part.heading);
      while(parents.length&&parents.at(-1).level>=part.level)parents.pop();
      const id=sectionId(part.heading,sameLevelGroup?parent.id:parents.at(-1)?.id);
      parents.push({level:part.level,id});
      block={heading:part.heading,sectionId:id,content:'',html:''};
    }else if(part.content){
      block.content+=(block.content?' ':'')+part.content;
      block.html+=part.html||'';
    }
  }
  if(block.content.trim())blocks.push(block);
  return blocks;
}

export function currentAffairsBlocks(article){
  const parts=[];
  for(const line of String(article.body||'').split(/\r?\n/)){
    const match=line.match(/^\s*(#{1,6})[ \t]+(.+?)[ \t]*#*\s*$/);
    const text=(match?.[2]||line).replace(/\*\*([^*]+)\*\*|__(.+?)__|\x60([^\x60]+)\x60/g,(_,bold,under,code)=>bold||under||code||'').trim();
    if(!text)continue;
    parts.push(match||question.test(text)
      ?{level:match?.[1].length||6,heading:text}
      :{content:text});
  }
  const blocks=articleBlocks(parts,'Current Affairs Content');
  let questions=article.mcqs;
  if(typeof questions==='string')try{questions=JSON.parse(questions);}catch{questions=[];}
  if(Array.isArray(questions)){
    for(const item of questions){
      if(typeof item?.question!=='string'||!item.question.trim())continue;
      const options=Array.isArray(item.options)?item.options.filter(value=>typeof value==='string'):[];
      const content=[options.join(' • '),item.answer&&'Answer: '+item.answer,item.explanation].filter(Boolean).join(' ');
      if(content)blocks.push({heading:item.question,content,sectionId:'current-affairs-mock-test'});
    }
  }
  return blocks;
}

export function articleSections(blocks, limit=460){
  const sections=[];
  for(const block of blocks){
    let content=String(block.content||'').replace(/\s+/g,' ').trim();
    const id=sectionIds.has(block.sectionId)?block.sectionId:sectionId(block.heading);
    while(content){
      const space=content.length>limit?content.lastIndexOf(' ',limit):-1;
      const end=content.length<=limit?content.length:space>0?space:limit;
      sections.push({heading:block.heading,sectionId:id,content:content.slice(0,end)});
      content=content.slice(end).trimStart();
    }
  }
  return sections;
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
  if (length<2) return '…';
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

const defaultRoles={overview:'overview','important-dates':'dates','application-fees':'fees',eligibility:'eligibility','age-limit':'eligibility','educational-qualifications':'eligibility'};
const imageFields=/\{\{\s*(?:article_(?:image|featured_image|thumbnail|original_image)|pib_image)\s*\}\}/;
const headingsByRole={overview:'Key Highlights',dates:'Important Dates',fees:'Application Fees',eligibility:'Eligibility'};
export function sectionDesign(pack,id){
  const saved=pack.slides['section:'+id];
  if(saved)return saved;
  const role=defaultRoles[id]||'content';
  const base=pack.slides[role]||pack.slides.content;
  const layers=base.layers.map(layer=>layer.type==='text'&&layer.label==='Headline'&&layer.value===headingsByRole[role]
    ?{...layer,value:'{{heading}}'}:layer);
  if(id==='article-image'&&!layers.some(layer=>layer.type==='image'&&imageFields.test(layer.value))){
    const body=layers.findIndex(layer=>layer.type==='text'&&layer.value==='{{content}}');
    const image={color:'#ffffff',x:80,y:440,w:920,h:700,fit:'contain',...(body>=0?layers[body]:{}),
      type:'image',label:'Article Image',value:'{{article_image}}',rotation:0};
    if(body>=0) layers[body]=image;
    else if(layers.length<24) layers.push(image);
  }
  return {...base,layers};
}
export function slideForEntry(pack,entry){
  return entry.role.startsWith('section:')?sectionDesign(pack,entry.role.slice(8)):pack.slides[entry.role];
}

export function carouselPlan(pack, sections=[], pages=[], record={}, {allowEmpty=false}={}) {
  const capacity=contentSlideCapacity(pack);
  const selected=[];
  const seen=new Set();
  const add=(id,heading,content,metadata=false)=>{
    if(!sectionEnabled(pack,id))return;
    const key=JSON.stringify([id,heading,content]);
    if(seen.has(key))return;
    seen.add(key);
    selected.push({type:'template',role:'section:'+id,heading,content,metadata});
  };
  const cover=pack.layout?.cover!==false;
  const image=[...articleImages].some(field=>templateImageUrl(record[field]));
  if(!pages.length){
    if(record.title&&(!cover||pack.slides['section:title']))add('title',record.title,'',true);
    if(record.description&&(!cover||pack.slides['section:description']))add('description','Description',record.description,true);
    if(image&&(pack.slides['section:article-image']||!cover||!pack.slides.cover.layers.some(layer=>!layer.hidden&&imageFields.test(layer.value))))
      add('article-image','Article Image','',true);
    for(const section of sections){
      const heading=String(section.heading||'').trim();
      const id=sectionIds.has(section.sectionId)?section.sectionId:sectionId(heading);
      const content=String(section.content||'').replace(/\s+/g,' ').trim();
      if(content)add(id,!sectionEnabled(pack,'title')&&heading===record.title?'':heading,content);
    }
  }
  let middle=pages.length?pages.slice(0,capacity).map(page=>({type:'page',page})):selected;
  if (!pages.length && middle.length>capacity && capacity>0) {
    const metadata=selected.filter(entry=>entry.metadata);
    const body=selected.filter(entry=>!entry.metadata);
    const leading=metadata.slice(0,Math.max(0,capacity-Number(body.length>0)));
    const groups=body.map(entry=>[entry]);
    const available=capacity-leading.length;
    while(groups.length>available){
      let best=0,bestCost=Infinity;
      for(let i=0;i<groups.length-1;i++){
        const left=groups[i],right=groups[i+1];
        const sameRole=left.every(entry=>entry.role===left[0].role)&&right.every(entry=>entry.role===left[0].role);
        const cost=left.length+right.length+(sameRole?0:body.length);
        if(cost<bestCost){best=i;bestCost=cost;}
      }
      groups[best]=groups[best].concat(groups[best+1]);
      groups.splice(best+1,1);
    }
    middle=[...leading,...groups.map(group=>{
      if(group.length===1)return group[0];
      const width=Math.floor(460/group.length);
      return {...group[0],role:group.every(entry=>entry.role===group[0].role)?group[0].role:'content',
        content:group.map(entry=>excerpt([entry.heading,entry.content].filter(Boolean).join(': '),width)).join(' • ')};
    })];
  } else if (!capacity) middle=[];
  const plan=[...(cover?[{type:'template',role:'cover'}]:[]),...middle,
    ...(pack.layout?.closing===false?[]:[{type:'template',role:'closing'}])];
  if (!plan.length&&!allowEmpty) throw Error('Enable at least one slide or a populated article section.');
  return plan;
}
