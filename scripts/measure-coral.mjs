// Build ab5275f and HEAD separately. Run once per build with the same output directory:
// node scripts/measure-coral.mjs before /tmp/a120-before
// node scripts/measure-coral.mjs after dist
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
    const positions = b.matrices.map(({ elements: m }) => m.slice(12, 15).join(','));
    return { name, ids, positions, triangles, visible: passes.main.levels.map(l => l.members.length) };
  });
  const total = o.world.placements.filter(p => p.kind === 'small-coral').length;
  return { total, mapped: mapped.size, rows };
}

// Isolate each real batch after its last photograph, moving a test camera
// through both error thresholds and the one-pixel visibility dead band.
function checkLods() {
  const { oceanStar: o, camera } = window.__seer;
  const result = {};
  for (const b of (o.activeDeep ?? o).lodBatches) {
    if (!/^(small-coral-|deep-(pink|purple)-coral-clusters|far-horizon-corals)/.test(b.mesh.name)) continue;
    const mesh = b.mesh, g = mesh.geometry;
    if (!g.attributes.coralSurface || mesh.material.transparent || mesh.material.gradientMap.image.width !== 64)
      throw Error('Missing coral surface in ' + mesh.name);
    const edges = new Map();
    for (let i = 0; i < g.index.count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = g.index.getX(i + j), c = g.index.getX(i + (j + 1) % 3);
        const key = Math.min(a, c) + '/' + Math.max(a, c);
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    if ([...edges.values()].some(n => n !== 2)) throw Error('Open edge in ' + mesh.name);
    const bounds = b.bounds[0];
    const centre = bounds.getCenter(camera.position.clone());
    const probe = camera.clone();
    probe.aspect = 1;
    probe.fov = 60;
    probe.position.copy(centre);
    probe.position.z += 20;
    probe.lookAt(centre);
    probe.updateProjectionMatrix();
    probe.updateMatrixWorld();
    const view = new o.mainInstanceView.constructor();
    view.intersectsBox = box => box.containsBox(bounds);
    const samples = [
      200, 143, 100, 72, 50, 36, 24, 16, 10, 6.1, 5.9, 6.1, 6.9,
      7.1, 9, 11, 13, 15, 17, 20, 25, 30, 35, 40, 45, 50, 60, 75, 100, 120, 200,
    ];
    const levels = samples.map(px => {
      const side = 40 * px / (bounds.max.y - bounds.min.y) / probe.projectionMatrix.elements[5];
      view.set(probe, side, side);
      if (Math.abs(view.projectedHeight(bounds) - px) > 0.001) throw Error('Projection changed');
      b.select('main', view, probe.position, probe.position, 1);
      const active = b.audit().passes.main.levels.map(l => l.members.includes(0));
      if (active.filter(Boolean).length > 1) throw Error('Double submission in ' + mesh.name);
      return active.indexOf(true);
    });
    result[mesh.name] = { samples, levels };
  }
  return result;
}

async function capture(page, view) {
  const frame = await page.evaluate(({ id, anchor, distance, angle, route }) => {
    const { oceanStar: o, post, cam } = window.__seer;
    if (route) {
      const [x, z, tx, tz] = route;
      o.resetToSpawn(cam);
      o.teleportTo(x, z, Math.PI + Math.atan2(tx - x, z - tz), cam);
    } else if (id === 'feedback') {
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
  return page.evaluate((play) => {
    const { oceanStar: o, post, camera, cam } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    post.setRenderScale(1);
    // Reset the free-play camera after the animated viewport change to
    // prevent the 0.005 degree FOV dead band retaining a different last step.
    if (play) {
      o.resetToSpawn(cam);
      const [x, z, tx, tz] = play;
      o.teleportTo(x, z, Math.PI + Math.atan2(tx - x, z - tz), cam);
      camera.fov = 40;
    }
    for (let i = 0; i < 4; i++) o.update(1.6, 0, camera, idle, cam);
    o.renderWaterReflection();
    post.render();
    const { calls, triangles } = post.getSceneRenderInfo();
    return { calls, triangles, camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
      image: post.renderer.domElement.toDataURL('image/jpeg', 0.97).split(',')[1] };
  }, view.route);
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
      ...(deep ? [] : [
        { id: 'sponge', anchor: 'small-coral-311', distance: 1.9, angle: -0.95 },
        { id: 'brain', anchor: 'small-coral-304', distance: 1.7, angle: -1.55 },
        { id: 'tree', anchor: 'small-coral-305', distance: 2.0, angle: 1.1 },
      ]),
    ];
    // Keep a playable portrait view in both scenes, at the regional gate's
    // coral forest and broken-column waypoints.
    views.push({ id: 'play', route: deep ? [-3.5, -26.3, -7.1, -26.45] : [-4.2, -8.6, -6, -15] });
    if (deep) views.push({ id: 'feedback' });
    const data = report[scene] = { views: {} };
    for (const view of views) {
      if (view.id === 'play') await page.setViewportSize({ width: 390, height: 844 });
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
    if (phase === 'after') data.lod = await page.evaluate(checkLods);
    await page.close();
  }
  writeFileSync(resolve(out, phase + '.json'), JSON.stringify(report, null, 2) + '\n');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}

if (phase === 'after') {
  const before = JSON.parse(readFileSync(resolve(out, 'before.json'), 'utf8'));
  const deltas = {};
  for (const [scene, data] of Object.entries(report)) {
    const old = before[scene];
    assert.equal(data.total, old.total);
    const budget = (batches) => batches.reduce((sum, b) => sum + b.ids.length * b.triangles[0], 0);
    const lod0Delta = budget(data.batches) - budget(old.batches);
    assert.ok(lod0Delta <= 60000);
    assert.equal(data.batches.length, old.batches.length);
    for (const [i, { name, ids, triangles }] of data.batches.entries()) {
      assert.equal(name, old.batches[i].name);
      assert.deepEqual(ids, old.batches[i].ids);
      assert.deepEqual(data.batches[i].positions, old.batches[i].positions);
      assert.notEqual(triangles[0], old.batches[i].triangles[0]);
      assert.ok(triangles[0] > triangles[1] && triangles[1] > triangles[2]);
      const { levels } = data.lod[name];
      assert.deepEqual([...new Set(levels)], [0, 1, 2, -1], name);
      assert.deepEqual(levels.slice(9, 14), [2, -1, -1, -1, 2], name);
      assert.deepEqual([...new Set(levels.slice(13))], [2, 1, 0], name);
    }
    const views = {};
    for (const [id, view] of Object.entries(data.views)) {
      const original = old.views[id];
      assert.deepEqual(view.camera, original.camera);
      const calls = view.calls - original.calls;
      const triangles = view.triangles - original.triangles;
      assert.ok(calls <= 6 && triangles <= 60000, scene + '-' + id);
      views[id] = { calls, triangles };
    }
    deltas[scene] = { placements: data.total, lod0Delta, views };
  }
  writeFileSync(resolve(out, 'deltas.json'), JSON.stringify(deltas, null, 2) + '\n');
}
