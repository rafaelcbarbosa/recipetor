import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHttpExtractor, isHttpExtractorAvailable, normalizeRecipeText, translateRecipeText } from "./http-extractor.js";

const recipe = {
  title: "Remote recipe",
  description: "A test.",
  category: "Dinner",
  cuisine: "Italian",
  mealTypes: ["Dinner"],
  dietTags: [],
  prepTimeMinutes: 10,
  basePortions: 2,
  ingredients: [
    { amount: 100, unit: "g", name: "test ingredient", nutrition: { calories: 50, protein: 1, carbs: 2, fat: 3 } },
  ],
  instructions: ["Do the thing."],
  totals: { calories: 25, protein: 0.5, carbs: 1, fat: 1.5 },
};

function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(value));
}

async function startMock(handler) {
  const server = createServer(handler);
  await new Promise((resolvePromise) => server.listen(0, "127.0.0.1", resolvePromise));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test("polls a remote job, reports progress, and stores the thumbnail", async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "recipetor-http-media-"));
  let polls = 0;
  let postedBody = null;
  let postedToken = null;
  const { server, baseUrl } = await startMock((request, response) => {
    if (request.url === "/healthz") {
      return sendJson(response, 200, { status: "ok", token_configured: true });
    }
    if (request.url === "/jobs" && request.method === "POST") {
      postedToken = request.headers["x-api-token"];
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        postedBody = JSON.parse(body);
        sendJson(response, 202, { job_id: "job-1" });
      });
      return;
    }
    if (request.url === "/jobs/job-1") {
      polls += 1;
      if (polls === 1) {
        return sendJson(response, 200, {
          job_id: "job-1",
          status: "processing",
          stage: "fetching",
          progress: 14,
          label: "Fetching post metadata (yt-dlp)",
          recipe: null,
          error: null,
          thumbnail_id: null,
        });
      }
      return sendJson(response, 200, {
        job_id: "job-1",
        status: "done",
        stage: "completed",
        progress: 100,
        label: null,
        recipe,
        error: null,
        thumbnail_id: "thumb-1",
        logs: "[extract] fetched post\n[extract] saved recipe",
      });
    }
    if (request.url === "/thumbnails/thumb-1.jpg") {
      response.writeHead(200, { "Content-Type": "image/jpeg" });
      response.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return;
    }
    sendJson(response, 404, { detail: "not found" });
  });

  try {
    const extract = createHttpExtractor({
      baseUrl,
      token: "secret",
      mediaDir,
      pollIntervalMs: 10,
      timeoutMs: 5000,
    });
    const progress = [];
    const result = await extract("https://www.instagram.com/p/REMOTE/", {
      onProgress: (event) => progress.push(event),
    });

    assert.equal(result.title, "Remote recipe");
    assert.equal(result.imageUrl, "/media/thumb-1.jpg");
    assert.equal(result.extractorLogs, "[extract] fetched post\n[extract] saved recipe");
    assert.deepEqual(postedBody, {
      url: "https://www.instagram.com/p/REMOTE/",
      compute_nutrition: true,
    });
    assert.equal(postedToken, "secret");
    assert.deepEqual(progress, [
      { stage: "fetching", progress: 14, label: "Fetching post metadata (yt-dlp)" },
    ]);
    assert.ok(existsSync(join(mediaDir, "thumb-1.jpg")));
    assert.deepEqual([...readFileSync(join(mediaDir, "thumb-1.jpg"))], [0xff, 0xd8, 0xff, 0xd9]);
    assert.equal(await isHttpExtractorAvailable({ baseUrl, token: "secret" }), true);
  } finally {
    await new Promise((resolvePromise) => server.close(resolvePromise));
    rmSync(mediaDir, { recursive: true, force: true });
  }
});

test("maps remote job errors to friendly messages", async () => {
  const { server, baseUrl } = await startMock((request, response) => {
    if (request.url === "/jobs" && request.method === "POST") {
      request.resume();
      request.on("end", () => sendJson(response, 202, { job_id: "job-2" }));
      return;
    }
    if (request.url === "/jobs/job-2") {
      return sendJson(response, 200, {
        job_id: "job-2",
        status: "error",
        stage: "failed",
        progress: 100,
        label: null,
        recipe: null,
        error: "It is only a teaser.",
        error_code: "NO_RECIPE",
        thumbnail_id: null,
      });
    }
    sendJson(response, 404, { detail: "not found" });
  });

  try {
    const extract = createHttpExtractor({
      baseUrl,
      token: "secret",
      mediaDir: join(tmpdir(), "unused"),
      pollIntervalMs: 10,
      timeoutMs: 5000,
    });
    await assert.rejects(
      () => extract("https://www.instagram.com/p/TEASER/"),
      /No complete recipe found in this post/,
    );
  } finally {
    await new Promise((resolvePromise) => server.close(resolvePromise));
  }
});

test("reports remote extractor availability", async () => {
  const { server, baseUrl } = await startMock((request, response) => {
    if (request.url === "/healthz") {
      return sendJson(response, 200, { status: "ok", token_configured: true });
    }
    sendJson(response, 404, {});
  });

  try {
    assert.equal(await isHttpExtractorAvailable({ baseUrl, token: "secret" }), true);
  } finally {
    await new Promise((resolvePromise) => server.close(resolvePromise));
  }

  assert.equal(await isHttpExtractorAvailable({ baseUrl: "http://127.0.0.1:1", token: "secret" }), false);
});

test("keeps the thumbnail when a remote job fails", async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "recipetor-http-fail-media-"));
  const { server, baseUrl } = await startMock((request, response) => {
    if (request.url === "/jobs" && request.method === "POST") {
      request.resume();
      request.on("end", () => sendJson(response, 202, { job_id: "job-fail" }));
      return;
    }
    if (request.url === "/jobs/job-fail") {
      return sendJson(response, 200, {
        job_id: "job-fail",
        status: "error",
        stage: "failed",
        progress: 100,
        label: null,
        recipe: null,
        error: "It is only a teaser.",
        error_code: "NO_RECIPE",
        thumbnail_id: "fail-thumb",
        logs: "[extract] no recipe found",
      });
    }
    if (request.url === "/thumbnails/fail-thumb.jpg") {
      response.writeHead(200, { "Content-Type": "image/jpeg" });
      response.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return;
    }
    sendJson(response, 404, { detail: "not found" });
  });

  try {
    const extract = createHttpExtractor({
      baseUrl,
      token: "secret",
      mediaDir,
      pollIntervalMs: 10,
      timeoutMs: 5000,
    });

    let failure;
    try {
      await extract("https://www.instagram.com/p/FAIL/");
    } catch (error) {
      failure = error;
    }

    assert.ok(failure);
    assert.match(failure.message, /No complete recipe found in this post/);
    assert.equal(failure.thumbnailUrl, "/media/fail-thumb.jpg");
    assert.equal(failure.logs, "[extract] no recipe found");
    assert.ok(existsSync(join(mediaDir, "fail-thumb.jpg")));
  } finally {
    await new Promise((resolvePromise) => server.close(resolvePromise));
    rmSync(mediaDir, { recursive: true, force: true });
  }
});

test("normalizeRecipeText posts to /normalize and validates the recipe", async () => {
  let body = null;
  let token = null;
  const { server, baseUrl } = await startMock((request, response) => {
    if (request.url === "/normalize" && request.method === "POST") {
      token = request.headers["x-api-token"];
      let raw = "";
      request.on("data", (chunk) => {
        raw += chunk;
      });
      request.on("end", () => {
        body = JSON.parse(raw);
        sendJson(response, 200, { recipe });
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });

  try {
    const recipe = await normalizeRecipeText("Ingredients: flour", {
      baseUrl,
      token: "secret-token",
      computeNutrition: true,
    });
    assert.equal(recipe.title, "Remote recipe");
    assert.equal(token, "secret-token");
    assert.equal(body.compute_nutrition, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("normalizeRecipeText maps NO_RECIPE and offline errors", async () => {
  const { server, baseUrl } = await startMock((request, response) => {
    sendJson(response, 422, {
      error: "no recipe",
      error_code: "NO_RECIPE",
    });
  });

  try {
    await assert.rejects(
      () => normalizeRecipeText("nonsense", { baseUrl, token: "t" }),
      /complete recipe/,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  await assert.rejects(
    () => normalizeRecipeText("text", { baseUrl: "http://127.0.0.1:9", token: "t" }),
    /unavailable/,
  );
});

test("asks /translate for a saved recipe's language and keeps only complete translations", async () => {
  let posted = null;
  const { server, baseUrl } = await startMock(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    posted = { url: request.url, token: request.headers["x-api-token"], body: JSON.parse(body) };
    sendJson(response, 200, {
      language: "pt",
      translations: {
        en: { title: "Cheese bread", description: "", ingredients: ["starch", "eggs"], instructions: ["Mix.", "Bake."] },
        "pt-BR": { title: "Pão de queijo", description: "", ingredients: ["polvilho", "ovos"], instructions: ["Misture.", "Asse."] },
      },
    });
  });
  try {
    const result = await translateRecipeText(
      { title: "Pão de queijo", description: "", ingredients: [{ name: "polvilho" }, { name: "ovos" }], steps: ["Misture.", "Asse."] },
      { baseUrl, token: "secret" },
    );
    assert.equal(posted.url, "/translate");
    assert.equal(posted.token, "secret");
    assert.deepEqual(posted.body.ingredients, ["polvilho", "ovos"]);
    assert.equal(result.originalLang, "pt-BR");
    assert.deepEqual(Object.keys(result.translations), ["en"]);
    assert.deepEqual(result.translations.en.steps, ["Mix.", "Bake."]);
  } finally {
    server.close();
  }
});

test("normalizeRecipeText passes on why the extractor failed (FastAPI puts it in detail)", async () => {
  const server = createServer((request, response) => {
    request.resume();
    response.writeHead(500, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ detail: "LLM HTTP 503: overloaded" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await assert.rejects(
      () => normalizeRecipeText("text", { baseUrl: `http://127.0.0.1:${server.address().port}`, token: "t" }),
      /LLM HTTP 503: overloaded/,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
