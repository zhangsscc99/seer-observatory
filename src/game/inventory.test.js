// src/game/inventory.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

// src/game/inventory.ts
var BASIC_ATTACK_POWER = 32;
var PET_SPECIES = {
  yanhuohou: {
    name: "\u708E\u706B\u7334",
    number: "008",
    element: "\u706B\u7CFB",
    temperament: "\u52C7\u6562",
    role: "\u73A9\u5BB6\u7CBE\u7075",
    habitat: "\u968F\u73A9\u5BB6\u63A2\u7D22",
    habits: "\u52C7\u6562\u597D\u52A8\uFF0C\u5E38\u8E66\u8DF3\u7740\u8DDF\u968F\u73A9\u5BB6\u3002",
    starter: { level: 18, xp: 680, xpNext: 1e3 },
    skills: [
      { name: "\u706B\u82B1", power: 40, pp: 25 },
      { name: "\u70C8\u7130\u51B2\u649E", power: 60, pp: 20 },
      { name: "\u649E\u51FB", power: BASIC_ATTACK_POWER, pp: 20 },
      { name: "\u706B\u7130\u8F66", power: 55, pp: 25 }
    ],
    abilities: { \u4F53\u529B: 64, \u653B\u51FB: 52, \u9632\u5FA1: 36, \u7279\u653B: 48, \u7279\u9632: 34, \u901F\u5EA6: 56 }
  },
  beier: {
    name: "\u8D1D\u5C14",
    number: "019",
    element: "\u6C34\u7CFB",
    temperament: "\u6C89\u7740",
    role: "\u91CE\u751F\u7CBE\u7075",
    habitat: "\u6D77\u6D0B\u661F",
    habits: "\u5E38\u5728\u73CA\u745A\u95F4\u7F13\u6E38\uFF0C\u9047\u5230\u52A8\u9759\u4F1A\u7F29\u8FDB\u58F3\u91CC\u3002",
    starter: { level: 8, xp: 0, xpNext: 300 },
    skills: [
      { name: "\u6C34\u67AA", power: 40, pp: 25 },
      { name: "\u7F29\u58F3", power: null, pp: 30 },
      { name: "\u51B2\u649E", power: 35, pp: 35 },
      { name: "\u6CE1\u6CAB", power: 20, pp: 30 }
    ],
    abilities: { \u4F53\u529B: 37, \u653B\u51FB: 24, \u9632\u5FA1: 32, \u7279\u653B: 29, \u7279\u9632: 32, \u901F\u5EA6: 21 }
  }
};
var FIELD_SUPPLIES = "\u8D5B\u5C14\u53F7 \xB7 \u63A2\u7D22\u8865\u7ED9";
var BATTLE_POTIONS = {
  "small-potion": { name: "\u5C0F\u578B\u4F53\u529B\u836F\u5242", heal: 20, description: "\u4E3A\u51FA\u6218\u7CBE\u7075\u6062\u590D 20 \u70B9\u4F53\u529B\u3002", source: FIELD_SUPPLIES },
  potion: { name: "\u4F53\u529B\u836F\u5242", heal: 50, description: "\u4E3A\u51FA\u6218\u7CBE\u7075\u6062\u590D 50 \u70B9\u4F53\u529B\u3002", source: FIELD_SUPPLIES },
  "full-potion": { name: "\u5168\u6062\u590D\u836F\u5242", heal: "full", description: "\u4E3A\u51FA\u6218\u7CBE\u7075\u6062\u590D\u5168\u90E8\u4F53\u529B\u3002", source: FIELD_SUPPLIES }
};
var CAPSULES = {
  "basic-capsule": { name: "\u666E\u901A\u80F6\u56CA", bonus: 0, description: "\u7528\u4E8E\u6355\u6349\u91CE\u5916\u7CBE\u7075\u3002\u76EE\u6807\u4F53\u529B\u8D8A\u4F4E\uFF0C\u6210\u529F\u7387\u8D8A\u9AD8\u3002", source: FIELD_SUPPLIES },
  "advanced-capsule": { name: "\u4E2D\u7EA7\u80F6\u56CA", bonus: 10, description: "\u6355\u6349\u6210\u529F\u7387\u63D0\u9AD8 10 \u4E2A\u767E\u5206\u70B9\u3002", source: FIELD_SUPPLIES },
  "super-capsule": { name: "\u9AD8\u7EA7\u80F6\u56CA", bonus: 15, description: "\u6355\u6349\u6210\u529F\u7387\u63D0\u9AD8 15 \u4E2A\u767E\u5206\u70B9\uFF0C\u6700\u9AD8\u53EF\u8FBE 100%\u3002", source: FIELD_SUPPLIES },
  "ultimate-capsule": { name: "\u65E0\u654C\u80F6\u56CA", bonus: 100, description: "\u6355\u6349\u91CE\u5916\u7CBE\u7075\u7684\u6210\u529F\u7387\u4E3A 100%\u3002", source: FIELD_SUPPLIES }
};
var DEEP_SAMPLES = {
  "canyon-shard": { name: "\u6F6E\u5149\u6676\u7247", description: "\u5CE1\u8C37\u5165\u53E3\u7684\u84DD\u6676\u788E\u7247\uFF0C\u65AD\u9762\u4ECD\u900F\u51FA\u9752\u5149\u3002", source: "\u6D77\u6D0B\u661F \xB7 \u6DF1\u6C34\u533A" },
  "luminous-spore": { name: "\u5E7D\u5149\u83CC\u5B62", description: "\u53D1\u5149\u83CC\u843D\u91CA\u653E\u7684\u5B62\u5B50\uFF0C\u5728\u6C34\u4E2D\u6563\u7740\u67D4\u548C\u7EFF\u5149\u3002", source: "\u6D77\u6D0B\u661F \xB7 \u6DF1\u6C34\u533A" },
  "abyssal-gold": { name: "\u88C2\u9699\u91D1\u6676", description: "\u6DF1\u6E0A\u88C2\u9699\u8FB9\u7684\u91D1\u8272\u7ED3\u6676\uFF0C\u6676\u68F1\u4FDD\u7559\u7740\u7EC6\u5BC6\u7684\u6C89\u79EF\u7EB9\u3002", source: "\u6D77\u6D0B\u661F \xB7 \u6DF1\u6C34\u533A" }
};
var INVENTORY_ITEMS = {
  ...DEEP_SAMPLES,
  ...BATTLE_POTIONS,
  ...CAPSULES,
  potion: { ...BATTLE_POTIONS.potion, description: "\u4E3A\u7CBE\u7075\u8865\u5145\u4F53\u529B\u7684\u4FBF\u643A\u836F\u5242\u3002" },
  chip: { name: "\u7ECF\u9A8C\u82AF\u7247", description: "\u50A8\u5B58\u8BAD\u7EC3\u7ECF\u9A8C\u7684\u6676\u7247\uFF0C\u53EF\u7528\u4E8E\u7CBE\u7075\u57F9\u517B\u3002", source: "\u8D5B\u5C14\u53F7 \xB7 \u8BAD\u7EC3\u8865\u7ED9" }
};
var SCAN_SITES = {
  ...DEEP_SAMPLES,
  "coral-forest": { name: "\u73CA\u745A\u6797", description: "\u5C42\u53E0\u7684\u73CA\u745A\u679D\u4E3A\u6D45\u6D77\u9C7C\u7FA4\u63D0\u4F9B\u85CF\u8EAB\u5904\u3002" },
  "sand-flat": { name: "\u6C99\u539F", description: "\u6D0B\u6D41\u5728\u7EC6\u6C99\u4E0A\u7559\u4E0B\u7F13\u6162\u53D8\u52A8\u7684\u7EB9\u8DEF\u3002" },
  "crystal-cave": { name: "\u6D77\u5E95\u6D1E\u7A74", description: "\u5CA9\u58C1\u95F4\u7684\u6676\u7C07\u5728\u6D77\u6C34\u4E2D\u6298\u5C04\u5FAE\u5149\u3002" }
};
var INVENTORY_STORAGE_KEY = "oceanstar.inventory.v4";
var INVENTORY_STORAGE_VERSIONS = [
  [INVENTORY_STORAGE_KEY, 4],
  ["oceanstar.inventory.v3", 3],
  ["oceanstar.inventory.v2", 2],
  ["oceanstar.inventory.v1", 1]
];
var ULTIMATE_CAPSULE_SUPPLY = { id: "ultimate-capsule", quantity: 1 };
var NEW_BATTLE_SUPPLIES = [
  { id: "small-potion", quantity: 4 },
  { id: "full-potion", quantity: 2 },
  { id: "basic-capsule", quantity: 8 },
  { id: "advanced-capsule", quantity: 4 },
  { id: "super-capsule", quantity: 2 },
  ULTIMATE_CAPSULE_SUPPLY
];
function itemCollection(id) {
  return NEW_BATTLE_SUPPLIES.some((stack) => stack.id === id) ? "battleItems" : "items";
}
function starterPet(id) {
  return { id, ...PET_SPECIES[id].starter };
}
function starterInventory() {
  const pickedUpAt = Date.now();
  return {
    pets: [starterPet("yanhuohou"), starterPet("beier")],
    equippedPet: "yanhuohou",
    items: [
      { id: "potion", quantity: 3, pickedUpAt },
      { id: "chip", quantity: 2, pickedUpAt }
    ],
    battleItems: NEW_BATTLE_SUPPLIES.map((stack) => ({ ...stack, pickedUpAt })),
    scans: [],
    captures: []
  };
}
function browserStorage() {
  try {
    return typeof window === "undefined" ? void 0 : window.localStorage;
  } catch {
    return void 0;
  }
}
function isCount(value) {
  return Number.isSafeInteger(value) && value > 0;
}
function isTimestamp(value) {
  return Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());
}
function isOwnedPet(pet) {
  return Boolean(pet && Object.hasOwn(PET_SPECIES, pet.id) && isCount(pet.level) && isCount(pet.xpNext) && Number.isSafeInteger(pet.xp) && pet.xp >= 0 && pet.xp <= pet.xpNext);
}
function isStack(item) {
  return Boolean(item && Object.hasOwn(INVENTORY_ITEMS, item.id) && isCount(item.quantity) && isTimestamp(item.pickedUpAt));
}
function isCapture(capture) {
  return Boolean(capture && Object.hasOwn(PET_SPECIES, capture.pet) && typeof capture.encounterId === "string" && capture.encounterId.trim() && (capture.outcome === void 0 || capture.outcome === "victory" || capture.outcome === "captured"));
}
function restoreInventory(raw, version) {
  const saved = JSON.parse(raw);
  if (!saved || !Array.isArray(saved.pets) || !Array.isArray(saved.items) || !Array.isArray(saved.scans)) return;
  const pets = [...new Map(saved.pets.filter(isOwnedPet).map((pet) => [pet.id, pet])).values()];
  if (version === 1 && !pets.some(({ id }) => id === "beier")) pets.push(starterPet("beier"));
  const battleStacks = Array.isArray(saved.battleItems) ? saved.battleItems : [];
  const stacks = [...new Map([...saved.items, ...battleStacks].filter(isStack).map((item) => [item.id, item])).values()];
  const items = stacks.filter(({ id }) => itemCollection(id) === "items");
  const battleItems = stacks.filter(({ id }) => itemCollection(id) === "battleItems");
  if (version < 4) {
    const pickedUpAt = Date.now();
    const supplies = version === 3 ? [ULTIMATE_CAPSULE_SUPPLY] : NEW_BATTLE_SUPPLIES;
    for (const stack of supplies) {
      if (!battleItems.some(({ id }) => id === stack.id)) battleItems.push({ ...stack, pickedUpAt });
    }
  }
  const scans = [...new Set(saved.scans.filter((id) => Object.hasOwn(SCAN_SITES, id)))];
  const captures = Array.isArray(saved.captures) ? [...new Map(saved.captures.filter(isCapture).map((capture) => [capture.encounterId, capture])).values()] : [];
  return {
    pets,
    items,
    battleItems,
    scans,
    captures,
    equippedPet: pets.find(({ id }) => id === saved.equippedPet)?.id ?? pets[0]?.id ?? null
  };
}
var Inventory = class {
  listeners = /* @__PURE__ */ new Set();
  storage;
  state;
  constructor(storage = browserStorage()) {
    this.storage = storage;
    let restored;
    let current = false;
    try {
      for (const [key, version] of INVENTORY_STORAGE_VERSIONS) {
        const saved = storage?.getItem(key);
        if (!saved) continue;
        restored = restoreInventory(saved, version);
        current = key === INVENTORY_STORAGE_KEY && restored !== void 0;
        break;
      }
    } catch {
    }
    this.state = restored ?? starterInventory();
    if (!current) this.persist();
  }
  get snapshot() {
    return this.state;
  }
  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }
  addItem(id, quantity = 1, pickedUpAt = Date.now()) {
    return this.addStack(id, quantity, pickedUpAt);
  }
  collectSample(id, pickedUpAt = Date.now()) {
    if (!Object.hasOwn(DEEP_SAMPLES, id) || this.state.scans.includes(id)) return false;
    return this.addStack(id, 1, pickedUpAt, id);
  }
  addStack(id, quantity, pickedUpAt, scan) {
    if (!Object.hasOwn(INVENTORY_ITEMS, id) || !isCount(quantity) || !isTimestamp(pickedUpAt)) return false;
    const collection = itemCollection(id);
    const stacks = this.state[collection];
    const old = stacks.find((item) => item.id === id);
    const total = (old?.quantity ?? 0) + quantity;
    if (!isCount(total)) return false;
    const stack = { id, quantity: total, pickedUpAt: Math.max(pickedUpAt, old?.pickedUpAt ?? pickedUpAt) };
    const updated = old ? stacks.map((item) => item === old ? stack : item) : [...stacks, stack];
    this.update({ [collection]: updated, ...scan ? { scans: [...this.state.scans, scan] } : {} });
    return true;
  }
  removeItem(id, quantity = 1) {
    const collection = itemCollection(id);
    const stacks = this.state[collection];
    const old = stacks.find((item) => item.id === id);
    if (!old || !isCount(quantity) || quantity > old.quantity) return false;
    const updated = quantity === old.quantity ? stacks.filter((item) => item !== old) : stacks.map((item) => item === old ? { ...item, quantity: old.quantity - quantity } : item);
    this.update({ [collection]: updated });
    return true;
  }
  addPet(id) {
    if (!Object.hasOwn(PET_SPECIES, id) || this.state.pets.some((pet) => pet.id === id)) return false;
    this.update({ pets: [...this.state.pets, starterPet(id)], equippedPet: this.state.equippedPet ?? id });
    return true;
  }
  removePet(id) {
    const pets = this.state.pets.filter((pet) => pet.id !== id);
    if (pets.length === this.state.pets.length) return false;
    this.update({ pets, equippedPet: this.state.equippedPet === id ? pets[0]?.id ?? null : this.state.equippedPet });
    return true;
  }
  equipPet(id) {
    if (!this.state.pets.some((pet) => pet.id === id)) return false;
    if (this.state.equippedPet !== id) this.update({ equippedPet: id });
    return true;
  }
  recordScan(id) {
    if (!Object.hasOwn(SCAN_SITES, id) || this.state.scans.includes(id)) return false;
    this.update({ scans: [...this.state.scans, id] });
    return true;
  }
  recordPetCapture(pet, encounterId, outcome) {
    const capture = outcome === void 0 ? { pet, encounterId } : { pet, encounterId, outcome };
    if (!isCapture(capture) || this.state.captures.some((entry) => entry.encounterId === encounterId)) return false;
    const owned = this.state.pets.some(({ id }) => id === pet);
    this.update({
      captures: [...this.state.captures, capture],
      pets: owned ? this.state.pets : [...this.state.pets, starterPet(pet)],
      equippedPet: this.state.equippedPet ?? pet
    });
    return true;
  }
  update(patch) {
    this.state = { ...this.state, ...patch };
    this.persist();
    for (const listener of this.listeners) listener(this.state);
  }
  persist() {
    try {
      this.storage?.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
    }
  }
};

// src/game/inventory.test.ts
var legacyStorageKey = "oceanstar.inventory.v1";
var previousStorageKey = "oceanstar.inventory.v2";
var newSupplies = ["small-potion", "full-potion", "basic-capsule", "advanced-capsule", "super-capsule", "ultimate-capsule"];
function memoryStorage() {
  const values = /* @__PURE__ */ new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    }
  };
}
test("inventory creates both owned pets and persists the initial supplies", () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.deepEqual(inventory.snapshot.pets, [
    { id: "yanhuohou", level: 18, xp: 680, xpNext: 1e3 },
    { id: "beier", level: 8, xp: 0, xpNext: 300 }
  ]);
  assert.equal(inventory.snapshot.equippedPet, "yanhuohou");
  assert.deepEqual(inventory.snapshot.items.map(({ id }) => id), ["potion", "chip"]);
  assert.deepEqual(inventory.snapshot.battleItems.map(({ id }) => id), newSupplies);
  assert.deepEqual(new Inventory(storage).snapshot, inventory.snapshot);
});
test("inventory drops empty stacks and only notifies subscribers of actual changes", () => {
  const inventory = new Inventory(memoryStorage());
  inventory.removeItem("potion", 3);
  const quantities = [];
  const unsubscribe = inventory.subscribe(({ items }) => quantities.push(items.find(({ id }) => id === "potion")?.quantity));
  assert.equal(inventory.addItem("potion", -1, 120), false);
  assert.equal(inventory.addItem("potion", 2, 120), true);
  assert.equal(inventory.addItem("potion", 3, 90), true);
  assert.equal(inventory.snapshot.items.find(({ id }) => id === "potion")?.pickedUpAt, 120);
  assert.equal(inventory.removeItem("potion", 6), false);
  assert.equal(inventory.removeItem("potion", 3), true);
  assert.equal(inventory.removeItem("potion", 2), true);
  unsubscribe();
  inventory.addItem("potion");
  assert.deepEqual(quantities, [void 0, 2, 5, 2, void 0]);
});
test("inventory restores pets, equipment and scans and persists pet removal", () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.equal(inventory.addPet("beier"), false);
  assert.equal(inventory.removePet("beier"), true);
  assert.equal(inventory.equipPet("beier"), false);
  assert.equal(inventory.addPet("beier"), true);
  assert.equal(inventory.equipPet("beier"), true);
  assert.equal(inventory.recordScan("crystal-cave"), true);
  assert.equal(inventory.recordScan("crystal-cave"), false);
  inventory.removeItem("chip", 2);
  const restored = new Inventory(storage);
  assert.deepEqual(restored.snapshot, inventory.snapshot);
  assert.equal(restored.snapshot.equippedPet, "beier");
  assert.equal(restored.removePet("beier"), true);
  assert.equal(restored.snapshot.equippedPet, "yanhuohou");
  assert.equal(restored.removePet("yanhuohou"), true);
  assert.equal(new Inventory(storage).snapshot.equippedPet, null);
});
test("A82 collecting a sample adds one item and one codex entry in the same update", () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  const notifications = [];
  inventory.subscribe(({ items, scans }) => notifications.push([
    items.some(({ id }) => id === "canyon-shard"),
    scans.includes("canyon-shard")
  ]));
  assert.equal(inventory.collectSample("canyon-shard", NaN), false);
  assert.equal(inventory.collectSample("canyon-shard", 150), true);
  assert.equal(inventory.collectSample("canyon-shard", 175), false);
  assert.deepEqual(notifications, [[false, false], [true, true]]);
  assert.deepEqual(new Inventory(storage).snapshot, inventory.snapshot);
  assert.deepEqual(
    inventory.snapshot.items.find(({ id }) => id === "canyon-shard"),
    { id: "canyon-shard", quantity: 1, pickedUpAt: 150 }
  );
});
test("inventory preserves trained pets and tools when migrating a legacy save", () => {
  const storage = memoryStorage();
  const expected = {
    pets: [
      { id: "yanhuohou", level: 21, xp: 904, xpNext: 1200 },
      { id: "beier", level: 11, xp: 160, xpNext: 450 }
    ],
    equippedPet: "beier",
    items: [
      { id: "potion", quantity: 9, pickedUpAt: 90 },
      { id: "chip", quantity: 2, pickedUpAt: 90 }
    ],
    scans: ["coral-forest"],
    captures: []
  };
  const retired = ["shell", "coral", "crystal", "kelp"].map((id) => ({ id, quantity: 4, pickedUpAt: 120 }));
  storage.setItem(legacyStorageKey, JSON.stringify({ ...expected, items: [...retired, ...expected.items], autoRotate: false }));
  const migrated = new Inventory(storage).snapshot;
  const { battleItems, ...bag } = migrated;
  assert.deepEqual(bag, expected);
  assert.deepEqual(battleItems.map(({ id }) => id), newSupplies);
  assert.deepEqual(JSON.parse(storage.getItem(INVENTORY_STORAGE_KEY)), migrated);
});
test("inventory grants a missing Beier once when migrating a legacy save", () => {
  const storage = memoryStorage();
  const savedPet = { id: "yanhuohou", level: 21, xp: 904, xpNext: 1200 };
  storage.setItem(legacyStorageKey, JSON.stringify({
    pets: [savedPet],
    equippedPet: savedPet.id,
    items: [],
    scans: ["coral-forest"],
    autoRotate: true
  }));
  const migrated = new Inventory(storage);
  assert.deepEqual(migrated.snapshot, {
    pets: [savedPet, { id: "beier", level: 8, xp: 0, xpNext: 300 }],
    equippedPet: "yanhuohou",
    items: [],
    battleItems: migrated.snapshot.battleItems,
    scans: ["coral-forest"],
    captures: []
  });
  assert.deepEqual(migrated.snapshot.battleItems.map(({ id }) => id), newSupplies);
  assert.equal(migrated.removePet("beier"), true);
  assert.deepEqual(new Inventory(storage).snapshot.pets, [savedPet]);
});
test("v2 saves receive new supplies once and preserve consumed stacks and capture records", () => {
  const storage = memoryStorage();
  const prior = new Inventory().snapshot;
  const captures = [{ pet: "beier", encounterId: "ocean-star:beier:0", outcome: "captured" }];
  storage.setItem(previousStorageKey, JSON.stringify({
    ...prior,
    items: prior.items.filter(({ id }) => id === "chip"),
    battleItems: void 0,
    captures
  }));
  const migrated = new Inventory(storage);
  assert.deepEqual(migrated.snapshot.items.map(({ id }) => id), ["chip"]);
  assert.deepEqual(migrated.snapshot.battleItems.map(({ id }) => id), newSupplies);
  assert.deepEqual(migrated.snapshot.captures, captures);
  assert.equal(migrated.removeItem("basic-capsule", 8), true);
  assert.equal(migrated.removeItem("full-potion"), true);
  const restored = new Inventory(storage);
  assert.deepEqual(restored.snapshot, migrated.snapshot);
  assert.equal(restored.snapshot.battleItems.find(({ id }) => id === "full-potion")?.quantity, 1);
});
test("v3 saves receive one ultimate capsule and keep their existing and depleted stacks", () => {
  const storage = memoryStorage();
  const { items, battleItems, ...saved } = new Inventory().snapshot;
  const remaining = battleItems.filter(({ id }) => id !== "basic-capsule" && id !== "ultimate-capsule");
  storage.setItem("oceanstar.inventory.v3", JSON.stringify({ ...saved, items: [...items, ...remaining] }));
  const restored = new Inventory(storage);
  assert.deepEqual(restored.snapshot.items, items);
  assert.deepEqual(restored.snapshot.battleItems.slice(0, -1), remaining);
  const ultimate = restored.snapshot.battleItems.at(-1);
  assert.equal(ultimate?.id, "ultimate-capsule");
  assert.equal(ultimate?.quantity, 1);
  assert.equal(restored.removeItem("ultimate-capsule"), true);
  assert.equal(restored.removeItem("basic-capsule"), false);
  assert.equal(restored.addItem("basic-capsule", 2, 120), true);
  assert.equal(restored.removeItem("basic-capsule"), true);
  assert.deepEqual(restored.snapshot.battleItems.at(-1), { id: "basic-capsule", quantity: 1, pickedUpAt: 120 });
  assert.deepEqual(new Inventory(storage).snapshot, restored.snapshot);
});
test("inventory recovers from malformed or inaccessible storage", () => {
  const storage = memoryStorage();
  storage.setItem(INVENTORY_STORAGE_KEY, "{ broken");
  assert.equal(new Inventory(storage).snapshot.equippedPet, "yanhuohou");
  const denied = new Inventory({
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    }
  });
  assert.equal(denied.equipPet("beier"), true);
  assert.equal(denied.snapshot.pets.length, 2);
});
test("individual Beier captures grow the codex once and persist alongside the species roster", () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.equal(inventory.recordPetCapture("beier", ""), false);
  assert.equal(inventory.recordPetCapture("beier", "ocean-star:beier:3"), true);
  assert.equal(inventory.recordPetCapture("beier", "ocean-star:beier:3"), false);
  assert.equal(inventory.snapshot.pets.filter(({ id }) => id === "beier").length, 1);
  assert.deepEqual(inventory.snapshot.captures, [{ pet: "beier", encounterId: "ocean-star:beier:3" }]);
  const restored = new Inventory(storage);
  assert.equal(restored.recordPetCapture("beier", "ocean-star:beier:3"), false);
  assert.equal(restored.removePet("beier"), true);
  assert.equal(restored.recordPetCapture("beier", "ocean-star:beier:8"), true);
  assert.equal(restored.snapshot.pets.filter(({ id }) => id === "beier").length, 1);
  assert.equal(restored.snapshot.captures.length, 2);
  assert.deepEqual(new Inventory(storage).snapshot, restored.snapshot);
});
test("capture and victory keep separate outcomes without dropping prior Beier records", () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.ok(inventory.recordPetCapture("beier", "ocean-star:beier:0"));
  assert.ok(inventory.recordPetCapture("beier", "ocean-star:beier:1", "victory"));
  assert.ok(inventory.recordPetCapture("beier", "ocean-star:beier:2", "captured"));
  assert.equal(inventory.recordPetCapture("beier", "ocean-star:beier:1", "captured"), false);
  assert.deepEqual(new Inventory(storage).snapshot.captures, [
    { pet: "beier", encounterId: "ocean-star:beier:0" },
    { pet: "beier", encounterId: "ocean-star:beier:1", outcome: "victory" },
    { pet: "beier", encounterId: "ocean-star:beier:2", outcome: "captured" }
  ]);
});
