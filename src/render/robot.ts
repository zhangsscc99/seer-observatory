// Seer hero robot view: loads public/models/seer-express.glb (Draco-compressed single-mesh AI 3D model)
// directly with zero primitive placeholder or visible fallback (§0).
// Features:
//   - Minimal, zero-asset-bloat Vertex-Articulated Animation Rig (`onBeforeCompile`) + explicit
//     `idle | walk | run` animation state machine (Gap #7): articulates alternating left/right leg
//     stride & foot lift, counter-swinging arms, chest breathing, torso twist, and head/antenna bob
//     directly on `seer-express.glb` (0 extra draw calls, 0 KB model bloat, ~0.05ms vertex ALU).
//   - Soft dual-layer underwater indigo contact shadow (tight foot-sole core + outer ambient penumbra)
//     responding dynamically to stride lift & hover height (Gap #6).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { contactShadowTexture } from './textures.ts';

export type HeroSourceState = 'loading' | 'express' | 'error';
export type HeroAnimState = 'idle' | 'walk' | 'run';

export interface HeroAnimationSnapshot {
  state: HeroAnimState;
  walkWeight: number;
  runWeight: number;
  stridePhase: number;
  articulatedShader: boolean;
  clips: readonly HeroAnimState[];
  method: 'vertex-articulated-shader-rig';
}

export interface RobotView {
  group: THREE.Group;
  /** 'express' once seer-express.glb is loaded; 'loading' before load; 'error' on failure. Never 'primitive'. */
  readonly source: HeroSourceState;
  /** Last load error message if source === 'error'. */
  readonly lastError: string | null;
  /** Resolves with 'express' once seer-express.glb finishes loading. */
  readonly ready: Promise<'express'>;
  /** Starts or retries loading seer-express.glb. Rejects on failure (no visible placeholder fallback). */
  load(onProgress?: (ratio: number) => void): Promise<'express'>;
  /** phase: metres walked; speed: m/s; t: seconds */
  animate(phase: number, speed: number, t: number, dt: number): void;
  /** tuck and float slightly */
  setHover(on: boolean): void;
  /** Live animation state machine snapshot for runtime telemetry & e2e assertions. */
  getAnimationState(): HeroAnimationSnapshot;
}

interface HeroAnimUniforms {
  uHeroTime: { value: number };
  uHeroPhase: { value: number };
  uHeroWalkWeight: { value: number };
  uHeroRunWeight: { value: number };
  uHeroBoundsMin: { value: THREE.Vector3 };
  uHeroBoundsSize: { value: THREE.Vector3 };
}

interface ExpressRig {
  root: THREE.Object3D;
  body: THREE.Object3D;
  animUniforms: HeroAnimUniforms;
  articulatedMaterials: number;
}

function attachHeroVertexArticulation(
  mat: THREE.MeshStandardMaterial,
  uniforms: HeroAnimUniforms,
): void {
  mat.customProgramCacheKey = () => 'seer-express-articulated-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHeroTime = uniforms.uHeroTime;
    shader.uniforms.uHeroPhase = uniforms.uHeroPhase;
    shader.uniforms.uHeroWalkWeight = uniforms.uHeroWalkWeight;
    shader.uniforms.uHeroRunWeight = uniforms.uHeroRunWeight;
    shader.uniforms.uHeroBoundsMin = uniforms.uHeroBoundsMin;
    shader.uniforms.uHeroBoundsSize = uniforms.uHeroBoundsSize;

    shader.vertexShader =
      `uniform float uHeroTime;
       uniform float uHeroPhase;
       uniform float uHeroWalkWeight;
       uniform float uHeroRunWeight;
       uniform vec3 uHeroBoundsMin;
       uniform vec3 uHeroBoundsSize;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         {
           // Map raw mesh vertex coordinates into normalized [0..1] height & [-0.5..0.5] lateral coordinates
           vec3 hSize = max(uHeroBoundsSize, vec3(0.0001));
           float ny = clamp((position.y - uHeroBoundsMin.y) / hSize.y, 0.0, 1.0);
           float nx = (position.x - (uHeroBoundsMin.x + hSize.x * 0.5)) / hSize.x;
           float idleW = clamp(1.0 - uHeroWalkWeight, 0.0, 1.0);
           float strideAmp = (0.048 + 0.032 * uHeroRunWeight) * uHeroWalkWeight;
           float liftAmp = (0.028 + 0.022 * uHeroRunWeight) * uHeroWalkWeight;

           // 1) Alternating Left/Right Leg & Foot Stride (ny < 0.30, cleanly split along nx)
           float legMask = smoothstep(0.32, 0.14, ny);
           float footMask = smoothstep(0.20, 0.04, ny);
           float sideSign = smoothstep(-0.045, 0.045, nx) * 2.0 - 1.0;
           float legSwing = sin(uHeroPhase) * sideSign;
           float legLift = max(0.0, sin(uHeroPhase * sideSign + 1.5707963));
           transformed.z += legSwing * strideAmp * legMask * hSize.y;
           transformed.y += legLift * liftAmp * footMask * hSize.y;

           // 2) Counter-Swinging Side Arms (|nx| > 0.22, mid-torso band)
           float armMask = smoothstep(0.19, 0.33, abs(nx)) * smoothstep(0.24, 0.36, ny) * smoothstep(0.68, 0.52, ny);
           float armSwing = -sin(uHeroPhase) * sideSign * (0.044 + 0.030 * uHeroRunWeight) * uHeroWalkWeight;
           float armIdleFloat = sin(uHeroTime * 2.1 + sideSign * 0.7) * 0.010 * idleW;
           transformed.z += armSwing * armMask * hSize.y;
           transformed.y += armIdleFloat * armMask * hSize.y;

           // 3) Torso Idle Breathing & Underwater Buoyancy + Walk Counter-Twist
           float torsoMask = smoothstep(0.24, 0.40, ny) * smoothstep(0.74, 0.56, ny);
           float breath = sin(uHeroTime * 2.6) * 0.012 * idleW;
           transformed.x *= (1.0 + breath * torsoMask);
           transformed.z *= (1.0 + breath * torsoMask);
           float twist = -sin(uHeroPhase) * (0.065 + 0.035 * uHeroRunWeight) * uHeroWalkWeight * torsoMask;
           float tc = cos(twist);
           float ts = sin(twist);
           float rx = transformed.x * tc - transformed.z * ts;
           float rz = transformed.x * ts + transformed.z * tc;
           transformed.x = rx;
           transformed.z = rz;

           // 4) Head & Antenna Gentle Idle Look/Bob + Walk Stabilization
           float headMask = smoothstep(0.56, 0.74, ny);
           float antennaMask = smoothstep(0.84, 0.98, ny);
           float headNod = sin(uHeroTime * 1.9) * 0.008 * idleW + sin(uHeroPhase * 2.0) * 0.009 * uHeroWalkWeight;
           transformed.y += headNod * headMask * hSize.y;
           transformed.x += sin(uHeroTime * 3.1 + uHeroPhase * 0.5) * (0.012 * idleW + 0.022 * uHeroWalkWeight) * antennaMask * hSize.y;
         }`,
      );
  };
}

function buildExpressRig(model: THREE.Object3D): ExpressRig | null {
  // Compute exact raw mesh bounds before normalizing so the articulation shader maps [0..1] accurately
  const rawBounds = new THREE.Box3();
  let meshes = 0;
  let articulatedMaterials = 0;

  const animUniforms: HeroAnimUniforms = {
    uHeroTime: { value: 0 },
    uHeroPhase: { value: 0 },
    uHeroWalkWeight: { value: 0 },
    uHeroRunWeight: { value: 0 },
    uHeroBoundsMin: { value: new THREE.Vector3(0, 0, 0) },
    uHeroBoundsSize: { value: new THREE.Vector3(1, 1, 1) },
  };

  model.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    meshes++;
    m.geometry.computeBoundingBox();
    if (m.geometry.boundingBox) {
      rawBounds.union(m.geometry.boundingBox);
    }
    m.castShadow = true;
    m.receiveShadow = true;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map) std.map.colorSpace = THREE.SRGBColorSpace;
      if (std.isMeshStandardMaterial) {
        std.envMapIntensity = 0.95;
        std.roughness = Math.max(std.roughness ?? 0.55, 0.42);
        attachHeroVertexArticulation(std, animUniforms);
        articulatedMaterials++;
      }
      std.needsUpdate = true;
    }
  });
  if (!meshes) return null;

  if (!rawBounds.isEmpty()) {
    animUniforms.uHeroBoundsMin.value.copy(rawBounds.min);
    rawBounds.getSize(animUniforms.uHeroBoundsSize.value);
  }

  const norm = new THREE.Group();
  norm.name = 'seer-express-norm';
  norm.add(model);
  const box = new THREE.Box3().setFromObject(norm);
  const size = box.getSize(new THREE.Vector3());
  if (!(size.y > 0)) return null;
  const s = 1 / size.y;
  norm.scale.setScalar(s);
  const c = box.getCenter(new THREE.Vector3());
  norm.position.set(-c.x * s, -box.min.y * s, -c.z * s);

  const body = new THREE.Group();
  body.name = 'seer-express-body';
  body.add(norm);
  const root = new THREE.Group();
  root.name = 'seer-express-root';
  root.add(body);
  return { root, body, animUniforms, articulatedMaterials };
}

export function buildRobot(): RobotView {
  const group = new THREE.Group();
  group.name = 'seer-hero';
  // Stay hidden until the full scene + hero are loaded and revealed together
  group.visible = false;

  // Dual-layer soft underwater indigo contact shadow beneath hero feet (adapted from web3A/contactShadow.ts)
  const contactTex = contactShadowTexture();
  const shadowCoreMat = new THREE.MeshBasicMaterial({
    map: contactTex,
    color: 0x162e66,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const shadowCore = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.84), shadowCoreMat);
  shadowCore.name = 'seer-hero-contact-shadow';
  shadowCore.rotation.x = -Math.PI / 2;
  shadowCore.position.y = 0.016;
  shadowCore.renderOrder = 2;
  group.add(shadowCore);

  const shadowPenumbraMat = new THREE.MeshBasicMaterial({
    map: contactTex,
    color: 0x22468a,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shadowPenumbra = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 1.48), shadowPenumbraMat);
  shadowPenumbra.name = 'seer-hero-contact-shadow-penumbra';
  shadowPenumbra.rotation.x = -Math.PI / 2;
  shadowPenumbra.position.y = 0.013;
  shadowPenumbra.renderOrder = 1;
  group.add(shadowPenumbra);

  let rig: ExpressRig | null = null;
  let src: HeroSourceState = 'loading';
  let lastError: string | null = null;
  let inFlight: Promise<'express'> | null = null;

  let lean = 0;
  let hover = false;
  let hoverK = 0;
  let walkWeight = 0;
  let runWeight = 0;
  let animState: HeroAnimState = 'idle';
  let lastStridePhase = 0;

  let resolveReady!: (s: 'express') => void;
  const ready = new Promise<'express'>((res) => {
    resolveReady = res;
  });

  const base = import.meta.env.BASE_URL;
  const draco = new DRACOLoader().setDecoderPath(`${base}draco/`);
  const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);

  const load = (onProgress?: (ratio: number) => void): Promise<'express'> => {
    if (src === 'express' && rig) {
      onProgress?.(1);
      return Promise.resolve('express');
    }
    if (inFlight) return inFlight;

    src = 'loading';
    lastError = null;

    inFlight = new Promise<'express'>((resolve, reject) => {
      loader.load(
        `${base}models/seer-express.glb`,
        (g) => {
          inFlight = null;
          const built = buildExpressRig(g.scene);
          if (!built) {
            src = 'error';
            lastError = '主角模型 seer-express.glb 缺少有效网格';
            reject(new Error(lastError));
            return;
          }
          if (rig) group.remove(rig.root);
          rig = built;
          group.add(built.root);
          src = 'express';
          lastError = null;
          onProgress?.(1);
          resolveReady('express');
          resolve('express');
        },
        (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            onProgress?.(Math.min(0.98, ev.loaded / ev.total));
          }
        },
        (err) => {
          inFlight = null;
          src = 'error';
          lastError = `主角模型加载失败: ${err instanceof Error ? err.message : String(err)}`;
          reject(new Error(lastError));
        },
      );
    });

    return inFlight;
  };

  return {
    group,
    ready,
    load,
    get source() {
      return src;
    },
    get lastError() {
      return lastError;
    },
    setHover(on) {
      hover = on;
    },
    getAnimationState(): HeroAnimationSnapshot {
      return {
        state: animState,
        walkWeight: Number(walkWeight.toFixed(3)),
        runWeight: Number(runWeight.toFixed(3)),
        stridePhase: Number(lastStridePhase.toFixed(3)),
        articulatedShader: Boolean(rig && rig.articulatedMaterials > 0),
        clips: ['idle', 'walk', 'run'] as const,
        method: 'vertex-articulated-shader-rig',
      };
    },
    animate(phase, speed, t, dt) {
      const targetWalk = Math.min(1, speed / 1.85);
      const targetRun = Math.max(0, Math.min(1, (speed - 2.35) / 1.8));
      const blendRate = Math.min(1, Math.max(dt, 1 / 60) * 10);
      walkWeight += (targetWalk - walkWeight) * blendRate;
      runWeight += (targetRun - runWeight) * blendRate;

      if (speed > 2.8) animState = 'run';
      else if (speed > 0.18) animState = 'walk';
      else animState = 'idle';

      const strideRad = (phase / 0.55) * Math.PI;
      lastStridePhase = strideRad;
      hoverK += ((hover ? 1 : 0) - hoverK) * Math.min(1, dt * 4);

      const gait = walkWeight;
      const strideLift = Math.abs(Math.sin(strideRad)) * gait * (1 - hoverK);
      // Dynamic dual-layer contact shadow responds to foot-lift & underwater hover
      shadowCore.scale.setScalar(1 + hoverK * 0.24 + strideLift * 0.08);
      shadowCoreMat.opacity = 0.62 * (1 - hoverK * 0.45) * (1 - strideLift * 0.16);
      shadowPenumbra.scale.setScalar(1 + hoverK * 0.36 + strideLift * 0.14);
      shadowPenumbraMat.opacity = 0.34 * (1 - hoverK * 0.35);

      if (!rig) return;
      rig.animUniforms.uHeroTime.value = t;
      rig.animUniforms.uHeroPhase.value = strideRad;
      rig.animUniforms.uHeroWalkWeight.value = walkWeight * (1 - hoverK);
      rig.animUniforms.uHeroRunWeight.value = runWeight * (1 - hoverK);

      const idleK = (1 - gait) * (1 - hoverK);
      rig.body.position.y =
        strideLift * (0.044 + 0.022 * runWeight) +
        Math.sin((t * Math.PI * 2) / 1.8) * 0.012 * idleK +
        hoverK * 0.15;
      const wantLean = (((3.5 + runWeight * 3.5) * Math.PI) / 180) * gait * (1 - hoverK);
      lean += (wantLean - lean) * Math.min(1, dt * 8);
      rig.body.rotation.x = lean;
      rig.body.rotation.z = Math.sin(strideRad) * (0.048 + 0.022 * runWeight) * gait * (1 - hoverK);
      rig.body.rotation.y = Math.sin(t * 0.48) * 0.11 * idleK;
    },
  };
}
