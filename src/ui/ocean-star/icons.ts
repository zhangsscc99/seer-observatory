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
