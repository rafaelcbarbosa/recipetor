import assert from "node:assert/strict";
import test from "node:test";
import en from "../i18n/en.json" with { type: "json" };
import ptBR from "../i18n/pt-BR.json" with { type: "json" };
import { checkMessage, formatMessage, formatParts, messageArguments } from "./messageFormat.ts";
import { formatNumber, serverText, t } from "./i18n.ts";
import { allergenFreeLabel, cuisineLabel, mealLabel, unitLabel } from "./tags.ts";
import { stageText } from "./queue.ts";

const english: Record<string, string> = en;
const portuguese: Record<string, string> = ptBR;

test("both languages have the same keys (DESIGN.md 2.9)", () => {
  assert.deepEqual(Object.keys(portuguese).sort(), Object.keys(english).sort());
});

test("every message is valid ICU and uses the same values in both languages", () => {
  for (const [key, message] of Object.entries(english)) {
    assert.doesNotThrow(() => checkMessage(message), `en ${key}`);
    assert.doesNotThrow(() => checkMessage(portuguese[key]), `pt-BR ${key}`);
    // Units read "dente" / "dentes" in Portuguese, so they may use the count English ignores.
    const extra = key.startsWith("unit.") ? ["count"] : [];
    assert.deepEqual(
      messageArguments(portuguese[key]).filter((name) => !extra.includes(name)),
      messageArguments(message).filter((name) => !extra.includes(name)),
      `values of ${key}`,
    );
    assert.ok(portuguese[key].trim(), `pt-BR ${key} is empty`);
  }
});

test("plurals, numbers and ordinals follow the language", () => {
  const recipes = "{count, plural, one {# recipe} other {# recipes}}";
  assert.equal(formatMessage(recipes, { count: 1 }, "en"), "1 recipe");
  assert.equal(formatMessage(recipes, { count: 1420 }, "en"), "1,420 recipes");
  assert.equal(t("library.countRecipes", { count: 1420 }, "pt-BR"), "1.420 receitas");
  assert.equal(t("library.countRecipes", { count: 0 }, "pt-BR"), "0 receitas");
  assert.equal(t("classes.cookAlongs", { count: 3 }, "pt-BR"), "3 Cozinhando Junto");
  assert.equal(t("queue.card.yoursPlace", { place: 22 }, "en"), "Yours is 22nd in line");
  assert.equal(t("queue.card.yoursPlace", { place: 4 }, "pt-BR"), "A sua é a 4ª da fila");
  assert.equal(formatMessage("{n, number}", { n: 4.6 }, "pt-BR"), "4,6");
  assert.equal(formatMessage("'{'literal'}' {a}", { a: 1 }, "en"), "{literal} 1");
});

test("select and values that aren't text", () => {
  const message = "Found{by, select, none {} other { by {by}}}.";
  assert.equal(formatMessage(message, { by: "none" }, "en"), "Found.");
  assert.equal(formatMessage(message, { by: "Ana" }, "en"), "Found by Ana.");
  const bold = { bold: true };
  assert.deepEqual(formatParts("{x} to save", { x: bold }, "en"), [bold, " to save"]);
});

test("numbers use a decimal comma and a thousands dot in Portuguese", () => {
  assert.equal(formatNumber(1420, {}, "pt-BR"), "1.420");
  assert.equal(formatNumber(4.6, { minimumFractionDigits: 1 }, "pt-BR"), "4,6");
  assert.equal(formatNumber(1420, {}, "en"), "1,420");
});

test("the app's own vocabularies are translated; people's words are not", () => {
  assert.equal(mealLabel("Lunch", "pt-BR"), "Almoço");
  assert.equal(cuisineLabel("Italian", "pt-BR"), "Italiana");
  assert.equal(cuisineLabel("Grandma's", "pt-BR"), "Grandma's");
  assert.equal(allergenFreeLabel("Eggs", "pt-BR"), "Sem ovos");
  assert.equal(allergenFreeLabel("Eggs", "en"), "No eggs");
  assert.equal(unitLabel("tsp", 2, "pt-BR"), "col. chá");
  assert.equal(unitLabel("cloves", 2, "pt-BR"), "dentes");
  assert.equal(unitLabel("clove", 1, "pt-BR"), "dente");
  assert.equal(unitLabel("handful", 2, "pt-BR"), "handful");
});

test("the server's English messages show in the reader's language", () => {
  assert.equal(serverText("Recipe not found.", "pt-BR"), "Receita não encontrada.");
  assert.equal(serverText("Recipe not found.", "en"), "Recipe not found.");
  assert.equal(
    serverText("Extraction failed: This post is private or unavailable.", "pt-BR"),
    "A extração falhou: Este post é privado ou não está disponível.",
  );
  assert.equal(serverText("Something new from the server.", "pt-BR"), "Something new from the server.");
  assert.equal(serverText(undefined), undefined);
});

test("extractor steps are translated, with their details dropped", () => {
  assert.equal(stageText("Transcribing audio (faster-whisper: medium)"), t("queue.step.transcribing"));
  assert.equal(stageText("Something brand new"), "Something brand new");
});
