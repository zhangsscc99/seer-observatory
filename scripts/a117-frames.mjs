// node scripts/a117-frames.mjs URL data/before [data/baseline-frames]
// Capture inside the draw task. WebGL's default backbuffer expires after presentation.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { launch } from './blaze-fixture.mjs';

const [url, out, reference] = process.argv.slice(2);
const browser = await launch();
mkdirSync(out, { recursive: true });
const shots = [0, 35, 53, 76, 99, 125, 144];
const rows = [];
try {
  for (const tier of ['high', 'medium']) for (const slot of [1, 3, 0]) {
    const id = tier + '-' + ['spark', 'charge', '', 'wheel'][slot];
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript(() => {
      let seed = 117;
      Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = fn => {
        if (window.advance === fn) return 0;
        return raf(t => {
          if (window.advance === fn) return;
          const n = window.__frames;
          fn(window.__seer?.isReady ? 0 : t);
          if (window.__frames > n && window.__seer?.isReady) window.advance = fn;
        });
      };
    });
    await page.goto(url + '?quality=' + tier, { waitUntil: 'commit' });
    await page.waitForFunction(() => !!window.advance, undefined, { timeout: 90000 });
    const size = await page.evaluate(slot => {
      const { post, battle, cam, oceanStar } = window.__seer;
      oceanStar.resetToSpawn(cam);
      window.advance(16);
      battle.start(0);
      const session = battle.session;
      session.startedAt = 0;
      session.rounds.random = () => 0;
      window.advance(3000);
      if (!battle.choose({ kind: 'skill', slot })) throw Error('cast failed');
      session.rounds.animation.action.startedAt = 3100;
      const canvas = post.renderer.domElement;
      const copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      const ctx = copy.getContext('2d', { willReadFrequently: true });
      const gl = post.renderer.getContext();
      window.sample = ({ frame, shot, video }) => {
        const ms = frame * 1000 / 120;
        const prev = window.__frames;
        window.advance(3100 + ms);
        if (gl.isContextLost() || window.__frames !== prev + 1) throw Error('missing draw');
        ctx.drawImage(canvas, 0, 0);
        const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
        let total = 0, dark = 0;
        for (let i = 0; i < data.length; i += 4) {
          const y = (2126 * data[i] + 7152 * data[i + 1] + 722 * data[i + 2]) / 10000;
          total += y;
          if (y < 12) dark++;
        }
        const mean = total * 4 / data.length, frac = dark * 4 / data.length;
        const bad = mean < 8 || frac > 0.40;
        const camera = window.__seer.camera;
        return { frame, ms: +ms.toFixed(3), mean: +mean.toFixed(5), dark: +frac.toFixed(7), bad,
          move: battle.inspectEffects().move, glError: gl.getError(),
          pose: shot ? [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements] : undefined,
          png: shot || bad ? copy.toDataURL().split(',')[1] : undefined,
          jpg: video ? copy.toDataURL('image/jpeg', 0.95).split(',')[1] : undefined };
      };
      return [copy.width, copy.height];
    }, slot);
    const dir = out + '/' + id;
    mkdirSync(dir, { recursive: true });
    const samples = [];
    for (let frame = 0; frame < 300; frame++) {
      const shot = shots.includes(frame);
      const { jpg, png, ...s } = await page.evaluate(args => window.sample(args), { frame, shot, video: tier === 'high' });
      if (jpg) writeFileSync(dir + '/' + frame + '.jpg', Buffer.from(jpg, 'base64'));
      if (png) writeFileSync(dir + '/' + frame + '.png', Buffer.from(png, 'base64'));
      samples.push(s);
      if (s.bad || s.glError) console.log(id, s);
      if (!s.move && frame > 0) break;
    }
    await page.close();
    assert.deepEqual(errors, []);
    assert.ok(samples[0].move && !samples.at(-1).move && samples.every(s => !s.glError));
    const row = { id, size, samples };
    if (reference) {
      const baseline = JSON.parse(readFileSync(reference + '/frames.json')).find(r => r.id === id);
      assert.deepEqual(baseline.size, size);
      assert.deepEqual(samples.map(s => s.pose), baseline.samples.map(s => s.pose));
    }
    rows.push(row);
    writeFileSync(out + '/frames.json', JSON.stringify(rows));
    console.log(id, size, samples.length, Math.min(...samples.map(s => s.mean)), Math.max(...samples.map(s => s.dark)));
    if (tier === 'high') execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '120', '-i', dir + '/%d.jpg',
      '-frames:v', String(samples.length), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-movflags', '+faststart', dir + '.mp4']);
  }
} finally { await browser.close(); }
if (reference && rows.some(r => r.samples.some(s => s.bad))) process.exitCode = 1;
