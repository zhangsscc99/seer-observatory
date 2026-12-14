import { DEEP_WATER_TITLE } from './ocean-star-names.ts';
import {
  analyzeGodRayLayout,
  BIOME_SPECS,
  buildOceanStarWorld,
  buildVolumetricGodRayLayout,
  CORAL_PULSE_SPEC,
  fbm2D,
  OCEAN_STAR,
  SEABED_CURRENT_DIR,
  WATER_DEPTH_BANDS,
  type Collider,
  type BubbleSourceSpec,
  type FishSchoolSpec,
  type Placement,
  type SeagrassBandSpec,
  type SmallFishShoalSpec,
  type OceanStarWorld,
  type TerrainMaterialWeights,
  type Vec3,
  type WalkStep,
} from './ocean-star.ts';
import type { DeepSampleId } from './inventory.ts';
import { clamp, mulberry32 } from './rng.ts';

export const DEEP_WATER = {
  id: 'deep',
  title: DEEP_WATER_TITLE,
  terrainSizeM: 120,
  chunkGrid: 5,
  chunkSizeM: 24,
  skirtDepthM: 6,
  segments: [48, 24, 12] as const,
  // Keep the bottom edges of the backdrop behind the canyon rim even at floor level.
  horizon: { scale: [0.64, 0.67, 0.87], offset: [0, -8.7, -4.5], yaw: Math.PI },
  ridge: { scale: [0.69, 0.88, 0.76], offset: [0, -13.2, -49.0] },
  spawn: { x: 0, z: 16.5, heading: Math.PI },
  seabedMinY: -31,
  stairway: { x: 3.6, z: 16.5, width: 1.8, run: 1.15, rises: [0.24, 0.48, 0.72, 0.48, 0.24] },
  // Views of the same playable world, taken above the entrance shelf.
  captureHeroXZ: [1.05, 4],
  views: {
    landscape: { from: [0.3, -5.9, 20.6], to: [0, -14.4, -18], fov: 46 },
    portrait: { from: [4, -6.8, 21], to: [3.4, -14, -16], fov: 60 },
  },
} as const;

export function deepChannelCenter(z: number): number {
  return 1.55 * Math.sin(z * 0.092) - 0.8 * Math.sin(z * 0.176);
}

function smoothstep(low: number, high: number, value: number): number {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}

export const DEEP_FISSURE = { x: 4.6, headZ: -21.8, tailZ: -34.6, halfWidth: 1.25, depth: 3.5 } as const;

export function deepFissureCenter(z: number): number {
  return DEEP_FISSURE.x + 0.54 * Math.sin(z * 0.65) + 0.29 * Math.sin(z * 1.58);
}

export function deepTerrainHeightAt(x: number, z: number): number {
  const across = x - deepChannelCenter(z);
  const grain = fbm2D(x * 0.12 + 4, z * 0.12 - 7, 3);
  const strata = fbm2D(x * 0.074 - 12, z * 0.039 + 8, 3);
  const shelf = smoothstep(-34, 8, z);
  const floor = -26 + 11 * shelf + grain * (1.55 - shelf * 1.32);
  const eastFoot = 9.8 + 2.0 * Math.sin(z * 0.16 + 0.8) + 0.8 * Math.sin(z * 0.39);
  const westFoot = 8.2 + 1.75 * Math.sin(z * 0.14 - 0.55) + 1.05 * Math.sin(z * 0.29);
  const northFoot = 40 + 2.4 * Math.sin(x * 0.21);
  const southFoot = 28 + 2 * Math.sin(x * 0.25);
  const inset = Math.max(across - eastFoot, -across - westFoot, -z - northFoot, z - southFoot);
  const toe = smoothstep(0, 4.7, inset);
  const ledge = smoothstep(3.2, 7.6, inset);
  const scarp = smoothstep(6.2, 14.3, inset);
  const lowerCliff = floor + toe * (2.4 + strata * 2) + ledge * (6.5 + grain * 2.8);
  // Even the lowest saddle is above the maximum reachable swim height.
  const rim = 19.8 + strata * 2 + grain * 1.2;
  const { headZ, tailZ, halfWidth, depth } = DEEP_FISSURE;
  const ends = smoothstep(tailZ, tailZ + 2.6, z) * (1 - smoothstep(headZ - 2.7, headZ, z));
  const cleft = (1 - smoothstep(0.20, halfWidth, Math.abs(x - deepFissureCenter(z)))) * ends;
  return lowerCliff + (rim - lowerCliff) * scarp - depth * cleft;
}

/** Sand in the channel, wet sediment at its edge, and two strata on the cliff. */
export function deepTerrainMaterialWeightsAt(x: number, z: number): TerrainMaterialWeights {
  const height = deepTerrainHeightAt(x, z);
  const eps = 0.35;
  const rise = Math.hypot(
    deepTerrainHeightAt(x + eps, z) - deepTerrainHeightAt(x - eps, z),
    deepTerrainHeightAt(x, z + eps) - deepTerrainHeightAt(x, z - eps),
  ) / (2 * eps);
  const sediment = (1 - smoothstep(0.28, 1.10, rise)) * (1 - smoothstep(-16, -9, height));
  const wet = smoothstep(2, 9.5, Math.abs(x - deepChannelCenter(z))) * 0.70
    + smoothstep(-15, -42, z) * 0.24;
  const dark = 0.22 + 0.70 * smoothstep(0.42, 2.05, rise);
  return {
    sand: sediment * (1 - wet),
    wetSand: sediment * wet,
    sandstone: (1 - sediment) * (1 - dark),
    rock: (1 - sediment) * dark,
  };
}

export interface DeepStoneColumn {
  id: string;
  pos: Vec3;
  width: number;
  height: number;
  depth: number;
  turn: number;
  shape: 'spire' | 'broken' | 'obelisk' | 'slab';
}

const column = (
  id: string, x: number, z: number, width: number, height: number, depth: number,
  turn: number, shape: DeepStoneColumn['shape'],
): DeepStoneColumn => ({
  id, pos: { x, y: deepTerrainHeightAt(x, z) - 0.45, z }, width, height, depth, turn, shape,
});

const columns: readonly DeepStoneColumn[] = [
  column('deep-obelisk', -1.8, -14, 4.1, 21.0, 3.8, 0, 'obelisk'),
  column('deep-west-needle', -7.4, -6.4, 2.8, 13.2, 3.2, -0.17, 'spire'),
  column('deep-west-broken', -5.8, -14.6, 2.9, 9.6, 3.1, 0.46, 'broken'),
  column('deep-west-stump', -5.8, -20.6, 2.0, 6.0, 2.3, 0.07, 'broken'),
  column('deep-west-column-drum', -5.2, -24.3, 1.75, 2.15, 1.65, 0.57, 'broken'),
  column('deep-west-fallen-drum', -7.6, -23.5, 2.5, 1.18, 1.48, -0.32, 'broken'),
  column('deep-west-split-stump', -7.9, -20, 1.43, 3.25, 1.52, -0.12, 'broken'),
  column('deep-west-fork', -8.7, -29.4, 4.1, 17.5, 3.8, -0.18, 'spire'),
  column('deep-east-fin', 6.1, -15.9, 3.25, 18.9, 3.4, 0.30, 'spire'),
  column('deep-east-stump', 4.1, -22.4, 3.0, 8.6, 3.3, -0.18, 'broken'),
  column('deep-east-needle', 9, -27.4, 4.8, 24.7, 4.1, 0.22, 'spire'),
  column('deep-rear-crown', 1.2, -32.2, 4.2, 23.7, 4.0, 0.51, 'broken'),
  column('deep-rear-broken', -4.1, -36.2, 3.2, 13.1, 3.5, 0.12, 'broken'),
  column('deep-rear-fin', 6.4, -39.5, 3.8, 18.2, 3.3, -0.30, 'spire'),
  column('deep-west-cliff-flank', -11.6, -0.7, 6.8, 15.2, 6.2, 0.23, 'broken'),
  column('deep-east-cliff-flank', 13.5, 4.8, 6.3, 13.2, 6.2, -0.42, 'broken'),
  column('deep-left-rune-table', -7.5, 7.2, 5.5, 3.30, 4.9, 0.18, 'slab'),
  column('deep-right-rune-table', 9.7, -8.2, 6.3, 9.1, 6.0, -0.38, 'slab'),
  column('deep-crystal-ledge', 6.8, 10.4, 5.0, 3.2, 4.9, 0.18, 'slab'),
];

export interface DeepReefAsset {
  id: string;
  asset: 'rock-pitted-a' | 'rock-pitted-b' | 'plateau-a' | 'plateau-round' | 'coral-blue' | 'seaweed-green'
    | 'blob-green' | 'starfish' | 'stone-emblem' | 'arch-large' | 'arch-small' | 'gate-ruin' | 'cave-glow' | 'cave-crystal';
  pos: Vec3;
  size: Vec3;
  turn: number;
  solid: boolean;
}

const reef = (
  id: string, asset: DeepReefAsset['asset'], x: number, z: number, width: number, height: number,
  depth: number, turn: number, { y = deepTerrainHeightAt(x, z) - 0.22, solid = false } = {},
): DeepReefAsset => ({ id, asset, pos: { x, y, z }, size: { x: width, y: height, z: depth }, turn, solid });

const slabTop = (id: string) => {
  const slab = columns.find((part) => part.id === id)!;
  return slab.pos.y + slab.height;
};

const reefAssets: readonly DeepReefAsset[] = [
  reef('deep-left-lip-rock', 'rock-pitted-b', -9.1, 12.5, 4.8, 4.1, 4.25, -0.54, { solid: true }),
  reef('deep-right-lip-rock', 'rock-pitted-b', 9.5, 14.7, 4.5, 3.9, 4.4, 0.85, { solid: true }),
  reef('deep-left-first-terrace', 'plateau-round', -13.1, -2.6, 9.0, 12.5, 7.4, 0.13,
    { y: deepTerrainHeightAt(-13.1, -2.6) - 3.1, solid: true }),
  reef('deep-right-first-terrace', 'plateau-round', 12.4, 3.8, 8.2, 8.4, 6.0, 0.62,
    { y: deepTerrainHeightAt(12.4, 3.8) - 1.9, solid: true }),
  reef('deep-west-scree', 'rock-pitted-b', -7.5, -1.3, 3.6, 2.8, 4.2, 0.14, { solid: true }),
  reef('deep-east-scree', 'rock-pitted-b', 7.4, -6.1, 3.4, 2.2, 4.0, -0.38, { solid: true }),
  reef('deep-rear-left-terrace', 'plateau-round', -11.5, -23, 9.5, 13.2, 7.0, 1.16, { solid: true }),
  reef('deep-rear-right-scree', 'rock-pitted-b', 10.8, -35.2, 7.0, 8.9, 6.7, -1.22, { solid: true }),
  reef('deep-broken-column-coral', 'coral-blue', -7.3, -10, 1.85, 2.2, 1.6, 0.82),
  reef('deep-far-coral', 'coral-blue', 7.8, -25.8, 1.9, 2.75, 2.3, 0.21),
  reef('deep-left-kelp', 'seaweed-green', -6.2, 11, 1.25, 2.15, 1.55, -0.37),
  reef('deep-west-kelp', 'seaweed-green', -6.2, -2.9, 1.35, 2.7, 1.8, 0.52),
  reef('deep-west-spire-kelp', 'seaweed-green', -4.45, -9.1, 1.25, 1.5, 1.65, 0.52),
  reef('deep-east-kelp', 'seaweed-green', 5.65, 4.8, 1.25, 2.6, 1.6, 0.55),
  reef('deep-left-table-kelp', 'seaweed-green', -8.4, 6.25, 1.45, 2.1, 1.45, 0.34, { y: slabTop('deep-left-rune-table') - 0.1 }),
  reef('deep-right-table-kelp', 'seaweed-green', 7.82, 9.65, 1.6, 2.3, 1.45, -0.67, { y: slabTop('deep-crystal-ledge') - 0.1 }),
  reef('deep-east-rim-kelp', 'seaweed-green', 10.85, -9, 1.4, 2.0, 1.45, -0.58, { y: slabTop('deep-right-rune-table') - 0.18 }),
];

const sharedReefLandmarks: readonly DeepReefAsset[] = [
  // Low-growing reef life on the entrance banks and canyon floor.
  reef('deep-entrance-blob', 'blob-green', 2.6, 12.1, 1.55, 0.86, 1.22, 0.5),
  reef('deep-west-bank-blob', 'blob-green', -4.3, 9.0, 1.55, 0.76, 1.28, -0.5),
  reef('deep-rift-bank-blob', 'blob-green', -3.1, -22.3, 1.48, 0.70, 1.16, 0.7),
  reef('deep-entrance-starfish', 'starfish', -1.85, 11.9, 0.77, 0.22, 0.75, 0.42,
    { y: deepTerrainHeightAt(-1.85, 11.9) - 0.035 }),
  reef('deep-east-bank-starfish', 'starfish', 3.1, 6.4, 0.68, 0.19, 0.64, -0.7,
    { y: deepTerrainHeightAt(3.1, 6.4) - 0.035 }),
  reef('deep-rift-bank-starfish', 'starfish', -2.65, -23.1, 0.70, 0.21, 0.68, 1.1,
    { y: deepTerrainHeightAt(-2.65, -23.1) - 0.035 }),
  reef('deep-pitted-flank', 'rock-pitted-a', -6.9, 19.4, 4.3, 3.15, 3.55, -0.15, { solid: true }),
  reef('deep-table-emblem', 'stone-emblem', -6.9, 8.1, 1.25, 1.23, 0.85, 0.4,
    { y: slabTop('deep-left-rune-table') - 0.18 }),
  reef('deep-crystal-shelf', 'cave-crystal', 8.1, 10.7, 3.7, 2.9, 2.9, -0.65,
    { y: slabTop('deep-crystal-ledge') - 0.42 }),
  // The larger silhouettes sit on the canyon shoulders, clear of the route and samples.
  reef('deep-east-plateau', 'plateau-a', 11.7, -12.8, 6.4, 4.1, 5.6, 0.65, { solid: true }),
  reef('deep-east-reef-arch', 'arch-large', 12.9, -19.6, 6.1, 5.8, 3.5, -0.62, { solid: true }),
  reef('deep-west-reef-arch', 'arch-small', -8.9, -26.7, 3.5, 3.05, 2.35, 0.36, { solid: true }),
  reef('deep-cave-mouth', 'cave-glow', -10.9, -25.2, 4.3, 3.55, 2.75, 0.61, { solid: true }),
  reef('deep-rear-gate', 'gate-ruin', 8.1, -33.5, 4.3, 4.85, 2.5, -0.62, { solid: true }),
];

function reefCollider({ id, pos, size }: DeepReefAsset): Collider {
  return {
    kind: 'cylinder', id, placementId: id, x: pos.x, z: pos.z,
    radius: Math.min(size.x, size.z) * 0.36, minY: pos.y, maxY: pos.y + size.y * 0.84,
  };
}


export type DeepAccentKind = 'pink-coral' | 'purple-coral' | 'blue-crystal' | 'gold-crystal';
export interface DeepDecoration {
  readonly pos: Vec3;
  readonly scale: Vec3;
  readonly turn: number;
}

// Clockwise contours viewed from above. The beveled front edge of the
// obelisk supports the flat rune panel between its shoulders.
const OUTLINE = [
  [-0.32, 0.5], [0.32, 0.5], [0.5, 0.26], [0.49, -0.29],
  [0.21, -0.5], [-0.28, -0.49], [-0.5, -0.21], [-0.5, 0.29],
] as const;

// Fractional height, width multiplier, depth multiplier, horizontal lean.
const PROFILES: Record<DeepStoneColumn['shape'], readonly (readonly [number, number, number, number])[]> = {
  spire: [[0, 1.14, 1.02, 0], [0.15, 0.93, 0.92, -0.04], [0.42, 0.88, 0.81, 0.05],
    [0.50, 0.73, 0.72, 0.08], [0.74, 0.64, 0.60, 0.12], [0.92, 0.34, 0.39, 0.19], [1, 0.07, 0.13, 0.26]],
  broken: [[0, 1.13, 1.12, 0], [0.24, 0.90, 0.86, 0], [0.53, 0.76, 0.75, -0.10],
    [0.75, 0.91, 0.89, -0.09], [1, 0.78, 0.77, -0.15]],
  obelisk: [[0, 0.67, 0.83, 0], [0.17, 0.77, 0.75, -0.08], [0.27, 0.49, 0.56, -0.03],
    [0.38, 0.59, 0.61, 0], [0.48, 1.03, 0.87, 0], [0.69, 1.03, 0.87, 0],
    [0.74, 0.77, 0.71, 0], [0.80, 1.18, 1.12, 0.02], [0.91, 1.23, 0.96, 0.01], [1, 0.49, 0.40, 0.06]],
  slab: [[0, 0.61, 0.60, 0], [0.30, 0.75, 0.72, 0.04], [0.83, 1.00, 1.02, 0.02],
    [0.97, 1.03, 1.02, 0], [1, 0.90, 0.90, 0]],
};

export const deepStoneSeed = (index: number) => index * 2.39996;

export function deepStoneRings(shape: DeepStoneColumn['shape'], seed = 0) {
  const profile = PROFILES[shape];
  return profile.map(([y, sx, sz, lean], ringIndex) => OUTLINE.map(([x, z], corner) => {
    const brokenTop = (shape === 'broken' && ringIndex === profile.length - 1) ? (Math.sin(corner * 1.6) - 1) * 0.075 : 0;
    const joint = (shape === 'spire' || shape === 'broken') && ringIndex !== 0
      ? Math.sin(ringIndex * 4.1 + corner * 3.4 + seed) * 0.067 : 0;
    return [x * sx + lean + joint, y + brokenTop + joint * 0.42, z * sz + joint];
  }));
}

// Flat colonies root just inside the stone. Interpolate the front and shoulder
// triangles instead of estimating the radius from the collider.
export function deepPlateCorals(): DeepDecoration[] {
  const random = mulberry32(9511);
  const colonies: DeepDecoration[] = [];
  for (const [index, stone] of columns.entries()) {
    if (stone.shape === 'obelisk') continue;
    const slab = stone.shape === 'slab';
    const rings = deepStoneRings(stone.shape, deepStoneSeed(index));
    const cos = Math.cos(stone.turn), sin = Math.sin(stone.turn);
    for (const face of [0, stone.pos.x < 0 ? 1 : 7, stone.pos.x < 0 ? 2 : 6]) {
      const flank = stone.id.endsWith('cliff-flank') && face === 0;
      if (!slab && !flank && random() < 0.38) continue;
      for (let group = 0; group < (slab || stone.height < 10 ? 1 : 2); group++) {
        const ring = slab ? 1 : flank ? group : group + (random() < 0.5 ? 0 : 2);
        const a = rings[ring][face], b = rings[ring][(face + 1) % rings[ring].length];
        const c = rings[ring + 1][face], d = rings[ring + 1][(face + 1) % rings[ring].length];
        const start = 0.08 + random() * 0.46;
        const centre = flank ? (group ? 0.06 : 0.51) : 0.19 + random() * 0.5;
        const count = 3 + Math.floor(random() * 4);
        for (let i = 0; i < count; i++) {
          const u = start + random() * 0.4;
          const v = centre + 0.25 * i / count + random() * 0.05;
          const t = Math.max(0, u + v - 1);
          const point = a.map((n, k) => n * (1 - u - v + t) + b[k] * (u - t) + c[k] * (v - t) + d[k] * t);
          const x = point[0] * stone.width, z = point[2] * stone.depth;
          const size = Math.min(stone.width * 0.24, 0.74) * (0.35 + random() * 0.8);
          colonies.push({
            pos: { x: stone.pos.x + x * cos + z * sin, y: stone.pos.y + point[1] * stone.height,
              z: stone.pos.z + z * cos - x * sin },
            scale: { x: size, y: size * (0.7 + random() * 0.6), z: size * 0.87 }, turn: random() * Math.PI * 2,
          });
        }
      }
    }
  }
  // Low rims around the crystal feet on top of the slabs leave their engravings clear.
  for (const { pos, kind, scale } of DEEP_ACCENTS) {
    if (pos.y - deepTerrainHeightAt(pos.x, pos.z) < 1) continue;
    const count = kind.endsWith('coral') ? 5 : 8;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4;
      const radius = scale.x * (0.22 + random() * 0.23);
      const size = 0.12 + random() * 0.28;
      colonies.push({
        pos: { x: pos.x + Math.cos(angle) * radius, y: pos.y + 0.039, z: pos.z + Math.sin(angle) * radius },
        scale: { x: size, y: size * 1.6, z: size * 0.86 }, turn: angle,
      });
    }
  }
  // Clip buried roots before batching and allow room to see each collectible.
  return colonies.filter(({ pos, scale }) =>
    pos.y > deepTerrainHeightAt(pos.x, pos.z) && pos.y < OCEAN_STAR.waterSurfaceY &&
    DEEP_PICKUP_SITES.every(({ x, z }) => Math.hypot(pos.x - x, pos.z - z) > scale.x + 0.85));
}

export interface DeepAccent extends DeepDecoration {
  readonly id: string;
  readonly kind: DeepAccentKind;
}

function accent(
  id: string, kind: DeepAccentKind, x: number, z: number, width: number, height: number, turn: number, slab?: string,
): DeepAccent {
  const y = slab ? slabTop(slab) - 0.035 : deepTerrainHeightAt(x, z) - 0.05;
  return { id, kind, pos: { x, y, z }, scale: { x: width, y: height, z: width }, turn };
}

export const DEEP_ACCENTS = [
  accent('deep-left-fan-coral', 'pink-coral', -8.48, 7.75, 1.78, 1.58, 0.5, 'deep-left-rune-table'),
  accent('deep-left-table-purple', 'purple-coral', -8.96, 6.15, 1.51, 1.55, -0.3, 'deep-left-rune-table'),
  accent('deep-coral-shelf', 'pink-coral', 5.36, 9.92, 1.70, 1.59, 1.5, 'deep-crystal-ledge'),
  accent('deep-right-rim-coral', 'purple-coral', 8.40, -6.52, 2.28, 2.33, 0.34, 'deep-right-rune-table'),
  accent('deep-entrance-coral', 'purple-coral', -4.28, 12.2, 1.37, 1.26, -0.9),
  accent('deep-west-coral', 'pink-coral', -6.2, 0.55, 1.92, 1.78, 0.45),
  accent('deep-obelisk-coral', 'pink-coral', 0.35, -12.05, 1.34, 1.55, -1.0),
  accent('deep-approach-pink', 'pink-coral', -4.6, 9.7, 1.58, 1.36, 0.52),
  accent('deep-column-pink', 'pink-coral', -3.85, -23.1, 1.67, 1.63, -0.15),
  accent('deep-fissure-coral', 'purple-coral', 2.3, -25.5, 1.57, 1.55, 0.56),
  accent('deep-arch-purple', 'purple-coral', 2.72, -4.5, 1.16, 1.46, -0.47),
  accent('deep-left-table-fringe', 'purple-coral', -6.28, 6.46, 0.97, 0.82, 0.2, 'deep-left-rune-table'),
  accent('deep-right-table-fringe', 'purple-coral', 7.52, 11.15, 1.12, 0.86, 0.63, 'deep-crystal-ledge'),
  accent('deep-rift-purple', 'purple-coral', 6.15, -33.4, 1.41, 1.64, 0.81),

  accent('deep-left-table-blue', 'blue-crystal', -6.78, 5.95, 1.16, 1.46, 0.36, 'deep-left-rune-table'),
  accent('deep-right-shelf-blue', 'blue-crystal', 6.76, 8.9, 1.32, 2.05, -0.54, 'deep-crystal-ledge'),
  accent('deep-right-rim-blue', 'blue-crystal', 10.37, -8.95, 1.31, 1.91, 0.56, 'deep-right-rune-table'),
  accent('deep-arch-blue', 'blue-crystal', 6.95, -1.0, 0.94, 1.50, 0.10),
  accent('deep-obelisk-blue', 'blue-crystal', -0.02, -11.42, 1.30, 2.08, -0.63),
  accent('deep-west-blue', 'blue-crystal', -5.18, -5.75, 0.97, 1.66, 0.70),
  accent('deep-fissure-blue', 'blue-crystal', 3.05, -22.95, 1.13, 1.39, 1.05),
  accent('deep-rear-blue', 'blue-crystal', 5.92, -35.9, 1.20, 2.30, 0.14),

  accent('deep-yellow-crystal-cluster', 'gold-crystal', 6.68, 10.87, 1.51, 1.64, 0.32, 'deep-crystal-ledge'),
  accent('deep-left-table-gold', 'gold-crystal', -5.95, 7.65, 0.72, 0.76, -0.57, 'deep-left-rune-table'),
  accent('deep-right-rim-gold', 'gold-crystal', 8.26, -8.7, 0.85, 1.02, 0.25, 'deep-right-rune-table'),
  accent('deep-entrance-gold', 'gold-crystal', 4.65, 7.2, 0.88, 0.78, -0.86),
  accent('deep-arch-gold', 'gold-crystal', 7.74, -1.62, 1.04, 0.97, 0.60),
  accent('deep-obelisk-gold', 'gold-crystal', -3.68, -12.36, 0.94, 0.94, -0.15),
  accent('deep-west-gold', 'gold-crystal', -4.9, -22.6, 0.79, 1.17, -1.07),
  accent('deep-fissure-gold', 'gold-crystal', 6.55, -30.2, 0.85, 1.21, 0.47),
] as const;

export const DEEP_RUIN_ARCH = {
  x: 5.08, z: -2.55, rotation: -0.16, innerRadius: 1.71, outerRadius: 2.46, springHeight: 2.57, depth: 1.32,
  stones: 9,
} as const;

export function deepArchPart(localX: number): Vec3 {
  const { x, z, rotation } = DEEP_RUIN_ARCH;
  const wx = x + localX * Math.cos(rotation);
  const wz = z - localX * Math.sin(rotation);
  return { x: wx, y: deepTerrainHeightAt(wx, wz), z: wz };
}

export const DEEP_LANDMARK_GROUPS = {
  'broken-column-field': { route: [[-3.7, -18], [-3.5, -26.3], [-7.1, -26.45]] },
  'ruin-arch': { route: [[5.1, 0.3], [5.1, -5], [2.0, -4.9], [2, 0.3], [5.1, 0.3]] },
  'abyssal-fissure': { route: [[2.5, -23.1], [-1.1, -28], [-1.1, -33.3], [0.5, -35], [6.6, -35], [6.6, -30.5]] },
  'luminous-fungi': { route: [[-3.4, 6], [-4.35, 4.25], [-7.5, 4.2], [-7.5, 2.45], [-3.4, 2.1], [-3.4, 6]] },
} as const;

export const DEEP_FUNGUS_PATCHES = [
  [-6.45, 4.42, 1.1], [-5.48, 3.7, 1.25], [-5.82, 4.85, 0.83], [-4.97, 3.12, 0.95],
  [-6.13, 3.1, 0.78], [-5.16, 5.29, 0.69], [-6.89, 2.85, 0.83], [-6.9, 5.22, 0.7],
] as const;

export const DEEP_CRYSTAL_SPILL_SITES = [
  { x: 8.1, z: 10.7, lift: 3.6, color: 0x4ad4ff, radius: 4.4, power: 0.34 },
  { x: -10.4, z: -25.2, lift: 1.4, color: 0x52e0ff, radius: 4.8, power: 0.40 },
] as const;

export const LIYAYU = {
  length: 1.08,
  radius: 0.51,
  height: 0.37,
  hover: 0.30,
  maxHover: 0.45,
  battleLift: 0.36,
  // The normalized GLB's belly, fins and tail sweep fit inside this footprint.
  bellyY: -0.052,
  halfWidth: 0.41,
  tailZ: -0.52,
  noseZ: 0.49,
  head: [0, 0.21, 0.35],
} as const;

export const DEEP_WILD_SLOTS = [
  { id: 'west-shelf', habitat: 'shelf', x: -2.10, z: 16.52, lift: 0.71, heading: 1.22 },
  { id: 'east-shelf', habitat: 'shelf', x: -2.6, z: 15.15, lift: 0.80, heading: 1.00 },
  { id: 'shelf-crest', habitat: 'shelf', x: -3.76, z: 15.52, lift: 1.29, heading: 1.31 },
  { id: 'shelf-channel', habitat: 'shelf', x: -2.90, z: 13.80, lift: 0.96, heading: 0.95 },
  { id: 'ruins-entry', habitat: 'ruins', x: -0.43, z: -16.45, lift: 0.82, heading: 1.05 },
  { id: 'outer-columns', habitat: 'ruins', x: 0.74, z: -18.7, lift: 1.05, heading: -0.68 },
  { id: 'rift-west', habitat: 'rift', x: -2.62, z: -26.3, lift: 0.90, heading: -0.3 },
  { id: 'rift-end', habitat: 'rift', x: 0.18, z: -36.3, lift: 0.70, heading: 0.1 },
] as const;

export const DEEP_PICKUP_REACH = 3.2;
export const DEEP_PICKUP_SITES = [
  { id: 'canyon-shard', x: -1.00, z: 12.1, color: 0x66d9ff },
  { id: 'luminous-spore', x: -4.57, z: 4.40, color: 0x9effc9 },
  { id: 'abyssal-gold', x: 2.40, z: -20.55, color: 0xffd06f },
] as const satisfies readonly { id: DeepSampleId; x: number; z: number; color: number }[];

export const DEEP_ECOLOGY_BANDS = [
  { id: 'entrance-shelf', minZ: 6, maxZ: 21, sourceMinZ: 1, sourceMaxZ: 21, offsets: [2.9, 8.1], grass: 34, worms: 8 },
  { id: 'canyon-shelves', minZ: -16, maxZ: 6, sourceMinZ: -8, sourceMaxZ: 1, offsets: [2.9, 8.3], grass: 39, worms: 12 },
  { id: 'abyssal-bed', minZ: -38, maxZ: -16, sourceMinZ: -38, sourceMaxZ: -8, offsets: [2.6, 8.4], grass: 31, worms: 12 },
] as const;

// The same horizontal footprint is counted in both scenes. It spans the playable canyon habitats.
export const DEEP_SEABED_SCATTER_AREA = { minX: -12, maxX: 12, minZ: -38, maxZ: 21 } as const;
const DEEP_OUTER_ECOLOGY = [
  { minX: -18.8, maxX: -12, minZ: -38, maxZ: 26 },
  { minX: 12, maxX: 18.8, minZ: -38, maxZ: 26 },
  { minX: -14, maxX: 14, minZ: -46.2, maxZ: -38 },
  { minX: -14, maxX: 14, minZ: 21, maxZ: 36.8 },
] as const;

function buildDeepSeabedProps(shallow: OceanStarWorld, colliders: Collider[], steps: WalkStep[]): Placement[] {
  const { minX, maxX } = DEEP_SEABED_SCATTER_AREA;
  const random = mulberry32(81082);
  const halfTerrain = DEEP_WATER.terrainSizeM / 2;
  const props = shallow.placements.filter(({ anchor, pos }) => !anchor && Math.max(Math.abs(pos.x), Math.abs(pos.z)) < halfTerrain);
  const localProps = props.filter(({ tier }) => tier !== 'far');
  const protectedSites = [
    ...DEEP_PICKUP_SITES.map(({ x, z }) => ({ x, z, radius: 0.85 })),
    ...DEEP_FUNGUS_PATCHES.map(([x, z]) => ({ x, z, radius: 0.47 })),
    ...DEEP_ACCENTS.filter(({ pos }) => pos.y - deepTerrainHeightAt(pos.x, pos.z) < 0.75)
      .map(({ pos, scale }) => ({ x: pos.x, z: pos.z, radius: Math.min(1.1, scale.x * 0.40) })),
    ...steps.map(({ cx, cz, halfX, halfZ }) => ({ x: cx, z: cz, radius: Math.hypot(halfX, halfZ) })),
    ...colliders.map((collider) => collider.kind === 'box'
      ? { x: collider.cx, z: collider.cz, radius: Math.min(collider.halfX, collider.halfZ) }
      : { x: collider.x, z: collider.z, radius: collider.radius }),
  ];
  const seagrass = localProps.filter(({ kind }) => kind === 'seagrass-blade');
  const worms = localProps.filter(({ kind, variant }) => kind === 'small-coral' && variant === 3);
  const placements: Placement[] = [];
  const canPlace = (x: number, z: number, clearance: number) =>
    !protectedSites.some((site) => Math.hypot(x - site.x, z - site.z) < site.radius + clearance) &&
    !placements.some(({ pos }) => Math.hypot(x - pos.x, z - pos.z) < clearance);
  const place = (source: Placement, id: string, x: number, z: number, scale: number, tier: Placement['tier'], bandId?: string) => {
    placements.push({
      ...source, id, role: 'deco', tier, biome: 'core', bandId,
      pos: { x, y: deepTerrainHeightAt(x, z), z },
      scale: { x: source.scale.x * scale, y: source.scale.y * scale, z: source.scale.z * scale },
      size: { x: source.size.x * scale, y: source.size.y * scale, z: source.size.z * scale },
    });
  };
  const used = new Set<Placement>();
  for (const [index, band] of DEEP_ECOLOGY_BANDS.entries()) {
    const { sourceMinZ, sourceMaxZ, minZ, maxZ, offsets } = band;
    const samples = localProps.filter(({ pos }) => pos.x >= minX && pos.x < maxX && pos.z >= sourceMinZ && pos.z < sourceMaxZ);
    for (const sample of samples) used.add(sample);
    for (const [pool, count] of [[seagrass, band.grass], [worms, band.worms]] as const) {
      const countInBand = samples.filter((sample) => pool.includes(sample)).length;
      for (let i = countInBand; i < count; i++) samples.push(pool[(index * 29 + i * 7) % pool.length]);
    }
    for (const [i, sample] of samples.entries()) {
      const isSmall = sample.kind === 'pebble' || sample.kind === 'seashell';
      const isRock = sample.kind === 'boulder-grey' || sample.kind === 'boulder-blue';
      const footprint = isSmall ? 0.15 : isRock ? 0.54 : 0.26;
      const scale = isRock ? 0.68 : 1.0;
      const xFraction = clamp(Math.abs(sample.pos.x) / maxX, 0, 1);
      const zFraction = (sample.pos.z - sourceMinZ) / (sourceMaxZ - sourceMinZ);
      const side = sample.pos.x < 0 ? -1 : 1;
      const offset = (isSmall ? offsets[0] - 0.95 : offsets[0]) + (offsets[1] - offsets[0]) * xFraction;
      for (let attempt = 0; attempt < 40; attempt++) {
        const z = minZ + (attempt === 0 && zFraction >= 0 && zFraction < 1 ? zFraction : random()) * (maxZ - minZ);
        const across = attempt === 0 ? side * offset : (random() < 0.5 ? side : -side) *
          (offsets[0] + random() * (offsets[1] - offsets[0] + 0.6));
        const x = deepChannelCenter(z) + across;
        if (z < DEEP_FISSURE.headZ && z > DEEP_FISSURE.tailZ && Math.abs(x - deepFissureCenter(z)) < 1.5) continue;
        if (!canPlace(x, z, footprint)) continue;
        place(sample, `${band.id}:${i}`, x, z, scale, 'near', sample.kind === 'seagrass-blade' ? band.id : undefined);
        break;
      }
    }
  }

  // Continue the shared scatter onto the submerged shoulders using the rest of the equal-area shallow reef.
  for (const [index, sample] of props.entries()) {
    if (used.has(sample)) continue;
    const { x: sourceX, z: sourceZ } = sample.pos;
    const side = Math.abs(sourceX) >= Math.abs(sourceZ) ? (sourceX < 0 ? 0 : 1) : (sourceZ < 0 ? 2 : 3);
    for (let attempt = 0; attempt < 32; attempt++) {
      const outer = DEEP_OUTER_ECOLOGY[(side + attempt) % DEEP_OUTER_ECOLOGY.length];
      const x = outer.minX + (outer.maxX - outer.minX) * random();
      const z = outer.minZ + (outer.maxZ - outer.minZ) * random();
      const y = deepTerrainHeightAt(x, z);
      const relief = Math.max(Math.abs(y - deepTerrainHeightAt(x + 0.45, z)), Math.abs(y - deepTerrainHeightAt(x, z + 0.45)));
      if (y > 10.5 || relief > 0.92 || !canPlace(x, z, 0.42)) continue;
      place(sample, `deep-outer:${index}`, x, z, 0.82, sample.tier === 'far' ? 'far' : 'mid');
      break;
    }
  }
  // Discontinuous drifts on the sand leave the centreline and interaction sites clear.
  const rubble = localProps.filter(({ kind }) => kind === 'pebble');
  const shells = localProps.filter(({ kind }) => kind === 'seashell');
  for (let drift = 0; drift < 30; drift++) {
    const head = 18 - drift * 1.85 + random();
    const side = drift % 2 ? -1 : 1;
    const bank = 1.55 + random() * 1.45;
    for (let i = 0; i < 7; i++) {
      const z = head + random() * 1.85;
      const x = deepChannelCenter(z) + side * (bank + (random() - 0.5) * 1.25);
      if (!canPlace(x, z, 0.19) || (z < DEEP_FISSURE.headZ && Math.abs(x - deepFissureCenter(z)) < 1.5)) continue;
      const pool = i === 0 ? shells : i < 3 ? seagrass : rubble;
      const size = pool === shells ? 0.86 : 0.38 + random() * 0.42;
      place(pool[Math.floor(random() * pool.length)], `drift-${drift}-${i}`, x, z, size, 'near');
    }
  }
  // Move blades rooted inside a limestone block to its margin. Leave the
  // stone anchors intact, including the one beside the entrance fan coral.
  const blocks = placements.filter((p) => p.kind === 'boulder-grey' && p.tier === 'near');
  for (const blade of placements.filter((p) => p.kind === 'seagrass-blade' && p.tier === 'near')) {
    for (const { pos, scale } of blocks) {
      const dx = blade.pos.x - pos.x, dz = blade.pos.z - pos.z;
      const r = Math.max(scale.x, scale.z);
      if (Math.hypot(dx, dz) >= r) continue;
      const angle = Math.atan2(dz, dx);
      for (const turn of [0, 0.5, -0.5, 1, -1]) {
        const x = pos.x + (r + 0.26) * Math.cos(angle + turn);
        const z = pos.z + (r + 0.26) * Math.sin(angle + turn);
        if (!canPlace(x, z, 0.21) || Math.abs(x - deepChannelCenter(z)) < 1.6 ||
            (z < DEEP_FISSURE.headZ && Math.abs(x - deepFissureCenter(z)) < 1.5)) continue;
        blade.pos = { x, y: deepTerrainHeightAt(x, z), z };
        break;
      }
    }
  }
  // Keep every original stone anchor. Small chips collect around exposed stones
  // caught by coral and seagrass, without disturbing the layout RNG above.
  const driftRng = mulberry32(119);
  const cover = placements.filter(({ kind }) => kind === 'seagrass-blade' || kind.includes('coral'));
  const seeds = placements.filter(({ kind, pos, scale, tier }) =>
    kind === 'pebble' && tier === 'near' && scale.x > 0.54 &&
    cover.some(({ pos: q }) => Math.hypot(q.x - pos.x, q.z - pos.z) < 0.95));
  // Shuffle before capping the combined triangle budget across all three bands.
  for (let i = seeds.length - 1; i > 0; i--) {
    const j = Math.floor(driftRng() * (i + 1));
    [seeds[i], seeds[j]] = [seeds[j], seeds[i]];
  }
  let chips = 0;
  for (const seed of seeds) {
    if (chips >= 96 || driftRng() < 0.24) continue;
    const direction = driftRng() * Math.PI * 2;
    const count = 2 + Math.floor(driftRng() * 3);
    for (let i = 0; i < count && chips < 96; i++) {
      const angle = direction + (driftRng() - 0.5) * 3.6;
      const r = 0.23 * seed.scale.x + 0.10 + driftRng() * 0.31;
      const x = seed.pos.x + r * Math.cos(angle), z = seed.pos.z + r * Math.sin(angle);
      if (!canPlace(x, z, 0.16) || deepTerrainMaterialWeightsAt(x, z).rock > 0.1 ||
          (z < DEEP_FISSURE.headZ && Math.abs(x - deepFissureCenter(z)) < 1.5)) continue;
      const source = rubble[Math.floor(driftRng() * rubble.length)];
      const scale = (0.21 + 0.26 * driftRng() ** 2) / source.scale.x;
      const id = `reef-chip-${++chips}`;
      place({ ...source, name: id, rotY: driftRng() * Math.PI * 2 }, id, x, z, scale, 'near');
    }
  }
  return placements;
}

type RuneStroke = readonly (readonly [u: number, v: number])[];

export interface DeepWaterRune {
  id: string;
  position: Vec3;
  plane: 'stone-face' | 'stone-top';
  rotationY: number;
  scale: number;
  strokes: readonly RuneStroke[];
  /** The look lane can use this anchor to attach cyan emission. */
  emissionColor?: number;
}

const fishGlyph: readonly RuneStroke[] = [
  [[-1, 0.02], [0.73, 0.03]],
  [[-1, 0.02], [-0.69, 0.25], [-0.72, -0.21], [-1, 0.02]],
  [[-0.52, 0.31], [-0.38, 0.02], [-0.53, -0.25]],
  [[-0.25, 0.41], [0.00, 0.02], [-0.20, -0.34]],
  [[0.07, 0.45], [0.30, 0.03], [0.12, -0.35]],
  [[0.36, 0.42], [0.93, 0.20], [0.96, -0.06], [0.68, -0.28], [0.36, 0.42]],
  [[0.68, 0.15], [0.76, 0.12], [0.77, 0.04], [0.70, 0.02], [0.65, 0.08], [0.68, 0.15]],
];

const obelisk = columns[0];
export const DEEP_WATER_RUNES: readonly DeepWaterRune[] = [
  {
    id: 'deep-obelisk-rune',
    position: {
      x: obelisk.pos.x,
      y: obelisk.pos.y + obelisk.height * 0.58,
      z: obelisk.pos.z + obelisk.depth * 0.435 + 0.015,
    },
    plane: 'stone-face', rotationY: 0, scale: 1.61, emissionColor: 0x42f7e8,
    strokes: [
      [[0, 0.92], [0.28, 0.60], [0, 0.30], [-0.28, 0.60], [0, 0.92]],
      [[0, 0.28], [0.32, -0.10], [0, -0.48], [-0.32, -0.10], [0, 0.28]],
      [[0, -0.48], [0, -1.02]],
      [[-0.62, 0.42], [-0.55, -0.08], [-0.31, -0.43], [0, -0.60], [0.31, -0.43], [0.55, -0.08], [0.62, 0.42]],
    ],
  },
  { id: 'deep-left-table-engraving', position: { x: -7.35, y: slabTop('deep-left-rune-table') + 0.008, z: 7.10 },
    plane: 'stone-top', rotationY: -0.20, scale: 1.38, strokes: fishGlyph },
  { id: 'deep-right-table-engraving', position: { x: 9.68, y: slabTop('deep-right-rune-table') + 0.008, z: -8.30 },
    plane: 'stone-top', rotationY: 0.48, scale: 1.6, strokes: fishGlyph },
];

export function buildDeepWaterWorld(shallow = buildOceanStarWorld()): OceanStarWorld {
  const colliders: Collider[] = columns.map(({ id, pos, width, depth, height, shape, turn }) => shape === 'slab' ? {
    kind: 'box', id, placementId: id, cx: pos.x, cz: pos.z, rotY: turn,
    halfX: width * 0.40, halfZ: depth * 0.39, minY: pos.y, maxY: pos.y + height,
  } : {
    kind: 'cylinder', id, placementId: id, x: pos.x, z: pos.z,
    radius: Math.min(width, depth) * 0.43, minY: pos.y, maxY: pos.y + height,
  });
  colliders.push(...reefAssets.filter(({ solid }) => solid).map(reefCollider));
  const { innerRadius, outerRadius, springHeight, depth, rotation } = DEEP_RUIN_ARCH;
  const legX = (innerRadius + outerRadius) * 0.5;
  for (const sign of [-1, 1]) {
    const pos = deepArchPart(sign * legX);
    const id = `deep-arch-leg-${sign}`;
    colliders.push({
      kind: 'box', id, placementId: id, cx: pos.x, cz: pos.z, rotY: rotation,
      halfX: (outerRadius - innerRadius) * 0.56, halfZ: depth * 0.48, minY: pos.y - 0.15,
      maxY: deepArchPart(0).y + springHeight + 0.90,
    });
  }
  const arch = deepArchPart(0);
  colliders.push({
    kind: 'box', id: 'deep-arch-crown', placementId: 'deep-arch-crown', cx: arch.x, cz: arch.z, rotY: rotation,
    halfX: innerRadius * 0.72, halfZ: depth * 0.48, minY: arch.y + springHeight + innerRadius * 0.74,
    maxY: arch.y + springHeight + outerRadius,
  });
  const { x, z, width, run, rises } = DEEP_WATER.stairway;
  const steps: WalkStep[] = rises.map((rise, i) => {
    const cz = z - i * run;
    return {
      tag: 'terrace-step', id: `deep-stair-${i + 1}`, cx: x, cz, rotY: 0,
      halfX: width / 2, halfZ: run / 2, topY: deepTerrainHeightAt(x, cz) + rise,
    };
  });
  const spawn = DEEP_WATER.spawn;
  const bubbleSources = buildDeepBubbleSources();
  const placements = buildDeepSeabedProps(shallow, colliders, steps);
  // The hand-placed shoulder landmarks leave the seeded ecology and fish routes in place.
  colliders.push(...sharedReefLandmarks.filter(({ solid }) => solid).map(reefCollider));
  const suspendedAnchor = (anchor: Vec3, index: number, lift: number): Vec3 => {
    const band = DEEP_ECOLOGY_BANDS[index % DEEP_ECOLOGY_BANDS.length];
    const z = (band.minZ + band.maxZ) * 0.5 + Math.sin(anchor.z * 0.43 + index * 2.4) * (band.maxZ - band.minZ) * 0.43;
    const x = deepChannelCenter(z) + Math.sin(anchor.x * 0.55) * 7.2;
    return { x, y: deepTerrainHeightAt(x, z) + lift, z };
  };
  return {
    id: DEEP_WATER.id,
    terrainHeight: deepTerrainHeightAt,
    swimBounds: null,
    placements,
    colliders, steps,
    anchors: {} as OceanStarWorld['anchors'],
    spawn: { ...spawn, y: deepTerrainHeightAt(spawn.x, spawn.z) },
    proximityLandmarks: [],
    biomes: BIOME_SPECS,
    atmosphere: {
      bubbleColumns: bubbleSources.map(({ x, z, y, spanY, count }) => ({ x, z, minY: y, spanY, count })),
      bubbleCount: bubbleSources.reduce((total, source) => total + source.count, 0),
      fishCount: DEEP_FISH_SCHOOLS.reduce((total, school) => total + school.count, 0),
      moteCount: DEEP_WATER_LIFE.motes.count,
    },
    ecology: {
      fishSchools: DEEP_FISH_SCHOOLS, smallFishShoals: DEEP_SMALL_FISH_SHOALS,
      jellyfish: shallow.ecology.jellyfish.map((spec, index) => ({
        ...spec, anchor: suspendedAnchor(spec.anchor, index, 5.5 + index % 5 * 1.5), scale: spec.scale * 0.78,
        tintMix: 0.62 + spec.tintMix * 0.36, depthLayer: 'deep',
      })),
      algaeRibbons: shallow.ecology.algaeRibbons.map((spec, index) => ({
        ...spec, anchor: suspendedAnchor(spec.anchor, index, 1.8 + index % 4 * 1.2), length: spec.length * 0.82,
        tintMix: 0.60 + spec.tintMix * 0.38,
      })),
      seagrassBands: DEEP_ECOLOGY_BANDS.map((band, index): SeagrassBandSpec => ({
        id: band.id, biome: 'core', zone: 'deep-reef', phaseOffset: index * 1.8, swayAmp: 0.23,
        flowDir: SEABED_CURRENT_DIR,
        points: placements.filter((prop) => prop.bandId === band.id)
          .map(({ pos, scale }) => ({ x: pos.x, z: pos.z, scale: scale.x })),
      })),
      bubbleSources,
      coralPulse: CORAL_PULSE_SPEC, waterDepthBands: WATER_DEPTH_BANDS, currentDir: SEABED_CURRENT_DIR,
    },
  };
}

export const DEEP_WATER_LANDMARKS = { columns, reefAssets: [...reefAssets, ...sharedReefLandmarks], runes: DEEP_WATER_RUNES };

export const DEEP_CONTACT_SEAMS = [
  [-8.1, 11.3, 4.1, 1.45, -0.48], [8.0, 13.7, 4.0, 1.45, 0.71],
  [-7.4, 7.0, 4.8, 1.6, 0.2], [6.6, 9.7, 4.2, 1.52, 0.18],
  [-8.2, -2.1, 5.1, 1.7, -1.45], [8.9, -5.1, 4.6, 1.5, -1.30],
  [-7.1, -23.3, 4.8, 1.9, -0.64], [8.4, -27.2, 4.6, 1.8, -0.52],
].map(([x, z, length, depth, rotY]) => ({ x, z, length, depth, rotY }));

export const DEEP_WATER_LOOK_VIEWS = {
  landscape: { from: [0.75, -5.8, 24.4], to: [0.4, -8.6, -14], fov: 46 },
  portrait: { from: [5.8, -6.3, 25.8], to: [0.8, -9.1, -13], fov: 62 },
} as const;

export const DEEP_WATER_DELIVERY_VIEWS = {
  overview: { from: [0.8, -9.45, 20.2], to: [0.05, -15.0, -9.2], fov: 56 },
  wall: { from: [-9, -8.8, 4], to: [-15, -8.6, -1], fov: 62 },
  seabed: { from: [0.95, -13.2, -0.5], to: [-5.3, -17.65, -7.2], fov: 57 },
} as const;

export const DEEP_WATER_CAPTURE_VIEWS = {
  '01-overview': DEEP_WATER_LOOK_VIEWS.portrait,
  '02-obelisk': { from: [1.7, -12.3, 1], to: [-1.25, -13.7, -13], fov: 55 },
  '03-coral-crystals': { from: [3.2, -9.7, 17.2], to: [6.0, -12.2, 9.2], fov: 49 },
  '04-pickup': { from: [0.5, -12.75, 17.1], to: [-1.0, -14.25, 12.1], fov: 52 },
  landscape: DEEP_WATER_LOOK_VIEWS.landscape,
  floor: { from: [1.8, -18.6, -12], to: [0.5, -23, -31], fov: 53 },
  surface: { from: [-3.4, -9.6, 7.5], to: [0.5, 1.2, -15], fov: 54 },
} as const;

// Looks through the shallows' illuminated surface window at the deep surface shot's FOV.
export const SHALLOW_SURFACE_CAPTURE_VIEW = { from: [-3.4, 12, 7.5], to: [-3.4, 27.3, 20.4], fov: 54 } as const;

export const DEEP_WATER_LIFE = {
  sunPosition: [-23, 123.7, 29],
  shafts: [
    // Frame the obelisk cleanly on east & west shoulders without washing out the rune face
    { x: 2.8, z: -12.6, bottom: -24.8, radius: 1.38, tilt: 0.13, strength: 1.56 },
    { x: 7.0, z: -13.8, bottom: -26.0, radius: 1.42, tilt: 0.115, strength: 1.48 },
    { x: -7.4, z: -4.2, bottom: -24.2, radius: 1.18, tilt: 0.10, strength: 1.44 },
    // Entrance flanking beam & crystal ledge diagonal accent
    { x: -5.4, z: 6.2, bottom: -17.8, radius: 1.12, tilt: 0.115, strength: 1.24 },
    { x: 5.8, z: 4.0, bottom: -21.0, radius: 1.14, tilt: 0.105, strength: 1.28 },
    // Pillar forest & broken-column deep shafts
    { x: -4.2, z: -22.6, bottom: -27.8, radius: 1.22, tilt: 0.14, strength: 1.46 },
    { x: 1.6, z: -24.4, bottom: -28.0, radius: 1.12, tilt: 0.125, strength: 1.34 },
    // Abyssal fissure & far canyon veil beams
    { x: 5.2, z: -29.0, bottom: -28.6, radius: 1.06, tilt: 0.155, strength: 1.36 },
    { x: -4.8, z: -33.4, bottom: -28.4, radius: 0.92, tilt: 0.08, strength: 1.30 },
  ],
  shaftPriority: [0, 3, 8, 5, 7, 12, 22, 10, 14, 18],
  shaftSpread: { x: 0.60, z: 0.83, offsetZ: -8 },
  motes: { count: 384, halfWidth: 11, maxLift: 19 },
  bubbleVents: [
    { x: -4.8, z: 13.3, spanY: 15, count: 18, biome: 'south' },
    { x: 4.6, z: 6.5, spanY: 17, count: 17, biome: 'east' },
    { x: -6.9, z: 1.2, spanY: 17, count: 17, biome: 'core' },
    { x: 2.2, z: -6.5, spanY: 20, count: 20, biome: 'core', sand: true },
    { x: 1.9, z: -17.1, spanY: 26, count: 19, biome: 'north' },
    { x: -3.3, z: -33.2, spanY: 28, count: 19, biome: 'north' },
    { x: -6.0, z: 8.6, spanY: 16.0, count: 10, biome: 'south' },
    { x: 5.2, z: 0.1, spanY: 24.0, count: 11, biome: 'east' },
    { x: -4.7, z: -17.7, spanY: 28.0, count: 12, biome: 'north' },
    { x: 6.4, z: -31.2, spanY: 31.5, count: 12, biome: 'north' },
    { x: 2.9, z: 9.6, spanY: 12.0, count: 10, biome: 'south', sand: true },
    { x: -3.8, z: -4.7, spanY: 18.0, count: 12, biome: 'core', sand: true },
    { x: 4.8, z: -11.1, spanY: 22.0, count: 10, biome: 'east' },
    { x: -3.1, z: -26.4, spanY: 22.0, count: 9, biome: 'north', sand: true },
  ],
} as const;

export function buildDeepGodRayLayout(): ReturnType<typeof buildVolumetricGodRayLayout> {
  const source = buildVolumetricGodRayLayout();
  const { shaftPriority, shafts: featured, shaftSpread } = DEEP_WATER_LIFE;
  const priorities = new Set<number>(shaftPriority);
  const ordered = [...shaftPriority.map((index) => source.shafts[index]), ...source.shafts.filter((shaft) => !priorities.has(shaft.id))];
  const shafts = ordered.map((shaft, id) => {
    const site = featured.at(id);
    const x = site?.x ?? shaft.pos[0] * shaftSpread.x;
    const z = site?.z ?? shaft.pos[2] * shaftSpread.z + shaftSpread.offsetZ;
    const startY = site ? OCEAN_STAR.waterSurfaceY : shaft.startY;
    const bottom = site?.bottom ?? deepTerrainHeightAt(x, z) + 0.6;
    const height = Math.max(11, startY - bottom);
    return {
      ...shaft, id, pos: [x, startY - height * 0.5, z] as [number, number, number], startY, height,
      diameterScale: site?.radius ?? shaft.diameterScale * 0.74,
      rotX: site?.tilt ?? shaft.rotX,
      rotZ: site ? -site.tilt * 0.51 : shaft.rotZ,
      intensity: site?.strength ?? shaft.intensity * 0.39,
      colorTemp: clamp(shaft.colorTemp * 0.48 - 0.55, -1, 1),
    };
  });
  // Sample the actual tilted canyon beams, including their submerged lower halves.
  // Motes stay ordered by shaft so each quality tier can draw a contiguous prefix.
  const random = mulberry32(9503);
  const dustMotes = shafts.slice(0, shaftPriority.length).flatMap((shaft) => {
    const count = shaft.id < 5 ? 60 : 28;
    return Array.from({ length: count }, (_, i) => {
      const fraction = (i + random()) / count;
      const h = (fraction - 0.5) * shaft.height * 0.94;
      const radius = Math.sqrt(random()) * shaft.diameterScale * (1.35 - fraction * 0.7);
      const theta = random() * 2 * Math.PI;
      const x = radius * Math.cos(theta);
      const z = radius * Math.sin(theta);
      const y = x * Math.sin(shaft.rotZ) + h * Math.cos(shaft.rotZ);
      return {
        shaftId: shaft.id, x: shaft.pos[0] + x * Math.cos(shaft.rotZ) - h * Math.sin(shaft.rotZ),
        y: shaft.pos[1] + y * Math.cos(shaft.rotX) - z * Math.sin(shaft.rotX),
        z: shaft.pos[2] + y * Math.sin(shaft.rotX) + z * Math.cos(shaft.rotX),
        size: 0.032 + random() * 0.052, phase: random() * Math.PI * 2,
        twinkleHz: 0.28 + random() * 0.57, warmth: 0.14 + random() * 0.42,
      };
    });
  });
  return { shafts, dustMotes, stats: analyzeGodRayLayout(shafts, dustMotes.length) };
}

export interface DeepBiolumSpore extends Vec3 {
  tint: 'mint' | 'aqua' | 'gold' | 'orchid' | 'rose';
  size: number;
  phase: number;
  freq: number;
  riseSpeed: number;
  driftAmp: number;
  hero: boolean;
}

export function buildDeepBiolumSporeLayout(): DeepBiolumSpore[] {
  const rng = mulberry32(12101);
  const seeds: DeepBiolumSpore[] = [];
  const addSpore = (
    x: number, y: number, z: number, tint: DeepBiolumSpore['tint'],
    size: number, riseSpeed: number, driftAmp: number, hero: boolean,
  ) => {
    seeds.push({
      x, y, z, tint, size,
      phase: rng() * Math.PI * 2,
      freq: 0.24 + rng() * 0.44,
      riseSpeed, driftAmp, hero,
    });
  };

  for (const [x, z, scale] of DEEP_FUNGUS_PATCHES) {
    const baseY = deepTerrainHeightAt(x, z);
    for (let i = 0; i < 8; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = rng() * 1.15 * scale;
      const tint = rng() < 0.72 ? 'mint' : 'aqua';
      addSpore(
        x + Math.cos(angle) * radius,
        baseY + 0.35 + rng() * 3.4,
        z + Math.sin(angle) * radius,
        tint,
        0.068 + rng() * 0.065,
        0.18 + rng() * 0.16,
        0.22 + rng() * 0.18,
        i < 3,
      );
    }
  }

  for (const { kind, pos, scale } of DEEP_ACCENTS) {
    if (kind !== 'blue-crystal' && kind !== 'gold-crystal') continue;
    for (let i = 0; i < 5; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = 0.25 + rng() * (scale.x * 1.15);
      const tint = kind === 'blue-crystal'
        ? (rng() < 0.75 ? 'aqua' : 'orchid')
        : (rng() < 0.80 ? 'gold' : 'rose');
      addSpore(
        pos.x + Math.cos(angle) * radius,
        pos.y + 0.28 + rng() * (scale.y * 1.35 + 1.2),
        pos.z + Math.sin(angle) * radius,
        tint,
        0.062 + rng() * 0.058,
        0.14 + rng() * 0.14,
        0.20 + rng() * 0.20,
        i < 2,
      );
    }
  }

  const obelisk = DEEP_WATER_LANDMARKS.columns[0];
  for (let i = 0; i < 32; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 1.6 + rng() * 4.4;
    const tint = i % 3 === 0 ? 'orchid' : i % 3 === 1 ? 'aqua' : 'mint';
    addSpore(
      obelisk.pos.x + Math.cos(angle) * radius,
      obelisk.pos.y + 1.5 + rng() * (obelisk.height * 0.82),
      obelisk.pos.z + Math.sin(angle) * radius,
      tint,
      0.072 + rng() * 0.068,
      0.13 + rng() * 0.12,
      0.34 + rng() * 0.24,
      i < 12,
    );
  }
  const archBaseY = deepTerrainHeightAt(DEEP_RUIN_ARCH.x, DEEP_RUIN_ARCH.z);
  for (let i = 0; i < 16; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 0.8 + rng() * 3.2;
    addSpore(
      DEEP_RUIN_ARCH.x + Math.cos(angle) * radius,
      archBaseY + 0.8 + rng() * 4.8,
      DEEP_RUIN_ARCH.z + Math.sin(angle) * radius,
      i % 2 === 0 ? 'aqua' : 'orchid',
      0.065 + rng() * 0.055,
      0.15 + rng() * 0.12,
      0.26 + rng() * 0.20,
      i < 6,
    );
  }

  const ambientTints = ['aqua', 'mint', 'orchid', 'gold', 'rose'] as const;
  for (let i = 0; i < 96; i++) {
    const band = DEEP_ECOLOGY_BANDS[i % DEEP_ECOLOGY_BANDS.length];
    const z = band.minZ + rng() * (band.maxZ - band.minZ);
    const x = deepChannelCenter(z) + (rng() * 2 - 1) * 9.6;
    const baseY = deepTerrainHeightAt(x, z);
    const tint = ambientTints[Math.floor(rng() * ambientTints.length)];
    addSpore(
      x,
      baseY + 0.7 + rng() * 12.5,
      z,
      tint,
      0.056 + rng() * 0.066,
      0.10 + rng() * 0.14,
      0.32 + rng() * 0.30,
      i < 22,
    );
  }

  // Prioritize local emitters and shuffle each group for coverage at every draw-range budget.
  const heroes = seeds.filter((spore) => spore.hero);
  const rest = seeds.filter((spore) => !spore.hero);
  const shuffle = (list: DeepBiolumSpore[]) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  };
  shuffle(heroes);
  shuffle(rest);
  return [...heroes, ...rest];
}

const DEEP_FISH_SCHOOLS: FishSchoolSpec[] = [
  { id: 'canyon-mouth', biome: 'core', depthLayer: 'mid', center: { x: 3.8, y: -5.9, z: -15 },
    radiusX: 2.9, radiusZ: 4.4, angularSpeed: 0.27, count: 9, scatterRadius: 3.2, scatterStrength: 1.7,
    scaleRange: [0.35, 0.78], bobAmp: 0.70, phaseOffset: 1.5 },
  { id: 'canyon-floor', biome: 'core', depthLayer: 'deep', center: { x: -2.5, y: -14.5, z: -9 },
    radiusX: 2.5, radiusZ: 4.4, angularSpeed: -0.23, count: 8, scatterRadius: 3.2, scatterStrength: 1.4,
    scaleRange: [0.38, 0.72], bobAmp: 0.60, phaseOffset: 3.4 },
  { id: 'canyon-far', biome: 'core', depthLayer: 'deep', center: { x: -2.8, y: -7.5, z: -29 },
    radiusX: 3.2, radiusZ: 5.8, angularSpeed: 0.19, count: 10, scatterRadius: 3.5, scatterStrength: 1.2,
    scaleRange: [0.38, 0.71], bobAmp: 0.95, phaseOffset: 5.1 },
  { id: 'entrance-current', biome: 'south', depthLayer: 'mid', center: { x: -2.2, y: -9.4, z: 8.9 },
    radiusX: 2.1, radiusZ: 4.1, angularSpeed: -0.24, count: 9, scatterRadius: 3.1, scatterStrength: 1.45,
    scaleRange: [0.35, 0.67], bobAmp: 0.65, phaseOffset: 2.7 },
  { id: 'fissure-current', biome: 'north', depthLayer: 'deep', center: { x: 2.7, y: -19.6, z: -27.4 },
    radiusX: 2.5, radiusZ: 5.0, angularSpeed: 0.23, count: 8, scatterRadius: 3.4, scatterStrength: 1.34,
    scaleRange: [0.39, 0.73], bobAmp: 0.72, phaseOffset: 4.4 },
];

const reefFishSites = [
  [-3.8, 8.4, 1.4], [3.8, 5.1, 3.35], [-4.9, -2, 3.4], [4.8, -5.2, 2.9],
  [2.5, -16.4, 4.4], [-3.85, -22.5, 3.6], [1.1, -31.6, 4.8],
] as const;
const DEEP_SMALL_FISH_SHOALS: SmallFishShoalSpec[] = reefFishSites.map(([x, z, lift], index) => ({
  id: `canyon-reef-shoal-${index + 1}`, biome: 'core', depthLayer: 'deep',
  center: { x, y: deepTerrainHeightAt(x, z) + lift, z },
  radiusX: 1.15 + (index % 3) * 0.26, radiusZ: 2.2 + (index % 3) * 0.33,
  angularSpeed: (index % 2 ? -1 : 1) * (0.32 + index * 0.023), count: 14 + (index % 3),
  spreadRadius: 0.66, scaleRange: [0.30, 0.51], phaseOffset: index * 1.7,
}));

export function deepMotePosition(index: number, random: () => number): Vec3 {
  const band = DEEP_ECOLOGY_BANDS[index % DEEP_ECOLOGY_BANDS.length];
  const { halfWidth, maxLift } = DEEP_WATER_LIFE.motes;
  const z = band.minZ + random() * (band.maxZ - band.minZ);
  const x = deepChannelCenter(z) + (2 * random() - 1) * halfWidth;
  return { x, y: deepTerrainHeightAt(x, z) + maxLift * random() ** 1.4, z };
}

function buildDeepBubbleSources(): BubbleSourceSpec[] {
  return DEEP_WATER_LIFE.bubbleVents.map((vent, i) => ({
    ...vent, id: `canyon-vent-${i + 1}`, anchorType: 'sand' in vent ? 'sand-vent' : 'reef-crevice', anchorRef: 'canyon',
    y: deepTerrainHeightAt(vent.x, vent.z) + 0.12, rippleRadius: 0.58, ripplePeriodSec: 3.4,
  }));
}
