import * as THREE from 'three';
import { COMPANION, CompanionMotion } from '../game/ocean-star-pets.ts';
import { supportHeightAt, type CameraObstacleVolume, type OceanStarWorld, type Vec3 } from '../game/ocean-star.ts';
import { loadOceanStarPet } from './assets/ocean-star/glb-loader.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import type { OceanStarMaterials } from './assets/ocean-star/materials.ts';

export const OCEAN_STAR_PET_ASSET_COUNT = 2;

export class OceanStarPets {
  readonly group = new THREE.Group();
  readonly follow: CompanionMotion;
  private companion?: THREE.Mesh;
  private wild?: THREE.Mesh;

  constructor(
    private readonly world: OceanStarWorld,
    private readonly materials: OceanStarMaterials,
    obstacles: readonly CameraObstacleVolume[],
  ) {
    this.group.name = 'ocean-star-pets';
    this.follow = new CompanionMotion(world, obstacles);
  }

  async load(onProgress: () => void): Promise<void> {
    const { x, z } = this.world.spawn;
    const results = await Promise.allSettled([
      (async () => {
        if (!this.companion) {
          const asset = await loadOceanStarPet('yanhuohou', this.materials);
          const mesh = new THREE.Mesh(asset.geometry, asset.material);
          mesh.name = asset.id;
          mesh.scale.setScalar(COMPANION.height);
          mesh.layers.set(INSTANCE_PASS_LAYER.main);
          mesh.receiveShadow = true;
          this.group.add(mesh);
          this.companion = mesh;
          this.syncCompanion();
        }
        onProgress();
      })(),
      (async () => {
        if (!this.wild) {
          const asset = await loadOceanStarPet('beier', this.materials);
          const mesh = new THREE.Mesh(asset.geometry, asset.material);
          const homeX = x - 0.9;
          const homeZ = z - 2;
          mesh.name = asset.id;
          mesh.scale.setScalar(0.53);
          mesh.position.set(homeX, supportHeightAt(homeX, homeZ, this.world), homeZ);
          mesh.layers.set(INSTANCE_PASS_LAYER.main);
          mesh.receiveShadow = true;
          this.group.add(mesh);
          this.wild = mesh;
        }
        onProgress();
      })(),
    ]);
    for (const item of results) if (item.status === 'rejected') throw item.reason;
  }

  showCompanion(visible: boolean): void {
    if (this.companion) this.companion.visible = visible;
  }

  resetCompanion(hero: Vec3, heading: number): void {
    this.follow.reset(hero, heading);
    this.syncCompanion();
  }

  updateCompanion(hero: Vec3, heading: number, dt: number): void {
    this.follow.update(hero, heading, dt);
    this.syncCompanion();
  }

  private syncCompanion(): void {
    if (!this.companion) return;
    const { position, heading, pitch } = this.follow;
    this.companion.position.copy(position);
    this.companion.rotation.set(pitch, heading, 0, 'YXZ');
  }
}
