import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "./index.js";
import { createRecipeStore } from "./recipe-store.js";
import { rejectedLinkIn } from "./rejected-links.js";
import { resolveShareLink } from "./share-links.js";

process.env.RECIPETOR_ADMIN_EMAIL = "admin@example.com";
const SHARE = "https://www.instagram.com/share/BAZMRvdFIR/";
const REEL = "https://www.instagram.com/reel/Dgk4cFtOgSA/";
const redirect = (location) => async () => new Response(null, { status: 302, headers: location ? { location } : {} });

test("a share link is followed to its post, and kept when Instagram doesn't give one", async () => {
  assert.equal(await resolveShareLink(SHARE, { fetchImpl: redirect(`${REEL}?cnvx=abc`) }), REEL);
  assert.equal(await resolveShareLink(SHARE, { fetchImpl: redirect("/accounts/login/?next=x") }), SHARE);
  assert.equal(await resolveShareLink(SHARE, { fetchImpl: redirect("http://127.0.0.1/") }), SHARE);
  assert.equal(await resolveShareLink(SHARE, { fetchImpl: redirect(SHARE) }), SHARE);
  assert.equal(await resolveShareLink(SHARE, { fetchImpl: async () => { throw new Error("offline"); } }), SHARE);
  // Anything else is never requested.
  assert.equal(await resolveShareLink(REEL, { fetchImpl: () => assert.fail("requested") }), REEL);
});

test("only the link is taken from what was pasted", () => {
  assert.equal(rejectedLinkIn("so good https://youtu.be/abc?x=1 try it"), "https://youtu.be/abc?x=1");
  assert.equal(rejectedLinkIn("youtube.com/watch?v=abc"), "youtube.com/watch?v=abc");
  assert.equal(rejectedLinkIn("just some words"), null);
});

test("share links queue as their post, and rejected links email the admin once", async () => {
  const directory = mkdtempSync(join(tmpdir(), "recipetor-links-"));
  const emails = [];
  const store = createRecipeStore(join(directory, "recipes.sqlite"), {
    generateCode: () => "123456",
    emailSender: async (to, subject, body) => {
      emails.push({ to, subject, body });
      return true;
    },
  });
  const server = createServer({ store, extractorAvailable: () => false, followShareLink: async (link) => (link === SHARE ? REEL : link) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, token) =>
    fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { Origin: baseUrl, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  try {
    await post("/api/auth/register", { email: "cook@example.com", password: "secret12" });
    await post("/api/auth/verify-email", { email: "cook@example.com", code: "123456" });
    const { token } = await (await post("/api/auth/login", { email: "cook@example.com", password: "secret12" })).json();
    emails.length = 0;

    assert.equal((await post("/api/recipes/import", { url: "https://www.instagram.com/share/BAZMRvdFIR" }, token)).status, 202);
    assert.equal(store.listExtractionJobs()[0].url, REEL);
    // The same post by its own link joins that job.
    assert.equal((await post("/api/recipes/import", { url: REEL }, token)).status, 200);
    assert.equal(emails.length, 0);

    const bad = "https://www.youtube.com/watch?v=<abc>";
    assert.equal((await post("/api/events/link-rejected", { link: bad }, token)).status, 200);
    assert.equal((await post("/api/events/link-rejected", { link: bad }, token)).status, 200);
    assert.equal(emails.length, 1);
    assert.equal(emails[0].to, "admin@example.com");
    assert.match(emails[0].body, /cook@example\.com/);
    assert.match(emails[0].body, /v=&lt;abc&gt;/);

    // A link the server itself turns down is reported too; signed-out reports are not accepted.
    assert.equal((await post("/api/recipes/import", { url: "https://example.com/x" }, token)).status, 400);
    assert.equal(emails.length, 2);
    assert.equal((await post("/api/events/link-rejected", { link: "https://example.com/y" })).status, 401);
    assert.equal(emails.length, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
