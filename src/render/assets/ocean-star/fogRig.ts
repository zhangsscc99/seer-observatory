// Underwater Seabed Height Fog Rig for Ocean Star · Coral Shoal (海洋星 · 海底珊瑚浅滩).
// Adapted from internal reference `web3A/fogRig.ts` (`patchNearClearFogChunk`, A24):
//   1. Patches Three.js global `ShaderChunk.fog_*` once so built-in FogExp2 materials obey
//      near-clear onset (foreground crisp, zero muddy wash) + seabed height density (denser
//      near the benthic floor y < 3.5m, clearer in the upper water column toward the Snell window).
//   2. Exposes unified GLSL uniforms & scattering snippet for custom Genshin toon, 4-layer terrain,
//      and calibrated GLB shaders so the entire scene shares one coherent underwater height-fog model.
import * as THREE from 'three';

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
}

let underwaterFogChunkPatched = false;

export const HEIGHT_FOG_DEFAULTS = {
  nearClearDist: 18.5,
  baseY: -0.4,
  topY: 5.8,
  seabedDensity: 0.36,
  upperDensity: 0.06,
  // A38 ②: brighter luminous cerulean-periwinkle pelagic mist lifts background value tier above midground
  fogMidColor: 0x4298ee,
  fogFarColor: 0x4c94ea,
  heightFogColor: 0x2a76d8,
  fogNearStart: 17.5,
  fogMidEnd: 46.0,
  fogFarEnd: 112.0,
} as const;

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
		float fogFactor = clamp( 1.0 - (1.0 - osChunkBenthicMist) * (1.0 - osChunkExpFog), 0.0, 0.92 );`,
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
  return /* glsl */ `{
    float osCamDist = length(cameraPosition - vOsWorldPos);
    float osFogScale = ${opts.fogScaleExpr};
    float osNearClear = max(0.0, osCamDist - uHeightFogNearClear);
    // Seabed height factor: 1.0 near seabed floor, smoothly clearing to 0.0 in upper water column
    float osLowSeabed = 1.0 - smoothstep(uHeightFogBaseY, uHeightFogTopY, vOsWorldPos.y);
    float osHeightDist = smoothstep(0.0, 34.0, osNearClear);
    float osHeightFog = osLowSeabed * osHeightDist * uHeightFogMaxDensity * ${opts.heightScale.toFixed(3)} * osFogScale;
    // Mid & far pelagic water-column distance scattering
    float osMidFog = smoothstep(uFogNearStart + ${nearOff.toFixed(1)}, uFogMidEnd, osCamDist) * ${opts.midStrength.toFixed(3)} * osFogScale;
    float osFarFog = smoothstep(uFogMidEnd * 0.74, uFogFarEnd, osCamDist) * ${opts.farStrength.toFixed(3)} * osFogScale;
    // Apply benthic floor mist first, then pelagic distance blue-shift
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, clamp(osHeightFog, 0.0, 0.36));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogMidColor, clamp(osMidFog, 0.0, ${opts.midClamp.toFixed(3)}));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogFarColor, clamp(osFarFog, 0.0, ${opts.farClamp.toFixed(3)}));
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
  };
}
