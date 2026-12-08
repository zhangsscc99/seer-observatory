// Multi-layered distant volumetric 3D underwater mountain terrain (`ridge-backdrop` & `360-horizon`)
// + monolithic seabed-to-water-surface carved sandstone staircase (`sandstone-terrace`, A47).
// ZERO flat cards, ZERO billboards, ZERO knife-edge folded ribbons: every mountain layer is a true 2D
// heightfield volumetric terrain block/ring with broad 3D peaks, spurs, sedimentary strata terraces,
// eroded valleys, concave talus aprons, analytical 2D normals, and solid closed foundation skirts.
import * as THREE from 'three';
import {
  SANDSTONE_TERRACE_SPEC,
  SANDSTONE_TERRACE_TIERS,
  sandstoneTerraceApproxY,
  sandstoneTerraceCenterU,
  sandstoneTerraceHalfWidths,
  worldToTerraceLocal,
  type ProximityLandmarkKind,
} from '../../../game/ocean-star.ts';
import type { OceanStarMaterials } from './materials.ts';
import { bakeRockCurvatureAttributes, paintVerticalGradient, safeMerge } from './props.ts';

export interface DistantBackdropMeta {
  layerCount: number;
  layerNames: string[];
  hasAbyssalBasin: boolean;
  geometryType: 'volumetric-terrain-grid';
  minLayerThicknessM: number;
}

function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uz;
}

function fbmMountain(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * (valueNoise2D(x * freq, z * freq) * 2 - 1);
    norm += amp;
    // Domain rotation eliminates grid-aligned artifacts
    const nx = x * 0.8 - z * 0.6 + 17.3;
    const nz = x * 0.6 + z * 0.8 - 11.9;
    x = nx;
    z = nz;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum / Math.max(1e-5, norm);
}

/**
 * Multi-scale 2D geological ridged-multifractal + sedimentary strata height sampler (returns 0..1).
 * Produces real volumetric underwater sea-mountains with broad shoulders, eroded gullies,
 * secondary spurs, and stepped sedimentary ledges (zero cardboard sawtooth!).
 */
function evalGeologicalMountainField(wx: number, wz: number, scale: number, seed: number): number {
  const sx = wx * scale + seed * 3.1;
  const sz = wz * scale - seed * 2.7;
  // Domain warp creates natural curved geological spurs and eroded amphitheater bowls
  const warpX = fbmMountain(sx * 0.72 + 4.1, sz * 0.72 - 2.3, 2) * 1.15;
  const warpZ = fbmMountain(sx * 0.72 - 5.7, sz * 0.72 + 3.9, 2) * 1.15;
  const qx = sx + warpX;
  const qz = sz + warpZ;

  // Primary broad rounded mountain massifs
  const massif = fbmMountain(qx * 0.65, qz * 0.65, 3) * 0.5 + 0.5;
  // Secondary eroded rocky ridge crests (soft-ridged, never sharp 1D paper fold)
  const r1 = 1.0 - Math.abs(fbmMountain(qx * 1.35 + 2.4, qz * 1.35 - 1.8, 3));
  const ridge = Math.pow(clamp01(r1), 1.45);
  // Tertiary gully & boulder-shoulder relief
  const crag = fbmMountain(qx * 2.9 - 3.2, qz * 2.9 + 4.6, 2) * 0.5 + 0.5;

  const raw = clamp01(massif * 0.52 + ridge * 0.34 + crag * 0.14);
  // Sedimentary rock strata terracing carved physically into the 3D terrain geometry
  const strataBench = Math.sin(raw * Math.PI * 6.0) * 0.024;
  return clamp01(raw + strataBench);
}

/**
 * Close all 4 outer edges of a 2D heightfield terrain grid with solid downward foundation skirts
 * so every terrain mountain chunk is a watertight, thick 3D volume (never a zero-thickness sheet!).
 */
function appendTerrainBlockSkirts(
  positions: number[],
  normals: number[],
  uvs: number[],
  indices: number[],
  cols: number,
  rows: number,
  skirtFloorY: number,
): void {
  const addSkirt = (edgeVerts: number[], flip: boolean) => {
    const baseStart = positions.length / 3;
    for (let k = 0; k < edgeVerts.length; k++) {
      const src = edgeVerts[k];
      positions.push(positions[src * 3], skirtFloorY, positions[src * 3 + 2]);
      normals.push(normals[src * 3], 0, normals[src * 3 + 2]);
      uvs.push(uvs[src * 2], uvs[src * 2 + 1]);
    }
    for (let k = 0; k < edgeVerts.length - 1; k++) {
      const t0 = edgeVerts[k];
      const t1 = edgeVerts[k + 1];
      const b0 = baseStart + k;
      const b1 = baseStart + k + 1;
      if (flip) {
        indices.push(t0, b0, t1, t1, b0, b1);
      } else {
        indices.push(t0, t1, b0, t1, b1, b0);
      }
    }
  };

  const frontEdge: number[] = [];
  for (let c = 0; c < cols; c++) frontEdge.push(c);
  addSkirt(frontEdge, false);

  const backEdge: number[] = [];
  for (let c = 0; c < cols; c++) backEdge.push((rows - 1) * cols + c);
  addSkirt(backEdge, true);

  const leftEdge: number[] = [];
  for (let r = 0; r < rows; r++) leftEdge.push(r * cols);
  addSkirt(leftEdge, true);

  const rightEdge: number[] = [];
  for (let r = 0; r < rows; r++) rightEdge.push(r * cols + (cols - 1));
  addSkirt(rightEdge, false);
}

/**
 * Build a true 3D volumetric 2D heightfield mountain terrain block in local `(x, z)` coordinates
 * with broad peaks, concave talus aprons (front & back), sedimentary strata terraces, eroded gullies,
 * analytical 2D heightfield normals (zero knife-edge white crease!), and watertight foundation skirts.
 */
function buildVolumetricTerrainMountainBlock(opts: {
  xMin: number;
  xMax: number;
  zFront: number;
  zBack: number;
  cols: number;
  rows: number;
  baseY: number;
  skirtFloorY: number;
  worldOffsetX?: number;
  worldOffsetZ?: number;
  evalCrestY: (x: number, uFrac: number) => number;
  noiseScale: number;
  seed: number;
  reliefAmp: number;
  carveStairCorridor?: boolean;
}): THREE.BufferGeometry {
  const cols = opts.cols + 1;
  const rows = opts.rows + 1;
  const wOffX = opts.worldOffsetX ?? 0;
  const wOffZ = opts.worldOffsetZ ?? 0;
  const zSpan = opts.zFront - opts.zBack;

  const evalPointY = (lx: number, lz: number): number => {
    const uFrac = clamp01((lx - opts.xMin) / Math.max(1e-4, opts.xMax - opts.xMin));
    // vFrac: 0 at front seabed toe (zFront), 1 at back seabed toe (zBack)
    const vFrac = clamp01((opts.zFront - lz) / Math.max(1e-4, zSpan));

    // Asymmetrical real mountain cross-section: gentle concave talus apron in front -> broad terraced summit plateau -> solid back slope
    const crestCenter = 0.50 + Math.sin(uFrac * Math.PI * 5.0 + opts.seed) * 0.08;
    let profile: number;
    if (vFrac < crestCenter) {
      const t = vFrac / Math.max(0.05, crestCenter);
      // Concave talus foot transitioning smoothly into stepped upper cliff & rounded crest shoulder
      profile = Math.pow(sstep(0.0, 1.0, t), 0.78);
    } else {
      const t = (1.0 - vFrac) / Math.max(0.05, 1.0 - crestCenter);
      profile = Math.pow(sstep(0.0, 1.0, t), 0.85);
    }

    // Smoothly taper left/right block ends into the seabed so blocks merge seamlessly with adjacent rings
    const endFade = sstep(0.0, 0.07, uFrac) * (1.0 - sstep(0.93, 1.0, uFrac));
    const crestTarget = opts.evalCrestY(lx, uFrac);
    const wx = lx + wOffX;
    const wz = lz + wOffZ;
    const geoField = evalGeologicalMountainField(wx, wz, opts.noiseScale, opts.seed);
    // Secondary forward-branching mountain spurs & talus fans along the slope
    const spurField = evalGeologicalMountainField(wx * 1.45 + 19.0, wz * 1.45 - 13.0, opts.noiseScale * 1.35, opts.seed + 7.3);
    const spanH = Math.max(0.5, crestTarget - opts.baseY);

    // Combine broad mountain mass + 3D spurs + geological strata steps carved into the flank
    const talusMix = profile * (0.76 + 0.38 * geoField) + Math.pow(profile, 0.55) * (1.0 - profile) * spurField * 0.42;
    let y = opts.baseY + spanH * talusMix * (0.35 + 0.65 * endFade) + (geoField - 0.5) * opts.reliefAmp * profile;

    // Physical horizontal strata shelves on the cliff faces
    const strataStep = Math.sin(y * 1.05 + geoField * 2.8) * 0.24 * profile * (1.0 - profile * 0.45);
    y += strataStep;

    // Keep the extended walkable sandstone staircase corridor 100% clear of invading rock!
    if (opts.carveStairCorridor) {
      const tLoc = worldToTerraceLocal(wx, wz);
      if (tLoc.s >= -1.0 && tLoc.s <= SANDSTONE_TERRACE_SPEC.walkableEndS + 1.5) {
        const cu = sandstoneTerraceCenterU(clamp01(tLoc.s / SANDSTONE_TERRACE_SPEC.walkableEndS) * SANDSTONE_TERRACE_SPEC.walkableEndS);
        const hw = sandstoneTerraceHalfWidths(Math.max(0, Math.min(tLoc.s, SANDSTONE_TERRACE_SPEC.walkableEndS)));
        const relU = tLoc.u - cu;
        const clearL = -hw.halfWidthL - 1.8;
        const clearR = hw.halfWidthR + 1.8;
        if (relU > clearL - 3.2 && relU < clearR + 3.2) {
          const insideMask =
            sstep(clearL - 3.2, clearL, relU) *
            (1.0 - sstep(clearR, clearR + 3.2, relU)) *
            (1.0 - sstep(SANDSTONE_TERRACE_SPEC.walkableEndS - 0.4, SANDSTONE_TERRACE_SPEC.walkableEndS + 1.8, tLoc.s));
          const stairY = sandstoneTerraceApproxY(Math.max(0, tLoc.s));
          const safeCap = Math.max(opts.baseY, stairY - 1.35);
          if (y > safeCap) {
            y = y * (1.0 - insideMask) + safeCap * insideMask;
          }
        }
      }
    }

    return y;
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const epsX = Math.max(0.75, (opts.xMax - opts.xMin) / opts.cols);
  const epsZ = Math.max(0.75, zSpan / opts.rows);

  for (let r = 0; r < rows; r++) {
    const vf = r / opts.rows;
    const lz = opts.zFront - vf * zSpan;
    for (let c = 0; c < cols; c++) {
      const uf = c / opts.cols;
      const lx = opts.xMin + uf * (opts.xMax - opts.xMin);
      const ly = evalPointY(lx, lz);
      positions.push(lx, ly, lz);

      // Analytical 2D heightfield normal (smooth geological terrain shading — ZERO razor-edge crease!)
      const hL = evalPointY(lx - epsX, lz);
      const hR = evalPointY(lx + epsX, lz);
      const hD = evalPointY(lx, lz - epsZ);
      const hU = evalPointY(lx, lz + epsZ);
      const nx = (hL - hR) / (2 * epsX);
      const nz = (hD - hU) / (2 * epsZ);
      const nLen = Math.hypot(nx, 1.0, nz) || 1.0;
      normals.push(nx / nLen, 1.0 / nLen, nz / nLen);
      uvs.push(uf * 10.0, vf * 4.0);
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      // Front/upward-facing (+Y) winding (lz decreases as r increases)
      indices.push(a, b, e, a, e, d);
    }
  }

  appendTerrainBlockSkirts(positions, normals, uvs, indices, cols, rows, opts.skirtFloorY);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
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
 * Volumetric multi-ring outer abyssal seabed terrain extending beyond the 240x240m chunked heightfield
 * out to 360m radius (A47: replaces the old zero-thickness 192-tri flat annulus sheet with a real 3D
 * undulating seabed heightfield with trenches, volcanic swells, and thick 10m downward skirts).
 */
function createUnderwaterAbyssalBasin(mats: OceanStarMaterials): THREE.Mesh {
  const angSegs = 96;
  const radSegs = 10;
  const innerRadius = 108.0;
  const outerRadius = 360.0;
  const cols = angSegs + 1;
  const rows = radSegs + 1;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const evalBasinY = (wx: number, wz: number, rf: number): number => {
    const g = evalGeologicalMountainField(wx, wz, 0.014, 19.3);
    const wave = Math.sin(wx * 0.025 + Math.cos(wz * 0.022) * 1.3) * 1.8;
    // Gently rises from -2.2m at inner seam to undulating outer abyssal ridges (+3..+9m) with real 3D relief
    return -2.2 + rf * 5.2 + (g - 0.35) * (4.2 + rf * 6.5) + wave * (0.3 + 0.7 * rf);
  };

  for (let r = 0; r < rows; r++) {
    const rf = r / radSegs;
    const rad = innerRadius + (outerRadius - innerRadius) * rf;
    for (let c = 0; c < cols; c++) {
      const af = c / angSegs;
      const ang = af * Math.PI * 2;
      const sx = Math.sin(ang);
      const cz = -Math.cos(ang);
      const lx = sx * rad;
      const lz = cz * rad + 26.5;
      const ly = evalBasinY(lx, lz - 26.5, rf);
      positions.push(lx, ly, lz);

      const eps = 3.5;
      const hL = evalBasinY(lx - eps, lz - 26.5, rf);
      const hR = evalBasinY(lx + eps, lz - 26.5, rf);
      const hD = evalBasinY(lx, lz - 26.5 - eps, rf);
      const hU = evalBasinY(lx, lz - 26.5 + eps, rf);
      const nx = (hL - hR) / (2 * eps);
      const nz = (hD - hU) / (2 * eps);
      const nLen = Math.hypot(nx, 1, nz) || 1;
      normals.push(nx / nLen, 1 / nLen, nz / nLen);
      uvs.push(af * 24.0, rf * 8.0);
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, b, e, a, e, d);
    }
  }

  // Solid 12m-deep inner & outer vertical foundation skirts so the basin is a thick 3D terrain block (thickness >= 16m!)
  const skirtFloorY = -12.0;
  const innerEdge: number[] = [];
  const outerEdge: number[] = [];
  for (let c = 0; c < cols; c++) {
    innerEdge.push(c);
    outerEdge.push((rows - 1) * cols + c);
  }
  const appendRingSkirt = (edge: number[], flip: boolean) => {
    const start = positions.length / 3;
    for (let k = 0; k < edge.length; k++) {
      const s = edge[k];
      positions.push(positions[s * 3], skirtFloorY, positions[s * 3 + 2]);
      normals.push(normals[s * 3], 0, normals[s * 3 + 2]);
      uvs.push(uvs[s * 2], uvs[s * 2 + 1]);
    }
    for (let k = 0; k < edge.length - 1; k++) {
      const t0 = edge[k];
      const t1 = edge[k + 1];
      const b0 = start + k;
      const b1 = start + k + 1;
      if (flip) indices.push(t0, b0, t1, t1, b0, b1);
      else indices.push(t0, t1, b0, t1, b1, b0);
    }
  };
  appendRingSkirt(innerEdge, true);
  appendRingSkirt(outerEdge, false);

  const rawGeo = new THREE.BufferGeometry();
  rawGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  rawGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  rawGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  rawGeo.setIndex(indices);
  const baked = bakeRockCurvatureAttributes(rawGeo, {
    botHex: 0x3b5876,
    topHex: 0x62809c,
    strataFreq: 0.34,
    seed: 83.2,
  });
  rawGeo.dispose();

  const basin = new THREE.Mesh(baked, mats.horizonAbyss);
  basin.name = 'ridge-abyssal-basin';
  basin.renderOrder = 0;
  basin.userData.volumetricTerrain = true;
  return basin;
}

/**
 * 8. `ridge-backdrop` (A47 Real Volumetric Terrain Mountains — ZERO flat cards / ZERO paper ribbons!)
 * 4-layer staggered real 2D heightfield volumetric mountain massifs + sculpted 3D rock arch + volumetric seabed terrain,
 * preserving REF1/REF5/REF6 framing & open northern Snell water window while giving every mountain true 3D volume,
 * broad terraced peaks, spurs, concave talus slopes, and sedimentary strata.
 */
export function buildRidgeBackdrop(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const layerNames: string[] = [];
  let minThickness = Infinity;
  const recordThickness = (mesh: THREE.Mesh) => {
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox!;
    const dims = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z].sort((a, b) => a - b);
    minThickness = Math.min(minThickness, dims[0]);
    mesh.userData.volumetricTerrain = true;
  };

  // Anchor `ridge-backdrop` sits at world (0, -0.6, -26.5)
  const anchorWorldZ = -26.5;

  // ── Layer 1 (Near-outer, world z ~ -18..-44, 26m deep volumetric terrain massifs flanking the central canyon pass) ──
  {
    const nearParts: THREE.BufferGeometry[] = [];
    // West flanking volumetric mountain massif (x: -56..-3, z_local: +8..-18 -> 26m depth!)
    nearParts.push(
      buildVolumetricTerrainMountainBlock({
        xMin: -56,
        xMax: -3,
        zFront: 8.5,
        zBack: -17.5,
        cols: 42,
        rows: 16,
        baseY: -2.2,
        skirtFloorY: -5.5,
        worldOffsetZ: anchorWorldZ,
        noiseScale: 0.058,
        seed: 1.4,
        reliefAmp: 2.8,
        evalCrestY: (x) => {
          const leftMass = sstep(-2.0, -18.0, x);
          const peakWave = 1.0 + 0.16 * Math.sin(x * 0.16 + 0.9) + 0.10 * Math.cos(x * 0.31 - 0.5);
          return 5.4 + leftMass * 13.6 * peakWave;
        },
      }),
    );
    // East flanking volumetric mountain massif cradling the extended sandstone staircase (x: -2..+56, z_local: +8..-20 -> 28m depth!)
    nearParts.push(
      buildVolumetricTerrainMountainBlock({
        xMin: -2,
        xMax: 56,
        zFront: 8.0,
        zBack: -20.0,
        cols: 44,
        rows: 18,
        baseY: -2.2,
        skirtFloorY: -5.5,
        worldOffsetZ: anchorWorldZ,
        noiseScale: 0.056,
        seed: 3.9,
        reliefAmp: 2.8,
        carveStairCorridor: true,
        evalCrestY: (x) => {
          const rightMass = sstep(-1.0, 18.0, x);
          const peakWave = 1.0 + 0.15 * Math.sin(x * 0.15 - 0.6) + 0.10 * Math.cos(x * 0.29 + 1.1);
          return 5.6 + rightMass * 13.4 * peakWave;
        },
      }),
    );

    const nearRaw = safeMerge(nearParts, true);
    for (const g of nearParts) g.dispose();
    const nearMerged = bakeRockCurvatureAttributes(nearRaw, {
      botHex: 0x5c7698,
      topHex: 0x8eaac8,
      strataFreq: 0.82,
      seed: 12.4,
    });
    nearRaw.dispose();
    const nearMesh = new THREE.Mesh(nearMerged, mats.ridgeNear);
    nearMesh.name = 'ridge-layer-1-near';
    nearMesh.castShadow = true;
    nearMesh.receiveShadow = true;
    recordThickness(nearMesh);
    group.add(nearMesh);
    layerNames.push(nearMesh.name);
  }

  // ── Layer 2 (Mid-far, world z ~ -28..-66, 38m deep volumetric mountain range + iconic sculpted 3D reef arch) ──
  {
    const midParts: THREE.BufferGeometry[] = [];

    // Grounded sculpted 3D stone reef arch (closed faceted rock volume — iconic REF1/REF5/REF6 centerpiece!)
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

    // Sweeping sculpted rocky ridge horn rising behind the arch toward upper-right (REF5/REF6)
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

    // True 2D volumetric mid-far mountain terrain massif spanning 36m in depth behind the arch
    midParts.push(
      buildVolumetricTerrainMountainBlock({
        xMin: -72,
        xMax: 72,
        zFront: -3.5,
        zBack: -39.5,
        cols: 60,
        rows: 16,
        baseY: -2.8,
        skirtFloorY: -6.5,
        worldOffsetZ: anchorWorldZ,
        noiseScale: 0.044,
        seed: 2.8,
        reliefAmp: 3.2,
        carveStairCorridor: true,
        evalCrestY: (x) => {
          // Layered canyon dip behind center arch keeping REF1 top 18% Snell window open while framing golden god-rays
          const valleyDip = 1.0 - sstep(4.0, 18.0, Math.abs(x));
          const broadPeaks = 17.8 + 2.8 * Math.sin(x * 0.095 + 1.1) + 1.8 * Math.cos(x * 0.19 - 0.7);
          return broadPeaks * (1.0 - valleyDip * 0.34);
        },
      }),
    );

    const midRaw = safeMerge(midParts, true);
    for (const g of midParts) g.dispose();
    const midMerged = bakeRockCurvatureAttributes(midRaw, {
      botHex: 0x627c9c,
      topHex: 0x90acc8,
      strataFreq: 0.64,
      seed: 27.8,
    });
    midRaw.dispose();
    const midMesh = new THREE.Mesh(midMerged, mats.ridgeMid);
    midMesh.name = 'ridge-layer-2-mid';
    midMesh.castShadow = true;
    midMesh.receiveShadow = true;
    recordThickness(midMesh);
    group.add(midMesh);
    layerNames.push(midMesh.name);
  }

  // ── Layer 3 (Far, world z ~ -46..-94, 48m deep volumetric cerulean mountain terrain range) ──
  {
    const farBlock = buildVolumetricTerrainMountainBlock({
      xMin: -102,
      xMax: 102,
      zFront: -20.0,
      zBack: -68.0,
      cols: 58,
      rows: 14,
      baseY: -3.5,
      skirtFloorY: -7.5,
      worldOffsetZ: anchorWorldZ,
      noiseScale: 0.032,
      seed: 6.4,
      reliefAmp: 3.6,
      evalCrestY: (x) => {
        const valleyDip = 1.0 - sstep(6.0, 22.0, Math.abs(x));
        const multiPeak = 20.6 + 3.4 * Math.sin(x * 0.068 - 0.8) + 2.2 * Math.cos(x * 0.145 + 1.4);
        return multiPeak * (1.0 - valleyDip * 0.20);
      },
    });
    const farMerged = bakeRockCurvatureAttributes(farBlock, {
      botHex: 0x607a98,
      topHex: 0x8ca8c2,
      strataFreq: 0.54,
      seed: 41.2,
    });
    farBlock.dispose();
    const farMesh = new THREE.Mesh(farMerged, mats.ridgeFar);
    farMesh.name = 'ridge-layer-3-far';
    recordThickness(farMesh);
    group.add(farMesh);
    layerNames.push(farMesh.name);
  }

  // ── Layer 4 (Ultra-far abyssal seamount range, world z ~ -80..-144, 64m deep volumetric terrain range) ──
  {
    const abyssBlock = buildVolumetricTerrainMountainBlock({
      xMin: -148,
      xMax: 148,
      zFront: -54.0,
      zBack: -118.0,
      cols: 54,
      rows: 12,
      baseY: -4.8,
      skirtFloorY: -9.5,
      worldOffsetZ: anchorWorldZ,
      noiseScale: 0.022,
      seed: 9.7,
      reliefAmp: 4.2,
      evalCrestY: (x) => {
        const valleyDip = 1.0 - sstep(14.0, 38.0, Math.abs(x));
        const rangeH = 23.6 + 4.0 * Math.sin(x * 0.048 + 0.5) + 2.6 * Math.cos(x * 0.105 - 1.1);
        return rangeH * (1.0 - valleyDip * 0.25);
      },
    });
    const abyssMerged = bakeRockCurvatureAttributes(abyssBlock, {
      botHex: 0x506a88,
      topHex: 0x7690aa,
      strataFreq: 0.42,
      seed: 53.7,
    });
    abyssBlock.dispose();
    const abyssMesh = new THREE.Mesh(abyssMerged, mats.ridgeAbyss);
    abyssMesh.name = 'ridge-layer-4-abyss';
    recordThickness(abyssMesh);
    group.add(abyssMesh);
    layerNames.push(abyssMesh.name);
  }

  // Volumetric undulating outer seabed terrain ring (replaces flat annulus sheet!)
  const basin = createUnderwaterAbyssalBasin(mats);
  recordThickness(basin);
  group.add(basin);

  group.userData.distantBackdrop = {
    layerCount: layerNames.length,
    layerNames,
    hasAbyssalBasin: true,
    geometryType: 'volumetric-terrain-grid',
    minLayerThicknessM: Number(minThickness.toFixed(2)),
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
 * Monolithic, watertight carved sandstone staircase massif climbing continuously from the seabed
 * all the way to the water-surface summit platform at y = 15.48m (waterSurfaceY - 1.02m, A47).
 * - Parameterized directly along `relU = u - centerU(s)` so high-density stone masonry blocks stay
 *   razor-sharp along the entire 36m flight (47 walkable tiers, rise <= 0.33m, ZERO gaps, ZERO floating slabs!)
 * - Solid carved sandstone edge-guard parapets & spaced stone bollards along both flanks (边缘防护)
 * - Summit water-entry overlook platform (入水口观景台) with open Snell window vista
 * - Massive flaring stepped rock mountain buttresses descending below the seabed (y = -2.4m),
 *   fusing monolithically into the surrounding NE mountain terrain!
 */
export function buildMonolithicSandstoneTerraceGeometry(): THREE.BufferGeometry {
  const cols = 96;
  const rows = 264;
  const tiers = SANDSTONE_TERRACE_TIERS;
  const lastTier = tiers[tiers.length - 1];
  const backDropStartS = lastTier.sEnd; // 34.8
  const backDropEndS = backDropStartS + 2.2; // 37.0

  const evalStepHeightAndWidth = (s: number): {
    h: number;
    wL: number;
    wR: number;
    riserMask: number;
    treadInnerCrevice: number;
    tierIdx: number;
    walkable: boolean;
  } => {
    const baseY = -1.6;
    if (s <= -0.95) {
      return { h: baseY, wL: 2.65, wR: 3.65, riserMask: 0, treadInnerCrevice: 0, tierIdx: 0, walkable: true };
    }

    let h = baseY;
    let wL = tiers[0].halfWidthL;
    let wR = tiers[0].halfWidthR;
    let riserMask = 0;
    let treadInnerCrevice = 0;
    let tierIdx = 0;
    let walkable = tiers[0].walkable;

    const toeBlend = sstep(-0.9, 0.1, s);
    h = baseY + (tiers[0].topY - baseY) * toeBlend;
    riserMask = Math.max(riserMask, 4 * toeBlend * (1 - toeBlend));

    for (let i = 1; i < tiers.length; i++) {
      const prev = tiers[i - 1];
      const cur = tiers[i];
      const bevel = cur.walkable ? 0.08 : 0.14;
      const t = sstep(cur.sStart - bevel, cur.sStart + bevel, s);
      h += (cur.topY - prev.topY) * t;
      wL += (cur.halfWidthL - prev.halfWidthL) * t;
      wR += (cur.halfWidthR - prev.halfWidthR) * t;
      riserMask = Math.max(riserMask, 4 * t * (1 - t));
      const dFoot = Math.abs(s - (cur.sStart - bevel * 1.15));
      treadInnerCrevice = Math.max(treadInnerCrevice, Math.max(0, 1 - dFoot / 0.22));
      if (t > 0.5) {
        tierIdx = i;
        walkable = cur.walkable;
      }
    }

    if (s > backDropStartS) {
      const backT = sstep(backDropStartS, backDropEndS, s);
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
    const uShifted = relU + stagger + 16.0;
    const blockIdx = Math.floor(uShifted / slabWidth);
    const localF = uShifted / slabWidth - blockIdx;
    const distEdge = Math.min(localF, 1 - localF);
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

  const sMin = -1.2;
  const sMax = backDropEndS + 0.2;
  // Parameterize cleanly in relU around the winding staircase centerline so high masonry detail holds to y = 15.48m!
  const relUMin = -6.8;
  const relUMax = 8.6;

  for (let r = 0; r <= rows; r++) {
    const vf = r / rows;
    const s = sMin + (sMax - sMin) * vf;
    const st = evalStepHeightAndWidth(s);
    const centerU = sandstoneTerraceCenterU(clamp01(Math.max(0, s) / backDropEndS) * backDropEndS);

    for (let c = 0; c <= cols; c++) {
      const uf = c / cols;
      const relU = relUMin + (relUMax - relUMin) * uf;
      const u = centerU + relU;

      // Per-block staggered step-front jitter (weathered interlocking stone slabs, not flat plastic)
      const blkPre = evalStoneBlock(relU, st.tierIdx);
      const wiggleAmp = st.walkable ? 0.36 : 0.85;
      const slabStepOff = (blkPre.blockHash - 0.5) * 0.12 * wiggleAmp;
      const nosingChip =
        (Math.sin(relU * 1.15 + st.tierIdx * 1.7) * 0.075 + Math.cos(relU * 2.6 - st.tierIdx * 0.9) * 0.04) *
        wiggleAmp;
      const sWarp = s + (slabStepOff + nosingChip) * (1 - sstep(backDropStartS - 0.6, backDropEndS - 0.2, s));
      const stLocal = evalStepHeightAndWidth(sWarp);
      const blk = evalStoneBlock(relU, stLocal.tierIdx);

      let y = stLocal.h;
      const floorY = -2.4;
      let flankFactor = 1.0;
      let seamToSlate = 0.0;

      // Carved stone edge-guard parapet walls (边缘防护) along upper staircase flanks & summit platform perimeter
      const guardActiveL = sstep(3.4, 5.2, s) * (1 - sstep(SANDSTONE_TERRACE_SPEC.walkableEndS + 0.4, backDropStartS, s));
      const guardActiveR = sstep(5.4, 7.6, s) * (1 - sstep(SANDSTONE_TERRACE_SPEC.walkableEndS + 0.4, backDropStartS, s));
      const postPulse = Math.pow(0.5 + 0.5 * Math.cos(s * 2.55), 4.0); // periodic carved stone bollards every ~2.46m

      // Summit back parapet notch (入水口观水开口: low waist-high lip opening straight to the Snell water surface!)
      if (s > SANDSTONE_TERRACE_SPEC.walkableEndS - 0.1 && s < backDropStartS + 0.1 && relU > -1.35 && relU < 1.55) {
        const notchMask = sstep(-1.35, -0.85, relU) * (1 - sstep(1.05, 1.55, relU)) * (1 - sstep(backDropStartS - 0.6, backDropStartS + 0.1, s));
        y = y * (1 - notchMask) + (SANDSTONE_TERRACE_SPEC.summitTopY + 0.22) * notchMask;
      }

      if (relU < -stLocal.wL) {
        const distOut = -relU - stLocal.wL;
        // 0..0.82m outside left tread edge: solid carved stone edge-guard parapet rising +0.58m..+0.78m!
        const parapetBand = sstep(0.02, 0.16, distOut) * (1 - sstep(0.68, 0.92, distOut)) * guardActiveL;
        const parapetLift = (0.58 + 0.20 * postPulse) * parapetBand;
        if (distOut > 0.72 || guardActiveL < 0.05) {
          const effDist = Math.max(0, distOut - 0.68 * guardActiveL);
          // Broad flaring mountain rock buttress descending solidly below seabed (wider at high elevation so stairs NEVER float!)
          const flareWidth = 2.6 + sstep(4.0, 28.0, s) * 1.9;
          const shoulderSlope = 1.0 - sstep(0.0, flareWidth, effDist);
          const buttressStep = Math.floor(effDist * 1.35) * 0.045 + Math.sin(effDist * 2.7 + s * 0.48) * 0.11;
          flankFactor = clamp01(shoulderSlope + buttressStep * shoulderSlope);
          y = floorY + (y - floorY) * Math.pow(flankFactor, 0.76);
          seamToSlate = Math.max(seamToSlate, sstep(0.45, flareWidth * 0.82, effDist) * 0.72);
        }
        y += parapetLift;
      } else if (relU > stLocal.wR) {
        const distOut = relU - stLocal.wR;
        const parapetBand = sstep(0.02, 0.16, distOut) * (1 - sstep(0.68, 0.92, distOut)) * guardActiveR;
        const parapetLift = (0.56 + 0.18 * postPulse) * parapetBand;
        if (distOut > 0.72 || guardActiveR < 0.05) {
          const effDist = Math.max(0, distOut - 0.68 * guardActiveR);
          const flareWidth = 2.5 + sstep(6.0, 28.0, s) * 1.8;
          const rightSlope = 1.0 - sstep(0.0, flareWidth, effDist);
          const cragLedge = Math.sin(s * 0.95 + effDist * 2.3) * 0.10 * rightSlope;
          flankFactor = clamp01(rightSlope + cragLedge);
          y = floorY + (y - floorY) * Math.pow(flankFactor, 0.80);
          seamToSlate = Math.max(seamToSlate, sstep(0.18, flareWidth * 0.78, effDist) * 0.84);
        }
        y += parapetLift;
      } else {
        const rightShoulderT = sstep(stLocal.wR - 0.85, stLocal.wR + 0.35, relU);
        seamToSlate = Math.max(seamToSlate, rightShoulderT * 0.36);
      }

      // Interlocking stone slab relief
      const reliefAmp = stLocal.walkable ? 0.38 : 0.9;
      const slabHeightJitter = (blk.blockHash - 0.5) * (stLocal.walkable ? 0.022 : 0.065);
      const mortarRecess = blk.jointGroove * (0.04 + 0.052 * stLocal.riserMask) * (stLocal.walkable ? 0.55 : 0.95);
      const bevelDrop = blk.edgeBevel * 0.013 * reliefAmp;
      const treadMicro =
        (Math.sin(relU * 2.1 + s * 1.6) * 0.02 + Math.cos(relU * 4.3 - s * 3.1) * 0.013) *
        (1 - stLocal.riserMask * 0.45) *
        sstep(-0.5, 0.5, y) *
        reliefAmp;
      y += (slabHeightJitter + treadMicro - mortarRecess - bevelDrop) * flankFactor;

      // Never poke above water surface dome
      y = Math.min(y, 16.32);

      seamToSlate = Math.max(seamToSlate, (1 - sstep(-0.35, 0.45, y)) * 0.42);

      const mossNoise = 0.5 + 0.5 * Math.sin(relU * 1.9 + s * 1.3) * Math.cos(relU * 0.85 - s * 2.1);
      const mossCrevice = clamp01(
        (stLocal.treadInnerCrevice * 0.7 + blk.jointGroove * 0.62 + (1 - flankFactor) * 0.46) *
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
      jointMaskPerVert.push(clamp01(blk.jointGroove * 0.88 + stLocal.treadInnerCrevice * 0.6));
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

  const baked = bakeRockCurvatureAttributes(rawGeo, {
    botHex: 0xb6986c,
    topHex: 0xffefc6,
    strataFreq: 3.6,
    strataTiltX: 0.08,
    strataTiltZ: -0.06,
    seed: 73.1,
  });
  rawGeo.dispose();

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
    const sApprox = SANDSTONE_TERRACE_SPEC.localZOrigin - lz;
    const centerU = sandstoneTerraceCenterU(clamp01(Math.max(0, sApprox) / backDropEndS) * backDropEndS);
    const hw = sandstoneTerraceHalfWidths(Math.max(0, Math.min(sApprox, SANDSTONE_TERRACE_SPEC.walkableEndS)));
    const relU = lx - centerU;
    const rightBlend = sstep(hw.halfWidthR + 0.75, hw.halfWidthR + 2.8, relU) * 0.78;
    const leftBlend = sstep(hw.halfWidthL + 0.85, hw.halfWidthL + 3.0, -relU) * 0.72;
    const baseBlend = (1 - sstep(-0.35, 0.35, ly)) * 0.34;
    const seamT = clamp01(Math.max(rightBlend, leftBlend, baseBlend, seamBlendPerVert[i] ?? 0));
    const bHash = blockHashPerVert[i] ?? 0.5;
    const jMask = jointMaskPerVert[i] ?? 0;
    const mMask = mossCrevicePerVert[i] ?? 0;
    const rMask = riserMaskPerVert[i] ?? 0;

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
    hasEdgeGuards: true,
    summitTopY: SANDSTONE_TERRACE_SPEC.summitTopY,
    grid: [cols, rows],
  };

  return baked;
}

// ── 360° MULTI-LAYER EXPANDED DISTANT UNDERWATER HORIZON & PROXIMITY-LOD SILHOUETTES ──

/**
 * Build a 3D inward-facing sculpted geological reef ridge arc wrapping around center `(centerX, centerZ)`
 * from `startAngle` to `endAngle` (angle 0 = +Z South, +PI/2 = +X East, ±PI = -Z North, -PI/2 = -X West).
 * Uses stepped rock strata rows so every compass direction reads as sculpted layered seabed mountains.
/**
 * Build a true 3D volumetric 2D radial heightfield mountain range wrapping around `(centerX, centerZ)`
 * from `startAngle` to `endAngle` with real radial breadth (`frontSpread + backSpread` = 28..64m!),
 * concave inner & outer talus aprons, broad multi-peak geological topography, sedimentary strata shelves,
 * analytical 2D heightfield normals (zero razor-edge white crease!), and watertight downward skirts.
 */
function buildVolumetricRadialTerrainRing(opts: {
  centerX: number;
  centerZ: number;
  startAngle: number;
  endAngle: number;
  segments: number;
  radialSegs: number;
  baseRadius: number;
  radiusWaveAmp: number;
  minHeight: number;
  maxHeight: number;
  frontSpread: number;
  backSpread: number;
  baseY: number;
  skirtFloorY: number;
  noiseScale: number;
  seed: number;
  dipNorthWindow?: boolean;
}): THREE.BufferGeometry {
  const cols = opts.segments + 1;
  const rows = opts.radialSegs + 1;
  const fullLoop = Math.abs(opts.endAngle - opts.startAngle) >= Math.PI * 1.99;

  const evalRingPoint = (ang: number, rf: number): { wx: number; wy: number; wz: number } => {
    const sinA = Math.sin(ang);
    const cosA = Math.cos(ang);
    const radCenter =
      opts.baseRadius +
      (Math.sin(ang * 4.0 + opts.seed * 0.6) * 0.6 + Math.cos(ang * 7.0 - opts.seed) * 0.4) * opts.radiusWaveAmp;
    const rMin = radCenter - opts.frontSpread;
    const rMax = radCenter + opts.backSpread;
    const localR = rMin + (rMax - rMin) * rf;
    const wx = opts.centerX + sinA * localR;
    const wz = opts.centerZ + cosA * localR;

    // Broad asymmetrical mountain radial profile: concave talus slope -> terraced peaks/shoulders -> solid outer back slope
    const crestCenter = 0.46 + Math.sin(ang * 5.0 + opts.seed) * 0.08;
    let radProf: number;
    if (rf < crestCenter) {
      radProf = Math.pow(sstep(0.0, 1.0, rf / Math.max(0.05, crestCenter)), 0.78);
    } else {
      radProf = Math.pow(sstep(0.0, 1.0, (1.0 - rf) / Math.max(0.05, 1.0 - crestCenter)), 0.86);
    }

    const frac = clamp01((ang - opts.startAngle) / Math.max(1e-5, opts.endAngle - opts.startAngle));
    const endFade = fullLoop ? 1.0 : sstep(0.0, 0.08, frac) * (1.0 - sstep(0.92, 1.0, frac));

    const geoField = evalGeologicalMountainField(wx, wz, opts.noiseScale, opts.seed);
    const spurField = evalGeologicalMountainField(wx * 1.5 + 23.0, wz * 1.5 - 17.0, opts.noiseScale * 1.4, opts.seed + 5.1);

    const macroAng =
      0.52 +
      Math.sin(ang * 4.0 + opts.seed) * 0.24 +
      Math.cos(ang * 7.0 - opts.seed * 0.7) * 0.16 +
      Math.sin(ang * 11.0 + opts.seed * 1.3) * 0.08;
    let hNorm = clamp01(macroAng * 0.58 + geoField * 0.42);
    if (opts.dipNorthWindow) {
      const northAlign = Math.max(0, -cosA);
      const northMask = sstep(0.74, 0.94, northAlign);
      hNorm *= 1.0 - northMask * 0.78;
    }

    const peakY = opts.minHeight + (opts.maxHeight - opts.minHeight) * hNorm;
    const spanH = Math.max(1.0, peakY - opts.baseY);
    const slopeMass = radProf * (0.78 + 0.34 * geoField) + Math.pow(radProf, 0.52) * (1.0 - radProf) * spurField * 0.42;
    let wy = opts.baseY + spanH * slopeMass * (0.28 + 0.72 * endFade);
    // Physical horizontal sedimentary rock ledges along cliff slopes
    wy += Math.sin(wy * 0.92 + geoField * 2.6) * 0.28 * radProf * (1.0 - radProf * 0.4);

    return { wx, wy, wz };
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const dAng = (opts.endAngle - opts.startAngle) / opts.segments;
  const dRf = 1.0 / opts.radialSegs;

  for (let r = 0; r < rows; r++) {
    const rf = r / opts.radialSegs;
    for (let c = 0; c < cols; c++) {
      const frac = c / opts.segments;
      const ang = opts.startAngle + (opts.endAngle - opts.startAngle) * frac;
      const p = evalRingPoint(ang, rf);
      positions.push(p.wx, p.wy, p.wz);

      // Analytical 3D tangent cross-product normal from continuous 2D radial heightfield
      const pA0 = evalRingPoint(ang - dAng * 0.5, rf);
      const pA1 = evalRingPoint(ang + dAng * 0.5, rf);
      const pR0 = evalRingPoint(ang, Math.max(0, rf - dRf * 0.5));
      const pR1 = evalRingPoint(ang, Math.min(1, rf + dRf * 0.5));
      const tAx = pA1.wx - pA0.wx;
      const tAy = pA1.wy - pA0.wy;
      const tAz = pA1.wz - pA0.wz;
      const tRx = pR1.wx - pR0.wx;
      const tRy = pR1.wy - pR0.wy;
      const tRz = pR1.wz - pR0.wz;
      let nx = tAy * tRz - tAz * tRy;
      let ny = tAz * tRx - tAx * tRz;
      let nz = tAx * tRy - tAy * tRx;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(frac * 20.0, rf * 4.0);
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      // Outward/upward (+Y) front-facing winding
      indices.push(a, d, e, a, e, b);
    }
  }

  // Watertight downward skirts on all 4 edges (inner talus toe, outer back toe, and both arc ends)
  appendTerrainBlockSkirts(positions, normals, uvs, indices, cols, rows, opts.skirtFloorY);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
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

  // ── Ring 1 (Near-outer, r ~ 54..80m, 26m-deep real 2D volumetric terrain mountain range wrapping E -> S -> W) ──
  {
    const arc = buildVolumetricRadialTerrainRing({
      centerX,
      centerZ,
      startAngle: -Math.PI * 0.76,
      endAngle: Math.PI * 0.76,
      segments: 120,
      radialSegs: 12,
      baseRadius: 65.0,
      radiusWaveAmp: 6.5,
      minHeight: 11.5,
      maxHeight: 22.0,
      frontSpread: 15.0,
      backSpread: 13.0,
      baseY: -2.0,
      skirtFloorY: -6.0,
      noiseScale: 0.048,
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
    mesh.userData.volumetricTerrain = true;
    group.add(mesh);
    ringNames.push(mesh.name);
  }

  // ── Ring 2 (Mid-far, r ~ 76..114m, 38m-deep real 2D volumetric mountain range + 8 giant 3D rock arches + canopies) ──
  {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(
      buildVolumetricRadialTerrainRing({
        centerX,
        centerZ,
        startAngle: -Math.PI * 0.84,
        endAngle: Math.PI * 0.84,
        segments: 128,
        radialSegs: 12,
        baseRadius: 94.0,
        radiusWaveAmp: 8.5,
        minHeight: 15.5,
        maxHeight: 28.5,
        frontSpread: 20.0,
        backSpread: 18.0,
        baseY: -2.5,
        skirtFloorY: -7.0,
        noiseScale: 0.036,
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
    mesh.userData.volumetricTerrain = true;
    group.add(mesh);
    ringNames.push(mesh.name);
  }

  // ── Ring 3 (Far, r ~ 112..162m, 50m-deep real 2D volumetric sea-mountain terrain range + distant coral spires) ──
  {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(
      buildVolumetricRadialTerrainRing({
        centerX,
        centerZ,
        startAngle: -Math.PI * 0.86,
        endAngle: Math.PI * 0.86,
        segments: 116,
        radialSegs: 11,
        baseRadius: 136.0,
        radiusWaveAmp: 12.0,
        minHeight: 21.5,
        maxHeight: 37.5,
        frontSpread: 26.0,
        backSpread: 24.0,
        baseY: -3.5,
        skirtFloorY: -8.5,
        noiseScale: 0.026,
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
    mesh.userData.volumetricTerrain = true;
    group.add(mesh);
    ringNames.push(mesh.name);
  }

  // ── Ring 4 (Abyssal ultra-far horizon, r ~ 156..220m, 64m-deep real 2D volumetric pelagic seamount range) ──
  {
    const arc = buildVolumetricRadialTerrainRing({
      centerX,
      centerZ,
      startAngle: -Math.PI * 0.88,
      endAngle: Math.PI * 0.88,
      segments: 100,
      radialSegs: 10,
      baseRadius: 188.0,
      radiusWaveAmp: 14.0,
      minHeight: 28.0,
      maxHeight: 46.0,
      frontSpread: 34.0,
      backSpread: 30.0,
      baseY: -5.0,
      skirtFloorY: -11.0,
      noiseScale: 0.019,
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
    mesh.userData.volumetricTerrain = true;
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
