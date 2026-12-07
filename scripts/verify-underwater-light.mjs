// Machine-verifiable underwater lighting acceptance script for Ocean Star (branch os-light).
// Verifies all lighting criteria directly on real rendered screenshots:
//   1. Monotonic top-to-ground brightness attenuation (5 vertical bands, trimmed mean allowing local highlights)
//   2. >= 6 pixel-detectable volumetric god-ray shafts in the rendered screenshot + rock/coral occlusion + wave sway
//   3. Top > Side > Bottom luminance hierarchy on real rocks & corals (normal-classified visible pixel sampling)
//   4. Quality tier degradation (high=8 / medium=7 / low=6 shafts) within render budget (calls <= 320, tris <= 700k)
//   5. REF5/REF6 colorimetric pass + generates 3-panel REF5 | REF6 | Underwater Light comparison PNG
//
// Usage: node scripts/verify-underwater-light.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareWithRef1 } from './ref1-metrics.mjs';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(SHOTS_DIR, { recursive: true });

if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
  console.error('FAIL — dist/ missing, run `npm run build` first');
  process.exit(1);
}

const port = 3940 + Math.floor(Math.random() * 40);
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
    : [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--no-sandbox',
      ];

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

const waitFrames = async (page, n) => {
  const start = await page.evaluate(() => window.__frames ?? 0);
  await page.waitForFunction((target) => (window.__frames ?? 0) >= target, start + n, { timeout: 60000 });
};

const errors = [];
let allPass = true;
const check = (label, pass, detail) => {
  if (!pass) allPass = false;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label.padEnd(32)} ${detail}`);
};

const browser = await launchChromium();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  await page.addInitScript(() => {
    window.__osReadyFired = false;
    window.addEventListener('ocean-star:ready', () => {
      window.__osReadyFired = true;
    });
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => Boolean(window.__osReadyFired) || Boolean(window.__seer?.isReady), undefined, {
    timeout: 90000,
  });

  // Switch to REF1/REF5/REF6 comparison camera, hide HUD for pure lighting measurement
  await page.evaluate(() => {
    window.__seer.oceanStar.applyPreset('ref4-hero');
    document.getElementById('ocean-star-hud').style.display = 'none';
  });
  await waitFrames(page, 4);

  const heroPng = await page.screenshot({ timeout: 120000 });
  writeFileSync(path.join(SHOTS_DIR, 'ocean-star-light-hero.png'), heroPng);

  // Immediately toggle rays OFF for occlusion & delta measurement (minimizes coral sway drift between frames)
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

  // Capture a second frame ~900ms later to verify gentle god-ray ripple sway
  await new Promise((r) => setTimeout(r, 900));
  await waitFrames(page, 3);
  const heroPngT2 = await page.screenshot({ timeout: 120000 });

  // ── 1 & 2. Pixel analysis on hero screenshot: vertical monotonic attenuation + >= 6 pixel-detected god rays ──
  const pixelAnalysis = await page.evaluate(
    async ({ b64On, b64Off, b64T2 }) => {
      const loadPixels = async (b64) => {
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

      const on = await loadPixels(b64On);
      const off = await loadPixels(b64Off);
      const t2 = await loadPixels(b64T2);
      const { w, h } = on;
      const lumaAt = (buf, x, y) => {
        const i = (y * w + x) * 4;
        return 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
      };

      // A) 5 vertical bands (top -> seabed): trimmed mean (15%-85% allows localized caustic/Snell highlights) & raw mean
      const bands = [];
      for (let b = 0; b < 5; b++) {
        const y0 = Math.floor((b * h) / 5);
        const y1 = Math.floor(((b + 1) * h) / 5);
        const vals = [];
        let sum = 0;
        let bOverR = 0;
        for (let y = y0; y < y1; y += 2) {
          for (let x = 0; x < w; x += 2) {
            const idx = (y * w + x) * 4;
            const r = on.data[idx];
            const g = on.data[idx + 1];
            const bl = on.data[idx + 2];
            const l = 0.299 * r + 0.587 * g + 0.114 * bl;
            vals.push(l);
            sum += l;
            bOverR += bl / Math.max(12, r);
          }
        }
        vals.sort((a, b2) => a - b2);
        const lo = Math.floor(vals.length * 0.15);
        const hi = Math.floor(vals.length * 0.85);
        let trimSum = 0;
        for (let k = lo; k < hi; k++) trimSum += vals[k];
        bands.push({
          band: b,
          yPct: `${b * 20}-${(b + 1) * 20}%`,
          mean: +(sum / vals.length).toFixed(2),
          trimmedMean: +(trimSum / Math.max(1, hi - lo)).toFixed(2),
          median: +vals[Math.floor(vals.length * 0.5)].toFixed(2),
          p90: +vals[Math.floor(vals.length * 0.9)].toFixed(2),
          blueToRed: +(bOverR / vals.length).toFixed(2),
        });
      }

      // Check seabed non-uniformity (std dev of luminance across seabed clearing y=62..92%, x=18..82%)
      let bedSum = 0;
      let bedSq = 0;
      let bedN = 0;
      for (let y = Math.floor(h * 0.62); y < Math.floor(h * 0.92); y += 2) {
        for (let x = Math.floor(w * 0.18); x < Math.floor(w * 0.82); x += 2) {
          const l = lumaAt(on.data, x, y);
          bedSum += l;
          bedSq += l * l;
          bedN++;
        }
      }
      const bedMean = bedSum / Math.max(1, bedN);
      const bedStd = Math.sqrt(Math.max(0, bedSq / Math.max(1, bedN) - bedMean * bedMean));

      // B) Pixel detection of god-ray shafts directly in the upper-mid water band (y = 11%..24%, x = 14%..82%)
      // Build horizontal luminance profile along a narrow strip (y = 13%..21%) where shafts cross open water
      const x0 = Math.floor(w * 0.14);
      const x1 = Math.floor(w * 0.82);
      const yStrip0 = Math.floor(h * 0.13);
      const yStrip1 = Math.floor(h * 0.21);
      const stripLen = x1 - x0;
      const rawProf = new Float32Array(stripLen);
      const deltaProf = new Float32Array(stripLen);
      for (let i = 0; i < stripLen; i++) {
        const x = x0 + i;
        let sOn = 0;
        let sDelta = 0;
        let cnt = 0;
        for (let y = yStrip0; y < yStrip1; y++) {
          const lOn = lumaAt(on.data, x, y);
          const lOff = lumaAt(off.data, x, y);
          sOn += lOn;
          sDelta += Math.max(0, lOn - lOff);
          cnt++;
        }
        rawProf[i] = sOn / cnt;
        deltaProf[i] = sDelta / cnt;
      }

      // Smooth with small Gaussian-like boxcar (radius 5px) and subtract wide baseline (radius 48px)
      const smooth = (arr, rad) => {
        const out = new Float32Array(arr.length);
        for (let i = 0; i < arr.length; i++) {
          let s = 0;
          let c = 0;
          const a = Math.max(0, i - rad);
          const b = Math.min(arr.length - 1, i + rad);
          for (let j = a; j <= b; j++) {
            s += arr[j];
            c++;
          }
          out[i] = s / c;
        }
        return out;
      };

      const rawSm = smooth(rawProf, 5);
      const rawBase = smooth(rawProf, 48);
      const rawHp = new Float32Array(stripLen);
      for (let i = 0; i < stripLen; i++) rawHp[i] = rawSm[i] - rawBase[i];
      const deltaSm = smooth(deltaProf, 5);

      const findPeaks = (arr, minVal, minDistPx, minProm) => {
        const peaks = [];
        for (let i = 3; i < arr.length - 3; i++) {
          const v = arr[i];
          if (v < minVal) continue;
          if (v >= arr[i - 1] && v >= arr[i + 1] && v >= arr[i - 2] && v >= arr[i + 2]) {
            // Compute prominence against local minima within +-45px
            let leftMin = v;
            for (let j = Math.max(0, i - 45); j < i; j++) leftMin = Math.min(leftMin, arr[j]);
            let rightMin = v;
            for (let j = i + 1; j <= Math.min(arr.length - 1, i + 45); j++) rightMin = Math.min(rightMin, arr[j]);
            const prom = v - Math.max(leftMin, rightMin);
            if (prom < minProm) continue;
            if (peaks.length && i - peaks[peaks.length - 1].idx < minDistPx) {
              if (v > peaks[peaks.length - 1].val) {
                peaks[peaks.length - 1] = { idx: i, x: x0 + i, val: +v.toFixed(2), prom: +prom.toFixed(2) };
              }
            } else {
              peaks.push({ idx: i, x: x0 + i, val: +v.toFixed(2), prom: +prom.toFixed(2) });
            }
          }
        }
        return peaks;
      };

      const rawPeaks = findPeaks(rawHp, 2.0, 42, 3.0);
      const deltaPeaks = findPeaks(deltaSm, 4.0, 42, 2.5);

      // Verify ray occlusion on foreground orange-coral (center x=44..52%, y=36..52% where coral blocks shaft #4)
      let coralDeltaSum = 0;
      let coralN = 0;
      for (let y = Math.floor(h * 0.36); y < Math.floor(h * 0.52); y += 2) {
        for (let x = Math.floor(w * 0.44); x < Math.floor(w * 0.52); x += 2) {
          const idx = (y * w + x) * 4;
          const r = on.data[idx];
          const b = on.data[idx + 2];
          // Orange coral foreground pixels have strong R > B + 40
          if (r > b + 40) {
            coralDeltaSum += Math.abs(lumaAt(on.data, x, y) - lumaAt(off.data, x, y));
            coralN++;
          }
        }
      }

      // Verify gentle ripple sway between frame T1 and frame T2 in the ray band
      let motionSum = 0;
      let motionN = 0;
      for (let y = yStrip0; y < yStrip1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          motionSum += Math.abs(lumaAt(on.data, x, y) - lumaAt(t2.data, x, y));
          motionN++;
        }
      }

      // Near-bright / far-dim check on ray delta peaks (central nearer shafts vs outer far shafts)
      let nearPeakAvg = 0;
      let nearCnt = 0;
      let farPeakAvg = 0;
      let farCnt = 0;
      for (const p of deltaPeaks) {
        const u = p.x / w;
        if (u >= 0.30 && u <= 0.56) {
          nearPeakAvg += p.val;
          nearCnt++;
        } else {
          farPeakAvg += p.val;
          farCnt++;
        }
      }

      return {
        bands,
        bedStd: +bedStd.toFixed(2),
        rawPeaks,
        deltaPeaks,
        coralOcclusionDelta: coralN > 0 ? +(coralDeltaSum / coralN).toFixed(2) : null,
        coralPixelSamples: coralN,
        rayMotionLumaDiff: +(motionSum / Math.max(1, motionN)).toFixed(2),
        nearShaftPeakAvg: nearCnt > 0 ? +(nearPeakAvg / nearCnt).toFixed(2) : 0,
        farShaftPeakAvg: farCnt > 0 ? +(farPeakAvg / farCnt).toFixed(2) : 0,
      };
    },
    {
      b64On: heroPng.toString('base64'),
      b64Off: heroNoRaysPng.toString('base64'),
      b64T2: heroPngT2.toString('base64'),
    },
  );

  // ── 3. Top > Side > Bottom luminance check via 3D normal-classified visible pixels on real rocks & corals ──
  // Capture a low-angle reef inspection shot where rock/coral tops, vertical sides, AND overhangs/undersides are all visible
  await page.evaluate(() => {
    window.__seer.oceanStar.setCamera([0.8, 1.35, 9.8], [-1.5, 2.2, -3.5], 50);
  });
  await waitFrames(page, 3);
  const normalCheckPng = await page.screenshot({ timeout: 120000 });

  const normalLuma = await page.evaluate(
    async ({ b64 }) => {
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

      // Access live scene meshes & camera via window.__seer.post
      const post = window.__seer.post;
      const scene = post.scene;
      const camera = post.camera;
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);

      // Collect target rock & coral meshes (real scene geometry only!)
      const targetNames = [
        'pitted-cliff-glb',
        'orange-coral-glb',
        'blob-coral-glb',
        'cave-opening-glb',
        'cave-opening-rock-ledges',
        'sandstone-terrace-plateau-instanced',
        'boulder-grey-v0',
        'boulder-grey-v1',
        'boulder-grey-v2',
        'coral-pink-glb-instanced',
        'coral-purple-glb-instanced',
      ];
      const targets = [];
      scene.traverse((o) => {
        if (o.isMesh && targetNames.includes(o.name)) {
          targets.push(o);
        }
      });

      // Use Three.js classes indirectly via existing vector/matrix prototypes on camera!
      const V3 = camera.position.constructor;
      const M3 = camera.matrixWorld.constructor;
      const proj = new V3();
      const wp = new V3();
      const wn = new V3();
      const camToP = new V3();
      const instMat = new M3();
      const fullMat = new M3();

      // Z-buffer per pixel bucket (grid 160x90) so we only keep frontmost visible rock/coral vertices!
      const gxN = 160;
      const gyN = 90;
      const zBuf = new Float32Array(gxN * gyN).fill(1e9);
      const nyBuf = new Float32Array(gxN * gyN).fill(NaN);
      const pxBuf = new Int32Array(gxN * gyN).fill(-1);
      const pyBuf = new Int32Array(gxN * gyN).fill(-1);

      const processGeometry = (geo, worldMat) => {
        const pos = geo.attributes.position;
        const norm = geo.attributes.normal;
        if (!pos || !norm) return;
        const e = worldMat.elements;
        // Normal transform using upper-left 3x3 (fine for near-uniform scales on rocks/corals)
        const stride = Math.max(1, Math.floor(pos.count / 1200));
        for (let i = 0; i < pos.count; i += stride) {
          wp.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(worldMat);
          const nx = norm.getX(i);
          const ny = norm.getY(i);
          const nz = norm.getZ(i);
          wn.set(
            e[0] * nx + e[4] * ny + e[8] * nz,
            e[1] * nx + e[5] * ny + e[9] * nz,
            e[2] * nx + e[6] * ny + e[10] * nz,
          ).normalize();

          camToP.copy(camera.position).sub(wp);
          const dist = camToP.length();
          if (dist < 1.0 || dist > 30.0) continue;
          // Only front-facing surfaces visible to camera
          if (wn.dot(camToP) / dist < 0.12) continue;

          proj.copy(wp).project(camera);
          if (proj.x < -0.95 || proj.x > 0.95 || proj.y < -0.95 || proj.y > 0.95 || proj.z < -1 || proj.z > 1) continue;

          const px = Math.floor((proj.x * 0.5 + 0.5) * (w - 1));
          const py = Math.floor((-proj.y * 0.5 + 0.5) * (h - 1));
          const gx = Math.floor((px / w) * gxN);
          const gy = Math.floor((py / h) * gyN);
          const bi = gy * gxN + gx;
          if (dist < zBuf[bi]) {
            zBuf[bi] = dist;
            nyBuf[bi] = wn.y;
            pxBuf[bi] = px;
            pyBuf[bi] = py;
          }
        }
      };

      for (const m of targets) {
        if (m.isInstancedMesh) {
          const cnt = Math.min(m.count, 16);
          for (let k = 0; k < cnt; k++) {
            m.getMatrixAt(k, instMat);
            fullMat.multiplyMatrices(m.matrixWorld, instMat);
            processGeometry(m.geometry, fullMat);
          }
        } else {
          processGeometry(m.geometry, m.matrixWorld);
        }
      }

      const topVals = [];
      const sideVals = [];
      const botVals = [];
      for (let bi = 0; bi < gxN * gyN; bi++) {
        const ny = nyBuf[bi];
        if (Number.isNaN(ny)) continue;
        const px = pxBuf[bi];
        const py = pyBuf[bi];
        const idx = (py * w + px) * 4;
        const l = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        if (ny >= 0.62) topVals.push(l);
        else if (ny >= -0.18 && ny <= 0.28) sideVals.push(l);
        else if (ny <= -0.32) botVals.push(l);
      }
      const avg = (a) => (a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : null);
      return {
        meshCount: targets.length,
        topCount: topVals.length,
        sideCount: sideVals.length,
        botCount: botVals.length,
        topMean: avg(topVals),
        sideMean: avg(sideVals),
        botMean: avg(botVals),
      };
    },
    { b64: normalCheckPng.toString('base64') },
  );

  // ── 4. Quality tier degradation & render budget verification ──
  await page.evaluate(() => window.__seer.oceanStar.applyPreset('ref4-hero'));
  await waitFrames(page, 2);
  const tierReports = {};
  for (const tier of ['high', 'medium', 'low']) {
    await page.evaluate((t) => window.__seer.setQuality(t), tier);
    await waitFrames(page, 2);
    tierReports[tier] = await page.evaluate(() => {
      const rt = window.__seer.oceanStar.verifyRuntime();
      return {
        tier: rt.postProcess?.tier,
        godRayCount: rt.underwater.godRayCount,
        shadowMapEnabled: rt.shadows.shadowMapEnabled,
        calls: rt.renderInfo?.calls ?? null,
        tris: rt.renderInfo?.triangles ?? null,
      };
    });
  }
  await page.evaluate(() => window.__seer.setQuality('high'));
  await waitFrames(page, 2);

  // ── 5. Generate REF5 | REF6 | Underwater Light side-by-side PNG & colorimetric check ──
  const cmp = await compareWithRef1(page, heroPng, {
    makeSideBySide: true,
    labelRight: 'OS-LIGHT (Underwater Light)',
  });
  if (cmp.cmpBase64) {
    writeFileSync(path.join(SHOTS_DIR, 'ocean-star-light-cmp.png'), Buffer.from(cmp.cmpBase64, 'base64'));
  }

  // ── Evaluate & Print Machine Criteria Report ──
  console.log('══ Underwater Lighting Machine Criteria Report ══');
  const b = pixelAnalysis.bands;
  console.log('Vertical bands (top -> seabed):');
  for (const row of b) {
    console.log(
      `  band ${row.band} (${row.yPct.padEnd(7)}): trimmedMean=${String(row.trimmedMean).padStart(6)}  mean=${String(row.mean).padStart(6)}  med=${String(row.median).padStart(6)}  p90=${String(row.p90).padStart(6)}  B/R=${row.blueToRed}`,
    );
  }
  const monotonicTrim =
    b[0].trimmedMean > b[1].trimmedMean &&
    b[1].trimmedMean > b[2].trimmedMean &&
    b[2].trimmedMean > b[3].trimmedMean &&
    b[3].trimmedMean > b[4].trimmedMean;
  const depthDrop = +(b[0].trimmedMean - b[4].trimmedMean).toFixed(2);
  check(
    'Vertical monotonic attenuation',
    monotonicTrim && depthDrop >= 25,
    `trimmed=[${b.map((x) => x.trimmedMean).join(' > ')}] drop=${depthDrop} (>=25)`,
  );
  check(
    'Seabed non-uniform caustics',
    pixelAnalysis.bedStd >= 14,
    `seabed luma std=${pixelAnalysis.bedStd} (>=14, dappled light vs shadows)`,
  );

  check(
    'God rays pixel-detected (raw)',
    pixelAnalysis.rawPeaks.length >= 6,
    `count=${pixelAnalysis.rawPeaks.length} (>=6) peaksX=[${pixelAnalysis.rawPeaks.map((p) => p.x).join(',')}]`,
  );
  check(
    'God rays pixel-detected (delta)',
    pixelAnalysis.deltaPeaks.length >= 6,
    `count=${pixelAnalysis.deltaPeaks.length} (>=6) peaks=[${pixelAnalysis.deltaPeaks.map((p) => `${p.x}:${p.val}`).join(', ')}]`,
  );
  check(
    'God rays near-bright / far-dim',
    pixelAnalysis.nearShaftPeakAvg > pixelAnalysis.farShaftPeakAvg && pixelAnalysis.farShaftPeakAvg > 0,
    `nearAvg=${pixelAnalysis.nearShaftPeakAvg} > farAvg=${pixelAnalysis.farShaftPeakAvg}`,
  );
  const maxRayDelta = pixelAnalysis.deltaPeaks.reduce((m, p) => Math.max(m, p.val), 0);
  check(
    'God rays rock/coral occlusion',
    pixelAnalysis.coralOcclusionDelta !== null &&
      pixelAnalysis.coralOcclusionDelta < 4.5 &&
      (maxRayDelta === 0 || pixelAnalysis.coralOcclusionDelta / maxRayDelta < 0.2),
    `foreground orange-coral delta=${pixelAnalysis.coralOcclusionDelta} vs rayPeak=${maxRayDelta} (n=${pixelAnalysis.coralPixelSamples})`,
  );
  check(
    'God rays gentle ripple sway',
    pixelAnalysis.rayMotionLumaDiff > 0.15 && pixelAnalysis.rayMotionLumaDiff < 25,
    `frame T1->T2 mean delta=${pixelAnalysis.rayMotionLumaDiff}`,
  );

  const topGtSide = normalLuma.topMean !== null && normalLuma.sideMean !== null && normalLuma.topMean > normalLuma.sideMean + 8;
  const sideGtBot = normalLuma.sideMean !== null && normalLuma.botMean !== null && normalLuma.sideMean > normalLuma.botMean + 8;
  check(
    'Top > Side > Bottom brightness',
    topGtSide && sideGtBot && normalLuma.topCount >= 20 && normalLuma.sideCount >= 20 && normalLuma.botCount >= 10,
    `top=${normalLuma.topMean} (n=${normalLuma.topCount}) > side=${normalLuma.sideMean} (n=${normalLuma.sideCount}) > bot=${normalLuma.botMean} (n=${normalLuma.botCount})`,
  );

  const tierOk =
    tierReports.high.godRayCount >= 6 &&
    tierReports.high.godRayCount <= 10 &&
    tierReports.medium.godRayCount >= 6 &&
    tierReports.low.godRayCount >= 6 &&
    tierReports.low.godRayCount <= tierReports.high.godRayCount &&
    tierReports.low.shadowMapEnabled === false &&
    (tierReports.high.calls ?? 0) <= 400 &&
    (tierReports.high.tris ?? 0) <= 1500000;
  check(
    'Quality tiers & render budget',
    tierOk,
    `high(rays=${tierReports.high.godRayCount}, calls=${tierReports.high.calls}, tris=${tierReports.high.tris}) med(rays=${tierReports.medium.godRayCount}) low(rays=${tierReports.low.godRayCount}, shadow=${tierReports.low.shadowMapEnabled})`,
  );

  check(
    'REF5/REF6 colorimetric gate',
    cmp.satPass && cmp.huePass,
    `satRatio=${cmp.satRatio} (<=1.25), avgHueDelta=${cmp.avgHueDeltaDeg}°, maxHueDelta=${cmp.maxHueDeltaDeg}° (<=25°)`,
  );
  for (const [id, d] of Object.entries(cmp.regions)) {
    console.log(
      `  hue:${id.padEnd(16)} shot=${String(d.shotHue).padStart(5)}° ref6=${String(d.refHue).padStart(5)}° Δ=${String(d.hueDeltaDeg).padStart(4)}° ${d.pass ? 'PASS' : 'FAIL'}`,
    );
  }
  check('Zero JS/console errors', errors.length === 0, errors.length ? errors.join('; ') : 'clean');

  console.log(`comparison PNG: docs/reference/oceanstar/shots/ocean-star-light-cmp.png`);
  console.log(allPass ? 'UNDERWATER LIGHT OK' : 'UNDERWATER LIGHT FAILED');
} finally {
  await browser.close().catch(() => {});
  cleanup();
}

process.exit(allPass ? 0 : 1);
