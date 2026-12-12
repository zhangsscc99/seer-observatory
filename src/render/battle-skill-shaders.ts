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
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormal;
uniform vec3 uCenter;
varying float vFront;
uniform float uTime;
uniform float uOpacity;
`;

const surfaceVertex = /* glsl */ `
${SURFACE}
void main() {
  vUv = uv;
  vLocal = position;
  vec4 p = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    vec2 fromCore = instanceMatrix[3].xz - uCenter.xz;
    vec2 towardEye = normalize(cameraPosition.xz - uCenter.xz);
    vFront = smoothstep(-0.13, 0.24, dot(fromCore, towardEye));
    float offset = dot(instanceMatrix[3].xz, vec2(2.8, 1.63));
    float top = uv.y * uv.y;
    p.xz *= 0.54 + 0.38 * sin(uv.y * 7.5 - uTime * 8.0 + offset) * uv.y
          + 0.47 * sin(uv.y * 3.14);
    p.x += sin(uTime * 9.7 - uv.y * 7.7 + offset) * top * 0.54;
    p.z += cos(uTime * 7.5 - uv.y * 6.1 + offset) * top * 0.46;
    p = instanceMatrix * p;
    n = mat3(instanceMatrix) * n;
  #endif
  vWorld = (modelMatrix * p).xyz;
  vNormal = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * modelViewMatrix * p;
}
`;

export function createFlameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uCenter: { value: new THREE.Vector3() } },
    vertexShader: surfaceVertex,
    fragmentShader: /* glsl */ `
      ${SURFACE}
      ${BATTLE_NOISE_GLSL}
      void main() {
        float h = vUv.y;
        vec3 q = vec3(vWorld.xz * 5.2, h * 3.4 - uTime * 5.7);
        float warp = battleNoise(q * 0.82);
        float folds = battleNoise(q * 1.44 + vec3(warp * 1.6, 0.0, warp * 0.4));
        float detail = battleNoise(q * 3.1 + folds);
        float heat = folds * 0.73 + detail * 0.28 + 0.33 - h * 0.65;
        float fork = battleNoise(vec3(vWorld.xz * 9.0, h * 2.2 - uTime * 4.8));
        float visible = smoothstep(0.42, 0.58, heat + fork * h * 0.32) * smoothstep(0.0, 0.19, h * (0.46 + fork)) *
                        (1.0 - smoothstep(0.67, 1.0, h + (0.5 - warp) * 0.46));
        float ndv = abs(dot(normalize(vNormal), normalize(cameraPosition - vWorld)));
        float rim = pow(1.0 - ndv, 2.6);
        vec3 red = vec3(1.07, 0.012, 0.005);
        vec3 gold = vec3(2.16, 0.32, 0.008);
        vec3 white = vec3(3.10, 1.56, 0.22);
        vec3 col = mix(red, gold, smoothstep(0.55, 0.76, heat));
        col = mix(col, white, smoothstep(0.78, 0.94, heat) * (1.0 - h * 0.62));
        col = mix(col, vec3(1.66, 0.17, 0.013), rim * 0.42);
        // Leave a window through the front rank for the animated scorch mask.
        float aperture = 1.0 - smoothstep(0.47, 0.94, vWorld.y - uCenter.y);
        float coverage = 1.0 - 0.96 * vFront * aperture;
        gl_FragColor = vec4(col, visible * (0.65 + 0.31 * rim) * coverage * uOpacity);
      }
    `,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  });
}

export function createShockMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uFlight: { value: 1 }, uBurst: { value: 0 } },
    vertexShader: surfaceVertex,
    fragmentShader: /* glsl */ `
      ${SURFACE}
      ${BATTLE_NOISE_GLSL}
      uniform float uFlight;
      uniform float uBurst;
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
          float reach = 0.11 + max(0.84 * longRay, (0.20 + 0.11 * uBurst) * shortRay);
          float star = 1.0 - smoothstep(reach - 0.06, reach, r);
          float core = 1.0 - smoothstep(0.02, 0.19, r);
          float arc = exp(-65.0 * abs(r - 0.70)) * (0.5 + 0.5 * cos(a * 3.0));
          vec3 gold = mix(vec3(2.7, 0.26, 0.012), vec3(3.7, 2.6, 0.95), max(core, star * (0.74 - 0.45 * r)));
          gl_FragColor = vec4(gold, (star + arc * 0.58 + exp(-10.0 * r * r) * 0.17) * uOpacity);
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
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: surfaceVertex,
    fragmentShader: /* glsl */ `
      ${SURFACE}
      ${BATTLE_NOISE_GLSL}
      uniform vec3 uColor;
      void main() {
        float r = length(vLocal.xz);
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
