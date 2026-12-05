// Renders the PWA icons, shortcut icons, notification badge and iOS launch screens from public/recipetor.svg
// (DESIGN.md 5.1), and the install screenshots from the running app (5.6).
// Run again when the app icon changes. Needs a Chromium-based browser started with a debugging port:
//   msedge --headless=new --remote-debugging-port=9400 about:blank
//   node scripts/render-pwa-assets.mjs 9400            (icons and launch screens; rewrites their tags in index.html)
//   node scripts/render-pwa-assets.mjs 9400 --icons    (icons only)
//   node scripts/render-pwa-assets.mjs 9400 --screenshots http://127.0.0.1:5173   (install screenshots, light mode)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { splashLinks, splashScreens } from "./pwa-splash.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = process.argv[2] ?? "9400";
const iconsOnly = process.argv.includes("--icons");
const screenshotsAt = process.argv.includes("--screenshots") ? process.argv[process.argv.indexOf("--screenshots") + 1] : null;
const svg = readFileSync(join(root, "public", "recipetor.svg"), "utf8");
const svgUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

// --bg from src/styles/tokens.css.
const BG = { light: "#F2F2F7", dark: "#000000" };
// Dark home-screen icons sit on dark --surface, not pure black, so the tile still reads on a black wallpaper.
const ICON_BG_DARK = "#1C1C1E";

// --tint from src/styles/tokens.css (light), for the shortcut icons.
const TINT = "#FF9500";

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });

async function render(file, width, height, scale, background, iconSize, src = svgUrl) {
  const html = `<!doctype html><html><body style="margin:0;width:${width}px;height:${height}px;display:grid;place-items:center;background:${background}">
    <img src="${src}" style="width:${iconSize}px;height:${iconSize}px"></body></html>`;
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: true });
  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  await send("Page.navigate", { url: `data:text/html;base64,${Buffer.from(html).toString("base64")}` });
  await new Promise((r) => setTimeout(r, 300));
  const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width, height, scale: 1 } });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(shot.result.data, "base64"));
  console.log(`${file.replace(root, "")}  ${width * scale}x${height * scale}`);
}

await send("Page.enable");
const icons = join(root, "public", "icons");
await render(join(icons, "apple-touch-icon.png"), 180, 180, 1, BG.light, 180);
await render(join(icons, "icon-192.png"), 192, 192, 1, "transparent", 192);
await render(join(icons, "icon-512.png"), 512, 512, 1, "transparent", 512);
// Maskable: the mark inside the 80% safe zone on a full-bleed background.
await render(join(icons, "icon-maskable-512.png"), 512, 512, 1, BG.light, 360);
// Dark mode versions (DESIGN.md 2.7), picked by the page when the device is in dark mode.
await render(join(icons, "apple-touch-icon-dark.png"), 180, 180, 1, ICON_BG_DARK, 180);
await render(join(icons, "icon-maskable-512-dark.png"), 512, 512, 1, ICON_BG_DARK, 360);

// Shortcut icons (manifest "shortcuts", long-press the app icon on Android): the app's own glyph in white
// on --tint, full bleed so Android can mask it to its icon shape.
const glyph = (inner, color, width = 1.75) =>
  `data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`,
  ).toString("base64")}`;
const GLYPHS = {
  add: '<path d="M5 12h14M12 5v14" />',
  discover: '<circle cx="12" cy="12" r="10" /><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />',
  classes:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />',
};
for (const name of ["add", "discover", "classes"]) {
  await render(join(icons, `shortcut-${name}.png`), 192, 192, 1, TINT, 96, glyph(GLYPHS[name], "#FFFFFF", 2.25));
}
// Notification badge (Android status bar): a white shape on transparent; Android uses only its alpha.
await render(join(icons, "badge-96.png"), 96, 96, 1, "transparent", 72, glyph(GLYPHS.bell, "#FFFFFF", 2.5));

if (iconsOnly) {
  ws.close();
  process.exit(0);
}

if (screenshotsAt) {
  // Install screenshots (Android's richer install sheet): the running app in light mode.
  const SHOTS = [
    { file: "library-narrow.png", width: 390, height: 844, dpr: 3, mobile: true, open: false },
    { file: "recipe-narrow.png", width: 390, height: 844, dpr: 3, mobile: true, open: true },
    { file: "library-wide.png", width: 1280, height: 800, dpr: 2, mobile: false, open: true },
  ];
  await send("Runtime.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  for (const shot of SHOTS) {
    await send("Emulation.setDeviceMetricsOverride", { width: shot.width, height: shot.height, deviceScaleFactor: shot.dpr, mobile: shot.mobile });
    await send("Page.navigate", { url: screenshotsAt });
    await new Promise((r) => setTimeout(r, 3000));
    if (shot.open) {
      await send("Runtime.evaluate", { expression: 'document.querySelector(".ui-recipe-main")?.click()' });
      await new Promise((r) => setTimeout(r, 1500));
    }
    const result = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: shot.width, height: shot.height, scale: 1 } });
    const file = join(root, "public", "screenshots", shot.file);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(result.result.data, "base64"));
    console.log(`${file.replace(root, "")}  ${shot.width * shot.dpr}x${shot.height * shot.dpr}`);
  }
  ws.close();
  process.exit(0);
}

// iOS launch screens: iPhone and iPad, portrait and landscape, light and dark.
for (const screen of splashScreens()) {
  await render(join(root, "public", "splash", screen.file), screen.cssWidth, screen.cssHeight, screen.dpr, BG[screen.scheme], screen.mark);
}
const indexPath = join(root, "index.html");
const index = readFileSync(indexPath, "utf8");
const eol = index.includes("\r\n") ? "\r\n" : "\n";
const lines = index.split(/\r?\n/).filter((line) => !line.includes('rel="apple-touch-startup-image"'));
const at = lines.findIndex((line) => line.includes("<!-- Splash screens (DESIGN.md 5.1)"));
lines.splice(at + 1, 0, ...splashLinks().split("\n"));
writeFileSync(indexPath, lines.join(eol));
console.log("index.html launch screen tags updated");
ws.close();
process.exit(0);
