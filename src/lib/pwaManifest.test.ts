import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { splashScreens } from "../../scripts/pwa-splash.mjs";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const light = read("public/manifest.webmanifest");
const dark = read("public/manifest-dark.webmanifest");

test("the light and dark manifests differ only in colors and icons (DESIGN.md 2.7, 5.1)", () => {
  const strip = ({ background_color, theme_color, icons, ...rest }: Record<string, unknown>) => {
    void background_color;
    void theme_color;
    void icons;
    return rest;
  };
  assert.deepEqual(strip(dark), strip(light));
});

test("the manifest lets tablets turn and keeps one identity (DESIGN.md 5.1)", () => {
  assert.equal(light.orientation, undefined, "no orientation lock: iPad and Android tablets use the wide layout sideways");
  assert.equal(light.id, "/");
  assert.equal(light.launch_handler?.client_mode, "focus-existing");
});

test("every shortcut, screenshot and icon the manifest names exists", () => {
  const files = [
    ...light.icons.map((icon: { src: string }) => icon.src),
    ...light.shortcuts.flatMap((shortcut: { icons: { src: string }[] }) => shortcut.icons.map((icon) => icon.src)),
    ...light.screenshots.map((shot: { src: string }) => shot.src),
  ];
  for (const file of files) assert.ok(existsSync(`public${file}`), file);
  assert.ok(light.screenshots.some((shot: { form_factor: string }) => shot.form_factor === "wide"));
  assert.ok(light.screenshots.some((shot: { form_factor: string }) => shot.form_factor === "narrow"));
});

test("index.html has a launch screen for every iPhone and iPad size, both orientations and themes", () => {
  const html = readFileSync("index.html", "utf8");
  const screens = splashScreens();
  for (const screen of screens) {
    assert.ok(existsSync(`public/splash/${screen.file}`), screen.file);
    assert.ok(html.includes(`media="${screen.media}" href="/splash/${screen.file}"`), screen.file);
  }
  assert.equal(html.match(/apple-touch-startup-image/g)?.length, screens.length);
  assert.ok(screens.some((screen) => screen.media.includes("device-width: 1024px") && screen.media.includes("landscape")));
});
