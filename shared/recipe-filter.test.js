import assert from "node:assert/strict";
import test from "node:test";
import { filtersFromParams, matchesRecipe } from "./recipe-filter.js";

const pasta = {
  title: "Creamy tomato pasta",
  category: "Dinner",
  cuisine: "Italian",
  mealTypes: ["Dinner", "Lunch"],
  dietTags: ["Vegetarian"],
  allergenTags: ["Dairy", "Gluten"],
  ingredients: [{ name: "spaghetti" }, { name: "cream" }],
};
const salad = {
  title: "Chickpea salad",
  category: "Snacks",
  cuisine: "Mediterranean",
  mealTypes: [],
  dietTags: ["Vegan", "Vegetarian", "Gluten-free"],
  allergenTags: ["Sesame"],
  ingredients: [{ name: "chickpeas" }, { name: "tahini" }],
};
const pick = (filters) => [pasta, salad].filter((recipe) => matchesRecipe(recipe, filters)).map((r) => r.title);

test("search matches every word across title, tags and ingredients", () => {
  assert.deepEqual(pick({ q: "tahini" }), ["Chickpea salad"]);
  assert.deepEqual(pick({ q: "PASTA cream" }), ["Creamy tomato pasta"]);
  assert.deepEqual(pick({ q: "pasta tahini" }), []);
  assert.deepEqual(pick({ q: "  " }), ["Creamy tomato pasta", "Chickpea salad"]);
});

test("meal and cuisine match any choice; categories count as meals", () => {
  assert.deepEqual(pick({ meals: ["Lunch"] }), ["Creamy tomato pasta"]);
  assert.deepEqual(pick({ meals: ["Snack"] }), ["Chickpea salad"]);
  assert.deepEqual(pick({ meals: ["Breakfast", "Snack"] }), ["Chickpea salad"]);
  assert.deepEqual(pick({ cuisines: ["italian", "Mediterranean"] }), ["Creamy tomato pasta", "Chickpea salad"]);
});

test("diets must all be met and allergens are excluded", () => {
  assert.deepEqual(pick({ diets: ["Vegetarian"] }), ["Creamy tomato pasta", "Chickpea salad"]);
  assert.deepEqual(pick({ diets: ["Vegetarian", "Vegan"] }), ["Chickpea salad"]);
  assert.deepEqual(pick({ allergens: ["Dairy"] }), ["Chickpea salad"]);
  assert.deepEqual(pick({ allergens: ["Dairy", "Sesame"] }), []);
});

test("filters combine with AND", () => {
  assert.deepEqual(pick({ q: "salad", diets: ["Vegan"], allergens: ["Gluten"] }), ["Chickpea salad"]);
  assert.deepEqual(pick({ q: "salad", cuisines: ["Italian"] }), []);
});

test("reads repeated or comma-separated query parameters", () => {
  const filters = filtersFromParams(new URLSearchParams("q=pasta&meal=Lunch,Dinner&diet=Vegan&diet=Vegetarian&allergen="));
  assert.deepEqual(filters, {
    q: "pasta",
    meals: ["Lunch", "Dinner"],
    cuisines: [],
    diets: ["Vegan", "Vegetarian"],
    allergens: [],
  });
});
