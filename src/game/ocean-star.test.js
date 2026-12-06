// src/game/ocean-star.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// src/game/rng.ts
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
var clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

// src/game/ocean-star.ts
var REQUIRED_ANCHORS = [
  "pitted-cliff",
  "emblem-slab",
  "orange-coral",
  "sandstone-terrace",
  "cave-opening",
  "blob-coral",
  "starfish",
  "ridge-backdrop"
];
var OCEAN_STAR = {
  id: "ocean-star",
  title: "\u6D77\u6D0B\u661F \xB7 \u73CA\u745A\u6D45\u6EE9",
  spawn: { x: 0.4, y: 0, z: 5, heading: Math.PI },
  playerRadius: 0.42,
  playerHeight: 1.35,
  walkSpeed: 4.8,
  runSpeed: 7.4,
  maxStepHeight: 0.45,
  minSafeY: -0.3,
  /** Outer evaluation box for flood-fill leak detection (must never be reached) */
  enclosureBox: { minX: -19, maxX: 20, minZ: -20, maxZ: 15 },
  /** Representative waypoints for the 3 interconnected playable zones */
  zoneWaypoints: {
    "left-cliff": { x: -4.2, z: 0.5 },
    "center-path": { x: 0.2, z: -2 },
    "right-terrace": { x: 6.4, z: -4.2 }
  }
};
function terrainHeightAt(x, z) {
  const gentleWave = 0.07 * Math.sin(x * 0.24 + 0.5) * Math.cos(z * 0.22 - 0.3) + 0.04 * Math.sin((x - z) * 0.38);
  const northRise = clamp((-z - 4) / 14, 0, 1) * 0.32;
  const eastRise = clamp((x - 4.5) / 11, 0, 1) * 0.26;
  const pathDist = Math.abs(x - (-0.4 + 0.14 * z));
  const pathFlatten = clamp(1 - pathDist / 5, 0, 1);
  const raw = 0.04 + gentleWave * (1 - 0.45 * pathFlatten) + northRise + eastRise * 0.7;
  return Math.max(0, raw);
}
function zoneAt(x, z) {
  if (x <= -2.6) return "left-cliff";
  if (x >= 4 || x >= 2.8 && z <= -3.5) return "right-terrace";
  return "center-path";
}
function pointInOrientedBox(x, z, cx, cz, halfX, halfZ, rotY, pad = 0) {
  const dx = x - cx;
  const dz = z - cz;
  const c = Math.cos(-rotY);
  const s = Math.sin(-rotY);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) <= halfX + pad && Math.abs(lz) <= halfZ + pad;
}
function supportHeightAt(x, z, world2) {
  let y = terrainHeightAt(x, z);
  for (const st of world2.steps) {
    if (pointInOrientedBox(x, z, st.cx, st.cz, st.halfX, st.halfZ, st.rotY, 0.04)) {
      if (st.topY > y) y = st.topY;
    }
  }
  return y;
}
function overlapsCollider(x, z, y, r, world2) {
  const topY = y + OCEAN_STAR.playerHeight;
  for (const col of world2.colliders) {
    if (topY <= col.minY + 0.05 || y >= col.maxY - 0.05) continue;
    if (col.kind === "cylinder") {
      const dx = x - col.x;
      const dz = z - col.z;
      const rr = col.radius + r;
      if (dx * dx + dz * dz < rr * rr) return true;
    } else {
      const dx = x - col.cx;
      const dz = z - col.cz;
      const c = Math.cos(-col.rotY);
      const s = Math.sin(-col.rotY);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      const clx = clamp(lx, -col.halfX, col.halfX);
      const clz = clamp(lz, -col.halfZ, col.halfZ);
      const ex = lx - clx;
      const ez = lz - clz;
      if (ex * ex + ez * ez < r * r) return true;
    }
  }
  return false;
}
function resolveCollisions(x, z, y, r, world2) {
  let px = x;
  let pz = z;
  let collided = false;
  const topY = y + OCEAN_STAR.playerHeight;
  for (let pass = 0; pass < 3; pass++) {
    for (const col of world2.colliders) {
      if (topY <= col.minY + 0.05 || y >= col.maxY - 0.05) continue;
      if (col.kind === "cylinder") {
        const dx = px - col.x;
        const dz = pz - col.z;
        const dist = Math.hypot(dx, dz);
        const minDist = col.radius + r;
        if (dist < minDist) {
          collided = true;
          const nx = dist > 1e-5 ? dx / dist : 1;
          const nz = dist > 1e-5 ? dz / dist : 0;
          px = col.x + nx * minDist;
          pz = col.z + nz * minDist;
        }
      } else {
        const dx = px - col.cx;
        const dz = pz - col.cz;
        const c = Math.cos(-col.rotY);
        const s = Math.sin(-col.rotY);
        const lx = dx * c - dz * s;
        const lz = dx * s + dz * c;
        const clx = clamp(lx, -col.halfX, col.halfX);
        const clz = clamp(lz, -col.halfZ, col.halfZ);
        let ex = lx - clx;
        let ez = lz - clz;
        const dist = Math.hypot(ex, ez);
        if (dist < r) {
          collided = true;
          if (dist > 1e-5) {
            const push = r - dist;
            ex = ex / dist * push;
            ez = ez / dist * push;
          } else {
            const ox = col.halfX - Math.abs(lx) + r;
            const oz = col.halfZ - Math.abs(lz) + r;
            if (ox < oz) {
              ex = lx >= 0 ? ox : -ox;
              ez = 0;
            } else {
              ex = 0;
              ez = lz >= 0 ? oz : -oz;
            }
          }
          const wc = Math.cos(col.rotY);
          const ws = Math.sin(col.rotY);
          px += ex * wc - ez * ws;
          pz += ex * ws + ez * wc;
        }
      }
    }
  }
  return { x: px, z: pz, collided };
}
function buildOceanStarWorld() {
  const placements = [];
  const colliders = [];
  const steps = [];
  const anchors = {};
  let pSeq = 0;
  let cSeq = 0;
  const nextPid = (prefix) => `${prefix}-${++pSeq}`;
  const nextCid = (prefix) => `col-${prefix}-${++cSeq}`;
  const addPlacement = (p, customId) => {
    const full = { ...p, id: customId ?? nextPid(p.kind) };
    placements.push(full);
    return full;
  };
  const addCyl = (placementId, x, z, radius, minY = -1, maxY = 12) => {
    colliders.push({ kind: "cylinder", id: nextCid("cyl"), placementId, x, z, radius, minY, maxY });
  };
  const addBox = (placementId, cx, cz, halfX, halfZ, rotY = 0, minY = -1, maxY = 12) => {
    colliders.push({ kind: "box", id: nextCid("box"), placementId, cx, cz, halfX, halfZ, rotY, minY, maxY });
  };
  const pittedCliff = addPlacement(
    {
      name: "pitted-cliff",
      anchor: "pitted-cliff",
      kind: "pitted-cliff",
      variant: 0,
      role: "solid",
      pos: { x: -11.8, y: -0.2, z: -1.6 },
      rotY: 0.18,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 11.4, y: 11.8, z: 13.6 }
    },
    "anchor-pitted-cliff"
  );
  addCyl(pittedCliff.id, -11.4, -4.8, 4.5, -1, 12);
  addCyl(pittedCliff.id, -11.2, -1.2, 4.9, -1, 12);
  addCyl(pittedCliff.id, -10.8, 2.6, 4.4, -1, 12);
  addCyl(pittedCliff.id, -10.2, 5.8, 3.6, -1, 10);
  anchors["pitted-cliff"] = {
    name: "pitted-cliff",
    placementId: pittedCliff.id,
    pos: pittedCliff.pos,
    size: pittedCliff.size,
    zone: "left-cliff"
  };
  const emblemSlab = addPlacement(
    {
      name: "emblem-slab",
      anchor: "emblem-slab",
      kind: "emblem-slab",
      variant: 0,
      role: "solid",
      pos: { x: -5.3, y: terrainHeightAt(-5.3, 4.4), z: 4.4 },
      rotY: 0.34,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 2, y: 3.3, z: 1.3 }
    },
    "anchor-emblem-slab"
  );
  addCyl(emblemSlab.id, -5.3, 4.4, 0.95, -0.5, 3.6);
  anchors["emblem-slab"] = {
    name: "emblem-slab",
    placementId: emblemSlab.id,
    pos: emblemSlab.pos,
    size: emblemSlab.size,
    zone: "left-cliff"
  };
  const orangeCoral = addPlacement(
    {
      name: "orange-coral",
      anchor: "orange-coral",
      kind: "orange-coral",
      variant: 0,
      role: "solid",
      pos: { x: -1.4, y: terrainHeightAt(-1.4, -12.6), z: -12.6 },
      rotY: 0.12,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 5.4, y: 7, z: 4.2 }
    },
    "anchor-orange-coral"
  );
  addCyl(orangeCoral.id, -1.4, -12.6, 2.2, -0.5, 7.5);
  anchors["orange-coral"] = {
    name: "orange-coral",
    placementId: orangeCoral.id,
    pos: orangeCoral.pos,
    size: orangeCoral.size,
    zone: "center-path"
  };
  const sandstoneTerrace = addPlacement(
    {
      name: "sandstone-terrace",
      anchor: "sandstone-terrace",
      kind: "sandstone-terrace",
      variant: 0,
      role: "hybrid",
      pos: { x: 7.4, y: 0, z: -9.8 },
      rotY: -0.44,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 9.6, y: 6.4, z: 10.4 }
    },
    "anchor-sandstone-terrace"
  );
  steps.push(
    { id: "step-terrace-1", tag: "terrace-step", cx: 5.2, cz: -7, halfX: 2.6, halfZ: 1.4, rotY: -0.44, topY: 0.36 },
    { id: "step-terrace-2", tag: "terrace-step", cx: 6.1, cz: -8.3, halfX: 2.5, halfZ: 1.3, rotY: -0.44, topY: 0.7 },
    { id: "step-terrace-3", tag: "terrace-step", cx: 7, cz: -9.6, halfX: 2.4, halfZ: 1.3, rotY: -0.44, topY: 1.04 }
  );
  addBox(sandstoneTerrace.id, 8.8, -11.6, 4.6, 2.2, -0.44, -0.5, 7.2);
  addBox(sandstoneTerrace.id, 4.2, -13.2, 3.8, 2, -0.22, -0.5, 5.5);
  anchors["sandstone-terrace"] = {
    name: "sandstone-terrace",
    placementId: sandstoneTerrace.id,
    pos: sandstoneTerrace.pos,
    size: sandstoneTerrace.size,
    zone: "right-terrace"
  };
  const caveOpening = addPlacement(
    {
      name: "cave-opening",
      anchor: "cave-opening",
      kind: "cave-opening",
      variant: 0,
      role: "hybrid",
      pos: { x: 12.6, y: 0.15, z: -2.8 },
      rotY: -0.32,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 8.2, y: 6, z: 8.6 }
    },
    "anchor-cave-opening"
  );
  steps.push({
    id: "step-cave-shelf",
    tag: "cave-shelf",
    cx: 8.4,
    cz: -2.4,
    halfX: 2.3,
    halfZ: 2.4,
    rotY: -0.2,
    topY: 0.34
  });
  addCyl(caveOpening.id, 13, -5.6, 3.8, -0.5, 7);
  addCyl(caveOpening.id, 13.6, -2.2, 3.9, -0.5, 7);
  addCyl(caveOpening.id, 13.2, 1.4, 3.8, -0.5, 6.5);
  anchors["cave-opening"] = {
    name: "cave-opening",
    placementId: caveOpening.id,
    pos: caveOpening.pos,
    size: caveOpening.size,
    zone: "right-terrace"
  };
  const blobCoral = addPlacement(
    {
      name: "blob-coral",
      anchor: "blob-coral",
      kind: "blob-coral",
      variant: 0,
      role: "solid",
      pos: { x: 4.9, y: terrainHeightAt(4.9, 5.7), z: 5.7 },
      rotY: -0.45,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 2.4, y: 2.3, z: 2.2 }
    },
    "anchor-blob-coral"
  );
  addCyl(blobCoral.id, 4.9, 5.7, 1.15, -0.5, 2.5);
  anchors["blob-coral"] = {
    name: "blob-coral",
    placementId: blobCoral.id,
    pos: blobCoral.pos,
    size: blobCoral.size,
    zone: "right-terrace"
  };
  const starfish = addPlacement(
    {
      name: "starfish",
      anchor: "starfish",
      kind: "starfish",
      variant: 0,
      role: "deco",
      pos: { x: -1.15, y: terrainHeightAt(-1.15, 5.15) + 0.03, z: 5.15 },
      rotY: 0.42,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 1.15, y: 0.22, z: 1.15 }
    },
    "anchor-starfish"
  );
  anchors["starfish"] = {
    name: "starfish",
    placementId: starfish.id,
    pos: starfish.pos,
    size: starfish.size,
    zone: "center-path"
  };
  const ridgeBackdrop = addPlacement(
    {
      name: "ridge-backdrop",
      anchor: "ridge-backdrop",
      kind: "ridge-backdrop",
      variant: 0,
      role: "backdrop",
      pos: { x: 0, y: -0.6, z: -26.5 },
      rotY: 0,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 72, y: 24, z: 18 }
    },
    "anchor-ridge-backdrop"
  );
  anchors["ridge-backdrop"] = {
    name: "ridge-backdrop",
    placementId: ridgeBackdrop.id,
    pos: ridgeBackdrop.pos,
    size: ridgeBackdrop.size,
    zone: "backdrop"
  };
  const perimeterRocks = [
    // North-west wall (between pitted-cliff and orange-coral)
    { x: -9.8, z: -8.2, sx: 3.4, sy: 2.8, sz: 3.2, rotY: 0.3, blue: true },
    { x: -7.2, z: -10.4, sx: 3.6, sy: 2.5, sz: 3, rotY: -0.4, blue: true },
    { x: -4.4, z: -12, sx: 3.2, sy: 2.1, sz: 2.6, rotY: 0.5 },
    // North-center bridge (behind orange-coral to sandstone-terrace)
    { x: 1.4, z: -13.2, sx: 3, sy: 2.2, sz: 2.6, rotY: -0.3 },
    // East-north gap (between sandstone-terrace and cave-opening)
    { x: 11.4, z: -8.6, sx: 3.6, sy: 3, sz: 3.4, rotY: 0.4, blue: true },
    // East-south wall (south of cave-opening down to foreground right)
    { x: 11.6, z: 4.8, sx: 3.4, sy: 2.2, sz: 3.2, rotY: -0.5 },
    { x: 9.8, z: 7.6, sx: 3.2, sy: 1.8, sz: 2.8, rotY: 0.25 },
    { x: 7.4, z: 9.2, sx: 3.2, sy: 1.5, sz: 2.6, rotY: -0.2 },
    // South foreground coastal boulders (low enough that camera looks cleanly over them!)
    { x: 4.5, z: 9.8, sx: 3.1, sy: 1.25, sz: 2.4, rotY: 0.35 },
    { x: 1.6, z: 10.2, sx: 3, sy: 1.15, sz: 2.3, rotY: -0.4 },
    { x: -1.4, z: 10.2, sx: 3, sy: 1.15, sz: 2.3, rotY: 0.2 },
    { x: -4.4, z: 9.8, sx: 3.1, sy: 1.3, sz: 2.5, rotY: -0.35 },
    { x: -7.2, z: 8.8, sx: 3.2, sy: 1.8, sz: 2.8, rotY: 0.5 },
    { x: -9.4, z: 7.2, sx: 3.2, sy: 2.4, sz: 2.9, rotY: -0.2, blue: true }
  ];
  for (let i = 0; i < perimeterRocks.length; i++) {
    const r = perimeterRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.15;
    const p = addPlacement({
      name: `perimeter-rock-${i + 1}`,
      kind: r.blue ? "boulder-blue" : "boulder-grey",
      variant: i % 3,
      role: "solid",
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.6, y: r.sy * 1.2, z: r.sz * 1.6 }
    });
    addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.78, -1, y + r.sy * 1.4 + 1.5);
  }
  const accentRocks = [
    // Flanking stones beside emblem-slab (ref4 lower-left)
    { x: -6.4, z: 5.2, sx: 1.25, sy: 1.1, sz: 1.15, rotY: 0.5, solid: true },
    { x: -3.2, z: 5.5, sx: 1.65, sy: 0.95, sz: 1.35, rotY: -0.35, solid: true },
    // Lower-center foreground grey rock right of starfish (ref4 bottom center)
    { x: 0.85, z: 7.4, sx: 1.55, sy: 0.85, sz: 1.25, rotY: 0.25, solid: true },
    // Foreground-right rock cluster around blob-coral (ref4 bottom right)
    { x: 6.7, z: 6.4, sx: 1.9, sy: 1.05, sz: 1.5, rotY: -0.4, solid: true },
    { x: 3.4, z: 7.6, sx: 1.7, sy: 0.85, sz: 1.4, rotY: 0.18, solid: true },
    // Low grey rock ledges along left-mid path edge
    { x: -2.4, z: -2.6, sx: 1.15, sy: 0.55, sz: 0.95, rotY: 0.6, solid: false },
    // Mid-right rock shelf accents near cave approach
    { x: 9.8, z: 1.6, sx: 1.85, sy: 1.15, sz: 1.55, rotY: -0.5, solid: true }
  ];
  for (let i = 0; i < accentRocks.length; i++) {
    const r = accentRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.08;
    const p = addPlacement({
      name: `accent-rock-${i + 1}`,
      kind: "boulder-grey",
      variant: (i + 1) % 3,
      role: r.solid ? "solid" : "deco",
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.4, y: r.sy * 1.1, z: r.sz * 1.4 }
    });
    if (r.solid) {
      addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.68, -0.5, y + r.sy * 1.2 + 0.5);
    }
  }
  const pinkCorals = [
    [-3.85, 4.35, 0, 1.32, 0.3],
    // Prominent pink coral right of emblem-slab (clear of stele face)
    [-6.6, 1.8, 0, 1.15, -0.5],
    // Against pitted-cliff lower flank
    [-7.8, -3.5, 0.6, 1.3, 0.8],
    // Mid-cliff pink coral
    [8.2, -7.2, 1.2, 0.95, -0.4],
    // Upper sandstone-terrace pink coral
    [10.2, -5.8, 1.6, 0.85, 0.6]
    // Cave upper-left pink coral
  ];
  for (let i = 0; i < pinkCorals.length; i++) {
    const [x, z, dy, sc, rotY] = pinkCorals[i];
    addPlacement({
      name: `pink-coral-${i + 1}`,
      kind: "pink-coral",
      variant: i % 2,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.4, y: sc * 1.9, z: sc * 1.2 }
    });
  }
  const purpleCorals = [
    [-3.6, 0.4, 1.2, 0.4],
    [-4.4, -3.8, 1, -0.7],
    [1.8, -8.2, 0.85, 0.2]
  ];
  for (let i = 0; i < purpleCorals.length; i++) {
    const [x, z, sc, rotY] = purpleCorals[i];
    addPlacement({
      name: `purple-coral-${i + 1}`,
      kind: "purple-coral",
      variant: i % 2,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.2, y: sc * 1.4, z: sc * 1.2 }
    });
  }
  const orangeTufts = [
    [-0.2, -8.8, 1.1, 0.3],
    [-2.8, -7.6, 0.9, -0.5],
    [-6.6, 4, 0.75, 0.8]
  ];
  for (let i = 0; i < orangeTufts.length; i++) {
    const [x, z, sc, rotY] = orangeTufts[i];
    addPlacement({
      name: `orange-tuft-${i + 1}`,
      kind: "orange-tuft",
      variant: i % 2,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc, y: sc * 1.2, z: sc }
    });
  }
  const mushrooms = [
    [-1.6, -2.4, 1.25, 0.2],
    // Mid-left larger lavender mushroom cluster
    [2.4, -2.8, 1.05, -0.5],
    // Mid-right peach-pink mushroom cluster
    [1.4, 2.2, 0.82, 0.4],
    // Foreground-center trio of tiny lavender mushrooms
    [2.6, 0.4, 0.78, -0.3],
    // Mid-right tiny mushroom
    [5.8, -0.6, 0.88, 0.6],
    // Near cave approach
    [7.6, 4.6, 1.05, -0.2],
    // Right foreground beside blob-coral
    [1.5, -6.2, 0.9, 0.1]
    // Near terrace base
  ];
  for (let i = 0; i < mushrooms.length; i++) {
    const [x, z, sc, rotY] = mushrooms[i];
    addPlacement({
      name: `mushroom-cluster-${i + 1}`,
      kind: "mushroom-cluster",
      variant: i % 3,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.1, y: sc * 0.7, z: sc * 1.1 }
    });
  }
  const crystals = [
    [-5.8, -7.2, 0, 1.05, 0.4],
    // Cyan crystal cluster in left-back hollow
    [6.4, -4.4, 0.1, 0.75, -0.3]
    // Small pale cyan crystal near cave rocks
  ];
  for (let i = 0; i < crystals.length; i++) {
    const [x, z, dy, sc, rotY] = crystals[i];
    addPlacement({
      name: `crystal-cluster-${i + 1}`,
      kind: "crystal-cluster",
      variant: i % 2,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 0.8, y: sc * 1.3, z: sc * 0.8 }
    });
  }
  const agaves = [
    [-7.1, 5.4, 0, 1.25, 0.25],
    [11.8, -4.2, 3.8, 1.55, -0.35]
    // Crown above cave-opening (ref4 top-right!)
  ];
  for (let i = 0; i < agaves.length; i++) {
    const [x, z, dy, sc, rotY] = agaves[i];
    addPlacement({
      name: `agave-tuft-${i + 1}`,
      kind: "agave-tuft",
      variant: i % 2,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.4, y: sc * 1.8, z: sc * 1.4 }
    });
  }
  const rng = mulberry32(4091);
  const grassSpots = [
    [-5.6, 5.8, 1],
    [-4.3, 5.5, 0.9],
    [-2.5, 6.2, 0.85],
    [-0.1, 7.2, 0.95],
    [2.2, 7.2, 1.05],
    [4.1, 6.9, 1.15],
    [6.1, 5.4, 0.9],
    [6.4, 1.4, 0.95],
    [5.6, -2.2, 0.9],
    [3.8, -5.2, 0.85],
    [-1.8, -5.8, 0.9],
    [-3.6, -1.5, 0.85],
    [-4.8, 2.2, 0.95],
    [0.5, -4.2, 0.8],
    [3.2, 3.5, 0.85],
    [7.8, 2.8, 1],
    [4.4, -7.8, 0.9],
    [-2.2, 3.8, 0.75]
  ];
  for (let i = 0; i < grassSpots.length; i++) {
    const [x, z, sc] = grassSpots[i];
    addPlacement({
      name: `grass-tuft-${i + 1}`,
      kind: "grass-tuft",
      variant: i % 3,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 0.9, y: sc * 0.55, z: sc * 0.9 }
    });
  }
  const spawnY = supportHeightAt(OCEAN_STAR.spawn.x, OCEAN_STAR.spawn.z, {
    placements,
    colliders,
    steps,
    anchors,
    spawn: OCEAN_STAR.spawn
  });
  return {
    placements,
    colliders,
    steps,
    anchors,
    spawn: { ...OCEAN_STAR.spawn, y: spawnY }
  };
}
var OceanStarWalker = class {
  x;
  y;
  z;
  heading;
  speed = 0;
  walkPhase = 0;
  steps = 0;
  zone = "center-path";
  stepAccum = 0;
  constructor(spawn) {
    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;
    this.heading = spawn.heading;
    this.zone = zoneAt(this.x, this.z);
  }
  reset(pos, heading = Math.PI) {
    this.x = pos.x;
    this.y = pos.y;
    this.z = pos.z;
    this.heading = heading;
    this.speed = 0;
    this.walkPhase = 0;
    this.stepAccum = 0;
    this.zone = zoneAt(this.x, this.z);
  }
  update(dt, input, world2) {
    const mag = Math.hypot(input.moveX, input.moveY);
    const maxSpeed = input.run ? OCEAN_STAR.runSpeed : OCEAN_STAR.walkSpeed;
    if (mag > 0.05) {
      const ix = input.moveX / Math.max(1, mag);
      const iy = input.moveY / Math.max(1, mag);
      const sy = Math.sin(input.camYaw);
      const cy = Math.cos(input.camYaw);
      const wx = ix * cy - iy * sy;
      const wz = -ix * sy - iy * cy;
      const moveSpeed = maxSpeed * Math.min(1, mag);
      const nx = this.x + wx * moveSpeed * dt;
      const nz = this.z + wz * moveSpeed * dt;
      const nextY = supportHeightAt(nx, nz, world2);
      const canStep = nextY - this.y <= OCEAN_STAR.maxStepHeight;
      if (canStep) {
        const res = resolveCollisions(nx, nz, this.y, OCEAN_STAR.playerRadius, world2);
        const resY = supportHeightAt(res.x, res.z, world2);
        if (resY - this.y <= OCEAN_STAR.maxStepHeight) {
          const moved = Math.hypot(res.x - this.x, res.z - this.z);
          this.x = res.x;
          this.z = res.z;
          this.y += (resY - this.y) * Math.min(1, dt * 14);
          this.speed = moved / Math.max(dt, 1e-4);
          this.stepAccum += moved;
          if (this.stepAccum >= 1.35) {
            this.stepAccum -= 1.35;
            this.steps++;
          }
          this.walkPhase += moved * 2.6;
        } else {
          this.speed = 0;
        }
      } else {
        this.speed = 0;
      }
      const targetHeading = Math.atan2(wx, wz);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 12);
    } else {
      this.speed = Math.max(0, this.speed - dt * 18);
      const groundY = supportHeightAt(this.x, this.z, world2);
      this.y += (groundY - this.y) * Math.min(1, dt * 12);
    }
    this.zone = zoneAt(this.x, this.z);
  }
};
function analyzeOceanStarWalkability(world2, cellSize = 0.5) {
  const box = OCEAN_STAR.enclosureBox;
  const cols = Math.floor((box.maxX - box.minX) / cellSize) + 1;
  const rows = Math.floor((box.maxZ - box.minZ) / cellSize) + 1;
  const cellX = (c) => box.minX + c * cellSize;
  const cellZ = (r) => box.minZ + r * cellSize;
  const idx = (c, r) => r * cols + c;
  const walkable = new Uint8Array(cols * rows);
  const heights = new Float32Array(cols * rows);
  const innerR = OCEAN_STAR.playerRadius;
  for (let r = 0; r < rows; r++) {
    const z = cellZ(r);
    for (let c = 0; c < cols; c++) {
      const x = cellX(c);
      const y = supportHeightAt(x, z, world2);
      heights[idx(c, r)] = y;
      if (!overlapsCollider(x, z, y, innerR, world2)) {
        walkable[idx(c, r)] = 1;
      }
    }
  }
  const sc = clamp(Math.round((world2.spawn.x - box.minX) / cellSize), 0, cols - 1);
  const sr = clamp(Math.round((world2.spawn.z - box.minZ) / cellSize), 0, rows - 1);
  const visited = new Uint8Array(cols * rows);
  const queue = [];
  if (walkable[idx(sc, sr)]) {
    visited[idx(sc, sr)] = 1;
    queue.push(sc, sr);
  }
  let head = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxStepDiff = 0;
  let escaped = 0;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];
  while (head < queue.length) {
    const c = queue[head++];
    const r = queue[head++];
    const i = idx(c, r);
    const y = heights[i];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (c === 0 || c === cols - 1 || r === 0 || r === rows - 1) {
      escaped++;
    }
    for (const [dc, dr] of dirs) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const ni = idx(nc, nr);
      if (visited[ni] || !walkable[ni]) continue;
      const dy = Math.abs(heights[ni] - y);
      if (dy <= OCEAN_STAR.maxStepHeight) {
        if (dy > maxStepDiff) maxStepDiff = dy;
        visited[ni] = 1;
        queue.push(nc, nr);
      }
    }
  }
  const exterior = new Uint8Array(cols * rows);
  const extQ = [];
  for (let c = 0; c < cols; c++) {
    for (const r of [0, rows - 1]) {
      const i = idx(c, r);
      if (walkable[i] && !exterior[i]) {
        exterior[i] = 1;
        extQ.push(c, r);
      }
    }
  }
  for (let r = 0; r < rows; r++) {
    for (const c of [0, cols - 1]) {
      const i = idx(c, r);
      if (walkable[i] && !exterior[i]) {
        exterior[i] = 1;
        extQ.push(c, r);
      }
    }
  }
  let eh = 0;
  while (eh < extQ.length) {
    const c = extQ[eh++];
    const r = extQ[eh++];
    for (const [dc, dr] of dirs) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const ni = idx(nc, nr);
      if (exterior[ni] || !walkable[ni]) continue;
      exterior[ni] = 1;
      extQ.push(nc, nr);
    }
  }
  let totalInteriorWalkable = 0;
  let reachableCells = 0;
  for (let i = 0; i < cols * rows; i++) {
    if (walkable[i] && !exterior[i]) {
      totalInteriorWalkable++;
      if (visited[i]) reachableCells++;
    }
  }
  let mainChannelMinClearWidthM = Infinity;
  for (let z = -7; z <= 5; z += cellSize) {
    const r = clamp(Math.round((z - box.minZ) / cellSize), 0, rows - 1);
    let bestRun = 0;
    let curRun = 0;
    for (let c = 0; c < cols; c++) {
      if (visited[idx(c, r)]) {
        curRun++;
        if (curRun > bestRun) bestRun = curRun;
      } else {
        curRun = 0;
      }
    }
    const widthM = bestRun * cellSize;
    if (widthM < mainChannelMinClearWidthM) mainChannelMinClearWidthM = widthM;
  }
  const zonesReachable = {
    "left-cliff": false,
    "center-path": false,
    "right-terrace": false
  };
  for (const zId of ["left-cliff", "center-path", "right-terrace"]) {
    const wp = OCEAN_STAR.zoneWaypoints[zId];
    const wc = clamp(Math.round((wp.x - box.minX) / cellSize), 0, cols - 1);
    const wr = clamp(Math.round((wp.z - box.minZ) / cellSize), 0, rows - 1);
    zonesReachable[zId] = visited[idx(wc, wr)] === 1;
  }
  return {
    cellSize,
    totalWalkableCells: totalInteriorWalkable,
    reachableCells,
    reachableRatio: totalInteriorWalkable > 0 ? reachableCells / totalInteriorWalkable : 0,
    walkableAreaM2: reachableCells * cellSize * cellSize,
    minReachableY: minY === Infinity ? 0 : minY,
    maxReachableY: maxY === -Infinity ? 0 : maxY,
    maxStepDiffM: maxStepDiff,
    escapedEnclosureCount: escaped,
    mainChannelMinClearWidthM: mainChannelMinClearWidthM === Infinity ? 0 : mainChannelMinClearWidthM,
    zonesReachable
  };
}

// src/game/ocean-star.test.ts
var world = buildOceanStarWorld();
var report = analyzeOceanStarWalkability(world, 0.5);
test("ocean-star has all 8 required anchors with exact 1 instance each", () => {
  for (const name of REQUIRED_ANCHORS) {
    const matches = world.placements.filter((p) => p.name === name);
    assert.equal(matches.length, 1, `anchor "${name}" count ${matches.length} !== 1`);
    assert.equal(world.anchors[name]?.name, name, `anchor map missing "${name}"`);
  }
});
test("ocean-star spawn is on ground and flood fill reaches >= 90% of walkable cells", () => {
  const sp = world.spawn;
  const supY = supportHeightAt(sp.x, sp.z, world);
  assert.ok(Math.abs(sp.y - supY) < 0.02, `spawn y ${sp.y} !== ground ${supY}`);
  assert.equal(
    overlapsCollider(sp.x, sp.z, sp.y, OCEAN_STAR.playerRadius, world),
    false,
    "spawn must not overlap any collider"
  );
  assert.ok(report.totalWalkableCells >= 200, `too few walkable cells: ${report.totalWalkableCells}`);
  assert.ok(
    report.reachableRatio >= 0.9,
    `reachable ratio ${(report.reachableRatio * 100).toFixed(1)}% < 90%`
  );
});
test("ocean-star has no y < -0.30 drop-off and step height <= 0.45m", () => {
  assert.ok(
    report.minReachableY >= -0.3,
    `minReachableY ${report.minReachableY.toFixed(3)} < -0.30`
  );
  assert.ok(
    report.maxStepDiffM <= 0.45 + 1e-6,
    `maxStepDiffM ${report.maxStepDiffM.toFixed(3)} > 0.45`
  );
  const sortedSteps = world.steps.filter((s) => s.tag === "terrace-step").sort((a, b) => a.topY - b.topY);
  assert.ok(sortedSteps.length >= 3, "sandstone-terrace has >= 3 walkable tiers");
  let prevY = 0;
  for (const st of sortedSteps) {
    assert.ok(st.topY - prevY <= 0.45 + 1e-6, `step ${st.id} rise ${(st.topY - prevY).toFixed(2)}m > 0.45m`);
    prevY = st.topY;
  }
});
test("ocean-star main channel clear width >= 2.0m and all 3 zones are mutually reachable", () => {
  assert.ok(
    report.mainChannelMinClearWidthM >= 2,
    `mainChannelMinClearWidthM ${report.mainChannelMinClearWidthM.toFixed(2)} < 2.0`
  );
  assert.equal(report.zonesReachable["left-cliff"], true, "left-cliff zone must be reachable");
  assert.equal(report.zonesReachable["center-path"], true, "center-path zone must be reachable");
  assert.equal(report.zonesReachable["right-terrace"], true, "right-terrace zone must be reachable");
});
test("ocean-star boundary is enclosed by physical terrain/rock colliders with zero invisible walls", () => {
  assert.equal(
    report.escapedEnclosureCount,
    0,
    `flood fill escaped enclosure at ${report.escapedEnclosureCount} cells`
  );
  const byId = new Map(world.placements.map((p) => [p.id, p]));
  for (const col of world.colliders) {
    const p = byId.get(col.placementId);
    assert.ok(p, `ghost/invisible-wall collider ${col.id} has no placement`);
    assert.ok(
      p.role === "solid" || p.role === "hybrid",
      `collider ${col.id} attached to non-solid placement ${p.id}`
    );
  }
});
test("OceanStarWalker walks across clearing, climbs sandstone terrace step, and stops at pitted-cliff", () => {
  const w = new OceanStarWalker(world.spawn);
  for (let i = 0; i < 90; i++) {
    w.update(1 / 60, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, world);
  }
  assert.ok(w.z < world.spawn.z - 3, `walker did not advance: z=${w.z}`);
  assert.ok(w.y >= -0.3, `walker dropped below -0.3: y=${w.y}`);
  assert.ok(w.steps >= 2, `walker steps=${w.steps}`);
  for (let i = 0; i < 240; i++) {
    w.update(1 / 60, { moveX: -1, moveY: 0, run: true, camYaw: 0 }, world);
  }
  assert.ok(w.x > -10, `walker clipped through pitted-cliff: x=${w.x}`);
});
test("ocean-star compressed GLB pack has 20 assets, each <= 1.6MB and total <= 14MB", () => {
  const glbDir = path.resolve(process.cwd(), "public/models/oceanstar");
  assert.equal(existsSync(glbDir), true, `missing compressed GLB dir: ${glbDir}`);
  const files = readdirSync(glbDir).filter((f) => f.endsWith(".glb")).sort();
  assert.equal(files.length, 20, `expected 20 compressed GLBs (including stairs.glb), got ${files.length}`);
  assert.ok(files.includes("stairs.glb"), "stairs.glb must be present in public/models/oceanstar/");
  const maxSingle = Math.floor(1.6 * 1024 * 1024);
  const maxTotal = 14 * 1024 * 1024;
  let totalBytes = 0;
  for (const f of files) {
    const bytes = statSync(path.join(glbDir, f)).size;
    assert.ok(bytes > 0, `${f} is empty`);
    assert.ok(bytes <= maxSingle, `${f} size ${(bytes / 1024 / 1024).toFixed(2)}MB > 1.6MB`);
    totalBytes += bytes;
  }
  assert.ok(
    totalBytes <= maxTotal,
    `total GLB size ${(totalBytes / 1024 / 1024).toFixed(2)}MB > 14MB`
  );
});
function walkSourceFiles(dir) {
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkSourceFiles(full));
    else if (/\.(ts|tsx|css)$/.test(ent.name) && !ent.name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}
test("src/ contains no legacy scene imports or branches (space|cabin|dock|ocean-deep|saltflat|magnetar)", () => {
  const srcDir = path.resolve(process.cwd(), "src");
  const legacyImportRe = /from\s+['"][^'"]*(?:space|cabin|dock|ocean-deep|saltflat|magnetar)[^'"]*['"]/i;
  const legacyBranchRe = /['"`](?:space|cabin|dock|ocean-deep|saltflat|magnetar)['"`]/;
  const legacyIdRe = /\b(?:cabin|dock|ocean-deep|saltflat|magnetar)\b/i;
  const offenders = [];
  for (const file of walkSourceFiles(srcDir)) {
    const text = readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (legacyImportRe.test(line) || legacyBranchRe.test(line) || legacyIdRe.test(line)) {
        offenders.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${line.trim()}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `Found legacy scene references:
${offenders.join("\n")}`);
});
test("src/ui/ocean-star/ is standalone and never imports legacy src/render/hud.ts", () => {
  const uiDir = path.resolve(process.cwd(), "src/ui/ocean-star");
  assert.equal(existsSync(uiDir), true, "missing src/ui/ocean-star directory");
  assert.equal(
    existsSync(path.resolve(process.cwd(), "src/render/hud.ts")),
    false,
    "legacy src/render/hud.ts must be deleted"
  );
  const files = walkSourceFiles(uiDir);
  assert.ok(files.length >= 3, "src/ui/ocean-star/ should contain standalone UI modules");
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    assert.equal(
      /render\/hud/.test(text),
      false,
      `${path.relative(process.cwd(), file)} must not import legacy render/hud`
    );
  }
});
test("src/ contains zero placeholder/fallback robot or scene swap logic (\xA70)", () => {
  const srcDir = path.resolve(process.cwd(), "src");
  const forbidden = /\b(?:primitiveRig|hideProcProp|procPropBatches|oceanStarFallback|heroBuilders)\b/;
  const offenders = [];
  for (const file of walkSourceFiles(srcDir)) {
    const text = readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (forbidden.test(lines[i])) {
        offenders.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `Found forbidden placeholder logic:
${offenders.join("\n")}`);
});
