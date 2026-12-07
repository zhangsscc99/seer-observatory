// Capture before/after screenshots (1280x720 & 390x844) and live telemetry for A38:
//   stage=baseline | life | reflect | camera
// Also builds side-by-side comparison PNGs when `--cmp <beforeStage> <afterStage> <outName>` is given.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(SHOTS_DIR, { recursive: true });

const LAUNCH_ARGS =
  process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
    ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];

const args = process.argv.slice(2);
const cmpIdx = args.indexOf('--cmp');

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

if (cmpIdx >= 0) {
  const beforeFile = args[cmpIdx + 1];
  const afterFile = args[cmpIdx + 2];
  const outFile = args[cmpIdx + 3];
  const beforeLabel = args[cmpIdx + 4] || 'BEFORE';
  const afterLabel = args[cmpIdx + 5] || 'AFTER';

  const b64A = readFileSync(path.join(SHOTS_DIR, beforeFile)).toString('base64');
  const b64B = readFileSync(path.join(SHOTS_DIR, afterFile)).toString('base64');
  const browser = await launchChromium();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const outB64 = await page.evaluate(
      async ({ b64A, b64B, beforeLabel, afterLabel }) => {
        const load = (b64) =>
          new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = rej;
            img.src = `data:image/png;base64,${b64}`;
          });
        const [imgA, imgB] = await Promise.all([load(b64A), load(b64B)]);
        const gap = 6;
        const w = imgA.naturalWidth;
        const h = imgA.naturalHeight;
        const c = document.createElement('canvas');
        c.width = w * 2 + gap;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#071b38';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(imgA, 0, 0, w, h);
        ctx.drawImage(imgB, w + gap, 0, w, h);
        ctx.fillStyle = 'rgba(220, 248, 255, 0.9)';
        ctx.fillRect(w, 0, gap, h);
        const badge = (x, text) => {
          ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
          const tw = ctx.measureText(text).width;
          ctx.fillStyle = 'rgba(8, 26, 56, 0.80)';
          ctx.fillRect(x, 12, tw + 24, 32);
          ctx.fillStyle = '#eefbff';
          ctx.fillText(text, x + 12, 34);
        };
        badge(12, beforeLabel);
        badge(w + gap + 12, afterLabel);
        return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
      },
      { b64A, b64B, beforeLabel, afterLabel },
    );
    writeFileSync(path.join(SHOTS_DIR, outFile), Buffer.from(outB64, 'base64'));
    console.log(`wrote ${path.join('docs/reference/oceanstar/shots', outFile)}`);
  } finally {
    await browser.close().catch(() => {});
  }
  process.exit(0);
}

const stage = args[0] || 'baseline';
const hideHud = args.includes('--no-hud');

if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
  console.error('dist/ missing, run npm run build first');
  process.exit(1);
}

const port = 3940 + Math.floor(Math.random() * 50);
const server = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
  env: { ...process.env, PORT: String(port), SEER_DIST: path.join(ROOT, 'dist') },
  stdio: ['ignore', 'ignore', 'pipe'],
});
const cleanup = () => {
  try {
    server.kill();
  } catch {}
};
process.on('exit', cleanup);

for (let i = 0; i < 40; i++) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    if (res.ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 150));
}

const URL = `http://127.0.0.1:${port}/seer/?scene=ocean-star`;

const waitFrames = async (page, n) => {
  const start = await page.evaluate(() => window.__frames ?? 0);
  await page.waitForFunction((target) => (window.__frames ?? 0) >= target, start + n, { timeout: 60000 });
};

async function shootViewport(width, height, tag) {
  const browser = await launchChromium();
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        console.error(`[browser ${msg.type()}] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => console.error(`[pageerror] ${err}`));
    await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
    await page.waitForFunction(() => Boolean(window.__seer?.isReady), undefined, { timeout: 120000 });
    await waitFrames(page, 4);
    if (hideHud) {
      await page.evaluate(() => {
        const hud = document.getElementById('ocean-star-hud');
        if (hud) hud.style.display = 'none';
      });
      await waitFrames(page, 2);
    }

    const metrics = await page.evaluate(() => {
      const os = window.__seer.oceanStar;
      const rt = os.verifyRuntime();
      const cam = window.__seer.camera;
      const diag = os.getCameraDiagnostics?.() ?? null;
      const reflPix = os.measureWaterReflectionPixels?.() ?? null;
      const framing = os.measureForegroundFraming?.() ?? null;
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        calls: rt.renderInfo?.calls ?? null,
        tris: rt.renderInfo?.triangles ?? null,
        fishCount: rt.ecology?.fishCount ?? rt.underwater?.fishCount ?? 0,
        fishSchoolGroups: rt.ecology?.fishSchoolGroups ?? 0,
        fishDepthLayers: rt.ecology?.fishDepthLayers ?? 1,
        smallFishCount: rt.ecology?.smallFishCount ?? 0,
        jellyfishCount: rt.ecology?.jellyfishCount ?? 0,
        algaeRibbonCount: rt.ecology?.algaeRibbonCount ?? 0,
        seagrassBandGroups: rt.ecology?.seagrassBandGroups ?? 0,
        seagrassZones: rt.ecology?.seagrassZones ?? 0,
        bubbleCount: rt.underwater?.bubbleCount ?? 0,
        moteCount: rt.underwater?.moteCount ?? 0,
        particleTotal:
          (rt.underwater?.bubbleCount ?? 0) +
          (rt.underwater?.moteCount ?? 0) +
          (rt.ecology?.algaeRibbonCount ?? 0) +
          (rt.ecology?.jellyfishCount ?? 0),
        camPos: {
          x: Number(cam.position.x.toFixed(3)),
          y: Number(cam.position.y.toFixed(3)),
          z: Number(cam.position.z.toFixed(3)),
        },
        camFov: Number(cam.fov.toFixed(2)),
        heroScreenHeightFrac: rt.camera?.heroScreenHeightFraction ?? null,
        camDiag: diag,
        waterReflection: rt.underwater?.waterReflection ?? null,
        reflectionPixels: reflPix,
        foregroundFraming: framing,
      };
    });

    const outName = `a38-${stage}-${tag}.png`;
    const png = await page.screenshot({ timeout: 120000 });
    writeFileSync(path.join(SHOTS_DIR, outName), png);
    return { file: outName, metrics };
  } finally {
    await browser.close().catch(() => {});
  }
}

const land = await shootViewport(1280, 720, '1280x720');
const portShot = await shootViewport(390, 844, '390x844');

const report = { stage, landscape: land, portrait: portShot };
writeFileSync(path.join(SHOTS_DIR, `a38-${stage}-metrics.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
cleanup();
process.exit(0);
