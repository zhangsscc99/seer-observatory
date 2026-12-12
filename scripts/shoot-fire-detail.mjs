// Run against a production server. The camera changes only during readback.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { findTapPoint, startBattle } from '../e2e/ocean-star-battle.mjs';
import { at, withClock } from '../e2e/ocean-star-battle-vfx.mjs';

const out = process.argv[2] ?? 'data/fire-detail';
const surface = process.argv.includes('--surface');
const angles = [];
const tracks = new Map();
const clip = process.argv.includes('--clip');
mkdirSync(out, { recursive: true });
const args = process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal'] :
  ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
// Unwrap the live shader's fuel/temperature field into two horizontal rings.
// The camera and postprocessing never enter the phase measurement.
async function sampleRings(page) {
  return page.evaluate(() => {
    const { camera, post } = window.__seer;
    const { renderer } = post;
    const fire = post.scene.getObjectByName('fire-volume');
    const original = fire.material;
    const probe = original.clone();
    probe.uniforms = original.uniforms;
    probe.vertexShader = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
    probe.fragmentShader = original.fragmentShader.split('void main()')[0] + `
      void main() {
        float angle = gl_FragCoord.x * 6.2831853 / 360.0;
        float h = gl_FragCoord.y < 1.0 ? 0.21 : 0.79;
        float signal = 0.0;
        for (int i = 0; i < 15; ++i) {
          float r = 0.35 + 0.04 * float(i);
          vec4 f = combustion(vec3(r * cos(angle), h, r * sin(angle)));
          signal += f.x * clamp(f.y, 0.0, 1.0);
        }
        gl_FragColor = vec4(vec3(signal / 15.0), 1.0);
      }`;
    const mask = camera.layers.mask;
    const gl = renderer.getContext();
    const pixels = new Uint8Array(360 * 2 * 4);
    try {
      fire.material = probe;
      camera.layers.mask = fire.layers.mask;
      renderer.setViewport(0, 0, 360, 2);
      renderer.render(fire, camera);
      gl.readPixels(0, 0, 360, 2, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } finally {
      camera.layers.mask = mask;
      fire.material = original;
      probe.dispose();
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    }
    // Second harmonic locates the two arms, modulo 180 degrees.
    return [0, 1].map(row => {
      let x = 0, y = 0;
      for (let i = 0; i < 360; i++) {
        const v = pixels[(360 * row + i) * 4];
        x += v * Math.cos(i * Math.PI / 90);
        y += v * Math.sin(i * Math.PI / 90);
      }
      if (Math.hypot(x, y) < 1) throw new Error('Missing spiral signal');
      return Math.atan2(y, x) * 90 / Math.PI;
    });
  });
}

const browser = await chromium.launch({ channel: 'chrome', args });
try {
  for (const slot of clip ? [1] : surface ? [3] : [3, 1]) {
    const viewport = clip ? { width: 540, height: 960 } : { width: 960, height: 540 };
    const page = await browser.newPage({ viewport, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(process.env.SEER_URL ?? 'http://127.0.0.1:3029/seer/', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
    await page.evaluate(async () => {
      const { oceanStar, cam, setQuality } = window.__seer;
      oceanStar.resetToSpawn(cam);
      await setQuality('high');
    });
    await startBattle(page, await findTapPoint(page, 0));
    await page.evaluate(() => { window.__seer.battle.session.rounds.random = () => 0; });
    await withClock(page, slot, async () => {
      // Controlled contact fixture. Only the cast origin moves, never the water plane.
      if (surface) await page.evaluate(() => {
        const { battle, oceanStar } = window.__seer;
        battle.session.enemyStart.y = oceanStar.mats.shared.uWaterSurfaceY.value - 2.48;
      });
      for (const t of clip ? Array.from({ length: 31 }, (_, i) => 570 + i * 1000 / 30) : [688, 956]) {
        const state = await at(page, t);
        const { shots, particles, info } = await page.evaluate(({ slot, t, clip, surface }) => {
          const { camera, post, battle, oceanStar } = window.__seer;
          const center = battle.session.enemyStart.clone();
          const fire = post.scene.getObjectByName('fire-volume');
          const h = fire.scale.y * 2;
          const home = camera.position.clone(), rotation = camera.quaternion.clone();
          const { fov } = camera;
          const light = oceanStar.mats.shared.uFireLight.value;
          const dir = home.clone().sub(center).setY(0).normalize();
          const side = dir.clone().set(dir.z, 0, -dir.x);
          const shots = {};
          function shot(id, y, distance, lift, angle, shift = 0, heat = true) {
            const target = center.clone().addScaledVector(side, shift);
            target.y += y;
            camera.position.copy(target).addScaledVector(dir, distance).y += lift;
            camera.lookAt(target);
            camera.fov = angle;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            post.setFireRefraction(heat ? light : undefined, t / 1000);
            post.render();
            shots[id] = post.renderer.domElement.toDataURL('image/jpeg', 0.97).split(',')[1];
          }
          try {
            if (clip) shot(String(Math.round((t - 570) * 0.03)).padStart(2, '0'), 4.98, 11.2, 0, 54);
            else if (surface) shot('water-' + t, 2.26, 3.55, -0.64, 41, 0.31);
            else if (slot === 3) {
              if (t === 688) {
                shot('wheel', 1.52, 1.88, 0.1, 53);
                shot('base', 0.32, 1.72, 0.07, 29, 0.69);
              } else {
                shot('steam', 0.31, 2.55, 0.13, 30, -0.66);
                shot('root', 0.41, 1.84, 0.19, 35, 0.48);
              }
            } else if (t === 688) {
              shot('column', h * 0.49, h * 1.12, 0, 51);
              shot('crown', h * 0.89, 1.18, 1.59, 74);
              shot('heat', 1.07, 1.94, 0.05, 40, 0.62);
              shot('heat-off', 1.07, 1.94, 0.05, 40, 0.62, false);
            } else shot('smoke', h * 0.61, 1.94, 0.16, 51, -0.47);
          } finally {
            camera.position.copy(home);
            camera.quaternion.copy(rotation);
            camera.fov = fov;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            post.setFireRefraction(light, t / 1000);
          }
          const particles = [];
          if (clip) {
            const mesh = fire.parent.children.find(m => m.geometry.isInstancedBufferGeometry);
            const { aCenter, aLife } = mesh.geometry.attributes;
            for (let i = 0; i < mesh.geometry.instanceCount; ++i) {
              if (aLife.getZ(i) !== 1) continue;
              particles.push([aLife.getW(i), Math.atan2(aCenter.getZ(i) - center.z, aCenter.getX(i) - center.x),
                aCenter.getY(i) - center.y]);
            }
          }
          return { shots, particles, info: { h, center: center.toArray(), water: oceanStar.mats.shared.uWaterSurfaceY.value } };
        }, { slot, t, clip, surface });
        for (const [id, data] of Object.entries(shots)) writeFileSync(out + '/' + id + '.jpg', Buffer.from(data, 'base64'));
        if (clip) {
          angles.push(await sampleRings(page));
          for (const [id, angle, height] of particles) {
            if (!tracks.has(id)) tracks.set(id, []);
            tracks.get(id).push([t, angle, height]);
          }
        }
        console.log(slot, t, info, state.fx.particles);
      }
    });
    if (clip) {
      const degrees = [0, 1].map(k => angles.slice(1).reduce((total, pair, i) =>
        total + ((pair[k] - angles[i][k] + 270) % 180) - 90, 0));
      const ember = [...tracks.values()].sort((a, b) => b.length - a.length)[0];
      const arc = ember.slice(1).reduce((total, point, i) => {
        const d = point[1] - ember[i][1];
        return total + Math.atan2(Math.sin(d), Math.cos(d)) * 180 / Math.PI;
      }, 0);
      const rise = ember.at(-1)[2] - ember[0][2];
      console.log('Longest ember track, degrees and metres', arc, rise);
      if (arc < 180 || rise <= 0) throw new Error('Missing upward ember orbit');
      writeFileSync(out + '/phase.json', JSON.stringify({ degrees, angles, arc, rise, ember }, null, 2));
      console.log('Lower and upper rotation in degrees', degrees);
      if (degrees.some(d => d < 360)) throw new Error('Less than one full positive turn');
    }
    await page.close();
    if (errors.length) throw new Error(errors.join('\n'));
  }
} finally {
  await browser.close();
}
