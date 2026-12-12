// With a production build served at SEER_URL, sample the WebGL output without DOM overlays.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { findTapPoint, startBattle } from '../e2e/ocean-star-battle.mjs';
import { at, measureFlame, withClock } from '../e2e/ocean-star-battle-vfx.mjs';

const out = process.argv[2] ?? 'data/skill-vfx';
const fire = process.argv.includes('--fire');
const viewport = process.argv.includes('--portrait') ? { width: 390, height: 844 } : { width: 960, height: 540 };
const skills = [
  [2, 'tackle', 245, 720],
  [3, 'wheel', 426, 1720],
  [1, 'blaze', 426, 1840],
  [0, 'spark', 480, 1180],
];
const args = process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal'] :
  ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
// Optical inserts from the same eye, sampled synchronously with the gameplay frame.
async function details(page, dir, t) {
  const { shots, luma } = await page.evaluate(t => {
    const { camera, post, battle, oceanStar } = window.__seer;
    const light = oceanStar.mats.shared.uFireLight?.value;
    if (!light) return { shots: {} };
    const { fov } = camera;
    const rotation = camera.quaternion.clone();
    const center = battle.session.enemyStart.clone();
    const power = light.w;
    const shots = {};
    const luma = {};
    const take = (id, target, angle) => {
      camera.lookAt(target);
      camera.fov = angle;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (id !== 'rock-off') post.setFireRefraction(light, t / 1000);
      post.render();
      if (id.startsWith('rock')) {
        // Same-frame sRGB luma of the broad flat face, away from the streaks and silhouettes.
        const copy = document.createElement('canvas');
        const ctx = copy.getContext('2d');
        ctx.drawImage(post.renderer.domElement, 397, 243, 94, 27, 0, 0, 94, 27);
        const pixels = ctx.getImageData(0, 0, 94, 27).data;
        let sum = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          sum += pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
        }
        luma[id] = sum / (94 * 27);
      }
      shots[id] = post.renderer.domElement.toDataURL('image/jpeg', 0.97).split(',')[1];
    };
    try {
      if (t === 850) {
        const rock = center.clone().set(-0.61, -0.59, 0).unproject(camera);
        take('rock', rock, 23);
        light.w = 0;
        take('rock-off', rock, 23);
        light.w = power;
      }
      if (t < 950) {
        const crown = center.clone();
        crown.y += battle.inspectEffects().flameHeight * 0.69;
        take('crown', crown, 16);
      }
      if (t >= 950) {
        const right = center.clone().setFromMatrixColumn(camera.matrixWorld, 0);
        const near = camera.position.clone().sub(center).setY(0).normalize();
        center.addScaledVector(right, 0.89).addScaledVector(near, 0.85);
        center.y += 0.04;
        take('bounce', center, 13);
      }
    } finally {
      light.w = power;
      camera.quaternion.copy(rotation);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      post.setFireRefraction(light, t / 1000);
    }
    return { shots, luma };
  }, t);
  if (luma?.rock) {
    console.log('Rock luma', luma);
    writeFileSync(`${dir}/rock.json`, JSON.stringify(luma));
  }
  for (const [id, data] of Object.entries(shots)) writeFileSync(`${dir}/${id}-${t}.jpg`, Buffer.from(data, 'base64'));
}

const browser = await chromium.launch({ channel: 'chrome', args });
try {
  for (const [slot, name, hit, end] of skills) {
    if (fire && (slot === 0 || slot === 2)) continue;
    const page = await browser.newPage({ viewport, hasTouch: true });
    page.on('pageerror', console.error);
    page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
    await page.goto(process.env.SEER_URL ?? 'http://127.0.0.1:3029/seer/', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
    await page.evaluate(async tier => {
      const { oceanStar, cam, setQuality } = window.__seer;
      oceanStar.resetToSpawn(cam);
      await setQuality(tier);
    }, process.env.SEER_TIER ?? 'high');
    const target = await findTapPoint(page, 0);
    await startBattle(page, target);
    await page.evaluate(() => { window.__seer.battle.session.rounds.random = () => 0; });
    const dir = `${out}/${name}`;
    mkdirSync(dir, { recursive: true });
    const samples = [];
    await withClock(page, slot, async () => {
      const times = new Set([0, hit, hit - 50, hit + 33, hit + 107, hit + 262]);
      for (let i = 1; i * 1000 / 60 < end; i++) times.add(Math.round(i * 1000 / 60));
      for (const t of [...times].sort((a, b) => a - b)) {
        const state = await at(page, t);
        if (fire && [688, 750, 850, 950].includes(t)) {
          state.flame = await measureFlame(page);
          console.log(name, t, state.flame);
        }
        const data = await page.evaluate(() => {
          const { post } = window.__seer;
          post.render();
          return post.renderer.domElement.toDataURL('image/jpeg', 0.97).split(',')[1];
        });
        writeFileSync(`${dir}/${t}.jpg`, Buffer.from(data, 'base64'));
        if (fire && slot === 1 && viewport.width === 960 && [750, 850, 950, 1000, 1050, 1100].includes(t)) {
          await details(page, dir, t);
        }
        samples.push({ t, ...state });
      }
    });
    writeFileSync(`${dir}/frames.json`, JSON.stringify(samples));
    console.log(name, { target: target.index, frames: samples.length,
      peak: Math.max(...samples.map(s => s.fx.particles)), minFov: Math.min(...samples.map(s => s.fov)) });
    await page.close();
  }
} finally {
  await browser.close();
}
