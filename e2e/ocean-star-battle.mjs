import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

const CAPSULE_TIERS = [
  ['basic-capsule', '普通胶囊', 'normal'],
  ['advanced-capsule', '中级胶囊', 'mid'],
  ['high-capsule', '高级胶囊', 'high'],
  ['super-capsule', '超级胶囊', 'super'],
  ['ultimate-capsule', '无敌胶囊', 'ultimate'],
];
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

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

export async function findTapPoint(page, preferredIndex, touch = true) {
  const target = await page.evaluate(({ preferredIndex, touch }) => {
    const { oceanStar, camera } = window.__seer;
    const game = document.querySelector('#game');
    const box = game.getBoundingClientRect();
    const points = oceanStar.pets.wild.map(({ motion: { position, home } }, index) => {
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
      if (oceanStar.pickWildPet(camera, ndc, box.height, touch) === index) return { index, x, y };
    }
  }, { preferredIndex, touch });
  assert.ok(target, `a visible wild pet must accept a ${touch ? 'touch' : 'mouse'} ray at spawn`);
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
      const { position } = oceanStar.pets.wild[encounter.index].motion;
      trace.near = Math.min(trace.near, p.distanceTo(position));
      trace.clearance = Math.min(trace.clearance, oceanStar.getCameraDiagnostics().minClearance);
      const { opacity, others } = oceanStar.pets.getWildVisibility();
      trace.faded ||= others > 0 && opacity > 0 && opacity < 1;
      const lens = post.getBattleLens();
      if (lens.distortion >= 1.03 && lens.vignette > 0.25 && lens.flash > 0.56) trace.peak ??= lens;
    };
  });
}

export async function startBattle(page, target, input = 'touch') {
  if (input === 'press') {
    const input = await page.context().newCDPSession(page);
    try {
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: target.x, y: target.y }] });
      const highlight = await page.evaluate(() => {
        const { battle, oceanStar } = window.__seer;
        const { pressed } = oceanStar.pets.getWildVisibility();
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
      others: oceanStar.pets.wild.map(({ motion: { position, heading, pitch, roll, tuck, retreating } }) =>
        [position.x, position.y, position.z, heading, pitch, roll, tuck, retreating]),
    };
  });
  await page.locator('#osBattle').waitFor({ state: 'visible', timeout: 12000 });
  const ready = await page.evaluate(() => {
    const { battle, oceanStar, controls } = window.__seer;
    return {
      introMs: battle.inspect().introMs,
      visibility: oceanStar.pets.getWildVisibility(),
      others: oceanStar.pets.wild.map(({ motion: { position, heading, pitch, roll, tuck, retreating } }) =>
        [position.x, position.y, position.z, heading, pitch, roll, tuck, retreating]),
      suspended: controls.suspended,
    };
  });
  assert.ok(ready.introMs <= 1400, `opening exceeded 1.4s (${ready.introMs.toFixed(1)}ms)`);
  assert.equal(ready.visibility.participant, target.index);
  assert.equal(ready.visibility.others, 0);
  assert.equal(ready.visibility.pressed, undefined);
  assert.deepEqual(ready.others, opening.others, 'Wild pet movement must pause through the intro and encounter');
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

async function verifyHud(page, playerHp = 64) {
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
    { name: '炎火猴', loaded: true, lv: 'LV 18', hp: `${playerHp} / 64`, meter: String(playerHp) },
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
  assert.deepEqual(skills.map(({ label }) => Number(label.match(/威力\s+(\d+)/)?.[1])), [40, 125, 32, 95]);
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
  const selection = await track.locator('[data-capsule]').evaluateAll((buttons) => Promise.all(buttons.map(async (button) => {
    const img = button.querySelector('img');
    await img.decode();
    const box = img.getBoundingClientRect();
    const buttonBox = button.getBoundingClientRect();
    const trackBox = button.parentElement.getBoundingClientRect();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 58;
    const context = canvas.getContext('2d');
    context.drawImage(img, 0, 0, 58, 58);
    const pixels = context.getImageData(0, 0, 58, 58).data;
    return {
      id: button.dataset.capsule,
      name: button.querySelector('strong').textContent,
      quantity: button.querySelector('[data-quantity]').textContent,
      src: img.currentSrc,
      size: [box.width, box.height],
      fits: buttonBox.left >= trackBox.left && buttonBox.right <= trackBox.right,
      transparentCorners: [0, 57, 57 * 58, 58 * 58 - 1].every((index) => pixels[index * 4 + 3] === 0),
    };
  })));
  assert.deepEqual(selection.map(({ id, name }) => [id, name]), CAPSULE_TIERS.map(([id, name]) => [id, name]));
  assert.ok(selection.every(({ quantity, size, fits, transparentCorners }) =>
    /^×[1-9]\d*$/.test(quantity) && size.every((side) => side >= 48 && side <= 64) && fits && transparentCorners));
  await Promise.all(selection.map(async ({ src }, index) => {
    const file = `capsule-${CAPSULE_TIERS[index][2]}.png`;
    const expected = readFileSync(new URL(`../assets/ui/capsules/${file}`, import.meta.url));
    const response = await page.request.get(src);
    assert.ok(response.ok(), `could not download ${file}`);
    assert.equal(sha256(await response.body()), sha256(expected), `${file} must be served byte for byte`);
  }));
  await verifyPanelFits(page, panel);
  const viewport = page.viewportSize();
  const touch = await page.context().newCDPSession(page);
  try {
    await page.setViewportSize({ ...viewport, width: 320 });
    assert.ok(await track.evaluate((element) => element.scrollWidth - element.clientWidth >= 8));
    const box = await track.boundingBox();
    const x = box.x + box.width - 26;
    const y = box.y + box.height / 2;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 18 * i, y }] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(() => document.querySelector('.os-battle-capsules').scrollLeft > 6,
      undefined, { timeout: 5000 });
    await verifyPanelFits(page, panel);
  } finally {
    await touch.detach();
    await page.setViewportSize(viewport);
  }
}

async function setRolls(page, rolls, fallback) {
  await page.evaluate(({ rolls, fallback }) => {
    window.__seer.battle.session.rounds.random = () => rolls.shift() ?? fallback;
  }, { rolls, fallback });
}

async function observeCaptureSprites(page) {
  await page.evaluate(() => {
    const { battle, camera, post } = window.__seer;
    const { capsule } = battle;
    const { sprite } = capsule;
    const projected = sprite.position.clone();
    const render = capsule.render;
    const throws = window.__captureSprites = {};
    capsule.render = function (renderer, renderCamera) {
      const info = render.call(this, renderer, renderCamera);
      if (!info) return;
      const { id } = battle.session.rounds.animation.action.command;
      const { map, rotation } = sprite.material;
      const x = projected.copy(sprite.position).project(renderCamera).x;
      const height = sprite.scale.y * renderCamera.projectionMatrix.elements[5] * renderer.domElement.clientHeight / 2;
      const width = height * sprite.scale.x / sprite.scale.y;
      const now = performance.now();
      if (!throws[id]) {
        const icon = battle.hud.captureImage(id);
        const data = map.image.data;
        let clearPixels = 0;
        let contaminatedPixels = 0;
        let translucentPixels = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] === 0) {
            clearPixels++;
            if (data[i] || data[i + 1] || data[i + 2]) contaminatedPixels++;
          } else if (data[i + 3] < 255) translucentPixels++;
        }
        throws[id] = {
          info, firstX: x, firstAt: now, frames: 0, peakFlash: 0, minHeight: height,
          minFlightSize: Infinity, maxFlightSize: 0, minFlightHeight: Infinity, maxFlightHeight: 0,
          minRotation: rotation, maxRotation: rotation,
          billboard: sprite.isSprite && sprite.material.isSpriteMaterial && !sprite.material.sizeAttenuation,
          mainCamera: camera === renderCamera && post.renderer === renderer,
          sameImage: map.name === icon.currentSrc && capsule.textures.get(icon) === map,
          colorSpace: map.colorSpace, mipmaps: map.generateMipmaps, minFilter: map.minFilter, magFilter: map.magFilter,
          clearPixels, contaminatedPixels, translucentPixels,
        };
      }
      const trace = throws[id];
      const flash = document.querySelector('.os-battle-capsule-flash');
      trace.frames++;
      trace.lastX = x;
      trace.fps = trace.frames > 1 ? (trace.frames - 1) * 1000 / (now - trace.firstAt) : 0;
      trace.peakFlash = Math.max(trace.peakFlash, flash.hidden ? 0 : Number(flash.style.opacity));
      trace.minHeight = Math.min(trace.minHeight, height);
      if (sprite.position.distanceToSquared(battle.captureTarget) > 1e-6) {
        trace.minFlightSize = Math.min(trace.minFlightSize, width, height);
        trace.maxFlightSize = Math.max(trace.maxFlightSize, width, height);
        trace.minFlightHeight = Math.min(trace.minFlightHeight, height);
        trace.maxFlightHeight = Math.max(trace.maxFlightHeight, height);
        trace.minRotation = Math.min(trace.minRotation, rotation);
        trace.maxRotation = Math.max(trace.maxRotation, rotation);
      }
      return info;
    };
  });
}

function verifyCaptureSprite(trace) {
  assert.ok(trace?.billboard && trace.mainCamera && trace.sameImage, 'flight must billboard the same PNG in the battle camera');
  assert.deepEqual(trace.info, { calls: 1, triangles: 2 });
  assert.equal(trace.colorSpace, SRGBColorSpace);
  assert.equal(trace.mipmaps, true);
  assert.equal(trace.minFilter, LinearMipmapLinearFilter);
  assert.equal(trace.magFilter, LinearFilter);
  assert.ok(trace.clearPixels > 100000 && trace.translucentPixels > 0);
  assert.equal(trace.contaminatedPixels, 0, 'fully transparent texels must not carry a color into the mipmaps');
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

export async function waitForPlayerOrResult(page) {
  const state = await page.waitForFunction(() => {
    const rounds = window.__seer.battle.inspect()?.rounds;
    return rounds?.canChoose || rounds?.outcome ? rounds : undefined;
  }, undefined, { timeout: 15000 });
  return state.jsonValue();
}

async function verifyActionHudHidden(page, kind) {
  const sample = await page.waitForFunction((kind) => {
    const { battle } = window.__seer;
    const action = battle.inspect()?.rounds.action;
    if (action?.actor !== 'player' || action.command.kind !== kind) return;
    const root = document.getElementById('osBattle');
    const header = root.querySelector('.os-battle-header');
    const panels = root.querySelector('.os-battle-panels');
    const controls = root.querySelector('.os-battle-controls');
    const opacity = (element) => Number(getComputedStyle(element).opacity);
    if (opacity(header) !== 0 || opacity(panels) * opacity(controls) !== 0) return;

    if (kind === 'skill') {
      const damage = root.querySelector('.os-battle-damage[data-target="enemy"]:not([hidden]) span');
      if (!damage || opacity(damage) < 0.95) return;
      const { top, right, bottom, left } = damage.getBoundingClientRect();
      if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) return;
    }
    if (kind === 'capture' && (!battle.capsule.sprite.visible ||
      battle.capsule.sprite.position.distanceToSquared(battle.captureTarget) <= 1e-6)) return;

    const control = root.querySelector('[data-battle-panel]:not([hidden]) [data-back], [data-battle-panel]:not([hidden]) [data-command="fight"]');
    const { x, y, width, height } = control.getBoundingClientRect();
    const point = { x: x + width / 2, y: y + height / 2 };
    const { effect } = header.getAnimations()[0];
    const { duration } = effect.getComputedTiming();
    const times = effect.getKeyframes().map(({ computedOffset }) => computedOffset * duration);
    return {
      point, times,
      inert: header.inert && panels.inert,
      pointers: [header, panels, control].map((element) => getComputedStyle(element).pointerEvents),
      hit: document.elementFromPoint(point.x, point.y)?.id,
    };
  }, kind, { timeout: 4000 });
  const { point, times, inert, pointers, hit } = await sample.jsonValue();
  const [start, hidden, fadeIn, end] = times;
  assert.ok(start === 0 && hidden >= 180 && hidden <= 260, `fade-out took ${hidden}ms`);
  assert.ok(fadeIn - hidden >= 700 && fadeIn - hidden <= 1100, `full hide lasted ${fadeIn - hidden}ms`);
  assert.ok(end - fadeIn >= 180 && end - fadeIn <= 260, `fade-in took ${end - fadeIn}ms`);
  assert.equal(inert, true);
  assert.deepEqual(pointers, ['none', 'none', 'none']);
  assert.equal(hit, 'game', 'tapping an invisible command must hit the scene');
  return point;
}

async function verifyActionHudRestored(page) {
  const parts = await page.locator('#osBattle > :is(.os-battle-header, .os-battle-panels)').evaluateAll((elements) =>
    elements.map((element) => [getComputedStyle(element).opacity, element.inert]));
  assert.deepEqual(parts, [['1', false], ['1', false]]);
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
      visible: oceanStar.pets.getWildVisibility().others,
      occlusion: oceanStar.getBattleOcclusionReport(),
    };
  });
  const error = Math.hypot(...end.position.map((coordinate, i) => coordinate - start.original[i]));
  const turn = Math.abs(end.rotation.reduce((sum, component, i) => sum + component * start.rotation[i], 0));
  assert.ok(error <= 0.15, `camera return error ${error.toFixed(3)}m`);
  assert.ok(turn >= 0.9999, 'camera orientation must return to the exploration pose');
  assert.deepEqual(end.walker, start.walker);
  assert.deepEqual({ suspended: end.suspended, visible: end.visible }, { suspended: false, visible: count });
  assert.deepEqual(end.occlusion, [], 'Battle exit must restore every occluder');
  return error;
}

export async function leaveResult(page, title) {
  const result = page.locator('.os-battle-result');
  await result.waitFor({ state: 'visible' });
  assert.equal(await result.locator('h2').innerText(), title);
  await result.getByRole('button', { name: '继续探索' }).tap();
  await page.waitForFunction(() => !window.__seer.battle.active, undefined, { timeout: 12000 });
}

async function shootCaptureThrow(page, throwButton, shoot) {
  await page.evaluate(() => {
    const { battle } = window.__seer;
    const clock = window.__captureShotClock = { elapsed: 130, prepareFrame: battle.prepareFrame };
    battle.prepareFrame = function (now) {
      const action = this.session?.rounds.animation.action;
      return clock.prepareFrame.call(this, action?.command.kind === 'capture' ? action.startedAt + clock.elapsed : now);
    };
  });
  try {
    await throwButton.tap();
    await page.waitForFunction(() => window.__seer.battle.capsule.sprite.visible);
    await shoot('02-flight');
    await page.evaluate(() => { window.__captureShotClock.elapsed = 555; });
    await page.waitForFunction(() => Number(document.querySelector('.os-battle-capsule-flash').style.opacity) > 0.8);
    await shoot('03-impact');
  } finally {
    await page.evaluate(() => {
      window.__seer.battle.prepareFrame = window.__captureShotClock.prepareFrame;
      delete window.__captureShotClock;
    });
  }
}

export async function verifyOceanStarBattle(page, shotsDir, capsuleShotsDir, actionShotsDir, potionShotsDir, a93ShotsDir) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(async () => {
    const { oceanStar, cam, setQuality } = window.__seer;
    oceanStar.resetToSpawn(cam);
    await setQuality('medium');
  });
  await pauseFrames(page, 24);
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  if (capsuleShotsDir) mkdirSync(capsuleShotsDir, { recursive: true });
  if (actionShotsDir) mkdirSync(actionShotsDir, { recursive: true });
  if (potionShotsDir) mkdirSync(potionShotsDir, { recursive: true });
  if (a93ShotsDir) mkdirSync(a93ShotsDir, { recursive: true });
  const shoot = async (name, directory = shotsDir) => {
    if (!directory) return;
    const { width, height } = page.viewportSize();
    await page.screenshot({ path: path.join(directory, `${name}-${width}x${height}.png`), scale: 'css', timeout: 60000 });
  };

  const total = await page.evaluate(() => window.__seer.oceanStar.pets.getWildVisibility().others);
  const initialInventory = await page.evaluate(() => window.__seer.inventory.snapshot);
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
  if (capsuleShotsDir) await shoot('04-battle-main', capsuleShotsDir);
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
  const damage = page.locator('#osBattle .os-battle-damage[data-target="enemy"]');
  await damage.waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await damage.innerText(), /−8/);
  assert.equal(await page.locator('#osBattle [data-side="enemy"] [data-hp]').innerText(), '29 / 37');
  const fightPoint = await verifyActionHudHidden(page, 'skill');
  await page.touchscreen.tap(fightPoint.x, fightPoint.y);
  const moves = page.locator('#os-battle-skills');
  assert.equal(await moves.evaluate((section) => section.getAnimations().length), 0, 'tapping the hidden fight button must not highlight moves');
  if (actionShotsDir) await shoot('01-skill', actionShotsDir);
  await shoot('a78-01-direct-hit');

  await page.waitForFunction(() => window.__seer.battle.inspect().rounds.action?.actor === 'enemy');
  await verifySkills(page, Array(4).fill('敌方回合'));
  await tackle.tap({ force: true });
  let round = await waitForPlayerOrResult(page);
  assert.equal(round.hp.player, 52);
  assert.ok(round.log.length >= 3 && round.round === 2);
  assert.deepEqual(round.pp, playerAction.pp);
  assert.match(await page.locator('#osBattle [role="log"]').innerText(), /撞击.*8/);
  await verifyActionHudRestored(page);
  if (actionShotsDir) await shoot('04-restored', actionShotsDir);

  const panels = page.locator('.os-battle-panels');
  const bounds = await panels.boundingBox();
  await page.locator(selector('fight')).tap();
  assert.ok(await moves.evaluate((section) =>
    document.activeElement === section && section.getAnimations().some(({ playState }) => playState === 'running')));
  await verifyActionHudRestored(page);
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
  await verifyActionHudRestored(page);
  await page.waitForFunction(() => !document.querySelector('#os-battle-skills').getAnimations().length);
  await shoot('a78-03-no-pp');
  await setTacklePp(round.pp[2]);

  const items = page.locator('[data-battle-panel="items"]');
  await page.locator(selector('item')).tap();
  await verifyActionHudRestored(page);
  await verifyPanelFits(page, items);
  assert.deepEqual(await items.locator('[data-potion] strong').allTextContents(), ['小型体力药剂', '体力药剂', '超级体力药剂']);
  assert.deepEqual(await items.locator('[data-potion] small').allTextContents(), ['恢复 20 点体力', '恢复 50 点体力', '恢复 150 点体力']);
  const potion = items.locator('[data-potion="full-potion"]');
  const potionIcon = await potion.locator('svg path').getAttribute('d');
  const quantity = potion.locator('[data-quantity]');
  const stockAfterUse = Number((await quantity.innerText()).slice(1)) - 1;
  const hpBeforeUse = round.hp.player;
  const maxHp = Number(await page.locator('#osBattle [data-side="player"] [role="progressbar"]').getAttribute('aria-valuemax'));
  const expectedRecovery = Math.min(150, maxHp - hpBeforeUse);
  await shoot('a69-a70-03-items');
  if (potionShotsDir) await shoot('01-battle-items', potionShotsDir);
  // Let Beier guard so the recovered HP is still visible when the HUD returns.
  await setRolls(page, [0.30], 0.90);
  await potion.tap();
  assert.equal(await quantity.innerText(), `×${stockAfterUse}`);
  const backPoint = await verifyActionHudHidden(page, 'item');
  if (actionShotsDir) await shoot('03-item', actionShotsDir);
  await page.waitForFunction(() => document.querySelector('.os-battle-header').getAnimations()[0]?.currentTime >= 950,
    undefined, { timeout: 4000 });
  await page.touchscreen.tap(backPoint.x, backPoint.y);
  await verifyActionHudRestored(page);
  assert.ok(await items.isVisible(), 'the tap that restores the HUD must leave the current panel open');
  const healed = await waitForPlayerOrResult(page);
  assert.equal(healed.hp.player - hpBeforeUse, expectedRecovery);
  assert.match(await page.locator('#osBattle [role="log"]').innerText(), new RegExp(`使用超级体力药剂.*恢复 ${expectedRecovery} HP`));
  if (potionShotsDir) await shoot('02-after-healing', potionShotsDir);
  await items.getByRole('button', { name: '返回' }).tap();

  const capsules = page.locator('[data-battle-panel="capture"]');
  const capsule = (id) => capsules.locator(`[data-capsule="${id}"]`);
  const capsuleRate = capsules.locator('[data-capture-rate]');
  const basic = capsule('basic-capsule');
  const superCapsule = capsule('super-capsule');
  const superQuantity = superCapsule.locator('[data-quantity]');
  const throwButton = capsules.getByRole('button', { name: '使用', exact: true });
  const openCapture = async (rate) => {
    await page.locator(selector('capture')).tap();
    assert.equal(await capsuleRate.innerText(), `${rate}%`);
  };

  await openCapture(15);
  assert.equal(await throwButton.innerText(), '使用');
  assert.equal(await throwButton.getAttribute('title'), '使用普通胶囊');
  assert.doesNotMatch(await page.locator('body').innerText(), /投入/);
  assert.equal(await page.locator('[aria-label*="投入"], [title*="投入"]').count(), 0);
  await verifyCaptureStrip(page, capsules);
  assert.equal(await basic.getAttribute('aria-pressed'), 'true');
  if (a93ShotsDir) await shoot('01-capsule-tiers', a93ShotsDir);
  await capsule('advanced-capsule').tap();
  assert.equal(await capsuleRate.innerText(), '25%');
  assert.equal(await capsules.locator('[data-capsule-name]').innerText(), '中级胶囊');
  assert.match(await capsules.locator('[data-capsule-description]').innerText(), /10 个百分点/);
  await capsule('high-capsule').tap();
  assert.equal(await capsuleRate.innerText(), '30%');
  assert.equal(await capsules.locator('[data-capsule-name]').innerText(), '高级胶囊');
  assert.match(await capsules.locator('[data-capsule-description]').innerText(), /最高可达 97%/);
  await capsule('ultimate-capsule').tap();
  assert.equal(await capsuleRate.innerText(), '100%');
  assert.equal(await capsules.locator('[data-capsule-name]').innerText(), '无敌胶囊');
  await superCapsule.tap();
  assert.equal(await superCapsule.getAttribute('aria-pressed'), 'true');
  assert.equal(await capsuleRate.innerText(), '45%');
  assert.equal(await capsules.locator('[data-capsule-name]').innerText(), '超级精灵胶囊');
  const superDescription = await capsules.locator('[data-capsule-description]').innerText();
  assert.match(superDescription, /提高 30 个百分点，最高可达 99%/);
  assert.equal(await superCapsule.getAttribute('title'), `超级精灵胶囊 · ${superDescription}`);
  await verifyActionHudRestored(page);
  if (a93ShotsDir) await shoot('02-super-capsule-rate', a93ShotsDir);

  const ordinaryCount = Number((await basic.locator('[data-quantity]').innerText()).slice(1));
  const superCount = Number((await superQuantity.innerText()).slice(1));
  await setRolls(page, [0.99], 0.90);
  await observeCaptureSprites(page);
  const captureRequests = [];
  const recordRequest = (request) => {
    if (/\/capsule-[^/]+\.png$/.test(request.url())) captureRequests.push(request.url());
  };
  page.on('request', recordRequest);
  await throwButton.tap();
  assert.equal(await page.locator('.os-battle-status').textContent(), '使用超级精灵胶囊');
  await verifyActionHudHidden(page, 'capture');
  if (actionShotsDir) await shoot('02-capsule-flight', actionShotsDir);
  assert.equal(await superQuantity.innerText(), `×${superCount - 1}`);
  assert.equal(await basic.locator('[data-quantity]').innerText(), `×${ordinaryCount}`);
  await page.locator('.os-battle-status').filter({ hasText: '捕捉失败' }).waitFor({ state: 'visible' });
  await page.waitForFunction(() => window.__seer.battle.inspect()?.rounds.action?.actor === 'enemy');
  page.off('request', recordRequest);
  assert.deepEqual(captureRequests, [], 'flight must reuse the loaded panel image');
  assert.equal(await page.evaluate(() => window.__seer.inventory.snapshot.captures.length), 0);
  const animation = await page.evaluate(() => window.__captureSprites['super-capsule']);
  verifyCaptureSprite(animation);
  assert.ok(animation.lastX - animation.firstX > 0.4 && animation.peakFlash > 0.8 &&
    animation.minHeight < animation.maxFlightHeight * 0.65,
    `the capsule must travel to Beier and contract with a flash: ${JSON.stringify(animation)}`);
  assert.ok(animation.minFlightSize >= 96 && animation.maxFlightSize <= 160);
  assert.ok(animation.maxRotation - animation.minRotation > 0.3 && animation.maxFlightHeight - animation.minFlightHeight > 5);
  assert.ok(animation.fps >= battleFps * 0.85,
    `capsule flight ${animation.fps.toFixed(1)} FPS vs battle ${battleFps.toFixed(1)} FPS (max drop 15%)`);
  round = await waitForPlayerOrResult(page);
  assert.ok(round.log.some((entry) => entry.includes('捕捉失败')));
  assert.ok(await throwButton.isDisabled(), 'the spent super capsule cannot be used again');
  await basic.tap();
  assert.equal(await throwButton.isEnabled(), true);
  await capsules.getByRole('button', { name: '返回' }).tap();

  // The guard from the recovery turn halves the first Spark.
  for (const [hp, rate] of [[24, 35], [14, 60], [4, 85]]) {
    await tapSkill(page, 0);
    round = await waitForPlayerOrResult(page);
    assert.equal(round.hp.enemy, hp);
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
  await capsule('high-capsule').tap();
  assert.equal(await capsuleRate.innerText(), '97%');
  await superCapsule.tap();
  assert.equal(await capsuleRate.innerText(), '99%');
  await capsule('ultimate-capsule').tap();
  assert.equal(await capsuleRate.innerText(), '100%');
  const ultimateQuantity = capsule('ultimate-capsule').locator('[data-quantity]');
  const ultimateCount = Number((await ultimateQuantity.innerText()).slice(1));
  if (capsuleShotsDir) {
    await capsules.locator('.os-battle-capsules').evaluate((strip) => { strip.scrollLeft = 0; });
    await shoot('01-capture-panel', capsuleShotsDir);
    await shootCaptureThrow(page, throwButton, (name) => shoot(name, capsuleShotsDir));
  } else {
    await throwButton.tap();
  }
  assert.equal(await ultimateQuantity.innerText(), `×${ultimateCount - 1}`);
  await leaveResult(page, '捕捉成功');
  await verifyReturn(page, encounter, total - 1);
  verifyCaptureSprite(await page.evaluate(() => window.__captureSprites['ultimate-capsule']));
  const party = await page.evaluate(() => window.__seer.inventory.snapshot.pets);
  assert.equal(party.length, initialInventory.pets.length + 1);
  assert.equal(party.at(-1).capture.capsule, 'ultimate-capsule');

  const retry = await findTapPoint(page, 4);
  assert.notEqual(retry.index, first.index, 'the captured individual cannot be targeted again');
  const flee = await startBattle(page, retry);
  const confirm = page.getByRole('alertdialog', { name: '是否逃离这场战斗？' });
  await page.locator(selector('flee')).tap();
  await confirm.waitFor({ state: 'visible' });
  await verifyActionHudRestored(page);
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
  assert.equal(await page.locator('#osBattle [data-side="enemy"] [data-hp]').innerText(), '0 / 37');
  await leaveResult(page, '战斗胜利');
  await verifyReturn(page, victory, total - 2);
  const captures = await page.evaluate(() => window.__seer.inventory.snapshot.captures);
  assert.deepEqual(captures, [
    { pet: 'beier', encounterId: `ocean-star:beier:${first.index}`, outcome: 'captured', individualId: party.at(-1).id },
    { pet: 'beier', encounterId: `ocean-star:beier:${winner.index}`, outcome: 'victory' },
  ]);

  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => window.__seer.oceanStar.resetToSpawn(window.__seer.cam));
  await pauseFrames(page, 12);
  const defeat = await startBattle(page, await findTapPoint(page, undefined, false), 'mouse');
  const defeatHp = (await readRound()).hp.player;
  assert.equal(defeatHp, await page.evaluate(() => window.__seer.inventory.lead.hp));
  await verifyHud(page, defeatHp);
  await verifyLandscapeStaging(page);
  await setRolls(page, [0.99, 0, 0.99, 0, 0.99, 0, 0.99, 0, 0.99, 0, 0.99, 0], 0);
  await openCapture(15);
  for (let turn = 0; turn < 6; turn++) {
    await throwButton.tap();
    if (turn === 0) await verifyActionHudHidden(page, 'capture');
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
  const stock = await page.evaluate(() => Object.fromEntries(
    window.__seer.inventory.snapshot.battleItems.map(({ id, quantity }) => [id, quantity]),
  ));
  assert.equal(stock['basic-capsule'], ordinaryCount - Math.ceil(defeatHp / 12));
  assert.equal(stock['super-capsule'] ?? 0, superCount - 1);
  assert.equal(stock['ultimate-capsule'] ?? 0, ultimateCount - 1);
  assert.equal(stock['full-potion'], stockAfterUse);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#osInventoryBtn').tap();
  await page.getByRole('tab', { name: '道具' }).tap();
  const bag = page.getByRole('tabpanel', { name: '道具' });
  const bagPotion = bag.locator('[data-item="full-potion"]');
  assert.deepEqual(await bag.locator('[data-item] strong').allTextContents(), ['体力药剂', '经验芯片', '超级体力药剂']);
  assert.equal(await bagPotion.locator('.inventory-quantity').innerText(), `×${stockAfterUse}`);
  assert.ok(potionIcon);
  assert.equal(await bagPotion.locator('svg path').getAttribute('d'), potionIcon);
  await bagPotion.tap();
  const potionDetail = bag.locator('[data-item-detail="full-potion"]');
  assert.equal(await potionDetail.locator('h3').innerText(), '超级体力药剂');
  assert.match(await potionDetail.locator('p').innerText(), /恢复 150 点体力/);
  if (potionShotsDir) await shoot('03-inventory-items', potionShotsDir);
  await page.locator('#osInventory [data-category="codex"]').tap();
  assert.equal(await page.locator('[data-codex-captures="beier"]').innerText(), '已捕获 1 只');
  assert.equal(await page.locator('[data-codex-pet="beier"] [data-codex-victories]').innerText(), '对战记录 · 击败 1');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__seer.controls.suspended);

  await startBattle(page, await findTapPoint(page));
  await setRolls(page, [], 0);
  await tapSkill(page, 2);
  const interrupted = await waitForPlayerOrResult(page);
  assert.ok(interrupted.hp.player < 64 && interrupted.hp.enemy < 37 && interrupted.pp[2] < 20);

  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  assert.equal(await page.evaluate(() => window.__seer.battle.inspect()), null);
  assert.equal(await page.evaluate(() => window.__seer.oceanStar.pets.getWildVisibility().others), total);
  assert.deepEqual(await page.evaluate(() => window.__seer.inventory.snapshot), initialInventory);
  await page.locator('#osInventoryBtn').tap();
  await page.locator('#osInventory [data-category="codex"]').tap();
  assert.equal(await page.locator('[data-codex-captures="beier"]').innerText(), '已捕获 0 只');
  await page.locator('#osInventory [data-category="pets"]').tap();
  await page.getByRole('tab', { name: '道具' }).tap();
  assert.deepEqual(await bag.locator('[data-item]').evaluateAll((buttons) => buttons.map((button) => button.dataset.item)),
    ['potion', 'chip', 'full-potion']);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__seer.controls.suspended);
  await startBattle(page, await findTapPoint(page));
  const restored = await page.evaluate(() => window.__seer.battle.inspect().rounds);
  assert.deepEqual(restored.hp, { player: 64, enemy: 37 });
  assert.deepEqual(restored.pp, [25, 20, 20, 25]);
  assert.equal(restored.round, 1);
  return {
    introMs: encounter.introMs, explorationFps, battleFps, cameraError, textVerified: true,
    capsuleFps: animation.fps, columnWidths,
  };
}
