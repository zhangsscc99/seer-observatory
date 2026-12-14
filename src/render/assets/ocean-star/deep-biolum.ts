import * as THREE from 'three';
import { buildDeepBiolumSporeLayout, type DeepBiolumSpore } from '../../../game/space.ts';
import { DEEP_EMISSION_LAYER, type EmissionOcclusion } from '../../deep-water.ts';
import type { QualityTier } from '../../quality.ts';

export const DEEP_BIOLUM_SPORES_NAME = 'deep-biolum-spores';
export const DEEP_BIOLUM_BLOOM_NAME = 'deep-biolum-bloom-source';

export const DEEP_BIOLUM_COUNTS: Record<QualityTier, { main: number; bloom: number }> = {
  low: { main: 64, bloom: 0 },
  medium: { main: 156, bloom: 48 },
  high: { main: 288, bloom: 96 },
};

const PALETTE = {
  mint: new THREE.Color(0x5affd2),
  aqua: new THREE.Color(0x6beeff),
  gold: new THREE.Color(0xffe184),
  orchid: new THREE.Color(0xc89eff),
  rose: new THREE.Color(0xffa8e2),
} as const;

function makeGeometry(seeds: readonly DeepBiolumSpore[]): THREE.BufferGeometry {
  const pos = new Float32Array(seeds.length * 3);
  const col = new Float32Array(seeds.length * 3);
  const anim = new Float32Array(seeds.length * 4); // size, phase, freq, driftAmp
  const rise = new Float32Array(seeds.length);
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    const tint = PALETTE[s.tint];
    pos[i * 3] = s.x;
    pos[i * 3 + 1] = s.y;
    pos[i * 3 + 2] = s.z;
    col[i * 3] = tint.r;
    col[i * 3 + 1] = tint.g;
    col[i * 3 + 2] = tint.b;
    anim[i * 4] = s.size;
    anim[i * 4 + 1] = s.phase;
    anim[i * 4 + 2] = s.freq;
    anim[i * 4 + 3] = s.driftAmp;
    rise[i] = s.riseSpeed;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSporeAnim', new THREE.BufferAttribute(anim, 4));
  geo.setAttribute('aSporeRise', new THREE.BufferAttribute(rise, 1));
  geo.computeBoundingSphere();
  return geo;
}

const SPORE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uSizeScale;
  attribute vec4 aSporeAnim; // x=size, y=phase, z=freq, w=driftAmp
  attribute float aSporeRise;
  varying vec3 vColor;
  varying float vPulse;
  varying float vDistFade;
  varying vec3 vWorldPos;

  void main() {
    float sz = aSporeAnim.x;
    float ph = aSporeAnim.y;
    float hz = aSporeAnim.z;
    float amp = aSporeAnim.w;

    // Gentle helical buoyant drift wrapped smoothly over a 3.6m vertical loop.
    float cycle = fract(uTime * aSporeRise * 0.085 + ph * 0.15915);
    float loopFade = smoothstep(0.0, 0.16, cycle) * (1.0 - smoothstep(0.78, 1.0, cycle));
    vec3 p = position;
    p.y += (cycle - 0.35) * 3.4;
    p.x += sin(uTime * 0.55 + ph + cycle * 4.5) * amp;
    p.z += cos(uTime * 0.48 + ph * 1.37 - cycle * 3.8) * amp;

    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vec4 mvPos = viewMatrix * wp;
    float dist = max(1.0, -mvPos.z);
    vDistFade = smoothstep(1.2, 4.0, dist) * (1.0 - smoothstep(26.0, 56.0, dist)) * loopFade;
    float breath = 0.5 + 0.5 * sin(uTime * 6.2831853 * hz + ph);
    vPulse = 0.32 + 0.68 * pow(breath, 1.8);
    vColor = color;

    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((sz * 760.0 * uSizeScale) / dist, 2.8, 17.0);
  }
`;

export interface DeepBiolumSystem {
  mainPoints: THREE.Points;
  bloomPoints: THREE.Points;
  totalCount: number;
  applyQuality: (tier: QualityTier, densityScale: number) => void;
}

export function buildDeepBiolumSpores(
  timeUniform: { value: number },
  occlusion: EmissionOcclusion,
): DeepBiolumSystem {
  const seeds = buildDeepBiolumSporeLayout();
  const mainGeo = makeGeometry(seeds);
  const mainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uTime: timeUniform,
      uSizeScale: { value: 1.0 },
    },
    vertexShader: SPORE_VERTEX,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vPulse;
      varying float vDistFade;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c) * 2.0;
        if (r > 1.0) discard;
        // Silky bioluminescent halo + jewel pinpoint core.
        float halo = exp(-r * r * 3.5);
        float core = smoothstep(0.46, 0.0, r);
        vec3 col = vColor * halo * 1.05 + mix(vColor, vec3(1.0), 0.62) * core * 0.98;
        float alpha = (halo * 0.78 + core * 0.74) * vPulse * vDistFade * 0.98;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col * alpha, 1.0);
      }
    `,
  });
  const mainPoints = new THREE.Points(mainGeo, mainMat);
  mainPoints.name = DEEP_BIOLUM_SPORES_NAME;
  mainPoints.renderOrder = 4;
  mainPoints.frustumCulled = false;

  // Hero subset rendered on DEEP_EMISSION_LAYER (depth-occluded against sceneDepth) for delicate fairy halos.
  const bloomSeeds = seeds.slice(0, DEEP_BIOLUM_COUNTS.high.bloom);
  const bloomGeo = makeGeometry(bloomSeeds);
  const bloomMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uTime: timeUniform,
      uSizeScale: { value: 1.25 },
      tDepth: occlusion.depth,
      uSize: occlusion.size,
      uVisibility: occlusion.visibility,
      uCameraNear: occlusion.near,
      uCameraFar: occlusion.far,
    },
    vertexShader: SPORE_VERTEX,
    fragmentShader: /* glsl */ `
      #include <packing>
      uniform sampler2D tDepth;
      uniform vec2 uSize;
      uniform float uVisibility;
      uniform float uCameraNear;
      uniform float uCameraFar;
      varying vec3 vColor;
      varying float vPulse;
      varying float vDistFade;
      varying vec3 vWorldPos;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c) * 2.0;
        if (r > 1.0) discard;
        float surface = texture2D(tDepth, gl_FragCoord.xy / uSize).r;
        float blockedAt = perspectiveDepthToViewZ(surface, uCameraNear, uCameraFar);
        float emitterAt = perspectiveDepthToViewZ(gl_FragCoord.z, uCameraNear, uCameraFar);
        if (emitterAt + 0.08 < blockedAt) discard;
        float transmittance = exp(-2.995732 * distance(cameraPosition, vWorldPos) / uVisibility);
        float halo = exp(-r * r * 3.4);
        float strength = halo * vPulse * vDistFade * transmittance * 0.92;
        if (strength < 0.005) discard;
        gl_FragColor = vec4(vColor * strength, 1.0);
      }
    `,
  });
  const bloomPoints = new THREE.Points(bloomGeo, bloomMat);
  bloomPoints.name = DEEP_BIOLUM_BLOOM_NAME;
  bloomPoints.layers.set(DEEP_EMISSION_LAYER);
  bloomPoints.frustumCulled = false;

  const applyQuality = (tier: QualityTier, densityScale: number) => {
    const budget = DEEP_BIOLUM_COUNTS[tier];
    mainGeo.setDrawRange(0, Math.min(seeds.length, Math.max(24, Math.floor(budget.main * densityScale))));
    const bloomCount = Math.min(bloomSeeds.length, Math.floor(budget.bloom * densityScale));
    bloomGeo.setDrawRange(0, bloomCount);
    bloomPoints.visible = bloomCount > 0;
  };

  return { mainPoints, bloomPoints, totalCount: seeds.length, applyQuality };
}
