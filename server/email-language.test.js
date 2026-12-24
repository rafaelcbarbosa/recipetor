import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createRecipeStore } from "./recipe-store.js";
import { html, requestLanguage, text, userLanguage } from "./messages.js";

function setup() {
  const directory = mkdtempSync(join(tmpdir(), "recipetor-email-language-"));
  const emails = [];
  const store = createRecipeStore(join(directory, "recipes.sqlite"), {
    generateCode: () => "123456",
    emailSender: async (to, subject, body) => {
      emails.push({ to, subject, body });
      return true;
    },
  });
  return {
    store,
    emails,
    cleanup() {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("server text comes from the app's catalogs, escaped for email (DESIGN.md 2.9)", () => {
  assert.equal(text("pt-BR", "email.memberJoined.subject", { className: "Sala 2B" }), "Uma família entrou em Sala 2B");
  assert.equal(
    html("en", "email.joinRequest.body", { parent: "<Ana>", className: "Room 2B" }),
    "<strong>&lt;Ana&gt;</strong> asked to join <strong>Room 2B</strong>.",
  );
  assert.equal(text("en", "email.joinRequest.body", { parent: "Ana", className: "Room 2B" }), "Ana asked to join Room 2B.");
});

test("the language is the setting, else the app's, else the request's", () => {
  assert.equal(userLanguage({ language: "pt-BR", app_language: "en" }), "pt-BR");
  assert.equal(userLanguage({ language: null, app_language: "pt-BR" }), "pt-BR");
  assert.equal(userLanguage({ language: null, app_language: null }), "en");
  assert.equal(requestLanguage({ headers: { "x-recipetor-language": "pt-BR", "accept-language": "en-US" } }), "pt-BR");
  assert.equal(requestLanguage({ headers: { "accept-language": "pt-PT,en;q=0.5" } }), "pt-BR");
});

test("sign-up and reset codes are sent in the language the person was using", async () => {
  const { store, emails, cleanup } = setup();
  try {
    store.createUser("ana@example.test", "secret12", "Ana", "pt-BR");
    await settle();
    assert.equal(emails[0].subject, "Confirme seu e-mail do Recipetor");
    assert.match(emails[0].body, /Este código vale por 15 minutos\./);
    assert.match(emails[0].body, /123456/);

    store.createUser("bo@example.test", "secret12", "Bo", "en");
    store.createPasswordResetCode("bo@example.test", "pt-BR");
    await settle();
    // Asked from a Portuguese screen, with no language chosen on the account.
    assert.equal(emails.at(-1).subject, "Troque sua senha do Recipetor");

    const bo = store.getUserByEmail("bo@example.test");
    store.updateUserLanguage(bo.id, "en");
    store.resendPasswordResetCode("bo@example.test", "pt-BR");
    await settle();
    // You › Language wins.
    assert.equal(emails.at(-1).subject, "Your new Recipetor password reset code");
  } finally {
    cleanup();
  }
});

test("class emails go to each person in their own language", async () => {
  const { store, emails, cleanup } = setup();
  try {
    const admin = store.createUser("admin@example.test", "secret12", "Admin", "en");
    const parent = store.createUser("parent@example.test", "secret12", "Bia", "en");
    // The parent's app shows Portuguese; the admin chose English.
    store.noteAppLanguage(parent.id, "pt-BR");
    store.updateUserLanguage(admin.id, "en");
    const created = store.classes.createClass(admin.id, { name: "Sala 2B", joinMode: "approve" });
    const joinCode = created.class.joinCode;
    emails.length = 0;

    const joined = store.classes.joinClass(parent.id, joinCode, ["Mia"]);
    await settle();
    assert.equal(emails.find((email) => email.to === "admin@example.test")?.subject, "New request to join Sala 2B");

    store.classes.decideJoinRequest(created.class.id, joined.member.id, admin.id, "approve");
    await settle();
    const approved = emails.find((email) => email.to === "parent@example.test");
    assert.equal(approved?.subject, "Seu pedido para entrar em Sala 2B foi aprovado");
    assert.match(approved.body, /lang="pt-BR"/);
    assert.match(approved.body, /Ir para a turma/);
  } finally {
    cleanup();
  }
});
