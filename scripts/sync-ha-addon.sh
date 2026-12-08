#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET_DIR="$ROOT_DIR/peptilog/app"
FILES=(package.json package-lock.json index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json)

if [[ "${1:-}" == "--check" ]]; then
  if [[ ! -d "$TARGET_DIR" ]]; then
    echo "Error: $TARGET_DIR does not exist. Run 'npm run addon:sync'." >&2
    exit 1
  fi
  for f in "${FILES[@]}"; do
    if ! diff -q "$ROOT_DIR/$f" "$TARGET_DIR/$f" >/dev/null 2>&1; then
      echo "Drift detected in $f. Run 'npm run addon:sync'." >&2
      exit 1
    fi
  done
  for d in src public; do
    if ! diff -rq "$ROOT_DIR/$d" "$TARGET_DIR/$d" >/dev/null 2>&1; then
      echo "Drift detected in $d/. Run 'npm run addon:sync'." >&2
      exit 1
    fi
  done
  echo "peptilog/app is in sync with root source."
  exit 0
fi

rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"

for f in "${FILES[@]}"; do
  cp "$ROOT_DIR/$f" "$TARGET_DIR/"
done
cp -R "$ROOT_DIR/src" "$TARGET_DIR/src"
cp -R "$ROOT_DIR/public" "$TARGET_DIR/public"

echo "Synced app source into $TARGET_DIR"
