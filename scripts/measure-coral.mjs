// Build ab5275f and HEAD separately. Run once per build with the same output directory:
// node scripts/measure-coral.mjs before /tmp/a120-before
// node scripts/measure-coral.mjs after dist
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';

const [phase, outDir] = process.argv.slice(2);
assert.ok(['before', 'after'].includes(phase) && outDir);
const out = resolve('docs/reference/oceanstar/shots/a120');
mkdirSync(out, { recursive: true });
const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
const args = process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ args: [...args, '--no-sandbox'] });
const errors = [];
const report = {};
function inspect() {
  const { oceanStar: o } = window.__seer;
  const batches = (o.activeDeep ?? o).lodBatches.filter(b => /^(small-coral-|deep-(pink|purple)-coral-clusters|far-horizon-corals)/.test(b.mesh.name));
  const mapped = new Set();
  const rows = batches.map(b => {
    const { name, triangles, passes } = b.audit();
    const ids = b.matrices.map(({ elements: m }) => {
      const p = o.world.placements.find(p => p.kind === 'small-coral' &&
        Math.fround(p.pos.x) === m[12] && Math.fround(p.pos.z) === m[14]);
      if (p) mapped.add(p.id);
      return p?.id ?? [m[12], m[14]];
    });
    return { name, ids, triangles, visible: passes.main.levels.map(l => l.members.length) };
  });
  const total = o.world.placements.filter(p => p.kind === 'small-coral').length;
  return { total, mapped: mapped.size, rows };
}

async function capture(page, view) {
  const frame = await page.evaluate(({ id, anchor, distance, angle }) => {
    const { oceanStar: o, post, cam } = window.__seer;
    if (id === 'feedback') {
      // Same phone camera fit as A119.
      o.teleportTo(0.03, 14.23, Math.PI, cam);
      o.setCamera([3.98, -12.54, 20.72], [-1.213, -14.94, 12.177], 35, true);
    } else {
      const { pos: { x, y, z }, scale } = o.world.placements.find(p => p.id === anchor);
      const arm = distance * scale.x;
      const h = y + 0.29 * scale.y;
      o.setCamera([x + arm * Math.sin(angle), h + arm * 0.36, z + arm * Math.cos(angle)], [x, h, z], 40, false);
    }
    post.setRenderScale(1);
    return window.__frames;
  }, view);
  await page.waitForFunction(f => {
    const status = window.__seer.oceanStar.getStreamingStatus();
    return window.__frames > f + 24 && !status.activeFade && status.resources.every(r => !r.inFlight);
  }, frame, { timeout: 90000 });
  return page.evaluate(() => {
    const { oceanStar: o, post, camera, cam } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    post.setRenderScale(1);
    for (let i = 0; i < 4; i++) o.update(1.6, 0, camera, idle, cam);
    o.renderWaterReflection();
    post.render();
    const { calls, triangles } = post.getSceneRenderInfo();
    return { calls, triangles, camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
      image: post.renderer.domElement.toDataURL('image/jpeg', 0.97).split(',')[1] };
  });
}

try {
  for (const scene of ['shallow', 'deep']) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const deep = scene === 'deep';
    await page.goto(server.resolvedUrls.local[0] + '?quality=high&scene=' + (deep ? 'deep' : 'ocean-star'), { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, null, { timeout: 90000 });
    const views = [
      ...[['near', 2.1], ['mid', 6.2], ['far', 18]].map(([id, distance]) => ({
        id, distance, anchor: deep ? 'entrance-shelf:101' : 'small-coral-313', angle: deep ? 1.14 : -0.52,
      })),
      ...deep ? [{ id: 'feedback' }] : [
        { id: 'sponge', anchor: 'small-coral-311', distance: 1.9, angle: -0.95 },
        { id: 'brain', anchor: 'small-coral-304', distance: 1.7, angle: -1.55 },
        { id: 'tree', anchor: 'small-coral-305', distance: 2.0, angle: 1.1 },
      ],
    ];
    const data = report[scene] = { views: {} };
    for (const view of views) {
      if (view.id === 'feedback') await page.setViewportSize({ width: 574, height: 1242 });
      const { image, ...metrics } = await capture(page, view);
      const { rows, total, mapped } = await page.evaluate(inspect);
      assert.equal(total, mapped);
      data.total = total;
      data.batches ??= rows.map(({ visible, ...batch }) => batch);
      data.views[view.id] = { ...metrics, visible: rows.map(r => r.visible) };
      const path = resolve(out, [scene, view.id, phase].join('-') + '.jpg');
      writeFileSync(path, Buffer.from(image, 'base64'));
      console.log(phase, scene, view.id, metrics.calls, metrics.triangles);
    }
    await page.close();
  }
  writeFileSync(resolve(out, phase + '.json'), JSON.stringify(report, null, 2) + '\n');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
