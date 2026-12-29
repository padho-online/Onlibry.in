import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import ReactMarkdown from 'react-markdown';
import { adminApiFetch } from '../../services/adminApiClient.js';
import ContentAnalyticsPanel from '../../components/admin/ContentAnalyticsPanel.jsx';
import CurrentAffairsMcqEditor from '../../components/admin/CurrentAffairsMcqEditor.jsx';
import HtmlEditor from '../../blogger/components/HtmlEditor';
import { sanitizeHtml } from '../../blogger/utils/sanitizeHtml';
import './PostCentricX.css';

const isHtmlBody = s => /<(?:p|h[1-6]|div|ul|ol|li|table|blockquote|pre|img|br|hr|strong|em)\b[^>]*>/i.test(s || '');

const EMPTY_DRAFT = {
  isNew: true,
  title: '',
  description: '',
  category: 'General',
  image: '',
  body: '',
  mcqs: '[]'
};

function errorText(error){
  const message=error?.message||'Request failed';
  const code=error?.code?` (${error.code})`:'';
  const status=error?.status?` [HTTP ${error.status}]`:'';
  return message+code+status;
}

export default function CurrentAffairsX(){
  const {user}=useAuth();
  const [view,V]=useState('active');
  const [page,P]=useState(0);
  const [search,S]=useState('');
  const [data,D]=useState(null);
  const [draft,E]=useState(null);
  const [busy,B]=useState(false);
  const [error,F]=useState('');
  const [notice,N]=useState('');
  const [date,T]=useState('');
  const [viewsById,setViewsById]=useState({});
  const [logBefore,setLogBefore]=useState(null);
  const [logHistory,setLogHistory]=useState([]);
  const editorRef=useRef(null);
  const requestSeq=useRef(0);

  async function call(body,query={view,page:String(page),search}){
    const r=await adminApiFetch('/api/currentaffairsx?'+new URLSearchParams(query),{
      method:body?'POST':'GET',
      headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{})
    },{module:'CurrentAffairsX'});
    const j=await r.json().catch(()=>({}));
    if(!r.ok){
      const err=Error(j.error||`Request failed (HTTP ${r.status})`);
      err.code=j.code;
      err.status=r.status;
      throw err;
    }
    return j;
  }

  // Only the selected admin tab is loaded. Analytics loads lazily when its
  // tab opens (ContentAnalyticsPanel owns cancellation and manual refresh).
  useEffect(()=>{
    if(!user||view==='analytics'||view==='editions')return;
    const seq=++requestSeq.current;
    let live=true;
    const timer=setTimeout(()=>{
      const query=view==='logs'
        ?{view,...(logBefore?{before:String(logBefore)}:{})}
        :{view,page:String(page),search};
      call(null,query).then(x=>{
        if(live&&seq===requestSeq.current)D(x);
      }).catch(e=>{
        if(live&&seq===requestSeq.current)F(errorText(e));
      });
    },250);
    return()=>{live=false;clearTimeout(timer)};
  },[user,view,page,search,logBefore]);

  const handleAnalyticsLoaded=useCallback((json)=>{
    if(json?.viewsById)setViewsById(prev=>({...prev,...json.viewsById}));
  },[]);

  async function act(body){
    B(true);F('');N('');
    try{
      const result=await call(body);
      D(await call());
      return result;
    }catch(e){
      F(errorText(e));
      return null;
    }finally{
      B(false);
    }
  }

  async function open(id){
    B(true);F('');N('');
    try{
      const detail=await call(null,{view:'detail',id});
      const article=detail?.article;
      if(!article)throw Error('Article missing');
      const revision=detail?.draft||null;
      E({
        ...article,
        ...(revision?{
          title:revision.title,
          description:revision.description,
          category:revision.category,
          body:revision.body,
          mcqs:revision.mcqs
        }:{}),
        hasRevision:Boolean(revision),
        liveStatus:article.status
      });
    }catch(e){F(errorText(e));}
    finally{B(false);}
  }

  function switchView(next){
    V(next);P(0);S('');E(null);F('');N('');
    setLogBefore(null);setLogHistory([]);
    if(next!=='analytics'&&next!=='editions')D(null);
  }

  const btn=(label,fn,disabled=false)=><button className="border rounded px-3 py-1.5 text-sm bg-white" disabled={busy||disabled} onClick={fn}>{label}</button>;
  const field='border rounded p-2 w-full';

  return (
    <section className="pc-dashboard w-full !max-w-none space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">CurrentAffairsX V5.0</h1>
          <p className="text-sm">PIB editorial pipeline, custom articles &amp; analytics</p>
        </div>
        <button
          type="button"
          className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          disabled={busy}
          onClick={()=>{V('active');E({...EMPTY_DRAFT});F('');N('');}}
        >
          + Create Article
        </button>
      </div>

      {error&&<p role="alert" className="text-red-700">{error}</p>}
      {notice&&<p role="status" className="text-emerald-800">{notice}</p>}
      {busy&&<p>Working…</p>}

      <nav className="flex flex-wrap gap-2">
        {['active','discovered','published','skipped','analytics','automation','logs','editions'].map(t=>(
          <button
            key={t}
            className={'capitalize border rounded px-3 py-2 '+(view===t?'bg-emerald-700 text-white':'bg-white')}
            onClick={()=>switchView(t)}
          >
            {t}
          </button>
        ))}
      </nav>

      {view==='analytics'?<ContentAnalyticsPanel kind="current_affairs" itemLabel="Article" onAnalyticsLoaded={handleAnalyticsLoaded}/>:
      view==='editions'?<div className="space-y-2">
        {['daily','weekly','monthly'].map(x=><p key={x}><a href={'/current-affairs/'+x}>{x} edition</a></p>)}
      </div>:<>
        {data?.counts&&<div className="flex flex-wrap items-center gap-4 text-sm">
          <strong>Active articles: {data.counts.active}</strong>
          <strong>Discovered: {data.counts.discovered ?? "—"}</strong>
          <strong>Published: {data.counts.published}</strong>
          {btn('Refresh',async()=>{F('');N('');try{D(await call())}catch(e){F(errorText(e))}})}
        </div>}

        {draft?(
          <div className="border rounded-xl bg-white p-4 space-y-4">
            <h2 className="font-bold text-lg">{draft.isNew?'Create custom article':'Article editor'}</h2>
            {draft.hasRevision&&draft.liveStatus==='published'&&
              <p className="rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
                Editing a private revision. The live published article stays unchanged until you publish this revision.
              </p>}
            {(draft.isNew?['title','description','category','image']:['title','description','category']).map(k=>(
              <label key={k} className="block text-sm font-medium">
                <span className="capitalize">{k==='image'?'Cover image URL (optional)':k}</span>
                <textarea
                  className={field+' mt-1'}
                  rows={k==='description'?3:1}
                  value={draft[k]||''}
                  placeholder={k==='image'?'https://...':''}
                  onChange={e=>E({...draft,[k]:e.target.value})}
                />
              </label>
            ))}
            <div className="space-y-1">
              <span className="block text-sm font-medium">Article Body (Blogger Editor)</span>
              <HtmlEditor
                key={draft.isNew?'new':draft.id}
                content={draft.body||''}
                onChange={body=>E(prev=>prev?{...prev,body}:prev)}
                placeholder="Write your current affairs article here..."
                editorRef={editorRef}
              />
            </div>
            <CurrentAffairsMcqEditor
              value={draft.mcqs||'[]'}
              onChange={mcqs=>E(prev=>prev?{...prev,mcqs}:prev)}
            />
            <details className="border rounded p-2">
              <summary className="cursor-pointer text-sm font-medium">Preview Article Body</summary>
              <div className="pt-2 blog-content">
                {isHtmlBody(editorRef.current?.getContent()??draft.body)
                  ?<div dangerouslySetInnerHTML={{__html:sanitizeHtml(editorRef.current?.getContent()??draft.body)}}/>
                  :<ReactMarkdown>{draft.body}</ReactMarkdown>}
              </div>
            </details>
            <div className="flex flex-wrap gap-2">
              {draft.isNew?(
                <>
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded bg-slate-800 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                    onClick={async()=>{const body=editorRef.current?.getContent()??draft.body;if(await act({...draft,body,action:'create',status:'draft'})){editorRef.current?.markSaved();E(null);}}}
                  >
                    Save as Draft
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded bg-emerald-700 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                    onClick={async()=>{const body=editorRef.current?.getContent()??draft.body;if(await act({...draft,body,action:'create',status:'published'})){editorRef.current?.markSaved();E(null);}}}
                  >
                    Publish Now
                  </button>
                </>
              ):(
                <>
                  {btn('Save draft',async()=>{
                    const body=editorRef.current?.getContent()??draft.body;
                    const result=await act({...draft,body,action:'save'});
                    if(result){
                      editorRef.current?.markSaved();
                      if(result.revision&&result.published){
                        N('Saved as a private revision. The live article is unchanged.');
                        E(prev=>prev?{...prev,body,hasRevision:true}:prev);
                      }else{
                        E(null);
                      }
                    }
                  })}
                  {draft.hasRevision&&['published','approved','scheduled'].includes(draft.liveStatus||draft.status)&&btn('Publish revision',async()=>{
                    if(confirm('Publish the saved revision? The live article content will be replaced. Its ID, slug, publication date and analytics are preserved.')){
                      const result=await act({action:'publish',id:draft.id});
                      if(result){N(result.revision?'Revision published.':'Published.');E(null);}
                    }
                  })}
                  {draft.hasRevision&&btn('Discard revision',async()=>{
                    if(confirm('Discard the private revision? The live article is not changed.')){
                      if(await act({action:'discard_revision',id:draft.id})){N('Private revision discarded.');E(null);}
                    }
                  })}
                  {!draft.hasRevision&&btn('Restore',async()=>{if(confirm('Restore previous version?')&&await act({action:'restore',id:draft.id})){N('Previous version applied.');E(null);}})}
                  {draft.status==='draft'&&btn('Regenerate',async()=>{if(confirm('Regenerate draft?')&&await act({action:'regenerate',id:draft.id}))E(null);})}
                </>
              )}
              {btn('Close',()=>E(null))}
            </div>
          </div>
        ):!data?<p>Loading…</p>:['active','discovered','published','skipped'].includes(view)?<>
          <input className={field} placeholder="Search titles" value={search} onChange={e=>{S(e.target.value);P(0)}}/>
          {data.items.map(a=>{
            const st=a.article_status;
            const steps=[true,!!a.extracted,!!st,!!st&&a.images!=null,['approved','scheduled','published'].includes(st),st==='published'];
            const views=viewsById[a.id]??(a.slug?viewsById[a.slug]:undefined)??0;
            return (
              <article className="pc-post" key={a.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{a.title}</strong>
                  <span className="flex items-center gap-2">
                    {a.has_draft?<span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Revision saved</span>:null}
                    {st&&<span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">Views: {views}</span>}
                  </span>
                </div>
                <p className="text-xs">{st||a.release_status} · {a.created}{a.source==='admin'?' · Admin created':''}</p>
                <div className="pc-progress">
                  {['Discover','Extract','Generate','Image','Approve','Publish'].map((label,i)=>(
                    <div key={label}><div className="pc-track"><span style={{width:steps[i]?'100%':'0%'}}/></div><small>{label}</small></div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {a.url&&<a href={a.url} target="_blank" rel="noreferrer">PIB source</a>}
                  {!st&&a.release_status==='new'&&<>{btn('Generate',()=>act({action:'generate',id:a.id}))}{btn('Ignore',()=>act({action:'ignore',id:a.id}))}</>}
                  {a.release_status==='ignored'&&!st&&btn('Retry',()=>act({action:'retry',id:a.id}))}
                  {st&&<>{btn('Edit',()=>open(a.id))}{a.url&&btn('Refresh image',()=>act({action:'images',id:a.id}))}</>}
                  {(!st||st==='draft')&&btn('Delete permanently',()=>{if(confirm('Permanently delete this unpublished release and its drafts?'))act({action:'delete_draft',id:a.id})})}
                  {st==='draft'&&btn('Approve',()=>{if(confirm('Verified article and MCQs?'))act({action:'approve',id:a.id})})}
                  {st==='approved'&&<>{btn('Publish',()=>act({action:'publish',id:a.id}))}<input type="datetime-local" value={date} onChange={e=>T(e.target.value)}/>{btn('Schedule',()=>{const at=Date.parse(date);if(!Number.isFinite(at)||at<=Date.now()){F('Choose a future schedule date and time');return;}act({action:'schedule',id:a.id,date:new Date(at).toISOString()});},!date)}</>}
                  {st==='published'&&<><a href={'/current-affairs/article/'+a.slug} target="_blank" rel="noreferrer">View article</a>{btn('Unpublish',()=>{if(confirm('Unpublish this live article? It will return to draft and leave public pages.'))act({action:'unpublish',id:a.id,confirm:true})})}</>}
                </div>
              </article>
            );
          })}
          {!data.items.length&&<p>No matching records.</p>}
          <div className="flex justify-between">
            {btn('Previous',()=>P(page-1),!page)}
            <span>{page+1} / {Math.max(1,Math.ceil(data.total/20))}</span>
            {btn('Next',()=>P(page+1),(page+1)*20>=data.total)}
          </div>
        </>:view==='automation'?<div className="space-y-3">
          {['engine','auto_publish'].map(k=><label key={k} className="flex gap-3"><input type="checkbox" checked={data.settings?.[k]==='true'} disabled={busy} onChange={e=>{if(k!=='auto_publish'||!e.target.checked||confirm('Enable automatic publishing?'))act({action:'settings',[k]:e.target.checked})}}/>{k==='engine'?'Scheduled discovery and generation':'Automatic publishing'}</label>)}
          <form onSubmit={e=>{e.preventDefault();act({action:'settings',model:new FormData(e.currentTarget).get('model')})}}>
            <input name="model" defaultValue={data.settings?.model} className={field}/>
            <button disabled={busy}>Save model</button>
          </form>
          <form key={data.settings?.daily_generation_limit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
            onSubmit={event=>{event.preventDefault();act({action:'settings',daily_generation_limit:new FormData(event.currentTarget).get('dailyLimit')});}}>
            <label className="block font-semibold" htmlFor="cax-daily-limit">Daily Article Generation Limit</label>
            <p className="text-sm text-slate-600" id="cax-daily-limit-description">The daily batch starts at 5:00 PM IST and generates up to this limit from the newest eligible PIB releases published that day. Set zero to pause automatic generation.</p>
            <div className="flex flex-wrap items-center gap-2">
              <input id="cax-daily-limit" name="dailyLimit" type="number" min="0" step="1" required
                aria-describedby="cax-daily-limit-description" className={field+' max-w-32'}
                defaultValue={data.settings?.daily_generation_limit??10}/>
              <button className="rounded-lg bg-emerald-700 px-3 py-2 font-medium text-white disabled:opacity-50" disabled={busy}>Save limit</button>
            </div>
            {data.generation&&<dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-600">Daily limit</dt><dd>{data.generation.limit}</dd></div>
              <div><dt className="text-slate-600">Generated today</dt><dd>{data.generation.generated}</dd></div>
              <div><dt className="text-slate-600">Remaining today</dt><dd>{data.generation.remaining}</dd></div>
              <div><dt className="text-slate-600">Next reset</dt><dd>{new Date(data.generation.resetAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})} IST</dd></div>
              <div><dt className="text-slate-600">Status</dt><dd className="font-medium text-emerald-800">{data.generation.status}</dd></div>
            </dl>}
          </form>
          {btn('Discover releases',()=>act({action:'discover'}))}
        </div>:view==='logs'?<>
          {data.logs?.map(l=><p key={l.id} className="text-sm border-b py-2">{l.created} UTC — {l.message}</p>)}
          {!data.logs?.length&&<p>No log entries.</p>}
          <div className="flex gap-2">
            {btn('Previous',()=>{
              if(!logHistory.length)return;
              const previous=logHistory[logHistory.length-1];
              setLogHistory(history=>history.slice(0,-1));
              setLogBefore(previous);
            },!logHistory.length)}
            {btn('Next',()=>{
              if(!data.nextBefore)return;
              setLogHistory(history=>[...history,logBefore]);
              setLogBefore(data.nextBefore);
            },!data.nextBefore)}
          </div>
        </>:null}
      </>}
    </section>
  );
}
