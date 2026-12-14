#!/usr/bin/env bash
set -euo pipefail

APK_PATH="${1:-}"
REPO="${PULSELIFE_REPO:-Ansh22x/PulseLife}"

if ! command -v adb >/dev/null 2>&1; then
  echo "Error: adb not found on PATH." >&2
  exit 1
fi

if ! adb devices | grep -qE $'\tdevice$'; then
  echo "No authorized Android device detected via adb." >&2
  echo "Connect a device with USB/Wireless Debugging enabled and re-run." >&2
  exit 1
fi

if [ -z "$APK_PATH" ]; then
  echo "Fetching latest release APK from https://github.com/$REPO/releases ..."
  URL=$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=5" | node -e '
    const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
    for (const r of data) {
      const a = (r.assets || []).find(x => x.name && x.name.endsWith(".apk"));
      if (a) { console.log(a.browser_download_url); process.exit(0); }
    }
    process.exit(1);
  ')
  mkdir -p "$(dirname "$0")/../apps/mobile/dist"
  APK_PATH="$(dirname "$0")/../apps/mobile/dist/PulseLife-android-release.apk"
  echo "Downloading -> $APK_PATH"
  curl -fsSL -L "$URL" -o "$APK_PATH"
fi

echo "Installing $APK_PATH via adb install -r ..."
adb install -r "$APK_PATH"
echo "Launching ai.pulselife.app ..."
adb shell monkey -p ai.pulselife.app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
echo "Done! PulseLife installed successfully."
