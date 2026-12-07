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
}

export interface TerrainPbrTextures {
  sandDiff: THREE.Texture;
  sandNor: THREE.Texture;
  wetDiff: THREE.Texture;
  wetNor: THREE.Texture;
  stoneDiff: THREE.Texture;
  stoneNor: THREE.Texture;
  rockDiff: THREE.Texture;
  rockNor: THREE.Texture;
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
  pebble: THREE.MeshToonMaterial;
  grass: THREE.MeshToonMaterial;
  seagrass: THREE.MeshToonMaterial;
  smallCoralPink: THREE.MeshToonMaterial;
  smallCoralPurple: THREE.MeshToonMaterial;
  smallCoralOrange: THREE.MeshToonMaterial;
  smallCoralCyan: THREE.MeshToonMaterial;
  ridgeNear: THREE.MeshToonMaterial;
  ridgeMid: THREE.MeshToonMaterial;
  ridgeFar: THREE.MeshToonMaterial;
  ridgeAbyss: THREE.MeshToonMaterial;
  caveApron: THREE.MeshToonMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  godRay: THREE.ShaderMaterial;
  waterSurfaceDome: THREE.ShaderMaterial;
  bubble: THREE.ShaderMaterial;
  fishSilhouette: THREE.MeshBasicMaterial;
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
 * Produces strong 3D volume contrast (REF5/REF6) with clean anime bands and underwater depth.
 */
function createGenshinToonGradient(): THREE.DataTexture {
  const w = 32;
  const data = new Uint8Array(w * 4);
  for (let i = 0; i < w; i++) {
    const t = i / (w - 1);
    let v: number;
    if (t < 0.32) {
      v = 0.48 + (t / 0.32) * 0.06;
    } else if (t < 0.41) {
      const k = (t - 0.32) / 0.09;
      v = 0.54 + k * k * (3 - 2 * k) * 0.25;
    } else if (t < 0.72) {
      v = 0.79 + ((t - 0.41) / 0.31) * 0.06;
    } else if (t < 0.81) {
      const k = (t - 0.72) / 0.09;
      v = 0.85 + k * k * (3 - 2 * k) * 0.15;
    } else {
      v = 1.0;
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
 * Seamless organic domain-warped Voronoi underwater caustic texture (512x512).
 * R channel = delicate luminous refracted light filaments (organic waves, NOT rigid polygon tiles).
 * G channel = soft caustic bloom halo around filaments for natural underwater light dispersion.
 */
function createCausticTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const rng = mulberry32(5173);

  const nPts = 22;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < nPts; i++) {
    pts.push([rng(), rng()]);
  }

  const TAU = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const fy0 = y / size;
    for (let x = 0; x < size; x++) {
      const fx0 = x / size;
      // Seamless periodic domain warp so caustic cells curve organically like water refraction!
      const wx =
        0.036 * Math.sin(fy0 * TAU * 2.0 + 0.5) +
        0.020 * Math.cos((fx0 + fy0) * TAU * 3.0);
      const wy =
        0.036 * Math.cos(fx0 * TAU * 2.0 - 0.7) +
        0.020 * Math.sin((fx0 - fy0) * TAU * 3.0);
      const fx = ((fx0 + wx) % 1 + 1) % 1;
      const fy = ((fy0 + wy) % 1 + 1) % 1;

      let d1 = 9;
      let d2 = 9;
      for (let i = 0; i < nPts; i++) {
        let dx = Math.abs(fx - pts[i][0]);
        let dy = Math.abs(fy - pts[i][1]);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
      const gap = d2 - d1;
      // Delicate shimmering caustic ribbon + soft outer dispersion glow (REF5/REF6)
      const sharp = Math.pow(Math.max(0, 1.0 - gap / 0.048), 2.8);
      const halo = Math.pow(Math.max(0, 1.0 - gap / 0.125), 2.2);
      const rVal = Math.min(255, Math.round(sharp * 255));
      const gVal = Math.min(255, Math.round(halo * 255));
      const idx = (y * size + x) * 4;
      img.data[idx] = rVal;
      img.data[idx + 1] = gVal;
      img.data[idx + 2] = gVal;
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
  causticMap?: THREE.Texture;
  causticStrength?: number;
  causticTint?: number;
  wetSpec?: number;
}

/**
 * Injects underwater Genshin-style anime cel-shading features into MeshToonMaterial:
 * - Deep underwater cerulean-indigo shadow shift (REF5/REF6 volume)
 * - Soft directional wet specular sheen & luminous aqua Fresnel rim light
 * - Subtle hand-painted brushstroke micro-variation
 * - Organic flowing domain-warped underwater caustics on upward-facing surfaces
 * - 3-layer underwater cyan-blue scattering & distance fog attenuation
 * - Gentle underwater current sway for seagrass/kelp
 */
export function stylizeGenshinToon(
  mat: THREE.MeshToonMaterial,
  shared: GenshinSharedUniforms,
  opts: GenshinStylizeOptions = {},
): THREE.MeshToonMaterial {
  const rimCol = new THREE.Color(opts.rimColor ?? 0x8ef0ff);
  const rimStr = opts.rimStrength ?? 0.26;
  const coolStr = opts.coolShadowStrength ?? 0.48;
  const specStr = opts.specStrength ?? 0.12;
  const grainStr = opts.painterlyGrain ?? 0.036;
  const fogScale = opts.fogScale ?? 1.0;
  const sway = opts.sway ?? 0;
  const hasCaustics = Boolean(opts.causticMap);
  const causticStr = opts.causticStrength ?? 0;
  const causticTint = new THREE.Color(opts.causticTint ?? 0xa8f4ff);
  const wetSpec = opts.wetSpec ?? 0;

  const uCausticStrength = { value: causticStr };
  const uCausticMap = { value: opts.causticMap ?? null };
  if (hasCaustics) {
    mat.userData.caustics = true;
    mat.userData.uCausticMap = opts.causticMap;
    mat.userData.uCausticStrength = uCausticStrength;
  }

  mat.customProgramCacheKey = () => `os-uw-toon-v8-${hasCaustics ? 'caustic' : 'base'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDirWorld = shared.uSunDirWorld;
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    bindUnderwaterHeightFogUniforms(shader.uniforms, shared);
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStr };
    shader.uniforms.uCoolShadowStr = { value: coolStr };
    shader.uniforms.uSpecStrength = { value: specStr };
    shader.uniforms.uGrainStrength = { value: grainStr };
    shader.uniforms.uFogScale = { value: fogScale };
    shader.uniforms.uSway = { value: sway };
    shader.uniforms.uWetSpec = { value: wetSpec };
    if (hasCaustics) {
      shader.uniforms.uCausticMap = uCausticMap;
      shader.uniforms.uCausticStrength = uCausticStrength;
      shader.uniforms.uCausticTint = { value: causticTint };
    }

    shader.vertexShader =
      `uniform float uTime;
       uniform float uSway;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;\n` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if (uSway > 0.0001) {
            float hFactor = clamp(position.y * 0.78, 0.0, 1.8);
            float phase = position.x * 0.75 + position.z * 0.95;
            #ifdef USE_INSTANCING
              phase += instanceMatrix[3].x * 0.45 + instanceMatrix[3].z * 0.55;
            #endif
            transformed.x += (sin(uTime * 1.15 + phase) + 0.4 * sin(uTime * 0.68 + phase * 1.6)) * uSway * hFactor;
            transformed.z += (cos(uTime * 0.92 + phase * 1.2) + 0.35 * cos(uTime * 0.55 + phase * 0.8)) * uSway * 0.78 * hFactor;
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
          vec3 sDirC = normalize(uSunDirWorld);
          float waterDepth = max(0.6, uWaterSurfaceY - vOsWorldPos.y);
          // Physical Beer-Lambert depth attenuation: shallower crests focus crisper caustics, deeper troughs soften
          float depthAtten = clamp(exp(-max(0.0, waterDepth - 7.5) * 0.068), 0.34, 1.32);
          float shallowFocus = clamp(1.0 - (waterDepth - 6.0) / 14.0, 0.0, 1.0);
          vec2 projXZ = vOsWorldPos.xz - (sDirC.xz / max(sDirC.y, 0.35)) * vOsWorldPos.y;
          vec2 warp = vec2(
            sin(projXZ.y * 0.45 + uTime * 0.65) * 0.04,
            cos(projXZ.x * 0.42 - uTime * 0.52) * 0.04
          );
          vec2 cUv1 = projXZ * 0.16 + warp + vec2(uTime * 0.024, uTime * 0.015);
          vec2 cUv2 = projXZ * 0.21 - warp * 0.85 - vec2(uTime * 0.018, -uTime * 0.020) + vec2(0.37, 0.61);
          vec2 s1 = texture2D(uCausticMap, cUv1).rg;
          vec2 s2 = texture2D(uCausticMap, cUv2).rg;
          float cFil = smoothstep(0.16, 0.88, max(s1.r, s2.r * 0.85));
          float cGlow = (s1.g * s2.g) * 0.65;
          float cTotal = cFil * mix(0.62, 0.92, shallowFocus) + cGlow * mix(0.52, 0.34, shallowFocus);
          float upFacing = smoothstep(0.24, 0.78, osN.y);
          float distFade = 1.0 - smoothstep(14.0, 34.0, length(cameraPosition - vOsWorldPos));
          vec3 depthCausticTint = mix(uCausticTint * vec3(0.84, 0.96, 1.08), uCausticTint, shallowFocus);
          gl_FragColor.rgb += depthCausticTint * cTotal * uCausticStrength * depthAtten * upFacing * (0.28 + 0.72 * distFade) * (0.45 + 0.55 * sunLit);
        }`
      : '';

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform float uWaterSurfaceY;
       ${UNDERWATER_HEIGHT_FOG_UNIFORM_DECL}
       uniform vec3 uRimColor;
       uniform float uRimStrength;
       uniform float uCoolShadowStr;
       uniform float uSpecStrength;
       uniform float uGrainStrength;
       uniform float uFogScale;
       uniform float uWetSpec;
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
         float osNdl = dot(osN, normalize(uSunDirWorld));
         float sunLit = smoothstep(-0.12, 0.36, osNdl);
         float shadowMask = 1.0 - sunLit;

         // Deep underwater ocean-indigo shadow shift (REF5/REF6 3D depth)
         vec3 coolShadowTint = gl_FragColor.rgb * vec3(0.58, 0.76, 1.12) + vec3(0.012, 0.036, 0.105);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * uCoolShadowStr);

         // Subtle painterly brushstroke grain
         float brush = (osHash21(floor(vOsWorldPos.xz * 7.5 + vOsWorldPos.y * 4.0)) - 0.5) * 2.0;
         gl_FragColor.rgb *= (1.0 + brush * uGrainStrength);

         // Soft stylized underwater wet specular highlight
         vec3 osHalf = normalize(normalize(uSunDirWorld) + osViewDirW);
         float osSpec = smoothstep(0.64, 0.90, pow(max(dot(osN, osHalf), 0.0), 14.0)) * uSpecStrength * sunLit;
         gl_FragColor.rgb += vec3(0.84, 0.97, 1.0) * osSpec;

         if (uWetSpec > 0.001) {
           float wetFres = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.0);
           float rippleGlint = 0.75 + 0.25 * sin(vOsWorldPos.x * 0.9 + vOsWorldPos.z * 0.7 + uTime * 1.2);
           gl_FragColor.rgb += vec3(0.95, 0.92, 0.80) * wetFres * uWetSpec * rippleGlint * smoothstep(0.4, 0.9, osN.y);
         }

         // Directional aqua Fresnel rim light (crisp backlit underwater edge)
         float osNdv = clamp(dot(osN, osViewDirW), 0.0, 1.0);
         float osRim = smoothstep(0.54, 0.94, 1.0 - osNdv) * (0.38 + 0.62 * sunLit) * uRimStrength;
         gl_FragColor.rgb += uRimColor * osRim;

         ${causticCode}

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

  const uCausticStrength = { value: 0.34 };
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

  mat.customProgramCacheKey = () => 'os-seabed-4layer-terrain-v3';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDirWorld = shared.uSunDirWorld;
    shader.uniforms.uWaterSurfaceY = shared.uWaterSurfaceY;
    bindUnderwaterHeightFogUniforms(shader.uniforms, shared);
    shader.uniforms.uCausticMap = uCausticMap;
    shader.uniforms.uCausticStrength = uCausticStrength;
    shader.uniforms.uSandDiff = uSandDiff;
    shader.uniforms.uSandNor = uSandNor;
    shader.uniforms.uWetDiff = uWetDiff;
    shader.uniforms.uWetNor = uWetNor;
    shader.uniforms.uStoneDiff = uStoneDiff;
    shader.uniforms.uStoneNor = uStoneNor;
    shader.uniforms.uRockDiff = uRockDiff;
    shader.uniforms.uRockNor = uRockNor;

    shader.vertexShader =
      `attribute vec4 aMatWeights;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec4 vMatWeights;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 osWp = modelMatrix * vec4(transformed, 1.0);
         vOsWorldPos = osWp.xyz;
         vOsWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
         vMatWeights = aMatWeights;`,
      );

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSunDirWorld;
       uniform float uWaterSurfaceY;
       ${UNDERWATER_HEIGHT_FOG_UNIFORM_DECL}
       uniform sampler2D uCausticMap;
       uniform float uCausticStrength;
       uniform sampler2D uSandDiff;
       uniform sampler2D uSandNor;
       uniform sampler2D uWetDiff;
       uniform sampler2D uWetNor;
       uniform sampler2D uStoneDiff;
       uniform sampler2D uStoneNor;
       uniform sampler2D uRockDiff;
       uniform sampler2D uRockNor;
       varying vec3 vOsWorldPos;
       varying vec3 vOsWorldNormal;
       varying vec4 vMatWeights;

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

           // Macro sunlight-dapple & wet-trough variation (eliminates flat floor look completely!)
           float dapple = smoothstep(0.26, 0.78, macroA * 0.66 + macroB * 0.34);
           blendedAlbedo *= mix(0.84, 1.12, dapple);

           // Subtle sand-ripple micro ridges along underwater current
           float rippleWave = sin(vOsWorldPos.x * 1.45 + vOsWorldPos.z * 0.85 + macroB * 3.8);
           float sandPresence = clamp(w.x + w.y, 0.0, 1.0);
           blendedAlbedo *= 1.0 + rippleWave * 0.036 * sandPresence;

           diffuseColor.rgb *= blendedAlbedo;`,
        )
        .replace(
          '#include <dithering_fragment>',
          `// ── Blended CC0 Detail Normal Perturbation + Wet-Edge Highlights + Flowing Caustics ──
           vec4 wN = max(vMatWeights, vec4(0.0));
           wN /= max(dot(wN, vec4(1.0)), 0.0001);

           vec2 dRot = mat2(0.798, -0.602, 0.602, 0.798) * vOsWorldPos.xz;
           vec3 nSand  = sampleDetailNormal(uSandNor,  vOsWorldPos.xz * 0.22, dRot * 0.72, 0.42);
           vec3 nWet   = sampleDetailNormal(uWetNor,   vOsWorldPos.xz * 0.24, dRot * 0.78, 0.48);
           vec3 nStone = sampleDetailNormal(uStoneNor, vOsWorldPos.xz * 0.18, dRot * 0.62, 0.56);
           vec3 nRock  = sampleDetailNormal(uRockNor,  vOsWorldPos.xz * 0.16, dRot * 0.58, 0.64);
           vec3 tNor = normalize(nSand * wN.x + nWet * wN.y + nStone * wN.z + nRock * wN.w);

           // Convert tangent-space detail normal into world-space perturbation around geometric seabed normal
           vec3 geomN = normalize(vOsWorldNormal);
           vec3 osN = normalize(vec3(geomN.x + tNor.x * 0.42, geomN.y, geomN.z + tNor.y * 0.42));
           vec3 osViewDirW = normalize(cameraPosition - vOsWorldPos);
           vec3 sunDir = normalize(uSunDirWorld);

           // Subtle detail-normal shading modulation (gives sand grain, pebbles & strata crisp 3D relief!)
           float detailNdl = dot(osN, sunDir);
           float geomNdl = dot(geomN, sunDir);
           float reliefBoost = clamp((detailNdl - geomNdl) * 1.45, -0.14, 0.18);
           gl_FragColor.rgb *= (1.0 + reliefBoost);

           float sunLit = smoothstep(-0.08, 0.40, detailNdl);
           float shadowMask = 1.0 - sunLit;

           // Cool underwater indigo-blue shadow shift (gentle on warm sunlit sand, deeper on rock!)
           vec3 coolShadowTint = gl_FragColor.rgb * vec3(0.66, 0.78, 1.08) + vec3(0.010, 0.024, 0.068);
           float shadowShiftStr = mix(0.26, 0.46, clamp(wN.w + wN.z * 0.4, 0.0, 1.0));
           gl_FragColor.rgb = mix(gl_FragColor.rgb, coolShadowTint, shadowMask * shadowShiftStr);

           // Wet-sand & wet-edge transition mask (strong in wet swales & moist border between sand and rocks!)
           float wetEdgeMask = clamp(wN.y * 1.15 + (wN.x + wN.y) * (wN.z + wN.w) * 1.95, 0.0, 1.0);
           // Slight wet-edge darkening right at moist stone/sand seam for authentic submerged wet sand
           float moistSeam = clamp((wN.x + wN.y) * (wN.z + wN.w) * 2.4, 0.0, 0.42);
           gl_FragColor.rgb *= mix(1.0, 0.86, moistSeam);

           // Animated flowing organic underwater caustics with physical water-depth attenuation & dispersion!
           // Projected along sunDir onto seabed relief; shallower shelves focus crisp bright filaments,
           // while deeper seabed troughs attenuate (Beer-Lambert) and shift slightly cooler/softer.
           float waterDepth = max(0.8, uWaterSurfaceY - vOsWorldPos.y);
           float depthFocus = clamp(1.0 - (waterDepth - 11.0) / 8.5, 0.0, 1.0);
           float depthAtten = clamp(exp(-max(0.0, waterDepth - 12.0) * 0.075), 0.56, 1.38);
           vec2 cProjXZ = vOsWorldPos.xz - (sunDir.xz / max(sunDir.y, 0.35)) * vOsWorldPos.y;
           vec2 cWarp = vec2(
             sin(cProjXZ.y * 0.36 + uTime * 0.58) * 0.045 + cos(cProjXZ.x * 0.24 - uTime * 0.42) * 0.025,
             cos(cProjXZ.x * 0.34 - uTime * 0.51) * 0.045 + sin(cProjXZ.y * 0.27 + uTime * 0.39) * 0.025
           );
           vec2 cUv1 = cProjXZ * 0.145 + cWarp + vec2(uTime * 0.022, uTime * 0.014);
           vec2 cUv2 = cProjXZ * 0.195 - cWarp * 0.8 + vec2(-uTime * 0.016, uTime * 0.019) + vec2(0.41, 0.73);
           vec2 cs1 = texture2D(uCausticMap, cUv1).rg;
           vec2 cs2 = texture2D(uCausticMap, cUv2).rg;

           // Shimmering refracted filaments + soft luminous water-light pools modulated by depth focus
           float cFilament = smoothstep(0.15, 0.84, max(cs1.r, cs2.r * 0.86));
           float cInterfere = smoothstep(0.18, 0.90, cs1.r * cs2.r * 2.6);
           float cSoftPool = (cs1.g * 0.55 + cs2.g * 0.45) * mix(0.40, 0.26, depthFocus);
           float cPattern = cFilament * mix(0.58, 0.84, depthFocus) + cInterfere * mix(0.42, 0.64, depthFocus) + cSoftPool;

           float upFacing = smoothstep(0.22, 0.80, geomN.y);
           float camDist = length(cameraPosition - vOsWorldPos);
           float distFade = 1.0 - smoothstep(13.0, 34.0, camDist);
           // Shallow sunlit sand: warm golden-cream caustics; deeper troughs & rocks shift toward aqua-cyan
           vec3 sandCausticTint = mix(vec3(0.84, 0.88, 0.68), vec3(1.0, 0.83, 0.49), 0.55 + 0.45 * depthFocus);
           vec3 rockCausticTint = vec3(0.42, 0.88, 1.0);
           vec3 causticCol = mix(sandCausticTint, rockCausticTint, clamp(wN.w * 1.15 + wN.z * 0.35, 0.0, 1.0));
           float wetCausticBoost = (0.82 + 0.44 * wetEdgeMask) * depthAtten;
           gl_FragColor.rgb += causticCol * cPattern * uCausticStrength * wetCausticBoost * upFacing * (0.24 + 0.76 * distFade) * (0.48 + 0.52 * sunLit);

           // Wet-sand & wet-edge specular highlights (warm-golden sand wet glint + aqua rock sheen!)
           vec3 osHalf = normalize(sunDir + osViewDirW);
           float specPow = mix(16.0, 38.0, wetEdgeMask);
           float microSpec = pow(max(dot(osN, osHalf), 0.0), specPow);
           float wetSpecHighlight = smoothstep(0.24, 0.88, microSpec) * (0.11 + 0.24 * wetEdgeMask) * sunLit;
           float wetFresnel = pow(1.0 - clamp(dot(osN, osViewDirW), 0.0, 1.0), 3.4) * (0.06 + 0.12 * wetEdgeMask);
           float glintMod = 0.72 + 0.28 * sin(vOsWorldPos.x * 1.1 + vOsWorldPos.z * 0.9 + uTime * 1.4);
           vec3 wetSpecCol = mix(vec3(0.98, 0.84, 0.58), vec3(0.52, 0.90, 1.0), clamp(wN.w + wN.z * 0.35, 0.0, 1.0));
           gl_FragColor.rgb += wetSpecCol * (wetSpecHighlight + wetFresnel * glintMod * upFacing) * (0.35 + 0.65 * distFade);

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
 * Physically inspired underwater optics (adapted multi-frequency wave normals from web3A/pondWater.ts):
 * - 4-frequency directional wave superposition (ocean swell + cross-chop + mid ripple + capillary sparkle)
 * - Snell's window transmission cone (critical angle ~48.6°, IOR 1.333) with refracted skylight & chromatic rim
 * - Total Internal Reflection (TIR) outside Snell's window reflecting deep sapphire-teal reef bounce
 * - Strictly NO sky, NO clouds, NO sun disc, NO terrestrial horizon.
 */
function createWaterSurfaceDomeShader(timeUniform: { value: number }): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: timeUniform,
      uSunDirWorld: { value: new THREE.Vector3(-5.0, 29.0, 11.0).normalize() },
      uWaterIor: { value: 1.333 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDirWorld;
      uniform float uWaterIor;
      varying vec3 vWorldDir;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = p * 2.04 + vec2(1.7, -1.3);
          a *= 0.5;
        }
        return v;
      }

      // 4-frequency directional wave normal superposition (adapted from web3A/pondWater.ts)
      // Returns vec4(normalX, normalY, normalZ, waveHeight) for the water underside (pointing downward -Y)
      vec4 evalUnderwaterSurfaceWaves(vec2 p, float t) {
        // Wave 1: Primary ocean swell
        float ph1 = dot(p, vec2(1.38, 2.45)) + t * 0.88 + sin(p.y * 0.45) * 0.65;
        float w1 = sin(ph1);
        vec2 g1 = cos(ph1) * vec2(1.38, 2.45) * 0.085;

        // Wave 2: Cross-chop wave
        float ph2 = dot(p, vec2(-2.15, 3.30)) - t * 1.12;
        float w2 = cos(ph2);
        vec2 g2 = -sin(ph2) * vec2(-2.15, 3.30) * 0.052;

        // Wave 3: Mid-frequency refracting ripple
        float ph3 = dot(p, vec2(4.85, -3.10)) + t * 1.38;
        float w3 = sin(ph3);
        vec2 g3 = cos(ph3) * vec2(4.85, -3.10) * 0.026;

        // Wave 4: High-frequency capillary shimmer + organic FBM modulation
        float nOrg = fbm(p * vec2(1.5, 2.8) + vec2(t * 0.14, -t * 0.11));
        float ph4 = dot(p, vec2(-7.6, -5.8)) - t * 1.85 + nOrg * 3.2;
        float w4 = cos(ph4);
        vec2 g4 = -sin(ph4) * vec2(-7.6, -5.8) * 0.012;

        vec2 grad = g1 + g2 + g3 + g4;
        // Underside normal points predominantly -Y (into water column) with wave tilt
        vec3 n = normalize(vec3(grad.x, -1.0, grad.y));
        float h = (w1 * 0.42 + w2 * 0.28 + w3 * 0.18 + w4 * 0.12) * 0.5 + 0.5;
        return vec4(n, mix(h, nOrg, 0.42));
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Deep underwater column gradient (lower seabed depth -> mid pelagic -> upper turquoise water)
        vec3 abyssCol     = vec3(0.006, 0.14, 0.46);
        vec3 midWaterCol  = vec3(0.008, 0.32, 0.76);
        vec3 upperWater   = vec3(0.010, 0.48, 0.86);
        vec3 surfaceAqua  = vec3(0.018, 0.58, 0.94);

        vec3 col = mix(abyssCol, midWaterCol, smoothstep(0.0, 0.12, h));
        col = mix(col, upperWater, smoothstep(0.09, 0.26, h));
        col = mix(col, surfaceAqua, smoothstep(0.24, 0.62, h));

        // Perspective-projected underside water ceiling coordinates
        float surfaceMask = smoothstep(0.14, 0.27, h);
        vec2 surfUv = d.xz / max(d.y + 0.04, 0.11);

        // Evaluate 4-octave directional wave normals & organic wave field
        vec4 waveEval = evalUnderwaterSurfaceWaves(surfUv * 1.15, uTime);
        vec3 surfNormal = waveEval.xyz;
        float waveHeight = waveEval.w;

        // Secondary fine FBM cellular caustic pattern across the water skin
        vec2 wFineUv = surfUv * vec2(2.6, 5.4) + surfNormal.xz * 0.75 + vec2(-uTime * 0.09, uTime * 0.14);
        float nFine = fbm(wFineUv);
        float crispRipple = pow(max(0.0, 1.0 - abs(nFine - 0.50) * 4.8), 2.4);

        // ── Physical Snell's Window & Total Internal Reflection (TIR) ──
        // Critical angle for water->air (n = 1.333): sin(theta_c) = 1/1.333 = 0.750, cos(theta_c) = 0.661.
        // Evaluate Fresnel & refraction on the wave-perturbed underside normal so the Snell edge ripples organically.
        vec3 viewInc = d;
        vec3 effectiveAxis = normalize(vec3(-0.14, 0.86, -0.49));
        vec3 tiltedNormal = normalize(mix(-effectiveAxis, surfNormal, 0.55));
        float cosThetaI = clamp(dot(viewInc, -tiltedNormal), 0.0, 1.0);
        float sin2ThetaT = (uWaterIor * uWaterIor) * max(0.0, 1.0 - cosThetaI * cosThetaI);

        // Snell's window transmission mask (1 inside refracted cone, 0 in Total Internal Reflection zone)
        float snellWindow = 1.0 - smoothstep(0.74, 1.04, sin2ThetaT);
        // Sparkling critical-angle caustic ring right along the Snell's window boundary
        float snellRim = exp(-pow((sin2ThetaT - 0.90) / 0.14, 2.0)) * (0.55 + 0.45 * crispRipple);

        // Schlick Fresnel reflection coefficient for underside water-air interface (r0 ~ 0.02, spikes to 1.0 at TIR)
        float fresnel = mix(0.02 + 0.98 * pow(1.0 - cosThetaI, 4.0), 1.0, 1.0 - snellWindow);

        // 1) Refracted overhead transmission (inside Snell's window)
        vec3 refractedDir = refract(viewInc, tiltedNormal, uWaterIor);
        float refrSun = pow(max(dot(normalize(refractedDir + vec3(0.0, 0.35, 0.0)), normalize(vec3(-0.22, 0.88, -0.42))), 0.0), 4.0);
        vec3 refractedAqua = mix(vec3(0.022, 0.56, 0.90), vec3(0.14, 0.84, 0.99), clamp(0.35 + waveHeight * 0.45 + refrSun * 0.38, 0.0, 1.0));
        refractedAqua += vec3(0.08, 0.22, 0.28) * crispRipple * (0.45 + 0.55 * snellWindow);

        // 2) Total Internal Reflection (outside Snell's window): reflects underwater reef & deep sea bounce
        vec3 reflDir = reflect(viewInc, surfNormal);
        float reflBounce = smoothstep(-0.35, 0.45, reflDir.y);
        vec3 tirDeep = vec3(0.004, 0.16, 0.58);
        vec3 tirMid  = vec3(0.012, 0.44, 0.84);
        vec3 tirCol  = mix(tirDeep, tirMid, clamp(waveHeight * 0.74 + reflBounce * 0.26, 0.0, 1.0));
        float waveGlint = pow(max(0.0, dot(normalize(-surfNormal), normalize(vec3(-0.18, 0.78, -0.60)))), 7.0);
        tirCol += vec3(0.04, 0.42, 0.58) * (crispRipple * 0.58 + waveGlint * 0.42);

        // Combine physical transmission + TIR reflection via Fresnel
        vec3 surfCol = mix(refractedAqua, tirCol, clamp(fresnel * 0.88, 0.0, 0.94));
        surfCol += vec3(0.08, 0.52, 0.72) * snellRim * 0.44;

        col = mix(col, surfCol, surfaceMask * 0.95);

        // Focused overhead Snell skylight core (red-channel restrained to prevent ACES white blowout!)
        vec3 snellDir = normalize(vec3(-0.16, 0.44, -0.88));
        float snellDot = max(dot(d, snellDir), 0.0);
        float snellCore = pow(snellDot, 22.0) * smoothstep(0.22, 0.38, h);
        float snellHalo = pow(snellDot, 4.8);
        col += vec3(0.008, 0.19, 0.38) * snellHalo * 0.20;
        col += vec3(0.09, 0.58, 0.86) * snellCore * (0.44 + 0.26 * crispRipple);

        // Subtle underwater refracted shaft modulation descending from the Snell window
        float az = atan(d.x, -d.z);
        float rayTilt = az + h * 0.45;
        float r1 = pow(sin(rayTilt * 16.0 + uTime * 0.2) * 0.5 + 0.5, 2.8);
        float r2 = pow(sin(rayTilt * 27.0 - uTime * 0.14 + 1.1) * 0.5 + 0.5, 2.8);
        float shafts = clamp(r1 * 0.65 + r2 * 0.55, 0.0, 1.0);
        float shaftBand = smoothstep(0.02, 0.14, h) * (1.0 - smoothstep(0.28, 0.46, h));
        float shaftFocus = smoothstep(0.16, 0.82, snellHalo);
        col += vec3(0.08, 0.62, 0.90) * shafts * shaftBand * shaftFocus * 0.42;

        // Clamp red channel ceiling so ACES + Bloom never bleach water-surface saturation (Failure F2 guard)
        col = min(col, vec3(0.34, 0.88, 1.00));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  mat.userData.waterPhysics = {
    snellWindow: true,
    totalInternalReflection: true,
    multiFreqRipples: true,
    waveOctaves: 4,
    ior: 1.333,
  };
  return mat;
}

/** Luminous underwater volumetric god-ray light shafts penetrating down from the water surface (REF5/REF6). */
function createGodRayMaterial(timeUniform: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: timeUniform,
      uColor: { value: new THREE.Color(0x2ce0ff) },
      uOpacity: { value: 0.19 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float edgeX = sin(vUv.x * 3.14159265);
        edgeX = pow(max(edgeX, 0.0), 2.5);

        float strand1 = 0.52 + 0.48 * sin(vUv.x * 15.7 + uTime * 0.55);
        float strand2 = 0.62 + 0.38 * sin(vUv.x * 27.0 - uTime * 0.38 + 1.2);
        float strands = mix(0.55, 1.15, strand1 * strand2);

        float fadeY = smoothstep(0.18, 0.58, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float topBoost = mix(0.45, 1.15, vUv.y);
        float alpha = edgeX * fadeY * strands * topBoost * uOpacity;
        vec3 col = mix(uColor, vec3(0.68, 0.96, 1.0), vUv.y * 0.35);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** Translucent stylized Fresnel underwater bubble shader (REF5/REF6 rising bubble streams). */
function createBubbleMaterial(timeUniform: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: timeUniform,
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vec3 wn = normal;
        #ifdef USE_INSTANCING
          wn = mat3(instanceMatrix) * wn;
        #endif
        vNormalW = normalize(mat3(modelMatrix) * wn);
        vViewDirW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        float ndv = clamp(dot(normalize(vNormalW), normalize(vViewDirW)), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.0);
        float spec = pow(max(dot(normalize(vNormalW), normalize(vec3(-0.3, 0.85, 0.4))), 0.0), 10.0);
        vec3 col = mix(vec3(0.45, 0.90, 1.0), vec3(0.95, 1.0, 1.0), rim * 0.65 + spec * 0.85);
        float alpha = clamp(0.16 + rim * 0.68 + spec * 0.55, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

let cached: OceanStarMaterials | null = null;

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
    wetDiff: makeSolidFallbackTex(188, 166, 128, true),
    wetNor: makeSolidFallbackTex(128, 128, 255, false),
    stoneDiff: makeSolidFallbackTex(186, 178, 138, true),
    stoneNor: makeSolidFallbackTex(128, 128, 255, false),
    rockDiff: makeSolidFallbackTex(104, 128, 168, true),
    rockNor: makeSolidFallbackTex(128, 128, 255, false),
    loaded: false,
  };

  const fogUniforms = createUnderwaterHeightFogUniforms();
  const shared: GenshinSharedUniforms = {
    uTime: timeUniform,
    uSunDirWorld: { value: new THREE.Vector3(-5.0, 29.0, 11.0).normalize() },
    uWaterSurfaceY: { value: 16.5 },
    uCausticMap: { value: causticMap },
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
      loadTex('coral_ground_02_diff.webp', true),
      loadTex('coral_ground_02_nor.webp', false),
      loadTex('mossy_sandstone_diff.webp', true),
      loadTex('mossy_sandstone_nor.webp', false),
      loadTex('coast_land_rocks_01_diff.webp', true),
      loadTex('coast_land_rocks_01_nor.webp', false),
    ])
      .then(([sD, sN, wD, wN, stD, stN, rD, rN]) => {
        terrainTextures.sandDiff = sD;
        terrainTextures.sandNor = sN;
        terrainTextures.wetDiff = wD;
        terrainTextures.wetNor = wN;
        terrainTextures.stoneDiff = stD;
        terrainTextures.stoneNor = stN;
        terrainTextures.rockDiff = rD;
        terrainTextures.rockNor = rN;
        terrainTextures.loaded = true;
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
    boulderGrey: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xa4a2ba,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0xa2dcff,
        rimStrength: 0.16,
        coolShadowStrength: 0.34,
        specStrength: 0.08,
        painterlyGrain: 0.036,
        causticMap,
        causticStrength: 0.10,
        causticTint: 0x9ceeff,
      },
    ),
    pebble: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x9c98b0,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0xa6e4ff,
        rimStrength: 0.14,
        coolShadowStrength: 0.36,
        specStrength: 0.12,
        painterlyGrain: 0.028,
        causticMap,
        causticStrength: 0.09,
        causticTint: 0xffeec0,
      },
    ),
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
        rimStrength: 0.22,
        coolShadowStrength: 0.34,
        specStrength: 0.07,
        painterlyGrain: 0.02,
        sway: 0.085,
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
        rimStrength: 0.22,
        coolShadowStrength: 0.38,
        specStrength: 0.07,
        painterlyGrain: 0.018,
        sway: 0.14,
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
      },
    ),
    ridgeNear: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x62c6ff,
        rimStrength: 0.24,
        coolShadowStrength: 0.66,
        specStrength: 0.06,
        painterlyGrain: 0.028,
        fogScale: 0.52,
      },
    ),
    ridgeMid: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x72d4ff,
        rimStrength: 0.22,
        coolShadowStrength: 0.56,
        specStrength: 0.04,
        painterlyGrain: 0.02,
        fogScale: 0.78,
      },
    ),
    ridgeFar: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        gradientMap: grad,
        vertexColors: true,
      }),
      shared,
      {
        rimColor: 0x82e0ff,
        rimStrength: 0.14,
        coolShadowStrength: 0.42,
        specStrength: 0.0,
        painterlyGrain: 0.0,
        fogScale: 1.05,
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
        rimStrength: 0.08,
        coolShadowStrength: 0.30,
        specStrength: 0.0,
        painterlyGrain: 0.0,
        fogScale: 1.32,
      },
    ),
    caveApron: stylizeGenshinToon(
      new THREE.MeshToonMaterial({
        color: 0x8ca8cf,
        gradientMap: grad,
      }),
      shared,
      {
        rimColor: 0xa4f0ff,
        rimStrength: 0.24,
        coolShadowStrength: 0.5,
        specStrength: 0.08,
        painterlyGrain: 0.032,
        causticMap,
        causticStrength: 0.14,
        causticTint: 0x8ef0ff,
      },
    ),
    contactShadow: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    godRay: createGodRayMaterial(timeUniform),
    waterSurfaceDome: createWaterSurfaceDomeShader(timeUniform),
    bubble: createBubbleMaterial(timeUniform),
    fishSilhouette: new THREE.MeshBasicMaterial({
      color: 0x0c3474,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    timeUniform,
  };

  return cached;
}
