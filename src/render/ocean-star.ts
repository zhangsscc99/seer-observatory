// Playable Ocean Star · Underwater Coral Seabed (海洋星 · 海底珊瑚浅滩) scene builder & controller.
// Zero placeholders / zero visible fallback (§0): all 20 compressed Tripo GLBs + seer-express.glb
// load completely before the scene is revealed in one clean transition.
// Underwater seabed visual model (§7, REF5/REF6 + REF1 8 landmarks):
// upper rippling water-surface dome (no sky/clouds/sun), top-down surface light + volumetric god rays,
// underwater cyan-blue scattering & depth fog, wet sand specular + animated caustics,
// rising bubble streams, suspended marine particulates, swimming fish silhouettes, current-swaying seagrass.
import * as THREE from 'three';
import {
  analyzeOceanStarWalkability,
  buildOceanStarWorld,
  OCEAN_STAR,
  OceanStarWalker,
  REQUIRED_ANCHORS,
  terrainHeightAt,
  type AnchorName,
  type OceanStarWorld,
  type Placement,
  type WalkabilityReport,
  type ZoneId,
} from '../game/ocean-star.ts';
import { clamp, mulberry32 } from '../game/rng.ts';
import type { Sfx } from '../audio/sfx.ts';
import type { Controls } from '../input/controls.ts';
import type { PostProcessStatus, QualityTier } from './postprocess.ts';
import type { HeroSourceState, RobotView } from './robot.ts';
import {
  buildRidgeBackdrop,
  createBoulderGeometry,
  createFishSilhouetteGeometry,
  createGrassTuftGeometry,
  createPebbleGeometry,
  getOceanStarMaterials,
  initGlbLoaders,
  oceanStarGlbBank,
  type GlbLoadSummary,
  type LoadedGlbAsset,
  type OceanStarGlbId,
  type OceanStarMaterials,
} from './assets/ocean-star/index.ts';

export interface OceanStarCameraPreset {
  name: string;
  label: string;
  pos: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
}

export const OCEAN_STAR_CAMERA_PRESETS: readonly OceanStarCameraPreset[] = [
  {
    name: 'ref4-hero',
    label: 'REF1 主视角全景',
    pos: [0.25, 3.25, 13.5],
    lookAt: [0.15, 2.65, -8.5],
    fov: 46,
  },
  {
    name: 'emblem-closeup',
    label: '叶纹石碑与气孔青岩',
    pos: [-0.8, 2.2, 9.2],
    lookAt: [-6.4, 2.0, 2.5],
    fov: 52,
  },
  {
    name: 'terrace-cave',
    label: '层叠砂岩与水晶洞口',
    pos: [1.2, 2.8, 4.2],
    lookAt: [9.5, 1.8, -5.5],
    fov: 54,
  },
  {
    name: 'overview',
    label: '浅滩高空俯瞰',
    pos: [0.0, 15.5, 16.5],
    lookAt: [0.0, 1.0, -4.0],
    fov: 60,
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

function buildGroundMesh(mats: OceanStarMaterials): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(58, 52, 64, 58);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);

  // Calibrated to REF5/REF6 underwater seabed: luminous warm wet sand clearing (controlled saturation) + subtle rock borders
  const cSand = new THREE.Color(0xe6cda2);
  const cMoss = new THREE.Color(0xcab58e);
  const cEdge = new THREE.Color(0x7c97aa);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 2.0;
    const y = terrainHeightAt(x, z);
    pos.setXYZ(i, x, y, z);

    const pathCenterX = -0.65 + 0.15 * z + Math.sin(z * 0.25) * 0.85;
    const distFromPath = Math.abs(x - pathCenterX);
    const mossBlend = clamp((distFromPath - 3.0) / 4.5, 0, 1);
    const outerBlend = clamp((Math.hypot(x, z + 2.0) - 10.5) / 9.0, 0, 1);

    tmp.copy(cSand).lerp(cMoss, mossBlend * 0.52).lerp(cEdge, outerBlend * 0.38);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mats.ground);
  mesh.name = 'coral-shoal-ground';
  mesh.receiveShadow = true;
  return mesh;
}

/** Suspended underwater marine snow / plankton motes drifting across the water volume (§7). */
function buildMarineParticulates(): { points: THREE.Points; count: number } {
  const count = 140;
  const rng = mulberry32(8842);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 28;
    positions[i * 3 + 1] = 0.5 + rng() * 10.5;
    positions[i * 3 + 2] = -16 + rng() * 26;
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
    size: 0.16,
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

/** Rising underwater bubble streams in 5 natural reef columns (REF5/REF6). */
function buildBubbleStreams(mats: OceanStarMaterials): { mesh: THREE.InstancedMesh; items: BubbleItem[] } {
  const rng = mulberry32(4419);
  const columns: Array<[number, number, number, number]> = [
    [-7.6, -5.8, 0.8, 12.5], // left-mid behind pitted cliff
    [-4.8, -11.0, 1.5, 13.5], // upper-left water column
    [-1.4, -14.2, 2.2, 13.5], // central valley behind orange coral
    [5.8, -11.4, 2.5, 13.0], // near sandstone terrace steps (signature REF5/REF6 bubble chain!)
    [7.4, -9.2, 2.0, 11.5], // second chain beside terrace
  ];
  const items: BubbleItem[] = [];
  for (const [cx, cz, minY, spanY] of columns) {
    const perCol = 10;
    for (let i = 0; i < perCol; i++) {
      items.push({
        baseX: cx + (rng() - 0.5) * 0.9,
        baseZ: cz + (rng() - 0.5) * 0.9,
        minY,
        spanY,
        speed: 0.65 + rng() * 0.55,
        phase: (i / perCol) + rng() * 0.15,
        radius: 0.11 + rng() * 0.19,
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
function buildFishSchools(mats: OceanStarMaterials): { mesh: THREE.InstancedMesh; items: FishItem[] } {
  const rng = mulberry32(7331);
  const items: FishItem[] = [];
  // School 1: upper-left-center right inside the bright sunlit cyan water column beneath god rays (REF5/REF6!)
  for (let i = 0; i < 9; i++) {
    items.push({
      centerX: -4.2 + (rng() - 0.5) * 3.8,
      centerY: 9.8 + (rng() - 0.5) * 2.0,
      centerZ: -17.0 + (rng() - 0.5) * 3.2,
      radiusX: 2.0 + rng() * 1.4,
      radiusZ: 0.8 + rng() * 0.7,
      speed: 0.16 + rng() * 0.08,
      phase: rng() * Math.PI * 2,
      scale: 0.68 + rng() * 0.64,
      bobAmp: 0.18 + rng() * 0.18,
    });
  }
  // School 2: mid-upper right-center gliding across the distant blue arch valley
  for (let i = 0; i < 7; i++) {
    items.push({
      centerX: 1.8 + (rng() - 0.5) * 3.8,
      centerY: 11.2 + (rng() - 0.5) * 2.0,
      centerZ: -19.5 + (rng() - 0.5) * 3.0,
      radiusX: 2.4 + rng() * 1.5,
      radiusZ: 0.9 + rng() * 0.8,
      speed: -0.14 - rng() * 0.08,
      phase: rng() * Math.PI * 2,
      scale: 0.58 + rng() * 0.54,
      bobAmp: 0.16 + rng() * 0.16,
    });
  }
  const geo = createFishSilhouetteGeometry();
  const mesh = new THREE.InstancedMesh(geo, mats.fishSilhouette, items.length);
  mesh.name = 'underwater-fish-school';
  mesh.renderOrder = 2;
  return { mesh, items };
}

/** Converging diagonal underwater god-ray sunbeam shafts descending from the bright water surface (REF5/REF6). */
function buildVolumetricGodRays(mats: OceanStarMaterials): { group: THREE.Group; count: number } {
  const grp = new THREE.Group();
  grp.name = 'volumetric-god-rays';
  // Crisp separated diagonal aqua rays descending behind the coral valley (never washing out foreground landmarks!)
  const specs: Array<{ pos: [number, number, number]; scale: [number, number]; rotZ: number; rotY: number }> = [
    { pos: [-7.6, 13.0, -19.5], scale: [2.4, 17.5], rotZ: -0.34, rotY: 0.12 },
    { pos: [-5.0, 13.4, -20.5], scale: [3.0, 18.5], rotZ: -0.24, rotY: 0.08 },
    { pos: [-2.4, 13.8, -21.2], scale: [3.4, 19.0], rotZ: -0.12, rotY: 0.02 },
    { pos: [0.4, 13.6, -20.8], scale: [3.0, 18.5], rotZ: 0.04, rotY: -0.05 },
    { pos: [3.2, 13.0, -20.0], scale: [2.6, 17.5], rotZ: 0.16, rotY: -0.1 },
    { pos: [-3.8, 12.2, -16.2], scale: [2.0, 14.5], rotZ: -0.20, rotY: 0.08 },
    { pos: [-0.8, 12.4, -16.8], scale: [2.0, 14.5], rotZ: -0.04, rotY: -0.04 },
  ];
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const m = new THREE.Mesh(planeGeo, mats.godRay);
    m.name = `god-ray-${i + 1}`;
    m.position.set(s.pos[0], s.pos[1], s.pos[2]);
    m.scale.set(s.scale[0], s.scale[1], 1);
    m.rotation.set(0, s.rotY, s.rotZ);
    m.renderOrder = 3;
    grp.add(m);
  }
  return { group: grp, count: specs.length };
}

/** Underwater PMREM environment map (bright turquoise water surface overhead + wet sand seabed bounce below). */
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
        float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 seabed = vec3(0.76, 0.68, 0.52);
        vec3 midWater = vec3(0.16, 0.52, 0.86);
        vec3 surface = vec3(0.46, 0.90, 1.0);
        vec3 col = h < 0.48
          ? mix(seabed, midWater, smoothstep(0.0, 0.48, h))
          : mix(midWater, surface, smoothstep(0.48, 1.0, h));
        float snell = pow(max(0.0, dot(normalize(vDir), normalize(vec3(-0.2, 0.92, 0.3)))), 8.0);
        col += vec3(0.55, 0.95, 1.0) * snell * 0.6;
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
  };
  groundCaustics: {
    enabled: boolean;
    hasCausticMap: boolean;
    strength: number;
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
  private readonly motes: THREE.Points;
  private readonly moteCount: number;
  private readonly godRayCount: number;
  private readonly bubbleMesh: THREE.InstancedMesh;
  private readonly bubbleItems: BubbleItem[];
  private readonly fishMesh: THREE.InstancedMesh;
  private readonly fishItems: FishItem[];
  private readonly animDummy = new THREE.Object3D();
  private readonly lodBatches: LodManagedBatch[] = [];
  private contactShadowCount = 0;
  private assembled = false;
  private assembledGroup: THREE.Group | null = null;

  private sceneRef: THREE.Scene | null = null;
  private rendererRef: THREE.WebGLRenderer | null = null;
  private robotView: RobotView | null = null;
  private getRenderInfo: (() => { calls: number; triangles: number }) | null = null;
  private getPostStatus: (() => PostProcessStatus) | null = null;
  private getLodScale: (() => number) | null = null;
  private lastSteps = 0;
  private camOverride: { pos: THREE.Vector3; lookAt: THREE.Vector3; fov: number } | null = null;
  private readonly tmpLook = new THREE.Vector3();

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
    // Strictly hidden until all 21 assets load and reveal() is called (§0)
    this.group.visible = false;

    // ── Underwater top-down surface light + aqua-cyan hemisphere + deep-water scatter fill (§7, REF5/REF6) ──
    // Direct sunlight penetrating shallow clear water keeps warm sand & orange coral vivid while ambient/shadows stay cyan-blue!
    const hemi = new THREE.HemisphereLight(0x3abcf6, 0xba9662, 1.18);
    hemi.position.set(0, 30, 0);
    this.group.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5e4, 1.88);
    sun.position.set(-5.0, 29, 11);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 68;
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -16;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.045;
    sun.shadow.radius = 3.0;
    this.group.add(sun);
    this.sunLight = sun;

    const scatterFill = new THREE.DirectionalLight(0x1f76dc, 0.52);
    scatterFill.position.set(14, 14, -18);
    this.group.add(scatterFill);

    // Upper underwater water-surface dome (zero sky, zero clouds, zero sun, zero horizon!)
    const domeGeo = new THREE.SphereGeometry(180, 32, 22);
    this.waterSurfaceDome = new THREE.Mesh(domeGeo, this.mats.waterSurfaceDome);
    this.waterSurfaceDome.name = 'underwater-surface-dome';
    this.group.add(this.waterSurfaceDome);

    // Submerged wet sand seabed ground (with dynamic Voronoi caustics + wet specular)
    this.groundMesh = buildGroundMesh(this.mats);
    this.group.add(this.groundMesh);

    // Suspended marine particulates drifting throughout the water volume
    const marineMotes = buildMarineParticulates();
    this.motes = marineMotes.points;
    this.moteCount = marineMotes.count;
    this.group.add(this.motes);

    // Rising underwater bubble streams
    const bubbles = buildBubbleStreams(this.mats);
    this.bubbleMesh = bubbles.mesh;
    this.bubbleItems = bubbles.items;
    this.group.add(this.bubbleMesh);

    // Swimming distant fish school silhouettes beneath the water surface
    const fish = buildFishSchools(this.mats);
    this.fishMesh = fish.mesh;
    this.fishItems = fish.items;
    this.group.add(this.fishMesh);

    // Converging diagonal underwater volumetric god rays
    const rays = buildVolumetricGodRays(this.mats);
    this.godRayCount = rays.count;
    this.group.add(rays.group);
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

    scene.background = new THREE.Color(0x1b6bc0);
    // Subtle underwater scattering fog complementing the 3-layer cyan-blue shader fog
    scene.fog = new THREE.FogExp2(0x1e6ec2, 0.0045);
    scene.environment = null;
    scene.environmentIntensity = 0.92;

    if (!this.group.parent) scene.add(this.group);
    if (!robotView.group.parent) scene.add(robotView.group);

    this.group.visible = false;
    robotView.group.visible = false;
    this.heroPos.set(this.walker.x, this.walker.y, this.walker.z);
    this.heroHeading = this.walker.heading;
    this.heroInitialized = true;
    this.camInitialized = false;
    robotView.group.position.copy(this.heroPos);
    robotView.group.rotation.y = this.heroHeading;

    this.active = true;
  }

  applyQualityTier(tier: QualityTier): void {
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
   * Load all 20 GLB assets and assemble the complete scene graph.
   * Rejects if any GLB fails — zero placeholder meshes are ever inserted (§0).
   */
  async loadAndAssemble(
    onProgress?: (loadedWeight: number, total: number) => void,
  ): Promise<GlbLoadSummary> {
    const glbMap = await oceanStarGlbBank.loadAll(this.mats, onProgress);
    if (!this.assembled) {
      this.assembleFromGlbs(glbMap);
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
    this.robotView.group.visible = !this.camOverride;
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

  private assembleFromGlbs(glbMap: Map<OceanStarGlbId, LoadedGlbAsset>): void {
    if (this.assembledGroup) {
      this.group.remove(this.assembledGroup);
    }
    this.lodBatches.length = 0;

    const root = new THREE.Group();
    root.name = 'ocean-star-assembled';
    this.assembledGroup = root;

    const must = (id: OceanStarGlbId): LoadedGlbAsset => {
      const a = glbMap.get(id);
      if (!a) throw new Error(`Missing required GLB asset: ${id}`);
      return a;
    };

    const byKindAndVariant = (kind: Placement['kind'], variant?: number) =>
      this.world.placements.filter((p) => p.kind === kind && (variant === undefined || p.variant === variant));

    const contactShadows: InstanceTransform[] = [];
    const addContactShadow = (x: number, z: number, rx: number, rz = rx, yOff = 0.022) => {
      const y = terrainHeightAt(x, z) + yOff;
      contactShadows.push({ x, y, z, rotX: -Math.PI / 2, rotY: 0, rotZ: 0, sx: rx, sy: rz, sz: 1 });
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

    // (1) pitted-cliff -> rock-pitted-a.glb + crowning pink corals on upper-left ridge (REF1/REF5/REF6!)
    // Framed cleanly in left 1/4–1/3 so the blue pitted dome & bronze-rimmed holes shine while hiding the baked duplicate stele.
    {
      const grp = makeAnchorContainer('pitted-cliff');
      const cliff = makeGlbMesh(must('rock-pitted-a'), {
        name: 'pitted-cliff-glb',
        pos: [-0.95, -0.45, 0.45],
        rot: [0, 0.64, 0],
        scale: [12.8, 13.6, 12.4],
      });
      grp.add(cliff);
      // Pink branching corals crowning the upper crest of pitted-cliff (signature REF1 upper-left!)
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

    // (3) orange-coral -> coral-orange.glb (warm landmark centerpiece grounded firmly in the wet sand slope)
    {
      const grp = makeAnchorContainer('orange-coral');
      grp.add(
        makeGlbMesh(must('coral-orange'), {
          name: 'orange-coral-glb',
          pos: [0.65, -0.25, 0.65],
          rot: [0, 0.18, 0],
          scale: [8.4, 8.8, 8.0],
        }),
      );
      const p = anchorPlacement('orange-coral');
      addContactShadow(p.pos.x + 0.6, p.pos.z + 0.5, 5.2, 4.4);
    }

    // (4) sandstone-terrace -> stairs.glb + sleek ascending bright cream sandstone tiers climbing up-right (REF1!)
    {
      const grp = makeAnchorContainer('sandstone-terrace');
      grp.add(
        makeGlbMesh(must('stairs'), {
          name: 'sandstone-terrace-stairs-glb',
          pos: [0.05, -0.08, 1.75],
          rot: [0, 0.42, 0],
          scale: [2.15, 1.3, 2.25],
        }),
      );
      const plateau = must('plateau-a');
      const tierSpecs: InstanceTransform[] = [
        { x: -1.1, y: 0.35, z: -0.25, rotY: 0.22, sx: 3.6, sy: 2.3, sz: 3.6 },
        { x: -0.45, y: 1.75, z: -2.05, rotY: -0.12, sx: 3.9, sy: 2.9, sz: 3.8 },
        { x: 0.35, y: 3.35, z: -3.9, rotY: 0.18, sx: 4.2, sy: 3.5, sz: 4.0 },
        { x: 1.25, y: 5.15, z: -5.75, rotY: -0.15, sx: 4.4, sy: 4.0, sz: 4.1 },
        { x: 2.25, y: 7.05, z: -7.6, rotY: 0.12, sx: 4.6, sy: 4.4, sz: 4.2 },
        { x: 3.35, y: 9.0, z: -9.4, rotY: -0.08, sx: 4.8, sy: 4.6, sz: 4.2 },
        { x: 2.4, y: -0.05, z: 0.65, rotY: 0.72, sx: 2.9, sy: 1.6, sz: 2.9 },
      ];
      grp.add(
        buildInstancedFromTransforms(
          'sandstone-terrace-plateau-instanced',
          plateau.geometry,
          plateau.material,
          tierSpecs,
          { castShadow: true, receiveShadow: true },
        ),
      );
      addContactShadow(5.4, -7.2, 6.2, 4.8);
    }

    // (5) cave-opening -> elevated cool pale sky-slate faceted massif + stepped blue-grey coastal rock ledges + focused interior pink crystal
    {
      const grp = makeAnchorContainer('cave-opening');
      grp.add(
        makeGlbMesh(must('cave-glow'), {
          name: 'cave-opening-glb',
          pos: [-0.35, 1.35, -1.65],
          rot: [0, -Math.PI * 0.28, 0],
          scale: [6.4, 6.0, 6.4],
        }),
      );
      // Stepped faceted cool blue-grey coastal rock shelves rising beneath the cave massif (REF1 right mid-ground!)
      const ledgeGeo = createBoulderGeometry(1);
      const ledgeTransforms: InstanceTransform[] = [
        { x: -3.4, y: -0.15, z: 0.15, rotY: 0.22, sx: 2.6, sy: 0.95, sz: 2.4 },
        { x: -1.8, y: 0.35, z: -1.65, rotY: -0.18, sx: 3.2, sy: 1.45, sz: 2.6 },
        { x: -3.2, y: 0.55, z: -3.65, rotY: 0.14, sx: 3.0, sy: 1.55, sz: 2.4 },
        { x: -0.2, y: 0.75, z: -3.45, rotY: -0.25, sx: 3.5, sy: 1.85, sz: 2.8 },
        { x: 1.4, y: 2.2, z: -4.2, rotY: 0.3, sx: 3.2, sy: 2.1, sz: 2.6 },
      ];
      grp.add(
        buildInstancedFromTransforms('cave-opening-rock-ledges', ledgeGeo, this.mats.caveApron, ledgeTransforms, {
          castShadow: true,
          receiveShadow: true,
        }),
      );

      // Visible glowing warm coral-pink crystal nestled inside the dark cave mouth (REF5/REF6 warm landmark accent!)
      const innerCrystalMat = new THREE.MeshBasicMaterial({ color: 0xffa6d2 });
      const innerCrystal = new THREE.Mesh(must('crystal').geometry, innerCrystalMat);
      innerCrystal.name = 'cave-inner-pink-crystal';
      innerCrystal.position.set(-0.92, 1.9, -1.2);
      innerCrystal.scale.set(0.84, 1.32, 0.84);
      grp.add(innerCrystal);

      // Warm coral-pink glow spilling softly out of the dark recessed cave mouth
      const caveLight = new THREE.PointLight(0xff84bc, 3.2, 4.4, 1.8);
      caveLight.position.set(-0.85, 2.25, -1.35);
      grp.add(caveLight);
      addContactShadow(9.4, -2.5, 6.4, 7.0);
    }

    // (6) blob-coral -> blob-green.glb (right foreground vibrant green polka-spotted dome)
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

    // (7) starfish -> starfish.glb (modest crisp orange 5-armed starfish on sand path)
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

    // (8) ridge-backdrop -> multi-layered sculpted faceted purple ridges + real distant coral-orange.glb
    {
      const grp = makeAnchorContainer('ridge-backdrop');
      grp.add(buildRidgeBackdrop(this.mats));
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

    // ── 2. REPEATING GLB PROP BATCHES (InstancedMesh + Contact Shadow AO + LoD) ──

    // Blue perimeter pitted reef rocks -> rock-pitted-b.glb
    {
      const blueRocks = byKindAndVariant('boulder-blue');
      if (blueRocks.length) {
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
        root.add(
          buildInstancedFromTransforms('rock-pitted-b-glb-instanced', asset.geometry, asset.material, transforms, {
            castShadow: true,
            receiveShadow: true,
          }),
        );
        for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 1.15, t.sz * 1.15);
      }
    }

    // Faceted pale lavender-grey coastal boulders (REF1 foreground & perimeter)
    for (let v = 0; v < 3; v++) {
      const greyList = byKindAndVariant('boulder-grey', v);
      if (!greyList.length) continue;
      const geo = createBoulderGeometry(v);
      const transforms: InstanceTransform[] = greyList.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.06,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      root.add(
        buildInstancedFromTransforms(`boulder-grey-v${v}`, geo, this.mats.boulderGrey, transforms, {
          castShadow: true,
          receiveShadow: true,
        }),
      );
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 1.85, t.sz * 1.75);
    }

    // Pink branching corals -> coral-pink.glb
    {
      const pinks = byKindAndVariant('pink-coral');
      const asset = must('coral-pink');
      const transforms: InstanceTransform[] = pinks.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.08,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.35,
        sy: p.scale.y * 1.42,
        sz: p.scale.z * 1.35,
      }));
      if (transforms.length) {
        root.add(
          buildInstancedFromTransforms('coral-pink-glb-instanced', asset.geometry, asset.material, transforms, {
            castShadow: true,
            receiveShadow: true,
          }),
        );
        for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 0.95, t.sz * 0.95);
      }
    }

    // Purple branching corals -> coral-purple.glb
    {
      const purples = byKindAndVariant('purple-coral');
      const asset = must('coral-purple');
      const transforms: InstanceTransform[] = purples.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.05,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.25,
        sy: p.scale.y * 1.3,
        sz: p.scale.z * 1.25,
      }));
      if (transforms.length) {
        root.add(
          buildInstancedFromTransforms('coral-purple-glb-instanced', asset.geometry, asset.material, transforms, {
            castShadow: true,
            receiveShadow: true,
          }),
        );
        for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 0.95, t.sz * 0.95);
      }
    }

    // Small orange coral tufts -> coral-orange.glb (keep foreground emblem-slab unobstructed!)
    {
      const orangeTufts = byKindAndVariant('orange-tuft');
      const asset = must('coral-orange');
      const transforms: InstanceTransform[] = orangeTufts.map((p) => {
        // Keep the tuft originally at (-6.6, 4.0) tucked neatly behind/beside emblem-slab like REF1
        const isFrontLeft = p.pos.x < -5.5 && p.pos.z > 2.5;
        return {
          x: isFrontLeft ? -7.2 : p.pos.x,
          y: p.pos.y - 0.06,
          z: isFrontLeft ? 3.8 : p.pos.z,
          rotY: p.rotY,
          sx: p.scale.x * (isFrontLeft ? 0.9 : 1.15),
          sy: p.scale.y * (isFrontLeft ? 0.95 : 1.15),
          sz: p.scale.z * (isFrontLeft ? 0.9 : 1.15),
        };
      });
      if (transforms.length) {
        root.add(
          buildInstancedFromTransforms('orange-tuft-glb-instanced', asset.geometry, asset.material, transforms, {
            castShadow: true,
            receiveShadow: true,
          }),
        );
        for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 1.0, t.sz * 1.0);
      }
    }

    // Blue glowing coral reef accents -> coral-blue.glb
    {
      const asset = must('coral-blue');
      const blueSpots: InstanceTransform[] = [
        { x: -6.4, y: terrainHeightAt(-6.4, -6.2) - 0.04, z: -6.2, rotY: 0.45, sx: 1.55, sy: 1.55, sz: 1.55 },
        { x: -8.0, y: terrainHeightAt(-8.0, -9.0) + 0.15, z: -9.0, rotY: 0.2, sx: 1.75, sy: 1.75, sz: 1.75 },
        { x: 9.8, y: terrainHeightAt(9.8, 4.2) - 0.04, z: 4.2, rotY: -0.7, sx: 1.3, sy: 1.3, sz: 1.3 },
        { x: -7.8, y: terrainHeightAt(-7.8, 6.2) - 0.04, z: 6.2, rotY: 0.7, sx: 1.25, sy: 1.25, sz: 1.25 },
      ];
      root.add(
        buildInstancedFromTransforms('coral-blue-glb-instanced', asset.geometry, asset.material, blueSpots, {
          castShadow: true,
          receiveShadow: true,
        }),
      );
      for (const t of blueSpots) addContactShadow(t.x, t.z, t.sx * 0.95, t.sz * 0.95);
    }

    // Seaweed / agave crowns -> seaweed-green.glb (wind-swaying)
    {
      const agaves = byKindAndVariant('agave-tuft');
      const asset = must('seaweed-green');
      const transforms: InstanceTransform[] = agaves.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.06,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 2.05,
        sy: p.scale.y * 2.05,
        sz: p.scale.z * 2.05,
      }));
      transforms.push(
        { x: -6.9, y: terrainHeightAt(-6.9, 6.2) - 0.05, z: 6.2, rotY: 0.35, sx: 1.45, sy: 1.55, sz: 1.45 },
        { x: 7.4, y: terrainHeightAt(7.4, 5.8) - 0.05, z: 5.8, rotY: -0.45, sx: 1.3, sy: 1.35, sz: 1.3 },
      );
      const mesh = buildInstancedFromTransforms(
        'seaweed-green-glb-instanced',
        asset.geometry,
        asset.material,
        transforms,
        { castShadow: true, receiveShadow: true },
      );
      root.add(mesh);
      this.registerLodBatch(mesh, transforms, 48);
      for (const t of transforms) {
        if (t.y < 1.0) addContactShadow(t.x, t.z, t.sx * 0.85, t.sz * 0.85);
      }
    }

    // Pastel mushrooms -> mushroom-pink.glb (grounded with crisp AO discs + extra REF1 clusters)
    {
      const mush = byKindAndVariant('mushroom-cluster');
      const asset = must('mushroom-pink');
      const transforms: InstanceTransform[] = mush.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.04,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 0.68,
        sy: p.scale.y * 0.62,
        sz: p.scale.z * 0.68,
      }));
      // Additional dainty REF1 clearing mushrooms (trio in foreground center + pair near right foreground)
      const extraMush: Array<[number, number, number, number]> = [
        [0.9, 2.5, 0.36, 0.8],
        [1.85, 2.15, 0.4, -0.4],
        [4.8, 0.9, 0.48, 0.5],
        [-0.9, -2.1, 0.82, -0.3],
        [8.0, 4.9, 0.55, 0.2],
      ];
      for (const [mx, mz, sc, ry] of extraMush) {
        transforms.push({
          x: mx,
          y: terrainHeightAt(mx, mz) - 0.03,
          z: mz,
          rotY: ry,
          sx: sc,
          sy: sc * 0.88,
          sz: sc,
        });
      }
      const mesh = buildInstancedFromTransforms(
        'mushroom-pink-glb-instanced',
        asset.geometry,
        asset.material,
        transforms,
        { castShadow: true, receiveShadow: true },
      );
      root.add(mesh);
      this.registerLodBatch(mesh, transforms, 36);
      for (const t of transforms) addContactShadow(t.x, t.z, t.sx * 1.45, t.sz * 1.45, 0.016);
    }

    // Glowing cyan crystals -> crystal.glb (left-back clearing + right cave entrance)
    {
      const crys = byKindAndVariant('crystal-cluster');
      const asset = must('crystal');
      const crysTransforms: InstanceTransform[] = crys.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.05,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.32,
        sy: p.scale.y * 1.32,
        sz: p.scale.z * 1.32,
      }));
      crysTransforms.push({
        x: 10.6,
        y: terrainHeightAt(10.6, -2.5) + 0.14,
        z: -2.5,
        rotY: -0.7,
        sx: 1.4,
        sy: 1.45,
        sz: 1.4,
      });
      root.add(
        buildInstancedFromTransforms('crystal-glb-instanced', asset.geometry, asset.material, crysTransforms, {
          castShadow: true,
          receiveShadow: true,
        }),
      );
      for (const t of crysTransforms) addContactShadow(t.x, t.z, t.sx * 0.9, t.sz * 0.9);
    }

    // ── 3. GROUNDED ELEMENT DENSITY: COASTAL GRASS TUFTS & PEBBLES (InstancedMesh + LoD) ──
    {
      const grasses = byKindAndVariant('grass-tuft');
      const rng = mulberry32(9907);
      const grassTransforms: InstanceTransform[] = grasses.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.02,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.05,
        sy: p.scale.y * 0.95,
        sz: p.scale.z * 1.05,
      }));
      // Add dense REF1 rock-base & clearing-edge mini grass tufts (keeps center sand path clean!)
      const extraGrassCoords: Array<[number, number, number]> = [
        [-6.0, 4.9, 1.0],
        [-4.9, 5.4, 0.95],
        [-3.8, 5.1, 0.85],
        [-2.7, 5.8, 0.9],
        [-1.8, 6.4, 0.8],
        [0.4, 6.9, 0.95],
        [1.5, 7.1, 0.9],
        [3.1, 6.9, 1.0],
        [4.5, 6.5, 1.1],
        [5.8, 6.0, 0.95],
        [6.9, 5.4, 1.0],
        [7.8, 4.1, 0.9],
        [8.4, 2.2, 0.95],
        [7.4, -0.4, 0.85],
        [6.2, -3.2, 0.9],
        [4.4, -6.2, 0.85],
        [2.4, -7.0, 0.8],
        [-2.6, -4.6, 0.85],
        [-3.9, -2.5, 0.9],
        [-4.4, 0.2, 0.95],
        [-5.2, 3.0, 0.9],
        [2.2, -2.4, 0.75],
        [-1.2, -2.2, 0.78],
        [3.8, 2.4, 0.72],
        [-3.1, 2.8, 0.75],
        [5.2, 4.3, 0.85],
        [-0.6, 6.7, 0.85],
        [2.8, 6.3, 0.92],
      ];
      for (const [gx, gz, sc] of extraGrassCoords) {
        grassTransforms.push({
          x: gx,
          y: terrainHeightAt(gx, gz) - 0.02,
          z: gz,
          rotY: rng() * Math.PI * 2,
          sx: sc,
          sy: sc * (0.85 + rng() * 0.3),
          sz: sc,
        });
      }
      const grassMesh = buildInstancedFromTransforms(
        'grass-tuft-instanced',
        createGrassTuftGeometry(),
        this.mats.grass,
        grassTransforms,
        { castShadow: false, receiveShadow: true },
      );
      root.add(grassMesh);
      this.registerLodBatch(grassMesh, grassTransforms, 32);

      // Scattered coastal pebbles around boulders & outer clearing edges (keep center sand path clean!)
      const pebbleTransforms: InstanceTransform[] = [];
      for (let i = 0; i < 36; i++) {
        const angle = rng() * Math.PI * 2;
        const rad = 5.4 + rng() * 5.2;
        const px = Math.cos(angle) * rad;
        const pz = -1.2 + Math.sin(angle) * rad * 0.85;
        const sc = 0.45 + rng() * 0.85;
        pebbleTransforms.push({
          x: px,
          y: terrainHeightAt(px, pz) - 0.01,
          z: pz,
          rotY: rng() * Math.PI * 2,
          sx: sc,
          sy: sc * (0.65 + rng() * 0.35),
          sz: sc * (0.8 + rng() * 0.4),
        });
      }
      const pebbleMesh = buildInstancedFromTransforms(
        'coastal-pebbles-instanced',
        createPebbleGeometry(),
        this.mats.pebble,
        pebbleTransforms,
        { castShadow: false, receiveShadow: true },
      );
      root.add(pebbleMesh);
      this.registerLodBatch(pebbleMesh, pebbleTransforms, 26);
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

    // ── 5. CONTACT SHADOW / AO DECALS BATCH (grounds every rock, coral, mushroom & landmark) ──
    {
      const aoGeo = new THREE.PlaneGeometry(1, 1);
      const aoMesh = buildInstancedFromTransforms(
        'contact-shadows-ao-instanced',
        aoGeo,
        this.mats.contactShadow,
        contactShadows,
        { castShadow: false, receiveShadow: false },
      );
      aoMesh.renderOrder = 1;
      root.add(aoMesh);
      this.contactShadowCount = contactShadows.length;
    }

    this.group.add(root);
  }

  private animateUnderwaterLife(time: number): void {
    const d = this.animDummy;
    // Animate rising bubble streams with gentle sinusoidal lateral wobble
    for (let i = 0; i < this.bubbleItems.length; i++) {
      const b = this.bubbleItems[i];
      const frac = ((time * b.speed) / b.spanY + b.phase) % 1;
      const y = b.minY + frac * b.spanY;
      const x = b.baseX + Math.sin(time * 1.8 + b.phase * 18.0) * b.wobble;
      const z = b.baseZ + Math.cos(time * 1.4 + b.phase * 14.0) * b.wobble * 0.7;
      // Subtle fade-in at source and gentle expansion as bubbles rise
      const scaleFade = Math.min(1, frac * 6) * Math.min(1, (1 - frac) * 5);
      const r = b.radius * (0.85 + frac * 0.35) * scaleFade;
      d.position.set(x, y, z);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(Math.max(0.001, r));
      d.updateMatrix();
      this.bubbleMesh.setMatrixAt(i, d.matrix);
    }
    this.bubbleMesh.instanceMatrix.needsUpdate = true;

    // Animate distant fish schools gliding smoothly in the upper sunlit blue water column
    for (let i = 0; i < this.fishItems.length; i++) {
      const f = this.fishItems[i];
      const ang = time * f.speed + f.phase;
      const x = f.centerX + Math.cos(ang) * f.radiusX;
      const z = f.centerZ + Math.sin(ang) * f.radiusZ;
      const y = f.centerY + Math.sin(time * 1.1 + f.phase * 2.0) * f.bobAmp;
      // Compute tangent direction so each fish faces the direction it swims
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

  resetToSpawn(camState?: OceanStarCameraState): void {
    this.walker.reset(this.world.spawn, this.world.spawn.heading);
    this.lastSteps = this.walker.steps;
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
      camState.pitch = 0.22;
      camState.zoom = 1.0;
      this.camYawSmooth = camState.yaw;
      this.camPitchSmooth = camState.pitch;
    }
  }

  setCamera(pos: [number, number, number], lookAt: [number, number, number], fov = 54): void {
    this.camOverride = {
      pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      lookAt: new THREE.Vector3(lookAt[0], lookAt[1], lookAt[2]),
      fov,
    };
  }

  applyPreset(name: string): boolean {
    const p = OCEAN_STAR_CAMERA_PRESETS.find((c) => c.name === name);
    if (!p) return false;
    this.setCamera(p.pos, p.lookAt, p.fov);
    return true;
  }

  clearCamera(): void {
    this.camOverride = null;
    this.camInitialized = false;
  }

  getAssetSummary(): GlbLoadSummary {
    return oceanStarGlbBank.getSummary();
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

    const safeDt = Math.min(0.05, Math.max(0, Number.isFinite(dt) ? dt : 0));

    if (this.revealed) {
      const lookDrag = controls.consumeLook();
      camState.yaw -= lookDrag.dx * 0.0055;
      camState.pitch = clamp(camState.pitch + lookDrag.dy * 0.004, 0.12, 0.95);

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
      this.robotView.group.visible = this.revealed && !this.camOverride;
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
      wantFov = aspect < 1 ? clamp(this.camOverride.fov + 16, this.camOverride.fov, 88) : this.camOverride.fov;
    } else {
      const portrait = (camera.aspect || 1) < 1;
      const dist = (portrait ? 6.2 : 5.6) * (camState.zoom || 1);
      const targetPitch = clamp(camState.pitch, 0.12, 0.95);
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

      const cp = Math.cos(this.camPitchSmooth);
      const ox = Math.sin(this.camYawSmooth) * cp * dist;
      const oy = Math.sin(this.camPitchSmooth) * dist + 1.45;
      const oz = Math.cos(this.camYawSmooth) * cp * dist;
      const targetCamX = this.heroPos.x + ox;
      const targetCamY = this.heroPos.y + oy;
      const targetCamZ = this.heroPos.z + oz;

      const fwdX = -Math.sin(this.camYawSmooth) * 3.5;
      const fwdZ = -Math.cos(this.camYawSmooth) * 3.5;
      const targetLookX = this.heroPos.x + fwdX;
      const targetLookY = this.heroPos.y + 1.55;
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
      wantFov = portrait ? 72 : 58;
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
        // Walk up to see if inside seer-hero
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
        if (insideHero && o.name !== 'seer-hero-contact-shadow') {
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
    const info = this.getRenderInfo?.() ?? null;
    const gMat = this.groundMesh.material as THREE.MeshToonMaterial;
    const cStr = (gMat.userData?.uCausticStrength as { value: number } | undefined)?.value ?? 0;

    let visibleInstances = 0;
    let totalInstances = 0;
    for (const b of this.lodBatches) {
      visibleInstances += b.mesh.count;
      totalInstances += b.totalCount;
    }

    return {
      anchors,
      walkability: analyzeOceanStarWalkability(this.world, 0.5),
      renderInfo: info ? { calls: info.calls, triangles: info.triangles } : null,
      assets: oceanStarGlbBank.getSummary(),
      heroSource: this.robotView?.source ?? 'missing',
      revealed: this.revealed,
      hasPrimitiveRobotNodes: this.detectPrimitiveRobotNodes(),
      shadows: {
        shadowMapEnabled: Boolean(this.rendererRef?.shadowMap.enabled),
        shadowLightEnabled: this.sunLight.castShadow,
        contactShadowCount: this.contactShadowCount,
      },
      groundCaustics: {
        enabled: Boolean(gMat.userData?.caustics),
        hasCausticMap: Boolean(gMat.userData?.uCausticMap),
        strength: cStr,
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
      },
    };
  }
}
