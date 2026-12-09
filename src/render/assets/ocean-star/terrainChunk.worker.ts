import { buildTerrainChunkData, type TerrainOccluder, type TerrainRecipe } from './terrainChunkData.ts';

let occluders: readonly TerrainOccluder[] = [];

self.onmessage = (event: MessageEvent<TerrainRecipe | readonly TerrainOccluder[]>) => {
  if (!('segments' in event.data)) {
    occluders = event.data;
    return;
  }
  try {
    const { x, z, size, segments, ao } = event.data;
    const data = buildTerrainChunkData(x, z, size, segments, occluders, ao);
    self.postMessage(data, {
      transfer: [data.positions, data.normals, data.uvs, data.colors, data.weights, data.biomeWeights, data.indices]
        .map((array) => array.buffer),
    });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
