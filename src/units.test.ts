import assert from "node:assert/strict";
import test from "node:test";
import { displayAmount } from "./units.ts";

test("as written when no system is chosen", () => {
  assert.deepEqual(displayAmount(200, "g", null), { amount: 200, unit: "g" });
});

test("US shows metric weights and volumes in US units", () => {
  assert.deepEqual(displayAmount(200, "g", "us"), { amount: 7, unit: "oz" });
  assert.deepEqual(displayAmount(1, "kg", "us"), { amount: 2.25, unit: "lb" });
  assert.deepEqual(displayAmount(5, "ml", "us"), { amount: 1, unit: "tsp" });
  assert.deepEqual(displayAmount(30, "ml", "us"), { amount: 2, unit: "tbsp" });
  assert.deepEqual(displayAmount(250, "ml", "us"), { amount: 1, unit: "cup" });
  assert.deepEqual(displayAmount(2, "cups", "us"), { amount: 2, unit: "cups" });
});

test("International shows US weights and volumes in metric, keeps spoons", () => {
  assert.deepEqual(displayAmount(1, "lb", "metric"), { amount: 455, unit: "g" });
  assert.deepEqual(displayAmount(1, "cup", "metric"), { amount: 235, unit: "ml" });
  assert.deepEqual(displayAmount(5, "cup", "metric"), { amount: 1.18, unit: "l" });
  assert.deepEqual(displayAmount(1, "tbsp", "metric"), { amount: 1, unit: "tbsp" });
  assert.deepEqual(displayAmount(3, "lbs", "metric"), { amount: 1.36, unit: "kg" });
});

test("counts, unknown units and missing amounts stay as written", () => {
  assert.deepEqual(displayAmount(2, "clove", "metric"), { amount: 2, unit: "clove" });
  assert.deepEqual(displayAmount(1, "handful", "us"), { amount: 1, unit: "handful" });
  assert.deepEqual(displayAmount(null, "g", "us"), { amount: null, unit: "g" });
});
