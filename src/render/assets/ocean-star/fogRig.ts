// Underwater Seabed Height Fog Rig for Ocean Star · Coral Shoal (海洋星 · 海底珊瑚浅滩).
// Adapted from internal reference `web3A/fogRig.ts` (`patchNearClearFogChunk`, A24):
//   1. Patches Three.js global `ShaderChunk.fog_*` once so built-in FogExp2 materials obey
//      near-clear onset (foreground crisp, zero muddy wash) + seabed height density (denser
//      near the benthic floor y < 3.5m, clearer in the upper water column toward the Snell window).
//   2. Exposes unified GLSL uniforms & scattering snippet for custom Genshin toon, 4-layer terrain,
//      and calibrated GLB shaders so the entire scene shares one coherent underwater height-fog model.
import * as THREE from 'three';
import { OCEAN_STAR_COLOR_SPEC } from '../../../game/ocean-star.ts';

export interface UnderwaterHeightFogUniforms {
  uFogMidColor: { value: THREE.Color };
  uFogFarColor: { value: THREE.Color };
  uFogNearStart: { value: number };
  uFogMidEnd: { value: number };
  uFogFarEnd: { value: number };
  uHeightFogColor: { value: THREE.Color };
  uHeightFogBaseY: { value: number };
  uHeightFogTopY: { value: number };
  uHeightFogMaxDensity: { value: number };
  uHeightFogNearClear: { value: number };
}

export interface HeightFogConfigSnapshot {
  enabled: boolean;
  chunkPatched: boolean;
  nearClearDist: number;
  baseY: number;
  topY: number;
  seabedDensity: number;
  upperDensity: number;
  distanceDesatStepM: number;
  distanceDesatRate: number;
}

let underwaterFogChunkPatched = false;

export const HEIGHT_FOG_DEFAULTS = {
  nearClearDist: 18.5,
  baseY: -0.4,
  topY: 5.8,
  seabedDensity: 0.36,
  upperDensity: 0.06,
  // A38 ② + A40: luminous low-saturation misty cerulean-slate fog lifts background value tier above midground
  // while guaranteeing monotonic distance desaturation (far sat 0.177 < mid sat 0.235)
  fogMidColor: 0x7c8fa2,
  fogFarColor: 0x82909e,
  heightFogColor: 0x7e8fa0,
  fogNearStart: 18.0,
  fogMidEnd: 48.0,
  fogFarEnd: 118.0,
  distanceDesatStepM: OCEAN_STAR_COLOR_SPEC.distanceDesat.stepMeters,
  distanceDesatRate: OCEAN_STAR_COLOR_SPEC.distanceDesat.ratePerStep,
} as const;

/**
 * Shared GLSL hue- & luminance-preserving sRGB HSV saturation clamp (A40).
 * Operates on linear RGB inputs and guarantees post-gamma sRGB saturation <= maxSat.
 */
export const OS_SAT_CLAMP_GLSL = /* glsl */ `
vec3 osClampSrgbSaturation(vec3 rgbLin, float maxSat) {
  vec3 c = pow(max(rgbLin, vec3(0.0)), vec3(1.0 / 2.2));
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float delta = mx - mn;
  if (mx > 1e-5 && delta > mx * maxSat) {
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float denom = max(delta - maxSat * (mx - luma), 1e-5);
    float k = clamp((maxSat * luma) / denom, 0.0, 1.0);
    c = mix(vec3(luma), c, k);
  }
  return pow(max(c, vec3(0.0)), vec3(2.2));
}
`;

/**
 * Patches Three.js's global fog_fragment once (adapted from `web3A/fogRig.ts` `patchNearClearFogChunk`)
 * so FogExp2 starts gently after 12.0m (preserving foreground wet-sand & hero contrast) while adding
 * denser underwater benthic silt haze near the seabed floor and clearer visibility higher up.
 */
export function patchUnderwaterHeightFogChunk(): boolean {
  if (underwaterFogChunkPatched) return true;
  const target = 'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );';
  if (THREE.ShaderChunk.fog_fragment.includes(target)) {
    const heightVarying = 'varying float vFogDepth;\n\tvarying float vSeabedFogHeight;';
    THREE.ShaderChunk.fog_pars_vertex = THREE.ShaderChunk.fog_pars_vertex.replace(
      'varying float vFogDepth;',
      heightVarying,
    );
    THREE.ShaderChunk.fog_pars_fragment = THREE.ShaderChunk.fog_pars_fragment.replace(
      'varying float vFogDepth;',
      heightVarying,
    );
    THREE.ShaderChunk.fog_vertex = THREE.ShaderChunk.fog_vertex.replace(
      'vFogDepth = - mvPosition.z;',
      'vFogDepth = - mvPosition.z;\n\tvSeabedFogHeight = cameraPosition.y + dot(mvPosition.xyz, viewMatrix[1].xyz);',
    );
    THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
      target,
      `float osChunkFogDepth = max( 0.0, vFogDepth - 18.5 );
		float osChunkWaterDepth = fogDensity * osChunkFogDepth;
		float osChunkLowSeabed = 1.0 - smoothstep( -0.4, 5.8, mix( cameraPosition.y, vSeabedFogHeight, 0.72 ) );
		float osChunkHeightBoost = mix( 0.68, 1.42, osChunkLowSeabed );
		float osChunkBenthicMist = osChunkLowSeabed * 0.26 * smoothstep( 18.5, 58.0, vFogDepth );
		float osChunkExpFog = 1.0 - exp( - (osChunkWaterDepth * osChunkHeightBoost) * (osChunkWaterDepth * osChunkHeightBoost) );
		float fogFactor = clamp( 1.0 - (1.0 - osChunkBenthicMist) * (1.0 - osChunkExpFog), 0.0, 0.92 );
		// A40 distance desaturation: 8% per 20m toward fog color
		float osChunkDesatAmt = clamp( 1.0 - pow( 0.92, max( 0.0, vFogDepth ) / 20.0 ), 0.0, 0.90 );
		float osChunkPreLuma = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, mix( vec3( osChunkPreLuma ), fogColor, 0.42 ), osChunkDesatAmt );`,
    );
    underwaterFogChunkPatched = true;
  }
  return underwaterFogChunkPatched;
}

export function isUnderwaterFogChunkPatched(): boolean {
  return underwaterFogChunkPatched;
}

export function createUnderwaterHeightFogUniforms(): UnderwaterHeightFogUniforms {
  return {
    uFogMidColor: { value: new THREE.Color(HEIGHT_FOG_DEFAULTS.fogMidColor) },
    uFogFarColor: { value: new THREE.Color(HEIGHT_FOG_DEFAULTS.fogFarColor) },
    uFogNearStart: { value: HEIGHT_FOG_DEFAULTS.fogNearStart },
    uFogMidEnd: { value: HEIGHT_FOG_DEFAULTS.fogMidEnd },
    uFogFarEnd: { value: HEIGHT_FOG_DEFAULTS.fogFarEnd },
    uHeightFogColor: { value: new THREE.Color(HEIGHT_FOG_DEFAULTS.heightFogColor) },
    uHeightFogBaseY: { value: HEIGHT_FOG_DEFAULTS.baseY },
    uHeightFogTopY: { value: HEIGHT_FOG_DEFAULTS.topY },
    uHeightFogMaxDensity: { value: HEIGHT_FOG_DEFAULTS.seabedDensity },
    uHeightFogNearClear: { value: HEIGHT_FOG_DEFAULTS.nearClearDist },
  };
}

export function bindUnderwaterHeightFogUniforms(
  target: Record<string, THREE.IUniform>,
  fog: UnderwaterHeightFogUniforms,
): void {
  target.uFogMidColor = fog.uFogMidColor;
  target.uFogFarColor = fog.uFogFarColor;
  target.uFogNearStart = fog.uFogNearStart;
  target.uFogMidEnd = fog.uFogMidEnd;
  target.uFogFarEnd = fog.uFogFarEnd;
  target.uHeightFogColor = fog.uHeightFogColor;
  target.uHeightFogBaseY = fog.uHeightFogBaseY;
  target.uHeightFogTopY = fog.uHeightFogTopY;
  target.uHeightFogMaxDensity = fog.uHeightFogMaxDensity;
  target.uHeightFogNearClear = fog.uHeightFogNearClear;
}

export const UNDERWATER_HEIGHT_FOG_UNIFORM_DECL = /* glsl */ `
uniform vec3 uFogMidColor;
uniform vec3 uFogFarColor;
uniform float uFogNearStart;
uniform float uFogMidEnd;
uniform float uFogFarEnd;
uniform vec3 uHeightFogColor;
uniform float uHeightFogBaseY;
uniform float uHeightFogTopY;
uniform float uHeightFogMaxDensity;
uniform float uHeightFogNearClear;
`;

/**
 * Computes combined 3-layer distance scattering + benthic height fog (denser near seabed floor,
 * clearer in upper water column, starting only beyond near-clear distance).
 */
export function buildUnderwaterHeightFogGlsl(opts: {
  fogScaleExpr: string;
  midStrength: number;
  midClamp: number;
  farStrength: number;
  farClamp: number;
  heightScale: number;
  nearStartOffset?: number;
}): string {
  const nearOff = opts.nearStartOffset ?? 0;
  const stepM = OCEAN_STAR_COLOR_SPEC.distanceDesat.stepMeters.toFixed(1);
  const keepPerStep = (1.0 - OCEAN_STAR_COLOR_SPEC.distanceDesat.ratePerStep).toFixed(4);
  const maxDesat = OCEAN_STAR_COLOR_SPEC.distanceDesat.maxDesat.toFixed(2);
  return /* glsl */ `{
    float osCamDist = length(cameraPosition - vOsWorldPos);
    float osFogScale = ${opts.fogScaleExpr};
    // A40 distance desaturation: 8% per 20m toward muted fog color, strictly monotonic with distance
    float osDesatAmt = clamp(1.0 - pow(${keepPerStep}, max(0.0, osCamDist) / ${stepM}), 0.0, ${maxDesat});
    float osPreLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 osDistFogCol = mix(uFogMidColor, uFogFarColor, smoothstep(20.0, 95.0, osCamDist));
    float osFogLuma = max(dot(osDistFogCol, vec3(0.2126, 0.7152, 0.0722)), 0.001);
    vec3 osDesatTarget = mix(vec3(osPreLuma), osDistFogCol * clamp(osPreLuma / osFogLuma * 0.45 + 0.55, 0.40, 1.45), 0.38);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, osDesatTarget, osDesatAmt);

    float osNearClear = max(0.0, osCamDist - uHeightFogNearClear);
    // Seabed height factor: 1.0 near seabed floor, smoothly clearing to 0.0 in upper water column
    float osLowSeabed = 1.0 - smoothstep(uHeightFogBaseY, uHeightFogTopY, vOsWorldPos.y);
    float osHeightDist = smoothstep(0.0, 34.0, osNearClear);
    float osHeightFog = osLowSeabed * osHeightDist * uHeightFogMaxDensity * ${opts.heightScale.toFixed(3)} * osFogScale;
    // Mid & far pelagic water-column distance scattering (distant silhouettes approach fog color cleanly)
    float osMidFog = smoothstep(uFogNearStart + ${nearOff.toFixed(1)}, uFogMidEnd, osCamDist) * ${opts.midStrength.toFixed(3)} * osFogScale;
    float osFarFog = smoothstep(uFogMidEnd * 0.62, uFogFarEnd, osCamDist) * ${opts.farStrength.toFixed(3)} * osFogScale;
    // Apply benthic floor mist first, then pelagic distance mist
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, clamp(osHeightFog, 0.0, 0.36));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogMidColor, clamp(osMidFog, 0.0, ${Math.min(0.85, opts.midClamp + 0.06).toFixed(3)}));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogFarColor, clamp(osFarFog, 0.0, ${Math.min(0.92, opts.farClamp + 0.14).toFixed(3)}));
    // Guarantee smooth monotonic desaturation into distant fog mist beyond 20m
    float osFarNeutral = clamp(smoothstep(24.0, 110.0, osCamDist) * 0.24, 0.0, 0.26);
    float osPostLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(osPostLuma), osFarNeutral);
  }`;
}

export function getHeightFogSnapshot(fog: UnderwaterHeightFogUniforms): HeightFogConfigSnapshot {
  return {
    enabled: true,
    chunkPatched: underwaterFogChunkPatched,
    nearClearDist: fog.uHeightFogNearClear.value,
    baseY: fog.uHeightFogBaseY.value,
    topY: fog.uHeightFogTopY.value,
    seabedDensity: fog.uHeightFogMaxDensity.value,
    upperDensity: HEIGHT_FOG_DEFAULTS.upperDensity,
    distanceDesatStepM: HEIGHT_FOG_DEFAULTS.distanceDesatStepM,
    distanceDesatRate: HEIGHT_FOG_DEFAULTS.distanceDesatRate,
  };
}
