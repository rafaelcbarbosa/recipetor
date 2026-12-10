import assert from "node:assert/strict";
import test from "node:test";
import { buildLabelText, buildStatus } from "./latestCommit.ts";

const LATEST = "d1d78557a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5";

test("the running build is the latest pushed commit: a checkmark before the id", () => {
  const status = buildStatus("d1d7855", LATEST);
  assert.equal(status.state, "latest");
  assert.equal(buildLabelText(status), "✓ d1d7855");
});

test("a newer commit is pushed: new > current, both as short as the running id", () => {
  const status = buildStatus("34022ce", LATEST);
  assert.equal(status.state, "behind");
  assert.equal(buildLabelText(status), "d1d7855 > 34022ce");
  assert.equal(buildLabelText(buildStatus("34022ce2", LATEST)), "d1d78557 > 34022ce2");
});

test("without an answer from GitHub, or with a dev build, only the id shows", () => {
  assert.equal(buildLabelText(buildStatus("34022ce", null)), "34022ce");
  assert.equal(buildLabelText(buildStatus("unknown", LATEST)), "unknown");
  assert.equal(buildLabelText(buildStatus("34022ce", "not a sha")), "34022ce");
});
