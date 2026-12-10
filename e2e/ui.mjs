import assert from 'node:assert/strict';
import path from 'node:path';

export async function installLoadingProbe(page, takeCompletionShot) {
  await page.addInitScript((capture) => {
    const probe = window.__osLoadingProbe = {
      cls: 0, animations: 0, readyEvents: 0, sceneReveals: 0,
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) probe.cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
    window.addEventListener('ocean-star:ready', () => { probe.readyEvents++; });
    document.addEventListener('animationstart', (event) => {
      if (event.animationName !== 'os-loading-reveal') return;
      probe.animations++;
      const reveal = event.target.getAnimations().find((animation) => animation.animationName === event.animationName);
      probe.duration = reveal.effect.getTiming().duration;
      probe.firstView = {
        frames: window.__frames,
        revealed: window.__seer.oceanStar.revealed,
        ready: window.__seer.isReady,
        percent: event.target.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'),
        canvas: getComputedStyle(document.getElementById('game')).visibility,
      };
      void window.__seer.retryLoad();
      if (capture) {
        window.__osUiShotAnimations = document.getAnimations().filter((animation) =>
          ['os-loading-reveal', 'os-loading-zoom', 'os-scene-enter'].includes(animation.animationName));
        for (const animation of window.__osUiShotAnimations) {
          animation.pause();
          animation.currentTime = 48;
        }
      }
    });
  }, takeCompletionShot);
}

export async function verifyLoadingProgress(page, shotsDir) {
  const bar = page.getByRole('progressbar');
  await page.waitForFunction(() => {
    const value = Number(document.querySelector('#osLoadingScreen [role="progressbar"]')?.getAttribute('aria-valuenow'));
    return value > 0 && value < 100 && window.__seer;
  });
  const activeTip = page.locator('.os-load-tip[aria-hidden="false"]');
  const firstTip = await activeTip.textContent();
  const card = page.locator('#osLoadingScreen .os-loading-card');
  const bounds = await card.boundingBox();
  const styles = await card.evaluate((el) => ({
    background: getComputedStyle(el).backgroundImage,
    backdrop: getComputedStyle(el).backdropFilter,
    radius: getComputedStyle(el).borderRadius,
    unit: getComputedStyle(el.querySelector('#osLoadPct')).fontVariantNumeric,
    ticks: getComputedStyle(el.querySelector('[role="progressbar"]'), '::after').backgroundImage,
    roll: getComputedStyle(el.querySelector('.os-load-digit'), '::before').transitionProperty,
  }));
  assert.match(styles.background, /linear-gradient/);
  assert.match(styles.backdrop, /blur\(/);
  assert.equal(styles.radius, '20px');
  assert.equal(styles.unit, 'tabular-nums');
  assert.match(styles.ticks, /repeating-linear-gradient/);
  assert.equal(styles.roll, 'transform');
  assert.equal(await card.locator('.os-loading-emblem svg').count(), 1);
  assert.equal(await page.locator('#osLoadingScreen :is(input, progress, select, meter)').count(), 0);
  assert.ok(Number(await bar.getAttribute('aria-valuenow')) < 100);
  await page.waitForFunction((first) => document.querySelector('.os-load-tip[aria-hidden="false"]')?.textContent !== first,
    firstTip, { timeout: 7000 });
  assert.deepEqual(await card.boundingBox(), bounds, 'progress or cycling tips resized the loading card');
  if (shotsDir) {
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.os-load-tip[aria-hidden="false"]')).opacity === '1');
    await page.screenshot({ path: path.join(shotsDir, 'a56-loading-progress-390x844.png'), scale: 'css' });
  }
  await page.evaluate(() => {
    const scene = window.__seer.oceanStar;
    const reveal = scene.reveal.bind(scene);
    scene.reveal = () => {
      window.__osLoadingProbe.sceneReveals++;
      reveal();
    };
  });
}

export async function captureLoadingCompletion(page, shotsDir) {
  await page.waitForFunction(() => window.__osUiShotAnimations?.length === 3, undefined, { timeout: 120000 });
  try {
    await page.screenshot({ path: path.join(shotsDir, 'a56-loading-complete-390x844.png'), scale: 'css' });
  } finally {
    await page.evaluate(() => {
      for (const animation of window.__osUiShotAnimations) animation.finish();
    });
  }
}

export async function verifyLoadingReveal(page) {
  const probe = await page.evaluate(async () => {
    await window.__seer.retryLoad();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return window.__osLoadingProbe;
  });
  assert.equal(probe.cls, 0, 'loading and scene reveal should incur zero layout shift');
  assert.equal(probe.animations, 1, 'loading exit should play once');
  assert.equal(probe.sceneReveals, 1, 'should reveal the scene only once');
  assert.equal(probe.readyEvents, 1, 'should publish readiness only once');
  assert.equal(probe.duration, 250);
  assert.deepEqual(probe.firstView, { frames: 1, revealed: true, ready: false, percent: '100', canvas: 'visible' });
}
