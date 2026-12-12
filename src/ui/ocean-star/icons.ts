import type { CapsuleId } from '../../game/inventory.ts';
import { CAPSULE_IMAGES } from '../../render/capture-capsule.ts';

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
  codex: 'M12 6C9 3 5 3 2 4v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2Zm0 0v15M5 8h3m-3 4h3m8-4h3m-3 4h3',
  close: 'm6 6 12 12M18 6 6 18',
  flame: 'M13 2c1 6 7 7 7 13a8 8 0 0 1-16 0c0-4 3-6 4-8 0 3 1 4 2 5 2-2 4-5 3-10Zm-1 12c-2 2-3 3-3 5a3 3 0 0 0 6 0c0-2-1-3-3-5Z',
  droplet: 'M12 2c3 5 7 8 7 13a7 7 0 0 1-14 0c0-5 4-8 7-13Zm-4 13c0 2 1 3 2 4',
  'small-potion': 'M9 4h6m-5 0v6l-4 6a3 3 0 0 0 2.5 4.5h7a3 3 0 0 0 2.5-4.5l-4-6V4M9 14h6',
  potion: 'M9 3h6m-5 0v6l-5 7a3 3 0 0 0 2.5 5h9a3 3 0 0 0 2.5-5l-5-7V3m-7 12h10m-5 1v3m-1.5-1.5h3',
  'full-potion': 'M9 3h6v4l3 3v9a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-9l3-3Zm0 4h6m-3 5v6m-3-3h6',
  chip: 'M6 6h12v12H6zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4m-8-7-4 5h3l-1 3',
  'canyon-shard': 'm12 2 5 6-2 10-5 4-3-7 1-7 4-6Zm0 0 1 9-3 11m3-11 4-3M8 8l5 3',
  'luminous-spore': 'M5 17c-2-3 0-6 2-7 0-3 2-5 5-5s5 2 5 5c2 1 4 4 2 7s-12 4-14 0Zm7-4v1m-4 1v1m8-1v1',
  'abyssal-gold': 'm8 21-4-5 1-5 4 1m4 9-4-7 2-9 4-3 3 6-2 9-3 4Zm4-1 1-7 4-1-1 5-4 3Z',
  empty: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4m-7-8h6m-3-3v6',
  sparkle: 'M12 2c.8 6 3 9.2 10 10-7 .8-9.2 4-10 10-.8-6-3-9.2-10-10 7-.8 9.2-4 10-10Z',
} as const;

const capsuleGlyphs = {
  'basic-capsule': 'M15.5 12h2.25',
  'advanced-capsule': 'M15 10.5h3m-3 3h3',
  'high-capsule': 'M16.5 9.5v5m-2.5-2.5h5',
} as const;

export function inventoryIcon(name: keyof typeof inventoryGlyphs | CapsuleId, size = 20): SVGSVGElement | HTMLImageElement {
  switch (name) {
    case 'super-capsule':
    case 'ultimate-capsule': {
      const icon = new Image(size, size);
      icon.src = CAPSULE_IMAGES[name];
      icon.alt = '';
      icon.draggable = false;
      icon.className = 'os-icon';
      icon.style.objectFit = 'contain';
      return icon;
    }
    case 'basic-capsule':
    case 'advanced-capsule':
    case 'high-capsule': {
      const transform = 'rotate(-32 12 12)';
      return createIcon(size, [
        { tag: 'rect', attrs: { x: '2', y: '6', width: '20', height: '12', rx: '6',
          fill: 'currentColor', 'fill-opacity': '.18', transform } },
        { tag: 'path', attrs: { d: 'M12 6.8h4a5.2 5.2 0 0 1 0 10.4h-4Z', stroke: 'none',
          fill: 'var(--os-capsule-accent, currentColor)', 'fill-opacity': '.5', transform } },
        { tag: 'path', attrs: { d: 'M12 6v12m-6-7.7c.5-.8 1.3-1.2 2.6-1.2', transform } },
        { tag: 'path', attrs: { d: capsuleGlyphs[name], 'stroke-width': '1.3', transform } },
      ]);
    }
  }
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

export function iconClose(size = 20): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'm6.5 6.5 11 11m0-11-11 11' } },
  ]);
}

export function iconExit(size = 20): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M11 5H5v14h6m-2-7h12m-4-4 4 4-4 4' } },
  ]);
}

export function iconQualityLayers(count: number, size = 24): SVGSVGElement {
  const paths = ['M3 7.5 12 3l9 4.5-9 4.5-9-4.5Z', 'm3 12 9 4.5 9-4.5', 'm3 16.5 9 4.5 9-4.5'];
  return createIcon(size, paths.slice(0, count).map((d) => ({ tag: 'path', attrs: { d } })));
}

export function iconCheck(size = 14): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'm5 12 4.5 4.5L19 7' } },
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
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '8' } },
    { tag: 'path', attrs: { d: 'M12 2v4m0 12v4M2 12h4m12 0h4' } },
    { tag: 'path', attrs: { d: 'm15.9 8.1-2.2 5.6-5.6 2.2 2.2-5.6 5.6-2.2Z', fill: 'currentColor', stroke: 'none' } },
  ]);
}

export function iconSceneSwitch(size = 14): SVGSVGElement {
  return createIcon(size, [{ tag: 'path', attrs: { d: 'M4 12h15m-6-6 6 6-6 6' } }]);
}

export function iconSprint(size = 15): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'm5 7 5 5-5 5m6-11 6 6-6 6' } },
    { tag: 'path', attrs: { d: 'M17 12h3' } },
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

export function iconPulse(size = 16): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M3 13h4l2.5-6 3.5 10 2.5-5H21' } },
  ]);
}

export function iconLoading(size = 20): SVGSVGElement {
  return createIcon(size, [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '8.5', 'stroke-opacity': '.25' } },
    { tag: 'path', attrs: { d: 'M12 3.5a8.5 8.5 0 0 1 8.5 8.5' } },
  ]);
}

export function iconMap(size = 22): SVGSVGElement {
  return createIcon(size, [
    { tag: 'path', attrs: { d: 'M3 5.5 9 3l6 2.5L21 3v15.5L15 21l-6-2.5L3 21ZM9 3v15.5m6-13V21' } },
  ]);
}

export function iconLock(size = 15): SVGSVGElement {
  return createIcon(size, [
    { tag: 'rect', attrs: { x: '5', y: '10', width: '14', height: '11', rx: '3', fill: 'currentColor' } },
    { tag: 'path', attrs: { d: 'M7.5 10V7a4.5 4.5 0 0 1 9 0v3', 'stroke-width': '2.3' } },
  ]);
}

const cabinPaths = {
  船长室: 'M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3M19.5 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  机械室: 'M21 8a6 6 0 0 1-7.8 6L6.7 20.5a2.5 2.5 0 0 1-3.5-3.6l6.5-6.5a6 6 0 0 1 7.5-7.5L13 7l4 4 4-4Z',
  精灵中心: 'M7 7 4 3 3 10a9 8 0 1 0 18 0l-1-7-4 4Q12 5 7 7Zm1 6h.1m7.9 0h.1M10 16q2 2 4 0',
  训练室: 'M5 12a7 7 0 1 1 14 0 7 7 0 1 1-14 0ZM12 2v5m0 10v5M2 12h5m10 0h5m-8 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  传送舱: 'M8 15c-3 .5-5 1.5-5 3 0 4 18 4 18 0 0-1.5-2-2.5-5-3M12 17V3m-5 5 5-5 5 5',
  储物仓: 'm3 7 9-5 9 5v10l-9 5-9-5Zm0 0 9 5 9-5m-9 5v10M7.5 4.5l9 5v4',
};

export function iconCabin(name: keyof typeof cabinPaths): SVGSVGElement {
  return createIcon(24, [{ tag: 'path', attrs: { d: cabinPaths[name] } }]);
}
