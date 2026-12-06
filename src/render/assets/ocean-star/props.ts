// Modular procedural prop geometries for Ocean Star · Coral Shoal.
// Clean faceted stylized rocks, plump branching corals, pastel mushrooms, crystals & coastal foliage.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../../game/rng.ts';

/** Add uniform or vertical-gradient vertex colors to a non-indexed geometry */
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

/** Normalize a list of BufferGeometries (non-indexed, matching attributes) and merge into one */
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

/** Create a stylized curved tapered coral branch using TubeGeometry + rounded tip */
export function makeCoralArm(
  pts: Array<[number, number, number]>,
  radiusBase: number,
  radiusTip: number,
  tubularSegs = 10,
  radialSegs = 7,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const tube = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
  const pos = tube.attributes.position;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, center);
    // Slight organic swell near the rounded tip (classic cartoon coral silhouette)
    const r = radiusBase * (1 - t) + radiusTip * t + Math.sin(t * Math.PI) * radiusTip * 0.18;
    for (let j = 0; j <= radialSegs; j++) {
      const idx = i * (radialSegs + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(center).multiplyScalar(r).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  tube.computeVertexNormals();

  // Rounded cap at tip
  const tip = curve.getPointAt(1);
  const cap = new THREE.SphereGeometry(radiusTip * 1.08, 7, 6);
  cap.translate(tip.x, tip.y, tip.z);

  return safeMerge([tube, cap], true);
}

/** 3 distinct angular faceted stylized boulders */
export function createBoulderGeometry(variant: number): THREE.BufferGeometry {
  const rng = mulberry32(900 + variant * 137);
  const geo = new THREE.DodecahedronGeometry(1.0, 1);
  const pos = geo.attributes.position;
  // Quantize vertices by position so shared corners move identically (watertight!)
  const cache = new Map<string, [number, number, number]>();
  const sx = 1.0 + (variant === 1 ? 0.25 : variant === 2 ? -0.15 : 0.05);
  const sy = 0.72 + (variant === 2 ? 0.22 : 0.0);
  const sz = 0.92 + (variant === 0 ? 0.15 : -0.1);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    let mapped = cache.get(key);
    if (!mapped) {
      const n = 0.84 + rng() * 0.3;
      // Flatten underside so rocks sit solidly in sand
      const fy = y < -0.2 ? -0.35 + (y + 0.2) * 0.2 : y;
      mapped = [x * sx * n, (fy + 0.35) * sy * n, z * sz * n];
      cache.set(key, mapped);
    }
    pos.setXYZ(i, mapped[0], mapped[1], mapped[2]);
  }
  const g = geo.toNonIndexed();
  g.computeVertexNormals();
  return paintVerticalGradient(g, 0x8690aa, 0xffffff, 0, 1.3);
}

/** Plump stylized branching coral cluster (for pink & purple corals) */
export function createBranchCoralGeometry(variant: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const arms: Array<Array<[number, number, number]>> =
    variant === 0
      ? [
          [[0, 0, 0], [-0.12, 0.55, 0.05], [-0.32, 1.15, 0.1], [-0.42, 1.55, 0.06]],
          [[0, 0, 0], [0.06, 0.65, -0.04], [0.02, 1.35, -0.06], [0.08, 1.82, -0.02]],
          [[0, 0, 0], [0.18, 0.5, 0.08], [0.42, 1.05, 0.14], [0.56, 1.42, 0.12]],
          [[0, 0.45, 0], [-0.08, 0.85, -0.22], [-0.18, 1.32, -0.34]],
          [[0, 0.5, 0], [0.22, 0.88, -0.18], [0.36, 1.28, -0.28]],
          [[-0.18, 0.72, 0.06], [-0.52, 0.96, 0.2], [-0.64, 1.18, 0.24]],
        ]
      : [
          [[0, 0, 0], [-0.2, 0.45, 0.08], [-0.45, 0.95, 0.16], [-0.52, 1.28, 0.14]],
          [[0, 0, 0], [0.0, 0.58, 0.0], [-0.06, 1.15, 0.04], [-0.02, 1.56, 0.02]],
          [[0, 0, 0], [0.22, 0.48, -0.05], [0.48, 0.98, -0.12], [0.58, 1.32, -0.1]],
          [[0, 0.35, 0], [0.06, 0.78, 0.26], [0.14, 1.12, 0.42]],
          [[0, 0.4, 0], [-0.14, 0.78, -0.24], [-0.26, 1.16, -0.38]],
        ];

  for (let i = 0; i < arms.length; i++) {
    parts.push(makeCoralArm(arms[i], i < 3 ? 0.15 : 0.11, i < 3 ? 0.1 : 0.08, 8, 6));
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0xd4a4c0, 0xffffff, 0, 1.7);
}

/** Small spiky orange-red coral tuft */
export function createSpikyTuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (i % 2) * 0.25;
    const tilt = 0.22 + (i % 3) * 0.18;
    const h = 0.65 + (i % 3) * 0.28;
    const arm = makeCoralArm(
      [
        [0, 0, 0],
        [Math.cos(a) * tilt * 0.5, h * 0.55, Math.sin(a) * tilt * 0.5],
        [Math.cos(a) * tilt, h, Math.sin(a) * tilt],
      ],
      0.085,
      0.045,
      6,
      5,
    );
    parts.push(arm);
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0xc86a40, 0xffe4a8, 0, 1.1);
}

/** Pastel coral mushroom cluster (returns cap & stem geometries separately for clean two-tone cel shading) */
export function createMushroomClusterGeometries(variant: number): {
  caps: THREE.BufferGeometry;
  stems: THREE.BufferGeometry;
} {
  const specs: Array<[number, number, number, number]> =
    variant === 0
      ? [
          [0, 0, 0.36, 0.42],
          [0.34, 0.18, 0.22, 0.28],
          [-0.28, 0.22, 0.2, 0.24],
        ]
      : variant === 1
        ? [
            [0, 0, 0.3, 0.34],
            [-0.24, -0.16, 0.18, 0.22],
            [0.26, -0.12, 0.16, 0.2],
          ]
        : [
            [-0.22, 0.04, 0.18, 0.26],
            [0.08, -0.12, 0.14, 0.2],
            [0.28, 0.1, 0.19, 0.27],
          ];

  const capList: THREE.BufferGeometry[] = [];
  const stemList: THREE.BufferGeometry[] = [];
  for (const [x, z, capR, h] of specs) {
    const stem = new THREE.CylinderGeometry(capR * 0.24, capR * 0.34, h, 7);
    stem.translate(x, h * 0.5, z);
    stemList.push(stem);

    // Flat-bottomed plump dome cap
    const cap = new THREE.SphereGeometry(capR, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.58);
    cap.scale(1.0, 0.58, 1.0);
    cap.translate(x, h * 0.88, z);
    capList.push(cap);
  }
  const caps = safeMerge(capList, false);
  const stems = safeMerge(stemList, false);
  for (const g of [...capList, ...stemList]) g.dispose();
  return { caps, stems };
}

/** Faceted glowing crystal prism cluster (used for cave pink crystal & clearing cyan crystals) */
export function createCrystalClusterGeometry(scale = 1.0): THREE.BufferGeometry {
  const specs: Array<[number, number, number, number, number, number]> = [
    [0, 0, 0.22, 1.25, 0.04, 0.05],
    [-0.22, 0.08, 0.16, 0.86, 0.24, -0.28],
    [0.24, -0.06, 0.15, 0.78, -0.22, 0.26],
    [0.06, 0.2, 0.13, 0.62, 0.28, 0.18],
    [-0.12, -0.18, 0.12, 0.55, -0.25, -0.2],
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z, r, h, rx, rz] of specs) {
    const shaftH = h * 0.72;
    const tipH = h * 0.28;
    const shaft = new THREE.CylinderGeometry(r * 0.78, r, shaftH, 5);
    shaft.translate(0, shaftH * 0.5, 0);
    const tip = new THREE.ConeGeometry(r * 0.78, tipH, 5);
    tip.translate(0, shaftH + tipH * 0.5, 0);
    const shard = safeMerge([shaft, tip], false);
    shaft.dispose();
    tip.dispose();
    shard.rotateX(rx);
    shard.rotateZ(rz);
    shard.translate(x, 0, z);
    shard.scale(scale, scale, scale);
    parts.push(shard);
  }
  const merged = safeMerge(parts, false);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

/** Stylized curved coastal grass / yellow-green mini-tuft */
export function createGrassTuftGeometry(bladeCount = 7, height = 0.52): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < bladeCount; i++) {
    const a = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.28;
    const h = height * (0.7 + (i % 3) * 0.18);
    const w = 0.09;
    const blade = new THREE.BufferGeometry();
    const lean = 0.22 + (i % 2) * 0.12;
    const verts = new Float32Array([
      -w, 0, 0,
      w, 0, 0,
      w * 0.6, h * 0.55, lean * 0.35,
      -w, 0, 0,
      w * 0.6, h * 0.55, lean * 0.35,
      -w * 0.6, h * 0.55, lean * 0.35,
      -w * 0.6, h * 0.55, lean * 0.35,
      w * 0.6, h * 0.55, lean * 0.35,
      0, h, lean,
    ]);
    blade.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    blade.rotateY(a);
    blade.translate(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12);
    blade.computeVertexNormals();
    parts.push(blade);
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0x629632, 0xe6f878, 0, height);
}

/** Tall spiky teal sea-agave crown (ref4 bottom-left & top-right above cave) */
export function createAgaveTuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blades = 9;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const h = 1.25 + (i % 3) * 0.38;
    const w = 0.17;
    const lean = 0.42 + (i % 2) * 0.22;
    const blade = new THREE.BufferGeometry();
    const verts = new Float32Array([
      -w, 0, 0,
      w, 0, 0,
      w * 0.55, h * 0.55, lean * 0.3,
      -w, 0, 0,
      w * 0.55, h * 0.55, lean * 0.3,
      -w * 0.55, h * 0.55, lean * 0.3,
      -w * 0.55, h * 0.55, lean * 0.3,
      w * 0.55, h * 0.55, lean * 0.3,
      0, h, lean,
    ]);
    blade.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    blade.rotateY(a);
    blade.translate(Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14);
    blade.computeVertexNormals();
    parts.push(blade);
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0x1e6b78, 0x76ece0, 0, 1.8);
}
