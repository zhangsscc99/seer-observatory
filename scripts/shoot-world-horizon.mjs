// Captures & verifies Ocean Star expanded-world 360° 8-direction horizons,
// REF5/REF6 side-by-side comparison, proximity-LOD silhouette->real-geometry transition,
// and render budgets (draw calls <= 400, tris <= 1.5M) across all 8 directions.
//
// Usage: node scripts/shoot-world-horizon.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { compareWithRef1, REF5_PATH, REF6_PATH } from './ref1-metrics.mjs';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(SHOTS_DIR, { recursive: true });

if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
  console.error('dist/ missing — run npm run build first');
  process.exit(1);
}

const port = 3970 + Math.floor(Math.random() * 20);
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

const waitFrames = async (page, n) => {
  const start = await page.evaluate(() => window.__frames ?? 0);
  await page.waitForFunction((target) => (window.__frames ?? 0) >= target, start + n, { timeout: 60000 });
};

/**
 * Measure featureless blank flat-blue horizon background ratio in an image buffer.
 * A pixel counts as "blank background" if:
 *  - It sits in the scene body (y in [0.16*H, 0.90*H], excluding the overhead Snell water ceiling)
 *  - Its color is deep/mid pelagic flat blue (hue 190..248 deg, sat >= 0.40, b > r + 40)
 *  - Its 5x5 neighborhood has near-zero local gradient / texture contrast (flat untextured void!)
 */
async function measureBlankBackgroundRatio(page, pngBuf, mime = 'image/png') {
  const b64 = pngBuf.toString('base64');
  return page.evaluate(
    async ({ b64, mime }) => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = `data:${mime};base64,${b64}`;
      });
      const W = 480;
      const H = Math.max(120, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * W));
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, W, H);
      const { data } = ctx.getImageData(0, 0, W, H);

      const luma = new Float32Array(W * H);
      let sumL = 0;
      let sumL2 = 0;
      for (let i = 0; i < W * H; i++) {
        const l = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
        luma[i] = l;
        sumL += l;
        sumL2 += l * l;
      }
      const meanL = sumL / (W * H);
      const lumaStd = Math.sqrt(Math.max(0, sumL2 / (W * H) - meanL * meanL));

      const y0 = Math.floor(H * 0.16);
      const y1 = Math.floor(H * 0.90);
      let blank = 0;
      let total = 0;

      for (let y = y0; y < y1; y++) {
        for (let x = 2; x < W - 2; x++) {
          total++;
          const idx = (y * W + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];

          // Check blue pelagic background hue/saturation
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const d = max - min;
          const sat = max > 0 ? d / max : 0;
          if (sat < 0.42 || b < r + 45 || b < g + 12) continue;

          // Hue in [190, 248] deg
          let h = 0;
          if (d > 0) {
            if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
            else if (max === g) h = ((b - r) / d + 2) * 60;
            else h = ((r - g) / d + 4) * 60;
          }
          if (h < 192 || h > 248) continue;

          // Featureless flat gradient check across +/- 2px & +/- 4px neighborhood
          const cL = luma[y * W + x];
          const gx = Math.abs(luma[y * W + (x + 2)] - luma[y * W + (x - 2)]);
          const gy = Math.abs(luma[Math.min(H - 1, y + 2) * W + x] - luma[Math.max(0, y - 2) * W + x]);
          const gx2 = Math.abs(luma[y * W + Math.min(W - 1, x + 4)] - luma[y * W + Math.max(0, x - 4)]);
          const gy2 = Math.abs(luma[Math.min(H - 1, y + 4) * W + x] - luma[Math.max(0, y - 4) * W + x]);
          const grad = Math.max(gx, gy, gx2 * 0.6, gy2 * 0.6);

          // Pure flat empty void blue has extremely low local gradient AND sits in deep/mid flat blue range
          if (grad < 4.5 && cL < 118) {
            blank++;
          }
        }
      }
      return {
        blankRatio: total > 0 ? blank / total : 0,
        blankPct: Number(((blank / Math.max(1, total)) * 100).toFixed(2)),
        lumaStd: Number(lumaStd.toFixed(2)),
      };
    },
    { b64, mime },
  );
}

const COMPASS_DIRS = [
  { id: 'N', label: 'N 北 (REF1主向)', dx: 0, dz: -1 },
  { id: 'NE', label: 'NE 东北', dx: 0.707, dz: -0.707 },
  { id: 'E', label: 'E 东', dx: 1, dz: 0 },
  { id: 'SE', label: 'SE 东南', dx: 0.707, dz: 0.707 },
  { id: 'S', label: 'S 南 (原反馈方向)', dx: 0, dz: 1 },
  { id: 'SW', label: 'SW 西南', dx: -0.707, dz: 0.707 },
  { id: 'W', label: 'W 西', dx: -1, dz: 0 },
  { id: 'NW', label: 'NW 西北', dx: -0.707, dz: -0.707 },
];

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

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => Boolean(window.__seer?.isReady), { timeout: 60000 });

  // Hide HUD for clean scene inspection
  await page.evaluate(() => {
    document.getElementById('ocean-star-hud').style.display = 'none';
  });

  // Sanity-check blank-background detector on user's original phone feedback screenshot!
  const feedbackPath = path.join(ROOT, 'docs/reference/oceanstar/feedback/2026-12-06-phone-1342-horizon.jpg');
  let feedbackBlank = null;
  if (existsSync(feedbackPath)) {
    feedbackBlank = await measureBlankBackgroundRatio(page, readFileSync(feedbackPath), 'image/jpeg');
  }

  // 1) Shoot all 8 compass directions from expanded lagoon vantage point (0.25, 2.75, 6.0)
  const dirResults = [];
  const dirPngB64s = [];
  let maxCalls = 0;
  let maxTris = 0;

  for (const dir of COMPASS_DIRS) {
    await page.evaluate(
      ({ dx, dz }) => {
        const cx = 0.25;
        const cy = 2.75;
        const cz = 6.0;
        window.__seer.oceanStar.setCamera([cx, cy, cz], [cx + dx * 32, cy + 0.35, cz + dz * 32], 46, false);
      },
      { dx: dir.dx, dz: dir.dz },
    );
    await waitFrames(page, 3);
    const rt = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());
    const png = await page.screenshot({ timeout: 120000 });
    writeFileSync(path.join(SHOTS_DIR, `world-dir-${dir.id}.png`), png);

    const blank = await measureBlankBackgroundRatio(page, png);
    const calls = rt.renderInfo?.calls ?? 0;
    const tris = rt.renderInfo?.triangles ?? 0;
    if (calls > maxCalls) maxCalls = calls;
    if (tris > maxTris) maxTris = tris;

    dirResults.push({
      dir: dir.id,
      label: dir.label,
      blankPct: blank.blankPct,
      lumaStd: blank.lumaStd,
      calls,
      tris,
      passBlank: blank.blankRatio <= 0.15 && blank.lumaStd >= 14,
      passBudget: calls <= 400 && tris <= 1500000,
    });
    dirPngB64s.push({ id: dir.id, label: dir.label, blankPct: blank.blankPct, b64: png.toString('base64') });
  }

  // Build 4x2 labeled 8-direction contact sheet (1920x540 -> 480x270 per tile)
  const gridB64 = await page.evaluate(async (tiles) => {
    const tw = 480;
    const th = 270;
    const c = document.createElement('canvas');
    c.width = tw * 4;
    c.height = th * 2;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#071b3c';
    ctx.fillRect(0, 0, c.width, c.height);

    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = `data:image/png;base64,${t.b64}`;
      });
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = col * tw;
      const y = row * th;
      ctx.drawImage(img, x, y, tw, th);

      const badge = `${t.label} · 空白 ${t.blankPct.toFixed(1)}%`;
      ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
      const bw = ctx.measureText(badge).width + 18;
      ctx.fillStyle = 'rgba(8, 28, 64, 0.80)';
      ctx.fillRect(x + 8, y + 8, bw, 24);
      ctx.fillStyle = '#e8fbff';
      ctx.fillText(badge, x + 17, y + 25);
    }
    ctx.strokeStyle = 'rgba(200, 244, 255, 0.7)';
    ctx.lineWidth = 2;
    for (let k = 1; k < 4; k++) {
      ctx.beginPath();
      ctx.moveTo(k * tw, 0);
      ctx.lineTo(k * tw, th * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, th);
    ctx.lineTo(tw * 4, th);
    ctx.stroke();

    return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
  }, dirPngB64s);
  writeFileSync(path.join(SHOTS_DIR, 'world-8dir-horizon.png'), Buffer.from(gridB64, 'base64'));

  // 2) Capture REF5 | REF6 | OS-WORLD hero side-by-side comparison + South vista comparison
  await page.evaluate(() => window.__seer.oceanStar.applyPreset('ref4-hero'));
  await waitFrames(page, 3);
  const heroPng = await page.screenshot({ timeout: 120000 });
  const cmp = await compareWithRef1(page, heroPng, {
    makeSideBySide: true,
    labelRight: 'OS-WORLD (Expanded 360°)',
  });
  if (cmp.cmpBase64) {
    writeFileSync(path.join(SHOTS_DIR, 'world-ref5-ref6-cmp.png'), Buffer.from(cmp.cmpBase64, 'base64'));
  }

  // Also create a 3-panel REF5 | REF6 | OS-WORLD South Vista comparison
  const southPngB64 = dirPngB64s.find((d) => d.id === 'S').b64;
  const southCmpB64 = await page.evaluate(
    async ({ ref5B64, ref6B64, southB64 }) => {
      const loadImg = (src) =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = src;
        });
      const [r5, r6, sImg] = await Promise.all([
        loadImg(`data:image/jpeg;base64,${ref5B64}`),
        loadImg(`data:image/jpeg;base64,${ref6B64}`),
        loadImg(`data:image/png;base64,${southB64}`),
      ]);
      const pw = 960;
      const ph = 540;
      const c = document.createElement('canvas');
      c.width = pw * 3;
      c.height = ph;
      const ctx = c.getContext('2d');
      ctx.drawImage(r5, 0, 0, pw, ph);
      ctx.drawImage(r6, pw, 0, pw, ph);
      ctx.drawImage(sImg, pw * 2, 0, pw, ph);
      ctx.fillStyle = 'rgba(220, 248, 255, 0.88)';
      ctx.fillRect(pw - 2, 0, 4, ph);
      ctx.fillRect(pw * 2 - 2, 0, 4, ph);
      const drawBadge = (x, text) => {
        ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = 'rgba(10, 32, 68, 0.78)';
        ctx.fillRect(x, 12, tw + 22, 30);
        ctx.fillStyle = '#e8fbff';
        ctx.fillText(text, x + 11, 33);
      };
      drawBadge(14, 'REF5 (Underwater Lite)');
      drawBadge(pw + 14, 'REF6 (Underwater Clear)');
      drawBadge(pw * 2 + 14, 'OS-WORLD South Expanded Vista');
      return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
    },
    {
      ref5B64: readFileSync(REF5_PATH).toString('base64'),
      ref6B64: readFileSync(REF6_PATH).toString('base64'),
      southB64: southPngB64,
    },
  );
  writeFileSync(path.join(SHOTS_DIR, 'world-south-ref5-ref6-cmp.png'), Buffer.from(southCmpB64, 'base64'));

  // 3) Proximity-LOD proof: far silhouette vs close real 3D geometry of `pl-south-arch`
  await page.evaluate(() => {
    window.__seer.oceanStar.setCamera([0.5, 2.8, 1.5], [0.5, 3.2, 31.5], 40, false);
  });
  await waitFrames(page, 3);
  const farRt = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());
  const farArchMode = farRt.worldExpansion.proximityLod.landmarks.find((l) => l.id === 'pl-south-arch');
  const farArchPng = await page.screenshot({ timeout: 120000 });

  await page.evaluate(() => {
    window.__seer.oceanStar.teleportTo(0.5, 22.5, 0);
    window.__seer.oceanStar.setCamera([0.5, 2.4, 21.0], [0.5, 3.0, 31.5], 46, true);
  });
  await waitFrames(page, 3);
  const nearRt = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());
  const nearArchMode = nearRt.worldExpansion.proximityLod.landmarks.find((l) => l.id === 'pl-south-arch');
  const nearArchPng = await page.screenshot({ timeout: 120000 });

  const proxCmpB64 = await page.evaluate(
    async ({ farB64, nearB64, farDist, nearDist }) => {
      const loadImg = (src) =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = src;
        });
      const [fImg, nImg] = await Promise.all([
        loadImg(`data:image/png;base64,${farB64}`),
        loadImg(`data:image/png;base64,${nearB64}`),
      ]);
      const pw = 960;
      const ph = 540;
      const c = document.createElement('canvas');
      c.width = pw * 2;
      c.height = ph;
      const ctx = c.getContext('2d');
      ctx.drawImage(fImg, 0, 0, pw, ph);
      ctx.drawImage(nImg, pw, 0, pw, ph);
      ctx.fillStyle = 'rgba(220, 248, 255, 0.88)';
      ctx.fillRect(pw - 2, 0, 4, ph);
      const drawBadge = (x, text) => {
        ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = 'rgba(10, 32, 68, 0.82)';
        ctx.fillRect(x, 12, tw + 22, 30);
        ctx.fillStyle = '#e8fbff';
        ctx.fillText(text, x + 11, 33);
      };
      drawBadge(14, `FAR (${farDist}m): 3D Fogged Silhouette LOD`);
      drawBadge(pw + 14, `NEAR (${nearDist}m): Real 3D GLB Geometry`);
      return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
    },
    {
      farB64: farArchPng.toString('base64'),
      nearB64: nearArchPng.toString('base64'),
      farDist: farArchMode?.distM,
      nearDist: nearArchMode?.distM,
    },
  );
  writeFileSync(path.join(SHOTS_DIR, 'world-proximity-lod-cmp.png'), Buffer.from(proxCmpB64, 'base64'));

  console.log(
    JSON.stringify(
      {
        feedbackPhoneBlankPct: feedbackBlank?.blankPct ?? null,
        walkableAreaM2: nearRt.worldExpansion.walkableAreaM2,
        expansionRatio: nearRt.worldExpansion.expansionRatio,
        terrainChunks: nearRt.worldExpansion.terrainChunks,
        tiers: nearRt.worldExpansion.tiers,
        horizon360: nearRt.worldExpansion.horizon360,
        godRays360Count: nearRt.worldExpansion.godRays360Count,
        proximityLodProof: { far: farArchMode, near: nearArchMode },
        maxCallsAcross8Dirs: maxCalls,
        maxTrisAcross8Dirs: maxTris,
        directions: dirResults,
        ref1Metrics: {
          satRatio: cmp.satRatio,
          satPass: cmp.satPass,
          huePass: cmp.huePass,
          avgHueDeltaDeg: cmp.avgHueDeltaDeg,
          maxHueDeltaDeg: cmp.maxHueDeltaDeg,
        },
      },
      null,
      2,
    ),
  );

  for (const d of dirResults) {
    assert.ok(d.passBlank, `Direction ${d.dir} blank background ${d.blankPct}% > 15%`);
    assert.ok(d.passBudget, `Direction ${d.dir} exceeded budget: calls=${d.calls}, tris=${d.tris}`);
  }
  assert.equal(farArchMode?.mode, 'far-silhouette', 'pl-south-arch should be far-silhouette from afar');
  assert.equal(nearArchMode?.mode, 'near-real', 'pl-south-arch should switch to near-real when approached');
} finally {
  await browser.close().catch(() => {});
  cleanup();
}
process.exit(0);
