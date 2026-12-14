import * as THREE from 'three';
import type { Vec3 } from '../../../game/ocean-star.ts';
import {
  DEEP_ACCENTS, DEEP_FUNGUS_PATCHES, DEEP_WATER_LANDMARKS, DEEP_WATER_RUNES, deepTerrainHeightAt,
} from '../../../game/space.ts';

interface SpillSource {
  pos: Vec3;
  color: number;
  radius: number;
  power: number;
}

/** Compact, static irradiance from the landmarks. The receiver samples it at
 * its world position, so spill follows the terrain LOD and vertical stone faces. */
export function buildDeepSpill() {
  const rune = DEEP_WATER_RUNES[0].position;
  const obelisk = DEEP_WATER_LANDMARKS.columns[0];
  const footZ = obelisk.pos.z + obelisk.depth * 0.92;
  const sources: SpillSource[] = [
    { pos: { ...rune, z: rune.z + 0.24 }, color: 0x2df8ed, radius: 3.6, power: 0.36 },
    { pos: { x: rune.x, y: deepTerrainHeightAt(rune.x, footZ) + 0.50, z: footZ },
      color: 0x15ddd8, radius: 4.0, power: 0.56 },
    ...DEEP_WATER_RUNES.slice(1).map(({ position }) => ({
      pos: { ...position, y: position.y + 0.24 }, color: 0x38dbd8, radius: 2.3, power: 0.24,
    })),
    ...DEEP_ACCENTS.flatMap(({ kind, pos, scale }) => {
      if (kind !== 'blue-crystal' && kind !== 'gold-crystal') return [];
      const blue = kind === 'blue-crystal';
      return [{
        pos: { ...pos, y: pos.y + scale.y * 0.34 }, color: blue ? 0x20b2ff : 0xffbd4f,
        radius: scale.x * (blue ? 2.85 : 2.35), power: blue ? 0.58 : 0.44,
      }];
    }),
    // Bioluminescent fungi emerald-aqua bounce onto surrounding sand and rock faces.
    ...DEEP_FUNGUS_PATCHES.map(([x, z, size]) => ({
      pos: { x, y: deepTerrainHeightAt(x, z) + 0.42 * size, z },
      color: 0x35f5c2,
      radius: 2.55 * Math.max(0.85, size),
      power: 0.46,
    })),
    // Soft crystal-cave mouth & crystal-shelf ambient bounce.
    { pos: { x: 8.1, y: deepTerrainHeightAt(8.1, 10.7) + 3.6, z: 10.7 }, color: 0x4ad4ff, radius: 4.4, power: 0.34 },
    { pos: { x: -10.4, y: deepTerrainHeightAt(-10.4, -25.2) + 1.4, z: -25.2 }, color: 0x52e0ff, radius: 4.8, power: 0.40 },
  ];
  const cell = 0.38;
  const lower = new THREE.Vector3(Infinity, Infinity, Infinity);
  const upper = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const { pos, radius } of sources) {
    const pad = radius + cell;
    lower.min(new THREE.Vector3(pos.x - pad, pos.y - pad, pos.z - pad));
    upper.max(new THREE.Vector3(pos.x + pad, pos.y + pad, pos.z + pad));
  }
  const size = upper.sub(lower).divideScalar(cell).ceil();
  const { x: width, y: height, z: depth } = size;
  const data = new Uint8Array(width * height * depth * 4);
  for (const { pos, color, radius, power } of sources) {
    const tint = new THREE.Color(color).multiplyScalar(power * 255);
    const offset = new THREE.Vector3(pos.x, pos.y, pos.z).sub(lower).divideScalar(cell);
    const reach = radius / cell;
    for (let z = Math.floor(offset.z - reach); z < Math.ceil(offset.z + reach); z++) {
      for (let y = Math.floor(offset.y - reach); y < Math.ceil(offset.y + reach); y++) {
        for (let x = Math.floor(offset.x - reach); x < Math.ceil(offset.x + reach); x++) {
          const distance = Math.hypot(x + 0.5 - offset.x, y + 0.5 - offset.y, z + 0.5 - offset.z) / reach;
          if (distance >= 1) continue;
          const attenuation = (1 - distance ** 2) ** 3 / (1 + 3 * distance ** 2);
          const i = (x + width * (y + height * z)) * 4;
          data[i] = Math.min(255, data[i] + Math.round(tint.r * attenuation));
          data[i + 1] = Math.min(255, data[i + 1] + Math.round(tint.g * attenuation));
          data[i + 2] = Math.min(255, data[i + 2] + Math.round(tint.b * attenuation));
        }
      }
    }
  }
  const texture = new THREE.Data3DTexture(data, width, height, depth);
  texture.name = 'deep-water-local-irradiance';
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const uniforms = {
    uDeepSpill: { value: texture },
    uDeepSpillOrigin: { value: lower },
    uDeepSpillInvSize: { value: new THREE.Vector3(1 / (width * cell), 1 / (height * cell), 1 / (depth * cell)) },
    uDeepSpillGain: { value: 1 },
  };
  function apply(material: THREE.Material, sampleAtVertex = false) {
    const compile = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey;
    material.customProgramCacheKey = () => `${cacheKey.call(material)}-deep-spill-${sampleAtVertex ? 'vertex' : 'fragment'}`;
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      const sampler = /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D uDeepSpill;
        uniform vec3 uDeepSpillOrigin;
        uniform vec3 uDeepSpillInvSize;
        vec3 sampleDeepSpill(vec3 position) {
          return texture(uDeepSpill, (position - uDeepSpillOrigin) * uDeepSpillInvSize).rgb;
        }
      `;
      if (sampleAtVertex) {
        // Keep the ground shader's four ARM maps and both shadow samplers within WebGL's fragment budget.
        shader.vertexShader = sampler + 'varying vec3 vDeepSpill;\n' + shader.vertexShader.replace(
          'vOsWorldPos = osWp.xyz;', 'vOsWorldPos = osWp.xyz;\n vDeepSpill = sampleDeepSpill(vOsWorldPos);',
        );
      }
      shader.fragmentShader = (sampleAtVertex ? 'varying vec3 vDeepSpill;\n' : sampler) + /* glsl */ `
        uniform float uDeepSpillGain;
      ` + shader.fragmentShader.replace('#include <dithering_fragment>', /* glsl */ `
        gl_FragColor.rgb += ${sampleAtVertex ? 'vDeepSpill' : 'sampleDeepSpill(vOsWorldPos)'} * uDeepSpillGain;
        #include <dithering_fragment>
      `);
    };
  }
  return { apply, gain: uniforms.uDeepSpillGain, sources };
}
