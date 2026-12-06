// Playable Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩) scene builder,
// stylized cel-shaded daylight environment integrating 20 compressed Tripo GLB assets
// calibrated to docs/OCEAN-STAR-REFERENCE.md (REF1 50% / REF2 25% / REF3 15% / REF4 10%),
// with instant procedural placeholders & automatic fallback.
import * as THREE from 'three';
import { CABIN } from '../game/cabin.ts';
import {
  analyzeOceanStarWalkability,
  buildOceanStarWorld,
  OCEAN_STAR,
  OceanStarWalker,
  REQUIRED_ANCHORS,
  terrainHeightAt,
  zoneLabel,
  type AnchorName,
  type OceanStarWorld,
  type Placement,
  type WalkabilityReport,
} from '../game/ocean-star.ts';
import { clamp, mulberry32 } from '../game/rng.ts';
import {
  buildBlobCoral,
  buildCaveOpening,
  buildEmblemSlab,
  buildOrangeCoral,
  buildPittedCliff,
  buildRidgeBackdrop,
  buildSandstoneTerrace,
  buildStarfish,
  createAgaveTuftGeometry,
  createBoulderGeometry,
  createBranchCoralGeometry,
  createCrystalClusterGeometry,
  createGrassTuftGeometry,
  createMushroomClusterGeometries,
  createSpikyTuftGeometry,
  getOceanStarMaterials,
  oceanStarGlbBank,
  type GlbLoadSummary,
  type LoadedGlbAsset,
  type OceanStarGlbId,
  type OceanStarMaterials,
} from './assets/ocean-star/index.ts';

export interface OceanStarCameraPreset {
  name: string;
  label: string;
  pos: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
}

export const OCEAN_STAR_CAMERA_PRESETS: readonly OceanStarCameraPreset[] = [
  {
    name: 'ref4-hero',
    label: 'REF1 主视角全景',
    pos: [0.3, 3.2, 11.4],
    lookAt: [0.4, 2.3, -8.5],
    fov: 56,
  },
  {
    name: 'emblem-closeup',
    label: '叶纹石碑与气孔青岩',
    pos: [-0.8, 2.2, 9.2],
    lookAt: [-6.4, 2.0, 2.5],
    fov: 54,
  },
  {
    name: 'terrace-cave',
    label: '层叠砂岩与水晶洞口',
    pos: [1.2, 2.8, 4.2],
    lookAt: [9.5, 1.8, -5.5],
    fov: 56,
  },
  {
    name: 'overview',
    label: '浅滩高空俯瞰',
    pos: [0.0, 15.5, 16.5],
    lookAt: [0.0, 1.0, -4.0],
    fov: 60,
  },
];

interface BuiltOceanStarScene {
  group: THREE.Group;
  mats: OceanStarMaterials;
  skyMesh: THREE.Mesh;
  motes: THREE.Points;
  assetsReady: Promise<void>;
  update(t: number, camPos: THREE.Vector3): void;
}

function buildGroundMesh(mats: OceanStarMaterials): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(54, 48, 56, 50);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);

  const cSand = new THREE.Color(0xf6df92);
  const cMoss = new THREE.Color(0xb2c854);
  const cEdge = new THREE.Color(0x92ac54);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 2.0;
    const y = terrainHeightAt(x, z);
    pos.setXYZ(i, x, y, z);

    // Winding central warm golden sand path blending into sunlit olive-lime coastal moss
    const pathCenterX = -0.7 + 0.16 * z + Math.sin(z * 0.25) * 0.9;
    const distFromPath = Math.abs(x - pathCenterX);
    const mossBlend = clamp((distFromPath - 2.1) / 4.0, 0, 1);
    const outerBlend = clamp((Math.hypot(x, z + 2.0) - 10.5) / 8.5, 0, 1);

    tmp.copy(cSand).lerp(cMoss, mossBlend * 0.85).lerp(cEdge, outerBlend * 0.35);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mats.ground);
  mesh.name = 'coral-shoal-ground';
  return mesh;
}

function buildAmbientMotes(): THREE.Points {
  const count = 64;
  const rng = mulberry32(8842);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() - 0.5) * 24;
    positions[i * 3 + 1] = 0.8 + rng() * 5.8;
    positions[i * 3 + 2] = -10 + rng() * 18;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, 'rgba(255, 252, 224, 0.95)');
  g.addColorStop(0.5, 'rgba(255, 244, 196, 0.45)');
  g.addColorStop(1, 'rgba(255, 244, 196, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(c);

  const mat = new THREE.PointsMaterial({
    color: 0xfff8d6,
    map,
    size: 0.22,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = 'coastal-pollen-motes';
  return pts;
}

interface InstanceTransform {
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

function buildInstancedFromTransforms(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: InstanceTransform[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  mesh.name = name;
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

function buildInstancedBatch(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: Placement[],
): THREE.InstancedMesh {
  return buildInstancedFromTransforms(
    name,
    geo,
    mat,
    items.map((p) => ({
      x: p.pos.x,
      y: p.pos.y,
      z: p.pos.z,
      rotY: p.rotY,
      sx: p.scale.x,
      sy: p.scale.y,
      sz: p.scale.z,
    })),
  );
}

/** Create a single non-instanced mesh sharing a loaded GLB's geometry & material. */
function makeGlbMesh(
  asset: LoadedGlbAsset,
  opts: {
    pos?: [number, number, number];
    rot?: [number, number, number];
    scale?: number | [number, number, number];
  } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(asset.geometry, asset.material);
  if (opts.pos) mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
  if (opts.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
  if (typeof opts.scale === 'number') {
    mesh.scale.setScalar(opts.scale);
  } else if (opts.scale) {
    mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  }
  return mesh;
}

/** Swap children of an anchor group cleanly while keeping the anchor group's exact name & transform. */
function replaceGroupContents(anchorGroup: THREE.Group, replacement: THREE.Object3D[]): void {
  while (anchorGroup.children.length > 0) {
    anchorGroup.remove(anchorGroup.children[0]);
  }
  for (const child of replacement) {
    anchorGroup.add(child);
  }
}

function buildOceanStarScene(world: OceanStarWorld): BuiltOceanStarScene {
  const group = new THREE.Group();
  group.name = 'ocean-star-scene';
  const mats = getOceanStarMaterials();

  // ── Stylized sunlit coastal lighting calibrated to REF1 ──
  const hemi = new THREE.HemisphereLight(0xaee0ff, 0xebd482, 1.5);
  hemi.position.set(0, 30, 0);
  group.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff5dc, 1.68);
  sun.position.set(-16, 26, 18);
  group.add(sun);

  const rimFill = new THREE.DirectionalLight(0xb2c0ff, 0.52);
  rimFill.position.set(18, 12, -16);
  group.add(rimFill);

  // ── Stylized daytime sky dome with drifting cream clouds ──
  const skyGeo = new THREE.SphereGeometry(180, 24, 16);
  const skyMesh = new THREE.Mesh(skyGeo, mats.sky);
  skyMesh.name = 'ocean-star-sky';
  group.add(skyMesh);

  // ── Ground clearing (warm golden sand + olive moss + soft REF3 caustic bands) ──
  group.add(buildGroundMesh(mats));

  // ── The 8 hero anchors: instant procedural placeholders (also automatic fallback!) ──
  const heroBuilders: Record<AnchorName, (m: OceanStarMaterials) => THREE.Group> = {
    'pitted-cliff': buildPittedCliff,
    'emblem-slab': buildEmblemSlab,
    'orange-coral': buildOrangeCoral,
    'sandstone-terrace': buildSandstoneTerrace,
    'cave-opening': buildCaveOpening,
    'blob-coral': buildBlobCoral,
    starfish: buildStarfish,
    'ridge-backdrop': buildRidgeBackdrop,
  };

  const anchorGroups = new Map<AnchorName, THREE.Group>();
  for (const p of world.placements) {
    if (p.anchor && heroBuilders[p.anchor]) {
      const container = new THREE.Group();
      container.name = p.name;
      container.position.set(p.pos.x, p.pos.y, p.pos.z);
      container.rotation.y = p.rotY;
      container.scale.set(p.scale.x, p.scale.y, p.scale.z);
      container.add(heroBuilders[p.anchor](mats));
      group.add(container);
      anchorGroups.set(p.anchor, container);
    }
  }

  // ── Procedural prop batches (kept live as instant placeholders + fallback if deferred GLBs fail) ──
  const byKindAndVariant = (kind: Placement['kind'], variant?: number) =>
    world.placements.filter((p) => p.kind === kind && (variant === undefined || p.variant === variant));

  const procPropBatches = new Map<string, THREE.Object3D[]>();
  const registerProp = (key: string, obj: THREE.Object3D) => {
    group.add(obj);
    const list = procPropBatches.get(key) ?? [];
    list.push(obj);
    procPropBatches.set(key, list);
  };
  const hideProcProp = (key: string) => {
    const list = procPropBatches.get(key);
    if (!list) return;
    for (const o of list) o.visible = false;
  };

  for (let v = 0; v < 3; v++) {
    const gBoulder = createBoulderGeometry(v);
    const greyList = byKindAndVariant('boulder-grey', v);
    if (greyList.length) registerProp('boulder-grey', buildInstancedBatch(`boulder-grey-v${v}`, gBoulder, mats.boulderGrey, greyList));
    const blueList = byKindAndVariant('boulder-blue', v);
    if (blueList.length) registerProp('boulder-blue', buildInstancedBatch(`boulder-blue-v${v}`, gBoulder, mats.boulderBlue, blueList));
  }

  for (let v = 0; v < 2; v++) {
    const gCoral = createBranchCoralGeometry(v);
    const pinks = byKindAndVariant('pink-coral', v);
    if (pinks.length) registerProp('pink-coral', buildInstancedBatch(`pink-coral-v${v}`, gCoral, mats.pinkCoral, pinks));
    const purples = byKindAndVariant('purple-coral', v);
    if (purples.length) registerProp('purple-coral', buildInstancedBatch(`purple-coral-v${v}`, gCoral, mats.purpleCoral, purples));
  }

  const tufts = byKindAndVariant('orange-tuft');
  if (tufts.length) {
    registerProp('orange-tuft', buildInstancedBatch('orange-tuft-batch', createSpikyTuftGeometry(), mats.orangeTuft, tufts));
  }

  for (let v = 0; v < 3; v++) {
    const mush = byKindAndVariant('mushroom-cluster', v);
    if (!mush.length) continue;
    const { caps, stems } = createMushroomClusterGeometries(v);
    const capMat = v === 1 ? mats.mushroomCapPink : mats.mushroomCapLavender;
    registerProp('mushroom-cluster', buildInstancedBatch(`mushroom-caps-v${v}`, caps, capMat, mush));
    registerProp('mushroom-cluster', buildInstancedBatch(`mushroom-stems-v${v}`, stems, mats.mushroomStem, mush));
  }

  const crystals = byKindAndVariant('crystal-cluster');
  if (crystals.length) {
    registerProp('crystal-cluster', buildInstancedBatch('crystal-cyan-batch', createCrystalClusterGeometry(1.0), mats.cyanCrystal, crystals));
  }

  const agaves = byKindAndVariant('agave-tuft');
  if (agaves.length) {
    registerProp('agave-tuft', buildInstancedBatch('agave-batch', createAgaveTuftGeometry(), mats.agave, agaves));
  }

  const grasses = byKindAndVariant('grass-tuft');
  if (grasses.length) {
    registerProp('grass-tuft', buildInstancedBatch('grass-batch', createGrassTuftGeometry(), mats.grass, grasses));
  }

  const motes = buildAmbientMotes();
  group.add(motes);

  // ── ASYNC STAGED GLB UPGRADE (Stage 1: Hero REF1 anchors → Stage 2: Deferred depth & props) ──
  const applyHeroGlbs = (heroMap: Map<OceanStarGlbId, LoadedGlbAsset>) => {
    // 1) pitted-cliff -> rock-pitted-a.glb
    const pittedAsset = heroMap.get('rock-pitted-a');
    const pittedGrp = anchorGroups.get('pitted-cliff');
    if (pittedAsset && pittedGrp) {
      // Scale to fill left 1/3 just like REF1, oriented so the pitted cobalt dome faces the clearing
      // while tucking the base rock cleanly behind emblem-slab
      const mainCliff = makeGlbMesh(pittedAsset, {
        pos: [-0.8, -0.45, 0.8],
        rot: [0, 0.24, 0],
        scale: [11.8, 12.6, 11.8],
      });
      replaceGroupContents(pittedGrp, [mainCliff]);
    }

    // 2) emblem-slab -> stone-emblem.glb + subtle cyan rune glow light (no misaligned overlay!)
    const emblemAsset = heroMap.get('stone-emblem');
    const emblemGrp = anchorGroups.get('emblem-slab');
    if (emblemAsset && emblemGrp) {
      const stele = makeGlbMesh(emblemAsset, {
        pos: [0, -0.05, 0],
        rot: [0, 0.05, 0],
        scale: [3.2, 3.45, 2.5],
      });
      const runeLight = new THREE.PointLight(0x46f4ee, 0.45, 4.2, 1.6);
      runeLight.position.set(0.05, 1.55, 1.25);
      replaceGroupContents(emblemGrp, [stele, runeLight]);
    }

    // 3) orange-coral -> coral-orange.glb (hero center-back + distant ridge silhouette + ground tufts)
    const orangeAsset = heroMap.get('coral-orange');
    const orangeGrp = anchorGroups.get('orange-coral');
    if (orangeAsset && orangeGrp) {
      const coral = makeGlbMesh(orangeAsset, {
        pos: [0, -0.15, 0],
        rot: [0, 0.12, 0],
        scale: [7.6, 7.6, 7.6],
      });
      replaceGroupContents(orangeGrp, [coral]);

      // Replace procedural distant orange coral on ridge-backdrop with real coral-orange.glb (REF1!)
      const ridgeGrp = anchorGroups.get('ridge-backdrop');
      if (ridgeGrp) {
        const procDist = ridgeGrp.getObjectByName('ridge-distant-orange-coral-proc');
        if (procDist) procDist.visible = false;
        ridgeGrp.add(
          makeGlbMesh(orangeAsset, {
            pos: [-11.4, 6.4, 2.0],
            rot: [0, -0.25, 0],
            scale: [8.6, 8.6, 8.6],
          }),
        );
      }

      // Also upgrade orange-tuft ground placements with instanced coral-orange (single GLB reuse!)
      const orangeTufts = byKindAndVariant('orange-tuft');
      if (orangeTufts.length) {
        hideProcProp('orange-tuft');
        group.add(
          buildInstancedFromTransforms(
            'orange-tuft-glb-instanced',
            orangeAsset.geometry,
            orangeAsset.material,
            orangeTufts.map((p) => ({
              x: p.pos.x,
              y: p.pos.y - 0.05,
              z: p.pos.z,
              rotY: p.rotY,
              sx: p.scale.x * 1.45,
              sy: p.scale.y * 1.45,
              sz: p.scale.z * 1.45,
            })),
          ),
        );
      }
    }

    // 4) sandstone-terrace -> stairs.glb (walkable lower ramp) + ascending warm sandstone plateau-a.glb tiers
    const plateauAsset = heroMap.get('plateau-a');
    const stairsAsset = heroMap.get('stairs');
    const terraceGrp = anchorGroups.get('sandstone-terrace');
    if ((plateauAsset || stairsAsset) && terraceGrp) {
      const parts: THREE.Object3D[] = [];
      // Walkable 3-step base ramp using stairs.glb aligned with world.steps (topY 0.36 / 0.70 / 1.04)
      if (stairsAsset) {
        parts.push(
          makeGlbMesh(stairsAsset, {
            pos: [0.15, -0.08, 1.75],
            rot: [0, 0.42, 0],
            scale: [2.15, 1.25, 2.25],
          }),
        );
      }
      // Ascending golden-sandstone plateau tiers climbing diagonally up-right (REF1 right upper!)
      if (plateauAsset) {
        const tierSpecs: InstanceTransform[] = [
          { x: -0.2, y: 0.35, z: -0.6, rotY: 0.25, sx: 4.2, sy: 2.2, sz: 3.8 },
          { x: 0.45, y: 1.65, z: -2.6, rotY: -0.15, sx: 4.8, sy: 2.8, sz: 4.2 },
          { x: 1.15, y: 3.15, z: -4.7, rotY: 0.22, sx: 5.2, sy: 3.3, sz: 4.5 },
          { x: 1.9, y: 4.65, z: -6.8, rotY: -0.18, sx: 5.2, sy: 3.6, sz: 4.5 },
          { x: 2.8, y: 6.0, z: -8.6, rotY: 0.15, sx: 4.8, sy: 3.4, sz: 4.2 },
          // Flanking lower transition block toward cave
          { x: 3.3, y: 0.0, z: 0.6, rotY: 0.75, sx: 3.4, sy: 1.8, sz: 3.2 },
        ];
        parts.push(
          buildInstancedFromTransforms(
            'sandstone-terrace-plateau-instanced',
            plateauAsset.geometry,
            plateauAsset.material,
            tierSpecs,
          ),
        );
      }
      if (parts.length) {
        replaceGroupContents(terraceGrp, parts);
      }
    }

    // 5) cave-opening -> cave-glow.glb + clean blue-grey stone shelf apron + pink interior PointLight
    const caveAsset = heroMap.get('cave-glow');
    const caveGrp = anchorGroups.get('cave-opening');
    if (caveAsset && caveGrp) {
      const caveParts: THREE.Object3D[] = [];
      // Main sculpted arched cave opening facing -X/+Z toward clearing & camera
      caveParts.push(
        makeGlbMesh(caveAsset, {
          pos: [-0.25, -0.12, 0.25],
          rot: [0, -Math.PI * 0.34, 0],
          scale: [6.4, 6.2, 6.2],
        }),
      );
      // Walkable cool blue-grey stone apron matching world.steps ('step-cave-shelf' topY=0.34)
      // Uses non-vertex-colored MeshToonMaterial so it never renders black!
      const apronMat = new THREE.MeshToonMaterial({
        color: 0x9aaac8,
        gradientMap: mats.gradientMap,
      });
      const apronGeo = new THREE.BoxGeometry(4.4, 0.56, 5.0, 2, 1, 2);
      apronGeo.translate(-3.4, 0.0, 0.2);
      caveParts.push(new THREE.Mesh(apronGeo, apronMat));

      // Warm pink glow radiating out from the cave entrance
      const caveLight = new THREE.PointLight(0xff74c8, 3.8, 10.5, 1.5);
      caveLight.position.set(-1.35, 1.35, 0.3);
      caveParts.push(caveLight);

      replaceGroupContents(caveGrp, caveParts);
    }

    // 6) blob-coral -> blob-green.glb
    const blobAsset = heroMap.get('blob-green');
    const blobGrp = anchorGroups.get('blob-coral');
    if (blobAsset && blobGrp) {
      const blob = makeGlbMesh(blobAsset, {
        pos: [-0.25, -0.05, -0.15],
        rot: [0, 0.3, 0],
        scale: [2.1, 2.05, 2.1],
      });
      replaceGroupContents(blobGrp, [blob]);
    }

    // 7) starfish -> starfish.glb (aspect ~4.29 x 1 x 4.17 -> scale 0.34 => ~1.45m wide)
    const starAsset = heroMap.get('starfish');
    const starGrp = anchorGroups.get('starfish');
    if (starAsset && starGrp) {
      const star = makeGlbMesh(starAsset, {
        pos: [0, -0.02, 0],
        rot: [0, 0.35, 0],
        scale: [0.34, 0.34, 0.34],
      });
      replaceGroupContents(starGrp, [star]);
    }
  };

  const applyDeferredGlbs = (defMap: Map<OceanStarGlbId, LoadedGlbAsset>) => {
    // ── Repeating Props via InstancedMesh (single GLB load, shared material!) ──

    // coral-pink -> InstancedMesh for all pink-coral placements + extra cliff/terrace accents
    const pinkAsset = defMap.get('coral-pink');
    if (pinkAsset) {
      const pinks = byKindAndVariant('pink-coral');
      if (pinks.length) {
        hideProcProp('pink-coral');
        group.add(
          buildInstancedFromTransforms(
            'coral-pink-glb-instanced',
            pinkAsset.geometry,
            pinkAsset.material,
            pinks.map((p) => ({
              x: p.pos.x,
              y: p.pos.y - 0.08,
              z: p.pos.z,
              rotY: p.rotY,
              sx: p.scale.x * 1.95,
              sy: p.scale.y * 1.95,
              sz: p.scale.z * 1.95,
            })),
          ),
        );
      }
    }

    // coral-purple -> InstancedMesh for all purple-coral placements
    const purpleAsset = defMap.get('coral-purple');
    if (purpleAsset) {
      const purples = byKindAndVariant('purple-coral');
      if (purples.length) {
        hideProcProp('purple-coral');
        group.add(
          buildInstancedFromTransforms(
            'coral-purple-glb-instanced',
            purpleAsset.geometry,
            purpleAsset.material,
            purples.map((p) => ({
              x: p.pos.x,
              y: p.pos.y - 0.04,
              z: p.pos.z,
              rotY: p.rotY,
              sx: p.scale.x * 1.9,
              sy: p.scale.y * 1.9,
              sz: p.scale.z * 1.9,
            })),
          ),
        );
      }
    }

    // coral-blue -> InstancedMesh reef accents (REF2/REF4 cyan coral clusters at non-blocking edges)
    const blueCoralAsset = defMap.get('coral-blue');
    if (blueCoralAsset) {
      const blueSpots: InstanceTransform[] = [
        { x: -6.4, y: terrainHeightAt(-6.4, -6.2), z: -6.2, rotY: 0.45, sx: 1.65, sy: 1.65, sz: 1.65 },
        { x: -8.0, y: terrainHeightAt(-8.0, -9.0) + 0.2, z: -9.0, rotY: 0.2, sx: 1.85, sy: 1.85, sz: 1.85 },
        { x: 9.8, y: terrainHeightAt(9.8, 4.2), z: 4.2, rotY: -0.7, sx: 1.35, sy: 1.35, sz: 1.35 },
        { x: -7.8, y: terrainHeightAt(-7.8, 6.2), z: 6.2, rotY: 0.7, sx: 1.35, sy: 1.35, sz: 1.35 },
      ];
      group.add(
        buildInstancedFromTransforms(
          'coral-blue-glb-instanced',
          blueCoralAsset.geometry,
          blueCoralAsset.material,
          blueSpots,
        ),
      );
    }

    // seaweed-green -> InstancedMesh for agave-tuft placements + foreground flank tufts
    const seaweedAsset = defMap.get('seaweed-green');
    if (seaweedAsset) {
      const agaves = byKindAndVariant('agave-tuft');
      hideProcProp('agave-tuft');
      const transforms: InstanceTransform[] = agaves.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.05,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 2.15,
        sy: p.scale.y * 2.15,
        sz: p.scale.z * 2.15,
      }));
      // Add subtle low foreground kelp blades framing bottom corners (REF1/REF3)
      transforms.push(
        { x: -6.8, y: terrainHeightAt(-6.8, 6.4), z: 6.4, rotY: 0.35, sx: 1.5, sy: 1.5, sz: 1.5 },
        { x: 7.4, y: terrainHeightAt(7.4, 5.8), z: 5.8, rotY: -0.45, sx: 1.35, sy: 1.35, sz: 1.35 },
      );
      group.add(
        buildInstancedFromTransforms(
          'seaweed-green-glb-instanced',
          seaweedAsset.geometry,
          seaweedAsset.material,
          transforms,
        ),
      );
    }

    // mushroom-pink -> InstancedMesh for all mushroom-cluster placements across the clearing
    const mushAsset = defMap.get('mushroom-pink');
    if (mushAsset) {
      const mush = byKindAndVariant('mushroom-cluster');
      if (mush.length) {
        hideProcProp('mushroom-cluster');
        group.add(
          buildInstancedFromTransforms(
            'mushroom-pink-glb-instanced',
            mushAsset.geometry,
            mushAsset.material,
            mush.map((p) => ({
              x: p.pos.x,
              y: p.pos.y - 0.03,
              z: p.pos.z,
              rotY: p.rotY,
              sx: p.scale.x * 0.65,
              sy: p.scale.y * 0.65,
              sz: p.scale.z * 0.65,
            })),
          ),
        );
      }
    }

    // crystal -> InstancedMesh for crystal-cluster placements + glowing crystal right inside cave mouth
    const crystalAsset = defMap.get('crystal');
    if (crystalAsset) {
      const crys = byKindAndVariant('crystal-cluster');
      hideProcProp('crystal-cluster');
      const crysTransforms: InstanceTransform[] = crys.map((p) => ({
        x: p.pos.x,
        y: p.pos.y - 0.04,
        z: p.pos.z,
        rotY: p.rotY,
        sx: p.scale.x * 1.45,
        sy: p.scale.y * 1.45,
        sz: p.scale.z * 1.45,
      }));
      // Glowing crystal sentinel at the right cave entrance
      crysTransforms.push({
        x: 10.6,
        y: terrainHeightAt(10.6, -2.5) + 0.15,
        z: -2.5,
        rotY: -0.7,
        sx: 1.55,
        sy: 1.55,
        sz: 1.55,
      });
      group.add(
        buildInstancedFromTransforms(
          'crystal-glb-instanced',
          crystalAsset.geometry,
          crystalAsset.material,
          crysTransforms,
        ),
      );
    }

    // rock-pitted-b -> InstancedMesh for blue perimeter reef rocks
    const rockBAsset = defMap.get('rock-pitted-b');
    if (rockBAsset) {
      const blueRocks = byKindAndVariant('boulder-blue');
      if (blueRocks.length) {
        hideProcProp('boulder-blue');
        group.add(
          buildInstancedFromTransforms(
            'rock-pitted-b-glb-instanced',
            rockBAsset.geometry,
            rockBAsset.material,
            blueRocks.map((p) => ({
              x: p.pos.x,
              y: p.pos.y - 0.15,
              z: p.pos.z,
              rotY: p.rotY,
              sx: p.scale.x * 1.15,
              sy: p.scale.y * 1.35,
              sz: p.scale.z * 1.15,
            })),
          ),
        );
      }
    }

    // ── REF2 (25%) & REF4 (10%) Distant Scenic Reef Layers (arches, ruin gate, round plateau, crystal cave) ──
    const vistaGroup = new THREE.Group();
    vistaGroup.name = 'ocean-star-distant-vistas';

    // arch-large: dramatic sweeping underwater reef arch rising in far-left mid-distance (REF2!)
    const archLarge = defMap.get('arch-large');
    if (archLarge) {
      vistaGroup.add(
        makeGlbMesh(archLarge, {
          pos: [-18.5, -0.4, -18.5],
          rot: [0, 0.52, 0],
          scale: [9.5, 9.5, 9.5],
        }),
      );
    }

    // arch-small: secondary reef arch creating layered depth in far-left-center valley (REF2/REF4!)
    const archSmall = defMap.get('arch-small');
    if (archSmall) {
      vistaGroup.add(
        makeGlbMesh(archSmall, {
          pos: [-8.8, 0.0, -16.8],
          rot: [0, 0.22, 0],
          scale: [5.4, 5.4, 5.4],
        }),
      );
    }

    // gate-ruin: carved glowing-rune stone arch landmark on far-right mid-distance ridge (REF4!)
    const gateRuin = defMap.get('gate-ruin');
    if (gateRuin) {
      vistaGroup.add(
        makeGlbMesh(gateRuin, {
          pos: [19.8, 0.2, -12.5],
          rot: [0, -0.78, 0],
          scale: [6.4, 6.4, 6.4],
        }),
      );
    }

    // plateau-round: round terraced coral reef platform with glowing cyan coral (REF2 left terrace!)
    const plateauRound = defMap.get('plateau-round');
    if (plateauRound) {
      vistaGroup.add(
        makeGlbMesh(plateauRound, {
          pos: [-13.2, 0.1, -12.6],
          rot: [0, 0.4, 0],
          scale: [4.8, 4.8, 4.8],
        }),
      );
    }

    // cave-crystal: secondary crystal grotto tucked beyond the right-south perimeter reef
    const caveCrystal = defMap.get('cave-crystal');
    if (caveCrystal) {
      vistaGroup.add(
        makeGlbMesh(caveCrystal, {
          pos: [15.4, 0.0, 5.8],
          rot: [0, -1.9, 0],
          scale: [4.8, 4.8, 4.8],
        }),
      );
    }

    if (vistaGroup.children.length > 0) {
      group.add(vistaGroup);
    }
  };

  // Start Stage 1 (Hero) immediately, then Stage 2 (Deferred) right after so first screen is fast!
  const assetsReady = (async () => {
    const heroMap = await oceanStarGlbBank.loadStage('hero', mats);
    applyHeroGlbs(heroMap);
    const deferredMap = await oceanStarGlbBank.loadStage('deferred', mats);
    applyDeferredGlbs(deferredMap);
  })();

  return {
    group,
    mats,
    skyMesh,
    motes,
    assetsReady,
    update(t: number, camPos: THREE.Vector3) {
      mats.timeUniform.value = t;
      skyMesh.position.copy(camPos);
      motes.position.y = Math.sin(t * 0.7) * 0.25;
      motes.rotation.y = t * 0.02;
    },
  };
}

// ── CONTROLLER ───────────────────────────────────────────────────────────────────────

interface SeerGlobal {
  robot?: { x: number; z: number; vx: number; vz: number; heading: number; walkPhase: number };
  robotView?: {
    group: THREE.Group;
    setHover(on: boolean): void;
    animate(phase: number, speed: number, time: number, dt: number): void;
  };
  controls?: { moveX: number; moveY: number; run: boolean };
  sfx?: { play(kind: string): void };
  cam?: { yaw: number; pitch: number; zoom: number };
  info?: () => { calls: number; triangles: number; points: number; lines: number; frame: number };
  oceanStar?: OceanStarController;
}

export interface OceanStarRuntimeReport {
  anchors: Record<string, number>;
  walkability: WalkabilityReport;
  renderInfo: { calls: number; triangles: number } | null;
  assets: GlbLoadSummary;
}

export class OceanStarController {
  active = false;
  world: OceanStarWorld | null = null;
  built: BuiltOceanStarScene | null = null;
  walker: OceanStarWalker | null = null;
  readonly presets = OCEAN_STAR_CAMERA_PRESETS;

  private hostScene: THREE.Scene | null = null;
  private savedBg: THREE.Scene['background'] = null;
  private savedEnv: THREE.Scene['environment'] = null;
  private savedFog: THREE.Scene['fog'] = null;
  private savedEnvIntensity = 0.9;
  private savedVis = new Map<THREE.Object3D, boolean>();
  private savedRobotPos: { x: number; z: number; heading: number } = {
    x: CABIN.spawn.x,
    z: CABIN.spawn.z,
    heading: CABIN.spawn.heading,
  };
  private lastSteps = 0;
  private camOverride: { pos: THREE.Vector3; lookAt: THREE.Vector3; fov: number } | null = null;
  private exitBtn: HTMLButtonElement | null = null;
  private readonly tmpLook = new THREE.Vector3();
  private pendingEnter = false;
  private lastZone = '';
  private hudInit = false;

  attachScene(scene: THREE.Scene): void {
    this.hostScene = scene;
    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    if (seer && !seer.oceanStar) {
      seer.oceanStar = this;
    }
    if (this.pendingEnter && !this.active) {
      this.pendingEnter = false;
      this.enter();
    }
  }

  requestEnter(): void {
    if (this.hostScene) this.enter();
    else this.pendingEnter = true;
  }

  enter(): boolean {
    if (this.active) return true;
    const scene = this.hostScene;
    if (!scene) {
      this.pendingEnter = true;
      return false;
    }

    const startEl = document.getElementById('start');
    const goEl = document.getElementById('go');
    if (startEl && !startEl.classList.contains('hidden') && goEl) {
      goEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    }
    document.getElementById('targets')?.classList.add('hidden');
    document.getElementById('archive')?.classList.add('hidden');

    if (!this.world) this.world = buildOceanStarWorld();
    if (!this.built) this.built = buildOceanStarScene(this.world);
    if (!this.walker) this.walker = new OceanStarWalker(this.world.spawn);
    else this.walker.reset(this.world.spawn, this.world.spawn.heading);
    this.lastSteps = this.walker.steps;

    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    if (seer?.robot) {
      this.savedRobotPos = { x: seer.robot.x, z: seer.robot.z, heading: seer.robot.heading };
    }
    if (seer?.cam) {
      seer.cam.yaw = 0.0;
      seer.cam.pitch = 0.22;
      seer.cam.zoom = 1.0;
    }

    this.savedBg = scene.background;
    this.savedEnv = scene.environment;
    this.savedFog = scene.fog;
    this.savedEnvIntensity = scene.environmentIntensity;
    this.savedVis.clear();

    const robotGrp = seer?.robotView?.group;
    for (const child of scene.children) {
      if (child === this.built.group) continue;
      this.savedVis.set(child, child.visible);
      if (child !== robotGrp && !(child as THREE.Camera).isCamera) {
        child.visible = false;
      }
    }
    if (robotGrp) robotGrp.visible = true;
    if (!this.built.group.parent) scene.add(this.built.group);
    this.built.group.visible = true;

    scene.background = new THREE.Color(0x98cefa);
    scene.environment = null;
    scene.fog = new THREE.FogExp2(0xc4dfff, 0.0042);
    scene.environmentIntensity = 0;

    this.active = true;
    this.camOverride = null;
    this.hudInit = false;
    this.lastZone = '';
    this.ensureExitButton(true);
    this.updateHud();
    return true;
  }

  exit(): void {
    if (!this.active) return;
    const scene = this.hostScene;
    if (scene) {
      if (this.built) this.built.group.visible = false;
      for (const [child, vis] of this.savedVis) child.visible = vis;
      scene.background = this.savedBg;
      scene.environment = this.savedEnv;
      scene.fog = this.savedFog;
      scene.environmentIntensity = this.savedEnvIntensity;
    }
    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    if (seer?.robot) {
      seer.robot.x = this.savedRobotPos.x;
      seer.robot.z = this.savedRobotPos.z;
      seer.robot.heading = this.savedRobotPos.heading;
      seer.robot.vx = 0;
      seer.robot.vz = 0;
    }
    this.active = false;
    this.camOverride = null;
    this.ensureExitButton(false);
    const placeEl = document.getElementById('place');
    if (placeEl) placeEl.textContent = '瞭望舱 I';
  }

  setCamera(pos: [number, number, number], lookAt: [number, number, number], fov = 56): void {
    this.camOverride = {
      pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      lookAt: new THREE.Vector3(lookAt[0], lookAt[1], lookAt[2]),
      fov,
    };
  }

  applyPreset(name: string): boolean {
    const p = OCEAN_STAR_CAMERA_PRESETS.find((c) => c.name === name);
    if (!p) return false;
    this.setCamera(p.pos, p.lookAt, p.fov);
    return true;
  }

  clearCamera(): void {
    this.camOverride = null;
  }

  async waitAssetsReady(): Promise<GlbLoadSummary> {
    if (this.built) {
      await this.built.assetsReady;
    }
    return oceanStarGlbBank.getSummary();
  }

  getAssetSummary(): GlbLoadSummary {
    return oceanStarGlbBank.getSummary();
  }

  private ensureExitButton(show: boolean): void {
    if (!show) {
      if (this.exitBtn) this.exitBtn.style.display = 'none';
      return;
    }
    if (!this.exitBtn) {
      const btn = document.createElement('button');
      btn.id = 'oceanStarExit';
      btn.className = 'btn';
      btn.textContent = '返回瞭望舱';
      btn.style.cssText =
        'right: calc(68px + var(--sr)); top: calc(12px + var(--st)); min-width: 48px; height: 48px; padding: 0 12px; font-size: 13px; z-index: 12;';
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.exit();
      });
      document.getElementById('hud')?.appendChild(btn);
      this.exitBtn = btn;
    }
    this.exitBtn.style.display = 'flex';
  }

  private updateHud(): void {
    if (!this.walker) return;
    if (!this.hudInit) {
      this.hudInit = true;
      const placeEl = document.getElementById('place');
      if (placeEl) placeEl.textContent = OCEAN_STAR.title;
      document.getElementById('act')?.classList.add('hidden');
      document.getElementById('tip')?.classList.add('hidden');
    }
    const zLbl = zoneLabel(this.walker.zone);
    if (zLbl !== this.lastZone) {
      this.lastZone = zLbl;
      const goalEl = document.getElementById('goal');
      if (goalEl) goalEl.textContent = zLbl;
    }
  }

  update(time: number, dt: number, camObj: THREE.Camera, scene: THREE.Object3D | null): void {
    const camera = camObj as THREE.PerspectiveCamera;
    if (scene && (scene as THREE.Scene).isScene && !this.hostScene) {
      this.attachScene(scene as THREE.Scene);
    }
    if (!this.active || !this.world || !this.built || !this.walker) return;

    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    if (seer?.robot) {
      seer.robot.x = CABIN.spawn.x;
      seer.robot.z = CABIN.spawn.z;
      seer.robot.vx = 0;
      seer.robot.vz = 0;
      seer.robot.walkPhase = 0;
    }

    const ctrl = seer?.controls;
    const camState = seer?.cam ?? { yaw: 0, pitch: 0.22, zoom: 1 };
    this.walker.update(
      dt,
      {
        moveX: ctrl?.moveX ?? 0,
        moveY: ctrl?.moveY ?? 0,
        run: Boolean(ctrl?.run),
        camYaw: camState.yaw,
      },
      this.world,
    );

    if (this.walker.steps !== this.lastSteps) {
      this.lastSteps = this.walker.steps;
      seer?.sfx?.play('footstep');
    }

    if (seer?.robotView) {
      seer.robotView.group.visible = !this.camOverride;
      seer.robotView.group.position.set(this.walker.x, this.walker.y, this.walker.z);
      seer.robotView.group.rotation.y = this.walker.heading;
      seer.robotView.setHover(false);
      seer.robotView.animate(this.walker.walkPhase, this.walker.speed, time, dt);
    }

    const wantNear = 0.12;
    const wantFar = 320;
    let wantFov: number;
    if (this.camOverride) {
      camera.position.copy(this.camOverride.pos);
      camera.lookAt(this.camOverride.lookAt);
      const aspect = camera.aspect || 1;
      wantFov = aspect < 1 ? clamp(this.camOverride.fov + 16, this.camOverride.fov, 88) : this.camOverride.fov;
    } else {
      const portrait = (camera.aspect || 1) < 1;
      const dist = (portrait ? 6.2 : 5.6) * (camState.zoom || 1);
      const pitch = clamp(camState.pitch, 0.12, 0.95);
      const cp = Math.cos(pitch);
      const ox = Math.sin(camState.yaw) * cp * dist;
      const oy = Math.sin(pitch) * dist + 1.45;
      const oz = Math.cos(camState.yaw) * cp * dist;
      camera.position.set(this.walker.x + ox, this.walker.y + oy, this.walker.z + oz);
      const fwdX = -Math.sin(camState.yaw) * 3.5;
      const fwdZ = -Math.cos(camState.yaw) * 3.5;
      this.tmpLook.set(this.walker.x + fwdX, this.walker.y + 1.55, this.walker.z + fwdZ);
      camera.lookAt(this.tmpLook);
      wantFov = portrait ? 72 : 58;
    }

    if (camera.near !== wantNear || camera.far !== wantFar || Math.abs(camera.fov - wantFov) > 0.01) {
      camera.near = wantNear;
      camera.far = wantFar;
      camera.fov = wantFov;
      camera.updateProjectionMatrix();
    }

    this.built.update(time, camera.position);
    this.updateHud();
  }

  verifyRuntime(): OceanStarRuntimeReport {
    if (!this.world || !this.built) {
      throw new Error('OceanStar must be entered before verifyRuntime()');
    }
    const anchors: Record<string, number> = {};
    for (const name of REQUIRED_ANCHORS) {
      let count = 0;
      this.built.group.traverse((o) => {
        if (o.name === name) count++;
      });
      anchors[name] = count;
    }
    const seer = (window as unknown as { __seer?: SeerGlobal }).__seer;
    const info = seer?.info?.();
    return {
      anchors,
      walkability: analyzeOceanStarWalkability(this.world, 0.5),
      renderInfo: info ? { calls: info.calls, triangles: info.triangles } : null,
      assets: oceanStarGlbBank.getSummary(),
    };
  }
}

export const oceanStarController = new OceanStarController();
