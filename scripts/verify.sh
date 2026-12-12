#!/usr/bin/env bash
# Local verify gate: typecheck → unit tests → build → FPS, regional rendering and pixels → health check.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "[1/7] tsc --noEmit"
npx tsc --noEmit

echo "[2/7] unit tests"
bash scripts/build-tests.sh
node --test src/game/

echo "[3/7] 6-ladder look workflow CI check"
node scripts/check-look-workflow.mjs

echo "[4/7] vite build"
npm run build

echo "[5/7] ocean star frame rate"
node scripts/measure-fps.mjs

echo "[6/7] ocean star regional performance and pixels"
node scripts/measure-regions.mjs

echo "[7/7] health check"
curl -sf http://127.0.0.1:3029/api/health
echo
echo "VERIFY OK"
