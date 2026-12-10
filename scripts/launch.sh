#!/bin/zsh
# Starts the app's local server if it isn't already running, then opens it in the browser.
# The "Anatomy Trainer" Mac app runs this; you can also run it directly.

# Apps launched from Finder get a minimal PATH, so add the usual Node locations.
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"

cd "$(dirname "$0")/.." || exit 1
PORT=5173
URL="http://localhost:$PORT"
LOG="$HOME/Library/Logs/anatomy-trainer.log"

if ! curl -sf "$URL" >/dev/null 2>&1; then
  mkdir -p "$(dirname "$LOG")"
  nohup npx vite --port "$PORT" --strictPort > "$LOG" 2>&1 &
  for _ in {1..60}; do
    curl -sf "$URL" >/dev/null 2>&1 && break
    sleep 0.5
  done
fi

open "$URL"
