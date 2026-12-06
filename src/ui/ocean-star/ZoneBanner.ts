// Top-left white glassmorphism zone banner displaying Ocean Star title & live sub-zone.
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

    const title = document.createElement('div');
    title.className = 'os-zone-title';
    const mark = iconCompass(15);
    mark.classList.add('os-zone-mark');
    const titleTxt = document.createElement('span');
    titleTxt.className = 'os-zone-heading';
    titleTxt.textContent = OCEAN_STAR.title;
    title.append(mark, titleTxt);

    const sub = document.createElement('div');
    sub.className = 'os-zone-sub';
    this.dotEl = document.createElement('span');
    this.dotEl.className = 'os-zone-dot';
    this.dotEl.setAttribute('aria-hidden', 'true');
    this.textEl = document.createElement('span');
    this.textEl.className = 'os-zone-text';
    this.textEl.id = 'osZoneText';
    sub.append(this.dotEl, this.textEl);

    this.el.append(title, sub);
    this.setZone('center-path');
  }

  setZone(zone: ZoneId): void {
    if (zone === this.currentZone) return;
    this.currentZone = zone;
    const vis = ZONE_VISUALS[zone];
    this.dotEl.style.opacity = String(vis.markerOpacity);
    this.textEl.textContent = zoneLabel(zone);
    this.el.dataset.zone = zone;
  }
}
