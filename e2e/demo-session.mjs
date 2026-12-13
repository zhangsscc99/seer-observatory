import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { tapDeepSample } from './deep-pickups.mjs';

const readyTimeout = { timeout: 120000 };
const starterStock = {
  potion: 3, chip: 2, 'small-potion': 4, 'full-potion': 2,
  'basic-capsule': 8, 'advanced-capsule': 4, 'high-capsule': 2, 'super-capsule': 1, 'ultimate-capsule': 1,
};
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function readScene() {
  const { oceanStar, camera, scene } = window.__seer;
  const matrix = camera.matrixWorld.clone();
  const instances = (mesh) => Array.from({ length: mesh?.visible ? mesh.count : 0 }, (_, index) => {
    mesh.getMatrixAt(index, matrix);
    return matrix.toArray();
  });
  const wild = scene === 'ocean-star' ? instances(oceanStar.pets.group.getObjectByName('beier'))
    : oceanStar.pets.wild.map(({ motion: { home } }) => matrix.makeTranslation(home.x, home.y, home.z).toArray());
  const pickups = oceanStar.deepPickups?.sites.filter(({ group }) => group.visible)
    .map(({ id, group }) => ({ id, pose: group.matrix.toArray() })) ?? [];
  const { placements, ecology } = oceanStar.world;
  const vegetation = placements.filter(({ role }) => role === 'deco').map(({ id, pos, rotY, scale }) => [id, pos, rotY, scale]);
  if (scene === 'deep') {
    // Combine the rendered main-pass batches so the hash is independent of LOD assignment.
    const kelp = 'deep-seaweed-green-instances';
    oceanStar.group.traverseVisible((object) => {
      if (object.name === kelp || object.name.startsWith(`${kelp}-main-lod`)) vegetation.push(...instances(object));
    });
    vegetation.sort();
  }
  return { camera: window.__demoEntryCamera, wild, pickups, vegetation, seagrass: ecology.seagrassBands };
}

function fingerprint({ camera, wild, pickups, vegetation, seagrass }) {
  return {
    camera, wildCount: wild.length, pickupCount: pickups.length,
    coordinates: hash(wild.map((matrix) => matrix.slice(12, 15))),
    entities: hash({ wild, pickups, vegetation, seagrass }),
  };
}

async function readSession(page) {
  return page.evaluate(() => {
    const { inventory, sfx, quality, battle } = window.__seer;
    return {
      inventory: inventory.snapshot,
      codex: [...document.querySelectorAll('[data-codex-pet]')].map((entry) => entry.dataset.codexPet),
      codexProgress: [...document.querySelectorAll('[data-codex-victories], .inventory-codex-scans')]
        .filter((entry) => !entry.hidden).length,
      codexCounts: [...document.querySelectorAll('[data-codex-captures]')].map((entry) => entry.textContent),
      stored: Object.fromEntries(Object.entries(localStorage)),
      tier: quality.tier,
      muted: sfx.muted,
      battle: battle.inspect(),
    };
  });
}

function verifyStarter({ inventory, codex, codexProgress, codexCounts, stored, tier, muted, battle }, preferences) {
  assert.deepEqual(Object.fromEntries([...inventory.items, ...inventory.battleItems].map(({ id, quantity }) => [id, quantity])), starterStock);
  assert.deepEqual(inventory.pets.map(({ id, species }) => [id, species]), [['starter-yanhuohou', 'yanhuohou'], ['starter-beier', 'beier']]);
  assert.equal(inventory.equippedPet, 'starter-yanhuohou');
  assert.deepEqual(inventory.scans, []);
  assert.deepEqual(inventory.captures, []);
  assert.deepEqual(codex, ['yanhuohou', 'beier']);
  assert.equal(codexProgress, 0);
  assert.deepEqual(codexCounts, ['已捕获 0 只', '已捕获 0 只']);
  assert.equal(battle, null);
  assert.deepEqual(stored, preferences);
  assert.equal(tier, 'medium');
  assert.equal(muted, preferences['oceanstar.muted'] === '1');
}

const waitReady = (page, scene) => page.waitForFunction(
  (id) => window.__seer?.isReady && window.__seer.scene === id, scene, readyTimeout,
);

async function switchScene(page, scene) {
  await page.evaluate(() => window.__seer.switchScene());
  await waitReady(page, scene);
}

async function collectSamples(page, pickups) {
  for (const { id } of pickups) {
    await tapDeepSample(page, id);
    await page.waitForFunction((sample) => {
      const { inventory, oceanStar } = window.__seer;
      return inventory.snapshot.scans.includes(sample) &&
        !oceanStar.deepPickups.sites.find(({ id }) => id === sample).group.visible;
    }, id);
  }
  const ids = pickups.map(({ id }) => id);
  const items = await page.evaluate((ids) => window.__seer.inventory.snapshot.items
    .filter(({ id }) => ids.includes(id)).map(({ id, quantity }) => [id, quantity]), ids);
  assert.deepEqual(items, ids.map((id) => [id, 1]));
}

export async function verifyDemoSession(browser, url, shotsDir) {
  const debugUrl = new URL(url);
  debugUrl.searchParams.set('dev', '1');
  const legacyInventory = JSON.stringify({
    pets: [{ id: 'beier', level: 22, xp: 80, xpNext: 300 }], equippedPet: 'beier', items: [], battleItems: [],
    scans: ['coral-forest'], captures: [{ pet: 'beier', encounterId: 'ocean-star:beier:0', outcome: 'captured' }],
  });
  const preferences = { 'seer.quality': 'medium', 'oceanstar.volume': '0.6', 'oceanstar.muted': '1', 'other-app.setting': 'keep' };
  const { 'oceanstar.muted': mute, ...stored } = preferences;
  const legacy = {
    ...stored, 'seer.muted': mute, 'seer.archive': '{}', 'seer.target': 'binary',
    'oceanstar.inventory.v1': '{malformed', 'oceanstar.inventory.v2': legacyInventory,
    'oceanstar.inventory.v3': legacyInventory, 'oceanstar.inventory.v4': legacyInventory,
    'oceanstar.pickups': '[0,1]', 'oceanstar.pets': '{}', 'oceanstar.codex': '{}', 'oceanstar.battle': '{}',
  };
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const shoot = (page, name) => shotsDir && page.screenshot({
    path: path.join(shotsDir, `${name}-390x844.png`), scale: 'css', animations: 'disabled', timeout: 60000,
  });

  const visit = async (localStorage) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2,
      storageState: { cookies: [], origins: [{ origin: new URL(url).origin, localStorage }] },
    });
    try {
      await context.addInitScript(() => window.addEventListener('ocean-star:ready', () => {
        const { camera } = window.__seer;
        window.__demoEntryCamera = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements]
          .map((value) => Math.round(value * 1e6) / 1e6);
      }));
      const page = await context.newPage();
      await page.goto(debugUrl.href, { waitUntil: 'commit' });
      await waitReady(page, 'ocean-star');
      return { context, page };
    } catch (error) {
      await context.close();
      throw error;
    }
  };

  const visitor = await visit(Object.entries(legacy).map(([name, value]) => ({ name, value })));
  let shallow;
  let deep;
  let inventory;
  let storageKeys;
  try {
    const { page } = visitor;
    const entry = await readSession(page);
    verifyStarter(entry, preferences);
    inventory = entry.inventory;
    storageKeys = Object.keys(entry.stored).sort();
    const layout = await page.evaluate(readScene);
    shallow = fingerprint(layout);
    assert.equal(shallow.wildCount, 12);
    assert.ok(layout.vegetation.length > 150 && shallow.camera.length === 32);
    await shoot(page, '01-entry');
    await page.locator('#osInventoryBtn').tap();
    await page.getByRole('tab', { name: '道具' }).tap();
    const bag = page.getByRole('tabpanel', { name: '道具' });
    assert.deepEqual(await bag.locator('.inventory-quantity').allTextContents(), ['×3', '×2', '×2']);
    await shoot(page, '02-starter-inventory');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__seer.controls.suspended);
    assert.deepEqual(fingerprint(await page.evaluate(readScene)), shallow, 'waiting at spawn must hold the seeded wild poses');

    await page.evaluate(() => {
      const { inventory } = window.__seer;
      inventory.removeItem('potion', 3);
      inventory.removeItem('basic-capsule', 8);
      inventory.equipPet('starter-beier');
      inventory.recordScan('coral-forest');
    });
    await switchScene(page, 'deep');
    const deepLayout = await page.evaluate(readScene);
    deep = fingerprint(deepLayout);
    assert.ok(deep.wildCount >= 6);
    assert.equal(deep.pickupCount, 3);
    await collectSamples(page, deepLayout.pickups);
    await switchScene(page, 'ocean-star');
    assert.deepEqual((await readSession(page)).stored, preferences);

    for (let refresh = 1; refresh <= 2; refresh++) {
      await page.reload({ waitUntil: 'commit' });
      await waitReady(page, 'ocean-star');
      const fresh = await readSession(page);
      verifyStarter(fresh, preferences);
      assert.deepEqual(fresh.inventory, inventory);
      assert.deepEqual(fingerprint(await page.evaluate(readScene)), shallow, `world changed on refresh ${refresh}`);
    }
    await shoot(page, '03-after-refresh');
    await switchScene(page, 'deep');
    assert.deepEqual(fingerprint(await page.evaluate(readScene)), deep, 'all deep pickups must return at their original poses');
  } finally {
    await visitor.context.close();
  }

  const secondVisitor = await visit([]);
  try {
    const { page } = secondVisitor;
    const fresh = await readSession(page);
    verifyStarter(fresh, {});
    assert.deepEqual(fresh.inventory, inventory);
    assert.deepEqual(fingerprint(await page.evaluate(readScene)), shallow, 'same-view entity hash differs between isolated visitors');
    await switchScene(page, 'deep');
    assert.deepEqual(fingerprint(await page.evaluate(readScene)), deep);
  } finally {
    await secondVisitor.context.close();
  }
  return { shallow, deep, storageKeys };
}
