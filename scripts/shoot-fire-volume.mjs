// With a production build served at SEER_URL, sample the WebGL output without DOM overlays.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { findTapPoint, startBattle } from '../e2e/ocean-star-battle.mjs';
import { at, measureFlame, withClock } from '../e2e/ocean-star-battle-vfx.mjs';

// Compare two capture directories with --compare <before> <after>.
if (process.argv[2] === '--compare') {
  const rows = process.argv.slice(3, 5).flatMap(dir => ['wheel', 'blaze'].map(skill => {
    const samples = JSON.parse(readFileSync(`${dir}/${skill}/metrics.json`, 'utf8'));
    const { shape, metrics, fx, frameMs } = samples[0];
    const rock = samples[2].metrics;
    return {
      dir, skill, steps: fx.volumeSteps ?? 0, sheets: fx.flames ?? 0,
      frameMs: frameMs?.toFixed(2), coveragePct: (100 * shape.coverage).toFixed(2),
      edgePx: metrics.edge?.median ?? '—',
      disparitySpanPx: metrics.parallax?.matches ? metrics.parallax.p90 - metrics.parallax.p10 : '—',
      heatPct: metrics.width ? (100 * metrics.gameHeatPixels / (metrics.width * metrics.height)).toFixed(2) : '—',
      rockGain: rock.rock ? (rock.rock - rock['rock-off']).toFixed(2) : '—',
    };
  }));
  console.table(rows);
  process.exit(0);
}

const out = process.argv[2] ?? 'data/a97';
const portrait = process.argv.includes('--portrait');
const macro = process.argv.includes('--macro');
const viewport = portrait ? { width: 390, height: 844 } : { width: 960, height: 540 };
const skills = [[3, 'wheel'], [1, 'blaze']];
const args = process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal'] :
  ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

async function capture(page, dir, name, t) {
  const { shots, metrics } = await page.evaluate(({ name, t, macro }) => {
    const { camera, post, battle, oceanStar } = window.__seer;
    const light = oceanStar.mats.shared.uFireLight.value;
    const fire = post.scene.getObjectByName('battle-skill-effects').children.find(m => m.isInstancedMesh || m.name === 'fire-volume');
    const canvas = post.renderer.domElement;
    const copy = document.createElement('canvas');
    const { width, height } = canvas;
    copy.width = width;
    copy.height = height;
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    const shots = {}, metrics = { width, height };
    const home = camera.position.clone(), rotation = camera.quaternion.clone();
    const { fov } = camera;
    const center = battle.session.enemyStart.clone();
    const power = light.w;
    // At macro distances a 30 cm step hides many of the original wisps.
    // Compare pairs at a smaller baseline and leave the standard A97 pass unchanged.
    const baseline = macro ? 0.08 : 0.30;
    // Match green-channel structure along horizontal epipolar lines. Use the
    // fire-off view to reject background, glints and stationary UI on both eyes.
    function disparity(left, right, distance) {
      const offsets = [];
      const isFire = ({ on, off }, i) => on[i] - on[i + 2] > 36 &&
        on[i] - off[i] + off[i + 2] - on[i + 2] >= 24;
      const search = Math.ceil(2 * metrics.focalPx * baseline / distance);
      for (let y = 20; y < height - 20; y += 20) for (let x = search + 20; x < width - 20; x += 20) {
        const center = 4 * (y * width + x);
        if (!isFire(left, center)) continue;
        const scores = [];
        let best = 0, shift = 0;
        for (let dx = Math.floor(search / 4); dx <= search; dx++) {
          if (!isFire(right, center - dx * 4)) continue;
          let a = 0, b = 0, aa = 0, ab = 0, bb = 0, n = 0;
          for (let j = -18; j <= 18; j += 3) for (let k = -18; k <= 18; k += 3) {
            const i = center + (j * width + k) * 4;
            if (!isFire(left, i) || !isFire(right, i - 4 * dx)) continue;
            const u = left.on[i + 1], v = right.on[i - 4 * dx + 1];
            a += u; b += v; aa += u * u; ab += u * v; bb += v * v; n++;
          }
          if (n < 120) continue;
          const va = aa * n - a * a, vb = bb * n - b * b;
          if (Math.min(va, vb) < 100 * n * n) continue;
          const score = (ab * n - a * b) / Math.sqrt(va * vb);
          scores[dx] = score;
          if (score > best) { best = score; shift = dx; }
        }
        if (best > 0.91 && !scores.some((s, d) => Math.abs(d - shift) > 8 && s > best - 0.06)) offsets.push(shift);
      }
      offsets.sort((a, b) => a - b);
      const percentile = p => offsets[Math.floor(p * offsets.length)] ?? null;
      return { matches: offsets.length, p10: percentile(.1), median: percentile(.5), p90: percentile(.9) };
    }
    // Length of the first 24 -> 96 rise in added red-minus-blue from either edge.
    function edgeWidth({ on, off }) {
      const widths = [];
      for (let y = 0; y < height; y++) for (const direction of [-1, 1]) {
        let start = -1;
        for (let j = 0; j < width / 2; j++) {
          const x = direction === 1 ? j : width - j - 1;
          const i = 4 * (y * width + x);
          const change = on[i] - on[i + 2] - off[i] + off[i + 2];
          if (change < 24) start = -1;
          else if (start === -1) start = j;
          if (change >= 96) {
            if (start > 0) widths.push(j - start);
            break;
          }
        }
      }
      widths.sort((a, b) => a - b);
      return { count: widths.length, median: widths[Math.floor(widths.length / 2)] };
    }
    function shot(id) {
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (id !== 'rock-off') post.setFireRefraction(id.endsWith('heat-off') ? undefined : light, t / 1000);
      post.render();
      shots[id] = canvas.toDataURL('image/jpeg', 0.98).split(',')[1];
      ctx.drawImage(canvas, 0, 0);
      return ctx.getImageData(0, 0, width, height).data;
    }
    try {
      if (t === 850) {
        const rock = center.clone().set(-0.61, -0.59, 0).unproject(camera);
        camera.lookAt(rock);
        camera.fov = 23;
        for (const id of ['rock', 'rock-off']) {
          if (id === 'rock-off') light.w = 0;
          const pixels = shot(id);
          let sum = 0;
          for (let y = 243; y < 270; y++) for (let x = 397; x < 491; x++) {
            const i = (y * width + x) * 4;
            sum += pixels[i] * .2126 + pixels[i + 1] * .7152 + pixels[i + 2] * .0722;
          }
          metrics[id] = sum / (94 * 27);
        }
      } else {
        function refraction(id, on, off) {
          let changed = 0;
          const diff = ctx.createImageData(width, height);
          for (let i = 0; i < on.length; i += 4) {
            const d = Math.max(Math.abs(on[i] - off[i]), Math.abs(on[i + 1] - off[i + 1]), Math.abs(on[i + 2] - off[i + 2]));
            if (d >= 4) changed++;
            diff.data[i] = diff.data[i + 1] = diff.data[i + 2] = d * 8;
            diff.data[i + 3] = 255;
          }
          ctx.putImageData(diff, 0, 0);
          shots[id + '-diff'] = copy.toDataURL('image/jpeg', 0.98).split(',')[1];
          return changed;
        }
        metrics.gameHeatPixels = refraction('game-heat', shot('game'), shot('game-heat-off'));
        const target = center.clone();
        target.y += name === 'wheel' ? 1.32 : 2.45;
        camera.lookAt(target);
        camera.fov = macro ? (name === 'wheel' ? 56 : 58) : (name === 'wheel' ? 32 : 48);
        metrics.baseline = baseline;
        metrics.focalPx = height / (2 * Math.tan(camera.fov * Math.PI / 360));
        for (const prefix of ['far-', '']) {
          camera.position.copy(home).lerp(target, prefix ? 0 : 0.33);
          if (macro && !prefix) camera.position.sub(target).setLength(name === 'wheel' ? 1.80 : 1.96).add(target);
          const distance = camera.position.distanceTo(target);
          const views = [];
          for (const eye of ['left', 'right']) {
            if (eye === 'right') camera.translateX(baseline);
            const on = shot(prefix + eye);
            fire.visible = false;
            views.push({ on, off: shot(prefix + eye + '-off') });
            fire.visible = true;
          }
          metrics[prefix + 'distance'] = distance;
          metrics[prefix + 'parallax'] = disparity(...views, distance);
          metrics[prefix + 'edge'] = edgeWidth(views[0]);
        }
        camera.position.copy(home);
        const air = center.clone();
        air.y += .64;
        camera.lookAt(air);
        camera.fov = 21;
        metrics.heatPixels = refraction('heat', shot('heat'), shot('heat-off'));
      }
    } finally {
      light.w = power;
      fire.visible = true;
      camera.position.copy(home);
      camera.quaternion.copy(rotation);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      post.setFireRefraction(light, t / 1000);
    }
    return { shots, metrics };
  }, { name, t, macro });
  for (const [id, data] of Object.entries(shots)) writeFileSync(`${dir}/${id}-${t}.jpg`, Buffer.from(data, 'base64'));
  return metrics;
}
const browser = await chromium.launch({ channel: 'chrome', args });
try {
  for (const [slot, name] of skills) {
    const page = await browser.newPage({ viewport, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(process.env.SEER_URL ?? 'http://127.0.0.1:3029/seer/', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
    await page.evaluate(async tier => {
      const { oceanStar, cam, setQuality } = window.__seer;
      oceanStar.resetToSpawn(cam);
      await setQuality(tier);
    }, process.env.SEER_TIER ?? 'high');
    const target = await findTapPoint(page, 0);
    await startBattle(page, target);
    await page.evaluate(() => { window.__seer.battle.session.rounds.random = () => 0; });
    const dir = `${out}/${name}`;
    mkdirSync(dir, { recursive: true });
    const samples = [];
    await withClock(page, slot, async () => {
      for (const t of [688, 750, 850]) {
        const state = await at(page, t);
        // Fixed 688 ms pose, with the game loop running and without readbacks.
        const frameMs = t === 688 ? await page.evaluate(async () => {
          const frames = async count => {
            const start = window.__frames;
            while (window.__frames - start < count) await new Promise(requestAnimationFrame);
          };
          await frames(15);
          const start = performance.now(), initial = window.__frames;
          await frames(90);
          return (performance.now() - start) / (window.__frames - initial);
        }) : undefined;
        const shape = await measureFlame(page);
        const metrics = portrait || (t === 850 && slot === 3) ? {} : await capture(page, dir, name, t);
        if (portrait) {
          const data = await page.evaluate(() => {
            const { post } = window.__seer;
            post.render();
            return post.renderer.domElement.toDataURL('image/jpeg', 0.98).split(',')[1];
          });
          writeFileSync(`${dir}/game-${t}.jpg`, Buffer.from(data, 'base64'));
        }
        samples.push({ t, shape, metrics, frameMs, fx: state.fx });
        console.log(name, t, shape, metrics, frameMs);
      }
    });
    if (errors.length) throw new Error(errors.join('\n'));
    writeFileSync(`${dir}/metrics.json`, JSON.stringify(samples, null, 2));
    await page.close();
  }
} finally {
  await browser.close();
}
