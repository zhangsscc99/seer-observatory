import assert from 'node:assert/strict';
import path from 'node:path';
import { verifyTextContrast } from './ui.mjs';

export async function verifyStarMap(page, shotsDir) {
  const trigger = page.getByRole('button', { name: '打开星图' });
  const panel = page.getByRole('dialog', { name: '星图' });
  const current = panel.locator('[aria-current="location"]');
  const notice = panel.getByRole('status');
  const scene = () => page.evaluate(() => window.__seer.scene);
  const shot = async (name) => {
    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}-390x844.png`), scale: 'css' });
  };

  async function open(id) {
    await trigger.tap();
    await panel.waitFor();
    assert.equal(await current.count(), 1);
    assert.equal(await current.getAttribute('data-scene'), id);
    assert.equal(await current.evaluate((el) => getComputedStyle(el).borderWidth), '2px');
    assert.equal(await page.evaluate(() => window.__seer.controls.suspended), true);
  }

  async function closed() {
    await panel.waitFor({ state: 'hidden' });
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => window.__seer.controls.suspended), false);
  }

  async function travel(name, id) {
    await page.evaluate(() => {
      window.__mapLoad = null;
      const loading = document.querySelector('#osLoadingScreen');
      const observer = new MutationObserver(() => {
        if (loading.hidden) return;
        window.__mapLoad = document.querySelector('#osLoadingTitle').textContent;
        observer.disconnect();
      });
      observer.observe(loading, { attributes: true, attributeFilter: ['hidden'] });
    });
    await panel.getByRole('button', { name: `海洋星·${name}` }).tap();
    await page.waitForFunction((id) => window.__seer.isReady && window.__seer.scene === id, id, { timeout: 120000 });
    await closed();
    assert.equal(await page.locator('#osLoadingScreen').isVisible(), false);
    assert.equal(await page.evaluate(() => window.__mapLoad), `海洋星${name}`);
    assert.equal(await page.locator('.os-zone-heading').textContent(), `海洋星${name}`);
    assert.equal(new URL(page.url()).searchParams.get('scene'), id);
  }

  await page.waitForFunction(() => /^\d+ FPS$/.test(document.getElementById('osFps').textContent));
  const box = await trigger.boundingBox();
  assert.ok(box && box.width >= 48 && box.height >= 48 && box.x > 300 && box.y < 24);
  await shot('01-map-button');
  await open('ocean-star');
  const initial = await page.evaluate(() => {
    const { x, z } = window.__seer.walker;
    return { x, z, frames: window.__frames };
  });
  await page.keyboard.down('KeyW');
  await page.keyboard.press('KeyB');
  await page.waitForFunction((start) => window.__frames > start + 6, initial.frames);
  await page.keyboard.up('KeyW');
  assert.deepEqual(await page.evaluate(() => {
    const { walker: { x, z }, inventoryPanel } = window.__seer;
    return [x, z, inventoryPanel.isOpen];
  }), [initial.x, initial.z, false]);
  await page.keyboard.press('Escape');
  await closed();
  await open('ocean-star');
  await page.touchscreen.tap(4, 180);
  await closed();
  await open('ocean-star');

  const cabins = ['船长室', '机械室', '精灵中心', '训练室', '传送舱', '储物仓'];
  const planets = ['海洋星', '克洛斯星', '火山星', '云霄星', '塞西利亚星', '赫尔卡星', '拜伦号'];
  assert.deepEqual(await panel.locator('[data-room]').evaluateAll(nodes => nodes.map(n => n.dataset.room)), cabins);
  assert.deepEqual(await panel.locator('[data-planet]').evaluateAll(nodes => nodes.map(n => n.dataset.planet)), planets);
  assert.equal(await panel.locator('.os-map-locked i svg').count(), 12);
  assert.equal(await panel.locator('button').count(), 15);
  for (const { width, height, x, y } of await panel.locator('button').evaluateAll(nodes =>
    nodes.map(n => n.getBoundingClientRect().toJSON()))) {
    assert.ok(width >= 48 && height >= 48 && x >= 0 && y >= 0 && x + width <= 390 && y + height <= 844);
  }
  await shot('02-star-map');
  const contrast = await verifyTextContrast(page, [
    '#osMapTitle', '#osPlanetTitle', '#osCabinTitle', '.os-map-ocean h3',
    '[data-scene="ocean-star"] span', '[data-scene="deep"] span',
    ...cabins.map(name => `[data-room="${name}"] .os-map-label`),
    ...planets.slice(1).map(name => `[data-planet="${name}"] .os-map-label`),
  ]);
  console.log(`ok  A110 map labels minimum contrast ${contrast.toFixed(2)}:1`);

  await panel.locator('[data-planet="克洛斯星"]').tap();
  assert.equal(await notice.textContent(), '等待解锁');
  assert.ok(await notice.isVisible());
  assert.equal(await scene(), 'ocean-star');
  await shot('03-locked');
  await verifyTextContrast(page, ['.os-map-notice']);
  await travel('深水区', 'deep');
  if (shotsDir) {
    // Let the one-second FPS window fill with frames from the destination.
    await page.waitForFunction(start => performance.now() - start >= 1100, await page.evaluate(() => performance.now()));
    await shot('04-deep');
  }
  await open('deep');
  await page.setViewportSize({ width: 360, height: 600 });
  await panel.locator('[data-room="储物仓"]').tap();
  assert.equal(await notice.textContent(), '等待解锁');
  assert.equal(await scene(), 'deep');
  assert.ok(await page.evaluate(() => {
    const root = document.scrollingElement;
    const map = document.querySelector('.os-map-scroll');
    return !scrollX && !scrollY && root.scrollHeight <= innerHeight && root.scrollWidth <= innerWidth &&
      map.scrollTop > 0 && map.scrollWidth <= map.clientWidth;
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await travel('浅水区', 'ocean-star');
  await open('ocean-star');
  await panel.getByRole('button', { name: '关闭星图' }).tap();
  await closed();
}
