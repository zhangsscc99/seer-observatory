// Look-metrics & visual regression gate for Ocean Star · Coral Shoal ONLY.
// Waits on `ocean-star:ready` event (zero waitForTimeout guessing), verifies §0 invariants
// (heroSource==='express', glbs===20/20, zero primitive robot nodes, loading screen hidden),
// verifies shadows/AO, ground caustics, postprocess, draw-call/tri budgets,
// luminance band (844x390 landscape + 390x844 portrait), AND REF1 colorimetric gate
// (median saturation <= REF1 * 1.25; 5-region average hue delta <= 25 deg).
//
// Usage: node scripts/measure-look.mjs
//   SEER_FAST=1  shoots landscape + REF1 check only (skips portrait)
//   SEER_URL=http://127.0.0.1:3029/seer/  measure a running server instead of spawning ./dist
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareWithRef1 } from './ref1-metrics.mjs';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const E2E_SHOTS = path.join(ROOT, 'e2e/shots');
const DOC_SHOTS = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(E2E_SHOTS, { recursive: true });
mkdirSync(DOC_SHOTS, { recursive: true });

const LAUNCH_ARGS =
  process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
    ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
    : [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--no-sandbox',
      ];

const THRESH = {
  meanMin: 110,
  meanMax: 215,
  darkFracMin: 0.02,
  darkFracMax: 0.06,
  fgDropMinPct: 12.0,
  p95: 175,
};

const EXPLICIT_URL = process.env.SEER_URL;
let server = null;
let serverPort = 0;
let URL = EXPLICIT_URL || '';

async function pingHealth(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function spawnPreview() {
  if (server) {
    server._stopping = true;
    server.kill();
    server = null;
  }
  if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
    console.error('FAIL — dist/ missing, run `npm run build` first');
    process.exit(1);
  }
  const port = 3900 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), SEER_DIST: path.join(ROOT, 'dist') },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr?.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  child.on('exit', (code, signal) => {
    if (!child._stopping) {
      console.error(
        `preview server (port ${port}) exited unexpectedly: code=${code} signal=${signal}${stderr ? `\n${stderr.trim()}` : ''}`,
      );
    }
  });
  server = child;
  serverPort = port;
  URL = `http://127.0.0.1:${port}/seer/?scene=ocean-star`;
  for (let i = 0; i < 40; i++) {
    if (child.exitCode !== null) break;
    if (await pingHealth(port)) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

async function ensureServer() {
  if (EXPLICIT_URL) {
    URL = EXPLICIT_URL.includes('scene=ocean-star')
      ? EXPLICIT_URL
      : `${EXPLICIT_URL}${EXPLICIT_URL.includes('?') ? '&' : '?'}scene=ocean-star`;
    return;
  }
  if (server && server.exitCode === null && (await pingHealth(serverPort))) return;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (await spawnPreview()) return;
  }
  console.error('FAIL — preview server failed to become healthy');
  process.exit(1);
}

const cleanup = () => {
  if (server) {
    server._stopping = true;
    server.kill();
  }
};
process.on('exit', cleanup);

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

async function openReady(width, height, errors) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await ensureServer();
    const browser = await launchChromium();
    try {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
      await page.addInitScript(() => {
        window.__osReadyFired = false;
        window.__osReadyFirstSnap = null;
        window.addEventListener('ocean-star:ready', () => {
          const loadingEl = document.getElementById('osLoadingScreen');
          window.__osReadyFired = true;
          window.__osReadyFirstSnap = {
            heroSource: window.__seer?.robotView?.source ?? null,
            assets: window.__seer?.oceanStar?.getAssetSummary?.() ?? null,
            hasPrimitiveRobotNodes: window.__seer?.oceanStar?.detectPrimitiveRobotNodes?.() ?? true,
            loadingVisible: loadingEl ? getComputedStyle(loadingEl).display !== 'none' : true,
          };
        });
      });
      page.on('pageerror', (e) => errors.push(String(e)));
      const t0 = Date.now();
      await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
      await page.waitForFunction(
        () => Boolean(window.__osReadyFired) || Boolean(window.__seer?.isReady),
        undefined,
        { timeout: 120000 },
      );
      const readyMs = Date.now() - t0;
      return { browser, page, readyMs };
    } catch (e) {
      console.log(`nav attempt ${attempt} (${width}x${height}) failed: ${String(e).split('\n')[0]}`);
      await browser.close().catch(() => {});
    }
  }
  return null;
}

const waitFrames = async (page, n) => {
  const start = await page.evaluate(() => window.__frames ?? 0);
  await page.waitForFunction((target) => (window.__frames ?? 0) >= target, start + n, { timeout: 60000 });
};

async function stats(page, png) {
  return page.evaluate(async (b64) => {
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = `data:image/png;base64,${b64}`;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    const n = width * height;
    const luma = new Float32Array(n);
    const topRows = Math.floor(height * 0.3);
    let sum = 0;
    let topSum = 0;
    let dark = 0;
    let midSum = 0;
    let midCnt = 0;
    let fgSum = 0;
    let fgCnt = 0;
    for (let y = 0; y < height; y++) {
      const ny = y / height;
      for (let x = 0; x < width; x++) {
        const nx = x / width;
        const i = (y * width + x) * 4;
        const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        luma[y * width + x] = l;
        sum += l;
        if (y < topRows) topSum += l;
        if (l < 10) dark++;
        if (ny >= 0.28 && ny < 0.68 && nx >= 0.15 && nx <= 0.85) {
          midSum += l;
          midCnt++;
        }
        if (ny >= 0.76) {
          fgSum += l;
          fgCnt++;
        }
      }
    }
    luma.sort();
    const midLuma = midSum / Math.max(1, midCnt);
    const fgLuma = fgSum / Math.max(1, fgCnt);
    const fgDropPct = ((midLuma - fgLuma) / Math.max(1e-3, midLuma)) * 100;
    return {
      mean: sum / n,
      top30: topSum / (topRows * width),
      darkFrac: dark / n,
      p95: luma[Math.floor(0.95 * (n - 1))],
      midLuma,
      fgLuma,
      fgDropPct,
    };
  }, png.toString('base64'));
}

function report(label, s, gate = true) {
  const checks = [
    ['mean', s.mean, `${THRESH.meanMin}..${THRESH.meanMax}`, s.mean >= THRESH.meanMin && s.mean <= THRESH.meanMax],
    ['top30', s.top30, 'info', true],
    ['p95', s.p95, `>= ${THRESH.p95}`, s.p95 >= THRESH.p95],
    [
      'darkFrac',
      s.darkFrac,
      `${THRESH.darkFracMin}..${THRESH.darkFracMax}`,
      s.darkFrac >= THRESH.darkFracMin && s.darkFrac <= THRESH.darkFracMax,
    ],
  ];
  let ok = true;
  console.log(`── ${label}`);
  for (const [name, v, range, pass] of checks) {
    if (gate) {
      ok &&= pass;
      console.log(`${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(8)} ${v.toFixed(2).padStart(7)}  ${range}`);
    } else {
      console.log(`info  ${name.padEnd(8)} ${v.toFixed(2).padStart(7)}`);
    }
  }
  return ok;
}

let ok = true;
const errors = [];

async function runViewport(w, h, gate, shotBase, checkRef1 = false) {
  const s = await openReady(w, h, errors);
  if (!s) {
    console.error(`FAIL — ${w}x${h} page never fired ocean-star:ready`);
    return false;
  }
  const { browser, page, readyMs } = s;
  let viewOk = true;
  try {
    await waitFrames(page, 2);

    const { firstSnap, runtime, loadingVisible } = await page.evaluate(() => ({
      firstSnap: window.__osReadyFirstSnap,
      runtime: window.__seer.oceanStar.verifyRuntime(),
      loadingVisible: getComputedStyle(document.getElementById('osLoadingScreen')).display !== 'none',
    }));

    // §0 strict first-frame invariants
    if (firstSnap) {
      if (firstSnap.heroSource !== 'express') {
        console.log(`FAIL  first-frame heroSource expected 'express', got '${firstSnap.heroSource}'`);
        viewOk = false;
      }
      if (firstSnap.assets?.loaded !== 20 || firstSnap.assets?.failed !== 0) {
        console.log(`FAIL  first-frame GLBs ${firstSnap.assets?.loaded}/${firstSnap.assets?.expected}`);
        viewOk = false;
      }
      if (firstSnap.hasPrimitiveRobotNodes) {
        console.log('FAIL  primitive robot nodes detected on first frame');
        viewOk = false;
      }
      if (firstSnap.loadingVisible) {
        console.log('FAIL  loading screen still visible on ready event');
        viewOk = false;
      }
    }

    if (runtime.heroSource !== 'express' || runtime.hasPrimitiveRobotNodes || loadingVisible) {
      console.log(`FAIL  §0 runtime invariant violation (hero=${runtime.heroSource}, prim=${runtime.hasPrimitiveRobotNodes}, loading=${loadingVisible})`);
      viewOk = false;
    }
    if (runtime.assets.loaded !== 20 || runtime.assets.failed !== 0) {
      console.log(`FAIL  GLBs loaded=${runtime.assets.loaded}/${runtime.assets.expected} failed=${runtime.assets.failed}`);
      viewOk = false;
    }
    if (
      !runtime.shadows.shadowMapEnabled ||
      runtime.shadows.contactShadowCount < 140 ||
      (runtime.shadows.linearContactCount ?? 0) < 10 ||
      !runtime.shadows.heroContactShadow
    ) {
      console.log(`FAIL  shadows/AO missing: ${JSON.stringify(runtime.shadows)}`);
      viewOk = false;
    }
    if (
      !runtime.groundCaustics.enabled ||
      !runtime.groundCaustics.hasCausticMap ||
      !runtime.groundCaustics.depthModulated ||
      runtime.groundCaustics.strength <= 0
    ) {
      console.log(`FAIL  ground caustics missing: ${JSON.stringify(runtime.groundCaustics)}`);
      viewOk = false;
    }
    if (runtime.renderInfo && (runtime.renderInfo.calls > 400 || runtime.renderInfo.triangles > 1500000)) {
      console.log(`FAIL  render budget exceeded: calls=${runtime.renderInfo.calls}, tris=${runtime.renderInfo.triangles}`);
      viewOk = false;
    }
    if (!runtime.terrain?.cc0TexturesLoaded || runtime.terrain.layers < 3 || runtime.terrain.maxWalkableSlopeDeg > 50) {
      console.log(`FAIL  heightfield terrain invariant failed: ${JSON.stringify(runtime.terrain)}`);
      viewOk = false;
    }
    if (!runtime.density || runtime.density.visibleInRef1 < 150 || !runtime.density.cc0ShellLoaded) {
      console.log(`FAIL  element density invariant failed: ${JSON.stringify(runtime.density)}`);
      viewOk = false;
    }
    if (
      !runtime.underwater?.hasWaterSurfaceDome ||
      runtime.underwater?.hasSkyDome ||
      !runtime.underwater?.waterPhysics?.snellWindow ||
      !runtime.underwater?.waterPhysics?.multiFreqRipples ||
      !runtime.underwater?.waterPhysics?.depthModulatedCaustics ||
      !runtime.underwater?.heightFog?.enabled ||
      (runtime.underwater?.distantLayers ?? 0) < 4 ||
      !runtime.underwater?.hasAbyssalBasin ||
      !runtime.heroAnimation?.articulatedShader ||
      runtime.underwater.godRayCount < 4 ||
      runtime.underwater.bubbleCount < 20 ||
      runtime.underwater.fishCount < 8 ||
      runtime.underwater.moteCount < 60
    ) {
      console.log(`FAIL  §7 underwater seabed invariant missing: ${JSON.stringify(runtime.underwater)}`);
      viewOk = false;
    }

    const png = await page.screenshot({ timeout: 120000 });
    writeFileSync(path.join(E2E_SHOTS, `${shotBase}.png`), png);
    writeFileSync(path.join(DOC_SHOTS, `${shotBase}.png`), png);

    const st = await stats(page, png);
    const lumaPass = report(`ocean-star ${w}x${h}${gate ? '' : ' (info)'}`, st, gate);
    if (gate && !lumaPass) viewOk = false;
    console.log(
      `info  ready=${readyMs}ms  hero=${runtime.heroSource}  glbs=${runtime.assets.loaded}/${runtime.assets.expected}  density=${runtime.density?.visibleInRef1 ?? '?'}/${runtime.density?.totalPlacements ?? '?'}  slope=${runtime.terrain?.maxWalkableSlopeDeg ?? '?'}°  fov=${runtime.camera?.fov ?? '?'}°  heroH=${((runtime.camera?.heroScreenHeightFraction ?? 0) * 100).toFixed(1)}%  calls=${runtime.renderInfo?.calls ?? '?'}  tris=${runtime.renderInfo?.triangles ?? '?'}  ao=${runtime.shadows.contactShadowCount}`,
    );

    if (checkRef1) {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.evaluate(() => {
        window.__seer.oceanStar.applyPreset('ref4-hero');
        document.getElementById('ocean-star-hud').style.display = 'none';
      });
      await waitFrames(page, 2);
      const heroPng = await page.screenshot({ timeout: 120000 });
      writeFileSync(path.join(DOC_SHOTS, 'ocean-star-hero-1280x720.png'), heroPng);
      const heroSt = await stats(page, heroPng);
      const heroDarkPass = heroSt.darkFrac >= THRESH.darkFracMin && heroSt.darkFrac <= THRESH.darkFracMax;
      const heroFgPass = heroSt.fgDropPct >= THRESH.fgDropMinPct;
      const heroMeanPass = heroSt.mean >= THRESH.meanMin && heroSt.mean <= THRESH.meanMax;
      console.log('── A38 ② value hierarchy gate (1280x720)');
      console.log(`${heroMeanPass ? 'PASS' : 'FAIL'}  meanLuma ${heroSt.mean.toFixed(2).padStart(7)}  ${THRESH.meanMin}..${THRESH.meanMax}`);
      console.log(`${heroDarkPass ? 'PASS' : 'FAIL'}  darkFrac ${heroSt.darkFrac.toFixed(4).padStart(7)}  ${THRESH.darkFracMin}..${THRESH.darkFracMax}`);
      console.log(
        `${heroFgPass ? 'PASS' : 'FAIL'}  fg<mid   ${heroSt.fgDropPct.toFixed(2).padStart(6)}%  >= ${THRESH.fgDropMinPct}% (fg=${heroSt.fgLuma.toFixed(1)}, mid=${heroSt.midLuma.toFixed(1)})`,
      );
      if (!heroMeanPass || !heroDarkPass || !heroFgPass) {
        viewOk = false;
      }
      const cmp = await compareWithRef1(page, heroPng, { makeSideBySide: false });
      console.log('── REF5/REF6 underwater colorimetric gate (1280x720)');
      console.log(
        `${cmp.satPass ? 'PASS' : 'FAIL'}  medSat   ${cmp.shotMedianSat.toFixed(3)} / ref6 ${cmp.refMedianSat.toFixed(3)} (ratio ${cmp.satRatio.toFixed(3)} <= 1.250)`,
      );
      for (const [id, d] of Object.entries(cmp.regions)) {
        console.log(
          `${d.pass ? 'PASS' : 'FAIL'}  hue:${id.padEnd(15)} ${String(d.shotHue).padStart(5)}° vs ${String(d.refHue).padStart(5)}° (Δ ${String(d.hueDeltaDeg).padStart(4)}° <= 25°)`,
        );
      }
      if (!cmp.satPass || !cmp.huePass) {
        viewOk = false;
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return viewOk;
}

const VIEWS = process.env.SEER_FAST
  ? [[844, 390, true, 'ocean-star-landscape-844x390', true]]
  : [
      [844, 390, true, 'ocean-star-landscape-844x390', true],
      [390, 844, false, 'ocean-star-portrait-390x844', false],
    ];

for (const [w, h, gate, shotBase, checkRef1] of VIEWS) {
  let viewOk = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      viewOk = await runViewport(w, h, gate, shotBase, checkRef1);
      break;
    } catch (e) {
      console.log(`viewport ${w}x${h} attempt ${attempt}/2 crashed: ${String(e).split('\n')[0]}`);
    }
  }
  if (!viewOk) ok = false;
}

if (errors.length) {
  ok = false;
  console.log(`FAIL  js errors:\n${errors.join('\n')}`);
}
console.log(`shots: docs/reference/oceanstar/shots/ocean-star-{hero-1280x720,landscape-844x390,portrait-390x844}.png`);
console.log(ok ? 'LOOK OK' : 'LOOK FAILED');
cleanup();
process.exit(ok ? 0 : 1);
