import * as THREE from 'three';
import { petName, type OwnedPet, type PetId } from '../game/inventory.ts';
import type { BattleSide } from '../game/ocean-star-battle.ts';
import { BEIER, BeierMotion, buildBeierHomes, COMPANION, CompanionMotion } from '../game/ocean-star-pets.ts';
import {
  isOnWalkStep, OCEAN_STAR, supportHeightAt, terrainNormalAt, type CameraObstacleVolume, type OceanStarWorld, type Vec3,
} from '../game/ocean-star.ts';
import { createUnderwaterContactTextures } from './assets/ocean-star/contactShadow.ts';
import { loadOceanStarPet } from './assets/ocean-star/glb-loader.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import type { OceanStarMaterials } from './assets/ocean-star/materials.ts';
import { BattlePetMaterial, type BattlePetFrame } from './battle-pet-material.ts';
import { OceanStarPetNames } from './ocean-star-pet-names.ts';

export const OCEAN_STAR_PET_ASSET_COUNT = 2;

const WHITE = new THREE.Color(0xffffff);
const PRESSED = new THREE.Color(1.8, 1.65, 1.40);
const HOVERED = new THREE.Color(1.3, 1.25, 1.15);

export function beierEncounterId(index: number): string {
  return `ocean-star:beier:${index}`;
}

function copyPetMaterial(source: THREE.MeshToonMaterial): THREE.MeshToonMaterial {
  const copy = source.clone();
  copy.onBeforeCompile = source.onBeforeCompile;
  copy.customProgramCacheKey = source.customProgramCacheKey;
  return copy;
}

type PetBody = THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;
type CompanionForm = { geometry: PetBody['geometry']; material: PetBody['material']; battleMaterial: BattlePetMaterial };

export class OceanStarPets {
  readonly group = new THREE.Group();
  readonly follow: CompanionMotion;
  readonly beier: readonly BeierMotion[];
  nameplates?: OceanStarPetNames;
  private companion?: PetBody;
  private opponent?: PetBody;
  private wild?: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;
  private opponentBattleMaterial?: BattlePetMaterial;
  private readonly companionForms = new Map<PetId, CompanionForm>();
  private companionForm?: CompanionForm;
  private lead?: OwnedPet;
  private wildMaterial?: THREE.MeshToonMaterial;
  private wildFade?: THREE.MeshToonMaterial;
  private readonly retired = new Set<string>();
  private wildIndices: number[] = [];
  private roaming: BeierMotion[] = [];
  private selected?: number;
  private highlighted?: number;
  private pressed?: number;
  private readonly pickRay = new THREE.Raycaster();
  private readonly pickCenter = new THREE.Vector3();
  private readonly pickOffset = new THREE.Vector3();
  private contact?: THREE.InstancedMesh;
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
    this.refreshWild();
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
          this.companionForms.set('yanhuohou', { ...asset, battleMaterial: new BattlePetMaterial(copyPetMaterial(asset.material)) });
          this.syncCompanion();
        }
        onProgress();
      })(),
      (async () => {
        if (!this.wild) {
          const asset = await loadOceanStarPet('beier', this.materials);
          this.companionForms.set('beier', { ...asset, battleMaterial: new BattlePetMaterial(copyPetMaterial(asset.material)) });
          const mesh = new THREE.InstancedMesh(asset.geometry, asset.material, this.beier.length);
          mesh.name = asset.id;
          mesh.layers.set(INSTANCE_PASS_LAYER.main);
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          this.group.add(mesh);
          this.wild = mesh;
          this.wildMaterial = asset.material;
          this.wildFade = copyPetMaterial(asset.material);
          this.wildFade.transparent = true;
          this.wildFade.depthWrite = false;
          this.wildFade.forceSinglePass = true;
          this.opponentBattleMaterial = new BattlePetMaterial(copyPetMaterial(asset.material));
          this.opponent = new THREE.Mesh(asset.geometry, this.opponentBattleMaterial.material);
          this.opponent.name = 'battle-beier';
          this.opponent.layers.set(INSTANCE_PASS_LAYER.main);
          this.opponent.receiveShadow = true;
          this.opponent.visible = false;
          this.group.add(this.opponent);
          this.refreshWild();
        }
        onProgress();
      })(),
    ]);
    for (const item of results) if (item.status === 'rejected') throw item.reason;
    this.nameplates ??= new OceanStarPetNames(this.companion!, this.wild!);
    this.setCompanion(this.lead);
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

  get companionHeight(): number {
    return this.lead?.species === 'beier' ? BEIER.height : COMPANION.height;
  }

  setCompanion(lead: OwnedPet | undefined): void {
    this.lead = lead;
    if (!this.companion) return;
    if (!lead) {
      this.companion.visible = false;
      return;
    }
    const form = this.companionForms.get(lead.species);
    if (form && form !== this.companionForm) {
      this.companionForm = form;
      this.companion.name = lead.species === 'beier' ? 'companion-beier' : lead.species;
      this.companion.geometry = form.geometry;
      this.companion.material = form.material;
      this.companion.scale.setScalar(this.companionHeight);
    }
    this.nameplates?.setCompanionName(petName(lead));
  }

  getBeierVisibility() {
    return {
      participant: this.opponent?.visible ? this.selected ?? null : null,
      others: this.wild?.visible ? this.wild.count : 0,
      opacity: this.selected !== undefined && this.wild?.visible ? this.wild.material.opacity : 0,
      live: this.beier.flatMap((_, index) => this.retired.has(beierEncounterId(index)) ? [] : [index]),
      pressed: this.pressed,
    };
  }

  pickBeier(
    camera: THREE.PerspectiveCamera,
    ndc: THREE.Vector2,
    viewportHeight: number,
    touch: boolean,
    occluded: (from: THREE.Vector3, to: THREE.Vector3) => boolean,
  ): number | undefined {
    if (!this.wild?.visible || !this.group.visible || !this.group.parent?.visible || this.selected !== undefined) return;
    camera.updateMatrixWorld();
    this.pickRay.setFromCamera(ndc, camera);
    const ray = this.pickRay.ray;
    const halfFrustum = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    let best: number | undefined;
    let score = Infinity;
    for (const index of this.wildIndices) {
      const { position, home } = this.beier[index];
      const center = this.pickCenter.copy(position).addScaledVector(this.up, home.height * 0.49);
      const depth = this.pickOffset.subVectors(center, ray.origin).dot(ray.direction);
      if (depth <= camera.near || depth >= camera.far) continue;
      const metersPerPixel = 2 * depth * halfFrustum / viewportHeight;
      const radius = Math.max(home.height * 0.58, metersPerPixel * (touch ? 24 : 9));
      const miss = ray.distanceSqToPoint(center);
      const rank = miss / (radius * radius) + depth * 0.001;
      if (miss > radius * radius || rank >= score || occluded(ray.origin, center)) continue;
      best = index;
      score = rank;
    }
    return best;
  }

  highlightBeier(index: number | undefined, pressed: boolean): void {
    this.highlighted = index;
    this.pressed = pressed ? index : undefined;
    this.syncWildColors();
  }

  beginEncounter(index: number): boolean {
    if (!this.opponent || !this.companion || !this.companionForm || this.selected !== undefined || !this.wildIndices.includes(index)) return false;
    this.selected = index;
    this.companion.material = this.companionForm.battleMaterial.material;
    this.companion.visible = this.opponent.visible = true;
    this.refreshWild();
    return true;
  }

  retireParticipant(): void {
    if (this.selected === undefined) return;
    this.retired.add(beierEncounterId(this.selected));
    this.opponent!.visible = false;
  }

  showBattleFrame(
    otherOpacity: number,
    player: THREE.Vector3,
    playerHeading: number,
    enemy: THREE.Vector3,
    enemyHeading: number,
    staged: number,
    hitSide: BattleSide | undefined,
    flash: number,
    effects?: BattlePetFrame,
  ): void {
    if (this.selected === undefined) return;
    const { home, pitch, roll, tuck } = this.beier[this.selected];
    const opponent = this.opponent!;
    const companion = this.companion!;
    opponent.position.copy(enemy);
    opponent.rotation.set(pitch * (1 - staged), enemyHeading, roll * (1 - staged), 'YXZ');
    opponent.scale.set(home.height, home.height * (1 - 0.16 * tuck * (1 - staged)), home.height);
    companion.position.copy(player);
    companion.rotation.set(this.follow.pitch * (1 - staged), playerHeading, 0, 'YXZ');
    const companionHeight = this.companionHeight;
    companion.scale.setScalar(companionHeight);
    const { caster, target } = effects ?? {};
    if (caster) {
      companion.rotation.x += caster.pitch;
      companion.rotation.z += caster.roll;
      companion.scale.set(companionHeight * caster.width, companionHeight * caster.height, companionHeight * caster.stretch);
    }
    if (target) {
      opponent.rotation.x += target.pitch;
      opponent.rotation.z += target.roll;
      opponent.scale.set(home.height * target.width, opponent.scale.y * target.height, home.height * target.stretch);
    }
    this.flashBody(companion.material, this.companionForm!.material, hitSide === 'player' ? flash : 0);
    this.flashBody(opponent.material, this.wildMaterial!, target?.flash ?? (hitSide === 'beier' ? flash : 0));
    this.companionForm!.battleMaterial.update(caster);
    this.opponentBattleMaterial!.update(target, effects?.time, effects?.contactAge, effects?.contactLights);

    const wild = this.wild!;
    this.wildFade!.opacity = otherOpacity;
    wild.material = otherOpacity < 1 ? this.wildFade! : this.wildMaterial!;
    wild.count = otherOpacity > 0 ? this.wildIndices.length : 0;
    wild.visible = wild.count > 0;
    this.syncContactShadows(otherOpacity, target?.dissolve);
  }

  endEncounter(): void {
    if (this.selected === undefined) return;
    this.selected = undefined;
    this.opponent!.visible = false;
    this.companion!.material = this.companionForm!.material;
    this.companion!.scale.setScalar(this.companionHeight);
    this.companionForm!.battleMaterial.update();
    this.opponentBattleMaterial!.update();
    this.wild!.material = this.wildMaterial!;
    this.refreshWild();
    this.syncCompanion();
    this.syncContactShadows();
  }

  battleBodies(): readonly PetBody[] {
    return this.selected === undefined ? [] : [this.companion!, this.opponent!];
  }

  private flashBody(body: THREE.MeshToonMaterial, base: THREE.MeshToonMaterial, flash: number): void {
    body.emissive.copy(base.emissive).lerp(WHITE, 0.68 * flash);
    body.emissiveIntensity = base.emissiveIntensity + 1.15 * flash;
  }

  showCompanion(visible: boolean): void {
    if (this.companion) this.companion.visible = visible && Boolean(this.lead);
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
    const constrainedHero = this.lead ? this.follow.update(hero, heading, dt, grounded) : undefined;
    this.syncCompanion();
    if (this.wild) {
      for (const motion of this.roaming) {
        motion.update(constrainedHero ?? hero, dt, this.world, this.obstacles, this.roaming, this.lead ? this.follow.position : undefined);
      }
      this.syncWild();
    }
    this.syncContactShadows();
    return constrainedHero;
  }

  private syncCompanion(): void {
    if (!this.companion) return;
    const { position, heading, pitch } = this.follow;
    this.companion.position.copy(position);
    this.companion.rotation.set(pitch, heading, 0, 'YXZ');
  }

  private refreshWild(): void {
    this.wildIndices = this.beier.flatMap((_, index) =>
      index !== this.selected && !this.retired.has(beierEncounterId(index)) ? [index] : []);
    this.roaming = this.wildIndices.map((index) => this.beier[index]);
    if (this.wild) {
      this.wild.count = this.wildIndices.length;
      this.wild.visible = this.wild.count > 0;
      this.syncWild();
      this.syncWildColors();
    }
  }

  private syncWild(): void {
    const mesh = this.wild!;
    this.wildIndices.forEach((index, slot) => {
      const { position, home, pitch, heading, roll, tuck } = this.beier[index];
      this.transform.position.copy(position);
      this.transform.rotation.set(pitch, heading, roll, 'YXZ');
      this.transform.scale.set(home.height, home.height * (1 - 0.16 * tuck), home.height);
      this.transform.updateMatrix();
      mesh.setMatrixAt(slot, this.transform.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  private syncWildColors(): void {
    const mesh = this.wild;
    if (!mesh) return;
    this.wildIndices.forEach((index, slot) => {
      const color = index !== this.highlighted ? WHITE : index === this.pressed ? PRESSED : HOVERED;
      mesh.setColorAt(slot, color);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private syncContactShadows(otherOpacity = 1, dissolve = 0): void {
    if (!this.contact) return;
    let slot = 0;
    if (otherOpacity > 0) {
      for (const index of this.wildIndices) {
        const pet = this.beier[index];
        this.setContactShadow(slot++, pet.position, pet.home.height * 1.72 * otherOpacity);
      }
    }
    if (this.opponent?.visible && dissolve < 1) {
      this.setContactShadow(slot++, this.opponent.position, this.opponent.scale.x * 1.72 * (1 - dissolve));
    }
    if (this.companion?.visible) this.setContactShadow(slot++, this.companion.position, 0.98);
    this.contact.count = slot;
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
