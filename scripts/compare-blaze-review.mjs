// node scripts/compare-blaze-review.mjs <before frames> <after frames> <evidence directory>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const [before, after, out] = process.argv.slice(2);
const frames = dir => JSON.parse(readFileSync(dir + '/frames.json', 'utf8'));
const timeline = frames(before);
assert.equal(timeline.length, 94);
assert.deepEqual(frames(after), timeline);
mkdirSync(out, { recursive: true });
const ff = args => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { maxBuffer: 3000000 });
const font = 'drawtext=fontfile=/System/Library/Fonts/Helvetica.ttc:fontcolor=white:box=1:boxcolor=0x081c29@0.83';
for (const view of ['player', 'near', 'front', 'side', 'low']) {
  ff(['-i', before + '/' + view + '-%d.jpg', '-vf',
    'scale=129:172,' + font + ":fontsize=12:text='%{n}',tile=12x8:padding=1",
    '-q:v', '2', '-frames:v', '1', out + '/baseline-' + view + '.jpg']);
}
const pair = (view, i, file) => {
  const clip = i === null;
  const inputs = [before, after].flatMap(dir => clip
    ? ['-framerate', '60', '-start_number', '18', '-i', dir + '/' + view + '-%d.jpg']
    : ['-i', dir + '/' + view + '-' + i + '.jpg']);
  const label = font + ':fontsize=24:boxborderw=9:y=23';
  const stamp = clip ? '' : '    +' + timeline[i].age + ' ms';
  const filter = '[0:v][1:v]hstack,' + label + ':x=24:text=MAIN' + stamp + ',' + label + ':x=744:text=A111' + stamp;
  const encode = clip ? ['-frames:v', '60', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
    : ['-frames:v', '1', '-q:v', '2'];
  ff([...inputs, '-filter_complex', filter, ...encode, out + '/' + file]);
};
pair('near', 27, 'root.jpg');
pair('player', 30, 'filaments.jpg');
pair('near', 39, 'burn.jpg');
pair('near', 69, 'skirt.jpg');
pair('side', 69, 'cinders.jpg');
pair('low', 57, 'low.jpg');
pair('front', null, 'front.mp4');
pair('profile', null, 'side.mp4');

// All regions are measured on unlabelled source captures, at native resolution.
function measure(dir, file, [x, y, w, h], accept) {
  const rgb = ff(['-i', dir + '/' + file + '.jpg', '-vf', ['crop=' + w, h, x, y].join(':'),
    '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  assert.equal(rgb.length, w * h * 3);
  const rows = [];
  let gradient = 0, pairs = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    if (!accept(rgb[i], rgb[i + 1], rgb[i + 2])) continue;
    rows.push(Math.floor(i / (3 * w)));
    // Three-pixel horizontal contrast, excluding transitions to the background.
    if (i / 3 % w >= 3 && accept(rgb[i - 9], rgb[i - 8], rgb[i - 7])) {
      gradient += Math.abs(rgb[i + 1] - rgb[i - 8]);
      pairs++;
    }
  }
  const q = p => rows[Math.floor(rows.length * p)];
  assert(pairs > 0);
  return { pixels: rows.length, fraction: +(rows.length / (w * h)).toFixed(4),
    span90: q(0.95) - q(0.05), greenContrast: +(gradient / pairs).toFixed(3) };
}
const metrics = [before, after].map(dir => ({
  blue: measure(dir, 'near-27', [0, 650, 360, 310], (r, g, b) => b > r + 20 && b > 165),
  column: measure(dir, 'player-30', [268, 224, 180, 458], (r, g, b) => r > 195 && r - b > 90),
  sparks: measure(dir, 'side-69', [244, 162, 232, 360], (r, g, b) => r > 210 && g > 135 && r - b > 40),
  glow: measure(dir, 'near-69', [0, 520, 200, 320], (r, g, b) => r > 235 && g > 150 && r - b > 70),
}));
writeFileSync(out + '/pixels.json', JSON.stringify({ before: metrics[0], after: metrics[1] }, null, 2) + '\n');
