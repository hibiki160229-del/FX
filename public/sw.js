/* マネーゲーム — service worker (Web Push + never-cache API/HTML) */
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(Promise.resolve());
});

self.addEventListener("activate", (event) => {
  // Drop any caches from older SW builds so お知らせ / 仮損益 never stick
  // to a pre-keepalive empty JSON body after a publish.
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

/**
 * Network-only for same-origin navigations + /api/* — never respond from
 * Cache Storage. Push registration still works; we only refuse to serve
 * stale desk/API shells that made reflects look late or missing.
 */
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  const isApi = path.startsWith("/api/");
  const isNav = req.mode === "navigate" || req.destination === "document";
  if (!isApi && !isNav) return;
  event.respondWith(fetch(req, { cache: "no-store" }));
});

self.addEventListener("push", (event) => {
  let data = {
    title: "マネーゲーム",
    body: "新しいシグナルがあります",
    url: "/#notices",
    tag: "enmyaku-signal",
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    }
  } catch {
    try {
      const text = event.data && event.data.text();
      if (text) data.body = text;
    } catch {
      // ignore
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title || "マネーゲーム", {
      body: data.body || "",
      tag: data.tag || "enmyaku-signal",
      data: { url: data.url || "/#notices" },
      renotify: true,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/#notices";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    }),
  );
});
