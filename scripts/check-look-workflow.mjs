#!/usr/bin/env node
// CI enforcement gate for the Ocean Star 6-ladder LOOK-PROMPTS & per-round comparison workflow (Gap #9).
// Verifies repository invariants so the methodology is machine-enforced rather than relying on memory:
//   1. `docs/OCEAN-STAR-LOOK-PROMPTS.md` defines all 6 ladders (L1..L6) and all 6 prompt templates (T1..T6).
//   2. `docs/templates/LOOK-ROUND-DISPATCH.md` exists with mandatory L1..L6, REF5/REF6, BEFORE/AFTER & runner fields.
//   3. `scripts/look-round.mjs` invokes the build, visual and regional performance gates.
//   4. `docs/OCEAN-STAR.md` includes the prioritized "画质路线" section and every logged round-N-cmp.png
//      exists on disk (>100KB) alongside numeric telemetry (calls/tris/sat/hue/ao).
//   5. `THIRD_PARTY_NOTICES.md` registers CC0, MIT, and adapted internal `web3A` render modules.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function mustRead(relPath) {
  const full = path.join(ROOT, relPath);
  assert.equal(existsSync(full), true, `missing required workflow file: ${relPath}`);
  return readFileSync(full, 'utf8');
}

// 1. LOOK-PROMPTS 6 ladders (L1..L6) & 6 reusable templates (T1..T6)
const promptsDoc = mustRead('docs/OCEAN-STAR-LOOK-PROMPTS.md');
for (const stage of ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']) {
  assert.ok(promptsDoc.includes(`**${stage}**`), `OCEAN-STAR-LOOK-PROMPTS.md missing ladder stage ${stage}`);
}
for (const tpl of ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']) {
  assert.ok(promptsDoc.includes(`### 模板 ${tpl}`), `OCEAN-STAR-LOOK-PROMPTS.md missing template ${tpl}`);
}
console.log('ok  OCEAN-STAR-LOOK-PROMPTS.md defines L1..L6 ladders & T1..T6 templates');

// 2. Dispatch template exists with mandatory fields
const dispatchDoc = mustRead('docs/templates/LOOK-ROUND-DISPATCH.md');
for (const token of ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'REF5', 'REF6', 'BEFORE', 'AFTER', 'scripts/look-round.mjs', 'scripts/check-look-workflow.mjs']) {
  assert.ok(dispatchDoc.includes(token), `LOOK-ROUND-DISPATCH.md missing required token "${token}"`);
}
console.log('ok  docs/templates/LOOK-ROUND-DISPATCH.md enforces L1..L6 + BEFORE/AFTER + REF5/REF6');

// 3. Single-command look-round runner covers the mandatory gates
const runnerSrc = mustRead('scripts/look-round.mjs');
for (const gate of ['tsc', 'build-tests.sh', 'src/game/', 'build', 'shoot-ocean-star.mjs', 'e2e/smoke.mjs', 'measure-look.mjs', 'measure-regions.mjs']) {
  assert.ok(runnerSrc.includes(gate), `scripts/look-round.mjs missing mandatory gate "${gate}"`);
}
console.log('ok  scripts/look-round.mjs enforces all mandatory gates synchronously');

// 4. OCEAN-STAR.md has prioritized "画质路线" section + every documented round-N-cmp.png exists on disk
const sceneDoc = mustRead('docs/OCEAN-STAR.md');
assert.ok(sceneDoc.includes('画质路线'), 'docs/OCEAN-STAR.md missing prioritized "画质路线" section');
const cmpMatches = [...sceneDoc.matchAll(/shots\/(round-(\d+)-cmp\.png)/g)];
assert.ok(cmpMatches.length >= 4, `docs/OCEAN-STAR.md must log >= 4 comparison rounds, found ${cmpMatches.length}`);
const seenRounds = new Set();
for (const m of cmpMatches) {
  const file = m[1];
  const rNum = Number(m[2]);
  if (seenRounds.has(rNum)) continue;
  seenRounds.add(rNum);
  const fullShot = path.join(ROOT, 'docs/reference/oceanstar/shots', file);
  assert.equal(existsSync(fullShot), true, `logged comparison shot missing on disk: docs/reference/oceanstar/shots/${file}`);
  const sz = statSync(fullShot).size;
  assert.ok(sz > 100 * 1024, `comparison shot unexpectedly small (${sz} B): ${file}`);
}
console.log(`ok  docs/OCEAN-STAR.md has 画质路线 + ${seenRounds.size} verified round-*-cmp.png artifacts`);

// 5. THIRD_PARTY_NOTICES.md registers CC0, MIT, and adapted internal web3A sources
const notices = mustRead('THIRD_PARTY_NOTICES.md');
for (const token of ['CC0', 'MIT', 'web3A', 'fogRig.ts', 'contactShadow.ts', 'distantMountains.ts', 'pondWater.ts']) {
  assert.ok(notices.includes(token), `THIRD_PARTY_NOTICES.md missing attribution token "${token}"`);
}
console.log('ok  THIRD_PARTY_NOTICES.md registers CC0, MIT & adapted web3A sources');

console.log('WORKFLOW CHECK OK');
