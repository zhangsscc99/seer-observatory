// With a production build served at SEER_URL, sample the WebGL output without DOM overlays.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { findTapPoint, startBattle } from '../e2e/ocean-star-battle.mjs';
import { at, withClock } from '../e2e/ocean-star-battle-vfx.mjs';

const out = process.argv[2] ?? 'data/skill-vfx';
const skills = [
  [2, 'tackle', 245, 720],
  [3, 'wheel', 426, 1720],
  [1, 'blaze', 426, 1840],
  [0, 'spark', 480, 1180],
];
const args = process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal'] :
  ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ channel: 'chrome', args });
try {
  for (const [slot, name, hit, end] of skills) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true });
    page.on('pageerror', console.error);
    page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
    await page.goto(process.env.SEER_URL ?? 'http://127.0.0.1:3029/seer/', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
    await page.evaluate(async () => {
      const { oceanStar, cam, setQuality } = window.__seer;
      oceanStar.resetToSpawn(cam);
      await setQuality('high');
    });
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
        const data = await page.evaluate(() => {
          const { post } = window.__seer;
          post.render();
          return post.renderer.domElement.toDataURL('image/jpeg', 0.97).split(',')[1];
        });
        writeFileSync(`${dir}/${t}.jpg`, Buffer.from(data, 'base64'));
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
