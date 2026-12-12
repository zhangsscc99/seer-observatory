// node scripts/shoot-fire-motion.mjs <production URL> [output directory]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fixture, launch } from './blaze-fixture.mjs';

const [url, out = 'data/fire-motion'] = process.argv.slice(2);
const tmp = 'data/fire-motion/frames';
for (const dir of [out, tmp]) mkdirSync(dir, { recursive: true });
const browser = await launch();

// Shoot two fixed views AFTER each real game frame. Hold the first projection,
// including its lens, for the entire take. Never step while an observer is bound.
function record(frame) {
  const { camera, battle, post } = window.__seer;
  window.cast(426 + Math.round((frame + 9) * 1000 / 60));
  if (frame < 0) return;
  const original = camera.clone(false);
  const center = battle.session.enemyStart;
  if (!frame) {
    const front = camera.position.clone().sub(center).setY(0).normalize();
    const target = center.clone();
    target.y += 5.04;
    const distance = 5.96 / Math.tan(camera.fov * Math.PI / 360);
    window.observers = [front, front.clone().set(front.z, 0, -front.x)].map(dir => {
      const observer = camera.clone(false);
      observer.position.copy(target).addScaledVector(dir, distance);
      observer.lookAt(target);
      observer.updateMatrixWorld();
      return observer;
    });
  }
  try {
    const images = window.observers.map(observer => {
      camera.copy(observer, false);
      post.render();
      return post.renderer.domElement.toDataURL('image/jpeg', 0.985).split(',')[1];
    });
    const top = center.clone();
    top.y += 2 * battle.effects.flame.scale.y - 0.08;
    const projectedTop = Math.round((1 - top.project(window.observers[0]).y) * 960);
    return { images, projectedTop, fov: window.observers[0].fov };
  } finally {
    camera.copy(original, false);
  }
}

try {
  const { page, close } = await fixture(browser, url, { width: 540, height: 960, dpr: 2 });
  await page.evaluate(() => { for (let i = 1; i <= 25; ++i) window.cast(1000 * i / 60); });
  const names = ['front', 'side'], frames = [];
  for (let i = -9; i < 60; ++i) {
    const shot = await page.evaluate(record, i);
    if (!shot) continue;
    const { images, ...projection } = shot;
    frames.push(projection);
    for (const [j, view] of names.entries()) {
      writeFileSync(`${tmp}/${view}-${i}.jpg`, Buffer.from(images[j], 'base64'));
    }
  }
  assert.equal(frames.length, 60);
  assert(frames.every(f => f.projectedTop > 80), "Clipped crown");
  // The sheets are actual video source frames. Crop only, with the same
  // scale throughout each strip. The crown crop follows its projected top.
  const strips = [
    ['growth', '火舌生长与回缩', [0, 4, 7, 11, 21, 27], 292, 690, 310, 712],
    ['split', '火团断裂与汇合', [12, 14, 16, 18, 19, 21], 314, 707, 248, 562],
    ['crown', '火冠呼吸', [1, 11, 28, 40], 302, null, 476, 480],
  ];
  for (const [key, title, ticks, x, y, w, h] of strips) {
    const images = ticks.map(i => ({
      i, top: y ?? frames[i].projectedTop - 65,
      jpeg: readFileSync(tmp + '/front-' + i + '.jpg').toString('base64'),
    }));
    const sheet = await page.evaluate(async ({ images, title, x, w, h }) => {
      const canvas = document.createElement('canvas');
      canvas.width = (w + 8) * images.length + 48;
      canvas.height = h + 168;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0c1c2c';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#f4f8fc';
      ctx.font = '600 34px "PingFang SC", sans-serif';
      ctx.fillText(title, 28, 56);
      ctx.fillStyle = '#a9c2d5';
      ctx.textAlign = 'right';
      ctx.font = '24px "PingFang SC", sans-serif';
      ctx.fillText('烈焰冲撞　 /　 正面　 /　 60 fps', canvas.width - 28, 54);
      for (const [index, { i, top, jpeg }] of images.entries()) {
        const frame = new Image();
        frame.src = 'data:image/jpeg;base64,' + jpeg;
        await frame.decode();
        const left = 28 + index * (w + 8);
        ctx.drawImage(frame, x, top, w, h, left, 84, w, h);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#ffb252';
        ctx.font = 'bold 28px monospace';
        ctx.fillText('F' + String(i).padStart(2, '0'), left + 4, h + 134);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#c1d8ea';
        ctx.font = '24px monospace';
        ctx.fillText('+' + Math.round((i + 9) * 1000 / 60) + ' ms', left + w - 4, h + 134);
      }
      return canvas.toDataURL('image/jpeg', 0.97).split(',')[1];
    }, { images, title, x, w, h });
    writeFileSync(out + '/' + key + '.jpg', Buffer.from(sheet, 'base64'));
  }
  await close();
  writeFileSync(tmp + '/projection.json', JSON.stringify(frames));
  for (const view of names) {
    const dest = out + '/' + view + '.mp4';
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '60', '-i', tmp + '/' + view + '-%d.jpg',
      '-frames:v', '60', '-c:v', 'libx264', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', dest]);
    const decode = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', dest, '-f', 'framemd5', '-'], { encoding: 'utf8' });
    assert.equal(decode.split('\n').filter(s => s.startsWith('0,')).length, 60);
    console.log(view, frames[0].fov, '60 frames');
  }
} finally { await browser.close(); }
