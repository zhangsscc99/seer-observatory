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
    wildLevels: [8, 8],
    skills: [
      { name: "\u6C34\u67AA", power: 40, pp: 25 },
      { name: "\u7F29\u58F3", power: null, pp: 30 },
      { name: "\u51B2\u649E", power: 35, pp: 35 },
      { name: "\u6CE1\u6CAB", power: 20, pp: 30 }
    ],
    abilities: { \u4F53\u529B: 37, \u653B\u51FB: 24, \u9632\u5FA1: 32, \u7279\u653B: 29, \u7279\u9632: 32, \u901F\u5EA6: 21 }
  },
  liyayu: {
    name: "\u5229\u7259\u9C7C",
    number: "044",
    element: "\u6C34\u7CFB",
    temperament: "\u673A\u8B66",
    role: "\u91CE\u751F\u7CBE\u7075",
    habitat: DEEP_WATER_TITLE,
    habits: "\u5728\u6D77\u5E95\u7684\u5CA9\u68DA\u65C1\u7ED3\u7FA4\u6E38\u52A8\uFF0C\u53D7\u60CA\u65F6\u4F1A\u6536\u9CCD\u95EA\u907F\u3002",
    starter: { level: 12, xp: 0, xpNext: 450 },
    wildLevels: [11, 14],
    skills: [
      { name: "\u5229\u9F7F", power: 34, pp: 30 },
      { name: "\u6C34\u6D41\u7A81\u88AD", power: 42, pp: 25 },
      { name: "\u6025\u6D41\u6446\u5C3E", power: 50, pp: 20 },
      { name: "\u6DF1\u6F5C\u6495\u54AC", power: 58, pp: 15 }
    ],
    abilities: { \u4F53\u529B: 48, \u653B\u51FB: 38, \u9632\u5FA1: 29, \u7279\u653B: 35, \u7279\u9632: 31, \u901F\u5EA6: 44 }
  }
};
var PARTY_CAPACITY = 6;
var PET_NAME_LIMIT = 6;
var TEMPERAMENTS = ["\u6C89\u7740", "\u52C7\u6562", "\u5F00\u6717", "\u51B7\u9759", "\u5927\u80C6", "\u6E29\u548C"];
var nameCharacters = new Intl.Segmenter("zh", { granularity: "grapheme" });
function petName(pet) {
  return pet.nickname ?? PET_SPECIES[pet.species].name;
}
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
function petAbilitiesAtLevel(species, level) {
  const definition = PET_SPECIES[species];
  const growth = level - definition.starter.level;
  const abilities = { ...definition.abilities };
  for (const stat of Object.keys(abilities)) {
    abilities[stat] = Math.max(1, abilities[stat] + growth * (stat === "\u4F53\u529B" ? 2 : 1));
  }
  return abilities;
}
function createPet(id, species, progress, temperament, capture) {
  const abilities = petAbilitiesAtLevel(species, progress.level);
  const skills = PET_SPECIES[species].skills.map((skill) => ({ ...skill }));
  return {
    id,
    species,
    ...progress,
    nickname: null,
    temperament,
    abilities,
    skills,
    hp: abilities.\u4F53\u529B,
    pp: skills.map(({ pp }) => pp),
    capture
  };
}
function starterPet(species) {
  const { starter, temperament } = PET_SPECIES[species];
  return createPet(`starter-${species}`, species, starter, temperament, null);
}
function starterInventory() {
  return {
    pets: [starterPet("yanhuohou"), starterPet("beier")],
    equippedPet: "starter-yanhuohou",
    pendingCapture: null,
    releasedCaptures: [],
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
var Inventory = class {
  listeners = /* @__PURE__ */ new Set();
  state = starterInventory();
  get snapshot() {
    return this.state;
  }
  get lead() {
    return this.state.pets.find(({ id }) => id === this.state.equippedPet);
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
  renamePet(id, rawName) {
    const pet = this.state.pets.find((entry) => entry.id === id);
    const name = rawName.trim();
    if (!pet || !name || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name) || [...nameCharacters.segment(name)].length > PET_NAME_LIMIT) return false;
    const nickname = name === PET_SPECIES[pet.species].name ? null : name;
    if (nickname !== pet.nickname) this.replacePet({ ...pet, nickname });
    return true;
  }
  releasePet(id) {
    const pet = this.state.pets.find((entry) => entry.id === id);
    if (!pet || this.state.pendingCapture) return false;
    const pets = this.state.pets.filter((entry) => entry !== pet);
    this.update({
      pets,
      equippedPet: this.state.equippedPet === id ? pets[0]?.id ?? null : this.state.equippedPet,
      releasedCaptures: this.releaseRecord(pet)
    });
    return true;
  }
  equipPet(id) {
    if (!this.state.pets.some((pet) => pet.id === id)) return false;
    if (this.state.equippedPet !== id) this.update({ equippedPet: id });
    return true;
  }
  savePetVitals(id, hp, pp) {
    const pet = this.state.pets.find((entry) => entry.id === id);
    if (!pet || pet.hp === hp && pet.pp.every((value, slot) => value === pp[slot])) return;
    this.replacePet({ ...pet, hp, pp: [...pp] });
  }
  recordScan(id) {
    if (!Object.hasOwn(SCAN_SITES, id) || this.state.scans.includes(id)) return false;
    this.update({ scans: [...this.state.scans, id] });
    return true;
  }
  recordVictory(pet, encounterId) {
    if (!this.isNewEncounter(pet, encounterId)) return false;
    this.update({ captures: [...this.state.captures, { pet, encounterId, outcome: "victory" }] });
    return true;
  }
  capturePet({ species, encounterId, enemyLevel, capsule }, random = Math.random, capturedAt = Date.now()) {
    if (this.state.pendingCapture || !this.isNewEncounter(species, encounterId) || !isCount(enemyLevel) || !Object.hasOwn(CAPSULES, capsule) || !isTimestamp(capturedAt)) return null;
    const level = Math.max(1, enemyLevel + Math.floor(random() * 3) - 1);
    const temperament = TEMPERAMENTS[Math.floor(random() * TEMPERAMENTS.length)];
    const id = `capture-${this.state.captures.length + 1}`;
    const pet = createPet(
      id,
      species,
      { level, xp: 0, xpNext: PET_SPECIES[species].starter.xpNext },
      temperament,
      { capsule, capturedAt }
    );
    const full = this.state.pets.length >= PARTY_CAPACITY;
    this.update({
      captures: [...this.state.captures, { pet: species, encounterId, outcome: "captured", individualId: id }],
      ...full ? { pendingCapture: pet } : { pets: [...this.state.pets, pet], equippedPet: this.state.equippedPet ?? id }
    });
    return pet;
  }
  resolveCapture(id, releaseId) {
    const { pendingCapture, pets, equippedPet } = this.state;
    if (!pendingCapture || pendingCapture.id !== id) return false;
    const released = releaseId === id ? pendingCapture : pets.find((pet) => pet.id === releaseId);
    if (!released) return false;
    this.update({
      pets: released === pendingCapture ? pets : pets.map((pet) => pet === released ? pendingCapture : pet),
      equippedPet: released.id === equippedPet ? pendingCapture.id : equippedPet,
      pendingCapture: null,
      releasedCaptures: this.releaseRecord(released)
    });
    return true;
  }
  releaseRecord(pet) {
    return pet.capture ? [...this.state.releasedCaptures, pet] : this.state.releasedCaptures;
  }
  isNewEncounter(species, encounterId) {
    return Object.hasOwn(PET_SPECIES, species) && Boolean(encounterId.trim()) && !this.state.captures.some((entry) => entry.encounterId === encounterId);
  }
  replacePet(pet) {
    this.update({ pets: this.state.pets.map((entry) => entry.id === pet.id ? pet : entry) });
  }
  update(patch) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }
};

// src/game/inventory.test.ts
function catchBeier(inventory, encounterId, roll = 0.5, enemyLevel = 8) {
  return inventory.capturePet({ species: "beier", encounterId, enemyLevel, capsule: "advanced-capsule" }, () => roll, 120);
}
test("A115 Liyayu has its own water skills and level-scaled health and speed", () => {
  const { name, element, starter, wildLevels, skills, abilities } = PET_SPECIES.liyayu;
  assert.equal(name, "\u5229\u7259\u9C7C");
  assert.equal(element, "\u6C34\u7CFB");
  assert.deepEqual(wildLevels, [11, 14]);
  assert.deepEqual(skills.map(({ name: name2, power, pp }) => [name2, power, pp]), [
    ["\u5229\u9F7F", 34, 30],
    ["\u6C34\u6D41\u7A81\u88AD", 42, 25],
    ["\u6025\u6D41\u6446\u5C3E", 50, 20],
    ["\u6DF1\u6F5C\u6495\u54AC", 58, 15]
  ]);
  assert.deepEqual(petAbilitiesAtLevel("liyayu", starter.level), abilities);
  assert.deepEqual(wildLevels.map((level) => {
    const { \u4F53\u529B, \u901F\u5EA6 } = petAbilitiesAtLevel("liyayu", level);
    return [\u4F53\u529B, \u901F\u5EA6];
  }), [[46, 43], [52, 46]]);
});
test("each inventory starts with the same owned pets, supplies and empty records", () => {
  const { snapshot } = new Inventory();
  assert.deepEqual(snapshot.pets.map(({ id, species, level, xp, xpNext }) => ({ id, species, level, xp, xpNext })), [
    { id: "starter-yanhuohou", species: "yanhuohou", level: 18, xp: 680, xpNext: 1e3 },
    { id: "starter-beier", species: "beier", level: 8, xp: 0, xpNext: 300 }
  ]);
  assert.equal(snapshot.equippedPet, "starter-yanhuohou");
  assert.ok(snapshot.pets.every((pet) => !pet.capture && pet.hp === pet.abilities.\u4F53\u529B));
  assert.equal(snapshot.pendingCapture, null);
  assert.deepEqual(snapshot.releasedCaptures, []);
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
  assert.equal(inventory.equipPet("starter-beier"), true);
  assert.equal(inventory.recordScan("crystal-cave"), true);
  assert.equal(inventory.recordScan("crystal-cave"), false);
  assert.equal(inventory.removeItem("basic-capsule", 8), true);
  assert.equal(inventory.removeItem("full-potion"), true);
  assert.equal(inventory.addItem("chip", 1, 120), true);
  assert.deepEqual(inventory.snapshot.items.find(({ id }) => id === "chip"), { id: "chip", quantity: 3, pickedUpAt: 120 });
  assert.equal(inventory.snapshot.battleItems.some(({ id }) => id === "basic-capsule"), false);
  assert.equal(inventory.releasePet("starter-beier"), true);
  assert.equal(inventory.equipPet("starter-beier"), false);
  assert.equal(inventory.snapshot.equippedPet, "starter-yanhuohou");
  assert.equal(inventory.releasePet("starter-yanhuohou"), true);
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
test("A90 each successful encounter adds a distinct individual and one linked codex record", () => {
  const inventory = new Inventory();
  assert.equal(catchBeier(inventory, ""), null);
  assert.ok(inventory.recordVictory("beier", "wild-0"));
  assert.equal(inventory.snapshot.pets.length, 2);
  assert.equal(catchBeier(inventory, "wild-0"), null);
  const first = catchBeier(inventory, "wild-1", 0);
  assert.equal(inventory.snapshot.pets.length, 3);
  const second = catchBeier(inventory, "wild-2", 0.99);
  assert.equal(catchBeier(inventory, "wild-1"), null);
  assert.deepEqual([first.level, second.level], [7, 9]);
  assert.deepEqual([first.temperament, second.temperament], ["\u6C89\u7740", "\u6E29\u548C"]);
  assert.ok([first, second].every((pet) => pet.species === "beier" && pet.hp === pet.abilities.\u4F53\u529B));
  assert.deepEqual(first.capture, { capsule: "advanced-capsule", capturedAt: 120 });
  assert.deepEqual(first.skills, PET_SPECIES.beier.skills);
  assert.notEqual(first.skills[0], second.skills[0]);
  assert.equal(new Set(inventory.snapshot.pets.map(({ id }) => id)).size, 4);
  assert.deepEqual(inventory.snapshot.captures, [
    { pet: "beier", encounterId: "wild-0", outcome: "victory" },
    { pet: "beier", encounterId: "wild-1", outcome: "captured", individualId: first.id },
    { pet: "beier", encounterId: "wild-2", outcome: "captured", individualId: second.id }
  ]);
  assert.equal(catchBeier(inventory, "wild-3", 0, 1).level, 1);
});
test("A90 rename, lead and release affect one individual and preserve its capture history", () => {
  const inventory = new Inventory();
  const initial = inventory.snapshot;
  const first = catchBeier(inventory, "wild-0");
  const second = catchBeier(inventory, "wild-1");
  const name = "\u6F6E\u58F0\u{1F41A}\u8D1D\u5C14\u661F";
  assert.equal(inventory.renamePet(first.id, "\u4E03\u4E2A\u5B57\u540D\u5B57\u592A\u957F"), false);
  assert.equal(inventory.renamePet(first.id, "  "), false);
  assert.equal(inventory.renamePet(first.id, `  ${name}  `), true);
  assert.equal(inventory.equipPet(first.id), true);
  assert.equal(petName(inventory.lead), name);
  inventory.savePetVitals(first.id, 11, [24, 30, 35, 30]);
  assert.equal(inventory.lead?.hp, 11);
  assert.deepEqual(inventory.snapshot.pets.find(({ id }) => id === second.id), second);
  assert.ok(inventory.releasePet(first.id));
  assert.equal(inventory.equipPet(first.id), false);
  assert.equal(inventory.renamePet(first.id, "\u5DF2\u653E\u751F"), false);
  assert.equal(inventory.snapshot.equippedPet, "starter-yanhuohou");
  assert.equal(inventory.snapshot.captures.length, 2);
  assert.equal(inventory.snapshot.releasedCaptures[0].id, first.id);
  assert.equal(petName(inventory.snapshot.releasedCaptures[0]), name);
  assert.deepEqual(new Inventory().snapshot, initial);
});
test("A90 a full party can release the new capture or replace a member atomically", () => {
  const inventory = new Inventory();
  for (let i = 0; i < PARTY_CAPACITY - 2; i++) assert.ok(catchBeier(inventory, `wild-${i}`));
  const last = catchBeier(inventory, "wild-extra");
  assert.equal(inventory.snapshot.pets.length, PARTY_CAPACITY);
  assert.equal(inventory.snapshot.pendingCapture, last);
  assert.ok(!inventory.snapshot.pets.includes(last));
  assert.equal(catchBeier(inventory, "wild-extra-2"), null);
  assert.equal(inventory.resolveCapture(last.id, "capture-999"), false);
  assert.ok(inventory.resolveCapture(last.id, last.id));
  assert.equal(inventory.snapshot.pendingCapture, null);
  assert.deepEqual(inventory.snapshot.releasedCaptures, [last]);
  const oldLead = inventory.snapshot.pets[2];
  assert.ok(inventory.equipPet(oldLead.id));
  const next = catchBeier(inventory, "wild-extra-2");
  const settlements = [];
  inventory.subscribe(({ pets: pets2, pendingCapture, releasedCaptures: releasedCaptures2 }) => settlements.push([
    pets2.length,
    pets2.includes(next),
    !pendingCapture && releasedCaptures2.includes(oldLead)
  ]));
  assert.ok(inventory.resolveCapture(next.id, oldLead.id));
  assert.equal(inventory.resolveCapture(next.id, oldLead.id), false);
  assert.deepEqual(settlements, [[PARTY_CAPACITY, false, false], [PARTY_CAPACITY, true, true]]);
  assert.equal(inventory.lead, next);
  const { pets, releasedCaptures, captures } = inventory.snapshot;
  const captured = [...pets, ...releasedCaptures].filter((pet) => pet.capture);
  assert.equal(new Set(captured.map(({ id }) => id)).size, captures.length);
});
