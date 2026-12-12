// Usage: node scripts/profile-fps.mjs <production URL> [output folder]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { fixture } from './blaze-fixture.mjs';

const base = process.argv[2];
assert.ok(base, 'Provide the production URL');
const out = process.argv[3] ?? 'data/ocean-star-profile';
mkdirSync(out, { recursive: true });
const swift = process.env.SEER_SWIFTSHADER === '1';
const args = ['--disable-frame-rate-limit', '--disable-gpu-vsync'];
if (swift) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else if (process.platform === 'darwin') args.push('--use-gl=angle', '--use-angle=metal');
const browser = await chromium.launch({ channel: 'chrome', args });
const results = { chrome: browser.version(), swift, allocation: [], fire: [] };
const q = (array, p = 0.5) => array.slice().sort((a, b) => a - b)[Math.ceil(array.length * p) - 1];

async function readTrace(cdp, stream) {
  let trace = '';
  for (;;) {
    const piece = await cdp.send('IO.read', { handle: stream });
    trace += piece.data;
    if (piece.eof) break;
  }
  await cdp.send('IO.close', { handle: stream });
  return JSON.parse(trace).traceEvents;
}

async function allocation(rate) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.goto(new URL('?quality=medium', base).href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000, polling: 100 });
  await page.evaluate(() => {
    const { oceanStar, cam } = window.__seer;
    oceanStar.teleportTo(8.5, -4.5, Math.PI + Math.atan2(1, -1), cam);
  });
  await page.waitForTimeout(1600);
  const traceEnd = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.start', { transferMode: 'ReturnAsStream', categories: 'devtools.timeline,blink.user_timing,v8' });
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  const sample = await page.evaluate(() => new Promise((resolve) => {
    const frames = window.__frames;
    let last;
    let mutations = 0;
    const observer = new MutationObserver((records) => { mutations += records.length; });
    observer.observe(document.getElementById('ocean-star-hud'), { characterData: true, childList: true, attributes: true, subtree: true });
    const intervals = [];
    const t = performance.now();
    performance.mark('a107-start');
    function tick(now) {
      if (last !== undefined) intervals.push(now - last);
      last = now;
      if (performance.now() - t < 2400) requestAnimationFrame(tick);
      else {
        performance.mark('a107-end');
        observer.disconnect();
        resolve({ frames: window.__frames - frames, ms: performance.now() - t, intervals, mutations });
      }
    }
    requestAnimationFrame(tick);
  }));
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  await cdp.send('Tracing.end');
  const { stream } = await traceEnd;
  const trace = await readTrace(cdp, stream);
  const start = trace.find((e) => e.name === 'a107-start');
  const end = trace.find((e) => e.name === 'a107-end');
  const stages = {};
  for (const e of trace.filter((ev) => ev.pid === start.pid && ev.tid === start.tid && ev.ts >= start.ts && ev.ts < end.ts && ev.ph === 'X')) {
    if (/^(Layout|UpdateLayoutTree|PrePaint|Paint|MinorGC|MajorGC)$/.test(e.name)) {
      const row = stages[e.name] ??= { count: 0, ms: 0 };
      row.count++;
      row.ms += e.dur / 1000;
    }
  }
  const names = new Map();
  function visit(node, stack = []) {
    const { functionName, url, lineNumber, columnNumber } = node.callFrame;
    const call = functionName || (url ? `${url}:${lineNumber}:${columnNumber}` : '(anonymous)');
    const path = [call, ...stack].slice(0, 6);
    names.set(node.id, path.join(' ← '));
    for (const child of node.children) visit(child, path);
  }
  visit(profile.head);
  const allocations = new Map();
  let bytes = 0;
  for (const s of profile.samples) {
    const stack = names.get(s.nodeId);
    if (!stack || /observer|tick|evaluate/.test(stack)) continue;
    allocations.set(stack, (allocations.get(stack) ?? 0) + s.size);
    bytes += s.size;
  }
  const top = [...allocations].sort((a, b) => b[1] - a[1]).slice(0, 15);
  const row = { rate, ...sample, p95: q(sample.intervals, 0.95), stages, bytesPerFrame: bytes / sample.frames, top };
  console.log('Allocations', JSON.stringify({ ...row, intervals: undefined }));
  results.allocation.push(row);
  await page.close();
}

async function fire(tier, rate) {
  const { page, close } = await fixture(browser, new URL(`?quality=${tier}`, base).href, { tier, dpr: 2 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const sample = await page.evaluate(({ swift }) => {
    const { post, camera, battle } = window.__seer;
    const { renderer } = post;
    const gl = renderer.getContext();
    const pixel = new Uint8Array(4);
    const flush = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const hdrPixel = new Float32Array(4);
    const finishFire = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, hdrPixel);
    const rows = [];
    let row;
    const effects = battle.effects;
    const render = renderer.render;
    const draw = renderer.renderBufferDirect;
    const update = effects.particles.advance;
    const upload = effects.particles.updateMesh;
    renderer.render = function (scene, camera) {
      if (scene !== effects.group || !row) return render.call(this, scene, camera);
      finishFire();
      const t = performance.now();
      render.call(this, scene, camera);
      finishFire();
      row.fireAndParticles = performance.now() - t;
    };
    renderer.renderBufferDirect = function (...args) {
      if (!row || (args[4] !== effects.flame && args[4] !== effects.particles.mesh)) return draw.apply(this, args);
      finishFire();
      const t = performance.now();
      draw.apply(this, args);
      finishFire();
      row[args[4] === effects.flame ? 'volume' : 'particlesGpu'] = performance.now() - t;
    };
    effects.particles.advance = function (...args) {
      const t = performance.now();
      update.apply(this, args);
      if (row) row.particlesCpu = performance.now() - t;
    };
    effects.particles.updateMesh = function (...args) {
      const t = performance.now();
      upload.apply(this, args);
      if (row) row.particlesCpu += performance.now() - t;
    };
    try {
      for (let ms = 0; ms < 610; ms += 1000 / 60) window.cast(ms);
      flush();
      for (let ms = 610; ms < 1050; ms += swift ? 1000 / 20 : 1000 / 60) {
        row = { ms, volume: 0, particlesGpu: 0, fireAndParticles: 0, particlesCpu: 0 };
        const t = performance.now();
        window.cast(ms);
        flush();
        row.total = performance.now() - t;
        row.particles = effects.particles.count;
        rows.push(row);
      }
      const error = gl.getError();
      if (error !== gl.NO_ERROR) throw new Error(`Fire profile WebGL error 0x${error.toString(16)}`);
      if (!rows.some((frame) => frame.particlesGpu > 0 && frame.particles > 0)) throw new Error('No active fire particle draw sampled');
    } finally {
      renderer.render = render;
      renderer.renderBufferDirect = draw;
      effects.particles.advance = update;
      effects.particles.updateMesh = upload;
    }
    return { rows, camera: camera.position.toArray() };
  }, { swift });
  const summary = Object.fromEntries(['volume', 'particlesGpu', 'fireAndParticles', 'particlesCpu', 'total', 'particles']
    .map((key) => [key, [q(sample.rows.map((r) => r[key])), q(sample.rows.map((r) => r[key]), 0.95)]]));
  console.log('Fire', tier, rate, JSON.stringify(summary));
  results.fire.push({ tier, rate, ...sample, summary });
  await close();
}

try {
  for (const rate of swift ? [1] : [1, 4, 6]) {
    await allocation(rate);
    for (const tier of ['low', 'medium', 'high']) await fire(tier, rate);
    writeFileSync(`${out}/profile.json`, JSON.stringify(results, null, 2));
  }
} finally {
  await browser.close();
}
