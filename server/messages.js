// Text the server writes itself (emails, push notifications, the fallback page) in the reader's
// language (DESIGN.md 2.9). It comes from the app's own catalogs in src/i18n, so the wording
// matches the app. Server messages only use plain {name} values, never plurals.
import en from "../src/i18n/en.json" with { type: "json" };
import ptBR from "../src/i18n/pt-BR.json" with { type: "json" };

const catalogs = { en, "pt-BR": ptBR };

/** "en" or "pt-BR" from any code ("pt", "pt-PT", "en-US"); null when it is neither. */
export function supportedLanguage(code) {
  const value = String(code ?? "").trim();
  if (/^pt(-|_|$)/i.test(value)) return "pt-BR";
  if (/^en(-|_|$)/i.test(value)) return "en";
  return null;
}

/**
 * The language of a request: the one the app says it is showing (X-Recipetor-Language), or else
 * the first of English or Portuguese in Accept-Language, as the app picks it from navigator.languages.
 */
export function requestLanguage(request) {
  const shown = supportedLanguage(request.headers?.["x-recipetor-language"]);
  if (shown) return shown;
  const header = String(request.headers?.["accept-language"] ?? "");
  for (const part of header.split(",")) {
    const language = supportedLanguage(part.split(";")[0]);
    if (language) return language;
  }
  return "en";
}

/** The person's language for emails and pushes: You › Language, or else the one their app last showed. */
export function userLanguage(user, fallback = "en") {
  return supportedLanguage(user?.language) ?? supportedLanguage(user?.app_language ?? user?.appLanguage) ?? fallback;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function lookup(language, key) {
  const text = catalogs[language]?.[key] ?? en[key];
  if (text === undefined) throw new Error(`Missing message ${key}`);
  return text;
}

/** Plain text, for subjects, push titles and bodies. <b>…</b> marks are dropped. */
export function text(language, key, values = {}) {
  return lookup(language, key)
    .replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""))
    .replace(/<\/?b>/g, "");
}

/** HTML, for email bodies: values are escaped and <b>…</b> becomes <strong>. */
export function html(language, key, values = {}) {
  return escapeHtml(lookup(language, key))
    .replace(/&lt;b&gt;/g, "<strong>")
    .replace(/&lt;\/b&gt;/g, "</strong>")
    .replace(/\{(\w+)\}/g, (_, name) => escapeHtml(values[name] ?? ""));
}
