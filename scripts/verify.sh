#!/usr/bin/env bash
# Local verify gate: typecheck → unit tests → build → region performance → health check.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "[1/6] tsc --noEmit"
npx tsc --noEmit

echo "[2/6] unit tests"
bash scripts/build-tests.sh
node --test src/game/

echo "[3/6] 6-ladder look workflow CI check"
node scripts/check-look-workflow.mjs

echo "[4/6] vite build"
npm run build

echo "[5/6] ocean star regional performance"
node scripts/measure-regions.mjs

echo "[6/6] health check"
curl -sf http://127.0.0.1:3029/api/health
echo
echo "VERIFY OK"
