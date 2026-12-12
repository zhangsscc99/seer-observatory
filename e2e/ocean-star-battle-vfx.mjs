import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { findTapPoint, leaveResult, startBattle, waitForPlayerOrResult } from './ocean-star-battle.mjs';

const STEP = 1000 / 60;
const DISTANCE = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

export async function withClock(page, slot, check) {
  await page.evaluate(() => {
    const { battle } = window.__seer;
    const prepare = battle.prepareFrame;
    const clock = window.__vfxClock = { elapsed: 0, prepare, action: undefined };
    battle.prepareFrame = function (now) {
      const action = this.session?.rounds.animation.action;
      if (this.session?.returnAt === undefined && action?.actor === 'player' && action.command.kind === 'skill') {
        clock.action ??= action;
        now = action.startedAt + clock.elapsed;
      }
      return prepare.call(this, now);
    };
  });
  try {
    await page.locator(`#osBattle [data-skill="${slot}"]`).tap();
    await check();
  } finally {
    await page.evaluate(() => {
      window.__seer.battle.prepareFrame = window.__vfxClock.prepare;
      delete window.__vfxClock;
      for (const element of document.querySelectorAll('#osBattle > [inert]')) {
        element.getAnimations().forEach((animation) => animation.finish());
      }
    });
  }
}

export function at(page, elapsed) {
  return page.evaluate(async ({ elapsed, step }) => {
    const { battle, oceanStar, post } = window.__seer;
    const clock = window.__vfxClock;
    const { startedAt } = clock.action ?? battle.inspect().rounds.action;
    for (let t = clock.elapsed + step; t < elapsed; t += step) clock.prepare.call(battle, startedAt + t);
    clock.elapsed = elapsed;
    for (const element of document.querySelectorAll('#osBattle > [inert]')) {
      for (const animation of element.getAnimations()) {
        animation.pause();
        animation.currentTime = elapsed;
      }
    }
    const start = window.__frames;
    await new Promise((resolve) => {
      const check = () => window.__frames > start ? resolve() : requestAnimationFrame(check);
      requestAnimationFrame(check);
    });
    const [player, enemy] = oceanStar.pets.battleBodies();
    const pose = (body, material) => ({
      position: body.position.toArray(), rotation: body.rotation.toArray().slice(0, 3), scale: body.scale.toArray(),
      bend: material.pose.value.x, twist: material.pose.value.y, scorch: material.surface.value.x, dissolve: material.surface.value.y,
    });
    const root = post.scene.getObjectByName('battle-skill-effects');
    const meshes = root?.children.filter(({ visible }) => visible) ?? [];
    const allHud = [...document.querySelectorAll('#osBattle > :is(.os-battle-header, .os-battle-panels, .os-battle-result)')];
    const { rounds } = battle.inspect();
    return {
      fx: battle.inspectEffects(), fov: window.__seer.camera.fov,
      hit: rounds.hit, hp: rounds.hp.beier,
      player: pose(player, oceanStar.pets.companionForm.battleMaterial),
      enemy: pose(enemy, oceanStar.pets.opponentBattleMaterial),
      meshes: meshes.length, depthTested: meshes.every(({ material }) => material.depthTest && !material.depthWrite),
      hud: allHud.map((element) => Number(getComputedStyle(element).opacity)),
      inert: allHud.every((element) => element.inert),
    };
  }, { elapsed, step: STEP });
}

// Difference the same scene twice without advancing the clock. Exclude the ring, sparks and rock light.
export async function measureFlame(page) {
  return page.evaluate(() => {
    const { post } = window.__seer;
    const fire = post.scene.getObjectByName('battle-skill-effects').children.find(m => m.name === 'fire-volume' || m.isInstancedMesh);
    const canvas = post.renderer.domElement;
    const { width, height } = canvas;
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    const read = () => {
      post.render();
      ctx.drawImage(canvas, 0, 0);
      return ctx.getImageData(0, 0, width, height).data;
    };
    const visible = fire.visible;
    const lit = read();
    let dark;
    try {
      fire.visible = false;
      dark = read();
    } finally {
      fire.visible = visible;
      post.render();
    }
    let rows = 0;
    let area = 0;
    for (let y = 0; y < height; y++) {
      let count = 0;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (lit[i] > lit[i + 2] + 36 && lit[i] - dark[i] + dark[i + 2] - lit[i + 2] >= 24) count++;
      }
      if (count >= width * 0.01) rows++;
      area += count;
    }
    return { rows, height, coverage: rows / height, meanWidth: area / (width * Math.max(1, rows)) };
  });
}

async function clearState(page) {
  assert.deepEqual(await page.evaluate(() => {
    const { battle, post } = window.__seer;
    const fx = battle.inspectEffects();
    return [post.scene.getObjectByName('battle-skill-effects') !== undefined, fx.particles ?? 0, fx.ribbonSegments ?? 0, fx.heat,
      window.__seer.oceanStar.mats.shared.uFireLight.value.w, post.colorGradePass.uniforms.uFireView.value.w];
  }), [false, 0, 0, 0, 0, 0]);
}

export async function verifyBattleEffects(page, shotsDir) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(async () => {
    const { oceanStar, cam, setQuality } = window.__seer;
    oceanStar.resetToSpawn(cam);
    await setQuality('high');
  });
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const shoot = async (name) => {
    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}-390x844.png`), scale: 'css', timeout: 60000 });
  };

  const target = await findTapPoint(page);
  await startBattle(page, target);
  await page.evaluate(() => { window.__seer.battle.session.rounds.random = () => 0; });
  await clearState(page);
  const charges = [];
  let tacklePixels;
  for (const slot of [3, 1]) {
    await withClock(page, slot, async () => {
      const rest = await at(page, 0);
      const windup = await at(page, 208);
      assert.equal(windup.fx.motion.phase, 'windup');
      assert.ok(windup.player.scale[1] < rest.player.scale[1] * 0.8 && Math.abs(windup.player.bend) > 0.15);
      const dash = [];
      for (const time of [264, 321, 378]) dash.push(await at(page, time));
      const moves = dash.map(({ player }) => DISTANCE(rest.player.position, player.position));
      assert.ok(moves[2] - moves[1] > (moves[1] - moves[0]) * 1.3, `dash should accelerate: ${moves}`);
      assert.ok(dash.every(({ fx, depthTested, hud, inert }) =>
        fx.motion.phase === 'dash' && fx.ribbonSegments > 12 && depthTested && hud.every((opacity) => opacity <= 0.05) && inert));
      assert.ok(dash.at(-1).player.scale[2] > rest.player.scale[2] * 1.35);
      if (slot === 3) await shoot('01-flame-wheel-dash');

      const contact = await at(page, 426);
      assert.equal(contact.hit.damage, slot === 3 ? 24 : 9);
      assert.equal(contact.fx.motion.phase, 'impact');
      assert.ok(DISTANCE(contact.player.position, rest.player.position) > 0.6);
      assert.ok(DISTANCE(contact.player.position, contact.enemy.position) < 0.76);
      assert.ok(contact.fx.ringRadius > 0 && contact.fx.particles > 0);
      assert.ok(contact.fx.burstRadius > 0 && contact.fx.shockRadius === 0 && contact.depthTested);
      assert.ok(contact.fov < rest.fov && contact.fov > rest.fov - 8, 'bounded portrait zoom');
      assert.ok(Math.abs(contact.fx.motion.visualImpactAt - contact.hit.at) <= 50);
      const frozen = await at(page, 455);
      if (slot === 3) {
        assert.deepEqual(frozen.player, contact.player);
        assert.deepEqual(frozen.enemy.position, contact.enemy.position);
      } else {
        assert.deepEqual(frozen.player, contact.player);
      }
      assert.equal(frozen.fx.motion.hitstop, true);
      assert.equal(frozen.fov, contact.fov);
      assert.ok(frozen.fx.burstRadius > contact.fx.burstRadius);
      const release = await at(page, 523);
      assert.equal(release.fx.motion.hitstop, slot === 1);
      const crest = await at(page, 688);
      const shape = await measureFlame(page);
      assert.ok(crest.fx.light > 0 && crest.fx.ringRadius > 0);
      assert.ok(shape.coverage >= (slot === 3 ? 0.8 * 475 / 844 : 0.95), JSON.stringify(shape));
      const burn = slot === 3 ? await at(page, 770) : crest;
      assert.ok(burn.fx.volumeSteps > 0 && burn.fx.particles > 0 && burn.meshes <= 4);
      assert.equal(burn.fx.burstRadius, 0);
      assert.equal(burn.fx.ribbonSegments, 0);
      assert.ok(burn.enemy.scorch > 0.48 && burn.depthTested);
      assert.equal(burn.fx.heat > 0.1, slot === 1);
      await shoot(slot === 3 ? '02-flame-wheel-burn' : '03-blazing-charge');
      charges.push({ route: [...dash.map(({ player }) => player.position), contact.player.position],
        shape, fire: burn.fx, shake: Math.abs(frozen.fx.motion.shake), reaction: Math.abs(contact.enemy.rotation[0]) });
      if (slot === 3) {
        const before = await at(page, 801);
        assert.notEqual(before.enemy.twist, burn.enemy.twist, 'burn animates the target mesh continuously');
        assert.ok((await at(page, 1040)).fx.bounces > 0);
        await at(page, 1420);
        const idle = await at(page, 1720);
        assert.equal(idle.fov, rest.fov);
        assert.deepEqual(idle.player.position, rest.player.position);
        assert.deepEqual(idle.player.rotation, rest.player.rotation);
        assert.deepEqual(idle.player.scale, rest.player.scale);
        assert.ok(Math.abs(idle.player.bend) < 1e-7 && Math.abs(idle.player.twist) < 1e-7);
        assert.equal(idle.enemy.bend, 0);
        assert.equal(idle.fx.particles, 0);
      } else {
        await page.evaluate(() => {
          const root = window.__seer.post.scene.getObjectByName('battle-skill-effects');
          const disposed = window.__vfxDisposals = { flowTextures: 0, geometries: 0, materials: 0 };
          for (const mesh of root.children) {
            mesh.material.uniforms.uFlow?.value.addEventListener('dispose', () => { disposed.flowTextures++; });
            mesh.geometry.addEventListener('dispose', () => { disposed.geometries++; });
            mesh.material.addEventListener('dispose', () => { disposed.materials++; });
          }
        });
        const fallen = await at(page, 943);
        assert.equal(fallen.fx.motion.phase, 'departure');
        assert.ok(fallen.enemy.dissolve > 0.8 && Math.abs(fallen.enemy.rotation[2]) > 0.95);
      }
    });
    const round = await waitForPlayerOrResult(page);
    assert.equal(round.hp.beier, slot === 3 ? 9 : 0);
    await clearState(page);
  }
  const [wheel, blaze] = charges;
  assert.deepEqual(blaze.route, wheel.route);
  assert.ok(blaze.shake > wheel.shake * 1.5 && blaze.reaction > wheel.reaction * 1.25);
  // A96 replaces the old uniform 2.5x scaling with a broad fan and a narrower, taller column.
  assert.ok(wheel.fire.volumeSteps >= 28 && wheel.fire.flameHeight >= 3.355 * 0.8);
  assert.ok(blaze.fire.volumeSteps > wheel.fire.volumeSteps && blaze.fire.flameRadius < wheel.fire.flameRadius);
  assert.ok(blaze.shape.meanWidth < wheel.shape.meanWidth);
  const scale = blaze.shape.coverage / wheel.shape.coverage;
  await leaveResult(page, '战斗胜利');
  await clearState(page);
  const disposed = await page.evaluate(() => {
    const result = window.__vfxDisposals;
    delete window.__vfxDisposals;
    return result;
  });
  assert.deepEqual(disposed, { flowTextures: 1, geometries: 5, materials: 5 });

  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  await page.evaluate(() => window.__seer.setQuality('high'));
  await startBattle(page, await findTapPoint(page, target.index));
  await page.evaluate(() => { window.__seer.battle.session.rounds.random = () => 0; });
  await withClock(page, 2, async () => {
    const rest = await at(page, 0);
    const contact = await at(page, 245);
    const peak = await at(page, 258.4);
    assert.equal(peak.hit.damage, 8);
    assert.ok(Math.abs(DISTANCE(rest.player.position, peak.player.position) - 0.23) < 0.00001);
    assert.deepEqual(peak.player.scale, rest.player.scale);
    assert.deepEqual(peak.player.rotation, rest.player.rotation);
    assert.equal(peak.fov, rest.fov);
    assert.equal(peak.meshes, 0);
    assert.equal(peak.fx.heat, 0);
    assert.ok(contact.fx.particles > 0, 'the contact shader samples the simulated dust inside the old flash');
    tacklePixels = await page.evaluate(() => {
      const { post, oceanStar } = window.__seer;
      const trace = oceanStar.pets.opponentBattleMaterial.surface.value;
      const opacity = trace.w;
      const source = post.renderer.domElement;
      const copy = document.createElement('canvas');
      copy.width = 390;
      copy.height = 844;
      const context = copy.getContext('2d', { willReadFrequently: true });
      const read = () => {
        post.render();
        context.drawImage(source, 0, 0, copy.width, copy.height);
        return context.getImageData(0, 0, copy.width, copy.height).data;
      };
      const current = read();
      trace.w = 0;
      const legacy = read();
      trace.w = opacity;
      let peak = 0;
      let changed = 0;
      let error = 0;
      for (let i = 0; i < current.length; i += 4) {
        const delta = Math.max(Math.abs(current[i] - legacy[i]), Math.abs(current[i + 1] - legacy[i + 1]),
          Math.abs(current[i + 2] - legacy[i + 2]));
        peak = Math.max(peak, delta);
        changed += Number(delta > 0);
        error += delta;
      }
      const size = copy.width * copy.height;
      return { peak, fraction: changed / size, mean: error / size };
    });
    assert.ok(tacklePixels.mean < 0.02 && tacklePixels.fraction < 0.003,
      `Tackle's original flash must be visually stable: ${JSON.stringify(tacklePixels)}`);
  });
  await waitForPlayerOrResult(page);
  let highParticles;
  await withClock(page, 0, async () => {
    const launch = await at(page, 270);
    const approach = await at(page, 411);
    assert.equal(launch.fx.motion.phase, 'cast');
    assert.ok(approach.fx.shockRadius > launch.fx.shockRadius && approach.fx.ribbonSegments > 0);
    const impact = await at(page, 480);
    assert.ok(impact.fov < launch.fov && impact.fx.burstRadius === 0);
    const envelope = await at(page, 587);
    assert.ok(envelope.fx.shockRadius >= 0.50 && envelope.depthTested && envelope.fx.particles === 0);
    await shoot('04-spark-shockwave');
    const sparks = await at(page, 772);
    assert.equal(sparks.fx.shockRadius, 0);
    assert.ok(sparks.fx.particles > 90 && sparks.depthTested);
    highParticles = sparks.fx.particles;
    await shoot('05-spark-scatter');
    const bounce = await at(page, 1090);
    assert.ok(bounce.fx.bounces > 0 && bounce.fx.particles < sparks.fx.particles);
  });
  await waitForPlayerOrResult(page);
  await clearState(page);
  for (const tier of ['medium', 'low']) {
    if (tier === 'low') await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate((tier) => window.__seer.setQuality(tier), tier);
    await withClock(page, 0, async () => {
      const cast = await at(page, 378);
      assert.equal(cast.fx.ribbonSegments, tier === 'medium' ? 32 : 18);
      const impact = await at(page, 480);
      if (tier === 'low') {
        assert.equal(impact.fx.motion.shake, 0);
        assert.equal(impact.fov, cast.fov);
      }
      const sparks = await at(page, 710);
      assert.ok(sparks.fx.particles >= 38 && sparks.fx.particles < highParticles);
      highParticles = sparks.fx.particles;
      if (tier === 'low') {
        await page.evaluate(() => window.__seer.battle.leave(performance.now()));
        await clearState(page);
      }
    });
    if (tier === 'medium') {
      await waitForPlayerOrResult(page);
      await clearState(page);
    }
  }
  await page.emulateMedia({ reducedMotion: null });
  await page.waitForFunction(() => !window.__seer.battle.active, undefined, { timeout: 12000 });
  await clearState(page);
  await page.evaluate(() => window.__seer.setQuality('medium'));
  return { scale, tacklePixels };
}
