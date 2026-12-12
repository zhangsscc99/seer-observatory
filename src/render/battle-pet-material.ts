import * as THREE from 'three';
import type { BattleMeshPose } from './battle-skill-motion.ts';
import { BATTLE_NOISE_GLSL } from './battle-skill-shaders.ts';

export interface BattlePetFrame {
  caster?: BattleMeshPose;
  target?: BattleMeshPose;
  time: number;
  contactAge: number;
  contactLights?: readonly THREE.Vector4[];
}

export class BattlePetMaterial {
  private readonly pose = { value: new THREE.Vector2() };
  private readonly surface = { value: new THREE.Vector4() };
  private readonly lights = { value: Array.from({ length: 6 }, () => new THREE.Vector4()) };

  constructor(readonly material: THREE.MeshToonMaterial) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => key() + '|battle-pose';
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      shader.uniforms.uPetPose = this.pose;
      shader.uniforms.uPetSurface = this.surface;
      shader.uniforms.uContactLights = this.lights;
      shader.vertexShader = 'uniform vec2 uPetPose;\n' + shader.vertexShader
        .replace('#include <defaultnormal_vertex>', /* glsl */ `
          if (dot(uPetPose, uPetPose) > 0.000001) {
            objectNormal.y -= position.y * (2.0 * uPetPose.x * objectNormal.z + uPetPose.y * objectNormal.x);
            objectNormal = normalize(objectNormal);
          }
          #include <defaultnormal_vertex>
        `)
        .replace('#include <begin_vertex>', /* glsl */ `
          #include <begin_vertex>
          float h = clamp(position.y, 0.0, 1.0);
          float curl = h * h;
          transformed.z += uPetPose.x * curl + uPetPose.y * position.x * h * 1.35;
          transformed.x += uPetPose.y * curl * (position.z + 0.29);
          transformed.y -= uPetPose.y * position.x * h * 0.51;
        `);
      shader.fragmentShader = /* glsl */ `
        uniform vec4 uPetSurface;
        uniform vec4 uContactLights[6];
        ${BATTLE_NOISE_GLSL}
      ` + shader.fragmentShader.replace('#include <dithering_fragment>', /* glsl */ `
        if (uPetSurface.x > 0.0 || uPetSurface.y > 0.0) {
          vec3 p = vOsLocalPos;
          float charNoise = battleNoise(p * 16.0);
          float charHeight = 1.0 - p.y + (charNoise - 0.5) * 0.28;
          float erode = uPetSurface.y * 1.28 - 0.14;
          if (uPetSurface.y > 0.0 && charHeight < erode) discard;
          float dissolveEdge = uPetSurface.y > 0.0 ? 1.0 - smoothstep(0.0, 0.10, charHeight - erode) : 0.0;
          vec3 flow = p * vec3(8.0, 4.2, 8.0) - vec3(0.0, uPetSurface.z * 4.1, 0.0);
          float cut = battleNoise(flow + vec3(charNoise));
          float vein = 1.0 - smoothstep(0.01, 0.13, abs(cut - 0.53));
          float hot = smoothstep(0.39, 0.74, cut) * uPetSurface.x;
          float facing = dot(normalize(vOsWorldNormal), normalize(cameraPosition - vOsWorldPos));
          float rim = pow(max(0.0, 1.0 - abs(facing)), 2.4);
          float flicker = 0.68 + 0.23 * sin(uPetSurface.z * 32.0) + 0.09 * sin(uPetSurface.z * 57.0);
          gl_FragColor.rgb += vec3(2.2, 0.62, 0.045) * rim * flicker * uPetSurface.x;
          vec3 burnt = gl_FragColor.rgb * vec3(0.58, 0.31, 0.20);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, burnt, hot * 0.75);
          gl_FragColor.rgb += vec3(1.43, 0.22, 0.020) * (vein * uPetSurface.x * 0.55 + dissolveEdge);
        }
        if (uPetSurface.w > 0.0) {
          // A short contact ribbon and expanding ring stay within the original white flash's model silhouette.
          float age = 1.0 - uPetSurface.w;
          vec3 p = vOsLocalPos - vec3(0.0, 0.47, 0.43);
          float ring = exp(-47.0 * abs(length(vec3(p.xy, p.z * 0.65)) - (0.13 + age * 0.94)));
          float ribbon = exp(-28.0 * length(p.xy)) * smoothstep(-0.58, 0.0, p.z);
          float sparks = 0.0;
          for (int i = 0; i < 6; i++) {
            vec3 d = vOsWorldPos - uContactLights[i].xyz;
            sparks += exp(-380.0 * dot(d,d)) * uContactLights[i].w;
          }
          gl_FragColor.rgb += vec3(0.00038) * uPetSurface.w * (ring * 0.7 + ribbon * 0.3 + min(1.0, sparks));
        }
        #include <dithering_fragment>
      `);
    };
  }

  update(pose?: BattleMeshPose, time = 0, contactAge = Infinity, contactLights?: readonly THREE.Vector4[]): void {
    this.pose.value.set(pose?.bend ?? 0, pose?.twist ?? 0);
    this.surface.value.set(pose?.scorch ?? 0, pose?.dissolve ?? 0, time, Math.max(0, 1 - contactAge / 235));
    if (contactLights) {
      for (const [index, light] of this.lights.value.entries()) light.copy(contactLights[index]);
    } else if (this.lights.value[0].w > 0) {
      for (const light of this.lights.value) light.set(0, 0, 0, 0);
    }
  }
}
