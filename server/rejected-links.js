// Emails the site admin when someone's link is turned down, so missing link types get noticed.
import { emailShell } from "./class-store.js";
import { html, text, userLanguage } from "./messages.js";

const REPEAT_MS = 60 * 60 * 1000;
const HOURLY_LIMIT = 30;

/** The link in what was pasted, without the text around it; null when there is nothing like a link. */
export function rejectedLinkIn(input) {
  const value = String(input ?? "").slice(0, 4096);
  const link = value.match(/https?:\/\/\S+/i)?.[0] ?? value.match(/(?:^|\s)((?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#:]\S*)?)(?=\s|$)/i)?.[1];
  return link ? link.slice(0, 500) : null;
}

/**
 * report({ input, userId }) sends at most one email per person and link an hour (tapping Add again
 * isn't news), and HOURLY_LIMIT in all. Returns whether an email was sent off.
 */
export function createRejectedLinkReporter({ store, adminEmail, now = () => Date.now() }) {
  const sent = new Map();
  return function report({ input, userId }) {
    const link = rejectedLinkIn(input);
    const to = adminEmail();
    if (!link || !userId || !to) return false;
    const timestamp = now();
    for (const [key, at] of sent) if (timestamp - at >= REPEAT_MS) sent.delete(key);
    const key = `${userId} ${link}`;
    if (sent.has(key)) return false;
    if (sent.size >= HOURLY_LIMIT) {
      console.warn("[import] Rejected link not emailed: hourly limit reached.");
      return false;
    }
    sent.set(key, timestamp);
    const language = userLanguage(store.getUserById(store.getUserByEmail(to)?.id ?? ""));
    const subject = text(language, "email.linkRejected.subject");
    const body = `
      <p>${html(language, "email.linkRejected.body", { person: store.getUserById(userId)?.email ?? "?" })}</p>
      <p style="word-break: break-all;">${html(language, "email.linkRejected.link", { link })}</p>`;
    void Promise.resolve(store.sendEmail(to, subject, emailShell(subject, body, language))).catch(() => false);
    return true;
  };
}
