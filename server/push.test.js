import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "./index.js";
import { createRecipeStore } from "./recipe-store.js";

const KEYS = { publicKey: "BPublicKeyForTests", privateKey: "private-key-for-tests" };
const deviceA = { endpoint: "https://push.example.test/a", keys: { p256dh: "p256dh-a", auth: "auth-a" } };
const deviceB = { endpoint: "https://push.example.test/b", keys: { p256dh: "p256dh-b", auth: "auth-b" } };

async function setup(pushSender) {
  const directory = mkdtempSync(join(tmpdir(), "recipetor-push-"));
  const store = createRecipeStore(join(directory, "recipes.sqlite"), {
    generateCode: () => "123456",
    emailSender: async () => true,
    pushSender,
    vapidKeys: KEYS,
  });
  const distDir = join(directory, "dist");
  mkdirSync(distDir, { recursive: true });
  writeFileSync(join(distDir, "index.html"), "<!doctype html><html><head><title>Recipetor</title></head><body></body></html>");
  const server = createServer({ store, distDir, mediaDir: join(directory, "media"), extractorAvailable: () => true });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { method = "GET", body, token } = {}) =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Origin: baseUrl,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const user = async (email) => {
    await call("/api/auth/register", { method: "POST", body: { email, password: "secret12" } });
    await call("/api/auth/verify-email", { method: "POST", body: { email, code: "123456" } });
    return (await call("/api/auth/login", { method: "POST", body: { email, password: "secret12" } })).json();
  };
  return {
    call,
    user,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      store.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

test("a join request pushes to the class admin's devices, and opens the class (DESIGN.md 5.6)", async () => {
  const sent = [];
  const app = await setup(async (subscription, payload) => {
    sent.push({ endpoint: subscription.endpoint, message: JSON.parse(payload) });
    return 201;
  });
  try {
    const key = await (await app.call("/api/push")).json();
    assert.deepEqual(key, { enabled: true, publicKey: KEYS.publicKey });

    const admin = await app.user("teacher@example.com");
    const parent = await app.user("parent@example.com");
    const subscribed = await app.call("/api/push/subscription", { method: "POST", token: admin.token, body: { subscription: deviceA } });
    assert.equal(subscribed.status, 200);

    const created = await (await app.call("/api/classes", { method: "POST", token: admin.token, body: { name: "Thursday Club" } })).json();
    const detail = await (await app.call(`/api/classes/${created.class.id}`, { token: admin.token })).json();
    assert.equal(sent.length, 0, "creating your own class does not push");

    await app.call("/api/classes/join", { method: "POST", token: parent.token, body: { code: detail.class.joinCode, children: ["Mia"] } });
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].endpoint, deviceA.endpoint);
    assert.equal(sent[0].message.title, "New request to join Thursday Club");
    assert.match(sent[0].message.body, /asked to join Thursday Club\.$/);
    assert.doesNotMatch(sent[0].message.body, /</, "plain text, no HTML");
    assert.equal(sent[0].message.url, `/classes/${created.class.id}`);
    assert.equal(sent[0].message.badge, 2, "the icon badge is the unread count");
  } finally {
    await app.close();
  }
});

test("subscriptions need a session and an https push service; gone devices are forgotten", async () => {
  const sent = [];
  const app = await setup(async (subscription) => {
    sent.push(subscription.endpoint);
    if (subscription.endpoint === deviceB.endpoint) throw Object.assign(new Error("Gone"), { statusCode: 410 });
    return 201;
  });
  try {
    const parent = await app.user("parent@example.com");
    const admin = await app.user("teacher@example.com");
    assert.equal((await app.call("/api/push/subscription", { method: "POST", body: { subscription: deviceA } })).status, 401);
    for (const endpoint of ["http://push.example.test/x", "https://push.example.test:8443/x", "not a url"]) {
      const bad = await app.call("/api/push/subscription", {
        method: "POST",
        token: parent.token,
        body: { subscription: { ...deviceA, endpoint } },
      });
      assert.equal(bad.status, 400, endpoint);
    }
    await app.call("/api/push/subscription", { method: "POST", token: parent.token, body: { subscription: deviceA } });
    await app.call("/api/push/subscription", { method: "POST", token: parent.token, body: { subscription: deviceB } });

    const created = await (await app.call("/api/classes", { method: "POST", token: admin.token, body: { name: "Club" } })).json();
    const detail = await (await app.call(`/api/classes/${created.class.id}`, { token: admin.token })).json();
    await app.call("/api/classes/join", { method: "POST", token: parent.token, body: { code: detail.class.joinCode, children: ["Mia"] } });
    const requests = await (await app.call(`/api/classes/${created.class.id}/requests`, { token: admin.token })).json();
    await app.call(`/api/classes/${created.class.id}/requests/${requests.requests[0].id}`, {
      method: "POST",
      token: admin.token,
      body: { decision: "approve" },
    });
    await settle();
    assert.deepEqual(sent.sort(), [deviceA.endpoint, deviceB.endpoint]);

    // Device B answered 410, so the next push only goes to A. Turning A off leaves nothing.
    sent.length = 0;
    await app.call(`/api/classes/${created.class.id}/members/${requests.requests[0].id}/admin`, { method: "POST", token: admin.token });
    await settle();
    assert.deepEqual(sent, [deviceA.endpoint]);
    await app.call("/api/push/subscription", { method: "DELETE", token: parent.token, body: { endpoint: deviceA.endpoint } });
    sent.length = 0;
    await app.call(`/api/classes/${created.class.id}/members/${requests.requests[0].id}`, { method: "DELETE", token: admin.token });
    await settle();
    assert.deepEqual(sent, []);
  } finally {
    await app.close();
  }
});
