// Instagram share links (instagram.com/share/CODE) hide which post they open. The server follows them
// to the post's own link, so a post shared this way is still found as "seen before" (DESIGN.md 4.5).
import { canonicalImportUrl, isInstagramShareLink } from "../shared/import-link.js";

const TIMEOUT_MS = 5000;
const MAX_HOPS = 3;

/**
 * The post behind a canonical Instagram share link; any other link comes back unchanged. Only
 * canonical share links are ever requested, so a redirect can't send the server anywhere else. When
 * Instagram doesn't answer with a post, the share link is kept: the extractor can follow it too.
 */
export async function resolveShareLink(link, { fetchImpl = fetch } = {}) {
  let current = link;
  try {
    for (let hop = 0; hop < MAX_HOPS && isInstagramShareLink(current); hop += 1) {
      const response = await fetchImpl(current, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const location = response.headers.get("location");
      const next = location ? canonicalImportUrl(new URL(location, current).href) : null;
      if (!next) return link;
      current = next;
    }
  } catch (error) {
    console.warn(`[import] Could not follow ${link}: ${error instanceof Error ? error.message : "Unknown error"}`);
    return link;
  }
  return isInstagramShareLink(current) ? link : current;
}
