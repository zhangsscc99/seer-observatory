// Chunked Heightfield Terrain with 3-Level Distance LOD & Crack-Free Skirts
// for Expanded Ocean Star · Coral Shoal (240m x 240m = 5x5 chunks of 48m x 48m).
import * as THREE from 'three';
import { OCEAN_STAR, WORLD_EXPANSION_SPEC, type OceanStarWorld } from '../../../game/ocean-star.ts';
import { DEEP_WATER } from '../../../game/space.ts';
import type { StreamLod } from '../../../game/ocean-star-streaming.ts';
import { decodeOceanStarAsset } from './asset-queue.ts';
import { TERRAIN_TEXTURE_FILES, type OceanStarMaterials } from './materials.ts';
import { materialTextureBindings, type OceanStarStreaming } from './streaming.ts';
import terrainWorkerUrl from './terrainChunk.worker.ts?worker&url';
import {
  buildTerrainChunkData,
  terrainGeometryBytes,
  terrainIndexCount,
  type TerrainChunkData,
  type TerrainOccluder,
  type TerrainRecipe,
} from './terrainChunkData.ts';

interface TerrainChunkNode {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;
  centerX: number;
  centerZ: number;
  isSpawn: boolean;
  recipes: readonly TerrainRecipe[];
  currentLod: StreamLod;
}

export interface ChunkedTerrainStats {
  chunkCount: number;
  terrainSizeM: number;
  chunkSizeM: number;
  lod0Count: number;
  lod1Count: number;
  lod2Count: number;
  activeVertexCount: number;
  activeTriangleCount: number;
}

export interface ChunkedTerrainSystem {
  group: THREE.Group;
  primaryMesh: THREE.Mesh;
  registerStreaming: (streaming: OceanStarStreaming) => void;
  updateLod: (camPos: THREE.Vector3, lodScale?: number) => void;
  getStats: () => ChunkedTerrainStats;
  dispose: () => void;
}

function assembleGeometry(data: TerrainChunkData): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
  geo.setAttribute('aMatWeights', new THREE.BufferAttribute(data.weights, 4));
  geo.setAttribute('aBiomeWeights', new THREE.BufferAttribute(data.biomeWeights, 4));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  const [x0, y0, z0, x1, y1, z1] = data.bounds;
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
  geo.boundingSphere = new THREE.Sphere(geo.boundingBox.getCenter(new THREE.Vector3()), data.radius);
  return geo;
}

/**
 * Keep the continuous seabed available while the selected terrain geometry arrives from the worker.
 */
export function buildChunkedTerrainSystem(
  mats: OceanStarMaterials,
  world: OceanStarWorld,
  ground = mats.ground,
): ChunkedTerrainSystem {
  const scene = world.id ?? OCEAN_STAR.id;
  const deep = scene === DEEP_WATER.id;
  const config = deep ? DEEP_WATER : WORLD_EXPANSION_SPEC;
  const { chunkSizeM: chunkSize, chunkGrid: grid, terrainSizeM } = config;
  const halfGrid = Math.floor(grid / 2);
  const name = deep ? 'deep-water' : 'coral-shoal';

  const rockOccl: TerrainOccluder[] = [];
  for (const col of world.colliders) {
    if (col.kind === 'cylinder') {
      rockOccl.push([col.x, col.z, col.radius]);
    } else {
      rockOccl.push([col.cx, col.cz, Math.max(col.halfX, col.halfZ)]);
    }
  }

  const group = new THREE.Group();
  group.name = `${name}-chunked-terrain`;
  const chunks: TerrainChunkNode[] = [];
  let primaryMesh: THREE.Mesh | null = null;
  let worker: Worker | undefined;
  const loadChunk = (recipe: TerrainRecipe, signal: AbortSignal) => decodeOceanStarAsset(() =>
    new Promise<TerrainChunkData>((resolve, reject) => {
      if (!worker) {
        worker = new Worker(terrainWorkerUrl, { type: 'module' });
        worker.postMessage(rockOccl);
      }
      worker.onmessage = ({ data }: MessageEvent<TerrainChunkData | { error: string }>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data);
      };
      worker.onerror = (error) => {
        worker?.terminate();
        worker = undefined;
        reject(new Error(error.message));
      };
      worker.postMessage(recipe);
    }), signal).then((data) => ({ assemble: () => assembleGeometry(data) }));

  for (let gz = -halfGrid; gz <= halfGrid; gz++) {
    for (let gx = -halfGrid; gx <= halfGrid; gx++) {
      const cx = gx * chunkSize;
      const cz = gz * chunkSize;
      const isCenter = gx === 0 && gz === 0;
      const isInnerRing = Math.abs(gx) <= 1 && Math.abs(gz) <= 1;
      const isSpawn = Math.abs(world.spawn.x - cx) < chunkSize / 2 && Math.abs(world.spawn.z - cz) < chunkSize / 2;

      // Center chunk uses higher LOD0 resolution (76x76) for razor-sharp REF1 sand ripples;
      // outer chunks use 44/32/20 segs across LOD0/LOD1/LOD2 so outer reef rims never facet into low-poly craters!
      const segments = deep ? DEEP_WATER.segments : [isCenter ? 76 : isInnerRing ? 44 : 32, isCenter ? 36 : 32, 20];
      const recipes = segments.map((count, lod): TerrainRecipe => ({
        scene, x: cx, z: cz, size: chunkSize, segments: count, ao: lod === 0 ? isInnerRing : lod === 1 && isCenter,
      }));
      const initialLod: StreamLod = isCenter ? 0 : isInnerRing ? 1 : 2;
      const base = assembleGeometry(buildTerrainChunkData({ ...recipes[0], segments: 12 }, rockOccl));
      const mesh = new THREE.Mesh(base, ground);
      mesh.name = isCenter ? `${name}-ground` : `${name}-chunk-${gx + halfGrid}-${gz + halfGrid}`;
      // #18: Enable shadow reception across ALL 25 terrain chunks (entire 240x240m world!)
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      group.add(mesh);

      if (isCenter) primaryMesh = mesh;
      chunks.push({
        mesh,
        centerX: cx,
        centerZ: cz,
        isSpawn,
        recipes,
        currentLod: initialLod,
      });
    }
  }

  const updateLod = (camPos: THREE.Vector3, lodScale = 1.0) => {
    const distanceScale = chunkSize / WORLD_EXPANSION_SPEC.chunkSizeM * lodScale;
    const d0 = 56 * distanceScale;
    const d1 = 108 * distanceScale;
    const hyst = 5.0;

    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const dist = Math.hypot(ch.centerX - camPos.x, ch.centerZ - camPos.z);
      let nextLod: 0 | 1 | 2 = ch.currentLod;

      if (ch.currentLod === 0) {
        if (dist > d0 + hyst) nextLod = dist > d1 + hyst ? 2 : 1;
      } else if (ch.currentLod === 1) {
        if (dist < d0 - hyst) nextLod = 0;
        else if (dist > d1 + hyst) nextLod = 2;
      } else {
        if (dist < d0 - hyst) nextLod = 0;
        else if (dist < d1 - hyst) nextLod = 1;
      }

      ch.currentLod = nextLod;
    }
  };

  const getStats = (): ChunkedTerrainStats => {
    let lod0Count = 0;
    let lod1Count = 0;
    let lod2Count = 0;
    let activeVertexCount = 0;
    let activeTriangleCount = 0;
    for (const ch of chunks) {
      if (ch.currentLod === 0) lod0Count++;
      else if (ch.currentLod === 1) lod1Count++;
      else lod2Count++;
      const g = ch.mesh.geometry;
      activeVertexCount += g.attributes.position.count;
      activeTriangleCount += (g.index ? g.index.count : g.attributes.position.count) / 3;
    }
    return {
      chunkCount: chunks.length,
      terrainSizeM,
      chunkSizeM: chunkSize,
      lod0Count,
      lod1Count,
      lod2Count,
      activeVertexCount,
      activeTriangleCount: Math.round(activeTriangleCount),
    };
  };

  const dispose = () => {
    worker?.terminate();
  };

  const registerStreaming = (streaming: OceanStarStreaming): void => {
    const material = {
      name: ground.name,
      textures: TERRAIN_TEXTURE_FILES.map((file) => `${import.meta.env.BASE_URL}textures/oceanstar/${file}`),
    };
    const textures = [
      ...materialTextureBindings(ground),
      ...Object.values(mats.terrainTextures).filter((value): value is THREE.Texture => value instanceof THREE.Texture),
      mats.causticMap,
    ];
    const half = chunkSize / 2;
    for (const chunk of chunks) {
      const { mesh, centerX: x, centerZ: z } = chunk;
      const box = mesh.geometry.boundingBox!;
      streaming.register({
        id: mesh.name,
        kind: 'terrain',
        bounds: [x - half, box.min.y, z - half, x + half, Math.max(box.max.y, OCEAN_STAR.waterSurfaceY), z + half],
        collision: 'heightfield',
        camera: true,
        reflection: true,
        shadow: false,
      }, mesh, {
        url: terrainWorkerUrl,
        bytes: terrainGeometryBytes(12),
        material,
      }, chunk.recipes.map((recipe, index) => {
        const pinned = chunk.isSpawn && index === 0;
        return {
          lod: index as StreamLod,
          pinned,
          source: {
            key: `${mesh.name}/${index}`,
            url: pinned ? null : terrainWorkerUrl,
            bytes: pinned ? 0 : terrainGeometryBytes(recipe.segments),
            triangles: terrainIndexCount(recipe.segments) / 3,
            // The larger spawn mesh is generated locally behind the loading screen.
            load: (signal) => pinned
              ? Promise.resolve({
                assemble: () => assembleGeometry(buildTerrainChunkData(recipe, rockOccl)),
              })
              : loadChunk(recipe, signal),
          },
        };
      }), () => chunk.currentLod, textures);
    }
  };

  return {
    group,
    primaryMesh: primaryMesh!,
    registerStreaming,
    updateLod,
    getStats,
    dispose,
  };
}
