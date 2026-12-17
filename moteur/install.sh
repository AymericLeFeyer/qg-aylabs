#!/usr/bin/env bash
# Installe le moteur du QG comme agent launchd : il démarre avec la session macOS et redémarre s'il tombe.
# Réglages dans ../.env : MOTEUR_TOKEN (la même clé que la stack qg-aylabs), QG_URL (https://qg.lefeyer.fr).
# Désinstaller : launchctl bootout gui/$(id -u)/fr.aylabs.qg-moteur && rm ~/Library/LaunchAgents/fr.aylabs.qg-moteur.plist
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
PLIST="$HOME/Library/LaunchAgents/fr.aylabs.qg-moteur.plist"
LOG="$HOME/Library/Logs/qg-aylabs-moteur.log"
grep -q '^MOTEUR_TOKEN=' "$DIR/.env" 2>/dev/null || { echo "MOTEUR_TOKEN manquant dans $DIR/.env"; exit 1; }
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>fr.aylabs.qg-moteur</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>--disable-warning=ExperimentalWarning</string><string>$DIR/moteur/moteur.ts</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>HOME</key><string>$HOME</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/fr.aylabs.qg-moteur" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Moteur du QG installé (logs : $LOG)"
