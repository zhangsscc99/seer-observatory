// Run after npm run build. Set SEER_SCENE_SHOTS=1 to capture the three A98 routes.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const readyTimeout = { timeout: 120000 };
const shallowScene = 'ocean-star';
const shallowTitle = '海洋星浅水区';
const deepTitle = '海洋星深水区';
const debugKey = 'seer.debug.deep';

async function verifyLocationCopy(page, title) {
  assert.equal(await page.title(), title);
  assert.equal(await page.locator('.os-zone-heading').textContent(), title);
  assert.equal(await page.locator('#osSceneSwitch, .os-scene-switch').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /浅滩|前往(海洋星)?深水区|返回海洋星/);
}

async function switchScene(page, scene) {
  await page.evaluate(() => window.__seer.switchScene());
  await page.waitForFunction((id) => window.__seer.isReady && window.__seer.scene === id, scene, readyTimeout);
}

export async function verifySceneAccess(browser, base, shotsDir) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  async function visit(search, expectedScene, shot) {
    const url = new URL(base);
    url.search = search;
    await page.goto(url.href, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady || window.__seer?.lastLoadError, undefined, readyTimeout);
    const deep = expectedScene === 'deep';
    assert.deepEqual(await page.evaluate(() => {
      const { scene, oceanStar, lastLoadError } = window.__seer;
      return {
        scene, world: oceanStar.world.id, deepBuilt: Boolean(oceanStar.group.getObjectByName('deep-water')), lastLoadError,
      };
    }), { scene: expectedScene, world: expectedScene, deepBuilt: deep, lastLoadError: null });
    await verifyLocationCopy(page, deep ? deepTitle : shallowTitle);
    assert.equal(await page.locator('#osLoadingScreen').isVisible(), false);
    if (shotsDir && shot) {
      await page.waitForFunction(() => /^\d+ FPS$/.test(document.getElementById('osFps').textContent), undefined, readyTimeout);
      await page.screenshot({ path: path.join(shotsDir, `${shot}-390x844.png`), scale: 'css' });
    }
  }

  try {
    if (shotsDir) mkdirSync(shotsDir, { recursive: true });
    await visit('', shallowScene, '01-shallow');
    await visit('?scene=deep', shallowScene, '02-deep-fallback');
    assert.deepEqual(await page.evaluate(async () => {
      const { oceanStar, switchScene } = window.__seer;
      const scene = await oceanStar.switchScene('deep');
      return { scene, deepBuilt: Boolean(oceanStar.group.getObjectByName('deep-water')), switchHook: typeof switchScene };
    }), { scene: shallowScene, deepBuilt: false, switchHook: 'undefined' });
    await visit('?scene=deep&dev=1', 'deep', '03-dev-deep');
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), debugKey), null);
    await page.evaluate((key) => localStorage.setItem(key, '1'), debugKey);
    await visit('?scene=deep', 'deep');
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), debugKey), '1');
    await switchScene(page, shallowScene);
    await verifySceneSwitch(page);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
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

async function verifySceneSwitch(page) {
  const loading = page.locator('#osLoadingScreen');
  const position = () => page.evaluate(() => {
    const { x, y, z } = window.__seer.walker;
    return { x, y, z };
  });
  await verifyLocationCopy(page, shallowTitle);
  const spawn = await page.evaluate(() => {
    const { oceanStar, cam } = window.__seer;
    oceanStar.resetToSpawn(cam);
    const { x, y, z } = oceanStar.world.spawn;
    return { x, y, z };
  });
  const snapshot = await page.evaluate(() => {
    const { robotView, inventory, loadingScreen, sfx, quality } = window.__seer;
    const probe = window.__osSceneSwitchProbe = { shows: [], enters: [], ready: [] };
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
  });

  await walkFrom(page, spawn);
  await switchScene(page, 'deep');
  await verifyLocationCopy(page, deepTitle);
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

  await switchScene(page, shallowScene);
  const returned = await position();
  assert.ok(Math.hypot(returned.x - spawn.x, returned.y - spawn.y, returned.z - spawn.z) < 0.05, 'return must reset to the scene spawn');
  assert.equal(await loading.isVisible(), false);
  await verifyLocationCopy(page, shallowTitle);
  assert.equal(await page.locator('#osZoneText').textContent(), '中央沙路');

  const result = await page.evaluate(() => {
    const probe = window.__osSceneSwitchProbe;
    const { inventory, sfx, quality } = window.__seer;
    return { shows: probe.shows, enters: probe.enters, ready: probe.ready, sameRuntime: probe.finish(),
      state: { inventory: inventory.snapshot, muted: sfx.muted, tier: quality.tier } };
  });
  assert.equal(result.sameRuntime, true, 'switches must retain the same document and player session');
  assert.deepEqual(result.ready, ['deep', shallowScene]);
  assert.deepEqual(result.shows.map(({ title }) => title), [deepTitle, shallowTitle]);
  assert.deepEqual(result.enters, [`正在进入${deepTitle}…`, `正在进入${shallowTitle}…`]);
  for (const { text } of result.shows) assert.doesNotMatch(text, /浅滩/);
  assert.deepEqual(result.state, snapshot);
  await walkFrom(page, returned);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright');
  const { preview } = await import('vite');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const server = process.env.SEER_URL ? null : await preview({ root, preview: { host: '127.0.0.1', port: 0 } });
  const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
    ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args }).catch((error) => {
      if (!String(error).includes("Executable doesn't exist")) throw error;
      return chromium.launch({ headless: true, channel: 'chrome', args });
    });
    const shotsDir = process.env.SEER_SCENE_SHOTS ? path.join(root, 'docs/reference/oceanstar/shots/a98') : undefined;
    await verifySceneAccess(browser, process.env.SEER_URL ?? server.resolvedUrls.local[0], shotsDir);
    console.log('ok  A98 shallow entry, deep fallback, developer access and internal scene round trip');
  } finally {
    await browser?.close();
    await server?.close();
  }
}
