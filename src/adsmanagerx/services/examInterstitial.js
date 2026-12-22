import {adPath,canShowAd} from '../config.js';
const placements=new Set(['mock_test_start','mock_test_result','quiz_test_start','quiz_test_result']);
export function requestExamInterstitial({placement,config,access,timeoutMs=8000,onState}) {
 if(!placements.has(placement)||!canShowAd(config,placement,access)) return ()=>{};
 const networkCode=config?.providers?.google?.networkCode;
 const path=networkCode&&/^\d{8,24}$/.test(String(networkCode))?'/'+networkCode+'/'+placement:adPath(placement);
 const g=window.googletag=window.googletag||{cmd:[]};
 let slot,service,listener,stopped=false,timer;
 const stop=reason=>{if(stopped)return;stopped=true;clearTimeout(timer);try{if(listener)service.removeEventListener('slotRenderEnded',listener);}catch{/* ignore cleanup */}try{if(slot)g.destroySlots([slot]);}catch{/* ignore cleanup */}if(reason)onState?.(reason);};
 timer=setTimeout(()=>stop('empty'),timeoutMs);
 try{g.cmd.push(()=>{if(stopped)return;try{
 service=g.pubads();slot=g.defineOutOfPageSlot(path,g.enums.OutOfPageFormat.INTERSTITIAL);
 if(!slot){stop('empty');return;}
 slot.addService(service);
 slot.setConfig({interstitial:{triggers:{navBar:false,unhideWindow:false,endOfArticle:false,inactivity:false}}});
 listener=e=>{if(e.slot!==slot)return;if(e.isEmpty)stop('empty');else {clearTimeout(timer);onState?.('filled');}};
 service.addEventListener('slotRenderEnded',listener);g.enableServices();g.display(slot);
 }catch{stop('empty');}});}catch{stop('empty');}
 return ()=>stop();
}
