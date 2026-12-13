import assert from "node:assert/strict";
import test from "node:test";
import { canonicalImportUrl, checkImportLink } from "./import-link.js";

test("Facebook links reduce to one form per video, reel, share link or post (DESIGN.md 4.5)", () => {
  assert.equal(canonicalImportUrl("https://www.facebook.com/reel/1234567890/?s=fb_shorts"), "https://www.facebook.com/reel/1234567890/");
  assert.equal(canonicalImportUrl("https://m.facebook.com/reels/1234567890"), "https://www.facebook.com/reel/1234567890/");
  // One video id, however it is linked.
  const watch = "https://www.facebook.com/watch/?v=555";
  assert.equal(canonicalImportUrl("https://www.facebook.com/watch/?v=555&ref=sharing"), watch);
  assert.equal(canonicalImportUrl("https://www.facebook.com/watch?v=555"), watch);
  assert.equal(canonicalImportUrl("https://www.facebook.com/somecook/videos/555/"), watch);
  assert.equal(canonicalImportUrl("https://web.facebook.com/somecook/videos/pasta-night/555/"), watch);
  assert.equal(canonicalImportUrl("https://fb.watch/aBc_12/?mibextid=x"), "https://fb.watch/aBc_12/");
  assert.equal(canonicalImportUrl("https://www.facebook.com/share/v/1XyZ/"), "https://www.facebook.com/share/v/1XyZ/");
  assert.equal(canonicalImportUrl("https://www.facebook.com/share/p/1XyZ"), "https://www.facebook.com/share/p/1XyZ/");
  assert.equal(canonicalImportUrl("https://www.facebook.com/some.cook/posts/pfbid02abc"), "https://www.facebook.com/some.cook/posts/pfbid02abc/");
  for (const bad of [
    "https://www.facebook.com/somecook",
    "https://www.facebook.com/watch/?v=abc",
    "https://www.facebook.com/groups/123/",
    "https://www.facebook.com/marketplace/item/1/",
  ]) {
    assert.equal(canonicalImportUrl(bad), null, bad);
  }
});

test("TikTok links: videos, photo posts and the short share links", () => {
  assert.equal(
    canonicalImportUrl("https://www.tiktok.com/@some.cook/video/7300000000000000000?is_from_webapp=1"),
    "https://www.tiktok.com/@some.cook/video/7300000000000000000",
  );
  assert.equal(canonicalImportUrl("https://m.tiktok.com/@cook/photo/7300"), "https://www.tiktok.com/@cook/photo/7300");
  assert.equal(canonicalImportUrl("https://vm.tiktok.com/ZMabc123/"), "https://vm.tiktok.com/ZMabc123/");
  assert.equal(canonicalImportUrl("https://vt.tiktok.com/ZSxyz"), "https://vt.tiktok.com/ZSxyz/");
  assert.equal(canonicalImportUrl("https://www.tiktok.com/t/ZTabc/"), "https://www.tiktok.com/t/ZTabc/");
  assert.equal(canonicalImportUrl("https://www.tiktok.com/@cook"), null);
  assert.equal(canonicalImportUrl("https://www.tiktok.com/tag/pasta"), null);
});

test("the server check stays strict: https only, no port, no look-alike hosts", () => {
  assert.equal(canonicalImportUrl("http://www.tiktok.com/@cook/video/1"), null);
  assert.equal(canonicalImportUrl("https://www.facebook.com:8443/reel/1/"), null);
  assert.equal(canonicalImportUrl("https://facebook.com.evil.test/reel/1/"), null);
  assert.equal(canonicalImportUrl("https://notfacebook.com/reel/1/"), null);
  assert.equal(canonicalImportUrl("https://www.youtube.com/watch?v=abc"), null);
  assert.equal(canonicalImportUrl(42), null);
  assert.equal(canonicalImportUrl(`https://www.tiktok.com/@a/video/${"1".repeat(2100)}`), null);
});

test("the app check is lenient about how phones paste links", () => {
  assert.deepEqual(checkImportLink("http://www.tiktok.com/@cook/video/1"), { url: "https://www.tiktok.com/@cook/video/1" });
  assert.deepEqual(checkImportLink("Recipe here 👉 facebook.com/reel/99 so good"), { url: "https://www.facebook.com/reel/99/" });
  assert.match(checkImportLink("https://www.youtube.com/watch?v=abc").error, /Instagram, Facebook or TikTok/);
  assert.ok("error" in checkImportLink(""));
});

test("Instagram share links are accepted, and aren't mistaken for an account called share", () => {
  assert.equal(canonicalImportUrl("https://www.instagram.com/share/BAZMRvdFIR"), "https://www.instagram.com/share/BAZMRvdFIR/");
  assert.equal(canonicalImportUrl("https://instagram.com/share/reel/BAZMRvdFIR/?igsh=x"), "https://www.instagram.com/share/reel/BAZMRvdFIR/");
  assert.equal(canonicalImportUrl("https://www.instagram.com/share/p/BAZMRvdFIR"), "https://www.instagram.com/share/p/BAZMRvdFIR/");
  assert.equal(canonicalImportUrl("https://www.instagram.com/share/reel/"), null);
  assert.equal(canonicalImportUrl("https://www.instagram.com/share/"), null);
  assert.deepEqual(checkImportLink("Look: instagram.com/share/BAZMRvdFIR"), { url: "https://www.instagram.com/share/BAZMRvdFIR/" });
});
