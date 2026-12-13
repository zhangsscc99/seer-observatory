// Drive the production RAF, including scene update, reflection and all post passes.
// No changes to the renderer, camera controller or timestep inside the application.
import { chromium } from 'playwright';

export function launch() {
  const args = process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal'] :
    ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  return chromium.launch({ channel: 'chrome', args });
}

export async function fixture(browser, url, { width = 390, height = 844, dpr = 1, tier = 'high',
  reducedMotion = 'no-preference', slot = 1, hp, surface = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true, reducedMotion });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    let loop;
    window.requestAnimationFrame = fn => {
      if (window.manual && fn === loop) return 0;
      return raf(now => {
        if (window.manual && fn === loop) return;
        const n = window.__frames;
        fn(now);
        if (window.__frames > n) loop = fn;
      });
    };
    window.step = now => loop(now);
  });
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady && window.__frames >= 3, undefined, { timeout: 120000 });
  await page.evaluate(async ({ tier, slot, hp, surface }) => {
    const { oceanStar, cam, setQuality, battle } = window.__seer;
    await setQuality(tier);
    window.manual = true;
    // The companion contributes to the planned shot. Always integrate exactly one
    // spawn step, independent of network latency or the last real RAF interval.
    window.step(0);
    oceanStar.resetToSpawn(cam);
    window.step(1000 / 60);
    battle.start(0);
    const session = battle.session;
    session.startedAt -= 3000;
    session.rounds.random = () => 0;
    if (hp) {
      const enemy = 'enemy' in session.rounds.hp ? 'enemy' : 'beier';
      session.rounds.hp[enemy] = hp;
    }
    window.step(performance.now());
    if (!battle.choose({ kind: 'skill', slot })) throw Error('Skill unavailable');
    if (surface) session.enemyStart.y = oceanStar.mats.shared.uWaterSurfaceY.value - 2.48;
    const action = session.rounds.animation.action;
    action.startedAt = Math.ceil(action.startedAt);
    window.cast = time => window.step(action.startedAt + time);
    window.cast(0);
  }, { tier, slot, hp, surface });
  return { page, async close() {
    await page.close();
    if (errors.length) throw Error(errors.join('\n'));
  } };
}
