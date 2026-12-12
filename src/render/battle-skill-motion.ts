import { FIRE_DEPARTURE_MS, FIRE_SKILL_TIMING, smoothstep } from '../game/ocean-star-battle.ts';
import type { FireSkillEffect } from '../game/inventory.ts';

export interface BattleMeshPose {
  stretch: number;
  height: number;
  width: number;
  pitch: number;
  roll: number;
  bend: number;
  twist: number;
  lift: number;
  travel: number;
  flash: number;
  scorch: number;
  dissolve: number;
}

const IDLE: Readonly<BattleMeshPose> = {
  stretch: 1, height: 1, width: 1, pitch: 0, roll: 0, bend: 0, twist: 0,
  lift: 0, travel: 0, flash: 0, scorch: 0, dissolve: 0,
};

export function rushDistance(progress: number, travel: number): number {
  return -0.10 + (travel + 0.10) * Math.min(1, Math.max(0, progress)) ** 1.7;
}

export function sampleFireMotion(effect: FireSkillEffect, elapsed: number, impactAge: number, knockoutAge: number,
  travel: number, power: number, burnMs: number, tickAge = Infinity) {
  const timing = FIRE_SKILL_TIMING[effect];
  const caster = { ...IDLE };
  const target = { ...IDLE };
  const dash = effect !== 'spark';
  const blaze = effect === 'blazing-charge';
  const strength = power / 125;
  const progress = (elapsed - timing.windupMs) / (timing.impactMs - timing.windupMs);
  const stopped = impactAge >= 0 && impactAge < timing.hitStopMs;
  const reactionAge = Math.max(0, impactAge - timing.hitStopMs);
  let phase: 'windup' | 'dash' | 'cast' | 'impact' | 'recoil' | 'burn' | 'departure' | 'recovery';

  if (elapsed < timing.windupMs) {
    phase = 'windup';
    const strain = smoothstep(elapsed / timing.windupMs);
    caster.travel = -0.10 * strain;
    caster.lift = -0.075 * strain;
    caster.height -= (dash ? 0.32 : 0.25) * strain;
    caster.width += 0.15 * strain;
    caster.pitch = 0.27 * strain;
    caster.bend = -0.21 * strain;
    caster.twist = -0.21 * strain;
    if (blaze) {
      caster.height -= 0.065 * strain;
      caster.width += 0.09 * strain;
      caster.roll = -0.12 * strain;
    }
  } else if (impactAge < 0) {
    phase = dash ? 'dash' : 'cast';
    const t = Math.min(1, progress);
    const extend = smoothstep(t / 0.45);
    caster.travel = rushDistance(t, dash ? travel : 0.14);
    caster.height = dash ? 0.68 + 0.16 * extend : 0.75 + 0.36 * extend;
    caster.stretch = 1 + (dash ? 0.57 : 0.14) * extend;
    caster.width = 1.15 - (dash ? 0.36 : 0.27) * extend;
    caster.lift = -0.075 * (1 - extend) + Math.sin(t * Math.PI) * 0.16;
    caster.pitch = 0.27 + (dash ? 0.49 : 0.18) * extend;
    caster.bend = -0.21 + 0.45 * extend;
    caster.twist = -0.21 + (dash ? 0.33 : 0.56) * extend;
    if (blaze) {
      const launch = smoothstep(t / 0.72);
      caster.height -= 0.065 * (1 - extend) + 0.04 * launch;
      caster.stretch += 0.21 * launch;
      caster.width += 0.09 * (1 - extend) - 0.06 * launch;
      caster.roll = -0.12 + 0.26 * extend;
      caster.bend += 0.12 * Math.sin(t * Math.PI);
    }
  } else {
    phase = stopped ? 'impact' : reactionAge < 290 ? 'recoil' : impactAge < burnMs ? 'burn' : 'recovery';
    const retreat = smoothstep(reactionAge / 340);
    const compression = 1 - smoothstep(reactionAge / 170);
    const arc = retreat < 1 ? Math.sin(retreat * Math.PI) : 0;
    const followThrough = dash && reactionAge < 119 ? Math.sin(Math.PI * reactionAge / 119) * 0.12 : 0;
    caster.travel = (dash ? travel : 0.14) * (1 - retreat) + followThrough;
    caster.lift = arc * (dash ? 0.16 : 0.045);
    caster.pitch = (dash ? 0.38 : 0.29) * compression - arc * (dash ? 0.47 : 0.18);
    caster.bend = 0.21 * compression - arc * 0.19;
    caster.twist = (dash ? 0.13 : 0.36) * compression;
    caster.height -= (dash ? 0.29 : 0.14) * compression;
    caster.width += 0.17 * compression;
    caster.stretch += 0.24 * compression;

    const recoil = (1 - smoothstep(reactionAge / 315)) * strength;
    const rebound = Math.sin(reactionAge * 0.030) * recoil;
    const burn = smoothstep(impactAge / 95) * (1 - smoothstep((impactAge - burnMs * 0.64) / (burnMs * 0.36 || 1)));
    // Two short spasms per cycle with a quiet interval. Rebound follows the initial squash.
    const pulse = Math.max(0, Math.sin(reactionAge * 0.023)) ** 3;
    const twitch = burn * pulse * Math.sin(reactionAge * 0.089);
    const squash = dash ? strength * (1 - smoothstep(reactionAge / 98)) : 0;
    target.travel = recoil * 0.12 + rebound * 0.24;
    target.lift = Math.max(0, rebound * 0.12);
    target.pitch = -0.92 * recoil - (dash ? 0.51 : 0.26) * rebound + 0.18 * twitch;
    target.roll = 0.26 * rebound + 0.22 * twitch;
    target.height += -0.31 * recoil - 0.11 * squash + 0.12 * twitch;
    target.width += 0.18 * recoil + 0.10 * squash - 0.05 * twitch;
    target.bend = -0.38 * recoil + 0.22 * twitch;
    target.twist = 0.29 * rebound + 0.32 * twitch;
    target.flash = (0.18 + 0.12 * strength) * (1 - smoothstep(impactAge / 116));
    target.scorch = burn * (0.77 + 0.23 * strength);
    if (blaze) {
      // Hold the squash on contact. Uncoil only when the existing stop releases.
      const kick = Math.sin(reactionAge * 0.026) * compression;
      caster.stretch -= 0.35 * compression;
      caster.width += 0.12 * compression;
      caster.roll = 0.14 * compression - 0.23 * arc;
      caster.bend -= 0.21 * kick;
      caster.height += 0.19 * kick;
      target.stretch -= 0.19 * squash;
      target.width += 0.11 * squash;
      target.pitch -= 0.15 * recoil + 0.22 * kick;
      target.lift += Math.max(0, 0.09 * kick);
      // Use the actual damage event, including a lethal tick, as the impulse origin.
      const jolt = (1 - smoothstep(tickAge / 134)) * burn;
      const snap = tickAge < 134 ? Math.sin(tickAge * 0.066) * jolt : 0;
      target.roll += 0.31 * snap;
      target.twist += 0.39 * snap;
      target.height -= 0.16 * snap;
      target.pitch -= 0.26 * snap;
      target.scorch += 0.27 * jolt;
      target.flash = Math.max(target.flash, 0.16 * jolt);
    }
  }

  if (knockoutAge >= 0 && !stopped) {
    phase = 'departure';
    const remainingStop = Math.max(0, timing.hitStopMs - (impactAge - knockoutAge));
    const t = (knockoutAge - remainingStop) / FIRE_DEPARTURE_MS;
    const topple = smoothstep((t - 0.16) / 0.52);
    target.travel += 0.34 * topple;
    target.lift -= 0.07 * topple;
    target.pitch -= 0.68 * topple;
    target.roll += 1.30 * topple;
    target.height *= 1 - 0.16 * topple;
    target.bend -= 0.16 * topple;
    target.dissolve = smoothstep((t - 0.28) / 0.72);
    if (blaze) {
      const release = Math.sin(Math.PI * smoothstep(t / 0.56));
      target.lift += 0.17 * release;
      target.twist -= 0.32 * release;
      target.roll += 0.17 * release + 0.16 * topple;
      target.height *= 1 - 0.23 * topple;
    }
  }

  const shake = impactAge < 0 ? 0 : (0.004 + 0.025 * strength ** 2) *
    (1 - smoothstep(impactAge / (timing.hitStopMs + 160))) *
    Math.sin(0.064 * impactAge + 0.66);
  // Keep the impact framing through hit stop. Ease out before the caster lands.
  const engage = smoothstep((progress + 0.35) / 1.35);
  const release = smoothstep(reactionAge / (dash ? 338 : 285));
  const degrees = effect === 'spark' ? 6 : effect === 'flame-wheel' ? 16 : 19;
  const zoom = degrees * engage * (1 - release);
  return { phase, caster, target, shake, stopped, zoom };
}
