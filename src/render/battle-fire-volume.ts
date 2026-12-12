import * as THREE from 'three';
import { mulberry32 } from '../game/rng.ts';

export const FIRE_LIGHT_HEIGHT = 0.92;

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
      vec3 combustion(vec3 p, bool probe) {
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
        fuel += uColumn * (0.056 + 0.065 * h);
        float density = smoothstep(0.06, 0.40, fuel);
        density *= smoothstep(0.0, 0.036, h) * (1.0 - smoothstep(0.88, 1.0, h));
        density *= 1.0 - smoothstep(0.74, 1.0, length(p.xz));
        // The short shadow ray only needs bulk extinction. Resolve folded, thin
        // reaction fronts on the primary ray, with the same advection as the plume.
        if (probe || density <= 0.001) return vec3(density, 0.0, 0.0);
        vec4 fine = lace;
        if (uSteps >= 28) {
          vec3 fold = detail * vec3(18.4, 3.2, 18.4);
          fold.xz += vec2(-roll.z, roll.x) * 2.8 + lace.xz * 0.94;
          fine = noise3d(fold);
        }
        float seam = abs(roll.x + 0.42 * lace.y + 0.22 * fine.x);
        float thread = 1.0 - smoothstep(0.008, 0.094, seam);
        float gap = smoothstep(0.06, 0.34, lace.z + 0.52 * fine.w - roll.w * 0.42);
        density *= (0.75 + 0.89 * thread) * (1.0 - 0.88 * gap);
        float heat = fuel * 1.24 - 0.39 - h * 0.28 - 0.24 * uCool + 0.44 * roll.z;
        heat += 0.59 * thread * smoothstep(0.04, 0.36, fuel) + 0.42 * lace.x + 0.37 * fine.y - 0.34 * gap;
        float altitude = h * 2.0 * uSize.y;
        float blue = 1.0 - smoothstep(0.11, 0.35, altitude + 0.32 * roll.y + 0.18 * lace.z);
        blue *= smoothstep(-0.32, -0.03, gust.x + 0.48 * roll.w);
        density *= 1.0 + blue;
        return vec3(density, heat, blue);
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
        float t = start + ds * (0.475 + 0.05 * jitter);
        vec3 radiance = vec3(0.0);
        float trans = 1.0;
        for (int i = 0; i < uSteps; ++i, t += ds) {
          if (t >= end) break;
          if (t < uClip.x / viewCos) continue;
          vec3 p = (eye + ray * t) / uSize;
          p.y = 0.5 + 0.5 * p.y;
          vec3 fire = combustion(p, false);
          if (fire.x <= 0.001) continue;
          float density = fire.x * smoothstep(0.0, 0.16, surface - t);
          float optical = density * ds * 7.6 / uSize.x;
          // Thin the envelope close to receivers but keep a low skirt at the source.
          float base = 1.0 - smoothstep(0.0, 0.42, p.y * 2.0 * uSize.y);
          optical *= mix(0.025 + 0.55 * base, 1.0, smoothstep(0.32, 1.35, surface - t));
          float alpha = 1.0 - exp(-optical);
          // One short shadow probe towards the hot axis. Extinction on the way
          // to the eye is integrated separately, including across empty gaps.
          float shadow = combustion(p * vec3(0.68, 1.0, 0.68), true).x;
          float incoming = exp(-shadow * length(p.xz) * 2.5);
          float heat = clamp(fire.y, 0.0, 1.0);
          vec3 emission = mix(vec3(0.39,0.004,0.001), vec3(2.28,0.19,0.006), smoothstep(0.02,0.56,heat));
          emission += vec3(1.8,2.56,0.87) * smoothstep(0.56,0.99,heat);
          vec3 scatter = vec3(0.36,0.052,0.004) * incoming * (1.0 - heat);
          vec3 root = mix(vec3(0.003,0.33,0.99), vec3(0.035,2.15,3.75), heat);
          radiance += trans * alpha * mix(emission + scatter, root, fire.z);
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
