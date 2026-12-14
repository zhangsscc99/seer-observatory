import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCameraObstacles, worldTerrainHeightAt, type CompassDir, type OceanStarWorld } from '../game/ocean-star.ts';
import { buildDeepWildSpawns } from '../game/deep-wildlife.ts';
import type { OceanStarStreamConfig } from '../game/ocean-star-streaming.ts';
import {
  buildDeepWaterWorld, DEEP_CONTACT_SEAMS, DEEP_RUIN_ARCH, DEEP_WATER, DEEP_WATER_LANDMARKS, deepArchPart, deepStoneRings, deepStoneSeed,
  type DeepReefAsset, type DeepStoneColumn, type DeepWaterRune,
} from '../game/space.ts';
import { buildDeepAccents } from './assets/ocean-star/deep-accents.ts';
import { DeepWaterPickups } from './deep-pickups.ts';
import { OceanStarPets } from './ocean-star-pets.ts';
import { buildDeepSpill } from './assets/ocean-star/deep-spill.ts';
import { createOceanStarContactShadows, type RadialContactSpec } from './assets/ocean-star/contactShadow.ts';
import { createOceanStarGlbVariant, type GlbCalibration, type LoadedGlbAsset, type OceanStarGlbId } from './assets/ocean-star/glb-loader.ts';
import { FAR_SHADOW_MIN_HEIGHT_M, INSTANCE_PASS_LAYER, type StaticInstanceBatch } from './assets/ocean-star/instanceVisibility.ts';
import { buildExpanded360Horizon, buildRidgeBackdrop, type DistantBackdropMeta } from './assets/ocean-star/landmarks.ts';
import { bakeRockCurvatureAttributes } from './assets/ocean-star/props.ts';
import {
  createDeepTerrainMaterial, createSmallCoralMaterials, createStratifiedRockMaterial, type OceanStarMaterials,
} from './assets/ocean-star/materials.ts';
import { registerSceneStreaming } from './assets/ocean-star/scene-stream-manifest.ts';
import { buildSeabedProps, createSeabedBatch } from './assets/ocean-star/seabed-props.ts';
import { OceanStarStreaming } from './assets/ocean-star/streaming.ts';
import { buildChunkedTerrainSystem } from './assets/ocean-star/terrainChunks.ts';

function stoneGeometry(shape: DeepStoneColumn['shape'], seed = 0): THREE.BufferGeometry {
  const rings = deepStoneRings(shape, seed);
  const positions: number[] = [];
  const count = rings[0].length;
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

const DEEP_STONE_CALIBRATION: Partial<GlbCalibration> = {
  tint: 0xa9bdcf, satBoost: 0.64, brightness: 1.25, albedoFloor: 0.12,
  colorMode: 'none', glowKind: 'none', glowStrength: 0, recolorCoolStrength: 0,
};

// These variants retain the catalog geometry and maps. The height-fog uniforms
// come from the active deep scene, including when an asset also has a near batch.
const DEEP_REEF_CALIBRATION: Partial<Record<OceanStarGlbId, Partial<GlbCalibration>>> = {
  'coral-blue': { tint: 0x86b6de, satBoost: 0.84, brightness: 1.04, albedoFloor: 0.072 },
  'coral-orange': { tint: 0xdcc094, satBoost: 0.82, brightness: 1.09, albedoFloor: 0.073 },
  'coral-pink': { tint: 0xc0a3d8, satBoost: 0.76, brightness: 1.09, albedoFloor: 0.070, sssStrength: 0.14 },
  'coral-purple': { tint: 0xa4a6df, satBoost: 0.80, brightness: 1.09, albedoFloor: 0.073, sssStrength: 0.15 },
  'seaweed-green': { tint: 0x69bda5, satBoost: 0.79, brightness: 1.02, albedoFloor: 0.072 },
  'blob-green': { tint: 0x8ebba6, satBoost: 0.75, brightness: 1.10, albedoFloor: 0.072 },
  'mushroom-pink': { tint: 0xb4a4c9, satBoost: 0.67, brightness: 1.10, albedoFloor: 0.076, sssStrength: 0.09 },
  starfish: { tint: 0xd7bb9c, satBoost: 0.69, brightness: 1.15, albedoFloor: 0.078 },
  'stone-emblem': { colorMode: 'emblem-lilac', glowKind: 'cyan', glowStrength: 0.24 },
  crystal: { tint: 0x94d2e8, satBoost: 0.84, brightness: 1.12, glowKind: 'cyan', glowStrength: 0.38 },
  'cave-crystal': { tint: 0x9cc8ec, satBoost: 0.80, brightness: 1.12, glowKind: 'cyan', glowStrength: 0.34 },
  'cave-glow': { tint: 0x94cde6, satBoost: 0.72, brightness: 1.10, glowKind: 'cyan', glowStrength: 0.30 },
};

const REEF_DETAIL_RANGE: Partial<Record<OceanStarGlbId, number>> = {
  'blob-green': 22, starfish: 14, 'stone-emblem': 26, 'rock-pitted-a': 45,
  'cave-crystal': 31, 'cave-glow': 40, 'plateau-a': 49,
  'arch-large': 50, 'arch-small': 37, 'gate-ruin': 48,
};

function buildReef(
  root: THREE.Group, must: (id: OceanStarGlbId) => LoadedGlbAsset,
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
    const lodDist = REEF_DETAIL_RANGE[id];
    const name = placements.length === 1 ? placements[0].id : `deep-${id}-instances`;
    const batch = createSeabedBatch(root, name, asset.geometry, asset.material, placements.map(({ pos, size, turn }) => ({
      ...pos, rotY: turn, sx: size.x / asset.aspect.x, sy: size.y, sz: size.z / asset.aspect.z,
    })), {
      castShadow: lodDist === undefined, receiveShadow: true, geometryLod: lodDist === undefined ? true : undefined,
      mainOnly: lodDist !== undefined, lodDist,
    });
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
  cc0Shell: LoadedGlbAsset, shallowPets: OceanStarPets, streamConfig?: OceanStarStreamConfig,
) {
  const world = buildDeepWaterWorld(shallow);
  const cameraObstacles = buildCameraObstacles(world);
  const pets = new OceanStarPets(world, mats, cameraObstacles, buildDeepWildSpawns(world), shallowPets);
  await pets.load();
  const root = new THREE.Group();
  root.name = 'deep-water';
  const landmarks = new THREE.Group();
  landmarks.name = 'deep-water-landmarks';
  root.add(landmarks);
  const rock = createStratifiedRockMaterial(mats.gradientMap, mats.shared, {
    darkColor: 0x264462, lightColor: 0xc4d9e4, mossStrength: 0.19, normalStrength: 0.82,
    deepFaceLift: 0.48, topBoost: 0.46, topRimStrength: 0.52, warmPreserve: 0.48, coolShadowStrength: 0.50,
    triplanarScale: 0.28, strataFreq: 1.15, strataStrength: 0.13, depthAttenScale: 0.64,
    causticMap: mats.causticMap, causticStrength: 0.30, causticTint: 0xc2f2fa,
  });
  rock.name = 'deep-water:stratified-slate';
  const obelisk = createStratifiedRockMaterial(mats.gradientMap, mats.shared, {
    darkColor: 0x486274, lightColor: 0xe6e4d2, mossStrength: 0.07, normalStrength: 0.69,
    deepFaceLift: 0.48, topBoost: 0.42, topRimStrength: 0.49, warmPreserve: 0.48, coolShadowStrength: 0.48,
    triplanarScale: 0.38, strataFreq: 1.42, strataStrength: 0.12, depthAttenScale: 0.59,
    causticMap: mats.causticMap, causticStrength: 0.28, causticTint: 0xc8f4fa,
  });
  obelisk.name = 'deep-water:obelisk-stone';
  const solidMeshes = new Set<THREE.Mesh>();
  const spill = buildDeepSpill();
  spill.apply(rock);
  spill.apply(obelisk);
  const contacts: RadialContactSpec[] = [];
  for (const [index, spec] of DEEP_WATER_LANDMARKS.columns.entries()) {
    const seed = deepStoneSeed(index);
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
  const variants = new Map<OceanStarGlbId, LoadedGlbAsset>();
  const must = (id: OceanStarGlbId) => {
    const variant = variants.get(id);
    if (variant) return variant;
    const asset = assets.get(id);
    if (!asset) throw new Error(`Missing Ocean Star asset ${id}`);
    const material = createOceanStarGlbVariant(asset, mats, {
      ...DEEP_STONE_CALIBRATION, ...DEEP_REEF_CALIBRATION[id],
    }, `deep-water:${id}`);
    const deepAsset = { ...asset, material };
    variants.set(id, deepAsset);
    return deepAsset;
  };
  const batches = new Map<THREE.InstancedMesh, StaticInstanceBatch>();
  const props = new THREE.Group();
  props.name = 'deep-seabed-props';
  root.add(props);
  const reefTints = (['coral-pink', 'coral-purple', 'coral-orange', 'coral-blue'] as const)
    .map(id => DEEP_REEF_CALIBRATION[id]!.tint!);
  const deepMats = { ...mats, ...createSmallCoralMaterials(mats.shared, reefTints) };
  buildSeabedProps(world, deepMats, must, cc0Shell, (name, geometry, material, items, options) => {
    const batch = createSeabedBatch(props, name, geometry, material, items, { geometryLod: true, ...options });
    if (batch) batches.set(batch.mesh, batch);
  }, (x, z, sx, sz = sx, yOffset, rotY, sediment) => contacts.push({ x, z, sx, sz, yOffset, rotY, sediment }));
  buildReef(landmarks, must, batches);
  buildDeepAccents(landmarks, deepMats, batches, contacts);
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
  ], world.terrainHeight, mats.shared.uSunDirWorld);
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
  const pickups = new DeepWaterPickups(world);
  root.add(pets.group, pickups.group);

  return {
    root,
    world,
    pickups,
    pets,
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
