import { DEEP_WATER_TITLE } from './ocean-star-names.ts';
import {
  BIOME_SPECS,
  CORAL_PULSE_SPEC,
  fbm2D,
  SEABED_CURRENT_DIR,
  WATER_DEPTH_BANDS,
  type Collider,
  type BubbleSourceSpec,
  type FishSchoolSpec,
  type OceanStarWorld,
  type TerrainMaterialWeights,
  type Vec3,
  type WalkStep,
} from './ocean-star.ts';
import { clamp, mulberry32 } from './rng.ts';

export const DEEP_WATER = {
  id: 'deep',
  title: DEEP_WATER_TITLE,
  terrainSizeM: 120,
  chunkGrid: 5,
  chunkSizeM: 24,
  skirtDepthM: 6,
  segments: [48, 24, 12] as const,
  spawn: { x: 0, z: 16.5, heading: Math.PI },
  seabedMinY: -28,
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
  return lowerCliff + (rim - lowerCliff) * scarp;
}

export const DEEP_SUPPLY = { height: 0.48, radius: 0.72, reachY: 0.85 } as const;

export function buildDeepSupplySites() {
  const random = mulberry32(840068);
  return [[-1.65, 12.1], [2.6, 3.2], [1.4, -8.5]].map(([centerX, centerZ]) => {
    const x = centerX + (random() - 0.5) * 0.75;
    const z = centerZ + (random() - 0.5) * 0.75;
    return { x, y: deepTerrainHeightAt(x, z), z, heading: random() * Math.PI * 2 };
  });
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
  asset: 'rock-pitted-b' | 'plateau-round' | 'coral-blue' | 'seaweed-green' | 'crystal' | 'coral-pink';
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
  reef('deep-left-fan-coral', 'coral-pink', -9.5, 6.7, 2.0, 1.8, 1.7, 0.1, { y: slabTop('deep-left-rune-table') - 0.10 }),
  reef('deep-broken-column-coral', 'coral-blue', -7.3, -10, 1.85, 2.2, 1.6, 0.82),
  reef('deep-far-coral', 'coral-blue', 7.8, -25.8, 1.9, 2.75, 2.3, 0.21),
  reef('deep-left-kelp', 'seaweed-green', -6.2, 11, 1.25, 2.15, 1.55, -0.37),
  reef('deep-west-kelp', 'seaweed-green', -6.2, -2.9, 1.35, 2.7, 1.8, 0.52),
  reef('deep-west-spire-kelp', 'seaweed-green', -4.45, -9.1, 1.25, 1.5, 1.65, 0.52),
  reef('deep-east-kelp', 'seaweed-green', 5.65, 4.8, 1.25, 2.6, 1.6, 0.55),
  reef('deep-east-rim-kelp', 'seaweed-green', 10.85, -9, 1.4, 2.0, 1.45, -0.58, { y: slabTop('deep-right-rune-table') - 0.18 }),
  reef('deep-yellow-crystal-cluster', 'crystal', 6.2, 10.55, 2.9, 1.85, 2.35, 0.32, { y: slabTop('deep-crystal-ledge') - 0.03 }),
];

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
    plane: 'stone-face', rotationY: 0, scale: 1.35, emissionColor: 0x50f2e5,
    strokes: [
      [[0, 0.92], [0.28, 0.60], [0, 0.30], [-0.28, 0.60], [0, 0.92]],
      [[0, 0.28], [0.32, -0.10], [0, -0.48], [-0.32, -0.10], [0, 0.28]],
      [[0, -0.48], [0, -1.02]],
      [[-0.85, 0.42], [-0.67, -0.08], [-0.31, -0.43], [0, -0.60], [0.31, -0.43], [0.67, -0.08], [0.85, 0.42]],
    ],
  },
  { id: 'deep-left-table-engraving', position: { x: -7.35, y: slabTop('deep-left-rune-table') + 0.008, z: 7.10 },
    plane: 'stone-top', rotationY: -0.20, scale: 1.38, strokes: fishGlyph },
  { id: 'deep-right-table-engraving', position: { x: 9.68, y: slabTop('deep-right-rune-table') + 0.008, z: -8.30 },
    plane: 'stone-top', rotationY: 0.48, scale: 1.6, strokes: fishGlyph },
];

export function buildDeepWaterWorld(): OceanStarWorld {
  const colliders: Collider[] = columns.map(({ id, pos, width, depth, height, shape, turn }) => shape === 'slab' ? {
    kind: 'box', id, placementId: id, cx: pos.x, cz: pos.z, rotY: turn,
    halfX: width * 0.40, halfZ: depth * 0.39, minY: pos.y, maxY: pos.y + height,
  } : {
    kind: 'cylinder', id, placementId: id, x: pos.x, z: pos.z,
    radius: Math.min(width, depth) * 0.43, minY: pos.y, maxY: pos.y + height,
  });
  for (const { id, solid, pos, size } of reefAssets) {
    if (solid) colliders.push({
      kind: 'cylinder', id, placementId: id, x: pos.x, z: pos.z,
      radius: Math.min(size.x, size.z) * 0.36, minY: pos.y, maxY: pos.y + size.y * 0.84,
    });
  }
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
  return {
    id: DEEP_WATER.id,
    terrainHeight: deepTerrainHeightAt,
    swimBounds: null,
    placements: [],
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
      fishSchools: DEEP_FISH_SCHOOLS, smallFishShoals: [], jellyfish: [], algaeRibbons: [], seagrassBands: [], bubbleSources,
      coralPulse: CORAL_PULSE_SPEC, waterDepthBands: WATER_DEPTH_BANDS, currentDir: SEABED_CURRENT_DIR,
    },
  };
}

export const DEEP_WATER_LANDMARKS = { columns, reefAssets, runes: DEEP_WATER_RUNES };

export const DEEP_WATER_LOOK_VIEWS = {
  landscape: { from: [0.75, -5.8, 24.4], to: [0.4, -8.6, -14], fov: 46 },
  portrait: { from: [5.8, -6.3, 25.8], to: [0.8, -9.1, -13], fov: 62 },
} as const;

export const DEEP_WATER_LIFE = {
  sunPosition: [-13, 123.7, 24],
  shafts: [
    { x: 0.4, z: -12, bottom: -24.2, radius: 0.57, tilt: 0.08, strength: 1.24 },
    { x: 6.5, z: -13.5, bottom: -26.0, radius: 0.64, tilt: 0.05, strength: 1.38 },
    { x: -7.6, z: -4.3, bottom: -24.5, radius: 0.48, tilt: 0.11, strength: 1.13 },
    { x: 5.2, z: -28.8, bottom: -28.3, radius: 0.52, tilt: 0.09, strength: 1.53 },
    { x: -4.9, z: -33, bottom: -28, radius: 0.49, tilt: 0.07, strength: 1.37 },
  ],
  motes: { count: 132, min: [-15, -25, -47], max: [15, 3, 22] },
  bubbleVents: [
    { x: -6.0, z: 8.6, spanY: 16.0, count: 10 },
    { x: 5.2, z: 0.1, spanY: 24.0, count: 11 },
    { x: -4.7, z: -17.7, spanY: 28.0, count: 12 },
    { x: 6.4, z: -31.2, spanY: 31.5, count: 12 },
  ],
} as const;

const DEEP_FISH_SCHOOLS: FishSchoolSpec[] = [
  { id: 'canyon-mouth', biome: 'core', depthLayer: 'mid', center: { x: 3.8, y: -5.9, z: -15 },
    radiusX: 2.9, radiusZ: 4.4, angularSpeed: 0.27, count: 9, scatterRadius: 3.2, scatterStrength: 1.7,
    scaleRange: [1.09, 1.67], bobAmp: 0.70, phaseOffset: 1.5 },
  { id: 'canyon-floor', biome: 'core', depthLayer: 'deep', center: { x: -2.5, y: -14.5, z: -9 },
    radiusX: 2.5, radiusZ: 4.4, angularSpeed: -0.23, count: 8, scatterRadius: 3.2, scatterStrength: 1.4,
    scaleRange: [1.19, 1.93], bobAmp: 0.60, phaseOffset: 3.4 },
  { id: 'canyon-far', biome: 'core', depthLayer: 'deep', center: { x: -2.8, y: -7.5, z: -29 },
    radiusX: 3.2, radiusZ: 5.8, angularSpeed: 0.19, count: 10, scatterRadius: 3.5, scatterStrength: 1.2,
    scaleRange: [1.12, 1.83], bobAmp: 0.95, phaseOffset: 5.1 },
];

function buildDeepBubbleSources(): BubbleSourceSpec[] {
  return DEEP_WATER_LIFE.bubbleVents.map(({ x, z, spanY, count }, i) => ({
    id: `canyon-vent-${i + 1}`, biome: 'core', anchorType: 'reef-crevice', anchorRef: 'canyon',
    x, z, y: deepTerrainHeightAt(x, z) + 0.12, spanY, count, rippleRadius: 0.58, ripplePeriodSec: 3.4,
  }));
}
