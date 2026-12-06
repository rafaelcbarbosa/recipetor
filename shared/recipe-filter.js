// Library search and filters, shared by the server (GET /api/recipes) and the app,
// so both always agree. Filters combine with AND (DESIGN.md 4.1):
//   q         every word must appear in the title, description, tags, cuisine or ingredients
//   meals     the recipe is any of these meals
//   cuisines  the recipe is any of these cuisines
//   diets     the recipe meets every one of these diets
//   allergens the recipe contains none of these allergens ("free of")

/** Allergen tags the app knows, in display order. */
export const ALLERGENS = ["Dairy", "Eggs", "Gluten", "Nuts", "Peanuts", "Soy", "Fish", "Shellfish", "Sesame"];

const lower = (value) => String(value ?? "").toLowerCase();
const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);

function mealsOf(recipe) {
  const meals = new Set(list(recipe.mealTypes).map(lower));
  const category = lower(recipe.category);
  if (category && category !== "other") meals.add(category === "snacks" ? "snack" : category);
  return meals;
}

export function searchText(recipe) {
  return [
    recipe.title,
    recipe.description,
    recipe.category,
    recipe.cuisine,
    ...list(recipe.mealTypes),
    ...list(recipe.dietTags),
    ...list(recipe.customTags),
    ...(Array.isArray(recipe.ingredients) ? recipe.ingredients.map((item) => item?.name) : []),
    // Search matches the reader's language and the original (DESIGN.md 2.9).
    ...Object.values(recipe.translations ?? {}).flatMap((text) => [
      text?.title,
      text?.description,
      ...(Array.isArray(text?.ingredients) ? text.ingredients : []),
    ]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function matchesRecipe(recipe, filters = {}) {
  const words = lower(filters.q).trim().split(/\s+/).filter(Boolean);
  if (words.length) {
    const text = searchText(recipe);
    if (!words.every((word) => text.includes(word))) return false;
  }
  const meals = list(filters.meals).map(lower);
  if (meals.length) {
    const recipeMeals = mealsOf(recipe);
    if (!meals.some((meal) => recipeMeals.has(meal === "snacks" ? "snack" : meal))) return false;
  }
  const cuisines = list(filters.cuisines).map(lower);
  if (cuisines.length && !cuisines.includes(lower(recipe.cuisine))) return false;
  const diets = list(filters.diets).map(lower);
  if (diets.length) {
    const recipeDiets = new Set(list(recipe.dietTags).map(lower));
    if (!diets.every((diet) => recipeDiets.has(diet))) return false;
  }
  const allergens = list(filters.allergens).map(lower);
  if (allergens.length) {
    const contains = new Set(list(recipe.allergenTags).map(lower));
    if (allergens.some((allergen) => contains.has(allergen))) return false;
  }
  return true;
}

/** Reads filters from URL search params: repeated keys or comma-separated values both work. */
export function filtersFromParams(params) {
  const many = (key) =>
    params
      .getAll(key)
      .flatMap((value) => value.split(","))
      .map((value) => value.trim())
      .filter(Boolean);
  return {
    q: params.get("q") ?? "",
    meals: many("meal"),
    cuisines: many("cuisine"),
    diets: many("diet"),
    allergens: many("allergen"),
  };
}
