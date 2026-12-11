import { OCEAN_STAR, zoneLabel, type ZoneId } from '../../game/ocean-star.ts';
import { iconCompass } from './icons.ts';

export class ZoneBanner {
  readonly el: HTMLDivElement;
  private readonly textEl: HTMLSpanElement;
  private currentZone: ZoneId | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'os-zone-banner os-glass';
    this.el.id = 'osZoneBanner';

    const title = document.createElement('h1');
    title.className = 'os-zone-title';
    const heading = document.createElement('span');
    heading.className = 'os-zone-heading';
    heading.textContent = OCEAN_STAR.title;
    title.append(iconCompass(14), heading);

    const sub = document.createElement('div');
    sub.className = 'os-zone-sub';
    const dot = document.createElement('span');
    dot.className = 'os-zone-dot';
    dot.setAttribute('aria-hidden', 'true');
    this.textEl = document.createElement('span');
    this.textEl.className = 'os-zone-text';
    this.textEl.id = 'osZoneText';
    sub.append(dot, this.textEl);

    this.el.append(title, sub);
    this.setZone('center-path');
  }

  setZone(zone: ZoneId): void {
    if (zone === this.currentZone) return;
    this.currentZone = zone;
    const label = zoneLabel(zone);
    this.textEl.textContent = label;
    this.el.title = label;
    this.el.dataset.zone = zone;
  }
}
