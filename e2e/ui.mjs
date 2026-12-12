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
  assert.equal(await page.locator('#osLoadingTitle').textContent(), '海洋星浅水区');
  assert.doesNotMatch(await page.locator('body').innerText(), /浅滩/);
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

export async function verifyTextContrast(page, selectors) {
  const samples = await page.evaluate((selectors) => selectors.map((selector) => {
    const el = document.querySelector(selector);
    const range = document.createRange();
    range.selectNodeContents(el);
    const sample = {
      selector, label: selector, rects: [range.getBoundingClientRect().toJSON()],
      style: el.getAttribute('style'), color: getComputedStyle(el).color,
    };
    el.style.setProperty('color', 'transparent', 'important');
    el.style.setProperty('text-shadow', 'none', 'important');
    return sample;
  }), selectors);
  try {
    return assertTextContrast(await measureTextContrast(page, samples));
  } finally {
    await page.evaluate((samples) => {
      for (const { selector, style } of samples) {
        const el = document.querySelector(selector);
        if (style === null) el.removeAttribute('style');
        else el.setAttribute('style', style);
      }
    }, samples);
  }
}

async function measureTextContrast(page, samples, { style, glyphMask } = {}) {
  const png = await page.screenshot({ scale: glyphMask ? 'device' : 'css', style });
  return page.evaluate(async ({ png, glyphMask, samples }) => {
    async function pixels(png) {
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height);
    }

    const { data, width, height } = await pixels(png);
    const mask = glyphMask ? (await pixels(glyphMask)).data : null;
    const scale = width / innerWidth;
    const luminance = (rgb) => rgb.reduce((sum, byte, i) => {
      const v = byte / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);

    return samples.map(({ label, rects, color }) => {
      const [r, g, b, alpha = 1] = color.match(/\d+(?:\.\d+)?/g).map(Number);
      const rgb = [r, g, b];
      let min = Infinity;
      for (const rect of rects) {
        const left = Math.max(0, Math.ceil(rect.left * scale));
        const right = Math.min(width, Math.floor(rect.right * scale));
        const top = Math.max(0, Math.ceil(rect.top * scale));
        const bottom = Math.min(height, Math.floor(rect.bottom * scale));
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            const i = (y * width + x) * 4;
            // Keep the solid part of the glyph and discard the anti-aliased edge.
            if (mask && mask[i] < 204) continue;
            const bg = [data[i], data[i + 1], data[i + 2]];
            const fg = rgb.map((channel, index) => alpha * channel + (1 - alpha) * bg[index]);
            const l1 = luminance(fg);
            const l2 = luminance(bg);
            min = Math.min(min, (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
          }
        }
      }
      return { label, min, alpha, luminance: luminance(rgb) };
    });
  }, { png: png.toString('base64'), glyphMask: glyphMask?.toString('base64'), samples });
}

function assertTextContrast(samples, background = '') {
  for (const { label, min } of samples) {
    assert.ok(Number.isFinite(min) && min >= 4.5, `${label}${background} contrast ${min.toFixed(2)}:1 < 4.5:1 or missing glyphs`);
  }
  return Math.min(...samples.map(({ min }) => min));
}

async function verifyHudGlass(page, surfaces) {
  const styles = await page.evaluate((selectors) => selectors.map((selector) => {
    const style = getComputedStyle(document.querySelector(selector));
    return {
      selector, backdrop: style.backdropFilter,
      background: style.backgroundImage, tint: style.backgroundColor, border: style.borderTop, shadow: style.boxShadow,
    };
  }), Object.keys(surfaces));
  for (const { selector, backdrop, background, tint, border, shadow } of styles) {
    if (selector.startsWith('.os-quality-') || selector === '.os-restore-fps') {
      assert.equal(backdrop, 'none', `${selector} uses the settings panel's blurred backdrop`);
    } else {
      assert.match(backdrop, /blur\([1-9]/, selector);
    }
    assert.equal(background, 'none', selector);
    assert.equal(tint, `rgba(255, 255, 255, ${surfaces[selector]})`, selector);
    assert.equal(border, '1px solid rgba(255, 255, 255, 0.35)', selector);
    assert.equal(shadow, 'rgba(0, 0, 0, 0.08) 0px 1px 3px 0px', selector);
  }
}

async function verifyMainHudLayout(page) {
  const { card, title, subtitle, sceneSwitch, locationChildren, hint, top, actions, width, height } = await page.locator('#ocean-star-hud').evaluate((hud) => {
    const box = (el) => el.getBoundingClientRect().toJSON();
    const read = (el) => ({
      box: box(el), text: el.textContent.trim(), visible: el.checkVisibility({ visibilityProperty: true }),
      radius: getComputedStyle(el).borderRadius,
    });
    const hintEl = hud.querySelector('#osControlsHint');
    return {
      card: read(hud.querySelector('#osZoneBanner')),
      title: read(hud.querySelector('.os-zone-heading')),
      subtitle: read(hud.querySelector('#osZoneText')),
      sceneSwitch: read(hud.querySelector('#osSceneSwitch')),
      locationChildren: Array.from(hud.querySelector('.os-location').children, (el) => el.id),
      hint: { ...read(hintEl), fits: hintEl.scrollWidth === hintEl.clientWidth && getComputedStyle(hintEl).whiteSpace === 'nowrap' },
      top: Array.from(hud.querySelectorAll('.os-top-actions > button'), (el) => ({ id: el.id, ...read(el) })),
      actions: Array.from(hud.querySelectorAll('#osBottomActions > button:not(#osInventoryBtn)'), (el) => ({
        ...read(el), icon: box(el.querySelector('svg')), label: box(el.querySelector('span')),
      })),
      width: innerWidth,
      height: innerHeight,
    };
  });
  assert.deepEqual([width, height], [390, 844]);
  assert.ok(card.visible && title.visible && subtitle.visible && hint.visible, 'HUD location and help must be visible');
  assert.equal(title.text, '海洋星浅水区');
  assert.match(subtitle.text, /^(左岩壁区 · 气孔青岩与叶纹石碑|中央沙路|右台地区 · 层叠砂岩与水晶洞口)$/);
  assert.ok(title.box.bottom <= subtitle.box.top, 'location title and subtitle must be on separate lines');
  assert.ok(card.box.left >= 8 && card.box.left <= 18 && card.box.top >= 8 && card.box.top <= 18);
  assert.deepEqual(locationChildren, ['osZoneBanner', 'osSceneSwitch', 'osMoveStatus']);
  assert.equal(sceneSwitch.text, '前往深水区');
  assert.ok(sceneSwitch.visible && sceneSwitch.box.width >= 48 && sceneSwitch.box.height >= 48);
  assert.ok(sceneSwitch.box.left === card.box.left && sceneSwitch.box.top > card.box.bottom);

  assert.deepEqual(top.map(({ id }) => id), ['osResetBtn', 'osMuteBtn', 'osMapBtn']);
  assert.ok(card.box.right < top[0].box.left && top[0].box.right < top[1].box.left && top[1].box.right < top[2].box.left);
  assert.ok(top.every(({ box }) => Math.abs(box.top - card.box.top) < 1));
  assert.ok(width - top[2].box.right >= 8 && width - top[2].box.right <= 18);

  assert.equal(hint.text, '左摇杆移动 · 右滑转视角');
  assert.equal(hint.radius, '999px');
  assert.ok(hint.fits && hint.box.left === card.box.left);
  assert.deepEqual(actions.map(({ text }) => text), ['冲刺', '上浮', '下沉']);
  assert.ok(hint.box.right < actions[0].box.left && actions[0].box.left < width / 2);
  assert.ok(actions[0].box.right < actions[1].box.left && actions[1].box.right < actions[2].box.left);
  assert.ok(actions.every(({ box }) => Math.abs(box.bottom - actions[0].box.bottom) < 1));
  assert.ok(Math.abs(actions[0].box.bottom - hint.box.bottom) < 12);
  assert.ok(height - actions[0].box.bottom >= 12 && height - actions[0].box.bottom <= 22);
  assert.ok(Math.abs(actions[2].box.right - top[2].box.right) < 1);
  for (const { box, visible, radius } of [...top, ...actions]) {
    assert.ok(visible && box.width >= 48 && box.height >= 48);
    assert.ok(Math.abs(box.width / box.height - 1) <= 0.05, `button is ${box.width}×${box.height}`);
    assert.equal(radius, '50%');
  }
  for (const { icon, label, text } of actions) {
    assert.ok(icon.width > 0 && icon.bottom < label.top && label.width > 0, `${text} must sit under its icon`);
  }
}

export async function verifyPortraitHud(page, shotsDir) {
  const fps = page.locator('#osFps');
  await page.waitForFunction(() => /^\d+ FPS$/.test(document.getElementById('osFps').textContent));
  const { grid, fallbackFilters } = await page.evaluate(() => {
    const { hud } = window.__seer;
    hud.setGlassFallback(true);
    const fallbackFilters = ['#osZoneBanner', '.os-stick'].map((selector) =>
      getComputedStyle(document.querySelector(selector)).backdropFilter);
    hud.setGlassFallback(false);
    return { grid: getComputedStyle(document.documentElement).getPropertyValue('--os-grid').trim(), fallbackFilters };
  });
  assert.equal(grid, '12px');
  assert.deepEqual(fallbackFilters, ['none', 'none'], 'HUD surfaces need a blur-free fallback');
  await verifyMainHudLayout(page);
  await verifyHudGlass(page, {
    '#osZoneBanner': 0.14,
    '#osSceneSwitch': 0.14,
    '#osResetBtn': 0.08,
    '#osMuteBtn': 0.08,
    '#osMapBtn': 0.08,
    '#osQualityBtn': 0.08,
    '#osFps': 0.08,
    '#osSprintBtn': 0.14,
    '#osAscendBtn': 0.14,
    '#osDescendBtn': 0.14,
    '#osInventoryBtn': 0.14,
    '#osMoveStatus': 0.08,
    '#osControlsHint': 0.08,
    '#osToast': 0.08,
    '.os-stick': 0.08,
    '.os-stick-knob': 0.14,
  });
  assert.equal(await fps.evaluate((el) => getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')), true);
  assert.doesNotMatch(await page.locator('body').innerHTML(), EMOJI);
  assert.equal(await page.locator(':is(.os-location, .os-top-actions, .os-quality-toolbar, .os-bottom-actions) button > svg').count(), 10);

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
  assert.equal(safeBounds.length, 10);
  for (const box of safeBounds) {
    assert.ok(box.width >= 48 && box.height >= 48);
    assert.ok(box.left >= 28 && box.right <= 360 && box.top >= 52 && box.bottom <= 800);
  }

  if (shotsDir) {
    await page.screenshot({ path: path.join(shotsDir, 'a65-hud-390x844.png'), scale: 'css' });
  }

  const sprint = page.locator('#osSprintBtn');
  const { x, y, width, height } = await sprint.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  try {
    await page.waitForFunction(() => {
      const transform = getComputedStyle(document.getElementById('osSprintBtn')).transform;
      return Math.abs(new DOMMatrixReadOnly(transform).a - 0.96) < 0.001;
    }, undefined, { timeout: 3000 });
    await verifyHudGlass(page, { '#osSprintBtn': 0.14 });
  } finally {
    await page.mouse.up();
  }
}

export async function verifySettingsUi(page, shotsDir) {
  const settings = page.locator('#osQualityBtn');
  const panel = page.getByRole('dialog', { name: '画质设置' });
  await settings.click();
  await page.waitForFunction(() => getComputedStyle(document.getElementById('osQualityPanel')).opacity === '1');
  assert.equal(await settings.getAttribute('aria-expanded'), 'true');
  assert.doesNotMatch(await page.locator('body').innerText(), /浅滩/);
  assert.equal(await panel.locator('[data-quality][aria-pressed="true"]').getAttribute('data-quality'), 'medium');
  await verifyHudGlass(page, {
    '#osQualityPanel': 0.14,
    '.os-quality-close': 0.08,
    '.os-quality-option[data-quality="low"]': 0.08,
    '.os-quality-option[data-quality="medium"]': 0.14,
    '.os-quality-option[data-quality="high"]': 0.08,
    '.os-restore-fps': 0.08,
  });

  const styles = await panel.evaluate((el) => {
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
    return { box, buttons, noPageScroll };
  });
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
    await page.screenshot({ path: path.join(shotsDir, 'a65-settings-390x844.png'), scale: 'css' });
  }
  await panel.getByRole('button', { name: '关闭画质设置' }).click();
  await panel.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.getElementById('osQualityBtn').getAttribute('aria-expanded') === 'false');
}

const WHITE_HUD_PAINT = /^rgba?\(255, 255, 255(?:, (?:0\.9[2-9]\d*|1))?\)$/;
const HUD_HIDE_MARKS = '#ocean-star-hud :is(svg, .os-zone-dot, .os-move-status-dot) { visibility: hidden !important; }';
const HUD_GLYPH_MASK = `
  ${HUD_HIDE_MARKS}
  html, body { background: #000 !important; }
  #game { visibility: hidden !important; }
  #ocean-star-hud, #ocean-star-hud * {
    background: none !important;
    box-shadow: none !important;
    border-color: transparent !important;
    outline-color: transparent !important;
    backdrop-filter: none !important;
    text-shadow: none !important;
    -webkit-text-fill-color: #fff !important;
  }
`;
const HUD_BACKDROP = `
  ${HUD_HIDE_MARKS}
  #ocean-star-hud, #ocean-star-hud * { -webkit-text-fill-color: transparent !important; }
`;
const WHITE_SCENE = `
  html, body { background: #fff !important; }
  #game { visibility: hidden !important; }
`;

async function sampleVisibleHudForeground(page, expectedText) {
  const { samples, icons } = await page.locator('#ocean-star-hud').evaluate((hud) => {
    const visible = (el) => !el.closest('#osLoadingOverlay') &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
    const samples = [];
    const walker = document.createTreeWalker(hud, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const label = node.textContent.trim();
      if (!label || !visible(node.parentElement)) continue;
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects())
        .filter((rect) => rect.width && rect.height &&
          rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight)
        .map((rect) => rect.toJSON());
      if (!rects.length) continue;
      const { color, textShadow, webkitTextFillColor, webkitTextStrokeWidth } = getComputedStyle(node.parentElement);
      samples.push({ label, rects, color, textShadow, webkitTextFillColor, webkitTextStrokeWidth });
    }

    const icons = Array.from(hud.querySelectorAll('svg')).filter(visible).map((svg) => ({
      label: svg.closest('button')?.getAttribute('aria-label') || svg.parentElement.className,
      paints: [svg, ...svg.querySelectorAll('*')].flatMap((el) => {
        const style = getComputedStyle(el);
        return ['fill', 'stroke'].map((prop) => ({
          authored: el.getAttribute(prop), color: style[prop], opacity: Number(style[prop + 'Opacity']),
        }));
      }),
    }));
    return { samples, icons };
  });
  assert.ok(samples.length && icons.length, 'the gameplay HUD needs visible text and icons');
  for (const text of expectedText) {
    assert.ok(samples.some(({ label }) => label.includes(text)), `HUD text was not sampled: ${text}`);
  }
  for (const { label, color, textShadow, webkitTextFillColor, webkitTextStrokeWidth } of samples) {
    assert.equal(webkitTextFillColor, color, label);
    assert.equal(webkitTextStrokeWidth, '0px', label);
    assert.match(textShadow, /^rgba\(8, 18, 32, 0\.42\) 0px 1px 2px(?:,|$)/, label);
  }
  for (const { label, paints } of icons) {
    assert.ok(paints.some(({ authored }) => authored === 'currentColor'), `${label} must use currentColor`);
    for (const { authored, color, opacity } of paints) {
      assert.ok(authored === null || authored === 'none' || authored === 'currentColor', `${label} hardcodes ${authored}`);
      assert.ok(color === 'none' || (WHITE_HUD_PAINT.test(color) && opacity >= 0.92),
        `${label} paints ${color} at opacity ${opacity}`);
    }
  }

  // Read the backing pixels at the glyph positions with the white fill hidden and the halo intact.
  const glyphMask = await page.screenshot({ scale: 'device', style: HUD_GLYPH_MASK });
  const scene = await measureTextContrast(page, samples, { style: HUD_BACKDROP, glyphMask });
  assert.deepEqual(scene.filter(({ luminance }) => luminance < 0.35), [], 'dark HUD text');
  const whiteCount = scene.filter(({ luminance, alpha }) => luminance >= 0.8 && alpha >= 0.9).length;
  assert.equal(whiteCount / samples.length, 1, `HUD text must be 100% white: ${JSON.stringify(scene)}`);
  for (const { label, color } of samples) {
    assert.equal(color, 'rgb(255, 255, 255)', `HUD text must be opaque white: ${label}`);
  }
  const sceneContrast = assertTextContrast(scene, ' over the game scene');
  const bright = await measureTextContrast(page, samples, { style: HUD_BACKDROP + WHITE_SCENE, glyphMask });
  const whiteContrast = assertTextContrast(bright, ' over a white scene');
  return { count: samples.length, sceneContrast, whiteContrast };
}

async function assertVisibleHudForeground(page, expectedText) {
  // Keep the FPS and altitude text stable while matching each glyph mask to the backing screenshots.
  const resume = await page.evaluateHandle(() => {
    const { hud } = window.__seer;
    const recordFrame = hud.quality.recordFrame;
    const setMoveState = hud.setMoveState;
    hud.quality.recordFrame = () => {};
    hud.setMoveState = () => {};
    return () => {
      hud.quality.recordFrame = recordFrame;
      hud.setMoveState = setMoveState;
    };
  });
  try {
    return await sampleVisibleHudForeground(page, expectedText);
  } finally {
    await resume.evaluate((restore) => restore());
    await resume.dispose();
  }
}

export async function verifyHudForeground(page) {
  const fps = page.locator('#osFps');
  const coreText = ['海洋星浅水区', '中央沙路', '前往深水区', '左摇杆移动 · 右滑转视角', '冲刺', '上浮', '下沉', '背包'];
  const idle = await assertVisibleHudForeground(page, [...coreText, 'FPS']);

  await fps.click();
  await page.evaluate(() => window.__seer.hud.showToast('画面已恢复', 0));
  await page.keyboard.down('Shift');
  let active;
  try {
    await page.waitForFunction(() => {
      const status = document.getElementById('osMoveStatus');
      return status.dataset.mode === 'sprint' && getComputedStyle(status).opacity === '1' &&
        getComputedStyle(document.getElementById('osToast')).opacity === '1';
    });
    active = await assertVisibleHudForeground(page, [...coreText, 'FPS', 'ms', '冲刺中', '画面已恢复']);
  } finally {
    await page.keyboard.up('Shift');
    await page.evaluate(() => window.__seer.hud.hideToast());
    await page.locator('#osToast').waitFor({ state: 'hidden' });
  }

  const ascend = await page.locator('#osAscendBtn').boundingBox();
  await page.mouse.move(ascend.x + ascend.width / 2, ascend.y + ascend.height / 2);
  await page.mouse.down();
  try {
    await page.waitForFunction(() => window.__seer.walker.altitude >= 0.5);
  } finally {
    await page.mouse.up();
  }
  const moveStatus = page.locator('#osMoveStatus');
  await page.waitForFunction(() => {
    const status = document.getElementById('osMoveStatus');
    return status.dataset.mode === 'hover' && getComputedStyle(status).opacity === '1';
  });
  assert.match(await moveStatus.textContent(), /^水中悬浮 · \+\d+\.\dm$/);
  const depthLayout = await moveStatus.evaluate((el) => {
    const status = el.getBoundingClientRect();
    const entry = document.getElementById('osSceneSwitch').getBoundingClientRect();
    return { gap: status.top - entry.bottom, sharesLeftEdge: status.left === entry.left, radius: getComputedStyle(el).borderRadius };
  });
  assert.ok(depthLayout.gap >= 6 && depthLayout.gap <= 14 && depthLayout.sharesLeftEdge);
  assert.equal(depthLayout.radius, '999px');
  const hovering = await assertVisibleHudForeground(page, [...coreText, 'ms', '水中悬浮']);
  await page.evaluate(() => window.__seer.oceanStar.resetToSpawn(window.__seer.cam));
  await moveStatus.waitFor({ state: 'hidden' });

  await fps.click();
  const panel = page.getByRole('dialog', { name: '画质设置' });
  await page.locator('#osQualityBtn').click();
  await page.waitForFunction(() => getComputedStyle(document.getElementById('osQualityPanel')).opacity === '1');
  const settingsText = ['画质设置', '低', '中', '高', '流畅优先', '平衡画质', '细节优先', '保留反射和景深', '显示帧率'];
  const settings = await assertVisibleHudForeground(page, settingsText);
  await page.evaluate(() => window.__seer.hud.setGlassFallback(true));
  let fallback;
  try {
    fallback = await assertVisibleHudForeground(page, settingsText);
  } finally {
    await page.evaluate(() => window.__seer.hud.setGlassFallback(false));
  }
  await panel.getByRole('button', { name: '显示帧率' }).click();
  await panel.getByRole('button', { name: '关闭画质设置' }).click();
  await panel.waitFor({ state: 'hidden' });

  await page.evaluate(() => window.__seer.hud.showError({ title: '画面渲染已中断', onDismiss: () => {} }));
  let error;
  try {
    await page.waitForFunction(() => getComputedStyle(document.getElementById('osErrorAlert')).opacity === '1');
    error = await assertVisibleHudForeground(page, ['画面渲染已中断', '请检查网络连接', '重新加载', '继续浏览']);
  } finally {
    await page.evaluate(() => window.__seer.hud.hideError());
    await page.locator('#osErrorAlert').waitFor({ state: 'hidden' });
  }
  return { idle, active, hovering, settings, fallback, error };
}
