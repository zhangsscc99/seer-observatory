import assert from 'node:assert/strict';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { findTapPoint, startBattle } from './ocean-star-battle.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const readyTimeout = { timeout: 120000 };
const waitReady = (page, scene) => page.waitForFunction(
  (id) => window.__seer?.isReady && window.__seer.scene === id, scene, readyTimeout,
);

function inspectShallow(page) {
  return page.evaluate(() => {
    const { oceanStar } = window.__seer;
    return {
      entries: oceanStar.pets.wild.filter(({ species }) => species === 'liyayu').length,
      instances: oceanStar.pets.group.getObjectByName('liyayu')?.count ?? 0,
      labels: oceanStar.pets.nameplates.names.filter((name) => name === '利牙鱼').length,
    };
  });
}

async function verifyNameplate(page, name) {
  const { ink, near, far } = await page.evaluate((name) => {
    const { oceanStar, camera, post } = window.__seer;
    const { mesh, names } = oceanStar.pets.nameplates;
    const index = names.indexOf(name);
    const fish = oceanStar.pets.group.getObjectByName('liyayu');
    const transform = camera.matrixWorld.clone();
    const point = camera.position.clone();
    fish.updateWorldMatrix(true, false);
    fish.getMatrixAt(0, transform);
    const center = point.clone().set(0, fish.geometry.boundingBox.max.y * 0.54, 0)
      .applyMatrix4(transform).applyMatrix4(fish.matrixWorld);
    const atlas = mesh.material.uniforms.uAtlas.value.image;
    const tileHeight = Math.round(atlas.height * mesh.material.uniforms.uTileHeight.value);
    const tile = mesh.geometry.getAttribute('atlasTile');
    const width = Math.round(atlas.width * tile.getX(index));
    const top = Math.round(atlas.height * (1 - tile.getY(index))) - tileHeight;
    const pixels = atlas.getContext('2d').getImageData(0, top, width, tileHeight).data;
    const alpha = (x, y) => pixels[(y * width + x) * 4 + 3];
    const ink = {
      coverage: pixels.filter((value, i) => i % 4 === 3 && value > 0).length / (width * tileHeight),
      margins: [alpha(width >> 1, 5), alpha(width >> 1, tileHeight - 6), alpha(5, tileHeight >> 1), alpha(width - 6, tileHeight >> 1)],
    };

    const view = camera.clone();
    const sample = (distance, yaw) => {
      view.position.copy(center).addScaledVector(point.set(Math.sin(yaw), 0.15, Math.cos(yaw)).normalize(), distance);
      view.lookAt(center);
      oceanStar.pets.nameplates.render(post.renderer, view, null);
      mesh.getMatrixAt(index, transform);
      const bottom = point.set(0, -0.5, 0).applyMatrix4(transform).project(view).y;
      const top = point.set(0, 0.5, 0).applyMatrix4(transform).project(view).y;
      const facing = point.set(0, 0, 1).transformDirection(transform).dot(view.getWorldDirection(view.position.clone()).negate());
      return { height: top - bottom, facing, visible: mesh.geometry.getAttribute('petOcclusion').getW(index),
        opacity: mesh.geometry.getAttribute('petOpacity').getX(index) };
    };
    try {
      return { ink, near: sample(3.2, 0.25), far: sample(13, -0.55) };
    } finally {
      post.render();
    }
  }, name);
  assert.ok(ink.coverage > 0.1 && ink.coverage < 0.62 && ink.margins.every((alpha) => alpha === 0), JSON.stringify(ink));
  assert.ok([near, far].every(({ visible, facing }) => visible === 1 && facing > 0.999), JSON.stringify({ near, far }));
  assert.ok(far.height > 0 && far.height < near.height && near.opacity >= 0.99 && Math.abs(far.opacity - 0.6) < 0.01,
    JSON.stringify({ near, far }));
}

async function watchDeepFrames(page) {
  await page.evaluate(() => {
    const { post, oceanStar, battle } = window.__seer;
    const render = post.render;
    const frames = { explore: 0, battle: 0, untextured: 0, effects: 0, hiddenEffects: 0 };
    const textured = (mesh) => mesh?.material.isMeshToonMaterial &&
      ['map', 'normalMap', 'aoMap'].every((key) => mesh.material[key]?.image?.width > 0 && mesh.material[key]?.image?.height > 0);
    post.render = function () {
      render.call(this);
      if (oceanStar.sceneId !== 'deep') return;
      const { group } = oceanStar.pets;
      const wild = group.getObjectByName('liyayu');
      const opponent = group.getObjectByName('battle-liyayu');
      if (battle.active) {
        frames.battle++;
        if ((wild?.visible && !textured(wild)) || (opponent?.visible && !textured(opponent))) frames.untextured++;
        const effects = battle.effects?.group;
        if (effects?.parent) {
          frames.effects++;
          let visible = true;
          for (let node = effects; node && visible; node = node.parent) visible = node.visible;
          if (!visible) frames.hiddenEffects++;
        }
      } else {
        frames.explore++;
        if (!wild?.visible || !textured(wild)) frames.untextured++;
      }
    };
    window.__liyayuFrames = frames;
    window.__stopLiyayuProbe = () => { post.render = render; };
  });
}

async function measureWildPasses(page) {
  return page.evaluate(() => {
    const { oceanStar, post } = window.__seer;
    const school = oceanStar.pets.group.getObjectByName('liyayu');
    post.render();
    const withSchool = post.getSceneRenderInfo();
    school.visible = false;
    try {
      post.render();
      const without = post.getSceneRenderInfo();
      return { calls: withSchool.calls - without.calls, triangles: withSchool.triangles - without.triangles };
    } finally {
      school.visible = true;
      post.render();
    }
  });
}

async function checkRuntimeModel(response) {
  assert.ok(response.ok(), `Liyayu model returned HTTP ${response.status()}`);
  const glb = await response.body();
  const sourceSize = statSync(path.join(root, 'assets-src/models/pets/liyayu.glb')).size;
  assert.ok(glb.length < sourceSize);
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  const document = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  const primitives = document.meshes.flatMap(({ primitives }) => primitives);
  assert.equal(primitives.length, 1);
  const indices = document.accessors[primitives[0].indices];
  const compression = document.bufferViews[indices.bufferView].extensions?.EXT_meshopt_compression;
  assert.equal(compression?.mode, 'TRIANGLES');
  assert.deepEqual(document.images.map(({ mimeType }) => mimeType), Array(3).fill('image/webp'));
  return { bytes: glb.length, triangles: indices.count / 3 };
}

export async function verifyLiyayu(browser, baseUrl, shotsDir) {
  const { outputFiles: [rules] } = await build({
    stdin: { resolveDir: root, contents: `
      export { CAPSULES, PET_SPECIES, petAbilitiesAtLevel } from './src/game/inventory.ts';
      export { captureRate } from './src/game/ocean-star-battle.ts';
    ` }, bundle: true, format: 'esm', write: false,
  });
  const { CAPSULES, PET_SPECIES, petAbilitiesAtLevel, captureRate } =
    await import(`data:text/javascript;base64,${Buffer.from(rules.contents).toString('base64')}`);
  const species = PET_SPECIES.liyayu;
  const url = new URL(baseUrl);
  url.searchParams.set('scene', 'ocean-star');
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 });
  const isPetAsset = (url) => /\/(?:liyayu\.glb|liyayu-preview-[\w-]+\.png)(?:\?|$)/.test(url);
  const requested = [];
  const failures = [];
  page.on('request', (request) => { if (isPetAsset(request.url())) requested.push(request.url()); });
  page.on('requestfailed', (request) => { if (isPetAsset(request.url())) failures.push(request.url()); });
  page.on('response', (r) => { if (isPetAsset(r.url()) && r.status() >= 400) failures.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', (error) => failures.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) failures.push(message.text());
  });
  let releaseAsset;
  const assetGate = new Promise((resolve) => { releaseAsset = resolve; });
  await page.route('**/models/pets/liyayu.glb', async (route) => {
    await assetGate;
    await route.continue();
  });
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const shoot = (name) => shotsDir && page.screenshot({
    path: path.join(shotsDir, `${name}-390x844.png`), scale: 'css', animations: 'disabled', timeout: 60000,
  });

  try {
    await page.goto(url.href, { waitUntil: 'commit' });
    await waitReady(page, 'ocean-star');
    const empty = { entries: 0, instances: 0, labels: 0 };
    assert.deepEqual(await inspectShallow(page), empty);
    assert.deepEqual(requested, []);
    assert.equal(await page.locator('[data-codex-pet="liyayu"]').count(), 0);
    await watchDeepFrames(page);
    const fishRequest = page.waitForRequest((request) => request.url().endsWith('/models/pets/liyayu.glb'), readyTimeout);
    await page.getByRole('button', { name: '前往深水区', exact: true }).tap();
    await fishRequest;
    assert.equal(await page.locator('#osLoadingScreen').isVisible(), true);
    assert.deepEqual(await inspectShallow(page), empty, 'switching scenes must wait for the textured model');
    const runtimeModel = page.waitForResponse((response) => response.url().endsWith('/models/pets/liyayu.glb'), readyTimeout)
      .then(checkRuntimeModel);
    releaseAsset();
    const [asset] = await Promise.all([runtimeModel, waitReady(page, 'deep')]);

    const school = await page.evaluate(() => {
      const { oceanStar } = window.__seer;
      const { group, nameplates, wild } = oceanStar.pets;
      const mesh = group.getObjectByName('liyayu');
      const masks = nameplates.mesh.geometry.getAttribute('petOcclusion');
      return {
        count: mesh.count, instanced: mesh.isInstancedMesh, labels: nameplates.names.slice(1),
        shown: nameplates.names.reduce((total, _, index) => total + masks.getW(index), 0),
        entries: wild.map(({ id, species, level }) => ({ id, species, level })),
      };
    });
    assert.ok(school.instanced && school.count >= 6 && school.shown >= 2, JSON.stringify(school));
    assert.ok(asset.triangles * school.count <= 25000, JSON.stringify({ asset, count: school.count }));
    assert.deepEqual(school.labels, Array(school.count).fill(species.name));
    assert.ok(school.entries.every(({ species: id }) => id === 'liyayu'));
    await verifyNameplate(page, species.name);
    const delta = await page.evaluate(() => {
      window.__stopLiyayuProbe();
      return { ...window.__liyayuFrames };
    });
    assert.ok(delta.explore > 0 && delta.untextured === 0, JSON.stringify(delta));
    const budget = await measureWildPasses(page);
    assert.ok(budget.calls > 0 && budget.calls <= 3 && budget.triangles > 0 && budget.triangles <= 25000, JSON.stringify(budget));
    if (shotsDir) {
      // Let the FPS badge sample a full second of swimming after the scene load.
      await page.waitForTimeout(1100);
      await shoot('01-school');
    }

    await watchDeepFrames(page);
    const target = await findTapPoint(page, 1);
    await startBattle(page, target);
    assert.deepEqual(await page.evaluate(() => {
      const { scene, oceanStar } = window.__seer;
      const [player, opponent] = oceanStar.pets.battleBodies();
      return { scene, player: player.name, opponent: opponent.name, visible: opponent.visible,
        hasMaterial: opponent.material === oceanStar.pets.opponentBattleMaterial.material };
    }), { scene: 'deep', player: 'yanhuohou', opponent: 'battle-liyayu', visible: true, hasMaterial: true });
    const inspect = () => page.evaluate(() => window.__seer.battle.inspect().rounds);
    const initial = await inspect();
    const encounter = school.entries[target.index];
    const abilities = petAbilitiesAtLevel('liyayu', encounter.level);
    assert.deepEqual(initial.enemy, { ...encounter, name: species.name, skills: species.skills, abilities });
    assert.equal(initial.hp.enemy, abilities.体力);
    assert.deepEqual(initial.enemyPp, species.skills.map(({ pp }) => pp));
    const hud = page.locator('#osBattle');
    assert.equal(await hud.locator('[data-side="enemy"] strong').textContent(), species.name);
    assert.equal(await hud.locator('[data-side="enemy"] [data-level]').textContent(), `LV ${encounter.level}`);
    assert.equal(await hud.locator('[data-side="enemy"] [data-hp]').textContent(), `${abilities.体力} / ${abilities.体力}`);
    await shoot('02-battle');

    const panel = hud.locator('#os-battle-capture');
    const captureCommand = hud.locator('[data-command="capture"]');
    const selectCapsule = (id) => panel.locator(`[data-capsule="${id}"]`).tap();
    const shownRate = () => panel.locator('[data-capture-rate]').textContent();
    const capsuleIds = Object.keys(CAPSULES);
    const fullHealthRates = [15, 25, 30, 45, 100];
    await captureCommand.tap();
    assert.deepEqual(await panel.locator('[data-capsule]').evaluateAll((buttons) => buttons.map((el) => el.dataset.capsule)),
      capsuleIds);
    for (const [index, id] of capsuleIds.entries()) {
      await selectCapsule(id);
      assert.equal(await shownRate(), `${fullHealthRates[index]}%`);
    }
    await panel.getByRole('button', { name: '返回', exact: true }).tap();

    const team = await page.evaluate(() => window.__seer.inventory.snapshot.pets);
    await page.evaluate(() => { window.__seer.battle.session.rounds.random = () => 0.9; });
    await hud.locator('[data-skill="3"]').tap();
    await page.waitForFunction(() => {
      const state = window.__seer.battle.inspect()?.rounds;
      return state?.round === 2 && state.canChoose;
    }, undefined, readyTimeout);
    const weakened = await inspect();
    assert.ok(weakened.hp.enemy > 0 && weakened.hp.enemy / weakened.maxHp.enemy < 0.70);
    assert.equal(weakened.enemyPp[3], species.skills[3].pp - 1);
    assert.ok(weakened.log.some((entry) => entry.includes(`利牙鱼使用${species.skills[3].name}`)));
    await captureCommand.tap();
    for (const id of capsuleIds) {
      await selectCapsule(id);
      assert.equal(await shownRate(), `${captureRate(weakened.hp.enemy / weakened.maxHp.enemy, id)}%`);
    }
    await selectCapsule('basic-capsule');
    assert.ok(Number.parseInt(await shownRate(), 10) > 15);
    await shoot('03-capsules');
    const capsule = 'ultimate-capsule';
    await selectCapsule(capsule);
    await panel.getByRole('button', { name: '使用', exact: true }).tap();
    const result = hud.locator('.os-battle-result');
    await result.getByRole('heading', { name: '捕捉成功' }).waitFor();
    assert.equal(await result.locator('#osBattleResultStatus').textContent(), `已加入队伍（${team.length + 1}/6）`);
    const inventory = await page.evaluate(() => window.__seer.inventory.snapshot);
    assert.equal(inventory.pets.length, team.length + 1);
    const pet = inventory.pets.at(-1);
    assert.ok(pet.id && !team.some(({ id }) => id === pet.id));
    assert.equal(pet.species, 'liyayu');
    assert.ok(pet.temperament && Math.abs(pet.level - encounter.level) <= 1 && pet.capture.capturedAt > 0);
    assert.equal(pet.capture.capsule, capsule);
    assert.deepEqual(pet.skills, species.skills);
    assert.deepEqual(inventory.captures, [{ pet: 'liyayu', encounterId: encounter.id, outcome: 'captured', individualId: pet.id }]);
    await shoot('04-captured');
    const battleFrames = await page.evaluate(() => {
      window.__stopLiyayuProbe();
      return window.__liyayuFrames;
    });
    assert.ok(battleFrames.battle > 0 && battleFrames.untextured === 0, JSON.stringify(battleFrames));
    assert.ok(battleFrames.effects > 0 && battleFrames.hiddenEffects === 0, JSON.stringify(battleFrames));

    await result.getByRole('button', { name: '查看精灵' }).tap();
    const bag = page.getByRole('dialog', { name: '精灵背包' });
    await bag.locator('.inventory-stage-view[data-preview="ready"]').waitFor();
    assert.equal(await bag.locator('.inventory-stage h2').textContent(), species.name);
    assert.equal(await bag.locator(`[data-pet-instance="${pet.id}"]`).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await bag.locator('.inventory-pet-stats dd').allTextContents(), [species.number, `Lv. ${pet.level}`, pet.temperament]);
    assert.deepEqual(await bag.locator('.inventory-skills strong').allTextContents(), pet.skills.map(({ name }) => name));
    assert.equal(await bag.locator('.inventory-capture-facts dd').first().textContent(), CAPSULES[capsule].name);
    await bag.getByRole('button', { name: '查看图鉴（利牙鱼）' }).tap();
    const codex = bag.locator('[data-codex-pet="liyayu"]');
    assert.equal(await codex.locator('dd').textContent(), '海洋星深水区');
    const summary = codex.locator('[data-codex-captures]');
    assert.equal(await summary.textContent(), '已捕获 1 只');
    await summary.tap();
    assert.match(await codex.locator(`[data-captured-individual="${pet.id}"]`).innerText(), /利牙鱼.*在队.*无敌胶囊/s);
    const thumbnail = codex.locator('canvas[data-preview="ready"]');
    await thumbnail.waitFor();
    assert.ok(await thumbnail.evaluate((canvas) => {
      const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Set();
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] >= 240) colors.add((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
      }
      return colors.size > 500;
    }), 'the codex thumbnail must show the textured GLB');
    await codex.scrollIntoViewIfNeeded();
    await shoot('05-codex');

    await bag.getByRole('button', { name: '关闭背包' }).tap();
    await page.waitForFunction((count) => window.__seer.oceanStar.pets.getWildVisibility().others === count, school.count - 1);
    await page.getByRole('button', { name: '返回浅水区', exact: true }).tap();
    await waitReady(page, 'ocean-star');
    assert.deepEqual(await inspectShallow(page), empty);
    assert.deepEqual(failures, []);
    return { count: school.count, ...budget, asset, checkedFrames: delta.explore + battleFrames.battle };
  } finally {
    releaseAsset();
    await page.close();
  }
}
