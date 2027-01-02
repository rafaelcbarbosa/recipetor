# Recipetor UI implementation plan (design v2)

Read `DESIGN.md` first. It is the source of truth for every color, size, radius, component and screen. Do not invent styles. If something is not in `DESIGN.md`, ask me, then add it to `DESIGN.md` before building it.

Target: **DESIGN.md v2** (iOS "Liquid Glass" look, approved 2026-11-29). It replaces the v1 warm design (tomato / butter / herb tokens, tabs Recipes · Add · Favorites) completely.

## Working rules

- Stack: Vite + React + TypeScript, plain web tech (nothing that blocks a Capacitor wrap).
- Work **one step at a time**. Before each step, list the files you will change and wait for my OK on large refactors.
- After each step: commit, push to GitHub, wait about 1 minute for the server pull, then check https://recipetor.barbtech.com/ (or http://192.168.20.200:8787/).
- Report in 5 lines or fewer: what changed, what you checked, what is next. Show only changed code.
- Mobile-first. Layouts must be fluid from 360 to 440 px wide (design baseline 393 × 852, iPhone 16/17). Check an iPhone-size and a Pixel 9-size (412 × 915) viewport, in light **and** dark mode.
- App flow: any step that changes screens, routes, tabs, sheets or sign-in gates updates `appflow.html` in the same commit (see `CLAUDE.md`).
- No user data collection. The queue API returns shortened links and an `is_mine` flag, never other users' identities.
- If you need me to install something, tell me the exact command.

## Visual reference

- `DESIGN.md` sections 2–4 are the spec. There are no v2 mockups yet; if a screen is unclear, ask me.
- The files in `DESIGN/` (`Recipetor – Library, Recipe & Queue.html` / `.pdf`) are **v1 mockups**. Use them only for content and layout ideas (what goes on each screen), not for colors, fonts, radii or navigation.
- `DESIGN/Recipetor classroom groups build instructions.md` is the behaviour spec for Classes; its screens follow DESIGN.md 4.10–4.14.

## Tokens to start from

Copy these from DESIGN.md 2.1, 2.5 and 2.6 into one CSS file (`src/styles/tokens.css`). Dark values go in `@media (prefers-color-scheme: dark)`.

```css
:root {
  --bg: #F2F2F7;  --surface: #FFFFFF;  --surface-2: #F2F2F7;
  --label: #000000;  --label-2: #6C6C70;  --label-3: rgba(60,60,67,.30);
  --separator: rgba(60,60,67,.29);  --fill: rgba(118,118,128,.12);
  --tint: #FF9500;  --tint-text: #C93400;  --on-tint: #FFFFFF;  --tint-soft: rgba(255,149,0,.15);
  --green: #248A3D;  --red: #D70015;  --indigo: #5856D6;  --scrim: rgba(0,0,0,.35);
  --r-group: 24px;  --r-media: 12px;  --r-sheet: 34px;  --r-field: 12px;
  --glass-bg: rgba(255,255,255,.72);
  --glass-blur: saturate(180%) blur(24px);
  --glass-edge: inset 0 0 0 .5px rgba(255,255,255,.6), inset 0 1px 0 rgba(255,255,255,.5);
  --glass-shadow: 0 8px 24px rgba(0,0,0,.10), 0 1px 3px rgba(0,0,0,.08);
  --font: -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, sans-serif;
  --font-rounded: ui-rounded, -apple-system, system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #000000;  --surface: #1C1C1E;  --surface-2: #2C2C2E;
    --label: #FFFFFF;  --label-2: #AEAEB2;  --label-3: rgba(235,235,245,.30);
    --separator: rgba(84,84,88,.65);  --fill: rgba(118,118,128,.24);
    --tint: #FF9F0A;  --tint-text: #FF9F0A;  --on-tint: #000000;  --tint-soft: rgba(255,159,10,.20);
    --green: #30D158;  --red: #FF453A;  --indigo: #5E5CE6;  --scrim: rgba(0,0,0,.55);
    --glass-bg: rgba(30,30,32,.62);
    --glass-edge: inset 0 0 0 .5px rgba(255,255,255,.12);
  }
}
```

The 11 text styles (DESIGN.md 2.2) become utility classes (`.t-large-title`, `.t-title1` … `.t-caption2`) in `src/styles/type.css`, sized in `rem`.

## Steps

### Step 1: Foundations
- Add `tokens.css` and `type.css`; import them first. Remove the v1 tokens (`--ink`, `--muted`, `--canvas`, `--hairline`, `--tomato*`, `--butter`, `--herb`, `--field`, `--tint-active`) and every hard-coded color, font size and radius in `src/App.css`, mapping each to a v2 token or text style.
- Dark mode via `prefers-color-scheme`; two `theme-color` metas (DESIGN.md 2.1).
- Icons: Lucide paths copied into `src/ui/Icon.tsx`, stroke 1.75 (the server's auto-pull does not run `npm install`, so no new packages). Replace every emoji used as an icon (DESIGN.md 2.7).
- Accessibility basics: `:focus-visible` ring, `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast: more` (DESIGN.md 8).
- Done when: the app still works on the old layout, but every screen uses only v2 tokens and text styles, in light and dark mode. `grep` finds no hex colors outside `tokens.css`.

### Step 2: Building blocks
Build the components in DESIGN.md section 3 as reusable React components under `src/ui/`, before any screen uses them:
- Nav bar (large title that collapses, pushed bar, glass toolbar buttons, badges), tab bar, inset grouped list + row + recipe row, buttons (all kinds), search field, segmented control, filter chip + pull-down menu, sheet (detents, grabber, drag to dismiss, focus trap), form rows (text, multiline, picker, switch, stepper), alert, spinner, progress bar, step progress, toast, connection banner, skeleton rows, empty state, tag chips and badges, thumbnail and recipe hero.
- Done when: a hidden dev route (for example `#/ui`) shows every component in light and dark mode at 393 px.

### Step 3: Navigation shell
- Tab bar with **Library**, **Discover**, **Classes** (DESIGN.md 3.1). Classes shows the pending/activity badge.
- Each tab keeps its own stack and scroll position; tapping the active tab pops to root, then scrolls to top. Use real `<a href>` routes (update `src/lib/useRoute.ts`).
- Push/pop transitions and edge-swipe back (DESIGN.md 2.8, 5.3). Tab bar hidden on pushed and full-screen screens.
- Move the old entry points: **Add** tab → **+** sheet in the Library toolbar; **Favorites** tab → All | Favorites segment in Library; **Queue** → toolbar button with an active-jobs badge; **Account** → avatar button opening a sheet; **Classes** top-bar button → tab.
- Update `appflow.html` (new tabs, sheets and entry points) and bump "Last reviewed".
- Done when: every existing screen is reachable through the new navigation, back gestures work, and /appflow matches.

### Step 4: Library
- Per DESIGN.md 4.1: toolbar (Queue + Add capsule, Account avatar), large title, search field, All | Favorites segment, filter chips (Meal, Cuisine, Diet, Allergens) with pull-down menus, recipe list with count header, skeletons, the three empty states.
- Backend (only what is missing): `meal_types`, `diet_tags`, `allergens` and `base_servings` in the extraction output, validated with empty fallbacks (never fail an extraction because of them); a one-off backfill from stored recipe text (no re-download); `GET /api/recipes?q=&meal=&cuisine=&diet=&allergen=` with AND filters. Check what already exists in `server/` first.
- Done when: search, segment and filters combine correctly with real recipes; the heart toggles a favorite; signed-out Favorites shows the sign-in gate.

### Step 5: Add recipe, manual entry and edit
- Add sheet per DESIGN.md 4.5: From link | Paste text, Paste button, extractor status footnote, latest-job card, the outcome rules (DESIGN.md 6.1) including the "Link already tried" alert.
- Manual entry / Edit sheet per DESIGN.md 4.6, with validation errors as red group footers.
- `share_target` in the manifest opens the Add sheet with the link filled in.
- Update `appflow.html` if any outcome changes.
- Done when: every import outcome (new, already queued, already saved, already failed, manual entry) behaves as in 6.1, and queueing works with the extractor offline.

### Step 6: Recipe detail and Cook mode
- Recipe detail per DESIGN.md 4.2: hero, title block, tags + "+ Tag" sheet, Start cooking, your rating, ingredients with servings stepper and unit/amount sheets, nutrition card, steps, sources sheet, More menu, Delete (owner/admin) with alert.
- Cook mode per DESIGN.md 4.3, with wake lock and swipe between steps.
- Done when: changing servings scales every amount and kcal (per-portion nutrition stays fixed); rating, tags and favorite save.

### Step 7: Queue
- Per DESIGN.md 4.4: summary card, YOUR RECIPE card with step progress, IN THE QUEUE list ("You" chip, "Waiting for the recipe extractor" when it is offline), COULDN'T BE EXTRACTED (LAST 24 H) with Enter manually, empty state. Completed jobs are not listed; they show a toast instead.
- Reuse the 2-second polling with back-off. `GET /api/queue` must return `is_mine` and shortened links only.
- Pull-to-refresh.
- Done when: a real extraction shows its stage moving and its position changing, and a finished job raises the "Recipe ready" toast.

### Step 8: Account and its screens
- Account sheet per DESIGN.md 4.7 (signed out gate, sign in / create account, signed in). History (4.8), Privacy (4.15), Admin reports (4.16), Delete account flow.
- Done when: sign in, sign out, create account and delete account work from the sheet; admin-only rows show only for the admin.

### Step 9: Discover, Classes and outside-the-tabs screens
- Discover (4.9), Classes (4.10), Class detail with Cook-Alongs / Gallery / Families / Settings and Presentation (4.11), Notifications (4.12), Public recipe with the bottom banner (4.13), Join (4.14), Not found (4.17).
- Behaviour follows `DESIGN/Recipetor classroom groups build instructions.md`.
- Update `appflow.html`.
- Done when: every route in the DESIGN.md 4 navigation map renders in v2 and /appflow matches.

### Step 10: PWA shell
- Per DESIGN.md 5: viewport and Apple meta tags, manifest (`standalone`, `portrait`, `--bg` colors, maskable icons, `share_target`), splash screens light/dark, `100dvh` and safe areas, tap highlight / touch-callout / overscroll rules, offline behaviour with disabled actions and the connection banner. Update the service worker cache for the new CSS and icons.
- App icon: waits for the new mark (DESIGN.md 9).
- Done when: installed on an iPhone, the app opens standalone with the right splash, status bar and icon, and works offline for recently opened recipes.

### Step 11: QA pass
- Contrast 4.5:1 in light and dark; 44 × 44 hit areas; visible keyboard focus; no horizontal scroll at 360 px; reduced motion/transparency/contrast; screen-reader labels on icon buttons; sheets and alerts trap focus and close with Esc.
- `grep` check: no hex colors, px font sizes or radii outside the token files; no emoji icons.
- Fix findings, then list anything that still differs from DESIGN.md.

## Status after step 11 (2026-11-30)

All 11 steps are built on `design/ios-native`. Checked at 360 px in light and dark: no horizontal overflow, every control named and at least 44 × 44, visible focus ring, no hex colors / px font sizes / numeric radii outside the token files, no emoji icons. Text contrast is at least 4.5:1 except where noted in DESIGN.md 8.

Still different from DESIGN.md:
- **Scrolling (5.2):** screens scroll the window, not their own scroll container. The bars are sticky/fixed and the body doesn't bounce, so it looks the same; scroll position is remembered per screen in code.
- **Edge swipe (5.3):** the screen follows the finger, but the previous screen is not drawn underneath it (plain background).
- **Optional extras not built:** swipe actions on recipe rows, long-press context menu, swipe-up to dismiss a toast (tap dismisses).
- **Edit recipe (4.6):** ingredients are edited one at a time from the recipe screen (unit and amount sheets), not in the Edit sheet, as before.
- **History (4.8):** lists recipes you added or edited (what the server records), so the empty state says "Recipes you add or edit appear here".
- **Discover (4.9):** there is no popularity data, so the carousel shows the newest recipes with photos and the list is "New" only.
- **Class detail (4.11):** Settings opens as a sheet rather than a pushed screen; the class cookbook is the existing full-screen print view; "Present" is a button above the gallery.
- **Public recipe banner (4.13):** the button is **Save** (adds it to your library) rather than **Open**, since the page is already in the app.
- **Placeholders and focus ring:** `--label-2` and `--tint-text` instead of `--label-3` and `--tint`, for contrast (DESIGN.md 8 updated).
- **Paste button (4.5):** browsers only allow clipboard reads on https, so it shows on the live site but not on a plain-http preview.
- **App icon and splash screens:** rendered from the current mark; rerun `scripts/render-pwa-assets.mjs` when the new one arrives.
- **Leftover v1 CSS:** `src/App.css` still holds rules for v1 screens that no longer exist; they are unused and can be removed in a cleanup.

## DESIGN.md 2.1 (2026-12-02)

Built on top of the steps above:
- **+ button (3.1):** a round 62 px button to the right of the tab bar, on every tab, opens the Add sheet. The Library toolbar keeps only the Account avatar (in the iOS home-screen app it still moves down into Safari's button row).
- **Queue (4.4, 4.5):** no longer a pushed screen. YOUR RECIPE, IN THE QUEUE and COULDN'T BE EXTRACTED sit in the Add sheet under the extractor status (`src/features/QueueSections.tsx`). Adding a new link or text clears the field and keeps the sheet open; an already-queued link (server answers 200 with a job, not 202) scrolls to that job. The summary card, the empty state and the queue's pull-to-refresh are gone.
- **Queue status card (3.14):** in Library while jobs are active; tapping it opens the Add sheet.
- **Favorites (3.7, 4.1):** a toggle chip, first in the chip row, replaces the All | Favorites segment; Clear also turns it off. The count header reads "N FAVORITES" while it is on.
- **Titles (3.2):** Library's large title is "Library".
- The tab bar and + button also hide while a sheet is open.

Steps 3, 4, 5 and 7 above describe the 2.0 layout; DESIGN.md is the reference.

## DESIGN.md 2.2 (2026-12-03)

Replaces the 2.1 "+ next to the tab bar":
- **Tab bar (3.1):** five tabs, Library · Discover · Add · Classes · You. Add is a tinted capsule that opens the Add sheet over the current tab and is never selected. Classes' badge counts join requests in classes you admin; You's badge counts unread notifications (both from `GET /api/classes`).
- **No top bars (3.2):** root screens show only the Large Title, which scrolls away. Pushed screens keep floating glass buttons with no bar behind them. A status-bar fade sits under the clock on every screen; on Recipe detail with a photo it appears once the hero has scrolled past.
- **You (4.7):** new tab at `/you` (`src/features/YouScreen.tsx`). The profile row opens a small sheet to change your name (`PATCH /api/auth/profile`). Notifications, History (now the `/history` route) and Admin reports are pushed in the You tab. Sign in, create account, codes and the delete password step stay in the Account sheet.
- **Classes (4.10):** no toolbar; "YOUR CLASSES" header, then Join with a code and Create a class rows.
- **Build label (3.15):** `vite.config.ts` defines `__COMMIT__` from `git rev-parse --short HEAD`; shown top right on every screen.
- Removed: the Library Account button, the iOS web-app bottom-row placement (`useWebAppBottomChrome`) and the temporary viewport diagnostics.
- Opening a recipe from History switches to Library, as opening one from a class does.

## Add as a tab (DESIGN.md 2.2 adjustment, 2026-12-04)

- **Add (4.5)** is a normal tab at `/add`, no longer a sheet: Large Title "Add", From link | **Type freely**, the extractor status, then the queue sections. The tab shows the selected lens like the others; its capsule stays orange. Pull-to-refresh reloads the queue.
- The Library queue status card, the "Add recipe" empty-state button and the share target (`/share` → `/add`) all go to the Add tab. A new or already-queued link stays on Add; an already-saved one opens the recipe in Library.
- Type freely: placeholder "Type the recipe any way you like: name, ingredients, steps…", footer "No need to format it. We'll sort it into ingredients and steps." (the character count appears past 80% of the limit). It still needs an account.

## Every page (2026-12-04)

DESIGN.md now applies to every page, not only the app (see CLAUDE.md, "Every page follows DESIGN.md"):
- **Telemetry** (`telemetry.html`, `src/pages/telemetry.js`): Large Title, no top bar, inset grouped sections in columns on wide screens, form rows for sign in, a large sheet for logs, alerts instead of browser dialogs, status-bar fade and build label.
- **App flow** (`appflow.html`, `src/pages/appflow.css`): DESIGN.md tokens and text styles (dark mode included), Large Title, fade and build label.
- Both are Vite pages loading `src/pages/page.ts` (tokens, type, base, shell and component CSS). The base element styles moved from `src/App.css` to `src/styles/base.css` so the pages share them.
- **Missing public recipe** (`/r/:id`): the server returns the app shell with a 404, so the app's own "This recipe isn't available" screen shows. The plain fallback (no build present) uses the 2.1 colors and no emoji.

## Account pages (DESIGN.md 4.7.1, 2026-12-24) — built

Mockups: `DESIGN/2026-12-24_1247/` (`SignIn`, `CreateAccount`, `ConfirmEmail`, `ForgotPassword`, `NewPassword`, `Profile`, `You`; `Safari…` and `Pt…` versions; `Flows.html` is the map). Built in this order:

1. **Pages instead of the sheet:** move the sign in, create account, verify, forgot and reset views of `src/features/AccountSheet.tsx` to flat You-level screens with routes, following Classes › Join (`ClassFormScreens.tsx`). Point the gates on You, Add, Classes and Join at them, and keep the return to Add with the kept link. The password step for Delete account stays a sheet.
2. **8-character passwords:** the checks in `AccountSheet.tsx`, register and reset in `server/index.js` (and the store, if it checks too), and the "6 characters" strings in `en.json` and `pt-BR.json`. Sign in must keep accepting older, shorter passwords.
3. **Profile page:** replaces the name sheet on You. First name works with today's `PATCH /api/auth/profile`; Delete account moves here from You.
4. **New server work for Profile:** change password (checking the current one), and change email: keep the new address as pending, send it a code, and replace the old one only when the code is entered. No profile photo for now.
5. Update `appflow.html` in the same commit (screens, sheets and sign-in gates change), and check the pages in both languages, light and dark.

Units on You (4.7) was already built.

How it was built (`src/features/AccountScreens.tsx`, `DeleteAccountSheet.tsx`; routes `/you/sign-in`, `/you/create-account`, `/you/confirm-email`, `/you/forgot-password`, `/you/new-password`, `/you/profile`):
- **After signing in:** You, or Add with the kept link. Not in DESIGN.md: sign-in started from a class invite or a shared recipe link returns there, since the link would be lost otherwise.
- **An open recipe form** stays open, out of sight, while an account page shows, so nothing typed is lost.
- **Waiting for a code** survives a page reload (session storage). An account page opened by someone it isn't for sends them to the right one.
- **Changing the email:** `PATCH /api/auth/profile` answers with `pendingEmail`; `POST /api/auth/confirm-email-change` and `/resend-email-change` finish it (table `email_changes`). A code lasts 15 minutes and 5 wrong tries.
- **Breadcrumb titles** that don't fit on one line (You › Forgot password on narrow phones) shrink just enough to fit.

## Not designed yet (do not build until I send the design)

iPad, desktop, foldable and landscape layouts; the new app icon; widgets and shortcuts. Open decisions are in DESIGN.md section 9 (accent color is proposed as orange; build with it unless I say otherwise).
