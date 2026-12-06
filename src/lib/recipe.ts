/** Recipe shapes from the API and small formatting helpers shared by the screens. */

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
    return "Video";
  }
  if (host === "instagram.com" || host === "instagr.am") {
    if (/\/reels?\//.test(path)) return "Instagram reel";
    if (/\/tv\//.test(path)) return "Instagram video";
    return "Instagram post";
  }
  if (host === "facebook.com" || host === "fb.com" || host === "fb.watch") {
    if (/\/reels?\//.test(path)) return "Facebook reel";
    if (host === "fb.watch" || /\/videos?\/|\/watch/.test(path)) return "Facebook video";
    return "Facebook post";
  }
  if (host.endsWith("tiktok.com")) return "TikTok video";
  if (host === "youtu.be" || host.endsWith("youtube.com")) return /\/shorts\//.test(path) ? "YouTube short" : "YouTube video";
  return "Video";
}

/** "Nov 12", or "Nov 12, 2025" outside the current year. */
export function shortDate(iso: string | null | undefined, today = new Date()) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}

export type HistoryEntry = Recipe & { action: string; createdAt: string };

const numberFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const kcalFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

export function formatQuantity(value: number) {
  return numberFormatter.format(Math.round(value * 100) / 100);
}

export function formatKcal(value: number) {
  return kcalFormatter.format(value);
}

export function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return count === 1 ? singular : plural;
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

/** "Italian · Dinner · 30 min" */
export function recipeSubtitle(recipe: Recipe) {
  const meal = recipe.mealTypes?.[0] ?? (recipe.category && recipe.category !== "Other" ? recipe.category : null);
  const parts = [recipe.cuisine, meal, recipe.prepTimeMinutes ? `${recipe.prepTimeMinutes} min` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Recipe";
}
