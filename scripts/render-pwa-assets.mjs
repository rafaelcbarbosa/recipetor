// Renders the PWA icons and iOS splash screens from public/recipetor.svg (DESIGN.md 5.1).
// Run again when the app icon changes. Needs a Chromium-based browser started with a debugging port:
//   msedge --headless=new --remote-debugging-port=9400 about:blank
//   node scripts/render-pwa-assets.mjs 9400            (icons and splash screens)
//   node scripts/render-pwa-assets.mjs 9400 --icons    (icons only)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = process.argv[2] ?? "9400";
const iconsOnly = process.argv.includes("--icons");
const svg = readFileSync(join(root, "public", "recipetor.svg"), "utf8");
const svgUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

// --bg from src/styles/tokens.css.
const BG = { light: "#F2F2F7", dark: "#000000" };
// Dark home-screen icons sit on dark --surface, not pure black, so the tile still reads on a black wallpaper.
const ICON_BG_DARK = "#1C1C1E";

// Portrait iPhone sizes: CSS width x height @ device pixel ratio.
export const SPLASH_SIZES = [
  [375, 667, 2],
  [414, 896, 2],
  [375, 812, 3],
  [390, 844, 3],
  [393, 852, 3],
  [402, 874, 3],
  [414, 896, 3],
  [428, 926, 3],
  [430, 932, 3],
  [440, 956, 3],
];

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

async function render(file, width, height, scale, background, iconSize) {
  const html = `<!doctype html><html><body style="margin:0;width:${width}px;height:${height}px;display:grid;place-items:center;background:${background}">
    <img src="${svgUrl}" style="width:${iconSize}px;height:${iconSize}px"></body></html>`;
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
if (iconsOnly) {
  ws.close();
  process.exit(0);
}
for (const [w, h, dpr] of SPLASH_SIZES) {
  for (const scheme of ["light", "dark"]) {
    await render(join(root, "public", "splash", `splash-${w * dpr}x${h * dpr}-${scheme}.png`), w, h, dpr, BG[scheme], 120);
  }
}
ws.close();
process.exit(0);
