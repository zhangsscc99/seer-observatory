import * as THREE from "three";
import { finishSteps } from "../frameSteps";
import {
  FLAGSTONE_BASE_NORMAL_SCALE,
  FLAGSTONE_PHYSICAL_PERIOD,
  FLAGSTONE_POM_MAX_DEPTH,
  FLAGSTONE_POM_MAX_DISTANCE,
  FLAGSTONE_POM_STEPS,
  FLAGSTONE_TEXEL_DENSITY,
  FLAGSTONE_TEXTURE_SIZE,
  GATE_CORE_BOUNDS,
  createGateFlagstoneMaterial,
  type FlagstoneInspectionMeta,
  type FlagstoneMortarRowJoints,
} from "./flagstoneMaterial";
import { MaterialBucket, makeBox } from "./geometryUtils";
import {
  getCarvedStoneTextures,
  getFlagstoneTierTextures,
  getWetFlagstoneTextures,
} from "./textures";

export interface GroundResult {
  group: THREE.Group;
  setWetReflection: (scale: number) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/**
 * Coherent 2D world-space value noise so dry / damp / soaked stone slabs form
 * natural draining zones across the street (not noisy checkerboard speckle).
 */
function hash2(ix: number, iz: number): number {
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

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function worldWetnessNoise(wx: number, wz: number): number {
  // Multi-octave coherent runoff field (returns 0..1: 0 = dry, 1 = soaked)
  const n1 = valueNoise2D(wx * 0.24 + 3.1, wz * 0.16 - 1.7);
  const n2 = valueNoise2D(wx * 0.62 - 4.3, wz * 0.45 + 2.9);
  let wet = n1 * 0.68 + n2 * 0.32;

  // Bias wetter around our 5 hero puddle basins so soaked stone seamlessly transitions into standing water
  const puddleCenters: Array<[number, number, number]> = [
    [1.05, 4.15, 2.7],
    [-2.05, 2.25, 2.2],
    [-0.65, -1.75, 2.8],
    [1.85, -4.85, 2.5],
    [-0.15, -8.65, 2.9],
  ];
  for (const [px, pz, pr] of puddleCenters) {
    const d = Math.hypot(wx - px, wz - pz);
    if (d < pr) {
      wet += (1 - d / pr) * 0.48;
    }
  }

  // Sheltered dry strips near right pavilion deep eaves (x > 3.8) and slight high dry patches near left center
  if (wx > 3.9 && wz > -7.5 && wz < 5.0) {
    wet -= 0.24;
  }
  if (wx < -2.6 && wz > 4.2) {
    wet -= 0.22;
  }
  // Slightly drier sheltered patch right beneath the gatehouse roof deck (z around -12, outer edges)
  if (Math.abs(wz + 12.0) < 1.8 && Math.abs(wx) > 2.2) {
    wet -= 0.30;
  }

  return Math.max(0, Math.min(1, wet));
}

/**
 * Creates a chamfered-top irregular rectangular flagstone slab (slightly tapered top edges
 * so wet beveled seams catch realistic specular rim highlights along the street).
 */
function makeFlagstoneSlab(
  w: number,
  d: number,
  h: number,
  x: number,
  yTop: number,
  z: number,
  tiltX: number,
  tiltZ: number,
  uvScale = 0.28,
  bevelInset = 0.025
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  const pos = geo.getAttribute("position");
  const uv = geo.getAttribute("uv");

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    if (py > 0) {
      const sx = Math.max(0.86, (w - bevelInset * 2) / w);
      const sz = Math.max(0.86, (d - bevelInset * 2) / d);
      pos.setXYZ(i, px * sx, py, pz * sz);
    }
    uv.setXY(i, (x + px) * uvScale, (z + pz) * uvScale);
  }

  geo.computeVertexNormals();
  if (tiltX !== 0) geo.rotateX(tiltX);
  if (tiltZ !== 0) geo.rotateZ(tiltZ);
  geo.translate(x, yTop - h * 0.5, z);
  return geo;
}

/**
 * Street Flagstone Ground (M5 upgraded):
 * - Single world-space wetness-driven 2K scanned PBR material (`flagstoneMaterial.ts`, 2.60m period = 787.7 px/m)
 *   replacing the 3 discrete dry/damp/wet slab buckets -> total ground materials = 3, draw calls delta = -2.
 * - Chamfered 3D bluestone slabs aligned to the 2.60m period (staggered 1/3-1/2 running bond) over a deep dark
 *   recessed mortar bed for authentic ref-4.jpg joint depth & contrast.
 * - Legacy procedural helpers (`getWetFlagstoneTextures`, `getFlagstoneTierTextures`, `makeFlagstoneSlab`,
 *   `worldWetnessNoise`) remain intact for reuse.
 */
export function createGround(maxAnisotropy: number): GroundResult {
  return finishSteps(buildGroundSteps(maxAnisotropy));
}

export function* buildGroundSteps(maxAnisotropy: number): Generator<void, GroundResult> {
  const group = new THREE.Group();
  group.name = "WetFlagstoneGround";
  const disposables: Array<{ dispose: () => void }> = [];

  // Keep references to legacy procedural texture functions unused-safe without deleting them
  void getWetFlagstoneTextures;
  void getFlagstoneTierTextures;
  void worldWetnessNoise;

  const curbStoneTex = getCarvedStoneTextures(maxAnisotropy);
  const flagstoneRes = createGateFlagstoneMaterial({
    maxAnisotropy,
    useTransitionMaps: true,
  });
  disposables.push(flagstoneRes);

  // 1. Deep dark recessed mortar & sub-slab street bed (provides crisp dark shadow grooves between 3D chamfered slabs)
  const baseGeo = new THREE.PlaneGeometry(64, 140);
  const baseUv = baseGeo.getAttribute("uv");
  for (let i = 0; i < baseUv.count; i++) {
    baseUv.setXY(i, baseUv.getX(i) * 28, baseUv.getY(i) * 60);
  }
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e21,
    map: curbStoneTex.map,
    normalMap: curbStoneTex.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: curbStoneTex.roughnessMap,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.name = "StreetBaseBed";
  baseMesh.rotation.x = -Math.PI / 2;
  baseMesh.position.set(0, -0.008, -46);
  baseMesh.receiveShadow = true;
  group.add(baseMesh);
  disposables.push(baseGeo, baseMat);

  // 2. Real 3D chamfered bluestone slabs aligned to the 2.60m period (staggered 1/3-1/2), merged into 1 material bucket
  const bucket = new MaterialBucket();
  const rand = seededRand(20260522);
  const slabUvScale = 1.0 / FLAGSTONE_PHYSICAL_PERIOD;

  const streetHalfW = 5.55;
  const zEnd = -101.0;

  // Offset macro-band start so EVERY horizontal joint sits >= 0.35m clear of exact k*2.60m tile-seam lines
  // (16.45 - 8*2.60 = -4.35, -6.95, -9.55, -12.15, -14.75, -17.35; mid splits around -5.60, -8.20, -10.80)
  let zCursor = 16.45;
  let rowIndex = 0;
  let prevStagger = 0;

  const zRows: number[] = [];
  const xJointsByRow: FlagstoneMortarRowJoints[] = [];

  const nudgeAwayFromSeam = (val: number): number => {
    const nearest = Math.round(val / FLAGSTONE_PHYSICAL_PERIOD) * FLAGSTONE_PHYSICAL_PERIOD;
    const diff = val - nearest;
    if (Math.abs(diff) < 0.3) {
      return nearest + (diff >= 0 ? 0.34 : -0.34);
    }
    return val;
  };

  while (zCursor > zEnd) {
    const isFarNorth = zCursor < -42.0;
    let rowDepths: number[];
    if (isFarNorth) {
      rowDepths = [2.15 + rand() * 0.65];
    } else {
      // Split each 2.60m world period into 2 hand-hewn courses summing cleanly to 2.60m,
      // keeping both macro and mid-band joints well clear of k*2.60m seam lines
      const d1 = 1.18 + rand() * 0.24; // [1.18, 1.42]
      const d2 = FLAGSTONE_PHYSICAL_PERIOD - d1;
      rowDepths = [d1, d2];
    }

    for (const rowDepth of rowDepths) {
      yield;
      if (zCursor <= zEnd) break;
      const zTopEdge = zCursor;
      const zBotEdge = zCursor - rowDepth;
      const zCenter = (zTopEdge + zBotEdge) * 0.5;
      const rowHalfW = isFarNorth
        ? Math.max(4.2, streetHalfW - ((-42.0 - zCursor) / 60.0) * 1.25)
        : streetHalfW;

      // Record horizontal mortar lines inside gate core for inspection metadata
      if (zTopEdge <= GATE_CORE_BOUNDS.maxZ + 0.1 && zTopEdge >= GATE_CORE_BOUNDS.minZ - 0.1) {
        zRows.push(Number(zTopEdge.toFixed(4)));
      }

      // Stagger each row by 1/3 to 1/2 of a ~1.30m slab width relative to previous row
      const staggerStep = (0.34 + rand() * 0.16) * 1.3;
      const stagger = (prevStagger + staggerStep) % 1.3;
      prevStagger = stagger;

      // Build column X edges from -rowHalfW to +rowHalfW (strictly clear of x = k*2.60m seam lines)
      const colEdges: number[] = [-rowHalfW];
      let xCur = -rowHalfW + 0.65 + stagger * 0.72;
      while (xCur < rowHalfW - 0.62) {
        const prevX = colEdges[colEdges.length - 1];
        let candidate = Math.min(rowHalfW - 0.55, Math.max(prevX + 0.68, xCur));
        if (!isFarNorth) {
          candidate = nudgeAwayFromSeam(candidate);
          // Re-verify minimum slab width after seam nudge (push to far side of seam if needed)
          if (candidate < prevX + 0.62) {
            const nearest = Math.round(candidate / FLAGSTONE_PHYSICAL_PERIOD) * FLAGSTONE_PHYSICAL_PERIOD;
            candidate = nearest + 0.34;
          }
        }
        if (candidate > prevX + 0.58 && candidate < rowHalfW - 0.52) {
          colEdges.push(candidate);
        }
        const stepW = isFarNorth ? 1.85 + rand() * 0.95 : 1.04 + rand() * 0.54;
        xCur = candidate + stepW;
      }
      colEdges.push(rowHalfW);

      const rowXJoints: number[] = [];
      for (let c = 0; c < colEdges.length - 1; c++) {
        const x0 = colEdges[c];
        const x1 = colEdges[c + 1];
        if (c > 0) {
          rowXJoints.push(Number(x0.toFixed(4)));
        }
        const slabW = x1 - x0;
        const xCenter = (x0 + x1) * 0.5;
        // Authentic 3.4-4.6cm mortar joints (harmonious with scanned bluestone crevices, zero waffle trenches)
        const gapX = 0.034 + rand() * 0.012;
        const gapZ = 0.034 + rand() * 0.012;

        const crown = (1 - Math.pow(Math.abs(xCenter) / rowHalfW, 2)) * 0.028;
        const yTop = crown + (rand() - 0.5) * 0.006;

        bucket.add(
          "flagstone",
          makeFlagstoneSlab(
            Math.max(0.4, slabW - gapX),
            Math.max(0.4, rowDepth - gapZ),
            0.042,
            xCenter,
            yTop,
            zCenter,
            (rand() - 0.5) * 0.008,
            (rand() - 0.5) * 0.008,
            slabUvScale,
            0.016
          )
        );
      }

      if (zTopEdge >= GATE_CORE_BOUNDS.minZ - 0.1 && zBotEdge <= GATE_CORE_BOUNDS.maxZ + 0.1) {
        xJointsByRow.push({
          zMin: Number(zBotEdge.toFixed(4)),
          zMax: Number(zTopEdge.toFixed(4)),
          xs: rowXJoints,
        });
      }

      zCursor = zBotEdge;
      rowIndex += 1;
    }
  }
  void rowIndex;

  // Raised stone street curbs aligned with foreground street walls (±3.30m) and post-gate street
  for (const side of [-1, 1]) {
    yield;
    const curbX = side * 5.72;
    let cz = 15.0;
    while (cz > -100.0) {
      yield;
      const segLen = cz > -32 ? 1.4 + rand() * 1.1 : 4.2;
      const gap = 0.04;
      const segMidZ = cz - segLen * 0.5;
      const inFrontStreet = segMidZ > -10.2;
      const curbH = (inFrontStreet ? 0.09 : 0.14) + (rand() - 0.5) * 0.015;
      const dynCurbX = inFrontStreet
        ? side > 0 && segMidZ > 5.3
          ? 3.74
          : side * 3.44
        : cz < -42
          ? side * Math.max(4.35, 5.72 - ((-42 - cz) / 60) * 1.35)
          : curbX;
      bucket.add(
        "curb",
        makeBox(inFrontStreet ? 0.30 : 0.36, curbH, segLen - gap, dynCurbX, curbH * 0.5 - 0.01, segMidZ, 0, 0, 0, 0.55)
      );
      if (!inFrontStreet && cz > -32) {
        bucket.add(
          "curb",
          makeBox(
            0.95,
            0.1,
            segLen - gap,
            side * 6.38,
            0.04,
            segMidZ,
            0,
            0,
            0,
            0.45
          )
        );
      }
      cz -= segLen;
    }
  }

  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x787d7c,
    map: curbStoneTex.map,
    normalMap: curbStoneTex.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: curbStoneTex.roughnessMap,
    roughness: 0.62,
    metalness: 0.03,
    envMapIntensity: 0.8,
  });

  const built = yield* bucket.buildGroupSteps(
    "FlagstoneSlabsAndCurbs",
    {
      flagstone: flagstoneRes.material,
      curb: curbMat,
    },
    { castShadow: false, receiveShadow: true }
  );
  group.add(built.group);
  disposables.push(...built.disposables, curbMat);

  // Read-only verification & inspection metadata (texel density, 20-point roughness evaluator, mortar grid)
  const inspectionMeta: FlagstoneInspectionMeta = {
    physicalPeriod: FLAGSTONE_PHYSICAL_PERIOD,
    textureSize: FLAGSTONE_TEXTURE_SIZE,
    texelDensityPxPerM: FLAGSTONE_TEXEL_DENSITY,
    tileOrigin: { x: 0, z: 0 },
    gateCoreBounds: { ...GATE_CORE_BOUNDS },
    pomMaxDistance: FLAGSTONE_POM_MAX_DISTANCE,
    pomMaxDepth: FLAGSTONE_POM_MAX_DEPTH,
    pomSteps: FLAGSTONE_POM_STEPS,
    normalScale: FLAGSTONE_BASE_NORMAL_SCALE,
    groundMaterialCount: 3,
    texturesLoaded: flagstoneRes.texturesLoaded,
    evaluateSurfaceAt: flagstoneRes.evaluateSurfaceAt,
    mortarLines: {
      zRows,
      xJointsByRow,
    },
  };

  group.userData.flagstone = inspectionMeta;
  const flagstoneMesh = built.group.getObjectByName("FlagstoneSlabsAndCurbs_flagstone");
  if (flagstoneMesh) {
    flagstoneMesh.userData.flagstone = inspectionMeta;
  }

  const dispose = (): void => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return { group, setWetReflection: flagstoneRes.setWetReflection, dispose };
}
