import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const selector = (command) => `#osBattle [data-command="${command}"]`;
const pauseFrames = (page, frames) => page.evaluate((count) => new Promise((resolve) => {
  const target = window.__frames + count;
  const frame = () => window.__frames >= target ? resolve() : requestAnimationFrame(frame);
  requestAnimationFrame(frame);
}), frames);

async function sampleFps(page) {
  return page.evaluate(() => new Promise((resolve) => {
    let first;
    let startFrame;
    const frame = (now) => {
      first ??= now;
      startFrame ??= window.__frames;
      if (now - first >= 1600) resolve((window.__frames - startFrame) * 1000 / (now - first));
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }));
}

async function findTapPoint(page, preferredIndex, touch = true) {
  const target = await page.evaluate(({ preferredIndex, touch }) => {
    const { oceanStar, camera } = window.__seer;
    const game = document.querySelector('#game');
    const box = game.getBoundingClientRect();
    const points = oceanStar.pets.beier.map(({ position, home }, index) => {
      const projected = camera.position.clone().copy(position);
      projected.y += home.height * 0.49;
      projected.project(camera);
      return { index, projected };
    });
    if (preferredIndex !== undefined) points.sort((a, b) => Number(b.index === preferredIndex) - Number(a.index === preferredIndex));
    for (const { index, projected } of points) {
      if (projected.z <= -1 || projected.z >= 1) continue;
      // Aim a few pixels beside the model center to exercise the wider touch ray.
      const x = box.left + (projected.x + 1) * box.width / 2 + (touch ? 5 : 0);
      const y = box.top + (1 - projected.y) * box.height / 2;
      if (document.elementFromPoint(x, y) !== game) continue;
      const ndc = { x: 2 * (x - box.left) / box.width - 1, y: 1 - 2 * (y - box.top) / box.height };
      if (oceanStar.pickBeier(camera, ndc, box.height, touch) === index) return { index, x, y };
    }
  }, { preferredIndex, touch });
  assert.ok(target, `a visible wild Beier must accept a ${touch ? 'touch' : 'mouse'} ray at spawn`);
  return target;
}

async function observeIntro(page, capture) {
  await page.evaluate((captureFrame) => {
    const { post, battle, camera, oceanStar } = window.__seer;
    const render = post.render;
    const trace = { peak: null, picture: null, travel: 0, clearance: Infinity, faded: false, near: Infinity };
    window.__battleTrace = trace;
    post.render = function () {
      render.call(this);
      const encounter = battle.inspect();
      if (!encounter) return;
      if (encounter.introMs !== null) {
        post.render = render;
        return;
      }
      const p = camera.position;
      const [x, y, z] = encounter.originalCamera;
      trace.travel = Math.max(trace.travel, Math.hypot(p.x - x, p.y - y, p.z - z));
      const { position } = oceanStar.pets.beier[encounter.index];
      trace.near = Math.min(trace.near, p.distanceTo(position));
      trace.clearance = Math.min(trace.clearance, oceanStar.getCameraDiagnostics().minClearance);
      const { opacity, others } = oceanStar.pets.getBeierVisibility();
      trace.faded ||= others > 0 && opacity > 0 && opacity < 1;
      const lens = post.getBattleLens();
      if (lens.distortion >= 1.03 && lens.vignette > 0.25 && lens.flash > 0.56) {
        if (trace.peak) return;
        trace.peak = lens;
        if (captureFrame) {
          const frame = document.createElement('canvas');
          const scene = post.renderer.domElement;
          frame.width = scene.clientWidth;
          frame.height = scene.clientHeight;
          frame.getContext('2d').drawImage(scene, 0, 0, frame.width, frame.height);
          trace.picture = frame.toDataURL('image/png').split(',')[1];
        }
      }
    };
  }, capture);
}

async function startBattle(page, target, input = 'touch') {
  if (input === 'press') {
    const input = await page.context().newCDPSession(page);
    try {
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: target.x, y: target.y }] });
      const highlight = await page.evaluate(() => {
        const { battle, oceanStar } = window.__seer;
        const { pressed } = oceanStar.pets.getBeierVisibility();
        const model = oceanStar.pets.group.getObjectByName('beier');
        return { pressed, active: battle.active, brighter: model.instanceColor.getX(pressed) > 1 };
      });
      assert.deepEqual(highlight, { pressed: target.index, active: false, brighter: true });
      await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await input.detach();
    }
  } else if (input === 'mouse') {
    await page.mouse.click(target.x, target.y);
  } else {
    await page.touchscreen.tap(target.x, target.y);
  }
  await page.waitForFunction((index) => window.__seer.battle.inspect()?.index === index, target.index, { timeout: 12000 });
  const opening = await page.evaluate(() => {
    const { battle, oceanStar, walker } = window.__seer;
    return {
      original: battle.inspect().originalCamera,
      rotation: battle.inspect().originalRotation,
      walker: [walker.x, walker.y, walker.z],
      others: oceanStar.pets.beier.map(({ position, heading, pitch, roll, tuck, retreating }) =>
        [position.x, position.y, position.z, heading, pitch, roll, tuck, retreating]),
    };
  });
  await page.locator('#osBattle').waitFor({ state: 'visible', timeout: 12000 });
  const ready = await page.evaluate(() => {
    const { battle, oceanStar, controls } = window.__seer;
    return {
      introMs: battle.inspect().introMs,
      visibility: oceanStar.pets.getBeierVisibility(),
      others: oceanStar.pets.beier.map(({ position, heading, pitch, roll, tuck, retreating }) =>
        [position.x, position.y, position.z, heading, pitch, roll, tuck, retreating]),
      suspended: controls.suspended,
    };
  });
  assert.ok(ready.introMs <= 1400, `opening exceeded 1.4s (${ready.introMs.toFixed(1)}ms)`);
  assert.equal(ready.visibility.participant, target.index);
  assert.equal(ready.visibility.others, 0);
  assert.equal(ready.visibility.pressed, undefined);
  assert.deepEqual(ready.others, opening.others, 'Beier movement must pause through the intro and encounter');
  assert.equal(ready.suspended, true);
  return { ...opening, introMs: ready.introMs };
}

async function verifyHud(page) {
  const { width, height } = page.viewportSize();
  const data = await page.locator('#osBattle').evaluate((hud) => {
    const items = [...hud.querySelectorAll('.os-battle-card')].map((card) => ({
      name: card.querySelector('strong').textContent,
      loaded: card.querySelector('img').naturalWidth > 0,
      lv: card.querySelector('[data-level]').textContent,
      hp: card.querySelector('[data-hp]').textContent,
      meter: card.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'),
      left: card.getBoundingClientRect().left,
    }));
    const panels = [...hud.querySelectorAll('[data-battle-panel]')].map((panel) => ({
      role: panel.dataset.battlePanel, x: panel.offsetLeft, y: panel.offsetTop,
    }));
    const skills = [...hud.querySelectorAll('[data-skill]')].map((skill) => ({
      label: skill.innerText, x: skill.getBoundingClientRect().left, y: skill.getBoundingClientRect().top,
    }));
    const texts = [];
    const walker = document.createTreeWalker(hud, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!node.textContent.trim() || !parent.getClientRects().length || parent.closest('[hidden]')) continue;
      const color = getComputedStyle(parent).color.match(/[\d.]+/g).map(Number);
      const [r, g, b, a = 1] = color;
      texts.push({ text: node.textContent.trim(), luma: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, a });
    }
    return { items, panels, skills, texts, scrollW: document.documentElement.scrollWidth };
  });
  assert.deepEqual(data.items.map(({ name, loaded, lv, hp, meter }) => ({ name, loaded, lv, hp, meter })), [
    { name: '炎火猴', loaded: true, lv: 'LV 18', hp: '64 / 64', meter: '64' },
    { name: '贝尔', loaded: true, lv: 'LV 8', hp: '37 / 37', meter: '37' },
  ]);
  assert.ok(data.items[0].left < data.items[1].left, 'player status belongs on the left');
  assert.deepEqual(data.panels.map(({ role }) => role), ['log', 'skills', 'commands']);
  assert.equal(new Set(data.panels.map(({ y }) => y)).size, 1);
  assert.ok(data.panels.every((panel, i) => i === 0 || panel.x > data.panels[i - 1].x));
  assert.equal(data.skills.length, 4);
  assert.equal(new Set(data.skills.map(({ x }) => x)).size, 2);
  assert.equal(new Set(data.skills.map(({ y }) => y)).size, 2);
  assert.ok(data.skills.every(({ label }) => /威力\s+[\d—]+[\s\S]*PP\s+\d+\/\d+/.test(label)));
  assert.ok(data.texts.length >= 20);
  assert.deepEqual(data.texts.filter(({ luma, a }) => luma < 0.80 || a < 0.9), []);
  assert.equal(data.scrollW, width);
  for (const command of ['attack', 'skill', 'item', 'flee', 'fight', 'capture']) {
    assert.ok(await page.locator(selector(command)).isVisible(), `missing ${command} command`);
  }
  assert.ok(await page.locator(selector('capture')).isDisabled());
  for (const command of ['attack', 'skill', 'flee']) {
    const bounds = await page.locator(selector(command)).boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y >= 0 && bounds.y + bounds.height <= height,
      `${command} extends outside the viewport`);
    if (height > width) assert.ok(bounds.width >= 48 && bounds.height >= 48, `touch target too small for ${command}`);
  }
}

async function verifyLandscapeStaging(page) {
  const { header, panels, combatants } = await page.evaluate(() => {
    const { camera, oceanStar } = window.__seer;
    const point = camera.position.clone();
    const combatants = ['yanhuohou', 'battle-beier'].map((name) => {
      const mesh = oceanStar.pets.group.getObjectByName(name);
      const positions = mesh.geometry.getAttribute('position');
      let top = Infinity;
      let bottom = -Infinity;
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).project(camera);
        const y = (1 - point.y) * innerHeight / 2;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
      return { name, top, bottom };
    });
    return {
      header: document.querySelector('.os-battle-header').getBoundingClientRect().bottom,
      panels: document.querySelector('.os-battle-panels').getBoundingClientRect().top,
      combatants,
    };
  });
  for (const { name, top, bottom } of combatants) {
    assert.ok(top >= header && bottom <= panels,
      `${name} projects to y=${top.toFixed(1)}–${bottom.toFixed(1)} outside the battle area y=${header}–${panels}`);
  }
}

async function waitForPlayerOrResult(page) {
  const state = await page.waitForFunction(() => {
    const rounds = window.__seer.battle.inspect()?.rounds;
    return rounds?.canChoose || rounds?.outcome ? rounds : undefined;
  }, undefined, { timeout: 15000 });
  return state.jsonValue();
}

async function fight(page, skill = 1) {
  await page.locator(`#osBattle [data-skill="${skill}"]`).tap();
  await page.locator(selector('fight')).tap();
}

async function verifyReturn(page, start, count) {
  const end = await page.evaluate(() => {
    const { camera, controls, walker, oceanStar } = window.__seer;
    return {
      position: camera.position.toArray(),
      rotation: camera.quaternion.toArray(),
      walker: [walker.x, walker.y, walker.z],
      suspended: controls.suspended,
      visible: oceanStar.pets.getBeierVisibility().others,
    };
  });
  const error = Math.hypot(...end.position.map((coordinate, i) => coordinate - start.original[i]));
  const turn = Math.abs(end.rotation.reduce((sum, component, i) => sum + component * start.rotation[i], 0));
  assert.ok(error <= 0.15, `camera return error ${error.toFixed(3)}m`);
  assert.ok(turn >= 0.9999, 'camera orientation must return to the exploration pose');
  assert.deepEqual(end.walker, start.walker);
  assert.deepEqual({ suspended: end.suspended, visible: end.visible }, { suspended: false, visible: count });
  return error;
}

async function leaveResult(page, title) {
  const result = page.locator('.os-battle-result');
  await result.waitFor({ state: 'visible' });
  assert.equal(await result.locator('h2').innerText(), title);
  await result.getByRole('button', { name: '继续探索' }).tap();
  await page.waitForFunction(() => !window.__seer.battle.active, undefined, { timeout: 12000 });
}

export async function verifyOceanStarBattle(page, shotsDir) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(async () => {
    const { oceanStar, cam, setQuality } = window.__seer;
    oceanStar.resetToSpawn(cam);
    await setQuality('medium');
  });
  await pauseFrames(page, 24);
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const shoot = async (name) => {
    if (!shotsDir) return;
    const { width, height } = page.viewportSize();
    await page.screenshot({ path: path.join(shotsDir, `${name}-${width}x${height}.png`), scale: 'css', timeout: 60000 });
  };

  const total = await page.evaluate(() => window.__seer.oceanStar.pets.getBeierVisibility().others);
  const explorationFps = await sampleFps(page);
  const first = await findTapPoint(page);
  await page.mouse.move(first.x, first.y);
  assert.ok(await page.evaluate((index) => {
    const { oceanStar } = window.__seer;
    return oceanStar.pets.group.getObjectByName('beier').instanceColor.getX(index) > 1;
  }, first.index), 'mouse hover must highlight the picked individual');
  await observeIntro(page, Boolean(shotsDir));
  const encounter = await startBattle(page, first, 'press');
  const trace = await page.evaluate(() => window.__battleTrace);
  assert.ok(trace.travel > 1 && trace.peak, 'the push must move the camera and render the lens, vignette and flash');
  assert.ok(trace.peak.distortion >= 1.03 && trace.peak.distortion <= 1.08);
  assert.ok(trace.peak.vignette > 0.25 && trace.peak.flash > 0.45);
  if (shotsDir) {
    assert.ok(trace.picture, 'missing rendered intro frame');
    writeFileSync(path.join(shotsDir, '01-opening-390x844.png'), Buffer.from(trace.picture, 'base64'));
  }

  assert.ok(trace.faded, 'the other Beier must fade before hiding');
  assert.ok(trace.clearance >= 0.34, `opening camera clearance ${trace.clearance.toFixed(3)}m`);
  const staging = await page.evaluate(() => {
    const { oceanStar, camera, post } = window.__seer;
    const { group } = oceanStar.pets;
    const player = group.getObjectByName('yanhuohou').position;
    const enemy = group.getObjectByName('battle-beier').position;
    const axis = player.clone().sub(enemy).setY(0).normalize();
    const mid = player.clone().lerp(enemy, 0.5);
    const facing = Math.abs(axis.dot(camera.position.clone().sub(mid).setY(0).normalize()));
    const focus = [player.clone().add({ x: 0, y: 0.39, z: 0 }), enemy.clone().add({ x: 0, y: 0.26, z: 0 })]
      .map((p) => p.project(camera).toArray());
    const { distortion, vignette, flash } = post.getBattleLens();
    return { facing, focus, lens: [distortion, vignette, flash] };
  });
  assert.ok(trace.near + 0.6 < Math.hypot(...encounter.original.map((v, i) => v - encounter.others[first.index][i])));
  assert.ok(staging.facing >= 0.59 && staging.facing <= 0.82, `expected a 45° two-shot, got cos=${staging.facing}`);
  assert.ok(staging.focus.every(([x, y, z]) => Math.abs(x) < 0.96 && Math.abs(y) < 0.85 && Math.abs(z) < 1));
  assert.ok(staging.focus[0][0] < staging.focus[1][0]);
  assert.deepEqual(staging.lens, [1, 0, 0]);
  await verifyHud(page);
  await shoot('02-battle');
  await page.keyboard.down('w');
  await page.keyboard.down('Space');
  await page.keyboard.press('r');
  await page.keyboard.press('b');
  await pauseFrames(page, 16);
  await page.keyboard.up('w');
  await page.keyboard.up('Space');
  const lock = await page.evaluate(() => {
    const { walker, controls, inventoryPanel } = window.__seer;
    return { position: [walker.x, walker.y, walker.z], locked: controls.suspended, moveY: controls.moveY, bag: inventoryPanel.isOpen };
  });
  assert.deepEqual(lock, { position: encounter.walker, locked: true, moveY: 0, bag: false });
  const battleFps = await sampleFps(page);
  assert.ok(battleFps >= explorationFps * 0.85,
    `battle ${battleFps.toFixed(1)} FPS vs exploration ${explorationFps.toFixed(1)} FPS (max drop 15%)`);

  await fight(page);
  const damage = page.locator('#osBattle .os-battle-damage[data-target="beier"]');
  await damage.waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await damage.innerText(), /−15/);
  if (shotsDir) {
    await page.waitForFunction(() => {
      const hit = window.__seer.battle.inspect()?.rounds.hit;
      return hit?.target === 'beier' && performance.now() >= hit.at + 95;
    });
    await shoot('03-hit');
  }
  assert.match(await page.locator('#osBattle [data-side="beier"] [data-hp]').innerText(), /^22 \/ 37$/);
  assert.equal(await page.locator('#osBattle [data-skill="1"] [data-pp]').innerText(), 'PP 19/20');
  await damage.waitFor({ state: 'hidden', timeout: 10000 });
  let round = await waitForPlayerOrResult(page);
  assert.ok(round.hp.beier > 37 * 0.3 && !round.canCapture);
  assert.ok(await page.locator(selector('capture')).isDisabled());
  assert.match(await page.locator('#osBattle [role="log"]').innerText(), /烈焰冲撞.*15/);
  assert.ok(round.log.length >= 3 && round.round === 2);

  for (let turn = 0; turn < 4 && !round.canCapture; turn++) {
    await fight(page, round.hp.beier > 15 ? 1 : 0);
    round = await waitForPlayerOrResult(page);
  }
  assert.ok(round.hp.beier > 0 && round.hp.beier <= 37 * 0.3 && round.canCapture);
  assert.ok(await page.locator(selector('capture')).isEnabled());
  await shoot('04-capture-ready');
  await page.locator(selector('capture')).tap();
  await leaveResult(page, '捕捉成功');
  await verifyReturn(page, encounter, total - 1);

  const retry = await findTapPoint(page, 4);
  assert.notEqual(retry.index, first.index, 'the captured individual cannot be targeted again');
  const flee = await startBattle(page, retry);
  await page.locator(selector('flee')).tap();
  await page.waitForFunction(() => !window.__seer.battle.active, undefined, { timeout: 12000 });
  const cameraError = await verifyReturn(page, flee, total - 1);
  await page.keyboard.down('w');
  await pauseFrames(page, 18);
  await page.keyboard.up('w');
  assert.ok(await page.evaluate(({ walker: initial }) => {
    const { walker } = window.__seer;
    return Math.hypot(walker.x - initial[0], walker.z - initial[2]) > 0.06;
  }, flee), 'movement should resume after escaping');
  await page.evaluate(() => window.__seer.oceanStar.resetToSpawn(window.__seer.cam));
  await pauseFrames(page, 12);

  const winner = await findTapPoint(page, retry.index);
  const victory = await startBattle(page, winner);
  for (let turn = 0; turn < 5; turn++) {
    await fight(page);
    if ((await waitForPlayerOrResult(page)).outcome) break;
  }
  await page.locator('.os-battle-result').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#osBattle [data-side="beier"] [data-hp]').innerText(), '0 / 37');
  await shoot('05-victory');
  await leaveResult(page, '战斗胜利');
  await verifyReturn(page, victory, total - 2);
  const captures = await page.evaluate(() => window.__seer.inventory.snapshot.captures);
  assert.deepEqual(captures, [
    { pet: 'beier', encounterId: `ocean-star:beier:${first.index}`, outcome: 'captured' },
    { pet: 'beier', encounterId: `ocean-star:beier:${winner.index}`, outcome: 'victory' },
  ]);

  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => window.__seer.oceanStar.resetToSpawn(window.__seer.cam));
  await pauseFrames(page, 12);
  const defeat = await startBattle(page, await findTapPoint(page, undefined, false), 'mouse');
  await verifyHud(page);
  await verifyLandscapeStaging(page);
  await shoot('06-battle');
  for (let turn = 0; turn < 20; turn++) {
    await fight(page, 2);
    round = await waitForPlayerOrResult(page);
    if (round.outcome) break;
  }
  assert.equal(round.outcome, 'defeat');
  assert.equal(round.hp.player, 0);
  await page.waitForFunction(() => !window.__seer.battle.active, undefined, { timeout: 12000 });
  await verifyReturn(page, defeat, total - 2);
  await page.locator('#osToast[aria-hidden="false"]').filter({ hasText: '战斗失败 · 已返回探索' })
    .waitFor({ state: 'visible', timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => window.__seer.inventory.snapshot.captures), captures);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  assert.equal(await page.evaluate(() => window.__seer.oceanStar.pets.getBeierVisibility().others), total - 2);
  assert.deepEqual(await page.evaluate(() => window.__seer.inventory.snapshot.captures), captures);
  await page.locator('#osInventoryBtn').tap();
  await page.locator('#osInventory [data-category="codex"]').tap();
  assert.equal(await page.locator('[data-codex-captures="beier"]').innerText(), '对战记录 · 击败 1 · 捕捉 1');
  return { introMs: encounter.introMs, explorationFps, battleFps, cameraError, textVerified: true };
}
