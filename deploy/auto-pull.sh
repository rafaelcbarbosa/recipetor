#!/bin/bash
set -euo pipefail

cd /home/coxinha/recipetor
export PATH=$PATH:/home/coxinha/.local/bin

# Email the site admin (RECIPETOR_ADMIN_EMAIL in .env) when a deploy fails, through the local
# Postfix the app also uses. At most one email per commit, so a broken update doesn't mail
# every minute. DEPLOY_NOTIFY_DRY_RUN=1 prints the email instead of sending it.
NOTIFIED_STAMP=/home/coxinha/.recipetor-deploy-failure-notified
notify_failure() {
    trap - ERR
    local reason="$1"
    if [ "$(cat "$NOTIFIED_STAMP" 2>/dev/null || true)" = "${REMOTE:-}" ]; then
        echo "$(date): Failure email for ${REMOTE:0:7} already sent"
        return 0
    fi
    local to
    to=$(grep -E '^RECIPETOR_ADMIN_EMAIL=' .env 2>/dev/null | head -n 1 | cut -d= -f2- | tr -d "\"'\r" || true)
    if [ -z "$to" ]; then
        echo "$(date): RECIPETOR_ADMIN_EMAIL is not set; no failure email sent"
        return 0
    fi
    local message
    message=$(
        echo "To: $to"
        echo "From: Recipetor <noreply@barbtech.com>"
        echo "Subject: Recipetor deploy failed (${REMOTE:0:7})"
        echo "Content-Type: text/plain; charset=utf-8"
        echo
        echo "$reason"
        echo
        echo "Update: ${LOCAL:-?} -> ${REMOTE:-?}"
        echo "Host: $(hostname), $(date)"
        echo
        echo "--- Last lines of auto-pull.log ---"
        tail -n 30 /home/coxinha/recipetor/auto-pull.log 2>/dev/null || true
        echo
        echo "--- Last lines of the recipetor service log ---"
        sudo -n journalctl -u recipetor -n 40 --no-pager 2>/dev/null || true
    )
    if [ "${DEPLOY_NOTIFY_DRY_RUN:-}" = "1" ]; then
        echo "$message"
        return 0
    fi
    if printf '%s\n' "$message" | /usr/sbin/sendmail -t -f noreply@barbtech.com; then
        echo "${REMOTE:-}" > "$NOTIFIED_STAMP"
        echo "$(date): Failure email queued for the admin"
    else
        echo "$(date): Could not queue the failure email"
    fi
}

echo "$(date): Checking for updates..."
git fetch origin main
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse origin/main)

if [ "$LOCAL" != "$REMOTE" ]; then
    echo "$(date): Updates found ($LOCAL -> $REMOTE), pulling..."
    # From here on, any failing step (pull, install, build, restart) emails the admin before exiting.
    trap 'notify_failure "The update stopped at line $LINENO: $BASH_COMMAND. The site may be down or still running the previous version."' ERR

    # Discard local changes to tracked files and remove untracked files (except our scripts).
    # extractor/.venv and data/ are gitignored, so the extractor environment survives.
    git checkout -- .
    git clean -fd --exclude=auto-pull.sh --exclude=auto-pull.log
    git pull origin main

    # A change to the packages needs an install before the build, or the server can't start.
    if ! git diff --quiet "$LOCAL" "$REMOTE" -- package.json package-lock.json; then
        echo "$(date): Packages changed, installing..."
        npm ci --no-audit --no-fund
    fi

    echo "$(date): Building..."
    npm run build

    echo "$(date): Restarting server..."
    sudo systemctl restart recipetor

    APP_UP=false
    for i in {1..20}; do
        sleep 1
        HEALTH=$(curl -sf http://localhost:8787/api/health 2>/dev/null) || continue
        APP_UP=true
        if echo "$HEALTH" | grep -q '"extractorAvailable":true'; then
            # commit-info.json is pretty-printed ("hash": "abc"), so allow whitespace.
            COMMIT=$(curl -s http://localhost:8787/commit-info.json \
                | grep -o '"hash":[[:space:]]*"[^"]*"' | cut -d'"' -f4 || true)
            echo "$(date): Deploy complete - Commit: ${COMMIT:-unknown}, Extractor: OK"
            exit 0
        fi
    done

    trap - ERR
    if [ "$APP_UP" = true ]; then
        echo "$(date): ERROR - Server started but extractor not available"
        notify_failure "The update is live and the site is up, but the app can't reach the recipe extractor on this server (127.0.0.1:8099, recipe-extractor service). New recipes wait in the queue until it's back."
    else
        echo "$(date): ERROR - Server did not start"
        notify_failure "The app did not start after the update, so the site is down. The service log below shows why."
    fi
    sudo journalctl -u recipetor -n 40 --no-pager || true
    exit 1
else
    echo "$(date): Already up to date ($LOCAL)"
fi
