// Compressed Tripo GLB catalog, single-fetch cache, Draco + Meshopt + KTX2Loader pipeline,
// and Genshin-style anime cel-shaded material calibrator calibrated to REF1 + §5.
// Zero procedural fallback: every GLB must succeed before the scene is revealed (§0).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MATERIAL_CLASS_PRESETS, type MaterialClassId, type OceanStarMaterials } from './materials.ts';
import {
  clampRgbHexSaturation,
  MATERIAL_SATURATION_CAPS,
  OCEAN_STAR_COLOR_SPEC,
  type MaterialColorCategory,
} from '../../../game/ocean-star.ts';
import {
  bindUnderwaterHeightFogUniforms,
  buildUnderwaterHeightFogGlsl,
  OS_SAT_CLAMP_GLSL,
  UNDERWATER_HEIGHT_FOG_UNIFORM_DECL,
} from './fogRig.ts';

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
  /** Material color category enforcing A40 per-category saturation ceiling */
  category: MaterialColorCategory;
  /** Base rotation around Y to align Tripo's preview front to +Z */
  baseRotY: number;
  /** RGB tint multiplier applied after saturation adjustment */
  tint: number;
  /** Saturation multiplier (<1 calms neon candy tones; calibrated to REF1) */
  satBoost: number;
  /** Brightness / exposure multiplier */
  brightness: number;
  /** Shadow floor lift for bright soft toon props */
  albedoFloor?: number;
  /** Optional cool-stone recolor target (e.g. blue-grey plateau-a -> warm sandstone) */
  recolorCoolTo?: number;
  recolorCoolStrength?: number;
  /** Optional hue-targeted color replacement mode for REF1 fidelity */
  colorMode?: 'none' | 'burnt-orange' | 'rose-pink' | 'cool-cave' | 'blob-spots' | 'pitted-cerulean' | 'emblem-lilac';
  /** Optional hue-targeted self-emissive glow (e.g. cyan runes, pink cave glow) */
  glowKind?: 'none' | 'cyan' | 'pink' | 'warm';
  glowStrength?: number;
  /** Stylized Fresnel rim light color & strength */
  rimColor: number;
  rimStrength: number;
  /** Cool purple cel-shadow strength */
  coolShadowStrength?: number;
  /** Soft stylized specular strength */
  specStrength?: number;
  /** Optional upward-facing underwater caustic projection strength (REF5/REF6) */
  causticStrength?: number;
  /** Normal map scale (softened for clean anime cel planes) */
  normalScale?: number;
  /** Triplanar rock strata normal, crevice AO, edge-wear & roughness detail strength (0 = non-rock) */
  rockDetail?: number;
  /** Subtle underwater current sway amplitude for flora/corals */
  sway?: number;
  doubleSided?: boolean;
  /** A38 ③ Surface material classification preset */
  materialClass?: MaterialClassId;
}

const GLB_MATERIAL_CLASS_MAP: Record<OceanStarGlbId, MaterialClassId> = {
  'rock-pitted-a': 'rock',
  'stone-emblem': 'rock',
  'coral-orange': 'coral',
  'plateau-a': 'rock',
  stairs: 'rock',
  'cave-glow': 'rock',
  'blob-green': 'coral',
  starfish: 'coral',
  'arch-large': 'rock',
  'arch-small': 'rock',
  'gate-ruin': 'rock',
  'plateau-round': 'rock',
  'cave-crystal': 'rock',
  'rock-pitted-b': 'rock',
  'coral-pink': 'coral',
  'coral-purple': 'coral',
  'coral-blue': 'coral',
  'seaweed-green': 'seagrass',
  crystal: 'shell',
  'mushroom-pink': 'coral',
};

export interface OceanStarGlbSpec {
  id: OceanStarGlbId;
  file: string;
  stage: 'hero' | 'deferred';
  calibration: GlbCalibration;
}

/** All 20 compressed Tripo assets — loaded in parallel before revealing the scene (§0, A40 low-sat harmony). */
export const OCEAN_STAR_GLB_CATALOG: readonly OceanStarGlbSpec[] = [
  // ── CORE REF1 LANDMARKS (A40 per-category saturation caps + emissive x0.7) ──
  {
    id: 'rock-pitted-a',
    file: 'rock-pitted-a.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // Muted coastal slate-cerulean pitted cliff dome (rock cap <= 0.30, luminous REF6 tone)
      tint: 0x9cb4d2,
      satBoost: 0.58,
      brightness: 1.02,
      colorMode: 'pitted-cerulean',
      rimColor: 0xb6cad6,
      rimStrength: 0.13,
      coolShadowStrength: 0.46,
      specStrength: 0.06,
      causticStrength: 0.10,
      normalScale: 0.62,
      rockDetail: 0.86,
    },
  },
  {
    id: 'stone-emblem',
    file: 'stone-emblem.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // Matte beveled cool slate-lilac stone + calm turquoise leaf rune (emissive x0.7)
      tint: 0x9ca8bc,
      satBoost: 0.44,
      brightness: 0.84,
      colorMode: 'emblem-lilac',
      glowKind: 'cyan',
      glowStrength: 0.55 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xbacbd6,
      rimStrength: 0.09,
      coolShadowStrength: 0.44,
      specStrength: 0.04,
      causticStrength: 0.0,
      normalScale: 0.54,
      rockDetail: 0.55,
    },
  },
  {
    id: 'coral-orange',
    file: 'coral-orange.glb',
    stage: 'hero',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // Warm sunlit apricot-amber coral landmark accent (coral cap <= 0.45, luminous not dark brown!)
      tint: 0xf0be82,
      satBoost: 0.64,
      brightness: 1.05,
      colorMode: 'burnt-orange',
      rimColor: 0xf2e4cc,
      rimStrength: 0.13,
      coolShadowStrength: 0.44,
      specStrength: 0.06,
      normalScale: 0.38,
      sway: 0.016,
    },
  },
  {
    id: 'plateau-a',
    file: 'plateau-a.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // Creamy-travertine sandstone steps (rock cap <= 0.30)
      tint: 0xeee4d2,
      satBoost: 0.44,
      brightness: 1.04,
      recolorCoolTo: 0xe6d8c4,
      recolorCoolStrength: 0.94,
      rimColor: 0xeee8dc,
      rimStrength: 0.10,
      coolShadowStrength: 0.40,
      specStrength: 0.05,
      causticStrength: 0.05,
      normalScale: 0.48,
      rockDetail: 0.65,
    },
  },
  {
    id: 'stairs',
    file: 'stairs.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0xede2d0,
      satBoost: 0.46,
      brightness: 1.02,
      recolorCoolTo: 0xe4d6c2,
      recolorCoolStrength: 0.88,
      rimColor: 0xede6d8,
      rimStrength: 0.09,
      coolShadowStrength: 0.40,
      specStrength: 0.05,
      causticStrength: 0.05,
      normalScale: 0.48,
      rockDetail: 0.65,
    },
  },
  {
    id: 'cave-glow',
    file: 'cave-glow.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // Sculpted cool steel-periwinkle slate massif + restrained pink crystal glow (emissive x0.7) + deep recess dark floor (A38 ②)
      tint: 0xb2c0d8,
      satBoost: 0.50,
      brightness: 1.04,
      albedoFloor: 0.012,
      colorMode: 'cool-cave',
      glowKind: 'pink',
      glowStrength: 1.45 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xb8cad8,
      rimStrength: 0.12,
      coolShadowStrength: 0.44,
      specStrength: 0.05,
      causticStrength: 0.06,
      normalScale: 0.56,
      rockDetail: 0.72,
    },
  },
  {
    id: 'blob-green',
    file: 'blob-green.glb',
    stage: 'hero',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // Muted moss-sage coral dome with creamy-ivory spots (no neon apple-green; coral cap <= 0.45)
      tint: 0x82ab78,
      satBoost: 0.60,
      brightness: 0.96,
      albedoFloor: 0.14,
      colorMode: 'blob-spots',
      rimColor: 0xc8dac8,
      rimStrength: 0.11,
      coolShadowStrength: 0.42,
      specStrength: 0.05,
      causticStrength: 0.04,
      normalScale: 0.26,
    },
  },
  {
    id: 'starfish',
    file: 'starfish.glb',
    stage: 'hero',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // Warm dusty-apricot starfish accent on wet sand (coral cap <= 0.45)
      tint: 0xecae80,
      satBoost: 0.74,
      brightness: 1.04,
      colorMode: 'burnt-orange',
      rimColor: 0xe6d6c0,
      rimStrength: 0.10,
      coolShadowStrength: 0.34,
      specStrength: 0.05,
      normalScale: 0.28,
    },
  },

  // ── DISTANT DEPTH & REPEATING PROPS ──
  {
    id: 'arch-large',
    file: 'arch-large.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0x9aaec8,
      satBoost: 0.56,
      brightness: 0.92,
      rimColor: 0xb8c8da,
      rimStrength: 0.10,
      coolShadowStrength: 0.42,
      specStrength: 0.04,
      normalScale: 0.38,
    },
  },
  {
    id: 'arch-small',
    file: 'arch-small.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0xa0b0c8,
      satBoost: 0.56,
      brightness: 0.94,
      rimColor: 0xbdcadd,
      rimStrength: 0.10,
      coolShadowStrength: 0.40,
      specStrength: 0.04,
      normalScale: 0.36,
    },
  },
  {
    id: 'gate-ruin',
    file: 'gate-ruin.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0xa2b0c6,
      satBoost: 0.54,
      brightness: 0.94,
      glowKind: 'cyan',
      glowStrength: 0.85 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xb6cad8,
      rimStrength: 0.11,
      coolShadowStrength: 0.42,
      specStrength: 0.05,
      normalScale: 0.38,
    },
  },
  {
    id: 'plateau-round',
    file: 'plateau-round.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0xa4b4c8,
      satBoost: 0.54,
      brightness: 0.94,
      glowKind: 'cyan',
      glowStrength: 0.5 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xbed0dc,
      rimStrength: 0.10,
      coolShadowStrength: 0.38,
      specStrength: 0.04,
      normalScale: 0.36,
    },
  },
  {
    id: 'cave-crystal',
    file: 'cave-crystal.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0xaab4c8,
      satBoost: 0.52,
      brightness: 0.94,
      glowKind: 'cyan',
      glowStrength: 0.72 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xb8cad8,
      rimStrength: 0.11,
      coolShadowStrength: 0.42,
      specStrength: 0.05,
      normalScale: 0.38,
    },
  },
  {
    id: 'rock-pitted-b',
    file: 'rock-pitted-b.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0x90a8c2,
      satBoost: 0.56,
      brightness: 0.92,
      rimColor: 0xb4c8d8,
      rimStrength: 0.12,
      coolShadowStrength: 0.48,
      specStrength: 0.07,
      causticStrength: 0.10,
      normalScale: 0.54,
      rockDetail: 0.72,
    },
  },
  {
    id: 'coral-pink',
    file: 'coral-pink.glb',
    stage: 'deferred',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // Dusty rose coral (eliminates fluorescent bubblegum/magenta; coral cap <= 0.45)
      tint: 0xe8aec0,
      satBoost: 0.64,
      brightness: 1.02,
      colorMode: 'rose-pink',
      rimColor: 0xe2d0d8,
      rimStrength: 0.12,
      coolShadowStrength: 0.42,
      specStrength: 0.06,
      normalScale: 0.32,
      sway: 0.024,
    },
  },
  {
    id: 'coral-purple',
    file: 'coral-purple.glb',
    stage: 'deferred',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // Muted dusty lavender coral (eliminates "毒蘑菇" neon purple; coral cap <= 0.45)
      tint: 0xc2acd0,
      satBoost: 0.52,
      brightness: 1.0,
      rimColor: 0xd2c6dc,
      rimStrength: 0.11,
      coolShadowStrength: 0.44,
      specStrength: 0.06,
      normalScale: 0.32,
      sway: 0.024,
    },
  },
  {
    id: 'coral-blue',
    file: 'coral-blue.glb',
    stage: 'deferred',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // Calm muted sea-glass blue coral (emissive x0.7, coral cap <= 0.45)
      tint: 0x8eb8c8,
      satBoost: 0.60,
      brightness: 0.96,
      glowKind: 'cyan',
      glowStrength: 0.62 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xc0d6dc,
      rimStrength: 0.13,
      coolShadowStrength: 0.38,
      specStrength: 0.08,
      normalScale: 0.32,
      sway: 0.026,
      doubleSided: true,
    },
  },
  {
    id: 'seaweed-green',
    file: 'seaweed-green.glb',
    stage: 'deferred',
    calibration: {
      category: 'seagrass',
      baseRotY: -Math.PI / 2,
      // Calm muted sea-sage kelp/seagrass swaying with current (seagrass cap <= 0.40)
      tint: 0x6ea698,
      satBoost: 0.64,
      brightness: 0.94,
      rimColor: 0xb2ccc4,
      rimStrength: 0.12,
      coolShadowStrength: 0.42,
      specStrength: 0.07,
      normalScale: 0.28,
      sway: 0.068,
      doubleSided: true,
    },
  },
  {
    id: 'crystal',
    file: 'crystal.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // Restrained pale sea-glass crystal (rock base <= 0.30, emissive x0.7, zero fluorescent halo)
      tint: 0x9ec0cc,
      satBoost: 0.52,
      brightness: 0.98,
      glowKind: 'cyan',
      glowStrength: 1.45 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xc8dce2,
      rimStrength: 0.15,
      coolShadowStrength: 0.30,
      specStrength: 0.14,
      normalScale: 0.3,
    },
  },
  {
    id: 'mushroom-pink',
    file: 'mushroom-pink.glb',
    stage: 'deferred',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // Pale muted dusty-lavender seabed mushrooms (kills toxic "毒蘑菇" neon purple!)
      tint: 0xd4c2d8,
      satBoost: 0.46,
      brightness: 1.02,
      rimColor: 0xdad0dc,
      rimStrength: 0.11,
      coolShadowStrength: 0.38,
      specStrength: 0.06,
      normalScale: 0.28,
    },
  },
] as const;

export const OCEAN_STAR_GLB_COUNT = OCEAN_STAR_GLB_CATALOG.length;

export interface LoadedGlbAsset {
  id: OceanStarGlbId;
  /** Normalized single geometry: centered X/Z, base resting on y=0, height=1.0 */
  geometry: THREE.BufferGeometry;
  /** Calibrated Genshin-style cel-shaded material matching REF1 palette */
  material: THREE.MeshToonMaterial;
  /** Natural normalized dimensions (x = width/height, y = 1.0, z = depth/height) */
  aspect: { x: number; y: number; z: number };
  triangles: number;
}

export type GlbLoadState = 'pending' | 'loading' | 'loaded' | 'error';

export interface GlbLoadSummary {
  expected: number;
  loaded: number;
  failed: number;
  pending: number;
  allReadyMs: number | null;
  states: Record<OceanStarGlbId, GlbLoadState>;
  errors: Record<string, string>;
}

const SPEC_BY_ID = new Map<OceanStarGlbId, OceanStarGlbSpec>(
  OCEAN_STAR_GLB_CATALOG.map((s) => [s.id, s]),
);

let sharedLoader: GLTFLoader | null = null;
let sharedKtx2: KTX2Loader | null = null;

/** Initialize shared GLTFLoader with Draco + Meshopt + KTX2/Basis support. */
export function initGlbLoaders(renderer?: THREE.WebGLRenderer): GLTFLoader {
  if (!sharedLoader) {
    const base = import.meta.env.BASE_URL;
    const draco = new DRACOLoader().setDecoderPath(`${base}draco/`);
    sharedKtx2 = new KTX2Loader().setTranscoderPath(`${base}basis/`);
    sharedLoader = new GLTFLoader()
      .setDRACOLoader(draco)
      .setMeshoptDecoder(MeshoptDecoder)
      .setKTX2Loader(sharedKtx2);
  }
  if (renderer && sharedKtx2) {
    sharedKtx2.detectSupport(renderer);
  }
  return sharedLoader;
}

function createCalibratedToonMaterial(
  srcMat: THREE.Material | undefined,
  cal: GlbCalibration,
  mats: OceanStarMaterials,
  assetId: OceanStarGlbId = 'rock-pitted-a',
): THREE.MeshToonMaterial {
  const matClass: MaterialClassId = cal.materialClass ?? GLB_MATERIAL_CLASS_MAP[assetId] ?? 'rock';
  const preset = MATERIAL_CLASS_PRESETS[matClass];
  const std = srcMat as THREE.MeshStandardMaterial | undefined;
  const map = std?.map ?? null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
  }
  const normalMap = std?.normalMap ?? null;
  const nScale = cal.normalScale ?? 0.36;

  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color(0xffffff),
    map,
    normalMap,
    normalScale: new THREE.Vector2(nScale, nScale),
    gradientMap: mats.gradientMap,
    side: cal.doubleSided || preset.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });

  const maxSat = MATERIAL_SATURATION_CAPS[cal.category];
  const clampedTintHex = clampRgbHexSaturation(cal.tint, maxSat);
  const clampedRimHex = clampRgbHexSaturation(cal.rimColor, Math.min(maxSat, 0.22));
  const clampedRecolorHex = clampRgbHexSaturation(cal.recolorCoolTo ?? 0xffffff, maxSat);

  mat.userData.materialClass = matClass;
  mat.userData.materialPreset = { ...preset };
  mat.userData.colorCategory = cal.category;
  mat.userData.maxSaturation = maxSat;
  mat.userData.emissiveScale = OCEAN_STAR_COLOR_SPEC.emissiveScale;
  mat.userData.calibratedTintHex = clampedTintHex;
  mat.userData.glowStrength = cal.glowStrength ?? 0;

  const tintCol = new THREE.Color(clampedTintHex);
  const rimCol = new THREE.Color(clampedRimHex);
  const recolorTarget = new THREE.Color(clampedRecolorHex);
  const recolorStr = cal.recolorCoolStrength ?? 0;
  const colorModeNum =
    cal.colorMode === 'burnt-orange'
      ? 1
      : cal.colorMode === 'rose-pink'
        ? 2
        : cal.colorMode === 'cool-cave'
          ? 3
          : cal.colorMode === 'blob-spots'
            ? 4
            : cal.colorMode === 'pitted-cerulean'
              ? 5
              : cal.colorMode === 'emblem-lilac'
                ? 6
                : 0;
  const glowMode = cal.glowKind === 'cyan' ? 1 : cal.glowKind === 'pink' ? 2 : cal.glowKind === 'warm' ? 3 : 0;
  const glowStr = cal.glowStrength ?? 0;
  const sway = cal.sway ?? 0;
  const coolStr = cal.coolShadowStrength ?? 0.42;
  const specStr = cal.specStrength !== undefined ? cal.specStrength * 0.65 + preset.specStrength * 0.35 : preset.specStrength;
  const causticStr = cal.causticStrength ?? 0;
  const rockDetail = cal.rockDetail ?? 0;

  mat.customProgramCacheKey = () =>
    `os-glb-uw-v10-${matClass}-${cal.category}-${recolorStr > 0 ? 1 : 0}-${colorModeNum}-${glowMode}-${sway > 0 ? 1 : 0}-${causticStr > 0 ? 1 : 0}-${rockDetail > 0 ? 1 : 0}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = mats.shared.uTime;
    shader.uniforms.uSunDirWorld = mats.shared.uSunDirWorld;
    shader.uniforms.uWaterSurfaceY = mats.shared.uWaterSurfaceY;
    bindUnderwaterHeightFogUniforms(shader.uniforms, mats.shared);
    shader.uniforms.uCausticMap = mats.shared.uCausticMap;
    shader.uniforms.uRockNor = mats.shared.uRockNor;
    shader.uniforms.uRockArm = mats.shared.uRockArm;
    shader.uniforms.uStoneNor = mats.shared.uStoneNor;

    shader.uniforms.uOsTint = { value: tintCol };
    shader.uniforms.uOsSat = { value: cal.satBoost };
    shader.uniforms.uOsMaxSat = { value: maxSat };
    shader.uniforms.uOsBright = { value: cal.brightness };
    shader.uniforms.uOsFloor = { value: cal.albedoFloor ?? 0.1 };
    shader.uniforms.uOsRecolor = { value: recolorTarget };
    shader.uniforms.uOsRecolorStr = { value: recolorStr };
    shader.uniforms.uOsRimCol = { value: rimCol };
    shader.uniforms.uOsRimStr = { value: cal.rimStrength * 0.65 + preset.rimStrength * 0.35 };
    shader.uniforms.uOsRimPow = { value: preset.rimPower };
    shader.uniforms.uOsMatRoughness = { value: preset.roughness };
    shader.uniforms.uOsMatMetalness = { value: preset.metalness };
    shader.uniforms.uOsSubsurfaceStr = { value: preset.subsurfaceStrength };
    shader.uniforms.uOsIridescenceStr = { value: preset.iridescenceStrength };
    shader.uniforms.uOsTranslucencyStr = { value: preset.translucencyStrength };
    shader.uniforms.uOsCreviceAo = { value: preset.creviceAoStrength };
    shader.uniforms.uOsCoolShadow = { value: coolStr };
    shader.uniforms.uOsSpecStr = { value: specStr };
    shader.uniforms.uOsGlowStr = { value: glowStr };
    shader.uniforms.uOsSway = { value: sway };
    shader.uniforms.uOsCausticStr = { value: causticStr };
    shader.uniforms.uOsRockDetail = { value: rockDetail };

    shader.vertexShader =
      `uniform float uTime;
       uniform float uOsSway;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;\n` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if (uOsSway > 0.0001) {
            float osH = clamp(position.y, 0.0, 1.3);
            float osPh = position.x * 2.1 + position.z * 1.9;
            transformed.x += (sin(uTime * 1.15 + osPh) + 0.4 * sin(uTime * 0.68 + osPh * 1.5)) * uOsSway * osH;
            transformed.z += (cos(uTime * 0.92 + osPh * 1.25) + 0.35 * cos(uTime * 0.56 + osPh * 0.85)) * uOsSway * 0.78 * osH;
          }`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 osWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            osWp = instanceMatrix * osWp;
          #endif
          osWp = modelMatrix * osWp;
          vOsWorldPos = osWp.xyz;
          vec3 osWn = objectNormal;
          #ifdef USE_INSTANCING
            osWn = mat3(instanceMatrix) * osWn;
          #endif
          vOsWorldNormal = normalize(mat3(modelMatrix) * osWn);`,
        );

    const glowSnippet =
      glowMode === 1
        ? `// Restrained turquoise-mist rune glow (emissive x0.7, low-sat, zero fluorescent blowout!)
           float cDiffG = texCol.g - texCol.r;
           float cDiffB = texCol.b - texCol.r;
           float gMask = smoothstep(0.18, 0.34, cDiffG) * smoothstep(0.20, 0.36, cDiffB) * smoothstep(0.54, 0.84, max(texCol.g, texCol.b));
           totalEmissiveRadiance += vec3(0.36, 0.72, 0.78) * gMask * uOsGlowStr;`
        : glowMode === 2
          ? `// Restrained dusty-rose crystal glow inside cave (emissive x0.7, zero neon magenta halo!)
             float gMask = smoothstep(0.22, 0.40, texCol.r - texCol.g * 0.95) * smoothstep(0.18, 0.36, texCol.b - texCol.g * 0.85) * smoothstep(0.50, 0.86, texCol.r);
             totalEmissiveRadiance += vec3(0.86, 0.58, 0.70) * gMask * uOsGlowStr;`
          : glowMode === 3
            ? `float gMask = smoothstep(0.52, 0.90, texCol.r) * smoothstep(0.24, 0.70, texCol.g);
               totalEmissiveRadiance += vec3(0.86, 0.70, 0.50) * gMask * uOsGlowStr;`
            : '';

    const colorModeSnippet =
      colorModeNum === 1
        ? `// Warm terracotta-apricot coral calibration (prevents vermilion shift under ACES, <= 0.45 cap)
           float warmMask = smoothstep(0.06, 0.26, osC.r - osC.b);
           vec3 amberTarget = vec3(osC.r * 0.94 + 0.04, mix(osC.g, osC.r * 0.68, 0.78), mix(osC.b, osC.r * 0.42, 0.48));
           osC = mix(osC, amberTarget, warmMask * 0.84);`
        : colorModeNum === 2
          ? `// Soft dusty-rose coral calibration (eliminates toxic bubblegum pink)
             float pinkMask = smoothstep(0.06, 0.28, osC.r - osC.g * 0.85);
             vec3 roseTarget = vec3(osC.r * 0.92, mix(osC.g, osC.r * 0.60, 0.46), max(osC.b, osC.r * 0.66));
             osC = mix(osC, roseTarget, pinkMask * 0.76);`
          : colorModeNum === 3
            ? `// Cool REF6 pale steel-slate-blue cave massif exterior (<= 0.30 rock cap)
               float isCrystal = smoothstep(0.26, 0.42, osRawTexCol.r - osRawTexCol.g) * smoothstep(0.20, 0.38, osRawTexCol.b - osRawTexCol.g);
               float isExteriorRock = smoothstep(0.16, 0.42, osLum) * (1.0 - isCrystal);
               vec3 coolSlate = vec3(0.76, 0.82, 0.92) * (0.50 + 0.64 * osLum);
               osC = mix(osC, coolSlate, isExteriorRock * 0.84);`
            : colorModeNum === 4
              ? `// Creamy-ivory polka spots on calm moss-sage coral dome (<= 0.45 cap)
                 float spotSignal = smoothstep(0.42, 0.58, osRawTexCol.r) * smoothstep(0.48, 0.66, osLum);
                 vec3 tintedDome = clamp(max(osC, vec3(uOsFloor)) * uOsTint * uOsBright, 0.08, 1.12);
                 vec3 creamSpot = vec3(0.94, 0.93, 0.87) * (0.86 + 0.14 * osLum);
                 diffuseColor.rgb = osClampSrgbSaturation(mix(tintedDome, creamSpot, spotSignal * 0.94), uOsMaxSat);`
              : colorModeNum === 5
                ? `// Shift deep royal-blue cliff body toward muted dusty slate-cerulean (<= 0.30 rock cap)
                   float blueRockMask = smoothstep(0.04, 0.22, osRawTexCol.b - osRawTexCol.r);
                   vec3 ceruleanShift = vec3(osC.r * 1.04 + 0.04, min(1.0, osC.g * 1.12 + 0.05), min(1.0, osC.b * 1.02 + 0.02));
                   osC = mix(osC, ceruleanShift, blueRockMask * 0.68);`
                : colorModeNum === 6
                  ? `// Keep emblem-slab stone body matte dusty slate-lilac + soft turquoise rune (no neon blowout!)
                     float isRuneLine = smoothstep(0.22, 0.38, osRawTexCol.g - osRawTexCol.r) * smoothstep(0.24, 0.40, osRawTexCol.b - osRawTexCol.r);
                     float clampedLum = min(osLum, 0.78);
                     vec3 slateStone = vec3(0.70, 0.74, 0.84) * (0.44 + 0.50 * clampedLum);
                     vec3 runeCyan = vec3(0.46, 0.76, 0.82);
                     osC = mix(slateStone, runeCyan, isRuneLine);`
                  : '';

    const finalDiffuseAssign =
      colorModeNum === 4
        ? ''
        : `diffuseColor.rgb = osClampSrgbSaturation(clamp(max(osC, vec3(uOsFloor)) * uOsTint * uOsBright, min(0.08, uOsFloor), 1.12), uOsMaxSat);`;

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform float uWaterSurfaceY;
       ${UNDERWATER_HEIGHT_FOG_UNIFORM_DECL}
       uniform sampler2D uCausticMap;
       uniform sampler2D uRockNor;
       uniform sampler2D uRockArm;
       uniform sampler2D uStoneNor;
       uniform vec3 uOsTint;
       uniform float uOsSat;
       uniform float uOsMaxSat;
       uniform float uOsBright;
       uniform float uOsFloor;
       uniform vec3 uOsRecolor;
       uniform float uOsRecolorStr;
       uniform vec3 uOsRimCol;
       uniform float uOsRimStr;
       uniform float uOsRimPow;
       uniform float uOsMatRoughness;
       uniform float uOsMatMetalness;
       uniform float uOsSubsurfaceStr;
       uniform float uOsIridescenceStr;
       uniform float uOsTranslucencyStr;
       uniform float uOsCreviceAo;
       uniform float uOsCoolShadow;
       uniform float uOsSpecStr;
       uniform float uOsGlowStr;
       uniform float uOsCausticStr;
       uniform float uOsRockDetail;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       vec3 osRawTexCol = vec3(1.0);
       ${OS_SAT_CLAMP_GLSL}
       float osHash21(vec2 p) {
         p = fract(p * vec2(123.34, 456.21));
         p += dot(p, p + 45.32);
         return fract(p.x * p.y);
       }
       vec3 glbTriColor(sampler2D tex, vec3 p, vec3 bw, float sc) {
         return texture2D(tex, p.zy * sc).rgb * bw.x
              + texture2D(tex, p.xz * sc).rgb * bw.y
              + texture2D(tex, p.xy * sc).rgb * bw.z;
       }
       vec3 glbTriNormal(sampler2D norTex, vec3 p, vec3 nW, vec3 bw, float sc, float str) {
         vec3 tx = texture2D(norTex, p.zy * sc).xyz * 2.0 - 1.0;
         vec3 ty = texture2D(norTex, p.xz * sc).xyz * 2.0 - 1.0;
         vec3 tz = texture2D(norTex, p.xy * sc).xyz * 2.0 - 1.0;
         tx.xy *= str; ty.xy *= str; tz.xy *= str;
         vec3 nx = vec3(nW.x, tx.y + nW.y, tx.x * sign(nW.x) + nW.z);
         vec3 ny = vec3(ty.x + nW.x, nW.y, ty.y * sign(nW.y) + nW.z);
         vec3 nz = vec3(tz.x * sign(nW.z) + nW.x, tz.y + nW.y, nW.z);
         return normalize(nx * bw.x + ny * bw.y + nz * bw.z);
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          osRawTexCol = diffuseColor.rgb;
          float osLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec3 osC = mix(vec3(osLum), diffuseColor.rgb, uOsSat);
          if (uOsRecolorStr > 0.001) {
            // Shift cool pale blue/lavender stone toward warm REF1 golden sandstone, preserving moss accents
            float coolMask = smoothstep(-0.02, 0.14, diffuseColor.b - diffuseColor.g * 0.82) * (1.0 - smoothstep(0.05, 0.22, diffuseColor.g - diffuseColor.b));
            vec3 warmSand = uOsRecolor * (0.48 + 0.72 * osLum);
            osC = mix(osC, warmSand, coolMask * uOsRecolorStr);
          }
          ${colorModeSnippet}
          ${finalDiffuseAssign}`,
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
          `vec3 osGeomN = gl_FrontFacing ? normalize(vOsWorldNormal) : -normalize(vOsWorldNormal);
          vec3 osN = osGeomN;
          vec3 osViewDirW = normalize(cameraPosition - vOsWorldPos);
          vec3 osSunDir = normalize(uSunDirWorld);
          float osMicroRough = uOsMatRoughness;

          // Triplanar geological rock strata, multi-scale detail normals, curvature crevice AO & weathered edge wear
          if (uOsRockDetail > 0.001) {
            // Protect glowing cyan rune / pink cave crystal pixels from rock grain over-darkening
            float isEmissivePixel =
              smoothstep(0.18, 0.34, osRawTexCol.g - osRawTexCol.r) * smoothstep(0.20, 0.36, osRawTexCol.b - osRawTexCol.r) +
              smoothstep(0.22, 0.40, osRawTexCol.r - osRawTexCol.g * 0.95) * smoothstep(0.18, 0.36, osRawTexCol.b - osRawTexCol.g * 0.85);
            float rdMask = uOsRockDetail * (1.0 - clamp(isEmissivePixel, 0.0, 1.0));
            vec3 triW = pow(abs(osGeomN), vec3(4.0));
            triW /= max(triW.x + triW.y + triW.z, 0.0001);

            vec3 nMacro = glbTriNormal(uRockNor, vOsWorldPos, osGeomN, triW, 0.42, 0.72 * rdMask);
            vec3 nFine  = glbTriNormal(uStoneNor, vOsWorldPos * 1.95 + vec3(2.1), nMacro, triW, 0.42, 0.32 * rdMask);
            float strataW = sin(vOsWorldPos.y * 2.6 + vOsWorldPos.x * 0.35 - vOsWorldPos.z * 0.28 + sin(vOsWorldPos.x * 0.75 + vOsWorldPos.z * 0.65) * 1.1);
            float strataGroove = pow(max(0.0, 1.0 - abs(strataW)), 5.0);
            osN = normalize(nFine + vec3(0.0, cos(vOsWorldPos.y * 2.6) * 0.14 * rdMask * (1.0 - abs(osGeomN.y) * 0.65), 0.0));

            vec3 arm = glbTriColor(uRockArm, vOsWorldPos, triW, 0.42);
            osMicroRough = clamp(mix(uOsMatRoughness, arm.g, rdMask * 0.45), 0.35, 0.98);

            // Multi-scale normal lighting relief
            float relMod = clamp((dot(osN, osSunDir) - dot(osGeomN, osSunDir)) * 1.35 * rdMask, -0.20, 0.22);
            gl_FragColor.rgb *= (1.0 + relMod);

            // Strata band variation & reinforced ARM crevice AO darkening (rock class preset!)
            float aoFactor = mix(1.0, clamp(arm.r * (1.0 - strataGroove * 0.26), 0.42, 1.0), rdMask * clamp(uOsCreviceAo * 1.28, 0.4, 0.95));
            float bandTint = 1.0 + strataW * 0.075 * rdMask;
            gl_FragColor.rgb *= aoFactor * bandTint;

            // Screen-space curvature edge-wear highlight on sculpted rock ridges/bevels
            float ssCurv = length(fwidth(osGeomN)) / max(length(fwidth(vOsWorldPos)), 0.008);
            float wearEdge = smoothstep(0.55, 2.35, ssCurv) * smoothstep(-0.1, 0.55, dot(osN, osSunDir));
            gl_FragColor.rgb += gl_FragColor.rgb * (0.22 * wearEdge * rdMask) + vec3(0.04, 0.06, 0.09) * wearEdge * rdMask;
          }

          float osNdl = dot(osN, osSunDir);
          float sunLit = smoothstep(-0.14, 0.34, osNdl);
          float shadowMask = 1.0 - sunLit;

          // Low-saturation cool-blue shadow shift (warm-gold key vs muted cool-blue shadow, A40; preserves deep cave recess shadows)
          float glbShLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float recessFloor = smoothstep(0.015, 0.14, glbShLuma);
          vec3 glbShDesat = mix(vec3(glbShLuma), gl_FragColor.rgb, 0.76);
          vec3 coolShadowTint = glbShDesat * vec3(0.76, 0.84, 0.96) + vec3(0.012, 0.020, 0.036) * recessFloor;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * uOsCoolShadow);

          // Hand-painted micro-brush variation
          float brush = (osHash21(floor(vOsWorldPos.xz * 8.0 + vOsWorldPos.y * 5.0)) - 0.5) * 2.0;
          gl_FragColor.rgb *= (1.0 + brush * 0.022);

          // Per-class roughness/metalness-modulated underwater specular sheen
          vec3 osHalf = normalize(osSunDir + osViewDirW);
          float specPow = mix(52.0, 9.0, clamp(osMicroRough, 0.08, 0.98));
          float specScale = mix(1.40, 0.38, clamp(osMicroRough, 0.08, 0.98));
          float osSpec = smoothstep(0.50, 0.92, pow(max(dot(osN, osHalf), 0.0), specPow)) * uOsSpecStr * specScale * sunLit;
          vec3 osSpecCol = mix(vec3(0.96, 0.91, 0.78), gl_FragColor.rgb * 1.15 + vec3(0.18), clamp(uOsMatMetalness * 1.2, 0.0, 0.75));
          gl_FragColor.rgb += osSpecCol * osSpec;

          // Restrained directional Fresnel rim light shaped by per-class uOsRimPow & uOsRimStr (tight curve prevents fluorescent halo)
          float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
          float osRim = pow(1.0 - osNdv, max(1.8, uOsRimPow)) * smoothstep(0.55, 0.95, 1.0 - osNdv) * (0.38 + 0.62 * sunLit) * uOsRimStr;
          gl_FragColor.rgb += uOsRimCol * osRim;

          // A38 ③ Coral matte subsurface scattering translucency (low-sat warm hue)
          if (uOsSubsurfaceStr > 0.001) {
            float sssWrap = clamp((osNdl + 0.55) / 1.55, 0.0, 1.0);
            float sssBack = pow(clamp(dot(osViewDirW, -osSunDir + osN * 0.46), 0.0, 1.0), 2.3);
            vec3 sssTint = gl_FragColor.rgb * vec3(1.04, 1.00, 0.92) + vec3(0.012, 0.010, 0.006);
            gl_FragColor.rgb += sssTint * (sssBack * 0.22 + sssWrap * (1.0 - osNdv) * 0.14) * uOsSubsurfaceStr;
          }

          // A38 ③ Shell low-roughness thin-film nacre iridescence (delicate pearlescent shimmer, low-sat)
          if (uOsIridescenceStr > 0.001) {
            float iriPh = (1.0 - osNdv) * 2.25 + dot(vOsWorldPos.xz, vec2(0.55, 0.42));
            vec3 rawNacre = 0.56 + 0.44 * cos(6.28318 * (iriPh + vec3(0.0, 0.33, 0.67)));
            vec3 nacreCol = mix(vec3(0.72), rawNacre, 0.42);
            float iriFres = pow(1.0 - osNdv, 1.9) * (0.45 + 0.55 * sunLit);
            gl_FragColor.rgb += nacreCol * iriFres * uOsIridescenceStr * 0.42;
          }

          // A38 ③ Seagrass double-sided backlit leaf translucency (natural muted sage-gold)
          if (uOsTranslucencyStr > 0.001) {
            float leafBack = pow(clamp(dot(osViewDirW, -osSunDir + osN * 0.34), 0.0, 1.0), 2.0);
            float backLift = gl_FrontFacing ? 0.12 : 0.34;
            vec3 leafCol = gl_FragColor.rgb * vec3(1.08, 1.20, 0.84) + vec3(0.015, 0.032, 0.014);
            gl_FragColor.rgb += leafCol * (leafBack * 0.46 + backLift * (0.35 + 0.65 * sunLit)) * uOsTranslucencyStr * 0.38;
          }

          // Organic flowing underwater caustic blotches projected onto upward-facing rock/cliff/terrace planes (REF5!)
          // Modulated physically by water-column depth (sharper & brighter near upper cliff/terrace shelves, softer near floor)
          if (uOsCausticStr > 0.001) {
            vec3 sDirG = normalize(uSunDirWorld);
            float wDepth = max(0.6, uWaterSurfaceY - vOsWorldPos.y);
            float depthAtten = clamp(exp(-max(0.0, wDepth - 6.5) * 0.082), 0.32, 1.36);
            float shallowK = clamp(1.0 - (wDepth - 5.5) / 14.0, 0.0, 1.0);
            vec2 projXZ = vOsWorldPos.xz - (sDirG.xz / max(sDirG.y, 0.35)) * vOsWorldPos.y;
            vec2 gWarp = vec2(sin(projXZ.y * 0.34 + uTime * 0.55) * 0.06, cos(projXZ.x * 0.32 - uTime * 0.48) * 0.06);
            vec2 cUv1 = projXZ * 0.13 + gWarp + vec2(uTime * 0.020, uTime * 0.014);
            vec2 cUv2 = mat2(0.75, -0.66, 0.66, 0.75) * projXZ * 0.17 - gWarp * 0.8 + vec2(-uTime * 0.016, uTime * 0.018) + vec2(0.31, 0.67);
            vec3 cs1 = texture2D(uCausticMap, cUv1).rgb;
            vec3 cs2 = texture2D(uCausticMap, cUv2).rgb;
            float pEnv = smoothstep(0.20, 0.82, cs1.g * 0.55 + cs2.g * 0.45);
            float cWeb = (smoothstep(0.16, 0.84, cs1.r * 0.54 + cs2.r * 0.50 + cs1.r * cs2.r * 0.82) * mix(0.65, 1.05, shallowK) + cs1.b * cs2.b * 0.38 * shallowK) * (0.28 + 0.72 * pEnv);
            float upMask = smoothstep(0.18, 0.74, osN.y);
            float cFade = 1.0 - smoothstep(14.0, 32.0, length(cameraPosition - vOsWorldPos));
            vec3 cTint = mix(vec3(0.68, 0.84, 0.90), vec3(0.84, 0.90, 0.92), shallowK);
            gl_FragColor.rgb += cTint * cWeb * uOsCausticStr * depthAtten * upMask * (0.30 + 0.70 * cFade) * (0.45 + 0.55 * sunLit);
          }

          // Enforce per-category saturation cap at the material layer prior to distance desaturation & fog (A40)
          gl_FragColor.rgb = osClampSrgbSaturation(gl_FragColor.rgb, uOsMaxSat);

          // Unified underwater height fog + 8%/20m distance desaturation + 3-layer pelagic scattering
          ${buildUnderwaterHeightFogGlsl({
            fogScaleExpr: '1.0',
            midStrength: 0.22,
            midClamp: 0.32,
            farStrength: 0.52,
            farClamp: 0.68,
            heightScale: 0.90,
          })}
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
  const material = createCalibratedToonMaterial(srcMat, cal, mats, id);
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
 * Zero procedural fallback: supports full parallel load, progress tracking, and retry on error.
 */
export class OceanStarGlbBank {
  private readonly resolved = new Map<OceanStarGlbId, LoadedGlbAsset>();
  private readonly states = new Map<OceanStarGlbId, GlbLoadState>();
  private readonly errors = new Map<string, string>();
  private startTs = 0;
  private allReadyMs: number | null = null;

  constructor() {
    for (const s of OCEAN_STAR_GLB_CATALOG) {
      this.states.set(s.id, 'pending');
    }
  }

  getCached(id: OceanStarGlbId): LoadedGlbAsset | undefined {
    return this.resolved.get(id);
  }

  loadOne(
    id: OceanStarGlbId,
    mats: OceanStarMaterials,
    onProgress?: (ratio: number) => void,
  ): Promise<LoadedGlbAsset> {
    const cached = this.resolved.get(id);
    if (cached) {
      onProgress?.(1);
      return Promise.resolve(cached);
    }
    const spec = SPEC_BY_ID.get(id);
    if (!spec) {
      return Promise.reject(new Error(`Unknown Ocean Star GLB id: ${id}`));
    }

    if (this.startTs === 0) this.startTs = performance.now();
    this.states.set(id, 'loading');
    this.errors.delete(id);

    const base = import.meta.env.BASE_URL;
    const url = `${base}models/oceanstar/${spec.file}`;

    return new Promise<LoadedGlbAsset>((resolve, reject) => {
      initGlbLoaders().load(
        url,
        (gltf) => {
          try {
            const asset = normalizeTripoGlb(id, gltf.scene, spec.calibration, mats);
            if (!asset) {
              const msg = `GLB ${spec.file} contains no mesh`;
              this.states.set(id, 'error');
              this.errors.set(id, msg);
              reject(new Error(msg));
              return;
            }
            this.resolved.set(id, asset);
            this.states.set(id, 'loaded');
            onProgress?.(1);
            resolve(asset);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.states.set(id, 'error');
            this.errors.set(id, msg);
            reject(new Error(`[ocean-star] normalize failed for ${id}: ${msg}`));
          }
        },
        (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            onProgress?.(Math.min(0.98, ev.loaded / ev.total));
          }
        },
        (err) => {
          const msg = err instanceof Error ? err.message : String(err);
          this.states.set(id, 'error');
          this.errors.set(id, msg);
          reject(new Error(`[ocean-star] failed to load ${spec.file}: ${msg}`));
        },
      );
    });
  }

  /** Load all 20 GLBs in parallel (retrying any previously failed ones). Resolves only if all 20 succeed. */
  async loadAll(
    mats: OceanStarMaterials,
    onProgress?: (loadedWeight: number, total: number) => void,
  ): Promise<Map<OceanStarGlbId, LoadedGlbAsset>> {
    if (this.startTs === 0) this.startTs = performance.now();
    const total = OCEAN_STAR_GLB_CATALOG.length;
    const weights = new Map<OceanStarGlbId, number>();
    for (const s of OCEAN_STAR_GLB_CATALOG) {
      weights.set(s.id, this.resolved.has(s.id) ? 1 : 0);
    }

    const emitProgress = () => {
      if (!onProgress) return;
      let sum = 0;
      for (const v of weights.values()) sum += v;
      onProgress(sum, total);
    };
    emitProgress();

    const settled = await Promise.allSettled(
      OCEAN_STAR_GLB_CATALOG.map((s) =>
        this.loadOne(s.id, mats, (r) => {
          weights.set(s.id, r);
          emitProgress();
        }),
      ),
    );

    const out = new Map<OceanStarGlbId, LoadedGlbAsset>();
    const failures: string[] = [];
    for (let i = 0; i < OCEAN_STAR_GLB_CATALOG.length; i++) {
      const id = OCEAN_STAR_GLB_CATALOG[i].id;
      const res = settled[i];
      if (res.status === 'fulfilled') {
        out.set(id, res.value);
      } else {
        failures.push(`${id}: ${res.reason instanceof Error ? res.reason.message : String(res.reason)}`);
      }
    }

    if (failures.length > 0) {
      throw new Error(`场景资源加载失败 (${failures.length}/${total}): ${failures[0]}`);
    }

    if (this.allReadyMs === null) {
      this.allReadyMs = Math.round(performance.now() - this.startTs);
    }
    return out;
  }

  getSummary(): GlbLoadSummary {
    let loaded = 0;
    let failed = 0;
    let pending = 0;
    const statesObj = {} as Record<OceanStarGlbId, GlbLoadState>;
    for (const s of OCEAN_STAR_GLB_CATALOG) {
      const st = this.states.get(s.id) ?? 'pending';
      statesObj[s.id] = st;
      if (st === 'loaded') loaded++;
      else if (st === 'error') failed++;
      else pending++;
    }
    return {
      expected: OCEAN_STAR_GLB_CATALOG.length,
      loaded,
      failed,
      pending,
      allReadyMs: this.allReadyMs,
      states: statesObj,
      errors: Object.fromEntries(this.errors),
    };
  }
}

export const oceanStarGlbBank = new OceanStarGlbBank();

let cc0ShellCache: LoadedGlbAsset | null = null;
let cc0ShellPromise: Promise<LoadedGlbAsset | null> | null = null;

/**
 * Loads the Poly Haven CC0 `lambis_shell.glb` model (`public/models/cc0/lambis_shell.glb`)
 * and normalizes it with Genshin underwater toon shading for instanced seabed seashell scatter.
 */
export function loadCc0ShellAsset(mats: OceanStarMaterials): Promise<LoadedGlbAsset | null> {
  if (cc0ShellCache) return Promise.resolve(cc0ShellCache);
  if (cc0ShellPromise) return cc0ShellPromise;

  const base = import.meta.env.BASE_URL;
  const url = `${base}models/cc0/lambis_shell.glb`;
  const shellCal: GlbCalibration = {
    category: 'sand',
    baseRotY: 0,
    materialClass: 'shell',
    tint: 0xeee2d4,
    satBoost: 0.64,
    brightness: 1.04,
    albedoFloor: 0.16,
    rimColor: 0xc8d8e0,
    rimStrength: 0.24,
    coolShadowStrength: 0.36,
    specStrength: 0.46,
    causticStrength: 0.12,
    normalScale: 0.45,
  };

  cc0ShellPromise = new Promise<LoadedGlbAsset | null>((resolve) => {
    initGlbLoaders().load(
      url,
      (gltf) => {
        try {
          const asset = normalizeTripoGlb('starfish', gltf.scene, shellCal, mats);
          if (asset) {
            cc0ShellCache = asset;
          }
          resolve(asset);
        } catch {
          cc0ShellPromise = null;
          resolve(null);
        }
      },
      undefined,
      () => {
        cc0ShellPromise = null;
        resolve(null);
      },
    );
  });

  return cc0ShellPromise;
}
