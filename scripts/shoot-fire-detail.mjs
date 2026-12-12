// A99. Compare production builds with the same action clock, camera and impact location.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { findTapPoint, startBattle } from '../e2e/ocean-star-battle.mjs';
import { at, measureFlame, withClock } from '../e2e/ocean-star-battle-vfx.mjs';

if (process.argv[2] === '--compare') {
  const [before, after] = process.argv.slice(3, 5).map(dir =>
    JSON.parse(readFileSync(`${dir}/metrics.json`, 'utf8')));
  for (const [index, row] of after.entries()) {
    const old = before[index];
    assert.equal(row.skill, old.skill);
    assert.equal(row.t, old.t);
    assert.equal(row.metrics.y, old.metrics.y);
    assert.ok(row.metrics.particles.ash > 0 && row.metrics.falling > 0);
    assert.ok(row.metrics.particles.steam > 0 && row.metrics.particles.soot > 0);
    assert.ok(row.metrics.particles.coal > 0 && row.metrics.rising > 0);
  }
  assert.ok(after[0].metrics.edgePct > before[0].metrics.edgePct);
  assert.ok(after[0].metrics.blue > before[0].metrics.blue);
  assert.ok(after[0].metrics.heatPixels > 0);
  console.table([before, after].flatMap((rows, i) => rows.map(({ skill, t, metrics: m, fx }) => ({
    build: i ? 'after' : 'before', skill, t, steps: fx.volumeSteps, edgePct: m.edgePct?.toFixed(2),
    blue: m.blue, steam: m.particles.steam ?? 0, fallingAsh: m.falling, risingEmbers: m.rising,
    emberLifeMs: m.lifeMs.join('/'),
  }))));
  process.exit(0);
}

const dir = process.argv[2] ?? 'data/a99/detail';
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: process.platform === 'darwin'
  ? ['--use-gl=angle', '--use-angle=metal']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
try {
  for (const [slot, skill] of [[3, 'wheel'], [1, 'blaze'], [3, 'water']]) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true });
    const errors = [];
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.SEER_URL ?? 'http://127.0.0.1:4196/seer/', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
    await page.evaluate(async () => {
      const { oceanStar, cam, setQuality } = window.__seer;
      oceanStar.resetToSpawn(cam);
      await setQuality('high');
    });
    await startBattle(page, await findTapPoint(page, 0));
    await page.evaluate(water => {
      const { battle, oceanStar } = window.__seer;
      battle.session.rounds.random = () => 0;
      // Underwater world. Move only the test impact to just below the actual water plane.
      if (water) battle.session.enemyStart.y = oceanStar.mats.shared.uWaterSurfaceY.value - 0.24;
    }, skill === 'water');
    await withClock(page, slot, async () => {
      const times = { wheel: [688, 880, 1070], blaze: [688], water: [688, 880] };
      for (const t of times[skill]) {
        const { fx } = await at(page, t);
        const shape = await measureFlame(page);
        const { shots, metrics } = await page.evaluate(({ skill, t }) => {
          const { camera, post, battle, oceanStar } = window.__seer;
          const light = oceanStar.mats.shared.uFireLight.value;
          const fire = post.scene.getObjectByName('fire-volume');
          const canvas = post.renderer.domElement;
          const copy = document.createElement('canvas');
          const { width, height } = canvas;
          copy.width = width;
          copy.height = height;
          const ctx = copy.getContext('2d', { willReadFrequently: true });
          const shots = {};
          const home = camera.position.clone(), rotation = camera.quaternion.clone();
          const { fov } = camera;
          const center = battle.session.enemyStart.clone();
          const metrics = { floor: battle.floor(center.x, center.z), y: center.y,
            waterY: oceanStar.mats.shared.uWaterSurfaceY.value };
          const pool = battle.effects.particles;
          const active = pool.states.slice(0, pool.count);
          const embers = active.filter(p => p.kind === 'coal' || p.kind === 'ember');
          const lives = embers.map(p => p.life).sort((a, b) => a - b);
          metrics.lifeMs = [0.1, 0.5, 0.9].map(q => Math.round(lives[Math.floor(q * lives.length)] * 1000));
          metrics.rising = embers.filter(p => p.velocity.y > 0).length;
          metrics.falling = active.filter(p => p.kind === 'ash' && p.velocity.y < 0).length;
          metrics.particles = {};
          for (const { kind } of active) metrics.particles[kind] = (metrics.particles[kind] ?? 0) + 1;
          const direction = home.clone().sub(center).setY(0).normalize();
          function shot(id, heat = true) {
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            post.setFireRefraction(heat ? light : undefined, t / 1000);
            post.render();
            if (id) shots[id] = canvas.toDataURL('image/jpeg', 0.97).split(',')[1];
            ctx.drawImage(canvas, 0, 0);
            return ctx.getImageData(0, 0, width, height).data;
          }
          function view(y, distance, lift, angle, offset = 0) {
            const aim = center.clone();
            aim.y += y;
            camera.position.copy(aim).addScaledVector(direction, Math.sqrt(distance ** 2 - lift ** 2));
            camera.position.y += lift;
            camera.lookAt(aim);
            camera.translateX(offset);
            camera.fov = angle;
          }
          try {
            if (skill === 'water') {
              view(0, 2.9, -1.1, 38);
              shot('water-' + t);
            } else if (skill === 'blaze') {
              view(2.25, 1.96, -0.45, 58);
              shot('blaze');
            } else if (t === 688) {
              shot('game');
              view(1.32, 1.8, 0.08, 56);
              const on = shot('wheel');
              fire.visible = false;
              const off = shot();
              fire.visible = true;
              let warm = 0, edges = 0;
              for (let y = 0; y < height; y++) for (let x = 0; x < width - 4; x++) {
                const i = (y * width + x) * 4;
                if (on[i] - on[i + 2] < 36 || on[i] - off[i] + off[i + 2] - on[i + 2] < 24) continue;
                warm++;
                if (Math.abs(on[i + 1] - on[i + 17]) >= 24) edges++;
              }
              metrics.warm = warm;
              metrics.edges = edges;
              metrics.edgePct = 100 * edges / warm;
              view(0.12, 1.81, 0.14, 31, 0.3);
              const root = shot('root');
              fire.visible = false;
              const back = shot();
              fire.visible = true;
              let blue = 0;
              for (let i = 0; i < root.length; i += 4) {
                if (root[i + 2] - root[i] > 35 && root[i + 2] - back[i + 2] > 32) blue++;
              }
              metrics.blue = blue;
              view(0.78, 2.5, 0.24, 27, -0.84);
              const hot = shot('heat'), cold = shot('heat-off', false);
              const diff = ctx.createImageData(width, height);
              let changed = 0;
              for (let i = 0; i < hot.length; i += 4) {
                const d = Math.max(Math.abs(hot[i] - cold[i]), Math.abs(hot[i + 1] - cold[i + 1]),
                  Math.abs(hot[i + 2] - cold[i + 2]));
                if (d >= 4) changed++;
                diff.data[i] = diff.data[i + 1] = diff.data[i + 2] = 8 * d;
                diff.data[i + 3] = 255;
              }
              metrics.heatPixels = changed;
              ctx.putImageData(diff, 0, 0);
              shots.diff = copy.toDataURL('image/jpeg', 0.97).split(',')[1];
            } else {
              view(t === 880 ? 2.57 : 1.95, 3.25, -0.65, 52);
              shot('smoke-' + t);
              view(0.15, 3.1, 0.53, 31);
              shot('wet-' + t);
            }
          } finally {
            fire.visible = true;
            camera.position.copy(home);
            camera.quaternion.copy(rotation);
            camera.fov = fov;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            post.setFireRefraction(light, t / 1000);
          }
          return { shots, metrics };
        }, { skill, t });
        for (const [id, data] of Object.entries(shots)) writeFileSync(`${dir}/${id}.jpg`, Buffer.from(data, 'base64'));
        results.push({ skill, t, metrics, shape, fx });
        console.log(skill, t, metrics);
      }
    });
    if (errors.length) throw new Error(errors.join('\n'));
    await page.close();
  }
  writeFileSync(`${dir}/metrics.json`, JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
