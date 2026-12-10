import { OCEAN_STAR, zoneLabel, type ZoneId } from '../../game/ocean-star.ts';
import { iconCompass } from './icons.ts';
import { ZONE_VISUALS } from './theme.ts';

export class ZoneBanner {
  readonly el: HTMLDivElement;
  private readonly dotEl: HTMLSpanElement;
  private readonly textEl: HTMLSpanElement;
  private currentZone: ZoneId | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'os-zone-banner os-glass';
    this.el.id = 'osZoneBanner';

    const mark = iconCompass(26);
    mark.classList.add('os-zone-mark');

    const copy = document.createElement('div');
    const title = document.createElement('h1');
    title.className = 'os-zone-heading';
    title.textContent = '珊瑚浅滩';
    title.setAttribute('aria-label', OCEAN_STAR.title);

    const sub = document.createElement('div');
    sub.className = 'os-zone-sub';
    this.dotEl = document.createElement('span');
    this.dotEl.className = 'os-zone-dot';
    this.dotEl.setAttribute('aria-hidden', 'true');
    this.textEl = document.createElement('span');
    this.textEl.className = 'os-zone-text';
    this.textEl.id = 'osZoneText';
    sub.append(this.dotEl, this.textEl);

    copy.append(title, sub);
    this.el.append(mark, copy);
    this.setZone('center-path');
  }

  setZone(zone: ZoneId): void {
    if (zone === this.currentZone) return;
    this.currentZone = zone;
    const vis = ZONE_VISUALS[zone];
    this.dotEl.style.opacity = String(vis.markerOpacity);
    this.textEl.textContent = vis.shortName;
    this.el.title = zoneLabel(zone);
    this.el.dataset.zone = zone;
  }
}
