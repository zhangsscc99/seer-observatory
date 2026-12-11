import { biomeWeightsAt, terrainHeightAt, terrainMaterialWeightsAt, type OceanStarSceneId } from '../../../game/ocean-star.ts';
import { clamp } from '../../../game/rng.ts';
import type { Bounds3 } from '../../../game/ocean-star-streaming.ts';
import { DEEP_WATER, deepTerrainHeightAt, deepTerrainMaterialWeightsAt } from '../../../game/space.ts';

export type TerrainOccluder = readonly [x: number, z: number, radius: number];

export interface TerrainRecipe {
  scene: OceanStarSceneId;
  x: number;
  z: number;
  size: number;
  segments: number;
  ao: boolean;
}

export interface TerrainChunkData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  weights: Float32Array;
  biomeWeights: Float32Array;
  indices: Uint16Array;
  bounds: Bounds3;
  radius: number;
}

export function terrainIndexCount(segments: number): number {
  return 6 * (segments * segments + 4 * segments);
}

export function terrainGeometryBytes(segments: number): number {
  const side = segments + 1;
  return 4 * 19 * (side * side + 4 * side) + 2 * terrainIndexCount(segments);
}

export function buildTerrainChunkData(
  { scene, x: originX, z: originZ, size, segments: segs, ao: computeAo }: TerrainRecipe,
  rockOccl: readonly TerrainOccluder[],
): TerrainChunkData {
  const deep = scene === DEEP_WATER.id;
  const heightAt = deep ? deepTerrainHeightAt : terrainHeightAt;
  const materialAt = deep ? deepTerrainMaterialWeightsAt : terrainMaterialWeightsAt;
  const cols = segs + 1;
  const rows = segs + 1;
  const gridVerts = cols * rows;
  // Add downward crack-free skirt along all 4 chunk edges so adjacent LOD0/LOD1/LOD2 chunks never show T-junction seams
  const perimeterCount = cols * 2 + rows * 2;
  const totalVerts = gridVerts + perimeterCount;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const weights = new Float32Array(totalVerts * 4);
  const biomeWeights = new Float32Array(totalVerts * 4);

  const half = size * 0.5;
  const eps = deep ? 0.35 : Math.max(0.45, size / segs);

  for (let r = 0; r < rows; r++) {
    const vf = r / segs;
    const wz = originZ - half + vf * size;
    for (let c = 0; c < cols; c++) {
      const uf = c / segs;
      const wx = originX - half + uf * size;
      const i = r * cols + c;
      const wy = heightAt(wx, wz);

      positions[i * 3] = wx;
      positions[i * 3 + 1] = wy;
      positions[i * 3 + 2] = wz;

      // Analytical world-space heightfield normal so normals match seamlessly across chunk borders!
      const hL = heightAt(wx - eps, wz);
      const hR = heightAt(wx + eps, wz);
      const hD = heightAt(wx, wz - eps);
      const hU = heightAt(wx, wz + eps);
      const nx = hL - hR;
      const ny = 2 * eps;
      const nz = hD - hU;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals[i * 3] = nx / nLen;
      normals[i * 3 + 1] = ny / nLen;
      normals[i * 3 + 2] = nz / nLen;

      uvs[i * 2] = uf;
      uvs[i * 2 + 1] = vf;

      const w = materialAt(wx, wz);
      weights[i * 4] = w.sand;
      weights[i * 4 + 1] = w.wetSand;
      weights[i * 4 + 2] = w.sandstone;
      weights[i * 4 + 3] = w.rock;

      if (deep) {
        biomeWeights[i * 4] = 1;
      } else {
        const bw = biomeWeightsAt(wx, wz);
        biomeWeights[i * 4] = bw.core;
        biomeWeights[i * 4 + 1] = bw.north;
        biomeWeights[i * 4 + 2] = bw.east;
        biomeWeights[i * 4 + 3] = bw.south;
      }

      let ao = 1.0;
      if (computeAo) {
        for (let j = 0; j < rockOccl.length; j++) {
          const [rx, rz, rad] = rockOccl[j];
          const dx = wx - rx;
          const dz = wz - rz;
          const maxD = rad + 1.35;
          if (dx * dx + dz * dz > maxD * maxD) continue;
          const d = Math.hypot(dx, dz) - rad;
          if (d < 1.35) {
            const k = clamp((d + 0.35) / 1.7, 0, 1);
            ao = Math.min(ao, 0.78 + 0.22 * k * k);
          }
        }
      }
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao * 0.99;
      colors[i * 3 + 2] = Math.min(1.0, ao * 1.03);
    }
  }

  // Indices for main chunk grid
  const mainIndices = new Uint16Array(terrainIndexCount(segs));
  let cursor = 0;
  const pushIndices = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    mainIndices[cursor++] = a;
    mainIndices[cursor++] = b;
    mainIndices[cursor++] = c;
    mainIndices[cursor++] = d;
    mainIndices[cursor++] = e;
    mainIndices[cursor++] = f;
  };
  for (let r = 0; r < segs; r++) {
    for (let c = 0; c < segs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      // Front-facing (+Y normal) winding
      pushIndices(a, d, b, b, d, e);
    }
  }

  // Canyon cliffs need deeper skirts to cover coarse samples along steep seams.
  const skirtDrop = deep ? DEEP_WATER.skirtDepthM : 1.6;
  let sv = gridVerts;
  const copySkirtVert = (srcIdx: number): number => {
    const dst = sv++;
    positions[dst * 3] = positions[srcIdx * 3];
    positions[dst * 3 + 1] = positions[srcIdx * 3 + 1] - skirtDrop;
    positions[dst * 3 + 2] = positions[srcIdx * 3 + 2];
    normals[dst * 3] = normals[srcIdx * 3];
    normals[dst * 3 + 1] = normals[srcIdx * 3 + 1];
    normals[dst * 3 + 2] = normals[srcIdx * 3 + 2];
    uvs[dst * 2] = uvs[srcIdx * 2];
    uvs[dst * 2 + 1] = uvs[srcIdx * 2 + 1];
    colors[dst * 3] = colors[srcIdx * 3] * 0.92;
    colors[dst * 3 + 1] = colors[srcIdx * 3 + 1] * 0.92;
    colors[dst * 3 + 2] = colors[srcIdx * 3 + 2] * 0.95;
    weights[dst * 4] = weights[srcIdx * 4];
    weights[dst * 4 + 1] = weights[srcIdx * 4 + 1];
    weights[dst * 4 + 2] = weights[srcIdx * 4 + 2];
    weights[dst * 4 + 3] = weights[srcIdx * 4 + 3];
    biomeWeights[dst * 4] = biomeWeights[srcIdx * 4];
    biomeWeights[dst * 4 + 1] = biomeWeights[srcIdx * 4 + 1];
    biomeWeights[dst * 4 + 2] = biomeWeights[srcIdx * 4 + 2];
    biomeWeights[dst * 4 + 3] = biomeWeights[srcIdx * 4 + 3];
    return dst;
  };

  const buildSkirtStrip = (edgeIndices: number[], flip: boolean) => {
    const skirtIndices: number[] = [];
    for (let k = 0; k < edgeIndices.length; k++) {
      skirtIndices.push(copySkirtVert(edgeIndices[k]));
    }
    for (let k = 0; k < edgeIndices.length - 1; k++) {
      const t0 = edgeIndices[k];
      const t1 = edgeIndices[k + 1];
      const b0 = skirtIndices[k];
      const b1 = skirtIndices[k + 1];
      if (flip) {
        pushIndices(t0, b0, t1, t1, b0, b1);
      } else {
        pushIndices(t0, t1, b0, t1, b1, b0);
      }
    }
  };

  // North edge (r = 0, c = 0..segs)
  const northEdge: number[] = [];
  for (let c = 0; c < cols; c++) northEdge.push(c);
  buildSkirtStrip(northEdge, false);

  // South edge (r = segs, c = 0..segs)
  const southEdge: number[] = [];
  for (let c = 0; c < cols; c++) southEdge.push(segs * cols + c);
  buildSkirtStrip(southEdge, true);

  // West edge (c = 0, r = 0..segs)
  const westEdge: number[] = [];
  for (let r = 0; r < rows; r++) westEdge.push(r * cols);
  buildSkirtStrip(westEdge, true);

  // East edge (c = segs, r = 0..segs)
  const eastEdge: number[] = [];
  for (let r = 0; r < rows; r++) eastEdge.push(r * cols + segs);
  buildSkirtStrip(eastEdge, false);

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    minY = Math.min(minY, positions[i]);
    maxY = Math.max(maxY, positions[i]);
  }
  const centerY = (minY + maxY) * 0.5;
  let radiusSq = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const dx = positions[i] - originX;
    const dy = positions[i + 1] - centerY;
    const dz = positions[i + 2] - originZ;
    radiusSq = Math.max(radiusSq, dx * dx + dy * dy + dz * dz);
  }
  return {
    positions, normals, uvs, colors, weights, biomeWeights, indices: mainIndices,
    bounds: [originX - half, minY, originZ - half, originX + half, maxY, originZ + half],
    radius: Math.sqrt(radiusSq),
  };
}
