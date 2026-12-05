const CACHE_NAME = "recipetor-shell-__COMMIT_HASH__";
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/manifest-dark.webmanifest",
  "/recipetor.svg",
  "/favicon.svg",
  "/icons/apple-touch-icon.png",
  "/icons/apple-touch-icon-dark.png",
  "/commit-info.json",
];
// Recently loaded recipes and the library list, for offline use (DESIGN.md 5.4). Kept apart from the
// shell so trimming it never evicts the app itself, kept across app updates, and cleared by the app
// when someone signs out.
const RECIPE_CACHE = "recipetor-recipes";
const RECIPE_LIMIT = 25;
const OFFLINE_HEADER = "X-Recipetor-Cache";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL)),
  );
  // No skipWaiting here: an update waits until the app's "New version ready" is tapped (DESIGN.md 5.5).
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("recipetor-shell-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // The library list and single recipes: network-first, so the app always gets live data when it
  // can. Offline, the last copy is served with OFFLINE_HEADER so the app still shows the connection
  // banner instead of mistaking stale data for a live answer.
  const recipeApi =
    request.method === "GET" &&
    url.origin === self.location.origin &&
    (url.pathname === "/api/recipes" ||
      (/^\/api\/recipes\/[^/]+$/.test(url.pathname) && url.pathname !== "/api/recipes/import"));
  if (recipeApi) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(RECIPE_CACHE).then(async (cache) => {
              await cache.delete(request);
              await cache.put(request, copy);
              // Oldest first: keep the most recent RECIPE_LIMIT responses.
              const keys = await cache.keys();
              for (const stale of keys.slice(0, Math.max(0, keys.length - RECIPE_LIMIT))) {
                await cache.delete(stale);
              }
            });
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(RECIPE_CACHE);
          const cached = await cache.match(request);
          if (!cached) throw new Error("The requested resource is unavailable offline.");
          const headers = new Headers(cached.headers);
          headers.set(OFFLINE_HEADER, "offline");
          return new Response(await cached.blob(), { status: cached.status, statusText: cached.statusText, headers });
        }),
    );
    return;
  }

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    // Other API responses are always live: caching them would hide outages
    // behind stale data and prevent the app from noticing a dropped connection.
    url.pathname.startsWith("/api/") ||
    // Private class photos use short-lived signed URLs. Never write them to
    // the shared cache where another person on the device could find them.
    url.pathname.startsWith("/media/class/") ||
    (request.mode !== "navigate" && !url.pathname.startsWith("/assets/"))
  ) {
    return;
  }

  // Network-first for navigation (HTML) - always check for updates
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Shared links (/share?url=…) are one-off pages: don't keep a copy of each.
          if (response.ok && url.pathname !== "/share") {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          const appShell = await caches.match("/");
          if (appShell) return appShell;
          throw new Error("The requested resource is unavailable offline.");
        }),
    );
    return;
  }

  // Cache-first for assets (JS, CSS, images) - they have hashes in filenames
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
    return;
  }

  // Default: network-first for everything else
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        throw new Error("The requested resource is unavailable offline.");
      }),
  );
});
// Push notifications (DESIGN.md 5.6). Every push shows a notification (iOS requires it) and sets the
// unread count on the app icon where the platform supports a badge.
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : "" };
  }
  const shown = self.registration.showNotification(message.title || "Recipetor", {
    body: message.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: message.tag || undefined,
    data: { url: typeof message.url === "string" && message.url.startsWith("/") ? message.url : "/notifications" },
  });
  const badge =
    typeof message.badge === "number" && "setAppBadge" in self.navigator
      ? (message.badge > 0 ? self.navigator.setAppBadge(message.badge) : self.navigator.clearAppBadge()).catch(() => undefined)
      : Promise.resolve();
  event.waitUntil(Promise.all([shown, badge]));
});

// Tapping a notification opens its page: in the Recipetor window that is already open when there is
// one (the app routes it without reloading), otherwise in a new window.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url || "/notifications";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) {
        open.postMessage({ type: "OPEN", path });
        return open.focus();
      }
      return self.clients.openWindow(path);
    }),
  );
});
