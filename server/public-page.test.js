import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createPublicPageHandler, pageLanguage } from "./public-page.js";

test("the page language is the first of English or Portuguese the browser asks for (DESIGN.md 2.9)", () => {
  const language = (value) => pageLanguage({ headers: { "accept-language": value } });
  assert.equal(language("pt-BR,pt;q=0.9,en;q=0.8"), "pt-BR");
  assert.equal(language("en-US,en;q=0.9,pt;q=0.8"), "en");
  assert.equal(language("es-ES,pt-PT;q=0.8"), "pt-BR");
  assert.equal(language("fr-FR"), "en");
  assert.equal(pageLanguage({ headers: {} }), "en");
});

test("the fallback for a missing recipe is in the reader's language", () => {
  const distDir = mkdtempSync(join(tmpdir(), "recipetor-public-page-"));
  try {
    // No built app shell in distDir, so the server renders the fallback itself.
    const handle = createPublicPageHandler({ store: { public: { getPublicRecipe: () => null } }, distDir });
    const render = (acceptLanguage) => {
      let body = "";
      let status = 0;
      const response = {
        writeHead: (code) => (status = code),
        end: (html) => (body = html),
      };
      handle({ method: "GET", headers: { host: "example.test", "accept-language": acceptLanguage } }, response, "/r/missing");
      return { status, body };
    };

    const portuguese = render("pt-BR,pt;q=0.9");
    assert.equal(portuguese.status, 404);
    assert.match(portuguese.body, /<html lang="pt-BR">/);
    assert.match(portuguese.body, /Esta receita não está disponível/);
    assert.match(portuguese.body, /Abrir o Recipetor/);

    const english = render("en-US");
    assert.match(english.body, /<html lang="en">/);
    assert.match(english.body, /This recipe isn.t available/);
  } finally {
    rmSync(distDir, { recursive: true, force: true });
  }
});
