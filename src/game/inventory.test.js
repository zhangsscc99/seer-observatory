// src/game/inventory.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

// src/game/ocean-star-names.ts
var SHALLOW_WATER_TITLE = "\u6D77\u6D0B\u661F\u6D45\u6C34\u533A";
var DEEP_WATER_TITLE = "\u6D77\u6D0B\u661F\u6DF1\u6C34\u533A";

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
      { name: "\u706B\u82B1", power: 40, pp: 25, effect: "spark" },
      { name: "\u70C8\u7130\u51B2\u649E", power: 125, pp: 20, effect: "blazing-charge" },
      { name: "\u649E\u51FB", power: BASIC_ATTACK_POWER, pp: 20 },
      { name: "\u706B\u7130\u8F66", power: 95, pp: 25, effect: "flame-wheel" }
    ],
    abilities: { \u4F53\u529B: 64, \u653B\u51FB: 52, \u9632\u5FA1: 36, \u7279\u653B: 48, \u7279\u9632: 34, \u901F\u5EA6: 56 }
  },
  beier: {
    name: "\u8D1D\u5C14",
    number: "019",
    element: "\u6C34\u7CFB",
    temperament: "\u6C89\u7740",
    role: "\u91CE\u751F\u7CBE\u7075",
    habitat: SHALLOW_WATER_TITLE,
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
  "full-potion": { name: "\u8D85\u7EA7\u4F53\u529B\u836F\u5242", heal: 150, description: "\u4E3A\u51FA\u6218\u7CBE\u7075\u6062\u590D 150 \u70B9\u4F53\u529B\u3002", source: FIELD_SUPPLIES }
};
var CAPSULES = {
  "basic-capsule": { name: "\u666E\u901A\u80F6\u56CA", bonus: 0, maxRate: 100, description: "\u7528\u4E8E\u6355\u6349\u91CE\u5916\u7CBE\u7075\u3002\u76EE\u6807\u4F53\u529B\u8D8A\u4F4E\uFF0C\u6210\u529F\u7387\u8D8A\u9AD8\u3002", source: FIELD_SUPPLIES },
  "advanced-capsule": { name: "\u4E2D\u7EA7\u80F6\u56CA", bonus: 10, maxRate: 100, description: "\u6355\u6349\u6210\u529F\u7387\u63D0\u9AD8 10 \u4E2A\u767E\u5206\u70B9\u3002", source: FIELD_SUPPLIES },
  "high-capsule": { name: "\u9AD8\u7EA7\u80F6\u56CA", bonus: 15, maxRate: 97, description: "\u6355\u6349\u6210\u529F\u7387\u63D0\u9AD8 15 \u4E2A\u767E\u5206\u70B9\uFF0C\u6700\u9AD8\u53EF\u8FBE 97%\u3002", source: FIELD_SUPPLIES },
  "super-capsule": {
    name: "\u8D85\u7EA7\u7CBE\u7075\u80F6\u56CA",
    shortName: "\u8D85\u7EA7\u80F6\u56CA",
    bonus: 30,
    maxRate: 99,
    description: "\u6355\u6349\u6210\u529F\u7387\u63D0\u9AD8 30 \u4E2A\u767E\u5206\u70B9\uFF0C\u6700\u9AD8\u53EF\u8FBE 99%\u3002",
    source: FIELD_SUPPLIES
  },
  "ultimate-capsule": { name: "\u65E0\u654C\u80F6\u56CA", bonus: 100, maxRate: 100, description: "\u6355\u6349\u91CE\u5916\u7CBE\u7075\u7684\u6210\u529F\u7387\u4E3A 100%\u3002", source: FIELD_SUPPLIES }
};
var DEEP_SAMPLES = {
  "canyon-shard": { name: "\u6F6E\u5149\u6676\u7247", description: "\u5CE1\u8C37\u5165\u53E3\u7684\u84DD\u6676\u788E\u7247\uFF0C\u65AD\u9762\u4ECD\u900F\u51FA\u9752\u5149\u3002", source: DEEP_WATER_TITLE },
  "luminous-spore": { name: "\u5E7D\u5149\u83CC\u5B62", description: "\u53D1\u5149\u83CC\u843D\u91CA\u653E\u7684\u5B62\u5B50\uFF0C\u5728\u6C34\u4E2D\u6563\u7740\u67D4\u548C\u7EFF\u5149\u3002", source: DEEP_WATER_TITLE },
  "abyssal-gold": { name: "\u88C2\u9699\u91D1\u6676", description: "\u6DF1\u6E0A\u88C2\u9699\u8FB9\u7684\u91D1\u8272\u7ED3\u6676\uFF0C\u6676\u68F1\u4FDD\u7559\u7740\u7EC6\u5BC6\u7684\u6C89\u79EF\u7EB9\u3002", source: DEEP_WATER_TITLE }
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
var STARTER_BATTLE_SUPPLIES = [
  { id: "small-potion", quantity: 4 },
  { id: "full-potion", quantity: 2 },
  { id: "basic-capsule", quantity: 8 },
  { id: "advanced-capsule", quantity: 4 },
  { id: "high-capsule", quantity: 2 },
  { id: "super-capsule", quantity: 1 },
  { id: "ultimate-capsule", quantity: 1 }
];
function itemCollection(id) {
  return STARTER_BATTLE_SUPPLIES.some((stack) => stack.id === id) ? "battleItems" : "items";
}
function starterPet(id) {
  return { id, ...PET_SPECIES[id].starter };
}
function starterInventory() {
  return {
    pets: [starterPet("yanhuohou"), starterPet("beier")],
    equippedPet: "yanhuohou",
    items: [
      { id: "potion", quantity: 3, pickedUpAt: null },
      { id: "chip", quantity: 2, pickedUpAt: null }
    ],
    battleItems: STARTER_BATTLE_SUPPLIES.map((stack) => ({ ...stack, pickedUpAt: null })),
    scans: [],
    captures: []
  };
}
function isCount(value) {
  return Number.isSafeInteger(value) && value > 0;
}
function isTimestamp(value) {
  return Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());
}
function isCapture(capture) {
  return Boolean(capture && Object.hasOwn(PET_SPECIES, capture.pet) && typeof capture.encounterId === "string" && capture.encounterId.trim() && (capture.outcome === void 0 || capture.outcome === "victory" || capture.outcome === "captured"));
}
var Inventory = class {
  listeners = /* @__PURE__ */ new Set();
  state = starterInventory();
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
    for (const listener of this.listeners) listener(this.state);
  }
};

// src/game/inventory.test.ts
test("each inventory starts with the same owned pets, supplies and empty records", () => {
  const { snapshot } = new Inventory();
  assert.deepEqual(snapshot.pets, [
    { id: "yanhuohou", level: 18, xp: 680, xpNext: 1e3 },
    { id: "beier", level: 8, xp: 0, xpNext: 300 }
  ]);
  assert.equal(snapshot.equippedPet, "yanhuohou");
  assert.deepEqual(Object.fromEntries([...snapshot.items, ...snapshot.battleItems].map(({ id, quantity }) => [id, quantity])), {
    potion: 3,
    chip: 2,
    "small-potion": 4,
    "full-potion": 2,
    "basic-capsule": 8,
    "advanced-capsule": 4,
    "high-capsule": 2,
    "super-capsule": 1,
    "ultimate-capsule": 1
  });
  assert.ok([...snapshot.items, ...snapshot.battleItems].every(({ pickedUpAt }) => pickedUpAt === null));
  assert.deepEqual(snapshot.scans, []);
  assert.deepEqual(snapshot.captures, []);
  assert.deepEqual(new Inventory().snapshot, snapshot);
});
test("inventory drops empty stacks and only notifies subscribers of actual changes", () => {
  const inventory = new Inventory();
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
test("equipment, scan progress, pickups and spent supplies belong to one inventory", () => {
  const inventory = new Inventory();
  const initial = inventory.snapshot;
  assert.equal(inventory.addPet("beier"), false);
  assert.equal(inventory.removePet("beier"), true);
  assert.equal(inventory.equipPet("beier"), false);
  assert.equal(inventory.addPet("beier"), true);
  assert.equal(inventory.equipPet("beier"), true);
  assert.equal(inventory.recordScan("crystal-cave"), true);
  assert.equal(inventory.recordScan("crystal-cave"), false);
  assert.equal(inventory.removeItem("basic-capsule", 8), true);
  assert.equal(inventory.removeItem("full-potion"), true);
  assert.equal(inventory.addItem("chip", 1, 120), true);
  assert.deepEqual(inventory.snapshot.items.find(({ id }) => id === "chip"), { id: "chip", quantity: 3, pickedUpAt: 120 });
  assert.equal(inventory.snapshot.battleItems.some(({ id }) => id === "basic-capsule"), false);
  assert.equal(inventory.removePet("beier"), true);
  assert.equal(inventory.snapshot.equippedPet, "yanhuohou");
  assert.equal(inventory.removePet("yanhuohou"), true);
  assert.equal(inventory.snapshot.equippedPet, null);
  assert.deepEqual(new Inventory().snapshot, initial);
});
test("A82 collecting a sample adds one item and one codex entry in the same update", () => {
  const inventory = new Inventory();
  const notifications = [];
  inventory.subscribe(({ items, scans }) => notifications.push([
    items.some(({ id }) => id === "canyon-shard"),
    scans.includes("canyon-shard")
  ]));
  assert.equal(inventory.collectSample("canyon-shard", NaN), false);
  assert.equal(inventory.collectSample("canyon-shard", 150), true);
  assert.equal(inventory.collectSample("canyon-shard", 175), false);
  assert.deepEqual(notifications, [[false, false], [true, true]]);
  assert.deepEqual(new Inventory().snapshot.scans, []);
  assert.deepEqual(
    inventory.snapshot.items.find(({ id }) => id === "canyon-shard"),
    { id: "canyon-shard", quantity: 1, pickedUpAt: 150 }
  );
});
test("individual encounters add one codex record each and preserve the species roster", () => {
  const inventory = new Inventory();
  assert.equal(inventory.recordPetCapture("beier", ""), false);
  assert.ok(inventory.recordPetCapture("beier", "ocean-star:beier:0"));
  assert.ok(inventory.recordPetCapture("beier", "ocean-star:beier:1", "victory"));
  assert.equal(inventory.removePet("beier"), true);
  assert.ok(inventory.recordPetCapture("beier", "ocean-star:beier:2", "captured"));
  assert.equal(inventory.recordPetCapture("beier", "ocean-star:beier:1", "captured"), false);
  assert.equal(inventory.snapshot.pets.filter(({ id }) => id === "beier").length, 1);
  assert.deepEqual(inventory.snapshot.captures, [
    { pet: "beier", encounterId: "ocean-star:beier:0" },
    { pet: "beier", encounterId: "ocean-star:beier:1", outcome: "victory" },
    { pet: "beier", encounterId: "ocean-star:beier:2", outcome: "captured" }
  ]);
  assert.deepEqual(new Inventory().snapshot.captures, []);
});
