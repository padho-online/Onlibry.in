import { adPath, DISPLAY_SIZES, canShowAd } from '../config.js';

const active = new Map();
let initialized = false;
const displayPlacements = new Set(['homepage_top','homepage_middle','homepage_bottom','blog_top','blog_inline','blog_bottom','file_library','pdf_reader_inline','homepage_sidebar','blog_sidebar','blog_listing_sidebar']);

// Call only for a mounted, eligible placement. Returns an idempotent cleanup.
export function requestDisplayAd({id, placement, config, access, width, onState, timeoutMs=8000}) {
  if (!id || !displayPlacements.has(placement) || !canShowAd(config,placement,access) || !Number.isFinite(width) || width < 300 || active.has(id)) return () => {};
  const element = document.getElementById(id);
  if (!element) return () => {};
  const sizes = DISPLAY_SIZES.filter(([w,h]) => w <= width && (!placement.endsWith('_sidebar') || h>=250));
  if (!sizes.length) return () => {};
  const g = window.googletag = window.googletag || {cmd:[]};
  let slot, listener, service, stopped=false, timer;
  const cleanup = () => {
    if (stopped) return;
    stopped=true;
    clearTimeout(timer);
    active.delete(id);
    try { if(listener && service) service.removeEventListener('slotRenderEnded',listener); } catch {}
    try { if(slot) g.destroySlots([slot]); } catch {}
  };
  const fail = () => { if(stopped) return; cleanup(); onState?.('empty'); };
  active.set(id,cleanup);
  timer=setTimeout(fail,timeoutMs);
  try {
    g.cmd.push(() => {
      if(stopped) return;
      if(!element.isConnected || document.getElementById(id)!==element) {fail();return;}
      try {
        service=g.pubads();
        slot=g.defineSlot(adPath(placement),sizes,id);
        if(!slot) {fail();return;}
        slot.addService(service);
        listener=event=>{
          if(stopped || event.slot!==slot) return;
          if(event.isEmpty) {fail();return;}
          clearTimeout(timer);
          onState?.('filled');
        };
        service.addEventListener('slotRenderEnded',listener);
        if(!initialized) {g.enableServices();initialized=true;}
        g.display(id);
      } catch {fail();}
    });
  } catch {fail();}
  return cleanup;
}
