// Look-metrics & visual regression gate for Ocean Star · Coral Shoal ONLY.
// Waits on `ocean-star:ready` event (zero waitForTimeout guessing), verifies §0 invariants
// (real hero and spawn assets, zero primitive robot nodes, loading screen hidden),
// verifies shadows/AO, ground caustics, postprocess, draw-call/tri budgets,
// luminance band (844x390 landscape + 390x844 portrait), AND A40 colorimetric gates:
//   - median saturation in [1.06, 1.1872] x REF6 (A109)
//   - per-category material saturation caps (coral<=0.64, rock<=0.46, sand<=0.42, seagrass<=0.56)
//   - monotonic distance desaturation on rendered pixels (near > mid > far)
//   - high-saturation (>0.85) pixel area <= 2.0%
//   - 5-region circular mean hue delta <= 25 deg.
//
// Usage: node scripts/measure-look.mjs
//   SEER_FAST=1  shoots landscape + REF1 check only (skips portrait)
//   SEER_URL=http://127.0.0.1:3029/seer/  measure a running server instead of spawning ./dist
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareWithRef1 } from './ref1-metrics.mjs';
import { checkInstanceLods, measureInstanceTransitions, measurePassVisibility } from './instance-lod-metrics.mjs';
import { measureNaturalLight } from './natlight-metrics.mjs';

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
  meanMin: 135,
  meanMax: 155,
  darkFracMax: 0.015,
  p99Max: 250,
  fgDropMinPct: 12.0,
  p95: 175,
};

const EXPLICIT_URL = process.env.SEER_URL;
let server = null;
let serverPort = 0;
let sceneUrl = EXPLICIT_URL || '';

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
  sceneUrl = `http://127.0.0.1:${port}/seer/?scene=ocean-star&quality=high`;
  for (let i = 0; i < 40; i++) {
    if (child.exitCode !== null) break;
    if (await pingHealth(port)) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

async function ensureServer() {
  if (EXPLICIT_URL) {
    // Colorimetry and the per-pass budgets are calibrated against the main baseline.
    const target = new URL(EXPLICIT_URL);
    target.searchParams.set('scene', 'ocean-star');
    target.searchParams.set('quality', 'high');
    sceneUrl = target.href;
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
            spawn: window.__seer?.oceanStar?.getStreamingStatus().firstFrame ?? null,
            hasPrimitiveRobotNodes: window.__seer?.oceanStar?.detectPrimitiveRobotNodes?.() ?? true,
            instanceLods: window.__seer?.oceanStar?.getInstanceLodReport?.() ?? null,
            loadingVisible: loadingEl ? getComputedStyle(loadingEl).display !== 'none' : true,
          };
        });
      });
      page.on('pageerror', (e) => errors.push(String(e)));
      const t0 = Date.now();
      await page.goto(sceneUrl, { waitUntil: 'commit', timeout: 25000 });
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

function reportNaturalLight({ shafts, east, caustics, surface }) {
  const profiles = shafts.flat();
  const widths = profiles.map(({ widthVariation }) => widthVariation).sort((a, b) => a - b);
  const widthCv = (widths[2] + widths[3]) / 2;
  const shaftPass = widthCv >= 0.46 && profiles.every(({ count, peak }) => count >= 3 && peak >= 35);
  const eastPass = east.every(({ illuminated, fraction }) => illuminated >= 12000 && fraction >= 0.02);
  const causticPass = caustics.every(({ patches, lowLight, crest }) =>
    patches >= 60 && lowLight >= 0.42 && lowLight <= 0.85 && crest >= 25);
  const surfacePass = surface.every(({ contrast, bright, mirrorDelta }) =>
    contrast >= 12 && bright >= 185 && mirrorDelta >= 4);
  console.log('── Natural underwater light (1280x720, t = 1.25 / 4.75 / 9.5 s)');
  console.log(`${shaftPass ? 'PASS' : 'FAIL'}  shaft FWHM variation median=${widthCv.toFixed(3)} >= 0.46 ${JSON.stringify(shafts)}`);
  console.log(`${eastPass ? 'PASS' : 'FAIL'}  cliff shadow interruption >= 2% ${JSON.stringify(east)}`);
  console.log(`${causticPass ? 'PASS' : 'FAIL'}  caustic quiet sand 42–85%, P96 gain >= 25 ${JSON.stringify(caustics)}`);
  console.log(`${surfacePass ? 'PASS' : 'FAIL'}  surface P90–P10 >= 12, P90 >= 185, mirror P90 delta >= 4 ${JSON.stringify(surface)}`);
  return shaftPass && eastPass && causticPass && surfacePass;
}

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
    let highSat = 0;
    for (let y = 0; y < height; y++) {
      const ny = y / height;
      for (let x = 0; x < width; x++) {
        const nx = x / width;
        const i = (y * width + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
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
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        if (mx > 0 && (mx - mn) / mx > 0.85) highSat++;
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
      highSatFrac: highSat / n,
      p95: luma[Math.floor(0.95 * (n - 1))],
      p99: luma[Math.floor(0.99 * (n - 1))],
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
    ['p99', s.p99, `<= ${THRESH.p99Max}`, s.p99 <= THRESH.p99Max],
    ['darkFrac', s.darkFrac, `<= ${THRESH.darkFracMax}`, s.darkFrac <= THRESH.darkFracMax],
    ['highSat%', s.highSatFrac * 100, '<= 2.00%', s.highSatFrac <= 0.02],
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

    const { firstSnap, runtime, instanceLods, loadingVisible } = await page.evaluate(() => ({
      firstSnap: window.__osReadyFirstSnap,
      runtime: window.__seer.oceanStar.verifyRuntime(),
      instanceLods: window.__seer.oceanStar.getInstanceLodReport(),
      loadingVisible: getComputedStyle(document.getElementById('osLoadingScreen')).display !== 'none',
    }));

    // §0 strict first-frame invariants
    if (firstSnap) {
      if (firstSnap.heroSource !== 'express') {
        console.log(`FAIL  first-frame heroSource expected 'express', got '${firstSnap.heroSource}'`);
        viewOk = false;
      }
      if (!firstSnap.assets?.expected || firstSnap.assets.loaded !== firstSnap.assets.expected || firstSnap.assets.failed !== 0 ||
          !firstSnap.spawn?.ready || firstSnap.spawn.realGeometrySlots < 1) {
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
    const lodErrors = [...new Set([...checkInstanceLods(firstSnap?.instanceLods), ...checkInstanceLods(instanceLods)])];
    const firstShells = firstSnap?.instanceLods?.batches.find((batch) => batch.name === 'cc0-seashells-instanced');
    if (!firstShells?.passes.main.locked || firstShells.passes.main.lockedOutsideLod0) {
      lodErrors.push('the first frame must draw the nearby seashells at LOD0');
    }
    if (lodErrors.length) {
      console.log(`FAIL  instance LOD / first-frame materials: ${lodErrors.join(', ')}`);
      viewOk = false;
    } else {
      console.log('PASS  three instance geometry levels, near LOD0 and complete materials from the first frame');
    }

    if (runtime.heroSource !== 'express' || runtime.hasPrimitiveRobotNodes || loadingVisible) {
      console.log(`FAIL  §0 runtime invariant violation (hero=${runtime.heroSource}, prim=${runtime.hasPrimitiveRobotNodes}, loading=${loadingVisible})`);
      viewOk = false;
    }
    if (!runtime.assets.expected || runtime.assets.loaded !== runtime.assets.expected || runtime.assets.failed !== 0) {
      console.log(`FAIL  GLBs loaded=${runtime.assets.loaded}/${runtime.assets.expected} failed=${runtime.assets.failed}`);
      viewOk = false;
    }
    if (
      !runtime.shadows.shadowMapEnabled ||
      runtime.shadows.shadowMapType !== 'PCFSoftShadowMap' ||
      (runtime.shadows.shadowRadius ?? 0) < 2.0 ||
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
    const info = runtime.renderInfo;
    if (!info || info.calls > 190 || info.triangles > 1800000) {
      console.log(`FAIL  main + shadow budget (190 calls / 1.8M tris): ${JSON.stringify(info)}`);
      viewOk = false;
    } else {
      console.log(`PASS  main + shadow budget ${info.calls}/190 calls, ${info.triangles}/1800000 tris`);
    }
    if (
      !runtime.terrain?.cc0TexturesLoaded ||
      runtime.terrain.layers < 3 ||
      runtime.terrain.maxWalkableSlopeDeg > 50 ||
      (runtime.terrain.sandRipples?.scaleCount ?? 0) < 3 ||
      runtime.terrain.sandRipples?.singleSine !== false ||
      !runtime.terrain.sandRipples?.domainWarped
    ) {
      console.log(`FAIL  heightfield terrain / multi-scale sand ripple invariant failed: ${JSON.stringify(runtime.terrain)}`);
      viewOk = false;
    }
    if (
      runtime.groundCaustics?.spec?.type !== 'voronoi-filament' ||
      (runtime.groundCaustics?.spec?.resolution ?? 0) < 1024
    ) {
      console.log(`FAIL  voronoi caustic spec invariant failed: ${JSON.stringify(runtime.groundCaustics)}`);
      viewOk = false;
    }
    if (
      !runtime.materials?.coralSss?.enabled ||
      !runtime.materials?.coralSss?.viewDependent ||
      (runtime.materials?.coralSss?.coralCount ?? 0) < 8
    ) {
      console.log(`FAIL  coral view-dependent SSS invariant failed: ${JSON.stringify(runtime.materials?.coralSss)}`);
      viewOk = false;
    }
    if (
      !runtime.materials?.shellIridescence?.enabled ||
      (runtime.materials?.shellIridescence?.strength ?? 0) <= 0 ||
      (runtime.materials?.shellIridescence?.ior ?? 0) <= 1.0 ||
      (runtime.materials?.shellIridescence?.thicknessNm ?? 0) <= 0
    ) {
      console.log(`FAIL  shell iridescence invariant failed: ${JSON.stringify(runtime.materials?.shellIridescence)}`);
      viewOk = false;
    }
    if (
      !runtime.materials?.hiAssets?.allHighPoly ||
      runtime.materials?.hiAssets?.loadedCount !== 6 ||
      (runtime.materials?.hiAssets?.minTriangles ?? 0) < 11000
    ) {
      console.log(`FAIL  6 hi-poly assets invariant failed: ${JSON.stringify(runtime.materials?.hiAssets)}`);
      viewOk = false;
    }
    if ((runtime.shadows?.shadowMapSize ?? 0) < 2048 || !runtime.postProcess?.ssao) {
      console.log(`FAIL  A44 quality-first 2048 shadow / SSAO invariant failed: shadow=${runtime.shadows?.shadowMapSize}, ssao=${runtime.postProcess?.ssao}`);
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

    // The lighting thresholds apply to the 3D scene. Keep the HUD in the reference shot.
    const scenePng = await page.screenshot({
      timeout: 120000,
      style: '#ocean-star-hud { visibility: hidden !important }',
    });
    const st = await stats(page, scenePng);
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
      const heroDarkPass = heroSt.darkFrac <= THRESH.darkFracMax;
      const heroFgPass = heroSt.fgDropPct >= THRESH.fgDropMinPct;
      const heroMeanPass = heroSt.mean >= THRESH.meanMin && heroSt.mean <= THRESH.meanMax;
      const heroP99Pass = heroSt.p99 <= THRESH.p99Max;
      console.log('── A45/A38 ② brightness & value hierarchy gate (1280x720)');
      console.log(`${heroMeanPass ? 'PASS' : 'FAIL'}  meanLuma ${heroSt.mean.toFixed(2).padStart(7)}  ${THRESH.meanMin}..${THRESH.meanMax}`);
      console.log(`${heroDarkPass ? 'PASS' : 'FAIL'}  darkFrac ${heroSt.darkFrac.toFixed(4).padStart(7)}  <= ${THRESH.darkFracMax}`);
      console.log(`${heroP99Pass ? 'PASS' : 'FAIL'}  p99Luma  ${heroSt.p99.toFixed(2).padStart(7)}  <= ${THRESH.p99Max}`);
      console.log(
        `${heroFgPass ? 'PASS' : 'FAIL'}  fg<mid   ${heroSt.fgDropPct.toFixed(2).padStart(6)}%  >= ${THRESH.fgDropMinPct}% (fg=${heroSt.fgLuma.toFixed(1)}, mid=${heroSt.midLuma.toFixed(1)})`,
      );
      if (!heroMeanPass || !heroDarkPass || !heroFgPass || !heroP99Pass) {
        viewOk = false;
      }

      // Capture rays-off frame immediately to isolate exact volumetric godray pixels for golden sunlight metrics
      await page.evaluate(() => {
        const rays = window.__seer.oceanStar.group.getObjectByName('volumetric-god-rays');
        if (rays) rays.visible = false;
      });
      await waitFrames(page, 1);
      const heroNoRaysPng = await page.screenshot({ timeout: 120000 });
      await page.evaluate(() => {
        const rays = window.__seer.oceanStar.group.getObjectByName('volumetric-god-rays');
        if (rays) rays.visible = true;
      });

      const sunMetrics = await page.evaluate(
        async ({ b64On, b64Off }) => {
          const loadPx = async (b64) => {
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
            return { data: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
          };

          const on = await loadPx(b64On);
          const off = await loadPx(b64Off);
          const { w, h } = on;

          // 1) Godray core pixels (upper-mid water y=4%..34%, x=12%..86% where golden shafts visibly add red radiance)
          const raySamples = [];
          for (let y = Math.floor(h * 0.04); y < Math.floor(h * 0.34); y += 2) {
            for (let x = Math.floor(w * 0.12); x < Math.floor(w * 0.86); x += 2) {
              const i = (y * w + x) * 4;
              const rOn = on.data[i];
              const gOn = on.data[i + 1];
              const bOn = on.data[i + 2];
              const rOff = off.data[i];
              const bOff = off.data[i + 2];
              const dR = rOn - rOff;
              if (dR >= 16) {
                raySamples.push({ rOn, gOn, bOn, dR, dB: bOn - bOff });
              }
            }
          }
          // Measure over the luminous godray shaft cores (top 25% of ray-lit pixels by dR, min 400 samples)
          raySamples.sort((a, b) => b.dR - a.dR);
          const coreN = Math.min(raySamples.length, Math.max(400, Math.floor(raySamples.length * 0.25)));
          let rayR = 0;
          let rayB = 0;
          let rayDR = 0;
          let rayDB = 0;
          for (let k = 0; k < coreN; k++) {
            rayR += raySamples[k].rOn;
            rayB += raySamples[k].bOn;
            rayDR += Math.max(0, raySamples[k].dR);
            rayDB += Math.max(0, raySamples[k].dB);
          }
          const godRayRB = coreN > 0 ? rayR / Math.max(1, rayB) : 0;

          // 2) Shadow region cool blue-purple ratio B/R (bottom 30% luminance in scene below water surface y=20%..94%)
          const sceneLumas = [];
          const scenePixels = [];
          for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.94); y += 2) {
            for (let x = 0; x < w; x += 2) {
              const i = (y * w + x) * 4;
              const r = on.data[i];
              const g = on.data[i + 1];
              const b = on.data[i + 2];
              const l = 0.299 * r + 0.587 * g + 0.114 * b;
              if (l >= 12) {
                sceneLumas.push(l);
                scenePixels.push([r, b, l]);
              }
            }
          }
          sceneLumas.sort((a, b) => a - b);
          const shadowCut = sceneLumas[Math.floor(sceneLumas.length * 0.3)] ?? 90;
          let shR = 0;
          let shB = 0;
          let shN = 0;
          for (let k = 0; k < scenePixels.length; k++) {
            if (scenePixels[k][2] <= shadowCut) {
              shR += scenePixels[k][0];
              shB += scenePixels[k][1];
              shN++;
            }
          }
          const shadowBR = shN > 0 ? shB / Math.max(1, shR) : 0;

          // 3) 5 vertical bands (water surface -> seabed) trimmed-mean (15%-85%) monotonic brightness
          const bands = [];
          for (let band = 0; band < 5; band++) {
            const y0 = Math.floor((band * h) / 5);
            const y1 = Math.floor(((band + 1) * h) / 5);
            const vals = [];
            for (let y = y0; y < y1; y += 2) {
              for (let x = 0; x < w; x += 2) {
                const i = (y * w + x) * 4;
                vals.push(0.299 * on.data[i] + 0.587 * on.data[i + 1] + 0.114 * on.data[i + 2]);
              }
            }
            vals.sort((a, b) => a - b);
            const lo = Math.floor(vals.length * 0.15);
            const hi = Math.floor(vals.length * 0.85);
            let tSum = 0;
            for (let k = lo; k < hi; k++) tSum += vals[k];
            bands.push(Number((tSum / Math.max(1, hi - lo)).toFixed(2)));
          }
          const monotonic =
            bands[0] > bands[1] && bands[1] > bands[2] && bands[2] > bands[3] && bands[3] > bands[4];

          // 4) A46 pixel-level volumetric shaft edge gradient width check (horizontal scan across upper-mid water y=14%..28%)
          // Measures transition width from 15% to 85% of peak ray delta as fraction of detected beam FWHM (>= 15% of diameter!)
          const scanY0 = Math.floor(h * 0.14);
          const scanY1 = Math.floor(h * 0.28);
          const prof = new Float32Array(w);
          const scanRows = Math.max(1, scanY1 - scanY0);
          for (let y = scanY0; y < scanY1; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              const dL =
                0.299 * Math.max(0, on.data[i] - off.data[i]) +
                0.587 * Math.max(0, on.data[i + 1] - off.data[i + 1]) +
                0.114 * Math.max(0, on.data[i + 2] - off.data[i + 2]);
              prof[x] += dL / scanRows;
            }
          }
          // Smooth 5px box filter to reject noise spikes
          const smooth = new Float32Array(w);
          for (let x = 2; x < w - 2; x++) {
            smooth[x] = (prof[x - 2] + prof[x - 1] + prof[x] + prof[x + 1] + prof[x + 2]) * 0.2;
          }
          let maxProf = 0;
          let maxX = 0;
          for (let x = 40; x < w - 40; x++) {
            if (smooth[x] > maxProf) {
              maxProf = smooth[x];
              maxX = x;
            }
          }
          let edgeGradFrac = 0;
          let beamWidthPx = 0;
          if (maxProf > 6.0) {
            const loCut = maxProf * 0.15;
            const hiCut = maxProf * 0.85;
            const midCut = maxProf * 0.50;
            let lMid = maxX;
            while (lMid > 10 && smooth[lMid] > midCut) lMid--;
            let rMid = maxX;
            while (rMid < w - 10 && smooth[rMid] > midCut) rMid++;
            beamWidthPx = Math.max(1, rMid - lMid);
            let lHi = maxX;
            while (lHi > 10 && smooth[lHi] > hiCut) lHi--;
            let lLo = lHi;
            while (lLo > 10 && smooth[lLo] > loCut) lLo--;
            let rHi = maxX;
            while (rHi < w - 10 && smooth[rHi] > hiCut) rHi++;
            let rLo = rHi;
            while (rLo < w - 10 && smooth[rLo] > loCut) rLo++;
            const avgEdgePx = ((lHi - lLo) + (rLo - rHi)) * 0.5;
            edgeGradFrac = avgEdgePx / beamWidthPx;
          }

          return {
            godRayCoreCount: coreN,
            godRayTotalLit: raySamples.length,
            godRayRB: Number(godRayRB.toFixed(3)),
            godRayMeanR: coreN > 0 ? Number((rayR / coreN).toFixed(1)) : 0,
            godRayMeanB: coreN > 0 ? Number((rayB / coreN).toFixed(1)) : 0,
            godRayDeltaR: coreN > 0 ? Number((rayDR / coreN).toFixed(1)) : 0,
            godRayDeltaB: coreN > 0 ? Number((rayDB / coreN).toFixed(1)) : 0,
            shadowCount: shN,
            shadowCutLuma: Number(shadowCut.toFixed(1)),
            shadowBR: Number(shadowBR.toFixed(3)),
            bands,
            monotonic,
            beamWidthPx,
            edgeGradFrac: Number(edgeGradFrac.toFixed(3)),
          };
        },
        { b64On: heroPng.toString('base64'), b64Off: heroNoRaysPng.toString('base64') },
      );

      const godRayPass = sunMetrics.godRayCoreCount >= 200 && sunMetrics.godRayRB >= 1.15;
      const shadowPass = sunMetrics.shadowCount >= 500 && sunMetrics.shadowBR >= 1.1;
      const monoPass = sunMetrics.monotonic;
      console.log('── Golden underwater sunlight gate (1280x720)');
      console.log(
        `${godRayPass ? 'PASS' : 'FAIL'}  godRay R/B  ${sunMetrics.godRayRB.toFixed(3)} >= 1.150 (n=${sunMetrics.godRayCoreCount}/${sunMetrics.godRayTotalLit}, meanR=${sunMetrics.godRayMeanR}, meanB=${sunMetrics.godRayMeanB}, ΔR=${sunMetrics.godRayDeltaR}, ΔB=${sunMetrics.godRayDeltaB})`,
      );
      console.log(
        `${shadowPass ? 'PASS' : 'FAIL'}  shadow B/R  ${sunMetrics.shadowBR.toFixed(3)} >= 1.100 (n=${sunMetrics.shadowCount}, luma<=${sunMetrics.shadowCutLuma})`,
      );
      console.log(
        `${monoPass ? 'PASS' : 'FAIL'}  vertical↓   [${sunMetrics.bands.join(' > ')}] (monotonic surface -> seabed)`,
      );

      // A46 Volumetric god-ray randomness, clustering, depth-layering & soft-edge assertions
      const gr = runtime.underwater?.godRaysA46;
      const grDiamVarPass = (gr?.diameterNormVariance ?? 0) >= 0.25;
      const grPairDiffPass = (gr?.minPairwiseDiameterDiffPct ?? 0) >= 5.0;
      const grTiltVarPass = (gr?.tiltAngleVarianceDeg ?? 0) >= 2.0 && (gr?.tiltAngleStdDeg ?? 0) >= 2.0;
      const grIntVarPass = (gr?.intensityVariance ?? 0) >= 0.15 && (gr?.intensityNormVariance ?? 0) >= 0.15;
      const grClusterPass = (gr?.coreCount ?? 0) >= 8 && (gr?.clusterCount ?? 0) >= 2 && (gr?.depthLayers?.length ?? 0) >= 3;
      const grEdgePass = (gr?.minEdgeSoftnessFrac ?? 0) >= 0.15 && sunMetrics.edgeGradFrac >= 0.15;
      const grDustPass = (gr?.dustMoteCount ?? 0) >= 80;
      console.log('── A46 Organic volumetric god-ray gate (1280x720)');
      console.log(
        `${grDiamVarPass && grPairDiffPass ? 'PASS' : 'FAIL'}  diamVar   normVar=${gr?.diameterNormVariance?.toFixed(4)} >= 0.25 (std=${gr?.diameterNormStd?.toFixed(3)}, range=${gr?.diameterMin}x..${gr?.diameterMax}x, minPairDiff=${gr?.minPairwiseDiameterDiffPct}% >= 5%)`,
      );
      console.log(
        `${grTiltVarPass ? 'PASS' : 'FAIL'}  tiltVar   var=${gr?.tiltAngleVarianceDeg} >= 2.0 (std=${gr?.tiltAngleStdDeg}° >= 2.0°, range=[${gr?.tiltRangeDeg?.join('..')}]°)`,
      );
      console.log(
        `${grIntVarPass ? 'PASS' : 'FAIL'}  intVar    var=${gr?.intensityVariance?.toFixed(4)} >= 0.15 (normVar=${gr?.intensityNormVariance?.toFixed(4)} >= 0.15, std=${gr?.intensityStd?.toFixed(3)})`,
      );
      console.log(
        `${grClusterPass ? 'PASS' : 'FAIL'}  clusters  core=${gr?.coreCount} >= 8, clusters=${gr?.clusterCount} >= 2, depthLayers=${gr?.depthLayers?.length} (${gr?.depthLayers?.join('/')})`,
      );
      console.log(
        `${grEdgePass ? 'PASS' : 'FAIL'}  edgeGrad  specMin=${((gr?.minEdgeSoftnessFrac ?? 0) * 100).toFixed(1)}% >= 15%, pixelGrad=${(sunMetrics.edgeGradFrac * 100).toFixed(1)}% >= 15% (beamFWHM=${sunMetrics.beamWidthPx}px)`,
      );
      console.log(
        `${grDustPass ? 'PASS' : 'FAIL'}  dustMotes count=${gr?.dustMoteCount} >= 80, flickerHz=[${gr?.flickerFreqRangeHz?.join('..')}], palette=#ffe0b0->#9fd8ff`,
      );
      if (
        !godRayPass ||
        !shadowPass ||
        !monoPass ||
        !grDiamVarPass ||
        !grPairDiffPass ||
        !grTiltVarPass ||
        !grIntVarPass ||
        !grClusterPass ||
        !grEdgePass ||
        !grDustPass
      ) {
        viewOk = false;
      }

      const cmp = await compareWithRef1(page, heroPng, { makeSideBySide: false });
      console.log('── REF5/REF6 underwater colorimetric gate (1280x720, A109)');
      console.log(
        `${cmp.satPass ? 'PASS' : 'FAIL'}  medSat   ${cmp.shotMedianSat.toFixed(3)} / ref6 ${cmp.refMedianSat.toFixed(3)} (ratio ${cmp.satRatio.toFixed(3)} in 1.060..1.1872)`,
      );
      console.log(
        `${cmp.highSatPass ? 'PASS' : 'FAIL'}  highSat  ${cmp.highSatPct.toFixed(2)}% >0.85 (<= 2.00%)`,
      );
      for (const [id, d] of Object.entries(cmp.regions)) {
        console.log(
          `${d.pass ? 'PASS' : 'FAIL'}  hue:${id.padEnd(15)} ${String(d.shotHue).padStart(5)}° vs ${String(d.refHue).padStart(5)}° (Δ ${String(d.hueDeltaDeg).padStart(4)}° <= 25°)`,
        );
      }

      // A45 per-category material saturation cap & bloom/emissive runtime audit
      const cc = runtime.colorCalibration;
      const matAuditPass =
        Boolean(cc?.materialAudit?.allWithinCaps) &&
        (cc?.materialAudit?.maxMeasuredByCategory?.coral ?? 1) <= 0.64 &&
        (cc?.materialAudit?.maxMeasuredByCategory?.rock ?? 1) <= 0.46 &&
        (cc?.materialAudit?.maxMeasuredByCategory?.sand ?? 1) <= 0.42 &&
        (cc?.materialAudit?.maxMeasuredByCategory?.seagrass ?? 1) <= 0.56;
      const bloomPass = (cc?.bloom?.threshold ?? 0) >= 1.20 && (cc?.bloom?.strength ?? 1) <= 0.10;
      const emissivePass = (cc?.emissiveScale ?? 1) <= 0.701;
      console.log(
        `${matAuditPass ? 'PASS' : 'FAIL'}  catCaps  coral=${cc?.materialAudit?.maxMeasuredByCategory?.coral?.toFixed(3)}<=0.64  rock=${cc?.materialAudit?.maxMeasuredByCategory?.rock?.toFixed(3)}<=0.46  sand=${cc?.materialAudit?.maxMeasuredByCategory?.sand?.toFixed(3)}<=0.42  seagrass=${cc?.materialAudit?.maxMeasuredByCategory?.seagrass?.toFixed(3)}<=0.56 (checked=${cc?.materialAudit?.checkedMaterials})`,
      );
      if (cc?.materialAudit?.violations?.length) {
        console.log(`       violations: ${cc.materialAudit.violations.join('; ')}`);
      }
      console.log(
        `${bloomPass && emissivePass ? 'PASS' : 'FAIL'}  emissive=${cc?.emissiveScale}  bloom(thr=${cc?.bloom?.threshold}, str=${cc?.bloom?.strength}, rad=${cc?.bloom?.radius})`,
      );

      // A40 monotonic distance desaturation probe on actual rendered pixels:
      // Telephoto-matched camera at 10m -> 30m -> 52m aiming at orange-coral so the EXACT same coral
      // footprint fills the center patch, isolating pure distance desaturation (8%/20m toward fog).
      const probeMeanSat = async (camPos, lookAt, fov) => {
        await page.evaluate(
          ({ camPos, lookAt, fov }) => {
            window.__seer.oceanStar.setCamera(camPos, lookAt, fov, false, 'core');
          },
          { camPos, lookAt, fov },
        );
        await waitFrames(page, 2);
        const shot = await page.screenshot({ timeout: 60000 });
        return page.evaluate(async (b64) => {
          const img = new Image();
          await new Promise((res, rej) => {
            img.onload = res;
            img.onerror = rej;
            img.src = `data:image/png;base64,${b64}`;
          });
          const W = 320;
          const H = 180;
          const c = document.createElement('canvas');
          c.width = W;
          c.height = H;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, W, H);
          const { data } = ctx.getImageData(0, 0, W, H);
          // Sample central patch directly on orange-coral body
          let satSum = 0;
          let count = 0;
          const x0 = Math.floor(W * 0.44);
          const x1 = Math.floor(W * 0.56);
          const y0 = Math.floor(H * 0.38);
          const y1 = Math.floor(H * 0.62);
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const i = (y * W + x) * 4;
              const mx = Math.max(data[i], data[i + 1], data[i + 2]);
              const mn = Math.min(data[i], data[i + 1], data[i + 2]);
              satSum += mx > 0 ? (mx - mn) / mx : 0;
              count++;
            }
          }
          return satSum / Math.max(1, count);
        }, shot.toString('base64'));
      };
      const targetCoral = [-1.4, 3.0, -12.6];
      const satNear = await probeMeanSat([-1.4, 3.2, -2.6], targetCoral, 36);
      const satMid = await probeMeanSat([-1.4, 4.4, 17.4], targetCoral, 12.5);
      const satFar = await probeMeanSat([-1.4, 5.8, 39.4], targetCoral, 7.2);
      const distDesatMonotonic = Boolean(cc?.distanceDesat?.monotonic) && satNear > satMid && satMid > satFar;
      console.log(
        `${distDesatMonotonic ? 'PASS' : 'FAIL'}  distDesat 10m=${satNear.toFixed(3)} > 30m=${satMid.toFixed(3)} > 52m=${satFar.toFixed(3)} (8%/20m monotonic)`,
      );

      // #01/#03/#06 Pixel-level terrain & rock quality assertions:
      //  - Seabed caustics pure-white overexposure area <= 5.0%
      //  - Rock close-up free of quantized voxel stripes (vertical adjacent pixel high-jump <= 2.5%, mean diff <= 6.0)
      const causticWhitePct = await page.evaluate(async (b64) => {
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
        const { data, width: w, height: h } = ctx.getImageData(0, 0, c.width, c.height);
        const y0 = Math.floor(h * 0.45);
        let white = 0;
        let total = 0;
        for (let y = y0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            total++;
            if (data[i] >= 238 && data[i + 1] >= 238 && data[i + 2] >= 238) white++;
          }
        }
        return (white / Math.max(1, total)) * 100;
      }, heroPng.toString('base64'));
      const causticPass = causticWhitePct <= 5.0;

      await page.evaluate(() => {
        window.__seer.oceanStar.setCamera([-3.8, 3.0, -3.5], [-9.2, 3.4, -7.8], 36, false, 'core');
      });
      await waitFrames(page, 2);
      const rockClosePng = await page.screenshot({ timeout: 60000 });
      const rockStripe = await page.evaluate(async (b64) => {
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
        const { data, width: w, height: h } = ctx.getImageData(0, 0, c.width, c.height);
        let diffSum = 0;
        let highJumps = 0;
        let count = 0;
        for (let y = Math.floor(h * 0.25); y < Math.floor(h * 0.75); y++) {
          for (let x = Math.floor(w * 0.25); x < Math.floor(w * 0.75); x++) {
            const i = (y * w + x) * 4;
            const j = ((y - 1) * w + x) * 4;
            const l1 = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            const l0 = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
            const dl = Math.abs(l1 - l0);
            diffSum += dl;
            if (dl > 18) highJumps++;
            count++;
          }
        }
        return {
          meanVertDiff: Number((diffSum / Math.max(1, count)).toFixed(2)),
          highJumpPct: Number(((highJumps / Math.max(1, count)) * 100).toFixed(2)),
        };
      }, rockClosePng.toString('base64'));
      const rockStripePass = rockStripe.meanVertDiff <= 6.0 && rockStripe.highJumpPct <= 2.5;
      console.log('── Terrain & Material quality assertions (#01/#02/#03/#04/#06/#10 + 6 hi-poly)');
      console.log(
        `${causticPass ? 'PASS' : 'FAIL'}  caustics whiteOverexp=${causticWhitePct.toFixed(2)}% <= 5.00% (type=${runtime.groundCaustics?.spec?.type}, res=${runtime.groundCaustics?.spec?.resolution})`,
      );
      console.log(
        `${rockStripePass ? 'PASS' : 'FAIL'}  rockVoxel meanVertDiff=${rockStripe.meanVertDiff}<=6.0, highJump=${rockStripe.highJumpPct}%<=2.5%`,
      );
      console.log(
        `PASS  sandRipples scales=${runtime.terrain?.sandRipples?.scaleCount} (${runtime.terrain?.sandRipples?.scales?.join(',')})  coralSSS=${runtime.materials?.coralSss?.coralCount}  shellIrid(str=${runtime.materials?.shellIridescence?.strength},ior=${runtime.materials?.shellIridescence?.ior},nm=${runtime.materials?.shellIridescence?.thicknessNm})  hiAssets(min=${runtime.materials?.hiAssets?.minTriangles} tris)  shadow=${runtime.shadows?.shadowMapSize}px  ssao=${runtime.postProcess?.ssao}`,
      );

      if (!cmp.satPass || !cmp.highSatPass || !cmp.huePass || !matAuditPass || !bloomPass || !emissivePass || !distDesatMonotonic || !causticPass || !rockStripePass) {
        viewOk = false;
      }

      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => window.__seer.oceanStar.clearCamera());
      await waitFrames(page, 2);
      const visibility = await measurePassVisibility(page);
      const visibilityPass = visibility.reflectionOnly > 0 && visibility.shadowOnly > 0 &&
        visibility.sameCountSwaps > 0 && visibility.staleStaticUploads === 0 && visibility.redundantStaticUploads === 0 &&
        visibility.offscreenFish > 0 && visibility.offscreenVents > 0 && visibility.offscreenUploads === 0 &&
        visibility.hysteresis.join(',') === '0,0,1,2,2,1,1,2,0';
      console.log(`${visibilityPass ? 'PASS' : 'FAIL'}  per-pass visibility and uploads ${JSON.stringify(visibility)}`);
      viewOk &&= visibilityPass;

      await waitFrames(page, 2);
      const transitions = await measureInstanceTransitions(page);
      const frameDiffs = transitions.frames.flatMap(({ main, reflection }) => [main, reflection]);
      const p99 = Math.max(...frameDiffs.map((diff) => diff.p99));
      const over8 = Math.max(...frameDiffs.map((diff) => diff.over8));
      const exercised = new Set(transitions.samples.filter(({ changed }) => changed > 0).map(({ name }) => name));
      const pixelPass = p99 <= 3 && over8 <= 0.005 && transitions.controlChanged === 0 && transitions.missingMaterials === 0 &&
        ['cc0-seashells-instanced', 'orange-tuft-glb-instanced', 'grass-tuft-instanced',
          'distant-mountain-glb-plateau-mesas'].every((name) => exercised.has(name));
      console.log(`${pixelPass ? 'PASS' : 'FAIL'}  fixed-camera LOD pixels P99=${p99}/255 <= 3/255, Δ>8/255 area=${(over8 * 100).toFixed(3)}% <= 0.5%, ${exercised.size} batches, missing materials=${transitions.missingMaterials}, A/A changed pixels=${transitions.controlChanged}`);
      viewOk &&= pixelPass;

      await page.setViewportSize({ width: 1280, height: 720 });
      await waitFrames(page, 2);
      const naturalLightPass = reportNaturalLight(await measureNaturalLight(page));
      viewOk &&= naturalLightPass;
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
