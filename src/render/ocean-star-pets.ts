import * as THREE from 'three';
import { BeierMotion, buildBeierHomes, COMPANION, CompanionMotion } from '../game/ocean-star-pets.ts';
import {
  isOnWalkStep, supportHeightAt, terrainNormalAt, type CameraObstacleVolume, type OceanStarWorld, type Vec3,
} from '../game/ocean-star.ts';
import { createUnderwaterContactTextures } from './assets/ocean-star/contactShadow.ts';
import { loadOceanStarPet } from './assets/ocean-star/glb-loader.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import type { OceanStarMaterials } from './assets/ocean-star/materials.ts';
import { OceanStarPetNames } from './ocean-star-pet-names.ts';

export const OCEAN_STAR_PET_ASSET_COUNT = 2;

export class OceanStarPets {
  readonly group = new THREE.Group();
  readonly follow: CompanionMotion;
  readonly beier: readonly BeierMotion[];
  nameplates?: OceanStarPetNames;
  private companion?: THREE.Mesh;
  private wild?: THREE.InstancedMesh;
  private contact?: THREE.InstancedMesh;
  private readonly transform = new THREE.Object3D();
  private readonly surfaceNormal = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly world: OceanStarWorld,
    private readonly materials: OceanStarMaterials,
    private readonly obstacles: readonly CameraObstacleVolume[],
  ) {
    this.group.name = 'ocean-star-pets';
    this.follow = new CompanionMotion(world, obstacles);
    this.beier = buildBeierHomes(world, obstacles).map((home) => new BeierMotion(home));
  }

  async load(onProgress: () => void): Promise<void> {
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
          const mesh = new THREE.InstancedMesh(asset.geometry, asset.material, this.beier.length);
          mesh.name = asset.id;
          mesh.layers.set(INSTANCE_PASS_LAYER.main);
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          this.group.add(mesh);
          this.wild = mesh;
          this.syncWild();
        }
        onProgress();
      })(),
    ]);
    for (const item of results) if (item.status === 'rejected') throw item.reason;
    this.nameplates ??= new OceanStarPetNames(this.companion!, this.wild!);
    if (!this.contact) {
      const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({
        map: createUnderwaterContactTextures().radial,
        transparent: true, opacity: 0.51, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      });
      this.contact = new THREE.InstancedMesh(geometry, material, this.beier.length + 1);
      this.contact.name = 'pet-contact-shadows';
      this.contact.layers.set(INSTANCE_PASS_LAYER.main);
      this.contact.frustumCulled = false;
      this.contact.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(this.contact);
    }
  }

  showCompanion(visible: boolean): void {
    if (this.companion) this.companion.visible = visible;
  }

  resetCompanion(hero: Vec3, heading: number): void {
    this.follow.reset(hero, heading);
    this.syncCompanion();
  }

  update(hero: Vec3, heading: number, dt: number): void {
    this.follow.update(hero, heading, dt);
    this.syncCompanion();
    if (this.wild) {
      for (const motion of this.beier) motion.update(hero, dt, this.world, this.obstacles, this.beier, this.follow.position);
      this.syncWild();
    }
    if (this.contact) {
      this.beier.forEach((pet, index) => this.setContactShadow(index, pet.position, pet.home.height * 1.72));
      this.setContactShadow(this.beier.length, this.follow.position, this.companion?.visible ? 0.98 : 0);
      this.contact.instanceMatrix.needsUpdate = true;
    }
  }

  private syncCompanion(): void {
    if (!this.companion) return;
    const { position, heading, pitch } = this.follow;
    this.companion.position.copy(position);
    this.companion.rotation.set(pitch, heading, 0, 'YXZ');
  }

  private syncWild(): void {
    const mesh = this.wild!;
    for (let i = 0; i < this.beier.length; i++) {
      const { position, home, pitch, heading, roll, tuck } = this.beier[i];
      this.transform.position.copy(position);
      this.transform.rotation.set(pitch, heading, roll, 'YXZ');
      this.transform.scale.set(home.height, home.height * (1 - 0.16 * tuck), home.height);
      this.transform.updateMatrix();
      mesh.setMatrixAt(i, this.transform.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private setContactShadow(index: number, position: Vec3, size: number): void {
    const { x, y, z } = position;
    const floor = supportHeightAt(x, z, this.world);
    const fade = Math.max(0, 1 - (y - floor) / 1.28);
    this.transform.position.set(x, floor + 0.026, z);
    this.surfaceNormal.copy(isOnWalkStep(x, z, this.world) ? this.up : terrainNormalAt(x, z, this.world));
    this.transform.quaternion.setFromUnitVectors(this.up, this.surfaceNormal);
    this.transform.scale.set(size * fade, 1, size * fade * 0.88);
    this.transform.updateMatrix();
    this.contact!.setMatrixAt(index, this.transform.matrix);
  }
}
