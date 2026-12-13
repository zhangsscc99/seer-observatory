// src/game/ocean-star-battle.test.ts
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

// src/game/ocean-star-battle.ts
var BATTLE_TURN_MS = 760;
var BATTLE_IMPACT_MS = 245;
var BATTLE_CAPTURE_IMPACT_MS = 940;
var BATTLE_CAPTURE_TURN_MS = 1520;
var BATTLE_PUSH_MS = 900;
var BATTLE_INTRO_MS = 1280;
var FIRE_DASH_TIMING = { windupMs: 224, impactMs: 426 };
var FIRE_SKILL_TIMING = {
  spark: { windupMs: 216, impactMs: 480, afterImpactMs: 730, hitStopMs: 54 },
  "flame-wheel": { ...FIRE_DASH_TIMING, afterImpactMs: 1320, hitStopMs: 90 },
  "blazing-charge": { ...FIRE_DASH_TIMING, afterImpactMs: 1450, hitStopMs: 138 }
};
var FIRE_DEPARTURE_MS = 430;
var BURN_TICKS_MS = [490, 990];
var BURN_DAMAGE = 2;
function smoothstep(progress) {
  const t = Math.max(0, Math.min(1, progress));
  return t * t * (3 - 2 * t);
}
function battleIntro(elapsed) {
  const push = 1 - (1 - Math.min(1, Math.max(0, elapsed / BATTLE_PUSH_MS))) ** 3;
  const lens = smoothstep(elapsed / 160) * (1 - smoothstep((elapsed - 675) / (BATTLE_INTRO_MS - 675)));
  const flash = smoothstep((elapsed - 145) / 115) * (1 - smoothstep((elapsed - 290) / 310));
  return {
    push,
    pair: smoothstep((elapsed - BATTLE_PUSH_MS) / (BATTLE_INTRO_MS - BATTLE_PUSH_MS)),
    otherOpacity: 1 - smoothstep(elapsed / 470),
    distortion: 1 + 0.064 * lens,
    vignette: 0.52 * lens,
    flash: 0.63 * flash,
    shockRadius: 0.055 + Math.max(0, elapsed - 145) * 12e-4,
    shake: 9e-3 * flash * Math.sin(elapsed * 0.077)
  };
}
function captureRate(hpFraction, capsule) {
  const base = hpFraction > 0.7 ? 15 : hpFraction >= 0.4 ? 35 : hpFraction >= 0.15 ? 60 : 85;
  const { bonus, maxRate } = CAPSULES[capsule];
  return Math.min(maxRate, base + bonus);
}
var WildBattle = class {
  constructor(inventory, player, { id, species, level }, random = Math.random) {
    this.inventory = inventory;
    this.player = player;
    this.random = random;
    const { name, skills } = PET_SPECIES[species];
    const abilities = petAbilitiesAtLevel(species, level);
    this.enemy = { id, species, level, name, skills, abilities };
    this.log = [`\u91CE\u751F${name}\u51FA\u73B0\u4E86\uFF01`];
    this.maxHp = { player: player.abilities.\u4F53\u529B, enemy: abilities.\u4F53\u529B };
    this.hp = { ...this.maxHp, player: player.hp };
    this.pp = { player: [...player.pp], enemy: skills.map(({ pp }) => pp) };
  }
  maxHp;
  hp;
  pp;
  enemy;
  log;
  round = 1;
  action = null;
  hit = null;
  impactAt = null;
  burnTicks = 0;
  pendingLog = null;
  outcome = null;
  guarded = { player: false, enemy: false };
  captureResult = null;
  capturedId = null;
  get canChoose() {
    return !this.action && !this.outcome;
  }
  get animation() {
    return {
      action: this.action,
      hit: this.hit,
      impactAt: this.impactAt,
      knockoutAt: this.hp.enemy === 0 && this.hit?.target === "enemy" ? this.hit.at : null
    };
  }
  get snapshot() {
    const { items, battleItems } = this.inventory.snapshot;
    return {
      enemy: this.enemy,
      hp: { ...this.hp },
      maxHp: this.maxHp,
      round: this.round,
      pp: [...this.pp.player],
      enemyPp: [...this.pp.enemy],
      log: [...this.log],
      items: [...items, ...battleItems],
      canChoose: this.canChoose,
      captureResult: this.captureResult,
      capturedId: this.capturedId,
      action: this.action,
      hit: this.hit,
      outcome: this.outcome
    };
  }
  choose(command, now) {
    if (!this.canChoose) return false;
    switch (command.kind) {
      case "flee":
        this.log.push("\u5DF2\u64A4\u79BB\u6218\u6597\u3002");
        this.outcome = "fled";
        this.saveVitals();
        return true;
      case "capture":
        if (this.hp.enemy === 0 || !Object.hasOwn(CAPSULES, command.id)) return false;
        break;
      case "item":
        if (this.hp.player === this.maxHp.player || !Object.hasOwn(BATTLE_POTIONS, command.id)) return false;
        break;
      case "skill":
        if (!(this.pp.player[command.slot] > 0)) return false;
        break;
    }
    this.start("player", command, now);
    if ((command.kind === "item" || command.kind === "capture") && !this.inventory.removeItem(command.id)) {
      this.action = null;
      return false;
    }
    return true;
  }
  advance(now) {
    const action = this.action;
    if (!action) return false;
    const elapsed = now - action.startedAt;
    const capture = action.command.kind === "capture";
    const fire = action.effect ? FIRE_SKILL_TIMING[action.effect] : void 0;
    if (this.impactAt === null) {
      if (elapsed < (fire?.impactMs ?? (capture ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_IMPACT_MS))) return false;
      this.impactAt = now;
      this.impact(action, now);
      return true;
    }
    const impactAge = now - this.impactAt;
    if ((action.effect === "flame-wheel" || action.effect === "blazing-charge") && this.tickBurn(now, impactAge)) return true;
    if (fire) {
      if (impactAge < fire.afterImpactMs) return false;
      const { knockoutAt } = this.animation;
      if (knockoutAt !== null && now - knockoutAt < FIRE_DEPARTURE_MS) return false;
    } else if (elapsed < (capture ? BATTLE_CAPTURE_TURN_MS : BATTLE_TURN_MS)) return false;
    if (this.captureResult === "success" && action.command.kind === "capture") {
      const pet = this.inventory.capturePet({
        species: this.enemy.species,
        encounterId: this.enemy.id,
        enemyLevel: this.enemy.level,
        capsule: action.command.id
      }, this.random);
      this.capturedId = pet?.id ?? null;
      if (!pet) {
        this.inventory.addItem(action.command.id);
        this.pendingLog = "\u6355\u6349\u7ED3\u7B97\u5931\u8D25\uFF0C\u5DF2\u8FD4\u8FD8\u80F6\u56CA\u3002";
      }
    }
    this.flushActionLog();
    this.action = this.hit = this.impactAt = this.captureResult = null;
    this.burnTicks = 0;
    if (this.capturedId) {
      this.outcome = "captured";
    } else if (this.hp.enemy === 0) {
      this.outcome = "victory";
      this.inventory.recordVictory(this.enemy.species, this.enemy.id);
    } else if (this.hp.player === 0) {
      this.outcome = "defeat";
    } else if (action.actor === "player") {
      const available = this.pp.enemy.flatMap((pp, slot2) => pp > 0 ? [slot2] : []);
      const slot = available[Math.floor(this.random() * available.length)];
      this.start("enemy", slot === void 0 ? { kind: "attack" } : { kind: "skill", slot }, now);
    } else {
      this.round++;
    }
    if (this.outcome) this.saveVitals();
    return true;
  }
  saveVitals() {
    const hp = this.outcome === "defeat" ? this.maxHp.player : this.hp.player;
    const pp = this.outcome === "defeat" ? this.player.skills.map((skill) => skill.pp) : this.pp.player;
    this.inventory.savePetVitals(this.player.id, hp, pp);
  }
  start(actor, command, now) {
    let name;
    let effect;
    switch (command.kind) {
      case "skill": {
        this.pp[actor][command.slot]--;
        const skill = (actor === "player" ? this.player : this.enemy).skills[command.slot];
        name = skill.name;
        effect = skill.effect;
        break;
      }
      case "item":
        name = BATTLE_POTIONS[command.id].name;
        break;
      case "capture":
        name = CAPSULES[command.id].name;
        break;
      default:
        name = "\u666E\u901A\u653B\u51FB";
    }
    this.action = { actor, command, name, startedAt: now, ...effect && { effect } };
  }
  flushActionLog() {
    if (this.pendingLog !== null) this.log.push(this.pendingLog);
    this.pendingLog = null;
  }
  tickBurn(now, impactAge) {
    if (this.hp.enemy === 0) return false;
    let due = this.burnTicks;
    while (due < BURN_TICKS_MS.length && impactAge >= BURN_TICKS_MS[due]) due++;
    if (due === this.burnTicks) return false;
    const damage = Math.min((due - this.burnTicks) * BURN_DAMAGE, this.hp.enemy);
    this.burnTicks = due;
    this.hp.enemy -= damage;
    this.hit = { target: "enemy", damage, at: now, kind: "burn" };
    this.flushActionLog();
    this.log.push(`${this.enemy.name}\u53D7\u5230\u707C\u70E7\uFF0C${damage} \u4F24\u5BB3\u3002`);
    return true;
  }
  impact({ actor, command, name }, now) {
    const actorName = actor === "player" ? petName(this.player) : this.enemy.name;
    if (command.kind === "item") {
      const missing = this.maxHp.player - this.hp.player;
      const { heal } = BATTLE_POTIONS[command.id];
      const restored = Math.min(heal, missing);
      this.hp.player += restored;
      this.pendingLog = `\u4F7F\u7528${name}\uFF0C${actorName}\u6062\u590D ${restored} HP\u3002`;
      return;
    }
    if (command.kind === "capture") {
      const rate = captureRate(this.hp.enemy / this.maxHp.enemy, command.id);
      const success = this.random() * 100 < rate;
      this.captureResult = success ? "success" : "failure";
      this.pendingLog = success ? `\u6210\u529F\u6355\u6349${this.enemy.name}\uFF01` : `\u6355\u6349\u5931\u8D25\uFF0C${this.enemy.name}\u6323\u8131\u4E86\u80F6\u56CA\uFF01`;
      return;
    }
    const power = command.kind === "skill" ? (actor === "player" ? this.player : this.enemy).skills[command.slot].power : BASIC_ATTACK_POWER;
    if (power === null) {
      this.guarded[actor] = true;
      this.pendingLog = `${actorName}\u4F7F\u7528${name}\uFF0C\u4E0B\u6B21\u53D7\u51FB\u4F24\u5BB3\u51CF\u534A\u3002`;
      return;
    }
    const target = actor === "player" ? "enemy" : "player";
    const guard = this.guarded[target];
    this.guarded[target] = false;
    const damage = Math.min(this.hp[target], Math.max(1, Math.round(
      power * (actor === "player" ? 0.25 : 0.3) * (guard ? 0.5 : 1)
    )));
    this.hp[target] -= damage;
    this.hit = { target, damage, at: now };
    this.pendingLog = `${actorName}\u4F7F\u7528${name}\uFF0C${damage} \u4F24\u5BB3\u3002`;
  }
};

// src/game/ocean-star-battle.test.ts
var HEAVY = { kind: "skill", slot: 1 };
var WHEEL = { kind: "skill", slot: 3 };
var SPARK = { kind: "skill", slot: 0 };
var TACKLE = { kind: "skill", slot: 2 };
var BATTLE_HP = { player: PET_SPECIES.yanhuohou.abilities.\u4F53\u529B, enemy: PET_SPECIES.beier.abilities.\u4F53\u529B };
var beier = { species: "beier", level: PET_SPECIES.beier.wildLevels[0] };
var BASIC = { kind: "capture", id: "basic-capsule" };
function stock(inventory, id) {
  const { items, battleItems } = inventory.snapshot;
  return [...items, ...battleItems].find((stack) => stack.id === id)?.quantity ?? 0;
}
function startBattle(inventory, random = Math.random, encounterId = "wild-0") {
  return new WildBattle(inventory, inventory.lead, { ...beier, id: encounterId }, random);
}
function failedThrows(inventory) {
  let failureRoll = true;
  return startBattle(inventory, () => {
    const roll = failureRoll ? 0.99 : 0;
    failureRoll = !failureRoll;
    return roll;
  });
}
function play(battle, command, now) {
  assert.ok(battle.choose(command, now));
  const capture = command.kind === "capture";
  const effect = battle.animation.action?.effect;
  const timing = effect && FIRE_SKILL_TIMING[effect];
  const strikeAt = now + (timing?.impactMs ?? (capture ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_IMPACT_MS));
  const nextTurn = timing ? strikeAt + timing.afterImpactMs : now + (capture ? BATTLE_CAPTURE_TURN_MS : BATTLE_TURN_MS);
  assert.ok(battle.advance(strikeAt));
  if (effect === "flame-wheel" || effect === "blazing-charge") {
    for (const tick of BURN_TICKS_MS) {
      if (battle.snapshot.hp.enemy > 0) assert.ok(battle.advance(strikeAt + tick));
    }
  }
  assert.ok(battle.advance(nextTurn));
  if (battle.snapshot.action?.actor === "enemy") {
    assert.ok(battle.advance(nextTurn + BATTLE_IMPACT_MS));
    assert.ok(battle.advance(nextTurn + BATTLE_TURN_MS));
  }
  return nextTurn + BATTLE_TURN_MS;
}
test("A115 Liyayu uses species HP, skills and PP and joins the roster with each capsule tier", () => {
  const species = "liyayu";
  const definition = PET_SPECIES[species];
  const level = definition.wildLevels[1];
  const abilities = petAbilitiesAtLevel(species, level);
  const skills = definition.skills;
  assert.equal(definition.element, "\u6C34\u7CFB");
  assert.ok(skills.length === 4 && skills.every(({ power, pp }) => power >= 30 && power <= 60 && pp > 0));
  for (const capsule of Object.keys(CAPSULES)) {
    const inventory = new Inventory();
    const teamSize = inventory.snapshot.pets.length;
    const encounter = { id: "deep:shelf:liyayu", species, level };
    const rolls = [0.99, 0, 0.6, 0.5];
    const battle = new WildBattle(inventory, inventory.lead, encounter, () => rolls.shift() ?? 0);
    assert.deepEqual(battle.snapshot.enemy, { ...encounter, name: definition.name, abilities, skills });
    assert.equal(battle.snapshot.hp.enemy, abilities.\u4F53\u529B);
    assert.deepEqual(battle.snapshot.enemyPp, skills.map(({ pp }) => pp));
    assert.match(battle.snapshot.log[0], /野生利牙鱼/);
    const now = play(battle, TACKLE, 0);
    assert.equal(battle.snapshot.hp.enemy, abilities.\u4F53\u529B - 8);
    assert.equal(battle.snapshot.hp.player, BATTLE_HP.player - Math.round(skills[3].power * 0.3));
    assert.equal(battle.snapshot.enemyPp[3], skills[3].pp - 1);
    assert.match(battle.snapshot.log.at(-1), new RegExp(`\u5229\u7259\u9C7C\u4F7F\u7528${skills[3].name}`));
    const before = stock(inventory, capsule);
    play(battle, { kind: "capture", id: capsule }, now);
    assert.equal(battle.snapshot.outcome, "captured");
    assert.equal(stock(inventory, capsule), before - 1);
    assert.equal(inventory.snapshot.pets.length, teamSize + 1);
    const pet = inventory.snapshot.pets.at(-1);
    assert.equal(pet.id, battle.snapshot.capturedId);
    assert.equal(pet.species, species);
    assert.ok(Math.abs(pet.level - level) <= 1 && pet.temperament && pet.capture.capturedAt > 0);
    assert.deepEqual(pet.skills, skills);
    assert.equal(pet.capture.capsule, capsule);
    assert.deepEqual(inventory.snapshot.captures, [{ pet: species, encounterId: encounter.id, outcome: "captured", individualId: pet.id }]);
  }
});
test("the intro eases in place from the original view to a two-shot and clears the lens", () => {
  assert.ok(BATTLE_INTRO_MS <= 1400);
  assert.ok(BATTLE_PUSH_MS >= 800 && BATTLE_PUSH_MS <= 1200);
  const start = battleIntro(0);
  const hit = battleIntro(270);
  const twoShot = battleIntro(BATTLE_INTRO_MS);
  assert.equal(start.push, 0);
  assert.equal(start.distortion, 1);
  assert.equal(start.otherOpacity, 1);
  assert.equal(hit.pair, 0);
  assert.ok(hit.push > 0.5);
  assert.ok(hit.distortion >= 1.03 && hit.distortion <= 1.08);
  assert.ok(hit.flash > 0.5 && hit.vignette > 0 && hit.shake !== 0);
  assert.equal(battleIntro(470).otherOpacity, 0);
  assert.equal(twoShot.push, 1);
  assert.equal(twoShot.pair, 1);
  assert.equal(twoShot.distortion, 1);
  assert.equal(twoShot.vignette + twoShot.flash, 0);
});
test("PP is spent on selection, HP changes at impact and the log precedes the counterturn", () => {
  const battle = startBattle(new Inventory(), () => 0.55);
  assert.ok(BATTLE_TURN_MS >= 600 && BATTLE_TURN_MS <= 1e3);
  const initial = battle.snapshot;
  const { impactMs, afterImpactMs } = FIRE_SKILL_TIMING.spark;
  const end = impactMs + afterImpactMs;
  assert.ok(battle.choose(SPARK, 0));
  assert.equal(battle.snapshot.pp[0], initial.pp[0] - 1);
  assert.equal(battle.choose(HEAVY, 0), false);
  assert.equal(battle.advance(impactMs - 1), false);
  assert.deepEqual(battle.snapshot.hp, BATTLE_HP);
  assert.ok(battle.advance(impactMs));
  assert.equal(battle.snapshot.hit?.damage, 10);
  assert.equal(battle.snapshot.hp.enemy, BATTLE_HP.enemy - 10);
  assert.deepEqual(battle.snapshot.log, initial.log);
  assert.ok(battle.advance(end));
  assert.match(battle.snapshot.log.at(-1), /火花.*10/);
  assert.equal(Boolean(battle.snapshot.hit), false);
  assert.equal(battle.snapshot.action?.name, PET_SPECIES.beier.skills[2].name);
  assert.ok(battle.advance(end + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hit?.target, "player");
  assert.ok(battle.snapshot.hp.player < BATTLE_HP.player);
  assert.ok(battle.advance(end + BATTLE_TURN_MS));
  assert.ok(battle.snapshot.canChoose);
  assert.equal(battle.snapshot.round, 2);
});
test("Tackle hits like the old basic attack and does not buff the next move", () => {
  const battle = startBattle(new Inventory(), () => 0);
  assert.equal(PET_SPECIES.yanhuohou.skills.length, 4);
  assert.deepEqual(PET_SPECIES.yanhuohou.skills.map(({ name }) => name), ["\u706B\u82B1", "\u70C8\u7130\u51B2\u649E", "\u649E\u51FB", "\u706B\u7130\u8F66"]);
  assert.ok(battle.choose(TACKLE, 0));
  assert.equal(battle.snapshot.pp[2], 19);
  assert.ok(battle.advance(BATTLE_IMPACT_MS));
  assert.deepEqual(battle.snapshot.hit, { target: "enemy", damage: 8, at: BATTLE_IMPACT_MS });
  assert.equal(battle.snapshot.hp.enemy, 29);
  assert.ok(battle.advance(BATTLE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1), /撞击.*8 伤害/);
  assert.ok(battle.advance(BATTLE_TURN_MS + BATTLE_IMPACT_MS));
  assert.ok(battle.advance(2 * BATTLE_TURN_MS));
  assert.ok(battle.choose(HEAVY, 2 * BATTLE_TURN_MS));
  assert.ok(battle.advance(2 * BATTLE_TURN_MS + FIRE_SKILL_TIMING["blazing-charge"].impactMs));
  assert.equal(battle.snapshot.hit?.damage, 29);
});
test("Beier can still guard against the next strike", () => {
  const battle = startBattle(new Inventory(), () => 0.3);
  const now = play(battle, TACKLE, 0);
  assert.match(battle.snapshot.log.at(-1), /缩壳/);
  assert.ok(battle.choose(HEAVY, now));
  assert.ok(battle.advance(now + FIRE_SKILL_TIMING["blazing-charge"].impactMs));
  assert.equal(battle.snapshot.hit?.damage, 16);
});
test("HP and capsule rarity affect the capture rate, while the ultimate tier is guaranteed", () => {
  const fractions = [1, 0.7001, 0.7, 0.4, 0.3999, 0.15, 0.1499, 1 / BATTLE_HP.enemy];
  assert.deepEqual(Object.values(CAPSULES).map(({ name }) => name), ["\u666E\u901A\u80F6\u56CA", "\u4E2D\u7EA7\u80F6\u56CA", "\u9AD8\u7EA7\u80F6\u56CA", "\u8D85\u7EA7\u7CBE\u7075\u80F6\u56CA", "\u65E0\u654C\u80F6\u56CA"]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, "basic-capsule")), [15, 15, 35, 35, 60, 60, 85, 85]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, "advanced-capsule")), [25, 25, 45, 45, 70, 70, 95, 95]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, "high-capsule")), [30, 30, 50, 50, 75, 75, 97, 97]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, "super-capsule")), [45, 45, 65, 65, 90, 90, 99, 99]);
  assert.ok(fractions.every((hp) => captureRate(hp, "ultimate-capsule") === 100));
});
test("a failed throw at full HP spends only the chosen capsule and gives Beier the next turn", () => {
  const inventory = new Inventory();
  const battle = startBattle(inventory, () => 0.15);
  const count = stock(inventory, BASIC.id);
  assert.ok(battle.choose(BASIC, 0));
  assert.equal(stock(inventory, BASIC.id), count - 1);
  assert.equal(stock(inventory, "advanced-capsule"), 4);
  assert.equal(battle.choose(BASIC, 0), false);
  assert.equal(battle.advance(BATTLE_CAPTURE_IMPACT_MS - 1), false);
  assert.ok(battle.advance(BATTLE_CAPTURE_IMPACT_MS));
  assert.equal(battle.snapshot.captureResult, "failure");
  assert.equal(battle.snapshot.hp.enemy, BATTLE_HP.enemy);
  assert.ok(battle.advance(BATTLE_CAPTURE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1), /捕捉失败/);
  assert.equal(battle.snapshot.action?.actor, "enemy");
  assert.equal(battle.snapshot.outcome, null);
  assert.equal(inventory.snapshot.captures.length, 0);
});
test("super and ultimate capsules can catch at full HP and out-of-stock capsules leave the turn available", () => {
  for (const [id, roll] of [["super-capsule", 0.44], ["ultimate-capsule", 0.99]]) {
    const inventory = new Inventory();
    const rolls = [roll, 0.99, 0.55];
    const battle = startBattle(inventory, () => rolls.shift() ?? 0);
    assert.ok(inventory.removeItem(BASIC.id, stock(inventory, BASIC.id)));
    assert.equal(battle.choose(BASIC, 0), false);
    assert.equal(battle.snapshot.canChoose, true);
    const count = stock(inventory, id);
    assert.ok(battle.choose({ kind: "capture", id }, 0));
    assert.ok(battle.advance(BATTLE_CAPTURE_IMPACT_MS));
    assert.equal(battle.snapshot.captureResult, "success");
    assert.equal(inventory.snapshot.pets.length, 2);
    assert.ok(battle.advance(BATTLE_CAPTURE_TURN_MS));
    assert.equal(stock(inventory, id), count - 1);
    assert.equal(battle.snapshot.outcome, "captured");
    assert.equal(battle.snapshot.action, null);
    const recruited = inventory.snapshot.pets.at(-1);
    assert.equal(inventory.snapshot.pets.length, 3);
    assert.equal(recruited.id, battle.snapshot.capturedId);
    assert.equal(recruited.level, PET_SPECIES.beier.starter.level + 1);
    assert.equal(recruited.capture?.capsule, id);
    assert.equal(battle.advance(BATTLE_CAPTURE_TURN_MS + 1), false);
    assert.equal(inventory.snapshot.captures.length, 1);
    assert.equal(battle.choose(HEAVY, BATTLE_CAPTURE_TURN_MS), false);
  }
});
test("potions heal on impact, cap recovery at max HP and decrement their shared stack", () => {
  for (const [id, heal] of [["small-potion", 20], ["potion", 50], ["full-potion", 150]]) {
    const inventory2 = new Inventory();
    const battle2 = failedThrows(inventory2);
    const potion = { kind: "item", id };
    const quantity = stock(inventory2, id);
    assert.equal(battle2.choose(potion, 0), false);
    assert.equal(stock(inventory2, id), quantity);
    let now2 = 0;
    for (let i = 0; i < 5; i++) now2 = play(battle2, BASIC, now2);
    assert.equal(battle2.snapshot.hp.player, 4);
    assert.ok(battle2.choose(potion, now2));
    assert.equal(stock(inventory2, id), quantity - 1);
    assert.equal(battle2.snapshot.hp.player, 4);
    assert.ok(battle2.advance(now2 + BATTLE_IMPACT_MS));
    assert.equal(battle2.snapshot.hp.player - 4, Math.min(heal, BATTLE_HP.player - 4));
  }
  const inventory = new Inventory();
  const battle = startBattle(inventory, () => 0);
  const now = play(battle, TACKLE, 0);
  assert.equal(battle.snapshot.hp.player, 52);
  assert.ok(battle.choose({ kind: "item", id: "small-potion" }, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hp.player, BATTLE_HP.player);
});
test("A89 Super HP Potion restores exactly 150 when more HP is missing", () => {
  const potion = { kind: "item", id: "full-potion" };
  const definition = BATTLE_POTIONS[potion.id];
  assert.deepEqual(Object.values(BATTLE_POTIONS).map(({ name }) => name), ["\u5C0F\u578B\u4F53\u529B\u836F\u5242", "\u4F53\u529B\u836F\u5242", "\u8D85\u7EA7\u4F53\u529B\u836F\u5242"]);
  assert.match(definition.description, /恢复 150 点体力/);
  assert.equal(INVENTORY_ITEMS[potion.id], definition);
  const inventory = new Inventory();
  const lead = inventory.lead;
  const battle = new WildBattle(inventory, { ...lead, abilities: { ...lead.abilities, \u4F53\u529B: lead.hp + 200 } }, { ...beier, id: "wild-0" });
  const hpBefore = battle.snapshot.hp.player;
  const quantity = stock(inventory, potion.id);
  assert.ok(battle.choose(potion, 0));
  assert.ok(battle.advance(BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hp.player - hpBefore, 150);
  assert.equal(stock(inventory, potion.id), quantity - 1);
});
test("victory, defeat and fleeing all stop subsequent commands", () => {
  const victor = startBattle(new Inventory(), () => 0);
  let now = 0;
  for (let i = 0; i < 2; i++) now = play(victor, HEAVY, now);
  assert.equal(victor.snapshot.outcome, "victory");
  assert.equal(victor.snapshot.hp.enemy, 0);
  assert.equal(victor.choose(BASIC, now), false);
  assert.equal(victor.advance(now + BATTLE_TURN_MS), false);
  const defeated = failedThrows(new Inventory());
  now = 0;
  for (let i = 0; i < 6; i++) now = play(defeated, BASIC, now);
  assert.equal(defeated.snapshot.outcome, "defeat");
  assert.equal(defeated.snapshot.hp.player, 0);
  assert.equal(defeated.choose({ kind: "flee" }, now), false);
  const fled = startBattle(new Inventory());
  assert.ok(fled.choose({ kind: "flee" }, 0));
  assert.equal(fled.snapshot.outcome, "fled");
  assert.deepEqual(fled.snapshot.hp, BATTLE_HP);
  assert.equal(fled.choose(HEAVY, 0), false);
});
test("flame charges share contact timing and settle discrete burn ticks after the actual impact frame", () => {
  const wheel = FIRE_SKILL_TIMING["flame-wheel"];
  const blaze = FIRE_SKILL_TIMING["blazing-charge"];
  assert.deepEqual(PET_SPECIES.yanhuohou.skills.map(({ power }) => power), [40, 125, 32, 95]);
  assert.equal(wheel.windupMs, blaze.windupMs);
  assert.equal(wheel.impactMs, blaze.impactMs);
  assert.ok(blaze.hitStopMs > wheel.hitStopMs);
  const battle = startBattle(new Inventory(), () => 0);
  assert.ok(battle.choose(WHEEL, 0));
  const contact = wheel.impactMs + 28;
  assert.ok(battle.advance(contact));
  assert.equal(battle.animation.impactAt, contact);
  assert.equal(battle.snapshot.hit?.damage, 24);
  assert.equal(battle.advance(contact + BURN_TICKS_MS[0] - 1), false);
  assert.ok(battle.advance(contact + BURN_TICKS_MS[0]));
  assert.deepEqual(battle.snapshot.hit, { target: "enemy", at: contact + BURN_TICKS_MS[0], damage: 2, kind: "burn" });
  assert.ok(battle.advance(contact + BURN_TICKS_MS[1]));
  assert.equal(battle.snapshot.hp.enemy, 9);
  assert.equal(battle.animation.impactAt, contact);
  assert.equal(battle.snapshot.log.filter((line) => line.includes("\u707C\u70E7")).length, 2);
});
test("a delayed lethal burn keeps the departure window and cannot apply damage twice", () => {
  const battle = startBattle(new Inventory(), () => 0);
  let now = play(battle, SPARK, 0);
  assert.ok(battle.choose(WHEEL, now));
  const { impactMs, afterImpactMs } = FIRE_SKILL_TIMING["flame-wheel"];
  now += impactMs;
  assert.ok(battle.advance(now));
  assert.equal(battle.snapshot.hp.enemy, 3);
  now += afterImpactMs + 100;
  assert.ok(battle.advance(now));
  assert.equal(battle.snapshot.hit?.damage, 3, "both overdue ticks settle together, capped to remaining HP");
  assert.equal(battle.animation.knockoutAt, now);
  assert.equal(battle.advance(now + FIRE_DEPARTURE_MS - 1), false);
  assert.ok(battle.advance(now + FIRE_DEPARTURE_MS));
  assert.equal(battle.snapshot.outcome, "victory");
});
test("A90 the selected individual supplies the battle skills and keeps its own HP and PP", () => {
  const inventory = new Inventory();
  const id = inventory.snapshot.pets[1].id;
  assert.ok(inventory.equipPet(id));
  assert.ok(inventory.renamePet(id, "\u6F6E\u8D1D"));
  const battle = startBattle(inventory, () => 0);
  assert.equal(battle.snapshot.maxHp.player, PET_SPECIES.beier.abilities.\u4F53\u529B);
  const now = play(battle, { kind: "skill", slot: 1 }, 0);
  assert.match(battle.snapshot.log[1], /潮贝使用缩壳/);
  assert.equal(battle.snapshot.hp.player, 31);
  assert.ok(battle.choose({ kind: "flee" }, now));
  const next = startBattle(inventory, () => 0, "wild-1");
  assert.equal(next.snapshot.hp.player, 31);
  assert.equal(next.snapshot.pp[1], 29);
  assert.equal(inventory.snapshot.pets[0].hp, BATTLE_HP.player);
});
