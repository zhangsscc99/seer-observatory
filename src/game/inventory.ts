import { DEEP_WATER_TITLE, SHALLOW_WATER_TITLE } from './ocean-star-names.ts';

export type FireSkillEffect = 'spark' | 'flame-wheel' | 'blazing-charge';

export interface PetSkill {
  readonly name: string;
  readonly power: number | null;
  readonly pp: number;
  readonly effect?: FireSkillEffect;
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
  readonly role: string;
  readonly habitat: string;
  readonly habits: string;
  readonly starter: Omit<OwnedPet, 'id'>;
  readonly skills: readonly [PetSkill, PetSkill, PetSkill, PetSkill];
  readonly abilities: Readonly<Record<string, number>>;
}

export const BASIC_ATTACK_POWER = 32;

export const PET_SPECIES = {
  yanhuohou: {
    name: '炎火猴', number: '008', element: '火系', temperament: '勇敢',
    role: '玩家精灵', habitat: '随玩家探索', habits: '勇敢好动，常蹦跳着跟随玩家。',
    starter: { level: 18, xp: 680, xpNext: 1000 },
    skills: [
      { name: '火花', power: 40, pp: 25, effect: 'spark' },
      { name: '烈焰冲撞', power: 125, pp: 20, effect: 'blazing-charge' },
      { name: '撞击', power: BASIC_ATTACK_POWER, pp: 20 },
      { name: '火焰车', power: 95, pp: 25, effect: 'flame-wheel' },
    ],
    abilities: { 体力: 64, 攻击: 52, 防御: 36, 特攻: 48, 特防: 34, 速度: 56 },
  },
  beier: {
    name: '贝尔', number: '019', element: '水系', temperament: '沉着',
    role: '野生精灵', habitat: SHALLOW_WATER_TITLE, habits: '常在珊瑚间缓游，遇到动静会缩进壳里。',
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
  readonly name: string;
  readonly description: string;
  readonly source: string;
}

const FIELD_SUPPLIES = '赛尔号 · 探索补给';

export const BATTLE_POTIONS = {
  'small-potion': { name: '小型体力药剂', heal: 20, description: '为出战精灵恢复 20 点体力。', source: FIELD_SUPPLIES },
  potion: { name: '体力药剂', heal: 50, description: '为出战精灵恢复 50 点体力。', source: FIELD_SUPPLIES },
  'full-potion': { name: '全恢复药剂', heal: 'full', description: '为出战精灵恢复全部体力。', source: FIELD_SUPPLIES },
} as const satisfies Record<string, ItemDefinition & { readonly heal: number | 'full' }>;

export type BattlePotionId = keyof typeof BATTLE_POTIONS;

export const CAPSULES = {
  'basic-capsule': { name: '普通胶囊', bonus: 0, maxRate: 100, description: '用于捕捉野外精灵。目标体力越低，成功率越高。', source: FIELD_SUPPLIES },
  'advanced-capsule': { name: '中级胶囊', bonus: 10, maxRate: 100, description: '捕捉成功率提高 10 个百分点。', source: FIELD_SUPPLIES },
  'high-capsule': { name: '高级胶囊', bonus: 15, maxRate: 97, description: '捕捉成功率提高 15 个百分点，最高可达 97%。', source: FIELD_SUPPLIES },
  'super-capsule': {
    name: '超级精灵胶囊', shortName: '超级胶囊', bonus: 30, maxRate: 99,
    description: '捕捉成功率提高 30 个百分点，最高可达 99%。', source: FIELD_SUPPLIES,
  },
  'ultimate-capsule': { name: '无敌胶囊', bonus: 100, maxRate: 100, description: '捕捉野外精灵的成功率为 100%。', source: FIELD_SUPPLIES },
} as const satisfies Record<string, ItemDefinition & {
  readonly shortName?: string;
  readonly bonus: number;
  readonly maxRate: number;
}>;

export type CapsuleId = keyof typeof CAPSULES;

export const DEEP_SAMPLES = {
  'canyon-shard': { name: '潮光晶片', description: '峡谷入口的蓝晶碎片，断面仍透出青光。', source: DEEP_WATER_TITLE },
  'luminous-spore': { name: '幽光菌孢', description: '发光菌落释放的孢子，在水中散着柔和绿光。', source: DEEP_WATER_TITLE },
  'abyssal-gold': { name: '裂隙金晶', description: '深渊裂隙边的金色结晶，晶棱保留着细密的沉积纹。', source: DEEP_WATER_TITLE },
} as const satisfies Record<string, ItemDefinition>;

export type DeepSampleId = keyof typeof DEEP_SAMPLES;

export const INVENTORY_ITEMS = {
  ...DEEP_SAMPLES,
  ...BATTLE_POTIONS,
  ...CAPSULES,
  potion: { ...BATTLE_POTIONS.potion, description: '为精灵补充体力的便携药剂。' },
  chip: { name: '经验芯片', description: '储存训练经验的晶片，可用于精灵培养。', source: '赛尔号 · 训练补给' },
} as const satisfies Record<string, ItemDefinition>;

export type InventoryItemId = keyof typeof INVENTORY_ITEMS;

export const SCAN_SITES = {
  ...DEEP_SAMPLES,
  'coral-forest': { name: '珊瑚林', description: '层叠的珊瑚枝为浅海鱼群提供藏身处。' },
  'sand-flat': { name: '沙原', description: '洋流在细沙上留下缓慢变动的纹路。' },
  'crystal-cave': { name: '海底洞穴', description: '岩壁间的晶簇在海水中折射微光。' },
} as const;

export type ScanId = keyof typeof SCAN_SITES;

export interface InventoryStack {
  readonly id: InventoryItemId;
  readonly quantity: number;
  readonly pickedUpAt: number | null;
}

export interface PetCapture {
  readonly pet: PetId;
  readonly encounterId: string;
  readonly outcome?: 'victory' | 'captured';
}

export interface InventoryState {
  readonly pets: readonly OwnedPet[];
  readonly equippedPet: PetId | null;
  readonly items: readonly InventoryStack[];
  readonly battleItems: readonly InventoryStack[];
  readonly scans: readonly ScanId[];
  readonly captures: readonly PetCapture[];
}

type InventoryListener = (state: InventoryState) => void;

const STARTER_BATTLE_SUPPLIES = [
  { id: 'small-potion', quantity: 4 },
  { id: 'full-potion', quantity: 2 },
  { id: 'basic-capsule', quantity: 8 },
  { id: 'advanced-capsule', quantity: 4 },
  { id: 'high-capsule', quantity: 2 },
  { id: 'super-capsule', quantity: 1 },
  { id: 'ultimate-capsule', quantity: 1 },
] as const;

function itemCollection(id: InventoryItemId): 'items' | 'battleItems' {
  return STARTER_BATTLE_SUPPLIES.some((stack) => stack.id === id) ? 'battleItems' : 'items';
}

function starterPet(id: PetId): OwnedPet {
  return { id, ...PET_SPECIES[id].starter };
}

function starterInventory(): InventoryState {
  return {
    pets: [starterPet('yanhuohou'), starterPet('beier')],
    equippedPet: 'yanhuohou',
    items: [
      { id: 'potion', quantity: 3, pickedUpAt: null },
      { id: 'chip', quantity: 2, pickedUpAt: null },
    ],
    battleItems: STARTER_BATTLE_SUPPLIES.map((stack) => ({ ...stack, pickedUpAt: null })),
    scans: [],
    captures: [],
  };
}

function isCount(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());
}

function isCapture(capture: PetCapture): boolean {
  return Boolean(capture && Object.hasOwn(PET_SPECIES, capture.pet) &&
    typeof capture.encounterId === 'string' && capture.encounterId.trim() &&
    (capture.outcome === undefined || capture.outcome === 'victory' || capture.outcome === 'captured'));
}

export class Inventory {
  private readonly listeners = new Set<InventoryListener>();
  private state = starterInventory();

  get snapshot(): InventoryState {
    return this.state;
  }

  subscribe(listener: InventoryListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  addItem(id: InventoryItemId, quantity = 1, pickedUpAt = Date.now()): boolean {
    return this.addStack(id, quantity, pickedUpAt);
  }

  collectSample(id: DeepSampleId, pickedUpAt = Date.now()): boolean {
    if (!Object.hasOwn(DEEP_SAMPLES, id) || this.state.scans.includes(id)) return false;
    return this.addStack(id, 1, pickedUpAt, id);
  }

  private addStack(id: InventoryItemId, quantity: number, pickedUpAt: number, scan?: ScanId): boolean {
    if (!Object.hasOwn(INVENTORY_ITEMS, id) || !isCount(quantity) || !isTimestamp(pickedUpAt)) return false;
    const collection = itemCollection(id);
    const stacks = this.state[collection];
    const old = stacks.find((item) => item.id === id);
    const total = (old?.quantity ?? 0) + quantity;
    if (!isCount(total)) return false;
    const stack = { id, quantity: total, pickedUpAt: Math.max(pickedUpAt, old?.pickedUpAt ?? pickedUpAt) };
    const updated = old ? stacks.map((item) => item === old ? stack : item) : [...stacks, stack];
    this.update({ [collection]: updated, ...(scan ? { scans: [...this.state.scans, scan] } : {}) });
    return true;
  }

  removeItem(id: InventoryItemId, quantity = 1): boolean {
    const collection = itemCollection(id);
    const stacks = this.state[collection];
    const old = stacks.find((item) => item.id === id);
    if (!old || !isCount(quantity) || quantity > old.quantity) return false;
    const updated = quantity === old.quantity
      ? stacks.filter((item) => item !== old)
      : stacks.map((item) => item === old ? { ...item, quantity: old.quantity - quantity } : item);
    this.update({ [collection]: updated });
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

  recordPetCapture(pet: PetId, encounterId: string, outcome?: PetCapture['outcome']): boolean {
    const capture = outcome === undefined ? { pet, encounterId } : { pet, encounterId, outcome };
    if (!isCapture(capture) || this.state.captures.some((entry) => entry.encounterId === encounterId)) return false;
    const owned = this.state.pets.some(({ id }) => id === pet);
    this.update({
      captures: [...this.state.captures, capture],
      pets: owned ? this.state.pets : [...this.state.pets, starterPet(pet)],
      equippedPet: this.state.equippedPet ?? pet,
    });
    return true;
  }

  private update(patch: Partial<InventoryState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }
}
