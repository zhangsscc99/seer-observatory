// Permanent non-GLB stylized geometry helpers for Ocean Star · Coral Shoal:
// beveled coastal boulders, swaying grass & seagrass tufts, small reef corals,
// seabed pebbles, fish silhouettes, and vertex-color / merge utilities.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../../game/rng.ts';
import type { LodLevel } from './geometryLod.ts';

/** Add vertical-gradient vertex colors to a non-indexed geometry. */
export function paintVerticalGradient(
  geo: THREE.BufferGeometry,
  bottomHex: number,
  topHex: number,
  minY: number,
  maxY: number,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cBot = new THREE.Color(bottomHex);
  const cTop = new THREE.Color(topHex);
  const tmp = new THREE.Color();
  const span = Math.max(0.001, maxY - minY);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / span));
    tmp.copy(cBot).lerp(cTop, t);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

/** Normalize a list of BufferGeometries (non-indexed, matching attributes) and merge into one. */
export function safeMerge(geos: THREE.BufferGeometry[], keepColor = true): THREE.BufferGeometry {
  const list = geos.map((raw) => {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    if (keepColor && !g.attributes.color) {
      const c = new Float32Array(g.attributes.position.count * 3).fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    if (!keepColor && g.attributes.color) {
      g.deleteAttribute('color');
    }
    return g;
  });
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  if (!merged) throw new Error('safeMerge failed');
  return merged;
}

function rockHash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function rockNoise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = rockHash3(ix, iy, iz);
  const n100 = rockHash3(ix + 1, iy, iz);
  const n010 = rockHash3(ix, iy + 1, iz);
  const n110 = rockHash3(ix + 1, iy + 1, iz);
  const n001 = rockHash3(ix, iy, iz + 1);
  const n101 = rockHash3(ix + 1, iy, iz + 1);
  const n011 = rockHash3(ix, iy + 1, iz + 1);
  const n111 = rockHash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;
  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return (nxy0 + (nxy1 - nxy0) * uz) * 2 - 1;
}

function rockFbm3(x: number, y: number, z: number): number {
  return (
    rockNoise3(x, y, z) * 0.56 +
    rockNoise3(x * 2.13 + 3.7, y * 2.13 - 1.9, z * 2.13 + 5.2) * 0.30 +
    rockNoise3(x * 4.41 - 6.1, y * 4.41 + 4.3, z * 4.41 - 2.8) * 0.14
  );
}

/**
 * Compute per-vertex discrete Laplacian curvature, crevice AO, strata phase & normalized height
 * on an indexed or weldable rock mesh and attach as `aRockInfo` (vec4) + smooth vertex normals + vertex colors.
 *   x = curvature in [-1, 1] (+convex worn edge, -concave crevice/groove)
 *   y = creviceAO in [0.28, 1.0]
 *   z = strataPhase in [0, 1]
 *   w = height01 in [0, 1]
 */
export function bakeRockCurvatureAttributes(
  geo: THREE.BufferGeometry,
  opts: {
    botHex?: number;
    topHex?: number;
    strataFreq?: number;
    strataTiltX?: number;
    strataTiltZ?: number;
    seed?: number;
  } = {},
): THREE.BufferGeometry {
  // Weld coincident vertices first so 1-ring neighbor curvature & normals are seamless across all faces
  const rawPos = geo.attributes.position;
  const vertMap = new Map<string, number>();
  const uniqPos: number[] = [];
  const remap = new Uint32Array(rawPos.count);

  for (let i = 0; i < rawPos.count; i++) {
    const x = rawPos.getX(i);
    const y = rawPos.getY(i);
    const z = rawPos.getZ(i);
    const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    let idx = vertMap.get(key);
    if (idx === undefined) {
      idx = uniqPos.length / 3;
      vertMap.set(key, idx);
      uniqPos.push(x, y, z);
    }
    remap[i] = idx;
  }

  const vCount = uniqPos.length / 3;
  const indices: number[] = [];
  if (geo.index) {
    const srcIdx = geo.index;
    for (let i = 0; i < srcIdx.count; i += 3) {
      const a = remap[srcIdx.getX(i)];
      const b = remap[srcIdx.getX(i + 1)];
      const c = remap[srcIdx.getX(i + 2)];
      if (a !== b && b !== c && c !== a) indices.push(a, b, c);
    }
  } else {
    for (let i = 0; i < rawPos.count; i += 3) {
      const a = remap[i];
      const b = remap[i + 1];
      const c = remap[i + 2];
      if (a !== b && b !== c && c !== a) indices.push(a, b, c);
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(uniqPos, 3));
  out.setIndex(indices);
  out.computeVertexNormals();

  // Build 1-ring neighbor lists for mean curvature
  const neighbors: Array<Set<number>> = Array.from({ length: vCount }, () => new Set<number>());
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    neighbors[a].add(b);
    neighbors[a].add(c);
    neighbors[b].add(a);
    neighbors[b].add(c);
    neighbors[c].add(a);
    neighbors[c].add(b);
  }

  const pos = out.attributes.position;
  const nor = out.attributes.normal;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < vCount; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanY = Math.max(0.05, maxY - minY);

  const strataFreq = opts.strataFreq ?? 4.8;
  const tiltX = opts.strataTiltX ?? 0.22;
  const tiltZ = opts.strataTiltZ ?? -0.16;
  const seed = opts.seed ?? 0;

  const rockInfo = new Float32Array(vCount * 4);
  const cols = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const cBot = new THREE.Color(opts.botHex ?? 0x5c688c);
  const cTop = new THREE.Color(opts.topHex ?? 0xc8cfe2);
  const tmp = new THREE.Color();

  for (let i = 0; i < vCount; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = nor.getX(i);
    const ny = nor.getY(i);
    const nz = nor.getZ(i);

    const nSet = neighbors[i];
    let ax = 0;
    let ay = 0;
    let az = 0;
    let avgEdge = 0;
    if (nSet.size > 0) {
      for (const ni of nSet) {
        const qx = pos.getX(ni);
        const qy = pos.getY(ni);
        const qz = pos.getZ(ni);
        ax += qx;
        ay += qy;
        az += qz;
        avgEdge += Math.hypot(qx - px, qy - py, qz - pz);
      }
      ax /= nSet.size;
      ay /= nSet.size;
      az /= nSet.size;
      avgEdge = Math.max(0.02, avgEdge / nSet.size);
    }

    // Laplacian mean curvature normalized by local edge length: +convex ridge, -concave crease
    const lx = ax - px;
    const ly = ay - py;
    const lz = az - pz;
    const rawCurv = -(lx * nx + ly * ny + lz * nz) / avgEdge;
    const curv = Math.max(-1, Math.min(1, rawCurv * 2.4));

    const h01 = Math.max(0, Math.min(1, (py - minY) / spanY));
    const strataCoord = py * strataFreq + px * tiltX + pz * tiltZ + rockNoise3(px * 1.6 + seed, py * 1.4, pz * 1.6) * 0.55;
    const strataWave = 0.5 + 0.5 * Math.sin(strataCoord * Math.PI);
    // Crevice AO: darker in concave folds, strata grooves, and grounded lower skirt
    const strataSeam = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(strataCoord * Math.PI))), 4.0);
    const concaveOcc = Math.max(0, -curv) * 0.52;
    const groundOcc = (1 - Math.min(1, h01 / 0.32)) * 0.24;
    const creviceAO = Math.max(0.28, Math.min(1.0, 1.0 - concaveOcc - strataSeam * 0.22 - groundOcc));

    rockInfo[i * 4] = curv;
    rockInfo[i * 4 + 1] = creviceAO;
    rockInfo[i * 4 + 2] = strataWave;
    rockInfo[i * 4 + 3] = h01;

    uvs[i * 2] = (px + pz) * 0.5;
    uvs[i * 2 + 1] = h01;

    // Subtle organic vertex color modulation (base gradient + strata tint)
    const tintT = Math.max(0, Math.min(1, h01 * 0.85 + strataWave * 0.15));
    tmp.copy(cBot).lerp(cTop, tintT);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  out.setAttribute('aRockInfo', new THREE.BufferAttribute(rockInfo, 4));
  out.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.dispose();
  return out;
}

/**
 * 6 genuinely distinct sculpted underwater rock archetypes (NOT repeated low-poly crystal convex hulls!):
 *   0: Stratified flat coastal ledge / slab with horizontal bedding seams
 *   1: Angular cleaved reef crag with diagonal fracture & undercut shoulder
 *   2: Stepped layered terrace rock with mid-height bench notch
 *   3: Water-worn marine boulder with tidal hollows & rounded weathered crest
 *   4: Fractured twin-crest reef outcrop separated by a natural cleft
 *   5: Broad weathered table/apron shelf rock for cave & terrace integration
 */
export function createBoulderGeometry(variant: number): THREE.BufferGeometry {
  const arch = ((variant % 6) + 6) % 6;
  const rng = mulberry32(1900 + arch * 271);
  // Detail 3 (~1280 tris) supports genuine stratified rock shelves, concave crevices & weathered bevels
  const geo = new THREE.IcosahedronGeometry(1.0, 3);
  const pos = geo.attributes.position;

  interface RockArchetype {
    sx: number;
    sy: number;
    sz: number;
    strataFreq: number;
    strataAmp: number;
    tiltX: number;
    tiltZ: number;
    cragAmp: number;
    topFlat: number;
    undercut: number;
    twinPeak: number;
    shelfNotch: number;
    planes: Array<[number, number, number, number, number]>; // nx, ny, nz, limit, strength
  }

  const specs: RockArchetype[] = [
    // 0: Stratified coastal slab/ledge
    {
      sx: 1.24, sy: 0.62, sz: 1.04, strataFreq: 5.4, strataAmp: 0.095, tiltX: 0.18, tiltZ: -0.14,
      cragAmp: 0.14, topFlat: 0.56, undercut: 0.08, twinPeak: 0, shelfNotch: 0.06,
      planes: [
        [0.08, 0.98, -0.12, 0.58, 0.72],
        [0.74, 0.42, 0.52, 0.78, 0.55],
        [-0.78, 0.36, 0.48, 0.80, 0.52],
        [0.14, 0.38, -0.91, 0.76, 0.58],
      ],
    },
    // 1: Angular cleaved reef crag
    {
      sx: 1.05, sy: 0.86, sz: 0.94, strataFreq: 4.6, strataAmp: 0.08, tiltX: 0.34, tiltZ: 0.22,
      cragAmp: 0.19, topFlat: 0.72, undercut: 0.14, twinPeak: 0, shelfNotch: 0.09,
      planes: [
        [0.62, 0.72, 0.30, 0.70, 0.64],
        [-0.68, 0.62, 0.38, 0.74, 0.58],
        [0.24, 0.68, -0.69, 0.68, 0.62],
        [-0.36, 0.28, 0.88, 0.78, 0.50],
      ],
    },
    // 2: Stepped layered terrace rock with bench notch
    {
      sx: 1.14, sy: 0.78, sz: 1.08, strataFreq: 6.0, strataAmp: 0.11, tiltX: -0.12, tiltZ: 0.18,
      cragAmp: 0.14, topFlat: 0.60, undercut: 0.10, twinPeak: 0, shelfNotch: 0.16,
      planes: [
        [-0.12, 0.96, 0.24, 0.62, 0.68],
        [0.82, 0.28, -0.48, 0.76, 0.58],
        [-0.58, 0.46, -0.66, 0.74, 0.54],
        [0.32, 0.44, 0.84, 0.79, 0.50],
      ],
    },
    // 3: Water-worn marine boulder with tidal hollows
    {
      sx: 1.06, sy: 0.70, sz: 0.98, strataFreq: 3.8, strataAmp: 0.06, tiltX: 0.15, tiltZ: -0.25,
      cragAmp: 0.18, topFlat: 0.68, undercut: 0.06, twinPeak: 0, shelfNotch: 0.04,
      planes: [
        [0.48, 0.80, -0.34, 0.78, 0.44],
        [-0.56, 0.74, 0.36, 0.80, 0.42],
        [0.12, 0.54, 0.82, 0.82, 0.40],
      ],
    },
    // 4: Fractured twin-crest reef outcrop
    {
      sx: 1.34, sy: 0.78, sz: 0.86, strataFreq: 5.0, strataAmp: 0.09, tiltX: 0.26, tiltZ: -0.12,
      cragAmp: 0.17, topFlat: 0.70, undercut: 0.12, twinPeak: 0.22, shelfNotch: 0.08,
      planes: [
        [0.18, 0.84, 0.50, 0.74, 0.52],
        [-0.22, 0.82, -0.52, 0.72, 0.52],
        [0.88, 0.34, 0.32, 0.84, 0.56],
        [-0.86, 0.38, -0.32, 0.84, 0.56],
      ],
    },
    // 5: Broad weathered table/apron shelf rock
    {
      sx: 1.40, sy: 0.54, sz: 1.18, strataFreq: 6.4, strataAmp: 0.105, tiltX: -0.16, tiltZ: -0.20,
      cragAmp: 0.13, topFlat: 0.50, undercut: 0.09, twinPeak: 0, shelfNotch: 0.12,
      planes: [
        [0.06, 0.99, 0.08, 0.52, 0.76],
        [0.72, 0.48, -0.50, 0.82, 0.54],
        [-0.76, 0.44, 0.46, 0.82, 0.54],
        [0.05, 0.42, 0.90, 0.80, 0.50],
      ],
    },
  ];

  const sp = specs[arch];
  const seed = arch * 11.7 + rng() * 2.5;
  const cache = new Map<string, [number, number, number]>();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    let mapped = cache.get(key);
    if (!mapped) {
      let rx = x;
      let ry = y;
      let rz = z;

      // 1) Soft beveled cleavage planes (rounded geological blocks, never sharp crystal facets)
      for (const [px, py, pz, lim, str] of sp.planes) {
        const d = rx * px + ry * py + rz * pz;
        if (d > lim) {
          const excess = d - lim;
          const push = excess * str * (1 - 0.18 * Math.min(1, excess));
          rx -= px * push;
          ry -= py * push;
          rz -= pz * push;
        }
      }

      // 2) Twin-crest central cleft carving (for archetype 4)
      if (sp.twinPeak > 0 && ry > 0.0) {
        const cleft = Math.exp(-Math.pow((rx - 0.06) / 0.28, 2.0));
        ry -= cleft * sp.twinPeak * (0.4 + 0.6 * Math.max(0, ry));
      }

      // 3) Sedimentary bedding strata steps & recessed horizontal grooves
      const strataCoord =
        ry * sp.strataFreq +
        rx * sp.tiltX +
        rz * sp.tiltZ +
        rockFbm3(rx * 1.4 + seed, ry * 1.1, rz * 1.4 - seed) * 0.55;
      const strataStep = Math.sin(strataCoord * Math.PI);
      const strataGroove = -Math.pow(Math.max(0, 1 - Math.abs(strataStep)), 5.0) * sp.strataAmp * 1.15;
      const strataLedge = Math.tanh(strataStep * 1.8) * sp.strataAmp * 0.55;

      // 4) Mid-height bench/shelf indentation + subtle base undercut for grounded realism
      const notchBand = Math.exp(-Math.pow((ry - 0.14) / 0.16, 2.0));
      const shelfPull = notchBand * sp.shelfNotch * (rx > -0.1 ? 1.0 : 0.45);
      const undercutBand = Math.exp(-Math.pow((ry + 0.18) / 0.22, 2.0)) * sp.undercut;

      // 5) Multi-scale organic rock fracture & weathered crag noise
      const nMacro = rockFbm3(rx * 1.65 + seed, ry * 1.65 + 2.1, rz * 1.65 - seed);
      const nFine = rockNoise3(rx * 4.2 - seed, ry * 4.5, rz * 4.2 + seed) * 0.035;
      const radialDisp = 1.0 + nMacro * sp.cragAmp + nFine + strataLedge + strataGroove - shelfPull - undercutBand;

      rx *= radialDisp;
      rz *= radialDisp;
      ry += nMacro * sp.cragAmp * 0.42 + strataGroove * 0.25;

      // Broad flat-seated bottom skirt so boulders anchor seamlessly into seabed slopes
      let fy = ry < -0.22 ? -0.36 + (ry + 0.22) * 0.18 : ry;
      if (fy > sp.topFlat) {
        fy = sp.topFlat + (fy - sp.topFlat) * 0.46;
      }
      // Subtle outward toe flare near ground contact
      const footFlare = ry < -0.05 ? 1.0 + Math.min(0.14, (-ry - 0.05) * 0.24) : 1.0;

      mapped = [rx * sp.sx * footFlare, (fy + 0.36) * sp.sy, rz * sp.sz * footFlare];
      cache.set(key, mapped);
    }
    pos.setXYZ(i, mapped[0], mapped[1], mapped[2]);
  }

  return bakeRockCurvatureAttributes(geo, {
    botHex: 0x626c7e,
    topHex: 0xc2c8d4,
    strataFreq: sp.strataFreq,
    strataTiltX: sp.tiltX,
    strataTiltZ: sp.tiltZ,
    seed,
  });
}

// Spend the vertex budget on the visible shoulders and waterline. The seat
// closes at y=0, so instance placement can control the burial fraction.
export const PEBBLE_RADII = [
  [0.244, 0.071, 0.173], // stream-polished oval
  [0.191, 0.112, 0.146], // broken limestone wedge
  [0.169, 0.100, 0.155], // porous coral fragment
  [0.259, 0.081, 0.122], // long, cambered shingle
] as const;

export function createPebbleGeometry(variant = 0, block = false): THREE.BufferGeometry {
  const v = ((variant % 4) + 4) % 4;
  const [rx, ry, rz] = PEBBLE_RADII[v];
  const geo = new THREE.SphereGeometry(1, block ? 28 : 20, block ? 7 : 6);
  const pos = geo.attributes.position;
  const seed = 41.3 + v * 17.9;
  for (let i = 0; i < pos.count; i++) {
    // Shift one latitude ring from the buried face to the upper bevel.
    const lat = pos.getY(i);
    const y = (lat + 0.32) / (1 + 0.32 * lat);
    const radial = Math.sqrt(1 - 0.32 ** 2) / (1 + 0.32 * lat);
    const x = pos.getX(i) * radial, z = pos.getZ(i) * radial;
    const a = Math.atan2(z, x);
    const grain = rockFbm3(x + seed, y, z - seed);
    let radius = 1 + 0.045 * grain;
    let crest = 0;
    if (v === 0) {
      radius *= 1 + 0.10 * x - 0.07 * x * z;
      crest = 0.07 * z;
    } else if (v === 1) {
      // Three soft shoulders and a sloping fracture plane, with no hard clip.
      radius *= 1 + 0.083 * Math.cos(3 * a + 0.4) - 0.10 * z;
      crest = 0.29 * x - 0.13 * z;
    } else if (v === 2) {
      radius *= 1 + 0.135 * Math.sin(3 * a) + 0.086 * Math.cos(5 * a + 1.2);
      crest = 0.17 * Math.sin(4 * x + 2 * z) - 0.25 * Math.exp(-7 * (x * x + z * z));
    } else {
      radius *= 1 - 0.17 * x + 0.055 * Math.sin(3 * a);
      crest = 0.12 * x - 0.20 * x * x;
    }
    // Flatten the seat and use a broad, rounded bevel on the larger blocks.
    const shoulder = block ? 1.15 - 0.15 * (x ** 4 + y ** 4 + z ** 4) : 1;
    const relief = block ? rockFbm3(x * 1.7 + seed, y * 1.4, z * 1.7) : 0;
    const bevel = block ? shoulder * (1 + 0.105 * relief + 0.018 * Math.sin(8 * y + 1.5 * x)) : 1;
    const h = y < 0 ? (1 + y) ** (block ? 2.7 : 1.6)
      : 1 + y * (1 + crest + grain * 0.08 + (block ? 0.23 * relief : 0));
    const width = radius * bevel * (1 - (block ? 0.23 : 0.11) * y);
    pos.setXYZ(i, rx * x * width, ry * h, rz * (z * width + (v === 3 ? 0.27 * x * x : 0)));
  }
  return bakeRockCurvatureAttributes(geo, {
    botHex: block ? 0x91acbc : 0xb0bdc3,
    topHex: block ? 0xc6d9de : v === 2 ? 0xffe4c3 : 0xdee5ea, strataFreq: 9, seed,
  });
}

interface BladeRow {
  y: number;
  lx: number;
  lz: number;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
}

function appendBladeBand(verts: number[], lower: BladeRow, upper: BladeRow, lowerRib: boolean, upperRib: boolean): void {
  if (lowerRib) {
    verts.push(lower.lx, lower.y, lower.lz, lower.cx, lower.y, lower.cz, upper.cx, upper.y, upper.cz);
    verts.push(lower.lx, lower.y, lower.lz, upper.cx, upper.y, upper.cz, upper.lx, upper.y, upper.lz);
    verts.push(lower.cx, lower.y, lower.cz, lower.rx, lower.y, lower.rz, upper.rx, upper.y, upper.rz);
    verts.push(lower.cx, lower.y, lower.cz, upper.rx, upper.y, upper.rz, upper.cx, upper.y, upper.cz);
  } else if (upperRib) {
    verts.push(lower.lx, lower.y, lower.lz, lower.rx, lower.y, lower.rz, upper.cx, upper.y, upper.cz);
    verts.push(lower.lx, lower.y, lower.lz, upper.cx, upper.y, upper.cz, upper.lx, upper.y, upper.lz);
    verts.push(lower.rx, lower.y, lower.rz, upper.rx, upper.y, upper.rz, upper.cx, upper.y, upper.cz);
  } else {
    verts.push(lower.lx, lower.y, lower.lz, lower.rx, lower.y, lower.rz, upper.rx, upper.y, upper.rz);
    verts.push(lower.lx, lower.y, lower.lz, upper.rx, upper.y, upper.rz, upper.lx, upper.y, upper.lz);
  }
}

/** Stylized swaying underwater coastal grass / moss tuft with 5-seg arched V-midrib blades (#04). */
export function createGrassTuftGeometry(bladeCount = 12, height = 0.56, lod: LodLevel = 0): THREE.BufferGeometry {
  const rng = mulberry32(4109);
  const parts: THREE.BufferGeometry[] = [];
  const segs = [5, 3, 2][lod];
  for (let i = 0; i < bladeCount; i++) {
    const a = (i / bladeCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
    const h = height * (0.62 + rng() * 0.52);
    const w0 = 0.044 + rng() * 0.022;
    const arch = 0.16 + rng() * 0.22;
    const twist = (rng() - 0.5) * 0.55;
    const verts: number[] = [];

    const sampleRow = (t: number): BladeRow => {
      const y = t * h * (1.0 - 0.14 * t * t);
      const hw = w0 * Math.pow(1.0 - t, 0.72);
      const bendZ = arch * Math.pow(t, 1.55);
      const midRib = 0.014 * (1.0 - t * 0.7);
      const tw = twist * t;
      const cT = Math.cos(tw);
      const sT = Math.sin(tw);
      // Left, center-midrib, right in local blade frame with subtle 3D V-trough & tip twist
      const lx = -hw * cT;
      const lz = bendZ - hw * sT;
      const rx = hw * cT;
      const rz = bendZ + hw * sT;
      return { lx, y, lz, rx, rz, cx: 0, cz: bendZ - midRib };
    };

    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const lower = sampleRow(t0);
      const upper = sampleRow(t1);
      if (s < segs - 1) {
        appendBladeBand(verts, lower, upper, lod < 2, true);
      } else {
        // Tapered curved tip
        verts.push(lower.lx, lower.y, lower.lz, lower.cx, lower.y, lower.cz, upper.cx, upper.y, upper.cz);
        verts.push(lower.cx, lower.y, lower.cz, lower.rx, lower.y, lower.rz, upper.cx, upper.y, upper.cz);
      }
    }
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
    blade.rotateY(a);
    const rad = 0.05 + rng() * 0.13;
    blade.translate(Math.cos(a) * rad, -0.02, Math.sin(a) * rad);
    blade.computeVertexNormals();
    parts.push(blade);
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0x5c7c4e, 0xacc886, 0, height);
}

/**
 * Taller 7-segment arched underwater seagrass / kelp ribbon cluster (#04):
 * Replaces 4-seg flat paper strips with 8 organic varied-width 3D midrib blades
 * featuring natural S-curve arch, helical tip twist, and root-to-tip translucency gradient.
 */
export function createSeagrassBladeGeometry(ribbonCount = 8, height = 1.12, lod: LodLevel = 0): THREE.BufferGeometry {
  const rng = mulberry32(4327);
  const parts: THREE.BufferGeometry[] = [];
  const segs = [7, 4, 3][lod];
  for (let i = 0; i < ribbonCount; i++) {
    const angle = (i / ribbonCount) * Math.PI * 2 + (rng() - 0.5) * 0.48;
    const h = height * (0.64 + rng() * 0.48);
    const w0 = 0.056 + rng() * 0.032;
    const curve = 0.24 + rng() * 0.24;
    const sWave = 0.06 + rng() * 0.08;
    const twist = (rng() - 0.5) * 0.95;
    const verts: number[] = [];

    const rowAt = (t: number) => {
      const y = t * h * (1.0 - 0.11 * t * t);
      const hw = w0 * Math.pow(1.0 - t * 0.88, 0.76);
      const bendZ = Math.pow(t, 1.45) * curve + Math.sin(t * Math.PI * 1.45) * sWave;
      const swayX = Math.sin(t * Math.PI * 1.15 + i * 1.3) * 0.06 * t;
      const ribDepth = 0.018 * (1.0 - t * 0.65);
      const cT = Math.cos(twist * t);
      const sT = Math.sin(twist * t);
      return {
        y,
        cx: swayX,
        cz: bendZ - ribDepth,
        lx: swayX - hw * cT,
        lz: bendZ - hw * sT,
        rx: swayX + hw * cT,
        rz: bendZ + hw * sT,
      };
    };

    for (let s = 0; s < segs; s++) {
      const r0 = rowAt(s / segs);
      const r1 = rowAt((s + 1) / segs);
      if (s < segs - 1) {
        appendBladeBand(verts, r0, r1, lod < 2, lod < 2 || s === segs - 2);
      } else {
        verts.push(r0.lx, r0.y, r0.lz, r0.cx, r0.y, r0.cz, r1.cx, r1.y, r1.cz);
        verts.push(r0.cx, r0.y, r0.cz, r0.rx, r0.y, r0.rz, r1.cx, r1.y, r1.cz);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
    g.rotateY(angle);
    const rad = 0.07 + rng() * 0.14;
    g.translate(Math.cos(angle) * rad, -0.025, Math.sin(angle) * rad);
    g.computeVertexNormals();
    parts.push(g);
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0x4c7458, 0x9ec48e, 0, height);
}

/**
 * 4 organic multi-branching seabed coral cluster geometries (#04):
 * Replaces rigid 7-sided cylinder+sphere "bowling-pin/matchstick" shapes with curved
 * tapered spline trunks that fork recursively into secondary branches & cupped/rounded tips.
 */
export function createSmallCoralGeometry(variant: number): THREE.BufferGeometry {
  const rng = mulberry32(3100 + variant * 71);
  const parts: THREE.BufferGeometry[] = [];
  const radialSegs = 10;

  const buildCurvedLimb = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    r0: number,
    r1: number,
    tubularSegs: number,
    flaredCup: boolean,
  ): THREE.BufferGeometry => {
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
    const tube = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
    const pos = tube.attributes.position;
    const center = new THREE.Vector3();
    const v = new THREE.Vector3();
    const cols = radialSegs + 1;
    for (let i = 0; i <= tubularSegs; i++) {
      const t = i / tubularSegs;
      curve.getPointAt(t, center);
      let r = r0 + (r1 - r0) * Math.pow(t, 0.85);
      // Slight organic coral node swelling & flared cup rim for tube coral variant
      r *= 1.0 + Math.sin(t * Math.PI * 3.0) * 0.08;
      if (flaredCup && t > 0.78) {
        const cupT = (t - 0.78) / 0.22;
        r *= 1.0 + cupT * 0.38;
      }
      for (let j = 0; j < cols; j++) {
        const idx = i * cols + j;
        v.fromBufferAttribute(pos, idx).sub(center);
        const theta = (j / radialSegs) * Math.PI * 2;
        const rib = 1.0 + Math.sin(theta * 5.0 + t * 4.0) * 0.06;
        v.multiplyScalar(r * rib).add(center);
        pos.setXYZ(idx, v.x, v.y, v.z);
      }
    }
    tube.computeVertexNormals();
    if (flaredCup) {
      return tube;
    }
    const cap = new THREE.SphereGeometry(r1 * 1.08, 10, 7);
    cap.translate(p2.x, p2.y, p2.z);
    const out = safeMerge([tube, cap], false);
    tube.dispose();
    cap.dispose();
    return out;
  };

  const trunkCount = variant === 3 ? 5 : 4;
  const isTube = variant === 3;

  for (let i = 0; i < trunkCount; i++) {
    const a = (i / trunkCount) * Math.PI * 2 + rng() * 0.45;
    const h = (variant === 2 ? 0.46 : 0.62) * (0.76 + rng() * 0.42);
    const spread = (0.14 + rng() * 0.14) * (isTube ? 0.8 : 1.15);
    const baseR = isTube ? 0.072 : 0.064;
    const tipR = isTube ? 0.052 : 0.032;

    const p0 = new THREE.Vector3(Math.cos(a) * 0.05, -0.02, Math.sin(a) * 0.05);
    const p1 = new THREE.Vector3(
      p0.x + Math.cos(a + 0.18) * spread * 0.48,
      h * 0.52,
      p0.z + Math.sin(a + 0.18) * spread * 0.48,
    );
    const p2 = new THREE.Vector3(
      p0.x + Math.cos(a - 0.12) * spread,
      h,
      p0.z + Math.sin(a - 0.12) * spread,
    );
    parts.push(buildCurvedLimb(p0, p1, p2, baseR, tipR, 6, isTube));

    // Organic secondary forks sprouting mid-trunk (eliminates bowling-pin silhouette!)
    const subCount = isTube ? 1 : 2;
    for (let s = 0; s < subCount; s++) {
      const forkT = 0.36 + s * 0.24 + rng() * 0.10;
      const forkOrigin = new THREE.QuadraticBezierCurve3(p0, p1, p2).getPoint(forkT);
      const subA = a + (s === 0 ? 1 : -1) * (0.65 + rng() * 0.55);
      const subLen = h * (0.34 + rng() * 0.22);
      const subMid = new THREE.Vector3(
        forkOrigin.x + Math.cos(subA) * subLen * 0.55,
        forkOrigin.y + subLen * 0.52,
        forkOrigin.z + Math.sin(subA) * subLen * 0.55,
      );
      const subTip = new THREE.Vector3(
        forkOrigin.x + Math.cos(subA + 0.14) * subLen * 0.82,
        forkOrigin.y + subLen * 0.96,
        forkOrigin.z + Math.sin(subA + 0.14) * subLen * 0.82,
      );
      parts.push(buildCurvedLimb(forkOrigin, subMid, subTip, baseR * 0.58, tipR * 0.78, 4, isTube));
    }
  }

  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  const botCols = [0x8c566c, 0x6e5684, 0x9c684c, 0x467082];
  const topCols = [0xe8bccb, 0xd4bce0, 0xeccea8, 0xaed4de];
  return paintVerticalGradient(merged, botCols[variant % 4], topCols[variant % 4], 0, 0.76);
}

/** Stylized scallop seashell fallback (used only if CC0 lambis_shell.glb fetch is unavailable). */
export function createSeashellFallbackGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  geo.scale(1.25, 0.45, 1.0);
  const g = geo.toNonIndexed();
  g.computeVertexNormals();
  return paintVerticalGradient(g, 0xb89c86, 0xfff0df, 0, 0.14);
}

/** Streamlined underwater fish silhouette geometry (for swimming fish schools in REF5/REF6 + A38). */
export function createFishSilhouetteGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.55, 0.0);
  shape.quadraticCurveTo(0.28, 0.22, -0.08, 0.14);
  shape.lineTo(-0.34, 0.05);
  shape.lineTo(-0.58, 0.20);
  shape.lineTo(-0.46, 0.0);
  shape.lineTo(-0.58, -0.20);
  shape.lineTo(-0.34, -0.05);
  shape.lineTo(-0.08, -0.14);
  shape.quadraticCurveTo(0.28, -0.22, 0.55, 0.0);

  const geo = new THREE.ShapeGeometry(shape, 5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Compact 3D diamond-fuselage + forked-tail schooling small fish / reef fry (~14 tris).
 * Designed for 100+ fish in a single InstancedMesh with vertex-shader tail flutter.
 */
export function createSmallFishGeometry(): THREE.BufferGeometry {
  // Local +X = nose, -X = forked tail, +Y = dorsal fin, +-Z = body thickness
  const verts = new Float32Array([
    // Left upper flank (nose, dorsal, tailBase) + lower flank (nose, tailBase, belly)
    0.45, 0.0, 0.0,   0.04, 0.14, 0.06,  -0.30, 0.0, 0.0,
    0.45, 0.0, 0.0,  -0.30, 0.0, 0.0,     0.04, -0.11, 0.06,
    // Right upper & lower flank
    0.45, 0.0, 0.0,  -0.30, 0.0, 0.0,     0.04, 0.14, -0.06,
    0.45, 0.0, 0.0,   0.04, -0.11, -0.06, -0.30, 0.0, 0.0,
    // Dorsal ridge caps (nose -> dorsal -> side)
    0.04, 0.14, 0.06,  0.04, 0.14, -0.06, -0.30, 0.0, 0.0,
    0.45, 0.0, 0.0,    0.04, 0.14, -0.06,  0.04, 0.14, 0.06,
    // Forked tail fins (2 crisp triangles)
    -0.26, 0.0, 0.0,  -0.56, 0.17, 0.0,   -0.44, 0.0, 0.0,
    -0.26, 0.0, 0.0,  -0.44, 0.0, 0.0,    -0.56, -0.17, 0.0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Stylized translucent drifting underwater jellyfish geometry (~136 tris):
 * - Scalloped umbrella bell dome (y in [0, 0.56])
 * - Glowing inner oral-arm core (y in [-0.28, 0.34])
 * - 4 graceful multi-segment ribbon tentacles hanging below (y in [-1.15, 0.02])
 *   Vertex color channels encode: R = bell(1)/tentacle(0), G = tentacle progress 0..1, B = radial rib.
 */
export function createJellyfishGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1) Scalloped bell dome (10 radial x 5 elevation rings)
  const radSegs = 10;
  const ringSegs = 5;
  const bellVerts: number[] = [];
  const bellCols: number[] = [];
  const ringPts: Array<Array<[number, number, number, number]>> = [];

  for (let r = 0; r <= ringSegs; r++) {
    const t = r / ringSegs; // 0=apex, 1=rim
    const phi = t * Math.PI * 0.56;
    const baseRad = Math.sin(phi) * 0.56;
    const baseY = Math.cos(phi) * 0.48 + 0.06;
    const row: Array<[number, number, number, number]> = [];
    for (let s = 0; s <= radSegs; s++) {
      const th = (s / radSegs) * Math.PI * 2;
      const scallop = 1.0 + Math.sin(th * 5.0) * 0.075 * t * t;
      const rad = baseRad * scallop;
      const y = baseY - Math.cos(th * 5.0) * 0.025 * t * t;
      const rib = 0.5 + 0.5 * Math.cos(th * 5.0);
      row.push([Math.cos(th) * rad, y, Math.sin(th) * rad, rib]);
    }
    ringPts.push(row);
  }

  for (let r = 0; r < ringSegs; r++) {
    for (let s = 0; s < radSegs; s++) {
      const a = ringPts[r][s];
      const b = ringPts[r + 1][s];
      const c = ringPts[r + 1][s + 1];
      const d = ringPts[r][s + 1];
      const t0 = r / ringSegs;
      const t1 = (r + 1) / ringSegs;
      bellVerts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      bellCols.push(1.0, t0, a[3], 1.0, t1, b[3], 1.0, t1, c[3]);
      bellVerts.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
      bellCols.push(1.0, t0, a[3], 1.0, t1, c[3], 1.0, t0, d[3]);
    }
  }
  const bellGeo = new THREE.BufferGeometry();
  bellGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bellVerts), 3));
  bellGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bellCols), 3));
  bellGeo.computeVertexNormals();
  parts.push(bellGeo);

  // 2) 4 segmented trailing ribbon tentacles (5 segments each = 40 tris total)
  const tentVerts: number[] = [];
  const tentCols: number[] = [];
  const tSegs = 5;
  for (let k = 0; k < 4; k++) {
    const ang = (k / 4) * Math.PI * 2 + 0.35;
    const attachR = k % 2 === 0 ? 0.14 : 0.24;
    const len = k % 2 === 0 ? 1.18 : 0.96;
    const ox = Math.cos(ang) * attachR;
    const oz = Math.sin(ang) * attachR;
    const tx = -Math.sin(ang);
    const tz = Math.cos(ang);

    for (let s = 0; s < tSegs; s++) {
      const f0 = s / tSegs;
      const f1 = (s + 1) / tSegs;
      const y0 = 0.08 - f0 * len;
      const y1 = 0.08 - f1 * len;
      const w0 = 0.044 * (1 - f0 * 0.72);
      const w1 = 0.044 * (1 - f1 * 0.72);
      const cur0 = Math.sin(f0 * Math.PI * 1.4 + k) * 0.06;
      const cur1 = Math.sin(f1 * Math.PI * 1.4 + k) * 0.06;
      const cx0 = ox + Math.cos(ang) * cur0;
      const cz0 = oz + Math.sin(ang) * cur0;
      const cx1 = ox + Math.cos(ang) * cur1;
      const cz1 = oz + Math.sin(ang) * cur1;

      const p0x = cx0 - tx * w0;
      const p0z = cz0 - tz * w0;
      const p1x = cx0 + tx * w0;
      const p1z = cz0 + tz * w0;
      const p2x = cx1 + tx * w1;
      const p2z = cz1 + tz * w1;
      const p3x = cx1 - tx * w1;
      const p3z = cz1 - tz * w1;

      tentVerts.push(p0x, y0, p0z, p1x, y0, p1z, p2x, y1, p2z);
      tentCols.push(0.0, f0, 0.5, 0.0, f0, 0.5, 0.0, f1, 0.5);
      tentVerts.push(p0x, y0, p0z, p2x, y1, p2z, p3x, y1, p3z);
      tentCols.push(0.0, f0, 0.5, 0.0, f1, 0.5, 0.0, f1, 0.5);
    }
  }
  const tentGeo = new THREE.BufferGeometry();
  tentGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tentVerts), 3));
  tentGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(tentCols), 3));
  tentGeo.computeVertexNormals();
  parts.push(tentGeo);

  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Slender 6-segment suspended drifting algae/kelp ribbon (~12 tris).
 * UV.x = across width (0..1), UV.y = along ribbon length (0..1) for traveling S-wave shader deformation.
 */
export function createAlgaeRibbonGeometry(): THREE.BufferGeometry {
  const segs = 6;
  const verts: number[] = [];
  const uvs: number[] = [];
  for (let s = 0; s < segs; s++) {
    const t0 = s / segs;
    const t1 = (s + 1) / segs;
    const x0 = (t0 - 0.5) * 1.0;
    const x1 = (t1 - 0.5) * 1.0;
    // Taper gently at both tips
    const hw0 = Math.sin(t0 * Math.PI) * 0.5 + 0.08;
    const hw1 = Math.sin(t1 * Math.PI) * 0.5 + 0.08;
    const y0 = Math.sin(t0 * Math.PI * 1.5) * 0.08;
    const y1 = Math.sin(t1 * Math.PI * 1.5) * 0.08;

    verts.push(x0, y0 - hw0, 0, x1, y1 - hw1, 0, x1, y1 + hw1, 0);
    uvs.push(0, t0, 0, t1, 1, t1);
    verts.push(x0, y0 - hw0, 0, x1, y1 + hw1, 0, x0, y0 + hw0, 0);
    uvs.push(0, t0, 1, t1, 1, t0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geo.computeVertexNormals();
  return geo;
}
