import React,{useState,useEffect,useRef} from 'react';
import {templateRequest,resolveTemplate,resolveRenderTemplate,prepareRichCarousel,removeRenderedSlide,renderPlan,renderPlanItem,releaseSlides,uploadCarousel,composeMeta} from '../../services/carouselTemplateService';
import {richArticleBody,richCurrentAffairsSections} from '../../../lib/instagram-article-content.js';
import DOMPurify from 'dompurify';
import {templateImageUrl} from '../../../lib/instagram-template.js';

const btn='border rounded px-3 py-2 disabled:opacity-50';
const field='w-full border rounded p-2';
const plain=value=>String(value||'').replace(/[*`#]/g,'').replace(/\s+/g,' ').trim();

function imageFrom(article){
  let images=article.images;
  if(typeof images==='string')try{images=JSON.parse(images);}catch{images=[];}
  return [article.image,...(Array.isArray(images)?images:[])].map(templateImageUrl).find(Boolean)||'';
}

export default function CurrentAffairsCarousel({article,disabled,onBusy,onCompose}){
  const [library,setLibrary]=useState(null),[templateId,setTemplateId]=useState('');
  const [sections,setSections]=useState(()=>richCurrentAffairsSections(article));
  const [caption,setCaption]=useState(()=>`${article.title}\n\n${plain(article.description).slice(0,1200)}\n\nhttps://onlibry.in/current-affairs/article/${encodeURIComponent(article.slug)}\n#Onlibry #CurrentAffairs #PIB #CompetitiveExams`);
  const [slides,setSlides]=useState([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[active,setActive]=useState('');
  const rendered=useRef(null);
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
  function selectedSections(){
    return sections.map(section=>({...section,blocks:richArticleBody(section.html)})).filter(section=>section.blocks.length);
  }
  async function generate(){await work('generate',async()=>{
    const pack=await resolveRenderTemplate(library,'currentaffairs',templateId);
    const {plan,truncated}=await prepareRichCarousel(pack,selectedSections(),record);
    const next=await renderPlan(pack,record,plan,setMsg);
    releaseSlides(slides);
    rendered.current={pack,plan,record};
    setSlides(next);
    setMsg(truncated?'Rendered '+plan.length+' slides. Longer articles use excerpts within the slide limit.':'Rendered '+plan.length+' slides. Review them before upload.');
  });}
  async function regenerate(index){await work('slide-'+index,async()=>{
    if(!rendered.current||!slides[index])throw Error('Render the carousel first');
    const {pack,plan,record}=rendered.current;
    const next=await renderPlanItem(pack,record,plan,index);
    releaseSlides([slides[index]]);
    setSlides(list=>list.map((slide,i)=>i===index?next:slide));
    setMsg('Regenerated slide '+(index+1)+'.');
  });}
  async function removeSlide(index){await work('delete-slide-'+index,async()=>{
    const {pack,plan,record}=rendered.current;
    const next=await removeRenderedSlide(pack,record,plan,slides,index);
    rendered.current={pack,record,plan:next.plan};
    setSlides(next.slides);
    setMsg('Slide removed. Remaining slides have been renumbered.');
  });}
  async function upload(){await work('upload',async()=>{
    if(!slides.length||!rendered.current)throw Error('Render the carousel first');
    const {pack,plan}=rendered.current;
    const urls=await uploadCarousel(slides,'current-affairs',setMsg);
    onCompose(urls,caption,('currentaffairs:'+article.id+':1'),composeMeta(pack,plan));
    setMsg('Uploaded. Review Compose post before publishing or scheduling.');
  });}
  const lock=busy||disabled;
  return <section className="border rounded p-3 space-y-3"><h2 className="font-bold text-lg">Current Affairs Carousel Studio V5</h2><p>1080 x 1350 JPEG - every slide is rendered by the selected saved template.</p><fieldset disabled={lock} className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-2"><label>Template<select className={field} value={templateId} onChange={event=>chooseTemplate(event.target.value)}><option value="">Choose a template</option>{packs.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Slides per post<input className={field} readOnly value={pack?`Up to ${pack.maxSlides}`:'Choose a template'}/></label></div>
    {sections.map((section,index)=><div key={index} className="border rounded p-2 space-y-2"><input aria-label={`Section ${index+1} heading`} className={field} value={section.heading} maxLength={200} onChange={event=>edit(index,{heading:event.target.value})}/><div className="blog-content max-w-none overflow-auto border p-3" dangerouslySetInnerHTML={{__html:DOMPurify.sanitize(section.html||'',{USE_PROFILES:{html:true}})}}/><details><summary>Edit formatted HTML</summary><textarea className={field} rows={5} value={section.html} onChange={event=>edit(index,{html:event.target.value})}/></details><div className="flex flex-wrap gap-2 text-xs"><button className={btn} disabled={!index} onClick={()=>move(index,-1)}>Move up</button><button className={btn} disabled={index>=sections.length-1} onClick={()=>move(index,1)}>Move down</button><button className={btn} disabled={sections.length===1} onClick={()=>{setSections(list=>list.filter((_,i)=>i!==index));releaseSlides(slides);setSlides([]);}}>Remove section</button></div></div>)}
    <button className={btn} onClick={()=>{setSections(list=>[...list,{heading:'Key facts',html:''}]);releaseSlides(slides);setSlides([]);}}>Add section</button>
    <label>Caption<textarea className={field} rows={5} maxLength={2200} value={caption} onChange={event=>setCaption(event.target.value)}/></label>
    <div className="flex flex-wrap gap-2"><button className={btn} disabled={!sections.some(section=>section.html?.trim())} onClick={generate}>{active==='generate'?'Rendering…':'Render all slides'}</button><button className={btn} disabled={!slides.length} onClick={upload}>{active==='upload'?'Uploading…':'Upload carousel & compose'}</button></div>
    {slides.length>0&&<div className="grid grid-cols-2 md:grid-cols-4 gap-2">{slides.map((slide,index)=><div key={index} className="space-y-1"><img src={slide.url} alt={`Slide ${index+1}`}/><button className={btn} onClick={()=>regenerate(index)}>{active==='slide-'+index?'Regenerating…':'Regenerate slide '+(index+1)}</button><button type="button" className={btn} disabled={slides.length<=1} onClick={()=>{if(confirm('Delete this carousel slide?'))removeSlide(index);}}>Delete Slide</button></div>)}</div>}
  </fieldset><p role="status">{msg}</p></section>;
}
