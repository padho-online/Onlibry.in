import { contentSlideCapacity } from '../../../lib/instagram-section-plan.js';
import { auth } from '../../config/firebase';
import React,{useState,useEffect,useRef} from 'react';
import {templateRequest,resolveTemplate,resolveRenderTemplate,carouselPlan,removeRenderedSlide,renderPlan,renderPlanItem,releaseSlides,uploadCarousel,composeMeta} from '../../services/carouselTemplateService';
const field='w-full border rounded p-2', btn='border rounded px-3 py-2 disabled:opacity-50';

export default function CarouselGenerator({notice,onCompose,disabled}){
 const [f,setF]=useState({university:'',label:'Exam Notification',course:'',title:'',session:''}),[url,setUrl]=useState(''),[file,setFile]=useState(null),[groups,setGroups]=useState([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[part,setPart]=useState(0),[active,setActive]=useState('');
 const [library,setLibrary]=useState(null),[templateId,setTemplateId]=useState('');
  const rendered=useRef(null);
 const live=useRef([]),groupsRef=useRef([]);
 useEffect(()=>{groupsRef.current=groups;},[groups]);
 useEffect(()=>()=>{live.current.forEach(URL.revokeObjectURL);groupsRef.current.forEach(group=>releaseSlides(group));},[]);
 useEffect(()=>{let alive=true;templateRequest().then(lib=>{if(!alive)return;setLibrary(lib);try{setTemplateId(resolveTemplate(lib,'exam')?.id||'');}catch{/* no assignment */}}).catch(error=>{if(alive)setMsg(error.message);});return()=>{alive=false;};},[]);
 function clear(){live.current.forEach(URL.revokeObjectURL);live.current=[];groupsRef.current.forEach(group=>releaseSlides(group));setGroups([]);setPart(0);}
 useEffect(()=>{if(notice){clear();setFile(null);setUrl(notice.link||'');setF({university:notice.university||'',label:notice.type||'Exam Notification',course:[notice.courses,notice.semester].filter(Boolean).join(' / '),title:notice.title||'',session:notice.title?.match(/\b20\d{2}\s*[-–/]\s*20\d{2}\b/)?.[0]||notice.examPeriod||''});}},[notice]);
 const packs=(library?.packs||[]).filter(pack=>!pack.archived);
 const pack=templateId?packs.find(item=>item.id===templateId):null;
 function record(){return {kind:'exam',title:f.title,university:f.university,organization:f.university,description:f.course,courses:f.course,session:f.session,type:f.label};}
 function chooseTemplate(value){setTemplateId(value);clear();}
 async function run(fn){setBusy(true);setMsg('');try{await fn();}catch(e){setMsg(e.message);}finally{setBusy(false);setActive('');}}
 async function generate(){await run(async()=>{
  clear();
  if(!f.title.trim())throw Error('Enter notice title');
  const chosen=await resolveRenderTemplate(library,'exam',templateId);
  if(!chosen)throw Error('Choose a saved template first');
  let bytes;
  if(file){if(file.size>30*1024*1024)throw Error('PDF limit: 30 MB');bytes=await file.arrayBuffer();}
  else{
   if(!url)throw Error('Choose a PDF or enter its URL');
   let u=new URL(url);if(u.protocol!=='https:')throw Error('Use HTTPS');
   try{
    if(['drive.google.com','drive.usercontent.google.com'].includes(u.hostname))throw Error('Use Drive API');
    const r=await fetch(u,{credentials:'omit',signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw Error();
    if(Number(r.headers.get('content-length'))>30*1024*1024)throw Error();
    bytes=await r.arrayBuffer();
    if(!new TextDecoder().decode(bytes.slice(0,1024)).includes('%PDF-'))throw Error('Not PDF');
   }catch{
    const token=await auth.currentUser?.getIdToken();
    if(!token)throw Error('Admin login required');
    const r=await fetch('/api/pdf-fetch?'+new URLSearchParams({url}),{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(30000)});
    if(!r.ok){const j=await r.json().catch(()=>({}));throw Error(j.error||'Remote PDF unavailable; choose local PDF');}
    bytes=await r.arrayBuffer();
   }
  }
  if(bytes.byteLength>30*1024*1024)throw Error('PDF limit: 30 MB');
  const pdfjs=await import('pdfjs-dist');
  const worker=await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
  const doc=await pdfjs.getDocument({data:bytes,isEvalSupported:false}).promise;
  try{
   if(doc.numPages>60)throw Error('Maximum 60 PDF pages per conversion');
   const limit=contentSlideCapacity(chosen);
   const total=limit?Math.ceil(doc.numPages/limit):1;
   const out=[],plans=[];
   const snapshot=record();
   const width=1080,height=1350;
   for(let i=0;i<total;i++){
    const pages=[];
    for(let n=i*limit+1;n<=Math.min(doc.numPages,(i+1)*limit);n++){
     setMsg(`Rendering PDF page ${n}/${doc.numPages}`);
     const page=await doc.getPage(n),viewport=page.getViewport({scale:1});
     const scale=Math.min((width-100)/viewport.width,(height-100)/viewport.height);
     const viewportScaled=page.getViewport({scale});
     const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
     const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
     await page.render({canvasContext:ctx,viewport:viewportScaled,transform:[1,0,0,1,(width-viewportScaled.width)/2,(height-viewportScaled.height)/2]}).promise;
     const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('JPEG generation failed')),'image/jpeg',0.92));
     pages.push({blob});page.cleanup();
    }
    const plan=carouselPlan(chosen,[],pages,snapshot);
    plans.push(plan);
    const slides=await renderPlan(chosen,snapshot,plan,message=>setMsg(message));
    out.push(slides);
   }
   rendered.current={pack:chosen,plans,record:snapshot};
    setGroups(out);setMsg(`Generated ${total} carousel(s) with “${chosen.name}”. Review before upload.`);
  }finally{await doc.destroy();}
 });}
 async function regenerate(index){await run(async()=>{
  const current=groups[part];
  if(!rendered.current||!current?.[index])throw Error('Generate a carousel first');
  const {pack,plans,record}=rendered.current;
  if(current[index].role==='page')throw Error('PDF pages are not template slides; regenerate the carousel to refresh them');
  const next=await renderPlanItem(pack,record,plans[part],index);
  releaseSlides([current[index]]);
  setGroups(list=>list.map((group,groupIndex)=>groupIndex===part?group.map((slide,i)=>i===index?next:slide):group));
  setMsg(`Regenerated slide ${index+1}; the other slides were left untouched.`);
 });}
 async function removeSlide(index){await run(async()=>{
  const {pack,plans,record}=rendered.current;
  const next=await removeRenderedSlide(pack,record,plans[part],groups[part],index);
  rendered.current.plans=plans.map((plan,i)=>i===part?next.plan:plan);
  setGroups(list=>list.map((group,i)=>i===part?next.slides:group));
  setMsg('Slide removed. Remaining slides have been renumbered.');
 });}
 async function upload(){await run(async()=>{
  const current=groups[part];if(!current?.length)throw Error('Generate a carousel first');
  const {pack:chosen,plans}=rendered.current;
  const urls=await uploadCarousel(current,'exam-part-'+(part+1),message=>setMsg(message));
  const pages=current.filter(slide=>slide.role==='page').length;
  const plan=plans[part];
  onCompose(urls,`${f.university}\n${f.title}\n${f.course}\n${groups.length>1?`Part ${part+1}/${groups.length}\n`:''}https://onlibry.in${notice?.detail||''}\n#Onlibry #ExamUpdates`,notice?.id?`${notice.id}:${part+1}`:'',{...composeMeta(chosen,plan),pages});
  setMsg('Uploaded. Review Compose post and prepare media.');
 });}
 const lock=busy||disabled;
 return <section className="border rounded p-3 space-y-3"><h2 className="font-bold text-lg">Carousel Generator V3</h2><p>1080 x 1350 JPEG - cover and closing slides come from the selected saved template.</p><fieldset disabled={lock} className="space-y-2">
  <div className="grid gap-2 sm:grid-cols-2"><label>Template<select className={field} value={templateId} onChange={event=>chooseTemplate(event.target.value)}><option value="">Choose a template</option>{packs.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Slides per post<input className={field} readOnly value={pack?`Cover + ${pack.maxSlides-2} PDF pages + closing`:'Choose a template'}/></label></div>
  <div className="grid md:grid-cols-2 gap-2">{Object.entries({university:'University',label:'Cover label',course:'Course / semester',title:'Notice title',session:'Session'}).map(([k,l])=><label key={k}>{l}<input className={field} value={f[k]} onChange={e=>{clear();setF({...f,[k]:e.target.value});}}/></label>)}</div>
  <label>PDF URL<input className={field} value={url} onChange={e=>{clear();setFile(null);setUrl(e.target.value);}}/></label>
  {url&&/^https:\/\//i.test(url)&&<a href={url} target="_blank" rel="noreferrer" className="underline">Open / download original PDF</a>}
  <label className="block">Or choose local PDF<input type="file" accept="application/pdf,.pdf" className={field} onChange={e=>{clear();setFile(e.target.files[0]||null);}}/></label>
  <button className={btn} onClick={generate}>Generate carousel</button>
  {groups.length>0&&<><label>Carousel part<select className={field} value={part} onChange={e=>setPart(Number(e.target.value))}>{groups.map((_,i)=><option key={i} value={i}>Part {i+1} / {groups.length}</option>)}</select></label>
   <div className="grid grid-cols-2 md:grid-cols-4 gap-2">{groups[part].map((slide,i)=><div key={i} className="space-y-1"><img src={slide.url} alt={`Slide ${i+1}`} className="w-full border"/><a className="underline" href={slide.url} download={`part-${part+1}-slide-${i+1}.jpg`}>Save slide {i+1}</a>{slide.role!=='page'&&<button className={btn} disabled={busy} onClick={()=>regenerate(i)}>{active==='slide-'+i?'Regenerating…':'Regenerate slide '+(i+1)}</button>}<button type="button" className={btn} disabled={busy||groups[part].length<=1} onClick={()=>{if(confirm('Delete this carousel slide?'))removeSlide(i);}}>Delete Slide</button></div>)}</div>
   <button className={btn} onClick={upload}>Upload selected part & compose</button></>}
 </fieldset><p role="status" className="break-words">{msg}</p></section>;
}
