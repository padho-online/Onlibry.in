let connection;
const leaseKey = (uid, slug) => JSON.stringify([uid ?? null, slug]);
const encoder = new TextEncoder();
const clockTolerance = 5 * 60000;

export function offlineBookPath(slug, unit, topic, question) {
  const params = new URLSearchParams();
  if (slug) params.set('book', slug);
  if (unit) params.set('unit', unit);
  if (topic) params.set('topic', topic);
  if (question) params.set('question', question);
  return '/books/offline/index.html' + (params.size ? '?' + params : '');
}

function open() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('onlibry-book-copies', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('leases', { keyPath: 'id' });
      request.result.createObjectStore('packages');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return connection;
}

async function transact(names, mode, operation) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(names, mode);
    const store = name => transaction.objectStore(name);
    const result = operation(store);
    transaction.oncomplete = () => resolve(result?.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function installOfflineReader() {
  if (!navigator.serviceWorker || !crypto.subtle) throw new Error('Offline reading is unavailable on this browser');
  const registration = await navigator.serviceWorker.register('/books/offline/sw.js', { scope: '/books/offline/', updateViaCache: 'none' });
  if (registration.active?.state === 'activated') return;
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) throw new Error('Offline reader installation is unavailable');
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Offline reader installation is taking too long')), 25000);
    function finish(error) {
      clearTimeout(timer);
      worker.removeEventListener('statechange', check);
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (worker.state === 'activated') finish();
      if (worker.state === 'redundant') finish(new Error('Offline reader installation did not complete'));
    }
    worker.addEventListener('statechange', check);
    check();
  });
}

export async function storeOfflineCopy({ book, lease, assets }, expectedUid) {
  if (lease.uid !== expectedUid || lease.version !== book.version || lease.expiresAt <= Date.now()) throw new Error('Offline account or book changed');
  const id = leaseKey(expectedUid, book.slug);
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const associated = encoder.encode(JSON.stringify([id, lease.version]));
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associated }, key, encoder.encode(JSON.stringify({ book, assets })));
  await transact(['leases','packages'], 'readwrite', store => {
    store('leases').put({ ...lease, id, slug: book.slug, title: book.title, lastSeen: Date.now() });
    store('packages').put({ key, iv, bytes }, id);
  });
}

export async function offlineCopies(uid) {
  const records = await transact(['leases'], 'readonly', store => store('leases').getAll());
  return records.filter(lease => lease.uid === uid || lease.uid === null);
}

export function removeOfflineCopy(id) {
  return transact(['leases','packages'], 'readwrite', store => {
    store('leases').delete(id);
    store('packages').delete(id);
  });
}

export function discardOtherAccounts(uid) {
  return transact(['leases','packages'], 'readwrite', store => {
    const leases = store('leases');
    const packages = store('packages');
    const request = leases.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (cursor.value.uid !== null && cursor.value.uid !== uid) {
        packages.delete(cursor.primaryKey);
        cursor.delete();
      }
      cursor.continue();
    };
  });
}

export function currentOfflineLease(record, now = Date.now()) {
  return now + clockTolerance >= Math.max(record.lastSeen, record.issuedAt) && now < record.expiresAt;
}

export function updateOfflineLease(record, fresh = record) {
  if (record.uid !== fresh.uid || record.version !== fresh.version) throw new Error('Offline publication changed');
  const now = Date.now();
  const updated = { ...record, issuedAt: fresh.issuedAt, expiresAt: fresh.expiresAt, lastSeen: Math.max(record.lastSeen, now) };
  return transact(['leases'], 'readwrite', store => {
    const leases = store('leases');
    const request = leases.get(record.id);
    request.onsuccess = () => {
      if (request.result?.version === record.version && request.result?.issuedAt <= updated.issuedAt) leases.put(updated);
    };
  }).then(() => updated);
}

export async function loadOfflineCopy(record) {
  if (!currentOfflineLease(record)) throw new Error('Reconnect to renew this offline copy');
  const encrypted = await transact(['packages'], 'readonly', store => store('packages').get(record.id));
  if (!encrypted) throw new Error('The downloaded book is unavailable on this device');
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: encrypted.iv,
    additionalData: encoder.encode(JSON.stringify([record.id, record.version])) }, encrypted.key, encrypted.bytes);
  return JSON.parse(new TextDecoder().decode(plaintext));
}
