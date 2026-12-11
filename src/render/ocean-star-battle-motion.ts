import { FIRE_SKILL_TIMING, smoothstep } from '../game/ocean-star-battle.ts';
import type { FireSkillEffect } from '../game/inventory.ts';
import { clamp } from '../game/rng.ts';

export const CHARGE_WINDUP_MS = 172;
export const SPARK_RELEASE_MS = 205;
export const CHARGE_CONTACT_GAP = 0.56;
const CHARGE_SETTLE_MS = 415;

export interface FireSkillPose {
  playerTravel: number;
  playerPitch: number;
  playerHeight: number;
  playerLength: number;
  enemyPush: number;
  enemyJitter: number;
  enemyRoll: number;
  enemyPitch: number;
  enemyHeight: number;
  shake: number;
  hitStop: boolean;
  flight: number;
}

export function fireSkillPose(
  skill: FireSkillEffect, age: number, hitAge: number, distance: number, burn: number,
): FireSkillPose {
  const { impactMs, hitStopMs } = FIRE_SKILL_TIMING[skill];
  const spark = skill === 'spark';
  const heavy = skill === 'blazing-charge';
  const flightStart = spark ? SPARK_RELEASE_MS : CHARGE_WINDUP_MS;
  const flight = clamp((age - flightStart) / (impactMs - flightStart), 0, 1);
  const anticipation = Math.sin(Math.PI * clamp(age / flightStart, 0, 1));
  const hit = hitAge >= 0;
  const motionAge = Math.max(0, hitAge - hitStopMs);
  const relax = 1 - smoothstep(motionAge / CHARGE_SETTLE_MS);
  const impact = spark ? 0.62 : heavy ? 1.46 : 1;
  const recoil = hit ? (1 - smoothstep(motionAge / 345)) * impact : 0;
  const tremor = Math.sin(motionAge * 0.048) * Math.sin(motionAge * 0.017) * burn;
  // Stop at body contact, give slightly under momentum, then rebound to the stance.
  const followThrough = 0.092 * (1 - Math.exp(-motionAge / 35)) * Math.exp(-motionAge / 122);
  let playerTravel: number;
  let playerPitch: number;
  let playerHeight: number;
  let playerLength: number;
  if (spark) {
    playerTravel = hit ? -0.05 * relax : -0.071 * anticipation + 0.097 * Math.sin(Math.PI * flight);
    playerPitch = hit ? -0.18 * relax : 0.22 * anticipation + 0.26 * Math.sin(Math.PI * flight);
    playerHeight = 1 - 0.16 * anticipation + 0.11 * Math.sin(Math.PI * flight);
    playerLength = 1 + 0.17 * Math.sin(Math.PI * flight);
  } else if (hit) {
    playerTravel = (distance + followThrough) * relax;
    playerPitch = (0.43 - 0.57 * Math.sin(Math.PI * smoothstep(motionAge / 310))) * relax;
    playerHeight = 1 - 0.21 * relax;
    playerLength = 1 + 0.28 * relax;
  } else {
    playerTravel = distance * flight ** 2.24 - 0.145 * anticipation;
    playerPitch = -0.23 * anticipation + 0.53 * flight;
    playerHeight = 1 - 0.22 * anticipation + 0.12 * Math.sin(Math.PI * flight) - 0.12 * flight ** 5;
    playerLength = 1 - 0.10 * anticipation + 0.48 * flight - 0.12 * flight ** 5;
  }

  const shakeEnvelope = hit ? (1 - smoothstep(hitAge / (heavy ? 440 : 280))) : 0;
  const cameraKick = spark ? 0.014 : heavy ? 0.050 : 0.024;
  return {
    playerTravel, playerPitch, playerHeight, playerLength,
    enemyPush: recoil * (0.038 + 0.082 * Math.sin(Math.PI * smoothstep(motionAge / 315))),
    enemyJitter: recoil * Math.sin(motionAge * 0.075) * 0.081 + 0.028 * tremor,
    enemyRoll: recoil * Math.sin(motionAge * 0.058) * 0.17 + 0.067 * tremor,
    enemyPitch: -0.25 * recoil + 0.093 * tremor,
    enemyHeight: 1 - 0.15 * recoil + 0.053 * tremor,
    shake: cameraKick * shakeEnvelope * Math.sin(0.53 + hitAge * 0.080),
    hitStop: hit && hitAge < hitStopMs,
    flight,
  };
}
