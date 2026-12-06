// The 8 hero landmarks of Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩),
// sculpted procedurally to match docs/reference/oceanstar/ref4-coast-MAIN.jpg 1:1.
import * as THREE from 'three';
import { mulberry32 } from '../../../game/rng.ts';
import type { OceanStarMaterials } from './materials.ts';
import {
  createBranchCoralGeometry,
  createCrystalClusterGeometry,
  makeCoralArm,
  paintVerticalGradient,
  safeMerge,
} from './props.ts';

/**
 * 1. `pitted-cliff`
 * Leaning blue-azure stylized rock dome/fin on the left of the clearing, studded with
 * warm terracotta-rimmed hollow barnacle pores and topped with bright pink corals.
 */
export function buildPittedCliff(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const rng = mulberry32(7101);

  // Main leaning dome/fin body
  const raw = new THREE.SphereGeometry(5.8, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const pos = raw.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Elongate along Z (north-south) and rise tall into a leaning fin crest on -X
    z *= 1.24;
    y *= 1.85;
    // Lean slightly toward +X as it rises, giving ref4's curved overhanging dome profile
    const hFrac = Math.max(0, y / 10.8);
    x += -1.8 * hFrac * hFrac + Math.sin(z * 0.25) * 0.45;
    // Faceted rock organic displacement (deterministic from quantized coords)
    const n =
      0.26 * Math.sin(x * 0.7 + y * 0.5) +
      0.22 * Math.cos(z * 0.65 - y * 0.45) +
      0.16 * Math.sin((x + z) * 1.1);
    x += n;
    y += n * 0.6;
    z += n * 0.7;

    pos.setXYZ(i, x, Math.max(-0.6, y), z);
  }
  const cliffGeo = paintVerticalGradient(raw.toNonIndexed(), 0x5c7eb8, 0xdcf0ff, 0, 10.5);
  cliffGeo.computeVertexNormals();
  const cliffMesh = new THREE.Mesh(cliffGeo, mats.pittedCliff);
  group.add(cliffMesh);

  // Place 24 raised circular barnacle/pore craters across the visible east/front slope (+X, +Z)
  const rimParts: THREE.BufferGeometry[] = [];
  const darkParts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const mat4 = new THREE.Matrix4();

  const poreSpecs: Array<[number, number, number]> = [];
  for (let row = 0; row < 5; row++) {
    const phi = 0.28 + row * 0.22; // elevation from crest down to base
    const count = 4 + (row % 2);
    for (let k = 0; k < count; k++) {
      // Azimuth focused on the clearing-facing +X / +Z side (-55° to +75°)
      const theta = -0.95 + (k / Math.max(1, count - 1)) * 2.15 + (rng() - 0.5) * 0.16;
      const r = 0.28 + rng() * 0.22;
      poreSpecs.push([phi, theta, r]);
    }
  }

  for (const [phi, theta, radius] of poreSpecs) {
    // Evaluate approximate point & outward normal on the deformed dome
    const sx = Math.sin(phi) * Math.cos(theta) * 5.8;
    const sy = Math.cos(phi) * 5.8 * 1.85;
    const sz = Math.sin(phi) * Math.sin(theta) * 5.8 * 1.24;
    const hFrac = Math.max(0, sy / 10.8);
    const px = sx - 1.8 * hFrac * hFrac + Math.sin(sz * 0.25) * 0.45;
    const py = sy;
    const pz = sz;

    const normal = new THREE.Vector3(sx / 5.8, sy / 10.8, sz / 7.2).normalize();
    q.setFromUnitVectors(up, normal);
    mat4.compose(
      new THREE.Vector3(px + normal.x * 0.08, py + normal.y * 0.08, pz + normal.z * 0.08),
      q,
      new THREE.Vector3(1, 1, 1),
    );

    // Raised volcano-like crater rim (truncated cone)
    const rim = new THREE.CylinderGeometry(radius * 0.78, radius * 1.15, radius * 0.72, 9, 1, false);
    rim.applyMatrix4(mat4);
    rimParts.push(rim);

    // Dark recessed pore interior disc
    const hole = new THREE.CylinderGeometry(radius * 0.56, radius * 0.52, radius * 0.78, 8);
    hole.applyMatrix4(mat4);
    darkParts.push(hole);
  }

  const mergedRims = safeMerge(rimParts, false);
  const mergedDarks = safeMerge(darkParts, false);
  for (const g of [...rimParts, ...darkParts]) g.dispose();
  group.add(new THREE.Mesh(mergedRims, mats.poreRim));
  group.add(new THREE.Mesh(mergedDarks, mats.poreDark));

  // Bright pink branching corals crowning the upper-right crest of the pitted cliff (ref4 upper-left!)
  const crestCorals: Array<[number, number, number, number, number]> = [
    [1.6, 8.2, -1.8, 1.55, 0.3],
    [2.8, 6.6, -0.4, 1.35, -0.4],
    [3.8, 4.6, 1.8, 1.25, 0.5],
    [0.2, 9.5, -2.6, 1.4, -0.2],
  ];
  const coralParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < crestCorals.length; i++) {
    const [cx, cy, cz, sc, ry] = crestCorals[i];
    const g = createBranchCoralGeometry(i % 2);
    g.scale(sc, sc, sc);
    g.rotateY(ry);
    g.rotateZ(-0.35);
    g.translate(cx, cy, cz);
    coralParts.push(g);
  }
  const mergedCrest = safeMerge(coralParts, true);
  for (const g of coralParts) g.dispose();
  group.add(new THREE.Mesh(mergedCrest, mats.pinkCoral));

  return group;
}

/**
 * 2. `emblem-slab`
 * Tall faceted pale-lavender upright stone stele on the left foreground with a glowing
 * cyan-turquoise stylized leaf rune carved into its front face.
 */
export function buildEmblemSlab(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();

  // Sculpted 5-sided beveled upright monolith shape (extruded with chamfered bevels)
  const shape = new THREE.Shape();
  shape.moveTo(-0.92, 0.0);
  shape.lineTo(0.95, 0.0);
  shape.lineTo(0.84, 2.05);
  shape.lineTo(0.18, 3.12);
  shape.lineTo(-0.32, 3.05);
  shape.lineTo(-0.88, 1.92);
  shape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.72,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.16,
    bevelSegments: 2,
  });
  bodyGeo.translate(0, 0, -0.36);
  const paintedBody = paintVerticalGradient(bodyGeo.toNonIndexed(), 0x8d97b6, 0xf2f6ff, 0, 3.2);
  paintedBody.computeVertexNormals();
  group.add(new THREE.Mesh(paintedBody, mats.emblemStone));

  // Front inscribed rune decal (transparent overlay flush on the +Z bevel of the stele, zero seam!)
  const faceGeo = new THREE.PlaneGeometry(1.42, 2.25);
  faceGeo.translate(0.0, 1.48, 0.60);
  const faceMesh = new THREE.Mesh(faceGeo, mats.emblemFace);
  group.add(faceMesh);

  return group;
}

/**
 * 3. `orange-coral`
 * Bold centerpiece burnt-orange multi-branched coral tree rising in the center-back
 * where the sandy clearing meets the sandstone terrace and purple ridges.
 */
export function buildOrangeCoral(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [];

  // Sturdy sculptural base trunk
  parts.push(
    makeCoralArm(
      [
        [0, -0.2, 0],
        [0.05, 0.9, 0.04],
        [0.1, 1.85, 0.0],
      ],
      0.88,
      0.56,
      8,
      8,
    ),
  );

  // 9 bold curved upward-reaching coral branches matching ref4's iconic antler-like silhouette
  const branches: Array<{ pts: Array<[number, number, number]>; r0: number; r1: number }> = [
    // Tall central-right primary spire
    {
      pts: [
        [0.12, 1.4, 0.0],
        [0.45, 3.2, 0.12],
        [0.72, 5.1, 0.05],
        [0.58, 6.75, -0.05],
      ],
      r0: 0.52,
      r1: 0.28,
    },
    // Tall left-center primary spire
    {
      pts: [
        [-0.18, 1.3, 0.05],
        [-0.78, 3.0, 0.15],
        [-1.12, 4.75, 0.08],
        [-1.24, 6.1, -0.04],
      ],
      r0: 0.5,
      r1: 0.26,
    },
    // Sweeping right outer arm
    {
      pts: [
        [0.32, 1.2, 0.05],
        [1.35, 2.35, 0.22],
        [2.15, 3.4, 0.25],
        [2.58, 4.35, 0.12],
      ],
      r0: 0.44,
      r1: 0.24,
    },
    // Sweeping left outer arm
    {
      pts: [
        [-0.35, 1.0, 0.08],
        [-1.42, 2.05, 0.28],
        [-2.15, 3.15, 0.22],
        [-2.42, 4.1, 0.08],
      ],
      r0: 0.44,
      r1: 0.23,
    },
    // Mid-right secondary fork
    {
      pts: [
        [0.52, 2.8, 0.1],
        [1.25, 3.85, -0.15],
        [1.72, 4.85, -0.25],
      ],
      r0: 0.34,
      r1: 0.2,
    },
    // Mid-left secondary fork
    {
      pts: [
        [-0.78, 2.7, 0.12],
        [-1.58, 3.65, -0.1],
        [-2.02, 4.55, -0.22],
      ],
      r0: 0.32,
      r1: 0.19,
    },
    // Front-center shorter branch for 3D depth
    {
      pts: [
        [0.0, 1.1, 0.28],
        [-0.18, 2.35, 0.75],
        [-0.32, 3.45, 0.92],
      ],
      r0: 0.36,
      r1: 0.2,
    },
    // Back-left balancing branch
    {
      pts: [
        [-0.12, 1.6, -0.22],
        [-0.52, 3.15, -0.78],
        [-0.72, 4.55, -0.95],
      ],
      r0: 0.34,
      r1: 0.19,
    },
    // Lower-left stubby spur
    {
      pts: [
        [-0.65, 0.85, 0.24],
        [-1.52, 1.35, 0.55],
        [-2.05, 1.95, 0.62],
      ],
      r0: 0.3,
      r1: 0.18,
    },
  ];

  for (const b of branches) {
    parts.push(makeCoralArm(b.pts, b.r0, b.r1, 10, 7));
  }

  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  const painted = paintVerticalGradient(merged, 0xb86844, 0xfff0d0, 0, 6.8);
  group.add(new THREE.Mesh(painted, mats.orangeCoral));
  return group;
}

/**
 * 4. `sandstone-terrace`
 * Warm cream-buff stepped sandstone formation rising diagonally on the right-center.
 * Lower 3 tiers match world.steps (walkable!), upper tiers rise cleanly into scenic strata.
 */
export function buildSandstoneTerrace(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const sandParts: THREE.BufferGeometry[] = [];
  const greyParts: THREE.BufferGeometry[] = [];

  // Build 11 stepped sedimentary sandstone tiers in local space (rotated by placement rotY = -0.44)
  // First 3 tiers sit around local z = +3.3, +1.9, +0.5 with exact walkable heights 0.36, 0.70, 1.04
  const tiers: Array<{ w: number; h: number; d: number; x: number; y: number; z: number }> = [
    // Walkable lower 3 tiers (matching world.steps!)
    { w: 5.4, h: 0.56, d: 2.8, x: -0.6, y: 0.08, z: 3.4 },
    { w: 5.2, h: 0.90, d: 2.6, x: -0.5, y: 0.25, z: 1.85 },
    { w: 5.0, h: 1.24, d: 2.6, x: -0.4, y: 0.42, z: 0.3 },
    // Rising scenic sandstone staircase tiers ascending up-right (ref4 iconic cream steps!)
    { w: 5.4, h: 1.75, d: 2.1, x: -0.2, y: 0.88, z: -1.1 },
    { w: 5.6, h: 2.35, d: 1.9, x: 0.0, y: 1.18, z: -2.2 },
    { w: 5.8, h: 3.05, d: 1.8, x: 0.2, y: 1.52, z: -3.2 },
    { w: 6.0, h: 3.85, d: 1.8, x: 0.4, y: 1.92, z: -4.2 },
    { w: 6.2, h: 4.65, d: 1.9, x: 0.7, y: 2.32, z: -5.2 },
    { w: 6.0, h: 5.45, d: 2.0, x: 1.1, y: 2.72, z: -6.2 },
    { w: 5.4, h: 6.15, d: 2.2, x: 1.6, y: 3.08, z: -7.2 },
  ];

  const rng = mulberry32(4411);
  for (const t of tiers) {
    const box = new THREE.BoxGeometry(t.w, t.h, t.d, 3, 1, 2);
    const pos = box.attributes.position;
    // Slight organic bevel/chamfer on outer edges while keeping top walkable surface flat!
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      if (y > t.h * 0.42) {
        x *= 0.96;
        z *= 0.96;
      } else {
        x += (rng() - 0.5) * 0.14;
        z += (rng() - 0.5) * 0.14;
      }
      pos.setXYZ(i, x, y, z);
    }
    box.translate(t.x, t.y, t.z);
    sandParts.push(box);
  }

  // Cool blue-grey faceted transition slabs hugging the lower-right side of the sandstone stairs
  const sideSlabs: Array<[number, number, number, number, number, number, number]> = [
    [3.1, 0.55, 1.4, 2.8, 1.2, 3.2, 0.15],
    [3.4, 1.35, -1.2, 3.0, 2.2, 3.6, -0.1],
    [3.8, 2.4, -4.0, 3.4, 3.6, 4.2, 0.08],
  ];
  for (const [x, y, z, w, h, d, ry] of sideSlabs) {
    const b = new THREE.BoxGeometry(w, h, d, 2, 1, 2);
    b.rotateY(ry);
    b.translate(x, y, z);
    greyParts.push(b);
  }

  const sandMerged = paintVerticalGradient(safeMerge(sandParts, true), 0xd8c49a, 0xfff8e8, 0, 6.2);
  const greyMerged = paintVerticalGradient(safeMerge(greyParts, true), 0x7c8aa8, 0xd8e4fa, 0, 4.5);
  for (const g of [...sandParts, ...greyParts]) g.dispose();

  const sandMesh = new THREE.Mesh(sandMerged, mats.sandstone);
  sandMesh.name = 'sandstone-terrace-steps';
  group.add(sandMesh);
  group.add(new THREE.Mesh(greyMerged, mats.caveRock));

  return group;
}

/**
 * 5. `cave-opening`
 * Cool pale blue-grey faceted rock massif on the right with a recessed dark arched cave mouth,
 * glowing pink crystal cluster inside the entrance, and a walkable mossy apron in front.
 */
export function buildCaveOpening(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const rockParts: THREE.BufferGeometry[] = [];

  // Left & right chunky faceted rock shoulders framing the arched cave opening (facing -X!)
  const pushRock = (sx: number, sy: number, sz: number, tx: number, ty: number, tz: number, ry = 0) => {
    const g = new THREE.DodecahedronGeometry(1.0, 1);
    g.scale(sx, sy, sz);
    g.rotateY(ry);
    g.translate(tx, ty, tz);
    rockParts.push(g);
  };

  // Arch shoulders & back massif
  pushRock(2.6, 3.2, 2.8, 0.6, 2.1, -2.5, 0.25); // North-side pillar
  pushRock(2.6, 3.0, 2.8, 0.8, 1.9, 2.5, -0.3); // South-side pillar
  pushRock(3.2, 2.4, 4.4, 1.2, 4.1, 0.0, 0.1); // Thick faceted arch roof / brow
  pushRock(3.0, 3.8, 5.2, 2.8, 2.5, 0.0, -0.15); // Solid rock mountain behind cave
  pushRock(2.2, 1.6, 2.4, -0.4, 3.4, -1.6, 0.4); // Beveled arch stone left
  pushRock(2.2, 1.5, 2.2, -0.3, 3.3, 1.6, -0.4); // Beveled arch stone right

  // Walkable flat-topped rock apron shelf extending toward -X (clearing side)
  const apron = new THREE.BoxGeometry(4.4, 0.65, 5.2, 2, 1, 2);
  apron.translate(-3.4, 0.02, 0.2);
  rockParts.push(apron);

  const rockMerged = paintVerticalGradient(safeMerge(rockParts, true), 0x7686a6, 0xe8f0ff, 0, 5.6);
  for (const g of rockParts) g.dispose();
  group.add(new THREE.Mesh(rockMerged, mats.caveRock));

  // Recessed dark arched cave interior alcove (facing -X toward the clearing)
  const archGeo = new THREE.CylinderGeometry(1.55, 1.65, 2.8, 12, 1, false, 0, Math.PI);
  archGeo.rotateZ(Math.PI / 2);
  archGeo.rotateY(Math.PI / 2);
  archGeo.scale(1.0, 1.15, 1.0);
  archGeo.translate(-0.2, 0.65, 0.0);
  const darkBack = new THREE.BoxGeometry(2.6, 2.2, 3.1);
  darkBack.translate(0.4, 1.1, 0.0);
  const caveDark = safeMerge([archGeo, darkBack], false);
  archGeo.dispose();
  darkBack.dispose();
  group.add(new THREE.Mesh(caveDark, mats.caveInterior));

  // Glowing pink crystal cluster right inside the cave mouth (ref4 iconic detail!)
  const pinkGeo = createCrystalClusterGeometry(1.38);
  pinkGeo.translate(-1.35, 0.35, 0.12);
  group.add(new THREE.Mesh(pinkGeo, mats.pinkCrystal));

  // Subtle warm pink local glow inside cave mouth
  const caveGlow = new THREE.PointLight(0xff74c4, 3.5, 9.5, 1.6);
  caveGlow.position.set(-1.3, 1.2, 0.15);
  group.add(caveGlow);

  return group;
}

/**
 * 6. `blob-coral`
 * Plump bright lime-green dome coral with big creamy-white oval spots + smaller daughter bulb,
 * sitting in the lower-right foreground just like ref4-coast-MAIN.jpg.
 */
export function buildBlobCoral(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();

  // Main plump organic egg-dome
  const mainGeo = new THREE.SphereGeometry(1.12, 18, 14);
  mainGeo.scale(1.02, 1.06, 0.96);
  mainGeo.translate(0, 0.96, 0);
  group.add(new THREE.Mesh(mainGeo, mats.blobCoral));

  // Smaller daughter green bulb nestled at lower-right base
  const subGeo = new THREE.SphereGeometry(0.48, 14, 10);
  subGeo.scale(1.08, 0.88, 1.0);
  subGeo.translate(0.72, 0.38, 0.62);
  group.add(new THREE.Mesh(subGeo, mats.blobCoral));

  return group;
}

/**
 * 7. `starfish`
 * Stylized plump bright coral-orange 5-armed starfish resting on the sunlit golden sand path.
 */
export function buildStarfish(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [];

  // Central plump disc
  const center = new THREE.SphereGeometry(0.24, 10, 8);
  center.scale(1.0, 0.45, 1.0);
  center.translate(0, 0.08, 0);
  parts.push(center);

  // 5 tapered plump arms
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const arm = new THREE.ConeGeometry(0.16, 0.56, 7);
    arm.rotateX(Math.PI / 2);
    arm.scale(1.0, 0.48, 1.0);
    arm.translate(0, 0.08, 0.34);
    arm.rotateY(a);
    parts.push(arm);
  }

  const merged = paintVerticalGradient(safeMerge(parts, true), 0xd04e1c, 0xffb878, 0, 0.22);
  for (const p of parts) p.dispose();
  group.add(new THREE.Mesh(merged, mats.starfish));
  return group;
}

/**
 * 8. `ridge-backdrop`
 * Panoramic sweeping indigo-purple mountain ridges along the far back horizon,
 * featuring the iconic curved horn/arch ridge silhouette in the center-back + distant orange coral.
 */
export function buildRidgeBackdrop(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const ridgeParts: THREE.BufferGeometry[] = [];

  // Helper to build a stylized faceted ridge spire/wall along the horizon
  const addRidgeWall = (
    pts: Array<[number, number]>,
    depth: number,
    zOff: number,
    xOff = 0,
  ) => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.9,
      bevelSize: 0.7,
      bevelSegments: 1,
    });
    g.translate(xOff, 0, zOff - depth * 0.5);
    ridgeParts.push(g);
  };

  // Left dramatic sweeping purple ridge descending into the valley
  addRidgeWall(
    [
      [-38, -2],
      [-36, 20],
      [-24, 21],
      [-15, 13.5],
      [-8, 7.2],
      [-2, 5.4],
      [4, 6.2],
      [8, -2],
    ],
    6.5,
    4.5,
  );

  // Right dramatic sweeping purple ridge rising behind the sandstone terrace
  addRidgeWall(
    [
      [-2, -2],
      [4, 6.8],
      [11, 12.8],
      [18, 19.5],
      [29, 23.5],
      [38, 22.0],
      [38, -2],
    ],
    6.5,
    3.5,
  );

  // Far back-center sweeping curved horn/arch ridge silhouetted against the sky & clouds (ref4!)
  const archCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-12, 4.5, -3.5),
    new THREE.Vector3(-5.5, 10.5, -4.0),
    new THREE.Vector3(1.5, 14.8, -4.2),
    new THREE.Vector3(7.5, 12.2, -3.8),
    new THREE.Vector3(11.5, 6.5, -3.0),
  ]);
  const archTube = new THREE.TubeGeometry(archCurve, 18, 1.55, 6, false);
  const pos = archTube.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    // Slightly flatten depth so it reads like a crisp sculpted rock arch
    pos.setZ(i, pos.getZ(i) * 0.72);
  }
  archTube.computeVertexNormals();
  ridgeParts.push(archTube);

  // Distant sharp horn peak sweeping left of the arch (tapered to a crisp stylized point!)
  const hornCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-18, 4.0, -5.0),
    new THREE.Vector3(-10.5, 9.8, -5.2),
    new THREE.Vector3(-3.5, 14.5, -5.5),
    new THREE.Vector3(3.2, 18.8, -5.8),
  ]);
  const hornTube = new THREE.TubeGeometry(hornCurve, 14, 1.0, 6, false);
  const hPos = hornTube.attributes.position;
  const hCenter = new THREE.Vector3();
  const hV = new THREE.Vector3();
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    hornCurve.getPointAt(t, hCenter);
    const r = 1.45 * (1 - t * 0.92);
    for (let j = 0; j <= 6; j++) {
      const idx = i * 7 + j;
      hV.fromBufferAttribute(hPos, idx).sub(hCenter).multiplyScalar(r).add(hCenter);
      hPos.setXYZ(idx, hV.x, hV.y, hV.z);
    }
  }
  hornTube.computeVertexNormals();
  ridgeParts.push(hornTube);

  const mergedRidges = paintVerticalGradient(safeMerge(ridgeParts, true), 0x4b4894, 0x8d88d8, 0, 22);
  for (const g of ridgeParts) g.dispose();
  group.add(new THREE.Mesh(mergedRidges, mats.ridgePurple));

  // Secondary distant orange coral peeking over the left-center purple ridge (iconic ref4 detail!)
  const distCoralParts: THREE.BufferGeometry[] = [
    makeCoralArm([[-11.5, 7.2, 2.0], [-12.6, 10.8, 2.0], [-13.2, 13.8, 1.8]], 0.55, 0.3, 7, 6),
    makeCoralArm([[-11.2, 7.2, 2.0], [-11.0, 11.4, 2.0], [-10.8, 14.6, 1.9]], 0.58, 0.3, 7, 6),
    makeCoralArm([[-10.8, 7.2, 2.0], [-9.4, 10.2, 2.1], [-8.8, 12.8, 2.0]], 0.48, 0.26, 7, 6),
  ];
  const distCoral = paintVerticalGradient(safeMerge(distCoralParts, true), 0xb85824, 0xf8b054, 7, 15);
  for (const g of distCoralParts) g.dispose();
  const distCoralMesh = new THREE.Mesh(distCoral, mats.orangeCoral);
  distCoralMesh.name = 'ridge-distant-orange-coral-proc';
  group.add(distCoralMesh);

  return group;
}
