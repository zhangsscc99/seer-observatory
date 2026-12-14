#!/usr/bin/env node
// Run after npm run build. SEER_URL can point at a different production build.
// Save comparison pixels with SEER_REGIONS_CAPTURE=1, then compare a new run
// with SEER_REGIONS_REFERENCE=<output directory from the reference run>.
// SEER_REGIONS_REFERENCE_SCENE limits baseline pixel checks to one scene.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { arch, platform, tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { connectDevice } from './fps-webdriver.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
// Compare same-camera pixels against fixed renderer commits.
const visualBaselines = process.env.SEER_REGIONS_PRE_A119 === '1'
  ? { 'ocean-star': '84ad513', deep: '5682e49' }
  : process.env.SEER_REGIONS_PRE_A120 === '1'
    ? { 'ocean-star': 'aeb8b98', deep: 'aeb8b98' }
    : process.env.SEER_REGIONS_PRE_A121 === '1'
      ? { 'ocean-star': '11631a7', deep: '11631a7' }
      : process.env.SEER_REGIONS_PRE_A122 === '1'
        ? { 'ocean-star': '11631a7', deep: '576e5d7' }
        : { 'ocean-star': '11631a7', deep: 'ef32746' };
// Keep the benchmark on the authored waypoints with the same Node support as the build.
const { outputFiles: [layout] } = await build({
  stdin: {
    resolveDir: root,
    contents: `
      export { BIOME_SPECS, sandstoneTerraceCenterU, terraceLocalToWorld } from './src/game/ocean-star.ts';
      export { DEEP_LANDMARK_GROUPS, DEEP_WATER, deepChannelCenter } from './src/game/space.ts';
      export { EFFECT_SCALES } from './src/render/render-scale.ts';
    `,
  },
  bundle: true,
  format: 'esm',
  write: false,
});
const { BIOME_SPECS, sandstoneTerraceCenterU, terraceLocalToWorld, DEEP_LANDMARK_GROUPS, DEEP_WATER, deepChannelCenter, EFFECT_SCALES } =
  await import(`data:text/javascript;base64,${Buffer.from(layout.contents).toString('base64')}`);

const reference = process.env.SEER_REGIONS_REFERENCE;
const referenceScene = process.env.SEER_REGIONS_REFERENCE_SCENE;
if (referenceScene) assert.ok(reference && ['ocean-star', 'deep'].includes(referenceScene), 'Invalid reference scene');
const expectedBuffer = { low: [1, 0.75], medium: [1.5, 0.9], high: [2, 1] };
const viewport = process.env.SEER_REGIONS_LANDSCAPE ? { width: 844, height: 390 } : { width: 390, height: 844 };
const deviceScaleFactor = 2;
const warmupMs = 1400;
const sampleMs = 1800;
const args = ['--no-sandbox'];
if (process.env.SEER_SWIFTSHADER) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else if (platform() === 'darwin') args.push('--use-gl=angle', '--use-angle=metal');
const cpuSlowdown = Number(process.env.SEER_CPU_SLOWDOWN ?? 1);
assert.ok([1, 4, 6].includes(cpuSlowdown), 'SEER_CPU_SLOWDOWN must be 1, 4 or 6');
if (!process.env.SEER_FPS_PACED) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
function deepRegion(id, title, landmark, index = 0) {
  const { route } = DEEP_LANDMARK_GROUPS[landmark];
  const [x, z] = route[index];
  return { id, title, scene: 'deep', at: { x, z }, toward: route[index + 1] };
}

export const regions = [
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
].filter(({ id }) => !process.env.SEER_REGIONS_ONLY || process.env.SEER_REGIONS_ONLY.split(',').includes(id));
assert.ok(regions.length, 'No selected regions');

async function preview(dist) {
  const socket = createServer();
  await new Promise((yes, no) => socket.once('error', no).listen(0, '127.0.0.1', yes));
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  const server = spawn(process.execPath, [resolve(root, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), SEER_DIST: dist },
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

async function baselinePreview(revision) {
  const dir = mkdtempSync(resolve(tmpdir(), 'seer-fps-reference-'));
  try {
    const archive = resolve(dir, 'reference.tar');
    execFileSync('git', ['archive', '--output', archive, revision, 'src', 'public', 'assets',
      'assets-src/models/pets', 'index.html', 'vite.config.ts', 'tsconfig.json', 'package.json'], { cwd: root });
    execFileSync('tar', ['-xf', archive, '-C', dir]);
    symlinkSync(resolve(root, 'node_modules'), resolve(dir, 'node_modules'), 'dir');
    execFileSync(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: dir, stdio: 'ignore' });
    return { ...await preview(resolve(dir, 'dist')), dir, revision };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`Could not build reference ${revision}. Provide SEER_FPS_BASELINE_URL or SEER_REGIONS_REFERENCE.`, { cause: error });
  }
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
    return {
      scene, tier: quality.tier, error: lastLoadError, gpu: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      ua: navigator.userAgent, touch: navigator.maxTouchPoints, msaa: gl.getContextAttributes().antialias,
    };
  });
  assert.equal(state.error, null);
  assert.equal(state.scene, scene);
  assert.equal(state.tier, tier);
  return state;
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

export function placePlayer({ at, toward }) {
  const { oceanStar, cam } = window.__seer;
  oceanStar.resetToSpawn(cam);
  if (!at) return;
  const heading = Math.PI + Math.atan2(toward[0] - at.x, at.z - toward[1]);
  oceanStar.teleportTo(at.x, at.z, heading, cam);
}

function sampleFrameTimes(page, syncGpu) {
  return page.evaluate(({ sampleMs, syncGpu }) => new Promise((done, fail) => {
    const { post, camera, walker, oceanStar } = window.__seer;
    const { renderer } = post;
    const gl = renderer.getContext();
    const pixel = syncGpu ? new Uint8Array(4) : undefined;
    const autoReset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    const update = oceanStar.update;
    oceanStar.update = function (...args) {
      renderer.info.reset();
      return update.apply(this, args);
    };
    const frameMs = [];
    const calls = [];
    const tris = [];
    let previous = 0;
    let lastFrame = window.__frames;
    let elapsed = 0;
    let request;
    function cleanup() {
      window.cancelAnimationFrame(request);
      oceanStar.update = update;
      renderer.info.autoReset = autoReset;
      renderer.info.reset();
    }
    const timer = setTimeout(() => finish(true), 45000);
    function observe(timestamp) {
      if (window.__frames !== lastFrame && !document.hidden) {
        lastFrame = window.__frames;
        // Desktop throughput uses a completed backbuffer with an actual readback.
        // The device gate observes its native rAF clock without any GPU sync.
        if (pixel) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const now = pixel ? performance.now() : timestamp;
        if (now > previous && previous) {
          frameMs.push(now - previous);
          elapsed += now - previous;
          calls.push(renderer.info.render.calls);
          tris.push(renderer.info.render.triangles);
        }
        previous = now;
      }
      if (frameMs.length >= 12 && elapsed >= sampleMs) finish(false);
      else request = requestAnimationFrame(observe);
    }
    function finish(timedOut) {
      clearTimeout(timer);
      cleanup();
      if (!frameMs.length) {
        fail(new Error('No rendered frame intervals sampled'));
        return;
      }
      done({
        frameMs, calls, tris, timedOut,
        player: [walker.x, walker.y, walker.z],
        camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
        buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        css: [renderer.domElement.clientWidth, renderer.domElement.clientHeight],
        dpr: window.devicePixelRatio,
        hudFps: document.getElementById('osFps')?.textContent,
        zone: document.getElementById('osZoneText')?.textContent,
      });
    }
    request = requestAnimationFrame(observe);
  }), { sampleMs, syncGpu });
}

// Fences in a separate set of frames keep pass attribution out of the FPS gate.
function profilePasses(page) {
  return page.evaluate((fences) => new Promise((done, fail) => {
    const { oceanStar, camera, post, hud } = window.__seer;
    const { renderer, sceneRT } = post;
    const gl = renderer.getContext();
    const timer = fences ? null : gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const storage = new ArrayBuffer(4 * Float32Array.BYTES_PER_ELEMENT);
    const pixels = new Map([
      [gl.UNSIGNED_BYTE, new Uint8Array(storage)], [gl.HALF_FLOAT, new Uint16Array(storage)],
      [gl.FLOAT, new Float32Array(storage)], [gl.UNSIGNED_INT, new Uint32Array(storage)],
    ]);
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
          const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
          const format = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT);
          if (pixels.has(type)) gl.readPixels(0, 0, 1, 1, format, type, pixels.get(type));
          else gl.finish();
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
    withCpu('transforms', post.scene, 'updateMatrixWorld');
    withCpu('hud', hud, 'setMoveState');
    if (hud.quality) withCpu('hud', hud.quality, 'recordFrame');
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
      if (!this.quality.reflectionSize) return original.apply(this, args);
      return stage('reflection', () => original.apply(this, args));
    });
    wrap(renderer, 'render', function (original, args) {
      if (phase !== 'ssao' || args[1] !== camera || renderer.getRenderTarget() !== sceneRT) return original.apply(this, args);
      return stage('scene', () => original.apply(this, args));
    });
    for (const [name, pass] of Object.entries({
      ssao: post.sceneSsaoPass, water: post.deepWaterPass, rays: post.godRayPass,
      outline: post.outlinePass, bloom: post.bloomPass, gradeDof: post.colorGradePass,
      smaa: post.smaaPass, output: post.outputPass, fxaa: post.fxaaPass,
    })) wrap(pass, 'render', function (original, args) {
      return stage(name, () => original.apply(this, args));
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
        else done({ frames, timing: timer ? 'GPU timer query' : 'GPU readback wall time' });
      }
      collect();
    });
  }), process.env.SEER_REGIONS_GPU_FENCES === '1');
}

function percentile(values, p) {
  return values.slice().sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}

function summarize(samples, profile) {
  const { frameMs, calls, tris, ...pose } = samples;
  const result = {
    ...pose, fps: frameMs.length * 1000 / frameMs.reduce((sum, ms) => sum + ms, 0),
    samples: frameMs.length, p50Ms: percentile(frameMs, 0.5), p95Ms: percentile(frameMs, 0.95),
    p99Ms: percentile(frameMs, 0.99), maxMs: Math.max(...frameMs), frameMs,
    info: { calls: percentile(calls, 0.5), tris: percentile(tris, 0.5) },
  };
  if (!profile) return result;
  const { frames, timing } = profile;
  const median = (read) => percentile(frames.map(read), 0.5);
  const passes = Object.fromEntries(['scene', 'shadow', 'post', 'reflection', 'ssao', 'water', 'rays',
    'outline', 'bloom', 'gradeDof', 'smaa', 'output', 'fxaa'].map((name) => [
    name, Object.fromEntries(['calls', 'tris', 'ms'].map((key) => [key, median((frame) => frame.passes[name]?.[key] ?? 0)])),
  ]));
  const cpu = Object.fromEntries(['update', 'raycast', 'instanceSelection', 'ecology', 'transforms', 'sort', 'hud'].map((name) => [name, median((frame) => frame.cpu[name] ?? 0)]));
  const rayMeshes = Object.fromEntries([...new Set(frames.flatMap((frame) => Object.keys(frame.rayMeshes)))].map((name) => {
    const triangles = frames.find((frame) => frame.rayMeshes[name])?.rayMeshes[name].triangles;
    return [name, { triangles, ...Object.fromEntries(['calls', 'ms'].map((key) => [key, median((frame) => frame.rayMeshes[name]?.[key] ?? 0)])) }];
  }));
  const info = Object.fromEntries(['textures', 'programs', 'transparent', 'transparentItems', 'instanceDraws', 'instances', 'adaptiveScale']
    .map((key) => [key, median((frame) => frame[key] ?? 0)]));
  return { ...result, timing, info: { ...result.info, ...info }, passes, cpu, rayMeshes };
}

async function capturePixels(page, region, scale = 1) {
  await page.evaluate(placePlayer, region);
  return page.evaluate((scale) => {
    const { oceanStar, cam, camera, post } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false };
    post.setRenderScale(scale);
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
  }, scale);
}

// Only the built-in 84ad513 reference predates A109. Apply its expected HSV
// adjustment before FXAA, 8-bit quantization and overlays, just like the game.
// This independent reference scales distances from HSV V, then restores luma.
function gradeArchivedOutput() {
  const { material } = window.__seer.post.outputPass;
  material.fragmentShader = material.fragmentShader.replace('void main() {', 'void archivedOutput() {') + `
    void main() {
      archivedOutput();
      vec3 c = gl_FragColor.rgb;
      float v = max(c.r, max(c.g, c.b));
      if (v <= 0.0) return;
      float s = 1.0 - min(c.r, min(c.g, c.b)) / v;
      float gain = mix(1.06, 1.0, smoothstep(0.74, 0.84, s));
      const vec3 weights = vec3(0.299, 0.587, 0.114);
      float y = dot(c, weights);
      // Reduce the requested S if restoring luma would push V above 1.
      float maxGain = v * (1.0 - y) / max(v - y, 1e-5);
      vec3 graded = mix(vec3(v), c, min(gain, maxGain));
      gl_FragColor.rgb = graded * (y / dot(graded, weights));
    }
  `;
  material.needsUpdate = true;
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

async function checkLook(browser, url, baselines, output, tier, rows, failures, errors) {
  const capture = process.env.SEER_REGIONS_CAPTURE === '1';
  async function newStillPage() {
    const page = await browser.newPage({ viewport, deviceScaleFactor, hasTouch: true });
    watchErrors(page, errors);
    await page.addInitScript(() => {
      const schedule = window.requestAnimationFrame.bind(window);
      let ready = false;
      window.addEventListener('ocean-star:ready', () => { ready = true; }, { once: true });
      window.requestAnimationFrame = (fn) => schedule((time) => { if (!ready) fn(time); });
    });
    return page;
  }
  const page = await newStillPage();
  let beforePage;
  try {
    if (baselines.size) beforePage = await newStillPage();
    let loadedScene;
    for (const region of regions) {
      const scene = region.scene ?? 'ocean-star';
      const baseline = baselines.get(scene);
      const compare = baseline || (reference && (!referenceScene || scene === referenceScene));
      if (!compare && !capture) continue;
      if (scene !== loadedScene) {
        await open(page, url, scene, tier);
        if (baseline) {
          await open(beforePage, baseline.url, scene, tier);
          if (baseline.revision === '84ad513') await beforePage.evaluate(gradeArchivedOutput);
        }
        loadedScene = scene;
      }
      const shot = await capturePixels(page, region);
      const name = `${tier}-${region.id}-pixels.json`;
      if (compare) {
        const row = rows.find((row) => row.tier === tier && row.region === region.id);
        const before = baseline ? await capturePixels(beforePage, region) : JSON.parse(readFileSync(resolve(reference, name), 'utf8'));
        const diff = comparePixels(before, shot);
        row.pixels = diff;
        const check = ({ p99, over8, cameraDelta }, label) => {
          if (p99 > 3 || over8 > 0.005 || cameraDelta > 1e-6) {
            failures.push(`${tier} ${region.id} ${label}: P99=${p99}, >8/255=${(over8 * 100).toFixed(3)}%, camera Δ=${cameraDelta}`);
          }
        };
        check(diff, 'preset');
        if (tier === 'medium') {
          row.adaptiveChecks = [];
          for (const scale of EFFECT_SCALES) {
            if (scale === 1) continue;
            const adaptive = comparePixels(before, await capturePixels(page, region, scale));
            check(adaptive, `adaptive scale ${scale}`);
            row.adaptiveChecks.push({ scale, ...adaptive });
          }
          row.adaptivePixels = Object.fromEntries(['p99', 'over8', 'cameraDelta']
            .map((key) => [key, Math.max(...row.adaptiveChecks.map((entry) => entry[key]))]));
        }
      }
      if (capture) writeFileSync(resolve(output, name), JSON.stringify(shot));
    }
  } finally {
    await page.close();
    await beforePage?.close();
  }
}

function watchErrors(page, errors) {
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) errors.push(message.text());
  });
}

export async function runRegions({ report = 'regions', detailed = true } = {}) {
  const output = resolve(process.env.SEER_REGIONS_OUT ?? resolve(root, `data/ocean-star-${report}`));
  const device = process.env.SEER_FPS_DEVICE;
  const diagnostic = process.env.SEER_FPS_DIAGNOSTIC === '1';
  const paced = Boolean(device || process.env.SEER_FPS_PACED);
  const refreshHz = Number(process.env.SEER_FPS_REFRESH_HZ ?? (paced ? NaN : 120));
  const syncGpu = !paced && !process.env.SEER_FPS_SUBMISSION_ONLY;
  assert.ok(Number.isFinite(refreshHz) && refreshHz >= 60, 'Paced runs need SEER_FPS_REFRESH_HZ >= 60');
  assert.ok(diagnostic || regions.length >= 8, 'At least 8 regions are required for the gate');
  assert.ok(diagnostic || !process.env.SEER_REGIONS_ONLY, 'Filtering regions requires SEER_FPS_DIAGNOSTIC=1');
  assert.ok(diagnostic || !referenceScene, 'Filtering visual references requires SEER_FPS_DIAGNOSTIC=1');
  assert.ok(diagnostic || paced || syncGpu, 'Submission-only sampling requires SEER_FPS_DIAGNOSTIC=1');
  assert.ok(diagnostic || cpuSlowdown === 1, 'CPU slowdown requires SEER_FPS_DIAGNOSTIC=1');
  const p95At60Ms = 16.7; // 16.666… ms rounded upward to a tenth for timer quantization.
  const thresholds = {
    low: refreshHz >= 120 ? { fps: 120 } : { fps: 60, p95Ms: p95At60Ms },
    medium: { fps: 90 }, high: { fps: 60, p95Ms: p95At60Ms },
  };
  mkdirSync(output, { recursive: true });
  const rows = [];
  const failures = [];
  let browser;
  let browserVersion;
  let mobile;
  let runtime;
  let target;
  const baselines = new Map();
  try {
    if (device) {
      assert.ok(['iphone-safari', 'android-chrome'].includes(device), 'Unknown physical device target');
      assert.ok(process.env.SEER_URL && process.env.SEER_FPS_WEBDRIVER && process.env.SEER_FPS_CAPABILITIES, 'Physical runs need SEER_URL, SEER_FPS_WEBDRIVER and SEER_FPS_CAPABILITIES');
      assert.ok(cpuSlowdown === 1, 'Physical runs use the native CPU');
      mobile = await connectDevice(process.env.SEER_FPS_WEBDRIVER, JSON.parse(process.env.SEER_FPS_CAPABILITIES));
      browserVersion = mobile.browserVersion;
    } else {
      browser = await chromium.launch({ channel: 'chrome', args }).catch((error) => {
        if (!/executable.*(exist|found)|distribution.*not found/i.test(String(error))) throw error;
        return chromium.launch({ args });
      });
      browserVersion = browser.version();
    }
    target = process.env.SEER_URL ? { url: process.env.SEER_URL }
      : await preview(resolve(process.env.SEER_DIST ?? resolve(root, 'dist')));
    if (browser && detailed && !reference) {
      for (const scene of new Set(regions.map(({ scene }) => scene ?? 'ocean-star'))) {
        if (process.env.SEER_FPS_BASELINE_URL) baselines.set(scene, { url: process.env.SEER_FPS_BASELINE_URL });
        else if (!diagnostic) baselines.set(scene, await baselinePreview(visualBaselines[scene]));
      }
    }
    for (const [tier, threshold] of Object.entries(thresholds)) {
      const page = mobile?.page ?? await browser.newPage({ viewport, deviceScaleFactor, hasTouch: true, isMobile: true });
      const errors = [];
      if (browser) watchErrors(page, errors);
      try {
        if (cpuSlowdown > 1) {
          const cdp = await page.context().newCDPSession(page);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuSlowdown });
        }
        let loadedScene;
        for (const region of regions) {
          const scene = region.scene ?? 'ocean-star';
          if (scene !== loadedScene) {
            runtime = await open(page, target.url, scene, tier);
            loadedScene = scene;
            if (device === 'iphone-safari') assert.match(runtime.ua, /iPhone.*Version\/[\d.]+.*Safari\//);
            if (device === 'android-chrome') assert.match(runtime.ua, /Android.*Chrome\//);
            if (device) assert.ok(runtime.touch, 'Touch input was not detected on the device');
            if (!diagnostic) assert.doesNotMatch(runtime.gpu, /SwiftShader|llvmpipe|software/i, 'Hardware WebGL is required');
          }
          await place(page, region);
          const samples = await sampleFrameTimes(page, syncGpu);
          if (region.at) {
            const [x, , z] = samples.player;
            assert.ok(Math.hypot(x - region.at.x, z - region.at.z) < 0.1, `${region.id}: player left the sampled location`);
          }
          const [cap, scale] = expectedBuffer[tier];
          assert.deepEqual(samples.buffer, samples.css.map((side) => Math.floor(side * (Math.min(samples.dpr, cap) * scale))),
            `${tier} ${region.id}: unexpected drawing buffer size`);
          const profile = detailed && browser && !samples.timedOut ? await profilePasses(page) : undefined;
          const row = { tier, region: region.id, title: region.title, ...summarize(samples, profile) };
          rows.push(row);
          if (browser && detailed && tier === 'medium' && region.id === 'terrace-cave' && viewport.width < viewport.height) {
            assert.equal(samples.zone, '右台地区 · 层叠砂岩与水晶洞口');
            assert.match(samples.hudFps, /^\d+ FPS$/);
            await page.screenshot({ path: resolve(output, 'terrace-cave-390x844.png'), scale: 'css', timeout: 60000 });
          }
          console.log(`${tier.padEnd(6)} ${region.id.padEnd(15)} ${row.fps.toFixed(1)} FPS · p95 ${row.p95Ms.toFixed(1)} ms · ${row.info.calls} calls / ${row.info.tris} tris`);
          if (row.timedOut) failures.push(`${tier} ${region.id}: only ${row.samples} samples before timeout`);
          if (row.fps < threshold.fps) failures.push(`${tier} ${region.id}: ${row.fps.toFixed(2)} < ${threshold.fps} FPS`);
          if (threshold.p95Ms && row.p95Ms > threshold.p95Ms) failures.push(`${tier} ${region.id}: P95 ${row.p95Ms.toFixed(2)} > ${threshold.p95Ms} ms`);
          if (errors.length) throw new Error(errors.join('\n'));
        }
      } finally {
        if (browser) await page.close();
      }
      if (browser && detailed && (baselines.size || reference || process.env.SEER_REGIONS_CAPTURE)) {
        await checkLook(browser, target.url, baselines, output, tier, rows, failures, errors);
        if (errors.length) throw new Error(errors.join('\n'));
      }
    }
  } catch (error) {
    failures.push(error.stack ?? String(error));
  } finally {
    await mobile?.page.close().catch((error) => failures.push(String(error)));
    await browser?.close();
    target?.server?.kill();
    for (const baseline of baselines.values()) {
      baseline.server?.kill();
      if (baseline.dir) rmSync(baseline.dir, { recursive: true, force: true });
    }
    const path = resolve(output, `${report}.json`);
    writeFileSync(path, `${JSON.stringify({
      platform: platform(), arch: arch(), browser: browserVersion, runtime,
      device: device ?? 'desktop-chrome', diagnostic, viewport: device ? undefined : viewport, cpuSlowdown,
      clock: paced ? 'display-paced RAF' : syncGpu ? 'unpaced RAF with GPU readback' : 'unpaced RAF', refreshHz,
      visualBaseline: reference ?? process.env.SEER_FPS_BASELINE_URL ??
        (baselines.size ? Object.fromEntries([...baselines].map(([scene, baseline]) => [scene, baseline.revision])) : undefined),
      warmupMs, sampleMs, thresholds, failures, rows,
    }, null, 2)}\n`);
    console.table(rows.map(({ tier, region, fps, p50Ms, p95Ms, p99Ms, info, pixels }) => ({
      tier, region, fps: fps.toFixed(1), p50: p50Ms.toFixed(2), p95: p95Ms.toFixed(2), p99: p99Ms.toFixed(2),
      calls: info.calls, tris: info.tris, pixelP99: pixels?.p99,
      over8: pixels ? `${(pixels.over8 * 100).toFixed(3)}%` : undefined,
    })));
    console.log(path);
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
  } else console.log(`${report.toUpperCase()} ${diagnostic ? 'DIAGNOSTIC COMPLETE' : 'OK'}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runRegions();
