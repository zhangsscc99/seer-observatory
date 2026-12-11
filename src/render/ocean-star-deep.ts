import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCameraObstacles, worldTerrainHeightAt, type CompassDir, type OceanStarWorld } from '../game/ocean-star.ts';
import type { OceanStarStreamConfig } from '../game/ocean-star-streaming.ts';
import {
  buildDeepWaterWorld, DEEP_CONTACT_SEAMS, DEEP_RUIN_ARCH, DEEP_WATER, DEEP_WATER_LANDMARKS, deepArchPart,
  type DeepReefAsset, type DeepStoneColumn, type DeepWaterRune,
} from '../game/space.ts';
import { buildDeepAccents } from './assets/ocean-star/deep-accents.ts';
import { DeepWaterPickups } from './deep-pickups.ts';
import { buildDeepWildlife } from './deep-wildlife.ts';
import { buildDeepSpill } from './assets/ocean-star/deep-spill.ts';
import { createOceanStarContactShadows, type RadialContactSpec } from './assets/ocean-star/contactShadow.ts';
import { createOceanStarGlbVariant, type LoadedGlbAsset, type OceanStarGlbId } from './assets/ocean-star/glb-loader.ts';
import { FAR_SHADOW_MIN_HEIGHT_M, INSTANCE_PASS_LAYER, type StaticInstanceBatch } from './assets/ocean-star/instanceVisibility.ts';
import { buildExpanded360Horizon, buildRidgeBackdrop, type DistantBackdropMeta } from './assets/ocean-star/landmarks.ts';
import { bakeRockCurvatureAttributes } from './assets/ocean-star/props.ts';
import {
  createDeepTerrainMaterial, createStratifiedRockMaterial, type OceanStarMaterials,
} from './assets/ocean-star/materials.ts';
import { registerSceneStreaming } from './assets/ocean-star/scene-stream-manifest.ts';
import { buildSeabedProps, createSeabedBatch } from './assets/ocean-star/seabed-props.ts';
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

function stoneGeometry(shape: DeepStoneColumn['shape'], seed = 0): THREE.BufferGeometry {
  const profile = PROFILES[shape];
  const rings = profile.map(([y, sx, sz, lean], ringIndex) => OUTLINE.map(([x, z], corner) => {
    const brokenTop = (shape === 'broken' && ringIndex === profile.length - 1) ? (Math.sin(corner * 1.6) - 1) * 0.075 : 0;
    const joint = (shape === 'spire' || shape === 'broken') && ringIndex !== 0
      ? Math.sin(ringIndex * 4.1 + corner * 3.4 + seed) * 0.067 : 0;
    return [x * sx + lean + joint, y + brokenTop + joint * 0.42, z * sz + joint];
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

function weatheredStone(geometry: THREE.BufferGeometry, seed = 0): THREE.BufferGeometry {
  const baked = bakeRockCurvatureAttributes(geometry, {
    botHex: 0xdaebeb, topHex: 0xfff4da, strataFreq: 0.64, seed,
  });
  geometry.dispose();
  return baked;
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

function buildReef(
  root: THREE.Group, mats: OceanStarMaterials, must: (id: OceanStarGlbId) => LoadedGlbAsset,
  batches: Map<THREE.InstancedMesh, StaticInstanceBatch>,
) {
  const groups = new Map<OceanStarGlbId, DeepReefAsset[]>();
  for (const spec of DEEP_WATER_LANDMARKS.reefAssets) {
    const placements = groups.get(spec.asset);
    if (placements) placements.push(spec);
    else groups.set(spec.asset, [spec]);
  }
  for (const [id, placements] of groups) {
    const asset = must(id);
    const plant = id === 'seaweed-green' || id === 'coral-blue';
    const material = createOceanStarGlbVariant(asset, mats, {
      tint: id === 'seaweed-green' ? 0x69bda5 : plant ? 0x86acd2 : 0xa9bdcf,
      satBoost: plant ? 0.79 : 0.64,
      brightness: plant ? 1.02 : 1.25,
      albedoFloor: plant ? 0.072 : 0.12,
      colorMode: 'none', glowKind: 'none', glowStrength: 0, recolorCoolStrength: 0,
    }, `deep-water:${id}`);
    const name = placements.length === 1 ? placements[0].id : `deep-${id}-instances`;
    const batch = createSeabedBatch(root, name, asset.geometry, material, placements.map(({ pos, size, turn }) => ({
      ...pos, rotY: turn, sx: size.x / asset.aspect.x, sy: size.y, sz: size.z / asset.aspect.z,
    })), { castShadow: true, receiveShadow: true, geometryLod: true });
    if (batch) batches.set(batch.mesh, batch);
  }
}

function addRuinArch(
  parent: THREE.Group, rock: THREE.MeshToonMaterial, solidMeshes: Set<THREE.Mesh>,
): void {
  const { innerRadius, outerRadius, springHeight, depth, rotation, stones } = DEEP_RUIN_ARCH;
  const site = deepArchPart(0);
  const parts: THREE.BufferGeometry[] = [];
  const legX = (innerRadius + outerRadius) * 0.5;
  const legWidth = outerRadius - innerRadius;
  for (const side of [-1, 1]) {
    const x = legX * side;
    const floor = deepArchPart(x).y - site.y - 0.17;
    parts.push(stoneGeometry('slab').scale(legWidth * 1.42, 0.48, depth * 1.23).translate(x, floor, 0));
    for (let i = 0; i < 3; i++) {
      const start = THREE.MathUtils.lerp(floor + 0.42, springHeight, i / 3);
      const end = THREE.MathUtils.lerp(floor + 0.42, springHeight, (i + 1) / 3);
      parts.push(stoneGeometry('slab').scale(legWidth * (i === 2 ? 1.14 : 1.02), end - start - 0.026, depth)
        .rotateY(((i % 2) - 0.5) * 0.13 * side).translate(x, start, 0));
    }
  }
  for (let i = 0; i < stones; i++) {
    const a = i * Math.PI / stones + 0.011;
    const b = (i + 1) * Math.PI / stones - 0.011;
    const outer = outerRadius + 0.055 * Math.sin(i * 4.95) + (i === (stones - 1) / 2 ? 0.15 : 0);
    const profile = new THREE.Shape();
    profile.moveTo(Math.cos(a) * innerRadius, Math.sin(a) * innerRadius);
    profile.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
    profile.lineTo(Math.cos((a + b) / 2) * (outer + 0.035), Math.sin((a + b) / 2) * (outer + 0.035));
    profile.lineTo(Math.cos(b) * outer, Math.sin(b) * outer);
    profile.lineTo(Math.cos(b) * innerRadius, Math.sin(b) * innerRadius);
    profile.closePath();
    const blockDepth = depth + Math.sin(i * 2.35) * 0.13;
    const stone = new THREE.ExtrudeGeometry(profile, {
      depth: blockDepth, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.042, bevelThickness: 0.055,
    });
    stone.deleteAttribute('uv');
    parts.push(stone.translate(0, springHeight, -blockDepth * 0.50));
  }
  const geometry = mergeGeometries(parts)!;
  parts.forEach((part) => part.dispose());
  const arch = new THREE.Mesh(weatheredStone(geometry), rock);
  arch.name = 'deep-ruin-arch';
  arch.position.set(site.x, site.y, site.z);
  arch.rotation.y = rotation;
  arch.castShadow = arch.receiveShadow = true;
  parent.add(arch);
  solidMeshes.add(arch);
}

const HORIZON_DIRECTIONS: readonly CompassDir[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export async function buildDeepWaterScene(
  mats: OceanStarMaterials, shallow: OceanStarWorld, assets: ReadonlyMap<OceanStarGlbId, LoadedGlbAsset>,
  cc0Shell: LoadedGlbAsset, streamConfig?: OceanStarStreamConfig,
) {
  const world = buildDeepWaterWorld(shallow);
  const wildlife = await buildDeepWildlife(world);
  const root = new THREE.Group();
  root.name = 'deep-water';
  const landmarks = new THREE.Group();
  landmarks.name = 'deep-water-landmarks';
  root.add(landmarks);
  const rock = createStratifiedRockMaterial(mats.gradientMap, mats.shared, {
    darkColor: 0x28485c, lightColor: 0xc3d5da, mossStrength: 0.19, normalStrength: 0.82,
    deepFaceLift: 0.47, topBoost: 0.44, topRimStrength: 0.43, warmPreserve: 0.48, coolShadowStrength: 0.48,
    triplanarScale: 0.62, strataStrength: 0.18, depthAttenScale: 0.66,
    causticMap: mats.causticMap, causticStrength: 0.24, causticTint: 0xc2ecf4,
  });
  rock.name = 'deep-water:stratified-slate';
  const obelisk = createStratifiedRockMaterial(mats.gradientMap, mats.shared, {
    darkColor: 0x4d666f, lightColor: 0xe6dfc9, mossStrength: 0.07, normalStrength: 0.69,
    deepFaceLift: 0.47, topBoost: 0.40, topRimStrength: 0.41, warmPreserve: 0.48, coolShadowStrength: 0.46,
    triplanarScale: 0.57, strataStrength: 0.14, depthAttenScale: 0.61,
    causticMap: mats.causticMap, causticStrength: 0.22, causticTint: 0xc8eef4,
  });
  obelisk.name = 'deep-water:obelisk-stone';
  const solidMeshes = new Set<THREE.Mesh>();
  const spill = buildDeepSpill();
  spill.apply(rock);
  spill.apply(obelisk);
  const contacts: RadialContactSpec[] = [];
  for (const [index, spec] of DEEP_WATER_LANDMARKS.columns.entries()) {
    const seed = index * 2.39996;
    const geometry = weatheredStone(stoneGeometry(spec.shape, seed).scale(spec.width, spec.height, spec.depth), seed);
    const mesh = new THREE.Mesh(geometry, spec.shape === 'obelisk' ? obelisk : rock);
    mesh.name = spec.id;
    mesh.position.set(spec.pos.x, spec.pos.y, spec.pos.z);
    mesh.rotation.y = spec.turn;
    mesh.castShadow = mesh.receiveShadow = true;
    if (spec.height >= FAR_SHADOW_MIN_HEIGHT_M) mesh.layers.enable(INSTANCE_PASS_LAYER.shadowFar);
    landmarks.add(mesh);
    solidMeshes.add(mesh);
    contacts.push({ x: spec.pos.x, z: spec.pos.z, sx: spec.width * 1.55, sz: spec.depth * 1.55, rotY: spec.turn });
  }
  for (const step of world.steps) {
    const bed = worldTerrainHeightAt(step.cx, step.cz, world) - 0.24;
    const geometry = weatheredStone(new THREE.BoxGeometry(step.halfX * 2, step.topY - bed, step.halfZ * 2));
    const mesh = new THREE.Mesh(geometry, rock);
    mesh.position.set(step.cx, (step.topY + bed) / 2, step.cz);
    mesh.rotation.y = step.rotY;
    mesh.name = step.id;
    mesh.receiveShadow = true;
    landmarks.add(mesh);
    solidMeshes.add(mesh);
  }
  addRuinArch(landmarks, rock, solidMeshes);
  for (const rune of DEEP_WATER_LANDMARKS.runes) landmarks.add(makeRune(rune));
  const must = (id: OceanStarGlbId) => {
    const asset = assets.get(id);
    if (!asset) throw new Error(`Missing Ocean Star asset ${id}`);
    return asset;
  };
  const batches = new Map<THREE.InstancedMesh, StaticInstanceBatch>();
  const props = new THREE.Group();
  props.name = 'deep-seabed-props';
  root.add(props);
  buildSeabedProps(world, mats, must, cc0Shell, (name, geometry, material, items, options) => {
    const batch = createSeabedBatch(props, name, geometry, material, items, { geometryLod: true, ...options });
    if (batch) batches.set(batch.mesh, batch);
  }, (x, z, sx, sz = sx, yOffset, rotY) => contacts.push({ x, z, sx, sz, yOffset, rotY }));
  buildReef(landmarks, mats, must, batches);
  buildDeepAccents(landmarks, mats, batches, contacts);
  for (const { pos, size, turn } of DEEP_WATER_LANDMARKS.reefAssets) {
    contacts.push({ x: pos.x, z: pos.z, sx: size.x * 1.22, sz: size.z * 1.22, rotY: turn });
  }
  const archLegX = (DEEP_RUIN_ARCH.innerRadius + DEEP_RUIN_ARCH.outerRadius) * 0.5;
  for (const side of [-1, 1]) {
    const { x, z } = deepArchPart(side * archLegX);
    contacts.push({ x, z, sx: DEEP_RUIN_ARCH.outerRadius - DEEP_RUIN_ARCH.innerRadius + 1.25,
      sz: DEEP_RUIN_ARCH.depth * 1.8, rotY: DEEP_RUIN_ARCH.rotation });
  }
  const contactShadows = createOceanStarContactShadows(contacts, [
    ...DEEP_CONTACT_SEAMS,
    ...world.steps.map((step) => ({ x: step.cx, z: step.cz + step.halfZ, length: step.halfX * 2, depth: 0.60, rotY: step.rotY })),
  ], world.terrainHeight);
  root.add(contactShadows.group);

  const ridge = buildRidgeBackdrop(mats);
  ridge.name = 'deep-ridge-backdrop';
  ridge.position.set(...DEEP_WATER.ridge.offset);
  ridge.scale.set(...DEEP_WATER.ridge.scale);
  const horizon = buildExpanded360Horizon(mats);
  horizon.group.position.set(...DEEP_WATER.horizon.offset);
  horizon.group.scale.set(...DEEP_WATER.horizon.scale);
  horizon.group.rotation.y = DEEP_WATER.horizon.yaw;
  root.add(ridge, horizon.group);
  root.updateMatrixWorld(true);
  const ridgeMeta = ridge.userData.distantBackdrop as DistantBackdropMeta;

  const terrainMaterial = createDeepTerrainMaterial(mats);
  spill.apply(terrainMaterial, true);
  const terrain = buildChunkedTerrainSystem(mats, world, terrainMaterial);
  const streaming = new OceanStarStreaming(root, streamConfig);
  registerSceneStreaming(streaming, root, null, world, assets, cc0Shell, batches, solidMeshes);
  root.add(terrain.group);
  terrain.registerStreaming(streaming);
  const cameraObstacles = buildCameraObstacles(world);
  const pickups = new DeepWaterPickups(world);
  root.add(wildlife, pickups.group);

  return {
    root,
    world,
    pickups,
    spill,
    contactShadows,
    ridgeMeta,
    horizonLayers: horizon.layerCount,
    terrain,
    streaming,
    lodBatches: [...batches.values()],
    cameraObstacles,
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

export type DeepWaterScene = Awaited<ReturnType<typeof buildDeepWaterScene>>;
