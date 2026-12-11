// Playable Ocean Star · Underwater Coral Seabed (海洋星 · 海底珊瑚浅滩) scene builder & controller.
// The real spawn scene, hero, and PBR textures load before reveal.
// True noise+smoothed heightfield terrain (<=50° walkable slope, 4 height+slope blended CC0 PBR layers,
// macro variation, detail normals, organic flowing caustics & wet-edge specular), 150+ on-screen
// layout-driven instanced elements, and REF1 replica + free-play camera modes (FOV 35–40°, hero 18–25%).
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import {
  analyzeBiomeMetrics,
  analyzeGodRayLayout,
  analyzeOceanStarWalkability,
  BASELINE_FISH_COUNT,
  BIOME_IDS,
  BIOME_SPECS,
  biomeAt,
  biomeWeightsAt,
  buildCameraObstacles,
  buildVolumetricGodRayLayout,
  CAMERA_COLLISION,
  clampRgbHexSaturation,
  CORAL_PULSE_SPEC,
  countPlacementsInFrustum,
  enforceCameraClearance,
  estimateHeroScreenHeightFraction,
  evaluateAlgaeRibbonPos,
  evaluateCameraClearance,
  evaluateDistanceDesatFactor,
  evaluateFishLoopPos,
  evaluateFishScatterOffset,
  evaluateForegroundFraming,
  evaluateJellyfishPos,
  evaluateSmallFishPos,
  FISH_DEPTH_LAYERS,
  FOREGROUND_FRAME_SPECS,
  GOD_RAY_A46_SPEC,
  MATERIAL_SATURATION_CAPS,
  OCEAN_STAR,
  OCEAN_STAR_CAMERA_BASELINE,
  OCEAN_STAR_CAMERAS,
  OCEAN_STAR_COLOR_SPEC,
  OceanStarWalker,
  REQUIRED_ANCHORS,
  rgbHexToHsv,
  SANDSTONE_TERRACE_SPEC,
  sandstoneTerraceCenterU,
  sandstoneTerraceHalfWidths,
  SEABED_CURRENT_DIR,
  SEAGRASS_ZONE_IDS,
  solveCameraArmOcclusion,
  supportHeightAt,
  sweepCameraRayObstacles,
  sweepCameraTerrainCrest,
  terraceLocalToWorld,
  terrainHeightAt,
  worldTerrainHeightAt,
  WATER_DEPTH_BANDS,
  WORLD_EXPANSION_SPEC,
  type AlgaeRibbonSpec,
  type AnchorName,
  type BiomeId,
  type BiomeMetricsReport,
  type BiomeWeights,
  type CameraMode,
  type CameraObstacleVolume,
  type FishDepthLayer,
  type FishSchoolSpec,
  type ForegroundFramingReport,
  type GodRayLayoutStats,
  type VolumetricGodRayShaftSpec,
  type JellyfishSpec,
  type MaterialColorCategory,
  type OceanStarWorld,
  type Placement,
  type ProximityLandmarkSpec,
  type SmallFishShoalSpec,
  type SwimState,
  type Vec3,
  type WalkabilityReport,
  type ZoneId,
} from '../game/ocean-star.ts';
import { OCEAN_STAR_SCENES, type OceanStarSceneId } from '../game/ocean-star-scenes.ts';
import { clamp, mulberry32 } from '../game/rng.ts';
import type { OceanStarStreamConfig } from '../game/ocean-star-streaming.ts';
import { DEEP_WATER, DEEP_WATER_LIFE, DEEP_WATER_LOOK_VIEWS, deepMotePosition } from '../game/space.ts';
import type { Sfx } from '../audio/sfx.ts';
import type { Controls } from '../input/controls.ts';
import { OCEAN_STAR_PET_ASSET_COUNT, OceanStarPets } from './ocean-star-pets.ts';
import { OceanStarBattleCamera, type OceanStarBattleFrame } from './ocean-star-battle-camera.ts';
import { OceanStarBattleOcclusion, type BattleProp } from './ocean-star-battle-occlusion.ts';
import { buildDeepWaterScene, type DeepWaterScene } from './ocean-star-deep.ts';
import { OceanStarShadows } from './ocean-star-shadows.ts';
import { DEEP_WATER_LOOK, DEEP_WATER_QUALITY, deepWaterEmission, type EmissionOcclusion } from './deep-water.ts';
import type { PostProcessStatus } from './postprocess.ts';
import { OCEAN_STAR_HIGH_BASELINE, QUALITY_PRESETS, type QualityPreset, type QualityTier } from './quality.ts';
import type { HeroAnimationSnapshot, HeroSourceState, RobotView } from './robot.ts';
import { buildBladeLods, buildGeometryLods, geometryLodsReady, type GeometryLods } from './assets/ocean-star/geometryLod.ts';
import {
  AnimatedInstanceBuffer,
  FAR_SHADOW_MIN_HEIGHT_M,
  INSTANCE_PASS_LAYER,
  InstanceView,
  StaticInstanceBatch,
} from './assets/ocean-star/instanceVisibility.ts';
import { createGodRayMaterial, enhanceGlbUnderwaterLighting, WATER_REFLECTION_STRENGTH } from './assets/ocean-star/materials.ts';
import { lightDeepLandmarks } from './assets/ocean-star/deep-landmarks.ts';
import { HEIGHT_FOG_DEFAULTS } from './assets/ocean-star/fogRig.ts';
import { OCEAN_STAR_STARTUP_ASSET_COUNT as SCENE_ASSET_COUNT } from './assets/ocean-star/glb-loader.ts';
import { registerSceneStreaming } from './assets/ocean-star/scene-stream-manifest.ts';
import { OceanStarStreaming } from './assets/ocean-star/streaming.ts';
import {
  buildChunkedTerrainSystem,
  buildDefaultOceanStarLinearSeams,
  buildExpanded360Horizon,
  buildLandmarkSilhouetteGeometry,
  buildMonolithicSandstoneTerraceGeometry,
  buildRidgeBackdrop,
  createAlgaeRibbonGeometry,
  createBoulderGeometry,
  createFishSilhouetteGeometry,
  createGrassTuftGeometry,
  createJellyfishGeometry,
  createOceanStarContactShadows,
  createPebbleGeometry,
  createSeagrassBladeGeometry,
  createSmallCoralGeometry,
  createSmallFishGeometry,
  getHeightFogSnapshot,
  getOceanStarMaterials,
  initGlbLoaders,
  loadCc0ShellAsset,
  MATERIAL_CLASS_IDS,
  MATERIAL_CLASS_PRESETS,
  OCEAN_STAR_GLB_CATALOG,
  oceanStarGlbBank,
  type ChunkedTerrainStats,
  type ChunkedTerrainSystem,
  type DistantBackdropMeta,
  type ExpandedHorizonResult,
  type GlbLoadSummary,
  type HeightFogConfigSnapshot,
  type LoadedGlbAsset,
  type MaterialClassId,
  type MaterialClassPresetSpec,
  type OceanStarContactShadowResult,
  type OceanStarGlbId,
  type OceanStarMaterials,
  type RadialContactSpec,
} from './assets/ocean-star/index.ts';

export const OCEAN_STAR_STARTUP_ASSET_COUNT = SCENE_ASSET_COUNT + OCEAN_STAR_PET_ASSET_COUNT;
const SHOAL_HEMISPHERE_INTENSITY = 1.04;
const DEEP_SUN_POSITION = new THREE.Vector3(...DEEP_WATER_LIFE.sunPosition);

export interface OceanStarCameraPreset {
  name: string;
  label: string;
  pos: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
}

const REF1_CAM = OCEAN_STAR_CAMERAS.ref1Replica;

export const OCEAN_STAR_CAMERA_PRESETS: readonly OceanStarCameraPreset[] = [
  {
    name: 'ref4-hero',
    label: 'REF1 主视角全景（复刻机位）',
    pos: [REF1_CAM.pos.x, REF1_CAM.pos.y, REF1_CAM.pos.z],
    lookAt: [REF1_CAM.lookAt.x, REF1_CAM.lookAt.y, REF1_CAM.lookAt.z],
    fov: REF1_CAM.fov,
  },
  {
    name: 'ref1-replica',
    label: 'REF1 复刻机位',
    pos: [REF1_CAM.pos.x, REF1_CAM.pos.y, REF1_CAM.pos.z],
    lookAt: [REF1_CAM.lookAt.x, REF1_CAM.lookAt.y, REF1_CAM.lookAt.z],
    fov: REF1_CAM.fov,
  },
  {
    name: 'emblem-closeup',
    label: '叶纹石碑与气孔青岩',
    pos: [-0.8, 2.1, 9.2],
    lookAt: [-6.4, 2.0, 2.5],
    fov: 40,
  },
  {
    name: 'terrace-cave',
    label: '层叠砂岩与水晶洞口',
    pos: [1.2, 2.6, 4.4],
    lookAt: [9.5, 1.9, -5.5],
    fov: 42,
  },
  {
    name: 'water-lookup',
    label: '水下仰望水面穹顶与 Snell 窗',
    pos: [0.2, 1.6, 5.2],
    lookAt: [-0.8, 16.5, 1.5],
    fov: 74,
  },
  {
    name: 'overview',
    label: '浅滩高空俯瞰',
    pos: [0.0, 16.0, 17.0],
    lookAt: [0.0, 1.0, -4.0],
    fov: 54,
  },
  ...BIOME_IDS.map((id) => {
    const cam = BIOME_SPECS[id].camera;
    return {
      name: cam.name,
      label: cam.label,
      pos: [cam.pos.x, cam.pos.y, cam.pos.z] as [number, number, number],
      lookAt: [cam.lookAt.x, cam.lookAt.y, cam.lookAt.z] as [number, number, number],
      fov: cam.fov,
    };
  }),
];

interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
  sx: number;
  sy: number;
  sz: number;
  rotX?: number;
  rotZ?: number;
}

interface ProximityLodEntry {
  spec: ProximityLandmarkSpec;
  nearGroup: THREE.Group;
  farMesh: THREE.Mesh;
  mode: 'near-real' | 'far-silhouette';
  lastDistM: number;
}

function buildInstancedFromTransforms(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: InstanceTransform[],
  opts: { castShadow?: boolean; receiveShadow?: boolean } = {},
): THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material> {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  mesh.name = name;
  mesh.castShadow = Boolean(opts.castShadow);
  mesh.receiveShadow = Boolean(opts.receiveShadow);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const t = items[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(t.rotX ?? 0, t.rotY, t.rotZ ?? 0);
    dummy.scale.set(t.sx, t.sy, t.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function makeGlbMesh(
  asset: LoadedGlbAsset,
  opts: {
    name?: string;
    pos?: [number, number, number];
    rot?: [number, number, number];
    scale?: number | [number, number, number];
    castShadow?: boolean;
    receiveShadow?: boolean;
  } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(asset.geometry, asset.material);
  if (opts.name) mesh.name = opts.name;
  if (opts.pos) mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
  if (opts.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
  if (typeof opts.scale === 'number') {
    mesh.scale.setScalar(opts.scale);
  } else if (opts.scale) {
    mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  }
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  return mesh;
}

/** Suspended underwater marine snow / plankton motes drifting across the expanded 86m water volume (§7). */
function buildMarineParticulates(count: number, deep = false): { points: THREE.Points; count: number } {
  const rng = mulberry32(8842);
  const positions = new Float32Array(count * 3);
  const coreCount = Math.min(count, 180);
  for (let i = 0; i < count; i++) {
    if (deep) {
      const { x, y, z } = deepMotePosition(i, rng);
      positions.set([x, y, z], i * 3);
    } else if (i < coreCount) {
      positions[i * 3] = (rng() - 0.5) * 32;
      positions[i * 3 + 1] = 0.4 + rng() * 11.2;
      positions[i * 3 + 2] = -17 + rng() * 28;
    } else {
      const ang = rng() * Math.PI * 2;
      const rad = 14 + rng() * 34;
      positions[i * 3] = Math.sin(ang) * rad;
      positions[i * 3 + 1] = 0.6 + rng() * 13.0;
      positions[i * 3 + 2] = 6.0 + Math.cos(ang) * rad;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, 'rgba(216, 250, 255, 0.94)');
  g.addColorStop(0.5, 'rgba(130, 226, 255, 0.45)');
  g.addColorStop(1, 'rgba(110, 210, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(c);

  const mat = new THREE.PointsMaterial({
    color: 0xcce0e8,
    map,
    size: deep ? DEEP_WATER_LOOK.moteSize : 0.14,
    transparent: true,
    opacity: deep ? 0.60 : 0.44,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'underwater-marine-motes';
  return { points, count };
}

interface BubbleVentSpec {
  biome: BiomeId;
  x: number;
  z: number;
  ventY: number;
  spanY: number;
  count: number;
  kind: 'sand' | 'crevice';
  rippleRadius: number;
  ripplePeriodSec: number;
}

interface BubbleItem {
  biome: BiomeId;
  ventIndex: number;
  ventX: number;
  ventZ: number;
  mouthJitterX: number;
  mouthJitterZ: number;
  minY: number;
  spanY: number;
  tier: 0 | 1 | 2;
  speed: number;
  phase: number;
  swayPhase: number;
  swayFreq: number;
  swayAmp: number;
  radius: number;
  oblateY: number;
  wobbleAmp: number;
  deformAmp: number;
  seed: number;
}

interface BubbleGroupRuntime {
  instances: AnimatedInstanceBuffer;
  items: BubbleItem[];
  bounds: THREE.Box3;
}

interface BubbleSandPuffItem {
  ventX: number;
  ventY: number;
  ventZ: number;
  kind: 'sand' | 'crevice';
  phase: number;
  speed: number;
  driftAngle: number;
  driftRadius: number;
  riseHeight: number;
  size: number;
  seed: number;
}

export interface BubblePixelMetrics {
  coveredPixels: number;
  alphaMedian: number;
  alphaCenterMean: number;
  alphaRimMean: number;
  alphaMax: number;
  centerLuma: number;
  rimLuma: number;
  centerEffectiveLuma: number;
  rimEffectiveLuma: number;
  specMaxLuma: number;
  specBrightFraction: number;
}

export interface BubbleRuntimeReport {
  count: number;
  ventCount: number;
  rippleCount: number;
  sandPuffCount: number;
  tierCounts: [number, number, number];
  sizeTierCount: number;
  minRadius: number;
  maxRadius: number;
  minAdjacentRisePhaseDelta: number;
  minAdjacentSwayPhaseDelta: number;
  allAdjacentPhasesDistinct: boolean;
  deformRatioMin: number;
  deformRatioMax: number;
  material: {
    blending: string;
    centerAlpha: number;
    hasSpecularPinpoint: boolean;
    hasRefractionReflection: boolean;
    hasCapillaryDeformation: boolean;
  };
}

/**
 * Rising underwater bubble trains emerging from reef crevices & seabed sand vents (A29 + MAP-PLAN §4):
 * - Driven by `world.ecology.bubbleSources` across all 4 biomes + 3 midground core vents
 * - 3 non-overlapping size tiers (small ~60% > medium ~28% > large ~12%)
 * - Buoyancy-correlated rise speeds, staggered per-bubble rise & sway phases
 * - Non-spherical oblate deformation + capillary wobble + helical/zigzag rising sway
 * - Grouped into per-biome InstancedMeshes + ground-conforming expanding vent ripples & rising sand-dust silt puffs
 */
function buildBubbleStreams(
  mats: OceanStarMaterials,
  world: OceanStarWorld,
  deep = false,
): {
  group: THREE.Group;
  groups: BubbleGroupRuntime[];
  items: BubbleItem[];
  vents: BubbleVentSpec[];
  ripples: StaticInstanceBatch;
  rippleCount: number;
  sandDust: AnimatedInstanceBuffer;
  sandPuffs: BubbleSandPuffItem[];
  totalBubbles: number;
} {
  const rng = mulberry32(4419);
  const group = new THREE.Group();
  group.name = 'underwater-bubble-streams';

  // Anchor all world.ecology.bubbleSources (core/north/east/south + 360° outer lagoon) + 3 midground A29 vents
  const vents: BubbleVentSpec[] = [];
  for (const src of world.ecology.bubbleSources) {
    const floorY = worldTerrainHeightAt(src.x, src.z, world);
    const isCrevice = src.anchorType === 'reef-crevice';
    const ventY = isCrevice ? Math.max(floorY + 0.08, Math.min(src.y, floorY + 0.55)) : floorY + 0.03;
    vents.push({
      biome: src.biome,
      x: src.x,
      z: src.z,
      ventY,
      spanY: src.spanY,
      count: src.count,
      kind: isCrevice ? 'crevice' : 'sand',
      rippleRadius: src.rippleRadius,
      ripplePeriodSec: src.ripplePeriodSec,
    });
  }

  const extraVents: Array<{ x: number; z: number; spanY: number; count: number; kind: 'sand' | 'crevice' }> = [
    // Left-mid sand/coral crevice (clearly visible in both portrait & landscape!)
    { x: -2.15, z: -2.6, spanY: 10.6, count: 14, kind: 'sand' },
    // Right-mid sand/coral crevice (clearly visible in both portrait & landscape!)
    { x: 2.35, z: -4.0, spanY: 11.2, count: 14, kind: 'sand' },
    // Orange-coral reef base crevice (central midground train in both portrait & landscape!)
    { x: -0.35, z: -10.4, spanY: 12.4, count: 14, kind: 'crevice' },
  ];
  for (const ev of deep ? [] : extraVents) {
    const floorY = terrainHeightAt(ev.x, ev.z);
    vents.push({
      biome: biomeAt(ev.x, ev.z),
      x: ev.x,
      z: ev.z,
      ventY: floorY + (ev.kind === 'crevice' ? 0.08 : 0.03),
      spanY: ev.spanY,
      count: ev.count,
      kind: ev.kind,
      rippleRadius: ev.kind === 'crevice' ? 0.66 : 0.58,
      ripplePeriodSec: 2.2,
    });
  }

  const items: BubbleItem[] = [];
  const GOLDEN_ANGLE = 2.399963229728653;

  for (let vIdx = 0; vIdx < vents.length; vIdx++) {
    const vent = vents[vIdx];
    const n = vent.count;
    // Build exact per-vent tier pool: ~60% small (tier 0), ~28% medium (tier 1), ~12% large (tier 2)
    const largeCount = Math.max(1, Math.round(n * 0.12));
    const medCount = Math.max(2, Math.round(n * 0.28));
    const smallCount = Math.max(3, n - largeCount - medCount);
    const tierPool: Array<0 | 1 | 2> = [];
    for (let k = 0; k < smallCount; k++) tierPool.push(0);
    for (let k = 0; k < medCount; k++) tierPool.push(1);
    for (let k = 0; k < largeCount; k++) tierPool.push(2);
    // Deterministic Fisher-Yates shuffle so bubble sizes interleave naturally in each rising train
    for (let k = tierPool.length - 1; k > 0; k--) {
      const swapIdx = Math.floor(rng() * (k + 1));
      const tmp = tierPool[k];
      tierPool[k] = tierPool[swapIdx];
      tierPool[swapIdx] = tmp;
    }

    let prevPhase = -1;
    let prevSwayPhase = -1;
    for (let i = 0; i < n; i++) {
      const tier = tierPool[i];
      // Strictly separated size tiers (small < medium < large), clear & graceful at mobile & desktop viewports
      const radius =
        tier === 0
          ? 0.042 + rng() * 0.026
          : tier === 1
            ? 0.090 + rng() * 0.040
            : 0.162 + rng() * 0.048;

      // Buoyancy: larger bubbles ascend faster and flatten more under hydrostatic drag
      const speed =
        tier === 0
          ? 0.58 + rng() * 0.26
          : tier === 1
            ? 0.86 + rng() * 0.30
            : 1.18 + rng() * 0.30;

      const oblateY =
        tier === 0
          ? 0.91 + rng() * 0.05
          : tier === 1
            ? 0.84 + rng() * 0.06
            : 0.76 + rng() * 0.07;

      const deformAmp =
        tier === 0
          ? 0.026 + rng() * 0.016
          : tier === 1
            ? 0.046 + rng() * 0.022
            : 0.070 + rng() * 0.025;

      const wobbleAmp =
        tier === 0
          ? 0.042 + rng() * 0.022
          : tier === 1
            ? 0.062 + rng() * 0.026
            : 0.082 + rng() * 0.028;

      // Guaranteed distinct staggered rising phase & out-of-phase lateral sway between adjacent bubbles
      const baseSlot = (i + 0.15 + rng() * 0.55) / n;
      let phase = (baseSlot + vIdx * 0.137) % 1;
      if (prevPhase >= 0 && Math.abs(phase - prevPhase) < 0.03) {
        phase = (phase + 0.065) % 1;
      }
      prevPhase = phase;

      let swayPhase = (i * GOLDEN_ANGLE + vIdx * 1.17 + rng() * 0.55) % (Math.PI * 2);
      if (prevSwayPhase >= 0) {
        const diff = Math.abs(Math.atan2(Math.sin(swayPhase - prevSwayPhase), Math.cos(swayPhase - prevSwayPhase)));
        if (diff < 0.45) swayPhase = (swayPhase + 1.2) % (Math.PI * 2);
      }
      prevSwayPhase = swayPhase;

      const swayFreq = tier === 0 ? 2.15 + rng() * 0.80 : tier === 1 ? 1.80 + rng() * 0.65 : 1.48 + rng() * 0.48;
      const swayAmp = tier === 0 ? 0.15 + rng() * 0.14 : tier === 1 ? 0.20 + rng() * 0.16 : 0.24 + rng() * 0.16;

      items.push({
        biome: vent.biome,
        ventIndex: vIdx,
        ventX: vent.x,
        ventZ: vent.z,
        mouthJitterX: (rng() - 0.5) * 0.20,
        mouthJitterZ: (rng() - 0.5) * 0.20,
        minY: vent.ventY,
        spanY: vent.spanY,
        tier,
        speed: deep ? speed * DEEP_WATER_LOOK.bubbleRiseScale : speed,
        phase,
        swayPhase,
        swayFreq,
        swayAmp,
        radius: deep ? radius * 1.14 : radius,
        oblateY,
        wobbleAmp,
        deformAmp,
        seed: rng() * Math.PI * 2,
      });
    }
  }

  // Smooth high-segment sphere (18x14 = 504 tris) grouped per-biome with per-instance `aBubbleParams`
  const groups: BubbleGroupRuntime[] = [];
  for (const biome of BIOME_IDS) {
    const groupItems = items.filter((it) => it.biome === biome);
    if (!groupItems.length) continue;
    const geo = new THREE.SphereGeometry(1, 16, 12);
    geo.setAttribute('aBubbleParams', new THREE.InstancedBufferAttribute(new Float32Array(groupItems.length * 4), 4));

    const mesh = new THREE.InstancedMesh(geo, mats.bubble, groupItems.length);
    mesh.name = `underwater-bubbles-${biome}`;
    mesh.renderOrder = 4;
    group.add(mesh);
    const bounds = new THREE.Box3();
    const min = new THREE.Vector3();
    const max = new THREE.Vector3();
    for (const item of groupItems) {
      const radius = item.radius * 1.8;
      const drift = radius + item.swayAmp * 1.32;
      min.set(item.ventX + Math.min(item.mouthJitterX, 0) - drift, item.minY - radius,
        item.ventZ + Math.min(item.mouthJitterZ, 0) - drift);
      max.set(item.ventX + Math.max(item.mouthJitterX, 0) + drift, item.minY + item.spanY + radius,
        item.ventZ + Math.max(item.mouthJitterZ, 0) + drift);
      bounds.expandByPoint(min).expandByPoint(max);
    }
    groups.push({ instances: new AnimatedInstanceBuffer(mesh, 'main', 'aBubbleParams'), items: groupItems, bounds });
  }

  // ── Emission Point Concentric Ripples (2 staggered rings per vent, terrain-normal aligned) ──
  const rippleCount = vents.length * 2;
  const rippleGeo = new THREE.PlaneGeometry(1, 1);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleParams = new Float32Array(rippleCount * 4);
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, mats.bubbleRipple, rippleCount);
  rippleMesh.name = 'underwater-bubble-ripples';
  rippleMesh.renderOrder = 3;

  const dummy = new THREE.Object3D();
  const upVec = new THREE.Vector3(0, 1, 0);
  const surfNorm = new THREE.Vector3();
  const qAlign = new THREE.Quaternion();
  const qSpin = new THREE.Quaternion();

  for (let vIdx = 0; vIdx < vents.length; vIdx++) {
    const v = vents[vIdx];
    const hL = terrainHeightAt(v.x - 0.25, v.z);
    const hR = terrainHeightAt(v.x + 0.25, v.z);
    const hD = terrainHeightAt(v.x, v.z - 0.25);
    const hU = terrainHeightAt(v.x, v.z + 0.25);
    surfNorm.set(hL - hR, 0.5, hD - hU).normalize();
    qAlign.setFromUnitVectors(upVec, surfNorm);

    for (let k = 0; k < 2; k++) {
      const rIdx = vIdx * 2 + k;
      const scale = v.rippleRadius * (k === 0 ? 1.0 : 1.38);
      dummy.position.set(v.x, v.ventY + 0.015 + k * 0.004, v.z);
      qSpin.setFromAxisAngle(upVec, rng() * Math.PI * 2);
      dummy.quaternion.copy(qAlign).multiply(qSpin);
      dummy.scale.set(scale, 1, scale);
      dummy.updateMatrix();
      rippleMesh.setMatrixAt(rIdx, dummy.matrix);

      rippleParams[rIdx * 4] = (vIdx * 0.29 + k * 0.51 + rng() * 0.15) % 1;
      rippleParams[rIdx * 4 + 1] = 1.0 / Math.max(0.8, v.ripplePeriodSec) + rng() * 0.20;
      rippleParams[rIdx * 4 + 2] = k === 0 ? 0.85 : 0.55;
      rippleParams[rIdx * 4 + 3] = v.kind === 'crevice' ? 1.0 : 0.0;
    }
  }
  const rippleAttr = new THREE.InstancedBufferAttribute(rippleParams, 4);
  rippleAttr.setUsage(THREE.DynamicDrawUsage);
  rippleGeo.setAttribute('aRippleParams', rippleAttr);
  group.add(rippleMesh);
  const ripples = new StaticInstanceBatch(rippleMesh, group, { mainOnly: true, params: rippleAttr });

  // ── Emission Point Sand-Dust / Silt Disturbance Motes (5 subtle puffs per vent) ──
  const sandPuffs: BubbleSandPuffItem[] = [];
  for (let vIdx = 0; vIdx < vents.length; vIdx++) {
    const v = vents[vIdx];
    for (let k = 0; k < 5; k++) {
      sandPuffs.push({
        ventX: v.x,
        ventY: v.ventY,
        ventZ: v.z,
        kind: v.kind,
        phase: (k / 5 + vIdx * 0.19 + rng() * 0.12) % 1,
        speed: 0.34 + rng() * 0.24,
        driftAngle: k * GOLDEN_ANGLE + rng() * 0.7,
        driftRadius: 0.12 + rng() * 0.24,
        riseHeight: 0.28 + rng() * 0.30,
        size: 0.14 + rng() * 0.16,
        seed: rng(),
      });
    }
  }
  const dustGeo = new THREE.PlaneGeometry(1, 1);
  dustGeo.setAttribute('aDustParams', new THREE.InstancedBufferAttribute(new Float32Array(sandPuffs.length * 4), 4));

  const sandDustMesh = new THREE.InstancedMesh(dustGeo, mats.bubbleSandDust, sandPuffs.length);
  sandDustMesh.name = 'underwater-bubble-sand-puffs';
  sandDustMesh.renderOrder = 3;
  group.add(sandDustMesh);

  return {
    group,
    groups,
    items,
    vents,
    ripples,
    rippleCount,
    sandDust: new AnimatedInstanceBuffer(sandDustMesh, 'main', 'aDustParams'),
    sandPuffs,
    totalBubbles: items.length,
  };
}

interface FishInstanceRuntime {
  indexInSchool: number;
  scale: number;
  phase: number;
  swimFreq: number;
  tintMix: number;
  scatterX: number;
  scatterY: number;
  scatterZ: number;
  lastX: number;
  lastZ: number;
  scattered: boolean;
}

interface FishSchoolRuntime {
  spec: FishSchoolSpec;
  instances: FishPassBuffers;
  fish: FishInstanceRuntime[];
}

interface FishPassBuffers {
  main: AnimatedInstanceBuffer;
  reflection: AnimatedInstanceBuffer;
}

function buildFishPassBuffers(
  mesh: THREE.InstancedMesh,
  parent: THREE.Group,
  attribute: string,
): FishPassBuffers {
  const reflection = new THREE.InstancedMesh(mesh.geometry.clone(), mesh.material, mesh.count);
  reflection.name = `${mesh.name}-reflection`;
  reflection.renderOrder = mesh.renderOrder;
  parent.add(mesh, reflection);
  return {
    main: new AnimatedInstanceBuffer(mesh, 'main', attribute),
    reflection: new AnimatedInstanceBuffer(reflection, 'reflection', attribute),
  };
}

interface SmallFishInstanceRuntime {
  shoal: SmallFishShoalSpec;
  indexInShoal: number;
  scale: number;
  lastX: number;
  lastZ: number;
}

/**
 * Depth-Layered Closed-Loop Fish Schools (6 InstancedMesh groups across 3 depth layers: shallow / mid / deep,
 * total >= 2x baseline fish count, MAP-PLAN §4 + A38 ④) with vertex-shader swim undulation & player-approach scatter.
 */
function buildFishSchools(
  mats: OceanStarMaterials,
  world: OceanStarWorld,
): {
  group: THREE.Group;
  schools: FishSchoolRuntime[];
  totalFish: number;
  countByLayer: Record<FishDepthLayer, number>;
} {
  const rng = mulberry32(7331);
  const group = new THREE.Group();
  group.name = 'underwater-fish-schools';
  const baseGeo = createFishSilhouetteGeometry();
  const schools: FishSchoolRuntime[] = [];
  let totalFish = 0;
  const countByLayer: Record<FishDepthLayer, number> = { shallow: 0, mid: 0, deep: 0 };

  const matByLayer: Record<FishDepthLayer, THREE.ShaderMaterial> = {
    shallow: mats.fishShallow,
    mid: mats.fishMid,
    deep: mats.fishDeep,
  };
  const layerIdMap: Record<FishDepthLayer, number> = { shallow: 0, mid: 1, deep: 2 };

  for (const spec of world.ecology.fishSchools) {
    const fish: FishInstanceRuntime[] = [];
    const params = new Float32Array(spec.count * 4);
    for (let i = 0; i < spec.count; i++) {
      const p0 = evaluateFishLoopPos(spec, i, 0);
      const sc = spec.scaleRange[0] + rng() * (spec.scaleRange[1] - spec.scaleRange[0]);
      const phase = spec.phaseOffset + i * 1.17 + rng() * 0.45;
      const swimFreq = 3.6 + rng() * 1.6;
      const tintMix = rng();
      fish.push({
        indexInSchool: i,
        scale: sc,
        phase,
        swimFreq,
        tintMix,
        scatterX: 0,
        scatterY: 0,
        scatterZ: 0,
        lastX: p0.x,
        lastZ: p0.z,
        scattered: false,
      });
      params[i * 4] = phase;
      params[i * 4 + 1] = swimFreq;
      params[i * 4 + 2] = tintMix;
      params[i * 4 + 3] = layerIdMap[spec.depthLayer];
    }
    const geo = baseGeo.clone();
    geo.setAttribute('aFishParams', new THREE.InstancedBufferAttribute(params, 4));
    const mesh = new THREE.InstancedMesh(geo, matByLayer[spec.depthLayer], fish.length);
    mesh.name = `underwater-fish-school-${spec.id}`;
    mesh.renderOrder = 2;
    const instances = buildFishPassBuffers(mesh, group, 'aFishParams');
    schools.push({ spec, instances, fish });
    totalFish += fish.length;
    countByLayer[spec.depthLayer] += fish.length;
  }
  baseGeo.dispose();

  return { group, schools, totalFish, countByLayer };
}

/** Single InstancedMesh for all 100 schooling small fish / reef fry (A38 ④). */
function buildSmallFishShoals(
  mats: OceanStarMaterials,
  world: OceanStarWorld,
): { mesh: THREE.InstancedMesh; items: SmallFishInstanceRuntime[]; totalCount: number } {
  const rng = mulberry32(8191);
  const items: SmallFishInstanceRuntime[] = [];
  for (const shoal of world.ecology.smallFishShoals) {
    for (let i = 0; i < shoal.count; i++) {
      const p0 = evaluateSmallFishPos(shoal, i, 0);
      const sc = shoal.scaleRange[0] + rng() * (shoal.scaleRange[1] - shoal.scaleRange[0]);
      items.push({ shoal, indexInShoal: i, scale: sc, lastX: p0.x, lastZ: p0.z });
    }
  }
  const geo = createSmallFishGeometry();
  const params = new Float32Array(items.length * 4);
  for (let i = 0; i < items.length; i++) {
    params[i * 4] = items[i].shoal.phaseOffset + i * 0.73 + rng() * 0.5;
    params[i * 4 + 1] = 8.5 + rng() * 4.0;
    params[i * 4 + 2] = rng();
    params[i * 4 + 3] = items[i].scale;
  }
  geo.setAttribute('aFryParams', new THREE.InstancedBufferAttribute(params, 4));
  const mesh = new THREE.InstancedMesh(geo, mats.smallFish, items.length);
  mesh.name = 'underwater-small-fish-shoals';
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return { mesh, items, totalCount: items.length };
}

/** Single InstancedMesh for 18 translucent pulsing drifting jellyfish (A38 ④). */
function buildJellyfishGroup(
  mats: OceanStarMaterials,
  world: OceanStarWorld,
): { mesh: THREE.InstancedMesh; specs: JellyfishSpec[] } {
  const specs = world.ecology.jellyfish;
  const geo = createJellyfishGeometry();
  const params = new Float32Array(specs.length * 4);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    params[i * 4] = s.phase;
    params[i * 4 + 1] = s.pulseFreq;
    params[i * 4 + 2] = s.tintMix;
    params[i * 4 + 3] = s.scale;
  }
  geo.setAttribute('aJellyParams', new THREE.InstancedBufferAttribute(params, 4));
  const mesh = new THREE.InstancedMesh(geo, mats.jellyfish, specs.length);
  mesh.name = 'underwater-jellyfish-instanced';
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  return { mesh, specs };
}

/** Single InstancedMesh for 44 suspended undulating algae ribbons (A38 ④). */
function buildAlgaeRibbonsGroup(
  mats: OceanStarMaterials,
  world: OceanStarWorld,
): { mesh: THREE.InstancedMesh; specs: AlgaeRibbonSpec[] } {
  const specs = world.ecology.algaeRibbons;
  const geo = createAlgaeRibbonGeometry();
  const params = new Float32Array(specs.length * 4);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    params[i * 4] = s.phase;
    params[i * 4 + 1] = s.waveFreq;
    params[i * 4 + 2] = s.tintMix;
    params[i * 4 + 3] = s.length;
  }
  geo.setAttribute('aRibbonParams', new THREE.InstancedBufferAttribute(params, 4));
  const mesh = new THREE.InstancedMesh(geo, mats.algaeRibbon, specs.length);
  mesh.name = 'underwater-algae-ribbons-instanced';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return { mesh, specs };
}

interface GodRaySpec {
  pos: [number, number, number];
  topScale: number;
  height: number;
  rotZ: number;
  rotX: number;
  phase: number;
  depthWeight: number;
  swayAmp: number;
  brightness: number;
}

function sunShaftTilt(mats: OceanStarMaterials): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), mats.shared.uSunDirWorld.value);
}

/**
 * A46 Organic Multi-Layer Volumetric Underwater God Rays (32 clustered shafts + sparse shaft-interior dust motes):
 * Driven 1:1 by deterministic seeded `buildVolumetricGodRayLayout(GOD_RAY_A46_SPEC.seed)`:
 * - 12 core shafts grouped into 3 non-uniform sunbreak clusters across 3 depth layers (near/mid/far)
 * - Diameter variation 0.40x..1.80x (no two within 5%, normalized variance >= 0.25), tilt ±8°,
 *   independent length/startY/intensity/colorTemp/0.2-0.5Hz flicker, warm-core (#ffe0b0) -> cool-edge (#9fd8ff)
 * - 20 clustered 360° mid/far horizon shafts + 196 sparse glittering sunlit dust motes inside the core beams.
 */
function buildVolumetricGodRays(mats: OceanStarMaterials, deep = false): {
  mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  dustPoints: THREE.Points;
  totalCount: number;
  stats: GodRayLayoutStats;
} {
  const layout = deep ? buildDeepShaftLayout() : buildVolumetricGodRayLayout(GOD_RAY_A46_SPEC.seed);
  const specs = layout.shafts;

  // Back faces bound the view ray. The shader integrates the beam inside this volume.
  const geo = new THREE.BoxGeometry(2.5, 1, 2.5);
  const shaftParams = new Float32Array(specs.length * 4);
  const shaftStyle = new Float32Array(specs.length * 4);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    shaftParams[i * 4] = s.phase;
    shaftParams[i * 4 + 1] = s.depthWeight;
    shaftParams[i * 4 + 2] = s.swayAmp;
    shaftParams[i * 4 + 3] = s.intensity;

    const layerId = s.depthLayer === 'near' ? 0.0 : s.depthLayer === 'mid' ? 1.0 : 2.0;
    shaftStyle[i * 4] = s.flickerFreqHz;
    shaftStyle[i * 4 + 1] = s.colorTemp;
    shaftStyle[i * 4 + 2] = s.edgeSoftness;
    shaftStyle[i * 4 + 3] = layerId + (s.scope === 'core' ? 0 : 3);
  }
  geo.setAttribute('aShaftParams', new THREE.InstancedBufferAttribute(shaftParams, 4));
  geo.setAttribute('aShaftStyle', new THREE.InstancedBufferAttribute(shaftStyle, 4));

  const material = deep ? createGodRayMaterial(mats.shared, true) : mats.godRay;
  const mesh = new THREE.InstancedMesh(geo, material, specs.length);
  mesh.name = deep ? 'deep-volumetric-god-rays' : 'volumetric-god-rays';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  // Layer 2: rendered in dedicated VolumetricGodRayPass with scene DepthTexture + Sun ShadowMap (#05/A46)
  mesh.layers.set(2);

  const dummy = new THREE.Object3D();
  const sunTilt = deep
    ? new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), DEEP_SUN_POSITION.clone().normalize())
    : sunShaftTilt(mats);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    dummy.position.set(s.pos[0], s.pos[1], s.pos[2]);
    dummy.rotation.set(s.rotX, 0, s.rotZ);
    dummy.quaternion.premultiply(sunTilt);
    dummy.scale.set(s.diameterScale * 1.9, s.height, s.diameterScale * 1.9);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  // Sparse glittering sunlit dust motes suspended inside the core light-shaft volumes (A46)
  const motes = layout.dustMotes;
  const motePos = new Float32Array(motes.length * 3);
  const moteSizes = new Float32Array(motes.length);
  const moteAnim = new Float32Array(motes.length * 3);
  const pos = new THREE.Vector3();
  for (let i = 0; i < motes.length; i++) {
    const m = motes[i];
    const [x, y, z] = specs[m.shaftId].pos;
    pos.set(m.x - x, m.y - y, m.z - z).applyQuaternion(sunTilt);
    motePos[i * 3] = x + pos.x;
    motePos[i * 3 + 1] = y + pos.y;
    motePos[i * 3 + 2] = z + pos.z;
    moteSizes[i] = m.size;
    moteAnim[i * 3] = m.phase;
    moteAnim[i * 3 + 1] = m.twinkleHz;
    moteAnim[i * 3 + 2] = m.warmth;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(moteSizes, 1));
  dustGeo.setAttribute('aMoteAnim', new THREE.BufferAttribute(moteAnim, 3));
  const dustPoints = new THREE.Points(dustGeo, mats.godRayDust);
  dustPoints.name = 'god-ray-dust-motes';
  dustPoints.renderOrder = 4;
  dustPoints.frustumCulled = false;
  dustPoints.layers.set(2);

  return { mesh, dustPoints, totalCount: specs.length, stats: layout.stats };
}

function buildDeepShaftLayout(): ReturnType<typeof buildVolumetricGodRayLayout> {
  const top = OCEAN_STAR.waterSurfaceY;
  const shafts = DEEP_WATER_LIFE.shafts.map(({ x, z, bottom, radius, tilt, strength }, i): VolumetricGodRayShaftSpec => ({
    id: i, scope: 'core', clusterId: i, depthLayer: 'mid', pos: [x, (top + bottom) * 0.5, z],
    diameterScale: radius, height: top - bottom, startY: top,
    tiltDeg: THREE.MathUtils.radToDeg(tilt), rotZ: -tilt * 0.51, rotX: tilt,
    phase: 0.81 + i * 1.33, flickerFreqHz: 0.22 + i * 0.03, depthWeight: 0.97,
    swayAmp: 0.12, intensity: strength, colorTemp: -0.85, edgeSoftness: 0.27,
  }));
  return { shafts, dustMotes: [], stats: analyzeGodRayLayout(shafts, 0) };
}

/**
 * 3 towering volumetric god-ray pillars plunging into the dark East Abyssal Cliff/Trench (MAP-PLAN §1: 体积光大).
 * Kept in its own InstancedMesh (1 draw call) whose opacity ramps strongly inside East Cliff without perturbing REF1 framing.
 */
function buildEastCliffGodRays(mats: OceanStarMaterials): { mesh: THREE.InstancedMesh; mat: THREE.ShaderMaterial } {
  const mat = mats.godRay.clone();
  mat.uniforms.uTime = mats.shared.uTime;
  mat.uniforms.uWaterSurfaceY = mats.shared.uWaterSurfaceY;
  mat.uniforms.uSunDirWorld = mats.shared.uSunDirWorld;
  mat.uniforms.uSceneDepth = mats.shared.uSceneDepth;
  mat.uniforms.uUseSceneDepth = mats.shared.uUseSceneDepth;
  mat.uniforms.uResolution = mats.shared.uResolution;
  mat.uniforms.uCameraNear = mats.shared.uCameraNear;
  mat.uniforms.uCameraFar = mats.shared.uCameraFar;
  mat.uniforms.uSunShadowMap = mats.shared.uSunShadowMap;
  mat.uniforms.uSunShadowMatrix = mats.shared.uSunShadowMatrix;
  mat.uniforms.uFarSunShadowMatrix = mats.shared.uFarSunShadowMatrix;
  mat.uniforms.uHasShadowMap = mats.shared.uHasShadowMap;
  mat.uniforms.uBiomeLightMul = mats.shared.uBiomeLightMul;
  mat.uniforms.uBiomeGodRayMul = { value: 1.0 };
  mat.uniforms.uColorDeep = { value: new THREE.Color(0x6e92b4) };
  mat.uniforms.uColorSurface = { value: new THREE.Color(0xc4d8e8) };
  mat.uniforms.uColorCore = { value: new THREE.Color(0xffe0b0) };
  mat.uniforms.uColorEdge = { value: new THREE.Color(0x9fd8ff) };
  mat.uniforms.uOpacity = { value: 0.05 };

  const specs: Array<GodRaySpec & { flickerHz: number; colorTemp: number; edgeSoft: number }> = [
    { pos: [7.4, 9.2, -1.6], topScale: 1.35, height: 19.6, rotZ: 0.14, rotX: 0.05, phase: 0.8, depthWeight: 1.15, swayAmp: 0.26, brightness: 1.25, flickerHz: 0.27, colorTemp: 0.2, edgeSoft: 0.30 },
    { pos: [9.6, 9.5, 0.9], topScale: 2.05, height: 21.0, rotZ: 0.22, rotX: -0.05, phase: 2.4, depthWeight: 1.28, swayAmp: 0.30, brightness: 1.05, flickerHz: 0.36, colorTemp: -0.35, edgeSoft: 0.42 },
    { pos: [6.7, 8.9, 2.3], topScale: 0.92, height: 18.6, rotZ: 0.09, rotX: 0.04, phase: 4.1, depthWeight: 1.04, swayAmp: 0.22, brightness: 1.42, flickerHz: 0.44, colorTemp: 0.55, edgeSoft: 0.26 },
  ];

  const geo = new THREE.BoxGeometry(2.5, 1, 2.5);
  const shaftParams = new Float32Array(specs.length * 4);
  const shaftStyle = new Float32Array(specs.length * 4);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    shaftParams[i * 4] = s.phase;
    shaftParams[i * 4 + 1] = s.depthWeight;
    shaftParams[i * 4 + 2] = s.swayAmp;
    shaftParams[i * 4 + 3] = s.brightness;
    shaftStyle[i * 4] = s.flickerHz;
    shaftStyle[i * 4 + 1] = s.colorTemp;
    shaftStyle[i * 4 + 2] = s.edgeSoft;
    shaftStyle[i * 4 + 3] = i === 1 ? 0 : i === 2 ? 2 : 1;
  }
  geo.setAttribute('aShaftParams', new THREE.InstancedBufferAttribute(shaftParams, 4));
  geo.setAttribute('aShaftStyle', new THREE.InstancedBufferAttribute(shaftStyle, 4));

  const mesh = new THREE.InstancedMesh(geo, mat, specs.length);
  mesh.name = 'east-cliff-volumetric-god-rays';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.layers.set(2);

  const dummy = new THREE.Object3D();
  const sunTilt = sunShaftTilt(mats);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    dummy.position.set(s.pos[0], s.pos[1], s.pos[2]);
    dummy.rotation.set(s.rotX, 0, s.rotZ);
    dummy.quaternion.premultiply(sunTilt);
    dummy.scale.set(s.topScale * 1.9, s.height, s.topScale * 1.9);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return { mesh, mat };
}

/** Underwater PMREM environment map (luminous warm golden Snell solar window + vivid turquoise water + cool indigo floor). */
function createUnderwaterEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const domeGeo = new THREE.SphereGeometry(20, 12, 8);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        // A45: Clean luminous REF6 underwater environment with clear warm-gold Snell solar window overhead
        vec3 seabed = vec3(0.14, 0.20, 0.34);
        vec3 midWater = vec3(0.22, 0.46, 0.68);
        vec3 tirCeiling = vec3(0.18, 0.40, 0.64);
        vec3 surface = vec3(0.56, 0.84, 0.94);
        // Physical Snell's window cone (cos(48.6°) = 0.661) with prominent warm golden solar penetration
        float cosUp = max(0.0, dot(d, normalize(vec3(-0.22, 0.94, 0.26))));
        float snellCone = smoothstep(0.58, 0.78, cosUp);
        vec3 upperCol = mix(tirCeiling, surface, snellCone);
        vec3 col = h < 0.48
          ? mix(seabed, midWater, smoothstep(0.0, 0.48, h))
          : mix(midWater, upperCol, smoothstep(0.48, 1.0, h));
        float snellSun = pow(cosUp, 7.0);
        col += vec3(1.05, 0.84, 0.46) * snellSun * 0.68;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));
  const target = pmrem.fromScene(envScene, 0.04);
  domeGeo.dispose();
  domeMat.dispose();
  pmrem.dispose();
  return target.texture;
}

// ── PROTAGONIST LOCOMOTION & THIRD-PERSON CAMERA DAMPING CONSTANTS ───────────────────
const HERO_WALK_SPEED = 2.15; // m/s (~3.58 cm/frame @ 60fps <= 4cm; matches 1m chibi robot)
const HERO_RUN_SPEED = HERO_WALK_SPEED * OCEAN_STAR.sprintMultiplier; // ~4.085 m/s (1.90x walk >= 1.8x)
const HERO_MOVE_TAU = 0.048; // s (start/stop/turn input transition <= 0.2s)
const HERO_POS_XZ_TAU = 0.015; // s (damped tracking within <4cm of physics walker)
const HERO_POS_Y_TAU = 0.065; // s (smooth vertical step/slope glide with <= 0.4s settle)
const HERO_HEADING_TAU = 0.055; // s (smooth turn <= 0.2s)
const HERO_MAX_TURN_RAD_PER_FRAME = (7.2 * Math.PI) / 180; // <= 8 deg/frame hard bound
const HERO_MAX_TURN_RAD_PER_SEC = (430 * Math.PI) / 180;
const CAM_PIVOT_XZ_SMOOTH = 0.072; // s (critically damped pivot — converges < 0.01m & < 0.1m/s within 0.4s)
const CAM_PIVOT_Y_SMOOTH = 0.095; // s (critically damped vertical glide on steps/slopes)
const CAM_LOOK_SMOOTH = 0.082; // s (critically damped continuous lookAt)
const CAM_ANGLE_SMOOTH = 0.060; // s (critically damped orbit yaw/pitch)
const CAM_ARM_PULL_SMOOTH = 0.075; // s (smooth critically damped occlusion pull-in, zero 1-frame teleport)
const CAM_ARM_RECOVER_SMOOTH = 0.125; // s (graceful distance recovery & portrait<->landscape blend, settles <= 0.4s)
const CAM_LIFT_UP_SMOOTH = 0.095; // s (smooth upward glide over low rocks)
const CAM_LIFT_DOWN_SMOOTH = 0.16; // s (smooth settle back down)
const CAM_FOV_ORIENT_SMOOTH = 0.14; // s (critically damped portrait<->landscape FOV transition, zero jump)
const CAM_FOV_SPRINT_SMOOTH = 0.075; // s (smooth sprint FOV push-in & <=0.3s release fallback)
const CAM_FOV_SPRINT_DELTA_LANDSCAPE = -3.4; // 39° -> 35.6° slight FOV push-in while sprinting
const CAM_FOV_SPRINT_DELTA_PORTRAIT = -4.0; // 54° -> 50.0° slight FOV push-in while sprinting
const CAM_DIST_SPRINT_PULL = 0.055; // 5.5% slight camera follow pull-in during sprint
const CAM_BVH_MIN_TRIANGLES = 1024;

const FOOT_DUST_POOL_SIZE = 44;
const FOOT_BUBBLE_POOL_SIZE = 56;

interface FootParticle {
  alive: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale0: number;
  scale1: number;
  wobblePhase: number;
}

export interface MovementTelemetry {
  speed: number;
  walkSpeed: number;
  runSpeed: number;
  sprintBlend: number;
  grounded: boolean;
  swimming: boolean;
  swimState: SwimState;
  vy: number;
  groundY: number;
  slopeDeg: number;
  surfaceNormal: { x: number; y: number; z: number };
  maxWalkableSlopeDeg: number;
  maxAutoStepHeight: number;
  altitude: number;
  hoverBobY: number;
  maxSwimY: number;
  waterSurfaceY: number;
  landCrouch: number;
  cameraFov: number;
  activeDustCount: number;
  activeBubbleCount: number;
  totalDustSpawned: number;
  totalBubblesSpawned: number;
}

function expDampAlpha(dt: number, tau: number): number {
  if (dt <= 0) return 0;
  return 1 - Math.exp(-dt / Math.max(1e-4, tau));
}

function wrapAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Critically damped spring (zero overshoot, C1 continuous velocity, optional maxSpeed clamp). */
function smoothDampScalar(
  current: number,
  target: number,
  vel: { v: number },
  smoothTime: number,
  dt: number,
  maxSpeed = Infinity,
): number {
  if (dt <= 0) return current;
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  let change = current - target;
  if (Number.isFinite(maxSpeed)) {
    const maxChange = maxSpeed * st;
    change = clamp(change, -maxChange, maxChange);
  }
  const clampedTarget = current - change;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * exp;
  return clampedTarget + (change + temp) * exp;
}

/** Critically damped angular spring using shortest wrapped arc (never spins 360°). */
function smoothDampAngle(
  current: number,
  target: number,
  vel: { v: number },
  smoothTime: number,
  dt: number,
): number {
  const delta = wrapAngleRad(target - current);
  return smoothDampScalar(current, current + delta, vel, smoothTime, dt);
}

// ── RUNTIME REPORT & CONTROLLER ──────────────────────────────────────────────────────

export interface OceanStarCameraState {
  yaw: number;
  pitch: number;
  zoom: number;
}

export interface WaterReflectionPixelMetrics {
  rtWidth: number;
  rtHeight: number;
  rtCoverage: number;
  rtMeanLuma: number;
  rtColorStd: number;
  domeMeanDelta: number;
  domeMaxDelta: number;
  domeChangedFraction: number;
  reflectionVisibilityPct: number;
  pixelDetectable: boolean;
}

export interface OceanStarRuntimeReport {
  anchors: Record<string, number>;
  walkability: WalkabilityReport;
  renderInfo: { calls: number; triangles: number } | null;
  assets: GlbLoadSummary;
  heroSource: HeroSourceState | 'missing';
  revealed: boolean;
  hasPrimitiveRobotNodes: boolean;
  shadows: {
    shadowMapEnabled: boolean;
    shadowLightEnabled: boolean;
    shadowMapType: string;
    shadowMapSize: number;
    shadowCoverageSpanM: number;
    shadowRadius: number;
    contactShadowCount: number;
    radialContactCount: number;
    linearContactCount: number;
    contactShadowDrawCalls: number;
    heroContactShadow: boolean;
  };
  lighting: {
    sunColorHex: string;
    sunIntensity: number;
    hemiIntensity: number;
    scatterFillIntensity: number;
    depthAttenEnabled: boolean;
  };
  heroAnimation: HeroAnimationSnapshot | null;
  groundCaustics: {
    enabled: boolean;
    hasCausticMap: boolean;
    strength: number;
    depthModulated: boolean;
    waterSurfaceY: number;
    spec: {
      type: string;
      resolution: number;
      chromaticDispersion: boolean;
      maxBoost: number;
    };
  };
  postProcess: PostProcessStatus | null;
  lod: {
    managedBatches: number;
    visibleInstances: number;
    totalInstances: number;
  };
  underwater: {
    hasWaterSurfaceDome: boolean;
    hasSkyDome: boolean;
    godRayCount: number;
    godRaysA46: GodRayLayoutStats;
    bubbleCount: number;
    bubbles: BubbleRuntimeReport;
    fishCount: number;
    moteCount: number;
    waterPhysics: {
      snellWindow: boolean;
      totalInternalReflection: boolean;
      multiFreqRipples: boolean;
      waveOctaves: number;
      depthModulatedCaustics: boolean;
      sceneReflection: boolean;
    };
    waterReflection: {
      enabled: boolean;
      layerName: string;
      type: 'planar-mirrored-rt';
      rtWidth: number;
      rtHeight: number;
      planeY: number;
      strength: number;
      renderedFrames: number;
      reflectsSceneContent: boolean;
      threeStageTransition: boolean;
      shorelineFoam: boolean;
    };
    heightFog: HeightFogConfigSnapshot;
    distantLayers: number;
    hasAbyssalBasin: boolean;
  };
  terrain: {
    layers: number;
    cc0TexturesLoaded: boolean;
    maxWalkableSlopeDeg: number;
    vertexCount: number;
    sandRipples: {
      scaleCount: number;
      scales: string[];
      domainWarped: boolean;
      singleSine: boolean;
    };
  };
  materials: {
    coralSss: {
      enabled: boolean;
      viewDependent: boolean;
      coralCount: number;
      maxStrength: number;
    };
    shellIridescence: {
      enabled: boolean;
      strength: number;
      ior: number;
      thicknessNm: number;
      sandBurial: boolean;
    };
    sandstoneMasonry: {
      interlockingSlabs: boolean;
      hasMortarJoints: boolean;
      hasMossCrevices: boolean;
    };
    hiAssets: {
      required: string[];
      loadedCount: number;
      minTriangles: number;
      trianglesById: Record<string, number>;
      allHighPoly: boolean;
    };
  };
  density: {
    totalPlacements: number;
    visibleInRef1: number;
    instancedElements: number;
    cc0ShellLoaded: boolean;
  };
  camera: {
    mode: CameraMode;
    fov: number;
    heroScreenHeightFraction: number;
    ref1Fov: number;
    freePlayFov: number;
    freePlayEyeHeightOffset: number;
    baselineEyeHeightOffset: number;
    foregroundFraming: ForegroundFramingReport;
    minClearance: number;
    minClearanceSource: string;
  };
  worldExpansion: {
    walkableAreaM2: number;
    baselineWalkableAreaM2: number;
    expansionRatio: number;
    terrainChunks: ChunkedTerrainStats;
    tiers: { near: number; mid: number; far: number };
    horizon360: { layers: number; arches: number; silhouettes: number };
    proximityLod: {
      total: number;
      nearRealCount: number;
      farSilhouetteCount: number;
      landmarks: Array<{
        id: string;
        kind: string;
        sector: string;
        mode: 'near-real' | 'far-silhouette';
        distM: number;
        walkableApproach: { x: number; z: number };
      }>;
    };
    godRays360Count: number;
  };
  biome: {
    activeBiome: BiomeId;
    activeWeights: BiomeWeights;
    biomeCount: number;
    metrics: BiomeMetricsReport;
  };
  ecology: {
    fishSchoolGroups: number;
    fishCount: number;
    baselineFishCount: number;
    fishDepthLayers: number;
    fishCountByLayer: Record<FishDepthLayer, number>;
    fishScatteringCount: number;
    smallFishCount: number;
    smallFishShoals: number;
    jellyfishCount: number;
    algaeRibbonCount: number;
    seagrassBandGroups: number;
    seagrassZones: number;
    seagrassCurrentDir: { x: number; z: number };
    bubbleSourceGroups: number;
    bubbleSourceCount: number;
    reefCreviceSources: number;
    sandVentSources: number;
    bubbleRippleCount: number;
    coralBreathEnabled: boolean;
    coralBreathRange: [number, number];
    waterDepthBands: number;
  };
  valueHierarchy: {
    tiers: readonly string[];
    fgFrameRockCount: number;
    fgFrameSeagrassCount: number;
  };
  materialClasses: {
    classCount: number;
    presets: Record<MaterialClassId, MaterialClassPresetSpec>;
    sceneClassCounts: Record<MaterialClassId, number>;
  };
  colorCalibration: {
    caps: Readonly<Record<MaterialColorCategory, number>>;
    materialAudit: {
      checkedMaterials: number;
      allWithinCaps: boolean;
      maxMeasuredByCategory: Record<MaterialColorCategory, number>;
      violations: string[];
    };
    distanceDesat: {
      stepMeters: number;
      ratePerStep: number;
      samples: Array<{ distM: number; desatFactor: number }>;
      monotonic: boolean;
    };
    emissiveScale: number;
    bloom: {
      threshold: number;
      strength: number;
      radius: number;
    };
    lighting: {
      sunHex: number;
      sunSat: number;
      hemiSkyHex: number;
      hemiSkySat: number;
      hemiGroundHex: number;
      hemiGroundSat: number;
      scatterFillHex: number;
      scatterFillSat: number;
    };
  };
  a47StairsAndMountains: {
    topStepY: number;
    waterSurfaceY: number;
    heightGapM: number;
    walkableStepCount: number;
    maxSingleStepRiseM: number;
    hasEdgeGuards: boolean;
    summitWorldPos: { x: number; y: number; z: number };
    backgroundFlatCardCount: number;
    flatCardOffenders: Array<{ name: string; areaM2: number; thicknessM: number }>;
    minBackgroundThicknessM: number;
    distantLayerSolidMeshes: {
      near: number;
      mid: number;
      far: number;
    };
    realAssetPeakInstances: number;
    talusScreeInstances: number;
  };
}

export class OceanStarController {
  active = false;
  revealed = false;
  readonly group: THREE.Group;
  readonly mats: OceanStarMaterials;
  readonly walker: OceanStarWalker;
  readonly pets: OceanStarPets;
  readonly presets = OCEAN_STAR_CAMERA_PRESETS;
  readonly scenes = OCEAN_STAR_SCENES;

  private readonly shallowWorld = OCEAN_STAR_SCENES[OCEAN_STAR.id].buildWorld();
  private readonly shallowGroup = new THREE.Group();
  private readonly shallowTerrain: ChunkedTerrainSystem;
  private readonly shallowStreaming: OceanStarStreaming;
  private deep?: DeepWaterScene;
  private activeDeep?: DeepWaterScene;
  private deepLook?: {
    emission: EmissionOcclusion;
    motes: ReturnType<typeof buildMarineParticulates>;
    bubbles: ReturnType<typeof buildBubbleStreams>;
    fish: ReturnType<typeof buildFishSchools>;
    smallFish: { items: SmallFishInstanceRuntime[]; buffers: FishPassBuffers };
    rays: ReturnType<typeof buildVolumetricGodRays>;
    updateLandmarks: ReturnType<typeof lightDeepLandmarks>;
  };
  private switchQueue: Promise<OceanStarSceneId> = Promise.resolve(OCEAN_STAR.id);

  get deepPickups() {
    return this.activeDeep?.pickups;
  }

  get world(): OceanStarWorld {
    return this.activeDeep?.world ?? this.shallowWorld;
  }

  get sceneId(): OceanStarSceneId {
    return this.activeDeep ? DEEP_WATER.id : OCEAN_STAR.id;
  }

  private get terrainSystem(): ChunkedTerrainSystem {
    return this.activeDeep?.terrain ?? this.shallowTerrain;
  }

  private get streaming(): OceanStarStreaming {
    return this.activeDeep?.streaming ?? this.shallowStreaming;
  }

  private battleFocusDistance?: number;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly sunShadows: OceanStarShadows;
  private streamedShadowRevision = -1;
  private readonly scatterFill: THREE.DirectionalLight;
  private readonly waterSurfaceDome: THREE.Mesh;
  private readonly waterReflectionRT: THREE.WebGLRenderTarget;
  private readonly reflectionClearColor = new THREE.Color();
  private readonly portraitReflectionRotation = new THREE.Matrix4().makeRotationZ(-Math.PI / 2);
  private quality: QualityPreset = OCEAN_STAR_HIGH_BASELINE;
  private qualityTier: QualityTier = 'high';
  private readonly waterReflectionCamera = new THREE.PerspectiveCamera(40, 16 / 9, 0.12, 320);
  private readonly reflDirTmp = new THREE.Vector3();
  private readonly reflLookTmp = new THREE.Vector3();
  private waterReflectionPlaneY = OCEAN_STAR.waterSurfaceY;
  private readonly waterReflectionClipPlane = new THREE.Plane(
    new THREE.Vector3(0, -1, 0),
    OCEAN_STAR.waterSurfaceY + 0.15,
  );
  private waterReflectionFrames = 0;
  private readonly motes: THREE.Points;
  private readonly moteCount: number;
  private readonly godRayMesh: THREE.InstancedMesh;
  private readonly godRayDustPoints: THREE.Points;
  private readonly godRayStats: GodRayLayoutStats;
  private readonly godRayTotalCount: number;
  private godRayCount: number;
  private readonly eastGodRayMesh: THREE.InstancedMesh;
  private readonly eastGodRayMat: THREE.ShaderMaterial;
  private readonly bubbleGroupRoot: THREE.Group;
  private readonly bubbleGroups: BubbleGroupRuntime[];
  private readonly bubbleItems: BubbleItem[];
  private readonly bubbleVents: BubbleVentSpec[];
  private readonly bubbleRipples: StaticInstanceBatch;
  private readonly bubbleRippleCount: number;
  private readonly bubbleTotalCount: number;
  private readonly bubbleSandDust: AnimatedInstanceBuffer;
  private readonly bubbleSandPuffs: BubbleSandPuffItem[];
  private readonly fishGroupRoot: THREE.Group;
  private readonly fishSchools: FishSchoolRuntime[];
  private readonly fishTotalCount: number;
  private readonly fishCountByLayer: Record<FishDepthLayer, number>;
  private readonly smallFishBuffers: FishPassBuffers;
  private readonly smallFishItems: SmallFishInstanceRuntime[];
  private readonly smallFishCount: number;
  private readonly jellyfishInstances: AnimatedInstanceBuffer;
  private readonly jellyfishRadius: number;
  private readonly jellyfishSpecs: JellyfishSpec[];
  private readonly algaeRibbonInstances: AnimatedInstanceBuffer;
  private readonly algaeRibbonRadius: number;
  private readonly algaeRibbonSpecs: AlgaeRibbonSpec[];
  private readonly footDustMesh: THREE.InstancedMesh;
  private readonly footDustPool: FootParticle[] = [];
  private readonly footBubbleMesh: THREE.InstancedMesh;
  private readonly footBubbleParamsAttr: THREE.InstancedBufferAttribute;
  private readonly footBubblePool: FootParticle[] = [];
  private footDustCursor = 0;
  private footBubbleCursor = 0;
  private sprintParticleAccum = 0;
  private sprintFootSide = 1;
  private swimBubbleAccum = 0;
  private swimBubbleSide = 1;
  private totalDustSpawned = 0;
  private totalBubblesSpawned = 0;
  private activeDustCount = 0;
  private activeBubbleCount = 0;
  private seagrassBandGroups = 0;
  private activeBiomeId: BiomeId = 'core';
  private activeBiomeWeights: BiomeWeights = { core: 1, north: 0, east: 0, south: 0 };
  private readonly tmpColorA = new THREE.Color();
  private readonly tmpColorB = new THREE.Color();
  private readonly animDummy = new THREE.Object3D();
  private readonly lodBatches: StaticInstanceBatch[] = [];
  private readonly battleForeground: THREE.Group;
  private readonly battleLandmarks: THREE.Group[] = [];
  private readonly proximityLodEntries: ProximityLodEntry[] = [];
  private cachedWalkability: WalkabilityReport | null = null;
  private expandedHorizonMeta: { layers: number; arches: number; silhouettes: number } = {
    layers: 0,
    arches: 0,
    silhouettes: 0,
  };
  private contactShadowCount = 0;
  private contactShadowResult: OceanStarContactShadowResult | null = null;
  private distantBackdropMeta: DistantBackdropMeta = {
    layerCount: 0,
    layerNames: [],
    hasAbyssalBasin: false,
    geometryType: 'volumetric-terrain-grid',
    minLayerThicknessM: 0,
  };
  private instancedElementsCount = 0;
  private distantRealPeakCount = 0;
  private distantTalusScreeCount = 0;
  private cc0ShellLoaded = false;
  private cc0ShellMat: THREE.Material | null = null;
  private sandstoneMasonryMeta = {
    interlockingSlabs: false,
    hasMortarJoints: false,
    hasMossCrevices: false,
    hasEdgeGuards: false,
  };
  private assembled = false;
  private assembledGroup: THREE.Group | null = null;

  private sceneRef: THREE.Scene | null = null;
  private rendererRef: THREE.WebGLRenderer | null = null;
  private robotView: RobotView | null = null;
  private lastCameraRef: THREE.PerspectiveCamera | null = null;
  private cameraStateRef?: OceanStarCameraState;
  private getRenderInfo: (() => { calls: number; triangles: number }) | null = null;
  private getPostStatus: (() => PostProcessStatus) | null = null;
  private cameraMode: CameraMode = 'free-play';
  private camOverride: {
    pos: THREE.Vector3;
    lookAt: THREE.Vector3;
    fov: number;
    showHero: boolean;
    biomeOverride?: BiomeId;
  } | null = null;
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpFoot = new THREE.Vector3();
  private readonly tmpHead = new THREE.Vector3();
  private readonly preCompanionCamera = new THREE.Vector3();
  private readonly companionCameraBack = new THREE.Vector3();
  private readonly mainInstanceView = new InstanceView();
  private readonly reflectionInstanceView = new InstanceView();
  private reflectionCameraRevision = -1;
  private readonly drawingBufferSize = new THREE.Vector2();
  private readonly tmpSphere = new THREE.Sphere();

  // Damped protagonist input, visual transform, and third-person spring-arm camera state
  private readonly shallowCamObstacles: CameraObstacleVolume[];
  private readonly camOccluderEntries: Array<{ mesh: THREE.Mesh; box: THREE.Box3 }> = [];
  private get camObstacles(): CameraObstacleVolume[] {
    return this.activeDeep?.cameraObstacles ?? this.shallowCamObstacles;
  }
  private readonly camRaycaster = new THREE.Raycaster();
  private readonly camRayOrigin = new THREE.Vector3();
  private readonly camRayDir = new THREE.Vector3();
  private readonly camLocalRay = new THREE.Ray();
  private readonly camWorldToLocal = new THREE.Matrix4();
  private readonly camWorldToLocalLinear = new THREE.Matrix3();
  private readonly camGeometryTrees = new WeakMap<THREE.BufferGeometry, MeshBVH>();
  private readonly battleOcclusion = new OceanStarBattleOcclusion(this.camGeometryTrees);
  private smoothMoveX = 0;
  private smoothMoveY = 0;
  private smoothRun = 0;
  private readonly heroPos = new THREE.Vector3();
  private heroHeading = Math.PI;
  private heroInitialized = false;
  private readonly camPivot = new THREE.Vector3();
  private readonly camCurPos = new THREE.Vector3();
  private readonly camCurLook = new THREE.Vector3();
  private readonly camPivotVelX = { v: 0 };
  private readonly camPivotVelY = { v: 0 };
  private readonly camPivotVelZ = { v: 0 };
  private readonly camLookVelX = { v: 0 };
  private readonly camLookVelY = { v: 0 };
  private readonly camLookVelZ = { v: 0 };
  private camYawSmooth = 0;
  private camPitchSmooth = 0.09;
  private camYawVel = { v: 0 };
  private camPitchVel = { v: 0 };
  private camArmDistSmooth = OCEAN_STAR_CAMERAS.freePlay.distLandscape;
  private camArmDistVel = { v: 0 };
  private camLiftSmooth = 0;
  private camLiftVel = { v: 0 };
  private camEyeHeightSmooth = OCEAN_STAR_CAMERAS.freePlay.eyeHeightOffset;
  private camEyeHeightVel = { v: 0 };
  private camFovSmooth = OCEAN_STAR_CAMERAS.freePlay.fovLandscape;
  private camFovVel = { v: 0 };
  private readonly camSidestep = new THREE.Vector3();
  private readonly camSidestepVelX = { v: 0 };
  private readonly camSidestepVelY = { v: 0 };
  private readonly camSidestepVelZ = { v: 0 };
  private camInitialized = false;
  private camLastDiag = {
    occluded: false,
    hitId: '',
    nominalDist: OCEAN_STAR_CAMERAS.freePlay.distLandscape,
    armDist: OCEAN_STAR_CAMERAS.freePlay.distLandscape,
    extraLift: 0,
    minClearance: 1,
    minClearanceSource: 'none',
  };

  constructor(private readonly streamConfig?: OceanStarStreamConfig) {
    this.shallowCamObstacles = buildCameraObstacles(this.shallowWorld);
    this.walker = new OceanStarWalker(this.world.spawn);
    this.mats = getOceanStarMaterials();

    this.group = new THREE.Group();
    this.group.name = 'ocean-star-scene';
    this.group.visible = false;
    this.shallowGroup.name = 'coral-shoal';
    this.group.add(this.shallowGroup);
    this.pets = new OceanStarPets(this.world, this.mats, this.camObstacles);
    this.shallowGroup.add(this.pets.group);
    this.shallowStreaming = new OceanStarStreaming(this.group, streamConfig);

    // ── #09 + A45: Luminous 3-tier underwater lighting (+25% prominent warm-gold key + clean azure fill, zero grey wash!) ──
    const hemi = new THREE.HemisphereLight(
      OCEAN_STAR_COLOR_SPEC.lighting.hemiSkyHex,
      OCEAN_STAR_COLOR_SPEC.lighting.hemiGroundHex,
      SHOAL_HEMISPHERE_INTENSITY,
    );
    hemi.position.set(0, 32, 0);
    this.group.add(hemi);
    this.hemiLight = hemi;

    // Keep the established sun direction and high-resolution texel grid for near receivers.
    const sun = new THREE.DirectionalLight(0xffc46e, OCEAN_STAR_COLOR_SPEC.lighting.sunIntensityCore);
    sun.position.set(-32.0, 123.7, 38.4);
    sun.castShadow = true;
    const { shadow } = OCEAN_STAR_HIGH_BASELINE;
    sun.shadow.mapSize.set(shadow.mapSize, shadow.mapSize);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    sun.shadow.camera.left = -shadow.halfExtent;
    sun.shadow.camera.right = shadow.halfExtent;
    sun.shadow.camera.top = shadow.halfExtent;
    sun.shadow.camera.bottom = -shadow.halfExtent;
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.camera.layers.enable(INSTANCE_PASS_LAYER.shadow);
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.085;
    sun.shadow.radius = shadow.radius;
    this.group.add(sun);
    this.sunLight = sun;
    this.sunShadows = new OceanStarShadows(sun);
    this.group.add(this.sunShadows.farLight);
    this.mats.shared.uSunDirWorld.value.copy(sun.position).normalize();

    const scatterFill = new THREE.DirectionalLight(OCEAN_STAR_COLOR_SPEC.lighting.scatterFillHex, 0.36);
    scatterFill.position.set(12, 14, -15);
    this.group.add(scatterFill);
    this.scatterFill = scatterFill;

    const domeGeo = new THREE.SphereGeometry(380, 32, 22);
    this.waterSurfaceDome = new THREE.Mesh(domeGeo, this.mats.waterSurfaceDome);
    this.waterSurfaceDome.name = 'underwater-surface-dome';
    this.group.add(this.waterSurfaceDome);

    // High-res live planar reflection target (768x432 RGBA, A44 quality-first) reflecting real 3D landmarks into water dome TIR mirror (#07)
    this.waterReflectionRT = new THREE.WebGLRenderTarget(...OCEAN_STAR_HIGH_BASELINE.reflectionSize, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      resolveDepthBuffer: false,
    });
    this.waterReflectionRT.texture.name = 'water-reflection-layer';
    this.waterReflectionRT.texture.generateMipmaps = false;
    this.mats.shared.uSceneReflectionMap.value = this.waterReflectionRT.texture;
    this.mats.shared.uReflectionSize.value.set(this.waterReflectionRT.width, this.waterReflectionRT.height);
    this.waterReflectionCamera.layers.enable(INSTANCE_PASS_LAYER.reflection);

    this.shallowTerrain = buildChunkedTerrainSystem(this.mats, this.shallowWorld);
    this.shallowGroup.add(this.shallowTerrain.group);

    const marineMotes = buildMarineParticulates(this.world.atmosphere.moteCount);
    this.motes = marineMotes.points;
    this.moteCount = marineMotes.count;
    this.group.add(this.motes);

    const bubbles = buildBubbleStreams(this.mats, this.world);
    this.bubbleGroupRoot = bubbles.group;
    this.bubbleGroups = bubbles.groups;
    this.bubbleItems = bubbles.items;
    this.bubbleVents = bubbles.vents;
    this.bubbleRipples = bubbles.ripples;
    this.bubbleRippleCount = bubbles.rippleCount;
    this.bubbleTotalCount = bubbles.totalBubbles;
    this.bubbleSandDust = bubbles.sandDust;
    this.bubbleSandPuffs = bubbles.sandPuffs;
    this.shallowGroup.add(this.bubbleGroupRoot);

    const fish = buildFishSchools(this.mats, this.world);
    this.fishGroupRoot = fish.group;
    this.fishSchools = fish.schools;
    this.fishTotalCount = fish.totalFish;
    this.fishCountByLayer = fish.countByLayer;
    this.shallowGroup.add(this.fishGroupRoot);

    const smallFish = buildSmallFishShoals(this.mats, this.world);
    this.smallFishBuffers = buildFishPassBuffers(smallFish.mesh, this.shallowGroup, 'aFryParams');
    this.smallFishItems = smallFish.items;
    this.smallFishCount = smallFish.totalCount;

    const jellies = buildJellyfishGroup(this.mats, this.world);
    this.jellyfishInstances = new AnimatedInstanceBuffer(jellies.mesh, 'main', 'aJellyParams', true);
    jellies.mesh.layers.enable(INSTANCE_PASS_LAYER.reflection);
    jellies.mesh.geometry.computeBoundingSphere();
    const bell = jellies.mesh.geometry.boundingSphere!;
    this.jellyfishRadius = (bell.center.length() + bell.radius) * 1.16 + 0.28;
    this.jellyfishSpecs = jellies.specs;
    this.shallowGroup.add(jellies.mesh);

    const algae = buildAlgaeRibbonsGroup(this.mats, this.world);
    this.algaeRibbonInstances = new AnimatedInstanceBuffer(algae.mesh, 'main', 'aRibbonParams', true);
    algae.mesh.layers.enable(INSTANCE_PASS_LAYER.reflection);
    algae.mesh.geometry.computeBoundingSphere();
    const ribbon = algae.mesh.geometry.boundingSphere!;
    this.algaeRibbonRadius = ribbon.center.length() + ribbon.radius + 0.25;
    this.algaeRibbonSpecs = algae.specs;
    this.shallowGroup.add(algae.mesh);

    // Foreground sculpted rock + coral framing elements (A38 ⑥) framing lower-left & lower-right viewport corners
    const fgFrameGroup = new THREE.Group();
    fgFrameGroup.name = 'foreground-frame-rock-coral';
    for (const fg of FOREGROUND_FRAME_SPECS) {
      const cluster = new THREE.Group();
      cluster.name = fg.id;
      const gy = terrainHeightAt(fg.x, fg.z);
      cluster.position.set(fg.x, gy - 0.06, fg.z);
      cluster.rotation.y = fg.rotY;

      const rockGeo = createBoulderGeometry(fg.side === 'left' ? 1 : 4);
      const rockMesh = new THREE.Mesh(rockGeo, this.mats.boulderBlue);
      rockMesh.name = `${fg.id}-rock`;
      rockMesh.scale.set(fg.rockScale.x, fg.rockScale.y, fg.rockScale.z);
      rockMesh.position.set(0, fg.rockScale.y * 0.44, 0);
      rockMesh.castShadow = true;
      rockMesh.receiveShadow = true;
      cluster.add(rockMesh);

      const primaryCoralGeo = createSmallCoralGeometry(fg.side === 'left' ? 0 : 2);
      const primaryCoralMat = fg.side === 'left' ? this.mats.smallCoralPink : this.mats.smallCoralOrange;
      const primaryCoral = new THREE.Mesh(primaryCoralGeo, primaryCoralMat);
      primaryCoral.name = `${fg.id}-coral`;
      primaryCoral.position.set(fg.side === 'left' ? 0.16 : -0.14, fg.rockScale.y * 0.80, -0.06);
      primaryCoral.scale.setScalar(fg.coralHeight / 0.56);
      primaryCoral.rotation.set(0.08, fg.side === 'left' ? 0.45 : -0.45, fg.side === 'left' ? -0.14 : 0.14);
      cluster.add(primaryCoral);

      const accentCoralGeo = createSmallCoralGeometry(fg.side === 'left' ? 1 : 3);
      const accentCoralMat = fg.side === 'left' ? this.mats.smallCoralPurple : this.mats.smallCoralCyan;
      const accentCoral = new THREE.Mesh(accentCoralGeo, accentCoralMat);
      accentCoral.name = `${fg.id}-coral-accent`;
      accentCoral.position.set(fg.side === 'left' ? -0.26 : 0.24, fg.rockScale.y * 0.62, 0.16);
      accentCoral.scale.setScalar((fg.coralHeight * 0.72) / 0.56);
      accentCoral.rotation.set(-0.08, fg.side === 'left' ? -0.5 : 0.5, fg.side === 'left' ? 0.18 : -0.18);
      cluster.add(accentCoral);

      fgFrameGroup.add(cluster);
    }
    this.shallowGroup.add(fgFrameGroup);
    this.battleForeground = fgFrameGroup;

    // A46 Organic multi-layer clustered underwater volumetric god rays + sparse shaft-interior dust motes
    const rays = buildVolumetricGodRays(this.mats);
    this.godRayMesh = rays.mesh;
    this.godRayDustPoints = rays.dustPoints;
    this.godRayStats = rays.stats;
    this.godRayTotalCount = rays.totalCount;
    this.godRayCount = rays.totalCount;
    this.group.add(rays.mesh);
    this.group.add(rays.dustPoints);

    const eastRays = buildEastCliffGodRays(this.mats);
    this.eastGodRayMesh = eastRays.mesh;
    this.eastGodRayMat = eastRays.mat;
    this.group.add(this.eastGodRayMesh);

    // Pooled sprint/jump foot sand-dust puffs & underwater bubble wake (2 lightweight InstancedMeshes; 0 count at idle)
    const dustGeo = new THREE.IcosahedronGeometry(0.13, 1);
    const dustMat = new THREE.MeshStandardMaterial({
      color: clampRgbHexSaturation(0xdccbb0, MATERIAL_SATURATION_CAPS.sand),
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    dustMat.userData.colorCategory = 'sand' as MaterialColorCategory;
    dustMat.userData.maxSaturation = MATERIAL_SATURATION_CAPS.sand;
    this.footDustMesh = new THREE.InstancedMesh(dustGeo, dustMat, FOOT_DUST_POOL_SIZE);
    this.footDustMesh.name = 'hero-foot-dust';
    this.footDustMesh.count = 0;
    this.footDustMesh.frustumCulled = false;
    this.footDustMesh.renderOrder = 5;
    for (let i = 0; i < FOOT_DUST_POOL_SIZE; i++) {
      this.footDustPool.push({
        alive: false,
        age: 0,
        life: 0.5,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale0: 0.5,
        scale1: 1.5,
        wobblePhase: i * 1.37,
      });
    }
    this.group.add(this.footDustMesh);

    const trailBubbleGeo = new THREE.SphereGeometry(0.095, 16, 12);
    const trailBubbleParams = new Float32Array(FOOT_BUBBLE_POOL_SIZE * 4);
    for (let i = 0; i < FOOT_BUBBLE_POOL_SIZE; i++) {
      trailBubbleParams[i * 4 + 0] = i * 2.13;
      trailBubbleParams[i * 4 + 1] = 0.042;
      trailBubbleParams[i * 4 + 2] = 0.25;
      trailBubbleParams[i * 4 + 3] = 1.0;
    }
    this.footBubbleParamsAttr = new THREE.InstancedBufferAttribute(trailBubbleParams, 4);
    this.footBubbleParamsAttr.setUsage(THREE.DynamicDrawUsage);
    trailBubbleGeo.setAttribute('aBubbleParams', this.footBubbleParamsAttr);
    this.footBubbleMesh = new THREE.InstancedMesh(trailBubbleGeo, this.mats.bubble, FOOT_BUBBLE_POOL_SIZE);
    this.footBubbleMesh.name = 'hero-foot-bubbles';
    this.footBubbleMesh.count = 0;
    this.footBubbleMesh.frustumCulled = false;
    this.footBubbleMesh.renderOrder = 6;
    for (let i = 0; i < FOOT_BUBBLE_POOL_SIZE; i++) {
      this.footBubblePool.push({
        alive: false,
        age: 0,
        life: 0.7,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale0: 0.6,
        scale1: 1.2,
        wobblePhase: i * 2.13,
      });
    }
    this.group.add(this.footBubbleMesh);
  }

  mount(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    robotView: RobotView,
    hooks: {
      getRenderInfo: () => { calls: number; triangles: number };
      getPostStatus?: () => PostProcessStatus;
    },
  ): void {
    this.sceneRef = scene;
    this.rendererRef = renderer;
    this.robotView = robotView;
    this.getRenderInfo = hooks.getRenderInfo;
    this.getPostStatus = hooks.getPostStatus ?? null;

    initGlbLoaders(renderer);

    scene.background = new THREE.Color(0x788a9c);
    // A45: Clear oceanic cerulean depth fog complementing unified height fog & 8%/20m desaturation
    scene.fog = new THREE.FogExp2(0x4ca2d4, 0.0042);
    scene.environment = null;
    scene.environmentIntensity = 0.56;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    if (!this.group.parent) scene.add(this.group);
    if (!robotView.group.parent) scene.add(robotView.group);

    this.group.visible = false;
    robotView.group.visible = false;
    // Scale Seer hero to 1.28m visual height (matches playerHeight & REF1 18–25% screen framing)
    robotView.group.scale.setScalar(OCEAN_STAR.heroVisualHeight);
    this.heroPos.set(this.walker.x, this.walker.y, this.walker.z);
    this.heroHeading = this.walker.heading;
    this.heroInitialized = true;
    this.camInitialized = false;
    robotView.group.position.copy(this.heroPos);
    robotView.group.rotation.y = this.heroHeading;

    this.active = true;
  }

  applyQualityTier(tier: QualityTier): void {
    const preset = QUALITY_PRESETS[tier];
    this.qualityTier = tier;
    this.quality = preset;
    this.mats.shared.uQualityLevel.value = preset.shaderLevel;
    this.godRayCount = Math.min(preset.godRayCount, this.godRayTotalCount);
    this.godRayMesh.count = this.godRayCount;
    this.motes.geometry.setDrawRange(0, Math.floor(this.moteCount * preset.density.particles));
    this.godRayDustPoints.geometry.setDrawRange(0,
      Math.floor(this.godRayDustPoints.geometry.attributes.position.count * preset.density.particles));
    this.shallowStreaming.setRadii(preset.streamRadii, tier !== 'high');
    this.deep?.streaming.setRadii(preset.streamRadii, tier !== 'high');
    this.applyDeepQuality();

    const { reflectionSize } = preset;
    this.waterReflectionRT.setSize(reflectionSize?.[0] ?? 1, reflectionSize?.[1] ?? 1);
    const halfReflection = reflectionSize !== null && reflectionSize[0] < OCEAN_STAR_HIGH_BASELINE.reflectionSize[0];
    this.waterReflectionRT.samples = halfReflection ? 4 : 0;
    this.mats.shared.uUpsampleReflection.value = halfReflection;
    this.mats.shared.uReflectionSize.value.set(this.waterReflectionRT.width, this.waterReflectionRT.height);
    this.reflectionCameraRevision = -1;
    this.mats.shared.uSceneReflectionMap.value = this.mats.fallbackReflectionTex;
    this.mats.shared.uReflectionStrength.value = reflectionSize ? WATER_REFLECTION_STRENGTH : 0;

    if (this.rendererRef) this.sunShadows.configure(this.rendererRef, preset.shadow);
  }

  private applyDeepQuality(): void {
    if (!this.deepLook) return;
    const { rays, motes } = this.deepLook;
    const tier = DEEP_WATER_QUALITY[this.qualityTier];
    rays.mesh.count = Math.min(tier.shafts, rays.totalCount);
    rays.mesh.material.uniforms.uDeepSamples.value = tier.samples;
    motes.points.geometry.setDrawRange(0, Math.floor(motes.count * this.quality.density.particles));
  }

  private prepareDeepLook(target: DeepWaterScene): void {
    const emission: EmissionOcclusion = {
      depth: { value: null }, size: { value: new THREE.Vector2(1, 1) },
      near: { value: 0.12 }, far: { value: 480 },
      time: this.mats.timeUniform,
      visibility: { value: HEIGHT_FOG_DEFAULTS.fogFarEnd * DEEP_WATER_LOOK.visibilityScale },
    };
    const motes = buildMarineParticulates(target.world.atmosphere.moteCount, true);
    motes.points.name = 'deep-marine-motes';
    const bubbles = buildBubbleStreams(this.mats, target.world, true);
    const fish = buildFishSchools(this.mats, target.world);
    const { mesh, items } = buildSmallFishShoals(this.mats, target.world);
    const smallFish = { items, buffers: buildFishPassBuffers(mesh, target.root, 'aFryParams') };
    const rays = buildVolumetricGodRays(this.mats, true);
    const updateLandmarks = lightDeepLandmarks(target.root, emission);
    target.root.add(motes.points, bubbles.group, fish.group, rays.mesh);
    this.deepLook = { emission, motes, bubbles, fish, smallFish, rays, updateLandmarks };
    this.applyDeepQuality();
    updateLandmarks(0);
  }

  /** Prepare the required material and scene assets while the loading screen is visible. */
  async loadAndAssemble(
    onProgress?: (loadedWeight: number, total: number) => void,
  ): Promise<GlbLoadSummary> {
    let loaded = 0;
    let dependencies = 0;
    const progress = () => onProgress?.(loaded + dependencies, OCEAN_STAR_STARTUP_ASSET_COUNT);
    const [glbs, textures, shell, lods, pets] = await Promise.allSettled([
      oceanStarGlbBank.loadStartup(this.mats, (count) => { loaded = count; progress(); }),
      this.mats.loadTerrainTextures().then(() => { dependencies++; progress(); }),
      loadCc0ShellAsset(this.mats).then((asset) => { dependencies++; progress(); return asset; }),
      geometryLodsReady,
      this.pets.load(() => { dependencies++; progress(); }),
    ]);
    if (glbs.status === 'rejected') throw glbs.reason;
    if (textures.status === 'rejected') throw textures.reason;
    if (shell.status === 'rejected') throw shell.reason;
    if (lods.status === 'rejected') throw lods.reason;
    if (pets.status === 'rejected') throw pets.reason;
    this.cc0ShellLoaded = true;
    if (!this.assembled) {
      this.assembleFromGlbs(glbs.value, shell.value);
      const bounds = new THREE.Box3();
      this.group.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || !object.castShadow || object.userData.instancePassCopy) return;
        // Streamed materials follow this layer mask. Short props retain the contact AO in the far field.
        bounds.setFromObject(object);
        if (bounds.max.y - bounds.min.y >= FAR_SHADOW_MIN_HEIGHT_M) object.layers.enable(INSTANCE_PASS_LAYER.shadowFar);
      });
      this.terrainSystem.registerStreaming(this.streaming);
      this.assembled = true;
    }
    if (this.sceneRef && this.rendererRef && !this.sceneRef.environment) {
      this.sceneRef.environment = createUnderwaterEnvMap(this.rendererRef);
    }
    return oceanStarGlbBank.getSummary();
  }

  async prepareFirstFrame(camera: THREE.PerspectiveCamera): Promise<void> {
    const renderer = this.rendererRef;
    if (!renderer) throw new Error('Ocean Star is not mounted');
    const views = this.prepareInstanceViews(camera, renderer);
    await this.streaming.prepareFirstFrame(this.walker, camera, views, this.sunLight, -2, renderer);
  }

  /** Switch in place after the target's spawn terrain is ready. Safe to retry after a load error. */
  switchScene(id: OceanStarSceneId): Promise<OceanStarSceneId> {
    if (!Object.hasOwn(this.scenes, id)) return Promise.reject(new RangeError(`Unknown Ocean Star scene ${id}`));
    const result = this.switchQueue.then(async () => {
      const renderer = this.rendererRef;
      const camera = this.lastCameraRef;
      const scene = this.sceneRef;
      if (!this.revealed || !camera || !renderer || !scene) throw new Error('Ocean Star is still loading');
      const previousId = this.sceneId;
      if (id === previousId) return id;

      let target: DeepWaterScene | undefined;
      if (id === DEEP_WATER.id) {
        if (!this.deep) {
          const deep = await buildDeepWaterScene(this.mats, this.streamConfig);
          this.prepareDeepLook(deep);
          deep.root.visible = false;
          this.group.add(deep.root);
          this.deep = deep;
        }
        target = this.deep;
        target.streaming.setRadii(this.quality.streamRadii, this.quality !== OCEAN_STAR_HIGH_BASELINE);
        if (!target.streaming.firstFrameReady) {
          const preview = camera.clone();
          const { x, y, z } = target.world.spawn;
          const { freePlay } = OCEAN_STAR_CAMERAS;
          const portrait = preview.aspect < 1;
          const distance = portrait ? freePlay.distPortrait : freePlay.distLandscape;
          preview.position.set(x, y + freePlay.eyeHeightOffset + distance * Math.sin(freePlay.defaultPitch),
            z + distance * Math.cos(freePlay.defaultPitch));
          preview.fov = portrait ? freePlay.fovPortrait : freePlay.fovLandscape;
          preview.filmOffset = 0;
          preview.lookAt(x, y + freePlay.lookHeightOffset, z - freePlay.lookAheadDist);
          preview.updateProjectionMatrix();
          preview.updateMatrixWorld();
          const view = new InstanceView();
          const size = renderer.getDrawingBufferSize(this.drawingBufferSize);
          view.set(preview, size.x, size.y);
          target.terrain.updateLod(preview.position, this.quality.lodScale);
          await target.streaming.prepareFirstFrame(target.world.spawn, preview, { main: view },
            this.sunLight, DEEP_WATER.seabedMinY, renderer);
        }
      }

      this.activeDeep = target;
      if (this.deep) this.deep.root.visible = Boolean(target);
      this.shallowGroup.visible = !target;
      this.motes.visible = this.godRayMesh.visible = this.godRayDustPoints.visible = !target;
      this.applyWaterLook(scene, renderer);
      this.streamedShadowRevision = -1;
      this.sunShadows.invalidateFar();
      this.resetToSpawn(this.cameraStateRef);
      window.dispatchEvent(new CustomEvent('ocean-star:scene-change', { detail: { id, previousId } }));
      return id;
    });
    this.switchQueue = result.catch(() => this.sceneId);
    return result;
  }

  getDeepWaterReport() {
    const deep = this.activeDeep;
    if (!deep) return null;
    return {
      spawn: deep.world.spawn,
      horizon: deep.measureHorizon(),
      terrain: deep.terrain.getStats(),
      terrainLayers: Number((deep.terrain.primaryMesh.material as THREE.Material).userData.terrainLayers),
      renderInfo: this.getRenderInfo?.() ?? null,
    };
  }

  getStreamingStatus() {
    return this.streaming.getStatus();
  }

  getStreamingManifest() {
    return this.streaming.getManifest();
  }

  /** Reveal the complete first view in one flip. */
  reveal(): void {
    if (!this.assembled || !this.streaming.firstFrameReady) {
      throw new Error('Cannot reveal Ocean Star before the spawn view is prepared');
    }
    if (!this.robotView || this.robotView.source !== 'express') {
      throw new Error(`Cannot reveal Ocean Star before hero express model is ready (source=${this.robotView?.source})`);
    }
    this.group.visible = true;
    this.robotView.group.visible = !this.camOverride || this.camOverride.showHero;
    this.pets.showCompanion(this.robotView.group.visible);
    this.revealed = true;
  }

  private assembleFromGlbs(
    glbMap: Map<OceanStarGlbId, LoadedGlbAsset>,
    cc0Shell: LoadedGlbAsset,
  ): void {
    if (this.assembledGroup) {
      this.shallowGroup.remove(this.assembledGroup);
    }
    this.lodBatches.length = 0;
    this.battleLandmarks.length = 0;
    this.proximityLodEntries.length = 0;
    this.instancedElementsCount = 0;

    const root = new THREE.Group();
    root.name = 'ocean-star-assembled';
    this.assembledGroup = root;

    // Enhance all GLB rock/coral/terrace materials with cohesive top-down rim light, darkened undersides, water-depth attenuation & coral breathing glow (0.9..1.1)
    const warmLandmarks = new Set<OceanStarGlbId>(['coral-orange', 'plateau-a', 'stairs', 'starfish']);
    const semiWarmLandmarks = new Set<OceanStarGlbId>(['coral-pink', 'coral-purple', 'mushroom-pink', 'blob-green']);
    const breathingCorals = new Set<OceanStarGlbId>([
      'coral-orange',
      'coral-pink',
      'coral-purple',
      'coral-blue',
      'blob-green',
      'mushroom-pink',
    ]);
    for (const [id, asset] of glbMap.entries()) {
      const warmPreserve = warmLandmarks.has(id) ? 0.85 : semiWarmLandmarks.has(id) ? 0.62 : 0.0;
      const isHeroCoralOrRock =
        id === 'coral-orange' ||
        id === 'rock-pitted-a' ||
        id === 'rock-pitted-b' ||
        id === 'cave-glow' ||
        id === 'coral-pink' ||
        id === 'coral-purple' ||
        id === 'blob-green' ||
        id === 'plateau-a';
      enhanceGlbUnderwaterLighting(asset.material, this.mats.shared, {
        topRimStrength: isHeroCoralOrRock ? 0.14 : 0.10,
        topBoost: isHeroCoralOrRock ? 0.12 : 0.09,
        underDarken: id === 'stone-emblem' ? 0.38 : 0.48,
        depthAttenScale: id === 'starfish' ? 0.74 : 0.86,
        depthCyanShift: warmPreserve > 0.5 ? 0.05 : 0.14,
        warmPreserve,
        coralBreath: breathingCorals.has(id),
      });
    }

    const must = (id: OceanStarGlbId): LoadedGlbAsset => {
      const a = glbMap.get(id);
      if (!a) throw new Error(`Missing required GLB asset: ${id}`);
      return a;
    };

    const byKindAndVariant = (kind: Placement['kind'], variant?: number) =>
      this.world.placements.filter((p) => p.kind === kind && (variant === undefined || p.variant === variant));

    const radialContactSpecs: RadialContactSpec[] = [];
    const addContactShadow = (x: number, z: number, rx: number, rz = rx, yOff = 0.024, rotY = 0) => {
      radialContactSpecs.push({ x, z, sx: rx, sz: rz, rotY, yOffset: yOff });
    };

    const addInstancedBatch = (
      name: string,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      transforms: InstanceTransform[],
      opts: { castShadow?: boolean; receiveShadow?: boolean; lodDist?: number; geometryLod?: true | GeometryLods;
        battleFade?: boolean } = {},
    ): THREE.InstancedMesh | null => {
      if (!transforms.length) return null;
      const mesh = buildInstancedFromTransforms(name, geo, mat, transforms, opts);
      root.add(mesh);
      this.instancedElementsCount += transforms.length;
      const lods = opts.geometryLod === true ? buildGeometryLods(geo) : opts.geometryLod;
      this.lodBatches.push(new StaticInstanceBatch(mesh, root, {
        maxDistance: opts.lodDist, lods, battleFade: opts.battleFade ?? true,
      }));
      return mesh;
    };

    // ── 1. THE 8 REQUIRED REF1 ANCHORS (strictly 1 instance each, 100% real assets) ──
    const anchorPlacement = (name: AnchorName): Placement => {
      const p = this.world.placements.find((pl) => pl.anchor === name);
      if (!p) throw new Error(`Missing anchor placement: ${name}`);
      return p;
    };

    const makeAnchorContainer = (name: AnchorName): THREE.Group => {
      const p = anchorPlacement(name);
      const c = new THREE.Group();
      c.name = p.name;
      c.position.set(p.pos.x, p.pos.y, p.pos.z);
      c.rotation.y = p.rotY;
      c.scale.set(p.scale.x, p.scale.y, p.scale.z);
      root.add(c);
      if (name === 'orange-coral' || name === 'blob-coral') this.battleLandmarks.push(c);
      return c;
    };

    // (1) pitted-cliff -> rock-pitted-a.glb (balanced non-stretched proportions + crowning pink corals)
    {
      const grp = makeAnchorContainer('pitted-cliff');
      const cliff = makeGlbMesh(must('rock-pitted-a'), {
        name: 'pitted-cliff-glb',
        pos: [-0.45, -0.42, 0.55],
        rot: [0, 0.54, 0],
        scale: [12.8, 12.6, 12.2],
      });
      grp.add(cliff);
      const pink = must('coral-pink');
      const crestSpecs: Array<[number, number, number, number, number]> = [
        [2.0, 7.2, -0.8, 2.0, 0.3],
        [3.1, 5.2, 0.9, 1.75, -0.45],
        [0.4, 8.9, -2.0, 2.1, 0.1],
      ];
      for (const [cx, cy, cz, sc, ry] of crestSpecs) {
        grp.add(makeGlbMesh(pink, { pos: [cx, cy, cz], rot: [0, ry, -0.22], scale: sc }));
      }
      addContactShadow(-8.4, 1.5, 9.0, 11.5);
    }

    // (2) emblem-slab -> stone-emblem.glb + soft focused cyan rune light
    {
      const grp = makeAnchorContainer('emblem-slab');
      grp.add(
        makeGlbMesh(must('stone-emblem'), {
          name: 'emblem-slab-glb',
          pos: [0.3, -0.06, 0.15],
          rot: [0, 0.18, 0],
          scale: [2.45, 2.95, 2.05],
        }),
      );
      const runeLight = new THREE.PointLight(0x88bfc4, 0.28 * OCEAN_STAR_COLOR_SPEC.emissiveScale, 2.8, 1.8);
      runeLight.position.set(0.3, 1.35, 1.15);
      grp.add(runeLight);
      const p = anchorPlacement('emblem-slab');
      addContactShadow(p.pos.x + 0.25, p.pos.z + 0.1, 2.7, 2.2);
    }

    // (3) orange-coral -> coral-orange.glb (warm landmark centerpiece matched to REF5/REF6 silhouette ratio)
    {
      const grp = makeAnchorContainer('orange-coral');
      grp.add(
        makeGlbMesh(must('coral-orange'), {
          name: 'orange-coral-glb',
          pos: [0.55, -0.24, 0.22],
          rot: [0, 0.18, 0],
          scale: [7.2, 7.5, 6.8],
        }),
      );
      const p = anchorPlacement('orange-coral');
      addContactShadow(p.pos.x + 0.5, p.pos.z + 0.25, 4.9, 4.2);
    }

    // (4) sandstone-terrace -> monolithic seamless carved sandstone terrace massif (ZERO step gaps / ZERO floating slabs!)
    {
      const grp = makeAnchorContainer('sandstone-terrace');
      const monolithicGeo = buildMonolithicSandstoneTerraceGeometry();
      if (monolithicGeo.userData?.masonryBlocks) {
        this.sandstoneMasonryMeta = {
          interlockingSlabs: Boolean(monolithicGeo.userData.masonryBlocks.interlockingSlabs),
          hasMortarJoints: Boolean(monolithicGeo.userData.masonryBlocks.hasMortarJoints),
          hasMossCrevices: Boolean(monolithicGeo.userData.masonryBlocks.hasMossCrevices),
          hasEdgeGuards: Boolean(monolithicGeo.userData.masonryBlocks.hasEdgeGuards),
        };
      }
      const terraceMesh = new THREE.Mesh(monolithicGeo, this.mats.sandstoneTerrace);
      terraceMesh.name = 'sandstone-terrace-monolithic';
      terraceMesh.castShadow = true;
      terraceMesh.receiveShadow = true;
      grp.add(terraceMesh);
      this.instancedElementsCount += 1;

      // Grounded sandstone-to-slate shoulder & upper mountain buttress rock blocks strictly OUTSIDE the walkable corridor!
      const shoulderGeo = createBoulderGeometry(5);
      const shoulderTransforms: InstanceTransform[] = [
        { x: 4.85, y: -0.25, z: 0.95, rotY: 0.64, rotX: 0.08, rotZ: -0.06, sx: 2.15, sy: 1.45, sz: 2.05 },
        { x: 6.25, y: 0.55, z: -2.25, rotY: -0.34, rotX: -0.05, rotZ: 0.07, sx: 2.25, sy: 1.95, sz: 2.15 },
        { x: 5.55, y: 0.15, z: -0.65, rotY: 1.12, rotX: 0.05, rotZ: -0.08, sx: 1.75, sy: 1.25, sz: 1.75 },
      ];
      // Add stepped mountain flank rock buttresses hugging both left & right exterior flanks of the upper flight (s = 12..34)
      for (const sButt of [13.5, 17.8, 22.4, 26.8, 31.2, 34.4]) {
        const cu = sandstoneTerraceCenterU(sButt);
        const hw = sandstoneTerraceHalfWidths(Math.min(sButt, SANDSTONE_TERRACE_SPEC.walkableEndS));
        const lz = SANDSTONE_TERRACE_SPEC.localZOrigin - sButt;
        const approxH = Math.min(14.2, 5.0 + (sButt - 12.0) * 0.48);
        shoulderTransforms.push({
          x: cu - hw.halfWidthL - 2.9,
          y: approxH * 0.40 - 1.1,
          z: lz,
          rotY: 0.45 + sButt * 0.17,
          rotX: 0.04,
          rotZ: -0.08,
          sx: 3.1,
          sy: approxH * 0.56 + 1.8,
          sz: 3.2,
        });
        shoulderTransforms.push({
          x: cu + hw.halfWidthR + 3.0,
          y: approxH * 0.42 - 1.1,
          z: lz,
          rotY: -0.52 + sButt * 0.13,
          rotX: -0.04,
          rotZ: 0.07,
          sx: 3.2,
          sy: approxH * 0.58 + 1.9,
          sz: 3.3,
        });
      }
      grp.add(
        buildInstancedFromTransforms(
          'sandstone-terrace-seam-shoulders',
          shoulderGeo,
          this.mats.caveApron,
          shoulderTransforms,
          { castShadow: true, receiveShadow: true },
        ),
      );
      this.instancedElementsCount += shoulderTransforms.length;

      // Summit water-entry overlook guardian crystal-crowned pillars (入水口双水晶石柱) flanking the Snell-window notch at y = 15.48m
      const summitS = SANDSTONE_TERRACE_SPEC.walkableEndS - 0.35;
      const summitU = sandstoneTerraceCenterU(summitS);
      const summitLz = SANDSTONE_TERRACE_SPEC.localZOrigin - summitS;
      const crystalAsset = must('crystal');
      for (const [idx, uOff] of [
        [0, -1.85],
        [1, 2.05],
      ] as const) {
        grp.add(
          makeGlbMesh(crystalAsset, {
            name: `sandstone-summit-portal-crystal-${idx + 1}`,
            pos: [summitU + uOff, SANDSTONE_TERRACE_SPEC.summitTopY + 0.45, summitLz],
            rot: [0, idx === 0 ? 0.35 : -0.45, 0],
            scale: [0.68, 0.92, 0.68],
            castShadow: false,
            receiveShadow: true,
          }),
        );
      }
      this.instancedElementsCount += 2;
      addContactShadow(5.4, -7.2, 6.2, 4.8);
    }

    // (5) cave-opening -> sculpted REF6 faceted periwinkle-slate massif + tiered angular rock blocks + glowing pink crystal
    {
      const grp = makeAnchorContainer('cave-opening');
      grp.add(
        makeGlbMesh(must('cave-glow'), {
          name: 'cave-opening-glb',
          pos: [-0.30, 0.96, -1.55],
          rot: [0, -Math.PI * 0.23, 0],
          scale: [5.9, 5.7, 5.8],
        }),
      );
      // Chunky, multi-tiered angular rock blocks & stepped ledges (replaces wide stretched grey plates!)
      const ledgeGroups: Array<{ variant: number; items: InstanceTransform[] }> = [
        {
          variant: 0,
          items: [
            { x: -3.25, y: -0.18, z: 0.18, rotY: 0.34, rotX: 0.06, rotZ: -0.07, sx: 2.15, sy: 1.28, sz: 2.05 },
            { x: -0.25, y: 0.56, z: -3.35, rotY: -0.32, rotX: -0.06, rotZ: 0.05, sx: 2.85, sy: 2.10, sz: 2.45 },
            // Solid foundation plinth sealing beneath the cave floor & right arch footing
            { x: 0.15, y: -0.26, z: -1.35, rotY: -0.22, rotX: 0.03, rotZ: 0.03, sx: 3.75, sy: 2.15, sz: 3.45 },
          ],
        },
        {
          variant: 2,
          items: [
            { x: -1.75, y: 0.24, z: -1.55, rotY: -0.24, rotX: 0.05, rotZ: -0.07, sx: 2.45, sy: 1.65, sz: 2.25 },
            { x: 1.42, y: 1.95, z: -4.05, rotY: 0.42, rotX: -0.05, rotZ: 0.06, sx: 2.65, sy: 2.25, sz: 2.35 },
            { x: 2.42, y: -0.16, z: -0.32, rotY: -0.52, rotX: 0.05, rotZ: -0.04, sx: 2.55, sy: 1.88, sz: 2.30 },
          ],
        },
        {
          variant: 5,
          items: [
            { x: -3.05, y: 0.48, z: -3.55, rotY: 0.24, rotX: 0.06, rotZ: -0.05, sx: 2.45, sy: 1.85, sz: 2.20 },
            { x: -1.85, y: -0.20, z: -3.05, rotY: 0.48, rotX: 0.04, rotZ: -0.04, sx: 2.55, sy: 1.52, sz: 2.25 },
            // Accent stepped outcrop breaking the smooth lower-right flank silhouette
            { x: -0.95, y: 0.35, z: 0.85, rotY: -0.78, rotX: 0.08, rotZ: -0.05, sx: 1.75, sy: 1.18, sz: 1.65 },
          ],
        },
      ];
      for (const lg of ledgeGroups) {
        const ledgeGeo = createBoulderGeometry(lg.variant);
        grp.add(
          buildInstancedFromTransforms(
            `cave-opening-rock-ledges-v${lg.variant}`,
            ledgeGeo,
            this.mats.caveApron,
            lg.items,
            { castShadow: true, receiveShadow: true },
          ),
        );
        this.instancedElementsCount += lg.items.length;
      }

      const innerCrystalMat = new THREE.MeshBasicMaterial({
        color: clampRgbHexSaturation(0xd8a8bc, MATERIAL_SATURATION_CAPS.rock),
      });
      innerCrystalMat.userData.colorCategory = 'rock' as MaterialColorCategory;
      innerCrystalMat.userData.maxSaturation = MATERIAL_SATURATION_CAPS.rock;
      const innerCrystal = new THREE.Mesh(must('crystal').geometry, innerCrystalMat);
      innerCrystal.name = 'cave-inner-pink-crystal';
      innerCrystal.position.set(-0.92, 1.65, -1.2);
      innerCrystal.scale.set(0.84, 1.32, 0.84);
      grp.add(innerCrystal);

      const caveLight = new THREE.PointLight(0xd8a4b8, 3.2 * OCEAN_STAR_COLOR_SPEC.emissiveScale, 4.0, 1.8);
      caveLight.position.set(-0.85, 2.0, -1.35);
      grp.add(caveLight);
      addContactShadow(9.4, -2.5, 6.4, 7.0);
    }

    // (6) blob-coral -> blob-green.glb
    {
      const grp = makeAnchorContainer('blob-coral');
      grp.add(
        makeGlbMesh(must('blob-green'), {
          name: 'blob-coral-glb',
          pos: [-0.2, -0.06, -0.15],
          rot: [0, 0.32, 0],
          scale: [2.05, 2.0, 2.05],
        }),
      );
      const p = anchorPlacement('blob-coral');
      addContactShadow(p.pos.x - 0.15, p.pos.z - 0.1, 2.7, 2.4);
    }

    // (7) starfish -> starfish.glb
    {
      const grp = makeAnchorContainer('starfish');
      grp.add(
        makeGlbMesh(must('starfish'), {
          name: 'starfish-glb',
          pos: [0, -0.015, 0],
          rot: [0, 0.35, 0],
          scale: [0.24, 0.24, 0.24],
        }),
      );
      const p = anchorPlacement('starfish');
      addContactShadow(p.pos.x, p.pos.z, 1.15, 1.05, 0.018);
    }

    // (8) ridge-backdrop -> 4-layer sculpted sapphire-blue seabed ridges + abyssal basin + distant coral-orange.glb
    {
      const grp = makeAnchorContainer('ridge-backdrop');
      const ridgeGrp = buildRidgeBackdrop(this.mats);
      if (ridgeGrp.userData?.distantBackdrop) {
        this.distantBackdropMeta = ridgeGrp.userData.distantBackdrop as DistantBackdropMeta;
      }
      grp.add(ridgeGrp);
      grp.add(
        makeGlbMesh(must('coral-orange'), {
          name: 'ridge-distant-orange-coral-glb',
          pos: [-10.8, 6.2, 2.2],
          rot: [0, -0.25, 0],
          scale: [7.8, 7.8, 7.8],
          castShadow: false,
          receiveShadow: false,
        }),
      );
    }

    // ── 2. LAYOUT-DRIVEN INSTANCED GLB BATCHES (100% from src/game/ocean-star.ts, with distance LOD!) ──
    const byKindNonFar = (kind: Placement['kind'], variant?: number) =>
      this.world.placements.filter(
        (p) => p.tier !== 'far' && p.kind === kind && (variant === undefined || p.variant === variant),
      );
    const byKindFar = (kind: Placement['kind']) =>
      this.world.placements.filter((p) => p.tier === 'far' && p.kind === kind);

    // Blue pitted reef rocks: core REF1 rocks use rock-pitted-b.glb; outer mid-lagoon & perimeter ring
    // use sculpted stratified blue-slate archetypes (20x leaner triangles + richer triplanar geological strata!)
    {
      const nearBlueRocks = byKindNonFar('boulder-blue').filter((p) => p.tier === 'near');
      const asset = must('rock-pitted-b');
      const nearTransforms: InstanceTransform[] = nearBlueRocks.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.18,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.15,
        sy: p.scale.y * 1.32,
        sz: p.scale.z * 1.15,
      }));
      addInstancedBatch('rock-pitted-b-glb-instanced', asset.geometry, asset.material, nearTransforms, {
        castShadow: true,
        receiveShadow: true,
        lodDist: 56,
      });
      for (const p of nearBlueRocks) {
        addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.3, p.scale.z * 1.3);
      }

      // Outer mid-lagoon & perimeter blue reef rocks -> 3 stratified sculpted archetypes with mats.boulderBlue
      const midBlueRocks = byKindNonFar('boulder-blue').filter((p) => p.tier === 'mid');
      for (let v = 0; v < 3; v++) {
        const subset = midBlueRocks.filter((p) => p.variant % 3 === v);
        if (!subset.length) continue;
        const geo = createBoulderGeometry(v * 2);
        const transforms: InstanceTransform[] = subset.map((p, idx) => ({
          x: p.pos.x,
          y: p.pos.y - 0.14,
          z: p.pos.z,
          rotY: p.rotY,
          rotX: Math.sin(idx * 1.9 + v) * 0.08,
          rotZ: Math.cos(idx * 1.5 - v) * 0.08,
          sx: p.scale.x * 1.08,
          sy: p.scale.y * 1.16,
          sz: p.scale.z * 1.08,
        }));
        addInstancedBatch(`boulder-blue-outer-v${v}`, geo, this.mats.boulderBlue, transforms, {
          castShadow: true,
          receiveShadow: true,
          lodDist: 92,
        });
        for (const p of subset) {
          addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.4, p.scale.z * 1.4, 0.024, p.rotY);
        }
      }
    }

    // Sculpted stratified seabed boulders (6 distinct rock archetypes with varied slope tilts;
    // foreground-margin rocks z > 7.2 use darkened fgFrameRock for A38 ② 3-tier value framing!)
    for (let v = 0; v < 6; v++) {
      const greyList = byKindNonFar('boulder-grey', v);
      if (!greyList.length) continue;
      const geo = createBoulderGeometry(v);
      const nearGrey = greyList.filter((p) => p.tier === 'near' && p.pos.z <= 7.2);
      const fgGrey = greyList.filter((p) => p.tier === 'near' && p.pos.z > 7.2);
      const midGrey = greyList.filter((p) => p.tier === 'mid');
      if (nearGrey.length) {
        const transforms: InstanceTransform[] = nearGrey.map((p, idx) => ({
          x: p.pos.x,
          y: p.pos.y - 0.10,
          z: p.pos.z,
          rotY: p.rotY,
          rotX: Math.sin(idx * 2.17 + v * 1.3) * 0.09,
          rotZ: Math.cos(idx * 1.73 - v * 0.9) * 0.09,
          sx: p.scale.x,
          sy: p.scale.y,
          sz: p.scale.z,
        }));
        addInstancedBatch(`boulder-grey-v${v}`, geo, this.mats.boulderGrey, transforms, {
          castShadow: true,
          receiveShadow: true,
          lodDist: 64,
        });
        for (const p of nearGrey) addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.85, p.scale.z * 1.75);
      }
      if (fgGrey.length) {
        const transforms: InstanceTransform[] = fgGrey.map((p, idx) => ({
          x: p.pos.x,
          y: p.pos.y - 0.10,
          z: p.pos.z,
          rotY: p.rotY,
          rotX: Math.sin(idx * 2.17 + v * 1.3) * 0.09,
          rotZ: Math.cos(idx * 1.73 - v * 0.9) * 0.09,
          sx: p.scale.x,
          sy: p.scale.y,
          sz: p.scale.z,
        }));
        addInstancedBatch(`boulder-fg-v${v}`, geo, this.mats.fgFrameRock, transforms, {
          castShadow: false,
          receiveShadow: true,
          lodDist: 56,
        });
        for (const p of fgGrey) addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.85, p.scale.z * 1.75);
      }
      if (midGrey.length) {
        const transforms: InstanceTransform[] = midGrey.map((p, idx) => ({
          x: p.pos.x,
          y: p.pos.y - 0.12,
          z: p.pos.z,
          rotY: p.rotY,
          rotX: Math.sin(idx * 2.17 + v * 1.3) * 0.08,
          rotZ: Math.cos(idx * 1.73 - v * 0.9) * 0.08,
          sx: p.scale.x,
          sy: p.scale.y,
          sz: p.scale.z,
        }));
        addInstancedBatch(`boulder-grey-outer-v${v}`, geo, this.mats.boulderGrey, transforms, {
          castShadow: true,
          receiveShadow: true,
          lodDist: 90,
        });
        for (const p of midGrey) {
          addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.85, p.scale.z * 1.75, 0.024, p.rotY);
        }
      }
    }

    // Pink branching corals -> coral-pink.glb (distance LOD preserves REF1 + local neighborhood)
    {
      const asset = must('coral-pink');
      const list = byKindNonFar('pink-coral');
      const transforms: InstanceTransform[] = list.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.08,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.32,
        sy: p.scale.y * 1.38,
        sz: p.scale.z * 1.32,
      }));
      addInstancedBatch('coral-pink-glb-instanced', asset.geometry, asset.material, transforms, {
        castShadow: true,
        receiveShadow: true,
        lodDist: 40,
      });
      for (const p of list) {
        addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.2, p.scale.z * 1.2);
      }
    }

    // Purple branching corals -> coral-purple.glb
    {
      const asset = must('coral-purple');
      const list = byKindNonFar('purple-coral');
      const transforms: InstanceTransform[] = list.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.05,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.22,
        sy: p.scale.y * 1.28,
        sz: p.scale.z * 1.22,
      }));
      addInstancedBatch('coral-purple-glb-instanced', asset.geometry, asset.material, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 40,
      });
      for (const p of list) {
        addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.1, p.scale.z * 1.1);
      }
    }

    // Orange coral tufts -> coral-orange.glb
    {
      const asset = must('coral-orange');
      const list = byKindNonFar('orange-tuft');
      const transforms: InstanceTransform[] = list.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.06,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.08,
        sy: p.scale.y * 1.12,
        sz: p.scale.z * 1.08,
      }));
      addInstancedBatch('orange-tuft-glb-instanced', asset.geometry, asset.material, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 40,
        geometryLod: true,
      });
      for (const p of list) {
        addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.02, p.scale.z * 1.02);
      }
    }

    // Blue glowing corals -> coral-blue.glb
    {
      const asset = must('coral-blue');
      const list = byKindNonFar('blue-coral');
      const transforms: InstanceTransform[] = list.map((p) => ({
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      addInstancedBatch('coral-blue-glb-instanced', asset.geometry, asset.material, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 40,
      });
      for (const p of list) {
        addContactShadow(p.pos.x, p.pos.z, p.scale.x * 0.9, p.scale.z * 0.9);
      }
    }

    // Seaweed / agave crowns -> seaweed-green.glb (current-swaying + LoD)
    {
      const asset = must('seaweed-green');
      const list = byKindNonFar('agave-tuft');
      const transforms: InstanceTransform[] = list.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.06,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.95,
        sy: p.scale.y * 1.95,
        sz: p.scale.z * 1.95,
      }));
      addInstancedBatch('seaweed-green-glb-instanced', asset.geometry, asset.material, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 40,
        geometryLod: true,
      });
      for (const p of list) {
        if (p.tier === 'near' && p.pos.y < 1.2) addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.5, p.scale.z * 1.5);
      }
    }

    // Pastel mushrooms -> mushroom-pink.glb (LoD)
    {
      const asset = must('mushroom-pink');
      const list = byKindNonFar('mushroom-cluster');
      const transforms: InstanceTransform[] = list.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.04,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 0.68,
        sy: p.scale.y * 0.62,
        sz: p.scale.z * 0.68,
      }));
      addInstancedBatch('mushroom-pink-glb-instanced', asset.geometry, asset.material, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 34,
      });
      for (const p of list) {
        if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 0.95, p.scale.z * 0.95, 0.016);
      }
    }

    // Glowing cyan crystals -> crystal.glb
    {
      const asset = must('crystal');
      const list = byKindNonFar('crystal-cluster');
      const transforms: InstanceTransform[] = list.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.05,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.28,
        sy: p.scale.y * 1.28,
        sz: p.scale.z * 1.28,
      }));
      addInstancedBatch('crystal-glb-instanced', asset.geometry, asset.material, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 40,
      });
      for (const p of list) {
        if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.12, p.scale.z * 1.12);
      }
    }

    // ── 2B. FAR-HORIZON SOLID REEF OUTCROPS, CORAL SPIRES & KELP GROVES (r = 48..112m, lean low-poly!) ──
    {
      const farRocks = [...byKindFar('boulder-grey'), ...byKindFar('boulder-blue')];
      if (farRocks.length) {
        const farRockGeo = new THREE.IcosahedronGeometry(1.0, 1);
        const transforms: InstanceTransform[] = farRocks.map((p) => ({
          x: p.pos.x,
          y: p.pos.y + p.scale.y * 0.35,
          z: p.pos.z,
          rotY: p.rotY,
          sx: p.scale.x,
          sy: p.scale.y * 0.9,
          sz: p.scale.z,
        }));
        addInstancedBatch('far-horizon-reefs-instanced', farRockGeo, this.mats.ridgeNear, transforms, {
          castShadow: true,
          receiveShadow: true,
          lodDist: 175,
          battleFade: false,
        });
        for (const p of farRocks) {
          addContactShadow(p.pos.x, p.pos.z, p.scale.x * 2.1, p.scale.z * 2.1, 0.028, p.rotY);
        }
      }
      const farCorals = byKindFar('small-coral');
      if (farCorals.length) {
        const transforms: InstanceTransform[] = farCorals.map((p) => ({
          x: p.pos.x,
          y: p.pos.y,
          z: p.pos.z,
          rotY: p.rotY,
          sx: p.scale.x * 0.34,
          sy: p.scale.y * 0.32,
          sz: p.scale.z * 0.34,
        }));
        addInstancedBatch(
          'far-horizon-corals-instanced',
          buildLandmarkSilhouetteGeometry('coral-forest'),
          this.mats.distantSilhouette,
          transforms,
          { castShadow: false, receiveShadow: false, lodDist: 175, battleFade: false },
        );
      }
      const farKelp = byKindFar('seagrass-blade');
      if (farKelp.length) {
        const transforms: InstanceTransform[] = farKelp.map((p) => ({
          x: p.pos.x,
          y: p.pos.y,
          z: p.pos.z,
          rotY: p.rotY,
          sx: p.scale.x * 0.30,
          sy: p.scale.y * 0.24,
          sz: p.scale.z * 0.30,
        }));
        addInstancedBatch(
          'far-horizon-kelp-instanced',
          buildLandmarkSilhouetteGeometry('kelp-forest'),
          this.mats.distantSilhouette,
          transforms,
          { castShadow: false, receiveShadow: false, lodDist: 175, battleFade: false },
        );
      }
    }

    // ── 3. HIGH-DENSITY SEABED SCATTER (150+ ON-SCREEN: GRASS, SEAGRASS, SMALL CORALS, PEBBLES, CC0 SHELLS) ──

    // Stylized coastal grass & moss tufts
    {
      const transforms: InstanceTransform[] = byKindNonFar('grass-tuft').map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.02,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      const grassLods = buildBladeLods((lod) => createGrassTuftGeometry(undefined, undefined, lod));
      addInstancedBatch('grass-tuft-instanced', grassLods[0].geometry, this.mats.grass, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 38,
        geometryLod: grassLods,
      });
    }

    // 3 Flowing Underwater Seagrass Bands aligned to SEABED_CURRENT_DIR (3 distinct InstancedMesh groups, MAP-PLAN §4)
    // + outer mid-lagoon swaying seagrass/kelp clusters (OS-WORLD)
    {
      this.seagrassBandGroups = 0;
      const bladeLods = buildBladeLods((lod) => createSeagrassBladeGeometry(undefined, undefined, lod));
      const bladeGeo = bladeLods[0].geometry;
      const nonFarSeagrass = byKindNonFar('seagrass-blade');
      for (let bIdx = 0; bIdx < this.world.ecology.seagrassBands.length; bIdx++) {
        const band = this.world.ecology.seagrassBands[bIdx];
        const bandPlacements = nonFarSeagrass.filter((p) => p.bandId === band.id);
        if (!bandPlacements.length) continue;
        const transforms: InstanceTransform[] = bandPlacements.map((p) => ({
          x: p.pos.x,
          y: p.pos.y - 0.03,
          z: p.pos.z,
          rotY: p.rotY,
          sx: p.scale.x,
          sy: p.scale.y,
          sz: p.scale.z,
        }));
        const zoneMat =
          band.zone === 'shallow-shoal'
            ? this.mats.seagrassShallow
            : band.zone === 'deep-reef'
              ? this.mats.seagrassDeep
              : this.mats.seagrassMid;
        addInstancedBatch(`seagrass-band-${bIdx}-${band.id}`, bladeGeo, zoneMat, transforms, {
          castShadow: false,
          receiveShadow: true,
          lodDist: 46,
          geometryLod: bladeLods,
        });
        this.seagrassBandGroups++;
      }
      const outerSeagrass = nonFarSeagrass.filter((p) => !p.bandId);
      if (outerSeagrass.length > 0) {
        const transforms: InstanceTransform[] = outerSeagrass.map((p) => ({
          x: p.pos.x,
          y: p.pos.y - 0.03,
          z: p.pos.z,
          rotY: p.rotY,
          sx: p.scale.x,
          sy: p.scale.y,
          sz: p.scale.z,
        }));
        addInstancedBatch('seagrass-blade-outer-instanced', bladeGeo, this.mats.seagrass, transforms, {
          castShadow: false,
          receiveShadow: true,
          lodDist: 44,
          geometryLod: bladeLods,
        });
      }
    }

    // Small reef coral clusters & sea-fans (across 4 stylized variants)
    {
      const coralMats = [
        this.mats.smallCoralPink,
        this.mats.smallCoralPurple,
        this.mats.smallCoralOrange,
        this.mats.smallCoralCyan,
      ];
      for (let v = 0; v < 4; v++) {
        const list = byKindNonFar('small-coral', v);
        if (!list.length) continue;
        const transforms: InstanceTransform[] = list.map((p) => ({
          x: p.pos.x,
          y: p.pos.y - 0.02,
          z: p.pos.z,
          rotY: p.rotY,
          sx: p.scale.x,
          sy: p.scale.y,
          sz: p.scale.z,
        }));
        addInstancedBatch(`small-coral-v${v}-instanced`, createSmallCoralGeometry(v), coralMats[v], transforms, {
          castShadow: false,
          receiveShadow: true,
          lodDist: 42,
        });
        for (const p of list) {
          if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.15, p.scale.z * 1.15, 0.018, p.rotY);
        }
      }
    }

    // Wet seabed pebbles, rubble & mini reef fragments (4 distinct rock variants)
    for (let v = 0; v < 4; v++) {
      const list = byKindNonFar('pebble', v);
      if (!list.length) continue;
      const transforms: InstanceTransform[] = list.map((p, idx) => ({
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        rotY: p.rotY,
        rotX: Math.sin(idx * 1.9 + v) * 0.14,
        rotZ: Math.cos(idx * 2.3 - v) * 0.14,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      addInstancedBatch(`coastal-pebbles-v${v}-instanced`, createPebbleGeometry(v), this.mats.pebble, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 34,
      });
    }

    // Poly Haven CC0 Seashells (`lambis_shell.glb`) — nestled half-buried in sand with nacreous iridescence (#04)
    {
      const shells = byKindNonFar('seashell');
      const transforms: InstanceTransform[] = shells.map((p, idx) => ({
        x: p.pos.x,
        y: p.pos.y - 0.035,
        z: p.pos.z,
        rotY: p.rotY,
        rotX: Math.sin(idx * 2.13) * 0.14,
        rotZ: Math.cos(idx * 1.81) * 0.14,
        sx: p.scale.x * 0.34,
        sy: p.scale.y * 0.34,
        sz: p.scale.z * 0.34,
      }));
      this.cc0ShellMat = cc0Shell.material;
      addInstancedBatch('cc0-seashells-instanced', cc0Shell.geometry, cc0Shell.material, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 34,
        geometryLod: true,
      });
      for (const p of shells) {
        if (p.tier === 'near') {
          const sx = p.scale.x * 0.34;
          addContactShadow(p.pos.x, p.pos.z, sx * 2.1, sx * 1.9, 0.014, p.rotY);
        }
      }
    }

    // ── 3B. A38 ② DARKENED FOREGROUND FRAMING SILHOUETTE (Reef Rocks + Swaying Kelp/Seagrass) ──
    // Frames the lower-left, lower-right, and bottom edge of the REF1 & free-play views without
    // obstructing the central walkable sand corridor, hero visibility, or camera clearance ray.
    {
      const fgRockSpecs: Array<[number, number, number, number, number, number, number]> = [
        // [x, z, sx, sy, sz, rotY, yOffset]
        // Lower-left framing reef rock wing
        [-3.45, 9.65, 1.72, 1.12, 1.35, 0.42, -0.18],
        [-2.52, 10.45, 1.54, 0.96, 1.24, 1.18, -0.22],
        [-4.55, 8.75, 1.98, 1.46, 1.50, -0.35, -0.15],
        [-1.82, 11.20, 1.32, 0.86, 1.10, 2.05, -0.20],
        // Lower-right framing reef rock wing
        [3.62, 9.55, 1.78, 1.14, 1.38, -0.54, -0.18],
        [2.68, 10.48, 1.58, 0.98, 1.24, -1.25, -0.20],
        [4.72, 8.65, 2.02, 1.48, 1.52, 0.62, -0.14],
        [2.02, 11.15, 1.38, 0.90, 1.14, -2.12, -0.18],
        // Subtle low dark foreground sill rocks flanking the very bottom edge (center open for hero & sand)
        [-1.06, 11.55, 1.18, 0.72, 0.96, 0.82, -0.22],
        [1.22, 11.50, 1.22, 0.74, 0.98, -0.95, -0.22],
      ];
      const fgRockTransforms: InstanceTransform[] = fgRockSpecs.map(([x, z, sx, sy, sz, rotY, yOff], i) => ({
        x,
        y: terrainHeightAt(x, z) + yOff,
        z,
        rotY,
        rotX: Math.sin(i * 1.7) * 0.10,
        rotZ: Math.cos(i * 1.3) * 0.08,
        sx,
        sy,
        sz,
      }));
      addInstancedBatch('fg-frame-rocks-instanced', createBoulderGeometry(1), this.mats.fgFrameRock, fgRockTransforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 48,
      });

      const fgSeagrassSpecs: Array<[number, number, number, number, number]> = [
        // [x, z, scaleXZ, scaleY, rotY] — left wing tall silhouetted kelp/seagrass
        [-3.85, 9.20, 1.45, 1.95, 0.25],
        [-3.15, 9.85, 1.35, 1.72, 1.12],
        [-2.42, 10.55, 1.22, 1.48, 2.04],
        [-4.30, 8.55, 1.55, 2.15, -0.45],
        [-2.85, 9.35, 1.28, 1.55, 0.78],
        [-1.92, 10.95, 1.15, 1.26, 1.65],
        [-1.45, 11.35, 1.05, 1.08, 2.45],
        [-3.55, 10.25, 1.38, 1.68, -1.02],
        // right wing tall silhouetted kelp/seagrass
        [3.95, 9.15, 1.48, 1.98, -0.35],
        [3.25, 9.80, 1.36, 1.75, -1.18],
        [2.52, 10.52, 1.24, 1.50, -2.02],
        [4.42, 8.50, 1.58, 2.20, 0.55],
        [2.95, 9.25, 1.30, 1.58, -0.82],
        [2.02, 10.92, 1.16, 1.28, -1.58],
        [1.55, 11.30, 1.06, 1.10, -2.38],
        [3.62, 10.22, 1.40, 1.72, 1.05],
        // subtle bottom-edge dark fronds framing lower margin
        [-0.85, 11.55, 0.96, 0.92, 0.44],
        [0.98, 11.52, 0.98, 0.94, -0.62],
      ];
      const fgSeagrassTransforms: InstanceTransform[] = fgSeagrassSpecs.map(([x, z, sXZ, sY, rotY]) => ({
        x,
        y: terrainHeightAt(x, z) - 0.08,
        z,
        rotY,
        sx: sXZ,
        sy: sY,
        sz: sXZ,
      }));
      addInstancedBatch(
        'fg-frame-seagrass-instanced',
        createSeagrassBladeGeometry(),
        this.mats.fgFrameSeagrass,
        fgSeagrassTransforms,
        {
          castShadow: false,
          receiveShadow: false,
          lodDist: 48,
        },
      );
    }

    // ── 4. REF2 (25%) & REF4 (10%) DISTANT SCENIC REEF LAYERS (all 5 distant GLBs) ──
    {
      const vistaGroup = new THREE.Group();
      vistaGroup.name = 'ocean-star-distant-vistas';

      vistaGroup.add(
        makeGlbMesh(must('arch-large'), {
          name: 'vista-arch-large-glb',
          pos: [-19.0, -0.4, -18.8],
          rot: [0, 0.52, 0],
          scale: [9.2, 9.2, 9.2],
          castShadow: true,
          receiveShadow: true,
        }),
      );
      vistaGroup.add(
        makeGlbMesh(must('arch-small'), {
          name: 'vista-arch-small-glb',
          pos: [-9.2, 0.0, -17.2],
          rot: [0, 0.22, 0],
          scale: [5.0, 5.0, 5.0],
          castShadow: true,
          receiveShadow: true,
        }),
      );
      vistaGroup.add(
        makeGlbMesh(must('gate-ruin'), {
          name: 'vista-gate-ruin-glb',
          pos: [19.8, 0.2, -12.5],
          rot: [0, -0.78, 0],
          scale: [6.4, 6.4, 6.4],
          castShadow: true,
          receiveShadow: true,
        }),
      );
      vistaGroup.add(
        makeGlbMesh(must('plateau-round'), {
          name: 'vista-plateau-round-glb',
          pos: [-13.5, 0.1, -12.8],
          rot: [0, 0.4, 0],
          scale: [4.6, 4.6, 4.6],
          castShadow: true,
          receiveShadow: true,
        }),
      );
      vistaGroup.add(
        makeGlbMesh(must('cave-crystal'), {
          name: 'vista-cave-crystal-glb',
          pos: [15.4, 0.0, 5.8],
          rot: [0, -1.9, 0],
          scale: [4.8, 4.8, 4.8],
          castShadow: true,
          receiveShadow: true,
        }),
      );

      root.add(vistaGroup);
    }

    // ── 4B. FULL 360° 4-LAYER VOLUMETRIC TERRAIN HORIZON + REAL GLB MOUNTAIN PEAKS + TALUS SCREE FEET (A47) ──
    {
      const expandedHorizon: ExpandedHorizonResult = buildExpanded360Horizon(this.mats);
      this.expandedHorizonMeta = {
        layers: expandedHorizon.layerCount,
        arches: expandedHorizon.archCount,
        silhouettes: expandedHorizon.silhouetteFeatureCount,
      };
      root.add(expandedHorizon.group);

      // Real 3D GLB rock mountain crags & terraced mesa peaks rooted deeply into the outer volumetric terrain flanks
      // (strictly sunk well below local seabed/terrain height so ZERO rock undersides ever float!)
      const peakRng = mulberry32(4709);
      const pittedPeakAsset = must('rock-pitted-b');
      const plateauPeakAsset = must('plateau-a');
      const pittedPeakTransforms: InstanceTransform[] = [];
      const plateauPeakTransforms: InstanceTransform[] = [];

      const realPeakRingSpecs: Array<{ count: number; rMin: number; rMax: number; scMin: number; scMax: number }> = [
        { count: 14, rMin: 44, rMax: 64, scMin: 11.0, scMax: 15.5 },
        { count: 10, rMin: 70, rMax: 92, scMin: 13.5, scMax: 18.0 },
      ];
      let pkIdx = 0;
      for (const spec of realPeakRingSpecs) {
        for (let i = 0; i < spec.count; i++) {
          const ang = ((i + (peakRng() - 0.5) * 0.42) / spec.count) * Math.PI * 2;
          const dist = spec.rMin + peakRng() * (spec.rMax - spec.rMin);
          const wx = Math.sin(ang) * dist;
          const wz = 6.0 + Math.cos(ang) * dist;
          // Preserve open REF1 northern center canyon & extended stair corridor
          if (wz < -10 && Math.abs(wx) < 26) continue;
          if (wx > 6 && wx < 42 && wz < -8 && wz > -44) continue;
          const sc = spec.scMin + peakRng() * (spec.scMax - spec.scMin);
          const sy = sc * (0.85 + peakRng() * 0.35);
          // Root solidly below terrain floor so mountain peaks always emerge organically from the seabed!
          const baseY = Math.min(terrainHeightAt(wx, wz) - sy * 0.38, 1.8);
          const tr: InstanceTransform = {
            x: wx,
            y: baseY,
            z: wz,
            rotY: peakRng() * Math.PI * 2,
            rotX: (peakRng() - 0.5) * 0.08,
            rotZ: (peakRng() - 0.5) * 0.08,
            sx: sc * (0.95 + peakRng() * 0.3),
            sy,
            sz: sc * (0.95 + peakRng() * 0.3),
          };
          if (pkIdx++ % 3 === 0) {
            plateauPeakTransforms.push(tr);
          } else {
            pittedPeakTransforms.push(tr);
          }
        }
      }
      // Two monumental grounded real GLB rock peaks flanking far-NW and far-NE mountain shoulders
      pittedPeakTransforms.push(
        { x: -34.0, y: -1.8, z: -26.0, rotY: 0.55, sx: 14.0, sy: 14.5, sz: 13.5 },
        { x: 42.0, y: -1.5, z: -34.0, rotY: -0.72, sx: 15.0, sy: 14.2, sz: 14.0 },
      );

      addInstancedBatch(
        'distant-mountain-glb-pitted-peaks',
        pittedPeakAsset.geometry,
        this.mats.ridgeNear,
        pittedPeakTransforms,
        { castShadow: false, receiveShadow: true, lodDist: 220, geometryLod: true, battleFade: false },
      );
      addInstancedBatch(
        'distant-mountain-glb-plateau-mesas',
        plateauPeakAsset.geometry,
        this.mats.horizonNear,
        plateauPeakTransforms,
        { castShadow: false, receiveShadow: true, lodDist: 220, geometryLod: true, battleFade: false },
      );
      this.distantRealPeakCount = pittedPeakTransforms.length + plateauPeakTransforms.length;

      // Talus scree boulder fields (碎石坡脚) rooted along the concave base aprons of the outer mountain rings
      const screeGeo = createBoulderGeometry(1);
      const screeTransforms: InstanceTransform[] = [];
      for (let i = 0; i < 64; i++) {
        const ang = ((i + (peakRng() - 0.5) * 0.7) / 64) * Math.PI * 2;
        const dist = 42.0 + peakRng() * 20.0;
        const wx = Math.sin(ang) * dist;
        const wz = 6.0 + Math.cos(ang) * dist;
        if (wz < -10 && Math.abs(wx) < 20) continue;
        if (wx > 6 && wx < 38 && wz < -8 && wz > -40) continue;
        const sc = 1.6 + peakRng() * 3.2;
        const baseY = terrainHeightAt(wx, wz) - sc * 0.28;
        screeTransforms.push({
          x: wx,
          y: baseY,
          z: wz,
          rotY: peakRng() * Math.PI * 2,
          rotX: (peakRng() - 0.5) * 0.28,
          rotZ: (peakRng() - 0.5) * 0.28,
          sx: sc * (0.9 + peakRng() * 0.45),
          sy: sc * (0.55 + peakRng() * 0.35),
          sz: sc * (0.85 + peakRng() * 0.4),
        });
      }
      addInstancedBatch('distant-talus-scree-instanced', screeGeo, this.mats.horizonNear, screeTransforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 185,
        battleFade: false,
      });
      this.distantTalusScreeCount = screeTransforms.length;
    }

    // ── 4C. 18 EXPLORABLE PROXIMITY-LOD LANDMARKS (Far Silhouette <-> Near Full Real 3D Geometry!) ──
    {
      const proxGroup = new THREE.Group();
      proxGroup.name = 'ocean-star-proximity-landmarks';

      const silhouetteCache = new Map<ProximityLandmarkSpec['kind'], THREE.BufferGeometry>();
      const getSilGeo = (kind: ProximityLandmarkSpec['kind']) => {
        let g = silhouetteCache.get(kind);
        if (!g) {
          g = buildLandmarkSilhouetteGeometry(kind);
          silhouetteCache.set(kind, g);
        }
        return g;
      };
      const kelpBladeGeo = createSeagrassBladeGeometry();
      const smallCoralGeo = createSmallCoralGeometry(0);

      for (const lm of this.world.proximityLandmarks) {
        const container = new THREE.Group();
        container.name = `proximity-landmark-${lm.id}`;
        container.position.set(lm.pos.x, lm.pos.y, lm.pos.z);
        container.rotation.y = lm.rotY;

        // (A) Far 3D silhouette proxy (shown when camera dist > lm.switchDist — casts full-map shadow too! #18)
        const farMesh = new THREE.Mesh(getSilGeo(lm.kind), this.mats.distantSilhouette);
        farMesh.name = `${lm.id}-far-silhouette`;
        farMesh.scale.setScalar(lm.scale);
        farMesh.castShadow = true;
        farMesh.receiveShadow = true;
        container.add(farMesh);

        // Full-map grounded contact shadow for every outer proximity landmark (#18)
        addContactShadow(lm.pos.x, lm.pos.z, 7.6 * lm.scale, 6.8 * lm.scale, 0.032, lm.rotY);

        // (B) Full detailed real 3D geometry (shown when player/camera approaches within lm.switchDist!)
        const nearGroup = new THREE.Group();
        nearGroup.name = `${lm.id}-near-real-geometry`;
        const s = lm.scale;

        if (lm.kind === 'reef-arch') {
          nearGroup.add(
            makeGlbMesh(must('arch-large'), {
              name: `${lm.id}-arch-glb`,
              pos: [0, -0.25, 0],
              scale: [7.6 * s, 7.4 * s, 7.4 * s],
              castShadow: true,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('coral-pink'), {
              pos: [-2.8 * s, 0.2, 0.9 * s],
              rot: [0, 0.6, 0],
              scale: 1.45 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('coral-blue'), {
              pos: [2.9 * s, 0.15, -0.6 * s],
              rot: [0, -0.5, 0],
              scale: 1.4 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
        } else if (lm.kind === 'coral-forest') {
          nearGroup.add(
            makeGlbMesh(must('coral-orange'), {
              name: `${lm.id}-coral-main-glb`,
              pos: [0, -0.1, 0],
              scale: [5.4 * s, 5.6 * s, 5.2 * s],
              castShadow: true,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('coral-pink'), {
              pos: [-2.1 * s, -0.05, 1.1 * s],
              rot: [0, 0.8, 0],
              scale: 2.1 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('coral-purple'), {
              pos: [2.0 * s, -0.05, -0.9 * s],
              rot: [0, -0.7, 0],
              scale: 1.95 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('coral-blue'), {
              pos: [-0.8 * s, -0.05, -1.7 * s],
              rot: [0, 1.4, 0],
              scale: 1.65 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
        } else if (lm.kind === 'kelp-forest') {
          const kelpOffsets: Array<[number, number, number, number]> = [
            [0, 0, 3.6, 0.2],
            [-1.8, 1.1, 2.9, 1.1],
            [1.9, -0.9, 3.1, -0.8],
            [-1.2, -1.6, 2.6, 2.1],
            [1.4, 1.5, 2.5, -1.5],
          ];
          for (const [kx, kz, ksc, kry] of kelpOffsets) {
            nearGroup.add(
              makeGlbMesh(must('seaweed-green'), {
                pos: [kx * s, -0.08, kz * s],
                rot: [0, kry, 0],
                scale: ksc * s,
                castShadow: false,
                receiveShadow: true,
              }),
            );
          }
          // Swaying kelp ribbons woven among the crowns
          const bladeMesh = new THREE.Mesh(kelpBladeGeo, this.mats.seagrass);
          bladeMesh.scale.set(2.4 * s, 3.6 * s, 2.4 * s);
          nearGroup.add(bladeMesh);
        } else if (lm.kind === 'ruin-gate') {
          nearGroup.add(
            makeGlbMesh(must('gate-ruin'), {
              name: `${lm.id}-gate-glb`,
              pos: [0, -0.1, 0],
              scale: [6.4 * s, 6.4 * s, 6.4 * s],
              castShadow: true,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('crystal'), {
              pos: [-2.1 * s, 0.0, 0.8 * s],
              rot: [0, 0.5, 0],
              scale: 1.55 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('coral-purple'), {
              pos: [2.2 * s, 0.0, -0.5 * s],
              rot: [0, -0.6, 0],
              scale: 1.45 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
        } else if (lm.kind === 'crystal-reef') {
          nearGroup.add(
            makeGlbMesh(must('cave-crystal'), {
              name: `${lm.id}-cave-crystal-glb`,
              pos: [0, -0.1, 0],
              scale: [4.8 * s, 4.8 * s, 4.8 * s],
              castShadow: true,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('crystal'), {
              pos: [-1.4 * s, 0.1, 1.5 * s],
              rot: [0, 0.4, 0],
              scale: 1.9 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('coral-blue'), {
              pos: [1.8 * s, 0.05, 1.1 * s],
              rot: [0, -0.9, 0],
              scale: 1.5 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
        } else {
          // rock-spire
          nearGroup.add(
            makeGlbMesh(must('plateau-round'), {
              name: `${lm.id}-spire-glb`,
              pos: [0, -0.15, 0],
              scale: [5.2 * s, 5.8 * s, 5.2 * s],
              castShadow: true,
              receiveShadow: true,
            }),
          );
          nearGroup.add(
            makeGlbMesh(must('coral-pink'), {
              pos: [0.4 * s, 2.2 * s, 0.3 * s],
              rot: [0, 0.7, 0],
              scale: 1.8 * s,
              castShadow: false,
              receiveShadow: true,
            }),
          );
          const scMesh = new THREE.Mesh(smallCoralGeo, this.mats.smallCoralCyan);
          scMesh.position.set(-1.3 * s, 0.2, 1.2 * s);
          scMesh.scale.setScalar(1.4 * s);
          nearGroup.add(scMesh);
        }

        nearGroup.visible = false;
        farMesh.visible = true;
        container.add(nearGroup);
        proxGroup.add(container);
        if (lm.kind === 'coral-forest' || lm.kind === 'kelp-forest' || lm.kind === 'rock-spire') {
          this.battleLandmarks.push(container);
        }

        this.proximityLodEntries.push({
          spec: lm,
          nearGroup,
          farMesh,
          mode: 'far-silhouette',
          lastDistM: Math.hypot(lm.pos.x - this.world.spawn.x, lm.pos.z - this.world.spawn.z),
        });
      }

      root.add(proxGroup);
      // Sync initial proximity-LOD & terrain-chunk LOD immediately around spawn
      this.updateLod(new THREE.Vector3(this.world.spawn.x, this.world.spawn.y + 2.0, this.world.spawn.z));
    }

    // ── 5. DUAL-BATCH CONTACT SHADOW / SEAM AO DECALS (adapted from web3A/contactShadow.ts — strictly 2 draw calls!) ──
    {
      this.contactShadowResult?.dispose();
      const linearSeams = buildDefaultOceanStarLinearSeams();
      const cs = createOceanStarContactShadows(radialContactSpecs, linearSeams);
      this.contactShadowResult = cs;
      root.add(cs.group);
      this.contactShadowCount = cs.totalCount;
    }

    this.shallowGroup.add(root);

    // Cache static hero-landmark & solid outer proximity-landmark meshes with world AABBs for fast secondary raycast occlusion
    this.group.updateMatrixWorld(true);
    this.camOccluderEntries.length = 0;
    const occluderNames = new Set([
      'pitted-cliff-glb',
      'emblem-slab-glb',
      'orange-coral-glb',
      'sandstone-terrace-monolithic',
      'cave-opening-glb',
      'blob-coral-glb',
    ]);
    const registerOccluder = (object: THREE.Object3D) => {
      if (!(object instanceof THREE.Mesh)) return;
      const box = new THREE.Box3().setFromObject(object);
      if (box.isEmpty()) return;
      // Build the resident indices behind the loading screen.
      this.cameraMeshTree(object);
      this.camOccluderEntries.push({ mesh: object, box });
    };
    root.traverse((object) => {
      if (occluderNames.has(object.name)) registerOccluder(object);
    });
    for (const entry of this.proximityLodEntries) {
      if (
        entry.spec.kind === 'rock-spire' ||
        entry.spec.kind === 'crystal-reef' ||
        entry.spec.kind === 'reef-arch' ||
        entry.spec.kind === 'ruin-gate'
      ) {
        entry.nearGroup.traverse(registerOccluder);
      }
    }
    registerSceneStreaming(
      this.streaming, root, this.waterSurfaceDome, this.world, glbMap, cc0Shell,
      new Map(this.lodBatches.map((batch) => [batch.mesh, batch])),
      new Set(this.camOccluderEntries.map((entry) => entry.mesh)),
    );
  }

  private animateUnderwaterLife(time: number, dt = 0): void {
    const d = this.animDummy;
    const bounds = this.tmpSphere;
    const { bubbles, fish, particles } = this.quality.density;
    const life = this.activeDeep ? this.deepLook : undefined;
    // 1) Update all per-biome A29 Fresnel bubble chain groups (reef crevices & sand vents)
    for (const grp of life?.bubbles.groups ?? this.bubbleGroups) {
      grp.instances.begin();
      if (!this.mainInstanceView.intersectsBox(grp.bounds)) {
        grp.instances.end();
        continue;
      }
      const count = Math.floor(grp.items.length * bubbles);
      for (let i = 0; i < count; i++) {
        const b = grp.items[Math.floor(i / bubbles)];
        const frac = (((time * b.speed) / b.spanY + b.phase) % 1 + 1) % 1;
        const y = b.minY + frac * b.spanY;

        // Narrow emergence right out of reef crevice / sand vent, widening smoothly as bubbles sway upward
        const swayEnv = 0.14 + 0.86 * Math.min(1, Math.pow(frac * 2.4, 0.72));
        const ang1 = time * b.swayFreq + b.swayPhase;
        const ang2 = time * b.swayFreq * 1.73 + b.swayPhase * 2.13;
        const swayX = (Math.sin(ang1) + 0.32 * Math.sin(ang2)) * b.swayAmp * swayEnv;
        const swayZ = (Math.cos(ang1 * 0.87 + 0.6) + 0.28 * Math.cos(ang2 * 0.91)) * b.swayAmp * 0.78 * swayEnv;
        const x = b.ventX + b.mouthJitterX * (0.45 + 0.55 * swayEnv) + swayX;
        const z = b.ventZ + b.mouthJitterZ * (0.45 + 0.55 * swayEnv) + swayZ;

        // Smooth birth expansion at crevice mouth & gentle dissolution near water surface
        const birthScale = Math.min(1, 0.30 + frac * 10.0);
        const lifeAlpha = Math.min(1, frac * 11.0) * Math.min(1, (1 - frac) * 6.5);
        // Slight pressure expansion as bubble rises toward surface
        const r = b.radius * (0.88 + frac * 0.28) * birthScale;

        // Non-spherical oblate deformation + capillary breathing wobble (volume-preserving)
        const cap1 = Math.sin(time * (3.2 + b.swayFreq * 0.8) + b.seed) * b.wobbleAmp;
        const cap2 = Math.cos(time * (2.6 + b.swayFreq * 0.65) + b.seed * 1.7) * b.wobbleAmp * 0.75;
        const xzStretch = 1.0 / Math.sqrt(Math.max(0.55, b.oblateY));
        const sx = Math.max(0.001, r * xzStretch * (1.0 + cap1));
        const sy = Math.max(0.001, r * b.oblateY * (1.0 - cap1 * 0.85));
        const sz = Math.max(0.001, r * xzStretch * (1.0 + cap2));
        bounds.center.set(x, y, z);
        bounds.radius = Math.max(sx, sy, sz) * (1 + 1.22 * b.deformAmp);
        if (!this.mainInstanceView.intersectsSphere(bounds)) continue;

        // Gentle aerodynamic tilt leaning into instantaneous horizontal sway velocity
        const velX = Math.cos(ang1) * b.swayAmp * swayEnv;
        const velZ = -Math.sin(ang1 * 0.87 + 0.6) * b.swayAmp * 0.78 * swayEnv;
        d.position.set(x, y, z);
        d.rotation.set(clamp(velZ * 0.45, -0.22, 0.22), b.seed * 0.5, clamp(-velX * 0.45, -0.22, 0.22));
        d.scale.set(sx, sy, sz);
        d.updateMatrix();
        grp.instances.append(d.matrix, b.seed, b.deformAmp, b.tier * 0.5, lifeAlpha);
      }
      grp.instances.end();
    }

    // Subtle swirling sand-dust / silt disturbance around bubble emission vents
    const sandDust = life?.bubbles.sandDust ?? this.bubbleSandDust;
    const sandPuffs = life?.bubbles.sandPuffs ?? this.bubbleSandPuffs;
    sandDust.begin();
    const puffCount = Math.floor(sandPuffs.length * particles);
    for (let i = 0; i < puffCount; i++) {
      const p = sandPuffs[Math.floor(i / particles)];
      const frac = (((time * p.speed + p.phase) % 1) + 1) % 1;
      const spread = Math.pow(frac, 0.75) * p.driftRadius;
      const swirlAng = p.driftAngle + frac * 1.4 + Math.sin(time * 1.2 + p.seed * 6.28) * 0.35;
      const px = p.ventX + Math.cos(swirlAng) * spread;
      const pz = p.ventZ + Math.sin(swirlAng) * spread;
      const py = p.ventY + 0.03 + frac * p.riseHeight;
      const lifeAlpha = Math.sin(frac * Math.PI) * (1.0 - frac * 0.35);
      const curSize = p.size * (0.65 + frac * 1.15);
      bounds.center.set(px, py, pz);
      bounds.radius = curSize * Math.SQRT1_2;
      if (!this.mainInstanceView.intersectsSphere(bounds)) continue;

      d.position.set(px, py, pz);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      sandDust.append(d.matrix, lifeAlpha, p.seed, p.kind === 'crevice' ? 1 : 0, curSize);
    }
    sandDust.end();

    // 2) Update all 3 fixed closed-loop fish schools with smooth player-approach scatter
    const heroRef = this.heroInitialized ? this.heroPos : this.walker;
    const scatterInAlpha = dt > 0 ? expDampAlpha(dt, 0.16) : 1.0;
    const regroupAlpha = dt > 0 ? expDampAlpha(dt, 0.95) : 1.0;

    for (const school of life?.fish.schools ?? this.fishSchools) {
      school.instances.main.begin();
      school.instances.reflection.begin();
      const count = Math.floor(school.fish.length * fish);
      for (let member = 0; member < count; member++) {
        const i = Math.floor(member / fish);
        const f = school.fish[i];
        const nominal = evaluateFishLoopPos(school.spec, f.indexInSchool, time);
        const targetScatter = evaluateFishScatterOffset(
          nominal,
          heroRef,
          school.spec.scatterRadius,
          school.spec.scatterStrength,
        );
        const scatterMag = Math.hypot(targetScatter.x, targetScatter.y, targetScatter.z);
        const alpha = scatterMag > 0.05 ? scatterInAlpha : regroupAlpha;
        f.scatterX += (targetScatter.x - f.scatterX) * alpha;
        f.scatterY += (targetScatter.y - f.scatterY) * alpha;
        f.scatterZ += (targetScatter.z - f.scatterZ) * alpha;
        f.scattered = Math.hypot(f.scatterX, f.scatterY, f.scatterZ) > 0.18;

        const x = nominal.x + f.scatterX;
        const y = nominal.y + f.scatterY;
        const z = nominal.z + f.scatterZ;

        // Orient smoothly along actual swimming/darting velocity vector
        let vx = x - f.lastX;
        let vz = z - f.lastZ;
        f.lastX = x;
        f.lastZ = z;
        d.position.set(x, y, z);
        const passes = this.visibleFishPasses(f.scale);
        if (!passes) continue;
        if (Math.hypot(vx, vz) < 1e-4) {
          const nextNom = evaluateFishLoopPos(school.spec, f.indexInSchool, time + 0.05);
          vx = nextNom.x - nominal.x;
          vz = nextNom.z - nominal.z;
        }
        const yaw = Math.atan2(-vz, vx);
        const tailFreq = f.scattered ? 9.5 : 3.8;
        d.rotation.set(0, yaw, Math.sin(time * tailFreq + f.phase) * (f.scattered ? 0.16 : 0.08));
        d.scale.set(f.scale, f.scale * 0.92, f.scale);
        this.submitVisibleFish(school.instances, i, passes);
      }
      school.instances.main.end();
      school.instances.reflection.end();
    }
    // 3) Update schooling small fish / reef fry (one compact buffer per view)
    const fryBuffers = life?.smallFish.buffers ?? this.smallFishBuffers;
    const fryItems = life?.smallFish.items ?? this.smallFishItems;
    fryBuffers.main.begin();
    fryBuffers.reflection.begin();
    const fryCount = Math.floor(fryItems.length * fish);
    for (let member = 0; member < fryCount; member++) {
      const i = Math.floor(member / fish);
      const sf = fryItems[i];
      const p = evaluateSmallFishPos(sf.shoal, sf.indexInShoal, time);
      let vx = p.x - sf.lastX;
      let vz = p.z - sf.lastZ;
      sf.lastX = p.x;
      sf.lastZ = p.z;
      d.position.set(p.x, p.y, p.z);
      const passes = this.visibleFishPasses(sf.scale);
      if (!passes) continue;
      if (Math.hypot(vx, vz) < 1e-4) {
        const nextP = evaluateSmallFishPos(sf.shoal, sf.indexInShoal, time + 0.04);
        vx = nextP.x - p.x;
        vz = nextP.z - p.z;
      }
      const yaw = Math.atan2(-vz, vx);
      const bank = Math.sin(time * 5.2 + sf.indexInShoal * 0.8 + sf.shoal.phaseOffset) * 0.14;
      d.rotation.set(0, yaw, bank);
      d.scale.set(sf.scale, sf.scale, sf.scale);
      this.submitVisibleFish(fryBuffers, i, passes);
    }
    fryBuffers.main.end();
    fryBuffers.reflection.end();
    if (life) return;

    // 4) Update translucent pulsing drifting jellyfish (18 in 1 InstancedMesh, A38 ④)
    this.jellyfishInstances.begin();
    for (let i = 0; i < this.jellyfishSpecs.length; i++) {
      const jf = this.jellyfishSpecs[i];
      const p = evaluateJellyfishPos(jf, time);
      bounds.center.set(p.x, p.y, p.z);
      bounds.radius = this.jellyfishRadius * jf.scale;
      if (!this.mainInstanceView.intersectsSphere(bounds) &&
          !(this.quality.reflectionSize && this.reflectionInstanceView.intersectsSphere(bounds))) continue;
      this.jellyfishInstances.appendSource(this.jellyfishMatrix(jf, p, time), i);
    }
    this.jellyfishInstances.end();

    // 5) Update suspended undulating algae ribbons (44 in 1 InstancedMesh, A38 ④)
    this.algaeRibbonInstances.begin();
    for (let i = 0; i < this.algaeRibbonSpecs.length; i++) {
      const ar = this.algaeRibbonSpecs[i];
      const p = evaluateAlgaeRibbonPos(ar, time);
      bounds.center.set(p.x, p.y, p.z);
      bounds.radius = this.algaeRibbonRadius * Math.max(ar.length, ar.width * 2.2, 1);
      if (!this.mainInstanceView.intersectsSphere(bounds) &&
          !(this.quality.reflectionSize && this.reflectionInstanceView.intersectsSphere(bounds))) continue;
      this.algaeRibbonInstances.appendSource(this.algaeRibbonMatrix(ar, p, time), i);
    }
    this.algaeRibbonInstances.end();
  }

  private jellyfishMatrix(jf: JellyfishSpec, position: Vec3, time: number): THREE.Matrix4 {
    const d = this.animDummy;
    d.position.copy(position);
    d.rotation.set(Math.sin(time * 0.65 + jf.phase) * 0.14,
      time * 0.16 + jf.phase, Math.cos(time * 0.52 + jf.phase * 1.2) * 0.14);
    d.scale.setScalar(jf.scale);
    d.updateMatrix();
    return d.matrix;
  }

  private algaeRibbonMatrix(ar: AlgaeRibbonSpec, position: Vec3, time: number): THREE.Matrix4 {
    const d = this.animDummy;
    const flowYaw = Math.atan2(-SEABED_CURRENT_DIR.z, SEABED_CURRENT_DIR.x);
    d.position.copy(position);
    d.rotation.set(Math.cos(time * 0.7 + ar.phase * 1.3) * 0.24,
      flowYaw + Math.sin(time * 0.4 + ar.phase) * 0.32, Math.sin(time * 0.9 + ar.phase) * 0.35);
    d.scale.set(ar.length, ar.width * 2.2, 1);
    d.updateMatrix();
    return d.matrix;
  }

  private visibleFishPasses(scale: number): number {
    // The fish bounds cover both their rotated body and the vertex shader's tail sweep.
    this.tmpSphere.set(this.animDummy.position, 0.75 * scale);
    const main = this.mainInstanceView.intersectsSphere(this.tmpSphere);
    const reflection = this.quality.reflectionSize !== null && this.reflectionInstanceView.intersectsSphere(this.tmpSphere);
    return Number(main) | (Number(reflection) << 1);
  }

  private submitVisibleFish(instances: FishPassBuffers, member: number, passes: number): void {
    this.animDummy.updateMatrix();
    if (passes & 1) instances.main.appendSource(this.animDummy.matrix, member);
    if (passes & 2) instances.reflection.appendSource(this.animDummy.matrix, member);
  }

  /**
   * Smoothly blend lighting intensity, sun/hemi color, fog color/density, water-column tint,
   * and East Cliff volumetric god rays according to active 4-biome weights (MAP-PLAN §1).
   * Pure `core` weights reproduce the exact REF5/REF6-calibrated baseline with zero drift.
   */
  private applyBiomeAtmosphere(w: BiomeWeights): void {
    if (this.activeDeep) return;
    const core = BIOME_SPECS.core;
    const north = BIOME_SPECS.north;
    const east = BIOME_SPECS.east;
    const south = BIOME_SPECS.south;

    // Normalize weights
    const sum = Math.max(1e-5, w.core + w.north + w.east + w.south);
    const wc = w.core / sum;
    const wn = w.north / sum;
    const we = w.east / sum;
    const ws = w.south / sum;

    this.activeBiomeWeights = { core: wc, north: wn, east: we, south: ws };
    let dom: BiomeId = 'core';
    let best = wc;
    if (wn > best) {
      dom = 'north';
      best = wn;
    }
    if (we > best) {
      dom = 'east';
      best = we;
    }
    if (ws > best) dom = 'south';
    this.activeBiomeId = dom;

    const mixColor = (target: THREE.Color, cHex: number, nHex: number, eHex: number, sHex: number) => {
      let r = 0;
      let g = 0;
      let b = 0;
      this.tmpColorA.setHex(cHex);
      r += this.tmpColorA.r * wc;
      g += this.tmpColorA.g * wc;
      b += this.tmpColorA.b * wc;
      this.tmpColorA.setHex(nHex);
      r += this.tmpColorA.r * wn;
      g += this.tmpColorA.g * wn;
      b += this.tmpColorA.b * wn;
      this.tmpColorA.setHex(eHex);
      r += this.tmpColorA.r * we;
      g += this.tmpColorA.g * we;
      b += this.tmpColorA.b * we;
      this.tmpColorA.setHex(sHex);
      r += this.tmpColorA.r * ws;
      g += this.tmpColorA.g * ws;
      b += this.tmpColorA.b * ws;
      target.setRGB(r, g, b);
    };

    // Core baseline lightIntensity is 1.18 -> normalized factor 1.0 in core, 0.66 in north, 0.20 in east, 0.69 in south
    const normLightMul =
      (wc * core.lightIntensity + wn * north.lightIntensity + we * east.lightIntensity + ws * south.lightIntensity) /
      core.lightIntensity;

    // Depth-dependent direct sunlight attenuation: brighter & warmer when ascending toward water surface, softer at seabed depth
    const surfY = Math.max(1, this.mats.shared.uWaterSurfaceY.value);
    const depthFrac = clamp((surfY - this.walker.y) / surfY, 0, 1);
    const depthSunMul = 1.0 + (1.0 - depthFrac) * 0.22;

    // A45: Prominent warm golden sunlight (#ffc674, +20% intensity vs 2.88) as dominant light source in core & south
    const coreGoldenSunHex = OCEAN_STAR_COLOR_SPEC.lighting.sunColorHex;
    const southGoldenSunHex = 0xffcb7e;
    this.sunLight.intensity = OCEAN_STAR_COLOR_SPEC.lighting.sunIntensityCore * normLightMul * depthSunMul;
    mixColor(this.sunLight.color, coreGoldenSunHex, north.sunColorHex, east.sunColorHex, southGoldenSunHex);
    this.mats.shared.uSunColor.value.copy(this.sunLight.color);

    // #09/#10 + A45: Crisp bright 3-tier value hierarchy (1.04 core fill keeps meanLuma 135-155 & darkFrac <= 1.5%)
    const coreHemiIntensity = SHOAL_HEMISPHERE_INTENSITY;
    const coreHemiSkyHex = OCEAN_STAR_COLOR_SPEC.lighting.hemiSkyHex;
    const coreHemiGroundHex = OCEAN_STAR_COLOR_SPEC.lighting.hemiGroundHex;
    this.hemiLight.intensity =
      wc * coreHemiIntensity + wn * north.hemiIntensity * 0.78 + we * Math.max(east.hemiIntensity, 0.42) + ws * south.hemiIntensity * 0.78;
    mixColor(this.hemiLight.color, coreHemiSkyHex, north.hemiSkyHex, east.hemiSkyHex, south.hemiSkyHex);
    mixColor(this.hemiLight.groundColor, coreHemiGroundHex, north.hemiGroundHex, east.hemiGroundHex, south.hemiGroundHex);

    this.scatterFill.intensity = 0.36 * (wc * 1.0 + wn * 0.74 + we * 0.64 + ws * 0.90);

    // Unified fog colors & density shift per biome (A40 low-sat misty slate-cerulean so distance desat stays monotonic!)
    const fogDensityMul =
      wc * core.fogDensityMul + wn * north.fogDensityMul + we * east.fogDensityMul + ws * south.fogDensityMul;
    mixColor(this.mats.shared.uFogMidColor.value, core.fogMidHex, north.fogMidHex, east.fogMidHex, south.fogMidHex);
    mixColor(this.mats.shared.uFogFarColor.value, core.fogFarHex, north.fogFarHex, east.fogFarHex, south.fogFarHex);
    mixColor(
      this.mats.shared.uHeightFogColor.value,
      core.heightFogHex,
      north.heightFogHex,
      east.heightFogHex,
      south.heightFogHex,
    );
    this.mats.shared.uHeightFogMaxDensity.value = 0.32 * fogDensityMul;

    if (this.sceneRef) {
      if (this.sceneRef.fog instanceof THREE.FogExp2) {
        mixColor(this.sceneRef.fog.color, core.fogColorHex, north.fogColorHex, east.fogColorHex, south.fogColorHex);
        this.sceneRef.fog.density = 0.0046 * fogDensityMul;
      }
      if (this.sceneRef.background instanceof THREE.Color) {
        mixColor(this.tmpColorB, 0x4b87ae, 0x6b5c7e, 0x2c3c5a, 0x5d8d94);
        this.sceneRef.background.copy(this.tmpColorB);
      }
    }

    // Shared shader biome light & low-saturation water-column tint (A40: zero neon biome wash, lets golden sun shine)
    this.mats.shared.uBiomeLightMul.value = wc * 1.10 + wn * 1.10 + we * 0.36 + ws * 0.74;
    mixColor(this.mats.shared.uBiomeWaterTint.value, 0xf6fbfc, 0xdfd0dc, 0x7c8cb2, 0xe8dfd0);

    // Volumetric god rays: standard in core/north/south, dramatically larger & brighter in East Cliff!
    const godRayBoost =
      wc * core.godRayBoost + wn * north.godRayBoost + we * east.godRayBoost + ws * south.godRayBoost;
    this.mats.shared.uBiomeGodRayMul.value = godRayBoost;
    this.eastGodRayMat.uniforms.uOpacity.value = we * 0.12;
    this.eastGodRayMesh.visible = we > 0.04;
  }

  private applyWaterLook(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
    const shared = this.mats.shared;
    const deep = this.activeDeep && this.deepLook;
    const distance = deep ? DEEP_WATER_LOOK.visibilityScale : 1;
    const ambient = deep ? DEEP_WATER_LOOK.ambientScale : 1;
    scene.environmentIntensity = 0.56 * ambient;
    shared.uFogNearStart.value = HEIGHT_FOG_DEFAULTS.fogNearStart * distance;
    shared.uFogMidEnd.value = HEIGHT_FOG_DEFAULTS.fogMidEnd * distance;
    shared.uFogFarEnd.value = HEIGHT_FOG_DEFAULTS.fogFarEnd * distance;
    shared.uHeightFogNearClear.value = HEIGHT_FOG_DEFAULTS.nearClearDist * distance;
    shared.uHeightFogBaseY.value = deep ? DEEP_WATER.seabedMinY : HEIGHT_FOG_DEFAULTS.baseY;
    shared.uHeightFogTopY.value = deep ? -3.5 : HEIGHT_FOG_DEFAULTS.topY;

    if (deep) {
      deepWaterEmission.set(scene, deep.emission);
      this.sunLight.position.copy(DEEP_SUN_POSITION);
      this.sunLight.intensity = OCEAN_STAR_COLOR_SPEC.lighting.sunIntensityCore * 0.89;
      this.sunLight.color.setHex(0xffead9);
      this.hemiLight.intensity = SHOAL_HEMISPHERE_INTENSITY * ambient;
      this.hemiLight.color.setHex(0xb3e7f4);
      this.hemiLight.groundColor.setHex(0x56748e);
      this.scatterFill.intensity = 0.36 * ambient;
      this.scatterFill.color.setHex(0x74c8e9);
      this.eastGodRayMesh.visible = false;
      shared.uSunColor.value.copy(this.sunLight.color);
      shared.uBiomeLightMul.value = 1.08;
      shared.uBiomeWaterTint.value.setHex(0xb6e9f8);
      shared.uBiomeGodRayMul.value = 1.28;
      shared.uHeightFogMaxDensity.value = 0.31;
      shared.uFogMidColor.value.setHex(0x2f7691);
      shared.uFogFarColor.value.setHex(DEEP_WATER_LOOK.fogColor);
      shared.uHeightFogColor.value.setHex(0x1b4c73);
      (scene.fog as THREE.FogExp2).color.setHex(DEEP_WATER_LOOK.fogColor);
      (scene.fog as THREE.FogExp2).density = 0.0042 / distance;
      (scene.background as THREE.Color).setHex(DEEP_WATER_LOOK.fogColor);
    } else {
      deepWaterEmission.delete(scene);
      this.sunLight.position.set(-32.0, 123.7, 38.4);
      this.scatterFill.color.setHex(OCEAN_STAR_COLOR_SPEC.lighting.scatterFillHex);
      this.applyBiomeAtmosphere(this.activeBiomeWeights);
    }
    shared.uSunDirWorld.value.copy(this.sunLight.position).normalize();
    this.sunShadows.farLight.position.copy(this.sunLight.position);
    this.sunShadows.configure(renderer, this.quality.shadow);
  }

  private updateLod(camPos: THREE.Vector3): void {
    const scale = this.quality.lodScale;
    this.terrainSystem.updateLod(camPos, scale);
    if (this.activeDeep) return;

    const hyst = 2.0;
    for (let i = 0; i < this.proximityLodEntries.length; i++) {
      const entry = this.proximityLodEntries[i];
      const dist = Math.hypot(entry.spec.pos.x - camPos.x, entry.spec.pos.z - camPos.z);
      entry.lastDistM = dist;
      const threshold = entry.spec.switchDist * scale;
      if (entry.mode === 'far-silhouette' && dist <= threshold) {
        entry.mode = 'near-real';
        entry.nearGroup.visible = true;
        entry.farMesh.visible = false;
        this.sunShadows.invalidateFar();
      } else if (entry.mode === 'near-real' && dist > threshold + hyst &&
          !this.streaming.isFadingWithin(entry.nearGroup)) {
        entry.mode = 'far-silhouette';
        entry.nearGroup.visible = false;
        entry.farMesh.visible = true;
        this.sunShadows.invalidateFar();
      }
    }
  }

  private prepareInstanceViews(camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer) {
    camera.updateMatrixWorld();
    const size = renderer.getDrawingBufferSize(this.drawingBufferSize);
    this.mainInstanceView.set(camera, size.x, size.y);
    const reflection = this.quality.reflectionSize ? this.reflectionInstanceView : undefined;
    if (reflection && this.reflectionCameraRevision !== this.mainInstanceView.revision) {
      this.reflectionCameraRevision = this.mainInstanceView.revision;
      this.updateWaterReflectionCamera(camera);
      const { width, height } = this.waterReflectionRT;
      const rotated = this.mats.shared.uReflectionRotated.value > 0;
      const scale = this.mats.shared.uUpsampleReflection.value ? 2 : 1;
      reflection.set(this.waterReflectionCamera, (rotated ? height : width) * scale,
        (rotated ? width : height) * scale, this.waterReflectionClipPlane);
    }

    const shadowEnabled = renderer.shadowMap.enabled && this.sunLight.castShadow;
    if (shadowEnabled) this.sunShadows.prepare(camera, this.heroPos, this.mainInstanceView.revision);
    const { nearView, farView, cascaded } = this.sunShadows;
    return {
      main: this.mainInstanceView,
      reflection,
      shadow: shadowEnabled ? (cascaded ? farView : nearView) : undefined,
    };
  }

  private visitBattleProps(time: number, region: THREE.Box3, offer: (prop: BattleProp) => void): void {
    for (const batch of this.lodBatches) {
      batch.forEachBattleInstance(region, (index, matrixWorld) => offer({
        mesh: batch.mesh, index, matrixWorld, castsShadow: batch.hasPass('shadowFar'),
        setOpacity: (opacity) => batch.setBattleOpacity(index, opacity),
      }));
    }
    for (const group of [this.battleForeground, ...this.battleLandmarks]) {
      group.traverseVisible((object) => {
        if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
        object.updateWorldMatrix(true, false);
        offer({ mesh: object, matrixWorld: object.matrixWorld });
      });
    }

    const worldMatrix = new THREE.Matrix4();
    const submit = (instances: AnimatedInstanceBuffer, index: number, localMatrix: THREE.Matrix4) => {
      const mesh = instances.mesh as THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      offer({ mesh, index, matrixWorld: worldMatrix.multiplyMatrices(mesh.matrixWorld, localMatrix),
        setOpacity: (opacity) => instances.setBattleOpacity(index, opacity) });
    };
    for (const [index, jellyfish] of this.jellyfishSpecs.entries()) {
      submit(this.jellyfishInstances, index, this.jellyfishMatrix(jellyfish, evaluateJellyfishPos(jellyfish, time), time));
    }
    for (const [index, ribbon] of this.algaeRibbonSpecs.entries()) {
      submit(this.algaeRibbonInstances, index, this.algaeRibbonMatrix(ribbon, evaluateAlgaeRibbonPos(ribbon, time), time));
    }
  }

  private prepareInstancePasses(camera: THREE.PerspectiveCamera, now?: number): void {
    const renderer = this.rendererRef;
    if (!renderer) return;
    const views = this.prepareInstanceViews(camera, renderer);
    if (now !== undefined) {
      this.streaming.update(now, this.walker, camera, views, this.sunLight,
        this.activeDeep ? DEEP_WATER.seabedMinY : -2, renderer);
    }
    if (this.streamedShadowRevision !== this.streaming.shadowRevision) {
      this.streamedShadowRevision = this.streaming.shadowRevision;
      this.sunShadows.invalidateFar();
    }
    const eye = views.main.position;
    const scale = this.quality.lodScale;
    for (const batch of this.activeDeep?.lodBatches ?? this.lodBatches) {
      batch.select('main', views.main, eye, this.heroPos, scale);
      batch.select('reflection', this.reflectionInstanceView, eye, this.heroPos, scale, Boolean(views.reflection));
      batch.select('shadow', this.sunShadows.nearView, eye, this.heroPos, scale, Boolean(views.shadow));
      if (batch.select('shadowFar', this.sunShadows.farView, eye, this.heroPos, scale,
        Boolean(views.shadow) && this.sunShadows.cascaded)) {
        this.sunShadows.invalidateFar();
      }
    }
    const ripples = this.activeDeep && this.deepLook ? this.deepLook.bubbles.ripples : this.bubbleRipples;
    ripples.select('main', views.main, eye, this.heroPos, scale);
  }

  /** Move player directly to a walkable coordinate (used by e2e proximity-LOD & exploration tests). */
  teleportTo(x: number, z: number, heading = Math.PI, camState?: OceanStarCameraState): void {
    const y = supportHeightAt(x, z, this.world);
    this.walker.reset({ x, y, z }, heading);
    this.heroPos.set(x, y, z);
    this.heroHeading = heading;
    if (!this.activeDeep) this.pets.resetCompanion(this.heroPos, heading);
    this.heroInitialized = true;
    this.camInitialized = false;
    if (this.robotView) {
      this.robotView.group.position.copy(this.heroPos);
      this.robotView.group.rotation.y = this.heroHeading;
    }
    if (camState) {
      camState.yaw = Math.PI - heading;
      this.camYawSmooth = camState.yaw;
    }
    if (this.assembled) {
      this.updateLod(new THREE.Vector3(x, y + 2.0, z));
    }
  }

  private spawnFootDust(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale0: number,
    scale1: number,
    life: number,
  ): void {
    const p = this.footDustPool[this.footDustCursor];
    this.footDustCursor = (this.footDustCursor + 1) % FOOT_DUST_POOL_SIZE;
    p.alive = true;
    p.age = 0;
    p.life = life;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.scale0 = scale0;
    p.scale1 = scale1;
    this.totalDustSpawned++;
  }

  private spawnFootBubble(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale0: number,
    life: number,
  ): void {
    const p = this.footBubblePool[this.footBubbleCursor];
    this.footBubbleCursor = (this.footBubbleCursor + 1) % FOOT_BUBBLE_POOL_SIZE;
    p.alive = true;
    p.age = 0;
    p.life = life;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = this.activeDeep ? vy * DEEP_WATER_LOOK.bubbleRiseScale : vy;
    p.vz = vz;
    p.scale0 = scale0;
    p.scale1 = scale0 * 1.35;
    this.totalBubblesSpawned++;
  }

  private spawnLandingBurst(x: number, y: number, z: number): void {
    const dustCount = Math.round(10 * this.quality.density.particles);
    for (let i = 0; i < dustCount; i++) {
      const ang = (i / dustCount) * Math.PI * 2;
      const spd = 0.95 + (i % 3) * 0.28;
      this.spawnFootDust(
        x + Math.cos(ang) * 0.26,
        y + 0.08,
        z + Math.sin(ang) * 0.26,
        Math.cos(ang) * spd,
        0.42 + (i % 3) * 0.18,
        Math.sin(ang) * spd,
        0.62,
        1.65,
        0.54,
      );
    }
    const bubbleCount = Math.round(6 * this.quality.density.bubbles);
    for (let i = 0; i < bubbleCount; i++) {
      const ang = (i / bubbleCount) * Math.PI * 2 + 0.4;
      this.spawnFootBubble(
        x + Math.cos(ang) * 0.30,
        y + 0.14,
        z + Math.sin(ang) * 0.30,
        Math.cos(ang) * 0.48,
        1.25 + (i % 3) * 0.32,
        Math.sin(ang) * 0.48,
        0.65 + (i % 3) * 0.24,
        0.80,
      );
    }
  }

  private clearFootParticles(): void {
    for (const p of this.footDustPool) p.alive = false;
    for (const p of this.footBubblePool) p.alive = false;
    this.footDustMesh.count = 0;
    this.footBubbleMesh.count = 0;
    this.activeDustCount = 0;
    this.activeBubbleCount = 0;
    this.sprintParticleAccum = 0;
    this.swimBubbleAccum = 0;
  }

  private updateFootParticles(dt: number, time: number): void {
    const d = this.animDummy;
    const dustLimit = Math.floor(FOOT_DUST_POOL_SIZE * this.quality.density.particles);
    const bubbleLimit = Math.floor(FOOT_BUBBLE_POOL_SIZE * this.quality.density.bubbles);

    let dustCount = 0;
    for (let i = 0; i < this.footDustPool.length; i++) {
      const p = this.footDustPool[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        continue;
      }
      const frac = p.age / p.life;
      const drag = Math.exp(-dt * 2.8);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * Math.exp(-dt * 1.9) + 0.18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (dustCount >= dustLimit) continue;
      const fade = Math.sin(Math.min(1, frac * 3.5) * Math.PI * 0.5) * (1 - frac * frac);
      const s = (p.scale0 + (p.scale1 - p.scale0) * frac) * Math.max(0.01, fade);
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(frac * 2.2, p.wobblePhase + frac * 3.1, 0);
      d.scale.set(s * 1.15, s * 0.78, s * 1.15);
      d.updateMatrix();
      this.footDustMesh.setMatrixAt(dustCount++, d.matrix);
    }
    this.footDustMesh.count = dustCount;
    this.activeDustCount = dustCount;
    if (dustCount > 0) this.footDustMesh.instanceMatrix.needsUpdate = true;

    let bubbleCount = 0;
    for (let i = 0; i < this.footBubblePool.length; i++) {
      const p = this.footBubblePool[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        continue;
      }
      const frac = p.age / p.life;
      p.vx *= Math.exp(-dt * 2.0);
      p.vz *= Math.exp(-dt * 2.0);
      p.x += (p.vx + Math.sin(time * 5.2 + p.wobblePhase) * 0.24) * dt;
      p.y += p.vy * dt;
      if (p.y >= OCEAN_STAR.waterSurfaceY - 0.15) {
        p.alive = false;
        continue;
      }
      p.z += (p.vz + Math.cos(time * 4.4 + p.wobblePhase) * 0.24) * dt;
      if (bubbleCount >= bubbleLimit) continue;
      const fade = Math.min(1, frac * 6) * Math.max(0, 1 - Math.pow(frac, 2.2));
      const s = (p.scale0 + (p.scale1 - p.scale0) * frac) * Math.max(0.01, fade);
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(s * 1.05, s * 0.90, s * 1.05);
      d.updateMatrix();
      this.footBubbleParamsAttr.setXYZW(bubbleCount, p.wobblePhase, 0.042, 0.25, fade);
      this.footBubbleMesh.setMatrixAt(bubbleCount++, d.matrix);
    }
    this.footBubbleMesh.count = bubbleCount;
    this.activeBubbleCount = bubbleCount;
    if (bubbleCount > 0) {
      this.footBubbleMesh.instanceMatrix.needsUpdate = true;
      this.footBubbleParamsAttr.needsUpdate = true;
    }
  }

  getMovementTelemetry(): MovementTelemetry {
    return {
      speed: this.walker.speed,
      walkSpeed: HERO_WALK_SPEED,
      runSpeed: HERO_RUN_SPEED,
      sprintBlend: this.smoothRun,
      grounded: this.walker.grounded,
      swimming: this.walker.swimming,
      swimState: this.walker.swimState,
      vy: this.walker.vy,
      groundY: this.walker.groundY,
      slopeDeg: this.walker.slopeDeg,
      surfaceNormal: { ...this.walker.surfaceNormal },
      maxWalkableSlopeDeg: OCEAN_STAR.maxWalkableSlopeDeg,
      maxAutoStepHeight: OCEAN_STAR.maxStepHeight,
      altitude: this.walker.altitude,
      hoverBobY: this.walker.hoverBobY,
      maxSwimY: OCEAN_STAR.maxSwimY,
      waterSurfaceY: OCEAN_STAR.waterSurfaceY,
      landCrouch: this.walker.landCrouch,
      cameraFov: this.lastCameraRef?.fov ?? this.camFovSmooth,
      activeDustCount: this.activeDustCount,
      activeBubbleCount: this.activeBubbleCount,
      totalDustSpawned: this.totalDustSpawned,
      totalBubblesSpawned: this.totalBubblesSpawned,
    };
  }

  private resetCameraSprings(): void {
    this.camPivotVelX.v = 0;
    this.camPivotVelY.v = 0;
    this.camPivotVelZ.v = 0;
    this.camLookVelX.v = 0;
    this.camLookVelY.v = 0;
    this.camLookVelZ.v = 0;
    this.camYawVel.v = 0;
    this.camPitchVel.v = 0;
    this.camArmDistVel.v = 0;
    this.camLiftVel.v = 0;
    this.camEyeHeightVel.v = 0;
    this.camFovVel.v = 0;
    this.camSidestep.set(0, 0, 0);
    this.camSidestepVelX.v = 0;
    this.camSidestepVelY.v = 0;
    this.camSidestepVelZ.v = 0;
  }

  private frameZoomedCompanion(camera: THREE.PerspectiveCamera, fov: number, near: number, blend: number) {
    const framed = this.pets.frameCompanion(camera, this.heroPos, fov, near);
    if (framed.fits || blend < 1) return framed;
    this.preCompanionCamera.copy(camera.position);
    camera.getWorldDirection(this.companionCameraBack).negate();
    // A wall can fold the spring arm in front of the companion. Try a clear, higher eye position.
    for (const move of [0.6, 1.2, 1.8, 2.4, 3.0, 3.6]) {
      for (const retreat of [0, 0.8]) {
        const eye = camera.position.copy(this.preCompanionCamera).addScaledVector(this.companionCameraBack, move * retreat);
        eye.y = Math.min(CAMERA_COLLISION.maxCameraY, eye.y + move * (1 - retreat * 0.5));
        if (evaluateCameraClearance(eye.x, eye.y, eye.z, this.world, this.camObstacles).minClearance < CAMERA_COLLISION.safeClearance) continue;
        camera.lookAt(this.tmpLook);
        const adjusted = this.pets.frameCompanion(camera, this.heroPos, fov, near);
        if (adjusted.fits) return adjusted;
      }
    }
    camera.position.copy(this.preCompanionCamera);
    camera.lookAt(this.tmpLook);
    return framed;
  }

  private cameraMeshTree(mesh: THREE.Mesh): MeshBVH | undefined {
    const { geometry } = mesh;
    const triangleCount = (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    // Small meshes and meshes with custom raycast semantics use Three's native path.
    if (triangleCount < CAM_BVH_MIN_TRIANGLES || mesh.constructor !== THREE.Mesh ||
        geometry.morphAttributes.position?.length || geometry.groups.length) return;
    let tree = this.camGeometryTrees.get(geometry);
    if (!tree) {
      // A streamed mesh can replace its geometry. Index each geometry once without reordering its render indices.
      tree = new MeshBVH(geometry, { indirect: true });
      this.camGeometryTrees.set(geometry, tree);
    }
    return tree;
  }

  private intersectCameraOccluder(mesh: THREE.Mesh): number {
    const raycaster = this.camRaycaster;
    if (!mesh.layers.test(raycaster.layers)) return Infinity;
    const tree = this.cameraMeshTree(mesh);
    if (!tree) return raycaster.intersectObject(mesh, false)[0]?.distance ?? Infinity;

    const inverse = this.camWorldToLocal.copy(mesh.matrixWorld).invert();
    const ray = this.camLocalRay;
    ray.origin.copy(raycaster.ray.origin).applyMatrix4(inverse);
    ray.direction.copy(raycaster.ray.direction).applyMatrix3(this.camWorldToLocalLinear.setFromMatrix4(inverse));
    // Transform the clipped segment as well as the ray, including non-uniform scales.
    const localPerMeter = ray.direction.length();
    if (localPerMeter === 0) return Infinity;
    ray.direction.divideScalar(localPerMeter);
    const hit = tree.raycastFirst(ray, mesh.material, raycaster.near * localPerMeter, raycaster.far * localPerMeter);
    return hit ? hit.distance / localPerMeter : Infinity;
  }

  /** Cast both ways to catch single-sided landmark faces oriented toward either endpoint. */
  private raycastLandmarkOcclusion(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    nearSkip = 0.68,
  ): { hit: boolean; dist: number; name: string } {
    const entries = this.activeDeep?.cameraMeshes ?? this.camOccluderEntries;
    if (!entries.length) return { hit: false, dist: Infinity, name: '' };
    this.camRayOrigin.set(ox, oy, oz);
    this.camRayDir.set(tx - ox, ty - oy, tz - oz);
    const len = this.camRayDir.length();
    if (len < nearSkip + 0.1) return { hit: false, dist: Infinity, name: '' };
    this.camRayDir.divideScalar(len);
    this.camRaycaster.set(this.camRayOrigin, this.camRayDir);
    this.camRaycaster.near = nearSkip;
    this.camRaycaster.far = len;

    let bestDist = Infinity;
    let bestName = '';
    for (const entry of entries) {
      if (!this.camRaycaster.ray.intersectsBox(entry.box)) continue;
      const dist = this.intersectCameraOccluder(entry.mesh);
      if (dist < bestDist) {
        bestDist = dist;
        bestName = entry.mesh.name;
      }
    }

    // Reverse ray (camera -> hero) catches single-sided FrontSide cliff walls/overhangs facing the camera
    this.camRayOrigin.set(tx, ty, tz);
    this.camRayDir.negate();
    this.camRaycaster.set(this.camRayOrigin, this.camRayDir);
    this.camRaycaster.near = 0.05;
    this.camRaycaster.far = Math.max(0.06, len - nearSkip);
    for (const entry of entries) {
      if (!this.camRaycaster.ray.intersectsBox(entry.box)) continue;
      const dist = this.intersectCameraOccluder(entry.mesh);
      if (Number.isFinite(dist) && len - dist < bestDist) {
        bestDist = len - dist;
        bestName = entry.mesh.name;
      }
    }

    return bestDist < len ? { hit: true, dist: bestDist, name: bestName } : { hit: false, dist: Infinity, name: '' };
  }

  private landmarkBlocksRay(from: THREE.Vector3, to: THREE.Vector3): boolean {
    return this.raycastLandmarkOcclusion(from.x, from.y, from.z, to.x, to.y, to.z, 0.03).hit;
  }

  private interactionOccluded(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const steps = Math.min(160, Math.max(16, Math.ceil(from.distanceTo(to) / 0.4)));
    return sweepCameraTerrainCrest(from.x, from.y, from.z, to.x, to.y, to.z, this.world, 0.04, steps) > 0 ||
      this.landmarkBlocksRay(from, to);
  }

  pickBeier(camera: THREE.PerspectiveCamera, ndc: THREE.Vector2, height: number, touch: boolean): number | undefined {
    if (this.activeDeep) return undefined;
    return this.pets.pickBeier(camera, ndc, height, touch, (from, to) => this.interactionOccluded(from, to));
  }

  pickDeepPickup(camera: THREE.PerspectiveCamera, ndc: THREE.Vector2, height: number, touch: boolean): number | undefined {
    return this.deepPickups?.pick(camera, ndc, height, touch, (from, to) => this.interactionOccluded(from, to));
  }

  createBattleCamera(camera: THREE.PerspectiveCamera, index: number): OceanStarBattleCamera {
    const enemy = this.pets.beier[index];
    const player = new THREE.Vector3().copy(this.pets.follow.position);
    return new OceanStarBattleCamera(camera, player, enemy.position, enemy.home.height, this.world, this.camObstacles,
      (from, to) => this.landmarkBlocksRay(from, to));
  }

  getBattleOcclusionReport() {
    return this.battleOcclusion.audit();
  }

  resetToSpawn(camState?: OceanStarCameraState): void {
    this.walker.reset(this.world.spawn, this.world.spawn.heading);
    this.cameraMode = 'free-play';
    this.camOverride = null;
    this.smoothMoveX = 0;
    this.smoothMoveY = 0;
    this.smoothRun = 0;
    this.clearFootParticles();
    this.heroPos.set(this.walker.x, this.walker.y, this.walker.z);
    this.heroHeading = this.walker.heading;
    if (!this.activeDeep) this.pets.resetCompanion(this.heroPos, this.heroHeading);
    this.heroInitialized = true;
    this.camInitialized = false;
    this.resetCameraSprings();
    if (this.robotView) {
      this.robotView.group.visible = this.revealed;
      this.robotView.group.position.copy(this.heroPos);
      this.robotView.group.rotation.y = this.heroHeading;
      this.robotView.resetAnim();
    }
    if (camState) {
      camState.yaw = Math.PI - this.world.spawn.heading;
      camState.pitch = OCEAN_STAR_CAMERAS.freePlay.defaultPitch;
      camState.zoom = 1.0;
      this.camYawSmooth = camState.yaw;
      this.camPitchSmooth = camState.pitch;
    }
  }

  /** Switch between REF1 replica camera (`ref1-replica`) and third-person free-play camera (`free-play`). */
  setCameraMode(mode: CameraMode, opts: { showHero?: boolean } = {}): CameraMode {
    const wasOverridden = this.camOverride !== null;
    this.cameraMode = mode;
    if (mode === 'ref1-replica') {
      if (this.activeDeep) {
        const view = (this.lastCameraRef?.aspect ?? 1) < 1 ? DEEP_WATER.views.portrait : DEEP_WATER.views.landscape;
        this.setCamera([...view.from], [...view.to], view.fov, opts.showHero ?? true);
        return this.cameraMode;
      }
      const c = OCEAN_STAR_CAMERAS.ref1Replica;
      this.camOverride = {
        pos: new THREE.Vector3(c.pos.x, c.pos.y, c.pos.z),
        lookAt: new THREE.Vector3(c.lookAt.x, c.lookAt.y, c.lookAt.z),
        fov: c.fov,
        showHero: opts.showHero ?? true,
        biomeOverride: 'core',
      };
      this.applyBiomeAtmosphere({ core: 1, north: 0, east: 0, south: 0 });
    } else {
      this.camOverride = null;
      if (this.robotView && this.revealed) {
        this.robotView.group.visible = true;
      }
      if (wasOverridden) {
        // Resync cleanly to hero on exit from any fixed/preset override (zero stale velocity whip!)
        this.resetCameraSprings();
        this.camInitialized = false;
      }
    }
    return this.cameraMode;
  }

  toggleCameraMode(): CameraMode {
    // Any active camOverride (including custom setCamera/presets) MUST escape cleanly to free-play!
    if (this.camOverride !== null || this.cameraMode === 'ref1-replica') {
      return this.setCameraMode('free-play');
    }
    return this.setCameraMode('ref1-replica');
  }

  getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  isCameraOverridden(): boolean {
    return this.camOverride !== null;
  }

  getCameraDiagnostics(): {
    mode: CameraMode;
    overridden: boolean;
    fov: number;
    nominalDist: number;
    armDist: number;
    extraLift: number;
    occluded: boolean;
    hitId: string;
    minClearance: number;
    minClearanceSource: string;
  } {
    return {
      mode: this.cameraMode,
      overridden: this.camOverride !== null,
      fov: this.lastCameraRef?.fov ?? this.camFovSmooth,
      ...this.camLastDiag,
    };
  }

  setCamera(
    pos: [number, number, number],
    lookAt: [number, number, number],
    fov = REF1_CAM.fov,
    showHero = false,
    biomeOverride?: BiomeId,
  ): void {
    this.cameraMode = 'ref1-replica';
    this.camOverride = {
      pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      lookAt: new THREE.Vector3(lookAt[0], lookAt[1], lookAt[2]),
      fov,
      showHero,
      biomeOverride,
    };
    if (biomeOverride) {
      this.applyBiomeAtmosphere({
        core: biomeOverride === 'core' ? 1 : 0,
        north: biomeOverride === 'north' ? 1 : 0,
        east: biomeOverride === 'east' ? 1 : 0,
        south: biomeOverride === 'south' ? 1 : 0,
      });
    }
  }

  applyPreset(name: string, opts: { showHero?: boolean } = {}): boolean {
    if (name === 'free-play') {
      this.setCameraMode('free-play');
      return true;
    }
    if (this.activeDeep) {
      if (name !== 'deep-overview') return false;
      const view = (this.lastCameraRef?.aspect ?? 1) < 1 ? DEEP_WATER_LOOK_VIEWS.portrait : DEEP_WATER_LOOK_VIEWS.landscape;
      this.setCamera([...view.from], [...view.to], view.fov, opts.showHero ?? false);
      return true;
    }
    const p = OCEAN_STAR_CAMERA_PRESETS.find((c) => c.name === name);
    if (!p) return false;
    const matchedBiome = BIOME_IDS.find((id) => BIOME_SPECS[id].camera.name === name);
    if (name === 'ref1-replica') {
      this.cameraMode = 'ref1-replica';
      this.setCamera(p.pos, p.lookAt, p.fov, opts.showHero ?? true, 'core');
    } else if (matchedBiome) {
      this.cameraMode = 'ref1-replica';
      this.setCamera(p.pos, p.lookAt, p.fov, opts.showHero ?? false, matchedBiome);
    } else {
      // ref4-hero hides hero by default & locks pure core atmosphere for REF5/REF6 colorimetric comparison
      this.cameraMode = 'ref1-replica';
      this.setCamera(p.pos, p.lookAt, p.fov, opts.showHero ?? false, 'core');
    }
    return true;
  }

  clearCamera(): void {
    this.setCameraMode('free-play');
  }

  getAssetSummary(): GlbLoadSummary {
    return oceanStarGlbBank.getSummary();
  }

  /** Measure exact rendered viewport height fraction (0..1) occupied by the Seer hero. */
  measureHeroScreenHeightFraction(camera: THREE.PerspectiveCamera | null = this.lastCameraRef): number {
    if (!camera) {
      const c = OCEAN_STAR_CAMERAS.ref1Replica;
      return estimateHeroScreenHeightFraction(c.pos, c.lookAt, c.fov, this.walker, OCEAN_STAR.heroVisualHeight);
    }
    camera.updateMatrixWorld();
    this.tmpFoot.set(this.walker.x, this.walker.y, this.walker.z).project(camera);
    this.tmpHead
      .set(this.walker.x, this.walker.y + OCEAN_STAR.heroVisualHeight, this.walker.z)
      .project(camera);
    if (this.tmpFoot.z > 1 || this.tmpHead.z > 1) return 0;
    return Math.abs(this.tmpHead.y - this.tmpFoot.y) * 0.5;
  }

  /** Live A38 ⑥ foreground framing & sightline measurement from the active camera. */
  measureForegroundFraming(camera: THREE.PerspectiveCamera | null = this.lastCameraRef): ForegroundFramingReport {
    const fp = OCEAN_STAR_CAMERAS.freePlay;
    if (!camera) {
      const sp = this.world.spawn;
      const camPos = {
        x: sp.x,
        y: sp.y + fp.eyeHeightOffset + Math.sin(fp.defaultPitch) * fp.distLandscape,
        z: sp.z + Math.cos(fp.defaultPitch) * fp.distLandscape,
      };
      const lookAt = { x: sp.x, y: sp.y + fp.lookHeightOffset, z: sp.z - fp.lookAheadDist };
      return evaluateForegroundFraming(camPos, lookAt, fp.fovLandscape, 16 / 9, sp, this.world);
    }
    camera.getWorldDirection(this.tmpLook);
    this.tmpLook.multiplyScalar(18).add(camera.position);
    return evaluateForegroundFraming(
      camera.position,
      this.tmpLook,
      camera.fov,
      camera.aspect || 16 / 9,
      this.heroPos,
      this.world,
    );
  }

  update(
    time: number,
    dt: number,
    camera: THREE.PerspectiveCamera,
    controls: Controls,
    camState: OceanStarCameraState,
    sfx?: Sfx,
    onZoneChange?: (zone: ZoneId) => void,
    now?: number,
    battleFrame?: OceanStarBattleFrame,
  ): void {
    if (!this.active) return;
    this.lastCameraRef = camera;
    this.cameraStateRef = camState;
    const battleFocusDistance = this.battleFocusDistance = battleFrame?.focusDistance;
    const inBattle = battleFocusDistance !== undefined;

    const safeDt = Math.min(0.05, Math.max(0, Number.isFinite(dt) ? dt : 0));
    const playerDt = controls.suspended ? 0 : safeDt;

    // A repositioned walker starts a new follow path. Never sweep from the old pose across the world.
    const { x, y, z, heading } = this.walker;
    if (this.heroInitialized && Math.hypot(x - this.heroPos.x, y - this.heroPos.y, z - this.heroPos.z) > 0.65) {
      this.heroPos.set(x, y, z);
      this.heroHeading = heading;
      if (!this.activeDeep) this.pets.resetCompanion(this.heroPos, heading);
      this.camInitialized = false;
    }

    if (controls.suspended) {
      this.smoothMoveX = this.smoothMoveY = this.smoothRun = 0;
      this.sprintParticleAccum = this.swimBubbleAccum = 0;
    } else if (this.revealed) {
      const lookDrag = controls.consumeLook();
      if (!this.camOverride) {
        camState.yaw -= lookDrag.dx * 0.0055;
        camState.pitch = clamp(camState.pitch + lookDrag.dy * 0.004, -0.22, 0.85);
      }

      // Smooth movement vector so start/stop/turn have <= 0.2s continuous transition
      const rawMag = Math.hypot(controls.moveX, controls.moveY);
      const normX = rawMag > 1 ? controls.moveX / rawMag : controls.moveX;
      const normY = rawMag > 1 ? controls.moveY / rawMag : controls.moveY;
      const moveAlpha = expDampAlpha(safeDt, HERO_MOVE_TAU);
      this.smoothMoveX += (normX - this.smoothMoveX) * moveAlpha;
      this.smoothMoveY += (normY - this.smoothMoveY) * moveAlpha;
      if (Math.hypot(this.smoothMoveX, this.smoothMoveY) < 0.004 && rawMag < 0.01) {
        this.smoothMoveX = 0;
        this.smoothMoveY = 0;
      }

      const wantsAscend = Boolean(controls.ascend);
      const wantsDescend = Boolean(controls.descend);

      this.walker.update(
        safeDt,
        {
          moveX: this.smoothMoveX,
          moveY: this.smoothMoveY,
          run: Boolean(controls.run),
          ascend: wantsAscend,
          descend: wantsDescend,
          camYaw: camState.yaw,
          baseWalkSpeed: HERO_WALK_SPEED,
        },
        this.world,
      );
      this.smoothRun = this.walker.sprintBlend;

      if (this.walker.justLanded) {
        sfx?.play('land');
        this.spawnLandingBurst(this.walker.x, this.walker.y, this.walker.z);
      }

      // Emit sprint trail (sand-dust + dual Fresnel bubble slipstream on seabed; bubble wake while swimming)
      if (this.smoothRun > 0.22 && this.walker.speed > 2.2) {
        this.sprintParticleAccum += safeDt * (10 + 16 * this.smoothRun) * this.quality.density.particles;
        while (this.sprintParticleAccum >= 1) {
          this.sprintParticleAccum -= 1;
          this.sprintFootSide = -this.sprintFootSide;
          const backX = -Math.sin(this.heroHeading);
          const backZ = -Math.cos(this.heroHeading);
          const sideX = Math.cos(this.heroHeading) * this.sprintFootSide;
          const sideZ = -Math.sin(this.heroHeading) * this.sprintFootSide;
          const fx = this.walker.x + backX * 0.26 + sideX * 0.18;
          const fz = this.walker.z + backZ * 0.26 + sideZ * 0.18;
          if (this.walker.grounded) {
            const fy = this.walker.y + 0.08;
            this.spawnFootDust(
              fx,
              fy,
              fz,
              backX * (0.9 + 0.4 * this.smoothRun) + sideX * 0.32,
              0.48 + 0.28 * this.smoothRun,
              backZ * (0.9 + 0.4 * this.smoothRun) + sideZ * 0.32,
              0.52,
              1.42,
              0.48,
            );
            this.spawnFootBubble(
              fx + sideX * 0.08,
              fy + 0.12,
              fz + sideZ * 0.08,
              backX * (0.65 + 0.35 * this.smoothRun) + sideX * 0.24,
              1.18 + 0.48 * this.smoothRun,
              backZ * (0.65 + 0.35 * this.smoothRun) + sideZ * 0.24,
              0.60 + 0.32 * this.smoothRun,
              0.82,
            );
          } else {
            const fy = this.walker.y + 0.42 + (this.sprintFootSide > 0 ? 0.14 : -0.08);
            this.spawnFootBubble(
              fx + backX * 0.10,
              fy,
              fz + backZ * 0.10,
              backX * (0.95 + 0.45 * this.smoothRun) + sideX * 0.28,
              0.85 + 0.35 * this.smoothRun,
              backZ * (0.95 + 0.45 * this.smoothRun) + sideZ * 0.28,
              0.58 + 0.36 * this.smoothRun,
              0.88,
            );
          }
        }
      } else {
        this.sprintParticleAccum = 0;
      }

      // Emit underwater Fresnel bubble trail while ascending, descending, or gently hovering
      if (!this.walker.grounded) {
        const vertSpeed = Math.abs(this.walker.vy);
        const rate =
          this.walker.swimState === 'ascending' || this.walker.swimState === 'descending'
            ? 14 + vertSpeed * 4.5
            : 3.8;
        this.swimBubbleAccum += safeDt * rate * this.quality.density.bubbles;
        while (this.swimBubbleAccum >= 1) {
          this.swimBubbleAccum -= 1;
          this.swimBubbleSide = -this.swimBubbleSide;
          const backX = -Math.sin(this.heroHeading);
          const backZ = -Math.cos(this.heroHeading);
          const sideX = Math.cos(this.heroHeading) * this.swimBubbleSide;
          const sideZ = -Math.sin(this.heroHeading) * this.swimBubbleSide;
          const jitter = Math.sin(time * 9.3 + this.totalBubblesSpawned * 1.73) * 0.12;
          const isAsc = this.walker.swimState === 'ascending';
          const isDesc = this.walker.swimState === 'descending';
          const spawnY = isDesc
            ? this.walker.y + 0.72 + jitter * 0.6
            : isAsc
              ? this.walker.y + 0.14 + jitter * 0.4
              : this.walker.y + 0.22 + jitter * 0.5;
          const bx = this.walker.x + backX * 0.18 + sideX * (0.16 + Math.abs(jitter) * 0.6);
          const bz = this.walker.z + backZ * 0.18 + sideZ * (0.16 + Math.abs(jitter) * 0.6);
          const bVy = isAsc
            ? 0.55 + Math.abs(jitter) * 2.4
            : isDesc
              ? 1.45 + Math.abs(jitter) * 3.0
              : 0.95 + Math.abs(jitter) * 1.8;
          const bScale = isAsc || isDesc ? 0.55 + (this.totalBubblesSpawned % 3) * 0.24 : 0.42 + (this.totalBubblesSpawned % 2) * 0.18;
          this.spawnFootBubble(
            bx,
            spawnY,
            bz,
            backX * 0.28 + sideX * (0.24 + Math.abs(jitter)),
            bVy,
            backZ * 0.28 + sideZ * (0.24 + Math.abs(jitter)),
            bScale,
            isAsc || isDesc ? 0.92 : 0.75,
          );
        }
      } else {
        this.swimBubbleAccum = 0;
      }
    }

    if (!this.heroInitialized) {
      this.heroPos.set(this.walker.x, this.walker.y, this.walker.z);
      this.heroHeading = this.walker.heading;
      this.heroInitialized = true;
    }

    // Damped hero visual displacement & rate-limited smooth heading (no snapping, <= 8 deg/frame)
    // Track smooth underwater vertical swim Y closely and keep seabed touchdown exact (+-2cm).
    const prevHeroX = this.heroPos.x;
    const prevHeroZ = this.heroPos.z;
    const posXZAlpha = expDampAlpha(playerDt, HERO_POS_XZ_TAU);
    const posYAlpha = expDampAlpha(playerDt, this.walker.grounded ? HERO_POS_Y_TAU : 0.022);
    this.heroPos.x += (this.walker.x - this.heroPos.x) * posXZAlpha;
    this.heroPos.z += (this.walker.z - this.heroPos.z) * posXZAlpha;
    if (!controls.suspended && this.walker.justLanded) {
      this.heroPos.y = this.walker.y;
    } else {
      this.heroPos.y += (this.walker.y - this.heroPos.y) * posYAlpha;
    }

    const headDiff = wrapAngleRad(this.walker.heading - this.heroHeading);
    const rawHeadStep = headDiff * expDampAlpha(playerDt, HERO_HEADING_TAU);
    const maxHeadStep = Math.min(HERO_MAX_TURN_RAD_PER_FRAME, HERO_MAX_TURN_RAD_PER_SEC * safeDt);
    this.heroHeading = wrapAngleRad(this.heroHeading + clamp(rawHeadStep, -maxHeadStep, maxHeadStep));

    let constrainedHero: ReturnType<OceanStarPets['update']>;
    if (!inBattle && !this.activeDeep) {
      this.pets.showCompanion(!this.camOverride || this.camOverride.showHero);
      constrainedHero = this.pets.update(this.heroPos, this.heroHeading, safeDt, this.walker.grounded);
    }
    if (constrainedHero) {
      this.heroPos.x = constrainedHero.x;
      this.heroPos.z = constrainedHero.z;
    }
    const visualSpeed = safeDt > 1e-4 ? Math.hypot(this.heroPos.x - prevHeroX, this.heroPos.z - prevHeroZ) / safeDt : 0;
    if (constrainedHero) this.walker.applyPlanarConstraint(this.heroPos.x, this.heroPos.z, visualSpeed, this.world);

    if (this.robotView) {
      this.robotView.group.visible = !inBattle && this.revealed && (!this.camOverride || this.camOverride.showHero);
      this.robotView.group.position.copy(this.heroPos);
      this.robotView.group.rotation.y = this.heroHeading;
      this.robotView.setHover(false);
      const groundYHere = supportHeightAt(this.walker.x, this.walker.z, this.world);
      const airHeight = Math.max(0, this.heroPos.y - groundYHere);
      this.robotView.animate(this.walker.walkPhase, visualSpeed, time, safeDt, {
        grounded: this.walker.grounded,
        swimState: this.walker.swimState,
        vy: this.walker.vy,
        airHeight,
        hoverBobY: this.walker.hoverBobY,
        landCrouch: this.walker.landCrouch,
        sprintBlend: this.smoothRun,
      });
    }

    const wantNear = 0.12;
    const wantFar = 480;
    let filmOffset = 0;
    let wantFov: number;
    if (inBattle) {
      wantFov = camera.fov;
      filmOffset = camera.filmOffset;
      const clearance = evaluateCameraClearance(camera.position.x, camera.position.y, camera.position.z, this.world, this.camObstacles);
      this.camLastDiag = {
        occluded: false, hitId: '', nominalDist: battleFocusDistance, armDist: battleFocusDistance,
        extraLift: 0, minClearance: clearance.minClearance, minClearanceSource: clearance.source,
      };
    } else if (this.camOverride) {
      camera.position.copy(this.camOverride.pos);
      camera.lookAt(this.camOverride.lookAt);
      const aspect = camera.aspect || 1;
      wantFov = aspect < 1 ? clamp(this.camOverride.fov + 16, this.camOverride.fov, 64) : this.camOverride.fov;
      this.camFovSmooth = wantFov;
      this.camFovVel.v = 0;
      const cl = evaluateCameraClearance(
        camera.position.x,
        camera.position.y,
        camera.position.z,
        this.world,
        this.camObstacles,
      );
      this.camLastDiag = {
        occluded: false,
        hitId: '',
        nominalDist: camera.position.distanceTo(this.heroPos),
        armDist: camera.position.distanceTo(this.heroPos),
        extraLift: 0,
        minClearance: cl.minClearance,
        minClearanceSource: cl.source,
      };
    } else {
      const fp = OCEAN_STAR_CAMERAS.freePlay;
      const portrait = (camera.aspect || 1) < 1;
      const nominalDist =
        (portrait ? fp.distPortrait : fp.distLandscape) *
        clamp(camState.zoom || 1, 0.5, 1.5) *
        (1 - CAM_DIST_SPRINT_PULL * this.smoothRun);
      const baseFov = portrait ? fp.fovPortrait : fp.fovLandscape;
      const sprintFovDelta = portrait ? CAM_FOV_SPRINT_DELTA_PORTRAIT : CAM_FOV_SPRINT_DELTA_LANDSCAPE;
      const targetFov = baseFov + sprintFovDelta * this.smoothRun;
      const targetPitch = clamp(camState.pitch, -0.22, 0.85);

      if (!this.camInitialized) {
        this.camPivot.copy(this.heroPos);
        this.camYawSmooth = camState.yaw;
        this.camPitchSmooth = targetPitch;
        this.camFovSmooth = targetFov;
        this.resetCameraSprings();
      } else {
        // Critically damped pivot in XZ & Y (zero overshoot, converges <= 0.4s on stop, tightens on sprint & vertical swim)
        const pivotXZSmooth = CAM_PIVOT_XZ_SMOOTH * (1 - 0.28 * this.smoothRun);
        const pivotYSmooth = this.walker.grounded ? CAM_PIVOT_Y_SMOOTH : 0.052;
        this.camPivot.x = smoothDampScalar(this.camPivot.x, this.heroPos.x, this.camPivotVelX, pivotXZSmooth, safeDt);
        this.camPivot.y = smoothDampScalar(this.camPivot.y, this.heroPos.y, this.camPivotVelY, pivotYSmooth, safeDt);
        this.camPivot.z = smoothDampScalar(this.camPivot.z, this.heroPos.z, this.camPivotVelZ, pivotXZSmooth, safeDt);
        // Critically damped shortest-arc orbit angles (no chord-cutting, no tail-whip)
        this.camYawSmooth = smoothDampAngle(this.camYawSmooth, camState.yaw, this.camYawVel, CAM_ANGLE_SMOOTH, safeDt);
        this.camPitchSmooth = smoothDampScalar(this.camPitchSmooth, targetPitch, this.camPitchVel, CAM_ANGLE_SMOOTH, safeDt);
      }

      // C1-smooth orbit pitch floor & look-up transition (no C0 derivative kink at pitch=0.02)
      const pitchBelow = Math.max(0, 0.06 - this.camPitchSmooth);
      const orbitPitch = Math.max(0.02, this.camPitchSmooth + (0.25 * pitchBelow * pitchBelow) / 0.08);
      const cp = Math.cos(orbitPitch);
      const orbitDirX = Math.sin(this.camYawSmooth) * cp;
      const orbitDirY = Math.sin(orbitPitch);
      const orbitDirZ = Math.cos(this.camYawSmooth) * cp;

      // Analytical terrain/collider/prop occlusion & clearance spring-arm solver
      const armSol = solveCameraArmOcclusion(
        this.heroPos,
        this.camPivot,
        orbitDirX,
        orbitDirY,
        orbitDirZ,
        fp.eyeHeightOffset,
        nominalDist,
        this.world,
        this.camObstacles,
      );

      // Secondary visual-mesh raycast against major landmark GLBs (uses chest+head rays above stair riser height)
      let desiredArmDist = armSol.armDist;
      let desiredLift = armSol.extraLift;
      let occluded = armSol.occluded;
      let hitId = armSol.hitId;
      const minFrameDist = portrait ? 4.55 : 6.45;
      {
        const candX = this.camPivot.x + orbitDirX * desiredArmDist;
        const candY = this.camPivot.y + orbitDirY * desiredArmDist + fp.eyeHeightOffset + desiredLift;
        const candZ = this.camPivot.z + orbitDirZ * desiredArmDist;
        const meshHitChest = this.raycastLandmarkOcclusion(
          this.heroPos.x,
          this.heroPos.y + 0.74,
          this.heroPos.z,
          candX,
          candY,
          candZ,
          0.72,
        );
        const meshHitHead = this.raycastLandmarkOcclusion(
          this.heroPos.x,
          this.heroPos.y + 1.12,
          this.heroPos.z,
          candX,
          candY,
          candZ,
          0.72,
        );
        if (meshHitChest.hit || meshHitHead.hit) {
          const bestHitDist = Math.min(meshHitChest.dist, meshHitHead.dist);
          const hitName = meshHitChest.dist <= meshHitHead.dist ? meshHitChest.name : meshHitHead.name;
          const safeMeshDist = clamp(bestHitDist - CAMERA_COLLISION.safeClearance - 0.12, CAMERA_COLLISION.minArmDist, desiredArmDist);
          if (safeMeshDist < desiredArmDist) {
            // Before collapsing armDist below minFrameDist (which zooms in past 30% hero height),
            // test if a smooth upward lift over the landmark clears the sightline while keeping nominal framing!
            let clearedByLift = false;
            if (safeMeshDist < minFrameDist && this.camPivot.y + fp.eyeHeightOffset < CAMERA_COLLISION.maxCameraY - 2.4) {
              for (const tryLift of [1.1, 1.85, 2.55]) {
                const lx = this.camPivot.x + orbitDirX * nominalDist;
                const ly = Math.min(CAMERA_COLLISION.maxCameraY - 0.1, this.camPivot.y + orbitDirY * nominalDist + fp.eyeHeightOffset + tryLift);
                const lz = this.camPivot.z + orbitDirZ * nominalDist;
                const clL = evaluateCameraClearance(lx, ly, lz, this.world, this.camObstacles);
                const reC = this.raycastLandmarkOcclusion(this.heroPos.x, this.heroPos.y + 0.74, this.heroPos.z, lx, ly, lz, 0.72);
                const reH = this.raycastLandmarkOcclusion(this.heroPos.x, this.heroPos.y + 1.12, this.heroPos.z, lx, ly, lz, 0.72);
                if (clL.minClearance >= CAMERA_COLLISION.safeClearance && !reC.hit && !reH.hit) {
                  desiredArmDist = nominalDist;
                  desiredLift = Math.max(desiredLift, tryLift);
                  occluded = true;
                  hitId = `lift:${hitName}`;
                  clearedByLift = true;
                  break;
                }
              }
            }
            if (!clearedByLift) {
              desiredArmDist = safeMeshDist;
              const pullF = clamp(
                1 - (desiredArmDist - CAMERA_COLLISION.minArmDist) / Math.max(0.5, nominalDist - CAMERA_COLLISION.minArmDist),
                0,
                1,
              );
              desiredLift = Math.max(desiredLift, pullF * 0.35);
              occluded = true;
              hitId = `mesh:${hitName}`;
            }
          }
        }
      }

      // If still pulled below minFrameDist by an obstacle behind camera, gently widen FOV
      // so protagonist screen height stays inside 14%–30% even in tight corners!
      const effCloseDist = this.camInitialized ? Math.min(desiredArmDist, this.camArmDistSmooth) : desiredArmDist;
      const actualCloseFovBoost =
        effCloseDist < minFrameDist
          ? clamp(((minFrameDist / Math.max(effCloseDist, 1.85)) - 1.0) * (portrait ? 38 : 28), 0, portrait ? 24 : 18)
          : 0;
      const effTargetFov = targetFov + actualCloseFovBoost;
      if (this.camInitialized) {
        const fovSmooth =
          actualCloseFovBoost > 0.05
            ? 0.055
            : Math.abs(effTargetFov - this.camFovSmooth) > 5.0
              ? CAM_FOV_ORIENT_SMOOTH
              : CAM_FOV_SPRINT_SMOOTH;
        this.camFovSmooth = smoothDampScalar(this.camFovSmooth, effTargetFov, this.camFovVel, fovSmooth, safeDt, 140);
      }

      if (!this.camInitialized) {
        this.camArmDistSmooth = desiredArmDist;
        this.camLiftSmooth = desiredLift;
      } else {
        // Pure critically damped spring-arm with maxSpeed limit (fast horizontal convergence, zero vertical spikes)
        const pullingIn = desiredArmDist < this.camArmDistSmooth;
        const armSmooth = pullingIn ? CAM_ARM_PULL_SMOOTH : CAM_ARM_RECOVER_SMOOTH;
        const armMaxSpeed = pullingIn ? 18.0 : 16.0;
        this.camArmDistSmooth = smoothDampScalar(
          this.camArmDistSmooth,
          desiredArmDist,
          this.camArmDistVel,
          armSmooth,
          safeDt,
          armMaxSpeed,
        );

        const liftSmooth = desiredLift > this.camLiftSmooth ? CAM_LIFT_UP_SMOOTH : CAM_LIFT_DOWN_SMOOTH;
        const liftMaxSpeed = this.walker.grounded ? 0.85 : 1.4;
        this.camLiftSmooth = smoothDampScalar(
          this.camLiftSmooth,
          desiredLift,
          this.camLiftVel,
          liftSmooth,
          safeDt,
          liftMaxSpeed,
        );
      }

      // Adaptive close-range framing with independently damped eyeHeight (decouples horizontal pull-in from vertical velocity!)
      const closeT = clamp((5.2 - this.camArmDistSmooth) / Math.max(0.5, 5.2 - CAMERA_COLLISION.minArmDist), 0, 1);
      const closeFactor = closeT * closeT * (3 - 2 * closeT);
      const targetEyeHeight = fp.eyeHeightOffset * (1 - closeFactor) + 0.92 * closeFactor;
      if (!this.camInitialized) {
        this.camEyeHeightSmooth = targetEyeHeight;
      } else {
        this.camEyeHeightSmooth = smoothDampScalar(
          this.camEyeHeightSmooth,
          targetEyeHeight,
          this.camEyeHeightVel,
          0.11,
          safeDt,
          1.15,
        );
      }
      const effEyeHeight = this.camEyeHeightSmooth;
      const effLookAhead = fp.lookAheadDist * (1 - closeFactor) + 1.4 * closeFactor;
      const effLookHeight = fp.lookHeightOffset * (1 - closeFactor) + OCEAN_STAR.heroVisualHeight * 0.68 * closeFactor;

      const desiredRawCamY = this.camPivot.y + orbitDirY * this.camArmDistSmooth + effEyeHeight + this.camLiftSmooth;
      const rawCamPos = {
        x: this.camPivot.x + orbitDirX * this.camArmDistSmooth,
        y: Math.min(CAMERA_COLLISION.maxCameraY, desiredRawCamY),
        z: this.camPivot.z + orbitDirZ * this.camArmDistSmooth,
      };
      // Hard post-damping clearance guarantee: strictly >= 0.35m from terrain/steps/rocks/props on EVERY frame!
      let safeCamPos = enforceCameraClearance(
        rawCamPos,
        this.heroPos,
        this.world,
        this.camObstacles,
        CAMERA_COLLISION.safeClearance,
      );

      // Orbital obstacle avoidance: if a coral bush, rock, or cliff wall pulled the camera inside minFrameDist
      // OR still blocks the lower/torso sightline to the hero, evaluate smooth orbital arc candidates around
      // the hero at comfortable framing distance so hero stays 100% visible (>=60% px) and within 14–30% height!
      const pushedHorizDist = Math.hypot(safeCamPos.x - this.heroPos.x, safeCamPos.z - this.heroPos.z);
      const pushed3dDist = Math.hypot(
        safeCamPos.x - this.heroPos.x,
        safeCamPos.y - (this.heroPos.y + 0.64),
        safeCamPos.z - this.heroPos.z,
      );
      const tooClose = pushed3dDist < (portrait ? 3.65 : 2.35);
      const closeWallBlocked =
        (pushedHorizDist < 2.2 || tooClose) &&
        (this.raycastLandmarkOcclusion(
          this.heroPos.x,
          this.heroPos.y + 0.78,
          this.heroPos.z,
          safeCamPos.x,
          safeCamPos.y,
          safeCamPos.z,
          0.45,
        ).hit ||
          sweepCameraRayObstacles(
            this.heroPos.x,
            this.heroPos.y + 0.62,
            this.heroPos.z,
            safeCamPos.x,
            safeCamPos.y,
            safeCamPos.z,
            this.camObstacles,
            { radius: 0.18, includeProps: true, steps: 20 },
          ).hit);
      let wantSideX = 0;
      let wantSideY = 0;
      let wantSideZ = 0;
      if (pushedHorizDist < 1.25 || closeWallBlocked || tooClose) {
        const candDist = Math.max(minFrameDist + 0.05, nominalDist * 0.86);
        const arcOffsets: Array<[number, number, number]> = [
          // [yawDeltaRad, liftY, explicitOrScaleDist (negative => absolute meters from hero!)]
          [0.0, 1.05, 0.96],
          [0.42, 0.72, 0.98],
          [-0.42, 0.72, 0.98],
          [0.78, 0.85, 0.95],
          [-0.78, 0.85, 0.95],
          [1.22, 0.92, 0.92],
          [-1.22, 0.92, 0.92],
          [1.70, 0.95, 0.90],
          [-1.70, 0.95, 0.90],
          [Math.PI, 0.90, 0.88],
          // Close-quarters open tangent / alcove escape candidates (absolute radius 1.35..1.65m)
          [1.57, 0.15, -1.45],
          [-1.57, 0.15, -1.45],
          [2.36, 0.25, -1.55],
          [-2.36, 0.25, -1.55],
          [Math.PI, 0.30, -1.45],
          [Math.PI, 0.35, -1.65],
        ];
        const tightWallTrap = pushedHorizDist < 2.2;
        let bestCand = safeCamPos;
        let bestScore = -1e9;
        for (const [dYaw, liftY, dScale] of arcOffsets) {
          if (dScale < 0 && !tightWallTrap) continue;
          const yAng = this.camYawSmooth + dYaw;
          const rDist = dScale < 0 ? -dScale : candDist * dScale;
          const rawX = this.heroPos.x + Math.sin(yAng) * cp * rDist;
          const rawY = Math.min(
            CAMERA_COLLISION.maxCameraY - 0.08,
            this.heroPos.y + Math.sin(orbitPitch) * rDist + effEyeHeight + liftY,
          );
          const rawZ = this.heroPos.z + Math.cos(yAng) * cp * rDist;
          const cand = enforceCameraClearance(
            { x: rawX, y: rawY, z: rawZ },
            this.heroPos,
            this.world,
            this.camObstacles,
            CAMERA_COLLISION.safeClearance,
          );
          const meshBlocked = this.raycastLandmarkOcclusion(
            this.heroPos.x,
            this.heroPos.y + 0.74,
            this.heroPos.z,
            cand.x,
            cand.y,
            cand.z,
            0.35,
          ).hit;
          const meshLowerBlocked = this.raycastLandmarkOcclusion(
            this.heroPos.x,
            this.heroPos.y + 0.34,
            this.heroPos.z,
            cand.x,
            cand.y,
            cand.z,
            0.35,
          ).hit;
          const lowerBlocked = sweepCameraRayObstacles(
            this.heroPos.x,
            this.heroPos.y + 0.36,
            this.heroPos.z,
            cand.x,
            cand.y,
            cand.z,
            this.camObstacles,
            { radius: 0.16, includeProps: true, steps: 20 },
          ).hit;
          const torsoBlocked = sweepCameraRayObstacles(
            this.heroPos.x,
            this.heroPos.y + 0.74,
            this.heroPos.z,
            cand.x,
            cand.y,
            cand.z,
            this.camObstacles,
            { radius: 0.18, includeProps: true, steps: 20 },
          ).hit;
          const cl = evaluateCameraClearance(cand.x, cand.y, cand.z, this.world, this.camObstacles).minClearance;
          const d3 = Math.hypot(cand.x - this.heroPos.x, cand.y - (this.heroPos.y + 0.64), cand.z - this.heroPos.z);
          const distPenalty = tightWallTrap
            ? d3 < 1.15
              ? (1.15 - d3) * 14
              : 0
            : d3 < minFrameDist
              ? (minFrameDist - d3) * 18
              : d3 > nominalDist * 1.08
                ? (d3 - nominalDist * 1.08) * 10
                : 0;
          const yawPenalty = tightWallTrap ? 0 : Math.abs(dYaw) * 2.2;
          const clearanceBonus = tightWallTrap ? Math.min(cl, 2.0) * 6 : Math.min(cl, 1.2) * 3;
          const score =
            (meshBlocked ? -120 : 25) +
            (meshLowerBlocked ? -45 : 15) +
            (torsoBlocked ? -90 : 20) +
            (lowerBlocked ? -45 : 15) +
            clearanceBonus -
            distPenalty -
            yawPenalty;
          if (score > bestScore) {
            bestScore = score;
            bestCand = cand;
          }
        }
        const blend = closeWallBlocked || tooClose ? 1.0 : clamp((1.25 - pushedHorizDist) / 0.45, 0, 1);
        wantSideX = (bestCand.x - safeCamPos.x) * blend;
        wantSideY = (bestCand.y - safeCamPos.y) * blend;
        wantSideZ = (bestCand.z - safeCamPos.z) * blend;
      }

      if (!this.camInitialized) {
        this.camSidestep.set(wantSideX, wantSideY, wantSideZ);
      } else {
        const trappedEscape = pushedHorizDist < 1.55 || closeWallBlocked;
        const sideSmooth = trappedEscape ? 0.09 : wantSideX !== 0 || wantSideZ !== 0 ? 0.14 : 0.18;
        const sideMaxSpeed = trappedEscape ? 6.5 : 2.8;
        const sideMaxSpeedY = this.walker.grounded ? 0.85 : 1.5;
        this.camSidestep.x = smoothDampScalar(this.camSidestep.x, wantSideX, this.camSidestepVelX, sideSmooth, safeDt, sideMaxSpeed);
        this.camSidestep.y = smoothDampScalar(this.camSidestep.y, wantSideY, this.camSidestepVelY, sideSmooth, safeDt, sideMaxSpeedY);
        this.camSidestep.z = smoothDampScalar(this.camSidestep.z, wantSideZ, this.camSidestepVelZ, sideSmooth, safeDt, sideMaxSpeed);
      }

      if (this.camSidestep.lengthSq() > 1e-6) {
        safeCamPos = enforceCameraClearance(
          {
            x: safeCamPos.x + this.camSidestep.x,
            y: safeCamPos.y + this.camSidestep.y,
            z: safeCamPos.z + this.camSidestep.z,
          },
          this.heroPos,
          this.world,
          this.camObstacles,
          CAMERA_COLLISION.safeClearance,
        );
      }

      // Smooth grounded micro-step vertical discontinuities (e.g. stair risers) while strictly preserving >= 0.365m clearance!
      if (this.camInitialized && this.walker.grounded) {
        const maxGroundedDY = Math.max(0.012, safeDt * 2.35); // <= 0.039m at 60fps
        const clampedY = clamp(safeCamPos.y, this.camCurPos.y - maxGroundedDY, this.camCurPos.y + maxGroundedDY);
        if (
          clampedY !== safeCamPos.y &&
          evaluateCameraClearance(safeCamPos.x, clampedY, safeCamPos.z, this.world, this.camObstacles).minClearance >=
            CAMERA_COLLISION.minClearance + 0.015
        ) {
          safeCamPos = { x: safeCamPos.x, y: clampedY, z: safeCamPos.z };
        }
      }

      this.camCurPos.set(safeCamPos.x, safeCamPos.y, safeCamPos.z);

      // Final exact hero-height FOV safeguard: if actual post-sidestep distance is still tighter than
      // minFrameDist, ensure wantFov keeps protagonist projected height <= 29% (strictly inside 14%–30%)!
      const finalDistToHero = Math.hypot(
        this.camCurPos.x - this.heroPos.x,
        this.camCurPos.y - (this.heroPos.y + OCEAN_STAR.heroVisualHeight * 0.5),
        this.camCurPos.z - this.heroPos.z,
      );
      const minTanHalfFor30 = OCEAN_STAR.heroVisualHeight / (2 * Math.max(finalDistToHero, 1.6) * 0.285);
      const minFovFor30 = (Math.atan(minTanHalfFor30) * 360) / Math.PI;
      if (minFovFor30 > this.camFovSmooth) {
        this.camFovSmooth = Math.min(76, minFovFor30);
      }

      // Compute final look target coupled to orbit pitch, underwater ceiling pin, and actual distance to hero:
      // - At defaultPitch (0.088) on seabed, preserves exact REF1/spawn look framing.
      // - When pitching higher (looking downward) OR approaching water ceiling (+10..+13.5m), smoothly
      //   re-centers gaze toward hero torso so the protagonist NEVER slides off the bottom of the screen!
      const actualHorizDist = Math.hypot(safeCamPos.x - this.heroPos.x, safeCamPos.z - this.heroPos.z);
      const tightT = clamp((2.4 - actualHorizDist) / 1.3, 0, 1);
      const tightFactor = tightT * tightT * (3 - 2 * tightT);
      const pitchDownRaw = clamp((this.camPitchSmooth - fp.defaultPitch) / 0.30, 0, 1);
      const pitchDownFactor = pitchDownRaw * pitchDownRaw * (3 - 2 * pitchDownRaw);
      const ceilingPinRaw = clamp((desiredRawCamY - (CAMERA_COLLISION.maxCameraY - 1.6)) / 1.6, 0, 1);
      const ceilingPinFactor = ceilingPinRaw * ceilingPinRaw * (3 - 2 * ceilingPinRaw);
      const liftPullRaw = clamp((this.camLiftSmooth - 0.35) / 1.0, 0, 1);
      const liftPullFactor = liftPullRaw * liftPullRaw * (3 - 2 * liftPullRaw) * 0.65;
      const sideMag = this.camSidestep.length();
      const sideFocusRaw = clamp(sideMag / 1.2, 0, 1);
      const sideFocusFactor = sideFocusRaw * sideFocusRaw * (3 - 2 * sideFocusRaw);
      const focusHeroFactor = Math.max(tightFactor, pitchDownFactor, ceilingPinFactor, liftPullFactor, sideFocusFactor);

      // When camera sidesteps around a sheer cliff (even to hero's front/side), aim directly at hero so hero is NEVER behind camera!
      const heroCenterY = OCEAN_STAR.heroVisualHeight * 0.64;
      const lookAheadBase = effLookAhead * (1 - focusHeroFactor) + 0.55 * focusHeroFactor;
      const finalLookAhead = lookAheadBase * (1 - sideFocusFactor);
      const finalLookHeight = effLookHeight * (1 - focusHeroFactor) + heroCenterY * focusHeroFactor;

      const fwdX = -Math.sin(this.camYawSmooth) * finalLookAhead;
      const fwdZ = -Math.cos(this.camYawSmooth) * finalLookAhead;
      const lookUpT = clamp((0.02 - this.camPitchSmooth) / 0.24, 0, 1);
      const lookUpScale = portrait ? 2.1 : 3.2;
      const lookUpExtra = lookUpT * lookUpT * (3 - 2 * lookUpT) * lookUpScale * (1 - focusHeroFactor);
      const targetLookX = this.camPivot.x + fwdX;
      const targetLookY = Math.min(
        OCEAN_STAR.waterSurfaceY - 0.35,
        this.camPivot.y + finalLookHeight + lookUpExtra,
      );
      const targetLookZ = this.camPivot.z + fwdZ;

      const camLookSmoothXZ = CAM_LOOK_SMOOTH * (1 - 0.28 * this.smoothRun);
      const camLookSmoothY = this.walker.grounded ? camLookSmoothXZ : 0.052;

      if (!this.camInitialized) {
        this.camCurLook.set(targetLookX, targetLookY, targetLookZ);
        this.camInitialized = true;
      } else {
        this.camCurLook.x = smoothDampScalar(this.camCurLook.x, targetLookX, this.camLookVelX, camLookSmoothXZ, safeDt);
        this.camCurLook.y = smoothDampScalar(this.camCurLook.y, targetLookY, this.camLookVelY, camLookSmoothY, safeDt);
        this.camCurLook.z = smoothDampScalar(this.camCurLook.z, targetLookZ, this.camLookVelZ, camLookSmoothXZ, safeDt);
      }

      // Hard analytical viewport framing guardrail: guarantees protagonist feet clear bottom edge/HUD
      // and head clears top banner on EVERY frame across walking, swimming, pitching, and occlusion!
      wantFov = this.camFovSmooth;
      this.tmpLook.copy(this.camCurLook);
      {
        const cx = this.camCurPos.x;
        const cy = this.camCurPos.y;
        const cz = this.camCurPos.z;
        let fx = this.tmpLook.x - cx;
        let fy = this.tmpLook.y - cy;
        let fz = this.tmpLook.z - cz;
        const distLook = Math.hypot(fx, fy, fz);
        if (distLook > 1e-3) {
          fx /= distLook;
          fy /= distLook;
          fz /= distLook;
          // Right vector R = normalize(F x (0,1,0)) = (-fz, 0, fx) / hypot
          const rLen = Math.hypot(fz, fx);
          if (rLen > 1e-4) {
            const rx = -fz / rLen;
            const rz = fx / rLen;
            // Camera Up vector U = R x F
            const ux = -rz * fy;
            const uy = rz * fx - rx * fz;
            const uz = rx * fy;
            const tanHalfV = Math.tan((wantFov * Math.PI) / 360);
            const aspectNow = Math.max(0.3, camera.aspect || 1);
            const tanHalfH = tanHalfV * aspectNow;

            const hfx = this.heroPos.x - cx;
            const hfy = this.heroPos.y - cy;
            const hfz = this.heroPos.z - cz;
            const hhy = this.heroPos.y + OCEAN_STAR.heroVisualHeight - cy;

            const zFeet = hfx * fx + hfy * fy + hfz * fz;
            const zHead = hfx * fx + hhy * fy + hfz * fz;

            if (zFeet > 0.25 && zHead > 0.25) {
              const yFeet = hfx * ux + hfy * uy + hfz * uz;
              const yHead = hfx * ux + hhy * uy + hfz * uz;
              const ndcFeetY = yFeet / (zFeet * tanHalfV);
              const ndcHeadY = yHead / (zHead * tanHalfV);
              // Portrait leaves clean margin above bottom action buttons (-0.62 => feet y<=81%, full 3D bbox y<=91%);
              // landscape preserves exact REF1 spawn (-0.798 >= -0.82) while preventing edge clipping.
              const minFeetNdcY = portrait ? -0.62 : -0.82;
              const maxHeadNdcY = portrait ? 0.66 : 0.74;

              let deltaPitch = 0;
              if (ndcFeetY < minFeetNdcY) {
                const alphaFeet = Math.atan2(yFeet, zFeet);
                const targetAlphaFeet = Math.atan(minFeetNdcY * tanHalfV);
                deltaPitch = targetAlphaFeet - alphaFeet; // positive => pitch camera downward
              } else if (ndcHeadY > maxHeadNdcY) {
                const alphaHead = Math.atan2(yHead, zHead);
                const targetAlphaHead = Math.atan(maxHeadNdcY * tanHalfV);
                deltaPitch = targetAlphaHead - alphaHead; // negative => pitch camera upward
              }

              if (Math.abs(deltaPitch) > 1e-4) {
                const cpD = Math.cos(deltaPitch);
                const spD = Math.sin(deltaPitch);
                const nfx = fx * cpD - ux * spD;
                const nfy = fy * cpD - uy * spD;
                const nfz = fz * cpD - uz * spD;
                this.tmpLook.set(cx + nfx * distLook, cy + nfy * distLook, cz + nfz * distLook);
                fx = nfx;
                fy = nfy;
                fz = nfz;
              }

              // Horizontal safety guardrail (prevents hero clipping left/right edges during wall sidestep)
              const xMid = hfx * rx + hfz * rz;
              const zMid = 0.5 * (zFeet + zHead);
              const ndcMidX = xMid / (zMid * tanHalfH);
              const maxAbsNdcX = 0.52;
              if (Math.abs(ndcMidX) > maxAbsNdcX) {
                const alphaX = Math.atan2(xMid, zMid);
                const targetAlphaX = Math.atan(Math.sign(ndcMidX) * maxAbsNdcX * tanHalfH);
                const deltaYaw = alphaX - targetAlphaX;
                const cyD = Math.cos(deltaYaw);
                const syD = Math.sin(deltaYaw);
                const nfx = fx * cyD + rx * syD;
                const nfz = fz * cyD + rz * syD;
                this.tmpLook.set(cx + nfx * distLook, cy + fy * distLook, cz + nfz * distLook);
              }
            }
          }
        }
      }

      camera.position.copy(this.camCurPos);
      camera.lookAt(this.tmpLook);
      const companionFraming = clamp((camState.zoom - 1) / 0.20, 0, 1);
      if (portrait && companionFraming > 0 && !this.activeDeep) {
        const framed = this.frameZoomedCompanion(camera, wantFov, wantNear, companionFraming);
        wantFov += (framed.fov - wantFov) * companionFraming;
        filmOffset = framed.filmOffset * companionFraming;
      }

      const finalCl = evaluateCameraClearance(
        camera.position.x,
        camera.position.y,
        camera.position.z,
        this.world,
        this.camObstacles,
      );
      this.camLastDiag = {
        occluded,
        hitId,
        nominalDist,
        armDist: this.camArmDistSmooth,
        extraLift: this.camLiftSmooth,
        minClearance: finalCl.minClearance,
        minClearanceSource: finalCl.source,
      };
    }

    if (camera.near !== wantNear || camera.far !== wantFar || Math.abs(camera.fov - wantFov) > 0.005 || camera.filmOffset !== filmOffset) {
      camera.near = wantNear;
      camera.far = wantFar;
      camera.fov = wantFov;
      camera.filmOffset = filmOffset;
      camera.updateProjectionMatrix();
    }

    this.mats.timeUniform.value = time;
    this.waterSurfaceDome.position.copy(camera.position);
    const deepLook = this.activeDeep ? this.deepLook : undefined;
    const motes = deepLook?.motes.points ?? this.motes;
    motes.position.y = Math.sin(time * 0.6) * 0.28;
    motes.rotation.y = deepLook ? Math.sin(time * 0.12) * 0.026 : time * 0.015;
    // Smooth per-biome atmosphere transition (instant for explicit biome/REF1 presets; smooth 0.32s blend while walking!)
    if (deepLook) {
      deepLook.updateLandmarks(time);
      this.deepPickups?.animate(time);
    } else if (this.camOverride?.biomeOverride) {
      const b = this.camOverride.biomeOverride;
      this.applyBiomeAtmosphere({
        core: b === 'core' ? 1 : 0,
        north: b === 'north' ? 1 : 0,
        east: b === 'east' ? 1 : 0,
        south: b === 'south' ? 1 : 0,
      });
    } else {
      const sampleX = this.camOverride ? this.camOverride.lookAt.x : this.heroPos.x;
      const sampleZ = this.camOverride ? this.camOverride.lookAt.z : this.heroPos.z;
      const targetW = biomeWeightsAt(sampleX, sampleZ);
      const bAlpha = safeDt > 0 ? expDampAlpha(safeDt, 0.32) : 1.0;
      this.applyBiomeAtmosphere({
        core: this.activeBiomeWeights.core + (targetW.core - this.activeBiomeWeights.core) * bAlpha,
        north: this.activeBiomeWeights.north + (targetW.north - this.activeBiomeWeights.north) * bAlpha,
        east: this.activeBiomeWeights.east + (targetW.east - this.activeBiomeWeights.east) * bAlpha,
        south: this.activeBiomeWeights.south + (targetW.south - this.activeBiomeWeights.south) * bAlpha,
      });
    }

    // Commit all three visibility sets and LODs before either camera renders this frame.
    if (this.assembled) this.updateLod(camera.position);
    if (now !== undefined && (battleFrame?.occlusionShot || this.battleOcclusion.active) &&
        this.battleOcclusion.update(now, battleFrame?.occlusionShot, camera, this.pets.battleBodies(),
          (region, offer) => this.visitBattleProps(time, region, offer), battleFrame?.returnAt)) {
      this.sunShadows.invalidateFar();
    }
    this.prepareInstancePasses(camera, now);
    this.animateUnderwaterLife(time, safeDt);
    this.updateFootParticles(safeDt, time);
    onZoneChange?.(this.walker.zone);
  }

  /**
   * Diagnostics: summarize bubble tier distribution, phase staggering, deformation, and vent disturbance.
   */
  getBubbleReport(): BubbleRuntimeReport {
    const tierCounts: [number, number, number] = [0, 0, 0];
    let minRadius = Infinity;
    let maxRadius = 0;
    let minAdjacentRisePhaseDelta = Infinity;
    let minAdjacentSwayPhaseDelta = Infinity;
    let deformRatioMin = Infinity;
    let deformRatioMax = 0;

    for (let i = 0; i < this.bubbleItems.length; i++) {
      const b = this.bubbleItems[i];
      tierCounts[b.tier]++;
      if (b.radius < minRadius) minRadius = b.radius;
      if (b.radius > maxRadius) maxRadius = b.radius;
      if (b.oblateY < deformRatioMin) deformRatioMin = b.oblateY;
      if (b.oblateY > deformRatioMax) deformRatioMax = b.oblateY;

      if (i > 0 && this.bubbleItems[i - 1].ventIndex === b.ventIndex) {
        const prev = this.bubbleItems[i - 1];
        const rawRise = Math.abs(b.phase - prev.phase);
        const dRise = Math.min(rawRise, 1 - rawRise);
        if (dRise < minAdjacentRisePhaseDelta) minAdjacentRisePhaseDelta = dRise;
        const dSway = Math.abs(
          Math.atan2(Math.sin(b.swayPhase - prev.swayPhase), Math.cos(b.swayPhase - prev.swayPhase)),
        );
        if (dSway < minAdjacentSwayPhaseDelta) minAdjacentSwayPhaseDelta = dSway;
      }
    }

    const sizeTierCount = tierCounts.filter((c) => c > 0).length;
    const bp = (this.mats.bubble.userData?.bubblePhysics ?? {}) as Record<string, unknown>;
    return {
      count: this.bubbleItems.length,
      ventCount: this.bubbleVents.length,
      rippleCount: this.bubbleRippleCount,
      sandPuffCount: this.bubbleSandPuffs.length,
      tierCounts,
      sizeTierCount,
      minRadius: Number(minRadius.toFixed(4)),
      maxRadius: Number(maxRadius.toFixed(4)),
      minAdjacentRisePhaseDelta: Number(
        (Number.isFinite(minAdjacentRisePhaseDelta) ? minAdjacentRisePhaseDelta : 0).toFixed(4),
      ),
      minAdjacentSwayPhaseDelta: Number(
        (Number.isFinite(minAdjacentSwayPhaseDelta) ? minAdjacentSwayPhaseDelta : 0).toFixed(4),
      ),
      allAdjacentPhasesDistinct: minAdjacentRisePhaseDelta > 0.005 && minAdjacentSwayPhaseDelta > 0.05,
      deformRatioMin: Number(deformRatioMin.toFixed(4)),
      deformRatioMax: Number(deformRatioMax.toFixed(4)),
      material: {
        blending: String(bp.blending ?? (this.mats.bubble.blending === THREE.NormalBlending ? 'normal' : 'other')),
        centerAlpha: Number(bp.centerAlpha ?? 0),
        hasSpecularPinpoint: Boolean(bp.hasSpecularPinpoint),
        hasRefractionReflection: Boolean(bp.hasRefractionReflection),
        hasCapillaryDeformation: Boolean(bp.hasCapillaryDeformation),
      },
    };
  }

  /**
   * Renders an isolated single bubble using the live `mats.bubble` ShaderMaterial to an offscreen
   * 128x128 RGBA WebGLRenderTarget and measures actual GPU pixel alpha median & edge-vs-center luma.
   */
  measureRenderedBubblePixels(): BubblePixelMetrics | null {
    const renderer = this.rendererRef;
    if (!renderer) return null;

    const size = 128;
    const rt = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });

    const tmpScene = new THREE.Scene();
    const tmpCam = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    tmpCam.position.set(0, 0, 4.4);
    tmpCam.lookAt(0, 0, 0);
    tmpCam.updateMatrixWorld();

    const probeGeo = this.bubbleGroups[0]?.instances.mesh.geometry ?? new THREE.SphereGeometry(1, 18, 14);
    const probeMesh = new THREE.Mesh(probeGeo, this.mats.bubble);
    probeMesh.scale.set(1.06, 0.88, 1.06);
    tmpScene.add(probeMesh);

    const prevTarget = renderer.getRenderTarget();
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevToneMapping = renderer.toneMapping;

    const buf = new Uint8Array(size * size * 4);
    try {
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, true);
      renderer.render(tmpScene, tmpCam);
      renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf);
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClearColor, prevClearAlpha);
      renderer.toneMapping = prevToneMapping;
      rt.dispose();
    }

    let minX = size;
    let maxX = -1;
    let minY = size;
    let maxY = -1;
    const alphas: number[] = [];

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const a = buf[i + 3] / 255;
        if (a > 0.005) {
          alphas.push(a);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (alphas.length === 0) {
      return {
        coveredPixels: 0,
        alphaMedian: 1,
        alphaCenterMean: 1,
        alphaRimMean: 0,
        alphaMax: 0,
        centerLuma: 1,
        rimLuma: 0,
        centerEffectiveLuma: 1,
        rimEffectiveLuma: 0,
        specMaxLuma: 0,
        specBrightFraction: 0,
      };
    }

    alphas.sort((a, b) => a - b);
    const alphaMedian = alphas[Math.floor(alphas.length * 0.5)];
    const alphaMax = alphas[alphas.length - 1];

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const rx = Math.max(1, (maxX - minX) * 0.5);
    const ry = Math.max(1, (maxY - minY) * 0.5);

    let centerCount = 0;
    let centerAlphaSum = 0;
    let centerLumaSum = 0;
    let centerEffSum = 0;
    let rimCount = 0;
    let rimAlphaSum = 0;
    let rimLumaSum = 0;
    let rimEffSum = 0;
    let specMaxLuma = 0;
    let specBrightCount = 0;

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const i = (y * size + x) * 4;
        const a = buf[i + 3] / 255;
        if (a <= 0.005) continue;
        const r = buf[i] / 255;
        const g = buf[i + 1] / 255;
        const b = buf[i + 2] / 255;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const eff = luma * a;
        if (luma > specMaxLuma) specMaxLuma = luma;
        if (luma > 0.85 && a > 0.45) specBrightCount++;

        const rn = Math.hypot((x - cx) / rx, (y - cy) / ry);
        if (rn <= 0.38) {
          centerCount++;
          centerAlphaSum += a;
          centerLumaSum += luma;
          centerEffSum += eff;
        } else if (rn >= 0.72 && rn <= 0.96) {
          rimCount++;
          rimAlphaSum += a;
          rimLumaSum += luma;
          rimEffSum += eff;
        }
      }
    }

    return {
      coveredPixels: alphas.length,
      alphaMedian: Number(alphaMedian.toFixed(4)),
      alphaCenterMean: Number((centerCount ? centerAlphaSum / centerCount : 0).toFixed(4)),
      alphaRimMean: Number((rimCount ? rimAlphaSum / rimCount : 0).toFixed(4)),
      alphaMax: Number(alphaMax.toFixed(4)),
      centerLuma: Number((centerCount ? centerLumaSum / centerCount : 0).toFixed(4)),
      rimLuma: Number((rimCount ? rimLumaSum / rimCount : 0).toFixed(4)),
      centerEffectiveLuma: Number((centerCount ? centerEffSum / centerCount : 0).toFixed(4)),
      rimEffectiveLuma: Number((rimCount ? rimEffSum / rimCount : 0).toFixed(4)),
      specMaxLuma: Number(specMaxLuma.toFixed(4)),
      specBrightFraction: Number((specBrightCount / alphas.length).toFixed(4)),
    };
  }

  /**
   * Synchronizes volumetric god-ray depth soft-intersection & real sun shadow-map occlusion uniforms (#05).
   * Called right before VolumetricGodRayPass renders Layer 2 in OceanStarPostPipeline.
   */
  syncVolumetricUniforms(
    camera: THREE.PerspectiveCamera,
    depthTex: THREE.DepthTexture | null,
    width: number,
    height: number,
  ): void {
    const sh = this.mats.shared;
    sh.uResolution.value.set(Math.max(1, width), Math.max(1, height));
    sh.uCameraNear.value = camera.near;
    sh.uCameraFar.value = camera.far;
    if (this.deepLook) this.deepLook.rays.mesh.material.depthTest = !depthTex;

    if (depthTex) {
      sh.uSceneDepth.value = depthTex;
      sh.uUseSceneDepth.value = 1.0;
      this.mats.godRay.depthTest = false;
      this.eastGodRayMat.depthTest = false;
    } else {
      sh.uUseSceneDepth.value = 0.0;
      this.mats.godRay.depthTest = true;
      this.eastGodRayMat.depthTest = true;
    }

    const shadowDepthTex = this.sunLight.shadow.map?.depthTexture ?? null;
    const farShadow = this.sunShadows.farLight.shadow;
    if (this.sunLight.castShadow && shadowDepthTex && this.rendererRef?.shadowMap.enabled) {
      sh.uSunShadowMap.value = shadowDepthTex;
      sh.uSunShadowMatrix.value.copy(this.sunLight.shadow.matrix);
      sh.uFarSunShadowMatrix.value.copy(farShadow.matrix);
      sh.uHasShadowMap.value = this.sunShadows.cascaded ? 2.0 : 1.0;
    } else {
      sh.uHasShadowMap.value = 0.0;
    }
  }

  getShadowStatus() {
    return this.sunShadows.getStatus();
  }

  getDeepLookStatus() {
    const deep = this.activeDeep ? this.deepLook : undefined;
    if (!deep) return null;
    return {
      ambientRatio: this.hemiLight.intensity / SHOAL_HEMISPHERE_INTENSITY,
      visibilityM: deep.emission.visibility.value,
      shallowVisibilityM: HEIGHT_FOG_DEFAULTS.fogFarEnd,
      shafts: deep.rays.mesh.count,
      shaftSamples: deep.rays.mesh.material.uniforms.uDeepSamples.value as number,
      particles: deep.motes.points.geometry.drawRange.count,
      particleSize: (deep.motes.points.material as THREE.PointsMaterial).size,
      bubbleRiseSpeed: Math.max(...deep.bubbles.items.map((item) => item.speed)),
      visibleBubbles: deep.bubbles.groups.reduce((count, group) => count + group.instances.mesh.count, 0),
      fishSchools: deep.fish.schools.length,
      fishCount: deep.fish.schools.reduce((count, school) => count + Math.floor(school.fish.length * this.quality.density.fish), 0),
      visibleFish: deep.fish.schools.reduce((count, school) => count + school.instances.main.mesh.count, 0),
      smallFishCount: deep.smallFish.items.length,
      visibleSmallFish: deep.smallFish.buffers.main.mesh.count,
      fishScaleRange: deep.fish.schools.map(({ spec }) => spec.scaleRange),
    };
  }

  /** Dynamic focus target distance (in meters) for depth-aware DOF (#11). */
  getFocusTargetDistance(camera: THREE.PerspectiveCamera): number {
    if (this.battleFocusDistance !== undefined) return this.battleFocusDistance;
    if (this.camOverride) {
      return clamp(camera.position.distanceTo(this.camOverride.lookAt), 4.0, 28.0);
    }
    const dist = camera.position.distanceTo(this.heroPos);
    return clamp(dist + 2.2, 4.5, 22.0);
  }

  private updateWaterReflectionCamera(camera: THREE.PerspectiveCamera): void {
    // #07: Lock planar reflection mirror strictly to the true physical water surface y = 16.5m
    const planeY = OCEAN_STAR.waterSurfaceY;
    this.waterReflectionPlaneY = planeY;
    this.mats.shared.uReflPlaneY.value = planeY;
    this.waterReflectionClipPlane.constant = planeY + 0.15;

    camera.getWorldDirection(this.reflDirTmp);
    this.reflLookTmp.copy(camera.position).addScaledVector(this.reflDirTmp, 24.0);

    const rc = this.waterReflectionCamera;
    rc.fov = camera.fov;
    rc.aspect = camera.aspect || 16 / 9;
    rc.near = camera.near;
    rc.far = Math.min(camera.far, 320);
    rc.position.set(camera.position.x, 2 * planeY - camera.position.y, camera.position.z);
    // Avoid gimbal lock when looking nearly straight up at the Snell window
    if (Math.abs(this.reflDirTmp.y) > 0.96) {
      rc.up.set(0, 0, -1);
    } else {
      rc.up.set(0, 1, 0);
    }
    rc.lookAt(this.reflLookTmp.x, 2 * planeY - this.reflLookTmp.y, this.reflLookTmp.z);
    rc.updateProjectionMatrix();
    rc.updateMatrixWorld();
    this.mats.shared.uReflViewProj.value.multiplyMatrices(rc.projectionMatrix, rc.matrixWorldInverse);
    const portrait = this.mats.shared.uUpsampleReflection.value && rc.aspect < 1;
    this.mats.shared.uReflectionRotated.value = portrait ? 1 : 0;
    if (portrait) {
      // Fit the long axis of the mirrored image in the long axis of the same physical RT.
      rc.projectionMatrix.premultiply(this.portraitReflectionRotation);
      rc.projectionMatrixInverse.copy(rc.projectionMatrix).invert();
    }
  }

  /** Render the mirrored view using the visibility and LOD snapshot prepared for this frame. */
  renderWaterReflection(): void {
    const renderer = this.rendererRef;
    const scene = this.sceneRef;
    if (!renderer || !scene || !this.revealed || !this.quality.reflectionSize) return;

    const deepLook = this.activeDeep ? this.deepLook : undefined;
    const motes = deepLook?.motes.points ?? this.motes;
    const bubbleGroup = deepLook?.bubbles.group ?? this.bubbleGroupRoot;

    // Hide dome & tiny atmospheric overlays during reflection pass for speed and crisp landmark silhouettes
    const prevDomeVis = this.waterSurfaceDome.visible;
    const prevGodVis = this.godRayMesh.visible;
    const prevGodDustVis = this.godRayDustPoints.visible;
    const prevEastGodVis = this.eastGodRayMesh.visible;
    const prevMotesVis = motes.visible;
    const prevBubVis = bubbleGroup.visible;
    const prevDustVis = this.footDustMesh.visible;
    const prevFootBubVis = this.footBubbleMesh.visible;
    const prevShadow = renderer.shadowMap.enabled;
    const prevTarget = renderer.getRenderTarget();
    renderer.getClearColor(this.reflectionClearColor);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevToneMapping = renderer.toneMapping;
    const prevClipPlanes = renderer.clippingPlanes;
    const prevLocalClip = renderer.localClippingEnabled;

    this.waterSurfaceDome.visible = false;
    this.godRayMesh.visible = false;
    this.godRayDustPoints.visible = false;
    this.eastGodRayMesh.visible = false;
    motes.visible = false;
    bubbleGroup.visible = false;
    this.footDustMesh.visible = false;
    this.footBubbleMesh.visible = false;
    // Swap out RT texture before binding RT as framebuffer to guarantee zero WebGL2 feedback loops!
    this.mats.shared.uSceneReflectionMap.value = this.mats.fallbackReflectionTex;
    this.mats.shared.uReflectionPass.value = 1.0;

    try {
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.localClippingEnabled = true;
      renderer.clippingPlanes = [this.waterReflectionClipPlane];
      renderer.setRenderTarget(this.waterReflectionRT);
      renderer.setClearColor(0x041a42, 0.0);
      renderer.clear(true, true, true);
      renderer.render(scene, this.waterReflectionCamera);
      this.waterReflectionFrames++;
    } finally {
      renderer.clippingPlanes = prevClipPlanes;
      renderer.localClippingEnabled = prevLocalClip;
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(this.reflectionClearColor, prevClearAlpha);
      renderer.toneMapping = prevToneMapping;
      renderer.shadowMap.enabled = prevShadow;
      this.waterSurfaceDome.visible = prevDomeVis;
      this.godRayMesh.visible = prevGodVis;
      this.godRayDustPoints.visible = prevGodDustVis;
      this.eastGodRayMesh.visible = prevEastGodVis;
      motes.visible = prevMotesVis;
      bubbleGroup.visible = prevBubVis;
      this.footDustMesh.visible = prevDustVis;
      this.footBubbleMesh.visible = prevFootBubVis;
      this.mats.shared.uReflectionPass.value = 0.0;
      this.mats.shared.uSceneReflectionMap.value = this.waterReflectionRT.texture;
    }
  }

  /**
   * GPU readback verification for A38 ⑤ water reflection layer:
   * 1) Reads live `waterReflectionRT` pixels to confirm real 3D scene geometry & color variance are captured.
   * 2) Renders the live `waterSurfaceDome` with reflection ON vs OFF into a 160x90 probe RT and measures
   *    exact pixel deltas across the upper water surface band.
   */
  measureWaterReflectionPixels(): WaterReflectionPixelMetrics | null {
    const renderer = this.rendererRef;
    const cam = this.lastCameraRef;
    if (!renderer || !cam || !this.quality.reflectionSize) return null;

    this.renderWaterReflection();

    const rtW = this.waterReflectionRT.width;
    const rtH = this.waterReflectionRT.height;
    const rtBuf = new Uint8Array(rtW * rtH * 4);
    renderer.readRenderTargetPixels(this.waterReflectionRT, 0, 0, rtW, rtH, rtBuf);

    let covered = 0;
    let lumaSum = 0;
    let lumaSqSum = 0;
    const totalRt = rtW * rtH;
    for (let i = 0; i < totalRt; i++) {
      const idx = i * 4;
      if (rtBuf[idx + 3] > 12) {
        covered++;
        const l = 0.299 * rtBuf[idx] + 0.587 * rtBuf[idx + 1] + 0.114 * rtBuf[idx + 2];
        lumaSum += l;
        lumaSqSum += l * l;
      }
    }
    const rtCoverage = covered / Math.max(1, totalRt);
    const rtMeanLuma = covered > 0 ? lumaSum / covered : 0;
    const rtColorStd = covered > 0 ? Math.sqrt(Math.max(0, lumaSqSum / covered - rtMeanLuma * rtMeanLuma)) : 0;

    // Render waterSurfaceDome alone into a 160x90 probe RT with reflection ON vs OFF
    const pW = 160;
    const pH = 90;
    const probeRT = new THREE.WebGLRenderTarget(pW, pH, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    const probeScene = new THREE.Scene();
    const probeDome = new THREE.Mesh(this.waterSurfaceDome.geometry, this.mats.waterSurfaceDome);
    probeDome.position.copy(cam.position);
    probeScene.add(probeDome);

    const prevTarget = renderer.getRenderTarget();
    const prevTone = renderer.toneMapping;
    const prevStr = this.mats.shared.uReflectionStrength.value;
    const bufOn = new Uint8Array(pW * pH * 4);
    const bufOff = new Uint8Array(pW * pH * 4);

    try {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.setRenderTarget(probeRT);

      this.mats.shared.uReflectionStrength.value = prevStr;
      renderer.clear(true, false, false);
      renderer.render(probeScene, cam);
      renderer.readRenderTargetPixels(probeRT, 0, 0, pW, pH, bufOn);

      this.mats.shared.uReflectionStrength.value = 0.0;
      renderer.clear(true, false, false);
      renderer.render(probeScene, cam);
      renderer.readRenderTargetPixels(probeRT, 0, 0, pW, pH, bufOff);
    } finally {
      this.mats.shared.uReflectionStrength.value = prevStr;
      renderer.setRenderTarget(prevTarget);
      renderer.toneMapping = prevTone;
      probeRT.dispose();
    }

    // Measure upper water surface band (y in [0.58*pH, pH)) where water dome is visible above reef horizon
    const yStart = Math.floor(pH * 0.58);
    let bandCount = 0;
    let deltaSum = 0;
    let maxDelta = 0;
    let changed = 0;
    for (let y = yStart; y < pH; y++) {
      for (let x = 0; x < pW; x++) {
        const idx = (y * pW + x) * 4;
        const dr = Math.abs(bufOn[idx] - bufOff[idx]);
        const dg = Math.abs(bufOn[idx + 1] - bufOff[idx + 1]);
        const db = Math.abs(bufOn[idx + 2] - bufOff[idx + 2]);
        const dMean = (dr + dg + db) / 3;
        const dMax = Math.max(dr, dg, db);
        deltaSum += dMean;
        if (dMax > maxDelta) maxDelta = dMax;
        if (dMax >= 2) changed++;
        bandCount++;
      }
    }
    const domeMeanDelta = bandCount > 0 ? deltaSum / bandCount : 0;
    const domeChangedFraction = bandCount > 0 ? changed / bandCount : 0;
    const pixelDetectable = rtCoverage >= 0.15 && rtColorStd >= 4.0 && maxDelta >= 4 && domeChangedFraction >= 0.08;

    return {
      rtWidth: rtW,
      rtHeight: rtH,
      rtCoverage: Number(rtCoverage.toFixed(4)),
      rtMeanLuma: Number(rtMeanLuma.toFixed(2)),
      rtColorStd: Number(rtColorStd.toFixed(2)),
      domeMeanDelta: Number(domeMeanDelta.toFixed(2)),
      domeMaxDelta: Math.round(maxDelta),
      domeChangedFraction: Number(domeChangedFraction.toFixed(4)),
      reflectionVisibilityPct: Number((domeChangedFraction * 100).toFixed(1)),
      pixelDetectable,
    };
  }

  /** Detect any leftover primitive procedural robot nodes/materials anywhere in the scene. */
  detectPrimitiveRobotNodes(): boolean {
    if (!this.sceneRef) return false;
    let found = false;
    const forbiddenNames = new Set(['eye', 'torso', 'skull', 'visor', 'antenna']);
    this.sceneRef.traverse((o) => {
      if (o.parent && o.parent.name === 'seer-hero') {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.material && (m.material as THREE.MeshLambertMaterial).isMeshLambertMaterial) {
          found = true;
        }
      }
      if (this.robotView && o !== this.robotView.group && o.name && forbiddenNames.has(o.name)) {
        let p: THREE.Object3D | null = o.parent;
        while (p) {
          if (p === this.robotView.group) {
            found = true;
            break;
          }
          p = p.parent;
        }
      }
      if (this.robotView && (o as THREE.Mesh).isMesh) {
        let insideHero = false;
        let p: THREE.Object3D | null = o.parent;
        while (p) {
          if (p === this.robotView.group) {
            insideHero = true;
            break;
          }
          p = p.parent;
        }
        if (insideHero && !o.name.startsWith('seer-hero-contact-shadow')) {
          const mat = (o as THREE.Mesh).material;
          const mats = Array.isArray(mat) ? mat : [mat];
          for (const mm of mats) {
            if ((mm as THREE.MeshLambertMaterial).isMeshLambertMaterial) {
              found = true;
            }
          }
        }
      }
    });
    return found;
  }

  getInstanceLodReport() {
    if (this.activeDeep) return { batches: this.activeDeep.lodBatches.map((batch) => batch.audit()), animated: [] };
    const animated = [
      ...this.bubbleGroups.map(({ instances }) => instances),
      this.bubbleSandDust,
      ...this.fishSchools.flatMap(({ instances }) => [instances.main, instances.reflection]),
      this.smallFishBuffers.main,
      this.smallFishBuffers.reflection,
      this.jellyfishInstances,
      this.algaeRibbonInstances,
    ];
    return {
      batches: this.lodBatches.map((batch) => batch.audit()),
      animated: animated.map(({ mesh }) => ({
        name: mesh.name,
        count: mesh.count,
        matrixVersion: mesh.instanceMatrix.version,
      })),
    };
  }

  verifyRuntime(): OceanStarRuntimeReport {
    const anchors: Record<string, number> = {};
    for (const name of REQUIRED_ANCHORS) {
      let count = 0;
      this.group.traverse((o) => {
        if (o.name === name) count++;
      });
      anchors[name] = count;
    }
    const walkability = this.cachedWalkability ?? (this.cachedWalkability = analyzeOceanStarWalkability(this.shallowWorld, 0.5));
    const terrainChunks = this.terrainSystem.getStats();
    const tiers = { near: 0, mid: 0, far: 0 };
    for (const p of this.world.placements) {
      tiers[p.tier]++;
    }
    let nearRealCount = 0;
    let farSilhouetteCount = 0;
    const proxLandmarks = this.proximityLodEntries.map((e) => {
      if (e.mode === 'near-real') nearRealCount++;
      else farSilhouetteCount++;
      return {
        id: e.spec.id,
        kind: e.spec.kind,
        sector: e.spec.sector,
        mode: e.mode,
        distM: Number(e.lastDistM.toFixed(1)),
        walkableApproach: e.spec.walkableApproach,
      };
    });
    const info = this.getRenderInfo?.() ?? null;
    const gMat = this.terrainSystem.primaryMesh.material as THREE.MeshToonMaterial;
    const cStr = (gMat.userData?.uCausticStrength as { value: number } | undefined)?.value ?? 0;

    let visibleInstances = 0;
    let totalInstances = 0;
    for (const b of this.lodBatches) {
      visibleInstances += b.visibleCount;
      totalInstances += b.totalCount;
    }

    const visRef1 = countPlacementsInFrustum(
      this.world.placements,
      REF1_CAM.pos,
      REF1_CAM.lookAt,
      REF1_CAM.fov,
      16 / 9,
    );

    return {
      anchors,
      walkability,
      renderInfo: info ? { calls: info.calls, triangles: info.triangles } : null,
      assets: oceanStarGlbBank.getSummary(),
      heroSource: this.robotView?.source ?? 'missing',
      revealed: this.revealed,
      hasPrimitiveRobotNodes: this.detectPrimitiveRobotNodes(),
      shadows: {
        shadowMapEnabled: Boolean(this.rendererRef?.shadowMap.enabled),
        shadowLightEnabled: this.sunLight.castShadow,
        shadowMapType:
          this.rendererRef?.shadowMap.type === THREE.PCFSoftShadowMap ||
          (this.rendererRef?.shadowMap.type === THREE.PCFShadowMap && this.sunLight.shadow.radius >= 2.0)
            ? 'PCFSoftShadowMap'
            : String(this.rendererRef?.shadowMap.type ?? 'none'),
        shadowMapSize: this.sunLight.shadow.mapSize.x,
        shadowCoverageSpanM: Math.round(this.sunLight.shadow.camera.right - this.sunLight.shadow.camera.left),
        shadowRadius: this.sunLight.shadow.radius,
        contactShadowCount: this.contactShadowCount,
        radialContactCount: this.contactShadowResult?.radialCount ?? 0,
        linearContactCount: this.contactShadowResult?.linearCount ?? 0,
        contactShadowDrawCalls: this.contactShadowResult?.drawCalls ?? 0,
        heroContactShadow: Boolean(this.robotView?.group.getObjectByName('seer-hero-contact-shadow')),
      },
      lighting: {
        sunColorHex: `#${this.sunLight.color.getHexString()}`,
        sunIntensity: Number(this.sunLight.intensity.toFixed(3)),
        hemiIntensity: Number(this.hemiLight.intensity.toFixed(3)),
        scatterFillIntensity: Number(this.scatterFill.intensity.toFixed(3)),
        depthAttenEnabled: this.mats.shared.uDepthAtten.value > 0,
      },
      heroAnimation: this.robotView?.getAnimationState() ?? null,
      groundCaustics: {
        enabled: Boolean(gMat.userData?.caustics),
        hasCausticMap: Boolean(gMat.userData?.uCausticMap),
        strength: cStr,
        depthModulated: Boolean(gMat.userData?.depthModulatedCaustics),
        waterSurfaceY: this.mats.shared.uWaterSurfaceY.value,
        spec: {
          type: String(gMat.userData?.causticSpec?.type ?? 'unknown'),
          resolution: Number(gMat.userData?.causticSpec?.resolution ?? 0),
          chromaticDispersion: Boolean(gMat.userData?.causticSpec?.chromaticDispersion),
          maxBoost: Number(gMat.userData?.causticSpec?.maxBoost ?? 1),
        },
      },
      postProcess: this.getPostStatus?.() ?? null,
      lod: {
        managedBatches: this.lodBatches.length,
        visibleInstances,
        totalInstances,
      },
      underwater: {
        hasWaterSurfaceDome: Boolean(this.group.getObjectByName('underwater-surface-dome')),
        hasSkyDome: Boolean(this.group.getObjectByName('ocean-star-sky')),
        godRayCount: this.godRayCount,
        godRaysA46: { ...this.godRayStats },
        bubbleCount: this.bubbleTotalCount,
        bubbles: this.getBubbleReport(),
        fishCount: this.fishTotalCount,
        moteCount: this.motes.geometry.drawRange.count,
        waterPhysics: {
          snellWindow: Boolean(this.mats.waterSurfaceDome.userData?.waterPhysics?.snellWindow),
          totalInternalReflection: Boolean(
            this.mats.waterSurfaceDome.userData?.waterPhysics?.totalInternalReflection,
          ),
          multiFreqRipples: Boolean(this.mats.waterSurfaceDome.userData?.waterPhysics?.multiFreqRipples),
          waveOctaves: Number(this.mats.waterSurfaceDome.userData?.waterPhysics?.waveOctaves ?? 0),
          depthModulatedCaustics: Boolean(gMat.userData?.depthModulatedCaustics),
          sceneReflection: this.quality.reflectionSize !== null,
        },
        waterReflection: {
          enabled: this.quality.reflectionSize !== null,
          layerName: this.waterReflectionRT.texture.name || 'water-reflection-layer',
          type: 'planar-mirrored-rt',
          rtWidth: this.quality.reflectionSize ? this.waterReflectionRT.width : 0,
          rtHeight: this.quality.reflectionSize ? this.waterReflectionRT.height : 0,
          planeY: Number(this.waterReflectionPlaneY.toFixed(2)),
          strength: Number(this.mats.shared.uReflectionStrength.value.toFixed(2)),
          renderedFrames: this.waterReflectionFrames,
          reflectsSceneContent: this.quality.reflectionSize !== null && this.waterReflectionFrames > 0,
          threeStageTransition: Number(gMat.userData?.waterTransition?.stageCount ?? 0) === 3,
          shorelineFoam: Boolean(gMat.userData?.waterTransition?.hasShorelineFoam),
        },
        heightFog: getHeightFogSnapshot(this.mats.shared),
        distantLayers: this.distantBackdropMeta.layerCount,
        hasAbyssalBasin: this.distantBackdropMeta.hasAbyssalBasin,
      },
      terrain: {
        layers: Number(gMat.userData?.terrainLayers ?? 4),
        cc0TexturesLoaded: this.mats.terrainTextures.loaded,
        maxWalkableSlopeDeg: Number(walkability.maxWalkableSlopeDeg.toFixed(2)),
        vertexCount: terrainChunks.activeVertexCount,
        sandRipples: {
          scaleCount: Number(gMat.userData?.sandRipples?.scaleCount ?? 0),
          scales: Array.isArray(gMat.userData?.sandRipples?.scales)
            ? [...(gMat.userData.sandRipples.scales as string[])]
            : [],
          domainWarped: Boolean(gMat.userData?.sandRipples?.domainWarped),
          singleSine: Boolean(gMat.userData?.sandRipples?.singleSine ?? true),
        },
      },
      materials: (() => {
        const coralMats: THREE.Material[] = [
          this.mats.smallCoralPink,
          this.mats.smallCoralPurple,
          this.mats.smallCoralOrange,
          this.mats.smallCoralCyan,
        ];
        for (const id of ['coral-orange', 'coral-pink', 'coral-purple', 'coral-blue', 'blob-green', 'starfish', 'mushroom-pink'] as const) {
          const a = oceanStarGlbBank.getCached(id);
          if (a) coralMats.push(a.material);
        }
        let coralCount = 0;
        let viewDepAll = true;
        let maxStr = 0;
        for (const m of coralMats) {
          const sss = m.userData?.subsurfaceScattering as { enabled?: boolean; viewDependent?: boolean; strength?: number } | undefined;
          if (sss?.enabled) {
            coralCount++;
            if (!sss.viewDependent) viewDepAll = false;
            if ((sss.strength ?? 0) > maxStr) maxStr = sss.strength ?? 0;
          }
        }
        const irid = (this.cc0ShellMat?.userData?.iridescence ?? {}) as {
          enabled?: boolean;
          strength?: number;
          ior?: number;
          thicknessNm?: number;
          sandBurial?: boolean;
        };
        const hiIds = ['rock-pitted-a', 'coral-orange', 'stone-emblem', 'plateau-a', 'cave-glow', 'stairs'] as const;
        const trianglesById: Record<string, number> = {};
        let minTriangles = Infinity;
        let loadedCount = 0;
        for (const id of hiIds) {
          const a = oceanStarGlbBank.getCached(id);
          const tris = a?.triangles ?? 0;
          trianglesById[id] = tris;
          if (a) loadedCount++;
          if (tris < minTriangles) minTriangles = tris;
        }
        if (!Number.isFinite(minTriangles)) minTriangles = 0;
        return {
          coralSss: {
            enabled: coralCount >= 8,
            viewDependent: coralCount >= 8 && viewDepAll,
            coralCount,
            maxStrength: Number(maxStr.toFixed(3)),
          },
          shellIridescence: {
            enabled: Boolean(irid.enabled),
            strength: Number((irid.strength ?? 0).toFixed(3)),
            ior: Number((irid.ior ?? 0).toFixed(3)),
            thicknessNm: Number(irid.thicknessNm ?? 0),
            sandBurial: Boolean(irid.sandBurial),
          },
          sandstoneMasonry: { ...this.sandstoneMasonryMeta },
          hiAssets: {
            required: [...hiIds],
            loadedCount,
            minTriangles,
            trianglesById,
            allHighPoly: loadedCount === 6 && minTriangles >= 11000,
          },
        };
      })(),
      density: {
        totalPlacements: this.world.placements.length,
        visibleInRef1: visRef1.visibleCount,
        instancedElements: this.instancedElementsCount,
        cc0ShellLoaded: this.cc0ShellLoaded,
      },
      camera: {
        mode: this.cameraMode,
        fov: this.lastCameraRef?.fov ?? OCEAN_STAR_CAMERAS.freePlay.fovLandscape,
        heroScreenHeightFraction: Number(this.measureHeroScreenHeightFraction().toFixed(4)),
        ref1Fov: REF1_CAM.fov,
        freePlayFov: OCEAN_STAR_CAMERAS.freePlay.fovLandscape,
        freePlayEyeHeightOffset: OCEAN_STAR_CAMERAS.freePlay.eyeHeightOffset,
        baselineEyeHeightOffset: OCEAN_STAR_CAMERA_BASELINE.eyeHeightOffset,
        foregroundFraming: this.measureForegroundFraming(),
        minClearance: Number(this.camLastDiag.minClearance.toFixed(4)),
        minClearanceSource: this.camLastDiag.minClearanceSource,
      },
      worldExpansion: {
        walkableAreaM2: Number(walkability.walkableAreaM2.toFixed(2)),
        baselineWalkableAreaM2: WORLD_EXPANSION_SPEC.baselineWalkableAreaM2,
        expansionRatio: Number(
          (walkability.walkableAreaM2 / WORLD_EXPANSION_SPEC.baselineWalkableAreaM2).toFixed(2),
        ),
        terrainChunks,
        tiers,
        horizon360: { ...this.expandedHorizonMeta },
        proximityLod: {
          total: this.proximityLodEntries.length,
          nearRealCount,
          farSilhouetteCount,
          landmarks: proxLandmarks,
        },
        godRays360Count: this.godRayCount,
      },
      biome: {
        activeBiome: this.activeBiomeId,
        activeWeights: { ...this.activeBiomeWeights },
        biomeCount: BIOME_IDS.length,
        metrics: analyzeBiomeMetrics(this.world, 0.5),
      },
      ecology: {
        fishSchoolGroups: this.fishSchools.length,
        fishCount: this.fishTotalCount,
        baselineFishCount: BASELINE_FISH_COUNT,
        fishDepthLayers: FISH_DEPTH_LAYERS.filter((layer) => (this.fishCountByLayer[layer] ?? 0) > 0).length,
        fishCountByLayer: { ...this.fishCountByLayer },
        fishScatteringCount: this.fishSchools.reduce(
          (acc, s) => acc + s.fish.filter((f) => f.scattered).length,
          0,
        ),
        smallFishCount: this.smallFishCount,
        smallFishShoals: this.world.ecology.smallFishShoals.length,
        jellyfishCount: this.jellyfishSpecs.length,
        algaeRibbonCount: this.algaeRibbonSpecs.length,
        seagrassBandGroups: this.seagrassBandGroups,
        seagrassZones: new Set(this.world.ecology.seagrassBands.map((b) => b.zone)).size || SEAGRASS_ZONE_IDS.length,
        seagrassCurrentDir: { ...SEABED_CURRENT_DIR },
        bubbleSourceGroups: this.bubbleGroups.length,
        bubbleSourceCount: this.world.ecology.bubbleSources.length,
        reefCreviceSources: this.world.ecology.bubbleSources.filter((s) => s.anchorType === 'reef-crevice').length,
        sandVentSources: this.world.ecology.bubbleSources.filter((s) => s.anchorType === 'sand-vent').length,
        bubbleRippleCount: this.bubbleRippleCount,
        coralBreathEnabled: Boolean(this.mats.smallCoralPink.userData?.coralBreath),
        coralBreathRange: [CORAL_PULSE_SPEC.minIntensity, CORAL_PULSE_SPEC.maxIntensity],
        waterDepthBands: WATER_DEPTH_BANDS.length,
      },
      valueHierarchy: {
        tiers: ['foreground-dark', 'midground-midtone', 'background-bright-mist'],
        fgFrameRockCount:
          this.lodBatches.find(({ mesh }) => mesh.name === 'fg-frame-rocks-instanced')?.totalCount ?? 0,
        fgFrameSeagrassCount:
          this.lodBatches.find(({ mesh }) => mesh.name === 'fg-frame-seagrass-instanced')?.totalCount ?? 0,
      },
      materialClasses: (() => {
        const sceneClassCounts: Record<MaterialClassId, number> = {
          coral: 0,
          shell: 0,
          rock: 0,
          sand: 0,
          seagrass: 0,
        };
        this.group.traverse((o) => {
          if (o instanceof THREE.Mesh && !o.userData.instancePassCopy) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) {
              const cls = m?.userData?.materialClass as MaterialClassId | undefined;
              if (cls && cls in sceneClassCounts) sceneClassCounts[cls]++;
            }
          }
        });
        return {
          classCount: MATERIAL_CLASS_IDS.length,
          presets: { ...MATERIAL_CLASS_PRESETS },
          sceneClassCounts,
        };
      })(),
      colorCalibration: this.auditColorCalibration(),
      a47StairsAndMountains: this.collectA47AuditReport(),
    };
  }

  private auditColorCalibration(): OceanStarRuntimeReport['colorCalibration'] {
    const caps = MATERIAL_SATURATION_CAPS;
    const maxMeasuredByCategory: Record<MaterialColorCategory, number> = {
      coral: 0,
      rock: 0,
      sand: 0,
      seagrass: 0,
    };
    const violations: string[] = [];
    let checkedMaterials = 0;

    const inspectMat = (label: string, mat: THREE.Material | undefined) => {
      if (!mat) return;
      const cat = mat.userData?.colorCategory as MaterialColorCategory | undefined;
      if (!cat || !(cat in caps)) return;
      checkedMaterials++;
      const cap = caps[cat];
      const declaredCap = typeof mat.userData.maxSaturation === 'number' ? mat.userData.maxSaturation : 1;
      if (declaredCap > cap + 1e-4) {
        violations.push(`${label}: declared maxSaturation ${declaredCap} > ${cap}`);
      }
      const checkHex = (hex: number, tag: string) => {
        const sat = Number(rgbHexToHsv(hex).s.toFixed(4));
        if (sat > maxMeasuredByCategory[cat]) maxMeasuredByCategory[cat] = sat;
        if (sat > cap + 1e-3) {
          violations.push(`${label}.${tag} (${cat}): sat=${sat} > ${cap}`);
        }
      };
      if ('color' in mat && mat.color instanceof THREE.Color) {
        checkHex(mat.color.getHex(), 'color');
      }
      if (typeof mat.userData.calibratedTintHex === 'number') {
        checkHex(mat.userData.calibratedTintHex, 'tint');
      }
      if (Array.isArray(mat.userData.paletteHexes)) {
        for (let i = 0; i < mat.userData.paletteHexes.length; i++) {
          checkHex(mat.userData.paletteHexes[i] as number, `palette[${i}]`);
        }
      }
    };

    const matEntries: Array<[string, THREE.Material]> = [
      ['ground', this.mats.ground],
      ['boulderGrey', this.mats.boulderGrey],
      ['boulderBlue', this.mats.boulderBlue],
      ['pebble', this.mats.pebble],
      ['fgFrameRock', this.mats.fgFrameRock],
      ['fgFrameSeagrass', this.mats.fgFrameSeagrass],
      ['grass', this.mats.grass],
      ['seagrass', this.mats.seagrass],
      ['seagrassShallow', this.mats.seagrassShallow],
      ['seagrassMid', this.mats.seagrassMid],
      ['seagrassDeep', this.mats.seagrassDeep],
      ['smallCoralPink', this.mats.smallCoralPink],
      ['smallCoralPurple', this.mats.smallCoralPurple],
      ['smallCoralOrange', this.mats.smallCoralOrange],
      ['smallCoralCyan', this.mats.smallCoralCyan],
      ['shell', this.mats.shell],
      ['ridgeNear', this.mats.ridgeNear],
      ['ridgeMid', this.mats.ridgeMid],
      ['ridgeFar', this.mats.ridgeFar],
      ['ridgeAbyss', this.mats.ridgeAbyss],
      ['horizonNear', this.mats.horizonNear],
      ['horizonMid', this.mats.horizonMid],
      ['horizonFar', this.mats.horizonFar],
      ['horizonAbyss', this.mats.horizonAbyss],
      ['distantSilhouette', this.mats.distantSilhouette],
      ['caveApron', this.mats.caveApron],
      ['sandstoneTerrace', this.mats.sandstoneTerrace],
      ['footDust', this.footDustMesh.material as THREE.Material],
    ];
    for (const [label, m] of matEntries) inspectMat(label, m);
    for (const spec of OCEAN_STAR_GLB_CATALOG) {
      const asset = oceanStarGlbBank.getCached(spec.id);
      if (asset) inspectMat(`glb:${spec.id}`, asset.material);
    }

    const distList = [0, 20, 40, 60, 80, 120];
    const samples = distList.map((distM) => ({
      distM,
      desatFactor: Number(evaluateDistanceDesatFactor(distM).toFixed(4)),
    }));
    let monotonic = true;
    for (let i = 1; i < samples.length; i++) {
      if (!(samples[i].desatFactor > samples[i - 1].desatFactor)) {
        monotonic = false;
      }
    }

    const postStatus = this.getPostStatus?.();
    const sunHex = this.sunLight.color.getHex();
    const hemiSkyHex = this.hemiLight.color.getHex();
    const hemiGroundHex = this.hemiLight.groundColor.getHex();
    const scatterFillHex = this.scatterFill.color.getHex();

    return {
      caps,
      materialAudit: {
        checkedMaterials,
        allWithinCaps: violations.length === 0 && checkedMaterials >= 35,
        maxMeasuredByCategory,
        violations,
      },
      distanceDesat: {
        stepMeters: OCEAN_STAR_COLOR_SPEC.distanceDesat.stepMeters,
        ratePerStep: OCEAN_STAR_COLOR_SPEC.distanceDesat.ratePerStep,
        samples,
        monotonic,
      },
      emissiveScale: OCEAN_STAR_COLOR_SPEC.emissiveScale,
      bloom: {
        threshold: postStatus?.bloomThreshold ?? OCEAN_STAR_COLOR_SPEC.bloom.threshold,
        strength: postStatus?.bloomStrength ?? OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
        radius: postStatus?.bloomRadius ?? OCEAN_STAR_COLOR_SPEC.bloom.radius,
      },
      lighting: {
        sunHex,
        sunSat: Number(rgbHexToHsv(sunHex).s.toFixed(4)),
        hemiSkyHex,
        hemiSkySat: Number(rgbHexToHsv(hemiSkyHex).s.toFixed(4)),
        hemiGroundHex,
        hemiGroundSat: Number(rgbHexToHsv(hemiGroundHex).s.toFixed(4)),
        scatterFillHex,
        scatterFillSat: Number(rgbHexToHsv(scatterFillHex).s.toFixed(4)),
      },
    };
  }

  private collectA47AuditReport(): OceanStarRuntimeReport['a47StairsAndMountains'] {
    const terraceSteps = this.world.steps
      .filter((s) => s.tag === 'terrace-step')
      .sort((a, b) => a.topY - b.topY);
    const topStepY = terraceSteps.length ? terraceSteps[terraceSteps.length - 1].topY : 0;
    let maxRise = 0;
    let prevY = 0;
    for (const st of terraceSteps) {
      if (st.topY - prevY > maxRise) maxRise = st.topY - prevY;
      prevY = st.topY;
    }
    const summitXZ = terraceLocalToWorld(
      sandstoneTerraceCenterU(SANDSTONE_TERRACE_SPEC.summitMidS),
      SANDSTONE_TERRACE_SPEC.summitMidS,
    );

    // Traverse EVERY mesh in the Ocean Star scene graph to detect any background geometry
    // with surface area > 200 m² and zero (or paper-thin <= 0.25m) thickness, and verify 3 distant layers!
    this.group.updateMatrixWorld(true);
    const flatCardOffenders: Array<{ name: string; areaM2: number; thicknessM: number }> = [];
    let minBgThickness = Infinity;
    const layerCounts = { near: 0, mid: 0, far: 0 };
    const tmpBox = new THREE.Box3();

    this.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.geometry || m.userData.instancePassCopy) return;
      const name = m.name || 'unnamed';
      if (
        name === 'underwater-surface-dome' ||
        name.includes('contact-shadow') ||
        name.includes('god-ray') ||
        name.includes('bubble') ||
        name.includes('mote') ||
        name.includes('dust') ||
        name.includes('algae') ||
        name.includes('fish') ||
        name.includes('jelly')
      ) {
        return;
      }

      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (!m.geometry.boundingBox) return;
      tmpBox.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
      const sx = Math.max(0, tmpBox.max.x - tmpBox.min.x);
      const sy = Math.max(0, tmpBox.max.y - tmpBox.min.y);
      const sz = Math.max(0, tmpBox.max.z - tmpBox.min.z);
      const dims = [sx, sy, sz].sort((a, b) => a - b);
      const thicknessM = dims[0];
      const areaM2 = dims[1] * dims[2];

      const isBgOrTerrain =
        name.includes('ridge') ||
        name.includes('horizon') ||
        name.includes('distant') ||
        name.includes('chunk') ||
        name.includes('ground') ||
        Boolean(m.userData?.volumetricTerrain);

      if (areaM2 > 200) {
        if (isBgOrTerrain && thicknessM < minBgThickness) {
          minBgThickness = thicknessM;
        }
        if (thicknessM <= 0.25) {
          flatCardOffenders.push({
            name,
            areaM2: Number(areaM2.toFixed(1)),
            thicknessM: Number(thicknessM.toFixed(4)),
          });
        }
      }

      const triCount = Math.round(
        (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3,
      );
      if (triCount >= 100 && thicknessM >= 1.5) {
        if (name.includes('layer-1-near') || name.includes('ring-1-near') || name.includes('distant-mountain-glb-pitted')) {
          layerCounts.near++;
        } else if (name.includes('layer-2-mid') || name.includes('ring-2-mid') || name.includes('distant-mountain-glb-plateau')) {
          layerCounts.mid++;
        } else if (
          name.includes('layer-3-far') ||
          name.includes('layer-4-abyss') ||
          name.includes('ring-3-far') ||
          name.includes('ring-4-abyss') ||
          name === 'ridge-abyssal-basin'
        ) {
          layerCounts.far++;
        }
      }
    });

    if (!Number.isFinite(minBgThickness)) minBgThickness = 0;

    return {
      topStepY: Number(topStepY.toFixed(3)),
      waterSurfaceY: OCEAN_STAR.waterSurfaceY,
      heightGapM: Number((OCEAN_STAR.waterSurfaceY - topStepY).toFixed(3)),
      walkableStepCount: terraceSteps.length,
      maxSingleStepRiseM: Number(maxRise.toFixed(3)),
      hasEdgeGuards: this.sandstoneMasonryMeta.hasEdgeGuards,
      summitWorldPos: {
        x: Number(summitXZ.x.toFixed(2)),
        y: Number(topStepY.toFixed(2)),
        z: Number(summitXZ.z.toFixed(2)),
      },
      backgroundFlatCardCount: flatCardOffenders.length,
      flatCardOffenders,
      minBackgroundThicknessM: Number(minBgThickness.toFixed(2)),
      distantLayerSolidMeshes: layerCounts,
      realAssetPeakInstances: this.distantRealPeakCount,
      talusScreeInstances: this.distantTalusScreeCount,
    };
  }
}
