import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../../game/rng.ts';
import {
  DEEP_ACCENTS, DEEP_FUNGUS_PATCHES, deepPlateCorals, deepTerrainHeightAt, type DeepDecoration,
} from '../../../game/space.ts';
import {
  DEEP_BLUE_CRYSTALS_NAME, DEEP_GOLD_CRYSTALS_NAME, DEEP_LUMINOUS_FUNGI_NAME,
} from './deep-landmarks.ts';
import type { RadialContactSpec } from './contactShadow.ts';
import type { StaticInstanceBatch } from './instanceVisibility.ts';
import type { OceanStarMaterials } from './materials.ts';
import { createSmallCoralGeometry } from './props.ts';
import { coralLod, createSeabedBatch } from './seabed-props.ts';

export function crystalGeometry(blue: boolean): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const rng = mulberry32(blue ? 3914 : 4159);
  const tint = new THREE.Color();
  const members = blue ? 5 : 7;
  for (let i = 0; i < members; i++) {
    const bearing = i * 2.39996 + rng() * 0.4;
    const base = i === 0 ? 0.045 : (blue ? 0.22 : 0.25) + rng() * 0.31;
    const height = i === 0 ? 1 : 0.25 + rng() * (blue ? 0.54 : 0.61);
    const radius = (blue ? 0.115 : 0.165) * (0.61 + 0.39 * height);
    const x = Math.cos(bearing);
    const z = Math.sin(bearing);
    const ring = (y: number, size: number) => {
      const lean = (i === 0 ? 0.07 : 0.30) * y;
      return Array.from({ length: 6 }, (_, index) => {
        const theta = bearing + index * Math.PI / 3;
        return [x * (base + lean) + Math.cos(theta) * size, y, z * (base + lean) + Math.sin(theta) * size];
      });
    };
    const bottom = ring(-0.045, radius * 0.8);
    const shoulder = ring(height * (blue ? 0.73 : 0.78), radius);
    const tip = ring(height, 0)[0];
    for (let side = 0; side < 6; side++) {
      const next = (side + 1) % 6;
      const shine = 0.70 + rng() * 0.30;
      tint.setHex(blue ? 0x3b9ceb : 0xe8ac45).multiplyScalar(shine);
      positions.push(...bottom[side], ...shoulder[side], ...shoulder[next], ...bottom[side], ...shoulder[next], ...bottom[next]);
      for (const light of [0.18, 1.26, 0.89, 0.18, 0.89, 0.32]) colors.push(tint.r * light, tint.g * light, tint.b * light);
      tint.setHex(blue ? 0x9eeaff : 0xffe4a4).multiplyScalar(shine);
      positions.push(...shoulder[side], ...tip, ...shoulder[next]);
      for (let k = 0; k < 3; k++) colors.push(tint.r, tint.g, tint.b);
    }
  }
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mesh.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  mesh.computeVertexNormals();
  return mesh;
}

function fungalGeometry(): THREE.BufferGeometry {
  const profile = [
    [0, 0], [0.052, 0], [0.041, 0.20], [0.034, 0.36], [0.13, 0.375], [0.24, 0.42],
    [0.255, 0.47], [0.17, 0.53], [0.09, 0.565], [0, 0.58],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const stalk = new THREE.LatheGeometry(profile, 11);
  const tint = new THREE.Color();
  const base = new THREE.Color(0x416e71);
  const cap = new THREE.Color(0x8ef5dd);
  const pos = stalk.attributes.position;
  const colors = Array.from({ length: pos.count }, (_, i) =>
    tint.copy(base).lerp(cap, THREE.MathUtils.smoothstep(pos.getY(i), 0.34, 0.52)).toArray());
  stalk.setAttribute('color', new THREE.Float32BufferAttribute(colors.flat(), 3));
  const parts = [[0.06, -0.06, 1.36], [-0.32, -0.08, 0.92], [0.35, -0.22, 0.83],
    [0.05, 0.32, 0.98], [-0.31, 0.29, 0.65]].map(([x, z, size]) =>
    stalk.clone().rotateZ(x * 0.47).scale(size, size, size).translate(x, 0, z));
  const geometry = mergeGeometries(parts)!;
  stalk.dispose();
  parts.forEach((part) => part.dispose());
  return geometry;
}

/** Ruffled growth rings, with a pale growing edge and a shaded keel. */
function plateGeometry(): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const segments = 24;
  const rings = [
    [0, -0.23, 0x1b1839], [0.72, -0.055, 0x772951], [1, 0.12, 0xf88758],
    [0.92, 0.12, 0xffdf9e], [0.72, 0.05, 0xf45a60], [0.36, 0.03, 0x9a2e61], [0, 0.10, 0x633059],
  ];
  for (const [ring, [radius, y, hex]] of rings.entries()) {
    const tint = new THREE.Color(hex);
    for (let i = 0; i < segments; i++) {
      const a = 2 * Math.PI * i / segments;
      const r = radius * (0.92 + 0.095 * Math.cos(5 * a) + 0.06 * Math.sin(9 * a));
      positions.push(r * Math.cos(a), y + r * (0.10 * Math.sin(3 * a) + 0.055 * Math.cos(8 * a)), r * Math.sin(a));
      colors.push(...tint.clone().multiplyScalar(i % 2 ? 0.8 : 1.12).toArray());
      if (ring > 0) {
        const j = ring * segments + i, next = ring * segments + (i + 1) % segments;
        indices.push(j - segments, j, next, j - segments, next, next - segments);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildDeepAccents(
  root: THREE.Group, mats: OceanStarMaterials,
  batches: Map<THREE.InstancedMesh, StaticInstanceBatch>, contacts: RadialContactSpec[],
): void {
  function add(
    name: string, geometry: THREE.BufferGeometry, material: THREE.Material, placements: readonly DeepDecoration[],
    { geometryLod = true, castShadow = false, coral = false } = {},
  ) {
    const batch = createSeabedBatch(root, name, geometry, material, placements.map(({ pos, scale, turn }) => ({
      ...pos, sx: scale.x, sy: scale.y, sz: scale.z, rotY: turn,
    })), {
      geometryLod: geometryLod ? true : undefined, castShadow, receiveShadow: true, mainOnly: !castShadow,
      ...(coral ? coralLod(true) : {}),
    });
    if (batch) batches.set(batch.mesh, batch);
    for (const { pos, scale, turn } of placements) {
      if (pos.y - deepTerrainHeightAt(pos.x, pos.z) < 0.4) {
        contacts.push({ x: pos.x, z: pos.z, sx: scale.x, sz: scale.z, rotY: turn });
      }
    }
  }

  for (const [kind, name, blue] of [
    ['blue-crystal', DEEP_BLUE_CRYSTALS_NAME, true], ['gold-crystal', DEEP_GOLD_CRYSTALS_NAME, false],
  ] as const) {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: blue ? 0xaee6ff : 0xffeeb8,
      roughness: blue ? 0.18 : 0.22,
      metalness: 0.22,
      emissive: blue ? 0x168fe8 : 0xd98418,
      emissiveIntensity: blue ? 0.24 : 0.16,
    });
    // Jewel-toned translucent crystal gradient: rich sapphire/amber base -> luminous crystalline tips & Fresnel bevels.
    mat.customProgramCacheKey = () => `deep-crystal-dreamy-${blue ? 'blue' : 'gold'}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = mats.shared.uTime;
      shader.uniforms.uCoreTint = { value: new THREE.Color(blue ? 0x38d8ff : 0xffbe42) };
      shader.uniforms.uRimTint = { value: new THREE.Color(blue ? 0x9cf6ff : 0xffe79a) };
      shader.vertexShader = 'varying float vCrystalH;\nvarying vec3 vCrystalWorld;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvCrystalH = clamp(position.y, 0.0, 1.0);',
      ).replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 cWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cWp = instanceMatrix * cWp;
        #endif
        vCrystalWorld = (modelMatrix * cWp).xyz;`,
      );
      shader.fragmentShader = `
        uniform float uTime;
        uniform vec3 uCoreTint;
        uniform vec3 uRimTint;
        varying float vCrystalH;
        varying vec3 vCrystalWorld;
      ` + shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float cPulse = 0.86 + 0.14 * sin(uTime * 1.15 + vCrystalWorld.x * 0.45 + vCrystalWorld.z * 0.35);
        float cTip = smoothstep(0.24, 0.98, vCrystalH);
        float cFresnel = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 2.5);
        totalEmissiveRadiance += (uCoreTint * (0.06 + 0.28 * cTip) + uRimTint * (0.18 + 0.32 * cTip) * cFresnel) * cPulse;`,
      );
    };
    add(name, crystalGeometry(blue), mat, DEEP_ACCENTS.filter((spot) => spot.kind === kind), { geometryLod: false, castShadow: true });
  }
  for (const [variant, kind, material] of [
    [0, 'pink-coral', mats.smallCoralPink], [1, 'purple-coral', mats.smallCoralPurple],
  ] as const) {
    add(`deep-${kind}-clusters`, createSmallCoralGeometry(variant), material,
      DEEP_ACCENTS.filter((spot) => spot.kind === kind), { castShadow: true, coral: true });
  }

  add('deep-plate-corals', plateGeometry(), new THREE.MeshToonMaterial({
    vertexColors: true, gradientMap: mats.gradientMap, emissive: 0xa82a60, emissiveIntensity: 0.15,
  }), deepPlateCorals());

  const fungiMat = new THREE.MeshToonMaterial({
    vertexColors: true, gradientMap: mats.gradientMap, emissive: 0x1eb88c, emissiveIntensity: 0.24,
  });
  fungiMat.customProgramCacheKey = () => 'deep-luminous-fungi-dreamy';
  fungiMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = mats.shared.uTime;
    shader.vertexShader = 'varying float vCapH;\nvarying vec3 vCapWorld;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvCapH = clamp(position.y, 0.0, 0.65);',
    ).replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vec4 fWp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        fWp = instanceMatrix * fWp;
      #endif
      vCapWorld = (modelMatrix * fWp).xyz;`,
    );
    shader.fragmentShader = `
      uniform float uTime;
      varying float vCapH;
      varying vec3 vCapWorld;
    ` + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float fCap = smoothstep(0.32, 0.50, vCapH);
      float fPulse = 0.80 + 0.20 * sin(uTime * 1.05 + vCapWorld.x * 0.9 + vCapWorld.z * 0.7);
      float fRim = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 2.1);
      totalEmissiveRadiance += mix(vec3(0.08, 0.62, 0.48), vec3(0.34, 0.96, 0.80), fRim) * fCap * (0.14 + 0.36 * fRim) * fPulse;`,
    );
  };
  add(DEEP_LUMINOUS_FUNGI_NAME, fungalGeometry(), fungiMat, DEEP_FUNGUS_PATCHES.map(([x, z, size], index) => ({
    pos: { x, y: deepTerrainHeightAt(x, z) - 0.03, z },
    scale: { x: size, y: size, z: size }, turn: index * 2.39996,
  })));
}
