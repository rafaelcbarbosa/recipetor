// Translates recipes that have no translation yet (DESIGN.md 2.9), one at a time, through the
// extractor's /translate endpoint. Recipes saved before translations existed need this once; a
// recipe whose translation fails is left as it is and tried again on the next run.
//
//   node --env-file=.env scripts/translate-recipes.mjs [--dry-run] [--limit N]
//
// --dry-run asks for the translations and prints them without saving anything.

import { createRecipeStore } from "../server/recipe-store.js";
import { translateRecipeText } from "../server/http-extractor.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const limitIndex = args.indexOf("--limit");
const limit = limitIndex >= 0 ? Number(args[limitIndex + 1]) : Infinity;

const store = createRecipeStore(process.env.RECIPETOR_DB_PATH || "./data/recipetor.sqlite");
const recipes = store.listUntranslatedRecipes().slice(0, limit);
console.log(`${recipes.length} recipe(s) to translate${dryRun ? " (dry run: nothing is saved)" : ""}`);

let translated = 0;
let failed = 0;
for (const [index, recipe] of recipes.entries()) {
  const label = `[${index + 1}/${recipes.length}] ${recipe.title}`;
  const started = Date.now();
  try {
    const result = await translateRecipeText(recipe);
    const languages = Object.keys(result.translations);
    const seconds = Math.round((Date.now() - started) / 1000);
    if (languages.length === 0) {
      failed += 1;
      console.log(`${label}: no complete translation came back (${seconds}s); left for the next run`);
      continue;
    }
    if (!dryRun) store.saveRecipeTranslations(recipe.id, result);
    translated += 1;
    const sample = Object.entries(result.translations).map(([lang, text]) => `${lang} "${text.title}"`).join(", ");
    console.log(`${label}: written in ${result.originalLang ?? "unknown"} → ${sample} (${seconds}s)`);
  } catch (error) {
    failed += 1;
    console.log(`${label}: failed: ${error instanceof Error ? error.message : error}`);
  }
}

store.close();
console.log(`Done: ${translated} translated, ${failed} left for the next run.`);
