import * as THREE from 'three';
import type { Inventory } from '../game/inventory.ts';
import { buildCameraObstacles, worldTerrainHeightAt, type CompassDir, type Vec3 } from '../game/ocean-star.ts';
import { OCEAN_STAR_SCENES } from '../game/ocean-star-scenes.ts';
import type { OceanStarStreamConfig } from '../game/ocean-star-streaming.ts';
import {
  buildDeepSupplySites, DEEP_SUPPLY, DEEP_WATER, DEEP_WATER_LANDMARKS,
  type DeepReefAsset, type DeepStoneColumn, type DeepWaterRune,
} from '../game/space.ts';
import { createOceanStarGlbVariant, oceanStarGlbBank, type LoadedGlbAsset, type OceanStarGlbId } from './assets/ocean-star/glb-loader.ts';
import { buildGeometryLods } from './assets/ocean-star/geometryLod.ts';
import { FAR_SHADOW_MIN_HEIGHT_M, INSTANCE_PASS_LAYER, StaticInstanceBatch } from './assets/ocean-star/instanceVisibility.ts';
import {
  createDeepTerrainMaterial, createStratifiedRockMaterial, type OceanStarMaterials,
} from './assets/ocean-star/materials.ts';
import { registerSceneStreaming } from './assets/ocean-star/scene-stream-manifest.ts';
import { OceanStarStreaming } from './assets/ocean-star/streaming.ts';
import { buildChunkedTerrainSystem } from './assets/ocean-star/terrainChunks.ts';

// Clockwise contours viewed from above. The beveled front edge of the
// obelisk supports the flat rune panel between its shoulders.
const OUTLINE = [
  [-0.32, 0.5], [0.32, 0.5], [0.5, 0.26], [0.49, -0.29],
  [0.21, -0.5], [-0.28, -0.49], [-0.5, -0.21], [-0.5, 0.29],
] as const;

// Fractional height, width multiplier, depth multiplier, horizontal lean.
const PROFILES: Record<DeepStoneColumn['shape'], readonly (readonly [number, number, number, number])[]> = {
  spire: [[0, 1.14, 1.02, 0], [0.15, 0.93, 0.92, -0.04], [0.42, 0.88, 0.81, 0.05],
    [0.50, 0.73, 0.72, 0.08], [0.74, 0.64, 0.60, 0.12], [0.92, 0.34, 0.39, 0.19], [1, 0.07, 0.13, 0.26]],
  broken: [[0, 1.13, 1.12, 0], [0.24, 0.90, 0.86, 0], [0.53, 0.76, 0.75, -0.10],
    [0.75, 0.91, 0.89, -0.09], [1, 0.78, 0.77, -0.15]],
  obelisk: [[0, 0.67, 0.83, 0], [0.17, 0.77, 0.75, -0.08], [0.27, 0.49, 0.56, -0.03],
    [0.38, 0.59, 0.61, 0], [0.48, 1.03, 0.87, 0], [0.69, 1.03, 0.87, 0],
    [0.74, 0.77, 0.71, 0], [0.80, 1.18, 1.12, 0.02], [0.91, 1.23, 0.96, 0.01], [1, 0.49, 0.40, 0.06]],
  slab: [[0, 0.61, 0.60, 0], [0.30, 0.75, 0.72, 0.04], [0.83, 1.00, 1.02, 0.02],
    [0.97, 1.03, 1.02, 0], [1, 0.90, 0.90, 0]],
};

function stoneGeometry(shape: DeepStoneColumn['shape']): THREE.BufferGeometry {
  const profile = PROFILES[shape];
  const rings = profile.map(([y, sx, sz, lean], ringIndex) => OUTLINE.map(([x, z], corner) => {
    const brokenTop = (shape === 'broken' && ringIndex === profile.length - 1) ? (Math.sin(corner * 1.6) - 1) * 0.075 : 0;
    const joint = (shape === 'spire' || shape === 'broken') && ringIndex !== 0
      ? Math.sin(ringIndex * 4.1 + corner * 3.4) * 0.035 : 0;
    return [x * sx + lean + joint, y + brokenTop + joint * 0.18, z * sz + joint];
  }));
  const positions: number[] = [];
  const count = OUTLINE.length;
  for (let ring = 1; ring < rings.length; ring++) {
    const lower = rings[ring - 1];
    const upper = rings[ring];
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      positions.push(...lower[i], ...lower[next], ...upper[i], ...lower[next], ...upper[next], ...upper[i]);
    }
  }
  const top = rings[rings.length - 1];
  for (let i = 1; i < count - 1; i++) {
    positions.push(...top[0], ...top[i], ...top[i + 1], ...rings[0][0], ...rings[0][i + 1], ...rings[0][i]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function makeRune(spec: DeepWaterRune): THREE.Mesh {
  const vertices: number[] = [];
  const halfStroke = spec.emissionColor === undefined ? 0.035 : 0.040;
  for (const stroke of spec.strokes) {
    for (let point = 1; point < stroke.length; point++) {
      const [ax, ay] = stroke[point - 1];
      const [bx, by] = stroke[point];
      const scale = halfStroke / Math.hypot(bx - ax, by - ay);
      const nx = (by - ay) * scale;
      const ny = (ax - bx) * scale;
      const a = [ax + nx, ay + ny, 0], b = [bx + nx, by + ny, 0];
      const c = [bx - nx, by - ny, 0], d = [ax - nx, ay - ny, 0];
      vertices.push(...a, ...b, ...d, ...b, ...c, ...d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshToonMaterial({
    color: spec.emissionColor === undefined ? 0x101e31 : 0x5fabb1,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  material.name = spec.emissionColor === undefined ? 'deep-water:engraving' : 'deep-water:rune-inlay';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = spec.id;
  mesh.position.set(spec.position.x, spec.position.y, spec.position.z);
  mesh.rotation.set(spec.plane === 'stone-top' ? -Math.PI / 2 : 0, spec.rotationY, 0, 'YXZ');
  mesh.scale.setScalar(spec.scale);
  mesh.userData.rune = spec;
  return mesh;
}

function buildReef(root: THREE.Group, mats: OceanStarMaterials) {
  const groups = new Map<OceanStarGlbId, DeepReefAsset[]>();
  for (const spec of DEEP_WATER_LANDMARKS.reefAssets) {
    const placements = groups.get(spec.asset);
    if (placements) placements.push(spec);
    else groups.set(spec.asset, [spec]);
  }
  const assets = new Map<OceanStarGlbId, LoadedGlbAsset>();
  const batches = new Map<THREE.InstancedMesh, StaticInstanceBatch>();
  for (const [id, placements] of groups) {
    const asset = oceanStarGlbBank.getCached(id);
    if (!asset) throw new Error(`Deep water needs loaded Ocean Star asset ${id}`);
    assets.set(id, asset);
    const crystal = id === 'crystal';
    const coral = id === 'coral-blue' || id === 'coral-pink';
    const material = createOceanStarGlbVariant(asset, mats, {
      tint: crystal ? 0xffac33 : coral ? 0xa9b4d1 : id === 'seaweed-green' ? 0x62a795 : 0x91a8c4,
      satBoost: crystal ? 0 : 0.64,
      brightness: crystal ? 1.46 : 0.84,
      albedoFloor: crystal ? 0.42 : 0.065,
      ...(crystal ? { maxSaturation: 0.82 } : {}),
      colorMode: 'none', glowKind: 'none', glowStrength: 0, recolorCoolStrength: 0,
    }, `deep-water:${id}`);
    const mesh = new THREE.InstancedMesh(asset.geometry, material, placements.length);
    mesh.name = placements.length === 1 ? placements[0].id : `deep-${id}-instances`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.placements = placements.map(({ id: placementId }) => placementId);
    const transform = new THREE.Object3D();
    for (const [index, { pos, size, turn }] of placements.entries()) {
      transform.position.set(pos.x, pos.y, pos.z);
      transform.rotation.y = turn;
      transform.scale.set(size.x / asset.aspect.x, size.y, size.z / asset.aspect.z);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
    batches.set(mesh, new StaticInstanceBatch(mesh, root, {
      lods: buildGeometryLods(asset.geometry),
    }));
  }
  return { assets, batches };
}

function buildSupplyPickups(root: THREE.Group, crystal: LoadedGlbAsset, mats: OceanStarMaterials) {
  const sites = buildDeepSupplySites();
  const material = createOceanStarGlbVariant(crystal, mats, {
    tint: 0x79eaff, brightness: 1.38, glowKind: 'cyan', glowStrength: 0.45,
  }, 'deep-water:supply-crystal');
  const mesh = new THREE.InstancedMesh(crystal.geometry, material, sites.length);
  mesh.name = 'deep-supply-pickups';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(mesh);

  const transform = new THREE.Object3D();
  transform.scale.setScalar(DEEP_SUPPLY.height);
  const sync = () => {
    mesh.count = sites.length;
    mesh.visible = sites.length > 0;
    sites.forEach(({ x, y, z, heading }, index) => {
      transform.position.set(x, y, z);
      transform.rotation.y = heading;
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  sync();

  return (player: Vec3, inventory: Inventory): boolean => {
    const index = sites.findIndex(({ x, y, z }) => Math.abs(player.y - y) <= DEEP_SUPPLY.reachY &&
      (player.x - x) ** 2 + (player.z - z) ** 2 <= DEEP_SUPPLY.radius ** 2);
    if (index < 0 || !inventory.addItem('chip')) return false;
    sites.splice(index, 1);
    sync();
    return true;
  };
}

const HORIZON_DIRECTIONS: readonly CompassDir[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function buildDeepWaterScene(mats: OceanStarMaterials, streamConfig?: OceanStarStreamConfig) {
  const world = OCEAN_STAR_SCENES.deep.buildWorld();
  const root = new THREE.Group();
  root.name = 'deep-water';
  const landmarks = new THREE.Group();
  landmarks.name = 'deep-water-landmarks';
  root.add(landmarks);
  const rock = createStratifiedRockMaterial(mats.gradientMap, mats.shared, {
    darkColor: 0x2c405b, lightColor: 0x91a6bd, mossStrength: 0.1, normalStrength: 0.39,
    triplanarScale: 0.36, strataStrength: 0.16, hasRockInfo: false, vertexColors: false, depthAttenScale: 0.86,
  });
  rock.name = 'deep-water:stratified-slate';
  const obelisk = createStratifiedRockMaterial(mats.gradientMap, mats.shared, {
    darkColor: 0x546473, lightColor: 0xa5b5c2, mossStrength: 0, normalStrength: 0.26,
    triplanarScale: 0.44, strataStrength: 0.10, hasRockInfo: false, vertexColors: false, depthAttenScale: 0.76,
  });
  obelisk.name = 'deep-water:obelisk-stone';
  const solidMeshes = new Set<THREE.Mesh>();
  const geometries = new Map<DeepStoneColumn['shape'], THREE.BufferGeometry>();
  for (const spec of DEEP_WATER_LANDMARKS.columns) {
    let geometry = geometries.get(spec.shape);
    if (!geometry) {
      geometry = stoneGeometry(spec.shape);
      geometries.set(spec.shape, geometry);
    }
    const mesh = new THREE.Mesh(geometry, spec.shape === 'obelisk' ? obelisk : rock);
    mesh.name = spec.id;
    mesh.position.set(spec.pos.x, spec.pos.y, spec.pos.z);
    mesh.scale.set(spec.width, spec.height, spec.depth);
    mesh.rotation.y = spec.turn;
    mesh.castShadow = mesh.receiveShadow = true;
    if (spec.height >= FAR_SHADOW_MIN_HEIGHT_M) mesh.layers.enable(INSTANCE_PASS_LAYER.shadowFar);
    landmarks.add(mesh);
    solidMeshes.add(mesh);
  }
  for (const step of world.steps) {
    const bed = worldTerrainHeightAt(step.cx, step.cz, world) - 0.24;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(step.halfX * 2, step.topY - bed, step.halfZ * 2), rock);
    mesh.position.set(step.cx, (step.topY + bed) / 2, step.cz);
    mesh.rotation.y = step.rotY;
    mesh.name = step.id;
    mesh.receiveShadow = true;
    landmarks.add(mesh);
    solidMeshes.add(mesh);
  }
  for (const rune of DEEP_WATER_LANDMARKS.runes) landmarks.add(makeRune(rune));
  const { assets, batches } = buildReef(landmarks, mats);
  const collectNearbySupply = buildSupplyPickups(root, assets.get('crystal')!, mats);
  root.updateMatrixWorld(true);
  const terrain = buildChunkedTerrainSystem(mats, world, createDeepTerrainMaterial(mats));
  root.add(terrain.group);
  const streaming = new OceanStarStreaming(root, streamConfig);
  registerSceneStreaming(streaming, landmarks, null, world, assets, null, batches, solidMeshes);
  terrain.registerStreaming(streaming);

  return {
    root,
    world,
    terrain,
    streaming,
    collectNearbySupply,
    lodBatches: [...batches.values()],
    cameraObstacles: buildCameraObstacles(world),
    cameraMeshes: [...solidMeshes].filter((mesh) => mesh.castShadow)
      .map((mesh) => ({ mesh, box: new THREE.Box3().setFromObject(mesh) })),
    measureHorizon: () => {
      const { x, y, z } = world.spawn;
      const origin = new THREE.Vector3(x, y + 1.55, z);
      const raycaster = new THREE.Raycaster(origin, undefined, 0.02, DEEP_WATER.terrainSizeM);
      const meshes = [...terrain.group.children, ...solidMeshes];
      return HORIZON_DIRECTIONS.map((direction, index) => {
        const angle = index * Math.PI / 4;
        raycaster.ray.direction.set(Math.sin(angle), 0, -Math.cos(angle));
        const hit = raycaster.intersectObjects(meshes, false)[0];
        return { direction, object: hit?.object.name ?? null, distanceM: hit?.distance ?? null };
      });
    },
  };
}

export type DeepWaterScene = ReturnType<typeof buildDeepWaterScene>;
