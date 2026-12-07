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
import type { SwimState } from '../game/ocean-star.ts';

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

export interface RobotLimbState {
  leftLeg: number;
  rightLeg: number;
  leftArm: number;
  rightArm: number;
}

export interface RobotMotionHint {
  grounded?: boolean;
  swimState?: SwimState;
  vy?: number;
  airHeight?: number;
  hoverBobY?: number;
  landCrouch?: number;
  sprintBlend?: number;
}

export interface RobotAnimState {
  smoothSpeed: number;
  gait: number;
  run: number;
  strideOmega: number;
  walkPhaseRad: number;
  bobY: number;
  leanX: number;
  yawY: number;
  rollZ: number;
  swimming: boolean;
  swimState: SwimState;
  hoverBobY: number;
  crouch: number;
  scaleY: number;
  limbs: RobotLimbState;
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
  /** phase: metres walked (legacy param, stride integrates smoothly from speed); speed: m/s; t: seconds; dt: seconds */
  animate(phase: number, speed: number, t: number, dt: number, motion?: RobotMotionHint): void;
  /** tuck and float slightly */
  setHover(on: boolean): void;
  /** Live animation state machine snapshot for runtime telemetry & e2e assertions. */
  getAnimationState(): HeroAnimationSnapshot;
  /** Reset damped locomotion state cleanly (e.g. on teleport to spawn). */
  resetAnim(): void;
  /** Read-only snapshot of smoothed animation channels for testing & telemetry. */
  getAnimState(): RobotAnimState;
}

interface ExpressRig {
  root: THREE.Object3D;
  body: THREE.Object3D;
  /** vec4(leftLeg, rightLeg, leftArm, rightArm) in [-1, 1] for smooth vertex limb articulation */
  limbUniform: { value: THREE.Vector4 };
  timeUniform: { value: number };
  gaitUniform: { value: number };
  articulatedMaterials: number;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Frame-rate independent exponential damping factor. */
function expAlpha(dt: number, tau: number): number {
  if (dt <= 0) return 0;
  return 1 - Math.exp(-dt / Math.max(1e-4, tau));
}

/** Soft S-curve easing for limb swings (gentle turnaround dwell at stride extremes). */
function easeLimbSwing(s: number): number {
  const a = Math.abs(s);
  const eased = a * a * (3 - 2 * a);
  return Math.sign(s) * (0.65 * a + 0.35 * eased);
}

function buildExpressRig(model: THREE.Object3D): ExpressRig | null {
  const limbUniform = { value: new THREE.Vector4(0, 0, 0, 0) };
  const timeUniform = { value: 0 };
  const gaitUniform = { value: 0 };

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

  // Compute exact mesh-local <-> rig-normalized space matrices so vertex-level limb swing,
  // torso breathing, and head/antenna bob work identically regardless of GLB node rotations.
  root.updateMatrixWorld(true);
  const bodyInv = body.matrixWorld.clone().invert();

  let meshes = 0;
  let articulatedMaterials = 0;
  model.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    meshes++;
    m.castShadow = true;
    m.receiveShadow = true;

    const toRig = bodyInv.clone().multiply(m.matrixWorld);
    const fromRig = toRig.clone().invert();

    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map) std.map.colorSpace = THREE.SRGBColorSpace;
      if (std.isMeshStandardMaterial) {
        std.envMapIntensity = 0.95;
        std.roughness = Math.max(std.roughness ?? 0.55, 0.42);
      }
      if (!std.userData.__seerLimbHook) {
        std.userData.__seerLimbHook = true;
        std.onBeforeCompile = (shader) => {
          shader.uniforms.uHeroLimbs = limbUniform;
          shader.uniforms.uHeroTime = timeUniform;
          shader.uniforms.uHeroGait = gaitUniform;
          shader.uniforms.uHeroToRig = { value: toRig };
          shader.uniforms.uHeroFromRig = { value: fromRig };
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
              uniform vec4 uHeroLimbs;
              uniform float uHeroTime;
              uniform float uHeroGait;
              uniform mat4 uHeroToRig;
              uniform mat4 uHeroFromRig;`,
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              vec3 pRig = (uHeroToRig * vec4(transformed, 1.0)).xyz;
              float idleW = clamp(1.0 - uHeroGait, 0.0, 1.0);
              // 1) Alternating staggered left/right foot stride & lift
              float footBand = 1.0 - smoothstep(0.05, 0.22, pRig.y);
              float leftFootM = footBand * smoothstep(-0.02, -0.11, pRig.x);
              float rightFootM = footBand * smoothstep(0.02, 0.11, pRig.x);
              pRig.z += (leftFootM * uHeroLimbs.x + rightFootM * uHeroLimbs.y) * 0.068;
              pRig.y += (leftFootM * max(0.0, uHeroLimbs.x) + rightFootM * max(0.0, uHeroLimbs.y)) * 0.028;
              // 2) Counter-swinging side arms with staggered follow-through
              float armBand = smoothstep(0.24, 0.34, pRig.y) * (1.0 - smoothstep(0.46, 0.58, pRig.y));
              float leftArmM = armBand * smoothstep(-0.20, -0.30, pRig.x);
              float rightArmM = armBand * smoothstep(0.20, 0.30, pRig.x);
              pRig.z += (leftArmM * uHeroLimbs.z + rightArmM * uHeroLimbs.w) * 0.058;
              pRig.y += (leftArmM * abs(uHeroLimbs.z) + rightArmM * abs(uHeroLimbs.w)) * 0.012;
              // 3) Subtle idle chest breathing & antenna sway
              float torsoMask = smoothstep(0.24, 0.40, pRig.y) * smoothstep(0.74, 0.56, pRig.y);
              float breath = sin(uHeroTime * 2.4) * 0.008 * idleW;
              pRig.x *= (1.0 + breath * torsoMask);
              pRig.z *= (1.0 + breath * torsoMask);
              float antennaMask = smoothstep(0.84, 0.98, pRig.y);
              pRig.x += sin(uHeroTime * 2.8) * (0.009 * idleW + 0.014 * uHeroGait) * antennaMask;
              transformed = (uHeroFromRig * vec4(pRig, 1.0)).xyz;`,
            );
        };
        std.customProgramCacheKey = () => 'seer-express-limb-anim-v2';
        articulatedMaterials++;
      }
      std.needsUpdate = true;
    }
  });
  if (!meshes) return null;

  return { root, body, limbUniform, timeUniform, gaitUniform, articulatedMaterials };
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

  // Continuous damped locomotion & idle channels (no binary switches, no phase jumps)
  let smoothSpeed = 0;
  let gait = 0;
  let run = 0;
  let strideOmega = 0;
  let stridePhase = 0;
  let bobY = 0;
  let leanX = 0;
  let yawY = 0;
  let rollZ = 0;
  let leftLeg = 0;
  let rightLeg = 0;
  let leftArm = 0;
  let rightArm = 0;
  let swimming = false;
  let swimState: SwimState = 'ground';
  let swimK = 0;
  let swimPhase = 0;
  let lastHoverBobY = 0;
  let crouch = 0;
  let scaleY = 1;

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

  const resetAnim = (): void => {
    smoothSpeed = 0;
    gait = 0;
    run = 0;
    strideOmega = 0;
    stridePhase = 0;
    bobY = 0;
    leanX = 0;
    yawY = 0;
    rollZ = 0;
    leftLeg = 0;
    rightLeg = 0;
    leftArm = 0;
    rightArm = 0;
    swimming = false;
    swimState = 'ground';
    swimK = 0;
    swimPhase = 0;
    lastHoverBobY = 0;
    crouch = 0;
    scaleY = 1;
    walkWeight = 0;
    runWeight = 0;
    animState = 'idle';
    lastStridePhase = 0;
    hoverK = hover ? 1 : 0;
    shadowCore.position.y = 0.016;
    shadowPenumbra.position.y = 0.013;
    if (rig) {
      rig.body.position.set(0, 0, 0);
      rig.body.rotation.set(0, 0, 0);
      rig.body.scale.set(1, 1, 1);
      rig.limbUniform.value.set(0, 0, 0, 0);
      rig.gaitUniform.value = 0;
    }
  };

  return {
    group,
    ready,
    load,
    resetAnim,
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
    getAnimState(): RobotAnimState {
      return {
        smoothSpeed,
        gait,
        run,
        strideOmega,
        walkPhaseRad: stridePhase,
        bobY,
        leanX,
        yawY,
        rollZ,
        swimming,
        swimState,
        hoverBobY: lastHoverBobY,
        crouch,
        scaleY,
        limbs: { leftLeg, rightLeg, leftArm, rightArm },
      };
    },
    animate(_phase, speed, t, dt, motion) {
      const safeDt = Math.min(0.05, Math.max(0, Number.isFinite(dt) ? dt : 0));
      const rawSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
      const grounded = motion?.grounded ?? true;
      const curSwimState: SwimState = motion?.swimState ?? (grounded ? 'ground' : 'hovering');
      const vy = Number.isFinite(motion?.vy) ? (motion!.vy as number) : 0;
      const airHeight = Math.max(0, Number.isFinite(motion?.airHeight) ? (motion!.airHeight as number) : 0);
      const hoverBobY = Number.isFinite(motion?.hoverBobY) ? (motion!.hoverBobY as number) : 0;
      const landCrouch = clamp01(motion?.landCrouch ?? 0);
      const explicitSprint = motion?.sprintBlend !== undefined ? clamp01(motion.sprintBlend) : undefined;
      swimming = !grounded;
      swimState = curSwimState;
      lastHoverBobY = hoverBobY;

      // 1) Continuous speed-driven gait, run & underwater swim weights (settle <= 0.2s, never binary)
      smoothSpeed += (rawSpeed - smoothSpeed) * expAlpha(safeDt, 0.032);
      const speedNorm = clamp01(smoothSpeed / 2.15);
      const targetGait = smoothstep(0.02, 1.0, speedNorm);
      gait += (targetGait - gait) * expAlpha(safeDt, 0.028);

      const speedRun = smoothstep(0.0, 1.0, (smoothSpeed - 2.3) / 1.35);
      const targetRun = explicitSprint !== undefined ? Math.max(speedRun, explicitSprint * smoothstep(0.08, 0.4, speedNorm)) : speedRun;
      run += (targetRun - run) * expAlpha(safeDt, 0.045);

      hoverK += ((hover ? 1 : 0) - hoverK) * expAlpha(safeDt, 0.16);
      swimK += ((swimming ? 1 : 0) - swimK) * expAlpha(safeDt, 0.085);

      // Sync explicit idle / walk / run state machine telemetry with continuous damped weights
      walkWeight = gait;
      runWeight = run;
      if (run > 0.35 || smoothSpeed > 2.6) animState = 'run';
      else if (gait > 0.12 || smoothSpeed > 0.18) animState = 'walk';
      else animState = 'idle';

      // 2) Continuous stride frequency on seabed & smooth flutter-kick phase while swimming
      // At walk ~2.15 m/s -> ~6.93 rad/s; at sprint ~4.08 m/s -> ~11.75 rad/s (1.7x stride frequency!).
      const targetOmega = grounded && smoothSpeed > 0.015 ? 1.55 * gait + 2.5 * smoothSpeed : 0;
      strideOmega += (targetOmega - strideOmega) * expAlpha(safeDt, 0.04);
      const dPhase = Math.min(0.32, Math.max(0, strideOmega * safeDt));
      stridePhase += dPhase;
      lastStridePhase = stridePhase;

      const vyNorm = Math.max(-1.2, Math.min(1.2, vy / 2.1));
      if (swimK > 0.01) {
        const swimOmega = 2.6 + Math.abs(vyNorm) * 3.4 + speedNorm * 2.2 + run * 2.8;
        swimPhase += Math.min(0.28, swimOmega * safeDt);
      }

      // Ground contact shadow responds smoothly to hover, underwater altitude & seabed settle
      const activeWalk = grounded ? gait * (1 - hoverK) : 0;
      const idleK = grounded ? (1 - gait) * (1 - hoverK) : 0;

      // Gentle seabed touchdown cushion & subtle underwater buoyancy elongation
      const wantCrouch = grounded ? Math.sin(landCrouch * Math.PI) : 0;
      crouch += (wantCrouch - crouch) * expAlpha(safeDt, 0.028);
      const swimStretch = swimK * Math.max(-0.025, Math.min(0.045, vyNorm * 0.036));
      scaleY = 1 - crouch * 0.12 + swimStretch;
      const scaleXZ = 1 + crouch * 0.07 - swimStretch * 0.45;

      // 3) Smooth C-infinity vertical bob on ground + gentle underwater buoyancy bobbing while hovering
      const stepWave = 0.5 - 0.5 * Math.cos(2 * stridePhase);
      const easedLift = stepWave * stepWave * (3 - 2 * stepWave);
      const walkBobAmp = (0.024 + 0.018 * run) * activeWalk;
      const idleBreath = (0.5 + 0.5 * Math.sin(t * 2.1)) * 0.008 * idleK;
      const invScaleY = 1 / Math.max(0.01, group.scale.y || 1);
      const groundBobY = easedLift * walkBobAmp + idleBreath + hoverK * 0.15;
      const swimBobLocalY = hoverBobY * invScaleY;
      const wantBobY = groundBobY * (1 - swimK) + swimBobLocalY * swimK;
      bobY += (wantBobY - bobY) * expAlpha(safeDt, 0.042);

      // Keep dual-layer contact shadow anchored on seabed beneath hero while swimming
      shadowCore.position.y = 0.016 - airHeight * invScaleY;
      shadowPenumbra.position.y = 0.013 - airHeight * invScaleY;
      const airFade = clamp01(1 - airHeight * 0.15);
      shadowCore.scale.setScalar(1 + hoverK * 0.24 + airHeight * 0.16 + Math.max(0, bobY) * 0.72 + crouch * 0.12);
      shadowCoreMat.opacity = 0.62 * (1 - hoverK * 0.45) * airFade * (1 - Math.min(0.18, Math.max(0, bobY) * 2.2));
      shadowPenumbra.scale.setScalar(1 + hoverK * 0.36 + airHeight * 0.28 + Math.max(0, bobY) * 0.95 + crouch * 0.18);
      shadowPenumbraMat.opacity = 0.34 * (1 - hoverK * 0.35) * airFade;

      // 4) Eased body pitch, lateral hip roll & counter-yaw:
      //    - Ascending: pitches chest/nose upward (-0.28 rad) toward water surface
      //    - Descending: pitches forward-downward (+0.32 rad) into streamlined dive
      //    - Hovering: gentle upright buoyancy sway
      const walkPitchNod = Math.cos(2 * stridePhase - 0.25) * 0.012 * activeWalk;
      const groundLeanX =
        (((2.8 + run * 7.6) * Math.PI) / 180) * activeWalk +
        walkPitchNod +
        crouch * 0.11;
      const swimPitchVert = vyNorm >= 0 ? -vyNorm * 0.28 : -vyNorm * 0.32;
      const swimPitchHoriz = (0.09 * speedNorm + 0.12 * run) * (1 - Math.min(0.55, Math.abs(vyNorm) * 0.45));
      const hoverPitchSway = Math.sin(t * 1.65 - 0.6) * 0.032 * (1 - Math.min(1, Math.abs(vyNorm) * 1.6));
      const swimLeanX = Math.max(-0.34, Math.min(0.38, swimPitchVert + swimPitchHoriz + hoverPitchSway));
      const wantLeanX = groundLeanX * (1 - swimK) + swimLeanX * swimK;
      leanX += (wantLeanX - leanX) * expAlpha(safeDt, 0.072);

      const groundRollZ = easeLimbSwing(Math.sin(stridePhase)) * (0.036 + 0.022 * run) * activeWalk;
      const swimRollZ = Math.sin(swimPhase) * (0.042 + 0.024 * run + 0.018 * Math.abs(vyNorm));
      const wantRollZ = groundRollZ * (1 - swimK) + swimRollZ * swimK;
      rollZ += (wantRollZ - rollZ) * expAlpha(safeDt, 0.058);

      const walkCounterYaw = easeLimbSwing(Math.sin(stridePhase - 0.32)) * (0.052 + 0.026 * run) * activeWalk;
      const idleLookYaw = Math.sin(t * 0.52) * 0.055 * idleK;
      const swimSwayYaw = Math.sin(swimPhase * 0.5) * 0.045 * swimK;
      const wantYawY = (walkCounterYaw + idleLookYaw) * (1 - swimK) + swimSwayYaw;
      yawY += (wantYawY - yawY) * expAlpha(safeDt, 0.072);

      // 5) Staggered & individually damped limb swings (boosted on sprint; rhythmic underwater flutter-kick & strokes while swimming)
      const legAmp = (0.78 + 0.44 * run) * activeWalk;
      const armAmp = (0.68 + 0.48 * run) * activeWalk;
      const idleArmSway = Math.sin(t * 1.45) * 0.04 * idleK;

      const groundLeftLeg = easeLimbSwing(Math.sin(stridePhase)) * legAmp;
      const groundRightLeg = easeLimbSwing(Math.sin(stridePhase + Math.PI)) * legAmp;
      const groundLeftArm = easeLimbSwing(Math.sin(stridePhase + Math.PI - 0.24)) * armAmp + idleArmSway;
      const groundRightArm = easeLimbSwing(Math.sin(stridePhase - 0.24)) * armAmp - idleArmSway;

      const swimEffort = clamp01(0.32 + Math.abs(vyNorm) * 0.65 + speedNorm * 0.48 + run * 0.35);
      const swimLeftLeg = easeLimbSwing(Math.sin(swimPhase)) * 0.66 * swimEffort - vyNorm * 0.22;
      const swimRightLeg = easeLimbSwing(Math.sin(swimPhase + Math.PI)) * 0.66 * swimEffort - vyNorm * 0.22;
      const armBias = vyNorm > 0.12 ? 0.30 : vyNorm < -0.12 ? -0.26 : 0.14;
      const swimLeftArm = easeLimbSwing(Math.sin(swimPhase + Math.PI * 0.72)) * 0.60 * swimEffort + armBias;
      const swimRightArm = easeLimbSwing(Math.sin(swimPhase - Math.PI * 0.28)) * 0.60 * swimEffort + armBias;

      const wantLeftLeg = groundLeftLeg * (1 - swimK) + swimLeftLeg * swimK;
      const wantRightLeg = groundRightLeg * (1 - swimK) + swimRightLeg * swimK;
      const wantLeftArm = groundLeftArm * (1 - swimK) + swimLeftArm * swimK;
      const wantRightArm = groundRightArm * (1 - swimK) + swimRightArm * swimK;

      // Slightly staggered damping constants between legs & arms for organic follow-through
      leftLeg += (wantLeftLeg - leftLeg) * expAlpha(safeDt, 0.042);
      rightLeg += (wantRightLeg - rightLeg) * expAlpha(safeDt, 0.046);
      leftArm += (wantLeftArm - leftArm) * expAlpha(safeDt, 0.058);
      rightArm += (wantRightArm - rightArm) * expAlpha(safeDt, 0.062);

      if (!rig) return;
      rig.body.position.y = bobY;
      rig.body.rotation.x = leanX;
      rig.body.rotation.z = rollZ;
      rig.body.rotation.y = yawY;
      rig.body.scale.set(scaleXZ, scaleY, scaleXZ);
      rig.limbUniform.value.set(leftLeg, rightLeg, leftArm, rightArm);
      rig.timeUniform.value = t;
      rig.gaitUniform.value = Math.max(activeWalk, swimK * 0.85);
    },
  };
}
