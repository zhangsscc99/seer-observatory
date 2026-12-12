#!/usr/bin/env node
// Run after npm run build. SEER_URL can point at a different production build.
// Save comparison pixels with SEER_REGIONS_CAPTURE=1, then compare a new run
// with SEER_REGIONS_REFERENCE=<output directory from the reference run>.
// SEER_REGIONS_REFERENCE_SCENE limits baseline pixel checks to one scene.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { arch, platform } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
// Keep the benchmark on the authored waypoints with the same Node support as the build.
const { outputFiles: [layout] } = await build({
  stdin: {
    resolveDir: root,
    contents: `
      export { BIOME_SPECS, sandstoneTerraceCenterU, terraceLocalToWorld } from './src/game/ocean-star.ts';
      export { DEEP_LANDMARK_GROUPS, DEEP_WATER, deepChannelCenter } from './src/game/space.ts';
    `,
  },
  bundle: true,
  format: 'esm',
  write: false,
});
const { BIOME_SPECS, sandstoneTerraceCenterU, terraceLocalToWorld, DEEP_LANDMARK_GROUPS, DEEP_WATER, deepChannelCenter } =
  await import(`data:text/javascript;base64,${Buffer.from(layout.contents).toString('base64')}`);

const output = resolve(process.env.SEER_REGIONS_OUT ?? resolve(root, 'data/ocean-star-regions'));
const reference = process.env.SEER_REGIONS_REFERENCE;
const referenceScene = process.env.SEER_REGIONS_REFERENCE_SCENE;
if (referenceScene) assert.ok(reference && ['ocean-star', 'deep'].includes(referenceScene), 'Invalid reference scene');
const thresholds = { low: 30, medium: 24, high: 18 };
const renderDpr = { low: 0.75, medium: 1.35, high: 2 };
const viewport = process.env.SEER_REGIONS_LANDSCAPE ? { width: 844, height: 390 } : { width: 390, height: 844 };
const deviceScaleFactor = 2;
const warmupMs = 1400;
const sampleMs = 1800;
const args = platform() === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
function deepRegion(id, title, landmark, index = 0) {
  const { route } = DEEP_LANDMARK_GROUPS[landmark];
  const [x, z] = route[index];
  return { id, title, scene: 'deep', at: { x, z }, toward: route[index + 1] };
}

const regions = [
  { id: 'spawn', title: '出生点' },
  { id: 'coral-forest', title: '珊瑚林', at: BIOME_SPECS.north.waypoint, toward: [-6, -15] },
  { id: 'sand-plain', title: '沙原', at: BIOME_SPECS.south.waypoint, toward: [0.5, 31.5] },
  { id: 'cliff', title: '断崖', at: BIOME_SPECS.east.waypoint, toward: [10.2, -2.6] },
  { id: 'cave', title: '水晶洞口', at: { x: 10, z: 0.65 }, toward: [12.6, -2.8] },
  { id: 'terrace', title: '层叠砂岩', at: terraceLocalToWorld(sandstoneTerraceCenterU(5.9), 5.9), toward: [7.4, -9.8] },
  { id: 'terrace-cave', title: '右台地区', at: { x: 8.5, z: -4.5 }, toward: [9.5, -3.5] },
  { id: 'terrace-approach', title: '右台地前路', at: { x: 5.4, z: 2.7 }, toward: [9.5, -5.5] },
  { id: 'terrace-summit', title: '砂岩顶台', at: terraceLocalToWorld(sandstoneTerraceCenterU(31), 31), toward: [3, 5] },
  { id: 'outer-reef', title: '外环珊瑚礁', at: { x: 20, z: 12.5 }, toward: [24.5, 14.5] },
  { id: 'deep-entry', title: '深水区入口', scene: 'deep' },
  { id: 'deep-canyon', title: '深水区峡谷', scene: 'deep', at: { x: deepChannelCenter(-9), z: -9 }, toward: [-2.8, -29] },
  { id: 'deep-stairs', title: '深水区阶梯', scene: 'deep', at: DEEP_WATER.stairway, toward: [0, -13] },
  deepRegion('deep-arch', '遗迹拱门', 'ruin-arch'),
  deepRegion('deep-columns', '断柱阵', 'broken-column-field', 1),
  deepRegion('deep-fissure', '深渊裂隙', 'abyssal-fissure', 3),
  deepRegion('deep-fungi', '发光菌落', 'luminous-fungi', 1),
];

async function preview() {
  if (process.env.SEER_URL) return { url: process.env.SEER_URL };
  const socket = createServer();
  await new Promise((yes, no) => socket.once('error', no).listen(0, '127.0.0.1', yes));
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  const server = spawn(process.execPath, [resolve(root, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), SEER_DIST: resolve(root, 'dist') },
    stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}/seer/`;
  for (let i = 0; i < 50 && server.exitCode === null; i++) {
    const response = await fetch(new URL('api/health', url), { signal: AbortSignal.timeout(800) }).catch(() => null);
    if (response?.ok) return { url, server };
    await new Promise((done) => setTimeout(done, 100));
  }
  server.kill();
  throw new Error('Could not start the production preview. Run npm run build first.');
}

async function open(page, base, scene, tier) {
  const url = new URL(base);
  url.searchParams.set('scene', scene);
  if (scene === 'deep') url.searchParams.set('dev', '1');
  url.searchParams.set('quality', tier);
  await page.goto(url.href, { waitUntil: 'commit', timeout: 30000 });
  await page.waitForFunction(() => window.__seer?.isReady || window.__seer?.lastLoadError, undefined, { polling: 100, timeout: 120000 });
  const state = await page.evaluate(() => {
    const { scene, quality, lastLoadError, post } = window.__seer;
    const gl = post.renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return { scene, tier: quality.tier, error: lastLoadError, gpu: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) };
  });
  assert.equal(state.error, null);
  assert.equal(state.scene, scene);
  assert.equal(state.tier, tier);
  if (platform() === 'darwin' && !process.env.SEER_SWIFTSHADER) assert.match(state.gpu, /Metal/i);
  return state.gpu;
}

async function place(page, region) {
  await page.evaluate(placePlayer, region);
  await page.waitForFunction(({ start, warmupMs }) => {
    return window.__frames >= start.frame + 6 && performance.now() >= start.time + warmupMs;
  }, {
    start: await page.evaluate(() => ({ frame: window.__frames, time: performance.now() })),
    warmupMs,
  }, { polling: 100, timeout: 45000 });
}

function placePlayer({ at, toward }) {
  const { oceanStar, cam } = window.__seer;
  oceanStar.resetToSpawn(cam);
  if (!at) return;
  const heading = Math.PI + Math.atan2(toward[0] - at.x, at.z - toward[1]);
  oceanStar.teleportTo(at.x, at.z, heading, cam);
}

function sampleFrameTimes(page) {
  return page.evaluate((sampleMs) => new Promise((done, fail) => {
    const { post, camera, walker } = window.__seer;
    const render = post.render;
    const frameMs = [];
    let previous;
    let elapsed = 0;
    const timer = setTimeout(() => {
      post.render = render;
      fail(new Error('Timed out sampling rendered frames'));
    }, 45000);
    post.render = function () {
      render.call(this);
      const now = performance.now();
      if (previous !== undefined) {
        frameMs.push(now - previous);
        elapsed += now - previous;
      }
      previous = now;
      if (frameMs.length < 12 || elapsed < sampleMs) return;
      clearTimeout(timer);
      post.render = render;
      done({
        frameMs,
        player: [walker.x, walker.y, walker.z],
        camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
        buffer: [post.renderer.domElement.width, post.renderer.domElement.height],
        hudFps: document.getElementById('osFps')?.textContent,
        zone: document.getElementById('osZoneText')?.textContent,
      });
    };
  }), sampleMs);
}

// Fences in a separate set of frames keep pass attribution out of the FPS gate.
function profilePasses(page) {
  return page.evaluate(() => new Promise((done, fail) => {
    const { oceanStar, camera, post } = window.__seer;
    const { renderer, sceneRT } = post;
    const gl = renderer.getContext();
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const frames = [];
    const restore = [];
    const queries = [];
    let counters;
    let phase = '';
    let start = 0;
    let query;
    const autoReset = renderer.info.autoReset;
    const wrap = (object, key, fn) => {
      const original = object[key];
      const own = Object.hasOwn(object, key);
      object[key] = function (...args) { return fn.call(this, original, args); };
      restore.push(() => { if (own) object[key] = original; else delete object[key]; });
    };
    const phaseInfo = () => counters.passes[phase] ??= { ms: 0, calls: 0, tris: 0 };
    let calls = 0;
    let tris = 0;
    function switchPhase(next) {
      if (phase) {
        const entry = phaseInfo();
        if (query) {
          gl.endQuery(timer.TIME_ELAPSED_EXT);
          queries.push({ query, entry });
          query = undefined;
        } else {
          gl.finish();
          entry.ms += performance.now() - start;
        }
        entry.calls += renderer.info.render.calls - calls;
        entry.tris += renderer.info.render.triangles - tris;
      }
      phase = next;
      if (!next) return;
      calls = renderer.info.render.calls;
      tris = renderer.info.render.triangles;
      start = performance.now();
      if (timer) {
        query = gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      }
    }
    function stage(next, render) {
      const previous = phase;
      switchPhase(next);
      try { return render(); } finally { switchPhase(previous); }
    }
    function withCpu(name, object, method) {
      wrap(object, method, function (original, args) {
        const started = performance.now();
        try { return original.apply(this, args); } finally {
          counters.cpu[name] = (counters.cpu[name] ?? 0) + performance.now() - started;
        }
      });
    }
    renderer.info.autoReset = false;
    wrap(oceanStar, 'update', function (original, args) {
      counters = { cpu: {}, passes: {}, rayMeshes: {}, transparent: 0, instances: 0, instanceDraws: 0 };
      renderer.info.reset();
      return original.apply(this, args);
    });
    withCpu('update', oceanStar, 'update');
    withCpu('raycast', oceanStar, 'raycastLandmarkOcclusion');
    withCpu('instanceSelection', oceanStar, 'prepareInstancePasses');
    withCpu('ecology', oceanStar, 'animateUnderwaterLife');
    const indexed = typeof oceanStar.intersectCameraOccluder === 'function';
    wrap(indexed ? oceanStar : oceanStar.camRaycaster, indexed ? 'intersectCameraOccluder' : 'intersectObject', function (original, args) {
      const start = performance.now();
      try { return original.apply(this, args); } finally {
        const target = args[0];
        const geometry = target.geometry;
        const triangles = (geometry.index?.count ?? geometry.attributes.position.count) / 3;
        const entry = counters.rayMeshes[target.name || target.parent?.name] ??= { calls: 0, ms: 0, triangles };
        entry.calls++;
        entry.ms += performance.now() - start;
      }
    });
    const list = renderer.renderLists.get(post.scene, 0);
    wrap(list.transparent, 'sort', function (original, args) {
      if (phase !== 'scene') return original.apply(this, args);
      const started = performance.now();
      try { return original.apply(this, args); } finally {
        counters.cpu.sort = performance.now() - started;
        counters.transparentItems = this.length;
      }
    });
    wrap(renderer, 'renderBufferDirect', function (original, args) {
      if (phase === 'scene') {
        const [, , , material, object] = args;
        if (material.transparent) counters.transparent++;
        if (object.isInstancedMesh) {
          counters.instanceDraws++;
          counters.instances += object.count;
        }
      }
      return original.apply(this, args);
    });
    wrap(oceanStar, 'renderWaterReflection', function (original, args) {
      if (this.activeDeep || !this.quality.reflectionSize) return original.apply(this, args);
      return stage('reflection', () => original.apply(this, args));
    });
    wrap(renderer, 'render', function (original, args) {
      if (phase !== 'post' || args[1] !== camera || renderer.getRenderTarget() !== sceneRT) return original.apply(this, args);
      return stage('scene', () => original.apply(this, args));
    });
    wrap(renderer.shadowMap, 'render', function (original, args) {
      if (phase !== 'scene' || !this.enabled) return original.apply(this, args);
      return stage('shadow', () => original.apply(this, args));
    });
    function cleanup() {
      restore.reverse().forEach((fn) => fn());
      restore.length = 0;
      renderer.info.autoReset = autoReset;
      renderer.info.reset();
    }
    let expired = false;
    const deadline = setTimeout(() => {
      expired = true;
      cleanup();
      for (const { query } of queries) gl.deleteQuery(query);
      fail(new Error('Timed out profiling render passes'));
    }, 45000);
    wrap(post, 'render', function (original, args) {
      stage('post', () => original.apply(this, args));
      const { render, memory, programs } = renderer.info;
      frames.push({
        ...counters, calls: render.calls, tris: render.triangles,
        textures: memory.textures, programs: programs.length,
        adaptiveScale: post.getStatus().adaptiveScale,
      });
      if (frames.length !== 8) return;
      cleanup();
      function collect() {
        if (expired) return;
        if (queries.some(({ query }) => !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE))) {
          setTimeout(collect, 20);
          return;
        }
        clearTimeout(deadline);
        const disjoint = timer && gl.getParameter(timer.GPU_DISJOINT_EXT);
        for (const { query, entry } of queries) {
          entry.ms += gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
          gl.deleteQuery(query);
        }
        if (disjoint) fail(new Error('GPU timer disjoint'));
        else done({ frames, timing: timer ? 'GPU timer query' : 'gl.finish wall time' });
      }
      collect();
    });
  }));
}

function percentile(values, p) {
  return values.slice().sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}

function summarize(samples, profile) {
  const { frameMs, ...pose } = samples;
  const { frames, timing } = profile;
  const median = (read) => percentile(frames.map(read), 0.5);
  const passes = Object.fromEntries(['scene', 'shadow', 'post', 'reflection'].map((name) => [
    name, Object.fromEntries(['calls', 'tris', 'ms'].map((key) => [key, median((frame) => frame.passes[name]?.[key] ?? 0)])),
  ]));
  const cpu = Object.fromEntries(['update', 'raycast', 'instanceSelection', 'ecology', 'sort'].map((name) => [name, median((frame) => frame.cpu[name] ?? 0)]));
  const rayMeshes = Object.fromEntries([...new Set(frames.flatMap((frame) => Object.keys(frame.rayMeshes)))].map((name) => {
    const triangles = frames.find((frame) => frame.rayMeshes[name])?.rayMeshes[name].triangles;
    return [name, { triangles, ...Object.fromEntries(['calls', 'ms'].map((key) => [key, median((frame) => frame.rayMeshes[name]?.[key] ?? 0)])) }];
  }));
  const info = Object.fromEntries(['calls', 'tris', 'textures', 'programs', 'transparent', 'transparentItems', 'instanceDraws', 'instances', 'adaptiveScale']
    .map((key) => [key, median((frame) => frame[key] ?? 0)]));
  return {
    ...pose, fps: frameMs.length * 1000 / frameMs.reduce((sum, ms) => sum + ms, 0),
    samples: frameMs.length, p50Ms: percentile(frameMs, 0.5), p95Ms: percentile(frameMs, 0.95),
    timing, info, passes, cpu, rayMeshes,
  };
}

async function capturePixels(page, region) {
  await page.evaluate(placePlayer, region);
  return page.evaluate(() => {
    const { oceanStar, cam, camera, post } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false };
    post.setRenderScale(1);
    // Keep the free-play camera and advance every scene to the same animation time.
    for (let frame = 0; frame < 4; frame++) oceanStar.update(1.25, 0, camera, idle, cam);
    oceanStar.renderWaterReflection();
    post.render();
    const gl = post.renderer.getContext();
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    const chunks = [];
    for (let i = 0; i < rgba.length; i += 16384) chunks.push(String.fromCharCode(...rgba.subarray(i, i + 16384)));
    return { width, height, matrix: [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements], rgba: btoa(chunks.join('')) };
  });
}

function comparePixels(before, after) {
  assert.deepEqual([after.width, after.height], [before.width, before.height], 'Frame dimensions changed');
  const cameraDelta = Math.max(...after.matrix.map((value, index) => Math.abs(value - before.matrix[index])));
  const a = Buffer.from(before.rgba, 'base64');
  const b = Buffer.from(after.rgba, 'base64');
  assert.equal(a.length, b.length, 'Pixel buffers have different lengths');
  const histogram = new Uint32Array(256);
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    histogram[delta]++;
  }
  const pixels = a.length / 4;
  let p99 = 0;
  let count = histogram[0];
  while (count < Math.ceil(0.99 * pixels)) count += histogram[++p99];
  const over8 = histogram.subarray(9).reduce((sum, value) => sum + value, 0) / pixels;
  return { p99, over8, cameraDelta };
}

async function checkLook(browser, url, tier, rows, failures, errors) {
  const page = await browser.newPage({ viewport, deviceScaleFactor, hasTouch: true });
  watchErrors(page, errors);
  await page.addInitScript(() => {
    const schedule = window.requestAnimationFrame.bind(window);
    let ready = false;
    window.addEventListener('ocean-star:ready', () => { ready = true; }, { once: true });
    window.requestAnimationFrame = (fn) => schedule((time) => { if (!ready) fn(time); });
  });
  try {
    let loadedScene;
    for (const region of regions) {
      const scene = region.scene ?? 'ocean-star';
      const compare = reference && (!referenceScene || scene === referenceScene);
      if (!compare && !process.env.SEER_REGIONS_CAPTURE) continue;
      if (scene !== loadedScene) {
        await open(page, url, scene, tier);
        loadedScene = scene;
      }
      const shot = await capturePixels(page, region);
      const name = `${tier}-${region.id}-pixels.json`;
      if (compare) {
        const row = rows.find((row) => row.tier === tier && row.region === region.id);
        const diff = comparePixels(JSON.parse(readFileSync(resolve(reference, name), 'utf8')), shot);
        row.pixels = diff;
        const { p99, over8, cameraDelta } = diff;
        if (p99 > 3 || over8 > 0.005 || cameraDelta > 1e-6) {
          failures.push(`${tier} ${region.id}: P99=${p99}, >8/255=${(over8 * 100).toFixed(3)}%, camera Δ=${cameraDelta}`);
        }
      }
      if (process.env.SEER_REGIONS_CAPTURE) writeFileSync(resolve(output, name), JSON.stringify(shot));
    }
  } finally {
    await page.close();
  }
}

function watchErrors(page, errors) {
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) errors.push(message.text());
  });
}

mkdirSync(output, { recursive: true });
const { url, server } = await preview();
const rows = [];
const failures = [];
const ratios = {};
let browser;
let gpu;
try {
  browser = await chromium.launch({ args }).catch((error) => {
    if (!String(error).includes("Executable doesn't exist")) throw error;
    return chromium.launch({ channel: 'chrome', args });
  });
  for (const [tier, threshold] of Object.entries(thresholds)) {
    const page = await browser.newPage({ viewport, deviceScaleFactor, hasTouch: true });
    const errors = [];
    watchErrors(page, errors);
    let loadedScene;
    for (const region of regions) {
      const scene = region.scene ?? 'ocean-star';
      if (scene !== loadedScene) {
        gpu = await open(page, url, scene, tier);
        loadedScene = scene;
      }
      await place(page, region);
      const samples = await sampleFrameTimes(page);
      if (region.at) {
        const [x, , z] = samples.player;
        assert.ok(Math.hypot(x - region.at.x, z - region.at.z) < 0.1, `${region.id}: player left the sampled location`);
      }
      assert.deepEqual(samples.buffer, [viewport.width, viewport.height].map((side) => Math.floor(side * renderDpr[tier])),
        `${tier} ${region.id}: unexpected drawing buffer size`);
      if (tier === 'medium' && region.id === 'terrace-cave' && viewport.width < viewport.height) {
        assert.equal(samples.zone, '右台地区 · 层叠砂岩与水晶洞口');
        assert.match(samples.hudFps, /^\d+ FPS$/);
        await page.screenshot({ path: resolve(output, 'terrace-cave-390x844.png'), scale: 'css', timeout: 60000 });
      }
      const row = { tier, region: region.id, title: region.title, ...summarize(samples, await profilePasses(page)) };
      rows.push(row);
      console.log(`${tier.padEnd(6)} ${region.id.padEnd(15)} ${row.fps.toFixed(1)} FPS · p95 ${row.p95Ms.toFixed(1)} ms · update ${row.cpu.update.toFixed(1)} ms · raycast ${row.cpu.raycast.toFixed(1)} ms`);
      if (row.fps < threshold) failures.push(`${tier} ${region.id}: ${row.fps.toFixed(2)} < ${threshold} FPS`);
      if (errors.length) throw new Error(errors.join('\n'));
    }
    const rates = rows.filter((row) => row.tier === tier).map((row) => row.fps);
    const ratio = Math.max(...rates) / Math.min(...rates);
    ratios[tier] = ratio;
    if (ratio > 2) failures.push(`${tier}: fastest / slowest = ${ratio.toFixed(2)} > 2`);
    await page.close();
    if (reference || process.env.SEER_REGIONS_CAPTURE) await checkLook(browser, url, tier, rows, failures, errors);
    if (errors.length) throw new Error(errors.join('\n'));
  }
} finally {
  await browser?.close();
  server?.kill();
  const path = resolve(output, 'regions.json');
  writeFileSync(path, `${JSON.stringify({
    platform: platform(), arch: arch(), browser: browser?.version(), gpu, viewport, deviceScaleFactor,
    warmupMs, sampleMs, thresholds, ratios, failures, rows,
  }, null, 2)}\n`);
  console.table(rows.map(({ tier, region, fps, p50Ms, p95Ms, info, passes, cpu }) => ({
    tier, region, fps: fps.toFixed(1), p50: p50Ms.toFixed(1), p95: p95Ms.toFixed(1),
    calls: info.calls, tris: info.tris, tex: info.textures, prog: info.programs,
    shadow: passes.shadow.ms.toFixed(2), post: passes.post.ms.toFixed(2), ray: cpu.raycast.toFixed(2),
  })));
  console.log(path);
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log('REGIONS OK');
}
