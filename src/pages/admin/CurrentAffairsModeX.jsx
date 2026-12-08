import React,{useEffect,useState} from 'react';
import {auth} from '../../config/firebase';
async function api(body){const token=await auth.currentUser.getIdToken(true);const r=await fetch('/api/instagram-autorender?action=current-affairs',{cache:'no-store',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});const j=await r.json().catch(()=>null);if(!r.ok||!j)throw Error(j?.error||`HTTP ${r.status}`);return j.data;}
const ist=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'';
const statusTone=status=>status==='published'?'text-emerald-700':status==='failed'?'text-red-700':status==='processing'||status==='publishing'?'text-amber-700':'text-slate-700';
export default function CurrentAffairsModeX(){
  const [data,setData]=useState(null),[mode,setMode]=useState('individual'),[time,setTime]=useState('18:00');
  const [busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[err,setErr]=useState(false);
  async function load(){setBusy(true);setMsg('');setErr(false);try{const next=await api();setData(next);setMode(next.settings.mode);setTime(next.settings.publishTime);}catch(e){setErr(true);setMsg(e.message);}finally{setBusy(false);}}
  useEffect(()=>{load();},[]);
  async function save(){
    setBusy(true);setMsg('');setErr(false);
    try{
      const saved=await api({action:'configure',mode,publishTime:time});
      setData(await api());
      setMsg(saved.changed?`Saved. ${saved.cancelled?`${saved.cancelled} pending post${saved.cancelled===1?'':'s'} cancelled to avoid duplicates.`:'No pending posts needed cancellation.'}`:'Settings saved.');
    }catch(e){setErr(true);setMsg(e.message);}finally{setBusy(false);}
  }
  const settings=data?.settings;
  return <section className="space-y-4">
    <div className="border rounded-xl p-4 space-y-3">
      <div>
        <h2 className="font-bold text-xl">Current Affairs Publishing Mode</h2>
        <p className="text-sm text-slate-600">Choose how detected Current Affairs articles are published. Other blog categories keep their existing workflow.</p>
      </div>
      <fieldset className="space-y-2" disabled={busy}>
        <label className="flex gap-2 items-start">
          <input type="radio" name="ca-mode" checked={mode==='combined'} onChange={()=>setMode('combined')}/>
          <span><strong>Combined Post</strong><span className="block text-sm text-slate-600">One carousel per day: cover, one article per slide, closing page. Extra articles continue in Part 2, Part 3 and so on using the existing slide limit.</span></span>
        </label>
        <label className="flex gap-2 items-start">
          <input type="radio" name="ca-mode" checked={mode==='individual'} onChange={()=>setMode('individual')}/>
          <span><strong>Individual Post</strong><span className="block text-sm text-slate-600">Existing behaviour: each article is rendered, composed, approved and published separately.</span></span>
        </label>
      </fieldset>
      {mode==='combined'&&<label className="block max-w-xs"><span className="block text-sm font-medium">Daily publishing time (IST)</span><input type="time" className="mt-1 w-full rounded-lg border border-slate-300 p-2" value={time} disabled={busy} onChange={e=>setTime(e.target.value)}/><span className="block text-xs text-slate-500">Parts publish at or after this time. Articles that arrive later are included in the next day's batch.</span></label>}
      <div className="flex flex-wrap gap-2">
        <button className="px-4 py-2 rounded-lg bg-slate-900 text-white font-medium disabled:opacity-40" disabled={busy} onClick={save}>Save settings</button>
        <button className="px-4 py-2 rounded-lg border border-slate-300 font-medium disabled:opacity-40" disabled={busy} onClick={load}>Refresh status</button>
      </div>
      {msg&&<p role="status" className={err?'text-red-700':'text-emerald-700'}>{msg}</p>}
    </div>
    {settings&&<div className="border rounded-xl p-4 space-y-2">
      <h3 className="font-semibold">Scheduler status</h3>
      <p className="text-sm">Mode: <strong>{settings.mode==='combined'?'Combined Post':'Individual Post'}</strong>{settings.mode==='combined'?` · Daily at ${settings.publishTime} IST`:''}</p>
      {settings.mode==='combined'&&<><p className="text-sm">Next batch: <strong>{ist(data.nextBatchAt)}</strong></p>
        <p className="text-sm">Last completed batch date: {settings.lastBatchDate||'none yet'}</p>
        {settings.plan?<p className="text-sm">Current plan: {settings.plan.batch} · {settings.plan.articles} article{settings.plan.articles===1?'':'s'} · part {Math.min(settings.plan.nextPart+1,settings.plan.parts)} of {settings.plan.parts}</p>:<p className="text-sm">No pending batch plan.</p>}
        <p className="text-xs text-slate-500">Publishing runs on the existing Worker scheduler. No browser tab needs to stay open.</p></>}
      {data.parts.length>0?<div className="space-y-2">{data.parts.map(part=><article key={part.id} className="border rounded-lg p-3 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><strong>{part.batch} · Part {part.part} of {part.total}</strong><span className={statusTone(part.status)}>{part.status}</span></div>
        <p>{part.articles} article{part.articles===1?'':'s'} · {part.slides} slide{part.slides===1?'':'s'} · scheduled {ist(part.scheduledAt)}{part.retries?` · retries ${part.retries}`:''}</p>
        {part.error&&<p className="text-red-700 break-words">{part.error}</p>}
        {part.permalink&&<a className="underline" href={part.permalink} target="_blank" rel="noreferrer">Open Instagram post</a>}
      </article>)}</div>:<p className="text-sm text-slate-600">No combined posts yet.</p>}
    </div>}
  </section>;
}
