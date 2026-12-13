// node scripts/a117-compare.mjs data/before data/exposure-frames data/after > data/pixels.json
// Separate the requested exposure correction from any change caused by optimization.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const dirs = process.argv.slice(2);
assert.equal(dirs.length, 3);
const [before, corrected, after] = dirs.map(dir => JSON.parse(readFileSync(dir + '/frames.json')));
const results = [];
for (const { id, samples, size } of after) {
  for (const table of [before, corrected]) {
    const match = table.find(row => row.id === id);
    assert.deepEqual(match.size, size);
    assert.deepEqual(match.samples.map(s => s.pose), samples.map(s => s.pose));
  }
  const pixels = size[0] * size[1];
  for (const { frame, pose, ms } of samples) {
    if (!pose) continue;
    const [old, fix, latest] = dirs.map(dir => execFileSync('ffmpeg', [
      '-loglevel', 'error', '-i', dir + '/' + id + '/' + frame + '.png', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-',
    ], { maxBuffer: pixels * 4 }));
    function diff(ref) {
      assert.equal(ref.length, pixels * 3);
      assert.equal(latest.length, ref.length);
      const histogram = new Uint32Array(256);
      let over = 0;
      for (let i = 0; i < ref.length; i += 3) {
        const d = Math.max(Math.abs(ref[i] - latest[i]), Math.abs(ref[i+1] - latest[i+1]), Math.abs(ref[i+2] - latest[i+2]));
        histogram[d]++;
        if (d > 8) over++;
      }
      let p99 = 0, count = histogram[0];
      while (count < pixels * 0.99) count += histogram[++p99];
      const over8 = over / pixels;
      return { p99, over8, pass: p99 <= 3 && over8 <= 0.005 };
    }
    results.push({ id, frame, ms, original: diff(old), exposureOnly: diff(fix) });
  }
}
console.log(JSON.stringify(results, null, 2));
if (results.some(s => !s.exposureOnly.pass || !s.original.pass)) process.exitCode = 1;
