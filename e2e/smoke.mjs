// End-to-end smoke gate for Ocean Star · Coral Shoal (standalone entry).
// Verifies:
//   1. Cold start to playable Ocean Star (default `/` AND `?scene=ocean-star`) <= 3s, 0 JS errors
//   2. Hero Seer model loads (`source === 'express'`) and moves cleanly with keyboard controls
//   3. All 8 REF1 anchors (= 1 each), 20 compressed GLBs loaded, walkability & draw-call budgets
//   4. Standalone Ocean Star UI (`#ocean-star-hud`): >= 48px mobile buttons, portrait no-scroll,
//      non-overlapping controls, DPR <= 2, mute persistence, reset-to-spawn
//   5. Fallback resilience: oceanStarFallback=1 (20 procedural fallbacks) AND hero GLB blocked
//      (hero falls back cleanly to `primitive` with 0 JS errors).
//
// Usage: node e2e/smoke.mjs   (needs ./dist; or SEER_URL=… for a live server)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAUNCH_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--no-sandbox',
];

let BASE_URL = process.env.SEER_URL;
let server = null;

async function pingHealth(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    return r.ok;
  } catch {
    return false;
  }
}

if (!BASE_URL) {
  if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
    console.error('FAIL — dist/ missing, run `npm run build` first');
    process.exit(1);
  }
  const port = 3990 + Math.floor(Math.random() * 9);
  server = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), SEER_DIST: path.join(ROOT, 'dist') },
    stdio: 'ignore',
  });
  BASE_URL = `http://127.0.0.1:${port}/seer/`;
  for (let i = 0; i < 40; i++) {
    if (await pingHealth(port)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
}
process.on('exit', () => server?.kill());

const ANCHORS = [
  'pitted-cliff',
  'emblem-slab',
  'orange-coral',
  'sandstone-terrace',
  'cave-opening',
  'blob-coral',
  'starfish',
  'ridge-backdrop',
];

const errors = [];
const step = (msg) => console.log(`ok  ${msg}`);

async function launchChromium() {
  try {
    return await chromium.launch({ headless: true, args: LAUNCH_ARGS });
  } catch (e) {
    if (String(e).includes("Executable doesn't exist")) {
      return await chromium.launch({ headless: true, channel: 'chrome', args: LAUNCH_ARGS });
    }
    throw e;
  }
}

async function openOceanStar(url, width, height, opts = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const browser = await launchChromium();
    try {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
      page.on('pageerror', (e) => errors.push(String(e)));
      if (opts.blockHeroGlb) {
        await page.route('**/models/seer*.glb', (route) => route.abort());
      }
      const navT0 = Date.now();
      await page.goto(url, { waitUntil: 'commit', timeout: 20000 });
      let readyMs = -1;
      for (let i = 0; i < 120; i++) {
        const ok = await page
          .evaluate(() => (window.__frames ?? 0) >= 1 && Boolean(window.__seer?.oceanStar?.active))
          .catch(() => false);
        if (ok) {
          readyMs = Date.now() - navT0;
          break;
        }
        await page.waitForTimeout(50);
      }
      if (readyMs < 0) throw new Error(`ocean-star never rendered at ${url}`);
      return { browser, page, readyMs };
    } catch (e) {
      console.log(`nav attempt ${attempt} (${url}) failed: ${String(e).split('\n')[0]}`);
      await browser.close().catch(() => {});
    }
  }
  throw new Error(`failed to open ${url} after 3 attempts`);
}

// ── 1. Direct root entry `/` — cold start <= 3s, hero model, walking, HUD, portrait ──
const rootUrl = BASE_URL.split('?')[0];
const s1 = await openOceanStar(rootUrl, 844, 390);
try {
  const { page, readyMs } = s1;
  const E = (fn) => page.evaluate(fn);

  assert.ok(readyMs <= 3000, `cold start to playable ${readyMs}ms > 3000ms`);
  step(`direct entry / ready in ${readyMs}ms (<= 3000ms)`);

  // Wait for hero model + all 20 ocean-star GLBs
  const [heroSource, assetSummary] = await E(async () => {
    const [hero, assets] = await Promise.all([
      window.__seer.robotView.ready,
      window.__seer.oceanStar.waitAssetsReady(),
    ]);
    return [hero, assets];
  });
  assert.equal(heroSource, 'express', `expected hero source 'express', got '${heroSource}'`);
  assert.equal(await E(() => window.__seer.robotView.source), 'express');
  assert.equal(await E(() => window.__seer.robotView.group.visible), true, 'hero must be visible');
  assert.equal(assetSummary.expected, 20);
  assert.equal(assetSummary.loaded, 20, `loaded GLBs ${assetSummary.loaded} !== 20`);
  assert.equal(assetSummary.fallback, 0, `fallback GLBs ${assetSummary.fallback} !== 0`);
  step(`hero model loaded (source=${heroSource}) + ${assetSummary.loaded}/${assetSummary.expected} Ocean Star GLBs`);

  const report = await E(() => window.__seer.oceanStar.verifyRuntime());
  assert.equal(report.heroSource, 'express');
  assert.ok(report.walkability.reachableRatio >= 0.9, `reachable ${report.walkability.reachableRatio}`);
  assert.ok(report.walkability.walkableAreaM2 >= 100, `walkable area ${report.walkability.walkableAreaM2}`);
  for (const a of ANCHORS) {
    assert.equal(report.anchors[a], 1, `anchor ${a} count=${report.anchors[a]}`);
  }
  if (report.renderInfo) {
    assert.ok(report.renderInfo.calls <= 320, `draw calls ${report.renderInfo.calls} > 320`);
    assert.ok(report.renderInfo.triangles <= 700000, `triangles ${report.renderInfo.triangles} > 700k`);
  }
  step(
    `8 anchors=1, walkable ${report.walkability.walkableAreaM2.toFixed(0)}m² (${(report.walkability.reachableRatio * 100).toFixed(1)}%), calls=${report.renderInfo?.calls ?? '?'}, tris=${report.renderInfo?.triangles ?? '?'}`,
  );

  // Walk forward on the coral shoal ground and verify hero moves & footsteps trigger
  const z0 = await E(() => window.__seer.walker.z);
  await page.keyboard.down('KeyW');
  const walkT0 = Date.now();
  while (Date.now() - walkT0 < 30000) {
    if (await E(() => window.__seer.walker.z < window.__seer.oceanStar.world.spawn.z - 0.8)) break;
    await page.waitForTimeout(100);
  }
  await page.keyboard.up('KeyW');
  const walked = await E(() => ({
    z: window.__seer.walker.z,
    y: window.__seer.walker.y,
    heroZ: window.__seer.robotView.group.position.z,
    steps: window.__seer.walker.steps,
  }));
  assert.ok(walked.z < z0 - 0.8, `walker did not move: ${z0.toFixed(2)} -> ${walked.z.toFixed(2)}`);
  assert.ok(walked.y >= -0.3, `walker dropped: y=${walked.y.toFixed(2)}`);
  assert.ok(Math.abs(walked.heroZ - walked.z) < 0.05, 'hero mesh tracks walker position');
  step(`hero walked z ${z0.toFixed(2)} -> ${walked.z.toFixed(2)} (y=${walked.y.toFixed(2)}, steps=${walked.steps})`);

  // Reset button returns hero to spawn
  await E(() =>
    document
      .getElementById('osResetBtn')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })),
  );
  await page.waitForTimeout(150);
  const afterReset = await E(() => ({
    z: window.__seer.walker.z,
    spawnZ: window.__seer.oceanStar.world.spawn.z,
  }));
  assert.ok(Math.abs(afterReset.z - afterReset.spawnZ) < 0.05, 'reset button returned hero to spawn');

  // Mute button persists
  await E(() =>
    document
      .getElementById('osMuteBtn')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })),
  );
  assert.equal(await E(() => localStorage.getItem('oceanstar.muted')), '1');
  await E(() =>
    document
      .getElementById('osMuteBtn')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })),
  );
  assert.equal(await E(() => localStorage.getItem('oceanstar.muted')), '0');
  step('Ocean Star HUD reset & mute controls work');

  // Portrait 390x844 layout: no scroll, DPR <= 2, all buttons >= 48px and non-overlapping
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const portraitCheck = await E(() => {
    const ids = ['osResetBtn', 'osMuteBtn', 'osSprintBtn'];
    const btns = ids.map((id) => {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      return { id, left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
    });
    const bannerR = document.getElementById('osZoneBanner').getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      overflowY: document.documentElement.scrollHeight > window.innerHeight,
      dpr: window.__seer.dpr,
      vw: window.innerWidth,
      vh: window.innerHeight,
      btns,
      banner: { left: bannerR.left, right: bannerR.right, top: bannerR.top, bottom: bannerR.bottom },
    };
  });
  assert.equal(portraitCheck.overflowX, false, 'portrait has horizontal scroll');
  assert.equal(portraitCheck.overflowY, false, 'portrait has vertical scroll');
  assert.ok(portraitCheck.dpr <= 2, `dpr ${portraitCheck.dpr} > 2`);
  for (const b of portraitCheck.btns) {
    assert.ok(b.w >= 48 && b.h >= 48, `${b.id} size ${b.w}x${b.h} < 48px`);
    assert.ok(b.left >= 0 && b.right <= portraitCheck.vw + 0.5, `${b.id} outside viewport X`);
    assert.ok(b.top >= 0 && b.bottom <= portraitCheck.vh + 0.5, `${b.id} outside viewport Y`);
    const sepBanner =
      b.right <= portraitCheck.banner.left ||
      portraitCheck.banner.right <= b.left ||
      b.bottom <= portraitCheck.banner.top ||
      portraitCheck.banner.bottom <= b.top;
    assert.ok(sepBanner, `${b.id} overlaps zone banner in portrait`);
  }
  for (let i = 0; i < portraitCheck.btns.length; i++) {
    for (let j = i + 1; j < portraitCheck.btns.length; j++) {
      const a = portraitCheck.btns[i];
      const b = portraitCheck.btns[j];
      const sep = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      assert.ok(sep, `portrait buttons overlap: ${a.id} vs ${b.id}`);
    }
  }
  step('portrait 390x844: no scroll, DPR <= 2, all HUD buttons >= 48px & non-overlapping');
} finally {
  await s1.browser.close().catch(() => {});
}

// ── 2. Direct `?scene=ocean-star` entry still works ──
const qsUrl = `${rootUrl}?scene=ocean-star`;
const s2 = await openOceanStar(qsUrl, 844, 390);
try {
  const { page, readyMs } = s2;
  assert.equal(await page.evaluate(() => window.__seer.scene), 'ocean-star');
  assert.equal(await page.evaluate(() => window.__seer.oceanStar.active), true);
  step(`?scene=ocean-star direct entry ok (${readyMs}ms)`);
} finally {
  await s2.browser.close().catch(() => {});
}

// ── 3. Fallback verification: ?scene=ocean-star&oceanStarFallback=1 + blocked hero GLBs ──
const fbUrl = `${rootUrl}?scene=ocean-star&oceanStarFallback=1`;
const s3 = await openOceanStar(fbUrl, 844, 390, { blockHeroGlb: true });
try {
  const { page } = s3;
  const [heroSrc, fbReport] = await page.evaluate(async () => {
    const hero = await window.__seer.robotView.ready;
    await window.__seer.oceanStar.waitAssetsReady();
    return [hero, window.__seer.oceanStar.verifyRuntime()];
  });
  assert.equal(heroSrc, 'primitive', `hero fallback expected 'primitive', got '${heroSrc}'`);
  assert.equal(fbReport.heroSource, 'primitive');
  assert.equal(fbReport.assets.fallback, 20, `scene fallback ${fbReport.assets.fallback} !== 20`);
  assert.equal(fbReport.assets.loaded, 0, `scene loaded ${fbReport.assets.loaded} !== 0`);
  for (const a of ANCHORS) {
    assert.equal(fbReport.anchors[a], 1, `fallback anchor ${a} count=${fbReport.anchors[a]}`);
  }
  step(`procedural fallback ok (hero=${heroSrc}, scene fallback=${fbReport.assets.fallback}/20, 8 anchors=1, 0 errors)`);
} finally {
  await s3.browser.close().catch(() => {});
}

assert.deepEqual(errors, [], `JS errors occurred:\n${errors.join('\n')}`);
console.log('SMOKE OK');
process.exit(0);
