// Permanent non-GLB stylized geometry helpers for Ocean Star · Coral Shoal:
// faceted lavender-grey coastal boulders, coastal grass/moss tufts, scattered pebbles,
// and vertex-color / merge utilities. (Zero placeholder geometry for GLB assets.)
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

/** 3 distinct angular faceted stylized lavender-grey boulders matching REF1 foreground rocks. */
export function createBoulderGeometry(variant: number): THREE.BufferGeometry {
  const rng = mulberry32(900 + variant * 137);
  const geo = new THREE.IcosahedronGeometry(1.0, 1);
  const pos = geo.attributes.position;
  const cache = new Map<string, [number, number, number]>();
  const sx = 1.05 + (variant === 1 ? 0.24 : variant === 2 ? -0.12 : 0.06);
  const sy = 0.66 + (variant === 2 ? 0.2 : 0.0);
  const sz = 0.94 + (variant === 0 ? 0.14 : -0.08);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    let mapped = cache.get(key);
    if (!mapped) {
      const n = 0.86 + rng() * 0.26;
      // Flatten underside so rocks embed cleanly into sand; bevel upper shoulder for sunlit facet
      let fy = y < -0.18 ? -0.34 + (y + 0.18) * 0.18 : y;
      if (fy > 0.58) fy = 0.58 + (fy - 0.58) * 0.55;
      mapped = [x * sx * n, (fy + 0.34) * sy * n, z * sz * n];
      cache.set(key, mapped);
    }
    pos.setXYZ(i, mapped[0], mapped[1], mapped[2]);
  }
  const g = geo.toNonIndexed();
  g.computeVertexNormals();
  return paintVerticalGradient(g, 0x3a528c, 0xc8e4ff, 0, 1.1);
}

/** Small rounded seabed pebbles for wet-sand grounding & element density. */
export function createPebbleGeometry(): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(0.18, 0);
  geo.scale(1.25, 0.52, 0.95);
  geo.translate(0, 0.04, 0);
  const g = geo.toNonIndexed();
  g.computeVertexNormals();
  return paintVerticalGradient(g, 0x425e98, 0xbcd8f8, 0, 0.16);
}

/** Stylized swaying underwater seagrass tuft bordering rocks & sand edges (REF5/REF6). */
export function createGrassTuftGeometry(bladeCount = 8, height = 0.52): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < bladeCount; i++) {
    const a = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.26;
    const h = height * (0.7 + (i % 3) * 0.2);
    const w = 0.082;
    const blade = new THREE.BufferGeometry();
    const lean = 0.22 + (i % 2) * 0.14;
    const verts = new Float32Array([
      -w, 0, 0,
      w, 0, 0,
      w * 0.58, h * 0.55, lean * 0.36,
      -w, 0, 0,
      w * 0.58, h * 0.55, lean * 0.36,
      -w * 0.58, h * 0.55, lean * 0.36,
      -w * 0.58, h * 0.55, lean * 0.36,
      w * 0.58, h * 0.55, lean * 0.36,
      0, h, lean,
    ]);
    blade.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    blade.rotateY(a);
    blade.translate(Math.cos(a) * 0.11, -0.02, Math.sin(a) * 0.11);
    blade.computeVertexNormals();
    parts.push(blade);
  }
  const merged = safeMerge(parts, true);
  for (const p of parts) p.dispose();
  return paintVerticalGradient(merged, 0x26745a, 0x8ae89c, 0, height);
}

/** Streamlined underwater fish silhouette geometry (for distant swimming fish schools in REF5/REF6). */
export function createFishSilhouetteGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Head at +X, forked tail at -X (facing +X in local space)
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
