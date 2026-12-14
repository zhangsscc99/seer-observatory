import * as THREE from 'three';
import { PET_SPECIES, petName, type OwnedPet, type PetId, type WildPetId } from '../game/inventory.ts';
import type { BattleSide } from '../game/ocean-star-battle.ts';
import { BEIER, COMPANION, CompanionMotion, type CompanionArrival, type WildPet, type WildPetMotion } from '../game/ocean-star-pets.ts';
import {
  isOnWalkStep, OCEAN_STAR, supportHeightAt, terrainNormalAt, type CameraObstacleVolume, type OceanStarWorld, type Vec3,
} from '../game/ocean-star.ts';
import { LIYAYU } from '../game/space.ts';
import { createUnderwaterContactTextures } from './assets/ocean-star/contactShadow.ts';
import { loadOceanStarPet } from './assets/ocean-star/glb-loader.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import type { OceanStarMaterials } from './assets/ocean-star/materials.ts';
import { BattlePetMaterial, type BattlePetFrame } from './battle-pet-material.ts';
import { OceanStarPetNames } from './ocean-star-pet-names.ts';

const WHITE = new THREE.Color(0xffffff);
const PRESSED = new THREE.Color(1.8, 1.65, 1.40);
const HOVERED = new THREE.Color(1.3, 1.25, 1.15);

function copyPetMaterial(source: THREE.MeshToonMaterial): THREE.MeshToonMaterial {
  const copy = source.clone();
  copy.onBeforeCompile = source.onBeforeCompile;
  copy.customProgramCacheKey = source.customProgramCacheKey;
  return copy;
}

type PetBody = THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;
type CompanionForm = { geometry: PetBody['geometry']; material: PetBody['material']; battleMaterial: BattlePetMaterial };
interface WildBatch {
  readonly mesh: THREE.InstancedMesh<PetBody['geometry'], PetBody['material']>;
  readonly base: PetBody['material'];
  readonly fade: PetBody['material'];
  readonly battleMaterial: BattlePetMaterial;
  indices: number[];
}

export class OceanStarPets {
  readonly group = new THREE.Group();
  readonly follow: CompanionMotion;
  nameplates?: OceanStarPetNames;
  private companion?: PetBody;
  private opponent?: PetBody;
  private readonly batches = new Map<WildPetId, WildBatch>();
  private readonly companionForms: Map<PetId, CompanionForm>;
  private companionForm?: CompanionForm;
  private lead?: OwnedPet;
  private readonly retired = new Set<string>();
  private wildIndices: number[] = [];
  private roaming: WildPetMotion[] = [];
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
    readonly wild: readonly WildPet[],
    sharedCompanion?: OceanStarPets,
  ) {
    this.group.name = world.id === OCEAN_STAR.id ? 'ocean-star-pets' : 'deep-wildlife';
    this.follow = new CompanionMotion(world, obstacles);
    this.companion = sharedCompanion?.companion;
    this.companionForms = sharedCompanion?.companionForms ?? new Map();
    this.refreshWild();
  }

  private async loadCompanionForm(id: PetId): Promise<CompanionForm> {
    const asset = await loadOceanStarPet(id, this.materials);
    let form = this.companionForms.get(id);
    if (!form) {
      form = { geometry: asset.geometry, material: asset.material, battleMaterial: new BattlePetMaterial(copyPetMaterial(asset.material)) };
      this.companionForms.set(id, form);
    }
    return form;
  }

  async load(onProgress = () => {}): Promise<void> {
    const species = new Set(this.wild.map((entry) => entry.species));
    const results = await Promise.allSettled([
      (async () => {
        if (!this.companion) {
          const form = await this.loadCompanionForm('yanhuohou');
          const mesh = new THREE.Mesh(form.geometry, form.material);
          mesh.name = 'yanhuohou';
          mesh.scale.setScalar(COMPANION.height);
          mesh.layers.set(INSTANCE_PASS_LAYER.main);
          mesh.receiveShadow = true;
          this.group.add(mesh);
          this.companion = mesh;
          this.syncCompanion();
        }
        onProgress();
      })(),
      ...Array.from(species, async (id) => {
        if (!this.batches.has(id)) {
          const { geometry, material } = await this.loadCompanionForm(id);
          const capacity = this.wild.filter((entry) => entry.species === id).length;
          const mesh = new THREE.InstancedMesh(geometry, material, capacity);
          mesh.name = id;
          mesh.layers.set(INSTANCE_PASS_LAYER.main);
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          if (id === 'liyayu') mesh.morphTargetInfluences = [0];
          this.group.add(mesh);
          const fade = copyPetMaterial(material);
          fade.transparent = true;
          fade.depthWrite = false;
          fade.forceSinglePass = true;
          this.batches.set(id, { mesh, base: material, fade, battleMaterial: new BattlePetMaterial(copyPetMaterial(material)), indices: [] });
        }
        onProgress();
      }),
    ]);
    for (const item of results) if (item.status === 'rejected') throw item.reason;
    this.refreshWild();
    this.nameplates ??= new OceanStarPetNames(this.companion!, Array.from(this.batches, ([id, { mesh }]) =>
      ({ mesh, name: PET_SPECIES[id].name })));
    this.setCompanion(this.lead);
    if (!this.contact && this.world.id === OCEAN_STAR.id) {
      const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({
        map: createUnderwaterContactTextures().radial,
        transparent: true, opacity: 0.51, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      });
      this.contact = new THREE.InstancedMesh(geometry, material, this.wild.length + 1);
      this.contact.name = 'pet-contact-shadows';
      this.contact.layers.set(INSTANCE_PASS_LAYER.main);
      this.contact.frustumCulled = false;
      this.contact.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(this.contact);
    }
  }

  get companionHeight(): number {
    const species = this.lead?.species;
    return species === 'beier' ? BEIER.height : species === 'liyayu' ? LIYAYU.height : COMPANION.height;
  }

  private get companionScale(): number {
    return this.lead?.species === 'liyayu' ? LIYAYU.length : this.companionHeight;
  }

  get companionPet(): OwnedPet | undefined {
    return this.lead;
  }

  attachCompanion(): void {
    if (this.companion) this.group.add(this.companion);
  }

  setCompanion(lead: OwnedPet | undefined): void {
    this.lead = lead;
    if (!this.companion || this.companion.parent !== this.group) return;
    if (!lead) {
      this.companion.visible = false;
      return;
    }
    const form = this.companionForms.get(lead.species);
    if (!form) {
      this.companion.visible = false;
      void this.loadCompanionForm(lead.species).then(() => {
        if (this.lead?.species === lead.species) this.setCompanion(this.lead);
      }, () => {});
      return;
    }
    if (form !== this.companionForm || this.companion.geometry !== form.geometry) {
      this.companionForm = form;
      this.companion.name = lead.species === 'yanhuohou' ? lead.species : `companion-${lead.species}`;
      this.companion.geometry = form.geometry;
      this.companion.updateMorphTargets();
      this.companion.material = form.material;
      this.companion.scale.setScalar(this.companionScale);
    }
    this.nameplates?.setCompanionName(petName(lead));
  }

  getWildVisibility() {
    const visible = [...this.batches.values()].filter(({ mesh }) => mesh.visible);
    return {
      participant: this.opponent?.visible ? this.selected ?? null : null,
      others: visible.reduce((sum, { mesh }) => sum + mesh.count, 0),
      opacity: this.selected !== undefined ? visible[0]?.mesh.material.opacity ?? 0 : 0,
      live: this.wild.flatMap(({ id }, index) => this.retired.has(id) ? [] : [index]),
      pressed: this.pressed,
    };
  }

  pickWildPet(
    camera: THREE.PerspectiveCamera,
    ndc: THREE.Vector2,
    viewportHeight: number,
    touch: boolean,
    occluded: (from: THREE.Vector3, to: THREE.Vector3) => boolean,
  ): number | undefined {
    if (!this.batches.size || !this.group.visible || !this.group.parent?.visible || this.selected !== undefined) return;
    camera.updateMatrixWorld();
    this.pickRay.setFromCamera(ndc, camera);
    const ray = this.pickRay.ray;
    const halfFrustum = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    let best: number | undefined;
    let score = Infinity;
    for (const index of this.wildIndices) {
      const { species, motion: { position, home } } = this.wild[index];
      const center = this.pickCenter.copy(position).addScaledVector(this.up, home.height * 0.49);
      const depth = this.pickOffset.subVectors(center, ray.origin).dot(ray.direction);
      if (depth <= camera.near || depth >= camera.far) continue;
      const metersPerPixel = 2 * depth * halfFrustum / viewportHeight;
      const radius = Math.max(species === 'liyayu' ? LIYAYU.radius : home.height * 0.58, metersPerPixel * (touch ? 24 : 9));
      const miss = ray.distanceSqToPoint(center);
      const rank = miss / (radius * radius) + depth * 0.001;
      if (miss > radius * radius || rank >= score || occluded(ray.origin, center)) continue;
      best = index;
      score = rank;
    }
    return best;
  }

  highlightWildPet(index: number | undefined, pressed: boolean): void {
    this.highlighted = index;
    this.pressed = pressed ? index : undefined;
    this.syncWildColors();
  }

  beginEncounter(index: number): boolean {
    const pet = this.wild[index];
    const batch = pet && this.batches.get(pet.species);
    if (!batch || !this.companion || !this.lead || !this.companionForm || this.selected !== undefined ||
      this.companionForms.get(this.lead.species) !== this.companionForm || !this.wildIndices.includes(index)) return false;
    if (!this.opponent) {
      this.opponent = new THREE.Mesh(batch.mesh.geometry, batch.battleMaterial.material);
      this.opponent.layers.set(INSTANCE_PASS_LAYER.main);
      this.opponent.receiveShadow = true;
      this.group.add(this.opponent);
    }
    this.opponent.name = `battle-${pet.species}`;
    this.opponent.geometry = batch.mesh.geometry;
    this.opponent.updateMorphTargets();
    this.opponent.material = batch.battleMaterial.material;
    if (pet.species === 'liyayu') {
      const slot = batch.indices.indexOf(index);
      batch.mesh.getMatrixAt(slot, this.transform.matrix);
      this.transform.matrix.decompose(this.opponent.position, this.opponent.quaternion, this.opponent.scale);
      batch.mesh.getMorphAt(slot, this.opponent);
      this.nameplates?.setBattleParticipant(batch.mesh, this.opponent);
    }
    this.selected = index;
    this.companion.material = this.companionForm.battleMaterial.material;
    this.companion.visible = this.opponent.visible = true;
    this.refreshWild();
    return true;
  }

  retireParticipant(): void {
    if (this.selected === undefined) return;
    this.retired.add(this.wild[this.selected].id);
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
    const { species, motion: { home, pitch, roll, tuck, tailBend } } = this.wild[this.selected];
    const batch = this.batches.get(species)!;
    const opponent = this.opponent!;
    const companion = this.companion!;
    opponent.position.copy(enemy);
    opponent.rotation.set(pitch * (1 - staged), enemyHeading, roll * (1 - staged), 'YXZ');
    const scale = species === 'liyayu' ? LIYAYU.length : home.height;
    const crouch = species === 'liyayu' ? 1 : 1 - 0.16 * tuck * (1 - staged);
    opponent.scale.set(scale, scale * crouch, scale);
    if (tailBend !== undefined) opponent.morphTargetInfluences![0] = tailBend * (1 - staged);
    companion.position.copy(player);
    companion.rotation.set(this.follow.pitch * (1 - staged), playerHeading, 0, 'YXZ');
    const companionScale = this.companionScale;
    companion.scale.setScalar(companionScale);
    const { caster, target } = effects ?? {};
    if (caster) {
      companion.rotation.x += caster.pitch;
      companion.rotation.z += caster.roll;
      companion.scale.set(companionScale * caster.width, companionScale * caster.height, companionScale * caster.stretch);
    }
    if (target) {
      opponent.rotation.x += target.pitch;
      opponent.rotation.z += target.roll;
      opponent.scale.set(scale * target.width, opponent.scale.y * target.height, scale * target.stretch);
    }
    this.flashBody(companion.material, this.companionForm!.material, hitSide === 'player' ? flash : 0);
    this.flashBody(opponent.material, batch.base, target?.flash ?? (hitSide === 'enemy' ? flash : 0));
    this.companionForm!.battleMaterial.update(caster);
    batch.battleMaterial.update(target, effects?.time, effects?.contactAge, effects?.contactLights);

    for (const { mesh, fade, base, indices } of this.batches.values()) {
      fade.opacity = otherOpacity;
      mesh.material = otherOpacity < 1 ? fade : base;
      mesh.count = otherOpacity > 0 ? indices.length : 0;
      mesh.visible = mesh.count > 0;
    }
    this.syncContactShadows(otherOpacity, target?.dissolve);
  }

  endEncounter(): void {
    if (this.selected === undefined) return;
    this.opponentBattleMaterial?.update();
    this.selected = undefined;
    this.opponent!.visible = false;
    this.nameplates?.setBattleParticipant();
    this.companion!.material = this.companionForm!.material;
    this.companion!.scale.setScalar(this.companionScale);
    this.companionForm!.battleMaterial.update();
    for (const { mesh, base } of this.batches.values()) mesh.material = base;
    this.refreshWild();
    this.syncCompanion();
    this.syncContactShadows();
  }

  battleBodies(): readonly PetBody[] {
    return this.selected === undefined ? [] : [this.companion!, this.opponent!];
  }

  get opponentBattleMaterial(): BattlePetMaterial | undefined {
    if (this.selected === undefined) return;
    return this.batches.get(this.wild[this.selected].species)?.battleMaterial;
  }

  private flashBody(body: THREE.MeshToonMaterial, base: THREE.MeshToonMaterial, flash: number): void {
    body.emissive.copy(base.emissive).lerp(WHITE, 0.68 * flash);
    body.emissiveIntensity = base.emissiveIntensity + 1.15 * flash;
  }

  showCompanion(visible: boolean): void {
    if (this.companion) this.companion.visible = visible && Boolean(this.lead && this.companionForms.has(this.lead.species));
  }

  resetCompanion(hero: Vec3, heading: number, arrival?: CompanionArrival): void {
    this.follow.reset(hero, heading, arrival);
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
    const follows = Boolean(this.lead);
    const constrainedHero = follows ? this.follow.update(hero, heading, dt, grounded) : undefined;
    this.syncCompanion();
    for (const motion of this.roaming) {
      motion.update(constrainedHero ?? hero, dt, this.world, this.obstacles, this.roaming, follows ? this.follow.position : undefined);
    }
    for (const batch of this.batches.values()) this.syncWild(batch);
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
    this.wildIndices = this.wild.flatMap(({ id }, index) => index !== this.selected && !this.retired.has(id) ? [index] : []);
    this.roaming = this.wildIndices.map((index) => this.wild[index].motion);
    for (const [id, batch] of this.batches) {
      batch.indices = this.wildIndices.filter((index) => this.wild[index].species === id);
      batch.mesh.count = batch.indices.length;
      batch.mesh.visible = batch.mesh.count > 0;
      this.syncWild(batch);
    }
    this.syncWildColors();
  }

  private syncWild({ mesh, indices }: WildBatch): void {
    indices.forEach((index, slot) => {
      const { species, motion: { position, home, pitch, heading, roll, tuck, tailBend } } = this.wild[index];
      this.transform.position.copy(position);
      this.transform.rotation.set(pitch, heading, roll, 'YXZ');
      if (species === 'liyayu') {
        this.transform.scale.setScalar(LIYAYU.length);
        mesh.morphTargetInfluences![0] = tailBend ?? 0;
        mesh.setMorphAt(slot, mesh);
      } else {
        this.transform.scale.set(home.height, home.height * (1 - 0.16 * tuck), home.height);
      }
      this.transform.updateMatrix();
      mesh.setMatrixAt(slot, this.transform.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
  }

  private syncWildColors(): void {
    for (const { mesh, indices } of this.batches.values()) {
      indices.forEach((index, slot) => {
        const color = index !== this.highlighted ? WHITE : index === this.pressed ? PRESSED : HOVERED;
        mesh.setColorAt(slot, color);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private syncContactShadows(otherOpacity = 1, dissolve = 0): void {
    if (!this.contact) return;
    let slot = 0;
    if (otherOpacity > 0) {
      for (const index of this.wildIndices) {
        const pet = this.wild[index].motion;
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
