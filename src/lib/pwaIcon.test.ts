import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { pwaIconLinks } from "./pwaIcon.ts";

test("dark mode points the manifest and the iPhone icon at the dark versions (DESIGN.md 2.7)", () => {
  for (const dark of [false, true]) {
    const links = pwaIconLinks(dark);
    assert.equal(links.manifest.includes("dark"), dark);
    assert.equal(links.appleIcon.includes("dark"), dark);
    assert.ok(existsSync(`public${links.manifest}`));
    assert.ok(existsSync(`public${links.appleIcon}`));
  }
  const manifest = JSON.parse(readFileSync("public/manifest-dark.webmanifest", "utf8"));
  for (const icon of manifest.icons) assert.ok(existsSync(`public${icon.src}`), icon.src);
  assert.ok(manifest.icons.some((icon: { purpose: string; src: string }) => icon.purpose === "maskable" && icon.src.includes("dark")));
  assert.ok(manifest.share_target, "the dark manifest keeps the share target");
});
