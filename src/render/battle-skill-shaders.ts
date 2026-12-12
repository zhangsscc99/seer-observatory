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

export function createFlameMaterial(): THREE.ShaderMaterial {
  const plume = /* glsl */ `
    uniform float uColumn;
    uniform float uCool;
    uniform float uTime;
    uniform vec3 uCenter;
    varying vec3 vSheet;
    varying vec2 vDepth;
  `;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uOpacity: { value: 0 }, uCenter: { value: new THREE.Vector3() },
      uCool: { value: 0 }, uColumn: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${plume}
      void main() {
        vec3 root = instanceMatrix[3].xyz;
        vec3 eye = normalize(cameraPosition - uCenter);
        vec3 right = normalize(cross(vec3(0, 1, 0), eye));
        vec3 radial = root - uCenter;
        radial.y = 0.0;
        float seed = float(gl_InstanceID) * 2.39996;
        float h = uv.y;
        float side = mod(float(gl_InstanceID), 2.0) * 2.0 - 1.0;
        float wave = h * 10.0 - uTime * 8.2 + seed;
        float span = instanceMatrix[0].x;
        float height = instanceMatrix[1].y;
        float drift = (sin(wave) + 0.44 * sin(wave * 2.17 + seed)) * (0.04 + 0.13 * h);
        float width = (0.81 + 0.23 * sin(wave + 1.8) + 0.09 * sin(wave * 2.6)) * (1.0 - smoothstep(0.58, 1.04, h) * 0.80);
        // Bend the sheet around a horizontal axis at the crown. The tangent turns back down.
        float curl = 0.16 + 0.096 * cos(seed * 3.8);
        float arc = max(0.0, h - (1.0 - curl));
        float turn = 4.5 + 1.35 * sin(seed + uTime * 4.0);
        float angle = arc * turn / curl;
        float radius = height * curl / turn;
        vec3 p = root + radial * h * mix(1.62, -0.54, uColumn);
        p.y += height * (h - arc) + radius * sin(angle);
        float x = position.x * width * span;
        float gust = sin(h * 12.0 - uTime * 6.3 + sin(h * 8.0 + seed)) * h * 0.21;
        p += right * (gust + drift * span + side * radius * (1.0 - cos(angle)) + x * cos(angle));
        p.y -= side * x * sin(angle);
        p.xz += eye.xz * span * (0.18 * sin(wave + 1.0) - position.x * position.x * 0.76);
        vSheet = vec3(position.x * 2.0, h, seed);
        vDepth = vec2(dot(p - uCenter, eye), p.y - uCenter.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${plume}
      ${BATTLE_NOISE_GLSL}
      uniform float uOpacity;
      void main() {
        float h = vSheet.y;
        vec3 flow = vec3(vSheet.x * 1.43, h * (5.4 + uColumn * 3.6) - uTime * 4.3, vSheet.z);
        float billow = battleNoise(flow);
        float fold = battleNoise(flow * 2.01 + billow * 1.8);
        float wisps = battleNoise(flow * 4.17 + fold * 1.4);
        float eddy = 0.55 * billow + 0.30 * fold + 0.15 * wisps;
        float edge = abs(vSheet.x + (billow - 0.5) * 0.54);
        float fuel = 1.05 - edge * 0.72 + (eddy - 0.5) * 1.64 - h * 0.35;
        float heat = fuel - h * 0.64 - uCool * 0.21;
        heat += uColumn * (0.10 * sin(h * 3.14159) - 0.12 * smoothstep(0.62, 0.89, h));
        heat -= 0.21 * smoothstep(0.28, 0.53, vDepth.x);
        vec3 fire = mix(vec3(0.43, 0.004, 0.002), vec3(1.51, 0.033, 0.003), smoothstep(0.03, 0.44, heat));
        fire = mix(fire, vec3(2.55, 0.45, 0.008), smoothstep(0.42, 0.77, heat));
        fire = mix(fire, vec3(3.2, 1.83, 0.21), smoothstep(0.77, 1.15, heat));
        float density = smoothstep(0.39, 0.72, fuel + (wisps - 0.5) * 0.37) * (1.0 - smoothstep(0.69, 1.0, abs(vSheet.x)));
        density *= smoothstep(0.0, 0.096, vDepth.y) * (1.0 - smoothstep(0.79, 1.0, h));
        float front = smoothstep(-0.09, 0.18, vDepth.x) * (1.0 - smoothstep(0.41, 0.95, vDepth.y));
        front *= smoothstep(0.02, 0.17, vDepth.y);
        gl_FragColor = vec4(fire, density * (0.45 + eddy * 0.39) * (1.0 - front * 0.98) * uOpacity);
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
