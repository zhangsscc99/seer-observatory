// Playable Ocean Star · Underwater Coral Seabed (海洋星 · 海底珊瑚浅滩) scene builder & controller.
// Zero placeholders / zero visible fallback (§0): all 20 compressed Tripo GLBs + seer-express.glb
// + CC0 Poly Haven PBR terrain textures & lambis_shell.glb load completely before reveal.
// True noise+smoothed heightfield terrain (<=12° walkable slope, 4 height+slope blended CC0 PBR layers,
// macro variation, detail normals, organic flowing caustics & wet-edge specular), 150+ on-screen
// layout-driven instanced elements, and REF1 replica + free-play camera modes (FOV 35–40°, hero 18–25%).
import * as THREE from 'three';
import {
  analyzeOceanStarWalkability,
  buildCameraObstacles,
  buildOceanStarWorld,
  CAMERA_COLLISION,
  countPlacementsInFrustum,
  enforceCameraClearance,
  estimateHeroScreenHeightFraction,
  evaluateCameraClearance,
  OCEAN_STAR,
  OCEAN_STAR_CAMERAS,
  OceanStarWalker,
  REQUIRED_ANCHORS,
  solveCameraArmOcclusion,
  terrainHeightAt,
  terrainMaterialWeightsAt,
  type AnchorName,
  type CameraMode,
  type CameraObstacleVolume,
  type OceanStarWorld,
  type Placement,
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
  buildDefaultOceanStarLinearSeams,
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
  type DistantBackdropMeta,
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

/**
 * High-resolution true heightfield seabed mesh (168x154 = 51,744 tris) with multi-scale
 * macro dunes + meso drifts + current-aligned sand ripples and per-vertex 4-layer material
 * blend weights (`aMatWeights`: sand / wetSand / sandstone / rock) from `src/game/ocean-star.ts`.
 */
function buildGroundMesh(mats: OceanStarMaterials, world: OceanStarWorld): { mesh: THREE.Mesh; vertexCount: number } {
  const geo = new THREE.PlaneGeometry(72, 66, 168, 154);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const weights = new Float32Array(pos.count * 4);

  // Pre-collect solid boulder/cliff centers for gentle baked seabed ambient occlusion under rocks
  const rockOccl: Array<[number, number, number]> = [];
  for (const col of world.colliders) {
    if (col.kind === 'cylinder') {
      rockOccl.push([col.x, col.z, col.radius]);
    } else {
      rockOccl.push([col.cx, col.cz, Math.max(col.halfX, col.halfZ)]);
    }
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 2.0;
    const y = terrainHeightAt(x, z);
    pos.setXYZ(i, x, y, z);

    const w = terrainMaterialWeightsAt(x, z);
    weights[i * 4] = w.sand;
    weights[i * 4 + 1] = w.wetSand;
    weights[i * 4 + 2] = w.sandstone;
    weights[i * 4 + 3] = w.rock;

    // Gentle seabed vertex AO right beneath large rocks/cliffs (keeps central path luminous!)
    let ao = 1.0;
    for (let j = 0; j < rockOccl.length; j++) {
      const [rx, rz, rad] = rockOccl[j];
      const d = Math.hypot(x - rx, z - rz) - rad;
      if (d < 1.35) {
        const k = clamp((d + 0.35) / 1.7, 0, 1);
        ao = Math.min(ao, 0.78 + 0.22 * k * k);
      }
    }
    cols[i * 3] = ao;
    cols[i * 3 + 1] = ao * 0.99;
    cols[i * 3 + 2] = Math.min(1.0, ao * 1.03);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.setAttribute('aMatWeights', new THREE.BufferAttribute(weights, 4));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mats.ground);
  mesh.name = 'coral-shoal-ground';
  mesh.receiveShadow = true;
  return { mesh, vertexCount: pos.count };
}

/** Suspended underwater marine snow / plankton motes drifting across the water volume (§7). */
function buildMarineParticulates(count: number): { points: THREE.Points; count: number } {
  const rng = mulberry32(8842);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 30;
    positions[i * 3 + 1] = 0.4 + rng() * 11.2;
    positions[i * 3 + 2] = -17 + rng() * 28;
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

/** Distant swimming fish school silhouettes gliding beneath the water-surface god rays (REF5/REF6). */
function buildFishSchools(
  mats: OceanStarMaterials,
  totalCount: number,
): { mesh: THREE.InstancedMesh; items: FishItem[] } {
  const rng = mulberry32(7331);
  const items: FishItem[] = [];
  const school1 = Math.ceil(totalCount * 0.55);
  const school2 = totalCount - school1;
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
  const geo = createFishSilhouetteGeometry();
  const mesh = new THREE.InstancedMesh(geo, mats.fishSilhouette, items.length);
  mesh.name = 'underwater-fish-school';
  mesh.renderOrder = 2;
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
 * 8 converging diagonal volumetric underwater god-ray shafts descending from the Snell's window (REF5/REF6).
 * Rendered in 1 single InstancedMesh draw call using smooth tapered open cylinders:
 * - Zero hard edges from any viewing angle via Fresnel radial falloff
 * - Gently sways with surface wave ripples (vertex shader)
 * - Near-bright / far-dim ("近亮远淡") via per-shaft depthWeight + distance attenuation
 * - Naturally broken/occluded behind foreground rocks, cliffs & corals via depthTest
 * - Degrades cleanly across quality tiers: high=8, medium=7, low=6
 */
function buildVolumetricGodRays(mats: OceanStarMaterials): { mesh: THREE.InstancedMesh; totalCount: number } {
  // Ordered so indices 0..5 are core shafts (always visible even on low tier), 6 adds on medium, 7 on high.
  // All shafts sit cleanly behind foreground landmarks (pitted-cliff, orange-coral, sandstone-terrace)
  // and in front of ridge-backdrop (z=-26.5) so rocks & corals naturally occlude/break them.
  const specs: GodRaySpec[] = [
    // 1. Left-mid shaft (behind pitted-cliff edge — naturally broken by cliff & pink corals!)
    { pos: [-12.2, 10.0, -16.8], topScale: 1.0, height: 18.4, rotZ: -0.32, rotX: 0.0, phase: 0.4, depthWeight: 0.74, swayAmp: 0.24, brightness: 0.90 },
    // 2. Near-mid left-center shaft (bright, near)
    { pos: [-8.4, 10.2, -15.0], topScale: 1.12, height: 19.0, rotZ: -0.23, rotX: 0.0, phase: 1.7, depthWeight: 1.24, swayAmp: 0.28, brightness: 1.18 },
    // 3. Near-mid Snell core left shaft (brightest near shaft)
    { pos: [-4.6, 10.6, -14.6], topScale: 1.24, height: 19.6, rotZ: -0.14, rotX: 0.0, phase: 2.9, depthWeight: 1.38, swayAmp: 0.30, brightness: 1.26 },
    // 4. Near-mid center shaft (strictly behind orange-coral at z=-12.0 — cleanly cut by coral branches!)
    { pos: [-0.8, 10.8, -15.8], topScale: 1.18, height: 19.4, rotZ: -0.04, rotX: 0.0, phase: 4.1, depthWeight: 1.30, swayAmp: 0.26, brightness: 1.18 },
    // 5. Near-mid center-right shaft
    { pos: [3.0, 10.6, -16.2], topScale: 1.08, height: 19.0, rotZ: 0.07, rotX: 0.0, phase: 5.3, depthWeight: 1.04, swayAmp: 0.24, brightness: 1.04 },
    // 6. Mid-right shaft (partially occluded at lower right by sandstone-terrace!)
    { pos: [7.0, 10.4, -18.2], topScale: 1.02, height: 18.6, rotZ: 0.17, rotX: 0.0, phase: 0.95, depthWeight: 0.68, swayAmp: 0.22, brightness: 0.86 },
    // 7. Far right shaft (dimmer — near-bright / far-dim, medium + high)
    { pos: [11.6, 11.2, -21.2], topScale: 1.04, height: 19.2, rotZ: 0.26, rotX: 0.0, phase: 2.35, depthWeight: 0.48, swayAmp: 0.20, brightness: 0.78 },
    // 8. Far left shaft (dimmer — behind upper pitted-cliff crest, high only)
    { pos: [-16.8, 11.2, -21.5], topScale: 1.06, height: 19.2, rotZ: -0.38, rotX: 0.0, phase: 3.65, depthWeight: 0.46, swayAmp: 0.20, brightness: 0.76 },
  ];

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
const CAM_FOV_SMOOTH = 0.14; // s (critically damped portrait<->landscape FOV transition, zero jump)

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
  private readonly groundMesh: THREE.Mesh;
  private readonly groundVertexCount: number;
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

  // Damped protagonist input, visual transform, and third-person spring-arm camera state
  private readonly camObstacles: CameraObstacleVolume[];
  private readonly camOccluderEntries: Array<{ mesh: THREE.Object3D; box: THREE.Box3 }> = [];
  private readonly camRaycaster = new THREE.Raycaster();
  private readonly camRayOrigin = new THREE.Vector3();
  private readonly camRayDir = new THREE.Vector3();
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

  constructor() {
    this.world = buildOceanStarWorld();
    this.camObstacles = buildCameraObstacles(this.world);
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

    const domeGeo = new THREE.SphereGeometry(180, 32, 22);
    this.waterSurfaceDome = new THREE.Mesh(domeGeo, this.mats.waterSurfaceDome);
    this.waterSurfaceDome.name = 'underwater-surface-dome';
    this.group.add(this.waterSurfaceDome);

    const groundBuilt = buildGroundMesh(this.mats, this.world);
    this.groundMesh = groundBuilt.mesh;
    this.groundVertexCount = groundBuilt.vertexCount;
    this.group.add(this.groundMesh);

    const marineMotes = buildMarineParticulates(this.world.atmosphere.moteCount);
    this.motes = marineMotes.points;
    this.moteCount = marineMotes.count;
    this.group.add(this.motes);

    const bubbles = buildBubbleStreams(this.mats, this.world);
    this.bubbleMesh = bubbles.mesh;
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
    // Degrade underwater lighting shader complexity & volumetric god-ray shaft count cleanly for mobile
    const qLevel = tier === 'high' ? 2.0 : tier === 'medium' ? 1.0 : 0.0;
    this.mats.shared.uQualityLevel.value = qLevel;
    const activeRays = tier === 'high' ? this.godRayTotalCount : tier === 'medium' ? Math.min(7, this.godRayTotalCount) : Math.min(6, this.godRayTotalCount);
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

    // ── 2. LAYOUT-DRIVEN INSTANCED GLB BATCHES (100% from src/game/ocean-star.ts) ──

    // Blue perimeter pitted reef rocks -> rock-pitted-b.glb
    {
      const blueRocks = byKindAndVariant('boulder-blue');
      const asset = must('rock-pitted-b');
      const transforms: InstanceTransform[] = blueRocks.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.18,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.15,
        sy: p.scale.y * 1.32,
        sz: p.scale.z * 1.15,
      }));
      addInstancedBatch('rock-pitted-b-glb-instanced', asset.geometry, asset.material, transforms, {
        castShadow: true,
        receiveShadow: true,
      });
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 1.15, t.sz * 1.15);
    }

    // Sculpted stratified seabed boulders (6 distinct rock archetypes with varied slope tilts)
    for (let v = 0; v < 6; v++) {
      const greyList = byKindAndVariant('boulder-grey', v);
      if (!greyList.length) continue;
      const geo = createBoulderGeometry(v);
      const transforms: InstanceTransform[] = greyList.map((p, idx) => ({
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
      });
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 1.85, t.sz * 1.75);
    }

    // Pink branching corals -> coral-pink.glb
    {
      const asset = must('coral-pink');
      const transforms: InstanceTransform[] = byKindAndVariant('pink-coral').map((p) => ({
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
      });
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 0.9, t.sz * 0.9);
    }

    // Purple branching corals -> coral-purple.glb
    {
      const asset = must('coral-purple');
      const transforms: InstanceTransform[] = byKindAndVariant('purple-coral').map((p) => ({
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
      });
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 0.9, t.sz * 0.9);
    }

    // Orange coral tufts -> coral-orange.glb
    {
      const asset = must('coral-orange');
      const transforms: InstanceTransform[] = byKindAndVariant('orange-tuft').map((p) => ({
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
      });
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 0.95, t.sz * 0.95);
    }

    // Blue glowing corals -> coral-blue.glb
    {
      const asset = must('coral-blue');
      const transforms: InstanceTransform[] = byKindAndVariant('blue-coral').map((p) => ({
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
      });
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 0.9, t.sz * 0.9);
    }

    // Seaweed / agave crowns -> seaweed-green.glb (current-swaying + LoD)
    {
      const asset = must('seaweed-green');
      const transforms: InstanceTransform[] = byKindAndVariant('agave-tuft').map((p) => ({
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
        lodDist: 52,
      });
      for (const t of transforms) {
        if (t.y < 1.2) addContactShadow(t.x, t.z, t.sx * 0.8, t.sz * 0.8);
      }
    }

    // Pastel mushrooms -> mushroom-pink.glb (LoD)
    {
      const asset = must('mushroom-pink');
      const transforms: InstanceTransform[] = byKindAndVariant('mushroom-cluster').map((p) => ({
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
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 1.4, t.sz * 1.4, 0.016);
    }

    // Glowing cyan crystals -> crystal.glb
    {
      const asset = must('crystal');
      const transforms: InstanceTransform[] = byKindAndVariant('crystal-cluster').map((p) => ({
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
      });
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 0.88, t.sz * 0.88);
    }

    // ── 3. HIGH-DENSITY SEABED SCATTER (150+ ON-SCREEN: GRASS, SEAGRASS, SMALL CORALS, PEBBLES, CC0 SHELLS) ──

    // Stylized coastal grass & moss tufts (72 instances)
    {
      const transforms: InstanceTransform[] = byKindAndVariant('grass-tuft').map((p) => ({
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

    // Swaying underwater seagrass / kelp ribbons (34 instances)
    {
      const transforms: InstanceTransform[] = byKindAndVariant('seagrass-blade').map((p) => ({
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
        lodDist: 42,
      });
    }

    // Small reef coral clusters & sea-fans (28 instances across 4 stylized variants)
    {
      const coralMats = [
        this.mats.smallCoralPink,
        this.mats.smallCoralPurple,
        this.mats.smallCoralOrange,
        this.mats.smallCoralCyan,
      ];
      for (let v = 0; v < 4; v++) {
        const list = byKindAndVariant('small-coral', v);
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
          lodDist: 38,
        });
        for (const t of transforms) {
          addContactShadow(t.x, t.z, t.sx * 1.15, t.sz * 1.15, 0.018, t.rotY);
        }
      }
    }

    // Wet seabed pebbles, rubble & mini reef fragments (4 distinct rock variants)
    for (let v = 0; v < 4; v++) {
      const list = byKindAndVariant('pebble', v);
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

    // Poly Haven CC0 Seashells (`lambis_shell.glb`, 24 instances on wet sand!)
    {
      // Poly Haven CC0 Seashells (`lambis_shell.glb`, 34 instances nestled along current drift lines!)
      const shells = byKindAndVariant('seashell');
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
      for (const t of transforms) {
        addContactShadow(t.x, t.z, t.sx * 2.1, t.sz * 1.9, 0.014, t.rotY);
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

    // Cache static hero-landmark solid meshes with world AABBs for fast secondary raycast occlusion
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
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && occluderNames.has(obj.name)) {
        const box = new THREE.Box3().setFromObject(obj);
        if (!box.isEmpty()) {
          this.camOccluderEntries.push({ mesh: obj, box });
        }
      }
    });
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

  private updateLod(camPos: THREE.Vector3): void {
    const scale = this.getLodScale?.() ?? 1.0;
    for (const batch of this.lodBatches) {
      const limitSq = (batch.maxDist * scale) ** 2;
      let visibleCount = 0;
      for (let i = 0; i < batch.totalCount; i++) {
        const [cx, cy, cz] = batch.centers[i];
        const dx = cx - camPos.x;
        const dy = cy - camPos.y;
        const dz = cz - camPos.z;
        if (dx * dx + dy * dy + dz * dz <= limitSq) {
          batch.mesh.setMatrixAt(visibleCount, batch.matrices[i]);
          visibleCount++;
        }
      }
      if (batch.mesh.count !== visibleCount) {
        batch.mesh.count = visibleCount;
        batch.mesh.instanceMatrix.needsUpdate = true;
      }
    }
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

  /** Secondary visual-mesh raycast check (AABB broadphase) against major hero rock/coral/terrace GLBs. */
  private raycastLandmarkOcclusion(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    nearSkip = 0.68,
  ): { hit: boolean; dist: number; name: string } {
    if (!this.camOccluderEntries.length) return { hit: false, dist: Infinity, name: '' };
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
    for (let i = 0; i < this.camOccluderEntries.length; i++) {
      const entry = this.camOccluderEntries[i];
      if (!this.camRaycaster.ray.intersectsBox(entry.box)) continue;
      const hits = this.camRaycaster.intersectObject(entry.mesh, false);
      if (hits.length > 0 && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
        bestName = entry.mesh.name;
      }
    }
    return bestDist < len ? { hit: true, dist: bestDist, name: bestName } : { hit: false, dist: Infinity, name: '' };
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
    this.resetCameraSprings();
    if (this.robotView) {
      this.robotView.group.visible = this.revealed;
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
    const wasOverridden = this.camOverride !== null;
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
  ): void {
    this.cameraMode = 'ref1-replica';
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
      this.setCamera(p.pos, p.lookAt, p.fov, opts.showHero ?? true);
    } else {
      // ref4-hero hides hero by default for pure REF5/REF6 colorimetric comparison
      this.setCamera(p.pos, p.lookAt, p.fov, opts.showHero ?? false);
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
      if (!this.camOverride) {
        camState.yaw -= lookDrag.dx * 0.0055;
        camState.pitch = clamp(camState.pitch + lookDrag.dy * 0.004, -0.22, 0.85);
      }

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
    const wantFar = 320;
    let wantFov: number;
    if (this.camOverride) {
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
      const nominalDist = (portrait ? fp.distPortrait : fp.distLandscape) * clamp(camState.zoom || 1, 0.5, 1.5);
      const targetFov = portrait ? fp.fovPortrait : fp.fovLandscape;
      const targetPitch = clamp(camState.pitch, -0.22, 0.85);

      if (!this.camInitialized) {
        this.camPivot.copy(this.heroPos);
        this.camYawSmooth = camState.yaw;
        this.camPitchSmooth = targetPitch;
        this.camFovSmooth = targetFov;
        this.resetCameraSprings();
      } else {
        // Critically damped pivot in XZ & Y (zero overshoot, converges <= 0.4s on stop, silky on stairs)
        this.camPivot.x = smoothDampScalar(this.camPivot.x, this.heroPos.x, this.camPivotVelX, CAM_PIVOT_XZ_SMOOTH, safeDt);
        this.camPivot.y = smoothDampScalar(this.camPivot.y, this.heroPos.y, this.camPivotVelY, CAM_PIVOT_Y_SMOOTH, safeDt);
        this.camPivot.z = smoothDampScalar(this.camPivot.z, this.heroPos.z, this.camPivotVelZ, CAM_PIVOT_XZ_SMOOTH, safeDt);
        // Critically damped shortest-arc orbit angles (no chord-cutting, no tail-whip)
        this.camYawSmooth = smoothDampAngle(this.camYawSmooth, camState.yaw, this.camYawVel, CAM_ANGLE_SMOOTH, safeDt);
        this.camPitchSmooth = smoothDampScalar(this.camPitchSmooth, targetPitch, this.camPitchVel, CAM_ANGLE_SMOOTH, safeDt);
        // Critically damped FOV transition across portrait <-> landscape switches (zero 15° snap!)
        this.camFovSmooth = smoothDampScalar(this.camFovSmooth, targetFov, this.camFovVel, CAM_FOV_SMOOTH, safeDt);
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
            desiredArmDist = safeMeshDist;
            const pullF = clamp(
              1 - (desiredArmDist - CAMERA_COLLISION.minArmDist) / Math.max(0.5, nominalDist - CAMERA_COLLISION.minArmDist),
              0,
              1,
            );
            desiredLift = Math.max(desiredLift, pullF * 0.28);
            occluded = true;
            hitId = `mesh:${hitName}`;
          }
        }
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
        this.camLiftSmooth = smoothDampScalar(
          this.camLiftSmooth,
          desiredLift,
          this.camLiftVel,
          liftSmooth,
          safeDt,
          1.2,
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

      const rawCamPos = {
        x: this.camPivot.x + orbitDirX * this.camArmDistSmooth,
        y: this.camPivot.y + orbitDirY * this.camArmDistSmooth + effEyeHeight + this.camLiftSmooth,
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

      // If backed tightly against a sheer wall/cliff (e.g. pitted-cliff) so clearance pushed camera
      // within 1.25m horizontally of the hero (or a close-range cliff lobe blocks sightline within 2.0m),
      // evaluate open tangent candidates and smoothly damp a sidestep offset so hero stays cleanly framed!
      const pushedHorizDist = Math.hypot(safeCamPos.x - this.heroPos.x, safeCamPos.z - this.heroPos.z);
      const closeWallBlocked =
        pushedHorizDist < 2.0 &&
        this.raycastLandmarkOcclusion(
          this.heroPos.x,
          this.heroPos.y + 0.78,
          this.heroPos.z,
          safeCamPos.x,
          safeCamPos.y,
          safeCamPos.z,
          0.45,
        ).hit;
      let wantSideX = 0;
      let wantSideY = 0;
      let wantSideZ = 0;
      if (pushedHorizDist < 1.25 || closeWallBlocked) {
        const tanX = Math.cos(this.camYawSmooth);
        const tanZ = -Math.sin(this.camYawSmooth);
        const fwdOpenX = -Math.sin(this.camYawSmooth);
        const fwdOpenZ = -Math.cos(this.camYawSmooth);
        const offsets: Array<[number, number, number]> = [
          [tanX * 1.45, 0.15, tanZ * 1.45],
          [-tanX * 1.45, 0.15, -tanZ * 1.45],
          [fwdOpenX * 1.15 + tanX * 1.15, 0.25, fwdOpenZ * 1.15 + tanZ * 1.15],
          [fwdOpenX * 1.15 - tanX * 1.15, 0.25, fwdOpenZ * 1.15 - tanZ * 1.15],
          [fwdOpenX * 1.65, 0.35, fwdOpenZ * 1.65],
        ];
        let bestCand = safeCamPos;
        let bestScore = -1e9;
        for (const [ox, oy, oz] of offsets) {
          const cand = enforceCameraClearance(
            { x: this.heroPos.x + ox, y: safeCamPos.y + oy, z: this.heroPos.z + oz },
            this.heroPos,
            this.world,
            this.camObstacles,
            CAMERA_COLLISION.safeClearance,
          );
          const blocked = this.raycastLandmarkOcclusion(
            this.heroPos.x,
            this.heroPos.y + 0.78,
            this.heroPos.z,
            cand.x,
            cand.y,
            cand.z,
            0.35,
          ).hit;
          const cl = evaluateCameraClearance(cand.x, cand.y, cand.z, this.world, this.camObstacles).minClearance;
          const hDist = Math.hypot(cand.x - this.heroPos.x, cand.z - this.heroPos.z);
          const score = (blocked ? -100 : 10) + Math.min(cl, 1.2) * 3 + Math.min(hDist, 2.2) * 2;
          if (score > bestScore) {
            bestScore = score;
            bestCand = cand;
          }
        }
        const blend = closeWallBlocked ? 1.0 : clamp((1.25 - pushedHorizDist) / 0.45, 0, 1);
        wantSideX = (bestCand.x - safeCamPos.x) * blend;
        wantSideY = (bestCand.y - safeCamPos.y) * blend;
        wantSideZ = (bestCand.z - safeCamPos.z) * blend;
      }

      if (!this.camInitialized) {
        this.camSidestep.set(wantSideX, wantSideY, wantSideZ);
      } else {
        const sideSmooth = wantSideX !== 0 || wantSideZ !== 0 ? 0.08 : 0.14;
        this.camSidestep.x = smoothDampScalar(this.camSidestep.x, wantSideX, this.camSidestepVelX, sideSmooth, safeDt);
        this.camSidestep.y = smoothDampScalar(this.camSidestep.y, wantSideY, this.camSidestepVelY, sideSmooth, safeDt);
        this.camSidestep.z = smoothDampScalar(this.camSidestep.z, wantSideZ, this.camSidestepVelZ, sideSmooth, safeDt);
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

      this.camCurPos.set(safeCamPos.x, safeCamPos.y, safeCamPos.z);

      // Compute final look target using ACTUAL post-clearance distance to hero so hero NEVER crops out!
      const actualHorizDist = Math.hypot(safeCamPos.x - this.heroPos.x, safeCamPos.z - this.heroPos.z);
      const tightT = clamp((2.4 - actualHorizDist) / 1.3, 0, 1);
      const tightFactor = tightT * tightT * (3 - 2 * tightT);
      const finalLookAhead = effLookAhead * (1 - tightFactor) + 0.35 * tightFactor;
      const finalLookHeight = effLookHeight * (1 - tightFactor) + OCEAN_STAR.heroVisualHeight * 0.66 * tightFactor;

      const fwdX = -Math.sin(this.camYawSmooth) * finalLookAhead;
      const fwdZ = -Math.cos(this.camYawSmooth) * finalLookAhead;
      const lookUpT = clamp((0.02 - this.camPitchSmooth) / 0.24, 0, 1);
      const lookUpExtra = lookUpT * lookUpT * (3 - 2 * lookUpT) * 5.2 * (1 - tightFactor);
      const targetLookX = this.camPivot.x + fwdX;
      const targetLookY = this.camPivot.y + finalLookHeight + lookUpExtra;
      const targetLookZ = this.camPivot.z + fwdZ;

      if (!this.camInitialized) {
        this.camCurLook.set(targetLookX, targetLookY, targetLookZ);
        this.camInitialized = true;
      } else {
        this.camCurLook.x = smoothDampScalar(this.camCurLook.x, targetLookX, this.camLookVelX, CAM_LOOK_SMOOTH, safeDt);
        this.camCurLook.y = smoothDampScalar(this.camCurLook.y, targetLookY, this.camLookVelY, CAM_LOOK_SMOOTH, safeDt);
        this.camCurLook.z = smoothDampScalar(this.camCurLook.z, targetLookZ, this.camLookVelZ, CAM_LOOK_SMOOTH, safeDt);
      }

      camera.position.copy(this.camCurPos);
      this.tmpLook.copy(this.camCurLook);
      camera.lookAt(this.tmpLook);
      wantFov = this.camFovSmooth;

      const finalCl = evaluateCameraClearance(
        this.camCurPos.x,
        this.camCurPos.y,
        this.camCurPos.z,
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

    if (camera.near !== wantNear || camera.far !== wantFar || Math.abs(camera.fov - wantFov) > 0.005) {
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
      this.updateLod(camera.position);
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
    const walkability = analyzeOceanStarWalkability(this.world, 0.5);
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
        vertexCount: this.groundVertexCount,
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
    };
  }
}
