import { normalizeAllergenTags } from "./allergens.js";
const CATEGORIES = new Set(["Breakfast", "Lunch", "Dinner", "Dessert", "Snack", "Other"]);
const MEAL_TYPES = ["Breakfast", "Lunch", "Dinner", "Dessert", "Snack"];
const DIET_ALIASES = {
  vegan: "Vegan",
  vegetarian: "Vegetarian",
  "gluten-free": "Gluten-free",
  glutenfree: "Gluten-free",
  "gluten free": "Gluten-free",
  "low-carb": "Low-carb",
  lowcarb: "Low-carb",
  "low carb": "Low-carb",
  "dairy-free": "Dairy-free",
  dairyfree: "Dairy-free",
  "dairy free": "Dairy-free",
  pescatarian: "Pescatarian",
  "high-protein": "High-protein",
  highprotein: "High-protein",
};

function normalizeTagList(value, maxItems) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const tags = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.trim().replace(/\s+/g, " ");
    if (!clean || clean.length > 40) continue;
    const tag = DIET_ALIASES[clean.toLowerCase()] ?? clean;
    if (seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
    if (tags.length >= maxItems) break;
  }
  return tags;
}

function normalizeMealTypes(value, category) {
  const fallback = category === "Other" ? [] : [category];
  if (!Array.isArray(value)) return fallback;
  const seen = new Set();
  const meals = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const key = item.trim().toLowerCase();
    const meal = MEAL_TYPES.find(
      (candidate) => candidate.toLowerCase() === key || (key === "snacks" && candidate === "Snack"),
    );
    if (!meal || seen.has(meal)) continue;
    seen.add(meal);
    meals.push(meal);
  }
  return meals.length ? meals : fallback;
}
const CATEGORY_STYLE = {
  Breakfast: { emoji: "🍳", color: "berry" },
  Lunch: { emoji: "🥗", color: "avocado" },
  Dinner: { emoji: "🍽️", color: "lemon" },
  Dessert: { emoji: "🍰", color: "berry" },
  Snack: { emoji: "🥑", color: "avocado" },
  Other: { emoji: "🍴", color: "lemon" },
};

function validateNutrition(value, name, { allowNull = true } = {}) {
  if (value === null || value === undefined) {
    if (allowNull) return null;
    throw new Error(`The recipe extractor returned an invalid ${name}.`);
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`The recipe extractor returned an invalid ${name}.`);
  }
  return value;
}

function validateIngredientNutrition(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new Error("The recipe extractor returned invalid ingredient nutrition.");
  }
  return {
    calories: validateNutrition(item.calories, "calories"),
    protein: validateNutrition(item.protein, "protein"),
    carbs: validateNutrition(item.carbs, "carbs"),
    fat: validateNutrition(item.fat, "fat"),
  };
}

function boundedString(value, name, maxLength, { allowEmpty = false } = {}) {
  if (typeof value !== "string") {
    throw new Error(`The recipe extractor returned an invalid ${name}.`);
  }
  const clean = value.trim();
  if ((!allowEmpty && clean.length === 0) || clean.length > maxLength) {
    throw new Error(`The recipe extractor returned an invalid ${name}.`);
  }
  return clean;
}

/** The languages Recipetor ships in; recipes are translated into each (DESIGN.md 2.9). */
export const SUPPORTED_LANGS = ["en", "pt-BR"];

/**
 * A recipe's original language as a short BCP 47 code ("en", "pt-BR", "es"), or null. Any Portuguese
 * counts as pt-BR, the only Portuguese the app has.
 */
export function normalizeLanguage(value) {
  if (typeof value !== "string") return null;
  const code = value.trim().replace("_", "-");
  const match = code.match(/^([A-Za-z]{2,3})(?:-([A-Za-z]{2}|\d{3}))?$/);
  if (!match) return null;
  const language = match[1].toLowerCase();
  if (language === "pt") return "pt-BR";
  if (language === "en") return "en";
  return match[2] ? `${language}-${match[2].toUpperCase()}` : language;
}

function translationText(value, maxLength, allowEmpty = false) {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  if ((!allowEmpty && !clean) || clean.length > maxLength) return null;
  return clean;
}

/**
 * The extractor's translations ({ en: {...}, "pt-BR": {...} }), kept only when complete: a title,
 * a description, one name per ingredient and one text per step, in the recipe's order. A bad or
 * missing language is dropped, never failing the import; the original language is not repeated.
 */
export function normalizeTranslations(value, { originalLang, ingredientCount, stepCount }) {
  const result = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const lang of SUPPORTED_LANGS) {
    if (lang === originalLang) continue;
    const entry = value[lang];
    if (!entry || typeof entry !== "object") continue;
    const title = translationText(entry.title, 150);
    const description = translationText(entry.description ?? "", 500, true);
    const names = Array.isArray(entry.ingredients) ? entry.ingredients.map((name) => translationText(name, 250)) : [];
    const steps = Array.isArray(entry.instructions) ? entry.instructions.map((step) => translationText(step, 1500)) : [];
    if (title === null || description === null) continue;
    if (names.length !== ingredientCount || names.some((name) => name === null)) continue;
    if (steps.length !== stepCount || steps.some((step) => step === null)) continue;
    result[lang] = { title, description, ingredients: names, steps };
  }
  return result;
}

function boundedNumber(value, name, { min = 0, max = 10000, allowNull = false } = {}) {
  if (value === null || value === undefined) {
    if (allowNull) return null;
    throw new Error(`The recipe extractor returned an invalid ${name}.`);
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`The recipe extractor returned an invalid ${name}.`);
  }
  return value;
}

function validateIngredientLine(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new Error("The recipe extractor returned an invalid ingredient line.");
  }
  const amount = boundedNumber(item.amount, "amount", { min: 0, max: 100000, allowNull: true });
  const unit = boundedString(item.unit ?? "", "unit", 30, { allowEmpty: true });
  const name = boundedString(item.name, "ingredient name", 250);
  return { amount, unit, name };
}

/**
 * Validates a recipe returned by the recipe extractor and normalizes it into
 * the shape the recipe store persists.
 */
export function validateRecipeResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The recipe extractor returned an invalid recipe.");
  }
  const title = boundedString(value.title, "title", 150);
  const description = boundedString(value.description ?? "", "description", 500, { allowEmpty: true });
  const category = CATEGORIES.has(value.category) ? value.category : "Other";
  const cuisine = typeof value.cuisine === "string" ? value.cuisine.trim().slice(0, 50) : "";
  const mealTypes = normalizeMealTypes(value.mealTypes, category);
  const dietTags = normalizeTagList(value.dietTags, 8);
  const customTags = normalizeTagList(value.customTags, 10);
  const prepTimeMinutes = value.prepTimeMinutes ?? null;
  if (
    prepTimeMinutes !== null &&
    (!Number.isInteger(prepTimeMinutes) || prepTimeMinutes < 1 || prepTimeMinutes > 1440)
  ) {
    throw new Error("The recipe extractor returned an invalid preparation time.");
  }
  // Optional facets never fail an extraction (UI-IMPLEMENTATION step 4): bad values become unknown.
  const basePortions =
    typeof value.basePortions === "number" && Number.isFinite(value.basePortions) && value.basePortions >= 1 && value.basePortions <= 1000
      ? value.basePortions
      : null;
  const allergenTags = normalizeAllergenTags(value.allergenTags);
  if (!Array.isArray(value.ingredients) || value.ingredients.length < 1 || value.ingredients.length > 50) {
    throw new Error("The recipe extractor returned an invalid ingredient list.");
  }
  if (
    !Array.isArray(value.instructions) ||
    value.instructions.length < 1 ||
    value.instructions.length > 40
  ) {
    throw new Error("The recipe extractor returned invalid cooking instructions.");
  }

  const ingredients = value.ingredients.map((item) => {
    const base = validateIngredientLine(item);
    const nutrition = item.nutrition
      ? validateIngredientNutrition(item.nutrition)
      : { calories: null, protein: null, carbs: null, fat: null };
    return { ...base, nutrition };
  });

  const totals = value.totals
    ? {
        calories: validateNutrition(value.totals.calories, "total calories", { allowNull: true }),
        protein: validateNutrition(value.totals.protein, "total protein", { allowNull: true }),
        carbs: validateNutrition(value.totals.carbs, "total carbs", { allowNull: true }),
        fat: validateNutrition(value.totals.fat, "total fat", { allowNull: true }),
      }
    : null;
  // Treat an empty totals object (all null or all zero) as unknown so the
  // store computes totals from ingredients and the UI does not render null or
  // 0 calories for a recipe whose nutrition was not available.
  const normalizedTotals =
    totals &&
    [totals.calories, totals.protein, totals.carbs, totals.fat].every(
      (value) => value === null || value === 0,
    )
      ? null
      : totals;

  const steps = value.instructions.map((item) => boundedString(item, "instruction", 1500));
  const style = CATEGORY_STYLE[category];
  const originalLang = normalizeLanguage(value.language);
  const translations = normalizeTranslations(value.translations, {
    originalLang,
    ingredientCount: ingredients.length,
    stepCount: steps.length,
  });

  return {
    title,
    description,
    category,
    cuisine,
    mealTypes,
    dietTags,
    customTags,
    allergenTags,
    prepTimeMinutes,
    basePortions,
    emoji: style.emoji,
    color: style.color,
    ingredients,
    steps,
    totals: normalizedTotals,
    originalLang,
    translations,
  };
}
