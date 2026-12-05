// オフラインでも動くように、アプリのファイルを保存しておく
const CACHE = 'melt-study-v1';
const FILES = [
  './', './index.html', './manifest.json', './css/style.css',
  './js/main.js', './js/ice.js', './js/session.js', './js/bgm.js', './js/rewards.js', './js/storage.js',
  './vendor/three.module.min.js', './vendor/RoomEnvironment.js',
  './icons/icon-192.png', './icons/icon-512.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
