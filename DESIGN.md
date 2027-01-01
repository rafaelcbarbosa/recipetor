# Recipetor Design Spec

**Version 2.2 (approved for implementation, 2026-12-03; updated 2026-12-24).** Version 2 (2026-11-29) replaced the previous design completely: new colors, type, components and navigation. Only the name **Recipetor** is kept. Behaviour and data rules (sections 6–8) carry over from v1.

**Changes in 2.2** (everything else is unchanged from 2.0):

- **All navigation lives in one bottom bar with five tabs:** Library · Discover · **Add** · Classes · **You** (3.1). Nothing is pinned to the top of root screens: no toolbar buttons, no account circle, no collapsing glass bar (3.2).
- **Scrolling:** the Large Title scrolls away with the content, and a soft fade under the status bar keeps content from colliding with the clock (3.2).
- **Add** is the center tab, a normal screen like the others (no sheet): add from a link or **type freely**, with the queue below (4.4, 4.5). Library shows a **queue status card** while jobs are active (3.14).
- **You** is a new tab that replaces the Account sheet: profile, Notifications, History, Privacy, an Admin group (Telemetry, App flow), Sign out (4.7). Notifications move here from Classes.
- **Classes** loses its toolbar. "Join with a code" and "Create a class" become rows under the class list that open the flat screens "Classes › Join" and "Classes › Create" (4.10).
- **Favorites** is the first filter chip in Library instead of an All | Favorites segmented control (3.7, 4.1).
- Root screens are titled after their tab: Library's Large Title is "Library", not "Recipetor" (3.2, 4.1).
- A gray **build label** with the short git commit shows at the top right of every screen (3.15).
- **Languages:** English and Portuguese (Brazil). The app follows the phone's language, with a **Language** setting on You; recipes are translated automatically and show "Translated from … · Show original" (2.9, 4.2, 4.7).
- **Recipe detail:** "Watch the original videos" (with "Added by {name}") moves near the top and opens a new **Original videos** page for Instagram, Facebook and other sources (4.2, 4.2.1). Classes drops its "YOUR CLASSES" header (4.10).
- **Pushed screens have no top controls.** Back and actions move to an **action bar** at the bottom, in the tab bar's place (3.2, 3.16; Recipe detail 4.2, Class detail 4.11).
- **iPad and desktop:** a wide layout that matches the phone design: sidebar with the five destinations, list column, detail pane (4.20).
- **Safari controls:** how the layout behaves when iOS shows its minimal browser controls (5.1).
- **Discover** is drawn in the canvas (4.9). **"Start cooking" is removed** from Recipe detail, so Cook mode is on hold (4.2, 4.3).
- **Home Screen app:** tablets turn sideways, launch screens for iPad, long-press shortcuts and install screenshots (5.1); a **New version ready** banner (3.11, 5.5); **push notifications** with the unread count on the app icon (4.12, 5.6).
- **Telemetry** (admin) is redesigned as a desktop-only dashboard: status strip, six key numbers, charts for loads, devices and extraction times, and tables (4.18, 6.3). Added 2026-12-10.
- **Account pages:** Sign in, Create account, Confirm email, Forgot password, New password and Profile are flat screens under You instead of sheets. Delete account moves from You into Profile, and new passwords need at least 8 characters (4.7.1). Added 2026-12-24.

The build order is in `UI-IMPLEMENTATION.md`. The reference mockups are the **Recipetor redesign** canvas (Library, Library scrolled, Discover, Add, Add signed out, Recipe, Recipe › Edit, Original videos, Share to Recipetor, Classes, Classes › Join, Classes › Create, Class detail, You, You signed out, You › Sign in, You › Create account, You › Confirm email, You › Forgot password, You › New password, You › Profile, and the map "How the screens connect"; each phone screen in light and dark, drawn with the iOS status bar and home indicator). The canvas has four pages: **Home Screen app** (full screen, the target), **Português (Brasil)** (every phone screen in Portuguese, 2.9), **With Safari controls** (the same screens when iOS adds its minimal browser controls, 5.1) and **Admin · Telemetry (desktop)** (4.18). The mockups in `DESIGN/` (`Recipetor – Library, Recipe & Queue`) show v1 and are superseded: use them for screen content only, never for colors, type, radii or navigation.

**Goal:** on an iPhone, Recipetor should look and feel like a native iOS app (iOS 26 "Liquid Glass" design language), even though it is a PWA built with plain web tech (Vite + TypeScript, Capacitor-ready).

**Rules for whoever implements this**

- Every value used in CSS must come from a token in section 2. No one-off sizes, colors or radii.
- Every piece of text uses one of the 11 text styles in 2.2. Nothing else.
- Every screen is built from the components in section 3. If a screen needs something that is not there, add it to this file first.
- Where this file says nothing, ask.

---

## 1. Why the redesign (audit of v1, 2026-11-29)

Measured in `src/App.css` (3,058 lines) and the screens in `src/`:

| Problem | Evidence |
|---|---|
| Too many font sizes | 17 sizes in use (11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 28, 32, 34, 40, 48) plus one `17px !important`. |
| Inconsistent screen titles | Library title is the brand at 17 px; Add and Favorites use a 20 px heading; Queue and History use a centered 17 px h1; recipe detail 26 px; public recipe 28 px; Discover's title is 14 px; other screens use 34 / 40 / 48 px. |
| Too many radii | 17 different `border-radius` values (2, 4, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 26, 28, 32, 999 px, 50%). |
| Too many colors | 17 hard-coded hex colors on top of the tokens. |
| Mixed alignment | Some titles centered, some left-aligned, with no rule (9 `center`, 12 `left`, 1 `right`). |
| Mixed controls | Glass round buttons in some top bars and plain round buttons in others; close buttons vary from sheet to sheet; emoji used as icons ("👩‍🍳 Cook mode", "🌍 Discover"). |
| Non-native navigation | "Add" is a tab (on iOS, creating something is a **+** button that opens a sheet); Favorites is a tab rather than a filter; Classes, Queue and Account are crowded into a 3-button top bar. |
| Many screens with no spec | Discover, Classes, Class detail, Join, Notifications, Privacy, History, Cook mode and Public recipe were not covered in v1. |

v2 fixes these with a closed type scale, one radius set, semantic colors with dark mode, one way to build each kind of screen, and an iOS navigation model.

---

## 2. Foundations

### 2.1 Color

Semantic tokens only. Values follow Apple's system colors, using Apple's *increased-contrast* variants where the standard ones fail WCAG 4.5:1 for text. Dark mode is required: follow `prefers-color-scheme`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F2F2F7` | `#000000` | Page background (grouped) |
| `--surface` | `#FFFFFF` | `#1C1C1E` | Grouped lists, cards, sheets |
| `--surface-2` | `#F2F2F7` | `#2C2C2E` | Elements inside a surface (nested fields, image placeholders) |
| `--label` | `#000000` | `#FFFFFF` | Primary text and icons |
| `--label-2` | `#6C6C70` | `#AEAEB2` | Secondary text, subtitles, section headers |
| `--label-3` | `rgba(60,60,67,.30)` | `rgba(235,235,245,.30)` | Placeholders and disabled only (never content) |
| `--separator` | `rgba(60,60,67,.29)` | `rgba(84,84,88,.65)` | 0.5 px hairlines |
| `--fill` | `rgba(118,118,128,.12)` | `rgba(118,118,128,.24)` | Search field, idle chips, steppers, progress tracks |
| `--tint` | `#FF9500` | `#FF9F0A` | App accent for **graphics**: icons, selected tab, stars, progress |
| `--tint-text` | `#C93400` | `#FF9F0A` | Accent for **text and filled buttons**: links, text buttons, filled button background |
| `--on-tint` | `#FFFFFF` | `#000000` | Label on a `--tint-text` fill |
| `--tint-soft` | `rgba(255,149,0,.15)` | `rgba(255,159,10,.20)` | Tinted button background, selected chips, active row highlight |
| `--green` | `#248A3D` | `#30D158` | Success, "connected", protein bar |
| `--red` | `#D70015` | `#FF453A` | Destructive actions, errors, badges |
| `--indigo` | `#5856D6` | `#5E5CE6` | Fat bar |
| `--scrim` | `rgba(0,0,0,.35)` | `rgba(0,0,0,.55)` | Dim behind sheets and alerts, and behind labels laid over photos |
| `--media-bg` | `#000000` | `#000000` | Full-screen photo viewer and Presentation mode |
| `--on-media` | `#FFFFFF` | `#FFFFFF` | Text and icons on `--media-bg`, on photos, and on `--red` badges |

The single accent is orange: it is food-friendly and it is an iOS system color. Never use `--tint` (`#FF9500`) for text on light backgrounds (it is 2.2:1).

`<meta name="theme-color">` is set twice, with `media="(prefers-color-scheme: light|dark)"`, to `--bg`.

### 2.2 Typography

Font stack: `-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, sans-serif` (renders SF Pro on Apple devices). Use `-webkit-font-smoothing: antialiased`. Big numbers (kcal, timers, step numbers) use `ui-rounded, -apple-system, system-ui, sans-serif` (SF Pro Rounded) with `font-variant-numeric: tabular-nums`.

**These 11 styles are the only text styles.** They mirror iOS Dynamic Type at the default size. Sizes and line heights are in px, tracking is letter-spacing.

| Style | Size / line | Weight | Tracking | Used for |
|---|---|---|---|---|
| Large Title | 34 / 41 | 700 | 0.37px | Root screen titles (one per tab) |
| Title 1 | 28 / 34 | 700 | 0.36px | Recipe title, Cook mode step text |
| Title 2 | 22 / 28 | 700 | 0.35px | Empty-state titles, alert-sized headlines |
| Title 3 | 20 / 25 | 600 | 0.38px | Content section headings (Ingredients, Steps, Nutrition) |
| Headline | 17 / 22 | 600 | -0.43px | Inline nav title, row titles, sheet titles, button labels |
| Body | 17 / 22 | 400 | -0.43px | Paragraphs, inputs, menu items, list values |
| Callout | 16 / 21 | 400 | -0.31px | Recipe step text, explanatory text in cards |
| Subheadline | 15 / 20 | 400 | -0.23px | Row subtitles, meta lines, alert messages |
| Footnote | 13 / 18 | 400 | -0.08px | Section headers (uppercase), helper text under groups, chips |
| Caption 1 | 12 / 16 | 400 | 0 | Timestamps, small labels under bars |
| Caption 2 | 11 / 13 | 500 | 0.07px | Badges, tab-bar labels (10/12 for tabs, see 3.1) |

- Weights in use: 400, 600, 700. Weight 500 is used only for control labels (segmented control, tab labels, chips, badges).
- Any style may be bolded to 600 for emphasis inside a line (e.g. the amount in an ingredient row). No other size changes.
- Inputs must use Body (17 px). Anything under 16 px makes iOS Safari zoom when the field is focused.
- Text scales with the user's browser text size: keep the 16 px root and write sizes in `rem` (17 px = 1.0625rem, 34 px = 2.125rem).

### 2.3 Alignment

- All text is **leading-aligned (left)**. Exceptions, and only these:
  - inline nav-bar titles and sheet titles (centered between the bar buttons);
  - empty states, sign-in gates and alerts (centered);
  - numbers in a trailing column (right-aligned, tabular figures).
- Content inside a group lines up on one leading edge: 16 px from the group's edge, or the text start after a leading thumbnail or icon. Separators start at that same edge.
- Icons in rows are vertically centered with the row's first line of text when the row has one line, and with the whole text block when it has two.

### 2.4 Spacing and layout

- 4 px grid. Allowed spacing values: **4, 8, 12, 16, 20, 24, 32**.
- Screen gutter: 16 (20 when the viewport is 428 px or wider: Plus / Pro Max).
- Space between sections (groups/cards) on a screen: 32. Between a section header and its group: 8. Between a group and its footer note: 8.
- Inside a group: row padding 16 horizontal, 12 vertical (minimum row height 44).
- Fluid layout from 360 to 440 px wide. Design baseline: iPhone 16/17 (393 × 852). Check Pixel 9 (412 × 915) too.
- Phones: content max-width 600 px, centered. From 768 px wide, use the wide layout (4.20).

### 2.5 Shape

| Token | Value | Use |
|---|---|---|
| `--r-group` | 24 | Inset grouped lists, cards, the hero card |
| `--r-media` | 12 | Thumbnails and in-row images |
| `--r-sheet` | 34 | Sheet top corners, alerts, menus (menus use 20) |
| `--r-field` | 12 | Multiline text areas |
| `--r-menu` | 20 | Pull-down menus |
| `--r-capsule` | 999 (height / 2) | Buttons, chips, search field, segmented control, tab bar, steppers, progress bars, circles |

Nothing else: no 2, 9, 11, 14, 18 or 26 px radii. Where the browser supports it, use `corner-shape: squircle` for continuous (Apple-style) corners. It is an enhancement only.

### 2.6 Materials ("glass")

Used only for things that float over content: tab bar, toolbar buttons on pushed screens and sheets, menus, toasts, the connection banner. There is no glass top bar anywhere (3.2).

```css
--glass-bg: rgba(255,255,255,.72);            /* dark: rgba(30,30,32,.62) */
--glass-blur: saturate(180%) blur(24px);
--glass-edge: inset 0 0 0 .5px rgba(255,255,255,.6), inset 0 1px 0 rgba(255,255,255,.5);
                                              /* dark: inset 0 0 0 .5px rgba(255,255,255,.12) */
--glass-shadow: 0 8px 24px rgba(0,0,0,.10), 0 1px 3px rgba(0,0,0,.08);
```

- Apply `backdrop-filter` and `-webkit-backdrop-filter`.
- Fallback when blur is unsupported, or under `prefers-reduced-transparency: reduce`: solid `--surface` with `--glass-shadow`.
- Cards and lists are **not** glass. They are solid `--surface` on `--bg`, with no shadow and no border.

### 2.7 Icons

- SF Symbols may not be used on the web (Apple's license limits them to apps on Apple platforms). Use **Lucide** at stroke **1.75**, round caps and joins. It is the closest match to SF Symbols "regular". The paths are copied into `src/ui/Icon.tsx` (ISC license), so the server build needs no extra package; add new icons there.
- Sizes: 17 (inline with text, e.g. search), 20 (toolbar buttons), 24 (tab bar, row leading icons), 28+ only in empty states.
- Filled variants only for selected state: favorited heart, filled stars, selected tab icon.
- **No emoji as icons.** Emoji are fine inside user content.
- Decorative icons get `aria-hidden="true"`; icon-only buttons get `aria-label`.

App icon: the **burrito mark** (`/recipetor.svg`, also `/favicon.svg`) stays the app icon (decided 2026-12-09; the earlier plan for a new orange mark is dropped). Exports: 180 px `apple-touch-icon`, 192/512 manifest icons, plus a maskable variant.

**Dark mode app icon:** the full-bleed icons have a dark twin on `#1C1C1E` (dark `--surface`, not pure black, so the tile still reads on a black wallpaper): `apple-touch-icon-dark.png` (180) and `icon-maskable-512-dark.png`, listed in `manifest-dark.webmanifest` (background and theme `#000000`). The transparent 192/512 icons serve both modes. Neither the manifest nor `apple-touch-icon` can switch by color scheme, so the page points both links at the dark versions while the device is in dark mode (`src/lib/pwaIcon.ts`): the icon follows the mode the phone is in when the app is added to the Home Screen or installed. Rendered by `scripts/render-pwa-assets.mjs` (`--icons` renders only the icons).

**The app icon inside the app** (decided 2026-12-09): it is drawn from the same source as the Home Screen icon (`/recipetor.svg`, the burrito mark), so in-app and Home Screen always match, and it appears in only two places: the wide-layout sidebar (4.20), drawn at 60 px in a 36 px slot, and the signed-out **You** gate (4.7), 72 px. It is the artwork itself, with no orange tile or other background behind it. It is **not** put in front of page titles on iPhone: iOS apps show plain Large Titles (Mail, Notes, Photos), the person has just tapped the icon to open the app, the same mark would repeat on all five tabs, and it would push the title off the 16 px edge that the search field and lists share. Launch screens (5.1) already show it on every start.

### 2.9 Languages

Recipetor ships in **English (`en`)** and **Portuguese, Brazil (`pt-BR`)**. More languages can be added later without design changes.

- **Choosing:** by default the app follows the phone or browser language (`navigator.languages`: any `pt` → `pt-BR`, anything else → `en`). **You › Language** (4.7) overrides it: *Same as phone*, *English*, *Português (Brasil)*. Language names are always written in their own language. The choice is saved on the account (signed in) or on the device (signed out) and applies at once, without a reload.
- **Interface text:** every string lives in one file per language (`src/i18n/en.json`, `src/i18n/pt-BR.json`), keyed by meaning, not by English text. No text in code or CSS. Plurals and numbers in strings use ICU messages (`{count, plural, one {# recipe} other {# recipes}}`). `<html lang>` follows the current language.
- **Formatting:** numbers, dates, times and durations go through `Intl` with the current language: Portuguese uses a decimal comma and a thousands dot ("4,6", "1.420 kcal") and day-month dates ("12 dez."). Units keep their symbols (g, ml, kcal, min); spoon measures are spelled out ("2 col. chá").
- **Room for longer text:** Portuguese runs about 20–30% longer than English. Never set a fixed width on text; labels in fixed columns get room for the Portuguese (the nutrition labels column is 96, not 72); titles may wrap to two lines (Title 1 headings) but tab labels must stay one word (Biblioteca, Descobrir, Adicionar, Turmas, Você fit at 10/12). Check every new screen in both languages: the canvas has a **Português (Brasil)** page with every phone screen.
- **Recipes are translated automatically.** When a recipe is saved (extracted, typed or edited), the server detects its language and translates title, description, ingredient names and steps into every supported language with the local AI extractor, keeping amounts and units as numbers. Each version is stored; the reader sees the one for their language.
  - A translated recipe shows, under the meta line, a Footnote line in `--label-2`: `globe` 15 + "Translated from Portuguese · **Show original**" ("Traduzida do inglês · **Ver original**"); **Show original** (`--tint-text`) switches that recipe to its original text, and becomes **Show translation**. Recipes already in the reader's language show nothing.
  - Search matches the reader's language and the original.
  - Editing changes the version being viewed, which becomes the new original; the others are retranslated.
  - Proper names and dish names that are commonly kept (Moqueca, Shakshuka, Carbonara) may stay as they are; the translator is told to keep them.
- **People's content** (class names, Cook-Along prompts, notes, child names) is never translated.

### 2.10 Units

**You › Units** (4.7) chooses how ingredient amounts are shown: *As written* (default), *US (cups, oz)* or *International (g, ml)*. It is kept on the device and applies at once, without a reload, on the recipe, in Cook mode and in a class cookbook.

- **US** shows g / kg / mg in oz (lb from 1 lb) and ml / l in tsp (under 1 tbsp), tbsp (under ¼ cup) or cups.
- **International** shows oz / lb in g (kg from 1 kg) and cups, fl oz, pints, quarts and gallons in ml (l from 1 l). Teaspoons and tablespoons stay, since metric kitchens use them too.
- Units already in the chosen system, counts (piece, clove…) and unknown units stay as written. Weight never turns into volume or the other way round.
- Rounded for cooking: oz, tsp and cups to the nearest ¼, tbsp to ½, oz from 10 and g or ml from 10 to whole numbers, from 100 to 5; kg and l to two decimals.
- Only the display changes: editing, the Amount & Unit sheet and the saved recipe keep what was written.

### 2.8 Motion

- Push / pop: new screen slides in from the right over 350 ms, `cubic-bezier(.32,.72,0,1)`; the previous screen moves 30% left and dims slightly. Pop reverses it. Edge-swipe from the left 24 px pops (see 5.3).
- Sheets: slide up 400 ms with the same curve; the scrim fades in.
- Buttons: pressed state = opacity .6 (text buttons) or scale .97 (filled buttons and cards), 100 ms. No hover effects on touch devices (`@media (hover: hover)` only).
- Use the View Transitions API where available, CSS transitions otherwise.
- `prefers-reduced-motion: reduce` → crossfade 200 ms, no slides or scaling.

---

## 3. Components

Every screen is composed only of these.

### 3.1 Tab bar

Floating Liquid Glass capsule.

This is the app's only navigation on root screens: every top-level destination and the main action live here, within thumb reach.

- Position: fixed, left/right 16, bottom `max(env(safe-area-inset-bottom), 12px)`. Height 62, glass, padding 4.
- Five tabs share the width equally (about 70 px each on a 390 px screen, so labels stay one short word). Each: icon 24 + label (10 / 12, weight 500), stacked, gap 2.
- Unselected: `--label` icon (outline) and label. Selected: `--tint` filled icon and label, on a `--fill` capsule behind the tab (the "lens").
- Tabs, in order:
  1. **Library** (book-open).
  2. **Discover** (compass).
  3. **Add** (center): instead of an icon, a 32 × 28 capsule in `--tint-text` with `plus` 20 at stroke 2.2 in `--on-tint`, label "Add" under it. It is a normal tab: it switches to the Add screen (4.5) and shows the selected lens and `--tint` label like the others (the capsule stays orange). `aria-label="Add recipe"`. Signed out, it switches to the You tab (4.7) instead, where people sign in, with the toast "Sign in to add a recipe."; no sheet opens.
  4. **Classes** (users). Red badge: pending join requests in classes you admin.
  5. **You** (circle-user). Red badge: unread notifications.
- Badges sit top-right of the icon (top 3, left 50% + 5), per 3.2.
- The tab bar is hidden on pushed screens (recipe detail, class detail, history…), where the action bar (3.16) takes its place, in sheets, and on full-screen modes (Cook mode, presentation).
- Scroll areas get bottom padding of 62 + bottom offset + 16, so the last row can clear the bar.

### 3.2 Navigation bar

- **Root screens** (one per tab): no bar and no toolbar buttons. The Large Title (34/700) with the tab's name ("Library", "Discover", "Classes", "You") is the first thing on the page, leading-aligned at the gutter, top = `env(safe-area-inset-top) + 8`. It scrolls away with the content; nothing collapses into an inline title. Any action a root screen needs goes in its content (a row or a button), never in a top bar.
- **Status-bar fade** (all screens): a fixed, non-interactive layer at the top, height `env(safe-area-inset-top) + 22px`, `linear-gradient(var(--bg) 62%, transparent)`, so scrolled content fades out under the clock instead of colliding with it. No glass, no blur, no separator line. It is invisible while the page is at the top, so the title is never covered, and fades in with the scroll over the first 32 px (opacity follows the scroll position, no timed animation). On a screen whose hero image is at the top (Recipe detail), it starts only once the image has scrolled past.
- **Pushed screens:** nothing at the top either. Back and the screen's actions live in the **action bar** at the bottom (3.16), where the tab bar would be. If the screen needs a visible name (Class detail), it is a heading in the content (Title 1, at the Large Title position), not a bar.
- **Toolbar buttons** (sheets only): glass circle 44 with a 20 px icon in `--label` (not tint). Two related buttons can share one glass capsule (88 × 44) with a hairline between them. The primary action of a sheet uses a `--tint-text` filled circle with an `--on-tint` checkmark.
- Badges on toolbar buttons: red `--red` capsule, min 18 × 18, Caption 2 600 white, top-right offset −4/−4; "9+" above 9.

### 3.3 Inset grouped list

The main container in the app. Recipe lists, queue, settings, forms, account and history all use it.

- Group: `--surface`, `--r-group`, `overflow: hidden`, margin 0 gutter.
- **Section header** (optional): Footnote, uppercase, `--label-2`, padding 0 16, 8 above the group. **Section footer** (optional): Footnote, `--label-2`, padding 8 16 0.
- **Row:** min-height 44, padding 12 16, gap 12. Parts, left to right: optional leading (icon 24 in a 30 × 30 rounded-7 colored tile, or thumbnail), text block (title in Body or Headline, optional subtitle in Subheadline `--label-2`), optional trailing (value in Body `--label-2`, chevron-right 14 in `--label-3`, switch, or a button).
- Separator: 0.5 px `--separator`, starting at the text's leading edge and running to the trailing edge. No separator after the last row.
- Tappable rows: pressed background `--fill`. A row that navigates shows a chevron; a row that runs an action does not.
- Destructive row: title in `--red`, no icon, centered only when it is the only row in its group (e.g. "Delete recipe").
- Swipe actions (optional, nice-to-have): swipe left on a recipe row reveals **Unfavorite** (`--indigo`) and, for owners, **Delete** (`--red`).

**Recipe row** (special row): thumbnail 60 × 60, `--r-media`, `--surface-2` placeholder with a 24 px `soup` icon in `--label-3`. Text: title (Headline, up to 2 lines), meta "Italian · Dinner · 30 min" (Subheadline, `--label-2`, 1 line), rating line (Footnote: filled star 13 in `--tint` + "4.6" 600 + "(128)" `--label-2`). Trailing: heart button 44 (icon 22, `--label-3` outline / `--tint` filled). Row padding 10 16; separator starts at 16 + 60 + 12 = 88.

### 3.4 Buttons

| Kind | Look | Use |
|---|---|---|
| Filled | Capsule, height 50, `--tint-text` bg, `--on-tint` Headline label | One primary action per screen or sheet ("Add to queue", "Save recipe", "Sign in") |
| Tinted | Capsule, height 50, `--tint-soft` bg, `--tint-text` Headline | Secondary action next to a filled one ("Create account") |
| Gray | Capsule, height 50, `--fill` bg, `--label` Headline | Neutral secondary ("Cancel" in forms) |
| Small | Same three kinds, height 34 (44 hit area), Subheadline 600, padding 0 14 | Inline actions in rows/cards ("Enter manually", "Try again") |
| Text | No background, `--tint-text` Body (or Headline when it is the main action) | Bar actions, "Add ingredient", links |
| Destructive | Text or row in `--red`; filled red only inside alerts | Delete, sign out, remove |

- Full-width buttons sit at the bottom of sheets/forms with 16 gutters; stacked buttons have a gap of 12.
- Disabled: 40% opacity, no pressed state. While a request is running, the label is replaced by a spinner (3.11) and the width stays the same.
- Every interactive element has a hit area of at least 44 × 44, even when its visual is smaller.

### 3.5 Search field

Capsule, height **44**, `--fill`, magnifying glass 17 `--label-2` at 14 px from the left (text starts at 40), Body text, placeholder in `--label-2` (see 8). While focused, a **Cancel** text button slides in on the right. A clear (×) button appears when there is text. Placed directly under the Large Title, and it scrolls with it.

**Control height and position (all screens).** Every single-line text box (search fields, the Add link field) and every segmented control is **44 tall**, so controls and text boxes line up. The first control under a Large Title sits **8 below the title**: top = `env(safe-area-inset-top) + 8 + 41 + 8` (116 px on a 393 × 852 iPhone), on Library, Discover and Add alike. On pushed screens without a Large Title (Class detail) the first control is placed at the same 116 px.

### 3.6 Segmented control

Capsule, height **44** (same as text boxes, see 3.5), `--fill` background, padding 3. Segments are of equal width, label Subheadline 15 / weight 500. The selected segment is a `--segment-thumb` capsule (`--surface` in light mode, `#636366` in dark mode, where `--surface` would vanish into the track) with `0 1px 3px rgba(0,0,0,.12)`, sliding 250 ms. Maximum of 4 segments; use a menu beyond that. Accessible as `role="tablist"` (if it switches views) or `role="radiogroup"` (if it filters).

### 3.7 Filter chips and menus

- **Chip:** capsule, height 32 (44 hit area), padding 0 12, Footnote 13 / 500, `--fill` bg, `--label` text, trailing `chevron-down` 13. With a value: `--tint-soft` bg, `--tint-text` text, and the label shows the value ("Dinner", "Italian +1").
- **Toggle chip** (Favorites): same capsule with a leading `heart` 13 and no chevron. Off: `--fill` bg, outline heart. On: `--tint-soft` bg, `--tint-text` label, filled heart. It is a `<button aria-pressed>`, not a menu.
- Chips sit in a horizontal scroll row (no wrapping), gap 8, gutters 16, scrollbar hidden.
- **Pull-down menu** (opened by a chip or a toolbar "more" button): glass, radius 20, min-width 220, max-height 60% of the viewport, anchored under its trigger. Items: height 44, padding 0 16, Body; selected items have a leading checkmark 17 in `--label`; multi-select stays open. Groups are separated by an 8 px `--separator`-colored gap. A destructive item is `--red`. Opens with a 200 ms scale-from-anchor animation. Must be keyboard and screen-reader accessible (`role="menu"` / `menuitemcheckbox`).

### 3.8 Sheets

- Bottom sheet over a `--scrim`. `--surface` background (`--bg` when its content is grouped lists), top corners `--r-sheet`.
- **Detents:** *medium* (about 50% of the viewport) and *large* (top at safe-area + 10). Forms open at large. Pickers and short choices open at medium.
- **Grabber:** 36 × 5, radius 2.5, `--label-3`, 5 from the top. The sheet drags down to dismiss (velocity or more than 35% of its height); a sheet with unsaved edits asks first (alert).
- **Header** (56 tall): leading close button (glass circle 44, `x` 20); centered title (Headline); trailing confirm (filled `--tint-text` circle 44 with a checkmark) when the sheet saves something. Long sheets keep the header pinned; content scrolls under it.
- Content uses grouped lists (3.3) and forms (3.9). The primary button, if any, is pinned at the bottom with safe-area padding.
- Focus is trapped inside; Esc closes; focus returns to the trigger.

### 3.9 Forms

iOS Settings style: fields live inside grouped rows, not as separate boxes.

- **Text row:** label (Body) on the left, fixed width 110; input (Body, right part, no border, transparent, placeholder `--label-2`, see 8) filling the rest. For long values, put the label as a section header and give the input the full row.
- **Multiline:** full-width row with a textarea, min-height 88, auto-growing.
- **Picker row:** label left, current value right in `--label-2` + `chevrons-up-down` 13; tapping opens a menu (3.7).
- **Switch row:** label left, iOS switch right (51 × 31, on = `--green`, knob white with shadow; built on `<input type="checkbox" role="switch">`).
- **Stepper:** capsule 100 × 32 (44 hit area), `--fill`, "−" and "+" halves with a hairline between them.
- Validation: the error shows as a section footer in `--red` (Footnote) under the group that has the problem; the row's label turns `--red`. Never use alert boxes for field errors.
- Keyboard: correct `type`, `inputmode`, `autocomplete` and `enterkeyhint` on every field.

### 3.10 Alerts and confirmation

- Centered card: width `min(300px, 100% − 48px)`, glass on the `--scrim`, radius `--r-sheet`, padding 20.
- Title (Headline, centered), message (Subheadline, centered, `--label`), then buttons: two side by side or up to three stacked, each a capsule of height 44. The default button is Filled, Cancel is Gray, destructive is filled `--red`.
- Use for: confirming destructive actions, "Link already tried", leaving a sheet or an edit screen (4.6) with unsaved edits. Nothing else.
- Destructive actions that are not one-tap reversible get an alert. Favorites and ratings do not (they undo with another tap).

### 3.11 Feedback

- **Spinner:** iOS-style activity indicator (8 tapered spokes, fading), 20 px default, `--label-2`. 
- **Progress bar:** capsule height 4, `--fill` track, `--tint` bar, animated width.
- **Step progress** (Queue): 4 progress bars in a row, gap 4, with Caption 1 labels below; finished and current = `--tint`, upcoming = `--fill`; the current label is `--label` 600, the others `--label-2`.
- **Toast / HUD:** glass capsule, top center at safe-area + 8, height 44, padding 0 16, icon 20 + Subheadline 600, auto-hides after 3 s, swipe up to dismiss, `role="status"`. Example: "Recipe ready: Carbonara" (tap opens the recipe).
- **New version ready** (5.5): same capsule, but just above the tab bar or action bar (bottom = the bar's clearance − 4), because it stays until tapped: `rotate-cw` 20 in `--tint`, "New version ready", then "Update" in `--tint-text`. Tapping anywhere on it updates and reloads. Hidden while the connection banner or a toast shows.
- **Connection banner:** same capsule, stays until a request succeeds, with a spinner and the message "Looks like the app is down… and Coxinha is definitely working on it. Go get a coffee and come back in a few." (2 lines allowed, radius 22).
- **Skeletons:** while a list loads for the first time, show 6 recipe rows with `--fill` blocks (thumbnail, 2 text bars) and a slow 1.2 s shimmer. Never a full-screen spinner.
- **Empty state:** centered in the free space: icon 48 `--label-3`, Title 2, Subheadline `--label-2` (max 280 wide), optional Filled button (auto width). Examples are in section 4.

### 3.12 Chips (tags) and badges

- **Tag chip** (display only): capsule, height 28, padding 0 10, Footnote 13 / 500, `--fill` bg, `--label`. The meal type chip is first and uses `--tint-soft` + `--tint-text`.
- **"You" chip** (queue): same look as the meal chip, Caption 1 600, height 22.
- **Position badge** (queue): capsule, `--tint-text` bg, `--on-tint` Subheadline 600, padding 2 10.
- **Count badge:** see 3.2.

### 3.13 Media

- Thumbnails: `object-fit: cover`, `--r-media`, `--surface-2` placeholder with a centered `soup` icon in `--label-3`.
- **Recipe hero:** full-bleed image under the transparent nav bar, height 300 + safe-area top, with a gradient `rgba(0,0,0,.35) → transparent` across the top 120 px so the status bar and build label stay readable. Pulling down stretches the image (scale from its top). Without an image: `--surface-2` with a 48 px icon, height 200.
- Images lazy-load with a 200 ms fade-in.

### 3.14 Queue status card

Shown in Library (4.1) only while at least one job is pending or processing; it disappears when the queue is empty.

- A one-row group (3.3): `--surface`, `--r-group`, padding 12 16, gap 12, full width between gutters.
- Leading: spinner (3.11) 20 px. Text: title (Headline) and subtitle (Subheadline `--label-2`). Trailing: `chevron-right` 14 in `--label-3`.
- Title: "Extracting 1 recipe · 2 waiting" (running count · waiting count; "Waiting for the recipe extractor" while it is offline).
- Subtitle, by the user's best position among their own jobs (`is_mine`): "Yours is being extracted" / "Yours is next" / "Yours is 4th in line". With no job of theirs: "From other families".
- Tap: switches to the Add tab (4.5), which shows the full queue.
- `role="status"` on the text, so changes are announced.

### 3.16 Action bar (pushed screens)

Replaces the top bar on every pushed screen: back and actions sit at the bottom, in the same place and shape as the tab bar.

- Position and look: same as the tab bar (3.1): fixed, left/right 16, bottom `max(env(safe-area-inset-bottom), 12px)`, height 62, glass, radius 31. Padding 0 8 0 4.
- **Leading: back button.** A capsule 54 tall: `chevron-left` 24 + the parent screen's name in Headline (`--label`), e.g. "‹ Library", "‹ Classes", "‹ You". Padding 0 16 0 10. `aria-label` is "Back to Library" etc.
- **Trailing: up to 3 icon buttons**, 48 × 54 hit area, icon 24 in `--label` (a selected state, e.g. favorited, uses the filled icon in `--tint`), gap 4. The last one is **More** (`ellipsis`) when the screen has a menu; its menu (3.7) opens upward from the bar.
- Scroll areas get bottom padding of 62 + bottom offset + 16, as with the tab bar.
- Sheets keep their own header (3.8); full-screen modes (Cook mode, presentation) keep their own controls.

### 3.15 Build label

The short git commit of the running build, so you can tell at a glance which version a device has loaded.

- Text: the 7-character hash (`git rev-parse --short HEAD`), injected at build time (Vite `define: { __COMMIT__: … }`). No "v" or prefix.
- Up to date? (decided 2026-12-10): the page asks GitHub for the latest commit on `main` (public repo, no token) on every page load, then, while the page stays open, again when it comes back to the front, at most every 5 minutes and compares it with the running build:
  - the same: a checkmark before the id, `✓ 34022ce`; title "Latest commit on GitHub";
  - different: the newer id, then the running one, `d1d7855 > 34022ce`; title "Newer commit on GitHub > this build";
  - no answer (offline, rate-limited, a dev build): the id alone, as before.
  Shared by the app and the standalone pages (`src/lib/latestCommit.ts`).
- Style: Caption 2 (11 / 13, weight 500), `ui-monospace, SFMono-Regular, Menlo, monospace`, `--label-2`. Over a hero image: `rgba(255,255,255,.75)`.
- Position: fixed, right 20, top `max(env(safe-area-inset-top) - 14px, 4px)`, just under the battery icon; above the status-bar fade. On wide screens: right 16, top 8.
- On every screen, sheets included. Not interactive; `title="Build commit"`. It is the only text allowed outside the type-scale use list in 2.2.

---

## 4. Screens

Navigation map:

```
Tab bar:  Library ──── Recipe detail ── Original videos
          Discover ─── Recipe detail
          Add ──────── (add from a link or type freely, with the queue below)
          Classes ──┬─ Class detail ── Presentation (full screen)
                    └─ Classes › Join · Classes › Create (same level, tab bar stays)
          You ──────┬─ Notifications · History · Privacy · Telemetry, App flow (admin, open in the browser)
                    ├─ You › Profile (same level, tab bar stays)
                    └─ signed out: You › Sign in · Create account · Confirm email · Forgot password · New password (same level)
Outside the tabs:  /r/:id Public recipe · /join/:code Join · /privacy · 404
```

> **App flow impact (approved 2026-11-29, updated 2026-12-03).** Compared with v1: **Add** is the center tab of a five-tab bar, a normal screen; **Favorites** is a filter chip in Library instead of a tab; **Queue** moves from its own screen into the Add tab; **Classes** moves from a top-bar button to a tab; **Account** moves from a top-bar button to the **You** tab, which also takes Notifications; and a **Discover** tab is added. No root screen has top-bar buttons. When this is implemented, `appflow.html` must be updated in the same commit (see CLAUDE.md).

### 4.1 Library (tab: Library)

1. No toolbar (3.2). Account is the You tab; Add is the center tab (3.1).
2. **Large Title:** "Library".
3. **Search field:** placeholder "Search recipes or ingredients", 8 below the title.
4. **Filter chips:** **Favorites** (toggle chip, 3.7), then Meal, Cuisine, Diet, Allergens (scrolling row), 12 below the search. The row scrolls sideways only, never up and down. Filters combine (AND). A "Clear" text button appears at the end when any filter is set.
5. **Queue status card** (3.14), 12 below the chips, only while jobs are active.
6. **Recipe list:** one inset grouped list of recipe rows (3.3); its section header starts 12 below the chips, so the chips sit midway between the search and the list, or 24 below the status card. Section header with the count: "128 RECIPES" (with Favorites on: "12 FAVORITES").
7. **Empty states:** no recipes ("No recipes yet" / "Tap + to add one from a link." / button **Add recipe**); no results ("No results for “tofu”" / "Try another word or clear the filters."); Favorites chip on while signed out ("Sign in to see your favorites" / "Your favorites and history sync across devices." / **Sign in** filled + **Create account** tinted, stacked, width 240).

### 4.2 Recipe detail (pushed)

1. **Hero** (3.13) with nothing over it except the status bar and build label.
   **Action bar** (3.16): "‹ Library" (or the tab it came from); trailing **Favorite** (heart), **Share**, **More** (`ellipsis`), whose menu holds Edit, Visibility… and (owner/admin) Delete in `--red`.
2. **Title block** (gutter, 20 below the hero): Title 1, then meta (Subheadline `--label-2`): "30 min · ★ 4.6 (128)". No servings here: the count is already in the Ingredients header stepper (changed 2026-12-07). When the recipe is shown translated, the "Translated from … · Show original" line follows, 6 below (2.9).
3. **Watch the original videos** (16 below the meta line, so the source videos are one tap away): a one-row group: leading 30 × 30 tile (radius 7, `--tint-soft`) with `play` 20 in `--tint`; title "Watch the original videos" (Headline); subtitle "Added by {names}" (Subheadline `--label-2`): everyone who added one of the recipe's videos, in the order they added them, each name once: "Added by Coxinha", "Added by Coxinha and Maya", "Added by Coxinha, Maya and 1 more" (three or more people: the first two, then the count); chevron. Updated 2026-12-06: was the one person who added the recipe. **Every recipe names who added it**, public ones included (decided 2026-12-05): "you" on your own recipes, otherwise the account's display name; "a Recipetor family" when they have no display name (never the email or a child's name). Discover credits read "Shared by {name}" the same way (4.9). Old recipes that nobody added say "Found in 3 videos" instead. Pushes **Original videos** (4.2.1). The wording names no platform, because sources can be Instagram, Facebook or other apps.
4. **Tags:** wrapping row of tag chips (3.12), gap 8, plus a dashed "+ Tag" chip (1 px dashed `--label-3` border) that opens the tag sheet (medium detent).
5. **Your rating:** grouped row: "Your rating" (Body) on the left; 5 star buttons on the right (44 hit area each, star 24, `--tint`, outline when empty).
6. **Ingredients** (Title 3 heading, stepper on the right "4 servings"). Group rows: amount (Body 600, width 84, tappable when convertible or missing → unit sheet / amount sheet at medium detent) | name (Body) | kcal (Subheadline `--label-2`, right-aligned, "—" when missing). Footer: "Amounts update with the number of servings."
7. **Nutrition** (Title 3 "Per portion", with the kcal figure on the right in Title 2 rounded). Card with 3 rows: label (Subheadline, width 72) | 6 px capsule bar on `--fill` (protein `--green`, carbs `--tint`, fat `--indigo`) | "17 g · 13%" (Subheadline, right, tabular). Allergens as tag chips under the bars.
8. **Steps** (Title 3). Each step: number in a 28 px `--tint-soft` circle (Footnote 700 rounded, `--tint-text`) + Callout text, line-height 1.45, gap 16 between steps. Steps sit directly on the background in this section (no group), so long text reads like an article.
9. **Delete recipe** (owner/admin only): a separate group with one centered destructive row, then an alert to confirm.

### 4.2.1 Original videos (pushed from Recipe detail)

The page that lists the posts and videos a recipe was found in, from any source (Instagram, Facebook, other apps).

- **Heading:** "Original videos" (Title 1, at the Large Title position), then Subheadline `--label-2`: "Perfect Carbonara was found in 3 videos. Tap one to watch it in the app it came from." (Who added each video is on its row.)
- **Posts:** one grouped list, 20 below. Row: a 64 × 96 portrait thumbnail (`--r-media`, the post's screenshot, `--surface-2` placeholder) with a 32 px `--scrim` circle and a filled `play` 16 in white; title = short URL (Headline, one line, ellipsis); two subtitle lines (Subheadline `--label-2`): "{Source} {type} · {length}" (length only when known), then "Added by {name} · {date}" (the person who added that video, named as in 4.2; the date drops the year inside the current year), e.g. "Instagram reel · 1:12" / "Added by Coxinha · Nov 12", "Instagram reel · 0:58" / "Added by Maya · Nov 20". In Portuguese the second line is "Por {name} · {date}" ("Por Maya · 20 nov.") so it stays on one line. Rows are in the order the videos were added; the post the recipe was first extracted from gets a "First found" tag chip (`--tint-soft` / `--tint-text`); trailing `external-link` 20 `--label-3`. Separators start at 92.
- Tap opens the post where it lives (a normal link with `target="_blank"`, which iOS hands to the Instagram or Facebook app when installed).
- **Footer:** "Opens in Instagram, Facebook or whichever app the video came from. Recipetor keeps only the link and the recipe it found."
- **Action bar** (3.16): "‹ Recipe", no trailing buttons.

### 4.3 Cook mode (full screen, on hold)

> **On hold (2026-12-04):** the "Start cooking" button was removed from Recipe detail, so Cook mode has no entry point. Keep this section for later; do not build it until an entry point is decided.

- Full-screen modal, `--bg`, keeps the screen awake (`navigator.wakeLock` where supported).
- Top: close button (glass, `x`), step counter "Step 2 of 7" (Headline, centered), ingredients button (`list`) opening a medium sheet with the scaled ingredient list.
- Center: step text in Title 1, leading-aligned, max 4 lines visible, scrolls if longer.
- Bottom: progress bar (4 px) and two buttons, **Back** (Gray) and **Next** (Filled; on the last step "Done"), height 56. Swiping left/right also moves between steps.

### 4.4 Queue (sections inside the Add tab)

The queue has no screen of its own. These sections sit on the Add tab (4.5) under the extractor status, 32 apart, and scroll with the page. In Library, the queue status card (3.14) summarises it and switches to the Add tab.

1. (Removed in 2.1: the summary card. The Library status card replaces it.)
2. **YOUR RECIPE** (header): card for the active job where you are the creator or a watcher: short URL (Headline) + position badge on the right; status (Subheadline `--label-2`): live step + %, e.g. "Transcribing audio · 43%"; step progress (3.11): Queued, Fetching, Extracting, Saving.
3. **IN THE QUEUE:** grouped list. Row: leading spinner (running) or `clock` 24 `--label-2` (waiting); title = short URL (Body 600) + "You" chip; subtitle = "Extracting · position 2" or "Waiting · position 4". Only shortened links, never names.
4. **COULDN'T BE EXTRACTED (LAST 24 H):** grouped list, one card-like row per failure, parts 12 apart. Top: screenshot 44 (`--r-media`) or `circle-alert` 24 `--red`; "Couldn't read this post" / "Couldn't turn this text into a recipe" (Headline) + "You" chip; the reason it failed (Subheadline); date and time (Footnote `--label-2`). Then what was entered: the **whole typed recipe** (Subheadline on `--fill`, `--r-field`, line breaks kept, selectable; over 480 characters or 12 lines it starts at 12 lines with a fade and **Show full text** / **Show less**), or the link in full (600 `--tint-text`, opens the post). Last: Small Tinted **Enter manually** (links) or **Try again** (typed), creator/watchers only; on the right, a text button **Dismiss** (Subheadline 600 `--label-2`, signed-in people) that takes the failure off that person's own list at once, with no question asked. Others still see it, and a new failure of the same link or text shows again. The reason and what was entered show to creator, watchers and the site admin; everyone else sees only the short link or "Pasted recipe". A failure leaves the list as soon as its recipe is in Recipetor: from the same link or text, by manual entry, or from a later typed version that keeps most of its words.
5. When the queue is empty and there are no recent failures, the Add tab shows none of these sections (no empty state).

### 4.5 Add (tab)

A root screen like the other tabs (3.2): no sheet, no close button, tab bar visible with Add selected. Reached from the Add tab or the Library queue status card (3.14).

**Adding a recipe needs an account with a verified email** (link, typed text, retry and manual entry). Signed out, the Add tab and the **Add recipe** buttons switch to the You tab (4.7), with the toast "Sign in to add a recipe."; nothing else opens. Signing in (and creating an account, through the email code) happens there. If Add is reached signed out anyway (a shared link, or `/add` opened directly), it shows a gate under the Large Title: `lock`, "Sign in to add recipes", "Adding a recipe needs an account with a verified email." (with a shared link: "Your link is kept here. Sign in or create an account, verify your email, and add it."), then **Sign in** (Filled) and **Create account** (Tinted). Its **Sign in** and **Create account** open You › Sign in and You › Create account (4.7.1), and people return to Add with the link once signed in. The server enforces the same rule: 401 when signed out (the app goes to the You tab), 403 with `requiresVerification` for an unverified email, which opens You › Confirm email.

- **Large Title:** "Add".
- **Segmented** (8 below the title, aligned with the search fields on Library and Discover, 3.5): **From link | Type freely**.
- **From link** (16 below the segmented control): a text box with the search-field look (3.5): capsule 44, `--fill`, leading `link` 17 `--label-2`, type `url`, placeholder "Paste a link", no autocorrect or capitals, no Paste button: people paste with the system menu. It accepts **Instagram** posts, reels, videos and share links (`instagram.com/share/CODE`, which the server follows to the post itself), **Facebook** reels, videos, `fb.watch` and share links and posts, and **TikTok** videos and photo posts (including the short `vm.tiktok.com` links phones share), as phones copy them: with text around it, with the account name in the path (`instagram.com/name/reel/CODE/`), on `m.` hosts or `instagr.am`. The same post linked in different ways counts as one link (seen before). The rules live in `shared/import-link.js`, used by both the app and the server. Footer: "Public Instagram, Facebook and TikTok posts and videos. We'll turn it into a recipe you can cook." Wrong link: "That doesn't look like an Instagram, Facebook or TikTok post or video link."; the site admin gets an email with the link and who tried it (also from Edit recipe's Add a link), at most once an hour for the same person and link. Filled **Add to queue**.
- **Type freely:** multiline text box, `--fill` background, `--r-field` corners (min-height 200, auto-growing, placeholder "Type the recipe any way you like: name, ingredients, steps…"). Footer: "No need to format it. We'll sort it into ingredients and steps." Filled **Create recipe**.
- Under the button: the extractor status as a footnote with a 8 px dot: `--green` "Recipe extractor connected" / `--label-2` "Extractor offline. Links wait in the queue until it's back."
- Under the status line: the queue sections (4.4): YOUR RECIPE, IN THE QUEUE, COULDN'T BE EXTRACTED (LAST 24 H).
- Outcomes (rules in 6): new → clear the field and stay on Add; the job appears under YOUR RECIPE, with the footer "You can add another link while this one runs."; already queued → stay and scroll to that job (you become a watcher); already saved → push the recipe; already failed → alert "Link already tried".
- Under **Add to queue** (From link only), 24 above the status line: a group with one row **Share to Recipetor** (`share` tile, chevron) that pushes the guide (4.19).
- **Sharing from Instagram, Facebook or TikTok:** the PWA's share target (`share_target` in the manifest, Android) and the iPhone shortcut both open `/share?url=…`, which becomes the Add tab with the link filled in. Signed in, the link is added to the queue at once, with the usual outcomes; signed out, the gate keeps the link and it is added as soon as the person signs in. The service worker doesn't cache `/share` pages.

### 4.6 Edit recipe and New recipe (flat screens, pushed)

Changed 2026-12-11 from a large sheet to flat pushed screens, like **Classes › Join / Create** (4.10). Canvas: **Recipe › Edit** (also in Portuguese and with Safari controls).

- **Edit:** opened from Recipe › More › **Edit** (4.2); the title reads **Recipe › Edit** in the Classes › Join style (Large Title size; "Recipe" in `--label-2` is a link back, `›` in `--label-3`). **New recipe** (manual entry, from Add's **Enter manually**, 4.4) is the same screen titled **Add › New recipe**.
- **No tab bar.** At the bottom, the action bar (3.16): **‹ Recipe** (or **‹ Add**) on the left and a Filled **Save** capsule (54 tall, padding 0 24) on the right (**Create** for a new recipe). Save is disabled until something changed and while Title is empty. Leaving with unsaved changes asks first (alert, 3.10: **Discard changes** / **Keep editing**).
- Content: gutter 16, groups 32 apart with uppercase section headers (3.4), bottom padding so the last group clears the action bar.
- (New only) **Source** group: screenshot 56 + link row (`--tint-text`), footer "The link will be attached, so future submissions open this recipe."
- **Details** group, form rows (3.9) with a 96-wide label column: **Title** (required, 150), **Category** (picker row with `chevrons-up-down` 13: Breakfast, Lunch, Dinner, Dessert, Snack, Other), **Cuisine** (50), **Servings** (value + the same − | + stepper as the Recipe screen, 1–1000), **Prep time** (number, `inputmode="numeric"`, "min" suffix in `--label-2`, 1–1440).
- **Description** group: multiline (500).
- **Photo** group (Edit): a 60 thumbnail (radius 12) + text buttons **Choose photo** (`--tint-text`) and **Remove** (`--red`). Uploads are downscaled to 1024 px JPEG.
- **Ingredients** group, the part people change most (decided 2026-12-11: add and remove must be obvious):
  - One row per ingredient: a red **remove** button (`minus-circle` 22, filled `--red`, white minus; 44 hit area) at the leading edge, then **amount** (56 wide, `--fill` cell, radius 10, right-aligned tabular figures, `inputmode="decimal"`), **unit** (72 wide picker cell: g, kg, ml, l, tsp, tbsp, cup, oz, lb, pinch, piece, or — for none; labels follow the language, "c. chá" in Portuguese), **name** (flex, plain text field), and a **reorder** handle (`≡` 20, `--label-3`) at the trailing edge. Separators start at 52, after the remove button.
  - Tapping remove deletes the row at once (no confirmation; nothing is lost until Save, and leaving asks first).
  - The last row is **Add ingredient**: a green `plus-circle` 22 in the remove column + text in `--tint-text`. It adds an empty row above itself and focuses its amount. Return in a name field also adds a new row.
  - Drag the handle to reorder. Optional kcal per ingredient goes in a second line, shown via the row's disclosure.
  - Footer: "Tap − to remove an ingredient, drag ≡ to reorder. Amounts are for the servings above."
- **Steps** group: same pattern, one row per step: remove button, the numbered step badge (as on Recipe), the step text (multiline field, grows), reorder handle; last row **Add step**. Numbers follow the order.
- **Original videos** group (Edit): one row per link (link on line 1, "Added by {name}" Footnote `--label-2` on line 2, 4.2.1) with the same remove button; last row **Add a link** (the links Add accepts, 4.5). Footer: "Instagram, Facebook and TikTok links. The recipe isn't extracted again."
- Errors appear as group footers in `--red` (3.9).
- Wide layout (4.20): the screen opens in the detail pane, same content, max width 640.

### 4.7 You (tab)

Replaces the v2.0 Account sheet.

- Large Title "You".
- **Signed out:** centered gate (the app icon at 72, 2.7; it was a person glyph in an orange circle until 2026-12-09; Title 2 "Sign in to Recipetor", Subheadline "Save favorites, rate recipes and join classes.") then **Sign in** (Filled) and **Create account** (Tinted).
- **Sign in** and **Create account** open the flat screens You › Sign in and You › Create account (4.7.1). They were a sheet until 2026-12-24.
- **Signed in**, groups 32 apart; the first starts 8 below the title, at the same 116 px as the Library search field (3.5):
  1. Profile row, built like a class row (4.10) so both are 68 tall: a 44 × 44 tile with corner radius 12 (not a circle) holding the initial (`--tint-soft` / `--tint-text`, Headline) + name (Headline) + email (Subheadline `--label-2`) + chevron → You › Profile (4.7.1).
  2. **Notifications** (with the red unread badge before the chevron), **History**, **Share to Recipetor** (4.19), **Language**, **Units**, **Privacy**. Each has a leading 30 × 30 tile (radius 7, `--tint-soft`) with a 20 px icon in `--tint`: `bell`, `clock`, `share`, `globe`, `ruler`, `lock`. Separators start at 58. **Language** is a picker row (3.9): value on the right in `--label-2` ("Same as phone", or the chosen language) with `chevrons-up-down` 13, opening a menu (3.7) with *Same as phone*, *English*, *Português (Brasil)* (2.9). **Units** is a picker row built the same way, with *As written*, *US (cups, oz)*, *International (g, ml)* (2.10). Signed out, the group under the gate holds **Share to Recipetor**, **Language**, **Units** and **Privacy**.
  3. **ADMIN** (section header, admin only): **Telemetry** (`activity`) and **App flow** (`workflow`), same 30 × 30 tiles. Both open outside the app (`target="_blank"`, so they never take over the Home Screen app), so they end with `external-link` 17 in `--label-3` instead of a chevron: Telemetry opens `/telemetry` (4.18), App flow opens `/appflow.html`.
  4. **Sign out** (`--red`, no icon).

  Delete account is no longer a row here: it is at the end of You › Profile (4.7.1).

### 4.7.1 Account pages (You › …)

Flat screens at the You level, built like Classes › Join (4.10), not pushed pages or sheets: the tab bar (3.1) stays visible with You selected and there is no action bar. The Large Title is a breadcrumb: "You" (a link back to You, in `--label-2`), a `›` in `--label-3`, then the page name in `--label` (`aria-current="page"`), on one line. Content starts 8 below it (at 116 px), at the 16 gutter.

Shared parts:

- **Text boxes** use the search-field look: capsule 44, `--fill`, leading icon 17 `--label-2` (`user` name, `mail` email, `lock` password, `hash` code), 12 apart. Each has a visually hidden label as well as its placeholder.
- **Footers** under a text box are Footnote `--label-2`, 8 below it, inset 16. Errors show there in `--red` (3.9), never in an alert.
- **Main button:** Filled, 16 below. **Text buttons** ("Send a new code", "Back to sign in", "Forgot password?") are Subheadline in `--tint-text` with a 44 hit area.
- **Codes** are 6 digits: `inputmode="numeric"`, `autocomplete="one-time-code"`, `maxlength="6"`. Email is always confirmed with a code, never a link: a link could open in Safari, which keeps its own sign-in.
- **New passwords** need at least 8 characters (6 before 2026-12-24), checked in the app and on the server. This applies to creating an account, New password and Profile. Existing shorter passwords still sign in.

| Page | Content, top to bottom | Then |
|---|---|---|
| **You › Sign in** | **Email** (`autocomplete="username"`), **Password** (`current-password`), text button **Forgot password?** (leading), Filled **Sign in**, "New to Recipetor? **Create account**" (centered) | You, signed in (or back to Add with the kept link, 4.5) |
| **You › Create account** | **First name** (`given-name`), **Email** (`email`), **Password** (`new-password`), footer "At least 8 characters.", Filled **Create account**, Footnote "We'll email you a 6-digit code to confirm your address. You can add recipes once it's confirmed.", "Already have an account? **Sign in**" (centered) | You › Confirm email |
| **You › Confirm email** | "Code sent to {email}" (Subheadline `--label-2`), **6-digit code**, footer "Check your inbox, and the spam folder too.", Filled **Confirm**, **Send a new code**, **Back to sign in** | You › Sign in, with the toast "Email verified. You can sign in now." |
| **You › Forgot password** | **Email**, footer "We'll email you a 6-digit code.", Filled **Send code**, **Back to sign in** | You › New password |
| **You › New password** | "Code sent to {email}", **6-digit code**, footer "Check your inbox, and the spam folder too.", **New password** (`new-password`), footer "At least 8 characters.", Filled **Reset password**, **Send a new code**, **Back to sign in** | You › Sign in, with the toast "Password changed. Sign in with the new one." |

**You › Profile** (signed in, from the profile row on You):

1. Centered tile 72 × 72, radius 18, with the initial (`--tint-soft` / `--tint-text`, 30/600). No profile photo for now.
2. **First name**, then **Email**. Footer under Email: `check` 15 in `--green` + "Verified. Changing it sends a new 6-digit code."
3. Section header **PASSWORD** (24 below): **Current password** (`current-password`) and **New password** (`new-password`); footer "Leave blank to keep your password. At least 8 characters."
4. Filled **Save** → back to You. If the email changed, Save sends a code to the new address and opens You › Confirm email. The old address stays in use, for signing in and for email, until the code is entered; then the new one replaces it and the person returns to You › Profile. Here Confirm email has no "Back to sign in", since they are still signed in. Leaving without the code keeps the old address.
5. **Delete account** (centered, Body in `--red`), with an alert, then the password confirmation sheet.

**Portuguese** titles: Você › Entrar, Criar conta, **Confirmar** (short, so it fits on one line), Esqueci a senha, Nova senha, Perfil. The other strings are on the canvas page **Português (Brasil)**.

### 4.8 History (pushed from You)

Large-title-less pushed screen "History". Grouped list of recipe rows with a section header per day ("TODAY", "YESTERDAY", "12 NOVEMBER"). Empty: "Nothing here yet" / "Recipes you open appear here."

### 4.9 Discover (tab)

- Large Title "Discover", no toolbar (3.2). Search field "Search shared recipes", 8 below the title.
- **Section "From other families"** (header 20 below the search): horizontal carousel of cards (width 260, `--surface`, `--r-group`, image 160 tall on top, then title Headline 2 lines + Subheadline `--label-2` credit "by the Silva family", padding 12 52 16 16). A **Favorite** heart (44 × 44 target, 22 icon, same as the Library rows 3.3: outline `--label-3`, filled `--tint` when favorited) sits next to the title, under the image: absolute, top 164, right 6, so it lines up with the first title line. Scroll snap, gutters 16, gap 12, scrollbar hidden; the next card peeks in from the right.
- **Section "Popular this week"** (32 below; a "New" section may follow with the same look): grouped recipe rows (3.3: thumbnail, title, meta, rating line) with the same trailing **Favorite** heart as the Library rows. There is no Save button (changed 2026-12-07): favoriting someone else's recipe is how you keep it, and it then shows in Library under Favorites.
- Tapping a card or row pushes Recipe detail (read-only for others' recipes).

### 4.10 Classes (tab)

- Large Title "Classes". No toolbar (3.2).
- Signed out: gate (as 4.7) with the copy "Cook together" / "Join your kid's class or start one for your group."
- A grouped list of classes (no section header), 8 below the title so it starts at the same 116 px as the Library search field (3.5): leading 44 rounded-12 tile with the class initial on `--tint-soft`, title (Headline), subtitle (Subheadline: "12 families · 3 cook-alongs"), trailing chevron or a red count badge.
- While the list loads, a placeholder row shaped like a class row (44 tile, 68 tall) sits exactly where the list goes, so nothing moves when it arrives; coming back to the tab shows the last list at once and refreshes it.
- 32 below: a second group with two action rows, **Join with a code** (`log-in`) and **Create a class** (`plus`). Each has a leading 30 × 30 tile (radius 7, `--tint-soft`, icon 20 `--tint`) a Body label in `--label` and a chevron, like the rows on You: each opens its own Classes-level screen (below).
- Empty: "No classes yet" / buttons **Join with a code** (Filled) and **Create a class** (Tinted).
- **Classes › Join** and **Classes › Create** are flat screens at the Classes level, not pushed pages: the tab bar (3.1) stays visible with Classes selected, and there is no action bar. The Large Title is a breadcrumb: "Classes" (a link back to Classes, in `--label-2`), a `›` in `--label-3`, then "Join" or "Create" in `--label` (`aria-current="page"`); same size, weight and position as any Large Title (3.2), on one line. The first text box sits 8 below it (at 116 px, 3.5). Tapping the Classes tab also returns to the class list. Text boxes use the search-field look (capsule 44, `--fill`, leading icon 17 `--label-2`).
  - **Classes › Join:** text box **Class code** (`hash`, `autocapitalize="characters"`, no autocorrect, shown in capitals with 1 px letter spacing); footer "Ask the class admin for the code, or open the invite link they shared." Section header **WHO'S COOKING** (32 below), text box **Child's first name or nickname** (`user`, required), a text button **+ Add another child**, footer "Only the class sees this name. It never appears on public pages." Filled **Join** (24 below), then Footnote `--label-2`: "If the class needs approval, you'll see it in Classes as soon as the admin lets you in."
  - **Classes › Create:** text box **Class name** (`users`, required); multiline **Short description (optional)** (`--fill`, `--r-field`, min-height 88), 12 below. 32 below, a one-row group with the switch **Approve new families** (on by default); footer "On: you approve each family before they see the class. Off: anyone with the code joins right away." Filled **Create class** (24 below), then Footnote `--label-2`: "Next you'll get a code, an invite link and a QR code to share."

### 4.11 Class detail (pushed)

- **Heading:** the class name in Title 1, at the Large Title position (`env(safe-area-inset-top) + 8`), one line with an ellipsis. The segmented control sits 8 below it, at the same 116 px as the first control on root screens (3.5).
- **Action bar** (3.16): "‹ Classes"; trailing **Share code** (`share`), **Settings** (`settings`, admin only), **More** (Leave class).
- **Segmented** (44 tall, top at the same 116 px as the first control on root screens, 3.5): Cook-Alongs | Gallery | Families (with "(2)" pending count for admins).
- **Cook-Alongs:** grouped list (title, due date subtitle, "5 cooks" trailing). Admin: Filled **New Cook-Along** at the top → sheet (Title, Prompt, Due date picker). Tapping one opens the cook-along: prompt card + photo grid + Filled **Share a cook** → sheet (Cook-Along picker, Who cooked?, Recipe picker, Note, Photo).
- **Gallery:** 3-column photo grid, gap 2, square, tap = full-screen viewer; a **Present** button above the grid opens Presentation mode (full screen, black, swipe between photos, close / previous / next glass buttons). **Class cookbook** opens a pushed list of the recipes shared to the class.
- **Families:** sections YOUR CHILDREN (rows + "Add child"), REQUESTS TO JOIN (admin: rows with Small **Approve** Filled + **Decline** Gray), MEMBERS (rows with an "Admin" chip).
- **Settings** (admin, pushed): groups Class details (name, description), Joining (switch "Accept new families", class code row with a **Copy** button, **Reset code**), Archive (destructive row, with an alert).
- Waiting for approval (non-admin): an empty state "Waiting for approval" / "The class admin will let you in soon."

### 4.12 Notifications (pushed from You)

Grouped list, sectioned by day. Row: leading 30 tile icon (`--tint-soft` + `--tint`), title (Body, 2 lines), subtitle (Footnote time-ago `--label-2`); unread rows show an 8 px `--tint` dot on the leading edge. Action bar (3.16): "‹ You"; trailing **Mark all read** (`check-check`). Empty: "You're all caught up".

Above the list, a one-row group: **Notifications on this device** with a switch (5.6). Footer (Footnote `--label-2`) by case:
- Can be turned on: "Join requests and class updates arrive even when Recipetor is closed."
- Blocked in the system: switch disabled; "Notifications are blocked for Recipetor. Allow them in Settings › Notifications, or in your browser's site settings."
- iPhone/iPad in Safari (not on the Home Screen): switch disabled; "To get notifications on iPhone or iPad, add Recipetor to your Home Screen: tap Share, then Add to Home Screen, and open it from there."
- Browser without push: switch disabled; "This browser can't show notifications. Class updates still arrive by email."

### 4.13 Public recipe (`/r/:id`, opened from a shared link)

Same layout as Recipe detail (4.2), with no tab bar and no owner actions. Action bar (3.16) without a back button (it is an entry page): trailing **Favorite** (heart) and **Share**, as on Recipe detail. Favoriting is how a visitor keeps the recipe: it then shows in Library under Favorites. Signed out, tapping the heart opens Sign in and favorites the recipe once they are back. No "Save it to your library" banner (removed 2026-12-07: the heart does that job) and no Report action (4.16 was dropped).

### 4.14 Join (`/join/:code`)

Centered gate card: class name (Title 2), "You've been invited to join" (Subheadline). Signed out: **Sign in to join** (Filled) + **Create account** (Tinted). Signed in: "Who is joining?" grouped list with checkmark rows for the user's children, then Filled **Join class**. After joining with approval required: empty state "Waiting for approval".

### 4.15 Privacy (`/privacy` and You → Privacy)

Reading screen: heading "Privacy" (Title 1) and the action bar (3.16). "What is public" says that a public recipe shows who added it (display name, or "a Recipetor family" without one) and that the email, child names and class names never appear publicly. Each section is a Title 3 heading (What we store, What is public, Class content, Your controls, Fair use) followed by Callout paragraphs in `--label`, max 65 characters per line, gap 24 between sections. No groups.

### 4.16 (removed)

Admin reports was dropped on 2026-12-06: there is no reports page and no **Report** action on recipes. The number is kept so the references to 4.17–4.20 stay valid.

### 4.17 Not found

Empty state: `compass` 48, "Page not found", "This link doesn't go anywhere.", Filled **Go to Library**.

### 4.18 Telemetry (`/telemetry`)

An admin web page, linked from You › Admin for admins only (4.7), opening outside the app (see 6.3). Redesigned 2026-12-10 as a **desktop-only dashboard** (canvas page "Admin · Telemetry (desktop)"); no phone layout is designed or needed. Same tokens and both themes as the app (2.1, 2.2); no sidebar, no tab bar.

- **Sign in:** unchanged: form rows (3.9) for Email and Password, Filled **Sign in**, footnote "Use the Recipetor admin account to view usage and app status."
- **Page:** `--bg`, padding 0 40 56, content max-width 1360 centered; sections 24 apart; cards inside a row 16 apart. Cards are `--surface`, radius `--r-group` (24), padding 20 24 24. Card heading: Headline (17/600) with a Footnote `--label-2` subtitle 2 below, 16 above the content; an optional legend or text link sits on the right of the heading.
- **Header** (padding-top 28): "Recipetor telemetry" (22/700, deliberately not a Large Title) + a gray **Admin** pill; then a **status strip** in Footnote `--label-2`: green 8 px dot + "App online", green dot + "Extractor ready" (a `--red` dot and "offline"/"busy" text when not), "Up 16 min", "DB 704 KB · 90-day retention", "Updated hh:mm:ss"; on the right a Segmented **7 days | 14 days | 30 days** (sets the range for the KPI row and the loads chart), Gray **Refresh** and Gray **Sign out**. Build label (3.15) at the top right.
- **KPI row:** six equal cards (min-height 128): label Footnote 500 `--label-2`, value 34/700 tabular figures, one Footnote `--label-2` context line. App loads (with a 2 px `--tint` sparkline of the 14 days), Users, Recipes, Avg extraction, Queue, Failures · 24 h. When 24 h failures are above 0 the Failures card shows a pill "Needs a look": red-tinted background (`--red` at 12%), `alert-triangle` icon in `--red`, text in `--label`.
- **Row 2** (2 + 1 columns): **App loads per day** column chart (14 bars, `--tint`, 4 px rounded tops, y grid at 10s in `--separator` 0.5 px, dashed `--label-2` average line labelled "avg n/day", value labels only on the two highest days, hover tooltip "Dec 9: 46 loads"). Beside it **Devices** (one 28-tall two-part bar, Mobile `--tint` and Desktop `--indigo`, 2 px gap, with legend, count and % under each end) and **Signed in vs anonymous** (same bar, anonymous in `--fill`).
- **Row 3** (2 + 1): **Recent extractions**: column chart of the last 10 jobs, oldest left, bar height = seconds, completed `--tint`, failed `--red` with a "✕ 8s" label, dashed average line, legend Done / Failed / Avg; under it a table (Post in monospace as `instagram.com/p/…` linking to the post, Status pill Done (`check`, green tint) / Failed (`x`, red icon), Duration, Time, **Logs** text link that opens the logs sheet, and on failed jobs a small Tinted **Reprocess** that starts at once, no alert; it becomes a Waiting / Running pill while that post is extracted again and "Done since" in Footnote `--label-2` once it has succeeded; added 2027-01-01). **Queue** card: count 34/700 + "jobs waiting or running", two `--surface-2` tiles (Done all time, Failed all time), an estimate "the queue clears in about N minutes" (queue × average), then below a separator Gray **Clear queue history** in `--red` with its footnote; it confirms with an alert (3.10).
- **Row 4** (three columns): **Recipes by meal** and **Recipes by cuisine** as horizontal bars (label 112 wide, `--tint` bar with a 4 px rounded end, count right-aligned); **Searches** (last 30 days, `search` icon rows) plus a one-line favorites summary.
- **Row 5** (2 + 1): **Most viewed recipes** table: Recipe, All-time views (inline `--tint` bar + number), 7 days, and a heart column (filled `--tint` heart when someone favorited it). **Latest recipes added**: six rows (title Subheadline 600, "Category · date" Footnote), "Show all" link.
- **Row 6** (2 + 3 of five columns): **Registered users** table (Account with event count under it, Status pill Verified / Not verified, Joined, Last seen or "Never"; `example.com` accounts get a small gray **test** tag) and **Latest activity** table (Event pill View / App open, Recipe, Device, Time; consecutive identical events are grouped as "View ×4"; "Show all 20").
- **Row 7: All recipes** (full width; added 2026-12-10 with reprocessing): table of every recipe: Recipe (title; under it the **post link** in monospace Footnote `--tint-text` with `external-link` 13, e.g. `instagram.com/reel/DgVjbvspOj4`, opening the original post in a new tab (`target="_blank" rel="noopener"`) so the admin can check it still exists or watch it before reprocessing; a recipe built from several posts shows the first and "+N more", which opens the Original videos list; typed-in recipes show `link-2-off` + "No source link" in `--label-2`; links updated 2026-12-10), Added (date, with who added it in Footnote `--label-2` under it), Processed (when the extractor last read it), Status (Waiting / Running pills, Failed with the reason in `--red` Footnote under it, Reprocessed, or "No link" for typed-in recipes) and a small Tinted **Reprocess** on each row with a link (disabled while that recipe is waiting or running; it starts at once, no alert). On the right of the heading: a Segmented **Added | Processed | Name** (Added newest first, Processed read longest ago first, Name A–Z; remembered on the device) and Gray **Reprocess all**, which confirms with an alert (3.10) first. Inside a card the selected segment uses `--segment-thumb`, since `--surface-2` would vanish into the card.
- **Tables:** plain `<table>`, uppercase 12/500 `--label-2` headers, rows 14/20 with 10 px vertical padding and 0.5 px `--separator` lines, no line under the last row, long text truncates with an ellipsis. Numbers use tabular figures and are right-aligned.
- **Charts:** inline SVG, single hue `--tint` unless two things must be told apart (devices: `--tint` / `--indigo`; job status: `--tint` / `--red`, always with a legend or label, never color alone). Every chart has an `aria-label` summary and per-mark tooltips. No chart libraries needed.
- **Dates and times:** "10 Dec 19:26" style, or "Today 19:26"; never `dd/mm/yyyy`. Times are in the admin's time zone (see 6.3).
- Logs still open in a large sheet (3.8), with the post's link or the whole typed text above the log lines; alerts replace browser dialogs.

### 4.19 Share to Recipetor (`/share-setup`, pushed from You or Add)

Renamed from "Share from Instagram" on 2026-12-05: the same steps work from Instagram, Facebook and TikTok (4.5).

Reading screen (as 4.15), heading "Share to Recipetor" and action bar "‹ You" (3.16), with a Segmented **iPhone | Android** 8 below the heading (set from the device; tablist role). Numbered steps (Callout, 6 between items) under Title 3 headings; notes in `--label-2`.

- **Android:** Install the app (Chrome, ⋮ → Add to Home screen → Install), Share a post (in Instagram, Facebook or TikTok: Share → Share to… or More, depending on the app → Recipetor; the link goes straight into the queue), and "Recipetor isn't in the list?" (only installed apps appear; reinstall if it was installed before sharing existed).
- **iPhone:** web apps can't appear in the iPhone share sheet, so the screen explains an Apple Shortcut, **Add to Recipetor**: Show in Share Sheet (URLs and Text) → **URL Encode** (Shortcut Input) → **URL** (`<origin>/share?url=` + URL Encoded Text) → **Open URLs**. The address is shown in a monospace box (`--surface`, radius `--r-field`) with a Tinted **Copy address** button that reads "Copied" for 2 s. Then: Share a post (in Instagram, Facebook or TikTok: Share → Share to… or More → Add to Recipetor). Note: it opens in Safari, which keeps its own sign-in, separate from the Home Screen app.


### 4.20 Wide layout: iPad and desktop

Drawn in the canvas ("iPad & desktop"), matching the 2.2 phone design. Built 2026-12-05.

- **When:** viewport 768 px or wider and at least 500 tall. Below that, the phone layout (a phone turned sideways keeps it, centered at 480 max).
- **Sidebar** (248 wide, `--bg`, 0.5 px `--separator` right edge, full height): the app icon (2.7: the artwork itself, no orange tile) in a 36 × 36 slot, drawn at 60 × 60 and centered so the burrito itself is about 32 wide (the SVG's empty margins hang outside the slot; changed 2026-12-09, it looked too small at 36) + "Recipetor" (Title 3), gap 10, then the same five destinations as the tab bar (3.1), as 44-tall capsule rows: icon 24 + label (Body 500). Selected: `--fill` capsule, `--tint` filled icon and label. **Add** keeps its orange capsule icon. Classes and You keep their red badges, right-aligned. The sidebar replaces the tab bar; there is no tab bar on wide screens.
- **List column** (360–440 wide, 0.5 px `--separator` right edge): the root screen of the selected destination exactly as on the phone (Large Title, 44-tall search, chips wrapping instead of scrolling, queue status card, grouped list), padding 24 16. The selected row is highlighted with `--tint-soft`.
- **Detail pane** (the rest, content max-width 760, centered, padding 24 32): the pushed screen for the selected row. Recipe detail on wide screens:
  - Hero as a rounded card (`--r-group`, 260 tall), not full-bleed.
  - Title 1, meta line, then **Watch the original videos** and **Your rating** side by side (each a one-row group, wrapping under each other when narrow), then tags.
  - **Ingredients** and **Steps** side by side (wrapping to one column when narrow).
  - **Action bar** (3.16) floats at the bottom right of the pane, without a back button (the list stays visible): Favorite, Share, More.
- **Narrower windows (768–1179 px, iPad portrait):** the sidebar keeps only the app icon and the destination icons (76 wide; labels become tooltips, badges sit on the icons) and the list column is 360, so the detail pane stays at least about phone width; there it takes the phone's 16 px gutters.
- **Picking a row** in the list column replaces the pane's page instead of stacking another one; the row stays highlighted. Pages opened from inside the pane (Original videos from a recipe) push as usual and show back. Before anything is picked, the pane shows an empty state for the tab ("Choose a recipe", "Choose a class"…).
- No top bars anywhere; the build label (3.15) sits at the top right of the window (right 16, top 8).
- Both themes, like the phone.

---

## 5. PWA rules for a native feel

Recipetor stays a web app. These rules close the gap with native apps.

### 5.1 Shell

- `index.html`: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`, `apple-mobile-web-app-capable` = yes, `apple-mobile-web-app-status-bar-style` = `black-translucent`, `apple-mobile-web-app-title` = Recipetor, `apple-touch-icon` 180.
- Manifest (a light and a dark copy, identical except colors and icons, 2.7): `id: "/"`, `display: "standalone"`, `background_color` / `theme_color` = `--bg`, maskable icons, `share_target` (Android; iOS ignores it). **No orientation lock**, so iPad and Android tablets can turn sideways into the wide layout (4.20).
  - `launch_handler: focus-existing`: a share, shortcut or notification reuses the open Recipetor window instead of opening a second one.
  - `shortcuts` (long-press the app icon, Android and desktop): Add a recipe, Discover, Classes. Icons: the tab glyph in white on `--tint`, full bleed.
  - `screenshots` (Android's install sheet): Library and Recipe on a phone, Library with a recipe open on a wide screen, light mode.
- Splash screens: `apple-touch-startup-image` for every current iPhone and iPad size, portrait and landscape, light and dark (`--bg` with the centered app icon: 120 on iPhone, 160 on iPad). `scripts/render-pwa-assets.mjs` renders them and writes the tags into `index.html`.
- Height: use `100dvh` and `env(safe-area-inset-*)`. No `100vh`.
- **If iOS shows Safari controls (minimal UI).** With `display: "standalone"` and every page inside the manifest `scope`, a Home Screen app has no browser controls, and that is the target. iOS adds controls when the manifest says `minimal-ui` or `browser`, or after a navigation leaves the scope (a sign-in redirect, an outside link): the site address at the top (about 113 px including the status bar, with a menu button) and, at the bottom, a back button and a Share / Reload / Open-in-Safari capsule (about 84 px). The layout must still work then (canvas page **With Safari controls**: every phone screen drawn this way):
  - Position everything from the **viewport**, never from fixed screen sizes: the tab bar's `bottom: max(env(safe-area-inset-bottom), 12px)` already puts it above Safari's bottom controls, and the Large Title starts 8 below the top of the viewport.
  - Do not draw any control at the very bottom of the screen that relies on being below the tab bar.
  - Open outside links (original videos) with `target="_blank"` so they leave the app instead of pulling it out of scope.
- Build commit: `vite.config.ts` defines `__COMMIT__` from `git rev-parse --short HEAD` at build time, for the build label (3.15). The server builds after its git pull, so the label always matches the deployed commit.

### 5.2 Behaviour

- `-webkit-tap-highlight-color: transparent`; give pressed states yourself (2.8).
- `-webkit-touch-callout: none` and `user-select: none` on controls and chrome; text stays selectable in recipe content.
- `overscroll-behavior-y: none` on the body. Each screen is its own scroll container, so the tab bar and nav bar never bounce.
- Disable double-tap zoom on controls (`touch-action: manipulation`); never block pinch zoom on content.
- Body and inputs at 17 px (no focus zoom).
- Each tab keeps its own navigation stack and scroll position. Tapping the active tab again pops to the root, then scrolls to the top.
- Use real `<a href>` routes so the history API, back gestures and links all work.
- Haptics are not available on iOS web. Do not fake them with sound.

### 5.3 Gestures

- Edge-swipe back on pushed screens (start within 24 px of the left edge; the screen follows the finger; past 35% or on a fast flick it pops). In standalone mode iOS gives no back gesture of its own, so this is required.
- Drag-to-dismiss on sheets (3.8).
- Pull-to-refresh on Library, Add (the queue) and Notifications: a native-style spinner revealed above the list (standalone mode has no browser refresh).
- Long-press on a recipe row (optional): a context menu (3.7 look) with Favorite, Share, Open.

### 5.4 Offline

The service worker caches the shell and recently opened recipes. When offline, show the connection banner (3.11), keep content on screen, and disable actions that need the server (40% opacity, with a footnote "Available when you're back online").

Kept on the device (decided 2026-12-09), so the app works with no connection or a slow one:

- **What is kept:** the signed-in account, the Library list (every recipe the person can open, with ingredients and steps, favorites included), favorites and history: always, network-first, so the app opens signed in with its Library even when started offline. Single recipes opened from a shared link or Discover: the last 50. Recipe photos: the last 300 shown, and the photos of every favorite are fetched ahead so they are there offline. Discover's list and search need a connection.
- **Slow connection:** if the server hasn't answered in 4 s, the saved copy shows while the answer still arrives and updates it for next time. No banner for a slow answer, only for no answer.
- **Favorites offline:** the heart works without a connection, everywhere it appears (Library, Recipe detail, Discover). The change shows at once and is kept on the device, with the toast "Saved on this device. It syncs when you're back online."; once the app reaches the server again, the queued changes are sent in order, only the last choice per recipe. A change the server refuses for good (the recipe is gone) is dropped and the heart goes back. Ratings, adding recipes and other actions still need a connection.
- **Signing out** (or deleting the account) removes the account's saved recipes, photos and queued favorites from the device.

### 5.5 App updates

A new build installs in the background and **waits**. The app shows **New version ready** (3.11); tapping it switches to the new version and reloads once, so nothing changes under someone's finger mid-task. A page that loads while a new build is waiting is already the new version (pages load network-first), so the new build takes over quietly, without the banner. An app left open checks for a new build when it comes back to the front, at most every 10 minutes.

### 5.6 Notifications on the device

- **What arrives:** the same events as the Notifications screen (4.12) that are about someone else's action: join requests and families joining (class admins), approved, declined, removed, made admin. Title = the email subject ("New request to join Thursday Club"); text = its first sentence. Creating your own class sends nothing.
- **Tap:** opens the class (or Notifications) in its own tab, in the window that is already open.
- **App icon badge:** the unread count, set when a notification arrives and whenever the app loads the count; cleared on sign-out. Shows on iPhone/iPad Home Screen apps, Android Chrome and desktop.
- **Where it works:** Android (any browser), desktop browsers, and iPhone/iPad from iOS 16.4 **only when opened from the Home Screen**. Ask for permission only when the switch is tapped, never on launch (iOS refuses a request that does not come from a tap).
- **Sign-out** turns notifications off on that device; signing in again on a device that already allowed them keeps them on for the new account. Deleting the account removes all its devices.
- Email keeps working as before; push is in addition, never instead.

---

## 6. Behaviour rules (carried over from v1)

### 6.1 Import, queue and favorites

- **Dedupe:** never create a second job for a link that is already queued. Join it as a watcher instead, with the same queue rights as the original poster.
- **Watchers:** `isMine` is true for the creator and every watcher. Watchers see the job in **Your recipe**, get the "You" chip, receive the recipe as a favorite + history entry on completion, and can retry or enter a recipe manually.
- **Completed jobs:** never shown in the queue. The new recipe is inserted into the Library without a refresh, and a toast announces it.
- **Extractor offline:** new links and pasted text are always queued (unless already processed or already queued). While the extractor is unavailable, jobs stay pending with the status "Waiting for the recipe extractor" and are not failed; a job interrupted because the extractor dropped goes back to the front of the queue. The queue rechecks every 30 seconds, and starts at once when a health check or a new submission finds the extractor back.
- **Failures:** visible for 24 hours, deduplicated by link, then hidden. A failure row disappears immediately once its link has a recipe (manual entry or a successful retry).
- **Already failed link:** alert "Link already tried" / "This link was tried before but it was not possible to extract the recipe." with **Try again** (Filled) and **Cancel** (Gray). Signed-out users see **Sign in to try again**; signing in and retrying registers them as a watcher first. (Signed out, Add shows its gate, so this only happens when a session ends.) Try again queues a new job; Cancel clears the field and shows the toast "Request cancelled".
- **Already processed link:** opens the recipe, favorited and added to history.
- **Auto-favorite:** an imported, joined, manual or already-saved recipe is favorited immediately for the user who added it. There are no signed-out imports (4.5).
- **Manual save:** creates the recipe, attaches the failed link as a source, links the failed job to it, favorites it and adds it to history for the entrant and every watcher, closes the sheet, opens the recipe, and removes the failure row.
- **Deletion:** the site admin may delete any recipe; the original loader may delete their own. Legacy recipes with no loader can only be deleted by the admin.
- **Editing:** signed-in users only. Saving PATCHes the recipe, then uploads the image if one was picked. A link already used by another recipe is rejected with a clear message.
- **Refresh:** queue polling every 2 seconds (backs off up to 15 s while the connection is lost); the Library list updates when background jobs complete.
- **Connection loss:** any failed request (network error, timeout, or a 5xx/530 from the tunnel) shows the connection banner. Content stays on screen; the banner clears on the first successful request. Session cookies/tokens are not cleared by a network failure.

### 6.2 Ingredients and nutrition

- Servings: each amount and each ingredient kcal scales by `selected_servings / base_servings`. Per-portion nutrition does not change. Minimum 1 serving.
- Unit sheet: compatible units only: weight g, kg, mg, oz, lb; volume ml, l, tsp, tbsp, cup, fl oz, pint, quart, gallon. Converting keeps the physical quantity and calories. Incompatible conversions are rejected. Count units (clove, piece) are not editable.
- Amount/unit sheet: for ingredients with no quantity or unit. Fields: amount and unit (including "No unit"). Saving persists the value to the recipe.
- Missing calories: when a recipe is saved, the server reuses calories/macros from another recipe with the same normalized ingredient name and a compatible unit, using a per-gram, per-ml or per-piece rate. Equivalent names (plurals, preparation words, name containment) are matched. Existing values are never overwritten.
- Macro percentages are each macro's share of calories.

### 6.3 Telemetry (admin-only page)

A separate web page at `/telemetry`, not linked from the app and marked `noindex`. It signs in with the admin Recipetor account; non-admin sessions are rejected. Sections: app/extractor status, uptime, version; recipe totals, by category, by cuisine, latest added; users total / active 7d / 30d, top users and a full Registered users table (email, verified, registered date, last seen); latest accesses and most-viewed recipes; completed/failed extractions with average/min/max time and recent jobs; favorites and ratings; queue depth and 24 h failures; database size and event retention. **Clear queue history** deletes completed and failed jobs only (never recipes). Each recent extraction with captured output has **View logs** (last 200 lines; failures also show the stored error), and each failed one has **Reprocess**, which queues it again for the person who added it. Usage events are kept 90 days. Signed-out activity is anonymous. Added 2026-12-10 with the dashboard redesign (4.18): daily counts are bucketed by the admin's time zone (America/Chicago), not UTC, so the evening is not counted as the next day; cuisines are normalised before counting (for example "Brasileira" counts as "Brazilian"); `example.com` accounts and searches made while testing are tagged as test data.

---

## 7. Data these screens need

- **Recipe:** id, title, image_url (nullable), cuisine, meal_types[], diet_tags[], allergens[], custom_tags[], prep_time_minutes, base_servings, ingredients[{name, amount, unit, kcal}], steps[], nutrition_per_portion {kcal, protein_g, carbs_g, fat_g}, rating_avg, rating_count, source_posts[{url, platform (instagram, facebook, other), type, duration_s, thumbnail_url, added_at, added_by {user_id, display_name}, first_found}], added_by {user_id, display_name}, can_delete. Each source post records who added it; the recipe's `added_by` is the person who added the first one. The "Added by" names on the recipe (4.2) are the distinct `source_posts[].added_by` in `added_at` order. `added_by` is always set, because only registered users can add recipes. It shows the account's display name only, never the email or a child's name, on every recipe including public ones (4.2, 4.13); without a display name it reads "a Recipetor family". To stay unnamed, a person removes their display name in You.
- **Per user:** is_favorite, my_rating (1–5 or none), history entries, language (`null` = same as phone, `en`, `pt-BR`).
- **Recipe translations:** recipe_id, lang, title, description, ingredient names[], steps[], translated_at; plus `original_lang` on the recipe. One row per supported language other than the original (2.9).
- **Queue job:** id, url, thumbnail_url (post screenshot, kept on failures too), logs, status (pending, processing, completed, failed), stage, stage_label, progress, position, is_mine, can_retry, recipe_id, error, started_at, updated_at.
- **Watchers:** job_id, user_id. The creator is always a watcher.
- **Usage events:** id, user_id (nullable), event (`app_open`, `recipe_view`, `search`, `share`, `edit`, `favorite`, `rating`, `import`, `manual_entry`, `text_entry`), recipe_id, meta (device class, search term), created_at. Retained 90 days. No IP addresses, location or personal data; the device class is parsed server-side from the User-Agent.

---

## 8. Accessibility

- Text contrast is at least 4.5:1 in light and dark mode (the token pairs in 2.1 meet this). `--label-3` and `--tint` are never used for text, and that includes placeholders: they use `--label-2` (the `--label-3` placeholder failed 4.5:1 in the QA pass, 2026-11-30).
- Real `<button>`, `<a>`, `<input>` + `<label>` (visually hidden labels are fine). No click handlers on `div` or `span`.
- 44 × 44 minimum hit area on everything interactive.
- Do not rely on color alone (macro bars also show grams and percentages; unread dots also bold the title).
- Visible focus ring for keyboard users: 2 px `--tint-text` outline, offset 2, `:focus-visible` only (`--tint` is under 3:1 on light backgrounds).
- Respect `prefers-reduced-motion`, `prefers-reduced-transparency` and `prefers-contrast: more` (in which case `--label-2` becomes `--label` and separators become 1 px).
- Sheets and alerts trap focus, close with Esc and return focus to their trigger. Toasts use `role="status"`.

---

## 9. Open decisions


- **Accent color:** orange (`#FF9500` / `#C93400`) is proposed and is used for the build until decided otherwise. Alternatives: Apple red or green.
- **Custom tags:** still session-local; not shared or persisted per user.
- Not designed yet: foldable layouts, landscape on phones, widgets/shortcuts (not possible as a PWA). iPad and desktop use the wide layout (4.20).
- Resolved 2026-12-02 (2.1): the queue lives with Add, with a status card in Library; Favorites is a toggle chip in Library; root screens are titled after their tab (see 3.14, 4.1, 4.4, 4.5).
- Resolved 2026-12-04: the Add link field takes the search-field look (3.5) but keeps no Paste button, as asked earlier the same day (4.5).
- Resolved 2026-12-06 (2.2): the app is in English and Portuguese (Brazil), follows the phone language with a setting on You, and translates recipes automatically (see 2.9).
- Resolved 2026-12-06 (2.9): **Cook-Along** is **Cozinhando Junto** in Portuguese (masculine: "Novo Cozinhando Junto", "Abertos", "Encerrado em …"; the count stays invariable: "3 Cozinhando Junto"). In Class detail the three Portuguese segments size to their text instead of equal thirds, so "Cozinhando Junto" stays on one line.
- Resolved 2026-12-24: when the email is changed in Profile, the old address stays in use until the new one is confirmed with its code; Profile has no photo for now (4.7.1).
- Resolved 2026-12-24: the account forms are flat pages under You instead of sheets; email is confirmed with a 6-digit code, not a link; new passwords need at least 8 characters; Delete account moves into Profile (4.7, 4.7.1).
- Resolved 2026-12-10: Telemetry is a desktop-only dashboard with charts (4.18); it is not designed for phones.
- Resolved 2026-12-11: Edit recipe (and manual entry) is a flat pushed screen, **Recipe › Edit**, with an action bar (‹ Recipe, Save) instead of a sheet; ingredients, steps and links each have a red remove button per row and an **Add** row at the end, plus drag to reorder (4.6).
- Resolved 2026-12-09: the app icon (the burrito mark) replaces the orange placeholder in the wide sidebar and the person glyph on the signed-out You gate; it is not added before page titles on iPhone (2.7). The burrito mark is the app icon for good; the new orange mark planned earlier is dropped.
- Resolved 2026-12-07: the public recipe page (4.13) has no "Save it to your library" banner; its action bar has the Favorite heart and Share. Its Report action is gone too, since Admin reports was dropped.
- Resolved 2026-12-07: the recipe meta line drops the servings count, which the Ingredients stepper already shows (4.2).
- Resolved 2026-12-07: Discover has no Save button; cards and rows use the Favorite heart, on cards next to the title under the image (4.9).
- Resolved 2026-12-06: "Added by" names everyone who added a video, in order (Recipe tile), and each video on Original videos shows who added it (4.2, 4.2.1, 7).
- Resolved 2026-12-06: Admin reports is dropped, along with the **Report** action in the recipe menu (4.2, 4.16).
- Resolved 2026-12-06 (2.2): You › Admin shows **Telemetry** and **App flow** (opening in the browser) (see 4.7).
- Resolved 2026-12-06 (2.2): Join and Create are flat Classes-level screens titled "Classes › Join" and "Classes › Create", with the tab bar visible (replacing the 2026-12-05 pushed pages) (see 4.10).
- Resolved 2026-12-04 (2.2): pushed screens use a bottom action bar for back and actions (option A of two; the other put actions under the title) (see 3.16).
- Resolved 2026-12-03 (2.2): Add is a normal tab screen, not a sheet, and its second mode is "Type freely" (was "Paste text") (see 3.1, 4.4, 4.5).
- Resolved 2026-12-04: the app icon has a dark mode version, chosen when the app is installed in dark mode (see 2.7).
- Resolved 2026-12-04: the status-bar fade is invisible at the top of a page and fades in over the first 32 px of scrolling, so it never covers the title (see 3.2).
- Resolved 2026-12-04: sharing from Instagram adds the link to the queue at once; Android uses the share target, iPhone an Apple Shortcut explained in Share to Recipetor (see 4.5, 4.7, 4.19). The guide was renamed from "Share from Instagram" on 2026-12-05.
- Resolved 2026-12-04: adding a recipe needs a signed-in account with a verified email; signed out, + switches to the You tab to sign in (see 3.2, 4.5, 6.1).
- Resolved 2026-12-03 (2.2), replacing the 2.1 "+ next to the tab bar": five tabs, Library / Discover / Add / Classes / You, with no top bar on root screens; scrolled content fades under the status bar; Account becomes the You tab and takes Notifications; Classes actions become rows; a build label shows the git commit (see 3.1, 3.2, 3.15, 4.7, 4.10).
- Resolved in v1 and unchanged: shared rating average + own rating; favorites are a per-user flag; admin deletes any recipe, loader deletes their own; watchers equal the original poster.
