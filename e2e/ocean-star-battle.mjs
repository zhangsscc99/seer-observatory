import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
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

async function observeIntro(page) {
  await page.evaluate(() => {
    const { post, battle, camera, oceanStar } = window.__seer;
    const render = post.render;
    const trace = { peak: null, travel: 0, clearance: Infinity, faded: false, near: Infinity };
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
      if (lens.distortion >= 1.03 && lens.vignette > 0.25 && lens.flash > 0.56) trace.peak ??= lens;
    };
  });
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

async function verifyWhiteText(page) {
  const unreadable = await page.locator('#osBattle').evaluate((hud) => {
    const texts = [];
    const walker = document.createTreeWalker(hud, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!node.textContent.trim() || !parent.getClientRects().length || parent.closest('[hidden]')) continue;
      const color = getComputedStyle(parent).color;
      if (color !== 'rgb(255, 255, 255)') texts.push({ text: node.textContent.trim(), color });
    }
    return texts;
  });
  assert.deepEqual(unreadable, []);
}

async function verifyPanelFits(page, panel) {
  const { width, height } = page.viewportSize();
  const box = await panel.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height,
    'the panel must fit in the viewport');
  assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, window.scrollY]), [width, 0]);
  await verifyWhiteText(page);
}

async function verifyBattleColumns(page) {
  const panel = page.locator('.os-battle-panels.os-glass');
  const { width, height } = page.viewportSize();
  const baseline = {
    '390x844': { x: 12, y: 632.61, width: 366, height: 199.39, feedWidth: 127.39 },
    '844x390': { x: 8, y: 245.23, width: 828, height: 136.77, feedWidth: 289.09 },
  }[`${width}x${height}`];
  const columns = await panel.evaluate((element) => Array.from(element.children, (column) => {
    const { x, y, width, height } = column.getBoundingClientRect();
    const style = getComputedStyle(column);
    return { name: column.className, x, y, width, height, divider: style.borderInlineEndWidth };
  }));
  assert.deepEqual(columns.map(({ name }) => name), ['os-battle-feed', 'os-battle-moves', 'os-battle-controls']);
  assert.equal(await panel.locator('.os-glass').count(), 0, 'only the outer panel should have a glass frame');
  assert.deepEqual(columns.map(({ divider }) => divider), ['1px', '1px', '0px']);
  const first = columns[0];
  const total = columns.reduce((width, column) => width + column.width, 0);
  for (const [index, share] of [0.34, 0.39, 0.27].entries()) {
    const { x, y, width, height } = columns[index];
    assert.ok(Math.abs(width / total - share) <= share * 0.03, `column ${index + 1} is ${width / total * 100}% wide`);
    assert.equal(y, first.y, 'columns must share a row');
    assert.equal(height, first.height, 'dividers must run the full height of the row');
    if (index > 0) assert.ok(Math.abs(x - columns[index - 1].x - columns[index - 1].width) < 1);
  }
  if (baseline) {
    const bounds = await panel.boundingBox();
    for (const edge of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(bounds[edge] - baseline[edge]) < 0.5, `battle frame ${edge} changed: ${bounds[edge]} vs ${baseline[edge]}`);
    }
    assert.ok(Math.abs(first.width - baseline.feedWidth) < 0.5, 'battle feed width changed');
  }
  await verifyPanelFits(page, panel);
  return columns.map(({ width }) => width);
}

async function verifyHud(page) {
  const { width, height } = page.viewportSize();
  const cards = await page.locator('.os-battle-card').evaluateAll((items) => items.map((card) => ({
    name: card.querySelector('strong').textContent,
    loaded: card.querySelector('img').naturalWidth > 0,
    lv: card.querySelector('[data-level]').textContent,
    hp: card.querySelector('[data-hp]').textContent,
    meter: card.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'),
    left: card.getBoundingClientRect().left,
  })));
  assert.deepEqual(cards.map(({ name, loaded, lv, hp, meter }) => ({ name, loaded, lv, hp, meter })), [
    { name: '炎火猴', loaded: true, lv: 'LV 18', hp: '64 / 64', meter: '64' },
    { name: '贝尔', loaded: true, lv: 'LV 8', hp: '37 / 37', meter: '37' },
  ]);
  assert.ok(cards[0].left < cards[1].left, 'player status belongs on the left');
  const commands = page.locator('[data-battle-panel="commands"]');
  assert.deepEqual((await commands.getByRole('button').allTextContents()).map((text) => text.trim()),
    ['战斗', '道具', '捕捉', '逃跑']);
  for (const label of ['攻击', '技能']) {
    assert.equal(await page.locator('#osBattle').getByRole('button', { name: label, exact: true, includeHidden: true }).count(), 0);
  }
  assert.equal(await page.locator('#osBattle [data-round]').innerText(), '第 1 回合');
  assert.match(await page.locator('#osBattle [role="log"]').innerText(), /野生贝尔出现了/);
  await verifySkills(page);
  const primary = await page.locator(selector('fight')).boundingBox();
  const commandArea = await commands.boundingBox();
  assert.ok(Math.abs(primary.x + primary.width / 2 - commandArea.x - commandArea.width / 2) < 2,
    'primary command must be centered');
  for (const command of ['fight', 'item', 'capture', 'flee']) {
    const button = page.locator(selector(command));
    assert.ok(await button.isEnabled(), command);
    const bounds = await button.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y >= 0 && bounds.y + bounds.height <= height);
    if (height > width) {
      const position = command === 'item' ? 0.25 : command === 'capture' ? 0.75 : 0.5;
      const spansTouchWidth = await button.evaluate((element, center) => {
        const { y, width, height } = element.getBoundingClientRect();
        const targetWidth = parseFloat(getComputedStyle(element, '::after').width) || width;
        return targetWidth >= 48 && [-23, 23]
          .every((offset) => element.contains(document.elementFromPoint(center + offset, y + height / 2)));
      }, commandArea.x + commandArea.width * position);
      assert.ok(spansTouchWidth && bounds.height >= 48, `touch target too small for ${command}`);
    }
    if (command !== 'fight') assert.ok(primary.height > bounds.height, `primary command must be larger than ${command}`);
  }
  return verifyBattleColumns(page);
}

async function verifySkills(page, reasons = ['', '', '', '']) {
  const panel = page.locator('[data-battle-panel="skills"]');
  const skills = await panel.locator('[data-skill]:visible').evaluateAll((buttons) => buttons.map((button) => ({
    name: button.querySelector('strong').textContent,
    label: button.innerText,
    enabled: !button.disabled,
    reason: button.querySelector('[data-skill-reason]:not([hidden])')?.textContent ?? '',
    x: button.offsetLeft,
    y: button.offsetTop,
    height: button.getBoundingClientRect().height,
    overflow: [button, ...button.querySelectorAll('strong, small, small > span:not([hidden])')]
      .filter((element) => element.scrollWidth > element.clientWidth)
      .map((element) => element.textContent),
  })));
  assert.deepEqual(skills.map(({ name }) => name), ['火花', '烈焰冲撞', '撞击', '火焰车']);
  assert.deepEqual(skills.map(({ x }) => x), [skills[0].x, skills[1].x, skills[0].x, skills[1].x]);
  assert.deepEqual(skills.map(({ y }) => y), [skills[0].y, skills[0].y, skills[2].y, skills[2].y]);
  assert.ok(skills[0].x < skills[1].x && skills[0].y < skills[2].y);
  assert.ok(skills.every(({ height }) => Math.abs(height - skills[0].height) < 0.05), 'all four moves must have equal height');
  assert.deepEqual(skills.flatMap(({ overflow }) => overflow), [], 'move text must fit in each tile');
  assert.ok(skills.every(({ label }) => /威力\s+\d+[\s\S]*PP\s+\d+\/\d+/.test(label)));
  assert.deepEqual(skills.map(({ reason, enabled }) => [reason, enabled]), reasons.map((reason) => [reason, !reason]));
  await verifyPanelFits(page, panel);
}

async function verifyCaptureStrip(page, panel) {
  const track = panel.locator('.os-battle-capsules');
  const selection = await track.locator('[data-capsule]').evaluateAll((buttons) => buttons.map((button) => {
    const canvas = button.querySelector('canvas');
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    return {
      name: button.querySelector('strong').textContent,
      quantity: button.querySelector('[data-quantity]').textContent,
      painted: pixels.filter((alpha, offset) => offset % 4 === 3 && alpha > 120).length,
      icon: canvas.toDataURL(),
    };
  }));
  assert.deepEqual(selection.map(({ name }) => name), ['普通胶囊', '高级胶囊', '超能胶囊']);
  assert.ok(selection.every(({ quantity, painted }) => /^×\d+$/.test(quantity) && painted > 1500));
  assert.equal(new Set(selection.map(({ icon }) => icon)).size, 3);
  assert.ok(await track.evaluate((element) => element.scrollWidth - element.clientWidth >= 8));
  const box = await track.boundingBox();
  const touch = await page.context().newCDPSession(page);
  const x = box.x + box.width - 26;
  const y = box.y + box.height / 2;
  try {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 18 * i, y }] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(() => document.querySelector('.os-battle-capsules').scrollLeft > 6,
      undefined, { timeout: 5000 });
  } finally {
    await touch.detach();
  }
  await verifyPanelFits(page, panel);
}

async function setRolls(page, rolls, fallback) {
  await page.evaluate(({ rolls, fallback }) => {
    window.__seer.battle.session.rounds.random = () => rolls.shift() ?? fallback;
  }, { rolls, fallback });
}

async function observeCapsuleModel(page) {
  await page.evaluate(() => {
    const capsule = window.__seer.battle.hud.capsuleModel;
    const paintIcon = capsule.paintIcon;
    const animate = capsule.animate;
    const sources = new Map();
    const trace = { icons: [], throws: {} };
    window.__capsuleModel = trace;
    capsule.paintIcon = function (id, canvas) {
      paintIcon.call(this, id, canvas);
      const parts = this.model.children;
      sources.set(id, parts.map(({ geometry, material }) => ({ geometry, material })));
      trace.icons.push({
        id,
        triangles: parts.reduce((sum, { geometry }) => sum + geometry.index.count / 3, 0),
        colors: parts.map(({ material }) => material.color.getHex()),
        physical: parts.every(({ material }) => material.isMeshPhysicalMaterial),
        shells: parts.filter(({ material }) => material.transmission > 0).map(({ material }) => ({
          transmission: material.transmission, roughness: material.roughness, clearcoat: material.clearcoat,
        })),
      });
    };
    capsule.animate = function (id, flight, flash) {
      animate.call(this, id, flight, flash);
      if (trace.throws[id]) return;
      const source = sources.get(id);
      trace.throws[id] = {
        sameParts: this.model.children.length === source?.length &&
          this.model.children.every(({ geometry, material }, i) => geometry === source[i].geometry && material === source[i].material),
        colors: this.model.children.map(({ material }) => material.color.getHex()),
        usesFlightCanvas: this.renderer.domElement === document.querySelector('.os-battle-capsule-flight'),
      };
    };
  });
}

async function observeThrow(page) {
  await page.evaluate(() => {
    const effect = document.querySelector('.os-battle-capture-fx');
    const flight = effect.querySelector('.os-battle-capsule-flight');
    const flash = effect.querySelector('.os-battle-capsule-flash');
    const observations = { firstX: null, lastX: null, contraction: false, peak: 0, fps: 0, instances: 0 };
    let startTime;
    let startFrame;
    window.__capsuleTrace = observations;
    function frame(now) {
      if (!effect.hidden) {
        startTime ??= now;
        startFrame ??= window.__frames;
        const x = parseFloat(flight.style.left);
        observations.firstX ??= x;
        observations.lastX = x;
        observations.peak = Math.max(observations.peak, Number(flash.style.opacity));
        observations.contraction ||= flight.getBoundingClientRect().width < flight.offsetWidth * 0.8;
        observations.instances = Math.max(observations.instances, effect.querySelectorAll('canvas').length);
      } else if (observations.firstX !== null || !effect.isConnected) {
        observations.fps = (window.__frames - startFrame) * 1000 / (now - startTime);
        return;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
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

async function tapSkill(page, skill = 1) {
  await page.locator(`#osBattle [data-skill="${skill}"]`).tap();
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
  await observeIntro(page);
  const encounter = await startBattle(page, first, 'press');
  const trace = await page.evaluate(() => window.__battleTrace);
  assert.ok(trace.travel > 1 && trace.peak, 'the push must move the camera and render the lens, vignette and flash');
  assert.ok(trace.peak.distortion >= 1.03 && trace.peak.distortion <= 1.08);
  assert.ok(trace.peak.vignette > 0.25 && trace.peak.flash > 0.45);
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
  const columnWidths = await verifyHud(page);
  await shoot('a69-a70-01-commands');
  await shoot('a79-01-wider-moves');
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

  await setRolls(page, [0], 0.90);
  const readRound = () => page.evaluate(() => window.__seer.battle.inspect().rounds);
  const tackle = page.locator('#osBattle [data-skill="2"]');
  const tacklePp = tackle.locator('[data-pp]');
  assert.equal(await tacklePp.innerText(), 'PP 20/20');
  await tackle.tap();
  const playerAction = await readRound();
  assert.equal(playerAction.action?.actor, 'player');
  assert.deepEqual(playerAction.action.command, { kind: 'skill', slot: 2 });
  assert.equal(await tacklePp.innerText(), 'PP 19/20');
  await verifySkills(page, Array(4).fill('动画播放中'));
  const damage = page.locator('#osBattle .os-battle-damage[data-target="beier"]');
  await damage.waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await damage.innerText(), /−8/);
  assert.equal(await page.locator('#osBattle [data-side="beier"] [data-hp]').innerText(), '29 / 37');
  await shoot('a78-01-direct-hit');

  await page.waitForFunction(() => window.__seer.battle.inspect().rounds.action?.actor === 'beier');
  await verifySkills(page, Array(4).fill('敌方回合'));
  await tackle.tap({ force: true });
  let round = await waitForPlayerOrResult(page);
  assert.equal(round.hp.player, 52);
  assert.ok(round.log.length >= 3 && round.round === 2);
  assert.deepEqual(round.pp, playerAction.pp);
  assert.match(await page.locator('#osBattle [role="log"]').innerText(), /撞击.*8/);

  const panels = page.locator('.os-battle-panels');
  const bounds = await panels.boundingBox();
  await page.locator(selector('fight')).tap();
  const moves = page.locator('#os-battle-skills');
  assert.ok(await moves.evaluate((section) =>
    document.activeElement === section && section.getAnimations().some(({ playState }) => playState === 'running')));
  await shoot('a78-02-fight-highlight');
  assert.deepEqual(await readRound(), round, 'the fight button must leave combat state intact');
  assert.deepEqual(await panels.boundingBox(), bounds);
  await verifyBattleColumns(page);
  await verifySkills(page);

  const setTacklePp = (pp) => page.evaluate((value) => {
    const { battle } = window.__seer;
    const { rounds } = battle.session;
    rounds.pp.player[2] = value;
    battle.hud.update(rounds.snapshot);
  }, pp);
  await setTacklePp(0);
  assert.equal(await tacklePp.innerText(), 'PP 0/20');
  await verifySkills(page, ['', '', 'PP 为 0', '']);
  const exhausted = await readRound();
  await tackle.tap({ force: true });
  assert.deepEqual(await readRound(), exhausted, 'tapping an exhausted move must leave combat state intact');
  await page.waitForFunction(() => !document.querySelector('#os-battle-skills').getAnimations().length);
  await shoot('a78-03-no-pp');
  await setTacklePp(round.pp[2]);

  const items = page.locator('[data-battle-panel="items"]');
  await page.locator(selector('item')).tap();
  await verifyPanelFits(page, items);
  assert.deepEqual(await items.locator('[data-potion] strong').allTextContents(), ['小型体力药剂', '体力药剂', '全恢复药剂']);
  assert.deepEqual(await items.locator('[data-potion] small').allTextContents(), ['+20 HP', '+50 HP', '恢复至满']);
  const potion = items.locator('[data-potion="small-potion"]');
  const potionsBefore = await potion.locator('[data-quantity]').innerText();
  await shoot('a69-a70-03-items');
  await potion.tap();
  assert.equal(await potion.locator('[data-quantity]').innerText(), `×${Number(potionsBefore.slice(1)) - 1}`);
  await page.waitForFunction(() => document.querySelector('#osBattle [data-side="player"] [data-hp]').textContent === '64 / 64');
  await waitForPlayerOrResult(page);
  assert.match(await page.locator('#osBattle [role="log"]').innerText(), /使用小型体力药剂.*恢复 12 HP/);
  await items.getByRole('button', { name: '返回' }).tap();

  const capsules = page.locator('[data-battle-panel="capture"]');
  const capsule = (id) => capsules.locator(`[data-capsule="${id}"]`);
  const capsuleRate = capsules.locator('[data-capture-rate]');
  const basic = capsule('basic-capsule');
  const throwButton = capsules.getByRole('button', { name: '投入', exact: true });
  const openCapture = async (rate) => {
    await page.locator(selector('capture')).tap();
    assert.equal(await capsuleRate.innerText(), `${rate}%`);
  };

  await observeCapsuleModel(page);
  const captureRequests = [];
  const recordRequest = (request) => captureRequests.push(request.url());
  page.on('request', recordRequest);
  await openCapture(15);
  await verifyCaptureStrip(page, capsules);
  await capsule('advanced-capsule').tap();
  assert.equal(await capsuleRate.innerText(), '25%');
  assert.equal(await capsules.locator('[data-capsule-name]').innerText(), '高级胶囊');
  assert.match(await capsules.locator('[data-capsule-description]').innerText(), /10 个百分点/);
  await capsule('super-capsule').tap();
  assert.equal(await capsuleRate.innerText(), '30%');
  assert.equal(await capsules.locator('[data-capsule-name]').innerText(), '超能胶囊');
  assert.match(await capsules.locator('[data-capsule-description]').innerText(), /最高可达 100%/);
  await basic.tap();
  assert.equal(await basic.getAttribute('aria-pressed'), 'true');
  assert.equal(await capsuleRate.innerText(), '15%');

  const ordinaryCount = Number((await basic.locator('[data-quantity]').innerText()).slice(1));
  await setRolls(page, [0.99], 0.90);
  await observeThrow(page);
  await throwButton.tap();
  assert.equal(await basic.locator('[data-quantity]').innerText(), `×${ordinaryCount - 1}`);
  await page.locator('.os-battle-status').filter({ hasText: '捕捉失败' }).waitFor({ state: 'visible' });
  await page.waitForFunction(() => window.__seer.battle.inspect()?.rounds.action?.actor === 'beier');
  page.off('request', recordRequest);
  assert.deepEqual(captureRequests, [], 'capsule thumbnails and flight must issue zero asset requests');
  assert.equal(await page.evaluate(() => window.__seer.inventory.snapshot.captures.length), 0);
  await page.waitForFunction(() => window.__capsuleTrace.fps > 0);
  const animation = await page.evaluate(() => window.__capsuleTrace);
  assert.ok(animation.lastX - animation.firstX > 20 && animation.peak > 0.25 && animation.contraction,
    `the capsule must travel to Beier and contract with a flash: ${JSON.stringify(animation)}`);
  assert.equal(animation.instances, 1);
  assert.ok(animation.fps >= battleFps * 0.85,
    `capsule flight ${animation.fps.toFixed(1)} FPS vs battle ${battleFps.toFixed(1)} FPS (max drop 15%)`);
  round = await waitForPlayerOrResult(page);
  assert.ok(round.log.some((entry) => entry.includes('捕捉失败')));
  assert.equal(await throwButton.isEnabled(), true);
  await capsules.getByRole('button', { name: '返回' }).tap();

  for (const [slot, hp, rate] of [[0, 19, 35], [2, 11, 60], [2, 3, 85]]) {
    await tapSkill(page, slot);
    round = await waitForPlayerOrResult(page);
    assert.equal(round.hp.beier, hp);
    if (rate === 85) {
      const scroll = await page.locator('#osBattle [role="log"]').evaluate((log) => {
        log.scrollTop = 0;
        log.scrollTop = log.scrollHeight;
        return log.scrollTop;
      });
      assert.ok(scroll > 0, 'round history must scroll within the left column');
    }
    await openCapture(rate);
    if (rate !== 85) await capsules.getByRole('button', { name: '返回' }).tap();
  }

  await verifyPanelFits(page, capsules);
  await shoot('a69-a70-05-capture');
  await capsule('super-capsule').tap();
  assert.equal(await capsuleRate.innerText(), '100%');
  const superQuantity = capsule('super-capsule').locator('[data-quantity]');
  const superCount = Number((await superQuantity.innerText()).slice(1));
  await throwButton.tap();
  assert.equal(await superQuantity.innerText(), `×${superCount - 1}`);
  await leaveResult(page, '捕捉成功');
  await verifyReturn(page, encounter, total - 1);
  const models = await page.evaluate(() => window.__capsuleModel);
  assert.deepEqual(models.icons.map(({ id }) => id), ['basic-capsule', 'advanced-capsule', 'super-capsule']);
  assert.equal(new Set(models.icons.map(({ colors }) => colors.join(','))).size, 3);
  for (const { id, triangles, physical, shells, colors } of models.icons) {
    assert.ok(physical && triangles > 0 && triangles <= 800, `${id} has ${triangles} triangles`);
    assert.equal(shells.length, 2);
    assert.ok(shells.every(({ transmission, roughness, clearcoat }) =>
      transmission >= 0.85 && transmission <= 0.95 && roughness >= 0.15 && roughness <= 0.30 && clearcoat > 0));
    if (id !== 'advanced-capsule') {
      assert.deepEqual(models.throws[id], { sameParts: true, colors, usesFlightCanvas: true });
    }
  }

  const retry = await findTapPoint(page, 4);
  assert.notEqual(retry.index, first.index, 'the captured individual cannot be targeted again');
  const flee = await startBattle(page, retry);
  const confirm = page.getByRole('alertdialog', { name: '是否逃离这场战斗？' });
  await page.locator(selector('flee')).tap();
  await confirm.waitFor({ state: 'visible' });
  await verifyPanelFits(page, confirm);
  await shoot('a69-a70-04-flee');
  await confirm.getByRole('button', { name: '取消', exact: true }).tap();
  assert.ok(await confirm.isHidden());
  assert.ok(await page.locator(selector('fight')).isEnabled());
  assert.ok(await page.evaluate(() => window.__seer.battle.active && !window.__seer.battle.inspect().returning));
  await page.locator(selector('flee')).tap();
  await confirm.getByRole('button', { name: '确认', exact: true }).tap();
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
  await setRolls(page, [], 0);
  for (let turn = 0; turn < 5; turn++) {
    await tapSkill(page);
    if ((await waitForPlayerOrResult(page)).outcome) break;
  }
  await page.locator('.os-battle-result').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#osBattle [data-side="beier"] [data-hp]').innerText(), '0 / 37');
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
  await setRolls(page, [0.99, 0, 0.99, 0, 0.99, 0, 0.99, 0, 0.99, 0, 0.99, 0], 0);
  await openCapture(15);
  for (let turn = 0; turn < 6; turn++) {
    await throwButton.tap();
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
  const stock = await page.evaluate(() => Object.fromEntries(
    window.__seer.inventory.snapshot.battleItems.map(({ id, quantity }) => [id, quantity]),
  ));
  assert.equal(stock['basic-capsule'], ordinaryCount - 7);
  assert.equal(stock['super-capsule'], superCount - 1);
  assert.equal(stock['small-potion'], Number(potionsBefore.slice(1)) - 1);
  await page.locator('#osInventoryBtn').tap();
  await page.locator('#osInventory [data-category="codex"]').tap();
  assert.equal(await page.locator('[data-codex-captures="beier"]').innerText(), '对战记录 · 击败 1 · 捕捉 1');
  await page.locator('#osInventory [data-category="pets"]').tap();
  await page.getByRole('tab', { name: '道具' }).tap();
  const bag = page.getByRole('tabpanel', { name: '道具' });
  assert.deepEqual(await bag.locator('[data-item]').evaluateAll((buttons) => buttons.map((button) => button.dataset.item)),
    ['potion', 'chip']);
  return {
    introMs: encounter.introMs, explorationFps, battleFps, cameraError, textVerified: true,
    capsuleTriangles: models.icons[0].triangles, capsuleFps: animation.fps, columnWidths,
  };
}
