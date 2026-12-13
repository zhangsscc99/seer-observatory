// node scripts/check-blaze-redesign.mjs <baseline URL> <candidate URL> <capture directory>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture, launch } from './blaze-fixture.mjs';
import { sampleRings } from './fire-rings.mjs';
import { measureFlame } from '../e2e/ocean-star-battle-vfx.mjs';

const [base, next, out] = process.argv.slice(2);
assert(base && next && base !== next && out);
mkdirSync(out, { recursive: true });
const browser = await launch();
const report = { chrome: browser.version(), runs: {}, angles: [], ring: {}, coverage: {} };

// Unwrap the actual ring material into 360 spokes, retaining its alpha and
// noise. Count the combined radial extent of burning patches, excluding gaps.
function ringWidth() {
  const { camera, post, battle } = window.__seer;
  const { renderer } = post, gl = renderer.getContext();
  const { ring, flame } = battle.effects;
  const probe = ring.material.clone(), original = flame.material;
  probe.uniforms = ring.material.uniforms;
  probe.side = original.side; // Project one side of the box to avoid blending each spoke twice.
  probe.vertexShader = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
  probe.fragmentShader = probe.fragmentShader.replace('varying vec3 vLocal;', 'vec3 vLocal;')
    .replace('void main() {', `void main() {
      float a = gl_FragCoord.y * 6.2831853 / 360.0;
      vLocal = vec3(cos(a), 0.0, sin(a)) * (0.52 + gl_FragCoord.x * 0.48 / 256.0);`)
    .replace('vec4(flame, uOpacity * edge', 'vec4(vec3(heat), uOpacity * edge');
  if (!probe.fragmentShader.includes('vec4(vec3(heat)')) throw Error('Unexpected ring shader');
  const pixels = new Uint8Array(360 * 256 * 4);
  const mask = camera.layers.mask, clear = renderer.getClearColor(ring.material.uniforms.uColor.value.clone());
  const alpha = renderer.getClearAlpha(), viewport = renderer.getViewport(battle.effects.light.clone());
  try {
    flame.material = probe;
    camera.layers.mask = flame.layers.mask;
    renderer.setClearColor(0, 0);
    renderer.setViewport(0, 0, Math.ceil(256 / renderer.getPixelRatio()), Math.ceil(360 / renderer.getPixelRatio()));
    renderer.clear();
    renderer.render(flame, camera);
    gl.readPixels(0, 0, 256, 360, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  } finally {
    renderer.setClearColor(clear, alpha);
    renderer.setViewport(viewport);
    camera.layers.mask = mask;
    flame.material = original;
    probe.dispose();
  }
  const widths = [];
  for (let y = 0; y < 360; y++) {
    let count = 0;
    for (let x = 0; x < 256; x++) if (pixels[4 * (y * 256 + x)] >= 128) count++;
    widths.push(count / 256 * 0.48 * ring.scale.x);
  }
  widths.sort((a, b) => a - b);
  return [0.1, 0.5, 0.9].map(q => +widths[Math.floor(360 * q)].toFixed(4));
}

function read(ms) {
  const { camera, battle, oceanStar } = window.__seer;
  window.cast(ms);
  const fx = battle.inspectEffects();
  const poses = oceanStar.pets.battleBodies().flatMap(body => body.matrixWorld.elements);
  const { hp, hit } = battle.session.rounds;
  return [ms, camera.fov, ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements,
    ...poses, hp.enemy ?? hp.beier, hit?.damage, fx.motion?.phase, fx.motion?.hitstop];
}

try {
  for (const [mode, opts] of Object.entries({ normal: {}, knockout: { hp: 9 }, reduced: { reducedMotion: 'reduce' } })) {
    const times = new Set([0, 224, 376, 426, 563, 564, 612, 676, 743, 810, 912, 1312, 1836]);
    for (let t = 0; t < 426; t += 1000 / 60) times.add(Math.round(t));
    for (let i = 0; i < 85; i++) times.add(426 + Math.round(i * 1000 / 60));
    const probes = new Set(Array.from({ length: 31 }, (_, i) => 426 + Math.round(i * 1000 / 30)));
    const traces = [];
    for (const url of [base, next]) {
      const { page, close } = await fixture(browser, url, { dpr: 2, ...opts });
      const trace = [];
      for (const ms of [...times].sort((a, b) => a - b)) {
        trace.push(await page.evaluate(read, ms));
        if (url === next && mode === 'normal') {
          if (probes.has(ms)) {
            report.angles.push([ms, ...await sampleRings(page)]);
            // The legacy probe assumes DPR 1. Restore this fixture's CSS viewport.
            await page.evaluate(() => window.__seer.post.renderer.setViewport(0, 0, innerWidth, innerHeight));
          }
          if ([612, 676, 743, 912].includes(ms)) report.ring[ms] = await page.evaluate(ringWidth);
          if ([693, 826, 926].includes(ms)) report.coverage[ms] = await measureFlame(page);
        }
      }
      traces.push(trace);
      await close();
    }
    const hashes = traces.map(t => createHash('sha256').update(JSON.stringify(t)).digest('hex'));
    report.runs[mode] = { samples: times.size, hashes };
    console.log(mode, hashes);
    assert.deepEqual(traces[1], traces[0], mode);
  }
  assert.equal(report.angles.length, 31);
  assert.equal(report.angles.at(-1)[0] - report.angles[0][0], 1000);
  report.turnDegrees = [1, 2].map(k => +report.angles.slice(1).reduce((sum, row, i) =>
    sum + ((row[k] - report.angles[i][k] + 270) % 180) - 90, 0).toFixed(2));
  console.log('turn', report.turnDegrees, 'ring', report.ring, 'coverage', report.coverage);
  writeFileSync(out + '/checks.json', JSON.stringify(report, null, 2));
  assert(report.turnDegrees.every(turn => turn >= 360));
  assert.equal(Object.keys(report.ring).length, 4);
  assert(Object.values(report.ring).every(([, width]) => width > 0));
} finally {
  await browser.close();
}
