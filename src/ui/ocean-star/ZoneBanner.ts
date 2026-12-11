import { zoneLabel, type ZoneId } from '../../game/ocean-star.ts';
import { iconCompass } from './icons.ts';

export class ZoneBanner {
  readonly el: HTMLDivElement;
  private readonly heading: HTMLSpanElement;
  private readonly textEl: HTMLSpanElement;

  constructor(sceneTitle: string) {
    this.el = document.createElement('div');
    this.el.className = 'os-zone-banner os-glass';
    this.el.id = 'osZoneBanner';

    const title = document.createElement('h1');
    title.className = 'os-zone-title';
    this.heading = document.createElement('span');
    this.heading.className = 'os-zone-heading';
    this.setTitle(sceneTitle);
    title.append(iconCompass(14), this.heading);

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

  setTitle(title: string): void {
    this.heading.textContent = title;
  }

  setZone(zone: ZoneId): void {
    if (this.el.dataset.zone === zone) return;
    this.setSubtitle(zoneLabel(zone));
    this.el.dataset.zone = zone;
  }

  setSubtitle(label: string): void {
    this.textEl.textContent = label;
    this.el.title = label;
    delete this.el.dataset.zone;
  }
}
