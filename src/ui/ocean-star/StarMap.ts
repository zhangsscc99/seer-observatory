import type { OceanStarSceneId } from '../../game/ocean-star-scenes.ts';
import { iconCabin, iconClose, iconLock, iconMap } from './icons.ts';
import './star-map.css';

const cabins = ['船长室', '机械室', '精灵中心', '训练室', '传送舱', '储物仓'] as const;
const planets = ['克洛斯星', '火山星', '云霄星', '塞西利亚星', '赫尔卡星', '拜伦号'];
const zones = [
  { scene: 'ocean-star', name: '浅水区' },
  { scene: 'deep', name: '深水区' },
] as const;

interface MapActions {
  current(): OceanStarSceneId;
  onOpenChange(open: boolean): void;
  onTravel(scene: OceanStarSceneId): void;
}

export class StarMap {
  private readonly trigger = document.createElement('button');
  private readonly panel = document.createElement('dialog');
  private readonly notice = document.createElement('div');
  private timer?: number;

  constructor(toolbar: HTMLElement, private readonly actions: MapActions) {
    const { trigger, panel, notice } = this;
    trigger.id = 'osMapBtn';
    trigger.type = 'button';
    trigger.className = 'os-btn os-btn-icon os-glass';
    trigger.title = '星图';
    trigger.setAttribute('aria-label', '打开星图');
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', 'osMap');
    trigger.append(iconMap());
    trigger.addEventListener('click', () => this.open());
    toolbar.append(trigger);

    panel.id = 'osMap';
    panel.className = 'os-map';
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'osMapTitle');
    panel.innerHTML = `
      <header>
        <h1 id="osMapTitle">星图</h1>
        <button type="button" class="os-btn os-btn-icon os-glass" aria-label="关闭星图" autofocus></button>
      </header>
      <div class="os-map-scroll">
        <div class="os-map-chart">
          <section aria-labelledby="osPlanetTitle">
            <h2 id="osPlanetTitle">星球</h2>
            <div class="os-map-orbits">
              <div class="os-map-ocean" data-planet="海洋星" role="group" aria-label="海洋星">
                <h3>海洋星</h3>
                <div class="os-map-zones"></div>
              </div>
            </div>
          </section>
          <section aria-labelledby="osCabinTitle">
            <h2 id="osCabinTitle">赛尔号舱室</h2>
            <div class="os-map-deck"></div>
          </section>
        </div>
      </div>`;
    panel.querySelector('h1')!.prepend(iconMap(26));
    const close = panel.querySelector('header button')!;
    close.append(iconClose(23));
    close.addEventListener('click', () => this.close());
    const zoneRow = panel.querySelector('.os-map-zones')!;
    for (const { scene, name } of zones) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'os-map-zone os-btn';
      button.dataset.scene = scene;
      button.setAttribute('aria-label', `海洋星·${name}`);
      button.innerHTML = `<span>${name}</span>`;
      button.addEventListener('click', () => {
        panel.inert = true;
        actions.onTravel(scene);
      });
      zoneRow.append(button);
    }
    const orbits = panel.querySelector('.os-map-orbits')!;
    const deck = panel.querySelector('.os-map-deck')!;
    for (const name of planets) orbits.append(this.lockedNode(name));
    for (const name of cabins) deck.append(this.lockedNode(name, iconCabin(name)));

    notice.className = 'os-map-notice';
    notice.setAttribute('role', 'status');
    panel.append(notice);
    panel.addEventListener('click', (event) => {
      if (event.target instanceof Element && !event.target.closest('button, h1, h2, h3')) this.close();
    });
    document.body.append(panel);
  }

  get isOpen(): boolean {
    return this.panel.open;
  }

  private open(): void {
    const current = this.actions.current();
    for (const node of this.panel.querySelectorAll<HTMLButtonElement>('[data-scene]')) {
      if (node.dataset.scene === current) node.setAttribute('aria-current', 'location');
      else node.removeAttribute('aria-current');
    }
    // Keep the loading screen and its retry button above the map during travel.
    this.panel.inert = false;
    this.panel.show();
    this.panel.querySelector('.os-map-scroll')!.scrollTop = 0;
    this.trigger.setAttribute('aria-expanded', 'true');
    this.actions.onOpenChange(true);
  }

  close(): void {
    if (!this.isOpen) return;
    clearTimeout(this.timer);
    this.notice.textContent = '';
    this.panel.close();
    this.trigger.setAttribute('aria-expanded', 'false');
    this.actions.onOpenChange(false);
    if (!this.panel.inert) this.trigger.focus({ preventScroll: true });
  }

  private lockedNode(name: string, icon?: SVGSVGElement): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'os-map-locked os-btn';
    if (icon) button.dataset.room = name;
    else button.dataset.planet = name;
    button.setAttribute('aria-label', `${name}，未解锁`);
    button.innerHTML = `<span class="os-map-symbol"><i></i></span><span class="os-map-label">${name}</span>`;
    if (icon) button.querySelector('.os-map-symbol')!.prepend(icon);
    button.querySelector('i')!.append(iconLock());
    button.addEventListener('click', () => {
      clearTimeout(this.timer);
      this.notice.textContent = '等待解锁';
      this.timer = window.setTimeout(() => { this.notice.textContent = ''; }, 1800);
    });
    return button;
  }
}
