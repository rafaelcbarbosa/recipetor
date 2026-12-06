import assert from "node:assert/strict";
import test from "node:test";
import { localizeRecipe, readerLanguage, translationNote } from "./language.ts";

const recipe = {
  title: "Pão de queijo",
  description: "Petiscos de queijo.",
  ingredients: [
    { amount: 500, unit: "g", name: "polvilho azedo" },
    { amount: 2, unit: "piece", name: "ovos" },
  ],
  steps: ["Misture tudo.", "Asse por 25 minutos."],
  originalLang: "pt-BR",
  translations: {
    en: {
      title: "Cheese bread",
      description: "Cheese bites.",
      ingredients: ["sour tapioca starch", "eggs"],
      steps: ["Mix everything.", "Bake for 25 minutes."],
    },
  },
};

test("the reader's language follows the phone: any Portuguese is pt-BR, anything else English", () => {
  assert.equal(readerLanguage(["pt-PT", "en"]), "pt-BR");
  assert.equal(readerLanguage(["fr-FR", "pt"]), "pt-BR");
  assert.equal(readerLanguage(["en-US", "en", "pt"]), "en");
  assert.equal(readerLanguage(["en-GB"]), "en");
  assert.equal(readerLanguage(["es-MX"]), "en");
  assert.equal(readerLanguage([]), "en");
});

test("a recipe shows in the reader's language, keeping amounts and units", () => {
  const { recipe: shown, from } = localizeRecipe(recipe, "en");
  assert.equal(from, "pt-BR");
  assert.equal(shown.title, "Cheese bread");
  assert.deepEqual(shown.ingredients, [
    { amount: 500, unit: "g", name: "sour tapioca starch" },
    { amount: 2, unit: "piece", name: "eggs" },
  ]);
  assert.deepEqual(shown.steps, ["Mix everything.", "Bake for 25 minutes."]);
});

test("a recipe already in the reader's language, or without a translation, shows as written", () => {
  assert.equal(localizeRecipe(recipe, "pt-BR").from, null);
  assert.equal(localizeRecipe({ ...recipe, translations: {} }, "en").recipe.title, "Pão de queijo");
  assert.equal(localizeRecipe({ ...recipe, originalLang: null }, "en").from, null);
});

test("a list entry with only a translated title changes just the title", () => {
  const listed = { title: "Pão de queijo", originalLang: "pt-BR", translations: { en: { title: "Cheese bread" } } };
  assert.equal(localizeRecipe(listed, "en").recipe.title, "Cheese bread");
});

test("the note names the original language in the reader's language", () => {
  assert.deepEqual(translationNote("pt-BR", "en", false), { text: "Translated from Portuguese", action: "Show original" });
  assert.deepEqual(translationNote("en", "pt-BR", false), { text: "Traduzida do inglês", action: "Ver original" });
  assert.equal(translationNote("pt-BR", "en", true).action, "Show translation");
  assert.equal(translationNote("es", "pt-BR", true).text, "Traduzida do espanhol");
});
