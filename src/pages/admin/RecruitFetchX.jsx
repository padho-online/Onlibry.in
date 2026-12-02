import React,{useState,useEffect,useCallback} from 'react';
import {auth} from '../../config/firebase';
export default function RecruitFetchX(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[tab,setTab]=useState('Overview');
 const load=useCallback(async()=>{setBusy(true);setError('');try{const user=auth.currentUser;if(!user)throw Error('Admin login required');const res=await fetch('/api/recruitfetchx',{headers:{Authorization:`Bearer ${await user.getIdToken()}`},cache:'no-store'});const result=await res.json();if(!res.ok||!result.success)throw Error(result.error||'Request failed');setData(result.data);}catch(e){setError(e.message);}finally{setBusy(false);}},[]);
 useEffect(()=>{load();},[load]);
 const table=(rows,cols)=><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{cols.map(c=><th className="p-2 bg-gray-100" key={c}>{c}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-b border-gray-200">{cols.map(c=><td key={c} className="p-2 break-words max-w-xs">{String(r[c]??'—')}</td>)}</tr>)}</tbody></table>{!rows.length&&<p className="p-3 text-gray-500">No records</p>}</div>;
 return <section className="space-y-4 text-gray-800">
 <div className="flex flex-wrap justify-between gap-2"><div><h1 className="text-2xl font-bold">RecruitFetchX AI V2.6</h1><p className="text-sm text-gray-500">Live Worker dashboard · Read-only</p></div><button disabled={busy} onClick={load} className="bg-green-600 text-white px-4 py-2 rounded-lg">{busy?'Loading…':'Refresh'}</button></div>
 {error&&<p role="alert" className="text-red-700">{error}</p>}
 {data&&<><div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[['Sources',data.sources.enabled],['Estimated spend',`₹${Number(data.usage.estimatedSpent).toFixed(2)}`],['Estimated remaining',`₹${Number(data.usage.estimatedRemaining).toFixed(2)}`],['Scheduler',data.automation.schedulerReady?'Ready':'Stopped']].map(([k,v])=><div key={k} className="border rounded-xl p-3"><p className="text-xs text-gray-500">{k}</p><p className="text-xl font-bold">{v}</p></div>)}</div>
 <p className="text-sm bg-gray-100 p-3 rounded">Activation: {data.automation.activationAt||'Not started'} · Auto publishing: {data.automation.blogPublishing?'Enabled':'Disabled'} · Costs are estimates, not actual billing.</p>
 <nav className="flex flex-wrap gap-2">{['Overview','Sources','Notice Queue','Verification','Freshness'].map(t=><button key={t} onClick={()=>setTab(t)} className={`px-3 py-2 rounded text-sm ${tab===t?'bg-green-600 text-white':'bg-gray-100'}`}>{t}</button>)}</nav>
 {tab==='Overview'&&table(Object.entries(data.usage).map(([key,value])=>({key,value})),['key','value'])}
 {tab==='Sources'&&table(data.sources.data,['id','name','official_domain','enabled','last_checked_at'])}
 {tab==='Notice Queue'&&table(data.candidates.data,['title','source_id','published_at','verification_status','blog_status'])}
 {tab==='Verification'&&table(data.candidates.data,['title','official_url','pdf_url','publication_evidence','verification_status'])}
 {tab==='Freshness'&&table(data.automation.freshness,['title','status','blogEligible'])}</>}
 </section>;
}
