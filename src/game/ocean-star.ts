// Pure game-logic & layout data for Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩).
// Strictly Three.js-free (AGENTS.md rule). Every coordinate, heightfield formula,
// terrain material blend weight, anchor, walkable surface, physical enclosure collider,
// 150+ density scatter rule, camera preset, and flood-fill verifier lives here as single source of truth.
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
  pos: Vec3;
  rotY: number;
  scale: Vec3;
  /** Approximate world-space bounding dimensions (for docs & collider alignment) */
  size: Vec3;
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

/**
 * Single source of truth for REF1-aligned replica framing & playable third-person camera:
 * - Low camera, gently tilted upward (lookAt.y > pos.y)
 * - Narrow cinematic FOV 38° (within 35–40° REF1 budget)
 * - Hero (1.0m tall) at spawn occupies ~21–22% of screen height (within 18–25%)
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
    fovLandscape: 39,
    fovPortrait: 54,
    distLandscape: 8.15,
    distPortrait: 5.6,
    defaultPitch: 0.09,
    eyeHeightOffset: 1.52,
    lookHeightOffset: 2.46,
    lookAheadDist: 10.5,
  } as FreePlayCameraSpec,
} as const;

export const OCEAN_STAR = {
  id: 'ocean-star',
  title: '海洋星 · 珊瑚浅滩',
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
  gravity: 20.0,
  jumpVelocity: 7.0,
  landCrouchDuration: 0.24,
  /** Maximum single-step vertical rise (m) for smooth grounded auto step-up (A31/A35 <= 0.35m). */
  maxStepHeight: 0.35,
  /** Maximum walkable continuous terrain slope in degrees (A36 = 50°; <=50° walkable, >50° blocked). */
  maxWalkableSlopeDeg: 50.0,
  minSafeY: -0.3,
  /** Outer evaluation box for flood-fill leak detection (must never be reached) */
  enclosureBox: { minX: -19, maxX: 20, minZ: -20, maxZ: 15 },
  /** Representative waypoints for the 3 interconnected playable zones */
  zoneWaypoints: {
    'left-cliff': { x: -4.2, z: 0.5 },
    'center-path': { x: 0.2, z: -2.0 },
    'right-terrace': { x: 6.4, z: -4.2 },
  } as Record<ZoneId, { x: number; z: number }>,
} as const;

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

function rawTerrainHeightAt(x: number, z: number): number {
  const pathCenter = pathCenterXAt(z);
  const pathDist = Math.abs(x - pathCenter);
  const pathMask = 1 - smoothstep(1.2, 5.4, pathDist);

  // 1) Macro seabed undulations (大起伏): sculpted coastal sandbars & reef channel banks
  const macroDune = fbm2D(x * 0.082 + 3.1, z * 0.082 - 1.7, 3) * 0.34;
  // Subtle lateral sandbar banks flanking the central shoal swale
  const channelBank = smoothstep(1.6, 5.8, pathDist) * (1 - smoothstep(7.5, 13.0, pathDist)) * 0.16;

  // 2) Meso undulations (中起伏): secondary tidal sand drifts & shallow scour hollows
  const mesoDrift = fbm2D(x * 0.23 - 5.4, z * 0.21 + 2.8, 3) * 0.115;
  const scourPocket = fbm2D(x * 0.42 + 8.1, z * 0.38 - 4.6, 2) * 0.045;

  // 3) Fine current-aligned asymmetric sand ripples (细沙纹): perpendicular to SEABED_CURRENT_DIR
  const flowPhase =
    ((x - pathCenter * 0.32) * SEABED_CURRENT_DIR.x + z * SEABED_CURRENT_DIR.z) * 2.45 +
    fbm2D(x * 0.26 + 1.5, z * 0.26 - 2.3, 2) * 1.45;
  const sandRipple = (Math.sin(flowPhase) + 0.28 * Math.sin(flowPhase * 2.0 - 0.55)) * 0.026 * (0.45 + 0.55 * pathMask);

  // 4) Winding wet-sand central swale (sculpted shallow current channel, smooth & walkable)
  const swaleDip = -0.14 * pathMask;

  // 5) Gentle coastal incline toward north-east sandstone terrace & cave massif (slope <= 12 deg)
  const northIncline = (1 - smoothstep(-14.5, -2.0, z)) * 0.30;
  const eastIncline = smoothstep(2.6, 12.5, x) * 0.26;
  // Subtle west-side shelf tucking under pitted-cliff root
  const westShelf = (1 - smoothstep(-11.5, -3.8, x)) * 0.28;

  // 6) Natural seabed bowl / coastal rim rise enclosing the outer arena (zero air walls!)
  // Keep south camera sightline (z > 7.5, |x| < 5.5) low so the REF1 low camera never clips.
  const nx = (x - 0.5) / 13.8;
  const nz = (z + 1.5) / 12.8;
  const radial = Math.hypot(nx, nz);
  const southSightlineWindow =
    smoothstep(5.5, 9.5, z) * (1 - smoothstep(4.2, 8.2, Math.abs(x - 0.2)));
  const rimFactor = smoothstep(0.92, 1.62, radial) * (1 - southSightlineWindow * 0.88);
  const rimHeight = rimFactor * (2.6 + fbm2D(x * 0.12 + 9.2, z * 0.12 - 4.1, 3) * 0.75);

  // Extra distant northern reef rise merging smoothly into ridge-backdrop
  const farNorthRise =
    (1 - smoothstep(-28.0, -14.5, z)) * (2.8 + Math.max(0, fbm2D(x * 0.09, z * 0.09, 3)) * 1.4);

  const playableCore =
    0.16 +
    (macroDune + mesoDrift + scourPocket) * (1 - 0.34 * pathMask) +
    channelBank +
    sandRipple +
    swaleDip +
    northIncline +
    eastIncline * 0.78 +
    westShelf * 0.72;

  return Math.max(0.01, playableCore + rimHeight + farNorthRise);
}

/**
 * True smoothed heightfield ground elevation at (x, z).
 * Applies a 5-tap Gaussian smoothing pass over the multi-octave noise field so playable
 * terrain stays organic yet silky-smooth (main walkable slope strictly <= 12°).
 */
export function terrainHeightAt(x: number, z: number): number {
  const e = 0.55;
  const c = rawTerrainHeightAt(x, z);
  const n1 = rawTerrainHeightAt(x + e, z);
  const n2 = rawTerrainHeightAt(x - e, z);
  const n3 = rawTerrainHeightAt(x, z + e);
  const n4 = rawTerrainHeightAt(x, z - e);
  return Math.max(0.01, c * 0.44 + (n1 + n2 + n3 + n4) * 0.14);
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
  const rockSlope = smoothstep(11.0, 21.0, slopeDeg);
  const rockHeight = smoothstep(0.95, 2.25, y + macro * 0.2);
  let rock = clamp(Math.max(rockSlope, rockHeight * 0.95), 0, 1);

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
  return '中央沙路 · 珊瑚浅滩主道';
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
 * Single source of truth for the monolithic carved sandstone staircase (`sandstone-terrace`).
 * Shared 1:1 between physics (`world.steps` & flanking enclosure colliders) and rendering
 * (`buildMonolithicSandstoneTerraceGeometry` in `src/render/assets/ocean-star/landmarks.ts`).
 * Every walkable step has rise <= 0.34m (<= 0.35m auto-step budget) climbing > 5.0m (>= 2.5m)
 * from the wet seabed floor to the scenic upper terrace landing with ZERO front air walls.
 */
export const SANDSTONE_TERRACE_SPEC = {
  pos: { x: 7.4, y: 0, z: -9.8 },
  rotY: -0.44,
  localZOrigin: 2.65,
  walkableEndS: 12.15,
} as const;

export const SANDSTONE_TERRACE_TIERS: readonly SandstoneTerraceTier[] = [
  // Lower 3 broad entrance steps (matches REF1/REF5/REF6 foreground terrace apron, rise <= 0.33m)
  { sStart: 0.0, sEnd: 1.35, topY: 0.44, halfWidthL: 2.55, halfWidthR: 3.6, walkable: true },
  { sStart: 1.35, sEnd: 2.7, topY: 0.77, halfWidthL: 2.5, halfWidthR: 3.85, walkable: true },
  { sStart: 2.7, sEnd: 3.95, topY: 1.1, halfWidthL: 2.45, halfWidthR: 4.1, walkable: true },
  // Continuous carved walkable staircase flight (12 steps x 0.56m tread x 0.33m rise = 30.5° <= 50°)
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
  // Scenic upper summit terrace landing (elevation gain ~5.0m >= 2.5m above seabed!)
  { sStart: 10.67, sEnd: 12.15, topY: 5.39, halfWidthL: 2.34, halfWidthR: 5.24, walkable: true },
  // Upper decorative sandstone crest rising behind the summit landing (matches REF5/REF6 silhouette)
  { sStart: 12.15, sEnd: 13.05, topY: 6.75, halfWidthL: 2.32, halfWidthR: 5.3, walkable: false },
  { sStart: 13.05, sEnd: 14.0, topY: 8.05, halfWidthL: 2.3, halfWidthR: 5.35, walkable: false },
  { sStart: 14.0, sEnd: 15.0, topY: 9.3, halfWidthL: 2.26, halfWidthR: 5.4, walkable: false },
  { sStart: 15.0, sEnd: 16.05, topY: 10.48, halfWidthL: 2.22, halfWidthR: 5.43, walkable: false },
  { sStart: 16.05, sEnd: 17.2, topY: 11.55, halfWidthL: 2.2, halfWidthR: 5.45, walkable: false },
] as const;

/** Diagonal staircase centerline local X (`u`) as a function of ascending distance `s`. */
export function sandstoneTerraceCenterU(s: number): number {
  return -2.85 + s * 0.44 + Math.sin(s * 0.26) * 0.24;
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

export interface OceanStarWorld {
  placements: Placement[];
  colliders: Collider[];
  steps: WalkStep[];
  anchors: Record<AnchorName, AnchorRecord>;
  spawn: { x: number; y: number; z: number; heading: number };
  atmosphere: AtmosphereLayout;
  /** Optional custom continuous heightfield override (used by analytical 50°/55° slope tests). */
  terrainHeight?: (x: number, z: number) => number;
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
    if (pointInOrientedBox(x, z, st.cx, st.cz, st.halfX, st.halfZ, st.rotY, 0.03)) {
      if (st.topY > y) y = st.topY;
    }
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

  const addPlacement = (p: Omit<Placement, 'id'>, customId?: string): Placement => {
    const full: Placement = { ...p, id: customId ?? nextPid(p.kind) };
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

  // 4) sandstone-terrace (right-center warm cream stepped sandstone terrace)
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
      size: { x: 9.6, y: 6.4, z: 10.4 },
    },
    'anchor-sandstone-terrace',
  );
  // 16 walkable carved sandstone steps (1:1 aligned with visual monolithic terrace mesh, single rise <= 0.33m <= 0.35m,
  // climbing > 5.0m from seabed to upper scenic terrace landing with ZERO invisible air walls at front or mid-flight!)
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
  // Physical retaining rock colliders strictly OUTSIDE the walkable staircase corridor (left/right buttress walls &
  // upper summit backdrop cliff behind s >= 12.15) — zero air wall at stair entrance or treads, 0 enclosure leaks!
  {
    const backMidS = 14.9;
    const backCenterU = sandstoneTerraceCenterU(backMidS) + 1.4;
    const backW = terraceLocalToWorld(backCenterU, backMidS);
    addBox(sandstoneTerrace.id, backW.x, backW.z, 5.8, 2.75, SANDSTONE_TERRACE_SPEC.rotY, -0.5, 12.2);

    // Left buttress cliff retaining walls (outside relU < -wL along upper stairs s=2.2..13.0, sealing to perimeter-rock-4)
    const leftWallSegs: Array<[number, number, number]> = [
      [3.8, 1.35, 1.45],
      [6.4, 1.4, 1.55],
      [9.1, 1.45, 1.65],
      [11.7, 1.5, 1.75],
    ];
    for (const [segS, halfW, halfD] of leftWallSegs) {
      const uEdge = sandstoneTerraceCenterU(segS) - 2.45 - halfW - 0.12;
      const lw = terraceLocalToWorld(uEdge, segS);
      addBox(sandstoneTerrace.id, lw.x, lw.z, halfW, halfD, SANDSTONE_TERRACE_SPEC.rotY, -0.5, 7.5);
    }
    // Bridge rock shoulder sealing between left stair cliff root and perimeter-rock-4 (behind orange-coral, never in front of stairs)
    const nwBridge = terraceLocalToWorld(sandstoneTerraceCenterU(4.6) - 4.5, 4.6);
    addBox(sandstoneTerrace.id, nwBridge.x, nwBridge.z, 2.1, 2.2, SANDSTONE_TERRACE_SPEC.rotY, -0.5, 5.5);

    // Right buttress retaining wall (outside relU > wR along upper stairs s=5.0..13.0, sealing cleanly to cave/perimeter-rock-5)
    const rightWallSegs: Array<[number, number, number]> = [
      [6.2, 1.4, 1.85],
      [9.4, 1.4, 1.95],
      [12.1, 1.4, 1.8],
    ];
    for (const [segS, halfW, halfD] of rightWallSegs) {
      const uEdge = sandstoneTerraceCenterU(segS) + 4.95 + halfW;
      const rw = terraceLocalToWorld(uEdge, segS);
      addBox(sandstoneTerrace.id, rw.x, rw.z, halfW, halfD, SANDSTONE_TERRACE_SPEC.rotY, -0.5, 8.5);
    }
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

  // ── 2. NATURAL PERIMETER ROCK ENCLOSURE (Zero invisible walls!) ──────────────────
  const perimeterRocks: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rotY: number; blue?: boolean }> = [
    // North-west wall (between pitted-cliff and orange-coral)
    { x: -9.8, z: -8.2, sx: 3.4, sy: 2.8, sz: 3.2, rotY: 0.3, blue: true },
    { x: -7.2, z: -10.4, sx: 3.6, sy: 2.5, sz: 3.0, rotY: -0.4, blue: true },
    { x: -4.4, z: -12.0, sx: 3.2, sy: 2.1, sz: 2.6, rotY: 0.5 },
    // North-center bridge (behind orange-coral to sandstone-terrace)
    { x: 1.4, z: -13.2, sx: 3.0, sy: 2.2, sz: 2.6, rotY: -0.3 },
    // East-north gap (between sandstone-terrace and cave-opening)
    { x: 11.4, z: -8.6, sx: 3.6, sy: 3.0, sz: 3.4, rotY: 0.4, blue: true },
    // East-south wall (south of cave-opening down to foreground right)
    { x: 11.6, z: 4.8, sx: 3.4, sy: 2.2, sz: 3.2, rotY: -0.5 },
    { x: 9.8, z: 7.6, sx: 3.2, sy: 1.8, sz: 2.8, rotY: 0.25 },
    { x: 7.4, z: 9.2, sx: 3.2, sy: 1.5, sz: 2.6, rotY: -0.2 },
    // South foreground coastal boulders (low coastal rim enclosing arena cleanly while keeping REF5/REF6 open golden foreground sand!)
    { x: 6.4, z: 10.2, sx: 3.1, sy: 0.72, sz: 2.4, rotY: 0.35 },
    { x: 3.4, z: 11.2, sx: 3.0, sy: 0.48, sz: 2.3, rotY: -0.32 },
    { x: 0.3, z: 11.6, sx: 3.0, sy: 0.44, sz: 2.3, rotY: 0.18 },
    { x: -2.8, z: 11.2, sx: 3.0, sy: 0.48, sz: 2.3, rotY: -0.35 },
    { x: -5.8, z: 10.0, sx: 3.1, sy: 0.82, sz: 2.5, rotY: 0.42 },
    { x: -7.8, z: 8.6, sx: 3.2, sy: 1.65, sz: 2.8, rotY: 0.5 },
    { x: -9.6, z: 7.0, sx: 3.2, sy: 2.3, sz: 2.9, rotY: -0.2, blue: true },
  ];

  for (let i = 0; i < perimeterRocks.length; i++) {
    const r = perimeterRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.15;
    const p = addPlacement({
      name: `perimeter-rock-${i + 1}`,
      kind: r.blue ? 'boulder-blue' : 'boulder-grey',
      variant: i % 6,
      role: 'solid',
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.6, y: r.sy * 1.2, z: r.sz * 1.6 },
    });
    // Collider height matches visual rock volume while remaining >= y+0.72 so player (maxStep=0.45) cannot climb over
    addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.78, -1, Math.max(y + r.sy * 1.15, y + 0.72));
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

  // (5b) Taller swaying underwater seagrass / kelp clusters (34 instances along reef edges)
  const seagrassBands: Array<[number, number, number]> = [
    [-6.8, 4.4, 1.1], [-6.2, 3.2, 0.95], [-6.6, 0.9, 1.05], [-6.4, -1.6, 1.1],
    [-6.8, -4.2, 1.15], [-5.5, -6.8, 1.0], [-3.8, -8.5, 0.95], [-1.8, -9.4, 1.05],
    [1.6, -9.2, 0.95], [3.6, -7.6, 0.9], [5.8, -5.8, 0.92], [7.2, -4.0, 1.0],
    [8.2, -1.4, 0.98], [8.6, 1.0, 1.05], [8.2, 3.6, 1.0], [7.2, 5.2, 0.95],
    [5.4, 6.8, 1.05], [3.2, 7.9, 0.95], [0.6, 7.8, 0.9], [-2.2, 7.1, 0.92],
    [-4.8, 6.4, 1.0], [-7.4, 6.0, 1.15], [4.2, 5.1, 0.82], [-3.6, 3.9, 0.84],
    [-4.4, -0.8, 0.88], [-3.9, -4.2, 0.85], [4.8, -2.8, 0.82], [6.6, 0.6, 0.88],
    [6.9, 3.0, 0.9], [2.4, -7.8, 0.86], [-0.4, -7.4, 0.84], [-5.2, 2.0, 0.9],
    [5.8, -8.0, 0.95], [8.6, -5.0, 1.02],
  ];
  for (let i = 0; i < seagrassBands.length; i++) {
    const [bx, bz, sc] = seagrassBands[i];
    const jx = bx + (rng() - 0.5) * 0.45;
    const jz = bz + (rng() - 0.5) * 0.45;
    addPlacement({
      name: `seagrass-blade-${i + 1}`,
      kind: 'seagrass-blade',
      variant: i % 3,
      role: 'deco',
      pos: { x: jx, y: terrainHeightAt(jx, jz), z: jz },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.9 + rng() * 0.35), z: sc },
      size: { x: sc * 0.7, y: sc * 1.15, z: sc * 0.7 },
    });
  }

  // (5c) Small reef coral clusters & fan corals (28 instances enriching midground & foreground margins)
  const smallCoralSpots: Array<[number, number, number]> = [
    [-4.5, 4.9, 0.72], [-3.1, 4.8, 0.65], [-5.4, 1.2, 0.78], [-4.8, -1.8, 0.74],
    [-5.8, -4.8, 0.85], [-4.0, -7.2, 0.82], [-2.2, -8.4, 0.78], [0.6, -8.2, 0.76],
    [2.8, -7.2, 0.72], [4.6, -5.6, 0.74], [6.4, -3.6, 0.78], [7.6, -1.8, 0.72],
    [7.8, 0.8, 0.76], [7.0, 3.2, 0.75], [6.0, 4.8, 0.7], [4.2, 6.2, 0.68],
    [2.4, 6.6, 0.62], [-0.4, 6.8, 0.6], [-2.4, 6.1, 0.64], [-4.2, -3.0, 0.66],
    [-2.8, -1.2, 0.58], [3.6, -1.8, 0.62], [4.8, 1.8, 0.64], [3.4, 4.4, 0.6],
    [-3.4, 1.6, 0.66], [1.4, -4.8, 0.58], [5.4, -7.6, 0.74], [-6.2, -6.8, 0.84],
  ];
  for (let i = 0; i < smallCoralSpots.length; i++) {
    const [cx, cz, sc] = smallCoralSpots[i];
    addPlacement({
      name: `small-coral-${i + 1}`,
      kind: 'small-coral',
      variant: i % 4, // 0=pink-fan, 1=purple-cluster, 2=orange-bud, 3=cyan-tube
      role: 'deco',
      pos: { x: cx, y: terrainHeightAt(cx, cz), z: cz },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.85 + rng() * 0.3), z: sc },
      size: { x: sc * 0.8, y: sc * 0.75, z: sc * 0.8 },
    });
  }

  // (5d) Wet seabed pebbles & coastal gravel stones (76 instances clustered along rock bases & tidal lines)
  let pebbleCount = 0;
  // Ring 1: tight tidal pebbles around foreground & midground boulders
  for (const r of accentRocks) {
    for (let k = 0; k < 3; k++) {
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
  // Ring 2: scattered seabed pebbles & reef rubble along sand-path edges, ripple troughs & clearing perimeter
  for (let i = 0; i < 66; i++) {
    const z = -9.6 + rng() * 17.6;
    const side = i % 2 === 0 ? -1 : 1;
    const pathX = pathCenterXAt(z);
    const offset = side * (1.2 + rng() * 5.6);
    const px = clamp(pathX + offset, -9.2, 9.6);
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
    [-1.85, 1.15, 0.68], [1.95, 1.35, 0.72], [4.35, 0.85, 0.78], [5.15, -1.25, 0.82],
    [3.35, -1.45, 0.70], [-2.15, -0.85, 0.75], [-3.25, -2.95, 0.80], [0.85, -3.45, 0.72],
    [3.15, -4.45, 0.78], [-1.35, -5.15, 0.82], [2.45, -6.15, 0.76], [4.65, -4.85, 0.74],
    [0.25, 3.85, 0.66], [-1.55, 6.45, 0.78], [3.55, 6.25, 0.84], [5.85, 3.75, 0.76],
    [-0.85, 2.65, 0.62], [1.15, 4.35, 0.68], [2.65, 2.05, 0.64], [-2.95, 0.45, 0.72],
    [0.45, -1.25, 0.65], [-0.65, -3.65, 0.70], [3.85, -2.85, 0.66], [1.45, 0.25, 0.60],
    [-1.45, 4.05, 0.64], [4.45, 2.55, 0.74],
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

  // ── 6. UNDERWATER ATMOSPHERE LAYOUT (Bubbles, Fish Schools, Marine Motes) ────────
  const bubbleColumns: BubbleColumnSpec[] = [
    { x: -7.6, z: -5.8, minY: 0.8, spanY: 12.5, count: 12 },
    { x: -4.8, z: -11.0, minY: 1.5, spanY: 13.5, count: 12 },
    { x: -1.4, z: -14.2, minY: 2.2, spanY: 13.5, count: 12 },
    { x: 5.8, z: -11.4, minY: 2.5, spanY: 13.0, count: 12 },
    { x: 7.4, z: -9.2, minY: 2.0, spanY: 11.5, count: 12 },
    { x: -5.2, z: 3.6, minY: 0.9, spanY: 9.5, count: 10 },
    { x: 9.2, z: -2.2, minY: 1.4, spanY: 10.5, count: 10 },
  ];
  const atmosphere: AtmosphereLayout = {
    bubbleColumns,
    bubbleCount: bubbleColumns.reduce((acc, c) => acc + c.count, 0),
    fishCount: 20,
    moteCount: 200,
  };

  const spawnY = supportHeightAt(OCEAN_STAR.spawn.x, OCEAN_STAR.spawn.z, {
    placements,
    colliders,
    steps,
    anchors,
    spawn: OCEAN_STAR.spawn,
    atmosphere,
  });

  return {
    placements,
    colliders,
    steps,
    anchors,
    spawn: { ...OCEAN_STAR.spawn, y: spawnY },
    atmosphere,
  };
}

export const CAMERA_COLLISION = {
  /** Mandatory minimum clearance (m) from terrain, steps, rocks, cliffs & substantial props. */
  minClearance: 0.35,
  /** Solver safety clearance (m) providing cushion above the 0.35m floor. */
  safeClearance: 0.42,
  /** Minimum third-person spring-arm distance (m) when pulled in to avoid occlusion/walls. */
  minArmDist: 1.85,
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
    if (p.size.y < 0.65) continue;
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

/** Maximum terrain + walk-step elevation within a horizontal disc around (px, pz). */
export function maxSupportHeightAround(
  px: number,
  pz: number,
  radius: number,
  world: OceanStarWorld,
): number {
  let maxY = supportHeightAt(px, pz, world);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sy = supportHeightAt(px + Math.cos(a) * radius, pz + Math.sin(a) * radius, world);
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
    const d = cameraVolumeSignedDist(px, py, pz, obstacles[i]);
    if (d < obstacleClearance) {
      obstacleClearance = d;
      obsId = obstacles[i].id;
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
  for (let i = 1; i <= steps; i++) {
    const t = startT + ((1 - startT) * i) / steps;
    const px = ax + dx * t;
    const py = ay + dy * t;
    const pz = az + dz * t;
    for (let j = 0; j < obstacles.length; j++) {
      const vol = obstacles[j];
      if (!includeProps && !vol.isCollider) continue;
      if (cameraVolumeSignedDist(px, py, pz, vol) < r) {
        // Binary refine hit fraction between previous sample and current sample
        let lo = startT + ((1 - startT) * (i - 1)) / steps;
        let hi = t;
        for (let k = 0; k < 5; k++) {
          const mid = (lo + hi) * 0.5;
          const mx = ax + dx * mid;
          const my = ay + dy * mid;
          const mz = az + dz * mid;
          if (cameraVolumeSignedDist(mx, my, mz, vol) < r) hi = mid;
          else lo = mid;
        }
        return { hit: true, t: lo, volume: vol };
      }
    }
  }
  return { hit: false, t: 1, volume: null };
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

  for (let pass = 0; pass < 4; pass++) {
    // 1. Terrain + walkable steps 9-point footprint clearance
    const surfY = maxSupportHeightAround(px, pz, Math.max(0.36, minClear * 0.9), world);
    if (py < surfY + minClear) {
      py = surfY + minClear;
    }

    // 2. Solid colliders + substantial props clearance along exact continuous 3D SDF normal
    let moved = false;
    for (let i = 0; i < obstacles.length; i++) {
      const vol = obstacles[i];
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

  // Final guaranteed terrain/step floor
  const finalSurfY = maxSupportHeightAround(px, pz, Math.max(0.36, minClear * 0.9), world);
  if (py < finalSurfY + minClear) {
    py = finalSurfY + minClear;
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
 * Solve ideal spring-arm length & vertical lift to keep hero unobstructed and camera clear of all obstacles.
 * - Low foreground obstacles: lifts camera smoothly over them while preserving nominal distance.
 * - Tall obstacles (blob-coral, emblem-slab, cliffs, terrace walls): pulls camera in front of obstacle
 *   and adds subtle lift so hero stays cleanly visible (>= 12% screen & unoccluded).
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
  // Check two sightline rays: hero torso (0.62m) and hero head/shoulders (1.04m)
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

  // Case 1: Ray is clear, only endpoint is slightly close to a low rock or terrain -> gentle lift!
  if (!hitVol && endClear.minClearance < safeClear) {
    const neededLift = clamp(safeClear - endClear.minClearance + 0.04, 0, 1.15);
    const liftedPos = camAt(nominalDist, neededLift);
    const liftedClear = evaluateCameraClearance(liftedPos.x, liftedPos.y, liftedPos.z, world, obstacles);
    if (liftedClear.minClearance >= safeClear - 0.02) {
      return { armDist: nominalDist, extraLift: neededLift, occluded: false, hitId: endClear.source };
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

  // Case 2: Low-to-mid obstacle intersecting sightline — try lifting smoothly first (up to +1.35m)
  if (hitVol.maxY <= idealPos.y + 0.55 && hitVol.maxY <= heroPos.y + 2.6) {
    const tryLift = clamp(hitVol.maxY + safeClear - idealPos.y + 0.16, 0.25, 1.35);
    const liftedPos = camAt(nominalDist, tryLift);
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
    if (!reTorso.hit && reClear.minClearance >= safeClear) {
      return { armDist: nominalDist, extraLift: tryLift, occluded: true, hitId: hitVol.id };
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

// ── THIRD-PERSON WALKER (pure physics, no Three.js) ──────────────────────────────────

export interface WalkerInput {
  moveX: number;
  moveY: number;
  run: boolean;
  camYaw: number;
  /** Rising-edge jump request (Space or touch jump button); ignored while airborne. */
  jump?: boolean;
  /** Optional base walk speed override (m/s); defaults to OCEAN_STAR.walkSpeed. */
  baseWalkSpeed?: number;
}

export class OceanStarWalker {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed = 0;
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
  /** Smooth 0..1 sprint blend (rises on hold, decays smoothly <= 0.3s on release). */
  sprintBlend = 0;
  airTime = 0;
  lastAirTime = 0;
  jumpStartY = 0;
  jumpPeakY = 0;
  lastJumpHeight = 0;
  jumpCount = 0;
  justJumped = false;
  justLanded = false;
  /** 1..0 landing crouch cushion envelope triggered on touchdown. */
  landCrouch = 0;
  walkPhase = 0;
  steps = 0;
  zone: ZoneId = 'center-path';
  private stepAccum = 0;
  private prevJumpInput = false;

  constructor(spawn: { x: number; y: number; z: number; heading: number }) {
    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;
    this.groundY = spawn.y;
    this.heading = spawn.heading;
    this.jumpStartY = spawn.y;
    this.jumpPeakY = spawn.y;
    this.zone = zoneAt(this.x, this.z);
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
    this.sprintBlend = 0;
    this.airTime = 0;
    this.lastAirTime = 0;
    this.jumpStartY = pos.y;
    this.jumpPeakY = pos.y;
    this.lastJumpHeight = 0;
    this.jumpCount = 0;
    this.justJumped = false;
    this.justLanded = false;
    this.landCrouch = 0;
    this.walkPhase = 0;
    this.stepAccum = 0;
    this.prevJumpInput = false;
    this.zone = zoneAt(this.x, this.z);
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

  update(dt: number, input: WalkerInput, world: OceanStarWorld): void {
    const safeDt = Math.max(0, dt);
    const prevVisualY = this.y;

    // 1) Rising-edge jump takeoff (strictly grounded — zero mid-air double jump)
    this.justJumped = false;
    this.justLanded = false;
    const jumpNow = Boolean(input.jump);
    const jumpEdge = jumpNow && !this.prevJumpInput;
    this.prevJumpInput = jumpNow;

    if (jumpEdge && this.grounded) {
      const takeoffY = Math.max(this.y, supportHeightAt(this.x, this.z, world));
      this.y = takeoffY;
      this.groundY = takeoffY;
      this.grounded = false;
      this.vy = OCEAN_STAR.jumpVelocity;
      this.airTime = 0;
      this.jumpStartY = takeoffY;
      this.jumpPeakY = takeoffY;
      this.jumpCount++;
      this.justJumped = true;
      this.landCrouch = 0;
    }

    // 2) Smooth sprint blend (rises on hold, smoothly decays <= 0.3s on release)
    const mag = Math.hypot(input.moveX, input.moveY);
    const wantsRun = Boolean(input.run) && mag > 0.05;
    const sprintTau = wantsRun ? OCEAN_STAR.sprintRiseTau : OCEAN_STAR.sprintFallTau;
    const sprintAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / Math.max(1e-4, sprintTau)) : 0;
    this.sprintBlend += ((wantsRun ? 1 : 0) - this.sprintBlend) * sprintAlpha;
    if (!wantsRun && this.sprintBlend < 0.002) this.sprintBlend = 0;
    if (wantsRun && this.sprintBlend > 0.998) this.sprintBlend = 1;

    const baseWalk = input.baseWalkSpeed ?? OCEAN_STAR.walkSpeed;
    const maxSpeed = baseWalk * (1 + (OCEAN_STAR.sprintMultiplier - 1) * this.sprintBlend);

    // 3) Sub-stepped 3D capsule move-and-slide locomotion (slope normal projection + wall slide + <=0.35m auto-step)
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

      for (let s = 0; s < subSteps; s++) {
        const curSupY = supportHeightAt(px, pz, world);
        const colY = this.grounded ? Math.max(this.y, curSupY) : this.y;

        // First resolve 3D capsule against solid colliders (natural tangential wall sliding!)
        let res = resolveCollisions(px + subDx, pz + subDz, colY, OCEAN_STAR.playerRadius, world);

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
          // Walking off a steep high cliff drop (> 0.55m): transition cleanly to gravity fall
          this.grounded = false;
          this.vy = 0;
          this.airTime = 0;
          this.jumpStartY = this.y;
          this.jumpPeakY = this.y;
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
      }
    }

    // 4) Ballistic gravity integration & ground touchdown detection (allows landing on elevated 0.3–0.6m+ ledges!)
    if (!this.grounded) {
      this.airTime += safeDt;
      const prevVy = this.vy;
      const nextVy = prevVy - OCEAN_STAR.gravity * safeDt;
      this.y += 0.5 * (prevVy + nextVy) * safeDt;
      this.vy = nextVy;
      if (this.y > this.jumpPeakY) this.jumpPeakY = this.y;

      const groundY = supportHeightAt(this.x, this.z, world);
      this.groundY = groundY;
      if (this.vy <= 0 && this.y <= groundY + 1e-4) {
        this.y = groundY;
        this.vy = 0;
        this.grounded = true;
        this.justLanded = true;
        this.lastAirTime = this.airTime;
        this.lastJumpHeight = Math.max(0, this.jumpPeakY - this.jumpStartY);
        this.landCrouch = 1.0;
        this.refreshSurfaceMetrics(world);
      }
    } else if (this.landCrouch > 0) {
      this.landCrouch = Math.max(0, this.landCrouch - safeDt / OCEAN_STAR.landCrouchDuration);
    }

    this.lastStepDeltaY = this.y - prevVisualY;
    this.zone = zoneAt(this.x, this.z);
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
