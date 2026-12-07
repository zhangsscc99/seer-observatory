// Permanent non-GLB stylized geometry helpers for Ocean Star · Coral Shoal:
// beveled coastal boulders, swaying grass & seagrass tufts, small reef corals,
// seabed pebbles, fish silhouettes, and vertex-color / merge utilities.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../../game/rng.ts';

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

/** 3 distinct beveled stylized lavender-grey boulders matching REF5/REF6 sculpted rock blocks. */
export function createBoulderGeometry(variant: number): THREE.BufferGeometry {
  const rng = mulberry32(900 + variant * 137);
  // Detail 2 icosahedron gives cleaner beveled rock planes & rounded chamfers (REF5/REF6 3D volume)
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  const cache = new Map<string, [number, number, number]>();
  const sx = 1.06 + (variant === 1 ? 0.24 : variant === 2 ? -0.10 : 0.08);
  const sy = 0.66 + (variant === 2 ? 0.20 : 0.0);
  const sz = 0.96 + (variant === 0 ? 0.14 : -0.06);

  // Subtle planar cleavage directions for sculpted anime rock strata (beveled, never spiky!)
  const planes: Array<[number, number, number, number]> = [
    [0.65, 0.72, 0.24, 0.76 + (variant % 2) * 0.06],
    [-0.62, 0.68, 0.38, 0.78],
    [0.18, 0.76, -0.62, 0.74],
    [-0.25, 0.45, 0.85, 0.82],
    [0.82, 0.28, -0.48, 0.84],
  ];

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    let mapped = cache.get(key);
    if (!mapped) {
      let rx = x;
      let ry = y;
      let rz = z;
      // Softly bevel vertices against cleavage planes for clean Genshin/REF6 rock facets
      for (const [px, py, pz, lim] of planes) {
        const d = rx * px + ry * py + rz * pz;
        if (d > lim) {
          const push = (d - lim) * 0.62;
          rx -= px * push;
          ry -= py * push;
          rz -= pz * push;
        }
      }
      const n = 0.93 + rng() * 0.14;
      let fy = ry < -0.22 ? -0.34 + (ry + 0.22) * 0.16 : ry;
      if (fy > 0.62) fy = 0.62 + (fy - 0.62) * 0.52;
      mapped = [rx * sx * n, (fy + 0.34) * sy * n, rz * sz * n];
      cache.set(key, mapped);
    }
    pos.setXYZ(i, mapped[0], mapped[1], mapped[2]);
  }
  geo.computeVertexNormals();
  const g = geo.toNonIndexed();
  g.computeVertexNormals();
  return paintVerticalGradient(g, 0x5c5c86, 0xc8c8df, 0, 1.05);
}

/** Small smooth-beveled seabed pebbles for wet-sand grounding & tidal drift density. */
export function createPebbleGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.18, 1);
  geo.scale(1.28, 0.48, 0.96);
  geo.translate(0, 0.045, 0);
  geo.computeVertexNormals();
  const g = geo.toNonIndexed();
  return paintVerticalGradient(g, 0x425e98, 0xc2defa, 0, 0.15);
}

/** Stylized swaying underwater coastal grass / moss tuft bordering rocks & sand edges (REF5/REF6). */
export function createGrassTuftGeometry(bladeCount = 10, height = 0.54): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < bladeCount; i++) {
    const a = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.28;
    const h = height * (0.68 + (i % 3) * 0.22);
    const w = 0.078;
    const blade = new THREE.BufferGeometry();
    const lean = 0.20 + (i % 2) * 0.15;
    const verts = new Float32Array([
      -w, 0, 0,
      w, 0, 0,
      w * 0.58, h * 0.55, lean * 0.38,
      -w, 0, 0,
      w * 0.58, h * 0.55, lean * 0.38,
      -w * 0.58, h * 0.55, lean * 0.38,
      -w * 0.58, h * 0.55, lean * 0.38,
      w * 0.58, h * 0.55, lean * 0.38,
      0, h, lean,
    ]);
    blade.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    blade.rotateY(a);
    blade.translate(Math.cos(a) * 0.12, -0.02, Math.sin(a) * 0.12);
    blade.computeVertexNormals();
    parts.push(blade);
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0x486e22, 0xb4dc4a, 0, height);
}

/** Taller multi-segmented undulating underwater seagrass / kelp ribbon cluster (REF5/REF6). */
export function createSeagrassBladeGeometry(ribbonCount = 6, height = 1.05): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const segs = 4;
  for (let i = 0; i < ribbonCount; i++) {
    const angle = (i / ribbonCount) * Math.PI * 2 + (i % 2) * 0.35;
    const h = height * (0.72 + (i % 3) * 0.18);
    const w0 = 0.088;
    const curve = 0.22 + (i % 2) * 0.12;
    const verts: number[] = [];
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const y0 = t0 * h;
      const y1 = t1 * h;
      const hw0 = w0 * (1 - t0 * 0.85);
      const hw1 = w0 * (1 - t1 * 0.85);
      const z0 = Math.sin(t0 * Math.PI * 0.9) * curve;
      const z1 = Math.sin(t1 * Math.PI * 0.9) * curve;
      verts.push(-hw0, y0, z0, hw0, y0, z0, hw1, y1, z1);
      if (s < segs - 1) {
        verts.push(-hw0, y0, z0, hw1, y1, z1, -hw1, y1, z1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
    g.rotateY(angle);
    g.translate(Math.cos(angle) * 0.14, -0.02, Math.sin(angle) * 0.14);
    g.computeVertexNormals();
    parts.push(g);
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0x2c6638, 0x86c85c, 0, height);
}

/**
 * 4 stylized small seabed coral cluster geometries (branching fan, antler buds, reef polyps, tubes)
 * to boost reef detail density around rock bases & margins without adding draw calls.
 */
export function createSmallCoralGeometry(variant: number): THREE.BufferGeometry {
  const rng = mulberry32(3100 + variant * 71);
  const parts: THREE.BufferGeometry[] = [];
  const branches = variant === 3 ? 5 : 6;

  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + rng() * 0.35;
    const tilt = 0.24 + rng() * 0.34;
    const h = (variant === 2 ? 0.42 : 0.56) * (0.7 + rng() * 0.48);
    const rBot = variant === 3 ? 0.085 : 0.068;
    const rTop = variant === 3 ? 0.072 : 0.042;

    const stem = new THREE.CylinderGeometry(rTop, rBot, h, 7, 1);
    stem.translate(0, h * 0.5, 0);

    // Rounded coral bulb tip (or flared cup for tube coral variant 3)
    const tip =
      variant === 3
        ? new THREE.CylinderGeometry(rTop * 1.35, rTop * 0.9, 0.08, 7)
        : new THREE.SphereGeometry(rTop * 1.45, 7, 6);
    tip.translate(0, h, 0);

    const branch = safeMerge([stem, tip], false);
    stem.dispose();
    tip.dispose();
    branch.rotateZ(tilt);
    branch.rotateY(a);
    branch.translate(Math.cos(a) * 0.06, -0.02, Math.sin(a) * 0.06);
    parts.push(branch);
  }

  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  const botCols = [0x8e3866, 0x5c3688, 0x9c4824, 0x1c668e];
  const topCols = [0xffb4d2, 0xe8b4ff, 0xffd088, 0x96f6ff];
  return paintVerticalGradient(merged, botCols[variant % 4], topCols[variant % 4], 0, 0.72);
}

/** Stylized scallop seashell fallback (used only if CC0 lambis_shell.glb fetch is unavailable). */
export function createSeashellFallbackGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  geo.scale(1.25, 0.45, 1.0);
  const g = geo.toNonIndexed();
  g.computeVertexNormals();
  return paintVerticalGradient(g, 0xb89c86, 0xfff0df, 0, 0.14);
}

/** Streamlined underwater fish silhouette geometry (for distant swimming fish schools in REF5/REF6). */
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
