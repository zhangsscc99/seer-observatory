import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

export type LodLevel = 0 | 1 | 2;
export interface GeometryLevel {
  geometry: THREE.BufferGeometry;
  error: number;
}
export type GeometryLods = readonly [GeometryLevel, GeometryLevel, GeometryLevel];

const cache = new WeakMap<THREE.BufferGeometry, GeometryLods>();

export const geometryLodsReady = MeshoptSimplifier.ready;

export function triangleCount(geometry: THREE.BufferGeometry): number {
  return (geometry.index?.count ?? geometry.attributes.position.count) / 3;
}

/** Keep the original vertex streams so every level samples the same UVs, normals and colors. */
export function buildGeometryLods(original: THREE.BufferGeometry): GeometryLods {
  const cached = cache.get(original);
  if (cached) return cached;

  const positions = original.getAttribute('position');
  const indices = original.index
    ? Uint32Array.from(original.index.array)
    : Uint32Array.from({ length: positions.count }, (_, i) => i);
  const xyz = new Float32Array(positions.count * 3);
  const channels = [
    { attribute: original.getAttribute('normal'), weight: 0.02 },
    { attribute: original.getAttribute('uv'), weight: 0.08 },
    { attribute: original.getAttribute('color'), weight: 0.04 },
  ].filter(({ attribute }) => Boolean(attribute));
  const weights = channels.flatMap(({ attribute, weight }) => Array<number>(attribute.itemSize).fill(weight));
  const attributes = new Float32Array(positions.count * weights.length);
  let offset = 0;
  for (let i = 0; i < positions.count; i++) {
    xyz[i * 3] = positions.getX(i);
    xyz[i * 3 + 1] = positions.getY(i);
    xyz[i * 3 + 2] = positions.getZ(i);
    for (const { attribute } of channels) {
      for (let c = 0; c < attribute.itemSize; c++) attributes[offset++] = attribute.getComponent(i, c);
    }
  }

  original.computeBoundingBox();
  original.computeBoundingSphere();
  const level = (ratio: number, minimumError: number): GeometryLevel => {
    const targetIndices = 3 * Math.round((indices.length / 3) * ratio);
    const args = [indices, xyz, 3, attributes, weights.length, weights, null, targetIndices, Infinity] as const;
    let [reduced, error] = MeshoptSimplifier.simplifyWithAttributes(...args, ['ErrorAbsolute']);
    if (reduced.length > targetIndices + 3) {
      [reduced, error] = MeshoptSimplifier.simplifyWithAttributes(...args, ['ErrorAbsolute', 'Permissive']);
    }
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(original.attributes)) geometry.setAttribute(name, attribute);
    const index = positions.count <= 65536 ? new Uint16Array(reduced) : reduced;
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.boundingBox = original.boundingBox!.clone();
    geometry.boundingSphere = original.boundingSphere!.clone();
    return { geometry, error: Math.max(error, minimumError) };
  };

  const middle = level(0.55, 0);
  const lods: GeometryLods = [{ geometry: original, error: 0 }, middle, level(0.275, middle.error)];
  cache.set(original, lods);
  return lods;
}

/** Compare the surfaces in both directions, including the interior of each face. */
function sampledSurfaceError(source: THREE.BufferGeometry, destination: THREE.BufferGeometry): number {
  const to = destination.attributes.position;
  const triangles: THREE.Triangle[] = [];
  for (let i = 0; i < to.count; i += 3) {
    const triangle = new THREE.Triangle();
    triangle.a.fromBufferAttribute(to, i);
    triangle.b.fromBufferAttribute(to, i + 1);
    triangle.c.fromBufferAttribute(to, i + 2);
    triangles.push(triangle);
  }

  const from = source.attributes.position;
  const nearest = new THREE.Vector3();
  const vertex = new THREE.Vector3();
  const center = new THREE.Vector3();
  let maxDistanceSq = 0;
  const sample = (point: THREE.Vector3) => {
    let best = Infinity;
    for (const triangle of triangles) {
      triangle.closestPointToPoint(point, nearest);
      best = Math.min(best, point.distanceToSquared(nearest));
      if (best < 1e-12) break;
    }
    maxDistanceSq = Math.max(maxDistanceSq, best);
  };
  for (let i = 0; i < from.count; i += 3) {
    center.set(0, 0, 0);
    for (let corner = 0; corner < 3; corner++) {
      vertex.fromBufferAttribute(from, i + corner);
      center.add(vertex);
      sample(vertex);
    }
    sample(center.multiplyScalar(1 / 3));
  }
  return Math.sqrt(maxDistanceSq);
}

export function buildBladeLods(createGeometry: (level: LodLevel) => THREE.BufferGeometry): GeometryLods {
  const original = createGeometry(0);
  const level = (index: 1 | 2, minimumError: number): GeometryLevel => {
    const geometry = createGeometry(index);
    const error = Math.max(sampledSurfaceError(original, geometry), sampledSurfaceError(geometry, original), minimumError);
    return { geometry, error };
  };
  const middle = level(1, 0);
  return [{ geometry: original, error: 0 }, middle, level(2, middle.error)];
}

export const LOD_UPGRADE_PX = 0.8;
export const LOD_DOWNGRADE_PX = 0.55;

export function selectGeometryLevel(previous: LodLevel, lods: GeometryLods, pixelsPerUnit: number): LodLevel {
  let lod = previous;
  while (lod > 0 && lods[lod].error * pixelsPerUnit > LOD_UPGRADE_PX) lod--;
  while (lod < 2 && lods[lod + 1].error * pixelsPerUnit < LOD_DOWNGRADE_PX) lod++;
  return lod;
}
