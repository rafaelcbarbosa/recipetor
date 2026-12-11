import assert from "node:assert/strict";
import test from "node:test";
import {
  changedLists,
  checkImportLink,
  emptyIngredient,
  moveItem,
  parseSourceLink,
  sharedLinkFrom,
  validateRecipeForm,
  type RecipeFormValues,
} from "./recipeForm.ts";

const step = (text: string, job = "") => ({ key: text || "blank", text, job });
const ingredient = (amount: string, unit: string, name: string, from: number | null = null) => ({
  key: name || "blank",
  amount,
  unit,
  name,
  kcal: "",
  from,
});

const base = (): RecipeFormValues => ({
  title: "Soup",
  category: "Dinner",
  cuisine: "",
  servings: null,
  prep: "",
  description: "",
  steps: [step("Boil"), step(" "), step("Serve")],
  ingredients: [ingredient("2", "cup", "water"), emptyIngredient()],
  allergens: [],
  links: [],
});

test("a valid manual recipe becomes a payload", () => {
  const { errors, payload } = validateRecipeForm({ ...base(), prep: "20", servings: 4 }, "manual");
  assert.deepEqual(errors, {});
  assert.equal(payload?.prepTimeMinutes, 20);
  assert.equal(payload?.basePortions, 4);
  assert.deepEqual(payload?.steps, ["Boil", "Serve"]);
  assert.deepEqual(payload?.stepJobs, ["", ""]);
  assert.equal(payload?.ingredients.length, 1);
  assert.equal(payload?.ingredients[0].amount, 2);
});

test("each problem is reported under its own group, all at once", () => {
  const { errors, payload } = validateRecipeForm(
    { ...base(), title: " ", steps: [step(" ")], ingredients: [emptyIngredient()] },
    "manual",
  );
  assert.equal(payload, null);
  assert.deepEqual(Object.keys(errors).sort(), ["details", "ingredients", "steps"]);
});

test("numbers are checked", () => {
  assert.match(validateRecipeForm({ ...base(), prep: "0" }, "manual").errors.details ?? "", /Prep time/);
  assert.match(validateRecipeForm({ ...base(), prep: "12.5" }, "manual").errors.details ?? "", /whole number/);
  assert.match(validateRecipeForm({ ...base(), servings: 2000 }, "manual").errors.details ?? "", /Servings/);
  const badAmount = { ...base(), ingredients: [ingredient("two", "", "eggs")] };
  assert.match(validateRecipeForm(badAmount, "manual").errors.ingredients ?? "", /Amounts/);
  const commaAmount = { ...base(), ingredients: [ingredient("0,5", "kg", "flour")] };
  assert.equal(validateRecipeForm(commaAmount, "manual").payload?.ingredients[0].amount, 0.5);
});

test("edit keeps each kid job with its step and each ingredient's saved row", () => {
  const { errors, payload } = validateRecipeForm(
    {
      ...base(),
      steps: [step("Boil", "Stir"), step(""), step("Serve")],
      ingredients: [ingredient("1", "l", "stock", 1), ingredient("2", "cup", "water", 0)],
      allergens: ["Dairy", " "],
      links: ["https://www.instagram.com/p/A/"],
    },
    "edit",
  );
  assert.deepEqual(errors, {});
  assert.deepEqual(payload?.steps, ["Boil", "Serve"]);
  assert.deepEqual(payload?.stepJobs, ["Stir", ""]);
  assert.deepEqual(payload?.ingredients.map((item) => [item.name, item.from]), [["stock", 1], ["water", 0]]);
  assert.deepEqual(payload?.allergenTags, ["Dairy"]);
  assert.deepEqual(payload?.sourceUrls, ["https://www.instagram.com/p/A/"]);
});

test("a row with an amount but no name is an error; empty rows are skipped", () => {
  const unnamed = { ...base(), ingredients: [ingredient("2", "cup", "water"), ingredient("3", "g", "")] };
  assert.match(validateRecipeForm(unnamed, "edit").errors.ingredients ?? "", /name/);
  assert.equal(validateRecipeForm(base(), "edit").payload?.ingredients.length, 1);
});

test("only changed lists are reported, so an unchanged save keeps the translations", () => {
  const initial = base();
  assert.deepEqual(changedLists(initial, { ...initial, title: "Soup!" }), { ingredients: false, steps: false });
  // A blank row added and left empty is not a change.
  assert.deepEqual(changedLists(initial, { ...initial, ingredients: [...initial.ingredients, emptyIngredient()] }), {
    ingredients: false,
    steps: false,
  });
  const reordered = { ...initial, steps: moveItem(initial.steps, 2, 0) };
  assert.deepEqual(changedLists(initial, reordered), { ingredients: false, steps: true });
  const removed = { ...initial, ingredients: initial.ingredients.slice(1) };
  assert.deepEqual(changedLists(initial, removed), { ingredients: true, steps: false });
});

test("moveItem moves one row and keeps the rest in order", () => {
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b"], 1, 1), ["a", "b"]);
});

test("import links are Instagram, Facebook or TikTok posts and videos", () => {
  assert.deepEqual(checkImportLink("https://www.instagram.com/reel/ABC_1/?igsh=x"), {
    url: "https://www.instagram.com/reel/ABC_1/",
  });
  assert.deepEqual(checkImportLink("instagram.com/p/XYZ"), { url: "https://www.instagram.com/p/XYZ/" });
  // As phones copy them: text around the link, the account name in the path, m. and instagr.am hosts.
  assert.deepEqual(checkImportLink("Watch this reel by @cook https://www.instagram.com/reel/R1/?igsh=abc"), {
    url: "https://www.instagram.com/reel/R1/",
  });
  assert.deepEqual(checkImportLink("Check this out! https://vm.tiktok.com/ZMabc123/ #recipe"), { url: "https://vm.tiktok.com/ZMabc123/" });
  assert.deepEqual(checkImportLink("fb.watch/xYz_1/"), { url: "https://fb.watch/xYz_1/" });
  assert.deepEqual(checkImportLink("https://www.facebook.com/share/r/1AbC2dE/?mibextid=x"), { url: "https://www.facebook.com/share/r/1AbC2dE/" });
  assert.deepEqual(checkImportLink("https://www.instagram.com/some.cook/reel/R2/"), {
    url: "https://www.instagram.com/reel/R2/",
  });
  assert.deepEqual(checkImportLink("https://m.instagram.com/reels/R3"), { url: "https://www.instagram.com/reel/R3/" });
  assert.deepEqual(checkImportLink("https://instagr.am/p/R4/"), { url: "https://www.instagram.com/p/R4/" });
  assert.ok("error" in checkImportLink(""));
  assert.ok("error" in checkImportLink("https://www.instagram.com/someone/"));
  assert.ok("error" in checkImportLink("https://example.com/p/XYZ"));
  assert.ok("error" in parseSourceLink("https://example.com/p/XYZ"));
  assert.deepEqual(parseSourceLink("www.instagram.com/p/Q"), { url: "https://www.instagram.com/p/Q/" });
  assert.deepEqual(parseSourceLink("https://www.tiktok.com/@cook/video/123"), { url: "https://www.tiktok.com/@cook/video/123" });
});

test("shared text yields the supported link inside it", () => {
  assert.equal(
    sharedLinkFrom(new URLSearchParams({ text: "Ana shared a video https://vm.tiktok.com/ZM1/ via https://example.com" })),
    "https://vm.tiktok.com/ZM1/",
  );
  const params = new URLSearchParams({ text: "Look at this https://www.instagram.com/reel/R1/?igsh=abc so good" });
  assert.equal(sharedLinkFrom(params), "https://www.instagram.com/reel/R1/?igsh=abc");
  assert.equal(sharedLinkFrom(new URLSearchParams({ url: "https://example.com/x" })), "https://example.com/x");
  assert.equal(sharedLinkFrom(new URLSearchParams()), "");
});
