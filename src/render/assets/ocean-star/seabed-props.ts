import * as THREE from 'three';
import { mulberry32 } from '../../../game/rng.ts';
import { terrainNormalAt, worldTerrainHeightAt, type OceanStarWorld, type Placement } from '../../../game/ocean-star.ts';
import { buildBladeLods, buildGeometryLods, type GeometryLods } from './geometryLod.ts';
import type { LoadedGlbAsset, OceanStarGlbId } from './glb-loader.ts';
import { StaticInstanceBatch } from './instanceVisibility.ts';
import { buildLandmarkSilhouetteGeometry } from './landmarks.ts';
import type { OceanStarMaterials } from './materials.ts';
import {
  createBoulderGeometry, createGrassTuftGeometry, createPebbleGeometry, createSeagrassBladeGeometry,
  createSmallCoralGeometry, PEBBLE_RADII,
} from './props.ts';

export interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
  sx: number;
  sy: number;
  sz: number;
  rotX?: number;
  rotZ?: number;
}

export interface SeabedBatchOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  lodDist?: number;
  minPixels?: number;
  lodDrawLimit?: 1 | 2;
  lodPixelRatio?: number;
  geometryLod?: true | GeometryLods;
  mainOnly?: boolean;
  battleFade?: boolean;
}

// Bright rims against the lagoon floor need a tighter error bound than
// the same shapes behind the canyon's denser fog. Both remain subpixel.
export function coralLod(deep: boolean): SeabedBatchOptions {
  return { geometryLod: true, minPixels: 6, lodPixelRatio: deep ? 1.35 : 2.2 };
}

export function buildInstancedFromTransforms(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: readonly InstanceTransform[],
  opts: SeabedBatchOptions = {},
): THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material> {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  mesh.name = name;
  mesh.castShadow = Boolean(opts.castShadow);
  mesh.receiveShadow = Boolean(opts.receiveShadow);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const t = items[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(t.rotX ?? 0, t.rotY, t.rotZ ?? 0);
    dummy.scale.set(t.sx, t.sy, t.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

export function createSeabedBatch(
  root: THREE.Group,
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: readonly InstanceTransform[],
  opts: SeabedBatchOptions = {},
): StaticInstanceBatch | null {
  if (!items.length) return null;
  const mesh = buildInstancedFromTransforms(name, geo, mat, items, opts);
  root.add(mesh);
  return new StaticInstanceBatch(mesh, root, {
    maxDistance: opts.lodDist,
    minPixels: opts.minPixels,
    lodDrawLimit: opts.lodDrawLimit,
    lodPixelRatio: opts.lodPixelRatio,
    lods: opts.geometryLod === true ? buildGeometryLods(geo) : opts.geometryLod,
    mainOnly: opts.mainOnly,
    battleFade: opts.battleFade,
  });
}

/** Render the same placement kinds and LODs on either seabed. */
export function buildSeabedProps(
  world: OceanStarWorld,
  mats: OceanStarMaterials,
  must: (id: OceanStarGlbId) => LoadedGlbAsset,
  cc0Shell: LoadedGlbAsset,
  addInstancedBatch: (
    name: string, geo: THREE.BufferGeometry, mat: THREE.Material,
    items: readonly InstanceTransform[], opts?: SeabedBatchOptions,
  ) => void,
  addContactShadow: (x: number, z: number, rx: number, rz?: number, yOff?: number, rotY?: number, sediment?: boolean) => void,
): number {
  let seagrassBandGroups = 0;
  // ── 2. LAYOUT-DRIVEN INSTANCED GLB BATCHES (100% from src/game/ocean-star.ts, with distance LOD!) ──
  const byKindNonFar = (kind: Placement['kind'], variant?: number) =>
    world.placements.filter(
      (p) => p.tier !== 'far' && p.kind === kind && (variant === undefined || p.variant === variant),
    );
  const byKindFar = (kind: Placement['kind']) =>
    world.placements.filter((p) => p.tier === 'far' && p.kind === kind);

  // Blue pitted reef rocks: core REF1 rocks use rock-pitted-b.glb; outer mid-lagoon & perimeter ring
  // use sculpted stratified blue-slate archetypes (20x leaner triangles + richer triplanar geological strata!)
  {
    const nearBlueRocks = byKindNonFar('boulder-blue').filter((p) => p.tier === 'near');
    const asset = must('rock-pitted-b');
    const nearTransforms: InstanceTransform[] = nearBlueRocks.map((p) => ({
      x: p.pos.x,
      y: p.pos.y - 0.18,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x * 1.15,
      sy: p.scale.y * 1.32,
      sz: p.scale.z * 1.15,
    }));
    addInstancedBatch('rock-pitted-b-glb-instanced', asset.geometry, asset.material, nearTransforms, {
      castShadow: true,
      receiveShadow: true,
      lodDist: 56,
    });
    for (const p of nearBlueRocks) {
      addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.3, p.scale.z * 1.3);
    }

    // Outer mid-lagoon & perimeter blue reef rocks -> 3 stratified sculpted archetypes with mats.boulderBlue
    const midBlueRocks = byKindNonFar('boulder-blue').filter((p) => p.tier === 'mid');
    for (let v = 0; v < 3; v++) {
      const subset = midBlueRocks.filter((p) => p.variant % 3 === v);
      if (!subset.length) continue;
      const geo = createBoulderGeometry(v * 2);
      const transforms: InstanceTransform[] = subset.map((p, idx) => ({
        x: p.pos.x,
        y: p.pos.y - 0.14,
        z: p.pos.z,
        rotY: p.rotY,
        rotX: Math.sin(idx * 1.9 + v) * 0.08,
        rotZ: Math.cos(idx * 1.5 - v) * 0.08,
        sx: p.scale.x * 1.08,
        sy: p.scale.y * 1.16,
        sz: p.scale.z * 1.08,
      }));
      addInstancedBatch(`boulder-blue-outer-v${v}`, geo, mats.boulderBlue, transforms, {
        castShadow: true,
        receiveShadow: true,
        lodDist: 92,
      });
      for (const p of subset) {
        addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.4, p.scale.z * 1.4, 0.024, p.rotY);
      }
    }
  }

  // The shallow foreground framing rule is tied to the lagoon camera. At
  // the canyon entrance it would turn ordinary stones into dark silhouettes.
  const isLimestone = (p: Placement) => world.id === 'deep' &&
    (p.tier === 'near' || Math.max(p.scale.x, p.scale.z) <= 1.5);
  const limestone = byKindNonFar('boulder-grey').filter(isLimestone);

  // Sculpted stratified seabed boulders (6 distinct rock archetypes with varied slope tilts;
  // foreground-margin rocks z > 7.2 use darkened fgFrameRock for A38 ② 3-tier value framing!)
  for (let v = 0; v < 6; v++) {
    const greyList = byKindNonFar('boulder-grey', v).filter((p) => !isLimestone(p));
    if (!greyList.length) continue;
    const geo = createBoulderGeometry(v);
    const nearGrey = greyList.filter((p) => p.tier === 'near' && p.pos.z <= 7.2);
    const fgGrey = greyList.filter((p) => p.tier === 'near' && p.pos.z > 7.2);
    const midGrey = greyList.filter((p) => p.tier === 'mid');
    if (nearGrey.length) {
      const transforms: InstanceTransform[] = nearGrey.map((p, idx) => ({
        x: p.pos.x,
        y: p.pos.y - 0.10,
        z: p.pos.z,
        rotY: p.rotY,
        rotX: Math.sin(idx * 2.17 + v * 1.3) * 0.09,
        rotZ: Math.cos(idx * 1.73 - v * 0.9) * 0.09,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      addInstancedBatch(`boulder-grey-v${v}`, geo, mats.boulderGrey, transforms, {
        castShadow: true,
        receiveShadow: true,
        lodDist: 64,
      });
      for (const p of nearGrey) addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.85, p.scale.z * 1.75);
    }
    if (fgGrey.length) {
      const transforms: InstanceTransform[] = fgGrey.map((p, idx) => ({
        x: p.pos.x,
        y: p.pos.y - 0.10,
        z: p.pos.z,
        rotY: p.rotY,
        rotX: Math.sin(idx * 2.17 + v * 1.3) * 0.09,
        rotZ: Math.cos(idx * 1.73 - v * 0.9) * 0.09,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      addInstancedBatch(`boulder-fg-v${v}`, geo, mats.fgFrameRock, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 56,
      });
      for (const p of fgGrey) addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.85, p.scale.z * 1.75);
    }
    if (midGrey.length) {
      const transforms: InstanceTransform[] = midGrey.map((p, idx) => ({
        x: p.pos.x,
        y: p.pos.y - 0.12,
        z: p.pos.z,
        rotY: p.rotY,
        rotX: Math.sin(idx * 2.17 + v * 1.3) * 0.08,
        rotZ: Math.cos(idx * 1.73 - v * 0.9) * 0.08,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      addInstancedBatch(`boulder-grey-outer-v${v}`, geo, mats.boulderGrey, transforms, {
        castShadow: true,
        receiveShadow: true,
        lodDist: 90,
      });
      for (const p of midGrey) {
        addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.85, p.scale.z * 1.75, 0.024, p.rotY);
      }
    }
  }

  // Pink branching corals -> coral-pink.glb (distance LOD preserves REF1 + local neighborhood)
  {
    const asset = must('coral-pink');
    const list = byKindNonFar('pink-coral');
    const transforms: InstanceTransform[] = list.map((p) => ({
      x: p.pos.x,
      y: p.pos.y - 0.08,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x * 1.32,
      sy: p.scale.y * 1.38,
      sz: p.scale.z * 1.32,
    }));
    addInstancedBatch('coral-pink-glb-instanced', asset.geometry, asset.material, transforms, {
      castShadow: true,
      receiveShadow: true,
      lodDist: 40,
    });
    for (const p of list) {
      addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.2, p.scale.z * 1.2);
    }
  }

  // Purple branching corals -> coral-purple.glb
  {
    const asset = must('coral-purple');
    const list = byKindNonFar('purple-coral');
    const transforms: InstanceTransform[] = list.map((p) => ({
      x: p.pos.x,
      y: p.pos.y - 0.05,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x * 1.22,
      sy: p.scale.y * 1.28,
      sz: p.scale.z * 1.22,
    }));
    addInstancedBatch('coral-purple-glb-instanced', asset.geometry, asset.material, transforms, {
      castShadow: false,
      receiveShadow: true,
      lodDist: 40,
    });
    for (const p of list) {
      addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.1, p.scale.z * 1.1);
    }
  }

  // Orange coral tufts -> coral-orange.glb
  {
    const asset = must('coral-orange');
    const list = byKindNonFar('orange-tuft');
    const transforms: InstanceTransform[] = list.map((p) => ({
      x: p.pos.x,
      y: p.pos.y - 0.06,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x * 1.08,
      sy: p.scale.y * 1.12,
      sz: p.scale.z * 1.08,
    }));
    addInstancedBatch('orange-tuft-glb-instanced', asset.geometry, asset.material, transforms, {
      castShadow: false,
      receiveShadow: true,
      lodDist: 40,
      geometryLod: true,
    });
    for (const p of list) {
      addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.02, p.scale.z * 1.02);
    }
  }

  // Blue glowing corals -> coral-blue.glb
  {
    const asset = must('coral-blue');
    const list = byKindNonFar('blue-coral');
    const transforms: InstanceTransform[] = list.map((p) => ({
      x: p.pos.x,
      y: p.pos.y,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x,
      sy: p.scale.y,
      sz: p.scale.z,
    }));
    addInstancedBatch('coral-blue-glb-instanced', asset.geometry, asset.material, transforms, {
      castShadow: false,
      receiveShadow: true,
      lodDist: 40,
    });
    for (const p of list) {
      addContactShadow(p.pos.x, p.pos.z, p.scale.x * 0.9, p.scale.z * 0.9);
    }
  }

  // Seaweed / agave crowns -> seaweed-green.glb (current-swaying + LoD)
  {
    const asset = must('seaweed-green');
    const list = byKindNonFar('agave-tuft');
    const transforms: InstanceTransform[] = list.map((p) => ({
      x: p.pos.x,
      y: p.pos.y - 0.06,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x * 1.95,
      sy: p.scale.y * 1.95,
      sz: p.scale.z * 1.95,
    }));
    addInstancedBatch('seaweed-green-glb-instanced', asset.geometry, asset.material, transforms, {
      castShadow: false,
      receiveShadow: true,
      lodDist: 40,
      geometryLod: true,
    });
    for (const p of list) {
      if (p.tier === 'near' && p.pos.y < 1.2) addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.5, p.scale.z * 1.5);
    }
  }

  // Pastel mushrooms -> mushroom-pink.glb (LoD)
  {
    const asset = must('mushroom-pink');
    const list = byKindNonFar('mushroom-cluster');
    const transforms: InstanceTransform[] = list.map((p) => ({
      x: p.pos.x,
      y: p.pos.y - 0.04,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x * 0.68,
      sy: p.scale.y * 0.62,
      sz: p.scale.z * 0.68,
    }));
    addInstancedBatch('mushroom-pink-glb-instanced', asset.geometry, asset.material, transforms, {
      castShadow: false,
      receiveShadow: true,
      lodDist: 34,
    });
    for (const p of list) {
      if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 0.95, p.scale.z * 0.95, 0.016);
    }
  }

  // Glowing cyan crystals -> crystal.glb
  {
    const asset = must('crystal');
    const list = byKindNonFar('crystal-cluster');
    const transforms: InstanceTransform[] = list.map((p) => ({
      x: p.pos.x,
      y: p.pos.y - 0.05,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x * 1.28,
      sy: p.scale.y * 1.28,
      sz: p.scale.z * 1.28,
    }));
    addInstancedBatch('crystal-glb-instanced', asset.geometry, asset.material, transforms, {
      castShadow: false,
      receiveShadow: true,
      lodDist: 40,
    });
    for (const p of list) {
      if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.12, p.scale.z * 1.12);
    }
  }

  // ── 2B. FAR-HORIZON SOLID REEF OUTCROPS, CORAL SPIRES & KELP GROVES (r = 48..112m, lean low-poly!) ──
  {
    const farRocks = [...byKindFar('boulder-grey'), ...byKindFar('boulder-blue')];
    if (farRocks.length) {
      const farRockGeo = new THREE.IcosahedronGeometry(1.0, 1);
      const transforms: InstanceTransform[] = farRocks.map((p) => ({
        x: p.pos.x,
        y: p.pos.y + p.scale.y * 0.35,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x,
        sy: p.scale.y * 0.9,
        sz: p.scale.z,
      }));
      addInstancedBatch('far-horizon-reefs-instanced', farRockGeo, mats.ridgeNear, transforms, {
        castShadow: true,
        receiveShadow: true,
        lodDist: 175,
        battleFade: false,
      });
      for (const p of farRocks) {
        addContactShadow(p.pos.x, p.pos.z, p.scale.x * 2.1, p.scale.z * 2.1, 0.028, p.rotY);
      }
    }
    const farCorals = byKindFar('small-coral');
    if (farCorals.length) {
      const transforms: InstanceTransform[] = farCorals.map((p) => ({
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 2.6,
        sy: p.scale.y * 2.1,
        sz: p.scale.z * 2.1,
      }));
      addInstancedBatch(
        'far-horizon-corals-instanced',
        createSmallCoralGeometry(3),
        mats.smallCoralCyan,
        transforms,
        { castShadow: false, receiveShadow: false, lodDist: 175, lodDrawLimit: 1, battleFade: false,
          ...coralLod(world.id === 'deep') },
      );
    }
    const farKelp = byKindFar('seagrass-blade');
    if (farKelp.length) {
      const transforms: InstanceTransform[] = farKelp.map((p) => ({
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 0.30,
        sy: p.scale.y * 0.24,
        sz: p.scale.z * 0.30,
      }));
      addInstancedBatch(
        'far-horizon-kelp-instanced',
        buildLandmarkSilhouetteGeometry('kelp-forest'),
        mats.distantSilhouette,
        transforms,
        { castShadow: false, receiveShadow: false, lodDist: 175, battleFade: false },
      );
    }
  }

  // ── 3. HIGH-DENSITY SEABED SCATTER (150+ ON-SCREEN: GRASS, SEAGRASS, SMALL CORALS, PEBBLES, CC0 SHELLS) ──

  // Stylized coastal grass & moss tufts
  {
    const transforms: InstanceTransform[] = byKindNonFar('grass-tuft').map((p) => ({
      x: p.pos.x,
      y: p.pos.y - 0.02,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x,
      sy: p.scale.y,
      sz: p.scale.z,
    }));
    const grassLods = buildBladeLods((lod) => createGrassTuftGeometry(undefined, undefined, lod));
    addInstancedBatch('grass-tuft-instanced', grassLods[0].geometry, mats.grass, transforms, {
      castShadow: false,
      receiveShadow: true,
      lodDist: 38,
      geometryLod: grassLods,
    });
  }

  // 3 Flowing Underwater Seagrass Bands aligned to SEABED_CURRENT_DIR (3 distinct InstancedMesh groups, MAP-PLAN §4)
  // + outer mid-lagoon swaying seagrass/kelp clusters (OS-WORLD)
  {
    const bladeLods = buildBladeLods((lod) => createSeagrassBladeGeometry(undefined, undefined, lod));
    const bladeGeo = bladeLods[0].geometry;
    const nonFarSeagrass = byKindNonFar('seagrass-blade');
    for (let bIdx = 0; bIdx < world.ecology.seagrassBands.length; bIdx++) {
      const band = world.ecology.seagrassBands[bIdx];
      const bandPlacements = nonFarSeagrass.filter((p) => p.bandId === band.id);
      if (!bandPlacements.length) continue;
      const transforms: InstanceTransform[] = bandPlacements.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.03,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      const zoneMat =
        band.zone === 'shallow-shoal'
          ? mats.seagrassShallow
          : band.zone === 'deep-reef'
            ? mats.seagrassDeep
            : mats.seagrassMid;
      addInstancedBatch(`seagrass-band-${bIdx}-${band.id}`, bladeGeo, zoneMat, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 46,
        geometryLod: bladeLods,
      });
      seagrassBandGroups++;
    }
    const outerSeagrass = nonFarSeagrass.filter((p) => !p.bandId);
    if (outerSeagrass.length > 0) {
      const transforms: InstanceTransform[] = outerSeagrass.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.03,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      addInstancedBatch('seagrass-blade-outer-instanced', bladeGeo, world.id === 'deep' ? mats.seagrassDeep : mats.seagrass, transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 44,
        geometryLod: bladeLods,
      });
    }
  }

  // Small reef coral clusters & sea-fans (across 4 stylized variants)
  {
    const coralMats = [
      mats.smallCoralPink,
      mats.smallCoralPurple,
      mats.smallCoralOrange,
      mats.smallCoralCyan,
    ];
    for (let v = 0; v < 4; v++) {
      const list = byKindNonFar('small-coral', v);
      if (!list.length) continue;
      const transforms: InstanceTransform[] = list.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.02,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x,
        sy: p.scale.y,
        sz: p.scale.z,
      }));
      addInstancedBatch(`small-coral-v${v}-instanced`, createSmallCoralGeometry(v), coralMats[v], transforms, {
        castShadow: false,
        receiveShadow: true,
        lodDist: 42,
        ...coralLod(world.id === 'deep'),
        lodDrawLimit: list.length <= 16 ? 1 : 2,
      });
      for (const p of list) {
        if (p.tier === 'near') addContactShadow(p.pos.x, p.pos.z, p.scale.x * 1.15, p.scale.z * 1.15, 0.018, p.rotY);
      }
    }
  }

  // Both sizes use the same profiles. Keep the longer visibility range and
  // shadow casting of reef stones separate from the much smaller loose gravel.
  const up = new THREE.Vector3(0, 1, 0);
  for (let v = 0; v < PEBBLE_RADII.length; v++) {
    const [rx, ry, rz] = PEBBLE_RADII[v];
    const chips = byKindNonFar('pebble', v);
    const blocks = limestone.filter((p) => p.variant % PEBBLE_RADII.length === v);
    for (const list of [chips, blocks]) {
      if (!list.length) continue;
      const large = list === blocks;
      const geo = createPebbleGeometry(v, large);
      geo.computeBoundingBox();
      const height = geo.boundingBox!.max.y - geo.boundingBox!.min.y;
      const transforms = list.map(({ pos: { x, z }, rotY, scale }) => {
        const random = mulberry32(Math.round(x * 1000) * 65537 + Math.round(z * 1000));
        const burial = large ? 0.18 + random() * 0.17 : random() * 0.35;
        const sx = large ? scale.x / rx : scale.x;
        const sy = large ? scale.y * 0.61 / ry : scale.y;
        const sz = large ? scale.z / rz : scale.z;
        const n = terrainNormalAt(x, z, world);
        const tilt = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(n.x, n.y, n.z));
        const rotation = new THREE.Euler().setFromQuaternion(tilt.multiply(
          new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - 0.5) * 0.18, rotY, (random() - 0.5) * 0.18, 'YXZ')),
        ));
        const y = worldTerrainHeightAt(x, z, world) - burial * sy * height;
        addContactShadow(x, z, 3.6 * rx * sx, 3.6 * rz * sz, large ? 0.022 : 0.008, rotY, true);
        return { x, y, z, sx, sy, sz, rotX: rotation.x, rotY: rotation.y, rotZ: rotation.z };
      });
      addInstancedBatch(large ? `boulder-limestone-v${v}` : `coastal-pebbles-v${v}-instanced`, geo, mats.pebble, transforms, {
        castShadow: large, receiveShadow: true, lodDist: large ? 90 : 34,
      });
    }
  }

  // Poly Haven CC0 Seashells (`lambis_shell.glb`) — nestled half-buried in sand with nacreous iridescence (#04)
  {
    const shells = byKindNonFar('seashell');
    const transforms: InstanceTransform[] = shells.map((p, idx) => ({
      x: p.pos.x,
      y: p.pos.y - 0.035,
      z: p.pos.z,
      rotY: p.rotY,
      rotX: Math.sin(idx * 2.13) * 0.14,
      rotZ: Math.cos(idx * 1.81) * 0.14,
      sx: p.scale.x * 0.34,
      sy: p.scale.y * 0.34,
      sz: p.scale.z * 0.34,
    }));
    addInstancedBatch('cc0-seashells-instanced', cc0Shell.geometry, cc0Shell.material, transforms, {
      castShadow: false,
      receiveShadow: true,
      lodDist: 34,
      geometryLod: true,
    });
    for (const p of shells) {
      if (p.tier === 'near') {
        const sx = p.scale.x * 0.34;
        addContactShadow(p.pos.x, p.pos.z, sx * 2.1, sx * 1.9, 0.014, p.rotY);
      }
    }
  }

  return seagrassBandGroups;
}
