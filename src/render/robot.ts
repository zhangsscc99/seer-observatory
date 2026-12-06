// Seer hero robot view: loads public/models/seer-express.glb (Draco-compressed AI 3D model)
// directly with zero primitive placeholder or visible fallback.
// The group stays hidden until seer-express.glb is fully loaded and revealed with the scene.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { contactShadowTexture } from './textures.ts';

export type HeroSourceState = 'loading' | 'express' | 'error';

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
}

interface ExpressRig {
  root: THREE.Object3D;
  body: THREE.Object3D;
}

function buildExpressRig(model: THREE.Object3D): ExpressRig | null {
  let meshes = 0;
  model.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    meshes++;
    m.castShadow = true;
    m.receiveShadow = true;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map) std.map.colorSpace = THREE.SRGBColorSpace;
      if (std.isMeshStandardMaterial) {
        std.envMapIntensity = 0.95;
        std.roughness = Math.max(std.roughness ?? 0.55, 0.42);
      }
      std.needsUpdate = true;
    }
  });
  if (!meshes) return null;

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
  return { root, body };
}

export function buildRobot(): RobotView {
  const group = new THREE.Group();
  group.name = 'seer-hero';
  // Stay hidden until the full scene + hero are loaded and revealed together
  group.visible = false;

  // Ground contact shadow decal (soft cool-violet coastal AO under hero feet)
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTexture(),
    color: 0x3b3564,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96), shadowMat);
  shadow.name = 'seer-hero-contact-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.014;
  shadow.renderOrder = 2;
  group.add(shadow);

  let rig: ExpressRig | null = null;
  let src: HeroSourceState = 'loading';
  let lastError: string | null = null;
  let inFlight: Promise<'express'> | null = null;

  let lean = 0;
  let hover = false;
  let hoverK = 0;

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
    animate(phase, speed, t, dt) {
      const gait = Math.min(1, speed / 2.2);
      const run = Math.max(0, Math.min(1, (speed - 2.4) / 2));
      const a = (phase / 0.55) * Math.PI;
      hoverK += ((hover ? 1 : 0) - hoverK) * Math.min(1, dt * 4);
      shadow.scale.setScalar(1 + hoverK * 0.28);
      shadowMat.opacity = 0.52 * (1 - hoverK * 0.45);

      if (!rig) return;
      const idleK = (1 - gait) * (1 - hoverK);
      rig.body.position.y =
        Math.abs(Math.sin(a)) * 0.04 * gait * (1 - hoverK) +
        Math.sin((t * Math.PI * 2) / 1.6) * 0.01 * idleK +
        hoverK * 0.15;
      const wantLean = (((3 + run * 2) * Math.PI) / 180) * gait * (1 - hoverK);
      lean += (wantLean - lean) * Math.min(1, dt * 8);
      rig.body.rotation.x = lean;
      rig.body.rotation.z = Math.sin(a) * 0.05 * gait * (1 - hoverK);
      rig.body.rotation.y = Math.sin(t * 0.45) * 0.1 * idleK;
    },
  };
}
