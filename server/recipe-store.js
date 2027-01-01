import { createHash, randomBytes, randomUUID } from "node:crypto";
import { SUPPORTED_LANGS } from "./recipe-schema.js";
import { createTranslationReader } from "./recipe-translations.js";
import { mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import nodemailer from "nodemailer";
import { createClassStore, initClassSchema } from "./class-store.js";
import { createPublicStore, UNNAMED_ADDER } from "./public-store.js";
import { createPushStore, createWebPushSender, initPushSchema, loadVapidKeys } from "./push.js";
import { detectAllergens, resolveAllergens } from "./allergens.js";
import { html, supportedLanguage, text, userLanguage } from "./messages.js";

const FINISHED_JOB_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const COMPLETED_JOB_LIMIT = 10;
const RECIPE_CATEGORIES = new Set(["Breakfast", "Lunch", "Dinner", "Dessert", "Snack", "Other"]);

function createTransporter() {
  // Use local Postfix relay if available (no auth needed on localhost)
  // Falls back to SMTP_* env vars for external SMTP
  const host = process.env.SMTP_HOST || "localhost";
  const port = parseInt(process.env.SMTP_PORT || "25", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || user;

  const transportOptions = {
    host,
    port,
    secure: port === 465,
    // Skip verification for local Postfix
    tls: { rejectUnauthorized: false },
  };

  // Only add auth if credentials provided (for external SMTP)
  if (user && pass) {
    transportOptions.auth = { user, pass };
  }

  return nodemailer.createTransport(transportOptions);
}

let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = createTransporter();
  }
  return transporter;
}

function parseJsonArray(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function shortenUrl(url) {
  if (typeof url === "string" && url.startsWith("text:")) return "Pasted recipe";
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    const path = parsed.pathname.replace(/\/$/, "");
    return `${host}${path}`;
  } catch {
    return url;
  }
}

const TEXT_JOB_PREFIX = "text:";

function textJobUrl(text) {
  return `${TEXT_JOB_PREFIX}${createHash("sha256").update(text).digest("hex").slice(0, 16)}`;
}

function isActiveJob(row) {
  return row.status === "pending" || row.status === "processing";
}

async function sendEmail(to, subject, html) {
  const t = getTransporter();
  const from = process.env.SMTP_FROM || "recipetor <noreply@barbtech.com>";
  try {
    await t.sendMail({ from, to, subject, html });
    console.log("Email sent via Postfix to", to);
    return true;
  } catch (error) {
    console.error("Failed to send email:", error instanceof Error ? error.message : "Unknown error");
    return false;
  }
}

function defaultGenerateCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function sendCodeEmail(emailSender, to, subject, html, code, label) {
  void Promise.resolve(emailSender(to, subject, html))
    .then((delivered) => {
      // Keep local development usable when no SMTP relay is configured.
      if (delivered === false && process.env.NODE_ENV !== "production") {
        console.log(`[dev] ${label} for ${to}: ${code}`);
      }
    })
    .catch((error) => {
      console.error(`Failed to send ${label.toLowerCase()} email:`, error instanceof Error ? error.message : "Unknown error");
    });
}

/** People get this many wrong tries at an email-change code before they need a new one. */
const EMAIL_CHANGE_ATTEMPTS = 5;

/** A code email in the person's language (DESIGN.md 2.9): "verify", "change" (new address) or "reset", first send or resend. */
function codeEmail(language, kind, code, resend = false) {
  const subjectKey = kind !== "reset" ? (resend ? "email.verify.resendSubject" : "email.verify.subject") : resend ? "email.reset.resendSubject" : "email.reset.subject";
  const introKey = kind === "change" ? "email.change.intro" : kind === "verify" ? "email.verify.intro" : resend ? "email.reset.resendIntro" : "email.reset.intro";
  return {
    subject: text(language, subjectKey),
    html: `
    <div lang="${language}" style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <h2 style="color: #333;">${html(language, kind !== "reset" ? "email.verify.title" : "email.reset.title")}</h2>
      <p>${html(language, introKey)}</p>
      <div style="background: #f5f5f5; padding: 20px; border-radius: 8px; text-align: center; margin: 20px 0;">
        <span style="font-size: 32px; font-weight: bold; letter-spacing: 4px; color: #333;">${code}</span>
      </div>
      <p>${html(language, "email.code.expires")}</p>
      <p>${html(language, "email.code.ignore")}</p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #666; font-size: 12px;">Recipetor</p>
    </div>
  `,
  };
}

const PREPARATION_WORDS = new Set([
  "chopped", "diced", "minced", "sliced", "crushed", "grated", "shredded",
  "fresh", "large", "small", "medium", "finely", "roughly", "divided",
  "optional", "drained", "rinsed", "dried", "softened", "melted",
]);
const UNITS = new Set([
  "cup", "cups", "tablespoon", "tablespoons", "tbsp", "teaspoon", "teaspoons",
  "tsp", "ounce", "ounces", "oz", "pound", "pounds", "lb", "lbs", "gram",
  "grams", "g", "kilogram", "kg", "milliliter", "milliliters", "ml", "liter",
  "liters", "l", "pinch", "pinches", "clove", "cloves", "can", "cans",
  "package", "packages", "pkg", "slice", "slices", "piece", "pieces",
]);

function normalizeText(value) {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeIngredient(value) {
  const text = typeof value === "string" ? value : value.name;
  const words = normalizeText(text.replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/g, " "))
    .replace(/^\d+(?:\s+\d+\/\d+|[/.]\d+)?\s*/, "")
    .split(" ")
    .filter((word) => word && !UNITS.has(word) && !PREPARATION_WORDS.has(word));
  return words
    .map((word) => word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word)
    .join(" ");
}

// A slightly looser key used only for cross-recipe nutrition lookup. It also
// drops cooking methods and qualifiers so "large eggs, boiled" can match "egg".
const NUTRITION_STOP_WORDS = new Set([
  "baked", "boiled", "cooked", "fried", "grilled", "minute", "min", "raw",
  "roasted", "sauteed", "simmered", "steamed", "toasted", "light", "lowfat",
  "nonfat", "skim", "sweetened", "unsweetened",
]);

const SINGULAR_EXCEPTIONS = new Set(["asparagus", "citrus", "couscous", "hummus", "molasses"]);

function nutritionKey(value) {
  return normalizeIngredient(value)
    .split(" ")
    .filter((word) => word && !NUTRITION_STOP_WORDS.has(word) && !/^\d+$/.test(word))
    .map((word) =>
      word.length > 3 && word.endsWith("s") && !word.endsWith("ss") && !SINGULAR_EXCEPTIONS.has(word)
        ? word.slice(0, -1)
        : word,
    )
    .join(" ");
}

function ingredientSimilarity(left, right) {
  const a = new Set(left.map(normalizeIngredient).filter(Boolean).flatMap((name) => name.split(" ")));
  const b = new Set(right.map(normalizeIngredient).filter(Boolean).flatMap((name) => name.split(" ")));
  if (a.size === 0 || b.size === 0) return 0;
  const intersection = [...a].filter((ingredient) => b.has(ingredient)).length;
  return intersection / new Set([...a, ...b]).size;
}

// Unit tables shared in spirit with src/units.ts. Keep the canonical names in sync.
const MASS_UNITS = {
  g: 1,
  kg: 1000,
  mg: 0.001,
  oz: 28.349523125,
  lb: 453.59237,
};
const VOLUME_UNITS = {
  ml: 1,
  l: 1000,
  tsp: 4.92892159375,
  tbsp: 14.78676478125,
  cup: 236.5882365,
  "fl oz": 29.5735295625,
  pint: 473.176473,
  quart: 946.352946,
  gallon: 3785.411784,
};
const COUNT_UNITS = new Set([
  "piece", "slice", "clove", "can", "package", "pinch", "bunch", "sprig", "stick", "head",
]);
const UNIT_ALIASES = {
  gram: "g", grams: "g",
  kilogram: "kg", kilograms: "kg", kilo: "kg", kilos: "kg",
  milligram: "mg", milligrams: "mg",
  ounce: "oz", ounces: "oz",
  pound: "lb", pounds: "lb", lbs: "lb",
  milliliter: "ml", milliliters: "ml", millilitre: "ml", millilitres: "ml",
  liter: "l", liters: "l", litre: "l", litres: "l",
  teaspoon: "tsp", teaspoons: "tsp",
  tablespoon: "tbsp", tablespoons: "tbsp",
  cups: "cup",
  "fl oz": "fl oz", floz: "fl oz", "fluid ounce": "fl oz", "fluid ounces": "fl oz",
  pints: "pint",
  quarts: "quart",
  gallons: "gallon",
  pieces: "piece", unit: "piece", units: "piece",
  slices: "slice",
  cloves: "clove",
  cans: "can",
  packages: "package", pkg: "package",
  pinches: "pinch",
  bunches: "bunch",
  sprigs: "sprig",
  sticks: "stick",
  heads: "head",
};

function normalizeUnit(unit) {
  const text = String(unit ?? "")
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ");
  return UNIT_ALIASES[text] ?? text;
}

function unitInfo(unit) {
  const canonical = normalizeUnit(unit);
  if (Object.hasOwn(MASS_UNITS, canonical)) {
    return { canonical, family: "mass", factor: MASS_UNITS[canonical] };
  }
  if (Object.hasOwn(VOLUME_UNITS, canonical)) {
    return { canonical, family: "volume", factor: VOLUME_UNITS[canonical] };
  }
  if (COUNT_UNITS.has(canonical)) {
    return { canonical, family: "count", factor: 1 };
  }
  return { canonical, family: "other", factor: 1 };
}

function convertAmount(amount, fromUnit, toUnit) {
  const from = unitInfo(fromUnit);
  const to = unitInfo(toUnit);
  if (from.canonical === to.canonical) return amount;
  if (from.family === "mass" && to.family === "mass") return (amount * from.factor) / to.factor;
  if (from.family === "volume" && to.family === "volume") return (amount * from.factor) / to.factor;
  return null;
}

function scaleNutrition(nutrition, ratio) {
  if (!nutrition) return nutrition;
  const scale = (value) => (value == null ? null : Math.round(value * ratio * 10) / 10);
  return {
    calories: scale(nutrition.calories),
    protein: scale(nutrition.protein),
    carbs: scale(nutrition.carbs),
    fat: scale(nutrition.fat),
  };
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

/** The admin's time zone: telemetry counts days by it (DESIGN.md 6.3). */
const TELEMETRY_TIME_ZONE = process.env.RECIPETOR_TIME_ZONE || "America/Chicago";

/** Accounts made for testing: example.com addresses and .test domains (tagged "test" in telemetry). */
function isTestEmail(email) {
  return /@example\.com$|\.test$/i.test(String(email ?? ""));
}

// The same cuisine written in Portuguese or English counts once, under its English name.
const CUISINE_NAMES = new Map(
  Object.entries({
    brasileira: "Brazilian", brasileiro: "Brazilian", brazilian: "Brazilian",
    italiana: "Italian", italiano: "Italian", italian: "Italian",
    americana: "American", americano: "American", american: "American",
    japonesa: "Japanese", japones: "Japanese", japonês: "Japanese", japanese: "Japanese",
    mexicana: "Mexican", mexicano: "Mexican", mexican: "Mexican",
    francesa: "French", frances: "French", francês: "French", french: "French",
    chinesa: "Chinese", chines: "Chinese", chinês: "Chinese", chinese: "Chinese",
    portuguesa: "Portuguese", portugues: "Portuguese", português: "Portuguese", portuguese: "Portuguese",
    indiana: "Indian", indian: "Indian",
    tailandesa: "Thai", thai: "Thai",
    coreana: "Korean", korean: "Korean",
    mediterranea: "Mediterranean", mediterrânea: "Mediterranean", mediterranean: "Mediterranean",
    grega: "Greek", greek: "Greek",
    espanhola: "Spanish", spanish: "Spanish",
    asiatica: "Asian", asiática: "Asian", asian: "Asian",
  }),
);

/** Cuisine counts merged by name ("Brasileira" + "Brazilian"), largest first. */
export function mergedCuisines(rows) {
  const totals = new Map();
  for (const { label, count } of rows) {
    const key = String(label).trim();
    const name = CUISINE_NAMES.get(key.toLowerCase()) ?? key;
    totals.set(name, (totals.get(name) ?? 0) + count);
  }
  return [...totals].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function fingerprint(titleKey, ingredients) {
  const names = ingredients.map(normalizeIngredient).filter(Boolean).sort();
  return createHash("sha256").update(`${titleKey}\n${names.join("\n")}`).digest("hex");
}

function hashPassword(password, salt) {
  return createHash("sha256").update(salt + password).digest("hex");
}

function generateSalt() {
  return randomBytes(16).toString("hex");
}

function verifyPassword(password, salt, hash) {
  return hashPassword(password, salt) === hash;
}

function toRecipe(row, sourceRows, userId = null, isAdmin = false) {
  const sourceUrls = sourceRows.map((source) => source.url);
  const totals = row.totals_json ? JSON.parse(row.totals_json) : null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    cuisine: row.cuisine ?? "",
    mealTypes: parseJsonArray(row.meal_types_json),
    dietTags: parseJsonArray(row.diet_tags_json),
    customTags: parseJsonArray(row.custom_tags_json),
    prepTimeMinutes: row.prep_time_minutes,
    basePortions: row.base_portions,
    baseServings: row.base_portions,
    time: row.prep_time_minutes ? `${row.prep_time_minutes} min` : "Time varies",
    emoji: row.emoji,
    color: row.color,
    imageUrl: row.image_url ?? null,
    ingredients: JSON.parse(row.ingredients_json),
    steps: JSON.parse(row.steps_json),
    totals,
    nutritionPerPortion: totals,
    source: sourceUrls.length === 0
      ? null
      : sourceUrls.length > 1 ? `${sourceUrls.length} sources` : "Original video",
    sourceUrls,
    // When each link was added, in the same order (Original videos, DESIGN.md 4.2.1).
    sourceAddedAt: sourceRows.map((source) => source.created_at ?? null),
    sourcePosts: sourceUrls,
    sourceCount: sourceUrls.length,
    ratingAvg: row.rating_avg ?? 0,
    ratingCount: row.rating_count ?? 0,
    visibility: row.visibility ?? "private",
    sourceUrl: row.source_url ?? null,
    sourceCredit: row.source_credit ?? null,
    allergenTags: parseJsonArray(row.allergen_tags_json),
    stepJobs: parseJsonArray(row.step_jobs_json),
    canEdit: Boolean(userId && (isAdmin || row.user_id === userId)),
    canDelete: Boolean(userId && (isAdmin || row.user_id === userId)),
    isExample: false,
  };
}

export function createRecipeStore(
  databasePath = "./data/recipetor.sqlite",
  { emailSender = sendEmail, generateCode = defaultGenerateCode, pushSender, vapidKeys } = {},
) {
  const path = databasePath === ":memory:" ? databasePath : resolve(databasePath);
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      display_name TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // Migration: add email_verified column if it doesn't exist (for existing databases)
  const userColumns = db.prepare("PRAGMA table_info(users)").all();
  const hasEmailVerified = userColumns.some((col) => col.name === "email_verified");
  if (!hasEmailVerified) {
    db.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0");
  }
  if (!userColumns.some((col) => col.name === "display_name")) {
    db.exec("ALTER TABLE users ADD COLUMN display_name TEXT");
  }
  // You › Language (DESIGN.md 2.9, 8): null follows the phone, otherwise "en" or "pt-BR".
  if (!userColumns.some((col) => col.name === "language")) {
    db.exec("ALTER TABLE users ADD COLUMN language TEXT");
  }
  // The language the person's app last showed, so "Same as phone" emails and pushes match it.
  if (!userColumns.some((col) => col.name === "app_language")) {
    db.exec("ALTER TABLE users ADD COLUMN app_language TEXT");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      title_key TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      prep_time_minutes INTEGER,
      base_portions INTEGER,
      emoji TEXT NOT NULL,
      color TEXT NOT NULL,
      ingredients_json TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      totals_json TEXT,
      fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS recipes_title_key_idx ON recipes(title_key);
    CREATE TABLE IF NOT EXISTS recipe_sources (
      url TEXT PRIMARY KEY,
      recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS recipe_sources_recipe_id_idx ON recipe_sources(recipe_id);
    -- A recipe's text in each supported language other than its original (DESIGN.md 2.9, 8).
    CREATE TABLE IF NOT EXISTS recipe_translations (
      recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      lang TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      ingredient_names_json TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      translated_at TEXT NOT NULL,
      PRIMARY KEY (recipe_id, lang)
    );
  `);

  // Migrations: bring older databases up to the current recipes schema.
  // The user_id index must be created after the column exists.
  const recipeMigrations = [
    ["base_portions", "ALTER TABLE recipes ADD COLUMN base_portions INTEGER"],
    ["totals_json", "ALTER TABLE recipes ADD COLUMN totals_json TEXT"],
    ["user_id", "ALTER TABLE recipes ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL"],
    ["cuisine", "ALTER TABLE recipes ADD COLUMN cuisine TEXT NOT NULL DEFAULT ''"],
    ["meal_types_json", "ALTER TABLE recipes ADD COLUMN meal_types_json TEXT NOT NULL DEFAULT '[]'"],
    ["diet_tags_json", "ALTER TABLE recipes ADD COLUMN diet_tags_json TEXT NOT NULL DEFAULT '[]'"],
    ["custom_tags_json", "ALTER TABLE recipes ADD COLUMN custom_tags_json TEXT NOT NULL DEFAULT '[]'"],
    ["image_url", "ALTER TABLE recipes ADD COLUMN image_url TEXT"],
    ["rating_avg", "ALTER TABLE recipes ADD COLUMN rating_avg REAL NOT NULL DEFAULT 0"],
    ["rating_count", "ALTER TABLE recipes ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0"],
    ["visibility", "ALTER TABLE recipes ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private'"],
    ["source_url", "ALTER TABLE recipes ADD COLUMN source_url TEXT"],
    ["source_credit", "ALTER TABLE recipes ADD COLUMN source_credit TEXT"],
    ["allergen_tags_json", "ALTER TABLE recipes ADD COLUMN allergen_tags_json TEXT NOT NULL DEFAULT '[]'"],
    ["step_jobs_json", "ALTER TABLE recipes ADD COLUMN step_jobs_json TEXT NOT NULL DEFAULT '[]'"],
    // The language the recipe was written in ("en", "pt-BR", "es"…), null when unknown (DESIGN.md 2.9).
    ["original_lang", "ALTER TABLE recipes ADD COLUMN original_lang TEXT"],
    // When the extractor last read the recipe (import or admin reprocessing); null for typed-in ones.
    ["processed_at", "ALTER TABLE recipes ADD COLUMN processed_at TEXT"],
  ];
  const recipeColumns = new Set(
    db.prepare("PRAGMA table_info(recipes)").all().map((column) => column.name),
  );
  const needsProcessedAt = !recipeColumns.has("processed_at");
  for (const [column, statement] of recipeMigrations) {
    if (recipeColumns.has(column)) continue;
    try {
      db.exec(statement);
      recipeColumns.add(column);
      console.log(`Migration: added ${column} column to recipes table`);
    } catch (error) {
      console.error(
        `Migration for recipes.${column} failed:`,
        error instanceof Error ? error.message : "Unknown error",
      );
      throw error;
    }
  }
  db.exec("CREATE INDEX IF NOT EXISTS recipes_user_id_idx ON recipes(user_id);");
  db.exec("CREATE INDEX IF NOT EXISTS recipes_visibility_idx ON recipes(visibility);");

  // Existing recipes were part of the shared public library. Publish them once,
  // then never touch visibility again so owners can switch a recipe to Private.
  const publicBackfill = db
    .prepare("SELECT 1 FROM schema_migrations WHERE name = 'recipes_visibility_public_v1'")
    .get();
  if (!publicBackfill) {
    db.exec("UPDATE recipes SET visibility = 'public' WHERE visibility = 'private'");
    db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
      "recipes_visibility_public_v1",
      new Date().toISOString(),
    );
  }

  // Keep a single canonical source link for public credit and pages.
  db.exec(`
    UPDATE recipes
    SET source_url = (
      SELECT url FROM recipe_sources
      WHERE recipe_sources.recipe_id = recipes.id
      ORDER BY created_at ASC LIMIT 1
    )
    WHERE source_url IS NULL
      AND EXISTS (SELECT 1 FROM recipe_sources WHERE recipe_sources.recipe_id = recipes.id)
  `);

  // Backfill meal types for recipes created before classification existed.
  // New extractions carry their own values; this only fills empty arrays.
  const backfillRows = db.prepare("SELECT id, category, meal_types_json FROM recipes").all();
  const backfillMealTypes = db.prepare("UPDATE recipes SET meal_types_json = ? WHERE id = ?");
  for (const row of backfillRows) {
    if (parseJsonArray(row.meal_types_json).length > 0 || row.category === "Other") continue;
    backfillMealTypes.run(JSON.stringify([row.category]), row.id);
  }

  // One-off: work out allergen tags for recipes saved before they were detected. Runs once, so a
  // later hand edit that clears a recipe's allergens is never overwritten.
  const allergenBackfill = db
    .prepare("SELECT 1 FROM schema_migrations WHERE name = 'recipes_allergens_v1'")
    .get();
  if (!allergenBackfill) {
    const rows = db.prepare("SELECT id, ingredients_json, allergen_tags_json FROM recipes").all();
    const setAllergens = db.prepare("UPDATE recipes SET allergen_tags_json = ? WHERE id = ?");
    let filled = 0;
    for (const row of rows) {
      if (parseJsonArray(row.allergen_tags_json).length > 0) continue;
      let ingredients = [];
      try {
        ingredients = JSON.parse(row.ingredients_json);
      } catch {
        continue;
      }
      const tags = detectAllergens(ingredients);
      if (!tags.length) continue;
      setAllergens.run(JSON.stringify(tags), row.id);
      filled += 1;
    }
    db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
      "recipes_allergens_v1",
      new Date().toISOString(),
    );
    console.log(`Migration: allergen tags worked out for ${filled} recipes`);
  }

  // Extraction jobs table for background processing with progress tracking
  db.exec(`
    CREATE TABLE IF NOT EXISTS extraction_jobs (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      stage TEXT,
      progress INTEGER DEFAULT 0,
      stage_label TEXT,
      thumbnail_url TEXT,
      logs TEXT,
      error_message TEXT,
      recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS extraction_jobs_url_idx ON extraction_jobs(url);
    CREATE INDEX IF NOT EXISTS extraction_jobs_status_idx ON extraction_jobs(status);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS job_watchers (
      job_id TEXT NOT NULL REFERENCES extraction_jobs(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (job_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS job_watchers_user_id_idx ON job_watchers(user_id);
    -- Failed jobs a person took off their own list; everyone else still sees them.
    CREATE TABLE IF NOT EXISTS job_dismissals (
      job_id TEXT NOT NULL REFERENCES extraction_jobs(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (job_id, user_id)
    );
  `);

  // Older jobs predate the watcher table; make their creators watchers too.
  db.prepare(`
    INSERT OR IGNORE INTO job_watchers (job_id, user_id, created_at)
    SELECT id, created_by, created_at FROM extraction_jobs WHERE created_by IS NOT NULL
  `).run();

  const jobColumns = new Set(
    db.prepare("PRAGMA table_info(extraction_jobs)").all().map((column) => column.name),
  );
  if (!jobColumns.has("stage_label")) {
    db.exec("ALTER TABLE extraction_jobs ADD COLUMN stage_label TEXT");
    console.log("Migration: added stage_label column to extraction_jobs table");
  }
  if (!jobColumns.has("started_at")) {
    db.exec("ALTER TABLE extraction_jobs ADD COLUMN started_at TEXT");
    console.log("Migration: added started_at column to extraction_jobs table");
  }
  if (!jobColumns.has("thumbnail_url")) {
    db.exec("ALTER TABLE extraction_jobs ADD COLUMN thumbnail_url TEXT");
    console.log("Migration: added thumbnail_url column to extraction_jobs table");
  }
  if (!jobColumns.has("logs")) {
    db.exec("ALTER TABLE extraction_jobs ADD COLUMN logs TEXT");
    console.log("Migration: added logs column to extraction_jobs table");
  }
  if (!jobColumns.has("source_text")) {
    db.exec("ALTER TABLE extraction_jobs ADD COLUMN source_text TEXT");
    console.log("Migration: added source_text column to extraction_jobs table");
  }
  if (!jobColumns.has("reprocess_recipe_id")) {
    // Set on admin reprocessing jobs: the finished extraction updates this recipe in place.
    db.exec("ALTER TABLE extraction_jobs ADD COLUMN reprocess_recipe_id TEXT");
    console.log("Migration: added reprocess_recipe_id column to extraction_jobs table");
  }
  if (needsProcessedAt) {
    // Recipes from before processed_at: the last finished extraction that produced or updated them,
    // or else when they were added.
    const filled = db.prepare(`
      UPDATE recipes SET processed_at = COALESCE(
        (SELECT MAX(j.updated_at) FROM extraction_jobs j WHERE j.status = 'completed' AND j.recipe_id = recipes.id),
        created_at
      )
    `).run().changes;
    console.log(`Migration: processed_at set for ${filled} recipe(s)`);
  }

  // Who added each video (DESIGN.md 4.2, 4.2.1, 7). Older links get the person whose import brought
  // the link in, or else the person who added the recipe.
  const sourceColumns = new Set(db.prepare("PRAGMA table_info(recipe_sources)").all().map((col) => col.name));
  if (!sourceColumns.has("added_by")) {
    db.exec("ALTER TABLE recipe_sources ADD COLUMN added_by TEXT REFERENCES users(id) ON DELETE SET NULL");
    const filled = db
      .prepare(
        `UPDATE recipe_sources SET added_by = COALESCE(
           (SELECT j.created_by FROM extraction_jobs j
            WHERE j.url = recipe_sources.url AND j.created_by IS NOT NULL
              AND EXISTS (SELECT 1 FROM users u WHERE u.id = j.created_by)
            ORDER BY j.created_at ASC LIMIT 1),
           (SELECT r.user_id FROM recipes r WHERE r.id = recipe_sources.recipe_id))
         WHERE added_by IS NULL`,
      )
      .run().changes;
    console.log(`Migration: recorded who added ${filled} video link(s)`);
  }

  // Anonymous-friendly usage events for the telemetry dashboard. `meta` holds
  // small privacy-safe context (device class, search term) — never IPs,
  // location, or personal data.
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_events (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      event TEXT NOT NULL,
      recipe_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS app_events_created_idx ON app_events(created_at);
    CREATE INDEX IF NOT EXISTS app_events_user_idx ON app_events(user_id);
    CREATE INDEX IF NOT EXISTS app_events_event_idx ON app_events(event);
  `);
  const EVENT_RETENTION_DAYS = 90;
  const eventColumns = new Set(
    db.prepare("PRAGMA table_info(app_events)").all().map((column) => column.name),
  );
  if (!eventColumns.has("meta")) {
    db.exec("ALTER TABLE app_events ADD COLUMN meta TEXT");
    console.log("Migration: added meta column to app_events table");
  }
  db.prepare("DELETE FROM app_events WHERE created_at < ?")
    .run(new Date(Date.now() - EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString());

  // Favorites and history tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, recipe_id)
    );
    CREATE TABLE IF NOT EXISTS user_recipe_history (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK (action IN ('added', 'updated')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS user_recipe_history_user_id_idx ON user_recipe_history(user_id);
    CREATE INDEX IF NOT EXISTS user_recipe_history_recipe_id_idx ON user_recipe_history(recipe_id);
    CREATE TABLE IF NOT EXISTS recipe_ratings (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, recipe_id)
    );
    CREATE INDEX IF NOT EXISTS recipe_ratings_recipe_id_idx ON recipe_ratings(recipe_id);
  `);

// Email verification codes table
  db.exec(`
    CREATE TABLE IF NOT EXISTS verification_codes (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS verification_codes_email_idx ON verification_codes(email);
  `);

  // A new address waiting for its code (You › Profile, DESIGN.md 4.7.1): one per person. The account
  // keeps its old email until the code is entered.
  db.exec(`
    CREATE TABLE IF NOT EXISTS email_changes (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      code TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Password reset codes table
  db.exec(`
    CREATE TABLE IF NOT EXISTS password_reset_codes (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS password_reset_codes_email_idx ON password_reset_codes(email);
  `);

  initClassSchema(db);
  initPushSchema(db);

  const publicOrigin = (
    process.env.RECIPETOR_PUBLIC_ORIGIN ||
    process.env.RECIPETOR_ORIGIN ||
    "https://recipetor.barbtech.com"
  ).replace(/\/$/, "");

  const userByEmail = db.prepare("SELECT * FROM users WHERE email = ?");
  const userById = db.prepare("SELECT * FROM users WHERE id = ?");

  const jobById = db.prepare("SELECT * FROM extraction_jobs WHERE id = ?");
  // Reprocess jobs (admin, reprocess_recipe_id set) are left out: an import never joins or reports one.
  const jobByUrl = db.prepare("SELECT * FROM extraction_jobs WHERE url = ? AND reprocess_recipe_id IS NULL ORDER BY created_at DESC LIMIT 1");
  const jobsByUrl = db.prepare("SELECT * FROM extraction_jobs WHERE url = ? ORDER BY created_at DESC");
  const addJobWatcherStmt = db.prepare(
    "INSERT OR IGNORE INTO job_watchers (job_id, user_id, created_at) VALUES (?, ?, ?)",
  );
  const jobWatcherStmt = db.prepare("SELECT 1 FROM job_watchers WHERE job_id = ? AND user_id = ?");
  const watchersByJob = db.prepare("SELECT user_id FROM job_watchers WHERE job_id = ? ORDER BY created_at ASC");
  const watchersByUser = db.prepare("SELECT job_id FROM job_watchers WHERE user_id = ?");

  // Telemetry prepared statements
  const insertEventStmt = db.prepare(
    "INSERT INTO app_events (id, user_id, event, recipe_id, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  );

  // Favorites prepared statements
  const favoritesByUser = db.prepare("SELECT recipe_id FROM favorites WHERE user_id = ? ORDER BY created_at DESC");
  const favoriteByUserAndRecipe = db.prepare("SELECT * FROM favorites WHERE user_id = ? AND recipe_id = ?");
  const addFavoriteStmt = db.prepare("INSERT OR IGNORE INTO favorites (user_id, recipe_id, created_at) VALUES (?, ?, ?)");
  const removeFavoriteStmt = db.prepare("DELETE FROM favorites WHERE user_id = ? AND recipe_id = ?");

  // Rating prepared statements
  const ratingByUserAndRecipe = db.prepare("SELECT rating FROM recipe_ratings WHERE user_id = ? AND recipe_id = ?");
  const ratingSummary = db.prepare("SELECT COUNT(*) AS count, AVG(rating) AS average FROM recipe_ratings WHERE recipe_id = ?");
  const upsertRatingStmt = db.prepare(`
    INSERT INTO recipe_ratings (user_id, recipe_id, rating, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, recipe_id) DO UPDATE SET rating = excluded.rating, updated_at = excluded.updated_at
  `);
  const removeRatingStmt = db.prepare("DELETE FROM recipe_ratings WHERE user_id = ? AND recipe_id = ?");
  const updateRecipeRatingStmt = db.prepare("UPDATE recipes SET rating_avg = ?, rating_count = ? WHERE id = ?");

  // History prepared statements
  const historyByUser = db.prepare(`
    SELECT recipe_id, action, created_at
    FROM user_recipe_history
    WHERE user_id = ?
    ORDER BY created_at DESC
  `);
  const addHistoryStmt = db.prepare("INSERT INTO user_recipe_history (user_id, recipe_id, action, created_at) VALUES (?, ?, ?, ?)");

  // Verification codes prepared statements
  const createVerificationCodeStmt = db.prepare("INSERT INTO verification_codes (id, email, code, expires_at, created_at) VALUES (?, ?, ?, ?, ?)");
  const getVerificationCodeStmt = db.prepare("SELECT * FROM verification_codes WHERE email = ? AND code = ? ORDER BY created_at DESC LIMIT 1");
  const deleteVerificationCodeStmt = db.prepare("DELETE FROM verification_codes WHERE email = ? AND code = ?");
  const deleteExpiredVerificationCodesStmt = db.prepare("DELETE FROM verification_codes WHERE expires_at < ?");
  const updateUserEmailVerifiedStmt = db.prepare("UPDATE users SET email_verified = 1 WHERE email = ?");

  // Password reset codes prepared statements
  const createPasswordResetCodeStmt = db.prepare("INSERT INTO password_reset_codes (id, email, code, expires_at, created_at) VALUES (?, ?, ?, ?, ?)");
  const getPasswordResetCodeStmt = db.prepare("SELECT * FROM password_reset_codes WHERE email = ? AND code = ? ORDER BY created_at DESC LIMIT 1");
  const deletePasswordResetCodeStmt = db.prepare("DELETE FROM password_reset_codes WHERE email = ? AND code = ?");
  const deleteExpiredPasswordResetCodesStmt = db.prepare("DELETE FROM password_reset_codes WHERE expires_at < ?");
  const updateUserPasswordStmt = db.prepare("UPDATE users SET password_hash = ?, salt = ? WHERE email = ?");

  // Push (DESIGN.md 5.6). Real databases get keys kept next to them and the web-push sender;
  // an in-memory database (tests) sends nothing unless a sender is passed in.
  const pushKeys = vapidKeys ?? loadVapidKeys(path === ":memory:" ? null : resolve(dirname(path), ".vapid-keys.json"));
  const pushStore = createPushStore(db, {
    publicKey: pushKeys.publicKey,
    send: pushSender !== undefined ? pushSender : path === ":memory:" ? null : createWebPushSender(pushKeys, publicOrigin),
  });

  const classStore = createClassStore(db, {
    sendEmail: emailSender,
    sendPush: (userId, message) => pushStore.notify(userId, message),
    origin: publicOrigin,
    canViewRecipe: (recipeId, userId) => canViewRecipe(recipeById.get(recipeId), userId, false),
    getRecipe: (recipeId, userId) => getRecipe(recipeId, userId, false),
  });
  const publicStore = createPublicStore(db);

  function createUser(email, password, displayName = null, language = "en") {
    const existing = userByEmail.get(email);
    if (existing) throw new Error("Email already registered");
    const id = randomUUID();
    const salt = generateSalt();
    const passwordHash = hashPassword(password, salt);
    const now = new Date().toISOString();
    const appLanguage = supportedLanguage(language) ?? "en";
    db.prepare("INSERT INTO users (id, email, password_hash, salt, email_verified, display_name, created_at, app_language) VALUES (?, ?, ?, ?, 0, ?, ?, ?)")
      .run(id, email, passwordHash, salt, displayName ? String(displayName).trim().slice(0, 80) || null : null, now, appLanguage);
    
    // Generate verification code
    const code = generateCode(); // 6-digit code
    const codeId = randomUUID();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString(); // 15 minutes
    createVerificationCodeStmt.run(codeId, email, code, expiresAt, now);

    // Send the code by email. Registration still succeeds if delivery fails.
    const message = codeEmail(appLanguage, "verify", code);
    sendCodeEmail(emailSender, email, message.subject, message.html, code, "Verification code");

    return { id, email, displayName: displayName ? String(displayName).trim().slice(0, 80) || null : null, createdAt: now };
  }

  function getUserByEmail(email) {
    const row = userByEmail.get(email);
    if (!row) return null;
    return { id: row.id, email: row.email, displayName: row.display_name ?? null, createdAt: row.created_at };
  }

  function getUserById(id) {
    const row = userById.get(id);
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      displayName: row.display_name ?? null,
      language: row.language ?? null,
      createdAt: row.created_at,
      emailVerified: Boolean(row.email_verified),
    };
  }

  /** You › Language: "en", "pt-BR", or null to follow the phone. Anything else is ignored. */
  /** Remembers the language the person's app shows (sent with each request), when it changed. */
  function noteAppLanguage(id, language) {
    const value = supportedLanguage(language);
    if (!id || !value) return;
    db.prepare("UPDATE users SET app_language = ? WHERE id = ? AND app_language IS NOT ?").run(value, id, value);
  }

  function updateUserLanguage(id, language) {
    if (language !== null && !SUPPORTED_LANGS.includes(language)) return getUserById(id);
    db.prepare("UPDATE users SET language = ? WHERE id = ?").run(language, id);
    return getUserById(id);
  }

  function updateUserDisplayName(id, displayName) {
    const clean = String(displayName ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
    db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(clean || null, id);
    return getUserById(id);
  }

  /** Confirms a signed-in user's password before a destructive account action. */
  function checkUserPassword(userId, password) {
    const row = userById.get(userId);
    if (!row || typeof password !== "string" || !password) return false;
    return verifyPassword(password, row.salt, row.password_hash);
  }

  function updateUserPassword(userId, newPassword) {
    const salt = generateSalt();
    db.prepare("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?").run(hashPassword(newPassword, salt), salt, userId);
  }

  /** Keeps a new address as pending and sends it a code; the old one stays in use (DESIGN.md 4.7.1). */
  function requestEmailChange(userId, email, language = null, resend = false) {
    const user = userById.get(userId);
    if (!user) return { success: false, message: "User not found" };
    if (userByEmail.get(email)) return { success: false, message: "Email already registered." };
    const code = generateCode();
    const now = new Date();
    db.prepare(`
      INSERT INTO email_changes (user_id, email, code, attempts, expires_at, created_at) VALUES (?, ?, ?, 0, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, code = excluded.code, attempts = 0,
        expires_at = excluded.expires_at, created_at = excluded.created_at
    `).run(userId, email, code, new Date(now.getTime() + 15 * 60 * 1000).toISOString(), now.toISOString());
    const message = codeEmail(userLanguage({ language: user.language, app_language: language ?? user.app_language }), "change", code, resend);
    sendCodeEmail(emailSender, email, message.subject, message.html, code, "Email change code");
    return { success: true, message: "Verification code sent" };
  }

  function resendEmailChange(userId, language = null) {
    const pending = db.prepare("SELECT email FROM email_changes WHERE user_id = ?").get(userId);
    if (!pending) return { success: false, message: "No email change is waiting for a code." };
    return requestEmailChange(userId, pending.email, language, true);
  }

  /** The code sent to the new address: it replaces the old one. */
  function confirmEmailChange(userId, code) {
    const user = userById.get(userId);
    const pending = db.prepare("SELECT * FROM email_changes WHERE user_id = ?").get(userId);
    if (!user || !pending) return { success: false, message: "No email change is waiting for a code." };
    if (pending.expires_at < new Date().toISOString()) return { success: false, message: "Verification code has expired" };
    if (pending.attempts >= EMAIL_CHANGE_ATTEMPTS) return { success: false, message: "Too many attempts. Send a new code." };
    if (pending.code !== code) {
      db.prepare("UPDATE email_changes SET attempts = attempts + 1 WHERE user_id = ?").run(userId);
      return { success: false, message: "Invalid or expired verification code" };
    }
    // Someone may have registered the address since the code was sent.
    if (userByEmail.get(pending.email)) return { success: false, message: "Email already registered." };
    db.prepare("UPDATE users SET email = ?, email_verified = 1 WHERE id = ?").run(pending.email, userId);
    db.prepare("DELETE FROM email_changes WHERE user_id = ?").run(userId);
    // Codes sent to the old address no longer belong to this account.
    db.prepare("DELETE FROM password_reset_codes WHERE email = ?").run(user.email);
    return { success: true, user: getUserById(userId) };
  }

  function deleteUser(userId) {
    const stmt = db.prepare("DELETE FROM users WHERE id = ?");
    const result = stmt.run(userId);
    return result.changes > 0;
  }

  function verifyUser(email, password) {
    const row = userByEmail.get(email);
    if (!row) return null;
    if (!verifyPassword(password, row.salt, row.password_hash)) return null;
    if (!row.email_verified) return { error: "EMAIL_NOT_VERIFIED", message: "Please verify your email before logging in" };
    return { id: row.id, email: row.email, displayName: row.display_name ?? null, createdAt: row.created_at };
  }

  function verifyEmailCode(email, code) {
    // Clean up expired codes
    const now = new Date().toISOString();
    deleteExpiredVerificationCodesStmt.run(now);
    
    const record = getVerificationCodeStmt.get(email, code);
    if (!record) return { success: false, message: "Invalid or expired verification code" };
    
    // Check if code is expired
    if (new Date(record.expires_at) < new Date()) {
      deleteVerificationCodeStmt.run(email, code);
      return { success: false, message: "Verification code has expired" };
    }
    
    // Mark user as verified
    updateUserEmailVerifiedStmt.run(email);
    deleteVerificationCodeStmt.run(email, code);
    
    return { success: true, message: "Email verified successfully" };
  }

  function resendVerificationCode(email, language = null) {
    const user = userByEmail.get(email);
    if (!user) return { success: false, message: "User not found" };
    if (user.email_verified) return { success: false, message: "Email already verified" };
    
    // Clean up expired codes
    const now = new Date().toISOString();
    deleteExpiredVerificationCodesStmt.run(now);
    
    // Generate new code
    const code = generateCode();
    const codeId = randomUUID();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    createVerificationCodeStmt.run(codeId, email, code, expiresAt, now);

    const message = codeEmail(userLanguage({ language: user.language, app_language: language ?? user.app_language }), "verify", code, true);
    sendCodeEmail(emailSender, email, message.subject, message.html, code, "Verification code");

    return { success: true, message: "Verification code sent" };
    }

    function createPasswordResetCode(email, language = null) {
      const user = userByEmail.get(email);
      if (!user) return { success: false, message: "User not found" };

      // Clean up expired codes
      const now = new Date().toISOString();
      deleteExpiredPasswordResetCodesStmt.run(now);

      // Generate new code
      const code = generateCode();
      const codeId = randomUUID();
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString(); // 15 minutes
      createPasswordResetCodeStmt.run(codeId, email, code, expiresAt, now);

      const message = codeEmail(userLanguage({ language: user.language, app_language: language ?? user.app_language }), "reset", code);
      sendCodeEmail(emailSender, email, message.subject, message.html, code, "Password reset code");

      return { success: true, message: "Password reset code sent" };
    }

    function verifyPasswordResetCode(email, code, newPassword) {
      // Clean up expired codes
      const now = new Date().toISOString();
      deleteExpiredPasswordResetCodesStmt.run(now);

      const record = getPasswordResetCodeStmt.get(email, code);
      if (!record) return { success: false, message: "Invalid or expired reset code" };

      // Check if code is expired
      if (new Date(record.expires_at) < new Date()) {
        deletePasswordResetCodeStmt.run(email, code);
        return { success: false, message: "Reset code has expired" };
      }

      // Update password
      const salt = generateSalt();
      const passwordHash = hashPassword(newPassword, salt);
      updateUserPasswordStmt.run(passwordHash, salt, email);

      // Delete used code
      deletePasswordResetCodeStmt.run(email, code);

      return { success: true, message: "Password reset successfully" };
    }

    function resendPasswordResetCode(email, language = null) {
      const user = userByEmail.get(email);
      if (!user) return { success: false, message: "User not found" };

      // Clean up expired codes
      const now = new Date().toISOString();
      deleteExpiredPasswordResetCodesStmt.run(now);

      // Generate new code
      const code = generateCode();
      const codeId = randomUUID();
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      createPasswordResetCodeStmt.run(codeId, email, code, expiresAt, now);

      const message = codeEmail(userLanguage({ language: user.language, app_language: language ?? user.app_language }), "reset", code, true);
      sendCodeEmail(emailSender, email, message.subject, message.html, code, "Password reset code");

      return { success: true, message: "Password reset code sent" };
    }

    function createExtractionJob(url, userId, sourceText = null) {
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO extraction_jobs (id, url, source_text, status, stage, progress, created_by, created_at, updated_at) VALUES (?, ?, ?, 'pending', 'queued', 0, ?, ?, ?)"
    ).run(id, url, sourceText, userId ?? null, now, now);
    if (userId) addJobWatcherStmt.run(id, userId, now);
    return { id, url, status: "pending", stage: "queued", progress: 0, createdAt: now };
  }

  // Queued recipe pasted as free text. The URL is a content hash so the
  // existing dedupe/watch machinery treats identical texts as the same job.
  function createTextJob(text, userId) {
    return createExtractionJob(textJobUrl(text), userId, text);
  }

  function addJobWatcher(jobId, userId) {
    if (!jobId || !userId) return false;
    const result = addJobWatcherStmt.run(jobId, userId, new Date().toISOString());
    return result.changes > 0;
  }

  function isJobWatcher(jobId, userId) {
    if (!jobId || !userId) return false;
    return Boolean(jobWatcherStmt.get(jobId, userId));
  }

  function listJobWatchers(jobId) {
    return watchersByJob.all(jobId).map((row) => row.user_id);
  }

  function getExtractionJob(id) {
    const row = jobById.get(id);
    if (!row) return null;
    return {
      id: row.id,
      url: row.url,
      sourceText: row.source_text ?? null,
      status: row.status,
      stage: row.stage,
      progress: row.progress,
      stageLabel: row.stage_label ?? null,
      thumbnailUrl: row.thumbnail_url ?? null,
      errorMessage: row.error_message,
      recipeId: row.recipe_id,
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getExtractionJobByUrl(url) {
    const row = jobByUrl.get(url);
    if (!row) return null;
    return {
      id: row.id,
      url: row.url,
      sourceText: row.source_text ?? null,
      status: row.status,
      stage: row.stage,
      progress: row.progress,
      stageLabel: row.stage_label ?? null,
      thumbnailUrl: row.thumbnail_url ?? null,
      errorMessage: row.error_message,
      recipeId: row.recipe_id,
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getExtractionJobsByUrl(url) {
    return db
      .prepare("SELECT * FROM extraction_jobs WHERE url = ? AND reprocess_recipe_id IS NULL ORDER BY created_at DESC")
      .all(url)
      .map((row) => ({
        id: row.id,
        url: row.url,
        sourceText: row.source_text ?? null,
        reprocessRecipeId: row.reprocess_recipe_id ?? null,
        status: row.status,
        stage: row.stage,
        progress: row.progress,
        thumbnailUrl: row.thumbnail_url ?? null,
        errorMessage: row.error_message,
        recipeId: row.recipe_id,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function getRecentFailedJob(url) {
    const now = Date.now();
    return (
      getExtractionJobsByUrl(url).find((job) => {
        if (job.status !== "failed") return false;
        const updated = Date.parse(job.updatedAt);
        return Number.isFinite(updated) && now - updated <= FINISHED_JOB_MAX_AGE_MS;
      }) ?? null
    );
  }

  function linkExtractionJobToRecipe(jobId, recipeId) {
    if (!jobId || !recipeId) return;
    db.prepare("UPDATE extraction_jobs SET recipe_id = ?, updated_at = ? WHERE id = ?")
      .run(recipeId, new Date().toISOString(), jobId);
  }

  function listExtractionJobs() {
    return db
      .prepare("SELECT * FROM extraction_jobs ORDER BY created_at DESC")
      .all()
      .map((row) => ({
        id: row.id,
        url: row.url,
        sourceText: row.source_text ?? null,
        reprocessRecipeId: row.reprocess_recipe_id ?? null,
        status: row.status,
        stage: row.stage,
        progress: row.progress,
        thumbnailUrl: row.thumbnail_url ?? null,
        errorMessage: row.error_message,
        recipeId: row.recipe_id,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function listRecoverableExtractionJobs() {
    return db
      .prepare("SELECT * FROM extraction_jobs WHERE status IN ('pending', 'processing') ORDER BY created_at ASC")
      .all()
      .map((row) => ({
        id: row.id,
        url: row.url,
        sourceText: row.source_text ?? null,
        reprocessRecipeId: row.reprocess_recipe_id ?? null,
        status: row.status,
        stage: row.stage,
        progress: row.progress,
        thumbnailUrl: row.thumbnail_url ?? null,
        errorMessage: row.error_message,
        recipeId: row.recipe_id,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function updateExtractionJob(id, updates) {
    const fields = [];
    const params = [];
    if (updates.status !== undefined) { fields.push("status = ?"); params.push(updates.status); }
    if (updates.stage !== undefined) { fields.push("stage = ?"); params.push(updates.stage); }
    if (updates.progress !== undefined) { fields.push("progress = ?"); params.push(updates.progress); }
    if (updates.stageLabel !== undefined) { fields.push("stage_label = ?"); params.push(updates.stageLabel); }
    if (updates.startedAt !== undefined) { fields.push("started_at = ?"); params.push(updates.startedAt); }
    if (updates.thumbnailUrl !== undefined) { fields.push("thumbnail_url = ?"); params.push(updates.thumbnailUrl); }
    if (updates.logs !== undefined) { fields.push("logs = ?"); params.push(updates.logs); }
    if (updates.errorMessage !== undefined) { fields.push("error_message = ?"); params.push(updates.errorMessage); }
    if (updates.recipeId !== undefined) { fields.push("recipe_id = ?"); params.push(updates.recipeId); }
    if (fields.length === 0) return;
    fields.push("updated_at = ?");
    params.push(new Date().toISOString());
    params.push(id);
    db.prepare(`UPDATE extraction_jobs SET ${fields.join(", ")} WHERE id = ?`).run(...params);
  }

  function activeJobPositions() {
    const rows = db
      .prepare("SELECT id FROM extraction_jobs WHERE status IN ('pending', 'processing') ORDER BY created_at ASC, id ASC")
      .all();
    return new Map(rows.map((row, index) => [row.id, index + 1]));
  }

  function toPublicJob(row, position, userId, watched = false, isAdmin = false) {
    const isCreator = Boolean(userId && row.created_by === userId);
    const isText = typeof row.url === "string" && row.url.startsWith(TEXT_JOB_PREFIX);
    const isMine = isCreator || watched;
    // Others see only the short link (DESIGN.md 4.4). The full link is kept for unowned jobs,
    // which anyone may retry or enter manually; pasted text stays with its owner and watchers.
    const canRetry = !row.created_by || row.created_by === userId || watched;
    // The site admin also sees what was entered, to find out why it failed.
    const canSeeSource = isMine || isAdmin;
    const textPreview = canSeeSource && isText && row.source_text
      ? row.source_text.replace(/\s+/g, " ").trim().slice(0, 60)
      : null;
    return {
      id: row.id,
      url: canSeeSource || canRetry ? row.url : null,
      sourceText: canSeeSource ? (row.source_text ?? null) : null,
      kind: isText ? "text" : "link",
      textPreview,
      shortUrl: shortenUrl(row.url),
      status: row.status,
      stage: row.stage,
      progress: row.progress,
      stageLabel: row.stage_label ?? null,
      thumbnailUrl: row.thumbnail_url ?? null,
      position: position ?? null,
      isMine,
      canRetry,
      recipeId: row.recipe_id ?? null,
      error: row.error_message ?? null,
      errorMessage: row.error_message ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /**
   * Typed recipes have no link to find their recipe by. A failed one is settled once the same people
   * got a recipe from the same text, or later from an edited version that keeps most of its words.
   */
  function settledTextJobs(failedRows, rows) {
    const words = (text) => new Set(normalizeText(text ?? "").split(" ").filter((word) => word.length > 2));
    const people = (row) => new Set([row.created_by, ...listJobWatchers(row.id)].filter(Boolean));
    const isText = (row) => row.url.startsWith(TEXT_JOB_PREFIX);
    const added = rows
      .filter((row) => row.status === "completed" && row.recipe_id && isText(row))
      .map((row) => ({ row, people: people(row), words: words(row.source_text) }));
    const settled = new Set();
    if (added.length === 0) return settled;
    for (const failed of failedRows.filter(isText)) {
      const failedPeople = people(failed);
      const failedWords = [...words(failed.source_text)];
      const match = added.some((done) => {
        if (failedPeople.size > 0 && ![...failedPeople].some((id) => done.people.has(id))) return false;
        if (done.row.url === failed.url) return true;
        if (done.row.created_at < failed.created_at || failedWords.length < 5) return false;
        return failedWords.filter((word) => done.words.has(word)).length >= failedWords.length * 0.8;
      });
      if (match) settled.add(failed.id);
    }
    return settled;
  }

  function listPublicExtractionJobs(userId = null, isAdmin = false) {
    // Reprocess jobs are admin maintenance, followed in telemetry, not in anyone's import queue.
    const rows = db.prepare("SELECT * FROM extraction_jobs WHERE reprocess_recipe_id IS NULL ORDER BY created_at ASC").all();
    const positions = activeJobPositions();
    const now = Date.now();
    const sourceUrls = new Set(db.prepare("SELECT url FROM recipe_sources").all().map((row) => row.url));
    const activeRows = rows.filter((row) => row.status === "pending" || row.status === "processing");
    const recentFailures = rows.filter((row) => {
      // Failed jobs that already have a recipe (manual entry or a successful
      // retry) are processed and should not remain in the queue.
      if (row.status !== "failed" || row.recipe_id || sourceUrls.has(row.url)) return false;
      const updated = Date.parse(row.updated_at);
      return Number.isFinite(updated) && now - updated <= FINISHED_JOB_MAX_AGE_MS;
    });
    const settled = settledTextJobs(recentFailures, rows);
    const failedRows = recentFailures.filter((row) => !settled.has(row.id));
    const failedByUrl = new Map();
    for (const row of failedRows) {
      const existing = failedByUrl.get(row.url);
      if (!existing || String(row.updated_at) >= String(existing.updated_at)) {
        failedByUrl.set(row.url, row);
      }
    }
    const completedRows = rows
      .filter((row) => row.status === "completed")
      .sort((left, right) => String(right.updated_at).localeCompare(String(left.updated_at)))
      .slice(0, COMPLETED_JOB_LIMIT);
    // After grouping, so dismissing the latest failure doesn't bring back an older one of the same link.
    const dismissed = userId
      ? new Set(db.prepare("SELECT job_id FROM job_dismissals WHERE user_id = ?").all(userId).map((row) => row.job_id))
      : new Set();
    const shownFailures = [...failedByUrl.values()].filter((row) => !dismissed.has(row.id));
    const visibleRows = [...activeRows, ...shownFailures, ...completedRows];
    const watched = userId
      ? new Set(watchersByUser.all(userId).map((row) => row.job_id))
      : new Set();
    return visibleRows
      .map((row) => toPublicJob(row, positions.get(row.id), userId, watched.has(row.id), isAdmin))
      .sort((left, right) => {
        const leftActive = left.position !== null;
        const rightActive = right.position !== null;
        if (leftActive !== rightActive) return leftActive ? -1 : 1;
        if (leftActive) return left.position - right.position;
        return String(right.updatedAt).localeCompare(String(left.updatedAt));
      });
  }

  function getPublicExtractionJob(id, userId = null) {
    const row = jobById.get(id);
    if (!row) return null;
    return toPublicJob(
      row,
      activeJobPositions().get(id),
      userId,
      Boolean(userId && jobWatcherStmt.get(id, userId)),
    );
  }

  /** Takes a failed job off this person's own list; a new failure of the same link or text shows again. */
  function dismissFailedJob(id, userId) {
    const row = jobById.get(id);
    if (!row) return { error: "NOT_FOUND" };
    if (row.status !== "failed") return { error: "NOT_FAILED" };
    db.prepare("INSERT OR IGNORE INTO job_dismissals (job_id, user_id, created_at) VALUES (?, ?, ?)")
      .run(id, userId, new Date().toISOString());
    return { ok: true };
  }

  function retryExtractionJob(id, userId) {
    const row = jobById.get(id);
    if (!row) return { error: "NOT_FOUND" };
    if (row.status !== "failed") return { error: "NOT_FAILED" };
    const watched = Boolean(userId && jobWatcherStmt.get(id, userId));
    if (row.created_by && row.created_by !== userId && !watched) return { error: "FORBIDDEN" };
    const created = createExtractionJob(row.url, userId ?? row.created_by ?? null, row.source_text ?? null);
    for (const watcherId of listJobWatchers(id)) {
      addJobWatcher(created.id, watcherId);
    }
    return {
      job: {
        id: created.id,
        shortUrl: shortenUrl(row.url),
        kind: typeof row.url === "string" && row.url.startsWith(TEXT_JOB_PREFIX) ? "text" : "link",
        status: "pending",
        stage: "queued",
        progress: 0,
        stageLabel: null,
        position: activeJobPositions().get(created.id) ?? null,
        isMine: Boolean(userId),
        canRetry: false,
        recipeId: null,
        error: null,
        errorMessage: null,
        createdAt: created.createdAt,
        updatedAt: created.createdAt,
      },
    };
  }

  /**
   * What became of a failed job's link, text or reprocessed recipe: "pending" or "processing" when it
   * is being extracted again, "done" when it has succeeded since, otherwise null (it can be retried).
   */
  function failedJobRetryState(row) {
    const target = row.reprocess_recipe_id ?? null;
    const sameTarget = target ? "reprocess_recipe_id = ?" : "reprocess_recipe_id IS NULL AND url = ?";
    const key = target ?? row.url;
    const active = db
      .prepare(
        `SELECT status FROM extraction_jobs WHERE ${sameTarget} AND status IN ('pending', 'processing')
         ORDER BY status = 'processing' DESC LIMIT 1`,
      )
      .get(key);
    if (active) return active.status;
    const succeeded = db
      .prepare(`SELECT 1 FROM extraction_jobs WHERE ${sameTarget} AND status = 'completed' AND created_at > ? LIMIT 1`)
      .get(key, row.created_at);
    if (succeeded) return "done";
    // Entered by hand, or the link was added to a recipe some other way.
    if (!target && (row.recipe_id || db.prepare("SELECT 1 FROM recipe_sources WHERE url = ?").get(row.url))) return "done";
    return null;
  }

  /**
   * Admin retry of any failed job (telemetry). An import stays with the person who added it and its
   * watchers, so they get the recipe, not the admin; a failed reprocess updates its recipe again.
   */
  function retryFailedJobAsAdmin(id, adminId) {
    const row = jobById.get(id);
    if (!row) return { error: "NOT_FOUND" };
    if (row.status !== "failed") return { error: "NOT_FAILED" };
    const state = failedJobRetryState(row);
    if (state) return { error: state === "done" ? "ALREADY_DONE" : "ALREADY_QUEUED" };
    if (row.reprocess_recipe_id) return createReprocessJob(row.reprocess_recipe_id, adminId);
    const job = createExtractionJob(row.url, row.created_by ?? null, row.source_text ?? null);
    for (const watcherId of listJobWatchers(id)) addJobWatcher(job.id, watcherId);
    return { job: { ...job, createdBy: row.created_by ?? null, reprocessRecipeId: null } };
  }

  // Favorites functions
  function listFavorites(userId) {
    const rows = favoritesByUser.all(userId);
    return rows.map(({ recipe_id }) => recipe_id);
  }

  function isFavorite(userId, recipeId) {
    return !!favoriteByUserAndRecipe.get(userId, recipeId);
  }

  function addFavorite(userId, recipeId) {
    const now = new Date().toISOString();
    const result = addFavoriteStmt.run(userId, recipeId, now);
    return result.changes > 0;
  }

  function removeFavorite(userId, recipeId) {
    removeFavoriteStmt.run(userId, recipeId);
  }

  // Rating functions
  function getMyRating(userId, recipeId) {
    const row = ratingByUserAndRecipe.get(userId, recipeId);
    return row ? row.rating : null;
  }

  function refreshRecipeRating(recipeId) {
    const summary = ratingSummary.get(recipeId);
    const count = summary?.count ?? 0;
    const average = count > 0 ? Math.round((summary.average ?? 0) * 10) / 10 : 0;
    updateRecipeRatingStmt.run(average, count, recipeId);
    return { ratingAvg: average, ratingCount: count };
  }

  function setRating(userId, recipeId, rating) {
    const now = new Date().toISOString();
    upsertRatingStmt.run(userId, recipeId, rating, now, now);
    return { ...refreshRecipeRating(recipeId), myRating: rating };
  }

  function removeRating(userId, recipeId) {
    removeRatingStmt.run(userId, recipeId);
    return { ...refreshRecipeRating(recipeId), myRating: null };
  }

  // History functions
  function addToHistory(userId, recipeId, action) {
    const now = new Date().toISOString();
    addHistoryStmt.run(userId, recipeId, action, now);
  }

  function getUserHistory(userId, isAdmin = false) {
    const rows = historyByUser.all(userId);
    return rows.flatMap((row) => {
      const recipe = getRecipe(row.recipe_id, userId, isAdmin);
      return recipe ? [{ ...recipe, action: row.action, createdAt: row.created_at }] : [];
    });
  }

  const recipeById = db.prepare("SELECT * FROM recipes WHERE id = ?");
  const translationReader = createTranslationReader(db);
  const insertTranslation = db.prepare(`
    INSERT OR REPLACE INTO recipe_translations
      (recipe_id, lang, title, description, ingredient_names_json, steps_json, translated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  /** Recipes with no stored translation yet, oldest first, for translating them afterwards (DESIGN.md 2.9). */
  function listUntranslatedRecipes() {
    return db
      .prepare(
        `SELECT * FROM recipes r WHERE NOT EXISTS (SELECT 1 FROM recipe_translations t WHERE t.recipe_id = r.id)
         ORDER BY created_at ASC`,
      )
      .all()
      .map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        ingredients: JSON.parse(row.ingredients_json),
        steps: JSON.parse(row.steps_json),
        originalLang: row.original_lang ?? null,
      }));
  }

  /** Records a recipe's language and replaces its translations (DESIGN.md 2.9). */
  function saveRecipeTranslations(recipeId, { originalLang, translations }) {
    const now = new Date().toISOString();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE recipes SET original_lang = ? WHERE id = ?").run(originalLang ?? null, recipeId);
      db.prepare("DELETE FROM recipe_translations WHERE recipe_id = ?").run(recipeId);
      saveTranslations(recipeId, translations, now);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Stores the extractor's translations of a recipe (DESIGN.md 2.9). */
  function saveTranslations(recipeId, translations, now) {
    for (const [lang, text] of Object.entries(translations ?? {})) {
      insertTranslation.run(
        recipeId,
        lang,
        text.title,
        text.description,
        JSON.stringify(text.ingredients),
        JSON.stringify(text.steps),
        now,
      );
    }
  }

  /** The recipe's translations by language, in the recipe's ingredient and step order (DESIGN.md 2.9). */
  function translationsFor(row, recipe) {
    return translationReader.translationsFor(row.id, {
      ingredientCount: recipe.ingredients?.length ?? 0,
      stepCount: recipe.steps?.length ?? 0,
    });
  }
  const sourcesByRecipe = db.prepare(
    "SELECT url, created_at, added_by FROM recipe_sources WHERE recipe_id = ? ORDER BY created_at ASC, rowid ASC",
  );
  const displayNameById = db.prepare("SELECT display_name FROM users WHERE id = ?");
  const classMembershipForRecipe = db.prepare(
    `SELECT 1 FROM recipe_classes rc
     JOIN class_members cm ON cm.class_id = rc.class_id
     WHERE rc.recipe_id = ? AND cm.user_id = ? AND cm.status = 'approved'
     LIMIT 1`,
  );
  const classIdsByRecipe = db.prepare("SELECT class_id FROM recipe_classes WHERE recipe_id = ?");

  function canViewRecipe(row, userId = null, isAdmin = false) {
    if (!row) return false;
    if (isAdmin) return true;
    if (row.visibility === "public") return true;
    if (userId && row.user_id === userId) return true;
    if (row.visibility === "class" && userId) {
      return Boolean(classMembershipForRecipe.get(row.id, userId));
    }
    return false;
  }

  function decorateRecipe(recipe, userId) {
    if (!recipe || !userId) return recipe;
    return {
      ...recipe,
      isFavorite: isFavorite(userId, recipe.id),
      myRating: getMyRating(userId, recipe.id),
      classIds: classIdsByRecipe.all(recipe.id).map((row) => row.class_id),
    };
  }

  /**
   * "Added by" on Recipe detail (DESIGN.md 4.2): "you" on your own recipes, otherwise the display name
   * of the person who added it, on every recipe, public ones included; "a Recipetor family" when they
   * have no display name (never their email). Null for old recipes that nobody added.
   */
  function nameFor(adderId, userId) {
    if (!adderId) return null;
    if (userId && adderId === userId) return "you";
    return displayNameById.get(adderId)?.display_name?.trim() || UNNAMED_ADDER;
  }

  function addedByFor(row, userId) {
    return nameFor(row.user_id, userId);
  }

  function getRecipe(id, userId = null, isAdmin = false) {
    const row = recipeById.get(id);
    if (!row) return null;
    if (!canViewRecipe(row, userId, isAdmin)) return null;
    const sources = sourcesByRecipe.all(id);
    const recipe = decorateRecipe(toRecipe(row, sources, userId, isAdmin), userId);
    // Who added each video, same order as sourceUrls; and everyone who added one, in order, each
    // once (Original videos and "Added by", DESIGN.md 4.2, 4.2.1). Names follow addedByFor.
    const sourceAddedBy = sources.map((source) => nameFor(source.added_by, userId));
    const adders = [...new Set(sources.map((source) => source.added_by).filter(Boolean))];
    const addedByNames = adders.length ? adders.map((adder) => nameFor(adder, userId)) : row.user_id ? [addedByFor(row, userId)] : [];
    return {
      ...recipe,
      sourceAddedBy,
      addedByNames,
      addedBy: addedByFor(row, userId),
      originalLang: row.original_lang ?? null,
      translations: translationsFor(row, recipe),
    };
  }

  // Internal raw row access for owner checks and migrations.
  function getRecipeRow(id) {
    return recipeById.get(id) ?? null;
  }

  // Returns the owner user id, null for legacy recipes without an owner,
  // or undefined when the recipe does not exist.
  function getRecipeOwner(id) {
    const row = db.prepare("SELECT user_id FROM recipes WHERE id = ?").get(id);
    return row ? row.user_id ?? null : undefined;
  }

  function getSourceRecipeId(url) {
    const source = db.prepare("SELECT recipe_id FROM recipe_sources WHERE url = ?").get(url);
    return source?.recipe_id ?? null;
  }

  function getBySource(url, userId = null, isAdmin = false) {
    const source = db.prepare("SELECT recipe_id FROM recipe_sources WHERE url = ?").get(url);
    return source ? getRecipe(source.recipe_id, userId, isAdmin) : null;
  }

  function list(userId = null, isAdmin = false) {
    let rows;
    if (isAdmin) {
      rows = db
        .prepare("SELECT id FROM recipes ORDER BY updated_at DESC, title COLLATE NOCASE ASC")
        .all();
    } else if (!userId) {
      rows = db
        .prepare(
          "SELECT id FROM recipes WHERE visibility = 'public' ORDER BY updated_at DESC, title COLLATE NOCASE ASC",
        )
        .all();
    } else {
      rows = db
        .prepare(
          `SELECT id FROM recipes
           WHERE visibility = 'public'
              OR user_id = ?
              OR (visibility = 'class' AND EXISTS (
                SELECT 1 FROM recipe_classes rc
                JOIN class_members cm ON cm.class_id = rc.class_id
                WHERE rc.recipe_id = recipes.id AND cm.user_id = ? AND cm.status = 'approved'
              ))
           ORDER BY updated_at DESC, title COLLATE NOCASE ASC`,
        )
        .all(userId, userId);
    }
    return rows.map(({ id }) => getRecipe(id, userId, isAdmin)).filter(Boolean);
  }

  function deleteRecipe(id) {
    const existing = recipeById.get(id);
    if (!existing) return false;

    const postPhotos = db
      .prepare("SELECT photo_url FROM class_posts WHERE recipe_id = ? AND photo_url IS NOT NULL")
      .all(id)
      .map((row) => row.photo_url);
    const recipeImage = existing.image_url && existing.image_url.startsWith("/media/")
      ? existing.image_url.slice("/media/".length)
      : null;

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("DELETE FROM recipe_sources WHERE recipe_id = ?").run(id);
      db.prepare("DELETE FROM recipe_classes WHERE recipe_id = ?").run(id);
      db.prepare("DELETE FROM recipes WHERE id = ?").run(id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return {
      deleted: true,
      classMediaFiles: postPhotos,
      mediaFiles: recipeImage ? [recipeImage] : [],
    };
  }

  function computeTotalsFromIngredients(ingredients, basePortions) {
    const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    let hasAny = false;
    for (const ing of ingredients) {
      if (ing.nutrition) {
        if (ing.nutrition.calories != null) { totals.calories += ing.nutrition.calories; hasAny = true; }
        if (ing.nutrition.protein != null) { totals.protein += ing.nutrition.protein; hasAny = true; }
        if (ing.nutrition.carbs != null) { totals.carbs += ing.nutrition.carbs; hasAny = true; }
        if (ing.nutrition.fat != null) { totals.fat += ing.nutrition.fat; hasAny = true; }
      }
    }
    if (!hasAny) return null;
    const portions = basePortions ?? 1;
    totals.calories = Math.round(totals.calories / portions);
    totals.protein = Math.round(totals.protein / portions);
    totals.carbs = Math.round(totals.carbs / portions);
    totals.fat = Math.round(totals.fat / portions);
    return totals;
  }

  function totalsAreEmpty(totals) {
    if (!totals) return true;
    return ["calories", "protein", "carbs", "fat"].every((field) => totals[field] == null || totals[field] === 0);
  }

  // Build a cross-recipe index of nutrition values, normalized to a per-gram,
  // per-millilitre, or per-count unit so another recipe can reuse them.
  function buildNutritionIndex() {
    const rows = db.prepare("SELECT id, ingredients_json FROM recipes").all();
    const samples = [];
    for (const row of rows) {
      let ingredients;
      try {
        ingredients = JSON.parse(row.ingredients_json);
      } catch {
        continue;
      }
      if (!Array.isArray(ingredients)) continue;
      for (const ingredient of ingredients) {
        if (!ingredient || typeof ingredient !== "object" || typeof ingredient.name !== "string") continue;
        const info = unitInfo(ingredient.unit);
        if (info.family === "other") continue;
        const amount = Number(ingredient.amount);
        if (!Number.isFinite(amount) || amount <= 0) continue;
        const nutrition = ingredient.nutrition;
        if (!nutrition || typeof nutrition !== "object") continue;
        const key = nutritionKey(ingredient.name);
        if (!key) continue;
        samples.push({ recipeId: row.id, key, info, amount, nutrition });
      }
    }
    return samples;
  }

  function inferIngredientNutrition(ingredient, samples, excludeRecipeId = null) {
    if (!ingredient || typeof ingredient !== "object" || typeof ingredient.name !== "string") return null;
    const target = unitInfo(ingredient.unit);
    if (target.family === "other") return null;
    const amount = Number(ingredient.amount);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const key = nutritionKey(ingredient.name);
    if (!key) return null;
    const targetBase = target.family === "count" ? amount : amount * target.factor;
    if (!(targetBase > 0)) return null;

    const candidates = samples.filter((sample) => {
      if (excludeRecipeId && sample.recipeId === excludeRecipeId) return false;
      if (sample.key !== key) return false;
      if (target.family === "count") {
        return sample.info.family === "count" && sample.info.canonical === target.canonical;
      }
      return sample.info.family === target.family;
    });
    if (candidates.length === 0) {
      // Fall back to names where the shorter one is fully contained in the
      // longer one, e.g. "cream cheese" inside "light requeijao cream cheese".
      const targetWords = new Set(key.split(" ").filter(Boolean));
      const wordCandidates = samples.filter((sample) => {
        if (excludeRecipeId && sample.recipeId === excludeRecipeId) return false;
        if (target.family === "count") {
          if (sample.info.family !== "count" || sample.info.canonical !== target.canonical) return false;
        } else if (sample.info.family !== target.family) {
          return false;
        }
        const sampleWords = new Set(sample.key.split(" ").filter(Boolean));
        const [smaller, larger] =
          sampleWords.size <= targetWords.size ? [sampleWords, targetWords] : [targetWords, sampleWords];
        return smaller.size >= 2 && [...smaller].every((word) => larger.has(word));
      });
      if (wordCandidates.length > 0) candidates.push(...wordCandidates);
    }
    if (candidates.length === 0) return null;

    const existing = ingredient.nutrition ?? {};
    const result = {
      calories: existing.calories ?? null,
      protein: existing.protein ?? null,
      carbs: existing.carbs ?? null,
      fat: existing.fat ?? null,
    };
    let changed = false;
    for (const field of ["calories", "protein", "carbs", "fat"]) {
      if (result[field] != null) continue;
      const rates = [];
      for (const sample of candidates) {
        const value = Number(sample.nutrition[field]);
        if (sample.nutrition[field] == null || !Number.isFinite(value)) continue;
        const base = sample.info.family === "count" ? sample.amount : sample.amount * sample.info.factor;
        if (!(base > 0)) continue;
        rates.push(value / base);
      }
      if (rates.length === 0) continue;
      result[field] = Math.round(median(rates) * targetBase * 10) / 10;
      changed = true;
    }
    return changed ? result : null;
  }

  function enrichIngredients(ingredients, samples, excludeRecipeId = null) {
    if (!Array.isArray(ingredients)) return ingredients;
    let changed = false;
    const next = ingredients.map((ingredient) => {
      const inferred = inferIngredientNutrition(ingredient, samples, excludeRecipeId);
      if (!inferred) return ingredient;
      changed = true;
      return { ...ingredient, nutrition: inferred };
    });
    return changed ? next : ingredients;
  }

  // Fill missing ingredient nutrition in existing recipes from other recipes.
  // Runs once when the store opens so older imports benefit from newer data.
  function backfillIngredientNutrition() {
    const samples = buildNutritionIndex();
    if (samples.length === 0) return 0;
    const rows = db.prepare("SELECT id, ingredients_json, totals_json, base_portions FROM recipes").all();
    const update = db.prepare("UPDATE recipes SET ingredients_json = ?, totals_json = ? WHERE id = ?");
    let updated = 0;
    for (const row of rows) {
      let ingredients;
      try {
        ingredients = JSON.parse(row.ingredients_json);
      } catch {
        continue;
      }
      const next = enrichIngredients(ingredients, samples, row.id);
      if (next === ingredients) continue;
      let totalsJson = row.totals_json;
      const currentTotals = totalsJson ? JSON.parse(totalsJson) : null;
      if (totalsAreEmpty(currentTotals)) {
        const computed = computeTotalsFromIngredients(next, row.base_portions);
        if (computed) totalsJson = JSON.stringify(computed);
      }
      update.run(JSON.stringify(next), totalsJson, row.id);
      updated += 1;
    }
    if (updated > 0) console.log(`Backfilled ingredient nutrition in ${updated} recipe(s)`);
    return updated;
  }

  function mergeRecipeFacets(row, recipe) {
    const existingMeals = parseJsonArray(row.meal_types_json);
    const existingDiets = parseJsonArray(row.diet_tags_json);
    const existingCustom = parseJsonArray(row.custom_tags_json);
    return {
      cuisine: row.cuisine || recipe.cuisine || "",
      mealTypes: existingMeals.length ? existingMeals : (recipe.mealTypes ?? []),
      dietTags: existingDiets.length ? existingDiets : (recipe.dietTags ?? []),
      customTags: existingCustom.length ? existingCustom : (recipe.customTags ?? []),
      imageUrl: row.image_url ?? recipe.imageUrl ?? null,
    };
  }

  function updateIngredient(recipeId, index, changes, userId = null, isAdmin = false) {
    if (!changes || typeof changes !== "object" || Array.isArray(changes)) return { error: "NO_CHANGES" };
    const row = recipeById.get(recipeId);
    if (!row) return { error: "NOT_FOUND" };
    if (!isAdmin && (!userId || row.user_id !== userId)) return { error: "FORBIDDEN" };

    let ingredients;
    try {
      ingredients = JSON.parse(row.ingredients_json);
    } catch {
      return { error: "INVALID_RECIPE" };
    }
    if (!Array.isArray(ingredients)) return { error: "INVALID_RECIPE" };
    if (!Number.isInteger(index) || index < 0 || index >= ingredients.length) return { error: "INVALID_INDEX" };
    const current = ingredients[index];
    if (!current || typeof current !== "object") return { error: "INVALID_INDEX" };

    const hasUnit = Object.hasOwn(changes, "unit");
    const hasAmount = Object.hasOwn(changes, "amount");
    if (!hasUnit && !hasAmount) return { error: "NO_CHANGES" };

    const currentUnit = normalizeUnit(current.unit);
    let nextUnit = currentUnit;
    if (hasUnit) {
      if (typeof changes.unit !== "string") return { error: "INVALID_UNIT" };
      const requested = normalizeUnit(changes.unit);
      if (requested.length > 30) return { error: "INVALID_UNIT" };
      nextUnit = requested;
    }

    let nextAmount = current.amount ?? null;
    let amountProvided = false;
    if (hasAmount) {
      if (changes.amount === null || changes.amount === "") {
        nextAmount = null;
      } else {
        const value = Number(changes.amount);
        if (!Number.isFinite(value) || value < 0) return { error: "INVALID_AMOUNT" };
        nextAmount = value;
      }
      amountProvided = true;
    }

    const next = { ...current };
    let nutritionChanged = false;
    const unitChanged = hasUnit && nextUnit !== currentUnit;

    // A unit-only change converts the number so the physical quantity stays the same.
    if (unitChanged && current.amount != null && current.amount > 0 && !amountProvided) {
      if (currentUnit !== "" && nextUnit !== "") {
        const converted = convertAmount(current.amount, currentUnit, nextUnit);
        if (converted == null) return { error: "INCOMPATIBLE_UNITS" };
        nextAmount = Math.round(converted * 10000) / 10000;
      }
    }

    // A direct quantity edit keeps the per-unit nutrition rate.
    if (
      amountProvided &&
      current.amount != null &&
      current.amount > 0 &&
      nextAmount != null &&
      nextAmount !== current.amount
    ) {
      const explicitUnitChange = unitChanged && currentUnit !== "" && nextUnit !== "";
      if (!explicitUnitChange && current.nutrition) {
        next.nutrition = scaleNutrition(current.nutrition, nextAmount / current.amount);
        nutritionChanged = true;
      }
    }
    if (amountProvided && nextAmount == null && current.amount != null) {
      next.nutrition = { calories: null, protein: null, carbs: null, fat: null };
      nutritionChanged = true;
    }

    next.unit = hasUnit ? nextUnit : (current.unit ?? "");
    next.amount = nextAmount;

    // Once a quantity and unit are known, fill missing nutrition from other recipes.
    const inferred = inferIngredientNutrition(next, buildNutritionIndex(), recipeId);
    if (inferred) {
      next.nutrition = inferred;
      nutritionChanged = true;
    }

    ingredients[index] = next;
    let totalsJson = row.totals_json;
    const currentTotals = totalsJson ? JSON.parse(totalsJson) : null;
    if (nutritionChanged && totalsAreEmpty(currentTotals)) {
      const computed = computeTotalsFromIngredients(ingredients, row.base_portions);
      if (computed) totalsJson = JSON.stringify(computed);
    }

    db.prepare("UPDATE recipes SET ingredients_json = ?, totals_json = ? WHERE id = ?")
      .run(JSON.stringify(ingredients), totalsJson, recipeId);
    return { recipe: getRecipe(recipeId, userId, isAdmin) };
  }

  /**
   * The ingredient list from Edit recipe (DESIGN.md 4.6): every row, in order. A row's `from` is its
   * index in the saved list, so a row that only moved keeps its nutrition, one whose amount changed
   * scales it, and a new or renamed row gets nutrition from other recipes when it can.
   */
  function editedIngredients(recipeId, row, value, basePortions) {
    if (!Array.isArray(value) || value.length < 1 || value.length > 50) return { error: "INVALID_INGREDIENTS" };
    let saved = [];
    try {
      saved = JSON.parse(row.ingredients_json) ?? [];
    } catch {
      saved = [];
    }
    let samples = null;
    const ingredients = [];
    for (const item of value) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return { error: "INVALID_INGREDIENTS" };
      const name = typeof item.name === "string" ? item.name.trim() : "";
      const unit = typeof item.unit === "string" ? item.unit.trim() : "";
      const amount = item.amount ?? null;
      if (!name || name.length > 250 || unit.length > 30) return { error: "INVALID_INGREDIENTS" };
      if (amount !== null && (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 100000)) {
        return { error: "INVALID_AMOUNT" };
      }
      const calories = item.nutrition?.calories ?? null;
      if (calories !== null && (typeof calories !== "number" || !Number.isFinite(calories) || calories < 0)) {
        return { error: "INVALID_INGREDIENTS" };
      }

      const original = Number.isInteger(item.from) && saved[item.from] ? saved[item.from] : null;
      let nutrition = { calories: null, protein: null, carbs: null, fat: null };
      if (original && normalizeText(original.name ?? "") === normalizeText(name)) {
        const sameUnit = normalizeUnit(original.unit) === normalizeUnit(unit);
        if (sameUnit && (original.amount ?? null) === amount) {
          nutrition = original.nutrition ?? nutrition;
        } else if (sameUnit && original.amount > 0 && amount > 0 && original.nutrition) {
          nutrition = scaleNutrition(original.nutrition, amount / original.amount);
        } else if (original.amount > 0 && amount > 0 && original.nutrition) {
          const converted = convertAmount(original.amount, original.unit ?? "", unit);
          if (converted != null && converted > 0) nutrition = scaleNutrition(original.nutrition, amount / converted);
        }
      }
      // Calories typed in the form win over the ones carried from the saved row.
      if (calories !== null) nutrition = { ...nutrition, calories };
      const next = { ...(original ?? {}), amount, unit, name, nutrition };
      if (Object.values(nutrition).every((field) => field == null)) {
        samples ??= buildNutritionIndex();
        const inferred = inferIngredientNutrition(next, samples, recipeId);
        if (inferred) next.nutrition = inferred;
      }
      ingredients.push(next);
    }

    // Totals follow the ingredients when any of them has nutrition; otherwise the old estimate stays.
    const computed = computeTotalsFromIngredients(ingredients, basePortions);
    return { ingredients, totalsJson: computed ? JSON.stringify(computed) : row.totals_json };
  }

  // Editable recipe fields. `changes` keys map to columns; a `title` change
  // also refreshes title_key and the fingerprint used for dedupe. Only the
  // recipe owner (or site admin) may edit.
  function updateRecipe(recipeId, changes, userId = null, isAdmin = false) {
    const row = recipeById.get(recipeId);
    if (!row) return { error: "NOT_FOUND" };
    if (!isAdmin && (!userId || row.user_id !== userId)) return { error: "FORBIDDEN" };

    const now = new Date().toISOString();
    const fields = [];
    const params = [];
    let titleKey = row.title_key;

    if (Object.hasOwn(changes, "title")) {
      const title = typeof changes.title === "string" ? changes.title.trim() : "";
      if (!title || title.length > 150) return { error: "INVALID_TITLE" };
      titleKey = normalizeText(title);
      fields.push("title = ?", "title_key = ?", "fingerprint = ?");
      let fingerprintValue = row.fingerprint;
      try {
        fingerprintValue = fingerprint(titleKey, JSON.parse(row.ingredients_json));
      } catch {
        // Keep the previous fingerprint when ingredients cannot be parsed.
      }
      params.push(title, titleKey, fingerprintValue);
    }
    if (Object.hasOwn(changes, "description")) {
      if (typeof changes.description !== "string" || changes.description.length > 500) {
        return { error: "INVALID_DESCRIPTION" };
      }
      fields.push("description = ?");
      params.push(changes.description.trim());
    }
    if (Object.hasOwn(changes, "category")) {
      if (!RECIPE_CATEGORIES.has(changes.category)) return { error: "INVALID_CATEGORY" };
      fields.push("category = ?");
      params.push(changes.category);
    }
    if (Object.hasOwn(changes, "cuisine")) {
      if (typeof changes.cuisine !== "string" || changes.cuisine.length > 50) {
        return { error: "INVALID_CUISINE" };
      }
      fields.push("cuisine = ?");
      params.push(changes.cuisine.trim());
    }
    if (Object.hasOwn(changes, "prepTimeMinutes")) {
      const prep = changes.prepTimeMinutes;
      if (prep !== null && (!Number.isInteger(prep) || prep < 1 || prep > 1440)) {
        return { error: "INVALID_PREP" };
      }
      fields.push("prep_time_minutes = ?");
      params.push(prep);
    }
    if (Object.hasOwn(changes, "basePortions")) {
      const portions = changes.basePortions;
      if (portions !== null && (!Number.isInteger(portions) || portions < 1 || portions > 1000)) {
        return { error: "INVALID_PORTIONS" };
      }
      fields.push("base_portions = ?");
      params.push(portions);
    }
    if (Object.hasOwn(changes, "steps")) {
      const steps = changes.steps;
      if (
        !Array.isArray(steps) ||
        steps.length < 1 ||
        steps.length > 40 ||
        steps.some((step) => typeof step !== "string" || !step.trim() || step.trim().length > 1500)
      ) {
        return { error: "INVALID_STEPS" };
      }
      fields.push("steps_json = ?");
      params.push(JSON.stringify(steps.map((step) => step.trim())));
    }
    if (Object.hasOwn(changes, "ingredients")) {
      const portions = Object.hasOwn(changes, "basePortions") ? changes.basePortions : row.base_portions;
      const result = editedIngredients(recipeId, row, changes.ingredients, portions);
      if (result.error) return result;
      fields.push("ingredients_json = ?", "totals_json = ?", "fingerprint = ?");
      params.push(JSON.stringify(result.ingredients), result.totalsJson, fingerprint(titleKey, result.ingredients));
    }
    if (Object.hasOwn(changes, "imageUrl")) {
      if (changes.imageUrl !== null && typeof changes.imageUrl !== "string") {
        return { error: "INVALID_IMAGE" };
      }
      fields.push("image_url = ?");
      params.push(changes.imageUrl);
    }
    if (Object.hasOwn(changes, "sourceCredit")) {
      if (changes.sourceCredit !== null && typeof changes.sourceCredit !== "string") {
        return { error: "INVALID_SOURCE_CREDIT" };
      }
      fields.push("source_credit = ?");
      params.push(changes.sourceCredit ? changes.sourceCredit.trim().slice(0, 200) : null);
    }
    if (Object.hasOwn(changes, "allergenTags")) {
      if (!Array.isArray(changes.allergenTags)) return { error: "INVALID_ALLERGENS" };
      const tags = changes.allergenTags
        .filter((tag) => typeof tag === "string" && tag.trim())
        .map((tag) => tag.trim().slice(0, 40))
        .slice(0, 12);
      fields.push("allergen_tags_json = ?");
      params.push(JSON.stringify(tags));
    }
    if (Object.hasOwn(changes, "customTags")) {
      if (!Array.isArray(changes.customTags)) return { error: "INVALID_TAGS" };
      const seen = new Set();
      const tags = [];
      for (const tag of changes.customTags) {
        if (typeof tag !== "string") continue;
        const clean = tag.trim().replace(/\s+/g, " ").slice(0, 40);
        if (!clean || seen.has(clean.toLowerCase())) continue;
        seen.add(clean.toLowerCase());
        tags.push(clean);
      }
      fields.push("custom_tags_json = ?");
      params.push(JSON.stringify(tags.slice(0, 10)));
    }
    if (Object.hasOwn(changes, "stepJobs")) {
      if (!Array.isArray(changes.stepJobs)) return { error: "INVALID_STEP_JOBS" };
      const jobs = changes.stepJobs
        .filter((job) => typeof job === "string")
        .map((job) => job.trim().slice(0, 60))
        .slice(0, 40);
      fields.push("step_jobs_json = ?");
      params.push(JSON.stringify(jobs));
    }

    if (fields.length === 0) return { error: "NO_CHANGES" };
    fields.push("updated_at = ?");
    params.push(now, recipeId);
    db.prepare(`UPDATE recipes SET ${fields.join(", ")} WHERE id = ?`).run(...params);
    // Edited text makes the stored translations stale; drop them rather than show the old wording.
    if (["title", "description", "steps", "ingredients"].some((key) => Object.hasOwn(changes, key))) {
      db.prepare("DELETE FROM recipe_translations WHERE recipe_id = ?").run(recipeId);
    }
    if (userId) addToHistory(userId, recipeId, "updated");
    return { recipe: getRecipe(recipeId, userId, isAdmin) };
  }

  // Replace the recipe's source links. Links already attached to a
  // different recipe are rejected so a link never points at two recipes.
  function updateRecipeSources(recipeId, urls, userId = null, isAdmin = false) {
    const row = recipeById.get(recipeId);
    if (!row) return { error: "NOT_FOUND" };
    if (!isAdmin && (!userId || row.user_id !== userId)) return { error: "FORBIDDEN" };
    if (!Array.isArray(urls)) return { error: "INVALID_LINK" };

    const now = new Date().toISOString();
    const seen = new Set();
    const links = [];
    for (const url of urls) {
      if (typeof url !== "string" || !url.trim()) return { error: "INVALID_LINK" };
      if (seen.has(url)) continue;
      seen.add(url);
      links.push(url);
    }

    db.exec("BEGIN IMMEDIATE");
    try {
      for (const link of links) {
        const clash = db
          .prepare("SELECT recipe_id FROM recipe_sources WHERE url = ? AND recipe_id != ?")
          .get(link, recipeId);
        if (clash) {
          db.exec("ROLLBACK");
          return { error: "LINK_IN_USE" };
        }
      }
      // Links that stay keep when and by whom they were added; new ones are the editor's.
      const kept = new Map(
        db.prepare("SELECT url, created_at, added_by FROM recipe_sources WHERE recipe_id = ?").all(recipeId).map((source) => [source.url, source]),
      );
      db.prepare("DELETE FROM recipe_sources WHERE recipe_id = ?").run(recipeId);
      for (const link of links) {
        const previous = kept.get(link);
        db.prepare("INSERT INTO recipe_sources (url, recipe_id, created_at, added_by) VALUES (?, ?, ?, ?)")
          .run(link, recipeId, previous?.created_at ?? now, previous ? previous.added_by : (userId ?? null));
      }
      db.prepare("UPDATE recipes SET updated_at = ? WHERE id = ?").run(now, recipeId);
      const recipe = getRecipe(recipeId, userId, isAdmin);
      db.exec("COMMIT");
      if (userId) addToHistory(userId, recipeId, "updated");
      return { recipe };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function setRecipeVisibility(recipeId, visibility, classIds = [], userId = null, isAdmin = false) {
    const row = recipeById.get(recipeId);
    if (!row) return { error: "NOT_FOUND" };
    if (!isAdmin && (!userId || row.user_id !== userId)) return { error: "FORBIDDEN" };
    if (!["private", "class", "public"].includes(visibility)) return { error: "INVALID_VISIBILITY" };
    if (visibility === "private") {
      const posts = db.prepare("SELECT COUNT(*) AS n FROM class_posts WHERE recipe_id = ?").get(recipeId).n;
      if (posts > 0) return { error: "IN_CLASS_POST" };
    }

    const requested = Array.isArray(classIds) ? [...new Set(classIds.filter((id) => typeof id === "string"))] : [];
    const validClassIds = [];
    for (const classId of requested) {
      const member = userId
        ? db
            .prepare(
              "SELECT 1 FROM class_members WHERE class_id = ? AND user_id = ? AND status = 'approved'",
            )
            .get(classId, userId)
        : null;
      if (member || isAdmin) validClassIds.push(classId);
    }
    if (visibility === "class" && validClassIds.length === 0) return { error: "NO_CLASS" };

    const timestamp = new Date().toISOString();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE recipes SET visibility = ?, updated_at = ? WHERE id = ?").run(visibility, timestamp, recipeId);
      if (visibility === "class") {
        db.prepare("DELETE FROM recipe_classes WHERE recipe_id = ?").run(recipeId);
        for (const classId of validClassIds) {
          db.prepare("INSERT OR IGNORE INTO recipe_classes (recipe_id, class_id, created_at) VALUES (?, ?, ?)").run(
            recipeId,
            classId,
            timestamp,
          );
        }
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return { recipe: getRecipe(recipeId, userId, isAdmin) };
  }

  function saveImported(url, recipe, userId, isAdmin = false) {
    const samples = buildNutritionIndex();
    const enrichedIngredients = enrichIngredients(recipe.ingredients, samples);
    const enrichedRecipe =
      enrichedIngredients === recipe.ingredients ? recipe : { ...recipe, ingredients: enrichedIngredients };
    const titleKey = normalizeText(enrichedRecipe.title);
    const recipeFingerprint = fingerprint(titleKey, enrichedRecipe.ingredients);
    const now = new Date().toISOString();

    db.exec("BEGIN IMMEDIATE");
    try {
      const source = url
        ? db.prepare("SELECT recipe_id FROM recipe_sources WHERE url = ?").get(url)
        : null;
      if (source) {
        const sourceRow = recipeById.get(source.recipe_id);
        if (canViewRecipe(sourceRow, userId, isAdmin)) {
          const existing = getRecipe(source.recipe_id, userId, isAdmin);
          if (userId && addFavorite(userId, source.recipe_id)) addToHistory(userId, source.recipe_id, "added");
          db.exec("COMMIT");
          return { recipe: existing, duplicate: true, reason: "source" };
        }
        // The link belongs to a recipe this family cannot see. Keep that
        // recipe private and import a fresh copy instead of leaking it.
        url = null;
      }

      const candidates = db
        .prepare("SELECT * FROM recipes WHERE title_key = ? ORDER BY updated_at DESC LIMIT 50")
        .all(titleKey)
        .filter((candidate) => canViewRecipe(candidate, userId, isAdmin));
      const match = candidates.find(
        (candidate) =>
          candidate.fingerprint === recipeFingerprint ||
          ingredientSimilarity(JSON.parse(candidate.ingredients_json), enrichedRecipe.ingredients) >= 0.65,
      );

      if (match) {
        const facets = mergeRecipeFacets(match, enrichedRecipe);
        if (url) {
          db.prepare("INSERT INTO recipe_sources (url, recipe_id, created_at, added_by) VALUES (?, ?, ?, ?)")
            .run(url, match.id, now, userId ?? null);
        }
        db.prepare(`
          UPDATE recipes
          SET updated_at = ?, cuisine = ?, meal_types_json = ?, diet_tags_json = ?, custom_tags_json = ?, image_url = ?
          WHERE id = ?
        `).run(
          now,
          facets.cuisine,
          JSON.stringify(facets.mealTypes),
          JSON.stringify(facets.dietTags),
          JSON.stringify(facets.customTags),
          facets.imageUrl,
          match.id,
        );
        const saved = getRecipe(match.id, userId, isAdmin);
        if (userId && addFavorite(userId, match.id)) addToHistory(userId, match.id, "added");
        db.exec("COMMIT");
        return { recipe: saved, duplicate: true, reason: "recipe" };
      }

      const id = randomUUID();
      const computedTotals = enrichedRecipe.totals
        ? enrichedRecipe.totals
        : computeTotalsFromIngredients(enrichedRecipe.ingredients, enrichedRecipe.basePortions);
      const visibility = userId ? "private" : "public";
      db.prepare(`
        INSERT INTO recipes (
          id, user_id, title, title_key, description, category, cuisine, meal_types_json, diet_tags_json,
          custom_tags_json, image_url, prep_time_minutes, base_portions, emoji, color,
          ingredients_json, steps_json, totals_json, fingerprint, visibility, source_url, source_credit,
          allergen_tags_json, step_jobs_json, original_lang, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        userId ?? null,
        enrichedRecipe.title,
        titleKey,
        enrichedRecipe.description,
        enrichedRecipe.category,
        enrichedRecipe.cuisine ?? "",
        JSON.stringify(enrichedRecipe.mealTypes ?? []),
        JSON.stringify(enrichedRecipe.dietTags ?? []),
        JSON.stringify(enrichedRecipe.customTags ?? []),
        enrichedRecipe.imageUrl ?? null,
        enrichedRecipe.prepTimeMinutes,
        enrichedRecipe.basePortions ?? null,
        enrichedRecipe.emoji,
        enrichedRecipe.color,
        JSON.stringify(enrichedRecipe.ingredients),
        JSON.stringify(enrichedRecipe.steps),
        computedTotals ? JSON.stringify(computedTotals) : null,
        recipeFingerprint,
        visibility,
        url ?? null,
        enrichedRecipe.sourceCredit ?? null,
        JSON.stringify(resolveAllergens(enrichedRecipe)),
        JSON.stringify(enrichedRecipe.stepJobs ?? []),
        enrichedRecipe.originalLang ?? null,
        now,
        now,
      );
      saveTranslations(id, enrichedRecipe.translations, now);
      db.prepare("UPDATE recipes SET processed_at = ? WHERE id = ?").run(now, id);
      if (url) {
        db.prepare("INSERT INTO recipe_sources (url, recipe_id, created_at, added_by) VALUES (?, ?, ?, ?)")
          .run(url, id, now, userId ?? null);
      }
      const saved = getRecipe(id, userId, isAdmin);
      
      // Auto-favorite and add to history for the user who added the recipe
      if (userId && addFavorite(userId, id)) {
        addToHistory(userId, id, "added");
      }
      
      db.exec("COMMIT");
      return { recipe: saved, duplicate: false, reason: "new" };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Reprocessing (admin): a fresh extraction of a saved recipe's source replaces what the AI read
   * (ingredients, steps, nutrition, times, portions, allergens) and keeps what people chose or see
   * as the recipe's identity: title, description, photo, category, tags, emoji, visibility, sources,
   * favorites and ratings. Translations keep their title and description; their ingredient names
   * and steps come from the new extraction, so they line up with the new lists.
   */
  function replaceExtractedContent(recipeId, recipe) {
    const row = recipeById.get(recipeId);
    if (!row) return { error: "NOT_FOUND" };
    const samples = buildNutritionIndex();
    const ingredients = enrichIngredients(recipe.ingredients, samples);
    const basePortions = recipe.basePortions ?? row.base_portions ?? null;
    const totals = recipe.totals ? recipe.totals : computeTotalsFromIngredients(ingredients, basePortions);
    const now = new Date().toISOString();
    const previous = new Map(
      db.prepare("SELECT lang, title, description FROM recipe_translations WHERE recipe_id = ?").all(recipeId).map((t) => [t.lang, t]),
    );

    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`
        UPDATE recipes
        SET ingredients_json = ?, steps_json = ?, totals_json = ?, prep_time_minutes = ?, base_portions = ?,
            fingerprint = ?, allergen_tags_json = ?, step_jobs_json = ?, original_lang = ?, updated_at = ?,
            processed_at = ?
        WHERE id = ?
      `).run(
        JSON.stringify(ingredients),
        JSON.stringify(recipe.steps),
        totals ? JSON.stringify(totals) : null,
        recipe.prepTimeMinutes ?? row.prep_time_minutes,
        basePortions,
        fingerprint(row.title_key, ingredients),
        JSON.stringify(resolveAllergens({ ...recipe, ingredients })),
        JSON.stringify(recipe.stepJobs ?? []),
        recipe.originalLang ?? row.original_lang ?? null,
        now,
        now,
        recipeId,
      );
      db.prepare("DELETE FROM recipe_translations WHERE recipe_id = ?").run(recipeId);
      const translations = Object.fromEntries(
        Object.entries(recipe.translations ?? {}).map(([lang, text]) => {
          const kept = previous.get(lang);
          return [lang, { ...text, title: kept?.title ?? text.title, description: kept?.description ?? text.description }];
        }),
      );
      saveTranslations(recipeId, translations, now);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return { recipe: getRecipe(recipeId, null, true) };
  }

  /** Queue a fresh extraction of a saved recipe's first source link (admin reprocessing). */
  function createReprocessJob(recipeId, userId) {
    const source = db
      .prepare("SELECT url FROM recipe_sources WHERE recipe_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 1")
      .get(recipeId);
    const url = source?.url ?? recipeById.get(recipeId)?.source_url ?? null;
    if (!url || url.startsWith("text:")) return { error: "NO_SOURCE" };
    // Asking twice (a second tap) must not extract the same recipe twice.
    const waiting = db
      .prepare("SELECT 1 FROM extraction_jobs WHERE reprocess_recipe_id = ? AND status IN ('pending', 'processing') LIMIT 1")
      .get(recipeId);
    if (waiting) return { error: "ALREADY_QUEUED" };
    const job = createExtractionJob(url, userId);
    db.prepare("UPDATE extraction_jobs SET reprocess_recipe_id = ? WHERE id = ?").run(recipeId, job.id);
    return { job: { ...job, reprocessRecipeId: recipeId } };
  }

  /**
   * Every recipe for the telemetry Recipes list: when it was added and last processed, whether it
   * has a link to extract again, and its latest reprocess job (waiting, running, failed or done).
   */
  function listRecipesForAdmin() {
    // The posts each recipe was read from, in the order they were added (typed-in text is not a link).
    const sourcesOf = db.prepare(
      "SELECT url FROM recipe_sources WHERE recipe_id = ? AND url NOT LIKE 'text:%' ORDER BY created_at ASC, rowid ASC",
    );
    return db
      .prepare(
        `SELECT r.id, r.title, r.created_at AS createdAt, r.processed_at AS processedAt, r.source_url AS sourceUrl,
                u.email AS addedBy,
                (EXISTS (SELECT 1 FROM recipe_sources s WHERE s.recipe_id = r.id AND s.url NOT LIKE 'text:%')
                  OR (r.source_url IS NOT NULL AND r.source_url NOT LIKE 'text:%')) AS hasSource,
                j.id AS jobId, j.status AS jobStatus, j.error_message AS jobError
         FROM recipes r
         LEFT JOIN users u ON u.id = r.user_id
         LEFT JOIN extraction_jobs j ON j.id = (
           SELECT id FROM extraction_jobs WHERE reprocess_recipe_id = r.id ORDER BY created_at DESC LIMIT 1
         )
         ORDER BY r.created_at DESC`,
      )
      .all()
      .map((row) => {
        const sourceUrls = sourcesOf.all(row.id).map((source) => source.url);
        if (sourceUrls.length === 0 && row.sourceUrl && !row.sourceUrl.startsWith("text:")) sourceUrls.push(row.sourceUrl);
        return {
          id: row.id,
          title: row.title,
          createdAt: row.createdAt,
          processedAt: row.processedAt ?? null,
          addedBy: row.addedBy ?? null,
          hasSource: Boolean(row.hasSource),
          sourceUrls,
          reprocess: row.jobId ? { jobId: row.jobId, status: row.jobStatus, error: row.jobError ?? null } : null,
        };
      });
  }

  /** Recipes with a source link that can be extracted again, oldest first. */
  function listReprocessableRecipeIds() {
    return db
      .prepare(
        `SELECT r.id FROM recipes r
         WHERE EXISTS (SELECT 1 FROM recipe_sources s WHERE s.recipe_id = r.id AND s.url NOT LIKE 'text:%')
            OR (r.source_url IS NOT NULL AND r.source_url NOT LIKE 'text:%')
         ORDER BY r.created_at ASC`,
      )
      .all()
      .map((row) => row.id);
  }

  function getExtractionLogs(id) {
    const row = jobById.get(id);
    if (!row) return null;
    return row.logs ?? "";
  }

  function registeredUsers() {
    return db
      .prepare(
        `SELECT u.email, u.email_verified AS verified, u.created_at AS createdAt,
                MAX(e.created_at) AS lastSeen, COUNT(e.id) AS events
         FROM users u
         LEFT JOIN app_events e ON e.user_id = u.id
         GROUP BY u.id
         ORDER BY u.created_at DESC`,
      )
      .all()
      .map((row) => ({ ...row, verified: Boolean(row.verified), isTest: isTestEmail(row.email) }));
  }

  function clearFinishedExtractionJobs() {
    const result = db
      .prepare("DELETE FROM extraction_jobs WHERE status IN ('completed', 'failed')")
      .run();
    return result.changes;
  }

  function recordEvent(userId, event, recipeId = null, meta = null) {
    try {
      insertEventStmt.run(
        randomUUID(),
        userId ?? null,
        event,
        recipeId ?? null,
        meta ? JSON.stringify(meta) : null,
        new Date().toISOString(),
      );
    } catch {
      // Usage telemetry must never break an app request.
    }
  }

  function telemetryData() {
    const count = (sql, ...params) => db.prepare(sql).get(...params);
    const iso = (daysAgo) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();

    const recipes = {
      total: count("SELECT COUNT(*) AS n FROM recipes").n,
      byCategory: db
        .prepare("SELECT category AS label, COUNT(*) AS count FROM recipes GROUP BY category ORDER BY count DESC")
        .all(),
      // Cuisines are merged before counting, so "Brasileira" and "Brazilian" are one (DESIGN.md 6.3).
      byCuisine: mergedCuisines(
        db.prepare("SELECT cuisine AS label, COUNT(*) AS count FROM recipes WHERE cuisine != '' GROUP BY cuisine").all(),
      ).slice(0, 10),
      latest: db
        .prepare(
          `SELECT r.id, r.title, r.category, r.image_url AS imageUrl, r.created_at AS createdAt,
                  u.email AS addedBy
           FROM recipes r LEFT JOIN users u ON r.user_id = u.id
           ORDER BY r.created_at DESC LIMIT ?`,
        )
        .all(10),
    };

    const durationExpr = "(julianday(updated_at) - julianday(started_at)) * 86400000.0";
    const durations = db
      .prepare(
        `SELECT ${durationExpr} AS ms FROM extraction_jobs
         WHERE status = 'completed' AND started_at IS NOT NULL`,
      )
      .all()
      .map((row) => row.ms)
      .filter((ms) => Number.isFinite(ms) && ms >= 0);
    const averageMs = durations.length
      ? Math.round(durations.reduce((total, ms) => total + ms, 0) / durations.length)
      : null;

    const extraction = {
      completed: count("SELECT COUNT(*) AS n FROM extraction_jobs WHERE status = 'completed'").n,
      failed: count("SELECT COUNT(*) AS n FROM extraction_jobs WHERE status = 'failed'").n,
      averageMs,
      minMs: durations.length ? Math.min(...durations) : null,
      maxMs: durations.length ? Math.max(...durations) : null,
      recent: db
        .prepare(
          `SELECT id, url, status, error_message AS errorMessage,
                  started_at AS startedAt, updated_at AS updatedAt,
                  CASE WHEN started_at IS NOT NULL
                    THEN CAST(${durationExpr} AS INTEGER) END AS durationMs,
                  CASE WHEN logs IS NOT NULL AND logs != '' THEN 1 ELSE 0 END AS hasLogs
           FROM extraction_jobs
           WHERE status IN ('completed', 'failed')
           ORDER BY updated_at DESC LIMIT 10`,
        )
        .all()
        .map((row) => ({
          ...row,
          hasLogs: Boolean(row.hasLogs),
          retryState: row.status === "failed" ? failedJobRetryState(jobById.get(row.id)) : null,
        })),
    };

    const active7 = count(
      "SELECT COUNT(DISTINCT user_id) AS n FROM app_events WHERE user_id IS NOT NULL AND created_at >= ?",
      iso(7),
    ).n;
    const active30 = count(
      "SELECT COUNT(DISTINCT user_id) AS n FROM app_events WHERE user_id IS NOT NULL AND created_at >= ?",
      iso(30),
    ).n;

    const registered = registeredUsers();
    const users = {
      total: count("SELECT COUNT(*) AS n FROM users").n,
      notVerified: registered.filter((user) => !user.verified).length,
      testAccounts: registered.filter((user) => user.isTest).length,
      activeLast7Days: active7,
      activeLast14Days: count(
        "SELECT COUNT(DISTINCT user_id) AS n FROM app_events WHERE user_id IS NOT NULL AND created_at >= ?",
        iso(14),
      ).n,
      activeLast30Days: active30,
      top: db
        .prepare(
          `SELECT u.email, COUNT(*) AS events,
                  SUM(CASE WHEN e.event = 'recipe_view' THEN 1 ELSE 0 END) AS recipeViews,
                  MAX(e.created_at) AS lastSeen
           FROM app_events e JOIN users u ON e.user_id = u.id
           GROUP BY e.user_id ORDER BY events DESC LIMIT 10`,
        )
        .all(),
      registered,
    };

    const access = {
      latest: db
        .prepare(
          `SELECT e.event, e.meta, e.created_at AS at, u.email AS user, r.title AS recipe
           FROM app_events e
           LEFT JOIN users u ON e.user_id = u.id
           LEFT JOIN recipes r ON e.recipe_id = r.id
           ORDER BY e.created_at DESC LIMIT 20`,
        )
        .all(),
      // All-time views with the last 7 days beside them, and whether anyone favorited the recipe.
      topViewed: db
        .prepare(
          `SELECT r.title, COUNT(*) AS views,
                  SUM(CASE WHEN e.created_at >= ? THEN 1 ELSE 0 END) AS views7d,
                  EXISTS (SELECT 1 FROM favorites f WHERE f.recipe_id = r.id) AS favorited
           FROM app_events e JOIN recipes r ON e.recipe_id = r.id
           WHERE e.event = 'recipe_view'
           GROUP BY e.recipe_id ORDER BY views DESC LIMIT 10`,
        )
        .all(iso(7))
        .map((row) => ({ ...row, favorited: Boolean(row.favorited) })),
      topViewed7d: db
        .prepare(
          `SELECT r.title, COUNT(*) AS views
           FROM app_events e JOIN recipes r ON e.recipe_id = r.id
           WHERE e.event = 'recipe_view' AND e.created_at >= ?
           GROUP BY e.recipe_id ORDER BY views DESC LIMIT 10`,
        )
        .all(iso(7)),
      topFavorited: db
        .prepare(
          `SELECT r.title, COUNT(*) AS saves
           FROM favorites f JOIN recipes r ON f.recipe_id = r.id
           GROUP BY f.recipe_id ORDER BY saves DESC LIMIT 10`,
        )
        .all(),
      // A search counts as test data when a test account made it or it reads like a test.
      topSearches: db
        .prepare(
          `SELECT e.meta, COUNT(*) AS count,
                  MAX(CASE WHEN u.email LIKE '%@example.com' OR u.email LIKE '%.test' THEN 1 ELSE 0 END) AS byTestAccount
           FROM app_events e LEFT JOIN users u ON u.id = e.user_id
           WHERE e.event = 'search' AND e.created_at >= ? AND e.meta IS NOT NULL
           GROUP BY e.meta ORDER BY count DESC, MIN(e.created_at) DESC LIMIT 10`,
        )
        .all(iso(30))
        .map((row) => {
          let term = "";
          try {
            term = JSON.parse(row.meta).term ?? "";
          } catch {
            term = "";
          }
          term = term.slice(0, 80);
          return { term, count: row.count, isTest: Boolean(row.byTestAccount) || /\b(test|telemetry)\b/i.test(term) };
        })
        .filter((row) => row.term),
    };

    // Traffic: every app load is recorded, signed-in or not. Device class is
    // derived from the User-Agent server-side; no IP or location is stored.
    const appOpenAll = count("SELECT COUNT(*) AS n FROM app_events WHERE event = 'app_open'").n;
    const appOpen7 = count(
      "SELECT COUNT(*) AS n FROM app_events WHERE event = 'app_open' AND created_at >= ?",
      iso(7),
    ).n;
    const appOpen30 = count(
      "SELECT COUNT(*) AS n FROM app_events WHERE event = 'app_open' AND created_at >= ?",
      iso(30),
    ).n;
    const appOpenAnonymous = count(
      "SELECT COUNT(*) AS n FROM app_events WHERE event = 'app_open' AND user_id IS NULL",
    ).n;
    // Loads per day for the last 30 days, counted by the admin's day (TELEMETRY_TIME_ZONE), not UTC's,
    // so an evening load is not counted as the next day. Days without loads are listed with 0.
    const dayOf = new Intl.DateTimeFormat("en-CA", { timeZone: TELEMETRY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
    const days = new Map();
    for (let back = 29; back >= 0; back -= 1) days.set(dayOf.format(new Date(Date.now() - back * 86400000)), { count: 0, anonymous: 0 });
    for (const row of db
      .prepare("SELECT created_at, user_id FROM app_events WHERE event = 'app_open' AND created_at >= ?")
      .all(iso(31))) {
      const bucket = days.get(dayOf.format(new Date(row.created_at)));
      if (!bucket) continue;
      bucket.count += 1;
      if (!row.user_id) bucket.anonymous += 1;
    }
    const byDay = [...days].map(([day, bucket]) => ({ day, ...bucket }));
    const deviceRows = db
      .prepare("SELECT meta FROM app_events WHERE event = 'app_open' AND meta IS NOT NULL")
      .all()
      .map((row) => {
        try {
          return JSON.parse(row.meta).device ?? "unknown";
        } catch {
          return "unknown";
        }
      });
    const deviceCounts = {};
    for (const device of deviceRows) deviceCounts[device] = (deviceCounts[device] ?? 0) + 1;
    const byDevice = Object.entries(deviceCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((left, right) => right.count - left.count);

    const traffic = {
      appOpensAll: appOpenAll,
      appOpens7d: appOpen7,
      appOpens30d: appOpen30,
      anonymousShare:
        appOpenAll > 0 ? Math.round((appOpenAnonymous / appOpenAll) * 100) : null,
      byDay,
      byDevice,
    };

    const ratings = count("SELECT COUNT(*) AS n, AVG(rating) AS average FROM recipe_ratings");

    return {
      now: new Date().toISOString(),
      timeZone: TELEMETRY_TIME_ZONE,
      eventRetentionDays: EVENT_RETENTION_DAYS,
      dbSizeBytes: (() => {
        if (path === ":memory:") return null;
        try {
          return statSync(path).size;
        } catch {
          return null;
        }
      })(),
      recipes,
      extraction,
      users,
      access,
      traffic,
      favorites: { total: count("SELECT COUNT(*) AS n FROM favorites").n },
      ratings: {
        total: ratings.n ?? 0,
        average: ratings.average != null ? Math.round(ratings.average * 10) / 10 : null,
      },
      queue: {
        active: count("SELECT COUNT(*) AS n FROM extraction_jobs WHERE status IN ('pending', 'processing')").n,
        waiting24h: count(
          "SELECT COUNT(*) AS n FROM extraction_jobs WHERE status = 'failed' AND updated_at >= ?",
          iso(1),
        ).n,
      },
    };
  }

  backfillIngredientNutrition();

  return {
    close: () => db.close(),
    sendEmail: emailSender,
    createUser,
    getUserByEmail,
    getUserById,
    updateUserDisplayName,
    updateUserLanguage,
    noteAppLanguage,
    verifyUser,
    deleteUser,
    checkUserPassword,
    updateUserPassword,
    requestEmailChange,
    resendEmailChange,
    confirmEmailChange,
    verifyEmailCode,
    resendVerificationCode,
    // Password reset
    createPasswordResetCode,
    verifyPasswordResetCode,
    resendPasswordResetCode,
    deleteRecipe,
    updateIngredient,
    updateRecipe,
    updateRecipeSources,
    getBySource,
    getRecipe,
    getRecipeRow,
    getRecipeOwner,
    getSourceRecipeId,
    canViewRecipe,
    setRecipeVisibility,
    list,
    saveImported,
    replaceExtractedContent,
    createReprocessJob,
    listReprocessableRecipeIds,
    listRecipesForAdmin,
    listUntranslatedRecipes,
    saveRecipeTranslations,
    createExtractionJob,
    createTextJob,
    textJobUrl,
    getExtractionJob,
    getExtractionJobByUrl,
    getExtractionJobsByUrl,
    getRecentFailedJob,
    linkExtractionJobToRecipe,
    listExtractionJobs,
    listPublicExtractionJobs,
    getPublicExtractionJob,
    retryExtractionJob,
    retryFailedJobAsAdmin,
    dismissFailedJob,
    addJobWatcher,
    isJobWatcher,
    listJobWatchers,
    listRecoverableExtractionJobs,
    updateExtractionJob,
    recordEvent,
    getExtractionLogs,
    registeredUsers,
    clearFinishedExtractionJobs,
    telemetryData,
    // Favorites
    listFavorites,
    isFavorite,
    addFavorite,
    removeFavorite,
    // Ratings
    getMyRating,
    setRating,
    removeRating,
    // History
    getUserHistory,
    addToHistory,
    // Classes, Cook-Alongs, and public recipes
    classes: classStore,
    public: publicStore,
    push: pushStore,
  };
}
