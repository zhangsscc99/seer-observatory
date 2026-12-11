import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../../game/rng.ts';
import {
  buildDeepEcology, DEEP_ACCENTS, DEEP_FUNGUS_PATCHES, deepTerrainHeightAt, type DeepDecoration,
} from '../../../game/space.ts';
import type { OceanStarWorld } from '../../../game/ocean-star.ts';
import { DEEP_BLUE_CRYSTALS_NAME, DEEP_GOLD_CRYSTALS_NAME } from './deep-landmarks.ts';
import { buildGeometryLods } from './geometryLod.ts';
import { StaticInstanceBatch } from './instanceVisibility.ts';
import type { OceanStarMaterials } from './materials.ts';
import { createPebbleGeometry, createSeagrassBladeGeometry, createSmallCoralGeometry } from './props.ts';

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
      for (let k = 0; k < 6; k++) colors.push(tint.r, tint.g, tint.b);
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

export function buildDeepEcologyMeshes(
  root: THREE.Group, world: OceanStarWorld, mats: OceanStarMaterials,
  batches: Map<THREE.InstancedMesh, StaticInstanceBatch>,
): void {
  const transform = new THREE.Object3D();
  function add(
    name: string, geometry: THREE.BufferGeometry, material: THREE.Material, placements: readonly DeepDecoration[],
    { lod = true, maxDistance = Infinity, shadow = false } = {},
  ) {
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    for (const [i, { pos, scale, turn }] of placements.entries()) {
      transform.position.set(pos.x, pos.y, pos.z);
      transform.scale.set(scale.x, scale.y, scale.z);
      transform.rotation.y = turn;
      transform.updateMatrix();
      mesh.setMatrixAt(i, transform.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
    batches.set(mesh, new StaticInstanceBatch(mesh, root, {
      lods: lod ? buildGeometryLods(geometry) : undefined, mainOnly: !shadow, maxDistance,
    }));
  }

  for (const [kind, name, blue] of [
    ['blue-crystal', DEEP_BLUE_CRYSTALS_NAME, true], ['gold-crystal', DEEP_GOLD_CRYSTALS_NAME, false],
  ] as const) {
    add(name, crystalGeometry(blue), new THREE.MeshToonMaterial({
      gradientMap: mats.gradientMap, vertexColors: true, color: blue ? 0xc1ecff : 0xfffae3,
      emissive: blue ? 0x239dff : 0xd99324, emissiveIntensity: blue ? 0.37 : 0.18,
    }), DEEP_ACCENTS.filter((spot) => spot.kind === kind), { lod: false, shadow: true });
  }
  for (const [variant, kind, color] of [[0, 'pink-coral', 0xff72bf], [1, 'purple-coral', 0xcd81fb]] as const) {
    add(`deep-${kind}-clusters`, createSmallCoralGeometry(variant), new THREE.MeshToonMaterial({
      gradientMap: mats.gradientMap, vertexColors: true, color,
      emissive: color, emissiveIntensity: variant === 0 ? 0.27 : 0.37,
    }), DEEP_ACCENTS.filter((spot) => spot.kind === kind), { shadow: true });
  }

  const bands = buildDeepEcology(world);
  add('deep-seagrass-bands', createSeagrassBladeGeometry(7, 1.12, 1), mats.seagrassDeep,
    bands.flatMap((band) => band.seagrass), { maxDistance: 43 });
  add('deep-tube-worm-beds', createSmallCoralGeometry(3), mats.smallCoralCyan,
    bands.flatMap((band) => band['tube-worms']), { maxDistance: 36 });
  add('deep-canyon-scree', createPebbleGeometry(1), mats.pebble,
    bands.flatMap((band) => band.rubble), { maxDistance: 36 });
  add('deep-luminous-fungi', fungalGeometry(), new THREE.MeshToonMaterial({
    vertexColors: true, gradientMap: mats.gradientMap, emissive: 0x2fcf9e, emissiveIntensity: 0.22,
  }), DEEP_FUNGUS_PATCHES.map(([x, z, size], index) => ({
    pos: { x, y: deepTerrainHeightAt(x, z) - 0.03, z },
    scale: { x: size, y: size, z: size }, turn: index * 2.39996,
  })));
}
