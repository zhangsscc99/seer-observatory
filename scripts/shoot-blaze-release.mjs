// node scripts/shoot-blaze-release.mjs <old URL> <new URL> [output directory]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fixture, launch } from './blaze-fixture.mjs';

const [base, next, out = 'data/blaze-release'] = process.argv.slice(2);
assert(base && next && base !== next);
const frames = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 39, 42];
const ms = frame => Math.round(frame * 1000 / 60);
mkdirSync(out + '/frames', { recursive: true });
const tmp = mkdtempSync(tmpdir() + '/release-');
const browser = await launch();

// Save the unmodified player frame first. A locked wide view makes the
// entire plume measurable even when the player's lens clips the crown.
function record(elapsed) {
  const { camera, post, battle } = window.__seer;
  window.cast(426 + 186 + elapsed);
  const canvas = post.renderer.domElement;
  const jpeg = () => canvas.toDataURL('image/jpeg', 0.975).split(',')[1];
  const player = jpeg();
  const center = battle.session.enemyStart;
  if (elapsed === 0) {
    const observer = window.observer = camera.clone(false);
    const dir = camera.position.clone().sub(center).setY(0).normalize();
    const target = center.clone();
    target.y += battle.effects.flame.scale.y * 1.08;
    const distance = (target.y - center.y + 1.12) / Math.tan(camera.fov * Math.PI / 360);
    observer.position.copy(target).addScaledVector(dir, distance);
    observer.lookAt(target);
    observer.updateMatrixWorld();
  }
  const home = camera.clone(false);
  try {
    camera.copy(window.observer, false);
    post.render();
    return { player, wide: jpeg(), projection: [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements] };
  } finally { camera.copy(home, false); }
}

async function sheet({ shots }) {
  const canvas = document.createElement('canvas');
  const w = 342, h = 608, gap = 12;
  canvas.width = 4 * (w + gap) + 52;
  canvas.height = 3 * (h + 58) + 116;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#081c29';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#f5f9ff';
  ctx.font = '600 36px "PingFang SC", sans-serif';
  ctx.fillText('烈焰冲撞　/　龙卷收势', 32, 62);
  ctx.textAlign = 'right';
  ctx.font = '25px "PingFang SC", sans-serif';
  ctx.fillStyle = '#acc9d6';
  ctx.fillText('A106　 ·　固定全景　 ·　60 fps', canvas.width - 32, 60);
  for (const [i, { time, jpeg }] of shots.entries()) {
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + jpeg;
    await image.decode();
    const left = 32 + (w + gap) * (i % 4), top = 96 + (h + 58) * Math.floor(i / 4);
    ctx.drawImage(image, left, top, w, h);
    ctx.textAlign = 'left';
    ctx.font = '600 24px monospace';
    ctx.fillStyle = '#ffbe70';
    ctx.fillText('+' + time + ' ms', left + 4, top + h + 33);
  }
  return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
}

try {
  let fixed;
  for (const [label, url] of [['old', base], ['new', next]]) {
    const { page, close } = await fixture(browser, url, { width: 540, height: 960, dpr: 2 });
    await page.evaluate(() => {
      for (let t = 16; t < 426; t += 16) window.cast(t);
      for (let i = 0; i < 12; i++) window.cast(426 + Math.round(i * 1000 / 60));
    });
    for (let i = 0; i <= 75; i++) {
      const { projection, ...images } = await page.evaluate(record, ms(i));
      fixed ??= projection;
      assert.deepEqual(projection, fixed);
      for (const [view, image] of Object.entries(images)) {
        const path = tmp + '/' + label + '-' + view + '-' + i + '.jpg';
        writeFileSync(path, Buffer.from(image, 'base64'));
        if (label === 'new' && view === 'wide' && frames.includes(i)) {
          copyFileSync(path, out + '/frames/' + String(ms(i)).padStart(3, '0') + '.jpg');
        }
      }
    }
    if (label === 'new') {
      const shots = frames.map(i => ({ time: ms(i), jpeg: readFileSync(tmp + '/new-wide-' + i + '.jpg', 'base64') }));
      writeFileSync(out + '/sequence.jpg', Buffer.from(await page.evaluate(sheet, { shots }), 'base64'));
    }
    await close();
    console.log(label, '76 frames');
  }
  const input = prefix => ['-framerate', '60', '-i', tmp + '/' + prefix + '-%d.jpg'];
  const encode = (name, args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args,
    '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out + '/' + name + '.mp4']);
  encode('release', input('new-wide'));
  for (const view of ['wide', 'player']) {
    const tag = 'drawtext=fontfile=/System/Library/Fonts/Helvetica.ttc:fontsize=32:fontcolor=white:box=1:boxcolor=0x081c29@0.85:boxborderw=12:y=28';
    encode(view === 'wide' ? 'comparison' : 'player', [...input('old-' + view), ...input('new-' + view), '-filter_complex',
      '[0:v][1:v]hstack,scale=1440:1280,' + tag + ':x=30:text=A104,' + tag + ':x=750:text=A106']);
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
