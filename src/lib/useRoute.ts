import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  currentPath,
  depth as stackDepth,
  initialNav,
  navigateNav,
  parseRoute,
  popNav,
  selectTabNav,
  TAB_ROOTS,
  type NavState,
  type TabId,
} from "./navStack";

export { parseRoute, TAB_ROOTS, type Route, type TabId } from "./navStack";

export type NavKind = "push" | "pop" | "tab";

/** Screens that live in App state rather than in the URL (Library's recipe detail, Queue, History). */
export type InTabHandlers = {
  /** Close the top Library sub-screen; false when there is none. */
  libraryBack: () => boolean;
  /** Whether a Library sub-screen is open. */
  librarySubOpen: () => boolean;
  /** Close every Library sub-screen. */
  libraryPopToRoot: () => void;
};

const GUARD = "recipetorGuard";

function hasGuard() {
  return Boolean((window.history.state as Record<string, unknown> | null)?.[GUARD]);
}

function ensureGuard() {
  if (!hasGuard()) window.history.pushState({ [GUARD]: true }, "", window.location.pathname);
}

/** Run a navigation update inside a View Transition (DESIGN.md 2.8) when the browser has them. */
function withTransition(kind: NavKind, update: () => void, animate: boolean) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (!animate || kind === "tab" || typeof doc.startViewTransition !== "function") {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.nav = kind;
  const transition = doc.startViewTransition(() => flushSync(update));
  void transition.finished.finally(() => {
    if (root.dataset.nav === kind) delete root.dataset.nav;
  });
}

/**
 * Tab navigation (DESIGN.md 5.2): each tab keeps its own stack, the URL always shows the current
 * page, and the browser/Android back button pops within the tab. History holds one guard entry above
 * the current page; leaving it (back) is turned into an in-app pop, then the guard is put back.
 */
export function useNavigation(handlers: InTabHandlers) {
  const [state, setState] = useState<NavState>(() => initialNav(window.location.pathname));
  const stateRef = useRef(state);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const kindRef = useRef<NavKind>("tab");

  const path = currentPath(state);
  const route = useMemo(() => parseRoute(path), [path]);

  const apply = useCallback((next: NavState, kind: NavKind) => {
    kindRef.current = kind;
    stateRef.current = next;
    setState(next);
    ensureGuard();
  }, []);

  /** One step back. Returns false when there is nothing to go back to. */
  const backNow = useCallback((): boolean => {
    const current = stateRef.current;
    if (!current.outside && current.tab === "library" && stackDepth(current) === 1) {
      if (handlersRef.current.libraryBack()) {
        kindRef.current = "pop";
        ensureGuard();
        return true;
      }
    }
    const popped = popNav(current);
    if (popped) {
      apply(popped, "pop");
      return true;
    }
    return false;
  }, [apply]);

  useEffect(() => {
    if (window.location.pathname !== path) window.history.replaceState(window.history.state, "", path);
  }, [path]);

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    if (!hasGuard()) {
      window.history.replaceState({}, "", window.location.pathname);
      ensureGuard();
    }
    const onPop = (event: PopStateEvent) => {
      if ((event.state as Record<string, unknown> | null)?.[GUARD]) return;
      // The browser has already animated its own back gesture, so no View Transition here.
      let handled = backNow();
      if (!handled && stateRef.current.tab !== "library") {
        // Back at a tab root goes to Library before it leaves the app.
        apply({ ...stateRef.current, tab: "library" }, "tab");
        handled = true;
      }
      if (handled) ensureGuard();
      else window.history.back();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [apply, backNow]);

  const navigate = useCallback(
    (to: string) => {
      const current = stateRef.current;
      const next = navigateNav(current, to);
      if (next === current) return;
      const toTabRoot = Object.values(TAB_ROOTS).includes(to);
      const kind: NavKind = toTabRoot ? (current.outside ? "pop" : "tab") : "push";
      withTransition(kind, () => apply(next, kind), true);
    },
    [apply],
  );

  const back = useCallback(({ animate = true }: { animate?: boolean } = {}) => {
    withTransition("pop", () => void backNow(), animate);
  }, [backNow]);

  const selectTab = useCallback(
    (tab: TabId) => {
      const next = selectTabNav(stateRef.current, tab);
      if (next) {
        const popping = next.tab === stateRef.current.tab && !stateRef.current.outside;
        withTransition(popping ? "pop" : "tab", () => apply(next, popping ? "pop" : "tab"), popping);
        return;
      }
      if (tab === "library" && handlersRef.current.librarySubOpen()) {
        withTransition("pop", () => {
          kindRef.current = "pop";
          handlersRef.current.libraryPopToRoot();
        }, true);
        return;
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [apply],
  );

  /** For App-state screens: animate opening one (`push`) or closing one (`pop`). */
  const transition = useCallback((kind: NavKind, update: () => void) => {
    withTransition(kind, () => {
      kindRef.current = kind;
      update();
    }, true);
    if (kind === "push") ensureGuard();
  }, []);

  /** Record that App state opened or closed a screen without an animation (e.g. after an import). */
  const mark = useCallback((kind: NavKind) => {
    kindRef.current = kind;
    if (kind === "push") ensureGuard();
  }, []);

  return {
    route,
    path,
    tab: state.tab,
    outside: state.outside,
    depth: stackDepth(state),
    lastKind: kindRef,
    navigate,
    back,
    selectTab,
    transition,
    mark,
  };
}

/**
 * Remembers the window scroll position of each screen: pushing starts at the top, going back or
 * switching tabs returns to where you were (retrying briefly while the screen loads its content).
 */
export function useScrollMemory(screenKey: string, lastKind: RefObject<NavKind>) {
  const memo = useRef(new Map<string, number>());
  const keyRef = useRef(screenKey);

  useEffect(() => {
    const onScroll = () => memo.current.set(keyRef.current, window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useLayoutEffect(() => {
    if (keyRef.current === screenKey) return;
    keyRef.current = screenKey;
    const push = lastKind.current === "push";
    if (push) memo.current.delete(screenKey);
    const target = push ? 0 : (memo.current.get(screenKey) ?? 0);
    window.scrollTo(0, target);
    if (target <= 0) return;
    let tries = 0;
    const retry = () => {
      if (keyRef.current !== screenKey || tries++ > 60) return;
      if (Math.abs(window.scrollY - target) < 2) return;
      window.scrollTo(0, target);
      requestAnimationFrame(retry);
    };
    requestAnimationFrame(retry);
  }, [screenKey, lastKind]);
}

/**
 * Edge-swipe back for pushed screens (DESIGN.md 5.3). Only in standalone mode: in the browser,
 * Safari and Android already have a back gesture, which arrives as a popstate.
 */
export function useEdgeSwipeBack(enabled: boolean, onBack: () => void, screenRef: RefObject<HTMLElement | null>) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!enabled) return;
    const nav = navigator as Navigator & { standalone?: boolean };
    const standalone = window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
    if (!standalone) return;

    let tracking = false;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let dx = 0;

    const reset = (node: HTMLElement) => {
      node.style.transition = "";
      node.style.transform = "";
      node.classList.remove("is-swiping");
    };

    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (touch.clientX > 24) return;
      const target = event.target as Element | null;
      if (target?.closest?.(".ui-scrim, .ui-sheet, .ui-alert-wrap, .sheet-backdrop, .cook-mode-overlay, .presentation, .cookbook-overlay")) return;
      tracking = true;
      dragging = false;
      startX = touch.clientX;
      startY = touch.clientY;
      startTime = event.timeStamp;
      dx = 0;
    };

    const onMove = (event: TouchEvent) => {
      const node = screenRef.current;
      if (!tracking || !node) return;
      const touch = event.touches[0];
      dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (!dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > dx) {
          tracking = false;
          return;
        }
        if (dx < 10) return;
        dragging = true;
        node.classList.add("is-swiping");
      }
      event.preventDefault();
      node.style.transform = `translateX(${Math.max(0, dx)}px)`;
    };

    const onEnd = (event: TouchEvent) => {
      const node = screenRef.current;
      if (!tracking) return;
      tracking = false;
      if (!dragging || !node) return;
      const width = window.innerWidth;
      const velocity = dx / Math.max(1, event.timeStamp - startTime);
      const commit = dx > width * 0.35 || velocity > 0.5;
      node.style.transition = "transform 250ms cubic-bezier(.32,.72,0,1)";
      node.style.transform = commit ? `translateX(${width}px)` : "";
      window.setTimeout(() => {
        if (commit) flushSync(() => onBackRef.current());
        reset(node);
      }, 250);
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
      const node = screenRef.current;
      if (node) reset(node);
    };
  }, [enabled, screenRef]);
}

/**
 * True when iOS draws its own floating browser buttons (back, share, reload) over the bottom
 * of the page, as the home-screen web app does on iOS 26. Two shapes are handled:
 * - "overlay": the page runs under the buttons and iOS reports a bottom inset of 50 px or more;
 * - "below": fixed elements stop just above the buttons, so on a Face ID iPhone (top inset > 0)
 *   the bottom inset drops from 34 to 0 and the window is shorter than the screen.
 * iOS 26 does not reliably report a home-screen display mode here, so the display mode is not used.
 */
export type BottomChrome = "none" | "overlay" | "below";
export function useWebAppBottomChrome() {
  const [present, setPresent] = useState<BottomChrome>("none");
  useEffect(() => {
    const measure = () => {
      const info = readViewportInfo();
      const iPhone = /iPhone/.test(navigator.userAgent);
      if (info.insetBottom >= 50) setPresent("overlay");
      else if (iPhone && info.insetBottom === 0 && info.insetTop > 0 && screen.height - window.innerHeight > 40)
        setPresent("below");
      else setPresent("none");
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
    };
  }, []);
  return present;
}

/** Display mode and safe-area insets, as the page sees them (also shown in the Account sheet for diagnosis). */
export function readViewportInfo() {
  const nav = navigator as Navigator & { standalone?: boolean };
  const mode = (["standalone", "minimal-ui", "fullscreen", "browser"] as const).find(
    (m) => window.matchMedia(`(display-mode: ${m})`).matches,
  ) ?? "unknown";
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;" +
    "padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const insetTop = parseFloat(style.paddingTop) || 0;
  const insetBottom = parseFloat(style.paddingBottom) || 0;
  probe.remove();
  return {
    mode,
    navStandalone: nav.standalone === true,
    homeScreen: mode !== "browser" || nav.standalone === true,
    insetTop,
    insetBottom,
    summary:
      `mode ${mode}, nav.standalone ${nav.standalone ?? "n/a"}, insets ${insetTop}/${insetBottom}, ` +
      `inner ${window.innerWidth}x${window.innerHeight}, screen ${screen.width}x${screen.height}, ` +
      `visual ${Math.round(window.visualViewport?.height ?? 0)}`,
  };
}
