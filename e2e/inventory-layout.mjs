import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixture = new URL('./fixtures/inventory-6742aa6-390x844.json', import.meta.url);

export function readInventoryLayout(dialog) {
  return dialog.evaluate((root) => {
    const elements = [];
    function measure(element, depth) {
      if (!element?.getClientRects().length || element.matches('.inventory-manage, .inventory-capture-facts')) return;
      const label = element.dataset.category ?? element.dataset.pet ??
        (element.matches('.inventory-pet-stats dt') ? element.textContent : '');
      const name = [element.id || element.classList[0] || element.localName, label].filter(Boolean).join(' ');
      const { x, y, width, height } = element.getBoundingClientRect();
      const fontSize = parseFloat(getComputedStyle(element).fontSize);
      elements.push([depth, name, x, y, width, height, fontSize]);

      if (element.matches('.inventory-stage-view')) {
        measure(element.querySelector('canvas'), depth + 1);
      } else if (!element.matches('svg, .inventory-skill small, button.inventory-pet-card')) {
        for (const child of element.children) measure(child, depth + 1);
      }
    }
    measure(root, 0);
    return elements;
  });
}

function variance(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
}

export async function verifyFrozenInventoryLayout(dialog) {
  // A90 changes card contents and adds controls inside the detail panel. Keep the A74 fixture for their containers.
  let measuringCard = false;
  const expected = JSON.parse(readFileSync(fixture, 'utf8')).filter(([depth, name]) => {
    if (depth <= 5) measuringCard = depth === 5 && name.startsWith('inventory-pet-card ');
    return !measuringCard || depth === 5;
  });
  const actual = await readInventoryLayout(dialog);
  const shape = (elements) => elements.map(([depth, name]) => [depth, name]);
  assert.deepEqual(shape(actual), shape(expected), 'inventory elements and order must match 6742aa6');

  let maxPosition = 0;
  let maxSize = 0;
  const positionDeltas = [];
  const sizeDeltas = [];
  for (const [i, [, name, x, y, width, height, fontSize]] of actual.entries()) {
    const [, , baseX, baseY, baseWidth, baseHeight, baseFontSize] = expected[i];
    const dx = x - baseX;
    const dy = y - baseY;
    const dw = width - baseWidth;
    const dh = height - baseHeight;
    positionDeltas.push(dx, dy);
    sizeDeltas.push(dw, dh);
    const position = Math.max(Math.abs(dx), Math.abs(dy));
    const size = Math.max(Math.abs(dw), Math.abs(dh));
    assert.ok(position <= 4, `${name} moved ${position}px from 6742aa6`);
    assert.ok(size <= 4, `${name} resized by ${size}px from 6742aa6`);
    assert.equal(fontSize, baseFontSize, `${name} font size must match 6742aa6`);
    maxPosition = Math.max(maxPosition, position);
    maxSize = Math.max(maxSize, size);
  }
  return {
    elements: actual.length,
    maxPosition,
    maxSize,
    positionVariance: variance(positionDeltas),
    sizeVariance: variance(sizeDeltas),
  };
}

async function checkPortraitLayout() {
  const { chromium } = await import('playwright');
  const { preview } = await import('vite');
  const server = process.env.SEER_URL ? null : await preview({
    root: fileURLToPath(new URL('..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
  });
  const args = process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
    ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'];
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args }).catch((error) => {
      if (!String(error).includes("Executable doesn't exist")) throw error;
      return chromium.launch({ headless: true, channel: 'chrome', args });
    });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    await page.goto(process.env.SEER_URL ?? server.resolvedUrls.local[0], { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
    await page.locator('#osInventoryBtn').tap();
    const dialog = page.getByRole('dialog', { name: '精灵背包' });
    await dialog.locator('.inventory-stage-view[data-preview="ready"]').waitFor();
    const { elements, maxPosition, maxSize } = await verifyFrozenInventoryLayout(dialog);
    console.log(`A74 ${elements} elements match 6742aa6, max position/size delta ${maxPosition.toFixed(2)}px/${maxSize.toFixed(2)}px`);
  } finally {
    await browser?.close();
    await server?.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await checkPortraitLayout();
}
