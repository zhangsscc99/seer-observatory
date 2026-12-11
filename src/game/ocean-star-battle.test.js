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

// src/game/ocean-star-battle.ts
var BATTLE_HP = { seer: 54, beier: PET_SPECIES.beier.abilities.\u4F53\u529B };
var BATTLE_TURN_MS = 760;
var BATTLE_PUSH_MS = 900;
var BATTLE_INTRO_MS = 1280;
function smoothstep(progress) {
  const t = Math.min(1, Math.max(0, progress));
  return t * t * (3 - 2 * t);
}
function battleIntro(elapsed) {
  const push = 1 - (1 - Math.min(1, Math.max(0, elapsed / BATTLE_PUSH_MS))) ** 3;
  const lens = smoothstep(elapsed / 175) * (1 - smoothstep((elapsed - 620) / (BATTLE_INTRO_MS - 620)));
  const flash = smoothstep((elapsed - 150) / 120) * (1 - smoothstep((elapsed - 290) / 340));
  return {
    push,
    pair: smoothstep((elapsed - BATTLE_PUSH_MS) / (BATTLE_INTRO_MS - BATTLE_PUSH_MS)),
    otherOpacity: 1 - smoothstep(elapsed / 470),
    distortion: 1 + 0.064 * lens,
    vignette: 0.48 * lens,
    flash: 0.62 * flash,
    shockRadius: 0.05 + Math.max(0, elapsed - 165) * 11e-4,
    shake: 9e-3 * flash * Math.sin(elapsed * 0.077)
  };
}
var BeierBattle = class {
  constructor(random = Math.random) {
    this.random = random;
  }
  hp = { ...BATTLE_HP };
  turn = 1;
  phase = "command";
  hit = null;
  outcome = null;
  nextAt = 0;
  skillReadyOn = 1;
  get snapshot() {
    return {
      hp: { ...this.hp },
      round: this.turn,
      canChoose: this.phase === "command",
      canUseSkill: this.turn >= this.skillReadyOn,
      hit: this.hit,
      outcome: this.outcome
    };
  }
  choose(command, now) {
    if (this.phase !== "command" || command === "skill" && this.turn < this.skillReadyOn) return false;
    if (command === "flee") {
      this.finish("fled");
      return true;
    }
    const skill = command === "skill";
    if (skill) this.skillReadyOn = this.turn + 2;
    this.strike("beier", skill ? "\u80FD\u91CF\u8109\u51B2" : "\u653B\u51FB", skill ? 15 : 8, skill, now);
    this.phase = this.hp.beier > 0 ? "counter" : "resolve";
    return true;
  }
  advance(now) {
    if (now < this.nextAt) return false;
    switch (this.phase) {
      case "counter": {
        const skill = this.random() < 0.45;
        const action = PET_SPECIES.beier.skills[skill ? 0 : 2].name;
        this.strike("seer", action, skill ? 15 : 9, skill, now);
        this.phase = this.hp.seer > 0 ? "next" : "resolve";
        break;
      }
      case "next":
        this.turn++;
        this.phase = "command";
        break;
      case "resolve":
        this.finish(this.hp.beier === 0 ? "victory" : "defeat");
        break;
      default:
        return false;
    }
    return true;
  }
  strike(target, action, power, skill, now) {
    const damage = Math.min(power, this.hp[target]);
    this.hp[target] -= damage;
    this.hit = { target, action, damage, skill, at: now };
    this.nextAt = now + BATTLE_TURN_MS;
  }
  finish(outcome) {
    this.outcome = outcome;
    this.phase = "finished";
  }
};

// src/game/ocean-star-battle.test.ts
test("the eased push and side transition meet the intro budget and finish with neutral optics", () => {
  assert.ok(BATTLE_PUSH_MS >= 800 && BATTLE_PUSH_MS <= 1200);
  assert.ok(BATTLE_INTRO_MS > BATTLE_PUSH_MS && BATTLE_INTRO_MS <= 1400);
  assert.equal(battleIntro(0).push, 0);
  assert.ok(battleIntro(BATTLE_PUSH_MS / 2).push > 0.7);
  assert.equal(battleIntro(BATTLE_PUSH_MS).push, 1);
  assert.equal(battleIntro(BATTLE_PUSH_MS).pair, 0);
  const impact = battleIntro(270);
  assert.ok(impact.distortion >= 1.03 && impact.distortion <= 1.08);
  assert.ok(impact.flash > 0.5 && impact.vignette > 0.2 && Math.abs(impact.shake) > 1e-3);
  assert.ok(impact.otherOpacity > 0 && impact.otherOpacity < 1);
  const end = battleIntro(BATTLE_INTRO_MS);
  assert.equal(end.pair, 1);
  assert.equal(end.otherOpacity, 0);
  assert.equal(end.distortion, 1);
  assert.equal(end.vignette, 0);
  assert.equal(end.flash, 0);
});
test("commands spend a turn, counterattacks are spaced, and skills cool down for one turn", () => {
  assert.ok(BATTLE_TURN_MS >= 600 && BATTLE_TURN_MS <= 1e3);
  const battle = new BeierBattle(() => 0.9);
  assert.equal(battle.choose("skill", 100), true);
  assert.equal(battle.snapshot.hp.beier, BATTLE_HP.beier - 15);
  assert.deepEqual(battle.snapshot.hit, { target: "beier", action: "\u80FD\u91CF\u8109\u51B2", damage: 15, at: 100, skill: true });
  assert.equal(battle.choose("attack", 101), false);
  assert.equal(battle.advance(100 + BATTLE_TURN_MS - 1), false);
  assert.equal(battle.advance(100 + BATTLE_TURN_MS), true);
  assert.equal(battle.snapshot.hit?.target, "seer");
  assert.equal(battle.snapshot.hit?.action, "\u51B2\u649E");
  assert.equal(battle.snapshot.hp.seer, BATTLE_HP.seer - 9);
  assert.equal(battle.advance(100 + BATTLE_TURN_MS * 2), true);
  assert.equal(battle.snapshot.round, 2);
  assert.equal(battle.choose("skill", 1700), false);
  assert.equal(battle.choose("attack", 1700), true);
  battle.advance(1700 + BATTLE_TURN_MS);
  battle.advance(1700 + BATTLE_TURN_MS * 2);
  assert.equal(battle.snapshot.canUseSkill, true);
});
test("the finishing blow has a damage beat and prevents another enemy action", () => {
  const battle = new BeierBattle(() => 0.1);
  let now = 0;
  for (const command of ["skill", "attack", "skill"]) {
    assert.equal(battle.choose(command, now), true);
    now += BATTLE_TURN_MS;
    if (battle.snapshot.hp.beier) {
      assert.equal(battle.advance(now), true);
      assert.equal(battle.snapshot.hit?.action, "\u6C34\u67AA");
      now += BATTLE_TURN_MS;
      battle.advance(now);
    }
  }
  assert.equal(battle.snapshot.hp.beier, 0);
  assert.equal(battle.snapshot.hit?.damage, BATTLE_HP.beier - 23);
  assert.equal(battle.snapshot.outcome, null);
  assert.equal(battle.advance(now - 1), false);
  assert.equal(battle.advance(now), true);
  assert.equal(battle.snapshot.outcome, "victory");
  assert.equal(battle.advance(now + BATTLE_TURN_MS), false);
  assert.equal(battle.choose("flee", now), false);
});
test("an immediate flee and a knockout both end the encounter without victory", () => {
  const fled = new BeierBattle();
  assert.equal(fled.choose("flee", 0), true);
  assert.equal(fled.snapshot.outcome, "fled");
  assert.equal(fled.snapshot.hit, null);
  assert.deepEqual(fled.snapshot.hp, BATTLE_HP);
  const lost = new BeierBattle(() => 0.1);
  let now = 0;
  for (let i = 0; i < 4; i++) {
    assert.equal(lost.choose("attack", now), true);
    now += BATTLE_TURN_MS;
    lost.advance(now);
    now += BATTLE_TURN_MS;
    lost.advance(now);
  }
  assert.equal(lost.snapshot.hp.seer, 0);
  assert.equal(lost.snapshot.hit?.damage, 9);
  assert.equal(lost.snapshot.outcome, "defeat");
  assert.equal(lost.snapshot.canChoose, false);
});
