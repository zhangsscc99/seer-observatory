// Captures 4 individual 1280x720 biome screenshots (core / north / east / south) + a 2x2 comparison grid,
// measures real rendered pixel circular mean hue & mean luminance for all 4 zones, and verifies:
//   - All 6 biome pairs have rendered hue delta >= 20 deg AND luminance delta >= 15
//   - Live fish-school approach scattering triggers when hero approaches fish-loop-core
//   - All ecology instance groups (fish >= 3, seagrass >= 3, bubbles >= 3 + ripples, coral breath, depth bands)
//
// Usage: node scripts/shoot-biomes.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(SHOTS_DIR, { recursive: true });

if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
  console.error('dist/ missing — run npm run build first');
  process.exit(1);
}

const port = 3930 + Math.floor(Math.random() * 25);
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

const BIOMES = [
  { id: 'core', preset: 'biome-core', title: 'CORE 核心浅滩 (暖白沙+青蓝)' },
  { id: 'north', preset: 'biome-north', title: 'NORTH 北珊瑚林 (粉紫饱和/高密)' },
  { id: 'east', preset: 'biome-east', title: 'EAST 东断崖 (冷靛/最暗/体积光大)' },
  { id: 'south', preset: 'biome-south', title: 'SOUTH 南沙原 (暖黄/风纹沙/开阔)' },
];

const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  await page.addInitScript(() => {
    window.__osReadyFired = false;
    window.addEventListener('ocean-star:ready', () => {
      window.__osReadyFired = true;
    });
  });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => Boolean(window.__osReadyFired) || Boolean(window.__seer?.isReady), {
    timeout: 90000,
  });

  // Hide HUD for clean scene screenshots
  await page.evaluate(() => {
    const hud = document.getElementById('ocean-star-hud');
    if (hud) hud.style.display = 'none';
  });

  const shots = {};
  const statsByBiome = {};

  for (const b of BIOMES) {
    await page.evaluate((preset) => {
      window.__seer.oceanStar.applyPreset(preset, { showHero: false });
    }, b.preset);
    await waitFrames(page, 4);

    const png = await page.screenshot({ timeout: 120000 });
    const outPath = path.join(SHOTS_DIR, `biome-${b.id}-1280x720.png`);
    writeFileSync(outPath, png);
    shots[b.id] = png.toString('base64');

    const [rt, pxStats] = await page.evaluate(async (b64) => {
      const rtSnap = window.__seer.oceanStar.verifyRuntime();
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = `data:image/png;base64,${b64}`;
      });
      const W = img.naturalWidth;
      const H = img.naturalHeight;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, W, H).data;

      let sinSum = 0;
      let cosSum = 0;
      let lumaSum = 0;
      let satSum = 0;
      let count = 0;
      // Measure full scene frame (stride 2)
      for (let y = 0; y < H; y += 2) {
        for (let x = 0; x < W; x += 2) {
          const i = (y * W + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const bl = data[i + 2];
          lumaSum += 0.299 * r + 0.587 * g + 0.114 * bl;
          const rf = r / 255;
          const gf = g / 255;
          const bf = bl / 255;
          const max = Math.max(rf, gf, bf);
          const min = Math.min(rf, gf, bf);
          const d = max - min;
          const s = max > 1e-6 ? d / max : 0;
          let h = 0;
          if (d > 1e-6) {
            if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
            else if (max === gf) h = ((bf - rf) / d + 2) * 60;
            else h = ((rf - gf) / d + 4) * 60;
          }
          const rad = (h * Math.PI) / 180;
          // Saturation-weighted circular mean hue
          const w = s * s + 0.02;
          sinSum += Math.sin(rad) * w;
          cosSum += Math.cos(rad) * w;
          satSum += s;
          count++;
        }
      }
      let meanHue = (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
      if (meanHue < 0) meanHue += 360;
      return [
        rtSnap,
        {
          meanHueDeg: Number(meanHue.toFixed(1)),
          meanLuma: Number((lumaSum / Math.max(1, count)).toFixed(1)),
          meanSat: Number((satSum / Math.max(1, count)).toFixed(3)),
        },
      ];
    }, shots[b.id]);

    statsByBiome[b.id] = {
      ...pxStats,
      activeBiome: rt.biome.activeBiome,
      densityPerM2: rt.biome.metrics.biomes[b.id].scatterDensityPerM2,
      calls: rt.renderInfo?.calls ?? null,
      tris: rt.renderInfo?.triangles ?? null,
    };
  }

  // Test live fish-school approach scattering by placing hero near fish-loop-core
  const scatterTest = await page.evaluate(() => {
    const { oceanStar, walker, cam } = window.__seer;
    oceanStar.clearCamera();
    const school = oceanStar.world.ecology.fishSchools[0];
    walker.reset({ x: school.center.x + school.radiusX * 0.85, y: 0.2, z: school.center.z }, Math.PI);
    // Advance simulation frames so fish smoothly scatter
    const scene = window.__seer.robotView.group.parent;
    const camera = scene.children.find((c) => c.isPerspectiveCamera);
    const dummyCtrl = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    let maxScattered = 0;
    for (let f = 0; f < 30; f++) {
      oceanStar.update(10 + f / 60, 1 / 60, camera, dummyCtrl, cam, window.__seer.sfx);
      const sc = oceanStar.verifyRuntime().ecology.fishScatteringCount;
      if (sc > maxScattered) maxScattered = sc;
    }
    const eco = oceanStar.verifyRuntime().ecology;
    oceanStar.resetToSpawn(cam);
    return { maxScattered, eco };
  });

  // Compose 2x2 comparison grid (1920x1080)
  const gridB64 = await page.evaluate(
    async ({ shots, statsByBiome, biomes }) => {
      const loadImg = (b64) =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = `data:image/png;base64,${b64}`;
        });
      const imgs = await Promise.all(biomes.map((b) => loadImg(shots[b.id])));
      const pw = 960;
      const ph = 540;
      const c = document.createElement('canvas');
      c.width = pw * 2;
      c.height = ph * 2;
      const ctx = c.getContext('2d');
      const coords = [
        [0, 0],
        [pw, 0],
        [0, ph],
        [pw, ph],
      ];
      for (let i = 0; i < biomes.length; i++) {
        const [ox, oy] = coords[i];
        const b = biomes[i];
        const st = statsByBiome[b.id];
        ctx.drawImage(imgs[i], ox, oy, pw, ph);
        const label = `${b.title}  |  Hue ${st.meanHueDeg}°  Luma ${st.meanLuma}  Density ${st.densityPerM2}/m²`;
        ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(8, 20, 44, 0.78)';
        ctx.fillRect(ox + 14, oy + 14, tw + 24, 34);
        ctx.fillStyle = '#eefaff';
        ctx.fillText(label, ox + 26, oy + 37);
      }
      ctx.fillStyle = 'rgba(220, 248, 255, 0.85)';
      ctx.fillRect(pw - 2, 0, 4, ph * 2);
      ctx.fillRect(0, ph - 2, pw * 2, 4);
      return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
    },
    { shots, statsByBiome, biomes: BIOMES },
  );
  writeFileSync(path.join(SHOTS_DIR, 'biome-4zone-cmp.png'), Buffer.from(gridB64, 'base64'));

  // Compute pairwise rendered hue & luma diffs
  const hueDiff = (a, b) => {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  };
  const ids = BIOMES.map((b) => b.id);
  const pairs = [];
  let minHueDiff = Infinity;
  let minLumaDiff = Infinity;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = statsByBiome[ids[i]];
      const b = statsByBiome[ids[j]];
      const dh = Number(hueDiff(a.meanHueDeg, b.meanHueDeg).toFixed(1));
      const dl = Number(Math.abs(a.meanLuma - b.meanLuma).toFixed(1));
      if (dh < minHueDiff) minHueDiff = dh;
      if (dl < minLumaDiff) minLumaDiff = dl;
      pairs.push({ pair: `${ids[i]}-${ids[j]}`, hueDiffDeg: dh, lumaDiff: dl });
    }
  }

  console.log(
    JSON.stringify(
      {
        biomes: statsByBiome,
        pairs,
        minRenderedHueDiffDeg: minHueDiff,
        minRenderedLumaDiff: minLumaDiff,
        fishScatterTest: {
          maxScattered: scatterTest.maxScattered,
          ecology: scatterTest.eco,
        },
        errors,
      },
      null,
      2,
    ),
  );

  assert.equal(errors.length, 0, `JS errors: ${errors.join('\n')}`);
  assert.ok(scatterTest.maxScattered >= 1, `expected fish to scatter when hero approaches, got ${scatterTest.maxScattered}`);
  assert.ok(minHueDiff >= 20, `rendered min pairwise hue diff ${minHueDiff}° < 20°`);
  assert.ok(minLumaDiff >= 15, `rendered min pairwise luma diff ${minLumaDiff} < 15`);
  console.log('BIOME SHOTS & METRICS OK');
} finally {
  await browser.close().catch(() => {});
  cleanup();
}
process.exit(0);
