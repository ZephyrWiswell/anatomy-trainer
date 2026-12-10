#!/bin/zsh
# Builds "Anatomy Trainer.app" in ~/Applications. Double-click it (or keep it in the Dock) to start studying.
set -e

REPO="$(cd "$(dirname "$0")/.." && pwd)"
APP="$HOME/Applications/Anatomy Trainer.app"

mkdir -p "$HOME/Applications"
rm -rf "$APP"
osacompile -o "$APP" -e "do shell script \"/bin/zsh '$REPO/scripts/launch.sh' > /dev/null 2>&1 &\""
echo "Created $APP"
echo "Open it from Finder > Applications, or drag it to your Dock."
