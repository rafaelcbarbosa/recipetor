import { apiFetch } from "./api";

/**
 * Push notifications on this device (DESIGN.md 5.6).
 * - Android (any browser) and desktop browsers: available in the browser and when installed.
 * - iPhone and iPad (iOS 16.4+): only once Recipetor is on the Home Screen.
 */
export type PushAvailability = "available" | "needs-home-screen" | "unsupported";
export type PushState = "on" | "off" | "blocked";

export function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isAppleMobile() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function pushAvailability(): PushAvailability {
  const capable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (capable) return "available";
  // Safari on iPhone/iPad only offers push to Home Screen apps.
  if (isAppleMobile() && !isStandalone()) return "needs-home-screen";
  return "unsupported";
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (pushAvailability() !== "available") return "off";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted") return "off";
  return (await currentSubscription()) ? "on" : "off";
}

function keyBytes(base64Url: string) {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/**
 * Turns notifications on for this device. Call it straight from a tap: iOS only shows the
 * permission prompt for a request that comes from one. Resolves to the new state.
 */
export async function turnOnPush(token: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "blocked";
  if (permission !== "granted") return "off";
  const { enabled, publicKey } = await apiFetch<{ enabled: boolean; publicKey: string | null }>("/api/push");
  if (!enabled || !publicKey) throw new Error("Notifications aren't set up on the server yet.");
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await apiFetch("/api/push/subscription", { method: "POST", token, body: JSON.stringify({ subscription: subscription.toJSON() }) });
  return "on";
}

/** Turns notifications off for this device (and tells the server, when signed in). */
export async function turnOffPush(token: string | null): Promise<PushState> {
  const subscription = pushAvailability() === "available" ? await currentSubscription() : null;
  if (!subscription) return "off";
  if (token) {
    await apiFetch("/api/push/subscription", { method: "DELETE", token, body: JSON.stringify({ endpoint: subscription.endpoint }) }).catch(
      () => undefined,
    );
  }
  await subscription.unsubscribe().catch(() => false);
  return "off";
}

/**
 * At sign-in and launch: a device that already has a subscription tells the server again, so it
 * belongs to whoever is signed in now and survives the server forgetting it.
 */
export async function refreshPush(token: string) {
  if (pushAvailability() !== "available" || Notification.permission !== "granted") return;
  const subscription = await currentSubscription();
  if (!subscription) return;
  await apiFetch("/api/push/subscription", { method: "POST", token, body: JSON.stringify({ subscription: subscription.toJSON() }) }).catch(
    () => undefined,
  );
}

/** The unread count on the app icon (installed apps on iOS 16.4+, Android Chrome, desktop). */
export function setIconBadge(count: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  if (!nav.setAppBadge) return;
  void (count > 0 ? nav.setAppBadge(count) : nav.clearAppBadge?.())?.catch(() => undefined);
}
