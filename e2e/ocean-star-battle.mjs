import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const waitFrames = async (page, count) => {
  const start = await page.evaluate(() => window.__frames);
  await page.waitForFunction((target) => window.__frames >= target, start + count);
};

async function visibleTarget(page) {
  const target = await page.evaluate(() => {
    const { oceanStar, camera } = window.__seer;
    const canvas = document.getElementById('game');
    const rect = canvas.getBoundingClientRect();
    const projected = camera.position.clone();
    return oceanStar.pets.getBeierVisibility().live.flatMap((index) => {
      const { position, home } = oceanStar.pets.beier[index];
      projected.copy(position);
      projected.y += home.height * 0.48;
      const distance = projected.distanceTo(camera.position);
      projected.project(camera);
      const x = rect.left + rect.width * (projected.x + 1) / 2;
      const y = rect.top + rect.height * (1 - projected.y) / 2;
      if (projected.z <= -1 || projected.z >= 1 || document.elementFromPoint(x, y) !== canvas ||
        oceanStar.pickBeier(camera, projected, rect.height, true) !== index) return [];
      return [{ x, y, index, distance }];
    }).sort((a, b) => a.distance - b.distance)[0];
  });
  assert.ok(target, 'a visible wild Beier must be pickable at its rendered position');
  return target;
}

async function watchEncounter(page, captureOpening) {
  await page.evaluate((capture) => {
    const { battle, camera, controls, oceanStar, post, walker } = window.__seer;
    const worldState = () => ({
      player: [walker.x, walker.y, walker.z],
      camera: camera.position.toArray(),
      rotation: camera.quaternion.toArray(),
      pets: oceanStar.pets.beier.map(({ position, heading, pitch, roll, tuck, retreating }) =>
        [position.x, position.y, position.z, heading, pitch, roll, tuck, retreating]),
      visibility: oceanStar.pets.getBeierVisibility(),
      suspended: controls.suspended,
    });
    const report = { before: null, after: null, effect: null, minClearance: Infinity, faded: false, closest: Infinity };
    window.__a66 = report;
    document.getElementById('game').addEventListener('pointerup', () => { report.before = worldState(); }, { capture: true, once: true });
    const tick = () => {
      const encounter = battle.inspect();
      if (encounter && report.before) {
        const lens = post.getBattleLens();
        const visibility = oceanStar.pets.getBeierVisibility();
        report.minClearance = Math.min(report.minClearance, oceanStar.getCameraDiagnostics().minClearance);
        if (encounter.introMs === null) {
          const center = oceanStar.pets.beier[encounter.index].position;
          report.closest = Math.min(report.closest, camera.position.distanceTo(center));
          if (visibility.others > 0 && visibility.opacity > 0 && visibility.opacity < 1) report.faded = true;
          if (!report.effect && lens.distortion >= 1.03 && lens.vignette >= 0.2 && lens.flash >= 0.48) {
            report.effect = lens;
            if (capture) {
              const copy = document.createElement('canvas');
              copy.width = innerWidth;
              copy.height = innerHeight;
              copy.getContext('2d').drawImage(post.renderer.domElement, 0, 0, copy.width, copy.height);
              report.image = copy.toDataURL('image/png').split(',')[1];
            }
          }
        }
      } else if (report.before) {
        report.after = worldState();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, captureOpening);
}

async function frameRate(page) {
  return page.evaluate(() => new Promise((resolve) => {
    const samples = [];
    let previous;
    const tick = (now) => {
      if (previous !== undefined) samples.push(now - previous);
      previous = now;
      if (samples.length < 48) requestAnimationFrame(tick);
      else {
        samples.sort((a, b) => a - b);
        const middle = samples.slice(4, -4);
        resolve(1000 * middle.length / middle.reduce((sum, sample) => sum + sample, 0));
      }
    };
    requestAnimationFrame(tick);
  }));
}

async function verifyReturn(page, count) {
  await page.waitForFunction(() => window.__a66?.after);
  const { before, after, minClearance } = await page.evaluate(() => {
    const { before, after, minClearance } = window.__a66;
    return { before, after, minClearance };
  });
  const cameraError = Math.hypot(...before.camera.map((v, i) => v - after.camera[i]));
  const rotationDot = Math.abs(before.rotation.reduce((sum, v, i) => sum + v * after.rotation[i], 0));
  assert.ok(cameraError <= 0.15, `return position error ${cameraError.toFixed(3)}m`);
  assert.ok(rotationDot >= 0.9999, 'camera orientation must return to the exploration pose');
  assert.ok(minClearance >= 0.34, `camera must clear terrain and obstacles (got ${minClearance.toFixed(3)}m)`);
  assert.deepEqual(after.player, before.player, 'moving the battle camera must hold the exploration walker in place');
  assert.deepEqual(after.pets, before.pets, 'the wild Beier behavior and world positions must remain paused through the return');
  assert.equal(after.visibility.others, count);
  assert.equal(after.visibility.participant, null);
  assert.equal(after.suspended, false);
  return { cameraError, minClearance };
}

export async function verifyOceanStarBattle(page, shotsDir) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(async () => {
    const { oceanStar, cam, setQuality } = window.__seer;
    oceanStar.resetToSpawn(cam);
    await setQuality('medium');
  });
  await waitFrames(page, 20);
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const screenshot = (name) => shotsDir && page.screenshot({ path: path.join(shotsDir, name + '-390x844.png'), scale: 'css' });
  const command = (name) => page.locator(`#osBattle [data-command="${name}"]`);
  const count = await page.evaluate(() => window.__seer.oceanStar.pets.getBeierVisibility().others);
  const captureCount = await page.evaluate(() => window.__seer.inventory.snapshot.captures.length);
  const exploreFps = await frameRate(page);

  const fleeTarget = await visibleTarget(page);
  await page.mouse.move(fleeTarget.x, fleeTarget.y);
  const selection = () => page.evaluate((index) => {
    const { oceanStar } = window.__seer;
    const color = oceanStar.pets.group.getObjectByName('beier').instanceColor;
    const slot = oceanStar.pets.getBeierVisibility().live.indexOf(index);
    return color.getZ(slot);
  }, fleeTarget.index);
  const hovered = await selection();
  assert.ok(hovered > 1, 'hovering must highlight the picked instance');
  await page.mouse.down();
  assert.ok(await selection() > hovered, 'pointer down must strengthen the highlight before opening');
  await watchEncounter(page, Boolean(shotsDir));
  await page.mouse.up();
  await command('attack').waitFor();
  const opening = await page.evaluate(() => {
    const { battle, oceanStar, camera, robotView, post, controls } = window.__seer;
    const { before, effect, faded, closest, image } = window.__a66;
    const encounter = battle.inspect();
    const enemy = oceanStar.pets.beier[encounter.index];
    const hero = robotView.group.position;
    const axis = hero.clone().sub(enemy.position).setY(0).normalize();
    const mid = hero.clone().lerp(enemy.position, 0.5);
    const view = camera.position.clone().sub(mid).setY(0).normalize();
    const focus = [hero.clone().add({ x: 0, y: 0.64, z: 0 }), hero.clone().copy(enemy.position).add({ x: 0, y: 0.25, z: 0 })]
      .map((p) => p.project(camera).toArray());
    return { before, effect, faded, closest, image, encounter, focus, facing: Math.abs(axis.dot(view)),
      pets: oceanStar.pets.getBeierVisibility(), neutral: post.getBattleLens(), suspended: controls.suspended };
  });
  assert.equal(opening.encounter.index, fleeTarget.index);
  assert.ok(opening.encounter.introMs > 800 && opening.encounter.introMs <= 1400, JSON.stringify(opening.encounter));
  assert.ok(opening.effect?.distortion >= 1.03 && opening.effect.distortion <= 1.08 && opening.effect.vignette >= 0.2 && opening.effect.flash >= 0.48);
  assert.ok(opening.faded, 'other Beier must pass through fractional opacity before disappearing');
  assert.ok(opening.closest < fleeTarget.distance - 0.6, 'the opening must dolly toward the clicked Beier');
  assert.equal(opening.pets.others, 0);
  assert.equal(opening.pets.participant, fleeTarget.index);
  assert.ok(opening.suspended);
  assert.deepEqual([opening.neutral.distortion, opening.neutral.vignette, opening.neutral.flash], [1, 0, 0]);
  assert.ok(opening.facing >= 0.59 && opening.facing <= 0.82, `battle shot must look at the pair from the side, cos=${opening.facing}`);
  assert.ok(opening.focus.every(([x, y, z]) => Math.abs(x) < 0.96 && Math.abs(y) < 0.85 && Math.abs(z) < 1), JSON.stringify(opening.focus));
  if (shotsDir) {
    assert.ok(opening.image, 'opening shot must contain the rendered effect frame');
    writeFileSync(path.join(shotsDir, '01-opening-390x844.png'), Buffer.from(opening.image, 'base64'));
    await screenshot('02-battle');
  }

  for (const [key, text] of [['attack', '攻击'], ['skill', '技能'], ['flee', '逃跑']]) {
    assert.equal(await command(key).textContent(), text);
    assert.equal(await command(key).isEnabled(), true);
    const dimensions = await command(key).boundingBox();
    assert.ok(dimensions.width >= 48 && dimensions.height >= 48);
  }
  await page.keyboard.down('w');
  await page.keyboard.down('Space');
  await page.keyboard.press('r');
  await page.keyboard.press('b');
  const battleFps = await frameRate(page);
  await page.keyboard.up('w');
  await page.keyboard.up('Space');
  assert.deepEqual(await page.evaluate(() => {
    const { walker, inventoryPanel } = window.__seer;
    return { player: [walker.x, walker.y, walker.z], bag: inventoryPanel.isOpen };
  }), { player: opening.before.player, bag: false });
  assert.ok(battleFps >= exploreFps * 0.85, `battle FPS ${battleFps.toFixed(1)} vs explore ${exploreFps.toFixed(1)}`);

  await command('flee').tap();
  const fled = await verifyReturn(page, count);
  assert.equal(await page.evaluate(() => window.__seer.inventory.snapshot.captures.length), captureCount);
  await page.keyboard.down('w');
  await page.waitForFunction(([x, z]) => Math.hypot(window.__seer.walker.x - x, window.__seer.walker.z - z) > 0.05,
    [opening.before.player[0], opening.before.player[2]]);
  await page.keyboard.up('w');
  await waitFrames(page, 12);
  assert.ok(await page.evaluate(() => {
    const last = window.__a66.after.pets;
    return window.__seer.oceanStar.pets.beier.some(({ pitch }, i) => Math.abs(pitch - last[i][4]) > 1e-4);
  }), 'wild Beier must resume their behavior after fleeing');

  const caughtTarget = await visibleTarget(page);
  await watchEncounter(page, false);
  await page.touchscreen.tap(caughtTarget.x, caughtTarget.y);
  await command('attack').waitFor();
  assert.equal(await page.evaluate(() => window.__seer.battle.inspect().index), caughtTarget.index);
  const beierHp = page.getByRole('progressbar', { name: '贝尔体力' });
  const seerHp = page.getByRole('progressbar', { name: '赛尔体力' });
  const beierBefore = Number(await beierHp.getAttribute('aria-valuenow'));
  const seerBefore = Number(await seerHp.getAttribute('aria-valuenow'));
  await command('attack').tap();
  const damage = page.locator('.os-battle-damage[data-target="beier"]:not([hidden])');
  await damage.waitFor();
  assert.equal(await damage.textContent(), '−8');
  assert.equal(Number(await beierHp.getAttribute('aria-valuenow')), beierBefore - 8);
  const playerHit = await page.evaluate(() => window.__seer.battle.inspect().rounds.hit);
  if (shotsDir) await screenshot('03-hit');
  const counter = await (await page.waitForFunction(() => {
    const hit = window.__seer.battle.inspect()?.rounds.hit;
    return hit?.target === 'seer' && hit;
  })).jsonValue();
  assert.ok(counter.at - playerHit.at >= 600 && counter.at - playerHit.at <= 1000);
  assert.equal(Number(await seerHp.getAttribute('aria-valuenow')), seerBefore - counter.damage);
  await page.waitForFunction(() => window.__seer.battle.inspect().rounds.round === 2);
  for (const action of ['skill', 'attack', 'skill']) await command(action).tap();

  await page.getByRole('heading', { name: '战斗胜利' }).waitFor();
  assert.equal(await beierHp.getAttribute('aria-valuenow'), '0');
  const captured = await page.evaluate(() => {
    const { oceanStar, inventory } = window.__seer;
    return { pets: oceanStar.pets.getBeierVisibility(), captures: inventory.snapshot.captures };
  });
  assert.equal(captured.pets.participant, null);
  assert.equal(captured.pets.others, 0);
  assert.ok(!captured.pets.live.includes(caughtTarget.index));
  assert.equal(captured.captures.length, captureCount + 1);
  assert.deepEqual(captured.captures.at(-1), { pet: 'beier', encounterId: `ocean-star:beier:${caughtTarget.index}` });
  await screenshot('04-victory');
  await page.getByRole('button', { name: '继续探索' }).tap();
  const won = await verifyReturn(page, count - 1);
  await page.keyboard.press('b');
  await page.getByRole('button', { name: '图鉴', exact: true }).tap();
  assert.match(await page.locator('[data-codex-captures="beier"]').textContent(), /已收服 [1-9]\d* 只/);
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  assert.deepEqual(await page.evaluate(() => window.__seer.inventory.snapshot.captures), captured.captures);
  assert.equal(await page.evaluate(() => window.__seer.oceanStar.pets.getBeierVisibility().others), count - 1);
  return { openingMs: opening.encounter.introMs, exploreFps, battleFps, ...fled, victoryError: won.cameraError };
}
