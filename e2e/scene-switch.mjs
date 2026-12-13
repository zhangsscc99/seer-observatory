// Run after npm run build. Set SEER_SCENE_SHOTS=1 for A108 or SEER_MAP_SHOTS=1 for A110 screenshots.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyStarMap } from './star-map.mjs';

const readyTimeout = { timeout: 120000 };
const shallowScene = 'ocean-star';
const scenes = {
  [shallowScene]: { title: '海洋星浅水区', zone: '中央沙路', destination: '前往深水区' },
  deep: { title: '海洋星深水区', zone: '海底峡谷', destination: '返回浅水区' },
};
export const sceneShotsDir = process.env.SEER_SCENE_SHOTS
  ? fileURLToPath(new URL('../docs/reference/oceanstar/shots/a108/', import.meta.url)) : undefined;
const mapShotsDir = process.env.SEER_MAP_SHOTS
  ? fileURLToPath(new URL('../docs/reference/oceanstar/shots/a110/', import.meta.url)) : undefined;

async function verifySceneReady(page, expectedScene) {
  await page.waitForFunction(() => window.__seer?.isReady || window.__seer?.lastLoadError, undefined, readyTimeout);
  assert.deepEqual(await page.evaluate(() => {
    const { scene, oceanStar, controls, lastLoadError } = window.__seer;
    return {
      scene, world: oceanStar.world.id, deepVisible: oceanStar.group.getObjectByName('deep-water')?.visible ?? false,
      suspended: controls.suspended, lastLoadError,
    };
  }), { scene: expectedScene, world: expectedScene, deepVisible: expectedScene === 'deep', suspended: false, lastLoadError: null });
  const { title, zone, destination } = scenes[expectedScene];
  assert.equal(await page.title(), title);
  assert.equal(await page.locator('.os-zone-heading').textContent(), title);
  assert.equal(await page.locator('#osZoneText').textContent(), zone);
  assert.equal(await page.getByRole('button', { name: destination, exact: true }).isVisible(), true);
  assert.equal(await page.locator('#osLoadingScreen').isVisible(), false);
  assert.doesNotMatch(await page.locator('body').innerText(), /浅滩/);
  const companion = await page.evaluate(() => {
    const { oceanStar, inventory } = window.__seer;
    const expected = oceanStar.sceneId === 'deep' && inventory.lead.species === 'beier'
      ? 'yanhuohou' : inventory.lead.species;
    const models = [];
    let beier = 0;
    oceanStar.group.traverseVisible((object) => {
      if (object.isMesh && !object.isInstancedMesh && /^(yanhuohou|companion-)/.test(object.name)) models.push(object.name);
      if (object.isMesh && /(^|-)beier$/.test(object.name)) beier += object.count ?? 1;
    });
    return { expected, models, beier, label: oceanStar.pets.nameplates?.names[0] };
  });
  assert.deepEqual(companion.models, [companion.expected === 'yanhuohou' ? 'yanhuohou' : `companion-${companion.expected}`]);
  assert.ok(companion.label);
  if (expectedScene === 'deep') {
    assert.equal(companion.beier, 0);
    if (companion.expected === 'yanhuohou') assert.equal(companion.label, '炎火猴');
  }
}

export async function verifySceneAccess(browser, base, shotsDir) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  async function visit(search, expectedScene) {
    const url = new URL(base);
    url.search = search;
    await page.goto(url.href, { waitUntil: 'commit' });
    await verifySceneReady(page, expectedScene);
  }

  try {
    await visit('?scene=deep', 'deep');
    await visit('?scene=deep&dev=1', 'deep');
    await page.getByRole('button', { name: scenes.deep.destination, exact: true }).tap();
    await verifySceneReady(page, shallowScene);
    assert.equal(new URL(page.url()).searchParams.get('dev'), '1');

    await visit('', shallowScene);
    assert.equal(await page.evaluate(() => Boolean(window.__seer.oceanStar.group.getObjectByName('deep-water'))), false);
    await verifySceneSwitch(page, shotsDir);

    await visit('', shallowScene);
    if (mapShotsDir) mkdirSync(mapShotsDir, { recursive: true });
    await verifyStarMap(page, mapShotsDir);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function walkFrom(page, { x, z }) {
  const pet = await page.evaluate(() => ({ ...window.__seer.oceanStar.pets.follow.position }));
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(({ x, z, pet }) => {
      const { walker, oceanStar } = window.__seer;
      const follower = oceanStar.pets.follow.position;
      return walker.grounded && Math.hypot(walker.x - x, walker.z - z) > 0.5 &&
        Math.hypot(follower.x - pet.x, follower.z - pet.z) > 0.25 &&
        Math.hypot(follower.x - walker.x, follower.z - walker.z) < 2.65;
    }, { x, z, pet }, { timeout: 2000 });
  } finally {
    await page.keyboard.up('KeyW');
  }
}

async function verifySpawn(page) {
  const { position, spawn } = await page.evaluate(() => {
    const { walker: { x, y, z }, oceanStar: { world } } = window.__seer;
    const { x: sx, y: sy, z: sz } = world.spawn;
    return { position: { x, y, z }, spawn: { x: sx, y: sy, z: sz } };
  });
  assert.ok(Math.hypot(position.x - spawn.x, position.y - spawn.y, position.z - spawn.z) < 0.05,
    'each scene should start at its own spawn');
  return position;
}

async function verifySceneSwitch(page, shotsDir) {
  await page.locator('#osMuteBtn').tap();
  await page.locator('#osQualityBtn').tap();
  await page.getByRole('button', { name: '高', exact: true }).tap();
  await page.getByRole('button', { name: '关闭画质设置', exact: true }).tap();
  await page.waitForFunction(() => window.__seer.quality.tier === 'high');
  const lead = await page.evaluate(() => {
    const { inventory } = window.__seer;
    const recruit = inventory.capturePet({
      species: 'beier', encounterId: 'ocean-star:beier:0', enemyLevel: 8, capsule: 'basic-capsule',
    }, () => 0.5, 1);
    if (!recruit || !inventory.equipPet(recruit.id) || !inventory.addItem('chip', 2, 1)) {
      throw new Error('Could not prepare the party and backpack for scene switching');
    }
    return recruit.id;
  });

  const readState = () => page.evaluate(() => {
    const { inventory, sfx, quality } = window.__seer;
    return {
      inventory: inventory.snapshot, muted: sfx.muted, tier: quality.tier,
      selectedTier: document.querySelector('#osQualityPanel [aria-pressed="true"]').dataset.quality,
    };
  });
  const snapshot = await readState();
  assert.equal(snapshot.selectedTier, 'high');
  assert.equal(snapshot.muted, true);
  const finishProbe = await page.evaluateHandle(() => {
    const { loadingScreen } = window.__seer;
    const keys = ['walker', 'robotView', 'controls', 'inventory', 'inventoryPanel', 'loadingScreen'];
    const runtime = keys.map((key) => window.__seer[key]);
    const shows = [];
    const enters = [];
    const ready = [];
    const transfers = [];
    const { oceanStar, post } = window.__seer;
    const companion = oceanStar.pets.group.getObjectByName('companion-beier');
    const relative = () => companion.position.clone().sub(oceanStar.heroPos);
    let lastOffset = relative();
    const render = post.render;
    post.render = function () {
      render.call(this);
      lastOffset = relative();
    };
    const onSceneChange = ({ detail: { id } }) => transfers.push({
      id, sameMesh: companion.parent === oceanStar.pets.group, step: relative().distanceTo(lastOffset),
    });
    window.addEventListener('ocean-star:scene-change', onSceneChange);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.oldValue === null) continue;
        shows.push({
          title: document.querySelector('#osLoadingTitle').textContent,
          suspended: window.__seer.controls.suspended,
        });
      }
    });
    observer.observe(loadingScreen.el, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
    const onReady = (event) => ready.push(event.detail.scene);
    const onAnimation = (event) => {
      if (event.animationName !== 'os-loading-reveal') return;
      enters.push(document.querySelector('#osLoadDetail').textContent);
    };
    window.addEventListener('ocean-star:ready', onReady);
    loadingScreen.el.addEventListener('animationstart', onAnimation);
    return () => {
      observer.disconnect();
      post.render = render;
      window.removeEventListener('ocean-star:scene-change', onSceneChange);
      window.removeEventListener('ocean-star:ready', onReady);
      loadingScreen.el.removeEventListener('animationstart', onAnimation);
      return { shows, enters, ready, transfers, sameRuntime: keys.every((key, i) => runtime[i] === window.__seer[key]) };
    };
  });

  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  async function shoot(name) {
    if (!shotsDir || !name) return;
    // Let the FPS display sample gameplay after the loading screen has closed.
    const warmedUpAt = await page.evaluate(() => performance.now() + 2000);
    await page.waitForFunction((time) => performance.now() >= time &&
      /^\d+ FPS$/.test(document.getElementById('osFps').textContent), warmedUpAt, readyTimeout);
    await page.screenshot({ path: path.join(shotsDir, `${name}-390x844.png`), scale: 'css', timeout: 60000 });
  }

  await shoot('01-shallow');
  await walkFrom(page, await verifySpawn(page));
  const trips = ['deep', shallowScene, 'deep', shallowScene, 'deep', shallowScene];
  const shots = ['02-deep', '03-return-shallow'];
  let current = shallowScene;
  for (const [i, scene] of trips.entries()) {
    await page.getByRole('button', { name: scenes[current].destination, exact: true }).tap();
    await verifySceneReady(page, scene);
    assert.equal(new URL(page.url()).searchParams.get('scene'), scene);
    assert.deepEqual(await readState(), snapshot, `player state after switch ${i + 1} to ${scene}`);
    await shoot(shots[i]);
    await walkFrom(page, await verifySpawn(page));
    current = scene;
  }

  const result = await finishProbe.evaluate((finish) => finish());
  await finishProbe.dispose();
  assert.equal(result.sameRuntime, true, 'switches must retain the same document and player session');
  assert.deepEqual(result.ready, trips);
  assert.deepEqual(result.shows, trips.map((scene) => ({ title: scenes[scene].title, suspended: true })));
  assert.deepEqual(result.enters, trips.map((scene) => `正在进入${scenes[scene].title}…`));
  assert.deepEqual(result.transfers.map(({ id }) => id), trips);
  for (const transfer of result.transfers) {
    assert.ok(transfer.sameMesh && transfer.step <= 1.5, JSON.stringify(transfer));
  }
  console.log('ok  A118 companion transfers', JSON.stringify(result.transfers));

  await page.locator('#osInventoryBtn').tap();
  const backpack = page.getByRole('dialog', { name: '精灵背包' });
  await backpack.waitFor();
  assert.equal(await backpack.locator(`[data-pet-instance="${lead}"][data-lead]`).isVisible(), true);
  await backpack.getByRole('tab', { name: '道具' }).tap();
  assert.equal(await backpack.locator('[data-item="chip"] .inventory-quantity:visible').textContent(), '×4');
  await backpack.getByRole('button', { name: '关闭背包' }).tap();
  await backpack.waitFor({ state: 'hidden' });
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
    await verifySceneAccess(browser, process.env.SEER_URL ?? server.resolvedUrls.local[0], sceneShotsDir);
    console.log('ok  A108 public deep links and three HUD round trips with loading, walking and retained player state');
    console.log('ok  A110 star map locks, dismissal, current location and travel in both directions');
  } finally {
    await browser?.close();
    await server?.close();
  }
}
