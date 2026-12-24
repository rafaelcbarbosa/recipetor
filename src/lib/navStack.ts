/**
 * Pure navigation model for the tab shell (DESIGN.md 4 and 5.2): one stack per tab,
 * plus screens that live outside the tabs (/join, /privacy, shared /r links opened cold, 404).
 * No React or DOM here, so it can be tested with `node --test`.
 */
import { t, type MessageKey } from "./i18n.ts";

export type Route =
  | { name: "library" }
  | { name: "discover" }
  | { name: "add" }
  | { name: "classes" }
  | { name: "class"; id: string }
  | { name: "classJoin" }
  | { name: "classNew" }
  | { name: "join"; code: string }
  | { name: "public"; id: string }
  | { name: "you" }
  | { name: "signIn" }
  | { name: "createAccount" }
  | { name: "confirmEmail" }
  | { name: "forgotPassword" }
  | { name: "newPassword" }
  | { name: "profile" }
  | { name: "history" }
  | { name: "notifications" }
  | { name: "shareSetup" }
  | { name: "privacy" }
  | { name: "notFound" };

export type TabId = "library" | "discover" | "add" | "classes" | "you";
export const TABS: readonly TabId[] = ["library", "discover", "add", "classes", "you"];
export const TAB_ROOTS: Readonly<Record<TabId, string>> = {
  library: "/",
  discover: "/discover",
  add: "/add",
  classes: "/classes",
  you: "/you",
};

/** The account pages under You (DESIGN.md 4.7.1). */
export const ACCOUNT_PATHS = {
  signIn: "/you/sign-in",
  createAccount: "/you/create-account",
  confirmEmail: "/you/confirm-email",
  forgotPassword: "/you/forgot-password",
  newPassword: "/you/new-password",
  profile: "/you/profile",
} as const;
export type AccountPageName = keyof typeof ACCOUNT_PATHS;
const ACCOUNT_PAGES = Object.keys(ACCOUNT_PATHS) as AccountPageName[];

export function isAccountPage(name: Route["name"]): name is AccountPageName {
  return (ACCOUNT_PAGES as string[]).includes(name);
}

/** An email code the person was sent: for a new account, a new address (Profile) or a new password. */
export type AccountCodeKind = "verify" | "change" | "reset";

/**
 * Where an account page sends someone it isn't for (a cold link, a reload that lost the code's address,
 * or a session that just ended); null when it can show.
 */
export function accountRedirect(name: AccountPageName, signedIn: boolean, code: AccountCodeKind | null): string | null {
  if (name === "profile") return signedIn ? null : TAB_ROOTS.you;
  if (name === "confirmEmail") {
    if (signedIn) return code === "change" || code === "verify" ? null : ACCOUNT_PATHS.profile;
    return code === "verify" ? null : ACCOUNT_PATHS.signIn;
  }
  if (signedIn) return TAB_ROOTS.you;
  return name === "newPassword" && code !== "reset" ? ACCOUNT_PATHS.forgotPassword : null;
}

export type NavState = {
  tab: TabId;
  stacks: Record<TabId, string[]>;
  /** A full-screen page outside the tabs, shown over the current tab. */
  outside: string | null;
};

export function parseRoute(pathname: string): Route {
  if (pathname === "/" || pathname === "") return { name: "library" };
  if (pathname === "/discover") return { name: "discover" };
  if (pathname === "/add") return { name: "add" };
  if (pathname === "/classes") return { name: "classes" };
  if (pathname === "/you") return { name: "you" };
  const account = ACCOUNT_PAGES.find((name) => ACCOUNT_PATHS[name] === pathname);
  if (account) return { name: account };
  if (pathname === "/history") return { name: "history" };
  if (pathname === "/notifications") return { name: "notifications" };
  if (pathname === "/share-setup") return { name: "shareSetup" };
  if (pathname === "/privacy") return { name: "privacy" };
  // Join a class and Create a class are pushed pages in the Classes tab (DESIGN.md 4.10).
  if (pathname === "/classes/join") return { name: "classJoin" };
  if (pathname === "/classes/new") return { name: "classNew" };
  // "/approvals" comes from join-request emails; it opens the class.
  const classMatch = pathname.match(/^\/classes\/([^/]+)(?:\/approvals)?\/?$/);
  if (classMatch) return { name: "class", id: decodeURIComponent(classMatch[1]) };
  const joinMatch = pathname.match(/^\/join\/([^/]+)\/?$/);
  if (joinMatch) return { name: "join", code: decodeURIComponent(joinMatch[1]) };
  const publicMatch = pathname.match(/^\/r\/([^/]+)\/?$/);
  if (publicMatch) return { name: "public", id: decodeURIComponent(publicMatch[1]) };
  return { name: "notFound" };
}

/**
 * Flat screens at a tab's level (DESIGN.md 4.7.1 and 4.10, "You › Sign in", "Classes › Join"): on the tab's stack, so back works,
 * but shown like a tab root, with the tab bar and no action bar or slide.
 */
export function isFlatPage(path: string): boolean {
  const name = parseRoute(path).name;
  return name === "classJoin" || name === "classNew" || isAccountPage(name);
}

function rootTab(path: string): TabId | null {
  return TABS.find((tab) => TAB_ROOTS[tab] === path) ?? null;
}

/** Pages that are always full screen, outside the tabs. */
function isOutsideOnly(path: string): boolean {
  const name = parseRoute(path).name;
  return name === "join" || name === "privacy" || name === "notFound";
}

/** The tab a pushed page belongs to when it is opened from a link rather than from inside a tab. */
function homeTab(path: string): TabId | null {
  switch (parseRoute(path).name) {
    case "class":
    case "classJoin":
    case "classNew":
      return "classes";
    case "notifications":
    case "history":
    case "shareSetup":
    case "signIn":
    case "createAccount":
    case "confirmEmail":
    case "forgotPassword":
    case "newPassword":
    case "profile":
      return "you";
    default:
      return null;
  }
}

function freshStacks(): Record<TabId, string[]> {
  return {
    library: [TAB_ROOTS.library],
    discover: [TAB_ROOTS.discover],
    add: [TAB_ROOTS.add],
    classes: [TAB_ROOTS.classes],
    you: [TAB_ROOTS.you],
  };
}

export function initialNav(pathname: string): NavState {
  const stacks = freshStacks();
  const tab = rootTab(pathname);
  if (tab) return { tab, stacks, outside: null };
  const home = homeTab(pathname);
  if (home) {
    stacks[home] = [TAB_ROOTS[home], pathname];
    return { tab: home, stacks, outside: null };
  }
  // Join, privacy, 404 and a shared /r link opened cold show over Library.
  return { tab: "library", stacks, outside: pathname };
}

export function currentPath(state: NavState): string {
  if (state.outside) return state.outside;
  const stack = state.stacks[state.tab];
  return stack[stack.length - 1];
}

export function depth(state: NavState): number {
  return state.stacks[state.tab].length;
}

const SCREEN_TITLES: Readonly<Record<Route["name"], MessageKey>> = {
  library: "tab.library",
  discover: "tab.discover",
  add: "tab.add",
  classes: "tab.classes",
  class: "screen.class",
  classJoin: "screen.classJoin",
  classNew: "screen.classNew",
  join: "screen.classJoin",
  public: "screen.recipe",
  you: "tab.you",
  signIn: "screen.signIn",
  createAccount: "screen.createAccount",
  confirmEmail: "screen.confirmEmail",
  forgotPassword: "screen.forgotPassword",
  newPassword: "screen.newPassword",
  profile: "screen.profile",
  history: "screen.history",
  notifications: "screen.notifications",
  shareSetup: "screen.share",
  privacy: "screen.privacy",
  notFound: "nav.back",
};

/** The short name of a page, as the action bar's back button shows it ("‹ Library", DESIGN.md 3.16). */
export function screenTitle(path: string): string {
  return t(SCREEN_TITLES[parseRoute(path).name]);
}

/** The name of the page "back" returns to. At a tab root (Library's recipe detail) it is that root. */
export function backTitle(state: NavState): string {
  if (state.outside) return screenTitle(currentPath({ ...state, outside: null }));
  const stack = state.stacks[state.tab];
  return screenTitle(stack.length > 1 ? stack[stack.length - 2] : stack[0]);
}

/** Open a page: a tab root switches tabs; other pages push onto the current tab's stack. */
export function navigateNav(state: NavState, to: string): NavState {
  const tab = rootTab(to);
  if (tab) return { ...state, tab, outside: null };
  if (isOutsideOnly(to)) return { ...state, outside: to };
  const target = state.outside ? (homeTab(to) ?? state.tab) : state.tab;
  const stack = state.stacks[target];
  if (!state.outside && stack[stack.length - 1] === to) return state;
  return {
    tab: target,
    outside: null,
    stacks: { ...state.stacks, [target]: [...stack, to] },
  };
}

/**
 * Open a page from the list column of the wide layout (DESIGN.md 4.20): it replaces whatever the
 * detail pane showed, so picking one row after another doesn't pile up a back stack.
 */
export function openFromRootNav(state: NavState, to: string): NavState {
  const tab = rootTab(to);
  if (tab || isOutsideOnly(to)) return navigateNav(state, to);
  const target = state.outside ? (homeTab(to) ?? state.tab) : state.tab;
  const root = state.stacks[target][0];
  return { tab: target, outside: null, stacks: { ...state.stacks, [target]: [root, to] } };
}

/** A notification opens its page in the tab it belongs to, on top of that tab's root (DESIGN.md 5.6). */
export function openInHomeTabNav(state: NavState, to: string): NavState {
  if (rootTab(to) || isOutsideOnly(to)) return navigateNav(state, to);
  const target = homeTab(to) ?? state.tab;
  const root = state.stacks[target][0];
  return { tab: target, outside: null, stacks: { ...state.stacks, [target]: [root, to] } };
}

/**
 * Leaves the account pages (signed in, signed out, saved): You goes back to its root, and `to` opens:
 * a tab root, or the page outside the tabs (an invite, a shared recipe) they came from, over `tab`.
 */
export function leaveAccountNav(state: NavState, to: string = TAB_ROOTS.you, tab: TabId = "library"): NavState {
  const stacks = { ...state.stacks, you: [TAB_ROOTS.you] };
  const root = rootTab(to);
  return root ? { tab: root, stacks, outside: null } : { tab, stacks, outside: to };
}

/** One step back within the current tab, or null when already at its root. */
export function popNav(state: NavState): NavState | null {
  if (state.outside) return { ...state, outside: null };
  const stack = state.stacks[state.tab];
  if (stack.length <= 1) return null;
  return { ...state, stacks: { ...state.stacks, [state.tab]: stack.slice(0, -1) } };
}

/**
 * Tab bar tap. Another tab: switch to it, keeping its stack. The active tab: pop to its root.
 * Returns null when the active tab is already at its root (the caller scrolls to the top).
 */
export function selectTabNav(state: NavState, tab: TabId): NavState | null {
  if (state.outside || tab !== state.tab) return { ...state, tab, outside: null };
  if (state.stacks[tab].length <= 1) return null;
  return { ...state, stacks: { ...state.stacks, [tab]: [TAB_ROOTS[tab]] } };
}
