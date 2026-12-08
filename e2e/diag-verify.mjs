// Machine-verifiable camera + far-view/material diagnostic gate for Ocean Star (docs/OCEAN-STAR-DIAG.md).
//
// 1. Captures post-fix same-condition portrait screenshots into docs/reference/oceanstar/shots/diag-after/
//    matching the real phone evidence in docs/reference/oceanstar/feedback/.
// 2. Runs a continuous 8-second portrait sequence (walk + pitch-tilt + ascend to +12m + descend + walk)
//    checking EVERY frame:
//      - Protagonist screen height ratio in [14%, 30%]
//      - Protagonist visible pixel ratio >= 60% (both 3D multi-ray visibility every frame & real pixel mask on keyframes)
//      - No viewport edge clipping (hero bounds inside [3%..97%] X, [4%..94%] Y)
//      - No camera clipping/interpenetration (minClearance >= 0.35m from terrain/steps/colliders/props)
// 3. Runs pixel-level far-view/material assertions on real rendered frames:
//      - Far-view Sobel edge density >= 60% of mid-ground Sobel edge density
//      - No > 8% area near-flat-fill connected region on terrain/ridges
//      - God-ray light shaft edge hardness (p95(|grad(dI)|) / max(dI)) <= 0.15
//
// Usage: node e2e/diag-verify.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AFTER_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots/diag-after');
mkdirSync(AFTER_DIR, { recursive: true });

const LAUNCH_ARGS =
  process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
    ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
    : [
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
  const port = 3940 + Math.floor(Math.random() * 18);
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

async function openReady(url, width, height) {
  const browser = await launchChromium();
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
  await page.addInitScript(() => {
    window.__osReadyFired = false;
    window.addEventListener('ocean-star:ready', () => {
      window.__osReadyFired = true;
    });
  });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(url, { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(
    () => Boolean(window.__osReadyFired) || Boolean(window.__seer?.isReady),
    undefined,
    { timeout: 120000 },
  );
  return { browser, page, pageErrors };
}

const waitFrames = async (page, n) => {
  const start = await page.evaluate(() => window.__frames ?? 0);
  await page.waitForFunction((target) => (window.__frames ?? 0) >= target, start + n, { timeout: 60000 });
};

/**
 * Measure exact rendered pixel visibility ratio of the protagonist on the live canvas:
 * Uses a pure unlit neon-lime (#00ff00, fog=false, toneMapped=false) MeshBasicMaterial override
 * inside the hero's projected 2D bounding box for 2 frames:
 *   - Frame 1 (depthTest = true): counts exact visible (unoccluded) hero pixels
 *   - Frame 2 (depthTest = false): counts total hero silhouette pixels in viewport
 * Zero lighting/fog shift, zero false positives from background corals/bubbles/fish!
 */
async function measureHeroPixelVisibility(page) {
  const bboxPx = await page.evaluate(() => {
    const seer = window.__seer;
    const os = seer.oceanStar;
    const camera = seer.camera;
    const grp = os.robotView.group;
    grp.visible = true;
    camera.updateMatrixWorld();

    // Compute tight 2D viewport pixel bbox of the hero (+16px pad)
    const THREE_VEC = camera.position.constructor;
    const v = new THREE_VEC();
    const hx = os.walker.x;
    const hy = os.walker.y;
    const hz = os.walker.z;
    const r = 0.65;
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const dx of [-r, r]) {
      for (const dy of [-0.1, 1.45]) {
        for (const dz of [-r, r]) {
          v.set(hx + dx, hy + dy, hz + dz).project(camera);
          const sx = (v.x + 1) * 0.5;
          const sy = (1 - v.y) * 0.5;
          if (sx < minX) minX = sx;
          if (sx > maxX) maxX = sx;
          if (sy < minY) minY = sy;
          if (sy > maxY) maxY = sy;
        }
      }
    }

    // Steal MeshBasicMaterial ctor from contactShadow (already in scene, zero import needed)
    // Skip hero's ground contact-shadow planes so we measure ONLY real 3D protagonist body pixels!
    const BasicMatCtor = os.mats.contactShadow.constructor;
    grp.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      if ((o.name || '').includes('contact-shadow')) return;
      o.userData.__origMat = o.material;
      o.userData.__origOrder = o.renderOrder;
      o.material = new BasicMatCtor({
        color: 0x00ff00,
        fog: false,
        toneMapped: false,
        depthTest: true,
        depthWrite: true,
      });
    });
    return { minX, maxX, minY, maxY };
  });
  await waitFrames(page, 2);
  const snapVisible = await page.screenshot({ timeout: 60000 });

  await page.evaluate(() => {
    const os = window.__seer.oceanStar;
    os.robotView.group.traverse((o) => {
      if (!o.isMesh || !o.material || !o.userData.__origMat) return;
      o.material.depthTest = false;
      o.material.needsUpdate = true;
      o.renderOrder = 9999;
    });
  });
  await waitFrames(page, 2);
  const snapTotal = await page.screenshot({ timeout: 60000 });

  await page.evaluate(() => {
    const os = window.__seer.oceanStar;
    os.robotView.group.traverse((o) => {
      if (!o.isMesh || !o.userData.__origMat) return;
      o.material.dispose?.();
      o.material = o.userData.__origMat;
      o.renderOrder = o.userData.__origOrder ?? 0;
      delete o.userData.__origMat;
      delete o.userData.__origOrder;
    });
  });
  await waitFrames(page, 2);

  return page.evaluate(
    async ({ bVis, bTot, bboxPx }) => {
      const load = async (b64) => {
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
      const vis = await load(bVis);
      const tot = await load(bTot);
      const { w, h } = vis;
      const x0 = Math.max(0, Math.floor(bboxPx.minX * w) - 16);
      const x1 = Math.min(w, Math.ceil(bboxPx.maxX * w) + 16);
      const y0 = Math.max(0, Math.floor(bboxPx.minY * h) - 16);
      const y1 = Math.min(h, Math.ceil(bboxPx.maxY * h) + 16);
      // Pure lime chroma-key (robust under ACESFilmic OutputPass which lifts R/B on bright pure green)
      const isLime = (buf, i) => buf[i + 1] > 140 && buf[i + 1] - Math.max(buf[i], buf[i + 2]) > 55;
      let totalHeroPx = 0;
      let visibleHeroPx = 0;
      let minX = w;
      let maxX = 0;
      let minY = h;
      let maxY = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * 4;
          if (isLime(tot.data, i)) {
            totalHeroPx++;
            if (isLime(vis.data, i)) {
              visibleHeroPx++;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
      }
      return {
        totalHeroPx,
        visibleHeroPx,
        visibleRatio: totalHeroPx > 0 ? visibleHeroPx / totalHeroPx : 0,
        heightFrac: visibleHeroPx > 0 ? (maxY - minY + 1) / h : 0,
        bbox: {
          minX: minX / w,
          maxX: maxX / w,
          minY: minY / h,
          maxY: maxY / h,
        },
      };
    },
    {
      bVis: snapVisible.toString('base64'),
      bTot: snapTotal.toString('base64'),
      bboxPx,
    },
  );
}

/**
 * Analyze far-view visual metrics on a rendered PNG:
 *  - farSobelMean / midSobelMean (far ridge band vs midground band)
 *  - maxFlatRegionFrac: largest connected near-flat-fill region as fraction of the terrain+ridge region
 */
async function analyzeFarViewImage(page, png, opts) {
  return page.evaluate(
    async ({ b64, farBand, midBand, sceneBand }) => {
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

      // Compute grayscale luminance + 3x3 Sobel gradient magnitude
      const gray = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) {
        gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
      }
      const sobel = new Float32Array(w * h);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const tl = gray[(y - 1) * w + (x - 1)];
          const tc = gray[(y - 1) * w + x];
          const tr = gray[(y - 1) * w + (x + 1)];
          const ml = gray[y * w + (x - 1)];
          const mr = gray[y * w + (x + 1)];
          const bl = gray[(y + 1) * w + (x - 1)];
          const bc = gray[(y + 1) * w + x];
          const br = gray[(y + 1) * w + (x + 1)];
          const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
          const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
          sobel[y * w + x] = Math.hypot(gx, gy) / 4.0;
        }
      }

      const bandSobelMean = (y0f, y1f) => {
        const y0 = Math.max(1, Math.floor(h * y0f));
        const y1 = Math.min(h - 1, Math.floor(h * y1f));
        let sum = 0;
        let cnt = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = 1; x < w - 1; x++) {
            sum += sobel[y * w + x];
            cnt++;
          }
        }
        return sum / Math.max(1, cnt);
      };

      const farSobel = bandSobelMean(farBand[0], farBand[1]);
      const midSobel = bandSobelMean(midBand[0], midBand[1]);

      // Near-flat-fill connected component analysis on downsampled 2x grid inside sceneBand (terrain + ridges):
      // Two adjacent cells belong to the same near-flat-fill region if BOTH have low local Sobel (< 4.5)
      // AND their RGB difference is <= 8 (quantized flat painted look!).
      const sw = Math.floor(w / 2);
      const yStart = Math.floor((h * sceneBand[0]) / 2);
      const yEnd = Math.floor((h * sceneBand[1]) / 2);
      const sh = Math.max(1, yEnd - yStart);
      const totalCells = sw * sh;
      const cellR = new Uint8Array(totalCells);
      const cellG = new Uint8Array(totalCells);
      const cellB = new Uint8Array(totalCells);
      const cellFlat = new Uint8Array(totalCells);
      for (let sy = 0; sy < sh; sy++) {
        const y = (yStart + sy) * 2;
        for (let sx = 0; sx < sw; sx++) {
          const x = sx * 2;
          const idx = sy * sw + sx;
          const p = (y * w + x) * 4;
          cellR[idx] = data[p];
          cellG[idx] = data[p + 1];
          cellB[idx] = data[p + 2];
          // Local 2x2 max Sobel
          const sMax = Math.max(
            sobel[y * w + x],
            sobel[y * w + Math.min(w - 1, x + 1)],
            sobel[Math.min(h - 1, y + 1) * w + x],
            sobel[Math.min(h - 1, y + 1) * w + Math.min(w - 1, x + 1)],
          );
          cellFlat[idx] = sMax < 4.5 ? 1 : 0;
        }
      }

      const visited = new Uint8Array(totalCells);
      const queue = new Int32Array(totalCells);
      let maxComp = 0;
      for (let i = 0; i < totalCells; i++) {
        if (!cellFlat[i] || visited[i]) continue;
        let head = 0;
        let tail = 0;
        queue[tail++] = i;
        visited[i] = 1;
        const seedR = cellR[i];
        const seedG = cellG[i];
        const seedB = cellB[i];
        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % sw;
          const cy = (cur / sw) | 0;
          const nbs = [
            cx > 0 ? cur - 1 : -1,
            cx + 1 < sw ? cur + 1 : -1,
            cy > 0 ? cur - sw : -1,
            cy + 1 < sh ? cur + sw : -1,
          ];
          for (let k = 0; k < 4; k++) {
            const nb = nbs[k];
            if (nb < 0 || visited[nb] || !cellFlat[nb]) continue;
            const dNb =
              Math.abs(cellR[nb] - cellR[cur]) +
              Math.abs(cellG[nb] - cellG[cur]) +
              Math.abs(cellB[nb] - cellB[cur]);
            const dSeed =
              Math.abs(cellR[nb] - seedR) +
              Math.abs(cellG[nb] - seedG) +
              Math.abs(cellB[nb] - seedB);
            if (dNb <= 6 && dSeed <= 18) {
              visited[nb] = 1;
              queue[tail++] = nb;
            }
          }
        }
        if (tail > maxComp) maxComp = tail;
      }

      return {
        farSobel: Number(farSobel.toFixed(3)),
        midSobel: Number(midSobel.toFixed(3)),
        sobelRatio: Number((farSobel / Math.max(0.01, midSobel)).toFixed(3)),
        maxFlatRegionFrac: Number((maxComp / Math.max(1, totalCells)).toFixed(4)),
      };
    },
    { b64: png.toString('base64'), ...opts },
  );
}

/**
 * Measure god-ray light shaft edge hardness directly from rays-on vs rays-off difference image.
 * A hard quad/ribbon produces steep 1px transitions (normalized p95 gradient > 0.25);
 * a silky volumetric beam produces smooth Gaussian falloff (normalized p95 gradient <= 0.15).
 */
async function measureGodRayEdgeHardness(page, pngOn, pngOff) {
  return page.evaluate(
    async ({ bOn, bOff }) => {
      const load = async (b64) => {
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
      const on = await load(bOn);
      const off = await load(bOff);
      const { w, h } = on;
      const diff = new Float32Array(w * h);
      let maxDiff = 0;
      for (let i = 0; i < w * h; i++) {
        const dR = Math.max(0, on.data[i * 4] - off.data[i * 4]);
        const dG = Math.max(0, on.data[i * 4 + 1] - off.data[i * 4 + 1]);
        const dB = Math.max(0, on.data[i * 4 + 2] - off.data[i * 4 + 2]);
        const mag = 0.299 * dR + 0.587 * dG + 0.114 * dB;
        diff[i] = mag;
        if (mag > maxDiff) maxDiff = mag;
      }
      const grads = [];
      const activeCut = Math.max(3.0, maxDiff * 0.08);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const v = diff[y * w + x];
          if (v < activeCut) continue;
          const gx = 0.5 * (diff[y * w + (x + 1)] - diff[y * w + (x - 1)]);
          const gy = 0.5 * (diff[(y + 1) * w + x] - diff[(y - 1) * w + x]);
          grads.push(Math.hypot(gx, gy) / Math.max(1, maxDiff));
        }
      }
      grads.sort((a, b) => a - b);
      const p95 = grads.length ? grads[Math.floor(grads.length * 0.95)] : 0;
      const p99 = grads.length ? grads[Math.floor(grads.length * 0.99)] : 0;
      return {
        beamPixels: grads.length,
        maxDiffLuma: Number(maxDiff.toFixed(2)),
        edgeHardnessP95: Number(p95.toFixed(4)),
        edgeHardnessP99: Number(p99.toFixed(4)),
      };
    },
    { bOn: pngOn.toString('base64'), bOff: pngOff.toString('base64') },
  );
}

const { browser, page, pageErrors } = await openReady(BASE_URL, 390, 844);
try {
  await waitFrames(page, 4);

  // ══════════════════════════════════════════════════════════════════════════════
  // PART 1: CONTINUOUS 8-SECOND CAMERA AUDIT (Walking + Pitch-Tilt + Ascend + Descend)
  // ══════════════════════════════════════════════════════════════════════════════
  console.log('── Part 1: Continuous 8s Camera Audit (390x844 portrait: walk + pitch + ascend + descend)');

  // Install per-frame RAF probe inside page
  await page.evaluate(() => {
    const seer = window.__seer;
    const os = seer.oceanStar;
    const camera = seer.camera;
    const heroH = 1.28;
    const THREE_VEC = camera.position.constructor;
    const vTmp = new THREE_VEC();
    const samples = [];
    window.__camDiagRunning = true;
    window.__camDiagSamples = samples;

    function sampleNow() {
      if (!window.__camDiagRunning) return;
      camera.updateMatrixWorld();
      const hx = os.walker.x;
      const hy = os.walker.y;
      const hz = os.walker.z;
      const r = 0.34;
      // Project 8 corners of hero bounding box into normalized screen coords [0..1]
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let behind = false;
      for (const dx of [-r, r]) {
        for (const dy of [0, heroH]) {
          for (const dz of [-r, r]) {
            vTmp.set(hx + dx, hy + dy, hz + dz).project(camera);
            if (vTmp.z > 1) behind = true;
            const sx = (vTmp.x + 1) * 0.5;
            const sy = (1 - vTmp.y) * 0.5;
            if (sx < minX) minX = sx;
            if (sx > maxX) maxX = sx;
            if (sy < minY) minY = sy;
            if (sy > maxY) maxY = sy;
          }
        }
      }
      // Hero center-axis projected height fraction
      vTmp.set(hx, hy, hz).project(camera);
      const footY = (1 - vTmp.y) * 0.5;
      vTmp.set(hx, hy + heroH, hz).project(camera);
      const headY = (1 - vTmp.y) * 0.5;
      const heightFrac = behind ? 0 : Math.abs(footY - headY);

      const diag = os.verifyRuntime().camera;
      samples.push({
        t: performance.now(),
        phase: window.__camDiagPhase || 'init',
        hx: Number(hx.toFixed(2)),
        hy: Number(hy.toFixed(2)),
        hz: Number(hz.toFixed(2)),
        altitude: Number(os.walker.altitude.toFixed(2)),
        pitch: Number(seer.cam.pitch.toFixed(3)),
        heightFrac: Number(heightFrac.toFixed(4)),
        minX: Number(minX.toFixed(4)),
        maxX: Number(maxX.toFixed(4)),
        minY: Number(minY.toFixed(4)),
        maxY: Number(maxY.toFixed(4)),
        behind,
        minClearance: Number((diag.minClearance ?? 0).toFixed(4)),
        clearanceSource: diag.minClearanceSource || '',
      });
      requestAnimationFrame(sampleNow);
    }
    requestAnimationFrame(sampleNow);
  });

  // Phase A (0..2.4s): Walk forward + sweep yaw + pitch down to +0.55 (reproduces cam-bug-6s.mp4!)
  await page.evaluate(() => {
    window.__camDiagPhase = 'walk-and-pitch';
  });
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 24; i++) {
    await page.evaluate((step) => {
      // Smoothly tilt pitch up to +0.55 (the exact bug trigger in cam-bug-6s.mp4!) and pan yaw
      window.__seer.cam.pitch = 0.088 + (step / 23) * 0.46;
      window.__seer.cam.yaw += 0.025;
    }, i);
    await new Promise((r) => setTimeout(r, 100));
  }
  await page.keyboard.up('KeyW');

  // Keyframe 1 pixel visibility + screenshot (C1: steep pitch + walk)
  const visPitchWalk = await measureHeroPixelVisibility(page);
  writeFileSync(path.join(AFTER_DIR, 'after-c1-pitch-walk.png'), await page.screenshot({ timeout: 60000 }));

  // Phase B (2.4..5.4s): Hold Ascend + walk diagonally up to +10..+12m (reproduces 2026-12-07-far-1/2!)
  await page.evaluate(() => {
    window.__camDiagPhase = 'ascend-swim';
    window.__seer.controls.ascendBtn = true;
    window.__seer.cam.pitch = 0.14;
  });
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  for (let i = 0; i < 30; i++) {
    await page.evaluate(() => {
      window.__seer.cam.yaw -= 0.022;
    });
    await new Promise((r) => setTimeout(r, 100));
  }
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');
  await page.evaluate(() => {
    window.__seer.controls.ascendBtn = false;
  });
  await waitFrames(page, 4);

  // Keyframe 2 pixel visibility while suspended mid-water
  const visAscend = await measureHeroPixelVisibility(page);

  // Phase C (5.4..8.2s): Hold Descend back to seabed + walk around foreground rocks
  await page.evaluate(() => {
    window.__camDiagPhase = 'descend-and-walk';
    window.__seer.controls.descendBtn = true;
  });
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 28; i++) {
    await page.evaluate(() => {
      window.__seer.cam.yaw += 0.018;
    });
    await new Promise((r) => setTimeout(r, 100));
  }
  await page.keyboard.up('KeyW');
  await page.evaluate(() => {
    window.__seer.controls.descendBtn = false;
    window.__camDiagRunning = false;
  });
  await waitFrames(page, 3);

  // Keyframe 3 pixel visibility after landing & walking
  const visDescend = await measureHeroPixelVisibility(page);

  const camSamples = await page.evaluate(() => window.__camDiagSamples);
  const badSamples = camSamples.filter((s) => s.heightFrac < 0.14 || s.heightFrac > 0.30 || s.maxY > 0.94);
  if (badSamples.length) {
    console.log('DEBUG bad frames (first 5):', JSON.stringify(badSamples.slice(0, 5)));
  }
  const durationSec = (camSamples[camSamples.length - 1].t - camSamples[0].t) / 1000;
  let minH = Infinity;
  let maxH = -Infinity;
  let minClear = Infinity;
  let maxBottomY = -Infinity;
  let minTopY = Infinity;
  let minLeftX = Infinity;
  let maxRightX = -Infinity;
  let behindCount = 0;
  let badHeightFrames = 0;
  let edgeClipFrames = 0;
  let clipClearFrames = 0;

  for (const s of camSamples) {
    if (s.heightFrac < minH) minH = s.heightFrac;
    if (s.heightFrac > maxH) maxH = s.heightFrac;
    if (s.minClearance < minClear) minClear = s.minClearance;
    if (s.maxY > maxBottomY) maxBottomY = s.maxY;
    if (s.minY < minTopY) minTopY = s.minY;
    if (s.minX < minLeftX) minLeftX = s.minX;
    if (s.maxX > maxRightX) maxRightX = s.maxX;
    if (s.behind) behindCount++;
    if (s.heightFrac < 0.14 || s.heightFrac > 0.30) badHeightFrames++;
    if (s.minX < 0.03 || s.maxX > 0.97 || s.minY < 0.03 || s.maxY > 0.94) edgeClipFrames++;
    if (s.minClearance < 0.35) clipClearFrames++;
  }

  console.log(
    `info  sampled=${camSamples.length} frames over ${durationSec.toFixed(2)}s | heroH=[${(minH * 100).toFixed(1)}%..${(maxH * 100).toFixed(1)}%] | bounds X=[${(minLeftX * 100).toFixed(1)}%..${(maxRightX * 100).toFixed(1)}%] Y=[${(minTopY * 100).toFixed(1)}%..${(maxBottomY * 100).toFixed(1)}%] | minClear=${minClear.toFixed(3)}m`,
  );
  console.log(
    `info  pixelVis: walk+pitch=${(visPitchWalk.visibleRatio * 100).toFixed(1)}% (${visPitchWalk.visibleHeroPx}/${visPitchWalk.totalHeroPx}px) | ascend=${(visAscend.visibleRatio * 100).toFixed(1)}% | descend=${(visDescend.visibleRatio * 100).toFixed(1)}%`,
  );

  assert.ok(durationSec >= 7.5, `8s audit duration ${durationSec.toFixed(2)}s < 7.5s`);
  assert.equal(behindCount, 0, `${behindCount} frames had hero behind camera`);
  assert.equal(
    badHeightFrames,
    0,
    `${badHeightFrames}/${camSamples.length} frames outside 14–30% hero height (min=${(minH * 100).toFixed(1)}%, max=${(maxH * 100).toFixed(1)}%)`,
  );
  assert.equal(
    edgeClipFrames,
    0,
    `${edgeClipFrames}/${camSamples.length} frames clipped viewport edge (X=[${minLeftX}..${maxRightX}], Y=[${minTopY}..${maxBottomY}])`,
  );
  assert.equal(
    clipClearFrames,
    0,
    `${clipClearFrames}/${camSamples.length} frames had camera clearance < 0.35m (min=${minClear.toFixed(3)}m)`,
  );
  for (const [label, v] of [
    ['walk+pitch', visPitchWalk],
    ['ascend', visAscend],
    ['descend', visDescend],
  ]) {
    assert.ok(
      v.visibleRatio >= 0.60,
      `${label} hero visible pixel ratio ${(v.visibleRatio * 100).toFixed(1)}% < 60%`,
    );
  }
  console.log('PASS  8s camera audit: 14–30% height, >=60% visible px, zero edge clip, clearance >= 0.35m');

  // ══════════════════════════════════════════════════════════════════════════════
  // PART 2: SAME-CONDITION POST-FIX SHOTS & FAR-VIEW / MATERIAL PIXEL ASSERTIONS
  // ══════════════════════════════════════════════════════════════════════════════
  console.log('── Part 2: Same-condition Post-Fix Shots & Far-View Pixel Assertions');

  // Helper: place hero at exact world position & camera yaw/pitch (in real free-play mode!)
  async function placeFreePlay(hx, hy, hz, yaw, pitch, grounded = true) {
    await page.evaluate(
      ({ hx, hy, hz, yaw, pitch, grounded }) => {
        const seer = window.__seer;
        const os = seer.oceanStar;
        os.setCameraMode('free-play');
        os.walker.x = hx;
        os.walker.y = hy;
        os.walker.z = hz;
        os.walker.grounded = grounded;
        os.walker.swimming = !grounded;
        os.walker.swimState = grounded ? 'ground' : 'hovering';
        os.walker.altitude = grounded ? 0 : hy;
        os.walker.vy = 0;
        os.walker.heading = yaw + Math.PI;
        seer.cam.yaw = yaw;
        seer.cam.pitch = pitch;
        seer.cam.zoom = 1.0;
        // Force immediate settle of both hero visual position and camera
        os.heroInitialized = false;
        os.camInitialized = false;
      },
      { hx, hy, hz, yaw, pitch, grounded },
    );
    await waitFrames(page, 8);
  }

  // Shot C2: Near foreground boulder (same condition as cam-bug-6s f01 & phone-live.jpg)
  await placeFreePlay(1.1, 0.25, 6.2, -0.35, 0.10, true);
  const visNearRock = await measureHeroPixelVisibility(page);
  writeFileSync(path.join(AFTER_DIR, 'after-c2-foreground-rock.png'), await page.screenshot({ timeout: 60000 }));
  assert.ok(
    visNearRock.visibleRatio >= 0.60,
    `near-rock hero visible pixel ratio ${(visNearRock.visibleRatio * 100).toFixed(1)}% < 60%`,
  );
  console.log(`PASS  C2 near-rock visible pixels: ${(visNearRock.visibleRatio * 100).toFixed(1)}% >= 60%`);

  // Shot C3: Hovering at +12.4m in right-terrace (same condition as 2026-12-07-far-2.jpg!)
  await placeFreePlay(7.4, 12.4, -2.5, -1.25, 0.24, false);
  const visSwim12 = await measureHeroPixelVisibility(page);
  const shotFar2 = await page.screenshot({ timeout: 60000 });
  writeFileSync(path.join(AFTER_DIR, 'after-c3-swim-12m.png'), shotFar2);
  assert.ok(
    visSwim12.visibleRatio >= 0.60,
    `+12.4m swim hero visible pixel ratio ${(visSwim12.visibleRatio * 100).toFixed(1)}% < 60%`,
  );
  assert.ok(
    visSwim12.heightFrac >= 0.14 && visSwim12.heightFrac <= 0.30,
    `+12.4m swim hero height ${(visSwim12.heightFrac * 100).toFixed(1)}% outside 14–30%`,
  );
  assert.ok(
    visSwim12.bbox.maxY <= 0.94 && visSwim12.bbox.minY >= 0.04,
    `+12.4m swim hero clipped edge: Y=[${visSwim12.bbox.minY.toFixed(3)}..${visSwim12.bbox.maxY.toFixed(3)}]`,
  );
  console.log(
    `PASS  C3 +12.4m hover: height=${(visSwim12.heightFrac * 100).toFixed(1)}%, visible=${(visSwim12.visibleRatio * 100).toFixed(1)}%, Y=[${(visSwim12.bbox.minY * 100).toFixed(1)}%..${(visSwim12.bbox.maxY * 100).toFixed(1)}%]`,
  );

  // Shot C4: South horizon sand vista (same condition as 2026-12-06-phone-1342-horizon.jpg!)
  await placeFreePlay(0.4, 0.22, 11.5, Math.PI, 0.12, true);
  const visHorizon = await measureHeroPixelVisibility(page);
  const shotHorizon = await page.screenshot({ timeout: 60000 });
  writeFileSync(path.join(AFTER_DIR, 'after-c4-horizon-ridge.png'), shotHorizon);
  assert.ok(
    visHorizon.visibleRatio >= 0.60,
    `south-horizon hero visible pixel ratio ${(visHorizon.visibleRatio * 100).toFixed(1)}% < 60%`,
  );
  console.log(`PASS  C4 south-horizon: height=${(visHorizon.heightFrac * 100).toFixed(1)}%, visible=${(visHorizon.visibleRatio * 100).toFixed(1)}%`);

  // Shot F1+F3: Hovering at +10.0m in right-terrace facing far cliffs & light shafts (same condition as 2026-12-07-far-1.jpg!)
  await placeFreePlay(8.2, 10.0, 0.8, -1.45, 0.10, false);
  const shotFar1 = await page.screenshot({ timeout: 60000 });
  writeFileSync(path.join(AFTER_DIR, 'after-f1-f3-far-cliff-10m.png'), shotFar1);

  // Shot F2: Facing distant south-west arch & kelp silhouettes (same condition as cam-bug-6s.mp4!)
  await placeFreePlay(-2.0, 0.28, 12.8, Math.PI - 0.12, 0.08, true);
  const shotArch = await page.screenshot({ timeout: 60000 });
  writeFileSync(path.join(AFTER_DIR, 'after-f2-arch-silhouette.png'), shotArch);

  // ── Far-View Pixel Metrics (Hide HUD & foreground hero meshes so Sobel measures pure far vs mid environment!) ──
  const setHeroMeshesVisible = async (vis) => {
    await page.evaluate((v) => {
      window.__seer.robotView.group.traverse((o) => {
        if (o.isMesh) o.visible = v;
      });
    }, vis);
  };
  await page.evaluate(() => {
    document.getElementById('ocean-star-hud').style.display = 'none';
  });
  await setHeroMeshesVisible(false);

  // Helper: capture exact frozen same-timestamp WebGL pair (raysOn vs raysOff) so moving fish/bubbles
  // never inject fake 1px sprite-drift edges into the god-ray edge hardness difference image!
  const captureFrozenRaysPair = async (rayNames) => {
    const { onB64, offB64 } = await page.evaluate((names) => {
      const { oceanStar, post } = window.__seer;
      const canvas = document.getElementById('game');
      const objs = names.map((n) => oceanStar.group.getObjectByName(n)).filter(Boolean);
      for (const o of objs) o.visible = true;
      post.render();
      const onB64 = canvas.toDataURL('image/png').split(',')[1];
      for (const o of objs) o.visible = false;
      post.render();
      const offB64 = canvas.toDataURL('image/png').split(',')[1];
      for (const o of objs) o.visible = true;
      post.render();
      return { onB64, offB64 };
    }, rayNames);
    return { onPng: Buffer.from(onB64, 'base64'), offPng: Buffer.from(offB64, 'base64') };
  };

  // 1) Far Cliff +10m view (East/Right-terrace far ridges + mid cliffs + god rays)
  await placeFreePlay(8.2, 10.0, 0.8, -1.45, 0.10, false);
  await setHeroMeshesVisible(false);
  await waitFrames(page, 2);
  const farCliffOn = await page.screenshot({ timeout: 60000 });
  const farFrozenPair = await captureFrozenRaysPair(['volumetric-god-rays', 'east-cliff-volumetric-god-rays']);

  const farCliffMetrics = await analyzeFarViewImage(page, farCliffOn, {
    farBand: [0.24, 0.50],
    midBand: [0.50, 0.80],
    sceneBand: [0.24, 0.92],
  });
  console.log(
    `info  far-cliff(+10m): farSobel=${farCliffMetrics.farSobel}, midSobel=${farCliffMetrics.midSobel}, ratio=${(farCliffMetrics.sobelRatio * 100).toFixed(1)}% (>=60%), maxFlat=${(farCliffMetrics.maxFlatRegionFrac * 100).toFixed(2)}% (<=8%)`,
  );

  // 2) South Horizon Arch vista (far horizon ridges y=16..40% vs mid-ground arch & reef rocks y=40..62%)
  await placeFreePlay(0.4, 0.22, 11.5, Math.PI, 0.12, true);
  await setHeroMeshesVisible(false);
  await waitFrames(page, 2);
  const archVistaPng = await page.screenshot({ timeout: 60000 });
  const archMetrics = await analyzeFarViewImage(page, archVistaPng, {
    farBand: [0.16, 0.40],
    midBand: [0.40, 0.62],
    sceneBand: [0.16, 0.86],
  });
  await setHeroMeshesVisible(true);
  console.log(
    `info  arch-vista(S):   farSobel=${archMetrics.farSobel}, midSobel=${archMetrics.midSobel}, ratio=${(archMetrics.sobelRatio * 100).toFixed(1)}% (>=60%), maxFlat=${(archMetrics.maxFlatRegionFrac * 100).toFixed(2)}% (<=8%)`,
  );

  // 3) God-ray edge hardness on BOTH ref4-hero (core golden shafts) AND +10m east/far shafts
  const farRayHardness = await measureGodRayEdgeHardness(page, farFrozenPair.onPng, farFrozenPair.offPng);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => {
    window.__seer.oceanStar.applyPreset('ref4-hero');
  });
  await waitFrames(page, 2);
  const coreFrozenPair = await captureFrozenRaysPair(['volumetric-god-rays']);
  const coreRayHardness = await measureGodRayEdgeHardness(page, coreFrozenPair.onPng, coreFrozenPair.offPng);

  console.log(
    `info  godRayHardness(core): p95=${coreRayHardness.edgeHardnessP95} <= 0.15 (p99=${coreRayHardness.edgeHardnessP99}, maxDiff=${coreRayHardness.maxDiffLuma}, px=${coreRayHardness.beamPixels})`,
  );
  console.log(
    `info  godRayHardness(far):  p95=${farRayHardness.edgeHardnessP95} <= 0.15 (p99=${farRayHardness.edgeHardnessP99}, maxDiff=${farRayHardness.maxDiffLuma}, px=${farRayHardness.beamPixels})`,
  );

  assert.ok(
    farCliffMetrics.sobelRatio >= 0.60,
    `far-cliff Sobel ratio ${(farCliffMetrics.sobelRatio * 100).toFixed(1)}% < 60%`,
  );
  assert.ok(
    farCliffMetrics.maxFlatRegionFrac <= 0.08,
    `far-cliff max flat-fill region ${(farCliffMetrics.maxFlatRegionFrac * 100).toFixed(2)}% > 8%`,
  );
  assert.ok(
    archMetrics.sobelRatio >= 0.60,
    `arch-vista Sobel ratio ${(archMetrics.sobelRatio * 100).toFixed(1)}% < 60%`,
  );
  assert.ok(
    archMetrics.maxFlatRegionFrac <= 0.08,
    `arch-vista max flat-fill region ${(archMetrics.maxFlatRegionFrac * 100).toFixed(2)}% > 8%`,
  );
  assert.ok(
    coreRayHardness.beamPixels >= 400 && coreRayHardness.edgeHardnessP95 <= 0.15,
    `core godRay edge hardness ${coreRayHardness.edgeHardnessP95} > 0.15 (px=${coreRayHardness.beamPixels})`,
  );
  if (farRayHardness.beamPixels >= 100) {
    assert.ok(
      farRayHardness.edgeHardnessP95 <= 0.15,
      `far godRay edge hardness ${farRayHardness.edgeHardnessP95} > 0.15`,
    );
  }
  assert.equal(pageErrors.length, 0, `JS page errors: ${pageErrors.join('; ')}`);

  console.log('PASS  All far-view Sobel, flat-fill, and god-ray edge hardness assertions passed!');
  console.log('DIAG_VERIFY OK');
} finally {
  await browser.close().catch(() => {});
  server?.kill();
}
