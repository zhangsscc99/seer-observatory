#!/usr/bin/env node
// A121 deep-water dreamy capture, side-by-side comparison, video recording, and pixel/perf quantification.
// Usage:
//   node scripts/shoot-a121-dreamy.mjs --phase before
//   node scripts/shoot-a121-dreamy.mjs --phase after [--video]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const shotsRoot = resolve(root, 'docs/reference/oceanstar/shots/a121');
const phaseIdx = process.argv.indexOf('--phase');
const phase = phaseIdx >= 0 ? process.argv[phaseIdx + 1] : 'before';
assert.ok(phase === 'before' || phase === 'after', '--phase must be before or after');
const recordVideo = process.argv.includes('--video');
const dist = resolve(process.env.SEER_DIST ?? resolve(root, 'dist'));
const outDir = resolve(shotsRoot, phase);
const compareDir = resolve(shotsRoot, 'compare');

const PORTRAIT = { width: 390, height: 844 };

// 8 fixed portrait 390x844 views covering the 6 required deep-water landmarks + crystal ledge + luminous fungi/arch.
export const A121_VIEWS = [
  {
    id: '01-entrance',
    title: '入口',
    from: [1.0, -11.4, 21.4],
    to: [-0.6, -13.8, 4.0],
    fov: 58,
  },
  {
    id: '02-canyon',
    title: '峡谷夹道',
    from: [-0.6, -14.2, 6.2],
    to: [0.6, -16.2, -13.5],
    fov: 58,
  },
  {
    id: '03-pillars',
    title: '石柱林',
    from: [2.8, -19.2, -12.5],
    to: [-4.8, -21.2, -26.5],
    fov: 56,
  },
  {
    id: '04-crystal-cave',
    title: '水晶洞',
    from: [2.2, -9.8, 17.5],
    to: [6.4, -12.0, 9.5],
    fov: 54,
  },
  {
    id: '05-obelisk',
    title: '符文方尖碑',
    from: [1.7, -12.3, 1.0],
    to: [-1.25, -13.7, -13.0],
    fov: 55,
  },
  {
    id: '06-overview',
    title: '远景总览',
    from: [5.8, -6.3, 25.8],
    to: [0.8, -9.1, -13.0],
    fov: 62,
  },
  {
    id: '07-fissure-arch',
    title: '深渊裂隙',
    from: [1.8, -19.2, -16.5],
    to: [2.6, -23.2, -32.5],
    fov: 56,
  },
  {
    id: '08-fungi-arch',
    title: '发光菌落',
    from: [-1.2, -12.2, 10.8],
    to: [-5.8, -15.4, 3.8],
    fov: 56,
  },
];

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
    env: { ...process.env, PORT: String(port), SEER_DIST: dist },
    stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}/seer/`;
  for (let i = 0; i < 50 && server.exitCode === null; i++) {
    const res = await fetch(new URL('api/health', url), { signal: AbortSignal.timeout(800) }).catch(() => null);
    if (res?.ok) return { url, server };
    await new Promise((r) => setTimeout(r, 100));
  }
  server.kill();
  throw new Error('Preview server failed to start');
}

async function openScene(page, base, scene, tier = 'high') {
  const url = new URL(base);
  url.searchParams.set('scene', scene);
  if (scene === 'deep') url.searchParams.set('dev', '1');
  url.searchParams.set('quality', tier);
  await page.goto(url.href, { waitUntil: 'commit', timeout: 30000 });
  await page.waitForFunction(() => window.__seer?.isReady || window.__seer?.lastLoadError, undefined, { timeout: 120000 });
  const res = await page.evaluate(() => ({ scene: window.__seer.scene, err: window.__seer.lastLoadError }));
  assert.equal(res.err, null);
  assert.equal(res.scene, scene);
}

async function captureView(page, view, timeSec = 1.6) {
  const startFrame = await page.evaluate((v) => {
    const { oceanStar, post, scene } = window.__seer;
    if (v) oceanStar.setCamera(v.from, v.to, v.fov, false, scene === 'ocean-star' ? 'core' : undefined);
    else if (!oceanStar.applyPreset('ref4-hero', { showHero: false })) throw new Error('Shallow preset unavailable');
    post.setRenderScale(1);
    return window.__frames;
  }, view);

  await page.waitForFunction((start) => {
    if (window.__frames < start + 24) return false;
    const status = window.__seer.oceanStar.getStreamingStatus();
    return !status.activeFade && status.resources.every((r) => !r.inFlight);
  }, startFrame, { polling: 100, timeout: 60000 });

  return page.evaluate((t) => {
    const { oceanStar, camera, cam, post } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    post.setRenderScale(1);
    for (let i = 0; i < 4; i++) oceanStar.update(t, 0, camera, idle, cam);
    oceanStar.renderWaterReflection();
    post.render();

    const canvas = post.renderer.domElement;
    const png = canvas.toDataURL('image/png').split(',')[1];
    const { width, height } = canvas;
    const gl = post.renderer.getContext();
    const data = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);

    const lumaHist = new Uint32Array(256);
    const satArr = [];
    const bandLuma = [0, 0, 0, 0, 0];
    const bandCount = [0, 0, 0, 0, 0];
    let lumaSum = 0;
    let satSum = 0;
    let darkCount = 0;
    let deepDarkCount = 0;
    let brightCount = 0;
    let nearWhiteCount = 0;
    let overSatCount = 0;
    const hues = {
      goldWarm: 0,   // 25..65
      emerald: 0,    // 125..165
      cyanAqua: 0,   // 165..200
      blueIndigo: 0, // 200..250
      violetPink: 0, // 250..345
      other: 0,
      chromaTotal: 0,
    };

    const n = width * height;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const px = i / 4;
      const y = height - 1 - Math.floor(px / width);
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const li = Math.min(255, Math.max(0, Math.round(luma)));
      lumaHist[li]++;
      lumaSum += luma;
      const band = Math.min(4, Math.floor((y / height) * 5));
      bandLuma[band] += luma;
      bandCount[band]++;

      if (luma < 45) darkCount++;
      if (luma < 25) deepDarkCount++;
      if (luma >= 200) brightCount++;
      if (luma >= 235) nearWhiteCount++;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const chroma = max - min;
      const sat = max > 0 ? chroma / max : 0;
      satSum += sat;
      satArr.push(sat);
      if (sat > 0.85) overSatCount++;

      if (max >= 50 && sat >= 0.18 && chroma > 0) {
        hues.chromaTotal++;
        const angle = max === r ? (g - b) / chroma : max === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
        const hue = (angle * 60 + 360) % 360;
        if (hue >= 25 && hue <= 65) hues.goldWarm++;
        else if (hue >= 125 && hue < 165) hues.emerald++;
        else if (hue >= 165 && hue < 200) hues.cyanAqua++;
        else if (hue >= 200 && hue < 250) hues.blueIndigo++;
        else if (hue >= 250 && hue <= 345) hues.violetPink++;
        else hues.other++;
      }
    }

    const pct = (hist, frac) => {
      const limit = n * frac;
      let acc = 0;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= limit) return v;
      }
      return 255;
    };
    satArr.sort((a, b) => a - b);
    const satPct = (f) => satArr[Math.min(satArr.length - 1, Math.floor(satArr.length * f))];
    const denom = Math.max(1, hues.chromaTotal);

    return {
      png,
      metrics: {
        width,
        height,
        meanLuma: +(lumaSum / n).toFixed(2),
        medianLuma: pct(lumaHist, 0.5),
        p10Luma: pct(lumaHist, 0.1),
        p25Luma: pct(lumaHist, 0.25),
        p75Luma: pct(lumaHist, 0.75),
        p90Luma: pct(lumaHist, 0.9),
        p99Luma: pct(lumaHist, 0.99),
        lumaSpreadP90P10: pct(lumaHist, 0.9) - pct(lumaHist, 0.1),
        darkFracLt45: +(darkCount / n).toFixed(4),
        deepDarkFracLt25: +(deepDarkCount / n).toFixed(4),
        brightFracGe200: +(brightCount / n).toFixed(4),
        nearWhiteFracGe235: +(nearWhiteCount / n).toFixed(4),
        meanSat: +(satSum / n).toFixed(4),
        medianSat: +satPct(0.5).toFixed(4),
        p90Sat: +satPct(0.9).toFixed(4),
        overSatFracGt85: +(overSatCount / n).toFixed(4),
        verticalBands: bandLuma.map((s, idx) => +(s / Math.max(1, bandCount[idx])).toFixed(1)),
        hueShares: {
          goldWarm: +(hues.goldWarm / denom).toFixed(4),
          emerald: +(hues.emerald / denom).toFixed(4),
          cyanAqua: +(hues.cyanAqua / denom).toFixed(4),
          blueIndigo: +(hues.blueIndigo / denom).toFixed(4),
          violetPink: +(hues.violetPink / denom).toFixed(4),
          other: +(hues.other / denom).toFixed(4),
        },
        huePixelFracs: {
          goldWarm: +(hues.goldWarm / n).toFixed(4),
          emerald: +(hues.emerald / n).toFixed(4),
          cyanAqua: +(hues.cyanAqua / n).toFixed(4),
          blueIndigo: +(hues.blueIndigo / n).toFixed(4),
          violetPink: +(hues.violetPink / n).toFixed(4),
        },
      },
    };
  }, timeSec);
}

async function measureDeepTelemetry(page) {
  return page.evaluate(() => {
    const { oceanStar, post } = window.__seer;
    const look = oceanStar.getDeepLookStatus();
    const world = oceanStar.getWorldBuildReport();
    const pets = oceanStar.getPetStatus ? oceanStar.getPetStatus() : null;
    let beierCount = 0;
    let liyayuCount = 0;
    let yanhuohouCount = 0;
    const wildList = oceanStar.deep?.pets?.wildPets ?? [];
    for (const w of wildList) {
      if (w.speciesId === 'beier') beierCount++;
      if (w.speciesId === 'liyayu') liyayuCount++;
    }
    if (oceanStar.deep?.pets?.companion) yanhuohouCount = 1;

    // Count bioluminescent / particle draw ranges in deep scene
    const pointsInfo = [];
    oceanStar.deep?.root?.traverse((obj) => {
      if (obj.isPoints) {
        const count = obj.geometry.drawRange?.count ?? obj.geometry.attributes.position?.count ?? 0;
        const maxCount = obj.geometry.attributes.position?.count ?? 0;
        pointsInfo.push({ name: obj.name, drawCount: Math.min(count, maxCount), totalCount: maxCount, visible: obj.visible });
      }
    });

    const raysObj = oceanStar.group.getObjectByName('deep-volumetric-god-rays');
    return {
      visibilityM: post.getDeepWaterVisibility(),
      look,
      worldParticles: world.particles,
      transparentSystems: world.transparentSystems,
      instances: world.instances,
      terrainInstances: world.terrainInstances,
      shaftCount: raysObj ? raysObj.count : 0,
      pointsInfo,
      beierCount,
      liyayuCount,
      yanhuohouCount,
      petsSummary: pets ? { wildCount: pets.wildCount, species: pets.species } : null,
      info: { calls: post.renderer.info.render.calls, tris: post.renderer.info.render.triangles },
    };
  });
}

async function sampleAvgFrameMs(page, view, sampleCount = 90) {
  await page.evaluate((v) => {
    const { oceanStar, post } = window.__seer;
    oceanStar.setCamera(v.from, v.to, v.fov, false);
    post.setRenderScale(1);
  }, view);
  await page.waitForTimeout(300);
  return page.evaluate((n) => new Promise((done) => {
    const { post, camera, cam, oceanStar } = window.__seer;
    const gl = post.renderer.getContext();
    const px = new Uint8Array(4);
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    const times = [];
    let i = 0;
    let t = 1.6;
    function step() {
      const t0 = performance.now();
      oceanStar.update(t, 0.016, camera, idle, cam);
      oceanStar.renderWaterReflection();
      post.render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      times.push(performance.now() - t0);
      t += 0.016;
      if (++i < n) requestAnimationFrame(step);
      else {
        times.sort((a, b) => a - b);
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        const p50 = times[Math.floor(times.length * 0.5)];
        const p95 = times[Math.floor(times.length * 0.95)];
        done({
          avgMs: +avg.toFixed(3),
          p50Ms: +p50.toFixed(3),
          p95Ms: +p95.toFixed(3),
          calls: post.renderer.info.render.calls,
          tris: post.renderer.info.render.triangles,
        });
      }
    }
    requestAnimationFrame(step);
  }), sampleCount);
}

async function buildSideBySide(page, beforeB64, afterB64, title) {
  return page.evaluate(async ({ beforeB64, afterB64, title }) => {
    const load = async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      return img;
    };
    const [b, a] = await Promise.all([load(beforeB64), load(afterB64)]);
    const gutter = 10;
    const header = 44;
    const c = document.createElement('canvas');
    c.width = b.naturalWidth * 2 + gutter;
    c.height = b.naturalHeight + header;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#091524';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(b, 0, header);
    ctx.drawImage(a, b.naturalWidth + gutter, header);
    ctx.fillStyle = '#e8f4ff';
    ctx.font = '600 18px "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
    ctx.fillText(`${title} · 改前`, 14, 29);
    ctx.fillText(`${title} · 改后 (A121)`, b.naturalWidth + gutter + 14, 29);
    return c.toDataURL('image/png').split(',')[1];
  }, { beforeB64, afterB64, title });
}

async function capturePortraitVideo(page, outVideoPath) {
  // Capture 180 frames (6 seconds @ 30fps) gliding smoothly through the canyon from entrance -> fungi/arch -> obelisk -> pillars -> crystal cave.
  const keyframes = [
    { t: 0.0, from: [4.2, -7.2, 23.8], to: [0.4, -10.4, -10.0], fov: 60 },
    { t: 0.22, from: [0.5, -12.0, 15.0], to: [-0.8, -14.2, -3.5], fov: 58 },
    { t: 0.48, from: [-0.8, -13.6, 4.2], to: [-1.4, -14.4, -13.0], fov: 56 },
    { t: 0.74, from: [1.6, -17.6, -10.5], to: [-3.8, -20.0, -25.0], fov: 56 },
    { t: 1.0, from: [-2.8, -20.2, -18.5], to: [-9.2, -22.2, -26.0], fov: 56 },
  ];
  const frameDir = resolve(shotsRoot, '_video_frames');
  await mkdir(frameDir, { recursive: true });
  const totalFrames = 180;
  const lerp = (a, b, u) => a + (b - a) * u;
  const smooth = (u) => u * u * (3 - 2 * u);

  for (let f = 0; f < totalFrames; f++) {
    const u = f / (totalFrames - 1);
    let k = 0;
    while (k < keyframes.length - 2 && u > keyframes[k + 1].t) k++;
    const a = keyframes[k], b = keyframes[k + 1];
    const local = smooth(Math.min(1, Math.max(0, (u - a.t) / (b.t - a.t))));
    const from = [0, 1, 2].map((i) => lerp(a.from[i], b.from[i], local));
    const to = [0, 1, 2].map((i) => lerp(a.to[i], b.to[i], local));
    const fov = lerp(a.fov, b.fov, local);
    const simTime = 1.0 + f * (1 / 30);

    const b64 = await page.evaluate(({ from, to, fov, simTime }) => {
      const { oceanStar, camera, cam, post } = window.__seer;
      const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
      oceanStar.setCamera(from, to, fov, false);
      post.setRenderScale(1);
      oceanStar.update(simTime, 1 / 30, camera, idle, cam);
      oceanStar.renderWaterReflection();
      post.render();
      return post.renderer.domElement.toDataURL('image/png').split(',')[1];
    }, { from, to, fov, simTime });
    await writeFile(resolve(frameDir, `f${String(f).padStart(4, '0')}.png`), Buffer.from(b64, 'base64'));
  }

  execFileSync('ffmpeg', [
    '-y', '-framerate', '30',
    '-i', resolve(frameDir, 'f%04d.png'),
    '-vf', 'scale=390:844:flags=lanczos',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart',
    outVideoPath,
  ], { stdio: 'inherit' });
}

await mkdir(outDir, { recursive: true });
if (phase === 'after') await mkdir(compareDir, { recursive: true });

const { url, server } = await preview();
let browser;
const errors = [];
try {
  browser = await chromium.launch({ args: gpuArgs }).catch((err) => {
    if (!String(err).includes("Executable doesn't exist")) throw err;
    return chromium.launch({ channel: 'chrome', args: gpuArgs });
  });
  const page = await browser.newPage({ viewport: PORTRAIT, deviceScaleFactor: 1, hasTouch: true });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && /WebGLProgram|GL_INVALID/.test(m.text())) errors.push(m.text());
  });

  // Capture shallow portrait reference median brightness for constraint check
  await openScene(page, url, 'ocean-star', 'high');
  const shallowRef = (await captureView(page, null, 1.6)).metrics;

  // Now open deep water
  await openScene(page, url, 'deep', 'high');
  const report = {
    phase,
    viewport: PORTRAIT,
    shallowRef: {
      meanLuma: shallowRef.meanLuma,
      medianLuma: shallowRef.medianLuma,
      medianSat: shallowRef.medianSat,
    },
    telemetry: {},
    views: {},
    frameTimes: {},
  };

  for (const view of A121_VIEWS) {
    const { png, metrics } = await captureView(page, view, 1.6);
    await writeFile(resolve(outDir, `${view.id}.png`), Buffer.from(png, 'base64'));
    report.views[view.id] = { title: view.title, ...metrics };
    console.log(
      `[${phase}] ${view.id} (${view.title}): mean=${metrics.meanLuma} med=${metrics.medianLuma} ` +
      `p10-p90=${metrics.p10Luma}-${metrics.p90Luma} dark=${(metrics.darkFracLt45 * 100).toFixed(1)}% ` +
      `sat=${metrics.medianSat} cyan=${(metrics.hueShares.cyanAqua * 100).toFixed(1)}% ` +
      `violet=${(metrics.hueShares.violetPink * 100).toFixed(1)}% gold=${(metrics.hueShares.goldWarm * 100).toFixed(1)}%`,
    );

    if (phase === 'after') {
      const beforePath = resolve(shotsRoot, 'before', `${view.id}.png`);
      const beforeB64 = (await readFile(beforePath)).toString('base64');
      const cmp = await buildSideBySide(page, beforeB64, png, `${view.id} ${view.title}`);
      await writeFile(resolve(compareDir, `${view.id}-cmp.png`), Buffer.from(cmp, 'base64'));
    }
  }

  report.telemetry = await measureDeepTelemetry(page);

  // Measure frame time across high / medium / low on 06-overview and 05-obelisk
  for (const tier of ['high', 'medium', 'low']) {
    await page.evaluate((t) => window.__seer.setQuality(t), tier);
    await page.waitForTimeout(200);
    const overviewPerf = await sampleAvgFrameMs(page, A121_VIEWS[5], 60);
    const obeliskPerf = await sampleAvgFrameMs(page, A121_VIEWS[4], 60);
    report.frameTimes[tier] = { overview: overviewPerf, obelisk: obeliskPerf };
    console.log(
      `[${phase}] perf ${tier}: overview avg=${overviewPerf.avgMs}ms p95=${overviewPerf.p95Ms}ms (${overviewPerf.calls} calls) | ` +
      `obelisk avg=${obeliskPerf.avgMs}ms p95=${obeliskPerf.p95Ms}ms (${obeliskPerf.calls} calls)`,
    );
  }

  if (recordVideo) {
    await page.evaluate(() => window.__seer.setQuality('high'));
    await page.waitForTimeout(200);
    const videoPath = resolve(shotsRoot, 'deep-dreamy-portrait.mp4');
    console.log(`Recording portrait video to ${videoPath}...`);
    await capturePortraitVideo(page, videoPath);
    report.video = 'docs/reference/oceanstar/shots/a121/deep-dreamy-portrait.mp4';
  }

  assert.deepEqual(errors, [], `Console/page errors: ${errors.join('; ')}`);
  await writeFile(resolve(outDir, 'metrics.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`A121 ${phase.toUpperCase()} CAPTURE OK -> ${outDir}`);
} finally {
  await browser?.close();
  server?.kill();
}
