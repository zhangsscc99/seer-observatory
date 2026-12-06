// Captures Ocean Star screenshots (1280x720 hero, 844x390 landscape, 390x844 portrait + optional angles)
// against built ./dist and prints runtime GLB / anchor / draw-call / triangle metrics.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(SHOTS_DIR, { recursive: true });

if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
  console.error('dist/ missing — run npm run build first');
  process.exit(1);
}

const port = 3960 + Math.floor(Math.random() * 25);
const server = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
  env: { ...process.env, PORT: String(port), SEER_DIST: path.join(ROOT, 'dist') },
  stdio: 'ignore',
});
const cleanup = () => server.kill();
process.on('exit', cleanup);

// Wait for health
for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    if (r.ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 150));
}

const URL = `http://127.0.0.1:${port}/seer/?scene=ocean-star`;
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];

const waitFrames = async (page, n) => {
  const s = await page.evaluate(() => window.__frames ?? 0);
  for (let i = 0; i < 120; i++) {
    await page.waitForTimeout(200);
    if ((await page.evaluate(() => window.__frames ?? 0)) - s >= n) return;
  }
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
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  const navStart = Date.now();
  await page.goto(URL, { waitUntil: 'commit', timeout: 25000 });
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(500);
    const active = await page.evaluate(() => (window.__frames ?? 0) > 6 && Boolean(window.__seer?.oceanStar?.active)).catch(() => false);
    if (active) break;
  }
  const firstFrameMs = Date.now() - navStart;
  const assetSummary = await page.evaluate(() => window.__seer.oceanStar.waitAssetsReady());
  await waitFrames(page, 2);

  // 1) Hero 1280x720 (REF1 main angle)
  await page.evaluate(() => window.__seer.oceanStar.applyPreset('ref4-hero'));
  await waitFrames(page, 2);
  const report = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());
  const heroPng = await page.screenshot({ timeout: 120000 });
  writeFileSync(path.join(SHOTS_DIR, 'ocean-star-hero-1280x720.png'), heroPng);

  // Optional debug angles when SEER_DEBUG_ANGLES=1
  if (process.env.SEER_DEBUG_ANGLES) {
    for (const preset of ['emblem-closeup', 'terrace-cave', 'overview']) {
      await page.evaluate((p) => window.__seer.oceanStar.applyPreset(p), preset);
      await waitFrames(page, 2);
      const png = await page.screenshot({ timeout: 120000 });
      writeFileSync(path.join(SHOTS_DIR, `_debug-${preset}.png`), png);
    }
  }

  // 2) Playable landscape 844x390
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => window.__seer.oceanStar.clearCamera());
  await waitFrames(page, 2);
  const landReport = await page.evaluate(() => window.__seer.oceanStar.verifyRuntime());
  const landPng = await page.screenshot({ timeout: 120000 });
  writeFileSync(path.join(SHOTS_DIR, 'ocean-star-landscape-844x390.png'), landPng);

  // 3) Playable portrait 390x844
  await page.setViewportSize({ width: 390, height: 844 });
  await waitFrames(page, 2);
  const portPng = await page.screenshot({ timeout: 120000 });
  writeFileSync(path.join(SHOTS_DIR, 'ocean-star-portrait-390x844.png'), portPng);

  console.log(
    JSON.stringify(
      {
        firstFrameMs,
        assetSummary,
        heroRender: report.renderInfo,
        landRender: landReport.renderInfo,
        anchors: report.anchors,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close().catch(() => {});
  cleanup();
}
if (errors.length) process.exit(1);
process.exit(0);
