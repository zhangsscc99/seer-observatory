import {
  buildOceanStarWorld, OCEAN_STAR, WORLD_EXPANSION_SPEC, type OceanStarSceneId, type OceanStarWorld,
} from './ocean-star.ts';
import { buildDeepWaterWorld, DEEP_WATER } from './space.ts';

/** Scene registry shared by callers and the world builder. */
export const OCEAN_STAR_SCENES = {
  [OCEAN_STAR.id]: {
    id: OCEAN_STAR.id,
    title: OCEAN_STAR.title,
    terrain: WORLD_EXPANSION_SPEC,
    buildWorld: buildOceanStarWorld,
  },
  [DEEP_WATER.id]: {
    id: DEEP_WATER.id,
    title: DEEP_WATER.title,
    terrain: DEEP_WATER,
    buildWorld: buildDeepWaterWorld,
  },
} as const satisfies Record<OceanStarSceneId, {
  id: OceanStarSceneId;
  title: string;
  buildWorld: () => OceanStarWorld;
  terrain: { chunkGrid: number; chunkSizeM: number; terrainSizeM: number };
}>;

export type { OceanStarSceneId } from './ocean-star.ts';
