// Look-metrics & visual regression gate for Ocean Star · Coral Shoal ONLY.
// Opens the built app directly in Ocean Star, verifies hero model (`source === 'express'`),
// all 20 compressed GLBs, luminance stats (bright sunlit REF1 coastal band), and writes
// landscape (844x390) + portrait (390x844) screenshots (with hero & standalone HUD) to
// both e2e/shots/ and docs/reference/oceanstar/shots/.
//
// Usage: node scripts/measure-look.mjs
//   SEER_FAST=1  shoots landscape only (quicker iteration)
//   SEER_URL=http://127.0.0.1:3029/seer/  measure a running server instead of spawning ./dist
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const E2E_SHOTS = path.join(ROOT, 'e2e/shots');
const DOC_SHOTS = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(E2E_SHOTS, { recursive: true });
mkdirSync(DOC_SHOTS, { recursive: true });

const LAUNCH_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--no-sandbox',
];

// Sunlit cel-shaded coastal luminance gate (REF1 palette: bright sky, warm sand, saturated corals)
const THRESH = {
  meanMin: 115,
  meanMax: 215,
  darkFrac: 0.05,
  p95: 180,
};

// ── Private preview server over ./dist ──────────────────────────────────────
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

async function open(width, height, errors) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await ensureServer();
    const browser = await launchChromium();
    try {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
      page.on('pageerror', (e) => errors.push(String(e)));
      const t0 = Date.now();
      await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
      let readyMs = -1;
      for (let i = 0; i < 120; i++) {
        const active = await page
          .evaluate(() => (window.__frames ?? 0) >= 1 && Boolean(window.__seer?.oceanStar?.active))
          .catch(() => false);
        if (active) {
          readyMs = Date.now() - t0;
          break;
        }
        await page.waitForTimeout(50);
      }
      if (readyMs < 0) throw new Error('frames never advanced');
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
  for (let i = 0; i < 120; i++) {
    await page.waitForTimeout(150);
    if ((await page.evaluate(() => window.__frames ?? 0)) - start >= n) return;
  }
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
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        luma[y * width + x] = l;
        sum += l;
        if (y < topRows) topSum += l;
        if (l < 10) dark++;
      }
    }
    luma.sort();
    return {
      mean: sum / n,
      top30: topSum / (topRows * width),
      darkFrac: dark / n,
      p95: luma[Math.floor(0.95 * (n - 1))],
    };
  }, png.toString('base64'));
}

function report(label, s, gate = true) {
  const checks = [
    ['mean', s.mean, `${THRESH.meanMin}..${THRESH.meanMax}`, s.mean >= THRESH.meanMin && s.mean <= THRESH.meanMax],
    ['top30', s.top30, 'info', true],
    ['p95', s.p95, `>= ${THRESH.p95}`, s.p95 >= THRESH.p95],
    ['darkFrac', s.darkFrac, `<= ${THRESH.darkFrac}`, s.darkFrac <= THRESH.darkFrac],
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

async function runViewport(w, h, gate, shotBase) {
  const s = await open(w, h, errors);
  if (!s) {
    console.error(`FAIL — ${w}x${h} page never rendered frames`);
    return false;
  }
  const { browser, page, readyMs } = s;
  let viewOk = true;
  try {
    const [heroSrc, assets] = await page.evaluate(async () => {
      const hero = await window.__seer.robotView.ready;
      const sum = await window.__seer.oceanStar.waitAssetsReady();
      return [hero, sum];
    });
    await waitFrames(page, 6);

    const runtime = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());
    if (heroSrc !== 'express') {
      console.log(`FAIL  hero source expected 'express', got '${heroSrc}'`);
      viewOk = false;
    }
    if (assets.loaded !== 20 || assets.fallback !== 0) {
      console.log(`FAIL  GLBs loaded=${assets.loaded}/${assets.expected} fallback=${assets.fallback}`);
      viewOk = false;
    }
    if (gate && readyMs > 3000) {
      console.log(`FAIL  cold start ${readyMs}ms > 3000ms`);
      viewOk = false;
    }

    const png = await page.screenshot({ timeout: 120000 });
    writeFileSync(path.join(E2E_SHOTS, `${shotBase}.png`), png);
    writeFileSync(path.join(DOC_SHOTS, `${shotBase}.png`), png);

    const st = await stats(page, png);
    const lumaPass = report(`ocean-star ${w}x${h}${gate ? '' : ' (info)'}`, st, gate);
    if (gate && !lumaPass) viewOk = false;
    console.log(
      `info  ready=${readyMs}ms  hero=${heroSrc}  glbs=${assets.loaded}/${assets.expected}  calls=${runtime.renderInfo?.calls ?? '?'}  tris=${runtime.renderInfo?.triangles ?? '?'}`,
    );
  } finally {
    await browser.close().catch(() => {});
  }
  return viewOk;
}

const VIEWS = process.env.SEER_FAST
  ? [[844, 390, true, 'ocean-star-landscape-844x390']]
  : [
      [844, 390, true, 'ocean-star-landscape-844x390'],
      [390, 844, false, 'ocean-star-portrait-390x844'],
    ];

for (const [w, h, gate, shotBase] of VIEWS) {
  let viewOk = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      viewOk = await runViewport(w, h, gate, shotBase);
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
console.log(`shots: docs/reference/oceanstar/shots/ocean-star-{landscape-844x390,portrait-390x844}.png`);
console.log(ok ? 'LOOK OK' : 'LOOK FAILED');
cleanup();
process.exit(ok ? 0 : 1);
