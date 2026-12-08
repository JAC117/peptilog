#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET_DIR="$ROOT_DIR/peptilog/app"

rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"

cp "$ROOT_DIR/package.json" "$ROOT_DIR/package-lock.json" "$ROOT_DIR/index.html" "$ROOT_DIR/vite.config.ts" "$ROOT_DIR/tsconfig.json" "$ROOT_DIR/tsconfig.app.json" "$ROOT_DIR/tsconfig.node.json" "$TARGET_DIR/"
cp -R "$ROOT_DIR/src" "$TARGET_DIR/src"
cp -R "$ROOT_DIR/public" "$TARGET_DIR/public"

echo "Synced app source into $TARGET_DIR"
