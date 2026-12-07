// Captures 1280x720 (ref4-hero) & 844x390 (landscape) shots + A38 metrics
// (meanLuma, darkFrac, foreground/midground/background luma hierarchy, median saturation,
// 5-region hues vs REF6) and optional BEFORE | AFTER side-by-side comparison PNGs.
//
// Usage:
//   STAGE=0-baseline node scripts/shoot-os-post.mjs
//   STAGE=1-values COMPARE_WITH=os-post-0-baseline.png LABEL_LEFT="Before (Baseline)" LABEL_RIGHT="After ② 明暗层次" CMP_OUT=os-post-cmp-values.png node scripts/shoot-os-post.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareWithRef1 } from './ref1-metrics.mjs';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(SHOTS_DIR, { recursive: true });

if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
  console.error('dist/ missing — run npm run build first');
  process.exit(1);
}

const stage = process.env.STAGE || 'current';
const compareWith = process.env.COMPARE_WITH || '';
const cmpOut = process.env.CMP_OUT || '';
const labelLeft = process.env.LABEL_LEFT || 'Before';
const labelRight = process.env.LABEL_RIGHT || `After (${stage})`;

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

async function analyzeLumaAndTiers(page, pngBuffer) {
  return page.evaluate(async (b64) => {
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
    const n = W * H;
    const luma = new Float32Array(n);

    let sum = 0;
    let dark = 0;
    let bgSum = 0;
    let bgCnt = 0;
    let midSum = 0;
    let midCnt = 0;
    let fgBandSum = 0;
    let fgBandCnt = 0;
    let fgFrameSum = 0;
    let fgFrameCnt = 0;

    for (let y = 0; y < H; y++) {
      const ny = y / H;
      for (let x = 0; x < W; x++) {
        const nx = x / W;
        const i = (y * W + x) * 4;
        const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        luma[y * W + x] = l;
        sum += l;
        if (l < 10) dark++;

        if (ny < 0.28) {
          bgSum += l;
          bgCnt++;
        } else if (ny >= 0.28 && ny < 0.68 && nx >= 0.15 && nx <= 0.85) {
          midSum += l;
          midCnt++;
        }

        if (ny >= 0.76) {
          fgBandSum += l;
          fgBandCnt++;
        }
        if (ny >= 0.78 || (ny >= 0.55 && (nx < 0.20 || nx > 0.80))) {
          fgFrameSum += l;
          fgFrameCnt++;
        }
      }
    }
    luma.sort();
    const bgLuma = bgSum / Math.max(1, bgCnt);
    const midLuma = midSum / Math.max(1, midCnt);
    const fgBandLuma = fgBandSum / Math.max(1, fgBandCnt);
    const fgFrameLuma = fgFrameSum / Math.max(1, fgFrameCnt);
    const fgBandDropPct = ((midLuma - fgBandLuma) / Math.max(1e-3, midLuma)) * 100;
    const fgFrameDropPct = ((midLuma - fgFrameLuma) / Math.max(1e-3, midLuma)) * 100;

    return {
      width: W,
      height: H,
      meanLuma: Number((sum / n).toFixed(2)),
      darkFrac: Number((dark / n).toFixed(4)),
      p05: Number(luma[Math.floor(0.05 * (n - 1))].toFixed(1)),
      p50: Number(luma[Math.floor(0.50 * (n - 1))].toFixed(1)),
      p95: Number(luma[Math.floor(0.95 * (n - 1))].toFixed(1)),
      bgLuma: Number(bgLuma.toFixed(2)),
      midLuma: Number(midLuma.toFixed(2)),
      fgBandLuma: Number(fgBandLuma.toFixed(2)),
      fgFrameLuma: Number(fgFrameLuma.toFixed(2)),
      fgBandDropPct: Number(fgBandDropPct.toFixed(2)),
      fgFrameDropPct: Number(fgFrameDropPct.toFixed(2)),
    };
  }, pngBuffer.toString('base64'));
}

async function buildBeforeAfterComposite(page, leftPng, rightPng, leftLabel, rightLabel) {
  return page.evaluate(
    async ({ leftB64, rightB64, leftLabel, rightLabel }) => {
      const load = (b64) =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = `data:image/png;base64,${b64}`;
        });
      const [lImg, rImg] = await Promise.all([load(leftB64), load(rightB64)]);
      const pw = 960;
      const ph = 540;
      const c = document.createElement('canvas');
      c.width = pw * 2;
      c.height = ph;
      const ctx = c.getContext('2d');
      ctx.drawImage(lImg, 0, 0, pw, ph);
      ctx.drawImage(rImg, pw, 0, pw, ph);
      ctx.fillStyle = 'rgba(225, 248, 255, 0.92)';
      ctx.fillRect(pw - 2, 0, 4, ph);

      const drawBadge = (x, text) => {
        ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = 'rgba(8, 20, 46, 0.80)';
        ctx.fillRect(x, 14, tw + 24, 34);
        ctx.fillStyle = '#edfaff';
        ctx.fillText(text, x + 12, 38);
      };
      drawBadge(16, leftLabel);
      drawBadge(pw + 16, rightLabel);
      return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
    },
    {
      leftB64: leftPng.toString('base64'),
      rightB64: rightPng.toString('base64'),
      leftLabel,
      rightLabel,
    },
  );
}

const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => Boolean(window.__seer?.isReady), { timeout: 60000 });

  // 1) 1280x720 ref4-hero (HUD hidden for pure visual & metric comparison)
  await page.evaluate(() => {
    window.__seer.oceanStar.applyPreset('ref4-hero');
    const hud = document.getElementById('ocean-star-hud');
    if (hud) hud.style.display = 'none';
  });
  await waitFrames(page, 3);
  const heroPng = await page.screenshot({ timeout: 120000 });
  const heroOutName = `os-post-${stage}-1280x720.png`;
  writeFileSync(path.join(SHOTS_DIR, heroOutName), heroPng);

  const heroLuma = await analyzeLumaAndTiers(page, heroPng);
  const refCmp = await compareWithRef1(page, heroPng, { makeSideBySide: false });
  const rt = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());

  if (compareWith && cmpOut) {
    const leftPath = path.join(SHOTS_DIR, compareWith);
    if (existsSync(leftPath)) {
      const leftPng = readFileSync(leftPath);
      const b64 = await buildBeforeAfterComposite(page, leftPng, heroPng, labelLeft, labelRight);
      writeFileSync(path.join(SHOTS_DIR, cmpOut), Buffer.from(b64, 'base64'));
    }
  }

  // 2) Also check playable 844x390 landscape darkFrac & meanLuma
  await page.evaluate(() => {
    const hud = document.getElementById('ocean-star-hud');
    if (hud) hud.style.display = '';
    window.__seer.oceanStar.clearCamera();
  });
  await page.setViewportSize({ width: 844, height: 390 });
  await waitFrames(page, 3);
  const landPng = await page.screenshot({ timeout: 120000 });
  const landLuma = await analyzeLumaAndTiers(page, landPng);

  // 3) Check quality tier switching (high -> medium -> low -> high)
  const tierResults = [];
  for (const tier of ['high', 'medium', 'low', 'high']) {
    const status = await page.evaluate((t) => window.__seer.setQuality(t), tier);
    await waitFrames(page, 2);
    tierResults.push(status);
  }

  const summary = {
    stage,
    heroShot: heroOutName,
    cmpShot: cmpOut || null,
    hero1280x720: heroLuma,
    landscape844x390: {
      meanLuma: landLuma.meanLuma,
      darkFrac: landLuma.darkFrac,
      p95: landLuma.p95,
      bgLuma: landLuma.bgLuma,
      midLuma: landLuma.midLuma,
      fgBandLuma: landLuma.fgBandLuma,
      fgBandDropPct: landLuma.fgBandDropPct,
    },
    refColorimetry: {
      shotMedianSat: refCmp.shotMedianSat,
      refMedianSat: refCmp.refMedianSat,
      satRatio: refCmp.satRatio,
      satPass: refCmp.satPass,
      avgHueDeltaDeg: refCmp.avgHueDeltaDeg,
      maxHueDeltaDeg: refCmp.maxHueDeltaDeg,
      huePass: refCmp.huePass,
      regions: Object.fromEntries(
        Object.entries(refCmp.regions).map(([k, v]) => [
          k,
          { shotHue: v.shotHue, refHue: v.refHue, delta: v.hueDeltaDeg, pass: v.pass },
        ]),
      ),
    },
    renderInfo: rt.renderInfo,
    postProcess: rt.postProcess,
    tierResults,
    errors,
  };
  writeFileSync(path.join(SHOTS_DIR, `os-post-${stage}-metrics.json`), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await browser.close().catch(() => {});
  cleanup();
}

if (errors.length) process.exit(1);
process.exit(0);
