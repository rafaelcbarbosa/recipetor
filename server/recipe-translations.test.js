import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createRecipeStore } from "./recipe-store.js";
import { normalizeLanguage, validateRecipeResult } from "./recipe-schema.js";

// What the extractor returns for a Portuguese post (DESIGN.md 2.9): the recipe in its own language,
// plus its text in English and Portuguese (Brazil).
const extracted = {
  title: "Pão de queijo",
  description: "Petiscos de queijo crocantes.",
  category: "Snack",
  cuisine: "Brazilian",
  mealTypes: ["Snack"],
  dietTags: ["Vegetarian"],
  prepTimeMinutes: 40,
  basePortions: 20,
  ingredients: [
    { amount: 500, unit: "g", name: "polvilho azedo", nutrition: { calories: null, protein: null, carbs: null, fat: null } },
    { amount: 2, unit: "piece", name: "ovos", nutrition: { calories: null, protein: null, carbs: null, fat: null } },
  ],
  instructions: ["Misture tudo.", "Asse por 25 minutos."],
  totals: { calories: null, protein: null, carbs: null, fat: null },
  language: "pt",
  translations: {
    en: {
      title: "Pão de queijo",
      description: "Crispy cheese bites.",
      ingredients: ["sour tapioca starch", "eggs"],
      instructions: ["Mix everything.", "Bake for 25 minutes."],
    },
    "pt-BR": {
      title: "Pão de queijo",
      description: "Petiscos de queijo crocantes.",
      ingredients: ["polvilho azedo", "ovos"],
      instructions: ["Misture tudo.", "Asse por 25 minutos."],
    },
  },
};

test("language codes are normalized; any Portuguese is pt-BR", () => {
  assert.equal(normalizeLanguage("pt"), "pt-BR");
  assert.equal(normalizeLanguage("pt-PT"), "pt-BR");
  assert.equal(normalizeLanguage("en-US"), "en");
  assert.equal(normalizeLanguage("es"), "es");
  assert.equal(normalizeLanguage("es_mx"), "es-MX");
  assert.equal(normalizeLanguage("Portuguese"), null);
  assert.equal(normalizeLanguage(undefined), null);
});

test("complete translations are kept, without repeating the original language", () => {
  const recipe = validateRecipeResult(extracted);
  assert.equal(recipe.originalLang, "pt-BR");
  assert.deepEqual(Object.keys(recipe.translations), ["en"]);
  assert.deepEqual(recipe.translations.en.ingredients, ["sour tapioca starch", "eggs"]);
  assert.deepEqual(recipe.translations.en.steps, ["Mix everything.", "Bake for 25 minutes."]);
});

test("a translation that doesn't line up is dropped and never fails the import", () => {
  const recipe = validateRecipeResult({
    ...extracted,
    language: "es",
    translations: {
      en: { ...extracted.translations.en, ingredients: ["eggs"] },
      "pt-BR": { ...extracted.translations["pt-BR"], title: "" },
    },
  });
  assert.equal(recipe.originalLang, "es");
  assert.deepEqual(recipe.translations, {});

  const older = validateRecipeResult({ ...extracted, language: undefined, translations: undefined });
  assert.equal(older.originalLang, null);
  assert.deepEqual(older.translations, {});
});

test("imported recipes keep their translations until their text is edited", () => {
  const directory = mkdtempSync(join(tmpdir(), "recipetor-translations-"));
  const store = createRecipeStore(join(directory, "recipes.sqlite"), {
    generateCode: () => "123456",
    emailSender: async () => true,
  });
  try {
    const { recipe } = store.saveImported(null, validateRecipeResult(extracted), null);
    assert.equal(recipe.originalLang, "pt-BR");
    assert.equal(recipe.translations.en.description, "Crispy cheese bites.");
    assert.deepEqual(recipe.translations.en.steps, ["Mix everything.", "Bake for 25 minutes."]);

    store.updateRecipe(recipe.id, { cuisine: "Brazilian" }, null, true);
    assert.ok(store.getRecipe(recipe.id, null, true).translations.en, "a non-text edit keeps them");

    store.updateRecipe(recipe.id, { steps: ["Misture tudo e asse."] }, null, true);
    assert.deepEqual(store.getRecipe(recipe.id, null, true).translations, {});
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("older recipes are listed until translated, then their translations are stored", () => {
  const directory = mkdtempSync(join(tmpdir(), "recipetor-backfill-"));
  const store = createRecipeStore(join(directory, "recipes.sqlite"), {
    generateCode: () => "123456",
    emailSender: async () => true,
  });
  try {
    const older = validateRecipeResult({ ...extracted, language: undefined, translations: undefined });
    const { recipe } = store.saveImported(null, older, null);
    const listed = store.listUntranslatedRecipes();
    assert.deepEqual(listed.map((item) => item.id), [recipe.id]);
    assert.deepEqual(listed[0].steps, ["Misture tudo.", "Asse por 25 minutos."]);

    store.saveRecipeTranslations(recipe.id, {
      originalLang: "pt-BR",
      translations: { en: { title: "Cheese bread", description: "", ingredients: ["starch", "eggs"], steps: ["Mix.", "Bake."] } },
    });
    const saved = store.getRecipe(recipe.id, null, true);
    assert.equal(saved.originalLang, "pt-BR");
    assert.equal(saved.translations.en.title, "Cheese bread");
    assert.deepEqual(store.listUntranslatedRecipes(), []);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
