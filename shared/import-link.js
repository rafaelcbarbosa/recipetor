// Which links Recipetor can import a recipe from (DESIGN.md 4.5), shared by the server and the app so
// both agree. Each accepted link is reduced to one canonical form, so the same post shared twice (with
// tracking parameters, another host or the account name in the path) is found as "seen before".
//   Instagram  posts, reels, TV videos and share links (the server follows those to the post)
//   Facebook   reels, videos, watch links, fb.watch, share links and posts
//   TikTok     videos and photo posts, and the short vm./vt. links phones share

export const IMPORT_SOURCES = "Instagram, Facebook or TikTok";
export const IMPORT_LINK_ERROR = `Use a public ${IMPORT_SOURCES} post or video link.`;

const INSTAGRAM_HOSTS = new Set(["instagram.com", "www.instagram.com", "m.instagram.com", "instagr.am", "www.instagr.am"]);
const FACEBOOK_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "web.facebook.com",
  "mbasic.facebook.com",
  "fb.com",
  "www.fb.com",
]);
const FB_WATCH_HOSTS = new Set(["fb.watch", "www.fb.watch"]);
const TIKTOK_HOSTS = new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com"]);
const TIKTOK_SHORT_HOSTS = new Set(["vm.tiktok.com", "vt.tiktok.com"]);

const ID = "[A-Za-z0-9_-]+";

/** The canonical link for a parsed URL from a supported source, or null. Ignores query and hash except Facebook's ?v=. */
export function canonicalSourceUrl(url) {
  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  if (INSTAGRAM_HOSTS.has(host)) {
    // /share/CODE, /share/reel/CODE, /share/p/CODE: checked first, or "share" reads as an account name.
    const share = path.match(new RegExp(`^/share/(?:(p|reels?|tv)/)?(${ID})/?$`, "i"));
    if (share && (share[1] || !/^(p|reels?|tv)$/i.test(share[2]))) {
      const shareKind = share[1] ? `${share[1].toLowerCase().replace("reels", "reel")}/` : "";
      return `https://www.instagram.com/share/${shareKind}${share[2]}/`;
    }
    // Phones share links with the account name first (/name/reel/CODE/); /reels/ is the same as /reel/.
    const post = path.match(new RegExp(`^/(?:[A-Za-z0-9._]+/)?(p|reels?|tv)/(${ID})/?$`, "i"));
    if (!post) return null;
    const kind = post[1].toLowerCase() === "reels" ? "reel" : post[1].toLowerCase();
    return `https://www.instagram.com/${kind}/${post[2]}/`;
  }

  if (FB_WATCH_HOSTS.has(host)) {
    const code = path.match(new RegExp(`^/(${ID})/?$`));
    return code ? `https://fb.watch/${code[1]}/` : null;
  }

  if (FACEBOOK_HOSTS.has(host)) {
    const reel = path.match(/^\/reels?\/(\d+)\/?$/i);
    if (reel) return `https://www.facebook.com/reel/${reel[1]}/`;
    // A video has one id however it is linked: /watch?v=ID, /name/videos/ID, /name/videos/title/ID.
    if (/^\/watch\/?$/i.test(path)) {
      const v = url.searchParams.get("v");
      return v && /^\d+$/.test(v) ? `https://www.facebook.com/watch/?v=${v}` : null;
    }
    const video = path.match(/^\/[^/]+\/videos\/(?:[^/]+\/)?(\d+)\/?$/i);
    if (video) return `https://www.facebook.com/watch/?v=${video[1]}`;
    const share = path.match(new RegExp(`^/share/(r|v|p)/(${ID})/?$`, "i"));
    if (share) return `https://www.facebook.com/share/${share[1].toLowerCase()}/${share[2]}/`;
    const post = path.match(new RegExp(`^/([A-Za-z0-9.]+)/posts/(${ID})/?$`, "i"));
    if (post) return `https://www.facebook.com/${post[1]}/posts/${post[2]}/`;
    return null;
  }

  if (TIKTOK_HOSTS.has(host)) {
    const item = path.match(/^\/@([A-Za-z0-9._]+)\/(video|photo)\/(\d+)\/?$/i);
    if (item) return `https://www.tiktok.com/@${item[1]}/${item[2].toLowerCase()}/${item[3]}`;
    const short = path.match(new RegExp(`^/t/(${ID})/?$`));
    return short ? `https://www.tiktok.com/t/${short[1]}/` : null;
  }

  if (TIKTOK_SHORT_HOSTS.has(host)) {
    // Short links from the share sheet; the extractor follows them to the video.
    const code = path.match(new RegExp(`^/(${ID})/?$`));
    return code ? `https://${host}/${code[1]}/` : null;
  }

  return null;
}

/** Whether a canonical link is an Instagram share link, which redirects to the post it stands for. */
export function isInstagramShareLink(link) {
  return link.startsWith("https://www.instagram.com/share/");
}

/** Server check: an https link with no port, at most 2048 characters. Returns the canonical link or null. */
export function canonicalImportUrl(input) {
  if (typeof input !== "string" || input.length > 2048) return null;
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port) return null;
  return canonicalSourceUrl(url);
}

const LINK_IN_TEXT =
  /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:instagram\.com|instagr\.am|facebook\.com|fb\.com|fb\.watch|tiktok\.com)\/\S*/i;

/**
 * App check for what someone pasted or shared: picks the link out of surrounding text ("Watch this
 * reel… https://…"), adds a missing https://, and returns { url } (canonical) or { error, code }.
 * The app shows the error in the reader's language by its code (src/lib/recipeForm.ts).
 */
export function checkImportLink(input) {
  const trimmed = String(input ?? "").trim();
  if (!trimmed) return { error: "Paste a link first.", code: "empty" };
  const value = trimmed.match(LINK_IN_TEXT)?.[0] ?? trimmed;
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value.replace(/^http:/i, "https:") : `https://${value}`);
  } catch {
    return { error: "That isn't a complete link. Paste the whole link.", code: "incomplete" };
  }
  const canonical = canonicalSourceUrl(url);
  return canonical
    ? { url: canonical }
    : { error: `That doesn't look like an ${IMPORT_SOURCES} post or video link.`, code: "unsupported" };
}

/** The first supported link in shared text, or else the first link of any kind. */
export function findImportLink(text) {
  const supported = String(text ?? "").match(/https?:\/\/(?:[a-z0-9-]+\.)*(?:instagram\.com|instagr\.am|facebook\.com|fb\.com|fb\.watch|tiktok\.com)\/\S*/i);
  if (supported) return supported[0];
  return String(text ?? "").match(/https?:\/\/\S+/i)?.[0] ?? "";
}
