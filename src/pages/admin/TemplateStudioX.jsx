import {contentSections,fixedSectionSettings,layerFields,sectionDesign,sectionVisibility,visibleSlide} from '../../../lib/instagram-section-plan.js';
import {useEffect,useMemo,useRef,useState} from 'react';
import {templateRequest,loadAsset,ensureTemplateFonts,resolveTemplate,resolveRenderTemplate,articleSections,carouselPlan,removeRenderedSlide,renderPlan,renderPlanItem,releaseSlides,uploadCarousel,composeMeta} from '../../services/carouselTemplateService';
import {getAllBlogPosts} from '../../blogger/services/blogService';
import {getExamUpdates} from '../../services/examFetchService';
import {adminApiFetch} from '../../services/adminApiClient';
import {categories,HEIGHT,paintSlide,roles,stock,variables,WIDTH} from '../../../lib/instagram-template';

const field='block w-full rounded border border-slate-300 px-2 py-1.5 bg-white';
const button='rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-40';
const primary='rounded bg-emerald-800 text-white px-3 py-1.5 disabled:opacity-40';
const sample={title:'University admission schedule released',description:'Application instructions, key dates and eligibility details.',category:'University Notices',content:'Check the official notice for the application process and eligibility requirements.',heading:'Application instructions',article_image:'onlibry-logo',website:'onlibry.in',slide_number:1,total_slides:7,logo:'onlibry-logo'};
const freshLayer=type=>({type,label:type==='text'?'Text':type==='image'?'Image':'Shape',value:type==='text'?'{{title}}':type==='image'?'{{logo}}':'',x:120,y:420,w:420,h:180,color:'#2563eb',size:48,font:'sans-serif',align:'left',rotation:0});

// Live sample sources lets editors preview a template with real published
// content instead of only the built-in placeholder record.
const SAMPLE_KINDS=[['sample','Built-in sample'],['currentaffairs','Current affairs article'],['blog','Blog post'],['notice','University notice']];
const plainText=value=>String(value||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
function sampleImage(item){
  if(!item)return '';
  let images=item.images;
  if(typeof images==='string')try{images=JSON.parse(images);}catch{images=[];}
  return [item.image,item.coverImage,item.featuredImage,item.og_image,item.article_image,...(Array.isArray(images)?images:[])]
    .find(value=>typeof value==='string'&&/^https?:\/\//i.test(value))||'';
}
function sampleRecord(kind,item){
  if(kind==='currentaffairs')return {...sample,title:item.title,description:plainText(item.description).slice(0,800),
    category:'Current Affairs',content:plainText(item.description).slice(0,1200),heading:item.source?`Source: ${item.source}`:'Key highlights',
    article_image:sampleImage(item)};
  if(kind==='blog')return {...sample,title:item.title,description:plainText(item.excerpt||item.description).slice(0,800),
    category:'Blog',content:plainText(item.excerpt||item.description).slice(0,1200),heading:'Key highlights',
    article_image:sampleImage(item)};
  if(kind==='notice')return {...sample,title:item.title,description:[item.university,item.courses,item.semester].filter(Boolean).join(' · '),
    category:'University Notices',content:[item.university,item.type,item.published||item.confirmedPublished].filter(Boolean).join(' · '),
    heading:'Notice details',article_image:sampleImage(item)};
  return sample;
}

function ManualTemplate({packs,onCompose,library}) {
  const [id,setId]=useState('');
  const [title,setTitle]=useState('');
  const [description,setDescription]=useState('');
  const [sections,setSections]=useState([{heading:'Key Highlights',content:''}]);
  const [caption,setCaption]=useState('');
  const [slides,setSlides]=useState([]);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const rendered=useRef(null);
  const [active,setActive]=useState('');
  useEffect(()=>{
    if(!library||id)return;
    try{setId(resolveTemplate(library,'manual')?.id||'');}catch{/* assignment unavailable */}
  },[library,id]);
  const record={kind:'manual',title,description};
  function changeSection(index,changes){clearSlides();setSections(list=>list.map((section,i)=>i===index?{...section,...changes}:section));}
  function moveSection(index,direction){clearSlides();setSections(list=>{const next=index+direction;if(next<0||next>=list.length)return list;const copy=[...list];[copy[index],copy[next]]=[copy[next],copy[index]];return copy;});}
  function clearSlides(){releaseSlides(slides);setSlides([]);}
  async function work(label,fn){setBusy(true);setStatus('');setActive(label);try{await fn();}catch(error){setStatus(error.message);}finally{setBusy(false);setActive('');}}
  async function generate(){await work('generate',async()=>{
    const chosen=await resolveRenderTemplate(library,'manual',id);
    if(!chosen)throw Error('Choose a saved template first');
    const normalized=articleSections(sections);
    if(!normalized.length)throw Error('Add at least one content section');
    releaseSlides(slides);
    const plan=carouselPlan(chosen,normalized,[],record);
    const rendered=await renderPlan(chosen,record,plan,message=>setStatus(message));
    rendered.current={pack:chosen,plan,record};
    setSlides(rendered);
    setCaption(current=>current||`${title}\n\n${description}`.slice(0,2200).trim());
    setStatus(`Rendered ${rendered.length} slides with “${chosen.name}”.`);
  });}
  async function regenerate(index){await work('slide-'+index,async()=>{
    const chosen=renderedPack.current;
    if(!chosen)throw Error('Render the carousel first');
    if(!chosen)throw Error('Choose a saved template first');
    const normalized=articleSections(sections);
    const plan=carouselPlan(chosen,normalized,[],record);
    const previous=slides[index];
    if(previous?.url?.startsWith('blob:'))URL.revokeObjectURL(previous.url);
    const next=await renderPlanItem(chosen,record,plan,index);
    setSlides(list=>list.map((slide,i)=>i===index?next:slide));
    setStatus(`Regenerated slide ${index+1}; the other slides were left untouched.`);
  });}
  async function removeSlide(index){await work('delete-slide-'+index,async()=>{
    const {pack,plan,record}=rendered.current;
    const next=await removeRenderedSlide(pack,record,plan,slides,index);
    rendered.current={pack,record,plan:next.plan};
    setSlides(next.slides);
    setStatus('Slide removed. Remaining slides have been renumbered.');
  });}
  async function upload(){await work('upload',async()=>{
    if(!slides.length)throw Error('Render the carousel first');
    const {pack:chosen,plan}=rendered.current;
    const urls=await uploadCarousel(slides,'manual',message=>setStatus(message));
    onCompose(urls,caption||`${title}\n\n${description}`.slice(0,2200).trim(),'',composeMeta(chosen,plan));
    setStatus('Uploaded '+urls.length+' slides. Review them in Compose post, then prepare and publish or schedule.');
  });}
  return <div className="grid gap-3 rounded border p-3">
    <h2 className="font-semibold">Generate a manual carousel from a saved template</h2>
    <div className="grid gap-2 sm:grid-cols-2">
      <label>Template<select className={field} value={id} onChange={event=>{setId(event.target.value);clearSlides();}}><option value="">Choose a template</option>{packs.filter(item=>!item.archived).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Title<input className={field} value={title} maxLength={500} onChange={event=>{clearSlides();setTitle(event.target.value);}}/></label>
      <label className="sm:col-span-2">Description<textarea className={field} value={description} maxLength={800} rows={2} onChange={event=>{clearSlides();setDescription(event.target.value);}}/></label>
    </div>
    <div className="space-y-2">
      {sections.map((section,index)=><div key={index} className="grid gap-1 rounded border p-2">
        <input aria-label={`Section ${index+1} heading`} className={field} value={section.heading} maxLength={200} onChange={event=>changeSection(index,{heading:event.target.value})}/>
        <textarea aria-label={`Section ${index+1} content`} className={field} rows={3} value={section.content} maxLength={12000} onChange={event=>changeSection(index,{content:event.target.value})}/>
        <div className="flex flex-wrap gap-1 text-xs"><button className={button} disabled={busy||!index} onClick={()=>moveSection(index,-1)}>Move up</button><button className={button} disabled={busy||index>=sections.length-1} onClick={()=>moveSection(index,1)}>Move down</button><button className={button} disabled={busy||sections.length===1} onClick={()=>{clearSlides();setSections(list=>list.filter((_,i)=>i!==index));}}>Remove section</button></div>
      </div>)}
      <button className={button} disabled={busy||packs.length===0} onClick={()=>{clearSlides();setSections(list=>[...list,{heading:'Key Highlights',content:''}]);}}>Add section</button>
    </div>
    <label>Caption<textarea className={field} rows={4} maxLength={2200} value={caption} onChange={event=>setCaption(event.target.value)} placeholder="Written automatically from the title and description if left blank"/></label>
    <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||!title.trim()||!sections.some(section=>section.content.trim())} onClick={generate}>{active==='generate'?'Rendering…':'Render all slides'}</button><button className={button} disabled={busy||!slides.length} onClick={upload}>{active==='upload'?'Uploading…':'Upload carousel & compose'}</button></div>
    {slides.length>0&&<div className="grid grid-cols-2 gap-2 md:grid-cols-4">{slides.map((slide,index)=><div key={index} className="space-y-1 rounded border p-1"><img src={slide.url} alt={`Slide ${index+1}`} className="w-full"/><button className={button} disabled={busy} onClick={()=>regenerate(index)}>{active==='slide-'+index?'Regenerating…':'Regenerate slide '+(index+1)}</button><button type="button" className={button} disabled={busy||slides.length<=1} onClick={()=>{if(confirm('Delete this carousel slide?'))removeSlide(index);}}>Delete Slide</button></div>)}</div>}
    {status&&<p role="status">{status}</p>}
  </div>;
}

export default function TemplateStudioX({onCompose}) {
  const [library,setLibrary]=useState(null),[settings,setSettings]=useState(null);
  const [pack,setPack]=useState(null),[role,setRole]=useState('cover'),[index,setIndex]=useState(null);
  const [past,setPast]=useState([]),[future,setFuture]=useState([]);
  const [filter,setFilter]=useState(''),[showArchived,setShowArchived]=useState(false),[demo,setDemo]=useState(sample);
  const [sampleKind,setSampleKind]=useState('sample'),[sampleItems,setSampleItems]=useState([]),[sampleId,setSampleId]=useState(''),[sampleBusy,setSampleBusy]=useState(false),[sampleNote,setSampleNote]=useState('');
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[drawError,setDrawError]=useState('');
  const canvas=useRef(null),pointer=useRef(null);
  const id=role.startsWith('section:')?role.slice(8):null;
  const activeRole=(pack?.slides[role]||id)?role:'cover';
  const slide=useMemo(()=>pack&&(id?sectionDesign(pack,id):pack.slides[activeRole]),[pack,id,activeRole]);
  const layer=slide?.layers[index];
  useEffect(()=>{
    let current=true;
    templateRequest().then(value=>{if(current){setLibrary(value);setSettings(value.selection);}}).catch(e=>{if(current)setMessage(e.message);});
    return ()=>{current=false;};
  },[]);
  useEffect(()=>{
    if (!slide||!canvas.current) return;
    let current=true;
    const buffer=document.createElement('canvas');
    buffer.width=WIDTH;buffer.height=HEIGHT;
    const context=buffer.getContext('2d');
    ensureTemplateFonts().then(()=>paintSlide(context,visibleSlide(slide,sectionVisibility(pack)),{...demo,heading:id==='title'?demo.title:id==='description'?'Description':id==='article-image'?'Article Image':demo.heading,content:id==='description'?demo.description:demo.content,slide_number:Math.max(1,roles.indexOf(role)+1)},loadAsset))
      .then(()=>{if(current){canvas.current.getContext('2d').drawImage(buffer,0,0);setDrawError('');}})
      .catch(e=>{if(current){canvas.current.getContext('2d').drawImage(buffer,0,0);setDrawError(e.message);}});
    return ()=>{current=false;};
  },[slide,demo,role,id,pack]);

  async function work(fn) {
    setBusy(true);setMessage('');
    try {await fn();}
    catch(e) {setMessage(e.message);}
    finally {setBusy(false);}
  }
  async function loadSamples(kind) {
    setSampleItems([]);setSampleId('');setSampleNote('');
    if (kind==='sample') {setDemo(sample);return;}
    setSampleBusy(true);
    try {
      let items=[];
      if (kind==='currentaffairs') {
        const response=await adminApiFetch('/api/render?engine=currentaffairsx&format=json',{cache:'no-store'},{module:'TemplateStudioX'});
        if (!response.ok) throw Error('Current affairs feed unavailable');
        const rows=await response.json();
        items=(Array.isArray(rows)?rows:[]).filter(row=>row.id&&row.title);
      }
      if (kind==='blog') items=(await getAllBlogPosts(30)).filter(row=>row.slug&&row.title);
      if (kind==='notice') items=(await getExamUpdates()).filter(row=>row.id&&row.title);
      setSampleItems(items);
      if (!items.length) setSampleNote('No published items found for this source.');
    } catch (error) {setSampleNote(error.message);}
    finally {setSampleBusy(false);}
  }
  function chooseSample(kind) {
    setSampleKind(kind);setSampleId('');setSampleNote('');
    if (kind==='sample') {setSampleItems([]);setDemo(sample);return;}
    loadSamples(kind);
  }
  function pickSample(key) {
    setSampleId(key);setSampleNote('');
    const item=sampleItems.find(row=>String(row.slug||row.id)===key);
    setDemo(item?sampleRecord(sampleKind,item):sample);
  }
  function open(value) {
    setPack(fixedSectionSettings(value));setRole('cover');setIndex(null);setPast([]);setFuture([]);
  }
  function update(value) {
    setPast(old=>[...old.slice(-29),pack]);setFuture([]);setPack(value);
  }
  function updateSlide(changes) {
    update({...pack,slides:{...pack.slides,[activeRole]:{...slide,...changes}}});
  }
  function updateLayer(changes) {
    updateSlide({layers:slide.layers.map((item,i)=>i===index?{...item,...changes}:item)});
  }
  function replaceLayers(layers,selected=index) {
    updateSlide({layers});setIndex(selected);
  }
  function move(direction) {
    const next=index+direction;
    if (next<0||next>=slide.layers.length) return;
    const layers=[...slide.layers];
    [layers[index],layers[next]]=[layers[next],layers[index]];
    replaceLayers(layers,next);
  }
  function coords(e) {
    const r=e.currentTarget.getBoundingClientRect();
    return {x:(e.clientX-r.left)*WIDTH/r.width,y:(e.clientY-r.top)*HEIGHT/r.height};
  }
  function startDrag(e) {
    if (busy) return;
    const pos=coords(e);
    const i=slide.layers.findLastIndex(l=>!l.hidden&&pos.x>=l.x&&pos.x<=l.x+l.w&&pos.y>=l.y&&pos.y<=l.y+l.h);
    setIndex(i<0?null:i);
    if (i<0||slide.layers[i].locked) return;
    pointer.current={start:pos,index:i,pack};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function drag(e) {
    const state=pointer.current;
    if (!state) return;
    const pos=coords(e), original=state.pack.slides[role].layers[state.index];
    const x=Math.round(Math.max(0,Math.min(WIDTH-original.w,original.x+pos.x-state.start.x)));
    const y=Math.round(Math.max(0,Math.min(HEIGHT-original.h,original.y+pos.y-state.start.y)));
    if (x===original.x&&y===original.y&&!state.moved) return;
    state.moved=true;
    setPack({...state.pack,slides:{...state.pack.slides,[activeRole]:{...slide,layers:slide.layers.map((l,i)=>i===state.index?{...original,x,y}:l)}}});
  }
  function endDrag() {
    const state=pointer.current;
    if (state?.moved) {setPast(old=>[...old.slice(-29),state.pack]);setFuture([]);}
    pointer.current=null;
  }
  async function save(action,extra={}) {
    await work(async()=>{
      const result=await templateRequest({action,id:pack.id,revision:pack.revision,pack,...extra});
      setPack(result);setPast([]);setFuture([]);
      setLibrary(await templateRequest());setMessage('Template saved.');
    });
  }
  function fileExport() {
    const url=URL.createObjectURL(new Blob([JSON.stringify({name:pack.name,maxSlides:pack.maxSlides,slides:pack.slides,layout:pack.layout,sections:pack.sections,visibility:pack.visibility},null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='instagram-template.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const packs=library?.packs||[];
  const choices=<><option value="">Existing renderer fallback</option>{packs.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</>;
  const numeric=(k,label,min,max)=><label key={k}>{label}<input className={field} type="number" min={min} max={max} value={layer[k]} onChange={e=>updateLayer({[k]:e.target.value===''?'':Number(e.target.value)})}/></label>;

  return <section className="space-y-4">
    <h1 className="text-2xl font-bold">TemplateStudioX</h1>
    {message&&<p role="status" className="rounded border p-2">{message}</p>}
    {library&&<fieldset disabled={busy} className="space-y-4">
      <details className="rounded-xl border p-3">
        <summary className="font-semibold cursor-pointer">Template assignments</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label>Selection mode<select className={field} value={settings.mode} onChange={e=>setSettings({...settings,mode:e.target.value})}><option value="global">Global</option><option value="category">By category</option><option value="rotation">Rotate selected templates</option></select></label>
          <label>Global template<select className={field} value={settings.global} onChange={e=>setSettings({...settings,global:e.target.value})}>{choices}</select></label>
          {settings.mode==='category'&&Object.entries(categories).map(([k,label])=><label key={k}>{label}<select className={field} value={settings.categories[k]||''} onChange={e=>setSettings({...settings,categories:{...settings.categories,[k]:e.target.value}})}><option value="">Use global template</option>{packs.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}
          {settings.mode==='rotation'&&<label>Rotation pool<select className={field} multiple size={6} value={settings.rotation} onChange={e=>setSettings({...settings,rotation:Array.from(e.target.selectedOptions,o=>o.value)})}>{packs.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
          <button className={primary} onClick={()=>work(async()=>{setSettings(await templateRequest({action:'configure',selection:settings}));setMessage('Assignments saved.');})}>Save assignments</button>
        </div>
      </details>
      <div className="grid gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="space-y-2">
          <input aria-label="Search templates" className={field} placeholder="Search templates" value={filter} onChange={e=>setFilter(e.target.value)}/>
          <label className="block"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Show archived</label>
          <div className="max-h-80 overflow-y-auto grid gap-1">
            {packs.filter(p=>(showArchived||!p.archived)&&p.name.toLowerCase().includes(filter.toLowerCase())).map(p=><button key={p.id} className={(pack?.id===p.id?primary:button)+' text-left'} onClick={()=>work(async()=>open(await templateRequest(null,p.id)))}>{p.name}{p.archived?' (archived)':''}</button>)}
          </div>
          <button className={button} onClick={()=>open({...structuredClone(stock[0]),id:undefined,name:'Untitled template'})}>New template</button>
          <label className="block">Import JSON<input className={field} type="file" accept=".json" onChange={e=>{
            const file=e.target.files[0];e.target.value='';
            if (!file) return;
            work(async()=>{
              if (file.size>450000) throw Error('Template file is too large');
              const value=JSON.parse(await file.text());
              if (typeof value.name!=='string'||!roles.every(k=>Array.isArray(value.slides?.[k]?.layers))) throw Error('Invalid template file');
              open({name:value.name,maxSlides:value.maxSlides,slides:value.slides,layout:value.layout,sections:value.sections,visibility:value.visibility});
            });
          }}/></label>
        </aside>
        {pack&&<div className="space-y-3 min-w-0">
          <div className="flex flex-wrap gap-2 items-end">
            <label className="grow">Name<input className={field} value={pack.name} onChange={e=>update({...pack,name:e.target.value})}/></label>
            <label>Slides per post<input className={field} type="number" min={1} max={10} value={pack.maxSlides} onChange={e=>update({...pack,maxSlides:Number(e.target.value)})}/></label>
            <button className={primary} onClick={()=>save('save')}>Save template</button>
            <button className={button} onClick={()=>open({...pack,id:undefined,revision:undefined,versions:[],archived:false,name:pack.name+' copy'})}>Duplicate</button>
            <button className={button} onClick={fileExport}>Export JSON</button>
            {pack.id&&<button className={button} onClick={()=>save('archive',{archived:!pack.archived})}>{pack.archived?'Unarchive':'Archive'}</button>}
            {pack.id?.startsWith('stock-')&&<button className={button} onClick={()=>save('reset')}>Reset original</button>}
            {pack.id?.startsWith('custom-')&&<button className={button} onClick={()=>{if(!window.confirm('Delete this custom template permanently? Posts already generated are unaffected.'))return;work(async()=>{await templateRequest({action:'delete',id:pack.id,revision:pack.revision});setPack(null);setLibrary(await templateRequest());setMessage('Template deleted.');});}}>Delete</button>}
            {!!pack.versions?.length&&<label>Restore version<select className={field} value="" onChange={e=>e.target.value&&save('restore',{version:e.target.value})}><option value="">Choose version</option>{pack.versions.map(v=><option key={v.id} value={v.id}>{new Date(v.updatedAt).toLocaleString()}</option>)}</select></label>}
          </div>
          <details className="rounded border border-slate-200 p-3" open>
            <summary className="cursor-pointer font-semibold">Slides and visible layers</summary>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
              {['cover','closing'].map(key=><label key={key}><input type="checkbox" checked={pack.layout?.[key]!==false}
                onChange={e=>update({...pack,layout:{...pack.layout,[key]:e.target.checked}})}/> {key==='cover'?'Cover slide':'Closing slide'}</label>)}
              {Object.entries(layerFields).filter(([key])=>!['title','description','article_image'].includes(key)).map(([key,label])=><label key={key}><input type="checkbox" checked={pack.visibility?.[key]!==false}
                onChange={e=>update({...pack,visibility:{...pack.visibility,[key]:e.target.checked}})}/> {label}</label>)}
            </div>
          </details>
          <details className="rounded border border-slate-200 p-3" open>
            <summary className="cursor-pointer font-semibold">Content sections</summary>
            <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              {contentSections.map(({id,label})=>{
                const enabled=pack.sections?.[id]!==false;
                return <div key={id} className="flex flex-wrap items-center gap-2">
                  <label><input type="checkbox" checked={enabled} onChange={e=>update({...pack,sections:{...pack.sections,[id]:e.target.checked}})}/> {label}</label>
                  <button type="button" aria-label={'Edit design for '+label} className={button} onClick={()=>{
                    setRole('section:'+id);setIndex(null);
                  }}>Edit Design</button>
                </div>;
              })}
            </div>
          </details>
          <div className="flex flex-wrap gap-1">{['cover','closing'].map(key=><button key={key} className={(role===key?primary:button)+' capitalize'} onClick={()=>{setRole(key);setIndex(null);}}>{key}</button>)}</div>
          {id&&<h2 className="font-semibold">{contentSections.find(section=>section.id===id)?.label} design</h2>}
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <label>Live sample source<select className={field} value={sampleKind} onChange={e=>chooseSample(e.target.value)}>{SAMPLE_KINDS.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
                <label>Sample item<select className={field} value={sampleId} disabled={sampleKind==='sample'||sampleBusy||!sampleItems.length} onChange={e=>pickSample(e.target.value)}><option value="">{sampleBusy?'Loading…':sampleItems.length?'Choose a published item':'No items loaded'}</option>{sampleItems.map(item=>{const key=String(item.slug||item.id);return <option key={key} value={key}>{item.title}</option>;})}</select></label>
              </div>
              {sampleNote&&<p role="status" className="text-xs text-slate-600">{sampleNote}</p>}
              <label>Sample headline<input className={field} value={demo.title} onChange={e=>setDemo({...demo,title:e.target.value})}/></label>
              <canvas ref={canvas} width={WIDTH} height={HEIGHT} aria-label="Editable carousel slide" className="block w-full max-w-md rounded border touch-none cursor-move" onPointerDown={startDrag} onPointerMove={drag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}/>
              {drawError&&<p role="status" className="text-red-700">{drawError}</p>}
            </div>
            <div className="space-y-2">
              <div className="flex gap-2">
                <label>Background <input type="color" value={slide.background} onChange={e=>updateSlide({background:e.target.value})}/></label>
                <label><input type="checkbox" checked={!!slide.gradient} onChange={e=>updateSlide({gradient:e.target.checked?'#111827':''})}/> Gradient</label>
                {slide.gradient&&<input aria-label="Gradient end color" type="color" value={slide.gradient} onChange={e=>updateSlide({gradient:e.target.value})}/>}
              </div>
              <div className="flex flex-wrap gap-1">
                <button className={button} disabled={!past.length} onClick={()=>{setFuture([pack,...future]);setPack(past.at(-1));setPast(past.slice(0,-1));setIndex(null);}}>Undo</button>
                <button className={button} disabled={!future.length} onClick={()=>{setPast([...past,pack]);setPack(future[0]);setFuture(future.slice(1));setIndex(null);}}>Redo</button>
                <button className={button} disabled={slide.layers.length>=24} onClick={()=>replaceLayers(
                  [...slide.layers,{...freshLayer('image'),label:'Article image',value:'{{article_image}}'}],slide.layers.length)}>Insert Article Image</button>
                {['text','shape','image'].map(type=><button key={type} className={button} disabled={slide.layers.length>=24} onClick={()=>replaceLayers([...slide.layers,freshLayer(type)],slide.layers.length)}>Add {type}</button>)}
              </div>
              <label>Layer<select className={field} value={index??''} onChange={e=>setIndex(e.target.value===''?null:Number(e.target.value))}><option value="">Select layer</option>{slide.layers.map((l,i)=><option key={i} value={i}>{l.label}{l.hidden?' (hidden)':''}</option>)}</select></label>
              {layer&&<>
                <div className="flex flex-wrap gap-1">
                  <button className={button} onClick={()=>move(1)}>Move up</button>
                  <button className={button} onClick={()=>move(-1)}>Move down</button>
                  <button className={button} disabled={slide.layers.length>=24} onClick={()=>replaceLayers([...slide.layers,{...layer}],slide.layers.length)}>Copy layer</button>
                  <button className={button} onClick={()=>replaceLayers(slide.layers.filter((_,i)=>i!==index),null)}>Delete layer</button>
                </div>
                <label className="mr-3"><input type="checkbox" checked={!!layer.hidden} onChange={e=>updateLayer({hidden:e.target.checked})}/> Hidden</label>
                <label><input type="checkbox" checked={!!layer.locked} onChange={e=>updateLayer({locked:e.target.checked})}/> Lock dragging</label>
                <label>Layer name<input className={field} value={layer.label} onChange={e=>updateLayer({label:e.target.value})}/></label>
                {layer.type!=='shape'&&<>
                  <label>{layer.type==='image'?'Cloudinary URL or image variable':'Text'}<textarea className={field} value={layer.value} onChange={e=>updateLayer({value:e.target.value})}/></label>
                  <label>{layer.type==='image'?'Image source':'Insert Field'}<select className={field} value="" onChange={e=>e.target.value&&updateLayer({value:layer.type==='image'?(e.target.value==='none'?'':e.target.value):layer.value+e.target.value,...(e.target.value==='none'?{fallback:''}:{})})}><option value="">Choose {layer.type==='image'?'image source':'field'}</option>{(layer.type==='image'?
                    ['article_image','article_featured_image','article_thumbnail','article_original_image','pib_image','logo']:[...variables,'heading'])
                    .map(key=><option key={key} value={'{{'+key+'}}'}>{key.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())}</option>)}
                    {layer.type==='image'&&<option value="none">No image</option>}</select></label>
                  <label>Fallback<input className={field} value={layer.fallback||''} onChange={e=>updateLayer({fallback:e.target.value})}/></label>
                </>}
                <div className="grid grid-cols-3 gap-2">{[['x','Left',0,1080],['y','Top',0,1350],['w','Width',1,1080],['h','Height',1,1350],['rotation','Rotation',-360,360]].map(args=>numeric(...args))}{layer.type==='text'&&numeric('size','Font size',12,200)}</div>
                {layer.type==='image'&&<div className="grid grid-cols-2 gap-2">
                  <label>Fit<select className={field} value={layer.fit||'contain'} onChange={e=>updateLayer({fit:e.target.value})}>
                    <option value="contain">Contain</option><option value="cover">Crop to fill</option><option value="fill">Stretch</option></select></label>
                  <label>Opacity<input className={field} type="number" min="0" max="1" step="0.05" value={layer.opacity??1} onChange={e=>updateLayer({opacity:Number(e.target.value)})}/></label>
                  {numeric('radius','Corner radius',0,540)}
                </div>}
                {layer.type!=='image'&&<label>Color <input type="color" value={layer.color} onChange={e=>updateLayer({color:e.target.value})}/></label>}
                {layer.type==='text'&&<div className="grid grid-cols-2 gap-2">
                  <label>Alignment<select className={field} value={layer.align} onChange={e=>updateLayer({align:e.target.value})}>{['left','center','right'].map(v=><option key={v}>{v}</option>)}</select></label>
                  <label>Font family<select className={field} value={layer.font} onChange={e=>updateLayer({font:e.target.value})}><option value="sans-serif">Sans serif</option><option value="serif">Serif</option></select></label>
                  <label><input type="checkbox" checked={!!layer.bold} onChange={e=>updateLayer({bold:e.target.checked})}/> Bold</label>
                </div>}
              </>}
            </div>
          </div>
        </div>}
      </div>
      {onCompose&&<ManualTemplate packs={packs} library={library} onCompose={onCompose}/>}
    </fieldset>}
  </section>;
}
