const cacheName = 'zukidraw-app-v8';
const shell = [
  './', './index.html', './style.css', './studio.css', './app.js', './model.js',
  './paint.js', './studio.js', './storage.js', './download.js', './icons.js',
  './brushes.js', './fill.js', './tools-ui.js', './colors.js', './colors-ui.js', './colors.css',
  './viewport.js', './export.js', './export-worker.js',
  './taper.js', './edit-geometry.js', './selection.js', './rasters.js', './reference.js',
  './manifest.webmanifest', './assets/studio-art.webp', './assets/icon-192.png', './assets/icon-512.png',
  './assets/backdrop-studio.webp', './assets/backdrop-manga.webp', './assets/backdrop-museum.webp'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(key => key.startsWith('zukidraw-app-') && key !== cacheName).map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(cacheName).then(async cache => {
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch {
      return await cache.match(request) ||
        (request.mode === 'navigate' ? await cache.match(new URL('./index.html', self.registration.scope)) : null) ||
        Response.error();
    }
  }));
});
