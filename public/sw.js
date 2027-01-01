// فقط پوسته اپ ذخیره می‌شود؛ داده بازار هرگز از این مسیر رد نمی‌شود (قیمت کهنه نشان داده نشود).
const CACHE = "parsis-app-v1", SHELL = new URL("./", self.location).pathname;
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.add(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("parsis-app") && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
const keep = (key, r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(key, c)); } return r; };
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== self.location.origin || !u.pathname.startsWith(SHELL)) return;
  // پوسته کهنه از حافظه مرورگر نشانی فایل‌هایی را می‌دهد که دیگر روی سایت نیستند؛ همیشه از سایت پرسیده می‌شود
  if (e.request.mode === "navigate") e.respondWith(fetch(SHELL, { cache: "no-cache" }).then((r) => keep(SHELL, r)).catch(() => caches.match(SHELL)));
  else if (u.pathname.includes("/assets/") && !u.pathname.endsWith(".bin")) e.respondWith(caches.match(e.request).then((h) => h || fetch(e.request).then((r) => keep(e.request, r))));
});
// اعلان: متن رمزشده را خود مرورگر باز می‌کند
self.addEventListener("push", (e) => { let m = {}; try { m = e.data.json(); } catch { m = { title: "پارسیس", body: "اپ را باز کن." }; } e.waitUntil(self.registration.showNotification(m.title || "پارسیس", { body: m.body || "", tag: m.tag, renotify: !!m.tag, icon: "icon-192-g2.png", badge: "icon-192-g2.png", dir: "rtl", lang: "fa", requireInteraction: !!m.urgent, vibrate: m.urgent ? [300, 100, 300] : [120] })); });
self.addEventListener("notificationclick", (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((c) => (c[0] ? c[0].focus() : self.clients.openWindow(SHELL)))); });
