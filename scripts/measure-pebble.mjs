// Run after npm run build, with SEER_BEFORE_DIST pointing at the 5edb680 build.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';

const out = resolve(process.env.SEER_PEBBLE_OUT ?? 'docs/reference/oceanstar/shots/a119/coverage');
mkdirSync(out, { recursive: true });
assert.ok(process.env.SEER_BEFORE_DIST, 'Missing SEER_BEFORE_DIST');
const views = [
  // The original is a phone screenshot without camera metadata. Fit the left
  // gold cluster, pink coral, pickup diamond and two shells to the game image.
  { id: 'feedback', from: [3.98, -12.54, 20.72], to: [-1.213, -14.94, 12.177], fov: 35, block: true },
  { id: 'near', anchor: 'entrance-shelf:123', arm: [0.17, 0.49, 0.86] },
  { id: 'mid', anchor: 'canyon-shelves:201', arm: [0.35, 0.95, 1.7] },
  { id: 'far', anchor: 'entrance-shelf:1', arm: [6.2, 2.15, 3.4], block: true },
  { id: 'limestone', anchor: 'entrance-shelf:1', arm: [4, 1.55, 1.2], block: true },
  { id: 'deep', anchor: 'canyon-shelves:201', arm: [0.17, 0.49, 0.86] },
  { id: 'shallow', anchor: 'pebble-474', arm: [0.17, 0.49, 0.86] },
];

function audit() {
  const { oceanStar: o } = window.__seer;
  const batches = (o.activeDeep ?? o).lodBatches.filter((b) => /^(coastal-pebbles|boulder-(grey|fg|limestone))/.test(b.mesh.name));
  const instances = new Map();
  // InstanceMatrix stores Float32. Project the double-precision layout to
  // that representation before testing equality, including boundary values.
  const key = (x, z) => [Math.fround(x), Math.fround(z)].join(',');
  for (const batch of batches) {
    for (const { elements: m } of batch.matrices) {
      const xz = key(m[12], m[14]);
      if (instances.has(xz)) throw new Error('Duplicate stone ' + xz);
      instances.set(xz, batch.mesh.name);
    }
  }
  const anchors = o.world.placements.filter((p) => p.tier !== 'far' && (p.kind === 'pebble' ||
    (o.world.id === 'deep' && p.kind === 'boulder-grey' && (p.tier === 'near' || Math.max(p.scale.x, p.scale.z) <= 1.5))));
  const mapped = anchors.map(({ id, pos }) => [id, key(pos.x, pos.z), instances.get(key(pos.x, pos.z))]);
  const lod0 = batches.reduce((sum, b) => sum + b.totalCount * b.mesh.geometry.index.count / 3, 0);
  const shadows = (o.activeDeep?.contactShadows ?? o.contactShadowResult).radialCount;
  const profiles = Object.fromEntries(batches.map(({ mesh, material }) =>
    [mesh.name, { faces: mesh.geometry.index.count / 3, wetGravel: material.customProgramCacheKey().includes('-gravel') }]));
  return { mapped, profiles, lod0WithRadialContacts: lod0 + 2 * shadows, emissive: o.mats.pebble.emissive.getHex() };
}

async function capture(page, view) {
  const phone = view.id === 'feedback';
  await page.setViewportSize(phone ? { width: 574, height: 1242 } : { width: 1280, height: 720 });
  const start = await page.evaluate((view) => {
    const { oceanStar: o, cam, post } = window.__seer;
    if (view.anchor) {
      const { x, y, z } = o.world.placements.find((p) => p.id === view.anchor).pos;
      const [dx, dy, dz] = view.arm;
      o.setCamera([x + dx, y + dy, z + dz], [x, y + (view.block ? 0.32 : 0.055), z], 42, false);
    } else {
      o.teleportTo(0.03, 14.23, Math.PI, cam);
      o.setCamera(view.from, view.to, view.fov, true);
    }
    post.setRenderScale(1);
    return window.__frames;
  }, view);
  await page.waitForFunction((f) => {
    const status = window.__seer.oceanStar.getStreamingStatus();
    return window.__frames > f + 24 && !status.activeFade && status.resources.every((r) => !r.inFlight);
  }, start, { timeout: 90000 });

  return page.evaluate(({ block, id }) => {
    const { oceanStar: o, post, camera, cam } = window.__seer;
    const idle = { suspended: true, moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    post.setRenderScale(1);
    for (let i = 0; i < 4; i++) o.update(1.6, 0, camera, idle, cam);
    o.renderWaterReflection();
    post.render();
    const stats = post.getSceneRenderInfo();
    const gl = post.renderer.getContext();
    const { width, height } = post.renderer.domElement;
    const read = () => {
      const data = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return data;
    };
    const original = read();
    const png = post.renderer.domElement.toDataURL().split(',')[1];
    const meshes = [], terrain = [];
    let beier = 0;
    o.group.traverseVisible((m) => {
      if (!m.isMesh) return;
      if (/(^|-)beier$/.test(m.name)) beier += m.count ?? 1;
      if (m.parent.name.endsWith('-chunked-terrain')) terrain.push(m);
      if (block ? /^boulder-(fg|limestone)-v1/.test(m.name) : m.name.startsWith('coastal-pebbles-')) meshes.push(m);
    });

    // White/black ID passes leave occluders intact. All luminance samples
    // come from the unmodified, post-processed frame above.
    const Basic = o.group.getObjectByName('RadialContactShadows').material.constructor;
    function mask(list) {
      const material = new Basic({ fog: false });
      const saved = list.map((mesh) => mesh.material);
      for (const mesh of list) mesh.material = material;
      post.render();
      const white = read();
      material.color.set(0);
      post.render();
      const black = read();
      list.forEach((mesh, i) => { mesh.material = saved[i]; });
      material.dispose();
      return (i) => white[i + 1] - black[i + 1] > 110;
    }
    const onStone = mask(meshes), onSand = mask(terrain);
    const stone = [], sand = [];
    const luma = (i) => Math.round(0.299 * original[i] + 0.587 * original[i + 1] + 0.114 * original[i + 2]);
    const distance = new Uint16Array(width * height).fill(4096);
    for (let j = 0; j < distance.length; j++) {
      const x = j % width, y = height - 1 - Math.floor(j / width);
      if (id === 'feedback' && (x > 115 || y < 435 || y > 590)) continue;
      if (onStone(4 * j)) {
        distance[j] = 0;
        stone.push(luma(4 * j));
      }
    }
    // Manhattan distance to the closest visible stone pixel.
    for (let j = 0; j < distance.length; j++) {
      if (j % width) distance[j] = Math.min(distance[j], distance[j - 1] + 1);
      if (j >= width) distance[j] = Math.min(distance[j], distance[j - width] + 1);
    }
    for (let j = distance.length - 1; j >= 0; j--) {
      if ((j + 1) % width) distance[j] = Math.min(distance[j], distance[j + 1] + 1);
      if (j + width < distance.length) distance[j] = Math.min(distance[j], distance[j + width] + 1);
      if (distance[j] >= 8 && distance[j] <= 80 && onSand(4 * j)) sand.push(luma(4 * j));
    }
    const median = (a) => a.sort((a, b) => a - b)[Math.floor(a.length / 2)];
    const stoneY = median(stone), sandY = median(sand);
    return { png, ...stats, beier, camera: [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov],
      stonePixels: stone.length, sandPixels: sand.length, stone: stoneY, sand: sandY, ratio: stoneY / sandY };
  }, view);
}

const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
  ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
const browser = await chromium.launch({ args });
const errors = [];
const report = {};
const frames = {};
try {
  for (const [phase, outDir] of [['before', process.env.SEER_BEFORE_DIST], ['after', process.env.SEER_DIST ?? 'dist']]) {
    const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const page = await browser.newPage({ hasTouch: true, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const data = report[phase] = { views: {} };
    try {
      for (const scene of ['deep', 'ocean-star']) {
        const url = new URL(server.resolvedUrls.local[0]);
        url.search = '?quality=high&scene=' + scene;
        await page.goto(url.href, { waitUntil: 'commit' });
        await page.waitForFunction(() => window.__seer?.isReady, null, { timeout: 90000 });
        data[scene] = await page.evaluate(audit);
        for (const view of views.filter((v) => (v.id === 'shallow') === (scene === 'ocean-star'))) {
          const { png, ...metrics } = await capture(page, view);
          data.views[view.id] = metrics;
          frames[view.id + '-' + phase] = png;
          console.log(phase, view.id, metrics.calls, metrics.triangles, metrics.stonePixels, metrics.sandPixels, metrics.ratio);
        }
      }
    } finally {
      await page.close();
      await server.close();
    }
  }
  const contactSheet = await browser.newPage();
  for (const id of ['feedback', 'near', 'mid', 'far', 'limestone', 'family']) {
    const family = id === 'family';
    const lossless = id === 'feedback';
    const image = await contactSheet.evaluate(async ({ left, right, family, lossless }) => {
      const images = await Promise.all([left, right].map(async (frame) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + frame;
        await img.decode();
        return img;
      }));
      const { width, height } = images[0];
      const canvas = document.createElement('canvas');
      canvas.width = 2 * width + 8;
      canvas.height = height + 54;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0b2433';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = '600 22px system-ui, sans-serif';
      ctx.fillStyle = '#e4f5fb';
      const labels = family ? ['浅水区', '深水区'] : ['修前 · 5edb680', '修后 · A119'];
      for (const [i, img] of images.entries()) {
        ctx.fillText(labels[i], i * (width + 8) + 18, 35);
        ctx.drawImage(img, i * (width + 8), 54);
      }
      return canvas.toDataURL(lossless ? 'image/png' : 'image/jpeg', 0.95).split(',')[1];
    }, {
      family, lossless,
      left: frames[family ? 'shallow-after' : id + '-before'],
      right: frames[family ? 'deep-after' : id + '-after'],
    });
    writeFileSync(resolve(out, id + (lossless ? '.png' : '.jpg')), Buffer.from(image, 'base64'));
  }
} finally {
  await browser.close();
}

const { before, after } = report;
const coverage = {};
for (const scene of ['deep', 'ocean-star']) {
  const original = before[scene].mapped;
  const replacements = new Map(after[scene].mapped.map(([id, xz, batch]) => [id, { xz, batch }]));
  const replaced = original.filter(([id, xz, old]) => {
    const current = replacements.get(id);
    return old && current?.xz === xz && after[scene].profiles[current.batch]?.wetGravel &&
      before[scene].profiles[old].faces !== after[scene].profiles[current.batch].faces &&
      current.batch.startsWith(old.startsWith('boulder') ? 'boulder-limestone-' : 'coastal-pebbles-');
  });
  coverage[scene] = {
    original: original.length, replaced: replaced.length, added: replacements.size - original.length,
    lod0Delta: after[scene].lod0WithRadialContacts - before[scene].lod0WithRadialContacts,
  };
  for (const run of [before, after]) {
    run[scene].batches = Object.fromEntries(Object.entries(Object.groupBy(run[scene].mapped, (row) => row[2])).map(([k, v]) => [k, v.length]));
    run[scene].feedback = run[scene].mapped.find(([id]) => id === 'entrance-shelf:1');
    delete run[scene].mapped;
  }
}
const deltas = Object.fromEntries(views.map(({ id }) => [id, {
  calls: after.views[id].calls - before.views[id].calls,
  triangles: after.views[id].triangles - before.views[id].triangles,
}]));
writeFileSync(resolve(out, 'pebble-metrics.json'), JSON.stringify({ coverage, deltas, before, after }, null, 2) + '\n');
console.log({ coverage, deltas });
assert.deepEqual(errors, []);
for (const [scene, row] of Object.entries(coverage)) {
  assert.equal(row.original, scene === 'deep' ? 354 : 222);
  assert.equal(row.replaced, row.original, scene);
  assert.equal(after[scene].emissive, 0);
  assert.ok(row.lod0Delta <= 30000);
}
for (const { id } of views) {
  const shot = after.views[id];
  assert.deepEqual(shot.camera, before.views[id].camera);
  assert.ok(shot.stonePixels >= 100 && shot.sandPixels >= 100 && shot.ratio >= 0.55, id);
  assert.ok(deltas[id].calls <= 4 && deltas[id].triangles <= 30000, id);
  if (id !== 'shallow') assert.equal(shot.beier, 0);
}
