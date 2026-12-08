import React,{useState,useEffect,useRef} from 'react';
import {articleBlocks} from '../../../lib/instagram-section-plan.js';
import {templateImageUrl} from '../../../lib/instagram-template.js';
import DOMPurify from 'dompurify';
import {getBlogPostBySlug} from '../../blogger/services/blogService';
import {templateRequest,resolveTemplate,resolveRenderTemplate,articleSections,carouselPlan,renderPlan,renderPlanItem,releaseSlides,uploadCarousel,composeMeta} from '../../services/carouselTemplateService';

const field='w-full border rounded p-2',btn='border rounded px-3 py-2 disabled:opacity-50';

function clean(html){return DOMPurify.sanitize(html||'',{USE_PROFILES:{html:true}});}
function plain(html){
  const value=clean(html);
  if(!value)return '';
  const doc=new DOMParser().parseFromString(value,'text/html');
  return String(doc.body.textContent||'').replace(/\s+/g,' ').trim();
}
function parsePost(post){
  const doc=new DOMParser().parseFromString(clean(post.content),'text/html');
  const parts=[];
  doc.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,tr,summary,dt,dd').forEach(element=>{
    const value=element.textContent.trim();
    if(!value)return;
    const tag=element.tagName;
    if(/^H[1-6]$/.test(tag)) parts.push({heading:value,level:Number(tag[1])});
    else if(tag==='SUMMARY'||tag==='DT') parts.push({heading:value,level:6});
    else if(!element.parentElement?.closest('li,tr,dd')) parts.push({content:value,html:element.outerHTML});
  });
  return articleBlocks(parts.length?parts:[{content:doc.body.textContent||'',html:doc.body.innerHTML}]);
}

function postImage(post){
  const candidates=[post.coverImage,post.featuredImage,post.cover_image,post.meta?.ogImage,post.og_image];
  const doc=new DOMParser().parseFromString(clean(post.content),'text/html');
  return [...candidates,...Array.from(doc.images,image=>image.getAttribute('src'))].map(templateImageUrl).find(Boolean)||'';
}

export default function BlogCarouselGenerator({blog,disabled,onCompose,onBusy}){
  const [library,setLibrary]=useState(null),[templateId,setTemplateId]=useState('');
  const [sections,setSections]=useState([]),[caption,setCaption]=useState('');
  const [slides,setSlides]=useState([]),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[active,setActive]=useState(''),[postInfo,setPostInfo]=useState(null);
  const renderedPack=useRef(null);
  const slidesRef=useRef([]);
  useEffect(()=>{slidesRef.current=slides;},[slides]);
  useEffect(()=>()=>releaseSlides(slidesRef.current),[]);
  useEffect(()=>{let live=true;onBusy(true);templateRequest().then(lib=>{if(!live)return;setLibrary(lib);try{setTemplateId(resolveTemplate(lib,'blog')?.id||'');}catch{/* no assignment */}}).catch(error=>{if(live)setMsg(error.message);}).finally(()=>{if(live)onBusy(false);});return()=>{live=false;onBusy(false);};},[]);
  useEffect(()=>{let alive=true;releaseSlides(slides);setSlides([]);setSections([]);setCaption('');setMsg('');setPostInfo(null);if(!blog)return;setBusy(true);onBusy(true);(async()=>{try{const post=await getBlogPostBySlug(blog.slug);if(!post)throw Error('Could not load article');if(!alive)return;const title=plain(post.title||blog.title),summary=plain(post.excerpt||post.meta?.description||'');setPostInfo(post);setSections(parsePost(post));setCaption(`${title}\n\n${summary.slice(0,1200)}\n\nhttps://onlibry.in/blog/${encodeURIComponent(blog.slug)}\n#Onlibry #Education #StudentUpdates`.slice(0,2200));setMsg('Article sections loaded. Edit, reorder or remove them before rendering.');}catch(error){if(alive)setMsg(error.message);}finally{if(alive){setBusy(false);onBusy(false);}}})().catch(()=>{});return()=>{alive=false;onBusy(false);};},[blog]);
  const packs=(library?.packs||[]).filter(pack=>!pack.archived);
  const pack=templateId?packs.find(item=>item.id===templateId):null;
  const post=postInfo||{};
  const record={kind:'blog',title:post.title||blog?.title,description:post.description||post.excerpt||blog?.description||blog?.excerpt,published:post.publishedAt||post.published||post.date,source:post.source,organization:post.organization,vacancies:post.vacancies,last_date:post.last_date,article_image:postImage(post)||blog?.image,article_featured_image:post.coverImage||post.featuredImage||blog?.image,article_thumbnail:post.meta?.ogImage||post.og_image};
  function edit(index,changes){setSections(list=>list.map((section,i)=>i===index?{...section,...changes}:section));releaseSlides(slides);setSlides([]);}
  function move(index,direction){setSections(list=>{const next=index+direction;if(next<0||next>=list.length)return list;const copy=[...list];[copy[index],copy[next]]=[copy[next],copy[index]];return copy;});releaseSlides(slides);setSlides([]);}
  async function work(label,fn){setBusy(true);onBusy(true);setMsg('');setActive(label);try{await fn();}catch(error){setMsg(error.message);}finally{setBusy(false);onBusy(false);setActive('');}}
  function chooseTemplate(value){setTemplateId(value);releaseSlides(slides);setSlides([]);}
  function normalized(){return articleSections(sections.map(section=>({...section,content:plain(section.html)})));}
  async function generate(){await work('generate',async()=>{
    const chosen=await resolveRenderTemplate(library,'blog',templateId);
    if(!chosen)throw Error('Choose a saved template first');
    const blocks=normalized();
    if(!blocks.length)throw Error('Add at least one content section');
    releaseSlides(slides);
    const plan=carouselPlan(chosen,blocks,[],record);
    renderedPack.current=chosen;
    setSlides(await renderPlan(chosen,record,plan,message=>setMsg(message)));
    setMsg(`Rendered ${plan.length} slides with “${chosen.name}”. Review them, then upload.`);
  });}
  async function regenerate(index){await work('slide-'+index,async()=>{
    const chosen=renderedPack.current;
    if(!chosen)throw Error('Render the carousel first');
    const plan=carouselPlan(chosen,normalized(),[],record);
    if(slides[index]?.url?.startsWith('blob:'))URL.revokeObjectURL(slides[index].url);
    const next=await renderPlanItem(chosen,record,plan,index);
    setSlides(list=>list.map((slide,i)=>i===index?next:slide));
    setMsg(`Regenerated slide ${index+1}; the other slides were left untouched.`);
  });}
  async function upload(){await work('upload',async()=>{
    if(!slides.length)throw Error('Render the carousel first');
    const chosen=renderedPack.current;
    if(!chosen)throw Error('Render the carousel first');
    const plan=carouselPlan(chosen,normalized(),[],record);
    const urls=await uploadCarousel(slides,'blog',message=>setMsg(message));
    onCompose(urls,caption,`blog:${blog.slug}`,composeMeta(chosen,plan));
    setMsg('Uploaded. Review Compose post, then prepare and publish or schedule.');
  });}
  const lock=busy||disabled;
  return <section className="border rounded p-3 space-y-3"><h2 className="font-bold text-lg">Blog Carousel Studio V4</h2><p>1080 x 1350 JPEG - cover, content and closing slides come from the selected saved template.</p><fieldset disabled={lock} className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-2"><label>Template<select className={field} value={templateId} onChange={event=>chooseTemplate(event.target.value)}><option value="">Choose a template</option>{packs.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Slides per post<input className={field} readOnly value={pack?`Up to ${pack.maxSlides}`:'Choose a template'}/></label></div>
    {sections.map((section,index)=><div key={index} className="border rounded p-2 space-y-2"><label>Section {index+1} heading<input className={field} value={section.heading} maxLength={200} onChange={event=>edit(index,{heading:event.target.value})}/></label><div className="prose max-w-none overflow-auto border p-3" dangerouslySetInnerHTML={{__html:clean(section.html)}}/><details><summary>Edit formatted HTML</summary><textarea className={field} rows={6} value={section.html} onChange={event=>edit(index,{html:event.target.value})}/></details><div className="flex flex-wrap gap-2 text-xs"><button className={btn} disabled={!index} onClick={()=>move(index,-1)}>Move up</button><button className={btn} disabled={index>=sections.length-1} onClick={()=>move(index,1)}>Move down</button><button className={btn} disabled={sections.length===1} onClick={()=>{setSections(list=>list.filter((_,i)=>i!==index));releaseSlides(slides);setSlides([]);}}>Remove section</button></div></div>)}
    <button className={btn} onClick={()=>{setSections(list=>[...list,{heading:'Key highlights',html:'<p></p>'}]);releaseSlides(slides);setSlides([]);}}>Add section</button>
    <label>Caption<textarea className={field} rows={5} maxLength={2200} value={caption} onChange={event=>setCaption(event.target.value)}/></label>
    <div className="flex flex-wrap gap-2"><button className={btn} disabled={!sections.some(section=>plain(section.html))} onClick={generate}>{active==='generate'?'Rendering…':'Render all slides'}</button><button className={btn} disabled={!slides.length} onClick={upload}>{active==='upload'?'Uploading…':'Upload carousel & compose'}</button></div>
    {slides.length>0&&<div className="grid grid-cols-2 md:grid-cols-4 gap-2">{slides.map((slide,index)=><div key={index} className="space-y-1"><img src={slide.url} alt={`Slide ${index+1}`}/><button className={btn} onClick={()=>regenerate(index)}>{active==='slide-'+index?'Regenerating…':'Regenerate slide '+(index+1)}</button></div>)}</div>}
  </fieldset><p role="status">{msg}</p></section>;
}
