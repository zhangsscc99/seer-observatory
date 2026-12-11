import { buildTerrainChunkData, type TerrainOccluder, type TerrainRecipe } from './terrainChunkData.ts';

let occluders: readonly TerrainOccluder[] = [];

self.onmessage = (event: MessageEvent<TerrainRecipe | readonly TerrainOccluder[]>) => {
  if (!('segments' in event.data)) {
    occluders = event.data;
    return;
  }
  try {
    const data = buildTerrainChunkData(event.data, occluders);
    self.postMessage(data, {
      transfer: [data.positions, data.normals, data.uvs, data.colors, data.weights, data.biomeWeights, data.indices]
        .map((array) => array.buffer),
    });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
