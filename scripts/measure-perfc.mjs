// Usage: node scripts/measure-perfc.mjs BASELINE_URL CURRENT_URL [--lighting-change]
// Use production builds. SEER_UNCAPPED=1 runs only unpaced rAF timings.
// --lighting-change reports authored high-tier color differences and still gates settings, silhouettes and medium scaling.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { lockQualityCamera } from '../e2e/quality.mjs';

const [baseline, current, compareMode] = process.argv.slice(2);
assert.ok(baseline && current, 'Provide the baseline and current production URLs.');
assert.ok(compareMode === undefined || compareMode === '--lighting-change', `Unknown mode: ${compareMode}`);
const lightingChange = compareMode === '--lighting-change';
const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
if (process.env.SEER_UNCAPPED) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
const viewports = [
  { width: 844, height: 390 },
  { width: 390, height: 844 },
];
const poses = ['spawn', 'ref1-replica', 'water-lookup', 'terrace-cave', 'overview'];
const downscales = [0.95, 0.90, 0.85, 0.80, 0.75];

function qualityUrl(url, tier) {
  const target = new URL(url);
  target.searchParams.set('quality', tier);
  return target.href;
}

async function launch() {
  try {
    return await chromium.launch({ headless: true, args });
  } catch (error) {
    if (!String(error).includes("Executable doesn't exist")) throw error;
    return chromium.launch({ headless: true, channel: 'chrome', args });
  }
}

async function open(browser, url, viewport, deviceScaleFactor, still) {
  const page = await browser.newPage({ viewport, deviceScaleFactor, hasTouch: true });
  if (still) {
    await page.addInitScript(() => {
      const schedule = window.requestAnimationFrame.bind(window);
      let ready = false;
      window.addEventListener('ocean-star:ready', () => { ready = true; }, { once: true });
      window.requestAnimationFrame = (fn) => schedule((now) => { if (!ready) fn(now); });
    });
  }
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) errors.push(message.text());
  });
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000, polling: 50 });
  if (still) {
    await page.waitForFunction(() => {
      const { _areaTexture, _searchTexture } = window.__seer.post.smaaPass;
      return _areaTexture.version > 0 && _searchTexture.version > 0;
    }, undefined, { polling: 50 });
  }
  return { page, errors };
}

async function capture(page, pose, scale) {
  const result = await page.evaluate(({ pose, scale }) => {
    const { oceanStar, camera, cam, post } = window.__seer;
    const { renderer, sceneRT } = post;
    const gl = renderer.getContext();
    const idle = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    if (pose !== 'spawn') oceanStar.applyPreset(pose);
    post.setRenderScale?.(scale);
    // Fix the animation clock and settle any per-camera LOD hysteresis.
    for (let i = 0; i < 4; i++) oceanStar.update(1.25, 0, camera, idle, cam);
    oceanStar.renderWaterReflection();
    post.render();

    const encode = (pixels) => {
      const chunks = [];
      for (let i = 0; i < pixels.length; i += 16384) {
        chunks.push(String.fromCharCode(...pixels.subarray(i, i + 16384)));
      }
      return btoa(chunks.join(''));
    };
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const color = encode(pixels);

    // Encode linear scene depth into two bytes without involving the color or AA passes.
    const ShaderMaterial = post.outlinePass.material.constructor;
    const RenderTarget = sceneRT.constructor;
    const Quad = post.sceneSsaoPass.fsQuad.constructor;
    const depthMaterial = new ShaderMaterial({
      uniforms: {
        depth: { value: sceneRT.depthTexture },
        near: { value: camera.near },
        far: { value: camera.far },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        #include <packing>
        uniform sampler2D depth;
        uniform float near;
        uniform float far;
        varying vec2 vUv;
        void main() {
          float z = -perspectiveDepthToViewZ(texture2D(depth, vUv).r, near, far);
          float d = floor(clamp(z / 640.0, 0.0, 1.0) * 65535.0 + 0.5);
          gl_FragColor = vec4(floor(d / 256.0) / 255.0, mod(d, 256.0) / 255.0, 0.0, 1.0);
        }
      `,
    });
    const target = new RenderTarget(width, height, { depthBuffer: false });
    const quad = new Quad(depthMaterial);
    renderer.setRenderTarget(target);
    quad.render(renderer);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    renderer.setRenderTarget(null);
    target.dispose();
    depthMaterial.dispose();
    return { width, height, color, depth: encode(pixels), camera: [...camera.position.toArray(), camera.fov] };
  }, { pose, scale });
  return { ...result, color: Buffer.from(result.color, 'base64'), depth: Buffer.from(result.depth, 'base64') };
}

function silhouetteEdges({ depth, width, height }) {
  const n = width * height;
  const edges = new Uint8Array(n);
  const z = (i) => (depth[4 * i] * 256 + depth[4 * i + 1]) * 640 / 65535;
  const mark = (p, a, neighbor) => {
    const b = z(neighbor);
    // Strong depth discontinuities on the foreground side of physical pixels.
    if (Math.abs(a - b) > Math.max(0.35, 0.10 * Math.min(a, b))) edges[a < b ? p : neighbor] = 1;
  };
  for (let p = 0; p < n; p++) {
    const a = z(p);
    if (p % width < width - 1) mark(p, a, p + 1);
    if (p + width < n) mark(p, a, p + width);
  }
  return edges;
}

function compare(before, after) {
  assert.deepEqual([after.width, after.height, after.camera], [before.width, before.height, before.camera]);
  const { width, height } = before;
  const n = width * height;
  const histogram = new Uint32Array(256);
  const { color: beforeColor } = before;
  const { color: afterColor } = after;
  for (let p = 0; p < n * 4; p += 4) {
    const diff = Math.max(
      Math.abs(beforeColor[p] - afterColor[p]),
      Math.abs(beforeColor[p + 1] - afterColor[p + 1]),
      Math.abs(beforeColor[p + 2] - afterColor[p + 2]),
    );
    histogram[diff]++;
  }
  let p99 = 0;
  let samples = histogram[0];
  while (samples < Math.ceil(n * 0.99)) samples += histogram[++p99];
  const over8 = histogram.subarray(9).reduce((sum, count) => sum + count, 0) / n;
  const a = silhouetteEdges(before);
  const b = silhouetteEdges(after);
  let edgePx = 0;
  let unmatched = 0;
  for (const [from, to] of [[a, b], [b, a]]) {
    for (let p = 0; p < n; p++) {
      if (!from[p] || to[p]) continue;
      edgePx = 1;
      if ((p % width > 0 && to[p - 1]) || (p % width < width - 1 && to[p + 1]) ||
          (p >= width && to[p - width]) || (p + width < n && to[p + width])) continue;
      unmatched++;
    }
  }
  return { p99, over8, edgePx: unmatched ? '>1' : edgePx, unmatched };
}

const percentile = (list, p) => list.sort((a, b) => a - b)[Math.ceil(list.length * p) - 1];
async function timing(page) {
  await lockQualityCamera(page);
  const data = await page.evaluate(() => new Promise((resolve) => {
    const { post, quality, camera } = window.__seer;
    const { renderer } = post;
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const pose = [...camera.matrixWorld.elements, camera.fov];
    const original = post.render;
    const frameMs = [];
    const calls = [];
    const tris = [];
    const scales = new Set();
    let frame = 0;
    let last = 0;
    renderer.info.autoReset = false;
    renderer.info.reset();
    post.render = () => {
      original.call(post);
      if (frame >= 120) {
        calls.push(renderer.info.render.calls);
        tris.push(renderer.info.render.triangles);
        scales.add(post.getStatus().adaptiveScale ?? 1);
      }
      renderer.info.reset();
    };
    const tick = (t) => {
      if (frame >= 120) frameMs.push(t - last);
      last = t;
      if (++frame === 360) {
        post.render = original;
        renderer.info.autoReset = true;
        resolve({ frameMs, calls, tris, scales: [...scales], tier: quality.tier, gpu, pose });
      } else {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  }));
  return {
    tier: data.tier, samples: data.frameMs.length, scales: data.scales, gpu: data.gpu, pose: data.pose,
    calls: percentile(data.calls, 0.5), tris: percentile(data.tris, 0.5),
    p50: percentile(data.frameMs, 0.5), p95: percentile(data.frameMs, 0.95),
  };
}

const browser = await launch();
let failures = 0;
function checkPixels(viewport, dpr, profile, pose, scale, before, after, gateColor = true) {
  const { p99, over8, edgePx, unmatched } = compare(before, after);
  const pass = unmatched === 0 && (gateColor ? p99 <= 3 && over8 <= 0.005 : true);
  if (!pass) failures++;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${viewport.width}×${viewport.height} @${dpr} ${profile} ${pose} scale=${scale} P99=${p99}/255 >8=${(over8 * 100).toFixed(3)}%${gateColor ? '' : ' (color info)'} edges=${edgePx}px (${unmatched} unmatched)`);
}

try {
  for (const viewport of viewports) {
    for (const dpr of process.env.SEER_UNCAPPED ? [] : [1, 2]) {
      // The full-quality reference keeps the same pass order, settings and depth grid.
      const reference = await open(browser, qualityUrl(baseline, 'high'), viewport, dpr, true);
      const high = await open(browser, qualityUrl(current, 'high'), viewport, dpr, true);
      if (lightingChange) {
        const highSettings = (page) => page.evaluate(() => ({
          preset: window.__seer.oceanStar.quality,
          post: window.__seer.post.getStatus(),
        }));
        assert.deepEqual(await highSettings(high.page), await highSettings(reference.page), 'high-tier settings changed');
        console.log(`PASS ${viewport.width}×${viewport.height} @${dpr} high-tier settings match main`);
      }
      for (const pose of poses) {
        const before = await capture(reference.page, pose, 1);
        const after = await capture(high.page, pose, 1);
        checkPixels(viewport, dpr, 'high vs main', pose, 1, before, after, !lightingChange);
      }
      assert.deepEqual([...reference.errors, ...high.errors], []);
      await reference.page.close();
      await high.page.close();

      // Isolate the governor's effect from the medium preset's authored visual differences.
      const medium = await open(browser, qualityUrl(current, 'medium'), viewport, dpr, true);
      for (const pose of poses) {
        const native = await capture(medium.page, pose, 1);
        for (const scale of downscales) {
          const scaled = await capture(medium.page, pose, scale);
          checkPixels(viewport, dpr, 'medium adaptive', pose, scale, native, scaled);
        }
      }
      assert.deepEqual(medium.errors, []);
      await medium.page.close();
    }

    const results = {};
    for (const [name, url, tier] of [
      ['main', baseline, 'high'], ['high', current, 'high'], ['medium', current, 'medium'], ['low', current, 'low'],
    ]) {
      const { page, errors } = await open(browser, qualityUrl(url, tier), viewport, 2, false);
      results[name] = await timing(page);
      assert.equal(results[name].tier, tier);
      assert.deepEqual(results[name].pose, results.main.pose, `${name} camera must match main`);
      assert.deepEqual(errors, []);
      await page.close();
    }
    for (const result of Object.values(results)) delete result.pose;
    console.log(JSON.stringify({ ...viewport, uncapped: Boolean(process.env.SEER_UNCAPPED), ...results }));
  }
} finally {
  await browser.close();
}
assert.equal(failures, 0, 'same-camera pixel or silhouette limit exceeded');
