// Playable Ocean Star · Underwater Coral Seabed (海洋星 · 海底珊瑚浅滩) scene builder & controller.
// Zero placeholders / zero visible fallback (§0): all 20 compressed Tripo GLBs + seer-express.glb
// + CC0 Poly Haven PBR terrain textures & lambis_shell.glb load completely before reveal.
// True noise+smoothed heightfield terrain (<=12° walkable slope, 4 height+slope blended CC0 PBR layers,
// macro variation, detail normals, organic flowing caustics & wet-edge specular), 150+ on-screen
// layout-driven instanced elements, and REF1 replica + free-play camera modes (FOV 35–40°, hero 18–25%).
import * as THREE from 'three';
import {
  analyzeOceanStarWalkability,
  buildOceanStarWorld,
  countPlacementsInFrustum,
  estimateHeroScreenHeightFraction,
  OCEAN_STAR,
  OCEAN_STAR_CAMERAS,
  OceanStarWalker,
  REQUIRED_ANCHORS,
  supportHeightAt,
  terrainHeightAt,
  WORLD_EXPANSION_SPEC,
  type AnchorName,
  type CameraMode,
  type OceanStarWorld,
  type Placement,
  type ProximityLandmarkSpec,
  type WalkabilityReport,
  type ZoneId,
} from '../game/ocean-star.ts';
import { clamp, mulberry32 } from '../game/rng.ts';
import type { Sfx } from '../audio/sfx.ts';
import type { Controls } from '../input/controls.ts';
import type { PostProcessStatus, QualityTier } from './postprocess.ts';
import type { HeroAnimationSnapshot, HeroSourceState, RobotView } from './robot.ts';
import { enhanceGlbUnderwaterLighting } from './assets/ocean-star/materials.ts';
import {
  buildChunkedTerrainSystem,
  buildDefaultOceanStarLinearSeams,
  buildExpanded360Horizon,
  buildLandmarkSilhouetteGeometry,
  buildMonolithicSandstoneTerraceGeometry,
  buildRidgeBackdrop,
  createBoulderGeometry,
  createFishSilhouetteGeometry,
  createGrassTuftGeometry,
  createOceanStarContactShadows,
  createPebbleGeometry,
  createSeagrassBladeGeometry,
  createSeashellFallbackGeometry,
  createSmallCoralGeometry,
  getHeightFogSnapshot,
  getOceanStarMaterials,
  initGlbLoaders,
  loadCc0ShellAsset,
  oceanStarGlbBank,
  type ChunkedTerrainStats,
  type ChunkedTerrainSystem,
  type DistantBackdropMeta,
  type ExpandedHorizonResult,
  type GlbLoadSummary,
  type HeightFogConfigSnapshot,
  type LoadedGlbAsset,
  type OceanStarContactShadowResult,
  type OceanStarGlbId,
  type OceanStarMaterials,
  type RadialContactSpec,
} from './assets/ocean-star/index.ts';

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

interface LodManagedBatch {
  mesh: THREE.InstancedMesh;
  maxDist: number;
  totalCount: number;
  centers: Array<[number, number, number]>;
  matrices: THREE.Matrix4[];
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
): THREE.InstancedMesh {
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
function buildMarineParticulates(count: number): { points: THREE.Points; count: number } {
  const rng = mulberry32(8842);
  const positions = new Float32Array(count * 3);
  const coreCount = Math.min(count, 180);
  for (let i = 0; i < count; i++) {
    if (i < coreCount) {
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
    color: 0xc2f6ff,
    map,
    size: 0.15,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'underwater-marine-motes';
  return { points, count };
}

interface BubbleItem {
  baseX: number;
  baseZ: number;
  minY: number;
  spanY: number;
  speed: number;
  phase: number;
  radius: number;
  wobble: number;
}

/** Rising underwater bubble streams driven by `world.atmosphere.bubbleColumns` (REF5/REF6). */
function buildBubbleStreams(
  mats: OceanStarMaterials,
  world: OceanStarWorld,
): { mesh: THREE.InstancedMesh; items: BubbleItem[] } {
  const rng = mulberry32(4419);
  const items: BubbleItem[] = [];
  for (const col of world.atmosphere.bubbleColumns) {
    for (let i = 0; i < col.count; i++) {
      items.push({
        baseX: col.x + (rng() - 0.5) * 0.95,
        baseZ: col.z + (rng() - 0.5) * 0.95,
        minY: col.minY,
        spanY: col.spanY,
        speed: 0.62 + rng() * 0.58,
        phase: i / col.count + rng() * 0.14,
        radius: 0.10 + rng() * 0.18,
        wobble: 0.14 + rng() * 0.22,
      });
    }
  }
  const geo = new THREE.SphereGeometry(1, 10, 8);
  const mesh = new THREE.InstancedMesh(geo, mats.bubble, items.length);
  mesh.name = 'underwater-bubble-streams';
  mesh.renderOrder = 4;
  return { mesh, items };
}

interface FishItem {
  centerX: number;
  centerY: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
  scale: number;
  bobAmp: number;
}

/** Distant swimming fish school silhouettes gliding beneath the 360° water-surface god rays (REF5/REF6). */
function buildFishSchools(
  mats: OceanStarMaterials,
  totalCount: number,
): { mesh: THREE.InstancedMesh; items: FishItem[] } {
  const rng = mulberry32(7331);
  const items: FishItem[] = [];
  const school1 = Math.min(11, totalCount);
  const school2 = Math.min(9, Math.max(0, totalCount - school1));
  const rem = Math.max(0, totalCount - school1 - school2);
  const school3 = Math.ceil(rem * 0.5);
  const school4 = rem - school3;

  // Core REF1 northern schools (exact positions preserved!)
  for (let i = 0; i < school1; i++) {
    items.push({
      centerX: -4.2 + (rng() - 0.5) * 3.8,
      centerY: 9.8 + (rng() - 0.5) * 2.0,
      centerZ: -17.0 + (rng() - 0.5) * 3.2,
      radiusX: 2.0 + rng() * 1.4,
      radiusZ: 0.8 + rng() * 0.7,
      speed: 0.16 + rng() * 0.08,
      phase: rng() * Math.PI * 2,
      scale: 0.66 + rng() * 0.62,
      bobAmp: 0.18 + rng() * 0.18,
    });
  }
  for (let i = 0; i < school2; i++) {
    items.push({
      centerX: 1.8 + (rng() - 0.5) * 3.8,
      centerY: 11.2 + (rng() - 0.5) * 2.0,
      centerZ: -19.5 + (rng() - 0.5) * 3.0,
      radiusX: 2.4 + rng() * 1.5,
      radiusZ: 0.9 + rng() * 0.8,
      speed: -0.14 - rng() * 0.08,
      phase: rng() * Math.PI * 2,
      scale: 0.56 + rng() * 0.52,
      bobAmp: 0.16 + rng() * 0.16,
    });
  }
  // Outer South & East/West lagoon fish schools so every direction has living underwater motion!
  for (let i = 0; i < school3; i++) {
    items.push({
      centerX: -6.0 + (rng() - 0.5) * 18.0,
      centerY: 8.6 + (rng() - 0.5) * 2.6,
      centerZ: 28.0 + (rng() - 0.5) * 8.0,
      radiusX: 3.4 + rng() * 2.2,
      radiusZ: 1.6 + rng() * 1.2,
      speed: 0.13 + rng() * 0.07,
      phase: rng() * Math.PI * 2,
      scale: 0.62 + rng() * 0.58,
      bobAmp: 0.20 + rng() * 0.18,
    });
  }
  for (let i = 0; i < school4; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    items.push({
      centerX: side * (26.0 + rng() * 8.0),
      centerY: 9.2 + (rng() - 0.5) * 2.6,
      centerZ: 5.0 + (rng() - 0.5) * 16.0,
      radiusX: 2.2 + rng() * 1.4,
      radiusZ: 3.2 + rng() * 1.8,
      speed: (side > 0 ? 1 : -1) * (0.14 + rng() * 0.07),
      phase: rng() * Math.PI * 2,
      scale: 0.60 + rng() * 0.52,
      bobAmp: 0.18 + rng() * 0.18,
    });
  }
  const geo = createFishSilhouetteGeometry();
  const mesh = new THREE.InstancedMesh(geo, mats.fishSilhouette, items.length);
  mesh.name = 'underwater-fish-school';
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return { mesh, items };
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

/**
 * 32 converging diagonal volumetric underwater god-ray shafts descending from the water surface (REF5/REF6 + 360°):
 * Rendered in 1 single InstancedMesh draw call using smooth tapered open cylinders:
 * - Indices 0..7: Exact core REF1 northern shafts (preserves REF5/REF6 framing & verify-underwater-light.mjs)
 * - Indices 8..19: Mid-lagoon 360° volumetric shafts (r = 26..44m across E/SE/S/SW/W/NW/NE)
 * - Indices 20..31: Distant horizon volumetric shafts (r = 62..102m, attenuated with distance so far horizons glow with water depth!)
 * - Degrades cleanly across quality tiers: high=32, medium=22, low=14
 */
function buildVolumetricGodRays(mats: OceanStarMaterials): { mesh: THREE.InstancedMesh; totalCount: number } {
  const specs: GodRaySpec[] = [
    // ── Core REF1 Northern Shafts (indices 0..7 — untouched for REF5/REF6 fidelity!) ──
    { pos: [-12.2, 10.0, -16.8], topScale: 1.0, height: 18.4, rotZ: -0.32, rotX: 0.0, phase: 0.4, depthWeight: 0.74, swayAmp: 0.24, brightness: 0.90 },
    { pos: [-8.4, 10.2, -15.0], topScale: 1.12, height: 19.0, rotZ: -0.23, rotX: 0.0, phase: 1.7, depthWeight: 1.24, swayAmp: 0.28, brightness: 1.18 },
    { pos: [-4.6, 10.6, -14.6], topScale: 1.24, height: 19.6, rotZ: -0.14, rotX: 0.0, phase: 2.9, depthWeight: 1.38, swayAmp: 0.30, brightness: 1.26 },
    { pos: [-0.8, 10.8, -15.8], topScale: 1.18, height: 19.4, rotZ: -0.04, rotX: 0.0, phase: 4.1, depthWeight: 1.30, swayAmp: 0.26, brightness: 1.18 },
    { pos: [3.0, 10.6, -16.2], topScale: 1.08, height: 19.0, rotZ: 0.07, rotX: 0.0, phase: 5.3, depthWeight: 1.04, swayAmp: 0.24, brightness: 1.04 },
    { pos: [7.0, 10.4, -18.2], topScale: 1.02, height: 18.6, rotZ: 0.17, rotX: 0.0, phase: 0.95, depthWeight: 0.68, swayAmp: 0.22, brightness: 0.86 },
    { pos: [11.6, 11.2, -21.2], topScale: 1.04, height: 19.2, rotZ: 0.26, rotX: 0.0, phase: 2.35, depthWeight: 0.48, swayAmp: 0.20, brightness: 0.78 },
    { pos: [-16.8, 11.2, -21.5], topScale: 1.06, height: 19.2, rotZ: -0.38, rotX: 0.0, phase: 3.65, depthWeight: 0.46, swayAmp: 0.20, brightness: 0.76 },
  ];

  // ── Mid-Lagoon 360° Volumetric Shafts (12 shafts at r = 28..44m across E/SE/S/SW/W/NW/NE) ──
  const midAngles = [
    -Math.PI * 0.68, -Math.PI * 0.52, -Math.PI * 0.36, -Math.PI * 0.20,
    -Math.PI * 0.06, Math.PI * 0.08, Math.PI * 0.22, Math.PI * 0.36,
    Math.PI * 0.50, Math.PI * 0.64, -Math.PI * 0.82, Math.PI * 0.82,
  ];
  for (let i = 0; i < midAngles.length; i++) {
    const ang = midAngles[i];
    const rad = 30.0 + (i % 3) * 6.5;
    const x = Math.sin(ang) * rad;
    const z = 6.0 + Math.cos(ang) * rad;
    specs.push({
      pos: [x, 11.8 + (i % 2) * 1.2, z],
      topScale: 1.45 + (i % 3) * 0.28,
      height: 21.5 + (i % 2) * 2.5,
      rotZ: Math.sin(ang) * 0.18 - 0.08,
      rotX: Math.cos(ang) * 0.14,
      phase: 0.7 + i * 1.13,
      depthWeight: 0.84 + (i % 3) * 0.10,
      swayAmp: 0.28,
      brightness: 0.96,
    });
  }

  // ── Far-Horizon 360° Volumetric Shafts (12 broad shafts at r = 64..98m, attenuated cleanly with distance!) ──
  const farAngles = [
    -Math.PI * 0.74, -Math.PI * 0.58, -Math.PI * 0.42, -Math.PI * 0.26,
    -Math.PI * 0.10, Math.PI * 0.06, Math.PI * 0.20, Math.PI * 0.36,
    Math.PI * 0.52, Math.PI * 0.68, Math.PI * 0.88, -Math.PI * 0.88,
  ];
  for (let i = 0; i < farAngles.length; i++) {
    const ang = farAngles[i];
    const rad = 68.0 + (i % 3) * 13.0;
    const x = Math.sin(ang) * rad;
    const z = 6.0 + Math.cos(ang) * rad;
    specs.push({
      pos: [x, 17.5 + (i % 2) * 2.5, z],
      topScale: 2.35 + (i % 3) * 0.45,
      height: 33.0 + (i % 2) * 4.5,
      rotZ: Math.sin(ang) * 0.16 - 0.06,
      rotX: Math.cos(ang) * 0.12,
      phase: 1.4 + i * 0.91,
      depthWeight: 0.68 + (i % 2) * 0.12,
      swayAmp: 0.42,
      brightness: 0.94,
    });
  }

  // Open tapered cylinder (top radius 0.52 -> bottom radius 1.35, unit height, 12 radial x 4 height segs)
  const geo = new THREE.CylinderGeometry(0.52, 1.35, 1.0, 12, 4, true);
  const shaftParams = new Float32Array(specs.length * 4);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    shaftParams[i * 4] = s.phase;
    shaftParams[i * 4 + 1] = s.depthWeight;
    shaftParams[i * 4 + 2] = s.swayAmp;
    shaftParams[i * 4 + 3] = s.brightness;
  }
  geo.setAttribute('aShaftParams', new THREE.InstancedBufferAttribute(shaftParams, 4));

  const mesh = new THREE.InstancedMesh(geo, mats.godRay, specs.length);
  mesh.name = 'volumetric-god-rays';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    dummy.position.set(s.pos[0], s.pos[1], s.pos[2]);
    dummy.rotation.set(s.rotX, 0, s.rotZ);
    dummy.scale.set(s.topScale, s.height, s.topScale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return { mesh, totalCount: specs.length };
}

/** Underwater PMREM environment map (bright turquoise Snell's window overhead + dark deep-ocean floor below). */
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
        // Dark deep-ocean underside preserves crisp Top > Side > Bottom; physical Snell's window cone overhead!
        vec3 seabed = vec3(0.08, 0.18, 0.34);
        vec3 midWater = vec3(0.11, 0.44, 0.80);
        vec3 tirCeiling = vec3(0.08, 0.38, 0.78);
        vec3 surface = vec3(0.54, 0.94, 1.0);
        // Physical Snell's window cone (cos(48.6°) = 0.661) in environment reflection map
        float cosUp = max(0.0, dot(d, normalize(vec3(-0.16, 0.95, 0.22))));
        float snellCone = smoothstep(0.58, 0.76, cosUp);
        vec3 upperCol = mix(tirCeiling, surface, snellCone);
        vec3 col = h < 0.48
          ? mix(seabed, midWater, smoothstep(0.0, 0.48, h))
          : mix(midWater, upperCol, smoothstep(0.48, 1.0, h));
        float snell = pow(cosUp, 10.0);
        col += vec3(0.64, 0.96, 1.0) * snell * 0.74;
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
const HERO_RUN_SPEED = 3.55; // m/s
const HERO_MOVE_TAU = 0.048; // s (start/stop/turn input transition <= 0.2s)
const HERO_RUN_TAU = 0.065; // s (continuous walk <-> run blend)
const HERO_POS_XZ_TAU = 0.015; // s (damped tracking within <4cm of physics walker)
const HERO_POS_Y_TAU = 0.085; // s (smooth vertical step/slope glide)
const HERO_HEADING_TAU = 0.055; // s (smooth turn <= 0.2s)
const HERO_MAX_TURN_RAD_PER_FRAME = (7.2 * Math.PI) / 180; // <= 8 deg/frame hard bound
const HERO_MAX_TURN_RAD_PER_SEC = (430 * Math.PI) / 180;
const CAM_POS_XZ_SMOOTH = 0.13; // s (critically damped spring)
const CAM_POS_Y_SMOOTH = 0.17; // s
const CAM_LOOK_SMOOTH = 0.10; // s
const CAM_ANGLE_SMOOTH = 0.075; // s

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

/** Critically damped spring (zero overshoot, C1 continuous velocity — eliminates camera spikes). */
function smoothDampScalar(
  current: number,
  target: number,
  vel: { v: number },
  smoothTime: number,
  dt: number,
): number {
  if (dt <= 0) return current;
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

// ── RUNTIME REPORT & CONTROLLER ──────────────────────────────────────────────────────

export interface OceanStarCameraState {
  yaw: number;
  pitch: number;
  zoom: number;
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
    contactShadowCount: number;
    radialContactCount: number;
    linearContactCount: number;
    contactShadowDrawCalls: number;
    heroContactShadow: boolean;
  };
  heroAnimation: HeroAnimationSnapshot | null;
  groundCaustics: {
    enabled: boolean;
    hasCausticMap: boolean;
    strength: number;
    depthModulated: boolean;
    waterSurfaceY: number;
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
    bubbleCount: number;
    fishCount: number;
    moteCount: number;
    waterPhysics: {
      snellWindow: boolean;
      totalInternalReflection: boolean;
      multiFreqRipples: boolean;
      waveOctaves: number;
      depthModulatedCaustics: boolean;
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
}

export class OceanStarController {
  active = false;
  revealed = false;
  readonly world: OceanStarWorld;
  readonly group: THREE.Group;
  readonly mats: OceanStarMaterials;
  readonly walker: OceanStarWalker;
  readonly presets = OCEAN_STAR_CAMERA_PRESETS;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly waterSurfaceDome: THREE.Mesh;
  private readonly terrainSystem: ChunkedTerrainSystem;
  private readonly groundMesh: THREE.Mesh;
  private readonly motes: THREE.Points;
  private readonly moteCount: number;
  private readonly godRayMesh: THREE.InstancedMesh;
  private readonly godRayTotalCount: number;
  private godRayCount: number;
  private readonly bubbleMesh: THREE.InstancedMesh;
  private readonly bubbleItems: BubbleItem[];
  private readonly fishMesh: THREE.InstancedMesh;
  private readonly fishItems: FishItem[];
  private readonly animDummy = new THREE.Object3D();
  private readonly lodBatches: LodManagedBatch[] = [];
  private readonly proximityLodEntries: ProximityLodEntry[] = [];
  private cachedWalkability: WalkabilityReport | null = null;
  private expandedHorizonMeta: { layers: number; arches: number; silhouettes: number } = {
    layers: 0,
    arches: 0,
    silhouettes: 0,
  };
  private contactShadowCount = 0;
  private contactShadowResult: OceanStarContactShadowResult | null = null;
  private distantBackdropMeta: DistantBackdropMeta = { layerCount: 0, layerNames: [], hasAbyssalBasin: false };
  private instancedElementsCount = 0;
  private cc0ShellLoaded = false;
  private assembled = false;
  private assembledGroup: THREE.Group | null = null;

  private sceneRef: THREE.Scene | null = null;
  private rendererRef: THREE.WebGLRenderer | null = null;
  private robotView: RobotView | null = null;
  private lastCameraRef: THREE.PerspectiveCamera | null = null;
  private getRenderInfo: (() => { calls: number; triangles: number }) | null = null;
  private getPostStatus: (() => PostProcessStatus) | null = null;
  private getLodScale: (() => number) | null = null;
  private lastSteps = 0;
  private cameraMode: CameraMode = 'free-play';
  private camOverride: { pos: THREE.Vector3; lookAt: THREE.Vector3; fov: number; showHero: boolean } | null = null;
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpFoot = new THREE.Vector3();
  private readonly tmpHead = new THREE.Vector3();
  private readonly tmpFrustum = new THREE.Frustum();
  private readonly tmpProjScreen = new THREE.Matrix4();
  private readonly tmpSphere = new THREE.Sphere();

  // Damped protagonist input, visual transform, and third-person camera follow state
  private smoothMoveX = 0;
  private smoothMoveY = 0;
  private smoothRun = 0;
  private readonly heroPos = new THREE.Vector3();
  private heroHeading = Math.PI;
  private heroInitialized = false;
  private readonly camCurPos = new THREE.Vector3();
  private readonly camCurLook = new THREE.Vector3();
  private readonly camPosVelX = { v: 0 };
  private readonly camPosVelY = { v: 0 };
  private readonly camPosVelZ = { v: 0 };
  private readonly camLookVelX = { v: 0 };
  private readonly camLookVelY = { v: 0 };
  private readonly camLookVelZ = { v: 0 };
  private camYawSmooth = 0;
  private camPitchSmooth = 0.22;
  private camYawVel = { v: 0 };
  private camPitchVel = { v: 0 };
  private camInitialized = false;

  constructor() {
    this.world = buildOceanStarWorld();
    this.walker = new OceanStarWalker(this.world.spawn);
    this.lastSteps = this.walker.steps;
    this.mats = getOceanStarMaterials();

    this.group = new THREE.Group();
    this.group.name = 'ocean-star-scene';
    this.group.visible = false;

    // ── Underwater top-down surface light + ocean-cerulean/deep-ocean hemisphere + cool scatter fill (§7, REF5/REF6) ──
    // Ocean-blue overhead + deep cerulean underside enforces crisp Top > Side > Bottom while keeping wet sand golden!
    const hemi = new THREE.HemisphereLight(0x42c2f8, 0x224672, 1.08);
    hemi.position.set(0, 32, 0);
    this.group.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5e4, 2.15);
    sun.position.set(-6.0, 30, 9.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 72;
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -16;
    sun.shadow.bias = -0.0010;
    sun.shadow.normalBias = 0.115;
    sun.shadow.radius = 3.5;
    this.group.add(sun);
    this.sunLight = sun;
    this.mats.shared.uSunDirWorld.value.copy(sun.position).normalize();

    const scatterFill = new THREE.DirectionalLight(0x2e90f0, 0.50);
    scatterFill.position.set(12, 16, -15);
    this.group.add(scatterFill);

    const domeGeo = new THREE.SphereGeometry(380, 32, 22);
    this.waterSurfaceDome = new THREE.Mesh(domeGeo, this.mats.waterSurfaceDome);
    this.waterSurfaceDome.name = 'underwater-surface-dome';
    this.group.add(this.waterSurfaceDome);

    this.terrainSystem = buildChunkedTerrainSystem(this.mats, this.world);
    this.groundMesh = this.terrainSystem.primaryMesh;
    this.group.add(this.terrainSystem.group);

    const marineMotes = buildMarineParticulates(this.world.atmosphere.moteCount);
    this.motes = marineMotes.points;
    this.moteCount = marineMotes.count;
    this.group.add(this.motes);

    const bubbles = buildBubbleStreams(this.mats, this.world);
    this.bubbleMesh = bubbles.mesh;
    this.bubbleMesh.frustumCulled = false;
    this.bubbleItems = bubbles.items;
    this.group.add(this.bubbleMesh);

    const fish = buildFishSchools(this.mats, this.world.atmosphere.fishCount);
    this.fishMesh = fish.mesh;
    this.fishItems = fish.items;
    this.group.add(this.fishMesh);

    // Converging diagonal underwater volumetric god rays (8 instanced tapered shafts, 1 draw call)
    const rays = buildVolumetricGodRays(this.mats);
    this.godRayMesh = rays.mesh;
    this.godRayTotalCount = rays.totalCount;
    this.godRayCount = rays.totalCount;
    this.group.add(rays.mesh);
    this.animateUnderwaterLife(0);
  }

  mount(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    robotView: RobotView,
    hooks: {
      getRenderInfo: () => { calls: number; triangles: number };
      getPostStatus?: () => PostProcessStatus;
      getLodScale?: () => number;
    },
  ): void {
    this.sceneRef = scene;
    this.rendererRef = renderer;
    this.robotView = robotView;
    this.getRenderInfo = hooks.getRenderInfo;
    this.getPostStatus = hooks.getPostStatus ?? null;
    this.getLodScale = hooks.getLodScale ?? null;

    initGlbLoaders(renderer);

    scene.background = new THREE.Color(0x1664b8);
    // Exponential underwater cyan-blue depth scattering fog complementing unified height fog & 3-layer attenuation
    scene.fog = new THREE.FogExp2(0x1c6fc4, 0.0050);
    scene.environment = null;
    scene.environmentIntensity = 0.80;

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
    // Degrade underwater lighting shader complexity & 360° volumetric god-ray shaft count cleanly for mobile
    const qLevel = tier === 'high' ? 2.0 : tier === 'medium' ? 1.0 : 0.0;
    this.mats.shared.uQualityLevel.value = qLevel;
    const activeRays =
      tier === 'high'
        ? this.godRayTotalCount
        : tier === 'medium'
          ? Math.min(22, this.godRayTotalCount)
          : Math.min(14, this.godRayTotalCount);
    this.godRayMesh.count = activeRays;
    this.godRayCount = activeRays;

    if (!this.rendererRef) return;
    if (tier === 'low') {
      this.sunLight.castShadow = false;
      this.rendererRef.shadowMap.enabled = false;
    } else {
      const sz = tier === 'high' ? 1024 : 512;
      this.sunLight.castShadow = true;
      this.rendererRef.shadowMap.enabled = true;
      if (this.sunLight.shadow.mapSize.x !== sz) {
        this.sunLight.shadow.mapSize.set(sz, sz);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  /**
   * Load all 20 Tripo GLB assets + CC0 terrain PBR textures + CC0 lambis_shell.glb in parallel.
   * Rejects if any required 20 GLB fails (§0 zero placeholder contract).
   */
  async loadAndAssemble(
    onProgress?: (loadedWeight: number, total: number) => void,
  ): Promise<GlbLoadSummary> {
    const [glbMap, , cc0Shell] = await Promise.all([
      oceanStarGlbBank.loadAll(this.mats, onProgress),
      this.mats.loadTerrainTextures(),
      loadCc0ShellAsset(this.mats),
    ]);
    this.cc0ShellLoaded = Boolean(cc0Shell);
    if (!this.assembled) {
      this.assembleFromGlbs(glbMap, cc0Shell);
      this.assembled = true;
    }
    if (this.sceneRef && this.rendererRef && !this.sceneRef.environment) {
      this.sceneRef.environment = createUnderwaterEnvMap(this.rendererRef);
    }
    return oceanStarGlbBank.getSummary();
  }

  /** Reveal scene & hero in a single atomic flip once hero + all 20 GLBs are ready. */
  reveal(): void {
    if (!this.assembled) {
      throw new Error('Cannot reveal Ocean Star before all 20 GLB assets are assembled');
    }
    if (!this.robotView || this.robotView.source !== 'express') {
      throw new Error(`Cannot reveal Ocean Star before hero express model is ready (source=${this.robotView?.source})`);
    }
    this.group.visible = true;
    this.robotView.group.visible = !this.camOverride || this.camOverride.showHero;
    this.revealed = true;
  }

  private registerLodBatch(mesh: THREE.InstancedMesh, items: InstanceTransform[], maxDist: number): void {
    const dummy = new THREE.Object3D();
    const matrices: THREE.Matrix4[] = [];
    const centers: Array<[number, number, number]> = [];
    for (const t of items) {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(t.rotX ?? 0, t.rotY, t.rotZ ?? 0);
      dummy.scale.set(t.sx, t.sy, t.sz);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
      centers.push([t.x, t.y, t.z]);
    }
    this.lodBatches.push({
      mesh,
      maxDist,
      totalCount: items.length,
      centers,
      matrices,
    });
  }

  private assembleFromGlbs(
    glbMap: Map<OceanStarGlbId, LoadedGlbAsset>,
    cc0Shell: LoadedGlbAsset | null,
  ): void {
    if (this.assembledGroup) {
      this.group.remove(this.assembledGroup);
    }
    this.lodBatches.length = 0;
    this.proximityLodEntries.length = 0;
    this.instancedElementsCount = 0;

    const root = new THREE.Group();
    root.name = 'ocean-star-assembled';
    this.assembledGroup = root;

    // Enhance all GLB rock/coral/terrace materials with cohesive top-down rim light, darkened undersides & water-depth attenuation
    const warmLandmarks = new Set<OceanStarGlbId>(['coral-orange', 'plateau-a', 'stairs', 'starfish']);
    const semiWarmLandmarks = new Set<OceanStarGlbId>(['coral-pink', 'coral-purple', 'mushroom-pink', 'blob-green']);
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
        topRimStrength: isHeroCoralOrRock ? 0.28 : 0.20,
        topBoost: isHeroCoralOrRock ? 0.16 : 0.12,
        underDarken: id === 'stone-emblem' ? 0.42 : 0.56,
        depthAttenScale: id === 'starfish' ? 0.78 : 0.92,
        depthCyanShift: warmPreserve > 0.5 ? 0.10 : 0.24,
        warmPreserve,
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
      opts: { castShadow?: boolean; receiveShadow?: boolean; lodDist?: number } = {},
    ): THREE.InstancedMesh | null => {
      if (!transforms.length) return null;
      const mesh = buildInstancedFromTransforms(name, geo, mat, transforms, opts);
      root.add(mesh);
      this.instancedElementsCount += transforms.length;
      if (opts.lodDist) {
        this.registerLodBatch(mesh, transforms, opts.lodDist);
      }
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
      return c;
    };

    // (1) pitted-cliff -> rock-pitted-a.glb + crowning pink corals on upper-left ridge
    {
      const grp = makeAnchorContainer('pitted-cliff');
      const cliff = makeGlbMesh(must('rock-pitted-a'), {
        name: 'pitted-cliff-glb',
        pos: [-0.45, -0.45, 0.55],
        rot: [0, 0.62, 0],
        scale: [13.2, 13.8, 12.6],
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
      const runeLight = new THREE.PointLight(0x4ef6ee, 0.28, 3.0, 1.8);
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
      const terraceMesh = new THREE.Mesh(monolithicGeo, this.mats.sandstoneTerrace);
      terraceMesh.name = 'sandstone-terrace-monolithic';
      terraceMesh.castShadow = true;
      terraceMesh.receiveShadow = true;
      grp.add(terraceMesh);
      this.instancedElementsCount += 1;

      // Grounded sandstone-to-slate shoulder rock fusing the lower terrace flank seamlessly into the seabed & cave apron
      const shoulderGeo = createBoulderGeometry(5);
      const shoulderTransforms: InstanceTransform[] = [
        { x: 2.6, y: -0.25, z: 0.75, rotY: 0.52, rotX: 0.04, rotZ: -0.05, sx: 2.8, sy: 1.5, sz: 2.6 },
        { x: 3.4, y: 0.85, z: -2.2, rotY: -0.28, rotX: -0.03, rotZ: 0.04, sx: 3.0, sy: 2.2, sz: 2.8 },
      ];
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
      addContactShadow(5.4, -7.2, 6.2, 4.8);
    }

    // (5) cave-opening -> elevated cool slate massif + solid interlocking rock foundation & ledges + glowing interior pink crystal
    {
      const grp = makeAnchorContainer('cave-opening');
      grp.add(
        makeGlbMesh(must('cave-glow'), {
          name: 'cave-opening-glb',
          pos: [-0.35, 1.05, -1.65],
          rot: [0, -Math.PI * 0.28, 0],
          scale: [6.5, 6.3, 6.5],
        }),
      );
      // Solid interlocking stratified coastal rock ledges & foundation plinth sealing underneath cave arch and fusing into sandstone-terrace
      const ledgeGroups: Array<{ variant: number; items: InstanceTransform[] }> = [
        {
          variant: 0,
          items: [
            { x: -3.4, y: -0.22, z: 0.15, rotY: 0.22, rotX: 0.04, rotZ: -0.05, sx: 2.6, sy: 1.12, sz: 2.4 },
            { x: -0.2, y: 0.58, z: -3.45, rotY: -0.25, rotX: -0.05, rotZ: 0.04, sx: 3.6, sy: 2.15, sz: 3.0 },
            // Solid foundation plinth sealing beneath the cave floor & right arch footing (eliminates under-cave gap!)
            { x: 0.2, y: -0.25, z: -1.4, rotY: -0.18, rotX: 0.02, rotZ: 0.02, sx: 4.4, sy: 2.35, sz: 4.0 },
          ],
        },
        {
          variant: 2,
          items: [
            { x: -1.8, y: 0.25, z: -1.65, rotY: -0.18, rotX: 0.03, rotZ: -0.06, sx: 3.2, sy: 1.65, sz: 2.7 },
            { x: 1.4, y: 2.0, z: -4.2, rotY: 0.3, rotX: -0.04, rotZ: 0.05, sx: 3.3, sy: 2.35, sz: 2.8 },
            { x: 2.5, y: -0.18, z: -0.35, rotY: -0.45, rotX: 0.04, rotZ: -0.03, sx: 3.2, sy: 1.95, sz: 2.8 },
          ],
        },
        {
          variant: 5,
          items: [
            { x: -3.2, y: 0.45, z: -3.65, rotY: 0.14, rotX: 0.05, rotZ: -0.04, sx: 3.1, sy: 1.95, sz: 2.6 },
            { x: -1.9, y: -0.22, z: -3.15, rotY: 0.35, rotX: 0.02, rotZ: -0.03, sx: 3.2, sy: 1.55, sz: 2.6 },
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

      const innerCrystalMat = new THREE.MeshBasicMaterial({ color: 0xffa6d2 });
      const innerCrystal = new THREE.Mesh(must('crystal').geometry, innerCrystalMat);
      innerCrystal.name = 'cave-inner-pink-crystal';
      innerCrystal.position.set(-0.92, 1.65, -1.2);
      innerCrystal.scale.set(0.84, 1.32, 0.84);
      grp.add(innerCrystal);

      const caveLight = new THREE.PointLight(0xff84bc, 3.2, 4.4, 1.8);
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
          castShadow: false,
          receiveShadow: true,
          lodDist: 92,
        });
      }
    }

    // Sculpted stratified seabed boulders (6 distinct rock archetypes with varied slope tilts)
    for (let v = 0; v < 6; v++) {
      const greyList = byKindNonFar('boulder-grey', v);
      if (!greyList.length) continue;
      const geo = createBoulderGeometry(v);
      const nearGrey = greyList.filter((p) => p.tier === 'near');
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
          castShadow: false,
          receiveShadow: true,
          lodDist: 90,
        });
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
        lodDist: 46,
      });
      for (const p of list) {
        if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.2, p.scale.z * 1.2);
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
        castShadow: true,
        receiveShadow: true,
        lodDist: 46,
      });
      for (const p of list) {
        if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.1, p.scale.z * 1.1);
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
        castShadow: true,
        receiveShadow: true,
        lodDist: 46,
      });
      for (const p of list) {
        if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.02, p.scale.z * 1.02);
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
        castShadow: true,
        receiveShadow: true,
        lodDist: 46,
      });
      for (const p of list) {
        if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 0.9, p.scale.z * 0.9);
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
        castShadow: true,
        receiveShadow: true,
        lodDist: 46,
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
        castShadow: true,
        receiveShadow: true,
        lodDist: 40,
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
        castShadow: true,
        receiveShadow: true,
        lodDist: 48,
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
          castShadow: false,
          receiveShadow: false,
          lodDist: 175,
        });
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
          { castShadow: false, receiveShadow: false, lodDist: 175 },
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
          { castShadow: false, receiveShadow: false, lodDist: 175 },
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
      addInstancedBatch('grass-tuft-instanced', createGrassTuftGeometry(), this.mats.grass, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 38,
      });
    }

    // Swaying underwater seagrass / kelp ribbons
    {
      const transforms: InstanceTransform[] = byKindNonFar('seagrass-blade').map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.03,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      addInstancedBatch('seagrass-blade-instanced', createSeagrassBladeGeometry(), this.mats.seagrass, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 44,
      });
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

    // Poly Haven CC0 Seashells (`lambis_shell.glb`)
    {
      const shells = byKindNonFar('seashell');
      const transforms: InstanceTransform[] = shells.map((p, idx) => ({
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        rotY: p.rotY,
        rotX: Math.sin(idx * 2.13) * 0.14,
        rotZ: Math.cos(idx * 1.81) * 0.14,
        sx: p.scale.x * (cc0Shell ? 0.34 : 1.0),
        sy: p.scale.y * (cc0Shell ? 0.34 : 1.0),
        sz: p.scale.z * (cc0Shell ? 0.34 : 1.0),
      }));
      const shellGeo = cc0Shell ? cc0Shell.geometry : createSeashellFallbackGeometry();
      const shellMat = cc0Shell ? cc0Shell.material : this.mats.pebble;
      addInstancedBatch('cc0-seashells-instanced', shellGeo, shellMat, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 34,
      });
      for (const p of shells) {
        if (p.tier === 'near') {
          const sx = p.scale.x * (cc0Shell ? 0.34 : 1.0);
          addContactShadow(p.pos.x, p.pos.z, sx * 2.1, sx * 1.9, 0.014, p.rotY);
        }
      }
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
          castShadow: false,
          receiveShadow: false,
        }),
      );
      vistaGroup.add(
        makeGlbMesh(must('arch-small'), {
          name: 'vista-arch-small-glb',
          pos: [-9.2, 0.0, -17.2],
          rot: [0, 0.22, 0],
          scale: [5.0, 5.0, 5.0],
          castShadow: false,
          receiveShadow: false,
        }),
      );
      vistaGroup.add(
        makeGlbMesh(must('gate-ruin'), {
          name: 'vista-gate-ruin-glb',
          pos: [19.8, 0.2, -12.5],
          rot: [0, -0.78, 0],
          scale: [6.4, 6.4, 6.4],
          castShadow: false,
          receiveShadow: false,
        }),
      );
      vistaGroup.add(
        makeGlbMesh(must('plateau-round'), {
          name: 'vista-plateau-round-glb',
          pos: [-13.5, 0.1, -12.8],
          rot: [0, 0.4, 0],
          scale: [4.6, 4.6, 4.6],
          castShadow: false,
          receiveShadow: false,
        }),
      );
      vistaGroup.add(
        makeGlbMesh(must('cave-crystal'), {
          name: 'vista-cave-crystal-glb',
          pos: [15.4, 0.0, 5.8],
          rot: [0, -1.9, 0],
          scale: [4.8, 4.8, 4.8],
          castShadow: false,
          receiveShadow: false,
        }),
      );

      root.add(vistaGroup);
    }

    // ── 4B. FULL 360° 4-LAYER EXPANDED DISTANT HORIZON (Reef Ridges + 7 Arches + Coral/Kelp Canopies) ──
    {
      const expandedHorizon: ExpandedHorizonResult = buildExpanded360Horizon(this.mats);
      this.expandedHorizonMeta = {
        layers: expandedHorizon.layerCount,
        arches: expandedHorizon.archCount,
        silhouettes: expandedHorizon.silhouetteFeatureCount,
      };
      root.add(expandedHorizon.group);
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

        // (A) Far 3D silhouette proxy (shown when camera dist > lm.switchDist)
        const farMesh = new THREE.Mesh(getSilGeo(lm.kind), this.mats.distantSilhouette);
        farMesh.name = `${lm.id}-far-silhouette`;
        farMesh.scale.setScalar(lm.scale);
        farMesh.castShadow = false;
        farMesh.receiveShadow = false;
        container.add(farMesh);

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
              castShadow: false,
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
              castShadow: false,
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
              castShadow: false,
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
              castShadow: false,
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
              castShadow: false,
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

    this.group.add(root);
  }

  private animateUnderwaterLife(time: number): void {
    const d = this.animDummy;
    for (let i = 0; i < this.bubbleItems.length; i++) {
      const b = this.bubbleItems[i];
      const frac = ((time * b.speed) / b.spanY + b.phase) % 1;
      const y = b.minY + frac * b.spanY;
      const x = b.baseX + Math.sin(time * 1.8 + b.phase * 18.0) * b.wobble;
      const z = b.baseZ + Math.cos(time * 1.4 + b.phase * 14.0) * b.wobble * 0.7;
      const scaleFade = Math.min(1, frac * 6) * Math.min(1, (1 - frac) * 5);
      const r = b.radius * (0.85 + frac * 0.35) * scaleFade;
      d.position.set(x, y, z);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(Math.max(0.001, r));
      d.updateMatrix();
      this.bubbleMesh.setMatrixAt(i, d.matrix);
    }
    this.bubbleMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.fishItems.length; i++) {
      const f = this.fishItems[i];
      const ang = time * f.speed + f.phase;
      const x = f.centerX + Math.cos(ang) * f.radiusX;
      const z = f.centerZ + Math.sin(ang) * f.radiusZ;
      const y = f.centerY + Math.sin(time * 1.1 + f.phase * 2.0) * f.bobAmp;
      const dx = -Math.sin(ang) * f.radiusX * f.speed;
      const dz = Math.cos(ang) * f.radiusZ * f.speed;
      const yaw = Math.atan2(-dz, dx);
      d.position.set(x, y, z);
      d.rotation.set(0, yaw, Math.sin(time * 3.8 + f.phase) * 0.08);
      d.scale.set(f.scale, f.scale * 0.92, f.scale);
      d.updateMatrix();
      this.fishMesh.setMatrixAt(i, d.matrix);
    }
    this.fishMesh.instanceMatrix.needsUpdate = true;
  }

  private updateLod(camPos: THREE.Vector3, camera?: THREE.PerspectiveCamera): void {
    const scale = this.getLodScale?.() ?? 1.0;

    // 1. Update chunked terrain 3-level LOD around camera
    this.terrainSystem.updateLod(camPos, scale);

    // Optional view-frustum culling for instanced LOD batches (eliminates offscreen GLB tris behind camera!)
    let useFrustum = false;
    if (camera) {
      camera.updateMatrixWorld();
      this.tmpProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.tmpFrustum.setFromProjectionMatrix(this.tmpProjScreen);
      useFrustum = true;
    }

    // 2. Update distance + frustum-culled instanced batches
    for (const batch of this.lodBatches) {
      const limitSq = (batch.maxDist * scale) ** 2;
      const cullRad = batch.maxDist > 80 ? 14.0 : 7.5;
      let visibleCount = 0;
      for (let i = 0; i < batch.totalCount; i++) {
        const [cx, cy, cz] = batch.centers[i];
        const dx = cx - camPos.x;
        const dy = cy - camPos.y;
        const dz = cz - camPos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > limitSq) continue;
        // Keep close-range instances (<14m) always active so shadows & reflections near player never pop
        if (useFrustum && distSq > 196) {
          this.tmpSphere.center.set(cx, cy, cz);
          this.tmpSphere.radius = cullRad;
          if (!this.tmpFrustum.intersectsSphere(this.tmpSphere)) continue;
        }
        batch.mesh.setMatrixAt(visibleCount, batch.matrices[i]);
        visibleCount++;
      }
      if (batch.mesh.count !== visibleCount) {
        batch.mesh.count = visibleCount;
        batch.mesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 3. Update proximity real-geometry LOD landmarks (far silhouette <-> near real 3D geometry!)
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
      } else if (entry.mode === 'near-real' && dist > threshold + hyst) {
        entry.mode = 'far-silhouette';
        entry.nearGroup.visible = false;
        entry.farMesh.visible = true;
      }
    }
  }

  /** Move player directly to a walkable coordinate (used by e2e proximity-LOD & exploration tests). */
  teleportTo(x: number, z: number, heading = Math.PI, camState?: OceanStarCameraState): void {
    const y = supportHeightAt(x, z, this.world);
    this.walker.reset({ x, y, z }, heading);
    this.heroPos.set(x, y, z);
    this.heroHeading = heading;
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

  resetToSpawn(camState?: OceanStarCameraState): void {
    this.walker.reset(this.world.spawn, this.world.spawn.heading);
    this.lastSteps = this.walker.steps;
    this.cameraMode = 'free-play';
    this.camOverride = null;
    this.smoothMoveX = 0;
    this.smoothMoveY = 0;
    this.smoothRun = 0;
    this.heroPos.set(this.walker.x, this.walker.y, this.walker.z);
    this.heroHeading = this.walker.heading;
    this.heroInitialized = true;
    this.camInitialized = false;
    this.camPosVelX.v = 0;
    this.camPosVelY.v = 0;
    this.camPosVelZ.v = 0;
    this.camLookVelX.v = 0;
    this.camLookVelY.v = 0;
    this.camLookVelZ.v = 0;
    this.camYawVel.v = 0;
    this.camPitchVel.v = 0;
    if (this.robotView) {
      this.robotView.group.position.copy(this.heroPos);
      this.robotView.group.rotation.y = this.heroHeading;
      this.robotView.resetAnim();
    }
    if (camState) {
      camState.yaw = 0.0;
      camState.pitch = OCEAN_STAR_CAMERAS.freePlay.defaultPitch;
      camState.zoom = 1.0;
      this.camYawSmooth = camState.yaw;
      this.camPitchSmooth = camState.pitch;
    }
  }

  /** Switch between REF1 replica camera (`ref1-replica`) and third-person free-play camera (`free-play`). */
  setCameraMode(mode: CameraMode, opts: { showHero?: boolean } = {}): CameraMode {
    this.cameraMode = mode;
    if (mode === 'ref1-replica') {
      const c = OCEAN_STAR_CAMERAS.ref1Replica;
      this.camOverride = {
        pos: new THREE.Vector3(c.pos.x, c.pos.y, c.pos.z),
        lookAt: new THREE.Vector3(c.lookAt.x, c.lookAt.y, c.lookAt.z),
        fov: c.fov,
        showHero: opts.showHero ?? true,
      };
    } else {
      this.camOverride = null;
    }
    return this.cameraMode;
  }

  toggleCameraMode(): CameraMode {
    return this.setCameraMode(this.cameraMode === 'ref1-replica' ? 'free-play' : 'ref1-replica');
  }

  getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  setCamera(
    pos: [number, number, number],
    lookAt: [number, number, number],
    fov = REF1_CAM.fov,
    showHero = false,
  ): void {
    this.camOverride = {
      pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      lookAt: new THREE.Vector3(lookAt[0], lookAt[1], lookAt[2]),
      fov,
      showHero,
    };
  }

  applyPreset(name: string, opts: { showHero?: boolean } = {}): boolean {
    if (name === 'free-play') {
      this.setCameraMode('free-play');
      return true;
    }
    const p = OCEAN_STAR_CAMERA_PRESETS.find((c) => c.name === name);
    if (!p) return false;
    if (name === 'ref1-replica') {
      this.cameraMode = 'ref1-replica';
      this.setCamera(p.pos, p.lookAt, p.fov, opts.showHero ?? true);
    } else {
      // ref4-hero hides hero by default for pure REF5/REF6 colorimetric comparison
      this.cameraMode = 'ref1-replica';
      this.setCamera(p.pos, p.lookAt, p.fov, opts.showHero ?? false);
    }
    return true;
  }

  clearCamera(): void {
    this.cameraMode = 'free-play';
    this.camOverride = null;
    this.camInitialized = false;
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

  update(
    time: number,
    dt: number,
    camera: THREE.PerspectiveCamera,
    controls: Controls,
    camState: OceanStarCameraState,
    sfx: Sfx,
    onZoneChange?: (zone: ZoneId) => void,
  ): void {
    if (!this.active) return;
    this.lastCameraRef = camera;

    const safeDt = Math.min(0.05, Math.max(0, Number.isFinite(dt) ? dt : 0));

    if (this.revealed) {
      const lookDrag = controls.consumeLook();
      camState.yaw -= lookDrag.dx * 0.0055;
      camState.pitch = clamp(camState.pitch + lookDrag.dy * 0.004, -0.22, 0.85);

      // Smooth movement vector & run blend so start/stop/turn/sprint have <= 0.2s continuous transition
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

      const targetRun = controls.run && rawMag > 0.05 ? 1 : 0;
      this.smoothRun += (targetRun - this.smoothRun) * expDampAlpha(safeDt, HERO_RUN_TAU);

      // Convert desired continuous speed to OceanStarWalker input magnitude (walker uses mag^2 when mag < 1)
      const smoothMag = Math.min(1, Math.hypot(this.smoothMoveX, this.smoothMoveY));
      let walkerMoveX = 0;
      let walkerMoveY = 0;
      if (smoothMag > 0.005) {
        const desiredSpeed = (HERO_WALK_SPEED + (HERO_RUN_SPEED - HERO_WALK_SPEED) * this.smoothRun) * smoothMag;
        const speedRatio = clamp(desiredSpeed / OCEAN_STAR.walkSpeed, 0, 0.99);
        const inputMag = Math.sqrt(speedRatio);
        walkerMoveX = (this.smoothMoveX / smoothMag) * inputMag;
        walkerMoveY = (this.smoothMoveY / smoothMag) * inputMag;
      }

      this.walker.update(
        safeDt,
        {
          moveX: walkerMoveX,
          moveY: walkerMoveY,
          run: false,
          camYaw: camState.yaw,
        },
        this.world,
      );

      if (this.walker.steps !== this.lastSteps) {
        this.lastSteps = this.walker.steps;
        sfx.play('footstep');
      }
    }

    if (!this.heroInitialized) {
      this.heroPos.set(this.walker.x, this.walker.y, this.walker.z);
      this.heroHeading = this.walker.heading;
      this.heroInitialized = true;
    }

    // Damped hero visual displacement & rate-limited smooth heading (no snapping, <= 8 deg/frame)
    const prevHeroX = this.heroPos.x;
    const prevHeroZ = this.heroPos.z;
    const posXZAlpha = expDampAlpha(safeDt, HERO_POS_XZ_TAU);
    const posYAlpha = expDampAlpha(safeDt, HERO_POS_Y_TAU);
    this.heroPos.x += (this.walker.x - this.heroPos.x) * posXZAlpha;
    this.heroPos.z += (this.walker.z - this.heroPos.z) * posXZAlpha;
    this.heroPos.y += (this.walker.y - this.heroPos.y) * posYAlpha;

    const headDiff = wrapAngleRad(this.walker.heading - this.heroHeading);
    const rawHeadStep = headDiff * expDampAlpha(safeDt, HERO_HEADING_TAU);
    const maxHeadStep = Math.min(HERO_MAX_TURN_RAD_PER_FRAME, HERO_MAX_TURN_RAD_PER_SEC * safeDt);
    this.heroHeading = wrapAngleRad(this.heroHeading + clamp(rawHeadStep, -maxHeadStep, maxHeadStep));

    const visualSpeed = safeDt > 1e-4 ? Math.hypot(this.heroPos.x - prevHeroX, this.heroPos.z - prevHeroZ) / safeDt : 0;

    if (this.robotView) {
      this.robotView.group.visible = this.revealed && (!this.camOverride || this.camOverride.showHero);
      this.robotView.group.position.copy(this.heroPos);
      this.robotView.group.rotation.y = this.heroHeading;
      this.robotView.setHover(false);
      this.robotView.animate(this.walker.walkPhase, visualSpeed, time, safeDt);
    }

    const wantNear = 0.12;
    const wantFar = 480;
    let wantFov: number;
    if (this.camOverride) {
      camera.position.copy(this.camOverride.pos);
      camera.lookAt(this.camOverride.lookAt);
      const aspect = camera.aspect || 1;
      wantFov = aspect < 1 ? clamp(this.camOverride.fov + 16, this.camOverride.fov, 64) : this.camOverride.fov;
    } else {
      const fp = OCEAN_STAR_CAMERAS.freePlay;
      const portrait = (camera.aspect || 1) < 1;
      const dist = (portrait ? fp.distPortrait : fp.distLandscape) * (camState.zoom || 1);
      const targetPitch = clamp(camState.pitch, -0.22, 0.85);
      if (!this.camInitialized) {
        this.camYawSmooth = camState.yaw;
        this.camPitchSmooth = targetPitch;
        this.camYawVel.v = 0;
        this.camPitchVel.v = 0;
      } else {
        this.camYawSmooth = smoothDampScalar(
          this.camYawSmooth,
          camState.yaw,
          this.camYawVel,
          CAM_ANGLE_SMOOTH,
          safeDt,
        );
        this.camPitchSmooth = smoothDampScalar(
          this.camPitchSmooth,
          targetPitch,
          this.camPitchVel,
          CAM_ANGLE_SMOOTH,
          safeDt,
        );
      }

      const orbitPitch = Math.max(0.02, this.camPitchSmooth);
      const cp = Math.cos(orbitPitch);
      const ox = Math.sin(this.camYawSmooth) * cp * dist;
      const oy = Math.sin(orbitPitch) * dist + fp.eyeHeightOffset;
      const oz = Math.cos(this.camYawSmooth) * cp * dist;
      const targetCamX = this.heroPos.x + ox;
      const targetCamZ = this.heroPos.z + oz;
      const minCamY = terrainHeightAt(targetCamX, targetCamZ) + 0.65;
      const targetCamY = Math.max(minCamY, this.heroPos.y + oy);

      const fwdX = -Math.sin(this.camYawSmooth) * fp.lookAheadDist;
      const fwdZ = -Math.cos(this.camYawSmooth) * fp.lookAheadDist;
      // Low camera looking gently upward (or steeply upward toward Snell's window when player pitches up!)
      const lookUpExtra = Math.max(0, 0.02 - this.camPitchSmooth) * 32.0;
      const targetLookX = this.heroPos.x + fwdX;
      const targetLookY = this.heroPos.y + fp.lookHeightOffset + lookUpExtra;
      const targetLookZ = this.heroPos.z + fwdZ;

      if (!this.camInitialized) {
        this.camCurPos.set(targetCamX, targetCamY, targetCamZ);
        this.camCurLook.set(targetLookX, targetLookY, targetLookZ);
        this.camPosVelX.v = 0;
        this.camPosVelY.v = 0;
        this.camPosVelZ.v = 0;
        this.camLookVelX.v = 0;
        this.camLookVelY.v = 0;
        this.camLookVelZ.v = 0;
        this.camInitialized = true;
      } else {
        this.camCurPos.x = smoothDampScalar(this.camCurPos.x, targetCamX, this.camPosVelX, CAM_POS_XZ_SMOOTH, safeDt);
        this.camCurPos.y = smoothDampScalar(this.camCurPos.y, targetCamY, this.camPosVelY, CAM_POS_Y_SMOOTH, safeDt);
        this.camCurPos.z = smoothDampScalar(this.camCurPos.z, targetCamZ, this.camPosVelZ, CAM_POS_XZ_SMOOTH, safeDt);
        this.camCurLook.x = smoothDampScalar(this.camCurLook.x, targetLookX, this.camLookVelX, CAM_LOOK_SMOOTH, safeDt);
        this.camCurLook.y = smoothDampScalar(this.camCurLook.y, targetLookY, this.camLookVelY, CAM_LOOK_SMOOTH, safeDt);
        this.camCurLook.z = smoothDampScalar(this.camCurLook.z, targetLookZ, this.camLookVelZ, CAM_LOOK_SMOOTH, safeDt);
      }

      camera.position.copy(this.camCurPos);
      this.tmpLook.copy(this.camCurLook);
      camera.lookAt(this.tmpLook);
      wantFov = portrait ? fp.fovPortrait : fp.fovLandscape;
    }

    if (camera.near !== wantNear || camera.far !== wantFar || Math.abs(camera.fov - wantFov) > 0.01) {
      camera.near = wantNear;
      camera.far = wantFar;
      camera.fov = wantFov;
      camera.updateProjectionMatrix();
    }

    this.mats.timeUniform.value = time;
    this.waterSurfaceDome.position.copy(camera.position);
    this.motes.position.y = Math.sin(time * 0.6) * 0.28;
    this.motes.rotation.y = time * 0.015;
    this.animateUnderwaterLife(time);

    if (this.assembled) {
      this.updateLod(camera.position, camera);
    }
    onZoneChange?.(this.walker.zone);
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

  verifyRuntime(): OceanStarRuntimeReport {
    const anchors: Record<string, number> = {};
    for (const name of REQUIRED_ANCHORS) {
      let count = 0;
      this.group.traverse((o) => {
        if (o.name === name) count++;
      });
      anchors[name] = count;
    }
    const walkability = this.cachedWalkability ?? (this.cachedWalkability = analyzeOceanStarWalkability(this.world, 0.5));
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
    const gMat = this.groundMesh.material as THREE.MeshToonMaterial;
    const cStr = (gMat.userData?.uCausticStrength as { value: number } | undefined)?.value ?? 0;

    let visibleInstances = 0;
    let totalInstances = 0;
    for (const b of this.lodBatches) {
      visibleInstances += b.mesh.count;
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
        contactShadowCount: this.contactShadowCount,
        radialContactCount: this.contactShadowResult?.radialCount ?? 0,
        linearContactCount: this.contactShadowResult?.linearCount ?? 0,
        contactShadowDrawCalls: this.contactShadowResult?.drawCalls ?? 0,
        heroContactShadow: Boolean(this.robotView?.group.getObjectByName('seer-hero-contact-shadow')),
      },
      heroAnimation: this.robotView?.getAnimationState() ?? null,
      groundCaustics: {
        enabled: Boolean(gMat.userData?.caustics),
        hasCausticMap: Boolean(gMat.userData?.uCausticMap),
        strength: cStr,
        depthModulated: Boolean(gMat.userData?.depthModulatedCaustics),
        waterSurfaceY: this.mats.shared.uWaterSurfaceY.value,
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
        bubbleCount: this.bubbleItems.length,
        fishCount: this.fishItems.length,
        moteCount: this.moteCount,
        waterPhysics: {
          snellWindow: Boolean(this.mats.waterSurfaceDome.userData?.waterPhysics?.snellWindow),
          totalInternalReflection: Boolean(
            this.mats.waterSurfaceDome.userData?.waterPhysics?.totalInternalReflection,
          ),
          multiFreqRipples: Boolean(this.mats.waterSurfaceDome.userData?.waterPhysics?.multiFreqRipples),
          waveOctaves: Number(this.mats.waterSurfaceDome.userData?.waterPhysics?.waveOctaves ?? 0),
          depthModulatedCaustics: Boolean(gMat.userData?.depthModulatedCaustics),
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
      },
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
    };
  }
}
