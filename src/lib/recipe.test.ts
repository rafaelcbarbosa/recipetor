import assert from "node:assert/strict";
import test from "node:test";
import { shortDate, videoSourceLabel } from "./recipe.ts";

test("Original videos name where each link lives and what it is (DESIGN.md 4.2.1)", () => {
  assert.equal(videoSourceLabel("https://www.instagram.com/reel/ABC/"), "Instagram reel");
  assert.equal(videoSourceLabel("https://www.instagram.com/p/ABC/"), "Instagram post");
  assert.equal(videoSourceLabel("https://www.instagram.com/tv/ABC/"), "Instagram video");
  assert.equal(videoSourceLabel("https://www.facebook.com/reel/123"), "Facebook reel");
  assert.equal(videoSourceLabel("https://m.facebook.com/someone/videos/123/"), "Facebook video");
  assert.equal(videoSourceLabel("https://fb.watch/abc/"), "Facebook video");
  assert.equal(videoSourceLabel("https://www.tiktok.com/@cook/video/1"), "TikTok video");
  assert.equal(videoSourceLabel("https://youtube.com/shorts/xyz"), "YouTube short");
  assert.equal(videoSourceLabel("https://youtu.be/xyz"), "YouTube video");
  assert.equal(videoSourceLabel("https://example.com/v/1"), "Video");
  assert.equal(videoSourceLabel("not a link"), "Video");
});

test("added dates are short, with the year only when it isn't this year", () => {
  const today = new Date("2026-12-05T12:00:00Z");
  assert.doesNotMatch(shortDate("2026-11-12T12:00:00Z", today), /2026/);
  assert.match(shortDate("2025-11-12T12:00:00Z", today), /2025/);
  assert.equal(shortDate(null, today), "");
  assert.equal(shortDate("garbage", today), "");
});

test("Added by names everyone, then a count (DESIGN.md 4.2)", async () => {
  const { addedByLine } = await import("./recipe.ts");
  const { t } = await import("./i18n.ts");
  const line = (names: string[]) => addedByLine({ addedByNames: names });
  assert.equal(line([]), null);
  assert.equal(line(["Coxinha"]), t("recipe.addedByNames", { count: 1, first: "Coxinha", second: "", others: 0 }));
  assert.match(line(["Coxinha", "Maya"]) ?? "", /Coxinha.*Maya/);
  assert.equal(
    t("recipe.addedByNames", { count: 3, first: "Coxinha", second: "Maya", others: 1 }, "en"),
    "Added by Coxinha, Maya and 1 more",
  );
  assert.equal(
    t("recipe.addedByNames", { count: 2, first: "você", second: "Maya", others: 0 }, "pt-BR"),
    "Adicionada por você e Maya",
  );
  assert.equal(addedByLine({ addedBy: "Ana" }), t("recipe.addedByNames", { count: 1, first: "Ana", second: "", others: 0 }));
});
