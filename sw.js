/* WarungAds Studio Pro — Service Worker (scope: /app)
   - Halaman aplikasi: ambil versi TERBARU dari internet dulu, pakai cache hanya saat offline.
   - Ikon, foto sampel, font & library CDN: tampil cepat dari cache, diperbarui diam-diam.
   - Supabase (lisensi VIP), /api, checkout: selalu langsung ke internet, tidak pernah di-cache.
   Ganti angka VERSION setiap kali Anda ingin membersihkan cache lama. */
const VERSION = "warungads-v8.2";
const CORE = ["/app", "/manifest.webmanifest", "/app/icons/icon-192.png", "/app/icons/icon-512.png", "/app/icons/apple-touch-icon.png"];
const CDN_HOSTS = ["cdn.jsdelivr.net", "unpkg.com", "cdn.tailwindcss.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req, fallbackUrl) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(fallbackUrl || req, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(req, { ignoreSearch: true })) || (await cache.match(fallbackUrl || "/app")) || Response.error();
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  const net = fetch(req).then((res) => { if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api")) return;
    if (req.mode === "navigate" && url.pathname.startsWith("/app")) { e.respondWith(networkFirst(req, url.pathname === "/app" || url.pathname === "/app/" ? "/app" : undefined)); return; }
    if (/^\/(app\/icons|assets|app\/assets|vendor)\//.test(url.pathname) || url.pathname === "/manifest.webmanifest") { e.respondWith(staleWhileRevalidate(req)); return; }
    return;
  }
  if (CDN_HOSTS.includes(url.hostname)) e.respondWith(staleWhileRevalidate(req));
});
