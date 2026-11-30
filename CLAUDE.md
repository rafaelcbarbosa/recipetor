# Recipetor

Project rules live in `.continue/rules/01-general.md`; the design source of truth is `DESIGN.md` (v2, iOS style). Read both before changing the app. The UI redesign is built step by step following `UI-IMPLEMENTATION.md`.

## App flow (keep in step with the code)

`public/appflow.html`, served at `/appflow`, is the reference diagram of how people move through the app: entry points, the Library hub, the Add / Find & cook / Classes / Discover lanes, admin telemetry, sheets and dialogs, and which steps need sign-in (🔒).

Whenever a change touches any of these, review the page and update it in the same commit:

- screens, routes (`src/lib/useRoute.ts`, server page routes such as `/telemetry`), tabs or top-bar buttons
- sheets, dialogs or overlays, and what opens them
- import outcomes (new, queued, already saved, already failed, manual entry) or queue behaviour
- sign-in gates, owner/admin-only actions, or visibility rules
- the code files listed under each lane
- how the extractor works (the second diagram and the "Why it says offline" checklist): the extractor client, job API, pipeline steps, AI models, hosts, ports, settings or the deploy setup in `extractor/deploy/`

Then set its "Last reviewed" date. If nothing in the flow changed, say so in your summary ("App flow: no change").
