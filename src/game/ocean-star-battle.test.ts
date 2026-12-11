import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BATTLE_CAPTURE_IMPACT_MS, BATTLE_CAPTURE_TURN_MS, BATTLE_HP, BATTLE_IMPACT_MS, BATTLE_INTRO_MS,
  BATTLE_PUSH_MS, BATTLE_TURN_MS, BeierBattle, battleIntro, captureRate, type BattleCommand,
} from './ocean-star-battle.ts';
import { CAPSULES, Inventory, PET_SPECIES, type InventoryItemId } from './inventory.ts';

const HEAVY = { kind: 'skill', slot: 1 } as const;
const TACKLE = { kind: 'skill', slot: 2 } as const;
const BASIC = { kind: 'capture', id: 'basic-capsule' } as const;

function stock(inventory: Inventory, id: InventoryItemId): number {
  const { items, battleItems } = inventory.snapshot;
  return [...items, ...battleItems].find((stack) => stack.id === id)?.quantity ?? 0;
}

function startBattle(inventory: Inventory, random = Math.random, encounterId = 'wild-0'): BeierBattle {
  return new BeierBattle(inventory, inventory.lead!, encounterId, random);
}

function failedThrows(inventory: Inventory): BeierBattle {
  let failureRoll = true;
  return startBattle(inventory, () => {
    const roll = failureRoll ? 0.99 : 0;
    failureRoll = !failureRoll;
    return roll;
  });
}

function play(battle: BeierBattle, command: BattleCommand, now: number): number {
  assert.ok(battle.choose(command, now));
  const capture = command.kind === 'capture';
  const strikeAt = now + (capture ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_IMPACT_MS);
  const nextTurn = now + (capture ? BATTLE_CAPTURE_TURN_MS : BATTLE_TURN_MS);
  assert.ok(battle.advance(strikeAt));
  assert.ok(battle.advance(nextTurn));
  if (battle.snapshot.action?.actor === 'beier') {
    assert.ok(battle.advance(nextTurn + BATTLE_IMPACT_MS));
    assert.ok(battle.advance(nextTurn + BATTLE_TURN_MS));
  }
  return nextTurn + BATTLE_TURN_MS;
}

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
  assert.match(battle.snapshot.log.at(-1)!, /烈焰冲撞.*15/);
  assert.equal(Boolean(battle.snapshot.hit), false);
  assert.equal(battle.snapshot.action?.name, PET_SPECIES.beier.skills[2].name);
  assert.ok(battle.advance(BATTLE_TURN_MS + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hit?.target, 'player');
  assert.ok(battle.snapshot.hp.player < BATTLE_HP.player);
  assert.ok(battle.advance(2 * BATTLE_TURN_MS));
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
  assert.deepEqual(battle.snapshot.hit, { target: 'beier', damage: 8, at: BATTLE_IMPACT_MS });
  assert.equal(battle.snapshot.hp.beier, 29);
  assert.ok(battle.advance(BATTLE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1)!, /撞击.*8 伤害/);
  assert.ok(battle.advance(BATTLE_TURN_MS + BATTLE_IMPACT_MS));
  assert.ok(battle.advance(2 * BATTLE_TURN_MS));
  assert.ok(battle.choose(HEAVY, 2 * BATTLE_TURN_MS));
  assert.ok(battle.advance(2 * BATTLE_TURN_MS + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hit?.damage, 15);
});

test('Beier can still guard against the next strike', () => {
  const battle = startBattle(new Inventory(), () => 0.30);
  const now = play(battle, TACKLE, 0);
  assert.match(battle.snapshot.log.at(-1)!, /缩壳/);
  assert.ok(battle.choose(HEAVY, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hit?.damage, 8);
});

test('HP and capsule rarity affect the capture rate, while the ultimate tier is guaranteed', () => {
  const fractions = [1, 0.7001, 0.70, 0.40, 0.3999, 0.15, 0.1499, 1 / BATTLE_HP.beier];
  assert.deepEqual(Object.values(CAPSULES).map(({ name }) => name), ['普通胶囊', '中级胶囊', '高级胶囊', '无敌胶囊']);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, 'basic-capsule')), [15, 15, 35, 35, 60, 60, 85, 85]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, 'advanced-capsule')), [25, 25, 45, 45, 70, 70, 95, 95]);
  assert.deepEqual(fractions.map((hp) => captureRate(hp, 'super-capsule')), [30, 30, 50, 50, 75, 75, 100, 100]);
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
  assert.equal(battle.snapshot.hp.beier, BATTLE_HP.beier);
  assert.ok(battle.advance(BATTLE_CAPTURE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1)!, /捕捉失败/);
  assert.equal(battle.snapshot.action?.actor, 'beier');
  assert.equal(battle.snapshot.outcome, null);
  assert.equal(inventory.snapshot.captures.length, 0);
});

test('the ultimate capsule catches at full HP and out-of-stock capsules leave the turn available', () => {
  const inventory = new Inventory();
  const battle = startBattle(inventory, () => 0.99);
  assert.ok(inventory.removeItem(BASIC.id, stock(inventory, BASIC.id)));
  assert.equal(battle.choose(BASIC, 0), false);
  assert.equal(battle.snapshot.canChoose, true);

  const ultimate = { kind: 'capture', id: 'ultimate-capsule' } as const;
  const count = stock(inventory, ultimate.id);
  assert.ok(battle.choose(ultimate, 0));
  assert.ok(battle.advance(BATTLE_CAPTURE_IMPACT_MS));
  assert.equal(battle.snapshot.captureResult, 'success');
  assert.equal(inventory.snapshot.pets.length, 2);
  assert.ok(battle.advance(BATTLE_CAPTURE_TURN_MS));
  assert.equal(stock(inventory, ultimate.id), count - 1);
  assert.equal(battle.snapshot.outcome, 'captured');
  assert.equal(battle.snapshot.action, null);
  const recruited = inventory.snapshot.pets.at(-1)!;
  assert.equal(inventory.snapshot.pets.length, 3);
  assert.equal(recruited.id, battle.snapshot.capturedId);
  assert.equal(recruited.level, PET_SPECIES.beier.starter.level + 1);
  assert.equal(recruited.capture?.capsule, ultimate.id);
  assert.equal(battle.advance(BATTLE_CAPTURE_TURN_MS + 1), false);
  assert.equal(inventory.snapshot.captures.length, 1);
  assert.equal(battle.choose(HEAVY, BATTLE_CAPTURE_TURN_MS), false);
});

test('potions heal 20, 50 or to full on impact and decrement their shared stack', () => {
  for (const [id, expectedHp] of [['small-potion', 24], ['potion', 54], ['full-potion', 64]] as const) {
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
    assert.equal(battle.snapshot.hp.player, expectedHp);
  }

  const inventory = new Inventory();
  const battle = startBattle(inventory, () => 0);
  const now = play(battle, TACKLE, 0);
  assert.equal(battle.snapshot.hp.player, 52);
  assert.ok(battle.choose({ kind: 'item', id: 'small-potion' }, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hp.player, BATTLE_HP.player);
});

test('victory, defeat and fleeing all stop subsequent commands', () => {
  const victor = startBattle(new Inventory(), () => 0);
  let now = 0;
  for (let i = 0; i < 3; i++) now = play(victor, HEAVY, now);
  assert.equal(victor.snapshot.outcome, 'victory');
  assert.equal(victor.snapshot.hp.beier, 0);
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
