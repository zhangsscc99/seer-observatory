// Run after npm run build. --before records the same probes against SEER_DIST.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { preview } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = process.env.SEER_A118_OUT;
const before = process.argv.includes('--before');
const fixture = fileURLToPath(new URL('./fixtures/a118-deep-before.json', import.meta.url));
const landscape = { width: 1280, height: 720 };
const portrait = { width: 390, height: 844 };
const shallowId = 'ocean-star';
const ready = { timeout: 120000 };
const { outputFiles: [layout] } = await build({
  stdin: { resolveDir: root, contents: "export { DEEP_WATER_CAPTURE_VIEWS, DEEP_WATER_DELIVERY_VIEWS } from './src/game/space.ts'" },
  bundle: true, format: 'esm', write: false,
});
const { DEEP_WATER_CAPTURE_VIEWS, DEEP_WATER_DELIVERY_VIEWS } =
  await import(`data:text/javascript;base64,${Buffer.from(layout.contents).toString('base64')}`);
const views = {
  ...DEEP_WATER_CAPTURE_VIEWS, canyon: DEEP_WATER_DELIVERY_VIEWS.overview, spawn: null,
};

async function waitForScene(page, id) {
  await page.waitForFunction(() => window.__seer?.isReady || window.__seer?.lastLoadError, undefined, ready);
  assert.deepEqual(await page.evaluate(() => [window.__seer.scene, window.__seer.lastLoadError]), [id, null]);
}

async function open(page, base, id) {
  const url = new URL(base);
  url.searchParams.set('scene', id);
  url.searchParams.set('quality', 'high');
  await page.goto(url.href, { waitUntil: 'commit' });
  await waitForScene(page, id);
}

async function readSeabed(page) {
  return page.evaluate(() => {
    const { oceanStar } = window.__seer;
    const assets = new Map();
    for (const entry of oceanStar.getStreamingManifest()) {
      const file = entry.levels.map(({ url }) => {
        if (/\/oceanstar-stream\/cave-crystal-(?:coarse|detail)\.glb$/.test(url ?? '')) return 'cave-crystal';
        return url?.match(/\/(?:oceanstar|cc0)\/([^/]+)\.glb$/)?.[1];
      })
        .find(Boolean);
      if (file) assets.set(file, (assets.get(file) ?? 0) + 1);
    }
    return Object.fromEntries([...assets].sort(([a], [b]) => a.localeCompare(b)));
  });
}

async function measureDraws(page, view, viewport) {
  await page.setViewportSize(viewport);
  const frame = await page.evaluate((view) => {
    const { oceanStar, cam, post } = window.__seer;
    if (view) oceanStar.setCamera(view.from, view.to, view.fov, false);
    else oceanStar.resetToSpawn(cam);
    post.setRenderScale(1);
    return window.__frames;
  }, view);
  await page.waitForFunction((start) => {
    if (window.__frames < start + 16) return false;
    const status = window.__seer.oceanStar.getStreamingStatus();
    return !status.activeFade && status.resources.every((resource) => !resource.inFlight);
  }, frame, ready);
  return page.evaluate(() => {
    const { oceanStar, cam, camera, post } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    post.setRenderScale(1);
    for (let i = 0; i < 4; i++) oceanStar.update(1.6, 0, camera, idle, cam);
    oceanStar.renderWaterReflection();
    const reflection = post.renderer.info.render.calls;
    post.render();
    return { ...post.getSceneRenderInfo(), reflection };
  });
}

async function companionPose(handle) {
  return handle.evaluate((mesh) => {
    const { oceanStar } = window.__seer;
    const root = oceanStar.pets.group;
    let companions = 0;
    let beier = 0;
    oceanStar.group.traverseVisible((object) => {
      if (object.isMesh && object.name === 'yanhuohou') companions++;
      if (object.isMesh && /(^|-)beier$/.test(object.name)) beier += object.count ?? 1;
    });
    return {
      sameMesh: mesh.parent === root,
      companions, beier, label: oceanStar.pets.nameplates.names[0],
      offset: mesh.position.clone().sub(oceanStar.heroPos).toArray(),
    };
  });
}

async function sampleFollow(page) {
  return page.evaluate(() => {
    const { oceanStar, camera, cam } = window.__seer;
    const pet = oceanStar.pets.group.getObjectByName('yanhuohou');
    const hero = oceanStar.heroPos;
    const input = { suspended: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    const step = 1 / 60;
    const samples = [];
    const startHero = hero.clone();
    const startPet = pet.position.clone();
    let maxStep = 0;
    for (let frame = 0; frame < 600; frame++) {
      input.moveX = frame >= 233 && frame < 273 ? -0.45 : 0;
      input.moveY = frame >= 30 && frame < 445 ? 0.78 : 0;
      input.run = frame >= 158 && frame < 228;
      input.ascend = frame >= 285 && frame < 311;
      input.descend = frame >= 336 && frame < 360;
      const previous = pet.position.clone();
      oceanStar.update(frame * step, step, camera, input, cam);
      maxStep = Math.max(maxStep, previous.distanceTo(pet.position));
      samples.push(pet.position.distanceTo(hero));
    }
    const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
    const deviation = Math.sqrt(samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / samples.length);
    return {
      sampleHz: 60, mean, deviation, maxStep, playerTravel: startHero.distanceTo(hero), companionTravel: startPet.distanceTo(pet.position),
      samples: samples.map((value) => Number(value.toFixed(6))),
    };
  });
}

async function verifyCompanion(page, base) {
  await page.setViewportSize(portrait);
  await open(page, base, shallowId);
  const pet = await page.evaluateHandle(() => window.__seer.oceanStar.pets.group.getObjectByName('yanhuohou'));
  let follow;
  const transfers = [];
  for (const [button, destination] of [['前往深水区', 'deep'], ['返回浅水区', shallowId]]) {
    const start = await companionPose(pet);
    await page.getByRole('button', { name: button, exact: true }).tap();
    await waitForScene(page, destination);
    const end = await companionPose(pet);
    const step = Math.hypot(...end.offset.map((value, i) => value - start.offset[i]));
    assert.ok(end.sameMesh && step <= 1.5, JSON.stringify({ destination, start, end, step }));
    assert.equal(end.companions, 1);
    assert.equal(end.label, '炎火猴');
    if (destination === 'deep') assert.equal(end.beier, 0);
    const t0 = await page.evaluate(() => performance.now());
    await page.keyboard.down('KeyW');
    try {
      const result = await page.waitForFunction(({ t0, initial }) => {
        const { oceanStar } = window.__seer;
        const mesh = oceanStar.pets.group.getObjectByName('yanhuohou');
        const gap = mesh.position.distanceTo(oceanStar.heroPos);
        const labelInFrame = oceanStar.pets.nameplates.mesh.geometry.getAttribute('petOcclusion').getW(0) === 1;
        if (mesh.position.distanceTo({ x: initial[0], y: initial[1], z: initial[2] }) >= 0.30 && gap <= 2.65 && labelInFrame) {
          return { elapsedMs: performance.now() - t0, gap, labelInFrame };
        }
      }, { t0, initial: await pet.evaluate((mesh) => mesh.position.toArray()) }, { timeout: 2000 });
      const resumed = await result.jsonValue();
      assert.ok(resumed.elapsedMs <= 2000, JSON.stringify(resumed));
      transfers.push({ destination, ...end, relativeStepM: step, ...resumed });
    } finally {
      await page.keyboard.up('KeyW');
    }
    if (destination === 'deep') {
      await page.evaluate(() => window.__seer.oceanStar.resetToSpawn(window.__seer.cam));
      follow = await sampleFollow(page);
      assert.ok(follow.deviation <= 0.25 && follow.maxStep <= 0.5 && follow.companionTravel >= 5,
        JSON.stringify({ ...follow, samples: undefined }));
    }
  }
  await pet.dispose();
  return { follow, transfers };
}

function verifySeabed(report, baseline) {
  const shallow = Object.keys(report.shallow);
  assert.deepEqual(shallow, Object.keys(baseline.shallow));
  const coverage = shallow.filter((id) => report.deep[id]).length / shallow.length;
  const sum = (counts) => Object.values(counts).reduce((total, count) => total + count, 0);
  const population = sum(report.deep) / sum(report.shallow);
  assert.ok(coverage >= 0.90 && population >= 0.60, JSON.stringify({ coverage, population }));
  for (const id of ['coral-blue', 'coral-orange', 'coral-pink', 'coral-purple', 'seaweed-green', 'starfish',
    'rock-pitted-a', 'rock-pitted-b', 'blob-green', 'mushroom-pink', 'crystal', 'cave-crystal', 'arch-large',
    'arch-small', 'plateau-a', 'plateau-round', 'gate-ruin', 'stone-emblem']) {
    assert.ok(report.shallow[id] && report.deep[id], `Missing shared asset ${id}`);
  }
  const deltas = Object.fromEntries(Object.entries(report.draws).map(([view, { calls, reflection }]) => {
    const original = baseline.draws[view];
    return [view, { main: calls - original.calls, reflection: reflection - original.reflection }];
  }));
  assert.ok(Object.values(deltas).every(({ main, reflection }) => main <= 8 && main + reflection <= 8),
    JSON.stringify(deltas));
  return { coverage, population, deltas };
}

const server = process.env.SEER_URL ? null : await preview({
  root, build: { outDir: process.env.SEER_DIST ?? 'dist' }, preview: { host: '127.0.0.1', port: 0 },
});
const base = process.env.SEER_URL ?? server.resolvedUrls.local[0];
const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
let browser;
try {
  browser = await chromium.launch({ args }).catch((error) => {
    if (!String(error).includes("Executable doesn't exist")) throw error;
    return chromium.launch({ channel: 'chrome', args });
  });
  const page = await browser.newPage({ viewport: portrait, deviceScaleFactor: 1, hasTouch: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await open(page, base, shallowId);
  const shallow = await readSeabed(page);
  await open(page, base, 'deep');
  const deep = await readSeabed(page);
  const draws = {};
  for (const [id, view] of Object.entries(views)) {
    draws[id] = await measureDraws(page, view, ['landscape', 'canyon'].includes(id) ? landscape : portrait);
  }
  const report = { shallow, deep, draws };
  if (before) {
    assert.ok(output, 'Set SEER_A118_OUT for the baseline capture');
  } else {
    report.companion = await verifyCompanion(page, base);
  }
  assert.deepEqual(errors, []);
  if (output) {
    await mkdir(output, { recursive: true });
    await writeFile(resolve(output, before ? 'before.json' : 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
  }
  if (!before) {
    const baseline = JSON.parse(await readFile(fixture, 'utf8'));
    const result = verifySeabed(report, baseline);
    const { follow, transfers } = report.companion;
    console.log('A118 deep reuse OK', { ...result, deviation: follow.deviation, transfers });
  } else console.log('A118 baseline', JSON.stringify(report));
} finally {
  await browser?.close();
  await server?.close();
}
