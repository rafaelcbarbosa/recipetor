import assert from "node:assert/strict";
import test from "node:test";
import { ACCOUNT_PATHS, accountRedirect, leaveAccountNav, backTitle, currentPath, isFlatPage, openFromRootNav, openInHomeTabNav, parseRoute, depth, initialNav, navigateNav, popNav, selectTabNav } from "./navStack.ts";

test("cold links land in the right place", () => {
  assert.equal(initialNav("/").tab, "library");
  assert.equal(initialNav("/discover").tab, "discover");

  const classLink = initialNav("/classes/abc");
  assert.equal(classLink.tab, "classes");
  assert.deepEqual(classLink.stacks.classes, ["/classes", "/classes/abc"]);

  const shared = initialNav("/r/xyz");
  assert.equal(shared.outside, "/r/xyz");
  assert.equal(currentPath(shared), "/r/xyz");
  assert.equal(popNav(shared)?.outside, null);
});

test("each tab keeps its own stack", () => {
  let s = initialNav("/");
  s = navigateNav(s, "/classes");
  s = navigateNav(s, "/classes/a");
  assert.equal(depth(s), 2);
  s = selectTabNav(s, "discover")!;
  s = navigateNav(s, "/r/1");
  assert.equal(currentPath(s), "/r/1");
  s = selectTabNav(s, "classes")!;
  assert.equal(currentPath(s), "/classes/a");
  s = popNav(s)!;
  assert.equal(currentPath(s), "/classes");
  assert.equal(popNav(s), null);
});

test("tapping the active tab pops to its root, then reports nothing to do", () => {
  let s = navigateNav(navigateNav(initialNav("/you"), "/history"), "/notifications");
  assert.equal(depth(s), 3);
  s = selectTabNav(s, "you")!;
  assert.equal(currentPath(s), "/you");
  assert.equal(selectTabNav(s, "you"), null);
});

test("You holds Notifications, History and Admin reports (DESIGN.md 2.2)", () => {
  for (const path of ["/notifications", "/history", "/share-setup"]) {
    const s = initialNav(path);
    assert.equal(s.tab, "you");
    assert.deepEqual(s.stacks.you, ["/you", path]);
  }
  assert.equal(initialNav("/you").tab, "you");
});

test("outside pages close back to the tab, and links from them open in their home tab", () => {
  let s = navigateNav(initialNav("/discover"), "/privacy");
  assert.equal(s.outside, "/privacy");
  assert.equal(popNav(s)?.outside, null);

  s = initialNav("/join/CODE");
  s = navigateNav(s, "/classes/new");
  assert.equal(s.outside, null);
  assert.equal(s.tab, "classes");
  assert.equal(currentPath(s), "/classes/new");
});

test("Classes › Join and Classes › Create are flat screens in the Classes tab, not class ids", () => {
  assert.equal(isFlatPage("/classes/join"), true);
  assert.equal(isFlatPage("/classes/new"), true);
  assert.equal(isFlatPage("/classes/abc"), false);
  assert.equal(isFlatPage("/notifications"), false);

  assert.deepEqual(parseRoute("/classes/join"), { name: "classJoin" });
  assert.deepEqual(parseRoute("/classes/new"), { name: "classNew" });
  assert.deepEqual(parseRoute("/classes/abc"), { name: "class", id: "abc" });

  let s = navigateNav(initialNav("/classes"), "/classes/join");
  assert.deepEqual(s.stacks.classes, ["/classes", "/classes/join"]);
  assert.equal(backTitle(s), "Classes");
  // After joining, the class replaces the form, so back returns to the list.
  s = openFromRootNav(s, "/classes/c1");
  assert.deepEqual(s.stacks.classes, ["/classes", "/classes/c1"]);

  const cold = initialNav("/classes/new");
  assert.equal(cold.tab, "classes");
  assert.deepEqual(cold.stacks.classes, ["/classes", "/classes/new"]);
  // The Classes tab returns to the list.
  assert.deepEqual(selectTabNav(cold, "classes")?.stacks.classes, ["/classes"]);
});

test("the account pages are flat screens in the You tab (DESIGN.md 4.7.1)", () => {
  for (const [name, path] of Object.entries(ACCOUNT_PATHS)) {
    assert.deepEqual(parseRoute(path), { name });
    assert.equal(isFlatPage(path), true);
    const cold = initialNav(path);
    assert.equal(cold.tab, "you");
    assert.deepEqual(cold.stacks.you, ["/you", path]);
  }
  // Same level: one page takes the other's place, so back always returns to You.
  const s = openInHomeTabNav(openInHomeTabNav(initialNav("/classes/c1"), "/you/sign-in"), "/you/forgot-password");
  assert.deepEqual(s.stacks.you, ["/you", "/you/forgot-password"]);
  assert.deepEqual(s.stacks.classes, ["/classes", "/classes/c1"]);
});

test("signing in leaves the account pages for You, Add, or the invite it started from", () => {
  const signIn = openInHomeTabNav(initialNav("/join/CODE"), "/you/sign-in");
  assert.equal(currentPath(leaveAccountNav(signIn)), "/you");
  assert.equal(currentPath(leaveAccountNav(signIn, "/add")), "/add");
  const back = leaveAccountNav(signIn, "/join/CODE", "library");
  assert.equal(back.outside, "/join/CODE");
  assert.equal(back.tab, "library");
  assert.deepEqual(back.stacks.you, ["/you"]);
});

test("account pages send people they aren't for elsewhere", () => {
  assert.equal(accountRedirect("signIn", false, null), null);
  assert.equal(accountRedirect("signIn", true, null), "/you");
  assert.equal(accountRedirect("profile", false, null), "/you");
  assert.equal(accountRedirect("profile", true, null), null);
  assert.equal(accountRedirect("confirmEmail", false, null), "/you/sign-in");
  assert.equal(accountRedirect("confirmEmail", false, "verify"), null);
  assert.equal(accountRedirect("confirmEmail", true, "change"), null);
  assert.equal(accountRedirect("confirmEmail", true, null), "/you/profile");
  assert.equal(accountRedirect("newPassword", false, null), "/you/forgot-password");
  assert.equal(accountRedirect("newPassword", false, "reset"), null);
});

test("a shared recipe opened inside a tab is pushed, not outside", () => {
  const s = navigateNav(initialNav("/classes"), "/r/9");
  assert.equal(s.outside, null);
  assert.deepEqual(s.stacks.classes, ["/classes", "/r/9"]);
});

test("Add is a normal tab (DESIGN.md 4.5)", () => {
  const s = initialNav("/add");
  assert.equal(s.tab, "add");
  assert.equal(currentPath(s), "/add");
  assert.equal(currentPath(selectTabNav(s, "library")!), "/");
});

test("the back button names the page it returns to", () => {
  let state = initialNav("/");
  assert.equal(backTitle(state), "Library");
  state = navigateNav(state, "/classes");
  state = navigateNav(state, "/classes/abc");
  assert.equal(backTitle(state), "Classes");
  state = navigateNav(initialNav("/you"), "/notifications");
  assert.equal(backTitle(state), "You");
  state = navigateNav(initialNav("/discover"), "/r/42");
  assert.equal(backTitle(state), "Discover");
  assert.equal(backTitle(initialNav("/join/XYZ")), "Library");
});

test("wide layout: opening from the list replaces the detail pane instead of stacking", () => {
  let state = navigateNav(initialNav("/classes"), "/classes/a");
  state = openFromRootNav(state, "/classes/b");
  assert.deepEqual(state.stacks.classes, ["/classes", "/classes/b"]);
  assert.equal(currentPath(state), "/classes/b");
  state = openFromRootNav(initialNav("/you"), "/notifications");
  assert.deepEqual(state.stacks.you, ["/you", "/notifications"]);
});

test("a tapped notification opens its page in the tab it belongs to", () => {
  let state = navigateNav(initialNav("/"), "/discover");
  state = openInHomeTabNav(state, "/classes/c1");
  assert.equal(state.tab, "classes");
  assert.deepEqual(state.stacks.classes, ["/classes", "/classes/c1"]);
  state = openInHomeTabNav(state, "/notifications");
  assert.equal(state.tab, "you");
  assert.deepEqual(state.stacks.you, ["/you", "/notifications"]);
});

test("join-request email links (/classes/:id/approvals) open the class", () => {
  assert.deepEqual(parseRoute("/classes/abc/approvals"), { name: "class", id: "abc" });
});
