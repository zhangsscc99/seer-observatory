// Usage: node scripts/bench-blaze.mjs <baseline URL> <candidate URL> [output.json] [--fresh]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { launch, fixture } from './blaze-fixture.mjs';

const [base, next, output = 'data/blaze-bench.json'] = process.argv.slice(2);
const fresh = process.argv.includes('--fresh');
assert(base && next && base !== next);
mkdirSync(dirname(output), { recursive: true });
const browser = await launch();
const results = { chrome: browser.version(), fresh, samples: [], summary: {} };
const stats = a => {
  if (!a.length) return null;
  a.sort((x, y) => x - y);
  const q = f => a[Math.ceil(a.length * f) - 1];
  return [q(0.5), q(0.95)].map(v => +v.toFixed(3));
};

async function prepare(page, tier) {
  await page.evaluate(tier => {
    const { battle, post } = window.__seer;
    const { rounds } = battle.session;
    const gl = post.renderer.getContext(), pixel = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const enemy = 'enemy' in rounds.hp ? 'enemy' : 'beier';
    const hp = rounds.hp[enemy], log = rounds.log.slice();
    let frames, queries;
    window.rewind = () => {
      // Replay the one chosen action. The sampled window never crosses turn end.
      if (rounds.impactAt !== null) {
        battle.clearEffects();
        rounds.hp[enemy] = hp;
        rounds.impactAt = rounds.hit = rounds.pendingLog = null;
        rounds.burnTicks = 0;
        rounds.log = log.slice();
        rounds.animation.action.startedAt += 2000;
        window.cast(0);
      }
      for (let t = 16; t < 426; t += 16) window.cast(t);
      for (let i = 0; i < 24; i++) window.cast(426);
      sync();
      frames = [];
      queries = [];
    };
    window.batch = end => {
      const start = window.__frames, from = frames.length;
      for (let i = from; i < end; i++) {
        const age = Math.round(i * 1000 / 60);
        const query = timer && gl.createQuery();
        if (timer) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        const t = performance.now();
        window.cast(426 + age);
        if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT);
        // Fence the complete backbuffer. Do not compare RAF intervals capped at 60 Hz.
        sync();
        frames.push([age, +(performance.now() - t).toFixed(3)]);
        if (query) queries.push(query);
      }
      if (window.__frames - start !== end - from || battle.inspectEffects().tier !== tier || post.getTier() !== tier) {
        throw Error('Invalid replay');
      }
    };
    window.collect = async () => {
      if (rounds.hp[enemy] !== hp - 35) throw Error('Replay did not reach second burn tick');
      if (timer) {
        await new Promise(resolve => setTimeout(resolve, 30));
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) queries.forEach((q, i) => {
          if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
            frames[i].push(+(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6).toFixed(4));
          }
        });
        queries.forEach(q => gl.deleteQuery(q));
      }
      return { size: [gl.drawingBufferWidth, gl.drawingBufferHeight], frames };
    };
  }, tier);
}

try {
  for (const dpr of [1, 2]) for (const [tier, burn] of [['high', 1410], ['medium', 1270], ['low', 1130]]) {
    const key = tier + '-' + dpr, n = Math.ceil(burn * 0.06);
    const open = async url => {
      const client = await fixture(browser, url, { dpr, tier });
      await prepare(client.page, tier);
      return { ...client, version: url === base ? 'baseline' : 'candidate' };
    };
    const collect = async ({ page, version }, round) => {
      const data = await page.evaluate(() => window.collect());
      if (!round) return;
      console.log(key, round, version, data.size, stats(data.frames.map(f => f[1])), stats(data.frames.flatMap(f => f.slice(2))));
      results.samples.push({ key, round, version, ...data });
    };
    if (fresh) {
      for (let round = 1; round <= 6; round++) for (const url of round % 2 ? [base, next] : [next, base]) {
        const client = await open(url);
        await client.page.evaluate(n => { window.rewind(); window.batch(n); }, n);
        await collect(client, round);
        await client.close();
      }
    } else {
      const pair = [await open(base), await open(next)];
      for (let round = 0; round <= 6; round++) {
        // One complete warm-up per context. Alternate short matching sections to
        // keep transient GPU contention from affecting only one build.
        pair.reverse();
        for (const { page } of pair) await page.evaluate(() => window.rewind());
        for (let i = 0; i < n; i += 8) for (const { page } of pair) {
          await page.evaluate(end => window.batch(end), Math.min(n, i + 8));
        }
        for (const client of pair) await collect(client, round);
      }
      for (const client of pair) await client.close();
    }
    const summary = results.summary[key] = {};
    for (const version of ['baseline', 'candidate']) {
      const frames = results.samples.filter(s => s.key === key && s.version === version).flatMap(s => s.frames);
      const distribution = select => stats(frames.filter(([age]) => select(age)).map(f => f[1]));
      summary[version] = { all: distribution(() => true), crest: distribution(t => t >= 250 && t <= 650),
        end: distribution(t => t >= burn - 250), gpu: stats(frames.flatMap(f => f.slice(2))) };
    }
    console.log(key, summary);
    writeFileSync(output, JSON.stringify(results));
  }
} finally { await browser.close(); }
