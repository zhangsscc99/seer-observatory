// Chunked Heightfield Terrain with 3-Level Distance LOD & Crack-Free Skirts
// for Expanded Ocean Star · Coral Shoal (240m x 240m = 5x5 chunks of 48m x 48m).
import * as THREE from 'three';
import {
  biomeWeightsAt,
  terrainHeightAt,
  terrainMaterialWeightsAt,
  WORLD_EXPANSION_SPEC,
  type OceanStarWorld,
} from '../../../game/ocean-star.ts';
import { clamp } from '../../../game/rng.ts';
import type { OceanStarMaterials } from './materials.ts';

interface TerrainChunkNode {
  mesh: THREE.Mesh;
  centerX: number;
  centerZ: number;
  isCenter: boolean;
  lodGeos: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  currentLod: 0 | 1 | 2;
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
  updateLod: (camPos: THREE.Vector3, lodScale?: number) => void;
  getStats: () => ChunkedTerrainStats;
  dispose: () => void;
}

function buildTerrainChunkGeometry(
  originX: number,
  originZ: number,
  size: number,
  segs: number,
  rockOccl: Array<[number, number, number]>,
  computeAo: boolean,
): THREE.BufferGeometry {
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
  const eps = Math.max(0.45, size / segs);

  for (let r = 0; r < rows; r++) {
    const vf = r / segs;
    const wz = originZ - half + vf * size;
    for (let c = 0; c < cols; c++) {
      const uf = c / segs;
      const wx = originX - half + uf * size;
      const i = r * cols + c;
      const wy = terrainHeightAt(wx, wz);

      positions[i * 3] = wx;
      positions[i * 3 + 1] = wy;
      positions[i * 3 + 2] = wz;

      // Analytical world-space heightfield normal so normals match seamlessly across chunk borders!
      const hL = terrainHeightAt(wx - eps, wz);
      const hR = terrainHeightAt(wx + eps, wz);
      const hD = terrainHeightAt(wx, wz - eps);
      const hU = terrainHeightAt(wx, wz + eps);
      const nx = hL - hR;
      const ny = 2 * eps;
      const nz = hD - hU;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals[i * 3] = nx / nLen;
      normals[i * 3 + 1] = ny / nLen;
      normals[i * 3 + 2] = nz / nLen;

      uvs[i * 2] = uf;
      uvs[i * 2 + 1] = vf;

      const w = terrainMaterialWeightsAt(wx, wz);
      weights[i * 4] = w.sand;
      weights[i * 4 + 1] = w.wetSand;
      weights[i * 4 + 2] = w.sandstone;
      weights[i * 4 + 3] = w.rock;

      const bw = biomeWeightsAt(wx, wz);
      biomeWeights[i * 4] = bw.core;
      biomeWeights[i * 4 + 1] = bw.north;
      biomeWeights[i * 4 + 2] = bw.east;
      biomeWeights[i * 4 + 3] = bw.south;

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
  const mainIndices: number[] = [];
  for (let r = 0; r < segs; r++) {
    for (let c = 0; c < segs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      // Front-facing (+Y normal) winding
      mainIndices.push(a, d, b, b, d, e);
    }
  }

  // Append downward skirt along all 4 outer borders (drop = 1.6m)
  const skirtDrop = 1.6;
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
        mainIndices.push(t0, b0, t1, t1, b0, b1);
      } else {
        mainIndices.push(t0, t1, b0, t1, b1, b0);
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aMatWeights', new THREE.BufferAttribute(weights, 4));
  geo.setAttribute('aBiomeWeights', new THREE.BufferAttribute(biomeWeights, 4));
  geo.setIndex(mainIndices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build a 5x5 chunked seabed heightfield covering 240m x 240m with 3 distance LODs
 * and seamless analytical normals + crack-free boundary skirts.
 */
export function buildChunkedTerrainSystem(
  mats: OceanStarMaterials,
  world: OceanStarWorld,
): ChunkedTerrainSystem {
  const grid = WORLD_EXPANSION_SPEC.chunkGrid; // 5
  const chunkSize = WORLD_EXPANSION_SPEC.chunkSizeM; // 48
  const halfGrid = Math.floor(grid / 2); // 2

  const rockOccl: Array<[number, number, number]> = [];
  for (const col of world.colliders) {
    if (col.kind === 'cylinder') {
      rockOccl.push([col.x, col.z, col.radius]);
    } else {
      rockOccl.push([col.cx, col.cz, Math.max(col.halfX, col.halfZ)]);
    }
  }

  const group = new THREE.Group();
  group.name = 'coral-shoal-chunked-terrain';
  const chunks: TerrainChunkNode[] = [];
  let primaryMesh: THREE.Mesh | null = null;

  for (let gz = -halfGrid; gz <= halfGrid; gz++) {
    for (let gx = -halfGrid; gx <= halfGrid; gx++) {
      const cx = gx * chunkSize;
      const cz = gz * chunkSize;
      const isCenter = gx === 0 && gz === 0;
      const isInnerRing = Math.abs(gx) <= 1 && Math.abs(gz) <= 1;

      // Center chunk uses higher LOD0 resolution (76x76) for razor-sharp REF1 sand ripples;
      // outer chunks use 44/32/20 segs across LOD0/LOD1/LOD2 so outer reef rims never facet into low-poly craters!
      const s0 = isCenter ? 76 : isInnerRing ? 44 : 32;
      const s1 = isCenter ? 36 : 32;
      const s2 = isCenter ? 20 : 20;

      const geo0 = buildTerrainChunkGeometry(cx, cz, chunkSize, s0, rockOccl, isInnerRing);
      const geo1 = buildTerrainChunkGeometry(cx, cz, chunkSize, s1, rockOccl, isCenter);
      const geo2 = buildTerrainChunkGeometry(cx, cz, chunkSize, s2, rockOccl, false);

      const initialLod: 0 | 1 | 2 = isCenter ? 0 : isInnerRing ? 1 : 2;
      const mesh = new THREE.Mesh(initialLod === 0 ? geo0 : initialLod === 1 ? geo1 : geo2, mats.ground);
      mesh.name = isCenter ? 'coral-shoal-ground' : `coral-shoal-chunk-${gx + halfGrid}-${gz + halfGrid}`;
      // #18: Enable shadow reception across ALL 25 terrain chunks (entire 240x240m world!)
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      group.add(mesh);

      if (isCenter) primaryMesh = mesh;
      chunks.push({
        mesh,
        centerX: cx,
        centerZ: cz,
        isCenter,
        lodGeos: [geo0, geo1, geo2],
        currentLod: initialLod,
      });
    }
  }

  const updateLod = (camPos: THREE.Vector3, lodScale = 1.0) => {
    const d0 = 56 * lodScale;
    const d1 = 108 * lodScale;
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

      if (nextLod !== ch.currentLod) {
        ch.currentLod = nextLod;
        ch.mesh.geometry = ch.lodGeos[nextLod];
        ch.mesh.receiveShadow = true;
      }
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
      terrainSizeM: WORLD_EXPANSION_SPEC.terrainSizeM,
      chunkSizeM: chunkSize,
      lod0Count,
      lod1Count,
      lod2Count,
      activeVertexCount,
      activeTriangleCount: Math.round(activeTriangleCount),
    };
  };

  const dispose = () => {
    for (const ch of chunks) {
      ch.lodGeos[0].dispose();
      ch.lodGeos[1].dispose();
      ch.lodGeos[2].dispose();
    }
  };

  return {
    group,
    primaryMesh: primaryMesh!,
    updateLod,
    getStats,
    dispose,
  };
}
