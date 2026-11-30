import assert from "node:assert/strict";
import test from "node:test";
import { detectAllergens, normalizeAllergenTags, resolveAllergens } from "./allergens.js";

const names = (...items) => items.map((name) => ({ name }));

test("detects common allergens in English and Portuguese ingredient names", () => {
  assert.deepEqual(detectAllergens(names("2 eggs", "unsalted butter", "all-purpose flour")), ["Dairy", "Eggs", "Gluten"]);
  assert.deepEqual(detectAllergens(names("ovos", "leite condensado", "farinha de trigo")), ["Dairy", "Eggs", "Gluten"]);
  assert.deepEqual(detectAllergens(names("camarões", "salmão", "gergelim")), ["Fish", "Shellfish", "Sesame"]);
  assert.deepEqual(detectAllergens(names("peanut butter", "soy sauce", "toasted cashews")), [
    "Gluten",
    "Nuts",
    "Peanuts",
    "Soy",
  ]);
});

test("ignores look-alikes and dairy-free or gluten-free versions", () => {
  assert.deepEqual(detectAllergens(names("eggplant", "butternut squash", "nutmeg", "noz-moscada")), []);
  assert.deepEqual(detectAllergens(names("coconut milk", "almond flour")), ["Nuts"]);
  assert.deepEqual(detectAllergens(names("rice flour", "rice noodles", "corn tortillas", "tamari")), ["Soy"]);
  assert.deepEqual(detectAllergens(names("leite de coco", "creamy tomato")), []);
  assert.deepEqual(detectAllergens(names("PBfit Peanut Flour Baking Blend")), ["Peanuts"]);
});

test("keeps tags a recipe already has and only fills in missing ones", () => {
  assert.deepEqual(normalizeAllergenTags(["dairy", "Gluten", "glitter", 4]), ["Dairy", "Gluten"]);
  assert.deepEqual(resolveAllergens({ allergenTags: ["Fish"], ingredients: names("milk") }), ["Fish"]);
  assert.deepEqual(resolveAllergens({ allergenTags: [], ingredients: names("milk") }), ["Dairy"]);
  assert.deepEqual(resolveAllergens({}), []);
});
