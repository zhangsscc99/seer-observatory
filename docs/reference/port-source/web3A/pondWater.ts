import * as THREE from "three";
import type { WeatherParameters } from "./weather";
import { CONTENT_SITES } from "../whitebox/contentSites";

const RAIN_GLSL = /* glsl */ `
  uniform float uPondTime;
  uniform float uPondRainClock;
  uniform float uPondDensity;
  uniform float uPondImpact;
  varying vec2 vPondXZ;

  vec2 pondHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float pondDrop(vec2 p, vec2 cell, float aa) {
    vec2 seed = pondHash(cell);
    float cycle = uPondRainClock * mix(0.78, 1.27, seed.x) + seed.y;
    float age = fract(cycle);
    // Jitter the origin on each impact. A second crest and a short-lived
    // pinpoint separate falling rain from the wind-driven surface waves.
    vec2 jitter = pondHash(cell + floor(cycle) * 5.71);
    float dropMask = step(fract(dot(jitter, vec2(17.13, 3.75))), uPondDensity);
    vec2 center = cell + 0.5 + 0.32 * (jitter - 0.5);
    float distanceM = length((p - center) * 1.04);
    float radius = (0.032 + age * 0.40) * mix(0.66, 1.14, seed.x);
    float front = 1.0 - smoothstep(0.009, 0.018 + aa, abs(distanceM - radius));
    float tail = 1.0 - smoothstep(0.005, 0.009 + aa, abs(distanceM - radius * 0.74));
    float splash = (1.0 - smoothstep(0.015, 0.051 + aa, distanceM)) * (1.0 - smoothstep(0.0, 0.16, age));
    float fade = smoothstep(0.0, 0.09, age) * (1.0 - smoothstep(0.46, 0.96, age));
    return ((front + 0.35 * tail) * fade + splash) * dropMask;
  }
`;

export function createPondWater() {
  const { basin, waterY } = CONTENT_SITES.pond;
  const width = basin.maxX - basin.minX;
  const depth = basin.maxZ - basin.minZ;
  const geometry = new THREE.PlaneGeometry(width + 0.016, depth + 0.016);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(basin.minX + width * 0.5, waterY, basin.minZ + depth * 0.5);

  // The town's prefiltered sky environment provides the specular reflection
  // with the same exposure and FogExp2 as the banks, without a scene rerender.
  const material = new THREE.MeshStandardMaterial({
    color: 0x42625d, roughness: 0.18, metalness: 0.36,
  });
  const time = { value: 0 };
  const rainClock = { value: 0 };
  const density = { value: 1 };
  const impact = { value: 1 };
  material.userData.rainImpact = impact; // Readback can isolate the rain term at a fixed frame.
  material.customProgramCacheKey = () => "pond-water-rain";
  material.onBeforeCompile = shader => {
    shader.uniforms.uPondTime = time;
    shader.uniforms.uPondRainClock = rainClock;
    shader.uniforms.uPondDensity = density;
    shader.uniforms.uPondImpact = impact;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPondXZ;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPondXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${RAIN_GLSL}`)
      .replace("#include <normal_fragment_maps>", /* glsl */ `
        #include <normal_fragment_maps>
        vec2 p = vPondXZ;
        float waveA = cos(dot(p, vec2(1.46, 0.91)) + uPondTime * 0.94 + sin(p.y * 0.35) * 0.9);
        float waveB = sin(dot(p, vec2(-1.9, 2.86)) - uPondTime * 1.19);
        float waveC = cos(dot(p, vec2(5.14, -3.0)) + uPondTime * 1.32);
        vec3 waterNormal = normalize(vec3(0.035 * waveA + 0.013 * waveC, 1.0, 0.027 * waveB - 0.016 * waveA));
        normal = mat3(viewMatrix) * waterNormal;
      `)
      .replace("#include <opaque_fragment>", /* glsl */ `
        vec2 dropP = p / 1.04;
        vec2 cell = floor(dropP);
        vec2 neighbor = step(0.5, fract(dropP)) * 2.0 - 1.0;
        float aa = clamp(length(fwidth(p)) * 0.48, 0.003, 0.034);
        float drops = pondDrop(dropP, cell, aa)
          + pondDrop(dropP, cell + vec2(neighbor.x, 0.0), aa)
          + pondDrop(dropP, cell + vec2(0.0, neighbor.y), aa)
          + pondDrop(dropP, cell + neighbor, aa);
        float grazing = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        outgoingLight += vec3(0.11, 0.16, 0.18) * grazing * (0.82 + 0.18 * waveA);
        outgoingLight += vec3(0.20, 0.29, 0.31) * drops * uPondImpact;
        #include <opaque_fragment>
      `);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "PondWater";
  mesh.receiveShadow = true;

  let previousTime = 0;
  return {
    mesh,
    update(elapsed: number, weather: Readonly<WeatherParameters>) {
      const dt = Math.max(0, Math.min(0.2, elapsed - previousTime));
      previousTime = elapsed;
      time.value = elapsed % 4096;
      rainClock.value += dt * weather.rainDensity * weather.rainDensity;
      density.value = THREE.MathUtils.clamp((weather.rainDensity - 0.4) * 1.4, 0, 1);
      impact.value = weather.rainOpacity * Math.max(0, (weather.rainDensity - 0.52) * 1.5);
      material.roughness = 0.24 - 0.055 * weather.wetReflection;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
