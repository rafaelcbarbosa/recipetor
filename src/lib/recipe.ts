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
  sourcePosts?: string[];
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

/** The Instagram posts a recipe was found in, first found first (DESIGN.md 4.2.1). */
export function recipeSources(recipe: Pick<Recipe, "sourceUrls" | "sourcePosts">): string[] {
  return recipe.sourceUrls?.length ? recipe.sourceUrls : (recipe.sourcePosts ?? []);
}

/** "Reel", "Video" or "Post", from an Instagram link's path. */
export function instagramPostKind(url: string): "Reel" | "Video" | "Post" {
  if (/\/reels?\//.test(url)) return "Reel";
  if (/\/tv\//.test(url)) return "Video";
  return "Post";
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
