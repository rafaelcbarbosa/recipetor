import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createServer } from "./index.js";
import { validateRecipeResult } from "./recipe-schema.js";
import { createRecipeStore, mergedCuisines } from "./recipe-store.js";

const ADMIN_EMAIL = "admin@example.com";
process.env.RECIPETOR_ADMIN_EMAIL = ADMIN_EMAIL;

const recipe = {
  title: "Lemon Butter Pasta",
  description: "A bright lemon pasta.",
  category: "Dinner",
  prepTimeMinutes: 25,
  basePortions: 4,
  emoji: "🍽️",
  color: "lemon",
  ingredients: [
    { amount: 12, unit: "oz", name: "spaghetti", nutrition: { calories: 220, protein: 8, carbs: 43, fat: 1 } },
    { amount: 2, unit: "units", name: "lemons", nutrition: { calories: 34, protein: 1, carbs: 11, fat: 0 } },
  ],
  steps: ["Boil the pasta.", "Toss with lemon and butter."],
  totals: { calories: 219, protein: 7, carbs: 14, fat: 15 },
};

function createTestStore() {
  const directory = mkdtempSync(join(tmpdir(), "recipetor-api-"));
  const databasePath = join(directory, "recipes.sqlite");
  const store = createRecipeStore(databasePath, {
    generateCode: () => "123456",
    emailSender: async () => true,
  });
  return {
    store,
    databasePath,
    cleanup() {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

async function startServer(store, options = {}) {
  const server = createServer({ store, extractorAvailable: () => true, ...options });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function stopServer(server) {
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

function request(baseUrl, path, { method = "GET", body, token } = {}) {
  const headers = { Origin: baseUrl };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createVerifiedUser(baseUrl, email) {
  const register = await request(baseUrl, "/api/auth/register", {
    method: "POST",
    body: { email, password: "secret12" },
  });
  assert.equal(register.status, 200);

  const verify = await request(baseUrl, "/api/auth/verify-email", {
    method: "POST",
    body: { email, code: "123456" },
  });
  assert.equal(verify.status, 200);

  const login = await request(baseUrl, "/api/auth/login", {
    method: "POST",
    body: { email, password: "secret12" },
  });
  assert.equal(login.status, 200);
  return login.json();
}

async function waitForJobs(store, expectedCount) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const jobs = store.listExtractionJobs();
    if (
      jobs.length >= expectedCount &&
      jobs.every((job) => job.status === "completed" || job.status === "failed")
    ) {
      return jobs;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for extraction jobs.");
}

test("reports extractor health and backend", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store, { extractorBackend: "script" });

  try {
    const response = await request(baseUrl, "/api/health");
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.extractorAvailable, true);
    assert.equal(body.extractor.backend, "script");
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("registers, requires email verification, then logs in", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const register = await request(baseUrl, "/api/auth/register", {
      method: "POST",
      body: { email: "cook@example.com", password: "secret12" },
    });
    assert.equal(register.status, 200);
    const registered = await register.json();
    assert.equal(registered.requiresVerification, true);

    const blockedLogin = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "cook@example.com", password: "secret12" },
    });
    assert.equal(blockedLogin.status, 401);
    assert.equal((await blockedLogin.json()).requiresVerification, true);

    const verify = await request(baseUrl, "/api/auth/verify-email", {
      method: "POST",
      body: { email: "cook@example.com", code: "123456" },
    });
    assert.equal(verify.status, 200);

    const login = await request(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "cook@example.com", password: "secret12" },
    });
    assert.equal(login.status, 200);
    const { token, user } = await login.json();
    assert.ok(token);

    const me = await request(baseUrl, "/api/auth/me", { token });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).user.id, user.id);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("a person can favorite their own private recipe again after unfavoriting it", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const { token, user } = await createVerifiedUser(baseUrl, "private-favorite@example.com");
    const saved = store.saveImported("https://www.instagram.com/p/PRIVATEFAV/", recipe, user.id);
    // Private to its owner: not visible to anyone else.
    assert.equal(store.getRecipe(saved.recipe.id), null);

    const remove = await request(baseUrl, `/api/favorites/${saved.recipe.id}`, { method: "DELETE", token });
    assert.equal(remove.status, 200);
    const add = await request(baseUrl, "/api/favorites", { method: "POST", token, body: { recipeId: saved.recipe.id } });
    assert.equal(add.status, 200);
    assert.deepEqual((await (await request(baseUrl, "/api/favorites", { token })).json()).favorites, [saved.recipe.id]);

    const other = await createVerifiedUser(baseUrl, "someone-else@example.com");
    const stranger = await request(baseUrl, "/api/favorites", {
      method: "POST",
      token: other.token,
      body: { recipeId: saved.recipe.id },
    });
    assert.equal(stranger.status, 404);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("the admin can reprocess saved recipes: ingredients and steps are replaced, the rest is kept", async () => {
  const { store, cleanup } = createTestStore();
  const fresh = {
    ...recipe,
    title: "A different AI title",
    ingredients: [
      { amount: 400, unit: "g", name: "spaghetti", nutrition: { calories: 1400, protein: 50, carbs: 280, fat: 6 } },
      { amount: 2, unit: "units", name: "lemons", nutrition: { calories: 34, protein: 1, carbs: 11, fat: 0 } },
      { amount: 30, unit: "g", name: "butter", nutrition: { calories: 215, protein: 0, carbs: 0, fat: 24 } },
    ],
    steps: ["Boil.", "Melt the butter.", "Toss."],
    translations: {
      "pt-BR": { title: "Outro título", description: "Outra descrição", ingredients: ["espaguete", "limões", "manteiga"], steps: ["Ferva.", "Derreta a manteiga.", "Misture."] },
    },
  };
  const { server, baseUrl } = await startServer(store, { extractRecipe: async () => fresh });

  try {
    const owner = await createVerifiedUser(baseUrl, "reprocess-owner@example.com");
    const saved = store.saveImported("https://www.instagram.com/p/REPROCESS/", {
      ...recipe,
      ingredients: recipe.ingredients.map((item) => ({ ...item, amount: null, unit: "" })),
      translations: {
        "pt-BR": { title: "Macarrão de limão", description: "Um macarrão leve.", ingredients: ["espaguete", "limões"], steps: ["Ferva.", "Misture."] },
      },
    }, owner.user.id);
    store.saveImported(null, { ...recipe, title: "Typed recipe" }, owner.user.id);
    await request(baseUrl, "/api/favorites", { method: "POST", token: owner.token, body: { recipeId: saved.recipe.id } });

    const denied = await request(baseUrl, "/api/telemetry/reprocess", { method: "POST", token: owner.token, body: { all: true } });
    assert.equal(denied.status, 403);

    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const started = await request(baseUrl, "/api/telemetry/reprocess", { method: "POST", token: admin.token, body: { all: true } });
    assert.equal(started.status, 202);
    const { queued } = await started.json();
    assert.deepEqual(queued.map((item) => item.recipeId), [saved.recipe.id]);

    // Not in anyone's import queue: it is admin maintenance.
    const queue = await (await request(baseUrl, "/api/recipes/import/queue", { token: admin.token })).json();
    assert.equal(queue.jobs.length, 0);

    await waitForJobs(store, 1);
    const after = store.getRecipe(saved.recipe.id, owner.user.id);
    assert.equal(after.title, "Lemon Butter Pasta");
    assert.equal(after.description, "A bright lemon pasta.");
    assert.equal(after.visibility, "private");
    assert.equal(after.isFavorite, true);
    assert.deepEqual(after.ingredients.map((item) => [item.amount, item.unit, item.name]), [
      [400, "g", "spaghetti"],
      [2, "units", "lemons"],
      [30, "g", "butter"],
    ]);
    assert.deepEqual(after.steps, fresh.steps);
    assert.equal(after.translations["pt-BR"].title, "Macarrão de limão");
    assert.deepEqual(after.translations["pt-BR"].ingredients, ["espaguete", "limões", "manteiga"]);
    assert.equal(store.listExtractionJobs()[0].recipeId, saved.recipe.id);

    // The telemetry list: every recipe, when it was processed, and its latest reprocess.
    assert.equal((await request(baseUrl, "/api/telemetry/recipes", { token: owner.token })).status, 403);
    const list = (await (await request(baseUrl, "/api/telemetry/recipes", { token: admin.token })).json()).recipes;
    assert.equal(list.length, 2);
    const listed = list.find((item) => item.id === saved.recipe.id);
    assert.equal(listed.hasSource, true);
    assert.deepEqual(listed.sourceUrls, ["https://www.instagram.com/p/REPROCESS/"]);
    assert.equal(listed.reprocess.status, "completed");
    assert.ok(listed.processedAt > listed.createdAt);
    const typed = list.find((item) => item.id !== saved.recipe.id);
    assert.equal(typed.hasSource, false);
    assert.deepEqual(typed.sourceUrls, []);
    assert.equal(typed.reprocess, null);
    assert.ok(typed.processedAt);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("telemetry counts a cuisine once whatever language it was written in", () => {
  assert.deepEqual(
    mergedCuisines([
      { label: "American", count: 8 },
      { label: "Brazilian", count: 4 },
      { label: "Brasileira", count: 3 },
      { label: "Italian", count: 3 },
      { label: "Asian-inspired", count: 1 },
    ]),
    [
      { label: "American", count: 8 },
      { label: "Brazilian", count: 7 },
      { label: "Italian", count: 3 },
      { label: "Asian-inspired", count: 1 },
    ],
  );
});

test("asking to reprocess twice queues each recipe once", () => {
  const { store, cleanup } = createTestStore();
  try {
    const saved = store.saveImported("https://www.instagram.com/p/TWICE/", recipe);
    assert.ok(store.createReprocessJob(saved.recipe.id, null).job);
    assert.deepEqual(store.createReprocessJob(saved.recipe.id, null), { error: "ALREADY_QUEUED" });
  } finally {
    cleanup();
  }
});

test("files that keep their name are revalidated, so installed apps see new versions", { skip: !existsSync("dist/sw.js") && "needs a build" }, async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    for (const path of ["/sw.js?v=2", "/commit-info.json", "/manifest.webmanifest"]) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("cache-control"), "no-cache", path);
    }
    const icon = await fetch(`${baseUrl}/recipetor.svg`);
    assert.equal(icon.headers.get("cache-control"), "public, max-age=86400");
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("a person can rate their own private recipe and add it to history", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const { token, user } = await createVerifiedUser(baseUrl, "private-rating@example.com");
    const saved = store.saveImported("https://www.instagram.com/p/PRIVATERATE/", recipe, user.id);
    assert.equal(store.getRecipe(saved.recipe.id), null);

    const rate = await request(baseUrl, `/api/recipes/${saved.recipe.id}/rating`, { method: "PUT", token, body: { rating: 4 } });
    assert.equal(rate.status, 200);
    assert.deepEqual(await rate.json(), { ratingAvg: 4, ratingCount: 1, myRating: 4 });
    const unrate = await request(baseUrl, `/api/recipes/${saved.recipe.id}/rating`, { method: "DELETE", token });
    assert.equal(unrate.status, 200);

    const history = await request(baseUrl, "/api/history", { method: "POST", token, body: { recipeId: saved.recipe.id } });
    assert.equal(history.status, 200);

    const other = await createVerifiedUser(baseUrl, "rating-stranger@example.com");
    const stranger = await request(baseUrl, `/api/recipes/${saved.recipe.id}/rating`, {
      method: "PUT",
      token: other.token,
      body: { rating: 1 },
    });
    assert.equal(stranger.status, 404);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("favorites and history require auth and work for a signed-in user", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  const saved = store.saveImported("https://www.instagram.com/p/FAV/", recipe);

  try {
    const anonymousFavorite = await request(baseUrl, "/api/favorites", {
      method: "POST",
      body: { recipeId: saved.recipe.id },
    });
    assert.equal(anonymousFavorite.status, 401);

    const { token } = await createVerifiedUser(baseUrl, "favorite@example.com");

    const addFavorite = await request(baseUrl, "/api/favorites", {
      method: "POST",
      token,
      body: { recipeId: saved.recipe.id },
    });
    assert.equal(addFavorite.status, 200);
    assert.equal((await addFavorite.json()).added, true);

    const favorites = await request(baseUrl, "/api/favorites", { token });
    assert.deepEqual((await favorites.json()).favorites, [saved.recipe.id]);

    const removeFavorite = await request(baseUrl, `/api/favorites/${saved.recipe.id}`, {
      method: "DELETE",
      token,
    });
    assert.equal(removeFavorite.status, 200);
    assert.deepEqual((await (await request(baseUrl, "/api/favorites", { token })).json()).favorites, []);

    const anonymousHistory = await request(baseUrl, "/api/history", {
      method: "POST",
      body: { recipeId: saved.recipe.id },
    });
    assert.equal(anonymousHistory.status, 401);

    const addHistory = await request(baseUrl, "/api/history", {
      method: "POST",
      token,
      body: { recipeId: saved.recipe.id, action: "added" },
    });
    assert.equal(addHistory.status, 200);

    const history = await (await request(baseUrl, "/api/history", { token })).json();
    assert.equal(history.history.length, 1);
    assert.equal(history.history[0].id, saved.recipe.id);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("only the original loader or the site owner can delete a recipe", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const owner = await createVerifiedUser(baseUrl, "owner@example.com");
    const other = await createVerifiedUser(baseUrl, "other@example.com");
    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);

    function variant(title, ingredient) {
      return {
        ...recipe,
        title,
        ingredients: [
          { amount: 1, unit: "unit", name: ingredient, nutrition: { calories: 10, protein: 1, carbs: 1, fat: 0 } },
        ],
      };
    }

    const legacy = store.saveImported("https://www.instagram.com/p/LEGACY/", variant("Legacy soup", "legacy beans"));
    const ownerRecipe = store.saveImported(
      "https://www.instagram.com/p/OWNER/",
      variant("Owner pasta", "owner noodles"),
      owner.user.id,
    );
    const adminRecipe = store.saveImported(
      "https://www.instagram.com/p/ADMIN/",
      variant("Admin pie", "admin apples"),
      owner.user.id,
    );

    const anonymousDelete = await request(baseUrl, `/api/recipes/${ownerRecipe.recipe.id}`, { method: "DELETE" });
    assert.equal(anonymousDelete.status, 401);

    const otherDelete = await request(baseUrl, `/api/recipes/${ownerRecipe.recipe.id}`, {
      method: "DELETE",
      token: other.token,
    });
    assert.equal(otherDelete.status, 403);

    const legacyForOther = await request(baseUrl, `/api/recipes/${legacy.recipe.id}`, {
      method: "DELETE",
      token: other.token,
    });
    assert.equal(legacyForOther.status, 403);

    const ownerList = await (await request(baseUrl, "/api/recipes", { token: owner.token })).json();
    assert.equal(ownerList.recipes.find((item) => item.id === ownerRecipe.recipe.id).canDelete, true);
    assert.equal(ownerList.recipes.find((item) => item.id === legacy.recipe.id).canDelete, false);

    // New recipes default to Private: another family cannot see them at all.
    const otherList = await (await request(baseUrl, "/api/recipes", { token: other.token })).json();
    assert.equal(otherList.recipes.find((item) => item.id === ownerRecipe.recipe.id), undefined);
    assert.ok(otherList.recipes.find((item) => item.id === legacy.recipe.id));

    const adminList = await (await request(baseUrl, "/api/recipes", { token: admin.token })).json();
    assert.equal(adminList.recipes.find((item) => item.id === ownerRecipe.recipe.id).canDelete, true);
    assert.equal(adminList.recipes.find((item) => item.id === legacy.recipe.id).canDelete, true);

    const anonymousList = await (await request(baseUrl, "/api/recipes")).json();
    assert.equal(anonymousList.recipes.find((item) => item.id === ownerRecipe.recipe.id), undefined);
    assert.ok(anonymousList.recipes.find((item) => item.id === legacy.recipe.id));

    const ownerDelete = await request(baseUrl, `/api/recipes/${ownerRecipe.recipe.id}`, {
      method: "DELETE",
      token: owner.token,
    });
    assert.equal(ownerDelete.status, 200);

    const adminDelete = await request(baseUrl, `/api/recipes/${adminRecipe.recipe.id}`, {
      method: "DELETE",
      token: admin.token,
    });
    assert.equal(adminDelete.status, 200);

    const legacyAdminDelete = await request(baseUrl, `/api/recipes/${legacy.recipe.id}`, {
      method: "DELETE",
      token: admin.token,
    });
    assert.equal(legacyAdminDelete.status, 200);

    assert.equal(store.list().length, 0);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("adding a recipe needs a signed-in account with a verified email", async () => {
  const { store, databasePath, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store, { extractRecipe: async () => recipe });

  try {
    const url = "https://www.instagram.com/p/GATED/";
    const anonymous = await request(baseUrl, "/api/recipes/import", { method: "POST", body: { url } });
    assert.equal(anonymous.status, 401);
    assert.equal(store.getExtractionJobByUrl("https://www.instagram.com/p/GATED/"), null);

    // A session that predates verification (or whose email was unverified later) is turned away.
    const user = await createVerifiedUser(baseUrl, "gated@example.com");
    const db = new DatabaseSync(databasePath);
    db.prepare("UPDATE users SET email_verified = 0 WHERE email = ?").run("gated@example.com");
    db.close();
    for (const [path, body] of [
      ["/api/recipes/import", { url }],
      ["/api/recipes/import/text", { text: "Ingredients: 2 cups flour" }],
      ["/api/recipes/manual", { jobId: "x" }],
      ["/api/recipes/import/retry/x", undefined],
    ]) {
      const unverified = await request(baseUrl, path, { method: "POST", token: user.token, body });
      assert.equal(unverified.status, 403, path);
      const data = await unverified.json();
      assert.equal(data.requiresVerification, true);
      assert.equal(data.email, "gated@example.com");
    }
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("limits new imports per client connection", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store, {
    extractRecipe: async () => recipe,
    now: () => 1_000_000,
  });

  try {
    const user = await createVerifiedUser(baseUrl, "limit@example.com");
    for (let index = 0; index < 10; index += 1) {
      const response = await request(baseUrl, "/api/recipes/import", {
        method: "POST",
        token: user.token,
        body: { url: `https://www.instagram.com/p/LIMIT${index}/` },
      });
      assert.equal(response.status, 202);
    }

    const limited = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.instagram.com/p/LIMIT10/" },
    });
    assert.equal(limited.status, 429);

    const jobs = await waitForJobs(store, 10);
    assert.equal(jobs.length, 10);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("recovers pending extraction jobs when the server starts", async () => {
  const { store, cleanup } = createTestStore();
  const job = store.createExtractionJob("https://www.instagram.com/p/RECOVER/", null);
  const { server } = await startServer(store, { extractRecipe: async () => recipe });

  try {
    await waitForJobs(store, 1);
    const recovered = store.getExtractionJob(job.id);
    assert.equal(recovered.status, "completed");
    assert.ok(recovered.recipeId);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("ratings require auth, aggregate averages, and decorate recipes per user", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  const saved = store.saveImported("https://www.instagram.com/p/RATE/", recipe);

  try {
    const anonymous = await request(baseUrl, `/api/recipes/${saved.recipe.id}/rating`, {
      method: "PUT",
      body: { rating: 5 },
    });
    assert.equal(anonymous.status, 401);

    const first = await createVerifiedUser(baseUrl, "rater-a@example.com");
    const second = await createVerifiedUser(baseUrl, "rater-b@example.com");

    const firstRating = await request(baseUrl, `/api/recipes/${saved.recipe.id}/rating`, {
      method: "PUT",
      token: first.token,
      body: { rating: 5 },
    });
    assert.equal(firstRating.status, 200);
    assert.deepEqual(await firstRating.json(), { ratingAvg: 5, ratingCount: 1, myRating: 5 });

    const secondRating = await request(baseUrl, `/api/recipes/${saved.recipe.id}/rating`, {
      method: "PUT",
      token: second.token,
      body: { rating: 2 },
    });
    assert.equal(secondRating.status, 200);
    assert.deepEqual(await secondRating.json(), { ratingAvg: 3.5, ratingCount: 2, myRating: 2 });

    const decorated = await (
      await request(baseUrl, `/api/recipes/${saved.recipe.id}`, { token: first.token })
    ).json();
    assert.equal(decorated.recipe.ratingAvg, 3.5);
    assert.equal(decorated.recipe.ratingCount, 2);
    assert.equal(decorated.recipe.myRating, 5);

    const invalid = await request(baseUrl, `/api/recipes/${saved.recipe.id}/rating`, {
      method: "PUT",
      token: first.token,
      body: { rating: 6 },
    });
    assert.equal(invalid.status, 400);

    const removed = await request(baseUrl, `/api/recipes/${saved.recipe.id}/rating`, {
      method: "DELETE",
      token: first.token,
    });
    assert.equal(removed.status, 200);
    assert.deepEqual(await removed.json(), { ok: true, ratingAvg: 2, ratingCount: 1, myRating: null });

    const missing = await request(baseUrl, "/api/recipes/does-not-exist/rating", {
      method: "PUT",
      token: first.token,
      body: { rating: 4 },
    });
    assert.equal(missing.status, 404);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("public queue reports positions and hides creators", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const first = await createVerifiedUser(baseUrl, "queue-a@example.com");
    const second = await createVerifiedUser(baseUrl, "queue-b@example.com");
    const firstJob = store.createExtractionJob("https://www.instagram.com/p/AAA/", first.user.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const secondJob = store.createExtractionJob("https://www.instagram.com/reel/BBB/", second.user.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const anonymousJob = store.createExtractionJob("https://www.instagram.com/p/CCC/", null);

    const anonymousQueue = await (await request(baseUrl, "/api/recipes/import/queue")).json();
    assert.equal(anonymousQueue.jobs.length, 3);
    for (const job of anonymousQueue.jobs) {
      // Only unowned jobs (anyone may retry them) keep their full link; others show the short link.
      assert.equal(job.url, job.id === anonymousJob.id ? "https://www.instagram.com/p/CCC/" : null);
      assert.equal(job.sourceText, null);
      assert.equal("createdBy" in job, false);
      assert.equal(job.isMine, false);
      assert.match(job.shortUrl, /instagram\.com/);
    }
    assert.deepEqual(
      anonymousQueue.jobs.map((job) => job.position),
      [1, 2, 3],
    );

    const signedInQueue = await (
      await request(baseUrl, "/api/recipes/import/queue", { token: first.token })
    ).json();
    const mine = signedInQueue.jobs.find((job) => job.id === firstJob.id);
    const other = signedInQueue.jobs.find((job) => job.id === secondJob.id);
    const unowned = signedInQueue.jobs.find((job) => job.id === anonymousJob.id);
    assert.equal(mine.isMine, true);
    assert.equal(mine.canRetry, true);
    assert.equal(other.isMine, false);
    assert.equal(other.canRetry, false);
    assert.equal(unowned.isMine, false);
    assert.equal(unowned.canRetry, true);

    const status = await (
      await request(baseUrl, `/api/recipes/import/status/${secondJob.id}`, { token: first.token })
    ).json();
    assert.equal(status.job.url, null);
    assert.equal(mine.url, "https://www.instagram.com/p/AAA/");
    assert.equal(status.job.position, 2);
    assert.equal(status.job.isMine, false);

    store.updateExtractionJob(firstJob.id, { status: "completed", stage: "completed", progress: 100 });
    const afterCompletion = await (
      await request(baseUrl, "/api/recipes/import/queue", { token: first.token })
    ).json();
    assert.equal(afterCompletion.jobs.find((job) => job.id === secondJob.id).position, 1);
    assert.equal(afterCompletion.jobs.find((job) => job.id === anonymousJob.id).position, 2);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("failed imports can be retried by their owner or watchers", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store, { extractRecipe: async () => recipe });

  try {
    const owner = await createVerifiedUser(baseUrl, "retry-owner@example.com");
    const other = await createVerifiedUser(baseUrl, "retry-other@example.com");
    const watcher = await createVerifiedUser(baseUrl, "retry-watcher@example.com");
    const job = store.createExtractionJob("https://www.instagram.com/p/RETRY/", owner.user.id);
    store.updateExtractionJob(job.id, {
      status: "failed",
      stage: "failed",
      progress: 100,
      errorMessage: "Extraction failed: nope",
    });
    store.addJobWatcher(job.id, watcher.user.id);

    const anonymous = await request(baseUrl, `/api/recipes/import/retry/${job.id}`, { method: "POST" });
    assert.equal(anonymous.status, 401);

    const forbidden = await request(baseUrl, `/api/recipes/import/retry/${job.id}`, {
      method: "POST",
      token: other.token,
    });
    assert.equal(forbidden.status, 403);

    const watcherRetry = await request(baseUrl, `/api/recipes/import/retry/${job.id}`, {
      method: "POST",
      token: watcher.token,
    });
    assert.equal(watcherRetry.status, 202);
    const watcherBody = await watcherRetry.json();
    assert.equal(watcherBody.job.isMine, true);
    assert.equal(store.isJobWatcher(watcherBody.job.id, owner.user.id), true);

    const pendingJob = store.createExtractionJob("https://www.instagram.com/p/PENDING/", owner.user.id);
    const conflict = await request(baseUrl, `/api/recipes/import/retry/${pendingJob.id}`, {
      method: "POST",
      token: owner.token,
    });
    assert.equal(conflict.status, 409);

    const retried = await request(baseUrl, `/api/recipes/import/retry/${job.id}`, {
      method: "POST",
      token: owner.token,
    });
    assert.equal(retried.status, 202);
    const body = await retried.json();
    assert.equal(body.job.status, "pending");
    assert.equal(body.job.isMine, true);
    assert.equal(body.job.shortUrl, "instagram.com/p/RETRY");
    assert.equal("url" in body.job, false);
    assert.notEqual(body.job.id, job.id);

    const missing = await request(baseUrl, "/api/recipes/import/retry/does-not-exist", {
      method: "POST",
      token: owner.token,
    });
    assert.equal(missing.status, 404);
  } finally {
    await stopServer(server);
    cleanup();
  }
});


test("converts ingredient units and lets signed-in users add missing amounts", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const owner = await createVerifiedUser(baseUrl, "units@example.com");
    const saved = store.saveImported(
      "https://www.instagram.com/p/UNITS/",
      {
        ...recipe,
        title: "Unit test soup",
        ingredients: [
          { amount: 1, unit: "lb", name: "chicken", nutrition: { calories: 500, protein: 100, carbs: 0, fat: 20 } },
          { amount: null, unit: "", name: "salt", nutrition: { calories: null, protein: null, carbs: null, fat: null } },
          { amount: 240, unit: "ml", name: "cream", nutrition: { calories: 800, protein: 5, carbs: 6, fat: 84 } },
        ],
      },
      owner.user.id,
    );

    const anonymous = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/0`, {
      method: "PATCH",
      body: { unit: "g" },
    });
    assert.equal(anonymous.status, 401);

    const converted = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/0`, {
      method: "PATCH",
      token: owner.token,
      body: { unit: "g" },
    });
    assert.equal(converted.status, 200);
    const convertedRecipe = (await converted.json()).recipe;
    assert.equal(convertedRecipe.ingredients[0].unit, "g");
    assert.ok(Math.abs(convertedRecipe.ingredients[0].amount - 453.59237) < 0.01);
    assert.equal(convertedRecipe.ingredients[0].nutrition.calories, 500);

    const incompatible = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/0`, {
      method: "PATCH",
      token: owner.token,
      body: { unit: "ml" },
    });
    assert.equal(incompatible.status, 400);

    const cup = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/2`, {
      method: "PATCH",
      token: owner.token,
      body: { unit: "cup" },
    });
    assert.equal(cup.status, 200);
    const cupRecipe = (await cup.json()).recipe;
    assert.equal(cupRecipe.ingredients[2].unit, "cup");
    assert.ok(Math.abs(cupRecipe.ingredients[2].amount - 1.014420681) < 0.001);
    assert.equal(cupRecipe.ingredients[2].nutrition.calories, 800);

    const added = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/1`, {
      method: "PATCH",
      token: owner.token,
      body: { amount: 2, unit: "pinch" },
    });
    assert.equal(added.status, 200);
    const addedRecipe = (await added.json()).recipe;
    assert.equal(addedRecipe.ingredients[1].amount, 2);
    assert.equal(addedRecipe.ingredients[1].unit, "pinch");

    const invalidAmount = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/1`, {
      method: "PATCH",
      token: owner.token,
      body: { amount: -1 },
    });
    assert.equal(invalidAmount.status, 400);

    const invalidUnit = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/1`, {
      method: "PATCH",
      token: owner.token,
      body: { unit: "x".repeat(31) },
    });
    assert.equal(invalidUnit.status, 400);

    const missingIndex = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/99`, {
      method: "PATCH",
      token: owner.token,
      body: { amount: 1 },
    });
    assert.equal(missingIndex.status, 400);

    const noChanges = await request(baseUrl, `/api/recipes/${saved.recipe.id}/ingredients/1`, {
      method: "PATCH",
      token: owner.token,
      body: {},
    });
    assert.equal(noChanges.status, 400);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("re-importing an existing link favorites it for the new user", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const first = await createVerifiedUser(baseUrl, "first-source@example.com");
    const second = await createVerifiedUser(baseUrl, "second-source@example.com");
    const url = "https://www.instagram.com/p/SOURCE/";
    const saved = store.saveImported(url, recipe, first.user.id);
    store.setRecipeVisibility(saved.recipe.id, "public", [], first.user.id, false);
    const completedJob = store.createExtractionJob(url, first.user.id);
    store.updateExtractionJob(completedJob.id, {
      status: "completed",
      stage: "completed",
      progress: 100,
      recipeId: saved.recipe.id,
    });

    const response = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: second.token,
      body: { url },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.reason, "source");
    assert.equal(body.recipe.id, saved.recipe.id);
    assert.equal(body.recipe.isFavorite, true);
    assert.equal(store.isJobWatcher(completedJob.id, second.user.id), true);
    assert.equal(store.getExtractionJobsByUrl(url).length, 1);

    const favorites = await (await request(baseUrl, "/api/favorites", { token: second.token })).json();
    assert.ok(favorites.favorites.includes(saved.recipe.id));
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("users who join an in-progress import get the finished recipe favorited", async () => {
  const { store, cleanup } = createTestStore();
  let releaseExtraction;
  const extractionGate = new Promise((resolve) => {
    releaseExtraction = resolve;
  });
  const { server, baseUrl } = await startServer(store, {
    extractRecipe: async () => {
      await extractionGate;
      return recipe;
    },
  });

  try {
    const first = await createVerifiedUser(baseUrl, "joined-first@example.com");
    const second = await createVerifiedUser(baseUrl, "joined-second@example.com");
    const url = "https://www.instagram.com/p/JOINED/";

    const firstImport = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: first.token,
      body: { url },
    });
    assert.equal(firstImport.status, 202);
    const firstJob = (await firstImport.json()).job;

    const secondImport = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: second.token,
      body: { url },
    });
    assert.equal(secondImport.status, 200);
    const secondJob = (await secondImport.json()).job;
    assert.equal(secondJob.id, firstJob.id);
    assert.equal(secondJob.isMine, true);

    releaseExtraction();
    const jobs = await waitForJobs(store, 1);
    assert.ok(jobs[0].recipeId);

    const firstFavorites = await (await request(baseUrl, "/api/favorites", { token: first.token })).json();
    const secondFavorites = await (await request(baseUrl, "/api/favorites", { token: second.token })).json();
    assert.equal(firstFavorites.favorites.length, 1);
    assert.equal(secondFavorites.favorites.length, 1);
    // Each family gets their own private copy, so the ids differ.
    assert.notEqual(firstFavorites.favorites[0], secondFavorites.favorites[0]);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("serves extracted thumbnails from the media directory", async () => {
  const { store, cleanup } = createTestStore();
  const mediaDir = mkdtempSync(join(tmpdir(), "recipetor-media-"));
  const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  writeFileSync(join(mediaDir, "thumb.jpg"), image);
  const { server, baseUrl } = await startServer(store, { mediaDir });

  try {
    const response = await fetch(`${baseUrl}/media/thumb.jpg`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);

    const missing = await fetch(`${baseUrl}/media/nope.jpg`);
    assert.equal(missing.status, 404);

    const traversal = await fetch(`${baseUrl}/media/..%2Fsecret.jpg`);
    assert.equal(traversal.status, 404);
  } finally {
    await stopServer(server);
    cleanup();
    rmSync(mediaDir, { recursive: true, force: true });
  }
});

async function waitForQueuedJob(baseUrl, token, jobId, predicate) {
  let found;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const body = await (await request(baseUrl, "/api/recipes/import/queue", { token })).json();
    found = body.jobs.find((item) => item.id === jobId);
    if (found && predicate(found)) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return found;
}

test("queues links while the extractor is down and processes them once it is back", async () => {
  const { store, cleanup } = createTestStore();
  let available = false;
  let calls = 0;
  const { server, baseUrl } = await startServer(store, {
    extractorAvailable: () => available,
    extractorRecheckMs: 30,
    extractRecipe: async () => {
      calls += 1;
      return recipe;
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "waiting@example.com");
    const response = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.instagram.com/p/WAITING/" },
    });
    assert.equal(response.status, 202);
    const job = (await response.json()).job;

    const waiting = await waitForQueuedJob(
      baseUrl,
      user.token,
      job.id,
      (item) => item.stageLabel === "Waiting for the recipe extractor",
    );
    assert.equal(waiting.status, "pending");
    assert.equal(waiting.stageLabel, "Waiting for the recipe extractor");
    assert.equal(waiting.position, 1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(calls, 0);
    assert.equal(store.getExtractionJob(job.id).status, "pending");

    available = true;
    await waitForJobs(store, 1);
    const finished = store.getExtractionJob(job.id);
    assert.equal(finished.status, "completed");
    assert.equal(finished.stageLabel, null);
    assert.ok(finished.recipeId);
    assert.equal(calls, 1);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("puts a job back in the queue when the extractor drops mid-extraction", async () => {
  const { store, cleanup } = createTestStore();
  let available = true;
  let calls = 0;
  const { server, baseUrl } = await startServer(store, {
    extractorAvailable: () => available,
    extractorRecheckMs: 30,
    extractRecipe: async () => {
      calls += 1;
      if (calls === 1) {
        available = false;
        setTimeout(() => {
          available = true;
        }, 120);
        throw new Error("The recipe extractor is unavailable.");
      }
      return recipe;
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "dropped@example.com");
    const response = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.instagram.com/p/DROPPED/" },
    });
    assert.equal(response.status, 202);
    const job = (await response.json()).job;

    await waitForJobs(store, 1);
    const finished = store.getExtractionJob(job.id);
    assert.equal(finished.status, "completed");
    assert.ok(finished.recipeId);
    assert.equal(calls, 2);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("still fails a job when the extractor is up but finds no recipe", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store, {
    extractorAvailable: () => true,
    extractRecipe: async () => {
      throw new Error("No complete recipe found in this post.");
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "norecipe@example.com");
    const response = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.instagram.com/p/NORECIPE/" },
    });
    assert.equal(response.status, 202);
    const job = (await response.json()).job;
    await waitForJobs(store, 1);
    const finished = store.getExtractionJob(job.id);
    assert.equal(finished.status, "failed");
    assert.match(finished.errorMessage, /No complete recipe found/);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("records live extractor progress and stage labels on queued jobs", async () => {
  const { store, cleanup } = createTestStore();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { server, baseUrl } = await startServer(store, {
    extractRecipe: async (_url, { onProgress } = {}) => {
      onProgress?.({ stage: "fetching", progress: 14, label: "Fetching post metadata (yt-dlp)" });
      onProgress?.({ stage: "extracting", progress: 57, label: "Reading on-screen text (tesseract: por+eng)" });
      await gate;
      onProgress?.({ stage: "saving", progress: 95, label: "Validating recipe JSON" });
      return recipe;
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "progress@example.com");
    const response = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.instagram.com/p/PROGRESS/" },
    });
    assert.equal(response.status, 202);
    const job = (await response.json()).job;

    let queued;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const body = await (await request(baseUrl, "/api/recipes/import/queue", { token: user.token })).json();
      queued = body.jobs.find((item) => item.id === job.id);
      if (queued?.stageLabel === "Reading on-screen text (tesseract: por+eng)") break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(queued.stage, "extracting");
    assert.equal(queued.progress, 57);
    assert.equal(queued.stageLabel, "Reading on-screen text (tesseract: por+eng)");

    release();
    await waitForJobs(store, 1);
    const finished = store.getExtractionJob(job.id);
    assert.equal(finished.status, "completed");
    assert.equal(finished.stageLabel, null);
    assert.ok(finished.recipeId);
  } finally {
    release?.();
    await stopServer(server);
    cleanup();
  }
});

test("serves thumbnails from a relative media directory", async () => {
  const { store, cleanup } = createTestStore();
  const relativeDir = `.tmp-media-${process.pid}-${Date.now()}`;
  mkdirSync(relativeDir, { recursive: true });
  const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  writeFileSync(join(relativeDir, "thumb.jpg"), image);
  const { server, baseUrl } = await startServer(store, { mediaDir: relativeDir });

  try {
    const response = await fetch(`${baseUrl}/media/thumb.jpg`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);
  } finally {
    await stopServer(server);
    cleanup();
    rmSync(relativeDir, { recursive: true, force: true });
  }
});

test("asks before retrying a recently failed link", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const user = await createVerifiedUser(baseUrl, "failed-link@example.com");
    const url = "https://www.instagram.com/p/FAILED-ONCE/";
    const job = store.createExtractionJob(url, user.user.id);
    store.updateExtractionJob(job.id, {
      status: "failed",
      stage: "failed",
      progress: 100,
      errorMessage: "Extraction failed: nope",
    });

    const response = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.alreadyFailed, true);
    assert.match(body.message, /tried before/);
    assert.equal(body.job.id, job.id);
    assert.equal(body.job.isMine, true);
    assert.equal(store.getExtractionJobsByUrl(url).length, 1);
    assert.equal(store.isJobWatcher(job.id, user.user.id), true);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("creates a new job when the previous failure is older than 24h", async () => {
  const { store, databasePath, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const user = await createVerifiedUser(baseUrl, "failed-old@example.com");
    const url = "https://www.instagram.com/p/FAILED-OLD/";
    const job = store.createExtractionJob(url, user.user.id);
    store.updateExtractionJob(job.id, {
      status: "failed",
      stage: "failed",
      progress: 100,
      errorMessage: "Extraction failed: old",
    });
    const db = new DatabaseSync(databasePath);
    db.prepare("UPDATE extraction_jobs SET updated_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(), job.id);
    db.close();

    const response = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url },
    });
    assert.equal(response.status, 202);
    const body = await response.json();
    assert.ok(body.job.id);
    assert.notEqual(body.job.id, job.id);
    assert.equal(store.getExtractionJobsByUrl(url).length, 2);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("manual entry saves a recipe, attaches the failed link, and favorites watchers", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const owner = await createVerifiedUser(baseUrl, "manual-owner@example.com");
    const watcher = await createVerifiedUser(baseUrl, "manual-watcher@example.com");
    const url = "https://www.instagram.com/p/MANUAL/";
    const job = store.createExtractionJob(url, owner.user.id);
    store.updateExtractionJob(job.id, {
      status: "failed",
      stage: "failed",
      progress: 100,
      errorMessage: "Extraction failed: nope",
    });
    store.addJobWatcher(job.id, watcher.user.id);

    const manualRecipe = {
      title: "Manual dish",
      description: "",
      category: "Dinner",
      cuisine: "Italian",
      prepTimeMinutes: 10,
      basePortions: 2,
      ingredients: [
        { amount: 100, unit: "g", name: "flour", nutrition: { calories: 364, protein: 10, carbs: 76, fat: 1 } },
      ],
      instructions: ["Mix it."],
      totals: null,
    };

    const response = await request(baseUrl, "/api/recipes/manual", {
      method: "POST",
      token: owner.token,
      body: { jobId: job.id, recipe: manualRecipe },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.recipe.id);
    assert.equal(body.job.recipeId, body.recipe.id);
    assert.equal(store.getRecipeOwner(body.recipe.id), owner.user.id);
    assert.ok(store.listFavorites(owner.user.id).includes(body.recipe.id));
    assert.equal(store.listFavorites(watcher.user.id).length, 1);
    assert.notEqual(store.listFavorites(watcher.user.id)[0], body.recipe.id);
    assert.ok(!store.listPublicExtractionJobs(owner.user.id).some((item) => item.id === job.id));

    // Once the owner publishes, a re-import can resolve to the same recipe.
    store.setRecipeVisibility(body.recipe.id, "public", [], owner.user.id, false);
    const reimport = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: watcher.token,
      body: { url },
    });
    assert.equal(reimport.status, 200);
    const reimportBody = await reimport.json();
    assert.equal(reimportBody.reason, "source");
    assert.equal(reimportBody.recipe.id, body.recipe.id);
    assert.equal(reimportBody.recipe.isFavorite, true);

    const anonymous = await request(baseUrl, "/api/recipes/manual", {
      method: "POST",
      body: { jobId: job.id, recipe: manualRecipe },
    });
    assert.equal(anonymous.status, 401);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("serves the app flow reference page without sign-in", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const page = await fetch(`${baseUrl}/appflow`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("cache-control"), "no-cache");
    const html = await page.text();
    assert.match(html, /<title>Recipetor · App flow<\/title>/);
    assert.match(html, /noindex/);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("tells a signed-in user when no admin account is configured", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  const previous = process.env.RECIPETOR_ADMIN_EMAIL;

  try {
    const user = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    delete process.env.RECIPETOR_ADMIN_EMAIL;
    const response = await request(baseUrl, "/api/telemetry", { token: user.token });
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /No admin account is configured/);
  } finally {
    process.env.RECIPETOR_ADMIN_EMAIL = previous;
    await stopServer(server);
    cleanup();
  }
});

test("serves the telemetry page and data only to the admin account", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const page = await fetch(`${baseUrl}/telemetry`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Recipetor · Telemetry<\/title>/);

    const anonymous = await request(baseUrl, "/api/telemetry");
    assert.equal(anonymous.status, 401);

    const regular = await createVerifiedUser(baseUrl, "regular-telemetry@example.com");
    const forbidden = await request(baseUrl, "/api/telemetry", { token: regular.token });
    assert.equal(forbidden.status, 403);

    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const response = await request(baseUrl, "/api/telemetry", { token: admin.token });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status.ok, true);
    assert.equal(typeof body.recipes.total, "number");
    assert.ok(Array.isArray(body.recipes.byCategory));
    assert.ok(Array.isArray(body.users.top));
    assert.ok(Array.isArray(body.access.latest));
    assert.ok(Array.isArray(body.users.registered));
    assert.ok(body.users.registered.some((user) => user.email === ADMIN_EMAIL));
    assert.equal(body.eventRetentionDays, 90);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("records recipe views, app opens, and favorites for telemetry", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const saved = store.saveImported("https://www.instagram.com/p/VIEWED/", recipe);
    const user = await createVerifiedUser(baseUrl, "viewer@example.com");

    const view = await request(baseUrl, "/api/events/recipe-view", {
      method: "POST",
      token: user.token,
      body: { recipeId: saved.recipe.id },
    });
    assert.equal(view.status, 200);
    const appOpen = await request(baseUrl, "/api/events/app-open", { method: "POST", token: user.token });
    assert.equal(appOpen.status, 200);
    const favorite = await request(baseUrl, "/api/favorites", {
      method: "POST",
      token: user.token,
      body: { recipeId: saved.recipe.id },
    });
    assert.equal(favorite.status, 200);

    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const body = await (await request(baseUrl, "/api/telemetry", { token: admin.token })).json();

    assert.ok(body.access.latest.some((event) => event.event === "recipe_view" && event.recipe === recipe.title));
    assert.ok(body.access.latest.some((event) => event.event === "app_open"));
    assert.ok(body.access.topViewed.some((entry) => entry.title === recipe.title && entry.views === 1));
    const viewer = body.users.top.find((entry) => entry.email === "viewer@example.com");
    assert.ok(viewer);
    assert.ok(viewer.recipeViews >= 1);
    assert.ok(body.favorites.total >= 1);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("reports average extraction time from completed jobs", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const started = new Date(Date.now() - 10_000).toISOString();
    const job = store.createExtractionJob("https://www.instagram.com/p/TIMED/", admin.user.id);
    store.updateExtractionJob(job.id, {
      status: "completed",
      stage: "completed",
      progress: 100,
      startedAt: started,
    });

    const body = await (await request(baseUrl, "/api/telemetry", { token: admin.token })).json();
    assert.equal(body.extraction.completed, 1);
    assert.ok(body.extraction.averageMs >= 9000 && body.extraction.averageMs <= 12000);
    assert.ok(body.extraction.recent[0].durationMs >= 9000);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("admin can clear finished queue history without deleting recipes", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const user = await createVerifiedUser(baseUrl, "clear-user@example.com");
    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const saved = store.saveImported("https://www.instagram.com/p/CLEAR/", recipe);

    const active = store.createExtractionJob("https://www.instagram.com/p/ACTIVE-CLEAR/", user.user.id);
    const completed = store.createExtractionJob("https://www.instagram.com/p/DONE-CLEAR/", user.user.id);
    store.updateExtractionJob(completed.id, {
      status: "completed",
      stage: "completed",
      progress: 100,
      recipeId: saved.recipe.id,
    });
    const failed = store.createExtractionJob("https://www.instagram.com/p/FAIL-CLEAR/", user.user.id);
    store.updateExtractionJob(failed.id, { status: "failed", stage: "failed", progress: 100 });

    const forbidden = await request(baseUrl, "/api/telemetry/clear-queue", {
      method: "POST",
      token: user.token,
    });
    assert.equal(forbidden.status, 403);

    const response = await request(baseUrl, "/api/telemetry/clear-queue", {
      method: "POST",
      token: admin.token,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { removed: 2 });

    assert.ok(store.getExtractionJob(active.id));
    assert.equal(store.getExtractionJob(completed.id), null);
    assert.equal(store.getExtractionJob(failed.id), null);
    assert.ok(store.getRecipe(saved.recipe.id));
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("keeps the screenshot on a failed extraction", async () => {
  const { store, cleanup } = createTestStore();
  const failure = new Error("No complete recipe found in this post.");
  failure.thumbnailUrl = "/media/failed-thumb.jpg";
  const { server, baseUrl } = await startServer(store, {
    extractRecipe: async () => {
      throw failure;
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "failed-thumb@example.com");
    const response = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.instagram.com/p/FAIL-THUMB/" },
    });
    assert.equal(response.status, 202);
    const job = (await response.json()).job;

    await waitForJobs(store, 1);
    const finished = store.getExtractionJob(job.id);
    assert.equal(finished.status, "failed");
    assert.equal(finished.thumbnailUrl, "/media/failed-thumb.jpg");

    const publicJob = store.getPublicExtractionJob(job.id, user.user.id);
    assert.equal(publicJob.thumbnailUrl, "/media/failed-thumb.jpg");
    assert.equal(publicJob.url, "https://www.instagram.com/p/FAIL-THUMB/");
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("keeps extraction logs for successful and failed jobs and serves them to the admin", async () => {
  const { store, cleanup } = createTestStore();
  const failure = new Error("No complete recipe found in this post.");
  failure.logs = "[extract] no recipe in caption";
  const { server, baseUrl } = await startServer(store, {
    extractRecipe: async (url) => {
      if (url.includes("FAIL")) throw failure;
      return { ...recipe, extractorLogs: "[extract] parsed 2 ingredients" };
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "logs-user@example.com");
    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);

    const ok = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.instagram.com/p/LOG-OK/" },
    });
    assert.equal(ok.status, 202);
    const okJobId = (await ok.json()).job.id;

    const fail = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.instagram.com/p/LOG-FAIL/" },
    });
    assert.equal(fail.status, 202);
    const failJobId = (await fail.json()).job.id;

    await waitForJobs(store, 2);
    assert.equal(store.getExtractionLogs(okJobId), "[extract] parsed 2 ingredients");
    assert.equal(store.getExtractionLogs(failJobId), "[extract] no recipe in caption");

    const telemetry = await (
      await request(baseUrl, "/api/telemetry", { token: admin.token })
    ).json();
    const okRow = telemetry.extraction.recent.find((row) => row.id === okJobId);
    const failRow = telemetry.extraction.recent.find((row) => row.id === failJobId);
    assert.equal(okRow.hasLogs, true);
    assert.equal(failRow.hasLogs, true);
    assert.match(failRow.errorMessage, /No complete recipe found/);

    const anonymous = await request(baseUrl, `/api/telemetry/extraction/${okJobId}/logs`);
    assert.equal(anonymous.status, 401);
    const forbidden = await request(baseUrl, `/api/telemetry/extraction/${okJobId}/logs`, {
      token: user.token,
    });
    assert.equal(forbidden.status, 403);

    const logsResponse = await request(baseUrl, `/api/telemetry/extraction/${failJobId}/logs`, {
      token: admin.token,
    });
    assert.equal(logsResponse.status, 200);
    assert.deepEqual(await logsResponse.json(), {
      id: failJobId,
      logs: "[extract] no recipe in caption",
      url: store.getExtractionJob(failJobId).url,
      sourceText: null,
    });

    const missing = await request(baseUrl, "/api/telemetry/extraction/missing/logs", {
      token: admin.token,
    });
    assert.equal(missing.status, 404);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("the admin can retry any failed extraction from telemetry, and its owner gets the recipe", async () => {
  const { store, cleanup } = createTestStore();
  let broken = true;
  const { server, baseUrl } = await startServer(store, {
    extractRecipe: async () => {
      if (broken) throw new Error("AI subscription ended.");
      return recipe;
    },
  });

  try {
    const owner = await createVerifiedUser(baseUrl, "admin-retry-owner@example.com");
    const watcher = await createVerifiedUser(baseUrl, "admin-retry-watcher@example.com");
    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const recent = async () =>
      (await (await request(baseUrl, "/api/telemetry", { token: admin.token })).json()).extraction.recent;
    const retry = (id, token) => request(baseUrl, `/api/telemetry/extraction/${id}/retry`, { method: "POST", token });
    const until = async (check) => {
      for (let i = 0; i < 200 && !check(); i += 1) await new Promise((done) => setTimeout(done, 10));
      assert.ok(check());
    };

    const added = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: owner.token,
      body: { url: "https://www.instagram.com/p/ADMIN-RETRY/" },
    });
    const jobId = (await added.json()).job.id;
    store.addJobWatcher(jobId, watcher.user.id);
    await until(() => store.getExtractionJob(jobId).status === "failed");
    assert.equal((await recent()).find((row) => row.id === jobId).retryState, null);

    assert.equal((await retry(jobId)).status, 401);
    assert.equal((await retry(jobId, owner.token)).status, 403);
    assert.equal((await retry("missing", admin.token)).status, 404);

    // While the same link is waiting, a second retry is refused.
    const waiting = store.createExtractionJob(store.getExtractionJob(jobId).url, owner.user.id);
    assert.equal((await recent()).find((row) => row.id === jobId).retryState, "pending");
    const twice = await retry(jobId, admin.token);
    assert.equal(twice.status, 409);
    assert.equal((await twice.json()).reason, "ALREADY_QUEUED");
    store.updateExtractionJob(waiting.id, { status: "failed", stage: "failed", progress: 100 });

    broken = false;
    const retried = await retry(jobId, admin.token);
    assert.equal(retried.status, 202);
    const newJobId = (await retried.json()).jobId;
    assert.equal(store.getExtractionJob(newJobId).createdBy, owner.user.id);
    await until(() => store.getExtractionJob(newJobId).status === "completed");

    const { recipeId } = store.getExtractionJob(newJobId);
    assert.equal(store.isFavorite(owner.user.id, recipeId), true);
    assert.ok(store.listFavorites(watcher.user.id).length > 0);
    assert.equal(store.listFavorites(admin.user.id).length, 0);

    // The old failure stays in the list but is settled; a completed job can't be retried.
    const rows = await recent();
    assert.equal(rows.find((row) => row.id === jobId).retryState, "done");
    assert.equal(rows.find((row) => row.id === newJobId).retryState, null);
    assert.equal((await (await retry(jobId, admin.token)).json()).reason, "ALREADY_DONE");
    assert.equal((await (await retry(newJobId, admin.token)).json()).reason, "NOT_FAILED");

    // A failed reprocess updates the same recipe again instead of importing a new one.
    broken = true;
    await request(baseUrl, "/api/telemetry/reprocess", { method: "POST", token: admin.token, body: { recipeIds: [recipeId] } });
    const failedReprocess = () =>
      store.listExtractionJobs().find((job) => job.reprocessRecipeId === recipeId && job.status === "failed");
    await until(failedReprocess);
    broken = false;
    const again = await retry(failedReprocess().id, admin.token);
    assert.equal(again.status, 202);
    const againId = (await again.json()).jobId;
    await until(() => store.getExtractionJob(againId).status === "completed");
    assert.equal(store.getExtractionJob(againId).recipeId, recipeId);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("a failed typed recipe is retried with its text", () => {
  const { store, cleanup } = createTestStore();
  try {
    const job = store.createTextJob("Pancakes: flour, eggs, milk. Fry.", null);
    store.updateExtractionJob(job.id, { status: "failed", stage: "failed", progress: 100 });
    const { job: retried } = store.retryFailedJobAsAdmin(job.id, null);
    assert.equal(store.getExtractionJob(retried.id).sourceText, "Pancakes: flour, eggs, milk. Fry.");
  } finally {
    cleanup();
  }
});

test("queues pasted recipe text and normalizes it through the backlog", async () => {
  const { store, cleanup } = createTestStore();
  let receivedText = "";
  const { server, baseUrl } = await startServer(store, {
    normalizeRecipe: async (text) => {
      receivedText = text;
      // normalizeRecipeText validates and returns this shape.
      return validateRecipeResult({
        title: "Normalized Recipe",
        description: "",
        category: "Dinner",
        cuisine: "",
        mealTypes: ["Dinner"],
        dietTags: [],
        prepTimeMinutes: 20,
        basePortions: 2,
        ingredients: recipe.ingredients,
        instructions: recipe.steps,
        totals: recipe.totals,
      });
    },
  });

  try {
    const anonymous = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      body: { text: "Ingredients: 2 cups flour" },
    });
    assert.equal(anonymous.status, 401);

    const user = await createVerifiedUser(baseUrl, "text-queue@example.com");
    const empty = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      token: user.token,
      body: { text: "   " },
    });
    assert.equal(empty.status, 400);

    const response = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      token: user.token,
      body: { text: "Ingredients\n- 2 cups flour\n\nSteps\n1. Mix and rest" },
    });
    assert.equal(response.status, 202);
    const queued = await response.json();
    assert.equal(queued.job.kind, "text");
    assert.equal(queued.job.shortUrl, "Pasted recipe");
    assert.match(receivedText, /Mix and rest/);

    const jobs = await waitForJobs(store, 1);
    assert.equal(jobs[0].status, "completed");
    assert.equal(jobs[0].recipeId, queued.job.recipeId ?? jobs[0].recipeId);
    assert.match(store.getExtractionLogs(jobs[0].id) ?? "", /normalized successfully/);

    // Same text returns the saved recipe instead of re-running the AI.
    const again = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      token: user.token,
      body: { text: "Ingredients\n- 2 cups flour\n\nSteps\n1. Mix and rest" },
    });
    assert.equal(again.status, 200);
    const saved = await again.json();
    assert.equal(saved.duplicate, true);
    assert.equal(saved.recipe.title, "Normalized Recipe");
    assert.deepEqual(saved.recipe.sourceUrls, []);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("accepts the real normalizer output shape (steps, no instructions)", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store, {
    normalizeRecipe: async () => {
      // normalizeRecipeText already validates and returns this exact shape.
      return validateRecipeResult({
        title: "Real Shape Recipe",
        description: "",
        category: "Dinner",
        cuisine: "",
        mealTypes: ["Dinner"],
        dietTags: [],
        prepTimeMinutes: null,
        basePortions: 2,
        ingredients: recipe.ingredients,
        instructions: recipe.steps,
        totals: recipe.totals,
      });
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "text-shape@example.com");
    const response = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      token: user.token,
      body: { text: "Ingredients: 2 cups flour" },
    });
    assert.equal(response.status, 202);
    const jobs = await waitForJobs(store, 1);
    assert.equal(jobs[0].status, "completed");
    const library = await request(baseUrl, "/api/recipes", { token: user.token });
    const { recipes: libraryRecipes } = await library.json();
    assert.ok(libraryRecipes.some((item) => item.title === "Real Shape Recipe"));
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("retries a transient normalization failure and records each attempt", async () => {
  const { store, cleanup } = createTestStore();
  let attempts = 0;
  const { server, baseUrl } = await startServer(store, {
    normalizeRecipe: async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("The recipe extractor returned invalid cooking instructions.");
      }
      return validateRecipeResult({
        title: "Retry Recipe",
        description: "",
        category: "Dinner",
        cuisine: "",
        mealTypes: ["Dinner"],
        dietTags: [],
        prepTimeMinutes: null,
        basePortions: 2,
        ingredients: recipe.ingredients,
        instructions: recipe.steps,
        totals: recipe.totals,
      });
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "text-retry@example.com");
    const response = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      token: user.token,
      body: { text: "Ingredients: 2 cups flour" },
    });
    assert.equal(response.status, 202);
    const jobs = await waitForJobs(store, 1);
    assert.equal(jobs[0].status, "completed");
    assert.equal(attempts, 2);
    const logs = store.getExtractionLogs(jobs[0].id) ?? "";
    assert.match(logs, /attempt 1 failed: The recipe extractor returned invalid cooking instructions/);
    assert.match(logs, /normalized successfully/);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("does not retry a permanent normalization verdict", async () => {
  const { store, cleanup } = createTestStore();
  let attempts = 0;
  const { server, baseUrl } = await startServer(store, {
    normalizeRecipe: async () => {
      attempts += 1;
      throw new Error("That text doesn't look like a complete recipe.");
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "text-noretry@example.com");
    const response = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      token: user.token,
      body: { text: "just an ingredient list" },
    });
    assert.equal(response.status, 202);
    const jobs = await waitForJobs(store, 1);
    assert.equal(jobs[0].status, "failed");
    assert.equal(attempts, 1);
    const logs = store.getExtractionLogs(jobs[0].id) ?? "";
    assert.match(logs, /attempt 1 failed/);
    assert.match(logs, /not retrying/);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("failed text normalization stays in the backlog and can be retried", async () => {
  const { store, cleanup } = createTestStore();
  let attempts = 0;
  const { server, baseUrl } = await startServer(store, {
    normalizeRecipe: async () => {
      attempts += 1;
      throw new Error("That text doesn't look like a complete recipe.");
    },
  });

  try {
    const user = await createVerifiedUser(baseUrl, "text-fail@example.com");
    const first = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      token: user.token,
      body: { text: "only an ingredient list, no steps" },
    });
    assert.equal(first.status, 202);
    await waitForJobs(store, 1);

    // The failed row is visible as a text job and resubmitting asks to retry.
    const jobs = store.listPublicExtractionJobs();
    const failed = jobs.find((job) => job.status === "failed");
    assert.ok(failed);
    assert.equal(failed.kind, "text");
    assert.match(failed.errorMessage ?? "", /complete recipe/);

    const resubmit = await request(baseUrl, "/api/recipes/import/text", {
      method: "POST",
      token: user.token,
      body: { text: "only an ingredient list, no steps" },
    });
    assert.equal(resubmit.status, 200);
    const body = await resubmit.json();
    assert.equal(body.alreadyFailed, true);
    assert.equal(body.job.kind, "text");

    assert.equal(attempts, 1);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("only the recipe owner can edit recipe fields, steps, and links", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const signedUp = await createVerifiedUser(baseUrl, "edit-owner@example.com");
    const owner = store.getUserByEmail("edit-owner@example.com");
    store.saveImported("https://www.instagram.com/p/EDITTEST1/", recipe, owner.id);
    const original = store.getBySource("https://www.instagram.com/p/EDITTEST1/", owner.id, false);
    assert.ok(original);
    const recipeId = original.id;

    const editor = await createVerifiedUser(baseUrl, "edit-editor@example.com");

    const anonymous = await request(baseUrl, `/api/recipes/${recipeId}`, {
      method: "PATCH",
      body: { title: "New title" },
    });
    assert.equal(anonymous.status, 401);

    const forbidden = await request(baseUrl, `/api/recipes/${recipeId}`, {
      method: "PATCH",
      token: editor.token,
      body: { title: "Edited by another user." },
    });
    assert.equal(forbidden.status, 403);

    const patched = await request(baseUrl, `/api/recipes/${recipeId}`, {
      method: "PATCH",
      token: signedUp.token,
      body: {
        title: "Edited Lemon Pasta",
        description: "Edited by the owner.",
        steps: ["Boil water.", "Cook pasta.", "Toss with lemon."],
        prepTimeMinutes: 30,
        basePortions: 2,
      },
    });
    assert.equal(patched.status, 200);
    const patchedBody = await patched.json();
    assert.equal(patchedBody.recipe.title, "Edited Lemon Pasta");
    assert.equal(patchedBody.recipe.steps.length, 3);
    assert.deepEqual(patchedBody.recipe.sourceUrls, ["https://www.instagram.com/p/EDITTEST1/"]);

    // The title change keeps the source-based dedupe intact.
    assert.ok(store.getBySource("https://www.instagram.com/p/EDITTEST1/", owner.id, false));

    const invalid = await request(baseUrl, `/api/recipes/${recipeId}`, {
      method: "PATCH",
      token: signedUp.token,
      body: { steps: [] },
    });
    assert.equal(invalid.status, 400);

    // Replace links.
    const linked = await request(baseUrl, `/api/recipes/${recipeId}`, {
      method: "PATCH",
      token: signedUp.token,
      body: { sourceUrls: ["https://www.instagram.com/p/EDITTEST2/"] },
    });
    assert.equal(linked.status, 200);
    assert.deepEqual((await linked.json()).recipe.sourceUrls, ["https://www.instagram.com/p/EDITTEST2/"]);

    // Remove all links.
    const unlinked = await request(baseUrl, `/api/recipes/${recipeId}`, {
      method: "PATCH",
      token: signedUp.token,
      body: { sourceUrls: [] },
    });
    assert.equal(unlinked.status, 200);
    assert.deepEqual((await unlinked.json()).recipe.sourceUrls, []);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("editing rejects links already attached to another recipe", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const owner = await createVerifiedUser(baseUrl, "dup-owner@example.com");
    store.saveImported("https://www.instagram.com/p/DUPLINK1/", recipe, owner.user.id);
    store.saveImported("https://www.instagram.com/p/DUPLINK2/", { ...recipe, title: "Second Dish" }, owner.user.id);
    const first = store.getBySource("https://www.instagram.com/p/DUPLINK1/", owner.user.id, false);
    const second = store.getBySource("https://www.instagram.com/p/DUPLINK2/", owner.user.id, false);

    const editor = await createVerifiedUser(baseUrl, "dup-editor@example.com");
    const forbidden = await request(baseUrl, `/api/recipes/${first.id}`, {
      method: "PATCH",
      token: editor.token,
      body: { sourceUrls: ["https://www.instagram.com/p/DUPLINK2/"] },
    });
    assert.equal(forbidden.status, 403);

    const conflict = await request(baseUrl, `/api/recipes/${first.id}`, {
      method: "PATCH",
      token: owner.token,
      body: { sourceUrls: ["https://www.instagram.com/p/DUPLINK2/"] },
    });
    assert.equal(conflict.status, 400);
    assert.match((await conflict.json()).error, /already belongs/);

    // Links from unsupported sites are rejected.
    const bad = await request(baseUrl, `/api/recipes/${first.id}`, {
      method: "PATCH",
      token: owner.token,
      body: { sourceUrls: ["https://example.com/post/123/"] },
    });
    assert.equal(bad.status, 400);
    void second;
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("uploads and removes a recipe image", async () => {
  const { store, cleanup } = createTestStore();
  const mediaDir = mkdtempSync(join(tmpdir(), "recipetor-media-"));
  const { server, baseUrl } = await startServer(store, { mediaDir });

  try {
    const ownerSignup = await createVerifiedUser(baseUrl, "img-owner@example.com");
    const owner = store.getUserByEmail("img-owner@example.com");
    store.saveImported("https://www.instagram.com/p/IMGTEST1/", recipe, owner.id);
    const target = store.getBySource("https://www.instagram.com/p/IMGTEST1/", owner.id, false);

    const editor = await createVerifiedUser(baseUrl, "img-editor@example.com");

    const anonymous = await fetch(`${baseUrl}/api/recipes/${target.id}/image`, {
      method: "POST",
      headers: { "Content-Type": "image/png", Origin: baseUrl },
      body: Buffer.from([1, 2, 3, 4]),
    });
    assert.equal(anonymous.status, 401);

    const png = Buffer.from(
      "89504e470d0a1a0a0000000d494844520000000100000001080600000" +
        "01f15c4890000000d4944415478da63fcffff3f030005fe02fea72d" +
        "67250000000049454e44ae426082",
      "hex",
    );
    const upload = await fetch(`${baseUrl}/api/recipes/${target.id}/image`, {
      method: "POST",
      headers: { "Content-Type": "image/png", Origin: baseUrl, Authorization: `Bearer ${ownerSignup.token}` },
      body: png,
    });
    assert.equal(upload.status, 200);
    const uploaded = await upload.json();
    assert.match(uploaded.recipe.imageUrl, /\/media\/.+\.png$/);
    const filename = uploaded.recipe.imageUrl.replace("/media/", "");
    assert.ok(existsSync(join(mediaDir, filename)));

    const served = await fetch(`${baseUrl}${uploaded.recipe.imageUrl}`);
    assert.equal(served.status, 200);

    const wrongType = await fetch(`${baseUrl}/api/recipes/${target.id}/image`, {
      method: "POST",
      headers: { "Content-Type": "text/plain", Origin: baseUrl, Authorization: `Bearer ${ownerSignup.token}` },
      body: "nope",
    });
    assert.equal(wrongType.status, 415);

    const removed = await request(baseUrl, `/api/recipes/${target.id}`, {
      method: "PATCH",
      token: ownerSignup.token,
      body: { imageUrl: null },
    });
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).recipe.imageUrl, null);
  } finally {
    await stopServer(server);
    cleanup();
    rmSync(mediaDir, { recursive: true, force: true });
  }
});

test("records anonymous accesses with device metadata and reports traffic", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const load = await fetch(`${baseUrl}/api/events/app-open`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: baseUrl,
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
      },
    });
    assert.equal(load.status, 200);

    const desktopLoad = await fetch(`${baseUrl}/api/events/app-open`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: baseUrl,
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Firefox",
      },
    });
    assert.equal(desktopLoad.status, 200);

    const search = await request(baseUrl, "/api/events/search", {
      method: "POST",
      body: { term: "pudim" },
    });
    assert.equal(search.status, 200);

    const user = await createVerifiedUser(baseUrl, "traffic@example.com");
    await request(baseUrl, "/api/events/app-open", { method: "POST", token: user.token });

    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const telemetry = await (await request(baseUrl, "/api/telemetry", { token: admin.token })).json();
    assert.ok(telemetry.traffic.appOpensAll >= 3);
    assert.equal(telemetry.traffic.anonymousShare > 0, true);
    const devices = Object.fromEntries(telemetry.traffic.byDevice.map((row) => [row.label, row.count]));
    assert.equal(devices.mobile, 1);
    assert.equal(devices.desktop, 2);
    assert.ok(telemetry.access.topSearches.some((row) => row.term === "pudim" && row.isTest === false));

    // Loads per day: 30 days in the admin's time zone, today last, with the anonymous share of each day.
    assert.equal(telemetry.traffic.byDay.length, 30);
    const today = telemetry.traffic.byDay.at(-1);
    assert.ok(today.count >= 3);
    assert.ok(today.anonymous >= 2 && today.anonymous < today.count);
    assert.equal(telemetry.users.registered.find((row) => row.email === "traffic@example.com").isTest, true);
    assert.ok(telemetry.users.testAccounts >= 1);

    // Anonymous accesses show up in the latest-access list without a user.
    const anonymousRow = telemetry.access.latest.find(
      (row) => row.event === "app_open" && row.user === null,
    );
    assert.ok(anonymousRow);
    assert.ok(anonymousRow.meta.includes("device"));
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("lists recipes with search and AND filters, and tags allergens on save", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);

  try {
    const make = (title, cuisine, dietTags, ingredientNames) => ({
      ...recipe,
      title,
      cuisine,
      dietTags,
      ingredients: ingredientNames.map((name) => ({
        amount: 1,
        unit: "unit",
        name,
        nutrition: { calories: 10, protein: 1, carbs: 1, fat: 0 },
      })),
    });
    const pasta = store.saveImported(
      "https://www.instagram.com/p/FILTERPASTA/",
      make("Filter pasta", "Italian", ["Vegetarian"], ["spaghetti", "parmesan"]),
    );
    store.saveImported(
      "https://www.instagram.com/p/FILTERSALAD/",
      make("Filter salad", "Greek", ["Vegan", "Vegetarian"], ["cucumber", "tahini"]),
    );
    assert.deepEqual(pasta.recipe.allergenTags, ["Dairy", "Gluten"]);

    const titles = async (query) =>
      (await (await request(baseUrl, `/api/recipes${query}`)).json()).recipes.map((item) => item.title).sort();
    assert.deepEqual(await titles(""), ["Filter pasta", "Filter salad"]);
    assert.deepEqual(await titles("?q=tahini"), ["Filter salad"]);
    assert.deepEqual(await titles("?diet=Vegetarian"), ["Filter pasta", "Filter salad"]);
    assert.deepEqual(await titles("?diet=Vegetarian&diet=Vegan"), ["Filter salad"]);
    assert.deepEqual(await titles("?allergen=Dairy"), ["Filter salad"]);
    assert.deepEqual(await titles("?cuisine=Italian,Greek&allergen=Sesame"), ["Filter pasta"]);
    assert.deepEqual(await titles("?q=filter&meal=Dinner&cuisine=Greek"), ["Filter salad"]);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("backfills allergen tags once for recipes saved before detection", () => {
  const { store, databasePath } = createTestStore();
  const saved = store.saveImported("https://www.instagram.com/p/BACKFILL/", recipe);
  store.close();

  const db = new DatabaseSync(databasePath);
  db.prepare("UPDATE recipes SET allergen_tags_json = '[]' WHERE id = ?").run(saved.recipe.id);
  db.exec("DELETE FROM schema_migrations WHERE name = 'recipes_allergens_v1'");
  db.close();

  const reopened = createRecipeStore(databasePath, { generateCode: () => "123456", emailSender: async () => true });
  try {
    assert.deepEqual(reopened.getRecipe(saved.recipe.id).allergenTags, ["Gluten"]);
  } finally {
    reopened.close();
    rmSync(join(databasePath, ".."), { recursive: true, force: true });
  }
});

test("recipe owners can save custom tags; others cannot", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  try {
    const owner = await createVerifiedUser(baseUrl, "tagowner@example.com");
    const other = await createVerifiedUser(baseUrl, "tagother@example.com");
    const saved = store.saveImported("https://www.instagram.com/p/TAGS/", recipe, owner.user.id);
    const patch = (token, customTags) =>
      request(baseUrl, `/api/recipes/${saved.recipe.id}`, { method: "PATCH", token, body: { customTags } });

    const ok = await patch(owner.token, [" Weeknight ", "weeknight", "Kid  friendly", 7]);
    assert.equal(ok.status, 200);
    assert.deepEqual((await ok.json()).recipe.customTags, ["Weeknight", "Kid friendly"]);
    assert.equal((await patch(other.token, ["Nope"])).status, 403);
    assert.equal((await patch(owner.token, "Weeknight")).status, 400);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("new passwords need 8 characters; older, shorter ones still sign in (DESIGN.md 4.7.1)", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  const post = (path, body) => request(baseUrl, `/api/auth/${path}`, { method: "POST", body });
  try {
    const short = await post("register", { email: "new@example.com", password: "seven77" });
    assert.equal(short.status, 400);
    assert.equal((await short.json()).field, "password");

    store.createUser("old@example.com", "secret");
    store.verifyEmailCode("old@example.com", "123456");
    assert.equal((await post("login", { email: "old@example.com", password: "secret" })).status, 200);

    await post("forgot-password", { email: "old@example.com" });
    assert.equal((await post("reset-password", { email: "old@example.com", code: "123456", newPassword: "seven77" })).status, 400);
    assert.equal((await post("reset-password", { email: "old@example.com", code: "123456", newPassword: "eight888" })).status, 200);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("Profile changes the password only with the current one, and saves nothing on an error", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  try {
    const { token } = await createVerifiedUser(baseUrl, "cook@example.com");
    const save = (body) => request(baseUrl, "/api/auth/profile", { method: "PATCH", token, body });
    const login = (password) => request(baseUrl, "/api/auth/login", { method: "POST", body: { email: "cook@example.com", password } });

    const wrong = await save({ displayName: "Ana", currentPassword: "nope", newPassword: "another-one" });
    assert.equal(wrong.status, 403);
    assert.equal((await wrong.json()).field, "currentPassword");
    assert.equal(store.getUserByEmail("cook@example.com").displayName, null);
    assert.equal((await save({ newPassword: "another-one" })).status, 403);
    assert.equal((await save({ currentPassword: "secret12", newPassword: "short" })).status, 400);

    assert.equal((await save({ displayName: "Ana", currentPassword: "secret12", newPassword: "another-one" })).status, 200);
    assert.equal((await login("secret12")).status, 401);
    assert.equal((await login("another-one")).status, 200);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("a new email replaces the old one only once its code is entered", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  try {
    const { token } = await createVerifiedUser(baseUrl, "before@example.com");
    await createVerifiedUser(baseUrl, "taken@example.com");
    const save = (email) => request(baseUrl, "/api/auth/profile", { method: "PATCH", token, body: { email } });
    const confirm = (code) => request(baseUrl, "/api/auth/confirm-email-change", { method: "POST", token, body: { code } });
    const login = (email) => request(baseUrl, "/api/auth/login", { method: "POST", body: { email, password: "secret12" } });

    assert.equal((await confirm("123456")).status, 400);
    assert.equal((await save("taken@example.com")).status, 409);
    assert.equal((await (await save("before@example.com")).json()).pendingEmail, undefined);

    const saved = await (await save("After@example.com")).json();
    assert.equal(saved.pendingEmail, "after@example.com");
    assert.equal(saved.user.email, "before@example.com");
    assert.equal((await login("before@example.com")).status, 200);
    assert.equal((await login("after@example.com")).status, 401);

    // Five wrong tries use the code up; a new one starts over.
    for (let i = 0; i < 5; i += 1) assert.equal((await confirm("000000")).status, 400);
    assert.equal((await confirm("123456")).status, 400);
    assert.equal((await request(baseUrl, "/api/auth/resend-email-change", { method: "POST", token })).status, 200);

    const confirmed = await confirm("123456");
    assert.equal(confirmed.status, 200);
    const renewed = await confirmed.json();
    assert.equal(renewed.user.email, "after@example.com");
    assert.equal((await request(baseUrl, "/api/auth/me", { token: renewed.token })).status, 200);
    assert.equal((await login("before@example.com")).status, 401);
    assert.equal((await login("after@example.com")).status, 200);
    assert.equal((await confirm("123456")).status, 400);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("deleting an account needs the account password", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  try {
    const account = await createVerifiedUser(baseUrl, "leaving@example.com");
    const remove = (body) =>
      request(baseUrl, "/api/auth/delete-account", { method: "DELETE", token: account.token, body });
    assert.equal((await remove(undefined)).status, 403);
    assert.equal((await remove({ password: "wrong-one" })).status, 403);
    assert.equal((await request(baseUrl, "/api/auth/me", { token: account.token })).status, 200);
    assert.equal((await remove({ password: "secret12" })).status, 200);
    assert.notEqual((await request(baseUrl, "/api/auth/me", { token: account.token })).status, 200);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("the session tells the app whether the user is the site admin", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  try {
    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const member = await createVerifiedUser(baseUrl, "member@example.com");
    const me = async (token) => (await (await request(baseUrl, "/api/auth/me", { token })).json()).user;
    assert.equal((await me(admin.token)).isSiteAdmin, true);
    assert.equal((await me(member.token)).isSiteAdmin, false);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("imports from Facebook and TikTok links, sending the extractor the canonical link (DESIGN.md 4.5)", async () => {
  const { store, cleanup } = createTestStore();
  const seen = [];
  const { server, baseUrl } = await startServer(store, {
    extractRecipe: async (url) => {
      seen.push(url);
      return { ...recipe, title: `Recipe ${seen.length}`, ingredients: [{ amount: seen.length, unit: "g", name: `item ${seen.length}` }] };
    },
  });
  try {
    const user = await createVerifiedUser(baseUrl, "sources@example.com");
    const links = [
      ["https://www.tiktok.com/@some.cook/video/7300000000000000001?is_from_webapp=1", "https://www.tiktok.com/@some.cook/video/7300000000000000001"],
      ["https://www.facebook.com/somecook/videos/555/", "https://www.facebook.com/watch/?v=555"],
    ];
    for (const [pasted] of links) {
      const response = await request(baseUrl, "/api/recipes/import", { method: "POST", token: user.token, body: { url: pasted } });
      assert.equal(response.status, 202, pasted);
    }
    await waitForJobs(store, 2);
    assert.deepEqual(seen.sort(), links.map(([, canonical]) => canonical).sort());

    // The same Facebook video linked another way is already saved.
    const again = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.facebook.com/watch?v=555" },
    });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).reason, "source");

    const unsupported = await request(baseUrl, "/api/recipes/import", {
      method: "POST",
      token: user.token,
      body: { url: "https://www.youtube.com/watch?v=abc" },
    });
    assert.equal(unsupported.status, 400);
    assert.match((await unsupported.json()).error, /Instagram, Facebook or TikTok/);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("You › Language is saved on the account, and only en, pt-BR or null are kept", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  try {
    const { token } = await createVerifiedUser(baseUrl, "lang@example.com");
    const me = async () => (await (await request(baseUrl, "/api/auth/me", { token })).json()).user;
    assert.equal((await me()).language, null);

    let response = await request(baseUrl, "/api/auth/profile", { method: "PATCH", token, body: { language: "pt-BR" } });
    assert.equal((await response.json()).user.language, "pt-BR");
    assert.equal((await me()).language, "pt-BR");

    await request(baseUrl, "/api/auth/profile", { method: "PATCH", token, body: { language: "fr" } });
    assert.equal((await me()).language, "pt-BR", "an unsupported language is ignored");

    response = await request(baseUrl, "/api/auth/profile", { method: "PATCH", token, body: { displayName: "Ana" } });
    const user = (await response.json()).user;
    assert.equal(user.displayName, "Ana");
    assert.equal(user.language, "pt-BR", "changing the name keeps the language");

    await request(baseUrl, "/api/auth/profile", { method: "PATCH", token, body: { language: null } });
    assert.equal((await me()).language, null);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("editing a recipe's text retranslates it in the background", async () => {
  const { store, cleanup } = createTestStore();
  const asked = [];
  const translateRecipe = async (recipe) => {
    asked.push(recipe.title);
    return {
      originalLang: "en",
      translations: {
        "pt-BR": {
          title: `PT ${recipe.title}`,
          description: "",
          ingredients: recipe.ingredients.map((item) => `pt ${item.name}`),
          steps: recipe.steps.map((step) => `pt ${step}`),
        },
      },
    };
  };
  const { server, baseUrl } = await startServer(store, { translateRecipe });
  try {
    const { token, user } = await createVerifiedUser(baseUrl, "editor@example.com");
    const { recipe } = store.saveImported(null, {
      title: "Toast", description: "", category: "Breakfast", cuisine: "", mealTypes: [], dietTags: [], customTags: [],
      allergenTags: [], prepTimeMinutes: 5, basePortions: 1, emoji: "🍞", color: "lemon",
      ingredients: [{ amount: 1, unit: "slice", name: "bread", nutrition: { calories: null, protein: null, carbs: null, fat: null } }],
      steps: ["Toast the bread."], totals: null,
    }, user.id);

    // A change that isn't text doesn't ask for translations.
    await request(baseUrl, `/api/recipes/${recipe.id}`, { method: "PATCH", token, body: { cuisine: "British" } });
    assert.deepEqual(asked, []);

    const response = await request(baseUrl, `/api/recipes/${recipe.id}`, { method: "PATCH", token, body: { title: "Buttered toast" } });
    assert.equal(response.status, 200);
    for (let attempt = 0; attempt < 100 && !store.getRecipe(recipe.id, user.id).translations["pt-BR"]; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(asked, ["Buttered toast"]);
    const saved = store.getRecipe(recipe.id, user.id);
    assert.equal(saved.originalLang, "en");
    assert.equal(saved.translations["pt-BR"].title, "PT Buttered toast");
    assert.deepEqual(saved.translations["pt-BR"].steps, ["pt Toast the bread."]);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("a failed typed recipe shows its text to its owner and the admin only", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  try {
    const owner = await createVerifiedUser(baseUrl, "details-owner@example.com");
    const other = await createVerifiedUser(baseUrl, "details-other@example.com");
    const admin = await createVerifiedUser(baseUrl, ADMIN_EMAIL);
    const text = "two eggs\nand not much else";
    const job = store.createTextJob(text, owner.user.id);
    store.updateExtractionJob(job.id, { status: "failed", errorMessage: "Extraction failed: That text doesn't look like a complete recipe." });

    const seenBy = async (token) =>
      (await (await request(baseUrl, "/api/recipes/import/queue", { token })).json()).jobs.find((item) => item.id === job.id);
    assert.equal((await seenBy(owner.token)).sourceText, text);
    const forAdmin = await seenBy(admin.token);
    assert.equal(forAdmin.sourceText, text);
    assert.equal(forAdmin.isMine, false);
    const forOther = await seenBy(other.token);
    assert.equal(forOther.sourceText, null);
    assert.equal(forOther.textPreview, null);

    const logs = `/api/telemetry/extraction/${job.id}/logs`;
    assert.equal((await (await request(baseUrl, logs, { token: admin.token })).json()).sourceText, text);
    assert.equal((await request(baseUrl, logs, { token: owner.token })).status, 403);
  } finally {
    await stopServer(server);
    cleanup();
  }
});

test("dismissing a failed import hides it for that person only, until it fails again", async () => {
  const { store, cleanup } = createTestStore();
  const { server, baseUrl } = await startServer(store);
  try {
    const cook = await createVerifiedUser(baseUrl, "dismiss-a@example.com");
    const other = await createVerifiedUser(baseUrl, "dismiss-b@example.com");
    const url = "https://www.instagram.com/p/DISMISS/";
    const fail = () => {
      const job = store.createExtractionJob(url, cook.user.id);
      store.updateExtractionJob(job.id, { status: "failed", stage: "failed" });
      return job.id;
    };
    const failures = async (token) =>
      (await (await request(baseUrl, "/api/recipes/import/queue", { token })).json()).jobs.map((job) => job.id);
    const dismiss = (id, token) => request(baseUrl, `/api/recipes/import/dismiss/${id}`, { method: "POST", token });

    fail();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const latest = fail();
    assert.equal((await dismiss(latest)).status, 401);
    assert.equal((await dismiss("missing", cook.token)).status, 404);
    assert.equal((await dismiss(latest, cook.token)).status, 200);
    assert.equal((await dismiss(latest, cook.token)).status, 200);
    // The older failure of the same link doesn't take its place.
    assert.deepEqual(await failures(cook.token), []);
    assert.deepEqual(await failures(other.token), [latest]);

    await new Promise((resolve) => setTimeout(resolve, 5));
    const again = fail();
    assert.deepEqual(await failures(cook.token), [again]);
    const waiting = store.createExtractionJob("https://www.instagram.com/p/WAITING/", cook.user.id);
    assert.equal((await dismiss(waiting.id, cook.token)).status, 409);
  } finally {
    await stopServer(server);
    cleanup();
  }
});
