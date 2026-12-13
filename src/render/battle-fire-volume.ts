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
    defines: { DETAILED_BLAZE: 0 },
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

      // As in fire-spell, separate fuel coverage from heat. Pull the thin
      // reaction fronts from the same trilinear taps as the large curls.
      vec4 combustion(vec3 p) {
        float h = p.y;
        float r = length(p.xz);
        float crown = smoothstep(0.62, 0.98, h);
        float fan = 0.50 + h * 0.71;
        vec3 q = p;
        vec3 tongue = vec3(1.0, 0.0, 0.0);
        float crest = 0.0, tail = 0.0, wall = 0.0, wake = 0.0, edge = 0.0, strand = 0.0;
        q.y = h * mix(2.35, 7.3, uColumn) - uTime * 3.1;
        if (uColumn > 0.5) {
          // Fire Pro's vortex separates lift from spin. Backtrace in a
          // co-rotating frame, +X towards +Z. Negative pitch reads as rising.
          if (h < 0.0 || h > 1.0) return vec4(0.0);
          vec4 spine = vec4(0.0, 0.0, 0.445 + 0.135 * exp(-10.0 * h) + 0.49 * crown * crown, 0.0);
          if (uSpineMix > 0.0) {
            spine = mix(spine, spineAt(h, 0.0), uSpineMix);
            vec4 joint = spineAt(h, 0.5);
            tongue = vec3(length(joint.xy - (p.xz - spine.xy)), joint.z * uSpineMix, joint.w);
          }
          p.xz -= spine.xy;
          fan = spine.z;
          wall = length(p.xz) / fan;
          if (wall > 1.62 && tongue.x > tongue.y * 1.55) return vec4(0.0);
          edge = smoothstep(0.51, 1.12, wall);
          float angle = uSpin - h * 11.6 + 1.06 * crown - uShear * edge + spine.w;
          vec2 axis = vec2(cos(angle), sin(angle));
          q.xz = vec2(dot(p.xz, axis), dot(p.xz, vec2(-axis.y, axis.x)));
          // Hot gas accelerates out of the throat. Ambient water slows the skin.
          q.y -= (1.0 - edge) * (0.31 * uTime + 0.42 * h * h);
        }
        q.xz /= fan;
        float freq = mix(1.65, 1.0, uColumn);
        vec3 coarse = q * vec3(freq, 1.0, freq) * 1.62;
        vec4 gust = noise3d(coarse);
        if (uColumn > 0.5) {
          // Fold two unequal streamers around the updraft. Broad wake,
          // sharp leading lip. Unit-vector products avoid the atan seam.
          vec2 d = q.xz / max(0.01, wall);
          float wave = d.x * d.x - d.y * d.y + 0.23 * d.x;
          float lead = 2.0 * d.x * d.y;
          float band = wave + 0.58 * gust.x;
          crest = smoothstep(0.34 + 0.25 * crown, 1.08, band + lead * 0.38);
          tail = smoothstep(-0.56, 0.81, band - lead * 0.94);
          wake = edge * (1.0 - crest);
          strand = smoothstep(0.29, 0.92, -lead + gust.x * 0.48) * (1.0 - crown);
          // Stagger the two tips. Unwind the backs into thin, outward curling spurs.
          wall -= crown * (0.09 * d.x + 0.12 * lead);
          q.xz += gust.xz * 0.29 + vec2(-q.z, q.x) * (0.31 * gust.y + 0.24 * lead);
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
          float radial = wall + gust.z * 0.23 + roll.w * 0.15;
          float lip = 1.0 - smoothstep(0.045, 0.36 - 0.13 * crown, abs(radial - 0.93 + 0.09 * crest));
          float jet = (1.0 - smoothstep(0.09, 0.68, radial)) * (1.0 - crown);
          // Advected cuts are confined to the trailing sheet. Keep the gold lip continuous.
          float split = smoothstep(-0.18, 0.20, gust.w + roll.y + lace.w * 0.38);
          float sheet = lip * (0.07 + crest * 0.91 + tail * (0.56 - crown * 0.22));
          // The peeling sheet can outlive the neck joining it to the hot front.
          float fray = strand * (1.0 - smoothstep(0.02, 0.21, abs(radial - 1.24 - gust.x * 0.35)));
          sheet += fray * (0.36 + 0.48 * split);
          fuel = max(jet * 0.78, sheet) + 0.37 * gust.w + 0.57 * tear + 0.12 * thread
               - wake * (0.33 * (1.0 - split) + 0.14 * crown);
          heat = jet * 0.44 + lip * (0.11 + crest * 0.79 + tail * 0.13) + fray * 0.54 + tear * 0.77 + roll.z * 0.36
               - 0.11 - h * h * 0.14 - wake * (0.20 - 0.14 * split);
          #if DETAILED_BLAZE
          // Hollow out the lee of each arm. Keep the leading gold lip and
          // let fine threads stay incandescent across the cooling wake.
          float lee = (1.0 - crest) * (1.0 - crown) * (1.0 - thread);
          fuel -= lee * (0.23 * jet + 0.18 * wake * (1.0 - split));
          heat += 0.18 * thread * (lip + fray) - 0.19 * lee;
          #endif
          // A narrow, hot filament and its cooler sheath share the advected
          // turbulence. Vanishing width really opens a gap in the volume.
          float width = tongue.y * (1.0 + 0.61 * gust.z + 0.46 * roll.w);
          if (tongue.x < width) {
            float filament = (1.0 - smoothstep(0.0, width, tongue.x)) * smoothstep(0.0, 0.044, width);
            float jetFuel = filament * (1.48 + tear + 0.42 * thread);
            heat = mix(heat, tongue.z + filament * 0.47 + tear * 0.95, smoothstep(0.04, 0.47, filament));
            fuel = max(fuel, jetFuel);
          }
          // The gaps ride the same rising flow as the gold ribbons. Break
          // their necks before the tips cool, leaving the hottest knots aloft.
          float seam = fract(q.y * 0.78 + 0.24 * q.x + gust.y * 0.21);
          float gap = (1.0 - crown * crown) * (1.0 - smoothstep(0.04, 0.24, abs(seam - 0.5)));
          fuel -= uCool * (0.20 + 0.20 * h + 0.63 * (1.0 - split) + 1.55 * uCool * gap);
          heat -= uCool * h * 0.18;
        } else {
          vec2 cell = fract(detail.xz * 2.25 + 0.5 + roll.xz * 0.40 + lace.xy * 0.12) - 0.5;
          float ridge = 1.0 - length(cell) * 2.5;
          fuel = 0.52 - length(q.xz) * 0.86 - h * 0.53 + gust.w * 1.26 + tear + ridge * 0.56;
          heat = fuel * 1.27 - 0.31 - h * 0.29 + 0.4 * roll.z;
          fuel += 0.11 * thread;
        }
        float density = smoothstep(0.09 + 0.17 * uColumn, 0.39 + 0.20 * uColumn, fuel);
        density *= 1.0 - uColumn * uCool * h * 0.55;
        // Stretch the last torn tips into the space above the old crest.
        float tip = mix(0.88 + gust.y * 0.14, 0.965, uColumn * uCool);
        density *= smoothstep(0.0, 0.016, h) * (1.0 - smoothstep(tip, 1.0, h));
        density *= 1.0 - smoothstep(0.78 + 0.10 * uColumn, 1.0, r);
        float root = 1.0 - smoothstep(0.13, 0.52, h * 2.0 * uSize.y + 0.39 * roll.x + 0.18 * lace.z);
        root *= smoothstep(-0.16, 0.07, gust.y + 0.38 * roll.z - 0.23 * uColumn);
        root = smoothstep(0.17, 0.77, root);
        #if DETAILED_BLAZE
        // Confine the blue reaction zone to the bed even at full height.
        root *= 1.0 - smoothstep(0.12, 0.28, h * 2.0 * uSize.y + roll.x * 0.09);
        #endif
        // Towards the hot axis, use only the coarse advected fuel for shadowing.
        float shadow = 0.0;
        if (density > 0.001) {
          // Reuse the local advected field on the 14/20-step paths.
          float inner = uColumn > 0.5 && uSteps <= 20 ? gust.w : noise3d(coarse * vec3(0.68, 1.0, 0.68)).w;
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
        float nearDistance = uClip.x / viewCos;
        vec3 invSize = 1.0 / uSize;
        float opticalScale = ds * 7.6 / uSize.x;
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
          #if DETAILED_BLAZE
          base *= 1.0 - smoothstep(0.13, 0.31, p.y * 2.0 * uSize.y);
          #endif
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
  material.addEventListener('dispose', () => { flow.dispose(); spine.dispose(); });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  mesh.name = 'fire-volume';
  return mesh;
}
