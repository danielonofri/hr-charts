const CACHE = 'hr-charts-v1';
const SHELL = ['./', './index.html', './app.js', './manifest.json', './icon.svg'];

self.addEventListener('install', e => {
    e.waitUntil(
        caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', e => {
    e.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    const isApi = url.pathname.startsWith('/api/');
    const isShell = url.origin === self.location.origin && !isApi;
    const isCdn = url.hostname === 'cdnjs.cloudflare.com';

    if (isApi) return; // red directa

    if (isShell || isCdn) {
        e.respondWith(
            caches.match(req).then(cached => cached || fetch(req).then(resp => {
                const copy = resp.clone();
                caches.open(CACHE).then(c => c.put(req, copy));
                return resp;
            }))
        );
    }
});