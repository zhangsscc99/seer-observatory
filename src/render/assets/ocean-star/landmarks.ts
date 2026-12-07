// Multi-layered 4-distance distant sculpted underwater reef silhouettes (`ridge-backdrop`)
// + seamless abyssal seabed basin adapted from `web3A/distantMountains.ts` (`createMountainBasin`, A24).
// Matches REF1 layout & REF5/REF6 smooth-beveled geological strata, rocky sweeping reef arch,
// progressive layer-by-layer underwater fogging, and unobstructed upper Snell water window.
import * as THREE from 'three';
import type { OceanStarMaterials } from './materials.ts';
import { bakeRockCurvatureAttributes, paintVerticalGradient, safeMerge } from './props.ts';

export interface DistantBackdropMeta {
  layerCount: number;
  layerNames: string[];
  hasAbyssalBasin: boolean;
}

/**
 * Build a high-resolution smooth-beveled 3D seabed ridge massif along CatmullRom crest points,
 * with sculpted stepped rock strata shoulders (NO jagged paper-cut triangles!).
 */
function buildSculptedRidgeStrip(
  controlPoints: Array<[number, number, number]>,
  frontSpreadZ: number,
  backSpreadZ: number,
  baseY: number,
  seedOffset: number,
  subdivisions = 40,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  const cols = subdivisions + 1;
  const rows = 6; // base-front -> lower-terrace -> mid-strata -> upper-shoulder -> crest -> back-toe
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const frac = c / subdivisions;
      curve.getPointAt(frac, pt);
      const cx = pt.x;
      const cy = pt.y;
      const cz = pt.z;

      const waveA = Math.sin(frac * Math.PI * 6.0 + seedOffset) * 0.78;
      const waveB = Math.cos(frac * Math.PI * 11.5 - seedOffset * 0.7) * 0.42;
      const ridgeFacet = Math.sin(frac * Math.PI * 19.0 + seedOffset * 1.3) * 0.18;
      const strata = waveA + waveB + ridgeFacet;

      let x = cx;
      let y = cy;
      let z = cz;

      if (r === 0) {
        x = cx + strata * 0.35;
        y = baseY;
        z = cz + frontSpreadZ + waveA * 0.95;
      } else if (r === 1) {
        x = cx + strata * 0.44;
        y = baseY + (cy - baseY) * (0.28 + 0.045 * waveA);
        z = cz + frontSpreadZ * 0.74 + strata * 0.58;
      } else if (r === 2) {
        x = cx + strata * 0.48;
        y = baseY + (cy - baseY) * (0.56 + 0.055 * waveB);
        z = cz + frontSpreadZ * 0.44 + strata * 0.52;
      } else if (r === 3) {
        x = cx + strata * 0.28;
        y = baseY + (cy - baseY) * (0.85 + 0.03 * waveA);
        z = cz + frontSpreadZ * 0.18 + strata * 0.24;
      } else if (r === 4) {
        x = cx;
        y = cy + ridgeFacet * 0.45;
        z = cz;
      } else {
        x = cx;
        y = baseY;
        z = cz - backSpreadZ;
      }

      positions.push(x, y, z);
      uvs.push(frac * 5.0, r / (rows - 1));
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = r * cols + (c + 1);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + (c + 1);
      indices.push(a, b, e, a, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpt a faceted geological underwater rock arch or horn along a 3D spline.
 * Replaces smooth "plastic pipe" TubeGeometry with beveled angular reef rock ribs,
 * grounded buttress feet, and organic craggy crest variation (REF5/REF6!).
 */
function buildSculptedRockArch(
  points: THREE.Vector3[],
  opts: {
    tubularSegs: number;
    radialSegs: number;
    baseRadiusX: number;
    baseRadiusY: number;
    midThinning: number;
    taperEnd?: number;
    cragSeed: number;
  },
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const tube = new THREE.TubeGeometry(curve, opts.tubularSegs, 1.0, opts.radialSegs, false);
  const pos = tube.attributes.position;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();
  const cols = opts.radialSegs + 1;

  for (let i = 0; i <= opts.tubularSegs; i++) {
    const t = i / opts.tubularSegs;
    curve.getPointAt(t, center);

    // Wide grounded footings at arch roots, graceful sculpted span at crown
    const archSpan = Math.sin(t * Math.PI);
    const taper = opts.taperEnd !== undefined ? Math.pow(1.0 - t * opts.taperEnd, 1.12) : 1.0;
    const footFlare = 1.0 + Math.pow(1.0 - archSpan, 3.0) * 0.65;
    const rx = (opts.baseRadiusX - archSpan * opts.midThinning) * taper * footFlare;
    const ry = (opts.baseRadiusY - archSpan * opts.midThinning * 0.82) * taper * (0.92 + footFlare * 0.12);
    const cragT =
      Math.sin(t * Math.PI * 7.0 + opts.cragSeed) * 0.14 +
      Math.cos(t * Math.PI * 13.0 - opts.cragSeed * 0.6) * 0.08;

    for (let j = 0; j < cols; j++) {
      const idx = i * cols + j;
      const theta = (j / opts.radialSegs) * Math.PI * 2;
      v.fromBufferAttribute(pos, idx).sub(center);

      // Sculpted hexagonal-beveled rock cleavage instead of circular pipe cross-section!
      const facet = 0.86 + 0.18 * Math.cos(theta * 3.0 + t * 5.0 + opts.cragSeed);
      const dorsalFin = Math.max(0, Math.sin(theta)) * (0.22 + 0.14 * Math.sin(t * Math.PI * 9.0));
      const flatBelly = v.y < 0 ? 0.78 : 1.0 + dorsalFin;
      const scaleMod = (1.0 + cragT) * facet;

      v.set(
        v.x * rx * scaleMod,
        v.y * ry * scaleMod * flatBelly,
        v.z * (rx * 0.85) * scaleMod,
      ).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }

  tube.computeVertexNormals();
  return tube;
}

/**
 * Seamless outer abyssal seabed basin floor extending beyond the 72x66m playable heightfield
 * out to 155m radius, adapted from `web3A/distantMountains.ts` (`createMountainBasin`, A24).
 * Fades smoothly into benthic height fog so no horizon seam or void ever shows.
 */
function createUnderwaterAbyssalBasin(mats: OceanStarMaterials): THREE.Mesh {
  const segments = 96;
  const innerRadius = 31.0;
  const outerRadius = 155.0;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const cx = Math.sin(angle);
    const cz = -Math.cos(angle);
    positions.push(cx * innerRadius, -2.4, cz * innerRadius + 24.5);
    positions.push(cx * outerRadius, -4.6, cz * outerRadius + 24.5);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);

  const material = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vWorldPoint;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPoint = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldPoint;
      uniform vec3 uHorizonColor;
      uniform vec3 uBasinColor;
      uniform float uNearClear;
      void main() {
        float dist = length(vWorldPoint - cameraPosition);
        float depth = 0.0175 * max(0.0, dist - uNearClear);
        float mistFactor = 1.0 - exp(-depth * depth);
        gl_FragColor = vec4(mix(uBasinColor, uHorizonColor, clamp(mistFactor, 0.0, 1.0)), 1.0);
        #include <colorspace_fragment>
      }
    `,
    uniforms: {
      uHorizonColor: { value: mats.shared.uFogFarColor.value.clone() },
      uBasinColor: { value: new THREE.Color(0x123e8c) },
      uNearClear: mats.shared.uHeightFogNearClear,
    },
    fog: false,
    depthWrite: true,
  });

  const basin = new THREE.Mesh(geometry, material);
  basin.name = 'ridge-abyssal-basin';
  basin.renderOrder = 0;
  return basin;
}

/**
 * 8. `ridge-backdrop`
 * 4-layer staggered distant underwater reef silhouettes + sculpted rock arch + abyssal seabed basin
 * with progressive layer-by-layer underwater fogging (REF1/REF2/REF5/REF6 + web3A/distantMountains.ts).
 */
export function buildRidgeBackdrop(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const layerNames: string[] = [];

  // ── Layer 1 (Near-mid, z_local +2..+5, world z ~ -21..-24, fogScale 0.45): Flanking sculpted sapphire reef massifs ──
  {
    const nearParts: THREE.BufferGeometry[] = [];
    nearParts.push(
      buildSculptedRidgeStrip(
        [
          [-42, 18.8, 2.2],
          [-32, 20.2, 2.8],
          [-23.5, 17.0, 3.6],
          [-16.8, 13.8, 4.4],
          [-11.8, 9.8, 4.8],
          [-7.6, 6.4, 4.6],
          [-3.0, 4.6, 4.0],
          [2.0, 5.8, 3.6],
          [6.8, 8.6, 3.0],
        ],
        6.2,
        4.6,
        -2.4,
        1.2,
        40,
      ),
    );
    nearParts.push(
      buildSculptedRidgeStrip(
        [
          [-3.0, 4.4, 1.8],
          [1.8, 6.0, 2.2],
          [6.5, 9.0, 2.5],
          [11.2, 12.8, 2.7],
          [15.6, 15.6, 2.5],
          [20.8, 14.2, 2.6],
          [26.5, 16.8, 2.2],
          [33.0, 18.6, 1.8],
          [42.0, 15.2, 1.4],
        ],
        5.8,
        4.8,
        -2.4,
        3.7,
        40,
      ),
    );

    const nearMerged = paintVerticalGradient(safeMerge(nearParts, true), 0x162b78, 0x3a5cc2, -1.5, 19.5);
    for (const g of nearParts) g.dispose();
    const nearMesh = new THREE.Mesh(nearMerged, mats.ridgeNear);
    nearMesh.name = 'ridge-layer-1-near';
    nearMesh.receiveShadow = false;
    group.add(nearMesh);
    layerNames.push(nearMesh.name);
  }

  // ── Layer 2 (Mid-far, z_local -3..-7, world z ~ -30..-34, fogScale 0.68): Sculpted geological reef arch + sweeping rock horn ──
  {
    const midParts: THREE.BufferGeometry[] = [];

    // Grounded sculpted stone reef arch (faceted rocky cross-section, NOT a smooth uniform pipe!)
    midParts.push(
      buildSculptedRockArch(
        [
          new THREE.Vector3(-14.2, 1.8, -2.4),
          new THREE.Vector3(-8.8, 8.2, -3.4),
          new THREE.Vector3(-2.4, 11.4, -4.0),
          new THREE.Vector3(4.2, 9.8, -3.5),
          new THREE.Vector3(10.8, 4.2, -2.6),
        ],
        {
          tubularSegs: 42,
          radialSegs: 10,
          baseRadiusX: 1.95,
          baseRadiusY: 1.65,
          midThinning: 0.62,
          cragSeed: 1.4,
        },
      ),
    );

    // Sweeping sculpted rocky ridge horn rising gently behind the arch toward upper-right (REF5/REF6!)
    midParts.push(
      buildSculptedRockArch(
        [
          new THREE.Vector3(-9.4, 5.2, -5.6),
          new THREE.Vector3(-3.0, 10.2, -6.2),
          new THREE.Vector3(3.6, 13.0, -6.4),
          new THREE.Vector3(10.6, 15.2, -6.2),
        ],
        {
          tubularSegs: 34,
          radialSegs: 10,
          baseRadiusX: 2.15,
          baseRadiusY: 1.85,
          midThinning: 0.28,
          taperEnd: 0.72,
          cragSeed: 3.9,
        },
      ),
    );

    // Mid-distance flanking sculpted rock shoulder linking arch roots to seabed
    midParts.push(
      buildSculptedRidgeStrip(
        [
          [-38, 16.0, -6.0],
          [-24, 14.4, -6.8],
          [-14, 9.6, -6.4],
          [-6, 6.2, -6.2],
          [4, 6.8, -6.4],
          [15, 11.8, -6.6],
          [28, 16.4, -6.0],
          [42, 14.0, -5.6],
        ],
        5.5,
        4.6,
        -2.6,
        2.5,
        36,
      ),
    );

    const midMerged = paintVerticalGradient(safeMerge(midParts, true), 0x1e388c, 0x466fd0, 1.0, 17.5);
    for (const g of midParts) g.dispose();
    const midMesh = new THREE.Mesh(midMerged, mats.ridgeMid);
    midMesh.name = 'ridge-layer-2-mid';
    group.add(midMesh);
    layerNames.push(midMesh.name);
  }

  // ── Layer 3 (Far, z_local -16..-20, world z ~ -42..-46, fogScale 0.88): Misty distant cerulean reef peaks ──
  {
    const farParts: THREE.BufferGeometry[] = [];
    farParts.push(
      buildSculptedRidgeStrip(
        [
          [-54, 16.5, -16.0],
          [-38, 20.4, -17.5],
          [-24, 17.6, -18.2],
          [-13, 15.6, -18.8],
          [-4.5, 16.4, -19.0],
          [4.0, 14.8, -18.6],
          [13.5, 18.0, -18.0],
          [26.0, 21.0, -17.0],
          [46.0, 17.4, -15.8],
        ],
        6.6,
        5.2,
        -3.0,
        6.4,
        36,
      ),
    );

    const farMerged = paintVerticalGradient(safeMerge(farParts, true), 0x1e4a9e, 0x4282d6, -1.0, 20.5);
    for (const g of farParts) g.dispose();
    const farMesh = new THREE.Mesh(farMerged, mats.ridgeFar);
    farMesh.name = 'ridge-layer-3-far';
    group.add(farMesh);
    layerNames.push(farMesh.name);
  }

  // ── Layer 4 (Ultra-far abyssal horizon, z_local -34..-40, world z ~ -60..-66, fogScale 1.0): Deep sea-mountain mist silhouettes ──
  {
    const abyssParts: THREE.BufferGeometry[] = [];
    abyssParts.push(
      buildSculptedRidgeStrip(
        [
          [-78, 21.5, -34.0],
          [-56, 26.8, -36.5],
          [-36, 23.2, -38.0],
          [-18, 21.4, -39.0],
          [-2, 19.6, -39.5],
          [14, 21.8, -38.5],
          [32, 25.8, -37.0],
          [54, 22.8, -35.5],
          [78, 19.6, -33.5],
        ],
        8.5,
        6.0,
        -4.2,
        9.1,
        32,
      ),
    );

    const abyssMerged = paintVerticalGradient(safeMerge(abyssParts, true), 0x164ea4, 0x2f7dd4, -2.0, 24.0);
    for (const g of abyssParts) g.dispose();
    const abyssMesh = new THREE.Mesh(abyssMerged, mats.ridgeAbyss);
    abyssMesh.name = 'ridge-layer-4-abyss';
    group.add(abyssMesh);
    layerNames.push(abyssMesh.name);
  }

  // Seamless outer abyssal seabed floor basin (adapted from web3A/distantMountains.ts)
  const basin = createUnderwaterAbyssalBasin(mats);
  group.add(basin);

  group.userData.distantBackdrop = {
    layerCount: layerNames.length,
    layerNames,
    hasAbyssalBasin: true,
  } satisfies DistantBackdropMeta;

  return group;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function sstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Monolithic, watertight carved sandstone terrace staircase massif (ZERO gaps, ZERO floating slabs!).
 * Built as a single continuous sculpted geological rock volume with:
 * - Solid beveled treads (踏面) + full closed vertical risers (踢面) with subtle chiselled rock joints
 * - Solid flaring left buttress rock flank anchored below seabed (y = -1.6)
 * - Solid right retaining shoulder fusing seamlessly into the adjacent `cave-opening` slate massif
 * - Lower 3 steps aligned cleanly with walkable `step-terrace-1/2/3` (topY = 0.42, 0.78, 1.14)
 * - Upper 8 ascending tiers matching REF5/REF6's grand diagonal stepped sandstone silhouette
 * - Smooth per-vertex sandstone-to-reef-rock seam color transition + baked Laplacian curvature & crevice AO (`aRockInfo`).
 */
export function buildMonolithicSandstoneTerraceGeometry(): THREE.BufferGeometry {
  // Grid dimensions: u across stair width + left/right rock flanks, v ascending along staircase depth
  const cols = 68;
  const rows = 104;

  // Step definitions along local ascending axis `s` (from front toe s=0 to high upper-right crest s=17.4)
  // Lower 3 steps match walkable step-terrace-1/2/3 elevations (0.42, 0.78, 1.14m);
  // Upper 10 tiers sweep gracefully up toward upper-right matching REF5/REF6's sunlit sandstone silhouette!
  const tiers: Array<{ sStart: number; sEnd: number; topY: number; halfWidthL: number; halfWidthR: number }> = [
    { sStart: 0.0, sEnd: 1.55, topY: 0.42, halfWidthL: 2.55, halfWidthR: 3.60 },
    { sStart: 1.55, sEnd: 3.05, topY: 0.78, halfWidthL: 2.50, halfWidthR: 3.85 },
    { sStart: 3.05, sEnd: 4.50, topY: 1.14, halfWidthL: 2.45, halfWidthR: 4.10 },
    { sStart: 4.50, sEnd: 5.75, topY: 1.92, halfWidthL: 2.45, halfWidthR: 4.35 },
    { sStart: 5.75, sEnd: 6.95, topY: 2.82, halfWidthL: 2.44, halfWidthR: 4.55 },
    { sStart: 6.95, sEnd: 8.15, topY: 3.80, halfWidthL: 2.42, halfWidthR: 4.75 },
    { sStart: 8.15, sEnd: 9.35, topY: 4.84, halfWidthL: 2.40, halfWidthR: 4.90 },
    { sStart: 9.35, sEnd: 10.55, topY: 5.92, halfWidthL: 2.38, halfWidthR: 5.05 },
    { sStart: 10.55, sEnd: 11.75, topY: 7.04, halfWidthL: 2.36, halfWidthR: 5.20 },
    { sStart: 11.75, sEnd: 12.95, topY: 8.18, halfWidthL: 2.34, halfWidthR: 5.30 },
    { sStart: 12.95, sEnd: 14.20, topY: 9.34, halfWidthL: 2.30, halfWidthR: 5.38 },
    { sStart: 14.20, sEnd: 15.50, topY: 10.48, halfWidthL: 2.25, halfWidthR: 5.42 },
    { sStart: 15.50, sEnd: 17.20, topY: 11.55, halfWidthL: 2.20, halfWidthR: 5.45 },
  ];

  const evalStepHeightAndWidth = (s: number): { h: number; wL: number; wR: number; riserMask: number; tierIdx: number } => {
    const baseY = -1.35;
    if (s <= -0.9) return { h: baseY, wL: 2.65, wR: 3.55, riserMask: 0, tierIdx: 0 };

    let h = baseY;
    let wL = tiers[0].halfWidthL;
    let wR = tiers[0].halfWidthR;
    let riserMask = 0;
    let tierIdx = 0;

    // Smooth entry riser from seabed apron up onto Step 1 (solid sloped rock toe, zero floating lip!)
    const toeBlend = sstep(-0.85, 0.12, s);
    h = baseY + (tiers[0].topY - baseY) * toeBlend;
    riserMask = Math.max(riserMask, 4 * toeBlend * (1 - toeBlend));

    for (let i = 1; i < tiers.length; i++) {
      const prev = tiers[i - 1];
      const cur = tiers[i];
      // Crisp natural bevel riser zone (~0.24m transition -> steep solid vertical riser with chamfered nosing)
      const t = sstep(cur.sStart - 0.14, cur.sStart + 0.14, s);
      h += (cur.topY - prev.topY) * t;
      wL += (cur.halfWidthL - prev.halfWidthL) * t;
      wR += (cur.halfWidthR - prev.halfWidthR) * t;
      riserMask = Math.max(riserMask, 4 * t * (1 - t));
      if (t > 0.5) tierIdx = i;
    }

    // Back descent behind final crest so the massif is 100% closed and watertight from behind
    if (s > 17.1) {
      const backT = sstep(17.1, 19.0, s);
      h = h * (1 - backT) + baseY * backT;
    }

    return { h, wL, wR, riserMask, tierIdx };
  };

  // Evaluate organic sculpted rock surface height and local coordinates for grid (c, r)
  // Local space is oriented inside `sandstone-terrace` container (`pos=(7.4,0,-9.8), rotY=-0.44`):
  //   - Ascending direction climbs along local (-Z) and slightly (+X) matching REF5/REF6 diagonal steps!
  const positions: number[] = [];
  const seamBlendPerVert: number[] = [];
  const indices: number[] = [];

  const sMin = -1.15;
  const sMax = 19.1;
  const uMin = -5.4;
  const uMax = 8.4;

  for (let r = 0; r <= rows; r++) {
    const vf = r / rows;
    const s = sMin + (sMax - sMin) * vf;
    const st = evalStepHeightAndWidth(s);

    // Gentle diagonal sweep matching REF5/REF6: lower steps sit further left/front, upper steps curve right-back
    const centerU = -2.85 + s * 0.44 + Math.sin(s * 0.26) * 0.24;
    // Slight natural curving of step edges (carved geological blocks, NOT ruler-straight concrete!)
    for (let c = 0; c <= cols; c++) {
      const uf = c / cols;
      const u = uMin + (uMax - uMin) * uf;
      const relU = u - centerU;

      // Subtle organic rock-block offset along step front & carved stone joints
      const blockWiggle = Math.sin(u * 0.95 + st.tierIdx * 1.7) * 0.12 + Math.cos(u * 2.1 - st.tierIdx * 0.9) * 0.05;
      const sWarp = s + blockWiggle * (1 - sstep(16.6, 18.6, s));
      const stLocal = evalStepHeightAndWidth(sWarp);

      let y = stLocal.h;

      // Side rock buttress flanks (monolithic solid walls descending cleanly into seabed & fusing into cave!)
      const floorY = -1.65;
      let flankFactor = 1.0;
      let seamToSlate = 0.0;

      if (relU < -stLocal.wL) {
        // Left flank facing central clearing: natural stepped rock shoulder descending smoothly to seabed
        const distOut = -relU - stLocal.wL;
        const shoulderSlope = 1.0 - sstep(0.0, 2.35, distOut);
        // Subtle natural rocky sub-ledge along the left retaining wall
        const rockStep = Math.sin(distOut * 2.8 + s * 0.5) * 0.08 * shoulderSlope;
        flankFactor = clamp01(shoulderSlope + rockStep);
        y = floorY + (y - floorY) * Math.pow(flankFactor, 0.82);
        // Transition subtly toward weathered reef rock right at the lower seabed apron
        seamToSlate = Math.max(seamToSlate, sstep(0.55, 2.1, distOut) * (1 - sstep(2.2, 5.5, y)) * 0.48);
      } else if (relU > stLocal.wR) {
        // Right flank fusing directly INTO the `cave-opening` blue-slate massif!
        const distOut = relU - stLocal.wR;
        const rightSlope = 1.0 - sstep(0.0, 2.15, distOut);
        flankFactor = clamp01(rightSlope);
        y = floorY + (y - floorY) * Math.pow(flankFactor, 0.88);
        seamToSlate = Math.max(seamToSlate, sstep(-0.4, 1.4, distOut) * 0.85);
      } else {
        // Inside main stepped staircase: smooth seam blend on the far-right shoulder approaching cave-opening
        const rightShoulderT = sstep(stLocal.wR - 1.9, stLocal.wR + 0.1, relU);
        seamToSlate = Math.max(seamToSlate, rightShoulderT * 0.62);
      }

      // Subtle weathered rock surface relief on treads & carved vertical stone block seams on risers
      const jointSeam = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(u * 1.15 + stLocal.tierIdx * 2.1))), 8.0);
      const treadMicro =
        (Math.sin(u * 1.8 + s * 1.4) * 0.028 + Math.cos(u * 3.7 - s * 2.9) * 0.016) *
        (1 - stLocal.riserMask * 0.5) *
        sstep(-0.5, 0.5, y);
      // Keep lower 3 walkable treads flat enough for smooth walking while giving upper tiers richer geological carving
      const reliefAmp = stLocal.tierIdx < 3 ? 0.45 : 1.0;
      y += (treadMicro - jointSeam * 0.045 * (0.4 + 0.6 * stLocal.riserMask)) * reliefAmp * flankFactor;

      // Ground skirt blend near seabed level
      seamToSlate = Math.max(seamToSlate, (1 - sstep(-0.35, 0.35, y)) * 0.38);

      // Anchor outer grid boundary cleanly below seabed (-1.65m) so ZERO gaps or floating rims can exist!
      if (r === 0 || r === rows || c === 0 || c === cols) {
        y = floorY;
      }

      // Map (u, s) to container local (x, y, z):
      // s=0 sits near local z=+2.6 (front of walkable step 1), s=14 ascends to local z=-11.4!
      const lx = u;
      const lz = 2.65 - s;

      positions.push(lx, y, lz);
      seamBlendPerVert.push(clamp01(seamToSlate));
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = (r + 1) * stride + c;
      const e = d + 1;
      indices.push(a, b, e, a, e, d);
    }
  }

  const rawGeo = new THREE.BufferGeometry();
  rawGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  rawGeo.setIndex(indices);

  // Bake Laplacian curvature, crevice AO & smooth welded normals (step corners get crisp AO, step nosings get edge wear!)
  const baked = bakeRockCurvatureAttributes(rawGeo, {
    botHex: 0xb6a48e,
    topHex: 0xfaf0dc,
    strataFreq: 3.1,
    strataTiltX: 0.08,
    strataTiltZ: -0.06,
    seed: 73.1,
  });

  // Modulate vertex color cleanly across the right/bottom seam from luminous warm travertine sandstone
  // into cool slate-periwinkle reef rock so the staircase fuses seamlessly into the cave massif & seabed!
  const posAttr = baked.attributes.position;
  const colAttr = baked.attributes.color;
  const warmSandstone = new THREE.Color(0xf6ead2);
  const coolSeamRock = new THREE.Color(0x889ec4);
  const tmpC = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const ly = posAttr.getY(i);
    const lz = posAttr.getZ(i);
    const sApprox = 2.65 - lz;
    const centerU = -2.85 + sApprox * 0.42 + Math.sin(sApprox * 0.28) * 0.22;
    const relU = lx - centerU;
    // Right shoulder smoothly blends to cool slate reef rock right where it enters `cave-opening`
    const rightBlend = sstep(2.4, 4.7, relU) * 0.86;
    const baseBlend = (1 - sstep(-0.35, 0.45, ly)) * 0.42;
    const seamT = clamp01(Math.max(rightBlend, baseBlend));
    tmpC.setRGB(colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i));
    tmpC.multiply(warmSandstone).lerp(coolSeamRock, seamT);
    colAttr.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
  }
  colAttr.needsUpdate = true;

  return baked;
}
