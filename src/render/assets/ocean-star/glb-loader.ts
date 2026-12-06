// Compressed Tripo GLB catalog, single-fetch cache, REF1 cel-shaded material
// calibrator, and safe procedural-fallback tracker for Ocean Star.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import type { OceanStarMaterials } from './materials.ts';

export type OceanStarGlbId =
  | 'rock-pitted-a'
  | 'stone-emblem'
  | 'coral-orange'
  | 'plateau-a'
  | 'stairs'
  | 'cave-glow'
  | 'blob-green'
  | 'starfish'
  | 'arch-large'
  | 'arch-small'
  | 'gate-ruin'
  | 'plateau-round'
  | 'cave-crystal'
  | 'rock-pitted-b'
  | 'coral-pink'
  | 'coral-purple'
  | 'coral-blue'
  | 'seaweed-green'
  | 'crystal'
  | 'mushroom-pink';

export interface GlbCalibration {
  /** Base rotation around Y to align Tripo's preview front to +Z */
  baseRotY: number;
  /** RGB tint multiplier applied after saturation boost */
  tint: number;
  /** Saturation multiplier (>1 deepens pale Tripo textures toward REF1 palette) */
  satBoost: number;
  /** Brightness / exposure multiplier */
  brightness: number;
  /** Optional shadow-floor lift to eliminate dark baked AO edges on bright toon props */
  albedoFloor?: number;
  /** Optional cool-stone recolor target (e.g. turning blue-grey plateau-a into warm sandstone) */
  recolorCoolTo?: number;
  recolorCoolStrength?: number;
  /** Optional hue-targeted self-emissive glow (e.g. cyan runes, pink cave glow) */
  glowKind?: 'none' | 'cyan' | 'pink' | 'warm';
  glowStrength?: number;
  /** Stylized Fresnel rim light color & strength */
  rimColor: number;
  rimStrength: number;
  /** Normal map scale (softened for clean toon blocks) */
  normalScale?: number;
  /** Subtle breeze sway amplitude for flora/corals */
  sway?: number;
  doubleSided?: boolean;
}

export interface OceanStarGlbSpec {
  id: OceanStarGlbId;
  file: string;
  stage: 'hero' | 'deferred';
  calibration: GlbCalibration;
}

/** All 20 compressed Tripo assets (hero stage loads first for fast first-screen, deferred follows). */
export const OCEAN_STAR_GLB_CATALOG: readonly OceanStarGlbSpec[] = [
  // ── STAGE 1: HERO / FIRST-SCREEN ESSENTIAL (REF1 core anchors) ──
  {
    id: 'rock-pitted-a',
    file: 'rock-pitted-a.glb',
    stage: 'hero',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xd0e2ff,
      satBoost: 1.24,
      brightness: 1.0,
      rimColor: 0x9cd8ff,
      rimStrength: 0.22,
      normalScale: 0.4,
    },
  },
  {
    id: 'stone-emblem',
    file: 'stone-emblem.glb',
    stage: 'hero',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0x92a4c8,
      satBoost: 1.45,
      brightness: 0.8,
      glowKind: 'cyan',
      glowStrength: 0.65,
      rimColor: 0x9cf0ff,
      rimStrength: 0.2,
      normalScale: 0.48,
    },
  },
  {
    id: 'coral-orange',
    file: 'coral-orange.glb',
    stage: 'hero',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xf2aa64,
      satBoost: 1.18,
      brightness: 0.96,
      rimColor: 0xffd898,
      rimStrength: 0.24,
      normalScale: 0.36,
      sway: 0.015,
    },
  },
  {
    id: 'plateau-a',
    file: 'plateau-a.glb',
    stage: 'hero',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xffeec4,
      satBoost: 1.18,
      brightness: 1.05,
      recolorCoolTo: 0xf5de9f,
      recolorCoolStrength: 0.9,
      rimColor: 0xfff4d4,
      rimStrength: 0.18,
      normalScale: 0.34,
    },
  },
  {
    id: 'stairs',
    file: 'stairs.glb',
    stage: 'hero',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xfff2cc,
      satBoost: 1.18,
      brightness: 1.04,
      recolorCoolTo: 0xf0d898,
      recolorCoolStrength: 0.65,
      rimColor: 0xfff2d2,
      rimStrength: 0.18,
      normalScale: 0.34,
    },
  },
  {
    id: 'cave-glow',
    file: 'cave-glow.glb',
    stage: 'hero',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xd2def4,
      satBoost: 1.18,
      brightness: 1.0,
      glowKind: 'pink',
      glowStrength: 0.95,
      rimColor: 0xdceaff,
      rimStrength: 0.22,
      normalScale: 0.38,
    },
  },
  {
    id: 'blob-green',
    file: 'blob-green.glb',
    stage: 'hero',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xb8f08c,
      satBoost: 1.24,
      brightness: 1.06,
      albedoFloor: 0.36,
      rimColor: 0xdcff9e,
      rimStrength: 0.28,
      normalScale: 0.24,
    },
  },
  {
    id: 'starfish',
    file: 'starfish.glb',
    stage: 'hero',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xf8a662,
      satBoost: 1.18,
      brightness: 1.0,
      rimColor: 0xffd09c,
      rimStrength: 0.24,
      normalScale: 0.28,
    },
  },

  // ── STAGE 2: DEFERRED / ON-DEMAND (REF2/REF3/REF4 depth & repeating props) ──
  {
    id: 'arch-large',
    file: 'arch-large.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0x8cb8ff,
      satBoost: 1.34,
      brightness: 0.98,
      rimColor: 0x9ed6ff,
      rimStrength: 0.26,
      normalScale: 0.4,
    },
  },
  {
    id: 'arch-small',
    file: 'arch-small.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0x9cb8f8,
      satBoost: 1.32,
      brightness: 1.0,
      rimColor: 0xb8d8ff,
      rimStrength: 0.24,
      normalScale: 0.38,
    },
  },
  {
    id: 'gate-ruin',
    file: 'gate-ruin.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0x9eb8f2,
      satBoost: 1.32,
      brightness: 1.0,
      glowKind: 'cyan',
      glowStrength: 0.75,
      rimColor: 0x88f4ff,
      rimStrength: 0.28,
      normalScale: 0.4,
    },
  },
  {
    id: 'plateau-round',
    file: 'plateau-round.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xa6c4ff,
      satBoost: 1.3,
      brightness: 1.02,
      glowKind: 'cyan',
      glowStrength: 0.55,
      rimColor: 0xbef2ff,
      rimStrength: 0.24,
      normalScale: 0.38,
    },
  },
  {
    id: 'cave-crystal',
    file: 'cave-crystal.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xb4ccf8,
      satBoost: 1.32,
      brightness: 1.02,
      glowKind: 'cyan',
      glowStrength: 0.7,
      rimColor: 0x9ceaff,
      rimStrength: 0.25,
      normalScale: 0.4,
    },
  },
  {
    id: 'rock-pitted-b',
    file: 'rock-pitted-b.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xc2d8ff,
      satBoost: 1.22,
      brightness: 1.0,
      rimColor: 0xb2d8ff,
      rimStrength: 0.22,
      normalScale: 0.4,
    },
  },
  {
    id: 'coral-pink',
    file: 'coral-pink.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xffb8dc,
      satBoost: 1.16,
      brightness: 1.02,
      rimColor: 0xffd6e8,
      rimStrength: 0.26,
      normalScale: 0.34,
      sway: 0.02,
    },
  },
  {
    id: 'coral-purple',
    file: 'coral-purple.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xdfa8f5,
      satBoost: 1.18,
      brightness: 1.02,
      rimColor: 0xf4ccff,
      rimStrength: 0.26,
      normalScale: 0.32,
      sway: 0.02,
    },
  },
  {
    id: 'coral-blue',
    file: 'coral-blue.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0x8ce8ff,
      satBoost: 1.25,
      brightness: 1.04,
      glowKind: 'cyan',
      glowStrength: 0.45,
      rimColor: 0xaef6ff,
      rimStrength: 0.28,
      normalScale: 0.32,
      sway: 0.02,
      doubleSided: true,
    },
  },
  {
    id: 'seaweed-green',
    file: 'seaweed-green.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0x62d8b4,
      satBoost: 1.18,
      brightness: 0.98,
      rimColor: 0xa8f8dc,
      rimStrength: 0.22,
      normalScale: 0.28,
      sway: 0.032,
      doubleSided: true,
    },
  },
  {
    id: 'crystal',
    file: 'crystal.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xa8f4ff,
      satBoost: 1.26,
      brightness: 1.06,
      glowKind: 'cyan',
      glowStrength: 1.05,
      rimColor: 0xd0ffff,
      rimStrength: 0.32,
      normalScale: 0.3,
    },
  },
  {
    id: 'mushroom-pink',
    file: 'mushroom-pink.glb',
    stage: 'deferred',
    calibration: {
      baseRotY: -Math.PI / 2,
      tint: 0xe6b4f6,
      satBoost: 1.14,
      brightness: 1.02,
      rimColor: 0xffe4f8,
      rimStrength: 0.24,
      normalScale: 0.28,
    },
  },
] as const;

export const OCEAN_STAR_GLB_COUNT = OCEAN_STAR_GLB_CATALOG.length;

export interface LoadedGlbAsset {
  id: OceanStarGlbId;
  /** Normalized single geometry: centered X/Z, base resting on y=0, height=1.0 */
  geometry: THREE.BufferGeometry;
  /** Calibrated cel-shaded material matching REF1 palette */
  material: THREE.MeshToonMaterial;
  /** Natural normalized dimensions (x = width/height, y = 1.0, z = depth/height) */
  aspect: { x: number; y: number; z: number };
  triangles: number;
}

export type GlbLoadState = 'pending' | 'loading' | 'loaded' | 'fallback';

export interface GlbLoadSummary {
  expected: number;
  loaded: number;
  fallback: number;
  pending: number;
  heroLoaded: number;
  heroExpected: number;
  heroReadyMs: number | null;
  allReadyMs: number | null;
  forceFallback: boolean;
  states: Record<OceanStarGlbId, GlbLoadState>;
  errors: Record<string, string>;
}

const SPEC_BY_ID = new Map<OceanStarGlbId, OceanStarGlbSpec>(
  OCEAN_STAR_GLB_CATALOG.map((s) => [s.id, s]),
);

let sharedLoader: GLTFLoader | null = null;
function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    const base = import.meta.env.BASE_URL;
    const draco = new DRACOLoader().setDecoderPath(`${base}draco/`);
    sharedLoader = new GLTFLoader().setDRACOLoader(draco);
  }
  return sharedLoader;
}

function createCalibratedToonMaterial(
  srcMat: THREE.Material | undefined,
  cal: GlbCalibration,
  mats: OceanStarMaterials,
): THREE.MeshToonMaterial {
  const std = srcMat as THREE.MeshStandardMaterial | undefined;
  const map = std?.map ?? null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
  }
  const normalMap = std?.normalMap ?? null;
  const nScale = cal.normalScale ?? 0.38;

  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color(0xffffff),
    map,
    normalMap,
    normalScale: new THREE.Vector2(nScale, nScale),
    gradientMap: mats.gradientMap,
    side: cal.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });

  const tintCol = new THREE.Color(cal.tint);
  const rimCol = new THREE.Color(cal.rimColor);
  const recolorTarget = new THREE.Color(cal.recolorCoolTo ?? 0xffffff);
  const recolorStr = cal.recolorCoolStrength ?? 0;
  const glowMode = cal.glowKind === 'cyan' ? 1 : cal.glowKind === 'pink' ? 2 : cal.glowKind === 'warm' ? 3 : 0;
  const glowStr = cal.glowStrength ?? 0;
  const sway = cal.sway ?? 0;

  mat.customProgramCacheKey = () =>
    `os-toon-v1-${recolorStr > 0 ? 1 : 0}-${glowMode}-${sway > 0 ? 1 : 0}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOsTint = { value: tintCol };
    shader.uniforms.uOsSat = { value: cal.satBoost };
    shader.uniforms.uOsBright = { value: cal.brightness };
    shader.uniforms.uOsFloor = { value: cal.albedoFloor ?? 0.08 };
    shader.uniforms.uOsRecolor = { value: recolorTarget };
    shader.uniforms.uOsRecolorStr = { value: recolorStr };
    shader.uniforms.uOsRimCol = { value: rimCol };
    shader.uniforms.uOsRimStr = { value: cal.rimStrength };
    shader.uniforms.uOsGlowStr = { value: glowStr };

    if (sway > 0) {
      shader.uniforms.uTime = mats.timeUniform;
      shader.uniforms.uOsSway = { value: sway };
      shader.vertexShader =
        `uniform float uTime;\nuniform float uOsSway;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float osH = clamp(position.y, 0.0, 1.2);
          float osPh = position.x * 2.4 + position.z * 2.1;
          transformed.x += sin(uTime * 1.55 + osPh) * uOsSway * osH;
          transformed.z += cos(uTime * 1.25 + osPh * 1.3) * uOsSway * 0.75 * osH;`,
        );
    }

    const glowSnippet =
      glowMode === 1
        ? `float gMask = smoothstep(0.08, 0.24, texCol.g - texCol.r) * smoothstep(0.10, 0.28, texCol.b - texCol.r) * smoothstep(0.35, 0.82, texCol.b);
           totalEmissiveRadiance += vec3(0.18, 0.96, 0.98) * gMask * uOsGlowStr;`
        : glowMode === 2
          ? `float gMask = smoothstep(0.06, 0.26, (texCol.r + texCol.b) * 0.5 - texCol.g * 0.85) * smoothstep(0.38, 0.85, max(texCol.r, texCol.b));
             totalEmissiveRadiance += vec3(1.0, 0.44, 0.82) * gMask * uOsGlowStr;`
          : glowMode === 3
            ? `float gMask = smoothstep(0.55, 0.92, texCol.r) * smoothstep(0.25, 0.72, texCol.g);
               totalEmissiveRadiance += vec3(1.0, 0.62, 0.28) * gMask * uOsGlowStr;`
            : '';

    shader.fragmentShader =
      `uniform vec3 uOsTint;
       uniform float uOsSat;
       uniform float uOsBright;
       uniform float uOsFloor;
       uniform vec3 uOsRecolor;
       uniform float uOsRecolorStr;
       uniform vec3 uOsRimCol;
       uniform float uOsRimStr;
       uniform float uOsGlowStr;
       vec3 osRawTexCol = vec3(1.0);\n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          osRawTexCol = diffuseColor.rgb;
          float osLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec3 osC = mix(vec3(osLum), diffuseColor.rgb, uOsSat);
          if (uOsRecolorStr > 0.001) {
            // Shift cool pale blue/lavender stone toward warm REF1 golden sandstone,
            // while preserving green foliage/moss accents
            float coolMask = smoothstep(-0.02, 0.14, diffuseColor.b - diffuseColor.g * 0.82) * (1.0 - smoothstep(0.05, 0.22, diffuseColor.g - diffuseColor.b));
            vec3 warmSand = uOsRecolor * (0.42 + 0.78 * osLum);
            osC = mix(osC, warmSand, coolMask * uOsRecolorStr);
          }
          diffuseColor.rgb = clamp(max(osC, vec3(uOsFloor)) * uOsTint * uOsBright, 0.08, 1.25);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec3 texCol = osRawTexCol;
            ${glowSnippet}
          }`,
        )
        .replace(
          '#include <dithering_fragment>',
          `vec3 osViewDir = normalize(vViewPosition);
          float osNdv = clamp(dot(normalize(vNormal), osViewDir), 0.0, 1.0);
          float osRim = smoothstep(0.56, 0.96, 1.0 - osNdv) * uOsRimStr;
          gl_FragColor.rgb += uOsRimCol * osRim;
          #include <dithering_fragment>`,
        );
  };

  return mat;
}

/** Extract & normalize the first mesh of a Tripo GLB: base on y=0, centered X/Z, height = 1.0. */
function normalizeTripoGlb(
  id: OceanStarGlbId,
  root: THREE.Object3D,
  cal: GlbCalibration,
  mats: OceanStarMaterials,
): LoadedGlbAsset | null {
  root.updateMatrixWorld(true);
  let targetMesh: THREE.Mesh | null = null;
  root.traverse((o) => {
    if (!targetMesh && (o as THREE.Mesh).isMesh) {
      targetMesh = o as THREE.Mesh;
    }
  });
  if (!targetMesh) return null;
  const mesh = targetMesh as THREE.Mesh;

  const geo = mesh.geometry.clone();
  geo.applyMatrix4(mesh.matrixWorld);
  if (Math.abs(cal.baseRotY) > 1e-5) {
    geo.rotateY(cal.baseRotY);
  }
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const size = box.getSize(new THREE.Vector3());
  if (!(size.y > 1e-5)) {
    geo.dispose();
    return null;
  }

  const center = box.getCenter(new THREE.Vector3());
  const invH = 1.0 / size.y;
  geo.translate(-center.x, -box.min.y, -center.z);
  geo.scale(invH, invH, invH);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const material = createCalibratedToonMaterial(srcMat, cal, mats);
  const tris = geo.index ? Math.round(geo.index.count / 3) : Math.round((geo.attributes.position?.count ?? 0) / 3);

  return {
    id,
    geometry: geo,
    material,
    aspect: { x: size.x * invH, y: 1.0, z: size.z * invH },
    triangles: tris,
  };
}

/**
 * Single-fetch asset bank for Ocean Star's 20 compressed Tripo GLBs.
 * Supports staged loading (hero -> deferred) and deterministic fallback testing.
 */
export class OceanStarGlbBank {
  private readonly cache = new Map<OceanStarGlbId, Promise<LoadedGlbAsset | null>>();
  private readonly resolved = new Map<OceanStarGlbId, LoadedGlbAsset>();
  private readonly states = new Map<OceanStarGlbId, GlbLoadState>();
  private readonly errors = new Map<string, string>();
  private startTs = 0;
  private heroReadyMs: number | null = null;
  private allReadyMs: number | null = null;
  private forceFallback = false;

  constructor() {
    for (const s of OCEAN_STAR_GLB_CATALOG) {
      this.states.set(s.id, 'pending');
    }
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('oceanStarFallback') === '1') {
        this.forceFallback = true;
      }
    }
  }

  setForceFallback(on: boolean): void {
    this.forceFallback = on;
  }

  isForceFallback(): boolean {
    return this.forceFallback;
  }

  getCached(id: OceanStarGlbId): LoadedGlbAsset | undefined {
    return this.resolved.get(id);
  }

  loadOne(id: OceanStarGlbId, mats: OceanStarMaterials, customUrl?: string): Promise<LoadedGlbAsset | null> {
    if (!customUrl) {
      const existing = this.cache.get(id);
      if (existing) return existing;
    }
    const spec = SPEC_BY_ID.get(id);
    if (!spec) return Promise.resolve(null);

    if (this.startTs === 0) this.startTs = performance.now();
    this.states.set(id, 'loading');

    const base = import.meta.env.BASE_URL;
    const url = customUrl ?? `${base}models/oceanstar/${spec.file}`;

    const promise = new Promise<LoadedGlbAsset | null>((resolve) => {
      if (this.forceFallback) {
        this.states.set(id, 'fallback');
        this.errors.set(id, 'forced procedural fallback');
        resolve(null);
        return;
      }
      getLoader().load(
        url,
        (gltf) => {
          try {
            const asset = normalizeTripoGlb(id, gltf.scene, spec.calibration, mats);
            if (!asset) {
              this.states.set(id, 'fallback');
              this.errors.set(id, 'empty mesh in GLB');
              resolve(null);
              return;
            }
            this.resolved.set(id, asset);
            this.states.set(id, 'loaded');
            resolve(asset);
          } catch (err) {
            this.states.set(id, 'fallback');
            this.errors.set(id, String(err));
            console.warn(`[ocean-star] normalize failed for ${id}, keeping procedural fallback`, err);
            resolve(null);
          }
        },
        undefined,
        (err) => {
          this.states.set(id, 'fallback');
          this.errors.set(id, String(err));
          console.warn(`[ocean-star] GLB load failed for ${id}, keeping procedural fallback`, err);
          resolve(null);
        },
      );
    });

    if (!customUrl) {
      this.cache.set(id, promise);
    }
    return promise;
  }

  async loadStage(stage: 'hero' | 'deferred', mats: OceanStarMaterials): Promise<Map<OceanStarGlbId, LoadedGlbAsset>> {
    if (this.startTs === 0) this.startTs = performance.now();
    const specs = OCEAN_STAR_GLB_CATALOG.filter((s) => s.stage === stage);
    const results = await Promise.all(specs.map((s) => this.loadOne(s.id, mats)));
    const out = new Map<OceanStarGlbId, LoadedGlbAsset>();
    for (let i = 0; i < specs.length; i++) {
      const a = results[i];
      if (a) out.set(specs[i].id, a);
    }
    const elapsed = Math.round(performance.now() - this.startTs);
    if (stage === 'hero' && this.heroReadyMs === null) {
      this.heroReadyMs = elapsed;
    }
    if (stage === 'deferred' && this.allReadyMs === null) {
      this.allReadyMs = elapsed;
    }
    return out;
  }

  getSummary(): GlbLoadSummary {
    let loaded = 0;
    let fallback = 0;
    let pending = 0;
    let heroLoaded = 0;
    let heroExpected = 0;
    const statesObj = {} as Record<OceanStarGlbId, GlbLoadState>;
    for (const s of OCEAN_STAR_GLB_CATALOG) {
      const st = this.states.get(s.id) ?? 'pending';
      statesObj[s.id] = st;
      if (s.stage === 'hero') {
        heroExpected++;
        if (st === 'loaded') heroLoaded++;
      }
      if (st === 'loaded') loaded++;
      else if (st === 'fallback') fallback++;
      else pending++;
    }
    return {
      expected: OCEAN_STAR_GLB_CATALOG.length,
      loaded,
      fallback,
      pending,
      heroLoaded,
      heroExpected,
      heroReadyMs: this.heroReadyMs,
      allReadyMs: this.allReadyMs,
      forceFallback: this.forceFallback,
      states: statesObj,
      errors: Object.fromEntries(this.errors),
    };
  }
}

export const oceanStarGlbBank = new OceanStarGlbBank();
