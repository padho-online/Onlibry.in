import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

import { sendToLoggerX } from '../services/loggerService';
import { guestState, updateGuestPreferences } from './guest';
import { categoryActivity } from './activity';
import { clearDiscovery, requestAlgorithm, useDiscovery } from './service';

const labels={file:'File',mock:'Mock test',quiz:'Quiz',blog:'Article',notice:'Update',current_affairs:'Current affairs'};
const tabs=['For You','All Files','Categories','Latest','Trending'];
const itemKey=item=>item.type+':'+item.id;

function Impression({item,scope,children}) {
  const ref=useRef(null);
  useEffect(()=>{
    if (!ref.current || !('IntersectionObserver' in window)) return;
    const observer=new IntersectionObserver(([entry])=>{
      if (!entry.isIntersecting) return;
      sendToLoggerX('content_impression','algorithmx',{resource_type:item.type,resource_id:item.id,recommendation_source:scope});
      observer.disconnect();
    },{threshold:0.5});
    observer.observe(ref.current);
    return ()=>observer.disconnect();
  },[item.type,item.id,scope]);
  return <li ref={ref} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">{children}</li>;
}
export function Shelf({title,items=[],scope,feedback=false}) {
  const {user}=useAuth();
  const [hidden,setHidden]=useState(()=>user?[]:guestState().hidden);
  const [error,setError]=useState('');
  const visible=items.filter(item=>!hidden.includes(itemKey(item)));
  if (!visible.length) return null;
  async function hide(item) {
    try {
      if (user) await requestAlgorithm('algorithm_feedback',{method:'POST',requireAuth:true,body:{type:item.type,id:item.id}});
      else updateGuestPreferences({hide:itemKey(item)});
      sendToLoggerX('recommendation_dismissed','algorithmx',{resource_type:item.type,resource_id:item.id,recommendation_source:scope});
      setHidden(previous=>[...previous,itemKey(item)]);
      clearDiscovery();
    } catch { setError('Could not save feedback. Try again.'); }
  }
  return <section className="my-5 min-w-0">
    <h2 className="mb-3 text-lg font-semibold text-slate-900">{title}</h2>
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {visible.map(item=><Impression key={itemKey(item)} {...{item,scope}}>
        <p className="text-xs text-slate-500">{labels[item.type]}{item.category && ' · '+item.category}</p>
        <Link to={item.path} className="mt-1 block break-words font-medium text-green-800 hover:underline"
          onClick={()=>sendToLoggerX('recommendation_click','algorithmx',{resource_type:item.type,resource_id:item.id,recommendation_source:scope})}>
          {item.name}
        </Link>
        {item.thumbnail && /^https:\/\//.test(item.thumbnail) && <img className="my-2 max-h-24 object-contain" alt="" src={item.thumbnail} loading="lazy"/>}
        {item.page && <><progress className="mt-2 block w-full" value={item.page} max={item.total}
          aria-label="Reading progress"/><Link to={item.path} className="text-sm text-green-800">Resume reading · {item.page}/{item.total}</Link></>}
        {item.reason && <p className="mt-1 text-xs text-slate-500">{item.reason}</p>}
        {feedback && <button onClick={()=>hide(item)} className="mt-2 text-xs text-slate-600 underline">Not interested</button>}
      </Impression>)}
    </ul>
    {error&&<p role="alert">{error}</p>}
  </section>;
}

function Preferences({enabled}) {
  const {user}=useAuth();
  const [active,setActive]=useState(()=>user?enabled:guestState().enabled);
  const [message,setMessage]=useState('');
  async function save(body) {
    try {
      if (user) await requestAlgorithm('algorithm_preferences',{method:'POST',requireAuth:true,body});
      else updateGuestPreferences(body);
      clearDiscovery();
      if (typeof body.enabled==='boolean') setActive(body.enabled);
      setMessage(body.reset?'Interests reset. Refresh to see updated recommendations.':'Saved. Refresh to see updated recommendations.');
    } catch { setMessage('Could not update preferences.'); }
  }
  return <details className="my-3 text-sm"><summary className="cursor-pointer">Recommendation preferences</summary>
    <div className="flex flex-wrap gap-3 py-2">
      <button className="underline" onClick={()=>save({enabled:!active})}>{active?'Disable personalization':'Enable personalization'}</button>
      <button className="underline" onClick={()=>save({reset:true})}>Reset interests</button>
    </div><p role="status">{message}</p>
  </details>;
}

function hasActiveAttempt(item,uid) {
  const prefix=item.type==='quiz'?'quiz':'exam';
  try {
    const label='examenginex_'+prefix;
    const attempt=localStorage.getItem(label+'_attempt_id_'+(uid||'guest')+'_'+item.id);
    if (!attempt) return false;
    const progress=JSON.parse(localStorage.getItem(label+'_progress_'+item.id)||'null');
    return !progress?.startTime || !item.duration || Date.now()-Number(progress.startTime)<item.duration*1000;
  } catch { return false; }
}

export function HomeDiscovery() {
  const {user}=useAuth();
  const data=useDiscovery('home');
  if (!data?.enabled) return null;
  const exams=data.exams.filter(item=>hasActiveAttempt(item,user?.uid)).slice(0,4);
  const categories=[...new Set(data.recommended.filter(item=>item.reason==='Based on your interests').map(item=>item.category).filter(Boolean))];
  const sections={
    learning:<Shelf title="Continue Learning" items={[...data.reading,...exams]} scope="home"/>,
    recent:<Shelf title="Recently Viewed" items={data.recent.filter(item=>!data.reading.some(read=>read.id===item.id))} scope="home"/>,
    recommended:<Shelf title="Recommended for You" items={data.recommended} scope="home" feedback/>,
    trending:<Shelf title="Trending on Onlibry" items={data.trending} scope="home"/>,
    interests:categories.length>0 && <section className="my-4"><h2 className="mb-2 font-semibold">Explore Your Interests</h2>
      <div className="flex flex-wrap gap-3">{categories.map(category=><Link key={category} className="rounded-full bg-green-50 px-3 py-1 text-sm text-green-800" onClick={()=>categoryActivity(category,'category_search')} to={'/files/search/'+encodeURIComponent(category)}>{category}</Link>)}</div>
    </section>,
    latest:<Shelf title="Latest Updates" items={data.latest} scope="home"/>
  };
  return <div className="min-w-0">
    {data.sections.map(key=><div key={key}>{sections[key]}</div>)}
    <Preferences enabled={data.personalized}/>
  </div>;
}

export function FileDiscovery({children}) {
  const [tab,setTab]=useState('All Files');
  const [windowDays,setWindowDays]=useState(7);
  const [category,setCategory]=useState('');
  const data=useDiscovery('files');
  const trends=useDiscovery(tab==='Trending'?'files':'idle',undefined,windowDays,category);
  if (!data?.enabled) return children;
  return <>
    <nav aria-label="Resources" className="mb-4 flex flex-wrap gap-2">{tabs.map(name=><button key={name}
      aria-pressed={tab===name} className={'rounded-md border px-3 py-1.5 text-sm '+(tab===name?'bg-green-700 text-white':'bg-white text-green-800')}
      onClick={()=>setTab(name)}>{name}</button>)}</nav>
    <div hidden={tab!=='All Files'}>{children}</div>
    {tab==='For You' && <>
      <Shelf title="Continue Reading" items={data.reading} scope="files"/>
      <Shelf title="Recently Viewed" items={data.recent} scope="files"/>
      <Shelf title="Recommended Files" items={data.recommended} scope="files" feedback/>
      <Preferences enabled={data.personalized}/>
    </>}
    {tab==='Categories'&&<Link to="/folders" className="text-green-800 underline">Browse folders and categories</Link>}
    {tab==='Latest'&&<Shelf title="Latest Files" items={data.latest} scope="files"/>}
    {tab==='Trending'&&<section>
      <div className="flex flex-wrap gap-4 text-sm">
        <label>Time window <select value={windowDays} onChange={e=>setWindowDays(Number(e.target.value))}>
          <option value={1}>Last 24 hours</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option>
        </select></label>
        <label>Category <select value={category} onChange={e=>{setCategory(e.target.value);categoryActivity(e.target.value);}}>
          <option value="">All categories</option>{data.categories.map(name=><option key={name}>{name}</option>)}
        </select></label>
      </div>
      {!trends ? <p role="status">Loading trends…</p> : trends.trending?.length ? <Shelf title="Trending Files" items={trends.trending} scope="files"/>
        : <p>There is insufficient recent engagement for this selection.</p>}
    </section>}
  </>;
}

export function ViewerDiscovery({id}) {
  const data=useDiscovery('viewer',id);
  return data?.recommended?.length ? <details className="shrink-0 border-t px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium text-green-800">Related resources</summary>
    <div className="max-h-48 overflow-auto"><Shelf title="Related files" items={data.recommended} scope="viewer" feedback/></div>
  </details> : null;
}
