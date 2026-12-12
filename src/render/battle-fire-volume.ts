import * as THREE from 'three';
import { mulberry32 } from '../game/rng.ts';

// Four independently interpolated noise fields, periodic in all three directions.
function flowTexture(): THREE.Data3DTexture {
  const random = mulberry32(97);
  const data = new Uint8Array(32 ** 3 * 4);
  for (let i = 0; i < data.length; i++) data[i] = random() * 256;
  const map = new THREE.Data3DTexture(data, 32, 32, 32);
  map.format = THREE.RGBAFormat;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.wrapS = map.wrapT = map.wrapR = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

export const SOFT_DEPTH = /* glsl */ `
  uniform sampler2D uSceneDepth;
  uniform vec2 uClip;
  float sceneZ() {
    float d = texelFetch(uSceneDepth, ivec2(gl_FragCoord.xy), 0).r;
    return uClip.x * uClip.y / mix(uClip.y, uClip.x, d);
  }
`;

export function createFireVolume() {
  const flow = flowTexture();
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uFlow: { value: flow }, uSceneDepth: { value: null }, uClip: { value: new THREE.Vector2() },
      uCenter: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector3() },
      uTime: { value: 0 }, uOpacity: { value: 0 }, uColumn: { value: 0 },
      uCool: { value: 0 }, uSteps: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vRay = world.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp sampler3D;
      ${SOFT_DEPTH}
      varying vec3 vRay;
      uniform sampler3D uFlow;
      uniform vec3 uCenter, uSize;
      uniform float uTime, uOpacity, uCool, uColumn;
      uniform int uSteps;
      vec4 noise3d(vec3 p) {
        return textureLod(uFlow, (p + 0.5) / 32.0, 0.0) - 0.5;
      }

      // xz are in plume radii and y is fractional altitude. No camera-dependent flow.
      vec2 combustion(vec3 p) {
        float h = p.y;
        float fan = mix(0.50 + h * 0.71, 0.63 - h * 0.22, uColumn);
        vec3 q = p / vec3(fan, 1.0, fan);
        q.y = h * mix(2.35, 7.3, uColumn) - uTime * 3.1;
        float freq = mix(1.65, 1.0, uColumn);
        vec4 gust = noise3d(q * vec3(freq, 1.0, freq) * 1.62);
        q.xz += (0.34 + h * 0.67) * gust.xz;
        q.xz += vec2(-q.z, q.x) * (0.68 * gust.y + 0.45 * sin(q.y * 2.7 + uTime));
        vec3 detail = q * vec3(freq, 1.0, freq);
        vec4 roll = noise3d(detail * vec3(4.4, 2.8, 4.4) + gust.xyz * 1.28);
        vec4 lace = noise3d(detail * vec3(9.2, 5.3, 9.2) + roll.xyz * 1.62);
        float r = length(q.xz);
        vec2 cell = fract(detail.xz * 2.25 + 0.5 + roll.xz * 0.40 + lace.xy * 0.12) - 0.5;
        float ridge = 1.0 - length(cell) * 2.5;
        float turbulence = gust.w * 1.26 + roll.y * 0.94 + lace.w * 0.61;
        float fuel = mix(0.52, 0.62, uColumn) - r * 0.86 - h * mix(0.53, 0.18, uColumn) + turbulence + ridge * 0.56;
        float density = smoothstep(0.09, 0.39, fuel);
        density *= smoothstep(0.0, 0.045, h) * (1.0 - smoothstep(0.88, 1.0, h));
        density *= 1.0 - smoothstep(0.74, 1.0, length(p.xz));
        float heat = fuel * 1.33 - 0.29 - h * 0.29 - 0.21 * uCool + 0.34 * roll.z;
        return vec2(density, heat);
      }

      void main() {
        vec3 ray = normalize(vRay);
        vec3 eye = cameraPosition - uCenter;
        // Anchor intervals on the plume cylinder. Clipping against a nearby
        // slope must not re-space every sample in front of that slope.
        float viewCos = -(mat3(viewMatrix) * ray).z;
        float surface = sceneZ() / viewCos;
        float radial = max(dot(ray.xz, ray.xz), 1e-7);
        float mid = -dot(ray.xz, eye.xz) / radial;
        vec2 closest = eye.xz + mid * ray.xz;
        float span2 = uSize.x * uSize.x - dot(closest, closest);
        if (span2 <= 0.0) discard;
        float halfSpan = sqrt(span2 / radial);
        float start = mid - halfSpan;
        float end = mid + halfSpan;
        if (abs(ray.y) > 0.001) {
          float centerY = -eye.y / ray.y;
          float extentY = uSize.y / abs(ray.y);
          start = max(start, centerY - extentY);
          end = min(end, centerY + extentY);
        }
        start = max(start, uClip.x / viewCos);
        if (min(end, surface) <= start) discard;
        float ds = min(2.0 * halfSpan, 2.0 * uSize.y / max(abs(ray.y), 0.001)) / float(uSteps);
        float anchor = abs(ray.y) * halfSpan > uSize.y ? -eye.y / ray.y : mid;
        start = anchor + floor((start - anchor) / ds) * ds;
        end = min(end, surface);
        float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
        float t = start + ds * (0.45 + 0.10 * jitter);
        vec3 radiance = vec3(0.0);
        float trans = 1.0;
        for (int i = 0; i < uSteps; ++i, t += ds) {
          if (t >= end) break;
          if (t < uClip.x / viewCos) continue;
          vec3 p = (eye + ray * t) / uSize;
          p.y = 0.5 + 0.5 * p.y;
          vec2 fire = combustion(p);
          if (fire.x <= 0.001) continue;
          float density = fire.x * smoothstep(0.0, 0.16, surface - t);
          float optical = density * ds * 7.6 / uSize.x;
          // Thin the envelope close to receivers but keep a low skirt at the source.
          float base = 1.0 - smoothstep(0.0, 0.42, p.y * 2.0 * uSize.y);
          optical *= mix(0.025 + 0.38 * base, 1.0, smoothstep(0.32, 1.35, surface - t));
          float alpha = 1.0 - exp(-optical);
          // One short shadow probe towards the hot axis. Extinction on the way
          // to the eye is integrated separately, including across empty gaps.
          float shadow = combustion(p * vec3(0.68, 1.0, 0.68)).x;
          float incoming = exp(-shadow * length(p.xz) * 2.5);
          float heat = clamp(fire.y, 0.0, 1.0);
          vec3 emission = mix(vec3(0.42,0.003,0.001), vec3(2.35,0.13,0.004), smoothstep(0.0,0.49,heat));
          emission += vec3(1.1,1.55,0.21) * smoothstep(0.41,0.92,heat);
          vec3 scatter = vec3(0.48,0.078,0.005) * incoming * (1.0 - heat);
          radiance += trans * alpha * (emission + scatter);
          trans *= 1.0 - alpha;
          if (trans < 0.015) break;
        }
        gl_FragColor = vec4(radiance, 1.0 - trans) * uOpacity;
      }
    `,
    side: THREE.BackSide, transparent: true, premultipliedAlpha: true, depthWrite: false,
  });
  material.addEventListener('dispose', () => flow.dispose());
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  mesh.name = 'fire-volume';
  return mesh;
}
