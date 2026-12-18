/* Keeps a copy of the book on the iPad so it opens without Wi-Fi. */
'use strict';
const CACHE = 'tom-book-2';
const FILES = ['book.css', 'fonts.js', 'paper.js', 'ink.js', 'snow.js', 'book.js', 'icon.png', 'fonts/DancingScript.ttf'].map((f) => '/static/' + f);

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES);
    // The book page that is installing this worker.
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(open.map((c) => new URL(c.url).pathname).filter((p) => p.startsWith('/b/')).map((p) => cache.add(p)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const ours = url.origin === location.origin && (url.pathname.startsWith('/b/') || url.pathname.startsWith('/static/fonts/') || FILES.includes(url.pathname));
  // Fonts are saved as the book first uses them.
  if (e.request.method !== 'GET' || !ours) return;
  // Newest version if the server answers quickly, otherwise the saved copy.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(url.pathname);
    const network = fetch(e.request).then((res) => {
      if (res.ok) cache.put(url.pathname, res.clone());
      return res;
    });
    if (!saved) return network;
    const slow = new Promise((r) => setTimeout(() => r(saved), 3000));
    return Promise.race([network.then((res) => (res.ok ? res : saved), () => saved), slow]);
  })());
});
