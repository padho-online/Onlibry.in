import React,{useState,useEffect,useRef} from 'react';
import {Trash2} from 'lucide-react';
import './PostCentricX.css';
import {auth} from '../../config/firebase';
import {adminApiFetch} from '../../services/adminApiClient.js';
import {detectRequest} from '../../services/autoDetectService';
import CurrentAffairsModeX from './CurrentAffairsModeX';
const base='/api/instagram-autorender';
async function request(path,body){const token=await auth.currentUser.getIdToken();const r=await adminApiFetch(path,{cache:'no-store',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})},{module:'InstaPublishX'});const j=await r.json().catch(()=>null);if(!r.ok||!j)throw Error(j?.error||`HTTP ${r.status}`);return j.data;}
const endpoint=k=>k==='queue'?'/api/instagram-scheduler':k==='render'?base:base+'?action='+k;
const ist=t=>t?new Date(t+19800000).toISOString().slice(0,16):'';
const button='pc-button px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium text-sm hover:bg-slate-100 active:scale-[.98] disabled:opacity-40 disabled:cursor-not-allowed transition';
const primary=button+' !bg-slate-900 !text-white !border-slate-900';
const field='pc-field w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-900';
function Editor({r,p,i,run,busy}){const [caption,setCaption]=useState(p.caption),[time,setTime]=useState(ist(p.suggestedAt));const item={id:r.id,part:i,stamp:r.stamp,revision:r.revision};const dirty=caption!==p.caption||time!==ist(p.suggestedAt),locked=['blocked','published'].includes(p.status);return <div className="space-y-3"><div className="flex justify-between"><strong>Part {i+1} · {p.status}</strong><span>{p.status==='approved'&&p.decision?.automatic?'System approval':''}</span></div><textarea className={field} rows={7} value={caption} maxLength={2200} disabled={locked||busy} onChange={e=>setCaption(e.target.value)}/><div className="text-xs text-slate-500">{caption.length}/2200 characters</div><label className="block text-sm">Publishing time (IST) — blank = automatic<input className={field} type="datetime-local" value={time} disabled={locked||busy} onChange={e=>setTime(e.target.value)}/></label><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||locked||!dirty||!caption.trim()} onClick={()=>run('approval',{action:'edit',items:[{...item,caption,suggestedAt:time?Date.parse(time+'+05:30'):0}]},'Changes saved')}>Save edits</button>{['approve','reject','revoke'].map(a=><button key={a} className={button} disabled={busy||locked||dirty} onClick={()=>{if(confirm(`${a} this part?`))run('approval',{action:a,items:[item]},`Post ${a==='revoke'?'approval revoked':a+'d'}`)}}>{a}</button>)}</div>{dirty&&<p className="text-amber-700 text-sm">Save changes before approval.</p>}</div>}
function SourceOverride({r,work,busy}){const [mode,setMode]=useState('upload'),[url,setUrl]=useState(''),[file,setFile]=useState(null);async function save(remove=false){await work(remove?'Original source restored':'Replacement saved; rendering queued',async()=>{let body={action:'source-override',id:r.id,mode:remove?'remove':mode};if(!remove){if(mode==='upload'){if(!file||file.size>2500000)throw Error('Choose a document up to 2.5 MB');const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('File read failed'));reader.readAsDataURL(file);});body={...body,name:file.name,base64};}else body.url=url.trim();}await request(base,body);});}return <section className="border rounded-lg p-3 space-y-2"><strong>Replacement document</strong><p className="text-xs text-slate-600">Original notice stays unchanged. Rendering resumes according to automation settings.</p>{r.renderOverride&&<p className="text-xs break-all">Current replacement: {r.renderOverride.name||r.renderOverride.url}</p>}<select className={field} value={mode} onChange={e=>setMode(e.target.value)} disabled={busy}><option value="upload">Upload file</option><option value="link">Direct document URL</option><option value="drive">Google Drive link</option></select>{mode==='upload'?<><input className={field} type="file" accept=".pdf,.docx,.zip,.jpg,.jpeg,.png,.webp" disabled={busy} onChange={e=>setFile(e.target.files?.[0]||null)}/><p className="text-xs">PDF, DOCX, ZIP, JPG, PNG or WEBP · 2.5 MB maximum. Larger files: use a link within remote limits.</p></>:<input className={field} type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://..." disabled={busy}/>}<div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||(mode==='upload'?!file:!url.trim())} onClick={()=>{if(confirm('Replace rendering source and reset partial slides?'))save();}}>Save &amp; queue rendering</button>{r.renderOverride&&<button className={button} disabled={busy} onClick={()=>{if(confirm('Restore original document source?'))save(true);}}>Remove replacement</button>}</div></section>}
function PublishedLinks({post}){
  const links=new Map();
  for(const item of [...(post.publishedParts||[]),...(post.jobs||[])]){
    const part=item.part??item.approvalLink?.part??0;
    const facebook=item.facebookUrl||item.platforms?.facebook?.permalink;
    if(/^https:\/\/www\.instagram\.com\/(p|reel|tv)\/[\w-]+\/?$/.test(item.permalink||''))
      links.set(item.permalink,{part,platform:'Instagram'});
    if(/^https:\/\/www\.facebook\.com\/\d{5,30}(?:_\d{5,30})?$/.test(facebook||''))
      links.set(facebook,{part,platform:'Facebook'});
  }
  return [...links].sort((a,b)=>a[1].part-b[1].part).map(([href,{part,platform}])=>
    <a key={href} className={button} href={href} target="_blank" rel="noopener noreferrer">
      {links.size===1?'Open '+platform+' post':'Open '+platform+' part '+(part+1)}
    </a>);
}
function protectedPost(post){
  return !post||post.status==='published'||post.renderDisposition==='published'||post.publishedParts?.length||
    post.combined||post.statuses?.includes('published')||post.jobs?.some(job=>
      ['scheduled','processing','publishing','published','partially-published'].includes(job.status)||
      (job.status==='draft'&&job.scheduledAt>0)||job.mediaId||job.permalink||
      Object.values(job.platforms||{}).some(platform=>platform.id||platform.permalink||platform.status==='published'));
}
function canRemovePost(post){
  return !protectedPost(post)&&!post.jobs?.some(job=>job.status==='uncertain'||
    Object.values(job.platforms||{}).some(platform=>['publishing','uncertain'].includes(platform.status)));
}
function PostCard({r,open,remove,busy}){const parts=r.renderParts||[],links=r.publishedParts||[],count=parts.length?parts.reduce((n,p)=>n+p.length,0):(r.slideCount??links.reduce((n,p)=>n+p.slideCount,0)),total=r.combined&&r.kind==='currentaffairs-combined'?1:parts.length||links.length;const rendered=r.renderStatus==='rendered',composed=rendered&&(!!r.a||links.length>0||r.kind==='currentaffairs-combined'),approved=links.length||(total>0?r.statuses.filter((s,i)=>['approved','ready','scheduled','processing','publishing','published'].includes(s)||(s==='draft'&&r.jobs.some(j=>j.approvalLink?.part===i))).length:0),published=links.length||r.statuses.filter(s=>s==='published').length;const progress=[1,rendered?1:0,composed?1:0,total?approved/total:0,total?published/total:0];const labels=['Detect','Render','Compose','Approve','Publish'];return <article className="pc-post"><div className="pc-post-head"><div className="pc-kind" aria-hidden="true">{r.kind==='exam'?'▱':'▤'}</div><div className="pc-post-info"><div className="pc-meta">{r.kind==='exam'?'University':r.kind==='currentaffairs-combined'?'Combined Current Affairs':r.kind==='currentaffairs'?'Current Affairs':'Blog'} · {total} {total===1?'part':'parts'} · {count} slides</div><strong title={r.title}>{r.title}</strong><span className={'pc-status '+r.status}>{({review:'Ready for review',published:'Published',scheduled:'Scheduled',attention:'Needs attention',render:'Awaiting rendering',compose:'Awaiting composition',archived:'Archived'})[r.status]||r.status}</span></div></div><div className="pc-progress" aria-label="Publishing pipeline">{labels.map((label,i)=><div key={label}><div className="pc-track" role="progressbar" aria-label={label} aria-valuenow={Math.round(progress[i]*100)} aria-valuemin={0} aria-valuemax={100}><span style={{width:`${progress[i]*100}%`}}/></div><small>{label}{i>=3&&total>1?` ${i===3?approved:published}/${total}`:''}</small></div>)}</div><div className="pc-post-footer flex items-center gap-2"><PublishedLinks post={r}/>{r&&<button type="button" className={button+' text-red-700 hover:text-red-800 hover:bg-red-50 flex items-center gap-1.5'} disabled={!!busy} title="Permanently delete post" onClick={(e)=>{e.stopPropagation();remove(r);}}><Trash2 size={13}/><span>Delete permanently</span></button>}<button className="pc-open" onClick={open}>{r.status==='review'?'Review post':'View post'} <span aria-hidden="true">›</span></button></div></article>}
export default function PostCentricX(){const [data,setData]=useState(null),[busy,setBusy]=useState(''),[notice,setNotice]=useState(null),[tab,setTab]=useState('Posts'),[filter,setFilter]=useState('active'),[search,setSearch]=useState(''),[page,setPage]=useState(0),[selected,setSelected]=useState(null),[part,setPart]=useState(0),[slide,setSlide]=useState(0),[cfg,setCfg]=useState(null);
  const [visible,setVisible]=useState(null);
  const [loadingPage,setLoadingPage]=useState(false);
  const [revision,setRevision]=useState(0);
  const pending=useRef(new Map());
  const refreshList=useRef(false);
  const [query,setQuery]=useState(search);
  useEffect(()=>{
    const timer=setTimeout(()=>setQuery(search),180);
    return ()=>clearTimeout(timer);
  },[search]);
  async function refresh(){
    pending.current.clear();
    refreshList.current=true;
    setRevision(value=>value+1);
  }
  useEffect(()=>{
    let active=true;
    async function load(){
      const list=tab==='Posts'||tab==='Published history';
      const params=new URLSearchParams({action:'posts-page',tab,filter,search:query,page:String(page)});
      if(list&&refreshList.current){params.set('fresh','1');refreshList.current=false;}
      const url=list?base+'?'+params:tab==='Automation settings'?base+'?action=dashboard-settings':endpoint('queue');
      const key=revision+' '+url;
      let task=pending.current.get(key);
      if(!task){
        task=request(url).finally(()=>{if(pending.current.get(key)===task)pending.current.delete(key);});
        pending.current.set(key,task);
      }
      setLoadingPage(true);
      const result=await task;
      if(!active)return;
      if(list){
        if(result.page!==page)setPage(result.page);
        setVisible({...result,posts:result.items,tab,search:query,filter});
        window.dispatchEvent(new CustomEvent('onlibry-instapublish-attention', {detail:result.counts.attention}));
        setData(previous=>({...previous,render:{environment:result.environment},counts:result.counts}));
      }else if(tab==='Automation settings'){
        setCfg({...result,savedFacebook:result.facebook});
      }else{
        setData(previous=>({...previous,queue:result}));
      }
      setLoadingPage(false);
    }
    load().catch(error=>{
      if(active){setNotice({error:true,text:error.message});setLoadingPage(false);}
    });
    return ()=>{active=false;};
  },[tab,filter,query,page,revision]);
async function work(label,fn){setBusy(label);setNotice(null);try{const result=await fn();const message=typeof result==='string'?result:label;try{await refresh();setNotice({text:message});}catch(e){setNotice({error:true,text:`${label}; refresh failed: ${e.message}`});}}catch(e){setNotice({error:true,text:e.message});}finally{setBusy('');}}const run=(k,b,label)=>work(label,()=>request(endpoint(k),b));useEffect(()=>{if(!notice||notice.error)return;const timer=setTimeout(()=>setNotice(null),3500);return ()=>clearTimeout(timer);},[notice]);const posts = visible?.posts || [];
const sameView=visible?.tab===tab && visible?.filter===filter && visible?.search===query;
const filtered = sameView ? visible.items : [];
const r=posts.find(x=>x.id===selected),urls=r?.renderParts?.[part]||[],p=r?.a?.parts[part];
const canDeletePost=canRemovePost(r);
function removePublished(post){
  if(!confirm('Permanently delete this Onlibry record, cancel pending jobs and remove unused media? Published social posts will remain online. Active or uncertain publication must be resolved first.'))return;
  const combined=post.kind==='currentaffairs-combined';
  const confirmHistory=()=>confirm('Check Instagram and Facebook for this part. Delete its Onlibry record after checking both platforms?');
  let confirmedUncertain=post.jobs.some(job=>job.status==='uncertain'||
    Object.values(job.platforms||{}).some(platform=>platform.status==='uncertain'));
  if(confirmedUncertain&&!confirmHistory())return;
  work('Onlibry publishing record permanently deleted',async()=>{
    for(let attempt=0;attempt<10;attempt++){
      let result;
      try {
        result=await request(endpoint('delete-published-record'),{id:post.id,confirmedInternalDeletion:true,
          allStatuses:true,combined,confirmedUncertain});
      } catch(error) {
        if(confirmedUncertain||!error.message.includes('checked Instagram and Facebook history')||!confirmHistory())throw error;
        confirmedUncertain=true;
        continue;
      }
      if(result.deleted){setSelected(null);return;}
      if(!result.stopping)throw Error('Deletion did not complete');
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
    throw Error('Rendering is stopping. Select Delete permanently again after it finishes.');
  });
}
function removePost(post){
  if(!canRemovePost(post)){removePublished(post);return;}
  if(!confirm('Permanently delete this post and its unpublished drafts, approvals and generated slides? This cannot be undone.'))return;
  work('Post permanently deleted',async()=>{
    for(let attempt=0;attempt<10;attempt++){
      const result=await request(endpoint('delete-post'),{id:post.id});
      if(result.deleted){
        setSelected(current=>current===post.id?null:current);
        return;
      }
      if(!result.stopping)throw Error('Deletion did not complete');
      setBusy('Stopping rendering before deletion');
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
    throw Error('Rendering is stopping. Select Delete permanently again after it finishes.');
  });
}
function reconcilePost(post){
  if(!confirm('Check the Instagram account and Facebook Page for every part of this post. Confirm only if you verified that neither platform published it.'))return;
  run('reconcile-post',{id:post.id,confirmedUnpublished:true},'Publication reconciled. The post can now be deleted.');
}
const change=(k,v)=>setCfg(c=>({...c,[k]:v}));return <div className="pc-dashboard space-y-3 min-w-0"><header className="flex flex-wrap justify-between items-center gap-3"><div><p className="text-xs uppercase tracking-widest text-slate-500">Onlibry / Social studio</p><h1 className="text-2xl font-bold">InstaPublishX <span className="text-sm text-slate-500">V6.1</span></h1><p className="text-sm text-slate-500">{data?.render?.environment||'Connecting'} · Post-centric workspace</p></div><button className={button} disabled={!!busy} onClick={()=>work('Dashboard refreshed',async()=>{})}>Refresh</button></header>{(busy||notice)&&<div role="status" className={'pc-toast '+(busy?'bg-white':notice.error?'bg-red-50 text-red-800':'bg-emerald-50 text-emerald-800')}>{busy?'Working… '+busy:notice.text}</div>}<nav className="flex gap-2 flex-wrap">{['Posts','Published history','Automation settings','Queue & activity'].map(t=><button className={tab===t?primary:button} key={t} onClick={()=>{setTab(t);setFilter(t==='Published history'?'published':'active');setPage(0);setSelected(null)}}>{t}</button>)}</nav>{['Posts','Published history'].includes(tab)&&<><p className="text-xs text-slate-500">Counts include all detected posts in this environment.</p><div className="pc-metrics">{(tab==='Published history'?['published']:['active','review','scheduled','attention','archived']).map(s=><button key={s} className={"pc-metric "+s+(filter===s?" selected":"")} aria-pressed={filter===s} onClick={()=>{setFilter(s);setPage(0);setSelected(null)}}><div className="capitalize text-sm text-slate-500">{s==='all'?'Total posts':s==='review'?'Review':s==='attention'?'Need Attention':s}</div><strong className="text-2xl">{data?.counts?.[s]??'?'}</strong></button>)}</div><div className="pc-tabs">{(tab==='Published history'?['published']:['all','review','scheduled','attention','render','compose','archived']).map(s=><button key={s} className={filter===s?'selected':''} onClick={()=>{setFilter(s);setPage(0);setSelected(null)}}>{({all:'All posts',attention:'Needs attention',render:'Rendering',compose:'Composition'})[s]||s}</button>)}</div><div className="pc-search"><input className={field} placeholder="Search posts…" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/><button className={button} onClick={()=>{setSearch('');setFilter('all');setPage(0);setSelected(null)}}>Reset</button></div>{r?<article className="bg-white rounded-xl border p-4 space-y-4"><button className={button} onClick={()=>setSelected(null)}>← Back to posts</button><h2 className="text-xl font-bold">{r.title}</h2><PublishedLinks post={r}/><p className="text-sm">{r.kind==='currentaffairs-combined'?'Combined Current Affairs':r.kind} · {r.status}</p>{r.kind==='currentaffairs-combined'&&<p className="whitespace-pre-line text-sm">{r.jobs[0]?.caption}</p>}{r.renderError&&<p className="text-red-700">{r.renderError}</p>}{r.kind==='exam'&&!r.jobs.length&&! ['published','archived','scheduled'].includes(r.status)&&r.renderStatus!=='rendered'&&(r.status==='attention'||r.renderOverride)&&<SourceOverride key={r.id} r={r} work={work} busy={!!busy}/>}<div className="flex flex-wrap gap-2">{(r.renderParts||[]).map((_,i)=><button key={i} className={part===i?primary:button} onClick={()=>{setPart(i);setSlide(0)}}>Part {i+1} · {r.statuses[i]}</button>)}</div>{r.status!=='published'&&urls.length>0&&<div className="bg-slate-100 rounded-xl p-3 text-center"><a href={urls[Math.min(slide,urls.length-1)]} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" className="mx-auto max-h-96 max-w-full object-contain" src={urls[Math.min(slide,urls.length-1)]} alt="Carousel preview"/></a><div className="flex justify-center items-center gap-3 mt-2"><button className={button} disabled={!slide} onClick={()=>setSlide(slide-1)}>Previous</button><span>{Math.min(slide+1,urls.length)} / {urls.length}</span><button className={button} disabled={slide>=urls.length-1} onClick={()=>setSlide(slide+1)}>Next</button>{r.renderStatus==='rendered'&&!['published','archived'].includes(r.status)&&<button type="button" className={button} disabled={!!busy||urls.length<=1||['blocked','published'].includes(p?.status)||!!r.jobs.length} onClick={()=>{const index=Math.min(slide,urls.length-1);if(confirm('Delete image '+(index+1)+' from this pending carousel?'))run('approval',{action:'delete-carousel-image',items:[{id:r.id,part,stamp:r.a?.stamp,revision:r.a?.revision??r.approvalRevision??0,index,url:urls[index]}]},'Carousel image removed');}}>Delete Image</button>}</div></div>}{p&&<Editor key={`${r.id}:${part}:${r.a.stamp}:${r.a.revision}`} {...{r:r.a,p,i:part,run,busy:!!busy}}/>}<div className="flex flex-wrap gap-2">{r.kind!=='currentaffairs-combined'&&!['published','archived','scheduled'].includes(r.status)&&!r.jobs.length&&<><button className={button} disabled={!!busy||r.renderStatus==='rendered'} onClick={()=>run('render',{action:'render',id:r.id},'Render request completed')}>Render / retry</button>{r.c&&<button className={button} disabled={!!busy} onClick={()=>{if(confirm('Generate or replace captions?'))run('compose',{action:'compose-generate',id:r.id,version:r.c.version,revision:r.c.revision},'Captions generated')}}>Generate captions</button>}<button className={button} disabled={!!busy} onClick={()=>{if(confirm('Reset rendered slides?'))run('render',{action:'reset',id:r.id},'Rendering reset')}}>Reset media</button></>}{r.t.filter(t=>t.part===part&&['ready','retryable'].includes(t.status)).map(t=><button key={t.part} className={primary} disabled={!!busy} onClick={()=>{if(confirm('Transfer approved part to queue?'))run('autopublish',{action:'transfer',id:r.id,part:t.part,stamp:t.stamp},'Transferred to queue')}}>Transfer approved</button>)}{r.kind!=='currentaffairs-combined'&&!r.jobs.length&&<button className={button} disabled={!!busy} onClick={()=>{if(confirm('Change archive status?'))run('render',{action:r.status==='archived'?'restore':'archive',id:r.id},'Archive status updated')}}>{r.status==='archived'?'Restore':'Archive'}</button>}{!protectedPost(r)&&(r.status==='attention'||!canDeletePost||notice?.text?.includes('Publication outcome is uncertain'))&&<button className={button} disabled={!!busy} onClick={()=>reconcilePost(r)}>Reconcile unpublished</button>}{r&&<button type="button" className={button+' text-red-700 hover:text-red-800 hover:bg-red-50 flex items-center gap-1.5'} disabled={!!busy} onClick={()=>removePost(r)}><Trash2 size={14}/><span>Delete permanently</span></button>}</div>{r.jobs.map(j=><div key={j.id} className="border rounded-lg p-3"><b>{j.status}</b>{j.platforms&&<div className="flex flex-wrap gap-2 text-xs">{Object.entries(j.platforms).map(([platform,details])=><span className="capitalize" key={platform}>{platform} · {details.status}{details.permalink&&<a className="ml-1 underline" href={details.permalink} target="_blank" rel="noreferrer">View post</a>}{details.error&&<span className="ml-1 text-red-700">{details.error}</span>}</span>)}</div>}{r.kind==='currentaffairs-combined'&&j.status==='published'&&urls.length>0&&(!j.platforms?.facebook||j.platforms.facebook.status==='skipped')&&<button className={button} disabled={!!busy} onClick={()=>{if(confirm('Publish this part to Facebook?'))run('queue',{action:'retry-facebook',id:j.id},'Facebook follow-up queued');}}>Publish to Facebook</button>}{['failed','cancelled','blocked'].includes(j.status)&&j.platforms?.instagram?.status==='published'&&['failed','blocked','uncertain'].includes(j.platforms?.facebook?.status)&&<button className={button} disabled={!!busy} onClick={()=>run('queue',{action:'retry-facebook',id:j.id},'Facebook follow-up queued')}>{j.platforms.facebook.status==='uncertain'?'Check Facebook history':'Retry Facebook'}</button>}{['failed','cancelled','blocked'].includes(j.status)&&j.platforms?.facebook?.status==='published'&&['failed','blocked','uncertain'].includes(j.platforms?.instagram?.status)&&<button className={button} disabled={!!busy} onClick={()=>{if(j.platforms.instagram.status==='uncertain'&&!confirm('Check Instagram first. Retry only if this post is not on Instagram?'))return;run('queue',{action:'retry-instagram',id:j.id,confirmedUncertain:true},'Instagram retry queued');}}>{j.platforms.instagram.status==='uncertain'?'Retry Instagram (check first)':'Retry Instagram'}</button>} · {j.scheduledAt?ist(j.scheduledAt):'Draft'} IST {j.error&&<p className="text-red-700">{j.error}</p>}{['scheduled','draft','failed'].includes(j.status)&&<button className={button} disabled={!!busy} onClick={()=>{if(confirm('Cancel queue job?'))run('queue',{action:'cancel',id:j.id},'Job cancelled')}}>Cancel job</button>}</div>)}</article>:<><div className="space-y-2">{filtered.map(r=><PostCard remove={removePost} busy={busy} key={r.id} r={r} open={()=>{setSelected(r.id);setPart(0);setSlide(0)}}/>)}{loadingPage&&<p role="status">Loading posts?</p>}{!loadingPage&&visible&&!filtered.length&&<p className="p-8 text-center text-slate-500">No matching posts.</p>}</div><div className="flex justify-between"><button className={button} disabled={loadingPage||!page} onClick={()=>setPage(page-1)}>Previous</button><span>Page {(visible?.page??page)+1}</span><button className={button} disabled={loadingPage||!visible?.hasNext} onClick={()=>setPage(page+1)}>Next</button></div></>}</>}{tab==='Automation settings'&&cfg&&<div className="bg-white border rounded-xl p-4 space-y-4"><h2 className="font-bold text-lg">Automation control center</h2><p className="text-sm text-slate-600">When enabled, only newly added content will be detected. Content added while detection was disabled will not be imported automatically.</p>{[['enabled','Automatic content detection'],['exam','University notices'],['blog','Published blogs'],['currentaffairs','Published current affairs'],['render','Automatic rendering'],['compose','Automatic composition'],['auto','Automatic approval'],['transfer','Automatic queue transfer'],['instagram','Instagram publishing'],['facebook','Facebook publishing']].map(([k,l])=><label key={k} className="flex items-center justify-between gap-3 border-b py-3"><span>{l}{cfg.activation?.[k]&&<small className="block text-slate-600">Activated {new Date(cfg.activation[k]).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</small>}</span><input type="checkbox" className="accent-emerald-700 w-5 h-5" checked={!!cfg[k]} disabled={!!busy} onChange={e=>change(k,e.target.checked)}/></label>)}<label>Detection interval<select className={field} value={cfg.interval} onChange={e=>change('interval',Number(e.target.value))}>{[5,15,30,60].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label><label>Automatic publishing gap<select className={field} value={cfg.gap} onChange={e=>change('gap',Number(e.target.value))}>{[0,1,5,15,30,60].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label><label>Daily automatic publishing limit (parts)<input className={field} type="number" min={1} max={50} value={cfg.limit} onChange={e=>change('limit',Number(e.target.value))}/></label><p className="text-sm text-slate-600">{cfg.enabled&&cfg.render&&cfg.compose&&cfg.auto&&cfg.transfer?'Fully automatic for enabled sources':'Custom / manual workflow'}. Existing manually reviewed posts are excluded from automatic approval. Turning automation off does not cancel scheduled jobs.</p><button className={primary} disabled={!!busy} onClick={()=>{if(cfg.auto&&!confirm('Enable system approval of eligible posts, including existing untouched posts? Production may publish publicly.'))return;work('Settings saved',async()=>{if(cfg.facebook&&!cfg.savedFacebook)await request(endpoint('autopublish'),{action:'check-facebook'});await request(endpoint('autoapproval'),{enabled:false,gap:cfg.gap,limit:cfg.limit});await detectRequest({action:'configure',enabled:cfg.enabled,exam:cfg.exam,blog:cfg.blog,currentaffairs:!!cfg.currentaffairs,interval:cfg.interval});await request(endpoint('autopublish'),{action:'configure',enabled:cfg.transfer,instagram:!!cfg.instagram,facebook:!!cfg.facebook});await request(base,{action:'configure',enabled:cfg.render});await request(endpoint('compose'),{action:'compose-configure',enabled:cfg.compose});await request(endpoint('autoapproval'),{enabled:cfg.auto,gap:cfg.gap,limit:cfg.limit});});}}>Save settings</button> <button type="button" className={button} disabled={!!busy} onClick={()=>run('autopublish',{action:'check-facebook'},'Facebook Page connection verified')}>Verify Facebook connection</button>{['exam','blog','currentaffairs'].map(kind=><button key={kind} className={button} disabled={!!busy} onClick={()=>work('Scan completed',async()=>{const result=await detectRequest({action:'scan',kind});if(result?.queued)return 'Combined batch queued for '+result.day+' (IST)';if(result?.skipped)return 'Scan skipped. A scan for this source is already running.';return result ? 'Scan completed. '+result.added+' new posts detected today (IST).' : undefined;})}>Scan {kind==='currentaffairs'?'current affairs':kind} now</button>)}<CurrentAffairsModeX refreshKey={revision}/></div>}{tab==='Queue & activity'&&<div className="space-y-2">{(data?.queue||[]).map(j=><article key={j.id} className="bg-white border rounded-xl p-3"><strong className="capitalize">{j.status}</strong><p className="text-sm line-clamp-2">{j.caption}</p><p className="text-xs">{j.scheduledAt?ist(j.scheduledAt):'Draft'} IST</p>{j.error&&<p className="text-red-700">{j.error}</p>}{['draft','scheduled','failed'].includes(j.status)&&<button className={button} disabled={!!busy} onClick={()=>{if(confirm('Cancel job?'))run('queue',{action:'cancel',id:j.id},'Job cancelled')}}>Cancel</button>}</article>)}</div>}</div>}
