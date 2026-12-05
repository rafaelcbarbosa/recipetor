// iOS launch screens (DESIGN.md 5.1): which images exist and the <link> tags that pick them.
// Shared by scripts/render-pwa-assets.mjs (renders the images, writes the tags into index.html)
// and the tests (every tag points at a file).

/** CSS width x height (portrait) @ device pixel ratio, and the size of the app mark on the screen. */
export const SPLASH_DEVICES = [
  // iPhone
  { width: 375, height: 667, dpr: 2, mark: 120 },
  { width: 414, height: 896, dpr: 2, mark: 120 },
  { width: 375, height: 812, dpr: 3, mark: 120 },
  { width: 390, height: 844, dpr: 3, mark: 120 },
  { width: 393, height: 852, dpr: 3, mark: 120 },
  { width: 402, height: 874, dpr: 3, mark: 120 },
  { width: 414, height: 896, dpr: 3, mark: 120 },
  { width: 428, height: 926, dpr: 3, mark: 120 },
  { width: 430, height: 932, dpr: 3, mark: 120 },
  { width: 440, height: 956, dpr: 3, mark: 120 },
  // iPad
  { width: 744, height: 1133, dpr: 2, mark: 160 },
  { width: 768, height: 1024, dpr: 2, mark: 160 },
  { width: 810, height: 1080, dpr: 2, mark: 160 },
  { width: 820, height: 1180, dpr: 2, mark: 160 },
  { width: 834, height: 1112, dpr: 2, mark: 160 },
  { width: 834, height: 1194, dpr: 2, mark: 160 },
  { width: 834, height: 1210, dpr: 2, mark: 160 },
  { width: 1024, height: 1366, dpr: 2, mark: 160 },
  { width: 1032, height: 1376, dpr: 2, mark: 160 },
];

export const SPLASH_SCHEMES = ["light", "dark"];
export const SPLASH_ORIENTATIONS = ["portrait", "landscape"];

/** One entry per image: the file name, its CSS size as rendered, and the media query that picks it. */
export function splashScreens() {
  const screens = [];
  for (const device of SPLASH_DEVICES) {
    for (const orientation of SPLASH_ORIENTATIONS) {
      // iOS keeps device-width/height in portrait terms; only the orientation and the image turn.
      const cssWidth = orientation === "portrait" ? device.width : device.height;
      const cssHeight = orientation === "portrait" ? device.height : device.width;
      for (const scheme of SPLASH_SCHEMES) {
        screens.push({
          file: `splash-${cssWidth * device.dpr}x${cssHeight * device.dpr}-${scheme}.png`,
          cssWidth,
          cssHeight,
          dpr: device.dpr,
          mark: device.mark,
          scheme,
          media:
            `screen and (device-width: ${device.width}px) and (device-height: ${device.height}px)` +
            ` and (-webkit-device-pixel-ratio: ${device.dpr}) and (orientation: ${orientation})` +
            ` and (prefers-color-scheme: ${scheme})`,
        });
      }
    }
  }
  return screens;
}

export function splashLinks(indent = "    ") {
  return splashScreens()
    .map((screen) => `${indent}<link rel="apple-touch-startup-image" media="${screen.media}" href="/splash/${screen.file}" />`)
    .join("\n");
}
