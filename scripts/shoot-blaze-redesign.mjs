// node scripts/shoot-blaze-redesign.mjs <production URL> <directory> [--quick | --before]
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fixture, launch } from './blaze-fixture.mjs';

const [url, out, mode] = process.argv.slice(2);
const quick = mode === '--quick', full = !mode;
const tmp = mkdtempSync(tmpdir() + '/fire-');
mkdirSync(out, { recursive: true });
const browser = await launch();
const result = { chrome: browser.version(), frames: {} };

function capture({ ms, still, clip, landscape, quick }) {
  const { camera, post, battle, oceanStar } = window.__seer;
  window.cast(ms);
  const center = battle.session.enemyStart, fx = battle.effects;
  const { fov } = camera, home = camera.position.clone(), rot = camera.quaternion.clone();
  const light = oceanStar.mats.shared.uFireLight.value;
  const { renderer } = post, canvas = renderer.domElement;
  const shots = {}, readings = {};
  const gl = renderer.getContext();
  const pool = fx.particles, live = pool.states.slice(0, pool.count);
  Object.assign(readings, {
    height: fx.flame.visible ? fx.flame.scale.y * 2 : 0,
    diameter: fx.flame.visible ? fx.flame.scale.x * 2 : 0,
    ringRadius: fx.ring.visible ? fx.ring.scale.x : 0,
    stones: live.filter(p => p.kind === 'stone').length,
    airborne: live.filter(p => p.kind === 'stone' && p.position.y > p.floor + 0.12).length,
    particles: pool.count,
  });
  const snap = () => canvas.toDataURL('image/jpeg', 0.97).split(',')[1];
  if (still) shots[landscape ? 'land' : 'player'] = snap();
  if (ms === 743 && still) {
    readings.gpu = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    if (!landscape && !quick) shots.lossless = canvas.toDataURL().split(',')[1];
  }
  // Lock both inspection azimuths to the same frame, even during the camera return.
  if (!window.azimuth) window.azimuth = home.clone().sub(center).setY(0).normalize();
  const dir = window.azimuth, side = dir.clone().set(dir.z, 0, -dir.x);
  function view(key, angle, distance, y, aim, lens) {
    camera.position.copy(center).addScaledVector(dir, distance * Math.cos(angle))
      .addScaledVector(side, distance * Math.sin(angle)).y += y;
    const target = center.clone();
    target.y += aim;
    camera.lookAt(target);
    camera.fov = lens;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    post.setFireRefraction(light, ms / 1000);
    post.render();
    shots[key] = snap();
    if (key === 'front' && !quick && [612, 676, 743, 912].includes(ms)) {
      // Same depth, exposure, lighting and particles. Change only the actual
      // volume so the dark background cannot be counted as the smoke core.
      const visible = fx.flame.visible;
      try {
        fx.flame.visible = false;
        post.render();
        shots.off = snap();
      } finally { fx.flame.visible = visible; }
    }
  }
  try {
    if (!landscape && (clip || (still && ms >= 426))) {
      view('front', 0, 12.1, 5.08, 5.08, 54);
      if (clip || ms === 743) view('side', Math.PI / 2, 12.1, 5.08, 5.08, 54);
    }
    if (landscape && ms === 743) {
      view('middle', -0.15, 1.89, 2.85, 2.85, 44);
      view('root', -0.35, 2.56, 0.52, 0.58, 41);
      view('cap', 0.12, 2.08, 7.08, 5.26, 64);
      view('below', 1.10, 2.63, 0.24, 3.54, 67);
    }
  } finally {
    camera.position.copy(home);
    camera.quaternion.copy(rot);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    post.setFireRefraction(light, ms / 1000);
  }
  return { shots, readings };
}

try {
  for (const landscape of (quick ? [false] : [false, true])) {
    const { page, close } = await fixture(browser, url, { dpr: 2, ...(landscape && { width: 844, height: 390 }) });
    page.setDefaultTimeout(120000);
    const stills = new Set(landscape ? [612, 743, 912] : quick ? [612, 676, 743, 912] :
      [180, 376, 426, 493, 612, 676, 743, 810, 912, 1062, 1212, 1312, 1412, 1512, 1662, 1836]);
    const movie = new Map(Array.from({ length: full && !landscape ? 60 : 0 }, (_, i) => [426 + Math.round((i + 9) * 1000 / 60), i]));
    const ticks = new Set([...stills, ...movie.keys()]);
    for (let t = 0; t < 426; t += 1000 / 60) ticks.add(Math.round(t));
    for (let i = 0; 426 + i * 1000 / 60 < Math.max(...ticks); i++) ticks.add(426 + Math.round(i * 1000 / 60));
    for (const ms of [...ticks].sort((a, b) => a - b)) {
      const still = stills.has(ms), clip = movie.has(ms);
      if (!still && !clip) {
        await page.evaluate(ms => window.cast(ms), ms);
        continue;
      }
      const { shots, readings } = await page.evaluate(capture, { ms, still, clip, landscape, quick });
      result.frames[(landscape ? 'land-' : '') + ms] = readings;
      for (const [key, data] of Object.entries(shots)) {
        const bytes = Buffer.from(data, 'base64');
        if (still) writeFileSync(out + '/' + key + '-' + ms + (key === 'lossless' ? '.png' : '.jpg'), bytes);
        if (clip && (key === 'front' || key === 'side')) writeFileSync(tmp + '/' + key + movie.get(ms) + '.jpg', bytes);
      }
      if (full && !landscape && [180, 493, 743, 1412].includes(ms)) {
        await page.evaluate(() => window.__seer.post.render());
        await page.screenshot({ path: out + '/hud-' + ms + '.jpg', quality: 96 });
      }
    }
    await close();
  }
  if (full) for (const key of ['front', 'side']) {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '60', '-i', tmp + '/' + key + '%d.jpg',
      '-frames:v', '60', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out + '/' + key + '.mp4']);
  }
  writeFileSync(out + '/capture.json', JSON.stringify(result, null, 2));
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
