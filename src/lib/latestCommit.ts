import { useEffect, useState } from "react";

/**
 * Build label status (DESIGN.md 3.15): compares the running build with the latest commit pushed to
 * GitHub, asked straight from the page. The repository is public, so no token is needed. GitHub
 * allows 60 such requests an hour per network: each page load asks once, then at most every 5 minutes.
 */

const LATEST_URL = "https://api.github.com/repos/rafaelcbarbosa/recipetor/commits/main";
const CACHE_KEY = "recipetor_latest_commit";
const CHECK_EVERY_MS = 5 * 60 * 1000;

export type BuildStatus =
  | { state: "unknown"; current: string }
  | { state: "latest"; current: string }
  | { state: "behind"; current: string; latest: string };

const HASH = /^[0-9a-f]{7,40}$/i;

/** Where the running build stands against the latest pushed commit (full or short hash). */
export function buildStatus(current: string, latestSha: string | null): BuildStatus {
  if (!latestSha || !HASH.test(current) || !HASH.test(latestSha)) return { state: "unknown", current };
  const latest = latestSha.toLowerCase();
  if (latest.startsWith(current.toLowerCase())) return { state: "latest", current };
  return { state: "behind", current, latest: latest.slice(0, current.length) };
}

/** The label text: "✓ abc1234" when up to date, "new > current" when a newer commit is pushed. */
export function buildLabelText(status: BuildStatus): string {
  if (status.state === "latest") return `✓ ${status.current}`;
  if (status.state === "behind") return `${status.latest} > ${status.current}`;
  return status.current;
}

type Cached = { sha: string; at: number };

function readCache(): Cached | null {
  try {
    const value = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null") as Cached | null;
    return value && typeof value.sha === "string" && typeof value.at === "number" ? value : null;
  } catch {
    return null;
  }
}

let inFlight: Promise<string | null> | null = null;
/** When this page last asked GitHub: 0 until the first ask, so every page load asks. */
let askedAt = 0;

/**
 * The latest commit on main. Every page load asks GitHub; while the page stays open, it asks again at
 * most every 5 minutes and uses the last answer in between. Null if GitHub never answered.
 */
export function fetchLatestCommit(): Promise<string | null> {
  const cached = readCache();
  if (askedAt && cached && Date.now() - askedAt < CHECK_EVERY_MS) return Promise.resolve(cached.sha);
  askedAt = Date.now();
  inFlight ??= fetch(LATEST_URL, { headers: { Accept: "application/vnd.github.sha" }, cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) return cached?.sha ?? null;
      const sha = (await response.text()).trim();
      if (!HASH.test(sha)) return cached?.sha ?? null;
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ sha, at: Date.now() }));
      } catch {
        // Storage full or blocked: still show the answer.
      }
      return sha;
    })
    .catch(() => cached?.sha ?? null)
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Keeps a build status current: on load and whenever the page comes back to the front. */
export function watchBuildStatus(current: string, onChange: (status: BuildStatus) => void): () => void {
  let active = true;
  const check = () => {
    void fetchLatestCommit().then((sha) => active && onChange(buildStatus(current, sha)));
  };
  const onVisible = () => document.visibilityState === "visible" && check();
  check();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    active = false;
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export function useBuildStatus(current: string): BuildStatus {
  const [status, setStatus] = useState<BuildStatus>({ state: "unknown", current });
  useEffect(() => watchBuildStatus(current, setStatus), [current]);
  return status;
}
