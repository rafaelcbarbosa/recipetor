/** Recipe shapes from the API and small formatting helpers shared by the screens. */
import { formatDate, formatNumber, t } from "./i18n.ts";
import { cuisineLabel, mealLabel } from "./tags.ts";

export type Nutrition = {
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
};

export type IngredientLine = {
  amount: number | null;
  unit: string;
  name: string;
  nutrition?: Nutrition | null;
};

/** A recipe's text in one language (DESIGN.md 2.9); amounts and units stay on the recipe. */
export type RecipeTranslation = {
  title: string;
  description: string;
  ingredients: string[];
  steps: string[];
};

export type Recipe = {
  id: string;
  title: string;
  description?: string;
  category: string;
  cuisine?: string;
  mealTypes?: string[];
  dietTags?: string[];
  customTags?: string[];
  prepTimeMinutes?: number | null;
  basePortions?: number | null;
  baseServings?: number | null;
  time?: string;
  emoji?: string;
  color?: string;
  imageUrl?: string | null;
  ingredients?: IngredientLine[];
  steps?: string[];
  totals?: Nutrition | null;
  nutritionPerPortion?: Nutrition | null;
  source?: string;
  sourceUrls?: string[];
  /** When each of sourceUrls was added (ISO), same order. */
  sourceAddedAt?: (string | null)[];
  /** Who added each of sourceUrls ("you", a display name, "a Recipetor family"), same order; null when unknown. */
  sourceAddedBy?: (string | null)[];
  /** Everyone who added one of its videos, in the order they added them, each once (DESIGN.md 4.2). */
  addedByNames?: string[];
  sourcePosts?: string[];
  /** The language the recipe was written in ("en", "pt-BR", "es"…), null when unknown (DESIGN.md 2.9). */
  originalLang?: string | null;
  /** The recipe's text in each other supported language, in the recipe's ingredient and step order. */
  translations?: Partial<Record<"en" | "pt-BR", Partial<RecipeTranslation>>>;
  /** "you", the adder's display name, or "a Recipetor family"; null when nobody added it (DESIGN.md 4.2). */
  addedBy?: string | null;
  sourceCount?: number;
  ratingAvg?: number;
  ratingCount?: number;
  isFavorite?: boolean;
  myRating?: number | null;
  canDelete?: boolean;
  canEdit?: boolean;
  visibility?: "private" | "class" | "public";
  classIds?: string[];
  sourceUrl?: string | null;
  sourceCredit?: string | null;
  allergenTags?: string[];
  stepJobs?: string[];
  isExample?: boolean;
};

/** The posts and videos a recipe was found in, first found first (DESIGN.md 4.2.1). */
export function recipeSources(recipe: Pick<Recipe, "sourceUrls" | "sourcePosts">): string[] {
  return recipe.sourceUrls?.length ? recipe.sourceUrls : (recipe.sourcePosts ?? []);
}

/** "Instagram reel", "Facebook video", "TikTok video"…: where a link lives and what it is (DESIGN.md 4.2.1). */
export function videoSourceLabel(url: string): string {
  let host = "";
  let path = "";
  try {
    const parsed = new URL(url);
    host = parsed.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, "");
    path = parsed.pathname.toLowerCase();
  } catch {
    return t("video.other");
  }
  if (host === "instagram.com" || host === "instagr.am") {
    if (/\/reels?\//.test(path)) return t("video.instagramReel");
    if (/\/tv\//.test(path)) return t("video.instagramVideo");
    return t("video.instagramPost");
  }
  if (host === "facebook.com" || host === "fb.com" || host === "fb.watch") {
    if (/\/reels?\//.test(path)) return t("video.facebookReel");
    if (host === "fb.watch" || /\/videos?\/|\/watch/.test(path)) return t("video.facebookVideo");
    return t("video.facebookPost");
  }
  if (host.endsWith("tiktok.com")) return t("video.tiktok");
  if (host === "youtu.be" || host.endsWith("youtube.com")) return /\/shorts\//.test(path) ? t("video.youtubeShort") : t("video.youtube");
  return t("video.other");
}

/** "Nov 12" / "12 de nov.", with the year outside the current year. */
export function shortDate(iso: string | null | undefined, today = new Date()) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return formatDate(date, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}

export type HistoryEntry = Recipe & { action: string; createdAt: string };

/** Who added a recipe, from the server's "you" / "a Recipetor family" / display name (DESIGN.md 4.2). */
export function addedByName(value: string) {
  if (value === "you") return t("recipe.addedBy.you");
  if (value === "a Recipetor family") return t("recipe.addedBy.family");
  return value;
}

/**
 * "Added by Coxinha", "Added by Coxinha and Maya", "Added by Coxinha, Maya and 1 more" (DESIGN.md 4.2);
 * null when nobody is recorded.
 */
export function addedByLine(recipe: Pick<Recipe, "addedByNames" | "addedBy">) {
  const names = (recipe.addedByNames?.length ? recipe.addedByNames : recipe.addedBy ? [recipe.addedBy] : []).map(addedByName);
  if (names.length === 0) return null;
  return t("recipe.addedByNames", { count: names.length, first: names[0], second: names[1] ?? "", others: Math.max(0, names.length - 2) });
}

/** "0.5" / "0,5". */
export function formatQuantity(value: number) {
  return formatNumber(Math.round(value * 100) / 100, { maximumFractionDigits: 2 });
}

/** "1,420" / "1.420". */
export function formatKcal(value: number) {
  return formatNumber(value, { maximumFractionDigits: 0 });
}

export function shortenUrl(url: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    const path = parsed.pathname.replace(/\/$/, "");
    return `${host}${path}`;
  } catch {
    return url;
  }
}

/** Base servings a recipe's amounts are written for (at least 1). */
export function recipeBaseServings(recipe: Recipe) {
  return recipe.baseServings ?? recipe.basePortions ?? 1;
}

/** "Italian · Dinner · 30 min" / "Italiana · Jantar · 30 min" */
export function recipeSubtitle(recipe: Recipe) {
  const meal = recipe.mealTypes?.[0] ?? (recipe.category && recipe.category !== "Other" ? recipe.category : null);
  const parts = [
    recipe.cuisine ? cuisineLabel(recipe.cuisine) : null,
    meal ? mealLabel(meal) : null,
    recipe.prepTimeMinutes ? t("recipe.minutes", { minutes: recipe.prepTimeMinutes }) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : t("recipe.fallbackSubtitle");
}
