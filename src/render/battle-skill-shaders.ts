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
    float offset = dot(instanceMatrix[3].xz, vec2(2.8, 1.63));
    float top = uv.y * uv.y;
    p.x += sin(uTime * 9.7 - uv.y * 7.7 + offset) * top * 0.30;
    p.z += cos(uTime * 7.5 - uv.y * 6.1 + offset) * top * 0.27;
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
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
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
        float heat = folds * 0.65 + detail * 0.24 + 0.43 - h * 0.58;
        float fork = battleNoise(vec3(vWorld.xz * 9.0, h * 2.2 - uTime * 4.8));
        float visible = smoothstep(0.42, 0.69, heat + fork * h * 0.31) * smoothstep(0.0, 0.10, h) *
                        (1.0 - smoothstep(0.67, 1.0, h + (0.5 - warp) * 0.46));
        float ndv = abs(dot(normalize(vNormal), normalize(cameraPosition - vWorld)));
        float rim = pow(1.0 - ndv, 2.6);
        vec3 red = vec3(1.42, 0.064, 0.009);
        vec3 gold = vec3(2.35, 0.47, 0.040);
        vec3 white = vec3(2.60, 1.42, 0.32);
        vec3 col = mix(red, gold, smoothstep(0.45, 0.78, heat));
        col = mix(col, white, smoothstep(0.74, 1.07, heat) * (1.0 - h * 0.62));
        col = mix(col, vec3(1.66, 0.17, 0.013), rim * 0.42);
        gl_FragColor = vec4(col, visible * (0.53 + 0.36 * rim) * uOpacity);
      }
    `,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  });
}

export function createShockMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uFlight: { value: 1 } },
    vertexShader: surfaceVertex,
    fragmentShader: /* glsl */ `
      ${SURFACE}
      ${BATTLE_NOISE_GLSL}
      uniform float uFlight;
      void main() {
        vec3 n = normalize(vNormal);
        float rim = pow(1.0 - max(0.0, dot(n, normalize(cameraPosition - vWorld))), 4.0);
        float flow = battleNoise(vLocal * 5.1 + vec3(0.0, 0.0, -uTime * 4.5));
        float filaments = pow(0.5 + 0.5 * sin(vLocal.z * 21.5 + flow * 2.8 - uTime * 16.0), 14.0);
        float lip = exp(-70.0 * pow(vLocal.z - 0.46 + flow * 0.12, 2.0)) * uFlight;
        float breakup = smoothstep(0.19, 0.58, flow + uOpacity * 0.42);
        vec3 color = mix(vec3(0.22, 0.72, 1.28), vec3(1.80, 1.04, 0.41), clamp(rim + lip, 0.0, 1.0));
        gl_FragColor = vec4(color, (0.035 + rim * 0.70 + filaments * 0.25 + lip * 0.41) * breakup * uOpacity);
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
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
