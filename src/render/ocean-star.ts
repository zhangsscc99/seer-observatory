// Playable Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩) scene builder,
// stylized AAA cel-shaded daylight environment, third-person walker controller,
// and runtime verification hooks.
import * as THREE from 'three';
import { CABIN } from '../game/cabin.ts';
import {
  analyzeOceanStarWalkability,
  buildOceanStarWorld,
  OCEAN_STAR,
  OceanStarWalker,
  REQUIRED_ANCHORS,
  terrainHeightAt,
  zoneLabel,
  type OceanStarWorld,
  type Placement,
  type WalkabilityReport,
} from '../game/ocean-star.ts';
import { clamp, mulberry32 } from '../game/rng.ts';
import {
  buildBlobCoral,
  buildCaveOpening,
  buildEmblemSlab,
  buildOrangeCoral,
  buildPittedCliff,
  buildRidgeBackdrop,
  buildSandstoneTerrace,
  buildStarfish,
  createAgaveTuftGeometry,
  createBoulderGeometry,
  createBranchCoralGeometry,
  createCrystalClusterGeometry,
  createGrassTuftGeometry,
  createMushroomClusterGeometries,
  createSpikyTuftGeometry,
  getOceanStarMaterials,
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
    label: 'ref4 主视角全景',
    pos: [0.3, 3.2, 11.4],
    lookAt: [0.4, 2.3, -8.5],
    fov: 56,
  },
  {
    name: 'emblem-closeup',
    label: '叶纹石碑与气孔青岩',
    pos: [-0.8, 2.2, 9.2],
    lookAt: [-6.4, 2.0, 2.5],
    fov: 54,
  },
  {
    name: 'terrace-cave',
    label: '层叠砂岩与水晶洞口',
    pos: [1.2, 2.8, 4.2],
    lookAt: [9.5, 1.8, -5.5],
    fov: 56,
  },
  {
    name: 'overview',
    label: '浅滩高空俯瞰',
    pos: [0.0, 15.5, 16.5],
    lookAt: [0.0, 1.0, -4.0],
    fov: 60,
  },
];

interface BuiltOceanStarScene {
  group: THREE.Group;
  mats: OceanStarMaterials;
  skyMesh: THREE.Mesh;
  motes: THREE.Points;
  update(t: number, camPos: THREE.Vector3): void;
}

function buildGroundMesh(mats: OceanStarMaterials): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(48, 44, 52, 48);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);

  const cSand = new THREE.Color(0xf4de96);
  const cMoss = new THREE.Color(0xb4c85a);
  const cEdge = new THREE.Color(0x98b058);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 2.0;
    const y = terrainHeightAt(x, z);
    pos.setXYZ(i, x, y, z);

    // Winding central warm golden sand path blending into sunlit olive-lime coastal moss
    const pathCenterX = -0.7 + 0.16 * z + Math.sin(z * 0.25) * 0.9;
    const distFromPath = Math.abs(x - pathCenterX);
    const mossBlend = clamp((distFromPath - 2.2) / 4.2, 0, 1);
    const outerBlend = clamp((Math.hypot(x, z + 2.0) - 10.0) / 8.0, 0, 1);

    tmp.copy(cSand).lerp(cMoss, mossBlend * 0.85).lerp(cEdge, outerBlend * 0.35);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mats.ground);
  mesh.name = 'coral-shoal-ground';
  return mesh;
}

function buildAmbientMotes(): THREE.Points {
  const count = 64;
  const rng = mulberry32(8842);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 24;
    positions[i * 3 + 1] = 0.8 + rng() * 5.8;
    positions[i * 3 + 2] = -10 + rng() * 18;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  // Soft circular sunlit mote sprite (no blocky square points!)
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, 'rgba(255, 252, 224, 0.95)');
  g.addColorStop(0.5, 'rgba(255, 244, 196, 0.45)');
  g.addColorStop(1, 'rgba(255, 244, 196, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(c);

  const mat = new THREE.PointsMaterial({
    color: 0xfff8d6,
    map,
    size: 0.22,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = 'coastal-pollen-motes';
  return pts;
}

function buildInstancedBatch(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: Placement[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  mesh.name = name;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const p = items[i];
    dummy.position.set(p.pos.x, p.pos.y, p.pos.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(p.scale.x, p.scale.y, p.scale.z);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function buildOceanStarScene(world: OceanStarWorld): BuiltOceanStarScene {
  const group = new THREE.Group();
  group.name = 'ocean-star-scene';
  const mats = getOceanStarMaterials();

  // ── Stylized sunlit coastal lighting (clean cartoon blocks, never muddy grey) ──
  const hemi = new THREE.HemisphereLight(0xa6dcff, 0xdfc87c, 1.45);
  hemi.position.set(0, 30, 0);
  group.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff4da, 1.75);
  sun.position.set(-18, 28, 16);
  group.add(sun);

  const rimFill = new THREE.DirectionalLight(0xa6b8ff, 0.55);
  rimFill.position.set(18, 12, -16);
  group.add(rimFill);

  // ── Stylized daytime sky dome with drifting cream clouds ──
  const skyGeo = new THREE.SphereGeometry(180, 24, 16);
  const skyMesh = new THREE.Mesh(skyGeo, mats.sky);
  skyMesh.name = 'ocean-star-sky';
  group.add(skyMesh);

  // ── Ground clearing ──
  group.add(buildGroundMesh(mats));

  // ── The 8 hero anchors (each placed with its exact required name!) ──
  const heroBuilders: Record<string, (m: OceanStarMaterials) => THREE.Group> = {
    'pitted-cliff': buildPittedCliff,
    'emblem-slab': buildEmblemSlab,
    'orange-coral': buildOrangeCoral,
    'sandstone-terrace': buildSandstoneTerrace,
    'cave-opening': buildCaveOpening,
    'blob-coral': buildBlobCoral,
    starfish: buildStarfish,
    'ridge-backdrop': buildRidgeBackdrop,
  };

  for (const p of world.placements) {
    if (p.anchor && heroBuilders[p.anchor]) {
      const obj = heroBuilders[p.anchor](mats);
      obj.name = p.name;
      obj.position.set(p.pos.x, p.pos.y, p.pos.z);
      obj.rotation.y = p.rotY;
      obj.scale.set(p.scale.x, p.scale.y, p.scale.z);
      group.add(obj);
    }
  }

  // ── Instanced modular props (keeps draw calls super lean, ~25-40 total!) ──
  const byKindAndVariant = (kind: Placement['kind'], variant?: number) =>
    world.placements.filter((p) => p.kind === kind && (variant === undefined || p.variant === variant));

  for (let v = 0; v < 3; v++) {
    const gBoulder = createBoulderGeometry(v);
    const greyList = byKindAndVariant('boulder-grey', v);
    if (greyList.length) group.add(buildInstancedBatch(`boulder-grey-v${v}`, gBoulder, mats.boulderGrey, greyList));
    const blueList = byKindAndVariant('boulder-blue', v);
    if (blueList.length) group.add(buildInstancedBatch(`boulder-blue-v${v}`, gBoulder, mats.boulderBlue, blueList));
  }

  for (let v = 0; v < 2; v++) {
    const gCoral = createBranchCoralGeometry(v);
    const pinks = byKindAndVariant('pink-coral', v);
    if (pinks.length) group.add(buildInstancedBatch(`pink-coral-v${v}`, gCoral, mats.pinkCoral, pinks));
    const purples = byKindAndVariant('purple-coral', v);
    if (purples.length) group.add(buildInstancedBatch(`purple-coral-v${v}`, gCoral, mats.purpleCoral, purples));
  }

  const tufts = byKindAndVariant('orange-tuft');
  if (tufts.length) {
    group.add(buildInstancedBatch('orange-tuft-batch', createSpikyTuftGeometry(), mats.orangeTuft, tufts));
  }

  for (let v = 0; v < 3; v++) {
    const mush = byKindAndVariant('mushroom-cluster', v);
    if (!mush.length) continue;
    const { caps, stems } = createMushroomClusterGeometries(v);
    const capMat = v === 1 ? mats.mushroomCapPink : mats.mushroomCapLavender;
    group.add(buildInstancedBatch(`mushroom-caps-v${v}`, caps, capMat, mush));
    group.add(buildInstancedBatch(`mushroom-stems-v${v}`, stems, mats.mushroomStem, mush));
  }

  const crystals = byKindAndVariant('crystal-cluster');
  if (crystals.length) {
    group.add(buildInstancedBatch('crystal-cyan-batch', createCrystalClusterGeometry(1.0), mats.cyanCrystal, crystals));
  }

  const agaves = byKindAndVariant('agave-tuft');
  if (agaves.length) {
    group.add(buildInstancedBatch('agave-batch', createAgaveTuftGeometry(), mats.agave, agaves));
  }

  const grasses = byKindAndVariant('grass-tuft');
  if (grasses.length) {
    group.add(buildInstancedBatch('grass-batch', createGrassTuftGeometry(), mats.grass, grasses));
  }

  const motes = buildAmbientMotes();
  group.add(motes);

  return {
    group,
    mats,
    skyMesh,
    motes,
    update(t: number, camPos: THREE.Vector3) {
      mats.timeUniform.value = t;
      skyMesh.position.copy(camPos);
      motes.position.y = Math.sin(t * 0.7) * 0.25;
      motes.rotation.y = t * 0.02;
    },
  };
}

// ── CONTROLLER ───────────────────────────────────────────────────────────────────────

interface SeerGlobal {
  robot?: { x: number; z: number; vx: number; vz: number; heading: number; walkPhase: number };
  robotView?: {
    group: THREE.Group;
    setHover(on: boolean): void;
    animate(phase: number, speed: number, time: number, dt: number): void;
  };
  controls?: { moveX: number; moveY: number; run: boolean };
  sfx?: { play(kind: string): void };
  cam?: { yaw: number; pitch: number; zoom: number };
  info?: () => { calls: number; triangles: number; points: number; lines: number; frame: number };
  oceanStar?: OceanStarController;
}

export interface OceanStarRuntimeReport {
  anchors: Record<string, number>;
  walkability: WalkabilityReport;
  renderInfo: { calls: number; triangles: number } | null;
}

export class OceanStarController {
  active = false;
  world: OceanStarWorld | null = null;
  built: BuiltOceanStarScene | null = null;
  walker: OceanStarWalker | null = null;
  readonly presets = OCEAN_STAR_CAMERA_PRESETS;

  private hostScene: THREE.Scene | null = null;
  private savedBg: THREE.Scene['background'] = null;
  private savedEnv: THREE.Scene['environment'] = null;
  private savedFog: THREE.Scene['fog'] = null;
  private savedEnvIntensity = 0.9;
  private savedVis = new Map<THREE.Object3D, boolean>();
  private savedRobotPos: { x: number; z: number; heading: number } = { x: CABIN.spawn.x, z: CABIN.spawn.z, heading: CABIN.spawn.heading };
  private lastSteps = 0;
  private camOverride: { pos: THREE.Vector3; lookAt: THREE.Vector3; fov: number } | null = null;
  private exitBtn: HTMLButtonElement | null = null;
  private readonly tmpLook = new THREE.Vector3();
  private pendingEnter = false;
  private lastZone = '';
  private hudInit = false;

  attachScene(scene: THREE.Scene): void {
    this.hostScene = scene;
    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    if (seer && !seer.oceanStar) {
      seer.oceanStar = this;
    }
    if (this.pendingEnter && !this.active) {
      this.pendingEnter = false;
      this.enter();
    }
  }

  requestEnter(): void {
    if (this.hostScene) this.enter();
    else this.pendingEnter = true;
  }

  enter(): boolean {
    if (this.active) return true;
    const scene = this.hostScene;
    if (!scene) {
      this.pendingEnter = true;
      return false;
    }

    // Dismiss start overlay so main.ts `started` becomes true (enables WASD + touch controls)
    const startEl = document.getElementById('start');
    const goEl = document.getElementById('go');
    if (startEl && !startEl.classList.contains('hidden') && goEl) {
      goEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    }
    document.getElementById('targets')?.classList.add('hidden');
    document.getElementById('archive')?.classList.add('hidden');

    if (!this.world) this.world = buildOceanStarWorld();
    if (!this.built) this.built = buildOceanStarScene(this.world);
    if (!this.walker) this.walker = new OceanStarWalker(this.world.spawn);
    else this.walker.reset(this.world.spawn, this.world.spawn.heading);
    this.lastSteps = this.walker.steps;

    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    if (seer?.robot) {
      this.savedRobotPos = { x: seer.robot.x, z: seer.robot.z, heading: seer.robot.heading };
    }
    if (seer?.cam) {
      // Face -Z directly down the ref4 sunlit clearing
      seer.cam.yaw = 0.0;
      seer.cam.pitch = 0.22;
      seer.cam.zoom = 1.0;
    }

    this.savedBg = scene.background;
    this.savedEnv = scene.environment;
    this.savedFog = scene.fog;
    this.savedEnvIntensity = scene.environmentIntensity;
    this.savedVis.clear();

    const robotGrp = seer?.robotView?.group;
    for (const child of scene.children) {
      if (child === this.built.group) continue;
      this.savedVis.set(child, child.visible);
      if (child !== robotGrp && !(child as THREE.Camera).isCamera) {
        child.visible = false;
      }
    }
    if (robotGrp) robotGrp.visible = true;
    if (!this.built.group.parent) scene.add(this.built.group);
    this.built.group.visible = true;

    scene.background = new THREE.Color(0x98cefa);
    scene.environment = null;
    scene.fog = new THREE.FogExp2(0xc4dfff, 0.0042);
    scene.environmentIntensity = 0;

    this.active = true;
    this.camOverride = null;
    this.hudInit = false;
    this.lastZone = '';
    this.ensureExitButton(true);
    this.updateHud();
    return true;
  }

  exit(): void {
    if (!this.active) return;
    const scene = this.hostScene;
    if (scene) {
      if (this.built) this.built.group.visible = false;
      for (const [child, vis] of this.savedVis) child.visible = vis;
      scene.background = this.savedBg;
      scene.environment = this.savedEnv;
      scene.fog = this.savedFog;
      scene.environmentIntensity = this.savedEnvIntensity;
    }
    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    if (seer?.robot) {
      seer.robot.x = this.savedRobotPos.x;
      seer.robot.z = this.savedRobotPos.z;
      seer.robot.heading = this.savedRobotPos.heading;
      seer.robot.vx = 0;
      seer.robot.vz = 0;
    }
    this.active = false;
    this.camOverride = null;
    this.ensureExitButton(false);
    const placeEl = document.getElementById('place');
    if (placeEl) placeEl.textContent = '瞭望舱 I';
  }

  setCamera(pos: [number, number, number], lookAt: [number, number, number], fov = 56): void {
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
  }

  private ensureExitButton(show: boolean): void {
    if (!show) {
      if (this.exitBtn) this.exitBtn.style.display = 'none';
      return;
    }
    if (!this.exitBtn) {
      const btn = document.createElement('button');
      btn.id = 'oceanStarExit';
      btn.className = 'btn';
      btn.textContent = '返回瞭望舱';
      btn.style.cssText =
        'right: calc(68px + var(--sr)); top: calc(12px + var(--st)); min-width: 48px; height: 48px; padding: 0 12px; font-size: 13px; z-index: 12;';
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.exit();
      });
      document.getElementById('hud')?.appendChild(btn);
      this.exitBtn = btn;
    }
    this.exitBtn.style.display = 'flex';
  }

  private updateHud(): void {
    if (!this.walker) return;
    if (!this.hudInit) {
      this.hudInit = true;
      const placeEl = document.getElementById('place');
      if (placeEl) placeEl.textContent = OCEAN_STAR.title;
      document.getElementById('act')?.classList.add('hidden');
      document.getElementById('tip')?.classList.add('hidden');
    }
    const zLbl = zoneLabel(this.walker.zone);
    if (zLbl !== this.lastZone) {
      this.lastZone = zLbl;
      const goalEl = document.getElementById('goal');
      if (goalEl) goalEl.textContent = zLbl;
    }
  }

  update(time: number, dt: number, camObj: THREE.Camera, scene: THREE.Object3D | null): void {
    const camera = camObj as THREE.PerspectiveCamera;
    if (scene && (scene as THREE.Scene).isScene && !this.hostScene) {
      this.attachScene(scene as THREE.Scene);
    }
    if (!this.active || !this.world || !this.built || !this.walker) return;

    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    if (seer?.robot) {
      seer.robot.x = CABIN.spawn.x;
      seer.robot.z = CABIN.spawn.z;
      seer.robot.vx = 0;
      seer.robot.vz = 0;
      seer.robot.walkPhase = 0;
    }

    const ctrl = seer?.controls;
    const camState = seer?.cam ?? { yaw: 0, pitch: 0.22, zoom: 1 };
    this.walker.update(
      dt,
      {
        moveX: ctrl?.moveX ?? 0,
        moveY: ctrl?.moveY ?? 0,
        run: Boolean(ctrl?.run),
        camYaw: camState.yaw,
      },
      this.world,
    );

    if (this.walker.steps !== this.lastSteps) {
      this.lastSteps = this.walker.steps;
      seer?.sfx?.play('footstep');
    }

    if (seer?.robotView) {
      seer.robotView.group.visible = !this.camOverride;
      seer.robotView.group.position.set(this.walker.x, this.walker.y, this.walker.z);
      seer.robotView.group.rotation.y = this.walker.heading;
      seer.robotView.setHover(false);
      seer.robotView.animate(this.walker.walkPhase, this.walker.speed, time, dt);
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
      const pitch = clamp(camState.pitch, 0.12, 0.95);
      const cp = Math.cos(pitch);
      const ox = Math.sin(camState.yaw) * cp * dist;
      const oy = Math.sin(pitch) * dist + 1.45;
      const oz = Math.cos(camState.yaw) * cp * dist;
      camera.position.set(this.walker.x + ox, this.walker.y + oy, this.walker.z + oz);
      // Look slightly forward past the robot so the full ref4 coastal vista frames cleanly
      const fwdX = -Math.sin(camState.yaw) * 3.5;
      const fwdZ = -Math.cos(camState.yaw) * 3.5;
      this.tmpLook.set(this.walker.x + fwdX, this.walker.y + 1.55, this.walker.z + fwdZ);
      camera.lookAt(this.tmpLook);
      wantFov = portrait ? 72 : 58;
    }

    if (camera.near !== wantNear || camera.far !== wantFar || Math.abs(camera.fov - wantFov) > 0.01) {
      camera.near = wantNear;
      camera.far = wantFar;
      camera.fov = wantFov;
      camera.updateProjectionMatrix();
    }

    this.built.update(time, camera.position);
    this.updateHud();
  }

  verifyRuntime(): OceanStarRuntimeReport {
    if (!this.world || !this.built) {
      throw new Error('OceanStar must be entered before verifyRuntime()');
    }
    const anchors: Record<string, number> = {};
    for (const name of REQUIRED_ANCHORS) {
      let count = 0;
      this.built.group.traverse((o) => {
        if (o.name === name) count++;
      });
      anchors[name] = count;
    }
    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    const info = seer?.info?.();
    return {
      anchors,
      walkability: analyzeOceanStarWalkability(this.world, 0.5),
      renderInfo: info ? { calls: info.calls, triangles: info.triangles } : null,
    };
  }
}

export const oceanStarController = new OceanStarController();
