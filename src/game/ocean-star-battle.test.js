// src/game/ocean-star-battle.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

// src/game/inventory.ts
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
    role: "\u91CE\u751F\u7CBE\u7075",
    habitat: "\u73CA\u745A\u6D45\u6EE9",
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
var INVENTORY_ITEMS = {
  potion: { name: "\u4F53\u529B\u836F\u5242", description: "\u4E3A\u7CBE\u7075\u8865\u5145\u4F53\u529B\u7684\u4FBF\u643A\u836F\u5242\u3002", source: "\u8D5B\u5C14\u53F7 \xB7 \u63A2\u7D22\u8865\u7ED9" },
  chip: { name: "\u7ECF\u9A8C\u82AF\u7247", description: "\u50A8\u5B58\u8BAD\u7EC3\u7ECF\u9A8C\u7684\u6676\u7247\uFF0C\u53EF\u7528\u4E8E\u7CBE\u7075\u57F9\u517B\u3002", source: "\u8D5B\u5C14\u53F7 \xB7 \u8BAD\u7EC3\u8865\u7ED9" }
};
var SCAN_SITES = {
  "coral-forest": { name: "\u73CA\u745A\u6797", description: "\u5C42\u53E0\u7684\u73CA\u745A\u679D\u4E3A\u6D45\u6D77\u9C7C\u7FA4\u63D0\u4F9B\u85CF\u8EAB\u5904\u3002" },
  "sand-flat": { name: "\u6C99\u539F", description: "\u6D0B\u6D41\u5728\u7EC6\u6C99\u4E0A\u7559\u4E0B\u7F13\u6162\u53D8\u52A8\u7684\u7EB9\u8DEF\u3002" },
  "crystal-cave": { name: "\u6D77\u5E95\u6D1E\u7A74", description: "\u5CA9\u58C1\u95F4\u7684\u6676\u7C07\u5728\u6D77\u6C34\u4E2D\u6298\u5C04\u5FAE\u5149\u3002" }
};
var INVENTORY_STORAGE_KEY = "oceanstar.inventory.v2";
var LEGACY_STORAGE_KEY = "oceanstar.inventory.v1";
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
function restoreInventory(raw, fromLegacySave) {
  const saved = JSON.parse(raw);
  if (!saved || !Array.isArray(saved.pets) || !Array.isArray(saved.items) || !Array.isArray(saved.scans)) return;
  const pets = [...new Map(saved.pets.filter(isOwnedPet).map((pet) => [pet.id, pet])).values()];
  if (fromLegacySave && !pets.some(({ id }) => id === "beier")) pets.push(starterPet("beier"));
  const items = [...new Map(saved.items.filter(isStack).map((item) => [item.id, item])).values()];
  const scans = [...new Set(saved.scans.filter((id) => Object.hasOwn(SCAN_SITES, id)))];
  const captures = Array.isArray(saved.captures) ? [...new Map(saved.captures.filter(isCapture).map((capture) => [capture.encounterId, capture])).values()] : [];
  return {
    pets,
    items,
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
    let raw;
    try {
      raw = storage?.getItem(INVENTORY_STORAGE_KEY);
      const saved = raw || storage?.getItem(LEGACY_STORAGE_KEY);
      if (saved) restored = restoreInventory(saved, !raw);
    } catch {
    }
    this.state = restored ?? starterInventory();
    if (!raw || !restored) this.persist();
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

// src/game/ocean-star-battle.ts
var PLAYER = PET_SPECIES.yanhuohou;
var ENEMY = PET_SPECIES.beier;
var SIDES = { player: PLAYER, beier: ENEMY };
var BATTLE_HP = { player: PLAYER.abilities.\u4F53\u529B, beier: ENEMY.abilities.\u4F53\u529B };
var BATTLE_TURN_MS = 760;
var BATTLE_IMPACT_MS = 245;
var BATTLE_PUSH_MS = 900;
var BATTLE_INTRO_MS = 1280;
var BATTLE_CAPTURE_FRACTION = 0.3;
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
var BeierBattle = class {
  hp = { ...BATTLE_HP };
  pp = {
    player: PLAYER.skills.map(({ pp }) => Number(pp)),
    beier: ENEMY.skills.map(({ pp }) => Number(pp))
  };
  log = ["\u91CE\u751F\u8D1D\u5C14\u51FA\u73B0\u4E86\uFF01"];
  round = 1;
  action = null;
  hit = null;
  pendingLog = null;
  outcome = null;
  focused = false;
  guarded = false;
  playerLevel;
  inventory;
  random;
  constructor(inventory, random = Math.random) {
    this.inventory = inventory;
    this.random = random;
    this.playerLevel = inventory.snapshot.pets.find(({ id }) => id === "yanhuohou")?.level ?? PLAYER.starter.level;
  }
  get potions() {
    return this.inventory.snapshot.items.find(({ id }) => id === "potion")?.quantity ?? 0;
  }
  get canChoose() {
    return !this.action && !this.outcome;
  }
  get canCapture() {
    return this.canChoose && this.hp.beier > 0 && this.hp.beier <= BATTLE_HP.beier * BATTLE_CAPTURE_FRACTION;
  }
  get canUseItem() {
    return this.canChoose && this.hp.player < BATTLE_HP.player && this.potions > 0;
  }
  get animation() {
    return { action: this.action, hit: this.hit };
  }
  get snapshot() {
    return {
      hp: { ...this.hp },
      round: this.round,
      pp: [...this.pp.player],
      log: [...this.log],
      potions: this.potions,
      canChoose: this.canChoose,
      canCapture: this.canCapture,
      canUseItem: this.canUseItem,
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
        return true;
      case "capture":
        if (!this.canCapture) return false;
        break;
      case "item":
        if (!this.canUseItem || !this.inventory.removeItem("potion")) return false;
        break;
      case "skill":
        if (!(this.pp.player[command.slot] > 0)) return false;
        break;
    }
    this.start("player", command, now);
    return true;
  }
  advance(now) {
    const action = this.action;
    if (!action) return false;
    const elapsed = now - action.startedAt;
    if (this.pendingLog === null && elapsed >= BATTLE_IMPACT_MS) {
      this.impact(action, now);
      return true;
    }
    if (this.pendingLog === null || elapsed < BATTLE_TURN_MS) return false;
    this.log.push(this.pendingLog);
    this.action = this.hit = this.pendingLog = null;
    if (action.command.kind === "capture") {
      this.outcome = "captured";
    } else if (this.hp.beier === 0) {
      this.outcome = "victory";
    } else if (this.hp.player === 0) {
      this.outcome = "defeat";
    } else if (action.actor === "player") {
      const available = this.pp.beier.flatMap((pp, slot2) => pp > 0 ? [slot2] : []);
      const slot = available[Math.floor(this.random() * available.length)];
      this.start("beier", slot === void 0 ? { kind: "attack" } : { kind: "skill", slot }, now);
    } else {
      this.round++;
    }
    return true;
  }
  start(actor, command, now) {
    let name;
    switch (command.kind) {
      case "skill":
        this.pp[actor][command.slot]--;
        name = SIDES[actor].skills[command.slot].name;
        break;
      case "item":
        name = INVENTORY_ITEMS.potion.name;
        break;
      case "capture":
        name = "\u6355\u6349";
        break;
      default:
        name = "\u666E\u901A\u653B\u51FB";
    }
    this.action = { actor, command, name, startedAt: now };
  }
  impact({ actor, command, name }, now) {
    const actorName = SIDES[actor].name;
    if (command.kind === "item") {
      const restored = Math.min(20, BATTLE_HP.player - this.hp.player);
      this.hp.player += restored;
      this.pendingLog = `\u4F7F\u7528${name}\uFF0C${actorName}\u6062\u590D ${restored} HP\u3002`;
      return;
    }
    if (command.kind === "capture") {
      this.pendingLog = "\u6210\u529F\u6355\u6349\u8D1D\u5C14\uFF01";
      return;
    }
    const power = command.kind === "skill" ? SIDES[actor].skills[command.slot].power : 32;
    if (power === null) {
      if (actor === "player") this.focused = true;
      else this.guarded = true;
      this.pendingLog = actor === "player" ? `${actorName}\u4F7F\u7528${name}\uFF0C\u4E0B\u6B21\u653B\u51FB\u5FC5\u5B9A\u66B4\u51FB\u3002` : `${actorName}\u4F7F\u7528${name}\uFF0C\u4E0B\u6B21\u53D7\u51FB\u4F24\u5BB3\u51CF\u534A\u3002`;
      return;
    }
    const target = actor === "player" ? "beier" : "player";
    const critical = actor === "player" && this.focused;
    const guard = target === "beier" && this.guarded;
    if (actor === "player") this.focused = this.guarded = false;
    const damage = Math.min(this.hp[target], Math.max(1, Math.round(
      power * (actor === "player" ? 0.25 : 0.3) * (critical ? 1.5 : 1) * (guard ? 0.5 : 1)
    )));
    this.hp[target] -= damage;
    this.hit = { target, damage, critical, at: now };
    this.pendingLog = `${actorName}\u4F7F\u7528${name}\uFF0C${critical ? "\u66B4\u51FB " : ""}${damage} \u4F24\u5BB3\u3002`;
  }
};

// src/game/ocean-star-battle.test.ts
var HEAVY = { kind: "skill", slot: 1 };
var FOCUS = { kind: "skill", slot: 2 };
function play(battle, command, now) {
  assert.ok(battle.choose(command, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.ok(battle.advance(now + BATTLE_TURN_MS));
  if (battle.snapshot.action?.actor === "beier") {
    assert.ok(battle.advance(now + BATTLE_TURN_MS + BATTLE_IMPACT_MS));
    assert.ok(battle.advance(now + 2 * BATTLE_TURN_MS));
  }
  return now + 2 * BATTLE_TURN_MS;
}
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
  const battle = new BeierBattle(new Inventory(), () => 0.55);
  assert.ok(BATTLE_TURN_MS >= 600 && BATTLE_TURN_MS <= 1e3);
  const initial = battle.snapshot;
  assert.ok(battle.choose(HEAVY, 0));
  assert.equal(battle.snapshot.pp[1], initial.pp[1] - 1);
  assert.equal(battle.choose(HEAVY, 0), false);
  assert.equal(battle.advance(BATTLE_IMPACT_MS - 1), false);
  assert.deepEqual(battle.snapshot.hp, BATTLE_HP);
  assert.ok(battle.advance(BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hit?.damage, 15);
  assert.equal(battle.snapshot.hp.beier, BATTLE_HP.beier - 15);
  assert.deepEqual(battle.snapshot.log, initial.log);
  assert.ok(battle.advance(BATTLE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1), /烈焰冲撞.*15/);
  assert.equal(Boolean(battle.snapshot.hit), false);
  assert.equal(battle.snapshot.action?.name, PET_SPECIES.beier.skills[2].name);
  assert.ok(battle.advance(BATTLE_TURN_MS + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hit?.target, "player");
  assert.ok(battle.snapshot.hp.player < BATTLE_HP.player);
  assert.ok(battle.advance(2 * BATTLE_TURN_MS));
  assert.ok(battle.snapshot.canChoose);
  assert.equal(battle.snapshot.round, 2);
});
test("capture is enabled only on the player turn at positive HP of 30 percent or lower", () => {
  const battle = new BeierBattle(new Inventory(), () => 0);
  assert.equal(battle.choose({ kind: "capture" }, 0), false);
  let now = play(battle, HEAVY, 0);
  assert.equal(battle.snapshot.canCapture, false);
  assert.ok(battle.choose(HEAVY, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.ok(battle.snapshot.hp.beier <= BATTLE_HP.beier * BATTLE_CAPTURE_FRACTION);
  assert.equal(battle.snapshot.canCapture, false);
  assert.ok(battle.advance(now + BATTLE_TURN_MS));
  assert.ok(battle.advance(now + BATTLE_TURN_MS + BATTLE_IMPACT_MS));
  now += 2 * BATTLE_TURN_MS;
  assert.ok(battle.advance(now));
  assert.ok(battle.snapshot.canCapture);
  play(battle, { kind: "capture" }, now);
  assert.equal(battle.snapshot.outcome, "captured");
  assert.equal(battle.snapshot.canCapture, false);
});
test("healing consumes one potion and guard and focus affect the following strike", () => {
  const inventory = new Inventory();
  let random = 0;
  const battle = new BeierBattle(inventory, () => random);
  assert.equal(battle.choose({ kind: "item" }, 0), false);
  let now = play(battle, FOCUS, 0);
  assert.equal(battle.snapshot.potions, 3);
  random = 0.3;
  now = play(battle, { kind: "item" }, now);
  assert.equal(battle.snapshot.potions, 2);
  assert.equal(inventory.snapshot.items.find(({ id }) => id === "potion")?.quantity, 2);
  assert.equal(battle.snapshot.hp.player, BATTLE_HP.player);
  assert.ok(battle.choose(HEAVY, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.ok(battle.snapshot.hit?.critical);
  assert.equal(battle.snapshot.hit?.damage, 11);
});
test("victory, defeat and fleeing all stop subsequent commands", () => {
  const victor = new BeierBattle(new Inventory(), () => 0);
  let now = 0;
  for (let i = 0; i < 3; i++) now = play(victor, HEAVY, now);
  assert.equal(victor.snapshot.outcome, "victory");
  assert.equal(victor.snapshot.hp.beier, 0);
  assert.equal(victor.choose({ kind: "capture" }, now), false);
  assert.equal(victor.advance(now + BATTLE_TURN_MS), false);
  const defeated = new BeierBattle(new Inventory(), () => 0);
  now = 0;
  for (let i = 0; i < 6; i++) now = play(defeated, FOCUS, now);
  assert.equal(defeated.snapshot.outcome, "defeat");
  assert.equal(defeated.snapshot.hp.player, 0);
  assert.equal(defeated.choose({ kind: "flee" }, now), false);
  const fled = new BeierBattle(new Inventory());
  assert.ok(fled.choose({ kind: "flee" }, 0));
  assert.equal(fled.snapshot.outcome, "fled");
  assert.deepEqual(fled.snapshot.hp, BATTLE_HP);
});
