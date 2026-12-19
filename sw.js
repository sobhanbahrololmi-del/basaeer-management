/* Service Worker — سامانه مدیریت بصائر
   فقط کش پوسته‌ی برنامه و کتابخانه‌ها؛ هیچ درخواست API (Supabase) و هیچ درخواست غیر GET را دستکاری نمی‌کند.
   برای انتشار نسخه‌ی جدید فایل‌ها، عدد VERSION را یکی زیاد کنید. */
const VERSION = 'v1';
const CORE = 'basair-core-' + VERSION;
const RUNTIME = 'basair-runtime-' + VERSION;
const SHELL = new URL('./index.html', self.location).href;
const PRECACHE = [
  './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png',
  './icons/maskable-192.png', './icons/maskable-512.png',
  './icons/apple-touch-icon.png', './icons/favicon-48.png', './icons/favicon-32.png'
];
const CDN_PRECACHE = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.47.10/dist/umd/supabase.js'];
const CDN_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

/* نسخه‌ی تمیز از پاسخ (بدون پرچم redirected) تا برای ناوبری قابل استفاده باشد */
async function clean(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: 200, statusText: 'OK', headers: res.headers });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const core = await caches.open(CORE);
    await Promise.all(PRECACHE.map(async (p) => {
      try {
        const res = await fetch(new Request(p, { cache: 'reload' }));
        if (res && res.ok) await core.put(new URL(p, self.location).href, await clean(res));
      } catch (e) {}
    }));
    const rt = await caches.open(RUNTIME);
    await Promise.all(CDN_PRECACHE.map(async (u) => {
      try {
        const res = await fetch(new Request(u, { mode: 'no-cors' }));
        if (res && (res.ok || res.type === 'opaque')) await rt.put(u, res);
      } catch (e) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('basair-') && k !== CORE && k !== RUNTIME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function navigate(req) {
  const cache = await caches.open(CORE);
  const net = fetch(req);
  const update = net.then(async (res) => {
    if (res && res.ok && res.type === 'basic') await cache.put(SHELL, await clean(res.clone()));
    return res;
  });
  update.catch(() => {});
  let res = null;
  try {
    res = await Promise.race([update, new Promise((r) => setTimeout(() => r(null), 4000))]);
  } catch (e) { res = null; }
  if (res) return res;
  const cached = await cache.match(SHELL);
  if (cached) return cached;
  try { return await update; } catch (e) { return Response.error(); }
}

async function cacheFirst(req) {
  const cache = await caches.open(CORE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) { return Response.error(); }
}

function swr(event) {
  const req = event.request;
  const job = (async () => {
    const cache = await caches.open(RUNTIME);
    const cached = await cache.match(req);
    const net = fetch(req).then((res) => {
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    event.waitUntil(net);
    return cached || (await net) || Response.error();
  })();
  return job;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') { event.respondWith(navigate(req)); return; }
    if (url.pathname.includes('/icons/') || url.pathname.endsWith('/manifest.webmanifest')) {
      event.respondWith(cacheFirst(req));
    }
    return;
  }
  if (CDN_HOSTS.includes(url.hostname)) event.respondWith(swr(event));
  /* هر چیز دیگر (از جمله *.supabase.co) مستقیم به شبکه می‌رود */
});
