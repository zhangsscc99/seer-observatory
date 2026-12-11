import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BATTLE_CAPTURE_FRACTION, BATTLE_HP, BATTLE_IMPACT_MS, BATTLE_INTRO_MS, BATTLE_PUSH_MS, BATTLE_TURN_MS,
  BeierBattle, battleIntro, type BattleCommand,
} from './ocean-star-battle.ts';
import { Inventory, PET_SPECIES } from './inventory.ts';

const HEAVY = { kind: 'skill', slot: 1 } as const;
const FOCUS = { kind: 'skill', slot: 2 } as const;

function play(battle: BeierBattle, command: BattleCommand, now: number): number {
  assert.ok(battle.choose(command, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.ok(battle.advance(now + BATTLE_TURN_MS));
  if (battle.snapshot.action?.actor === 'beier') {
    assert.ok(battle.advance(now + BATTLE_TURN_MS + BATTLE_IMPACT_MS));
    assert.ok(battle.advance(now + 2 * BATTLE_TURN_MS));
  }
  return now + 2 * BATTLE_TURN_MS;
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

test('capture is enabled only on the player turn at positive HP of 30 percent or lower', () => {
  const battle = new BeierBattle(new Inventory(), () => 0);
  assert.equal(battle.choose({ kind: 'capture' }, 0), false);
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
  play(battle, { kind: 'capture' }, now);
  assert.equal(battle.snapshot.outcome, 'captured');
  assert.equal(battle.snapshot.canCapture, false);
});

test('healing consumes one potion and guard and focus affect the following strike', () => {
  const inventory = new Inventory();
  let random = 0;
  const battle = new BeierBattle(inventory, () => random);
  assert.equal(battle.choose({ kind: 'item' }, 0), false);
  let now = play(battle, FOCUS, 0);
  assert.equal(battle.snapshot.potions, 3);
  random = 0.30;
  now = play(battle, { kind: 'item' }, now);
  assert.equal(battle.snapshot.potions, 2);
  assert.equal(inventory.snapshot.items.find(({ id }) => id === 'potion')?.quantity, 2);
  assert.equal(battle.snapshot.hp.player, BATTLE_HP.player);
  assert.ok(battle.choose(HEAVY, now));
  assert.ok(battle.advance(now + BATTLE_IMPACT_MS));
  assert.ok(battle.snapshot.hit?.critical);
  assert.equal(battle.snapshot.hit?.damage, 11);
});

test('victory, defeat and fleeing all stop subsequent commands', () => {
  const victor = new BeierBattle(new Inventory(), () => 0);
  let now = 0;
  for (let i = 0; i < 3; i++) now = play(victor, HEAVY, now);
  assert.equal(victor.snapshot.outcome, 'victory');
  assert.equal(victor.snapshot.hp.beier, 0);
  assert.equal(victor.choose({ kind: 'capture' }, now), false);
  assert.equal(victor.advance(now + BATTLE_TURN_MS), false);

  const defeated = new BeierBattle(new Inventory(), () => 0);
  now = 0;
  for (let i = 0; i < 6; i++) now = play(defeated, FOCUS, now);
  assert.equal(defeated.snapshot.outcome, 'defeat');
  assert.equal(defeated.snapshot.hp.player, 0);
  assert.equal(defeated.choose({ kind: 'flee' }, now), false);

  const fled = new BeierBattle(new Inventory());
  assert.ok(fled.choose({ kind: 'flee' }, 0));
  assert.equal(fled.snapshot.outcome, 'fled');
  assert.deepEqual(fled.snapshot.hp, BATTLE_HP);
});
