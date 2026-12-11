import * as THREE from 'three';
import { BeierMotion, buildBeierHomes, COMPANION, CompanionMotion } from '../game/ocean-star-pets.ts';
import {
  isOnWalkStep, OCEAN_STAR, supportHeightAt, terrainNormalAt, type CameraObstacleVolume, type OceanStarWorld, type Vec3,
} from '../game/ocean-star.ts';
import { createUnderwaterContactTextures } from './assets/ocean-star/contactShadow.ts';
import { loadOceanStarPet } from './assets/ocean-star/glb-loader.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import type { OceanStarMaterials } from './assets/ocean-star/materials.ts';
import { OceanStarPetNames } from './ocean-star-pet-names.ts';

export const OCEAN_STAR_PET_ASSET_COUNT = 2;

export function beierEncounterId(index: number): string {
  return `ocean-star:beier:${index}`;
}

export class OceanStarPets {
  readonly group = new THREE.Group();
  readonly follow: CompanionMotion;
  readonly beier: readonly BeierMotion[];
  nameplates?: OceanStarPetNames;
  private companion?: THREE.Mesh;
  private wild?: THREE.InstancedMesh;
  private fadingWild?: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;
  private contact?: THREE.InstancedMesh;
  private liveIndices: number[];
  private liveBeier: BeierMotion[];
  private encounter?: number;
  private companionWasVisible = true;
  private readonly captured = new Set<number>();
  private readonly pickRay = new THREE.Raycaster();
  private readonly pickCenter = new THREE.Vector3();
  private readonly pickSphere = new THREE.Sphere();
  private readonly tint = new THREE.Color();
  private readonly transform = new THREE.Object3D();
  private readonly surfaceNormal = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly companionView = new THREE.Matrix4();
  private readonly viewCorner = new THREE.Vector3();

  constructor(
    private readonly world: OceanStarWorld,
    private readonly materials: OceanStarMaterials,
    private readonly obstacles: readonly CameraObstacleVolume[],
  ) {
    this.group.name = 'ocean-star-pets';
    this.follow = new CompanionMotion(world, obstacles);
    this.beier = buildBeierHomes(world, obstacles).map((home) => new BeierMotion(home));
    this.liveBeier = [...this.beier];
    this.liveIndices = this.beier.map((_, i) => i);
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

          const material = asset.material.clone();
          material.onBeforeCompile = asset.material.onBeforeCompile;
          material.customProgramCacheKey = asset.material.customProgramCacheKey;
          material.transparent = true;
          material.depthWrite = false;
          material.forceSinglePass = true;
          this.fadingWild = new THREE.InstancedMesh(asset.geometry, material, this.beier.length - 1);
          this.fadingWild.name = 'beier-fading';
          this.fadingWild.layers.set(INSTANCE_PASS_LAYER.main);
          this.fadingWild.receiveShadow = true;
          this.fadingWild.frustumCulled = false;
          this.fadingWild.visible = false;
          this.group.add(this.fadingWild);
          this.tint.setRGB(1, 1, 1);
          for (let i = 0; i < this.beier.length; i++) mesh.setColorAt(i, this.tint);
          mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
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

  restoreCaptures(ids: readonly string[]): void {
    this.beier.forEach((_, index) => {
      if (ids.includes(beierEncounterId(index))) this.captured.add(index);
    });
    this.refreshLiveBeier();
    if (this.wild) this.syncWild();
  }

  private refreshLiveBeier(): void {
    this.liveIndices = this.beier.flatMap((_, i) => this.captured.has(i) ? [] : [i]);
    this.liveBeier = this.liveIndices.map((i) => this.beier[i]);
  }

  getBeierVisibility() {
    const participant = this.encounter !== undefined && this.wild?.count === 1 ? this.encounter : null;
    const others = (this.fadingWild?.visible ? this.fadingWild.count : 0) + (participant === null ? this.wild?.count ?? 0 : 0);
    return { participant, others, opacity: this.fadingWild?.visible ? this.fadingWild.material.opacity : 0, live: [...this.liveIndices] };
  }

  pickBeier(
    point: THREE.Vector2, camera: THREE.PerspectiveCamera, viewportHeight: number, touch: boolean,
    isVisible: (center: THREE.Vector3) => boolean,
  ): number | undefined {
    if (!this.wild?.visible || !this.group.visible || this.encounter !== undefined) return;
    camera.updateMatrixWorld();
    this.pickRay.setFromCamera(point, camera);
    const { ray } = this.pickRay;
    const metersPerPixel = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / viewportHeight;
    const hits: Array<{ index: number; score: number }> = [];
    for (const index of this.liveIndices) {
      const pet = this.beier[index];
      const center = this.pickCenter.copy(pet.position);
      center.y += pet.home.height * 0.48;
      const depth = this.viewCorner.subVectors(center, ray.origin).dot(ray.direction);
      if (depth <= camera.near || depth >= camera.far) continue;
      const radius = Math.max(pet.home.height * 0.66, metersPerPixel * depth * (touch ? 23 : 10));
      if (!ray.intersectsSphere(this.pickSphere.set(center, radius))) continue;
      hits.push({ index, score: ray.distanceSqToPoint(center) / (depth * depth) });
    }
    hits.sort((a, b) => a.score - b.score);
    return hits.find(({ index }) => {
      const pet = this.beier[index];
      const center = this.pickCenter.copy(pet.position);
      center.y += pet.home.height * 0.48;
      return isVisible(center);
    })?.index;
  }

  highlightBeier(index: number | undefined, pressed: boolean): void {
    if (!this.wild || this.encounter !== undefined) return;
    for (let slot = 0; slot < this.liveIndices.length; slot++) {
      const bright = this.liveIndices[slot] === index;
      this.tint.setRGB(bright ? 1.12 : 1, bright ? (pressed ? 1.65 : 1.38) : 1, bright ? (pressed ? 1.72 : 1.45) : 1);
      this.wild.setColorAt(slot, this.tint);
    }
    this.wild.instanceColor!.needsUpdate = true;
  }

  beginEncounter(index: number): boolean {
    if (!this.wild || this.encounter !== undefined || !this.liveIndices.includes(index)) return false;
    this.highlightBeier(undefined, false);
    this.encounter = index;
    const fading = this.fadingWild!;
    const others = this.liveIndices.filter((id) => id !== index);
    others.forEach((id, slot) => this.writeWild(fading, slot, this.beier[id]));
    fading.instanceMatrix.needsUpdate = true;
    fading.count = others.length;
    this.companionWasVisible = this.companion?.visible ?? true;
    this.showCompanion(false);
    return true;
  }

  showBattleFrame(opacity: number, position: Vec3, heading: number): void {
    if (this.encounter === undefined) return;
    const wild = this.wild!;
    const fading = this.fadingWild!;
    const contact = this.contact!;
    const pet = this.beier[this.encounter];
    fading.material.opacity = opacity;
    fading.visible = fading.count > 0 && opacity > 0;
    wild.count = this.captured.has(this.encounter) ? 0 : 1;
    let shadows = 0;
    if (wild.count) {
      this.writeWild(wild, 0, pet, position, heading);
      wild.instanceMatrix.needsUpdate = true;
      this.setContactShadow(shadows++, position, pet.home.height * 1.72);
    }
    if (fading.visible) {
      for (const id of this.liveIndices) {
        if (id === this.encounter) continue;
        const other = this.beier[id];
        this.setContactShadow(shadows++, other.position, other.home.height * 1.72 * Math.sqrt(opacity));
      }
    }
    contact.count = shadows;
    contact.instanceMatrix.needsUpdate = true;
  }

  endEncounter(): void {
    this.encounter = undefined;
    this.fadingWild!.visible = false;
    this.showCompanion(this.companionWasVisible);
    this.syncWild();
    this.syncContacts();
  }

  captureParticipant(): void {
    if (this.encounter === undefined) return;
    this.captured.add(this.encounter);
    this.refreshLiveBeier();
    this.wild!.count = 0;
  }

  resetCompanion(hero: Vec3, heading: number): void {
    this.follow.reset(hero, heading);
    this.syncCompanion();
  }

  frameCompanion(camera: THREE.PerspectiveCamera, hero: Vec3, fov: number, near: number) {
    const pet = this.companion;
    const box = pet?.geometry.boundingBox;
    if (!pet?.visible || !box) return { fov, filmOffset: 0, fits: true };
    camera.updateMatrixWorld();
    pet.updateWorldMatrix(true, false);
    this.companionView.multiplyMatrices(camera.matrixWorldInverse, pet.matrixWorld);
    let left = Infinity;
    let right = -Infinity;
    let vertical = 0;
    for (let i = 0; i < 8; i++) {
      const p = this.viewCorner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      p.applyMatrix4(this.companionView);
      if (-p.z <= near) return { fov, filmOffset: 0, fits: false };
      left = Math.min(left, p.x / -p.z);
      right = Math.max(right, p.x / -p.z);
      vertical = Math.max(vertical, Math.abs(p.y / p.z));
    }
    const heroCenter = this.viewCorner.copy(hero).addScaledVector(this.up, OCEAN_STAR.heroVisualHeight * 0.5);
    heroCenter.applyMatrix4(camera.matrixWorldInverse);
    const heroDepth = Math.max(near, -heroCenter.z - OCEAN_STAR.playerRadius);
    left = Math.min(left, (heroCenter.x - OCEAN_STAR.playerRadius) / heroDepth);
    right = Math.max(right, (heroCenter.x + OCEAN_STAR.playerRadius) / heroDepth);

    // Fit both silhouettes after the spring arm has shortened or moved sideways around a wall.
    // Shift the projection only as far as needed so the solved camera pose stays continuous.
    const margin = 0.94;
    const aspect = camera.aspect;
    const halfHeight = Math.min(Math.tan(44 * Math.PI / 180), Math.max(
      Math.tan(fov * Math.PI / 360), vertical / margin, (right - left) / (2 * aspect * margin),
    ));
    const halfWidth = halfHeight * aspect * margin;
    const shift = right - left > 2 * halfWidth + 1e-6
      ? (left + right) * 0.5
      : THREE.MathUtils.clamp(0, right - halfWidth, left + halfWidth);
    const fits = vertical <= halfHeight && Math.max(right - shift, shift - left) <= halfHeight * aspect;
    return { fov: Math.atan(halfHeight) * 360 / Math.PI, filmOffset: shift * camera.getFilmWidth(), fits };
  }

  update(hero: Vec3, heading: number, dt: number, grounded: boolean): Vec3 | undefined {
    const constrainedHero = this.follow.update(hero, heading, dt, grounded);
    this.syncCompanion();
    if (this.wild) {
      for (const motion of this.liveBeier) motion.update(constrainedHero ?? hero, dt, this.world, this.obstacles, this.liveBeier, this.follow.position);
      this.syncWild();
    }
    this.syncContacts();
    return constrainedHero;
  }

  private syncCompanion(): void {
    if (!this.companion) return;
    const { position, heading, pitch } = this.follow;
    this.companion.position.copy(position);
    this.companion.rotation.set(pitch, heading, 0, 'YXZ');
  }

  private syncWild(): void {
    const mesh = this.wild!;
    this.liveBeier.forEach((pet, i) => this.writeWild(mesh, i, pet));
    mesh.count = this.liveBeier.length;
    mesh.instanceMatrix.needsUpdate = true;
  }

  private writeWild(
    mesh: THREE.InstancedMesh, slot: number, pet: BeierMotion, position = pet.position, heading = pet.heading,
  ): void {
    this.transform.position.copy(position);
    this.transform.rotation.set(pet.pitch, heading, pet.roll, 'YXZ');
    const height = pet.home.height;
    this.transform.scale.set(height, height * (1 - 0.16 * pet.tuck), height);
    this.transform.updateMatrix();
    mesh.setMatrixAt(slot, this.transform.matrix);
  }

  private syncContacts(): void {
    if (!this.contact) return;
    this.liveBeier.forEach((pet, index) => this.setContactShadow(index, pet.position, pet.home.height * 1.72));
    this.setContactShadow(this.liveBeier.length, this.follow.position, this.companion?.visible ? 0.98 : 0);
    this.contact.count = this.liveBeier.length + 1;
    this.contact.instanceMatrix.needsUpdate = true;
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
