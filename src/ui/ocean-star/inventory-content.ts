import {
  INVENTORY_ITEMS, PET_SPECIES, SCAN_SITES,
  type InventoryItemId, type InventoryState, type OwnedPet, type PetId, type ScanId,
} from '../../game/inventory.ts';
import { inventoryIcon } from './icons.ts';

const formatNumber = new Intl.NumberFormat('zh-CN');
const formatPickup = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

export function experience(pet: OwnedPet): string {
  return `<progress class="inventory-meter" aria-label="经验" max="${pet.xpNext}" value="${pet.xp}"></progress>`;
}

export function renderPetInfo(panel: HTMLElement, pet: OwnedPet, equipped: boolean): void {
  const species = PET_SPECIES[pet.id];
  panel.innerHTML = `
    <div class="inventory-facts inventory-glass">
      <dl class="inventory-pet-stats">
        <div><dt>序号</dt><dd>${species.number}</dd></div>
        <div><dt>等级</dt><dd>Lv. ${pet.level}</dd></div>
        <div><dt>性格</dt><dd>${species.temperament}</dd></div>
      </dl>
      <div class="inventory-xp-label"><span>经验</span><span>${formatNumber.format(pet.xp)} / ${formatNumber.format(pet.xpNext)}</span></div>
      ${experience(pet)}
    </div>
    <div class="inventory-section-heading"><h2>技能</h2>
      ${equipped ? '<span>当前出战</span>' : `<button type="button" class="inventory-button inventory-equip" data-equip="${pet.id}">设为出战</button>`}
    </div>
    <ul class="inventory-skills" aria-label="精灵技能">
      ${species.skills.map(({ name, power, pp }) => `
        <li class="inventory-skill inventory-glass"><strong>${name}</strong><small>威力 ${power ?? '—'} <span>PP ${pp}/${pp}</span></small></li>
      `).join('')}
    </ul>`;
}

export function renderAbilities(panel: HTMLElement, pet: OwnedPet): void {
  const abilities = Object.entries(PET_SPECIES[pet.id].abilities);
  panel.innerHTML = `
    <div class="inventory-section-heading"><h2>能力值</h2></div>
    <dl class="inventory-abilities">
      ${abilities.map(([name, value]) => `
        <div class="inventory-glass">
          <dt>${name}</dt><dd><span>${value}</span><meter class="inventory-meter" aria-label="${name}" min="0" max="100" value="${value}"></meter></dd>
        </div>
      `).join('')}
    </dl>`;
}

export function renderEmpty(panel: HTMLElement, glyph: Parameters<typeof inventoryIcon>[0], title: string, hint: string): void {
  const empty = document.createElement('section');
  empty.className = 'inventory-empty inventory-glass';
  const name = document.createElement('h2');
  name.textContent = title;
  const description = document.createElement('p');
  description.textContent = hint;
  empty.append(inventoryIcon(glyph, 36), name, description);
  panel.replaceChildren(empty);
}

export function renderTools(panel: HTMLElement, state: InventoryState, selected: InventoryItemId | null): void {
  const items = [...state.items, ...state.battleItems.filter(({ id }) => id === 'full-potion')];
  if (!items.length) {
    renderEmpty(panel, 'backpack', '暂无道具', '获得的补给和训练道具会收录在这里。');
    return;
  }

  panel.innerHTML = `
    <div class="inventory-section-heading"><h2>精灵道具</h2><span>${items.length} 种</span></div>
    <div class="inventory-item-grid" aria-label="道具槽位"></div>`;
  const grid = panel.querySelector('.inventory-item-grid')!;
  for (const { id, quantity } of items) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'inventory-item inventory-button inventory-glass';
    card.dataset.item = id;
    card.setAttribute('aria-expanded', String(id === selected));
    card.innerHTML = `<strong>${INVENTORY_ITEMS[id].name}</strong><span class="inventory-quantity">×${formatNumber.format(quantity)}</span>`;
    card.prepend(inventoryIcon(id, 26));
    grid.append(card);
  }

  const stack = items.find(({ id }) => id === selected);
  if (!stack) return;
  const definition = INVENTORY_ITEMS[stack.id];
  const detail = document.createElement('section');
  detail.className = 'inventory-item-detail inventory-glass';
  detail.dataset.itemDetail = stack.id;
  const pickup = stack.pickedUpAt === null ? '初始补给'
    : `<time datetime="${new Date(stack.pickedUpAt).toISOString()}">${formatPickup.format(stack.pickedUpAt)}</time>`;
  detail.innerHTML = `
    <header><h3>${definition.name}</h3><p>${definition.description}</p></header>
    <dl>
      <div><dt>持有</dt><dd>${formatNumber.format(stack.quantity)}</dd></div>
      <div><dt>来源</dt><dd>${definition.source}</dd></div>
      <div><dt>最近拾取</dt><dd>${pickup}</dd></div>
    </dl>
    <button type="button" class="inventory-button inventory-equip" disabled title="训练功能暂未开放">使用</button>`;
  detail.querySelector('header')!.prepend(inventoryIcon(stack.id, 38));
  panel.append(detail);
}

export function renderCodex(panel: HTMLElement, thumbnails: Record<PetId, string>): void {
  const ids = Object.keys(PET_SPECIES) as PetId[];
  panel.innerHTML = `
    <div class="inventory-section-heading"><h2>精灵图鉴</h2><span>已解锁 ${ids.length} 种</span></div>
    <ul class="inventory-codex-list" aria-label="已解锁精灵">
      ${ids.map((id) => {
        const species = PET_SPECIES[id];
        return `<li class="inventory-codex-card inventory-glass" data-codex-pet="${id}" tabindex="-1">
          <div class="inventory-codex-thumbnail">
            <canvas width="256" height="256" data-codex-preview="${id}" aria-hidden="true"></canvas>
            <img src="${thumbnails[id]}" alt="" draggable="false" loading="lazy">
          </div>
          <div class="inventory-codex-detail">
            <header><h3>${species.name}</h3><span>No. ${species.number}</span></header>
            <p class="inventory-codex-meta"><strong>${species.element}</strong><span>${species.role}</span></p>
            <p>${species.habits}</p>
            <dl><div><dt>栖息地</dt><dd>${species.habitat}</dd></div></dl>
            <p data-codex-captures="${id}" hidden></p>
          </div>
        </li>`;
      }).join('')}
    </ul>
    <section class="inventory-codex-scans" aria-label="生态图鉴" hidden></section>`;
}

export function renderScans(panel: HTMLElement, scans: readonly ScanId[]): void {
  panel.hidden = !scans.length;
  if (panel.hidden) {
    panel.replaceChildren();
    return;
  }
  panel.innerHTML = `<div class="inventory-section-heading"><h2>生态图鉴</h2><span>${scans.length} 处</span></div>
    <ul class="inventory-scan-list">${scans.map((id) => `
      <li class="inventory-glass"><strong>${SCAN_SITES[id].name}</strong><p>${SCAN_SITES[id].description}</p></li>
    `).join('')}</ul>`;
}
