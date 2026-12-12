// node scripts/check-blaze.mjs <baseline URL> <candidate URL> <output directory>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { measureFlame } from '../e2e/ocean-star-battle-vfx.mjs';
import { fixture, launch } from './blaze-fixture.mjs';
import { sampleRings } from './fire-rings.mjs';

const [base, next, out = 'data/blaze'] = process.argv.slice(2);
assert(base && next && base !== next);
const browser = await launch();
const report = { chrome: browser.version() };
const step = i => Math.round(i * 1000 / 60);
const round = n => +n.toFixed(4);
const phaseAges = new Set(Array.from({ length: 31 }, (_, i) => 150 + step(i * 2)));
const digest = a => createHash('sha256').update(JSON.stringify(a)).digest('hex');
const arc = (angles, period) => round(angles.slice(1).reduce((sum, value, i) =>
  sum + (value - angles[i] + 1.5 * period) % period - 0.5 * period, 0));
const write = (file, data) => writeFileSync(out + '/' + file, data);
mkdirSync(out, { recursive: true });

function readFrame({ age, end, shot }) {
  const { camera, battle, post, oceanStar } = window.__seer;
  window.cast(426 + age);
  const fx = battle.effects, fire = fx.flame, pool = fx.particles;
  const center = battle.session.enemyStart, foot = center.clone().project(camera);
  const { renderer } = post, canvas = renderer.domElement;
  const { width, height } = canvas;
  const image = shot && canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
  const [caster, target] = oceanStar.pets.battleBodies();
  const pose = (body, material) => [...body.position.toArray(), ...body.rotation.toArray().slice(0, 3),
    ...body.scale.toArray(), ...material.pose.value.toArray(), material.surface.value.x, material.surface.value.y];
  const matrix = [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov,
    ...camera.matrixWorld.elements, ...camera.matrixWorldInverse.elements, ...camera.projectionMatrix.elements];
  const frame = {
    image, matrix, count: pool.count, height: fire.visible ? fire.scale.y * 2 : 0,
    shear: (fire.material.uniforms.uShear?.value ?? 0) * 180 / Math.PI,
    ray: (0.11 + 0.84 * (fx.shell.material.uniforms.uRay?.value ?? 1)) * fx.shell.scale.x,
    caster: pose(caster, oceanStar.pets.companionForm.battleMaterial),
    target: pose(target, oceanStar.pets.opponentBattleMaterial),
    phase: battle.inspectEffects().motion?.phase, stop: battle.inspectEffects().motion?.hitstop,
    hit: battle.session.rounds.animation.hit?.kind, light: fx.light.w, heat: post.getBattleHeat(),
    tracks: [],
  };
  if (age >= 600 && age <= 850) {
    // Project the full top perimeter, including the near side. Require empty rows
    // above the actual rendered flame, and a visible contribution at both ends.
    const top = center.clone();
    let margin = height;
    for (let i = 0; i < 72; i++) {
      const a = i * Math.PI / 36;
      top.set(center.x + fire.scale.x * Math.cos(a), center.y + frame.height - 0.08,
        center.z + fire.scale.z * Math.sin(a)).project(camera);
      margin = Math.min(margin, (1 - top.y) * height / 2, (1 - Math.abs(top.x)) * width / 2);
    }
    frame.margin = [margin, (1 + foot.y) * height / 2];
  }
  if (end || frame.margin) {
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    const read = () => {
      ctx.drawImage(canvas, 0, 0);
      return ctx.getImageData(0, 0, width, height).data;
    };
    const on = read(), mesh = end ? pool.mesh : fire;
    const was = mesh.visible;
    mesh.visible = false;
    post.render();
    const off = read();
    mesh.visible = was;
    const y0 = (1 - foot.y) * height / 2;
    const x0 = (1 + foot.x) * width / 2;
    let upper = 0, root = 0;
    const tip = center.clone();
    tip.y += frame.height * 0.84;
    const y1 = (1 - tip.project(camera).y) * height / 2;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      if (end) {
        if (Math.max(Math.abs(on[i] - off[i]), Math.abs(on[i+1] - off[i+1]), Math.abs(on[i+2] - off[i+2])) < 6) continue;
        if (y < y0 - 0.13 * height) upper++;
        else if (y < y0 + 0.13 * height) root++;
      } else if (on[i] - on[i+2] > 36 && on[i] - off[i] + off[i+2] - on[i+2] >= 24) {
        if (y <= y1) upper++;
        if (Math.abs(y - y0) < height * 0.10 && Math.abs(x - x0) < height * 0.16) root++;
      }
    }
    frame.pixels = [root, upper];
  }
  if (age >= 0) for (let i = 0; i < pool.count; i++) {
    const p = pool.states[i];
    if (!p.orbit) continue;
    frame.tracks.push([p.phase, p.kind, p.life, p.position.x - center.x, p.position.y - center.y, p.position.z - center.z]);
  }
  return frame;
}

async function run(url, id, tier, burn, portrait) {
  const a = portrait ? 'p' : 'l';
  const { page, close } = await fixture(browser, url, { tier, width: portrait ? 390 : 844, height: portrait ? 844 : 390 });
  const high = tier === 'high', save = id === 'after';
  const full = high && portrait;
  const end = Array.from({ length: 20 }, (_, i) => burn + step(i - 16));
  const ticks = [...new Set([...Array.from({ length: 26 }, (_, i) => -426 + step(i)), -202, -48,
    ...Array.from({ length: Math.ceil(burn * 0.06) }, (_, i) => step(i)), ...end, 138, 137, 262, 490, 510, 990, 1010, burn - 10])]
    .sort((x, y) => x - y);
  const matrix = [], angles = [], traces = new Map(), tail = [], coverage = {}, opening = [], poses = {};
  const values = {};
  let peak = 0, start, span = 0;
  const path = id + '-' + tier + '-' + a;
  mkdirSync(out + '/' + path, { recursive: true });
  for (const age of ticks) {
    const ending = end.includes(age) || age === burn - 10;
    const shot = end.includes(age) || high && ([-48, 0, 50, 100, 262, 400, 500, 1400].includes(age)
      || age >= 600 && age <= 850 && (save || age % 50 === 0));
    const f = await page.evaluate(readFrame, { age, end: ending, shot });
    if (f.image) write(path + '/' + (end.includes(age) ? 'tail-' + String(end.indexOf(age)).padStart(2, '0')
      : 'hit' + age) + '.jpg', Buffer.from(f.image, 'base64'));
    matrix.push([age, ...f.matrix]);
    peak = Math.max(peak, f.count);
    if (ending) tail.push([age - burn, f.count, ...f.pixels]);
    if (f.margin) {
      opening.push([age, ...f.margin.map(round), ...f.pixels]);
      if (f.margin.every(v => v > 0) && f.pixels.every(n => n > 5)) {
        start ??= age;
        span = Math.max(span, age - start);
      } else start = undefined;
    }
    if ([262, 400, 500].includes(age)) coverage[age] = await measureFlame(page);
    if (full && phaseAges.has(age)) {
      angles.push([age, ...await sampleRings(page)]);
    }
    if (full && save && [450, 500, 550, 600].includes(age)) {
      values.wake ??= {};
      values.wake[age] = await sampleRings(page, true);
    }
    if (full) for (const [key, kind, life, x, y, z] of f.tracks) {
      if (!traces.has(key)) traces.set(key, { kind, life, points: [] });
      traces.get(key).points.push([age, round(x), round(y), round(z)]);
    }
    if (age === 100) values.ray100 = round(f.ray);
    if (age === 750) values.shear750 = round(f.shear);
    if (age === 700) values.height700 = round(f.height);
    if ([-426, -202, -48, 0, 137, 138, 490, 510, 990, 1010, burn].includes(age)) {
      poses[age] = { caster: f.caster.map(round), target: f.target.map(round), phase: f.phase, hit: f.hit, stop: f.stop };
    }
    if (save && age === burn) assert.deepEqual([f.light, f.heat, f.count], [0, 0, 0]);
  }
  await close();
  if (full) {
    const particles = [...traces.values()];
    const lives = particles.filter(p => p.kind === 'ember').map(p => p.life).sort((x, y) => x - y);
    values.emberMs = [0.1, 0.5, 0.9].map(q => Math.round(lives[Math.floor(lives.length * q)] * 1000));
    const tracks = {};
    for (const kind of ['ember', 'dust', 'ash', 'bubble', 'steam']) {
      const p = particles.filter(p => p.kind === kind).sort((a, b) => b.points.length - a.points.length)[0];
      if (!p) continue;
      const points = p.points;
      tracks[kind] = { points, arc: arc(points.map(([, x,, z]) => Math.atan2(z, x) * 180 / Math.PI), 360),
        rise: round(points.at(-1)[2] - points[0][2]) };
    }
    values.tracks = tracks;
    values.angles = angles;
    values.turn = [1, 2].map(k => arc(angles.map(row => row[k]), 180));
    assert.equal(angles.length, 31);
    assert.equal(angles.at(-1)[0] - angles[0][0], 1000);
  }
  console.log(path, peak, span, values.turn, coverage[400].rows, coverage[500].rows, digest(matrix).slice(0, 8));
  return { matrix, data: { cameraHash: digest(matrix), samples: matrix.length, peak, coverage, span, opening, tail, poses, ...values } };
}

try {
  for (const [tier, burn] of [['high', 1410], ['medium', 1270], ['low', 1130]]) for (const portrait of [true, false]) {
    const key = tier + (portrait ? '-p' : '-l');
    const before = await run(base, 'before', tier, burn, portrait);
    const after = await run(next, 'after', tier, burn, portrait);
    const deltas = before.matrix.map((row, i) => row.map((x, j) => Math.abs(x - after.matrix[i][j])));
    const maxDiff = Math.max(...deltas.flat());
    report[key] = { before: before.data, after: after.data, maxDiff };
    write('metrics.json', JSON.stringify(report));
    console.log('camera delta', maxDiff, 'end', after.data.tail.slice(-6));
  }
  for (const [key, { maxDiff, after }] of Object.entries(report)) {
    if (key === 'chrome') continue;
    assert.equal(maxDiff, 0);
    assert(after.span >= 100);
    for (const row of after.tail.filter(([ms]) => ms >= -17)) assert.deepEqual(row.slice(1), [0, 0, 0]);
    const portrait = key.endsWith('-p');
    for (const age of portrait ? [262, 400, 500] : [400, 500]) {
      assert(after.coverage[age].coverage >= (portrait ? 0.95 : 0.85));
    }
    const poses = after.poses, idle = poses[Math.max(...Object.keys(poses).map(Number))];
    assert(poses[137].stop && !poses[138].stop);
    assert.deepEqual(poses[0].caster, poses[137].caster);
    assert.deepEqual(idle.caster, poses[-426].caster);
    assert.deepEqual(idle.target, poses[-426].target);
    for (const tick of [490, 990]) {
      assert.equal(poses[tick].hit, 'burn');
      assert(poses[tick + 20].target[10] > poses[tick].target[10] + 0.1, 'twist on burn');
    }
    if (after.turn) {
      assert(after.turn.every(d => d >= 360));
      assert(after.tracks.ember.arc >= 180 && after.tracks.ember.rise > 0);
      // Count runs at least 3 degrees wide on the trailing half of the 46% ring.
      const runs = ms => after.wake[ms].slice(0, 90).map(v => v > 25 ? '1' : '0')
        .join('').match(/1{3,}/g) ?? [];
      assert.equal(runs(450).length, 1);
      const tails = [500, 550, 600].map(ms => {
        const segments = runs(ms);
        assert(segments.length >= 2);
        return segments[0].length;
      });
      assert(tails[0] < tails[1] && tails[1] < tails[2]);
    }
  }
} finally { await browser.close(); }
