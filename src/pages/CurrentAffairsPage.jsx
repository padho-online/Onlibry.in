import { useMeaningfulArticle } from '../algorithmx/activity';
import { categoryOf, categories, categoryFromPath } from '../../lib/currentaffairs-categories';
import PageSkeleton from '../components/PageSkeleton';
import React,{useEffect,useState} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { sanitizeHtml } from '../blogger/utils/sanitizeHtml';
import BlogArticleAds from '../adsmanagerx/components/BlogArticleAds';
import SurfaceAd from '../adsmanagerx/components/SurfaceAd';
import '../blogger/styles/blogger.css';
import './CurrentAffairsPage.css';
import { logCurrentAffairsView } from '../services/loggerService';
const base='/current-affairs';
const PAGE_SIZE=24;
const isHtmlBody=s=>/<(?:p|h[1-6]|div|ul|ol|li|table|blockquote|pre|img|br|hr|strong|em)\b[^>]*>/i.test(s||'');
const parse=(s)=>{try{return JSON.parse(s)||[]}catch{return []}};
const source=a=>'https://www.pib.gov.in/PressReleasePage.aspx?PRID='+encodeURIComponent(a.id)+'&lang=1&reg=1';
function Cover({a,hero=false}){const images=parse(a.images);const fallback='/api/render?og=1&category=currentaffairs&title='+encodeURIComponent(a.title.slice(0,300));return <figure className="m-0"><img src={images[0]||fallback} onError={e=>{if(!e.currentTarget.dataset.fallback){e.currentTarget.dataset.fallback='1';e.currentTarget.src=fallback}}} loading={hero?'eager':'lazy'} width="1200" height="630" alt={a.title} className={hero?'blog-featured':'w-full aspect-[1200/630] object-cover rounded-lg'}/>{hero&&images.length>0&&<figcaption className="text-xs">Source: PIB</figcaption>}</figure>}
function Practice({questions}){const [answers,setAnswers]=useState({}),[submitted,setSubmitted]=useState(false);const qs=questions.filter(q=>q&&Array.isArray(q.options)&&q.options.includes(q.answer));if(!qs.length)return null;const score=qs.filter((q,i)=>answers[i]===q.answer).length;return <section className="border rounded-xl p-4 my-8"><h2 className="text-2xl font-bold mb-3">Practice test</h2><p className="text-sm text-gray-500">{qs.length} questions · 1 point each · No negative marking</p>{qs.map((q,i)=><fieldset key={i} className="border-b py-4" disabled={submitted}><legend className="font-semibold pt-4">{i+1}. {q.question}</legend>{q.options.map((o,j)=><label key={j} className={'flex gap-3 items-center border rounded-lg p-3 my-2 cursor-pointer '+(submitted&&o===q.answer?'bg-green-100 border-green-600':submitted&&answers[i]===o?'bg-red-100 border-red-500':answers[i]===o?'bg-green-50 border-green-600':'')}><input type="radio" name={'cax-'+i} checked={answers[i]===o} onChange={()=>setAnswers(a=>({...a,[i]:o}))}/>{o}</label>)}{submitted&&<p className="text-sm p-2">{answers[i]===q.answer?'Correct':answers[i]===undefined?'Unanswered':'Incorrect'} · Correct answer: {q.answer}. {q.explanation}</p>}</fieldset>)}<div className="flex flex-wrap gap-3 items-center mt-4">{submitted?<><strong>Score: {score}/{qs.length} · Wrong: {Object.keys(answers).length-score} · Unanswered: {qs.length-Object.keys(answers).length}</strong><button className="border rounded px-4 py-2" onClick={()=>{setAnswers({});setSubmitted(false)}}>Retry</button></>:<button className="bg-green-700 text-white rounded px-5 py-2" onClick={()=>setSubmitted(true)}>Submit test ({Object.keys(answers).length}/{qs.length})</button>}</div></section>}
export default function CurrentAffairsPage(){const {pathname}=useLocation();const navigate=useNavigate();const path=pathname.slice(base.length).replace(/^\/|\/$/g,'');const [rows,setRows]=useState(null),[entry,setEntry]=useState(null),[error,setError]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(0),[topIds,setTopIds]=useState([]);
const slug=path.startsWith('article/')?path.slice('article/'.length):null;
const mode=slug?'recent=10':'view=listing';
useEffect(()=>{setPage(0)},[pathname,search]);
useEffect(()=>{window.scrollTo(0,0)},[pathname]);
useEffect(()=>{
  if(slug)return;
  const controller=new AbortController();
  fetch('/api/loggerx?action=public_top_current_affairs&limit=20',{signal:controller.signal})
    .then(r=>r.ok?r.json():null)
    .then(d=>{if(d?.success&&Array.isArray(d.ids))setTopIds(d.ids);})
    .catch(()=>{});
  return ()=>controller.abort();
},[slug]);
useEffect(()=>{
  const controller=new AbortController();
  setRows(null);setError('');
  fetch('/api/render?engine=currentaffairsx&format=json&'+mode,{signal:controller.signal})
    .then(response=>{if(!response.ok)throw Error('Unable to load current affairs');return response.json()})
    .then(data=>setRows({mode,data})).catch(e=>{if(e.name!=='AbortError')setError(e.message)});
  return ()=>controller.abort();
},[mode]);
useEffect(()=>{
  if(!slug)return;
  const controller=new AbortController();
  setEntry(null);setError('');
  fetch('/api/render?engine=currentaffairsx&format=json&slug='+encodeURIComponent(slug),{signal:controller.signal})
    .then(response=>{if(response.status===404)return null;if(!response.ok)throw Error('Unable to load current affairs');return response.json()})
    .then(article=>setEntry({slug,article})).catch(e=>{if(e.name!=='AbortError')setError(e.message)});
  return ()=>controller.abort();
},[slug]);
const a=slug&&entry?.slug===slug?entry.article:null;
const currentRows=rows?.mode===mode?rows.data:null;
useMeaningfulArticle('current_affairs',a?.id);useEffect(()=>{if(a)logCurrentAffairsView({id:a.id,title:a.title,category:categoryOf(a.category)})},[a?.id]);const title=a?.title||'Current Affairs';const desc=a?.description||'Exam-focused current affairs from official PIB releases.';const nav=<nav className="flex flex-wrap gap-2 mb-5">{['','articles','daily','weekly','monthly'].map(x=><Link key={x} className={'border rounded-lg px-3 py-2 '+(path===x?'bg-green-700 text-white':'text-green-700')} to={base+(x?'/'+x:'')}>{x?x[0].toUpperCase()+x.slice(1):'Current Affairs'}</Link>)}</nav>;if(path==='quiz')return <Link to={base}>Browse articles and practice tests</Link>;if(error)return <p role="alert">{error}</p>;if(!currentRows||(slug&&entry?.slug!==slug))return <PageSkeleton/>;let list=currentRows.filter(x=>[x.title,x.category,categoryOf(x.category),x.description].join(' ').toLowerCase().includes(search.toLowerCase()));if(['daily','weekly','monthly'].includes(path))list=list.filter(x=>Date.parse(x.published.replace(' ','T')+'Z')>=Date.now()-({daily:1,weekly:7,monthly:30}[path])*86400000);const category=categoryFromPath(path,currentRows);if(category)list=list.filter(x=>categoryOf(x.category)===category);if(path==='schemes'||path==='reports')list=list.filter(x=>x.category.toLowerCase().includes(path.slice(0,-1)));const valid=['','articles','daily','weekly','monthly','schemes','reports'].includes(path)||!!category;
const mostViewed=(()=>{
  if(!Array.isArray(currentRows)||!currentRows.length)return [];
  const byId=new Map(currentRows.map(item=>[String(item.id),item]));
  const picked=[];
  const seen=new Set();
  for(const id of topIds){
    const item=byId.get(String(id));
    if(item&&!seen.has(item.id)){picked.push(item);seen.add(item.id);}
  }
  for(const item of currentRows){
    if(picked.length>=20)break;
    if(!seen.has(item.id)){picked.push(item);seen.add(item.id);}
  }
  return picked.slice(0,20);
})();
return <div className="blog-shell min-w-0 cax-shell"><title>{title} | Onlibry</title><link rel="canonical" href={"https://onlibry.in"+pathname}/><meta name="description" content={desc}/>{nav}{a?<div key={a.slug} className="blog-layout blog-reading-layout cax-reading-layout"><article className="blog-reading"><Link to={base} className="text-green-700">← All current affairs</Link><p className="text-sm text-green-700 mt-4">{categoryOf(a.category)} · {a.published?.slice(0,10)}</p><h1 className="text-3xl md:text-4xl font-bold leading-tight my-4">{a.title}</h1><p className="border-l-4 border-green-600 bg-green-50 p-4 text-gray-800 mb-6">{a.description}</p><Cover key={a.id} a={a} hero/><div id="onlibry-article-body" className="blog-content break-words">{isHtmlBody(a.body)?<div dangerouslySetInnerHTML={{__html:sanitizeHtml(a.body)}}/>:<ReactMarkdown>{a.body}</ReactMarkdown>}</div><BlogArticleAds key={a.slug} post={a} prefix="current_affairs"/>{parse(a.source_tables).filter(t=>Array.isArray(t)&&t.every(r=>Array.isArray(r))).map((t,i)=><div key={i} className="overflow-x-auto my-5 blog-content"><h2>Official source data {i+1}</h2><table><tbody>{t.map((r,j)=><tr key={j}>{r.map((c,k)=>j===0?<th key={k}>{c}</th>:<td key={k}>{c}</td>)}</tr>)}</tbody></table></div>)}{a.source!=='admin'&&<p className="my-5"><a className="text-green-700 underline" href={source(a)} target="_blank" rel="noreferrer">Read official PIB release ↗</a></p>}<Practice key={a.id} questions={parse(a.mcqs)}/></article><aside className="blog-sidebar min-w-0"><section><h2 className="font-bold text-xl mb-4">Related current affairs</h2>{currentRows.filter(x=>x.id!==a.id).slice(0,8).map(x=><Link className="block border-b py-3 text-green-700" key={x.id} to={base+'/article/'+x.slug}>{x.title}</Link>)}<SurfaceAd placement="current_affairs_sidebar" desktopMin={901}/></section></aside></div>:!valid?<p>Page not found. <Link to={base}>Back to current affairs</Link></p>:<><h1 className="text-3xl font-bold mb-2">{title}</h1><p className="mb-4">{desc}</p><input className="border rounded-lg p-3 w-full mb-4" placeholder="Search current affairs" value={search} onChange={e=>setSearch(e.target.value)}/><div className="cax-mobile-filter"><label htmlFor="cax-category">Category</label><select id="cax-category" value={category} onChange={e=>navigate(e.target.value?base+'/category/'+encodeURIComponent(e.target.value):base)}><option value="">All articles</option>{categories(currentRows).map(c=><option key={c}>{c}</option>)}</select></div><div className="cax-list-layout"><main className="cax-list-main"><p className="cax-count">{list.length} articles</p><div className="cax-grid">{list.slice(Math.min(page,Math.max(0,Math.ceil(list.length/PAGE_SIZE)-1))*PAGE_SIZE,(Math.min(page,Math.max(0,Math.ceil(list.length/PAGE_SIZE)-1))+1)*PAGE_SIZE).map(x=><article key={x.id} className="cax-card"><Cover a={x}/><div className="cax-meta"><span>{categoryOf(x.category)}</span><time>{x.published?.slice(0,10)}</time></div><h2><Link to={base+'/article/'+x.slug}>{x.title}</Link></h2><p className="cax-description">{x.description}</p><Link className="cax-read" to={base+'/article/'+x.slug}>Read article →</Link></article>)}</div>{!list.length&&<p>No matching published articles.</p>}{list.length>PAGE_SIZE&&<nav className="cax-pagination" aria-label="Article pages"><button disabled={page===0} onClick={()=>setPage(v=>Math.max(0,v-1))}>Previous</button><span>Page {Math.min(page+1,Math.ceil(list.length/PAGE_SIZE))} of {Math.ceil(list.length/PAGE_SIZE)}</span><button disabled={page+1>=Math.ceil(list.length/PAGE_SIZE)} onClick={()=>setPage(v=>v+1)}>Next</button></nav>}</main><aside className="cax-list-sidebar"><section className="cax-categories"><h2>Browse categories</h2><div className="cax-sidebar-scroll"><Link className={!path.startsWith('category/')?'active':''} to={base}>All articles</Link>{categories(currentRows).map(c=><Link className={path==='category/'+encodeURIComponent(c)||path==='category/'+c?'active':''} key={c} to={base+'/category/'+encodeURIComponent(c)}>{c}</Link>)}</div></section><section className="cax-categories"><h2>Most viewed</h2><div className="cax-sidebar-scroll">{mostViewed.map(x=><Link className="cax-sidebar-card" key={x.id} to={base+'/article/'+x.slug}><div className="cax-sidebar-card-meta"><span>{categoryOf(x.category)}</span><time>{x.published?.slice(0,10)}</time></div><h3>{x.title}</h3><p>{x.description}</p></Link>)}</div></section><SurfaceAd placement="current_affairs_listing_sidebar" desktopMin={901}/></aside></div></>}</div>}
