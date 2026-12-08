import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { defaults } from '../../../algorithmx/rank';
import { requestAlgorithm, clearDiscovery } from '../../algorithmx/service';

const features={enabled:'AlgorithmX',home:'Homepage',files:'Files discovery',viewer:'Related files in the PDF viewer',
  reading:'Continue reading',recent:'Recently viewed',trending:'Trending'};
const sectionLabels={learning:'Continue Learning',recent:'Recently Viewed',recommended:'Recommended for You',
  trending:'Trending',interests:'Explore Your Interests',latest:'Latest Updates'};
const profiles=[['','New visitor'],['ssc','SSC aspirant'],['university','University student'],['bank','Banking aspirant'],['education','General reader']];
const field='block w-full rounded-md border border-slate-300 p-2';

export default function AlgorithmX() {
  const [config,setConfig]=useState(null);
  const [metrics,setMetrics]=useState(null);
  const [profile,setProfile]=useState('');
  const [rows,setRows]=useState([]);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const change=(key,value)=>setConfig(p=>({...p,[key]:value}));
  async function run(action,opts,apply,message) {
    setStatus('');
    setBusy(true);
    try {
      const data=await requestAlgorithm(action,{requireAuth:true,...opts});
      apply(data);
      setStatus(message);
    } catch(e){setStatus(e.message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    run('admin_algorithm_settings',{},res=>{setConfig(res.config);setMetrics(res.metrics);},'');
  },[]);
  if (!config) return <p role="status">{status||'Loading AlgorithmX…'}</p>;
  return <div className="max-w-5xl space-y-5 p-3">
    <h1 className="text-2xl font-bold">AlgorithmX</h1>
    {metrics&&<p className="text-sm text-slate-600">{metrics.profiles} preference records · {metrics.checkpoints} reading checkpoints · {metrics.trending} trending resources · {metrics.clicks || 0} recommendation clicks in 7 days</p>}
    {metrics?.processing && <p className="text-sm text-slate-600">Trend refresh {metrics.processing.status}
      {metrics.processing.completed_at ? ' · '+new Date(metrics.processing.completed_at).toLocaleString() : ''}</p>}
    <form className="space-y-4" onSubmit={e=>{
      e.preventDefault();
      run('admin_algorithm_settings',{method:'POST',body:config},res=>{setConfig(res.config);clearDiscovery();},'Settings saved.');
    }}>
      <fieldset disabled={busy} className="space-y-4">
        <section className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
          {Object.entries(features).map(([key,label])=><label key={key}><input className="mr-2" type="checkbox"
            checked={config[key]} onChange={e=>change(key,e.target.checked)}/>{label}</label>)}
        </section>
        <section className="grid gap-3 rounded-xl border p-4 sm:grid-cols-3">
          <h2 className="font-semibold sm:col-span-3">Homepage layout</h2>
          <label>Content selection<select className={field} value={config.mode} onChange={e=>change('mode',e.target.value)}>
            <option value="manual">Manual</option><option value="automatic">Automatic</option><option value="hybrid">Hybrid</option>
          </select></label>
          {config.mode==='hybrid'&&<label>Eligible category<input required className={field} maxLength={80}
            value={config.category} onChange={e=>change('category',e.target.value)}/></label>}
          {config.mode==='manual'&&<Link className="self-end text-green-800 underline" to="/admin/home">Open Homepage Editor</Link>}
          <ol className="space-y-2 sm:col-span-3">
            {config.homeSections.map((key,index)=><li key={key} className="flex flex-wrap items-center gap-2">
              <label className="flex-1"><input type="checkbox" className="mr-2" checked={!config.hiddenSections.includes(key)}
                onChange={e=>change('hiddenSections',e.target.checked?config.hiddenSections.filter(item=>item!==key):[...config.hiddenSections,key])}/>{sectionLabels[key]}</label>
              {[-1,1].map(offset=><button type="button" key={offset} disabled={!config.homeSections[index+offset]}
                className="rounded border px-2 disabled:opacity-40" aria-label={'Move '+sectionLabels[key]+(offset<0?' up':' down')}
                onClick={()=>{
                  const order=[...config.homeSections];
                  [order[index],order[index+offset]]=[order[index+offset],order[index]];
                  change('homeSections',order);
                }}>{offset<0?'↑':'↓'}</button>)}
            </li>)}
          </ol>
        </section>
        <section className="grid gap-3 rounded-xl border p-4 sm:grid-cols-3">
          <h2 className="font-semibold sm:col-span-3">Ranking settings</h2>
          {[['limit','Recommendations per shelf',1,16],['halfLife','Interest half-life (days)',1,90],
            ['diversity','Preferred items per category',1,16],['cacheSeconds','Catalog cache (seconds)',15,600]].map(([key,label,min,max])=>
              <label key={key}>{label}<input className={field} type="number" required min={min} max={max}
                value={config[key]} onChange={e=>change(key,e.target.valueAsNumber)}/></label>)}
          {['weights','activity'].map(group=><div key={group} className="grid gap-3 sm:col-span-3 sm:grid-cols-3">
            <h3 className="font-semibold sm:col-span-3">{group==='weights'?'Ranking weights':'Activity weights'}</h3>
            {Object.entries(config[group]).map(([key,value])=><label className="capitalize" key={key}>{key.replaceAll('_',' ')}
              <input className={field} type="number" required min={group==='activity'?-20:0} max={100} value={value}
                onChange={e=>change(group,{...config[group],[key]:e.target.valueAsNumber})}/></label>)}
          </div>)}
        </section>
        <div className="flex flex-wrap gap-3">
          <button className="rounded-md bg-green-700 px-4 py-2 text-white">Save settings</button>
          <button type="button" className="rounded-md border px-4 py-2" onClick={()=>setConfig(structuredClone(defaults))}>Reset to defaults</button>
          <button type="button" className="rounded-md border px-4 py-2" onClick={()=>
            run('admin_algorithm_refresh',{method:'POST'},()=>{},'Catalog cache cleared and trends rebuilt.')}>Refresh trends</button>
        </div>
      </fieldset>
    </form>
    <section className="space-y-3 rounded-xl border p-4">
      <h2 className="font-semibold">Recommendation preview</h2>
      <label>Test profile<select className={field} value={profile} onChange={e=>setProfile(e.target.value)}>
        {profiles.map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <button disabled={busy} className="rounded-md border px-4 py-2" onClick={()=>
        run('admin_algorithm_preview',{params:{profile}},res=>setRows(res.recommended),'Preview updated.')}>Run preview</button>
      <ol className="list-decimal pl-5">{rows.map(item=><li key={item.type+':'+item.id}>{item.name} · {item.score.toFixed(1)}{item.reason&&' · '+item.reason}</li>)}</ol>
    </section>
    <p role="status">{status}</p>
  </div>;
}
