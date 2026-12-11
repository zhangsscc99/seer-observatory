import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BATTLE_CAPTURE_IMPACT_MS, BATTLE_CAPTURE_TURN_MS, BATTLE_HP, BATTLE_IMPACT_MS, BATTLE_INTRO_MS,
  BATTLE_PUSH_MS, BATTLE_TURN_MS, BURN_TICKS_MS, FIRE_SKILL_TIMING, BeierBattle, battleIntro, captureRate, type BattleCommand,
} from './ocean-star-battle.ts';
import { CAPSULES, Inventory, PET_SPECIES, type InventoryItemId } from './inventory.ts';

const HEAVY = { kind: 'skill', slot: 1 } as const;
const TACKLE = { kind: 'skill', slot: 2 } as const;
const WHEEL = { kind: 'skill', slot: 3 } as const;
const BASIC = { kind: 'capture', id: 'basic-capsule' } as const;

function stock(inventory: Inventory, id: InventoryItemId): number {
  const { items, battleItems } = inventory.snapshot;
  return [...items, ...battleItems].find((stack) => stack.id === id)?.quantity ?? 0;
}

function failedThrows(inventory: Inventory): BeierBattle {
  let failureRoll = true;
  return new BeierBattle(inventory, () => {
    const roll = failureRoll ? 0.99 : 0;
    failureRoll = !failureRoll;
    return roll;
  });
}

function play(battle: BeierBattle, command: BattleCommand, now: number): number {
  assert.ok(battle.choose(command, now));
  const { effect } = battle.animation.action!;
  const fire = effect && FIRE_SKILL_TIMING[effect];
  const capture = command.kind === 'capture';
  const strikeAt = now + (fire ? fire.impactMs : capture ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_IMPACT_MS);
  const nextTurn = fire ? strikeAt + fire.afterImpactMs : now + (capture ? BATTLE_CAPTURE_TURN_MS : BATTLE_TURN_MS);
  assert.ok(battle.advance(strikeAt));
  if (fire && fire.hitStopMs > 0) {
    for (const tick of BURN_TICKS_MS) battle.advance(strikeAt + tick);
  }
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
  const battle = new BeierBattle(new Inventory(), () => 0.55);
  assert.ok(BATTLE_TURN_MS >= 600 && BATTLE_TURN_MS <= 1000);
  const initial = battle.snapshot;
  assert.ok(battle.choose(TACKLE, 0));
  assert.equal(battle.snapshot.pp[2], initial.pp[2] - 1);
  assert.equal(battle.choose(TACKLE, 0), false);
  assert.equal(battle.advance(BATTLE_IMPACT_MS - 1), false);
  assert.deepEqual(battle.snapshot.hp, BATTLE_HP);
  assert.ok(battle.advance(BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hit?.damage, 8);
  assert.equal(battle.snapshot.hp.beier, BATTLE_HP.beier - 8);
  assert.deepEqual(battle.snapshot.log, initial.log);
  assert.ok(battle.advance(BATTLE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1)!, /撞击.*8/);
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
  const battle = new BeierBattle(new Inventory(), () => 0);
  assert.equal(PET_SPECIES.yanhuohou.skills.length, 4);
  assert.deepEqual(PET_SPECIES.yanhuohou.skills.map(({ name }) => name), ['火花', '烈焰冲撞', '撞击', '火焰车']);
  assert.deepEqual(PET_SPECIES.yanhuohou.skills.map(({ power }) => power), [40, 125, 32, 95]);
  assert.ok(battle.choose(TACKLE, 0));
  assert.equal(battle.snapshot.pp[2], 19);
  assert.ok(battle.advance(BATTLE_IMPACT_MS));
  assert.deepEqual(battle.snapshot.hit, { target: 'beier', damage: 8, at: BATTLE_IMPACT_MS });
  assert.equal(battle.snapshot.hp.beier, 29);
  assert.ok(battle.advance(BATTLE_TURN_MS));
  assert.match(battle.snapshot.log.at(-1)!, /撞击.*8 伤害/);
  assert.ok(battle.advance(BATTLE_TURN_MS + BATTLE_IMPACT_MS));
  assert.ok(battle.advance(2 * BATTLE_TURN_MS));
  assert.ok(battle.choose(WHEEL, 2 * BATTLE_TURN_MS));
  assert.ok(battle.advance(2 * BATTLE_TURN_MS + FIRE_SKILL_TIMING['flame-wheel'].impactMs));
  assert.equal(battle.snapshot.hit?.damage, 24);
});

test('Beier can still guard against the next strike', () => {
  const battle = new BeierBattle(new Inventory(), () => 0.30);
  const now = play(battle, TACKLE, 0);
  assert.match(battle.snapshot.log.at(-1)!, /缩壳/);
  assert.ok(battle.choose(HEAVY, now));
  assert.ok(battle.advance(now + FIRE_SKILL_TIMING['blazing-charge'].impactMs));
  assert.equal(battle.snapshot.hit?.damage, 16);
});

test('both charges damage on contact, then burn twice before the enemy acts', () => {
  for (const [move, effect, damage] of [[WHEEL, 'flame-wheel', 24], [HEAVY, 'blazing-charge', 31]] as const) {
    const battle = new BeierBattle(new Inventory(), () => 0);
    const { impactMs, afterImpactMs } = FIRE_SKILL_TIMING[effect];
    const impactAt = impactMs + 32;
    assert.ok(battle.choose(move, 0));
    assert.equal(battle.animation.action?.effect, effect);
    assert.equal(battle.advance(impactMs - 1), false);
    assert.ok(battle.advance(impactAt));
    assert.equal(battle.animation.impactAt, impactAt);
    assert.equal(battle.snapshot.hit?.damage, damage);
    for (const [index, tick] of BURN_TICKS_MS.entries()) {
      assert.equal(battle.advance(impactAt + tick - 1), false);
      assert.ok(battle.advance(impactAt + tick));
      assert.equal(battle.animation.impactAt, impactAt);
      assert.deepEqual(battle.snapshot.hit, { target: 'beier', damage: 2, at: impactAt + tick, kind: 'burn' });
      assert.equal(battle.snapshot.hp.beier, BATTLE_HP.beier - damage - 2 * (index + 1));
    }
    assert.match(battle.snapshot.log[1], new RegExp(`${battle.animation.action?.name}.*${damage} 伤害`));
    assert.equal(battle.snapshot.log.filter((entry) => entry.includes('灼烧')).length, 2);
    assert.equal(battle.advance(impactAt + afterImpactMs - 1), false);
    assert.ok(battle.advance(impactAt + afterImpactMs));
    assert.equal(battle.animation.action?.actor, 'beier');
    assert.equal(battle.animation.hit, null);
  }
});

test('a lethal burn tick caps at remaining health and the skill resolves victory once', () => {
  const battle = new BeierBattle(new Inventory(), () => 0);
  const spark = { kind: 'skill', slot: 0 } as const;
  const start = play(battle, spark, 0);
  assert.equal(battle.snapshot.hp.beier, 27);
  assert.ok(battle.choose(WHEEL, start));
  const { impactMs, afterImpactMs } = FIRE_SKILL_TIMING['flame-wheel'];
  const impact = start + impactMs;
  assert.ok(battle.advance(impact));
  for (const tick of BURN_TICKS_MS) assert.ok(battle.advance(impact + tick));
  assert.equal(battle.snapshot.hit?.damage, 1);
  assert.equal(battle.snapshot.hp.beier, 0);
  assert.ok(battle.advance(impact + afterImpactMs));
  assert.equal(battle.snapshot.outcome, 'victory');
  assert.equal(battle.advance(impact + afterImpactMs + 16), false);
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
  const battle = new BeierBattle(inventory, () => 0.15);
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
  const battle = new BeierBattle(inventory, () => 0.99);
  assert.ok(inventory.removeItem(BASIC.id, stock(inventory, BASIC.id)));
  assert.equal(battle.choose(BASIC, 0), false);
  assert.equal(battle.snapshot.canChoose, true);

  const ultimate = { kind: 'capture', id: 'ultimate-capsule' } as const;
  const count = stock(inventory, ultimate.id);
  play(battle, ultimate, 0);
  assert.equal(stock(inventory, ultimate.id), count - 1);
  assert.equal(battle.snapshot.outcome, 'captured');
  assert.equal(battle.snapshot.action, null);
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
  const battle = new BeierBattle(inventory, () => 0);
  const now = play(battle, TACKLE, 0);
  assert.equal(battle.snapshot.hp.player, 52);
  assert.ok(battle.choose({ kind: 'item', id: 'small-potion' }, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.equal(battle.snapshot.hp.player, BATTLE_HP.player);
});

test('victory, defeat and fleeing all stop subsequent commands', () => {
  const victor = new BeierBattle(new Inventory(), () => 0);
  let now = 0;
  for (let i = 0; i < 2; i++) now = play(victor, HEAVY, now);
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

  const fled = new BeierBattle(new Inventory());
  assert.ok(fled.choose({ kind: 'flee' }, 0));
  assert.equal(fled.snapshot.outcome, 'fled');
  assert.deepEqual(fled.snapshot.hp, BATTLE_HP);
  assert.equal(fled.choose(HEAVY, 0), false);
});
