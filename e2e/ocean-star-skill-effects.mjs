import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { findTapPoint, leaveResult, startBattle, waitForPlayerOrResult } from './ocean-star-battle.mjs';

async function withSkillClock(page, slot, verify) {
  await page.evaluate(() => {
    const { battle } = window.__seer;
    const clock = window.__skillClock = { elapsed: 0, prepare: battle.prepareFrame };
    battle.prepareFrame = function (now) {
      const action = this.session?.rounds.animation.action;
      if (this.session?.returnAt === undefined && action?.actor === 'player' && action.command.kind === 'skill') {
        now = action.startedAt + clock.elapsed;
      }
      return clock.prepare.call(this, now);
    };
  });
  try {
    await page.locator(`#osBattle [data-skill="${slot}"]`).tap();
    await verify();
  } finally {
    await page.evaluate(() => {
      window.__seer.battle.prepareFrame = window.__skillClock.prepare;
      delete window.__skillClock;
      for (const element of document.querySelectorAll('#osBattle > [inert]')) {
        element.getAnimations().forEach((animation) => animation.finish());
      }
    });
  }
}

async function frameAt(page, elapsed) {
  return page.evaluate(async (elapsed) => {
    const { battle, oceanStar, post } = window.__seer;
    window.__skillClock.elapsed = elapsed;
    for (const element of document.querySelectorAll('#osBattle > [inert]')) {
      element.getAnimations().forEach((animation) => {
        animation.pause();
        animation.currentTime = elapsed;
      });
    }
    const start = window.__frames;
    await new Promise((resolve) => {
      const check = () => window.__frames > start ? resolve() : requestAnimationFrame(check);
      requestAnimationFrame(check);
    });
    const [player, enemy] = oceanStar.pets.battleBodies();
    const { skillEffects: fx, rounds } = battle.inspect();
    const root = post.scene.getObjectByName('battle-skill-effects');
    const activeMeshes = root?.children.filter((mesh) => mesh.visible) ?? [];
    const [header, panels] = document.querySelectorAll('#osBattle > :is(.os-battle-header, .os-battle-panels)');
    const controls = panels.querySelector('.os-battle-controls');
    const opacity = (element) => Number(getComputedStyle(element).opacity);
    return {
      fx, hit: rounds.hit, player: player.getWorldPosition(player.position.clone()).toArray(),
      enemy: enemy.getWorldPosition(enemy.position.clone()).toArray(), lean: player.rotation.x,
      attached: root?.parent === post.scene,
      depthTested: activeMeshes.every((mesh) => mesh.material.depthTest && !mesh.material.depthWrite),
      batches: activeMeshes.length,
      heat: post.outputPass.uniforms.uBattleHeat.value,
      hud: [opacity(header), opacity(panels), opacity(panels) * opacity(controls)],
      hudLocked: header.inert && panels.inert,
    };
  }, elapsed);
}

async function verifyCleared(page) {
  assert.deepEqual(await page.evaluate(() => {
    const { battle, post } = window.__seer;
    return {
      particles: battle.inspect()?.skillEffects?.particleCount ?? 0,
      attached: Boolean(post.scene.getObjectByName('battle-skill-effects')),
      heat: post.outputPass.uniforms.uBattleHeat.value,
    };
  }), { particles: 0, attached: false, heat: 0 });
}

const horizontalDistance = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

async function verifySparkAndTackle(page, shoot) {
  await withSkillClock(page, 2, async () => {
    const rest = await frameAt(page, 0);
    await frameAt(page, 246);
    const hit = await frameAt(page, 258.4);
    assert.ok(Math.abs(horizontalDistance(rest.player, hit.player) - 0.23) < 1e-5, 'Tackle keeps the legacy lunge');
    assert.equal(hit.lean, rest.lean);
    assert.equal(hit.hit.damage, 8);
    assert.equal(hit.batches, 0);
    assert.equal(hit.heat, 0);
  });
  await waitForPlayerOrResult(page);
  await withSkillClock(page, 0, async () => {
    const first = await frameAt(page, 265);
    const later = await frameAt(page, 410);
    assert.equal(first.fx.phase, 'wave');
    assert.equal(later.fx.phase, 'wave');
    assert.deepEqual(first.player, later.player, 'Spark is cast at range');
    assert.ok(horizontalDistance(first.fx.center, first.enemy) - horizontalDistance(later.fx.center, later.enemy) > 0.45);
    await frameAt(page, 481);
    const shell = await frameAt(page, 610);
    assert.equal(shell.fx.phase, 'envelope');
    assert.ok(shell.fx.shockRadius >= 0.59 && shell.attached && shell.depthTested);
    assert.ok(horizontalDistance(shell.fx.center, shell.enemy) < 1e-6);
    assert.equal(shell.fx.sparks, 0);
    await shoot('04-spark-wave');
    const burst = await frameAt(page, 814);
    assert.equal(burst.fx.phase, 'sparks');
    assert.equal(burst.fx.shockRadius, 0);
    assert.ok(burst.fx.sparks >= 100 && burst.attached && burst.depthTested);
    await shoot('05-spark-burst');
    await page.evaluate(() => window.__seer.setQuality('low'));
    const low = (await frameAt(page, 814)).fx;
    assert.ok(low.sparks >= 40 && low.sparks < burst.fx.sparks && low.lifetimeMs < burst.fx.lifetimeMs);
    // Exercise the teardown even when a return interrupts an active effect.
    await page.evaluate(() => window.__seer.battle.leave(performance.now()));
    await verifyCleared(page);
  });
  await page.waitForFunction(() => !window.__seer.battle.active);
  await verifyCleared(page);
}

export async function verifyOceanStarSkillEffects(page, shotsDir) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__seer.setQuality('high'));
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const shoot = async (name) => {
    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}-390x844.png`), scale: 'css', timeout: 60000 });
  };

  let index = await page.evaluate(() => window.__seer.battle.inspect()?.index);
  if (index === undefined) {
    const target = await findTapPoint(page);
    index = target.index;
    await startBattle(page, target);
  }
  await verifySparkAndTackle(page, shoot);
  await page.evaluate(() => window.__seer.setQuality('high'));
  await startBattle(page, await findTapPoint(page, index));
  await verifyCleared(page);
  const charges = [];
  for (const [slot, impactDamage] of [[3, 24], [1, 9]]) {
    await withSkillClock(page, slot, async () => {
      const rest = await frameAt(page, 0);
      const dash = [];
      for (const time of [250, 315, 380]) dash.push(await frameAt(page, time));
      const gaps = dash.map(({ player, enemy }) => horizontalDistance(player, enemy));
      assert.ok(gaps[0] - gaps[1] > 0 && gaps[1] - gaps[2] > (gaps[0] - gaps[1]) * 1.25, 'dash accelerates in world space');
      assert.ok(dash.every(({ fx, attached, depthTested, hud, hudLocked }) =>
        fx.phase === 'dash' && attached && depthTested && hud.every((alpha) => alpha <= 0.05) && hudLocked));
      if (slot === 3) await shoot('01-flame-wheel-dash');

      const impact = await frameAt(page, 427);
      assert.equal(impact.hit.damage, impactDamage);
      assert.ok(horizontalDistance(rest.player, impact.player) > 0.45, 'attacker travels most of the gap to contact');
      assert.ok(horizontalDistance(impact.player, impact.enemy) < 1.0, 'pet models meet at contact');
      const freeze = await frameAt(page, 472);
      assert.deepEqual(freeze.player, impact.player);
      assert.deepEqual(freeze.enemy, impact.enemy);
      const coast = await frameAt(page, 517);
      if (slot === 3) assert.ok(horizontalDistance(rest.player, coast.player) > horizontalDistance(rest.player, impact.player));
      else assert.deepEqual(coast.player, impact.player, 'the heavier charge holds contact longer');
      const recoil = await frameAt(page, 552);
      assert.ok(horizontalDistance(rest.player, recoil.player) > horizontalDistance(rest.player, impact.player));
      const burn = await frameAt(page, 807);
      assert.equal(burn.fx.phase, 'burn');
      assert.ok(burn.fx.flames > 0 && burn.fx.embers > 0 && burn.batches <= 4);
      assert.equal(burn.heat > 0.5, slot === 1);
      assert.ok(burn.hud.every((alpha) => alpha <= 0.05));
      await shoot(slot === 3 ? '02-flame-wheel-burn' : '03-blazing-charge');

      if (slot === 1) {
        let previous = burn.fx;
        for (const tier of ['medium', 'low']) {
          await page.evaluate((tier) => window.__seer.setQuality(tier), tier);
          const scaled = (await frameAt(page, 807)).fx;
          assert.ok(scaled.lifetimeMs < previous.lifetimeMs && scaled.particleCount < previous.particleCount);
          assert.ok(scaled.flames > 5 && scaled.embers > 20 && scaled.sparks > 15, `${tier} preserves all three fire layers`);
          assert.equal(scaled.flameRadius, burn.fx.flameRadius);
          previous = scaled;
        }
        await page.evaluate(() => window.__seer.setQuality('high'));
      }
      charges.push({ route: [...dash.map(({ player }) => player), impact.player], shake: Math.abs(freeze.fx.shake), fire: burn.fx });
    });
    const result = await waitForPlayerOrResult(page);
    if (slot === 3) {
      assert.equal(result.hp.beier, 9);
      assert.equal(result.log.filter((line) => line.includes('灼烧')).length, 2);
    } else {
      assert.equal(result.outcome, 'victory');
    }
    await verifyCleared(page);
  }
  const [wheel, blazing] = charges;
  assert.deepEqual(blazing.route, wheel.route, 'both charges use the same acceleration and contact path');
  assert.ok(blazing.shake > wheel.shake * 2);
  const radiusRatio = blazing.fire.flameRadius / wheel.fire.flameRadius;
  const heightRatio = blazing.fire.flameHeight / wheel.fire.flameHeight;
  assert.ok(radiusRatio >= 2.5 && heightRatio >= 2.5 && blazing.fire.flames >= wheel.fire.flames * 2.5);
  await leaveResult(page, '战斗胜利');
  await verifyCleared(page);

  await page.evaluate(() => window.__seer.setQuality('medium'));
  return { radiusRatio, heightRatio };
}
