import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { findTapPoint, pauseFrames, waitForPlayerOrResult } from './ocean-star-battle.mjs';

const SHOTS = {
  wheelDash: '01-flame-wheel-dash',
  wheelBurn: '02-flame-wheel-burn',
  heavy: '03-blazing-charge',
  shell: '04-spark-shockwave',
  sparks: '05-spark-scatter',
};

async function installClock(page) {
  await page.evaluate(() => {
    const { battle, camera, oceanStar } = window.__seer;
    const [attacker, defender] = oceanStar.pets.battleBodies();
    const atRest = attacker.position.clone();
    const facing = defender.position.clone().sub(atRest).setY(0).normalize();
    const originalCamera = camera.quaternion.clone();
    const originalEmission = defender.material.emissiveIntensity;
    const delta = atRest.clone();
    const prepare = battle.prepareFrame;
    const clock = window.__skillClock = { prepare, age: 0, target: 0, trace: [] };
    battle.prepareFrame = function (now) {
      const { action } = this.session?.rounds.animation ?? {};
      if (action?.actor !== 'player' || action.command.kind !== 'skill') return prepare.call(this, now);
      const age = Math.min(clock.age + 1000 / 60, clock.target);
      const frame = prepare.call(this, action.startedAt + age);
      const { hit, impactAt } = this.session.rounds.animation;
      const impactAge = impactAt === null ? -1 : action.startedAt + age - impactAt;
      // Freeze the actual A83 and damage animations on the same clock as the scene.
      const ui = [...document.querySelectorAll('#osBattle :is(.os-battle-header, .os-battle-panels, .os-battle-result)')];
      for (const panel of ui) {
        for (const animation of panel.getAnimations()) {
          animation.pause();
          animation.currentTime = age;
        }
      }
      const damage = document.querySelector('#osBattle .os-battle-damage span');
      for (const animation of damage?.getAnimations() ?? []) {
        animation.pause();
        animation.currentTime = hit ? action.startedAt + age - hit.at : 492;
      }
      if (clock.age !== age || clock.trace.length === 0) {
        const effects = battle.inspectSkillEffects();
        const mesh = oceanStar.group.getObjectByName('ocean-star-battle-skill-vfx');
        const shell = mesh?.getObjectByName('battle-wave-shell');
        clock.trace.push({
          age, impactAge, effects, hit,
          travel: delta.subVectors(attacker.position, atRest).dot(facing),
          gap: Math.hypot(attacker.position.x - defender.position.x, attacker.position.z - defender.position.z),
          player: attacker.position.toArray(), playerScale: attacker.scale.toArray(),
          enemy: defender.position.toArray(), enemyRotation: defender.rotation.toArray(),
          camera: camera.quaternion.angleTo(originalCamera),
          flash: defender.material.emissiveIntensity - originalEmission,
          burnUniform: oceanStar.pets.opponentScorch.x,
          opacity: ui.map((panel) => Number(getComputedStyle(panel).opacity)),
          inert: ui.every((panel) => panel.inert),
          damageVisible: damage && !damage.parentElement.hidden && Number(getComputedStyle(damage).opacity) > 0.8,
          meshes: mesh?.children.filter(({ visible }) => visible).map(({ name, material, geometry }) => ({
            name, shader: material.isShaderMaterial, depth: material.depthTest, geometry: geometry.type,
          })) ?? [],
          shellOffset: shell?.visible ? Math.hypot(shell.position.x - defender.position.x, shell.position.z - defender.position.z) : null,
        });
      }
      clock.age = age;
      return frame;
    };
  });
}

async function seek(page, age) {
  await page.evaluate((value) => { window.__skillClock.target = value; }, age);
  await page.waitForFunction((value) => window.__skillClock.age === value, age, { timeout: 15000 });
  return page.evaluate(() => window.__skillClock.trace.at(-1));
}

async function releaseClock(page) {
  await page.evaluate(() => {
    const { battle } = window.__seer;
    battle.prepareFrame = window.__skillClock.prepare;
    delete window.__skillClock;
    document.querySelector('#osBattle').getAnimations({ subtree: true }).forEach((animation) => animation.play());
  });
}

async function assertClean(page) {
  const state = await page.evaluate(() => {
    const { battle, oceanStar, post } = window.__seer;
    const vfx = battle.inspectSkillEffects();
    return {
      visible: Boolean(oceanStar.group.getObjectByName('ocean-star-battle-skill-vfx')),
      particles: (vfx?.flames ?? 0) + (vfx?.smoke ?? 0) + (vfx?.sparks ?? 0) + (vfx?.embers ?? 0),
      trail: vfx?.trailSegments ?? 0, glow: post.outputPass.uniforms.uBattleHeat.value,
      scorch: oceanStar.pets.opponentScorch.x,
    };
  });
  assert.deepEqual(state, { visible: false, particles: 0, trail: 0, glow: 0, scorch: 0 });
}

export async function verifyBattleSkillEffects(page, shotsDir) {
  await page.setViewportSize({ width: 390, height: 844 });
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  async function cast(slot, tier, marks, doneAt, interrupt = false) {
    await page.evaluate(async (tier) => {
      const { setQuality, oceanStar, cam } = window.__seer;
      await setQuality(tier);
      oceanStar.resetToSpawn(cam);
    }, tier);
    await pauseFrames(page, 14);
    const target = await findTapPoint(page);
    await page.touchscreen.tap(target.x, target.y);
    const move = page.locator(`#osBattle [data-skill="${slot}"]`);
    await move.waitFor({ state: 'visible', timeout: 12000 });
    const rest = await page.evaluate(() => {
      const [player, enemy] = window.__seer.oceanStar.pets.battleBodies();
      return { scale: player.scale.toArray(), gap: Math.hypot(player.position.x - enemy.position.x, player.position.z - enemy.position.z) };
    });
    await installClock(page);
    const frames = {};
    try {
      await move.tap();
      for (const [label, age] of Object.entries(marks).sort((a, b) => a[1] - b[1])) {
        frames[label] = await seek(page, age);
        if (shotsDir && tier === 'high' && SHOTS[label] && !(slot === 1 && label === 'wheelDash')) {
          await page.screenshot({ path: join(shotsDir, `${SHOTS[label]}-390x844.png`), scale: 'css', timeout: 60000 });
        }
      }
      if (!interrupt) {
        await page.evaluate((value) => { window.__skillClock.target = value; }, doneAt);
        await page.waitForFunction(() => window.__seer.battle.inspect()?.rounds.action?.actor !== 'player');
      }
    } finally {
      await releaseClock(page);
    }
    if (interrupt) {
      await page.evaluate(() => window.__seer.battle.leave(performance.now()));
    } else {
      await waitForPlayerOrResult(page);
      await assertClean(page);
      await page.locator('#osBattle [data-command="flee"]').tap();
      await page.locator('#osBattle [data-confirm-flee]').tap();
    }
    await page.waitForFunction(() => !window.__seer.battle.active, undefined, { timeout: 15000 });
    await assertClean(page);
    return { ...frames, rest };
  }

  const charge = { ready: 85, approach: 340, wheelDash: 416, impact: 470, wheelStop: 528 };
  const wheel = await cast(3, 'high', { ...charge, wheelBurn: 748, twitch: 778, lastFlame: 1380 }, 1910);
  const heavy = await cast(1, 'high', { ...charge, heavyStop: 570, heavy: 748, twitch: 778 }, 2010);
  const spark = await cast(0, 'high', { wave: 385, impact: 510, shell: 579, sparks: 816, bounce: 1018 }, 1500);
  const tackle = await cast(2, 'high', { tap: 245, flash: 260, peak: 258.4 }, 780);
  const medium = await cast(3, 'medium', { wheelDash: 416, impact: 470, wheelBurn: 748 }, 1910);
  const low = await cast(3, 'low', { wheelDash: 416, impact: 470, wheelBurn: 748 }, 1910, true);
  await page.evaluate(() => window.__seer.setQuality('medium'));

  for (const move of [wheel, heavy]) {
    assert.ok(move.ready.travel < -0.10 && move.ready.playerScale[1] < move.rest.scale[1] * 0.81);
    assert.ok(move.wheelDash.travel > move.approach.travel * 1.9 && move.wheelDash.travel > 0.6);
    assert.ok(move.wheelDash.playerScale[2] > move.rest.scale[2] * 1.28);
    assert.ok(move.impact.gap >= 0.48 && move.impact.gap < 0.67, JSON.stringify(move.impact));
    assert.deepEqual(move.impact.player, move.wheelStop.player);
    assert.ok(move.wheelDash.effects.trailSegments >= 13, JSON.stringify(move.wheelDash.effects));
    assert.ok(move.wheelDash.meshes.some(({ name, shader, depth }) => name === 'battle-speed-ribbon' && shader && depth));
  }
  const normalizedTravel = (move) => move.wheelDash.travel / move.impact.travel;
  assert.ok(Math.abs(normalizedTravel(heavy) - normalizedTravel(wheel)) < 1e-5);
  assert.deepEqual(heavy.impact.player, heavy.heavyStop.player);
  assert.ok(heavy.heavyStop.camera > wheel.wheelStop.camera);
  assert.equal(wheel.impact.hit?.damage, 24);
  assert.equal(heavy.impact.hit?.damage, 31);
  assert.equal(tackle.tap.hit?.damage, 8);
  assert.ok(Math.abs(tackle.peak.travel - 0.23) < 1e-6 && tackle.flash.flash > 1);
  assert.deepEqual(tackle.flash.playerScale, tackle.rest.scale);
  assert.equal(tackle.flash.effects?.attached, false);
  assert.ok(tackle.flash.camera < 1e-6);
  assert.deepEqual(tackle.flash.meshes, []);

  const small = wheel.wheelBurn.effects;
  const big = heavy.heavy.effects;
  const ratio = big.flameRadius / small.flameRadius;
  assert.ok(ratio >= 2.5 && big.flameHeight / small.flameHeight >= 2.5 && big.ringRadius / small.ringRadius >= 2.5);
  assert.ok(big.heat > 0.4 && small.heat === 0);
  assert.ok(small.flames >= 6 && small.embers > 0 && small.smoke > 0);
  assert.ok(big.flames > small.flames * 2 && big.sparks > small.sparks * 2);
  assert.ok(wheel.lastFlame.effects.scorch > 0 && wheel.lastFlame.effects.flames > 0);
  assert.ok(wheel.wheelBurn.burnUniform > 0.8);
  assert.notDeepEqual(wheel.wheelBurn.enemyRotation, wheel.twitch.enemyRotation);
  assert.ok(small.burnMs >= 1000 && small.burnMs <= 1500);
  for (const shot of [wheel.wheelDash, wheel.wheelBurn, heavy.heavy, spark.shell, spark.sparks]) {
    assert.deepEqual(shot.opacity, [0, 0, 0]);
    assert.ok(shot.inert);
    assert.ok(shot.meshes.every(({ shader, depth }) => shader && depth));
  }
  assert.ok(wheel.wheelBurn.damageVisible && spark.shell.damageVisible);
  assert.ok(spark.wave.shellOffset > 0.5 && spark.shell.shellOffset < 0.01);
  assert.ok(spark.shell.effects.waveRadius > 0.53 && spark.shell.effects.sparks === 0);
  assert.ok(spark.sparks.effects.sparks >= 85 && spark.bounce.effects.bounces > 0);
  assert.equal(spark.impact.hit?.damage, 10);
  assert.ok(small.burnMs > medium.wheelBurn.effects.burnMs && medium.wheelBurn.effects.burnMs > low.wheelBurn.effects.burnMs);
  assert.ok(wheel.wheelDash.effects.trailSegments > medium.wheelDash.effects.trailSegments &&
    medium.wheelDash.effects.trailSegments > low.wheelDash.effects.trailSegments);
  assert.ok(small.flames > medium.wheelBurn.effects.flames && medium.wheelBurn.effects.flames > low.wheelBurn.effects.flames);
  return { dash: wheel.impact.travel, ratio, burnMs: small.burnMs, sparks: spark.sparks.effects.sparks,
    bounces: spark.bounce.effects.bounces, waveRadius: spark.shell.effects.waveRadius };
}
