import './inventory.css';
import yanhuohouThumb from '../../../assets-src/models/pets/yanhuohou-preview.png?url';
import beierThumb from '../../../assets-src/models/pets/beier-preview.png?url';
import {
  INVENTORY_ITEMS, PET_SPECIES,
  type Inventory, type InventoryItemId, type InventoryState, type OwnedPet, type PetId,
} from '../../game/inventory.ts';
import { PetTurntable } from '../../render/pet-turntable.ts';
import { iconSettings, inventoryIcon } from './icons.ts';
import { experience, renderAbilities, renderCodex, renderEmpty, renderItems, renderPetInfo } from './inventory-content.ts';

const categories = { pets: '精灵', materials: '素材', codex: '图鉴', settings: '设置' } as const;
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
  private readonly roster: HTMLElement;
  private readonly rosterCount: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly stageView: HTMLElement;
  private readonly portrait: HTMLImageElement;
  private readonly rotateButton: HTMLButtonElement;
  private readonly inventory: Inventory;
  private category: Category = 'pets';
  private tab: Tab = 'info';
  private pet: PetId;
  private material: InventoryItemId | null = null;
  private tool: InventoryItemId | null = null;
  private preview?: PetTurntable;

  constructor(inventory: Inventory, actions: HTMLElement) {
    this.inventory = inventory;
    this.pet = inventory.snapshot.equippedPet ?? 'beier';

    this.trigger = document.createElement('button');
    this.trigger.type = 'button';
    this.trigger.id = 'osInventoryBtn';
    this.trigger.className = 'os-btn os-action-pad-btn os-glass os-inventory-trigger';
    this.trigger.setAttribute('aria-haspopup', 'dialog');
    this.trigger.setAttribute('aria-controls', 'osInventory');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.title = '精灵背包';
    this.trigger.append(inventoryIcon('backpack', 22), '背包');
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
            <div class="inventory-stage-caption"><h2></h2><span class="inventory-element"></span></div>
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
        <section class="inventory-category inventory-scroll inventory-glass" data-category-panel="materials" aria-label="素材" tabindex="0" hidden></section>
        <section class="inventory-category inventory-scroll inventory-glass" data-category-panel="codex" aria-label="图鉴" tabindex="0" hidden></section>
        <section class="inventory-category inventory-scroll inventory-glass" data-category-panel="settings" aria-label="设置" tabindex="0" hidden>
          <div class="inventory-section-heading"><h2>设置</h2></div>
          <div class="inventory-setting inventory-glass">
            <div><strong>预览自动旋转</strong><p>控制精灵转台的旋转。</p></div>
            <button type="button" class="inventory-button inventory-toggle" aria-label="预览自动旋转"></button>
          </div>
        </section>
      </div>`;

    const find = <T extends HTMLElement>(selector: string): T => this.dialog.querySelector<T>(selector)!;
    this.closeButton = find('.inventory-close');
    this.closeButton.append(inventoryIcon('close', 22));
    find('.inventory-emblem').append(inventoryIcon('backpack', 23));
    this.nav = find('.inventory-nav');
    this.tabList = find('.inventory-tabs');
    this.panels = {
      pets: find('[data-category-panel="pets"]'), materials: find('[data-category-panel="materials"]'),
      codex: find('[data-category-panel="codex"]'), settings: find('[data-category-panel="settings"]'),
    };
    this.tabPanels = {
      info: find('[data-tab-panel="info"]'), abilities: find('[data-tab-panel="abilities"]'), tools: find('[data-tab-panel="tools"]'),
    };
    this.roster = find('.inventory-roster-track');
    this.rosterCount = find('.inventory-roster-count');
    this.stage = find('.inventory-stage');
    this.stageView = find('.inventory-stage-view');
    this.portrait = find('.inventory-stage-view img');
    this.rotateButton = find('.inventory-toggle');

    for (const category of Object.keys(categories) as Category[]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'inventory-nav-button inventory-button';
      button.dataset.category = category;
      button.append(category === 'settings' ? iconSettings(21) : inventoryIcon(category, 21), categories[category]);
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

    this.trigger.addEventListener('click', () => this.open());
    this.closeButton.addEventListener('click', () => this.close());
    this.dialog.addEventListener('close', () => {
      this.trigger.setAttribute('aria-expanded', 'false');
      this.preview?.pause();
    });
    this.dialog.addEventListener('contextmenu', (event) => event.preventDefault());
    this.rotateButton.addEventListener('click', () => inventory.setAutoRotate(!inventory.snapshot.autoRotate));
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
    this.panels.materials.addEventListener('click', (event) => this.selectItem(event, true));
    this.tabPanels.tools.addEventListener('click', (event) => this.selectItem(event, false));

    document.body.append(this.dialog);
    inventory.subscribe((state) => this.renderInventory(state));
  }

  renderPreview(now: number): void {
    if (this.dialog.open && this.category === 'pets') this.preview?.render(now, this.inventory.snapshot.autoRotate);
  }

  inspectPreview() {
    return this.preview?.inspect() ?? null;
  }

  private open(): void {
    if (this.dialog.open) return;
    this.dialog.showModal();
    this.trigger.setAttribute('aria-expanded', 'true');
    this.selectPreview();
  }

  private close(): void {
    this.dialog.close();
  }

  private selectCategory(category: Category): void {
    this.category = category;
    for (const button of this.nav.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.category === category));
    }
    for (const [key, panel] of Object.entries(this.panels)) panel.hidden = key !== category;
    this.selectPreview();
  }

  private selectTab(tab: Tab): void {
    this.tab = tab;
    for (const button of this.tabList.querySelectorAll('button')) {
      button.setAttribute('aria-selected', String(button.dataset.tab === tab));
    }
    for (const [key, panel] of Object.entries(this.tabPanels)) panel.hidden = key !== tab;
  }

  private selectItem(event: MouseEvent, material: boolean): void {
    const card = (event.target as Element).closest<HTMLButtonElement>('button[data-item]');
    if (!card) return;
    const id = card.dataset.item as InventoryItemId;
    if (material) this.material = this.material === id ? null : id;
    else this.tool = this.tool === id ? null : id;
    this.renderItemList(this.inventory.snapshot, material);
    const panel = material ? this.panels.materials : this.tabPanels.tools;
    panel.querySelector<HTMLButtonElement>(`[data-item="${id}"]`)?.focus({ preventScroll: true });
  }

  private renderInventory(state: InventoryState): void {
    if (this.pet !== 'beier' && !state.pets.some(({ id }) => id === this.pet)) this.pet = state.equippedPet ?? 'beier';
    this.renderRoster(state.pets);
    this.renderPet(state);
    this.renderItemList(state, true);
    this.renderItemList(state, false);
    renderCodex(this.panels.codex, state.scans);
    this.rotateButton.setAttribute('aria-pressed', String(state.autoRotate));
    this.rotateButton.textContent = state.autoRotate ? '开启' : '关闭';
  }

  private renderItemList(state: InventoryState, material: boolean): void {
    const panel = material ? this.panels.materials : this.tabPanels.tools;
    const items = state.items.filter(({ id }) => INVENTORY_ITEMS[id].kind === (material ? 'material' : 'tool'));
    renderItems(panel, items, material ? this.material : this.tool, material);
  }

  private renderPet(state: InventoryState): void {
    const pet = state.pets.find(({ id }) => id === this.pet);
    const species = PET_SPECIES[this.pet];
    this.stage.dataset.pet = this.pet;
    this.stage.querySelector('h2')!.textContent = species.name;
    this.stage.querySelector('.inventory-element')!.replaceChildren(
      inventoryIcon(this.pet === 'beier' ? 'droplet' : 'flame', 15), species.element,
    );
    this.portrait.src = thumbnails[this.pet];
    this.selectPreview();
    for (const card of this.roster.querySelectorAll<HTMLButtonElement>('button[data-pet]')) {
      card.setAttribute('aria-pressed', String(card.dataset.pet === this.pet));
    }
    if (pet) {
      renderPetInfo(this.tabPanels.info, pet, state.equippedPet === pet.id);
      renderAbilities(this.tabPanels.abilities, pet);
    } else {
      renderEmpty(this.tabPanels.info, 'lock', '贝尔 · 待收服', '收服贝尔后可查看等级、经验和技能。');
      renderEmpty(this.tabPanels.abilities, 'lock', '能力尚未解锁', '收服贝尔后可查看能力值。');
    }
  }

  private selectPreview(): void {
    if (!this.dialog.open || this.category !== 'pets') {
      this.preview?.pause();
      return;
    }
    try {
      this.preview ??= new PetTurntable(this.stageView);
      this.preview.select(this.pet);
    } catch {
      this.stageView.dataset.preview = 'unavailable';
    }
  }

  private renderRoster(pets: readonly OwnedPet[]): void {
    this.rosterCount.textContent = `${pets.length} / ${rosterCapacity}`;
    const scroll = this.roster.scrollLeft;
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLButtonElement>('.inventory-pet-card[data-pet]')?.dataset.pet;
    const cards = pets.map((pet) => this.petCard(pet.id, pet));
    if (!pets.some(({ id }) => id === 'beier')) cards.push(this.petCard('beier'));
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

  private petCard(id: PetId, pet?: OwnedPet): HTMLButtonElement {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'inventory-pet-card inventory-button inventory-glass';
    card.dataset.pet = id;
    const image = document.createElement('img');
    image.src = thumbnails[id];
    image.alt = '';
    image.draggable = false;
    image.loading = 'lazy';
    card.innerHTML = `<span><strong>${PET_SPECIES[id].name}</strong><small>${pet ? `Lv. ${pet.level}` : '待收服'}</small></span>
      ${pet ? experience(pet) : '<span class="inventory-empty-meter" aria-hidden="true"></span>'}`;
    card.prepend(image);
    return card;
  }
}
