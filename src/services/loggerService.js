import { auth } from '../config/firebase';

let openedFile;
let lastVisit;

async function record(kind, path, detail = '', value = null) {
  try {
    const user = auth.currentUser;
    if (!user) return;
    const token = await user.getIdToken();
    await fetch('/api/indexx?engine=activity', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, path, detail: String(detail).slice(0, 240), value }),
      keepalive: true
    });
  } catch {
    // Analytics should never interrupt navigation or a save.
  }
}

export function logCurrentPageView(path = location.pathname) {
  const now = Date.now();
  if (lastVisit?.path === path && now - lastVisit.time < 1000) return;
  lastVisit = { path, time: now };
  return record('visit', path);
}

export function logSearch(query, resultCount, path = location.pathname) {
  const value = Number.isSafeInteger(resultCount) && resultCount >= 0 ? resultCount : null;
  if (query?.trim()) return record('search', path, query.trim(), value);
}

export function logFileViewStart(fileId, fileName) {
  openedFile = { fileId, fileName, path: location.pathname, started: Date.now() };
}

export function logFileViewClose() {
  const file = openedFile;
  openedFile = null;
  if (file) return record('file_read', file.path, file.fileName || file.fileId, Math.max(0, Math.floor((Date.now() - file.started) / 1000)));
}

export function logUserLogin() {
  return record('visit', '/login-success');
}

export function logSavedFile({ fileId, fileName, action }) {
  if (action === 'save' || action === 'unsave') return record(action, location.pathname, fileName || fileId);
}

// These actions are persisted by the cart and payment services.
export function logCartAction() {}
export function logUserPurchase() {}
export function logPaymentEvent() {}
