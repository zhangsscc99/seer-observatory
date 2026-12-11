// Minimal monochrome line-art SVG icons (zero emoji, inherits pure white glass text color).

const SVG_NS = 'http://www.w3.org/2000/svg';

function createIcon(size: number, children: Array<{ tag: string; attrs: Record<string, string> }>): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('os-icon');
  for (const child of children) {
    const el = document.createElementNS(SVG_NS, child.tag);
    for (const [k, v] of Object.entries(child.attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

const inventoryGlyphs = {
  backpack: 'M8 6V5a4 4 0 0 1 8 0v1M7 6h10l2 3v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9l2-3ZM8 11h8v5H8zM11 13h2',
  pets: 'M4 10 3 4l6 3h6l6-3-1 6v4a8 6 0 0 1-16 0zM8 12v1m8-1v1m-6 3 2 1 2-1',
  materials: 'm12 2 7 6v8l-7 6-7-6V8l7-6Zm0 0v10m7-4-7 4-7-4m7 4v10',
  codex: 'M12 6C9 3 5 3 2 4v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2Zm0 0v15M5 8h3m-3 4h3m8-4h3m-3 4h3',
  close: 'm6 6 12 12M18 6 6 18',
  flame: 'M13 2c1 6 7 7 7 13a8 8 0 0 1-16 0c0-4 3-6 4-8 0 3 1 4 2 5 2-2 4-5 3-10Zm-1 12c-2 2-3 3-3 5a3 3 0 0 0 6 0c0-2-1-3-3-5Z',
  droplet: 'M12 2c3 5 7 8 7 13a7 7 0 0 1-14 0c0-5 4-8 7-13Zm-4 13c0 2 1 3 2 4',
  shell: 'M8 18c-3-1-5-4-5-7a9 9 0 0 1 18 0c0 3-2 6-5 7l1 3H7l1-3Zm0 0L5 9m6 9L9 5m4 13 2-13m1 13 3-9',
  coral: 'M4 21h16m-8 0v-7m0 0 5-4V5l2-2m-2 5 4-2m-9 8-5-2V6L4 3m3 6-4-1m9 6V8l2-3',
  crystal: 'm12 2 4 5v10l-4 5-4-5V7l4-5Zm0 0v20m-4-5-5-3V8l5 3m8 6 5-3V8l-5 3',
  kelp: 'M10 22c-1-8 3-14 8-19m-6 13c6 1 9-3 9-8-5 0-8 3-9 8Zm-2 2C4 17 3 11 4 7c4 2 7 6 6 11Z',
  potion: 'M9 3h6m-5 0v6l-5 7a3 3 0 0 0 2.5 5h9a3 3 0 0 0 2.5-5l-5-7V3m-7 12h10m-5 1v3m-1.5-1.5h3',
  chip: 'M6 6h12v12H6zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4m-8-7-4 5h3l-1 3',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zm7 4v3',
  empty: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4m-7-8h6m-3-3v6',
  sparkle: 'M12 2c.8 6 3 9.2 10 10-7 .8-9.2 4-10 10-.8-6-3-9.2-10-10 7-.8 9.2-4 10-10Z',
} as const;

export function inventoryIcon(name: keyof typeof inventoryGlyphs, size = 20): SVGSVGElement {
  return createIcon(size, [{ tag: 'path', attrs: { d: inventoryGlyphs[name] } }]);
}

export function iconReset(size = 20): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M3.5 12a8.5 8.5 0 1 0 2.4-5.9L3.5 8.5' } },
    { tag: 'path', attrs: { d: 'M3.5 3.8v4.7h4.7' } },
  ]);
}

export function iconSettings(size = 20): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M4 6h7m0-2v4m0-2h9M4 12h12m0-2v4m0-2h4M4 18h4m0-2v4m0-2h12' } },
  ]);
}

export function iconVolumeOn(size = 20): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M11 5.5 6.8 9H4a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h2.8L11 18.5V5.5Z' } },
    { tag: 'path', attrs: { d: 'M15.2 9.2a4.2 4.2 0 0 1 0 5.6' } },
    { tag: 'path', attrs: { d: 'M18 6.8a7.6 7.6 0 0 1 0 10.4' } },
  ]);
}

export function iconVolumeMuted(size = 20): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M11 5.5 6.8 9H4a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h2.8L11 18.5V5.5Z' } },
    { tag: 'path', attrs: { d: 'M15.5 9.5 20.5 14.5' } },
    { tag: 'path', attrs: { d: 'M20.5 9.5 15.5 14.5' } },
  ]);
}

export function iconCompass(size = 14): SVGSVGElement {
  return createIcon(size, [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '8.5' } },
    { tag: 'polygon', attrs: { points: '15.2,8.8 13.4,13.4 8.8,15.2 10.6,10.6' } },
  ]);
}

export function iconSprint(size = 15): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M7 15.5 12 10.5 17 15.5' } },
    { tag: 'path', attrs: { d: 'M7 10.5 12 5.5 17 10.5' } },
  ]);
}

export function iconAscend(size = 16): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M12 18V6' } },
    { tag: 'path', attrs: { d: 'M7 11 12 6 17 11' } },
    { tag: 'path', attrs: { d: 'M6 4.2c2-.9 4-.9 6 0s4 .9 6 0' } },
  ]);
}

export function iconDescend(size = 16): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M12 6v12' } },
    { tag: 'path', attrs: { d: 'M7 13l5 5 5-5' } },
    { tag: 'path', attrs: { d: 'M6 20h12' } },
  ]);
}

export function iconAlert(size = 22): SVGSVGElement {
  return createIcon(size, [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
    { tag: 'path', attrs: { d: 'M12 8v5' } },
    { tag: 'path', attrs: { d: 'M12 16.2h.01' } },
  ]);
}
