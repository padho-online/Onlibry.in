import { adPath, DISPLAY_SIZES, PLACEMENTS, canShowAd } from '../config.js';

const active = new Map();
let initialized = false;
const INTERSTITIAL_PLACEMENTS = new Set(['mock_test_start','mock_test_result','quiz_test_start','quiz_test_result']);
const displayPlacements = new Set(PLACEMENTS.filter(placement => !INTERSTITIAL_PLACEMENTS.has(placement)));

export function isDisplayPlacement(placement) {
  return displayPlacements.has(placement);
}

export function availableDisplaySizes(width, placement) {
  if (!Number.isFinite(width) || width < 300) return [];
  return DISPLAY_SIZES.filter(([w, h]) => w <= width && (!placement.endsWith('_sidebar') || h >= 250));
}

export function canRequestDisplayAd({ placement, width }) {
  return isDisplayPlacement(placement) && availableDisplaySizes(width, placement).length > 0;
}

// Call only for a mounted, eligible placement. Returns an idempotent cleanup.
export function requestDisplayAd({id, placement, config, access, width, onState, timeoutMs=8000, networkCode}) {
  if (!id || !displayPlacements.has(placement) || !canShowAd(config,placement,access) || !Number.isFinite(width) || width < 300 || active.has(id)) return () => {};
  const element = document.getElementById(id);
  if (!element) return () => {};
  const sizes = availableDisplaySizes(width, placement);
  if (!sizes.length) return () => {};
  const g = window.googletag = window.googletag || {cmd:[]};
  let slot, listener, service, stopped=false, timer;
  const cleanup = () => {
    if (stopped) return;
    stopped=true;
    clearTimeout(timer);
    active.delete(id);
    try { if(listener && service) service.removeEventListener('slotRenderEnded',listener); } catch { /* ignore cleanup */ }
    try { if(slot) g.destroySlots([slot]); } catch { /* ignore cleanup */ }
  };
  const fail = () => { if(stopped) return; cleanup(); onState?.('empty'); };
  active.set(id,cleanup);
  timer=setTimeout(fail,timeoutMs);
  const path = networkCode && /^\d{8,24}$/.test(String(networkCode)) ? '/' + networkCode + '/' + placement : adPath(placement);
  try {
    g.cmd.push(() => {
      if(stopped) return;
      if(!element.isConnected || document.getElementById(id)!==element) {fail();return;}
      try {
        service=g.pubads();
        slot=g.defineSlot(path,sizes,id);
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
