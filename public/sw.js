// فقط پوسته اپ ذخیره می‌شود؛ داده بازار هرگز از این مسیر رد نمی‌شود (قیمت کهنه نشان داده نشود).
const CACHE = "parsis-app-v1", SHELL = new URL("./", self.location).pathname;
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.add(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("parsis-app") && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
const keep = (key, r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(key, c)); } return r; };
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== self.location.origin || !u.pathname.startsWith(SHELL)) return;
  if (e.request.mode === "navigate") e.respondWith(fetch(e.request).then((r) => keep(SHELL, r)).catch(() => caches.match(SHELL)));
  else if (u.pathname.includes("/assets/")) e.respondWith(caches.match(e.request).then((h) => h || fetch(e.request).then((r) => keep(e.request, r))));
});
