// node scripts/measure-blaze-release.mjs <old URL> <new URL> [output directory]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture, launch } from './blaze-fixture.mjs';

const [base, next, out = 'data/blaze-release'] = process.argv.slice(2);
assert(base && next && base !== next);
mkdirSync(out, { recursive: true });
const browser = await launch();
const settings = { width: 192, height: 620, span: 2.4, vertical: 9.92, bottom: -0.16, impact: 426, crest: 186 };
const result = { settings, chrome: browser.version(), tiers: {} };

// Measure the actual integrated fire, isolated from the moving player view,
// terrain and particles. Fixed world-space grid, including the cast-wide fade.
// R = opacity, G = linear luminance / 4, B = opacity x8 for faint tips.
function sample({ width, height, span, vertical, bottom, impact, crest, burn }) {
  const { camera, battle, post } = window.__seer;
  const { renderer } = post, gl = renderer.getContext();
  const fx = battle.effects, fire = fx.flame, original = fire.material;
  const probe = original.clone();
  probe.uniforms = original.uniforms;
  probe.vertexShader = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
  probe.fragmentShader = original.fragmentShader
    .replace(/vec3 ray = normalize\(vRay\);[\s\S]*?float surface = sceneZ\(\) \/ viewCos;/, `
      vec2 uv = gl_FragCoord.xy / vec2(${width}.0, ${height}.0);
      vec3 ray = -normalize(vec3(1.0, 0.0, 0.148));
      float x = (uv.x - 0.5) * ${span};
      float y = uv.y * ${vertical} + (${bottom}) + ${battle.session.enemyStart.y} - uCenter.y;
      vec3 eye = vec3(-ray.z * x, y, ray.x * x) - 4.0 * ray;
      float viewCos = 1.0, surface = 100.0;`)
    .replace('gl_FragColor = vec4(radiance, 1.0 - trans) * uOpacity;', `
      float alpha = (1.0 - trans) * uOpacity;
      float luminance = dot(radiance, vec3(0.2126, 0.7152, 0.0722)) * uOpacity;
      gl_FragColor = vec4(alpha, luminance * 0.25, alpha * 8.0, 1.0);`);
  if (!probe.fragmentShader.includes('surface = 100.0;') || !probe.fragmentShader.includes('float luminance')) {
    throw Error('Unexpected volume shader');
  }
  const pixels = new Uint8Array(width * height * 4);
  const frames = [], matrices = [], tail = [];
  const mask = camera.layers.mask, dpr = renderer.getPixelRatio();
  const viewport = renderer.getViewport(fx.light.clone());
  if (gl.drawingBufferHeight < height || gl.drawingBufferWidth < width) throw Error('Probe grid clipped');
  // Difference the actual player backbuffer with and without the particle
  // batch, without stepping simulation. Keep A104's 6/255 threshold.
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const on = new Uint8Array(4 * w * h), off = new Uint8Array(on.length);
  function particlePixels(mesh) {
    const visible = mesh.visible;
    try {
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, on);
      mesh.visible = false;
      post.render();
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, off);
    } finally { mesh.visible = visible; }
    let count = 0;
    for (let j = 0; j < on.length; j += 4) {
      if (Math.max(Math.abs(on[j] - off[j]), Math.abs(on[j + 1] - off[j + 1]), Math.abs(on[j + 2] - off[j + 2])) >= 6) count++;
    }
    return count;
  }
  const home = battle.session.enemyStart;
  // On low the first cleanup probe is +694 ms, between two video frames.
  const video = new Set(Array.from({ length: 43 }, (_, i) => impact + crest + Math.round(i * 1000 / 60)));
  const times = new Set([...video, impact, impact + burn - 250, impact + burn - 17, impact + burn, impact + burn + 50]);
  for (let t = 0; t < impact + crest; t += 1000 / 60) times.add(Math.round(t));
  for (let t = impact + crest + 717; t < impact + burn + 50; t += 1000 / 60) times.add(Math.round(t));
  try {
    for (const t of [...times].sort((a, b) => a - b)) {
      window.cast(t);
      matrices.push([t, camera.fov, ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements]);
      const ms = t - impact - crest;
      const pool = fx.particles, states = pool.states.slice(0, pool.count);
      if (t >= impact + burn - 250) {
        tail.push([t - impact - burn, pool.count, states.filter(p => p.kind === 'flame').length,
          fire.visible ? original.uniforms.uOpacity.value : 0, fx.light.w, particlePixels(pool.mesh)]);
      }
      if (!video.has(t)) continue;
      if (!fire.visible) throw Error('Volume ended early');
      fire.material = probe;
      camera.layers.mask = fire.layers.mask;
      renderer.setViewport(0, 0, Math.ceil(width / dpr), Math.ceil(height / dpr));
      renderer.render(fire, camera);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      renderer.setViewport(viewport);
      camera.layers.mask = mask;
      fire.material = original;

      let density = 0, light = 0, lo = height, hi = -1;
      for (let j = 0; j < pixels.length; j += 4) {
        density += pixels[j];
        light += pixels[j + 1];
        if (pixels[j + 2] < 8) continue;
        const y = Math.floor(j / (4 * width));
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
      if (hi < 0 || !light || hi === height - 1) throw Error('Empty or clipped probe');
      const y = fire.position.y - home.y;
      const rising = states.filter(p => p.orbit && ['ember', 'cinder', 'ash'].includes(p.kind));
      frames.push({ ms, bottom: y - fire.scale.y, top: y + fire.scale.y,
        visibleBottom: bottom + lo * vertical / height, visibleTop: bottom + (hi + 1) * vertical / height,
        density: density / (255 * width * height), light: 4 * light / (255 * width * height),
        minVy: rising.length ? Math.min(...rising.map(p => p.velocity.y)) : null, source: fx.light.w });
    }
  } finally {
    camera.layers.mask = mask;
    fire.material = original;
    renderer.setViewport(viewport);
    probe.dispose();
  }
  return { frames, matrices, tail };
}

function delta(frames, key) {
  return frames.slice(1).map((f, i) => f[key] - frames[i][key]);
}

try {
  for (const [tier, burn] of [['high', 1410], ['medium', 1270], ['low', 1130]]) {
    const entry = result.tiers[tier] = {};
    for (const version of ['before', 'after']) {
      const { page, close } = await fixture(browser, version === 'before' ? base : next, { tier });
      const { matrices, ...data } = await page.evaluate(sample, { ...settings, burn });
      await close();
      entry[version] = { ...data, cameraSamples: matrices.length,
        cameraHash: createHash('sha256').update(JSON.stringify(matrices)).digest('hex') };
      const frames = data.frames.filter(f => f.ms >= 200);
      console.log(tier, version, Object.fromEntries(['bottom', 'top', 'visibleBottom', 'visibleTop', 'density', 'light'].map(k =>
        [k, [frames[0][k], frames.at(-1)[k], Math.min(...delta(frames, k)), Math.max(...delta(frames, k))].map(v => +v.toFixed(6))])));
    }
    writeFileSync(out + '/release.json', JSON.stringify(result, (key, n) => typeof n === 'number' ? +n.toFixed(8) : n, 2));
  }
  writeFileSync(out + '/curves.svg', curves(result.tiers.high));
  for (const { before, after } of Object.values(result.tiers)) {
    assert.equal(before.cameraHash, after.cameraHash);
    const checks = after.frames.filter(f => f.ms >= 200);
    assert.equal(checks.length, 31);
    assert(checks.every(f => f.minVy > 0));
    for (const k of ['bottom', 'visibleBottom']) assert(after.frames.every(f => Math.abs(f[k] - after.frames[0][k]) <= 0.02), k);
    for (const k of ['top', 'visibleTop']) assert(delta(after.frames, k).every(d => d >= 0), k);
    for (const key of ['density', 'light', 'source']) assert(delta(checks, key).every(d => d < 0), key);
    assert(after.tail.some(([, , flames, opacity, , area]) => flames > 0 && !opacity && area > 0));
    for (const [t, ...values] of after.tail) if (t >= -17) assert(values.every(v => v === 0));
  }
} finally { await browser.close(); }

function curves({ before, after }) {
  const svg = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 844" width="1120" height="844">
<title>龙卷收势的可见高度、密度和亮度</title>
<rect width="1120" height="844" fill="#091d2a"/>
<g font-family="PingFang SC, Microsoft YaHei, sans-serif" fill="#c0d8e5" font-size="18">
<text x="48" y="58" font-size="32" fill="white" font-weight="600">烈焰冲撞　/　收势逐帧对照</text>
<text x="1072" y="56" text-anchor="end">高档　·　60 fps　·　首次满高为 0 ms</text>
<text x="48" y="103" fill="#ffbb67">━　A106</text><text x="180" y="103" fill="#8cbbd9">┄　A105</text>
<text x="1072" y="103" text-anchor="end">浅色背景为验收区间　200–700 ms</text>`];
  function chart(left, top, width, height, title, lines, ticks, min, max, step) {
    const x = ms => left + ms * width / 700;
    const y = v => top + height * (max - v) / (max - min);
    svg.push(`<text x="${left}" y="${top - 19}" fill="white" font-size="21">${title}</text>
<rect x="${x(200)}" y="${top}" width="${width * 5/7}" height="${height}" fill="#123043"/>`);
    for (const tick of ticks) svg.push(`<path d="M${left} ${y(tick)}h${width}" stroke="#315064"/>
<text x="${left - 12}" y="${y(tick) + 6}" text-anchor="end">${tick}</text>`);
    for (let i = 0; i <= 700; i += step) svg.push(`<text x="${x(i)}" y="${top + height + 26}" text-anchor="middle">${i}</text>`);
    for (const [frames, key, stroke, dash] of lines) {
      const points = frames.map(f => x(f.ms).toFixed(1) + ',' + y(f[key]).toFixed(2)).join(' ');
      svg.push(`<polyline points="${points}" fill="none" stroke="${stroke}" stroke-width="3.4" stroke-linejoin="round" stroke-dasharray="${dash}"/>`);
    }
  }
  const pair = key => [[before.frames, key, '#8cbbd9', '8 5'], [after.frames, key, '#ffbb67', 'none']];
  chart(87, 167, 964, 258, '可见顶边与底边高度（米）', [...pair('visibleTop'), [after.frames, 'visibleBottom', '#67d3bf', 'none']],
    [0, 2, 4, 6, 8, 10], -0.55, 10, 100);
  svg.push('<text x="1038" y="394" text-anchor="end" fill="#67d3bf">两版底边均为 −0.08 m</text>');
  chart(87, 535, 434, 215, '投影密度（平均不透明度）', pair('density'), [0, 0.1, 0.2, 0.3, 0.4], 0, 0.4, 100);
  chart(617, 535, 434, 215, '平均亮度（线性）', pair('light'), [0, 0.1, 0.2, 0.3], 0, 0.33, 100);
  svg.push('<text x="560" y="820" text-anchor="middle">收势时间（ms）　·　固定世界坐标投影　·　43 帧原始读数，未平滑</text></g></svg>');
  return svg.join('\n');
}
