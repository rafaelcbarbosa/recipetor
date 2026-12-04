import assert from "node:assert/strict";
import test from "node:test";
import { FADE_IN, fadeOpacity } from "./statusFade.ts";

test("the status-bar fade is invisible at the top and fades in as the page scrolls (DESIGN.md 3.2)", () => {
  assert.equal(fadeOpacity(0), 0);
  assert.equal(fadeOpacity(FADE_IN / 2), 0.5);
  assert.equal(fadeOpacity(FADE_IN), 1);
  assert.equal(fadeOpacity(500), 1);
  assert.equal(fadeOpacity(-40), 0);
  // After a hero image: nothing until the image has scrolled past.
  assert.equal(fadeOpacity(300, 300), 0);
  assert.equal(fadeOpacity(300 + FADE_IN, 300), 1);
});
