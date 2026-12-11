import './inventory.css';
import yanhuohouThumb from '../../../assets-src/models/pets/yanhuohou-preview.png?url';
import beierThumb from '../../../assets-src/models/pets/beier-preview.png?url';
import {
  PET_SPECIES, type Inventory, type InventoryItemId, type InventoryState, type OwnedPet, type PetId,
} from '../../game/inventory.ts';
import { PetPreview } from '../../render/pet-preview.ts';
import { inventoryIcon } from './icons.ts';
import { experience, renderAbilities, renderCodex, renderEmpty, renderPetInfo, renderScans, renderTools } from './inventory-content.ts';

const categories = { pets: '精灵', codex: '图鉴' } as const;
const tabs = { info: '信息', abilities: '能力', tools: '道具' } as const;
const thumbnails: Record<PetId, string> = { yanhuohou: yanhuohouThumb, beier: beierThumb };
const rosterCapacity = 6;
type Category = keyof typeof categories;
type Tab = keyof typeof tabs;

export class InventoryPanel {
  readonly trigger: HTMLButtonElement;
  private readonly dialog: HTMLDialogElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly nav: HTMLElement;
  private readonly tabList: HTMLElement;
  private readonly panels: Record<Category, HTMLElement>;
  private readonly tabPanels: Record<Tab, HTMLElement>;
  private readonly scanPanel: HTMLElement;
  private readonly roster: HTMLElement;
  private readonly rosterCount: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly stageView: HTMLElement;
  private readonly portrait: HTMLImageElement;
  private readonly codexLink: HTMLButtonElement;
  private readonly inventory: Inventory;
  private readonly onOpenChange: (open: boolean) => void;
  private category: Category = 'pets';
  private tab: Tab = 'info';
  private pet: PetId | null;
  private tool: InventoryItemId | null = null;
  private preview?: PetPreview;

  constructor(inventory: Inventory, actions: HTMLElement, onOpenChange: (open: boolean) => void) {
    this.inventory = inventory;
    this.onOpenChange = onOpenChange;
    this.pet = inventory.snapshot.equippedPet;

    this.trigger = document.createElement('button');
    this.trigger.type = 'button';
    this.trigger.id = 'osInventoryBtn';
    this.trigger.className = 'os-btn os-action-pad-btn os-glass os-inventory-trigger';
    this.trigger.setAttribute('aria-haspopup', 'dialog');
    this.trigger.setAttribute('aria-controls', 'osInventory');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.setAttribute('aria-keyshortcuts', 'B Tab');
    this.trigger.title = '精灵背包（B / Tab）';
    const triggerLabel = document.createElement('span');
    triggerLabel.textContent = '背包';
    this.trigger.append(inventoryIcon('backpack', 22), triggerLabel);
    actions.append(this.trigger);

    this.dialog = document.createElement('dialog');
    this.dialog.id = 'osInventory';
    this.dialog.className = 'inventory-dialog inventory-glass';
    this.dialog.setAttribute('aria-labelledby', 'inventory-title');
    this.dialog.innerHTML = `
      <header class="inventory-header">
        <span class="inventory-emblem" aria-hidden="true"></span>
        <h1 id="inventory-title">精灵背包</h1>
        <button type="button" class="inventory-close inventory-button inventory-glass" aria-label="关闭背包" autofocus></button>
      </header>
      <nav class="inventory-nav inventory-glass" aria-label="背包分类"></nav>
      <div class="inventory-body">
        <section class="inventory-pets" data-category-panel="pets" aria-label="精灵">
          <section class="inventory-stage inventory-glass" aria-label="3D 精灵预览">
            <div class="inventory-stage-caption">
              <div class="inventory-stage-identity"><h2></h2><span class="inventory-element"></span></div>
              <button type="button" class="inventory-codex-link inventory-button inventory-glass">查看图鉴</button>
            </div>
            <div class="inventory-stage-view">
              <img alt="" draggable="false" loading="lazy">
              <span class="inventory-preview-error" role="status">3D 预览暂不可用</span>
            </div>
          </section>
          <section class="inventory-detail inventory-glass" aria-label="精灵详情">
            <div class="inventory-tabs" role="tablist" aria-label="精灵详情标签"></div>
            ${Object.keys(tabs).map((tab) => `
              <div class="inventory-tab-panel inventory-scroll" id="inventory-panel-${tab}"
                data-tab-panel="${tab}" role="tabpanel" aria-labelledby="inventory-tab-${tab}" tabindex="0"></div>
            `).join('')}
          </section>
          <section class="inventory-roster" aria-labelledby="inventory-roster-title">
            <div class="inventory-section-heading"><h2 id="inventory-roster-title">随行精灵</h2><span class="inventory-roster-count"></span></div>
            <div class="inventory-roster-track" role="group" aria-label="精灵槽位" tabindex="0"></div>
          </section>
        </section>
        <section class="inventory-category inventory-scroll inventory-glass" data-category-panel="codex" aria-label="图鉴" tabindex="0" hidden></section>
      </div>`;

    const find = <T extends HTMLElement>(selector: string): T => this.dialog.querySelector<T>(selector)!;
    this.closeButton = find('.inventory-close');
    this.closeButton.append(inventoryIcon('close', 22));
    find('.inventory-emblem').append(inventoryIcon('backpack', 23));
    this.nav = find('.inventory-nav');
    this.tabList = find('.inventory-tabs');
    this.panels = {
      pets: find('[data-category-panel="pets"]'),
      codex: find('[data-category-panel="codex"]'),
    };
    renderCodex(this.panels.codex, thumbnails);
    this.scanPanel = find('.inventory-codex-scans');
    this.tabPanels = {
      info: find('[data-tab-panel="info"]'), abilities: find('[data-tab-panel="abilities"]'), tools: find('[data-tab-panel="tools"]'),
    };
    this.roster = find('.inventory-roster-track');
    this.rosterCount = find('.inventory-roster-count');
    this.stage = find('.inventory-stage');
    this.stageView = find('.inventory-stage-view');
    this.portrait = find('.inventory-stage-view img');
    this.codexLink = find('.inventory-codex-link');

    for (const category of Object.keys(categories) as Category[]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'inventory-nav-button inventory-button';
      button.dataset.category = category;
      button.append(inventoryIcon(category, 21), categories[category]);
      button.addEventListener('click', () => this.selectCategory(category));
      this.nav.append(button);
    }
    for (const tab of Object.keys(tabs) as Tab[]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = `inventory-tab-${tab}`;
      button.className = 'inventory-tab inventory-button';
      button.dataset.tab = tab;
      button.textContent = tabs[tab];
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', `inventory-panel-${tab}`);
      button.addEventListener('click', () => this.selectTab(tab));
      this.tabList.append(button);
    }
    this.selectCategory('pets');
    this.selectTab('info');

    this.trigger.addEventListener('click', (event) => {
      if (event.detail > 0) this.trigger.blur();
      this.open();
    });
    this.closeButton.addEventListener('click', () => this.close());
    this.dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.close();
    });
    this.dialog.addEventListener('close', () => {
      if (this.isOpen) return;
      this.dialog.classList.remove('is-closing');
      this.trigger.setAttribute('aria-expanded', 'false');
      this.preview?.pause();
      this.onOpenChange(false);
    });
    this.dialog.addEventListener('contextmenu', (event) => event.preventDefault());
    this.tabList.addEventListener('keydown', (event) => this.moveTabFocus(event));
    this.bindRosterDrag();
    this.codexLink.addEventListener('click', () => this.showPetInCodex());
    this.roster.addEventListener('click', (event) => {
      const card = (event.target as Element).closest<HTMLButtonElement>('button[data-pet]');
      if (!card) return;
      this.pet = card.dataset.pet as PetId;
      this.renderPet(inventory.snapshot);
    });
    this.tabPanels.info.addEventListener('click', (event) => {
      const equip = (event.target as Element).closest<HTMLButtonElement>('button[data-equip]');
      if (equip && inventory.equipPet(equip.dataset.equip as PetId)) this.tabPanels.info.focus({ preventScroll: true });
    });
    this.tabPanels.tools.addEventListener('click', (event) => this.selectTool(event));

    document.body.append(this.dialog);
    inventory.subscribe((state) => this.renderInventory(state));
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  handleShortcut(event: KeyboardEvent): boolean {
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    const inGame = event.target === document.body || event.target instanceof HTMLCanvasElement;
    const openWithTab = event.code === 'Tab' && !event.shiftKey && inGame && !this.isOpen;
    if (event.code !== 'KeyB' && !openWithTab) return false;
    event.preventDefault();
    if (!event.repeat) {
      if (this.isOpen) this.close();
      else this.open();
    }
    return true;
  }

  renderPreview(now: number): void {
    if (this.dialog.open && this.category === 'pets' && this.pet) this.preview?.render(now);
  }

  inspectPreview() {
    return this.preview?.inspect() ?? null;
  }

  private open(): void {
    if (this.isOpen) return;
    this.dialog.classList.remove('is-closing');
    this.dialog.showModal();
    this.trigger.setAttribute('aria-expanded', 'true');
    this.onOpenChange(true);
    this.selectPreview();
  }

  private close(): void {
    if (!this.isOpen || this.dialog.classList.contains('is-closing')) return;
    this.dialog.classList.add('is-closing');
    void Promise.allSettled(this.dialog.getAnimations().map((animation) => animation.finished)).then(() => {
      this.dialog.close();
    });
  }

  private selectCategory(category: Category): void {
    this.category = category;
    for (const button of this.nav.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.category === category));
    }
    for (const [key, panel] of Object.entries(this.panels)) panel.hidden = key !== category;
    this.selectPreview();
  }

  private showPetInCodex(): void {
    const entry = this.panels.codex.querySelector<HTMLElement>(`[data-codex-pet="${this.pet}"]`);
    if (!entry) return;
    this.selectCategory('codex');
    entry.focus({ preventScroll: true });
    entry.scrollIntoView({ block: 'nearest' });
  }

  private selectTab(tab: Tab): void {
    this.tab = tab;
    for (const button of this.tabList.querySelectorAll('button')) {
      const selected = button.dataset.tab === tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    for (const [key, panel] of Object.entries(this.tabPanels)) panel.hidden = key !== tab;
  }

  private moveTabFocus(event: KeyboardEvent): void {
    const choices = Object.keys(tabs) as Tab[];
    const current = choices.indexOf(this.tab);
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (current + choices.length - 1) % choices.length; break;
      case 'ArrowRight': next = (current + 1) % choices.length; break;
      case 'Home': next = 0; break;
      case 'End': next = choices.length - 1; break;
      default: return;
    }
    event.preventDefault();
    this.selectTab(choices[next]);
    this.tabList.querySelector<HTMLButtonElement>(`[data-tab="${this.tab}"]`)?.focus();
  }

  private bindRosterDrag(): void {
    const track = this.roster;
    let drag: { pointerId: number; x: number; scroll: number; active: boolean } | null = null;
    track.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      drag = { pointerId: event.pointerId, x: event.clientX, scroll: track.scrollLeft, active: false };
    });
    track.addEventListener('pointermove', (event) => {
      if (!drag || drag.pointerId !== event.pointerId || !(event.buttons & 1)) return;
      const distance = event.clientX - drag.x;
      if (!drag.active) {
        if (Math.abs(distance) < 6) return;
        drag.active = true;
        track.setPointerCapture(event.pointerId);
        track.classList.add('is-dragging');
      }
      track.scrollLeft = drag.scroll - distance;
    });
    const end = (event: PointerEvent) => {
      if (drag?.pointerId !== event.pointerId) return;
      drag = null;
      track.classList.remove('is-dragging');
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    track.addEventListener('lostpointercapture', end);
  }

  private selectTool(event: MouseEvent): void {
    const card = (event.target as Element).closest<HTMLButtonElement>('button[data-item]');
    if (!card) return;
    const id = card.dataset.item as InventoryItemId;
    this.tool = this.tool === id ? null : id;
    const panel = this.tabPanels.tools;
    renderTools(panel, this.inventory.snapshot.items, this.tool);
    panel.querySelector<HTMLButtonElement>(`[data-item="${id}"]`)?.focus({ preventScroll: true });
  }

  private renderInventory(state: InventoryState): void {
    if (!state.pets.some(({ id }) => id === this.pet)) this.pet = state.equippedPet;
    for (const count of this.panels.codex.querySelectorAll<HTMLElement>('[data-codex-captures]')) {
      const encounters = state.captures.filter(({ pet }) => pet === count.dataset.codexCaptures);
      const captured = encounters.filter(({ outcome }) => outcome === 'captured').length;
      count.textContent = `对战记录 · 击败 ${encounters.length - captured} · 捕捉 ${captured}`;
      count.hidden = encounters.length === 0;
    }
    this.renderRoster(state.pets);
    this.renderPet(state);
    renderTools(this.tabPanels.tools, state.items, this.tool);
    renderScans(this.scanPanel, state.scans);
  }

  private renderPet(state: InventoryState): void {
    const pet = state.pets.find(({ id }) => id === this.pet);
    this.stage.hidden = !pet;
    if (!pet) {
      this.selectPreview();
      renderEmpty(this.tabPanels.info, 'pets', '暂无随行精灵', '获得的精灵会出现在随行队伍里。');
      renderEmpty(this.tabPanels.abilities, 'pets', '暂无能力值', '选择随行精灵后可查看能力值。');
      return;
    }

    const species = PET_SPECIES[pet.id];
    this.stage.dataset.pet = pet.id;
    this.stage.querySelector('h2')!.textContent = species.name;
    this.stage.querySelector('.inventory-element')!.replaceChildren(
      inventoryIcon(pet.id === 'beier' ? 'droplet' : 'flame', 15), species.element,
    );
    this.portrait.src = thumbnails[pet.id];
    this.codexLink.setAttribute('aria-label', `查看图鉴（${species.name}）`);
    this.selectPreview();
    for (const card of this.roster.querySelectorAll<HTMLButtonElement>('button[data-pet]')) {
      card.setAttribute('aria-pressed', String(card.dataset.pet === pet.id));
    }
    renderPetInfo(this.tabPanels.info, pet, state.equippedPet === pet.id);
    renderAbilities(this.tabPanels.abilities, pet);
  }

  private selectPreview(): void {
    if (!this.dialog.open) return;
    if (this.category === 'pets' && !this.pet) {
      this.preview?.pause();
      return;
    }
    try {
      this.preview ??= new PetPreview(this.stageView);
      if (this.category === 'pets' && this.pet) {
        this.preview.select(this.pet);
      } else {
        this.preview.pause();
        for (const canvas of this.panels.codex.querySelectorAll<HTMLCanvasElement>('[data-codex-preview]')) {
          void this.preview.renderThumbnail(canvas.dataset.codexPreview as PetId, canvas);
        }
      }
    } catch {
      this.stageView.dataset.preview = 'unavailable';
    }
  }

  private renderRoster(pets: readonly OwnedPet[]): void {
    this.rosterCount.textContent = `${pets.length} / ${rosterCapacity}`;
    const scroll = this.roster.scrollLeft;
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLButtonElement>('.inventory-pet-card[data-pet]')?.dataset.pet;
    const cards = pets.map((pet) => this.petCard(pet));
    this.roster.replaceChildren(...cards);
    for (let i = cards.length; i < rosterCapacity; i++) {
      const slot = document.createElement('div');
      slot.className = 'inventory-pet-card inventory-slot inventory-glass';
      slot.append(inventoryIcon('empty', 19), '空槽');
      this.roster.append(slot);
    }
    this.roster.scrollLeft = scroll;
    if (focused) this.roster.querySelector<HTMLButtonElement>(`[data-pet="${focused}"]`)?.focus({ preventScroll: true });
  }

  private petCard(pet: OwnedPet): HTMLButtonElement {
    const { id } = pet;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'inventory-pet-card inventory-button inventory-glass';
    card.dataset.pet = id;
    const image = document.createElement('img');
    image.src = thumbnails[id];
    image.alt = '';
    image.draggable = false;
    image.loading = 'lazy';
    card.innerHTML = `<span><strong>${PET_SPECIES[id].name}</strong><small>Lv. ${pet.level}</small></span>${experience(pet)}`;
    card.prepend(image);
    return card;
  }
}
