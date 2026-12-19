import { homeSlider } from './client';

const seen = new Set();
let pending = new Map();
let timer;
let trackedFailure = null;

function flush(keepalive = false) {
  clearTimeout(timer);
  timer = null;
  const events = [...pending.values()];
  pending = new Map();
  const batches = [];
  if (trackedFailure) batches.push(trackedFailure);
  trackedFailure = null;
  while (events.length) batches.push({ id: crypto.randomUUID(), events: events.splice(0, 40) });
  for (const body of batches) {
    homeSlider('track', { body, keepalive }).catch(() => {
      if (!keepalive) trackedFailure = body;
    });
  }
}

export function trackBanner(slide, device, link = '') {
  if (!slide.version) return;
  if (!timer) timer = setTimeout(flush, 8000);
  const key = JSON.stringify([slide.id, slide.version, device, link]);
  const event = pending.get(key) || { slide: slide.id, version: slide.version, device, link, impressions: 0, sessions: 0, clicks: 0 };
  if (link) event.clicks = Math.min(20, event.clicks + 1);
  else {
    event.impressions = Math.min(20, event.impressions + 1);
    const sessionKey = 'homesliderx:' + slide.id + ':' + device;
    let first = !seen.has(sessionKey);
    try {
      if (sessionStorage.getItem(sessionKey)) first = false;
      else sessionStorage.setItem(sessionKey, '1');
    } catch { /* Fall back to the mounted browser session. */ }
    if (first) event.sessions = 1;
    seen.add(sessionKey);
  }
  pending.set(key, event);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(true); });
}
