import assert from 'node:assert/strict';
import path from 'node:path';
import { verifyFrozenInventoryLayout } from './inventory-layout.mjs';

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
  await touchDrag(page, [x + width - 22, y + height * 0.49], [-160, 0]);
}

async function touchDrag(page, [x, y], [dx, dy]) {
  const client = await page.context().newCDPSession(page);
  try {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: x + i * dx / 8, y: y + i * dy / 8 }],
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

async function previewSource(page, id) {
  const filename = new RegExp(`/${id}(?:-[^/]+)?\\.glb$`);
  const response = await page.waitForResponse((entry) => filename.test(new URL(entry.url()).pathname), frameTimeout);
  assert.ok(response.ok(), `${id} preview GLB must load successfully`);
  assert.equal((await response.body()).subarray(0, 4).toString(), 'glTF');
  return new URL(response.url()).pathname;
}

function inspectPreview() {
  return window.__seer.inventoryPanel.inspectPreview();
}

async function watchFirstPreview(page) {
  await page.evaluate(() => {
    const stage = document.querySelector('.inventory-stage-view');
    window.__firstInventoryPreview = null;
    const observer = new MutationObserver(() => {
      if (stage.dataset.preview !== 'ready') return;
      observer.disconnect();
      const preview = window.__seer.inventoryPanel.inspectPreview();
      const canvas = stage.querySelector('canvas');
      const frame = document.createElement('canvas');
      frame.width = canvas.width;
      frame.height = canvas.height;
      const context = frame.getContext('2d');
      context.drawImage(canvas, 0, 0);
      const pixels = context.getImageData(0, 0, frame.width, frame.height).data;
      // Allow two device pixels at the antialiased silhouette edge.
      const belowModel = 4 * frame.width * (Math.ceil(preview.bounds.bottom * frame.height) + 2);
      const visibleAlpha = (value, index) => index % 4 === 3 && value > 0;
      window.__firstInventoryPreview = {
        ...preview,
        hasModelPixels: pixels.subarray(0, belowModel).some(visibleAlpha),
        hasPixelsBelowModel: pixels.subarray(belowModel).some(visibleAlpha),
      };
    });
    observer.observe(stage, { attributeFilter: ['data-preview'] });
  });
}

function verifyFraming(preview, label) {
  const { left, right, top, bottom } = preview.bounds;
  const x = Math.abs((left + right) / 2 - 0.5);
  const y = Math.abs((top + bottom) / 2 - 0.5);
  const margin = Math.min(left, 1 - right, top, 1 - bottom);
  assert.ok(x <= 0.02 && y <= 0.03 && margin >= 0.08, `${label}: ${JSON.stringify(preview.bounds)}`);
  return { x, y, margin };
}

function waitForRotation(page, yaw, pitch) {
  return page.waitForFunction(([yaw, pitch]) => {
    const preview = window.__seer.inventoryPanel.inspectPreview();
    return Math.abs((preview?.yaw ?? Infinity) - yaw) < 1e-3 && Math.abs((preview?.pitch ?? Infinity) - pitch) < 1e-3;
  }, [yaw, pitch], frameTimeout);
}

async function verifyStillPreview(page, preview, duration) {
  const still = await page.evaluate(({ id, matrix, duration }) => new Promise((resolve) => {
    const started = performance.now();
    const timer = setInterval(() => {
      const current = window.__seer.inventoryPanel.inspectPreview();
      const matches = current?.id === id && matrix.every((value, i) => value === current.matrix[i]);
      if (!matches || performance.now() - started >= duration) {
        clearInterval(timer);
        resolve(matches);
      }
    }, 100);
  }), { ...preview, duration });
  assert.ok(still, `${preview.id} must hold its pose for ${duration} ms`);
}

async function verifyFrontPreview(page, id, source) {
  const first = await page.waitForFunction(() => window.__firstInventoryPreview, undefined, frameTimeout);
  const preview = await first.jsonValue();
  assert.equal(preview.id, id);
  assert.equal(preview.source, source);
  assert.equal(preview.node, `inventory-preview-${id}`);
  assert.ok(preview.triangles > 10000);
  assert.ok(preview.meshes.length, `${id} preview scene must contain model meshes`);
  for (const { name, fromModel } of preview.meshes) {
    assert.doesNotMatch(name, /disc|plate|pedestal|platform|ring/i, `${id} preview has a base mesh`);
    assert.ok(fromModel, `${id} unexpected scene mesh ${JSON.stringify(name)}`);
  }
  assert.ok(preview.hasModelPixels, `${id} first preview frame is blank`);
  assert.equal(preview.hasPixelsBelowModel, false, `${id} first preview frame draws below the model`);
  assert.ok(Math.hypot(preview.cameraDirection[0], preview.cameraDirection[1]) < 1e-6 && preview.cameraDirection[2] < -0.99999);
  assert.equal(preview.yaw, 0);
  assert.equal(preview.pitch, 0);
  return preview;
}

function waitForPreviewSize(page, ratio) {
  return page.waitForFunction((ratio) => {
    const canvas = document.querySelector('.inventory-stage-canvas');
    const scale = Math.min(devicePixelRatio, 1.5);
    return devicePixelRatio === ratio && canvas.width === Math.floor(canvas.clientWidth * scale)
      && canvas.height === Math.floor(canvas.clientHeight * scale);
  }, ratio, frameTimeout);
}

async function verifyPreviewDpr(page) {
  const viewport = page.viewportSize();
  const originalDpr = await page.evaluate(() => devicePixelRatio);
  const before = await page.evaluate(inspectPreview);
  const client = await page.context().newCDPSession(page);
  try {
    const dpr = originalDpr === 1 ? 2 : 1;
    await client.send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: dpr, mobile: false });
    await waitForPreviewSize(page, dpr);
    const after = await page.evaluate(inspectPreview);
    assert.deepEqual(after.matrix, before.matrix, 'DPR change must preserve the current pose');
    return verifyFraming(after, 'after DPR change');
  } finally {
    await client.send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: originalDpr, mobile: false });
    await waitForPreviewSize(page, originalDpr);
    await client.detach();
  }
}

async function verifyCodexThumbnails(page, entries) {
  await page.waitForFunction(() => document.querySelectorAll('[data-codex-preview][data-preview="ready"]').length === 2,
    undefined, frameTimeout);
  const thumbnails = await entries.locator('canvas').evaluateAll((canvases) => canvases.map((canvas) => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0;
    const colors = new Set();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 240) continue;
      opaque++;
      colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
    }
    return { id: canvas.dataset.codexPreview, opaque, colors: colors.size };
  }));
  assert.deepEqual(thumbnails.map(({ id }) => id), ['yanhuohou', 'beier']);
  for (const { id, opaque, colors } of thumbnails) {
    assert.ok(opaque > 10000 && colors > 500, `${id} codex canvas must contain a textured model`);
  }
  assert.ok(await entries.locator('canvas').evaluateAll((canvases) => {
    const initial = canvases.map((canvas) => canvas.toDataURL());
    const started = performance.now();
    return new Promise((resolve) => {
      const timer = setInterval(() => {
        const unchanged = canvases.every((canvas, index) => canvas.toDataURL() === initial[index]);
        if (!unchanged || performance.now() - started >= 3000) {
          clearInterval(timer);
          resolve(unchanged);
        }
      }, 250);
    });
  }), 'both rendered codex thumbnails must stay fixed for 3s');
}

export async function verifyInventory(page, shotsDir) {
  const initialInventory = await page.evaluate(() => window.__seer.inventory.snapshot);
  const trigger = page.locator('#osInventoryBtn');
  const dialog = page.getByRole('dialog', { name: '精灵背包' });
  const close = dialog.getByRole('button', { name: '关闭背包' });
  const nav = dialog.getByRole('navigation', { name: '背包分类' });
  const tab = (name) => dialog.getByRole('tab', { name, exact: true });
  const panel = (name) => dialog.getByRole('tabpanel', { name, exact: true });
  const roster = dialog.getByRole('group', { name: '精灵槽位' });
  const canvas = dialog.locator('.inventory-stage-canvas');
  const entries = dialog.locator('[data-codex-pet]');
  const framing = [];
  const verifyCategory = async (name) => {
    assert.deepEqual(await nav.getByRole('button', { pressed: true }).allTextContents(), [name]);
    const visiblePanels = dialog.locator('[data-category-panel]:visible');
    assert.deepEqual(await visiblePanels.evaluateAll((panels) => panels.map((panel) => panel.getAttribute('aria-label'))), [name]);
  };
  const selectCategory = async (name) => {
    await nav.getByRole('button', { name, exact: true }).tap();
    await verifyCategory(name);
  };
  const openPetInCodex = async (name, id) => {
    await dialog.getByRole('button', { name: `查看图鉴（${name}）` }).tap();
    await verifyCategory('图鉴');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.codexPet), id);
  };
  const capture = async (name) => {
    if (!shotsDir) return;
    await page.screenshot({ path: path.join(shotsDir, `${name}.png`), scale: 'css', animations: 'disabled', timeout: 60000 });
  };

  await trigger.waitFor();
  await watchFirstPreview(page);
  const fireDownload = previewSource(page, 'yanhuohou');
  await trigger.tap();
  await dialog.waitFor();
  const motionMs = () => dialog.evaluate((element) => parseFloat(getComputedStyle(element).animationDuration) * 1000);
  assert.ok(await motionMs() >= 180 && await motionMs() <= 240);
  const fireFirst = await verifyFrontPreview(page, 'yanhuohou', await fireDownload);
  framing.push(verifyFraming(fireFirst, 'Yanhuohou first frame'));
  await capture('a75-01-yanhuohou-first-390x844');
  await verifyStillPreview(page, fireFirst, 3000);
  await motionFinished(dialog);
  await verifyLayout(dialog, true);
  const frozenLayout = await verifyFrozenInventoryLayout(dialog);
  const categories = nav.getByRole('button', { includeHidden: true });
  assert.equal(await categories.count(), 2);
  assert.deepEqual(await categories.allTextContents(), ['精灵', '图鉴']);
  assert.equal(await dialog.getByText('素材', { exact: true }).count(), 0);
  for (const [id, label] of [['materials', '素材'], ['settings', '设置']]) {
    assert.equal(await dialog.locator(`[data-category="${id}"], [data-category-panel="${id}"], [aria-label="${label}"]`).count(), 0);
  }
  assert.doesNotMatch(await dialog.textContent(), /设置|待收服/);
  assert.deepEqual(await dialog.getByRole('tab').allTextContents(), ['信息', '能力', '道具']);
  assert.equal(await roster.locator('.inventory-pet-card').count(), 6);
  assert.equal(await canvas.isVisible(), true);
  assert.equal(await dialog.locator('.inventory-stage-view img').count(), 0);
  const skillPositions = await panel('信息').getByRole('listitem').evaluateAll((items) =>
    items.map((item) => [item.offsetLeft, item.offsetTop]));
  assert.equal(skillPositions.length, 4);
  assert.ok(skillPositions[0][0] < skillPositions[1][0] && skillPositions[0][1] < skillPositions[2][1]);
  assert.deepEqual(skillPositions.map(([x]) => x), [skillPositions[0][0], skillPositions[1][0], skillPositions[0][0], skillPositions[1][0]]);
  assert.deepEqual(skillPositions.map(([, y]) => y), [skillPositions[0][1], skillPositions[0][1], skillPositions[2][1], skillPositions[2][1]]);
  assert.equal(await canvas.evaluate((element) => getComputedStyle(element).touchAction), 'none');
  const scroll = () => page.evaluate(() => [scrollX, scrollY, document.querySelector('#osInventory').scrollTop]);
  const beforeDrag = await scroll();
  const stage = await canvas.boundingBox();
  const center = [stage.x + stage.width / 2, stage.y + stage.height / 2];
  const dragFrom = [stage.x + 30, center[1]];
  await touchDrag(page, dragFrom, [120, 0]);
  await waitForRotation(page, 144 * Math.PI / 180, 0);
  const turned = await page.evaluate(inspectPreview);
  const touchYaw = Math.abs(turned.yaw) * 180 / Math.PI;
  assert.ok(touchYaw >= 100, `120px touch drag turned ${touchYaw}°`);
  framing.push(verifyFraming(turned, 'after touch drag'));
  await verifyStillPreview(page, turned, 1000);

  const maxPitch = 25 * Math.PI / 180;
  await touchDrag(page, [center[0], stage.y + 30], [0, 120]);
  await waitForRotation(page, turned.yaw, maxPitch);
  await touchDrag(page, [center[0], stage.y + stage.height - 24], [0, -180]);
  await waitForRotation(page, turned.yaw, -maxPitch);
  assert.deepEqual(await scroll(), beforeDrag, 'dragging the preview must leave all page scroll offsets fixed');
  await page.touchscreen.tap(...center);
  await page.touchscreen.tap(...center);
  await waitForRotation(page, 0, 0);

  await touchDrag(page, dragFrom, [75, 0]);
  await waitForRotation(page, Math.PI / 2, 0);
  await capture('a72-a73-02-yanhuohou-side-390x844');

  const [beierSource] = await Promise.all([previewSource(page, 'beier'), openPetInCodex('炎火猴', 'yanhuohou')]);
  assert.equal(await entries.count(), 2);
  assert.deepEqual(await entries.locator('h3').allTextContents(), ['炎火猴', '贝尔']);
  assert.match(await entries.nth(0).textContent(), /008.*火系.*玩家精灵.*跟随玩家.*栖息地.*随玩家探索/s);
  assert.match(await entries.nth(1).textContent(), /019.*水系.*野生精灵.*缩进壳.*栖息地/s);
  assert.equal(await entries.nth(1).locator('dd').textContent(), '海洋星浅水区');
  assert.doesNotMatch(await page.locator('body').innerText(), /浅滩/);
  await verifyCodexThumbnails(page, entries);
  await selectCategory('精灵');
  await waitForRotation(page, Math.PI / 2, 0);

  await tab('能力').tap();
  assert.equal(await tab('能力').getAttribute('aria-selected'), 'true');
  assert.equal(await panel('能力').locator('meter').count(), 6);
  assert.equal(await panel('信息').isVisible(), false);
  await tab('能力').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await tab('道具').getAttribute('aria-selected'), 'true');
  assert.equal(await panel('道具').locator('[data-item]').count(), 2);
  await panel('道具').getByRole('button', { name: /体力药剂/ }).tap();
  assert.equal(await panel('道具').locator('[data-item-detail="potion"]').isVisible(), true);
  await panel('道具').locator('button:disabled').scrollIntoViewIfNeeded();
  assert.ok((await panel('道具').evaluate((element) => element.scrollTop)) > 0);

  await tab('信息').tap();
  await watchFirstPreview(page);
  await roster.getByRole('button', { name: /贝尔/ }).tap();
  const beierFirst = await verifyFrontPreview(page, 'beier', beierSource);
  framing.push(verifyFraming(beierFirst, 'Beier first frame'));
  await capture('a75-02-beier-first-390x844');
  await verifyStillPreview(page, beierFirst, 3000);
  assert.doesNotMatch(await dialog.textContent(), /待收服/);
  assert.match(await panel('信息').textContent(), /Lv\. 8/);
  assert.match(await panel('信息').textContent(), /0 \/ 300/);
  assert.deepEqual(await panel('信息').getByRole('listitem').locator('strong').allTextContents(), ['水枪', '缩壳', '冲撞', '泡沫']);
  await tab('能力').tap();
  assert.equal(await panel('能力').locator('meter').count(), 6);
  await tab('信息').tap();
  await panel('信息').getByRole('button', { name: '管理个体' }).tap();
  await panel('信息').getByRole('button', { name: '设为首发' }).tap();
  await panel('信息').getByRole('button', { name: '返回' }).tap();
  assert.equal(await panel('信息').getByText('当前出战').count(), 1);
  await swipeRoster(page, roster);
  await page.waitForFunction(() => document.querySelector('.inventory-roster-track').scrollLeft > 60, undefined, frameTimeout);
  assert.equal(await page.evaluate(() => window.scrollY), 0);

  await openPetInCodex('贝尔', 'beier');
  await motionFinished(dialog);
  await page.evaluate(() => window.__seer.inventory.recordScan('coral-forest'));
  assert.equal(await dialog.getByText('珊瑚林', { exact: true }).isVisible(), true);

  assert.equal(await page.evaluate(() => window.__seer.inventory.snapshot.equippedPet), 'starter-beier');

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
  await waitForPreviewSize(page, await page.evaluate(() => devicePixelRatio));
  framing.push(verifyFraming(await page.evaluate(inspectPreview), 'after landscape resize'));
  const landscape = await canvas.boundingBox();
  await page.mouse.move(landscape.x + 30, landscape.y + landscape.height / 2);
  await page.mouse.down();
  await page.mouse.move(landscape.x + 150, landscape.y + landscape.height / 2, { steps: 8 });
  await page.mouse.up();
  await waitForRotation(page, 144 * Math.PI / 180, 0);
  await canvas.dblclick();
  await waitForRotation(page, 0, 0);
  await capture('a72-a73-04-beier-landscape-1280x720');
  await roster.evaluate((track) => { track.scrollLeft = 0; });
  const { x, y, width, height } = await roster.boundingBox();
  await page.mouse.move(x + width - 30, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width - 290, y + height / 2, { steps: 8 });
  await page.mouse.up();
  assert.ok((await roster.evaluate((track) => track.scrollLeft)) > 60);
  framing.push(await verifyPreviewDpr(page));
  await page.keyboard.press('b');
  await dialog.waitFor({ state: 'hidden' });

  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  assert.deepEqual(await page.evaluate(() => window.__seer.inventory.snapshot), initialInventory);
  return {
    frozenLayout,
    touchYaw,
    centerX: Math.max(...framing.map(({ x }) => x)),
    centerY: Math.max(...framing.map(({ y }) => y)),
    minMargin: Math.min(...framing.map(({ margin }) => margin)),
  };
}
