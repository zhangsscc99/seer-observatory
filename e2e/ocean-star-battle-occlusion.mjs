import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const CORAL = 'coral-purple-glb-instanced:4';
const CLOSE_CORAL = 'small-coral-v1-instanced:9';

function snapshot(page) {
  return page.evaluate(async () => {
    const { oceanStar, camera, walker } = window.__seer;
    const matrix = camera.matrixWorld.clone();
    const transforms = [];
    const batches = [];
    const faded = [];
    for (const batch of oceanStar.lodBatches) {
      batches.push([batch.mesh.name, batch.totalCount]);
      for (let index = 0; index < batch.totalCount; index++) {
        batch.getSourceMatrixAt(index, matrix);
        transforms.push(...matrix.elements);
      }
      for (const [pass, { levels }] of Object.entries(batch.passes)) {
        for (const { mesh, members } of levels) {
          if (!mesh.instanceColor) continue;
          for (const [slot, id] of members.entries()) {
            const opacity = mesh.instanceColor.getX(slot);
            if (opacity < 1) faded.push({ id: `${batch.mesh.name}:${id}`, opacity, pass });
          }
        }
      }
    }
    const hash = await crypto.subtle.digest('SHA-256', new Float32Array(transforms));
    return {
      batches, faded, transforms: Array.from(new Uint8Array(hash)),
      colliders: JSON.stringify([oceanStar.world.colliders, oceanStar.camObstacles]),
      walker: [walker.x, walker.y, walker.z],
    };
  });
}

function measurePetPixels(page) {
  return page.evaluate(() => {
    const { post, camera, oceanStar } = window.__seer;
    const { renderer } = post;
    const scene = oceanStar.sceneRef;
    const bodies = oceanStar.pets.battleBodies();
    const marks = new scene.constructor();
    const BasicMaterial = oceanStar.mats.contactShadow.constructor;
    for (const [index, body] of bodies.entries()) {
      const material = new BasicMaterial({
        color: index ? 0xff0000 : 0x00ff00, toneMapped: false, fog: false, side: body.material.side,
      });
      const mesh = new body.constructor(body.geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(body.matrixWorld);
      marks.add(mesh);
    }
    const target = new post.sceneRT.constructor(390, 844);
    const pixels = new Uint8Array(target.width * target.height * 4);
    const counts = () => {
      renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, pixels);
      const result = [0, 0];
      for (let i = 0; i < pixels.length; i += 4) {
        result[0] += Number(pixels[i + 1] > 240);
        result[1] += Number(pixels[i] > 240);
      }
      return result;
    };
    const blocked = oceanStar.getBattleOcclusionReport().map(({ name, index }) =>
      ({ batch: oceanStar.lodBatches.find(({ mesh }) => mesh.name === name), index }));
    const opacity = (value) => {
      for (const { batch, index } of blocked) batch.setBattleOpacity(index, value);
    };
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevShadow = renderer.shadowMap.enabled;
    const prevLayers = camera.layers.mask;
    const prevColor = renderer.getClearColor(scene.background.clone());
    const prevAlpha = renderer.getClearAlpha();
    try {
      renderer.shadowMap.enabled = false;
      camera.layers.mask |= bodies[0].layers.mask;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = true;
      renderer.render(marks, camera);
      const total = counts();
      bodies.forEach((body) => { body.visible = false; });

      // Keep the scene depth (including per-instance coverage), then paint the pets on top.
      return { total, remaining: [1, 0.5, 0.5, 0].map((value) => {
        opacity(value);
        renderer.render(scene, camera);
        renderer.autoClear = false;
        renderer.clear(true, false, false);
        renderer.render(marks, camera);
        renderer.autoClear = true;
        return counts();
      }) };
    } finally {
      opacity(0);
      bodies.forEach((body) => { body.visible = true; });
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevColor, prevAlpha);
      renderer.autoClear = prevAutoClear;
      renderer.shadowMap.enabled = prevShadow;
      camera.layers.mask = prevLayers;
      for (const mesh of marks.children) mesh.material.dispose();
      target.dispose();
    }
  });
}

function verifyFade(frames, id, target) {
  const progress = frames.flatMap(({ now, fades }) => fades.filter((fade) => fade.id === id && fade.target === target)
    .map(({ opacity, started }) => ({ now, opacity, started })));
  assert.ok(progress.some(({ opacity }) => opacity > 0.1 && opacity < 0.9), `${id} must interpolate to ${target}`);
  const { started } = progress[0];
  const end = frames.find(({ now, fades }) => now > started && (target === 0
    ? fades.some((fade) => fade.id === id && fade.opacity === 0)
    : !fades.some((fade) => fade.id === id)));
  assert.ok(end && end.now - started >= 180 && end.now - started <= 300, `${id} fade duration`);
  assert.ok(progress.every(({ opacity }, index) => index === 0 ||
    (target === 0 ? opacity <= progress[index - 1].opacity : opacity >= progress[index - 1].opacity)),
  `${id} fade must stay monotonic`);
}

export async function verifyBattleOcclusion(page, shotsDir) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__seer.setQuality('medium'));
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const shoot = (name) => shotsDir && page.screenshot({ path: path.join(shotsDir, `${name}-390x844.png`), scale: 'css' });
  const target = await page.evaluate(() => {
    const { oceanStar, camera, cam, controls, battle, post } = window.__seer;
    oceanStar.resetToSpawn(cam);
    const { pets } = oceanStar;
    const update = pets.update;
    pets.update = function (hero, heading, _dt, grounded) {
      return update.call(this, hero, heading, 0, grounded);
    };

    // Stage the encounter on the reef Beier's home with its authored foreground coral.
    const index = 7;
    const enemy = pets.wild[index].motion;
    const { home } = enemy;
    Object.assign(enemy.position, { x: home.x, y: home.y, z: home.z });
    Object.assign(enemy, { heading: home.heading, pitch: 0, roll: 0, tuck: 0, retreating: false });
    const approach = 11 * Math.PI / 6;
    oceanStar.teleportTo(home.x + 1.5 * Math.sin(approach), home.z + 1.5 * Math.cos(approach), approach + Math.PI, cam);
    oceanStar.update(1.25, 0, camera, controls, cam);

    const { width, height, left, top } = document.querySelector('#game').getBoundingClientRect();
    const point = camera.position.clone().copy(enemy.position);
    point.y += home.height * 0.49;
    point.project(camera);
    const prepare = battle.prepareFrame;
    const render = post.render;
    const frames = [];
    let now;
    battle.prepareFrame = function (timestamp) {
      now = timestamp;
      return prepare.call(this, timestamp);
    };
    post.render = function () {
      render.call(this);
      if (!battle.active) return;
      frames.push({
        now, shot: oceanStar.battleOcclusion.shot, returning: battle.inspect().returning,
        clearance: oceanStar.getCameraDiagnostics().minClearance,
        fades: oceanStar.getBattleOcclusionReport().map(({ name, index, ...fade }) => ({ id: `${name}:${index}`, ...fade })),
      });
    };
    window.__battleOcclusionProbe = { frames, cleanup() {
      pets.update = update;
      post.render = render;
      battle.prepareFrame = prepare;
      oceanStar.resetToSpawn(cam);
    } };
    return { index, picked: oceanStar.pickWildPet(camera, point, height, true),
      x: left + (point.x + 1) * width / 2, y: top + (1 - point.y) * height / 2 };
  });
  try {
    assert.equal(target.picked, target.index);
    const before = await snapshot(page);
    assert.deepEqual(before.faded, []);
    await shoot('01-before');
    await page.touchscreen.tap(target.x, target.y);
    await page.locator('#osBattle').waitFor({ state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => {
      const { oceanStar } = window.__seer;
      const fades = oceanStar.getBattleOcclusionReport();
      return oceanStar.battleOcclusion.shot === 'two-shot' && fades.length > 0 &&
        fades.every(({ opacity, target }) => opacity === 0 && target === 0);
    }, undefined, { timeout: 12000 });
    const during = await snapshot(page);
    assert.deepEqual(during.faded.filter(({ pass }) => pass === 'main'), [{ id: CORAL, opacity: 0, pass: 'main' }]);
    assert.ok(during.faded.every(({ id, opacity }) => id === CORAL && opacity === 0));
    assert.deepEqual({ ...during, faded: [] }, before, 'Battle must preserve source instances, collision and walker');
    const { total, remaining: [covered, half, repeatedHalf, clear] } = await measurePetPixels(page);
    assert.ok(total.every((pixels) => pixels > 1000));
    assert.ok(covered[1] < total[1] * 0.7, 'visible large coral must obstruct Beier');
    assert.ok(covered[1] < half[1] && half[1] < clear[1]);
    assert.deepEqual(half, repeatedHalf, 'coverage must be stable at a fixed opacity');
    const occluded = clear.map((pixels, index) => 1 - pixels / total[index]);
    assert.ok(occluded.every((fraction) => fraction <= 0.10), `pet occlusion is ${occluded}`);
    assert.ok(occluded[1] > 0, 'the small edge obstruction should remain');
    await shoot('02-battle');

    await page.locator('#osBattle [data-command="flee"]').tap();
    await page.getByRole('button', { name: '确认', exact: true }).tap();
    await page.waitForFunction(() => !window.__seer.battle.active, undefined, { timeout: 12000 });
    assert.deepEqual(await snapshot(page), before, 'all scene instances and collisions must be restored');
    const { frames } = await page.evaluate(() => window.__battleOcclusionProbe);
    assert.ok(frames.every(({ clearance }) => clearance >= 0.35));
    assert.ok(frames.every(({ shot, returning, fades }) => shot || returning || fades.length === 0));
    verifyFade(frames.filter(({ shot }) => shot === 'close-up'), CORAL, 0);
    verifyFade(frames.filter(({ shot }) => shot === 'two-shot'), CLOSE_CORAL, 1);
    verifyFade(frames.filter(({ returning }) => returning), CORAL, 1);
    if (shotsDir) await page.locator('#osToast[aria-hidden="true"]').waitFor({ state: 'attached' });
    await shoot('03-restored');
    return {
      occludedBefore: covered.map((pixels, index) => 1 - pixels / total[index]),
      occluded,
      matrixHash: Buffer.from(before.transforms).toString('hex'),
    };
  } finally {
    await page.evaluate(() => {
      window.__battleOcclusionProbe.cleanup();
      delete window.__battleOcclusionProbe;
    });
  }
}
