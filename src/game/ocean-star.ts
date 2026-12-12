// Pure game-logic & layout data for Ocean Star shallow water (海洋星浅水区).
// Strictly Three.js-free (AGENTS.md rule). Every coordinate, heightfield formula,
// terrain material blend weight, anchor, walkable surface, physical enclosure collider,
// 150+ density scatter rule, camera preset, and flood-fill verifier lives here as single source of truth.
import { SHALLOW_WATER_TITLE } from './ocean-star-names.ts';
import { clamp, mulberry32 } from './rng.ts';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type AnchorName =
  | 'pitted-cliff'
  | 'emblem-slab'
  | 'orange-coral'
  | 'sandstone-terrace'
  | 'cave-opening'
  | 'blob-coral'
  | 'starfish'
  | 'ridge-backdrop';

export const REQUIRED_ANCHORS: readonly AnchorName[] = [
  'pitted-cliff',
  'emblem-slab',
  'orange-coral',
  'sandstone-terrace',
  'cave-opening',
  'blob-coral',
  'starfish',
  'ridge-backdrop',
] as const;

export type ZoneId = 'left-cliff' | 'center-path' | 'right-terrace';

export type WorldTier = 'near' | 'mid' | 'far';

export type CompassDir = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export type ProximityLandmarkKind =
  | 'reef-arch'
  | 'coral-forest'
  | 'kelp-forest'
  | 'rock-spire'
  | 'ruin-gate'
  | 'crystal-reef';

export interface ProximityLandmarkSpec {
  id: string;
  name: string;
  kind: ProximityLandmarkKind;
  sector: CompassDir;
  pos: Vec3;
  rotY: number;
  scale: number;
  switchDist: number;
  walkableApproach: { x: number; z: number };
}

export const WORLD_EXPANSION_SPEC = {
  baselineWalkableAreaM2: 227,
  minExpansionFactor: 4,
  terrainSizeM: 240,
  chunkGrid: 5,
  chunkSizeM: 48,
  nearRadiusM: 16,
  midRadiusM: 46,
  farRadiusM: 195,
} as const;

export type BiomeId = 'core' | 'north' | 'east' | 'south';

export const BIOME_IDS: readonly BiomeId[] = ['core', 'north', 'east', 'south'] as const;

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface BiomeWeights {
  core: number;
  north: number;
  east: number;
  south: number;
}

export interface BiomeSpec {
  id: BiomeId;
  nameZh: string;
  subtitleZh: string;
  waypoint: { x: number; z: number };
  camera: RefCameraSpec;
  primaryColor: RgbColor;
  primaryHueDeg: number;
  targetLuma: number;
  /** Linear RGB albedo multipliers for seabed sand, wet sand & rock in this biome */
  groundSandTint: [number, number, number];
  groundWetTint: [number, number, number];
  groundRockTint: [number, number, number];
  /** Seabed surface roughness (0..1) */
  groundRoughness: number;
  /** Wind/current sand ripple relief multiplier */
  sandRippleAmp: number;
  /** Fog palette & density scale */
  fogColorHex: number;
  fogMidHex: number;
  fogFarHex: number;
  heightFogHex: number;
  fogDensityMul: number;
  /** Biome lighting intensity & tint */
  lightIntensity: number;
  sunColorHex: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  /** Volumetric god-ray scale/opacity multiplier */
  godRayBoost: number;
  /** Target scatter density tier and bounds (placements per m²) */
  densityTier: 'medium' | 'highest' | 'low';
  targetDensityMin: number;
  targetDensityMax: number;
}

export type FishDepthLayer = 'shallow' | 'mid' | 'deep';

export const FISH_DEPTH_LAYERS: readonly FishDepthLayer[] = ['shallow', 'mid', 'deep'] as const;

/** Original pre-A38 baseline fish school total (4 schools: 12+12+10+10 = 44). */
export const BASELINE_FISH_COUNT = 44;

export interface FishSchoolSpec {
  id: string;
  biome: BiomeId;
  depthLayer: FishDepthLayer;
  center: Vec3;
  radiusX: number;
  radiusZ: number;
  angularSpeed: number;
  count: number;
  scatterRadius: number;
  scatterStrength: number;
  scaleRange: [number, number];
  bobAmp: number;
  phaseOffset: number;
}

export type SeagrassZoneId = 'shallow-shoal' | 'mid-meadow' | 'deep-reef';

export const SEAGRASS_ZONE_IDS: readonly SeagrassZoneId[] = ['shallow-shoal', 'mid-meadow', 'deep-reef'] as const;

export interface SeagrassBandPoint {
  x: number;
  z: number;
  scale: number;
}

export interface SeagrassBandSpec {
  id: string;
  biome: BiomeId;
  zone: SeagrassZoneId;
  phaseOffset: number;
  swayAmp: number;
  flowDir: { x: number; z: number };
  points: SeagrassBandPoint[];
}

export interface SmallFishShoalSpec {
  id: string;
  biome: BiomeId;
  depthLayer: FishDepthLayer;
  center: Vec3;
  radiusX: number;
  radiusZ: number;
  angularSpeed: number;
  count: number;
  spreadRadius: number;
  scaleRange: [number, number];
  phaseOffset: number;
}

export interface JellyfishSpec {
  id: string;
  biome: BiomeId;
  depthLayer: FishDepthLayer;
  anchor: Vec3;
  driftRadiusX: number;
  driftRadiusZ: number;
  bobAmp: number;
  pulseFreq: number;
  phase: number;
  scale: number;
  tintMix: number;
}

export interface AlgaeRibbonSpec {
  id: string;
  biome: BiomeId;
  anchor: Vec3;
  length: number;
  width: number;
  driftAmp: number;
  waveFreq: number;
  phase: number;
  tintMix: number;
}

export interface BubbleSourceSpec {
  id: string;
  biome: BiomeId;
  anchorType: 'reef-crevice' | 'sand-vent';
  anchorRef: string;
  x: number;
  y: number;
  z: number;
  spanY: number;
  count: number;
  rippleRadius: number;
  ripplePeriodSec: number;
}

export interface CoralPulseSpec {
  minIntensity: number;
  maxIntensity: number;
  periodSec: number;
}

export interface WaterDepthBandSpec {
  id: 'shallow' | 'mid-shoal' | 'deep-reef' | 'abyss';
  labelZh: string;
  minDepthM: number;
  maxDepthM: number;
  colorHex: number;
  rgb: RgbColor;
}

export interface EcologyLayout {
  fishSchools: FishSchoolSpec[];
  smallFishShoals: SmallFishShoalSpec[];
  jellyfish: JellyfishSpec[];
  algaeRibbons: AlgaeRibbonSpec[];
  seagrassBands: SeagrassBandSpec[];
  bubbleSources: BubbleSourceSpec[];
  coralPulse: CoralPulseSpec;
  waterDepthBands: readonly WaterDepthBandSpec[];
  currentDir: { x: number; z: number };
}

export type AssetKind =
  | 'pitted-cliff'
  | 'emblem-slab'
  | 'orange-coral'
  | 'sandstone-terrace'
  | 'cave-opening'
  | 'blob-coral'
  | 'starfish'
  | 'ridge-backdrop'
  | 'boulder-grey'
  | 'boulder-blue'
  | 'pink-coral'
  | 'purple-coral'
  | 'orange-tuft'
  | 'blue-coral'
  | 'small-coral'
  | 'mushroom-cluster'
  | 'crystal-cluster'
  | 'grass-tuft'
  | 'seagrass-blade'
  | 'agave-tuft'
  | 'pebble'
  | 'seashell';

export interface Placement {
  id: string;
  /** Exact anchor name for the 8 hero landmarks, or descriptive name for props/rocks */
  name: string;
  anchor?: AnchorName;
  kind: AssetKind;
  variant: number;
  role: 'solid' | 'hybrid' | 'deco' | 'backdrop';
  tier: WorldTier;
  pos: Vec3;
  rotY: number;
  scale: Vec3;
  /** Approximate world-space bounding dimensions (for docs & collider alignment) */
  size: Vec3;
  /** Optional biome assignment tag */
  biome?: BiomeId;
  /** Optional ecological band group ID (e.g. seagrass flowing bands) */
  bandId?: string;
}

export interface CylinderCollider {
  kind: 'cylinder';
  id: string;
  placementId: string;
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
}

export interface BoxCollider {
  kind: 'box';
  id: string;
  placementId: string;
  cx: number;
  cz: number;
  halfX: number;
  halfZ: number;
  rotY: number;
  minY: number;
  maxY: number;
}

export type Collider = CylinderCollider | BoxCollider;

export interface WalkStep {
  id: string;
  tag: 'terrace-step' | 'cave-shelf';
  cx: number;
  cz: number;
  halfX: number;
  halfZ: number;
  rotY: number;
  topY: number;
}

export interface AnchorRecord {
  name: AnchorName;
  placementId: string;
  pos: Vec3;
  size: Vec3;
  zone: ZoneId | 'backdrop';
}

export interface BubbleColumnSpec {
  x: number;
  z: number;
  minY: number;
  spanY: number;
  count: number;
}

export interface AtmosphereLayout {
  bubbleColumns: BubbleColumnSpec[];
  bubbleCount: number;
  fishCount: number;
  moteCount: number;
}

export type CameraMode = 'ref1-replica' | 'free-play';

export interface RefCameraSpec {
  name: string;
  label: string;
  pos: Vec3;
  lookAt: Vec3;
  fov: number;
}

export interface FreePlayCameraSpec {
  fovLandscape: number;
  fovPortrait: number;
  distLandscape: number;
  distPortrait: number;
  defaultPitch: number;
  eyeHeightOffset: number;
  lookHeightOffset: number;
  lookAheadDist: number;
}

/** Pre-A38 default free-play camera baseline (for verifying 0.3–0.5m camera lowering & FOV narrowing). */
export const OCEAN_STAR_CAMERA_BASELINE = {
  fovLandscape: 39,
  fovPortrait: 54,
  distLandscape: 8.15,
  distPortrait: 5.6,
  defaultPitch: 0.09,
  eyeHeightOffset: 1.52,
  lookHeightOffset: 2.46,
  lookAheadDist: 10.5,
} as const;

export interface ForegroundFrameSpec {
  id: string;
  side: 'left' | 'right';
  x: number;
  z: number;
  rockScale: { x: number; y: number; z: number };
  coralHeight: number;
  rotY: number;
  totalHeight: number;
  radius: number;
}

/**
 * Foreground framing rock + coral elements (A38 ⑥) framing the lower-left & lower-right corners
 * of the default camera while leaving the central sandy corridor, protagonist, and sightline to
 * the main landmark (`orange-coral`) 100% unobstructed.
 */
export const FOREGROUND_FRAME_SPECS: readonly ForegroundFrameSpec[] = [
  {
    id: 'fg-frame-left',
    side: 'left',
    x: -2.42,
    z: 10.15,
    rockScale: { x: 0.86, y: 0.78, z: 0.74 },
    coralHeight: 0.66,
    rotY: 0.42,
    totalHeight: 1.42,
    radius: 0.72,
  },
  {
    id: 'fg-frame-right',
    side: 'right',
    x: 2.78,
    z: 9.80,
    rockScale: { x: 0.82, y: 0.68, z: 0.72 },
    coralHeight: 0.62,
    rotY: -0.58,
    totalHeight: 1.26,
    radius: 0.70,
  },
] as const;

/**
 * Single source of truth for REF1-aligned replica framing & playable third-person camera:
 * - Low camera lowered by ~0.38–0.39m vs baseline (A38 ⑥: 0.3–0.5m), gently tilted upward toward orange-coral
 * - Slightly narrowed cinematic FOV (36.5° landscape within 35–40°; 51° portrait)
 * - Hero occupies ~22–23% of screen height (within 18–25%)
 */
export const OCEAN_STAR_CAMERAS = {
  ref1Replica: {
    name: 'ref1-replica',
    label: 'REF1 复刻机位',
    pos: { x: 0.22, y: 2.48, z: 14.95 },
    lookAt: { x: 0.15, y: 2.74, z: -8.5 },
    fov: 40,
  } as RefCameraSpec,
  freePlay: {
    fovLandscape: 36.5,
    fovPortrait: 51,
    distLandscape: 8.55,
    distPortrait: 5.85,
    defaultPitch: 0.088,
    eyeHeightOffset: 1.12,
    lookHeightOffset: 2.66,
    lookAheadDist: 10.5,
  } as FreePlayCameraSpec,
} as const;

export const OCEAN_STAR = {
  id: 'ocean-star',
  title: SHALLOW_WATER_TITLE,
  spawn: { x: 0.25, y: 0, z: 6.0, heading: Math.PI },
  playerRadius: 0.42,
  playerHeight: 1.35,
  /** Scaled visible hero mesh height in Ocean Star (matches playerHeight & 18–25% REF1 framing) */
  heroVisualHeight: 1.28,
  walkSpeed: 4.8,
  runSpeed: 9.12,
  sprintMultiplier: 1.9,
  sprintRiseTau: 0.06,
  sprintFallTau: 0.065,
  /** World Y height of the underwater surface dome (matches shader uWaterSurfaceY). */
  waterSurfaceY: 16.5,
  /** Safe underwater ceiling for hero feet so hero head (~+1.35m) stays safely below the water surface dome. */
  maxSwimY: 13.5,
  /** Soft ceiling cushion band (m) below maxSwimY for smooth deceleration before surface stop. */
  swimCeilingCushion: 1.2,
  /** Steady upward swim speed (m/s) when holding ascend (Space / #osAscendBtn). */
  swimAscendSpeed: 1.85,
  /** Steady downward swim speed (m/s) when holding descend (Ctrl / Q / #osDescendBtn). */
  swimDescendSpeed: 2.45,
  /** Smooth acceleration damping time constant (s) for vertical swim start (no instant snap). */
  swimAccelTau: 0.11,
  /** Smooth deceleration damping time constant (s) for vertical swim stop (reaches 0 within <=0.4s). */
  swimStopTau: 0.068,
  /** Gentle buoyancy float bobbing amplitude (m) and angular frequency (rad/s) while hovering mid-water. */
  hoverBobAmp: 0.085,
  hoverBobFreq: 1.65,
  /** Outer horizontal soft swim bounds keeping mid-water swimming within the 8.1x expanded lagoon. */
  swimBounds: { minX: -46.0, maxX: 46.0, minZ: -34.0, maxZ: 46.0 },
  landCrouchDuration: 0.24,
  /** Maximum single-step vertical rise (m) for smooth grounded auto step-up (A31/A35 <= 0.35m). */
  maxStepHeight: 0.35,
  /** Maximum walkable continuous terrain slope in degrees (A36 = 50°; <=50° walkable, >50° blocked). */
  maxWalkableSlopeDeg: 50.0,
  minSafeY: -0.3,
  /** Outer evaluation box for flood-fill leak detection (must never be reached) */
  enclosureBox: { minX: -50, maxX: 50, minZ: -44, maxZ: 50 },
  /** Representative waypoints for the 3 interconnected playable zones */
  zoneWaypoints: {
    'left-cliff': { x: -4.2, z: 0.5 },
    'center-path': { x: 0.2, z: -2.0 },
    'right-terrace': { x: 6.4, z: -4.2 },
  } as Record<ZoneId, { x: number; z: number }>,
} as const;

// ── COLORIMETRY & 4-BIOME PARTITION SPECIFICATION (MAP-PLAN §1) ─────────────────────

export function rgbToHueDeg(rgb: RgbColor): number {
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d <= 1e-6) return 0;
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return Number((((h % 360) + 360) % 360).toFixed(2));
}

export function rgbToLuma(rgb: RgbColor): number {
  return Number((0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b).toFixed(2));
}

export function circularHueDiffDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// ── A39 / A40 / A45 COLORIMETRY, PER-CATEGORY SATURATION CLAMP & DISTANCE DESATURATION ──

export type MaterialColorCategory = 'coral' | 'rock' | 'sand' | 'seagrass';

/**
 * Per-category HSV saturation ceilings enforced at the material layer (A45 restores clean vividness
 * over A40's over-desaturated grey wash while still preventing >0.85 fluorescent/neon blowouts).
 */
export const MATERIAL_SATURATION_CAPS: Readonly<Record<MaterialColorCategory, number>> = {
  coral: 0.64,
  rock: 0.46,
  sand: 0.42,
  seagrass: 0.56,
} as const;

// A109 applies the same relative lift to the output and both ends of the A45 REF6 band.
export const OCEAN_STAR_COLOR_SPEC = {
  outputSaturationGain: 1.06,
  globalMedianSatRatioMin: 1.06,
  globalMedianSatRatioMax: 1.1872,
  /** A45: Target frame mean luminance band [135, 155], darkFrac <= 1.5%, top 1% luma <= 250 */
  meanLumaMin: 135,
  meanLumaMax: 155,
  darkFracMax: 0.015,
  top1PctLumaMax: 250,
  /** Pixel area with HSV saturation > 0.85 must stay <= 2% (forbids neon/toxic-mushroom look) */
  highSatThreshold: 0.85,
  highSatMaxAreaFrac: 0.02,
  /** Per-category material-layer saturation caps */
  categoryCaps: MATERIAL_SATURATION_CAPS,
  /** Distance desaturation: 8% toward fog color per 20m, monotonic into distant mist */
  distanceDesat: {
    stepMeters: 20.0,
    ratePerStep: 0.08,
    maxDesat: 0.90,
  },
  /** Global self-emissive multiplier (x0.7) to eliminate neon/fluorescent blowouts */
  emissiveScale: 0.7,
  /** Selective bloom threshold & restrained strength (zero big fluorescent halos) */
  bloom: {
    threshold: 1.24,
    strengthHigh: 0.09,
    strengthMedium: 0.07,
    radius: 0.26,
  },
  /** A45: Prominent warm-gold sunlight (+15~25% vs baseline 2.88) + clean azure-aqua cool fill */
  lighting: {
    sunColorHex: 0xffc46e,
    sunIntensityCore: 3.6,
    hemiSkyHex: 0xa4d8f6,
    hemiGroundHex: 0x6286b2,
    scatterFillHex: 0x94c6ec,
    maxKeySat: 0.58,
    maxCoolLightSat: 0.45,
  },
} as const;

export function rgb01ToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rf = Math.max(0, Math.min(1, r));
  const gf = Math.max(0, Math.min(1, g));
  const bf = Math.max(0, Math.min(1, b));
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  const s = max > 1e-6 ? d / max : 0;
  let h = 0;
  if (d > 1e-6) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  return { h: ((h % 360) + 360) % 360, s, v: max };
}

export function rgbHexToHsv(hex: number): { h: number; s: number; v: number } {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return rgb01ToHsv(r, g, b);
}

/**
 * Hue- and luminance-preserving HSV saturation clamp in sRGB [0,1].
 * Mathematically guarantees output HSV saturation <= maxSat.
 */
export function clampRgb01Saturation(
  r: number,
  g: number,
  b: number,
  maxSat: number,
): [number, number, number] {
  const rf = Math.max(0, Math.min(1, r));
  const gf = Math.max(0, Math.min(1, g));
  const bf = Math.max(0, Math.min(1, b));
  const cap = Math.max(0, Math.min(1, maxSat));
  const mx = Math.max(rf, gf, bf);
  const mn = Math.min(rf, gf, bf);
  const delta = mx - mn;
  if (mx <= 1e-6 || delta <= mx * cap) {
    return [rf, gf, bf];
  }
  const luma = 0.2126 * rf + 0.7152 * gf + 0.0722 * bf;
  const denom = Math.max(delta - cap * (mx - luma), 1e-6);
  const k = Math.max(0, Math.min(1, (cap * luma) / denom));
  return [
    luma + (rf - luma) * k,
    luma + (gf - luma) * k,
    luma + (bf - luma) * k,
  ];
}

export function clampRgbHexSaturation(hex: number, maxSat: number): number {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  const safeCap = Math.max(0, maxSat - 0.004);
  const [cr, cg, cb] = clampRgb01Saturation(r, g, b, safeCap);
  let ri = Math.max(0, Math.min(255, Math.round(cr * 255)));
  let gi = Math.max(0, Math.min(255, Math.round(cg * 255)));
  let bi = Math.max(0, Math.min(255, Math.round(cb * 255)));
  // Guard against 8-bit integer quantization nudging saturation slightly above maxSat on mid/dark tones
  for (let guard = 0; guard < 4; guard++) {
    const mx = Math.max(ri, gi, bi);
    const mn = Math.min(ri, gi, bi);
    if (mx === 0 || (mx - mn) / mx <= maxSat) break;
    if (ri === mn) ri = Math.min(mx, ri + 1);
    if (gi === mn) gi = Math.min(mx, gi + 1);
    if (bi === mn) bi = Math.min(mx, bi + 1);
  }
  return (ri << 16) | (gi << 8) | bi;
}

/**
 * Evaluates cumulative distance desaturation fraction toward fog color:
 * 8% reduction per 20m (`1 - 0.92^(d/20)`), capped at `maxDesat`, strictly monotonic.
 */
export function evaluateDistanceDesatFactor(distanceM: number): number {
  const d = Math.max(0, distanceM);
  const { stepMeters, ratePerStep, maxDesat } = OCEAN_STAR_COLOR_SPEC.distanceDesat;
  const raw = 1 - Math.pow(1 - ratePerStep, d / stepMeters);
  return Math.max(0, Math.min(maxDesat, raw));
}

/**
 * Applies monotonic distance desaturation (8% per 20m) toward a muted fog color.
 */
export function applyDistanceDesaturation(
  rgb: [number, number, number],
  fogRgb: [number, number, number],
  distanceM: number,
): [number, number, number] {
  const t = evaluateDistanceDesatFactor(distanceM);
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const fogLuma = Math.max(1e-4, 0.2126 * fogRgb[0] + 0.7152 * fogRgb[1] + 0.0722 * fogRgb[2]);
  const scale = (luma / fogLuma) * 0.45 + 0.55;
  const target: [number, number, number] = [
    luma * 0.52 + Math.min(1, fogRgb[0] * scale) * 0.48,
    luma * 0.52 + Math.min(1, fogRgb[1] * scale) * 0.48,
    luma * 0.52 + Math.min(1, fogRgb[2] * scale) * 0.48,
  ];
  return [
    rgb[0] + (target[0] - rgb[0]) * t,
    rgb[1] + (target[1] - rgb[1]) * t,
    rgb[2] + (target[2] - rgb[2]) * t,
  ];
}

const CORE_PRIMARY_RGB: RgbColor = { r: 108, g: 224, b: 238 };
const NORTH_PRIMARY_RGB: RgbColor = { r: 196, g: 82, b: 172 };
const EAST_PRIMARY_RGB: RgbColor = { r: 44, g: 72, b: 156 };
const SOUTH_PRIMARY_RGB: RgbColor = { r: 204, g: 158, b: 58 };

export const BIOME_SPECS: Record<BiomeId, BiomeSpec> = {
  core: {
    id: 'core',
    nameZh: '核心浅水区',
    subtitleZh: '暖白沙 + 青蓝 · 最亮浅水珊瑚道',
    waypoint: { x: 0.2, z: 2.0 },
    camera: {
      name: 'biome-core',
      label: '生态带 1 · 核心浅水区',
      pos: { x: 0.2, y: 1.9, z: 5.8 },
      lookAt: { x: -0.5, y: 7.7, z: -5.2 },
      fov: 54,
    },
    primaryColor: CORE_PRIMARY_RGB,
    primaryHueDeg: rgbToHueDeg(CORE_PRIMARY_RGB),
    targetLuma: rgbToLuma(CORE_PRIMARY_RGB),
    groundSandTint: [1.0, 1.0, 1.0],
    groundWetTint: [1.0, 1.0, 1.0],
    groundRockTint: [1.0, 1.0, 1.0],
    groundRoughness: 0.52,
    sandRippleAmp: 1.0,
    fogColorHex: 0x56a0dc,
    fogMidHex: 0x5ea8e2,
    fogFarHex: 0x4888ce,
    heightFogHex: 0x4e96d4,
    fogDensityMul: 0.88,
    lightIntensity: 1.18,
    sunColorHex: 0xffc46e,
    hemiSkyHex: 0xa4d8f6,
    hemiGroundHex: 0x6286b2,
    hemiIntensity: 1.24,
    godRayBoost: 1.06,
    densityTier: 'medium',
    targetDensityMin: 0.9,
    targetDensityMax: 2.4,
  },
  north: {
    id: 'north',
    nameZh: '北珊瑚林',
    subtitleZh: '粉紫饱和 · 密度最高 · 林下微暗',
    waypoint: { x: -4.2, z: -8.6 },
    camera: {
      name: 'biome-north',
      label: '生态带 2 · 北珊瑚林',
      pos: { x: -2.0, y: 2.45, z: -4.4 },
      lookAt: { x: -5.2, y: 1.25, z: -10.2 },
      fov: 46,
    },
    primaryColor: NORTH_PRIMARY_RGB,
    primaryHueDeg: rgbToHueDeg(NORTH_PRIMARY_RGB),
    targetLuma: rgbToLuma(NORTH_PRIMARY_RGB),
    groundSandTint: [1.46, 0.62, 1.22],
    groundWetTint: [1.38, 0.54, 1.18],
    groundRockTint: [1.38, 0.66, 1.28],
    groundRoughness: 0.74,
    sandRippleAmp: 0.65,
    fogColorHex: 0x7e6886,
    fogMidHex: 0x826c8a,
    fogFarHex: 0x685672,
    heightFogHex: 0x766280,
    fogDensityMul: 1.16,
    lightIntensity: 0.78,
    sunColorHex: 0xefe2e8,
    hemiSkyHex: 0xc2b0c8,
    hemiGroundHex: 0x6a5a74,
    hemiIntensity: 1.46,
    godRayBoost: 0.82,
    densityTier: 'highest',
    targetDensityMin: 2.4,
    targetDensityMax: 7.5,
  },
  east: {
    id: 'east',
    nameZh: '东断崖',
    subtitleZh: '冷靛深沟 · 最暗 · 体积光柱盛大',
    waypoint: { x: 8.2, z: 0.8 },
    camera: {
      name: 'biome-east',
      label: '生态带 3 · 东断崖',
      pos: { x: 4.4, y: 2.1, z: 5.4 },
      lookAt: { x: 10.2, y: 3.9, z: -2.6 },
      fov: 50,
    },
    primaryColor: EAST_PRIMARY_RGB,
    primaryHueDeg: rgbToHueDeg(EAST_PRIMARY_RGB),
    targetLuma: rgbToLuma(EAST_PRIMARY_RGB),
    groundSandTint: [0.16, 0.18, 0.96],
    groundWetTint: [0.12, 0.14, 0.92],
    groundRockTint: [0.22, 0.24, 1.02],
    groundRoughness: 0.88,
    sandRippleAmp: 0.45,
    fogColorHex: 0x344666,
    fogMidHex: 0x3c4e70,
    fogFarHex: 0x2a3a58,
    heightFogHex: 0x324260,
    fogDensityMul: 1.78,
    lightIntensity: 0.24,
    sunColorHex: 0xc2c8dc,
    hemiSkyHex: 0x687698,
    hemiGroundHex: 0x2c364e,
    hemiIntensity: 0.26,
    godRayBoost: 1.95,
    densityTier: 'low',
    targetDensityMin: 0.15,
    targetDensityMax: 1.2,
  },
  south: {
    id: 'south',
    nameZh: '南沙原',
    subtitleZh: '暖黄风纹沙 · 开阔明亮',
    waypoint: { x: 0.4, z: 11.4 },
    camera: {
      name: 'biome-south',
      label: '生态带 4 · 南沙原',
      pos: { x: -0.4, y: 3.65, z: 6.4 },
      lookAt: { x: 0.4, y: -0.45, z: 14.2 },
      fov: 46,
    },
    primaryColor: SOUTH_PRIMARY_RGB,
    primaryHueDeg: rgbToHueDeg(SOUTH_PRIMARY_RGB),
    targetLuma: rgbToLuma(SOUTH_PRIMARY_RGB),
    groundSandTint: [1.14, 0.96, 0.46],
    groundWetTint: [1.10, 0.90, 0.42],
    groundRockTint: [1.10, 0.88, 0.56],
    groundRoughness: 0.42,
    sandRippleAmp: 2.35,
    fogColorHex: 0x547886,
    fogMidHex: 0x5c808c,
    fogFarHex: 0x46687a,
    heightFogHex: 0x527684,
    fogDensityMul: 0.78,
    lightIntensity: 0.82,
    sunColorHex: 0xf4e4c2,
    hemiSkyHex: 0xaec2be,
    hemiGroundHex: 0x786c58,
    hemiIntensity: 0.71,
    godRayBoost: 0.96,
    densityTier: 'low',
    targetDensityMin: 0.08,
    targetDensityMax: 0.85,
  },
};

export const CORAL_PULSE_SPEC: CoralPulseSpec = {
  minIntensity: 0.9,
  maxIntensity: 1.1,
  periodSec: 6.4,
};

export const WATER_DEPTH_BANDS: readonly WaterDepthBandSpec[] = [
  {
    id: 'shallow',
    labelZh: '浅亮青',
    minDepthM: 0,
    maxDepthM: 6,
    colorHex: 0x4ae8f8,
    rgb: { r: 74, g: 232, b: 248 },
  },
  {
    id: 'mid-shoal',
    labelZh: '中浅青蓝',
    minDepthM: 6,
    maxDepthM: 12,
    colorHex: 0x1ea8e8,
    rgb: { r: 30, g: 168, b: 232 },
  },
  {
    id: 'deep-reef',
    labelZh: '深海钴蓝',
    minDepthM: 12,
    maxDepthM: 16,
    colorHex: 0x0e52a8,
    rgb: { r: 14, g: 82, b: 168 },
  },
  {
    id: 'abyss',
    labelZh: '深墨蓝',
    minDepthM: 16,
    maxDepthM: 28,
    colorHex: 0x061844,
    rgb: { r: 6, g: 24, b: 68 },
  },
] as const;

/** Slow coral breathing glow intensity strictly bounded in [0.9, 1.1]. */
export function coralBreathIntensityAt(
  timeSec: number,
  phaseOffset = 0,
  spec: CoralPulseSpec = CORAL_PULSE_SPEC,
): number {
  const mid = (spec.minIntensity + spec.maxIntensity) * 0.5;
  const amp = (spec.maxIntensity - spec.minIntensity) * 0.5;
  const omega = (Math.PI * 2) / Math.max(0.1, spec.periodSec);
  return clamp(mid + Math.sin(timeSec * omega + phaseOffset) * amp, spec.minIntensity, spec.maxIntensity);
}

/** Resolve water depth band from world Y and water surface height (shallow bright cyan -> deep ink blue). */
export function waterDepthBandAt(worldY: number, waterSurfaceY = 16.5): WaterDepthBandSpec {
  const depth = Math.max(0, waterSurfaceY - worldY);
  for (const band of WATER_DEPTH_BANDS) {
    if (depth < band.maxDepthM) return band;
  }
  return WATER_DEPTH_BANDS[WATER_DEPTH_BANDS.length - 1];
}

/** Deterministic closed-loop position of fish `fishIndex` in a school at `timeSec`. */
export function evaluateFishLoopPos(school: FishSchoolSpec, fishIndex: number, timeSec: number): Vec3 {
  const frac = fishIndex / Math.max(1, school.count);
  const baseAngle = frac * Math.PI * 2 + school.phaseOffset;
  const radialJitter = 0.80 + ((fishIndex * 37) % 11) * 0.036;
  const yOffset = (((fishIndex * 53) % 11) / 10 - 0.5) * 1.15;
  const ang = timeSec * school.angularSpeed + baseAngle;
  return {
    x: school.center.x + Math.cos(ang) * school.radiusX * radialJitter,
    y: school.center.y + yOffset + Math.sin(timeSec * 1.35 + baseAngle * 2.0) * school.bobAmp,
    z: school.center.z + Math.sin(ang) * school.radiusZ * radialJitter,
  };
}

/** Deterministic drifting position of a translucent underwater jellyfish at `timeSec`. */
export function evaluateJellyfishPos(jelly: JellyfishSpec, timeSec: number): Vec3 {
  const pulsePhase = timeSec * jelly.pulseFreq + jelly.phase;
  const driftPhase = timeSec * 0.24 + jelly.phase * 1.3;
  // Propulsion surge: quick upward contraction followed by gentle buoyant glide
  const surge = Math.sin(pulsePhase) * 0.65 + Math.sin(pulsePhase * 2.0 - 0.8) * 0.18;
  return {
    x: jelly.anchor.x + Math.sin(driftPhase) * jelly.driftRadiusX + SEABED_CURRENT_DIR.x * Math.cos(driftPhase * 0.6) * 0.28,
    y: jelly.anchor.y + surge * jelly.bobAmp,
    z: jelly.anchor.z + Math.cos(driftPhase * 0.85) * jelly.driftRadiusZ + SEABED_CURRENT_DIR.z * Math.sin(driftPhase * 0.5) * 0.28,
  };
}

/** Deterministic tight-shoal position of a small schooling fish (`fishIndex`) at `timeSec`. */
export function evaluateSmallFishPos(shoal: SmallFishShoalSpec, fishIndex: number, timeSec: number): Vec3 {
  const frac = fishIndex / Math.max(1, shoal.count);
  const baseAng = timeSec * shoal.angularSpeed + shoal.phaseOffset;
  // Tight elongated shoal train (fish follow leader along loop with cohesive lateral/vertical jitter)
  const trailAng = baseAng - frac * 0.92;
  const leadX = shoal.center.x + Math.cos(trailAng) * shoal.radiusX;
  const leadZ = shoal.center.z + Math.sin(trailAng) * shoal.radiusZ;
  const h1 = Math.sin(fishIndex * 12.9898 + shoal.phaseOffset) * 43758.5453;
  const r1 = h1 - Math.floor(h1);
  const h2 = Math.sin(fishIndex * 78.233 + shoal.phaseOffset * 2.1) * 24634.6345;
  const r2 = h2 - Math.floor(h2);
  const h3 = Math.sin(fishIndex * 39.425 + shoal.phaseOffset * 0.7) * 19283.4123;
  const r3 = h3 - Math.floor(h3);
  const dart = Math.sin(timeSec * 2.9 + fishIndex * 1.17 + shoal.phaseOffset) * 0.14;
  return {
    x: leadX + (r1 - 0.5) * 2.0 * shoal.spreadRadius + Math.cos(trailAng) * dart,
    y: shoal.center.y + (r2 - 0.5) * 1.15 * shoal.spreadRadius + Math.sin(timeSec * 2.1 + fishIndex * 0.95) * 0.12,
    z: leadZ + (r3 - 0.5) * 2.0 * shoal.spreadRadius + Math.sin(trailAng) * dart,
  };
}

/** Deterministic drifting position of a suspended algae ribbon at `timeSec`. */
export function evaluateAlgaeRibbonPos(ribbon: AlgaeRibbonSpec, timeSec: number): Vec3 {
  const ph = timeSec * ribbon.waveFreq * 0.45 + ribbon.phase;
  const sway = Math.sin(ph) * ribbon.driftAmp;
  const bob = Math.cos(ph * 0.72 + 0.6) * ribbon.driftAmp * 0.48;
  return {
    x: ribbon.anchor.x + SEABED_CURRENT_DIR.x * sway - SEABED_CURRENT_DIR.z * Math.cos(ph * 0.85) * ribbon.driftAmp * 0.35,
    y: ribbon.anchor.y + bob,
    z: ribbon.anchor.z + SEABED_CURRENT_DIR.z * sway + SEABED_CURRENT_DIR.x * Math.cos(ph * 0.85) * ribbon.driftAmp * 0.35,
  };
}

/** Outward + slight upward scatter displacement when the hero approaches a fish school. */
export function evaluateFishScatterOffset(
  fishPos: Vec3,
  heroPos: Vec3,
  scatterRadius: number,
  scatterStrength: number,
): Vec3 {
  const dx = fishPos.x - heroPos.x;
  const dy = fishPos.y - (heroPos.y + 0.8);
  const dz = fishPos.z - heroPos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= scatterRadius || scatterRadius <= 1e-4) {
    return { x: 0, y: 0, z: 0 };
  }
  const t = 1 - dist / scatterRadius;
  const smooth = t * t * (3 - 2 * t);
  const hLen = Math.hypot(dx, dz);
  const nx = hLen > 1e-4 ? dx / hLen : 1;
  const nz = hLen > 1e-4 ? dz / hLen : 0;
  const mag = smooth * scatterStrength;
  return {
    x: nx * mag,
    y: smooth * scatterStrength * 0.42,
    z: nz * mag,
  };
}

// ── TRUE HEIGHTFIELD TERRAIN (Multi-Octave Deterministic Noise + Smoothing) ──────────

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2D(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + 1442695041;
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Quintic-interpolated 2D value noise in [-1, 1] (C2 continuous, zero grid creases). */
export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  const v = a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  return v * 2 - 1;
}

/** 4-octave rotated fractional Brownian motion in roughly [-1, 1]. */
export function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    // Domain rotation reduces axis-aligned grid artifacts
    const rx = (x * 0.8 - z * 0.6) * freq;
    const rz = (x * 0.6 + z * 0.8) * freq;
    sum += amp * valueNoise2D(rx, rz);
    norm += amp;
    amp *= 0.48;
    freq *= 2.07;
  }
  return sum / Math.max(1e-6, norm);
}

/** Winding central wet-sand path centerline X coordinate as a function of Z. */
export function pathCenterXAt(z: number): number {
  return -0.55 + 0.14 * z + Math.sin(z * 0.24 + 0.4) * 0.95;
}

/**
 * Dominant underwater seabed current direction (unit XZ vector, NW -> SE along the coral shoal).
 * Sand ripple crests align perpendicular to this flow vector in both geometry and terrain shader.
 */
export const SEABED_CURRENT_DIR = { x: 0.34, z: 0.94 } as const;

/**
 * Organic normalized radial distance to the outer walkable lagoon boundary (u = 1.0 at perimeter wall).
 * Centered slightly south (0, 9.5) so the northern edge stays cleanly behind REF1 landmarks
 * (never clipping into `ridge-backdrop` at z=-26.5) while expanding South/East/West to >10x area!
 */
export function lagoonBoundaryRadiusAt(angleRad: number): { rx: number; rz: number } {
  // Subtle organic bay modulation along the 360° perimeter
  const mod =
    1.0 +
    0.055 * Math.sin(angleRad * 3.0 + 0.4) +
    0.035 * Math.cos(angleRad * 5.0 - 0.9);
  return { rx: 37.5 * mod, rz: 28.5 * mod };
}

export function lagoonBoundaryPointAt(angleRad: number): { x: number; z: number } {
  const { rx, rz } = lagoonBoundaryRadiusAt(angleRad);
  let x = Math.sin(angleRad) * rx;
  let z = 9.5 + Math.cos(angleRad) * rz;
  // Gently tuck the north-center cove behind orange-coral (z=-12.6) & sandstone-terrace (z=-9.8)
  // so REF1 framing & ridge-backdrop Layer 1 (z ~ -17) stay 100% crisp and unclipped.
  if (z < -12.0) {
    const centerFactor = 1 - smoothstep(7.0, 22.0, Math.abs(x));
    const targetZ = -14.8;
    z = z * (1 - centerFactor * 0.72) + Math.max(z, targetZ) * (centerFactor * 0.72);
  }
  return { x, z };
}

export function lagoonNormalizedRadius(x: number, z: number): number {
  const dz = z - 9.5;
  const ang = Math.atan2(x, dz);
  const bp = lagoonBoundaryPointAt(ang);
  const bx = bp.x;
  const bz = bp.z - 9.5;
  const bLen = Math.hypot(bx, bz);
  const pLen = Math.hypot(x, dz);
  return pLen / Math.max(1e-4, bLen);
}

function rawTerrainHeightAt(x: number, z: number): number {
  const pathCenter = pathCenterXAt(z);
  const pathDist = Math.abs(x - pathCenter);
  const coreDist = Math.hypot(x, z - 1.0);
  const coreMask = 1 - smoothstep(8.0, 19.0, coreDist);
  const pathMask = (1 - smoothstep(1.2, 5.4, pathDist)) * (0.35 + 0.65 * coreMask);

  // 1) Macro seabed undulations (大起伏): core clearing sandbars + expansive outer lagoon dunes
  const coreMacroDune = coreMask === 0 ? 0 : fbm2D(x * 0.082 + 3.1, z * 0.082 - 1.7, 3) * 0.34;
  const outerLagoonDune = coreMask === 1 ? 0 :
    0.10 +
    fbm2D(x * 0.034 + 2.1, z * 0.034 - 3.4, 3) * 0.58 +
    fbm2D(x * 0.074 - 4.2, z * 0.074 + 1.9, 2) * 0.16;
  const macroDune = coreMacroDune * coreMask + outerLagoonDune * (1 - coreMask);

  // Subtle lateral sandbar banks flanking the central shoal swale
  const channelBank =
    smoothstep(1.6, 5.8, pathDist) * (1 - smoothstep(7.5, 13.0, pathDist)) * 0.16 * coreMask;

  // 2) Meso undulations (中起伏): secondary tidal sand drifts & shallow scour hollows
  const mesoDrift = fbm2D(x * 0.23 - 5.4, z * 0.21 + 2.8, 3) * (0.115 * coreMask + 0.08 * (1 - coreMask));
  const scourPocket = coreMask === 0 ? 0 : fbm2D(x * 0.42 + 8.1, z * 0.38 - 4.6, 2) * 0.045 * coreMask;

  // 3) Fine current-aligned asymmetric sand ripples (细沙纹): perpendicular to SEABED_CURRENT_DIR
  // South Sand Plain has pronounced wind-sculpted ripples (MAP-PLAN §1)
  const southPlainMask = smoothstep(6.2, 10.2, z);
  const flowPhase =
    ((x - pathCenter * 0.32 * coreMask) * SEABED_CURRENT_DIR.x + z * SEABED_CURRENT_DIR.z) * 2.45 +
    fbm2D(x * 0.26 + 1.5, z * 0.26 - 2.3, 2) * 1.45;
  const sandRipple =
    (Math.sin(flowPhase) + 0.28 * Math.sin(flowPhase * 2.0 - 0.55)) *
    0.026 *
    (0.45 + 0.55 * pathMask + 1.05 * southPlainMask * (0.35 + 0.65 * coreMask)) *
    (0.55 + 0.45 * coreMask);

  // 4) Winding wet-sand central swale + gentle outer sandy lagoon trails (smooth & walkable)
  const swaleDip = -0.14 * pathMask * (1 - southPlainMask * 0.65 * coreMask);

  // 5) Gentle core inclines near REF1 landmarks (fade out smoothly into outer lagoon)
  const northIncline = (1 - smoothstep(-14.5, -2.0, z)) * 0.30 * coreMask;
  const eastIncline = smoothstep(2.6, 12.5, x) * 0.26 * coreMask;
  const westShelf = (1 - smoothstep(-11.5, -3.8, x)) * 0.28 * coreMask;

  // Localized NW rocky reef shoulder behind pitted-cliff & NW framing rocks (zero inside core clearing!)
  const nwGate = (1 - smoothstep(-16.5, -10.5, x)) * (1 - smoothstep(-16.5, -10.5, z));
  const nwShoulder = nwGate * 1.38;

  // 6) Outer 360° seabed reef plateau & real volumetric mountain amphitheater rise (beyond walkable lagoon u > 1.02)
  // Stays authentically submerged below waterSurfaceY (16.5m) with open northern arch valley for REF1 Snell window!
  const uLagoon = lagoonNormalizedRadius(x, z);
  const rimMask = smoothstep(1.06, 1.68, uLagoon);
  const amphitheaterMask = smoothstep(1.48, 2.75, uLagoon);
  const northMask = 1 - smoothstep(-72.0, -32.0, z);
  let outerRimRise = 0;
  let farAmphitheater = 0;
  let farNorthRise = 0;
  if (rimMask !== 0 || amphitheaterMask !== 0 || northMask !== 0) {
    const northArchValley = (1 - smoothstep(-58.0, -14.0, z)) * (1 - smoothstep(14.0, 34.0, Math.abs(x)));
    // The same domain-warped ridges feed the outer masks. Interior camera samples skip the noise entirely.
    const mWarpX = x + fbm2D(x * 0.022 + 4.3, z * 0.022 - 2.9, 2) * 14.0;
    const mWarpZ = z + fbm2D(x * 0.022 - 6.1, z * 0.022 + 5.2, 2) * 14.0;
    const mRidged = 1.0 - Math.abs(fbm2D(mWarpX * 0.036 + 1.8, mWarpZ * 0.036 - 3.2, 3)) * 1.45;
    const mPeaks = clamp(mRidged, 0.0, 1.0);
    if (rimMask !== 0) {
      outerRimRise = rimMask * (3.2 + fbm2D(x * 0.045 + 9.2, z * 0.045 - 4.1, 3) * 1.5 + mPeaks * 1.6) *
        (1 - northArchValley * 0.80);
    }
    if (amphitheaterMask !== 0) {
      const mTerrace = Math.sin(mPeaks * Math.PI * 5.0) * 0.04;
      farAmphitheater = amphitheaterMask *
        (5.2 + (mPeaks + mTerrace) * 3.8 + fbm2D(x * 0.026 - 3.7, z * 0.026 + 6.4, 3) * 2.2) *
        (1 - northArchValley * 0.72);
    }
    if (northMask !== 0) {
      farNorthRise = northMask * (2.0 + Math.max(0, fbm2D(x * 0.048, z * 0.048, 3)) * 1.6 + mPeaks * 1.2) *
        (1 - northArchValley * 0.75);
    }
  }

  const playableCore =
    0.16 +
    (macroDune + mesoDrift + scourPocket) * (1 - 0.34 * pathMask) +
    channelBank +
    sandRipple +
    swaleDip +
    northIncline +
    eastIncline * 0.78 +
    westShelf * 0.72;

  let totalH = Math.min(14.8, Math.max(0.01, playableCore + nwShoulder + outerRimRise + farAmphitheater + farNorthRise));

  // Seamless mountain cradle around the extended sandstone staircase massif (A47):
  // - Directly under walkable stair treads: keep terrain slightly below tread height so treads stay crisp & unobstructed
  // - Immediately flanking and backing the upper stairs (s > 10): swell into a solid rocky mountain shoulder cradling the stairs
  if (x > 1.0 && x < 42.0 && z < -4.0 && z > -46.0) {
    const tLoc = worldToTerraceLocal(x, z);
    if (tLoc.s >= -1.2 && tLoc.s <= 39.5) {
      const cu = sandstoneTerraceCenterU(tLoc.s);
      const relU = tLoc.u - cu;
      const hw = sandstoneTerraceHalfWidths(tLoc.s);
      const stairY = sandstoneTerraceApproxY(tLoc.s);
      const insideTread = relU >= -hw.halfWidthL - 0.55 && relU <= hw.halfWidthR + 0.55 && tLoc.s <= 33.1;
      if (insideTread && tLoc.s >= -0.4) {
        totalH = Math.min(totalH, Math.max(0.15, stairY - 0.42));
      } else if (tLoc.s >= 9.0) {
        // Flanking mountain buttress shoulder cradling the elevated staircase into the outer terrain massif
        const sideDist =
          relU < -hw.halfWidthL
            ? -relU - hw.halfWidthL
            : relU > hw.halfWidthR
              ? relU - hw.halfWidthR
              : Math.max(0, tLoc.s - 33.1);
        const flankMask = (1 - smoothstep(0.4, 9.5, sideDist)) * smoothstep(9.0, 16.5, tLoc.s) * (1 - smoothstep(35.0, 39.5, tLoc.s));
        if (flankMask > 0.001) {
          const shoulderTarget = Math.min(15.6, Math.max(totalH, (stairY - 1.1) * (0.72 + 0.28 * (1 - smoothstep(0.0, 5.5, sideDist)))));
          totalH = Math.max(totalH, totalH * (1 - flankMask) + shoulderTarget * flankMask);
        }
      }
    }
  }

  return Math.max(0.01, totalH);
}

const TERRAIN_CACHE_SIZE = 2048;
const terrainCache = new Float64Array(TERRAIN_CACHE_SIZE * 3);
const terrainQuery = new Float64Array(2);
const terrainQueryBits = new Uint32Array(terrainQuery.buffer);

/**
 * True smoothed heightfield ground elevation at (x, z).
 * Applies a 5-tap Gaussian smoothing pass over the multi-octave noise field so playable
 * terrain stays organic yet silky-smooth (main walkable slope strictly <= 12°).
 */
export function terrainHeightAt(x: number, z: number): number {
  // Collision, contact shadows and culling often sample the same point. Hash the exact
  // coordinates so cache hits preserve the authored height and need no temporary objects.
  terrainQuery[0] = x;
  terrainQuery[1] = z;
  const hash = Math.imul(terrainQueryBits[0] ^ terrainQueryBits[1], 0x85ebca77) ^
    Math.imul(terrainQueryBits[2] ^ terrainQueryBits[3], 0xc2b2ae3d);
  const slot = ((hash ^ (hash >>> 16)) & (TERRAIN_CACHE_SIZE - 1)) * 3;
  const cached = terrainCache[slot + 2];
  if (cached > 0 && Object.is(x, terrainCache[slot]) && Object.is(z, terrainCache[slot + 1])) return cached;

  const e = 0.55;
  const c = rawTerrainHeightAt(x, z);
  const n1 = rawTerrainHeightAt(x + e, z);
  const n2 = rawTerrainHeightAt(x - e, z);
  const n3 = rawTerrainHeightAt(x, z + e);
  const n4 = rawTerrainHeightAt(x, z - e);
  const height = Math.max(0.01, c * 0.44 + (n1 + n2 + n3 + n4) * 0.14);
  terrainCache[slot] = x;
  terrainCache[slot + 1] = z;
  terrainCache[slot + 2] = height;
  return height;
}

/** Local terrain slope angle in degrees at (x, z) via central finite differences. */
export function terrainSlopeAt(x: number, z: number): number {
  const d = 0.35;
  const dhdx = (terrainHeightAt(x + d, z) - terrainHeightAt(x - d, z)) / (2 * d);
  const dhdz = (terrainHeightAt(x, z + d) - terrainHeightAt(x, z - d)) / (2 * d);
  return (Math.atan(Math.hypot(dhdx, dhdz)) * 180) / Math.PI;
}

export interface TerrainMaterialWeights {
  /** Layer 0: Sunlit warm seabed sand (upper clearing banks) */
  sand: number;
  /** Layer 1: Submerged wet sand (central swale, troughs & moist rock-edge rims) */
  wetSand: number;
  /** Layer 2: Mossy coastal sandstone (mid-elevation slopes, terrace approach & rock borders) */
  sandstone: number;
  /** Layer 3: Seabed slate-cerulean rock (steep slopes & elevated perimeter rim) */
  rock: number;
}

/**
 * Height + slope + moisture material blend weights for the 4-layer seabed terrain shader.
 * Always normalized so sand + wetSand + sandstone + rock === 1.
 */
export function terrainMaterialWeightsAt(x: number, z: number): TerrainMaterialWeights {
  const y = terrainHeightAt(x, z);
  const slopeDeg = terrainSlopeAt(x, z);
  const macro = fbm2D(x * 0.14 + 11.3, z * 0.14 - 7.1, 2);

  const pathDist = Math.abs(x - pathCenterXAt(z));
  const pathWet = 1 - smoothstep(1.8, 5.6, pathDist);

  // Steep slopes & high perimeter rim become seabed rock
  const uLagoon = lagoonNormalizedRadius(x, z);
  const rockSlope = smoothstep(10.5, 19.5, slopeDeg);
  const rockHeight = smoothstep(1.15, 2.45, y + macro * 0.2);
  const outerReefRock = smoothstep(1.06, 1.48, uLagoon) * 0.92;
  let rock = clamp(Math.max(rockSlope, rockHeight * 0.95, outerReefRock), 0, 1);

  // Mid-elevation slopes, right-side sandstone terrace apron & cliff borders blend mossy sandstone
  const terraceProximity =
    1 - smoothstep(3.2, 9.2, Math.hypot(x - 6.8, z + 7.2));
  const caveProximity =
    1 - smoothstep(3.0, 8.2, Math.hypot(x - 9.8, z + 1.8));
  const slopeSandstone = smoothstep(5.5, 12.5, slopeDeg) * (1 - rock * 0.7);
  const heightSandstone = smoothstep(0.36, 0.92, y + macro * 0.12) * (1 - rock);
  let sandstone = clamp(
    Math.max(heightSandstone * 0.72, slopeSandstone * 0.8, terraceProximity * 0.62, caveProximity * 0.45),
    0,
    1 - rock,
  );

  // Remaining sand budget splits between wet sand (low swales / path / moist troughs) and sunlit warm sand
  const sandBudget = Math.max(0, 1 - rock - sandstone);
  const wetness = clamp(
    (1 - smoothstep(0.08, 0.34, y)) * 0.65 + pathWet * 0.45 + macro * 0.18,
    0.12,
    0.92,
  );
  const wetSand = sandBudget * wetness;
  const sand = sandBudget * (1 - wetness);

  const sum = sand + wetSand + sandstone + rock;
  if (sum <= 1e-6) return { sand: 0.5, wetSand: 0.5, sandstone: 0, rock: 0 };
  return {
    sand: sand / sum,
    wetSand: wetSand / sum,
    sandstone: sandstone / sum,
    rock: rock / sum,
  };
}

/** Classify any world (x, z) into one of the three coastal zones for HUD & tests. */
export function zoneAt(x: number, z: number): ZoneId {
  if (x <= -2.6) return 'left-cliff';
  if (x >= 4.0 || (x >= 2.8 && z <= -3.5)) return 'right-terrace';
  return 'center-path';
}

export function zoneLabel(z: ZoneId): string {
  if (z === 'left-cliff') return '左岩壁区 · 气孔青岩与叶纹石碑';
  if (z === 'right-terrace') return '右台地区 · 层叠砂岩与水晶洞口';
  return '中央沙路';
}

/**
 * Smooth 4-biome blend weights at any seabed world coordinate (x, z).
 * Always sums to 1.0: core (warm white sand + bright cyan), north (saturated pink/purple coral forest),
 * east (cold dark indigo abyssal cliff + large god rays), south (open warm-yellow wind-rippled sand plain).
 */
export function biomeWeightsAt(x: number, z: number): BiomeWeights {
  const wobble = fbm2D(x * 0.16 + 2.7, z * 0.16 - 3.4, 2) * 0.70;

  // North Coral Forest: z < -5.8 (keeps central REF1 foreground-sand cleanly in Core Shoal!)
  const wNorthRaw = (1 - smoothstep(-8.2, -5.2, z + wobble * 0.65)) * (1 - smoothstep(4.0, 6.6, x + wobble * 0.55));
  // East Abyssal Cliff: x > 5.0 (yields to South Sand Plain beyond z > 7.4)
  const wEastRaw = smoothstep(4.0, 6.8, x + wobble * 0.70) * (1 - smoothstep(6.2, 8.8, z + wobble * 0.55));
  // South Sand Plain: z > 7.8 (wide open golden wind-rippled sand plain south of spawn, keeping REF1 core sand pure!)
  const wSouthRaw = smoothstep(7.8, 10.6, z + wobble * 0.65);

  const outerSum = wNorthRaw + wEastRaw + wSouthRaw;
  const wCoreRaw = Math.max(0.0, 1.0 - Math.min(1.0, outerSum));

  const total = wCoreRaw + wNorthRaw + wEastRaw + wSouthRaw;
  if (total <= 1e-6) return { core: 1, north: 0, east: 0, south: 0 };
  return {
    core: wCoreRaw / total,
    north: wNorthRaw / total,
    east: wEastRaw / total,
    south: wSouthRaw / total,
  };
}

/** Dominant ecological biome at world (x, z). */
export function biomeAt(x: number, z: number): BiomeId {
  const w = biomeWeightsAt(x, z);
  let best: BiomeId = 'core';
  let bestV = w.core;
  if (w.north > bestV) {
    best = 'north';
    bestV = w.north;
  }
  if (w.east > bestV) {
    best = 'east';
    bestV = w.east;
  }
  if (w.south > bestV) {
    best = 'south';
  }
  return best;
}

export interface SandstoneTerraceTier {
  sStart: number;
  sEnd: number;
  topY: number;
  halfWidthL: number;
  halfWidthR: number;
  walkable: boolean;
}

/**
 * Single source of truth for the monolithic carved sandstone staircase (`sandstone-terrace`, A47).
 * Shared 1:1 between physics (`world.steps` & flanking parapet/buttress colliders) and rendering
 * (`buildMonolithicSandstoneTerraceGeometry` in `src/render/assets/ocean-star/landmarks.ts`).
 * Every single walkable step has rise <= 0.33m (<= 0.35m auto-step budget) and tread >= 0.54m,
 * climbing continuously from the wet seabed floor (y = 0.44m) all the way up to the scenic
 * water-surface summit platform / entry portal at y = 15.48m (waterSurfaceY - 1.02m <= 1.5m),
 * integrally carved into the NE mountain massif with solid stone edge guards and ZERO floating steps.
 */
export const SANDSTONE_TERRACE_SPEC = {
  pos: { x: 7.4, y: 0, z: -9.8 },
  rotY: -0.44,
  localZOrigin: 2.65,
  walkableEndS: 32.85,
  summitStartS: 29.21,
  summitMidS: 31.0,
  summitTopY: 15.48,
  waterSurfaceGapM: Number((OCEAN_STAR.waterSurfaceY - 15.48).toFixed(2)),
} as const;

function buildSandstoneTerraceTiers(): SandstoneTerraceTier[] {
  const tiers: SandstoneTerraceTier[] = [
    // Lower 3 broad entrance steps (matches REF1/REF5/REF6 foreground terrace apron, rise <= 0.33m)
    { sStart: 0.0, sEnd: 1.35, topY: 0.44, halfWidthL: 2.55, halfWidthR: 3.6, walkable: true },
    { sStart: 1.35, sEnd: 2.7, topY: 0.77, halfWidthL: 2.5, halfWidthR: 3.85, walkable: true },
    { sStart: 2.7, sEnd: 3.95, topY: 1.1, halfWidthL: 2.45, halfWidthR: 4.1, walkable: true },
    // Lower ascending staircase flight (12 steps x 0.56m tread x 0.33m rise = 30.5° <= 50°)
    { sStart: 3.95, sEnd: 4.51, topY: 1.43, halfWidthL: 2.44, halfWidthR: 4.22, walkable: true },
    { sStart: 4.51, sEnd: 5.07, topY: 1.76, halfWidthL: 2.43, halfWidthR: 4.34, walkable: true },
    { sStart: 5.07, sEnd: 5.63, topY: 2.09, halfWidthL: 2.42, halfWidthR: 4.45, walkable: true },
    { sStart: 5.63, sEnd: 6.19, topY: 2.42, halfWidthL: 2.41, halfWidthR: 4.56, walkable: true },
    { sStart: 6.19, sEnd: 6.75, topY: 2.75, halfWidthL: 2.4, halfWidthR: 4.66, walkable: true },
    { sStart: 6.75, sEnd: 7.31, topY: 3.08, halfWidthL: 2.39, halfWidthR: 4.76, walkable: true },
    { sStart: 7.31, sEnd: 7.87, topY: 3.41, halfWidthL: 2.38, halfWidthR: 4.85, walkable: true },
    { sStart: 7.87, sEnd: 8.43, topY: 3.74, halfWidthL: 2.37, halfWidthR: 4.94, walkable: true },
    { sStart: 8.43, sEnd: 8.99, topY: 4.07, halfWidthL: 2.36, halfWidthR: 5.02, walkable: true },
    { sStart: 8.99, sEnd: 9.55, topY: 4.4, halfWidthL: 2.35, halfWidthR: 5.09, walkable: true },
    { sStart: 9.55, sEnd: 10.11, topY: 4.73, halfWidthL: 2.35, halfWidthR: 5.15, walkable: true },
    { sStart: 10.11, sEnd: 10.67, topY: 5.06, halfWidthL: 2.34, halfWidthR: 5.2, walkable: true },
    // Mid-terrace scenic landing 1 (y = 5.39m)
    { sStart: 10.67, sEnd: 12.15, topY: 5.39, halfWidthL: 2.34, halfWidthR: 5.24, walkable: true },
  ];

  // Middle ascending flight (15 walkable steps x 0.54m tread x 0.33m rise -> y = 5.72..10.34m)
  let s = 12.15;
  let y = 5.39;
  for (let i = 0; i < 15; i++) {
    const t = (i + 1) / 15;
    const sNext = Number((s + 0.54).toFixed(3));
    y = Number((y + 0.33).toFixed(3));
    tiers.push({
      sStart: s,
      sEnd: sNext,
      topY: y,
      halfWidthL: Number((2.34 - t * 0.14).toFixed(3)),
      halfWidthR: Number((5.24 - t * 1.94).toFixed(3)),
      walkable: true,
    });
    s = sNext;
  }

  // Mid-upper scenic overlook landing 2 (s = 20.25..21.65, y = 10.67m)
  const landing2End = Number((s + 1.4).toFixed(3));
  y = Number((y + 0.33).toFixed(3));
  tiers.push({
    sStart: s,
    sEnd: landing2End,
    topY: y,
    halfWidthL: 2.24,
    halfWidthR: 3.3,
    walkable: true,
  });
  s = landing2End;

  // Final upper flight toward the water surface (14 walkable steps x 0.54m tread x 0.32m rise -> y = 10.99..15.15m)
  for (let i = 0; i < 14; i++) {
    const t = (i + 1) / 14;
    const sNext = Number((s + 0.54).toFixed(3));
    y = Number((y + 0.32).toFixed(3));
    tiers.push({
      sStart: s,
      sEnd: sNext,
      topY: y,
      halfWidthL: Number((2.24 + t * 0.22).toFixed(3)),
      halfWidthR: Number((3.3 - t * 0.12).toFixed(3)),
      walkable: true,
    });
    s = sNext;
  }

  // Summit Water-Surface Platform / 入水口观景台 (s = 29.21..32.85, y = 15.48m = waterSurfaceY - 1.02m!)
  tiers.push({
    sStart: s,
    sEnd: SANDSTONE_TERRACE_SPEC.walkableEndS,
    topY: SANDSTONE_TERRACE_SPEC.summitTopY,
    halfWidthL: 2.75,
    halfWidthR: 3.25,
    walkable: true,
  });

  // Low natural mountain backrest rim strictly behind the summit platform (stays <= 16.05m < waterSurfaceY so Snell window stays 100% open!)
  tiers.push({
    sStart: SANDSTONE_TERRACE_SPEC.walkableEndS,
    sEnd: 34.8,
    topY: 16.02,
    halfWidthL: 2.65,
    halfWidthR: 3.35,
    walkable: false,
  });

  return tiers;
}

export const SANDSTONE_TERRACE_TIERS: readonly SandstoneTerraceTier[] = buildSandstoneTerraceTiers();

/** Diagonal staircase centerline local X (`u`) as a function of ascending distance `s`. */
export function sandstoneTerraceCenterU(s: number): number {
  if (s <= 12.15) {
    return -2.85 + s * 0.44 + Math.sin(s * 0.26) * 0.24;
  }
  const baseU = -2.85 + 12.15 * 0.44 + Math.sin(12.15 * 0.26) * 0.24;
  const baseSlope = 0.44 + Math.cos(12.15 * 0.26) * 0.24 * 0.26;
  const ds = s - 12.15;
  const targetSlope = 0.2;
  const blendLen = 6.0;
  const integral = targetSlope * ds + (baseSlope - targetSlope) * blendLen * (1 - Math.exp(-ds / blendLen));
  return baseU + integral + Math.sin(ds * 0.24) * 0.16;
}

/** Interpolated staircase half-widths (left/right of `centerU`) at ascending coordinate `s`. */
export function sandstoneTerraceHalfWidths(s: number): { halfWidthL: number; halfWidthR: number } {
  const tiers = SANDSTONE_TERRACE_TIERS;
  if (s <= tiers[0].sStart) {
    return { halfWidthL: tiers[0].halfWidthL, halfWidthR: tiers[0].halfWidthR };
  }
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    if (s <= t.sEnd) {
      return { halfWidthL: t.halfWidthL, halfWidthR: t.halfWidthR };
    }
  }
  const last = tiers[tiers.length - 1];
  return { halfWidthL: last.halfWidthL, halfWidthR: last.halfWidthR };
}

/** Smooth approximate elevation of the sandstone staircase at ascending coordinate `s`. */
export function sandstoneTerraceApproxY(s: number): number {
  const tiers = SANDSTONE_TERRACE_TIERS;
  if (s <= 0) return 0.44;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    if (s <= t.sEnd) return t.topY;
  }
  return SANDSTONE_TERRACE_SPEC.summitTopY;
}

/** True when world (x, z) lies within the walkable staircase corridor (plus optional padding). */
export function isInsideStaircaseCorridor(x: number, z: number, padU = 0.65, padS = 0.65): boolean {
  const { u, s } = worldToTerraceLocal(x, z);
  if (s < -padS || s > SANDSTONE_TERRACE_SPEC.walkableEndS + padS) return false;
  const cu = sandstoneTerraceCenterU(clamp(s, 0, SANDSTONE_TERRACE_SPEC.walkableEndS));
  const hw = sandstoneTerraceHalfWidths(clamp(s, 0, SANDSTONE_TERRACE_SPEC.walkableEndS));
  const relU = u - cu;
  return relU >= -hw.halfWidthL - padU && relU <= hw.halfWidthR + padU;
}

/** Right-handed Three.js Y-rotation: world offset (dx, dz) -> local (lx, lz). */
export function worldToLocalXZ(dx: number, dz: number, rotY: number): { lx: number; lz: number } {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

/** Right-handed Three.js Y-rotation: local (lx, lz) -> world offset (x, z). */
export function localToWorldXZ(lx: number, lz: number, rotY: number): { x: number; z: number } {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return { x: lx * c + lz * s, z: -lx * s + lz * c };
}

/** Convert sandstone-terrace local (u, s) into world XZ coordinates. */
export function terraceLocalToWorld(u: number, s: number): { x: number; z: number } {
  const lz = SANDSTONE_TERRACE_SPEC.localZOrigin - s;
  const w = localToWorldXZ(u, lz, SANDSTONE_TERRACE_SPEC.rotY);
  return {
    x: SANDSTONE_TERRACE_SPEC.pos.x + w.x,
    z: SANDSTONE_TERRACE_SPEC.pos.z + w.z,
  };
}

/** Convert world XZ coordinates into sandstone-terrace local (u, s). */
export function worldToTerraceLocal(wx: number, wz: number): { u: number; s: number } {
  const loc = worldToLocalXZ(
    wx - SANDSTONE_TERRACE_SPEC.pos.x,
    wz - SANDSTONE_TERRACE_SPEC.pos.z,
    SANDSTONE_TERRACE_SPEC.rotY,
  );
  return { u: loc.lx, s: SANDSTONE_TERRACE_SPEC.localZOrigin - loc.lz };
}

export type OceanStarSceneId = typeof OCEAN_STAR.id | 'deep';

export interface OceanStarWorld {
  id?: OceanStarSceneId;
  placements: Placement[];
  colliders: Collider[];
  steps: WalkStep[];
  anchors: Record<AnchorName, AnchorRecord>;
  spawn: { x: number; y: number; z: number; heading: number };
  atmosphere: AtmosphereLayout;
  proximityLandmarks: ProximityLandmarkSpec[];
  ecology: EcologyLayout;
  biomes: Record<BiomeId, BiomeSpec>;
  /** Optional custom continuous heightfield override (used by analytical 50°/55° slope tests). */
  terrainHeight?: (x: number, z: number) => number;
  /** Null when the terrain itself contains swimmers. */
  swimBounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
}

/** Evaluate terrain heightfield for a given world (uses custom override if supplied, else `terrainHeightAt`). */
export function worldTerrainHeightAt(x: number, z: number, world?: OceanStarWorld): number {
  return world?.terrainHeight ? world.terrainHeight(x, z) : terrainHeightAt(x, z);
}

/** Unit surface normal of the continuous terrain heightfield at (x, z). */
export function terrainNormalAt(x: number, z: number, world?: OceanStarWorld): Vec3 {
  const d = world?.terrainHeight ? 0.08 : 0.25;
  const dhdx = (worldTerrainHeightAt(x + d, z, world) - worldTerrainHeightAt(x - d, z, world)) / (2 * d);
  const dhdz = (worldTerrainHeightAt(x, z + d, world) - worldTerrainHeightAt(x, z - d, world)) / (2 * d);
  const invLen = 1 / Math.hypot(dhdx, 1, dhdz);
  return { x: -dhdx * invLen, y: invLen, z: -dhdz * invLen };
}

/** Local terrain slope angle in degrees for a specific world (or default Ocean Star heightfield). */
export function worldTerrainSlopeAt(x: number, z: number, world?: OceanStarWorld): number {
  const n = terrainNormalAt(x, z, world);
  return (Math.acos(clamp(n.y, -1, 1)) * 180) / Math.PI;
}

/** Whether a continuous terrain slope angle (degrees) is walkable under A36 (<= 50°). */
export function isSlopeWalkable(slopeDeg: number): boolean {
  return slopeDeg <= OCEAN_STAR.maxWalkableSlopeDeg + 1e-3;
}

function pointInOrientedBox(
  x: number,
  z: number,
  cx: number,
  cz: number,
  halfX: number,
  halfZ: number,
  rotY: number,
  pad = 0,
): boolean {
  const { lx, lz } = worldToLocalXZ(x - cx, z - cz, rotY);
  return Math.abs(lx) <= halfX + pad && Math.abs(lz) <= halfZ + pad;
}

/** Resolve walkable support height at (x, z) considering smooth terrain and stepped ledges. */
export function supportHeightAt(x: number, z: number, world: OceanStarWorld): number {
  let y = worldTerrainHeightAt(x, z, world);
  for (const st of world.steps) {
    if (st.topY > y && pointInOrientedBox(x, z, st.cx, st.cz, st.halfX, st.halfZ, st.rotY, 0.03)) y = st.topY;
  }
  return y;
}

/** Whether (x, z) lies on a discrete walkable terrace/cave step platform. */
export function isOnWalkStep(x: number, z: number, world: OceanStarWorld): boolean {
  for (const st of world.steps) {
    if (pointInOrientedBox(x, z, st.cx, st.cz, st.halfX, st.halfZ, st.rotY, 0.04)) {
      return true;
    }
  }
  return false;
}

/**
 * Compute effective horizontal radius of a vertical 3D capsule `[y + r, y + playerHeight - r]`
 * intersecting vertical interval `[minY, maxY]`. Returns `<= 0` when vertically clear.
 */
function capsuleEffectiveRadius(y: number, r: number, minY: number, maxY: number): number {
  const yBot = y + r;
  const yTop = y + Math.max(r, OCEAN_STAR.playerHeight - r);
  let dv = 0;
  if (yTop < minY) dv = minY - yTop;
  else if (yBot > maxY) dv = yBot - maxY;
  if (dv >= r - 1e-4) return 0;
  return Math.sqrt(Math.max(0, r * r - dv * dv));
}

/** Test whether a 3D player capsule of radius `r` at (x, y, z) overlaps any solid collider. */
export function overlapsCollider(
  x: number,
  z: number,
  y: number,
  r: number,
  world: OceanStarWorld,
): boolean {
  for (const col of world.colliders) {
    const effR = capsuleEffectiveRadius(y, r, col.minY, col.maxY);
    if (effR <= 1e-4) continue;
    if (col.kind === 'cylinder') {
      const dx = x - col.x;
      const dz = z - col.z;
      const rr = col.radius + effR;
      if (dx * dx + dz * dz < rr * rr) return true;
    } else {
      const { lx, lz } = worldToLocalXZ(x - col.cx, z - col.cz, col.rotY);
      const clx = clamp(lx, -col.halfX, col.halfX);
      const clz = clamp(lz, -col.halfZ, col.halfZ);
      const ex = lx - clx;
      const ez = lz - clz;
      if (ex * ex + ez * ez < effR * effR) return true;
    }
  }
  return false;
}

export interface CapsuleResolveResult {
  x: number;
  z: number;
  collided: boolean;
  normalX: number;
  normalZ: number;
  smallRockHit: boolean;
}

/**
 * Push a 3D player capsule cleanly outside all solid colliders using iterative projection
 * and accumulate the contact normal for smooth tangential wall sliding (A31/A35).
 */
export function resolveCollisions(
  x: number,
  z: number,
  y: number,
  r: number,
  world: OceanStarWorld,
): CapsuleResolveResult {
  let px = x;
  let pz = z;
  let collided = false;
  let sumNx = 0;
  let sumNz = 0;
  let smallRockHit = false;

  for (let pass = 0; pass < 4; pass++) {
    let passMoved = false;
    for (const col of world.colliders) {
      const effR = capsuleEffectiveRadius(y, r, col.minY, col.maxY);
      if (effR <= 1e-4) continue;
      if (col.kind === 'cylinder') {
        const dx = px - col.x;
        const dz = pz - col.z;
        const dist = Math.hypot(dx, dz);
        const minDist = col.radius + effR;
        if (dist < minDist) {
          collided = true;
          passMoved = true;
          const nx = dist > 1e-5 ? dx / dist : 1;
          const nz = dist > 1e-5 ? dz / dist : 0;
          px = col.x + nx * minDist;
          pz = col.z + nz * minDist;
          sumNx += nx;
          sumNz += nz;
          if (col.radius <= 1.35) smallRockHit = true;
        }
      } else {
        const { lx, lz } = worldToLocalXZ(px - col.cx, pz - col.cz, col.rotY);
        const clx = clamp(lx, -col.halfX, col.halfX);
        const clz = clamp(lz, -col.halfZ, col.halfZ);
        let ex = lx - clx;
        let ez = lz - clz;
        const dist = Math.hypot(ex, ez);
        if (dist < effR) {
          collided = true;
          passMoved = true;
          let nlx: number;
          let nlz: number;
          if (dist > 1e-5) {
            nlx = ex / dist;
            nlz = ez / dist;
            const push = effR - dist;
            ex = nlx * push;
            ez = nlz * push;
          } else {
            const ox = col.halfX - Math.abs(lx) + effR;
            const oz = col.halfZ - Math.abs(lz) + effR;
            if (ox < oz) {
              nlx = lx >= 0 ? 1 : -1;
              nlz = 0;
              ex = nlx * ox;
              ez = 0;
            } else {
              nlx = 0;
              nlz = lz >= 0 ? 1 : -1;
              ex = 0;
              ez = nlz * oz;
            }
          }
          const pushW = localToWorldXZ(ex, ez, col.rotY);
          const normW = localToWorldXZ(nlx, nlz, col.rotY);
          px += pushW.x;
          pz += pushW.z;
          sumNx += normW.x;
          sumNz += normW.z;
        }
      }
    }
    if (!passMoved) break;
  }

  const nLen = Math.hypot(sumNx, sumNz);
  return {
    x: px,
    z: pz,
    collided,
    normalX: nLen > 1e-5 ? sumNx / nLen : 0,
    normalZ: nLen > 1e-5 ? sumNz / nLen : 0,
    smallRockHit,
  };
}

export function buildOceanStarWorld(): OceanStarWorld {
  const placements: Placement[] = [];
  const colliders: Collider[] = [];
  const steps: WalkStep[] = [];
  const anchors = {} as Record<AnchorName, AnchorRecord>;

  let pSeq = 0;
  let cSeq = 0;
  const nextPid = (prefix: string) => `${prefix}-${++pSeq}`;
  const nextCid = (prefix: string) => `col-${prefix}-${++cSeq}`;

  const addPlacement = (
    p: Omit<Placement, 'id' | 'tier'> & { tier?: WorldTier },
    customId?: string,
  ): Placement => {
    const r = Math.hypot(p.pos.x, p.pos.z);
    const tier: WorldTier =
      p.tier ??
      (p.role === 'backdrop' || r > WORLD_EXPANSION_SPEC.midRadiusM
        ? 'far'
        : r > WORLD_EXPANSION_SPEC.nearRadiusM
          ? 'mid'
          : 'near');
    const full: Placement = {
      ...p,
      tier,
      biome: p.biome ?? biomeAt(p.pos.x, p.pos.z),
      id: customId ?? nextPid(p.kind),
    };
    placements.push(full);
    return full;
  };

  const addCyl = (placementId: string, x: number, z: number, radius: number, minY = -1, maxY = 12): void => {
    colliders.push({ kind: 'cylinder', id: nextCid('cyl'), placementId, x, z, radius, minY, maxY });
  };

  const addBox = (
    placementId: string,
    cx: number,
    cz: number,
    halfX: number,
    halfZ: number,
    rotY = 0,
    minY = -1,
    maxY = 12,
  ): void => {
    colliders.push({ kind: 'box', id: nextCid('box'), placementId, cx, cz, halfX, halfZ, rotY, minY, maxY });
  };

  // ── 1. EIGHT HERO ANCHORS (REF1 exact 1:1 correspondence) ────────────────────────

  // 1) pitted-cliff (left huge blue-azure pitted dome/fin cliff)
  const pittedCliff = addPlacement(
    {
      name: 'pitted-cliff',
      anchor: 'pitted-cliff',
      kind: 'pitted-cliff',
      variant: 0,
      role: 'solid',
      pos: { x: -11.8, y: -0.2, z: -1.6 },
      rotY: 0.18,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 11.4, y: 11.8, z: 13.6 },
    },
    'anchor-pitted-cliff',
  );
  addCyl(pittedCliff.id, -11.4, -4.8, 4.5, -1, 12);
  addCyl(pittedCliff.id, -11.2, -1.2, 4.9, -1, 12);
  addCyl(pittedCliff.id, -10.8, 2.6, 4.4, -1, 12);
  addCyl(pittedCliff.id, -10.2, 5.8, 3.6, -1, 10);
  anchors['pitted-cliff'] = {
    name: 'pitted-cliff',
    placementId: pittedCliff.id,
    pos: pittedCliff.pos,
    size: pittedCliff.size,
    zone: 'left-cliff',
  };

  // 2) emblem-slab (left foreground pale faceted stone stele with glowing cyan leaf rune)
  const emblemSlab = addPlacement(
    {
      name: 'emblem-slab',
      anchor: 'emblem-slab',
      kind: 'emblem-slab',
      variant: 0,
      role: 'solid',
      pos: { x: -5.3, y: terrainHeightAt(-5.3, 4.4), z: 4.4 },
      rotY: 0.34,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 2.0, y: 3.3, z: 1.3 },
    },
    'anchor-emblem-slab',
  );
  addCyl(emblemSlab.id, -5.3, 4.4, 0.95, -0.5, 3.6);
  anchors['emblem-slab'] = {
    name: 'emblem-slab',
    placementId: emblemSlab.id,
    pos: emblemSlab.pos,
    size: emblemSlab.size,
    zone: 'left-cliff',
  };

  // 3) orange-coral (center-back bold multi-branched burnt-orange coral tree)
  const orangeCoral = addPlacement(
    {
      name: 'orange-coral',
      anchor: 'orange-coral',
      kind: 'orange-coral',
      variant: 0,
      role: 'solid',
      pos: { x: -1.4, y: terrainHeightAt(-1.4, -12.6), z: -12.6 },
      rotY: 0.12,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 5.4, y: 7.0, z: 4.2 },
    },
    'anchor-orange-coral',
  );
  addCyl(orangeCoral.id, -1.4, -12.6, 2.2, -0.5, 7.5);
  anchors['orange-coral'] = {
    name: 'orange-coral',
    placementId: orangeCoral.id,
    pos: orangeCoral.pos,
    size: orangeCoral.size,
    zone: 'center-path',
  };

  // 4) sandstone-terrace (right-center warm cream stepped sandstone terrace extending continuously to water surface y=15.48m)
  const sandstoneTerrace = addPlacement(
    {
      name: 'sandstone-terrace',
      anchor: 'sandstone-terrace',
      kind: 'sandstone-terrace',
      variant: 0,
      role: 'hybrid',
      pos: { ...SANDSTONE_TERRACE_SPEC.pos },
      rotY: SANDSTONE_TERRACE_SPEC.rotY,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 14.0, y: 16.2, z: 36.0 },
    },
    'anchor-sandstone-terrace',
  );
  // 47 continuous walkable carved sandstone steps (1:1 aligned with visual monolithic terrace mesh, single rise <= 0.33m <= 0.35m,
  // climbing 15.0m+ from seabed all the way to the water-surface summit platform at y = 15.48m with ZERO air walls!)
  let terraceStepIdx = 0;
  for (const tier of SANDSTONE_TERRACE_TIERS) {
    if (!tier.walkable) continue;
    terraceStepIdx++;
    const sm = (tier.sStart + tier.sEnd) * 0.5;
    const cu = sandstoneTerraceCenterU(sm);
    const midU = cu + (tier.halfWidthR - tier.halfWidthL) * 0.5;
    const halfX = (tier.halfWidthL + tier.halfWidthR) * 0.5;
    const halfZ = (tier.sEnd - tier.sStart) * 0.5;
    const w = terraceLocalToWorld(midU, sm);
    steps.push({
      id: `step-terrace-${terraceStepIdx}`,
      tag: 'terrace-step',
      cx: Number(w.x.toFixed(3)),
      cz: Number(w.z.toFixed(3)),
      halfX: Number(halfX.toFixed(3)),
      halfZ: Number(halfZ.toFixed(3)),
      rotY: SANDSTONE_TERRACE_SPEC.rotY,
      topY: tier.topY,
    });
  }
  // Physical retaining rock & carved stone edge-guard colliders strictly OUTSIDE the walkable staircase corridor
  // (left/right carved parapets + solid mountain buttresses along s = 3.2..33.4 & summit back cliff behind s >= 32.85)
  // — zero air wall at stair entrance or treads, 0 enclosure leaks, player protected from falling off elevated sides!
  {
    const backMidS = 34.45;
    const backCenterU = sandstoneTerraceCenterU(SANDSTONE_TERRACE_SPEC.walkableEndS) + 0.25;
    const backW = terraceLocalToWorld(backCenterU, backMidS);
    addBox(sandstoneTerrace.id, backW.x, backW.z, 5.6, 1.65, SANDSTONE_TERRACE_SPEC.rotY, -1.5, 17.5);

    // Continuous overlapping left edge-guard parapet + mountain buttress colliders (s = 3.6 .. 33.4)
    for (let segS = 3.8; segS <= 33.4; segS += 2.2) {
      const hw = sandstoneTerraceHalfWidths(Math.min(segS, SANDSTONE_TERRACE_SPEC.walkableEndS));
      const approxY = sandstoneTerraceApproxY(Math.min(segS, SANDSTONE_TERRACE_SPEC.walkableEndS));
      const halfW = 1.55;
      const halfD = 1.55;
      const uEdge = sandstoneTerraceCenterU(segS) - hw.halfWidthL - halfW - 0.14;
      const lw = terraceLocalToWorld(uEdge, segS);
      addBox(sandstoneTerrace.id, lw.x, lw.z, halfW, halfD, SANDSTONE_TERRACE_SPEC.rotY, -1.5, Math.max(7.5, approxY + 2.4));
    }
    // Bridge rock shoulder sealing between left stair cliff root and northern lagoon perimeter (behind orange-coral, never in front of stairs)
    const nwBridge = terraceLocalToWorld(sandstoneTerraceCenterU(4.6) - 4.5, 4.6);
    addBox(sandstoneTerrace.id, nwBridge.x, nwBridge.z, 2.2, 2.3, SANDSTONE_TERRACE_SPEC.rotY, -1.5, 6.5);
    const nwBridge2 = terraceLocalToWorld(sandstoneTerraceCenterU(8.4) - 4.6, 8.4);
    addBox(sandstoneTerrace.id, nwBridge2.x, nwBridge2.z, 2.2, 2.3, SANDSTONE_TERRACE_SPEC.rotY, -1.5, 9.0);

    // Continuous overlapping right edge-guard parapet + mountain buttress colliders (s = 5.6 .. 33.4)
    for (let segS = 5.8; segS <= 33.4; segS += 2.2) {
      const hw = sandstoneTerraceHalfWidths(Math.min(segS, SANDSTONE_TERRACE_SPEC.walkableEndS));
      const approxY = sandstoneTerraceApproxY(Math.min(segS, SANDSTONE_TERRACE_SPEC.walkableEndS));
      const halfW = 1.6;
      const halfD = 1.65;
      const uEdge = sandstoneTerraceCenterU(segS) + hw.halfWidthR + halfW + 0.14;
      const rw = terraceLocalToWorld(uEdge, segS);
      addBox(sandstoneTerrace.id, rw.x, rw.z, halfW, halfD, SANDSTONE_TERRACE_SPEC.rotY, -1.5, Math.max(8.5, approxY + 2.4));
    }
    // Right flank root seal connecting staircase right buttress to cave-opening / eastern perimeter ring
    const neBridge = terraceLocalToWorld(sandstoneTerraceCenterU(10.5) + 6.2, 10.5);
    addBox(sandstoneTerrace.id, neBridge.x, neBridge.z, 2.2, 2.4, SANDSTONE_TERRACE_SPEC.rotY, -1.5, 9.5);
  }
  anchors['sandstone-terrace'] = {
    name: 'sandstone-terrace',
    placementId: sandstoneTerrace.id,
    pos: sandstoneTerrace.pos,
    size: sandstoneTerrace.size,
    zone: 'right-terrace',
  };

  // 5) cave-opening (right midground cool blue-grey faceted rock massif with arched dark cave + pink crystal)
  const caveOpening = addPlacement(
    {
      name: 'cave-opening',
      anchor: 'cave-opening',
      kind: 'cave-opening',
      variant: 0,
      role: 'hybrid',
      pos: { x: 12.6, y: 0.15, z: -2.8 },
      rotY: -0.32,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 8.2, y: 6.0, z: 8.6 },
    },
    'anchor-cave-opening',
  );
  const caveShelfY = Number((terrainHeightAt(7.6, -2.2) + 0.24).toFixed(3));
  steps.push({
    id: 'step-cave-shelf',
    tag: 'cave-shelf',
    cx: 8.4,
    cz: -2.4,
    halfX: 2.3,
    halfZ: 2.4,
    rotY: -0.2,
    topY: caveShelfY,
  });
  addCyl(caveOpening.id, 13.0, -5.6, 3.8, -0.5, 7.0);
  addCyl(caveOpening.id, 13.6, -2.2, 3.9, -0.5, 7.0);
  addCyl(caveOpening.id, 13.2, 1.4, 3.8, -0.5, 6.5);
  anchors['cave-opening'] = {
    name: 'cave-opening',
    placementId: caveOpening.id,
    pos: caveOpening.pos,
    size: caveOpening.size,
    zone: 'right-terrace',
  };

  // 6) blob-coral (right foreground plump lime-green dome coral with creamy-white polka spots)
  const blobCoral = addPlacement(
    {
      name: 'blob-coral',
      anchor: 'blob-coral',
      kind: 'blob-coral',
      variant: 0,
      role: 'solid',
      pos: { x: 4.9, y: terrainHeightAt(4.9, 5.7), z: 5.7 },
      rotY: -0.45,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 2.4, y: 2.3, z: 2.2 },
    },
    'anchor-blob-coral',
  );
  addCyl(blobCoral.id, 4.9, 5.7, 1.15, -0.5, 2.5);
  anchors['blob-coral'] = {
    name: 'blob-coral',
    placementId: blobCoral.id,
    pos: blobCoral.pos,
    size: blobCoral.size,
    zone: 'right-terrace',
  };

  // 7) starfish (left-center foreground bright orange 5-armed starfish on the wet sand path)
  const starfish = addPlacement(
    {
      name: 'starfish',
      anchor: 'starfish',
      kind: 'starfish',
      variant: 0,
      role: 'deco',
      pos: { x: -1.15, y: terrainHeightAt(-1.15, 5.15) + 0.03, z: 5.15 },
      rotY: 0.42,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 1.15, y: 0.22, z: 1.15 },
    },
    'anchor-starfish',
  );
  anchors['starfish'] = {
    name: 'starfish',
    placementId: starfish.id,
    pos: starfish.pos,
    size: starfish.size,
    zone: 'center-path',
  };

  // 8) ridge-backdrop (far background sweeping indigo-purple mountain ridges + arched horn)
  const ridgeBackdrop = addPlacement(
    {
      name: 'ridge-backdrop',
      anchor: 'ridge-backdrop',
      kind: 'ridge-backdrop',
      variant: 0,
      role: 'backdrop',
      pos: { x: 0, y: -0.6, z: -26.5 },
      rotY: 0,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 72.0, y: 24.0, z: 18.0 },
    },
    'anchor-ridge-backdrop',
  );
  anchors['ridge-backdrop'] = {
    name: 'ridge-backdrop',
    placementId: ridgeBackdrop.id,
    pos: ridgeBackdrop.pos,
    size: ridgeBackdrop.size,
    zone: 'backdrop',
  };

  // ── 2. CORE REF1 FRAMING ROCKS + EXPANDED 360° NATURAL PERIMETER ENCLOSURE (Zero invisible walls!) ──
  // Keep iconic REF1 north-flank framing rocks & side corner anchors while opening wide walkable passes
  // South, SW, and SE into the expanded >10x coral-reef lagoon!
  const coreFramingRocks: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rotY: number; blue?: boolean; solid?: boolean }> = [
    // North-west wall (between pitted-cliff and orange-coral — preserves REF1 back-left silhouette)
    { x: -9.8, z: -8.2, sx: 3.4, sy: 2.8, sz: 3.2, rotY: 0.3, blue: true, solid: true },
    { x: -7.2, z: -10.4, sx: 3.6, sy: 2.5, sz: 3.0, rotY: -0.4, blue: true, solid: true },
    { x: -4.4, z: -12.0, sx: 3.2, sy: 2.1, sz: 2.6, rotY: 0.5, solid: true },
    // NW rocky shoulder peak cap at (-14.2, -14.2) so players don't climb the steep >12° back slope
    { x: -14.2, z: -14.2, sx: 4.4, sy: 3.2, sz: 4.2, rotY: 0.25, blue: true, solid: true },
    // North-center bridge (behind orange-coral to sandstone-terrace — closes gap behind orange-coral into ridge-backdrop)
    { x: 1.4, z: -13.2, sx: 3.0, sy: 2.2, sz: 2.6, rotY: -0.3, solid: true },
    // East-north gap (between sandstone-terrace right flank and cave-opening — clear of stair treads!)
    { x: 12.6, z: -8.2, sx: 3.4, sy: 2.8, sz: 3.2, rotY: 0.4, blue: true, solid: true },
    // Framing corner stones flanking the wide south/SW/SE lagoon passes (keep REF1 bottom corners grounded!)
    { x: 10.6, z: 7.4, sx: 2.4, sy: 1.5, sz: 2.2, rotY: 0.25, solid: true },
    { x: -8.8, z: 8.4, sx: 2.6, sy: 1.55, sz: 2.3, rotY: 0.5, solid: true },
    { x: -10.8, z: 6.8, sx: 2.8, sy: 2.1, sz: 2.5, rotY: -0.2, blue: true, solid: true },
  ];

  for (let i = 0; i < coreFramingRocks.length; i++) {
    const r = coreFramingRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.15;
    const p = addPlacement({
      name: `core-frame-rock-${i + 1}`,
      kind: r.blue ? 'boulder-blue' : 'boulder-grey',
      variant: i % 6,
      role: r.solid === false ? 'deco' : 'solid',
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.6, y: r.sy * 1.2, z: r.sz * 1.6 },
    });
    if (r.solid !== false) {
      // Collider height matches visual rock volume while remaining >= y+0.72 so player (maxStep=0.45) cannot climb over
      addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.78, -1, Math.max(y + r.sy * 1.15, y + 0.72));
    }
  }

  // Outer 360° Physical Reef Wall Ring along lagoonBoundaryPointAt(angle):
  // 58 tightly overlapping visible solid reef boulders / pitted blue rocks sealing the >2,200 m² lagoon
  // with ZERO invisible walls (every collider links 1:1 to a visible solid placement).
  const outerRingCount = 58;
  for (let i = 0; i < outerRingCount; i++) {
    const ang = (i / outerRingCount) * Math.PI * 2;
    const bp = lagoonBoundaryPointAt(ang);
    // Keep the extended walkable sandstone staircase corridor 100% clear of obstructing perimeter boulders!
    if (isInsideStaircaseCorridor(bp.x, bp.z, 2.4, 1.2)) continue;
    // Keep northern REF1 sightline rocks behind orange-coral low enough not to intrude into REF1 view
    const isNorthCenter = bp.z < -12.0 && Math.abs(bp.x) < 13.5;
    const sx = isNorthCenter ? 3.2 : 3.7 + (i % 3) * 0.55;
    const sz = isNorthCenter ? 2.9 : 3.5 + ((i + 1) % 3) * 0.5;
    const sy = isNorthCenter ? 2.1 + (i % 2) * 0.35 : 2.6 + (i % 4) * 0.65;
    const isBlue = i % 3 === 0 || (!isNorthCenter && i % 5 === 0);
    const y = terrainHeightAt(bp.x, bp.z) - 0.25;
    const p = addPlacement({
      name: `perimeter-rock-${i + 1}`,
      kind: isBlue ? 'boulder-blue' : 'boulder-grey',
      variant: i % 6,
      role: 'solid',
      tier: Math.hypot(bp.x, bp.z) > WORLD_EXPANSION_SPEC.nearRadiusM ? 'mid' : 'near',
      pos: { x: bp.x, y, z: bp.z },
      rotY: ang + (i % 5) * 0.37,
      scale: { x: sx, y: sy, z: sz },
      size: { x: sx * 1.7, y: sy * 1.35, z: sz * 1.7 },
    });
    addCyl(p.id, bp.x, bp.z, Math.max(sx, sz) * 0.92, -1.5, y + sy * 1.6 + 2.0);
  }

  // ── 3. INTERIOR FOREGROUND & MIDGROUND BOULDERS (matching REF1/REF5/REF6) ────────
  const accentRocks: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rotY: number; solid: boolean }> = [
    // Flanking stones beside emblem-slab (lower-left)
    { x: -6.4, z: 5.2, sx: 1.25, sy: 1.05, sz: 1.15, rotY: 0.5, solid: true },
    { x: -3.55, z: 5.55, sx: 1.32, sy: 0.72, sz: 1.12, rotY: -0.35, solid: true },
    // Lower-center foreground grey rock right of starfish (compact like REF5/REF6)
    { x: 1.55, z: 8.2, sx: 1.18, sy: 0.56, sz: 0.98, rotY: 0.25, solid: true },
    // Foreground-right rock cluster around blob-coral
    { x: 6.7, z: 6.4, sx: 1.85, sy: 1.02, sz: 1.48, rotY: -0.4, solid: true },
    { x: 4.35, z: 8.1, sx: 1.38, sy: 0.66, sz: 1.2, rotY: 0.18, solid: true },
    // Low grey rock ledges along left-mid path edge
    { x: -2.4, z: -2.6, sx: 1.15, sy: 0.52, sz: 0.95, rotY: 0.6, solid: false },
    // Mid-right rock shelf accents near cave approach
    { x: 9.8, z: 1.6, sx: 1.85, sy: 1.15, sz: 1.55, rotY: -0.5, solid: true },
    // Extra midground low reef stones framing the clearing edges (deco)
    { x: -5.2, z: -4.4, sx: 1.35, sy: 0.65, sz: 1.15, rotY: 0.4, solid: false },
    { x: 3.9, z: -5.8, sx: 1.1, sy: 0.48, sz: 0.95, rotY: -0.25, solid: false },
    { x: 6.2, z: -0.4, sx: 1.2, sy: 0.55, sz: 1.05, rotY: 0.72, solid: false },
    { x: -4.2, z: 1.8, sx: 0.95, sy: 0.45, sz: 0.85, rotY: -0.6, solid: false },
    // Small seabed reef rock chunks & weathered outcrops along sand-to-reef transitions (deco)
    { x: -2.85, z: 3.15, sx: 0.62, sy: 0.30, sz: 0.54, rotY: 0.9, solid: false },
    { x: 2.95, z: 3.95, sx: 0.58, sy: 0.28, sz: 0.52, rotY: -0.8, solid: false },
    { x: 4.55, z: 1.45, sx: 0.68, sy: 0.34, sz: 0.60, rotY: 0.35, solid: false },
    { x: -3.55, z: -1.15, sx: 0.66, sy: 0.32, sz: 0.56, rotY: 1.25, solid: false },
    { x: 2.35, z: -4.25, sx: 0.60, sy: 0.28, sz: 0.52, rotY: -1.1, solid: false },
    { x: -1.95, z: -6.15, sx: 0.72, sy: 0.35, sz: 0.64, rotY: 0.52, solid: false },
    { x: 5.15, z: -3.45, sx: 0.74, sy: 0.36, sz: 0.62, rotY: -0.42, solid: false },
    { x: -5.55, z: -1.85, sx: 0.76, sy: 0.38, sz: 0.66, rotY: 1.65, solid: false },
  ];

  for (let i = 0; i < accentRocks.length; i++) {
    const r = accentRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.08;
    const p = addPlacement({
      name: `accent-rock-${i + 1}`,
      kind: 'boulder-grey',
      variant: (i + 1) % 6,
      role: r.solid ? 'solid' : 'deco',
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.4, y: r.sy * 1.1, z: r.sz * 1.4 },
    });
    if (r.solid) {
      // Low small foreground rocks use a compact core radius so they never create pinch-traps beside landmarks
      const radFactor = r.sy <= 0.75 ? 0.42 : 0.58;
      addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * radFactor, -0.5, Math.max(y + r.sy * 1.05, y + 0.68));
    }
  }

  // ── 4. HERO-GRADE CORAL, CRYSTAL, MUSHROOM & KELP PLACEMENTS (Instanced GLBs) ────
    // Bright pink branching corals (beside emblem-slab, along pitted-cliff, terrace & cave)
  const pinkCorals: Array<[number, number, number, number, number]> = [
    [-3.75, 4.45, 0.0, 1.48, 0.3],
    [-2.75, 3.35, 0.0, 0.88, -0.4],
    [-6.6, 1.8, 0.0, 1.18, -0.5],
    [-7.8, -3.5, 0.55, 1.3, 0.8],
    [8.2, -7.2, 1.2, 0.95, -0.4],
    [10.2, -5.8, 1.55, 0.88, 0.6],
    [-6.4, -0.6, 0.35, 1.05, 0.15],
    [-5.8, -6.0, 0.18, 0.95, -0.8],
    [7.4, -8.8, 1.65, 0.85, 0.45],
    [9.2, -4.6, 0.9, 0.78, -0.6],
    [-4.9, 2.9, 0.05, 0.76, 1.1],
    [-8.4, 3.6, 0.9, 1.15, -0.25],
    [4.4, -8.4, 0.45, 0.72, 0.7],
    // Dense North Coral Forest canopy pink branching corals (strictly z <= -6.8 to keep REF1 foreground-sand warm gold!)
    [-6.8, -7.2, 0.04, 1.56, 0.88],
    [-4.8, -7.4, 0.0, 1.36, -0.65],
    [-5.6, -8.8, 0.0, 1.52, 1.05],
    [-3.8, -9.2, 0.0, 1.34, -0.78],
    [-6.2, -9.8, 0.08, 1.54, 0.35],
    [-2.8, -10.2, 0.0, 1.28, 0.92],
    [2.6, -8.2, 0.0, 1.26, 0.64],
    [1.4, -9.8, 0.0, 1.30, -0.38],
  ];
  for (let i = 0; i < pinkCorals.length; i++) {
    const [x, z, dy, sc, rotY] = pinkCorals[i];
    addPlacement({
      name: `pink-coral-${i + 1}`,
      kind: 'pink-coral',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.4, y: sc * 1.9, z: sc * 1.2 },
    });
  }

  // Purple-magenta branching corals (left-mid beside clearing, cliff base, terrace margin)
  const purpleCorals: Array<[number, number, number, number]> = [
    [-3.6, 0.4, 1.2, 0.4],
    [-4.4, -3.8, 1.02, -0.7],
    [1.8, -8.2, 0.88, 0.2],
    [-5.6, -2.0, 0.92, 0.95],
    [-3.1, -5.6, 0.82, -0.35],
    [3.8, -6.6, 0.74, 0.55],
    [6.6, 2.8, 0.78, -0.9],
    [-2.7, 3.2, 0.65, 0.25],
    [8.2, -1.2, 0.72, 1.2],
    [-6.6, -7.8, 1.05, -0.45],
    // Dense North Coral Forest purple-magenta branching corals (strictly z <= -6.8 for clean REF1 foreground!)
    [-7.0, -6.8, 1.38, 0.22],
    [-4.6, -7.6, 1.34, -0.42],
    [-6.2, -8.6, 1.42, -1.05],
    [-4.0, -10.2, 1.28, 0.48],
    [-5.4, -7.2, 1.22, 1.32],
    [-3.2, -8.6, 1.20, -0.18],
    [2.8, -7.4, 1.18, -0.32],
    [2.4, -9.4, 1.24, -0.88],
  ];
  for (let i = 0; i < purpleCorals.length; i++) {
    const [x, z, sc, rotY] = purpleCorals[i];
    addPlacement({
      name: `purple-coral-${i + 1}`,
      kind: 'purple-coral',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.2, y: sc * 1.4, z: sc * 1.2 },
    });
  }

  // Small orange spiky coral tufts near orange-coral base & mid-left reef
  const orangeTufts: Array<[number, number, number, number]> = [
    [-0.2, -8.8, 1.1, 0.3],
    [-2.8, -7.6, 0.92, -0.5],
    [-7.2, 3.8, 0.82, 0.8],
    [1.2, -9.6, 0.85, -0.2],
    [-4.5, -8.8, 0.95, 0.6],
    [3.2, -7.8, 0.72, -0.75],
    [-1.4, -9.8, 0.78, 1.1],
    [6.1, -5.6, 0.62, 0.25],
  ];
  for (let i = 0; i < orangeTufts.length; i++) {
    const [x, z, sc, rotY] = orangeTufts[i];
    addPlacement({
      name: `orange-tuft-${i + 1}`,
      kind: 'orange-tuft',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc, y: sc * 1.2, z: sc },
    });
  }

  // Glowing cyan-blue branching corals -> coral-blue.glb (now layout-driven!)
  const blueCorals: Array<[number, number, number, number, number]> = [
    [-6.4, -6.2, -0.04, 1.55, 0.45],
    [-8.0, -9.0, 0.15, 1.75, 0.2],
    [9.8, 4.2, -0.04, 1.3, -0.7],
    [-7.8, 6.2, -0.04, 1.25, 0.7],
    [-5.4, -8.4, 0.0, 1.15, -0.3],
    [2.6, -10.8, 0.05, 1.35, 0.5],
    [8.8, -6.0, 0.2, 1.05, -0.5],
    [7.6, 3.8, -0.02, 0.95, 0.9],
    [-6.8, -3.4, 0.1, 1.1, -0.15],
  ];
  for (let i = 0; i < blueCorals.length; i++) {
    const [x, z, dy, sc, rotY] = blueCorals[i];
    addPlacement({
      name: `blue-coral-${i + 1}`,
      kind: 'blue-coral',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.2, y: sc * 1.4, z: sc * 1.2 },
    });
  }

  // Pastel pink/lavender flat-capped coral mushrooms scattered across clearing (REF1/REF5/REF6!)
  const mushrooms: Array<[number, number, number, number]> = [
    [-1.6, -2.4, 1.22, 0.2],
    [-0.9, -2.1, 0.85, -0.3],
    [2.4, -2.8, 1.05, -0.5],
    [2.85, -2.45, 0.68, 0.6],
    [1.4, 2.2, 0.82, 0.4],
    [0.9, 2.5, 0.52, 0.8],
    [1.85, 2.15, 0.56, -0.4],
    [2.6, 0.4, 0.78, -0.3],
    [3.05, 0.55, 0.48, 0.9],
    [5.8, -0.6, 0.88, 0.6],
    [4.8, 0.9, 0.68, 0.5],
    [7.6, 4.6, 1.05, -0.2],
    [8.0, 4.9, 0.75, 0.2],
    [1.5, -6.2, 0.9, 0.1],
    [2.1, -5.8, 0.58, -0.7],
    [-2.5, -4.2, 0.72, 0.35],
    [4.2, -3.8, 0.66, -0.55],
    [5.6, 2.6, 0.62, 0.85],
  ];
  for (let i = 0; i < mushrooms.length; i++) {
    const [x, z, sc, rotY] = mushrooms[i];
    addPlacement({
      name: `mushroom-cluster-${i + 1}`,
      kind: 'mushroom-cluster',
      variant: i % 3,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.1, y: sc * 0.7, z: sc * 1.1 },
    });
  }

  // Glowing cyan/ice crystals (left-back clearing, foreground rocks, terrace & cave approach — REF5/REF6!)
  const crystals: Array<[number, number, number, number, number]> = [
    [-5.8, -7.2, 0.0, 1.08, 0.4],
    [6.4, -4.4, 0.08, 0.82, -0.3],
    [10.6, -2.5, 0.14, 1.38, -0.7],
    [3.35, 6.85, 0.0, 0.52, 0.55], // Signature REF5 foreground cyan crystal spark tucked beside right boulder!
    [7.2, -2.2, 0.24, 0.65, 0.2], // Mid-right glowing crystal on rock ledge (REF5/REF6!)
    [-4.8, -5.2, 0.0, 0.58, -0.8],
    [4.4, -6.1, 0.05, 0.56, 0.9],
    [-6.2, 3.4, 0.0, 0.48, -0.4],
    [8.6, 1.2, 0.02, 0.62, 0.3],
  ];
  for (let i = 0; i < crystals.length; i++) {
    const [x, z, dy, sc, rotY] = crystals[i];
    addPlacement({
      name: `crystal-cluster-${i + 1}`,
      kind: 'crystal-cluster',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 0.8, y: sc * 1.3, z: sc * 0.8 },
    });
  }

  // Teal spiky agave/sea-kelp crowns (left foreground beside emblem-slab, cave crown, reef flanks)
  const agaves: Array<[number, number, number, number, number]> = [
    [-7.1, 5.4, 0.0, 1.28, 0.25],
    [11.8, -4.2, 3.8, 1.55, -0.35], // Signature crown above cave-opening (REF1/REF5/REF6 top-right!)
    [-6.9, 6.2, -0.05, 0.72, 0.35],
    [7.4, 5.8, -0.05, 0.66, -0.45],
    [-7.8, -6.6, 0.1, 0.92, 0.8],
    [9.4, -7.8, 1.4, 0.88, -0.5],
    [9.2, 3.4, 0.0, 0.75, 0.6],
    [-5.8, 0.6, 0.0, 0.68, -0.25],
  ];
  for (let i = 0; i < agaves.length; i++) {
    const [x, z, dy, sc, rotY] = agaves[i];
    addPlacement({
      name: `agave-tuft-${i + 1}`,
      kind: 'agave-tuft',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.4, y: sc * 1.8, z: sc * 1.4 },
    });
  }

  // ── 5. DETERMINISTIC HIGH-DENSITY SEABED SCATTER (150+ ON-SCREEN ELEMENTS!) ──────
  // All scatter coordinates are generated deterministically here in src/game/ocean-star.ts
  // so layout tests assert exact density, channel clarity, and REF1 framing.
  const rng = mulberry32(4091);

  const isNearBlockedHeroFace = (x: number, z: number): boolean => {
    // Keep emblem-slab front face & starfish & spawn clear of clutter
    if (Math.hypot(x - -5.0, z - 4.7) < 1.15) return true;
    if (Math.hypot(x - -1.15, z - 5.15) < 0.85) return true;
    if (Math.hypot(x - OCEAN_STAR.spawn.x, z - OCEAN_STAR.spawn.z) < 1.15) return true;
    return false;
  };

  // (5a) Stylized coastal grass & moss tufts (72 instances hugging rock roots, cliff base & margins)
  const coreGrassSpots: Array<[number, number, number]> = [
    [-6.0, 4.9, 1.02], [-5.6, 5.8, 1.0], [-4.9, 5.4, 0.95], [-4.3, 5.5, 0.9],
    [-3.8, 5.1, 0.88], [-2.7, 5.8, 0.92], [-2.5, 6.2, 0.85], [-1.8, 6.4, 0.82],
    [-0.6, 6.7, 0.86], [-0.1, 7.2, 0.95], [0.4, 6.9, 0.95], [1.5, 7.1, 0.92],
    [2.2, 7.2, 1.05], [2.8, 6.3, 0.92], [3.1, 6.9, 1.02], [4.1, 6.9, 1.15],
    [4.5, 6.5, 1.1], [5.2, 4.3, 0.85], [5.8, 6.0, 0.95], [6.1, 5.4, 0.9],
    [6.9, 5.4, 1.0], [7.8, 4.1, 0.9], [7.8, 2.8, 1.0], [8.4, 2.2, 0.95],
    [7.4, -0.4, 0.88], [6.4, 1.4, 0.95], [6.2, -3.2, 0.9], [5.6, -2.2, 0.92],
    [4.4, -6.2, 0.88], [4.4, -7.8, 0.9], [3.8, -5.2, 0.85], [2.4, -7.0, 0.82],
    [2.2, -2.4, 0.78], [0.5, -4.2, 0.8], [-1.2, -2.2, 0.78], [-1.8, -5.8, 0.9],
    [-2.6, -4.6, 0.85], [-3.6, -1.5, 0.88], [-3.9, -2.5, 0.92], [-4.4, 0.2, 0.95],
    [-4.8, 2.2, 0.95], [-5.2, 3.0, 0.9], [-3.1, 2.8, 0.76], [-2.2, 3.8, 0.75],
    [3.2, 3.5, 0.85], [3.8, 2.4, 0.74],
  ];
  for (let i = 0; i < coreGrassSpots.length; i++) {
    const [x, z, sc] = coreGrassSpots[i];
    addPlacement({
      name: `grass-tuft-${i + 1}`,
      kind: 'grass-tuft',
      variant: i % 3,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.85 + rng() * 0.3), z: sc },
      size: { x: sc * 0.9, y: sc * 0.55, z: sc * 0.9 },
    });
  }
  // Additional rock-hugging micro grass clusters around boulders, terrace & cave ledges
  const rockAnchorsForGrass: Array<[number, number, number]> = [
    [-6.4, 5.2, 1.4], [-3.2, 5.5, 1.6], [0.85, 7.4, 1.5], [3.4, 7.6, 1.6],
    [4.9, 5.7, 1.7], [6.7, 6.4, 1.8], [9.8, 1.6, 1.8], [6.2, -0.4, 1.3],
    [-5.2, -4.4, 1.5], [-4.2, 1.8, 1.2], [3.9, -5.8, 1.3], [-2.4, -2.6, 1.2],
    [5.2, -7.0, 2.2], [7.8, -3.0, 2.0],
  ];
  let grassIdx = coreGrassSpots.length;
  for (const [rx, rz, rad] of rockAnchorsForGrass) {
    for (let k = 0; k < 2; k++) {
      const a = rng() * Math.PI * 2;
      const dist = rad * (0.78 + rng() * 0.42);
      const gx = rx + Math.cos(a) * dist;
      const gz = rz + Math.sin(a) * dist;
      if (isNearBlockedHeroFace(gx, gz)) continue;
      const sc = 0.62 + rng() * 0.45;
      addPlacement({
        name: `grass-tuft-${++grassIdx}`,
        kind: 'grass-tuft',
        variant: grassIdx % 3,
        role: 'deco',
        pos: { x: gx, y: terrainHeightAt(gx, gz), z: gz },
        rotY: rng() * Math.PI * 2,
        scale: { x: sc, y: sc * (0.85 + rng() * 0.35), z: sc },
        size: { x: sc * 0.85, y: sc * 0.5, z: sc * 0.85 },
      });
    }
  }

  // (5b) 3 Flowing Underwater Seagrass Bands zoned across shallow-shoal / mid-meadow / deep-reef
  // aligned strictly to SEABED_CURRENT_DIR with distinct ecological phase offsets (MAP-PLAN §4 + A38)
  const seagrassBandSpecs: SeagrassBandSpec[] = [
    {
      id: 'seagrass-band-core',
      biome: 'core',
      zone: 'mid-meadow',
      phaseOffset: 0.45,
      swayAmp: 0.18,
      flowDir: { ...SEABED_CURRENT_DIR },
      points: [
        { x: -6.8, z: 4.4, scale: 1.1 },
        { x: -6.2, z: 3.2, scale: 0.95 },
        { x: -6.6, z: 0.9, scale: 1.05 },
        { x: -6.4, z: -1.6, scale: 1.1 },
        { x: -5.2, z: 2.0, scale: 0.9 },
        { x: -4.4, z: -0.8, scale: 0.88 },
        { x: -3.6, z: 3.9, scale: 0.84 },
        { x: -4.8, z: 6.1, scale: 1.0 },
        { x: -5.4, z: 5.2, scale: 0.92 },
        { x: -4.2, z: 4.8, scale: 0.88 },
        { x: 4.4, z: 4.4, scale: 0.92 },
        { x: 4.2, z: 5.1, scale: 0.82 },
        { x: 4.0, z: 2.6, scale: 0.86 },
        { x: 4.4, z: -1.8, scale: 0.84 },
      ],
    },
    {
      id: 'seagrass-band-north',
      biome: 'north',
      zone: 'deep-reef',
      phaseOffset: 2.15,
      swayAmp: 0.24,
      flowDir: { ...SEABED_CURRENT_DIR },
      points: [
        { x: -6.8, z: -4.6, scale: 1.15 },
        { x: -6.0, z: -5.6, scale: 1.08 },
        { x: -5.5, z: -6.8, scale: 1.04 },
        { x: -4.4, z: -7.4, scale: 1.12 },
        { x: -3.8, z: -8.5, scale: 0.98 },
        { x: -2.8, z: -9.0, scale: 1.06 },
        { x: -1.8, z: -9.4, scale: 1.05 },
        { x: -0.4, z: -7.4, scale: 0.92 },
        { x: 0.6, z: -8.6, scale: 1.02 },
        { x: 1.6, z: -9.2, scale: 0.95 },
        { x: 2.4, z: -7.8, scale: 0.92 },
        { x: 3.6, z: -7.6, scale: 0.94 },
        { x: 3.2, z: -6.0, scale: 0.90 },
        { x: -3.9, z: -4.8, scale: 0.88 },
        { x: -5.2, z: -8.8, scale: 1.10 },
        { x: -6.4, z: -7.8, scale: 1.14 },
        { x: -2.2, z: -6.2, scale: 0.96 },
        { x: 1.4, z: -6.4, scale: 0.94 },
      ],
    },
    {
      id: 'seagrass-band-south',
      biome: 'south',
      zone: 'shallow-shoal',
      phaseOffset: 4.05,
      swayAmp: 0.13,
      flowDir: { ...SEABED_CURRENT_DIR },
      points: [
        { x: -6.8, z: 8.4, scale: 1.05 },
        { x: -6.2, z: 10.0, scale: 0.98 },
        { x: -5.0, z: 11.4, scale: 0.94 },
        { x: -3.4, z: 12.6, scale: 0.92 },
        { x: -1.4, z: 13.4, scale: 0.90 },
        { x: 1.2, z: 13.6, scale: 0.90 },
        { x: 3.4, z: 13.0, scale: 0.94 },
        { x: 5.4, z: 11.8, scale: 0.98 },
        { x: 6.8, z: 10.2, scale: 1.02 },
        { x: 7.4, z: 8.6, scale: 1.04 },
        { x: 6.8, z: 6.8, scale: 0.96 },
        { x: -7.2, z: 6.8, scale: 1.08 },
      ],
    },
  ];
  let sgIdx = 0;
  for (let bIdx = 0; bIdx < seagrassBandSpecs.length; bIdx++) {
    const band = seagrassBandSpecs[bIdx];
    for (let i = 0; i < band.points.length; i++) {
      const pt = band.points[i];
      const jx = pt.x + (rng() - 0.5) * 0.38;
      const jz = pt.z + (rng() - 0.5) * 0.38;
      addPlacement({
        name: `seagrass-blade-${++sgIdx}`,
        kind: 'seagrass-blade',
        variant: bIdx, // 0=core band, 1=north band, 2=south band -> 3 real InstancedMesh groups!
        role: 'deco',
        biome: band.biome,
        bandId: band.id,
        pos: { x: jx, y: terrainHeightAt(jx, jz), z: jz },
        rotY: Math.atan2(band.flowDir.x, band.flowDir.z) + (rng() - 0.5) * 0.35,
        scale: { x: pt.scale, y: pt.scale * (0.9 + rng() * 0.35), z: pt.scale },
        size: { x: pt.scale * 0.7, y: pt.scale * 1.15, z: pt.scale * 0.7 },
      });
    }
  }

  // (5c) Small reef coral clusters & fan corals (heavily enriched in North Coral Forest, sparse in East/South)
  const smallCoralSpots: Array<[number, number, number, number?]> = [
    [-4.5, 4.9, 0.72], [-3.1, 4.8, 0.65], [-5.4, 1.2, 0.78], [-4.8, -1.8, 0.74],
    [-5.8, -4.8, 0.85, 0], [-4.0, -7.2, 0.82, 1], [-2.2, -8.4, 0.78, 0], [0.6, -8.2, 0.76, 1],
    [2.8, -7.2, 0.72, 0], [4.6, -5.6, 0.74, 1], [6.4, -3.6, 0.78, 3], [7.6, -1.8, 0.72, 3],
    [7.8, 0.8, 0.76, 3], [4.2, 6.2, 0.68], [2.4, 6.4, 0.62], [-0.4, 6.4, 0.6],
    [-2.4, 6.1, 0.64], [-4.2, -3.0, 0.66], [-2.8, -1.2, 0.58], [3.6, -1.8, 0.62],
    [4.4, 1.8, 0.64], [3.4, 4.4, 0.6], [-3.4, 1.6, 0.66], [1.4, -4.8, 0.58, 0],
    [-6.2, -6.8, 0.84, 1],
    // Dense North Coral Forest saturated pink/purple coral undergrowth (strictly z <= -6.8, lightweight stylized meshes!)
    [-6.6, -6.8, 0.96, 0], [-5.4, -6.9, 0.92, 1], [-4.4, -7.0, 0.88, 0], [-3.2, -7.1, 0.86, 1],
    [-6.0, -7.4, 0.94, 0], [-4.8, -7.8, 0.90, 1], [-3.6, -7.6, 0.84, 0], [-2.4, -7.4, 0.80, 1],
    [-5.6, -8.2, 0.96, 0], [-4.4, -8.4, 0.92, 1], [-3.2, -8.2, 0.86, 0], [-1.8, -8.0, 0.78, 1],
    [-6.4, -8.8, 0.96, 1], [-5.0, -9.2, 0.92, 0], [-3.8, -9.4, 0.88, 1], [-2.6, -9.2, 0.84, 0],
    [-1.2, -9.6, 0.80, 1], [0.2, -7.4, 0.78, 0], [1.6, -7.6, 0.84, 1], [2.4, -7.0, 0.80, 0],
    [3.4, -7.2, 0.82, 1], [1.8, -8.8, 0.86, 0], [3.2, -8.8, 0.84, 1], [0.8, -9.4, 0.80, 0],
    [-5.8, -9.8, 0.94, 1], [-4.6, -10.4, 0.94, 1], [-3.0, -10.2, 0.88, 0], [-6.8, -8.0, 0.96, 0],
    [-4.0, -8.8, 0.86, 0], [-5.2, -8.6, 0.92, 1], [-6.0, -9.2, 0.94, 0], [-3.4, -9.8, 0.88, 1],
  ];
  for (let i = 0; i < smallCoralSpots.length; i++) {
    const [cx, cz, sc, forcedVar] = smallCoralSpots[i];
    addPlacement({
      name: `small-coral-${i + 1}`,
      kind: 'small-coral',
      variant: forcedVar ?? i % 4, // 0=pink-fan, 1=purple-cluster, 2=orange-bud, 3=cyan-tube
      role: 'deco',
      pos: { x: cx, y: terrainHeightAt(cx, cz), z: cz },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.85 + rng() * 0.3), z: sc },
      size: { x: sc * 0.8, y: sc * 0.75, z: sc * 0.8 },
    });
  }

  // (5d) Wet seabed pebbles & coastal gravel stones (biome-density-aware: dense in North, medium in Core, sparse in East & South!)
  let pebbleCount = 0;
  // Ring 1: tight tidal pebbles around foreground & midground boulders
  for (const r of accentRocks) {
    const rockBiome = biomeAt(r.x, r.z);
    const repeats = rockBiome === 'north' ? 4 : rockBiome === 'core' ? 3 : 1;
    for (let k = 0; k < repeats; k++) {
      const a = rng() * Math.PI * 2;
      const dist = Math.max(r.sx, r.sz) * (0.72 + rng() * 0.55);
      const px = r.x + Math.cos(a) * dist;
      const pz = r.z + Math.sin(a) * dist;
      if (px < -10.5 || px > 10.5 || pz < -11.5 || pz > 9.0) continue;
      const sc = 0.42 + rng() * 0.72;
      addPlacement({
        name: `pebble-${++pebbleCount}`,
        kind: 'pebble',
        variant: pebbleCount % 4,
        role: 'deco',
        pos: { x: px, y: terrainHeightAt(px, pz) - 0.01, z: pz },
        rotY: rng() * Math.PI * 2,
        scale: { x: sc, y: sc * (0.55 + rng() * 0.35), z: sc * (0.78 + rng() * 0.36) },
        size: { x: sc * 0.45, y: sc * 0.22, z: sc * 0.4 },
      });
    }
  }
  // Ring 2: scattered seabed pebbles & reef rubble (weighted toward North Coral Forest & Core Shoal)
  for (let i = 0; i < 92; i++) {
    const z = i < 42 ? -10.6 + rng() * 6.0 : -4.4 + rng() * 11.0;
    const side = i % 2 === 0 ? -1 : 1;
    const pathX = pathCenterXAt(z);
    const offset = side * (1.0 + rng() * 5.2);
    const px = clamp(pathX + offset, -8.8, 7.6);
    const b = biomeAt(px, z);
    if ((b === 'east' || b === 'south') && i % 4 !== 0) continue;
    if (isNearBlockedHeroFace(px, z)) continue;
    const sc = 0.34 + rng() * 0.84;
    addPlacement({
      name: `pebble-${++pebbleCount}`,
      kind: 'pebble',
      variant: pebbleCount % 4,
      role: 'deco',
      pos: { x: px, y: terrainHeightAt(px, z) - 0.01, z },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.52 + rng() * 0.38), z: sc * (0.72 + rng() * 0.42) },
      size: { x: sc * 0.45, y: sc * 0.22, z: sc * 0.4 },
    });
  }

  // (5e) Poly Haven CC0 Seashells (34 instances of lambis_shell scattered naturally along current drift lines!)
  const seashellSpots: Array<[number, number, number]> = [
    [-2.05, 5.45, 0.85], [-0.35, 5.85, 0.72], [1.65, 5.65, 0.78], [2.85, 4.95, 0.82],
    [3.95, 4.15, 0.76], [2.15, 3.25, 0.70], [-2.45, 3.55, 0.74], [-3.45, 2.35, 0.80],
    [-1.85, 1.15, 0.68], [1.95, 1.35, 0.72], [4.35, 0.85, 0.78], [-2.15, -0.85, 0.75],
    [3.35, -1.45, 0.70], [-3.25, -2.95, 0.80], [0.85, -3.45, 0.72], [3.15, -4.85, 0.78],
    [-1.35, -5.15, 0.82], [2.45, -6.15, 0.76], [-4.25, -5.85, 0.74], [0.25, 3.85, 0.66],
    [-1.55, 6.25, 0.78], [3.55, 6.05, 0.84], [-0.85, 2.65, 0.62], [1.15, 4.35, 0.68],
    [2.65, 2.05, 0.64], [-2.95, 0.45, 0.72], [0.45, -1.25, 0.65], [-0.65, -3.65, 0.70],
    [3.85, -2.85, 0.66], [1.45, 0.25, 0.60], [-1.45, 4.05, 0.64],
    // Sparse open South Sand Plain drift shells (keeps South low-density & open!)
    [-1.8, 9.6, 0.76], [2.2, 11.2, 0.74], [-0.6, 12.6, 0.72],
  ];
  for (let i = 0; i < seashellSpots.length; i++) {
    const [sx, sz, sc] = seashellSpots[i];
    addPlacement({
      name: `seashell-${i + 1}`,
      kind: 'seashell',
      variant: i % 2,
      role: 'deco',
      pos: { x: sx, y: terrainHeightAt(sx, sz) + 0.015, z: sz },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 0.42, y: sc * 0.22, z: sc * 0.36 },
    });
  }

  // ── 5B. EXPANDED MID-LAGOON & FAR-HORIZON CONTENT (360° Dunes, Reef Groups, Coral/Kelp Forests) ──
  // Density tapers smoothly with distance (near > mid > far > 0), while keeping the REF1 camera
  // pocket (|x| < 6, z ∈ [8, 17.5]) unobstructed and all 8 REF1 anchors untouched.
  const worldRng = mulberry32(9027);

  const isInRef1CameraPocket = (x: number, z: number): boolean =>
    Math.abs(x - 0.2) < 6.2 && z > 8.2 && z < 17.8;

  const isInCoreClearing = (x: number, z: number): boolean =>
    Math.hypot(x, z - 1.0) < 13.8;

  // (5B-1) 18 Explorable Proximity-LOD Landmarks across all 8 compass sectors (r = 22..38m):
  // Seen as cyan-fogged 3D silhouettes from afar; switch cleanly to full real 3D geometry when approached!
  const proximityLandmarks: ProximityLandmarkSpec[] = [
    // South sector (directly addresses phone feedback screenshot looking south!)
    { id: 'pl-south-arch', name: 'south-coral-arch', kind: 'reef-arch', sector: 'S', pos: { x: 0.5, y: terrainHeightAt(0.5, 31.5), z: 31.5 }, rotY: 0.14, scale: 1.15, switchDist: 25, walkableApproach: { x: 0.5, z: 24.5 } },
    { id: 'pl-south-coral', name: 'south-coral-forest', kind: 'coral-forest', sector: 'S', pos: { x: -7.5, y: terrainHeightAt(-7.5, 29.0), z: 29.0 }, rotY: 0.5, scale: 1.1, switchDist: 24, walkableApproach: { x: -5.5, z: 23.0 } },
    { id: 'pl-south-kelp', name: 'south-kelp-grove', kind: 'kelp-forest', sector: 'S', pos: { x: 8.8, y: terrainHeightAt(8.8, 28.5), z: 28.5 }, rotY: -0.35, scale: 1.15, switchDist: 24, walkableApproach: { x: 8.5, z: 25.0 } },
    // South-West sector
    { id: 'pl-sw-gate', name: 'sw-sunken-gate', kind: 'ruin-gate', sector: 'SW', pos: { x: -20.5, y: terrainHeightAt(-20.5, 25.0), z: 25.0 }, rotY: 0.72, scale: 1.05, switchDist: 26, walkableApproach: { x: -16.5, z: 21.0 } },
    { id: 'pl-sw-spire', name: 'sw-reef-spire', kind: 'rock-spire', sector: 'SW', pos: { x: -26.0, y: terrainHeightAt(-26.0, 17.5), z: 17.5 }, rotY: 0.4, scale: 1.15, switchDist: 26, walkableApproach: { x: -21.0, z: 15.5 } },
    // West sector
    { id: 'pl-west-arch', name: 'west-reef-arch', kind: 'reef-arch', sector: 'W', pos: { x: -29.5, y: terrainHeightAt(-29.5, 6.5), z: 6.5 }, rotY: 1.48, scale: 1.1, switchDist: 26, walkableApproach: { x: -23.5, z: 7.0 } },
    { id: 'pl-west-kelp', name: 'west-kelp-forest', kind: 'kelp-forest', sector: 'W', pos: { x: -26.5, y: terrainHeightAt(-26.5, -4.5), z: -4.5 }, rotY: 0.85, scale: 1.2, switchDist: 26, walkableApproach: { x: -22.5, z: -4.0 } },
    // North-West sector (beyond pitted-cliff flank)
    { id: 'pl-nw-coral', name: 'nw-coral-forest', kind: 'coral-forest', sector: 'NW', pos: { x: -24.5, y: terrainHeightAt(-24.5, -13.0), z: -13.0 }, rotY: 0.65, scale: 1.1, switchDist: 26, walkableApproach: { x: -25.0, z: -6.5 } },
    { id: 'pl-nw-spire', name: 'nw-reef-spire', kind: 'rock-spire', sector: 'NW', pos: { x: -19.0, y: terrainHeightAt(-19.0, -17.5), z: -17.5 }, rotY: -0.4, scale: 1.0, switchDist: 26, walkableApproach: { x: -24.0, z: -7.5 } },
    // North outer flank (framed beside the sandstone staircase right flank without overlapping treads)
    { id: 'pl-north-east-arch', name: 'ne-outer-arch', kind: 'reef-arch', sector: 'N', pos: { x: 20.5, y: terrainHeightAt(20.5, -13.5), z: -13.5 }, rotY: -0.62, scale: 1.0, switchDist: 25, walkableApproach: { x: 20.0, z: -9.0 } },
    // North-East sector (around cave-opening flank)
    { id: 'pl-ne-crystal', name: 'ne-crystal-reef', kind: 'crystal-reef', sector: 'NE', pos: { x: 25.5, y: terrainHeightAt(25.5, -11.5), z: -11.5 }, rotY: -0.75, scale: 1.15, switchDist: 26, walkableApproach: { x: 23.5, z: -8.5 } },
    { id: 'pl-ne-spire', name: 'ne-reef-spire', kind: 'rock-spire', sector: 'NE', pos: { x: 29.0, y: terrainHeightAt(29.0, -3.5), z: -3.5 }, rotY: -1.1, scale: 1.1, switchDist: 26, walkableApproach: { x: 24.5, z: -2.0 } },
    // East sector
    { id: 'pl-east-arch', name: 'east-coral-arch', kind: 'reef-arch', sector: 'E', pos: { x: 30.0, y: terrainHeightAt(30.0, 7.5), z: 7.5 }, rotY: -1.45, scale: 1.15, switchDist: 26, walkableApproach: { x: 24.0, z: 7.5 } },
    { id: 'pl-east-coral', name: 'east-coral-forest', kind: 'coral-forest', sector: 'E', pos: { x: 24.5, y: terrainHeightAt(24.5, 14.5), z: 14.5 }, rotY: -0.85, scale: 1.15, switchDist: 25, walkableApproach: { x: 20.0, z: 12.5 } },
    // South-East sector
    { id: 'pl-se-gate', name: 'se-ruin-gate', kind: 'ruin-gate', sector: 'SE', pos: { x: 21.0, y: terrainHeightAt(21.0, 24.0), z: 24.0 }, rotY: -0.72, scale: 1.08, switchDist: 26, walkableApproach: { x: 16.5, z: 20.0 } },
    { id: 'pl-se-crystal', name: 'se-crystal-grotto', kind: 'crystal-reef', sector: 'SE', pos: { x: 14.5, y: terrainHeightAt(14.5, 29.5), z: 29.5 }, rotY: -0.45, scale: 1.1, switchDist: 25, walkableApproach: { x: 11.5, z: 27.5 } },
    // Mid-lagoon interior landmarks (add rich landmarks across the open sand dunes)
    { id: 'pl-mid-sw-kelp', name: 'mid-sw-kelp-patch', kind: 'kelp-forest', sector: 'SW', pos: { x: -13.5, y: terrainHeightAt(-13.5, 19.5), z: 19.5 }, rotY: 0.32, scale: 1.0, switchDist: 22, walkableApproach: { x: -9.5, z: 18.0 } },
    { id: 'pl-mid-se-coral', name: 'mid-se-coral-reef', kind: 'coral-forest', sector: 'SE', pos: { x: 14.0, y: terrainHeightAt(14.0, 17.5), z: 17.5 }, rotY: -0.58, scale: 1.0, switchDist: 22, walkableApproach: { x: 10.0, z: 16.5 } },
  ];

  // Register solid colliders for rock-spire & reef-arch pillars so players walk around/up to them cleanly
  for (let i = 0; i < proximityLandmarks.length; i++) {
    const lm = proximityLandmarks[i];
    if (lm.kind === 'rock-spire' || lm.kind === 'crystal-reef') {
      const p = addPlacement({
        name: `landmark-base-${lm.id}`,
        kind: lm.kind === 'rock-spire' ? 'boulder-blue' : 'boulder-grey',
        variant: i % 6,
        role: 'solid',
        tier: 'mid',
        pos: { x: lm.pos.x, y: lm.pos.y - 0.12, z: lm.pos.z },
        rotY: lm.rotY,
        scale: { x: 2.1 * lm.scale, y: 1.6 * lm.scale, z: 2.0 * lm.scale },
        size: { x: 3.4 * lm.scale, y: 3.2 * lm.scale, z: 3.4 * lm.scale },
      });
      addCyl(p.id, lm.pos.x, lm.pos.z, 1.65 * lm.scale, -1, lm.pos.y + 5.0);
    }
  }

  // (5B-2) Mid-lagoon scattered reef clusters (boulders, coral groves, kelp ribbons, pebbles, shells)
  // Organized as 15 natural reef cluster islands across the expanded lagoon (keeping wide navigable sand trails!)
  const midReefClusters: Array<[number, number, number, boolean]> = [
    [-11.5, 15.0, 1.9, false],
    [10.5, 13.5, 1.8, false],
    [-2.5, 22.5, 2.2, true],
    [5.8, 22.0, 2.0, false],
    [-10.5, 23.0, 2.0, true],
    [-16.5, 11.5, 2.1, true],
    [18.5, 9.5, 2.2, true],
    [-21.5, 1.5, 2.3, true],
    [22.0, 1.0, 2.2, false],
    [-19.5, -7.5, 2.0, false],
    [21.0, -5.5, 2.1, true],
    [-15.5, 27.0, 2.1, false],
    [13.5, 24.5, 2.0, true],
    [-6.0, 32.5, 2.2, true],
    [7.5, 33.0, 2.1, false],
  ];

  let midRockIdx = 0;
  let midCoralIdx = 0;
  let midKelpIdx = 0;
  for (const [cx, cz, rad, isBlue] of midReefClusters) {
    // Central reef outcrop (solid collider bound 1:1 to visible boulder)
    const sy = 1.15 + worldRng() * 0.95;
    const sx = rad * (0.85 + worldRng() * 0.35);
    const sz = rad * (0.8 + worldRng() * 0.35);
    const cy = terrainHeightAt(cx, cz) - 0.14;
    const bp = addPlacement({
      name: `mid-reef-rock-${++midRockIdx}`,
      kind: isBlue ? 'boulder-blue' : 'boulder-grey',
      variant: midRockIdx % 6,
      role: 'solid',
      tier: 'mid',
      pos: { x: cx, y: cy, z: cz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sx, y: sy, z: sz },
      size: { x: sx * 1.5, y: sy * 1.2, z: sz * 1.5 },
    });
    addCyl(bp.id, cx, cz, Math.max(sx, sz) * 0.72, -1, cy + sy * 1.5 + 1.0);

    // Companion low flanking rocks (deco)
    for (let k = 0; k < 2; k++) {
      const a = worldRng() * Math.PI * 2;
      const d = rad * (1.05 + worldRng() * 0.55);
      const rx = cx + Math.cos(a) * d;
      const rz = cz + Math.sin(a) * d;
      if (isInRef1CameraPocket(rx, rz) || lagoonNormalizedRadius(rx, rz) > 0.92) continue;
      const sc = 0.75 + worldRng() * 0.75;
      addPlacement({
        name: `mid-reef-rock-${++midRockIdx}`,
        kind: 'boulder-grey',
        variant: midRockIdx % 6,
        role: 'deco',
        tier: 'mid',
        pos: { x: rx, y: terrainHeightAt(rx, rz) - 0.08, z: rz },
        rotY: worldRng() * Math.PI * 2,
        scale: { x: sc * 1.1, y: sc * 0.62, z: sc * 0.95 },
        size: { x: sc * 1.4, y: sc * 0.8, z: sc * 1.3 },
      });
    }

    // Surrounding corals (mix of branching GLB corals & stylized small corals)
    for (let k = 0; k < 3; k++) {
      const a = worldRng() * Math.PI * 2;
      const d = rad * (0.95 + worldRng() * 1.15);
      const kx = cx + Math.cos(a) * d;
      const kz = cz + Math.sin(a) * d;
      if (isInRef1CameraPocket(kx, kz) || lagoonNormalizedRadius(kx, kz) > 0.94) continue;
      const kindPick = (midCoralIdx++) % 6;
      const kind: AssetKind =
        kindPick === 0
          ? 'pink-coral'
          : kindPick === 1
            ? 'purple-coral'
            : kindPick === 2
              ? 'blue-coral'
              : kindPick === 3
                ? 'orange-tuft'
                : 'small-coral';
      const sc = kind === 'small-coral' ? 0.72 + worldRng() * 0.45 : 0.85 + worldRng() * 0.55;
      addPlacement({
        name: `mid-coral-${midCoralIdx}`,
        kind,
        variant: midCoralIdx % 4,
        role: 'deco',
        tier: 'mid',
        pos: { x: kx, y: terrainHeightAt(kx, kz), z: kz },
        rotY: worldRng() * Math.PI * 2,
        scale: { x: sc, y: sc * (0.9 + worldRng() * 0.25), z: sc },
        size: { x: sc * 1.2, y: sc * 1.5, z: sc * 1.2 },
      });
    }

    // Swaying seagrass & kelp clusters hugging the reef cluster
    for (let k = 0; k < 3; k++) {
      const a = worldRng() * Math.PI * 2;
      const d = rad * (0.9 + worldRng() * 1.45);
      const gx = cx + Math.cos(a) * d;
      const gz = cz + Math.sin(a) * d;
      if (isInRef1CameraPocket(gx, gz) || lagoonNormalizedRadius(gx, gz) > 0.94) continue;
      const isAgave = k === 0 && midKelpIdx % 3 === 0;
      const sc = isAgave ? 0.82 + worldRng() * 0.45 : 0.95 + worldRng() * 0.55;
      addPlacement({
        name: `mid-kelp-${++midKelpIdx}`,
        kind: isAgave ? 'agave-tuft' : 'seagrass-blade',
        variant: midKelpIdx % 3,
        role: 'deco',
        tier: 'mid',
        pos: { x: gx, y: terrainHeightAt(gx, gz), z: gz },
        rotY: worldRng() * Math.PI * 2,
        scale: { x: sc, y: sc * (1.0 + worldRng() * 0.35), z: sc },
        size: { x: sc * 0.9, y: sc * 1.4, z: sc * 0.9 },
      });
    }
  }

  // Scattered mid-lagoon sand-dune grass, pebbles, mushrooms, crystals & CC0 shells (sparse vs core!)
  for (let i = 0; i < 42; i++) {
    const ang = worldRng() * Math.PI * 2;
    const frac = 0.44 + worldRng() * 0.46;
    const bp = lagoonBoundaryPointAt(ang);
    const mx = bp.x * frac;
    const mz = 9.5 + (bp.z - 9.5) * frac;
    if (isInCoreClearing(mx, mz) || isInRef1CameraPocket(mx, mz)) continue;
    const sc = 0.65 + worldRng() * 0.55;
    addPlacement({
      name: `mid-grass-${i + 1}`,
      kind: i % 3 === 0 ? 'seagrass-blade' : 'grass-tuft',
      variant: i % 3,
      role: 'deco',
      tier: 'mid',
      pos: { x: mx, y: terrainHeightAt(mx, mz), z: mz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.9 + worldRng() * 0.3), z: sc },
      size: { x: sc * 0.8, y: sc * 0.7, z: sc * 0.8 },
    });
  }
  for (let i = 0; i < 56; i++) {
    const ang = worldRng() * Math.PI * 2;
    const frac = 0.40 + worldRng() * 0.50;
    const bp = lagoonBoundaryPointAt(ang);
    const px = bp.x * frac;
    const pz = 9.5 + (bp.z - 9.5) * frac;
    if (isInCoreClearing(px, pz) || isInRef1CameraPocket(px, pz)) continue;
    const kind: AssetKind =
      i % 7 === 0 ? 'seashell' : i % 9 === 0 ? 'mushroom-cluster' : i % 11 === 0 ? 'crystal-cluster' : 'pebble';
    const sc = kind === 'pebble' ? 0.55 + worldRng() * 0.85 : 0.72 + worldRng() * 0.45;
    addPlacement({
      name: `mid-scatter-${i + 1}`,
      kind,
      variant: i % 4,
      role: 'deco',
      tier: 'mid',
      pos: { x: px, y: terrainHeightAt(px, pz), z: pz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sc, y: sc * (kind === 'pebble' ? 0.65 : 1.0), z: sc },
      size: { x: sc * 0.7, y: sc * 0.6, z: sc * 0.7 },
    });
  }

  // Enrich North Coral Forest undergrowth & expanded West Core Shoal so 4-biome density hierarchy
  // (north > core > east > south) stays cleanly within MAP-PLAN §1 targets across the 8.1x world
  for (let i = 0; i < 28; i++) {
    const nx = -8.6 + worldRng() * 7.8;
    const nz = -11.6 + worldRng() * 4.4;
    if (biomeAt(nx, nz) !== 'north') continue;
    const kind: AssetKind = i % 3 === 0 ? 'small-coral' : i % 3 === 1 ? 'pebble' : 'grass-tuft';
    const sc = kind === 'pebble' ? 0.45 + worldRng() * 0.55 : 0.60 + worldRng() * 0.35;
    addPlacement({
      name: `north-undergrowth-${i + 1}`,
      kind,
      variant: i % 4,
      role: 'deco',
      tier: 'near',
      biome: 'north',
      pos: { x: nx, y: terrainHeightAt(nx, nz), z: nz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sc, y: sc * (kind === 'pebble' ? 0.65 : 0.95), z: sc },
      size: { x: sc * 0.65, y: sc * 0.55, z: sc * 0.65 },
    });
  }
  for (let i = 0; i < 84; i++) {
    const cx = -27.5 + worldRng() * 15.5;
    const cz = -5.0 + worldRng() * 12.2;
    if (biomeAt(cx, cz) !== 'core' || lagoonNormalizedRadius(cx, cz) > 0.92) continue;
    const kind: AssetKind =
      i % 4 === 0 ? 'small-coral' : i % 2 === 0 ? 'grass-tuft' : 'pebble';
    const sc = kind === 'pebble' ? 0.52 + worldRng() * 0.68 : 0.64 + worldRng() * 0.42;
    addPlacement({
      name: `west-core-shoal-${i + 1}`,
      kind,
      variant: i % 4,
      role: 'deco',
      tier: 'mid',
      biome: 'core',
      pos: { x: cx, y: terrainHeightAt(cx, cz), z: cz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sc, y: sc * (kind === 'pebble' ? 0.65 : 0.95), z: sc },
      size: { x: sc * 0.7, y: sc * 0.6, z: sc * 0.7 },
    });
  }

  // (5B-3) Far-Horizon Solid Reef Outcrops, Coral Spires & Kelp Forests (r = 48..112m, 360° coverage!)
  // Lower spatial density than mid-lagoon so near > mid > far density gradient holds naturally.
  let farIdx = 0;
  const farRings: Array<{ count: number; rMin: number; rMax: number; scaleMin: number; scaleMax: number }> = [
    { count: 44, rMin: 48, rMax: 74, scaleMin: 2.8, scaleMax: 5.4 },
    { count: 36, rMin: 76, rMax: 108, scaleMin: 4.2, scaleMax: 7.8 },
  ];
  for (const ring of farRings) {
    for (let i = 0; i < ring.count; i++) {
      const ang = ((i + (worldRng() - 0.5) * 0.65) / ring.count) * Math.PI * 2;
      const dist = ring.rMin + worldRng() * (ring.rMax - ring.rMin);
      const fx = Math.sin(ang) * dist;
      const fz = 6.0 + Math.cos(ang) * dist;
      // Preserve REF1 northern arch & water-surface corridor clarity (fz < -14 && |fx| < 46)
      if (fz < -14 && Math.abs(fx) < 46) continue;
      const sc = ring.scaleMin + worldRng() * (ring.scaleMax - ring.scaleMin);
      const roll = farIdx % 5;
      const kind: AssetKind =
        roll === 0 || roll === 2
          ? 'boulder-grey'
          : roll === 1
            ? 'boulder-blue'
            : roll === 3
              ? 'small-coral'
              : 'seagrass-blade';
      addPlacement({
        name: `far-horizon-${++farIdx}`,
        kind,
        variant: farIdx % 6,
        role: 'backdrop',
        tier: 'far',
        pos: { x: fx, y: terrainHeightAt(fx, fz) - 0.35, z: fz },
        rotY: worldRng() * Math.PI * 2,
        scale: {
          x: sc * (kind === 'seagrass-blade' ? 0.72 : 1.0),
          y: sc * (kind === 'seagrass-blade' ? 1.55 : kind === 'small-coral' ? 1.25 : 0.88),
          z: sc * (kind === 'seagrass-blade' ? 0.72 : 1.0),
        },
        size: { x: sc * 1.8, y: sc * 2.0, z: sc * 1.8 },
      });
    }
  }

  // ── 6. UNDERWATER ECOLOGY & 360° ATMOSPHERE LAYOUT (MAP-PLAN §4 + OS-WORLD) ────────
  // (6a) 9 core/biome bubble sources + 6 outer 360° lagoon bubble vents bound to real reef crevices & sand vents
  const bubbleSources: BubbleSourceSpec[] = [
    {
      id: 'bubble-crevice-cliff-nw',
      biome: 'north',
      anchorType: 'reef-crevice',
      anchorRef: 'pitted-cliff',
      x: -7.6,
      y: terrainHeightAt(-7.6, -5.8) + 0.28,
      z: -5.8,
      spanY: 12.5,
      count: 12,
      rippleRadius: 0.72,
      ripplePeriodSec: 2.3,
    },
    {
      id: 'bubble-crevice-north-grove',
      biome: 'north',
      anchorType: 'reef-crevice',
      anchorRef: 'perimeter-rock-2',
      x: -4.8,
      y: terrainHeightAt(-4.8, -10.4) + 0.35,
      z: -10.4,
      spanY: 13.0,
      count: 12,
      rippleRadius: 0.68,
      ripplePeriodSec: 2.5,
    },
    {
      id: 'bubble-crevice-orange-root',
      biome: 'north',
      anchorType: 'reef-crevice',
      anchorRef: 'orange-coral',
      x: -1.4,
      y: terrainHeightAt(-1.4, -11.4) + 0.24,
      z: -11.4,
      spanY: 13.2,
      count: 12,
      rippleRadius: 0.74,
      ripplePeriodSec: 2.1,
    },
    {
      id: 'bubble-crevice-east-terrace',
      biome: 'east',
      anchorType: 'reef-crevice',
      anchorRef: 'sandstone-terrace',
      x: 6.4,
      y: terrainHeightAt(6.4, -8.6) + 0.42,
      z: -8.6,
      spanY: 12.8,
      count: 12,
      rippleRadius: 0.78,
      ripplePeriodSec: 2.4,
    },
    {
      id: 'bubble-crevice-east-cave',
      biome: 'east',
      anchorType: 'reef-crevice',
      anchorRef: 'cave-opening',
      x: 9.2,
      y: terrainHeightAt(9.2, -2.2) + 0.32,
      z: -2.2,
      spanY: 11.5,
      count: 12,
      rippleRadius: 0.80,
      ripplePeriodSec: 2.0,
    },
    {
      id: 'bubble-crevice-emblem-seam',
      biome: 'core',
      anchorType: 'reef-crevice',
      anchorRef: 'emblem-slab',
      x: -5.2,
      y: terrainHeightAt(-5.2, 3.6) + 0.18,
      z: 3.6,
      spanY: 10.0,
      count: 10,
      rippleRadius: 0.64,
      ripplePeriodSec: 2.2,
    },
    {
      id: 'bubble-sand-core-swale',
      biome: 'core',
      anchorType: 'sand-vent',
      anchorRef: 'core-sand-floor',
      x: -0.8,
      y: terrainHeightAt(-0.8, 1.4),
      z: 1.4,
      spanY: 9.5,
      count: 10,
      rippleRadius: 0.66,
      ripplePeriodSec: 2.6,
    },
    {
      id: 'bubble-sand-east-trench',
      biome: 'east',
      anchorType: 'sand-vent',
      anchorRef: 'east-trench-floor',
      x: 7.4,
      y: terrainHeightAt(7.4, 2.2),
      z: 2.2,
      spanY: 11.0,
      count: 10,
      rippleRadius: 0.70,
      ripplePeriodSec: 2.3,
    },
    {
      id: 'bubble-sand-south-plain',
      biome: 'south',
      anchorType: 'sand-vent',
      anchorRef: 'south-sand-plain',
      x: 0.8,
      y: terrainHeightAt(0.8, 10.2),
      z: 10.2,
      spanY: 8.8,
      count: 10,
      rippleRadius: 0.68,
      ripplePeriodSec: 2.7,
    },
    // Expanded 360° outer lagoon bubble vents (S, SW, W, E, SE, NE)
    {
      id: 'bubble-outer-south',
      biome: 'south',
      anchorType: 'sand-vent',
      anchorRef: 'outer-south-lagoon',
      x: -1.0,
      y: terrainHeightAt(-1.0, 27.5),
      z: 27.5,
      spanY: 13.5,
      count: 8,
      rippleRadius: 0.65,
      ripplePeriodSec: 2.4,
    },
    {
      id: 'bubble-outer-sw',
      biome: 'south',
      anchorType: 'reef-crevice',
      anchorRef: 'outer-sw-reef',
      x: -19.0,
      y: terrainHeightAt(-19.0, 21.5) + 0.16,
      z: 21.5,
      spanY: 13.0,
      count: 8,
      rippleRadius: 0.68,
      ripplePeriodSec: 2.5,
    },
    {
      id: 'bubble-outer-west',
      biome: 'core',
      anchorType: 'reef-crevice',
      anchorRef: 'outer-west-arch',
      x: -25.5,
      y: terrainHeightAt(-25.5, 4.5) + 0.16,
      z: 4.5,
      spanY: 13.0,
      count: 8,
      rippleRadius: 0.68,
      ripplePeriodSec: 2.3,
    },
    {
      id: 'bubble-outer-east',
      biome: 'east',
      anchorType: 'reef-crevice',
      anchorRef: 'outer-east-arch',
      x: 26.5,
      y: terrainHeightAt(26.5, 5.5) + 0.18,
      z: 5.5,
      spanY: 13.0,
      count: 8,
      rippleRadius: 0.70,
      ripplePeriodSec: 2.2,
    },
    {
      id: 'bubble-outer-se',
      biome: 'south',
      anchorType: 'sand-vent',
      anchorRef: 'outer-se-lagoon',
      x: 18.5,
      y: terrainHeightAt(18.5, 22.0),
      z: 22.0,
      spanY: 13.0,
      count: 8,
      rippleRadius: 0.66,
      ripplePeriodSec: 2.6,
    },
    {
      id: 'bubble-outer-ne',
      biome: 'east',
      anchorType: 'reef-crevice',
      anchorRef: 'outer-ne-crystal',
      x: 22.5,
      y: terrainHeightAt(22.5, -10.5) + 0.22,
      z: -10.5,
      spanY: 13.0,
      count: 8,
      rippleRadius: 0.70,
      ripplePeriodSec: 2.1,
    },
  ];

  // (6b) 6 Closed-Loop Fish Schools split cleanly across 3 depth layers (shallow / mid / deep)
  // Total = 98 fish (>= 2x baseline 44), all with phase offsets and smooth player-approach scatter!
  const fishSchools: FishSchoolSpec[] = [
    // Depth Layer 0: Shallow upper-water pelagic schools (y ~ 7.8–9.2m, near sunlit Snell rays)
    {
      id: 'fish-loop-shallow-core',
      biome: 'core',
      depthLayer: 'shallow',
      center: { x: -1.6, y: 8.1, z: -8.6 },
      radiusX: 5.2,
      radiusZ: 2.8,
      angularSpeed: 0.26,
      count: 16,
      scatterRadius: 4.6,
      scatterStrength: 2.3,
      scaleRange: [0.48, 0.78],
      bobAmp: 0.22,
      phaseOffset: 0.35,
    },
    {
      id: 'fish-loop-south',
      biome: 'south',
      depthLayer: 'shallow',
      center: { x: -4.0, y: 8.4, z: 26.5 },
      radiusX: 5.4,
      radiusZ: 3.4,
      angularSpeed: 0.17,
      count: 16,
      scatterRadius: 4.8,
      scatterStrength: 2.4,
      scaleRange: [0.52, 0.86],
      bobAmp: 0.20,
      phaseOffset: 1.85,
    },
    // Depth Layer 1: Mid-water reef cruiser schools (y ~ 4.5–6.2m, around orange-coral & terrace)
    {
      id: 'fish-loop-north',
      biome: 'north',
      depthLayer: 'mid',
      center: { x: -3.4, y: 5.8, z: -12.6 },
      radiusX: 4.8,
      radiusZ: 2.4,
      angularSpeed: -0.20,
      count: 18,
      scatterRadius: 4.8,
      scatterStrength: 2.6,
      scaleRange: [0.58, 1.02],
      bobAmp: 0.20,
      phaseOffset: 2.95,
    },
    {
      id: 'fish-loop-east',
      biome: 'east',
      depthLayer: 'mid',
      center: { x: 7.4, y: 4.6, z: -1.8 },
      radiusX: 2.6,
      radiusZ: 4.0,
      angularSpeed: 0.22,
      count: 16,
      scatterRadius: 4.6,
      scatterStrength: 2.5,
      scaleRange: [0.54, 0.92],
      bobAmp: 0.18,
      phaseOffset: 4.20,
    },
    // Depth Layer 2: Deep benthic/low-reef schools (y ~ 1.7–2.9m, skimming coral & wet sand clearing)
    {
      id: 'fish-loop-core',
      biome: 'core',
      depthLayer: 'deep',
      center: { x: -1.4, y: 2.35, z: -1.2 },
      radiusX: 3.9,
      radiusZ: 2.7,
      angularSpeed: 0.24,
      count: 18,
      scatterRadius: 4.5,
      scatterStrength: 2.4,
      scaleRange: [0.52, 0.88],
      bobAmp: 0.15,
      phaseOffset: 0.92,
    },
    {
      id: 'fish-loop-deep-reef',
      biome: 'north',
      depthLayer: 'deep',
      center: { x: 2.0, y: 2.05, z: -7.0 },
      radiusX: 3.3,
      radiusZ: 2.3,
      angularSpeed: -0.23,
      count: 14,
      scatterRadius: 4.4,
      scatterStrength: 2.3,
      scaleRange: [0.46, 0.78],
      bobAmp: 0.14,
      phaseOffset: 5.15,
    },
  ];

  // (6c) Schooling Small Fish / Reef Fry (5 tight swirling shoals, 100 fish in 1 InstancedMesh, A38 ④)
  const smallFishShoals: SmallFishShoalSpec[] = [
    {
      id: 'fry-shoal-core-left',
      biome: 'core',
      depthLayer: 'deep',
      center: { x: -3.4, y: 1.65, z: 0.8 },
      radiusX: 1.9,
      radiusZ: 1.5,
      angularSpeed: 0.56,
      count: 22,
      spreadRadius: 0.52,
      scaleRange: [0.22, 0.34],
      phaseOffset: 0.4,
    },
    {
      id: 'fry-shoal-core-right',
      biome: 'core',
      depthLayer: 'mid',
      center: { x: 3.8, y: 2.95, z: -2.6 },
      radiusX: 2.2,
      radiusZ: 1.7,
      angularSpeed: -0.52,
      count: 22,
      spreadRadius: 0.58,
      scaleRange: [0.20, 0.32],
      phaseOffset: 1.7,
    },
    {
      id: 'fry-shoal-coral-canopy',
      biome: 'north',
      depthLayer: 'mid',
      center: { x: -0.8, y: 4.35, z: -10.2 },
      radiusX: 2.8,
      radiusZ: 1.8,
      angularSpeed: 0.48,
      count: 22,
      spreadRadius: 0.65,
      scaleRange: [0.22, 0.34],
      phaseOffset: 3.1,
    },
    {
      id: 'fry-shoal-upper-sun',
      biome: 'core',
      depthLayer: 'shallow',
      center: { x: 1.4, y: 7.2, z: -6.2 },
      radiusX: 3.2,
      radiusZ: 2.0,
      angularSpeed: -0.44,
      count: 18,
      spreadRadius: 0.72,
      scaleRange: [0.20, 0.30],
      phaseOffset: 4.5,
    },
    {
      id: 'fry-shoal-east-cave',
      biome: 'east',
      depthLayer: 'deep',
      center: { x: 7.8, y: 2.4, z: 0.6 },
      radiusX: 2.0,
      radiusZ: 2.2,
      angularSpeed: 0.50,
      count: 16,
      spreadRadius: 0.55,
      scaleRange: [0.20, 0.31],
      phaseOffset: 5.4,
    },
  ];

  // (6d) Translucent Drifting Jellyfish (18 pulsing jellyfish with staggered phases in 1 InstancedMesh, A38 ④)
  const jellyfishAnchors: Array<[BiomeId, FishDepthLayer, number, number, number, number, number]> = [
    ['core', 'mid', -2.4, 5.2, -5.8, 0.72, 0.20],
    ['core', 'shallow', 1.8, 6.4, -7.4, 0.68, 0.78],
    ['core', 'mid', -5.1, 4.8, -4.2, 0.74, 0.85],
    ['core', 'mid', 4.6, 5.0, -5.6, 0.72, 0.30],
    ['core', 'deep', -3.6, 2.8, 0.8, 0.52, 0.25],
    ['core', 'deep', 3.8, 3.0, 0.6, 0.54, 0.75],
    ['north', 'mid', -6.8, 5.6, -14.2, 0.78, 0.90],
    ['north', 'shallow', 0.2, 7.6, -13.6, 0.68, 0.45],
    ['north', 'mid', 4.8, 6.2, -15.4, 0.76, 0.70],
    ['north', 'deep', -1.8, 3.5, -10.4, 0.56, 0.55],
    ['east', 'mid', 9.2, 5.2, -3.2, 0.72, 0.20],
    ['east', 'shallow', 11.4, 8.2, -6.5, 0.78, 0.40],
    ['east', 'deep', 8.6, 3.1, 2.4, 0.58, 0.60],
    ['south', 'shallow', -2.4, 6.8, 18.5, 0.68, 0.30],
    ['south', 'mid', 3.8, 4.9, 16.2, 0.64, 0.80],
    ['south', 'mid', -7.2, 5.4, 12.8, 0.68, 0.50],
    ['core', 'shallow', -6.6, 7.1, -3.2, 0.65, 0.15],
    ['east', 'mid', 12.5, 6.1, 4.2, 0.70, 0.95],
  ];
  const jellyfish: JellyfishSpec[] = jellyfishAnchors.map(([biome, depthLayer, x, y, z, scale, tintMix], idx) => ({
    id: `jellyfish-${idx + 1}`,
    biome,
    depthLayer,
    anchor: { x, y, z },
    driftRadiusX: 0.42 + (idx % 4) * 0.14,
    driftRadiusZ: 0.38 + ((idx + 2) % 4) * 0.13,
    bobAmp: 0.34 + (idx % 3) * 0.12,
    pulseFreq: 1.55 + (idx % 5) * 0.19,
    phase: idx * 1.13 + 0.27,
    scale,
    tintMix,
  }));

  // (6e) Suspended Drifting Algae Ribbons (44 undulating translucent strands with phase diversity, 1 InstancedMesh, A38 ④)
  const algaeRibbons: AlgaeRibbonSpec[] = [];
  for (let i = 0; i < 44; i++) {
    const goldenAng = i * 2.399963 + 0.4;
    const isCoreRing = i < 24;
    const rad = isCoreRing ? 2.4 + (i / 24) * 10.5 : 13.0 + ((i - 24) / 20) * 14.0;
    const ax = Math.cos(goldenAng) * rad * 1.05;
    const az = -2.2 + Math.sin(goldenAng) * rad * 0.95;
    const bedY = terrainHeightAt(ax, az);
    const ay = bedY + 1.15 + ((i * 37) % 10) * 0.58;
    algaeRibbons.push({
      id: `algae-ribbon-${i + 1}`,
      biome: biomeAt(ax, az),
      anchor: { x: ax, y: ay, z: az },
      length: 0.62 + (i % 5) * 0.16,
      width: 0.045 + (i % 3) * 0.014,
      driftAmp: 0.26 + (i % 4) * 0.09,
      waveFreq: 1.35 + (i % 6) * 0.22,
      phase: i * 0.89 + 0.31,
      tintMix: (i % 7) / 6,
    });
  }

  const bubbleColumns: BubbleColumnSpec[] = bubbleSources.map((s) => ({
    x: s.x,
    z: s.z,
    minY: s.y,
    spanY: s.spanY,
    count: s.count,
  }));

  const ecology: EcologyLayout = {
    fishSchools,
    smallFishShoals,
    jellyfish,
    algaeRibbons,
    seagrassBands: seagrassBandSpecs,
    bubbleSources,
    coralPulse: CORAL_PULSE_SPEC,
    waterDepthBands: WATER_DEPTH_BANDS,
    currentDir: { ...SEABED_CURRENT_DIR },
  };

  const atmosphere: AtmosphereLayout = {
    bubbleColumns,
    bubbleCount: bubbleColumns.reduce((acc, c) => acc + c.count, 0),
    fishCount: fishSchools.reduce((acc, s) => acc + s.count, 0),
    moteCount: 320,
  };

  const spawnY = supportHeightAt(OCEAN_STAR.spawn.x, OCEAN_STAR.spawn.z, {
    placements,
    colliders,
    steps,
    anchors,
    spawn: OCEAN_STAR.spawn,
    atmosphere,
    proximityLandmarks,
    ecology,
    biomes: BIOME_SPECS,
  });

  return {
    id: OCEAN_STAR.id,
    placements,
    colliders,
    steps,
    anchors,
    spawn: { ...OCEAN_STAR.spawn, y: spawnY },
    atmosphere,
    proximityLandmarks,
    ecology,
    biomes: BIOME_SPECS,
  };
}

export const CAMERA_COLLISION = {
  /** Mandatory minimum clearance (m) from terrain, steps, rocks, cliffs & substantial props. */
  minClearance: 0.35,
  /** Solver safety clearance (m) providing cushion above the 0.35m floor. */
  safeClearance: 0.42,
  /** Minimum third-person spring-arm distance (m) when pulled in to avoid occlusion/walls. */
  minArmDist: 1.85,
  /** Safe underwater ceiling for camera Y so camera never pierces above the 16.5m water surface dome. */
  maxCameraY: 16.15,
} as const;

export interface CameraObstacleVolume {
  kind: 'cylinder' | 'box';
  id: string;
  isCollider: boolean;
  x: number;
  z: number;
  radius: number;
  halfX: number;
  halfZ: number;
  rotY: number;
  minY: number;
  maxY: number;
}

/**
 * Extract all 3D obstacle volumes (solid colliders + substantial non-solid reef props >= 0.65m tall)
 * for zero-allocation third-person camera anti-clipping and occlusion queries.
 */
export function buildCameraObstacles(world: OceanStarWorld): CameraObstacleVolume[] {
  const out: CameraObstacleVolume[] = [];
  for (const col of world.colliders) {
    if (col.kind === 'cylinder') {
      out.push({
        kind: 'cylinder',
        id: col.id,
        isCollider: true,
        x: col.x,
        z: col.z,
        radius: col.radius,
        halfX: col.radius,
        halfZ: col.radius,
        rotY: 0,
        minY: col.minY,
        maxY: col.maxY,
      });
    } else {
      out.push({
        kind: 'box',
        id: col.id,
        isCollider: true,
        x: col.cx,
        z: col.cz,
        radius: Math.hypot(col.halfX, col.halfZ),
        halfX: col.halfX,
        halfZ: col.halfZ,
        rotY: col.rotY,
        minY: col.minY,
        maxY: col.maxY,
      });
    }
  }
  for (const p of world.placements) {
    if (
      p.role === 'solid' ||
      p.role === 'hybrid' ||
      p.role === 'backdrop' ||
      p.kind === 'grass-tuft' ||
      p.kind === 'seagrass-blade' ||
      p.kind === 'pebble' ||
      p.kind === 'seashell' ||
      p.kind === 'starfish' ||
      p.kind === 'ridge-backdrop'
    ) {
      continue;
    }
    const minPropHeight = p.kind === 'boulder-blue' || p.kind === 'boulder-grey' ? 0.42 : 0.65;
    if (p.size.y < minPropHeight) continue;
    const rad = Math.max(p.size.x, p.size.z) * 0.38;
    out.push({
      kind: 'cylinder',
      id: `prop:${p.name}`,
      isCollider: false,
      x: p.pos.x,
      z: p.pos.z,
      radius: rad,
      halfX: rad,
      halfZ: rad,
      rotY: 0,
      minY: p.pos.y,
      maxY: p.pos.y + p.size.y * 0.88,
    });
  }
  // Include A38 ⑥ foreground framing rock bases (solid rock body, excluding sparse upper coral tips)
  // so the camera never clips into the rock while never falsely triggering occlusion pull-ins during lateral clearing walks
  for (const fg of world.id === 'deep' ? [] : FOREGROUND_FRAME_SPECS) {
    const gy = terrainHeightAt(fg.x, fg.z);
    out.push({
      kind: 'cylinder',
      id: fg.id,
      isCollider: false,
      x: fg.x,
      z: fg.z,
      radius: fg.radius * 0.68,
      halfX: fg.radius * 0.68,
      halfZ: fg.radius * 0.68,
      rotY: 0,
      minY: gy,
      maxY: gy + fg.rockScale.y * 0.72,
    });
  }
  return out;
}

/** Exact 3D signed distance from point (px, py, pz) to an obstacle volume (negative = inside). */
export function cameraVolumeSignedDist(
  px: number,
  py: number,
  pz: number,
  vol: CameraObstacleVolume,
): number {
  let horizDist: number;
  if (vol.kind === 'cylinder') {
    horizDist = Math.hypot(px - vol.x, pz - vol.z) - vol.radius;
  } else {
    const { lx, lz } = worldToLocalXZ(px - vol.x, pz - vol.z, vol.rotY);
    const ox = Math.abs(lx) - vol.halfX;
    const oz = Math.abs(lz) - vol.halfZ;
    horizDist = ox > 0 || oz > 0 ? Math.hypot(Math.max(ox, 0), Math.max(oz, 0)) : Math.max(ox, oz);
  }
  let vertDist: number;
  if (py < vol.minY) vertDist = vol.minY - py;
  else if (py > vol.maxY) vertDist = py - vol.maxY;
  else vertDist = -Math.min(py - vol.minY, vol.maxY - py);

  if (horizDist > 0 && vertDist > 0) return Math.hypot(horizDist, vertDist);
  return Math.max(horizDist, vertDist);
}

const CLEARANCE_FOOTPRINT = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

// Half of a square that encloses the footprint at every Y rotation.
function obstacleExtent(vol: CameraObstacleVolume): number {
  return vol.kind === 'box' ? vol.halfX + vol.halfZ : vol.radius;
}

/** Maximum terrain + walk-step elevation within a horizontal disc around (px, pz). */
export function maxSupportHeightAround(
  px: number,
  pz: number,
  radius: number,
  world: OceanStarWorld,
): number {
  let maxY = supportHeightAt(px, pz, world);
  for (let i = 0; i < CLEARANCE_FOOTPRINT.length; i++) {
    const offset = CLEARANCE_FOOTPRINT[i];
    const sy = supportHeightAt(px + offset[0] * radius, pz + offset[1] * radius, world);
    if (sy > maxY) maxY = sy;
  }
  return maxY;
}

export interface CameraClearanceReport {
  minClearance: number;
  terrainClearance: number;
  obstacleClearance: number;
  source: string;
}

/** Evaluate exact minimum 3D clearance from camera position to terrain/steps/colliders/props. */
export function evaluateCameraClearance(
  px: number,
  py: number,
  pz: number,
  world: OceanStarWorld,
  obstacles: readonly CameraObstacleVolume[],
): CameraClearanceReport {
  const maxSurfY = maxSupportHeightAround(px, pz, CAMERA_COLLISION.minClearance, world);
  const terrainClearance = py - maxSurfY;
  let obstacleClearance = Infinity;
  let obsId = '';
  for (let i = 0; i < obstacles.length; i++) {
    const volume = obstacles[i];
    // A lower bound on positive distance. Still test overlapping boxes when searching for the deepest hit.
    const extent = obstacleExtent(volume);
    const margin = Math.max(0, obstacleClearance) + 1e-9;
    if (Math.abs(px - volume.x) > extent + margin || Math.abs(pz - volume.z) > extent + margin ||
        py < volume.minY - margin || py > volume.maxY + margin) continue;
    const d = cameraVolumeSignedDist(px, py, pz, volume);
    if (d < obstacleClearance) {
      obstacleClearance = d;
      obsId = volume.id;
    }
  }
  if (terrainClearance <= obstacleClearance) {
    return { minClearance: terrainClearance, terrainClearance, obstacleClearance, source: 'terrain' };
  }
  return { minClearance: obstacleClearance, terrainClearance, obstacleClearance, source: obsId };
}

/**
 * Sweep a segment from A (hero body) to B (candidate camera) against solid colliders & tall props.
 * Returns earliest blocking fraction `t` in (0, 1] and blocking volume (if any).
 */
export function sweepCameraRayObstacles(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  obstacles: readonly CameraObstacleVolume[],
  opts: { radius?: number; includeProps?: boolean; steps?: number } = {},
): { hit: boolean; t: number; volume: CameraObstacleVolume | null } {
  const r = opts.radius ?? 0.22;
  const includeProps = opts.includeProps ?? true;
  const steps = opts.steps ?? 36;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return { hit: false, t: 1, volume: null };

  // Start slightly away from hero center (skip hero radius)
  const startT = Math.min(0.45, 0.45 / len);
  const span = 1 - startT;
  const margin = Math.max(0, r) + 1e-9;
  const minX = Math.min(ax, bx) - margin;
  const maxX = Math.max(ax, bx) + margin;
  const minY = Math.min(ay, by) - margin;
  const maxY = Math.max(ay, by) + margin;
  const minZ = Math.min(az, bz) - margin;
  const maxZ = Math.max(az, bz) + margin;
  let firstStep = steps + 1;
  let hitVolume: CameraObstacleVolume | null = null;
  for (const vol of obstacles) {
    if (!includeProps && !vol.isCollider) continue;
    if (vol.minY > maxY || vol.maxY < minY) continue;
    const extent = obstacleExtent(vol);
    if (vol.x - extent > maxX || vol.x + extent < minX || vol.z - extent > maxZ || vol.z + extent < minZ) continue;

    // Keep the original sample grid. A tie stays with the earlier volume in the input array.
    for (let i = 1; i <= steps && i < firstStep; i++) {
      const t = startT + (span * i) / steps;
      const py = ay + dy * t;
      if (py < vol.minY - margin || py > vol.maxY + margin) continue;
      const px = ax + dx * t;
      const pz = az + dz * t;
      if (Math.abs(px - vol.x) > extent + margin || Math.abs(pz - vol.z) > extent + margin) continue;
      if (cameraVolumeSignedDist(px, py, pz, vol) < r) {
        firstStep = i;
        hitVolume = vol;
        break;
      }
    }
  }
  if (!hitVolume) return { hit: false, t: 1, volume: null };
  let lo = startT + (span * (firstStep - 1)) / steps;
  let hi = startT + (span * firstStep) / steps;
  for (let k = 0; k < 5; k++) {
    const mid = (lo + hi) * 0.5;
    if (cameraVolumeSignedDist(ax + dx * mid, ay + dy * mid, az + dz * mid, hitVolume) < r) hi = mid;
    else lo = mid;
  }
  return { hit: true, t: lo, volume: hitVolume };
}

/**
 * Push a camera point cleanly outside all terrain/steps/colliders/props so clearance >= minClear.
 * Uses the exact C1-continuous 3D signed-distance normal (including rounded top-rim bevels)
 * so sliding across rock tops/sides NEVER causes a 1-frame vertical or horizontal jump.
 */
export function enforceCameraClearance(
  pos: Vec3,
  heroPos: Vec3,
  world: OceanStarWorld,
  obstacles: readonly CameraObstacleVolume[],
  minClear = CAMERA_COLLISION.safeClearance,
): Vec3 {
  let px = pos.x;
  let py = pos.y;
  let pz = pos.z;
  const radius = Math.max(0.36, minClear * 0.9);
  const margin = Math.max(0, minClear) + 1e-9;
  let supportX = px;
  let supportZ = pz;
  let surfY = maxSupportHeightAround(px, pz, radius, world);

  for (let pass = 0; pass < 4; pass++) {
    // 1. Terrain + walkable steps 9-point footprint clearance
    if (px !== supportX || pz !== supportZ) {
      supportX = px;
      supportZ = pz;
      surfY = maxSupportHeightAround(px, pz, radius, world);
    }
    if (py < surfY + minClear) {
      py = surfY + minClear;
    }

    // 2. Solid colliders + substantial props clearance along exact continuous 3D SDF normal
    let moved = false;
    for (let i = 0; i < obstacles.length; i++) {
      const vol = obstacles[i];
      if (py < vol.minY - margin || py > vol.maxY + margin) continue;
      const extent = obstacleExtent(vol) + margin;
      if (Math.abs(px - vol.x) > extent || Math.abs(pz - vol.z) > extent) continue;
      let horizDist: number;
      let hDirX = 0;
      let hDirZ = 0;

      if (vol.kind === 'cylinder') {
        const dx = px - vol.x;
        const dz = pz - vol.z;
        const rawLen = Math.hypot(dx, dz);
        horizDist = rawLen - vol.radius;
        if (rawLen >= 1e-4) {
          hDirX = dx / rawLen;
          hDirZ = dz / rawLen;
        } else {
          const hx = heroPos.x - vol.x;
          const hz = heroPos.z - vol.z;
          const hLen = Math.hypot(hx, hz) || 1;
          hDirX = hx / hLen;
          hDirZ = hz / hLen;
        }
      } else {
        const { lx, lz } = worldToLocalXZ(px - vol.x, pz - vol.z, vol.rotY);
        const ox = Math.abs(lx) - vol.halfX;
        const oz = Math.abs(lz) - vol.halfZ;
        let nlx = 0;
        let nlz = 0;
        if (ox > 0 || oz > 0) {
          const ex = Math.max(ox, 0) * (lx >= 0 ? 1 : -1);
          const ez = Math.max(oz, 0) * (lz >= 0 ? 1 : -1);
          horizDist = Math.hypot(ex, ez);
          nlx = horizDist > 1e-5 ? ex / horizDist : 1;
          nlz = horizDist > 1e-5 ? ez / horizDist : 0;
        } else if (ox > oz) {
          horizDist = ox;
          nlx = lx >= 0 ? 1 : -1;
        } else {
          horizDist = oz;
          nlz = lz >= 0 ? 1 : -1;
        }
        const dirW = localToWorldXZ(nlx, nlz, vol.rotY);
        hDirX = dirW.x;
        hDirZ = dirW.z;
      }

      const topDist = py - vol.maxY;
      const botDist = vol.minY - py;
      const vertDist = topDist >= botDist ? topDist : botDist;
      const d =
        horizDist > 0 && vertDist > 0
          ? Math.hypot(horizDist, vertDist)
          : Math.max(horizDist, vertDist);

      if (d >= minClear) continue;
      moved = true;
      const push = minClear + 0.01 - d;

      if (horizDist > 0 && topDist > 0) {
        // Upper-side rim bevel: push smoothly along exact 3D diagonal normal (C1 continuous!)
        const inv = 1 / Math.max(1e-5, d);
        px += hDirX * (horizDist * inv) * push;
        pz += hDirZ * (horizDist * inv) * push;
        py += (topDist * inv) * push;
      } else if (topDist >= horizDist && py >= vol.minY) {
        // Closest surface is the top face: push gently straight up
        py += push;
      } else {
        // Closest surface is the side wall: push horizontally outward
        px += hDirX * push;
        pz += hDirZ * push;
      }
    }
    if (!moved) break;
  }

  // Final guaranteed terrain/step floor and underwater ceiling below water surface dome
  const finalSurfY = px === supportX && pz === supportZ ? surfY : maxSupportHeightAround(px, pz, radius, world);
  if (py < finalSurfY + minClear) {
    py = finalSurfY + minClear;
  }
  if (py > CAMERA_COLLISION.maxCameraY) {
    py = Math.max(finalSurfY + minClear, CAMERA_COLLISION.maxCameraY);
  }

  return { x: px, y: py, z: pz };
}

export interface CameraArmSolution {
  armDist: number;
  extraLift: number;
  occluded: boolean;
  hitId: string;
}

/**
 * Check if any terrain hump or walk-step crest rises into the sightline between hero and camera.
 * Returns the maximum vertical penetration depth (m) above the sightline ray (0 if clear).
 */
export function sweepCameraTerrainCrest(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  world: OceanStarWorld,
  margin = 0.16,
  steps = 16,
): number {
  let maxPen = 0;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = ax + (bx - ax) * t;
    const py = ay + (by - ay) * t;
    const pz = az + (bz - az) * t;
    const surfY = supportHeightAt(px, pz, world);
    const pen = surfY + margin - py;
    if (pen > maxPen) maxPen = pen;
  }
  return maxPen;
}

/**
 * Solve ideal spring-arm length & vertical lift to keep hero unobstructed and camera clear of all obstacles.
 * - Terrain crests & low foreground obstacles: lifts camera smoothly over them while preserving nominal distance.
 * - Tall obstacles (blob-coral, emblem-slab, cliffs, terrace walls): pulls camera in front of obstacle
 *   and adds subtle lift so hero stays cleanly visible (14–30% screen & unoccluded).
 */
export function solveCameraArmOcclusion(
  heroPos: Vec3,
  pivot: Vec3,
  orbitDirX: number,
  orbitDirY: number,
  orbitDirZ: number,
  eyeHeightOffset: number,
  nominalDist: number,
  world: OceanStarWorld,
  obstacles: readonly CameraObstacleVolume[],
): CameraArmSolution {
  const safeClear = CAMERA_COLLISION.safeClearance;
  const minDist = CAMERA_COLLISION.minArmDist;

  const camAt = (dist: number, lift: number): Vec3 => ({
    x: pivot.x + orbitDirX * dist,
    y: pivot.y + orbitDirY * dist + eyeHeightOffset + lift,
    z: pivot.z + orbitDirZ * dist,
  });

  const idealPos = camAt(nominalDist, 0);
  // Check terrain ridge/crest obstruction between hero lower-body and camera
  const terrainPen = sweepCameraTerrainCrest(
    heroPos.x,
    heroPos.y + 0.34,
    heroPos.z,
    idealPos.x,
    idealPos.y,
    idealPos.z,
    world,
    0.16,
    16,
  );
  // Check three sightline rays: hero lower body (0.34m), torso (0.62m), and head/shoulders (1.04m)
  const hitLower = sweepCameraRayObstacles(
    heroPos.x,
    heroPos.y + 0.34,
    heroPos.z,
    idealPos.x,
    idealPos.y,
    idealPos.z,
    obstacles,
    { radius: 0.18, includeProps: true },
  );
  const hitTorso = sweepCameraRayObstacles(
    heroPos.x,
    heroPos.y + 0.62,
    heroPos.z,
    idealPos.x,
    idealPos.y,
    idealPos.z,
    obstacles,
    { radius: 0.24, includeProps: true },
  );
  const hitHead = sweepCameraRayObstacles(
    heroPos.x,
    heroPos.y + 1.04,
    heroPos.z,
    idealPos.x,
    idealPos.y,
    idealPos.z,
    obstacles,
    { radius: 0.22, includeProps: true },
  );

  // Also check if the camera endpoint itself violates collider/prop clearance
  const endClear = evaluateCameraClearance(idealPos.x, idealPos.y, idealPos.z, world, obstacles);

  let worstHitT = 1;
  let hitVol: CameraObstacleVolume | null = null;
  if (hitTorso.hit && hitTorso.t < worstHitT) {
    worstHitT = hitTorso.t;
    hitVol = hitTorso.volume;
  }
  if (hitHead.hit && hitHead.t < worstHitT) {
    worstHitT = hitHead.t;
    hitVol = hitHead.volume;
  }
  if (hitLower.hit && hitLower.t < worstHitT) {
    worstHitT = hitLower.t;
    hitVol = hitLower.volume;
  }

  // Case 1: Ray is clear of solid obstacles, only terrain crest or endpoint clearance needs gentle lift!
  if (!hitVol && (endClear.minClearance < safeClear || terrainPen > 0.02)) {
    const endpointLift = endClear.minClearance < safeClear ? safeClear - endClear.minClearance + 0.04 : 0;
    const crestLift = terrainPen > 0.02 ? terrainPen * 1.45 + 0.08 : 0;
    const neededLift = clamp(Math.max(endpointLift, crestLift), 0, 1.45);
    const liftedPos = camAt(nominalDist, neededLift);
    const liftedClear = evaluateCameraClearance(liftedPos.x, liftedPos.y, liftedPos.z, world, obstacles);
    if (liftedClear.minClearance >= safeClear - 0.02) {
      return { armDist: nominalDist, extraLift: neededLift, occluded: false, hitId: terrainPen > 0.02 ? 'terrain-crest' : endClear.source };
    }
    // Endpoint is inside/against a tall obstacle even after lifting: pull in until clear
    for (let s = 1; s <= 18; s++) {
      const testDist = nominalDist - ((nominalDist - minDist) * s) / 18;
      const p = camAt(testDist, 0.15);
      if (evaluateCameraClearance(p.x, p.y, p.z, world, obstacles).minClearance >= safeClear) {
        return { armDist: testDist, extraLift: 0.15, occluded: true, hitId: endClear.source };
      }
    }
    return { armDist: minDist, extraLift: 0.25, occluded: true, hitId: endClear.source };
  }

  if (!hitVol) {
    return { armDist: nominalDist, extraLift: 0, occluded: false, hitId: '' };
  }

  // Case 2: Low-to-mid obstacle or decorative coral bush intersecting sightline —
  // prefer lifting cleanly over it (up to +2.35m) while preserving nominal distance & 14-30% hero framing!
  if (!hitVol.isCollider || (hitVol.maxY <= idealPos.y + 1.15 && hitVol.maxY <= heroPos.y + 2.9)) {
    const targetLift = clamp(
      Math.max(hitVol.maxY + safeClear - idealPos.y + 0.30, terrainPen * 1.45 + 0.12),
      0.32,
      2.35,
    );
    for (const tryLift of [targetLift, Math.min(2.45, targetLift + 0.55)]) {
      const liftedPos = camAt(nominalDist, tryLift);
      if (liftedPos.y > CAMERA_COLLISION.maxCameraY - 0.15) continue;
      const reLower = sweepCameraRayObstacles(
        heroPos.x,
        heroPos.y + 0.34,
        heroPos.z,
        liftedPos.x,
        liftedPos.y,
        liftedPos.z,
        obstacles,
        { radius: 0.16, includeProps: true },
      );
      const reTorso = sweepCameraRayObstacles(
        heroPos.x,
        heroPos.y + 0.62,
        heroPos.z,
        liftedPos.x,
        liftedPos.y,
        liftedPos.z,
        obstacles,
        { radius: 0.22, includeProps: true },
      );
      const reClear = evaluateCameraClearance(liftedPos.x, liftedPos.y, liftedPos.z, world, obstacles);
      if (!reTorso.hit && !reLower.hit && reClear.minClearance >= safeClear) {
        return { armDist: nominalDist, extraLift: tryLift, occluded: true, hitId: hitVol.id };
      }
    }
  }

  // Case 3: Tall obstacle blocking hero (blob-coral, emblem-slab, pitted-cliff, cave-opening, etc.)
  // Pull camera cleanly IN FRONT of the occluder with safe clearance & gentle upward lift so full hero stays framed!
  const hitDist = nominalDist * worstHitT;
  let pulledDist = clamp(hitDist - safeClear - 0.10, minDist, nominalDist);
  const pullFrac = clamp(1 - (pulledDist - minDist) / Math.max(0.5, nominalDist - minDist), 0, 1);
  let extraLift = pullFrac * 0.22;

  // Verify the pulled-in position itself is strictly >= safeClear and ray-clear; tighten or lift if needed
  for (let iter = 0; iter < 12; iter++) {
    const p = camAt(pulledDist, extraLift);
    const cl = evaluateCameraClearance(p.x, p.y, p.z, world, obstacles);
    const reHit = sweepCameraRayObstacles(
      heroPos.x,
      heroPos.y + 0.68,
      heroPos.z,
      p.x,
      p.y,
      p.z,
      obstacles,
      { radius: 0.16, includeProps: true, steps: 20 },
    );
    if (cl.minClearance >= safeClear && !reHit.hit) break;
    if (pulledDist <= minDist + 0.05) {
      extraLift = Math.min(0.85, extraLift + 0.14);
      continue;
    }
    pulledDist = Math.max(minDist, pulledDist - 0.26);
  }

  return { armDist: pulledDist, extraLift, occluded: true, hitId: hitVol.id };
}

// ── PURE CAMERA PROJECTION & ON-SCREEN ELEMENT VISIBILITY HELPERS (No Three.js) ────

function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function vecNorm(a: Vec3): Vec3 {
  const len = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

/**
 * Pure perspective projection of a world point into NDC ([-1, 1] x [-1, 1]) + camera depth.
 */
export function projectPointToCamera(
  point: Vec3,
  camPos: Vec3,
  camLookAt: Vec3,
  fovDeg: number,
  aspect = 16 / 9,
): { ndcX: number; ndcY: number; depth: number; inFront: boolean } {
  const fwd = vecNorm(vecSub(camLookAt, camPos));
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const right = vecNorm(vecCross(fwd, worldUp));
  const up = vecCross(right, fwd);

  const rel = vecSub(point, camPos);
  const depth = vecDot(rel, fwd);
  if (depth <= 0.12) {
    return { ndcX: 0, ndcY: 0, depth, inFront: false };
  }
  const halfH = Math.tan(((fovDeg * Math.PI) / 180) * 0.5) * depth;
  const halfW = halfH * aspect;
  const ndcX = vecDot(rel, right) / Math.max(1e-6, halfW);
  const ndcY = vecDot(rel, up) / Math.max(1e-6, halfH);
  return { ndcX, ndcY, depth, inFront: true };
}

/**
 * Estimate hero vertical viewport fraction (0..1) from camera parameters and hero world position.
 */
export function estimateHeroScreenHeightFraction(
  camPos: Vec3,
  camLookAt: Vec3,
  fovDeg: number,
  heroPos: Vec3,
  heroHeight = OCEAN_STAR.heroVisualHeight,
  aspect = 16 / 9,
): number {
  const foot = projectPointToCamera(heroPos, camPos, camLookAt, fovDeg, aspect);
  const head = projectPointToCamera(
    { x: heroPos.x, y: heroPos.y + heroHeight, z: heroPos.z },
    camPos,
    camLookAt,
    fovDeg,
    aspect,
  );
  if (!foot.inFront || !head.inFront) return 0;
  return Math.abs(head.ndcY - foot.ndcY) * 0.5;
}

/**
 * Count how many placements (bounding boxes) intersect the camera frustum.
 */
export function countPlacementsInFrustum(
  placements: readonly Placement[],
  camPos: Vec3,
  camLookAt: Vec3,
  fovDeg: number,
  aspect = 16 / 9,
): { visibleCount: number; visibleAnchors: AnchorName[] } {
  let visibleCount = 0;
  const visibleAnchors: AnchorName[] = [];

  for (const p of placements) {
    const center: Vec3 = {
      x: p.pos.x,
      y: p.pos.y + p.size.y * 0.45,
      z: p.pos.z,
    };
    const proj = projectPointToCamera(center, camPos, camLookAt, fovDeg, aspect);
    if (!proj.inFront || proj.depth > 120) continue;
    const halfH = Math.tan(((fovDeg * Math.PI) / 180) * 0.5) * proj.depth;
    const halfW = halfH * aspect;
    const padX = (p.size.x * 0.5) / Math.max(1e-4, halfW);
    const padY = (p.size.y * 0.5) / Math.max(1e-4, halfH);
    const inside = Math.abs(proj.ndcX) <= 1.0 + padX && Math.abs(proj.ndcY) <= 1.0 + padY;
    if (inside) {
      visibleCount++;
      if (p.anchor) visibleAnchors.push(p.anchor);
    }
  }

  return { visibleCount, visibleAnchors };
}

export interface ForegroundFramingReport {
  primaryId: string;
  inFov: boolean;
  isForeground: boolean;
  blocksHero: boolean;
  heroOverlap: boolean;
  sightlineAlignedToLandmark: boolean;
  frameNdcBox: { minX: number; maxX: number; minY: number; maxY: number };
  heroNdcBox: { minX: number; maxX: number; minY: number; maxY: number };
  landmarkNdc: { x: number; y: number; depth: number };
  frameDepthM: number;
  heroDepthM: number;
  heightDropM: number;
  fovNarrowedDeg: number;
}

/**
 * Pure perspective check for A38 ⑥ foreground framing composition:
 * - Verifies foreground rock+coral framing prop is visible inside the camera FOV and in front of the hero
 * - Verifies zero screen-space AABB overlap & zero camera->hero sightline occlusion
 * - Verifies default sightline points directly toward the main landmark (`orange-coral`)
 * - Computes exact default camera height drop vs `OCEAN_STAR_CAMERA_BASELINE`
 */
export function evaluateForegroundFraming(
  camPos: Vec3,
  camLookAt: Vec3,
  fovDeg: number,
  aspect: number,
  heroPos: Vec3,
  world: OceanStarWorld,
  primarySpec: ForegroundFrameSpec = FOREGROUND_FRAME_SPECS[0],
): ForegroundFramingReport {
  const groundY = terrainHeightAt(primarySpec.x, primarySpec.z);
  const halfR = primarySpec.radius * 0.85;
  const framePts: Vec3[] = [
    { x: primarySpec.x - halfR, y: groundY + 0.25, z: primarySpec.z },
    { x: primarySpec.x + halfR, y: groundY + 0.25, z: primarySpec.z },
    { x: primarySpec.x - halfR * 0.7, y: groundY + primarySpec.totalHeight, z: primarySpec.z },
    { x: primarySpec.x + halfR * 0.7, y: groundY + primarySpec.totalHeight, z: primarySpec.z },
    { x: primarySpec.x, y: groundY + primarySpec.totalHeight * 0.65, z: primarySpec.z - halfR * 0.6 },
    { x: primarySpec.x, y: groundY + primarySpec.totalHeight * 0.65, z: primarySpec.z + halfR * 0.6 },
  ];

  let fMinX = Infinity;
  let fMaxX = -Infinity;
  let fMinY = Infinity;
  let fMaxY = -Infinity;
  let anyInFov = false;
  let frameDepthSum = 0;
  let frameDepthCount = 0;

  for (const pt of framePts) {
    const p = projectPointToCamera(pt, camPos, camLookAt, fovDeg, aspect);
    if (!p.inFront) continue;
    frameDepthSum += p.depth;
    frameDepthCount++;
    if (p.ndcX < fMinX) fMinX = p.ndcX;
    if (p.ndcX > fMaxX) fMaxX = p.ndcX;
    if (p.ndcY < fMinY) fMinY = p.ndcY;
    if (p.ndcY > fMaxY) fMaxY = p.ndcY;
    if (p.ndcX >= -1.0 && p.ndcX <= 1.0 && p.ndcY >= -1.0 && p.ndcY <= 1.0) {
      anyInFov = true;
    }
  }
  const frameDepthM = frameDepthCount > 0 ? frameDepthSum / frameDepthCount : 99;
  const boxIntersectsFov =
    frameDepthCount > 0 && fMaxX >= -1.0 && fMinX <= 1.0 && fMaxY >= -1.0 && fMinY <= 1.0;
  const inFov = anyInFov || boxIntersectsFov;

  // Project hero bounding corners (feet to head, +-playerRadius)
  const hr = OCEAN_STAR.playerRadius;
  const hh = OCEAN_STAR.heroVisualHeight;
  const heroPts: Vec3[] = [
    { x: heroPos.x - hr, y: heroPos.y, z: heroPos.z },
    { x: heroPos.x + hr, y: heroPos.y, z: heroPos.z },
    { x: heroPos.x - hr, y: heroPos.y + hh, z: heroPos.z },
    { x: heroPos.x + hr, y: heroPos.y + hh, z: heroPos.z },
  ];
  let hMinX = Infinity;
  let hMaxX = -Infinity;
  let hMinY = Infinity;
  let hMaxY = -Infinity;
  let heroDepthSum = 0;
  let heroDepthCount = 0;
  for (const pt of heroPts) {
    const p = projectPointToCamera(pt, camPos, camLookAt, fovDeg, aspect);
    if (!p.inFront) continue;
    heroDepthSum += p.depth;
    heroDepthCount++;
    if (p.ndcX < hMinX) hMinX = p.ndcX;
    if (p.ndcX > hMaxX) hMaxX = p.ndcX;
    if (p.ndcY < hMinY) hMinY = p.ndcY;
    if (p.ndcY > hMaxY) hMaxY = p.ndcY;
  }
  const heroDepthM = heroDepthCount > 0 ? heroDepthSum / heroDepthCount : 99;
  const isForeground = frameDepthM > 0.4 && frameDepthM < heroDepthM;
  const heroOverlap =
    frameDepthCount > 0 &&
    heroDepthCount > 0 &&
    !(fMaxX < hMinX || hMaxX < fMinX || fMaxY < hMinY || hMaxY < fMinY);

  // Main landmark (`orange-coral`) sightline check
  const landmarkAnchor = world.anchors['orange-coral'];
  const landmarkCenter: Vec3 = {
    x: landmarkAnchor.pos.x,
    y: landmarkAnchor.pos.y + landmarkAnchor.size.y * 0.52,
    z: landmarkAnchor.pos.z,
  };
  const lmProj = projectPointToCamera(landmarkCenter, camPos, camLookAt, fovDeg, aspect);
  const sightlineAlignedToLandmark = lmProj.inFront && Math.abs(lmProj.ndcX) <= 0.35 && Math.abs(lmProj.ndcY) <= 0.45;

  const isPortrait = aspect < 1;
  const baseDist = isPortrait ? OCEAN_STAR_CAMERA_BASELINE.distPortrait : OCEAN_STAR_CAMERA_BASELINE.distLandscape;
  const baseCamY =
    world.spawn.y +
    OCEAN_STAR_CAMERA_BASELINE.eyeHeightOffset +
    Math.sin(OCEAN_STAR_CAMERA_BASELINE.defaultPitch) * baseDist;
  const heightDropM = baseCamY - camPos.y;
  const baseFov = isPortrait ? OCEAN_STAR_CAMERA_BASELINE.fovPortrait : OCEAN_STAR_CAMERA_BASELINE.fovLandscape;
  const fovNarrowedDeg = baseFov - fovDeg;

  return {
    primaryId: primarySpec.id,
    inFov,
    isForeground,
    blocksHero: heroOverlap && isForeground,
    heroOverlap,
    sightlineAlignedToLandmark,
    frameNdcBox: {
      minX: Number((Number.isFinite(fMinX) ? fMinX : -2).toFixed(3)),
      maxX: Number((Number.isFinite(fMaxX) ? fMaxX : -2).toFixed(3)),
      minY: Number((Number.isFinite(fMinY) ? fMinY : -2).toFixed(3)),
      maxY: Number((Number.isFinite(fMaxY) ? fMaxY : -2).toFixed(3)),
    },
    heroNdcBox: {
      minX: Number((Number.isFinite(hMinX) ? hMinX : 0).toFixed(3)),
      maxX: Number((Number.isFinite(hMaxX) ? hMaxX : 0).toFixed(3)),
      minY: Number((Number.isFinite(hMinY) ? hMinY : 0).toFixed(3)),
      maxY: Number((Number.isFinite(hMaxY) ? hMaxY : 0).toFixed(3)),
    },
    landmarkNdc: {
      x: Number(lmProj.ndcX.toFixed(3)),
      y: Number(lmProj.ndcY.toFixed(3)),
      depth: Number(lmProj.depth.toFixed(2)),
    },
    frameDepthM: Number(frameDepthM.toFixed(2)),
    heroDepthM: Number(heroDepthM.toFixed(2)),
    heightDropM: Number(heightDropM.toFixed(3)),
    fovNarrowedDeg: Number(fovNarrowedDeg.toFixed(2)),
  };
}

// ── THIRD-PERSON UNDERWATER WALKER / SWIMMER (pure physics, no Three.js) ────────────

export type SwimState = 'ground' | 'ascending' | 'hovering' | 'descending';

export interface WalkerInput {
  moveX: number;
  moveY: number;
  run: boolean;
  camYaw: number;
  /** True while ascend control (Space or #osAscendBtn) is held. */
  ascend?: boolean;
  /** True while descend control (Ctrl / Q or #osDescendBtn) is held. */
  descend?: boolean;
  /** Optional base walk speed override (m/s); defaults to OCEAN_STAR.walkSpeed. */
  baseWalkSpeed?: number;
}

export class OceanStarWalker {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed = 0;
  /** Smoothly damped vertical swim velocity (m/s); decays cleanly to 0 within <=0.4s on release. */
  vy = 0;
  grounded = true;
  /** Exact physical support height beneath the walker (m). */
  groundY: number;
  /** Unit surface normal of the ground under the walker ({0,1,0} on flat treads). */
  surfaceNormal: Vec3 = { x: 0, y: 1, z: 0 };
  /** Current ground slope angle in degrees (0° on flat treads, <= 50° on walkable slopes). */
  slopeDeg = 0;
  /** Vertical visual elevation change during the latest update tick (m). */
  lastStepDeltaY = 0;
  /** True whenever hero is off the seabed in 3D underwater swim/hover mode. */
  swimming = false;
  /** Current vertical locomotion state for HUD, posture tilt & trails. */
  swimState: SwimState = 'ground';
  /** Smooth 0..1 sprint blend (rises on hold, decays smoothly <= 0.3s on release). */
  sprintBlend = 0;
  /** Smooth 0..1 buoyancy hover blend (rises when suspended with ~0 vertical velocity). */
  hoverWeight = 0;
  /** Continuous phase (rad) for gentle sinusoidal buoyancy bobbing while hovering. */
  hoverPhase = 0;
  /** Gentle visual buoyancy offset (m) around y while hovering (does not jitter vy). */
  hoverBobY = 0;
  /** Height above seabed support surface at current (x, z). */
  altitude = 0;
  /** Fired on the single frame hero smoothly settles back onto seabed from swimming. */
  justLanded = false;
  /** 1..0 soft touchdown cushion envelope triggered on seabed settle. */
  landCrouch = 0;
  walkPhase = 0;
  steps = 0;
  zone: ZoneId = 'center-path';
  biome: BiomeId = 'core';
  private stepAccum = 0;

  constructor(spawn: { x: number; y: number; z: number; heading: number }) {
    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;
    this.groundY = spawn.y;
    this.heading = spawn.heading;
    this.zone = zoneAt(this.x, this.z);
    this.biome = biomeAt(this.x, this.z);
  }

  reset(pos: { x: number; y: number; z: number }, heading = Math.PI): void {
    this.x = pos.x;
    this.y = pos.y;
    this.z = pos.z;
    this.groundY = pos.y;
    this.surfaceNormal = { x: 0, y: 1, z: 0 };
    this.slopeDeg = 0;
    this.lastStepDeltaY = 0;
    this.heading = heading;
    this.speed = 0;
    this.vy = 0;
    this.grounded = true;
    this.swimming = false;
    this.swimState = 'ground';
    this.sprintBlend = 0;
    this.hoverWeight = 0;
    this.hoverPhase = 0;
    this.hoverBobY = 0;
    this.altitude = 0;
    this.justLanded = false;
    this.landCrouch = 0;
    this.walkPhase = 0;
    this.stepAccum = 0;
    this.zone = zoneAt(this.x, this.z);
    this.biome = biomeAt(this.x, this.z);
  }

  /**
   * Evaluate whether a horizontal substep from (px, pz) to (rx, rz) is traversable
   * considering auto-step limit (<= 0.35m), walkable slope limit (<= 50°), and mid-air clearance.
   */
  private canEnterPoint(
    px: number,
    pz: number,
    rx: number,
    rz: number,
    curSupY: number,
    world: OceanStarWorld,
  ): { ok: boolean; candSupY: number; candOnStep: boolean; blockNormX: number; blockNormZ: number } {
    const candSupY = supportHeightAt(rx, rz, world);
    const candOnStep = isOnWalkStep(rx, rz, world);

    if (!this.grounded) {
      // Airborne: allow passing horizontally over any step/ledge once feet clear top (with 12cm toe grace)
      if (candSupY <= this.y + 0.12) {
        return { ok: true, candSupY, candOnStep, blockNormX: 0, blockNormZ: 0 };
      }
      // Compute outward ledge normal from support height gradient so airborne hero slides along tall wall
      const g = this.supportGradNormal(rx, rz, world);
      return { ok: false, candSupY, candOnStep, blockNormX: -g.x, blockNormZ: -g.z };
    }

    // Grounded: compare rise against max(visual y, exact physical support y) so smooth visual glide never false-blocks!
    const refY = Math.max(this.y, curSupY);
    const rise = candSupY - refY;

    if (candOnStep) {
      if (rise <= OCEAN_STAR.maxStepHeight + 1e-4) {
        return { ok: true, candSupY, candOnStep, blockNormX: 0, blockNormZ: 0 };
      }
      const g = this.supportGradNormal(rx, rz, world);
      return { ok: false, candSupY, candOnStep, blockNormX: -g.x, blockNormZ: -g.z };
    }

    // Continuous terrain: check downhill (always allowed) vs uphill slope <= 50° (A36)
    const goingUphill = candSupY > curSupY + 1e-4;
    if (!goingUphill) {
      return { ok: true, candSupY, candOnStep, blockNormX: 0, blockNormZ: 0 };
    }

    const segDist = Math.hypot(rx - px, rz - pz);
    const dirX = segDist > 1e-5 ? (rx - px) / segDist : 0;
    const dirZ = segDist > 1e-5 ? (rz - pz) / segDist : 0;

    const slopeHere = worldTerrainSlopeAt(rx, rz, world);
    // Probe slightly ahead along climb direction so sharp ramp creases (e.g. flat -> 55° ramp) block cleanly at the base
    const slopeAhead = worldTerrainSlopeAt(rx + dirX * 0.08, rz + dirZ * 0.08, world);
    const segSlopeDeg = segDist > 1e-4 ? (Math.atan((candSupY - curSupY) / segDist) * 180) / Math.PI : 0;
    const effSlopeDeg = Math.max(slopeHere, slopeAhead, segSlopeDeg);

    if (isSlopeWalkable(effSlopeDeg) && rise <= OCEAN_STAR.maxStepHeight + 1e-4) {
      return { ok: true, candSupY, candOnStep, blockNormX: 0, blockNormZ: 0 };
    }

    const n = terrainNormalAt(rx + dirX * 0.08, rz + dirZ * 0.08, world);
    const hLen = Math.hypot(n.x, n.z);
    if (hLen > 1e-5) {
      return { ok: false, candSupY, candOnStep, blockNormX: n.x / hLen, blockNormZ: n.z / hLen };
    }
    const g = this.supportGradNormal(rx, rz, world);
    return { ok: false, candSupY, candOnStep, blockNormX: -g.x, blockNormZ: -g.z };
  }

  private supportGradNormal(x: number, z: number, world: OceanStarWorld): { x: number; z: number } {
    const e = 0.14;
    const gx = supportHeightAt(x + e, z, world) - supportHeightAt(x - e, z, world);
    const gz = supportHeightAt(x, z + e, world) - supportHeightAt(x, z - e, world);
    const len = Math.hypot(gx, gz);
    return len > 1e-5 ? { x: gx / len, z: gz / len } : { x: 0, z: 0 };
  }

  private refreshSurfaceMetrics(world: OceanStarWorld): void {
    this.groundY = supportHeightAt(this.x, this.z, world);
    if (isOnWalkStep(this.x, this.z, world)) {
      this.surfaceNormal = { x: 0, y: 1, z: 0 };
      this.slopeDeg = 0;
    } else {
      const n = terrainNormalAt(this.x, this.z, world);
      this.surfaceNormal = n;
      this.slopeDeg = (Math.acos(clamp(n.y, -1, 1)) * 180) / Math.PI;
    }
  }

  applyPlanarConstraint(x: number, z: number, speed: number, world: OceanStarWorld): void {
    this.x = x;
    this.z = z;
    this.speed = Math.min(this.speed, speed);
    this.refreshSurfaceMetrics(world);
    this.altitude = Math.max(0, this.y - this.groundY);
    this.zone = zoneAt(x, z);
    this.biome = biomeAt(x, z);
  }

  update(dt: number, input: WalkerInput, world: OceanStarWorld): void {
    const safeDt = Math.max(0, dt);
    const prevVisualY = this.y;
    this.justLanded = false;

    const ascendHeld = Boolean(input.ascend);
    const descendHeld = Boolean(input.descend);
    const vertDir = (ascendHeld ? 1 : 0) - (descendHeld ? 1 : 0);

    // 1) Smooth sprint blend (rises on hold, smoothly decays <= 0.3s on release)
    const mag = Math.hypot(input.moveX, input.moveY);
    const wantsRun = Boolean(input.run) && mag > 0.05;
    const sprintTau = wantsRun ? OCEAN_STAR.sprintRiseTau : OCEAN_STAR.sprintFallTau;
    const sprintAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / Math.max(1e-4, sprintTau)) : 0;
    this.sprintBlend += ((wantsRun ? 1 : 0) - this.sprintBlend) * sprintAlpha;
    if (!wantsRun && this.sprintBlend < 0.002) this.sprintBlend = 0;
    if (wantsRun && this.sprintBlend > 0.998) this.sprintBlend = 1;

    const baseWalk = input.baseWalkSpeed ?? OCEAN_STAR.walkSpeed;
    const maxSpeed = baseWalk * (1 + (OCEAN_STAR.sprintMultiplier - 1) * this.sprintBlend);

    // 2) Vertical underwater buoyancy & thrust (smooth exponential damping, zero snapping)
    const groundBefore = supportHeightAt(this.x, this.z, world);
    if (this.grounded && vertDir > 0) {
      // Lift off smoothly from seabed into underwater swimming
      const takeoffY = Math.max(this.y, groundBefore);
      this.y = takeoffY;
      this.groundY = takeoffY;
      this.grounded = false;
      this.swimming = true;
      this.landCrouch = 0;
    }

    if (!this.grounded) {
      let targetVy = 0;
      if (vertDir > 0) {
        // Soft deceleration cushion as hero approaches safe ceiling below water surface dome
        const distToCeiling = Math.max(0, OCEAN_STAR.maxSwimY - this.y);
        const ceilingFactor = clamp(distToCeiling / Math.max(0.1, OCEAN_STAR.swimCeilingCushion), 0, 1);
        targetVy = OCEAN_STAR.swimAscendSpeed * ceilingFactor;
      } else if (vertDir < 0) {
        targetVy = -OCEAN_STAR.swimDescendSpeed;
      }

      const vertTau = targetVy === 0 ? OCEAN_STAR.swimStopTau : OCEAN_STAR.swimAccelTau;
      const vertAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / Math.max(1e-4, vertTau)) : 0;
      const prevVy = this.vy;
      this.vy += (targetVy - this.vy) * vertAlpha;
      if (targetVy === 0 && Math.abs(this.vy) < 0.018) {
        this.vy = 0;
      }
      // Standard mid-water swim ceiling is maxSwimY (13.5m); if hero stepped off the high water-surface stair platform
      // (> 13.5m), never snap them downward — gently cap at waterSurfaceY - 0.65m instead.
      const activeSwimCeil =
        this.y > OCEAN_STAR.maxSwimY + 0.05
          ? Math.min(OCEAN_STAR.waterSurfaceY - 0.65, Math.max(this.y, groundBefore))
          : OCEAN_STAR.maxSwimY;
      if (vertDir > 0 && this.y >= activeSwimCeil - 1e-4 && this.vy > 0) {
        this.vy = 0;
      }

      this.y += 0.5 * (prevVy + this.vy) * safeDt;
      if (this.y > activeSwimCeil) {
        this.y = activeSwimCeil;
        if (this.vy > 0) this.vy = 0;
      }
    } else {
      this.vy = 0;
      this.swimming = false;
      if (this.y < groundBefore - OCEAN_STAR.maxStepHeight - 0.05) this.y = groundBefore;
    }

    // 3) Sub-stepped 3D capsule move-and-slide locomotion (grounded 50° slope + <=0.35m auto-step, or 3D underwater swim)
    if (mag > 0.05) {
      const ix = input.moveX / mag;
      const iy = input.moveY / mag;
      const sy = Math.sin(input.camYaw);
      const cy = Math.cos(input.camYaw);
      const wx = ix * cy - iy * sy;
      const wz = -ix * sy - iy * cy;
      const moveSpeed = maxSpeed * Math.min(1, mag);

      // Project movement speed along continuous slope tangent plane (so 3D surface speed stays natural)
      let slopeSpeedScale = 1.0;
      if (this.grounded && !isOnWalkStep(this.x, this.z, world)) {
        const n = terrainNormalAt(this.x, this.z, world);
        const dirTan = -(n.x * wx + n.z * wz) / Math.max(0.2, n.y);
        slopeSpeedScale = 1 / Math.sqrt(1 + dirTan * dirTan);
      }

      const totalDist = moveSpeed * slopeSpeedScale * safeDt;
      const subSteps = Math.max(1, Math.ceil(totalDist / 0.14));
      const subDx = (wx * totalDist) / subSteps;
      const subDz = (wz * totalDist) / subSteps;

      const startX = this.x;
      const startZ = this.z;
      let px = this.x;
      let pz = this.z;
      const swimBounds = world.swimBounds === undefined ? OCEAN_STAR.swimBounds : world.swimBounds;

      for (let s = 0; s < subSteps; s++) {
        const curSupY = supportHeightAt(px, pz, world);
        const colY = this.grounded ? Math.max(this.y, curSupY) : this.y;

        // First resolve 3D capsule against solid colliders (natural tangential wall sliding!)
        const targetX = !this.grounded && swimBounds ? clamp(px + subDx, swimBounds.minX, swimBounds.maxX) : px + subDx;
        const targetZ = !this.grounded && swimBounds ? clamp(pz + subDz, swimBounds.minZ, swimBounds.maxZ) : pz + subDz;
        let res = resolveCollisions(targetX, targetZ, colY, OCEAN_STAR.playerRadius, world);

        // Anti-snag around small standalone rocks/corals: if hitting dead-center, add gentle tangential slide
        if (res.collided && res.smallRockHit) {
          const movedSub = Math.hypot(res.x - px, res.z - pz);
          const wantedSub = Math.hypot(subDx, subDz);
          if (wantedSub > 1e-5 && movedSub < wantedSub * 0.28) {
            const dotN = (subDx * res.normalX + subDz * res.normalZ) / wantedSub;
            if (dotN < -0.92) {
              // Pick consistent tangent direction aligned with moveDir (tie-breaks cleanly to +1, never oscillates)
              const t1x = -res.normalZ;
              const t1z = res.normalX;
              const dotT = wx * t1x + wz * t1z;
              const sign = dotT >= 0 ? 1 : -1;
              const slideX = px + t1x * sign * wantedSub * 0.85;
              const slideZ = pz + t1z * sign * wantedSub * 0.85;
              res = resolveCollisions(slideX, slideZ, colY, OCEAN_STAR.playerRadius, world);
            }
          }
        }

        const check = this.canEnterPoint(px, pz, res.x, res.z, curSupY, world);
        if (check.ok) {
          px = res.x;
          pz = res.z;
        } else {
          // Blocked by >50° slope or >0.35m unsteppable ledge: project displacement along wall/contour tangent!
          const bnx = check.blockNormX;
          const bnz = check.blockNormZ;
          const bLen = Math.hypot(bnx, bnz);
          if (bLen > 1e-4) {
            const unx = bnx / bLen;
            const unz = bnz / bLen;
            const dot = subDx * unx + subDz * unz;
            if (dot < 0) {
              const sdx = subDx - dot * unx;
              const sdz = subDz - dot * unz;
              if (Math.hypot(sdx, sdz) > 1e-5) {
                const slideRes = resolveCollisions(px + sdx, pz + sdz, colY, OCEAN_STAR.playerRadius, world);
                const slideCheck = this.canEnterPoint(px, pz, slideRes.x, slideRes.z, curSupY, world);
                if (slideCheck.ok) {
                  px = slideRes.x;
                  pz = slideRes.z;
                }
              }
            }
          }
        }
      }

      const moved = Math.hypot(px - startX, pz - startZ);
      this.x = px;
      this.z = pz;
      this.speed = moved / Math.max(safeDt, 1e-4);

      if (this.grounded) {
        const prevGround = this.groundY;
        this.refreshSurfaceMetrics(world);
        const onStep = isOnWalkStep(this.x, this.z, world);
        const drop = prevGround - this.groundY;

        if (drop > 0.55) {
          // Walking off a steep high cliff drop (> 0.55m): transition cleanly into underwater buoyancy hover/swim
          this.grounded = false;
          this.swimming = true;
          this.vy = 0;
        } else if (!onStep && Math.abs(this.groundY - this.y) <= 0.25) {
          // Continuous sloped terrain (<= 50°): adhere cleanly along surface normal without floating or lag
          this.y = this.groundY;
        } else {
          // Discrete stair step-up / step-down: visually smooth glide (no single-frame teleport!)
          const alpha = 1 - Math.exp(-safeDt / 0.048);
          const desiredDelta = (this.groundY - this.y) * alpha;
          const maxStepRate = Math.max(0.065, moveSpeed * safeDt * 1.45);
          this.y += clamp(desiredDelta, -maxStepRate, maxStepRate);
          if (Math.abs(this.groundY - this.y) < 0.002) this.y = this.groundY;
        }

        this.stepAccum += moved;
        const strideLen = 1.35 * (1 - 0.14 * this.sprintBlend);
        if (this.stepAccum >= strideLen) {
          this.stepAccum -= strideLen;
          this.steps++;
        }
        this.walkPhase += moved * 2.6;
      } else {
        this.walkPhase += moved * 2.2;
      }

      const targetHeading = Math.atan2(wx, wz);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, safeDt * 12);
    } else {
      // Zero input: stay strictly planted in XZ (zero downhill sliding on 50° slopes!)
      this.speed = Math.max(0, this.speed - safeDt * 18);
      if (this.grounded) {
        this.refreshSurfaceMetrics(world);
        const alpha = 1 - Math.exp(-safeDt / 0.048);
        this.y += (this.groundY - this.y) * alpha;
        if (Math.abs(this.groundY - this.y) < 0.001) this.y = this.groundY;
      } else {
        // Guard against descending vertically straight into a solid rock/coral collider
        const res = resolveCollisions(this.x, this.z, this.y, OCEAN_STAR.playerRadius, world);
        this.x = res.x;
        this.z = res.z;
      }
    }

    // 4) Seabed/ledge touchdown & automatic ground-walking restoration (lands cleanly on elevated steps/terraces!)
    const groundY = supportHeightAt(this.x, this.z, world);
    this.groundY = groundY;
    if (!this.grounded) {
      if (this.y <= groundY + 1e-4 && vertDir <= 0) {
        const impactSpeed = Math.abs(this.vy);
        this.y = groundY;
        this.vy = 0;
        this.grounded = true;
        this.swimming = false;
        this.justLanded = true;
        this.landCrouch = clamp(impactSpeed / 3.4, 0.28, 0.72);
        this.refreshSurfaceMetrics(world);
      } else if (this.y < groundY) {
        // Swimming over rising seabed/terrace while ascending: ride cleanly above terrain
        this.y = groundY;
      }
    } else if (this.landCrouch > 0) {
      this.landCrouch = Math.max(0, this.landCrouch - safeDt / OCEAN_STAR.landCrouchDuration);
    }

    this.lastStepDeltaY = this.y - prevVisualY;

    // 5) Swim state classification & gentle mid-water buoyancy hover bob
    this.altitude = Math.max(0, this.y - groundY);
    if (this.grounded) {
      this.swimming = false;
      this.swimState = 'ground';
    } else {
      this.swimming = true;
      if (vertDir > 0 || this.vy > 0.14) {
        this.swimState = 'ascending';
      } else if (vertDir < 0 || this.vy < -0.14) {
        this.swimState = 'descending';
      } else {
        this.swimState = 'hovering';
      }
    }

    const wantHover = !this.grounded && vertDir === 0 && Math.abs(this.vy) < 0.25 ? 1 : 0;
    const hoverAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / 0.16) : 0;
    this.hoverWeight += (wantHover - this.hoverWeight) * hoverAlpha;
    if (wantHover === 0 && this.hoverWeight < 0.004) this.hoverWeight = 0;
    if (this.hoverWeight > 0.001) {
      this.hoverPhase += safeDt * OCEAN_STAR.hoverBobFreq;
      // Clamp visual hover bob so hero never dips below seabed or breaches water surface ceiling
      const rawBob = Math.sin(this.hoverPhase) * OCEAN_STAR.hoverBobAmp * this.hoverWeight;
      const maxUp = Math.max(0, OCEAN_STAR.maxSwimY - this.y);
      const maxDown = Math.max(0, this.y - groundY);
      this.hoverBobY = clamp(rawBob, -maxDown, maxUp);
    } else {
      this.hoverBobY = 0;
    }
    this.zone = zoneAt(this.x, this.z);
    this.biome = biomeAt(this.x, this.z);
  }
}

// ── WALKABILITY & GEOMETRIC INVARIANT VERIFIER (used by ocean-star.test.ts) ──────────

export interface WalkabilityReport {
  cellSize: number;
  totalWalkableCells: number;
  reachableCells: number;
  reachableRatio: number;
  walkableAreaM2: number;
  minReachableY: number;
  maxReachableY: number;
  maxStepDiffM: number;
  maxWalkableSlopeDeg: number;
  escapedEnclosureCount: number;
  mainChannelMinClearWidthM: number;
  zonesReachable: Record<ZoneId, boolean>;
}

export function analyzeOceanStarWalkability(
  world: OceanStarWorld,
  cellSize = 0.5,
): WalkabilityReport {
  const box = OCEAN_STAR.enclosureBox;
  const cols = Math.floor((box.maxX - box.minX) / cellSize) + 1;
  const rows = Math.floor((box.maxZ - box.minZ) / cellSize) + 1;

  const cellX = (c: number) => box.minX + c * cellSize;
  const cellZ = (r: number) => box.minZ + r * cellSize;
  const idx = (c: number, r: number) => r * cols + c;

  const walkable = new Uint8Array(cols * rows);
  const heights = new Float32Array(cols * rows);

  const innerR = OCEAN_STAR.playerRadius;
  for (let r = 0; r < rows; r++) {
    const z = cellZ(r);
    for (let c = 0; c < cols; c++) {
      const x = cellX(c);
      const y = supportHeightAt(x, z, world);
      heights[idx(c, r)] = y;
      if (!overlapsCollider(x, z, y, innerR, world)) {
        walkable[idx(c, r)] = 1;
      }
    }
  }

  const sc = clamp(Math.round((world.spawn.x - box.minX) / cellSize), 0, cols - 1);
  const sr = clamp(Math.round((world.spawn.z - box.minZ) / cellSize), 0, rows - 1);
  const visited = new Uint8Array(cols * rows);
  const queue: number[] = [];

  if (walkable[idx(sc, sr)]) {
    visited[idx(sc, sr)] = 1;
    queue.push(sc, sr);
  }

  let head = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxStepDiff = 0;
  let maxWalkableSlopeDeg = 0;
  let escaped = 0;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (head < queue.length) {
    const c = queue[head++];
    const r = queue[head++];
    const i = idx(c, r);
    const y = heights[i];
    const x = cellX(c);
    const z = cellZ(r);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    if (!isOnWalkStep(x, z, world)) {
      const sl = terrainSlopeAt(x, z);
      if (sl > maxWalkableSlopeDeg) maxWalkableSlopeDeg = sl;
    }

    if (c === 0 || c === cols - 1 || r === 0 || r === rows - 1) {
      escaped++;
    }

    for (const [dc, dr] of dirs) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const ni = idx(nc, nr);
      if (visited[ni] || !walkable[ni]) continue;
      const dy = Math.abs(heights[ni] - y);
      const nx = cellX(nc);
      const nz = cellZ(nr);
      const canCrossStep = dy <= OCEAN_STAR.maxStepHeight + 1e-6;
      const canCrossSlope =
        !isOnWalkStep(x, z, world) &&
        !isOnWalkStep(nx, nz, world) &&
        isSlopeWalkable(worldTerrainSlopeAt(nx, nz, world)) &&
        isSlopeWalkable((Math.atan(dy / cellSize) * 180) / Math.PI);
      if (canCrossStep || canCrossSlope) {
        if (dy > maxStepDiff) maxStepDiff = dy;
        visited[ni] = 1;
        queue.push(nc, nr);
      }
    }
  }

  const exterior = new Uint8Array(cols * rows);
  const extQ: number[] = [];
  for (let c = 0; c < cols; c++) {
    for (const r of [0, rows - 1]) {
      const i = idx(c, r);
      if (walkable[i] && !exterior[i]) {
        exterior[i] = 1;
        extQ.push(c, r);
      }
    }
  }
  for (let r = 0; r < rows; r++) {
    for (const c of [0, cols - 1]) {
      const i = idx(c, r);
      if (walkable[i] && !exterior[i]) {
        exterior[i] = 1;
        extQ.push(c, r);
      }
    }
  }
  let eh = 0;
  while (eh < extQ.length) {
    const c = extQ[eh++];
    const r = extQ[eh++];
    for (const [dc, dr] of dirs) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const ni = idx(nc, nr);
      if (exterior[ni] || !walkable[ni]) continue;
      exterior[ni] = 1;
      extQ.push(nc, nr);
    }
  }

  let totalInteriorWalkable = 0;
  let reachableCells = 0;
  for (let i = 0; i < cols * rows; i++) {
    if (walkable[i] && !exterior[i]) {
      totalInteriorWalkable++;
      if (visited[i]) reachableCells++;
    }
  }

  let mainChannelMinClearWidthM = Infinity;
  for (let z = -7.0; z <= 5.0; z += cellSize) {
    const r = clamp(Math.round((z - box.minZ) / cellSize), 0, rows - 1);
    let bestRun = 0;
    let curRun = 0;
    for (let c = 0; c < cols; c++) {
      if (visited[idx(c, r)]) {
        curRun++;
        if (curRun > bestRun) bestRun = curRun;
      } else {
        curRun = 0;
      }
    }
    const widthM = bestRun * cellSize;
    if (widthM < mainChannelMinClearWidthM) mainChannelMinClearWidthM = widthM;
  }

  const zonesReachable: Record<ZoneId, boolean> = {
    'left-cliff': false,
    'center-path': false,
    'right-terrace': false,
  };
  for (const zId of ['left-cliff', 'center-path', 'right-terrace'] as const) {
    const wp = OCEAN_STAR.zoneWaypoints[zId];
    const wc = clamp(Math.round((wp.x - box.minX) / cellSize), 0, cols - 1);
    const wr = clamp(Math.round((wp.z - box.minZ) / cellSize), 0, rows - 1);
    zonesReachable[zId] = visited[idx(wc, wr)] === 1;
  }

  return {
    cellSize,
    totalWalkableCells: totalInteriorWalkable,
    reachableCells,
    reachableRatio: totalInteriorWalkable > 0 ? reachableCells / totalInteriorWalkable : 0,
    walkableAreaM2: reachableCells * cellSize * cellSize,
    minReachableY: minY === Infinity ? 0 : minY,
    maxReachableY: maxY === -Infinity ? 0 : maxY,
    maxStepDiffM: maxStepDiff,
    maxWalkableSlopeDeg,
    escapedEnclosureCount: escaped,
    mainChannelMinClearWidthM: mainChannelMinClearWidthM === Infinity ? 0 : mainChannelMinClearWidthM,
    zonesReachable,
  };
}

export interface BiomeZoneMetrics {
  id: BiomeId;
  walkableAreaM2: number;
  decoCount: number;
  totalPlacementCount: number;
  scatterDensityPerM2: number;
  reachable: boolean;
  primaryHueDeg: number;
  targetLuma: number;
  groundRoughness: number;
  lightIntensity: number;
  godRayBoost: number;
}

export interface BiomeMetricsReport {
  biomes: Record<BiomeId, BiomeZoneMetrics>;
  minPairwiseHueDiffDeg: number;
  minPairwiseLumaDiff: number;
}

/**
 * Analyze walkable area, reachability, scatter density, and pairwise hue/luminance separation
 * across all 4 ecological biomes (core, north, east, south).
 */
export function analyzeBiomeMetrics(world: OceanStarWorld, cellSize = 0.5): BiomeMetricsReport {
  const box = OCEAN_STAR.enclosureBox;
  const cols = Math.floor((box.maxX - box.minX) / cellSize) + 1;
  const rows = Math.floor((box.maxZ - box.minZ) / cellSize) + 1;
  const cellX = (c: number) => box.minX + c * cellSize;
  const cellZ = (r: number) => box.minZ + r * cellSize;
  const idx = (c: number, r: number) => r * cols + c;

  const walkable = new Uint8Array(cols * rows);
  const heights = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const z = cellZ(r);
    for (let c = 0; c < cols; c++) {
      const x = cellX(c);
      const y = supportHeightAt(x, z, world);
      heights[idx(c, r)] = y;
      if (!overlapsCollider(x, z, y, OCEAN_STAR.playerRadius, world)) {
        walkable[idx(c, r)] = 1;
      }
    }
  }

  const sc = clamp(Math.round((world.spawn.x - box.minX) / cellSize), 0, cols - 1);
  const sr = clamp(Math.round((world.spawn.z - box.minZ) / cellSize), 0, rows - 1);
  const visited = new Uint8Array(cols * rows);
  const queue: number[] = [];
  if (walkable[idx(sc, sr)]) {
    visited[idx(sc, sr)] = 1;
    queue.push(sc, sr);
  }
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let head = 0;
  while (head < queue.length) {
    const c = queue[head++];
    const r = queue[head++];
    const y = heights[idx(c, r)];
    for (const [dc, dr] of dirs) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const ni = idx(nc, nr);
      if (visited[ni] || !walkable[ni]) continue;
      if (Math.abs(heights[ni] - y) <= OCEAN_STAR.maxStepHeight) {
        visited[ni] = 1;
        queue.push(nc, nr);
      }
    }
  }

  const areaByBiome: Record<BiomeId, number> = { core: 0, north: 0, east: 0, south: 0 };
  const cellArea = cellSize * cellSize;
  for (let r = 0; r < rows; r++) {
    const z = cellZ(r);
    for (let c = 0; c < cols; c++) {
      if (visited[idx(c, r)]) {
        areaByBiome[biomeAt(cellX(c), z)] += cellArea;
      }
    }
  }

  const decoByBiome: Record<BiomeId, number> = { core: 0, north: 0, east: 0, south: 0 };
  const totalByBiome: Record<BiomeId, number> = { core: 0, north: 0, east: 0, south: 0 };
  for (const p of world.placements) {
    if (p.role === 'backdrop') continue;
    const b = p.biome ?? biomeAt(p.pos.x, p.pos.z);
    totalByBiome[b]++;
    if (p.role === 'deco') decoByBiome[b]++;
  }

  const biomes = {} as Record<BiomeId, BiomeZoneMetrics>;
  for (const id of BIOME_IDS) {
    const spec = BIOME_SPECS[id];
    const wc = clamp(Math.round((spec.waypoint.x - box.minX) / cellSize), 0, cols - 1);
    const wr = clamp(Math.round((spec.waypoint.z - box.minZ) / cellSize), 0, rows - 1);
    const area = areaByBiome[id];
    const deco = decoByBiome[id];
    biomes[id] = {
      id,
      walkableAreaM2: Number(area.toFixed(2)),
      decoCount: deco,
      totalPlacementCount: totalByBiome[id],
      scatterDensityPerM2: area > 1e-4 ? Number((deco / area).toFixed(3)) : 0,
      reachable: visited[idx(wc, wr)] === 1,
      primaryHueDeg: spec.primaryHueDeg,
      targetLuma: spec.targetLuma,
      groundRoughness: spec.groundRoughness,
      lightIntensity: spec.lightIntensity,
      godRayBoost: spec.godRayBoost,
    };
  }

  let minPairwiseHueDiffDeg = Infinity;
  let minPairwiseLumaDiff = Infinity;
  for (let i = 0; i < BIOME_IDS.length; i++) {
    for (let j = i + 1; j < BIOME_IDS.length; j++) {
      const a = BIOME_SPECS[BIOME_IDS[i]];
      const b = BIOME_SPECS[BIOME_IDS[j]];
      const dh = circularHueDiffDeg(a.primaryHueDeg, b.primaryHueDeg);
      const dl = Math.abs(a.targetLuma - b.targetLuma);
      if (dh < minPairwiseHueDiffDeg) minPairwiseHueDiffDeg = dh;
      if (dl < minPairwiseLumaDiff) minPairwiseLumaDiff = dl;
    }
  }

  return {
    biomes,
    minPairwiseHueDiffDeg: Number(minPairwiseHueDiffDeg.toFixed(2)),
    minPairwiseLumaDiff: Number(minPairwiseLumaDiff.toFixed(2)),
  };
}

/**
 * A38 ③ Material Classification Presets (pure data source shared by `materials.ts` & unit tests;
 * strictly zero `three` imports in `src/game/**`).
 * Each of the 5 surface classes owns distinct roughness, metalness, rim light, specular,
 * and class-specific underwater optical response:
 *   - coral:    matte + warm subsurface scattering translucency
 *   - shell:    iridescent nacre + low roughness + micro-metallic glint
 *   - rock:     high roughness + deep crevice AO + mineral bevel wear
 *   - sand:     quartz micro-grain sparkle + wet-zone low-roughness specular highlight
 *   - seagrass: double-sided + backlit leaf translucency + downstream current sway
 */
export type MaterialClassId = 'coral' | 'shell' | 'rock' | 'sand' | 'seagrass';

export const MATERIAL_CLASS_IDS: readonly MaterialClassId[] = [
  'coral',
  'shell',
  'rock',
  'sand',
  'seagrass',
] as const;

export interface MaterialClassPresetSpec {
  id: MaterialClassId;
  label: string;
  roughness: number;
  metalness: number;
  rimColor: number;
  rimStrength: number;
  rimPower: number;
  specStrength: number;
  subsurfaceStrength: number;
  iridescenceStrength: number;
  creviceAoStrength: number;
  wetSpecStrength: number;
  grainStrength: number;
  doubleSided: boolean;
  translucencyStrength: number;
}

export const OCEAN_STAR_MATERIAL_CLASSES: Record<MaterialClassId, MaterialClassPresetSpec> = {
  coral: {
    id: 'coral',
    label: '珊瑚（哑光+次表面透光）',
    roughness: 0.82,
    metalness: 0.02,
    rimColor: 0xffd6cc,
    rimStrength: 0.36,
    rimPower: 2.6,
    specStrength: 0.06,
    subsurfaceStrength: 0.44,
    iridescenceStrength: 0.0,
    creviceAoStrength: 0.22,
    wetSpecStrength: 0.0,
    grainStrength: 0.04,
    doubleSided: false,
    translucencyStrength: 0.38,
  },
  shell: {
    id: 'shell',
    label: '贝壳（虹彩+低粗糙）',
    roughness: 0.18,
    metalness: 0.28,
    rimColor: 0xd8f8ff,
    rimStrength: 0.48,
    rimPower: 4.2,
    specStrength: 0.46,
    subsurfaceStrength: 0.08,
    iridescenceStrength: 0.54,
    creviceAoStrength: 0.16,
    wetSpecStrength: 0.36,
    grainStrength: 0.01,
    doubleSided: false,
    translucencyStrength: 0.06,
  },
  rock: {
    id: 'rock',
    label: '岩体（高粗糙+缝隙AO）',
    roughness: 0.90,
    metalness: 0.00,
    rimColor: 0x8ee2ff,
    rimStrength: 0.18,
    rimPower: 3.4,
    specStrength: 0.10,
    subsurfaceStrength: 0.0,
    iridescenceStrength: 0.0,
    creviceAoStrength: 0.64,
    wetSpecStrength: 0.08,
    grainStrength: 0.09,
    doubleSided: false,
    translucencyStrength: 0.0,
  },
  sand: {
    id: 'sand',
    label: '沙地（颗粒+湿区高光）',
    roughness: 0.62,
    metalness: 0.05,
    rimColor: 0xffe6b8,
    rimStrength: 0.12,
    rimPower: 3.0,
    specStrength: 0.28,
    subsurfaceStrength: 0.04,
    iridescenceStrength: 0.0,
    creviceAoStrength: 0.28,
    wetSpecStrength: 0.44,
    grainStrength: 0.24,
    doubleSided: false,
    translucencyStrength: 0.0,
  },
  seagrass: {
    id: 'seagrass',
    label: '海草（双面透光）',
    roughness: 0.46,
    metalness: 0.08,
    rimColor: 0xb8f694,
    rimStrength: 0.42,
    rimPower: 2.1,
    specStrength: 0.16,
    subsurfaceStrength: 0.30,
    iridescenceStrength: 0.0,
    creviceAoStrength: 0.12,
    wetSpecStrength: 0.14,
    grainStrength: 0.02,
    doubleSided: true,
    translucencyStrength: 0.56,
  },
};

// ── A46 DETERMINISTIC ORGANIC VOLUMETRIC GOD-RAY SPECIFICATION ──────────────────────

export type GodRayDepthLayer = 'near' | 'mid' | 'far';

export interface VolumetricGodRayShaftSpec {
  id: number;
  scope: 'core' | 'mid360' | 'far360';
  clusterId: number;
  depthLayer: GodRayDepthLayer;
  pos: [number, number, number];
  /** Relative diameter scale in [0.40, 1.80] for core shafts */
  diameterScale: number;
  height: number;
  startY: number;
  /** Primary tilt angle in degrees (base slant + independent ±8° spread) */
  tiltDeg: number;
  rotZ: number;
  rotX: number;
  phase: number;
  /** Independent flicker frequency in [0.20, 0.50] Hz */
  flickerFreqHz: number;
  /** Depth-layer opacity weight */
  depthWeight: number;
  swayAmp: number;
  /** Independent per-shaft luminance intensity */
  intensity: number;
  /** Color temperature offset [-1..+1]: warm core (#ffe0b0) -> cool edge (#9fd8ff) */
  colorTemp: number;
  /** Radial soft edge gradient width as fraction of shaft diameter (>= 0.15) */
  edgeSoftness: number;
}

export interface GodRayDustMoteSpec {
  shaftId: number;
  x: number;
  y: number;
  z: number;
  size: number;
  phase: number;
  twinkleHz: number;
  warmth: number;
}

export interface GodRayLayoutStats {
  seed: number;
  coreCount: number;
  totalCount: number;
  clusterCount: number;
  depthLayers: GodRayDepthLayer[];
  diameterMin: number;
  diameterMax: number;
  diameterNormVariance: number;
  diameterNormStd: number;
  minPairwiseDiameterDiffPct: number;
  tiltAngleVarianceDeg: number;
  tiltAngleStdDeg: number;
  tiltRangeDeg: [number, number];
  intensityVariance: number;
  intensityStd: number;
  intensityNormVariance: number;
  minEdgeSoftnessFrac: number;
  flickerFreqRangeHz: [number, number];
  dustMoteCount: number;
  coreColorHex: number;
  edgeColorHex: number;
}

export const GOD_RAY_A46_SPEC = {
  seed: 0x4f534136,
  coreColorHex: 0xffe0b0,
  edgeColorHex: 0x9fd8ff,
  minCoreCount: 8,
  minClusterCount: 2,
  minDepthLayers: 3,
  minDiameterNormVariance: 0.25,
  minTiltAngleVarianceDeg: 2.0,
  minIntensityVariance: 0.15,
  minEdgeGradientFrac: 0.15,
  minPairwiseDiameterDiffPct: 5.0,
} as const;

/**
 * Generates deterministic, non-uniform, multi-layered volumetric underwater god rays (A46):
 * - 12 core shafts grouped into 3 organic sunbreak clusters (dense inside clusters, open breathing gaps between)
 * - 3 distinct depth layers: near (soft diffused veil), mid (crisp golden-core sunbeams), far (faint pelagic glow)
 * - Diameter variation 0.40x..1.80x with >=6.5% pairwise separation and normalized variance >= 0.25
 * - Independent tilt angles (±8° spread), lengths, start heights, intensities, color temps, and 0.2–0.5 Hz flicker
 * - Plus 20 clustered 360° mid/far horizon shafts (32 total) + 196 sunlit shaft-interior floating dust motes.
 */
export function buildVolumetricGodRayLayout(seed = GOD_RAY_A46_SPEC.seed): {
  shafts: VolumetricGodRayShaftSpec[];
  dustMotes: GodRayDustMoteSpec[];
  stats: GodRayLayoutStats;
} {
  const rng = mulberry32(seed);
  const randRange = (lo: number, hi: number) => lo + (hi - lo) * rng();
  const degToRad = (d: number) => (d * Math.PI) / 180;

  // 12 strictly distinct diameters spanning 0.40x..1.80x (min pairwise diff >= 6.9%, normalized variance ~0.275 >= 0.25)
  const coreDiameters = [0.40, 0.43, 0.47, 0.52, 0.58, 0.66, 0.82, 1.04, 1.26, 1.46, 1.64, 1.80];

  // 3 organic clusters across REF1/REF6 northern Snell sunbreak + 3 depth layers (near/mid/far)
  // Cluster 0 (Primary Center-Left Snell Sunbreak, x ~ -6.2..-1.0): 5 shafts (dense sunbreak!)
  // Cluster 1 (Secondary Right Terrace Sunbreak, x ~ +4.2..+8.6): 4 shafts (warm stairs sunbreak!)
  // Cluster 2 (Distant Left Edge Afterglow, x ~ -15.4..-11.6): 3 fainter shafts (wide breathing gap!)
  interface CoreTemplate {
    clusterId: 0 | 1 | 2;
    depthLayer: GodRayDepthLayer;
    diamIdx: number;
    xBase: number;
    xJitter: number;
    zBase: number;
    zJitter: number;
    tiltOffsetDeg: number;
    intensityBase: number;
    edgeSoftness: number;
  }

  const coreTemplates: readonly CoreTemplate[] = [
    // Cluster 0: Primary Snell Sunbreak (center-left, fanning organically from overhead Snell window)
    { clusterId: 0, depthLayer: 'mid',  diamIdx: 0,  xBase: -4.6,  xJitter: 0.45, zBase: -14.8, zJitter: 0.8, tiltOffsetDeg: -7.6, intensityBase: 1.54, edgeSoftness: 0.28 },
    { clusterId: 0, depthLayer: 'mid',  diamIdx: 3,  xBase: -2.8,  xJitter: 0.45, zBase: -15.6, zJitter: 0.9, tiltOffsetDeg: -3.2, intensityBase: 1.66, edgeSoftness: 0.30 },
    { clusterId: 0, depthLayer: 'mid',  diamIdx: 7,  xBase: -6.1,  xJitter: 0.55, zBase: -16.8, zJitter: 1.0, tiltOffsetDeg: -10.8, intensityBase: 1.32, edgeSoftness: 0.34 },
    { clusterId: 0, depthLayer: 'near', diamIdx: 11, xBase: -3.6,  xJitter: 0.60, zBase: -9.2,  zJitter: 0.9, tiltOffsetDeg: -1.4, intensityBase: 0.54, edgeSoftness: 0.50 },
    { clusterId: 0, depthLayer: 'far',  diamIdx: 9,  xBase: -1.2,  xJitter: 0.55, zBase: -25.2, zJitter: 1.4, tiltOffsetDeg: +2.8, intensityBase: 0.40, edgeSoftness: 0.46 },

    // Cluster 1: Secondary Terrace Sunbreak (fanning softly right-downward over warm stairs, wide open water gap from Cluster 0!)
    { clusterId: 1, depthLayer: 'mid',  diamIdx: 1,  xBase: +5.0,  xJitter: 0.45, zBase: -15.6, zJitter: 0.8, tiltOffsetDeg: +7.4, intensityBase: 1.40, edgeSoftness: 0.30 },
    { clusterId: 1, depthLayer: 'mid',  diamIdx: 5,  xBase: +7.1,  xJitter: 0.50, zBase: -17.6, zJitter: 1.0, tiltOffsetDeg: +11.6, intensityBase: 1.16, edgeSoftness: 0.34 },
    { clusterId: 1, depthLayer: 'near', diamIdx: 8,  xBase: +4.4,  xJitter: 0.55, zBase: -10.4, zJitter: 0.9, tiltOffsetDeg: +5.2, intensityBase: 0.46, edgeSoftness: 0.48 },
    { clusterId: 1, depthLayer: 'far',  diamIdx: 10, xBase: +8.6,  xJitter: 0.65, zBase: -26.8, zJitter: 1.5, tiltOffsetDeg: +12.4, intensityBase: 0.32, edgeSoftness: 0.46 },

    // Cluster 2: Left Edge Afterglow (separated from Cluster 0 by breathing gap x ~ -11.5..-6.8)
    { clusterId: 2, depthLayer: 'mid',  diamIdx: 2,  xBase: -12.6, xJitter: 0.50, zBase: -18.0, zJitter: 1.0, tiltOffsetDeg: -13.2, intensityBase: 0.92, edgeSoftness: 0.35 },
    { clusterId: 2, depthLayer: 'near', diamIdx: 4,  xBase: -11.4, xJitter: 0.55, zBase: -11.4, zJitter: 0.9, tiltOffsetDeg: -9.8, intensityBase: 0.50, edgeSoftness: 0.46 },
    { clusterId: 2, depthLayer: 'far',  diamIdx: 6,  xBase: -15.0, xJitter: 0.65, zBase: -25.4, zJitter: 1.4, tiltOffsetDeg: -11.4, intensityBase: 0.28, edgeSoftness: 0.48 },
  ];

  const baseSlantDeg = -1.5; // Centered overhead Snell fan (left beams tilt -14°, right beams tilt +11°, organic ±8°+ spread)
  const shafts: VolumetricGodRayShaftSpec[] = [];

  for (let i = 0; i < coreTemplates.length; i++) {
    const t = coreTemplates[i];
    const diam = coreDiameters[t.diamIdx];
    const x = t.xBase + randRange(-t.xJitter, t.xJitter);
    const z = t.zBase + randRange(-t.zJitter, t.zJitter);
    const startY = randRange(16.6, 19.6);
    const height =
      t.depthLayer === 'near'
        ? randRange(16.0, 19.5)
        : t.depthLayer === 'mid'
          ? randRange(18.2, 22.8)
          : randRange(21.5, 25.5);
    const centerY = startY - height * 0.44;
    const tiltDeg = baseSlantDeg + t.tiltOffsetDeg + randRange(-0.45, 0.45);
    const tiltXDeg = randRange(-4.8, 4.8);
    const depthWeight =
      t.depthLayer === 'near'
        ? randRange(0.46, 0.62)
        : t.depthLayer === 'mid'
          ? randRange(0.95, 1.32)
          : randRange(0.28, 0.44);
    const intensity = Math.max(0.24, t.intensityBase + randRange(-0.08, 0.08));
    const flickerFreqHz = Number(randRange(0.21, 0.49).toFixed(3));
    const colorTemp = Number(randRange(-0.85, 0.95).toFixed(3));
    const edgeSoftness = Number(clamp(t.edgeSoftness + randRange(-0.02, 0.03), 0.20, 0.54).toFixed(3));

    shafts.push({
      id: i,
      scope: 'core',
      clusterId: t.clusterId,
      depthLayer: t.depthLayer,
      pos: [Number(x.toFixed(3)), Number(centerY.toFixed(3)), Number(z.toFixed(3))],
      diameterScale: diam,
      height: Number(height.toFixed(2)),
      startY: Number(startY.toFixed(2)),
      tiltDeg: Number(tiltDeg.toFixed(2)),
      rotZ: Number(degToRad(tiltDeg).toFixed(4)),
      rotX: Number(degToRad(tiltXDeg).toFixed(4)),
      phase: Number(randRange(0, Math.PI * 2).toFixed(3)),
      flickerFreqHz,
      depthWeight: Number(depthWeight.toFixed(3)),
      swayAmp: Number(randRange(0.18, 0.38).toFixed(3)),
      intensity: Number(intensity.toFixed(3)),
      colorTemp,
      edgeSoftness,
    });
  }

  // ── Mid-Lagoon 360° Clustered Volumetric Shafts (10 shafts in 4 organic azimuth clusters, r = 28..45m) ──
  const midClusterCenters = [-Math.PI * 0.56, -Math.PI * 0.14, Math.PI * 0.28, Math.PI * 0.66];
  for (let i = 0; i < 10; i++) {
    const cIdx = i % midClusterCenters.length;
    const ang = midClusterCenters[cIdx] + randRange(-0.18, 0.18);
    const rad = randRange(29.0, 44.5);
    const x = Math.sin(ang) * rad;
    const z = 6.0 + Math.cos(ang) * rad;
    const height = randRange(21.5, 27.5);
    const startY = randRange(17.5, 21.0);
    const diam = Number(randRange(0.95, 2.35).toFixed(2));
    const tiltDeg = Math.sin(ang) * 9.0 + randRange(-7.5, 7.5);
    const tiltXDeg = Math.cos(ang) * 7.0 + randRange(-4.5, 4.5);
    shafts.push({
      id: shafts.length,
      scope: 'mid360',
      clusterId: 3 + cIdx,
      depthLayer: i % 3 === 0 ? 'near' : 'mid',
      pos: [Number(x.toFixed(2)), Number((startY - height * 0.44).toFixed(2)), Number(z.toFixed(2))],
      diameterScale: diam,
      height: Number(height.toFixed(2)),
      startY: Number(startY.toFixed(2)),
      tiltDeg: Number(tiltDeg.toFixed(2)),
      rotZ: Number(degToRad(tiltDeg).toFixed(4)),
      rotX: Number(degToRad(tiltXDeg).toFixed(4)),
      phase: Number(randRange(0, Math.PI * 2).toFixed(3)),
      flickerFreqHz: Number(randRange(0.20, 0.48).toFixed(3)),
      depthWeight: Number(randRange(0.55, 0.92).toFixed(3)),
      swayAmp: Number(randRange(0.24, 0.42).toFixed(3)),
      intensity: Number(randRange(0.54, 1.05).toFixed(3)),
      colorTemp: Number(randRange(-0.9, 0.85).toFixed(3)),
      edgeSoftness: Number(randRange(0.32, 0.48).toFixed(3)),
    });
  }

  // ── Far-Horizon 360° Atmospheric Veil Shafts (10 broad, ultra-soft shafts, r = 64..102m) ──
  const farClusterCenters = [-Math.PI * 0.70, -Math.PI * 0.30, Math.PI * 0.12, Math.PI * 0.52, Math.PI * 0.86];
  for (let i = 0; i < 10; i++) {
    const cIdx = i % farClusterCenters.length;
    const ang = farClusterCenters[cIdx] + randRange(-0.20, 0.20);
    const rad = randRange(65.0, 100.0);
    const x = Math.sin(ang) * rad;
    const z = 6.0 + Math.cos(ang) * rad;
    const height = randRange(33.0, 43.0);
    const startY = randRange(24.0, 31.0);
    const diam = Number(randRange(2.1, 3.85).toFixed(2));
    const tiltDeg = Math.sin(ang) * 8.0 + randRange(-7.0, 7.0);
    const tiltXDeg = Math.cos(ang) * 6.0 + randRange(-4.0, 4.0);
    shafts.push({
      id: shafts.length,
      scope: 'far360',
      clusterId: 7 + cIdx,
      depthLayer: 'far',
      pos: [Number(x.toFixed(2)), Number((startY - height * 0.44).toFixed(2)), Number(z.toFixed(2))],
      diameterScale: diam,
      height: Number(height.toFixed(2)),
      startY: Number(startY.toFixed(2)),
      tiltDeg: Number(tiltDeg.toFixed(2)),
      rotZ: Number(degToRad(tiltDeg).toFixed(4)),
      rotX: Number(degToRad(tiltXDeg).toFixed(4)),
      phase: Number(randRange(0, Math.PI * 2).toFixed(3)),
      flickerFreqHz: Number(randRange(0.20, 0.45).toFixed(3)),
      depthWeight: Number(randRange(0.32, 0.56).toFixed(3)),
      swayAmp: Number(randRange(0.32, 0.52).toFixed(3)),
      intensity: Number(randRange(0.35, 0.72).toFixed(3)),
      colorTemp: Number(randRange(-0.85, 0.65).toFixed(3)),
      edgeSoftness: Number(randRange(0.40, 0.54).toFixed(3)),
    });
  }

  // ── Sparse Sunlit Dust Motes Floating Inside the 12 Core Light Shafts (A46) ──
  const dustMotes: GodRayDustMoteSpec[] = [];
  const coreShafts = shafts.filter((s) => s.scope === 'core');
  for (const shaft of coreShafts) {
    // Brighter mid-layer shafts catch slightly more sunlit silt motes; far shafts fewer
    const moteCount = shaft.depthLayer === 'mid' ? 20 : shaft.depthLayer === 'near' ? 16 : 9;
    const halfH = shaft.height * 0.42;
    const sinZ = Math.sin(shaft.rotZ);
    const cosZ = Math.cos(shaft.rotZ);
    for (let k = 0; k < moteCount; k++) {
      const yFrac = randRange(-0.82, 0.78); // local vertical offset along shaft
      const localY = yFrac * halfH;
      // Conical shaft radius widens gently downward
      const coneRad = (0.55 + (0.5 - yFrac * 0.5) * 0.95) * shaft.diameterScale;
      const r = Math.sqrt(rng()) * coneRad * 0.82;
      const theta = rng() * Math.PI * 2;
      const lx = Math.cos(theta) * r;
      const lz = Math.sin(theta) * r;
      // Rotate by shaft's Z-tilt around shaft center
      const wx = shaft.pos[0] + lx * cosZ - localY * sinZ;
      const wy = Math.max(1.0, Math.min(15.2, shaft.pos[1] + lx * sinZ + localY * cosZ));
      const wz = shaft.pos[2] + lz;
      dustMotes.push({
        shaftId: shaft.id,
        x: Number(wx.toFixed(3)),
        y: Number(wy.toFixed(3)),
        z: Number(wz.toFixed(3)),
        size: Number(randRange(0.036, 0.095).toFixed(3)),
        phase: Number(randRange(0, Math.PI * 2).toFixed(3)),
        twinkleHz: Number(randRange(0.28, 0.85).toFixed(3)),
        warmth: Number(clamp(0.55 + shaft.colorTemp * 0.25 + randRange(-0.15, 0.15), 0.15, 1.0).toFixed(3)),
      });
    }
  }

  const stats = analyzeGodRayLayout(shafts, dustMotes.length, seed);
  return { shafts, dustMotes, stats };
}

/** Compute A46 statistical verification metrics over the core volumetric god-ray shafts. */
export function analyzeGodRayLayout(
  shafts: readonly VolumetricGodRayShaftSpec[],
  dustMoteCount: number,
  seed = GOD_RAY_A46_SPEC.seed,
): GodRayLayoutStats {
  const core = shafts.filter((s) => s.scope === 'core');
  const n = Math.max(1, core.length);

  const diams = core.map((s) => s.diameterScale);
  const meanDiam = diams.reduce((a, b) => a + b, 0) / n;
  const normDiams = diams.map((d) => d / Math.max(1e-5, meanDiam));
  const diamNormVar = normDiams.reduce((a, x) => a + (x - 1) ** 2, 0) / n;
  const diamNormStd = Math.sqrt(diamNormVar);

  let minPairDiff = Infinity;
  for (let i = 0; i < diams.length; i++) {
    for (let j = i + 1; j < diams.length; j++) {
      const rel = Math.abs(diams[i] - diams[j]) / Math.max(diams[i], diams[j], 1e-5);
      if (rel < minPairDiff) minPairDiff = rel;
    }
  }
  if (!Number.isFinite(minPairDiff)) minPairDiff = 0;

  const tilts = core.map((s) => s.tiltDeg);
  const meanTilt = tilts.reduce((a, b) => a + b, 0) / n;
  const tiltVar = tilts.reduce((a, t) => a + (t - meanTilt) ** 2, 0) / n;
  const tiltStd = Math.sqrt(tiltVar);

  const ints = core.map((s) => s.intensity);
  const meanInt = ints.reduce((a, b) => a + b, 0) / n;
  const intVar = ints.reduce((a, v) => a + (v - meanInt) ** 2, 0) / n;
  const intStd = Math.sqrt(intVar);
  const intNormVar = ints.reduce((a, v) => a + (v / Math.max(1e-5, meanInt) - 1) ** 2, 0) / n;

  const clusters = new Set(core.map((s) => s.clusterId));
  const layers = Array.from(new Set(core.map((s) => s.depthLayer))) as GodRayDepthLayer[];
  const minEdgeSoftness = core.reduce((m, s) => Math.min(m, s.edgeSoftness), 1);
  const minFreq = core.reduce((m, s) => Math.min(m, s.flickerFreqHz), Infinity);
  const maxFreq = core.reduce((m, s) => Math.max(m, s.flickerFreqHz), 0);

  return {
    seed,
    coreCount: core.length,
    totalCount: shafts.length,
    clusterCount: clusters.size,
    depthLayers: layers,
    diameterMin: Number(Math.min(...diams).toFixed(3)),
    diameterMax: Number(Math.max(...diams).toFixed(3)),
    diameterNormVariance: Number(diamNormVar.toFixed(4)),
    diameterNormStd: Number(diamNormStd.toFixed(4)),
    minPairwiseDiameterDiffPct: Number((minPairDiff * 100).toFixed(2)),
    tiltAngleVarianceDeg: Number(tiltVar.toFixed(2)),
    tiltAngleStdDeg: Number(tiltStd.toFixed(2)),
    tiltRangeDeg: [Number(Math.min(...tilts).toFixed(2)), Number(Math.max(...tilts).toFixed(2))],
    intensityVariance: Number(intVar.toFixed(4)),
    intensityStd: Number(intStd.toFixed(4)),
    intensityNormVariance: Number(intNormVar.toFixed(4)),
    minEdgeSoftnessFrac: Number(minEdgeSoftness.toFixed(3)),
    flickerFreqRangeHz: [Number(minFreq.toFixed(3)), Number(maxFreq.toFixed(3))],
    dustMoteCount,
    coreColorHex: GOD_RAY_A46_SPEC.coreColorHex,
    edgeColorHex: GOD_RAY_A46_SPEC.edgeColorHex,
  };
}
