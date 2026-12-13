// node scripts/a117-perf.mjs URL output.json [dpr] [raf|sync|profile|display]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const [url, path, ratio = '2', mode = 'raf'] = process.argv.slice(2);
const display = mode === 'display';
const browser = await chromium.launch({ channel: 'chrome', headless: !display, args: [
  '--use-gl=angle', '--use-angle=metal', ...(display ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync']),
] });
const results = { chrome: browser.version(), mode, dpr: Number(ratio), rows: [] };
try {
  for (const tier of ['high', 'medium']) for (const slot of [1, 3, 0]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: results.dpr, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(url + '?quality=' + tier, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady && window.__frames > 60, undefined, { timeout: 90000 });
    const run = await page.evaluate(async ({ slot, mode }) => {
      const { post, battle, camera, oceanStar } = window.__seer;
      const { renderer } = post, gl = renderer.getContext(), pixel = new Uint8Array(4);
      const timer = mode === 'profile' && gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (mode === 'profile' && !timer) throw Error('Missing GPU timer');
      let queries = [], phase, current;
      function stage(name) {
        if (phase) gl.endQuery(timer.TIME_ELAPSED_EXT);
        phase = name;
        if (name) {
          const q = gl.createQuery();
          gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
          queries.push([name, q]);
        }
      }
      function watch(obj, key, name, filter = () => true) {
        const original = obj[key];
        obj[key] = function (...args) {
          if (!filter(...args)) return original.apply(this, args);
          const previous = phase;
          stage(name);
          try { return original.apply(this, args); } finally { stage(previous); }
        };
      }
      if (timer) {
        watch(oceanStar, 'renderWaterReflection', 'reflection');
        for (const key of ['sceneSsao','godRay','outline','bloom','colorGrade','smaa','output','fxaa']) {
          watch(post[key + 'Pass'], 'render', key);
        }
        watch(renderer, 'render', 'scene', (obj, cam) => cam === camera && renderer.getRenderTarget() === post.sceneRT);
        watch(renderer, 'render', 'fire', obj => obj.name === 'battle-skill-effects');
        watch(renderer.shadowMap, 'render', 'shadow', () => phase === 'scene');
        watch(post.hooks, 'renderOverlay', 'overlay');
      }
      async function measure(name) {
        const start = await new Promise(requestAnimationFrame);
        let n = window.__frames;
        const first = mode === 'sync' ? performance.now() : start;
        let last = first;
        queries = [];
        const frames = [];
        if (name !== 'static') {
          if (!battle.choose({ kind: 'skill', slot })) throw Error('Skill unavailable');
          current = battle.session.rounds.animation.action;
        }
        do {
          const t = await new Promise(requestAnimationFrame);
          if (window.__frames !== ++n || gl.isContextLost()) throw Error('Frame discontinuity');
          if (mode === 'sync') gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          const now = mode === 'sync' ? performance.now() : t;
          frames.push(+(now - last).toFixed(3));
          last = now;
        } while (name === 'static' ? last - first < 1800 : current === battle.session.rounds.animation.action);
        const passes = {}, pending = queries;
        queries = [];
        if (timer) {
          while (!gl.getQueryParameter(pending.at(-1)[1], gl.QUERY_RESULT_AVAILABLE)) await new Promise(r => setTimeout(r, 10));
          if (gl.getParameter(timer.GPU_DISJOINT_EXT)) throw Error('Disjoint timer');
          for (const [key, q] of pending) {
            passes[key] = (passes[key] || 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 / frames.length;
            gl.deleteQuery(q);
          }
        }
        return { name, frames, passes, status: post.getPerformanceStatus() };
      }
      const rows = [];
      if (slot === 1) rows.push(await measure('static'));
      battle.start(0);
      battle.session.rounds.random = () => 0;
      while (battle.session.introMs === undefined) await new Promise(requestAnimationFrame);
      rows.push(await measure(['spark', 'charge', '', 'wheel'][slot]));
      return { gpu: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL), rows };
    }, { slot, mode });
    results.gpu = run.gpu;
    for (const row of run.rows) {
      const { frames } = row;
      const sorted = frames.slice().sort((a, b) => a - b);
      const p = q => sorted[Math.ceil(sorted.length * q) - 1];
      const fps = 1000 * frames.length / frames.reduce((a, b) => a + b);
      const summary = { tier, fps: +fps.toFixed(2), p50: p(.50), p95: p(.95), p99: p(.99), max: sorted.at(-1) };
      console.log(row.name, frames.length, summary, row.passes);
      results.rows.push({ ...row, ...summary });
    }
    assert.deepEqual(errors, []);
    writeFileSync(path, JSON.stringify(results));
    await page.close();
  }
} finally { await browser.close(); }
