/* global self, caches, importScripts */
importScripts('./assets.js');

const prefix = 'onlibry-books-shell-';
const shell = '/books/offline/index.html';
const { version, paths } = self.OFFLINE_BOOK_BUILD;
const cacheName = prefix + version;
const allowed = new Set(paths.filter(path => path === shell || path.startsWith('/assets/')));

async function installShell() {
  const cache = await caches.open(cacheName);
  const list = [...allowed];
  for (let start = 0; start < list.length; start += 8) {
    const batch = list.slice(start, start + 8);
    await Promise.all(batch.map(async path => {
      const url = new URL(path, self.location.origin);
      const response = await fetch(url, { cache: 'reload', credentials: 'omit' });
      if (!response.ok || response.redirected) throw new Error('Offline asset is unavailable: ' + path);
      await cache.put(url.href, response);
    }));
  }
  await self.skipWaiting();
}
self.addEventListener('install', event => {
  event.waitUntil(installShell());
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !allowed.has(url.pathname)) return;
  event.respondWith(caches.open(cacheName).then(async cache => await cache.match(url.pathname) ?? fetch(event.request)));
});
