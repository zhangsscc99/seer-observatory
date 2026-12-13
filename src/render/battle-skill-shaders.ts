import * as THREE from 'three';

export const BATTLE_NOISE_GLSL = /* glsl */ `
float battleHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.17, 0.43, 0.71)) * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float battleNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(battleHash(i), battleHash(i + vec3(1,0,0)), f.x),
        mix(battleHash(i + vec3(0,1,0)), battleHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(battleHash(i + vec3(0,0,1)), battleHash(i + vec3(1,0,1)), f.x),
        mix(battleHash(i + vec3(0,1,1)), battleHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

const SURFACE = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormal;
uniform float uTime;
uniform float uOpacity;
`;

const surfaceVertex = /* glsl */ `
${SURFACE}
void main() {
  vLocal = position;
  vec4 p = vec4(position, 1.0);
  vWorld = (modelMatrix * p).xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * p;
}
`;

export function createShockMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uFlight: { value: 1 }, uBurst: { value: 0 }, uRay: { value: 1 } },
    vertexShader: surfaceVertex,
    fragmentShader: /* glsl */ `
      ${SURFACE}
      ${BATTLE_NOISE_GLSL}
      uniform float uFlight;
      uniform float uBurst;
      uniform float uRay;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 eye = normalize(cameraPosition - vWorld);
        float rim = 1.0 - max(0.0, dot(n, eye));
        if (uBurst > 0.0) {
          // Angular lobes on the forward hemisphere. Both the rays and the core depth-test.
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), eye));
          vec2 p = vec2(dot(n, right), dot(n, cross(eye, right)));
          float a = atan(p.y, p.x + 0.00001);
          float r = length(p);
          float longRay = pow(max(0.0, cos(a * 5.0 + 0.75)), 9.0);
          float shortRay = pow(max(0.0, cos(a * 11.0 - 0.5)), 6.0);
          float reach = 0.11 + uRay * max(0.84 * longRay, (0.20 + 0.11 * uBurst) * shortRay);
          float star = 1.0 - smoothstep(reach - 0.06, reach, r);
          float core = 1.0 - smoothstep(0.02, 0.19, r);
          float arc = exp(-65.0 * abs(r - 0.70)) * (0.5 + 0.5 * cos(a * 3.0));
          vec3 gold = mix(vec3(2.7, 0.26, 0.012), vec3(3.7, 2.6, 0.95), max(core, star * (0.74 - 0.45 * r)));
          gl_FragColor = vec4(gold, (star + arc * 0.58 * uRay + exp(-10.0 * r * r) * 0.17) * uOpacity);
          return;
        }

        float flow = battleNoise(vLocal * 5.1 + vec3(0.0, 0.0, -uTime * 4.5));
        float angle = atan(vLocal.y, vLocal.x + 0.00001);
        float z = vLocal.z + (flow - 0.5) * 0.09;
        float wave = sin(z * 11.0 + angle * 2.0 - uTime * 19.0);
        float threads = pow(0.5 + 0.5 * wave, 22.0);
        float front = exp(-32.0 * abs(z - 0.44 * uFlight));
        float gold = max(front, max(threads * 0.83, smoothstep(0.48, 0.80, rim)));
        vec3 color = mix(vec3(0.008, 0.42, 1.13), vec3(2.65, 1.12, 0.10), gold);
        float alpha = 0.08 + 0.79 * smoothstep(0.11, 0.56, rim) + 0.76 * front + 0.66 * threads;
        gl_FragColor = vec4(color, min(1.0, alpha) * uOpacity);
      }
    `,
    transparent: true, depthWrite: false,
  });
}

export function createImpactMaterial(color: THREE.ColorRepresentation): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uColor: { value: new THREE.Color(color) },
      uVortex: { value: 0 } },
    vertexShader: surfaceVertex,
    fragmentShader: /* glsl */ `
      ${SURFACE}
      ${BATTLE_NOISE_GLSL}
      uniform vec3 uColor;
      uniform float uVortex;
      void main() {
        float r = length(vLocal.xz);
        if (uVortex > 0.0) {
          // Fold two advancing tongues into the wet sand. Skew the angular
          // coordinate across the annulus to leave curved, torn wakes.
          float angle = atan(vLocal.z, vLocal.x) - uVortex + 3.9 * (r - 0.8);
          vec2 flow = vec2(cos(angle), sin(angle));
          float surge = battleNoise(vec3(flow * 5.4, r * 11.0 - uTime * 5.0));
          float fray = battleNoise(vec3(flow * 13.0, r * 28.0 - uTime * 9.0) + 1.9 * surge);
          float ridge = r - 0.80 + flow.x * flow.y * 0.12 + (surge - 0.5) * 0.20;
          float burn = 1.0 - smoothstep(0.008, 0.125, abs(ridge + (fray - 0.5) * 0.098));
          float peel = 1.0 - smoothstep(0.002, 0.06, abs(ridge + 0.14 - 0.08 * fray));
          float heat = max(burn, peel * surge) * (0.52 + 0.86 * fray);
          vec3 flame = mix(vec3(0.17, 0.004, 0.001), vec3(2.8, 0.12, 0.004), smoothstep(0.0, 0.56, heat));
          flame += vec3(1.9, 2.31, 0.34) * smoothstep(0.52, 1.06, heat);
          float edge = smoothstep(0.52, 0.62, r) * (1.0 - smoothstep(0.91, 1.0, r));
          gl_FragColor = vec4(flame, uOpacity * edge * min(1.0, 0.24 + 1.8 * heat + 0.28 * surge));
          return;
        }
        float n = battleNoise(vec3(normalize(vLocal.xz) * 10.0, uTime * 5.0));
        float head = exp(-42.0 * abs(r - 0.91 + (n - 0.5) * 0.034));
        float after = exp(-25.0 * abs(r - 0.78 + (n - 0.5) * 0.08));
        float wake = smoothstep(0.50, 0.83, r) * (1.0 - smoothstep(0.9, 1.0, r));
        vec3 light = 1.75 * uColor + vec3(0.39, 0.28, 0.11) * head;
        gl_FragColor = vec4(light, (head * 0.76 + after * 0.35 + wake * 0.16) * (0.32 + 0.68 * n) * uOpacity);
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
  });
}
