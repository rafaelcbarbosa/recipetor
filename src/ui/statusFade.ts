/**
 * Status-bar fade (DESIGN.md 3.2): invisible while the page is at the top, so nothing covers the title,
 * then fades in over the first FADE_IN pixels of scrolling as content starts to pass under the clock.
 * `start` delays it, e.g. until a hero image has scrolled past. Shared by the app and the standalone pages.
 */
export const FADE_IN = 32;

export function fadeOpacity(scrollY: number, start = 0): number {
  return Math.min(1, Math.max(0, (scrollY - start) / FADE_IN));
}

export function bindStatusFade(element: HTMLElement, start = 0): () => void {
  let frame = 0;
  const update = () => {
    frame = 0;
    element.style.opacity = String(fadeOpacity(window.scrollY, start));
  };
  const onScroll = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };
  update();
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    window.removeEventListener("scroll", onScroll);
    if (frame) window.cancelAnimationFrame(frame);
  };
}
