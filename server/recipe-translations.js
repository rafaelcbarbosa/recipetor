// Reads a recipe's stored translations (DESIGN.md 2.9), for the recipe store and the public store.
// Each language holds the title, description, ingredient names and steps in the recipe's order; one
// that no longer lines up with the recipe (edited since) is left out rather than shown wrong.

function parseList(value) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function createTranslationReader(db) {
  const byRecipe = db.prepare(
    "SELECT lang, title, description, ingredient_names_json, steps_json FROM recipe_translations WHERE recipe_id = ?",
  );
  const titlesByRecipe = db.prepare("SELECT lang, title, description FROM recipe_translations WHERE recipe_id = ?");

  /** Full translations for one recipe: { en: { title, description, ingredients, steps } }. */
  function translationsFor(recipeId, { ingredientCount, stepCount }) {
    const result = {};
    for (const row of byRecipe.all(recipeId)) {
      const ingredients = parseList(row.ingredient_names_json);
      const steps = parseList(row.steps_json);
      if (ingredients.length !== ingredientCount || steps.length !== stepCount) continue;
      result[row.lang] = { title: row.title, description: row.description, ingredients, steps };
    }
    return result;
  }

  /** Titles and descriptions only, for lists such as Discover. */
  function titlesFor(recipeId) {
    const result = {};
    for (const row of titlesByRecipe.all(recipeId)) result[row.lang] = { title: row.title, description: row.description };
    return result;
  }

  return { translationsFor, titlesFor };
}
