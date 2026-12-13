import * as THREE from 'three';
import { FIRE_SKILL_TIMING, smoothstep } from '../game/ocean-star-battle.ts';
import { mulberry32 } from '../game/rng.ts';

// Two height × time fields in one filterable RGBA16F texture. Use texel
// centers at both ends so filtering never bleeds across the middle seam.
const SLICES = 160;
const HZ = 120;
const timing = FIRE_SKILL_TIMING['blazing-charge'];
const FRAMES = Math.ceil(timing.afterImpactMs * HZ / 1000) + 1;

export function spineTime(impactAgeMs: number) {
  return (0.5 + Math.min(FRAMES - 1, impactAgeMs * HZ / 1000)) / (2 * FRAMES);
}

const half = THREE.DataUtils.toHalfFloat;
const TAU = Math.PI * 2;
// Disjoint height bands let all three tongues share one RGBA lookup.
const tongues = [
  { root: 0.045, reach: 0.274, period: 0.694, peak: 0.620, phase: 0.4, arm: Math.PI },
  { root: 0.335, reach: 0.281, period: 0.785, peak: 0.354, phase: 2.1, arm: 0 },
  { root: 0.635, reach: 0.274, period: 0.729, peak: 0.179, phase: 4.6, arm: 0 },
];

// Additional pitch above the original 11.6 rad spiral. Tighten the last turn
// into a low, nearly horizontal lip instead of ending in two upright prongs.
function twist(h: number) {
  return -8.9 * h - 1.84 * smoothstep((h - 0.72) / 0.28);
}

export function createFireSpine(speed: number) {
  const fieldSize = FRAMES * SLICES * 4;
  const data = new Uint16Array(2 * fieldSize);
  // A separate seed keeps the battle and particle RNGs untouched. Jitter
  // ignition times, never the density of an individual frame.
  const random = mulberry32(105);
  const flares = Array.from({ length: 7 }, (_, i) => ({
    at: 0.10 + i * 0.195 + random() * 0.080, index: Math.floor(random() * tongues.length),
  }));

  for (let frame = 0; frame < FRAMES; ++frame) {
    const row = frame * SLICES * 4;
    const t = frame / HZ;
    const spin = (t + timing.impactMs / 1000) * speed;
    // The lower shoulder opens in the player framing before the full crown rolls
    // over. Both remain expanded during release. Only the small eddies advect.
    const shoulder = smoothstep((t - 0.085) / 0.14);
    const bloom = smoothstep((t - 0.135) / 0.15);
    const sway = t * 7.3;
    for (let i = 0; i < SLICES; ++i) {
      const h = i / (SLICES - 1);
      const waist = smoothstep((h - 0.32) / 0.20) * (1 - smoothstep((h - 0.52) / 0.31));
      const crown = smoothstep((h - 0.624) / 0.29);
      const lip = smoothstep((h - 0.82) / 0.17);
      const bend = smoothstep(h / 0.38) * (1 - crown * 0.77);
      const pulse = Math.sin(t * 12.2 - 18 * h);
      const throat = 0.355 + 0.17 * Math.exp(-16 * h) + 0.021 * pulse
        - 0.033 * smoothstep((h - 0.22) / 0.12);
      const fan = throat + waist * (0.042 + 0.085 * shoulder)
        + crown * (0.34 + 0.209 * bloom) + 0.044 * lip;
      const j = row + i * 4;
      data[j] = half(bend * (0.077 * Math.cos(sway - 6.4 * h) + 0.025 * pulse));
      data[j + 1] = half(bend * (0.084 * Math.sin(sway - 5.9 * h + 1.8) + 0.027 * Math.sin(t * 15.1 - h)));
      data[j + 2] = half(fan);
      data[j + 3] = half(twist(h) + 0.22 * pulse - 0.13 * waist);
    }

    // Second field: local X/Z, filament radius, heat. Shortening the
    // filament draws the end back down the helix without moving the attachment.
    const offset = row + fieldSize;
    for (const [index, { root, reach, period, peak, phase, arm }] of tongues.entries()) {
      const clock = (t - peak) / period;
      const age = clock - Math.floor(clock + 0.5);
      const growth = smoothstep((age + 0.43) / 0.40) * (1 - smoothstep((age - 0.17) / 0.30));
      const split = smoothstep((age + 0.055) / 0.142) * (1 - smoothstep((age - 0.098) / 0.131));
      let flare = 0;
      for (const event of flares) if (event.index === index) {
        const dt = t - event.at;
        flare += smoothstep((dt + 0.045) / 0.045) * (1 - smoothstep(dt / 0.094));
      }
      const length = reach * (0.30 + 0.57 * growth + 0.13 * split);
      // The rolling core overtakes the denser outer lobe as it breaks free.
      const angle = spin - root * 11.6 + twist(root) + arm - 0.48 - 0.58 * Math.sin(TAU * (age - 0.06));
      const dx = Math.cos(angle), dz = Math.sin(angle);
      for (let i = Math.ceil(root * (SLICES - 1)); i < (root + reach) * (SLICES - 1); i++) {
        const s = (i / (SLICES - 1) - root) / length;
        const tip = Math.min(s, 1);
        const base = smoothstep(tip * 5);
        const hook = smoothstep((tip - 0.67) / 0.33);
        const curl = phase + age * period * (6 + 12 * tip * tip) - 7.2 * tip;
        const wave = (0.037 + 0.107 * tip) * base * growth;
        const lift = smoothstep(tip * 2.05);
        const radial = 0.355 + lift * (0.16 + 0.264 * growth + 0.082 * split)
          + wave * Math.cos(curl) - 0.19 * hook + 0.315 * split * smoothstep((tip - 0.62) / 0.25);
        const tangent = wave * Math.sin(curl) - 0.24 * tip + 0.39 * hook;
        // Pinch two necks down to zero. The upper break travels back down
        // the filament as the last pocket of gas comes free.
        const neck = smoothstep((Math.abs(s - 0.39) - 0.026) / 0.105);
        const upper = smoothstep((Math.abs(s - 0.739 + 0.035 * split) - 0.016) / 0.090);
        const rootHeat = flare * (1 - smoothstep((s - 0.125) / 0.32));
        const taper = base * (1 - smoothstep((s - 0.83) / 0.17));
        const width = (0.215 - 0.082 * tip + 0.076 * rootHeat) * taper * (0.62 + 0.38 * growth);
        const j = offset + 4 * i;
        data[j] = half(dx * radial - dz * tangent);
        data[j + 1] = half(dz * radial + dx * tangent);
        data[j + 2] = half(width * (1 - split * (1 - neck * upper)));
        data[j + 3] = half(0.18 + 0.33 * growth + 0.90 * rootHeat - 0.22 * tip);
      }
    }
  }
  const map = new THREE.DataTexture(data, SLICES, 2 * FRAMES, THREE.RGBAFormat, THREE.HalfFloatType);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
