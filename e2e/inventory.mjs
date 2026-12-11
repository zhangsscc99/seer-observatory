import assert from 'node:assert/strict';
import path from 'node:path';

const frameTimeout = { timeout: 30000 };

function motionFinished(locator) {
  return locator.evaluate(async (element) => {
    await Promise.allSettled(element.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
}

async function verifyLayout(dialog, portrait) {
  const layout = await dialog.evaluate((element) => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
    const target = (button) => {
      const { width, height } = button.getBoundingClientRect();
      return { width, height, name: button.textContent.trim() || button.getAttribute('aria-label') };
    };
    const { borderRadius, borderTopWidth, backdropFilter, userSelect } = getComputedStyle(element);
    const details = document.querySelector('[data-tab-panel="info"]');
    return {
      nav: rect('.inventory-nav'), stage: rect('.inventory-stage'), detail: rect('.inventory-detail'),
      strip: rect('.inventory-roster-track'), dialog: element.getBoundingClientRect().toJSON(),
      targets: [...element.querySelectorAll('button')].filter((button) => button.getClientRects().length).map(target),
      opener: target(document.querySelector('#osInventoryBtn')),
      viewport: [innerWidth, innerHeight], page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      internalScroll: details.scrollHeight > details.clientHeight,
      borderRadius, borderTopWidth, backdropFilter, userSelect,
    };
  });
  const { nav, stage, detail, strip, viewport } = layout;
  assert.deepEqual(layout.page, viewport, 'opening the inventory must not scroll the page');
  assert.deepEqual(viewport, portrait ? [390, 844] : [1280, 720]);
  assert.ok(layout.dialog.left >= 0 && layout.dialog.right <= viewport[0] && layout.dialog.bottom <= viewport[1]);
  assert.ok(nav.right <= stage.left && detail.bottom <= strip.top && strip.bottom <= layout.dialog.bottom);
  assert.equal(layout.userSelect, 'none');
  assert.equal(layout.borderRadius, '20px');
  assert.equal(layout.borderTopWidth, '1px');
  assert.match(layout.backdropFilter, /blur\(/);
  for (const { width, height, name } of [layout.opener, ...layout.targets]) {
    assert.ok(width >= 48 && height >= 48, `inventory target ${name} is ${width}×${height}`);
  }
  if (portrait) {
    assert.ok(stage.height / viewport[1] >= 0.34 && stage.height / viewport[1] <= 0.42);
    assert.ok(stage.bottom <= detail.top && layout.internalScroll, 'portrait preview and the scrolling details must be stacked');
  } else {
    assert.equal(stage.top, detail.top);
    assert.ok(stage.right <= detail.left, 'landscape preview must sit beside the details');
  }
}

async function swipeRoster(page, track) {
  const { x, y, width, height } = await track.boundingBox();
  const client = await page.context().newCDPSession(page);
  const start = [x + width - 22, y + height * 0.49];
  try {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start[0], y: start[1] }] });
    for (let i = 1; i <= 8; i++) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: start[0] - i * 20, y: start[1] }],
      });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await client.detach();
  }
}

function playerState() {
  const { walker, robotView, oceanStar } = window.__seer;
  return {
    position: [walker.x, walker.y, walker.z],
    renderedPosition: robotView.group.position.toArray(),
    worldTime: oceanStar.mats.timeUniform.value,
    frames: window.__frames,
  };
}

async function moveForward(page) {
  const { position } = await page.evaluate(playerState);
  await page.keyboard.down('w');
  await page.waitForFunction(([x, , z]) => Math.hypot(window.__seer.walker.x - x, window.__seer.walker.z - z) > 0.16,
    position, frameTimeout);
}

export async function verifyInventory(page, shotsDir) {
  const trigger = page.locator('#osInventoryBtn');
  const dialog = page.getByRole('dialog', { name: '精灵背包' });
  const close = dialog.getByRole('button', { name: '关闭背包' });
  const nav = dialog.getByRole('navigation', { name: '背包分类' });
  const tab = (name) => dialog.getByRole('tab', { name, exact: true });
  const panel = (name) => dialog.getByRole('tabpanel', { name, exact: true });
  const roster = dialog.getByRole('group', { name: '精灵槽位' });
  const selectCategory = async (name) => {
    await nav.getByRole('button', { name, exact: true }).tap();
    assert.deepEqual(await nav.getByRole('button', { pressed: true }).allTextContents(), [name]);
    const visiblePanels = dialog.locator('[data-category-panel]:visible');
    assert.deepEqual(await visiblePanels.evaluateAll((panels) => panels.map((panel) => panel.getAttribute('aria-label'))), [name]);
  };
  const capture = async (name) => {
    if (!shotsDir) return;
    await page.screenshot({ path: path.join(shotsDir, `${name}.png`), scale: 'css', animations: 'disabled', timeout: 60000 });
  };

  await trigger.waitFor();
  if (shotsDir) await page.waitForFunction(() => /^\d+ FPS/.test(document.querySelector('#osFps').textContent), undefined, frameTimeout);
  await capture('01-entry');
  const download = page.waitForResponse((response) => /\/yanhuohou(?:-[^/]+)?\.glb$/.test(new URL(response.url()).pathname), frameTimeout);
  await trigger.tap();
  await dialog.waitFor();
  const motionMs = () => dialog.evaluate((element) => parseFloat(getComputedStyle(element).animationDuration) * 1000);
  assert.ok(await motionMs() >= 180 && await motionMs() <= 240);
  const response = await download;
  assert.ok(response.ok(), 'the fire pet GLB request must succeed');
  assert.equal((await response.body()).subarray(0, 4).toString(), 'glTF');
  await page.waitForFunction(() => window.__seer.inventoryPanel.inspectPreview()?.id === 'yanhuohou', undefined, frameTimeout);
  await motionFinished(dialog);
  await verifyLayout(dialog, true);
  const categories = nav.getByRole('button', { includeHidden: true });
  assert.equal(await categories.count(), 3);
  assert.deepEqual(await categories.allTextContents(), ['精灵', '图鉴', '设置']);
  assert.equal(await dialog.getByText('素材', { exact: true }).count(), 0);
  assert.equal(await dialog.locator('[data-category="materials"], [data-category-panel="materials"], [aria-label="素材"]').count(), 0);
  assert.deepEqual(await dialog.getByRole('tab').allTextContents(), ['信息', '能力', '道具']);
  assert.equal(await roster.locator('.inventory-pet-card').count(), 6);
  assert.equal(await dialog.locator('.inventory-stage-canvas').isVisible(), true);
  const skillPositions = await panel('信息').getByRole('listitem').evaluateAll((items) =>
    items.map((item) => [item.offsetLeft, item.offsetTop]));
  assert.equal(skillPositions.length, 4);
  assert.ok(skillPositions[0][0] < skillPositions[1][0] && skillPositions[0][1] < skillPositions[2][1]);
  assert.deepEqual(skillPositions.map(([x]) => x), [skillPositions[0][0], skillPositions[1][0], skillPositions[0][0], skillPositions[1][0]]);
  assert.deepEqual(skillPositions.map(([, y]) => y), [skillPositions[0][1], skillPositions[0][1], skillPositions[2][1], skillPositions[2][1]]);
  await capture('02-info');

  const preview = await page.evaluate(() => window.__seer.inventoryPanel.inspectPreview());
  assert.ok(preview.triangles > 10000);
  await page.waitForFunction((matrix) => {
    const next = window.__seer.inventoryPanel.inspectPreview()?.matrix;
    return next && Math.hypot(next[0] - matrix[0], next[2] - matrix[2]) > 0.035 && Math.abs(next[13] - matrix[13]) > 0.002;
  }, preview.matrix, frameTimeout);

  await tab('能力').tap();
  assert.equal(await tab('能力').getAttribute('aria-selected'), 'true');
  assert.equal(await panel('能力').locator('meter').count(), 6);
  assert.equal(await panel('信息').isVisible(), false);
  await capture('03-abilities');
  await tab('能力').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await tab('道具').getAttribute('aria-selected'), 'true');
  assert.equal(await panel('道具').locator('[data-item]').count(), 2);
  await panel('道具').getByRole('button', { name: /体力药剂/ }).tap();
  assert.equal(await panel('道具').locator('[data-item-detail="potion"]').isVisible(), true);
  await capture('04-items');
  await panel('道具').locator('button:disabled').scrollIntoViewIfNeeded();
  assert.ok((await panel('道具').evaluate((element) => element.scrollTop)) > 0);

  await tab('信息').tap();
  await roster.getByRole('button', { name: /贝尔/ }).tap();
  await page.waitForFunction(() => window.__seer.inventoryPanel.inspectPreview()?.id === 'beier', undefined, frameTimeout);
  assert.match(await panel('信息').textContent(), /待收服/);
  await swipeRoster(page, roster);
  await page.waitForFunction(() => document.querySelector('.inventory-roster-track').scrollLeft > 60, undefined, frameTimeout);
  assert.equal(await page.evaluate(() => window.scrollY), 0);

  await selectCategory('图鉴');
  assert.equal(await dialog.getByText('尚未记录生态点').isVisible(), true);
  await page.evaluate(() => window.__seer.inventory.recordScan('coral-forest'));
  assert.equal(await dialog.getByText('珊瑚林', { exact: true }).isVisible(), true);

  await selectCategory('设置');
  const rotation = dialog.getByRole('button', { name: '预览自动旋转' });
  await rotation.tap();
  assert.equal(await rotation.getAttribute('aria-pressed'), 'false');
  await selectCategory('精灵');
  await dialog.locator('.inventory-stage-canvas').waitFor();
  await page.evaluate(() => window.__seer.inventory.addPet('beier'));
  await panel('信息').getByRole('button', { name: '设为出战' }).tap();
  await selectCategory('设置');
  const saved = await page.evaluate(() => window.__seer.inventory.snapshot);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('oceanstar.inventory.v1'))), saved);

  const closeMotionMs = await close.evaluate((button) => {
    button.click();
    return parseFloat(getComputedStyle(button.closest('dialog')).animationDuration) * 1000;
  });
  assert.ok(closeMotionMs >= 180 && closeMotionMs <= 240);
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !window.__seer.controls.suspended, undefined, frameTimeout);
  await moveForward(page);
  await page.keyboard.press('b');
  await dialog.waitFor();
  const frozen = await page.evaluate(playerState);
  await page.keyboard.up('w');
  await page.keyboard.down('Space');
  await page.keyboard.press('r');
  await page.waitForFunction((frames) => window.__frames >= frames + 6, frozen.frames, frameTimeout);
  await page.keyboard.up('Space');
  const paused = await page.evaluate(playerState);
  assert.deepEqual(paused.position, frozen.position, 'the open inventory must hold the player in place');
  assert.deepEqual(paused.renderedPosition, frozen.renderedPosition);
  assert.ok(paused.worldTime > frozen.worldTime, 'the world must keep animating under the inventory');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !window.__seer.controls.suspended, undefined, frameTimeout);
  await moveForward(page);
  await page.keyboard.up('w');

  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Tab');
  await dialog.waitFor();
  await page.keyboard.press('Tab');
  assert.ok(await dialog.evaluate((element) => element.contains(document.activeElement)));
  await selectCategory('精灵');
  await page.setViewportSize({ width: 1280, height: 720 });
  await motionFinished(dialog);
  await verifyLayout(dialog, false);
  await roster.evaluate((track) => { track.scrollLeft = 0; });
  const { x, y, width, height } = await roster.boundingBox();
  await page.mouse.move(x + width - 30, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width - 290, y + height / 2, { steps: 8 });
  await page.mouse.up();
  assert.ok((await roster.evaluate((track) => track.scrollLeft)) > 60);
  await page.keyboard.press('b');
  await dialog.waitFor({ state: 'hidden' });

  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  assert.deepEqual(await page.evaluate(() => window.__seer.inventory.snapshot), saved);
}
