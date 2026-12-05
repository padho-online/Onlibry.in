import React, {useState} from 'react';
import PostCentricX from './PostCentricX';
import AutoDetectX from './AutoDetectX';
import AutoRenderX from './AutoRenderX';
import AutoComposeX from './AutoComposeX';
import ApprovalX from './ApprovalX';
import AutoPublishX from './AutoPublishX';
import SchedulerX from './SchedulerX';
import BlogCarouselGenerator from './BlogCarouselGenerator';
import CurrentAffairsCarousel from './CurrentAffairsCarousel';
import CarouselGenerator from './CarouselGenerator';
import {instagramRequest as api} from '../../services/instagramService';
import {getExamUpdates, examDetailUrl, confirmedPublished} from '../../services/examFetchService';
import {getAllBlogPosts} from '../../blogger/services/blogService';
const btn='px-3 py-2 rounded bg-green-700 text-white disabled:opacity-50';
const field='w-full border rounded p-2';
export default function InstaPublishX(){
 const [studio,setStudio]=useState('posts');
 const [account,setAccount]=useState(null),[history,setHistory]=useState([]),[sources,setSources]=useState([]),[urls,setUrls]=useState(''),[caption,setCaption]=useState(''),[ready,setReady]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [cax,setCax]=useState(null);
 const [blog,setBlog]=useState(null),[blogBusy,setBlogBusy]=useState(false);
 const [notice,setNotice]=useState(null),[filter,setFilter]=useState(''),[sourceKey,setSourceKey]=useState('');
 const [university,setUniversity]=useState(''),[days,setDays]=useState('7'),[page,setPage]=useState(0);
 const today=new Date(new Date().toLocaleString('en-US',{timeZone:'Asia/Kolkata'}));today.setHours(0,0,0,0);
 const dateKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
 const cutoff=new Date(today);cutoff.setDate(cutoff.getDate()-Math.max(0,Number(days)-1));
 const filtered=sources.filter(s=>[s.title,s.university,s.courses].join(' ').toLowerCase().includes(filter.toLowerCase())&&(!university||s.university===university)&&(!s.id||days==='all'||(days==='unknown'?!confirmedPublished(s):confirmedPublished(s)>=dateKey(cutoff)&&confirmedPublished(s)<=dateKey(today))));
 const pages=Math.max(1,Math.ceil(filtered.length/20)),current=Math.min(page,pages-1);
 const images=urls.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 async function run(fn){setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 async function wait(id){for(let i=0;i<15;i++){const s=await api('status',null,id);if(s.status_code==='FINISHED')return;if(['ERROR','EXPIRED','PUBLISHED'].includes(s.status_code))throw Error(s.status||s.status_code);await new Promise(r=>setTimeout(r,2000));}throw Error('Processing timed out; no post published');}
 async function prepare(){setReady(null);if(!images.length||images.length>10)throw Error('Enter 1–10 image URLs');const ids=[];for(const url of images){const c=await api('prepare',{urls:[url],caption,carousel:images.length>1});await wait(c.id);ids.push(c.id);}let id=ids[0];if(ids.length>1){const c=await api('combine',{children:ids,caption});id=c.id;await wait(id);}setReady({id,jobId:crypto.randomUUID()});setMessage('Ready. Review images and caption before publishing.');}
 function selectSource(s){setCax(s.cax||null);if(s.cax){setBlog(null);setNotice(null);setSourceKey(`currentaffairs:${s.cax.id}:1`);setReady(null);setCaption(s.caption);setUrls('');return;}setBlog(s.slug?s:null);setNotice(s.id?s:null);setSourceKey(s.id?`${s.id}:1`:s.slug?`blog:${s.slug}`:'');setReady(null);setCaption(s.caption);setUrls(s.image||'');}
 return <section className="space-y-4 min-w-0 text-gray-800"><div className="flex flex-wrap gap-2">{[['posts','Post dashboard'],['manual','Manual studio'],['diagnostics','Engine diagnostics']].map(([k,l])=><button key={k} className={studio===k?btn:"px-3 py-2 border rounded"} onClick={()=>setStudio(k)}>{l}</button>)}</div>{studio==='posts'&&<PostCentricX/>}<div hidden={studio!=='manual'}><h1 className="text-2xl font-bold">InstaPublishX</h1><p className="text-sm">Instagram publishing studio · manual approval</p><div className="flex flex-wrap gap-2"><button className={btn} disabled={busy||blogBusy} onClick={()=>run(async()=>setAccount(await api('overview')))}>Connect / Refresh</button><button className={btn} disabled={busy||blogBusy} onClick={()=>run(async()=>setHistory(await api('history')))}>Publishing history</button><button className={btn} disabled={busy||blogBusy} onClick={()=>run(async()=>(setPage(0),setUniversity(''),setSources((await getExamUpdates()).map(r=>({...r,detail:examDetailUrl(r),title:r.title,caption:`${r.university||''}\n${r.title}\nhttps://onlibry.in${examDetailUrl(r)}\n#Onlibry #ExamUpdates`,link:r.url})))))}>Exam updates</button><button className={btn} disabled={busy||blogBusy} onClick={()=>run(async()=>(setPage(0),setUniversity(''),setSources((await getAllBlogPosts(30)).map(r=>({slug:r.slug,title:r.title,caption:`${r.title}\nhttps://onlibry.in/blog/${r.slug}\n#Onlibry`,image:r.coverImage||r.featuredImage||''})))))}>Blog posts</button><button className={btn} disabled={busy||blogBusy} onClick={()=>run(async()=>{const r=await fetch('/api/render?engine=currentaffairsx&format=json',{cache:'no-store'});if(!r.ok)throw Error('Current affairs feed unavailable');const rows=await r.json();if(!Array.isArray(rows))throw Error('Invalid feed');setPage(0);setUniversity('');setFilter('');setSources(rows.filter(a=>a.id&&a.slug&&a.title).map(a=>({cax:a,title:a.title,caption:`${a.title}\nhttps://onlibry.in/current-affairs/article/${encodeURIComponent(a.slug)}\n#Onlibry #CurrentAffairs #PIB`})));if(!rows.length)setMessage('No published current affairs');})}>Current affairs</button></div>
 {account&&<div className="border rounded p-3">@{account.account.username} · {account.account.media_count} posts<div className="flex flex-wrap gap-2">{account.media.map(m=><a key={m.id} href={m.permalink} target="_blank" rel="noreferrer" className="underline text-sm">{m.media_type} ↗</a>)}</div></div>}
 {sources.length>0&&<div className="border rounded p-3 space-y-2"><div className="grid md:grid-cols-3 gap-2"><input className={field} placeholder="Search articles or notices" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}/><select className={field} value={university} onChange={e=>{setUniversity(e.target.value);setPage(0);}}><option value="">All universities</option>{[...new Set(sources.map(s=>s.university).filter(Boolean))].sort().map(u=><option key={u}>{u}</option>)}</select><select className={field} value={days} onChange={e=>{setDays(e.target.value);setPage(0);}}>{[['1','Today'],['7','Last 7 days'],['30','Last 30 days'],['unknown','Release date unknown'],['all','All dates']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div><p className="text-sm">{filtered.length} results · Date filters use confirmed release dates only.</p><div className="max-h-96 overflow-y-auto">{filtered.slice(current*20,current*20+20).map((s,i)=><div key={s.id||i} className="flex gap-2 items-center border-b py-2"><button disabled={busy||blogBusy} className="text-left flex-1" onClick={()=>selectSource(s)}><span className="block text-xs text-gray-500">{s.cax?'PIB · '+s.cax.published:(s.university||'')+' · '+(confirmedPublished(s)||'Release date unknown')}</span>{s.title}</button>{s.link&&<a href={s.link} target="_blank" rel="noreferrer">Notice ↗</a>}</div>)}</div><div className="flex justify-between items-center"><button className={btn} disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>{current+1} / {pages}</span><button className={btn} disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</button></div></div>}

 <div hidden={!!blog||!!cax}><CarouselGenerator notice={notice} disabled={busy||blogBusy} onCompose={(u,c,k)=>{setUrls(u.join("\n"));setCaption(c);setSourceKey(k);setReady(null);}}/></div>
 {blog&&<BlogCarouselGenerator blog={blog} disabled={busy} onBusy={setBlogBusy} onCompose={(u,c,k)=>{setUrls(u.join("\n"));setCaption(c);setSourceKey(k);setReady(null);}}/>}
 <div className="border rounded p-3 space-y-3"><h2 className="font-bold">Compose post</h2><label>Public Cloudinary image URLs (one per line, max 10)<textarea className={field} rows={5} value={urls} disabled={busy||blogBusy} onChange={e=>{setUrls(e.target.value);setReady(null);}}/></label><div className="flex flex-wrap gap-2">{images.map((u,i)=><img key={i} src={u} alt={`Slide ${i+1}`} className="w-24 h-28 object-contain border"/>)}</div><label>Caption<textarea className={field} rows={5} maxLength={2200} value={caption} disabled={busy||blogBusy} onChange={e=>{setCaption(e.target.value);setReady(null);}}/></label><div className="flex flex-wrap gap-2"><button className={btn} disabled={busy||blogBusy} onClick={()=>run(prepare)}>Prepare media</button><button className={btn} disabled={busy||blogBusy||!ready} onClick={()=>{if(!window.confirm('Publish publicly to Instagram?'))return;run(async()=>{const r=await api('publish',{containerId:ready.id,jobId:ready.jobId,sourceKey});setReady(null);setMessage(`Published: ${r.id}`);});}}>Publish now</button></div></div>
 </div><div hidden={studio!=='diagnostics'}>
 <AutoDetectX/>
 <AutoRenderX/>
 <AutoComposeX/>
 <ApprovalX/>
 <AutoPublishX/>
 </div><div hidden={studio!=='manual'}>
 <SchedulerX images={images} caption={caption} sourceKey={sourceKey} disabled={busy||blogBusy} onLoad={j=>{setUrls(j.urls.join("\n"));setCaption(j.caption);setSourceKey(j.sourceKey);setReady(null);}}/>
 {busy&&<p role="status">Working… keep this page open.</p>}{message&&<p role="status" className="border rounded p-3 break-words">{message}</p>}{history.length>0&&<div className="border rounded p-3"><h2 className="font-bold">History</h2>{history.map(h=><p key={h.id} className="text-sm break-all">{new Date(h.createdAt).toLocaleString()} · {h.status} · {h.mediaId||h.containerId}</p>)}</div>}</div></section>;
}
