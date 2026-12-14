import { PET_SPECIES, type WildPetId } from './inventory.ts';
import { LiyayuMotion } from './liyayu-motion.ts';
import { petVolumeIsClear, type WildPet, type WildPetMotion } from './ocean-star-pets.ts';
import { maxSupportHeightAround, type CameraObstacleVolume, type OceanStarWorld, type Vec3 } from './ocean-star.ts';
import { angleDelta, clamp, damp } from './rng.ts';
import { DEEP_WATER, DEEP_WILD_SLOTS, LIYAYU } from './space.ts';

export type DeepWildHabitat = (typeof DEEP_WILD_SLOTS)[number]['habitat'];

interface DeepWildSpecies {
  readonly id: WildPetId;
  readonly heightM: number;
  readonly habitats: readonly DeepWildHabitat[];
}

const speciesById = new Map<WildPetId, DeepWildSpecies>();
const habitats = new Set(DEEP_WILD_SLOTS.map((slot) => slot.habitat));

/** Register a species before the first deep-water scene load. */
export function registerDeepWildSpecies(species: DeepWildSpecies): () => void {
  const { id, heightM } = species;
  if (!Object.hasOwn(PET_SPECIES, id) || !('wildLevels' in PET_SPECIES[id]) || speciesById.has(id) ||
      !Number.isFinite(heightM) || heightM <= 0 || !species.habitats.length ||
      species.habitats.some((habitat) => !habitats.has(habitat))) {
    throw new RangeError(`Invalid or duplicate deep-water species ${id}`);
  }
  const entry = { ...species, habitats: [...species.habitats] };
  speciesById.set(id, entry);
  return () => {
    if (speciesById.get(id) === entry) speciesById.delete(id);
  };
}

registerDeepWildSpecies({ id: 'liyayu', heightM: LIYAYU.height, habitats: ['shelf', 'ruins'] });

export function buildDeepWildSpawns(world: OceanStarWorld): WildPet[] {
  if (world.id !== DEEP_WATER.id) return [];
  const species = [...speciesById.values()];
  const next = { shelf: 0, ruins: 0, rift: 0 };
  return DEEP_WILD_SLOTS.flatMap(({ id, habitat, x, z, lift, heading }, index) => {
    const available = species.filter((entry) => entry.habitats.includes(habitat));
    if (!available.length) return [];
    const { id: speciesId, heightM } = available[next[habitat]++ % available.length];
    const [min, max] = PET_SPECIES[speciesId].wildLevels;
    const phase = index * 2.39996;
    return [{
      id: `${DEEP_WATER.id}:${id}:${speciesId}`,
      species: speciesId,
      level: min + index % (max - min + 1),
      motion: speciesId === 'liyayu'
        ? new LiyayuMotion(x, z, heading, phase, world)
        : new DeepSwimMotion({
          x, y: maxSupportHeightAround(x, z, heightM * 0.55, world) + lift, z, height: heightM, heading,
        }, phase),
    }];
  });
}

class DeepSwimMotion implements WildPetMotion {
  readonly position: Vec3;
  readonly radius: number;
  heading: number;
  pitch = 0;
  roll = 0;
  tuck = 0;
  retreating = false;

  constructor(readonly home: Vec3 & { height: number; heading: number }, private phase: number) {
    const { x, y, z, height, heading } = home;
    this.position = { x, y, z };
    this.radius = height * 0.55;
    this.heading = heading;
  }

  update(hero: Vec3, dt: number, world: OceanStarWorld, obstacles: readonly CameraObstacleVolume[],
    neighbors: readonly WildPetMotion[]): void {
    if (dt <= 0) return;
    const { home, position: pet, radius } = this;
    const away = Math.hypot(pet.x - hero.x, pet.z - hero.z);
    const distance = Math.hypot(away, pet.y + home.height * 0.5 - (hero.y + 0.63));
    this.retreating = distance < (this.retreating ? 2.65 : 1.95);
    this.tuck += (Number(this.retreating) - this.tuck) * damp(this.retreating ? 10 : 3, dt);
    this.phase += dt * (0.97 + this.tuck * 3.2);
    const phase = this.phase;
    const escape = away > 0.01 ? Math.atan2(pet.x - hero.x, pet.z - hero.z) : home.heading;
    const retreat = 1.25 * this.tuck;
    const dx = home.x + Math.sin(phase) * 0.43 + Math.sin(escape) * retreat - pet.x;
    const dz = home.z + Math.cos(phase * 0.78) * 0.36 + Math.cos(escape) * retreat - pet.z;
    const speed = 0.51 + 1.08 * this.tuck;
    const advance = Math.min(dt * 3, speed * dt / Math.max(0.001, Math.hypot(dx, dz)));
    const x = pet.x + dx * advance;
    const z = pet.z + dz * advance;
    const desiredY = home.y + Math.sin(phase * 0.68) * 0.17 + this.tuck * 0.29;
    const y = Math.max(maxSupportHeightAround(x, z, radius, world) + 0.24,
      pet.y + clamp(desiredY - pet.y, -speed * dt, speed * dt));
    if (Math.abs(y - pet.y) <= speed * dt + 1e-6 && petVolumeIsClear(x, y, z, radius, home.height, obstacles) &&
      neighbors.every((other) => other === this || y + home.height <= other.position.y ||
        other.position.y + other.home.height <= y ||
        Math.hypot(other.position.x - x, other.position.z - z) >= radius + other.radius)) {
      pet.x = x;
      pet.y = y;
      pet.z = z;
    }
    const facing = this.retreating ? escape : home.heading + Math.sin(phase * 0.72) * 0.55;
    this.heading += clamp(angleDelta(this.heading, facing) * damp(5, dt), -4 * dt, 4 * dt);
    this.pitch = Math.sin(phase) * 0.08 - this.tuck * 0.15;
    this.roll = Math.sin(phase * 1.9) * (0.11 + 0.08 * this.tuck);
  }
}
