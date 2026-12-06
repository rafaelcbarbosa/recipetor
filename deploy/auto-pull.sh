#!/bin/bash
set -euo pipefail

cd /home/coxinha/recipetor
export PATH=$PATH:/home/coxinha/.local/bin

echo "$(date): Checking for updates..."
git fetch origin main
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse origin/main)

if [ "$LOCAL" != "$REMOTE" ]; then
    echo "$(date): Updates found ($LOCAL -> $REMOTE), pulling..."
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

    for i in {1..20}; do
        sleep 1
        if curl -sf http://localhost:8787/api/health > /dev/null 2>&1; then
            HEALTH=$(curl -s http://localhost:8787/api/health)
            if echo "$HEALTH" | grep -q '"extractorAvailable":true'; then
                # commit-info.json is pretty-printed ("hash": "abc"), so allow whitespace.
                COMMIT=$(curl -s http://localhost:8787/commit-info.json \
                    | grep -o '"hash":[[:space:]]*"[^"]*"' | cut -d'"' -f4 || true)
                echo "$(date): Deploy complete - Commit: ${COMMIT:-unknown}, Extractor: OK"
                exit 0
            fi
        fi
    done

    echo "$(date): ERROR - Server started but extractor not available"
    sudo journalctl -u recipetor -n 40 --no-pager
    exit 1
else
    echo "$(date): Already up to date ($LOCAL)"
fi
