import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {X} from 'lucide-react';
import {fetchUnlockOptions} from '../services/subscriptionService';

const tabs={plan:'plans',package:'packages',benefit:'benefits'};
const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});

export default function ExplanationOffersDialog({quota,paperTitle,onClose}){
  const dialog=useRef(null);
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const element=dialog.current;
    if(!element.open)element.showModal();
  },[]);
  useEffect(()=>{
    let active=true;
    fetchUnlockOptions({resourceType:quota.kind,resourceId:quota.paperId,action:'explanation'})
      .then(result=>{if(active)setData(result);})
      .catch(failure=>{if(active)setError(failure.message||'Plan suggestions could not be loaded.');});
    return ()=>{active=false;};
  },[quota.kind,quota.paperId]);
  const options=(data?.options||[]).filter(option=>tabs[option.kind]&&!option.owned).slice(0,6);
  return <dialog ref={dialog} onCancel={onClose}
    onClick={event=>{if(event.target===dialog.current)onClose();}}
    aria-labelledby="explanation-offer-title"
    className="m-auto max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/55">
    <div className="space-y-4 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="explanation-offer-title" className="text-lg font-bold">Unlock more explanations</h2>
          <p className="mt-1 text-sm text-slate-600">{paperTitle}</p>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100"><X size={19}/></button>
      </div>
      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{quota.message}</p>
      {!data&&!error&&<p role="status" className="text-sm text-slate-600">Finding eligible options…</p>}
      {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
      {data&&!options.length&&<p className="text-sm text-slate-600">{data.message||'No eligible explanation plans are available right now.'}</p>}
      {options.map(option=>{
        const search=new URLSearchParams({tab:tabs[option.kind],offer:option.id});
        return <div key={option.kind+'-'+option.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
          <div>
            <h3 className="font-semibold">{option.name}</h3>
            <p className="text-xs text-slate-600">{money.format(option.price)} · {option.validity==='lifetime'?'Lifetime':option.validity}</p>
            <p className="text-xs text-slate-600">{option.unlocks}</p>
          </div>
          <Link to={'/subscriptionx?'+search} onClick={onClose} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">View offer</Link>
        </div>;
      })}
    </div>
  </dialog>;
}
