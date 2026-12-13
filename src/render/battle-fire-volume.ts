import * as THREE from 'three';
import { mulberry32 } from '../game/rng.ts';
import { createFireSpine } from './battle-fire-spine.ts';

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

export function createFireVolume(vortexSpeed: number) {
  const flow = flowTexture();
  const spine = createFireSpine(vortexSpeed);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSpine: { value: spine }, uSpineTime: { value: 0 }, uSpineMix: { value: 0 },
      uFlow: { value: flow }, uSceneDepth: { value: null }, uClip: { value: new THREE.Vector2() },
      uCenter: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector3() },
      uTime: { value: 0 }, uOpacity: { value: 0 }, uColumn: { value: 0 },
      uSpin: { value: 0 }, uShear: { value: 0 }, uCool: { value: 0 }, uSteps: { value: 0 },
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
      uniform sampler2D uSpine;
      uniform float uSpineTime, uSpineMix;
      vec4 spineAt(float h, float offset) {
        float at = h + (0.5 - h) / float(textureSize(uSpine, 0).x);
        return textureLod(uSpine, vec2(at, uSpineTime + offset), 0.0);
      }
      uniform vec3 uCenter, uSize;
      uniform float uTime, uOpacity, uCool, uColumn, uSpin, uShear;
      uniform int uSteps;
      vec4 noise3d(vec3 p) {
        return textureLod(uFlow, (p + 0.5) / 32.0, 0.0) - 0.5;
      }

      // Density and temperature are separate. In the vortex, W is the fraction
      // of extinction due to soot. The wheel retains its original shadow term.
      vec4 vortex(vec3 p) {
        float h = p.y;
        if (h < 0.0 || h > 1.0) return vec4(0.0);
        vec4 spine = spineAt(h, 0.0);
        vec2 xz = (p.xz - spine.xy) / spine.z;
        float wall = length(xz);
        float crown = smoothstep(0.64, 0.92, h);
        float edge = smoothstep(0.68, 1.31, wall);
        float filament = 0.0, ignition = 0.0;
        if (uSpineMix > 0.0 && wall > 0.83 && h < 0.91) {
          vec4 joint = spineAt(h, 0.5);
          ignition = joint.w;
          float width = joint.z * uSpineMix * 0.83;
          float gap = length(p.xz - spine.xy - joint.xy);
          filament = (1.0 - smoothstep(0.0, max(0.001, width), gap)) * smoothstep(0.0, 0.05, width);
        }
        if (wall > 1.62 && filament <= 0.0) return vec4(0.0);

        // Backtrace the updraft in the rotating frame. The slow outer skin
        // peels off the hot lip. Noise is elongated along the rising spiral.
        // Fan out individual tongues across the rim, away from the spiral
        // tangent. The two arms reach the lip at different heights.
        float angle = uSpin - h * 11.6 + spine.w - uShear * edge;
        angle += crown * (edge - 0.5) * 1.73;
        vec2 axis = vec2(cos(angle), sin(angle));
        vec2 d = vec2(dot(xz, axis), dot(xz, vec2(-axis.y, axis.x))) / max(wall, 0.01);
        float lead = 2.0 * d.x * d.y;
        // Stretch high frequencies through the thin reaction sheet. A radial
        // slice must not advance one whole noise cell between march samples.
        vec3 q = vec3(d.x, h * 7.3 - uTime * 3.4, d.y);
        q.xz += 0.44 * xz / max(wall, 0.62);
        q.y += 0.14 * edge + 0.19 * q.x;
        vec4 gust = noise3d(q * vec3(1.72, 1.82, 1.72));
        q.xz += gust.xz * 0.36 + vec2(-q.z, q.x) * (0.27 * gust.y + 0.095 * lead);
        vec4 roll = noise3d(q * vec3(3.6, 4.6, 3.6) + 1.59 * gust.xyz);
        vec4 lace = noise3d(q * vec3(8.8, 10.6, 8.8) + 1.82 * roll.xyz);
        // Fade unresolved ripples on the fast, grazing outer rim.
        float eddy = gust.z * 0.83 + (roll.x * 0.51 + lace.z * 0.26) * (1.0 - 0.52 * edge);
        float tear = gust.w * 0.59 + roll.y * 0.69 + lace.w * 0.32;
        float thread = 1.0 - smoothstep(0.01, 0.13, abs(roll.x + lace.y * 0.54 + gust.z * 0.42));

        // The two crest heights differ. Curl their outer edges back in opposite
        // directions, splitting the downwind skirt without losing the hot front.
        float rim = smoothstep(0.77, 1.0, h + 0.037 * d.x);
        float radial = wall + eddy * (0.40 + 0.51 * crown) - crown * (0.06 * lead + 0.085 * d.x)
                     + rim * (0.08 + 0.15 * lead);
        float phase = d.x * d.x - d.y * d.y + 0.21 * d.x + eddy * (1.25 + 2.1 * crown);
        float front = smoothstep(-0.02, 1.12, phase + 0.24 * lead);
        float wake = smoothstep(-0.98, 0.46, phase - 0.83 * lead);
        float split = smoothstep(-0.17, 0.16, tear + 0.18 * gust.x - 0.3 * uCool);
        float lip = 1.0 - smoothstep(0.045, 0.27, abs(radial - 0.87 - 0.075 * lead));
        float spur = 1.0 - smoothstep(0.018, 0.19, abs(radial - 1.18 - 0.18 * gust.x));
        // A neck opens behind the front before the detached tip loses heat.
        float sheet = lip * (0.555 - 0.385 * crown + front + wake * (0.12 + 0.46 * split));
        float fringe = spur * wake * (0.15 + 0.76 * split);
        float flame = max(max(sheet, fringe), filament * (0.37 + 0.31 * split));
        float groove = smoothstep(0.06, 0.36, abs(fract(q.y * 0.72 + 0.28 * q.x + gust.y * 0.23) - 0.5));
        float fuel = flame + (0.52 * tear + 0.12 * thread) * smoothstep(0.0, 0.23, flame)
                   - uCool * (0.46 + 0.40 * (1.0 - split) + 1.32 * uCool * (1.0 - groove));
        float reaction = smoothstep(0.16, 0.55, fuel);
        float heat = lip * (0.284 + 0.419 * front + 0.154 * wake - 0.16 * crown * (1.0 - front)) + fringe * 0.78 + filament * (0.30 + 0.34 * ignition)
                   + 0.76 * tear + 0.285 * thread + 0.26 * roll.z
                   - 0.13 * h - 0.14 * crown - 0.32 * uCool - 0.057 * (1.0 - smoothstep(0.59, 0.765, uTime));

        // A billowing, optically thick core intercepts the far arm. Let the
        // forward reaction sheet replace soot, never add light through it.
        float soot = (1.0 - smoothstep(0.51, 1.14, radial + gust.y * 0.30))
                   * (0.89 + 0.52 * gust.w) * (1.0 - 0.76 * uCool);
        soot *= 1.0 - reaction;
        float density = reaction + soot;
        float tip = smoothstep(0.85, 1.0, h - min(0.0, tear * 0.46 - 0.094 * d.x - 0.08 * lead));
        // A hot windward rim feeds cooler red folds below the cap.
        heat += 0.256 * (1.0 - front) * lip * smoothstep(0.23, 0.43, h) * (1.0 - crown);
        // The plume keeps shedding thin smoke at its high-water mark.
        // Its envelope rises with the box while the irregular flame tips erode.
        density = max(density * (1.0 - tip), 0.17 * soot * (1.0 - smoothstep(0.96, 1.0, h)));
        density *= smoothstep(0.0, 0.014, h) * (1.0 - 0.42 * uCool * h);
        density *= 1.0 - smoothstep(0.88, 1.0, length(p.xz));
        float contact = (1.0 - smoothstep(0.04, 0.15, h * 2.0 * uSize.y)) * reaction * 0.27;
        return vec4(density, heat, contact, soot / max(0.001, reaction + soot));
      }

      vec4 combustion(vec3 p) {
        if (uColumn > 0.5) return vortex(p);
        float h = p.y, r = length(p.xz);
        float fan = 0.50 + h * 0.71;
        vec3 q = p;
        q.y = h * 2.35 - uTime * 3.1;
        q.xz /= fan;
        vec3 coarse = q * vec3(1.65, 1.0, 1.65) * 1.62;
        vec4 gust = noise3d(coarse);
        q.xz += (0.34 + h * 0.67) * gust.xz;
        q.xz += vec2(-q.z, q.x) * (0.68 * gust.y + 0.45 * sin(q.y * 2.7 + uTime));
        vec3 detail = q * vec3(1.65, 1.0, 1.65);
        vec4 roll = noise3d(detail * vec3(4.4, 2.8, 4.4) + gust.xyz * 1.28);
        vec4 lace = noise3d(detail * vec3(12.8, 6.6, 12.8) + roll.xyz * 1.92);
        float thread = 1.0 - smoothstep(0.014, 0.115, abs(roll.x + lace.y * 0.52 + gust.z * 0.26));
        float tear = roll.y * 0.86 + lace.w * 0.51;
        vec2 cell = fract(detail.xz * 2.25 + 0.5 + roll.xz * 0.40 + lace.xy * 0.12) - 0.5;
        float ridge = 1.0 - length(cell) * 2.5;
        float fuel = 0.52 - length(q.xz) * 0.86 - h * 0.53 + gust.w * 1.26 + tear + ridge * 0.56;
        float heat = fuel * 1.27 - 0.31 - h * 0.29 + 0.4 * roll.z;
        float density = smoothstep(0.09, 0.39, fuel + 0.11 * thread);
        density *= smoothstep(0.0, 0.016, h) * (1.0 - smoothstep(0.88 + gust.y * 0.14, 1.0, h));
        density *= 1.0 - smoothstep(0.78, 1.0, r);
        float root = 1.0 - smoothstep(0.13, 0.52, h * 2.0 * uSize.y + 0.39 * roll.x + 0.18 * lace.z);
        root *= smoothstep(-0.16, 0.07, gust.y + 0.38 * roll.z);
        float shadow = 0.0;
        if (density > 0.001) {
          float inner = noise3d(coarse * vec3(0.68, 1.0, 0.68)).w;
          shadow = smoothstep(-0.18, 0.32, inner + 0.48 - 0.52 * r / fan - h * 0.16);
        }
        return vec4(density, heat + 0.32 * thread - 0.21 * uCool, smoothstep(0.17, 0.77, root), shadow);
      }

      vec3 blackbody(float heat, float soot, float contact) {
        vec3 red = mix(vec3(0.21, 0.008, 0.0001), vec3(2.02, 0.034, 0.0006), smoothstep(0.025, 0.49, heat));
        vec3 fire = red + vec3(1.38, 1.75, 0.009) * smoothstep(0.536, 0.94, heat)
                        + vec3(0.31, 0.65, 0.055) * smoothstep(0.86, 1.0, heat);
        fire = mix(fire, vec3(0.012, 0.82, 1.63), contact);
        vec3 scatter = vec3(0.028, 0.003, 0.002) * (0.32 + 0.68 * heat);
        return mix(fire, scatter, soot);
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
        float spread = 0.10 + uColumn * (0.045 + 0.48 * smoothstep(0.28, 0.88, abs(ray.y)));
        float t = start + ds * (0.5 + spread * (jitter - 0.5));
        float nearDistance = uClip.x / viewCos;
        vec3 invSize = 1.0 / uSize;
        float opticalScale = ds * mix(7.6, 11.2, uColumn) / uSize.x;
        vec3 radiance = vec3(0.0);
        float trans = 1.0;
        for (int i = 0; i < uSteps; ++i, t += ds) {
          if (t >= end) break;
          if (t < nearDistance) continue;
          vec3 p = (eye + ray * t) * invSize;
          p.y = 0.5 + 0.5 * p.y;
          vec4 fire = combustion(p);
          if (fire.x <= 0.001) continue;
          float density = fire.x * smoothstep(0.0, 0.16, surface - t);
          float optical = density * opticalScale;
          // Thin the envelope close to receivers but keep a low skirt at the source.
          float base = 1.0 - smoothstep(0.0, 0.42, p.y * 2.0 * uSize.y);
          optical *= mix(0.025 + 0.52 * base, 1.0, smoothstep(0.32, 1.35, surface - t));
          if (uColumn > 0.5) optical *= mix(0.10, 1.0, smoothstep(0.73, 1.43, surface - t));
          float alpha = 1.0 - exp(-optical * (1.0 + 0.86 * fire.z));
          if (uColumn > 0.5) {
            radiance += trans * alpha * blackbody(clamp(fire.y, 0.0, 1.0), fire.w, fire.z);
          } else {
            float incoming = exp(-fire.w * length(p.xz) * 2.5);
            float heat = clamp(fire.y, 0.0, 1.0);
            // Blackbody-style ramp (three.js volume fire), plus a separate blue reaction zone.
            vec3 emission = mix(vec3(0.24,0.002,0.001), vec3(2.38,0.105,0.002), smoothstep(0.0,0.53,heat));
            emission += vec3(1.66,1.93,0.31) * smoothstep(0.46,0.98,heat);
            emission += vec3(0.55,0.6,0.41) * smoothstep(0.87,1.0,heat);
            emission = mix(emission, vec3(0.002,0.84,2.92) + heat * vec3(0.08,1.31,1.55), fire.z);
            vec3 scatter = vec3(0.48,0.078,0.005) * incoming * (1.0 - heat) * (1.0 - fire.z);
            radiance += trans * alpha * (emission + scatter);
          }
          trans *= 1.0 - alpha;
          if (trans < 0.015) break;
        }
        gl_FragColor = vec4(radiance, 1.0 - trans) * uOpacity;
      }
    `,
    side: THREE.BackSide, transparent: true, premultipliedAlpha: true, depthWrite: false,
  });
  material.addEventListener('dispose', () => { flow.dispose(); spine.dispose(); });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  mesh.name = 'fire-volume';
  return mesh;
}
