import { supportHeightAt, type OceanStarWorld } from './ocean-star.ts';
import { DEEP_WATER, DEEP_WILD_SLOTS } from './space.ts';

export type DeepWildHabitat = (typeof DEEP_WILD_SLOTS)[number]['habitat'];

export interface DeepWildSpecies {
  readonly id: string;
  readonly modelUrl: string;
  readonly heightM: number;
  readonly habitats: readonly DeepWildHabitat[];
}

const speciesById = new Map<string, DeepWildSpecies>();
const habitats = new Set(DEEP_WILD_SLOTS.map((slot) => slot.habitat));

/** Register a species before the first deep-water scene load. */
export function registerDeepWildSpecies(species: DeepWildSpecies): () => void {
  const { id, modelUrl, heightM } = species;
  if (!/^[a-z][a-z0-9-]*$/.test(id) || speciesById.has(id) || !modelUrl.trim() ||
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

export function buildDeepWildSpawns(world: OceanStarWorld) {
  if (world.id !== DEEP_WATER.id) return [];
  const species = [...speciesById.values()];
  const next = { shelf: 0, ruins: 0, rift: 0 };
  return DEEP_WILD_SLOTS.flatMap(({ id, habitat, x, z, heading }) => {
    const available = species.filter((entry) => entry.habitats.includes(habitat));
    if (!available.length) return [];
    return [{
      id: `${DEEP_WATER.id}:${id}`,
      species: available[next[habitat]++ % available.length],
      position: { x, y: supportHeightAt(x, z, world), z },
      heading,
    }];
  });
}
