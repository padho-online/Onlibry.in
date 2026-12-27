import { useEffect } from 'react';
import { startReadingSession } from './loggerService';

const FIRST_CHECKPOINT_MS = 30000;
const CHECKPOINT_INTERVAL_MS = 60000;

function observeReadingSession(report) {
  const openedAt = Date.now();
  const started = performance.now();
  let activeSince = null;
  let duration = 0;
  let nextCheckpoint = FIRST_CHECKPOINT_MS;
  let lastReportedDuration = 0;
  let timer;
  let closed = false;

  function snapshot(finished, urgent = finished) {
    const at = performance.now();
    const updatedAt = openedAt + Math.floor(at - started);
    const durationMs = Math.floor(duration + (activeSince === null ? 0 : at - activeSince));
    report({ opened_at_ms: openedAt, updated_at_ms: updatedAt,
      closed_at_ms: finished ? updatedAt : null, duration_ms: durationMs }, urgent);
    lastReportedDuration = durationMs;
    return durationMs;
  }

  function pause() {
    if (activeSince === null) return;
    duration += performance.now() - activeSince;
    activeSince = null;
    clearTimeout(timer);
  }

  function checkpoint() {
    if (closed || activeSince === null) return;
    const elapsed = duration + performance.now() - activeSince;
    if (elapsed >= nextCheckpoint) nextCheckpoint = snapshot(false) + CHECKPOINT_INTERVAL_MS;
    timer = setTimeout(checkpoint, Math.max(1, nextCheckpoint - elapsed));
  }

  function visibilityChanged() {
    if (closed) return;
    if (document.visibilityState !== 'visible') pauseAndSave();
    else if (!document.hasFocus()) pause();
    else if (activeSince === null) {
      activeSince = performance.now();
      checkpoint();
    }
  }

  function pauseAndSave() {
    pause();
    if (!closed && duration >= FIRST_CHECKPOINT_MS && Math.floor(duration) > lastReportedDuration) {
      nextCheckpoint = snapshot(false, true) + CHECKPOINT_INTERVAL_MS;
    }
  }

  function finish() {
    if (closed) return;
    closed = true;
    pause();
    snapshot(true);
  }

  function pageHidden(event) {
    if (event.persisted) pauseAndSave();
    else finish();
  }

  document.addEventListener('visibilitychange', visibilityChanged);
  window.addEventListener('focus', visibilityChanged);
  window.addEventListener('blur', pause);
  window.addEventListener('pagehide', pageHidden);
  window.addEventListener('pageshow', visibilityChanged);
  visibilityChanged();

  return () => {
    document.removeEventListener('visibilitychange', visibilityChanged);
    window.removeEventListener('focus', visibilityChanged);
    window.removeEventListener('blur', pause);
    window.removeEventListener('pagehide', pageHidden);
    window.removeEventListener('pageshow', visibilityChanged);
    finish();
  };
}

export function useReadingSession({ type, id, name, category, mode, owner }) {
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let stop;
    // React can replay an effect on the same mount before the reader has opened.
    queueMicrotask(() => {
      if (cancelled) return;
      const report = startReadingSession({ type, id, name, category, mode, owner });
      stop = observeReadingSession(report);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [type, id, name, category, mode, owner]);
}
