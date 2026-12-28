import React,{useState,useEffect,useCallback,useRef} from 'react';
import {Link} from 'react-router-dom';
import {auth} from '../../config/firebase';
import { adminApiFetch } from '../../services/adminApiClient.js';
import {Edit,Eye,Trash2,Search,RefreshCw} from 'lucide-react';
import ContentAnalyticsPanel from '../../components/admin/ContentAnalyticsPanel.jsx';
import '../../blogger/styles/blogger.css';

export default function RecruitFetchX(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[message,setMessage]=useState('');
 const [tab,setTab]=useState('posts'),[kind,setKind]=useState('manual'),[page,setPage]=useState(0),[logs,setLogs]=useState(null);const seq=useRef(0),inflight=useRef(null);
 const [masterData,setMasterData]=useState(null),[masterPage,setMasterPage]=useState(0),[masterFilter,setMasterFilter]=useState('all'),[masterSearch,setMasterSearch]=useState('');
 const [canonicalStats,setCanonicalStats]=useState(null);
 const params=new URLSearchParams({view:tab,page:String(page),status:filter,search,kind}).toString();

 const request=async(body)=>{const user=auth.currentUser;if(!user)throw Error('Admin login required');const r=await adminApiFetch('/api/recruitfetchx'+(body?'':'?'+params),{method:body?'POST':'GET',headers:{Authorization:`Bearer ${await user.getIdToken()}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,cache:'no-store'},{module:'BloggerX'});const x=await r.json();if(!r.ok||!x.success)throw Error(x.error||'Request failed');return x;};

 const masterRequest=useCallback(async(path,options={})=>{
  const user=auth.currentUser;
  if(!user)throw Error('Admin login required');
  const token=await user.getIdToken();
  const r=await adminApiFetch('/api/blog-author'+path,{
   ...options,
   headers:{Authorization:`Bearer ${token}`,...(options.headers||{})},
   cache:'no-store'
  },{module:'Master Blogger'});
  const x=await r.json();
  if(!r.ok||!x.success)throw Error(x.error||'Request failed');
  return x;
 },[]);

 const loadMaster=useCallback(async()=>{
  try{
   const user=auth.currentUser;
   if(!user)throw Error('Admin login required');
   const token=await user.getIdToken();
   const q=new URLSearchParams({page:String(masterPage),status:masterFilter,search:masterSearch}).toString();
   const canonicalRequest=async()=>{
    try{
     const r=await adminApiFetch('/api/loggerx?action=admin_blog_canonical_stats',{
      headers:{Authorization:`Bearer ${token}`},
      cache:'no-store'
     },{module:'Master Blogger'});
     const x=await r.json();
     return r.ok&&x.success?x:null;
    }catch{return null;}
   };
   const [x,c]=await Promise.all([masterRequest('/api/admin/posts?'+q),canonicalRequest()]);
   setMasterData(x);
   setCanonicalStats(c);
   setError('');
  }catch(e){setError(e.message);}
 },[masterPage,masterFilter,masterSearch,masterRequest]);

 const load=useCallback(async()=>{
  if(tab==='master'){await loadMaster();return;}
  if(tab==='analytics')return;
  if(inflight.current===params)return;
  inflight.current=params;
  const id=++seq.current;
  try{
   const next=(await request()).data;
   if(id!==seq.current)return;
   if(tab==='logs')setLogs(next['run-logs']);else setData(next);
   setError('');
  }catch(e){if(id===seq.current)setError(e.message);}
  finally{if(id===seq.current)inflight.current=null;}
 },[params,tab,loadMaster]);

 useEffect(()=>{load();},[load]);

 const mutate=async(body)=>{setBusy(body.id||true);setError('');setMessage('');try{const x=await request(body);setMessage(x.queued?'Generation queued for the next Cloudflare scheduler tick.':'Saved successfully.');await load();}catch(e){setError(e.message);}finally{setBusy(false);}};

 const masterToggleStatus=async(p)=>{
  const nextStatus=p.status==='published'?'draft':'published';
  if(!window.confirm(`${nextStatus==='published'?'Publish':'Move to draft'} "${p.title}"?`))return;
  setBusy(p.id);setError('');setMessage('');
  try{
   const {post}=await masterRequest(`/api/post/id/${encodeURIComponent(p.id)}`);
   if(!post)throw Error('Post not found');
   await masterRequest(`/api/posts/${encodeURIComponent(p.id)}`,{
    method:'PUT',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({title:post.title,content:post.content,meta:post.meta||{},status:nextStatus})
   });
   setMessage(nextStatus==='published'?'Post published.':'Post moved to draft.');
   await loadMaster();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 };

 const masterDelete=async(p)=>{
  if(!window.confirm(`Permanently delete "${p.title}"?`))return;
  setBusy(p.id);setError('');setMessage('');
  try{
   await masterRequest(`/api/posts/${encodeURIComponent(p.id)}`,{method:'DELETE'});
   setMessage('Post deleted.');
   await loadMaster();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 };

 const posts=data?.posts?.data||[],settings=data?.health?.settings||{};
 const parse=v=>{try{return JSON.parse(v||'null')}catch{return null}};
 const pending=parse(settings.autoblogx_pending_job),job=parse(settings.autoblogx_job_state);
 const running=job?.status==='running'&&Date.now()-Date.parse(job.at)<16*60000;
 const [hours,setHours]=useState('6'),[batch,setBatch]=useState('1');
 useEffect(()=>{setHours(settings.sync_interval_hours||'6');setBatch(settings.autoblogx_batch_size||'1');},[settings.sync_interval_hours,settings.autoblogx_batch_size]);
 useEffect(()=>{const timer=setInterval(()=>{if(!document.hidden&&tab==='posts'&&!busy)load();},pending||running?5000:30000);return()=>clearInterval(timer);},[load,!!pending,!!running,tab,busy]);
 const ist=v=>v?new Date(v.includes('T')?v:v.replace(' ','T')+(v.endsWith('Z')?'':'Z')).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'';

 const visible=posts;const stats=data?.posts?.stats;const total=tab==='logs'?logs?.total:data?.posts?.total;
 const pager=<div className="flex justify-center gap-4 py-3"><button disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous</button><span>{page+1} / {Math.max(1,Math.ceil((total||0)/25))}</span><button disabled={(page+1)*25>=(total||0)} onClick={()=>setPage(p=>p+1)}>Next</button></div>;
 const action=(p,a)=>{if(window.confirm(`${a==='publish'?'Publish without automatic evidence review':a==='delete'?'Permanently delete':'Unpublish'} this blog?`))mutate({target:'post-action',id:p.id,action:a});};

 const tabBtn=(id,label)=><button key={id} type="button" onClick={()=>{setTab(id);setPage(0);setMasterPage(0);setError('');setMessage('');}} className={'rounded-lg border px-3 py-2 text-sm font-medium '+(tab===id?'border-green-700 bg-green-700 text-white':'border-gray-300 bg-white text-gray-700 hover:bg-gray-50')}>{label}</button>;

 return <section className="w-full min-w-0 space-y-4 text-gray-800">
 <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">BloggerX</h1><p className="text-sm text-gray-500">AutoBlogX, Master Blogger &amp; Blog Analytics</p></div>{tab!=='analytics'&&<button disabled={busy} onClick={load} className="border rounded-lg px-3 py-2 flex gap-2 items-center"><RefreshCw size={16}/> Refresh</button>}</header>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{message&&<p role="status" className="text-green-700">{message}</p>}
 <nav className="flex flex-wrap gap-2">{tabBtn('posts','AutoBlog')}{tabBtn('master','Master Blogger')}{tabBtn('analytics','Analytics')}{tabBtn('logs','Logs')}</nav>

 {tab==='analytics'?<ContentAnalyticsPanel kind="blog" itemLabel="Post"/>:
 tab==='master'?(
  !masterData?<div className="animate-pulse h-32 bg-gray-100 rounded"/>:<>
   <div className="grid grid-cols-2 md:grid-cols-5 gap-3">{[['Total Posts',masterData.stats?.total??'—'],['Published',masterData.stats?.published??'—'],['Drafts',masterData.stats?.drafts??'—'],['Canonical Views',canonicalStats?Number(canonicalStats.summary?.views??0).toLocaleString('en-IN'):'—'],['Legacy Raw Views',Number(masterData.stats?.legacyViews??masterData.stats?.totalViews??0).toLocaleString('en-IN')]].map(([k,v])=><div key={k} className="bg-white border rounded-xl p-4"><div className="text-2xl font-bold">{v}</div><div className="text-xs text-gray-500">{k}</div></div>)}</div>
   <p className="text-xs text-gray-500">Canonical Views use the same qualifying blog-view definition as BloggerX Analytics. Legacy Raw Views are the preserved historical counters and are not included in canonical metrics.</p>
   <div className="flex flex-wrap gap-2"><div className="flex flex-1 min-w-[200px] items-center gap-2 border rounded-lg px-2 bg-white"><Search size={16}/><input className="w-full min-w-0 py-2 outline-none" placeholder="Search title, slug, or blogger..." value={masterSearch} onChange={e=>{setMasterSearch(e.target.value);setMasterPage(0)}}/></div><select className="border rounded-lg px-3 py-2 bg-white" value={masterFilter} onChange={e=>{setMasterFilter(e.target.value);setMasterPage(0)}}><option value="all">All posts</option><option value="published">Published</option><option value="draft">Drafts</option><option value="scheduled">Scheduled</option></select></div>
   <div className="space-y-2">{(masterData.posts||[]).map(p=><div key={p.id} className="blog-dashboard-card"><div className="flex flex-wrap gap-2 text-xs text-gray-500"><span className={'font-semibold '+(p.status==='published'?'text-green-700':'text-amber-700')}>{p.status}</span><span>·</span><span>{p.authorName||p.authorEmail||p.authorId||'Unknown author'}</span>{p.authorEmail&&p.authorName&&<span>({p.authorEmail})</span>}<span>·</span><span>Canonical views: {canonicalStats?Number(canonicalStats.byId?.[p.id]?.views??0).toLocaleString('en-IN'):'—'}</span><span>·</span><span>Legacy raw: {Number(p.legacyViews??p.views??0).toLocaleString('en-IN')}</span>{p.updatedAt&&<span>· {ist(p.updatedAt)}</span>}</div><h3>{p.title}</h3><div className="blog-dashboard-actions flex flex-wrap gap-3"><Link title="Edit in Blog Editor" to={`/blog/edit/${p.id}?from=admin`}><Edit size={17}/> Edit</Link>{p.status==='published'&&<Link title="View blog" to={`/blog/${p.slug}`}><Eye size={17}/> View</Link>}<button disabled={busy===p.id} onClick={()=>masterToggleStatus(p)}>{p.status==='published'?'Move to Draft':'Publish'}</button><button disabled={busy===p.id} onClick={()=>masterDelete(p)} title="Delete" className="text-red-700"><Trash2 size={17}/> Delete</button></div></div>)}</div>
   {!(masterData.posts||[]).length&&<p className="text-center text-gray-500 py-8">No matching blogger posts.</p>}
   <div className="flex justify-center gap-4 py-3"><button disabled={!masterPage} onClick={()=>setMasterPage(p=>p-1)}>Previous</button><span>{masterPage+1} / {Math.max(1,Math.ceil((masterData.total||0)/25))}</span><button disabled={(masterPage+1)*25>=(masterData.total||0)} onClick={()=>setMasterPage(p=>p+1)}>Next</button></div>
  </>
 ):
 tab==='logs'?<><select value={kind} onChange={e=>{setKind(e.target.value);setPage(0)}}><option value="manual">Manual logs</option><option value="automation">Automation logs</option><option value="legacy">Unclassified history</option><option value="all">All logs</option></select>{logs?(logs.data||[]).map((r,i)=><p key={i} className="text-xs break-words py-2">{ist(r.created_at)} IST · {r.status} · {r.message}</p>):<div className="animate-pulse h-24 bg-gray-100 rounded"/>}{pager}</>:!data?<div className="animate-pulse h-32 bg-gray-100 rounded"/>:<>{(pending||job)&&<div className="border rounded-lg p-3 text-sm"><strong>{pending?'Queued — waiting for scheduler':running?job.phase:job?.status==='running'?'Interrupted or expired — check activity log':job?.status}</strong><div>{ist(pending?.at||job?.at)} IST</div>{!pending&&!running&&job?.result&&<p className="break-words">{JSON.stringify(job.result)}</p>}</div>}<div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[['Total Posts',stats?.total??'—'],['Published',stats?.published??'—'],['Drafts',stats?.drafts??'—'],['Legacy Raw Views (AutoBlog)',Number(stats?.views??0).toLocaleString('en-IN')]].map(([k,v])=><div key={k} className="bg-white border rounded-xl p-4"><div className="text-2xl font-bold">{v}</div><div className="text-xs text-gray-500">{k}</div></div>)}</div>
 <div className="flex flex-wrap gap-2">{[['run-now','Research & Generate Blogs'],['generate-now','Generate Pending Blog'],['research-now','Research Notifications']].map(([target,label])=><button key={target} disabled={busy||!!pending||running||settings.engine_enabled!=='true'||settings.auto_blog!=='true'} onClick={()=>mutate({target})} className="bg-green-600 disabled:opacity-50 text-white rounded-lg px-3 py-2 text-sm">{label}</button>)}</div>
 <details className="border rounded-lg p-3"><summary className="cursor-pointer">Automation settings · {settings.engine_enabled==='true'?'ON':'OFF'}</summary><div className="space-y-2 mt-3">{[['control','engine_enabled','Automatic research'],['blog-control','auto_blog','Automatic blog generation'],['publish-control','auto_publish','Automatic publishing'],['publish-all-control','auto_publish_all','Publish generated drafts even without independent verification']].map(([target,key,label])=><label key={key} className="flex gap-2"><input type="checkbox" disabled={busy} checked={settings[key]==='true'} onChange={e=>{const enabled=e.target.checked;if(target==='publish-all-control'&&enabled&&!window.confirm('Automatically publish generated drafts even if facts are not independently verified? Incorrect exam information may go live.'))return;mutate({target,enabled});}}/>{label}</label>)}<div className="border-t pt-3 space-y-2"><label className="block">Automatic research interval <select className="border rounded p-2 ml-2" value={hours} onChange={e=>setHours(e.target.value)}>{[0.5,1,2,3,6,12,24].map(n=><option key={n} value={n}>{n===0.5?'30 minutes':n+' hours'}</option>)}</select></label><label className="block">Maximum blogs per cycle <select className="border rounded p-2 ml-2" value={batch} onChange={e=>setBatch(e.target.value)}>{[1,3,5,10].map(n=><option key={n}>{n}</option>)}</select></label><button disabled={busy} className="border rounded px-3 py-2" onClick={()=>mutate({target:'schedule-control',hours:Number(hours),batch:Number(batch)})}>Save schedule</button><p className="text-xs text-gray-500">Requires Cloudflare cron every 5 minutes. Manual jobs bypass the research interval.</p></div></div></details>
 <div className="flex gap-2"><div className="flex flex-1 min-w-0 items-center gap-2 border rounded-lg px-2"><Search size={16}/><input className="w-full min-w-0 py-2 outline-none" placeholder="Search blogs..." value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/></div><select className="border rounded-lg px-2" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}><option value="all">All blogs</option><option value="published">Published</option><option value="draft">Drafts</option></select></div>
 <div className="space-y-2">{visible.map(p=><div key={p.id} className="blog-dashboard-card"><div className="flex flex-wrap gap-2 text-xs text-gray-500"><span>{p.status}</span><span>{p.created_at?new Date(p.created_at.replace(' ','T')).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'}):''}</span></div><h3>{p.title}</h3><div className="blog-dashboard-actions flex flex-wrap gap-3"><Link title="Edit" to={`/blog/edit/${p.id}?from=admin`}><Edit size={17}/> Edit</Link><Link title={p.status==='published'?'View blog':'Open draft in editor'} to={p.status==='published'?`/blog/${p.slug}`:`/blog/edit/${p.id}?from=admin`}><Eye size={17}/> {p.status==='published'?'View':'Preview in editor'}</Link><button disabled={busy===p.id} onClick={()=>action(p,p.status==='published'?'unpublish':'publish')}>{p.status==='published'?'Unpublish':'Publish Now'}</button><button disabled={busy===p.id} onClick={()=>action(p,'delete')} title="Delete"><Trash2 size={17}/></button></div></div>)}</div>{!visible.length&&<p className="text-center text-gray-500 py-8">No matching blogs.</p>}
 {pager}</>}
 </section>;
}
