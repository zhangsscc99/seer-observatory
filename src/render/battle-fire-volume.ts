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
      uSpin: { value: 0 }, uCool: { value: 0 }, uSteps: { value: 0 },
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
      uniform float uTime, uOpacity, uCool, uColumn, uSpin;
      uniform int uSteps;
      vec4 noise3d(vec3 p) {
        return textureLod(uFlow, (p + 0.5) / 32.0, 0.0) - 0.5;
      }

      // As in fire-spell, separate fuel coverage from heat. Pull the thin
      // reaction fronts from the same trilinear taps as the large curls.
      vec4 combustion(vec3 p) {
        float h = p.y;
        float r = length(p.xz);
        float crown = smoothstep(0.54, 0.96, h);
        float fan = 0.50 + h * 0.71;
        vec3 q = p;
        float crest = 0.0, tail = 0.0, wall = 0.0;
        if (uColumn > 0.5) {
          // Fire Pro's vortex separates lift from spin. Backtrace in a
          // co-rotating frame, +X towards +Z. Negative pitch reads as rising.
          float angle = uSpin - h * 13.8;
          vec2 axis = vec2(cos(angle), sin(angle));
          q.xz = vec2(dot(p.xz, axis), dot(p.xz, vec2(-axis.y, axis.x)));
          fan = 0.485 + 0.12 * exp(-h * 10.0) + 0.42 * crown;
          wall = r / fan;
        }
        q.xz /= fan;
        q.y = h * mix(2.35, 7.3, uColumn) - uTime * 3.1;
        float freq = mix(1.65, 1.0, uColumn);
        vec3 coarse = q * vec3(freq, 1.0, freq) * 1.62;
        vec4 gust = noise3d(coarse);
        if (uColumn > 0.5) {
          // Fold two unequal streamers around the updraft. Broad wake,
          // sharp leading lip. Unit-vector products avoid the atan seam.
          vec2 d = q.xz / max(0.01, wall);
          float wave = d.x * d.x - d.y * d.y + 0.23 * d.x;
          float lead = 2.0 * d.x * d.y;
          float band = wave + 0.54 * gust.x;
          crest = smoothstep(0.48, 1.18, band + lead * 0.32);
          tail = smoothstep(-0.79, 0.72, band - lead * 0.78);
          q.xz += gust.xz * 0.27 + vec2(-q.z, q.x) * (0.20 * gust.y + 0.21 * lead);
        } else {
          q.xz += (0.34 + h * 0.67) * gust.xz;
          q.xz += vec2(-q.z, q.x) * (0.68 * gust.y + 0.45 * sin(q.y * 2.7 + uTime));
        }
        vec3 detail = q * vec3(freq, 1.0, freq);
        vec4 roll = noise3d(detail * vec3(4.4, 2.8, 4.4) + gust.xyz * 1.28);
        vec4 lace = noise3d(detail * vec3(12.8, 6.6, 12.8) + roll.xyz * 1.92);
        float thread = 1.0 - smoothstep(0.014, 0.115, abs(roll.x + lace.y * 0.52 + gust.z * 0.26));
        float tear = roll.y * 0.86 + lace.w * 0.51;
        float fuel;
        float heat;
        if (uColumn > 0.5) {
          float radial = wall + gust.z * 0.17 + roll.w * 0.16;
          float lip = 1.0 - smoothstep(0.05, 0.37, abs(radial - 0.94 + 0.15 * tail));
          float jet = (1.0 - smoothstep(0.19, 0.81, radial)) * (1.0 - crown);
          float sheet = lip * (0.21 + crest * 0.74 + tail * 0.49);
          fuel = max(jet * 0.91, sheet) + 0.38 * gust.w + 0.53 * tear + 0.12 * thread;
          heat = jet * 0.42 + lip * (0.04 + crest * 0.69 + tail * 0.06) + tear * 0.82 + roll.z * 0.41 - 0.08;
        } else {
          vec2 cell = fract(detail.xz * 2.25 + 0.5 + roll.xz * 0.40 + lace.xy * 0.12) - 0.5;
          float ridge = 1.0 - length(cell) * 2.5;
          fuel = 0.52 - length(q.xz) * 0.86 - h * 0.53 + gust.w * 1.26 + tear + ridge * 0.56;
          heat = fuel * 1.27 - 0.31 - h * 0.29 + 0.4 * roll.z;
          fuel += 0.11 * thread;
        }
        float density = smoothstep(0.09 + 0.17 * uColumn, 0.39 + 0.20 * uColumn, fuel);
        density *= smoothstep(0.0, 0.016, h) * (1.0 - smoothstep(0.88 + gust.y * 0.14, 1.0, h));
        density *= 1.0 - smoothstep(0.78, 1.0, r);
        float root = 1.0 - smoothstep(0.13, 0.52, h * 2.0 * uSize.y + 0.39 * roll.x + 0.18 * lace.z);
        root *= smoothstep(-0.16, 0.07, gust.y + 0.38 * roll.z - 0.23 * uColumn);
        root = smoothstep(0.17, 0.77, root);
        // Towards the hot axis, use only the coarse advected fuel for shadowing.
        float shadow = 0.0;
        if (density > 0.001) {
          float inner = noise3d(coarse * vec3(0.68, 1.0, 0.68)).w;
          shadow = smoothstep(-0.18, 0.32, inner + 0.48 - 0.52 * r / fan - h * 0.16);
        }
        return vec4(density, heat + 0.32 * thread - 0.21 * uCool, root, shadow);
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
        // Oblique views through the crown have the longest strides.
        float spread = 0.10 + 0.66 * uColumn * smoothstep(0.28, 0.88, abs(ray.y));
        float t = start + ds * (0.5 + spread * (jitter - 0.5));
        vec3 radiance = vec3(0.0);
        float trans = 1.0;
        for (int i = 0; i < uSteps; ++i, t += ds) {
          if (t >= end) break;
          if (t < uClip.x / viewCos) continue;
          vec3 p = (eye + ray * t) / uSize;
          p.y = 0.5 + 0.5 * p.y;
          vec4 fire = combustion(p);
          if (fire.x <= 0.001) continue;
          float density = fire.x * smoothstep(0.0, 0.16, surface - t);
          float optical = density * ds * 7.6 / uSize.x;
          // Thin the envelope close to receivers but keep a low skirt at the source.
          float base = 1.0 - smoothstep(0.0, 0.42, p.y * 2.0 * uSize.y);
          optical *= mix(0.025 + 0.52 * base, 1.0, smoothstep(0.32, 1.35, surface - t));
          float alpha = 1.0 - exp(-optical * (1.0 + 0.86 * fire.z));
          float incoming = exp(-fire.w * length(p.xz) * 2.5);
          float heat = clamp(fire.y, 0.0, 1.0);
          // Blackbody-style ramp (three.js volume fire), plus a separate blue reaction zone.
          vec3 emission = mix(vec3(0.24,0.002,0.001), vec3(2.38,0.105,0.002), smoothstep(0.0,0.53,heat));
          emission += vec3(1.66,1.93,0.31) * smoothstep(0.46,0.98,heat);
          emission += vec3(0.55,0.6,0.41) * smoothstep(0.87,1.0,heat);
          emission = mix(emission, vec3(0.002,0.84,2.92) + heat * vec3(0.08,1.31,1.55), fire.z);
          vec3 scatter = vec3(0.48,0.078,0.005) * incoming * (1.0 - heat) * (1.0 - fire.z);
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
