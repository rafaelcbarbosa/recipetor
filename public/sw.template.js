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
// Offline copies for the signed-in person (DESIGN.md 5.4), kept apart from the shell so trimming
// them never evicts the app itself, kept across app updates, and cleared by the app on sign-out.
// RECIPE_CACHE: the account, Library list, favorites and history (always kept: the Library list holds
// every recipe the person can open, favorites included) plus the last RECIPE_LIMIT single recipes
// opened (shared links, Discover). MEDIA_CACHE: recipe photos, the last MEDIA_LIMIT used.
const RECIPE_CACHE = "recipetor-recipes";
const MEDIA_CACHE = "recipetor-media";
const RECIPE_LIMIT = 50;
const MEDIA_LIMIT = 300;
const OFFLINE_HEADER = "X-Recipetor-Cache";
// On a slow connection the saved copy is shown after this long while the network answer still
// updates it for next time.
const SLOW_MS = 4000;
const KEPT_API = new Set(["/api/auth/me", "/api/recipes", "/api/favorites", "/api/history"]);
const SINGLE_RECIPE = /^\/api\/(public\/)?recipes\/[^/]+$/;

function offlineApi(url) {
  if (KEPT_API.has(url.pathname)) return "kept";
  if (SINGLE_RECIPE.test(url.pathname) && url.pathname !== "/api/recipes/import") return "recipe";
  return null;
}

function recipePhoto(url) {
  // Private class photos use short-lived signed URLs: never kept.
  return url.pathname.startsWith("/media/") && !url.pathname.startsWith("/media/class/");
}

/** Keep the newest `limit` entries that match `trimmed` (cache keys are oldest first). */
async function trim(cache, limit, trimmed = () => true) {
  const keys = (await cache.keys()).filter((key) => trimmed(new URL(key.url)));
  for (const stale of keys.slice(0, Math.max(0, keys.length - limit))) await cache.delete(stale);
}

async function savedCopy(request, state) {
  const cached = await (await caches.open(RECIPE_CACHE)).match(request);
  if (!cached) return null;
  const headers = new Headers(cached.headers);
  headers.set(OFFLINE_HEADER, state);
  return new Response(await cached.blob(), { status: cached.status, statusText: cached.statusText, headers });
}

/**
 * Network first, so the app gets live data when it can. Offline, the saved copy is served with
 * OFFLINE_HEADER "offline" so the app shows the connection banner instead of mistaking stale data
 * for a live answer; on a slow connection it is served after SLOW_MS marked "slow".
 */
function networkFirst(event, kind) {
  const request = event.request;
  const network = fetch(request).then(async (response) => {
    if (response.ok) {
      const cache = await caches.open(RECIPE_CACHE);
      await cache.delete(request);
      await cache.put(request, response.clone());
      if (kind === "recipe") await trim(cache, RECIPE_LIMIT, (url) => offlineApi(url) === "recipe");
    }
    return response;
  });
  event.waitUntil(network.catch(() => undefined));
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS)).then(() => savedCopy(request, "slow"));
  return Promise.race([network, slow.then((copy) => copy ?? network)]).catch(async () => {
    const copy = await savedCopy(request, "offline");
    if (!copy) throw new Error("The requested resource is unavailable offline.");
    return copy;
  });
}

/** Recipe photos never change once uploaded (a new photo gets a new name): cache first. */
async function photo(request) {
  const cache = await caches.open(MEDIA_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
    await trim(cache, MEDIA_LIMIT);
  }
  return response;
}

/** The app asks to keep its favorite recipes' photos ready for offline use. */
async function keepPhotos(urls) {
  const cache = await caches.open(MEDIA_CACHE);
  for (const value of urls.slice(0, MEDIA_LIMIT)) {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin || !recipePhoto(url)) continue;
    if (await cache.match(url.href)) continue;
    try {
      const response = await fetch(url.href);
      if (response.ok) await cache.put(url.href, response);
    } catch {
      return; // Offline again: try next time.
    }
  }
  await trim(cache, MEDIA_LIMIT);
}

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
  if (event.data?.type === "KEEP_MEDIA" && Array.isArray(event.data.urls)) {
    event.waitUntil(keepPhotos(event.data.urls.filter((url) => typeof url === "string")));
  }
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

  if (request.method === "GET" && url.origin === self.location.origin) {
    const kind = offlineApi(url);
    if (kind && !url.search) {
      event.respondWith(networkFirst(event, kind));
      return;
    }
    if (recipePhoto(url) && !request.headers.has("Range")) {
      event.respondWith(photo(request));
      return;
    }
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
