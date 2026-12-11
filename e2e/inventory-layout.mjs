import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fixture = new URL('./fixtures/inventory-6742aa6-390x844.json', import.meta.url);

export function readInventoryLayout(dialog) {
  return dialog.evaluate((root) => {
    const elements = [];
    function measure(element, depth) {
      if (!element?.getClientRects().length) return;
      const label = element.dataset.category ?? element.dataset.pet ??
        (element.matches('.inventory-pet-stats dt') ? element.textContent : '');
      const name = [element.id || element.classList[0] || element.localName, label].filter(Boolean).join(' ');
      const { x, y, width, height } = element.getBoundingClientRect();
      const fontSize = parseFloat(getComputedStyle(element).fontSize);
      elements.push([depth, name, x, y, width, height, fontSize]);

      if (element.matches('.inventory-stage-view')) {
        measure(element.querySelector('canvas'), depth + 1);
      } else if (!element.matches('svg, .inventory-skill small')) {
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
  const expected = JSON.parse(readFileSync(fixture, 'utf8'));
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
