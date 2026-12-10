// Captures Ocean Star screenshots at the REF1 1280x720 camera + playable 844x390 & 390x844,
// waits on the `ocean-star:ready` event (zero waitForTimeout guessing), verifies §0 no-placeholder
// invariants, generates `round-<n>-cmp.png` (left REF1 | right shot), and reports REF1 colorimetric metrics.
//
// Usage:
//   node scripts/shoot-ocean-star.mjs
//   ROUND=1 node scripts/shoot-ocean-star.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { compareWithRef1 } from './ref1-metrics.mjs';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(SHOTS_DIR, { recursive: true });

if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
  console.error('dist/ missing — run npm run build first');
  process.exit(1);
}

const port = 3960 + Math.floor(Math.random() * 25);
const server = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
  env: { ...process.env, PORT: String(port), SEER_DIST: path.join(ROOT, 'dist') },
  stdio: 'ignore',
});
const cleanup = () => server.kill();
process.on('exit', cleanup);

for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    if (r.ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 150));
}

const URL = `http://127.0.0.1:${port}/seer/?scene=ocean-star`;
const LAUNCH_ARGS =
  process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
    ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
const roundTag = process.env.ROUND ? String(process.env.ROUND) : '';

const waitFrames = async (page, n) => {
  const start = await page.evaluate(() => window.__frames ?? 0);
  await page.waitForFunction((target) => (window.__frames ?? 0) >= target, start + n, { timeout: 60000 });
};

let browser;
try {
  browser = await chromium.launch({ headless: true, args: LAUNCH_ARGS });
} catch (e) {
  if (String(e).includes("Executable doesn't exist")) {
    browser = await chromium.launch({ headless: true, channel: 'chrome', args: LAUNCH_ARGS });
  } else {
    throw e;
  }
}

const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  await page.addInitScript(() => {
    window.__osReadyFired = false;
    window.__osReadySnap = null;
    window.addEventListener('ocean-star:ready', (ev) => {
      const loadingEl = document.getElementById('osLoadingScreen');
      const rt = window.__seer?.oceanStar?.verifyRuntime?.() ?? null;
      window.__osReadyFired = true;
      window.__osReadySnap = {
        detail: ev.detail,
        loadingVisible: loadingEl ? getComputedStyle(loadingEl).display !== 'none' : false,
        rt,
      };
    });
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  const navStart = Date.now();
  await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => Boolean(window.__osReadyFired) || Boolean(window.__seer?.isReady), {
    timeout: 60000,
  });
  const readyElapsedMs = Date.now() - navStart;

  const snap = await page.evaluate(() => ({
    snap: window.__osReadySnap,
    rt: window.__seer.oceanStar.verifyRuntime(),
    loadingVisible: getComputedStyle(document.getElementById('osLoadingScreen')).display !== 'none',
  }));

  // Strict §0 assertions on first visible frame
  assert.equal(snap.rt.heroSource, 'express', `expected heroSource==='express', got '${snap.rt.heroSource}'`);
  assert.ok(snap.rt.assets.expected > 0);
  assert.equal(snap.rt.assets.loaded, snap.rt.assets.expected, 'all required spawn GLBs must load');
  assert.equal(snap.rt.assets.failed, 0, `expected 0 failed GLBs, got ${snap.rt.assets.failed}`);
  assert.equal(snap.rt.hasPrimitiveRobotNodes, false, 'primitive robot nodes must not exist in scene');
  assert.equal(snap.loadingVisible, false, 'loading screen must be hidden after ready');

  // 1) Hero 1280x720 (REF1 main camera — hide HUD during pure scene comparison shot!)
  await page.evaluate(() => {
    window.__seer.oceanStar.applyPreset('ref4-hero');
    document.getElementById('ocean-star-hud').style.display = 'none';
  });
  await waitFrames(page, 2);
  const heroReport = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());
  const heroPng = await page.screenshot({ timeout: 120000 });
  writeFileSync(path.join(SHOTS_DIR, 'ocean-star-hero-1280x720.png'), heroPng);
  if (roundTag) {
    writeFileSync(path.join(SHOTS_DIR, `round-${roundTag}-hero.png`), heroPng);
  }

  // Compute REF1 colorimetric comparison & optional round-<n>-cmp.png side-by-side
  const cmp = await compareWithRef1(page, heroPng, {
    makeSideBySide: Boolean(roundTag),
    labelRight: roundTag ? `ROUND ${roundTag} (Ocean Star)` : 'Ocean Star',
  });
  if (roundTag && cmp.cmpBase64) {
    writeFileSync(path.join(SHOTS_DIR, `round-${roundTag}-cmp.png`), Buffer.from(cmp.cmpBase64, 'base64'));
  }

  // Restore HUD for playable shots
  await page.evaluate(() => {
    document.getElementById('ocean-star-hud').style.display = '';
  });

  // Optional debug angles
  if (process.env.SEER_DEBUG_ANGLES) {
    for (const preset of ['emblem-closeup', 'terrace-cave', 'water-lookup', 'overview']) {
      await page.evaluate((p) => window.__seer.oceanStar.applyPreset(p), preset);
      await waitFrames(page, 2);
      const png = await page.screenshot({ timeout: 120000 });
      writeFileSync(path.join(SHOTS_DIR, `_debug-${preset}.png`), png);
    }
  }

  // 2) Playable landscape 844x390
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => window.__seer.oceanStar.clearCamera());
  await waitFrames(page, 2);
  const landReport = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());
  const landPng = await page.screenshot({ timeout: 120000 });
  writeFileSync(path.join(SHOTS_DIR, 'ocean-star-landscape-844x390.png'), landPng);

  // 3) Playable portrait 390x844
  await page.setViewportSize({ width: 390, height: 844 });
  await waitFrames(page, 2);
  const portPng = await page.screenshot({ timeout: 120000 });
  writeFileSync(path.join(SHOTS_DIR, 'ocean-star-portrait-390x844.png'), portPng);

  const { cmpBase64: _omit, ...metricsOut } = cmp;
  console.log(
    JSON.stringify(
      {
        round: roundTag || null,
        readyElapsedMs,
        heroSource: heroReport.heroSource,
        glbs: `${heroReport.assets.loaded}/${heroReport.assets.expected}`,
        heroRender: heroReport.renderInfo,
        landRender: landReport.renderInfo,
        anchors: heroReport.anchors,
        shadows: heroReport.shadows,
        groundCaustics: heroReport.groundCaustics,
        postProcess: heroReport.postProcess,
        lod: heroReport.lod,
        underwater: heroReport.underwater,
        ref1Comparison: metricsOut,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close().catch(() => {});
  cleanup();
}

if (errors.length) process.exit(1);
process.exit(0);
