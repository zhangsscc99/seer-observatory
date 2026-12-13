import {
  CAPSULES, INVENTORY_ITEMS, PET_NAME_LIMIT, PET_SPECIES, SCAN_SITES, petName,
  type InventoryItemId, type InventoryState, type OwnedPet, type PetId, type ScanId,
} from '../../game/inventory.ts';
import { inventoryIcon } from './icons.ts';
import { PET_PORTRAITS } from './pet-portraits.ts';

const formatNumber = new Intl.NumberFormat('zh-CN');
const formatPickup = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

function experience(pet: OwnedPet): string {
  return `<progress class="inventory-meter" aria-label="经验" max="${pet.xpNext}" value="${pet.xp}"></progress>`;
}

export function renderPetInfo(panel: HTMLElement, pet: OwnedPet, equipped: boolean): void {
  const species = PET_SPECIES[pet.species];
  panel.innerHTML = `
    <div class="inventory-facts inventory-glass">
      <dl class="inventory-pet-stats">
        <div><dt>序号</dt><dd>${species.number}</dd></div>
        <div><dt>等级</dt><dd>Lv. ${pet.level}</dd></div>
        <div><dt>性格</dt><dd>${pet.temperament}</dd></div>
      </dl>
      <div class="inventory-xp-label"><span>经验</span><span>${formatNumber.format(pet.xp)} / ${formatNumber.format(pet.xpNext)}</span></div>
      ${experience(pet)}
    </div>
    <div class="inventory-section-heading inventory-pet-heading"><h2>技能</h2>
      <button type="button" class="inventory-button inventory-manage" data-pet-action="manage"><span>管理个体</span></button>
      ${equipped ? '<span>当前出战</span>' : ''}
    </div>
    <ul class="inventory-skills" aria-label="精灵技能">
      ${pet.skills.map(({ name, power, pp }, slot) => `
        <li class="inventory-skill inventory-glass"><strong>${name}</strong><small>威力 ${power ?? '—'} <span>PP ${pet.pp[slot]}/${pp}</span></small></li>
      `).join('')}
    </ul>
    ${pet.capture ? `<dl class="inventory-capture-facts inventory-glass" aria-label="捕获信息">
      <div><dt>捕获球</dt><dd>${CAPSULES[pet.capture.capsule].name}</dd></div>
      <div><dt>捕获时间</dt><dd>${captureTime(pet.capture.capturedAt)}</dd></div>
    </dl>` : ''}`;
}

export function renderAbilities(panel: HTMLElement, pet: OwnedPet): void {
  const abilities = Object.entries(pet.abilities);
  panel.innerHTML = `
    <div class="inventory-section-heading"><h2>能力值</h2></div>
    <dl class="inventory-abilities">
      ${abilities.map(([name, value]) => `
        <div class="inventory-glass">
          <dt>${name}</dt><dd><span>${value}</span><meter class="inventory-meter" aria-label="${name}" min="0" max="${Math.max(value, 100)}" value="${value}"></meter></dd>
        </div>
      `).join('')}
    </dl>`;
}

export function renderPetManagement(panel: HTMLElement, pet: OwnedPet, lead: boolean, last: boolean,
  mode: 'manage' | 'release', notice: string, nameError: boolean): void {
  panel.innerHTML = `
    <section class="inventory-pet-manager inventory-glass" aria-label="管理个体">
      <header><h2>${mode === 'manage' ? '管理个体' : '放生精灵'}</h2>
        <button type="button" class="inventory-button inventory-equip" data-pet-action="back">返回</button>
      </header>
      ${mode === 'manage' ? `
        <form class="inventory-rename">
          <label for="inventory-pet-name">改名</label>
          <div><input id="inventory-pet-name" name="nickname" type="text" required autocomplete="off" spellcheck="false"
            aria-describedby="inventory-name-hint"><button class="inventory-button inventory-equip" type="submit">保存</button></div>
          <p id="inventory-name-hint">最多 ${PET_NAME_LIMIT} 个字</p>
          <p role="status" data-pet-notice hidden></p>
        </form>
        <div class="inventory-pet-commands">
          <button type="button" class="inventory-button inventory-equip" data-pet-action="equip" ${lead ? 'disabled' : ''}>${lead ? '已设为首发' : '设为首发'}</button>
          <button type="button" class="inventory-button inventory-release" data-pet-action="release">放生</button>
        </div>` : `
        <p>放生 <strong data-release-name></strong>？${pet.capture ? '图鉴会保留捕获记录。' : ''}</p>
        ${last ? '<p>队伍将为空。刷新可以恢复初始队伍。</p>' : ''}
        <button type="button" class="inventory-button inventory-release" data-pet-action="confirm-release">确认放生</button>`}
    </section>`;
  const input = panel.querySelector<HTMLInputElement>('input');
  if (input) {
    input.value = petName(pet);
    input.setAttribute('aria-invalid', String(nameError));
    const status = panel.querySelector<HTMLElement>('[data-pet-notice]')!;
    status.hidden = !notice;
    status.textContent = notice;
  } else {
    panel.querySelector('[data-release-name]')!.textContent = petName(pet);
  }
}

function captureTime(timestamp: number): string {
  return `<time datetime="${new Date(timestamp).toISOString()}">${formatPickup.format(timestamp)}</time>`;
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

export function renderCodex(panel: HTMLElement): void {
  panel.innerHTML = `
    <div class="inventory-section-heading"><h2>精灵图鉴</h2><span data-codex-total></span></div>
    <ul class="inventory-codex-list" aria-label="已解锁精灵"></ul>
    <section class="inventory-codex-scans" aria-label="生态图鉴" hidden></section>`;
}

function codexEntry(id: PetId): string {
  const species = PET_SPECIES[id];
  return `<li class="inventory-codex-card inventory-glass" data-codex-pet="${id}" tabindex="-1">
    <div class="inventory-codex-thumbnail">
      <canvas width="256" height="256" data-codex-preview="${id}" aria-hidden="true"></canvas>
      <img src="${PET_PORTRAITS[id]}" alt="" draggable="false" loading="lazy">
    </div>
    <div class="inventory-codex-detail">
      <header><h3>${species.name}</h3><span>No. ${species.number}</span></header>
      <p class="inventory-codex-meta"><strong>${species.element}</strong><span>${species.role}</span></p>
      <p>${species.habits}</p>
      <dl><div><dt>栖息地</dt><dd>${species.habitat}</dd></div></dl>
      <p data-codex-victories hidden></p>
      <details class="inventory-codex-captures">
        <summary data-codex-captures="${id}">已捕获 0 只</summary>
        <p data-codex-no-captures>暂无捕获个体</p>
        <ul class="inventory-codex-individuals" aria-label="${species.name}的捕获个体"></ul>
      </details>
    </div>
  </li>`;
}

export function renderCodexCaptures(panel: HTMLElement, state: InventoryState): void {
  const list = panel.querySelector('.inventory-codex-list')!;
  const known = new Set([...state.pets.map(({ species }) => species), ...state.captures.map(({ pet }) => pet)]);
  const unlocked = new Set([...list.children].map((entry) => (entry as HTMLElement).dataset.codexPet));
  for (const id of known) {
    if (!unlocked.has(id)) list.insertAdjacentHTML('beforeend', codexEntry(id));
  }
  panel.querySelector('[data-codex-total]')!.textContent = `已解锁 ${list.children.length} 种`;
  const team = new Set(state.pets.map(({ id }) => id));
  const individuals = [...state.pets, ...state.releasedCaptures, ...(state.pendingCapture ? [state.pendingCapture] : [])];
  const byId = new Map(individuals.map((pet) => [pet.id, pet]));
  for (const entry of panel.querySelectorAll<HTMLElement>('[data-codex-pet]')) {
    const species = entry.dataset.codexPet;
    const encounters = state.captures.filter(({ pet }) => pet === species);
    const rows: HTMLElement[] = [];
    let victories = 0;
    for (const encounter of encounters) {
      if (encounter.outcome === 'victory') {
        victories++;
        continue;
      }
      const pet = byId.get(encounter.individualId);
      if (!pet?.capture) continue;
      const member = team.has(pet.id);
      const label = member ? (state.equippedPet === pet.id ? '首发' : '在队')
        : state.pendingCapture?.id === pet.id ? '待入队' : '已放生';
      const item = document.createElement('li');
      item.dataset.capturedIndividual = pet.id;
      item.innerHTML = `<div><strong></strong><span>${label}</span></div>
        <p>Lv. ${pet.level} · ${pet.temperament} · ${CAPSULES[pet.capture.capsule].name}</p>
        ${captureTime(pet.capture.capturedAt)}`;
      const name = item.querySelector('strong')!;
      name.textContent = petName(pet);
      if (member) {
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'inventory-codex-individual-link';
        link.dataset.viewIndividual = pet.id;
        name.replaceWith(link);
        link.append(name);
      }
      rows.push(item);
    }
    entry.querySelector('[data-codex-captures]')!.textContent = `已捕获 ${rows.length} 只`;
    const record = entry.querySelector<HTMLElement>('[data-codex-victories]')!;
    record.hidden = victories === 0;
    record.textContent = `对战记录 · 击败 ${victories}`;
    entry.querySelector<HTMLElement>('[data-codex-no-captures]')!.hidden = rows.length > 0;
    entry.querySelector('.inventory-codex-individuals')!.replaceChildren(...rows);
  }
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
