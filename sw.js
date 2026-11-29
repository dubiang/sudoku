const CACHE = 'sudoku-v13';
const ASSETS = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/update.js', './js/candidate-controls.js', './js/daily.js', './js/records.js', './js/generator-worker.js', './js/sudoku.js', './js/seeds.js',
  './icons/icon.svg', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'
];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const previous = await caches.keys();
    await (await caches.open(CACHE)).addAll(ASSETS.map(path => new Request(path, { cache: 'reload' })));
    // Published older pages have no update button. Activate this bridge release
    // so their next launch uses the new UI; later releases wait for the button.
    if (previous.some(key => /^sudoku-v(?:8|9|10)$/.test(key))) await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE && (key.startsWith('sudoku-') || key.startsWith('mama-sudoku-'))).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)));
});
