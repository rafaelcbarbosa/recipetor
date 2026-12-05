// Push notifications (DESIGN.md 5.6): Web Push to the devices where someone turned notifications on.
// Android (any browser), desktop browsers, and iPhone/iPad from iOS 16.4 when Recipetor is on the Home Screen.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import webpush from "web-push";

const MAX_SUBSCRIPTIONS_PER_USER = 10;
const PUSH_TTL_SECONDS = 24 * 60 * 60;

export function initPushSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id);
  `);
}

/**
 * The server's VAPID keys: RECIPETOR_VAPID_PUBLIC_KEY / RECIPETOR_VAPID_PRIVATE_KEY when set,
 * otherwise a pair generated once and kept next to the database (like the session secret).
 * Changing the keys ends every existing subscription, so they must survive restarts.
 */
export function loadVapidKeys(keysPath) {
  const { RECIPETOR_VAPID_PUBLIC_KEY: publicKey, RECIPETOR_VAPID_PRIVATE_KEY: privateKey } = process.env;
  if (publicKey && privateKey) return { publicKey, privateKey };
  if (keysPath && existsSync(keysPath)) {
    try {
      const saved = JSON.parse(readFileSync(keysPath, "utf8"));
      if (saved.publicKey && saved.privateKey) return saved;
    } catch {
      // Unreadable: make a new pair below.
    }
  }
  const keys = webpush.generateVAPIDKeys();
  if (keysPath) {
    try {
      mkdirSync(dirname(keysPath), { recursive: true });
      writeFileSync(keysPath, JSON.stringify(keys), { mode: 0o600 });
      console.log(`Generated push (VAPID) keys at ${keysPath}`);
    } catch (error) {
      console.warn("Could not keep the push keys; subscriptions will end on restart:", error instanceof Error ? error.message : error);
    }
  }
  return keys;
}

/** Sends with web-push. Resolves to the push service's status code; rejects with its statusCode on failure. */
export function createWebPushSender(keys, subject) {
  return (subscription, payload) =>
    webpush
      .sendNotification(subscription, payload, {
        TTL: PUSH_TTL_SECONDS,
        urgency: "normal",
        vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
      })
      .then((result) => result.statusCode);
}

function validSubscription(value) {
  const endpoint = value?.endpoint;
  const p256dh = value?.keys?.p256dh;
  const auth = value?.keys?.auth;
  if (typeof endpoint !== "string" || endpoint.length > 1024 || typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (p256dh.length > 200 || auth.length > 100) return null;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  // Push services are always https; refusing anything else keeps the server from posting to
  // addresses a client made up (its own network, plain http).
  if (url.protocol !== "https:" || url.port) return null;
  return { endpoint, p256dh, auth };
}

export function createPushStore(db, { publicKey = "", send = null, now = () => new Date().toISOString() } = {}) {
  const insert = db.prepare(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  );
  const forUser = db.prepare("SELECT * FROM push_subscriptions WHERE user_id = ? ORDER BY created_at ASC");
  const remove = db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?");
  const removeForUser = db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?");

  return {
    publicKey,
    enabled: Boolean(send && publicKey),

    /** Saves this device for the user. A device that changes account moves to the new one. */
    subscribe(userId, subscription) {
      const clean = validSubscription(subscription);
      if (!clean) return { error: "INVALID_SUBSCRIPTION" };
      insert.run(clean.endpoint, userId, clean.p256dh, clean.auth, now());
      // Keep the newest few devices per person.
      const all = forUser.all(userId);
      for (const stale of all.slice(0, Math.max(0, all.length - MAX_SUBSCRIPTIONS_PER_USER))) remove.run(stale.endpoint);
      return { subscribed: true };
    },

    unsubscribe(userId, endpoint) {
      if (typeof endpoint === "string") removeForUser.run(endpoint, userId);
      return { subscribed: false };
    },

    isSubscribed(userId, endpoint) {
      return typeof endpoint === "string" && forUser.all(userId).some((row) => row.endpoint === endpoint);
    },

    /**
     * Sends { title, body, url, tag, badge } to every device of the user. Never throws: a push that
     * fails must not break the action that caused it. Devices the push service no longer knows
     * (404/410) are forgotten.
     */
    async notify(userId, message) {
      if (!send) return 0;
      const payload = JSON.stringify(message);
      let delivered = 0;
      await Promise.all(
        forUser.all(userId).map(async (row) => {
          try {
            await send({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, payload);
            delivered += 1;
          } catch (error) {
            const status = error?.statusCode;
            if (status === 404 || status === 410) remove.run(row.endpoint);
            else console.warn(`[push] send failed (${status ?? "network"})`);
          }
        }),
      );
      return delivered;
    },
  };
}
