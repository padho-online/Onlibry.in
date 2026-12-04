import {adPath,canShowAd} from '../config.js';
const placements=new Set(['mock_test_start','mock_test_result','quiz_test_start','quiz_test_result']);
export function requestExamInterstitial({placement,config,access,timeoutMs=8000}) {
 if(!placements.has(placement)||!canShowAd(config,placement,access)) return ()=>{};
 const g=window.googletag=window.googletag||{cmd:[]};
 let slot,service,listener,stopped=false,timer;
 const stop=()=>{if(stopped)return;stopped=true;clearTimeout(timer);try{if(listener)service.removeEventListener('slotRenderEnded',listener);}catch{}try{if(slot)g.destroySlots([slot]);}catch{}};
 timer=setTimeout(stop,timeoutMs);
 try{g.cmd.push(()=>{if(stopped)return;try{
 service=g.pubads();slot=g.defineOutOfPageSlot(adPath(placement),g.enums.OutOfPageFormat.INTERSTITIAL);
 if(!slot){stop();return;}
 slot.addService(service);
 slot.setConfig({interstitial:{triggers:{navBar:false,unhideWindow:false,endOfArticle:false,inactivity:false}}});
 listener=e=>{if(e.slot!==slot)return;if(e.isEmpty)stop();else clearTimeout(timer);};
 service.addEventListener('slotRenderEnded',listener);g.enableServices();g.display(slot);
 }catch{stop();}});}catch{stop();}
 return stop;
}
