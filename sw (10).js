// Saves the game on the device so it opens without internet
const CACHE = 'dune-strike-v15';
const three = 'https://cdn.jsdelivr.net/npm/three@0.187.0/';
const FILES = ['./', 'index.html', 'upgrades.js', 'manifest.webmanifest', 'icon-512.png',
  ...['build/three.module.js', 'build/three.core.js', ...['loaders/GLTFLoader', 'utils/SkeletonUtils', 'utils/BufferGeometryUtils',
    'objects/Sky', 'webxr/VRButton', 'environments/RoomEnvironment'].map(f => `examples/jsm/${f}.js`)].map(f => three + f),
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r187/examples/models/gltf/Soldier.glb'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('dune-strike-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const own = new URL(request.url).origin === location.origin;
  const keep = async () => {
    const response = await fetch(request);
    if (response.ok || response.type === 'opaque') (await caches.open(CACHE)).put(request, response.clone());
    return response;
  };
  // Your own files: newest first, saved copy when offline. Libraries and fonts never change: saved copy first.
  e.respondWith(own ? keep().catch(() => caches.match(request, { ignoreSearch: true }))
    : caches.match(request).then(hit => hit || keep()));
});
