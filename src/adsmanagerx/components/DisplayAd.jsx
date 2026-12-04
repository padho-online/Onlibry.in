import {useEffect,useId,useRef,useState} from 'react';
import {canShowAd} from '../config.js';
import {requestDisplayAd} from '../services/gptService.js';

export default function DisplayAd({placement,config,access}) {
  const id='amx-'+useId().replace(/[^a-zA-Z0-9_-]/g,'');
  const host=useRef(null);
  const [state,setState]=useState('idle');
  const eligible=canShowAd(config,placement,access);
  useEffect(()=>{
    if(!eligible || !host.current) return;
    const el=host.current;
    let dispose=()=>{}, observer, started=false;
    const start=()=>{
      if(started) return;
      started=true;
      observer?.disconnect();
      dispose=requestDisplayAd({id,placement,config,access,width:el.clientWidth,onState:setState});
    };
    if(typeof IntersectionObserver==='function') {
      observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)) start();},{rootMargin:'300px'});
      observer.observe(el);
    } else start();
    return ()=>{observer?.disconnect();dispose();setState('idle');};
  },[eligible,id,placement]); // eligibility is the only config/access input used by the service
  if(!eligible) return null;
  return <div ref={host} style={{width:'100%',height:state==='filled'?undefined:0,overflow:state==='filled'?'visible':'hidden',textAlign:'center'}}>
    <div id={id} style={{display:'flex',justifyContent:'center'}} />
  </div>;
}
