// Run against a production build with node e2e/ocean-star-deep.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(process.env.SEER_DEEP_E2E_OUT ?? resolve(root, 'docs/reference/oceanstar/shots/a68'));
const expectedDirections = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const launchArgs = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];

async function waitFrames(page, frames) {
  const start = await page.evaluate(() => window.__frames);
  await page.waitForFunction((target) => window.__frames >= target, start + frames, { timeout: 60000 });
}

async function tapSample(page, id, near) {
  await page.evaluate(({ id, near }) => {
    const { oceanStar, cam } = window.__seer;
    const { group: { position: { x, y, z } } } = oceanStar.deepPickups.sites.find((site) => site.id === id);
    if (near) oceanStar.teleportTo(x, z + 1.2);
    else oceanStar.resetToSpawn(cam);
    oceanStar.setCamera([x + 0.75, y + 2.1, z + 4.2], [x, y + 0.52, z], 51, false);
  }, { id, near });
  await waitFrames(page, 3);
  const point = await page.evaluate((id) => {
    const { camera, oceanStar } = window.__seer;
    const { group } = oceanStar.deepPickups.sites.find((site) => site.id === id);
    const point = group.position.clone();
    point.y += 0.52;
    point.project(camera);
    const rect = document.getElementById('game').getBoundingClientRect();
    return [rect.left + (point.x + 1) * rect.width * 0.5, rect.top + (1 - point.y) * rect.height * 0.5];
  }, id);
  await page.touchscreen.tap(...point);
}

async function verifySamples(page) {
  const ids = ['canyon-shard', 'luminous-spore', 'abyssal-gold'];
  const pickupIds = await page.evaluate(() => window.__seer.oceanStar.deepPickups.sites.map(({ id }) => id));
  assert.deepEqual(pickupIds, ids);
  await tapSample(page, ids[0], false);
  await page.getByText('靠近后拾取', { exact: true }).waitFor({ state: 'visible' });
  assert.deepEqual(await page.evaluate(() => window.__seer.inventory.snapshot.scans), []);
  for (const id of ids) {
    await tapSample(page, id, true);
    await page.waitForFunction((id) => window.__seer.inventory.snapshot.scans.includes(id), id, { timeout: 5000 });
    await tapSample(page, id, true);
  }
  const collected = await page.evaluate(() => {
    const { inventory, oceanStar, battle } = window.__seer;
    const { items, scans } = inventory.snapshot;
    return {
      stacks: items.filter(({ id }) => scans.includes(id)).map(({ id, quantity }) => [id, quantity]),
      visible: oceanStar.deepPickups.sites.filter(({ group }) => group.visible).length,
      battle: battle.active,
    };
  });
  assert.deepEqual(collected, { stacks: ids.map((id) => [id, 1]), visible: 0, battle: false });
  await page.locator('#osInventoryBtn').tap();
  const bag = page.getByRole('dialog', { name: '精灵背包' });
  await bag.getByRole('tab', { name: '道具' }).tap();
  for (const id of ids) await bag.locator(`[data-item="${id}"]`).waitFor({ state: 'visible' });
  await bag.getByRole('button', { name: '图鉴', exact: true }).tap();
  for (const name of ['潮光晶片', '幽光菌孢', '裂隙金晶']) {
    await bag.locator('.inventory-codex-scans').getByText(name, { exact: true }).waitFor({ state: 'visible' });
  }
  await bag.getByRole('button', { name: '关闭背包' }).tap();
  const remaining = await page.evaluate(async () => {
    const { oceanStar } = window.__seer;
    await oceanStar.switchScene('ocean-star');
    await oceanStar.switchScene('deep');
    return oceanStar.deepPickups.sites.filter(({ group }) => group.visible).length;
  });
  assert.equal(remaining, 0, 'collection must survive a scene round trip');
}

async function preview() {
  if (process.env.SEER_URL) return { url: process.env.SEER_URL };
  assert.ok(existsSync(resolve(root, 'dist/index.html')), 'run npm run build first');
  const port = 3800 + Math.floor(Math.random() * 90);
  const server = spawn(process.execPath, [resolve(root, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), SEER_DIST: resolve(root, 'dist') },
    stdio: 'ignore',
  });
  process.on('exit', () => server.kill());
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const health = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (health?.ok) return { url: `${base}/seer/`, server };
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error('Deep water preview did not start');
}

const { url, server } = await preview();
const target = new URL(url);
target.searchParams.set('quality', 'high');
const browser = await chromium.launch({ headless: true, args: launchArgs }).catch((error) => {
  if (!String(error).includes("Executable doesn't exist")) throw error;
  return chromium.launch({ headless: true, channel: 'chrome', args: launchArgs });
});
const errors = [];

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && /WebGLProgram|GL_INVALID/.test(message.text())) errors.push(message.text());
  });
  await page.goto(target.href, { waitUntil: 'commit', timeout: 25000 });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  await waitFrames(page, 5);

  const start = await page.evaluate(async () => {
    const { oceanStar, info } = window.__seer;
    const shallow = info();
    const ids = Object.keys(oceanStar.scenes);
    const before = oceanStar.sceneId;
    const initialHref = location.href;
    const events = [];
    window.addEventListener('ocean-star:scene-change', ({ detail }) => events.push(detail));
    const switched = await oceanStar.switchScene('deep');
    return { shallow, ids, before, switched, events, samePage: location.href === initialHref };
  });
  assert.deepEqual(start.ids, ['ocean-star', 'deep']);
  assert.equal(start.before, 'ocean-star');
  assert.equal(start.switched, 'deep');
  assert.deepEqual(start.events, [{ id: 'deep', previousId: 'ocean-star' }]);
  assert.ok(start.samePage);
  await waitFrames(page, 5);

  const deep = await page.evaluate(() => {
    const { oceanStar, walker, robotView } = window.__seer;
    const { x, y, z, grounded } = walker;
    const root = oceanStar.group.getObjectByName('deep-water');
    return {
      id: oceanStar.sceneId,
      report: oceanStar.getDeepWaterReport(),
      firstFrame: oceanStar.getStreamingStatus().firstFrame,
      manifest: oceanStar.getStreamingManifest(),
      lods: oceanStar.getInstanceLodReport().batches.map(({ name, triangles, textures }) => ({ name, triangles, textures })),
      actor: { x, y, z, grounded, shown: robotView.group.visible },
      terrainShown: root.visible,
      shallowShown: oceanStar.group.getObjectByName('coral-shoal').visible,
      rune: root.getObjectByName('deep-obelisk-rune')?.userData.rune.emissionColor,
      goldClusters: root.getObjectByName('deep-gold-crystals')?.isInstancedMesh,
      wildSpecies: root.getObjectByName('deep-wildlife')?.children.length,
      beier: Boolean(root.getObjectByName('beier')),
    };
  });
  assert.equal(deep.id, 'deep');
  assert.ok(deep.actor.grounded && deep.actor.shown && deep.terrainShown && !deep.shallowShown);
  assert.deepEqual([deep.actor.x, deep.actor.y, deep.actor.z], [deep.report.spawn.x, deep.report.spawn.y, deep.report.spawn.z]);
  assert.ok(deep.firstFrame.ready && deep.firstFrame.realGeometrySlots > 0);
  assert.equal(deep.report.terrainLayers, 4);
  assert.deepEqual(deep.report.horizon.map(({ direction }) => direction), expectedDirections);
  assert.ok(deep.report.horizon.every(({ object, distanceM }) => object && distanceM > 0),
    JSON.stringify(deep.report.horizon));
  assert.ok(deep.rune && deep.goldClusters);
  assert.equal(deep.wildSpecies, 0);
  assert.equal(deep.beier, false);
  const chunks = deep.manifest.filter(({ kind }) => kind === 'terrain');
  assert.equal(chunks.length, 25);
  assert.ok(chunks.every(({ collision, levels }) =>
    collision === 'heightfield' && [0, 1, 2].every((lod) => levels.some((level) => level.lod === lod))));
  const reefLods = deep.lods.filter(({ textures }) => textures.includes('map'));
  assert.ok(reefLods.length >= 4 && reefLods.every(({ triangles }) =>
    triangles.length === 3 && triangles[2] < triangles[0]));
  const ratio = deep.report.renderInfo.triangles / start.shallow.triangles;
  assert.ok(ratio <= 1.2, `deep water triangle ratio ${ratio.toFixed(3)} exceeds 1.2`);
  console.log(`A68 spawn at 1280×720 high • shallow ${start.shallow.triangles} tris / ${start.shallow.calls} draw calls • deep ${deep.report.renderInfo.triangles} tris / ${deep.report.renderInfo.calls} draw calls • ${(ratio * 100).toFixed(1)}%`);
  console.log('A68 eight horizon rays', deep.report.horizon.map(({ direction, object, distanceM }) =>
    `${direction} ${distanceM.toFixed(1)}m ${object}`).join(' | '));

  await page.keyboard.down('w');
  try {
    await page.waitForFunction((z) => window.__seer.walker.z < z - 3, deep.actor.z, { timeout: 15000 });
  } finally {
    await page.keyboard.up('w');
  }
  for (const tier of ['low', 'medium', 'high']) {
    assert.equal(await page.evaluate(async (level) => (await window.__seer.setQuality(level)).tier, tier), tier);
  }
  assert.deepEqual(await page.evaluate(async () => {
    const { oceanStar } = window.__seer;
    return Promise.all([oceanStar.switchScene('ocean-star'), oceanStar.switchScene('deep')]);
  }), ['ocean-star', 'deep']);

  mkdirSync(output, { recursive: true });
  for (const [orientation, width, height] of [['landscape', 1280, 720], ['portrait', 390, 844]]) {
    await page.setViewportSize({ width, height });
    await waitFrames(page, 2);
    await page.evaluate((name) => {
      const { oceanStar } = window.__seer;
      const terrain = oceanStar.scenes.deep.terrain;
      const view = terrain.views[name];
      oceanStar.teleportTo(...terrain.captureHeroXZ);
      oceanStar.setCamera(view.from, view.to, view.fov, true);
    }, orientation);
    await waitFrames(page, 6);
    await page.screenshot({
      path: resolve(output, `deep-water-${orientation}-${width}x${height}.png`),
      style: '#ocean-star-hud { visibility: hidden !important; }',
      timeout: 120000,
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await verifySamples(page);
  console.log('A82 DEEP WATER SAMPLES OK (touch, reach, backpack, codex, scene round trip, empty wildlife)');
  const back = await page.evaluate(async () => {
    const { oceanStar, walker } = window.__seer;
    await oceanStar.switchScene('ocean-star');
    return { id: oceanStar.sceneId, z: walker.z, spawnZ: oceanStar.world.spawn.z };
  });
  assert.equal(back.id, 'ocean-star');
  assert.equal(back.z, back.spawnZ);
  assert.deepEqual(errors, []);
  console.log('A68 DEEP WATER OK');
} finally {
  await browser.close();
  server?.kill();
}
