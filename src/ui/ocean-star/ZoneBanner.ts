// Top-left coastal zone banner displaying Ocean Star title & live sub-zone.
import { OCEAN_STAR, zoneLabel, type ZoneId } from '../../game/ocean-star.ts';
import { ZONE_VISUALS } from './theme.ts';

export class ZoneBanner {
  readonly el: HTMLDivElement;
  private readonly dotEl: HTMLSpanElement;
  private readonly textEl: HTMLSpanElement;
  private currentZone: ZoneId | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'os-zone-banner';
    this.el.id = 'osZoneBanner';

    const title = document.createElement('div');
    title.className = 'os-zone-title';
    const badge = document.createElement('span');
    badge.className = 'os-zone-badge';
    badge.setAttribute('aria-hidden', 'true');
    const titleTxt = document.createElement('span');
    titleTxt.textContent = OCEAN_STAR.title;
    title.append(badge, titleTxt);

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
    this.dotEl.style.background = vis.accent;
    this.textEl.textContent = zoneLabel(zone);
    this.el.dataset.zone = zone;
  }
}
