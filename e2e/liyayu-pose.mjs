// Run after npm run build. Pass --shots to save four portrait views of the live fish.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { findTapPoint } from './ocean-star-battle.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = new URL('../docs/reference/oceanstar/shots/a122/', import.meta.url);
const viewport = { width: 390, height: 844 };
const saveShots = process.argv.includes('--shots');
const { outputFiles: [rules] } = await build({
  stdin: {
    resolveDir: root,
    contents: `export { supportHeightAt, terrainNormalAt, worldTerrainSlopeAt } from './src/game/ocean-star.ts';
      export { angleDelta } from './src/game/rng.ts';`,
  },
  bundle: true, format: 'iife', globalName: '__a122Rules', write: false,
});
const server = process.env.SEER_URL ? null : await preview({ root, preview: { host: '127.0.0.1', port: 0 } });
const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];

async function openDeep(page) {
  const url = new URL(process.env.SEER_URL ?? server.resolvedUrls.local[0]);
  url.searchParams.set('scene', 'deep');
  url.searchParams.set('quality', 'high');
  await page.goto(url.href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady || window.__seer?.lastLoadError, undefined,
    { polling: 100, timeout: 120000 });
  assert.equal(await page.evaluate(() => window.__seer.lastLoadError), null);
  await page.addScriptTag({ content: rules.text });
  await page.evaluate(() => {
    const { battle, cam, camera, oceanStar, post } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false };
    const dt = 1 / 60;
    function render(time, now, frame) {
      oceanStar.update(time, frame ? dt : 0, camera, idle, cam, undefined, undefined, now, frame);
      oceanStar.renderWaterReflection();
      post.render();
    }
    window.__a122 = { render, dt };
    post.setRenderScale(1);
    render(1.6);
    if (battle.active) throw new Error('Expected exploration at the start of the capture');
  });
}

async function verifySwimming(page) {
  const { stats, images } = await page.evaluate((saveShots) => {
    const { oceanStar, camera, post } = window.__seer;
    const { render, dt } = window.__a122;
    const { supportHeightAt, terrainNormalAt, worldTerrainSlopeAt, angleDelta } = window.__a122Rules;
    const { world, pets } = oceanStar;
    const school = pets.group.getObjectByName('liyayu');
    const shoal = pets.wild.map(({ motion }) => motion);
    const slopeIndex = pets.wild.findIndex(({ id }) => id.includes('outer-columns'));
    const hero = { ...world.spawn, z: world.spawn.z + 6 };
    const images = {};
    const stats = { heightRatio: 0, bellyMin: Infinity, bellyMax: 0, cycles: 0, steepest: 0,
      slopeClearance: Infinity, slopeAlignmentError: 0, idleDrift: 0, labelHeadErrorPx: null, labelGapPx: null };
    const { boundingBox, attributes: { position }, morphAttributes } = school.geometry;
    const length = boundingBox.max.z - boundingBox.min.z;
    const instance = camera.matrixWorld.clone();
    const transform = instance.clone();
    const vertex = camera.position.clone();
    const delta = vertex.clone();
    const scale = vertex.clone();
    const morph = { morphTargetInfluences: [0] };
    let lastYaw = 0;
    let restMin, restMax;

    function sample(i) {
      const { position: { x, y, z } } = shoal[i];
      const slope = worldTerrainSlopeAt(x, z, world);
      school.getMatrixAt(i, instance);
      school.getMorphAt(i, morph);
      school.updateWorldMatrix(true, false);
      transform.multiplyMatrices(school.matrixWorld, instance);
      let low = Infinity, high = -Infinity, clearance = Infinity;
      for (let v = 0; v < position.count; v++) {
        vertex.fromBufferAttribute(position, v)
          .addScaledVector(delta.fromBufferAttribute(morphAttributes.position[0], v), morph.morphTargetInfluences[0])
          .applyMatrix4(transform);
        low = Math.min(low, vertex.y);
        high = Math.max(high, vertex.y);
        if (slope >= 20) clearance = Math.min(clearance, vertex.y - supportHeightAt(vertex.x, vertex.z, world));
      }
      stats.heightRatio = Math.max(stats.heightRatio, (high - low) / (length * scale.setFromMatrixScale(transform).z));
      if (slope >= 20) {
        const normal = vertex.copy(terrainNormalAt(x, z, world));
        const forward = delta.set(0, 0, 1).transformDirection(transform);
        stats.slopeAlignmentError = Math.max(stats.slopeAlignmentError, Math.abs(forward.dot(normal)));
        stats.steepest = Math.max(stats.steepest, slope);
        stats.slopeClearance = Math.min(stats.slopeClearance, clearance);
      }
    }

    function frameFish(i, azimuth, distance, rise, frame) {
      const fish = shoal[i];
      const aim = camera.position.clone().copy(fish.position);
      aim.y += 0.12;
      const angle = fish.heading + azimuth;
      const eye = aim.clone().add(delta.set(distance * Math.sin(angle), rise, distance * Math.cos(angle)));
      eye.y = Math.max(eye.y, supportHeightAt(eye.x, eye.z, world) + 0.16);
      oceanStar.setCamera(eye.toArray(), aim.toArray(), 39, false);
      render(1.6 + frame * dt);
    }

    const image = (name) => {
      if (saveShots) images[name] = post.renderer.domElement.toDataURL('image/png').split(',')[1];
    };
    for (let frame = 0; frame <= 660; frame++) {
      pets.update(hero, 0, dt, true);
      for (const { position: p } of shoal) {
        const gap = p.y - supportHeightAt(p.x, p.z, world);
        stats.bellyMin = Math.min(stats.bellyMin, gap);
        stats.bellyMax = Math.max(stats.bellyMax, gap);
      }
      if (frame % 4 === 0) for (let i = 0; i < shoal.length; i++) sample(i);
      const fish = shoal[0];
      const yaw = angleDelta(fish.course, fish.heading);
      if (frame >= 90 && frame < 270 && lastYaw < 0 && yaw >= 0) stats.cycles++;
      lastYaw = yaw;
      if (frame === 540) {
        restMin = vertex.clone().copy(fish.position);
        restMax = restMin.clone();
      }
      if (restMin) {
        restMin.min(fish.position);
        restMax.max(fish.position);
        stats.idleDrift = restMin.distanceTo(restMax);
      }
      if (frame === 32) {
        frameFish(0, Math.PI / 2 - 0.14, 2.70, -0.29, frame);
        const labels = pets.nameplates.mesh;
        if (labels.geometry.getAttribute('petOcclusion').getW(1) === 1) {
          school.getMatrixAt(0, instance);
          const head = school.geometry.userData.petHead.clone().applyMatrix4(instance).applyMatrix4(school.matrixWorld).project(camera);
          labels.getMatrixAt(1, instance);
          const label = vertex.set(0, -0.5, 0).applyMatrix4(instance).project(camera);
          stats.labelHeadErrorPx = Math.abs(label.x - head.x) * 390 / 2;
          stats.labelGapPx = (label.y - head.y) * 844 / 2;
        }
        image('01-side');
      } else if (saveShots && frame === 103) {
        frameFish(3, -1.22, 3.02, 0.30, frame);
        image('03-cruise');
      } else if (saveShots && frame === 250) {
        const { x, z } = shoal[slopeIndex].position;
        if (worldTerrainSlopeAt(x, z, world) < 20) throw new Error('The slope photo requires at least 20° of incline');
        frameFish(slopeIndex, -1.10, 2.82, 0.66, frame);
        image('02-slope');
      }
    }
    return { stats, images };
  }, saveShots);
  const summary = JSON.stringify(stats);
  assert.ok(stats.heightRatio <= 0.55, summary);
  assert.ok(stats.bellyMin >= 0.15 && stats.bellyMax <= 0.45, summary);
  assert.ok(stats.cycles >= 3, summary);
  assert.ok(stats.steepest >= 20 && stats.slopeClearance >= 0 && stats.slopeAlignmentError < 0.02, summary);
  assert.ok(stats.idleDrift < 0.02, summary);
  assert.ok(stats.labelHeadErrorPx !== null && stats.labelHeadErrorPx < 1 && stats.labelGapPx > 0, summary);
  for (const [name, png] of Object.entries(images)) {
    await writeFile(new URL(`${name}-390x844.png`, shots), Buffer.from(png, 'base64'));
  }
  return stats;
}

async function verifyBattle(page) {
  const target = await findTapPoint(page, 0);
  await page.evaluate(({ index }) => {
    const { oceanStar, camera, post } = window.__seer;
    const { render } = window.__a122;
    const gl = post.renderer.getContext();
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
    const pixels = new Uint8Array(width * height * 4);
    const session = { index, peakLumaStep: 0, peakMotionStep: 0, peakFlash: 0 };
    const start = camera.position.clone().copy(oceanStar.pets.wild[index].motion.position);
    const lastPos = start.clone();
    let lastLuma;
    window.__a122.encounter = session;
    window.__a122.sampleBattle = (time, now, frame) => {
      render(time, now, frame);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let luma = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        luma += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
      }
      luma /= width * height;
      const body = oceanStar.pets.battleBodies()[1];
      const position = body?.position ?? oceanStar.pets.wild[index].motion.position;
      session.peakLumaStep = Math.max(session.peakLumaStep, Math.abs(luma - (lastLuma ?? luma)));
      session.peakMotionStep = Math.max(session.peakMotionStep, lastPos.distanceTo(position));
      session.peakFlash = Math.max(session.peakFlash, post.getBattleLens().flash);
      session.lift = position.y - start.y;
      lastPos.copy(position);
      lastLuma = luma;
    };
    window.__a122.sampleBattle(1.6);
  }, target);
  await page.touchscreen.tap(target.x, target.y);
  const staged = await page.evaluate(() => {
    const { battle, oceanStar, camera } = window.__seer;
    const { encounter, dt, sampleBattle } = window.__a122;
    const initial = battle.inspect();
    if (initial?.index !== encounter.index) throw new Error('The touchscreen hit must start the sampled Liyayu encounter');
    for (let f = 0; f <= 80; f++) {
      const now = initial.startedAt + f * dt * 1000;
      sampleBattle(1.6 + f * dt, now, battle.prepareFrame(now));
    }
    const [player, fish] = oceanStar.pets.battleBodies();
    fish.updateWorldMatrix(true, false);
    const forward = camera.position.clone().set(0, 0, 1).transformDirection(fish.matrixWorld);
    encounter.facing = forward.dot(player.position.clone().sub(fish.position).setY(0).normalize());
    encounter.label = oceanStar.pets.nameplates.mesh.geometry.getAttribute('petOcclusion').getW(1);
    return { ...encounter };
  });
  assert.ok(staged.lift >= 0.30 && staged.facing > 0.99 && staged.label === 1, JSON.stringify(staged));
  if (saveShots) await page.screenshot({ path: new URL('04-battle-390x844.png', shots).pathname, scale: 'css' });
  await page.locator('[data-command="flee"]').tap();
  await page.getByRole('alertdialog', { name: '是否逃离这场战斗？' }).getByRole('button', { name: '确认' }).tap();
  const returned = await page.evaluate(() => {
    const { battle } = window.__seer;
    const { encounter, dt, sampleBattle } = window.__a122;
    const { returnAt } = battle.session;
    if (returnAt === undefined) throw new Error('The flee command must begin the return path');
    for (let f = 0; f <= 53; f++) {
      const now = returnAt + f * dt * 1000;
      sampleBattle(3.0 + f * dt, now, battle.prepareFrame(now));
      battle.finishFrame();
    }
    sampleBattle(3.9);
    return { ...encounter, active: battle.active };
  });
  assert.ok(!returned.active && Math.abs(returned.lift) < 0.0001, JSON.stringify(returned));
  assert.ok(returned.peakMotionStep < 0.04 && returned.peakFlash === 0 && returned.peakLumaStep < 20, JSON.stringify(returned));
  return { ...returned, lift: staged.lift };
}

let browser;
try {
  if (saveShots) await mkdir(shots, { recursive: true });
  browser = await chromium.launch({ args }).catch((error) => {
    if (!String(error).includes("Executable doesn't exist")) throw error;
    return chromium.launch({ channel: 'chrome', args });
  });
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) errors.push(message.text());
  });
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    let ready = false;
    window.addEventListener('ocean-star:ready', () => { ready = true; }, { once: true });
    window.requestAnimationFrame = (fn) => raf((time) => { if (!ready) fn(time); });
  });
  await openDeep(page);
  const swim = await verifySwimming(page);
  await openDeep(page);
  const battle = await verifyBattle(page);
  assert.deepEqual(errors, []);
  console.log('A122 LIYAYU POSE OK', JSON.stringify({ swim, battle }));
} finally {
  await browser?.close();
  await server?.close();
}
