// node scripts/shoot-blaze.mjs <candidate URL> <output directory>
// Diagnostic views are rendered only after recording the in-game frame.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fixture, launch } from './blaze-fixture.mjs';

const [url, out = 'data/blaze'] = process.argv.slice(2);
const browser = await launch();
const tmp = mkdtempSync(tmpdir() + '/blaze-');
mkdirSync(out, { recursive: true });
const save = (path, image) => writeFileSync(path + '.jpg', Buffer.from(image, 'base64'));
const report = {};

function view({ age, mode }) {
  const { camera, post, battle, oceanStar } = window.__seer;
  window.cast(426 + age);
  const center = battle.session.enemyStart, fx = battle.effects;
  const { fov } = camera, home = camera.position.clone(), rot = camera.quaternion.clone();
  const dir = home.clone().sub(center).setY(0).normalize(), side = dir.clone().set(dir.z, 0, -dir.x);
  const light = oceanStar.mats.shared.uFireLight.value;
  const h = fx.flame.scale.y * 2;
  const shots = {};
  function shot(key, angle, distance, y, aim, lens) {
    camera.position.copy(center).addScaledVector(dir, distance * Math.cos(angle))
      .addScaledVector(side, distance * Math.sin(angle)).y += y;
    const target = center.clone();
    target.y += aim;
    camera.lookAt(target);
    camera.fov = lens;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    post.setFireRefraction(light, (426 + age) / 1000);
    post.render();
    shots[key] = post.renderer.domElement.toDataURL('image/jpeg', 0.97).split(',')[1];
  }
  try {
    if (mode === 'clip' && age >= 150 && age < 1150) {
      shot('front', 0, 12.1, 5.08, 5.08, 54);
      shot('side', Math.PI / 2, 12.1, 5.08, 5.08, 54);
    } else if (mode === 'detail') {
      if ([267, 417, 500, 700].includes(age)) shot('crown-' + age, 0.12, 2.28, h + 0.97, h * 0.89, 60);
      if ([100, 400, 517, 750, 1100].includes(age)) shot('root-' + age, -0.35, 2.33, 0.50, 0.57, 38);
      if (age >= 333 && age <= 583) shot('fray-' + age, 0.35, 2.55, h * 0.48, h * 0.48, 44);
    } else if (mode === 'surface' && age === 500) {
      shot('surface', 0, 3.45, 1.75, 2.43, 47);
    } else if (mode === 'ko' && [150, 300, 450, 567].includes(age)) {
      shot('ko-' + age, -0.45, 2.33, 0.48, 0.49, 34);
    }
  } finally {
    camera.position.copy(home);
    camera.quaternion.copy(rot);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    post.setFireRefraction(light, (age + 426) / 1000);
  }
  const pool = fx.particles;
  const states = pool.states.slice(0, pool.count);
  const surface = oceanStar.mats.shared.uWaterSurfaceY.value;
  return { shots, h, water: surface - center.y, fov, shake: battle.inspectEffects().motion.shake,
    phase: battle.inspectEffects().motion.phase, dissolve: oceanStar.pets.opponentBattleMaterial.surface.value.y,
    steamAtSurface: states.filter(p => p.kind === 'steam' && Math.abs(p.position.y - surface) < 0.3).length,
    bubbles: states.filter(p => p.kind === 'bubble').length,
    escaped: states.filter(p => p.kind === 'bubble' && p.position.y > surface).length };
}

try {
  for (const mode of ['clip', 'detail', 'surface', 'ko', 'reduced']) {
    const { page, close } = await fixture(browser, url, { width: mode === 'clip' ? 540 : 844,
      height: mode === 'clip' ? 960 : 390, dpr: 2, surface: mode === 'surface', hp: mode === 'ko' ? 9 : undefined,
      reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference' });
    await page.evaluate(() => { for (let t = 1000 / 60; t < 426; t += 1000 / 60) window.cast(t); });
    report[mode] = [];
    for (let i = 0; i <= (mode === 'clip' ? 68 : mode === 'detail' ? 66 : mode === 'ko' ? 35 : 30); i++) {
      const age = Math.round(i * 1000 / 60);
      const { shots, ...state } = await page.evaluate(view, { age, mode });
      for (const [key, image] of Object.entries(shots)) {
        save(mode === 'clip' ? tmp + '/' + key + '-' + (i - 9) : out + '/' + key, image);
      }
      if (mode === 'reduced') assert.equal(state.shake, 0);
      assert.equal(state.escaped, 0);
      if (i % 6 === 0 || mode === 'ko') report[mode].push({ age, ...state });
    }
    await close();
    if (mode === 'clip') for (const name of ['front', 'side']) {
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '60', '-i', tmp + '/' + name + '-%d.jpg',
        '-frames:v', '60', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out + '/' + name + '.mp4']);
      writeFileSync(out + '/' + name + '.jpg', readFileSync(tmp + '/' + name + '-15.jpg'));
    }
    console.log(mode, report[mode].at(-1));
  }
  assert(report.surface.at(-1).steamAtSurface > 0);
  assert(report.ko.at(-1).dissolve === 1);
  writeFileSync(out + '/detail.json', JSON.stringify(report));
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
