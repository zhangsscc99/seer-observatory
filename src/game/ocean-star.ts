// Pure game-logic & layout data for Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩).
// Strictly Three.js-free (AGENTS.md rule). Every coordinate, anchor, walkable surface,
// physical enclosure collider, and flood-fill verifier lives here as single source of truth.
import { clamp, mulberry32 } from './rng.ts';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type AnchorName =
  | 'pitted-cliff'
  | 'emblem-slab'
  | 'orange-coral'
  | 'sandstone-terrace'
  | 'cave-opening'
  | 'blob-coral'
  | 'starfish'
  | 'ridge-backdrop';

export const REQUIRED_ANCHORS: readonly AnchorName[] = [
  'pitted-cliff',
  'emblem-slab',
  'orange-coral',
  'sandstone-terrace',
  'cave-opening',
  'blob-coral',
  'starfish',
  'ridge-backdrop',
] as const;

export type ZoneId = 'left-cliff' | 'center-path' | 'right-terrace';

export type AssetKind =
  | 'pitted-cliff'
  | 'emblem-slab'
  | 'orange-coral'
  | 'sandstone-terrace'
  | 'cave-opening'
  | 'blob-coral'
  | 'starfish'
  | 'ridge-backdrop'
  | 'boulder-grey'
  | 'boulder-blue'
  | 'pink-coral'
  | 'purple-coral'
  | 'orange-tuft'
  | 'mushroom-cluster'
  | 'crystal-cluster'
  | 'grass-tuft'
  | 'agave-tuft';

export interface Placement {
  id: string;
  /** Exact anchor name for the 8 hero landmarks, or descriptive name for props/rocks */
  name: string;
  anchor?: AnchorName;
  kind: AssetKind;
  variant: number;
  role: 'solid' | 'hybrid' | 'deco' | 'backdrop';
  pos: Vec3;
  rotY: number;
  scale: Vec3;
  /** Approximate world-space bounding dimensions (for docs & collider alignment) */
  size: Vec3;
}

export interface CylinderCollider {
  kind: 'cylinder';
  id: string;
  placementId: string;
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
}

export interface BoxCollider {
  kind: 'box';
  id: string;
  placementId: string;
  cx: number;
  cz: number;
  halfX: number;
  halfZ: number;
  rotY: number;
  minY: number;
  maxY: number;
}

export type Collider = CylinderCollider | BoxCollider;

export interface WalkStep {
  id: string;
  tag: 'terrace-step' | 'cave-shelf';
  cx: number;
  cz: number;
  halfX: number;
  halfZ: number;
  rotY: number;
  topY: number;
}

export interface AnchorRecord {
  name: AnchorName;
  placementId: string;
  pos: Vec3;
  size: Vec3;
  zone: ZoneId | 'backdrop';
}

export const OCEAN_STAR = {
  id: 'ocean-star',
  title: '海洋星 · 珊瑚浅滩',
  spawn: { x: 0.4, y: 0, z: 5.0, heading: Math.PI },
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
    'left-cliff': { x: -4.2, z: 0.5 },
    'center-path': { x: 0.2, z: -2.0 },
    'right-terrace': { x: 6.4, z: -4.2 },
  } as Record<ZoneId, { x: number; z: number }>,
} as const;

/**
 * Smooth coastal shoal ground height at (x, z).
 * Central sandy clearing is gently undulating around y = 0.0..0.28m, rising softly toward
 * the north/east edges. Never dips below -0.05m anywhere inside the arena.
 */
export function terrainHeightAt(x: number, z: number): number {
  const gentleWave =
    0.07 * Math.sin(x * 0.24 + 0.5) * Math.cos(z * 0.22 - 0.3) +
    0.04 * Math.sin((x - z) * 0.38);
  // Subtle rise toward the back-right (sandstone terrace & cave side) and back-center
  const northRise = clamp((-z - 4.0) / 14.0, 0, 1) * 0.32;
  const eastRise = clamp((x - 4.5) / 11.0, 0, 1) * 0.26;
  // Keep central sandy path slightly flatter and inviting
  const pathDist = Math.abs(x - (-0.4 + 0.14 * z));
  const pathFlatten = clamp(1 - pathDist / 5.0, 0, 1);
  const raw = 0.04 + gentleWave * (1 - 0.45 * pathFlatten) + northRise + eastRise * 0.7;
  return Math.max(0.0, raw);
}

/** Classify any world (x, z) into one of the three coastal zones for HUD & tests. */
export function zoneAt(x: number, z: number): ZoneId {
  if (x <= -2.6) return 'left-cliff';
  if (x >= 4.0 || (x >= 2.8 && z <= -3.5)) return 'right-terrace';
  return 'center-path';
}

export function zoneLabel(z: ZoneId): string {
  if (z === 'left-cliff') return '左岩壁区 · 气孔青岩与叶纹石碑';
  if (z === 'right-terrace') return '右台地区 · 层叠砂岩与水晶洞口';
  return '中央沙路 · 珊瑚浅滩主道';
}

export interface OceanStarWorld {
  placements: Placement[];
  colliders: Collider[];
  steps: WalkStep[];
  anchors: Record<AnchorName, AnchorRecord>;
  spawn: { x: number; y: number; z: number; heading: number };
}

function pointInOrientedBox(
  x: number,
  z: number,
  cx: number,
  cz: number,
  halfX: number,
  halfZ: number,
  rotY: number,
  pad = 0,
): boolean {
  const dx = x - cx;
  const dz = z - cz;
  const c = Math.cos(-rotY);
  const s = Math.sin(-rotY);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) <= halfX + pad && Math.abs(lz) <= halfZ + pad;
}

/** Resolve walkable support height at (x, z) considering smooth terrain and stepped ledges. */
export function supportHeightAt(x: number, z: number, world: OceanStarWorld): number {
  let y = terrainHeightAt(x, z);
  for (const st of world.steps) {
    if (pointInOrientedBox(x, z, st.cx, st.cz, st.halfX, st.halfZ, st.rotY, 0.04)) {
      if (st.topY > y) y = st.topY;
    }
  }
  return y;
}

/** Test whether a circle of radius `r` at (x, z) overlaps any solid collider. */
export function overlapsCollider(
  x: number,
  z: number,
  y: number,
  r: number,
  world: OceanStarWorld,
): boolean {
  const topY = y + OCEAN_STAR.playerHeight;
  for (const col of world.colliders) {
    if (topY <= col.minY + 0.05 || y >= col.maxY - 0.05) continue;
    if (col.kind === 'cylinder') {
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

/** Push (x, z) cleanly outside all solid colliders (iterative slide resolution). */
export function resolveCollisions(
  x: number,
  z: number,
  y: number,
  r: number,
  world: OceanStarWorld,
): { x: number; z: number; collided: boolean } {
  let px = x;
  let pz = z;
  let collided = false;
  const topY = y + OCEAN_STAR.playerHeight;

  for (let pass = 0; pass < 3; pass++) {
    for (const col of world.colliders) {
      if (topY <= col.minY + 0.05 || y >= col.maxY - 0.05) continue;
      if (col.kind === 'cylinder') {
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
            ex = (ex / dist) * push;
            ez = (ez / dist) * push;
          } else {
            // Inside box: push along shallowest axis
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
          // Rotate push back to world space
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

export function buildOceanStarWorld(): OceanStarWorld {
  const placements: Placement[] = [];
  const colliders: Collider[] = [];
  const steps: WalkStep[] = [];
  const anchors = {} as Record<AnchorName, AnchorRecord>;

  let pSeq = 0;
  let cSeq = 0;
  const nextPid = (prefix: string) => `${prefix}-${++pSeq}`;
  const nextCid = (prefix: string) => `col-${prefix}-${++cSeq}`;

  const addPlacement = (p: Omit<Placement, 'id'>, customId?: string): Placement => {
    const full: Placement = { ...p, id: customId ?? nextPid(p.kind) };
    placements.push(full);
    return full;
  };

  const addCyl = (placementId: string, x: number, z: number, radius: number, minY = -1, maxY = 12): void => {
    colliders.push({ kind: 'cylinder', id: nextCid('cyl'), placementId, x, z, radius, minY, maxY });
  };

  const addBox = (
    placementId: string,
    cx: number,
    cz: number,
    halfX: number,
    halfZ: number,
    rotY = 0,
    minY = -1,
    maxY = 12,
  ): void => {
    colliders.push({ kind: 'box', id: nextCid('box'), placementId, cx, cz, halfX, halfZ, rotY, minY, maxY });
  };

  // ── 1. EIGHT HERO ANCHORS (ref4-coast-MAIN.jpg exact 1:1 correspondence) ─────────

  // 1) pitted-cliff (left huge blue-azure pitted dome/fin cliff)
  const pittedCliff = addPlacement(
    {
      name: 'pitted-cliff',
      anchor: 'pitted-cliff',
      kind: 'pitted-cliff',
      variant: 0,
      role: 'solid',
      pos: { x: -11.8, y: -0.2, z: -1.6 },
      rotY: 0.18,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 11.4, y: 11.8, z: 13.6 },
    },
    'anchor-pitted-cliff',
  );
  // Multi-cylinder footprint following the curved pitted cliff flank
  addCyl(pittedCliff.id, -11.4, -4.8, 4.5, -1, 12);
  addCyl(pittedCliff.id, -11.2, -1.2, 4.9, -1, 12);
  addCyl(pittedCliff.id, -10.8, 2.6, 4.4, -1, 12);
  addCyl(pittedCliff.id, -10.2, 5.8, 3.6, -1, 10);
  anchors['pitted-cliff'] = {
    name: 'pitted-cliff',
    placementId: pittedCliff.id,
    pos: pittedCliff.pos,
    size: pittedCliff.size,
    zone: 'left-cliff',
  };

  // 2) emblem-slab (left foreground pale faceted stone stele with glowing cyan leaf rune)
  const emblemSlab = addPlacement(
    {
      name: 'emblem-slab',
      anchor: 'emblem-slab',
      kind: 'emblem-slab',
      variant: 0,
      role: 'solid',
      pos: { x: -5.3, y: terrainHeightAt(-5.3, 4.4), z: 4.4 },
      rotY: 0.34,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 2.0, y: 3.3, z: 1.3 },
    },
    'anchor-emblem-slab',
  );
  addCyl(emblemSlab.id, -5.3, 4.4, 0.95, -0.5, 3.6);
  anchors['emblem-slab'] = {
    name: 'emblem-slab',
    placementId: emblemSlab.id,
    pos: emblemSlab.pos,
    size: emblemSlab.size,
    zone: 'left-cliff',
  };

  // 3) orange-coral (center-back bold multi-branched burnt-orange coral tree)
  const orangeCoral = addPlacement(
    {
      name: 'orange-coral',
      anchor: 'orange-coral',
      kind: 'orange-coral',
      variant: 0,
      role: 'solid',
      pos: { x: -1.4, y: terrainHeightAt(-1.4, -12.6), z: -12.6 },
      rotY: 0.12,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 5.4, y: 7.0, z: 4.2 },
    },
    'anchor-orange-coral',
  );
  addCyl(orangeCoral.id, -1.4, -12.6, 2.2, -0.5, 7.5);
  anchors['orange-coral'] = {
    name: 'orange-coral',
    placementId: orangeCoral.id,
    pos: orangeCoral.pos,
    size: orangeCoral.size,
    zone: 'center-path',
  };

  // 4) sandstone-terrace (right-center warm cream stepped sandstone terrace)
  const sandstoneTerrace = addPlacement(
    {
      name: 'sandstone-terrace',
      anchor: 'sandstone-terrace',
      kind: 'sandstone-terrace',
      variant: 0,
      role: 'hybrid',
      pos: { x: 7.4, y: 0, z: -9.8 },
      rotY: -0.44,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 9.6, y: 6.4, z: 10.4 },
    },
    'anchor-sandstone-terrace',
  );
  // 3 walkable lower sandstone steps (each rise <= 0.34m <= 0.45m!) so player can walk up onto the terrace
  steps.push(
    { id: 'step-terrace-1', tag: 'terrace-step', cx: 5.2, cz: -7.0, halfX: 2.6, halfZ: 1.4, rotY: -0.44, topY: 0.36 },
    { id: 'step-terrace-2', tag: 'terrace-step', cx: 6.1, cz: -8.3, halfX: 2.5, halfZ: 1.3, rotY: -0.44, topY: 0.70 },
    { id: 'step-terrace-3', tag: 'terrace-step', cx: 7.0, cz: -9.6, halfX: 2.4, halfZ: 1.3, rotY: -0.44, topY: 1.04 },
  );
  // Upper non-walkable sandstone cliff behind the walkable steps (physical north-east boundary)
  addBox(sandstoneTerrace.id, 8.8, -11.6, 4.6, 2.2, -0.44, -0.5, 7.2);
  addBox(sandstoneTerrace.id, 4.2, -13.2, 3.8, 2.0, -0.22, -0.5, 5.5);
  anchors['sandstone-terrace'] = {
    name: 'sandstone-terrace',
    placementId: sandstoneTerrace.id,
    pos: sandstoneTerrace.pos,
    size: sandstoneTerrace.size,
    zone: 'right-terrace',
  };

  // 5) cave-opening (right midground cool blue-grey faceted rock massif with arched dark cave + pink crystal)
  const caveOpening = addPlacement(
    {
      name: 'cave-opening',
      anchor: 'cave-opening',
      kind: 'cave-opening',
      variant: 0,
      role: 'hybrid',
      pos: { x: 12.6, y: 0.15, z: -2.8 },
      rotY: -0.32,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 8.2, y: 6.0, z: 8.6 },
    },
    'anchor-cave-opening',
  );
  // Walkable mossy rock shelf right in front of the cave mouth
  steps.push({
    id: 'step-cave-shelf',
    tag: 'cave-shelf',
    cx: 8.4,
    cz: -2.4,
    halfX: 2.3,
    halfZ: 2.4,
    rotY: -0.2,
    topY: 0.34,
  });
  // Solid rock massif around & behind the cave mouth (encloses east side)
  addCyl(caveOpening.id, 13.0, -5.6, 3.8, -0.5, 7.0);
  addCyl(caveOpening.id, 13.6, -2.2, 3.9, -0.5, 7.0);
  addCyl(caveOpening.id, 13.2, 1.4, 3.8, -0.5, 6.5);
  anchors['cave-opening'] = {
    name: 'cave-opening',
    placementId: caveOpening.id,
    pos: caveOpening.pos,
    size: caveOpening.size,
    zone: 'right-terrace',
  };

  // 6) blob-coral (right foreground plump lime-green dome coral with creamy-white polka spots)
  const blobCoral = addPlacement(
    {
      name: 'blob-coral',
      anchor: 'blob-coral',
      kind: 'blob-coral',
      variant: 0,
      role: 'solid',
      pos: { x: 4.9, y: terrainHeightAt(4.9, 5.7), z: 5.7 },
      rotY: -0.45,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 2.4, y: 2.3, z: 2.2 },
    },
    'anchor-blob-coral',
  );
  addCyl(blobCoral.id, 4.9, 5.7, 1.15, -0.5, 2.5);
  anchors['blob-coral'] = {
    name: 'blob-coral',
    placementId: blobCoral.id,
    pos: blobCoral.pos,
    size: blobCoral.size,
    zone: 'right-terrace',
  };

  // 7) starfish (left-center foreground bright orange 5-armed starfish on the sunlit sand path)
  const starfish = addPlacement(
    {
      name: 'starfish',
      anchor: 'starfish',
      kind: 'starfish',
      variant: 0,
      role: 'deco',
      pos: { x: -1.15, y: terrainHeightAt(-1.15, 5.15) + 0.03, z: 5.15 },
      rotY: 0.42,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 1.15, y: 0.22, z: 1.15 },
    },
    'anchor-starfish',
  );
  anchors['starfish'] = {
    name: 'starfish',
    placementId: starfish.id,
    pos: starfish.pos,
    size: starfish.size,
    zone: 'center-path',
  };

  // 8) ridge-backdrop (far background sweeping indigo-purple mountain ridges + arched horn)
  const ridgeBackdrop = addPlacement(
    {
      name: 'ridge-backdrop',
      anchor: 'ridge-backdrop',
      kind: 'ridge-backdrop',
      variant: 0,
      role: 'backdrop',
      pos: { x: 0, y: -0.6, z: -26.5 },
      rotY: 0,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 72.0, y: 24.0, z: 18.0 },
    },
    'anchor-ridge-backdrop',
  );
  anchors['ridge-backdrop'] = {
    name: 'ridge-backdrop',
    placementId: ridgeBackdrop.id,
    pos: ridgeBackdrop.pos,
    size: ridgeBackdrop.size,
    zone: 'backdrop',
  };

  // ── 2. NATURAL PERIMETER ROCK ENCLOSURE (Zero invisible walls!) ──────────────────
  // Continuous ring of stylized grey-lavender & cool-blue faceted boulders closing every
  // gap between pitted-cliff, orange-coral, sandstone-terrace, cave-opening, and the south rim.
  const perimeterRocks: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rotY: number; blue?: boolean }> = [
    // North-west wall (between pitted-cliff and orange-coral)
    { x: -9.8, z: -8.2, sx: 3.4, sy: 2.8, sz: 3.2, rotY: 0.3, blue: true },
    { x: -7.2, z: -10.4, sx: 3.6, sy: 2.5, sz: 3.0, rotY: -0.4, blue: true },
    { x: -4.4, z: -12.0, sx: 3.2, sy: 2.1, sz: 2.6, rotY: 0.5 },
    // North-center bridge (behind orange-coral to sandstone-terrace)
    { x: 1.4, z: -13.2, sx: 3.0, sy: 2.2, sz: 2.6, rotY: -0.3 },
    // East-north gap (between sandstone-terrace and cave-opening)
    { x: 11.4, z: -8.6, sx: 3.6, sy: 3.0, sz: 3.4, rotY: 0.4, blue: true },
    // East-south wall (south of cave-opening down to foreground right)
    { x: 11.6, z: 4.8, sx: 3.4, sy: 2.2, sz: 3.2, rotY: -0.5 },
    { x: 9.8, z: 7.6, sx: 3.2, sy: 1.8, sz: 2.8, rotY: 0.25 },
    { x: 7.4, z: 9.2, sx: 3.2, sy: 1.5, sz: 2.6, rotY: -0.2 },
    // South foreground coastal boulders (low enough that camera looks cleanly over them!)
    { x: 4.5, z: 9.8, sx: 3.1, sy: 1.25, sz: 2.4, rotY: 0.35 },
    { x: 1.6, z: 10.2, sx: 3.0, sy: 1.15, sz: 2.3, rotY: -0.4 },
    { x: -1.4, z: 10.2, sx: 3.0, sy: 1.15, sz: 2.3, rotY: 0.2 },
    { x: -4.4, z: 9.8, sx: 3.1, sy: 1.3, sz: 2.5, rotY: -0.35 },
    { x: -7.2, z: 8.8, sx: 3.2, sy: 1.8, sz: 2.8, rotY: 0.5 },
    { x: -9.4, z: 7.2, sx: 3.2, sy: 2.4, sz: 2.9, rotY: -0.2, blue: true },
  ];

  for (let i = 0; i < perimeterRocks.length; i++) {
    const r = perimeterRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.15;
    const p = addPlacement({
      name: `perimeter-rock-${i + 1}`,
      kind: r.blue ? 'boulder-blue' : 'boulder-grey',
      variant: i % 3,
      role: 'solid',
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.6, y: r.sy * 1.2, z: r.sz * 1.6 },
    });
    addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.78, -1, y + r.sy * 1.4 + 1.5);
  }

  // ── 3. INTERIOR FOREGROUND & MIDGROUND BOULDERS (matching ref4 silhouette) ───────
  const accentRocks: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rotY: number; solid: boolean }> = [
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
    { x: 9.8, z: 1.6, sx: 1.85, sy: 1.15, sz: 1.55, rotY: -0.5, solid: true },
  ];

  for (let i = 0; i < accentRocks.length; i++) {
    const r = accentRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.08;
    const p = addPlacement({
      name: `accent-rock-${i + 1}`,
      kind: 'boulder-grey',
      variant: (i + 1) % 3,
      role: r.solid ? 'solid' : 'deco',
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.4, y: r.sy * 1.1, z: r.sz * 1.4 },
    });
    if (r.solid) {
      addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.68, -0.5, y + r.sy * 1.2 + 0.5);
    }
  }

  // ── 4. STYLIZED CORALS, MUSHROOMS, CRYSTALS & COASTAL FOLIAGE (ref4 details) ─────
  // Bright pink branching corals (beside emblem-slab, along pitted-cliff, and on terrace)
  const pinkCorals: Array<[number, number, number, number, number]> = [
    [-3.85, 4.35, 0.0, 1.32, 0.3], // Prominent pink coral right of emblem-slab (clear of stele face)
    [-6.6, 1.8, 0.0, 1.15, -0.5], // Against pitted-cliff lower flank
    [-7.8, -3.5, 0.6, 1.3, 0.8], // Mid-cliff pink coral
    [8.2, -7.2, 1.2, 0.95, -0.4], // Upper sandstone-terrace pink coral
    [10.2, -5.8, 1.6, 0.85, 0.6], // Cave upper-left pink coral
  ];
  for (let i = 0; i < pinkCorals.length; i++) {
    const [x, z, dy, sc, rotY] = pinkCorals[i];
    addPlacement({
      name: `pink-coral-${i + 1}`,
      kind: 'pink-coral',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.4, y: sc * 1.9, z: sc * 1.2 },
    });
  }

  // Purple-magenta branching corals (left-mid beside the clearing, matching ref4)
  const purpleCorals: Array<[number, number, number, number]> = [
    [-3.6, 0.4, 1.2, 0.4],
    [-4.4, -3.8, 1.0, -0.7],
    [1.8, -8.2, 0.85, 0.2],
  ];
  for (let i = 0; i < purpleCorals.length; i++) {
    const [x, z, sc, rotY] = purpleCorals[i];
    addPlacement({
      name: `purple-coral-${i + 1}`,
      kind: 'purple-coral',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.2, y: sc * 1.4, z: sc * 1.2 },
    });
  }

  // Small orange spiky coral tufts near the base of orange-coral & left mid
  const orangeTufts: Array<[number, number, number, number]> = [
    [-0.2, -8.8, 1.1, 0.3],
    [-2.8, -7.6, 0.9, -0.5],
    [-6.6, 4.0, 0.75, 0.8],
  ];
  for (let i = 0; i < orangeTufts.length; i++) {
    const [x, z, sc, rotY] = orangeTufts[i];
    addPlacement({
      name: `orange-tuft-${i + 1}`,
      kind: 'orange-tuft',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc, y: sc * 1.2, z: sc },
    });
  }

  // Pastel pink/lavender flat-capped coral mushrooms scattered across clearing (ref4!)
  const mushrooms: Array<[number, number, number, number]> = [
    [-1.6, -2.4, 1.25, 0.2], // Mid-left larger lavender mushroom cluster
    [2.4, -2.8, 1.05, -0.5], // Mid-right peach-pink mushroom cluster
    [1.4, 2.2, 0.82, 0.4], // Foreground-center trio of tiny lavender mushrooms
    [2.6, 0.4, 0.78, -0.3], // Mid-right tiny mushroom
    [5.8, -0.6, 0.88, 0.6], // Near cave approach
    [7.6, 4.6, 1.05, -0.2], // Right foreground beside blob-coral
    [1.5, -6.2, 0.9, 0.1], // Near terrace base
  ];
  for (let i = 0; i < mushrooms.length; i++) {
    const [x, z, sc, rotY] = mushrooms[i];
    addPlacement({
      name: `mushroom-cluster-${i + 1}`,
      kind: 'mushroom-cluster',
      variant: i % 3,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.1, y: sc * 0.7, z: sc * 1.1 },
    });
  }

  // Glowing cyan/ice crystals (left-back clearing + cave right edge, matching ref4)
  const crystals: Array<[number, number, number, number, number]> = [
    [-5.8, -7.2, 0, 1.05, 0.4], // Cyan crystal cluster in left-back hollow
    [6.4, -4.4, 0.1, 0.75, -0.3], // Small pale cyan crystal near cave rocks
  ];
  for (let i = 0; i < crystals.length; i++) {
    const [x, z, dy, sc, rotY] = crystals[i];
    addPlacement({
      name: `crystal-cluster-${i + 1}`,
      kind: 'crystal-cluster',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 0.8, y: sc * 1.3, z: sc * 0.8 },
    });
  }

  // Teal spiky agave/sea-grass tufts (far-left foreground beside emblem-slab, and on top of cave)
  const agaves: Array<[number, number, number, number, number]> = [
    [-7.1, 5.4, 0, 1.25, 0.25],
    [11.8, -4.2, 3.8, 1.55, -0.35], // Crown above cave-opening (ref4 top-right!)
  ];
  for (let i = 0; i < agaves.length; i++) {
    const [x, z, dy, sc, rotY] = agaves[i];
    addPlacement({
      name: `agave-tuft-${i + 1}`,
      kind: 'agave-tuft',
      variant: i % 2,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.4, y: sc * 1.8, z: sc * 1.4 },
    });
  }

  // Deterministic grass & yellow-green mini-tufts bordering rocks and path edges
  const rng = mulberry32(4091);
  const grassSpots: Array<[number, number, number]> = [
    [-5.6, 5.8, 1.0],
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
    [7.8, 2.8, 1.0],
    [4.4, -7.8, 0.9],
    [-2.2, 3.8, 0.75],
  ];
  for (let i = 0; i < grassSpots.length; i++) {
    const [x, z, sc] = grassSpots[i];
    addPlacement({
      name: `grass-tuft-${i + 1}`,
      kind: 'grass-tuft',
      variant: i % 3,
      role: 'deco',
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 0.9, y: sc * 0.55, z: sc * 0.9 },
    });
  }

  const spawnY = supportHeightAt(OCEAN_STAR.spawn.x, OCEAN_STAR.spawn.z, {
    placements,
    colliders,
    steps,
    anchors,
    spawn: OCEAN_STAR.spawn,
  });

  return {
    placements,
    colliders,
    steps,
    anchors,
    spawn: { ...OCEAN_STAR.spawn, y: spawnY },
  };
}

// ── THIRD-PERSON WALKER (pure physics, no Three.js) ──────────────────────────────────

export interface WalkerInput {
  moveX: number;
  moveY: number;
  run: boolean;
  camYaw: number;
}

export class OceanStarWalker {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed = 0;
  walkPhase = 0;
  steps = 0;
  zone: ZoneId = 'center-path';
  private stepAccum = 0;

  constructor(spawn: { x: number; y: number; z: number; heading: number }) {
    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;
    this.heading = spawn.heading;
    this.zone = zoneAt(this.x, this.z);
  }

  reset(pos: { x: number; y: number; z: number }, heading = Math.PI): void {
    this.x = pos.x;
    this.y = pos.y;
    this.z = pos.z;
    this.heading = heading;
    this.speed = 0;
    this.walkPhase = 0;
    this.stepAccum = 0;
    this.zone = zoneAt(this.x, this.z);
  }

  update(dt: number, input: WalkerInput, world: OceanStarWorld): void {
    const mag = Math.hypot(input.moveX, input.moveY);
    const maxSpeed = input.run ? OCEAN_STAR.runSpeed : OCEAN_STAR.walkSpeed;

    if (mag > 0.05) {
      const ix = input.moveX / Math.max(1, mag);
      const iy = input.moveY / Math.max(1, mag);
      // Camera-relative movement: camYaw = 0 looks toward -Z
      const sy = Math.sin(input.camYaw);
      const cy = Math.cos(input.camYaw);
      const wx = ix * cy - iy * sy;
      const wz = -ix * sy - iy * cy;
      const moveSpeed = maxSpeed * Math.min(1, mag);
      const nx = this.x + wx * moveSpeed * dt;
      const nz = this.z + wz * moveSpeed * dt;

      // Step-height check (max 0.45m rise, no climbing system)
      const nextY = supportHeightAt(nx, nz, world);
      const canStep = nextY - this.y <= OCEAN_STAR.maxStepHeight;

      if (canStep) {
        const res = resolveCollisions(nx, nz, this.y, OCEAN_STAR.playerRadius, world);
        const resY = supportHeightAt(res.x, res.z, world);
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

      // Smoothly turn heading toward movement direction
      const targetHeading = Math.atan2(wx, wz);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 12);
    } else {
      this.speed = Math.max(0, this.speed - dt * 18);
      const groundY = supportHeightAt(this.x, this.z, world);
      this.y += (groundY - this.y) * Math.min(1, dt * 12);
    }

    this.zone = zoneAt(this.x, this.z);
  }
}

// ── WALKABILITY & GEOMETRIC INVARIANT VERIFIER (used by ocean-star.test.ts) ──────────

export interface WalkabilityReport {
  cellSize: number;
  totalWalkableCells: number;
  reachableCells: number;
  reachableRatio: number;
  walkableAreaM2: number;
  minReachableY: number;
  maxReachableY: number;
  maxStepDiffM: number;
  escapedEnclosureCount: number;
  mainChannelMinClearWidthM: number;
  zonesReachable: Record<ZoneId, boolean>;
}

export function analyzeOceanStarWalkability(
  world: OceanStarWorld,
  cellSize = 0.5,
): WalkabilityReport {
  const box = OCEAN_STAR.enclosureBox;
  const cols = Math.floor((box.maxX - box.minX) / cellSize) + 1;
  const rows = Math.floor((box.maxZ - box.minZ) / cellSize) + 1;

  const cellX = (c: number) => box.minX + c * cellSize;
  const cellZ = (r: number) => box.minZ + r * cellSize;
  const idx = (c: number, r: number) => r * cols + c;

  const walkable = new Uint8Array(cols * rows);
  const heights = new Float32Array(cols * rows);

  // Mark every cell inside the natural arena whose circle does not overlap any solid collider
  const innerR = OCEAN_STAR.playerRadius;
  for (let r = 0; r < rows; r++) {
    const z = cellZ(r);
    for (let c = 0; c < cols; c++) {
      const x = cellX(c);
      const y = supportHeightAt(x, z, world);
      heights[idx(c, r)] = y;
      if (!overlapsCollider(x, z, y, innerR, world)) {
        walkable[idx(c, r)] = 1;
      }
    }
  }

  // Flood fill from spawn
  const sc = clamp(Math.round((world.spawn.x - box.minX) / cellSize), 0, cols - 1);
  const sr = clamp(Math.round((world.spawn.z - box.minZ) / cellSize), 0, rows - 1);
  const visited = new Uint8Array(cols * rows);
  const queue: number[] = [];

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
    [0, -1],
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

  // Count total walkable cells inside the enclosed clearing (excluding exterior outside rocks)
  // Note: exterior cells outside the rock ring are NOT part of the clearing; we identify interior
  // cells by checking whether they are enclosed within the rock ring (not connected to the outer box border).
  const exterior = new Uint8Array(cols * rows);
  const extQ: number[] = [];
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

  // Measure main channel clear width along the central path (z from -7 to +5)
  let mainChannelMinClearWidthM = Infinity;
  for (let z = -7.0; z <= 5.0; z += cellSize) {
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

  // Check each of the 3 zones is reachable from spawn
  const zonesReachable: Record<ZoneId, boolean> = {
    'left-cliff': false,
    'center-path': false,
    'right-terrace': false,
  };
  for (const zId of ['left-cliff', 'center-path', 'right-terrace'] as const) {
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
    zonesReachable,
  };
}
