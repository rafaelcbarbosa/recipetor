# Recipetor

Project rules live in `.continue/rules/01-general.md`; the design source of truth is `DESIGN.md` (v2, iOS style). Read both before changing the app. The UI redesign is built step by step following `UI-IMPLEMENTATION.md`.

## Every page follows DESIGN.md

The design applies to every page Recipetor serves, not only the React app: the app screens, `telemetry.html` (`/telemetry`), `appflow.html` (`/appflow`), and any page the server renders itself (such as the fallback in `server/public-page.js`).

- Standalone pages are Vite pages (listed in `build.rollupOptions.input` in `vite.config.ts`) that load `src/pages/page.ts`, which imports the app's own tokens, type, base, shell and component styles. Build them from the same parts as the app (`ui-large-title`, `ui-section` / `ui-group` / `ui-row`, `ui-btn`, `ui-field-row`, `ui-sheet`, `ui-alert`) and add the status-bar fade and build label. Never give a page its own colors, fonts, radii or browser `alert()` / `confirm()`.
- A new page is added the same way: a root-level HTML file, an entry in `vite.config.ts`, a server route that serves it from `dist/`, and a line in the dev-path map there.
- **Whenever DESIGN.md changes,** apply the change to every page in the same piece of work: list the pages you checked in your summary ("Pages: app, telemetry, appflow, public-page fallback"), and say which ones didn't need a change.

## App flow (keep in step with the code)

`appflow.html` (repo root, built by Vite), served at `/appflow`, is the reference diagram of how people move through the app: entry points, the Library hub, the Add / Find & cook / Classes / Discover lanes, admin telemetry, sheets and dialogs, and which steps need sign-in (🔒).

Whenever a change touches any of these, review the page and update it in the same commit:

- screens, routes (`src/lib/useRoute.ts`, server page routes such as `/telemetry`), tabs or top-bar buttons
- sheets, dialogs or overlays, and what opens them
- import outcomes (new, queued, already saved, already failed, manual entry) or queue behaviour
- sign-in gates, owner/admin-only actions, or visibility rules
- the code files listed under each lane
- how the extractor works (the second diagram and the "Why it says offline" checklist): the extractor client, job API, pipeline steps, AI models, hosts, ports, settings or the deploy setup in `extractor/deploy/`

Then set its "Last reviewed" date. If nothing in the flow changed, say so in your summary ("App flow: no change").
