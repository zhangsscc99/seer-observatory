// node scripts/measure-fire-motion.mjs <A104 URL> <A105 URL> [output directory]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, fixture } from './blaze-fixture.mjs';

const [base, next, out = 'data/fire-motion'] = process.argv.slice(2);
assert(base && next && base !== next);
mkdirSync(out, { recursive: true });
const browser = await launch();
const width = 256, height = 896;
const limits = { areaPct: 15, lateralPct: 5, curvaturePct: 20, maxOverMedian: 1.6 };
const report = { chrome: browser.version(), width, height, limits };

// Keep the live density, lighting, extinction, step count and sampling pattern.
// Parallel rays fill a fixed cylinder in image space. No scene depth, particles,
// camera curves, cast-wide fade, or apparent motion from the A104 descent.
function measure({ width, height }) {
  const { post, camera, battle } = window.__seer;
  const { renderer } = post;
  const fire = battle.effects.flame, original = fire.material;
  const probe = original.clone();
  probe.uniforms = original.uniforms;
  probe.vertexShader = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
  probe.fragmentShader = original.fragmentShader
    .replace(/vec3 ray = normalize\(vRay\);[\s\S]*?float surface = sceneZ\(\) \/ viewCos;/, `
      vec2 uv = gl_FragCoord.xy / vec2(${width}.0, ${height}.0) * 2.0 - 1.0;
      vec3 ray = -normalize(vec3(1.0, 0.0, 0.148));
      vec3 eye = vec3(-ray.z * uv.x, uv.y, ray.x * uv.x) * uSize - 4.0 * ray;
      float viewCos = 1.0, surface = 100.0;`)
    .replace('vec4(radiance, 1.0 - trans) * uOpacity', 'vec4(1.0 - trans, radiance.r / 4.6, radiance.g / 2.7, 1.0)');
  if (!probe.fragmentShader.includes('surface = 100.0;') || !probe.fragmentShader.includes('1.0 - trans, radiance')) {
    throw Error('Unknown volume shader');
  }
  const gl = renderer.getContext();
  const size = width * height;
  let previous;
  const mask = camera.layers.mask;
  const rows = [];
  try {
    for (let i = 0; i < 69; ++i) {
      const ms = Math.round(i * 1000 / 60);
      window.cast(426 + ms);
      if (i < 9) continue;
      const pixels = new Uint8Array(4 * size);
      fire.material = probe;
      camera.layers.mask = fire.layers.mask;
      renderer.setViewport(0, 0, width, height);
      renderer.render(fire, camera);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      camera.layers.mask = mask;
      fire.material = original;

      let area = 0, sx = 0, sy = 0, opacity = 0, light = 0;
      const left = [], right = [];
      for (let y = 0; y < height; y++) {
        let lo = width, hi = -1;
        for (let x = 0; x < width; x++) {
          const j = 4 * (x + y * width);
          if (previous) {
            opacity += Math.abs(previous[j] - pixels[j]);
            light += Math.abs(previous[j + 1] - pixels[j + 1]) + Math.abs(previous[j + 2] - pixels[j + 2]);
          }
          if (pixels[j] < 64) continue;
          ++area;
          sx += x + 0.5;
          sy += y + 0.5;
          lo = Math.min(lo, x);
          hi = x;
        }
        left.push(lo);
        right.push(hi);
      }
      // Suppress one-pixel fray. Measure absolute changes of tangent
      // direction per unit of arc at 8px intervals, ignoring the two caps.
      let turn = 0, arc = 0;
      for (const edge of [left, right]) {
        let lastX, lastAngle;
        for (let y = 40; y < height - 40; y += 8) {
          const samples = edge.slice(y - 4, y + 5).sort((a, b) => a - b);
          const x = samples[4];
          if (x < 0 || x >= width) { lastX = lastAngle = undefined; continue; }
          if (lastX !== undefined) {
            const angle = Math.atan2(x - lastX, 8);
            if (lastAngle !== undefined) {
              turn += Math.abs(angle - lastAngle);
              arc += Math.hypot(x - lastX, 8);
            }
            lastAngle = angle;
          }
          lastX = x;
        }
      }
      if (!area || !arc) throw Error('Empty fire probe');
      // Independently check that the middle tongue physically separates in
      // 3D, not just in projection. Read the actual half floats sent to GL.
      const profile = original.uniforms.uSpine?.value.image;
      let spine;
      if (profile) {
        const joints = new Float16Array(profile.data.buffer);
        const n = profile.width;
        const row = original.uniforms.uSpineTime.value * profile.height - 0.5;
        const lo = Math.floor(row), mix = row - lo;
        const sample = (j, field) => {
          const p = 4 * ((lo + field * profile.height / 2) * n + j) + 2;
          return joints[p] * (1 - mix) + joints[p + 4 * n] * mix;
        };
        const runs = [];
        let open = false;
        for (let j = Math.ceil(0.335 * (n - 1)); j <= 0.616 * (n - 1); j++) {
          const active = sample(j, 1) > 0.045;
          if (active && !open) runs.push([j, j]);
          if (active) runs.at(-1)[1] = j;
          open = active;
        }
        spine = { runs, crown: sample(Math.round(0.94 * (n - 1)), 0) };
      }
      rows.push({ frame: i - 9, ms, area, x: sx / area, y: sy / area, curvature: 100 * turn / arc, spine,
        opacityMAD: previous ? opacity / (255 * size) : null, lightMAD: previous ? light / (510 * size) : null });
      previous = pixels;
    }
  } finally {
    camera.layers.mask = mask;
    fire.material = original;
    renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    probe.dispose();
  }
  return rows;
}

function summarize(rows) {
  const stats = {};
  for (const key of ['area', 'x', 'y', 'curvature', 'opacityMAD', 'lightMAD']) {
    const a = rows.map(r => r[key]).filter(v => v !== null).sort((a, b) => a - b);
    const mean = a.reduce((s, v) => s + v, 0) / a.length;
    const range = a.at(-1) - a[0], median = a[Math.floor(a.length / 2)];
    stats[key] = { min: a[0], max: a.at(-1), mean, range, rangePct: 100 * range / mean,
      median, p95: a[Math.ceil(a.length * 0.95) - 1], maxOverMedian: a.at(-1) / median };
  }
  stats.lateralPct = 100 * stats.x.range / width;
  return stats;
}

try {
  for (const [name, url] of [['a104', base], ['a105', next]]) {
    const { page, close } = await fixture(browser, url, { width: 390, height: 960 });
    await page.evaluate(() => { for (let i = 1; i <= 25; ++i) window.cast(1000 * i / 60); });
    const rows = await page.evaluate(measure, { width, height });
    await close();
    const stats = summarize(rows);
    console.log(name, stats);
    report[name] = { stats, rows };
  }
  writeFileSync(out + '/motion.json', JSON.stringify(report, (_, v) =>
    typeof v === 'number' ? +v.toFixed(7) : v, 2));
  const s = report.a105.stats;
  assert(s.area.rangePct >= limits.areaPct && s.lateralPct >= limits.lateralPct && s.curvature.rangePct >= limits.curvaturePct);
  assert(Math.max(s.opacityMAD.maxOverMedian, s.lightMAD.maxOverMedian) <= limits.maxOverMedian);
  const joints = report.a105.rows.map(r => r.spine);
  const split = joints.findIndex(j => j.runs.length === 3);
  assert(split > 0 && joints.slice(0, split).some(j => j.runs.length === 1)
    && joints.slice(split + 1).some(j => j.runs.length === 1), 'No complete split and return');
} finally { await browser.close(); }

// Shared axes across versions. Plot every sample, with no temporal smoothing.
const series = [
  ['area', '轮廓面积', '千像素', 90, 140, 0.001, 0],
  ['x', '横向重心', '像素', 110, 140, 1, 0],
  ['curvature', '边缘曲率', '弧度 / 100 像素', 2, 4, 1, 1],
  ['opacityMAD', '相邻帧差', '不透明度 · %', 3, 8, 100, 1],
];
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="940" viewBox="0 0 1240 940">
<rect width="1240" height="940" rx="16" fill="#0c1c2c"/>
<style>text{font-family:'PingFang SC','Microsoft YaHei',sans-serif;font-size:17px;fill:#a9c2d5;font-variant-numeric:tabular-nums}.label{font-size:22px;fill:#f4f8fc;font-weight:600}</style>
<text x="44" y="55" class="label" style="font-size:31px">烈焰冲撞 · 火焰轮廓</text>
<text x="44" y="92">正面平行投影　256 × 896　｜　60 帧　｜　命中后 150–1,150 毫秒</text>`;
const versions = [['a104', '#6ac6e4'], ['a105', '#ffb252']];
for (const [j, [name, color]] of versions.entries()) {
  const x = 904 + j * 155;
  svg += `<path stroke="${color}" stroke-width="4" d="M${x} 59h42"/><text class="label" x="${x + 54}" y="67">${name.toUpperCase()}</text>`;
}
const x = frame => 252 + 15.6 * frame;
for (const [i, [key, title, unit, lo, hi, scale, decimals]] of series.entries()) {
  const top = 141 + i * 185;
  const y = v => top + (hi - v) / (hi - lo) * 140;
  svg += `<text x="44" y="${top + 61}" class="label">${title}</text><text x="44" y="${top + 93}">${unit}</text>`;
  for (const value of [lo, (lo + hi) / 2, hi]) {
    svg += `<path stroke="#304557" d="M252 ${y(value)}h936"/><text x="230" text-anchor="end" y="${y(value) + 6}">${value.toFixed(decimals)}</text>`;
  }
  for (let frame = 0; frame <= 60; frame += 10) {
    svg += `<path stroke="#263c51" d="M${x(frame)} ${top}v140"/>`;
    if (i === 3 && frame < 60) svg += `<text x="${x(frame)}" y="877" text-anchor="middle">F${String(frame).padStart(2, '0')}</text>`;
  }
  for (const [name, color] of versions) {
    const points = report[name].rows.filter(r => r[key] !== null).map(r => x(r.frame).toFixed(1) + ',' + y(r[key] * scale).toFixed(2));
    svg += `<polyline fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" points="${points.join(' ')}"/>\n`;
  }
}
writeFileSync(out + '/contours.svg', svg + '<text x="44" y="914">固定柱径和高度，保留火焰的旋转、局部形变和温度变化。F00 对应命中后 150 毫秒。</text></svg>\n');
