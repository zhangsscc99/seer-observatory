import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BATTLE_HP, BATTLE_INTRO_MS, BATTLE_PUSH_MS, BATTLE_TURN_MS, BeierBattle, battleIntro } from './ocean-star-battle.ts';

test('the eased push and side transition meet the intro budget and finish with neutral optics', () => {
  assert.ok(BATTLE_PUSH_MS >= 800 && BATTLE_PUSH_MS <= 1200);
  assert.ok(BATTLE_INTRO_MS > BATTLE_PUSH_MS && BATTLE_INTRO_MS <= 1400);
  assert.equal(battleIntro(0).push, 0);
  assert.ok(battleIntro(BATTLE_PUSH_MS / 2).push > 0.7);
  assert.equal(battleIntro(BATTLE_PUSH_MS).push, 1);
  assert.equal(battleIntro(BATTLE_PUSH_MS).pair, 0);
  const impact = battleIntro(270);
  assert.ok(impact.distortion >= 1.03 && impact.distortion <= 1.08);
  assert.ok(impact.flash > 0.5 && impact.vignette > 0.2 && Math.abs(impact.shake) > 0.001);
  assert.ok(impact.otherOpacity > 0 && impact.otherOpacity < 1);
  const end = battleIntro(BATTLE_INTRO_MS);
  assert.equal(end.pair, 1);
  assert.equal(end.otherOpacity, 0);
  assert.equal(end.distortion, 1);
  assert.equal(end.vignette, 0);
  assert.equal(end.flash, 0);
});

test('commands spend a turn, counterattacks are spaced, and skills cool down for one turn', () => {
  assert.ok(BATTLE_TURN_MS >= 600 && BATTLE_TURN_MS <= 1000);
  const battle = new BeierBattle(() => 0.9);
  assert.equal(battle.choose('skill', 100), true);
  assert.equal(battle.snapshot.hp.beier, BATTLE_HP.beier - 15);
  assert.deepEqual(battle.snapshot.hit, { target: 'beier', action: '能量脉冲', damage: 15, at: 100, skill: true });
  assert.equal(battle.choose('attack', 101), false);
  assert.equal(battle.advance(100 + BATTLE_TURN_MS - 1), false);
  assert.equal(battle.advance(100 + BATTLE_TURN_MS), true);
  assert.equal(battle.snapshot.hit?.target, 'seer');
  assert.equal(battle.snapshot.hit?.action, '冲撞');
  assert.equal(battle.snapshot.hp.seer, BATTLE_HP.seer - 9);
  assert.equal(battle.advance(100 + BATTLE_TURN_MS * 2), true);
  assert.equal(battle.snapshot.round, 2);
  assert.equal(battle.choose('skill', 1700), false);
  assert.equal(battle.choose('attack', 1700), true);
  battle.advance(1700 + BATTLE_TURN_MS);
  battle.advance(1700 + BATTLE_TURN_MS * 2);
  assert.equal(battle.snapshot.canUseSkill, true);
});

test('the finishing blow has a damage beat and prevents another enemy action', () => {
  const battle = new BeierBattle(() => 0.1);
  let now = 0;
  for (const command of ['skill', 'attack', 'skill'] as const) {
    assert.equal(battle.choose(command, now), true);
    now += BATTLE_TURN_MS;
    if (battle.snapshot.hp.beier) {
      assert.equal(battle.advance(now), true);
      assert.equal(battle.snapshot.hit?.action, '水枪');
      now += BATTLE_TURN_MS;
      battle.advance(now);
    }
  }
  assert.equal(battle.snapshot.hp.beier, 0);
  assert.equal(battle.snapshot.hit?.damage, BATTLE_HP.beier - 23);
  assert.equal(battle.snapshot.outcome, null);
  assert.equal(battle.advance(now - 1), false);
  assert.equal(battle.advance(now), true);
  assert.equal(battle.snapshot.outcome, 'victory');
  assert.equal(battle.advance(now + BATTLE_TURN_MS), false);
  assert.equal(battle.choose('flee', now), false);
});

test('an immediate flee and a knockout both end the encounter without victory', () => {
  const fled = new BeierBattle();
  assert.equal(fled.choose('flee', 0), true);
  assert.equal(fled.snapshot.outcome, 'fled');
  assert.equal(fled.snapshot.hit, null);
  assert.deepEqual(fled.snapshot.hp, BATTLE_HP);

  const lost = new BeierBattle(() => 0.1);
  let now = 0;
  for (let i = 0; i < 4; i++) {
    assert.equal(lost.choose('attack', now), true);
    now += BATTLE_TURN_MS;
    lost.advance(now);
    now += BATTLE_TURN_MS;
    lost.advance(now);
  }
  assert.equal(lost.snapshot.hp.seer, 0);
  assert.equal(lost.snapshot.hit?.damage, 9);
  assert.equal(lost.snapshot.outcome, 'defeat');
  assert.equal(lost.snapshot.canChoose, false);
});
