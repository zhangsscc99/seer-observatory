export interface PetSkill {
  readonly name: string;
  readonly power: number | null;
  readonly pp: number;
}

export interface OwnedPet {
  readonly id: PetId;
  readonly level: number;
  readonly xp: number;
  readonly xpNext: number;
}

interface PetSpecies {
  readonly name: string;
  readonly number: string;
  readonly element: string;
  readonly temperament: string;
  readonly starter: Omit<OwnedPet, 'id'>;
  readonly skills: readonly [PetSkill, PetSkill, PetSkill, PetSkill];
  readonly abilities: Readonly<Record<string, number>>;
}

export const PET_SPECIES = {
  yanhuohou: {
    name: '炎火猴', number: '008', element: '火系', temperament: '勇敢',
    starter: { level: 18, xp: 680, xpNext: 1000 },
    skills: [
      { name: '火花', power: 40, pp: 25 },
      { name: '烈焰冲撞', power: 60, pp: 20 },
      { name: '聚气', power: null, pp: 20 },
      { name: '火焰车', power: 55, pp: 25 },
    ],
    abilities: { 体力: 64, 攻击: 52, 防御: 36, 特攻: 48, 特防: 34, 速度: 56 },
  },
  beier: {
    name: '贝尔', number: '019', element: '水系', temperament: '沉着',
    starter: { level: 8, xp: 0, xpNext: 300 },
    skills: [
      { name: '水枪', power: 40, pp: 25 },
      { name: '缩壳', power: null, pp: 30 },
      { name: '冲撞', power: 35, pp: 35 },
      { name: '泡沫', power: 20, pp: 30 },
    ],
    abilities: { 体力: 37, 攻击: 24, 防御: 32, 特攻: 29, 特防: 32, 速度: 21 },
  },
} as const satisfies Record<string, PetSpecies>;

export type PetId = keyof typeof PET_SPECIES;

interface ItemDefinition {
  readonly kind: 'material' | 'tool';
  readonly name: string;
  readonly description: string;
  readonly source: string;
}

export const INVENTORY_ITEMS = {
  shell: { kind: 'material', name: '贝壳', description: '被潮水磨圆的螺壳，可以作为制作素材。', source: '珊瑚浅滩 · 潮汐带' },
  coral: { kind: 'material', name: '珊瑚碎片', description: '从珊瑚枝自然脱落的碎片。', source: '珊瑚浅滩 · 珊瑚林' },
  crystal: { kind: 'material', name: '晶簇', description: '在暗处仍能折射微光的海底矿物。', source: '珊瑚浅滩 · 海底洞穴' },
  kelp: { kind: 'material', name: '海草', description: '沿海流漂来的柔韧叶片。', source: '珊瑚浅滩 · 海草坡' },
  potion: { kind: 'tool', name: '体力药剂', description: '为精灵补充体力的便携药剂。', source: '赛尔号 · 探索补给' },
  chip: { kind: 'tool', name: '经验芯片', description: '储存训练经验的晶片，可用于精灵培养。', source: '赛尔号 · 训练补给' },
} as const satisfies Record<string, ItemDefinition>;

export type InventoryItemId = keyof typeof INVENTORY_ITEMS;

export const SCAN_SITES = {
  'coral-forest': { name: '珊瑚林', description: '层叠的珊瑚枝为浅海鱼群提供藏身处。' },
  'sand-flat': { name: '沙原', description: '洋流在细沙上留下缓慢变动的纹路。' },
  'crystal-cave': { name: '海底洞穴', description: '岩壁间的晶簇在海水中折射微光。' },
} as const;

export type ScanId = keyof typeof SCAN_SITES;

export interface InventoryStack {
  readonly id: InventoryItemId;
  readonly quantity: number;
  readonly pickedUpAt: number;
}

export interface InventoryState {
  readonly pets: readonly OwnedPet[];
  readonly equippedPet: PetId | null;
  readonly items: readonly InventoryStack[];
  readonly scans: readonly ScanId[];
  readonly autoRotate: boolean;
}

export const INVENTORY_STORAGE_KEY = 'oceanstar.inventory.v1';
type InventoryStorage = Pick<Storage, 'getItem' | 'setItem'>;
type InventoryListener = (state: InventoryState) => void;

function starterPet(id: PetId): OwnedPet {
  return { id, ...PET_SPECIES[id].starter };
}

function starterInventory(): InventoryState {
  const pickedUpAt = Date.now();
  return {
    pets: [starterPet('yanhuohou')],
    equippedPet: 'yanhuohou',
    items: [
      { id: 'shell', quantity: 6, pickedUpAt },
      { id: 'coral', quantity: 3, pickedUpAt },
      { id: 'crystal', quantity: 2, pickedUpAt },
      { id: 'kelp', quantity: 8, pickedUpAt },
      { id: 'potion', quantity: 3, pickedUpAt },
      { id: 'chip', quantity: 2, pickedUpAt },
    ],
    scans: [],
    autoRotate: true,
  };
}

function browserStorage(): InventoryStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function isCount(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());
}

function isOwnedPet(pet: OwnedPet): boolean {
  return Boolean(pet && Object.hasOwn(PET_SPECIES, pet.id) && isCount(pet.level) && isCount(pet.xpNext) &&
    Number.isSafeInteger(pet.xp) && pet.xp >= 0 && pet.xp <= pet.xpNext);
}

function isStack(item: InventoryStack): boolean {
  return Boolean(item && Object.hasOwn(INVENTORY_ITEMS, item.id) && isCount(item.quantity) && isTimestamp(item.pickedUpAt));
}

function restoreInventory(raw: string): InventoryState | undefined {
  const saved = JSON.parse(raw) as Partial<InventoryState> | null;
  if (!saved || !Array.isArray(saved.pets) || !Array.isArray(saved.items) || !Array.isArray(saved.scans)) return;

  const pets = [...new Map(saved.pets.filter(isOwnedPet).map((pet) => [pet.id, pet])).values()];
  const items = [...new Map(saved.items.filter(isStack).map((item) => [item.id, item])).values()];
  const scans = [...new Set(saved.scans.filter((id) => Object.hasOwn(SCAN_SITES, id)))];
  return {
    pets, items, scans,
    equippedPet: pets.find(({ id }) => id === saved.equippedPet)?.id ?? pets[0]?.id ?? null,
    autoRotate: saved.autoRotate !== false,
  };
}

export class Inventory {
  private readonly listeners = new Set<InventoryListener>();
  private readonly storage: InventoryStorage | undefined;
  private state: InventoryState;

  constructor(storage = browserStorage()) {
    this.storage = storage;
    let restored: InventoryState | undefined;
    try {
      const raw = storage?.getItem(INVENTORY_STORAGE_KEY);
      if (raw) restored = restoreInventory(raw);
    } catch {
      // Storage may be disabled, full, or contain an incomplete save.
    }
    this.state = restored ?? starterInventory();
    if (!restored) this.persist();
  }

  get snapshot(): InventoryState {
    return this.state;
  }

  subscribe(listener: InventoryListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  addItem(id: InventoryItemId, quantity = 1, pickedUpAt = Date.now()): boolean {
    if (!Object.hasOwn(INVENTORY_ITEMS, id) || !isCount(quantity) || !isTimestamp(pickedUpAt)) return false;
    const old = this.state.items.find((item) => item.id === id);
    if (!old) {
      this.update({ items: [...this.state.items, { id, quantity, pickedUpAt }] });
      return true;
    }
    const total = old.quantity + quantity;
    if (!isCount(total)) return false;
    this.update({ items: this.state.items.map((item) => item === old
      ? { id, quantity: total, pickedUpAt: Math.max(pickedUpAt, old.pickedUpAt) }
      : item) });
    return true;
  }

  removeItem(id: InventoryItemId, quantity = 1): boolean {
    const old = this.state.items.find((item) => item.id === id);
    if (!old || !isCount(quantity) || quantity > old.quantity) return false;
    const items = quantity === old.quantity
      ? this.state.items.filter((item) => item !== old)
      : this.state.items.map((item) => item === old ? { ...item, quantity: old.quantity - quantity } : item);
    this.update({ items });
    return true;
  }

  addPet(id: PetId): boolean {
    if (!Object.hasOwn(PET_SPECIES, id) || this.state.pets.some((pet) => pet.id === id)) return false;
    this.update({ pets: [...this.state.pets, starterPet(id)], equippedPet: this.state.equippedPet ?? id });
    return true;
  }

  removePet(id: PetId): boolean {
    const pets = this.state.pets.filter((pet) => pet.id !== id);
    if (pets.length === this.state.pets.length) return false;
    this.update({ pets, equippedPet: this.state.equippedPet === id ? pets[0]?.id ?? null : this.state.equippedPet });
    return true;
  }

  equipPet(id: PetId): boolean {
    if (!this.state.pets.some((pet) => pet.id === id)) return false;
    if (this.state.equippedPet !== id) this.update({ equippedPet: id });
    return true;
  }

  recordScan(id: ScanId): boolean {
    if (!Object.hasOwn(SCAN_SITES, id) || this.state.scans.includes(id)) return false;
    this.update({ scans: [...this.state.scans, id] });
    return true;
  }

  setAutoRotate(autoRotate: boolean): void {
    if (this.state.autoRotate !== autoRotate) this.update({ autoRotate });
  }

  private update(patch: Partial<InventoryState>): void {
    this.state = { ...this.state, ...patch };
    this.persist();
    for (const listener of this.listeners) listener(this.state);
  }

  private persist(): void {
    try {
      this.storage?.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // The current inventory still works in memory when storage is unavailable.
    }
  }
}
