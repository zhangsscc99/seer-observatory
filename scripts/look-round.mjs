#!/usr/bin/env node
// Enforced 6-ladder per-round visual iteration runner for Ocean Star (Gap #9).
// Runs the mandatory gates synchronously in order, captures REF5 | REF6 | ROUND N side-by-side
// comparison screenshot, writes structured round-<N>-metrics.json, and prints before/after deltas.
//
// Usage:
//   node scripts/look-round.mjs --round 11 --ladder L3+L4 --title "Water physics + height fog"
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots');

const args = process.argv.slice(2);
function getArg(flag, fallback = '') {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
}

const roundNum = Number(getArg('--round', process.env.ROUND || '0'));
const ladder = getArg('--ladder', 'L1-L6');
const title = getArg('--title', `Round ${roundNum}`);

if (!Number.isInteger(roundNum) || roundNum < 1) {
  console.error('Usage: node scripts/look-round.mjs --round <positive-int> --ladder <L1..L6> [--title "..."]');
  process.exit(1);
}

const validLadderRe = /L[1-6]/;
if (!validLadderRe.test(ladder)) {
  console.error(`Invalid --ladder "${ladder}": must reference one or more 6-ladder stages L1..L6`);
  process.exit(1);
}

function runStep(label, cmd, cmdArgs, extraEnv = {}) {
  console.log(`\n══ [${label}] ${cmd} ${cmdArgs.join(' ')}`);
  const res = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    env: { ...process.env, ...extraEnv },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  if (res.status !== 0) {
    console.error(`FAIL [${label}] exited with code ${res.status}`);
    process.exit(res.status || 1);
  }
  return res.stdout || '';
}

runStep('1/7 tsc', 'npx', ['tsc', '--noEmit']);
runStep('2/7 build-tests', 'bash', ['scripts/build-tests.sh']);
runStep('2b/7 unit-tests', process.execPath, ['--test', 'src/game/']);
runStep('3/7 build', 'npm', ['run', 'build']);
const shootOut = runStep('4/7 shoot-ocean-star', process.execPath, ['scripts/shoot-ocean-star.mjs'], {
  ROUND: String(roundNum),
});
runStep('5/7 e2e/smoke', process.execPath, ['e2e/smoke.mjs']);
runStep('6/7 measure-look', process.execPath, ['scripts/measure-look.mjs']);
runStep('7/7 measure-regions', process.execPath, ['scripts/measure-regions.mjs']);

// Parse JSON payload emitted by scripts/shoot-ocean-star.mjs
const jsonStart = shootOut.indexOf('{');
if (jsonStart === -1) {
  console.error('FAIL — could not parse JSON output from scripts/shoot-ocean-star.mjs');
  process.exit(1);
}
const shotData = JSON.parse(shootOut.slice(jsonStart));
const cmp = shotData.ref1Comparison;

const snapshot = {
  round: roundNum,
  ladder,
  title,
  timestamp: new Date().toISOString(),
  cmpImage: `docs/reference/oceanstar/shots/round-${roundNum}-cmp.png`,
  heroRender: shotData.heroRender,
  landRender: shotData.landRender,
  shadows: shotData.shadows,
  groundCaustics: shotData.groundCaustics,
  underwater: shotData.underwater,
  metrics: {
    meanLuma: cmp.shotMeanLuma,
    medSat: cmp.shotMedianSat,
    satRatio: cmp.satRatio,
    avgHueDeltaDeg: cmp.avgHueDeltaDeg,
    maxHueDeltaDeg: cmp.maxHueDeltaDeg,
    regions: Object.fromEntries(
      Object.entries(cmp.regions).map(([k, v]) => [
        k,
        { shotHue: v.shotHue, refHue: v.refHue, deltaRef6: v.hueDeltaDeg, deltaRef5: v.hueDeltaRef5Deg, pass: v.pass },
      ]),
    ),
  },
};

const metricsPath = path.join(SHOTS_DIR, `round-${roundNum}-metrics.json`);
writeFileSync(metricsPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

const prevPath = path.join(SHOTS_DIR, `round-${roundNum - 1}-metrics.json`);
let deltaNote = '';
if (existsSync(prevPath)) {
  const prev = JSON.parse(readFileSync(prevPath, 'utf8'));
  const dCalls = (snapshot.heroRender?.calls ?? 0) - (prev.heroRender?.calls ?? 0);
  const dTris = (snapshot.heroRender?.triangles ?? 0) - (prev.heroRender?.triangles ?? 0);
  const dAo = (snapshot.shadows?.contactShadowCount ?? 0) - (prev.shadows?.contactShadowCount ?? 0);
  const dSat = Number(((snapshot.metrics.satRatio ?? 0) - (prev.metrics?.satRatio ?? 0)).toFixed(3));
  deltaNote = `Δ vs Round ${roundNum - 1}: calls ${dCalls >= 0 ? '+' : ''}${dCalls}, tris ${dTris >= 0 ? '+' : ''}${dTris}, ao ${dAo >= 0 ? '+' : ''}${dAo}, satRatio ${dSat >= 0 ? '+' : ''}${dSat}`;
}

const r = snapshot.metrics.regions;
console.log('\n══ ROUND SUMMARY (paste into docs/OCEAN-STAR.md) ══');
console.log(`Saved: ${path.relative(ROOT, metricsPath)}`);
if (deltaNote) console.log(deltaNote);
console.log(
  `Round ${roundNum} (${ladder} · ${title}) | calls=${snapshot.heroRender?.calls}/${snapshot.landRender?.calls} | tris=${snapshot.heroRender?.triangles} | ao=${snapshot.shadows?.contactShadowCount} | luma=${snapshot.metrics.meanLuma} | satRatio=${snapshot.metrics.satRatio} | hues: L ${r['left-cliff'].deltaRef6}° / C ${r['center-coral'].deltaRef6}° / R ${r['right-terrace'].deltaRef6}° / S ${r['foreground-sand'].deltaRef6}° / W ${r['water-surface'].deltaRef6}° (avg ${snapshot.metrics.avgHueDeltaDeg}°)`,
);
console.log('LOOK ROUND OK');
