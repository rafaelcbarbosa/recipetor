import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPending,
  pendingFor,
  readPending,
  shouldQueue,
  withChange,
  withoutChange,
  writePending,
  type PendingState,
} from "./offlineFavorites.ts";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    size: () => data.size,
  };
}

test("offline favorites keep only the last choice per recipe (DESIGN.md 5.4)", () => {
  let state: PendingState = { userId: null, items: {} };
  state = withChange(state, "u1", "r1", true);
  state = withChange(state, "u1", "r1", false);
  state = withChange(state, "u1", "r2", true);
  assert.deepEqual(state, { userId: "u1", items: { r1: false, r2: true } });
});

test("offline favorites belong to one account", () => {
  let state = withChange({ userId: null, items: {} }, "u1", "r1", true);
  assert.deepEqual(pendingFor(state, "u2"), {});
  assert.deepEqual(pendingFor(state, null), {});
  state = withChange(state, "u2", "r9", true);
  assert.deepEqual(state, { userId: "u2", items: { r9: true } });
});

test("a sent change is dropped unless a newer choice replaced it", () => {
  const state = withChange({ userId: null, items: {} }, "u1", "r1", true);
  assert.deepEqual(withoutChange(state, "r1", true).items, {});
  assert.deepEqual(withoutChange(state, "r1", false).items, { r1: true });
  assert.deepEqual(withoutChange(state, "r1").items, {});
  assert.equal(withoutChange(state, "missing"), state);
});

test("queued changes are applied over the server's favorites", () => {
  assert.deepEqual(applyPending(["a", "b"], { b: false, c: true }).sort(), ["a", "c"]);
});

test("pending favorites are stored and cleared on the device", () => {
  const store = memoryStorage();
  writePending(withChange({ userId: null, items: {} }, "u1", "r1", true), store);
  assert.deepEqual(readPending(store), { userId: "u1", items: { r1: true } });
  writePending({ userId: "u1", items: {} }, store);
  assert.equal(store.size(), 0);
  store.setItem("recipetor_pending_favorites", "{broken");
  assert.deepEqual(readPending(store), { userId: null, items: {} });
});

test("only a missing connection or a server outage queues a favorite", () => {
  assert.equal(shouldQueue({ networkError: true }), true);
  assert.equal(shouldQueue({ status: 503 }), true);
  assert.equal(shouldQueue({ status: 404 }), false);
  assert.equal(shouldQueue({ status: 200 }), false);
});
