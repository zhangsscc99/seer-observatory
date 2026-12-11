import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\uFE0F\u20E3]/u;

export function verifyNoUiEmoji(root) {
  const src = path.join(root, 'src');
  const files = readdirSync(src, { recursive: true }).filter((file) => /\.(ts|js|css|html|svg)$/.test(file));
  for (const file of [path.join(root, 'index.html'), ...files.map((file) => path.join(src, file))]) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), EMOJI, file);
  }
}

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
    tint: getComputedStyle(el).backgroundColor,
    border: getComputedStyle(el).borderTop,
    backdrop: getComputedStyle(el).backdropFilter,
    radius: getComputedStyle(el).borderRadius,
    unit: getComputedStyle(el.querySelector('#osLoadPct')).fontVariantNumeric,
    ticks: getComputedStyle(el.querySelector('[role="progressbar"]'), '::after').backgroundImage,
    roll: getComputedStyle(el.querySelector('.os-load-digit'), '::before').transitionProperty,
  }));
  assert.match(styles.background, /linear-gradient/);
  assert.equal(styles.tint, 'rgba(255, 255, 255, 0.14)');
  assert.equal(styles.border, '1px solid rgba(255, 255, 255, 0.35)');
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
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.os-load-tip[aria-hidden="false"]')).opacity === '1');
  const tipPosition = await activeTip.evaluate((el) => Array.from(el.parentElement.children).indexOf(el) + 1);
  const contrast = await verifyTextContrast(page, [
    '#osLoadingTitle', '.os-load-status', '.os-load-unit', '#osLoadDetail', `.os-load-tip:nth-child(${tipPosition})`,
  ]);
  if (shotsDir) {
    await page.screenshot({ path: path.join(shotsDir, 'a58-loading-390x844.png'), scale: 'css' });
  }
  await page.evaluate(() => {
    const scene = window.__seer.oceanStar;
    const reveal = scene.reveal.bind(scene);
    scene.reveal = () => {
      window.__osLoadingProbe.sceneReveals++;
      reveal();
    };
  });
  return contrast;
}

export async function captureLoadingCompletion(page, shotsDir) {
  await page.waitForFunction(() => window.__osUiShotAnimations?.length === 3, undefined, { timeout: 120000 });
  try {
    await page.screenshot({ path: path.join(shotsDir, 'a58-loading-complete-390x844.png'), scale: 'css' });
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

export async function verifyTextContrast(page, selectors, overWhite = false) {
  const backdrop = overWhite ? await page.addStyleTag({
    content: 'body { background: white !important } #game { opacity: 0 !important }',
  }) : null;
  const samples = await page.evaluate((selectors) => selectors.map((selector) => {
    const el = document.querySelector(selector);
    const range = document.createRange();
    range.selectNodeContents(el);
    const { x, y, width, height } = range.getBoundingClientRect();
    const sample = {
      selector, x, y, width, height, style: el.getAttribute('style'), color: getComputedStyle(el).color,
    };
    el.style.setProperty('color', 'transparent', 'important');
    el.style.setProperty('text-shadow', 'none', 'important');
    return sample;
  }), selectors);
  try {
    const png = await page.screenshot({ scale: 'css' });
    const ratios = await page.evaluate(async ({ png, samples }) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);

      const luminance = (rgb) => rgb.reduce((sum, byte, i) => {
        const v = byte / 255;
        return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      }, 0);

      return samples.map(({ selector, x, y, width, height, color }) => {
        const [r, g, b, alpha = 1] = color.match(/\d+(?:\.\d+)?/g).map(Number);
        const left = Math.max(0, Math.ceil(x));
        const top = Math.max(0, Math.ceil(y));
        const w = Math.min(canvas.width, Math.floor(x + width)) - left;
        const h = Math.min(canvas.height, Math.floor(y + height)) - top;
        const { data } = ctx.getImageData(left, top, w, h);
        let min = Infinity;
        for (let i = 0; i < data.length; i += 4) {
          const bg = [data[i], data[i + 1], data[i + 2]];
          const fg = [r, g, b].map((channel, j) => alpha * channel + (1 - alpha) * bg[j]);
          const l1 = luminance(fg);
          const l2 = luminance(bg);
          min = Math.min(min, (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
        }
        return { selector, min };
      });
    }, { png: png.toString('base64'), samples });
    for (const { selector, min } of ratios) {
      assert.ok(min >= 4.5, selector + ' contrast ' + min.toFixed(2) + ':1 < 4.5:1');
    }
    return Math.min(...ratios.map(({ min }) => min));
  } finally {
    await page.evaluate((samples) => {
      for (const { selector, style } of samples) {
        const el = document.querySelector(selector);
        if (style === null) el.removeAttribute('style');
        else el.setAttribute('style', style);
      }
    }, samples);
    await backdrop?.evaluate((el) => el.remove());
  }
}

export async function verifyPortraitHud(page, shotsDir) {
  const fps = page.locator('#osFps');
  await page.waitForFunction(() => /^\d+ FPS$/.test(document.getElementById('osFps').textContent));
  const css = await page.evaluate(() => {
    window.__seer.hud.setGlassFallback(false);
    const root = getComputedStyle(document.documentElement);
    const style = getComputedStyle(document.getElementById('osZoneBanner'));
    return {
      grid: root.getPropertyValue('--os-grid').trim(),
      surfaces: [
        '--os-surface-blur', '--os-surface-blur-hover', '--os-surface-blur-active', '--os-glass-bg-subtle',
        '--os-glass-bg-track', '--os-glass-bg-fallback', '--os-glass-bg-fallback-hover', '--os-glass-bg-fallback-active',
      ].map((name) => root.getPropertyValue(name).trim()),
      radius: style.borderRadius,
      backdrop: style.backdropFilter,
      background: style.backgroundImage,
      tint: style.backgroundColor,
      border: style.borderTop,
      shadow: style.boxShadow,
    };
  });
  assert.equal(css.grid, '12px');
  assert.equal(css.radius, '20px');
  assert.match(css.backdrop, /blur\(/);
  assert.match(css.background, /linear-gradient/);
  assert.equal(css.tint, 'rgba(255, 255, 255, 0.14)');
  assert.equal(css.border, '1px solid rgba(255, 255, 255, 0.35)');
  for (const surface of css.surfaces) {
    const alpha = /^rgba\(255, 255, 255, (0\.\d+)\)$/.exec(surface)?.[1];
    assert.ok(Number(alpha) > 0 && Number(alpha) <= 0.30, `expected a low-opacity white surface, got ${surface}`);
  }
  assert.match(css.shadow, /0px 1px 0px 0px inset/);
  assert.equal(css.shadow.split(/, (?=rgba?\()/).length, 3);
  assert.equal(await fps.evaluate((el) => getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')), true);
  assert.doesNotMatch(await page.locator('body').innerHTML(), EMOJI);
  assert.equal(await page.locator('#osControlsHint, .os-hint, [aria-label="操作引导"]').count(), 0);
  assert.equal(await page.locator(':is(.os-top-actions, .os-bottom-actions) button > svg, #osFps > svg').count(), 8);

  const safeBounds = await page.evaluate(() => {
    const style = document.documentElement.style;
    const insets = { '--os-st': 40, '--os-sb': 32, '--os-sl': 16, '--os-sr': 18 };
    for (const [name, value] of Object.entries(insets)) style.setProperty(name, value + 'px');
    const boxes = Array.from(document.querySelectorAll('#ocean-star-hud button'))
      .filter((button) => button.getClientRects().length && getComputedStyle(button).visibility === 'visible')
      .map((button) => button.getBoundingClientRect().toJSON());
    for (const name of Object.keys(insets)) style.removeProperty(name);
    return boxes;
  });
  assert.equal(safeBounds.length, 8);
  for (const box of safeBounds) {
    assert.ok(box.width >= 48 && box.height >= 48);
    assert.ok(box.left >= 28 && box.right <= 360 && box.top >= 52 && box.bottom <= 800);
  }

  if (shotsDir) {
    await page.screenshot({ path: path.join(shotsDir, 'a58-hud-390x844.png'), scale: 'css' });
  }

  const minContrast = await verifyTextContrast(page, [
    '.os-zone-heading', '#osZoneText', '.os-fps-label',
    '.os-sprint-label', '.os-ascend-label', '.os-descend-label', '#osInventoryBtn > span',
  ], true);
  const sprint = page.locator('#osSprintBtn');
  const { x, y, width, height } = await sprint.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  try {
    await page.waitForFunction(() => {
      const transform = getComputedStyle(document.getElementById('osSprintBtn')).transform;
      return Math.abs(new DOMMatrixReadOnly(transform).a - 0.96) < 0.001;
    }, undefined, { timeout: 3000 });
  } finally {
    await page.mouse.up();
  }
  return minContrast;
}

export async function verifySettingsUi(page, shotsDir) {
  const settings = page.locator('#osQualityBtn');
  const panel = page.getByRole('dialog', { name: '画质设置' });
  await settings.click();
  await page.waitForFunction(() => getComputedStyle(document.getElementById('osQualityPanel')).opacity === '1');
  assert.equal(await settings.getAttribute('aria-expanded'), 'true');
  assert.equal(await panel.locator('[data-quality][aria-pressed="true"]').getAttribute('data-quality'), 'medium');

  const styles = await panel.evaluate((el) => {
    const css = getComputedStyle(el);
    const root = document.documentElement;
    const insets = { '--os-st': 40, '--os-sb': 32, '--os-sl': 16, '--os-sr': 18 };
    for (const [name, value] of Object.entries(insets)) root.style.setProperty(name, value + 'px');
    const buttons = Array.from(el.querySelectorAll('button:not([hidden])'), (button) => ({
      box: button.getBoundingClientRect().toJSON(),
      appearance: getComputedStyle(button).appearance,
      radius: getComputedStyle(button).borderRadius,
      svg: Boolean(button.querySelector('svg')),
    }));
    const box = el.getBoundingClientRect().toJSON();
    const noPageScroll = root.scrollWidth === innerWidth && root.scrollHeight === innerHeight;
    for (const name of Object.keys(insets)) root.style.removeProperty(name);
    return {
      radius: css.borderRadius, backdrop: css.backdropFilter, background: css.backgroundImage,
      tint: css.backgroundColor, border: css.borderTop, box, buttons, noPageScroll,
    };
  });
  assert.equal(styles.radius, '20px');
  assert.match(styles.backdrop, /blur\(/);
  assert.match(styles.background, /linear-gradient/);
  assert.equal(styles.tint, 'rgba(255, 255, 255, 0.14)');
  assert.equal(styles.border, '1px solid rgba(255, 255, 255, 0.35)');
  assert.ok(styles.box.left >= 28 && styles.box.right <= 360 && styles.box.top >= 52 && styles.box.bottom <= 800);
  assert.equal(styles.noPageScroll, true);
  assert.equal(styles.buttons.length, 4);
  for (const { box, appearance, radius, svg } of styles.buttons) {
    assert.ok(box.width >= 48 && box.height >= 48);
    assert.equal(appearance, 'none');
    assert.equal(radius, '20px');
    assert.equal(svg, true);
  }

  if (shotsDir) {
    await page.screenshot({ path: path.join(shotsDir, 'a58-settings-390x844.png'), scale: 'css' });
  }
  const contrast = await verifyTextContrast(page, [
    '#osQualityTitle', '.os-quality-detail', '#osPresetSummary-low', '#osPresetSummary-medium', '#osPresetSummary-high',
  ], true);
  await panel.getByRole('button', { name: '关闭画质设置' }).click();
  await panel.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.getElementById('osQualityBtn').getAttribute('aria-expanded') === 'false');
  return contrast;
}
