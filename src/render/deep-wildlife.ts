import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { buildDeepWildSpawns } from '../game/deep-wildlife.ts';
import type { OceanStarWorld } from '../game/ocean-star.ts';
import { loadOceanStarGltf } from './assets/ocean-star/glb-loader.ts';

export async function buildDeepWildlife(world: OceanStarWorld): Promise<THREE.Group> {
  const group = new THREE.Group();
  group.name = 'deep-wildlife';
  const slots = buildDeepWildSpawns(world);
  const urls = new Set(slots.map(({ species }) => species.modelUrl));
  const models = new Map(await Promise.all([...urls].map(async (url) => {
    const { scene } = await loadOceanStarGltf(url);
    return [url, scene] as const;
  })));
  for (const { id, species, position, heading } of slots) {
    const model = clone(models.get(species.modelUrl)!);
    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    const height = bounds.max.y - bounds.min.y;
    if (!Number.isFinite(height) || height <= 0) throw new Error(`Empty deep-water species model ${species.id}`);
    const scale = species.heightM / height;
    const animal = new THREE.Group();
    animal.name = id;
    animal.userData.species = species.id;
    animal.position.set(position.x, position.y, position.z);
    animal.rotation.y = heading;
    const body = new THREE.Group();
    body.scale.setScalar(scale);
    body.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    body.add(model);
    animal.add(body);
    group.add(animal);
  }
  return group;
}
