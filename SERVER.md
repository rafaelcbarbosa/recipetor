# Server setup

Recipetor runs a Node app and uses a vendored Python extractor:

```
Browser -> Recipetor app (Node/SQLite) -> extractor/recipe_extract.py
          -> yt-dlp (video) / gallery-dl (photos) -> ffmpeg
          -> faster-whisper -> tesseract -> LLM (vision for photos/video frames)
```

The Node app owns auth, the import queue, deduplication, favorites/history,
ratings, thumbnails, and storage. The Python pipeline downloads the post,
transcribes narration, OCRs on-screen text, asks an OpenAI-compatible LLM for a
strict recipe JSON, validates it, and writes a 480 px JPEG thumbnail.

Video posts use `yt-dlp`. Photo posts and carousels use `gallery-dl` with a
logged-in Instagram `cookies.txt` (`RECIPE_IG_COOKIES`); without cookies
Instagram redirects image requests to its login page. Photo posts are also sent
to a free multimodal model (`RECIPE_VISION_MODEL`, default
`deepseek-v4.1-flash-free` on `RECIPE_VISION_BASE_URL`, default
`https://opencode.ai/zen/v1`) so recipe cards, ingredient screenshots, and
sampled video frames can be read from the images. The text model stays on
`RECIPE_BASE_URL` (`beam-free` by default). When the free vision quota is
exhausted, the extractor retries the images with the paid fallback model
(`RECIPE_VISION_FALLBACK_MODEL`, default `deepseek-v4.1-flash` on
`RECIPE_VISION_FALLBACK_BASE_URL`, default the text endpoint) and only falls
back to text-only if that also fails or the images are rejected. Set
`RECIPE_VISION_FALLBACK_MODEL=` (empty) to skip the paid fallback.

The extractor can run in two modes:

1. **Local script** — the app spawns `extractor/recipe_extract.py` for each
   queued job. This gives live progress directly from stderr, but needs enough
   RAM/CPU for whisper (a 2 GB board cannot run `medium`).
2. **Remote job service** — the extractor service runs on a stronger machine and
   exposes a small HTTP job API. The app polls it for progress and stores the
   downloaded thumbnail. This is the recommended mode for low-RAM app hosts and
   is what the `renegade` deployment uses via a reverse SSH tunnel.

## Requirements

- Node.js 22.18 or newer.
- Python 3.10+ with `python3-venv`.
- `ffmpeg`, `ffprobe`, `tesseract-ocr`, and `tesseract-ocr-por` (extractor host).
- Network access to Instagram (or TikTok/YouTube if you extend the allowlist).
- An API key for an OpenAI-compatible LLM endpoint.
- Enough RAM for the chosen whisper model. `medium` needs ~2 GB; a 2 GB host
  should use the remote mode or a smaller model.

## 1. Set up the extractor

```sh
bash extractor/setup.sh
```

This installs the Python dependencies into `extractor/.venv`, including the
optional FastAPI/uvicorn job server. The first extraction also downloads the
faster-whisper model (about 500 MB for `small`, more for `medium`).

Run one extraction manually to warm the model and verify access:

```sh
extractor/extract-recipe 'https://www.instagram.com/reel/ABC123/' \
  --whisper-model medium --language auto --compute-nutrition \
  --thumbnail-dir data/media
```

stdout is recipe JSON; progress is printed to stderr as `[1/7] ...` steps.

## 2. Remote extractor service (recommended for low-RAM hosts)

On the extractor host (for example the home server at `192.168.1.190`):

```sh
cd extractor
RECIPE_API_TOKEN=<long random value> \
RECIPE_MEDIA_DIR=$HOME/recipe-extractor-media \
RECIPE_MODEL=beam-free \
RECIPE_BASE_URL=https://opencode.ai/zen/go/v1 \
RECIPE_API_KEY=<opencode-go key> \
RECIPE_WHISPER_MODEL=medium \
RECIPE_LANGUAGE=auto \
RECIPE_COMPUTE_NUTRITION=1 \
RECIPE_VISION_MODEL=deepseek-v4.1-flash-free \
RECIPE_VISION_BASE_URL=https://opencode.ai/zen/v1 \
RECIPE_IG_COOKIES=$HOME/.config/recipetor-secrets/instagram-cookies.txt \
.venv/bin/uvicorn server:app --host 127.0.0.1 --port 8099 --workers 1
```

Endpoints:

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/healthz` | no | liveness + config |
| `POST` | `/jobs` | `X-API-Token` | queue an extraction, returns `{job_id}` |
| `POST` | `/normalize` | `X-API-Token` | normalize pasted recipe text, returns `{recipe}` (or `NO_RECIPE`) |
| `GET` | `/jobs/{id}` | `X-API-Token` | status, `stage`, `progress`, `label`, recipe |
| `GET` | `/thumbnails/{id}.jpg` | no | cached 480 px JPEG |
| `POST` | `/extract` | `X-API-Token` | synchronous compatibility endpoint |

The current deployment lets the app host reach the extractor directly on the
LAN. Restrict the port to the app host at the firewall:

```sh
sudo ufw allow from <app-host-ip> to any port 8099 proto tcp
```

If the app host cannot reach the extractor host directly (for example, a Wi-Fi
client-isolation network), open a reverse tunnel from the extractor host to the
app host:

```sh
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
  -R 127.0.0.1:8099:127.0.0.1:8099 coxinha@<app-host>
```

Run both the service and the tunnel under systemd (or `autossh`) so they survive
reboots. The forwarded port is bound to the app host's loopback only.

## 3. Configure the app

```sh
npm ci
npm run build
cp .env.example .env
```

### Remote mode (app host)

```sh
# Direct LAN connection:
RECIPE_EXTRACTOR_URL=http://192.168.1.190:8099
# Or through the reverse tunnel:
# RECIPE_EXTRACTOR_URL=http://127.0.0.1:8099
RECIPE_EXTRACTOR_TOKEN=<same value as RECIPE_API_TOKEN>
RECIPE_EXTRACTOR_COMPUTE_NUTRITION=1
RECIPE_EXTRACTOR_TIMEOUT_MS=900000
RECIPE_EXTRACTOR_NORMALIZE_TIMEOUT_MS=180000
RECIPETOR_MEDIA_DIR=./data/media
```

### Local mode (extractor on the same host)

```sh
RECIPE_EXTRACTOR_PYTHON=./extractor/.venv/bin/python
RECIPE_EXTRACTOR_SCRIPT=./extractor/recipe_extract.py
RECIPE_EXTRACTOR_MODEL=beam-free
RECIPE_EXTRACTOR_BASE_URL=https://opencode.ai/zen/go/v1
RECIPE_EXTRACTOR_API_KEY=<your key>
RECIPE_EXTRACTOR_WHISPER_MODEL=small
RECIPE_EXTRACTOR_LANGUAGE=auto
RECIPE_EXTRACTOR_OCR_LANGS=por+eng
RECIPE_EXTRACTOR_COMPUTE_NUTRITION=1
RECIPE_EXTRACTOR_TIMEOUT_MS=900000
RECIPETOR_MEDIA_DIR=./data/media
```

When `RECIPE_EXTRACTOR_URL` is set it takes precedence over the local script.
The health endpoint reports `extractor.backend` as `http` or `script`.

Set `RECIPETOR_HOST=0.0.0.0` and `RECIPETOR_PORT=8787` only if a reverse proxy on
the home network needs to reach the app. Set `RECIPETOR_JWT_SECRET` to a long
random value so login sessions survive restarts. Configure `SMTP_*` so
verification and password reset codes can be delivered. Set
`RECIPETOR_ADMIN_EMAIL` to the site admin's account email; with it unset, nobody
can open telemetry, review reports or delete other people's recipes.

Push notifications need no setup: on first start the app makes a VAPID key pair
and keeps it in `data/.vapid-keys.json` (next to the database). Keep that file:
new keys end every device's subscription, and people would have to turn
notifications on again. To manage the keys yourself, set
`RECIPETOR_VAPID_PUBLIC_KEY` and `RECIPETOR_VAPID_PRIVATE_KEY` (from
`npx web-push generate-vapid-keys`). The server sends pushes to the browsers'
push services over HTTPS (Google, Apple, Mozilla, Microsoft), so outbound port
443 must be open.

`RECIPETOR_ORIGIN` may be set to the exact public origin (for example
`https://recipes.example.com`) to further restrict browser import requests. The
app also limits imports to 10 per source connection per hour.

## 4. Run locally

```sh
npm run dev
```

The development command starts Vite and the app API. In local mode the extractor
is spawned per queued job; in remote mode the app polls the extractor service.
The database is created at `data/recipetor.sqlite`; thumbnails are written to
`data/media`.

## 5. Deploy

On the app host, install the app, configure `.env`, then restart the service:

```sh
sudo systemctl restart recipetor
```

The deploy script pulls the repo, installs packages when `package.json` or
`package-lock.json` changed, rebuilds the app, and restarts the Node service.
`extractor/.venv/` and `data/` are gitignored, so they survive the deploy's
`git clean`.

The script is kept in the repo as `deploy/auto-pull.sh`. Cron runs a copy at
the repo root (untracked, and excluded from the `git clean`), because a script
that `git pull` rewrites while it runs can misbehave. To set it up on a new
app host, or after changing `deploy/auto-pull.sh`:

```sh
cp ~/recipetor/deploy/auto-pull.sh ~/recipetor/auto-pull.sh
chmod +x ~/recipetor/auto-pull.sh
crontab -e   # add:
# * * * * * /home/coxinha/recipetor/auto-pull.sh >> /home/coxinha/recipetor/auto-pull.log 2>&1
```

It needs passwordless `sudo systemctl restart recipetor` for the deploy user.

When a deploy fails (a step such as the pull, install or build stops, the app
does not start, or it cannot reach the extractor), the script emails
`RECIPETOR_ADMIN_EMAIL` from `.env` through the local Postfix, once per
commit, with the end of `auto-pull.log` and the service log. Run any part of
it with `DEPLOY_NOTIFY_DRY_RUN=1` to print the email instead of sending it.
Postfix relays through Gmail (`[smtp.gmail.com]:587`), so its saved login must
be a valid Google app password, or no email (deploy alerts or the app's
verification codes) leaves the server.

On the extractor host, keep the extractor service and the reverse tunnel running
under systemd. The extractor's `extractor/.venv` and media directory are also
local to that host.

## Queue & import behavior

- Importing a link that already has a recipe returns the recipe and creates no job; signed-in users get it favorited and added to history.
- Importing a link that is already queued joins the existing job as a watcher and creates no duplicate job. Watchers are treated like the creator in the queue and receive the recipe on completion.
- Importing a link that failed in the last 24h returns `alreadyFailed`; the app asks the user to retry or cancel.
- Failures stay in the queue for 24h, one row per link, then disappear. A failure row disappears immediately once its link has a recipe.
- Completed jobs are never shown in the queue. The Library updates automatically and a toast announces the new recipe.
- Failed rows offer manual entry to the creator/watchers. A manual recipe attaches the failed link as a source and is favorited/historied for the entrant and all watchers.
- Free-text entry (Add tab → Paste text): signed-in users paste recipe text and it is queued exactly like a link (`POST /api/recipes/import/text`). The queue normalizes it with AI (extractor `POST /normalize`), then saves automatically — no source URL, title/ingredient dedupe, auto-favorite, `text_entry` usage event. Identical texts map to the same job (the job URL is a `text:<sha256>` prefix; the raw text is stored in `source_text`). Failed text rows offer retry, not manual entry. The app allows up to 3 minutes for normalization. Schema-shaped model failures are retried once inside the queue and every attempt is written to the job's logs.
- Failed extractions keep the post screenshot when the extractor captured one. The queue exposes the full post link and the screenshot so the user can identify the post.
- Deletion: the admin can delete any recipe; the original loader can delete their own.
- Editing: any signed-in user can edit a recipe (pencil button on the detail screen): title, description, category, cuisine, servings, prep time, steps, the photo (upload ≤5 MB JPEG/PNG/WebP, downscaled client-side, or remove it), and the Instagram source links. Links already attached to another recipe are rejected; a link never points at two recipes. Title changes refresh the dedupe key/fingerprint; edits record an `updated` history entry.
- Access telemetry: every app load is recorded as an `app_open` event, signed-in or not ("anonymous" rows). The server also records `search` (debounced, ≥3 characters, term stored), `share`, `recipe_view` with the recipe, and `edit` events, each with a coarse device class (mobile/tablet/desktop) parsed from the User-Agent. No IPs, location, or personal info are stored. The telemetry dashboard shows loads per day (14 days), device split, anonymous-load share, most viewed recipes (all time and 7 days), most favorited, and top searches (30 days).

Relevant API routes:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/recipes/import` | Queue a link or return an existing recipe/failure |
| `GET` | `/api/recipes/import/queue` | Active jobs plus failures from the last 24h |
| `GET` | `/api/recipes/import/status/:id` | Job status and live progress |
| `POST` | `/api/recipes/import/retry/:id` | Retry a failed job (creator/watchers) |
| `POST` | `/api/recipes/manual` | Save a manual recipe for a failed job |
| `POST` | `/api/recipes/import/text` | Signed-in only: queue pasted recipe text for AI normalization |
| `PATCH` | `/api/recipes/:id` | Signed-in only: edit fields, steps, `sourceUrls` (Instagram links), or `imageUrl: null` to remove the image |
| `POST` | `/api/recipes/:id/image` | Signed-in only: raw JPEG/PNG/WebP upload (≤5 MB), stored in the media dir |
| `POST` | `/api/events/app-open` | Usage event: app opened |
| `POST` | `/api/events/recipe-view` | Usage event: recipe detail opened |
| `GET` | `/api/telemetry` | Admin-only telemetry data |
| `POST` | `/api/telemetry/clear-queue` | Admin-only: delete completed/failed queue history (recipes kept) |
| `GET` | `/api/telemetry/extraction/:id/logs` | Admin-only: extractor logs for a job (success or failure) |

## Queue progress

Each queued job records its stage and a live `stageLabel` from the extractor:

```text
[1/7] Fetching post metadata (yt-dlp)
[2/7] Downloading media (yt-dlp)
[3/7] Transcribing audio (faster-whisper: medium)
[4/7] Reading on-screen text (tesseract: por+eng)
[5/7] Generating thumbnail (480px JPEG)
[6/7] Extracting recipe (LLM: beam-free)
[7/7] Validating recipe JSON
```

The queue UI shows the current step name and percentage while the four stage
bars track fetching, extracting, and saving. The remote job API exposes the same
`stage`, `progress`, and `label` fields.

## Telemetry (admin only)

The app's service worker deliberately does **not** cache `/api/*` responses. Caching
them hides outages behind stale data and prevents the offline banner from appearing.
Shell navigation and hashed assets are still cached for offline loading.

`GET /telemetry` serves a standalone dashboard. The app links to it, and to
`/appflow.html`, only from You › Admin for the site admin, opening in the browser. It is built by Vite from `telemetry.html` with the app's own styles, so it
only exists after `npm run build` (`dist/telemetry.html`), like `/appflow`. Sign in with the Recipetor admin account (the same email/password as the
main app). Data comes from the admin-only `GET /api/telemetry` endpoint and
includes app status, user activity, recipe views, latest recipes, category and
cuisine counts, extraction timings, and recent accesses.

The dashboard includes the full list of registered users, and a
**Clear queue history** button on the Recent extractions card that deletes
completed and failed jobs only (imported recipes are kept).

Extraction logs are stored on every finished job, successful or failed. The
extractor service returns the last 200 stderr lines; the app saves them in the
`logs` column, and the dashboard's **View logs** button fetches
`GET /api/telemetry/extraction/:id/logs`. Failures also store the error message
shown at the top of the log modal. Logs are deleted with the job when the queue
history is cleared.

Usage events (`app_open`, `recipe_view`, `favorite`, `rating`, `import`,
`manual_entry`) are retained for 90 days and pruned on startup. Signed-out
activity is stored anonymously.

## Testing

```sh
# app
npm test
npm run build

# extractor
extractor/extract-recipe 'https://www.instagram.com/reel/ABC123/' --raw
```

## Security

- Keep the extractor API key in the app environment or `~/.hermes/.env`; it is
  never sent to the browser.
- Keep `RECIPE_API_TOKEN` in the extractor service environment and use the same
  value in the app's `RECIPE_EXTRACTOR_TOKEN`.
- Bind the extractor service to loopback and expose it only through the reverse
  tunnel. Do not publish port 8099 through the firewall.
- Thumbnail URLs are unguessable hashes served from `/media/` and are intended
  to be public.
- Point the app's HTTPS reverse proxy at port 8787 only.
- Back up `data/recipetor.sqlite`, `data/media/`, `data/.vapid-keys.json`, and the app `.env`.
