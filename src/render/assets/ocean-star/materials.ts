// Underwater seabed Genshin-style anime cel-shading materials (REF5 / REF6 + §5 + §7):
// - 4-layer height+slope blended terrain shader using Poly Haven CC0 PBR textures
//   (coast_sand_01, coral_ground_02, mossy_sandstone, coast_land_rocks_01) with macro variation,
//   dual-scale detail normal perturbation, organic flowing underwater caustics, and wet-edge specular
// - Upper water surface dome seen from below (animated wave ripples, Snell's window highlight band, zero sky/clouds/sun)
// - Top-down surface lighting + animated underwater volumetric god rays
// - 3-layer underwater cyan-blue scattering & depth fog attenuation
// - Deep ocean-indigo cel shadow shift, aqua rim light, underwater current sway, contact shadow AO decals
import * as THREE from 'three';
import { mulberry32 } from '../../../game/rng.ts';
import { CORAL_PULSE_SPEC, SEABED_CURRENT_DIR } from '../../../game/ocean-star.ts';
import {
  bindUnderwaterHeightFogUniforms,
  buildUnderwaterHeightFogGlsl,
  createUnderwaterHeightFogUniforms,
  patchUnderwaterHeightFogChunk,
  UNDERWATER_HEIGHT_FOG_UNIFORM_DECL,
  type UnderwaterHeightFogUniforms,
} from './fogRig.ts';

export interface GenshinSharedUniforms extends UnderwaterHeightFogUniforms {
  uTime: { value: number };
  uSunDirWorld: { value: THREE.Vector3 };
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
  uBiomeLightMul: { value: number };
  uBiomeWaterTint: { value: THREE.Color };
  uBiomeGodRayMul: { value: number };
  uSceneReflectionMap: { value: THREE.Texture };
  uReflectionStrength: { value: number };
  uReflectionPass: { value: number };
}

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
  grass: THREE.MeshToonMaterial;
  seagrass: THREE.MeshToonMaterial;
  seagrassShallow: THREE.MeshToonMaterial;
  seagrassMid: THREE.MeshToonMaterial;
  seagrassDeep: THREE.MeshToonMaterial;
  smallCoralPink: THREE.MeshToonMaterial;
  smallCoralPurple: THREE.MeshToonMaterial;
  smallCoralOrange: THREE.MeshToonMaterial;
  smallCoralCyan: THREE.MeshToonMaterial;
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
 * Seamless 512x512 organic wave-interference underwater caustic blotch map (ZERO polygon/Voronoi cracks!).
 * Synthesizes curved ocean-wave lens focusing using periodic domain-warped trigonometric wave trains:
 * - R channel: organic rounded/curved flowing caustic light blotches & undulating soft ribbons
 * - G channel: low-frequency moving sunlight dapple envelope (breaks caustics into drifting pools!)
 * - B channel: fine curved secondary shallow-water shimmer arcs
 */
function createCausticTexture(): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const TAU = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v0 = y / size;
    for (let x = 0; x < size; x++) {
      const u0 = x / size;

      // Strong periodic curl-like domain warp so caustic blotches bend organically like liquid refraction
      const wx1 =
        0.095 * Math.sin(v0 * TAU * 2.0 + 0.6) +
        0.055 * Math.cos((u0 + v0) * TAU * 2.0 - 0.8) +
        0.032 * Math.sin((u0 * 2.0 - v0 * 3.0) * TAU + 1.4);
      const wy1 =
        0.095 * Math.cos(u0 * TAU * 2.0 - 0.9) +
        0.055 * Math.sin((u0 - v0) * TAU * 2.0 + 1.1) +
        0.032 * Math.cos((u0 * 3.0 + v0 * 2.0) * TAU - 0.5);

      const u = u0 + wx1;
      const v = v0 + wy1;

      // 5 non-collinear periodic wave trains whose constructive interference forms organic dappled caustic pools
      const w1 = Math.sin((u * 2.0 + v * 1.0) * TAU + 0.4);
      const w2 = Math.sin((-u * 1.0 + v * 3.0) * TAU + 1.7);
      const w3 = Math.sin((u * 3.0 - v * 2.0) * TAU - 0.9);
      const w4 = Math.cos((u * 2.0 + v * 3.0) * TAU + 2.3);
      const w5 = Math.sin((-u * 3.0 - v * 1.0) * TAU + 0.8);

      // Constructive interference blotches (soft organic bright pools + curved fluid ribbons, ZERO polygon edges!)
      const sumA = (w1 + w2 + w3) / 3.0;
      const sumB = (w2 + w4 + w5) / 3.0;
      const poolA = Math.pow(Math.max(0, sumA * 0.72 + 0.34), 2.8);
      const poolB = Math.pow(Math.max(0, sumB * 0.72 + 0.32), 2.8);
      const ribbon = Math.pow(Math.max(0, 1.0 - Math.abs(w1 * 0.55 + w3 * 0.45) * 1.35), 2.6) * 0.55;
      const blotch = Math.min(1.0, poolA * 0.68 + poolB * 0.62 + ribbon * (0.35 + 0.65 * poolA));

      // Low-frequency drifting sunlight dapple patch mask (breaks floor caustics into irregular flowing islands)
      const env1 = Math.sin((u0 * 1.0 + v0 * 2.0 + wx1 * 0.5) * TAU + 0.3);
      const env2 = Math.cos((u0 * 2.0 - v0 * 1.0 + wy1 * 0.5) * TAU - 1.2);
      const env3 = Math.sin(((u0 - v0) * 1.0 + wx1 * 0.4) * TAU + 2.1);
      const dappleEnv = Math.max(0, Math.min(1, (env1 * 0.42 + env2 * 0.38 + env3 * 0.25) * 0.55 + 0.52));

      // Fine curved shallow-water shimmer arcs
      const f1 = Math.sin((u * 4.0 + v * 3.0) * TAU + 0.7);
      const f2 = Math.cos((-u * 3.0 + v * 4.0) * TAU - 1.4);
      const shimmer = Math.pow(Math.max(0, (f1 + f2) * 0.52 + 0.12), 2.5);

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.min(255, Math.round(blotch * 255));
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

/** Soft radial deep underwater ocean-indigo contact AO shadow texture for grounded rocks/corals/mushrooms. */
function createContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(18, 42, 86, 0.78)');
  g.addColorStop(0.45, 'rgba(22, 50, 98, 0.50)');
  g.addColorStop(0.75, 'rgba(28, 62, 114, 0.16)');
  g.addColorStop(1, 'rgba(28, 62, 114, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface GenshinStylizeOptions {
  rimColor?: number;
  rimStrength?: number;
  coolShadowStrength?: number;
  specStrength?: number;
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

  const topRimStrength = opts.topRimStrength ?? 0.34;
  const topBoost = opts.topBoost ?? 0.24;
  const underDarken = opts.underDarken ?? 0.56;
  const depthAttenScale = opts.depthAttenScale ?? 1.0;
  const depthCyanShift = opts.depthCyanShift ?? 0.32;
  const warmPreserve = opts.warmPreserve ?? 0.0;
  const coralBreath = Boolean(opts.coralBreath);
  if (coralBreath) {
    mat.userData.coralBreath = { ...CORAL_PULSE_SPEC };
  }

  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : 'os-glb'}-uwlight-v3-${coralBreath ? 'breath' : 'std'}`;

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile(shader, renderer);
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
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
    shader.uniforms.uCoralBreathAmp = { value: coralBreath ? (CORAL_PULSE_SPEC.maxIntensity - CORAL_PULSE_SPEC.minIntensity) * 0.5 : 0.0 };
    shader.uniforms.uCoralBreathOmega = { value: (Math.PI * 2) / CORAL_PULSE_SPEC.periodSec };

    const needWaterSurfaceDecl = !shader.fragmentShader.includes('uniform float uWaterSurfaceY');
    const decls = `
      ${needWaterSurfaceDecl ? 'uniform float uWaterSurfaceY;' : ''}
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
      uniform float uCoralBreathAmp;
      uniform float uCoralBreathOmega;
    `;

    const injectBlock = `
      {
        vec3 uwN = normalize(vOsWorldNormal);
        vec3 uwV = normalize(cameraPosition - vOsWorldPos);
        float uwNdv = clamp(dot(uwN, uwV), 0.0, 1.0);
        float uwTopMask = smoothstep(0.24, 0.84, uwN.y);
        float uwUnderMask = smoothstep(0.08, -0.52, uwN.y);
        float uwDepth = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);

        // Coordinated Snell-window overhead light pool projection onto reef surfaces
        vec3 uwSun = normalize(uSunDirWorld);
        vec2 uwSurfHit = vOsWorldPos.xz + uwSun.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(uwSun.y, 0.30));
        float uwPoolDist = length((uwSurfHit - uSnellCenterXZ) * vec2(0.095, 0.075));
        float uwShaftPool = exp(-uwPoolDist * uwPoolDist * 0.95);
        float uwWaveMod = uQualityLevel > 0.5
          ? (0.88 + 0.12 * sin(uwSurfHit.x * 0.55 + uTime * 0.65) * cos(uwSurfHit.y * 0.48 - uTime * 0.52))
          : 0.94;

        // Top-down directional dominance: bright lit tops + crisp overhead rim edge, dark cool undersides
        float uwShallowBoost = mix(1.0, 1.32, 1.0 - uwDepth);
        vec3 uwTopTint = mix(vec3(0.50, 0.92, 1.0), vec3(1.0, 0.93, 0.74), uUwWarmPreserve);
        gl_FragColor.rgb *= 1.0 + uwTopMask * uUwTopBoost * uwShallowBoost * (0.80 + 0.32 * uwShaftPool);
        float uwTopEdge = smoothstep(0.28, 0.86, 1.0 - uwNdv) * smoothstep(0.14, 0.76, uwN.y);
        gl_FragColor.rgb += uwTopTint * uwTopEdge * uUwTopRim * uwShallowBoost * uwWaveMod;

        // Darken undersides into deep ocean indigo so Top > Side > Bottom reads unmistakably
        vec3 uwUnderFactor = mix(vec3(1.0), vec3(0.36, 0.48, 0.68), uwUnderMask * uUwUnderDarken);
        gl_FragColor.rgb *= uwUnderFactor;

        // Beer-Lambert water-depth attenuation: upper/mid reef remains luminous; bottom turbidity attenuates seabed floor
        float uwDepthCurve = pow(uwDepth, 4.0);
        float uwPeakBoost = mix(1.26, 1.18, uUwWarmPreserve);
        float uwVertAtten = mix(uwPeakBoost, 0.76, uwDepthCurve);
        float uwEffAtten = mix(1.0, uwVertAtten, clamp(uDepthAtten * uUwDepthScale, 0.0, 1.15));
        // Gentle local bright lift where overhead light shafts hit upward-facing crests
        uwEffAtten *= (1.0 + uwTopMask * uwShaftPool * 0.12 * uwWaveMod);
        gl_FragColor.rgb *= uwEffAtten;

        // Mid-to-upper water cyan ambient scattering in shadowed rock faces (preserves warm coral saturation!)
        float midWaterGlow = smoothstep(0.95, 0.60, uwDepth) * (1.0 - uwUnderMask * 0.85) * (1.0 - uUwWarmPreserve * 0.72) * 0.09;
        gl_FragColor.rgb += vec3(0.08, 0.36, 0.78) * midWaterGlow;

        // Depth-dependent cyan-teal absorption (red absorbs faster with depth; preserved on warm landmarks)
        float uwCyanAmt = pow(uwDepth, 1.35) * uUwDepthCyan * (1.0 - uUwWarmPreserve * 0.78) * uDepthAtten;
        vec3 uwDeepCol = gl_FragColor.rgb * vec3(0.80, 0.95, 1.07) + vec3(0.0, 0.016, 0.044) * uwDepth;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uwDeepCol, clamp(uwCyanAmt, 0.0, 0.34));

        // Slow coral breathing glow (0.9..1.1 slow periodic modulation, MAP-PLAN §4)
        if (uCoralBreathAmp > 0.001) {
          float breathPh = dot(vOsWorldPos.xz, vec2(0.21, 0.17));
          float breathMul = 1.0 + sin(uTime * uCoralBreathOmega + breathPh) * uCoralBreathAmp;
          gl_FragColor.rgb *= breathMul;
        }
        // Subtle active-biome light scaling (1.0 in core, darker in north/east)
        gl_FragColor.rgb *= mix(1.0, uBiomeLightMul, 0.42);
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
  const rimCol = new THREE.Color(opts.rimColor ?? 0x8ef0ff);
  const rimStr = opts.rimStrength ?? 0.28;
  const coolStr = opts.coolShadowStrength ?? 0.52;
  const specStr = opts.specStrength ?? 0.12;
  const grainStr = opts.painterlyGrain ?? 0.032;
  const fogScale = opts.fogScale ?? 1.0;
  const sway = opts.sway ?? 0;
  const swayPhase = opts.swayPhase ?? 0;
  const swayFreq = opts.swayFreq ?? 1.0;
  const hasCaustics = Boolean(opts.causticMap);
  const causticStr = opts.causticStrength ?? 0;
  const causticTint = new THREE.Color(opts.causticTint ?? 0xa8f4ff);
  const wetSpec = opts.wetSpec ?? 0;
  const topBoost = opts.topBoost ?? 0.24;
  const underDarken = opts.underDarken ?? 0.58;
  const depthAttenScale = opts.depthAttenScale ?? 1.0;
  const depthCyanShift = opts.depthCyanShift ?? 0.34;
  const isSeabed = Boolean(opts.isSeabed);
  const coralBreath = Boolean(opts.coralBreath);
  const currentAligned = Boolean(opts.currentAligned);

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

  mat.customProgramCacheKey = () =>
    `os-uw-toon-v10-${hasCaustics ? 'caustic' : 'base'}-${isSeabed ? 'bed' : 'rock'}-${coralBreath ? 'breath' : 'std'}-${currentAligned ? 'flow' : 'sway'}`;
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
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStr };
    shader.uniforms.uCoolShadowStr = { value: coolStr };
    shader.uniforms.uSpecStrength = { value: specStr };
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
              // Consistent downstream traveling current wave aligned to SEABED_CURRENT_DIR (MAP-PLAN §4 + A38 ④)
              vec2 cDir = normalize(uCurrentDir);
              vec2 cPerp = vec2(-cDir.y, cDir.x);
              float along = dot(instXZ, cDir);
              float wave1 = sin(uTime * 1.45 * uSwayFreq - along * 0.48 + position.y * 1.2 + uSwayPhase);
              float wave2 = sin(uTime * 2.40 * uSwayFreq - along * 0.85 + phase * 0.35) * 0.34;
              float push = (0.58 + 0.55 * wave1 + wave2) * uSway * hFactor;
              float flutter = cos(uTime * 1.12 * uSwayFreq - along * 0.42 + phase * 0.48) * uSway * 0.24 * hFactor;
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
      ? `uniform sampler2D uCausticMap;\nuniform float uCausticStrength;\nuniform vec3 uCausticTint;\n`
      : '';

    const causticCode = hasCaustics
      ? `{
          float waterDepth = max(0.6, uWaterSurfaceY - vOsWorldPos.y);
          // Physical Beer-Lambert depth attenuation: shallower crests focus crisper organic caustic blotches, deeper troughs soften
          float depthAtten = clamp(exp(-max(0.0, waterDepth - 7.5) * 0.085), 0.30, 1.38);
          float shallowFocus = clamp(1.0 - (waterDepth - 6.0) / 13.0, 0.0, 1.0);
          vec2 projXZ = vOsWorldPos.xz - (uwSunDir.xz / max(uwSunDir.y, 0.35)) * vOsWorldPos.y;
          vec2 warp = vec2(
            sin(projXZ.y * 0.38 + uTime * 0.65) * 0.065,
            cos(projXZ.x * 0.36 - uTime * 0.52) * 0.065
          );
          vec2 cUv1 = projXZ * 0.11 + warp + vec2(uTime * 0.022, uTime * 0.014);
          vec3 s1 = texture2D(uCausticMap, cUv1).rgb;
          float cTotal;
          if (uQualityLevel >= 0.5) {
            vec2 cUv2 = mat2(0.76, -0.65, 0.65, 0.76) * projXZ * 0.14 - warp * 0.85 + vec2(-uTime * 0.018, uTime * 0.020) + vec2(0.37, 0.61);
            vec3 s2 = texture2D(uCausticMap, cUv2).rgb;
            float patchEnv = smoothstep(0.22, 0.82, s1.g * 0.56 + s2.g * 0.44);
            float blotch = smoothstep(0.16, 0.86, s1.r * 0.55 + s2.r * 0.50 + s1.r * s2.r * 0.85);
            cTotal = (blotch * (0.30 + 0.70 * patchEnv) + s1.b * s2.b * 0.45 * shallowFocus);
          } else {
            cTotal = smoothstep(0.16, 0.86, s1.r) * (0.35 + 0.65 * s1.g);
          }
          float upFacing = smoothstep(0.24, 0.78, osN.y);
          float distFade = 1.0 - smoothstep(14.0, 34.0, length(cameraPosition - vOsWorldPos));
          // Coordinate organic caustics with overhead Snell's window & dappled sunbeams
          float snellBoost = 0.52 + 0.72 * uwShaftPool * uwWaveMod;
          vec3 depthCausticTint = mix(uCausticTint * vec3(0.84, 0.96, 1.08), uCausticTint, shallowFocus);
          gl_FragColor.rgb += depthCausticTint * cTotal * uCausticStrength * depthAtten * snellBoost * upFacing * (0.28 + 0.72 * distFade) * (0.45 + 0.55 * sunLit);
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
       uniform vec3 uRimColor;
       uniform float uRimStrength;
       uniform float uCoolShadowStr;
       uniform float uSpecStrength;
       uniform float uGrainStrength;
       uniform float uFogScale;
       uniform float uWetSpec;
       uniform float uTopBoost;
       uniform float uUnderDarken;
       uniform float uDepthAttenScale;
       uniform float uDepthCyanShift;
       uniform float uBiomeLightMul;
       uniform float uCoralBreathAmp;
       uniform float uCoralBreathOmega;
       ${causticUniformDecl}
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       float osHash21(vec2 p) {
         p = fract(p * vec2(123.34, 456.21));
         p += dot(p, p + 45.32);
         return fract(p.x * p.y);
       }\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `vec3 osN = normalize(vOsWorldNormal);
         vec3 osViewDirW = normalize(cameraPosition - vOsWorldPos);
         vec3 uwSunDir = normalize(uSunDirWorld);
         float osNdl = dot(osN, uwSunDir);
         float sunLit = smoothstep(-0.12, 0.36, osNdl);
         float shadowMask = 1.0 - sunLit;
         float uwTopMask = smoothstep(0.24, 0.84, osN.y);
         float uwUnderMask = smoothstep(0.08, -0.52, osN.y);
         float uwDepth = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);

         // Coordinated overhead Snell-window & light-shaft pool projection
         vec2 uwSurfHit = vOsWorldPos.xz + uwSunDir.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(uwSunDir.y, 0.30));
         float uwPoolDist = length((uwSurfHit - uSnellCenterXZ) * vec2(0.095, 0.075));
         float uwShaftPool = exp(-uwPoolDist * uwPoolDist * 0.95);
         float uwWaveMod = uQualityLevel >= 0.5
           ? (0.88 + 0.12 * sin(uwSurfHit.x * 0.55 + uTime * 0.65) * cos(uwSurfHit.y * 0.48 - uTime * 0.52))
           : 0.94;

         // Deep underwater ocean-indigo shadow shift (REF5/REF6 3D depth)
         vec3 coolShadowTint = gl_FragColor.rgb * vec3(0.50, 0.72, 1.12) + vec3(0.008, 0.032, 0.098);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * uCoolShadowStr);

         // Clear top-down directionality: top faces brightest, undersides darkest
         float uwShallowLift = mix(1.0, 1.28, 1.0 - uwDepth);
         gl_FragColor.rgb *= 1.0 + uwTopMask * uTopBoost * uwShallowLift;
         gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.32, 0.44, 0.65), uwUnderMask * uUnderDarken);

         // Subtle painterly brushstroke grain
         float brush = (osHash21(floor(vOsWorldPos.xz * 7.5 + vOsWorldPos.y * 4.0)) - 0.5) * 2.0;
         gl_FragColor.rgb *= (1.0 + brush * uGrainStrength);

         // Soft stylized underwater wet specular highlight
         vec3 osHalf = normalize(uwSunDir + osViewDirW);
         float osSpec = smoothstep(0.64, 0.90, pow(max(dot(osN, osHalf), 0.0), 14.0)) * uSpecStrength * sunLit;
         gl_FragColor.rgb += vec3(0.84, 0.97, 1.0) * osSpec;

         // Broad wet-sand glisten reflection from overhead water surface
         if (uWetSpec > 0.001) {
           float wetFres = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.0);
           float rippleGlint = 0.72 + 0.28 * sin(vOsWorldPos.x * 0.9 + vOsWorldPos.z * 0.7 + uTime * 1.25);
           gl_FragColor.rgb += vec3(0.95, 0.93, 0.82) * wetFres * uWetSpec * rippleGlint * uwShaftPool * smoothstep(0.4, 0.9, osN.y);
         }

         // Top-weighted directional aqua Fresnel rim light (crisp backlit top edge on rocks & corals)
         float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
         float topRimBias = mix(0.32, 1.28, smoothstep(0.05, 0.78, osN.y));
         float osRim = smoothstep(0.44, 0.92, 1.0 - osNdv) * (0.35 + 0.65 * sunLit) * topRimBias * uRimStrength * uwShallowLift;
         gl_FragColor.rgb += uRimColor * osRim;

         // Physical Beer-Lambert vertical water-depth attenuation (shallow/mid crests brighter, deep seabed darker & cooler cyan)
         float uwDepthCurve = pow(uwDepth, 3.8);
         float uwVertAtten = mix(1.58, 0.64, uwDepthCurve);
         gl_FragColor.rgb *= mix(1.0, uwVertAtten, clamp(uDepthAtten * uDepthAttenScale, 0.0, 1.25));
         float uwCyanDepth = pow(uwDepth, 1.25) * uDepthCyanShift * uDepthAtten;
         vec3 uwCyanCol = gl_FragColor.rgb * vec3(0.74, 0.94, 1.08) + vec3(0.0, 0.022, 0.062) * uwDepth;
         gl_FragColor.rgb = mix(gl_FragColor.rgb, uwCyanCol, clamp(uwCyanDepth, 0.0, 0.44));

         ${seabedDapple}
         ${causticCode}

         // Slow coral breathing bioluminescent cycle (0.9..1.1, MAP-PLAN §4)
         if (uCoralBreathAmp > 0.001) {
           float cBreathPh = dot(vOsWorldPos.xz, vec2(0.22, 0.19));
           float cBreath = 1.0 + sin(uTime * uCoralBreathOmega + cBreathPh) * uCoralBreathAmp;
           gl_FragColor.rgb *= cBreath;
           gl_FragColor.rgb += uRimColor * max(0.0, cBreath - 0.92) * 0.24 * osRim;
         }
         gl_FragColor.rgb *= mix(1.0, uBiomeLightMul, 0.38);

         // Unified underwater height fog (denser near seabed floor, clearer higher up) + 3-layer pelagic scattering
         ${buildUnderwaterHeightFogGlsl({
           fogScaleExpr: 'uFogScale',
           midStrength: 0.24,
           midClamp: 0.36,
           farStrength: 0.50,
           farClamp: 0.68,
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
  });

  const hasRockInfo = opts.hasRockInfo ?? true;
  const hasCaustics = Boolean(opts.causticMap) && (opts.causticStrength ?? 0) > 0.001;
  const darkCol = new THREE.Color(opts.darkColor);
  const lightCol = new THREE.Color(opts.lightColor);
  const edgeCol = new THREE.Color(opts.edgeWearColor ?? 0xd8e2f4);
  const mossCol = new THREE.Color(opts.mossColor ?? 0x4f782c);
  const rimCol = new THREE.Color(opts.rimColor ?? 0x9ee8ff);
  const causticTint = new THREE.Color(opts.causticTint ?? 0x9ceeff);

  const uCausticStrength = { value: opts.causticStrength ?? 0 };
  if (hasCaustics) {
    mat.userData.caustics = true;
    mat.userData.uCausticMap = opts.causticMap;
    mat.userData.uCausticStrength = uCausticStrength;
  }
  mat.userData.rockShader = {
    triplanar: true,
    strataLayers: true,
    curvatureAo: true,
    edgeWear: true,
    roughnessVariation: true,
  };

  mat.customProgramCacheKey = () =>
    `os-stratified-rock-v2-${hasRockInfo ? 'info' : 'ss'}-${hasCaustics ? 'c' : 'n'}-${opts.vertexColors !== false ? 'vc' : 'nc'}`;

  mat.onBeforeCompile = (shader) => {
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
    shader.uniforms.uCreviceStr = { value: opts.creviceAoStrength ?? 0.48 };
    shader.uniforms.uColorVar = { value: opts.colorVariation ?? 0.14 };
    shader.uniforms.uSpecStr = { value: opts.specStrength ?? 0.18 };
    shader.uniforms.uCoolShadow = { value: opts.coolShadowStrength ?? 0.44 };
    shader.uniforms.uRimCol = { value: rimCol };
    shader.uniforms.uRimStr = { value: opts.rimStrength ?? 0.18 };
    shader.uniforms.uFogScale = { value: opts.fogScale ?? 1.0 };
    shader.uniforms.uSandstoneMix = { value: opts.sandstoneMix ?? 0.28 };
    shader.uniforms.uUwTopBoost = { value: opts.topBoost ?? 0.22 };
    shader.uniforms.uUwTopRim = { value: opts.topRimStrength ?? 0.30 };
    shader.uniforms.uUwUnderDarken = { value: opts.underDarken ?? 0.56 };
    shader.uniforms.uUwDepthScale = { value: opts.depthAttenScale ?? 0.90 };
    shader.uniforms.uUwDepthCyan = { value: opts.depthCyanShift ?? 0.26 };
    shader.uniforms.uUwWarmPreserve = { value: opts.warmPreserve ?? 0.0 };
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
       varying float vInstSeed;\n` +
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
         vec3 osWn = objectNormal;
         #ifdef USE_INSTANCING
           osWn = mat3(instanceMatrix) * osWn;
         #endif
         vOsWorldNormal = normalize(mat3(modelMatrix) * osWn);
         ${rockInfoAssign}
         vInstSeed = fract(sin(dot(floor(instOrigin.xz * 2.0 + 0.5), vec2(127.1, 311.7))) * 43758.5453);`,
      );

    const causticDecl = hasCaustics
      ? `uniform sampler2D uCausticMap;\nuniform float uCausticStrength;\nuniform vec3 uCausticTint;\n`
      : '';

    const causticSnippet = hasCaustics
      ? `{
          vec3 sDirR = normalize(uSunDirWorld);
          float rDepth = max(0.6, uWaterSurfaceY - vOsWorldPos.y);
          float depthAtten = clamp(exp(-max(0.0, rDepth - 7.5) * 0.068), 0.34, 1.32);
          float shallowF = clamp(1.0 - (rDepth - 6.0) / 14.0, 0.0, 1.0);
          vec2 projXZ = vOsWorldPos.xz - (sDirR.xz / max(sDirR.y, 0.35)) * vOsWorldPos.y;
          vec2 warp = vec2(
            sin(projXZ.y * 0.42 + uTime * 0.62) * 0.055,
            cos(projXZ.x * 0.38 - uTime * 0.50) * 0.055
          );
          vec2 s1 = texture2D(uCausticMap, projXZ * 0.15 + warp + vec2(uTime * 0.022, uTime * 0.014)).rg;
          vec2 s2 = texture2D(uCausticMap, projXZ * 0.21 - warp * 0.8 + vec2(-uTime * 0.017, uTime * 0.019) + vec2(0.37, 0.61)).rg;
          float cBlotch = smoothstep(0.14, 0.86, s1.r * 0.62 + s2.r * 0.58) * (0.45 + 0.55 * s1.g);
          float upFace = smoothstep(0.24, 0.78, osN.y);
          float distFade = 1.0 - smoothstep(14.0, 34.0, length(cameraPosition - vOsWorldPos));
          vec3 dTint = mix(uCausticTint * vec3(0.84, 0.96, 1.08), uCausticTint, shallowF);
          gl_FragColor.rgb += dTint * cBlotch * uCausticStrength * depthAtten * upFace * (0.28 + 0.72 * distFade) * (0.42 + 0.58 * sunLit);
        }`
      : '';

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform float uWaterSurfaceY;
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
       uniform float uFogScale;
       uniform float uSandstoneMix;
       uniform float uUwTopBoost;
       uniform float uUwTopRim;
       uniform float uUwUnderDarken;
       uniform float uUwDepthScale;
       uniform float uUwDepthCyan;
       uniform float uUwWarmPreserve;
       ${causticDecl}
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec4 vRockInfo;
       varying float vInstSeed;

       float rkHash(vec2 p) {
         return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
       }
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
           vec3 rkRawA = sampleTriColor(uRockDiff, wpShift, triW, uTriScale);
           vec3 rkRawB = sampleTriColor(uRockDiff, wpShift * 1.85 + vec3(3.1), triW, uTriScale);
           vec3 stRaw  = sampleTriColor(uStoneDiff, wpShift, triW, uTriScale * 1.12);
           vec3 rkArm  = sampleTriColor(uRockArm, wpShift, triW, uTriScale);
           vec3 stArm  = sampleTriColor(uStoneArm, wpShift, triW, uTriScale * 1.12);

           vec3 mixRaw = mix(mix(rkRawA, rkRawB, 0.34), stRaw, uSandstoneMix);
           float texVal = dot(mixRaw, vec3(0.30, 0.59, 0.11));
           float texAo = mix(rkArm.r, stArm.r, uSandstoneMix);

           // Geological sedimentary bedding strata + macro mineral mottling within the same rock
           float macroMottle = rkFbm(vOsWorldPos.xz * 0.45 + vec2(vOsWorldPos.y * 0.28 + vInstSeed * 6.0, -vInstSeed * 4.0));
           float fineMottle = rkFbm(vOsWorldPos.xz * 1.35 - vec2(vOsWorldPos.y * 0.7, vInstSeed * 3.0));
           float strataWarp = macroMottle * 1.65 + fineMottle * 0.45;
           float strataPh = vOsWorldPos.y * uStrataFreq + (vOsWorldPos.x * 0.22 - vOsWorldPos.z * 0.18) + strataWarp;
           float strataBand = 0.5 + 0.5 * sin(strataPh * 3.14159);
           float strataCrease = pow(max(0.0, 1.0 - abs(sin(strataPh * 3.14159))), 5.0);

           // Stylized geological color palette modulated by texture value, strata bands & per-rock temperature shift
           float toneT = clamp(texVal * 1.18 + (strataBand - 0.5) * uStrataStr + (macroMottle - 0.5) * 0.26, 0.0, 1.0);
           vec3 rockBase = mix(uRockDarkCol, uRockLightCol, toneT);
           // Subtle per-rock & intra-rock mineral hue variation (cooler slate vs warmer dusty ochre vein)
           float tempShift = (vInstSeed - 0.5) * 2.0 * uColorVar + (fineMottle - 0.5) * 0.10;
           rockBase *= vec3(1.0 + tempShift * 0.55, 1.0 + tempShift * 0.18, 1.0 - tempShift * 0.48);
           // Preserve slight mineral grain contrast from CC0 photo texture
           rockBase *= mix(0.84, 1.16, clamp(texVal * 1.35, 0.0, 1.0));

           // Top-facing seabed moss / sediment accumulation in sheltered pockets (REF5/REF6!)
           float mossPocket = smoothstep(0.46, 0.86, triGeomN.y) * smoothstep(0.40, 0.74, macroMottle * 0.65 + fineMottle * 0.35);
           rockBase = mix(rockBase, uRockMossCol * (0.78 + 0.40 * texVal), mossPocket * uRockMossStr);

           // Crevice AO darkening (baked concave curvature + strata seam + CC0 ARM AO)
           float bakedAo = mix(1.0, vRockInfo.y, 0.85);
           float creviceDark = clamp(bakedAo * mix(1.0, texAo, 0.55) * (1.0 - strataCrease * 0.24), 0.36, 1.0);
           rockBase *= mix(1.0, creviceDark, uCreviceStr * 1.35);

           diffuseColor.rgb *= rockBase;`,
        )
        .replace(
          '#include <dithering_fragment>',
          `// ── Multi-scale Triplanar Normal Relief, Curvature Crevice AO, Edge-Wear & Roughness Variation ──
           vec3 geomN = normalize(vOsWorldNormal);
           vec3 triWN = pow(abs(geomN), vec3(4.0));
           triWN /= max(triWN.x + triWN.y + triWN.z, 0.0001);
           vec3 wpN = vOsWorldPos + vec3(vInstSeed * 7.3, vInstSeed * 2.1, -vInstSeed * 5.9);

           // Macro rock cleavage normal + fine mineral grain normal via triplanar sampling
           vec3 nMacro = sampleTriNormal(uRockNor, wpN, geomN, triWN, uTriScale, uNorStr);
           vec3 nFine  = sampleTriNormal(uStoneNor, wpN * 2.15 + vec3(1.9), nMacro, triWN, uTriScale, uNorStr * 0.42);

           // Analytical strata ledge normal perturbation along bedding planes
           float stMottle = rkFbm(vOsWorldPos.xz * 0.45 + vec2(vOsWorldPos.y * 0.28 + vInstSeed * 6.0, -vInstSeed * 4.0));
           float stPh = vOsWorldPos.y * uStrataFreq + (vOsWorldPos.x * 0.22 - vOsWorldPos.z * 0.18) + stMottle * 1.65;
           float stDeriv = cos(stPh * 3.14159) * uStrataStr * 0.52;
           vec3 osN = normalize(nFine + vec3(0.0, stDeriv * (1.0 - abs(geomN.y) * 0.65), 0.0));

           vec3 osViewDirW = normalize(cameraPosition - vOsWorldPos);
           vec3 sunDir = normalize(uSunDirWorld);
           float geomNdl = dot(geomN, sunDir);
           float detailNdl = dot(osN, sunDir);

           // Crisp directional lighting modulation from triplanar normal relief
           float reliefBoost = clamp((detailNdl - geomNdl) * 1.35, -0.22, 0.24);
           gl_FragColor.rgb *= (1.0 + reliefBoost);

           float sunLit = smoothstep(-0.14, 0.36, detailNdl);
           float shadowMask = 1.0 - sunLit;

           // Screen-space geometric curvature (damped on meshes that already carry smooth baked Laplacian curvature!)
           float ssCurv = length(fwidth(geomN)) / max(length(fwidth(vOsWorldPos)), 0.012);
           float ssEdge = smoothstep(0.75, 2.8, ssCurv) * ${hasRockInfo ? '0.12' : '0.45'};
           float bakedConvex = smoothstep(0.10, 0.62, vRockInfo.x);
           float bakedConcave = smoothstep(0.08, 0.55, -vRockInfo.x);

           // Sample ARM roughness + AO for per-surface roughness variation (worn glossy edges vs matte crevices)
           vec3 armR = mix(
             sampleTriColor(uRockArm, wpN, triWN, uTriScale),
             sampleTriColor(uStoneArm, wpN, triWN, uTriScale * 1.12),
             uSandstoneMix
           );
           float microRough = clamp(armR.g * 0.72 + (1.0 - bakedConvex) * 0.22 + (stMottle - 0.5) * 0.18, 0.22, 0.96);

           // Deep cool underwater indigo shadow shift + crevice occlusion
           float creviceTotal = clamp(bakedConcave * 0.75 + (1.0 - armR.r) * 0.55, 0.0, 1.0);
           vec3 coolShadowTint = gl_FragColor.rgb * vec3(0.56, 0.74, 1.12) + vec3(0.010, 0.032, 0.095);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, clamp(shadowMask * uCoolShadow + creviceTotal * uCreviceStr * 0.55, 0.0, 0.85));

           // Weathered convex edge-wear highlight (matches REF5/REF6 sculpted bevel rock highlights!)
           float edgeWearMask = clamp(bakedConvex * 0.84 + ssEdge, 0.0, 1.0) * (0.35 + 0.65 * sunLit) * smoothstep(0.06, 0.35, vRockInfo.w);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, max(gl_FragColor.rgb * 1.24, uRockEdgeCol * (0.65 + 0.35 * sunLit)), edgeWearMask * uRockEdgeStr);

           // Roughness-driven underwater wet specular (polished ridges gleam softly; matte pockets stay dry-matte)
           vec3 osHalf = normalize(sunDir + osViewDirW);
           float specExp = mix(28.0, 7.0, microRough);
           float specIntensity = mix(1.35, 0.25, microRough);
           float osSpec = smoothstep(0.45, 0.92, pow(max(dot(osN, osHalf), 0.0), specExp)) * uSpecStr * specIntensity * sunLit;
           gl_FragColor.rgb += vec3(0.84, 0.96, 1.0) * osSpec;

           // Directional aqua Fresnel rim light + top-down sunlit bright edge, underside darkening & depth attenuation (os-light)
           float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
           float uwTopMask = smoothstep(0.24, 0.84, osN.y);
           float uwUnderMask = smoothstep(0.08, -0.52, osN.y);
           float uwDepth = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);
           vec2 uwSurfHit = vOsWorldPos.xz + sunDir.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(sunDir.y, 0.30));
           float uwPoolDist = length((uwSurfHit - uSnellCenterXZ) * vec2(0.095, 0.075));
           float uwShaftPool = exp(-uwPoolDist * uwPoolDist * 0.95);
           float uwShallowBoost = mix(1.0, 1.26, 1.0 - uwDepth);

           gl_FragColor.rgb *= 1.0 + uwTopMask * uUwTopBoost * uwShallowBoost * (0.82 + 0.28 * uwShaftPool);
           gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.38, 0.50, 0.70), uwUnderMask * uUwUnderDarken);

           float osRim = smoothstep(0.54, 0.94, 1.0 - osNdv) * (0.35 + 0.65 * sunLit) * uRimStr * (1.0 - creviceTotal * 0.50);
           float uwTopEdge = smoothstep(0.30, 0.88, 1.0 - osNdv) * smoothstep(0.18, 0.78, osN.y) * (1.0 - creviceTotal * 0.45);
           vec3 uwTopTint = mix(uRimCol, vec3(1.0, 0.95, 0.80), uUwWarmPreserve);
           gl_FragColor.rgb += uRimCol * osRim + uwTopTint * uwTopEdge * uUwTopRim * uwShallowBoost;

           float uwDepthCurve = pow(uwDepth, 4.0);
           float uwVertAtten = mix(mix(1.38, 1.24, uUwWarmPreserve), 0.78, uwDepthCurve);
           gl_FragColor.rgb *= mix(1.0, uwVertAtten, clamp(uDepthAtten * uUwDepthScale, 0.0, 1.15));
           float uwCyanAmt = pow(uwDepth, 1.35) * uUwDepthCyan * (1.0 - uUwWarmPreserve * 0.72) * uDepthAtten;
           vec3 uwDeepCol = gl_FragColor.rgb * vec3(0.78, 0.95, 1.08) + vec3(0.0, 0.018, 0.048) * uwDepth;
           gl_FragColor.rgb = mix(gl_FragColor.rgb, uwDeepCol, clamp(uwCyanAmt, 0.0, 0.36));

           ${causticSnippet}

           // Unified underwater height fog + 3-layer pelagic scattering
           ${buildUnderwaterHeightFogGlsl({
             fogScaleExpr: 'uFogScale',
             midStrength: 0.22,
             midClamp: 0.34,
             farStrength: 0.48,
             farClamp: 0.64,
             heightScale: 0.95,
           })}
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
): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    map: createWetSandBaseTexture(),
    gradientMap: grad,
    vertexColors: true,
  });

  const uCausticStrength = { value: 0.56 };
  const uCausticMap = { value: causticMap };
  const uSandDiff = { value: pbr.sandDiff };
  const uSandNor = { value: pbr.sandNor };
  const uWetDiff = { value: pbr.wetDiff };
  const uWetNor = { value: pbr.wetNor };
  const uStoneDiff = { value: pbr.stoneDiff };
  const uStoneNor = { value: pbr.stoneNor };
  const uRockDiff = { value: pbr.rockDiff };
  const uRockNor = { value: pbr.rockNor };

  mat.userData.caustics = true;
  mat.userData.uCausticMap = causticMap;
  mat.userData.uCausticStrength = uCausticStrength;
  mat.userData.depthModulatedCaustics = true;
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

  mat.customProgramCacheKey = () => 'os-seabed-4layer-terrain-v7-water-transition-foam';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDirWorld = shared.uSunDirWorld;
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    shader.uniforms.uDepthAtten = shared.uDepthAtten;
    shader.uniforms.uQualityLevel = shared.uQualityLevel;
    shader.uniforms.uSnellCenterXZ = shared.uSnellCenterXZ;
    shader.uniforms.uCurrentDir = shared.uCurrentDir;
    shader.uniforms.uBiomeLightMul = shared.uBiomeLightMul;
    shader.uniforms.uSceneReflectionMap = shared.uSceneReflectionMap;
    shader.uniforms.uReflectionStrength = shared.uReflectionStrength;
    shader.uniforms.uReflectionPass = shared.uReflectionPass;
    bindUnderwaterHeightFogUniforms(shader.uniforms, shared);
    shader.uniforms.uCausticMap = uCausticMap;
    shader.uniforms.uCausticStrength = uCausticStrength;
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
       varying vec4 vOsClipPos;\n` +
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
       uniform float uDepthAtten;
       uniform float uQualityLevel;
       uniform sampler2D uSceneReflectionMap;
       uniform float uReflectionStrength;
       uniform float uReflectionPass;
       varying vec4 vOsClipPos;
       uniform vec2 uSnellCenterXZ;
       uniform vec2 uCurrentDir;
       uniform float uBiomeLightMul;
       ${UNDERWATER_HEIGHT_FOG_UNIFORM_DECL}
       uniform sampler2D uCausticMap;
       uniform float uCausticStrength;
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
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec4 vMatWeights;
       varying vec4 vBiomeWeights;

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

           // World-space tri-scale UVs (primary + rotated anti-tile secondary)
           vec2 uvSand1  = vOsWorldPos.xz * 0.20;
           vec2 uvSand2  = mat2(0.8, -0.6, 0.6, 0.8) * vOsWorldPos.xz * 0.075 + vec2(0.31, 0.67);
           vec2 uvWet1   = vOsWorldPos.xz * 0.22;
           vec2 uvWet2   = mat2(0.6, 0.8, -0.8, 0.6) * vOsWorldPos.xz * 0.09 + vec2(0.52, 0.19);
           vec2 uvStone1 = vOsWorldPos.xz * 0.18;
           vec2 uvRock1  = vOsWorldPos.xz * 0.16;

           // Sample CC0 diffuse textures & extract painterly micro-value detail (avoid muddy photoreal grey!)
           vec3 rawSand  = mix(texture2D(uSandDiff, uvSand1).rgb, texture2D(uSandDiff, uvSand2).rgb, 0.38);
           vec3 rawWet   = mix(texture2D(uWetDiff, uvWet1).rgb, texture2D(uWetDiff, uvWet2).rgb, 0.35);
           vec3 rawStone = texture2D(uStoneDiff, uvStone1).rgb;
           vec3 rawRock  = texture2D(uRockDiff, uvRock1).rgb;

           float sandVal  = dot(rawSand, vec3(0.3, 0.59, 0.11));
           float wetVal   = dot(rawWet, vec3(0.3, 0.59, 0.11));
           float stoneVal = dot(rawStone, vec3(0.3, 0.59, 0.11));
           float rockVal  = dot(rawRock, vec3(0.3, 0.59, 0.11));

           // Stylize CC0 PBR albedo in TRUE LINEAR RGB space (matches REF5/REF6 warm sunlit peach-gold wet sand!)
           vec3 colSand = mix(vec3(0.74, 0.44, 0.16), vec3(0.96, 0.65, 0.28), clamp(sandVal * 1.12 + 0.18, 0.0, 1.0));
           colSand = mix(colSand, rawSand * vec3(1.26, 0.92, 0.50), 0.20);

           // Submerged wet sand: richer moist warm peach-amber seabed sand (clearly wet underwater!)
           vec3 colWet = mix(vec3(0.54, 0.30, 0.11), vec3(0.80, 0.48, 0.19), clamp(wetVal * 1.15 + 0.16, 0.0, 1.0));
           colWet = mix(colWet, rawWet * vec3(1.16, 0.80, 0.42), 0.20);

           // Mossy coastal sandstone: warm travertine-sandstone + olive-green seabed moss pockets (REF5/REF6!)
           float mossMask = smoothstep(0.42, 0.72, macroB) * smoothstep(0.08, 0.55, w.z);
           vec3 colTravertine = mix(vec3(0.48, 0.36, 0.18), vec3(0.76, 0.60, 0.32), clamp(stoneVal * 1.18 + 0.12, 0.0, 1.0));
           vec3 colMoss = vec3(0.24, 0.38, 0.09) * (0.80 + 0.36 * stoneVal);
           vec3 colStone = mix(colTravertine, colMoss, mossMask * 0.56);

           // Steep seabed rock: sculpted deep cerulean-slate reef rock matching REF5/REF6 ledges
           vec3 colRock = mix(vec3(0.06, 0.13, 0.36), vec3(0.18, 0.33, 0.66), clamp(rockVal * 1.3 + 0.1, 0.0, 1.0));
           colRock = mix(colRock, rawRock * vec3(0.32, 0.52, 1.05), 0.22);

           vec3 blendedAlbedo = colSand * w.x + colWet * w.y + colStone * w.z + colRock * w.w;

           // ── 4-Biome Ecological Ground Palette & Contrast (MAP-PLAN §1) ──
           // vBiomeWeights: x=core (warm white sand + bright cyan), y=north (saturated pink/purple coral sand),
           //                z=east (cold dark indigo abyssal floor), w=south (warm golden-yellow wind-rippled sand)
           vec4 bw = max(vBiomeWeights, vec4(0.0));
           bw /= max(dot(bw, vec4(1.0)), 0.0001);
           vec3 corePalette = blendedAlbedo;
           // North Coral Forest: rich magenta-rose & violet coral gravel floor with shaded canopy dapple
           vec3 northBase = mix(vec3(0.74, 0.24, 0.62), vec3(1.08, 0.40, 0.90), clamp(sandVal * 0.85 + macroB * 0.35, 0.0, 1.0));
           vec3 northPalette = mix(blendedAlbedo * vec3(1.30, 0.58, 1.12), northBase, 0.72);
           // East Abyssal Cliff: dark cold indigo basaltic trench seabed
           vec3 eastBase = mix(vec3(0.02, 0.02, 0.14), vec3(0.06, 0.07, 0.28), clamp(rockVal * 0.9 + macroA * 0.35, 0.0, 1.0));
           vec3 eastPalette = mix(blendedAlbedo * vec3(0.18, 0.20, 0.95), eastBase, 0.78) * 0.42;
           // South Sand Plain: open luminous warm golden-yellow wind-sculpted sand dunes
           vec3 southBase = mix(vec3(0.56, 0.38, 0.08), vec3(0.76, 0.54, 0.16), clamp(sandVal * 1.10 + 0.18, 0.0, 1.0));
           vec3 southPalette = mix(blendedAlbedo * vec3(0.92, 0.78, 0.36), southBase, 0.70);
           blendedAlbedo = corePalette * bw.x + northPalette * bw.y + eastPalette * bw.z + southPalette * bw.w;

           // Macro sunlight-dapple & wet-trough variation (eliminates flat floor look completely!)
           float dapple = smoothstep(0.24, 0.80, macroA * 0.64 + macroB * 0.36);
           blendedAlbedo *= mix(0.82, 1.13, dapple);

           // Current-aligned asymmetric underwater sand ripples (aligned with uCurrentDir = SEABED_CURRENT_DIR)
           // Pronounced wind-sculpted golden sand waves in South Sand Plain (bw.w)!
           float pathX = -0.55 + 0.14 * vOsWorldPos.z + sin(vOsWorldPos.z * 0.24 + 0.4) * 0.95;
           vec2 flowBasis = normalize(uCurrentDir);
           float flowPos = dot(vec2(vOsWorldPos.x - pathX * 0.32, vOsWorldPos.z), flowBasis);
           float rippleWarp = tFbm(vOsWorldPos.xz * 0.28 + vec2(1.4, -2.1)) * 2.1 + macroB * 0.95;
           float ripPh1 = flowPos * 3.85 + rippleWarp;
           float ripPh2 = flowPos * 7.60 + rippleWarp * 1.35 + 1.2;
           // Asymmetric wave-formed sand ripple (gentle upstream stoss, sharper downstream lee trough)
           float ripH = (sin(ripPh1) + 0.32 * sin(ripPh1 * 2.0 - 0.55)) * 0.72 + sin(ripPh2) * 0.28;
           float sandPresence = clamp(w.x + w.y + bw.w * 0.65, 0.0, 1.0);
           float biomeRipBoost = bw.x * 1.0 + bw.y * 0.65 + bw.z * 0.45 + bw.w * 1.95;
           float troughMask = smoothstep(0.15, -0.78, ripH) * sandPresence;
           float crestMask = smoothstep(-0.15, 0.82, ripH) * sandPresence;
           // Brighter sunlit warm sand on ripple crests; richer moist darker amber-sand + fine shell flecks in troughs
           blendedAlbedo *= mix(1.0, clamp(1.0 - 0.14 * biomeRipBoost, 0.66, 0.96), troughMask);
           blendedAlbedo *= mix(1.0, 1.0 + 0.08 * biomeRipBoost, crestMask);
           float gritSpark = smoothstep(0.76, 0.96, tNoise(vOsWorldPos.xz * 14.5)) * troughMask;
           blendedAlbedo += vec3(0.10, 0.08, 0.05) * gritSpark * (1.0 - bw.z * 0.8);

           diffuseColor.rgb *= blendedAlbedo;`,
        )
        .replace(
          '#include <dithering_fragment>',
          `// ── Blended CC0 Detail Normal + Current-Aligned Sand Ripple Normals + ARM Roughness + Organic Flowing Caustic Blotches ──
           vec4 wN = max(vMatWeights, vec4(0.0));
           wN /= max(dot(wN, vec4(1.0)), 0.0001);
           vec4 bwN = max(vBiomeWeights, vec4(0.0));
           bwN /= max(dot(bwN, vec4(1.0)), 0.0001);
           float sandMaskN = clamp(wN.x + wN.y, 0.0, 1.0);
           float biomeRipNormalBoost = bwN.x * 1.0 + bwN.y * 0.65 + bwN.z * 0.45 + bwN.w * 2.35;

           vec2 dRot = mat2(0.798, -0.602, 0.602, 0.798) * vOsWorldPos.xz;
           vec3 nSand  = sampleDetailNormal(uSandNor,  vOsWorldPos.xz * 0.24, dRot * 0.76, 0.52);
           vec3 nWet   = sampleDetailNormal(uWetNor,   vOsWorldPos.xz * 0.26, dRot * 0.82, 0.58);
           vec3 nStone = sampleDetailNormal(uStoneNor, vOsWorldPos.xz * 0.20, dRot * 0.64, 0.62);
           vec3 nRock  = sampleDetailNormal(uRockNor,  vOsWorldPos.xz * 0.18, dRot * 0.58, 0.70);
           vec3 tNor = normalize(nSand * wN.x + nWet * wN.y + nStone * wN.z + nRock * wN.w);

           // Analytical normal perturbation from current-aligned asymmetric sand ripples (amplified on South Sand Plain!)
           float pathXN = -0.55 + 0.14 * vOsWorldPos.z + sin(vOsWorldPos.z * 0.24 + 0.4) * 0.95;
           vec2 flowDir = normalize(uCurrentDir);
           float flowP = dot(vec2(vOsWorldPos.x - pathXN * 0.32, vOsWorldPos.z), flowDir);
           float rWarpN = tFbm(vOsWorldPos.xz * 0.28 + vec2(1.4, -2.1)) * 2.1 + tFbm(vOsWorldPos.xz * 0.21 - vec2(1.9, 6.4)) * 0.95;
           float rp1 = flowP * 3.85 + rWarpN;
           float rp2 = flowP * 7.60 + rWarpN * 1.35 + 1.2;
           float ripSlope = ((cos(rp1) + 0.64 * cos(rp1 * 2.0 - 0.55)) * 0.72 + cos(rp2) * 0.40) * 0.22 * clamp(sandMaskN + bwN.w * 0.5, 0.0, 1.0) * biomeRipNormalBoost;
           vec2 ripNormalXZ = -flowDir * ripSlope;

           // Sample blended CC0 ARM (AO = r, Roughness = g) for authentic micro-occlusion & wet roughness contrast
           vec3 armSand  = texture2D(uSandArm,  vOsWorldPos.xz * 0.22).rgb;
           vec3 armWet   = texture2D(uWetArm,   vOsWorldPos.xz * 0.24).rgb;
           vec3 armStone = texture2D(uStoneArm, vOsWorldPos.xz * 0.18).rgb;
           vec3 armRock  = texture2D(uRockArm,  vOsWorldPos.xz * 0.16).rgb;
           vec3 armBlend = armSand * wN.x + armWet * wN.y + armStone * wN.z + armRock * wN.w;

           // Convert tangent-space detail normal + current sand-ripple normal into world-space seabed normal
           vec3 geomN = normalize(vOsWorldNormal);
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

           float sunLit = smoothstep(-0.08, 0.40, detailNdl);
           float shadowMask = 1.0 - sunLit;

           // Cool underwater indigo-blue shadow shift (gentle on warm sunlit sand, deeper on rock!)
           vec3 coolShadowTint = gl_FragColor.rgb * vec3(0.66, 0.78, 1.08) + vec3(0.010, 0.024, 0.068);
           float shadowShiftStr = mix(0.28, 0.48, clamp(wN.w + wN.z * 0.4, 0.0, 1.0));
           gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * shadowShiftStr);

           // Wet-sand & wet-edge transition mask (strong in wet swales & moist border between sand and rocks!)
           float wetEdgeMask = clamp(wN.y * 1.15 + (wN.x + wN.y) * (wN.z + wN.w) * 1.95, 0.0, 1.0);
           float moistSeam = clamp((wN.x + wN.y) * (wN.z + wN.w) * 2.4, 0.0, 0.42);
           gl_FragColor.rgb *= mix(1.0, 0.85, moistSeam);

           // ── Organic Flowing Underwater Caustic Blotches with Strong Water-Depth Attenuation ──
           // Completely eliminates rigid cracked-grid Voronoi patterns: uses two counter-drifting,
           // wave-distorted organic light-blotch fields broken up by drifting sunlit water-lens islands!
           float waterDepth = max(0.8, uWaterSurfaceY - vOsWorldPos.y);
           // Stronger depth contrast: raised shallow sandbars (y ~ 0.3..1.4) get crisper brighter light pools,
           // while deeper central swales (y ~ 0.01..0.12) soften and attenuate via Beer-Lambert absorption.
           float depthFocus = clamp(1.0 - (waterDepth - 14.4) / 2.6, 0.0, 1.0);
           float depthAtten = clamp(exp(-max(0.0, waterDepth - 14.5) * 0.24), 0.44, 1.38);

           vec2 cProjXZ = vOsWorldPos.xz - (sunDir.xz / max(sunDir.y, 0.35)) * vOsWorldPos.y;
           // Organic flowing current-coupled curl warp so blotches drift & morph continuously
           vec2 cWarp = vec2(
             sin(cProjXZ.y * 0.32 + uTime * 0.56) * 0.085 + cos(cProjXZ.x * 0.22 - uTime * 0.40) * 0.045,
             cos(cProjXZ.x * 0.30 - uTime * 0.48) * 0.085 + sin(cProjXZ.y * 0.25 + uTime * 0.36) * 0.045
           );
           vec2 cUv1 = cProjXZ * 0.085 + cWarp + vec2(uTime * 0.018, uTime * 0.024);
           vec2 cUv2 = mat2(0.74, -0.67, 0.67, 0.74) * cProjXZ * 0.115 - cWarp * 0.85 + vec2(-uTime * 0.015, uTime * 0.017) + vec2(0.41, 0.73);
           vec3 cs1 = texture2D(uCausticMap, cUv1).rgb;
           vec3 cs2 = texture2D(uCausticMap, cUv2).rgb;

           // Large-scale drifting caustic patch envelope breaks floor into organic islands of shimmering light!
           float patchBreakup = smoothstep(0.18, 0.80, cs1.g * 0.54 + cs2.g * 0.46);
           float organicBlotch = smoothstep(0.14, 0.80, cs1.r * 0.54 + cs2.r * 0.50 + cs1.r * cs2.r * 1.05);
           float softPool = (cs1.r * 0.5 + cs2.r * 0.5) * 0.36;
           float fineShimmer = smoothstep(0.22, 0.86, cs1.b * cs2.b * 2.4) * (0.30 + 0.70 * depthFocus);
           float cPattern = (organicBlotch * mix(0.68, 1.10, depthFocus) + softPool * mix(0.56, 0.32, depthFocus) + fineShimmer * 0.48) * (0.24 + 0.76 * patchBreakup);

           float upFacing = smoothstep(0.22, 0.80, geomN.y);
           float camDist = length(cameraPosition - vOsWorldPos);
           float distFade = 1.0 - smoothstep(13.0, 34.0, camDist);
           // Shallow sunlit sandbars: warm golden-cream dappled pools; deeper troughs & rocks shift cooler aqua
           vec3 sandCausticTint = mix(vec3(0.76, 0.86, 0.68), vec3(1.0, 0.85, 0.52), 0.42 + 0.58 * depthFocus);
           vec3 rockCausticTint = vec3(0.42, 0.88, 1.0);
           vec3 baseCausticCol = mix(sandCausticTint, rockCausticTint, clamp(wN.w * 1.15 + wN.z * 0.35, 0.0, 1.0));
           vec3 biomeCausticTint =
             baseCausticCol * bwN.x +
             vec3(0.95, 0.54, 0.96) * bwN.y +
             vec3(0.28, 0.56, 1.05) * bwN.z +
             vec3(1.05, 0.88, 0.44) * bwN.w;
           vec3 causticCol = mix(baseCausticCol, biomeCausticTint, 0.68);
           // Coordinate organic floor caustics with overhead Snell's window light pool & vertical depth attenuation
           vec2 bedSurfHit = vOsWorldPos.xz + sunDir.xz * ((uWaterSurfaceY - vOsWorldPos.y) / max(sunDir.y, 0.30));
           float bedPoolDist = length((bedSurfHit - uSnellCenterXZ) * vec2(0.088, 0.072));
           float bedShaftPool = exp(-bedPoolDist * bedPoolDist * 0.85);
           float bedWaveMod = uQualityLevel >= 0.5
             ? (0.90 + 0.10 * sin(bedSurfHit.x * 0.52 + uTime * 0.62) * cos(bedSurfHit.y * 0.46 - uTime * 0.50))
             : 0.95;
           // Gentle non-uniform sunlight pool across seabed clearing (preserves warm golden wet sand & luma band)
           float bedDepthNorm = clamp((uWaterSurfaceY - vOsWorldPos.y) / max(uWaterSurfaceY, 1.0), 0.0, 1.0);
           float bedAtten = mix(1.14, 0.88, pow(bedDepthNorm, 3.2)) * mix(0.86, 1.08, bedShaftPool * bedWaveMod);
           gl_FragColor.rgb *= mix(1.0, bedAtten, clamp(uDepthAtten * 0.78, 0.0, 1.0));
           // Warm golden-peach wet-sand balance in core/south (does not overwrite pink-violet north or cold-indigo east!)
           float warmSandWeight = sandMaskN * clamp(bwN.x + bwN.w, 0.0, 1.0);
           gl_FragColor.rgb *= mix(vec3(1.0), vec3(1.14, 0.97, 0.82), warmSandWeight);

           float biomeCausticStr = bwN.x * 1.0 + bwN.y * 0.72 + bwN.z * 0.65 + bwN.w * 1.15;
           float wetCausticBoost = (0.76 + 0.44 * wetEdgeMask) * depthAtten * (0.72 + 0.56 * bedShaftPool * bedWaveMod) * biomeCausticStr;
           gl_FragColor.rgb += causticCol * cPattern * uCausticStrength * wetCausticBoost * upFacing * (0.24 + 0.76 * distFade) * (0.44 + 0.56 * sunLit);

           // ARM + Per-Biome roughness-driven wet-sand & ripple-crest specular highlights (core 0.52 / north 0.74 / east 0.88 / south 0.42)
           vec3 osHalf = normalize(sunDir + osViewDirW);
           float biomeRough = bwN.x * 0.52 + bwN.y * 0.74 + bwN.z * 0.88 + bwN.w * 0.42;
           float surfRough = clamp(mix(armBlend.g, biomeRough, 0.58) * mix(1.0, 0.68, wetEdgeMask), 0.20, 0.96);
           float specPow = mix(46.0, 10.0, surfRough);
           float microSpec = pow(max(dot(osN, osHalf), 0.0), specPow);
           float wetSpecHighlight = smoothstep(0.22, 0.88, microSpec) * (0.12 + 0.24 * wetEdgeMask) * sunLit;
           float wetFresnel = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.4) * (0.06 + 0.12 * wetEdgeMask);
           float glintMod = 0.72 + 0.28 * sin(vOsWorldPos.x * 1.1 + vOsWorldPos.z * 0.9 + uTime * 1.4);
           vec3 wetSpecCol =
             mix(vec3(0.98, 0.84, 0.58), vec3(0.52, 0.90, 1.0), clamp(wN.w + wN.z * 0.35, 0.0, 1.0)) * bwN.x +
             vec3(0.92, 0.56, 0.94) * bwN.y +
             vec3(0.32, 0.52, 0.95) * bwN.z +
             vec3(1.04, 0.86, 0.46) * bwN.w;
           gl_FragColor.rgb += wetSpecCol * (wetSpecHighlight + wetFresnel * glintMod * upFacing) * (0.35 + 0.65 * distFade);

           // ── A38 ⑤: Wet Sand -> Shallow Water -> Deep Water 3-Stage Transition + Shoreline Foam Band + Wet Reflection ──
           float shoreNoise = tFbm(vOsWorldPos.xz * 0.42 + vec2(uTime * 0.04, -uTime * 0.03));
           float basinDist = length((vOsWorldPos.xz - vec2(-0.2, 3.8)) * vec2(0.068, 0.056));
           // 3-Stage Seabed Water Transition:
           //   Stage 1 (Wet Sand, waterStageT < 0.36): raised sunlit golden shoal sand with moist sheen & warm wet reflection
           //   Stage 2 (Shallow Water, 0.36..0.68): translucent shallow tidal channel & rock-border shoal water
           //   Stage 3 (Deep Water, > 0.68): deeper reef basins & outer drop-offs with Beer-Lambert cyan-cobalt absorption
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

           // Stage 1 (Wet Sand): rich warm sunlit wet-sand chroma & subtle moist edge darkening
           gl_FragColor.rgb *= mix(vec3(1.0), vec3(1.07, 0.96, 0.80), stageWetSand * sandMaskN * 0.46);
           // Stage 2 (Shallow Water): luminous translucent shallow-water turquoise glaze along channels & shoal margins
           vec3 shallowAquaGlaze = vec3(0.18, 0.68, 0.78);
           float shallowMask = stageShallow * smoothstep(0.42, 0.82, basinDist + wN.z * 0.4 + wN.w * 0.5);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.86 + shallowAquaGlaze * 0.16, shallowMask * 0.44 * (0.35 + 0.65 * distFade));
           // Stage 3 (Deep Water): Beer-Lambert deep ocean cyan-cobalt absorption in deep troughs & outer reef basins
           vec3 deepWaterAbsorb = gl_FragColor.rgb * vec3(0.60, 0.82, 1.10) + vec3(0.004, 0.036, 0.102);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, deepWaterAbsorb, stageDeep * 0.52 * smoothstep(7.5, 22.0, camDist));

           // Subtle live scene reflection sheen on wet sand & shallow water pools (preserves golden sand warmth!)
           if (uReflectionPass < 0.5 && uReflectionStrength > 0.01) {
             vec2 bedScreenUv = (vOsClipPos.xy / max(vOsClipPos.w, 0.0001)) * 0.5 + 0.5;
             vec2 bedReflUv = clamp(
               vec2(bedScreenUv.x, 1.0 - bedScreenUv.y) + osN.xz * vec2(0.035, 0.048) + vec2(sin(vOsWorldPos.z * 1.4 + uTime * 1.2) * 0.007, 0.0),
               vec2(0.008),
               vec2(0.992)
             );
             vec4 bedRefl = texture2D(uSceneReflectionMap, bedReflUv);
             float bedFresnel = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.2);
             float wetReflWeight = clamp((stageShallow * 0.78 + stageWetSand * wetEdgeMask * 0.34) * sandMaskN * upFacing, 0.0, 1.0);
             float reflLuma = dot(bedRefl.rgb, vec3(0.299, 0.587, 0.114));
             vec3 warmWetRefl = mix(vec3(reflLuma) * vec3(1.12, 0.94, 0.68), bedRefl.rgb * vec3(1.02, 0.98, 0.86), 0.38);
             gl_FragColor.rgb += warmWetRefl * wetReflWeight * bedRefl.a * (0.04 + 0.16 * bedFresnel) * uReflectionStrength * distFade;
           }

           // Animated lacy Shoreline Foam Band hugging rock/cliff/terrace shorelines & wet-sand<->shallow-water rim
           float tidePulse = sin(uTime * 1.05 + flowP * 0.55 + shoreNoise * 3.2) * 0.024;
           float waterlineBand = exp(-pow((waterStageT - (0.38 + tidePulse)) / 0.068, 2.0)) * sandMaskN * smoothstep(0.45, 0.75, basinDist);
           float rockShoreBand = smoothstep(0.08, 0.30, (wN.x + wN.y) * (wN.z + wN.w) * 4.4) * upFacing;
           float foamBandMask = clamp(max(waterlineBand * 0.90, rockShoreBand * 1.08), 0.0, 1.0) * (0.28 + 0.72 * distFade);
           vec2 foamUv = vOsWorldPos.xz * 1.50 + flowDir * (uTime * 0.18);
           float foamCellA = tNoise(foamUv * 2.3 + vec2(shoreNoise * 2.1, -shoreNoise * 1.7));
           float foamCellB = tNoise(foamUv * 5.0 - vec2(uTime * 0.20, uTime * 0.13));
           float foamLace = smoothstep(0.42, 0.78, foamCellA * 0.60 + foamCellB * 0.50);
           float foamEdgeFiligree = smoothstep(0.30, 0.68, foamCellB) * smoothstep(0.48, 0.88, foamBandMask);
           float foamAlpha = clamp((foamLace * 0.78 + foamEdgeFiligree * 0.40) * foamBandMask * 0.64, 0.0, 0.66);
           vec3 foamColor = mix(vec3(0.92, 0.95, 0.90), vec3(0.99, 0.99, 0.96), foamCellB);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, foamColor, foamAlpha);

           // Unified underwater seabed height fog (near-clear 12m keeps foreground wet sand warm; denser benthic mist at depth!)
           ${buildUnderwaterHeightFogGlsl({
             fogScaleExpr: '1.0',
             midStrength: 0.17,
             midClamp: 0.28,
             farStrength: 0.48,
             farClamp: 0.62,
             heightScale: 0.85,
             nearStartOffset: 2.0,
           })}
           #include <dithering_fragment>`,
        );
  };
  return mat;
}

/**
 * Underwater upper water-surface dome viewed from beneath (§7, REF5 & REF6).
 * Physically grounded underwater optical ceiling (ZERO sky, ZERO clouds, ZERO flat painted texture!):
 * - Real perspective ceiling projection onto undulating ocean underside (6 directional wave trains + Jacobian lens focus)
 * - True physical Snell's Window (circular luminous refracted cone overhead, IOR 1.333, critical angle ~48.6°)
 *   with wave-distorted shimmering critical boundary + focused radiant bright patch synchronized with 8 volumetric god rays
 * - High-contrast Total Internal Reflection (TIR) outside Snell's window: dramatically darker glassy
 *   deep-sapphire/teal mirror troughs contrasting with bright refracted wave-front crests
 * - View-angle dependent Beer-Lambert water-column optical depth gradient & quality-tier mobile scaling.
 */
function createWaterSurfaceDomeShader(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: shared.uTime,
      uSunDirWorld: shared.uSunDirWorld,
      uQualityLevel: shared.uQualityLevel,
      uBiomeLightMul: shared.uBiomeLightMul,
      uBiomeWaterTint: shared.uBiomeWaterTint,
      uWaterIor: { value: 1.333 },
      uSceneReflectionMap: shared.uSceneReflectionMap,
      uReflectionStrength: shared.uReflectionStrength,
    },
    vertexShader: `
      varying vec3 vWorldDir;
      varying vec4 vClipPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
        vClipPos = gl_Position;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDirWorld;
      uniform float uQualityLevel;
      uniform float uBiomeLightMul;
      uniform vec3 uBiomeWaterTint;
      uniform float uWaterIor;
      uniform sampler2D uSceneReflectionMap;
      uniform float uReflectionStrength;
      varying vec3 vWorldDir;
      varying vec4 vClipPos;

      // 6-directional non-harmonic liquid wave field on the water underside.
      // Returns: xy = horizontal slope gradient, z = wave elevation [-1,1], w = optical lens focusing (caustic convergence)
      vec4 evalLiquidSurfaceWaves(vec2 p, float t) {
        vec2 g = vec2(0.0);
        float h = 0.0;
        float focus = 0.0;

        // Wave 1: Primary ocean swell sweeping across the coral shoal
        {
          vec2 k = vec2(0.32, 0.78);
          float ph = dot(p, k) + t * 0.92 + sin(p.x * 0.16 - t * 0.35) * 0.85;
          float s = sin(ph);
          float c = cos(ph);
          h += s * 0.36;
          g += k * c * 0.42;
          focus += max(0.0, -s) * 0.30;
        }
        // Wave 2: Oblique cross-swell (creates liquid diamond-lens wave pockets, never horizontal cloud stripes!)
        {
          vec2 k = vec2(-0.62, 0.88);
          float ph = dot(p, k) - t * 1.18 + cos(p.y * 0.22 + t * 0.42) * 0.70;
          float s = sin(ph);
          float c = cos(ph);
          h += s * 0.26;
          g += k * c * 0.32;
          focus += max(0.0, -s) * 0.26;
        }
        // Wave 3: Refracting mid-frequency cross-chop
        {
          vec2 k = vec2(1.18, -0.74);
          float ph = dot(p, k) + t * 1.54 + g.x * 1.4;
          float s = sin(ph);
          float c = cos(ph);
          h += s * 0.16;
          g += k * c * 0.22;
          focus += max(0.0, -s) * 0.24;
        }
        // Wave 4: Counter-diagonal liquid ripple
        {
          vec2 k = vec2(-1.42, -1.06);
          float ph = dot(p, k) - t * 1.82 + g.y * 1.2;
          float s = sin(ph);
          float c = cos(ph);
          h += s * 0.11;
          g += k * c * 0.15;
          focus += max(0.0, -s) * 0.20;
        }
        if (uQualityLevel >= 0.5) {
          // Wave 5: Crisp refraction facet wave
          {
            vec2 k = vec2(2.15, 1.65);
            float ph = dot(p, k) + t * 2.25 + (g.x - g.y) * 1.6;
            float s = sin(ph);
            float c = cos(ph);
            h += s * 0.065;
            g += k * c * 0.10;
            focus += pow(max(0.0, -s), 1.8) * 0.22;
          }
          // Wave 6: Fine shimmering capillary sparkle
          {
            vec2 k = vec2(-2.95, 2.40);
            float ph = dot(p, k) - t * 2.85 + g.x * 2.0;
            float s = sin(ph);
            float c = cos(ph);
            h += s * 0.045;
            g += k * c * 0.07;
            focus += pow(max(0.0, -s), 2.2) * 0.20;
          }
        }

        return vec4(g, h, clamp(focus, 0.0, 1.35));
      }

      // Dynamic refracted caustic ribbon network seen directly on the water underside (zero static/cloudy pattern!)
      float evalSurfaceCausticWeb(vec2 p, vec2 refractShift, float t) {
        vec2 q = p * 0.62 + refractShift * 2.1;
        float w1 = sin(q.x * 1.8 + sin(q.y * 1.5 + t * 0.95) * 1.35 + t * 0.72);
        float w2 = sin(q.y * 2.1 - cos(q.x * 1.7 - t * 0.84) * 1.30 - t * 0.65);
        float w3 = cos((q.x + q.y) * 1.45 + sin((q.x - q.y) * 1.2 + t * 0.6) * 1.15 - t * 0.88);
        // Bright converged wave-lens ridges where interfering waves focus light
        float r1 = pow(clamp(1.0 - abs(w1 + w2) * 0.58, 0.0, 1.0), 3.0);
        float r2 = pow(clamp(1.0 - abs(w2 - w3) * 0.62, 0.0, 1.0), 3.2);
        return clamp(r1 * 0.68 + r2 * 0.56, 0.0, 1.0);
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float upY = clamp(d.y, 0.0, 1.0);

        // NOTE: Shader outputs LINEAR HDR RGB (OutputPass applies ACES + linear->sRGB gamma ~pow(x, 0.4545)).
        // Keep deep water troughs truly dark in linear space so they render as rich ocean sapphire/cobalt,
        // NOT washed-out milky pastel sky-blue!

        // 1) View-angle dependent 4-Band Underwater Depth Gradient (浅亮青 -> 中浅青蓝 -> 深海钴蓝 -> 深墨蓝, MAP-PLAN §4)
        float opticalPath = clamp(1.0 / max(upY + 0.08, 0.10), 1.0, 9.0);
        vec3 waterTransmit = exp(-opticalPath * vec3(0.55, 0.19, 0.068));
        vec3 abyssInkBlue = vec3(0.0005, 0.012, 0.075); // Band 4: 深墨蓝 (#061844 linear)
        vec3 deepCobalt   = vec3(0.0018, 0.056, 0.250); // Band 3: 深海钴蓝 (#0e52a8 linear)
        vec3 midCerulean  = vec3(0.0040, 0.165, 0.480); // Band 2: 中浅青蓝 (#1ea8e8 linear)
        vec3 shallowCyan  = vec3(0.0140, 0.340, 0.720); // Band 1: 浅亮青 (#4ae8f8 linear)
        float downDepth = smoothstep(0.02, -0.32, d.y);
        vec3 waterCol = mix(deepCobalt, midCerulean, smoothstep(0.0, 0.14, upY));
        waterCol = mix(waterCol, shallowCyan, smoothstep(0.10, 0.44, upY));
        waterCol = mix(waterCol, abyssInkBlue, downDepth * 0.85);
        waterCol *= mix(vec3(0.72, 0.86, 1.0), vec3(1.0), clamp(waterTransmit.b * 1.35, 0.0, 1.0));

        // 2) Perspective projection onto the overhead undulating water-air ceiling
        float ceilingMask = smoothstep(0.07, 0.19, upY);
        vec2 ceilXZ = (d.xz / max(upY + 0.025, 0.085)) * 7.2;

        // Evaluate 6-train live animated liquid waves + refraction normal
        vec4 wv = evalLiquidSurfaceWaves(ceilXZ, uTime);
        vec2 waveGrad = wv.xy * mix(0.65, 1.32, smoothstep(0.09, 0.55, upY));
        // Underside water normal points predominantly -Y into the sea, tilted sharply by wave slopes
        vec3 surfNormal = normalize(vec3(waveGrad.x, -1.0, waveGrad.y));
        float waveHeight = wv.z * 0.5 + 0.5;
        float lensFocus = wv.w;

        // 3) True Physical Snell's Window (circular bright overhead refracted cone) + Dark Glassy TIR Outside!
        // Water->air IOR = 1.333 -> critical angle 48.6° from zenith (cos = 0.661).
        vec3 zenithAxis = normalize(vec3(-0.10, 0.985, -0.14));
        vec3 refrNormal = normalize(mix(-zenithAxis, surfNormal, 0.68));
        float cosThetaI = clamp(dot(d, -refrNormal), 0.0, 1.0);
        float sin2ThetaT = (uWaterIor * uWaterIor) * max(0.0, 1.0 - cosThetaI * cosThetaI);

        // Circular bright Snell transmission window overhead, wave-fractured at its critical rim!
        float snellOverhead = 1.0 - smoothstep(0.60, 0.96, sin2ThetaT);
        // Sparkling refracted critical-angle ring where waves momentarily open & close the window edge
        float snellCritRing = exp(-pow((sin2ThetaT - 0.88) / 0.11, 2.0));

        // Oblique grazing Snell transmission slits: at forward underwater angles (d.y ~ 0.12..0.44),
        // steep wave fronts facing the viewer catch overhead skylight as vivid liquid cyan ribbons
        // contrasting sharply against deep dark sapphire TIR wave backs (signature REF5/REF6 look!)
        vec3 waveFrontAxis = normalize(vec3(-0.14, 0.52, -0.84));
        float waveFaceCatch = clamp(dot(-surfNormal, waveFrontAxis), 0.0, 1.0);
        float refractedWaveSlit = smoothstep(0.56, 0.85, waveFaceCatch) * smoothstep(0.10, 0.30, upY);

        // Dynamic wave-refracted caustic light network dancing across the water skin (zero clouds!)
        float causticWeb = evalSurfaceCausticWeb(ceilXZ * 0.85, surfNormal.xz, uTime);

        // 4) Inside Snell's Window: luminous crystalline turquoise overhead refraction (vivid, never milky!)
        vec3 refractedDir = refract(d, refrNormal, uWaterIor);
        float solarCore = pow(max(dot(normalize(refractedDir + vec3(0.0, 0.35, 0.0)), normalize(vec3(-0.14, 0.97, -0.18))), 0.0), 4.2);
        vec3 snellEdgeCol = vec3(0.008, 0.30, 0.68);
        vec3 snellCoreCol = vec3(0.16, 0.78, 0.96);
        vec3 snellInnerCol = mix(snellEdgeCol, snellCoreCol, clamp(0.24 + solarCore * 0.54 + lensFocus * 0.24, 0.0, 1.0));
        // Crisp bright wave-lens veins dancing inside the Snell window
        snellInnerCol += vec3(0.08, 0.34, 0.42) * causticWeb * (0.45 + 0.55 * snellOverhead);

        // 5) Outside Snell's Window (Total Internal Reflection): DRAMATICALLY DARKER glassy liquid mirror!
        vec3 reflDir = reflect(d, surfNormal);
        float reflSeabed = smoothstep(-0.65, 0.25, reflDir.y);
        vec3 tirTroughCol = vec3(0.0006, 0.026, 0.135); // Deep rich dark-sapphire TIR mirror trough
        vec3 tirSlopeCol  = vec3(0.0035, 0.135, 0.440); // Vivid deep ocean cobalt wave flank
        vec3 tirCol = mix(tirTroughCol, tirSlopeCol, clamp(waveHeight * 0.72 + reflSeabed * 0.28, 0.0, 1.0));
        // Sharp bright liquid-cyan wave crests & refracted wave slits cutting across the dark TIR mirror
        float liquidCrest = pow(clamp(causticWeb * 0.78 + lensFocus * 0.42, 0.0, 1.0), 1.8);
        tirCol += vec3(0.028, 0.46, 0.78) * (refractedWaveSlit * 0.85 + liquidCrest * 0.56);
        // Additional angular darkening further away from Snell's window so circular contrast is unmistakable
        float tirEdgeDarken = mix(0.50, 1.0, smoothstep(0.06, 0.58, upY));
        tirCol *= tirEdgeDarken;

        // 5b) A38 ⑤ Real Planar Scene Reflection Layer on the Water Underside (TIR Mirror reflects actual 3D landmarks!)
        // Exact mirrored reflection camera projects screenUv (x, y) -> reflUv (x, 1 - y), perturbed by live 6-wave normals.
        vec2 domeScreenUv = (vClipPos.xy / max(vClipPos.w, 0.0001)) * 0.5 + 0.5;
        vec2 waveDistort = surfNormal.xz * vec2(0.028, 0.040) * mix(0.55, 1.10, smoothstep(0.08, 0.45, upY));
        vec2 reflUv = clamp(vec2(domeScreenUv.x, 1.0 - domeScreenUv.y) + waveDistort, vec2(0.006), vec2(0.994));
        vec4 sceneReflSample = texture2D(uSceneReflectionMap, reflUv);
        // Subtle 2-tap ripple softening so reflected coral/cliff silhouettes look organically liquid
        vec4 sceneReflBlur = texture2D(uSceneReflectionMap, clamp(reflUv + vec2(0.006, -0.005), vec2(0.006), vec2(0.994)));
        vec4 sceneRefl = mix(sceneReflSample, sceneReflBlur, 0.30);
        // Ocean Beer-Lambert cyan-sapphire tint preserves rich underwater palette while revealing real reflected corals/cliffs!
        vec3 liquidSceneRefl = sceneRefl.rgb * vec3(0.66, 0.92, 1.12) + vec3(0.002, 0.042, 0.130) * (1.0 - sceneRefl.a * 0.5);
        // Stronger reflection in TIR underside & oblique viewing angles, slightly attenuated inside direct overhead Snell core
        float tirMirrorMask = clamp(ceilingMask * sceneRefl.a * (0.54 + 0.46 * (1.0 - snellOverhead)), 0.0, 1.0);
        float reflMix = clamp(tirMirrorMask * uReflectionStrength * (0.68 + 0.32 * (1.0 - waveHeight * 0.35)), 0.0, 0.74);
        tirCol = mix(tirCol, liquidSceneRefl, reflMix);

        // Fresnel blend between bright circular Snell window and dark glassy TIR underside
        float fresnel = mix(0.03 + 0.97 * pow(1.0 - cosThetaI, 4.2), 1.0, 1.0 - snellOverhead);
        vec3 surfaceCol = mix(snellInnerCol, tirCol, clamp(fresnel * 0.96, 0.0, 0.98));
        // Subtle scene reflection bleed across Snell rim wave troughs so water ceiling reads as a live mirror of the reef
        surfaceCol = mix(surfaceCol, mix(surfaceCol, liquidSceneRefl, 0.48), ceilingMask * sceneRefl.a * snellOverhead * uReflectionStrength * 0.36);

        // Sparkling wave-broken critical-angle rim right along the circular Snell window boundary
        surfaceCol += vec3(0.08, 0.58, 0.86) * snellCritRing * (0.35 + 0.65 * causticWeb) * 0.62;

        // Blend perspective water underside into deep water column gradient
        vec3 col = mix(waterCol, surfaceCol, ceilingMask * 0.96);

        // 6) Forward-overhead Snell solar breakthrough synchronized right above the 8 volumetric god rays (REF5/REF6!)
        vec3 frontWindowDir = normalize(vec3(-0.15, 0.38, -0.91));
        float frontDot = max(dot(d, frontWindowDir), 0.0);
        float frontHalo = pow(frontDot, 5.2);
        float frontWindowPatch = pow(frontDot, 16.0) * smoothstep(0.18, 0.34, upY);
        float frontCore = pow(frontDot, 38.0) * smoothstep(0.22, 0.36, upY);
        float waveBreak = smoothstep(0.22, 0.86, causticWeb * 0.74 + lensFocus * 0.42);
        col += vec3(0.006, 0.14, 0.30) * frontHalo * 0.24;
        col += vec3(0.09, 0.56, 0.86) * frontWindowPatch * (0.40 + 0.75 * waveBreak);
        col += vec3(0.20, 0.74, 0.94) * frontCore * (0.50 + 0.45 * waveBreak);

        // Subtle animated diagonal light curtains in upper water complementing the 360° volumetric god-ray shafts
        // Primary forward-north shafts remain crisp for REF5/REF6; gentle 360° pelagic light bands wrap all directions
        // so distant horizons carry rich underwater volume instead of a flat solid-blue wall!
        float az = atan(d.x + 0.14, -d.z);
        float shaftCoord = az + upY * 0.42 + surfNormal.x * 0.14;
        float band1 = pow(0.5 + 0.5 * sin(shaftCoord * 14.0 + uTime * 0.52), 3.0);
        float band2 = pow(0.5 + 0.5 * sin(shaftCoord * 23.0 - uTime * 0.38 + 1.4), 3.2);
        float lightBands = clamp(band1 * 0.52 + band2 * 0.42, 0.0, 1.0);
        float bandVertical = smoothstep(0.02, 0.14, upY) * (1.0 - smoothstep(0.30, 0.54, upY));
        float bandFocus = smoothstep(0.14, 0.76, frontHalo + snellOverhead * 0.40);
        col += vec3(0.025, 0.36, 0.64) * lightBands * bandVertical * bandFocus * 0.28;

        // 360° volumetric pelagic water-column light curtains & depth-haze shimmer (eliminates flat blue voids in E/S/W!)
        float az360 = atan(d.x, d.z);
        float curtain360A = pow(0.5 + 0.5 * sin(az360 * 9.0 + upY * 3.2 + uTime * 0.34), 2.4);
        float curtain360B = pow(0.5 + 0.5 * sin(az360 * 17.0 - upY * 2.6 - uTime * 0.26 + 2.1), 2.8);
        float horizonGlowBand = smoothstep(-0.04, 0.08, d.y) * (1.0 - smoothstep(0.16, 0.34, upY));
        float backWeight = 1.0 - smoothstep(0.45, 0.85, frontDot);
        col += vec3(0.012, 0.22, 0.42) * (curtain360A * 0.55 + curtain360B * 0.45) * horizonGlowBand * (0.28 + 0.72 * backWeight) * 0.44;
        // Soft cyan-teal pelagic volumetric depth haze just above the distant reef silhouettes
        float pelagicHaze = exp(-pow((d.y - 0.07) / 0.11, 2.0)) * (0.65 + 0.35 * sin(az360 * 5.0 + uTime * 0.18));
        col += vec3(0.008, 0.15, 0.30) * pelagicHaze * (0.20 + 0.80 * backWeight) * 0.36;

        // Apply active biome water-column shift (1.0/white in core -> zero REF5/REF6 drift; distinct in north/east/south!)
        col *= mix(vec3(1.0), uBiomeWaterTint, 0.78);
        col *= mix(1.0, uBiomeLightMul, 0.62);

        // Preserve rich oceanic cyan-sapphire saturation under ACES while allowing crisp Snell core highlights
        col = min(col, vec3(0.46, 0.98, 1.12));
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
 * Volumetric underwater god-ray light shaft shader (InstancedMesh tapered cylinders, REF5/REF6).
 * - Smooth volumetric radial Fresnel falloff (zero hard polygon edges from any camera angle)
 * - Gentle ripple-synced lateral sway & internal caustic shimmer strands
 * - Near-bright / far-dim depth attenuation ("近亮远淡") & vertical depth fade
 * - Depth-tested against rocks & corals so foreground landmarks naturally break/occlude shafts
 * - Mobile quality-tier support via uQualityLevel
 */
function createGodRayMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: shared.uTime,
      uQualityLevel: shared.uQualityLevel,
      uBiomeGodRayMul: shared.uBiomeGodRayMul,
      uColorDeep: { value: new THREE.Color(0x10c2fa) },
      uColorSurface: { value: new THREE.Color(0xb2f8ff) },
      uOpacity: { value: 0.48 },
    },
    vertexShader: `
      uniform float uTime;
      attribute vec4 aShaftParams;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying vec4 vShaftParams;

      void main() {
        vUv = uv;
        vShaftParams = aShaftParams;
        float phase = aShaftParams.x;
        float swayAmp = aShaftParams.z;

        // Gentle ripple-driven shaft sway (water surface refracts the beam top, lagging slightly down the shaft)
        vec3 pos = position;
        float depthFromTop = 1.0 - uv.y;
        float waveA = sin(uTime * 0.68 + phase - depthFromTop * 0.95);
        float waveB = cos(uTime * 1.18 + phase * 1.65 - depthFromTop * 1.4) * 0.35;
        pos.x += (waveA + waveB) * swayAmp * (0.35 + 0.95 * depthFromTop);
        pos.z += cos(uTime * 0.54 + phase * 1.3 - depthFromTop * 0.8) * swayAmp * 0.45 * depthFromTop;

        // Pure radial cylinder normal (y=0 in local space so non-uniform height scale NEVER skews normals upward!)
        vec3 localRadial = normalize(vec3(position.x, 0.0, position.z));
        vec4 wp = vec4(pos, 1.0);
        vec3 wn = localRadial;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          wn = mat3(instanceMatrix) * wn;
        #endif
        wp = modelMatrix * wp;
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * wn);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uQualityLevel;
      uniform float uBiomeGodRayMul;
      uniform vec3 uColorDeep;
      uniform vec3 uColorSurface;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying vec4 vShaftParams;

      void main() {
        float phase = vShaftParams.x;
        float depthWeight = vShaftParams.y;
        float brightness = vShaftParams.w;

        vec3 N = normalize(vNormalW);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);

        // Smooth volumetric beam profile: crisp luminous core axis, silky 0 fade at cylinder silhouette edge
        float radial = pow(ndv, 1.9);

        // Animated water-surface ripple shimmer strands running down each shaft
        float shimmer;
        if (uQualityLevel >= 0.5) {
          float s1 = 0.72 + 0.28 * sin(vUv.x * 12.566 + uTime * 0.65 + phase);
          float s2 = 0.76 + 0.24 * sin(vUv.x * 25.132 - uTime * 0.48 + phase * 1.7 + vUv.y * 2.0);
          float pulse = 0.90 + 0.10 * sin(uTime * 1.05 + phase * 2.1);
          shimmer = mix(0.80, 1.14, s1 * s2) * pulse;
        } else {
          shimmer = 0.90 + 0.10 * sin(uTime * 0.9 + phase * 1.8);
        }

        // Bright near the water surface (uv.y -> 1), penetrating visibly into upper-mid water & fading smoothly below
        float topFeather = 1.0 - smoothstep(0.96, 1.0, vUv.y);
        float bottomFade = pow(smoothstep(0.01, 0.68, vUv.y), 0.88);
        float verticalProfile = topFeather * bottomFade * mix(0.42, 1.24, vUv.y);

        // Two-stage near-bright / far-dim distance attenuation ("近亮远淡"):
        // preserves REF5/REF6 core shaft balance at 24..42m while keeping distant 360° horizon shafts luminous to 118m!
        float camDist = length(cameraPosition - vWorldPos);
        float nearGuard = smoothstep(2.0, 6.5, camDist);
        float distAtten = 1.0 - smoothstep(23.0, 44.0, camDist) * 0.46 - smoothstep(44.0, 122.0, camDist) * 0.30;

        float alpha = radial * verticalProfile * shimmer * depthWeight * brightness * nearGuard * distAtten * uOpacity * uBiomeGodRayMul;
        vec3 col = mix(uColorDeep, uColorSurface, smoothstep(0.16, 0.88, vUv.y));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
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
function createBubbleMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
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

        gl_FragColor = vec4(col, alpha);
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
function createJellyfishMaterial(shared: GenshinSharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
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

      void main() {
        vec3 p = position;
        vec3 n = normal;
        float phase = aJellyParams.x;
        float freq = aJellyParams.y;
        float pulse = sin(uTime * freq + phase);
        vPulse = pulse * 0.5 + 0.5;
        vTintMix = aJellyParams.z;
        vColorMask = color;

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

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.2);

        // Two delicate translucent jellyfish palettes (aqua-cyan vs soft rose-lavender)
        vec3 aquaCore = vec3(0.28, 0.82, 0.96);
        vec3 aquaRim  = vec3(0.76, 0.98, 1.00);
        vec3 roseCore = vec3(0.76, 0.44, 0.92);
        vec3 roseRim  = vec3(1.00, 0.78, 0.96);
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
          col = mix(coreCol, rimCol, clamp(fresnel * 0.78 + rimBand + rib * 0.16, 0.0, 1.0));
          col += rimCol * (apexGlow + 0.18 * vPulse);
          alpha = clamp(0.18 + fresnel * 0.46 + rimBand * 0.30 + apexGlow * 0.22, 0.14, 0.76);
        } else {
          // Graceful fading translucent tentacles
          col = mix(coreCol * 0.95, rimCol, 0.35 + 0.35 * (1.0 - progress));
          alpha = clamp((1.0 - progress * 0.78) * 0.48, 0.06, 0.52);
        }

        float camDist = length(cameraPosition - vWorldPos);
        float fogT = clamp(smoothstep(16.0, 48.0, camDist) * 0.65, 0.0, 0.70);
        col = mix(col, uFogColor * 0.90, fogT);
        alpha *= (1.0 - fogT * 0.55);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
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

      void main() {
        // Olive-emerald to turquoise translucent algae filament colors
        vec3 olive = vec3(0.22, 0.56, 0.28);
        vec3 teal  = vec3(0.14, 0.64, 0.58);
        vec3 litTip = vec3(0.54, 0.88, 0.66);
        vec3 col = mix(olive, teal, vTint);
        col = mix(col, litTip, vCrest * 0.38);

        float edgeSoft = sin(vUv.x * 3.14159265);
        float tipSoft = sin(vUv.y * 3.14159265);
        float alpha = clamp(edgeSoft * tipSoft * 0.64, 0.0, 0.68);
        float fogT = clamp(smoothstep(14.0, 42.0, vCamDist) * 0.72, 0.0, 0.78);
        col = mix(col, uFogColor * 0.85, fogT);
        alpha *= (1.0 - fogT * 0.65);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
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
  const shared: GenshinSharedUniforms = {
    uTime: timeUniform,
    // Crisp top-down underwater light descending from Snell's window slightly upper-left (REF5/REF6)
    uSunDirWorld: { value: new THREE.Vector3(-6.0, 30.0, 9.5).normalize() },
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
    uBiomeLightMul: { value: 1.0 },
    uBiomeWaterTint: { value: new THREE.Color(0xffffff) },
    uBiomeGodRayMul: { value: 1.0 },
    uSceneReflectionMap: { value: fallbackReflectionTex },
    uReflectionStrength: { value: 0.78 },
    uReflectionPass: { value: 0.0 },
    ...fogUniforms,
  };

  const ground = createSeabedTerrainMaterial(grad, shared, causticMap, terrainTextures);

  let loadPromise: Promise<void> | null = null;
  const loadTerrainTextures = (): Promise<void> => {
    if (terrainTextures.loaded) return Promise.resolve();
    if (loadPromise) return loadPromise;

    const base = import.meta.env.BASE_URL;
    const loader = new THREE.TextureLoader();

    const loadTex = (file: string, srgb: boolean): Promise<THREE.Texture> =>
      new Promise((resolve, reject) => {
        loader.load(
          `${base}textures/oceanstar/${file}`,
          (tex) => {
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            tex.anisotropy = 4;
            tex.needsUpdate = true;
            resolve(tex);
          },
          undefined,
          (err) => reject(err),
        );
      });

    loadPromise = Promise.all([
      loadTex('coast_sand_01_diff.webp', true),
      loadTex('coast_sand_01_nor.webp', false),
      loadTex('coast_sand_01_arm.webp', false),
      loadTex('coral_ground_02_diff.webp', true),
      loadTex('coral_ground_02_nor.webp', false),
      loadTex('coral_ground_02_arm.webp', false),
      loadTex('mossy_sandstone_diff.webp', true),
      loadTex('mossy_sandstone_nor.webp', false),
      loadTex('mossy_sandstone_arm.webp', false),
      loadTex('coast_land_rocks_01_diff.webp', true),
      loadTex('coast_land_rocks_01_nor.webp', false),
      loadTex('coast_land_rocks_01_arm.webp', false),
    ])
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
        // Keep seamless stylized fallback textures if texture fetch is blocked in offline tests
        console.warn('Terrain CC0 texture load fallback:', err);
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
      darkColor: 0x4e587c,
      lightColor: 0xb6c0d8,
      edgeWearColor: 0xdbe4f6,
      edgeWearStrength: 0.28,
      mossColor: 0x5c7c32,
      mossStrength: 0.26,
      triplanarScale: 0.48,
      strataFreq: 2.6,
      strataStrength: 0.30,
      normalStrength: 0.78,
      creviceAoStrength: 0.56,
      colorVariation: 0.14,
      specStrength: 0.16,
      coolShadowStrength: 0.44,
      rimColor: 0x9ce2ff,
      rimStrength: 0.18,
      topBoost: 0.18,
      topRimStrength: 0.24,
      underDarken: 0.58,
      depthAttenScale: 0.85,
      depthCyanShift: 0.16,
      warmPreserve: 0.24,
      causticMap,
      causticStrength: 0.11,
      causticTint: 0x9ceeff,
      sandstoneMix: 0.22,
      hasRockInfo: true,
      vertexColors: true,
    }),
    boulderBlue: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x264486,
      lightColor: 0x6c96dc,
      edgeWearColor: 0xa6d2f8,
      edgeWearStrength: 0.26,
      mossColor: 0x3b7662,
      mossStrength: 0.20,
      triplanarScale: 0.36,
      strataFreq: 2.1,
      strataStrength: 0.32,
      normalStrength: 0.76,
      creviceAoStrength: 0.54,
      colorVariation: 0.12,
      specStrength: 0.14,
      coolShadowStrength: 0.50,
      rimColor: 0x8ae8ff,
      rimStrength: 0.22,
      topBoost: 0.20,
      topRimStrength: 0.26,
      underDarken: 0.56,
      depthAttenScale: 0.88,
      depthCyanShift: 0.22,
      warmPreserve: 0.08,
      causticMap,
      causticStrength: 0.10,
      causticTint: 0x8ceeff,
      sandstoneMix: 0.12,
      hasRockInfo: true,
      vertexColors: true,
    }),
    pebble: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x565e7e,
      lightColor: 0xbabcc8,
      edgeWearColor: 0xe2e4ec,
      edgeWearStrength: 0.22,
      mossColor: 0x627c34,
      mossStrength: 0.16,
      triplanarScale: 1.35,
      strataFreq: 5.5,
      strataStrength: 0.22,
      normalStrength: 0.66,
      creviceAoStrength: 0.44,
      colorVariation: 0.20,
      specStrength: 0.20,
      coolShadowStrength: 0.36,
      rimColor: 0xa6e4ff,
      rimStrength: 0.14,
      topBoost: 0.14,
      topRimStrength: 0.16,
      underDarken: 0.50,
      depthAttenScale: 0.75,
      depthCyanShift: 0.12,
      warmPreserve: 0.32,
      causticMap,
      causticStrength: 0.08,
      causticTint: 0xffeec0,
      sandstoneMix: 0.38,
      hasRockInfo: true,
      vertexColors: true,
    }),
    grass: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x8ec242,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        rimColor: 0xd8f68c,
        rimStrength: 0.20,
        coolShadowStrength: 0.24,
        specStrength: 0.07,
        painterlyGrain: 0.02,
        sway: 0.085,
        currentAligned: true,
        topBoost: 0.14,
        underDarken: 0.36,
        depthAttenScale: 0.72,
        depthCyanShift: 0.02,
      },
    ),
    seagrass: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x5ea856,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        rimColor: 0xb6ee98,
        rimStrength: 0.20,
        coolShadowStrength: 0.26,
        specStrength: 0.07,
        painterlyGrain: 0.018,
        sway: 0.16,
        swayPhase: 1.1,
        swayFreq: 1.0,
        currentAligned: true,
        topBoost: 0.14,
        underDarken: 0.36,
        depthAttenScale: 0.72,
        depthCyanShift: 0.04,
      },
    ),
    // Zone 1: Shallow shoal sunlit warm olive-gold seagrass (shorter, crisp fast ripple)
    seagrassShallow: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x7cb84e,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        rimColor: 0xe2f696,
        rimStrength: 0.24,
        coolShadowStrength: 0.20,
        specStrength: 0.09,
        painterlyGrain: 0.018,
        sway: 0.13,
        swayPhase: 4.05,
        swayFreq: 1.18,
        currentAligned: true,
        topBoost: 0.18,
        underDarken: 0.30,
        depthAttenScale: 0.64,
        depthCyanShift: 0.02,
      },
    ),
    // Zone 2: Mid-meadow lush emerald-green flowing seagrass ribbons
    seagrassMid: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x56a458,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        rimColor: 0xaef0a0,
        rimStrength: 0.22,
        coolShadowStrength: 0.26,
        specStrength: 0.07,
        painterlyGrain: 0.018,
        sway: 0.18,
        swayPhase: 0.45,
        swayFreq: 0.98,
        currentAligned: true,
        topBoost: 0.14,
        underDarken: 0.36,
        depthAttenScale: 0.72,
        depthCyanShift: 0.05,
      },
    ),
    // Zone 3: Deep-reef tall cool sea-teal swaying kelp bands (slower, wider phase-lagged sweep)
    seagrassDeep: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x388e76,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        rimColor: 0x86ecd6,
        rimStrength: 0.24,
        coolShadowStrength: 0.34,
        specStrength: 0.08,
        painterlyGrain: 0.018,
        sway: 0.24,
        swayPhase: 2.15,
        swayFreq: 0.82,
        currentAligned: true,
        topBoost: 0.16,
        underDarken: 0.42,
        depthAttenScale: 0.82,
        depthCyanShift: 0.14,
      },
    ),
    smallCoralPink: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xf47ca4,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0xffd0e6,
        rimStrength: 0.28,
        coolShadowStrength: 0.46,
        specStrength: 0.09,
        sway: 0.022,
        coralBreath: true,
      },
    ),
    smallCoralPurple: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xc270dc,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0xedc8ff,
        rimStrength: 0.28,
        coolShadowStrength: 0.48,
        specStrength: 0.09,
        sway: 0.022,
        coralBreath: true,
      },
    ),
    smallCoralOrange: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xf49642,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0xffe2a8,
        rimStrength: 0.28,
        coolShadowStrength: 0.42,
        specStrength: 0.09,
        sway: 0.02,
        coralBreath: true,
      },
    ),
    smallCoralCyan: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x4ccce8,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0xb6fbff,
        rimStrength: 0.32,
        coolShadowStrength: 0.44,
        specStrength: 0.12,
        sway: 0.018,
        coralBreath: true,
      },
    ),
    ridgeNear: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x1e3882,
      lightColor: 0x567cd4,
      edgeWearColor: 0x8cb8ff,
      edgeWearStrength: 0.22,
      mossColor: 0x265c72,
      mossStrength: 0.10,
      triplanarScale: 0.14,
      strataFreq: 0.72,
      strataStrength: 0.30,
      normalStrength: 0.72,
      creviceAoStrength: 0.48,
      colorVariation: 0.08,
      specStrength: 0.08,
      coolShadowStrength: 0.64,
      rimColor: 0x62c6ff,
      rimStrength: 0.22,
      fogScale: 0.52,
      sandstoneMix: 0.12,
      hasRockInfo: false,
      vertexColors: true,
    }),
    ridgeMid: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x244292,
      lightColor: 0x5886d8,
      edgeWearColor: 0x8cc8ff,
      edgeWearStrength: 0.16,
      mossColor: 0x2a6086,
      mossStrength: 0.06,
      triplanarScale: 0.11,
      strataFreq: 0.56,
      strataStrength: 0.26,
      normalStrength: 0.56,
      creviceAoStrength: 0.40,
      colorVariation: 0.06,
      specStrength: 0.05,
      coolShadowStrength: 0.54,
      rimColor: 0x72d4ff,
      rimStrength: 0.20,
      fogScale: 0.78,
      sandstoneMix: 0.08,
      hasRockInfo: false,
      vertexColors: true,
    }),
    ridgeFar: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x8ee8ff,
        rimStrength: 0.18,
        coolShadowStrength: 0.40,
        specStrength: 0.0,
        painterlyGrain: 0.0,
        fogScale: 1.05,
        topBoost: 0.26,
        underDarken: 0.42,
        depthAttenScale: 1.0,
        depthCyanShift: 0.28,
      },
    ),
    ridgeAbyss: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x66cfff,
        rimStrength: 0.10,
        coolShadowStrength: 0.30,
        specStrength: 0.0,
        painterlyGrain: 0.0,
        fogScale: 1.32,
        topBoost: 0.18,
        underDarken: 0.36,
        depthAttenScale: 1.0,
        depthCyanShift: 0.30,
      },
    ),
    // 360° expanded horizon layered materials: omnidirectional top-down underwater rock readability
    // + progressive cyan-mist atmospheric fade ("逐层雾化，越远越青越淡") with zero flat dark-navy shadow walls!
    horizonNear: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x2a549e,
      lightColor: 0x6ea0e4,
      edgeWearColor: 0x8ec8f8,
      edgeWearStrength: 0.16,
      mossColor: 0x2e7688,
      mossStrength: 0.18,
      triplanarScale: 0.12,
      strataFreq: 0.65,
      strataStrength: 0.38,
      normalStrength: 0.82,
      creviceAoStrength: 0.40,
      colorVariation: 0.10,
      specStrength: 0.08,
      coolShadowStrength: 0.26,
      rimColor: 0x70d8ff,
      rimStrength: 0.14,
      fogScale: 0.56,
      sandstoneMix: 0.18,
      topBoost: 0.22,
      topRimStrength: 0.14,
      underDarken: 0.28,
      depthAttenScale: 0.72,
      depthCyanShift: 0.18,
      hasRockInfo: false,
      vertexColors: true,
    }),
    horizonMid: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x2b62b0,
      lightColor: 0x68afe8,
      edgeWearColor: 0x90dcff,
      edgeWearStrength: 0.12,
      mossColor: 0x2e809e,
      mossStrength: 0.10,
      triplanarScale: 0.09,
      strataFreq: 0.48,
      strataStrength: 0.32,
      normalStrength: 0.64,
      creviceAoStrength: 0.32,
      colorVariation: 0.08,
      specStrength: 0.04,
      coolShadowStrength: 0.22,
      rimColor: 0x80e4ff,
      rimStrength: 0.14,
      fogScale: 0.86,
      sandstoneMix: 0.12,
      topBoost: 0.20,
      topRimStrength: 0.12,
      underDarken: 0.22,
      depthAttenScale: 0.76,
      depthCyanShift: 0.28,
      hasRockInfo: false,
      vertexColors: true,
    }),
    horizonFar: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x96f0ff,
        rimStrength: 0.16,
        coolShadowStrength: 0.18,
        specStrength: 0.0,
        painterlyGrain: 0.02,
        fogScale: 1.18,
        topBoost: 0.22,
        underDarken: 0.20,
        depthAttenScale: 0.82,
        depthCyanShift: 0.38,
      },
    ),
    horizonAbyss: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x8ceeff,
        rimStrength: 0.10,
        coolShadowStrength: 0.14,
        specStrength: 0.0,
        painterlyGrain: 0.015,
        fogScale: 1.52,
        topBoost: 0.16,
        underDarken: 0.16,
        depthAttenScale: 0.85,
        depthCyanShift: 0.46,
      },
    ),
    distantSilhouette: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      shared,
      {
        rimColor: 0x84eaff,
        rimStrength: 0.20,
        coolShadowStrength: 0.24,
        specStrength: 0.04,
        painterlyGrain: 0.02,
        fogScale: 1.02,
        topBoost: 0.20,
        underDarken: 0.28,
        depthAttenScale: 0.85,
        depthCyanShift: 0.34,
      },
    ),
    caveApron: createStratifiedRockMaterial(grad, shared, {
      darkColor: 0x526492,
      lightColor: 0xaec2e4,
      edgeWearColor: 0xdce8fa,
      edgeWearStrength: 0.30,
      mossColor: 0x5a7e30,
      mossStrength: 0.34,
      triplanarScale: 0.42,
      strataFreq: 2.3,
      strataStrength: 0.32,
      normalStrength: 0.80,
      creviceAoStrength: 0.54,
      colorVariation: 0.12,
      specStrength: 0.16,
      coolShadowStrength: 0.48,
      rimColor: 0xa4f0ff,
      rimStrength: 0.22,
      topBoost: 0.20,
      topRimStrength: 0.26,
      underDarken: 0.58,
      depthAttenScale: 0.90,
      depthCyanShift: 0.22,
      causticMap,
      causticStrength: 0.12,
      causticTint: 0x8ef0ff,
      sandstoneMix: 0.20,
      hasRockInfo: true,
      vertexColors: true,
    }),
    sandstoneTerrace: createStratifiedRockMaterial(grad, shared, {
      // Luminous warm creamy-travertine sandstone matching REF5/REF6, seamlessly sharing triplanar rock normals
      // with caveApron across the vertex-colored seam!
      darkColor: 0xc2aa88,
      lightColor: 0xfff6e2,
      edgeWearColor: 0xfffbf0,
      edgeWearStrength: 0.30,
      mossColor: 0x648c34,
      mossStrength: 0.22,
      triplanarScale: 0.38,
      strataFreq: 2.8,
      strataStrength: 0.28,
      normalStrength: 0.76,
      creviceAoStrength: 0.48,
      colorVariation: 0.05,
      specStrength: 0.12,
      coolShadowStrength: 0.42,
      rimColor: 0xfff5e0,
      rimStrength: 0.20,
      topBoost: 0.18,
      topRimStrength: 0.22,
      underDarken: 0.50,
      depthAttenScale: 0.80,
      depthCyanShift: 0.10,
      warmPreserve: 0.84,
      causticMap,
      causticStrength: 0.12,
      causticTint: 0xffeec4,
      sandstoneMix: 0.68,
      hasRockInfo: true,
      vertexColors: true,
    }),
    contactShadow: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    godRay: createGodRayMaterial(shared),
    waterSurfaceDome: createWaterSurfaceDomeShader(shared),
    fallbackReflectionTex,
    bubble: createBubbleMaterial(shared),
    bubbleRipple: createBubbleRippleMaterial(shared),
    bubbleSandDust: createBubbleSandDustMaterial(shared),
    fishSilhouette: new THREE.MeshBasicMaterial({
      color: 0x0c3474,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    fishShallow: createUnderwaterFishMaterial(shared, {
      baseHex: 0x165e9e,
      dorsalHex: 0x38a4d8,
      rimHex: 0x9cf4ff,
      opacity: 0.86,
    }),
    fishMid: createUnderwaterFishMaterial(shared, {
      baseHex: 0x0d3d7e,
      dorsalHex: 0x1e6eb4,
      rimHex: 0x72dcf8,
      opacity: 0.90,
    }),
    fishDeep: createUnderwaterFishMaterial(shared, {
      baseHex: 0x0b2a62,
      dorsalHex: 0x1c4c96,
      rimHex: 0x62c4f0,
      opacity: 0.92,
    }),
    smallFish: createSmallFishMaterial(shared),
    jellyfish: createJellyfishMaterial(shared),
    algaeRibbon: createAlgaeRibbonMaterial(shared),
    timeUniform,
  };

  return cached;
}
