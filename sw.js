// Офлайн-кэш: пульт работает без интернета, связь с платой идёт по BLE.
const CACHE = "adau-ble-v81";
const FILES = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png",
  "fonts/inter-cyrillic.woff2", "fonts/inter-latin.woff2"];
const SCOPE = new URL(self.registration.scope);
const INDEX = new URL("index.html", SCOPE).href;
const SHELL = new Set(FILES.map(f => new URL(f, SCOPE).pathname));

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Кэшируем только оболочку пульта. Прошивка и манифест OTA (firmware.bin/json)
// идут строго из сети: их нельзя отдавать из старого кэша и копить по ?t=.
// HTML — всегда с проверкой у сервера (иначе браузер отдаёт свою копию
// до 10 минут и новые версии не видны). Остальные файлы оболочки — сначала
// сеть, при обрыве кэш. Для навигации офлайн отдаём index.html, а для
// недостающего файла — 503, а не HTML вместо скрипта/картинки.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== SCOPE.origin) return;
  if (url.pathname.endsWith("/firmware.bin") ||
      url.pathname.endsWith("/firmware.json")) return;

  const html = e.request.mode === "navigate" ||
               (e.request.destination === "document");
  const shell = SHELL.has(url.pathname);
  if (!html && !shell) return;

  const key = url.origin + url.pathname;
  const cacheKey = new Request(key);

  e.respondWith(
    fetch(e.request, html ? { cache: "no-cache" } : undefined)
      .then(r => {
        if (shell && r && r.ok && r.type === "basic") {
          const copy = r.clone();
          caches.open(CACHE).then(c => c.put(cacheKey, copy)).catch(() => {});
        }
        return r;
      })
      .catch(async () => {
        const hit = await caches.match(cacheKey);
        if (hit) return hit;
        if (html) {
          const idx = await caches.match(INDEX);
          if (idx) return idx;
        }
        return new Response("", { status: 503, statusText: "offline" });
      })
  );
});
