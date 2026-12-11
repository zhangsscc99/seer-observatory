import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const readyTimeout = { timeout: 120000 };
const shallowTitle = '海洋星浅水区';
const deepTitle = '海洋星深水区';

async function verifyLocationCopy(page, title, destination) {
  assert.equal(await page.title(), title);
  assert.equal(await page.locator('.os-zone-heading').textContent(), title);
  assert.equal(await page.locator('#osSceneSwitch').textContent(), destination);
  assert.doesNotMatch(await page.locator('body').innerText(), /浅滩/);
}

async function walkFrom(page, { x, z }) {
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(({ x, z }) => {
      const walker = window.__seer.walker;
      return walker.grounded && Math.hypot(walker.x - x, walker.z - z) > 0.5;
    }, { x, z }, { timeout: 10000 });
  } finally {
    await page.keyboard.up('KeyW');
  }
}

export async function verifySceneSwitch(page, shotsDir) {
  const button = page.locator('#osSceneSwitch');
  const loading = page.locator('#osLoadingScreen');
  const position = () => page.evaluate(() => {
    const { x, y, z } = window.__seer.walker;
    return { x, y, z };
  });
  await verifyLocationCopy(page, shallowTitle, `前往${deepTitle}`);
  assert.equal(await button.isEnabled(), true);
  const { width, height } = await button.boundingBox();
  assert.ok(width >= 48 && height >= 48);
  const spawn = await page.evaluate(() => {
    const { oceanStar, cam } = window.__seer;
    oceanStar.resetToSpawn(cam);
    const { x, y, z } = oceanStar.world.spawn;
    return { x, y, z };
  });
  if (shotsDir) {
    mkdirSync(shotsDir, { recursive: true });
    await page.waitForFunction(() => /^\d+ FPS$/.test(document.getElementById('osFps').textContent));
    await page.screenshot({ path: path.join(shotsDir, '01-ocean-star-390x844.png'), scale: 'css' });
  }

  const snapshot = await page.evaluate((capture) => {
    const { robotView, inventory, loadingScreen, sfx, quality } = window.__seer;
    const probe = window.__osSceneSwitchProbe = { shows: [], enters: [], ready: [], animation: null };
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.oldValue === null) continue;
        probe.shows.push({
          title: document.querySelector('#osLoadingTitle').textContent,
          text: document.body.innerText,
        });
      }
    });
    observer.observe(loadingScreen.el, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
    const onReady = (event) => probe.ready.push(event.detail.scene);
    const onAnimation = (event) => {
      if (event.animationName !== 'os-loading-reveal') return;
      probe.enters.push(document.querySelector('#osLoadDetail').textContent);
      if (!capture || probe.animation) return;
      probe.animation = loadingScreen.el.getAnimations().find(({ animationName }) => animationName === event.animationName);
      probe.animation.pause();
      probe.animation.currentTime = 24;
    };
    window.addEventListener('ocean-star:ready', onReady);
    loadingScreen.el.addEventListener('animationstart', onAnimation);
    probe.finish = () => {
      observer.disconnect();
      window.removeEventListener('ocean-star:ready', onReady);
      loadingScreen.el.removeEventListener('animationstart', onAnimation);
      return robotView === window.__seer.robotView && inventory === window.__seer.inventory &&
        loadingScreen === window.__seer.loadingScreen;
    };
    return { inventory: inventory.snapshot, muted: sfx.muted, tier: quality.tier };
  }, Boolean(shotsDir));

  await walkFrom(page, spawn);
  await button.tap();
  if (shotsDir) {
    await page.waitForFunction(() => window.__osSceneSwitchProbe?.animation?.playState === 'paused', undefined, readyTimeout);
    try {
      assert.equal(await loading.isVisible(), true);
      assert.doesNotMatch(await loading.innerText(), /浅滩/);
      await page.screenshot({ path: path.join(shotsDir, '02-switch-loading-390x844.png'), scale: 'css' });
    } finally {
      await page.evaluate(() => window.__osSceneSwitchProbe.animation.finish());
    }
  }
  await page.waitForFunction(() => window.__seer.isReady && window.__seer.scene === 'deep', undefined, readyTimeout);
  await verifyLocationCopy(page, deepTitle, `返回${shallowTitle}`);
  assert.equal(await page.locator('#osZoneText').textContent(), '海底峡谷');
  assert.equal(await loading.isVisible(), false);
  assert.equal(await page.evaluate(() => window.__osSceneSwitchProbe.shows.length), 1);
  const deepSpawn = await position();
  const deepWorld = await page.evaluate(() => {
    const { id, spawn: { x, y, z } } = window.__seer.oceanStar.world;
    return { id, spawn: { x, y, z } };
  });
  assert.equal(deepWorld.id, 'deep');
  assert.ok(Math.hypot(deepSpawn.x - deepWorld.spawn.x, deepSpawn.y - deepWorld.spawn.y,
    deepSpawn.z - deepWorld.spawn.z) < 0.05, 'deep water must start at its own spawn');
  assert.ok(Math.hypot(deepSpawn.x - spawn.x, deepSpawn.z - spawn.z) > 0.5);
  await walkFrom(page, deepSpawn);

  await button.tap();
  await page.waitForFunction(() => window.__seer.isReady && window.__seer.scene === 'ocean-star', undefined, readyTimeout);
  const returned = await position();
  assert.ok(Math.hypot(returned.x - spawn.x, returned.y - spawn.y, returned.z - spawn.z) < 0.05, 'return must reset to the scene spawn');
  assert.equal(await loading.isVisible(), false);
  await verifyLocationCopy(page, shallowTitle, `前往${deepTitle}`);
  assert.equal(await page.locator('#osZoneText').textContent(), '中央沙路');

  const result = await page.evaluate(() => {
    const probe = window.__osSceneSwitchProbe;
    const { inventory, sfx, quality } = window.__seer;
    return { shows: probe.shows, enters: probe.enters, ready: probe.ready, sameRuntime: probe.finish(),
      state: { inventory: inventory.snapshot, muted: sfx.muted, tier: quality.tier } };
  });
  assert.equal(result.sameRuntime, true, 'switches must retain the same document and player session');
  assert.deepEqual(result.ready, ['deep', 'ocean-star']);
  assert.deepEqual(result.shows.map(({ title }) => title), [deepTitle, shallowTitle]);
  assert.deepEqual(result.enters, [`正在进入${deepTitle}…`, `正在进入${shallowTitle}…`]);
  for (const { text } of result.shows) assert.doesNotMatch(text, /浅滩/);
  assert.deepEqual(result.state, snapshot);
  await walkFrom(page, returned);
}
