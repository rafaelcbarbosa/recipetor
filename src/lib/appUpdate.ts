import { useSyncExternalStore } from "react";

/**
 * App updates (DESIGN.md 5.5). A new service worker installs in the background and waits; the app
 * shows "New version ready" and the worker only takes over when the person taps it, so a screen
 * that is open never swaps code under their feet.
 */

/** How often an app left open checks for a new version when it comes back to the front. */
const CHECK_EVERY_MS = 10 * 60 * 1000;

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();

function setWaiting(worker: ServiceWorker | null) {
  waiting = worker;
  for (const listener of listeners) listener();
}

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    void navigator.serviceWorker
      // "?v=2": Cloudflare held a year-old copy of /sw.js (it was sent as immutable), so installed
      // apps never saw a new worker. A new URL gets past that copy; the server now sends sw.js as no-cache.
      .register("/sw.js?v=2")
      .then((registration) => {
        // A worker already waiting when this page loaded: pages load network-first, so this page is
        // already the new version. Let the worker take over quietly, without asking or reloading.
        if (registration.waiting && navigator.serviceWorker.controller) {
          registration.waiting.postMessage({ type: "SKIP_WAITING" });
        }
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            // The first install has no controller: that is not an update.
            if (worker.state === "installed" && navigator.serviceWorker.controller) setWaiting(worker);
          });
        });
        // An installed app can stay open for days; look for a new version when it comes back.
        let lastCheck = Date.now();
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState !== "visible" || Date.now() - lastCheck < CHECK_EVERY_MS) return;
          lastCheck = Date.now();
          void registration.update().catch(() => undefined);
        });
      })
      .catch(() => undefined);
  });
}

/** Switch to the new version: the waiting worker takes over, then the page reloads once. */
export function applyUpdate() {
  if (!waiting) {
    window.location.reload();
    return;
  }
  navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
  waiting.postMessage({ type: "SKIP_WAITING" });
}

/** True while a new version is waiting for the person to tap "Update". */
export function useUpdateReady() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => waiting !== null,
  );
}
