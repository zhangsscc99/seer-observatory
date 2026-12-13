// High quality A/B. Run after building the two revisions in separate directories:
// node scripts/measure-coral-time.mjs /tmp/a120-before dist
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { regions, placePlayer } from './measure-regions.mjs';

const builds = process.argv.slice(2);
assert.equal(builds.length, 2);
const servers = await Promise.all(builds.map(outDir =>
  preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })));
const args = ['--no-sandbox', '--disable-frame-rate-limit', '--disable-gpu-vsync'];
if (process.platform === 'darwin') args.push('--use-gl=angle', '--use-angle=metal');
const browser = await chromium.launch({ channel: 'chrome', args });
const viewport = { width: 390, height: 844 };
const report = { browser: browser.version(), viewport, dpr: 2, quality: 'high', rows: [] };
const errors = [];
function median(list) {
  const sorted = list.slice().sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return (sorted[i] + sorted[sorted.length - 1 - i]) / 2;
}

async function setup(server, scene) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: report.dpr, hasTouch: true, isMobile: true });
  page.on('pageerror', e => errors.push(e.message));
  // Pause only the automatic frame loop after startup. The two builds never
  // submit GPU work concurrently, and each step includes a backbuffer read.
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    let ready = false;
    window.addEventListener('ocean-star:ready', () => { ready = true; }, { once: true });
    window.requestAnimationFrame = fn => raf(t => { if (!ready) fn(t); });
  });
  const url = new URL(server.resolvedUrls.local[0]);
  url.searchParams.set('quality', 'high');
  url.searchParams.set('scene', scene);
  if (scene === 'deep') url.searchParams.set('dev', '1');
  await page.goto(url.href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, null, { polling: 100, timeout: 90000 });
  const gpu = await page.evaluate(scene => {
    if (window.__seer.scene !== scene || window.__seer.quality.tier !== 'high')
      throw Error('Unexpected test scene or quality');
    const { oceanStar: o, cam, camera, post } = window.__seer;
    const gl = post.renderer.getContext();
    const pixel = new Uint8Array(4);
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    post.setRenderScale(1);
    window.frameBatch = (n, start) => {
      const samples = [];
      for (let i = 0; i < n; i++) {
        const t = performance.now();
        o.update((start + i) / 60, 1 / 60, camera, idle, cam);
        o.renderWaterReflection();
        post.render();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        samples.push(+(performance.now() - t).toFixed(3));
      }
      if (gl.isContextLost() || gl.drawingBufferWidth !== 780 || gl.drawingBufferHeight !== 1688)
        throw Error('Invalid high-quality backbuffer');
      return samples;
    };
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  }, scene);
  assert.doesNotMatch(gpu, /SwiftShader|llvmpipe|software/i);
  report.gpu = gpu;
  return page;
}

try {
  for (const scene of ['ocean-star', 'deep']) {
    const pages = [];
    for (const server of servers) pages.push(await setup(server, scene));
    for (const route of regions.filter(r => (r.scene ?? 'ocean-star') === scene)) {
      const region = route.id;
      const poses = [];
      for (const page of pages) {
        await page.evaluate(placePlayer, route);
        poses.push(await page.evaluate(() => {
          const { camera } = window.__seer;
          camera.fov = 40;
          window.frameBatch(24, 0);
          return [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements];
        }));
      }
      assert.deepEqual(poses[0], poses[1]);
      const samples = [[], []];
      for (let block = 0; block < 10; block++) {
        for (const index of block % 2 ? [1, 0] : [0, 1]) {
          const times = await pages[index].evaluate(start => window.frameBatch(12, start), 24 + block * 12);
          samples[index].push(...times);
        }
      }
      const [before, after] = samples.map(median);
      const delta = +(after - before).toFixed(3);
      const draws = await Promise.all(pages.map(page => page.evaluate(() => {
        const { calls, triangles } = window.__seer.post.getSceneRenderInfo();
        return { calls, triangles };
      })));
      report.rows.push({ region, before, after, delta, draws, samples });
      console.log(region, before, after, delta);
    }
    for (const page of pages) await page.close();
  }
  assert.deepEqual(errors, []);
  assert.equal(report.rows.length, 17);
  report.medianDeltaMs = +median(report.rows.map(row => row.delta)).toFixed(3);
  report.worstDeltaMs = Math.max(...report.rows.map(row => row.delta));
  writeFileSync(resolve('docs/reference/oceanstar/shots/a120/frame-time.json'), JSON.stringify(report) + '\n');
  assert.ok(report.worstDeltaMs <= 0.5, 'High quality exceeded the +0.5 ms frame budget');
} finally {
  await browser.close();
  for (const server of servers) await server.close();
}
