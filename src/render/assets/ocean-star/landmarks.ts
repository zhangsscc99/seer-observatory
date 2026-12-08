// Multi-layered 4-distance distant sculpted underwater reef silhouettes (`ridge-backdrop`)
// + seamless abyssal seabed basin adapted from `web3A/distantMountains.ts` (`createMountainBasin`, A24).
// Matches REF1 layout & REF5/REF6 smooth-beveled geological strata, rocky sweeping reef arch,
// progressive layer-by-layer underwater fogging, and unobstructed upper Snell water window.
import * as THREE from 'three';
import {
  SANDSTONE_TERRACE_SPEC,
  SANDSTONE_TERRACE_TIERS,
  sandstoneTerraceCenterU,
  type ProximityLandmarkKind,
} from '../../../game/ocean-star.ts';
import type { OceanStarMaterials } from './materials.ts';
import { bakeRockCurvatureAttributes, paintVerticalGradient, safeMerge } from './props.ts';

export interface DistantBackdropMeta {
  layerCount: number;
  layerNames: string[];
  hasAbyssalBasin: boolean;
}

/**
 * Build a high-resolution sculpted 3D seabed ridge massif along CatmullRom crest points,
 * with 10 vertical strata rows, stepped rock ledges, vertical sea-cliff fault grooves,
 * and ridged-multifractal craggy crests (eliminates smooth cardboard-wall silhouettes).
 */
function buildSculptedRidgeStrip(
  controlPoints: Array<[number, number, number]>,
  frontSpreadZ: number,
  backSpreadZ: number,
  baseY: number,
  seedOffset: number,
  subdivisions = 56,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  const cols = subdivisions + 1;
  // 10 rows: front-toe -> lower-talus -> ledge-1 -> scarp-1 -> mid-terrace -> scarp-2 -> upper-ledge -> buttress -> crag-crest -> back-toe
  const rowProfiles: ReadonlyArray<{ hFrac: number; zFrac: number; ribWeight: number; ledgeJitter: number }> = [
    { hFrac: 0.0, zFrac: 1.0, ribWeight: 0.45, ledgeJitter: 0.0 },
    { hFrac: 0.16, zFrac: 0.84, ribWeight: 0.72, ledgeJitter: 0.035 },
    { hFrac: 0.24, zFrac: 0.68, ribWeight: 0.88, ledgeJitter: 0.045 },
    { hFrac: 0.44, zFrac: 0.60, ribWeight: 1.0, ledgeJitter: 0.04 },
    { hFrac: 0.52, zFrac: 0.44, ribWeight: 0.92, ledgeJitter: 0.05 },
    { hFrac: 0.70, zFrac: 0.36, ribWeight: 0.95, ledgeJitter: 0.04 },
    { hFrac: 0.78, zFrac: 0.22, ribWeight: 0.76, ledgeJitter: 0.038 },
    { hFrac: 0.91, zFrac: 0.11, ribWeight: 0.58, ledgeJitter: 0.03 },
    { hFrac: 1.0, zFrac: 0.0, ribWeight: 0.32, ledgeJitter: 0.05 },
    { hFrac: 0.0, zFrac: -1.0, ribWeight: 0.0, ledgeJitter: 0.0 },
  ];
  const rows = rowProfiles.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  for (let r = 0; r < rows; r++) {
    const prof = rowProfiles[r];
    for (let c = 0; c < cols; c++) {
      const frac = c / subdivisions;
      curve.getPointAt(frac, pt);
      const cx = pt.x;
      const cy = pt.y;
      const cz = pt.z;

      // Multi-scale geological buttresses & vertical sea-erosion fault channels
      const waveA = Math.sin(frac * Math.PI * 7.0 + seedOffset) * 0.95;
      const waveB = Math.cos(frac * Math.PI * 14.5 - seedOffset * 0.7) * 0.56;
      const buttressRib = Math.sin(frac * Math.PI * 25.0 + seedOffset * 1.4 + r * 0.16) * 0.42;
      // Sharp eroded vertical gully notches (ridged wave) break up flat cliff walls
      const faultGully = (1.0 - Math.abs(Math.sin(frac * Math.PI * 11.0 + seedOffset * 0.9))) * 0.78 - 0.39;
      const cragCrest =
        (1.0 - Math.abs(Math.sin(frac * Math.PI * 9.5 + seedOffset * 1.2))) * 0.85 +
        Math.sin(frac * Math.PI * 21.0 - seedOffset * 0.6) * 0.36;
      const strata = waveA + waveB + buttressRib + faultGully * 1.15;

      let x = cx;
      let y = cy;
      let z = cz;

      if (r === rows - 1) {
        x = cx;
        y = baseY;
        z = cz - backSpreadZ;
      } else {
        const spanH = cy - baseY;
        const crestH = r === rows - 2 ? cragCrest * 0.95 : 0;
        const ledgeOffset = (waveB * 0.55 + faultGully * 0.45) * prof.ledgeJitter * spanH;
        x = cx + strata * 0.34 * prof.ribWeight;
        y = baseY + spanH * prof.hFrac + ledgeOffset + crestH;
        z = cz + frontSpreadZ * prof.zFrac + (waveA * 0.75 + buttressRib * 1.15 + faultGully * 1.25) * prof.ribWeight;
      }

      positions.push(x, y, z);
      uvs.push(frac * 6.0, r / (rows - 1));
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
      Math.sin(t * Math.PI * 7.0 + opts.cragSeed) * 0.17 +
      Math.cos(t * Math.PI * 15.0 - opts.cragSeed * 0.6) * 0.11 +
      Math.sin(t * Math.PI * 25.0 + opts.cragSeed * 1.4) * 0.055;

    for (let j = 0; j < cols; j++) {
      const idx = i * cols + j;
      const theta = (j / opts.radialSegs) * Math.PI * 2;
      v.fromBufferAttribute(pos, idx).sub(center);

      // Sculpted angular rock cleavage & stratified ledges instead of circular smooth clay pipe!
      const facet =
        0.84 +
        0.18 * Math.cos(theta * 3.0 + t * 5.0 + opts.cragSeed) +
        0.09 * Math.sin(theta * 5.0 - t * 9.0 + opts.cragSeed * 1.7);
      const dorsalFin =
        Math.max(0, Math.sin(theta)) *
        (0.28 + 0.18 * (1.0 - Math.abs(Math.sin(t * Math.PI * 8.0 + opts.cragSeed))));
      const flatBelly = v.y < 0 ? 0.74 : 1.0 + dorsalFin;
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
 * Seamless outer abyssal seabed basin floor extending beyond the 240x240m chunked heightfield
 * out to 380m radius, adapted from `web3A/distantMountains.ts` (`createMountainBasin`, A24).
 * Fades smoothly into benthic height fog so no horizon seam or void ever shows in any 360° direction.
 */
function createUnderwaterAbyssalBasin(mats: OceanStarMaterials): THREE.Mesh {
  const segments = 96;
  const innerRadius = 110.0;
  const outerRadius = 380.0;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const cx = Math.sin(angle);
    const cz = -Math.cos(angle);
    // Low organic abyssal seabed rim (stays grounded below distant ridges so it never looks like snow hills!)
    const rimWave = Math.sin(angle * 5.0 + 0.7) * 1.1 + Math.cos(angle * 3.0 - 0.4) * 0.9;
    positions.push(cx * innerRadius, -2.4, cz * innerRadius + 26.5);
    positions.push(cx * outerRadius, 0.8 + rimWave, cz * outerRadius + 26.5);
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

  // NOTE (#08): Renders inside EffectComposer linear HDR pipeline (OutputPass handles ACES + linear->sRGB!).
  // Must NOT include <colorspace_fragment> or it suffers double-gamma blowout to snow-white!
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
        // Subtle procedural deep-seabed silt undulation so outer floor is never a flat plastic sheet
        float silt = 0.5 + 0.5 * sin(vWorldPoint.x * 0.055 + cos(vWorldPoint.z * 0.048) * 1.4);
        vec3 bedCol = uBasinColor * mix(0.86, 1.08, silt);
        float depth = 0.0115 * max(0.0, dist - uNearClear);
        float mistFactor = 1.0 - exp(-depth * depth);
        vec3 col = mix(bedCol, uHorizonColor, clamp(mistFactor, 0.0, 0.92));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    uniforms: {
      uHorizonColor: mats.shared.uFogFarColor,
      uBasinColor: { value: new THREE.Color(0x2d4b6a) },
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

    const nearRaw = safeMerge(nearParts, true);
    for (const g of nearParts) g.dispose();
    const nearMerged = bakeRockCurvatureAttributes(nearRaw, {
      botHex: 0x627c9c,
      topHex: 0x96b2d0,
      strataFreq: 0.78,
      seed: 12.4,
    });
    nearRaw.dispose();
    const nearMesh = new THREE.Mesh(nearMerged, mats.ridgeNear);
    nearMesh.name = 'ridge-layer-1-near';
    nearMesh.castShadow = true;
    nearMesh.receiveShadow = true;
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
          tubularSegs: 48,
          radialSegs: 12,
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
          tubularSegs: 40,
          radialSegs: 12,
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
        48,
      ),
    );

    const midRaw = safeMerge(midParts, true);
    for (const g of midParts) g.dispose();
    const midMerged = bakeRockCurvatureAttributes(midRaw, {
      botHex: 0x6882a2,
      topHex: 0x9ab6d2,
      strataFreq: 0.64,
      seed: 27.8,
    });
    midRaw.dispose();
    const midMesh = new THREE.Mesh(midMerged, mats.ridgeMid);
    midMesh.name = 'ridge-layer-2-mid';
    midMesh.castShadow = true;
    midMesh.receiveShadow = true;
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
        56,
      ),
    );

    const farRaw = safeMerge(farParts, true);
    for (const g of farParts) g.dispose();
    const farMerged = bakeRockCurvatureAttributes(farRaw, {
      botHex: 0x66809e,
      topHex: 0x94b0ca,
      strataFreq: 0.56,
      seed: 41.2,
    });
    farRaw.dispose();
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
        48,
      ),
    );

    const abyssRaw = safeMerge(abyssParts, true);
    for (const g of abyssParts) g.dispose();
    const abyssMerged = bakeRockCurvatureAttributes(abyssRaw, {
      botHex: 0x546e8c,
      topHex: 0x7c96b0,
      strataFreq: 0.44,
      seed: 53.7,
    });
    abyssRaw.dispose();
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
  // #02 High-detail interlocking weathered sandstone block-masonry staircase (A44 quality-first):
  // - 88x176 grid resolves individual beveled stone slabs, staggered vertical mortar joints,
  //   chipped nosings, riser-foot mossy crevices, and sculpted flanking buttress blocks
  //   while maintaining exact 1:1 walkable physics alignment with `SANDSTONE_TERRACE_TIERS`.
  const cols = 88;
  const rows = 176;

  const tiers = SANDSTONE_TERRACE_TIERS;

  const evalStepHeightAndWidth = (s: number): {
    h: number;
    wL: number;
    wR: number;
    riserMask: number;
    treadInnerCrevice: number;
    tierIdx: number;
    walkable: boolean;
  } => {
    const baseY = -1.35;
    if (s <= -0.9) {
      return { h: baseY, wL: 2.65, wR: 3.55, riserMask: 0, treadInnerCrevice: 0, tierIdx: 0, walkable: true };
    }

    let h = baseY;
    let wL = tiers[0].halfWidthL;
    let wR = tiers[0].halfWidthR;
    let riserMask = 0;
    let treadInnerCrevice = 0;
    let tierIdx = 0;
    let walkable = tiers[0].walkable;

    const toeBlend = sstep(-0.85, 0.12, s);
    h = baseY + (tiers[0].topY - baseY) * toeBlend;
    riserMask = Math.max(riserMask, 4 * toeBlend * (1 - toeBlend));

    for (let i = 1; i < tiers.length; i++) {
      const prev = tiers[i - 1];
      const cur = tiers[i];
      // Hand-chiselled stone bevel on riser nosing (crisp slab profile, never smooth extruded plastic)
      const bevel = cur.walkable ? 0.085 : 0.13;
      const t = sstep(cur.sStart - bevel, cur.sStart + bevel, s);
      h += (cur.topY - prev.topY) * t;
      wL += (cur.halfWidthL - prev.halfWidthL) * t;
      wR += (cur.halfWidthR - prev.halfWidthR) * t;
      riserMask = Math.max(riserMask, 4 * t * (1 - t));
      // Inner concave corner where tread meets the foot of the next riser (traps silt & seabed moss)
      const dFoot = Math.abs(s - (cur.sStart - bevel * 1.15));
      treadInnerCrevice = Math.max(treadInnerCrevice, Math.max(0, 1 - dFoot / 0.22));
      if (t > 0.5) {
        tierIdx = i;
        walkable = cur.walkable;
      }
    }

    if (s > 17.1) {
      const backT = sstep(17.1, 19.0, s);
      h = h * (1 - backT) + baseY * backT;
    }

    return { h, wL, wR, riserMask, treadInnerCrevice, tierIdx, walkable };
  };

  // Deterministic per-tier staggered sandstone block partitioning (chunky carved blocks, never stretched grey ribbons!)
  const evalStoneBlock = (
    relU: number,
    tierIdx: number,
  ): { blockId: number; blockHash: number; jointGroove: number; edgeBevel: number } => {
    const stagger = ((tierIdx * 0.6180339887) % 1) * 1.18;
    const slabWidth = 1.12 + 0.16 * Math.sin(tierIdx * 2.13);
    const uShifted = relU + stagger + 12.0;
    const blockIdx = Math.floor(uShifted / slabWidth);
    const localF = uShifted / slabWidth - blockIdx; // 0..1 across individual stone block
    // Distance from nearest vertical mortar joint (0 at joint center, 0.5 at block middle)
    const distEdge = Math.min(localF, 1 - localF);
    // Crisp recessed mortar seam + hand-chiselled slab shoulder bevel
    const jointGroove = Math.pow(1 - sstep(0.0, 0.105, distEdge), 1.9);
    const edgeBevel = 1 - sstep(0.06, 0.24, distEdge);
    const hRaw = Math.sin(blockIdx * 127.1 + tierIdx * 311.7) * 43758.5453123;
    const blockHash = hRaw - Math.floor(hRaw);
    return { blockId: blockIdx + tierIdx * 17, blockHash, jointGroove, edgeBevel };
  };

  const positions: number[] = [];
  const seamBlendPerVert: number[] = [];
  const blockHashPerVert: number[] = [];
  const jointMaskPerVert: number[] = [];
  const mossCrevicePerVert: number[] = [];
  const riserMaskPerVert: number[] = [];
  const indices: number[] = [];

  const sMin = -1.15;
  const sMax = 19.1;
  const uMin = -5.4;
  const uMax = 8.4;

  for (let r = 0; r <= rows; r++) {
    const vf = r / rows;
    const s = sMin + (sMax - sMin) * vf;
    const st = evalStepHeightAndWidth(s);
    const centerU = sandstoneTerraceCenterU(s);

    for (let c = 0; c <= cols; c++) {
      const uf = c / cols;
      const u = uMin + (uMax - uMin) * uf;
      const relU = u - centerU;

      // Per-block staggered step-front jitter (weathered interlocking stone slabs, not a flat plastic ribbon)
      const blkPre = evalStoneBlock(relU, st.tierIdx);
      const wiggleAmp = st.walkable ? 0.42 : 1.0;
      const slabStepOff = (blkPre.blockHash - 0.5) * 0.14 * wiggleAmp;
      const nosingChip =
        (Math.sin(u * 1.15 + st.tierIdx * 1.7) * 0.09 + Math.cos(u * 2.6 - st.tierIdx * 0.9) * 0.045) * wiggleAmp;
      const sWarp = s + (slabStepOff + nosingChip) * (1 - sstep(16.6, 18.6, s));
      const stLocal = evalStepHeightAndWidth(sWarp);
      const blk = evalStoneBlock(relU, stLocal.tierIdx);

      let y = stLocal.h;

      const floorY = -1.65;
      let flankFactor = 1.0;
      let seamToSlate = 0.0;

      if (relU < -stLocal.wL) {
        const distOut = -relU - stLocal.wL;
        const shoulderSlope = 1.0 - sstep(0.0, 2.35, distOut);
        // Sculpted stepped stone retaining buttress along left flank
        const buttressStep = Math.floor(distOut * 1.6) * 0.04 + Math.sin(distOut * 3.1 + s * 0.55) * 0.10;
        flankFactor = clamp01(shoulderSlope + buttressStep * shoulderSlope);
        y = floorY + (y - floorY) * Math.pow(flankFactor, 0.80);
        seamToSlate = Math.max(seamToSlate, sstep(0.55, 2.1, distOut) * (1 - sstep(2.2, 5.5, y)) * 0.52);
      } else if (relU > stLocal.wR) {
        // Right flank sculpted with rocky buttress stepping so no flat pale polygon wedge meets cave-opening
        const distOut = relU - stLocal.wR;
        const rightSlope = 1.0 - sstep(0.0, 2.25, distOut);
        const cragLedge = Math.sin(s * 1.1 + distOut * 2.4) * 0.09 * rightSlope;
        flankFactor = clamp01(rightSlope + cragLedge);
        y = floorY + (y - floorY) * Math.pow(flankFactor, 0.86);
        seamToSlate = Math.max(seamToSlate, sstep(0.10, 1.85, distOut) * 0.84);
      } else {
        // Keep main stair treads warm golden sandstone — only blend to slate right at the outer cave seam!
        const rightShoulderT = sstep(stLocal.wR - 0.85, stLocal.wR + 0.35, relU);
        seamToSlate = Math.max(seamToSlate, rightShoulderT * 0.48);
      }

      // Interlocking stone slab relief:
      // 1) Subtle per-block height offset (±1.2cm on walkable treads so hero climbs effortlessly, ±3.6cm on upper crest)
      // 2) Recessed vertical mortar joints (4-6cm deep on risers, 2cm bevelled groove on treads)
      // 3) Natural weathered tread micro-dishing & stone grain
      const reliefAmp = stLocal.walkable ? 0.42 : 1.0;
      const slabHeightJitter = (blk.blockHash - 0.5) * (stLocal.walkable ? 0.024 : 0.072);
      const mortarRecess = blk.jointGroove * (0.042 + 0.055 * stLocal.riserMask) * (stLocal.walkable ? 0.58 : 1.0);
      const bevelDrop = blk.edgeBevel * 0.014 * reliefAmp;
      const treadMicro =
        (Math.sin(u * 2.1 + s * 1.6) * 0.022 + Math.cos(u * 4.3 - s * 3.1) * 0.014) *
        (1 - stLocal.riserMask * 0.45) *
        sstep(-0.5, 0.5, y) *
        reliefAmp;
      y += (slabHeightJitter + treadMicro - mortarRecess - bevelDrop) * flankFactor;

      seamToSlate = Math.max(seamToSlate, (1 - sstep(-0.35, 0.35, y)) * 0.42);

      // Moss & silt accumulation mask in mortar joints, inner tread corners, and flank crevices
      const mossNoise = 0.5 + 0.5 * Math.sin(u * 1.9 + s * 1.3) * Math.cos(u * 0.85 - s * 2.1);
      const mossCrevice = clamp01(
        (stLocal.treadInnerCrevice * 0.72 + blk.jointGroove * 0.65 + (1 - flankFactor) * 0.45) *
          (0.45 + 0.55 * mossNoise) *
          sstep(-0.2, 0.8, y),
      );

      if (r === 0 || r === rows || c === 0 || c === cols) {
        y = floorY;
      }

      const lx = u;
      const lz = SANDSTONE_TERRACE_SPEC.localZOrigin - s;

      positions.push(lx, y, lz);
      seamBlendPerVert.push(clamp01(seamToSlate));
      blockHashPerVert.push(blk.blockHash);
      jointMaskPerVert.push(clamp01(blk.jointGroove * 0.90 + stLocal.treadInnerCrevice * 0.62));
      mossCrevicePerVert.push(mossCrevice);
      riserMaskPerVert.push(clamp01(stLocal.riserMask));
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

  // Bake Laplacian curvature, crevice AO & smooth welded normals
  const baked = bakeRockCurvatureAttributes(rawGeo, {
    botHex: 0xb6986c,
    topHex: 0xffefc6,
    strataFreq: 3.6,
    strataTiltX: 0.08,
    strataTiltZ: -0.06,
    seed: 73.1,
  });

  // Paint rich REF6 warm-cream sunlit sandstone blocks, darker shaded risers, recessed mortar AO,
  // vibrant mossy crevices, and clean sandstone-to-periwinkle-slate outer seam transition!
  const posAttr = baked.attributes.position;
  const colAttr = baked.attributes.color;
  const rockInfoAttr = baked.attributes.aRockInfo;
  const warmSandstone = new THREE.Color(0xfae5bc);
  const riserShadeCol = new THREE.Color(0xb49472);
  const coolSeamRock = new THREE.Color(0x7c92be);
  const mossTint = new THREE.Color(0x6e9846);
  const tmpC = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const ly = posAttr.getY(i);
    const lz = posAttr.getZ(i);
    const sApprox = 2.65 - lz;
    const centerU = -2.85 + sApprox * 0.42 + Math.sin(sApprox * 0.28) * 0.22;
    const relU = lx - centerU;
    // Only transition to cool slate right where the terrace joins the right cave rock massif
    const rightBlend = sstep(3.6, 5.6, relU) * 0.78;
    const baseBlend = (1 - sstep(-0.35, 0.30, ly)) * 0.34;
    const seamT = clamp01(Math.max(rightBlend, baseBlend, seamBlendPerVert[i] ?? 0));
    const bHash = blockHashPerVert[i] ?? 0.5;
    const jMask = jointMaskPerVert[i] ?? 0;
    const mMask = mossCrevicePerVert[i] ?? 0;
    const rMask = riserMaskPerVert[i] ?? 0;

    // Distinct per-slab ochre/cream mineral variation (±11%) + crisp sunlit tread vs shaded riser contrast!
    const slabShift = (bHash - 0.5) * 0.22;
    tmpC.setRGB(colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i));
    tmpC.multiply(warmSandstone);
    tmpC.r = clamp01(tmpC.r * (1 + slabShift * 0.75));
    tmpC.g = clamp01(tmpC.g * (1 + slabShift * 0.38));
    tmpC.b = clamp01(tmpC.b * (1 - slabShift * 0.52));
    tmpC.lerp(riserShadeCol, rMask * 0.42);
    tmpC.multiplyScalar(1 - jMask * 0.38);
    tmpC.lerp(mossTint, mMask * 0.44 * (1 - seamT * 0.55));
    tmpC.lerp(coolSeamRock, seamT);
    colAttr.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);

    if (rockInfoAttr) {
      // Deepen crevice AO inside stone mortar joints & riser corners so sandstone shader shades real masonry depth
      const origAo = rockInfoAttr.getY(i);
      rockInfoAttr.setY(i, clamp01(origAo * (1 - jMask * 0.52 - rMask * 0.14)));
    }
  }
  colAttr.needsUpdate = true;
  if (rockInfoAttr) rockInfoAttr.needsUpdate = true;

  baked.userData.masonryBlocks = {
    interlockingSlabs: true,
    slabsPerStep: '3-5',
    hasMortarJoints: true,
    hasMossCrevices: true,
    grid: [cols, rows],
  };

  return baked;
}

// ── 360° MULTI-LAYER EXPANDED DISTANT UNDERWATER HORIZON & PROXIMITY-LOD SILHOUETTES ──

/**
 * Build a 3D inward-facing sculpted geological reef ridge arc wrapping around center `(centerX, centerZ)`
 * from `startAngle` to `endAngle` (angle 0 = +Z South, +PI/2 = +X East, ±PI = -Z North, -PI/2 = -X West).
 * Uses stepped rock strata rows so every compass direction reads as sculpted layered seabed mountains.
 */
function buildRadialSculptedRidgeArc(opts: {
  centerX: number;
  centerZ: number;
  startAngle: number;
  endAngle: number;
  segments: number;
  baseRadius: number;
  radiusWaveAmp: number;
  minHeight: number;
  maxHeight: number;
  frontSpread: number;
  backSpread: number;
  baseY: number;
  seed: number;
  dipNorthWindow?: boolean;
}): THREE.BufferGeometry {
  const cols = opts.segments + 1;
  // 10-row stepped geological sea-cliff profile (talus -> terrace ledges -> vertical buttress scarps -> craggy crest -> back-toe)
  const rowProfiles: ReadonlyArray<{ hFrac: number; rFrac: number; ribWeight: number; ledgeJitter: number }> = [
    { hFrac: 0.0, rFrac: 1.0, ribWeight: 0.42, ledgeJitter: 0.0 },
    { hFrac: 0.15, rFrac: 0.85, ribWeight: 0.72, ledgeJitter: 0.035 },
    { hFrac: 0.23, rFrac: 0.68, ribWeight: 0.90, ledgeJitter: 0.045 },
    { hFrac: 0.43, rFrac: 0.60, ribWeight: 1.0, ledgeJitter: 0.042 },
    { hFrac: 0.51, rFrac: 0.43, ribWeight: 0.92, ledgeJitter: 0.05 },
    { hFrac: 0.69, rFrac: 0.35, ribWeight: 0.96, ledgeJitter: 0.042 },
    { hFrac: 0.78, rFrac: 0.21, ribWeight: 0.78, ledgeJitter: 0.04 },
    { hFrac: 0.90, rFrac: 0.10, ribWeight: 0.56, ledgeJitter: 0.03 },
    { hFrac: 1.0, rFrac: 0.0, ribWeight: 0.30, ledgeJitter: 0.05 },
    { hFrac: 0.0, rFrac: -1.0, ribWeight: 0.0, ledgeJitter: 0.0 },
  ];
  const rows = rowProfiles.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    const prof = rowProfiles[r];
    for (let c = 0; c < cols; c++) {
      const frac = c / opts.segments;
      const ang = opts.startAngle + (opts.endAngle - opts.startAngle) * frac;
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);

      // Organic asymmetrical terraced underwater seamount silhouette
      // Broad massif shoulders + eroded sea-cliff mesas + varied rocky crag summits (no uniform V-sawtooth!)
      const warpA = ang + Math.sin(ang * 3.0 + opts.seed * 0.5) * 0.14;
      const massifA = Math.sin(warpA * 4.0 + opts.seed) * 0.28 + Math.cos(warpA * 7.0 - opts.seed * 0.7) * 0.19;
      const shoulderB = Math.sin(warpA * 12.0 + opts.seed * 1.3) * 0.12 + Math.cos(warpA * 19.0 - opts.seed * 1.1) * 0.075;
      const cragMicro =
        Math.sin(warpA * 31.0 + opts.seed * 1.9) * 0.048 +
        Math.cos(warpA * 47.0 - opts.seed * 2.3) * 0.028;
      // Soft geological mesa terracing on mid-upper elevations (quantizes slightly into flat-ish reef benches & ledges)
      const rawH = clamp01(0.50 + massifA + shoulderB + cragMicro);
      const terraceWave = Math.sin(rawH * Math.PI * 5.0) * 0.028;
      let hNorm = clamp01(rawH + terraceWave);

      // Smoothly taper ends if arc is not a full 360° loop
      const fullLoop = Math.abs(opts.endAngle - opts.startAngle) >= Math.PI * 1.99;
      if (!fullLoop) {
        const edgeFade = sstep(0.0, 0.08, frac) * (1 - sstep(0.92, 1.0, frac));
        hNorm *= 0.25 + 0.75 * edgeFade;
      }

      // Optional dip behind the northern REF1 arch window so northern REF5/REF6 framing stays 100% pure
      if (opts.dipNorthWindow) {
        const northAlign = Math.max(0, -cosA);
        const northMask = sstep(0.74, 0.94, northAlign);
        hNorm *= 1.0 - northMask * 0.78;
      }

      const crestY = opts.minHeight + (opts.maxHeight - opts.minHeight) * hNorm;
      const rad =
        opts.baseRadius +
        (Math.sin(ang * 4.0 + opts.seed * 0.6) * 0.6 + Math.cos(ang * 7.0 - opts.seed) * 0.4) *
          opts.radiusWaveAmp;

      // Vertical buttress ribs & sea-erosion fault gullies carving 3D depth across the entire cliff face
      const faultGully = (1.0 - Math.abs(Math.sin(ang * 14.0 + opts.seed * 1.1))) * 2.2 - 1.1;
      const ribWave =
        Math.sin(ang * 23.0 - opts.seed * 0.8 + r * 0.14) * 1.15 +
        Math.cos(ang * 37.0 + opts.seed * 1.7) * 0.55;
      const strataDisp = faultGully + ribWave;

      let localR = rad;
      let y = crestY;
      if (r === rows - 1) {
        localR = rad + opts.backSpread;
        y = opts.baseY;
      } else {
        const spanH = crestY - opts.baseY;
        const ledgeShift = (Math.sin(ang * 17.0 + opts.seed + r * 0.9) * 0.6 + faultGully * 0.28) * prof.ledgeJitter * spanH;
        localR = rad - opts.frontSpread * prof.rFrac - strataDisp * prof.ribWeight;
        y = opts.baseY + spanH * prof.hFrac + ledgeShift;
      }

      const wx = opts.centerX + sinA * localR;
      const wz = opts.centerZ + cosA * localR;
      positions.push(wx, y, wz);
      uvs.push(frac * 16.0, r / (rows - 1));
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      // Inward & upward facing winding!
      indices.push(a, d, e, a, e, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a stylized 3D branching coral tree silhouette with rounded coral tips (~140 tris). */
function buildBranchingCoralSilhouetteGeo(scale = 1.0, seed = 0): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.36 * scale, 0.64 * scale, 2.2 * scale, 6, 1);
  trunk.translate(0, 1.05 * scale, 0);
  parts.push(trunk);

  const branchSpecs: Array<[number, number, number, number, number, number]> = [
    [0.0, 1.9, 0.0, 0.42, 0.25, 2.3],
    [-0.28, 1.7, 0.16, -0.56, -0.32, 2.1],
    [0.30, 1.8, -0.18, 0.50, -0.38, 2.2],
    [-0.14, 2.1, -0.22, -0.32, 0.50, 1.95],
    [0.20, 2.1, 0.24, 0.34, 0.44, 1.85],
  ];
  for (let i = 0; i < branchSpecs.length; i++) {
    const [ox, oy, oz, rz, rx, len] = branchSpecs[i];
    const rza = rz + Math.sin(seed + i * 1.7) * 0.12;
    const rxa = rx + Math.cos(seed - i * 1.3) * 0.12;
    const b = new THREE.CylinderGeometry(0.24 * scale, 0.34 * scale, len * scale, 6, 1);
    b.translate(0, len * 0.5 * scale, 0);
    b.rotateZ(rza);
    b.rotateX(rxa);
    b.translate(ox * scale, oy * scale, oz * scale);
    parts.push(b);

    // Rounded coral bulb tip (eliminates sharp clipped cylinder tops!)
    const tip = new THREE.IcosahedronGeometry(0.30 * scale, 1);
    const tipVec = new THREE.Vector3(0, len * scale, 0);
    tipVec.applyEuler(new THREE.Euler(rxa, 0, rza));
    tip.translate(ox * scale + tipVec.x, oy * scale + tipVec.y, oz * scale + tipVec.z);
    parts.push(tip);
  }
  const merged = safeMerge(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** Build a stylized 3D sweeping underwater kelp forest cluster silhouette with organic curving fronds (~70 tris). */
function buildKelpForestSilhouetteGeo(scale = 1.0, seed = 0): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bladeCount = 6;
  for (let i = 0; i < bladeCount; i++) {
    const a = (i / bladeCount) * Math.PI * 2 + seed;
    const dist = (0.42 + (i % 3) * 0.45) * scale;
    const h = (2.8 + (i % 3) * 0.9) * scale;
    const w = (0.72 + (i % 2) * 0.24) * scale;
    const blade = new THREE.PlaneGeometry(w, h, 1, 5);
    const pos = blade.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const ly = pos.getY(k) + h * 0.5;
      const t = clamp01(ly / h);
      // Leaf-shaped broad middle, gentle arched droop & softly tapered rounded tip (zero needle spikes!)
      const widthEnv = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.96) * 0.85 + (1 - t) * 0.25;
      const archX = Math.sin(t * 2.2 + i * 1.1 + seed) * 0.55 * scale * t + t * t * 0.55 * scale;
      const archZ = Math.cos(t * 1.8 - i * 0.9) * 0.28 * scale * t;
      pos.setXYZ(k, pos.getX(k) * widthEnv + archX, ly * (1.0 - t * t * 0.12), pos.getZ(k) + archZ);
    }
    blade.rotateY(a);
    blade.translate(Math.cos(a) * dist, 0, Math.sin(a) * dist);
    blade.computeVertexNormals();
    parts.push(blade);
  }
  const merged = safeMerge(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** Build a sculpted stratified rock mound / pinnacle silhouette (zero primitive cones!). */
function buildSculptedSpireSilhouetteGeo(rx: number, ry: number, rz: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i);
    let vy = pos.getY(i);
    let vz = pos.getZ(i);
    const h01 = clamp01(vy * 0.5 + 0.5);
    // Broad grounded base tapering organically to weathered terraced rock crest
    const taper = 1.18 - h01 * 0.58 + Math.sin(h01 * Math.PI * 3.0 + seed) * 0.08;
    const crag =
      1.0 +
      0.16 * Math.sin(vx * 3.2 + vz * 2.7 + seed) +
      0.10 * Math.cos(vy * 4.5 - vx * 2.1 + seed * 1.4);
    vx *= rx * taper * crag;
    vz *= rz * taper * crag;
    vy = Math.max(-0.25, (vy * 0.5 + 0.45) * ry * (0.94 + 0.08 * Math.sin(vx * 1.4 + seed)));
    pos.setXYZ(i, vx, vy, vz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build lightweight 3D sculpted far-silhouette proxy geometry for each of the 6 explorable
 * Proximity-LOD landmark archetypes (used when player is far; switches to real GLB/detailed
 * multi-part geometry when player walks close!).
 */
export function buildLandmarkSilhouetteGeometry(kind: ProximityLandmarkKind): THREE.BufferGeometry {
  if (kind === 'reef-arch') {
    const geo = buildSculptedRockArch(
      [
        new THREE.Vector3(-4.2, -0.4, 0),
        new THREE.Vector3(-2.6, 4.4, 0.3),
        new THREE.Vector3(0.0, 6.2, 0.0),
        new THREE.Vector3(2.8, 4.2, -0.2),
        new THREE.Vector3(4.3, -0.4, 0),
      ],
      {
        tubularSegs: 16,
        radialSegs: 7,
        baseRadiusX: 1.12,
        baseRadiusY: 0.96,
        midThinning: 0.28,
        cragSeed: 2.2,
      },
    );
    return paintVerticalGradient(geo, 0x546882, 0x8aa2bc, -0.5, 6.5);
  }

  if (kind === 'coral-forest') {
    const parts = [
      buildBranchingCoralSilhouetteGeo(1.05, 0.4),
      buildBranchingCoralSilhouetteGeo(0.76, 2.1).translate(-1.8, -0.1, 0.9),
      buildBranchingCoralSilhouetteGeo(0.82, 4.2).translate(1.7, -0.1, -0.8),
    ];
    const merged = paintVerticalGradient(safeMerge(parts, false), 0x566c86, 0x8ea6be, 0, 5.2);
    for (const p of parts) p.dispose();
    return merged;
  }

  if (kind === 'kelp-forest') {
    const parts = [
      buildKelpForestSilhouetteGeo(1.15, 0.6),
      buildKelpForestSilhouetteGeo(0.90, 2.7).translate(-1.7, 0, 1.0),
      buildKelpForestSilhouetteGeo(0.95, 4.8).translate(1.6, 0, -0.9),
    ];
    const merged = paintVerticalGradient(safeMerge(parts, false), 0x506e7e, 0x82a8b2, 0, 5.0);
    for (const p of parts) p.dispose();
    return merged;
  }

  if (kind === 'ruin-gate') {
    // Sculpted weathered underwater stone portal arch (replaces boxy T-bar!)
    const arch = buildSculptedRockArch(
      [
        new THREE.Vector3(-2.6, -0.3, 0),
        new THREE.Vector3(-2.2, 3.6, 0.1),
        new THREE.Vector3(0.0, 5.2, 0.0),
        new THREE.Vector3(2.2, 3.6, -0.1),
        new THREE.Vector3(2.6, -0.3, 0),
      ],
      {
        tubularSegs: 14,
        radialSegs: 6,
        baseRadiusX: 0.92,
        baseRadiusY: 0.85,
        midThinning: 0.12,
        cragSeed: 5.1,
      },
    );
    const baseL = buildSculptedSpireSilhouetteGeo(1.3, 1.9, 1.2, 1.2).translate(-2.5, 0, 0);
    const baseR = buildSculptedSpireSilhouetteGeo(1.25, 1.8, 1.2, 3.4).translate(2.5, 0, 0);
    const merged = paintVerticalGradient(safeMerge([arch, baseL, baseR], false), 0x566a82, 0x8ea6be, -0.3, 5.6);
    arch.dispose();
    baseL.dispose();
    baseR.dispose();
    return merged;
  }

  if (kind === 'crystal-reef') {
    // Sculpted reef rock plinth crowned with stubby beveled seabed crystals (zero needle cones!)
    const parts: THREE.BufferGeometry[] = [
      buildSculptedSpireSilhouetteGeo(2.4, 2.8, 2.1, 2.7),
      buildSculptedSpireSilhouetteGeo(1.6, 2.1, 1.5, 5.2).translate(-1.6, -0.1, 0.7),
      buildSculptedSpireSilhouetteGeo(1.5, 1.9, 1.4, 7.1).translate(1.5, -0.1, -0.6),
    ];
    const shardSpecs: Array<[number, number, number, number, number, number]> = [
      [0.1, 2.2, 0.0, 0.45, 2.1, 0.12],
      [-0.7, 1.7, 0.5, 0.36, 1.6, -0.30],
      [0.8, 1.6, -0.4, 0.38, 1.7, 0.28],
    ];
    for (const [x, y, z, r, h, tilt] of shardSpecs) {
      const c = new THREE.CylinderGeometry(r * 0.28, r, h, 5, 1);
      c.translate(0, h * 0.45, 0);
      c.rotateZ(tilt);
      c.translate(x, y, z);
      parts.push(c);
    }
    const merged = paintVerticalGradient(safeMerge(parts, false), 0x526c84, 0x90b4c4, 0, 4.6);
    for (const p of parts) p.dispose();
    return merged;
  }

  // rock-spire -> organic multi-tier sculpted seabed massif
  const spireA = buildSculptedSpireSilhouetteGeo(2.5, 5.4, 2.2, 1.9);
  const spireB = buildSculptedSpireSilhouetteGeo(1.8, 3.6, 1.7, 4.6).translate(1.9, -0.15, 0.6);
  const spireC = buildSculptedSpireSilhouetteGeo(1.5, 2.8, 1.5, 7.3).translate(-1.7, -0.15, -0.5);
  const merged = paintVerticalGradient(safeMerge([spireA, spireB, spireC], false), 0x546882, 0x8aa0ba, 0, 5.6);
  spireA.dispose();
  spireB.dispose();
  spireC.dispose();
  return merged;
}

export interface ExpandedHorizonResult {
  group: THREE.Group;
  layerCount: number;
  ringNames: string[];
  archCount: number;
  silhouetteFeatureCount: number;
}

/**
 * Full 360° 4-layer sculpted underwater distant horizon surrounding the expanded 240x240m world:
 * - Ring 1 (Near-Outer, r ~ 58..68m): Sculpted stratified reef ridges wrapping East, South, West
 * - Ring 2 (Mid-Far, r ~ 78..98m): Sculpted ridges + 7 monumental 3D rock arches + coral-forest & kelp-forest silhouettes
 * - Ring 3 (Far, r ~ 116..144m): Complete 360° misty cyan sea-mountain peaks & distant coral spires
 * - Ring 4 (Abyssal, r ~ 158..192m): Complete 360° deep pelagic misty horizon silhouettes
 * Preserves the exact REF1 northern `ridge-backdrop` window while eliminating every empty blue horizon in all 8 directions!
 */
export function buildExpanded360Horizon(mats: OceanStarMaterials): ExpandedHorizonResult {
  const group = new THREE.Group();
  group.name = 'ocean-star-360-horizon';
  const centerX = 0.0;
  const centerZ = 6.0;
  const ringNames: string[] = [];
  let archCount = 0;
  let silhouetteFeatureCount = 0;

  // ── Ring 1 (Near-outer, r ~ 58..68m, East -> South -> West arc, tucks smoothly into NW/NE flanks) ──
  {
    const arc = buildRadialSculptedRidgeArc({
      centerX,
      centerZ,
      startAngle: -Math.PI * 0.76,
      endAngle: Math.PI * 0.76,
      segments: 220,
      baseRadius: 60.0,
      radiusWaveAmp: 6.5,
      minHeight: 11.5,
      maxHeight: 22.5,
      frontSpread: 11.0,
      backSpread: 8.5,
      baseY: -2.0,
      seed: 1.7,
    });
    const baked = bakeRockCurvatureAttributes(arc, {
      botHex: 0x48607a,
      topHex: 0x748ea8,
      strataFreq: 0.72,
      seed: 11.7,
    });
    arc.dispose();
    const mesh = new THREE.Mesh(baked, mats.horizonNear);
    mesh.name = 'horizon-ring-1-near';
    group.add(mesh);
    ringNames.push(mesh.name);
  }

  // ── Ring 2 (Mid-far, r ~ 80..96m): Sculpted ridge arc + 8 giant underwater rock arches + coral & kelp silhouettes ──
  {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(
      buildRadialSculptedRidgeArc({
        centerX,
        centerZ,
        startAngle: -Math.PI * 0.84,
        endAngle: Math.PI * 0.84,
        segments: 220,
        baseRadius: 84.0,
        radiusWaveAmp: 8.5,
        minHeight: 15.5,
        maxHeight: 29.0,
        frontSpread: 12.5,
        backSpread: 9.0,
        baseY: -2.5,
        seed: 4.3,
      }),
    );

    // 8 monumental sculpted 3D reef arches spanning across S, SE, E, NE, SW, W, NW mid-far horizons
    const archAngles = [
      -Math.PI * 0.68, // NW
      -Math.PI * 0.48, // W
      -Math.PI * 0.30, // WSW
      -Math.PI * 0.16, // SW
      0.03, // S (directly frames the south vista from phone feedback!)
      Math.PI * 0.24, // SE
      Math.PI * 0.48, // E
      Math.PI * 0.69, // NE
    ];
    for (let i = 0; i < archAngles.length; i++) {
      const ang = archAngles[i];
      const rad = 70.0 + (i % 3) * 5.5;
      const span = 18.0 + (i % 2) * 5.0;
      const peakH = 16.0 + (i % 3) * 3.6;
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      const tanX = cosA;
      const tanZ = -sinA;
      const cx = centerX + sinA * rad;
      const cz = centerZ + cosA * rad;

      const pts = [
        new THREE.Vector3(cx - tanX * span * 0.52, -1.5, cz - tanZ * span * 0.52),
        new THREE.Vector3(cx - tanX * span * 0.30, peakH * 0.72, cz - tanZ * span * 0.30),
        new THREE.Vector3(cx, peakH, cz),
        new THREE.Vector3(cx + tanX * span * 0.30, peakH * 0.76, cz + tanZ * span * 0.30),
        new THREE.Vector3(cx + tanX * span * 0.52, -1.5, cz + tanZ * span * 0.52),
      ];
      parts.push(
        buildSculptedRockArch(pts, {
          tubularSegs: 34,
          radialSegs: 11,
          baseRadiusX: 2.4,
          baseRadiusY: 2.0,
          midThinning: 0.65,
          cragSeed: 1.5 + i * 2.1,
        }),
      );
      archCount++;
    }

    // 20 sculpted 3D distant coral-forest & kelp-forest canopies along the E/S/W/SE/SW/NE/NW mid-far shelves
    const canopyCount = 20;
    for (let i = 0; i < canopyCount; i++) {
      const frac = i / (canopyCount - 1);
      const ang = -Math.PI * 0.66 + frac * Math.PI * 1.32;
      const rad = 63.0 + (i % 3) * 8.0;
      const wx = centerX + Math.sin(ang) * rad;
      const wz = centerZ + Math.cos(ang) * rad;
      const baseH = 4.2 + (i % 4) * 1.8;
      const sc = 1.6 + (i % 3) * 0.45;
      const g =
        i % 2 === 0
          ? buildBranchingCoralSilhouetteGeo(sc, i * 1.7)
          : buildKelpForestSilhouetteGeo(sc * 1.08, i * 2.3);
      g.rotateY(ang + i * 0.7);
      g.translate(wx, baseH, wz);
      parts.push(g);
      silhouetteFeatureCount++;
    }

    const rawMerged = safeMerge(parts, false);
    for (const p of parts) p.dispose();
    const baked = bakeRockCurvatureAttributes(rawMerged, {
      botHex: 0x4c6480,
      topHex: 0x7690aa,
      strataFreq: 0.54,
      seed: 24.3,
    });
    rawMerged.dispose();
    const mesh = new THREE.Mesh(baked, mats.horizonMid);
    mesh.name = 'horizon-ring-2-mid';
    group.add(mesh);
    ringNames.push(mesh.name);
  }

  // ── Ring 3 (Far, r ~ 118..142m, full 360° misty cyan sea-mountain silhouettes + tall distant coral peaks) ──
  {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(
      buildRadialSculptedRidgeArc({
        centerX,
        centerZ,
        startAngle: -Math.PI * 0.86,
        endAngle: Math.PI * 0.86,
        segments: 192,
        baseRadius: 128.0,
        radiusWaveAmp: 12.0,
        minHeight: 22.0,
        maxHeight: 38.0,
        frontSpread: 16.0,
        backSpread: 12.0,
        baseY: -3.5,
        seed: 7.2,
      }),
    );

    // Subtle distant coral-spire silhouettes crowning the far 360° reef peaks (outside REF1 northern window)
    for (let i = 0; i < 12; i++) {
      const ang = -Math.PI * 0.64 + (i / 11) * Math.PI * 1.28;
      const rad = 114.0 + (i % 2) * 9.0;
      const g = buildBranchingCoralSilhouetteGeo(2.35 + (i % 3) * 0.55, i * 3.1);
      g.rotateY(ang);
      g.translate(centerX + Math.sin(ang) * rad, 8.5 + (i % 3) * 2.4, centerZ + Math.cos(ang) * rad);
      parts.push(g);
      silhouetteFeatureCount++;
    }

    const rawMerged = safeMerge(parts, false);
    for (const p of parts) p.dispose();
    const baked = bakeRockCurvatureAttributes(rawMerged, {
      botHex: 0x4e6882,
      topHex: 0x7690aa,
      strataFreq: 0.42,
      seed: 37.2,
    });
    rawMerged.dispose();
    const mesh = new THREE.Mesh(baked, mats.horizonFar);
    mesh.name = 'horizon-ring-3-far';
    group.add(mesh);
    ringNames.push(mesh.name);
  }

  // ── Ring 4 (Abyssal ultra-far horizon, r ~ 162..192m, full 360° pelagic cyan mist peaks) ──
  {
    const arc = buildRadialSculptedRidgeArc({
      centerX,
      centerZ,
      startAngle: -Math.PI * 0.88,
      endAngle: Math.PI * 0.88,
      segments: 148,
      baseRadius: 174.0,
      radiusWaveAmp: 14.0,
      minHeight: 30.0,
      maxHeight: 48.0,
      frontSpread: 20.0,
      backSpread: 14.0,
      baseY: -5.0,
      seed: 11.4,
    });
    const baked = bakeRockCurvatureAttributes(arc, {
      botHex: 0x4e6882,
      topHex: 0x748ea6,
      strataFreq: 0.36,
      seed: 61.4,
    });
    arc.dispose();
    const mesh = new THREE.Mesh(baked, mats.horizonAbyss);
    mesh.name = 'horizon-ring-4-abyss';
    group.add(mesh);
    ringNames.push(mesh.name);
  }

  return {
    group,
    layerCount: ringNames.length,
    ringNames,
    archCount,
    silhouetteFeatureCount,
  };
}
