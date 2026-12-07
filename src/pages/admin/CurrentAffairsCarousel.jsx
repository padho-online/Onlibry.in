import React,{useState,useEffect,useRef} from 'react';
import {templateRequest,resolveTemplate,articleSections,carouselPlan,renderPlan,renderPlanItem,releaseSlides,uploadCarousel,composeMeta} from '../../services/carouselTemplateService';
import {templateImageUrl} from '../../../lib/instagram-template.js';

const btn='border rounded px-3 py-2 disabled:opacity-50';
const field='w-full border rounded p-2';
const plain=value=>String(value||'').replace(/[*`#]/g,'').replace(/\s+/g,' ').trim();

function articleSectionsFrom(article){
  const blocks=String(article.body||'').split(/\n(?=## )/).map(block=>block.trim()).filter(Boolean);
  return blocks.slice(0,8).map(block=>{
    const lines=block.split('\n');
    const heading=lines.length>1?plain(lines.shift()):'Key facts';
    const body=plain(lines.join(' ')||block);
    return {heading,content:body.length>900?body.slice(0,900).replace(/\s+\S*$/,'')+' …':body};
  });
}

function imageFrom(article){
  let images=article.images;
  if(typeof images==='string')try{images=JSON.parse(images);}catch{images=[];}
  return [article.image,...(Array.isArray(images)?images:[])].map(templateImageUrl).find(Boolean)||'';
}

export default function CurrentAffairsCarousel({article,disabled,onBusy,onCompose}){
  const [library,setLibrary]=useState(null),[templateId,setTemplateId]=useState('');
  const [sections,setSections]=useState(()=>articleSectionsFrom(article));
  const [caption,setCaption]=useState(()=>`${article.title}\n\n${plain(article.description).slice(0,1200)}\n\nhttps://onlibry.in/current-affairs/article/${encodeURIComponent(article.slug)}\n#Onlibry #CurrentAffairs #PIB #CompetitiveExams`);
  const [slides,setSlides]=useState([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[active,setActive]=useState('');
  const slidesRef=useRef([]);
  useEffect(()=>{slidesRef.current=slides;},[slides]);
  useEffect(()=>()=>releaseSlides(slidesRef.current),[]);
  useEffect(()=>{let live=true;onBusy(true);templateRequest().then(lib=>{if(!live)return;setLibrary(lib);try{setTemplateId(resolveTemplate(lib,'currentaffairs')?.id||'');}catch{/* no assignment */}}).catch(error=>{if(live)setMsg(error.message);}).finally(()=>{if(live)onBusy(false);});return()=>{live=false;onBusy(false);};},[]);
  const image=imageFrom(article);
  const record={kind:'currentaffairs',title:article.title,description:plain(article.description),source:article.source||'PIB',published:article.published,article_image:image,article_featured_image:image,article_thumbnail:image,pib_image:image};
  const packs=(library?.packs||[]).filter(pack=>!pack.archived);
  const pack=templateId?packs.find(item=>item.id===templateId):null;
  function edit(index,changes){setSections(list=>list.map((section,i)=>i===index?{...section,...changes}:section));releaseSlides(slides);setSlides([]);}
  function move(index,direction){setSections(list=>{const next=index+direction;if(next<0||next>=list.length)return list;const copy=[...list];[copy[index],copy[next]]=[copy[next],copy[index]];return copy;});releaseSlides(slides);setSlides([]);}
  async function work(label,fn){setBusy(true);onBusy(true);setMsg('');setActive(label);try{await fn();}catch(error){setMsg(error.message);}finally{setBusy(false);onBusy(false);setActive('');}}
  function chooseTemplate(value){setTemplateId(value);releaseSlides(slides);setSlides([]);}
  async function generate(){await work('generate',async()=>{
    const chosen=resolveTemplate(library,'currentaffairs',templateId);
    if(!chosen)throw Error('Choose a saved template first');
    const normalized=articleSections(sections);
    if(!normalized.length)throw Error('Add at least one content section');
    releaseSlides(slides);
    const plan=carouselPlan(chosen,normalized);
    setSlides(await renderPlan(chosen,record,plan,message=>setMsg(message)));
    setMsg(`Rendered ${plan.length} slides with “${chosen.name}”. Review them, then upload.`);
  });}
  async function regenerate(index){await work('slide-'+index,async()=>{
    const chosen=resolveTemplate(library,'currentaffairs',templateId);
    const plan=carouselPlan(chosen,articleSections(sections));
    if(slides[index]?.url?.startsWith('blob:'))URL.revokeObjectURL(slides[index].url);
    const next=await renderPlanItem(chosen,record,plan,index);
    setSlides(list=>list.map((slide,i)=>i===index?next:slide));
    setMsg(`Regenerated slide ${index+1}; the other slides were left untouched.`);
  });}
  async function upload(){await work('upload',async()=>{
    if(!slides.length)throw Error('Render the carousel first');
    const chosen=resolveTemplate(library,'currentaffairs',templateId);
    const plan=carouselPlan(chosen,articleSections(sections));
    const urls=await uploadCarousel(slides,'current-affairs',message=>setMsg(message));
    onCompose(urls,caption,`currentaffairs:${article.id}:1`,composeMeta(chosen,plan));
    setMsg('Uploaded. Review Compose post before publishing or scheduling.');
  });}
  const lock=busy||disabled;
  return <section className="border rounded p-3 space-y-3"><h2 className="font-bold text-lg">Current Affairs Carousel Studio V5</h2><p>1080 x 1350 JPEG - every slide is rendered by the selected saved template.</p><fieldset disabled={lock} className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-2"><label>Template<select className={field} value={templateId} onChange={event=>chooseTemplate(event.target.value)}><option value="">Choose a template</option>{packs.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Slides per post<input className={field} readOnly value={pack?`Up to ${pack.maxSlides}`:'Choose a template'}/></label></div>
    {sections.map((section,index)=><div key={index} className="border rounded p-2 space-y-2"><input aria-label={`Section ${index+1} heading`} className={field} value={section.heading} maxLength={200} onChange={event=>edit(index,{heading:event.target.value})}/><textarea aria-label={`Section ${index+1} content`} className={field} rows={3} maxLength={12000} value={section.content} onChange={event=>edit(index,{content:event.target.value})}/><div className="flex flex-wrap gap-2 text-xs"><button className={btn} disabled={!index} onClick={()=>move(index,-1)}>Move up</button><button className={btn} disabled={index>=sections.length-1} onClick={()=>move(index,1)}>Move down</button><button className={btn} disabled={sections.length===1} onClick={()=>{setSections(list=>list.filter((_,i)=>i!==index));releaseSlides(slides);setSlides([]);}}>Remove section</button></div></div>)}
    <button className={btn} onClick={()=>{setSections(list=>[...list,{heading:'Key facts',content:''}]);releaseSlides(slides);setSlides([]);}}>Add section</button>
    <label>Caption<textarea className={field} rows={5} maxLength={2200} value={caption} onChange={event=>setCaption(event.target.value)}/></label>
    <div className="flex flex-wrap gap-2"><button className={btn} disabled={!sections.some(section=>section.content.trim())} onClick={generate}>{active==='generate'?'Rendering…':'Render all slides'}</button><button className={btn} disabled={!slides.length} onClick={upload}>{active==='upload'?'Uploading…':'Upload carousel & compose'}</button></div>
    {slides.length>0&&<div className="grid grid-cols-2 md:grid-cols-4 gap-2">{slides.map((slide,index)=><div key={index} className="space-y-1"><img src={slide.url} alt={`Slide ${index+1}`}/><button className={btn} onClick={()=>regenerate(index)}>{active==='slide-'+index?'Regenerating…':'Regenerate slide '+(index+1)}</button></div>)}</div>}
  </fieldset><p role="status">{msg}</p></section>;
}
