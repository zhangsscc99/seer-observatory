// Underwater seabed Genshin-style anime cel-shading materials (REF5 / REF6 + §5 + §7):
// - 4-layer height+slope blended terrain shader using Poly Haven CC0 PBR textures
//   (coast_sand_01, coral_ground_02, mossy_sandstone, coast_land_rocks_01) with macro variation,
//   dual-scale detail normal perturbation, organic flowing underwater caustics, and wet-edge specular
// - Upper water surface dome seen from below (animated wave ripples, Snell's window highlight band, zero sky/clouds/sun)
// - Top-down surface lighting + animated underwater volumetric god rays
// - 3-layer underwater cyan-blue scattering & depth fog attenuation
// - Deep ocean-indigo cel shadow shift, aqua rim light, underwater current sway, contact shadow AO decals
import * as THREE from 'three';
import { decodeOceanStarAsset, downloadOceanStarAsset } from './asset-queue.ts';
import catalog from './stream-catalog.json';
import { mulberry32 } from '../../../game/rng.ts';
import {
  clampRgbHexSaturation,
  CORAL_PULSE_SPEC,
  MATERIAL_CLASS_IDS,
  MATERIAL_SATURATION_CAPS,
  OCEAN_STAR_MATERIAL_CLASSES,
  SEABED_CURRENT_DIR,
  type MaterialClassId,
  type MaterialClassPresetSpec,
  type MaterialColorCategory,
} from '../../../game/ocean-star.ts';
import { ShadowCascadeBlend } from '../../ocean-star-shadows.ts';
import { ProjectedCaustics, SurfaceSwell } from './surface-optics.ts';

export { MATERIAL_CLASS_IDS, type MaterialClassId, type MaterialClassPresetSpec };

export const TERRAIN_TEXTURE_FILES = [
  'coast_sand_01_diff.webp', 'coast_sand_01_nor.webp', 'coast_sand_01_arm.webp',
  'coral_ground_02_diff.webp', 'coral_ground_02_nor.webp', 'coral_ground_02_arm.webp',
  'mossy_sandstone_diff.webp', 'mossy_sandstone_nor.webp', 'mossy_sandstone_arm.webp',
  'coast_land_rocks_01_diff.webp', 'coast_land_rocks_01_nor.webp', 'coast_land_rocks_01_arm.webp',
] as const;

/**
 * A38 ③ Material Classification Presets (`materials.ts`):
 * Distinct roughness, metalness, rim-light, specular, and optical response per surface category:
 *  - `coral`:    matte diffuse + warm subsurface scattering translucency
 *  - `shell`:    low-roughness pearlescent nacre + thin-film rainbow iridescence + micro-metallic sheen
 *  - `rock`:     high-roughness porous stone + deep curvature/ARM crevice AO + weathered bevel wear
 *  - `sand`:     quartz micro-grain sparkle + wet-zone low-roughness specular highlight & Fresnel
 *  - `seagrass`: double-sided rendering + backlit leaf translucency + downstream current sway
 */
export const MATERIAL_CLASS_PRESETS: Readonly<Record<MaterialClassId, MaterialClassPresetSpec>> = {
  coral: { ...OCEAN_STAR_MATERIAL_CLASSES.coral },
  shell: { ...OCEAN_STAR_MATERIAL_CLASSES.shell },
  rock: { ...OCEAN_STAR_MATERIAL_CLASSES.rock },
  sand: { ...OCEAN_STAR_MATERIAL_CLASSES.sand },
  seagrass: { ...OCEAN_STAR_MATERIAL_CLASSES.seagrass },
};
import {
  bindUnderwaterHeightFogUniforms,
  buildUnderwaterHeightFogGlsl,
  createUnderwaterHeightFogUniforms,
  OS_SAT_CLAMP_GLSL,
  patchUnderwaterHeightFogChunk,
  UNDERWATER_HEIGHT_FOG_UNIFORM_DECL,
  type UnderwaterHeightFogUniforms,
} from './fogRig.ts';

export const WATER_REFLECTION_STRENGTH = 0.78;

export interface GenshinSharedUniforms extends UnderwaterHeightFogUniforms {
  uTime: { value: number };
  uSunDirWorld: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uWaterSurfaceY: { value: number };
  uCausticMap: { value: THREE.Texture };
  uRockDiff: { value: THREE.Texture };
  uRockNor: { value: THREE.Texture };
  uRockArm: { value: THREE.Texture };
  uStoneDiff: { value: THREE.Texture };
  uStoneNor: { value: THREE.Texture };
  uStoneArm: { value: THREE.Texture };
  uSandArm: { value: THREE.Texture };
  uWetArm: { value: THREE.Texture };
  uDepthAtten: { value: number };
  uQualityLevel: { value: number };
  uSnellCenterXZ: { value: THREE.Vector2 };
  uCurrentDir: { value: THREE.Vector2 };
  uFireLight: { value: THREE.Vector4 };
  uBiomeLightMul: { value: number };
  uBiomeWaterTint: { value: THREE.Color };
  uBiomeGodRayMul: { value: number };
  uSceneReflectionMap: { value: THREE.Texture };
  uReflectionSize: { value: THREE.Vector2 };
  uReflectionRotated: { value: number };
  uUpsampleReflection: { value: boolean };
  uReflectionStrength: { value: number };
  uReflectionPass: { value: number };
  uReflViewProj: { value: THREE.Matrix4 };
  uReflPlaneY: { value: number };
  uSceneDepth: { value: THREE.Texture };
  uUseSceneDepth: { value: number };
  uResolution: { value: THREE.Vector2 };
  uCameraNear: { value: number };
  uCameraFar: { value: number };
  uSunShadowMap: { value: THREE.Texture };
  uSunShadowMatrix: { value: THREE.Matrix4 };
  uFarSunShadowMatrix: { value: THREE.Matrix4 };
  uHasShadowMap: { value: number };
}

const ReflectionUv = /* glsl */ `
  uniform sampler2D uSceneReflectionMap;
  uniform float uReflectionRotated;

  vec2 reflectionTextureUv(vec2 uv) {
    return uReflectionRotated > 0.5 ? vec2(uv.y, 1.0 - uv.x) : uv;
  }
`;

const ReflectionUpsampling = /* glsl */ `
  ${ReflectionUv}
  uniform vec2 uReflectionSize;
  uniform bool uUpsampleReflection;
  vec4 sampleReflection(vec2 screenUv) {
    vec2 uv = reflectionTextureUv(screenUv);
    if (!uUpsampleReflection) return texture2D(uSceneReflectionMap, uv);
    vec2 pixel = uv * uReflectionSize - 0.5;
    vec2 lo = (floor(pixel) + 0.5) / uReflectionSize;
    vec2 stepUv = 1.0 / uReflectionSize;
    vec2 f = fract(pixel);
    vec4 a = texture2D(uSceneReflectionMap, lo);
    vec4 b = texture2D(uSceneReflectionMap, lo + vec2(stepUv.x, 0.0));
    vec4 c = texture2D(uSceneReflectionMap, lo + vec2(0.0, stepUv.y));
    vec4 d = texture2D(uSceneReflectionMap, lo + stepUv);
    const vec3 luma = vec3(0.299, 0.587, 0.114);
    float x = abs(dot(mix(b - a, d - c, f.y).rgb, luma));
    float y = abs(dot(mix(c - a, d - b, f.x).rgb, luma));
    // Narrow interpolation across a strong edge and keep continuous filtering along it.
    vec2 edge = smoothstep(vec2(0.035), vec2(0.18), max(vec2(x - y, y - x), 0.0));
    vec2 w = mix(f, smoothstep(vec2(0.12), vec2(0.88), f), edge);
    return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
  }
`;

export interface TerrainPbrTextures {
  sandDiff: THREE.Texture;
  sandNor: THREE.Texture;
  sandArm: THREE.Texture;
  wetDiff: THREE.Texture;
  wetNor: THREE.Texture;
  wetArm: THREE.Texture;
  stoneDiff: THREE.Texture;
  stoneNor: THREE.Texture;
  stoneArm: THREE.Texture;
  rockDiff: THREE.Texture;
  rockNor: THREE.Texture;
  rockArm: THREE.Texture;
  loaded: boolean;
}

export interface OceanStarMaterials {
  gradientMap: THREE.DataTexture;
  causticMap: THREE.CanvasTexture;
  terrainTextures: TerrainPbrTextures;
  loadTerrainTextures: () => Promise<void>;
  shared: GenshinSharedUniforms;
  ground: THREE.MeshToonMaterial;
  boulderGrey: THREE.MeshToonMaterial;
  boulderBlue: THREE.MeshToonMaterial;
  pebble: THREE.MeshToonMaterial;
  fgFrameRock: THREE.MeshToonMaterial;
  fgFrameSeagrass: THREE.MeshToonMaterial;
  grass: THREE.MeshToonMaterial;
  seagrass: THREE.MeshToonMaterial;
  seagrassShallow: THREE.MeshToonMaterial;
  seagrassMid: THREE.MeshToonMaterial;
  seagrassDeep: THREE.MeshToonMaterial;
  smallCoralPink: THREE.MeshToonMaterial;
  smallCoralPurple: THREE.MeshToonMaterial;
  smallCoralOrange: THREE.MeshToonMaterial;
  smallCoralCyan: THREE.MeshToonMaterial;
  shell: THREE.MeshToonMaterial;
  ridgeNear: THREE.MeshToonMaterial;
  ridgeMid: THREE.MeshToonMaterial;
  ridgeFar: THREE.MeshToonMaterial;
  ridgeAbyss: THREE.MeshToonMaterial;
  horizonNear: THREE.MeshToonMaterial;
  horizonMid: THREE.MeshToonMaterial;
  horizonFar: THREE.MeshToonMaterial;
  horizonAbyss: THREE.MeshToonMaterial;
  distantSilhouette: THREE.MeshToonMaterial;
  caveApron: THREE.MeshToonMaterial;
  sandstoneTerrace: THREE.MeshToonMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  godRay: THREE.ShaderMaterial;
  godRayDust: THREE.ShaderMaterial;
  waterSurfaceDome: THREE.ShaderMaterial;
  fallbackReflectionTex: THREE.DataTexture;
  bubble: THREE.ShaderMaterial;
  bubbleRipple: THREE.ShaderMaterial;
  bubbleSandDust: THREE.ShaderMaterial;
  fishSilhouette: THREE.MeshBasicMaterial;
  fishShallow: THREE.ShaderMaterial;
  fishMid: THREE.ShaderMaterial;
  fishDeep: THREE.ShaderMaterial;
  smallFish: THREE.ShaderMaterial;
  jellyfish: THREE.ShaderMaterial;
  algaeRibbon: THREE.ShaderMaterial;
  timeUniform: { value: number };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toColorTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function makeSolidFallbackTex(r: number, g: number, b: number, srgb: boolean): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, 255, r, g, b, 255, r, g, b, 255, r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 3-step smooth-crisp Genshin cel-shading 1D gradient ramp (32 texels, LinearFilter).
 * Produces clear top-down 3D volume contrast (REF5/REF6):
 *   - deep underside shadow band (~0.24..0.30)
 *   - clean vertical side midtone band (~0.56..0.68)
 *   - bright top-down sunlit highlight band (~0.96..1.00)
 */
function createGenshinToonGradient(): THREE.DataTexture {
  const w = 32;
  const data = new Uint8Array(w * 4);
  for (let i = 0; i < w; i++) {
    const t = i / (w - 1);
    let v: number;
    if (t < 0.28) {
      // Deep shadow / underside band (cool underwater indigo-teal without crushing seabed luma)
      v = 0.36 + (t / 0.28) * 0.06;
    } else if (t < 0.38) {
      // Crisp cel transition 1 (shadow -> side midtone)
      const k = (t - 0.28) / 0.1;
      v = 0.42 + k * k * (3 - 2 * k) * 0.32;
    } else if (t < 0.70) {
      // Luminous side midtone lit band
      v = 0.74 + ((t - 0.38) / 0.32) * 0.10;
    } else if (t < 0.79) {
      // Crisp cel transition 2 (midtone -> top sunlit highlight)
      const k = (t - 0.70) / 0.09;
      v = 0.84 + k * k * (3 - 2 * k) * 0.14;
    } else {
      // Top-down sun-penetrated highlight band
      v = 0.98 + ((t - 0.79) / 0.21) * 0.02;
    }
    const byte = Math.round(Math.max(0, Math.min(1, v)) * 255);
    data[i * 4] = byte;
    data[i * 4 + 1] = byte;
    data[i * 4 + 2] = byte;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Seamless 1024x1024 periodic 2D Worley/Voronoi filament underwater caustic web (#06, A44 quality-first).
 * Replaces fat 5-sine cow-spot blotches with crisp, delicate optical refraction silk filaments (`F2 - F1`):
 * - R channel: primary domain-warped periodic Worley filament web (grid=9, fine curved refraction veins)
 * - G channel: low-frequency moving sunlight dapple envelope (breaks caustics into organic drifting pools)
 * - B channel: fine secondary shallow-water Worley filament shimmer (grid=17)
 */
function createCausticTexture(): THREE.CanvasTexture {
  const size = 1024;
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const TAU = Math.PI * 2;

  // Deterministic tileable Worley feature points for two periodic grids (primary=9, fine=17)
  const makeGrid = (n: number, seed: number): Float32Array => {
    const pts = new Float32Array(n * n * 2);
    for (let gy = 0; gy < n; gy++) {
      for (let gx = 0; gx < n; gx++) {
        const h1 = Math.sin(gx * 127.1 + gy * 311.7 + seed * 74.7) * 43758.5453123;
        const h2 = Math.sin(gx * 269.5 + gy * 183.3 + seed * 19.3) * 43758.5453123;
        const idx = (gy * n + gx) * 2;
        pts[idx] = 0.14 + 0.72 * (h1 - Math.floor(h1));
        pts[idx + 1] = 0.14 + 0.72 * (h2 - Math.floor(h2));
      }
    }
    return pts;
  };

  const n1 = 9;
  const n2 = 17;
  const grid1 = makeGrid(n1, 1.37);
  const grid2 = makeGrid(n2, 4.91);

  const worleyEdge = (u: number, v: number, n: number, pts: Float32Array): number => {
    const sx = ((u % 1) + 1) % 1 * n;
    const sy = ((v % 1) + 1) % 1 * n;
    const ix = Math.floor(sx);
    const iy = Math.floor(sy);
    const fx = sx - ix;
    const fy = sy - iy;
    let d1 = 1e9;
    let d2 = 1e9;
    for (let oy = -1; oy <= 1; oy++) {
      let cy = iy + oy;
      if (cy < 0) cy += n;
      else if (cy >= n) cy -= n;
      for (let ox = -1; ox <= 1; ox++) {
        let cx = ix + ox;
        if (cx < 0) cx += n;
        else if (cx >= n) cx -= n;
        const idx = (cy * n + cx) * 2;
        const dx = ox + pts[idx] - fx;
        const dy = oy + pts[idx + 1] - fy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
        } else if (dist < d2) {
          d2 = dist;
        }
      }
    }
    return d2 - d1;
  };

  const smoothstep01 = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  for (let y = 0; y < size; y++) {
    const v0 = y / size;
    const sv2 = Math.sin(v0 * TAU * 2.0 + 0.6);
    const cv2 = Math.cos(v0 * TAU * 2.0 - 0.5);
    for (let x = 0; x < size; x++) {
      const u0 = x / size;

      // Smooth periodic curl-like wave warp so Voronoi ridges curve like organic water-lens filaments
      const wx =
        0.042 * sv2 +
        0.024 * Math.cos((u0 + v0) * TAU * 2.0 - 0.8) +
        0.012 * Math.sin((u0 * 2.0 - v0 * 3.0) * TAU + 1.4);
      const wy =
        0.042 * Math.cos(u0 * TAU * 2.0 - 0.9) +
        0.024 * Math.sin((u0 - v0) * TAU * 2.0 + 1.1) +
        0.012 * cv2;

      const u = u0 + wx;
      const v = v0 + wy;

      // Primary delicate Worley filament ridges (thin crisp silk strands, zero fat cow-spots!)
      const edge1 = worleyEdge(u, v, n1, grid1);
      const sharpLine1 = Math.pow(1.0 - smoothstep01(0.0, 0.21, edge1), 2.75);
      const softGlow1 = Math.pow(1.0 - smoothstep01(0.0, 0.42, edge1), 3.4) * 0.28;
      const filament = Math.min(1.0, sharpLine1 * 0.88 + softGlow1);

      // Low-frequency drifting sunlight dapple patch envelope
      const env1 = Math.sin((u0 * 1.0 + v0 * 2.0 + wx * 0.8) * TAU + 0.3);
      const env2 = Math.cos((u0 * 2.0 - v0 * 1.0 + wy * 0.8) * TAU - 1.2);
      const env3 = Math.sin(((u0 - v0) * 1.0 + wx * 0.6) * TAU + 2.1);
      const dappleEnv = Math.max(0, Math.min(1, (env1 * 0.42 + env2 * 0.38 + env3 * 0.25) * 0.52 + 0.52));

      // Fine secondary shallow-water refraction shimmer filaments
      const edge2 = worleyEdge(u * 1.0 + 0.31, v * 1.0 + 0.67, n2, grid2);
      const shimmer = Math.pow(1.0 - smoothstep01(0.0, 0.24, edge2), 2.5);

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.min(255, Math.round(filament * 255));
      img.data[idx + 1] = Math.min(255, Math.round(dappleEnv * 255));
      img.data[idx + 2] = Math.min(255, Math.round(shimmer * 255));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Seamless painterly warm-sand base map (fallback / companion tint). */
function createWetSandBaseTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#e4cfa8';
  ctx.fillRect(0, 0, 256, 256);
  return toColorTexture(c, 1, 1);
}

/** Soft radial cool slate-blue contact AO shadow texture for grounded rocks/corals/mushrooms. */
function createContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(34, 48, 70, 0.72)');
  g.addColorStop(0.45, 'rgba(40, 54, 78, 0.44)');
  g.addColorStop(0.75, 'rgba(46, 62, 86, 0.14)');
  g.addColorStop(1, 'rgba(46, 62, 86, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface GenshinStylizeOptions {
  materialClass?: MaterialClassId;
  roughness?: number;
  metalness?: number;
  colorCategory?: MaterialColorCategory;
  maxSaturation?: number;
  rimColor?: number;
  rimStrength?: number;
  rimPower?: number;
  coolShadowStrength?: number;
  specStrength?: number;
  sssStrength?: number;
  subsurfaceStrength?: number;
  iridescenceStrength?: number;
  translucencyStrength?: number;
  painterlyGrain?: number;
  fogScale?: number;
  sway?: number;
  swayPhase?: number;
  swayFreq?: number;
  causticMap?: THREE.Texture;
  causticStrength?: number;
  causticTint?: number;
  wetSpec?: number;
  topBoost?: number;
  underDarken?: number;
  depthAttenScale?: number;
  depthCyanShift?: number;
  isSeabed?: boolean;
  coralBreath?: boolean;
  currentAligned?: boolean;
  shadowFloorScale?: number;
}

export interface GlbUnderwaterLightingOptions {
  topRimStrength?: number;
  topBoost?: number;
  underDarken?: number;
  depthAttenScale?: number;
  depthCyanShift?: number;
  warmPreserve?: number;
  coralBreath?: boolean;
}

// Only active during a fire charge. Use the receiver normal and preserve the underlying surface relief.
const fireLight = (gain = 1) => /* glsl */ `
  if (uFireLight.w > 0.0) {
    vec3 toFire = uFireLight.xyz - vOsWorldPos;
    float d2 = max(0.01, dot(toFire, toFire));
    float diffuse = max(0.0, dot(normalize(vOsWorldNormal), toFire * inversesqrt(d2)));
    float flux = ${gain.toFixed(2)} * uFireLight.w * (0.09 + 0.91 * diffuse) * (1.0 - smoothstep(9.0, 36.0, d2)) / (1.0 + d2);
    ${gain < 1 ? `// Wet bed. Break the reflection into ripples moving across the incident light.
    vec3 eyeFire = normalize(cameraPosition - vOsWorldPos);
    float waveFire = sin(dot(toFire.xz, vec2(6.2, 13.5)) + uTime * 18.0 + sin(toFire.z * 23.0 - uTime * 9.0));
    vec3 halfFire = normalize(eyeFire + toFire * inversesqrt(d2));
    float specFire = pow(max(0.0, dot(normalize(vOsWorldNormal), halfFire)), 16.0);
    flux *= 0.92 + 0.30 * waveFire;
    gl_FragColor.rgb += vec3(1.3,0.51,0.095) * specFire * flux * (0.64 + 0.52 * waveFire);` : ''}
    gl_FragColor.rgb += vec3(1.0, 0.245, 0.026) * (0.23 + gl_FragColor.rgb) * flux;
  }
`;

/**
 * Wraps an already-configured GLB MeshToonMaterial's onBeforeCompile hook (without editing glb-loader.ts)
 * to inject cohesive top-down underwater lighting:
 *  - Bright top-face illumination & crisp top-edge rim highlight on rocks & corals
 *  - Distinct midtone side faces and darkened cool-indigo undersides (Top > Side > Bottom)
 *  - Physical Beer-Lambert depth attenuation (deeper = darker & more cyan-teal, upper crests brighter)
 *  - Coordinated Snell-window overhead light pool modulation
 */
export function enhanceGlbUnderwaterLighting(
  mat: THREE.MeshToonMaterial,
  shared: GenshinSharedUniforms,
  opts: GlbUnderwaterLightingOptions = {},
): THREE.MeshToonMaterial {
  if (mat.userData.__uwLightEnhanced) return mat;
  mat.userData.__uwLightEnhanced = true;

  const topRimStrength = opts.topRimStrength ?? 0.14;
  const topBoost = opts.topBoost ?? 0.14;
  const underDarken = opts.underDarken ?? 0.50;
  const depthAttenScale = opts.depthAttenScale ?? 0.85;
  const depthCyanShift = opts.depthCyanShift ?? 0.14;
  const warmPreserve = opts.warmPreserve ?? 0.0;
  const coralBreath = Boolean(opts.coralBreath);
  if (coralBreath) {
    mat.userData.coralBreath = { ...CORAL_PULSE_SPEC };
  }
  const matCap = typeof mat.userData.maxSaturation === 'number' ? mat.userData.maxSaturation : MATERIAL_SATURATION_CAPS.rock;

  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : 'os-glb'}-uwlight-v5-gold-satclamp-${coralBreath ? 'breath' : 'std'}`;

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile(shader, renderer);
    shader.uniforms.uFireLight = shared.uFireLight;
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uCausticMap = shared.uCausticMap;
    shader.uniforms.uDepthAtten = shared.uDepthAtten;
    shader.uniforms.uQualityLevel = shared.uQualityLevel;
    shader.uniforms.uSnellCenterXZ = shared.uSnellCenterXZ;
    shader.uniforms.uBiomeLightMul = shared.uBiomeLightMul;
    shader.uniforms.uUwTopRim = { value: topRimStrength };
    shader.uniforms.uUwTopBoost = { value: topBoost };
    shader.uniforms.uUwUnderDarken = { value: underDarken };
    shader.uniforms.uUwDepthScale = { value: depthAttenScale };
    shader.uniforms.uUwDepthCyan = { value: depthCyanShift };
    shader.uniforms.uUwWarmPreserve = { value: warmPreserve };
    shader.uniforms.uUwMaxSat = { value: matCap };
    shader.uniforms.uCoralBreathAmp = { value: coralBreath ? (CORAL_PULSE_SPEC.maxIntensity - CORAL_PULSE_SPEC.minIntensity) * 0.5 : 0.0 };
    shader.uniforms.uCoralBreathOmega = { value: (Math.PI * 2) / CORAL_PULSE_SPEC.periodSec };

    const needWaterSurfaceDecl = !shader.fragmentShader.includes('uniform float uWaterSurfaceY');
    const needSatClampFn = !shader.fragmentShader.includes('osClampSrgbSaturation');
    const needCausticMapDecl = !shader.fragmentShader.includes('uniform sampler2D uCausticMap');
    const needCausticFunction = !shader.fragmentShader.includes('float projectedCaustic(');
    const decls = `
      ${needWaterSurfaceDecl ? 'uniform float uWaterSurfaceY;' : ''}
      ${needCausticMapDecl ? 'uniform sampler2D uCausticMap;' : ''}
      ${needSatClampFn ? OS_SAT_CLAMP_GLSL : ''}
      ${needCausticFunction ? ProjectedCaustics : ''}
      uniform vec3 uSunColor;
      uniform vec4 uFireLight;
      uniform float uDepthAtten;
      uniform float uQualityLevel;
      uniform vec2 uSnellCenterXZ;
      uniform float uBiomeLightMul;
      uniform float uUwTopRim;
      uniform float uUwTopBoost;
      uniform float uUwUnderDarken;
      uniform float uUwDepthScale;
      uniform float uUwDepthCyan;
      uniform float uUwWarmPreserve;
      uniform float uUwMaxSat;
      uniform float uCoralBreathAmp;
      uniform float uCoralBreathOmega;
    `;

    const injectBlock = `
      {
        vec3 uwN = normalize(vOsWorldNormal);
        vec3 uwV = normalize(cameraPosition - vOsWorldPos);
        float uwNdv = clamp(dot(uwN, uwV), 0.0, 1.0);
        float uwTopMask = smoothstep(0.24, 0.82, uwN.y);
        float uwUnderMask = smoothstep(0.08, -0.50, uwN.y);
        float uwDepth = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);

        // Coordinated Snell-window overhead golden sunlight pool projection onto reef surfaces
        vec3 uwSun = normalize(uSunDirWorld);
        float uwNdl = dot(uwN, uwSun);
        float uwDirectLuma = dot(reflectedLight.directDiffuse, vec3(0.30, 0.59, 0.11));
        float uwDirectWarm = max(0.0, reflectedLight.directDiffuse.r - reflectedLight.directDiffuse.b * 0.45);
        float uwCastVis = smoothstep(0.03, 0.24, uwDirectWarm + uwDirectLuma * 0.28);
        float uwSunLit = smoothstep(-0.10, 0.38, uwNdl) * mix(0.24, 1.0, uwCastVis);
        float uwShadowMask = 1.0 - uwSunLit;

        vec2 uwSurfHit = vOsWorldPos.xz + uwSun.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(uwSun.y, 0.30));
        float uwPoolDist = length((uwSurfHit - uSnellCenterXZ) * vec2(0.095, 0.075));
        float uwShaftPool = exp(-uwPoolDist * uwPoolDist * 0.90);
        float uwWaveMod = uQualityLevel > 0.5
          ? (0.88 + 0.12 * sin(uwSurfHit.x * 0.55 + uTime * 0.65) * cos(uwSurfHit.y * 0.48 - uTime * 0.52))
          : 0.94;

        // Top-down warm golden sunlight dominance on lit rock/coral tops (hue-driven, low-sat) + restrained grazing top rim
        float uwShallowBoost = mix(1.0, 1.36, 1.0 - uwDepth);
        vec3 uwGoldLight = mix(vec3(0.98, 0.90, 0.70), vec3(1.02, 0.92, 0.72), uUwWarmPreserve);
        gl_FragColor.rgb *= 1.0 + uwTopMask * uwSunLit * uUwTopBoost * uwShallowBoost * (0.84 + 0.32 * uwShaftPool);
        gl_FragColor.rgb *= mix(vec3(1.0), vec3(1.05, 1.01, 0.90), uwTopMask * uwSunLit * (0.42 + 0.32 * (1.0 - uwDepth)));
        float uwTopEdge = smoothstep(0.52, 0.92, 1.0 - uwNdv) * smoothstep(0.20, 0.80, uwN.y) * (0.28 + 0.72 * uwSunLit);
        gl_FragColor.rgb += uwGoldLight * uwTopEdge * uUwTopRim * uwShallowBoost * uwWaveMod;

        // The same refracted field falls on neighbouring sand and stone. Occluded faces keep the diffuse fill.
        if (uwTopMask * uwCastVis > 0.02) {
          float uwWDepth = max(0.6, uWaterSurfaceY - vOsWorldPos.y);
          float uwCDepthAtten = clamp(exp(-max(0.0, uwWDepth - 6.0) * 0.075), 0.34, 1.38);
          float uwCBlotch = projectedCaustic(uCausticMap, uwSurfHit, uwWDepth, uTime, 1.0 - uwDepth);
          float uwCFade = 1.0 - smoothstep(14.0, 34.0, length(cameraPosition - vOsWorldPos));
          vec3 uwGoldCaustic = mix(vec3(0.94, 0.84, 0.58), vec3(1.04, 0.90, 0.62), 1.0 - uwDepth);
          gl_FragColor.rgb += uwGoldCaustic * uwCBlotch * 0.19 * (1.0 - uUwWarmPreserve * 0.50) * uwCDepthAtten * uwTopMask * uwCastVis * (0.32 + 0.68 * uwCFade);
        }

        // Low-saturation cool blue-violet shadow & underside shift (crisp warm-gold vs cool-shadow contrast without flat dark slabs)
        float uwShLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        vec3 uwShDesat = mix(vec3(uwShLuma), gl_FragColor.rgb, 0.78);
        float uwStoneGrain =
          sin(vOsWorldPos.x * 2.4 + vOsWorldPos.y * 3.1) * cos(vOsWorldPos.z * 2.2 - vOsWorldPos.y * 1.7) * 0.065 +
          sin(vOsWorldPos.y * 5.2 + vOsWorldPos.x * 1.4 - vOsWorldPos.z * 1.3) * 0.045;
        vec3 uwCoolShadow = (uwShDesat * vec3(0.58, 0.68, 1.08) + vec3(0.016, 0.024, 0.070)) * (1.0 + uwStoneGrain);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uwCoolShadow, uwShadowMask * mix(0.42, 0.24, uUwWarmPreserve));
        vec3 uwUnderFactor = mix(vec3(1.0), vec3(0.50, 0.56, 0.78), uwUnderMask * uUwUnderDarken);
        gl_FragColor.rgb *= uwUnderFactor;

        // Beer-Lambert water-depth attenuation: upper/mid reef luminous, seabed floor smoothly attenuated
        float uwDepthCurve = pow(uwDepth, 4.2);
        float uwPeakBoost = mix(1.48, 1.32, uUwWarmPreserve);
        float uwVertAtten = mix(uwPeakBoost, 0.70, uwDepthCurve);
        float uwEffAtten = mix(1.0, uwVertAtten, clamp(uDepthAtten * uUwDepthScale, 0.0, 1.15));
        uwEffAtten *= (1.0 + uwTopMask * uwSunLit * uwShaftPool * 0.14 * uwWaveMod);
        gl_FragColor.rgb *= uwEffAtten;

        // Stratified low-sat underwater scattering: soft warm gold near surface, calm slate-cerulean deeper/farther
        float uwNearMask = 1.0 - smoothstep(14.0, 28.0, length(cameraPosition - vOsWorldPos));
        float uwShallowWarm = smoothstep(0.88, 0.36, uwDepth) * (0.32 + 0.68 * uwSunLit) * (1.0 - uwUnderMask * 0.85) * uwNearMask * 0.075;
        gl_FragColor.rgb += vec3(0.94, 0.84, 0.56) * uwShallowWarm;
        float uwMidCoolGlow = smoothstep(0.96, 0.48, uwDepth) * (1.0 - uwUnderMask * 0.82) * (1.0 - uUwWarmPreserve * 0.78) * 0.11;
        gl_FragColor.rgb += vec3(0.24, 0.42, 0.62) * uwMidCoolGlow;
        float uwCyanAmt = pow(uwDepth, 1.35) * uUwDepthCyan * (1.0 - uUwWarmPreserve * 0.76) * uDepthAtten;
        vec3 uwDeepCol = gl_FragColor.rgb * vec3(0.84, 0.93, 1.06) + vec3(0.008, 0.016, 0.036) * uwDepth;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uwDeepCol, clamp(uwCyanAmt, 0.0, 0.26));

        // Slow coral breathing glow (0.9..1.1 slow periodic modulation, MAP-PLAN §4)
        if (uCoralBreathAmp > 0.001) {
          float breathPh = dot(vOsWorldPos.xz, vec2(0.21, 0.17));
          float breathMul = 1.0 + sin(uTime * uCoralBreathOmega + breathPh) * uCoralBreathAmp;
          gl_FragColor.rgb *= breathMul;
        }
        // Subtle active-biome light scaling (1.0 in core, darker in north/east)
        gl_FragColor.rgb *= mix(1.0, uBiomeLightMul, 0.42);
        // Material-layer per-category saturation ceiling enforced prior to distance fog (A40)
        gl_FragColor.rgb = osClampSrgbSaturation(gl_FragColor.rgb, uUwMaxSat);
        ${fireLight()}
      }
    `;

    shader.fragmentShader = decls + '\n' + shader.fragmentShader;
    const heightFogAnchor = 'float osCamDist = length(cameraPosition - vOsWorldPos);';
    const legacyFogAnchor = 'float camDist = length(cameraPosition - vOsWorldPos);';
    if (shader.fragmentShader.includes(heightFogAnchor)) {
      shader.fragmentShader = shader.fragmentShader.replace(heightFogAnchor, `${injectBlock}\n${heightFogAnchor}`);
    } else if (shader.fragmentShader.includes(legacyFogAnchor)) {
      shader.fragmentShader = shader.fragmentShader.replace(legacyFogAnchor, `${injectBlock}\n${legacyFogAnchor}`);
    } else {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `${injectBlock}\n#include <dithering_fragment>`,
      );
    }
  };
  return mat;
}

/**
 * Injects underwater Genshin-style anime cel-shading features into MeshToonMaterial:
 * - Deep underwater cerulean-indigo shadow shift & darkened undersides (Top > Side > Bottom)
 * - Soft directional wet specular sheen & luminous top-down aqua Fresnel rim light
 * - Physical Beer-Lambert vertical water-depth attenuation (deeper = darker & more cyan)
 * - Organic flowing domain-warped underwater caustics coordinated with Snell's window & god rays
 * - Unified underwater height fog & 3-layer pelagic scattering
 * - Gentle underwater current sway for seagrass/kelp
 */
export function stylizeGenshinToon(
  mat: THREE.MeshToonMaterial,
  shared: GenshinSharedUniforms,
  opts: GenshinStylizeOptions = {},
): THREE.MeshToonMaterial {
  const matClass: MaterialClassId = opts.materialClass ?? opts.colorCategory ?? 'rock';
  const preset = MATERIAL_CLASS_PRESETS[matClass];
  if (preset.doubleSided) {
    mat.side = THREE.DoubleSide;
  }
  const category: MaterialColorCategory =
    opts.colorCategory ?? (matClass === 'shell' ? 'sand' : matClass);
  const maxSat = Math.min(opts.maxSaturation ?? MATERIAL_SATURATION_CAPS[category], MATERIAL_SATURATION_CAPS[category]);
  // Enforce category saturation ceiling directly on the base Three.js material color too (A40)
  const clampedBaseHex = clampRgbHexSaturation(mat.color.getHex(), maxSat);
  mat.color.setHex(clampedBaseHex);
  mat.userData.colorCategory = category;
  mat.userData.maxSaturation = maxSat;

  const matRoughness = opts.roughness ?? preset.roughness;
  const matMetalness = opts.metalness ?? preset.metalness;
  const rimCol = new THREE.Color(clampRgbHexSaturation(opts.rimColor ?? preset.rimColor, Math.min(maxSat, 0.24)));
  const rimStr = opts.rimStrength ?? Math.min(preset.rimStrength, 0.24);
  const rimPower = opts.rimPower ?? preset.rimPower;
  const coolStr = opts.coolShadowStrength ?? 0.44;
  const specStr = opts.specStrength ?? preset.specStrength;
  const subsurfaceStr = opts.subsurfaceStrength ?? preset.subsurfaceStrength;
  const iridescenceStr = opts.iridescenceStrength ?? preset.iridescenceStrength;
  const translucencyStr = opts.translucencyStrength ?? preset.translucencyStrength;
  const grainStr = opts.painterlyGrain ?? Math.min(preset.grainStrength, 0.028);
  const fogScale = opts.fogScale ?? 1.0;
  const sway = opts.sway ?? 0;
  const swayPhase = opts.swayPhase ?? 0;
  const swayFreq = opts.swayFreq ?? 1.0;
  const hasCaustics = Boolean(opts.causticMap);
  const causticStr = opts.causticStrength ?? 0;
  const causticTint = new THREE.Color(clampRgbHexSaturation(opts.causticTint ?? 0xb8d4dc, 0.24));
  const wetSpec = opts.wetSpec ?? preset.wetSpecStrength * 0.28;
  const topBoost = opts.topBoost ?? 0.18;
  const underDarken = opts.underDarken ?? 0.50;
  const depthAttenScale = opts.depthAttenScale ?? 0.88;
  const depthCyanShift = opts.depthCyanShift ?? 0.16;
  const isSeabed = Boolean(opts.isSeabed);
  const coralBreath = Boolean(opts.coralBreath);
  const currentAligned = Boolean(opts.currentAligned);
  const shadowFloorScale = opts.shadowFloorScale ?? 1.0;

  mat.userData.materialClass = matClass;
  // Bound the vertex shader's strongest current surge and flutter at maximum blade height.
  mat.userData.maxHorizontalSway = sway * (currentAligned ? 5.65 : 2.52);
  mat.userData.materialPreset = {
    ...preset,
    roughness: matRoughness,
    metalness: matMetalness,
    rimStrength: rimStr,
    rimPower,
    specStrength: specStr,
    subsurfaceStrength: subsurfaceStr,
    iridescenceStrength: iridescenceStr,
    translucencyStrength: translucencyStr,
  };

  const uCausticStrength = { value: causticStr };
  const uCausticMap = { value: opts.causticMap ?? null };
  if (hasCaustics) {
    mat.userData.caustics = true;
    mat.userData.uCausticMap = opts.causticMap;
    mat.userData.uCausticStrength = uCausticStrength;
  }
  if (coralBreath) {
    mat.userData.coralBreath = { ...CORAL_PULSE_SPEC };
  }

  const sssStrength =
    opts.colorCategory === 'coral' ? (opts.sssStrength ?? 0.44) : opts.colorCategory === 'seagrass' ? 0.42 : 0.0;
  const sssColorHex =
    opts.colorCategory === 'coral'
      ? clampRgbHexSaturation(opts.rimColor ?? 0xf2b090, Math.min(maxSat, 0.45))
      : opts.colorCategory === 'seagrass'
        ? clampRgbHexSaturation(0x7ac284, Math.min(maxSat, 0.40))
        : 0x000000;
  const sssCol = new THREE.Color(sssColorHex);
  if (sssStrength > 0) {
    mat.userData.subsurfaceScattering = {
      enabled: true,
      viewDependent: true,
      category,
      strength: sssStrength,
      colorHex: sssColorHex,
    };
  }

  mat.customProgramCacheKey = () =>
    `os-uw-toon-v12-${matClass}-${category}-${hasCaustics ? 'caustic' : 'base'}-${isSeabed ? 'bed' : 'rock'}-${coralBreath ? 'breath' : 'std'}-${currentAligned ? 'flow' : 'sway'}-${sssStrength > 0 ? 'sss' : 'nosss'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDirWorld = shared.uSunDirWorld;
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    shader.uniforms.uDepthAtten = shared.uDepthAtten;
    shader.uniforms.uQualityLevel = shared.uQualityLevel;
    shader.uniforms.uSnellCenterXZ = shared.uSnellCenterXZ;
    shader.uniforms.uCurrentDir = shared.uCurrentDir;
    shader.uniforms.uBiomeLightMul = shared.uBiomeLightMul;
    bindUnderwaterHeightFogUniforms(shader.uniforms, shared);
    shader.uniforms.uMatRoughness = { value: matRoughness };
    shader.uniforms.uMatMetalness = { value: matMetalness };
    shader.uniforms.uMaxSaturation = { value: maxSat };
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStr };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.uniforms.uCoolShadowStr = { value: coolStr };
    shader.uniforms.uSpecStrength = { value: specStr };
    shader.uniforms.uSubsurfaceStr = { value: subsurfaceStr };
    shader.uniforms.uIridescenceStr = { value: iridescenceStr };
    shader.uniforms.uTranslucencyStr = { value: translucencyStr };
    shader.uniforms.uGrainStrength = { value: grainStr };
    shader.uniforms.uFogScale = { value: fogScale };
    shader.uniforms.uSway = { value: sway };
    shader.uniforms.uSwayPhase = { value: swayPhase };
    shader.uniforms.uSwayFreq = { value: swayFreq };
    shader.uniforms.uCurrentAligned = { value: currentAligned ? 1.0 : 0.0 };
    shader.uniforms.uCoralBreathAmp = { value: coralBreath ? (CORAL_PULSE_SPEC.maxIntensity - CORAL_PULSE_SPEC.minIntensity) * 0.5 : 0.0 };
    shader.uniforms.uCoralBreathOmega = { value: (Math.PI * 2) / CORAL_PULSE_SPEC.periodSec };
    shader.uniforms.uWetSpec = { value: wetSpec };
    shader.uniforms.uTopBoost = { value: topBoost };
    shader.uniforms.uUnderDarken = { value: underDarken };
    shader.uniforms.uDepthAttenScale = { value: depthAttenScale };
    shader.uniforms.uDepthCyanShift = { value: depthCyanShift };
    shader.uniforms.uShadowFloorScale = { value: shadowFloorScale };
    shader.uniforms.uSssStrength = { value: sssStrength };
    shader.uniforms.uSssColor = { value: sssCol };
    if (hasCaustics) {
      shader.uniforms.uCausticMap = uCausticMap;
      shader.uniforms.uCausticStrength = uCausticStrength;
      shader.uniforms.uCausticTint = { value: causticTint };
    }

    shader.vertexShader =
      `uniform float uTime;
       uniform float uSway;
       uniform float uSwayPhase;
       uniform float uSwayFreq;
       uniform float uCurrentAligned;
       uniform vec2 uCurrentDir;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;\n` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if (uSway > 0.0001) {
            float hFactor = clamp(position.y * 0.78, 0.0, 1.8);
            vec2 instXZ = vec2(modelMatrix[3].x, modelMatrix[3].z);
            #ifdef USE_INSTANCING
              instXZ += vec2(instanceMatrix[3].x, instanceMatrix[3].z);
            #endif
            float phase = position.x * 0.75 + position.z * 0.95 + instXZ.x * 0.45 + instXZ.y * 0.55 + uSwayPhase;
            if (uCurrentAligned > 0.5) {
              // Consistent downstream traveling current wave + macro ocean surge field (eliminates robotic lockstep sway)
              vec2 cDir = normalize(uCurrentDir);
              vec2 cPerp = vec2(-cDir.y, cDir.x);
              float along = dot(instXZ, cDir);
              float across = dot(instXZ, cPerp);
              float instJitter = fract(sin(dot(instXZ, vec2(127.1, 311.7))) * 43758.5453) * 6.2831;
              float macroSurge = 0.72 + 0.42 * sin(uTime * 0.62 - along * 0.16 + across * 0.11);
              float wave1 = sin(uTime * 1.42 * uSwayFreq - along * 0.46 + position.y * 1.35 + instJitter * 0.5 + uSwayPhase);
              float wave2 = sin(uTime * 2.35 * uSwayFreq - along * 0.82 + phase * 0.42 + instJitter) * 0.34;
              float push = (0.50 + 0.55 * wave1 + wave2) * macroSurge * uSway * hFactor * hFactor;
              float flutter = cos(uTime * 1.15 * uSwayFreq - along * 0.38 + phase * 0.52 + instJitter * 0.7) * uSway * 0.28 * hFactor;
              transformed.x += cDir.x * push + cPerp.x * flutter;
              transformed.z += cDir.y * push + cPerp.y * flutter;
            } else {
              transformed.x += (sin(uTime * 1.15 * uSwayFreq + phase) + 0.4 * sin(uTime * 0.68 * uSwayFreq + phase * 1.6)) * uSway * hFactor;
              transformed.z += (cos(uTime * 0.92 * uSwayFreq + phase * 1.2) + 0.35 * cos(uTime * 0.55 * uSwayFreq + phase * 0.8)) * uSway * 0.78 * hFactor;
            }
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

    const causticUniformDecl = hasCaustics
      ? `uniform sampler2D uCausticMap;\nuniform float uCausticStrength;\nuniform vec3 uCausticTint;\n${ProjectedCaustics}`
      : '';

    const causticCode = hasCaustics
      ? `{
          float waterDepth = max(0.6, uWaterSurfaceY - vOsWorldPos.y);
          // Physical Beer-Lambert depth attenuation: crisp Voronoi filaments in shallow light, softening deeper
          float depthAtten = clamp(exp(-max(0.0, waterDepth - 7.5) * 0.085), 0.30, 1.15);
          float shallowFocus = clamp(1.0 - (waterDepth - 6.0) / 13.0, 0.0, 1.0);
          float cTotal = projectedCaustic(uCausticMap, uwSurfHit, waterDepth, uTime, shallowFocus);
          float upFacing = smoothstep(0.24, 0.78, osN.y);
          float distFade = 1.0 - smoothstep(14.0, 34.0, length(cameraPosition - vOsWorldPos));
          float snellBoost = 0.52 + 0.55 * uwShaftPool * uwWaveMod;
          vec3 depthCausticTint = mix(uCausticTint * vec3(0.84, 0.96, 1.08), uCausticTint, shallowFocus);
          vec3 cAdd = depthCausticTint * cTotal * uCausticStrength * min(depthAtten * snellBoost, 0.85) * upFacing * (0.28 + 0.72 * distFade) * smoothstep(0.29, 0.80, sunLit);
          gl_FragColor.rgb += cAdd / (vec3(1.0) + cAdd * 0.90);
        }`
      : '';

    const seabedDapple = isSeabed
      ? `// Non-uniform underwater seabed: dappled sunlit Snell clearing + deeper attenuated foreground & outer margins
         float fgEdgeDark = smoothstep(-1.0, 8.5, vOsWorldPos.z) * 0.16;
         float sideDark = smoothstep(3.4, 11.0, abs(vOsWorldPos.x + 0.4)) * 0.11;
         float poolLift = mix(0.32, 0.46, uwShaftPool * uwWaveMod);
         gl_FragColor.rgb *= clamp(poolLift - fgEdgeDark - sideDark, 0.21, 0.49);
         // Clean warm wet-sand balance matching REF5/REF6 (neutral warm sand without olive shift)
         gl_FragColor.rgb *= vec3(1.06, 0.96, 0.93);`
      : '';

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform float uWaterSurfaceY;
       uniform float uDepthAtten;
       uniform float uQualityLevel;
       uniform vec2 uSnellCenterXZ;
       ${UNDERWATER_HEIGHT_FOG_UNIFORM_DECL}
       uniform float uMatRoughness;
       uniform float uMatMetalness;
       uniform float uMaxSaturation;
       uniform vec3 uRimColor;
       uniform float uRimStrength;
       uniform float uRimPower;
       uniform float uCoolShadowStr;
       uniform float uSpecStrength;
       uniform float uSubsurfaceStr;
       uniform float uIridescenceStr;
       uniform float uTranslucencyStr;
       uniform float uGrainStrength;
       uniform float uFogScale;
       uniform float uWetSpec;
       uniform float uTopBoost;
       uniform float uUnderDarken;
       uniform float uDepthAttenScale;
       uniform float uDepthCyanShift;
       uniform float uShadowFloorScale;
       uniform float uBiomeLightMul;
       uniform float uCoralBreathAmp;
       uniform float uCoralBreathOmega;
       uniform float uSssStrength;
       uniform vec3 uSssColor;
       ${causticUniformDecl}
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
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
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           diffuseColor.rgb = osClampSrgbSaturation(diffuseColor.rgb, uMaxSaturation);`,
        )
        .replace(
        '#include <dithering_fragment>',
        `vec3 osN = gl_FrontFacing ? normalize(vOsWorldNormal) : -normalize(vOsWorldNormal);
         vec3 osViewDirW = normalize(cameraPosition - vOsWorldPos);
         vec3 uwSunDir = normalize(uSunDirWorld);
         float osNdl = dot(osN, uwSunDir);
         float directLuma = dot(reflectedLight.directDiffuse, vec3(0.30, 0.59, 0.11));
         float directWarm = max(0.0, reflectedLight.directDiffuse.r - reflectedLight.directDiffuse.b * 0.45);
         float castVis = smoothstep(0.03, 0.24, directWarm + directLuma * 0.28);
         float sunLit = smoothstep(-0.12, 0.36, osNdl) * mix(0.24, 1.0, castVis);
         float shadowMask = 1.0 - sunLit;
         float uwTopMask = smoothstep(0.24, 0.84, osN.y);
         float uwUnderMask = smoothstep(0.08, -0.52, osN.y);
         float uwDepth = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);

         // Coordinated overhead Snell-window & golden light-shaft pool projection
         vec2 uwSurfHit = vOsWorldPos.xz + uwSunDir.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(uwSunDir.y, 0.30));
         float uwPoolDist = length((uwSurfHit - uSnellCenterXZ) * vec2(0.095, 0.075));
         float uwShaftPool = exp(-uwPoolDist * uwPoolDist * 0.95);
         float uwWaveMod = uQualityLevel >= 0.5
           ? (0.88 + 0.12 * sin(uwSurfHit.x * 0.55 + uTime * 0.65) * cos(uwSurfHit.y * 0.48 - uTime * 0.52))
           : 0.94;

         // Low-saturation cool blue-violet shadow shift (warm-gold key vs cool slate-indigo shadow, A39+A40; preserves A38 ② dark fg floor)
         float osShLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
         vec3 osShDesat = mix(vec3(osShLuma), gl_FragColor.rgb, 0.78);
         vec3 coolShadowTint = osShDesat * vec3(0.58, 0.68, 1.08) + vec3(0.012, 0.018, 0.064) * uShadowFloorScale;
         gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * uCoolShadowStr);

         // Clear top-down directionality: sunlit warm tops brightest, cool undersides darkest
         float uwShallowLift = mix(1.0, 1.28, 1.0 - uwDepth);
         gl_FragColor.rgb *= 1.0 + uwTopMask * sunLit * uTopBoost * uwShallowLift;
         gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.44, 0.50, 0.74), uwUnderMask * uUnderDarken);

         // Smooth continuous painterly brushstroke variation (zero quantized voxel grid stripes! #03)
         float brush = (osSmoothNoise(vOsWorldPos.xz * 2.4 + vec2(vOsWorldPos.y * 1.7, -vOsWorldPos.y * 1.1)) - 0.5) * 2.0;
         gl_FragColor.rgb *= (1.0 + brush * uGrainStrength);

         // View-dependent underwater subsurface translucency for corals & double-sided seagrass blades (#04)
         if (uSssStrength > 0.001) {
           vec3 sssNormal = gl_FrontFacing ? osN : -osN;
           vec3 sssHalf = normalize(uwSunDir + sssNormal * 0.38);
           float sssBack = pow(clamp(dot(osViewDirW, -sssHalf), 0.0, 1.0), 2.6);
           float sssWrap = clamp((dot(sssNormal, uwSunDir) + 0.45) / 1.45, 0.0, 1.0);
           float sssGrazing = 0.42 + 0.58 * pow(1.0 - abs(dot(sssNormal, osViewDirW)), 1.6);
           float sssTerm = (sssBack * 0.80 + sssWrap * 0.28) * sssGrazing * uSssStrength;
           gl_FragColor.rgb += uSssColor * sssTerm * (0.65 + 0.35 * uwShallowLift);
         }

         // Per-class roughness/metalness-driven warm golden underwater specular highlight (matte coral vs sharp low-roughness shell!)
         vec3 osHalf = normalize(uwSunDir + osViewDirW);
         float clsSpecPow = mix(54.0, 9.0, clamp(uMatRoughness, 0.08, 0.98));
         float clsSpecAmt = pow(max(dot(osN, osHalf), 0.0), clsSpecPow);
         float osSpec = smoothstep(0.46, 0.90, clsSpecAmt) * uSpecStrength * mix(1.38, 0.42, uMatRoughness) * sunLit;
         vec3 clsSpecCol = mix(vec3(0.98, 0.90, 0.72), gl_FragColor.rgb * 1.15 + vec3(0.18), clamp(uMatMetalness * 1.2, 0.0, 0.75));
         gl_FragColor.rgb += clsSpecCol * osSpec;

         // Broad wet-sand glisten reflection from overhead golden sunlit surface
         if (uWetSpec > 0.001) {
           float wetFres = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.0);
           float rippleGlint = 0.72 + 0.28 * sin(vOsWorldPos.x * 0.9 + vOsWorldPos.z * 0.7 + uTime * 1.25);
           gl_FragColor.rgb += vec3(0.98, 0.90, 0.70) * wetFres * uWetSpec * rippleGlint * uwShaftPool * smoothstep(0.4, 0.9, osN.y) * sunLit;
         }

         // Restrained grazing warm-golden rim light shaped by per-class uRimPower & uRimStrength (tight Fresnel prevents neon halo)
         float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
         float topRimBias = mix(0.28, 1.16, smoothstep(0.08, 0.78, osN.y));
         float osRim = pow(1.0 - osNdv, max(1.6, uRimPower)) * smoothstep(0.54, 0.95, 1.0 - osNdv) * (0.28 + 0.72 * sunLit) * topRimBias * uRimStrength * uwShallowLift;
         vec3 goldenRim = mix(uRimColor, vec3(0.98, 0.90, 0.70), sunLit * 0.45);
         gl_FragColor.rgb += goldenRim * osRim;

         // A38 ③ Coral matte subsurface scattering (fallback when explicit #04 uSssStrength is unset)
         if (uSssStrength <= 0.001 && uSubsurfaceStr > 0.001) {
           float sssWrap = clamp((osNdl + 0.55) / 1.55, 0.0, 1.0);
           float sssBack = pow(clamp(dot(osViewDirW, -uwSunDir + osN * 0.48), 0.0, 1.0), 2.3);
           vec3 sssCol = gl_FragColor.rgb * vec3(1.14, 0.96, 0.86) + vec3(0.025, 0.014, 0.008) * uShadowFloorScale;
           gl_FragColor.rgb += sssCol * (sssBack * 0.38 + sssWrap * (1.0 - osNdv) * 0.24) * uSubsurfaceStr * uwShallowLift;
         }

         // A38 ③ Shell thin-film nacre iridescence (delicate pearlescent rainbow interference, low-sat)
         if (uIridescenceStr > 0.001) {
           float iriPh = (1.0 - osNdv) * 2.15 + dot(vOsWorldPos.xz, vec2(0.42, 0.36));
           vec3 rawNacre = 0.55 + 0.45 * cos(6.28318 * (iriPh + vec3(0.0, 0.33, 0.67)));
           vec3 nacre = mix(vec3(0.72), rawNacre, 0.42);
           float iriFres = pow(1.0 - osNdv, 1.85) * (0.45 + 0.55 * sunLit);
           gl_FragColor.rgb += nacre * iriFres * uIridescenceStr * 0.40;
         }

         // A38 ③ Seagrass double-sided backlit leaf translucency (muted natural sage-gold)
         if (uTranslucencyStr > 0.001) {
           float backView = pow(clamp(dot(osViewDirW, -uwSunDir + osN * 0.34), 0.0, 1.0), 2.0);
           float backFaceLift = gl_FrontFacing ? 0.12 : 0.36;
           vec3 leafGlow = gl_FragColor.rgb * vec3(1.08, 1.22, 0.84) + vec3(0.015, 0.036, 0.012) * uShadowFloorScale;
           gl_FragColor.rgb += leafGlow * (backView * 0.46 + backFaceLift * (0.35 + 0.65 * sunLit)) * uTranslucencyStr * 0.38;
         }

         // Stratified low-sat vertical depth attenuation (near surface warm & bright, mid ridges calm cerulean, seabed attenuated)
         float uwNearMask = 1.0 - smoothstep(14.0, 28.0, length(cameraPosition - vOsWorldPos));
         float uwDepthCurve = pow(uwDepth, 4.0);
         float uwVertAtten = mix(1.66, 0.66, uwDepthCurve);
         gl_FragColor.rgb *= mix(1.0, uwVertAtten, clamp(uDepthAtten * uDepthAttenScale, 0.0, 1.22));
         float uwShallowWarm = smoothstep(0.86, 0.32, uwDepth) * (0.35 + 0.65 * sunLit) * (1.0 - uwUnderMask * 0.85) * uwNearMask * 0.075 * uShadowFloorScale;
         gl_FragColor.rgb += vec3(0.94, 0.84, 0.56) * uwShallowWarm;
         float uwMidCoolLift = smoothstep(0.95, 0.42, uwDepth) * (1.0 - uwUnderMask * 0.80) * 0.095 * uShadowFloorScale;
         gl_FragColor.rgb += vec3(0.22, 0.40, 0.60) * uwMidCoolLift;
         float uwCyanDepth = pow(uwDepth, 1.25) * uDepthCyanShift * uDepthAtten;
         vec3 uwCyanCol = gl_FragColor.rgb * vec3(0.82, 0.93, 1.07) + vec3(0.008, 0.018, 0.044) * uwDepth * uShadowFloorScale;
         gl_FragColor.rgb = mix(gl_FragColor.rgb, uwCyanCol, clamp(uwCyanDepth, 0.0, 0.32));

         ${seabedDapple}
         ${causticCode}

         // Slow coral breathing bioluminescent cycle (0.9..1.1, MAP-PLAN §4)
         if (uCoralBreathAmp > 0.001) {
           float cBreathPh = dot(vOsWorldPos.xz, vec2(0.22, 0.19));
           float cBreath = 1.0 + sin(uTime * uCoralBreathOmega + cBreathPh) * uCoralBreathAmp;
           gl_FragColor.rgb *= cBreath;
           gl_FragColor.rgb += uRimColor * max(0.0, cBreath - 0.94) * 0.14 * osRim;
         }
         gl_FragColor.rgb *= mix(1.0, uBiomeLightMul, 0.38);

         // Material-layer per-category saturation ceiling enforced prior to distance desaturation & fog (A40)
         gl_FragColor.rgb = osClampSrgbSaturation(gl_FragColor.rgb, uMaxSaturation);

         // Unified underwater height fog + 8%/20m distance desaturation + 3-layer pelagic scattering
         ${buildUnderwaterHeightFogGlsl({
           fogScaleExpr: 'uFogScale',
           midStrength: 0.24,
           midClamp: 0.36,
           farStrength: 0.54,
           farClamp: 0.72,
           heightScale: 1.0,
         })}
         #include <dithering_fragment>`,
      );
  };
  return mat;
}

export interface StratifiedRockOptions {
  /** Base dark & light rock tones in linear/sRGB-calibrated color */
  darkColor: number;
  lightColor: number;
  /** Weathered convex edge-wear mineral highlight color */
  edgeWearColor?: number;
  edgeWearStrength?: number;
  /** Subtle top-facing olive moss/sediment blend color & strength */
  mossColor?: number;
  mossStrength?: number;
  /** World-space triplanar texture tiling scale */
  triplanarScale?: number;
  /** Geological strata layering frequency & contrast */
  strataFreq?: number;
  strataStrength?: number;
  /** Normal detail relief intensity */
  normalStrength?: number;
  /** Crevice & concave curvature AO strength */
  creviceAoStrength?: number;
  /** Per-rock/per-instance color temperature & brightness variation */
  colorVariation?: number;
  /** Roughness-modulated specular strength */
  specStrength?: number;
  /** Cool underwater indigo cel-shadow shift */
  coolShadowStrength?: number;
  rimColor?: number;
  rimStrength?: number;
  fogScale?: number;
  causticMap?: THREE.Texture;
  causticStrength?: number;
  causticTint?: number;
  /** Whether geometry provides per-vertex `aRockInfo` (curvature, creviceAO, strata, height01) */
  hasRockInfo?: boolean;
  /** Blend ratio toward sandstone texture (0 = coastal rock, 1 = mossy sandstone) */
  sandstoneMix?: number;
  vertexColors?: boolean;
  /** Top-down underwater lighting & depth attenuation (merged from os-light) */
  topBoost?: number;
  topRimStrength?: number;
  underDarken?: number;
  depthAttenScale?: number;
  depthCyanShift?: number;
  warmPreserve?: number;
  shadowFloorScale?: number;
  deepFaceLift?: number;
  /** Water-polished gravel and limestone, with small dissolution pits. */
  wetGravel?: boolean;
  side?: THREE.Side;
}

/**
 * World-space Triplanar Stratified Underwater Rock Material (Genshin/REF5/REF6 sculpted geology):
 * - Multi-scale triplanar normal mapping (macro strata + CC0 coast_land_rocks_01 + fine mineral grain)
 * - Curvature-driven crevice AO (baked 1-ring Laplacian curvature + screen-space normal derivative + ARM AO)
 * - Weathered convex edge-wear highlight along ridges and bevels
 * - Per-instance & intra-rock color, mineral-strata, moss-cap, and roughness variation (ARM roughness)
 * - Zero low-poly crystal flat-color look!
 */
export function createStratifiedRockMaterial(
  grad: THREE.DataTexture,
  shared: GenshinSharedUniforms,
  opts: StratifiedRockOptions,
): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: 0xffffff,
    gradientMap: grad,
    vertexColors: opts.vertexColors ?? true,
    side: opts.side ?? THREE.FrontSide,
  });

  const hasRockInfo = opts.hasRockInfo ?? true;
  const hasCaustics = Boolean(opts.causticMap) && (opts.causticStrength ?? 0) > 0.001;
  const rockCap = MATERIAL_SATURATION_CAPS.rock;
  const darkHex = clampRgbHexSaturation(opts.darkColor, rockCap);
  const lightHex = clampRgbHexSaturation(opts.lightColor, rockCap);
  const edgeHex = clampRgbHexSaturation(opts.edgeWearColor ?? 0xd2dae4, Math.min(rockCap, 0.20));
  const mossHex = clampRgbHexSaturation(opts.mossColor ?? 0x627452, rockCap);
  const rimHex = clampRgbHexSaturation(opts.rimColor ?? 0xb8cad8, Math.min(rockCap, 0.22));
  const darkCol = new THREE.Color(darkHex);
  const lightCol = new THREE.Color(lightHex);
  const edgeCol = new THREE.Color(edgeHex);
  const mossCol = new THREE.Color(mossHex);
  const rimCol = new THREE.Color(rimHex);
  const causticTint = new THREE.Color(clampRgbHexSaturation(opts.causticTint ?? 0xb4cdd6, 0.22));
  mat.userData.colorCategory = 'rock' as MaterialColorCategory;
  mat.userData.maxSaturation = rockCap;
  mat.userData.paletteHexes = [darkHex, lightHex, edgeHex, mossHex];

  const uCausticStrength = { value: opts.causticStrength ?? 0 };
  if (hasCaustics) {
    mat.userData.caustics = true;
    mat.userData.uCausticMap = opts.causticMap;
    mat.userData.uCausticStrength = uCausticStrength;
  }
  mat.userData.materialClass = 'rock' satisfies MaterialClassId;
  mat.userData.materialPreset = {
    ...MATERIAL_CLASS_PRESETS.rock,
    creviceAoStrength: opts.creviceAoStrength ?? MATERIAL_CLASS_PRESETS.rock.creviceAoStrength,
    rimStrength: opts.rimStrength ?? MATERIAL_CLASS_PRESETS.rock.rimStrength,
    specStrength: opts.specStrength ?? MATERIAL_CLASS_PRESETS.rock.specStrength,
  };
  mat.userData.rockShader = {
    triplanar: true,
    strataLayers: true,
    curvatureAo: true,
    edgeWear: true,
    roughnessVariation: true,
  };

  mat.customProgramCacheKey = () =>
    `os-stratified-rock-v3-${hasRockInfo ? 'info' : 'ss'}-${hasCaustics ? 'c' : 'n'}-${opts.vertexColors !== false ? 'vc' : 'nc'}${opts.deepFaceLift ? '-deep-face' : ''}${opts.wetGravel ? '-gravel' : ''}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFireLight = shared.uFireLight;
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDirWorld = shared.uSunDirWorld;
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    shader.uniforms.uDepthAtten = shared.uDepthAtten;
    shader.uniforms.uQualityLevel = shared.uQualityLevel;
    shader.uniforms.uSnellCenterXZ = shared.uSnellCenterXZ;
    shader.uniforms.uRockDiff = shared.uRockDiff;
    shader.uniforms.uRockNor = shared.uRockNor;
    shader.uniforms.uRockArm = shared.uRockArm;
    shader.uniforms.uStoneDiff = shared.uStoneDiff;
    shader.uniforms.uStoneNor = shared.uStoneNor;
    shader.uniforms.uStoneArm = shared.uStoneArm;
    bindUnderwaterHeightFogUniforms(shader.uniforms, shared);
    shader.uniforms.uMaxSaturation = { value: rockCap };

    shader.uniforms.uRockDarkCol = { value: darkCol };
    shader.uniforms.uRockLightCol = { value: lightCol };
    shader.uniforms.uRockEdgeCol = { value: edgeCol };
    shader.uniforms.uRockEdgeStr = { value: opts.edgeWearStrength ?? 0.24 };
    shader.uniforms.uRockMossCol = { value: mossCol };
    shader.uniforms.uRockMossStr = { value: opts.mossStrength ?? 0.26 };
    shader.uniforms.uTriScale = { value: opts.triplanarScale ?? 0.42 };
    shader.uniforms.uStrataFreq = { value: opts.strataFreq ?? 2.35 };
    shader.uniforms.uStrataStr = { value: opts.strataStrength ?? 0.28 };
    shader.uniforms.uNorStr = { value: opts.normalStrength ?? 0.68 };
    shader.uniforms.uCreviceStr = { value: opts.creviceAoStrength ?? MATERIAL_CLASS_PRESETS.rock.creviceAoStrength };
    shader.uniforms.uColorVar = { value: opts.colorVariation ?? 0.14 };
    shader.uniforms.uSpecStr = { value: opts.specStrength ?? MATERIAL_CLASS_PRESETS.rock.specStrength };
    shader.uniforms.uCoolShadow = { value: opts.coolShadowStrength ?? 0.44 };
    shader.uniforms.uRimCol = { value: rimCol };
    shader.uniforms.uRimStr = { value: opts.rimStrength ?? MATERIAL_CLASS_PRESETS.rock.rimStrength };
    shader.uniforms.uRockRoughness = { value: MATERIAL_CLASS_PRESETS.rock.roughness };
    shader.uniforms.uRimPower = { value: MATERIAL_CLASS_PRESETS.rock.rimPower };
    shader.uniforms.uFogScale = { value: opts.fogScale ?? 1.0 };
    shader.uniforms.uSandstoneMix = { value: opts.sandstoneMix ?? 0.28 };
    shader.uniforms.uUwTopBoost = { value: opts.topBoost ?? 0.22 };
    shader.uniforms.uUwTopRim = { value: opts.topRimStrength ?? 0.30 };
    shader.uniforms.uUwUnderDarken = { value: opts.underDarken ?? 0.56 };
    shader.uniforms.uUwDepthScale = { value: opts.depthAttenScale ?? 0.90 };
    shader.uniforms.uUwDepthCyan = { value: opts.depthCyanShift ?? 0.26 };
    shader.uniforms.uUwWarmPreserve = { value: opts.warmPreserve ?? 0.0 };
    shader.uniforms.uShadowFloorScale = { value: opts.shadowFloorScale ?? 1.0 };
    if (opts.deepFaceLift) shader.uniforms.uDeepFaceLift = { value: opts.deepFaceLift };
    if (hasCaustics) {
      shader.uniforms.uCausticMap = { value: opts.causticMap };
      shader.uniforms.uCausticStrength = uCausticStrength;
      shader.uniforms.uCausticTint = { value: causticTint };
    }

    const attrDecl = hasRockInfo ? `attribute vec4 aRockInfo;\n` : '';
    const rockInfoAssign = hasRockInfo ? `vRockInfo = aRockInfo;` : `vRockInfo = vec4(0.0, 0.88, 0.5, 0.5);`;

    shader.vertexShader =
      `${attrDecl}
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec4 vRockInfo;
       varying float vInstSeed;
       ${OS_SAT_CLAMP_GLSL}\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 osWp = vec4(transformed, 1.0);
         vec3 instOrigin = vec3(modelMatrix[3].xyz);
         #ifdef USE_INSTANCING
           osWp = instanceMatrix * osWp;
           instOrigin = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
         #endif
         osWp = modelMatrix * osWp;
         vOsWorldPos = osWp.xyz;
         ${opts.wetGravel ? 'vOsWorldNormal = transformDirectionByInverseViewMatrix(transformedNormal, viewMatrix);' : `
         vec3 osWn = objectNormal;
         #ifdef USE_INSTANCING
           osWn = mat3(instanceMatrix) * osWn;
         #endif
         vOsWorldNormal = normalize(mat3(modelMatrix) * osWn);`}
         ${rockInfoAssign}
         vInstSeed = fract(sin(dot(floor(instOrigin.xz * 2.0 + 0.5), vec2(127.1, 311.7))) * 43758.5453);`,
      );

    const causticDecl = hasCaustics
      ? `uniform sampler2D uCausticMap;\nuniform float uCausticStrength;\nuniform vec3 uCausticTint;\n${ProjectedCaustics}`
      : '';

    const causticSnippet = hasCaustics
      ? `{
          vec3 sDirR = normalize(uSunDirWorld);
          float rDepth = max(0.6, uWaterSurfaceY - vOsWorldPos.y);
          float depthAtten = clamp(exp(-max(0.0, rDepth - 7.0) * 0.068), 0.34, 1.12);
          float shallowF = clamp(1.0 - (rDepth - 5.5) / 14.0, 0.0, 1.0);
          vec2 surfaceXZ = vOsWorldPos.xz + sDirR.xz * (rDepth / max(sDirR.y, 0.35));
          float cWeb = projectedCaustic(uCausticMap, surfaceXZ, rDepth, uTime, shallowF);
          float upFace = smoothstep(0.24, 0.76, osN.y);
          float distFade = 1.0 - smoothstep(14.0, 34.0, length(cameraPosition - vOsWorldPos));
          vec3 dTint = mix(uCausticTint * vec3(0.94, 0.88, 0.72), uCausticTint * vec3(1.10, 0.96, 0.74), shallowF);
          vec3 cAdd = dTint * cWeb * uCausticStrength * min(depthAtten, 0.85) * upFace * (0.30 + 0.70 * distFade) * smoothstep(0.29, 0.84, sunLit);
          gl_FragColor.rgb += cAdd / (vec3(1.0) + cAdd * 0.85);
        }`
      : '';

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform float uWaterSurfaceY;
       uniform vec4 uFireLight;
       uniform float uDepthAtten;
       uniform float uQualityLevel;
       uniform vec2 uSnellCenterXZ;
       uniform sampler2D uRockDiff;
       uniform sampler2D uRockNor;
       uniform sampler2D uRockArm;
       uniform sampler2D uStoneDiff;
       uniform sampler2D uStoneNor;
       uniform sampler2D uStoneArm;
       ${UNDERWATER_HEIGHT_FOG_UNIFORM_DECL}
       uniform float uMaxSaturation;
       uniform vec3 uRockDarkCol;
       uniform vec3 uRockLightCol;
       uniform vec3 uRockEdgeCol;
       uniform float uRockEdgeStr;
       uniform vec3 uRockMossCol;
       uniform float uRockMossStr;
       uniform float uTriScale;
       uniform float uStrataFreq;
       uniform float uStrataStr;
       uniform float uNorStr;
       uniform float uCreviceStr;
       uniform float uColorVar;
       uniform float uSpecStr;
       uniform float uCoolShadow;
       uniform vec3 uRimCol;
       uniform float uRimStr;
       uniform float uRockRoughness;
       uniform float uRimPower;
       uniform float uFogScale;
       uniform float uSandstoneMix;
       uniform float uUwTopBoost;
       uniform float uUwTopRim;
       uniform float uUwUnderDarken;
       uniform float uUwDepthScale;
       uniform float uUwDepthCyan;
       uniform float uUwWarmPreserve;
       uniform float uShadowFloorScale;
       ${causticDecl}
       ${opts.deepFaceLift ? 'uniform float uDeepFaceLift;' : ''}
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec4 vRockInfo;
       varying float vInstSeed;
       ${OS_SAT_CLAMP_GLSL}

       float rkHash(vec2 p) {
         return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
       }
       ${opts.wetGravel ? /* glsl */ `
       // A recessed centre and a worn lip. Fade the pits before they alias.
       // Return height and its UV gradient together. Differentiating a filtered
       // height again would take a second derivative of fwidth on mobile GPUs.
       vec3 mineralPit(vec2 uv) {
         vec2 cell = floor(uv);
         vec2 jitter = vec2(rkHash(cell), rkHash(cell + 7.1)) - 0.5;
         vec2 delta = fract(uv) - 0.5 - 0.48 * jitter;
         float r = length(delta);
         float size = 0.045 + 0.16 * rkHash(cell + 1.6);
         float fade = 1.0 - smoothstep(0.10, 0.56, length(fwidth(uv)));
         vec2 t = clamp((r / size - vec2(0.0, 0.73)) / vec2(1.0, 0.57), 0.0, 1.0);
         float height = dot(t * t * (3.0 - 2.0 * t), vec2(1.0, -0.4)) - 0.6;
         float slope = dot(6.0 * t * (1.0 - t), vec2(1.0, -0.4 / 0.57)) / size;
         return vec3(height, delta * (slope / max(r, 0.0001))) * fade;
       }` : ''}
       float rkNoise(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(rkHash(i), rkHash(i + vec2(1.0, 0.0)), f.x),
           mix(rkHash(i + vec2(0.0, 1.0)), rkHash(i + vec2(1.0, 1.0)), f.x),
           f.y
         );
       }
       float rkFbm(vec2 p) {
         float v = 0.0;
         float a = 0.5;
         mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
         for (int i = 0; i < 3; i++) {
           v += a * rkNoise(p);
           p = rot * p * 2.04 + vec2(2.3, -1.7);
           a *= 0.5;
         }
         return v;
       }
       vec3 sampleTriColor(sampler2D tex, vec3 p, vec3 blendW, float sc) {
         vec3 cx = texture2D(tex, p.zy * sc).rgb;
         vec3 cy = texture2D(tex, p.xz * sc).rgb;
         vec3 cz = texture2D(tex, p.xy * sc).rgb;
         return cx * blendW.x + cy * blendW.y + cz * blendW.z;
       }
       // World-space Whiteout triplanar normal perturbation
       vec3 sampleTriNormal(sampler2D norTex, vec3 p, vec3 nW, vec3 blendW, float sc, float str) {
         vec3 tx = texture2D(norTex, p.zy * sc).xyz * 2.0 - 1.0;
         vec3 ty = texture2D(norTex, p.xz * sc).xyz * 2.0 - 1.0;
         vec3 tz = texture2D(norTex, p.xy * sc).xyz * 2.0 - 1.0;
         tx.xy *= str;
         ty.xy *= str;
         tz.xy *= str;
         vec3 nx = vec3(nW.x, tx.y + nW.y, tx.x * sign(nW.x) + nW.z);
         vec3 ny = vec3(ty.x + nW.x, nW.y, ty.y * sign(nW.y) + nW.z);
         vec3 nz = vec3(tz.x * sign(nW.z) + nW.x, tz.y + nW.y, nW.z);
         return normalize(nx * blendW.x + ny * blendW.y + nz * blendW.z);
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           vec3 triGeomN = normalize(vOsWorldNormal);
           vec3 triW = pow(abs(triGeomN), vec3(4.0));
           triW /= max(triW.x + triW.y + triW.z, 0.0001);

           // Multi-scale triplanar CC0 rock & sandstone albedo + ARM (AO/Roughness)
           vec3 wpShift = vOsWorldPos + vec3(vInstSeed * 7.3, vInstSeed * 2.1, -vInstSeed * 5.9);
           ${opts.deepFaceLift ? `// Bend all PBR samples together to break up the repeating cliff texture.
           vec2 fault = vec2(wpShift.x * 0.8 + wpShift.z * 0.6, wpShift.y);
           wpShift += (vec3(rkNoise(fault * 0.46), rkNoise(fault * 0.31), rkNoise(fault * 0.52)) - 0.5) * 1.65;` : ''}
           vec3 rkRawA = sampleTriColor(uRockDiff, wpShift, triW, uTriScale);
           vec3 rkRawB = sampleTriColor(uRockDiff, wpShift * 2.35 + vec3(3.1), triW, uTriScale);
           vec3 stRaw  = sampleTriColor(uStoneDiff, wpShift, triW, uTriScale * 1.18);
           vec3 rkArm  = sampleTriColor(uRockArm, wpShift, triW, uTriScale);
           vec3 stArm  = sampleTriColor(uStoneArm, wpShift, triW, uTriScale * 1.18);

           vec3 mixRaw = mix(mix(rkRawA, rkRawB, 0.42), stRaw, uSandstoneMix);
           float texVal = dot(mixRaw, vec3(0.30, 0.59, 0.11));
           float texDetail = dot(rkRawB, vec3(0.30, 0.59, 0.11));
           float texAo = mix(rkArm.r, stArm.r, uSandstoneMix);

           // Geological sedimentary bedding strata + vertical sea-cliff erosion fluting + fracture crevices
           float macroMottle = rkFbm(vOsWorldPos.xz * 0.45 + vec2(vOsWorldPos.y * 0.28 + vInstSeed * 6.0, -vInstSeed * 4.0));
           float fineMottle = rkFbm(vOsWorldPos.xz * 1.45 - vec2(vOsWorldPos.y * 0.72, vInstSeed * 3.0));
           float strataWarp = macroMottle * 1.65 + fineMottle * 0.52;
           float strataPh = vOsWorldPos.y * uStrataFreq + (vOsWorldPos.x * 0.22 - vOsWorldPos.z * 0.18) + strataWarp;
           float strataBand = 0.5 + 0.5 * sin(strataPh * 3.14159);
           float strataCrease = pow(max(0.0, 1.0 - abs(sin(strataPh * 3.14159))), 4.5);
           // Vertical fault/fluting channels break up tall steep cliff walls so they never flatten into monochrome slabs
           float vertFlutePh = (vOsWorldPos.x * 0.62 + vOsWorldPos.z * 0.58) * max(0.35, uStrataFreq * 0.65) + macroMottle * 2.4;
           float vertFlute = (1.0 - abs(sin(vertFlutePh * 3.14159))) * (1.0 - abs(triGeomN.y) * 0.75);
           float vertCrease = pow(clamp(1.0 - vertFlute, 0.0, 1.0), 4.0) * (1.0 - abs(triGeomN.y) * 0.7);

           // Stylized geological color palette modulated by dual-scale texture value, strata bands & vertical fluting
           float toneT = clamp(
             texVal * 0.92 + texDetail * 0.34 + (strataBand - 0.5) * (uStrataStr * 1.18) + (vertFlute - 0.5) * 0.22 + (macroMottle - 0.5) * 0.28,
             0.0,
             1.0
           );
           vec3 rockBase = mix(uRockDarkCol, uRockLightCol, toneT);
           // Subtle per-rock & intra-rock mineral hue variation (cooler slate vs warmer dusty ochre vein)
           float tempShift = (vInstSeed - 0.5) * 2.0 * uColorVar + (fineMottle - 0.5) * 0.12;
           rockBase *= vec3(1.0 + tempShift * 0.55, 1.0 + tempShift * 0.18, 1.0 - tempShift * 0.48);
           // Preserve crisp mineral grain & ledge contrast from CC0 photo texture
           rockBase *= mix(0.80, 1.22, clamp(texVal * 0.85 + texDetail * 0.55, 0.0, 1.0));

           // Top-facing seabed moss / sediment accumulation in sheltered pockets (REF5/REF6!)
           float mossPocket = smoothstep(0.46, 0.86, triGeomN.y) * smoothstep(0.40, 0.74, macroMottle * 0.65 + fineMottle * 0.35);
           rockBase = mix(rockBase, uRockMossCol * (0.78 + 0.40 * texVal), mossPocket * uRockMossStr);

           // Crevice AO darkening (baked concave curvature + strata seam + vertical fissure + CC0 ARM AO, never pitch-black!)
           float bakedAo = mix(1.0, vRockInfo.y, 0.82);
           float creviceDark = clamp(bakedAo * mix(1.0, texAo, 0.58) * (1.0 - strataCrease * 0.26 - vertCrease * 0.20), 0.46, 1.0);
           rockBase *= mix(1.0, creviceDark, uCreviceStr * 1.25);

           ${opts.wetGravel ? /* glsl */ `
             vec3 pores = wpShift * 28.0;
             vec3 pitX = triW.x * mineralPit(pores.zy);
             vec3 pitY = triW.y * mineralPit(pores.xz);
             vec3 pitZ = triW.z * mineralPit(pores.xy);
             float pit = pitX.x + pitY.x + pitZ.x;
             float polish = smoothstep(0.22, 0.85, vRockInfo.x);
             // Pale calcite threads follow a warped mineral seam across projection axes.
             vec2 bed = vec2(wpShift.x + 0.76 * wpShift.z, wpShift.y + wpShift.z * 0.18);
             float mineral = rkFbm(bed * 5.1 + fineMottle * 1.3);
             float seam = abs(mineral - 0.43 + 0.24 * sin(bed.y * 14.0 + bed.x * 3.8));
             float vein = 1.0 - smoothstep(0.005, 0.022 + fwidth(seam), seam);
             vein *= 1.0 - smoothstep(0.04, 0.13, fwidth(seam));
             rockBase *= 0.69 + 0.59 * mineral + pit * 0.55 + 0.06 * polish;
             rockBase = mix(rockBase, vec3(0.93, 0.85, 0.67), vein * (0.045 + 0.115 * mineral));
             // Sand adheres to the lower lip, independent of the depth of the canyon.
             float heel = 1.0 - smoothstep(0.18, 0.49, vRockInfo.w + texDetail * 0.16);
             rockBase = mix(rockBase, vec3(0.65, 0.56, 0.39) * (0.8 + texVal), heel * 0.44);
           ` : opts.deepFaceLift ? '' : /* glsl */ `
             // The gravel skirt is anchored to the shallow seabed's world elevation.
             float skirtWarp = rkFbm(vOsWorldPos.xz * 0.55 + vec2(3.1, -2.4)) * 0.55;
             float skirtBlend = (1.0 - smoothstep(-0.35, 0.92 + skirtWarp, vOsWorldPos.y)) * (1.0 - uSandstoneMix * 0.55);
             vec3 skirtGravelCol = mix(vec3(0.46, 0.42, 0.34), vec3(0.32, 0.38, 0.44), smoothstep(16.0, 48.0, length(vOsWorldPos.xz)));
             rockBase = mix(rockBase, skirtGravelCol * (0.76 + 0.34 * texVal), clamp(skirtBlend * 0.62, 0.0, 0.62));
           `}

           diffuseColor.rgb *= rockBase;
           diffuseColor.rgb = osClampSrgbSaturation(diffuseColor.rgb, uMaxSaturation);`,
        )
        .replace(
          '#include <dithering_fragment>',
          `// ── Multi-scale Triplanar Normal Relief, Curvature Crevice AO, Edge-Wear & Roughness Variation ──
           vec3 geomN = normalize(vOsWorldNormal);
           vec3 triWN = pow(abs(geomN), vec3(4.0));
           triWN /= max(triWN.x + triWN.y + triWN.z, 0.0001);
           vec3 wpN = ${opts.deepFaceLift ? 'wpShift' : 'vOsWorldPos + vec3(vInstSeed * 7.3, vInstSeed * 2.1, -vInstSeed * 5.9)'};

           // Macro rock cleavage normal + fine mineral grain normal via triplanar sampling
           vec3 nMacro = sampleTriNormal(uRockNor, wpN, geomN, triWN, uTriScale, uNorStr);
           vec3 nFine  = sampleTriNormal(uStoneNor, wpN * 2.15 + vec3(1.9), nMacro, triWN, uTriScale, uNorStr * 0.42);

           // Analytical strata ledge normal perturbation along bedding planes
           float stMottle = rkFbm(vOsWorldPos.xz * 0.45 + vec2(vOsWorldPos.y * 0.28 + vInstSeed * 6.0, -vInstSeed * 4.0));
           float stPh = vOsWorldPos.y * uStrataFreq + (vOsWorldPos.x * 0.22 - vOsWorldPos.z * 0.18) + stMottle * 1.65;
           float stDeriv = cos(stPh * 3.14159) * uStrataStr * 0.52;
           vec3 osN = normalize(nFine + vec3(0.0, stDeriv * (1.0 - abs(geomN.y) * 0.65), 0.0));

           ${opts.wetGravel ? /* glsl */ `
             // Project the pore gradient onto the surface tangent plane.
             vec3 slope = vec3(pitY.y + pitZ.y, pitX.z + pitZ.z, pitX.y + pitY.z);
             osN = normalize(osN - 0.0018 * 28.0 * (slope - geomN * dot(geomN, slope)));
           ` : ''}
           vec3 osViewDirW = normalize(cameraPosition - vOsWorldPos);
           vec3 sunDir = normalize(uSunDirWorld);
           float geomNdl = dot(geomN, sunDir);
           float detailNdl = dot(osN, sunDir);

           // Crisp directional lighting modulation from triplanar normal relief + fine strata & vertical fracture detail
           float reliefBoost = clamp((detailNdl - geomNdl) * 1.55, -0.26, 0.28);
           float fineStrataLedge = sin(stPh * 6.28318) * 0.065 * uStrataStr + (rkFbm(vOsWorldPos.xz * 2.1 + vOsWorldPos.y * 1.15) - 0.5) * 0.14;
           gl_FragColor.rgb *= (1.0 + reliefBoost + fineStrataLedge);

           float rkDirectLuma = dot(reflectedLight.directDiffuse, vec3(0.30, 0.59, 0.11));
           float rkDirectWarm = max(0.0, reflectedLight.directDiffuse.r - reflectedLight.directDiffuse.b * 0.45);
           float rkCastVis = smoothstep(0.03, 0.24, rkDirectWarm + rkDirectLuma * 0.28);
           float sunLit = smoothstep(-0.12, 0.36, detailNdl) * mix(0.24, 1.0, rkCastVis);
           float shadowMask = 1.0 - sunLit;

           // Smooth baked curvature & triplanar relief edge-wear (NO fwidth low-poly wireframe highlighting! #03 + q2 + diag)
           float bakedConvex = smoothstep(0.08, 0.58, vRockInfo.x);
           float bakedConcave = smoothstep(0.08, 0.55, -vRockInfo.x);

           // High-roughness rock micro-roughness (anchored to MATERIAL_CLASS_PRESETS.rock.roughness = 0.90)
           vec3 armR = mix(
             sampleTriColor(uRockArm, wpN, triWN, uTriScale),
             sampleTriColor(uStoneArm, wpN, triWN, uTriScale * 1.18),
             uSandstoneMix
           );
           float microRough = clamp(mix(armR.g, uRockRoughness, 0.56) + (1.0 - bakedConvex) * 0.16 + (stMottle - 0.5) * 0.14, 0.48, 0.98);

           ${opts.wetGravel ? 'microRough = mix(0.36, 0.74, clamp(microRough - polish * 0.38 - pit, 0.0, 1.0));' : ''}
           // Low-saturation cool blue-violet shadow shift + crevice occlusion (lifted floor prevents pitch-black boulders!)
           float creviceTotal = clamp(bakedConcave * 0.75 + (1.0 - armR.r) * 0.58, 0.0, 1.0);
           float rkShLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
           vec3 rkShDesat = mix(vec3(rkShLuma), gl_FragColor.rgb, 0.78);
           vec3 coolShadowTint = rkShDesat * vec3(0.56, 0.67, 1.09) + vec3(0.016, 0.024, 0.072) * uShadowFloorScale;
           // Retain subtle geological grain inside shadowed cliff walls so distant shadow faces never flatten!
           coolShadowTint *= (0.90 + 0.20 * armR.r + 0.10 * sin(stPh * 3.14159));
           gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, clamp(shadowMask * uCoolShadow + creviceTotal * uCreviceStr * 0.52, 0.0, 0.82));

           // Weathered convex edge-wear highlight driven purely by smooth baked curvature + ARM cavity (zero triangle creases)
           float armRidge = smoothstep(0.58, 0.88, armR.r) * 0.34;
           float edgeWearMask = clamp(bakedConvex * 0.88 + armRidge, 0.0, 1.0) * (0.34 + 0.66 * sunLit) * smoothstep(0.06, 0.35, vRockInfo.w);
           vec3 sunEdgeCol = mix(uRockEdgeCol, uRockEdgeCol * vec3(1.06, 0.99, 0.86), sunLit * 0.55);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, max(gl_FragColor.rgb * 1.22, sunEdgeCol * (0.65 + 0.35 * sunLit)), edgeWearMask * uRockEdgeStr);

           // Roughness-driven warm golden underwater wet specular on sunlit rock ridges
           vec3 osHalf = normalize(sunDir + osViewDirW);
           float specExp = mix(28.0, 7.0, microRough);
           float specIntensity = mix(1.28, 0.23, microRough);
           float osSpec = smoothstep(0.48, 0.92, pow(max(dot(osN, osHalf), 0.0), specExp)) * uSpecStr * specIntensity * sunLit;
           gl_FragColor.rgb += vec3(0.98, 0.90, 0.72) * osSpec;

           // Restrained warm-golden sunlit top-down boost & noise-broken rim (prevents solid cyan-white ridge stripes!)
           float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
           float topNoiseBreak = 0.58 + 0.42 * smoothstep(0.24, 0.78, stMottle);
           float uwTopMask = smoothstep(0.32, 0.88, osN.y) * topNoiseBreak;
           float uwUnderMask = smoothstep(0.08, -0.52, osN.y);
           float uwDepth = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);
           vec2 uwSurfHit = vOsWorldPos.xz + sunDir.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(sunDir.y, 0.30));
           float uwPoolDist = length((uwSurfHit - uSnellCenterXZ) * vec2(0.095, 0.075));
           float uwShaftPool = exp(-uwPoolDist * uwPoolDist * 0.95);
           float uwShallowBoost = mix(1.0, 1.24, 1.0 - uwDepth);

           gl_FragColor.rgb *= 1.0 + uwTopMask * sunLit * uUwTopBoost * uwShallowBoost * (0.82 + 0.28 * uwShaftPool);
           gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.50, 0.56, 0.78), uwUnderMask * uUwUnderDarken);

           float osRim = pow(1.0 - osNdv, max(1.8, uRimPower)) * smoothstep(0.60, 0.95, 1.0 - osNdv) * (0.28 + 0.72 * sunLit) * uRimStr * (1.0 - creviceTotal * 0.50);
           float uwTopEdge = smoothstep(0.56, 0.94, 1.0 - osNdv) * smoothstep(0.26, 0.84, osN.y) * topNoiseBreak * (0.25 + 0.75 * sunLit) * (1.0 - creviceTotal * 0.45);
           vec3 uwTopTint = mix(vec3(0.96, 0.89, 0.74), vec3(1.00, 0.92, 0.76), uUwWarmPreserve);
           gl_FragColor.rgb += uRimCol * osRim + uwTopTint * uwTopEdge * uUwTopRim * uwShallowBoost;

           float uwNearMask = 1.0 - smoothstep(14.0, 28.0, length(cameraPosition - vOsWorldPos));
           float uwDepthCurve = pow(uwDepth, 3.6);
           float uwVertAtten = mix(mix(1.78, 1.50, uUwWarmPreserve), 0.76, uwDepthCurve);
           gl_FragColor.rgb *= mix(1.0, uwVertAtten, clamp(uDepthAtten * uUwDepthScale, 0.0, 1.15));
           float uwShallowWarm = smoothstep(0.86, 0.32, uwDepth) * (0.35 + 0.65 * sunLit) * (1.0 - uwUnderMask * 0.85) * uwNearMask * 0.075 * uShadowFloorScale;
           gl_FragColor.rgb += vec3(0.94, 0.84, 0.56) * uwShallowWarm;
           float uwMidCoolLift = smoothstep(0.96, 0.42, uwDepth) * (1.0 - uwUnderMask * 0.80) * (1.0 - uUwWarmPreserve * 0.75) * 0.14 * uShadowFloorScale;
           gl_FragColor.rgb += vec3(0.22, 0.42, 0.62) * uwMidCoolLift;
           float uwCyanAmt = pow(uwDepth, 1.35) * uUwDepthCyan * (1.0 - uUwWarmPreserve * 0.72) * uDepthAtten;
           vec3 uwDeepCol = gl_FragColor.rgb * vec3(0.84, 0.93, 1.06) + vec3(0.008, 0.018, 0.042) * uwDepth * uShadowFloorScale;
           gl_FragColor.rgb = mix(gl_FragColor.rgb, uwDeepCol, clamp(uwCyanAmt, 0.0, 0.28));
           // #09/A45: Translucent deep-ocean indigo floor prevents pitch-black charcoal crush (darkFrac <= 1.5%)
           gl_FragColor.rgb = max(gl_FragColor.rgb, vec3(0.014, 0.026, 0.056) * uShadowFloorScale);

           ${causticSnippet}
           ${opts.deepFaceLift ? /* glsl */ `
             // Cyan bounce leaves the underside in shadow; pale amber grazes the broken faces.
             float exposed = smoothstep(-0.12, 0.86, osN.y) * (0.22 + 0.78 * sunLit);
             float sideLit = smoothstep(0.05, 0.88, dot(osN, normalize(vec3(-0.78, 0.42, 0.45))));
             float upperRock = smoothstep(-28.0, -4.0, vOsWorldPos.y);
             gl_FragColor.rgb *= 1.0 + uDeepFaceLift * exposed;
             gl_FragColor.rgb += upperRock * (vec3(0.035, 0.115, 0.162) * (0.35 + 0.65 * exposed)
               + vec3(0.15, 0.106, 0.056) * sideLit * (0.37 + 0.63 * sunLit));
           ` : ''}

           // Enforce rock category saturation ceiling (<= 0.30) before distance desaturation & fog (A40)
           gl_FragColor.rgb = osClampSrgbSaturation(gl_FragColor.rgb, uMaxSaturation);

           // Unified underwater height fog + 8%/20m distance desaturation + 3-layer pelagic scattering
           // Balanced pelagic fog preserves underwater depth while post-fog rkAtmoRelief keeps rock strata crisp!
           ${buildUnderwaterHeightFogGlsl({
             fogScaleExpr: 'uFogScale',
             midStrength: 0.22,
             midClamp: 0.34,
             farStrength: 0.50,
             farClamp: 0.58,
             heightScale: 0.90,
           })}
           // Post-fog atmospheric rock-strata, weathered sea-cliff ledges & organic fracture relief
           // Uses domain-warped multi-octave FBM + gentle sedimentary shelves (organic painted rock, zero sine-zebra!)
           {
             float rkFarDist = length(cameraPosition - vOsWorldPos);
             float rkFarPresence = smoothstep(14.0, 42.0, rkFarDist);
             float rkSlopeWall = 0.58 + 0.42 * (1.0 - abs(geomN.y));
             float rkWallCoord = (vOsWorldPos.x * 0.72 + vOsWorldPos.z * 0.69);
             vec2 rkP = vec2(rkWallCoord, vOsWorldPos.y);
             // Domain-warped organic geological distortion (breaks every trace of regular sine banding)
             vec2 rkWarpV = vec2(
               rkFbm(rkP * 0.085 + vec2(1.7, 3.2)),
               rkFbm(rkP * 0.095 + vec2(-2.4, 5.1))
             );
             vec2 rkWp = rkP + (rkWarpV - 0.5) * 7.5;
             // Irregular sedimentary rock strata shelves & organic eroded crevices
             float rkStrataPh = rkWp.y * max(0.36, uStrataFreq * 0.72) + rkFbm(rkWp * 0.18) * 1.4;
             float rkMacroStrata = sin(rkStrataPh * 3.14159) * (0.55 + 0.45 * rkWarpV.x);
             float rkStrataSeam = pow(clamp(1.0 - abs(sin(rkStrataPh * 3.14159)), 0.0, 1.0), 4.5) * (0.5 + 0.5 * rkWarpV.y);
             // Non-periodic multi-scale angular rock facets & cliff crag texture
             float rkCragMed = (rkFbm(rkWp * 0.28 + vec2(4.1, -1.9)) - 0.5) * 2.0;
             float rkCragFine = (rkFbm(rkWp * 0.74 - vec2(2.3, 6.4)) - 0.5) * 2.0;
             float rkCragMicro = (rkFbm(rkWp * 1.65 + vec2(8.2, 3.7)) - 0.5) * 2.0;
             // Ridged FBM vertical/oblique rock fractures (non-repeating sharp rock cracks)
             float rkRidgedA = 1.0 - abs((rkFbm(rkWp * vec2(0.42, 0.22) + vec2(-5.1, 2.8)) - 0.5) * 2.0);
             float rkRidgedCrease = pow(clamp(rkRidgedA, 0.0, 1.0), 3.0) - 0.35;
             float rkAtmoRelief =
               (rkMacroStrata * 0.15 -
                rkStrataSeam * 0.21 +
                rkCragMed * 0.28 +
                rkCragFine * 0.34 +
                rkCragMicro * 0.30 +
                rkRidgedCrease * 0.32) *
               rkFarPresence *
               rkSlopeWall;
             ${opts.deepFaceLift ? /* glsl */ `
               // Reuse the warped relief for a split slate seam and its coppery mineral lip.
               float seam = rkCragMed + 0.43 * rkCragFine + 0.19 * rkCragMicro;
               float width = max(0.006, fwidth(seam));
               float crack = 1.0 - smoothstep(0.014, 0.025 + width, abs(seam));
               float lip = 1.0 - smoothstep(0.006, 0.013 + width, abs(seam - 0.04));
               float deposits = smoothstep(-0.23, 0.22, rkCragFine + rkCragMicro * 0.52);
               float visible = 1.0 - smoothstep(0.035, 0.16, width);
               gl_FragColor.rgb *= mix(vec3(0.61, 0.71, 1.06), vec3(1.03, 1.29, 1.16), deposits);
               gl_FragColor.rgb *= clamp(1.0 + 0.66 * rkAtmoRelief - 0.34 * crack * visible, 0.46, 1.46);
               gl_FragColor.rgb += vec3(0.14, 0.089, 0.039) * lip * visible * deposits;
             ` : 'gl_FragColor.rgb *= clamp(1.0 + rkAtmoRelief, 0.48, 1.52);'}
           }
           ${fireLight()}
           #include <dithering_fragment>`,
        );
  };

  return mat;
}

/**
 * 4-Layer Height + Slope Blended Seabed Terrain Material (Poly Haven CC0 PBR + Genshin Cel-Shading):
 * - Layer 0 (w.x): Sunlit warm coastal sand (`coast_sand_01`)
 * - Layer 1 (w.y): Submerged wet coral seabed sand (`coral_ground_02`) with moist darkening & specular sheen
 * - Layer 2 (w.z): Mossy coastal sandstone (`mossy_sandstone`) for terrace aprons & rock borders
 * - Layer 3 (w.w): Seabed slate-cerulean rock (`coast_land_rocks_01`) for steep slopes & perimeter rim
 * - Macro variation (2-octave world-space noise breaks tiling completely)
 * - Dual-scale detail normal perturbation (blended CC0 OpenGL normal maps + high-freq micro-ripple normal)
 * - Flowing organic underwater caustics (warm gold-cream on wet sand, aqua-cyan on rocks)
 * - Wet-edge specular highlights & grazing water sheen (clearly submerged seabed wet sand!)
 */
function createSeabedTerrainMaterial(
  grad: THREE.DataTexture,
  shared: GenshinSharedUniforms,
  causticMap: THREE.Texture,
  pbr: TerrainPbrTextures,
  deep = false,
): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    map: createWetSandBaseTexture(),
    gradientMap: grad,
    vertexColors: true,
  });
  mat.name = deep ? 'ocean-star:deep-seabed-pbr' : 'ocean-star:seabed-pbr';

  const uCausticStrength = { value: deep ? 0.50 : 0.58 };
  const uCausticDepthOffset = { value: deep ? 18.0 : 0.0 };
  const uSeabedRefraction = { value: deep ? 0.76 : 1.0 };
  const uCausticMap = { value: causticMap };
  const uSandDiff = { value: pbr.sandDiff };
  const uSandNor = { value: pbr.sandNor };
  const uWetDiff = { value: pbr.wetDiff };
  const uWetNor = { value: pbr.wetNor };
  const uStoneDiff = { value: pbr.stoneDiff };
  const uStoneNor = { value: pbr.stoneNor };
  const uRockDiff = { value: pbr.rockDiff };
  const uRockNor = { value: pbr.rockNor };

  mat.userData.materialClass = 'sand' satisfies MaterialClassId;
  mat.userData.materialPreset = { ...MATERIAL_CLASS_PRESETS.sand };
  mat.userData.colorCategory = 'sand' as MaterialColorCategory;
  mat.userData.maxSaturation = MATERIAL_SATURATION_CAPS.sand;
  mat.userData.rockMaxSaturation = MATERIAL_SATURATION_CAPS.rock;
  mat.userData.caustics = true;
  mat.userData.uCausticMap = causticMap;
  mat.userData.uCausticStrength = uCausticStrength;
  mat.userData.uCausticDepthOffset = uCausticDepthOffset;
  mat.userData.uSeabedRefraction = uSeabedRefraction;
  mat.userData.depthModulatedCaustics = true;
  mat.userData.causticSpec = {
    type: 'voronoi-filament',
    resolution: 1024,
    chromaticDispersion: false,
    maxBoost: 0.85,
  };
  mat.userData.sandRipples = {
    scaleCount: 3,
    scales: ['macro-dune', 'meso-bifurcated-cross', 'micro-grain'],
    domainWarped: true,
    singleSine: false,
  };
  mat.userData.terrainLayers = 4;
  mat.userData.waterTransition = {
    stages: ['wet-sand', 'shallow-water', 'deep-water'],
    stageCount: 3,
    hasShorelineFoam: true,
    hasWetReflection: true,
  };
  mat.userData.terrainUniforms = {
    uSandDiff,
    uSandNor,
    uWetDiff,
    uWetNor,
    uStoneDiff,
    uStoneNor,
    uRockDiff,
    uRockNor,
  };

  mat.customProgramCacheKey = () => `os-seabed-4layer-terrain-v9-multiscale-ripples-voronoi-caustics${deep ? '-deep' : ''}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFireLight = shared.uFireLight;
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDirWorld = shared.uSunDirWorld;
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    shader.uniforms.uDepthAtten = shared.uDepthAtten;
    shader.uniforms.uQualityLevel = shared.uQualityLevel;
    shader.uniforms.uSnellCenterXZ = shared.uSnellCenterXZ;
    shader.uniforms.uCurrentDir = shared.uCurrentDir;
    shader.uniforms.uBiomeLightMul = shared.uBiomeLightMul;
    shader.uniforms.uSceneReflectionMap = shared.uSceneReflectionMap;
    shader.uniforms.uReflectionRotated = shared.uReflectionRotated;
    shader.uniforms.uReflectionStrength = shared.uReflectionStrength;
    shader.uniforms.uReflectionPass = shared.uReflectionPass;
    bindUnderwaterHeightFogUniforms(shader.uniforms, shared);
    shader.uniforms.uSandMaxSat = { value: MATERIAL_SATURATION_CAPS.sand };
    shader.uniforms.uRockMaxSat = { value: MATERIAL_SATURATION_CAPS.rock };
    shader.uniforms.uCausticMap = uCausticMap;
    shader.uniforms.uCausticStrength = uCausticStrength;
    shader.uniforms.uCausticDepthOffset = uCausticDepthOffset;
    shader.uniforms.uSeabedRefraction = uSeabedRefraction;
    shader.uniforms.uSandRoughness = { value: MATERIAL_CLASS_PRESETS.sand.roughness };
    shader.uniforms.uSandMetalness = { value: MATERIAL_CLASS_PRESETS.sand.metalness };
    shader.uniforms.uSandGrainStr = { value: MATERIAL_CLASS_PRESETS.sand.grainStrength };
    shader.uniforms.uSandWetSpecStr = { value: MATERIAL_CLASS_PRESETS.sand.wetSpecStrength };
    shader.uniforms.uSandRimStr = { value: MATERIAL_CLASS_PRESETS.sand.rimStrength };
    shader.uniforms.uSandRimPower = { value: MATERIAL_CLASS_PRESETS.sand.rimPower };
    shader.uniforms.uSandDiff = uSandDiff;
    shader.uniforms.uSandNor = uSandNor;
    shader.uniforms.uSandArm = shared.uSandArm;
    shader.uniforms.uWetDiff = uWetDiff;
    shader.uniforms.uWetNor = uWetNor;
    shader.uniforms.uWetArm = shared.uWetArm;
    shader.uniforms.uStoneDiff = uStoneDiff;
    shader.uniforms.uStoneNor = uStoneNor;
    shader.uniforms.uStoneArm = shared.uStoneArm;
    shader.uniforms.uRockDiff = uRockDiff;
    shader.uniforms.uRockNor = uRockNor;
    shader.uniforms.uRockArm = shared.uRockArm;

    shader.vertexShader =
      `attribute vec4 aMatWeights;
       attribute vec4 aBiomeWeights;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec4 vMatWeights;
       varying vec4 vBiomeWeights;
       varying vec4 vOsClipPos;
       ${OS_SAT_CLAMP_GLSL}\n` +
      shader.vertexShader
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 osWp = modelMatrix * vec4(transformed, 1.0);
           vOsWorldPos = osWp.xyz;
           vOsWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
           vMatWeights = aMatWeights;
           vBiomeWeights = aBiomeWeights;`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vOsClipPos = gl_Position;`,
        );

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform float uWaterSurfaceY;
       uniform vec4 uFireLight;
       uniform float uDepthAtten;
       uniform float uQualityLevel;
       ${ReflectionUv}
       uniform float uReflectionStrength;
       uniform float uReflectionPass;
       varying vec4 vOsClipPos;
       uniform vec2 uSnellCenterXZ;
       uniform vec2 uCurrentDir;
       uniform float uBiomeLightMul;
       ${UNDERWATER_HEIGHT_FOG_UNIFORM_DECL}
       uniform float uSandMaxSat;
       uniform float uRockMaxSat;
       uniform sampler2D uCausticMap;
       uniform float uCausticStrength;
       uniform float uCausticDepthOffset;
       uniform float uSeabedRefraction;
       uniform sampler2D uSandDiff;
       uniform sampler2D uSandNor;
       uniform sampler2D uSandArm;
       uniform sampler2D uWetDiff;
       uniform sampler2D uWetNor;
       uniform sampler2D uWetArm;
       uniform sampler2D uStoneDiff;
       uniform sampler2D uStoneNor;
       uniform sampler2D uStoneArm;
       uniform sampler2D uRockDiff;
       uniform sampler2D uRockNor;
       uniform sampler2D uRockArm;
       uniform float uSandRoughness;
       uniform float uSandMetalness;
       uniform float uSandGrainStr;
       uniform float uSandWetSpecStr;
       uniform float uSandRimStr;
       uniform float uSandRimPower;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec4 vMatWeights;
       varying vec4 vBiomeWeights;
       ${OS_SAT_CLAMP_GLSL}
       ${ProjectedCaustics}

       float tHash(vec2 p) {
         return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
       }
       float tNoise(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x),
           mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x),
           f.y
         );
       }
       float tFbm(vec2 p) {
         float v = 0.0;
         float a = 0.5;
         mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
         for (int i = 0; i < 3; i++) {
           v += a * tNoise(p);
           p = rot * p * 2.05 + vec2(3.1, 1.7);
           a *= 0.5;
         }
         return v;
       }
       vec3 sampleDetailNormal(sampler2D norMap, vec2 uvBase, vec2 uvDetail, float strength) {
         vec3 n1 = texture2D(norMap, uvBase).xyz * 2.0 - 1.0;
         vec3 n2 = texture2D(norMap, uvDetail).xyz * 2.0 - 1.0;
         vec3 blended = normalize(vec3((n1.xy + n2.xy * 0.45) * strength, 1.0));
         return blended;
       }\n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `// ── 4-Layer Height + Slope CC0 PBR Terrain Blending with Macro Variation ──
           vec4 wRaw = max(vMatWeights, vec4(0.0));
           float macroA = tFbm(vOsWorldPos.xz * 0.085 + vec2(4.2, -2.8));
           float macroB = tFbm(vOsWorldPos.xz * 0.21 - vec2(1.9, 6.4));

           // Organic height-noise break-up of layer boundaries so transitions never look linear
           vec4 wMod = wRaw;
           wMod.x *= (0.78 + macroA * 0.48);
           wMod.y *= (0.82 + (1.0 - macroA) * 0.44);
           wMod.z *= (0.72 + macroB * 0.62);
           wMod.w *= (0.78 + macroA * 0.46);
           vec4 w = wMod / max(dot(wMod, vec4(1.0)), 0.0001);

           // World-space tri-scale UVs (primary + rotated anti-tile secondary) + triplanar rock/stone for steep walls!
           vec3 trGeomN = normalize(vOsWorldNormal);
           vec3 trTriW = pow(abs(trGeomN), vec3(3.5));
           trTriW /= max(trTriW.x + trTriW.y + trTriW.z, 0.0001);
           float trSteep = 1.0 - smoothstep(0.58, 0.92, trGeomN.y);

           vec2 uvSand1  = vOsWorldPos.xz * 0.20;
           vec2 uvSand2  = mat2(0.8, -0.6, 0.6, 0.8) * vOsWorldPos.xz * 0.075 + vec2(0.31, 0.67);
           vec2 uvWet1   = vOsWorldPos.xz * 0.22;
           vec2 uvWet2   = mat2(0.6, 0.8, -0.8, 0.6) * vOsWorldPos.xz * 0.09 + vec2(0.52, 0.19);
           vec3 rockPos = vOsWorldPos;
           ${deep ? `rockPos += vec3(macroB, macroA, macroB) * (trSteep * 4.0);` : ''}
           vec2 uvStone1 = rockPos.xz * 0.18;
           vec2 uvRock1  = rockPos.xz * 0.16;

           // Sample CC0 diffuse textures & extract painterly micro-value detail (triplanar on steep slopes -> zero vertical stretching!)
           vec3 rawSand  = mix(texture2D(uSandDiff, uvSand1).rgb, texture2D(uSandDiff, uvSand2).rgb, 0.38);
           vec3 rawWet   = mix(texture2D(uWetDiff, uvWet1).rgb, texture2D(uWetDiff, uvWet2).rgb, 0.35);
           vec3 rawStoneFlat = texture2D(uStoneDiff, uvStone1).rgb;
           vec3 rawRockFlat  = texture2D(uRockDiff, uvRock1).rgb;
           vec3 rawStoneTri =
             texture2D(uStoneDiff, rockPos.zy * 0.22).rgb * trTriW.x +
             rawStoneFlat * trTriW.y +
             texture2D(uStoneDiff, rockPos.xy * 0.22).rgb * trTriW.z;
           vec3 rawRockTri =
             texture2D(uRockDiff, rockPos.zy * 0.22).rgb * trTriW.x +
             rawRockFlat * trTriW.y +
             texture2D(uRockDiff, rockPos.xy * 0.22).rgb * trTriW.z;
           vec3 rawStone = mix(rawStoneFlat, rawStoneTri, trSteep);
           vec3 rawRock  = mix(rawRockFlat, rawRockTri, trSteep);

           float sandVal  = dot(rawSand, vec3(0.3, 0.59, 0.11));
           float wetVal   = dot(rawWet, vec3(0.3, 0.59, 0.11));
           float stoneVal = dot(rawStone, vec3(0.3, 0.59, 0.11));
           float rockVal  = dot(rawRock, vec3(0.3, 0.59, 0.11));

           // A45: Stylize CC0 PBR albedo in TRUE LINEAR RGB space — bright sunlit warm golden-cream beach sand (REF6!)
           vec3 colSand = mix(vec3(0.92, 0.77, 0.48), vec3(1.06, 0.92, 0.62), clamp(sandVal * 1.12 + 0.22, 0.0, 1.0));
           colSand = mix(colSand, rawSand * vec3(1.26, 1.12, 0.88), 0.16);

           // Submerged wet sand: warm golden-honey seabed sand (never dull grey mud!)
           vec3 colWet = mix(vec3(0.76, 0.62, 0.37), vec3(0.95, 0.80, 0.50), clamp(wetVal * 1.14 + 0.20, 0.0, 1.0));
           colWet = mix(colWet, rawWet * vec3(1.20, 1.06, 0.82), 0.16);

           // Mossy coastal sandstone: warm sunlit travertine + vibrant olive-sage moss pockets
           float mossMask = smoothstep(0.42, 0.72, macroB) * smoothstep(0.08, 0.55, w.z);
           vec3 colTravertine = mix(vec3(0.62, 0.54, 0.38), vec3(0.84, 0.75, 0.56), clamp(stoneVal * 1.16 + 0.16, 0.0, 1.0));
           vec3 colMoss = vec3(0.36, 0.48, 0.24) * (0.82 + 0.34 * stoneVal);
           vec3 colStone = mix(colTravertine, colMoss, mossMask * 0.48);

           // Steep seabed rock: crisp REF6 slate-periwinkle reef rock
           vec3 colRock = mix(vec3(0.22, 0.30, 0.48), vec3(0.40, 0.50, 0.70), clamp(rockVal * 1.28 + 0.14, 0.0, 1.0));
           colRock = mix(colRock, rawRock * vec3(0.68, 0.78, 0.98), 0.20);

           ${deep ? /* glsl */ `
             // Keep the four texture signals and use the deep canyon's slate and sediment palette.
             colSand = vec3(0.64, 0.66, 0.58) * (0.60 + sandVal * 0.90);
             colWet = vec3(0.27, 0.43, 0.46) * (0.58 + wetVal * 1.10);
             colStone = vec3(0.50, 0.59, 0.67) * (0.53 + stoneVal * 1.36);
             colRock = vec3(0.17, 0.30, 0.43) * (0.45 + rockVal * 1.72);
           ` : ''}
           vec3 blendedAlbedo = colSand * w.x + colWet * w.y + colStone * w.z + colRock * w.w;

           // ── 4-Biome Ecological Ground Palette & Contrast (low-saturation calm harmony, A40) ──
           vec4 bw = max(vBiomeWeights, vec4(0.0));
           bw /= max(dot(bw, vec4(1.0)), 0.0001);
           vec3 corePalette = blendedAlbedo;
           // North Coral Forest: dusty plum-rose coral gravel floor (no toxic neon magenta!)
           vec3 northBase = mix(vec3(0.54, 0.40, 0.50), vec3(0.72, 0.56, 0.68), clamp(sandVal * 0.85 + macroB * 0.35, 0.0, 1.0));
           vec3 northPalette = mix(blendedAlbedo * vec3(1.04, 0.86, 0.98), northBase, 0.62);
           // East Abyssal Cliff: calm dark slate-indigo basaltic trench seabed
           vec3 eastBase = mix(vec3(0.07, 0.09, 0.16), vec3(0.14, 0.17, 0.28), clamp(rockVal * 0.9 + macroA * 0.35, 0.0, 1.0));
           vec3 eastPalette = mix(blendedAlbedo * vec3(0.56, 0.62, 0.86), eastBase, 0.74) * 0.48;
           // South Sand Plain: open muted warm biscuit-gold wind-sculpted sand dunes
           vec3 southBase = mix(vec3(0.56, 0.48, 0.32), vec3(0.74, 0.64, 0.46), clamp(sandVal * 1.10 + 0.18, 0.0, 1.0));
           vec3 southPalette = mix(blendedAlbedo * vec3(0.98, 0.92, 0.74), southBase, 0.62);
           blendedAlbedo = corePalette * bw.x + northPalette * bw.y + eastPalette * bw.z + southPalette * bw.w;

           // Macro sunlight-dapple & wet-trough variation (eliminates flat floor look completely!)
           float dapple = smoothstep(0.24, 0.80, macroA * 0.64 + macroB * 0.36);
           blendedAlbedo *= mix(0.84, 1.11, dapple);

           // #01 + diag: Multi-scale domain-warped organic underwater sand ripples (3 distinct scales, ZERO 1D barcode stripes, faded beyond 16m!)
           // Scale 1 (Macro ~7m): broad drifting sand-bar undulation aligned gently with ocean current
           // Scale 2 (Meso ~1.6m): bifurcating cross-current wave pair (±32°) with strong 2D fBm domain warp
           // Scale 3 (Micro ~0.42m): fine cross-grain ripple shimmer fading softly with camera distance
           float ripCamDist = length(cameraPosition - vOsWorldPos);
           float ripDistFade = 1.0 - smoothstep(16.0, 46.0, ripCamDist) * 0.74;
           vec2 flowBasis = normalize(uCurrentDir);
           vec2 crossA = mat2(0.848, -0.530, 0.530, 0.848) * flowBasis;  // +32 deg
           vec2 crossB = mat2(0.848,  0.530, -0.530, 0.848) * flowBasis; // -32 deg
           vec2 warpVec = vec2(
             tFbm(vOsWorldPos.xz * 0.19 + vec2(1.4, -2.1)) - 0.5,
             tFbm(vOsWorldPos.xz * 0.19 + vec2(-3.7, 4.3)) - 0.5
           ) * 4.8;
           vec2 warpedXZ = vOsWorldPos.xz + warpVec;

           float macroDune = (tFbm(warpedXZ * 0.11 + vec2(2.3, -1.1)) - 0.5) * 1.4
                           + sin(dot(warpedXZ, flowBasis) * 0.62 + macroA * 3.4) * 0.38;
           float mesoWaveA = sin(dot(warpedXZ, crossA) * 2.45 + macroB * 3.6);
           float mesoWaveB = sin(dot(warpedXZ, crossB) * 2.95 - macroA * 3.2 + 1.4);
           float bifurMix = smoothstep(0.22, 0.78, tFbm(vOsWorldPos.xz * 0.14 + vec2(-5.2, 2.7)));
           float mesoRipple = mix(mesoWaveA, mesoWaveB, bifurMix) * 0.68 + (mesoWaveA * mesoWaveB) * 0.32;
           float microFade = 1.0 - smoothstep(8.0, 26.0, ripCamDist);
           float microRipple = (tNoise(warpedXZ * 5.4) * 2.0 - 1.0) * 0.52 * microFade
                             + sin(dot(warpedXZ, crossB) * 7.8 + tNoise(vOsWorldPos.xz * 2.2) * 3.2) * 0.26 * microFade;

           float ripH = macroDune * 0.42 + mesoRipple * 0.44 + microRipple * 0.24;
           float sandPresence = clamp(w.x + w.y + bw.w * 0.55, 0.0, 1.0) * ripDistFade;
           // Natural rock-foot gravel/sediment blend breaks any hard seabed<->ridge cut (#01)
           float rockFootMask = clamp((w.x + w.y) * (w.z + w.w) * 3.6, 0.0, 1.0);
           float gravelMottle = tFbm(vOsWorldPos.xz * 1.85 + vec2(macroB * 2.2, -macroA * 1.9));
           blendedAlbedo = mix(blendedAlbedo, mix(colWet * 0.84, colStone * 0.92, gravelMottle), rockFootMask * 0.58);

           float biomeRipBoost = bw.x * 0.88 + bw.y * 0.62 + bw.z * 0.44 + bw.w * 1.10;
           float troughMask = smoothstep(0.18, -0.82, ripH) * sandPresence;
           float crestMask = smoothstep(-0.18, 0.84, ripH) * sandPresence;
           blendedAlbedo *= mix(1.0, clamp(1.0 - 0.095 * biomeRipBoost, 0.86, 0.98), troughMask);
           blendedAlbedo *= mix(1.0, 1.0 + 0.055 * biomeRipBoost, crestMask);
           // Steep rocky terrain bedding strata & weathering break-up (eliminates flat smeared ramp walls!)
           if (w.w + w.z > 0.05) {
             float trStrata = 0.5 + 0.5 * sin((vOsWorldPos.y * 1.45 + macroA * 1.8) * 3.14159);
             float trRockMask = clamp(w.w + w.z * 0.45, 0.0, 1.0) * (0.35 + 0.65 * trSteep);
             blendedAlbedo *= mix(1.0, 0.86 + 0.28 * trStrata, trRockMask * 0.65);
           }
           float gritSpark = smoothstep(0.78, 0.96, tNoise(vOsWorldPos.xz * 14.5)) * troughMask * microFade;
           blendedAlbedo += vec3(0.06, 0.055, 0.04) * gritSpark * (1.0 - bw.z * 0.8);

           // Enforce per-layer saturation cap (sand <= 0.25, rock <= 0.30) right on terrain albedo (A40)
           float terrainLayerCap = clamp(uSandMaxSat * (w.x + w.y) + mix(uSandMaxSat, uRockMaxSat, 0.5) * w.z + uRockMaxSat * w.w, uSandMaxSat, uRockMaxSat);
           diffuseColor.rgb *= blendedAlbedo;
           diffuseColor.rgb = osClampSrgbSaturation(diffuseColor.rgb, terrainLayerCap);`,
        )
        .replace(
          '#include <dithering_fragment>',
          `// ── Blended CC0 Detail Normal + Current-Aligned Sand Ripple Normals + ARM Roughness + Organic Flowing Caustic Blotches ──
           vec4 wN = max(vMatWeights, vec4(0.0));
           wN /= max(dot(wN, vec4(1.0)), 0.0001);
           vec4 bwN = max(vBiomeWeights, vec4(0.0));
           bwN /= max(dot(bwN, vec4(1.0)), 0.0001);
           float sandMaskN = clamp(wN.x + wN.y, 0.0, 1.0);
           float biomeRipNormalBoost = bwN.x * 0.92 + bwN.y * 0.65 + bwN.z * 0.45 + bwN.w * 1.18;

           vec2 dRot = mat2(0.798, -0.602, 0.602, 0.798) * vOsWorldPos.xz;
           vec3 geomN = normalize(vOsWorldNormal);
           float steepN = 1.0 - smoothstep(0.58, 0.92, geomN.y);
           vec2 steepUv = abs(geomN.x) > abs(geomN.z) ? vOsWorldPos.zy : vOsWorldPos.xy;
           ${deep ? 'steepUv += vec2(macroA, macroB) * 4.0;' : ''}
           vec3 nSand  = sampleDetailNormal(uSandNor,  vOsWorldPos.xz * 0.24, dRot * 0.76, 0.56);
           vec3 nWet   = sampleDetailNormal(uWetNor,   vOsWorldPos.xz * 0.26, dRot * 0.82, 0.62);
           vec3 nStone = mix(
             sampleDetailNormal(uStoneNor, vOsWorldPos.xz * 0.20, dRot * 0.64, 0.68),
             sampleDetailNormal(uStoneNor, steepUv * 0.24, steepUv * 0.58, 0.76),
             steepN
           );
           vec3 nRock  = mix(
             sampleDetailNormal(uRockNor,  vOsWorldPos.xz * 0.18, dRot * 0.58, 0.76),
             sampleDetailNormal(uRockNor,  steepUv * 0.24, steepUv * 0.58, 0.84),
             steepN
           );
           vec3 tNor = normalize(nSand * wN.x + nWet * wN.y + nStone * wN.z + nRock * wN.w);

           // Analytical multi-scale normal perturbation from 3-scale domain-warped organic ripples (#01 + diag far attenuation)
           float ripCamDistN = length(cameraPosition - vOsWorldPos);
           float ripDistFadeN = 1.0 - smoothstep(16.0, 46.0, ripCamDistN) * 0.74;
           vec2 flowDir = normalize(uCurrentDir);
           float flowP = dot(vOsWorldPos.xz, flowDir);
           vec2 crossAN = mat2(0.848, -0.530, 0.530, 0.848) * flowDir;
           vec2 crossBN = mat2(0.848,  0.530, -0.530, 0.848) * flowDir;
           float macroAN = tFbm(vOsWorldPos.xz * 0.085 + vec2(4.2, -2.8));
           float macroBN = tFbm(vOsWorldPos.xz * 0.21 - vec2(1.9, 6.4));
           vec2 warpVecN = vec2(
             tFbm(vOsWorldPos.xz * 0.19 + vec2(1.4, -2.1)) - 0.5,
             tFbm(vOsWorldPos.xz * 0.19 + vec2(-3.7, 4.3)) - 0.5
           ) * 4.8;
           vec2 warpedXZN = vOsWorldPos.xz + warpVecN;
           float bifN = smoothstep(0.22, 0.78, tFbm(vOsWorldPos.xz * 0.14 + vec2(-5.2, 2.7)));
           float dMacro = cos(dot(warpedXZN, flowDir) * 0.62 + macroAN * 3.4) * 0.22;
           float dMesoA = cos(dot(warpedXZN, crossAN) * 2.45 + macroBN * 3.6) * (1.0 - bifN * 0.65);
           float dMesoB = cos(dot(warpedXZN, crossBN) * 2.95 - macroAN * 3.2 + 1.4) * (0.35 + bifN * 0.65);
           float microFadeN = 1.0 - smoothstep(8.0, 26.0, ripCamDistN);
           float dMicro = cos(dot(warpedXZN, crossBN) * 7.8 + tNoise(vOsWorldPos.xz * 2.2) * 3.2) * 0.34 * microFadeN;
           float ripAmpN = 0.16 * clamp(sandMaskN + bwN.w * 0.45, 0.0, 1.0) * biomeRipNormalBoost * ripDistFadeN;
           vec2 ripNormalXZ = -(flowDir * dMacro + crossAN * dMesoA * 0.58 + crossBN * (dMesoB * 0.58 + dMicro)) * ripAmpN;

           // Sample blended CC0 ARM (AO = r, Roughness = g) for authentic micro-occlusion & wet roughness contrast
           vec3 armSand  = texture2D(uSandArm,  vOsWorldPos.xz * 0.22).rgb;
           vec3 armWet   = texture2D(uWetArm,   vOsWorldPos.xz * 0.24).rgb;
           vec3 armStone = mix(texture2D(uStoneArm, vOsWorldPos.xz * 0.18).rgb,
             texture2D(uStoneArm, steepUv * 0.22).rgb, steepN);
           vec3 armRock  = mix(texture2D(uRockArm,  vOsWorldPos.xz * 0.16).rgb, texture2D(uRockArm,  steepUv * 0.22).rgb, steepN);
           vec3 armBlend = armSand * wN.x + armWet * wN.y + armStone * wN.z + armRock * wN.w;

           // Convert tangent-space detail normal + current sand-ripple normal into world-space seabed normal
           vec3 osN = normalize(vec3(
             geomN.x + tNor.x * 0.46 + ripNormalXZ.x,
             geomN.y,
             geomN.z + tNor.y * 0.46 + ripNormalXZ.y
           ));
           vec3 osViewDirW = normalize(cameraPosition - vOsWorldPos);
           vec3 sunDir = normalize(uSunDirWorld);

           // Crisp directional lighting modulation from sand ripples + CC0 detail normals + ARM micro-AO
           float detailNdl = dot(osN, sunDir);
           float geomNdl = dot(geomN, sunDir);
           float reliefBoost = clamp((detailNdl - geomNdl) * 1.65, -0.18, 0.22);
           gl_FragColor.rgb *= (1.0 + reliefBoost) * mix(0.86, 1.04, armBlend.r);

           float trDirectLuma = dot(reflectedLight.directDiffuse, vec3(0.30, 0.59, 0.11));
           float trDirectWarm = max(0.0, reflectedLight.directDiffuse.r - reflectedLight.directDiffuse.b * 0.45);
           float trCastVis = smoothstep(0.03, 0.26, trDirectWarm + trDirectLuma * 0.26);
           float sunLit = smoothstep(-0.08, 0.40, detailNdl) * mix(0.20, 1.0, trCastVis);
           float shadowMask = 1.0 - sunLit;

           // Low-saturation cool slate-blue shadow shift (preserves warm sand hue while keeping rock shadows cool)
           float bedShLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
           vec3 bedShDesat = mix(vec3(bedShLuma), gl_FragColor.rgb, 0.80);
           vec3 sandShadowTint = bedShDesat * vec3(0.72, 0.75, 0.96) + vec3(0.010, 0.014, 0.036);
           vec3 rockShadowTint = bedShDesat * vec3(0.56, 0.66, 1.08) + vec3(0.012, 0.018, 0.062);
           vec3 coolShadowTint = mix(sandShadowTint, rockShadowTint, clamp(wN.w + wN.z * 0.55, 0.0, 1.0));
           float shadowShiftStr = mix(0.36, 0.62, clamp(wN.w + wN.z * 0.45, 0.0, 1.0));
           gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * shadowShiftStr);

           // Wet-sand & wet-edge transition mask (strong in wet swales & moist border between sand and rocks!)
           float wetEdgeMask = clamp(wN.y * 1.15 + (wN.x + wN.y) * (wN.z + wN.w) * 1.95, 0.0, 1.0);
           float moistSeam = clamp((wN.x + wN.y) * (wN.z + wN.w) * 2.4, 0.0, 0.42);
           gl_FragColor.rgb *= mix(1.0, 0.85, moistSeam);

           // Project refracted sunlight onto the receiver from the water plane.
           float waterDepth = max(0.8, uWaterSurfaceY - vOsWorldPos.y);
           float causticDepth = max(0.8, waterDepth - uCausticDepthOffset);
           float depthFocus = clamp(1.0 - (causticDepth - 14.4) / 2.6, 0.0, 1.0);
           float depthAtten = clamp(exp(-max(0.0, causticDepth - 14.5) * 0.22), 0.44, 1.05);

           vec2 bedSurfHit = vOsWorldPos.xz + sunDir.xz * (waterDepth / max(sunDir.y, 0.35));
           float cPattern = projectedCaustic(uCausticMap, bedSurfHit, causticDepth, uTime, depthFocus);

           float upFacing = smoothstep(0.22, 0.80, geomN.y);
           float camDist = length(cameraPosition - vOsWorldPos);
           float distFade = 1.0 - smoothstep(13.0, 34.0, camDist);
           // Warm golden sunlit caustic filaments (delicate refraction veins, zero white cow-spot blowout!)
           vec3 sandCausticTint = mix(vec3(0.92, 0.82, 0.58), vec3(1.04, 0.90, 0.62), 0.38 + 0.62 * depthFocus);
           vec3 rockCausticTint = vec3(0.94, 0.85, 0.64);
           vec3 baseCausticCol = mix(sandCausticTint, rockCausticTint, clamp(wN.w * 1.15 + wN.z * 0.35, 0.0, 1.0));
           vec3 biomeCausticTint =
             baseCausticCol * bwN.x +
             vec3(0.86, 0.74, 0.88) * bwN.y +
             vec3(0.56, 0.68, 0.88) * bwN.z +
             vec3(1.02, 0.88, 0.62) * bwN.w;
           vec3 causticCol = ${deep ? 'vec3(0.31, 0.61, 0.79)' : 'mix(baseCausticCol, biomeCausticTint, 0.55)'};
           float bedPoolDist = length((bedSurfHit - uSnellCenterXZ) * vec2(0.088, 0.072));
           float bedShaftPool = exp(-bedPoolDist * bedPoolDist * 0.85);
           float bedWaveMod = uQualityLevel >= 0.5
             ? (0.90 + 0.10 * sin(bedSurfHit.x * 0.52 + uTime * 0.62) * cos(bedSurfHit.y * 0.46 - uTime * 0.50))
             : 0.95;
           float bedDepthNorm = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);
           // Natural underwater Beer-Lambert seabed attenuation + balanced foreground depth framing (A45 bright warm sand + strict vertical↓ surface -> seabed!)
           float fgDepthShade = smoothstep(-14.0, 6.2, vOsWorldPos.z) * 0.16 * bwN.x;
           float sideShade = smoothstep(3.8, 11.8, abs(vOsWorldPos.x + 0.3)) * 0.06 * bwN.x;
           float fgShadowMask = clamp(fgDepthShade * 1.25 + sideShade, 0.0, 0.34);
           float bedAtten = mix(0.80, 0.138, pow(bedDepthNorm, 1.34)) * mix(0.76, 1.00, bedShaftPool * bedWaveMod);
           bedAtten = clamp(bedAtten - fgDepthShade - sideShade, 0.122, 0.82);
           gl_FragColor.rgb *= mix(1.0, bedAtten, clamp(uDepthAtten * 0.94, 0.0, 1.0));
           ${deep ? /* glsl */ `
             // Bounced sky light retains the sediment grain below the canyon's shadow line.
             float skyReach = smoothstep(-29.0, -7.0, vOsWorldPos.y);
             gl_FragColor.rgb += diffuseColor.rgb * (0.055 + 0.13 * skyReach) * vec3(0.48, 0.83, 1.10);
           ` : ''}
           // Warm sunlit coral-sand balance (bright golden REF6 sand, never dull grey mud!)
           float warmSandWeight = ${deep ? '0.0' : 'sandMaskN * clamp(bwN.x + bwN.w, 0.0, 1.0) * (0.52 + 0.48 * sunLit)'};
           gl_FragColor.rgb *= mix(vec3(1.0), vec3(1.26, 1.08, 0.76), warmSandWeight);

           float biomeCausticStr = bwN.x * 0.95 + bwN.y * 0.72 + bwN.z * 0.48 + bwN.w * 0.98;
           float fgCausticFade = 1.0 - smoothstep(1.5, 9.2, vOsWorldPos.z) * 0.44 * bwN.x;
           // Clamp wetCausticBoost <= 0.85 & soft-knee compress to prevent white overexposure (#06)
           float wetCausticBoost = min(0.85, (0.58 + 0.26 * wetEdgeMask) * depthAtten * (0.68 + 0.36 * bedShaftPool * bedWaveMod) * biomeCausticStr * fgCausticFade);
           vec3 causticAdd = causticCol * cPattern * uCausticStrength * wetCausticBoost * upFacing * (0.24 + 0.76 * distFade) * trCastVis;
           gl_FragColor.rgb += causticAdd / (vec3(1.0) + causticAdd * 1.15);

           // A38 ③ Sand material class (quartz micro-grain sparkle + wet-zone low-roughness specular) + A39/A40 warm golden sand sheen
           vec3 osHalf = normalize(sunDir + osViewDirW);
           float biomeRough = bwN.x * uSandRoughness + bwN.y * 0.74 + bwN.z * 0.88 + bwN.w * 0.44;
           // Wet swales & rock seams drop roughness sharply so wet sand catches crisp specular glints!
           float surfRough = clamp(mix(armBlend.g, biomeRough, 0.56) * mix(1.0, 0.46, wetEdgeMask), 0.16, 0.96);
           float specPow = mix(54.0, 10.0, surfRough);
           float microSpec = pow(max(dot(osN, osHalf), 0.0), specPow);
           float wetSpecHighlight = smoothstep(0.22, 0.88, microSpec) * (0.12 + uSandWetSpecStr * 0.52 * wetEdgeMask) * sunLit;
           // High-frequency view-dependent quartz sand-grain glint across sunlit sand ripples (A38 ③)
           vec2 grainUv = vOsWorldPos.xz * 26.0;
           vec2 grainCell = floor(grainUv);
           float gRand = tHash(grainCell);
           float gView = sin(dot(grainCell, vec2(12.7, 31.3)) + dot(osViewDirW.xz, vec2(8.5, 6.2)));
           vec2 grainCenter = 0.23 + 0.54 * fract(gRand * vec2(13.37, 27.73));
           float grainRadius = 0.08 + gRand * 0.10;
           float grainFootprint = length(fwidth(grainUv));
           float grainEdge = grainRadius - length(fract(grainUv) - grainCenter);
           float grainSpark = smoothstep(-0.04, max(0.04, grainFootprint), grainEdge);
           float quartzGlint = grainSpark * smoothstep(0.81, 0.98, gRand * (0.55 + 0.45 * gView)) * sandMaskN * uSandGrainStr * trCastVis * (1.0 - fgShadowMask * 0.75);
           float sandNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
           float wetFresnel = pow(1.0 - sandNdv, max(2.2, uSandRimPower)) * (uSandRimStr * 0.45 + uSandWetSpecStr * 0.24 * wetEdgeMask) * (1.0 + uSandMetalness * 1.5) * sunLit;
           float glintMod = 0.72 + 0.28 * sin(vOsWorldPos.x * 1.1 + vOsWorldPos.z * 0.9 + uTime * 1.4);
           vec3 wetSpecCol =
             mix(vec3(1.00, 0.88, 0.66), vec3(0.88, 0.84, 0.70), clamp(wN.w + wN.z * 0.35, 0.0, 1.0)) * bwN.x +
             vec3(0.84, 0.74, 0.86) * bwN.y +
             vec3(0.60, 0.70, 0.86) * bwN.z +
             vec3(1.02, 0.90, 0.66) * bwN.w;
           gl_FragColor.rgb += wetSpecCol * (wetSpecHighlight + wetFresnel * glintMod * upFacing) * (0.35 + 0.65 * distFade);
           gl_FragColor.rgb += vec3(1.05, 0.96, 0.76) * quartzGlint * (0.30 + 0.70 * distFade);

           // ── A38 ⑤: Wet Sand -> Shallow Water -> Deep Water 3-Stage Transition + Shoreline Foam Band + Wet Reflection ──
           float shoreNoise = tFbm(vOsWorldPos.xz * 0.42 + vec2(uTime * 0.04, -uTime * 0.03));
           float basinDist = length((vOsWorldPos.xz - vec2(-0.2, 3.8)) * vec2(0.068, 0.056));
           // 3-Stage Seabed Water Transition:
           //   Stage 1 (Wet Sand, waterStageT < 0.36): raised sunlit golden shoal sand with moist sheen & warm wet reflection
           //   Stage 2 (Shallow Water, 0.36..0.68): translucent shallow tidal channel & rock-border shoal water
           //   Stage 3 (Deep Water, > 0.68): deeper reef basins & outer drop-offs with calm Beer-Lambert deep absorption
           float waterStageT = clamp(
             smoothstep(0.46, 1.38, basinDist + shoreNoise * 0.14) * 0.78 +
             clamp(wN.z * 0.28 + wN.w * 0.62, 0.0, 0.62) +
             (1.0 - smoothstep(-0.02, 0.20, vOsWorldPos.y)) * 0.18 -
             wN.x * 0.22,
             0.0,
             1.0
           );
           float stageWetSand = 1.0 - smoothstep(0.22, 0.44, waterStageT);
           float stageShallow = smoothstep(0.22, 0.44, waterStageT) * (1.0 - smoothstep(0.60, 0.84, waterStageT));
           float stageDeep    = smoothstep(0.60, 0.88, waterStageT);

           // Stage 1 (Wet Sand): subtle warm sunlit wet-sand chroma (respects sand <= 0.25 cap)
           gl_FragColor.rgb *= mix(vec3(1.0), vec3(1.05, 0.97, 0.86), stageWetSand * sandMaskN * 0.40);
           // Stage 2 (Shallow Water): calm translucent shallow-water aqua glaze along channels & shoal margins
           vec3 shallowAquaGlaze = vec3(0.36, 0.58, 0.64);
           float shallowMask = stageShallow * smoothstep(0.42, 0.82, basinDist + wN.z * 0.4 + wN.w * 0.5);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.88 + shallowAquaGlaze * 0.14, shallowMask * 0.42 * (0.35 + 0.65 * distFade));
           // Stage 3 (Deep Water): calm Beer-Lambert deep ocean slate-cobalt absorption in deep troughs & outer reef basins
           vec3 deepWaterAbsorb = gl_FragColor.rgb * vec3(0.74, 0.86, 1.04) + vec3(0.008, 0.022, 0.056);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, deepWaterAbsorb, stageDeep * 0.46 * smoothstep(7.5, 22.0, camDist));

           // Subtle live scene reflection sheen on wet sand & shallow water pools (preserves golden sand warmth!)
           float wetReflWeight = clamp((stageShallow * 0.78 + stageWetSand * wetEdgeMask * 0.34) * sandMaskN * upFacing, 0.0, 1.0);
           if (wetReflWeight > 0.0 && uReflectionPass < 0.5 && uReflectionStrength > 0.01) {
             vec2 bedScreenUv = (vOsClipPos.xy / max(vOsClipPos.w, 0.0001)) * 0.5 + 0.5;
             vec2 bedReflUv = clamp(
               vec2(bedScreenUv.x, 1.0 - bedScreenUv.y) + uSeabedRefraction *
                 (osN.xz * vec2(0.035, 0.048) + vec2(sin(vOsWorldPos.z * 1.4 + uTime * 1.2) * 0.007, 0.0)),
               vec2(0.008),
               vec2(0.992)
             );
             vec4 bedRefl = texture2D(uSceneReflectionMap, reflectionTextureUv(bedReflUv));
             float bedFresnel = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.2);
             float reflLuma = dot(bedRefl.rgb, vec3(0.299, 0.587, 0.114));
             vec3 warmWetRefl = mix(vec3(reflLuma) * vec3(1.08, 0.96, 0.78), bedRefl.rgb * vec3(1.02, 0.98, 0.88), 0.38);
             gl_FragColor.rgb += warmWetRefl * wetReflWeight * bedRefl.a * (0.04 + 0.16 * bedFresnel) * uReflectionStrength * distFade;
           }

           // Subtle translucent seabed silt/foam rim hugging rock & shoal margins (restrained so it never forms white cow-spots!)
           float tidePulse = sin(uTime * 1.05 + flowP * 0.55 + shoreNoise * 3.2) * 0.024;
           float waterlineBand = exp(-pow((waterStageT - (0.38 + tidePulse)) / 0.068, 2.0)) * sandMaskN * smoothstep(0.45, 0.75, basinDist);
           float rockShoreBand = smoothstep(0.14, 0.38, (wN.x + wN.y) * (wN.z + wN.w) * 3.6) * upFacing;
           float foamBandMask = clamp(max(waterlineBand * 0.68, rockShoreBand * 0.72), 0.0, 1.0) * (0.24 + 0.76 * distFade);
           vec2 foamUv = vOsWorldPos.xz * 1.80 + flowDir * (uTime * 0.18);
           float foamCellA = tNoise(foamUv * 2.5 + vec2(shoreNoise * 2.1, -shoreNoise * 1.7));
           float foamCellB = tNoise(foamUv * 5.6 - vec2(uTime * 0.20, uTime * 0.13));
           float foamLace = smoothstep(0.50, 0.84, foamCellA * 0.58 + foamCellB * 0.48);
           float foamEdgeFiligree = smoothstep(0.38, 0.74, foamCellB) * smoothstep(0.52, 0.88, foamBandMask);
           float foamAlpha = clamp((foamLace * 0.55 + foamEdgeFiligree * 0.30) * foamBandMask * 0.32, 0.0, 0.26);
           vec3 foamColor = mix(vec3(0.76, 0.84, 0.82), vec3(0.88, 0.90, 0.84), foamCellB);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, foamColor, foamAlpha);

           // Enforce terrain per-layer saturation cap (A45 clean vivid caps) before distance desaturation & fog
           float postLayerCap = clamp(uSandMaxSat * (wN.x + wN.y) + mix(uSandMaxSat, uRockMaxSat, 0.5) * wN.z + uRockMaxSat * wN.w, uSandMaxSat, uRockMaxSat);
           gl_FragColor.rgb = osClampSrgbSaturation(gl_FragColor.rgb, postLayerCap);
           // #09/A45: Translucent deep-ocean indigo seabed floor prevents pitch-black charcoal shadows (darkFrac <= 1.5%)
           gl_FragColor.rgb = max(gl_FragColor.rgb, vec3(0.014, 0.026, 0.054));

           // Unified underwater seabed height fog + 8%/20m distance desaturation
           ${buildUnderwaterHeightFogGlsl({
             fogScaleExpr: '1.0',
             midStrength: 0.16,
             midClamp: 0.26,
             farStrength: 0.44,
             farClamp: 0.44,
             heightScale: 0.78,
             nearStartOffset: 2.0,
           })}
           // Mid-far seabed geological relief so deep outer basins retain layered sandbars, rock shelves & seabed grain through mist
           {
             float bedFarPresence = smoothstep(12.0, 38.0, camDist);
             // Use elevation on the canyon walls so the relief follows a vertical face.
             vec2 bedUv = ${deep ? 'mix(vOsWorldPos.xz, vec2(dot(vOsWorldPos.xz, vec2(0.8, 0.6)), vOsWorldPos.y), steepN)' : 'vOsWorldPos.xz'};
             vec2 bedWarpV = vec2(
               tFbm(bedUv * 0.11 + vec2(1.2, -0.9)),
               tFbm(bedUv * 0.12 + vec2(-2.7, 3.4))
             );
             vec2 bedWp = bedUv + (bedWarpV - 0.5) * 6.0;
             float bedDune = sin((bedWp.x * 0.30 + bedWp.y * 0.24) * 3.14159);
             float bedShelf = sin((vOsWorldPos.y * 1.05 + bedWarpV.x * 2.2${deep ? ' + steepN * bedWarpV.y * 4.0' : ''}) * 3.14159) * (0.45 + 0.55 * steepN);
             float bedGravel = (tFbm(bedWp * 0.58 + vec2(3.1, -2.4)) - 0.5) * 2.0;
             float bedMicro = (tFbm(bedWp * 1.55 - vec2(1.7, 2.8)) - 0.5) * 2.0;
             float bedRidge = (1.0 - abs((tFbm(bedWp * 0.36 + vec2(-4.2, 1.8)) - 0.5) * 2.0)) * 2.0 - 1.0;
             float bedRel = (bedDune * 0.18 + bedShelf * 0.16 + bedGravel * 0.34 + bedMicro * 0.30 + bedRidge * 0.24) * bedFarPresence;
             gl_FragColor.rgb *= clamp(1.0 + bedRel, 0.52, 1.52);
             ${deep ? /* glsl */ `
               // Shallow-angle light picks out the upstream slope of each sand ripple.
               float sand = (wN.x + wN.y) * upFacing;
               float current = dot(vOsWorldPos.xz, vec2(3.3, 11.0)) + 5.8 * bedMicro + 8.0 * bedGravel;
               float ridge = smoothstep(0.36, 1.0, sin(current)) - 0.48 * smoothstep(0.0, 1.0, cos(current));
               float sediment = smoothstep(-0.32, 0.15, bedGravel + bedMicro * 0.65 + wN.x * 0.42 - wN.y * 0.36);
               // Luminous moonlit pearl-sand crests contrasting with crystalline aquamarine troughs.
               vec3 silt = mix(vec3(0.64, 1.12, 1.32), vec3(1.38, 1.29, 1.12), sediment);
               float grains = tNoise(vOsWorldPos.xz * 49.0) - 0.5;
               silt *= 1.0 + (0.20 * ridge + 0.34 * grains * (1.0 - smoothstep(4.0, 12.0, camDist))) * distFade;
               gl_FragColor.rgb *= mix(vec3(1.0), silt, sand);
               // Subtle dreamy aqua-pearl shimmer on upward sand caustics in deep water.
               float dreamCaustic = smoothstep(0.55, 0.96, sin(current * 0.62 - uTime * 0.85) * 0.5 + 0.5) * sand * distFade;
               gl_FragColor.rgb += vec3(0.014, 0.048, 0.062) * dreamCaustic;
             ` : ''}
           }
           ${fireLight(0.46)}
           #include <dithering_fragment>`,
        );
  };
  return mat;
}

export function createDeepTerrainMaterial(mats: OceanStarMaterials): THREE.MeshToonMaterial {
  return createSeabedTerrainMaterial(mats.gradientMap, mats.shared, mats.causticMap, mats.terrainTextures, true);
}

/**
 * Underwater upper water-surface dome viewed from beneath (§7, REF5 & REF6).
 * Physically grounded underwater optical ceiling (ZERO sky, ZERO clouds, ZERO flat painted texture!):
 * - World-plane projection of six travelling swells and capillary waves.
 * - Wave normals govern Fresnel transmission, the Snell window and total internal reflection.
 * - View-angle dependent Beer-Lambert water-column optical depth gradient & quality-tier mobile scaling.
 */
function createWaterSurfaceDomeShader(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: shared.uTime,
      uFireLight: shared.uFireLight,
      uSunDirWorld: shared.uSunDirWorld,
      uQualityLevel: shared.uQualityLevel,
      uBiomeLightMul: shared.uBiomeLightMul,
      uBiomeWaterTint: shared.uBiomeWaterTint,
      uWaterIor: { value: 1.333 },
      uFogFarColor: shared.uFogFarColor,
      uCausticMap: shared.uCausticMap,
      uSceneReflectionMap: shared.uSceneReflectionMap,
      uReflectionSize: shared.uReflectionSize,
      uReflectionRotated: shared.uReflectionRotated,
      uUpsampleReflection: shared.uUpsampleReflection,
      uReflectionStrength: shared.uReflectionStrength,
      uReflViewProj: shared.uReflViewProj,
      uReflPlaneY: shared.uReflPlaneY,
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = position;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec4 uFireLight;
      uniform vec3 uSunDirWorld;
      uniform float uQualityLevel;
      uniform float uBiomeLightMul;
      uniform vec3 uBiomeWaterTint;
      uniform float uWaterIor;
      uniform vec3 uFogFarColor;
      uniform sampler2D uCausticMap;
      ${ReflectionUpsampling}
      uniform float uReflectionStrength;
      uniform mat4 uReflViewProj;
      uniform float uReflPlaneY;
      varying vec3 vWorldDir;
      ${OS_SAT_CLAMP_GLSL}
      ${SurfaceSwell}

      vec4 evalLiquidSurfaceWaves(vec2 p, float time) {
        vec4 wave = oceanSwell(p, time);
        float chop = dot(p, vec2(-0.59, -0.47)) - time * 1.82 + wave.y * 3.2;
        wave.xy += vec2(-0.076, -0.061) * cos(chop);
        wave.z += 0.11 * sin(chop);
        if (uQualityLevel >= 0.5) {
          vec2 kA = vec2(0.91, 0.69);
          vec2 kB = vec2(-1.29, 1.02);
          float a = dot(p, kA) + time * 2.25 + (wave.x - wave.y) * 3.4;
          float b = dot(p, kB) - time * 2.85 + wave.x * 4.2;
          wave.xy += kA * (cos(a) * 0.045) + kB * (cos(b) * 0.023);
          wave.z += sin(a) * 0.052 + sin(b) * 0.029;
          wave.w += sin(a) * 0.14 + sin(b) * 0.10;
        }
        return wave;
      }

      // Unpolarized dielectric Fresnel, including the limit at the critical angle.
      float waterFresnel(float incidence, float transmission) {
        float s = (uWaterIor * incidence - transmission) / max(0.0001, uWaterIor * incidence + transmission);
        float p = (incidence - uWaterIor * transmission) / max(0.0001, incidence + uWaterIor * transmission);
        return 0.5 * (s * s + p * p);
      }

      vec2 projectedReflectionUv(vec4 clip) {
        return clip.xy / max(clip.w, 0.0001) * 0.5 + 0.5;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float upY = clamp(d.y, 0.0, 1.0);

        // NOTE: Shader outputs LINEAR HDR RGB (OutputPass applies ACES + linear->sRGB gamma ~pow(x, 0.4545)).
        // Keep deep water troughs truly dark in linear space so they render as rich ocean sapphire/cobalt,
        // NOT washed-out milky pastel sky-blue!

        // 1) View-angle dependent 4-Band Underwater Depth Gradient (A45: luminous REF6 turquoise-azure, ZERO >0.85 neon!)
        float opticalPath = clamp(1.0 / max(upY + 0.08, 0.10), 1.0, 9.0);
        vec3 waterTransmit = exp(-opticalPath * vec3(0.45, 0.18, 0.075));
        vec3 abyssInkBlue = vec3(0.036, 0.098, 0.225); // Band 4: deep ocean cobalt
        vec3 deepCobalt   = vec3(0.075, 0.235, 0.475); // Band 3: vibrant oceanic cobalt-cerulean
        vec3 midCerulean  = vec3(0.145, 0.425, 0.695); // Band 2: clear sunlit REF6 azure
        vec3 shallowCyan  = vec3(0.285, 0.665, 0.860); // Band 1: luminous shallow aquamarine
        float downDepth = 1.0 - smoothstep(-0.32, 0.02, d.y);
        vec3 waterCol = mix(deepCobalt, midCerulean, smoothstep(0.0, 0.14, upY));
        waterCol = mix(waterCol, shallowCyan, smoothstep(0.10, 0.44, upY));
        waterCol = mix(waterCol, abyssInkBlue, downDepth * 0.85);
        waterCol *= mix(vec3(0.78, 0.88, 1.0), vec3(1.0), clamp(waterTransmit.b * 1.35, 0.0, 1.0));

        // 2) Exact world-plane intersection onto the true overhead water-air plane (y = uReflPlaneY = 16.5m)
        float ceilingMask = smoothstep(0.06, 0.18, upY);
        float camBelowWater = max(0.40, uReflPlaneY - cameraPosition.y);
        float planeT = camBelowWater / max(upY, 0.045);
        vec3 surfHitWorld = cameraPosition + d * min(planeT, 185.0);
        vec4 wv = evalLiquidSurfaceWaves(surfHitWorld.xz, uTime);
        // At long paths the unresolved slopes converge to the mean surface plane.
        vec2 waveGrad = wv.xy * mix(0.48, 0.20, smoothstep(24.0, 105.0, planeT));
        vec3 surfNormal = normalize(vec3(waveGrad.x, -1.0, waveGrad.y));
        float incidence = clamp(dot(d, -surfNormal), 0.0, 1.0);
        float sin2Transmission = uWaterIor * uWaterIor * (1.0 - incidence * incidence);
        float angularSpread = clamp(0.035 + fwidth(sin2Transmission) * 1.4 + planeT * 0.0012, 0.035, 0.14);
        float transmissionFraction = 1.0 - smoothstep(1.0 - angularSpread, 1.0 + angularSpread, sin2Transmission);
        float cosTransmission = sqrt(max(angularSpread * 0.26, 1.0 - sin2Transmission));
        float fresnel = mix(1.0, waterFresnel(incidence, cosTransmission), transmissionFraction);
        vec3 transmittedDir = refract(d, surfNormal, uWaterIor);
        vec2 sunInAirXZ = uSunDirWorld.xz * uWaterIor;
        vec3 sunInAir = vec3(sunInAirXZ.x, sqrt(max(0.0, 1.0 - dot(sunInAirXZ, sunInAirXZ))), sunInAirXZ.y);
        float sunGlint = pow(max(dot(transmittedDir, sunInAir), 0.0), 42.0);
        float focus = smoothstep(0.22, 0.78, wv.w);
        vec2 rippleUv = surfHitWorld.xz * 0.132 + wv.xy * 0.16 + vec2(0.018, 0.010) * uTime;
        vec3 rippleLens = texture2D(uCausticMap, rippleUv).rgb;
        float slopeAcross = dot(wv.xy, vec2(0.68, -0.73));
        float waveFace = smoothstep(-0.26, 0.37, slopeAcross);
        float facetWidth = 0.07 + 0.08 * rippleLens.g;
        float facet = 1.0 - smoothstep(0.014, facetWidth, abs(slopeAcross - 0.16));
        float openedLens = smoothstep(0.24, 0.70, wv.w * 0.67 + rippleLens.g * 0.33);
        float waterLines = (0.23 + 0.77 * facet) * openedLens * (rippleLens.r * rippleLens.r + 0.24 * rippleLens.b);
        vec3 transmission = mix(vec3(0.13, 0.36, 0.59), vec3(0.41, 0.70, 0.83), focus * 0.68 + 0.22 * cosTransmission + 0.10 * waveFace);
        transmission += vec3(0.19, 0.27, 0.29) * waterLines;
        transmission += vec3(0.66, 0.52, 0.28) * sunGlint * (0.18 + 0.47 * focus);

        vec3 reflectedDir = reflect(d, surfNormal);
        float reflectedHaze = smoothstep(-0.74, 0.12, reflectedDir.y);
        float crest = smoothstep(-0.45, 0.65, wv.z);
        vec3 mirror = mix(vec3(0.066, 0.171, 0.329), vec3(0.164, 0.392, 0.595), reflectedHaze * 0.54 + focus * 0.46);
        mirror += vec3(0.10, 0.21, 0.26) * (waterLines * (0.45 + 0.52 * waveFace) + crest * focus * 0.56);

        if (uReflectionStrength > 0.0 && ceilingMask * fresnel > 0.02) {
          vec4 reflClip = uReflViewProj * vec4(surfHitWorld, 1.0);
          vec2 baseReflUv = projectedReflectionUv(reflClip);
          float reflInBounds =
            step(0.05, reflClip.w) *
            smoothstep(0.01, 0.08, baseReflUv.x) * smoothstep(0.01, 0.08, 1.0 - baseReflUv.x) *
            smoothstep(0.01, 0.08, baseReflUv.y) * smoothstep(0.01, 0.08, 1.0 - baseReflUv.y);
          vec3 offset = vec3(waveGrad.x, 0.0, waveGrad.y) * min(4.1, planeT * (0.13 + 0.17 * focus));
          vec2 warpedUv = projectedReflectionUv(reflClip + uReflViewProj * vec4(offset, 0.0));
          vec2 reflUv = clamp(warpedUv, vec2(0.004), vec2(0.996));
          vec2 alongWave = (warpedUv - baseReflUv) * (0.24 + 0.18 * focus);
          vec2 acrossWave = vec2(-alongWave.y, alongWave.x) * 0.53;
          vec4 r0 = sampleReflection(reflUv);
          vec4 r1 = texture2D(uSceneReflectionMap, reflectionTextureUv(clamp(reflUv + alongWave, 0.004, 0.996)));
          vec4 r2 = texture2D(uSceneReflectionMap, reflectionTextureUv(clamp(reflUv - alongWave + acrossWave, 0.004, 0.996)));
          vec4 r3 = texture2D(uSceneReflectionMap, reflectionTextureUv(clamp(reflUv - acrossWave, 0.004, 0.996)));
          vec4 sceneRefl = (r0 * 0.40 + r1 * 0.20 + r2 * 0.20 + r3 * 0.20);
          vec3 reflectTransmit = exp(-min(planeT, 120.0) * vec3(0.020, 0.009, 0.005));
          vec3 liquidScene = mix(vec3(0.046, 0.142, 0.29), sceneRefl.rgb, reflectTransmit);
          float reflectWeight = uReflectionStrength * reflInBounds * sceneRefl.a;
          mirror = mix(mirror, liquidScene, reflectWeight * (0.56 + 0.12 * (1.0 - crest)));
        }

        if (uFireLight.w > 0.0 && ceilingMask > 0.0) {
          vec3 source = uFireLight.xyz - surfHitWorld;
          float along = max(0.0, dot(source, reflectedDir));
          vec3 miss = source - along * reflectedDir;
          float glimmer = exp(-dot(miss, miss) * 1.6) / (1.0 + 0.06 * along * along);
          mirror += vec3(1.0,0.27,0.042) * uFireLight.w * glimmer * (0.48 + focus);
        }
        vec3 surfaceCol = mix(transmission, mirror, fresnel);
        vec3 col = mix(waterCol, surfaceCol, ceilingMask * 0.96);
        float pelagicHaze = exp(-pow((d.y - 0.16) / 0.16, 2.0));
        col += vec3(0.032, 0.080, 0.128) * pelagicHaze;

        // Soft pelagic horizon mist harmonizing distant ridges & outer seabed cleanly into water dome perspective
        float horizonFogBand = exp(-pow((d.y - 0.025) / 0.095, 2.0));
        col = mix(col, uFogFarColor * 0.88, horizonFogBand * 0.36);

        // Apply active biome water-column shift
        col *= mix(vec3(1.0), uBiomeWaterTint, 0.65);
        col *= mix(1.0, uBiomeLightMul, 0.58);

        // Compress bright crests together so the color and slope variations survive the highlight shoulder.
        col = osClampSrgbSaturation(col, 0.68);
        col /= 1.0 + max(0.0, max(col.r, max(col.g, col.b)) - 0.78) * 0.46;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  mat.userData.waterPhysics = {
    snellWindow: true,
    totalInternalReflection: true,
    multiFreqRipples: true,
    waveOctaves: 6,
    ior: 1.333,
    waterDepthBands: 4,
    sceneReflection: true,
  };
  mat.userData.waterReflection = {
    enabled: true,
    type: 'planar-mirrored-rt',
    reflectsSceneContent: true,
  };
  return mat;
}

/**
 * Single scattering integrated along the part of the view ray inside each sunbreak.
 * The proxy faces only bound the interval. Light and shadow are evaluated in its interior.
 */
export function createGodRayMaterial(shared: GenshinSharedUniforms, deep = false): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    defines: deep ? { DEEP_WATER: 1 } : {},
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    uniforms: {
      uTime: shared.uTime,
      uBiomeGodRayMul: shared.uBiomeGodRayMul,
      uBiomeLightMul: shared.uBiomeLightMul,
      uWaterSurfaceY: shared.uWaterSurfaceY,
      uSunDirWorld: shared.uSunDirWorld,
      uSceneDepth: shared.uSceneDepth,
      uUseSceneDepth: shared.uUseSceneDepth,
      uResolution: shared.uResolution,
      uCameraNear: shared.uCameraNear,
      uCameraFar: shared.uCameraFar,
      uSunShadowMap: shared.uSunShadowMap,
      uSunShadowMatrix: shared.uSunShadowMatrix,
      uFarSunShadowMatrix: shared.uFarSunShadowMatrix,
      uHasShadowMap: shared.uHasShadowMap,
      uColorDeep: { value: new THREE.Color(0xe6b454) },
      uColorSurface: { value: new THREE.Color(0xffda90) },
      uColorCore: { value: new THREE.Color(0xffe0b0) },
      uColorEdge: { value: new THREE.Color(0x9fd8ff) },
      uOpacity: { value: 0.56 },
      uDeepSamples: { value: 8 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWaterSurfaceY;
      in vec4 aShaftParams; // phase, transmission weight, bend amplitude, intensity
      in vec4 aShaftStyle;  // flicker frequency, color temperature, softness, depth layer (+3 offshore)
      out vec3 vExitWorld;
      out vec3 vExitLocal;
      out float vExitViewZ;
      flat out vec3 vEyeLocal;
      flat out vec4 vShaftParams;
      flat out vec4 vShaftStyle;
      flat out vec4 vEntryWave;
      flat out vec4 vShaftShape;
      flat out vec4 vShaftOrientation;
      ${SurfaceSwell}

      void main() {
        mat4 world = modelMatrix * instanceMatrix;
        vec3 origin = world[3].xyz;
        vec3 axisX = world[0].xyz;
        vec3 axisY = world[1].xyz;
        vec3 axisZ = world[2].xyz;
        vec3 eye = cameraPosition - origin;
        vEyeLocal = vec3(dot(eye, axisX) / dot(axisX, axisX),
                         dot(eye, axisY) / dot(axisY, axisY),
                         dot(eye, axisZ) / dot(axisZ, axisZ));
        vec2 entry = origin.xz + axisY.xz * ((uWaterSurfaceY - origin.y) / axisY.y);
        vec4 wave = oceanSwell(entry, uTime);
        vEntryWave = wave;
        vShaftParams = aShaftParams;
        vShaftStyle = aShaftStyle;
        float phase = aShaftParams.x;
        float seed = fract(phase * 1.713);
        float spread = mix(0.73, 1.24, seed) * (0.88 + 0.38 * aShaftStyle.z);
        float focus = smoothstep(0.13, 0.86, wave.w);
        float fork = smoothstep(0.28, 0.82, seed + wave.y * 0.45);
        float turn = phase + wave.z * 0.7;
        float swellPulse = 0.92 + 0.08 * sin(uTime * 6.2831853 * aShaftStyle.x + phase);
        float gapDepth = 0.32 + 0.40 * fract(phase * 0.657) + wave.z * 0.08;
        vShaftShape = vec4(seed, spread, focus, fork);
        vShaftOrientation = vec4(cos(turn), sin(turn), swellPulse, gapDepth);
        vExitLocal = position;
        vExitWorld = (world * vec4(position, 1.0)).xyz;
        vec4 viewExit = viewMatrix * vec4(vExitWorld, 1.0);
        vExitViewZ = -viewExit.z;
        gl_Position = projectionMatrix * viewExit;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler2DShadow;

      uniform float uTime;
      uniform float uBiomeGodRayMul;
      uniform float uBiomeLightMul;
      uniform float uWaterSurfaceY;
      uniform vec3 uSunDirWorld;
      uniform sampler2D uSceneDepth;
      uniform float uUseSceneDepth;
      uniform vec2 uResolution;
      uniform float uCameraNear;
      uniform float uCameraFar;
      uniform sampler2DShadow uSunShadowMap;
      uniform mat4 uSunShadowMatrix;
      uniform mat4 uFarSunShadowMatrix;
      uniform float uHasShadowMap;
      uniform vec3 uColorDeep;
      uniform vec3 uColorSurface;
      uniform vec3 uColorCore;
      uniform vec3 uColorEdge;
      uniform float uOpacity;
      #ifdef DEEP_WATER
        uniform int uDeepSamples;
      #endif

      in vec3 vExitWorld;
      in vec3 vExitLocal;
      in float vExitViewZ;
      flat in vec3 vEyeLocal;
      flat in vec4 vShaftParams;
      flat in vec4 vShaftStyle;
      flat in vec4 vEntryWave;
      flat in vec4 vShaftShape;
      flat in vec4 vShaftOrientation;
      out vec4 fragColor;

      ${ShadowCascadeBlend}

      float shaftShadow(mat4 matrix, vec3 pos, vec2 penumbra, vec2 lowerBound, vec2 upperBound) {
        vec3 proj = (matrix * vec4(pos, 1.0)).xyz;
        if (any(lessThan(proj.xy, lowerBound)) || any(greaterThan(proj.xy, upperBound)) ||
            proj.z < 0.0 || proj.z > 1.0) return 1.0;
        vec2 uv = clamp(proj.xy + penumbra, lowerBound, upperBound);
        // Compare in light space just above the sample to keep the penumbra on the rock edge.
        return texture(uSunShadowMap, vec3(uv, proj.z - 0.00038));
      }

      float visibilityAt(vec3 pos, float distanceToEye, vec2 penumbra) {
        if (uHasShadowMap < 0.5) return 1.0;
        if (uHasShadowMap < 1.5) return shaftShadow(uSunShadowMatrix, pos, penumbra, vec2(0.001), vec2(0.999));
        float weight = farShadowWeight(distanceToEye);
        float nearLit = weight < 1.0 ? shaftShadow(uSunShadowMatrix, pos, penumbra, vec2(0.001), vec2(0.999)) : 1.0;
        float farLit = weight > 0.0 ? shaftShadow(uFarSunShadowMatrix, pos, penumbra * 0.5, vec2(0.501), vec2(0.999)) : 1.0;
        return mix(nearLit, farLit, weight);
      }

      float ellipseDensity(vec2 offset, vec2 radius) {
        vec2 q = offset / radius;
        float inside = max(0.0, 1.0 - dot(q, q));
        return inside * inside;
      }

      void main() {
        vec3 eyeToExit = vExitWorld - cameraPosition;
        float exitDistance = length(eyeToExit);
        vec3 direction = eyeToExit / exitDistance;
        vec3 localRay = (vExitLocal - vEyeLocal) / exitDistance;
        vec3 raySign = mix(vec3(-1.0), vec3(1.0), greaterThanEqual(localRay, vec3(0.0)));
        vec3 invRay = raySign / max(abs(localRay), vec3(0.00001));
        vec3 bounds = vec3(1.25, 0.5, 1.25);
        vec3 entryPlanes = (-raySign * bounds - vEyeLocal) * invRay;
        float entry = max(0.0, max(entryPlanes.x, max(entryPlanes.y, entryPlanes.z)));
        float stop = exitDistance;
        float sceneDistance = exitDistance + 2.0;
        if (uUseSceneDepth > 0.5) {
          float rawDepth = texture(uSceneDepth, gl_FragCoord.xy / uResolution).r;
          float sceneViewZ = uCameraNear * uCameraFar / (uCameraFar - rawDepth * (uCameraFar - uCameraNear));
          sceneDistance = sceneViewZ * exitDistance / max(vExitViewZ, 0.0001);
          stop = min(stop, sceneDistance);
        }
        if (stop <= entry) discard;

        float phase = vShaftParams.x;
        float seed = vShaftShape.x;
        float layer = mod(vShaftStyle.w, 3.0);
        float offshore = step(3.0, vShaftStyle.w);
        float edge = vShaftStyle.z;
        float spread = vShaftShape.y;
        float focus = vShaftShape.z;
        vec2 across = vShaftOrientation.xy;
        mat2 basis = mat2(across.x, -across.y, across.y, across.x);
        float swellPulse = vShaftOrientation.z;
        float fork = vShaftShape.w;
        float gapDepth = vShaftOrientation.w;

        vec2 energy = vec2(0.0); // focused warm scattering, diffuse blue envelope
        #ifdef DEEP_WATER
          const int VOL_STEPS = 8;
          float stepSize = (stop - entry) / float(uDeepSamples);
        #else
          const int VOL_STEPS = 6;
          float stepSize = (stop - entry) / float(VOL_STEPS);
        #endif
        vec2 shadowOffset = across * 0.70;
        const mat2 goldenAngle = mat2(-0.73737, 0.67549, -0.67549, -0.73737);
        for (int i = 0; i < VOL_STEPS; ++i) {
          #ifdef DEEP_WATER
            if (i >= uDeepSamples) break;
          #endif
          float t = entry + (float(i) + 0.5) * stepSize;
          vec3 local = vEyeLocal + localRay * t;
          vec3 world = cameraPosition + direction * t;
          float waterDepth = uWaterSurfaceY - world.y;
          float down = clamp(0.5 - local.y, 0.0, 1.0);
          float endFade = smoothstep(0.04, 0.27 + 0.33 * seed, local.y + 0.5);
          float contactFade = smoothstep(0.0, 0.79, sceneDistance - t);
          float envelope = smoothstep(0.05, 2.5, waterDepth) * endFade * contactFade;
          vec2 center = basis * vEntryWave.xy * vShaftParams.z * (0.28 + 1.15 * down);
          // Superposed lenses diverge with depth. Their overlap changes the core and penumbra along the shaft.
          float wavePhase = down * (4.7 + 3.8 * seed) + phase + vEntryWave.z * 2.8 - uTime * 0.52;
          vec2 shear = vec2(sin(wavePhase), cos(wavePhase * 0.71 + phase));
          center += shear * (0.10 + 0.12 * down);
          vec2 offset = basis * local.xz - center;

          float lensOverlap = smoothstep(-0.83, 0.86, shear.x + 0.46 * shear.y);
          float radius = mix(0.32, 0.70, down) * spread * (0.77 + 0.48 * lensOverlap);
          #ifdef DEEP_WATER
            // Moving ripples shear the penumbra into small, irregular threads at the edges.
            float ripple = sin(local.y * 38.0 + offset.x * 8.0 + phase - uTime * 0.57)
                         * cos(local.y * 21.0 - offset.y * 9.0 + phase * 1.7);
            radius *= 0.84 + 0.18 * ripple;
          #endif
          float halo = ellipseDensity(offset, radius * vec2(1.34, 1.04));
          float core = ellipseDensity(offset, radius * vec2(0.79 + 0.24 * focus, 0.49 + 0.30 * seed));
          vec2 forkCenter = vec2(0.13 + radius * 0.87, radius * (0.33 + 0.68 * shear.y)) * smoothstep(0.03, 0.67, down);
          float strand = ellipseDensity(offset - forkCenter, radius * vec2(0.54, 0.38)) * fork;
          float branch = strand * smoothstep(0.06, 0.27, down) * (1.0 - smoothstep(0.61, 0.93, down));
          float aperture = smoothstep(0.03, 0.22, abs(down - gapDepth));
          float focusTransfer = mix(0.24 + 0.37 * focus, 1.0, aperture);
          float beamStrength = (0.52 + 0.77 * focus) * (0.23 + 1.12 * lensOverlap) * focusTransfer;
          vec2 density = vec2(core * beamStrength + branch * (1.0 - 0.59 * focusTransfer), halo * (0.40 + 0.24 * edge));

          vec2 penumbra = shadowOffset * (0.00058 + 0.00011 * clamp(waterDepth, 0.0, 16.0));
          shadowOffset = goldenAngle * shadowOffset;
          if (envelope * (density.x + density.y) < 0.001) continue;
          float visibility = visibilityAt(world, t, penumbra);
          #ifdef DEEP_WATER
            float attenuation = exp(-max(0.0, waterDepth) * 0.039 - t * 0.0155);
          #else
            float attenuation = exp(-max(0.0, waterDepth) * 0.049 - t * 0.019);
          #endif
          attenuation *= 1.0 - 0.62 * smoothstep(25.0, 64.0, t);
          energy += density * visibility * envelope * attenuation;
        }

        float nearGuard = smoothstep(2.0, 6.5, (entry + stop) * 0.5);
        float layerGain = layer < 0.5 ? 0.54 : (layer > 1.5 ? 0.69 : 1.0);
        float forward = 0.88 + 0.24 * pow(max(dot(direction, uSunDirWorld), 0.0), 2.0);
        float transmission = 0.52 + 0.74 * seed;
        float gain = stepSize * swellPulse * layerGain * nearGuard * forward * transmission *
                     vShaftParams.y * vShaftParams.w * uOpacity * min(uBiomeGodRayMul, 1.45);
        float waterClarity = smoothstep(0.26, 1.04, uBiomeLightMul);
        float focused = 0.74 * (1.0 - exp(-energy.x * gain * 6.5)) * mix(0.57, 1.0, waterClarity);
        focused *= mix(1.0, 0.23, offshore);
        float diffuse = 0.48 * (1.0 - exp(-energy.y * gain * 1.95));

        float colorTemp = vShaftStyle.y;
        vec3 gold = mix(uColorCore, uColorSurface, 0.48 + colorTemp * 0.32);
        gold = mix(uColorDeep, gold, 0.62 + 0.24 * focus);
        gold *= vec3(3.48 + colorTemp * 0.24, 2.19 + colorTemp * 0.11, 0.0);
        vec3 cool = uColorEdge * vec3(0.42, 0.82, 1.08);
        #ifdef DEEP_WATER
          // Prismatic dreamy underwater shafts: silky aqua-pearl core feathering into cerulean & twilight-violet penumbra.
          float coreWarmth = clamp(0.36 + colorTemp * 0.36 + focus * 0.18, 0.0, 1.0);
          vec3 deepCore = mix(vec3(0.18, 0.80, 0.96), vec3(0.74, 0.96, 0.90), coreWarmth);
          vec3 deepEdge = mix(vec3(0.08, 0.32, 0.74), vec3(0.26, 0.22, 0.72), smoothstep(0.05, 0.38, diffuse));
          fragColor = vec4(focused * deepCore * 0.78 + diffuse * deepEdge * 0.68, 1.0);
        #else
          fragColor = vec4(focused * gold + diffuse * cool, 1.0);
        #endif
      }
    `,
  });
  mat.userData.godRayVolumetric = {
    blending: 'AdditiveBlending',
    softDepthIntersection: true,
    shadowMapOcclusion: true,
    volumetricSteps: deep ? 8 : 6,
    warmCoreCoolEdge: !deep,
    coreColorHex: deep ? 0x45ccff : 0xffe0b0,
    edgeColorHex: 0x9fd8ff,
  };
  return mat;
}

/**
 * A46: Sparse glittering sunlit plankton/dust motes drifting inside the volumetric god-ray shafts.
 * Soft circular bokeh sprites rendered on Layer 2 with gentle independent twinkle & warm-core tint.
 */
function createGodRayDustMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: shared.uTime,
      uColorCore: { value: new THREE.Color(0xffe0b0) },
      uColorEdge: { value: new THREE.Color(0x9fd8ff) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute float aSize;
      attribute vec3 aMoteAnim; // x: phase, y: twinkleHz, z: warmth (0..1)
      varying float vTwinkle;
      varying float vWarmth;
      varying float vDistFade;

      void main() {
        float ph = aMoteAnim.x;
        float hz = aMoteAnim.y;
        vWarmth = aMoteAnim.z;

        // Lazy buoyant drift inside the light shaft column
        vec3 p = position;
        p.x += sin(uTime * 0.42 + ph) * 0.24 + cos(uTime * 0.22 + ph * 1.7) * 0.14;
        p.y += sin(uTime * 0.31 + ph * 1.3) * 0.32;
        p.z += cos(uTime * 0.36 + ph * 0.9) * 0.20;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -mvPos.z);
        vDistFade = smoothstep(2.0, 5.5, dist) * (1.0 - smoothstep(22.0, 42.0, dist));
        vTwinkle = 0.42 + 0.58 * pow(0.5 + 0.5 * sin(uTime * 6.2831853 * hz + ph), 2.2);

        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((aSize * 560.0) / dist, 2.2, 8.8);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorCore;
      uniform vec3 uColorEdge;
      varying float vTwinkle;
      varying float vWarmth;
      varying float vDistFade;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c) * 2.0;
        if (r > 1.0) discard;
        // Silky soft bokeh glow with tiny luminous pin-core
        float glow = exp(-r * r * 4.2);
        float core = smoothstep(0.48, 0.0, r) * 0.62;
        vec3 col = mix(uColorEdge, uColorCore, vWarmth) * (glow + core);
        float alpha = (glow * 0.78 + core * 0.52) * vTwinkle * vDistFade * 0.86;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col * alpha, 1.0);
      }
    `,
  });
}

/**
 * Physically-inspired translucent Fresnel underwater air-bubble shader (A29).
 * - True grazing-angle transparency (NormalBlending, crystal-clear center alpha ~0.035,
 *   median alpha well <= 0.45, luminous Fresnel meniscus rim, zero solid white dots)
 * - Crisp jewel-like specular pinpoint + secondary opposing caustic bounce glint
 * - Subtle underwater Snell-window reflection, internal refraction tint & thin-film rim dispersion
 * - Organic capillary non-spherical vertex deformation with analytical perturbed normals
 */
export function createBubbleMaterial(shared: GenshinSharedUniforms, tint = 0xffffff): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: shared.uTime,
      uSunDirWorld: shared.uSunDirWorld,
      uWaterSurfaceY: shared.uWaterSurfaceY,
      uBubbleTint: { value: new THREE.Color(tint) },
    },
    vertexShader: `
      uniform float uTime;
      #ifdef USE_INSTANCING
        attribute vec4 aBubbleParams; // x: seed, y: deformAmp, z: tierNorm (0..1), w: lifeAlpha
      #endif
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      varying vec3 vWorldPos;
      varying float vSeed;
      varying float vTierNorm;
      varying float vLifeAlpha;

      float evalBubbleDisp(vec3 p, float t, float seed, float amp) {
        float w1 = sin(p.y * 3.4 + t * 3.1 + seed) * cos(p.x * 2.5 - t * 2.2 + seed * 0.7);
        float w2 = sin(p.z * 3.6 - t * 2.6 + seed * 1.35) * (0.55 + 0.45 * p.y);
        // Subtle hydrostatic flattening along vertical axis (real rising bubbles are oblate)
        float oblate = -0.32 * (p.y * p.y - 0.333);
        return amp * (0.58 * w1 + 0.42 * w2 + oblate);
      }

      void main() {
        #ifdef USE_INSTANCING
          vec4 bp = aBubbleParams;
        #else
          vec4 bp = vec4(0.8, 0.055, 0.5, 1.0);
        #endif
        float seed = bp.x;
        float deformAmp = bp.y;
        vSeed = seed;
        vTierNorm = bp.z;
        vLifeAlpha = bp.w;

        vec3 n0 = normalize(normal);
        float d0 = evalBubbleDisp(n0, uTime, seed, deformAmp);
        vec3 displaced = position + n0 * d0;

        // Analytical finite-difference normal on deformed sphere so specular & Fresnel follow wobble
        vec3 upRef = abs(n0.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 tan1 = normalize(cross(upRef, n0));
        vec3 tan2 = cross(n0, tan1);
        float eps = 0.045;
        vec3 n1 = normalize(n0 + tan1 * eps);
        vec3 n2 = normalize(n0 + tan2 * eps);
        vec3 p0 = n0 * (1.0 + d0);
        vec3 p1 = n1 * (1.0 + evalBubbleDisp(n1, uTime, seed, deformAmp));
        vec3 p2 = n2 * (1.0 + evalBubbleDisp(n2, uTime, seed, deformAmp));
        vec3 deformedNormal = normalize(cross(p1 - p0, p2 - p0));
        if (dot(deformedNormal, n0) < 0.0) deformedNormal = -deformedNormal;

        vec4 wp = vec4(displaced, 1.0);
        vec3 wn = deformedNormal;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          // Exact normal transform under non-uniform instance scale M = R * S => (R*S) * S^-2
          vec3 c0 = instanceMatrix[0].xyz;
          vec3 c1 = instanceMatrix[1].xyz;
          vec3 c2 = instanceMatrix[2].xyz;
          vec3 invScaleSq = vec3(
            1.0 / max(dot(c0, c0), 1e-6),
            1.0 / max(dot(c1, c1), 1e-6),
            1.0 / max(dot(c2, c2), 1e-6)
          );
          wn = mat3(instanceMatrix) * (deformedNormal * invScaleSq);
        #endif
        wp = modelMatrix * wp;
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * wn);
        vViewDirW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDirWorld;
      uniform float uWaterSurfaceY;
      uniform vec3 uBubbleTint;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      varying vec3 vWorldPos;
      varying float vSeed;
      varying float vTierNorm;
      varying float vLifeAlpha;

      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewDirW);
        vec3 L = normalize(uSunDirWorld);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float oneMinusNdv = 1.0 - ndv;

        // 1) Grazing-angle Fresnel: crystal-clear center, crisp luminous meniscus rim
        float fresnelBroad = pow(oneMinusNdv, 2.05);
        float fresnelCrisp = pow(oneMinusNdv, 3.60);
        float edgeFeather = smoothstep(0.0, 0.065, ndv);

        // 2) Underwater Snell-window reflection & internal air-water refraction feel
        vec3 R = reflect(-V, N);
        vec3 T = refract(-V, N, 0.75); // water (1.333) -> air (1.0)
        float reflUp = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
        float waveRipple = 0.5 + 0.5 * sin(R.x * 7.5 + R.z * 6.0 + uTime * 2.2 + vSeed);
        vec3 envSeabed = vec3(0.04, 0.18, 0.38);
        vec3 envMidWater = vec3(0.14, 0.56, 0.88);
        vec3 envSnell = vec3(0.72, 0.99, 1.08) * (0.86 + 0.14 * waveRipple);
        vec3 envRefl = reflUp < 0.50
          ? mix(envSeabed, envMidWater, smoothstep(0.0, 0.50, reflUp))
          : mix(envMidWater, envSnell, smoothstep(0.50, 0.92, reflUp));

        // Internal refracted caustic crescent on lower hemisphere + subtle dark-water inner meniscus ring
        // (gives unmistakable glass-in-water optical thickness even over bright turquoise water!)
        float refrFocus = pow(clamp(dot(normalize(T + vec3(0.0, 0.32, 0.0)), L), 0.0, 1.0), 2.8);
        float lowerCrescent = smoothstep(0.22, -0.76, N.y) * fresnelBroad * 0.65;
        vec3 refrCol = vec3(0.36, 0.90, 1.04) * (0.34 + 0.66 * refrFocus);
        float innerDarkBand = smoothstep(0.78, 0.50, ndv) * smoothstep(0.20, 0.44, ndv) * (0.45 + 0.55 * smoothstep(0.4, -0.5, N.y));

        // Delicate thin-film dispersion strictly on grazing meniscus (tasteful aqua-pearl, never loud rainbow)
        float iridPhase = oneMinusNdv * 7.5 + N.y * 2.0 + vSeed;
        vec3 iridTint = vec3(
          0.90 + 0.10 * sin(iridPhase),
          0.96 + 0.04 * sin(iridPhase + 2.1),
          1.00 + 0.06 * sin(iridPhase + 4.2)
        );

        // 3) Crisp jewel-like specular highlight pinpoint + secondary opposing caustic bounce dot
        vec3 H1 = normalize(L + V);
        float specCore = pow(max(dot(N, H1), 0.0), 130.0);
        float specDot = pow(max(dot(N, H1), 0.0), 48.0);
        vec3 L2 = normalize(vec3(-L.x * 0.78, -0.58, -L.z * 0.55 + 0.38));
        vec3 H2 = normalize(L2 + V);
        float specBounce = pow(max(dot(N, H2), 0.0), 40.0) * 0.46;

        // 4) Combine color: ultra-quiet translucent center vs luminous Fresnel meniscus & jewel pinpoint
        vec3 centerCol = mix(vec3(0.05, 0.22, 0.42), envRefl * 0.48, 0.32);
        vec3 rimCol = mix(envRefl * 1.05, vec3(0.95, 1.02, 1.08), fresnelCrisp * 0.76) * iridTint;
        rimCol += refrCol * lowerCrescent;

        // Bright overhead Snell crescent catching top meniscus
        float topArc = smoothstep(0.16, 0.80, N.y) * fresnelBroad * 0.68;
        rimCol += vec3(0.68, 0.98, 1.08) * topArc;

        vec3 col = mix(centerCol, rimCol, clamp(fresnelBroad * 1.38, 0.0, 1.0));
        // Subtle inner-meniscus refractive depth contrast right inside the bright outer rim
        // (keeps bubbles legible even against bright turquoise upper water!)
        col = mix(col, vec3(0.02, 0.16, 0.40), innerDarkBand * 0.30);
        col += vec3(1.42, 1.52, 1.60) * specCore + vec3(0.95, 1.12, 1.22) * (specDot * 0.78 + specBounce);

        // Gentle water-depth integration & soft distance fade
        float camDist = length(cameraPosition - vWorldPos);
        float distFade = 1.0 - smoothstep(22.0, 42.0, camDist) * 0.28;
        float shallowLift = mix(0.92, 1.16, clamp(vWorldPos.y / max(uWaterSurfaceY, 1.0), 0.0, 1.0));
        col *= shallowLift;

        // 5) Grazing-attenuated transparency:
        //    Center (ndv=1.0): ~0.04 (96% see-through!)
        //    Median (ndv=0.707): ~0.16-0.22 (comfortably <= 0.45!)
        //    Rim (ndv=0.22..0.38): ~0.62-0.86 (crystal-clear bright glass ring!)
        //    Specular pinpoint: up to ~0.94 so the tiny glint pops cleanly!
        float tierRimBoost = mix(1.20, 0.98, vTierNorm);
        float alpha = 0.038
          + fresnelBroad * 0.66 * tierRimBoost
          + fresnelCrisp * 0.46 * tierRimBoost
          + innerDarkBand * 0.18
          + lowerCrescent * 0.16
          + topArc * 0.16
          + clamp(specCore * 0.95 + specDot * 0.65 + specBounce * 0.44, 0.0, 0.92);
        alpha = clamp(alpha, 0.0, 0.92) * edgeFeather * distFade * vLifeAlpha;

        gl_FragColor = vec4(col * uBubbleTint, alpha);
      }
    `,
  });
  mat.userData.bubblePhysics = {
    blending: 'normal',
    fresnelBroadPower: 2.05,
    fresnelCrispPower: 3.60,
    centerAlpha: 0.038,
    hasSpecularPinpoint: true,
    hasRefractionReflection: true,
    hasCapillaryDeformation: true,
  };
  return mat;
}

/** Concentric subtle water-caustic ripples expanding at bubble emission crevices & sand vents. */
function createBubbleRippleMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    uniforms: {
      uTime: shared.uTime,
    },
    vertexShader: `
      #ifdef USE_INSTANCING
        attribute vec4 aRippleParams; // x: phase, y: speed, z: intensity, w: ventKind (0=sand,1=crevice)
      #endif
      varying vec2 vUv;
      varying vec4 vRippleParams;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vRippleParams = aRippleParams;
        #else
          vRippleParams = vec4(0.0, 0.65, 0.45, 0.0);
        #endif
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec4 vRippleParams;
      varying vec3 vWorldPos;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float phase = vRippleParams.x;
        float speed = vRippleParams.y;
        float intensity = vRippleParams.z;
        float ventKind = vRippleParams.w;

        // Expanding concentric pulse ring synced to bubble detachment
        float cyc = fract(uTime * speed + phase);
        float ringRadius = mix(0.10, 0.92, pow(cyc, 0.78));
        float ringWidth = mix(0.065, 0.12, cyc);
        float ring = exp(-pow((r - ringRadius) / ringWidth, 2.0));
        // Secondary trailing ripple behind main pulse
        float cyc2 = fract(cyc + 0.48);
        float ring2Radius = mix(0.08, 0.86, pow(cyc2, 0.82));
        float ring2 = exp(-pow((r - ring2Radius) / (ringWidth * 0.9), 2.0)) * 0.55;

        // Gentle organic azimuthal perturbation so rings feel liquid, not mechanical
        float ang = atan(p.y, p.x);
        float organic = 0.78 + 0.22 * sin(ang * 4.0 + uTime * 2.4 + phase * 6.283);

        // Soft vent-mouth disturbance crater / dark-sand micro-dimple at center
        float ventCore = exp(-r * r * 14.0) * 0.26;
        float fadeLife = smoothstep(0.0, 0.14, cyc) * (1.0 - smoothstep(0.55, 1.0, cyc));
        float fadeLife2 = smoothstep(0.0, 0.14, cyc2) * (1.0 - smoothstep(0.55, 1.0, cyc2));
        float radialEdge = 1.0 - smoothstep(0.75, 1.0, r);

        float ringSignal = (ring * fadeLife + ring2 * fadeLife2) * organic * radialEdge;

        // Sand vents tint subtle warm-aqua caustic ring; reef crevices tint cool translucent cyan
        vec3 sandRingCol = vec3(0.84, 0.96, 1.02);
        vec3 creviceRingCol = vec3(0.58, 0.94, 1.04);
        vec3 ringCol = mix(sandRingCol, creviceRingCol, ventKind);
        vec3 coreCol = mix(vec3(0.30, 0.26, 0.18), vec3(0.08, 0.24, 0.44), ventKind);

        float alpha = clamp((ringSignal * 0.64 + ventCore * 0.42) * intensity, 0.0, 0.56);
        vec3 col = mix(coreCol, ringCol, clamp(ringSignal * 1.4, 0.0, 1.0));

        float camDist = length(cameraPosition - vWorldPos);
        alpha *= 1.0 - smoothstep(16.0, 30.0, camDist) * 0.60;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** Subtle rising sand-silt wisps disturbed around seabed & crevice bubble emission points. */
function createBubbleSandDustMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: shared.uTime,
    },
    vertexShader: `
      #ifdef USE_INSTANCING
        attribute vec4 aDustParams; // x: lifeAlpha, y: seed, z: ventKind (0=sand,1=crevice), w: size
      #endif
      varying vec2 vUv;
      varying vec4 vDustParams;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vDustParams = aDustParams;
          vec3 centerW = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float sz = aDustParams.w;
        #else
          vDustParams = vec4(0.5, 0.0, 0.0, 0.16);
          vec3 centerW = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float sz = 0.16;
        #endif
        // Camera-facing billboard quad in world space
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = centerW + (camRight * position.x + camUp * position.y) * sz;
        vWorldPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec4 vDustParams;
      varying vec3 vWorldPos;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float lifeAlpha = vDustParams.x;
        float seed = vDustParams.y;
        float ventKind = vDustParams.z;

        // Soft cloudy silt wisp with organic angular variation
        float ang = atan(p.y, p.x);
        float wisp = 0.78 + 0.22 * sin(ang * 3.0 + seed * 6.283 + uTime * 1.4);
        float falloff = pow(clamp(1.0 - r, 0.0, 1.0), 1.85) * wisp;

        vec3 sandSilt = vec3(0.72, 0.64, 0.50);
        vec3 reefSilt = vec3(0.36, 0.64, 0.80);
        vec3 col = mix(sandSilt, reefSilt, ventKind);

        float camDist = length(cameraPosition - vWorldPos);
        float distFade = 1.0 - smoothstep(16.0, 28.0, camDist) * 0.60;
        float alpha = clamp(falloff * lifeAlpha * 0.34 * distFade, 0.0, 0.34);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

let cached: OceanStarMaterials | null = null;

/**
 * Animated depth-layered underwater school fish shader (A38 ④).
 * Uses InstancedBufferAttribute `aFishParams` (x=phase, y=swimFreq, z=tintMix, w=depthLayer 0/1/2)
 * for phase-staggered sinusoidal body-tail undulation & depth-specific pelagic shading.
 */
function createUnderwaterFishMaterial(
  shared: GenshinSharedUniforms,
  opts: { baseHex: number; dorsalHex: number; rimHex: number; opacity: number },
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: shared.uTime,
      uSunDirWorld: shared.uSunDirWorld,
      uBaseColor: { value: new THREE.Color(opts.baseHex) },
      uDorsalColor: { value: new THREE.Color(opts.dorsalHex) },
      uRimColor: { value: new THREE.Color(opts.rimHex) },
      uOpacity: { value: opts.opacity },
      uFogColor: shared.uHeightFogColor,
    },
    vertexShader: `
      attribute vec4 aFishParams;
      uniform float uTime;
      varying float vBodyX;
      varying float vBodyY;
      varying float vTint;
      varying float vCamDist;
      varying vec3 vWorldPos;

      void main() {
        vec3 p = position;
        // Sinusoidal fish spine swim wave increasing smoothly from nose (+0.55) toward tail (-0.58)
        float tailMask = clamp((0.35 - p.x) / 0.92, 0.0, 1.0);
        float phase = aFishParams.x;
        float freq = max(2.2, aFishParams.y);
        float swimWave = sin(uTime * freq + phase - p.x * 4.8) * (0.045 + 0.14 * tailMask * tailMask);
        p.z += swimWave;
        p.y += cos(uTime * (freq * 0.5) + phase) * 0.015 * tailMask;

        vBodyX = clamp((p.x + 0.58) / 1.13, 0.0, 1.0);
        vBodyY = clamp((p.y + 0.22) / 0.44, 0.0, 1.0);
        vTint = aFishParams.z;

        vec4 wp = vec4(p, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vWorldPos = wp.xyz;
        vCamDist = length(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uDorsalColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform vec3 uFogColor;
      varying float vBodyX;
      varying float vBodyY;
      varying float vTint;
      varying float vCamDist;
      varying vec3 vWorldPos;

      void main() {
        vec3 baseCol = mix(uBaseColor, uDorsalColor, smoothstep(0.32, 0.85, vBodyY));
        // Subtle per-fish iridescent turquoise/silver variation
        baseCol = mix(baseCol, uRimColor, vTint * 0.22);
        // Sunlit dorsal glint near upper body & nose
        float dorsalGlint = smoothstep(0.55, 0.92, vBodyY) * smoothstep(0.20, 0.88, vBodyX);
        baseCol += uRimColor * dorsalGlint * 0.34;
        // Soft underwater distance fog
        float fogT = clamp(smoothstep(18.0, 58.0, vCamDist) * 0.68, 0.0, 0.72);
        vec3 col = mix(baseCol, uFogColor * 0.78, fogT);
        float alpha = uOpacity * (1.0 - fogT * 0.45);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Shimmering tight-shoal small fish / reef fry shader (100+ fish in 1 InstancedMesh, A38 ④).
 */
function createSmallFishMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: shared.uTime,
      uFogColor: shared.uHeightFogColor,
    },
    vertexShader: `
      attribute vec4 aFryParams;
      uniform float uTime;
      varying float vBodyY;
      varying float vShimmer;
      varying float vTint;
      varying float vCamDist;

      void main() {
        vec3 p = position;
        float tailMask = clamp((0.20 - p.x) / 0.76, 0.0, 1.0);
        float ph = aFryParams.x;
        float freq = aFryParams.y;
        p.z += sin(uTime * freq + ph - p.x * 6.5) * 0.095 * tailMask * tailMask;
        vBodyY = clamp((p.y + 0.14) / 0.28, 0.0, 1.0);
        vShimmer = 0.5 + 0.5 * sin(uTime * 4.2 + ph * 2.3);
        vTint = aFryParams.z;

        vec4 wp = vec4(p, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vCamDist = length(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      varying float vBodyY;
      varying float vShimmer;
      varying float vTint;
      varying float vCamDist;

      void main() {
        vec3 belly = vec3(0.42, 0.86, 0.96);
        vec3 backA = vec3(0.06, 0.34, 0.66);
        vec3 backB = vec3(0.14, 0.54, 0.72);
        vec3 back = mix(backA, backB, vTint);
        vec3 col = mix(belly, back, smoothstep(0.35, 0.85, vBodyY));
        // Sunlit silvery bank flash as tiny shoals dart & turn
        col += vec3(0.35, 0.62, 0.74) * pow(vShimmer, 3.0) * 0.42;
        float fogT = clamp(smoothstep(16.0, 44.0, vCamDist) * 0.72, 0.0, 0.78);
        col = mix(col, uFogColor * 0.85, fogT);
        gl_FragColor = vec4(col, 0.90 * (1.0 - fogT * 0.55));
      }
    `,
  });
}

/**
 * Translucent bioluminescent drifting underwater jellyfish shader (1 InstancedMesh, A38 ④).
 * Vertex shader animates rhythmic bell contraction/expansion & phase-lagged trailing tentacle sway.
 */
function createJellyfishMaterial(shared: GenshinSharedUniforms, deep = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: deep ? { DEEP_BIOLUM: 1 } : {},
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    vertexColors: true,
    uniforms: {
      uTime: shared.uTime,
      uFogColor: shared.uHeightFogColor,
    },
    vertexShader: `
      attribute vec4 aJellyParams; // x=phase, y=pulseFreq, z=tintMix, w=scale
      uniform float uTime;
      varying vec3 vColorMask;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying float vTintMix;
      varying float vPulse;
      varying float vBattleOpacity;

      void main() {
        vec3 p = position;
        vec3 n = normal;
        float phase = aJellyParams.x;
        float freq = aJellyParams.y;
        float pulse = sin(uTime * freq + phase);
        vPulse = pulse * 0.5 + 0.5;
        vTintMix = aJellyParams.z;
        vColorMask = color;
        #ifdef USE_INSTANCING_COLOR
          vBattleOpacity = instanceColor.x;
        #else
          vBattleOpacity = 1.0;
        #endif

        if (color.r > 0.5) {
          // Bell umbrella rhythmic radial flare & vertical compression
          float rimT = color.g;
          float radMul = 1.0 + pulse * 0.16 * rimT;
          p.x *= radMul;
          p.z *= radMul;
          p.y *= 1.0 - pulse * 0.11 * (1.0 - rimT * 0.4);
        } else {
          // Trailing tentacles: traveling sinusoidal current wave with phase lag down length
          float f = color.g;
          float lag = f * 3.8;
          float amp = (0.04 + 0.19 * f * f);
          p.x += sin(uTime * (freq * 1.15) + phase - lag) * amp;
          p.z += cos(uTime * (freq * 0.92) + phase * 1.3 - lag) * amp * 0.85;
          p.y += sin(uTime * freq + phase - lag * 0.5) * 0.045 * f;
        }

        vec4 wp = vec4(p, 1.0);
        mat3 nMat = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          nMat = mat3(modelMatrix) * mat3(instanceMatrix);
        #endif
        wp = modelMatrix * wp;
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(nMat * n);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      varying vec3 vColorMask;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying float vTintMix;
      varying float vPulse;
      varying float vBattleOpacity;

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.2);

        #ifdef DEEP_BIOLUM
          // Bioluminescent deep-sea palette: translucent glowing cyan-mint vs dreamy orchid-violet.
          vec3 aquaCore = vec3(0.22, 0.82, 0.98);
          vec3 aquaRim  = vec3(0.76, 1.00, 0.98);
          vec3 roseCore = vec3(0.62, 0.36, 0.94);
          vec3 roseRim  = vec3(1.00, 0.76, 0.98);
        #else
          // Two delicate low-saturation translucent jellyfish palettes (soft sea-aqua vs dusty rose-lavender, A40)
          vec3 aquaCore = vec3(0.46, 0.72, 0.80);
          vec3 aquaRim  = vec3(0.76, 0.88, 0.92);
          vec3 roseCore = vec3(0.72, 0.56, 0.78);
          vec3 roseRim  = vec3(0.90, 0.80, 0.88);
        #endif
        vec3 coreCol = mix(aquaCore, roseCore, vTintMix);
        vec3 rimCol  = mix(aquaRim,  roseRim,  vTintMix);

        float isBell = vColorMask.r;
        float progress = vColorMask.g;
        float rib = vColorMask.b;

        vec3 col;
        float alpha;
        if (isBell > 0.5) {
          float apexGlow = pow(1.0 - progress, 2.0) * 0.42;
          float rimBand = smoothstep(0.68, 0.98, progress) * 0.48;
          #ifdef DEEP_BIOLUM
            col = mix(coreCol * 0.72, rimCol * 1.18, clamp(fresnel * 0.92 + rimBand * 0.95 + rib * 0.32, 0.0, 1.0));
            col += rimCol * (apexGlow * 1.10 + (0.34 + 0.36 * rib) * vPulse);
            alpha = clamp(0.08 + fresnel * 0.58 + rimBand * 0.38 + apexGlow * 0.24, 0.08, 0.84);
          #else
            col = mix(coreCol, rimCol, clamp(fresnel * 0.78 + rimBand + rib * 0.16, 0.0, 1.0));
            col += rimCol * (apexGlow + 0.18 * vPulse);
            alpha = clamp(0.18 + fresnel * 0.46 + rimBand * 0.30 + apexGlow * 0.22, 0.14, 0.76);
          #endif
        } else {
          // Graceful fading translucent tentacles
          #ifdef DEEP_BIOLUM
            col = mix(coreCol * 1.05, rimCol * 1.25, 0.42 + 0.42 * (1.0 - progress) + 0.16 * vPulse);
            alpha = clamp((1.0 - progress * 0.72) * 0.56, 0.08, 0.60);
          #else
            col = mix(coreCol * 0.95, rimCol, 0.35 + 0.35 * (1.0 - progress));
            alpha = clamp((1.0 - progress * 0.78) * 0.48, 0.06, 0.52);
          #endif
        }

        float camDist = length(cameraPosition - vWorldPos);
        float fogT = clamp(smoothstep(16.0, 48.0, camDist) * 0.65, 0.0, 0.70);
        col = mix(col, uFogColor * 0.90, fogT);
        alpha *= (1.0 - fogT * 0.55);
        gl_FragColor = vec4(col, alpha * vBattleOpacity);
      }
    `,
  });
}

export function createDeepJellyfishMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return createJellyfishMaterial(shared, true);
}

/**
 * Backlit translucent suspended drifting algae/kelp ribbon shader (1 InstancedMesh, A38 ④).
 * Per-instance `aRibbonParams` (x=phase, y=waveFreq, z=tintMix, w=length) drives asynchronous traveling S-waves.
 */
function createAlgaeRibbonMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: shared.uTime,
      uSunDirWorld: shared.uSunDirWorld,
      uFogColor: shared.uHeightFogColor,
    },
    vertexShader: `
      attribute vec4 aRibbonParams; // x=phase, y=waveFreq, z=tintMix, w=length
      uniform float uTime;
      varying vec2 vUv;
      varying float vTint;
      varying float vCamDist;
      varying float vCrest;
      varying float vBattleOpacity;

      void main() {
        vec3 p = position;
        float ph = aRibbonParams.x;
        float freq = aRibbonParams.y;
        float t = uv.y; // 0..1 along ribbon length
        float w1 = sin(uTime * freq + ph + t * 5.2);
        float w2 = cos(uTime * (freq * 0.68) + ph * 1.4 - t * 3.4);
        p.y += w1 * 0.14 + w2 * 0.07;
        p.z += cos(uTime * (freq * 0.85) + ph + t * 4.4) * 0.12;
        vUv = uv;
        vTint = aRibbonParams.z;
        vCrest = w1 * 0.5 + 0.5;
        #ifdef USE_INSTANCING_COLOR
          vBattleOpacity = instanceColor.x;
        #else
          vBattleOpacity = 1.0;
        #endif

        vec4 wp = vec4(p, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vCamDist = length(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      varying vec2 vUv;
      varying float vTint;
      varying float vCamDist;
      varying float vCrest;
      varying float vBattleOpacity;

      void main() {
        // Calm olive-sage to sea-teal translucent algae filament colors (A40)
        vec3 olive = vec3(0.36, 0.54, 0.38);
        vec3 teal  = vec3(0.32, 0.56, 0.54);
        vec3 litTip = vec3(0.62, 0.76, 0.64);
        vec3 col = mix(olive, teal, vTint);
        col = mix(col, litTip, vCrest * 0.38);

        float edgeSoft = sin(vUv.x * 3.14159265);
        float tipSoft = sin(vUv.y * 3.14159265);
        float alpha = clamp(edgeSoft * tipSoft * 0.64, 0.0, 0.68);
        float fogT = clamp(smoothstep(14.0, 42.0, vCamDist) * 0.72, 0.0, 0.78);
        col = mix(col, uFogColor * 0.85, fogT);
        alpha *= (1.0 - fogT * 0.65);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha * vBattleOpacity);
      }
    `,
  });
}

// Four broad bands with rounded shoulders. Keep this ramp separate from the
// sharper three-band shading on rocks, grass and shells.
export function createSmallCoralMaterials(shared: GenshinSharedUniforms, reefTints?: readonly number[]) {
  const ramp = new Uint8Array(64);
  for (let i = 0; i < ramp.length; i++) {
    const t = i / (ramp.length - 1);
    const { smoothstep } = THREE.MathUtils;
    ramp[i] = Math.round(255 * (0.34 + 0.22 * smoothstep(t, 0.12, 0.35)
      + 0.23 * smoothstep(t, 0.38, 0.62) + 0.21 * smoothstep(t, 0.67, 0.94)));
  }
  const gradientMap = new THREE.DataTexture(ramp, ramp.length, 1, THREE.RedFormat);
  gradientMap.minFilter = gradientMap.magFilter = THREE.LinearFilter;
  gradientMap.needsUpdate = true;

  const make = (variant: number, base: number, rimColor: number) => {
    const color = new THREE.Color(base);
    if (reefTints) color.lerp(new THREE.Color(reefTints[variant]), 0.36);
    else color.multiplyScalar(0.68); // Leave headroom for the warm caustics on the lagoon floor.
    const brain = variant === 2;
    const mat = stylizeGenshinToon(new THREE.MeshToonMaterial({ color, gradientMap, vertexColors: true }), shared, {
      materialClass: 'coral', colorCategory: 'coral', maxSaturation: reefTints ? 0.35 : 0.43,
      rimColor, rimStrength: 0.11, coolShadowStrength: 0.34, roughness: 0.42,
      specStrength: 0.14, wetSpec: 0.10, sssStrength: reefTints ? 0.11 : 0.19,
      depthCyanShift: reefTints ? 0.24 : 0.14, sway: brain ? 0 : 0.012, coralBreath: true,
    });
    const key = mat.customProgramCacheKey();
    const compile = mat.onBeforeCompile.bind(mat);
    mat.customProgramCacheKey = () => key + (brain ? '-brain' : '-polyps');
    mat.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      shader.vertexShader = 'attribute vec3 coralSurface; varying vec3 vCoral;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoral = coralSurface;');
      // Sample in undeformed local coordinates so relief follows the current.
      // Fade out before a pore spans fewer than two pixels.
      const relief = brain ? /* glsl */ `
        vec3 p = normalize(vCoral);
        vec3 q = p * vec3(10.,9.,10.) + vec3(2.*sin(4.*p.z), 1.6*cos(5.*p.x), 2.*sin(4.*p.y));
        float valley = abs(dot(sin(q),cos(q.yzx)));
        float detail = 1. - smoothstep(0.24, 0.86, length(fwidth(q)));
        float ridge = smoothstep(0.03,0.49,valley);
        float lip = 1. - smoothstep(0.06,0.29,abs(valley-0.55));
        diffuseColor.rgb *= 1. + detail * (0.17*lip - 0.53*(1.-ridge));
      ` : /* glsl */ `
        vec3 p = vCoral * 22.;
        p += 0.21 * sin(1.9*p.zxy + 0.4*p.yzx) + 0.13 * cos(2.1*p.yzx);
        float detail = 1. - smoothstep(0.13,0.40,length(fwidth(p)));
        float d = length(fract(p)-0.5);
        float pit = 1. - smoothstep(0.095,0.235,d);
        float lip = 1. - smoothstep(0.035,0.105,abs(d-0.245));
        diffuseColor.rgb *= 1. + detail * (0.28*lip - 0.49*pit);
      `;
      shader.fragmentShader = 'varying vec3 vCoral;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + relief);
    };
    return mat;
  };
  return {
    smallCoralPink: make(0, 0xd58fb2, 0xffd0de),
    smallCoralPurple: make(1, 0x9e89d6, 0xe6ccf8),
    smallCoralOrange: make(2, 0xdf9c65, 0xffdcb6),
    smallCoralCyan: make(3, 0x66b6ca, 0xbceef8),
  };
}

export function getOceanStarMaterials(): OceanStarMaterials {
  if (cached) return cached;

  // Patch Three.js global FogExp2 chunk once with near-clear + seabed height fog (adapted from web3A/fogRig.ts)
  patchUnderwaterHeightFogChunk();

  const grad = createGenshinToonGradient();
  const timeUniform = { value: 0 };
  const causticMap = createCausticTexture();

  const terrainTextures: TerrainPbrTextures = {
    sandDiff: makeSolidFallbackTex(218, 196, 152, true),
    sandNor: makeSolidFallbackTex(128, 128, 255, false),
    sandArm: makeSolidFallbackTex(220, 180, 0, false),
    wetDiff: makeSolidFallbackTex(188, 166, 128, true),
    wetNor: makeSolidFallbackTex(128, 128, 255, false),
    wetArm: makeSolidFallbackTex(210, 130, 0, false),
    stoneDiff: makeSolidFallbackTex(186, 178, 138, true),
    stoneNor: makeSolidFallbackTex(128, 128, 255, false),
    stoneArm: makeSolidFallbackTex(215, 190, 0, false),
    rockDiff: makeSolidFallbackTex(104, 128, 168, true),
    rockNor: makeSolidFallbackTex(128, 128, 255, false),
    rockArm: makeSolidFallbackTex(210, 175, 0, false),
    loaded: false,
  };

  const fallbackReflectionTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  fallbackReflectionTex.needsUpdate = true;

  const fogUniforms = createUnderwaterHeightFogUniforms();
  const dummyShadowTex = new THREE.DepthTexture(1, 1);
  dummyShadowTex.format = THREE.DepthFormat;
  dummyShadowTex.type = THREE.UnsignedIntType;
  dummyShadowTex.compareFunction = THREE.LessEqualCompare;
  dummyShadowTex.minFilter = THREE.LinearFilter;
  dummyShadowTex.magFilter = THREE.LinearFilter;

  const dummyDepthTex = new THREE.DepthTexture(1, 1);
  dummyDepthTex.format = THREE.DepthFormat;
  dummyDepthTex.type = THREE.UnsignedIntType;
  dummyDepthTex.minFilter = THREE.NearestFilter;
  dummyDepthTex.magFilter = THREE.NearestFilter;

  const shared: GenshinSharedUniforms = {
    uTime: timeUniform,
    // Warm golden underwater sunlight descending from above the water surface (upper-left)
    uSunDirWorld: { value: new THREE.Vector3(-7.5, 29.0, 9.0).normalize() },
    uSunColor: { value: new THREE.Color(0xffc472) },
    uWaterSurfaceY: { value: 16.5 },
    uCausticMap: { value: causticMap },
    uRockDiff: { value: terrainTextures.rockDiff },
    uRockNor: { value: terrainTextures.rockNor },
    uRockArm: { value: terrainTextures.rockArm },
    uStoneDiff: { value: terrainTextures.stoneDiff },
    uStoneNor: { value: terrainTextures.stoneNor },
    uStoneArm: { value: terrainTextures.stoneArm },
    uSandArm: { value: terrainTextures.sandArm },
    uWetArm: { value: terrainTextures.wetArm },
    uDepthAtten: { value: 1.0 },
    uQualityLevel: { value: 2.0 },
    uSnellCenterXZ: { value: new THREE.Vector2(-1.6, -2.8) },
    uCurrentDir: { value: new THREE.Vector2(SEABED_CURRENT_DIR.x, SEABED_CURRENT_DIR.z) },
    uFireLight: { value: new THREE.Vector4(0, 0, 0, 0) },
    uBiomeLightMul: { value: 1.0 },
    uBiomeWaterTint: { value: new THREE.Color(0xffffff) },
    uBiomeGodRayMul: { value: 1.0 },
    uSceneReflectionMap: { value: fallbackReflectionTex },
    uReflectionSize: { value: new THREE.Vector2(1, 1) },
    uReflectionRotated: { value: 0 },
    uUpsampleReflection: { value: false },
    uReflectionStrength: { value: WATER_REFLECTION_STRENGTH },
    uReflectionPass: { value: 0.0 },
    uReflViewProj: { value: new THREE.Matrix4() },
    uReflPlaneY: { value: 16.5 },
    uSceneDepth: { value: dummyDepthTex },
    uUseSceneDepth: { value: 0.0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.12 },
    uCameraFar: { value: 480.0 },
    uSunShadowMap: { value: dummyShadowTex },
    uSunShadowMatrix: { value: new THREE.Matrix4() },
    uFarSunShadowMatrix: { value: new THREE.Matrix4() },
    uHasShadowMap: { value: 0.0 },
    ...fogUniforms,
  };

  const ground = createSeabedTerrainMaterial(grad, shared, causticMap, terrainTextures);

  let loadPromise: Promise<void> | null = null;
  const loadTerrainTextures = (): Promise<void> => {
    if (terrainTextures.loaded) return Promise.resolve();
    if (loadPromise) return loadPromise;

    const base = import.meta.env.BASE_URL;
    const loader = new THREE.TextureLoader();

    const loadTex = async (file: typeof TERRAIN_TEXTURE_FILES[number]): Promise<THREE.Texture> => {
      const path = `${base}textures/oceanstar/${file}`;
      const data = await downloadOceanStarAsset(path, undefined, catalog.groundTextures[file].bytes);
      return decodeOceanStarAsset(async () => {
        const url = URL.createObjectURL(new Blob([data], { type: 'image/webp' }));
        try {
          const texture = await loader.loadAsync(url);
          texture.name = file;
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.colorSpace = file.endsWith('_diff.webp') ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          texture.anisotropy = 8;
          texture.needsUpdate = true;
          return texture;
        } catch {
          throw new Error(`Terrain texture could not be decoded: ${path}`);
        } finally {
          URL.revokeObjectURL(url);
        }
      });
    };

    loadPromise = Promise.allSettled(TERRAIN_TEXTURE_FILES.map(loadTex))
      .then((results) => {
        const maps = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
        const failure = results.find((result) => result.status === 'rejected');
        if (failure?.status === 'rejected') {
          for (const map of maps) map.dispose();
          throw failure.reason;
        }
        return maps;
      })
      .then(([sD, sN, sA, wD, wN, wA, stD, stN, stA, rD, rN, rA]) => {
        terrainTextures.sandDiff = sD;
        terrainTextures.sandNor = sN;
        terrainTextures.sandArm = sA;
        terrainTextures.wetDiff = wD;
        terrainTextures.wetNor = wN;
        terrainTextures.wetArm = wA;
        terrainTextures.stoneDiff = stD;
        terrainTextures.stoneNor = stN;
        terrainTextures.stoneArm = stA;
        terrainTextures.rockDiff = rD;
        terrainTextures.rockNor = rN;
        terrainTextures.rockArm = rA;
        terrainTextures.loaded = true;

        shared.uRockDiff.value = rD;
        shared.uRockNor.value = rN;
        shared.uRockArm.value = rA;
        shared.uStoneDiff.value = stD;
        shared.uStoneNor.value = stN;
        shared.uStoneArm.value = stA;
        shared.uSandArm.value = sA;
        shared.uWetArm.value = wA;

        const u = ground.userData.terrainUniforms as Record<string, { value: THREE.Texture }>;
        if (u) {
          u.uSandDiff.value = sD;
          u.uSandNor.value = sN;
          u.uWetDiff.value = wD;
          u.uWetNor.value = wN;
          u.uStoneDiff.value = stD;
          u.uStoneNor.value = stN;
          u.uRockDiff.value = rD;
          u.uRockNor.value = rN;
        }
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });

    return loadPromise;
  };

  cached = {
    gradientMap: grad,
    causticMap,
    terrainTextures,
    loadTerrainTextures,
    shared,
    ground,
    boulderGrey: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x5d72a4,
      lightColor: 0xaabbe0,
      edgeWearColor: 0xd8e4f6,
      edgeWearStrength: 0.24,
      mossColor: 0x628e48,
      mossStrength: 0.24,
      triplanarScale: 0.48,
      strataFreq: 2.6,
      strataStrength: 0.34,
      normalStrength: 0.82,
      creviceAoStrength: 0.54,
      colorVariation: 0.14,
      specStrength: 0.12,
      coolShadowStrength: 0.38,
      rimColor: 0xc2d8ee,
      rimStrength: 0.12,
      topBoost: 0.24,
      topRimStrength: 0.18,
      underDarken: 0.46,
      depthAttenScale: 0.80,
      depthCyanShift: 0.10,
      warmPreserve: 0.26,
      causticMap,
      causticStrength: 0.17,
      causticTint: 0xf2dc9e,
      sandstoneMix: 0.22,
      hasRockInfo: true,
      vertexColors: true,
    }),
    boulderBlue: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x4668a8,
      lightColor: 0x7ea4de,
      edgeWearColor: 0xbad2f2,
      edgeWearStrength: 0.22,
      mossColor: 0x4e866c,
      mossStrength: 0.18,
      triplanarScale: 0.36,
      strataFreq: 2.1,
      strataStrength: 0.34,
      normalStrength: 0.80,
      creviceAoStrength: 0.50,
      colorVariation: 0.12,
      specStrength: 0.10,
      coolShadowStrength: 0.42,
      rimColor: 0xb8d4f0,
      rimStrength: 0.13,
      topBoost: 0.18,
      topRimStrength: 0.15,
      underDarken: 0.46,
      depthAttenScale: 0.82,
      depthCyanShift: 0.14,
      warmPreserve: 0.10,
      causticMap,
      causticStrength: 0.16,
      causticTint: 0xeed898,
      sandstoneMix: 0.12,
      hasRockInfo: true,
      vertexColors: true,
    }),
    pebble: createStratifiedRockMaterial(grad, shared, {
      wetGravel: true,
      darkColor: 0x829b9e,
      lightColor: 0xe3ddd0,
      edgeWearColor: 0xf1e9d5,
      edgeWearStrength: 0.13,
      mossColor: 0xbbbd93,
      mossStrength: 0.10,
      triplanarScale: 1.65,
      strataFreq: 6.5,
      strataStrength: 0.10,
      normalStrength: 0.50,
      creviceAoStrength: 0.24,
      colorVariation: 0.25,
      specStrength: 0.23,
      coolShadowStrength: 0.14,
      rimColor: 0xd9ebe4,
      rimStrength: 0.07,
      topBoost: 0.10,
      topRimStrength: 0.09,
      underDarken: 0.24,
      depthAttenScale: 0.40,
      depthCyanShift: 0.06,
      shadowFloorScale: 0,
      warmPreserve: 0.58,
      causticMap,
      causticStrength: 0.16,
      causticTint: 0xf4e0a4,
      sandstoneMix: 0.55,
    }),
    // A38 ② + A45: Rich translucent deep-indigo foreground framing rocks (keeps fg<mid >=12% while keeping darkFrac <=1.5%!)
    fgFrameRock: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x263a5c,
      lightColor: 0x425c86,
      edgeWearColor: 0x6e8cb4,
      edgeWearStrength: 0.20,
      mossColor: 0x2a4e44,
      mossStrength: 0.18,
      triplanarScale: 0.52,
      strataFreq: 2.8,
      strataStrength: 0.36,
      normalStrength: 0.86,
      creviceAoStrength: 0.64,
      colorVariation: 0.09,
      specStrength: 0.08,
      coolShadowStrength: 0.58,
      rimColor: 0x7a9cc0,
      rimStrength: 0.15,
      fogScale: 0.12,
      topBoost: 0.12,
      topRimStrength: 0.14,
      underDarken: 0.46,
      depthAttenScale: 0.58,
      depthCyanShift: 0.08,
      warmPreserve: 0.0,
      shadowFloorScale: 0.42,
      causticMap,
      causticStrength: 0.05,
      causticTint: 0x8eaec4,
      sandstoneMix: 0.06,
      hasRockInfo: true,
      vertexColors: true,
    }),
    // A38 ②+③ + A45: Deep natural sea-sage foreground framing kelp/seagrass (clean framing without dark-teal >0.85 sat spike)
    fgFrameSeagrass: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x3b5c50,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        materialClass: 'seagrass',
        colorCategory: 'seagrass',
        rimColor: 0x7aa894,
        rimStrength: 0.16,
        coolShadowStrength: 0.34,
        specStrength: 0.07,
        translucencyStrength: 0.36,
        painterlyGrain: 0.015,
        fogScale: 0.14,
        sway: 0.22,
        currentAligned: true,
        topBoost: 0.15,
        underDarken: 0.38,
        depthAttenScale: 0.52,
        depthCyanShift: 0.04,
        shadowFloorScale: 0.58,
      },
    ),
    grass: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x8ac458,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        materialClass: 'seagrass',
        colorCategory: 'seagrass',
        rimColor: 0xd6e8a4,
        rimStrength: 0.15,
        coolShadowStrength: 0.22,
        specStrength: 0.10,
        painterlyGrain: 0.018,
        sway: 0.085,
        currentAligned: true,
        topBoost: 0.18,
        underDarken: 0.28,
        depthAttenScale: 0.66,
        depthCyanShift: 0.02,
      },
    ),
    seagrass: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x62b87c,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        materialClass: 'seagrass',
        colorCategory: 'seagrass',
        rimColor: 0xb8e0be,
        rimStrength: 0.14,
        coolShadowStrength: 0.24,
        specStrength: 0.10,
        painterlyGrain: 0.016,
        sway: 0.16,
        swayPhase: 1.1,
        swayFreq: 1.0,
        currentAligned: true,
        topBoost: 0.18,
        underDarken: 0.28,
        depthAttenScale: 0.66,
        depthCyanShift: 0.03,
      },
    ),
    // Zone 1: Shallow shoal sunlit warm olive-emerald seagrass (shorter, crisp fast ripple)
    seagrassShallow: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x88c058,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        materialClass: 'seagrass',
        colorCategory: 'seagrass',
        rimColor: 0xd8e89e,
        rimStrength: 0.15,
        coolShadowStrength: 0.20,
        specStrength: 0.07,
        painterlyGrain: 0.018,
        sway: 0.13,
        swayPhase: 4.05,
        swayFreq: 1.18,
        currentAligned: true,
        topBoost: 0.20,
        underDarken: 0.26,
        depthAttenScale: 0.60,
        depthCyanShift: 0.02,
      },
    ),
    // Zone 2: Mid-meadow lush emerald flowing seagrass ribbons
    seagrassMid: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x5ab874,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        materialClass: 'seagrass',
        colorCategory: 'seagrass',
        rimColor: 0xb2e0b6,
        rimStrength: 0.14,
        coolShadowStrength: 0.24,
        specStrength: 0.06,
        painterlyGrain: 0.018,
        sway: 0.18,
        swayPhase: 0.45,
        swayFreq: 0.98,
        currentAligned: true,
        topBoost: 0.18,
        underDarken: 0.30,
        depthAttenScale: 0.68,
        depthCyanShift: 0.04,
      },
    ),
    // Zone 3: Deep-reef tall vibrant sea-teal swaying kelp bands
    seagrassDeep: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x48a296,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        materialClass: 'seagrass',
        colorCategory: 'seagrass',
        rimColor: 0xa2dcd2,
        rimStrength: 0.14,
        coolShadowStrength: 0.30,
        specStrength: 0.07,
        painterlyGrain: 0.018,
        sway: 0.24,
        swayPhase: 2.15,
        swayFreq: 0.82,
        currentAligned: true,
        topBoost: 0.18,
        underDarken: 0.34,
        depthAttenScale: 0.78,
        depthCyanShift: 0.10,
      },
    ),
    ...createSmallCoralMaterials(shared),
    // A38 ③ Shell class preset material (low-roughness pearlescent nacre iridescence + sharp wet glint, A40 low-sat)
    shell: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xeee2d4,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        materialClass: 'shell',
        colorCategory: 'sand',
        rimColor: 0xc8d8e0,
        rimStrength: 0.24,
        coolShadowStrength: 0.36,
        specStrength: 0.46,
        causticMap,
        causticStrength: 0.12,
        causticTint: 0xeedcb8,
      },
    ),
    ridgeNear: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x6488cc,
      lightColor: 0x9ac0f4,
      edgeWearColor: 0xb8d4ec,
      edgeWearStrength: 0.06,
      mossColor: 0x5c90a4,
      mossStrength: 0.14,
      triplanarScale: 0.17,
      strataFreq: 0.88,
      strataStrength: 0.48,
      normalStrength: 0.94,
      creviceAoStrength: 0.34,
      colorVariation: 0.09,
      specStrength: 0.04,
      coolShadowStrength: 0.26,
      rimColor: 0xb8d8f0,
      rimStrength: 0.05,
      topBoost: 0.34,
      topRimStrength: 0.05,
      underDarken: 0.24,
      fogScale: 0.62,
      sandstoneMix: 0.22,
      hasRockInfo: true,
      vertexColors: true,
    }),
    ridgeMid: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x668ace,
      lightColor: 0x9cc2f4,
      edgeWearColor: 0xbad6ec,
      edgeWearStrength: 0.05,
      mossColor: 0x6294aa,
      mossStrength: 0.10,
      triplanarScale: 0.14,
      strataFreq: 0.72,
      strataStrength: 0.44,
      normalStrength: 0.86,
      creviceAoStrength: 0.32,
      colorVariation: 0.08,
      specStrength: 0.03,
      coolShadowStrength: 0.24,
      rimColor: 0xbad8f0,
      rimStrength: 0.045,
      topBoost: 0.30,
      topRimStrength: 0.045,
      underDarken: 0.22,
      fogScale: 0.86,
      sandstoneMix: 0.16,
      hasRockInfo: true,
      vertexColors: true,
    }),
    ridgeFar: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x587ec4,
      lightColor: 0x8cb4e4,
      edgeWearColor: 0xaccee6,
      edgeWearStrength: 0.04,
      mossColor: 0x5a86a0,
      mossStrength: 0.07,
      triplanarScale: 0.11,
      strataFreq: 0.58,
      strataStrength: 0.40,
      normalStrength: 0.76,
      creviceAoStrength: 0.32,
      colorVariation: 0.06,
      specStrength: 0.015,
      coolShadowStrength: 0.24,
      rimColor: 0xaacae4,
      rimStrength: 0.035,
      topBoost: 0.20,
      topRimStrength: 0.035,
      underDarken: 0.22,
      depthAttenScale: 0.78,
      depthCyanShift: 0.16,
      fogScale: 1.08,
      sandstoneMix: 0.12,
      hasRockInfo: true,
      vertexColors: true,
    }),
    ridgeAbyss: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x486684,
      lightColor: 0x708ea8,
      edgeWearColor: 0x8ea8bc,
      edgeWearStrength: 0.03,
      mossColor: 0x506e82,
      mossStrength: 0.04,
      triplanarScale: 0.09,
      strataFreq: 0.44,
      strataStrength: 0.34,
      normalStrength: 0.66,
      creviceAoStrength: 0.30,
      colorVariation: 0.05,
      specStrength: 0.01,
      coolShadowStrength: 0.22,
      rimColor: 0x8aa4ba,
      rimStrength: 0.02,
      topBoost: 0.05,
      topRimStrength: 0.02,
      underDarken: 0.24,
      depthAttenScale: 0.84,
      depthCyanShift: 0.19,
      fogScale: 1.34,
      sandstoneMix: 0.08,
      hasRockInfo: true,
      vertexColors: true,
    }),
    // 360° expanded horizon layered materials: real volumetric geological terrain dissolving naturally into mist
    horizonNear: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x46607c,
      lightColor: 0x708ca8,
      edgeWearColor: 0x90a8bc,
      edgeWearStrength: 0.05,
      mossColor: 0x50707c,
      mossStrength: 0.16,
      triplanarScale: 0.16,
      strataFreq: 0.80,
      strataStrength: 0.46,
      normalStrength: 0.94,
      creviceAoStrength: 0.46,
      colorVariation: 0.09,
      specStrength: 0.04,
      coolShadowStrength: 0.30,
      rimColor: 0x8ca6bc,
      rimStrength: 0.03,
      fogScale: 0.64,
      sandstoneMix: 0.20,
      topBoost: 0.08,
      topRimStrength: 0.025,
      underDarken: 0.26,
      depthAttenScale: 0.70,
      depthCyanShift: 0.13,
      hasRockInfo: true,
      vertexColors: true,
    }),
    horizonMid: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x4a6480,
      lightColor: 0x728ea8,
      edgeWearColor: 0x92aabE,
      edgeWearStrength: 0.04,
      mossColor: 0x527282,
      mossStrength: 0.10,
      triplanarScale: 0.13,
      strataFreq: 0.62,
      strataStrength: 0.42,
      normalStrength: 0.82,
      creviceAoStrength: 0.40,
      colorVariation: 0.07,
      specStrength: 0.02,
      coolShadowStrength: 0.24,
      rimColor: 0x8ea8bc,
      rimStrength: 0.025,
      fogScale: 0.90,
      sandstoneMix: 0.14,
      topBoost: 0.07,
      topRimStrength: 0.02,
      underDarken: 0.22,
      depthAttenScale: 0.74,
      depthCyanShift: 0.16,
      hasRockInfo: true,
      vertexColors: true,
    }),
    horizonFar: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x4a6682,
      lightColor: 0x708ca6,
      edgeWearColor: 0x90a8bc,
      edgeWearStrength: 0.03,
      mossColor: 0x527082,
      mossStrength: 0.06,
      triplanarScale: 0.10,
      strataFreq: 0.48,
      strataStrength: 0.36,
      normalStrength: 0.72,
      creviceAoStrength: 0.34,
      colorVariation: 0.05,
      specStrength: 0.01,
      coolShadowStrength: 0.20,
      rimColor: 0x8ca6ba,
      rimStrength: 0.02,
      topRimStrength: 0.015,
      fogScale: 1.18,
      sandstoneMix: 0.08,
      topBoost: 0.05,
      underDarken: 0.18,
      depthAttenScale: 0.78,
      depthCyanShift: 0.20,
      hasRockInfo: true,
      vertexColors: true,
    }),
    horizonAbyss: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x486480,
      lightColor: 0x6e8aa4,
      edgeWearColor: 0x8ca4b8,
      edgeWearStrength: 0.02,
      mossColor: 0x506c80,
      mossStrength: 0.04,
      triplanarScale: 0.08,
      strataFreq: 0.40,
      strataStrength: 0.30,
      normalStrength: 0.60,
      creviceAoStrength: 0.28,
      colorVariation: 0.04,
      specStrength: 0.0,
      coolShadowStrength: 0.16,
      rimColor: 0x88a0b4,
      rimStrength: 0.015,
      topRimStrength: 0.015,
      fogScale: 1.46,
      sandstoneMix: 0.06,
      topBoost: 0.04,
      underDarken: 0.14,
      depthAttenScale: 0.82,
      depthCyanShift: 0.23,
      hasRockInfo: true,
      vertexColors: true,
    }),
    distantSilhouette: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x506a84,
      lightColor: 0x809ab6,
      edgeWearColor: 0xa8bed2,
      edgeWearStrength: 0.12,
      mossColor: 0x567a82,
      mossStrength: 0.14,
      triplanarScale: 0.24,
      strataFreq: 0.92,
      strataStrength: 0.36,
      normalStrength: 0.80,
      creviceAoStrength: 0.38,
      colorVariation: 0.08,
      specStrength: 0.04,
      coolShadowStrength: 0.24,
      rimColor: 0x9cb4c8,
      rimStrength: 0.06,
      topRimStrength: 0.05,
      fogScale: 1.02,
      sandstoneMix: 0.16,
      topBoost: 0.10,
      underDarken: 0.22,
      depthAttenScale: 0.80,
      depthCyanShift: 0.16,
      hasRockInfo: false,
      vertexColors: true,
      side: THREE.DoubleSide,
    }),
    caveApron: createStratifiedRockMaterial(grad, shared, {
      // A45: Rich REF6 faceted periwinkle-lavender slate massif with warm sunlit top bevels & olive moss pockets (zero flat grey slab!)
      darkColor: 0x5c6ea4,
      lightColor: 0xa2b6e4,
      edgeWearColor: 0xd4e2f8,
      edgeWearStrength: 0.28,
      mossColor: 0x6a9448,
      mossStrength: 0.34,
      triplanarScale: 0.44,
      strataFreq: 2.5,
      strataStrength: 0.40,
      normalStrength: 0.90,
      creviceAoStrength: 0.58,
      colorVariation: 0.15,
      specStrength: 0.13,
      coolShadowStrength: 0.44,
      rimColor: 0xc2daf2,
      rimStrength: 0.13,
      topBoost: 0.24,
      topRimStrength: 0.18,
      underDarken: 0.46,
      depthAttenScale: 0.82,
      depthCyanShift: 0.12,
      causticMap,
      causticStrength: 0.18,
      causticTint: 0xf4dca0,
      sandstoneMix: 0.18,
      hasRockInfo: true,
      vertexColors: true,
    }),
    sandstoneTerrace: createStratifiedRockMaterial(grad, shared, {
      // #02 + A45: Bright warm golden-cream carved sandstone block masonry (REF6 sunlit treads vs shaded ochre/slate risers!)
      darkColor: 0xb2946a,
      lightColor: 0xfae6b8,
      edgeWearColor: 0xfff4d6,
      edgeWearStrength: 0.34,
      mossColor: 0x689444,
      mossStrength: 0.38,
      triplanarScale: 0.56,
      strataFreq: 3.8,
      strataStrength: 0.42,
      normalStrength: 0.96,
      creviceAoStrength: 0.68,
      colorVariation: 0.16,
      specStrength: 0.14,
      coolShadowStrength: 0.38,
      rimColor: 0xfaecc8,
      rimStrength: 0.14,
      topBoost: 0.32,
      topRimStrength: 0.20,
      underDarken: 0.46,
      depthAttenScale: 0.72,
      depthCyanShift: 0.04,
      warmPreserve: 0.92,
      causticMap,
      causticStrength: 0.20,
      causticTint: 0xf8e2a6,
      sandstoneMix: 0.84,
      hasRockInfo: true,
      vertexColors: true,
    }),
    contactShadow: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    godRay: createGodRayMaterial(shared),
    godRayDust: createGodRayDustMaterial(shared),
    waterSurfaceDome: createWaterSurfaceDomeShader(shared),
    fallbackReflectionTex,
    bubble: createBubbleMaterial(shared),
    bubbleRipple: createBubbleRippleMaterial(shared),
    bubbleSandDust: createBubbleSandDustMaterial(shared),
    fishSilhouette: new THREE.MeshBasicMaterial({
      color: 0x3e546e,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    fishShallow: createUnderwaterFishMaterial(shared, {
      baseHex: 0x2c78b0,
      dorsalHex: 0x52aed8,
      rimHex: 0xb4eef8,
      opacity: 0.86,
    }),
    fishMid: createUnderwaterFishMaterial(shared, {
      baseHex: 0x265c96,
      dorsalHex: 0x3e84be,
      rimHex: 0x92d8f0,
      opacity: 0.90,
    }),
    fishDeep: createUnderwaterFishMaterial(shared, {
      baseHex: 0x244880,
      dorsalHex: 0x386aa8,
      rimHex: 0x82c4e8,
      opacity: 0.92,
    }),
    smallFish: createSmallFishMaterial(shared),
    jellyfish: createJellyfishMaterial(shared),
    algaeRibbon: createAlgaeRibbonMaterial(shared),
    timeUniform,
  };

  return cached;
}
