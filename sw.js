// Service worker: network-first, so every new deploy is picked up on the next open.
// The __BUILD__ placeholder is replaced with the git commit SHA by the GitHub Action.
const VERSION = 'pahar-rush-__BUILD__';
const ASSETS = [
  './',
  './index.html',
  './game.js',
  './vendor/three.module.min.js',
  './manifest.webmanifest',
  './icons/logo.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './assets/low/tree_a.glb',
  './assets/low/tree_b.glb',
  './assets/low/tree_c.glb',
  './assets/hdr/forest_slope_1k.hdr',
  './assets/models/boulder_01/boulder_01_1k.gltf',
  './assets/models/rock_07/rock_07_1k.gltf',
  './assets/car/car.glb',
  './assets/truck/container-truck.glb',
  './vendor/addons/loaders/GLTFLoader.js',
  './vendor/addons/loaders/RGBELoader.js',
  './vendor/addons/utils/BufferGeometryUtils.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    try {
      const fresh = req.mode === 'navigate' ? req : new Request(req, { cache: 'no-cache' });
      const res = await fetch(fresh);
      if (res.ok) {
        const cache = await caches.open(VERSION);
        cache.put(req, res.clone());
      }
      return res;
    } catch (err) {
      const cached = await caches.match(req);
      if (cached) return cached;
      throw err;
    }
  })());
});
