import { createServer as createHttpServer } from "node:http";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createRecipeStore } from "./recipe-store.js";
import { createClassRouter } from "./class-routes.js";
import { createPublicPageHandler } from "./public-page.js";
import { requestLanguage } from "./messages.js";
import { createHttpExtractor, isHttpExtractorAvailable, normalizeRecipeText, translateRecipeText, useHttpExtractor } from "./http-extractor.js";
import { validateRecipeResult } from "./recipe-schema.js";
import { filtersFromParams, matchesRecipe } from "../shared/recipe-filter.js";
import { canonicalImportUrl, IMPORT_LINK_ERROR } from "../shared/import-link.js";
import { createRejectedLinkReporter } from "./rejected-links.js";
import { resolveShareLink } from "./share-links.js";
import { createScriptExtractor, isScriptAvailable } from "./script-extractor.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MAX_REQUEST_BYTES = 2048;
const MAX_TEXT_REQUEST_BYTES = 32 * 1024;
const MAX_RECIPE_TEXT_CHARS = 12_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMPORT_LIMIT = 10;
const IMPORT_WINDOW_MS = 60 * 60 * 1000;
const JWT_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
// The site admin is set by RECIPETOR_ADMIN_EMAIL (see .env.example). Read per
// request so tests can set it; with none set, nobody is admin.
function adminEmail() {
  return (process.env.RECIPETOR_ADMIN_EMAIL || "").trim().toLowerCase();
}

// Keep sessions valid across restarts: use RECIPETOR_JWT_SECRET when provided,
// otherwise persist a generated secret next to the database.
function loadJwtSecret() {
  if (process.env.RECIPETOR_JWT_SECRET) return process.env.RECIPETOR_JWT_SECRET;
  const databasePath = process.env.RECIPETOR_DB_PATH || "./data/recipetor.sqlite";
  if (databasePath === ":memory:") return randomBytes(32).toString("hex");

  const secretPath = resolve(dirname(databasePath), ".jwt-secret");
  try {
    const existing = readFileSync(secretPath, "utf8").trim();
    if (existing) return existing;
  } catch {
    // Generate and persist below.
  }

  const secret = randomBytes(32).toString("hex");
  try {
    mkdirSync(dirname(secretPath), { recursive: true });
    writeFileSync(secretPath, secret, { mode: 0o600 });
    console.log(`Generated JWT secret at ${secretPath}`);
  } catch (error) {
    console.warn("Could not persist JWT secret; sessions will end on restart:", error instanceof Error ? error.message : "Unknown error");
  }
  return secret;
}

const JWT_SECRET = loadJwtSecret();
const MIME_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".webmanifest", "application/manifest+json"],
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function base64UrlEncode(data) {
  return Buffer.from(data).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(data) {
  let base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4;
  if (pad) base64 += "=".repeat(4 - pad);
  return Buffer.from(base64, "base64").toString("utf8");
}

function base64UrlToBuffer(data) {
  let base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4;
  if (pad) base64 += "=".repeat(4 - pad);
  return Buffer.from(base64, "base64");
}

function signJwt(payload) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const signatureInput = `${header}.${body}`;
  const signature = createHmac("sha256", JWT_SECRET).update(signatureInput).digest();
  return `${signatureInput}.${base64UrlEncode(signature)}`;
}

function verifyJwt(token) {
  try {
    const [header, body, signature] = token.split(".");
    if (!header || !body || !signature) return null;
    const signatureInput = `${header}.${body}`;
    const expectedSignature = createHmac("sha256", JWT_SECRET).update(signatureInput).digest();
    const providedSignature = base64UrlToBuffer(signature);
    if (
      providedSignature.length !== expectedSignature.length ||
      !timingSafeEqual(providedSignature, expectedSignature)
    ) {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(body));
    if (payload.exp && payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function extractUser(request) {
  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7);
  return verifyJwt(token);
}

function extractUserId(request) {
  return extractUser(request)?.sub ?? null;
}

/** New passwords (create account, New password, Profile; DESIGN.md 4.7.1). Older, shorter ones still sign in. */
const MIN_PASSWORD_LENGTH = 8;
const PASSWORD_TOO_SHORT = "Password must be at least 8 characters.";

function sessionToken(user) {
  return signJwt({ sub: user.id, email: user.email, exp: Date.now() + JWT_EXPIRY_MS });
}

/**
 * Adding a recipe (link, typed text, retry, manual entry) needs a signed-in
 * account with a verified email. Returns the user id, or null after answering
 * 401 (not signed in) or 403 with requiresVerification (email not verified yet).
 */
function requireRecipeAuthor(request, response, store) {
  const userId = extractUserId(request);
  const user = userId ? store.getUserById(userId) : null;
  if (!user) {
    jsonResponse(response, 401, { error: "Sign in to add a recipe." });
    return null;
  }
  if (!user.emailVerified) {
    jsonResponse(response, 403, {
      error: "Verify your email to add a recipe.",
      requiresVerification: true,
      email: user.email,
    });
    return null;
  }
  return userId;
}

function isAdminRequest(request) {
  const admin = adminEmail();
  return Boolean(admin) && extractUser(request)?.email?.trim().toLowerCase() === admin;
}

// 401 only when there is no valid session; a valid session that isn't the
// admin gets 403, so the telemetry page can say so instead of "session expired".
function denyAdmin(request, response) {
  if (!extractUser(request)) {
    return jsonResponse(response, 401, { error: "Admin authentication required." });
  }
  if (!adminEmail()) {
    return jsonResponse(response, 403, { error: "No admin account is configured on the server." });
  }
  return jsonResponse(response, 403, { error: "This account isn't the site admin." });
}

/** An import link in its canonical form (shared/import-link.js), or a 400 saying which links work. */
export function canonicalizeImportUrl(input) {
  const canonical = canonicalImportUrl(input);
  if (!canonical) throw new HttpError(400, IMPORT_LINK_ERROR);
  return canonical;
}

// Privacy-safe access metadata: a coarse device class parsed from the
// User-Agent. No IP addresses, location, or personal data are recorded.
function deviceFromUserAgent(userAgent) {
  const value = String(userAgent || "");
  if (/iPad|Tablet|PlayBook|Silk/i.test(value)) return "tablet";
  if (/Mobi|iPhone|Android.*Mobile|Windows Phone/i.test(value)) return "mobile";
  return "desktop";
}

function jsonResponse(response, status, value) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

async function readJson(request, maxBytes = MAX_REQUEST_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, "Request is too large.");
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

function checkSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return;

  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new HttpError(403, "Request origin is not allowed.");
  }

  const configuredOrigin = process.env.RECIPETOR_ORIGIN;
  if (
    (configuredOrigin && parsedOrigin.origin !== configuredOrigin) ||
    (!configuredOrigin && parsedOrigin.host !== request.headers.host)
  ) {
    throw new HttpError(403, "Request origin is not allowed.");
  }
}

function sendStaticFile(request, response) {
  if (request.method !== "GET" && request.method !== "HEAD") return false;

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    return false;
  }

  const distDirectory = resolve(ROOT, "dist");
  const requestedPath = pathname === "/" ? "index.html" : pathname.slice(1);
  const filePath = resolve(distDirectory, requestedPath);
  if (filePath !== distDirectory && !filePath.startsWith(`${distDirectory}${sep}`)) return false;

  if (!existsSync(filePath)) {
    if (!extname(pathname) && existsSync(resolve(distDirectory, "index.html"))) {
      return sendFile(resolve(distDirectory, "index.html"), request, response);
    }
    return false;
  }
  return sendFile(filePath, request, response);
}

function sendMediaFile(request, response, mediaDirectory) {
  if (request.method !== "GET" && request.method !== "HEAD") return false;

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    return false;
  }
  if (!pathname.startsWith("/media/")) return false;

  const mediaRoot = resolve(mediaDirectory);
  const filePath = resolve(mediaRoot, pathname.slice("/media/".length));
  if (filePath === mediaRoot || !filePath.startsWith(`${mediaRoot}${sep}`)) return false;
  if (!existsSync(filePath)) return false;
  return sendFile(filePath, request, response);
}

function appVersion() {
  try {
    return JSON.parse(readFileSync(resolve(ROOT, "dist/commit-info.json"), "utf8")).hash ?? null;
  } catch {
    return null;
  }
}

/**
 * Files that keep their name from build to build. They must be checked every time, or browsers and
 * Cloudflare keep an old copy: an old sw.js means installed apps never update.
 */
const ALWAYS_CHECK = new Set(["sw.js", "commit-info.json", "manifest.webmanifest", "manifest.json"]);

function cacheControlFor(filePath, name) {
  if (name.endsWith(".html") || ALWAYS_CHECK.has(name)) return "no-cache";
  // Other files at the top of dist (icons, recipetor.svg) keep their name too, so a day, not a year.
  // Vite's assets/ have a content hash in the name, and media files a fresh id: those never change.
  if (dirname(filePath) === resolve(ROOT, "dist")) return "public, max-age=86400";
  return "public, max-age=31536000, immutable";
}

function sendFile(filePath, request, response) {
  const content = readFileSync(filePath);
  const name = basename(filePath);
  response.writeHead(200, {
    "Cache-Control": cacheControlFor(filePath, name),
    "Content-Length": content.length,
    "Content-Type": MIME_TYPES.get(extname(filePath)) || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(request.method === "HEAD" ? undefined : content);
  return true;
}

const defaultExtractor = useHttpExtractor()
  ? {
      backend: "http",
      extractRecipe: createHttpExtractor(),
      extractorAvailable: () => isHttpExtractorAvailable(),
    }
  : {
      backend: "script",
      extractRecipe: createScriptExtractor(),
      extractorAvailable: () => isScriptAvailable(),
    };

const DEFAULT_MEDIA_DIR = resolve(ROOT, "data/media");
// While the extractor is down, queued jobs wait and the queue checks again this often.
const EXTRACTOR_RECHECK_MS = 30_000;
const EXTRACTOR_WAIT_LABEL = "Waiting for the recipe extractor";

export function createServer({
  store,
  extractRecipe = defaultExtractor.extractRecipe,
  normalizeRecipe = normalizeRecipeText,
  // Retranslates a recipe after its text is edited (DESIGN.md 2.9); null where there is no extractor to ask.
  translateRecipe = useHttpExtractor() ? translateRecipeText : null,
  extractorAvailable = defaultExtractor.extractorAvailable,
  extractorBackend = defaultExtractor.backend,
  extractorRecheckMs = EXTRACTOR_RECHECK_MS,
  mediaDir = resolve(process.env.RECIPETOR_MEDIA_DIR || DEFAULT_MEDIA_DIR),
  distDir = resolve(ROOT, "dist"),
  now = () => Date.now(),
  // Follows an Instagram share link to its post.
  followShareLink = resolveShareLink,
} = {}) {
  if (!store) throw new Error("A recipe store is required.");
  const reportRejectedLink = createRejectedLinkReporter({ store, adminEmail, now });

  /** Translates a recipe again from its current text; a failure only leaves it untranslated. */
  async function retranslate(recipeId) {
    const before = store.getRecipe(recipeId, null, true);
    const editedAt = store.getRecipeRow(recipeId)?.updated_at;
    if (!before) return;
    try {
      const result = await translateRecipe(before);
      // Skip if the recipe changed again meanwhile; that edit asks for its own translations.
      if (store.getRecipeRow(recipeId)?.updated_at !== editedAt || Object.keys(result.translations).length === 0) return;
      store.saveRecipeTranslations(recipeId, result);
    } catch (error) {
      console.warn(`Retranslating recipe ${recipeId} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  const rateLimits = new Map();
  const classMediaDir = resolve(
    process.env.RECIPETOR_CLASS_MEDIA_DIR || resolve(dirname(mediaDir), "class-media"),
  );
  const mediaSecret = createHmac("sha256", JWT_SECRET).update("class-media").digest("hex");
  const classRouter = createClassRouter({
    store,
    readJson,
    jsonResponse,
    checkSameOrigin,
    classMediaDir,
    mediaSecret,
    isAdminRequest,
    now,
  });
  const publicPageHandler = createPublicPageHandler({
    store,
    distDir,
    now,
  });

  // Serial job queue - processes one job at a time across all users.
  // Jobs are always accepted. While the extractor is unavailable they stay
  // pending and the queue resumes once it is back (rechecked on a timer and
  // whenever /api/health or a new submission finds it available).
  const jobQueue = [];
  let isProcessing = false;
  let recheckTimer = null;
  let closed = false;

  async function isExtractorUp() {
    try {
      return Boolean(await extractorAvailable());
    } catch {
      return false;
    }
  }

  function markJobsWaiting() {
    for (const { jobId } of jobQueue) {
      store.updateExtractionJob(jobId, {
        status: "pending",
        stage: "queued",
        progress: 0,
        stageLabel: EXTRACTOR_WAIT_LABEL,
      });
    }
  }

  function scheduleRecheck() {
    if (recheckTimer || closed) return;
    recheckTimer = setTimeout(() => {
      recheckTimer = null;
      void processQueue();
    }, extractorRecheckMs);
    recheckTimer.unref?.();
  }

  function resumeQueue() {
    if (recheckTimer) {
      clearTimeout(recheckTimer);
      recheckTimer = null;
    }
    void processQueue();
  }

  async function processQueue() {
    if (isProcessing || jobQueue.length === 0 || closed) return;
    isProcessing = true;
    try {
      await drainQueue();
    } catch (error) {
      console.error("[queue] Queue stopped:", error instanceof Error ? error.message : "Unknown error");
    } finally {
      isProcessing = false;
    }
  }

  async function drainQueue() {
    while (jobQueue.length > 0 && !closed) {
      if (!(await isExtractorUp())) {
        console.warn(`[queue] Recipe extractor unavailable; ${jobQueue.length} job(s) waiting`);
        markJobsWaiting();
        scheduleRecheck();
        return;
      }
      const entry = jobQueue.shift();
      const { jobId, url, userId, reprocessRecipeId } = entry;
      try {
        store.updateExtractionJob(jobId, {
          status: "processing",
          stage: "queued",
          progress: 5,
          stageLabel: null,
          startedAt: new Date().toISOString(),
        });
        console.log(`[queue] Job ${jobId}: Starting extraction for ${url}`);

        store.updateExtractionJob(jobId, { status: "processing", stage: "fetching", progress: 10, stageLabel: "Fetching post" });

        const isTextJob = typeof url === "string" && url.startsWith("text:");
        if (isTextJob) {
          store.updateExtractionJob(jobId, { status: "processing", stage: "fetching", progress: 10, stageLabel: "Preparing text" });
        }

        store.updateExtractionJob(jobId, { status: "processing", stage: "extracting", progress: 30, stageLabel: isTextJob ? "Normalizing recipe" : "Extracting recipe" });
        const normalizeLogs = [];
        let extracted;
        try {
          if (isTextJob) {
            const sourceText = store.getExtractionJob(jobId)?.sourceText ?? "";
            // The model is nondeterministic: a response can fail validation one
            // run and pass the next. Retry transient failures once and keep
            // every attempt in the job logs so failures are never silent.
            // normalizeRecipe already validates the recipe and returns the
            // normalized shape (`steps`), so it must not be validated again.
            for (let attempt = 1; attempt <= 2 && !extracted; attempt += 1) {
              try {
                extracted = await normalizeRecipe(sourceText);
              } catch (error) {
                const message = error instanceof Error ? error.message : "Unknown error";
                normalizeLogs.push(`[normalize] attempt ${attempt} failed: ${message}`);
                const transient = /^(The recipe extractor returned|Could not parse)/.test(message);
                if (attempt === 2 || !transient) {
                  if (attempt === 1) {
                    normalizeLogs.push(`[normalize] not retrying: ${message}`);
                  }
                  throw error;
                }
                console.warn(`[queue] Job ${jobId}: normalization attempt ${attempt} failed (${message}); retrying`);
              }
            }
            normalizeLogs.push("[normalize] normalized successfully");
          } else {
            extracted = await extractRecipe(url, {
              onProgress: ({ stage, progress, label }) => {
                store.updateExtractionJob(jobId, {
                  status: "processing",
                  stage,
                  progress,
                  ...(label ? { stageLabel: label } : {}),
                });
              },
            });
          }
        } catch (error) {
          // The extractor went away mid-job: put the job back at the front
          // and wait for it, instead of failing a recipe that never got a try.
          if (!(await isExtractorUp())) {
            console.warn(`[queue] Job ${jobId}: recipe extractor became unavailable; job back in the queue`);
            jobQueue.unshift(entry);
            continue;
          }
          const errorMsg = error instanceof Error ? error.message : "Unknown extraction error";
          const thumbnailUrl =
            error && typeof error === "object" && typeof error.thumbnailUrl === "string"
              ? error.thumbnailUrl
              : null;
          const extractionLogs =
            error && typeof error === "object" && typeof error.logs === "string" ? error.logs : null;
          console.error(`[queue] Job ${jobId}: ${isTextJob ? "Normalization" : "Extraction"} failed:`, errorMsg);
          store.updateExtractionJob(jobId, {
            status: "failed",
            stage: "failed",
            progress: 100,
            stageLabel: null,
            errorMessage: `Extraction failed: ${errorMsg}`,
            ...(normalizeLogs.length > 0 ? { logs: normalizeLogs.join("\n") } : {}),
            ...(thumbnailUrl ? { thumbnailUrl } : {}),
            ...(extractionLogs ? { logs: extractionLogs } : {}),
          });
          continue;
        }

        store.updateExtractionJob(jobId, { status: "processing", stage: "saving", progress: 70, stageLabel: "Saving recipe" });
        console.log(`[queue] Job ${jobId}: Extraction finished, saving recipe`);

        const extractionLogs =
          extracted && typeof extracted === "object" && typeof extracted.extractorLogs === "string"
            ? extracted.extractorLogs
            : normalizeLogs.length > 0
              ? normalizeLogs.join("\n")
              : null;

        // Admin reprocessing: update the saved recipe in place; no new recipe, favorites or history.
        if (reprocessRecipeId) {
          const replaced = store.replaceExtractedContent(reprocessRecipeId, extracted);
          if (replaced.error) throw new Error(`The recipe to reprocess is gone (${replaced.error}).`);
          console.log(`[queue] Job ${jobId}: Recipe reprocessed: ${reprocessRecipeId}`);
          store.updateExtractionJob(jobId, {
            status: "completed",
            stage: "completed",
            progress: 100,
            stageLabel: null,
            recipeId: reprocessRecipeId,
            ...(extractionLogs ? { logs: extractionLogs } : {}),
          });
          continue;
        }

        const saved = store.saveImported(isTextJob ? null : url, extracted, userId);
        store.recordEvent(userId, isTextJob ? "text_entry" : "import", saved.recipe.id);
        console.log(`[queue] Job ${jobId}: Recipe saved: ${saved.recipe.id}, duplicate: ${saved.duplicate}`);

        // The creator and every watcher get the finished recipe favorited and
        // added to their history. Each watcher gets their own private copy so
        // one family's private recipe never appears in another family's list.
        for (const watcherId of store.listJobWatchers(jobId)) {
          const target =
            watcherId === userId
              ? saved.recipe.id
              : store.saveImported(isTextJob ? null : url, extracted, watcherId).recipe.id;
          if (store.addFavorite(watcherId, target)) {
            store.addToHistory(watcherId, target, "added");
          }
        }

        store.updateExtractionJob(jobId, {
          status: "completed",
          stage: "completed",
          progress: 100,
          stageLabel: null,
          recipeId: saved.recipe.id,
          ...(extractionLogs ? { logs: extractionLogs } : {}),
        });
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : "Unknown error";
        console.error(`[queue] Job ${jobId}: Failed:`, errorMsg);
        store.updateExtractionJob(jobId, {
          status: "failed",
          stage: "failed",
          progress: 100,
          stageLabel: null,
          errorMessage: `Extraction failed: ${errorMsg}`,
        });
      }
    }
  }

  function enqueueJob(jobId, url, userId, reprocessRecipeId = null) {
    jobQueue.push({ jobId, url, userId, reprocessRecipeId });
    // Process asynchronously; a new submission also rechecks a down extractor.
    if (!isProcessing) resumeQueue();
  }

  function clientAddress(request) {
    const forwarded = request.headers["cf-connecting-ip"] || request.headers["x-forwarded-for"];
    const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    return value?.split(",")[0].trim() || request.socket.remoteAddress || "unknown";
  }

  function checkImportRateLimit(request) {
    const key = clientAddress(request);
    const timestamp = now();
    const entry = rateLimits.get(key);

    if (!entry || timestamp - entry.start >= IMPORT_WINDOW_MS) {
      rateLimits.set(key, { start: timestamp, count: 1 });
      return;
    }
    if (entry.count >= IMPORT_LIMIT) {
      throw new HttpError(429, "Too many imports from this connection. Try again later.");
    }
    entry.count += 1;

    if (rateLimits.size > 1000) {
      for (const [address, limit] of rateLimits) {
        if (timestamp - limit.start >= IMPORT_WINDOW_MS) rateLimits.delete(address);
      }
    }
  }

  // Re-enqueue jobs that were pending or mid-extraction when the process stopped.
  try {
    for (const job of store.listRecoverableExtractionJobs()) {
      store.updateExtractionJob(job.id, { status: "pending", stage: "queued", progress: 0, errorMessage: null });
      console.log(`[queue] Recovered job ${job.id} for ${job.url}`);
      enqueueJob(job.id, job.url, job.createdBy, job.reprocessRecipeId);
    }
  } catch (error) {
    console.error("[queue] Could not recover pending jobs:", error instanceof Error ? error.message : "Unknown error");
  }

  async function handleRequest(request, response) {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const url = new URL(request.url, "http://localhost");
    request.userId = extractUserId(request);
    // The app says which language it shows; emails and pushes for "Same as phone" follow it (DESIGN.md 2.9).
    if (request.userId && request.headers["x-recipetor-language"]) {
      try {
        store.noteAppLanguage?.(request.userId, request.headers["x-recipetor-language"]);
      } catch {
        // Best effort; never fails a request.
      }
    }

    if (pathname === "/api/health" && request.method === "GET") {
      let available = false;
      try {
        available = Boolean(await extractorAvailable());
      } catch {
        available = false;
      }
      // The extractor is back: start waiting jobs now rather than at the next recheck.
      if (available && jobQueue.length > 0 && !isProcessing) resumeQueue();
      return jsonResponse(response, 200, {
        ok: true,
        extractorAvailable: available,
        extractor: { backend: extractorBackend },
      });
    }
    if (pathname === "/api/auth/register" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const email = body?.email?.toString().trim().toLowerCase();
      const password = body?.password?.toString();
      if (!email || !email.includes("@")) return jsonResponse(response, 400, { error: "Valid email required.", field: "email" });
      if (!password || password.length < MIN_PASSWORD_LENGTH) return jsonResponse(response, 400, { error: PASSWORD_TOO_SHORT, field: "password" });
      try {
        const user = store.createUser(email, password, body?.displayName ?? null, requestLanguage(request));
        // User created but email not verified - return info about verification
        return jsonResponse(response, 200, { 
          user: { id: user.id, email: user.email, displayName: user.displayName ?? null }, 
          requiresVerification: true,
          message: "Account created. Please check your email for a verification code." 
        });
      } catch (error) {
        if (error.message === "Email already registered") return jsonResponse(response, 409, { error: "Email already registered.", field: "email" });
        throw error;
      }
    }
    if (pathname === "/api/auth/verify-email" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const email = body?.email?.toString().trim().toLowerCase();
      const code = body?.code?.toString().trim();
      if (!email || !code) return jsonResponse(response, 400, { error: "Email and verification code required." });
      const result = store.verifyEmailCode(email, code);
      if (!result.success) return jsonResponse(response, 400, { error: result.message });
      return jsonResponse(response, 200, { message: result.message });
    }
    if (pathname === "/api/auth/resend-verification" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const email = body?.email?.toString().trim().toLowerCase();
      if (!email) return jsonResponse(response, 400, { error: "Email required." });
      const result = store.resendVerificationCode(email, requestLanguage(request));
      if (!result.success) return jsonResponse(response, 400, { error: result.message });
      return jsonResponse(response, 200, { message: result.message });
    }
    if (pathname === "/api/auth/forgot-password" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const email = body?.email?.toString().trim().toLowerCase();
      if (!email || !email.includes("@")) return jsonResponse(response, 400, { error: "Valid email required." });
      const result = store.createPasswordResetCode(email, requestLanguage(request));
      if (!result.success) return jsonResponse(response, 400, { error: result.message });
      return jsonResponse(response, 200, { message: result.message });
    }
    if (pathname === "/api/auth/reset-password" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const email = body?.email?.toString().trim().toLowerCase();
      const code = body?.code?.toString().trim();
      const newPassword = body?.newPassword?.toString();
      if (!email || !code || !newPassword) return jsonResponse(response, 400, { error: "Email, code, and new password required." });
      if (newPassword.length < MIN_PASSWORD_LENGTH) return jsonResponse(response, 400, { error: PASSWORD_TOO_SHORT, field: "password" });
      const result = store.verifyPasswordResetCode(email, code, newPassword);
      if (!result.success) return jsonResponse(response, 400, { error: result.message });
      return jsonResponse(response, 200, { message: result.message });
    }
    if (pathname === "/api/auth/resend-password-reset" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const email = body?.email?.toString().trim().toLowerCase();
      if (!email) return jsonResponse(response, 400, { error: "Email required." });
      const result = store.resendPasswordResetCode(email, requestLanguage(request));
      if (!result.success) return jsonResponse(response, 400, { error: result.message });
      return jsonResponse(response, 200, { message: result.message });
    }
    if (pathname === "/api/auth/login" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const email = body?.email?.toString().trim().toLowerCase();
      const password = body?.password?.toString();
      if (!email || !password) return jsonResponse(response, 400, { error: "Email and password required." });
      const user = store.verifyUser(email, password);
      if (!user) return jsonResponse(response, 401, { error: "Invalid email or password." });
      if (user.error === "EMAIL_NOT_VERIFIED") {
        return jsonResponse(response, 401, { error: user.message, requiresVerification: true, email });
      }
      const token = sessionToken(user);
      return jsonResponse(response, 200, {
        user: { id: user.id, email: user.email, displayName: user.displayName ?? null },
        token,
      });
    }
    if (pathname === "/api/auth/me" && request.method === "GET") {
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Not authenticated." });
      const user = store.getUserById(userId);
      if (!user) return jsonResponse(response, 404, { error: "User not found." });
      return jsonResponse(response, 200, {
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName ?? null,
          language: user.language ?? null,
          // Lets the app show admin-only rows; every admin route still checks on its own.
          isSiteAdmin: isAdminRequest(request),
        },
      });
    }
    if (pathname === "/api/auth/profile" && request.method === "PATCH") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Not authenticated." });
      const body = await readJson(request);
      let user = store.getUserById(userId);
      if (!user) return jsonResponse(response, 404, { error: "User not found." });
      // You › Profile (DESIGN.md 4.7.1). Everything is checked before anything is saved.
      const email = body?.email?.toString().trim().toLowerCase();
      const changesEmail = email !== undefined && email !== user.email;
      const newPassword = body?.newPassword?.toString();
      if (changesEmail && !email.includes("@")) return jsonResponse(response, 400, { error: "Valid email required.", field: "email" });
      if (changesEmail && store.getUserByEmail(email)) return jsonResponse(response, 409, { error: "Email already registered.", field: "email" });
      if (newPassword) {
        if (!store.checkUserPassword(userId, body.currentPassword)) {
          return jsonResponse(response, 403, { error: "That password isn't right.", field: "currentPassword" });
        }
        if (newPassword.length < MIN_PASSWORD_LENGTH) return jsonResponse(response, 400, { error: PASSWORD_TOO_SHORT, field: "newPassword" });
        store.updateUserPassword(userId, newPassword);
      }
      // The new address waits for its code; the old one stays in use until then.
      if (changesEmail) store.requestEmailChange(userId, email, requestLanguage(request));
      if (body && Object.hasOwn(body, "displayName")) user = store.updateUserDisplayName(userId, body.displayName);
      if (body && Object.hasOwn(body, "language")) user = store.updateUserLanguage(userId, body.language);
      return jsonResponse(response, 200, {
        user: { id: user.id, email: user.email, displayName: user.displayName ?? null, language: user.language ?? null },
        ...(changesEmail ? { pendingEmail: email } : {}),
      });
    }
    if (pathname === "/api/auth/confirm-email-change" && request.method === "POST") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Not authenticated." });
      const body = await readJson(request);
      const result = store.confirmEmailChange(userId, body?.code?.toString().trim());
      if (!result.success) return jsonResponse(response, 400, { error: result.message });
      const { user } = result;
      // The session names the email (the admin check reads it), so it is renewed with the new one.
      return jsonResponse(response, 200, {
        user: { id: user.id, email: user.email, displayName: user.displayName ?? null, language: user.language ?? null },
        token: sessionToken(user),
      });
    }
    if (pathname === "/api/auth/resend-email-change" && request.method === "POST") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Not authenticated." });
      const result = store.resendEmailChange(userId, requestLanguage(request));
      if (!result.success) return jsonResponse(response, 400, { error: result.message });
      return jsonResponse(response, 200, { message: result.message });
    }
    if (pathname === "/api/auth/delete-account" && request.method === "DELETE") {
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Not authenticated." });
      // A session alone is not enough to delete an account: confirm the password (DESIGN.md 4.7).
      const body = await readJson(request).catch(() => null);
      if (!store.checkUserPassword(userId, body?.password)) {
        return jsonResponse(response, 403, { error: "That password isn't right." });
      }
      const deleted = store.deleteUser(userId);
      if (!deleted) return jsonResponse(response, 404, { error: "User not found." });
      return jsonResponse(response, 200, { message: "Account deleted successfully" });
    }
    // Push notifications (DESIGN.md 5.6): the public key the browser subscribes with, and this device's subscription.
    if (pathname === "/api/push" && request.method === "GET") {
      return jsonResponse(response, 200, { enabled: store.push.enabled, publicKey: store.push.enabled ? store.push.publicKey : null });
    }
    if (pathname === "/api/push/subscription" && (request.method === "POST" || request.method === "DELETE")) {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Sign in to turn on notifications." });
      const body = await readJson(request);
      if (request.method === "DELETE") return jsonResponse(response, 200, store.push.unsubscribe(userId, body?.endpoint));
      if (!store.push.enabled) return jsonResponse(response, 503, { error: "Notifications aren't set up on this server." });
      const result = store.push.subscribe(userId, body?.subscription);
      if (result.error) return jsonResponse(response, 400, { error: "This browser sent a subscription Recipetor can't use." });
      return jsonResponse(response, 200, result);
    }
    if (pathname === "/api/recipes" && request.method === "GET") {
      const userId = extractUserId(request);
      const filters = filtersFromParams(url.searchParams);
      const recipes = store.list(userId, isAdminRequest(request)).filter((recipe) => matchesRecipe(recipe, filters));
      return jsonResponse(response, 200, { recipes });
    }
    const singleRecipeMatch = pathname.match(/^\/api\/recipes\/([^/]+)$/);
    if (singleRecipeMatch && request.method === "GET") {
      const recipeId = singleRecipeMatch[1];
      const userId = extractUserId(request);
      const recipe = store.getRecipe(recipeId, userId, isAdminRequest(request));
      if (!recipe) return jsonResponse(response, 404, { error: "Recipe not found." });
      return jsonResponse(response, 200, { recipe });
    }
    if (pathname === "/api/recipes/import" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      if (!canonicalImportUrl(body?.url)) reportRejectedLink({ input: body?.url, userId: extractUserId(request) });
      const link = canonicalizeImportUrl(body?.url);
      const userId = requireRecipeAuthor(request, response, store);
      if (!userId) return;
      const url = await followShareLink(link);
      console.log(`[import] URL: ${url}`);

      // Check if recipe already exists
      const existing = store.getBySource(url, userId, isAdminRequest(request));
      if (existing) {
        if (userId) {
          const completedJob = store
            .getExtractionJobsByUrl(url)
            .find((job) => job.status === "completed" && job.recipeId === existing.id);
          if (completedJob) store.addJobWatcher(completedJob.id, userId);
          if (store.addFavorite(userId, existing.id)) {
            store.addToHistory(userId, existing.id, "added");
          }
        }
        const recipe = store.getRecipe(existing.id, userId, isAdminRequest(request));
        return jsonResponse(response, 200, { recipe, duplicate: true, reason: "source" });
      }

      // Check for an active job for this URL first, so new submissions join
      // the retry instead of being blocked by an old failure.
      const existingJob = store.getExtractionJobByUrl(url);
      if (existingJob && existingJob.status !== "completed" && existingJob.status !== "failed") {
        if (userId) store.addJobWatcher(existingJob.id, userId);
        return jsonResponse(response, 200, {
          job: store.getPublicExtractionJob(existingJob.id, userId),
          message: "Recipe extraction already in progress. Check status endpoint for progress.",
        });
      }

      // A failed job stays visible for 24h. Ask the user before retrying it.
      const recentFailed = store.getRecentFailedJob(url);
      if (recentFailed) {
        if (userId) store.addJobWatcher(recentFailed.id, userId);
        return jsonResponse(response, 200, {
          alreadyFailed: true,
          job: store.getPublicExtractionJob(recentFailed.id, userId),
          message: "This link was tried before but it was not possible to extract the recipe.",
        });
      }

      // Only count real extraction work against the per-connection limit.
      checkImportRateLimit(request);

      // Create new extraction job
      const job = store.createExtractionJob(url, userId);

      // Add to serial queue
      enqueueJob(job.id, url, userId);

      return jsonResponse(response, 202, {
        job: {
          ...store.getPublicExtractionJob(job.id, userId),
          status: job.status,
          stage: job.stage,
          progress: job.progress,
        },
        message: "Extraction queued. Poll status endpoint for progress.",
      });
    }

    // Queue view - get all extraction jobs
    if (pathname === "/api/recipes/import/queue" && request.method === "GET") {
      const jobs = store.listPublicExtractionJobs(extractUserId(request), isAdminRequest(request));
      return jsonResponse(response, 200, { jobs });
    }

    // Retry a failed extraction without exposing the original URL.
    const retryMatch = pathname.match(/^\/api\/recipes\/import\/retry\/([^/]+)$/);
    if (retryMatch && request.method === "POST") {
      checkSameOrigin(request);
      const userId = requireRecipeAuthor(request, response, store);
      if (!userId) return;
      const result = store.retryExtractionJob(retryMatch[1], userId);
      if (result.error === "NOT_FOUND") return jsonResponse(response, 404, { error: "Job not found." });
      if (result.error === "NOT_FAILED") return jsonResponse(response, 409, { error: "This job did not fail." });
      if (result.error === "FORBIDDEN") return jsonResponse(response, 403, { error: "Only the job's owner or watchers can retry it." });
      enqueueJob(result.job.id, store.getExtractionJob(result.job.id).url, userId);
      return jsonResponse(response, 202, { job: result.job });
    }

    // Take a failed job off the signed-in person's own list.
    const dismissMatch = pathname.match(/^\/api\/recipes\/import\/dismiss\/([^/]+)$/);
    if (dismissMatch && request.method === "POST") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });
      const result = store.dismissFailedJob(dismissMatch[1], userId);
      if (result.error === "NOT_FOUND") return jsonResponse(response, 404, { error: "Job not found." });
      if (result.error === "NOT_FAILED") return jsonResponse(response, 409, { error: "This job did not fail." });
      return jsonResponse(response, 200, { ok: true });
    }

    // Queue pasted recipe text for AI normalization, like a link import.
    if (pathname === "/api/recipes/import/text" && request.method === "POST") {
      checkSameOrigin(request);
      const userId = requireRecipeAuthor(request, response, store);
      if (!userId) return;

      const body = await readJson(request, MAX_TEXT_REQUEST_BYTES);
      const text = typeof body?.text === "string" ? body.text.trim() : "";
      if (!text) return jsonResponse(response, 400, { error: "Paste a recipe first." });
      if (text.length > MAX_RECIPE_TEXT_CHARS) {
        return jsonResponse(response, 400, {
          error: `Recipe text must be under ${MAX_RECIPE_TEXT_CHARS.toLocaleString("en-US")} characters.`,
        });
      }

      const textUrl = store.textJobUrl(text);

      // A completed job for the same text already produced a recipe this user
      // can see: return it. Otherwise start a fresh job so each family gets
      // their own private copy.
      const completed = store
        .getExtractionJobsByUrl(textUrl)
        .find(
          (job) =>
            job.status === "completed" &&
            job.recipeId &&
            store.getRecipe(job.recipeId, userId, isAdminRequest(request)),
        );
      if (completed) {
        if (store.addFavorite(userId, completed.recipeId)) {
          store.addToHistory(userId, completed.recipeId, "added");
        }
        return jsonResponse(response, 200, {
          recipe: store.getRecipe(completed.recipeId, userId, isAdminRequest(request)),
          duplicate: true,
        });
      }

      // An active job for the same text exists: join it as a watcher.
      const existingJob = store.getExtractionJobByUrl(textUrl);
      if (existingJob && existingJob.status !== "completed" && existingJob.status !== "failed") {
        store.addJobWatcher(existingJob.id, userId);
        return jsonResponse(response, 200, {
          job: store.getPublicExtractionJob(existingJob.id, userId),
          message: "Recipe normalization already in progress. Check status endpoint for progress.",
        });
      }

      // A failed job stays visible for 24h. Ask the user before retrying it.
      const recentFailed = store.getRecentFailedJob(textUrl);
      if (recentFailed) {
        store.addJobWatcher(recentFailed.id, userId);
        return jsonResponse(response, 200, {
          alreadyFailed: true,
          job: store.getPublicExtractionJob(recentFailed.id, userId),
          message: "This text was tried before but the AI could not turn it into a recipe.",
        });
      }

      // Only count real normalization work against the per-connection limit.
      checkImportRateLimit(request);

      const job = store.createTextJob(text, userId);
      enqueueJob(job.id, job.url, userId);

      return jsonResponse(response, 202, {
        job: {
          ...store.getPublicExtractionJob(job.id, userId),
          status: job.status,
          stage: job.stage,
          progress: job.progress,
        },
        message: "Normalization queued. Poll status endpoint for progress.",
      });
    }

    // Save a manually entered recipe for a failed job, attaching its link.
    if (pathname === "/api/recipes/manual" && request.method === "POST") {
      checkSameOrigin(request);
      const userId = requireRecipeAuthor(request, response, store);
      if (!userId) return;

      const body = await readJson(request);
      const jobId = body?.jobId ? String(body.jobId) : "";
      if (!jobId) return jsonResponse(response, 400, { error: "A failed job is required." });
      const job = store.getExtractionJob(jobId);
      if (!job) return jsonResponse(response, 404, { error: "Job not found." });
      if (job.created_by && job.created_by !== userId && !store.isJobWatcher(jobId, userId)) {
        return jsonResponse(response, 403, { error: "Only the job's creator or a watcher can add this recipe." });
      }

      let recipe;
      try {
        recipe = validateRecipeResult(body?.recipe);
      } catch (error) {
        return jsonResponse(response, 400, {
          error: error instanceof Error ? error.message : "The recipe is invalid.",
        });
      }

      const saved = store.saveImported(job.url, recipe, userId, isAdminRequest(request));
      store.recordEvent(userId, "manual_entry", saved.recipe.id);
      store.linkExtractionJobToRecipe(jobId, saved.recipe.id);
      for (const watcherId of store.listJobWatchers(jobId)) {
        const target =
          watcherId === userId
            ? saved.recipe.id
            : store.saveImported(job.url, recipe, watcherId).recipe.id;
        if (store.addFavorite(watcherId, target)) {
          store.addToHistory(watcherId, target, "added");
        }
      }

      return jsonResponse(response, 200, {
        recipe: store.getRecipe(saved.recipe.id, userId, isAdminRequest(request)),
        job: store.getPublicExtractionJob(jobId, userId),
      });
    }

    // Get extraction job status by job ID
    if (pathname.match(/^\/api\/recipes\/import\/status\/([^/]+)$/) && request.method === "GET") {
      const jobId = pathname.match(/^\/api\/recipes\/import\/status\/([^/]+)$/)[1];
      const job = store.getPublicExtractionJob(jobId, extractUserId(request));
      if (!job) return jsonResponse(response, 404, { error: "Job not found." });
      return jsonResponse(response, 200, { job });
    }

    // Get extraction job status by URL (latest job for URL)
    if (pathname === "/api/recipes/import/status/by-url" && request.method === "GET") {
      const urlSearchParams = new URL(request.url, "http://localhost").searchParams;
      const url = urlSearchParams.get("url");
      if (!url) return jsonResponse(response, 400, { error: "URL parameter required." });
      try {
        const canonicalUrl = await followShareLink(canonicalizeImportUrl(url));
        const job = store.getExtractionJobByUrl(canonicalUrl);
        if (!job) return jsonResponse(response, 404, { error: "No extraction job found for this URL." });
        return jsonResponse(response, 200, { job: store.getPublicExtractionJob(job.id, extractUserId(request)) });
      } catch {
        return jsonResponse(response, 400, { error: IMPORT_LINK_ERROR });
      }
    }

    const ingredientMatch = pathname.match(/^\/api\/recipes\/([^/]+)\/ingredients\/(\d+)$/);
    if (ingredientMatch && request.method === "PATCH") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });

      const body = await readJson(request);
      const changes = body && typeof body === "object" && !Array.isArray(body) ? body : {};
      const result = store.updateIngredient(
        ingredientMatch[1],
        Number(ingredientMatch[2]),
        changes,
        userId,
        isAdminRequest(request),
      );
      if (result.error) {
        const messages = {
          NOT_FOUND: "Recipe not found.",
          FORBIDDEN: "Only the recipe's creator can edit it.",
          INVALID_RECIPE: "This recipe's ingredients cannot be edited.",
          INVALID_INDEX: "Ingredient not found.",
          NO_CHANGES: "Provide an amount or a unit.",
          INVALID_UNIT: "That unit is not supported.",
          INVALID_AMOUNT: "Amount must be a non-negative number.",
          INCOMPATIBLE_UNITS: "Those units cannot be converted.",
        };
        return jsonResponse(response, result.error === "NOT_FOUND" ? 404 : result.error === "FORBIDDEN" ? 403 : 400, {
          error: messages[result.error] ?? "Couldn't update the ingredient.",
        });
      }
      return jsonResponse(response, 200, { recipe: result.recipe });
    }

    // Edit a recipe: fields, steps, and source links. Only the recipe
    // owner (or site admin) may edit; group admins cannot publish or edit
    // another family's recipe.
    const editMatch = pathname.match(/^\/api\/recipes\/([^/]+)$/);
    if (editMatch && request.method === "PATCH") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });

      const body = await readJson(request, 64 * 1024);
      const changes = body && typeof body === "object" && !Array.isArray(body) ? body : {};
      if (Object.keys(changes).length === 0) {
        return jsonResponse(response, 400, { error: "No changes were provided." });
      }

      // Source links are edited transactionally through their own call.
      const { sourceUrls, ...fieldChanges } = changes;
      const hasSources = Object.hasOwn(changes, "sourceUrls");

      let result;
      if (Object.keys(fieldChanges).length > 0) {
        result = store.updateRecipe(editMatch[1], fieldChanges, userId, isAdminRequest(request));
        if (result.error) {
          const messages = {
            NOT_FOUND: "Recipe not found.",
            INVALID_TITLE: "Enter a recipe title of up to 150 characters.",
            INVALID_DESCRIPTION: "Description must be 500 characters or fewer.",
            INVALID_CATEGORY: "Choose a valid category.",
            INVALID_CUISINE: "Cuisine must be 50 characters or fewer.",
            INVALID_PREP: "Prep time must be 1-1440 minutes.",
            INVALID_PORTIONS: "Servings must be between 1 and 1000.",
            INVALID_STEPS: "Add 1-40 steps of up to 1500 characters each.",
            INVALID_INGREDIENTS: "Add 1-50 ingredients, each with a name of up to 250 characters.",
            INVALID_AMOUNT: "Amounts must be numbers from 0 to 100000.",
            INVALID_IMAGE: "The image reference is invalid.",
            INVALID_TAGS: "Tags must be a list of words.",
            FORBIDDEN: "Only the recipe's creator can edit it.",
            NO_CHANGES: "No changes were provided.",
          };
          return jsonResponse(
            response,
            result.error === "NOT_FOUND" ? 404 : result.error === "FORBIDDEN" ? 403 : 400,
            { error: messages[result.error] ?? "Couldn't update the recipe." },
          );
        }
      }

      if (hasSources) {
        const canonicalLinks = [];
        try {
          for (const url of Array.isArray(sourceUrls) ? sourceUrls : [sourceUrls]) {
            if (!canonicalImportUrl(url)) reportRejectedLink({ input: url, userId });
            canonicalLinks.push(await followShareLink(canonicalizeImportUrl(url)));
          }
        } catch (error) {
          return jsonResponse(response, 400, {
            error: error instanceof Error ? error.message : IMPORT_LINK_ERROR,
          });
        }
        const sourcesResult = store.updateRecipeSources(
          editMatch[1],
          canonicalLinks,
          userId,
          isAdminRequest(request),
        );
        if (sourcesResult.error) {
          const messages = {
            NOT_FOUND: "Recipe not found.",
            FORBIDDEN: "Only the recipe's creator can edit it.",
            INVALID_LINK: IMPORT_LINK_ERROR,
            LINK_IN_USE: "That link already belongs to another recipe.",
          };
          return jsonResponse(
            response,
            sourcesResult.error === "NOT_FOUND" ? 404 : sourcesResult.error === "FORBIDDEN" ? 403 : 400,
            { error: messages[sourcesResult.error] ?? "Couldn't update the links." },
          );
        }
        result = sourcesResult;
      }

      if (!result) {
        return jsonResponse(response, 400, { error: "No changes were provided." });
      }
      store.recordEvent(userId, "edit", editMatch[1]);
      // Edited text drops the old translations; ask for new ones in the background, so saving
      // stays quick. The recipe shows in its original until they arrive (DESIGN.md 2.9).
      if (translateRecipe && ["title", "description", "steps"].some((key) => Object.hasOwn(fieldChanges, key))) {
        retranslate(editMatch[1]);
      }
      return jsonResponse(response, 200, { recipe: result.recipe });
    }

    // Replace a recipe's image with an uploaded photo.
    const imageMatch = pathname.match(/^\/api\/recipes\/([^/]+)\/image$/);
    if (imageMatch && request.method === "POST") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });

      const contentType = String(request.headers["content-type"] || "");
      const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[contentType];
      if (!extension) {
        return jsonResponse(response, 415, { error: "Upload a JPEG, PNG, or WebP image." });
      }

      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_IMAGE_BYTES) throw new HttpError(413, "Image must be 5 MB or smaller.");
        chunks.push(chunk);
      }
      const image = Buffer.concat(chunks);
      if (image.length === 0) {
        return jsonResponse(response, 400, { error: "Upload an image file." });
      }

      const hash = createHash("sha256").update(image).digest("hex").slice(0, 32);
      const filename = `${hash}.${extension}`;
      mkdirSync(mediaDir, { recursive: true });
      writeFileSync(resolve(mediaDir, filename), image, { mode: 0o644 });
      const imageUrl = `/media/${filename}`;

      const result = store.updateRecipe(imageMatch[1], { imageUrl }, userId, isAdminRequest(request));
      if (result.error) {
        return jsonResponse(
          response,
          result.error === "NOT_FOUND" ? 404 : result.error === "FORBIDDEN" ? 403 : 400,
          { error: result.error === "FORBIDDEN" ? "Only the recipe's creator can change its photo." : "Couldn't update the recipe image." },
        );
      }
      return jsonResponse(response, 200, { recipe: result.recipe });
    }

    const deleteMatch = pathname.match(/^\/api\/recipes\/([^/]+)$/);
    if (deleteMatch && request.method === "DELETE") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });

      const owner = store.getRecipeOwner(deleteMatch[1]);
      if (owner === undefined) return jsonResponse(response, 404, { error: "Recipe not found." });
      // The site owner can remove any recipe. Otherwise only the original loader may remove it.
      if (!isAdminRequest(request) && owner !== userId) {
        return jsonResponse(response, 403, { error: "Only the recipe's creator or the site owner can delete it." });
      }

      const removed = store.deleteRecipe(deleteMatch[1]);
      if (removed?.classMediaFiles?.length) {
        for (const filename of removed.classMediaFiles) {
          try {
            unlinkSync(resolve(classMediaDir, filename));
          } catch {
            // Already gone.
          }
        }
      }
      if (removed?.mediaFiles?.length) {
        for (const filename of removed.mediaFiles) {
          try {
            unlinkSync(resolve(mediaDir, filename));
          } catch {
            // Already gone.
          }
        }
      }
      return jsonResponse(response, 200, { ok: true });
    }

    // Favorites endpoints
    if (pathname === "/api/favorites" && request.method === "GET") {
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });
      const favoriteIds = store.listFavorites(userId);
      return jsonResponse(response, 200, { favorites: favoriteIds });
    }

    if (pathname === "/api/favorites" && request.method === "POST") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });
      const body = await readJson(request);
      const recipeId = body?.recipeId?.toString();
      if (!recipeId) return jsonResponse(response, 400, { error: "recipeId is required." });
      // Checked as this person: their own private recipes and their class recipes can be favorited too.
      if (!store.getRecipe(recipeId, userId, isAdminRequest(request))) {
        return jsonResponse(response, 404, { error: "Recipe not found." });
      }
      const added = store.addFavorite(userId, recipeId);
      if (added) store.recordEvent(userId, "favorite", recipeId);
      return jsonResponse(response, 200, { added, recipeId });
    }

    const favoriteDeleteMatch = pathname.match(/^\/api\/favorites\/([^/]+)$/);
    if (favoriteDeleteMatch && request.method === "DELETE") {
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });
      const recipeId = favoriteDeleteMatch[1];
      store.removeFavorite(userId, recipeId);
      return jsonResponse(response, 200, { ok: true, recipeId });
    }

    // Rating endpoints
    const ratingMatch = pathname.match(/^\/api\/recipes\/([^/]+)\/rating$/);
    if (ratingMatch && (request.method === "PUT" || request.method === "DELETE")) {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });
      const recipeId = ratingMatch[1];
      // Check with the person, so their own private recipes count (rating one is not "not found").
      if (!store.getRecipe(recipeId, userId, isAdminRequest(request))) return jsonResponse(response, 404, { error: "Recipe not found." });

      if (request.method === "DELETE") {
        return jsonResponse(response, 200, { ok: true, ...store.removeRating(userId, recipeId) });
      }

      const body = await readJson(request);
      const rating = Number(body?.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return jsonResponse(response, 400, { error: "rating must be an integer from 1 to 5." });
      }
      const ratingResult = store.setRating(userId, recipeId, rating);
      store.recordEvent(userId, "rating", recipeId);
      return jsonResponse(response, 200, ratingResult);
    }

    // History endpoints
    if (pathname === "/api/history" && request.method === "GET") {
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });
      const history = store.getUserHistory(userId, isAdminRequest(request));
      return jsonResponse(response, 200, { history });
    }

    if (pathname === "/api/history" && request.method === "POST") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });
      const body = await readJson(request);
      const recipeId = body?.recipeId?.toString();
      if (!recipeId) return jsonResponse(response, 400, { error: "recipeId is required." });
      if (!store.getRecipe(recipeId, userId, isAdminRequest(request))) return jsonResponse(response, 404, { error: "Recipe not found." });
      const action = body?.action === "updated" ? "updated" : "added";
      store.addToHistory(userId, recipeId, action);
      return jsonResponse(response, 200, { ok: true, recipeId, action });
    }

    // Telemetry dashboard (admin only, linked from You â€º Admin for admins, opening in the browser). Built by Vite from telemetry.html.
    if (pathname === "/telemetry" && (request.method === "GET" || request.method === "HEAD")) {
      const file = [resolve(ROOT, "dist/telemetry.html")].find(existsSync);
      if (!file) return jsonResponse(response, 404, { error: "Not found." });
      return sendFile(file, request, response);
    }
    // App flow reference page (public, noindex, linked from You â€º Admin for admins). Built by Vite from appflow.html.
    if (pathname === "/appflow" && (request.method === "GET" || request.method === "HEAD")) {
      const file = [resolve(ROOT, "dist/appflow.html")].find(existsSync);
      if (!file) return jsonResponse(response, 404, { error: "Not found." });
      return sendFile(file, request, response);
    }
    if (pathname === "/api/telemetry" && request.method === "GET") {
      if (!isAdminRequest(request)) return denyAdmin(request, response);
      const data = store.telemetryData();
      return jsonResponse(response, 200, {
        ...data,
        status: {
          ok: true,
          version: appVersion(),
          uptimeSeconds: Math.round(process.uptime()),
          extractorBackend,
          extractorAvailable: await extractorAvailable(),
        },
      });
    }
    if (pathname === "/api/telemetry/clear-queue" && request.method === "POST") {
      checkSameOrigin(request);
      if (!isAdminRequest(request)) return denyAdmin(request, response);
      const removed = store.clearFinishedExtractionJobs();
      return jsonResponse(response, 200, { removed });
    }
    // Reprocess (admin): extract saved recipes again from their source link and update them in place
    // (ingredients, steps, nutrition; see store.replaceExtractedContent). Body: { recipeIds } or { all: true }.
    if (pathname === "/api/telemetry/recipes" && request.method === "GET") {
      if (!isAdminRequest(request)) return denyAdmin(request, response);
      return jsonResponse(response, 200, { recipes: store.listRecipesForAdmin() });
    }
    if (pathname === "/api/telemetry/reprocess" && request.method === "POST") {
      checkSameOrigin(request);
      if (!isAdminRequest(request)) return denyAdmin(request, response);
      const body = await readJson(request);
      const ids =
        body?.all === true
          ? store.listReprocessableRecipeIds()
          : Array.isArray(body?.recipeIds)
            ? body.recipeIds.filter((id) => typeof id === "string")
            : [];
      if (ids.length === 0) return jsonResponse(response, 400, { error: "recipeIds or all is required." });
      const adminId = extractUserId(request);
      const queued = [];
      const skipped = [];
      for (const recipeId of ids) {
        const result = store.createReprocessJob(recipeId, adminId);
        if (result.error) {
          skipped.push({ recipeId, reason: result.error });
          continue;
        }
        enqueueJob(result.job.id, result.job.url, adminId, recipeId);
        queued.push({ recipeId, jobId: result.job.id });
      }
      return jsonResponse(response, 202, { queued, skipped });
    }
    // Retry a failed job (admin), whoever added it; see store.retryFailedJobAsAdmin.
    const adminRetryMatch = pathname.match(/^\/api\/telemetry\/extraction\/([^/]+)\/retry$/);
    if (adminRetryMatch && request.method === "POST") {
      checkSameOrigin(request);
      if (!isAdminRequest(request)) return denyAdmin(request, response);
      const adminId = extractUserId(request);
      const { job, error } = store.retryFailedJobAsAdmin(adminRetryMatch[1], adminId);
      if (error === "NOT_FOUND") return jsonResponse(response, 404, { error: "Extraction not found." });
      if (error) {
        const reasons = {
          NOT_FAILED: "This job did not fail.",
          ALREADY_QUEUED: "It is already waiting or running.",
          ALREADY_DONE: "It has been extracted since.",
          NO_SOURCE: "The recipe or its source link is gone.",
        };
        return jsonResponse(response, 409, { error: reasons[error] ?? "This job can't be retried.", reason: error });
      }
      enqueueJob(job.id, job.url, job.reprocessRecipeId ? adminId : job.createdBy, job.reprocessRecipeId);
      return jsonResponse(response, 202, { jobId: job.id });
    }
    const extractionLogsMatch = pathname.match(/^\/api\/telemetry\/extraction\/([^/]+)\/logs$/);
    if (extractionLogsMatch && request.method === "GET") {
      if (!isAdminRequest(request)) return denyAdmin(request, response);
      const logs = store.getExtractionLogs(extractionLogsMatch[1]);
      if (logs === null) return jsonResponse(response, 404, { error: "Extraction not found." });
      const { url, sourceText } = store.getExtractionJob(extractionLogsMatch[1]);
      return jsonResponse(response, 200, { id: extractionLogsMatch[1], logs, url, sourceText });
    }
    if (pathname === "/api/events/app-open" && request.method === "POST") {
      checkSameOrigin(request);
      store.recordEvent(extractUserId(request), "app_open", null, {
        device: deviceFromUserAgent(request.headers["user-agent"]),
      });
      return jsonResponse(response, 200, { ok: true });
    }
    if (pathname === "/api/events/recipe-view" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const recipeId = body?.recipeId?.toString();
      if (!recipeId) return jsonResponse(response, 400, { error: "recipeId is required." });
      const viewerId = extractUserId(request);
      if (!store.getRecipe(recipeId, viewerId, isAdminRequest(request))) return jsonResponse(response, 404, { error: "Recipe not found." });
      store.recordEvent(viewerId, "recipe_view", recipeId, {
        device: deviceFromUserAgent(request.headers["user-agent"]),
      });
      return jsonResponse(response, 200, { ok: true });
    }
    if (pathname === "/api/events/search" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const term = typeof body?.term === "string" ? body.term.trim().slice(0, 80) : "";
      if (!term) return jsonResponse(response, 200, { ok: true });
      store.recordEvent(extractUserId(request), "search", null, { term });
      return jsonResponse(response, 200, { ok: true });
    }
    // The app turned down a pasted link before sending it: tell the admin.
    if (pathname === "/api/events/link-rejected" && request.method === "POST") {
      checkSameOrigin(request);
      const userId = extractUserId(request);
      if (!userId) return jsonResponse(response, 401, { error: "Authentication required." });
      const body = await readJson(request);
      if (typeof body?.link === "string") reportRejectedLink({ input: body.link, userId });
      return jsonResponse(response, 200, { ok: true });
    }
    if (pathname === "/api/events/share" && request.method === "POST") {
      checkSameOrigin(request);
      const body = await readJson(request);
      const recipeId = body?.recipeId?.toString();
      const sharerId = extractUserId(request);
      if (recipeId && store.getRecipe(recipeId, sharerId, isAdminRequest(request))) {
        store.recordEvent(sharerId, "share", recipeId, {
          device: deviceFromUserAgent(request.headers["user-agent"]),
        });
      }
      return jsonResponse(response, 200, { ok: true });
    }
    if (pathname.startsWith("/api/")) {
      if (await classRouter(request, response, pathname, url)) return;
      return jsonResponse(response, 404, { error: "API endpoint not found." });
    }
    if (publicPageHandler(request, response, pathname)) return;
    if (pathname.startsWith("/media/class/")) {
      if (await classRouter(request, response, pathname, url)) return;
    }
    if (sendMediaFile(request, response, mediaDir)) return;
    if (sendStaticFile(request, response)) return;
    return jsonResponse(response, 404, { error: "Not found." });
  }

  const server = createHttpServer((request, response) => {
    void handleRequest(request, response).catch((error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError ? error.message : "The request could not be completed.";
      if (!(error instanceof HttpError)) {
        console.error("API request failed:", error instanceof Error ? error.message : "Unknown error");
      }
      jsonResponse(response, status, { error: message });
    });
  });
  server.on("close", () => {
    closed = true;
    if (recheckTimer) clearTimeout(recheckTimer);
    recheckTimer = null;
  });
  return server;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  const databasePath = process.env.RECIPETOR_DB_PATH || "./data/recipetor.sqlite";
  const store = createRecipeStore(databasePath);
  const server = createServer({ store });
  const host = process.env.RECIPETOR_HOST || "127.0.0.1";
  const port = Number(process.env.RECIPETOR_PORT || 8787);

  server.listen(port, host, () => {
    console.log(`Recipetor API listening on http://${host}:${port}`);
    if (!adminEmail()) {
      console.warn(
        "[config] RECIPETOR_ADMIN_EMAIL is not set: nobody is admin (telemetry, report review and deleting any recipe are disabled).",
      );
    }
  });

  function shutdown() {
    const finish = () => {
      try {
        store.close();
      } catch {
        // The store may already be closed.
      }
      process.exit(0);
    };
    server.close(finish);
    server.closeAllConnections?.();
    setTimeout(finish, 5000).unref();
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
