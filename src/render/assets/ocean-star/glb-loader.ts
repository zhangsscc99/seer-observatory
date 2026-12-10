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
  /** View-dependent subsurface scattering (translucent backlight glow for corals, #04) */
  sssStrength?: number;
  sssColor?: number;
  /** Thin-film mother-of-pearl iridescence & sand-burial grounding for seashells (#04) */
  iridescenceStrength?: number;
  iridescenceIor?: number;
  iridescenceThicknessNm?: number;
  sandBurialHeight?: number;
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
      // A45: Rich REF6 coastal cerulean-periwinkle pitted cliff dome with warm crater accents (rock cap <= 0.46)
      tint: 0x7ca6e6,
      satBoost: 1.06,
      brightness: 1.18,
      colorMode: 'pitted-cerulean',
      rimColor: 0xc2def6,
      rimStrength: 0.16,
      coolShadowStrength: 0.44,
      specStrength: 0.08,
      causticStrength: 0.12,
      normalScale: 0.72,
      rockDetail: 0.90,
    },
  },
  {
    id: 'stone-emblem',
    file: 'stone-emblem.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // A45: Matte beveled cool slate-lilac stone + luminous turquoise front-only leaf rune
      tint: 0x92ace0,
      satBoost: 0.94,
      brightness: 1.02,
      colorMode: 'emblem-lilac',
      glowKind: 'cyan',
      glowStrength: 1.35 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xbcd2e0,
      rimStrength: 0.11,
      coolShadowStrength: 0.46,
      specStrength: 0.05,
      causticStrength: 0.0,
      normalScale: 0.54,
      rockDetail: 0.52,
    },
  },
  {
    id: 'coral-orange',
    file: 'coral-orange.glb',
    stage: 'hero',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // A45: Vibrant sunlit REF6 burnt-orange coral centerpiece with fleshy backlight SSS (coral cap <= 0.64)
      tint: 0xffa450,
      satBoost: 1.14,
      brightness: 1.24,
      colorMode: 'burnt-orange',
      rimColor: 0xffe8c2,
      rimStrength: 0.18,
      coolShadowStrength: 0.38,
      specStrength: 0.08,
      normalScale: 0.42,
      sway: 0.016,
      sssStrength: 0.56,
      sssColor: 0xff9a4a,
    },
  },
  {
    id: 'plateau-a',
    file: 'plateau-a.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // A45: Sunlit golden-travertine sandstone terrace blocks
      tint: 0xf8deb0,
      satBoost: 0.96,
      brightness: 1.14,
      recolorCoolTo: 0xf2d298,
      recolorCoolStrength: 0.92,
      rimColor: 0xfaeed4,
      rimStrength: 0.14,
      coolShadowStrength: 0.40,
      specStrength: 0.07,
      causticStrength: 0.09,
      normalScale: 0.64,
      rockDetail: 0.78,
    },
  },
  {
    id: 'stairs',
    file: 'stairs.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0xf8deb0,
      satBoost: 0.96,
      brightness: 1.14,
      recolorCoolTo: 0xf0d094,
      recolorCoolStrength: 0.90,
      rimColor: 0xfaecc8,
      rimStrength: 0.13,
      coolShadowStrength: 0.40,
      specStrength: 0.07,
      causticStrength: 0.09,
      normalScale: 0.64,
      rockDetail: 0.78,
    },
  },
  {
    id: 'cave-glow',
    file: 'cave-glow.glb',
    stage: 'hero',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // A45: Sculpted REF6 faceted periwinkle-slate massif (replaces washed-out flat grey slab!)
      tint: 0x94ace4,
      satBoost: 0.98,
      brightness: 1.18,
      colorMode: 'cool-cave',
      glowKind: 'pink',
      glowStrength: 1.55 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xc2daf4,
      rimStrength: 0.16,
      coolShadowStrength: 0.46,
      specStrength: 0.08,
      causticStrength: 0.09,
      normalScale: 0.68,
      rockDetail: 0.88,
    },
  },
  {
    id: 'blob-green',
    file: 'blob-green.glb',
    stage: 'hero',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // A45: Crisp fresh emerald-moss coral dome with creamy-ivory spots + backlight SSS
      tint: 0x6ec460,
      satBoost: 1.08,
      brightness: 1.06,
      albedoFloor: 0.16,
      colorMode: 'blob-spots',
      rimColor: 0xcff0c8,
      rimStrength: 0.15,
      coolShadowStrength: 0.38,
      specStrength: 0.07,
      causticStrength: 0.06,
      normalScale: 0.30,
      sssStrength: 0.40,
      sssColor: 0x98e27a,
    },
  },
  {
    id: 'starfish',
    file: 'starfish.glb',
    stage: 'hero',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // A45: Bright warm apricot starfish accent on sunlit sand
      tint: 0xff9d56,
      satBoost: 1.08,
      brightness: 1.18,
      colorMode: 'burnt-orange',
      rimColor: 0xfae0be,
      rimStrength: 0.13,
      coolShadowStrength: 0.32,
      specStrength: 0.07,
      normalScale: 0.28,
      sssStrength: 0.38,
      sssColor: 0xffa668,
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
      brightness: 0.94,
      rimColor: 0xb8c8da,
      rimStrength: 0.11,
      coolShadowStrength: 0.42,
      specStrength: 0.05,
      causticStrength: 0.08,
      normalScale: 0.52,
      rockDetail: 0.86,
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
      brightness: 0.96,
      rimColor: 0xbdcadd,
      rimStrength: 0.11,
      coolShadowStrength: 0.40,
      specStrength: 0.05,
      causticStrength: 0.08,
      normalScale: 0.50,
      rockDetail: 0.82,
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
      brightness: 0.95,
      glowKind: 'cyan',
      glowStrength: 0.85 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xb6cad8,
      rimStrength: 0.11,
      coolShadowStrength: 0.42,
      specStrength: 0.05,
      causticStrength: 0.07,
      normalScale: 0.50,
      rockDetail: 0.78,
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
      brightness: 0.95,
      glowKind: 'cyan',
      glowStrength: 0.5 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xbed0dc,
      rimStrength: 0.10,
      coolShadowStrength: 0.38,
      specStrength: 0.05,
      causticStrength: 0.08,
      normalScale: 0.48,
      rockDetail: 0.78,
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
      brightness: 0.95,
      glowKind: 'cyan',
      glowStrength: 0.72 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xb8cad8,
      rimStrength: 0.11,
      coolShadowStrength: 0.42,
      specStrength: 0.05,
      causticStrength: 0.07,
      normalScale: 0.50,
      rockDetail: 0.76,
    },
  },
  {
    id: 'rock-pitted-b',
    file: 'rock-pitted-b.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      tint: 0x769ad8,
      satBoost: 0.96,
      brightness: 1.08,
      rimColor: 0xbcd6f0,
      rimStrength: 0.14,
      coolShadowStrength: 0.44,
      specStrength: 0.08,
      causticStrength: 0.12,
      normalScale: 0.62,
      rockDetail: 0.84,
    },
  },
  {
    id: 'coral-pink',
    file: 'coral-pink.glb',
    stage: 'deferred',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // A45: Clean vibrant rose-coral with fleshy translucent backlight SSS (coral cap <= 0.64)
      tint: 0xff8ca8,
      satBoost: 0.96,
      brightness: 1.08,
      colorMode: 'rose-pink',
      rimColor: 0xffd2e0,
      rimStrength: 0.16,
      coolShadowStrength: 0.38,
      specStrength: 0.08,
      normalScale: 0.34,
      sway: 0.024,
      sssStrength: 0.34,
      sssColor: 0xff84a6,
    },
  },
  {
    id: 'coral-purple',
    file: 'coral-purple.glb',
    stage: 'deferred',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // A45: Clean vibrant lavender-orchid coral with fleshy backlight SSS
      tint: 0xc896f2,
      satBoost: 0.94,
      brightness: 1.06,
      rimColor: 0xe6d2fa,
      rimStrength: 0.15,
      coolShadowStrength: 0.40,
      specStrength: 0.08,
      normalScale: 0.34,
      sway: 0.024,
      sssStrength: 0.32,
      sssColor: 0xd896ff,
    },
  },
  {
    id: 'coral-blue',
    file: 'coral-blue.glb',
    stage: 'deferred',
    calibration: {
      category: 'coral',
      baseRotY: -Math.PI / 2,
      // A45: Luminous aquamarine sea-glass coral with turquoise SSS
      tint: 0x5cc4e4,
      satBoost: 1.04,
      brightness: 1.10,
      glowKind: 'cyan',
      glowStrength: 0.62 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xc4eaf8,
      rimStrength: 0.16,
      coolShadowStrength: 0.36,
      specStrength: 0.10,
      normalScale: 0.34,
      sway: 0.026,
      doubleSided: true,
      sssStrength: 0.50,
      sssColor: 0x6ce0f4,
    },
  },
  {
    id: 'seaweed-green',
    file: 'seaweed-green.glb',
    stage: 'deferred',
    calibration: {
      category: 'seagrass',
      baseRotY: -Math.PI / 2,
      // A45: Fresh luminous sea-emerald kelp/seagrass with translucent leaf SSS (seagrass cap <= 0.56)
      tint: 0x58ba8c,
      satBoost: 1.06,
      brightness: 1.10,
      rimColor: 0xbcead4,
      rimStrength: 0.15,
      coolShadowStrength: 0.38,
      specStrength: 0.09,
      normalScale: 0.28,
      sway: 0.068,
      doubleSided: true,
      sssStrength: 0.46,
      sssColor: 0x76dc9c,
    },
  },
  {
    id: 'crystal',
    file: 'crystal.glb',
    stage: 'deferred',
    calibration: {
      category: 'rock',
      baseRotY: -Math.PI / 2,
      // Clean sea-glass crystal (rock cap <= 0.46, emissive x0.7)
      tint: 0x8ccce0,
      satBoost: 0.84,
      brightness: 1.08,
      glowKind: 'cyan',
      glowStrength: 1.45 * OCEAN_STAR_COLOR_SPEC.emissiveScale,
      rimColor: 0xd0ebf4,
      rimStrength: 0.17,
      coolShadowStrength: 0.28,
      specStrength: 0.16,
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
      // A45: Clean pastel orchid-pink seabed mushrooms (REF6 accent!)
      tint: 0xe6a6d6,
      satBoost: 0.86,
      brightness: 1.10,
      rimColor: 0xf2dcf0,
      rimStrength: 0.13,
      coolShadowStrength: 0.34,
      specStrength: 0.07,
      normalScale: 0.28,
      sssStrength: 0.24,
      sssColor: 0xf0b2dc,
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
    map.anisotropy = 8;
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
  mat.userData.maxHorizontalSway = sway * 1.4 * 1.3;
  const coolStr = cal.coolShadowStrength ?? 0.42;
  const specStr = cal.specStrength !== undefined ? cal.specStrength * 0.65 + preset.specStrength * 0.35 : preset.specStrength;
  const causticStr = cal.causticStrength ?? 0;
  const rockDetail = cal.rockDetail ?? 0;
  const sssStr = cal.sssStrength ?? (cal.category === 'coral' ? 0.38 : 0);
  const sssHex = clampRgbHexSaturation(cal.sssColor ?? cal.tint, Math.min(maxSat, 0.45));
  const sssCol = new THREE.Color(sssHex);
  const iridStr = cal.iridescenceStrength ?? 0;
  const iridIor = cal.iridescenceIor ?? 1.38;
  const iridThicknessNm = cal.iridescenceThicknessNm ?? 380;
  const sandBurialH = cal.sandBurialHeight ?? 0;

  if (sssStr > 0) {
    mat.userData.subsurfaceScattering = {
      enabled: true,
      viewDependent: true,
      category: cal.category,
      strength: sssStr,
      colorHex: sssHex,
    };
  }
  if (iridStr > 0) {
    mat.userData.iridescence = {
      enabled: true,
      strength: iridStr,
      ior: iridIor,
      thicknessNm: iridThicknessNm,
      sandBurial: sandBurialH > 0,
    };
  }

  mat.customProgramCacheKey = () =>
    `os-glb-uw-v10-${matClass}-${cal.category}-${recolorStr > 0 ? 1 : 0}-${colorModeNum}-${glowMode}-${sway > 0 ? 1 : 0}-${causticStr > 0 ? 1 : 0}-${rockDetail > 0 ? 1 : 0}-${sssStr > 0 ? 1 : 0}-${iridStr > 0 ? 1 : 0}`;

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
    shader.uniforms.uOsSssStr = { value: sssStr };
    shader.uniforms.uOsSssCol = { value: sssCol };
    shader.uniforms.uOsIridStr = { value: iridStr };
    shader.uniforms.uOsIridIor = { value: iridIor };
    shader.uniforms.uOsIridThickness = { value: iridThicknessNm };
    shader.uniforms.uOsSandBurial = { value: sandBurialH };

    shader.vertexShader =
      `uniform float uTime;
       uniform float uOsSway;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec3 vOsLocalNormal;
       varying vec3 vOsLocalPos;
       varying float vOsLocalY;\n` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vOsLocalPos = position;
          vOsLocalY = position.y;
          vOsLocalNormal = normalize(objectNormal);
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
        ? colorModeNum === 6
          ? `// #03 Front-face-only glowing aqua-cyan carved leaf rune strokes on stone-emblem (crisp glowing leaf, zero halo wash!)
             float frontFace = smoothstep(0.28, 0.62, vOsLocalNormal.z);
             float centerOval = 1.0 - smoothstep(0.14, 0.25, length(vec2(vOsLocalPos.x * 1.15, (vOsLocalPos.y - 0.45) * 0.92)));
             float texLum = dot(texCol, vec3(0.299, 0.587, 0.114));
             float cDiffG = texCol.g - texCol.r;
             float cDiffB = texCol.b - texCol.r;
             float engraveStroke = (1.0 - smoothstep(0.28, 0.52, texLum)) * frontFace * centerOval;
             float haloSoft = smoothstep(0.16, 0.30, cDiffG) * smoothstep(0.18, 0.34, cDiffB) * 0.20 * frontFace * centerOval;
             float gMask = clamp(engraveStroke * 1.15 + haloSoft, 0.0, 1.0);
             osRuneGlowMask = gMask;
             totalEmissiveRadiance += vec3(0.16, 0.90, 0.98) * gMask * uOsGlowStr;`
          : `// Restrained turquoise-mist rune glow (emissive x0.7, low-sat, zero fluorescent blowout!)
             float cDiffG = texCol.g - texCol.r;
             float cDiffB = texCol.b - texCol.r;
             float gMask = smoothstep(0.16, 0.32, cDiffG) * smoothstep(0.18, 0.34, cDiffB) * smoothstep(0.48, 0.80, max(texCol.g, texCol.b));
             totalEmissiveRadiance += vec3(0.36, 0.76, 0.84) * gMask * uOsGlowStr;`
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
            ? `// A45: Sculpted REF6 faceted periwinkle-lavender cave massif (preserves normal facets & color depth, zero flat grey wash!)
               float isCrystal = smoothstep(0.26, 0.42, osRawTexCol.r - osRawTexCol.g) * smoothstep(0.20, 0.38, osRawTexCol.b - osRawTexCol.g);
               float isExteriorRock = smoothstep(0.14, 0.42, osLum) * (1.0 - isCrystal);
               float facetUp = smoothstep(-0.15, 0.78, vOsWorldNormal.y);
               vec3 coolSlateShadow = vec3(0.50, 0.60, 0.88) * (0.48 + 0.58 * osLum);
               vec3 coolSlateSun = vec3(0.76, 0.84, 1.02) * (0.56 + 0.54 * osLum);
               vec3 coolSlate = mix(coolSlateShadow, coolSlateSun, facetUp);
               osC = mix(osC, coolSlate, isExteriorRock * 0.58);`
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
                  ? `// #03 Emblem-slab: clean matte slate-lilac stone + luminous front-only cyan carved leaf strokes (ZERO back-face ghost!)
                     float frontMask = smoothstep(0.28, 0.62, vOsLocalNormal.z);
                     float centerOval = 1.0 - smoothstep(0.14, 0.25, length(vec2(vOsLocalPos.x * 1.15, (vOsLocalPos.y - 0.45) * 0.92)));
                     float strokeMask = (1.0 - smoothstep(0.28, 0.52, osLum)) * frontMask * centerOval;
                     float haloMask = smoothstep(0.16, 0.30, osRawTexCol.g - osRawTexCol.r) * smoothstep(0.18, 0.34, osRawTexCol.b - osRawTexCol.r) * 0.22 * frontMask * centerOval;
                     float isRuneLine = clamp(strokeMask * 1.15 + haloMask, 0.0, 1.0);
                     osRuneGlowMask = isRuneLine;
                     // Clean matte slate stone on both front & rear (eliminates rear ghosting and flat white blowout)
                     float cleanLum = mix(mix(0.42, 0.68, smoothstep(0.15, 0.85, osLum)), clamp(osLum, 0.36, 0.72), frontMask);
                     vec3 slateStone = vec3(0.64, 0.72, 0.86) * (0.44 + 0.50 * cleanLum);
                     vec3 runeCyan = vec3(0.24, 0.90, 0.98);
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
       uniform float uOsSssStr;
       uniform vec3 uOsSssCol;
       uniform float uOsIridStr;
       uniform float uOsIridIor;
       uniform float uOsIridThickness;
       uniform float uOsSandBurial;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec3 vOsLocalNormal;
       varying vec3 vOsLocalPos;
       varying float vOsLocalY;
       vec3 osRawTexCol = vec3(1.0);
       float osRuneGlowMask = 0.0;
       ${OS_SAT_CLAMP_GLSL}
       float osHash21(vec2 p) {
         p = fract(p * vec2(123.34, 456.21));
         p += dot(p, p + 45.32);
         return fract(p.x * p.y);
       }
       float osSmoothNoise(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(osHash21(i), osHash21(i + vec2(1.0, 0.0)), f.x),
           mix(osHash21(i + vec2(0.0, 1.0)), osHash21(i + vec2(1.0, 1.0)), f.x),
           f.y
         );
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

            // Strata band variation & ARM + pit cavity AO darkening + vertical sea-cliff fracture detail (#03 + diag + A38 ③ crevice AO)
            float pitDark = smoothstep(0.10, 0.36, dot(osRawTexCol, vec3(0.299, 0.587, 0.114)));
            float vertCrackG = (1.0 - abs(sin((vOsWorldPos.x * 1.15 + vOsWorldPos.z * 0.95 + sin(vOsWorldPos.y * 0.9) * 0.8) * 3.14159))) - 0.5;
            float aoFactor = mix(1.0, clamp(arm.r * (0.68 + 0.32 * pitDark) * (1.0 - strataGroove * 0.25), 0.42, 1.0), rdMask * clamp(uOsCreviceAo * 1.28, 0.4, 0.95));
            float bandTint = 1.0 + (strataW * 0.105 + vertCrackG * 0.080) * rdMask;
            gl_FragColor.rgb *= aoFactor * bandTint;

            // Smooth triplanar ARM ridge wear highlight (zero screen-space normal derivative wireframe creases! #03)
            float ridgeWear = smoothstep(0.62, 0.90, arm.r) * smoothstep(0.05, 0.65, dot(osN, osSunDir)) * smoothstep(0.15, 0.70, osN.y);
            gl_FragColor.rgb += gl_FragColor.rgb * (0.16 * ridgeWear * rdMask) + vec3(0.028, 0.038, 0.052) * ridgeWear * rdMask;
          }

          float osNdl = dot(osN, osSunDir);
          float sunLit = smoothstep(-0.14, 0.34, osNdl);
          float shadowMask = 1.0 - sunLit;

          // #09/#10 + diag: Rich cool-indigo underwater shadow shift + rock overhang strata relief + translucent deep-sea floor lift
          float glbShLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 glbShDesat = mix(vec3(glbShLuma), gl_FragColor.rgb, 0.78);
          vec3 coolShadowTint = glbShDesat * vec3(0.58, 0.70, 1.00) + vec3(0.010, 0.018, 0.042);
          if (uOsRockDetail > 0.001) {
            float shStrata = sin(vOsWorldPos.y * 2.5 + vOsWorldPos.x * 0.45 - vOsWorldPos.z * 0.38);
            float shCrease = (1.0 - abs(sin((vOsWorldPos.x * 1.35 + vOsWorldPos.z * 1.15) * 3.14159))) - 0.5;
            float shGrain = (osSmoothNoise(vOsWorldPos.xz * 2.4 + vec2(vOsWorldPos.y * 2.1, -vOsWorldPos.y * 1.5)) - 0.5) * 2.0;
            float shRelief = (shStrata * 0.16 + shCrease * 0.14 + shGrain * 0.09) * uOsRockDetail;
            coolShadowTint = (coolShadowTint + vec3(0.014, 0.020, 0.032) * uOsRockDetail) * clamp(1.0 + shRelief, 0.72, 1.32);
          }
          gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * uOsCoolShadow * (1.0 - osRuneGlowMask * 0.9));
          // Translucent deep-ocean indigo ambient lift prevents pitch-black charcoal shadows (A45 darkFrac <= 1.5%)
          gl_FragColor.rgb = max(gl_FragColor.rgb, vec3(0.014, 0.026, 0.056));

          // Smooth continuous painterly brushwork modulation (ZERO quantized 12.5cm voxel stripes! #03)
          float brush = (osSmoothNoise(vOsWorldPos.xz * 2.2 + vec2(vOsWorldPos.y * 1.6, -vOsWorldPos.y * 1.1)) - 0.5) * 2.0;
          gl_FragColor.rgb *= (1.0 + brush * 0.018);

          // Per-class roughness/metalness-modulated underwater specular sheen
          vec3 osHalf = normalize(osSunDir + osViewDirW);
          float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
          float specRough = uOsIridStr > 0.01 ? 0.22 : clamp(osMicroRough, 0.08, 0.98);
          float specPow = mix(42.0, 9.0, specRough);
          float specScale = mix(1.50, 0.38, specRough);
          float osSpec = smoothstep(0.50, 0.92, pow(max(dot(osN, osHalf), 0.0), specPow)) * uOsSpecStr * specScale * sunLit;
          vec3 osSpecCol = mix(vec3(0.94, 0.96, 0.98), gl_FragColor.rgb * 1.15 + vec3(0.18), clamp(uOsMatMetalness * 1.2, 0.0, 0.75));
          gl_FragColor.rgb += osSpecCol * osSpec;

          // #04 + A38 ③ View-dependent underwater subsurface translucency for corals (fleshy backlit coral tips & branches)
          if (uOsSssStr > 0.001) {
            vec3 sssHalf = normalize(osSunDir + osN * 0.42);
            float sssBack = pow(clamp(dot(osViewDirW, -sssHalf), 0.0, 1.0), 2.6);
            float sssWrap = clamp((osNdl + 0.48) / 1.48, 0.0, 1.0);
            float sssGrazing = 0.45 + 0.55 * pow(1.0 - osNdv, 1.7);
            float tipBoost = 0.62 + 0.38 * smoothstep(0.20, 0.92, vOsLocalY);
            float sssTerm = (sssBack * 0.80 + sssWrap * 0.28) * sssGrazing * tipBoost * uOsSssStr;
            gl_FragColor.rgb += uOsSssCol * sssTerm;
          } else if (uOsSubsurfaceStr > 0.001) {
            float sssWrap = clamp((osNdl + 0.55) / 1.55, 0.0, 1.0);
            float sssBack = pow(clamp(dot(osViewDirW, -osSunDir + osN * 0.46), 0.0, 1.0), 2.3);
            vec3 sssTint = gl_FragColor.rgb * vec3(1.04, 1.00, 0.92) + vec3(0.012, 0.010, 0.006);
            gl_FragColor.rgb += sssTint * (sssBack * 0.22 + sssWrap * (1.0 - osNdv) * 0.14) * uOsSubsurfaceStr;
          }

          // #04 + A38 ③ Thin-film mother-of-pearl iridescence Fresnel + half-buried wet-sand root grounding for seashells
          if (uOsIridStr > 0.001) {
            float cosTheta = clamp(sqrt(max(0.0, 1.0 - (1.0 - osNdv * osNdv) / (uOsIridIor * uOsIridIor))), 0.05, 1.0);
            float opd = 2.0 * uOsIridIor * (uOsIridThickness * 0.001) * cosTheta;
            vec3 iridSpectrum = 0.52 + 0.48 * cos(6.28318 * (opd * 1.85 + vec3(0.0, 0.33, 0.67)));
            float iridFresnel = pow(1.0 - osNdv, 2.0) * 0.72 + 0.28;
            float nacreSpec = pow(max(dot(osN, osHalf), 0.0), 28.0) * 0.45 + 0.22;
            gl_FragColor.rgb += iridSpectrum * iridFresnel * (0.45 + 0.55 * sunLit) * uOsIridStr * (0.42 + nacreSpec);
          } else if (uOsIridescenceStr > 0.001) {
            float iriPh = (1.0 - osNdv) * 2.25 + dot(vOsWorldPos.xz, vec2(0.55, 0.42));
            vec3 rawNacre = 0.56 + 0.44 * cos(6.28318 * (iriPh + vec3(0.0, 0.33, 0.67)));
            vec3 nacreCol = mix(vec3(0.72), rawNacre, 0.42);
            float iriFres = pow(1.0 - osNdv, 1.9) * (0.45 + 0.55 * sunLit);
            gl_FragColor.rgb += nacreCol * iriFres * uOsIridescenceStr * 0.42;
          }
          if (uOsSandBurial > 0.001) {
            float burialMask = 1.0 - smoothstep(0.0, uOsSandBurial, vOsLocalY);
            vec3 buriedSandCol = vec3(0.42, 0.36, 0.26);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, buriedSandCol, burialMask * 0.62);
          }

          // A38 ③ Seagrass double-sided backlit leaf translucency (natural muted sage-gold)
          if (uOsTranslucencyStr > 0.001) {
            float leafBack = pow(clamp(dot(osViewDirW, -osSunDir + osN * 0.34), 0.0, 1.0), 2.0);
            float backLift = gl_FrontFacing ? 0.12 : 0.34;
            vec3 leafCol = gl_FragColor.rgb * vec3(1.08, 1.20, 0.84) + vec3(0.015, 0.032, 0.014);
            gl_FragColor.rgb += leafCol * (leafBack * 0.46 + backLift * (0.35 + 0.65 * sunLit)) * uOsTranslucencyStr * 0.38;
          }

          // Restrained directional Fresnel rim light shaped by per-class uOsRimPow & uOsRimStr
          float osRim = pow(1.0 - osNdv, max(1.8, uOsRimPow)) * smoothstep(0.58, 0.95, 1.0 - osNdv) * (0.38 + 0.62 * sunLit) * uOsRimStr;
          gl_FragColor.rgb += uOsRimCol * osRim;

          // #06 Delicate Voronoi filament underwater caustics projected onto upward-facing rock/cliff/terrace planes
          if (uOsCausticStr > 0.001) {
            vec3 sDirG = normalize(uSunDirWorld);
            float wDepth = max(0.6, uWaterSurfaceY - vOsWorldPos.y);
            float depthAtten = clamp(exp(-max(0.0, wDepth - 6.5) * 0.082), 0.32, 1.08);
            float shallowK = clamp(1.0 - (wDepth - 5.5) / 14.0, 0.0, 1.0);
            vec2 projXZ = vOsWorldPos.xz - (sDirG.xz / max(sDirG.y, 0.35)) * vOsWorldPos.y;
            vec2 gWarp = vec2(sin(projXZ.y * 0.34 + uTime * 0.55) * 0.036, cos(projXZ.x * 0.32 - uTime * 0.48) * 0.036);
            vec2 cUv1 = projXZ * 0.14 + gWarp + vec2(uTime * 0.018, uTime * 0.013);
            vec2 cUv2 = mat2(0.75, -0.66, 0.66, 0.75) * projXZ * 0.185 - gWarp * 0.8 + vec2(-uTime * 0.015, uTime * 0.016) + vec2(0.31, 0.67);
            vec3 cs1 = texture2D(uCausticMap, cUv1).rgb;
            vec3 cs2 = texture2D(uCausticMap, cUv2).rgb;
            float pEnv = smoothstep(0.20, 0.82, cs1.g * 0.55 + cs2.g * 0.45);
            float cWeb = (max(cs1.r * 0.78, cs2.r * 0.72) + cs1.r * cs2.r * 0.42 + cs1.b * cs2.b * 0.24 * shallowK) * (0.34 + 0.66 * pEnv);
            float upMask = smoothstep(0.18, 0.74, osN.y);
            float cFade = 1.0 - smoothstep(14.0, 32.0, length(cameraPosition - vOsWorldPos));
            vec3 cTint = mix(vec3(0.76, 0.86, 0.90), vec3(0.92, 0.90, 0.76), shallowK);
            vec3 cAdd = cTint * cWeb * uOsCausticStr * min(depthAtten, 0.85) * upMask * (0.30 + 0.70 * cFade) * (0.45 + 0.55 * sunLit);
            gl_FragColor.rgb += cAdd / (vec3(1.0) + cAdd * 0.90);
          }

          // Enforce per-category saturation cap at the material layer prior to distance desaturation & fog (A40)
          // Protect luminous front emblem cyan rune from being desaturated back into dark grey rock (#03)!
          vec3 osClamped = osClampSrgbSaturation(gl_FragColor.rgb, uOsMaxSat);
          vec3 osRuneClamped = osClampSrgbSaturation(gl_FragColor.rgb, 0.62);
          gl_FragColor.rgb = mix(osClamped, osRuneClamped, osRuneGlowMask);

          // Unified underwater height fog + 8%/20m distance desaturation + 3-layer pelagic scattering
          ${buildUnderwaterHeightFogGlsl({
            fogScaleExpr: '1.0',
            midStrength: 0.22,
            midClamp: 0.32,
            farStrength: 0.52,
            farClamp: 0.62,
            heightScale: 0.90,
          })}
          // Preserve subtle geological stone strata & fracture texture on outer rock GLBs (e.g. arches & cliffs) through mist
          if (uOsRockDetail > 0.001) {
            float glbFarDist = length(cameraPosition - vOsWorldPos);
            float glbFarPres = smoothstep(10.0, 26.0, glbFarDist);
            float glbStrata = sin((vOsWorldPos.y * 2.1 + vOsWorldPos.x * 0.42 - vOsWorldPos.z * 0.36) * 3.14159);
            float glbCrack = (1.0 - abs(sin((vOsWorldPos.x * 1.1 + vOsWorldPos.z * 0.95) * 3.14159))) - 0.5;
            float glbGrain = (osSmoothNoise(vOsWorldPos.xz * 2.0 + vec2(vOsWorldPos.y * 1.8, -vOsWorldPos.y * 1.2)) - 0.5) * 2.0;
            float glbPostRel = (glbStrata * 0.11 + glbCrack * 0.12 + glbGrain * 0.10) * uOsRockDetail * glbFarPres;
            gl_FragColor.rgb *= clamp(1.0 + glbPostRel, 0.78, 1.26);
          }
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

function hasTexturedLodMaterial(asset: LoadedGlbAsset): boolean {
  return [asset.material.map, asset.material.normalMap].every((texture) => {
    const image = texture?.image as { width?: number; height?: number } | undefined;
    return (image?.width ?? 0) > 0 && (image?.height ?? 0) > 0;
  });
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
            if (id === 'coral-orange' && !hasTexturedLodMaterial(asset)) {
              throw new Error(`GLB ${spec.file} is missing its base color or normal texture`);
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
    tint: 0xf4e8dc,
    satBoost: 0.78,
    brightness: 1.08,
    albedoFloor: 0.18,
    rimColor: 0xd8e8f0,
    rimStrength: 0.16,
    coolShadowStrength: 0.34,
    specStrength: 0.28,
    causticStrength: 0.10,
    normalScale: 0.45,
    iridescenceStrength: 0.44,
    iridescenceIor: 1.38,
    iridescenceThicknessNm: 380,
    sandBurialHeight: 0.18,
  };

  cc0ShellPromise = new Promise<LoadedGlbAsset | null>((resolve) => {
    initGlbLoaders().load(
      url,
      (gltf) => {
        try {
          const asset = normalizeTripoGlb('starfish', gltf.scene, shellCal, mats);
          if (!asset || !hasTexturedLodMaterial(asset)) {
            cc0ShellPromise = null;
            resolve(null);
            return;
          }
          cc0ShellCache = asset;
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
