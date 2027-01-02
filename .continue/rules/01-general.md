---
name: PWA project rules
alwaysApply: true
---

- Stack: Vite + TypeScript. Keep it plain web tech so Capacitor can wrap it later.
- Design: follow the colors, fonts and spacing in DESIGN.md. Do not invent new styles.
- The design applies to every page, including telemetry (`telemetry.html`), the app flow page (`appflow.html`) and pages the server renders itself. They load the app's own styles through `src/pages/page.ts`. Whenever DESIGN.md changes, update all of them in the same commit and list the pages checked in your report.
- Mobile-first. Test layouts for iPhone 16/17 and Google Pixel phone screen sizes.
- Before large refactors, tell me what files you will change.
- Keep answers short. Show only the changed code.
- As the human to install whatever you need if you can´t install it yourself on this computer.
- the app should be always pushed to GITHUB. there is a job on the server that pulls updates every 1 min.
- you can always test it after the push and pull to the server using the https://recipetor.barbtech.com/ or http://192.168.20.200:8787/
- App flow: `appflow.html` (repo root, served at `/appflow`) documents how users move through the app. Every code change that adds, removes or changes a screen, route, tab, sheet/dialog, import outcome, sign-in gate or owner/admin action, or how the extractor works (client, job API, pipeline steps, AI models, hosts/ports, settings), must update that page in the same commit and bump its "Last reviewed" date. If the flow did not change, say "App flow: no change" in your report.

The App
- this is an app to store recipes
- the differencial from the other products is 1) the user will pass the recipe found via instagram and the tool will make it text like for future execution. 2) there are multiple accounts/instagrams with the same recipe, the app will consolidate these to make it easy for the user and avoid duplicates; 3) free
- is pwa allows, the app should integrate with the OS to allow sharing the link on an easier manner. if not possible, just skip this.
- the app must allow authentication using multiple ways: email, phone#, oauth for Google, Apple, Instragram?, see what makes sense.
- **Implemented: email/password authentication (login + create account) with JWT sessions. No email confirmation required for MVP. Users can sign up, sign in, and save recipes to their private library. Recipes are associated with the authenticated user.**
- **Implemented: Instagram recipe extraction via local AI (Hermes). Paste an Instagram post/reel URL → server extracts recipe text, ingredients, instructions. Duplicate detection consolidates multiple posts of the same recipe.**
- **Implemented: Nutritional analysis per ingredient (calories, protein, carbs, fat) with per-portion totals and macro percentages displayed in recipe modal.**
- **Implemented: Granular progress feedback during extraction — "Checking the link…" then "Extracting recipe with Hermes…". Fixed JSON parse errors on failed responses.**
- **Implemented: PWA with offline caching (service worker), installable manifest, mobile-first responsive design per DESIGN.md tokens.**
- **Implemented: Auto-deploy pipeline — push to GitHub → home lab server (192.168.20.200) pulls via a systemd timer (`recipetor-auto-pull.timer`) every 1 min → accessible at recipetor.barbtech.com via Cloudflare Tunnel.**
- **Implemented: Shared recipe library — all recipes visible to all users. Background extraction jobs with granular progress (queued → fetching → extracting → saving → completed/failed). Multiple users can track the same URL extraction simultaneously. Verbose failure reporting with stderr capture for troubleshooting. Mobile-first auth forms.**
- **Implemented: Serial extraction queue — single background processor handles all extraction jobs one at a time across all users. Queue view UI shows all jobs with status, progress, stage, errors, and links to completed recipes. Real-time polling updates every 2 seconds. Mobile-first responsive design.**
- I don´t want data from the user. no need to track their information. lets have telemetry so we can better understand the app usage.
- when the user pass the instagram recipe, this link should go to the server. if the server alreeady found the recipe on previous sessions, the server will return it to the user. if the server never received this recipe/link, it will call a local api that will pass the link to a Local AI model/agent and it return the recipe to the app so it can be added to the db. If the recipe is duplicated, save the link on the right recipe and return that to the user. 
- The app will run on my 192.168.20.200 server on my home lab.
- The app should be accesible through my barbtech.com site that should redirect it to my server at home
- Telemetry: Usage tracking not yet implemented
- PWA OS sharing: Web Share API is already in the app, but native sharing integration depends on Capacitor wrapping later