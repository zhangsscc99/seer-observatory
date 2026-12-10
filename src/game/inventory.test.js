// src/game/inventory.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

// src/game/inventory.ts
var PET_SPECIES = {
  yanhuohou: {
    name: "\u708E\u706B\u7334",
    number: "008",
    element: "\u706B\u7CFB",
    temperament: "\u52C7\u6562",
    starter: { level: 18, xp: 680, xpNext: 1e3 },
    skills: [
      { name: "\u706B\u82B1", power: 40, pp: 25 },
      { name: "\u70C8\u7130\u51B2\u649E", power: 60, pp: 20 },
      { name: "\u805A\u6C14", power: null, pp: 20 },
      { name: "\u706B\u7130\u8F66", power: 55, pp: 25 }
    ],
    abilities: { \u4F53\u529B: 64, \u653B\u51FB: 52, \u9632\u5FA1: 36, \u7279\u653B: 48, \u7279\u9632: 34, \u901F\u5EA6: 56 }
  },
  beier: {
    name: "\u8D1D\u5C14",
    number: "019",
    element: "\u6C34\u7CFB",
    temperament: "\u6C89\u7740",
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
var INVENTORY_ITEMS = {
  shell: { kind: "material", name: "\u8D1D\u58F3", description: "\u88AB\u6F6E\u6C34\u78E8\u5706\u7684\u87BA\u58F3\uFF0C\u53EF\u4EE5\u4F5C\u4E3A\u5236\u4F5C\u7D20\u6750\u3002", source: "\u73CA\u745A\u6D45\u6EE9 \xB7 \u6F6E\u6C50\u5E26" },
  coral: { kind: "material", name: "\u73CA\u745A\u788E\u7247", description: "\u4ECE\u73CA\u745A\u679D\u81EA\u7136\u8131\u843D\u7684\u788E\u7247\u3002", source: "\u73CA\u745A\u6D45\u6EE9 \xB7 \u73CA\u745A\u6797" },
  crystal: { kind: "material", name: "\u6676\u7C07", description: "\u5728\u6697\u5904\u4ECD\u80FD\u6298\u5C04\u5FAE\u5149\u7684\u6D77\u5E95\u77FF\u7269\u3002", source: "\u73CA\u745A\u6D45\u6EE9 \xB7 \u6D77\u5E95\u6D1E\u7A74" },
  kelp: { kind: "material", name: "\u6D77\u8349", description: "\u6CBF\u6D77\u6D41\u6F02\u6765\u7684\u67D4\u97E7\u53F6\u7247\u3002", source: "\u73CA\u745A\u6D45\u6EE9 \xB7 \u6D77\u8349\u5761" },
  potion: { kind: "tool", name: "\u4F53\u529B\u836F\u5242", description: "\u4E3A\u7CBE\u7075\u8865\u5145\u4F53\u529B\u7684\u4FBF\u643A\u836F\u5242\u3002", source: "\u8D5B\u5C14\u53F7 \xB7 \u63A2\u7D22\u8865\u7ED9" },
  chip: { kind: "tool", name: "\u7ECF\u9A8C\u82AF\u7247", description: "\u50A8\u5B58\u8BAD\u7EC3\u7ECF\u9A8C\u7684\u6676\u7247\uFF0C\u53EF\u7528\u4E8E\u7CBE\u7075\u57F9\u517B\u3002", source: "\u8D5B\u5C14\u53F7 \xB7 \u8BAD\u7EC3\u8865\u7ED9" }
};
var SCAN_SITES = {
  "coral-forest": { name: "\u73CA\u745A\u6797", description: "\u5C42\u53E0\u7684\u73CA\u745A\u679D\u4E3A\u6D45\u6D77\u9C7C\u7FA4\u63D0\u4F9B\u85CF\u8EAB\u5904\u3002" },
  "sand-flat": { name: "\u6C99\u539F", description: "\u6D0B\u6D41\u5728\u7EC6\u6C99\u4E0A\u7559\u4E0B\u7F13\u6162\u53D8\u52A8\u7684\u7EB9\u8DEF\u3002" },
  "crystal-cave": { name: "\u6D77\u5E95\u6D1E\u7A74", description: "\u5CA9\u58C1\u95F4\u7684\u6676\u7C07\u5728\u6D77\u6C34\u4E2D\u6298\u5C04\u5FAE\u5149\u3002" }
};
var INVENTORY_STORAGE_KEY = "oceanstar.inventory.v1";
function starterPet(id) {
  return { id, ...PET_SPECIES[id].starter };
}
function starterInventory() {
  const pickedUpAt = Date.now();
  return {
    pets: [starterPet("yanhuohou")],
    equippedPet: "yanhuohou",
    items: [
      { id: "shell", quantity: 6, pickedUpAt },
      { id: "coral", quantity: 3, pickedUpAt },
      { id: "crystal", quantity: 2, pickedUpAt },
      { id: "kelp", quantity: 8, pickedUpAt },
      { id: "potion", quantity: 3, pickedUpAt },
      { id: "chip", quantity: 2, pickedUpAt }
    ],
    scans: [],
    autoRotate: true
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
function restoreInventory(raw) {
  const saved = JSON.parse(raw);
  if (!saved || !Array.isArray(saved.pets) || !Array.isArray(saved.items) || !Array.isArray(saved.scans)) return;
  const pets = [...new Map(saved.pets.filter(isOwnedPet).map((pet) => [pet.id, pet])).values()];
  const items = [...new Map(saved.items.filter(isStack).map((item) => [item.id, item])).values()];
  const scans = [...new Set(saved.scans.filter((id) => Object.hasOwn(SCAN_SITES, id)))];
  return {
    pets,
    items,
    scans,
    equippedPet: pets.find(({ id }) => id === saved.equippedPet)?.id ?? pets[0]?.id ?? null,
    autoRotate: saved.autoRotate !== false
  };
}
var Inventory = class {
  listeners = /* @__PURE__ */ new Set();
  storage;
  state;
  constructor(storage = browserStorage()) {
    this.storage = storage;
    let restored;
    try {
      const raw = storage?.getItem(INVENTORY_STORAGE_KEY);
      if (raw) restored = restoreInventory(raw);
    } catch {
    }
    this.state = restored ?? starterInventory();
    if (!restored) this.persist();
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
    if (!Object.hasOwn(INVENTORY_ITEMS, id) || !isCount(quantity) || !isTimestamp(pickedUpAt)) return false;
    const old = this.state.items.find((item) => item.id === id);
    if (!old) {
      this.update({ items: [...this.state.items, { id, quantity, pickedUpAt }] });
      return true;
    }
    const total = old.quantity + quantity;
    if (!isCount(total)) return false;
    this.update({ items: this.state.items.map((item) => item === old ? { id, quantity: total, pickedUpAt: Math.max(pickedUpAt, old.pickedUpAt) } : item) });
    return true;
  }
  removeItem(id, quantity = 1) {
    const old = this.state.items.find((item) => item.id === id);
    if (!old || !isCount(quantity) || quantity > old.quantity) return false;
    const items = quantity === old.quantity ? this.state.items.filter((item) => item !== old) : this.state.items.map((item) => item === old ? { ...item, quantity: old.quantity - quantity } : item);
    this.update({ items });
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
  setAutoRotate(autoRotate) {
    if (this.state.autoRotate !== autoRotate) this.update({ autoRotate });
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
function memoryStorage() {
  const values = /* @__PURE__ */ new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    }
  };
}
test("inventory creates the starter companion and persists the initial supplies", () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.deepEqual(inventory.snapshot.pets.map(({ id }) => id), ["yanhuohou"]);
  assert.equal(inventory.snapshot.equippedPet, "yanhuohou");
  assert.equal(inventory.snapshot.items.length, 6);
  assert.equal(inventory.equipPet("beier"), false);
  assert.deepEqual(new Inventory(storage).snapshot, inventory.snapshot);
});
test("inventory drops empty stacks and only notifies subscribers of actual changes", () => {
  const inventory = new Inventory(memoryStorage());
  inventory.removeItem("shell", 6);
  const quantities = [];
  const unsubscribe = inventory.subscribe(({ items }) => quantities.push(items.find(({ id }) => id === "shell")?.quantity));
  assert.equal(inventory.addItem("shell", -1, 120), false);
  assert.equal(inventory.addItem("shell", 2, 120), true);
  assert.equal(inventory.addItem("shell", 3, 90), true);
  assert.equal(inventory.snapshot.items.find(({ id }) => id === "shell")?.pickedUpAt, 120);
  assert.equal(inventory.removeItem("shell", 6), false);
  assert.equal(inventory.removeItem("shell", 3), true);
  assert.equal(inventory.removeItem("shell", 2), true);
  unsubscribe();
  inventory.addItem("shell");
  assert.deepEqual(quantities, [void 0, 2, 5, 2, void 0]);
});
test("inventory restores captures, equipment, scans and turntable preference", () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.equal(inventory.addPet("beier"), true);
  assert.equal(inventory.addPet("beier"), false);
  assert.equal(inventory.equipPet("beier"), true);
  assert.equal(inventory.recordScan("crystal-cave"), true);
  assert.equal(inventory.recordScan("crystal-cave"), false);
  inventory.setAutoRotate(false);
  inventory.removeItem("chip", 2);
  const restored = new Inventory(storage);
  assert.deepEqual(restored.snapshot, inventory.snapshot);
  assert.equal(restored.snapshot.equippedPet, "beier");
  assert.equal(restored.removePet("beier"), true);
  assert.equal(restored.snapshot.equippedPet, "yanhuohou");
  assert.equal(restored.removePet("yanhuohou"), true);
  assert.equal(new Inventory(storage).snapshot.equippedPet, null);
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
  assert.equal(denied.addPet("beier"), true);
  assert.equal(denied.snapshot.pets.length, 2);
});
