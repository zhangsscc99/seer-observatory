import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BATTLE_CAPTURE_IMPACT_MS, BATTLE_CAPTURE_TURN_MS, BATTLE_IMPACT_MS, BATTLE_INTRO_MS,
  BATTLE_PUSH_MS, BATTLE_TURN_MS, BURN_TICKS_MS, FIRE_DEPARTURE_MS, FIRE_SKILL_TIMING,
  WildBattle, battleIntro, captureRate, type BattleCommand,
} from './ocean-star-battle.ts';
import { BATTLE_POTIONS, CAPSULES, INVENTORY_ITEMS, Inventory, PET_SPECIES, petAbilitiesAtLevel, type CapsuleId, type InventoryItemId } from './inventory.ts';

const HEAVY = { kind: 'skill', slot: 1 } as const;
const WHEEL = { kind: 'skill', slot: 3 } as const;
const SPARK = { kind: 'skill', slot: 0 } as const;
const TACKLE = { kind: 'skill', slot: 2 } as const;
const BATTLE_HP = { player: PET_SPECIES.yanhuohou.abilities.体力, enemy: PET_SPECIES.beier.abilities.体力 };
const beier = { species: 'beier', level: PET_SPECIES.beier.wildLevels[0] } as const;
const BASIC = { kind: 'capture', id: 'basic-capsule' } as const;

function stock(inventory: Inventory, id: InventoryItemId): number {
  const { items, battleItems } = inventory.snapshot;
  return [...items, ...battleItems].find((stack) => stack.id === id)?.quantity ?? 0;
}

function startBattle(inventory: Inventory, random = Math.random, encounterId = 'wild-0'): WildBattle {
  return new WildBattle(inventory, inventory.lead!, { ...beier, id: encounterId }, random);
}

function failedThrows(inventory: Inventory): WildBattle {
  let failureRoll = true;
  return startBattle(inventory, () => {
    const roll = failureRoll ? 0.99 : 0;
    failureRoll = !failureRoll;
    return roll;
  });
}

function play(battle: WildBattle, command: BattleCommand, now: number): number {
  assert.ok(battle.choose(command, now));
  const capture = command.kind === 'capture';
  const effect = battle.animation.action?.effect;
  const timing = effect && FIRE_SKILL_TIMING[effect];
  const strikeAt = now + (timing?.impactMs ?? (capture ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_IMPACT_MS));
  const nextTurn = timing ? strikeAt + timing.afterImpactMs : now + (capture ? BATTLE_CAPTURE_TURN_MS : BATTLE_TURN_MS);
  assert.ok(battle.advance(strikeAt));
  if (effect === 'flame-wheel' || effect === 'blazing-charge') {
    for (const tick of BURN_TICKS_MS) {
      if (battle.snapshot.hp.enemy > 0) assert.ok(battle.advance(strikeAt + tick));
    }
  }
  assert.ok(battle.advance(nextTurn));
  if (battle.snapshot.action?.actor === 'enemy') {
    assert.ok(battle.advance(nextTurn + BATTLE_IMPACT_MS));
    assert.ok(battle.advance(nextTurn + BATTLE_TURN_MS));
  }
  return nextTurn + BATTLE_TURN_MS;
}

test('A115 Liyayu uses species HP, skills and PP and joins the roster with each capsule tier', () => {
  const species = 'liyayu';
  const definition = PET_SPECIES[species];
  const level = definition.wildLevels[1];
  const abilities = petAbilitiesAtLevel(species, level);
  const skills = definition.skills;
  assert.equal(definition.element, '水系');
  assert.ok(skills.length === 4 && skills.every(({ power, pp }) => power >= 30 && power <= 60 && pp > 0));

  for (const capsule of Object.keys(CAPSULES) as CapsuleId[]) {
    const inventory = new Inventory();
    const teamSize = inventory.snapshot.pets.length;
    const encounter = { id: 'deep:shelf:liyayu', species, level } as const;
    const rolls = [0.99, 0, 0.6, 0.5];
    const battle = new WildBattle(inventory, inventory.lead!, encounter, () => rolls.shift() ?? 0);
    assert.deepEqual(battle.snapshot.enemy, { ...encounter, name: definition.name, abilities, skills });
    assert.equal(battle.snapshot.hp.enemy, abilities.体力);
    assert.deepEqual(battle.snapshot.enemyPp, skills.map(({ pp }) => pp));
    assert.match(battle.snapshot.log[0], /野生利牙鱼/);
    const now = play(battle, TACKLE, 0);
    assert.equal(battle.snapshot.hp.enemy, abilities.体力 - 8);
    assert.equal(battle.snapshot.hp.player, BATTLE_HP.player - Math.round(skills[3].power * 0.30));
    assert.equal(battle.snapshot.enemyPp[3], skills[3].pp - 1);
    assert.match(battle.snapshot.log.at(-1)!, new RegExp(`利牙鱼使用${skills[3].name}`));

    const before = stock(inventory, capsule);
    play(battle, { kind: 'capture', id: capsule }, now);
    assert.equal(battle.snapshot.outcome, 'captured');
    assert.equal(stock(inventory, capsule), before - 1);
    assert.equal(inventory.snapshot.pets.length, teamSize + 1);
    const pet = inventory.snapshot.pets.at(-1)!;
    assert.equal(pet.id, battle.snapshot.capturedId);
    assert.equal(pet.species, species);
    assert.ok(Math.abs(pet.level - level) <= 1 && pet.temperament && pet.capture!.capturedAt > 0);
    assert.deepEqual(pet.skills, skills);
    assert.equal(pet.capture!.capsule, capsule);
    assert.deepEqual(inventory.snapshot.captures, [{ pet: species, encounterId: encounter.id, outcome: 'captured', individualId: pet.id }]);
  }
});

test('the intro eases in place from the original view to a two-shot and clears the lens', () => {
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

test('PP is spent on selection, HP changes at impact and the log precedes the counterturn', () => {
  const battle = startBattle(new Inventory(), () => 0.55);
  assert.ok(BATTLE_TURN_MS >= 600 && BATTLE_TURN_MS <= 1000);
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
  assert.match(battle.snapshot.log.at(-1)!, /火花.*10/);
  assert.equal(Boolean(battle.snapshot.hit), false);
  assert.equal(battle.snapshot.action?.name, PET_SPECIES.beier.skills[2].name);
  assert.ok(battle.advance(end + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hit?.target, 'player');
  assert.ok(battle.snapshot.hp.player < BATTLE_HP.player);
  assert.ok(battle.advance(end + BATTLE_TURN_MS));
  assert.ok(battle.snapshot.canChoose);
  assert.equal(battle.snapshot.round, 2);
});

test('Tackle hits like the old basic attack and does not buff the next move', () => {
  const battle = startBattle(new Inventory(), () => 0);
  assert.equal(PET_SPECIES.yanhuohou.skills.length, 4);
  assert.deepEqual(PET_SPECIES.yanhuohou.skills.map(({ name }) => name), ['火花', '烈焰冲撞', '撞击', '火焰车']);
  assert.ok(battle.choose(TACKLE, 0));
  assert.equal(battle.snapshot.pp[2], 19);
  assert.ok(battle.advance(BATTLE_IMPACT_MS));
  assert.deepEqual(battle.snapshot.hit, { target: 'enemy', damage: 8, at: BATTLE_IMPACT_MS });
  assert.equal(battle.snapshot.hp.enemy, 29);
  assert.ok(battle.advance(BATTLE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1)!, /撞击.*8 伤害/);
  assert.ok(battle.advance(BATTLE_TURN_MS + BATTLE_IMPACT_MS));
  assert.ok(battle.advance(2 * BATTLE_TURN_MS));
  assert.ok(battle.choose(HEAVY, 2 * BATTLE_TURN_MS));
  assert.ok(battle.advance(2 * BATTLE_TURN_MS + FIRE_SKILL_TIMING['blazing-charge'].impactMs));
  assert.equal(battle.snapshot.hit?.damage, 29);
});

test('Beier can still guard against the next strike', () => {
  const battle = startBattle(new Inventory(), () => 0.30);
  const now = play(battle, TACKLE, 0);
  assert.match(battle.snapshot.log.at(-1)!, /缩壳/);
  assert.ok(battle.choose(HEAVY, now));
  assert.ok(battle.advance(now + FIRE_SKILL_TIMING['blazing-charge'].impactMs));
  assert.equal(battle.snapshot.hit?.damage, 16);
});

test('HP and capsule rarity affect the capture rate, while the ultimate tier is guaranteed', () => {
  const fractions = [1, 0.7001, 0.70, 0.40, 0.3999, 0.15, 0.1499, 1 / BATTLE_HP.enemy];
  assert.deepEqual(Object.values(CAPSULES).map(({ name }) => name), ['普通胶囊', '中级胶囊', '高级胶囊', '超级精灵胶囊', '无敌胶囊']);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, 'basic-capsule')), [15, 15, 35, 35, 60, 60, 85, 85]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, 'advanced-capsule')), [25, 25, 45, 45, 70, 70, 95, 95]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, 'high-capsule')), [30, 30, 50, 50, 75, 75, 97, 97]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, 'super-capsule')), [45, 45, 65, 65, 90, 90, 99, 99]);
  assert.ok(fractions.every((hp) => captureRate(hp, 'ultimate-capsule') === 100));
});

test('a failed throw at full HP spends only the chosen capsule and gives Beier the next turn', () => {
  const inventory = new Inventory();
  const battle = startBattle(inventory, () => 0.15);
  const count = stock(inventory, BASIC.id);
  assert.ok(battle.choose(BASIC, 0));
  assert.equal(stock(inventory, BASIC.id), count - 1);
  assert.equal(stock(inventory, 'advanced-capsule'), 4);
  assert.equal(battle.choose(BASIC, 0), false);
  assert.equal(battle.advance(BATTLE_CAPTURE_IMPACT_MS - 1), false);
  assert.ok(battle.advance(BATTLE_CAPTURE_IMPACT_MS));
  assert.equal(battle.snapshot.captureResult, 'failure');
  assert.equal(battle.snapshot.hp.enemy, BATTLE_HP.enemy);
  assert.ok(battle.advance(BATTLE_CAPTURE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1)!, /捕捉失败/);
  assert.equal(battle.snapshot.action?.actor, 'enemy');
  assert.equal(battle.snapshot.outcome, null);
  assert.equal(inventory.snapshot.captures.length, 0);
});

test('super and ultimate capsules can catch at full HP and out-of-stock capsules leave the turn available', () => {
  for (const [id, roll] of [['super-capsule', 0.44], ['ultimate-capsule', 0.99]] as const) {
    const inventory = new Inventory();
    const rolls = [roll, 0.99, 0.55];
    const battle = startBattle(inventory, () => rolls.shift() ?? 0);
    assert.ok(inventory.removeItem(BASIC.id, stock(inventory, BASIC.id)));
    assert.equal(battle.choose(BASIC, 0), false);
    assert.equal(battle.snapshot.canChoose, true);

    const count = stock(inventory, id);
    assert.ok(battle.choose({ kind: 'capture', id }, 0));
    assert.ok(battle.advance(BATTLE_CAPTURE_IMPACT_MS));
    assert.equal(battle.snapshot.captureResult, 'success');
    assert.equal(inventory.snapshot.pets.length, 2);
    assert.ok(battle.advance(BATTLE_CAPTURE_TURN_MS));
    assert.equal(stock(inventory, id), count - 1);
    assert.equal(battle.snapshot.outcome, 'captured');
    assert.equal(battle.snapshot.action, null);
    const recruited = inventory.snapshot.pets.at(-1)!;
    assert.equal(inventory.snapshot.pets.length, 3);
    assert.equal(recruited.id, battle.snapshot.capturedId);
    assert.equal(recruited.level, PET_SPECIES.beier.starter.level + 1);
    assert.equal(recruited.capture?.capsule, id);
    assert.equal(battle.advance(BATTLE_CAPTURE_TURN_MS + 1), false);
    assert.equal(inventory.snapshot.captures.length, 1);
    assert.equal(battle.choose(HEAVY, BATTLE_CAPTURE_TURN_MS), false);
  }
});

test('potions heal on impact, cap recovery at max HP and decrement their shared stack', () => {
  for (const [id, heal] of [['small-potion', 20], ['potion', 50], ['full-potion', 150]] as const) {
    const inventory = new Inventory();
    const battle = failedThrows(inventory);
    const potion = { kind: 'item', id } as const;
    const quantity = stock(inventory, id);
    assert.equal(battle.choose(potion, 0), false);
    assert.equal(stock(inventory, id), quantity);
    let now = 0;
    for (let i = 0; i < 5; i++) now = play(battle, BASIC, now);
    assert.equal(battle.snapshot.hp.player, 4);
    assert.ok(battle.choose(potion, now));
    assert.equal(stock(inventory, id), quantity - 1);
    assert.equal(battle.snapshot.hp.player, 4);
    assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
    assert.equal(battle.snapshot.hp.player - 4, Math.min(heal, BATTLE_HP.player - 4));
  }

  const inventory = new Inventory();
  const battle = startBattle(inventory, () => 0);
  const now = play(battle, TACKLE, 0);
  assert.equal(battle.snapshot.hp.player, 52);
  assert.ok(battle.choose({ kind: 'item', id: 'small-potion' }, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hp.player, BATTLE_HP.player);
});

test('A89 Super HP Potion restores exactly 150 when more HP is missing', () => {
  const potion = { kind: 'item', id: 'full-potion' } as const;
  const definition = BATTLE_POTIONS[potion.id];
  assert.deepEqual(Object.values(BATTLE_POTIONS).map(({ name }) => name), ['小型体力药剂', '体力药剂', '超级体力药剂']);
  assert.match(definition.description, /恢复 150 点体力/);
  assert.equal(INVENTORY_ITEMS[potion.id], definition);

  const inventory = new Inventory();
  const lead = inventory.lead!;
  const battle = new WildBattle(inventory, { ...lead, abilities: { ...lead.abilities, 体力: lead.hp + 200 } }, { ...beier, id: 'wild-0' });
  const hpBefore = battle.snapshot.hp.player;
  const quantity = stock(inventory, potion.id);

  assert.ok(battle.choose(potion, 0));
  assert.ok(battle.advance(BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hp.player - hpBefore, 150);
  assert.equal(stock(inventory, potion.id), quantity - 1);
});

test('victory, defeat and fleeing all stop subsequent commands', () => {
  const victor = startBattle(new Inventory(), () => 0);
  let now = 0;
  for (let i = 0; i < 2; i++) now = play(victor, HEAVY, now);
  assert.equal(victor.snapshot.outcome, 'victory');
  assert.equal(victor.snapshot.hp.enemy, 0);
  assert.equal(victor.choose(BASIC, now), false);
  assert.equal(victor.advance(now + BATTLE_TURN_MS), false);

  const defeated = failedThrows(new Inventory());
  now = 0;
  for (let i = 0; i < 6; i++) now = play(defeated, BASIC, now);
  assert.equal(defeated.snapshot.outcome, 'defeat');
  assert.equal(defeated.snapshot.hp.player, 0);
  assert.equal(defeated.choose({ kind: 'flee' }, now), false);

  const fled = startBattle(new Inventory());
  assert.ok(fled.choose({ kind: 'flee' }, 0));
  assert.equal(fled.snapshot.outcome, 'fled');
  assert.deepEqual(fled.snapshot.hp, BATTLE_HP);
  assert.equal(fled.choose(HEAVY, 0), false);
});

test('flame charges share contact timing and settle discrete burn ticks after the actual impact frame', () => {
  const wheel = FIRE_SKILL_TIMING['flame-wheel'];
  const blaze = FIRE_SKILL_TIMING['blazing-charge'];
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
  assert.deepEqual(battle.snapshot.hit, { target: 'enemy', at: contact + BURN_TICKS_MS[0], damage: 2, kind: 'burn' });
  assert.ok(battle.advance(contact + BURN_TICKS_MS[1]));
  assert.equal(battle.snapshot.hp.enemy, 9);
  assert.equal(battle.animation.impactAt, contact);
  assert.equal(battle.snapshot.log.filter((line) => line.includes('灼烧')).length, 2);
});

test('a delayed lethal burn keeps the departure window and cannot apply damage twice', () => {
  const battle = startBattle(new Inventory(), () => 0);
  let now = play(battle, SPARK, 0);
  assert.ok(battle.choose(WHEEL, now));
  const { impactMs, afterImpactMs } = FIRE_SKILL_TIMING['flame-wheel'];
  now += impactMs;
  assert.ok(battle.advance(now));
  assert.equal(battle.snapshot.hp.enemy, 3);
  now += afterImpactMs + 100;
  assert.ok(battle.advance(now));
  assert.equal(battle.snapshot.hit?.damage, 3, 'both overdue ticks settle together, capped to remaining HP');
  assert.equal(battle.animation.knockoutAt, now);
  assert.equal(battle.advance(now + FIRE_DEPARTURE_MS - 1), false);
  assert.ok(battle.advance(now + FIRE_DEPARTURE_MS));
  assert.equal(battle.snapshot.outcome, 'victory');
});

test('A90 the selected individual supplies the battle skills and keeps its own HP and PP', () => {
  const inventory = new Inventory();
  const id = inventory.snapshot.pets[1].id;
  assert.ok(inventory.equipPet(id));
  assert.ok(inventory.renamePet(id, '潮贝'));
  const battle = startBattle(inventory, () => 0);
  assert.equal(battle.snapshot.maxHp.player, PET_SPECIES.beier.abilities.体力);
  const now = play(battle, { kind: 'skill', slot: 1 }, 0);
  assert.match(battle.snapshot.log[1], /潮贝使用缩壳/);
  assert.equal(battle.snapshot.hp.player, 31);
  assert.ok(battle.choose({ kind: 'flee' }, now));
  const next = startBattle(inventory, () => 0, 'wild-1');
  assert.equal(next.snapshot.hp.player, 31);
  assert.equal(next.snapshot.pp[1], 29);
  assert.equal(inventory.snapshot.pets[0].hp, BATTLE_HP.player);
});
