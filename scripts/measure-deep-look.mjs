// A68 production capture and pixel gate. Run after npm run build.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(root, 'docs/reference/oceanstar/shots/a68-look');
const ref = readFileSync(resolve(root, 'docs/reference/oceanstar/REF7-deepwater.jpg')).toString('base64');
const viewports = { landscape: { width: 1280, height: 720 }, portrait: { width: 390, height: 844 } };
const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];

async function preview() {
  if (process.env.SEER_URL) return { base: process.env.SEER_URL };
  const port = 47000 + Math.floor(Math.random() * 1500);
  const server = spawn(process.execPath, [resolve(root, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), SEER_DIST: resolve(root, 'dist') },
    stdio: 'ignore',
  });
  const address = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 40 && server.exitCode === null; i++) {
    const response = await fetch(`${address}/api/health`, { signal: AbortSignal.timeout(1200) }).catch(() => null);
    if (response?.ok) return { base: `${address}/seer/`, server };
    await new Promise((next) => setTimeout(next, 100));
  }
  server.kill();
  throw new Error('Deep look preview failed to start. Run npm run build first.');
}

const { base, server } = await preview();
let browser;
const pageErrors = [];
try {
  browser = await chromium.launch({ args }).catch((error) => {
    if (!String(error).includes("Executable doesn't exist")) throw error;
    return chromium.launch({ channel: 'chrome', args });
  });
  const page = await browser.newPage({ viewport: viewports.landscape, hasTouch: true });
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) pageErrors.push(message.text());
  });

  async function open(scene) {
    await page.setViewportSize(viewports.landscape);
    const url = new URL(base);
    url.searchParams.set('scene', scene);
    if (scene === 'deep') url.searchParams.set('dev', '1');
    url.searchParams.set('quality', 'high');
    await page.goto(url.href, { waitUntil: 'commit', timeout: 25000 });
    await page.waitForFunction(() => window.__seer?.isReady || window.__seer?.lastLoadError, undefined, { timeout: 120000 });
    const ready = await page.evaluate(() => ({ scene: window.__seer.scene, error: window.__seer.lastLoadError }));
    assert.equal(ready.error, null);
    assert.equal(ready.scene, scene);
  }

  async function capture(orientation, deep, probes = false) {
    await page.setViewportSize(viewports[orientation]);
    const start = await page.evaluate(() => window.__frames);
    await page.waitForFunction((frame) => window.__frames >= frame + 4, start, { timeout: 60000 });
    return page.evaluate(({ deep, probes }) => {
      const { oceanStar, camera, cam, post } = window.__seer;
      if (!oceanStar.applyPreset(deep ? 'deep-overview' : 'ref4-hero', { showHero: false })) {
        throw new Error('Look camera is unavailable');
      }
      const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
      oceanStar.update(1.6, 0, camera, idle, cam);
      oceanStar.renderWaterReflection();
      post.render();
      const canvas = post.renderer.domElement;
      const png = canvas.toDataURL('image/png').split(',')[1];
      if (!probes) return { png };

      const gl = post.renderer.getContext();
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      function readFrame() {
        const pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      }
      function renderFrame() {
        post.render();
        return readFrame();
      }
      const original = readFrame();
      const rune = oceanStar.group.getObjectByName('deep-obelisk-emission');
      const engraving = oceanStar.group.getObjectByName('deep-left-table-engraving-emission');
      const engravingStart = engraving.material.color.g;
      const { visibleBubbles, visibleFish } = oceanStar.getDeepLookStatus();
      const shafts = oceanStar.group.getObjectByName('deep-volumetric-god-rays');
      const emitterMeshes = [];
      oceanStar.group.traverse((object) => {
        if (object.name.endsWith('-bloom-source')) emitterMeshes.push(object);
      });

      rune.visible = false;
      const noRune = renderFrame();
      rune.visible = true;
      oceanStar.update(4.8, 0, camera, idle, cam);
      const lowPulse = renderFrame();
      const engravingPulse = Math.abs(engravingStart - engraving.material.color.g);
      oceanStar.update(1.6, 0, camera, idle, cam);

      shafts.visible = false;
      const noShafts = renderFrame();
      shafts.visible = true;
      const sync = oceanStar.syncVolumetricUniforms;
      let noOcclusion;
      try {
        oceanStar.syncVolumetricUniforms = (...params) => {
          sync.apply(oceanStar, params);
          oceanStar.mats.shared.uHasShadowMap.value = 0;
          oceanStar.mats.shared.uUseSceneDepth.value = 0;
        };
        noOcclusion = renderFrame();
      } finally {
        oceanStar.syncVolumetricUniforms = sync;
      }

      const visibility = post.getDeepWaterVisibility();
      post.setDeepWaterVisibility(visibility * 2);
      const extendedVisibility = renderFrame();
      post.setDeepWaterVisibility(visibility);

      // Keep the visible gems, rune inlays, shafts, and surface. With the source meshes
      // hidden, enabling the bloom pass must leave these ordinary scene pixels identical.
      const bloom = post.bloomPass;
      let emptyBloom;
      let disabledBloom;
      try {
        for (const mesh of emitterMeshes) mesh.visible = false;
        emptyBloom = renderFrame();
        bloom.enabled = false;
        disabledBloom = renderFrame();
      } finally {
        bloom.enabled = true;
        for (const mesh of emitterMeshes) mesh.visible = true;
      }

      const luma = (data, i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      let runePixels = 0;
      let pulseDelta = 0;
      let availableShaft = 0;
      let cutShaft = 0;
      let fogChanged = 0;
      let emptyBloomMax = 0;
      for (let i = 0; i < original.length; i += 4) {
        const normal = luma(original, i);
        const noRay = luma(noShafts, i);
        const potentialRay = luma(noOcclusion, i) - noRay;
        if (potentialRay >= 7) {
          availableShaft++;
          if (normal - noRay < potentialRay * 0.66) cutShaft++;
        }
        if (original[i + 1] > original[i] + 20 && original[i + 2] > original[i] + 15 &&
            normal - luma(noRune, i) >= 14) {
          runePixels++;
          pulseDelta += normal - luma(lowPulse, i);
        }
        if (Math.abs(normal - luma(extendedVisibility, i)) >= 4) fogChanged++;
        for (let channel = 0; channel < 3; channel++) {
          emptyBloomMax = Math.max(emptyBloomMax, Math.abs(emptyBloom[i + channel] - disabledBloom[i + channel]));
        }
      }
      const pixels = width * height;
      return {
        png, visibility, visibleBubbles, visibleFish, engravingPulse,
        runeCoverage: runePixels / pixels,
        pulseDelta: pulseDelta / Math.max(1, runePixels),
        shaftCoverage: availableShaft / pixels,
        shaftOcclusion: cutShaft / Math.max(1, availableShaft),
        fogChanged: fogChanged / pixels,
        emptyBloomMax,
      };
    }, { deep, probes });
  }

  await open('ocean-star');
  const shallowQuality = await page.evaluate(() => window.__seer.quality);
  const shallow = {};
  for (const orientation of Object.keys(viewports)) shallow[orientation] = (await capture(orientation, false)).png;
  const shallowLife = await page.evaluate(() => {
    const { oceanStar } = window.__seer;
    const motes = oceanStar.group.getObjectByName('underwater-marine-motes');
    return {
      particles: motes.geometry.drawRange.count, size: motes.material.size,
      speed: Math.max(...oceanStar.bubbleItems.map(({ speed }) => speed)),
      schools: oceanStar.world.ecology.fishSchools.length,
      scale: Math.max(...oceanStar.world.ecology.fishSchools.map(({ scaleRange }) => scaleRange[1])),
    };
  });
  await open('deep');
  const deep = {};
  for (const orientation of Object.keys(viewports)) deep[orientation] = await capture(orientation, true, true);

  const palette = await page.evaluate(async ({ ref, shallow, deep }) => {
    const zones = [
      ['waterline', 0.40, 0.00, 0.67, 0.19],
      ['west-wall', 0.04, 0.18, 0.25, 0.75],
      ['obelisk', 0.41, 0.20, 0.57, 0.51],
      ['east-wall', 0.68, 0.25, 0.91, 0.57],
      ['trench', 0.23, 0.64, 0.73, 0.97],
    ];
    async function load(base64, format = 'png') {
      const img = new Image();
      img.src = `data:image/${format};base64,${base64}`;
      await img.decode();
      return img;
    }

    function stats(image) {
      const c = document.createElement('canvas');
      c.width = image.naturalWidth;
      c.height = image.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
      let sum = 0, samples = 0;
      const bands = Array.from({ length: 5 }, () => []);
      const saturation = [];
      const sums = zones.map(() => [0, 0]);
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          const i = 4 * (y * width + x);
          const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
          const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
          const maximum = Math.max(r, g, b);
          const chroma = maximum - Math.min(r, g, b);
          const sat = maximum ? chroma / maximum : 0;
          sum += luminance;
          samples++;
          bands[Math.floor(5 * y / height)].push(luminance);
          saturation.push(sat);
          if (!chroma) continue;
          const sector = maximum === r ? (g - b) / chroma : maximum === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
          const angle = sector * Math.PI / 3;
          for (const [n, [, x0, y0, x1, y1]] of zones.entries()) {
            if (x / width < x0 || x / width >= x1 || y / height < y0 || y / height >= y1) continue;
            sums[n][0] += Math.cos(angle) * sat;
            sums[n][1] += Math.sin(angle) * sat;
          }
        }
      }
      return {
        mean: sum / samples,
        saturation: saturation.sort((a, b) => a - b)[Math.floor(samples / 2)],
        hues: sums.map(([x, y]) => (Math.atan2(y, x) * 180 / Math.PI + 360) % 360),
        bands: bands.map((band) => {
          band.sort((a, b) => a - b);
          const trim = Math.floor(band.length * 0.15);
          const middle = band.slice(trim, band.length - trim);
          return middle.reduce((a, b) => a + b, 0) / middle.length;
        }),
      };
    }

    const shallowLand = await load(shallow.landscape);
    const deepLand = await load(deep.landscape);
    const reference = stats(await load(ref, 'jpeg'));
    const landscape = stats(deepLand);
    const portrait = stats(await load(deep.portrait));
    const baseline = { landscape: stats(shallowLand), portrait: stats(await load(shallow.portrait)) };
    const hues = Object.fromEntries(zones.map(([id], i) => {
      const delta = Math.abs(landscape.hues[i] - reference.hues[i]);
      return [id, Math.min(delta, 360 - delta)];
    }));

    const panel = document.createElement('canvas');
    const gutter = 12;
    const titleHeight = 56;
    panel.width = shallowLand.naturalWidth * 2 + gutter;
    panel.height = shallowLand.naturalHeight + titleHeight;
    const ctx = panel.getContext('2d');
    ctx.fillStyle = '#101c2a';
    ctx.fillRect(0, 0, panel.width, panel.height);
    ctx.drawImage(shallowLand, 0, titleHeight);
    ctx.drawImage(deepLand, shallowLand.naturalWidth + gutter, titleHeight);
    ctx.fillStyle = '#e7eff7';
    ctx.font = '600 25px "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
    ctx.fillText('海洋星 · 浅水区', 28, 37);
    ctx.fillText('海洋星 · 深水区', shallowLand.naturalWidth + gutter + 28, 37);
    return {
      landscape, portrait, baseline, hues, saturationRatio: landscape.saturation / reference.saturation,
      comparison: panel.toDataURL('image/png').split(',')[1],
    };
  }, { ref, shallow, deep: { landscape: deep.landscape.png, portrait: deep.portrait.png } });

  const tiers = [];
  for (const tier of ['low', 'medium', 'high']) {
    tiers.push(await page.evaluate(async (level) => {
      const quality = await window.__seer.setQuality(level);
      const look = window.__seer.oceanStar.getDeepLookStatus();
      return { quality, look };
    }, tier));
  }
  const [low, medium, high] = tiers;
  const { png: _png, ...fx } = deep.landscape;
  const { comparison, ...colors } = palette;
  console.log(JSON.stringify({
    colors, fx, portraitRuneCoverage: deep.portrait.runeCoverage,
    tiers: tiers.map(({ look, quality }) => ({ tier: quality.tier, bloom: quality.bloom, ...look })),
  }, null, 2));

  assert.ok(palette.saturationRatio >= 0.83 && palette.saturationRatio <= 1.14, 'REF7 median saturation ratio');
  for (const [region, degrees] of Object.entries(palette.hues)) assert.ok(degrees <= 25, `${region} hue delta: ${degrees.toFixed(1)}°`);
  for (const orientation of Object.keys(viewports)) {
    const reading = palette[orientation];
    assert.ok(reading.mean <= 0.75 * palette.baseline[orientation].mean, `${orientation} average brightness`);
    assert.ok(reading.bands.every((value, i) => i === 0 || value < reading.bands[i - 1]), `${orientation} vertical brightness`);
    const { runeCoverage } = deep[orientation];
    assert.ok(runeCoverage >= 0.005 && runeCoverage <= 0.04, `${orientation} visible obelisk emission covers 0.5–4%`);
  }
  assert.ok(fx.pulseDelta >= 3, 'obelisk emission pulses in the visible frame');
  assert.ok(fx.engravingPulse >= 0.04, 'stone engraving has its own subtle pulse');
  assert.ok(fx.visibleFish > 0 && fx.visibleBubbles > 0, 'animated schools and bubble instances reach the renderer');
  assert.ok(fx.shaftCoverage >= 0.003 && fx.shaftCoverage <= 0.10 && fx.shaftOcclusion >= 0.01, 'sparse beams are interrupted by the terrain');
  assert.ok(fx.emptyBloomMax <= 1, 'regular scene pixels are absent from the bloom source');
  assert.ok(fx.fogChanged >= 0.08, 'increasing visibility changes real distant scene pixels');
  assert.ok(Math.abs(fx.visibility / high.look.shallowVisibilityM - 0.6) < 0.001, 'deep fog visibility is 60% of shallow');
  assert.ok(high.look.ambientRatio >= 0.55 && high.look.ambientRatio <= 0.65, 'deep ambient intensity');
  assert.deepEqual(tiers.map(({ look }) => look.shafts), [2, 3, 5]);
  assert.deepEqual(tiers.map(({ look }) => look.shaftSamples), [4, 6, 8]);
  assert.ok(low.look.particles < medium.look.particles && medium.look.particles < high.look.particles);
  assert.ok(high.look.particles < shallowLife.particles && high.look.particleSize > shallowLife.size);
  assert.ok(high.look.bubbleRiseSpeed < shallowLife.speed * 0.65);
  assert.ok(high.look.fishSchools < shallowLife.schools && high.look.fishScaleRange.every(([min]) => min > shallowLife.scale));
  assert.deepEqual(tiers.map(({ quality }) => quality.bloom), [false, true, true]);
  for (const key of ['renderScale', 'dprCap', 'shadowMapSize', 'ssaoScale', 'dofMode', 'aa']) {
    assert.equal(high.quality[key], shallowQuality[key], `high quality setting ${key}`);
  }

  assert.deepEqual(pageErrors, []);
  mkdirSync(output, { recursive: true });
  for (const [orientation, { width, height }] of Object.entries(viewports)) {
    writeFileSync(resolve(output, `deep-${orientation}-${width}x${height}.png`), Buffer.from(deep[orientation].png, 'base64'));
  }
  writeFileSync(resolve(output, 'shallow-and-deep.png'), Buffer.from(comparison, 'base64'));
  console.log('A68 DEEP LOOK OK');
} finally {
  await browser?.close();
  server?.kill();
}
