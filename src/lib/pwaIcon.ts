/**
 * Dark mode app icon (DESIGN.md 2.7). Browsers read the home-screen icon when the app is added or
 * installed, and neither the manifest nor apple-touch-icon can switch by color scheme, so the page
 * points both links at the dark versions while the device is in dark mode.
 */
const LIGHT = { manifest: "/manifest.webmanifest", appleIcon: "/icons/apple-touch-icon.png" };
const DARK = { manifest: "/manifest-dark.webmanifest", appleIcon: "/icons/apple-touch-icon-dark.png" };

export function pwaIconLinks(dark: boolean) {
  return dark ? DARK : LIGHT;
}

export function followColorSchemeForAppIcon() {
  if (typeof window === "undefined" || !window.matchMedia) return;
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    const links = pwaIconLinks(query.matches);
    document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.setAttribute("href", links.manifest);
    document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.setAttribute("href", links.appleIcon);
  };
  apply();
  query.addEventListener("change", apply);
}
