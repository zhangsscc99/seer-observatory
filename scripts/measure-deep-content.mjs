// A81/A82 visual gate and contact sheet. Use --baseline with SEER_DIST pointing to the pre-A81 build.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = resolve(root, 'docs/reference/oceanstar/shots/a81-a82');
const baseline = process.argv.includes('--baseline');
const output = resolve(process.env.SEER_DEEP_OUT ?? (baseline ? resolve(root, 'data/a81-baseline') : shots));
const dist = resolve(process.env.SEER_DIST ?? resolve(root, 'dist'));
const { outputFiles: [layout] } = await build({
  stdin: { resolveDir: root, contents: `
    export { DEEP_WATER_CAPTURE_VIEWS, SHALLOW_SURFACE_CAPTURE_VIEW } from './src/game/space.ts';
  ` },
  bundle: true, format: 'esm', write: false,
});
const { DEEP_WATER_CAPTURE_VIEWS, SHALLOW_SURFACE_CAPTURE_VIEW } =
  await import(`data:text/javascript;base64,${Buffer.from(layout.contents).toString('base64')}`);
const portrait = { width: 390, height: 844 };
const landscape = { width: 1280, height: 720 };
const gpuArgs = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];

async function preview() {
  if (process.env.SEER_URL) return { url: process.env.SEER_URL };
  const socket = createServer();
  await new Promise((yes, no) => socket.once('error', no).listen(0, '127.0.0.1', yes));
  const { port } = socket.address();
  await new Promise((yes) => socket.close(yes));
  const server = spawn(process.execPath, [resolve(root, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), SEER_DIST: dist }, stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}/seer/`;
  for (let attempt = 0; attempt < 50 && server.exitCode === null; attempt++) {
    const response = await fetch(new URL('api/health', url), { signal: AbortSignal.timeout(800) }).catch(() => null);
    if (response?.ok) return { url, server };
    await new Promise((yes) => setTimeout(yes, 100));
  }
  server.kill();
  throw new Error('Could not start the production preview. Run npm run build first.');
}

async function open(page, base, scene) {
  const url = new URL(base);
  url.searchParams.set('scene', scene);
  url.searchParams.set('quality', 'high');
  await page.goto(url.href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady || window.__seer?.lastLoadError, undefined, { timeout: 120000 });
  assert.deepEqual(await page.evaluate(() => [window.__seer.scene, window.__seer.lastLoadError]), [scene, null]);
}

async function capture(page, viewport, view, obelisk = false) {
  await page.setViewportSize(viewport);
  const frame = await page.evaluate((view) => {
    const { oceanStar, post, scene } = window.__seer;
    if (view) oceanStar.setCamera(view.from, view.to, view.fov, false, scene === 'ocean-star' ? 'core' : undefined);
    else if (!oceanStar.applyPreset('ref4-hero', { showHero: false })) throw new Error('Shallow reference camera unavailable');
    post.setRenderScale(1);
    return window.__frames;
  }, view);
  await page.waitForFunction((start) => {
    if (window.__frames < start + 24) return false;
    const status = window.__seer.oceanStar.getStreamingStatus();
    return !status.activeFade && status.resources.every((resource) => !resource.inFlight);
  }, frame, { polling: 100, timeout: 60000 });
  return page.evaluate(({ obelisk, baseline }) => {
    const { oceanStar, camera, cam, post } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    post.setRenderScale(1);
    for (let i = 0; i < 4; i++) oceanStar.update(1.6, 0, camera, idle, cam);
    oceanStar.renderWaterReflection();
    post.render();
    const canvas = post.renderer.domElement;
    const png = canvas.toDataURL('image/png');
    const { width, height } = canvas;
    const gl = post.renderer.getContext();
    const data = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const luma = new Uint32Array(256);
    const topLuma = new Uint32Array(256);
    const rockLuma = new Uint32Array(256);
    const brightness = (r, g, b) => Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    const onStone = (x, y) => x >= 0.28 && x <= 0.55 && y >= 0.46 && y <= 0.66;
    const onObeliskFace = (x, y) => x >= 0.23 && x <= 0.64 && y >= 0.10 && y <= 0.37;
    const onSeabed = (x, y) => x >= 0.20 && x <= 0.78 && y >= 0.83 && y <= 0.98;
    let rockPixels = 0;
    let magenta = 0, gold = 0, cyan = 0, above235 = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const y = height - 1 - Math.floor(i / 4 / width);
      const value = brightness(r, g, b);
      luma[value]++;
      if (y < Math.floor(height * 0.18)) topLuma[value]++;
      if (obelisk && onStone((i / 4) % width / width, y / height)) {
        rockLuma[value]++;
        rockPixels++;
      }
      if (value >= 235) above235++;
      const max = Math.max(r, g, b), spread = max - Math.min(r, g, b);
      if (max < 82 || spread / max < 0.25) continue;
      const angle = max === r ? (g - b) / spread : max === g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
      const hue = (angle * 60 + 360) % 360;
      if (hue >= 265 && hue <= 345) magenta++;
      if (hue >= 32 && hue <= 65) gold++;
      if (hue >= 173 && hue <= 200) cyan++;
    }
    const percentile = (histogram, limit) => {
      let seen = 0;
      for (let value = 0; value < histogram.length; value++) {
        seen += histogram[value];
        if (seen >= limit) return value;
      }
      return 255;
    };
    const n = width * height;
    const metrics = {
      median: percentile(luma, n * 0.5), p10: percentile(luma, n * 0.1), p90: percentile(luma, n * 0.9),
      topP90: percentile(topLuma, width * Math.floor(height * 0.18) * 0.9),
      magenta: magenta / n, gold: gold / n, cyan: cyan / n, nearWhite: above235 / n,
    };
    if (obelisk) metrics.stoneMedian = percentile(rockLuma, rockPixels / 2);
    if (obelisk && !baseline) {
      const rune = oceanStar.group.getObjectByName('deep-obelisk-emission');
      const spill = oceanStar.deep.spill.gain;
      const gain = spill.value;
      const pixels = new Uint8Array(n * 4);
      const measureChange = (minDifference, contains) => {
        post.render();
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let changed = 0;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (!contains(x / width, y / height)) continue;
            const i = ((height - 1 - y) * width + x) * 4;
            if (brightness(data[i], data[i + 1], data[i + 2]) -
                brightness(pixels[i], pixels[i + 1], pixels[i + 2]) >= minDifference) changed++;
          }
        }
        return changed;
      };
      try {
        rune.visible = false;
        metrics.runeCoverage = measureChange(48, () => true) / n;
        rune.visible = true;
        spill.value = 0;
        metrics.spillStonePixels = measureChange(9, onObeliskFace);
        metrics.spillSeabedPixels = measureChange(9, onSeabed);
      } finally {
        rune.visible = true;
        spill.value = gain;
      }
    }
    return { png: png.split(',')[1], metrics };
  }, { obelisk, baseline });
}

async function compareRef8(page, current) {
  const reference = await readFile(resolve(root, 'docs/reference/oceanstar/REF8-deepwater-bright.png'), 'base64');
  return page.evaluate(async ({ reference, current }) => {
    const [ref, result] = await Promise.all([reference, current].map(async (png) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      return img;
    }));
    const { naturalWidth: width, naturalHeight: height } = result;
    const gutter = 12;
    const header = 56;
    const canvas = document.createElement('canvas');
    canvas.width = width * 2 + gutter;
    canvas.height = height + header;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101c2a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(width / ref.naturalWidth, height / ref.naturalHeight);
    const w = ref.naturalWidth * scale;
    const h = ref.naturalHeight * scale;
    ctx.drawImage(ref, (width - w) * 0.5, header + (height - h) * 0.5, w, h);
    ctx.drawImage(result, width + gutter, header);
    ctx.fillStyle = '#e7eff7';
    ctx.font = '600 25px "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
    ctx.fillText('REF8', 28, 37);
    ctx.fillText('A81 / A82 · 海洋星深水区', width + gutter + 28, 37);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { reference, current });
}

function verifyLook(report, previous) {
  const failures = [];
  const check = (condition, reason) => { if (!condition) failures.push(reason); };
  report.comparison = {};
  for (const [name, metrics] of Object.entries(report.views)) {
    const original = previous.views[name].median;
    const shallow = report.shallow[name === 'surface' || name === 'landscape' ? name : 'portrait'].median;
    const baselineRatio = metrics.median / original;
    const shallowRatio = metrics.median / shallow;
    report.comparison[name] = { baselineRatio, shallowRatio };
    check(baselineRatio >= 1.35, `${name}: ${metrics.median}/${original} below 1.35× deep baseline`);
    check(shallowRatio <= 1.10, `${name}: ${metrics.median}/${shallow} above 1.10× shallow reference`);
  }
  const { magenta, gold } = report.views['01-overview'];
  for (const [label, fraction] of Object.entries({ magenta, gold })) {
    check(fraction >= 0.003 && fraction <= 0.06, `${label}: ${fraction} outside 0.3–6% of the overview`);
  }
  const obelisk = report.views['02-obelisk'];
  check(obelisk.stoneMedian >= previous.views['02-obelisk'].stoneMedian * 1.35, 'Obelisk stone is below 1.35× baseline');
  check(obelisk.runeCoverage >= 0.005 && obelisk.runeCoverage <= 0.04, `Rune coverage: ${obelisk.runeCoverage}`);
  check(obelisk.spillStonePixels >= 50 && obelisk.spillSeabedPixels >= 50, 'Missing local light spill on stone or seabed');
  check(report.visibilityM / previous.visibilityM >= 1.5, 'Visibility is below 1.5× baseline');
  return failures;
}

await mkdir(output, { recursive: true });
const { url, server } = await preview();
let browser;
const errors = [];
const report = { views: {}, shallow: {} };
const images = new Map();
try {
  browser = await chromium.launch({ args: gpuArgs }).catch((error) => {
    if (!String(error).includes("Executable doesn't exist")) throw error;
    return chromium.launch({ channel: 'chrome', args: gpuArgs });
  });
  const page = await browser.newPage({ viewport: portrait, deviceScaleFactor: 1, hasTouch: true });
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) errors.push(message.text());
  });
  await open(page, url, 'ocean-star');
  for (const [orientation, viewport] of Object.entries({ portrait, landscape })) {
    const { metrics } = await capture(page, viewport, null);
    report.shallow[orientation] = metrics;
  }
  report.shallow.surface = (await capture(page, portrait, SHALLOW_SURFACE_CAPTURE_VIEW)).metrics;
  await open(page, url, 'deep');
  Object.assign(report, await page.evaluate(() => {
    const { oceanStar, post } = window.__seer;
    const gl = post.renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      gpu: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      visibilityM: post.getDeepWaterVisibility(),
      fog: {
        color: post.scene.fog.color.getHexString(), density: post.scene.fog.density,
        fogFar: oceanStar.mats.shared.uFogFarEnd.value,
      },
    };
  }));
  if (process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER) assert.match(report.gpu, /Metal/i);

  for (const [name, view] of Object.entries(DEEP_WATER_CAPTURE_VIEWS)) {
    const { png, metrics } = await capture(page, name === 'landscape' ? landscape : portrait, view, name === '02-obelisk');
    report.views[name] = metrics;
    images.set(name, png);
    console.log(name, JSON.stringify(metrics));
    if (baseline || /^0[1-4]/.test(name)) await writeFile(resolve(output, `${name}.png`), Buffer.from(png, 'base64'));
  }
  assert.deepEqual(errors, []);
  let failures = [];
  if (!baseline) {
    const referencePath = resolve(process.env.SEER_DEEP_REFERENCE ?? resolve(shots, 'baseline.json'));
    failures = verifyLook(report, JSON.parse(await readFile(referencePath, 'utf8')));
    const comparison = await compareRef8(page, images.get('landscape'));
    await writeFile(resolve(output, '05-ref8-comparison.png'), Buffer.from(comparison, 'base64'));
  }
  await writeFile(resolve(output, baseline ? 'baseline.json' : 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(report.gpu, JSON.stringify(report.fog), `visibility=${report.visibilityM}m`, 'shallow', JSON.stringify(report.shallow));
  assert.deepEqual(failures, [], failures.join('\n'));
  if (!baseline) console.log('A81 DEEP LOOK OK');
} finally {
  await browser?.close();
  server?.kill();
}
