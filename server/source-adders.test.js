import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createRecipeStore } from "./recipe-store.js";
import { validateRecipeResult } from "./recipe-schema.js";

const recipe = validateRecipeResult({
  title: "Lemon pasta",
  description: "Bright and quick.",
  category: "Dinner",
  cuisine: "Italian",
  mealTypes: ["Dinner"],
  dietTags: [],
  prepTimeMinutes: 20,
  basePortions: 2,
  ingredients: [
    { amount: 200, unit: "g", name: "spaghetti", nutrition: { calories: null, protein: null, carbs: null, fat: null } },
    { amount: 1, unit: "piece", name: "lemon", nutrition: { calories: null, protein: null, carbs: null, fat: null } },
  ],
  instructions: ["Boil the pasta.", "Toss with lemon."],
  totals: { calories: null, protein: null, carbs: null, fat: null },
});

test("each video records who added it, and the recipe names everyone in order (DESIGN.md 4.2, 4.2.1)", () => {
  const directory = mkdtempSync(join(tmpdir(), "recipetor-source-adders-"));
  const store = createRecipeStore(join(directory, "recipes.sqlite"), { generateCode: () => "123456", emailSender: async () => true });
  try {
    const ana = store.createUser("ana@example.test", "secret12", "Ana");
    const maya = store.createUser("maya@example.test", "secret12", "Maya");
    const bo = store.createUser("bo@example.test", "secret12", null);
    const first = store.saveImported("https://www.instagram.com/reel/A/", recipe, ana.id).recipe;
    store.setRecipeVisibility(first.id, "public", [], ana.id);
    // The same recipe from two more posts: it gains their links.
    store.saveImported("https://www.instagram.com/reel/B/", recipe, maya.id);
    store.saveImported("https://www.facebook.com/reel/1/", recipe, bo.id);

    const seenByMaya = store.getRecipe(first.id, maya.id);
    assert.equal(seenByMaya.sourceUrls.length, 3);
    assert.deepEqual(seenByMaya.sourceAddedBy, ["Ana", "you", "a Recipetor family"]);
    assert.deepEqual(seenByMaya.addedByNames, ["Ana", "you", "a Recipetor family"]);
    assert.equal(seenByMaya.addedBy, "Ana");

    // Editing the links keeps who added the ones that stay; a new one is the editor's.
    store.updateRecipeSources(first.id, ["https://www.instagram.com/reel/B/", "https://www.instagram.com/reel/A/", "https://www.tiktok.com/@cook/video/9"], ana.id);
    const edited = store.getRecipe(first.id, ana.id);
    const byUrl = Object.fromEntries(edited.sourceUrls.map((url, index) => [url, edited.sourceAddedBy[index]]));
    assert.equal(byUrl["https://www.instagram.com/reel/B/"], "Maya");
    assert.equal(byUrl["https://www.instagram.com/reel/A/"], "you");
    assert.equal(byUrl["https://www.tiktok.com/@cook/video/9"], "you");
    assert.deepEqual(edited.addedByNames, ["you", "Maya"]);

    const shared = store.public.getPublicRecipe(first.id);
    assert.deepEqual(shared.sources.map((source) => source.addedBy), edited.sourceUrls.map((url) => (byUrl[url] === "you" ? "Ana" : byUrl[url])));
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
