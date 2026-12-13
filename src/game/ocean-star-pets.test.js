// src/game/ocean-star-pets.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

// src/game/ocean-star-names.ts
var SHALLOW_WATER_TITLE = "\u6D77\u6D0B\u661F\u6D45\u6C34\u533A";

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
function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
var damp = (rate, dt2) => 1 - Math.exp(-rate * dt2);

// src/game/ocean-star.ts
var WORLD_EXPANSION_SPEC = {
  baselineWalkableAreaM2: 227,
  minExpansionFactor: 4,
  terrainSizeM: 240,
  chunkGrid: 5,
  chunkSizeM: 48,
  nearRadiusM: 16,
  midRadiusM: 46,
  farRadiusM: 195
};
var FOREGROUND_FRAME_SPECS = [
  {
    id: "fg-frame-left",
    side: "left",
    x: -2.42,
    z: 10.15,
    rockScale: { x: 0.86, y: 0.78, z: 0.74 },
    coralHeight: 0.66,
    rotY: 0.42,
    totalHeight: 1.42,
    radius: 0.72
  },
  {
    id: "fg-frame-right",
    side: "right",
    x: 2.78,
    z: 9.8,
    rockScale: { x: 0.82, y: 0.68, z: 0.72 },
    coralHeight: 0.62,
    rotY: -0.58,
    totalHeight: 1.26,
    radius: 0.7
  }
];
var OCEAN_STAR = {
  id: "ocean-star",
  title: SHALLOW_WATER_TITLE,
  spawn: { x: 0.25, y: 0, z: 6, heading: Math.PI },
  playerRadius: 0.42,
  playerHeight: 1.35,
  /** Scaled visible hero mesh height in Ocean Star (matches playerHeight & 18–25% REF1 framing) */
  heroVisualHeight: 1.28,
  walkSpeed: 4.8,
  runSpeed: 9.12,
  sprintMultiplier: 1.9,
  sprintRiseTau: 0.06,
  sprintFallTau: 0.065,
  /** World Y height of the underwater surface dome (matches shader uWaterSurfaceY). */
  waterSurfaceY: 16.5,
  /** Safe underwater ceiling for hero feet so hero head (~+1.35m) stays safely below the water surface dome. */
  maxSwimY: 13.5,
  /** Soft ceiling cushion band (m) below maxSwimY for smooth deceleration before surface stop. */
  swimCeilingCushion: 1.2,
  /** Steady upward swim speed (m/s) when holding ascend (Space / #osAscendBtn). */
  swimAscendSpeed: 1.85,
  /** Steady downward swim speed (m/s) when holding descend (Ctrl / Q / #osDescendBtn). */
  swimDescendSpeed: 2.45,
  /** Smooth acceleration damping time constant (s) for vertical swim start (no instant snap). */
  swimAccelTau: 0.11,
  /** Smooth deceleration damping time constant (s) for vertical swim stop (reaches 0 within <=0.4s). */
  swimStopTau: 0.068,
  /** Gentle buoyancy float bobbing amplitude (m) and angular frequency (rad/s) while hovering mid-water. */
  hoverBobAmp: 0.085,
  hoverBobFreq: 1.65,
  /** Outer horizontal soft swim bounds keeping mid-water swimming within the 8.1x expanded lagoon. */
  swimBounds: { minX: -46, maxX: 46, minZ: -34, maxZ: 46 },
  landCrouchDuration: 0.24,
  /** Maximum single-step vertical rise (m) for smooth grounded auto step-up (A31/A35 <= 0.35m). */
  maxStepHeight: 0.35,
  /** Maximum walkable continuous terrain slope in degrees (A36 = 50°; <=50° walkable, >50° blocked). */
  maxWalkableSlopeDeg: 50,
  minSafeY: -0.3,
  /** Outer evaluation box for flood-fill leak detection (must never be reached) */
  enclosureBox: { minX: -50, maxX: 50, minZ: -44, maxZ: 50 },
  /** Representative waypoints for the 3 interconnected playable zones */
  zoneWaypoints: {
    "left-cliff": { x: -4.2, z: 0.5 },
    "center-path": { x: 0.2, z: -2 },
    "right-terrace": { x: 6.4, z: -4.2 }
  }
};
function rgbToHueDeg(rgb) {
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d <= 1e-6) return 0;
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return Number(((h % 360 + 360) % 360).toFixed(2));
}
function rgbToLuma(rgb) {
  return Number((0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b).toFixed(2));
}
var CORE_PRIMARY_RGB = { r: 108, g: 224, b: 238 };
var NORTH_PRIMARY_RGB = { r: 196, g: 82, b: 172 };
var EAST_PRIMARY_RGB = { r: 44, g: 72, b: 156 };
var SOUTH_PRIMARY_RGB = { r: 204, g: 158, b: 58 };
var BIOME_SPECS = {
  core: {
    id: "core",
    nameZh: "\u6838\u5FC3\u6D45\u6C34\u533A",
    subtitleZh: "\u6696\u767D\u6C99 + \u9752\u84DD \xB7 \u6700\u4EAE\u6D45\u6C34\u73CA\u745A\u9053",
    waypoint: { x: 0.2, z: 2 },
    camera: {
      name: "biome-core",
      label: "\u751F\u6001\u5E26 1 \xB7 \u6838\u5FC3\u6D45\u6C34\u533A",
      pos: { x: 0.2, y: 1.9, z: 5.8 },
      lookAt: { x: -0.5, y: 7.7, z: -5.2 },
      fov: 54
    },
    primaryColor: CORE_PRIMARY_RGB,
    primaryHueDeg: rgbToHueDeg(CORE_PRIMARY_RGB),
    targetLuma: rgbToLuma(CORE_PRIMARY_RGB),
    groundSandTint: [1, 1, 1],
    groundWetTint: [1, 1, 1],
    groundRockTint: [1, 1, 1],
    groundRoughness: 0.52,
    sandRippleAmp: 1,
    fogColorHex: 5677276,
    fogMidHex: 6203618,
    fogFarHex: 4753614,
    heightFogHex: 5150420,
    fogDensityMul: 0.88,
    lightIntensity: 1.18,
    sunColorHex: 16761966,
    hemiSkyHex: 10803446,
    hemiGroundHex: 6457010,
    hemiIntensity: 1.24,
    godRayBoost: 1.06,
    densityTier: "medium",
    targetDensityMin: 0.9,
    targetDensityMax: 2.4
  },
  north: {
    id: "north",
    nameZh: "\u5317\u73CA\u745A\u6797",
    subtitleZh: "\u7C89\u7D2B\u9971\u548C \xB7 \u5BC6\u5EA6\u6700\u9AD8 \xB7 \u6797\u4E0B\u5FAE\u6697",
    waypoint: { x: -4.2, z: -8.6 },
    camera: {
      name: "biome-north",
      label: "\u751F\u6001\u5E26 2 \xB7 \u5317\u73CA\u745A\u6797",
      pos: { x: -2, y: 2.45, z: -4.4 },
      lookAt: { x: -5.2, y: 1.25, z: -10.2 },
      fov: 46
    },
    primaryColor: NORTH_PRIMARY_RGB,
    primaryHueDeg: rgbToHueDeg(NORTH_PRIMARY_RGB),
    targetLuma: rgbToLuma(NORTH_PRIMARY_RGB),
    groundSandTint: [1.46, 0.62, 1.22],
    groundWetTint: [1.38, 0.54, 1.18],
    groundRockTint: [1.38, 0.66, 1.28],
    groundRoughness: 0.74,
    sandRippleAmp: 0.65,
    fogColorHex: 8284294,
    fogMidHex: 8547466,
    fogFarHex: 6837874,
    heightFogHex: 7758464,
    fogDensityMul: 1.16,
    lightIntensity: 0.78,
    sunColorHex: 15721192,
    hemiSkyHex: 12759240,
    hemiGroundHex: 6969972,
    hemiIntensity: 1.46,
    godRayBoost: 0.82,
    densityTier: "highest",
    targetDensityMin: 2.4,
    targetDensityMax: 7.5
  },
  east: {
    id: "east",
    nameZh: "\u4E1C\u65AD\u5D16",
    subtitleZh: "\u51B7\u975B\u6DF1\u6C9F \xB7 \u6700\u6697 \xB7 \u4F53\u79EF\u5149\u67F1\u76DB\u5927",
    waypoint: { x: 8.2, z: 0.8 },
    camera: {
      name: "biome-east",
      label: "\u751F\u6001\u5E26 3 \xB7 \u4E1C\u65AD\u5D16",
      pos: { x: 4.4, y: 2.1, z: 5.4 },
      lookAt: { x: 10.2, y: 3.9, z: -2.6 },
      fov: 50
    },
    primaryColor: EAST_PRIMARY_RGB,
    primaryHueDeg: rgbToHueDeg(EAST_PRIMARY_RGB),
    targetLuma: rgbToLuma(EAST_PRIMARY_RGB),
    groundSandTint: [0.16, 0.18, 0.96],
    groundWetTint: [0.12, 0.14, 0.92],
    groundRockTint: [0.22, 0.24, 1.02],
    groundRoughness: 0.88,
    sandRippleAmp: 0.45,
    fogColorHex: 3425894,
    fogMidHex: 3952240,
    fogFarHex: 2767448,
    heightFogHex: 3293792,
    fogDensityMul: 1.78,
    lightIntensity: 0.24,
    sunColorHex: 12765404,
    hemiSkyHex: 6846104,
    hemiGroundHex: 2897486,
    hemiIntensity: 0.26,
    godRayBoost: 1.95,
    densityTier: "low",
    targetDensityMin: 0.15,
    targetDensityMax: 1.2
  },
  south: {
    id: "south",
    nameZh: "\u5357\u6C99\u539F",
    subtitleZh: "\u6696\u9EC4\u98CE\u7EB9\u6C99 \xB7 \u5F00\u9614\u660E\u4EAE",
    waypoint: { x: 0.4, z: 11.4 },
    camera: {
      name: "biome-south",
      label: "\u751F\u6001\u5E26 4 \xB7 \u5357\u6C99\u539F",
      pos: { x: -0.4, y: 3.65, z: 6.4 },
      lookAt: { x: 0.4, y: -0.45, z: 14.2 },
      fov: 46
    },
    primaryColor: SOUTH_PRIMARY_RGB,
    primaryHueDeg: rgbToHueDeg(SOUTH_PRIMARY_RGB),
    targetLuma: rgbToLuma(SOUTH_PRIMARY_RGB),
    groundSandTint: [1.14, 0.96, 0.46],
    groundWetTint: [1.1, 0.9, 0.42],
    groundRockTint: [1.1, 0.88, 0.56],
    groundRoughness: 0.42,
    sandRippleAmp: 2.35,
    fogColorHex: 5535878,
    fogMidHex: 6062220,
    fogFarHex: 4614266,
    heightFogHex: 5404292,
    fogDensityMul: 0.78,
    lightIntensity: 0.82,
    sunColorHex: 16049346,
    hemiSkyHex: 11453118,
    hemiGroundHex: 7892056,
    hemiIntensity: 0.71,
    godRayBoost: 0.96,
    densityTier: "low",
    targetDensityMin: 0.08,
    targetDensityMax: 0.85
  }
};
var CORAL_PULSE_SPEC = {
  minIntensity: 0.9,
  maxIntensity: 1.1,
  periodSec: 6.4
};
var WATER_DEPTH_BANDS = [
  {
    id: "shallow",
    labelZh: "\u6D45\u4EAE\u9752",
    minDepthM: 0,
    maxDepthM: 6,
    colorHex: 4909304,
    rgb: { r: 74, g: 232, b: 248 }
  },
  {
    id: "mid-shoal",
    labelZh: "\u4E2D\u6D45\u9752\u84DD",
    minDepthM: 6,
    maxDepthM: 12,
    colorHex: 2009320,
    rgb: { r: 30, g: 168, b: 232 }
  },
  {
    id: "deep-reef",
    labelZh: "\u6DF1\u6D77\u94B4\u84DD",
    minDepthM: 12,
    maxDepthM: 16,
    colorHex: 938664,
    rgb: { r: 14, g: 82, b: 168 }
  },
  {
    id: "abyss",
    labelZh: "\u6DF1\u58A8\u84DD",
    minDepthM: 16,
    maxDepthM: 28,
    colorHex: 399428,
    rgb: { r: 6, g: 24, b: 68 }
  }
];
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
function hash2D(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + 1442695041;
  n = (n ^ n >>> 13) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ n >>> 16) >>> 0) / 4294967295;
}
function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  const v = a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  return v * 2 - 1;
}
function fbm2D(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const rx = (x * 0.8 - z * 0.6) * freq;
    const rz = (x * 0.6 + z * 0.8) * freq;
    sum += amp * valueNoise2D(rx, rz);
    norm += amp;
    amp *= 0.48;
    freq *= 2.07;
  }
  return sum / Math.max(1e-6, norm);
}
function pathCenterXAt(z) {
  return -0.55 + 0.14 * z + Math.sin(z * 0.24 + 0.4) * 0.95;
}
var SEABED_CURRENT_DIR = { x: 0.34, z: 0.94 };
function lagoonBoundaryRadiusAt(angleRad) {
  const mod = 1 + 0.055 * Math.sin(angleRad * 3 + 0.4) + 0.035 * Math.cos(angleRad * 5 - 0.9);
  return { rx: 37.5 * mod, rz: 28.5 * mod };
}
function lagoonBoundaryPointAt(angleRad) {
  const { rx, rz } = lagoonBoundaryRadiusAt(angleRad);
  let x = Math.sin(angleRad) * rx;
  let z = 9.5 + Math.cos(angleRad) * rz;
  if (z < -12) {
    const centerFactor = 1 - smoothstep(7, 22, Math.abs(x));
    const targetZ = -14.8;
    z = z * (1 - centerFactor * 0.72) + Math.max(z, targetZ) * (centerFactor * 0.72);
  }
  return { x, z };
}
function lagoonNormalizedRadius(x, z) {
  const dz = z - 9.5;
  const ang = Math.atan2(x, dz);
  const bp = lagoonBoundaryPointAt(ang);
  const bx = bp.x;
  const bz = bp.z - 9.5;
  const bLen = Math.hypot(bx, bz);
  const pLen = Math.hypot(x, dz);
  return pLen / Math.max(1e-4, bLen);
}
function rawTerrainHeightAt(x, z) {
  const pathCenter = pathCenterXAt(z);
  const pathDist = Math.abs(x - pathCenter);
  const coreDist = Math.hypot(x, z - 1);
  const coreMask = 1 - smoothstep(8, 19, coreDist);
  const pathMask = (1 - smoothstep(1.2, 5.4, pathDist)) * (0.35 + 0.65 * coreMask);
  const coreMacroDune = coreMask === 0 ? 0 : fbm2D(x * 0.082 + 3.1, z * 0.082 - 1.7, 3) * 0.34;
  const outerLagoonDune = coreMask === 1 ? 0 : 0.1 + fbm2D(x * 0.034 + 2.1, z * 0.034 - 3.4, 3) * 0.58 + fbm2D(x * 0.074 - 4.2, z * 0.074 + 1.9, 2) * 0.16;
  const macroDune = coreMacroDune * coreMask + outerLagoonDune * (1 - coreMask);
  const channelBank = smoothstep(1.6, 5.8, pathDist) * (1 - smoothstep(7.5, 13, pathDist)) * 0.16 * coreMask;
  const mesoDrift = fbm2D(x * 0.23 - 5.4, z * 0.21 + 2.8, 3) * (0.115 * coreMask + 0.08 * (1 - coreMask));
  const scourPocket = coreMask === 0 ? 0 : fbm2D(x * 0.42 + 8.1, z * 0.38 - 4.6, 2) * 0.045 * coreMask;
  const southPlainMask = smoothstep(6.2, 10.2, z);
  const flowPhase = ((x - pathCenter * 0.32 * coreMask) * SEABED_CURRENT_DIR.x + z * SEABED_CURRENT_DIR.z) * 2.45 + fbm2D(x * 0.26 + 1.5, z * 0.26 - 2.3, 2) * 1.45;
  const sandRipple = (Math.sin(flowPhase) + 0.28 * Math.sin(flowPhase * 2 - 0.55)) * 0.026 * (0.45 + 0.55 * pathMask + 1.05 * southPlainMask * (0.35 + 0.65 * coreMask)) * (0.55 + 0.45 * coreMask);
  const swaleDip = -0.14 * pathMask * (1 - southPlainMask * 0.65 * coreMask);
  const northIncline = (1 - smoothstep(-14.5, -2, z)) * 0.3 * coreMask;
  const eastIncline = smoothstep(2.6, 12.5, x) * 0.26 * coreMask;
  const westShelf = (1 - smoothstep(-11.5, -3.8, x)) * 0.28 * coreMask;
  const nwGate = (1 - smoothstep(-16.5, -10.5, x)) * (1 - smoothstep(-16.5, -10.5, z));
  const nwShoulder = nwGate * 1.38;
  const uLagoon = lagoonNormalizedRadius(x, z);
  const rimMask = smoothstep(1.06, 1.68, uLagoon);
  const amphitheaterMask = smoothstep(1.48, 2.75, uLagoon);
  const northMask = 1 - smoothstep(-72, -32, z);
  let outerRimRise = 0;
  let farAmphitheater = 0;
  let farNorthRise = 0;
  if (rimMask !== 0 || amphitheaterMask !== 0 || northMask !== 0) {
    const northArchValley = (1 - smoothstep(-58, -14, z)) * (1 - smoothstep(14, 34, Math.abs(x)));
    const mWarpX = x + fbm2D(x * 0.022 + 4.3, z * 0.022 - 2.9, 2) * 14;
    const mWarpZ = z + fbm2D(x * 0.022 - 6.1, z * 0.022 + 5.2, 2) * 14;
    const mRidged = 1 - Math.abs(fbm2D(mWarpX * 0.036 + 1.8, mWarpZ * 0.036 - 3.2, 3)) * 1.45;
    const mPeaks = clamp(mRidged, 0, 1);
    if (rimMask !== 0) {
      outerRimRise = rimMask * (3.2 + fbm2D(x * 0.045 + 9.2, z * 0.045 - 4.1, 3) * 1.5 + mPeaks * 1.6) * (1 - northArchValley * 0.8);
    }
    if (amphitheaterMask !== 0) {
      const mTerrace = Math.sin(mPeaks * Math.PI * 5) * 0.04;
      farAmphitheater = amphitheaterMask * (5.2 + (mPeaks + mTerrace) * 3.8 + fbm2D(x * 0.026 - 3.7, z * 0.026 + 6.4, 3) * 2.2) * (1 - northArchValley * 0.72);
    }
    if (northMask !== 0) {
      farNorthRise = northMask * (2 + Math.max(0, fbm2D(x * 0.048, z * 0.048, 3)) * 1.6 + mPeaks * 1.2) * (1 - northArchValley * 0.75);
    }
  }
  const playableCore = 0.16 + (macroDune + mesoDrift + scourPocket) * (1 - 0.34 * pathMask) + channelBank + sandRipple + swaleDip + northIncline + eastIncline * 0.78 + westShelf * 0.72;
  let totalH = Math.min(14.8, Math.max(0.01, playableCore + nwShoulder + outerRimRise + farAmphitheater + farNorthRise));
  if (x > 1 && x < 42 && z < -4 && z > -46) {
    const tLoc = worldToTerraceLocal(x, z);
    if (tLoc.s >= -1.2 && tLoc.s <= 39.5) {
      const cu = sandstoneTerraceCenterU(tLoc.s);
      const relU = tLoc.u - cu;
      const hw = sandstoneTerraceHalfWidths(tLoc.s);
      const stairY = sandstoneTerraceApproxY(tLoc.s);
      const insideTread = relU >= -hw.halfWidthL - 0.55 && relU <= hw.halfWidthR + 0.55 && tLoc.s <= 33.1;
      if (insideTread && tLoc.s >= -0.4) {
        totalH = Math.min(totalH, Math.max(0.15, stairY - 0.42));
      } else if (tLoc.s >= 9) {
        const sideDist = relU < -hw.halfWidthL ? -relU - hw.halfWidthL : relU > hw.halfWidthR ? relU - hw.halfWidthR : Math.max(0, tLoc.s - 33.1);
        const flankMask = (1 - smoothstep(0.4, 9.5, sideDist)) * smoothstep(9, 16.5, tLoc.s) * (1 - smoothstep(35, 39.5, tLoc.s));
        if (flankMask > 1e-3) {
          const shoulderTarget = Math.min(15.6, Math.max(totalH, (stairY - 1.1) * (0.72 + 0.28 * (1 - smoothstep(0, 5.5, sideDist)))));
          totalH = Math.max(totalH, totalH * (1 - flankMask) + shoulderTarget * flankMask);
        }
      }
    }
  }
  return Math.max(0.01, totalH);
}
var TERRAIN_CACHE_SIZE = 2048;
var terrainCache = new Float64Array(TERRAIN_CACHE_SIZE * 3);
var terrainQuery = new Float64Array(2);
var terrainQueryBits = new Uint32Array(terrainQuery.buffer);
function terrainHeightAt(x, z) {
  terrainQuery[0] = x;
  terrainQuery[1] = z;
  const hash = Math.imul(terrainQueryBits[0] ^ terrainQueryBits[1], 2246822519) ^ Math.imul(terrainQueryBits[2] ^ terrainQueryBits[3], 3266489917);
  const slot = ((hash ^ hash >>> 16) & TERRAIN_CACHE_SIZE - 1) * 3;
  const cached = terrainCache[slot + 2];
  if (cached > 0 && Object.is(x, terrainCache[slot]) && Object.is(z, terrainCache[slot + 1])) return cached;
  const e = 0.55;
  const c = rawTerrainHeightAt(x, z);
  const n1 = rawTerrainHeightAt(x + e, z);
  const n2 = rawTerrainHeightAt(x - e, z);
  const n3 = rawTerrainHeightAt(x, z + e);
  const n4 = rawTerrainHeightAt(x, z - e);
  const height = Math.max(0.01, c * 0.44 + (n1 + n2 + n3 + n4) * 0.14);
  terrainCache[slot] = x;
  terrainCache[slot + 1] = z;
  terrainCache[slot + 2] = height;
  return height;
}
function zoneAt(x, z) {
  if (x <= -2.6) return "left-cliff";
  if (x >= 4 || x >= 2.8 && z <= -3.5) return "right-terrace";
  return "center-path";
}
function biomeWeightsAt(x, z) {
  const wobble = fbm2D(x * 0.16 + 2.7, z * 0.16 - 3.4, 2) * 0.7;
  const wNorthRaw = (1 - smoothstep(-8.2, -5.2, z + wobble * 0.65)) * (1 - smoothstep(4, 6.6, x + wobble * 0.55));
  const wEastRaw = smoothstep(4, 6.8, x + wobble * 0.7) * (1 - smoothstep(6.2, 8.8, z + wobble * 0.55));
  const wSouthRaw = smoothstep(7.8, 10.6, z + wobble * 0.65);
  const outerSum = wNorthRaw + wEastRaw + wSouthRaw;
  const wCoreRaw = Math.max(0, 1 - Math.min(1, outerSum));
  const total = wCoreRaw + wNorthRaw + wEastRaw + wSouthRaw;
  if (total <= 1e-6) return { core: 1, north: 0, east: 0, south: 0 };
  return {
    core: wCoreRaw / total,
    north: wNorthRaw / total,
    east: wEastRaw / total,
    south: wSouthRaw / total
  };
}
function biomeAt(x, z) {
  const w = biomeWeightsAt(x, z);
  let best = "core";
  let bestV = w.core;
  if (w.north > bestV) {
    best = "north";
    bestV = w.north;
  }
  if (w.east > bestV) {
    best = "east";
    bestV = w.east;
  }
  if (w.south > bestV) {
    best = "south";
  }
  return best;
}
var SANDSTONE_TERRACE_SPEC = {
  pos: { x: 7.4, y: 0, z: -9.8 },
  rotY: -0.44,
  localZOrigin: 2.65,
  walkableEndS: 32.85,
  summitStartS: 29.21,
  summitMidS: 31,
  summitTopY: 15.48,
  waterSurfaceGapM: Number((OCEAN_STAR.waterSurfaceY - 15.48).toFixed(2))
};
function buildSandstoneTerraceTiers() {
  const tiers = [
    // Lower 3 broad entrance steps (matches REF1/REF5/REF6 foreground terrace apron, rise <= 0.33m)
    { sStart: 0, sEnd: 1.35, topY: 0.44, halfWidthL: 2.55, halfWidthR: 3.6, walkable: true },
    { sStart: 1.35, sEnd: 2.7, topY: 0.77, halfWidthL: 2.5, halfWidthR: 3.85, walkable: true },
    { sStart: 2.7, sEnd: 3.95, topY: 1.1, halfWidthL: 2.45, halfWidthR: 4.1, walkable: true },
    // Lower ascending staircase flight (12 steps x 0.56m tread x 0.33m rise = 30.5° <= 50°)
    { sStart: 3.95, sEnd: 4.51, topY: 1.43, halfWidthL: 2.44, halfWidthR: 4.22, walkable: true },
    { sStart: 4.51, sEnd: 5.07, topY: 1.76, halfWidthL: 2.43, halfWidthR: 4.34, walkable: true },
    { sStart: 5.07, sEnd: 5.63, topY: 2.09, halfWidthL: 2.42, halfWidthR: 4.45, walkable: true },
    { sStart: 5.63, sEnd: 6.19, topY: 2.42, halfWidthL: 2.41, halfWidthR: 4.56, walkable: true },
    { sStart: 6.19, sEnd: 6.75, topY: 2.75, halfWidthL: 2.4, halfWidthR: 4.66, walkable: true },
    { sStart: 6.75, sEnd: 7.31, topY: 3.08, halfWidthL: 2.39, halfWidthR: 4.76, walkable: true },
    { sStart: 7.31, sEnd: 7.87, topY: 3.41, halfWidthL: 2.38, halfWidthR: 4.85, walkable: true },
    { sStart: 7.87, sEnd: 8.43, topY: 3.74, halfWidthL: 2.37, halfWidthR: 4.94, walkable: true },
    { sStart: 8.43, sEnd: 8.99, topY: 4.07, halfWidthL: 2.36, halfWidthR: 5.02, walkable: true },
    { sStart: 8.99, sEnd: 9.55, topY: 4.4, halfWidthL: 2.35, halfWidthR: 5.09, walkable: true },
    { sStart: 9.55, sEnd: 10.11, topY: 4.73, halfWidthL: 2.35, halfWidthR: 5.15, walkable: true },
    { sStart: 10.11, sEnd: 10.67, topY: 5.06, halfWidthL: 2.34, halfWidthR: 5.2, walkable: true },
    // Mid-terrace scenic landing 1 (y = 5.39m)
    { sStart: 10.67, sEnd: 12.15, topY: 5.39, halfWidthL: 2.34, halfWidthR: 5.24, walkable: true }
  ];
  let s = 12.15;
  let y = 5.39;
  for (let i = 0; i < 15; i++) {
    const t = (i + 1) / 15;
    const sNext = Number((s + 0.54).toFixed(3));
    y = Number((y + 0.33).toFixed(3));
    tiers.push({
      sStart: s,
      sEnd: sNext,
      topY: y,
      halfWidthL: Number((2.34 - t * 0.14).toFixed(3)),
      halfWidthR: Number((5.24 - t * 1.94).toFixed(3)),
      walkable: true
    });
    s = sNext;
  }
  const landing2End = Number((s + 1.4).toFixed(3));
  y = Number((y + 0.33).toFixed(3));
  tiers.push({
    sStart: s,
    sEnd: landing2End,
    topY: y,
    halfWidthL: 2.24,
    halfWidthR: 3.3,
    walkable: true
  });
  s = landing2End;
  for (let i = 0; i < 14; i++) {
    const t = (i + 1) / 14;
    const sNext = Number((s + 0.54).toFixed(3));
    y = Number((y + 0.32).toFixed(3));
    tiers.push({
      sStart: s,
      sEnd: sNext,
      topY: y,
      halfWidthL: Number((2.24 + t * 0.22).toFixed(3)),
      halfWidthR: Number((3.3 - t * 0.12).toFixed(3)),
      walkable: true
    });
    s = sNext;
  }
  tiers.push({
    sStart: s,
    sEnd: SANDSTONE_TERRACE_SPEC.walkableEndS,
    topY: SANDSTONE_TERRACE_SPEC.summitTopY,
    halfWidthL: 2.75,
    halfWidthR: 3.25,
    walkable: true
  });
  tiers.push({
    sStart: SANDSTONE_TERRACE_SPEC.walkableEndS,
    sEnd: 34.8,
    topY: 16.02,
    halfWidthL: 2.65,
    halfWidthR: 3.35,
    walkable: false
  });
  return tiers;
}
var SANDSTONE_TERRACE_TIERS = buildSandstoneTerraceTiers();
function sandstoneTerraceCenterU(s) {
  if (s <= 12.15) {
    return -2.85 + s * 0.44 + Math.sin(s * 0.26) * 0.24;
  }
  const baseU = -2.85 + 12.15 * 0.44 + Math.sin(12.15 * 0.26) * 0.24;
  const baseSlope = 0.44 + Math.cos(12.15 * 0.26) * 0.24 * 0.26;
  const ds = s - 12.15;
  const targetSlope = 0.2;
  const blendLen = 6;
  const integral = targetSlope * ds + (baseSlope - targetSlope) * blendLen * (1 - Math.exp(-ds / blendLen));
  return baseU + integral + Math.sin(ds * 0.24) * 0.16;
}
function sandstoneTerraceHalfWidths(s) {
  const tiers = SANDSTONE_TERRACE_TIERS;
  if (s <= tiers[0].sStart) {
    return { halfWidthL: tiers[0].halfWidthL, halfWidthR: tiers[0].halfWidthR };
  }
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    if (s <= t.sEnd) {
      return { halfWidthL: t.halfWidthL, halfWidthR: t.halfWidthR };
    }
  }
  const last = tiers[tiers.length - 1];
  return { halfWidthL: last.halfWidthL, halfWidthR: last.halfWidthR };
}
function sandstoneTerraceApproxY(s) {
  const tiers = SANDSTONE_TERRACE_TIERS;
  if (s <= 0) return 0.44;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    if (s <= t.sEnd) return t.topY;
  }
  return SANDSTONE_TERRACE_SPEC.summitTopY;
}
function isInsideStaircaseCorridor(x, z, padU = 0.65, padS = 0.65) {
  const { u, s } = worldToTerraceLocal(x, z);
  if (s < -padS || s > SANDSTONE_TERRACE_SPEC.walkableEndS + padS) return false;
  const cu = sandstoneTerraceCenterU(clamp(s, 0, SANDSTONE_TERRACE_SPEC.walkableEndS));
  const hw = sandstoneTerraceHalfWidths(clamp(s, 0, SANDSTONE_TERRACE_SPEC.walkableEndS));
  const relU = u - cu;
  return relU >= -hw.halfWidthL - padU && relU <= hw.halfWidthR + padU;
}
function worldToLocalXZ(dx, dz, rotY) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}
function localToWorldXZ(lx, lz, rotY) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return { x: lx * c + lz * s, z: -lx * s + lz * c };
}
function terraceLocalToWorld(u, s) {
  const lz = SANDSTONE_TERRACE_SPEC.localZOrigin - s;
  const w = localToWorldXZ(u, lz, SANDSTONE_TERRACE_SPEC.rotY);
  return {
    x: SANDSTONE_TERRACE_SPEC.pos.x + w.x,
    z: SANDSTONE_TERRACE_SPEC.pos.z + w.z
  };
}
function worldToTerraceLocal(wx, wz) {
  const loc = worldToLocalXZ(
    wx - SANDSTONE_TERRACE_SPEC.pos.x,
    wz - SANDSTONE_TERRACE_SPEC.pos.z,
    SANDSTONE_TERRACE_SPEC.rotY
  );
  return { u: loc.lx, s: SANDSTONE_TERRACE_SPEC.localZOrigin - loc.lz };
}
function worldTerrainHeightAt(x, z, world2) {
  return world2?.terrainHeight ? world2.terrainHeight(x, z) : terrainHeightAt(x, z);
}
function terrainNormalAt(x, z, world2) {
  const d = world2?.terrainHeight ? 0.08 : 0.25;
  const dhdx = (worldTerrainHeightAt(x + d, z, world2) - worldTerrainHeightAt(x - d, z, world2)) / (2 * d);
  const dhdz = (worldTerrainHeightAt(x, z + d, world2) - worldTerrainHeightAt(x, z - d, world2)) / (2 * d);
  const invLen = 1 / Math.hypot(dhdx, 1, dhdz);
  return { x: -dhdx * invLen, y: invLen, z: -dhdz * invLen };
}
function worldTerrainSlopeAt(x, z, world2) {
  const n = terrainNormalAt(x, z, world2);
  return Math.acos(clamp(n.y, -1, 1)) * 180 / Math.PI;
}
function isSlopeWalkable(slopeDeg) {
  return slopeDeg <= OCEAN_STAR.maxWalkableSlopeDeg + 1e-3;
}
function pointInOrientedBox(x, z, cx, cz, halfX, halfZ, rotY, pad = 0) {
  const { lx, lz } = worldToLocalXZ(x - cx, z - cz, rotY);
  return Math.abs(lx) <= halfX + pad && Math.abs(lz) <= halfZ + pad;
}
function supportHeightAt(x, z, world2) {
  let y = worldTerrainHeightAt(x, z, world2);
  for (const st of world2.steps) {
    if (st.topY > y && pointInOrientedBox(x, z, st.cx, st.cz, st.halfX, st.halfZ, st.rotY, 0.03)) y = st.topY;
  }
  return y;
}
function isOnWalkStep(x, z, world2) {
  for (const st of world2.steps) {
    if (pointInOrientedBox(x, z, st.cx, st.cz, st.halfX, st.halfZ, st.rotY, 0.04)) {
      return true;
    }
  }
  return false;
}
function capsuleEffectiveRadius(y, r, minY, maxY) {
  const yBot = y + r;
  const yTop = y + Math.max(r, OCEAN_STAR.playerHeight - r);
  let dv = 0;
  if (yTop < minY) dv = minY - yTop;
  else if (yBot > maxY) dv = yBot - maxY;
  if (dv >= r - 1e-4) return 0;
  return Math.sqrt(Math.max(0, r * r - dv * dv));
}
function resolveCollisions(x, z, y, r, world2) {
  let px = x;
  let pz = z;
  let collided = false;
  let sumNx = 0;
  let sumNz = 0;
  let smallRockHit = false;
  for (let pass = 0; pass < 4; pass++) {
    let passMoved = false;
    for (const col of world2.colliders) {
      const effR = capsuleEffectiveRadius(y, r, col.minY, col.maxY);
      if (effR <= 1e-4) continue;
      if (col.kind === "cylinder") {
        const dx = px - col.x;
        const dz = pz - col.z;
        const dist = Math.hypot(dx, dz);
        const minDist = col.radius + effR;
        if (dist < minDist) {
          collided = true;
          passMoved = true;
          const nx = dist > 1e-5 ? dx / dist : 1;
          const nz = dist > 1e-5 ? dz / dist : 0;
          px = col.x + nx * minDist;
          pz = col.z + nz * minDist;
          sumNx += nx;
          sumNz += nz;
          if (col.radius <= 1.35) smallRockHit = true;
        }
      } else {
        const { lx, lz } = worldToLocalXZ(px - col.cx, pz - col.cz, col.rotY);
        const clx = clamp(lx, -col.halfX, col.halfX);
        const clz = clamp(lz, -col.halfZ, col.halfZ);
        let ex = lx - clx;
        let ez = lz - clz;
        const dist = Math.hypot(ex, ez);
        if (dist < effR) {
          collided = true;
          passMoved = true;
          let nlx;
          let nlz;
          if (dist > 1e-5) {
            nlx = ex / dist;
            nlz = ez / dist;
            const push = effR - dist;
            ex = nlx * push;
            ez = nlz * push;
          } else {
            const ox = col.halfX - Math.abs(lx) + effR;
            const oz = col.halfZ - Math.abs(lz) + effR;
            if (ox < oz) {
              nlx = lx >= 0 ? 1 : -1;
              nlz = 0;
              ex = nlx * ox;
              ez = 0;
            } else {
              nlx = 0;
              nlz = lz >= 0 ? 1 : -1;
              ex = 0;
              ez = nlz * oz;
            }
          }
          const pushW = localToWorldXZ(ex, ez, col.rotY);
          const normW = localToWorldXZ(nlx, nlz, col.rotY);
          px += pushW.x;
          pz += pushW.z;
          sumNx += normW.x;
          sumNz += normW.z;
        }
      }
    }
    if (!passMoved) break;
  }
  const nLen = Math.hypot(sumNx, sumNz);
  return {
    x: px,
    z: pz,
    collided,
    normalX: nLen > 1e-5 ? sumNx / nLen : 0,
    normalZ: nLen > 1e-5 ? sumNz / nLen : 0,
    smallRockHit
  };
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
    const r = Math.hypot(p.pos.x, p.pos.z);
    const tier = p.tier ?? (p.role === "backdrop" || r > WORLD_EXPANSION_SPEC.midRadiusM ? "far" : r > WORLD_EXPANSION_SPEC.nearRadiusM ? "mid" : "near");
    const full = {
      ...p,
      tier,
      biome: p.biome ?? biomeAt(p.pos.x, p.pos.z),
      id: customId ?? nextPid(p.kind)
    };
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
      pos: { ...SANDSTONE_TERRACE_SPEC.pos },
      rotY: SANDSTONE_TERRACE_SPEC.rotY,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 14, y: 16.2, z: 36 }
    },
    "anchor-sandstone-terrace"
  );
  let terraceStepIdx = 0;
  for (const tier of SANDSTONE_TERRACE_TIERS) {
    if (!tier.walkable) continue;
    terraceStepIdx++;
    const sm = (tier.sStart + tier.sEnd) * 0.5;
    const cu = sandstoneTerraceCenterU(sm);
    const midU = cu + (tier.halfWidthR - tier.halfWidthL) * 0.5;
    const halfX = (tier.halfWidthL + tier.halfWidthR) * 0.5;
    const halfZ = (tier.sEnd - tier.sStart) * 0.5;
    const w = terraceLocalToWorld(midU, sm);
    steps.push({
      id: `step-terrace-${terraceStepIdx}`,
      tag: "terrace-step",
      cx: Number(w.x.toFixed(3)),
      cz: Number(w.z.toFixed(3)),
      halfX: Number(halfX.toFixed(3)),
      halfZ: Number(halfZ.toFixed(3)),
      rotY: SANDSTONE_TERRACE_SPEC.rotY,
      topY: tier.topY
    });
  }
  {
    const backMidS = 34.45;
    const backCenterU = sandstoneTerraceCenterU(SANDSTONE_TERRACE_SPEC.walkableEndS) + 0.25;
    const backW = terraceLocalToWorld(backCenterU, backMidS);
    addBox(sandstoneTerrace.id, backW.x, backW.z, 5.6, 1.65, SANDSTONE_TERRACE_SPEC.rotY, -1.5, 17.5);
    for (let segS = 3.8; segS <= 33.4; segS += 2.2) {
      const hw = sandstoneTerraceHalfWidths(Math.min(segS, SANDSTONE_TERRACE_SPEC.walkableEndS));
      const approxY = sandstoneTerraceApproxY(Math.min(segS, SANDSTONE_TERRACE_SPEC.walkableEndS));
      const halfW = 1.55;
      const halfD = 1.55;
      const uEdge = sandstoneTerraceCenterU(segS) - hw.halfWidthL - halfW - 0.14;
      const lw = terraceLocalToWorld(uEdge, segS);
      addBox(sandstoneTerrace.id, lw.x, lw.z, halfW, halfD, SANDSTONE_TERRACE_SPEC.rotY, -1.5, Math.max(7.5, approxY + 2.4));
    }
    const nwBridge = terraceLocalToWorld(sandstoneTerraceCenterU(4.6) - 4.5, 4.6);
    addBox(sandstoneTerrace.id, nwBridge.x, nwBridge.z, 2.2, 2.3, SANDSTONE_TERRACE_SPEC.rotY, -1.5, 6.5);
    const nwBridge2 = terraceLocalToWorld(sandstoneTerraceCenterU(8.4) - 4.6, 8.4);
    addBox(sandstoneTerrace.id, nwBridge2.x, nwBridge2.z, 2.2, 2.3, SANDSTONE_TERRACE_SPEC.rotY, -1.5, 9);
    for (let segS = 5.8; segS <= 33.4; segS += 2.2) {
      const hw = sandstoneTerraceHalfWidths(Math.min(segS, SANDSTONE_TERRACE_SPEC.walkableEndS));
      const approxY = sandstoneTerraceApproxY(Math.min(segS, SANDSTONE_TERRACE_SPEC.walkableEndS));
      const halfW = 1.6;
      const halfD = 1.65;
      const uEdge = sandstoneTerraceCenterU(segS) + hw.halfWidthR + halfW + 0.14;
      const rw = terraceLocalToWorld(uEdge, segS);
      addBox(sandstoneTerrace.id, rw.x, rw.z, halfW, halfD, SANDSTONE_TERRACE_SPEC.rotY, -1.5, Math.max(8.5, approxY + 2.4));
    }
    const neBridge = terraceLocalToWorld(sandstoneTerraceCenterU(10.5) + 6.2, 10.5);
    addBox(sandstoneTerrace.id, neBridge.x, neBridge.z, 2.2, 2.4, SANDSTONE_TERRACE_SPEC.rotY, -1.5, 9.5);
  }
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
  const caveShelfY = Number((terrainHeightAt(7.6, -2.2) + 0.24).toFixed(3));
  steps.push({
    id: "step-cave-shelf",
    tag: "cave-shelf",
    cx: 8.4,
    cz: -2.4,
    halfX: 2.3,
    halfZ: 2.4,
    rotY: -0.2,
    topY: caveShelfY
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
  const coreFramingRocks = [
    // North-west wall (between pitted-cliff and orange-coral — preserves REF1 back-left silhouette)
    { x: -9.8, z: -8.2, sx: 3.4, sy: 2.8, sz: 3.2, rotY: 0.3, blue: true, solid: true },
    { x: -7.2, z: -10.4, sx: 3.6, sy: 2.5, sz: 3, rotY: -0.4, blue: true, solid: true },
    { x: -4.4, z: -12, sx: 3.2, sy: 2.1, sz: 2.6, rotY: 0.5, solid: true },
    // NW rocky shoulder peak cap at (-14.2, -14.2) so players don't climb the steep >12° back slope
    { x: -14.2, z: -14.2, sx: 4.4, sy: 3.2, sz: 4.2, rotY: 0.25, blue: true, solid: true },
    // North-center bridge (behind orange-coral to sandstone-terrace — closes gap behind orange-coral into ridge-backdrop)
    { x: 1.4, z: -13.2, sx: 3, sy: 2.2, sz: 2.6, rotY: -0.3, solid: true },
    // East-north gap (between sandstone-terrace right flank and cave-opening — clear of stair treads!)
    { x: 12.6, z: -8.2, sx: 3.4, sy: 2.8, sz: 3.2, rotY: 0.4, blue: true, solid: true },
    // Framing corner stones flanking the wide south/SW/SE lagoon passes (keep REF1 bottom corners grounded!)
    { x: 10.6, z: 7.4, sx: 2.4, sy: 1.5, sz: 2.2, rotY: 0.25, solid: true },
    { x: -8.8, z: 8.4, sx: 2.6, sy: 1.55, sz: 2.3, rotY: 0.5, solid: true },
    { x: -10.8, z: 6.8, sx: 2.8, sy: 2.1, sz: 2.5, rotY: -0.2, blue: true, solid: true }
  ];
  for (let i = 0; i < coreFramingRocks.length; i++) {
    const r = coreFramingRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.15;
    const p = addPlacement({
      name: `core-frame-rock-${i + 1}`,
      kind: r.blue ? "boulder-blue" : "boulder-grey",
      variant: i % 6,
      role: r.solid === false ? "deco" : "solid",
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.6, y: r.sy * 1.2, z: r.sz * 1.6 }
    });
    if (r.solid !== false) {
      addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.78, -1, Math.max(y + r.sy * 1.15, y + 0.72));
    }
  }
  const outerRingCount = 58;
  for (let i = 0; i < outerRingCount; i++) {
    const ang = i / outerRingCount * Math.PI * 2;
    const bp = lagoonBoundaryPointAt(ang);
    if (isInsideStaircaseCorridor(bp.x, bp.z, 2.4, 1.2)) continue;
    const isNorthCenter = bp.z < -12 && Math.abs(bp.x) < 13.5;
    const sx = isNorthCenter ? 3.2 : 3.7 + i % 3 * 0.55;
    const sz = isNorthCenter ? 2.9 : 3.5 + (i + 1) % 3 * 0.5;
    const sy = isNorthCenter ? 2.1 + i % 2 * 0.35 : 2.6 + i % 4 * 0.65;
    const isBlue = i % 3 === 0 || !isNorthCenter && i % 5 === 0;
    const y = terrainHeightAt(bp.x, bp.z) - 0.25;
    const p = addPlacement({
      name: `perimeter-rock-${i + 1}`,
      kind: isBlue ? "boulder-blue" : "boulder-grey",
      variant: i % 6,
      role: "solid",
      tier: Math.hypot(bp.x, bp.z) > WORLD_EXPANSION_SPEC.nearRadiusM ? "mid" : "near",
      pos: { x: bp.x, y, z: bp.z },
      rotY: ang + i % 5 * 0.37,
      scale: { x: sx, y: sy, z: sz },
      size: { x: sx * 1.7, y: sy * 1.35, z: sz * 1.7 }
    });
    addCyl(p.id, bp.x, bp.z, Math.max(sx, sz) * 0.92, -1.5, y + sy * 1.6 + 2);
  }
  const accentRocks = [
    // Flanking stones beside emblem-slab (lower-left)
    { x: -6.4, z: 5.2, sx: 1.25, sy: 1.05, sz: 1.15, rotY: 0.5, solid: true },
    { x: -3.55, z: 5.55, sx: 1.32, sy: 0.72, sz: 1.12, rotY: -0.35, solid: true },
    // Lower-center foreground grey rock right of starfish (compact like REF5/REF6)
    { x: 1.55, z: 8.2, sx: 1.18, sy: 0.56, sz: 0.98, rotY: 0.25, solid: true },
    // Foreground-right rock cluster around blob-coral
    { x: 6.7, z: 6.4, sx: 1.85, sy: 1.02, sz: 1.48, rotY: -0.4, solid: true },
    { x: 4.35, z: 8.1, sx: 1.38, sy: 0.66, sz: 1.2, rotY: 0.18, solid: true },
    // Low grey rock ledges along left-mid path edge
    { x: -2.4, z: -2.6, sx: 1.15, sy: 0.52, sz: 0.95, rotY: 0.6, solid: false },
    // Mid-right rock shelf accents near cave approach
    { x: 9.8, z: 1.6, sx: 1.85, sy: 1.15, sz: 1.55, rotY: -0.5, solid: true },
    // Extra midground low reef stones framing the clearing edges (deco)
    { x: -5.2, z: -4.4, sx: 1.35, sy: 0.65, sz: 1.15, rotY: 0.4, solid: false },
    { x: 3.9, z: -5.8, sx: 1.1, sy: 0.48, sz: 0.95, rotY: -0.25, solid: false },
    { x: 6.2, z: -0.4, sx: 1.2, sy: 0.55, sz: 1.05, rotY: 0.72, solid: false },
    { x: -4.2, z: 1.8, sx: 0.95, sy: 0.45, sz: 0.85, rotY: -0.6, solid: false },
    // Small seabed reef rock chunks & weathered outcrops along sand-to-reef transitions (deco)
    { x: -2.85, z: 3.15, sx: 0.62, sy: 0.3, sz: 0.54, rotY: 0.9, solid: false },
    { x: 2.95, z: 3.95, sx: 0.58, sy: 0.28, sz: 0.52, rotY: -0.8, solid: false },
    { x: 4.55, z: 1.45, sx: 0.68, sy: 0.34, sz: 0.6, rotY: 0.35, solid: false },
    { x: -3.55, z: -1.15, sx: 0.66, sy: 0.32, sz: 0.56, rotY: 1.25, solid: false },
    { x: 2.35, z: -4.25, sx: 0.6, sy: 0.28, sz: 0.52, rotY: -1.1, solid: false },
    { x: -1.95, z: -6.15, sx: 0.72, sy: 0.35, sz: 0.64, rotY: 0.52, solid: false },
    { x: 5.15, z: -3.45, sx: 0.74, sy: 0.36, sz: 0.62, rotY: -0.42, solid: false },
    { x: -5.55, z: -1.85, sx: 0.76, sy: 0.38, sz: 0.66, rotY: 1.65, solid: false }
  ];
  for (let i = 0; i < accentRocks.length; i++) {
    const r = accentRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.08;
    const p = addPlacement({
      name: `accent-rock-${i + 1}`,
      kind: "boulder-grey",
      variant: (i + 1) % 6,
      role: r.solid ? "solid" : "deco",
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.4, y: r.sy * 1.1, z: r.sz * 1.4 }
    });
    if (r.solid) {
      const radFactor = r.sy <= 0.75 ? 0.42 : 0.58;
      addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * radFactor, -0.5, Math.max(y + r.sy * 1.05, y + 0.68));
    }
  }
  const pinkCorals = [
    [-3.75, 4.45, 0, 1.48, 0.3],
    [-2.75, 3.35, 0, 0.88, -0.4],
    [-6.6, 1.8, 0, 1.18, -0.5],
    [-7.8, -3.5, 0.55, 1.3, 0.8],
    [8.2, -7.2, 1.2, 0.95, -0.4],
    [10.2, -5.8, 1.55, 0.88, 0.6],
    [-6.4, -0.6, 0.35, 1.05, 0.15],
    [-5.8, -6, 0.18, 0.95, -0.8],
    [7.4, -8.8, 1.65, 0.85, 0.45],
    [9.2, -4.6, 0.9, 0.78, -0.6],
    [-4.9, 2.9, 0.05, 0.76, 1.1],
    [-8.4, 3.6, 0.9, 1.15, -0.25],
    [4.4, -8.4, 0.45, 0.72, 0.7],
    // Dense North Coral Forest canopy pink branching corals (strictly z <= -6.8 to keep REF1 foreground-sand warm gold!)
    [-6.8, -7.2, 0.04, 1.56, 0.88],
    [-4.8, -7.4, 0, 1.36, -0.65],
    [-5.6, -8.8, 0, 1.52, 1.05],
    [-3.8, -9.2, 0, 1.34, -0.78],
    [-6.2, -9.8, 0.08, 1.54, 0.35],
    [-2.8, -10.2, 0, 1.28, 0.92],
    [2.6, -8.2, 0, 1.26, 0.64],
    [1.4, -9.8, 0, 1.3, -0.38]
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
    [-4.4, -3.8, 1.02, -0.7],
    [1.8, -8.2, 0.88, 0.2],
    [-5.6, -2, 0.92, 0.95],
    [-3.1, -5.6, 0.82, -0.35],
    [3.8, -6.6, 0.74, 0.55],
    [6.6, 2.8, 0.78, -0.9],
    [-2.7, 3.2, 0.65, 0.25],
    [8.2, -1.2, 0.72, 1.2],
    [-6.6, -7.8, 1.05, -0.45],
    // Dense North Coral Forest purple-magenta branching corals (strictly z <= -6.8 for clean REF1 foreground!)
    [-7, -6.8, 1.38, 0.22],
    [-4.6, -7.6, 1.34, -0.42],
    [-6.2, -8.6, 1.42, -1.05],
    [-4, -10.2, 1.28, 0.48],
    [-5.4, -7.2, 1.22, 1.32],
    [-3.2, -8.6, 1.2, -0.18],
    [2.8, -7.4, 1.18, -0.32],
    [2.4, -9.4, 1.24, -0.88]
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
    [-2.8, -7.6, 0.92, -0.5],
    [-7.2, 3.8, 0.82, 0.8],
    [1.2, -9.6, 0.85, -0.2],
    [-4.5, -8.8, 0.95, 0.6],
    [3.2, -7.8, 0.72, -0.75],
    [-1.4, -9.8, 0.78, 1.1],
    [6.1, -5.6, 0.62, 0.25]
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
  const blueCorals = [
    [-6.4, -6.2, -0.04, 1.55, 0.45],
    [-8, -9, 0.15, 1.75, 0.2],
    [9.8, 4.2, -0.04, 1.3, -0.7],
    [-7.8, 6.2, -0.04, 1.25, 0.7],
    [-5.4, -8.4, 0, 1.15, -0.3],
    [2.6, -10.8, 0.05, 1.35, 0.5],
    [8.8, -6, 0.2, 1.05, -0.5],
    [7.6, 3.8, -0.02, 0.95, 0.9],
    [-6.8, -3.4, 0.1, 1.1, -0.15]
  ];
  for (let i = 0; i < blueCorals.length; i++) {
    const [x, z, dy, sc, rotY] = blueCorals[i];
    addPlacement({
      name: `blue-coral-${i + 1}`,
      kind: "blue-coral",
      variant: i % 2,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z) + dy, z },
      rotY,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 1.2, y: sc * 1.4, z: sc * 1.2 }
    });
  }
  const mushrooms = [
    [-1.6, -2.4, 1.22, 0.2],
    [-0.9, -2.1, 0.85, -0.3],
    [2.4, -2.8, 1.05, -0.5],
    [2.85, -2.45, 0.68, 0.6],
    [1.4, 2.2, 0.82, 0.4],
    [0.9, 2.5, 0.52, 0.8],
    [1.85, 2.15, 0.56, -0.4],
    [2.6, 0.4, 0.78, -0.3],
    [3.05, 0.55, 0.48, 0.9],
    [5.8, -0.6, 0.88, 0.6],
    [4.8, 0.9, 0.68, 0.5],
    [7.6, 4.6, 1.05, -0.2],
    [8, 4.9, 0.75, 0.2],
    [1.5, -6.2, 0.9, 0.1],
    [2.1, -5.8, 0.58, -0.7],
    [-2.5, -4.2, 0.72, 0.35],
    [4.2, -3.8, 0.66, -0.55],
    [5.6, 2.6, 0.62, 0.85]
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
    [-5.8, -7.2, 0, 1.08, 0.4],
    [6.4, -4.4, 0.08, 0.82, -0.3],
    [10.6, -2.5, 0.14, 1.38, -0.7],
    [3.35, 6.85, 0, 0.52, 0.55],
    // Signature REF5 foreground cyan crystal spark tucked beside right boulder!
    [7.2, -2.2, 0.24, 0.65, 0.2],
    // Mid-right glowing crystal on rock ledge (REF5/REF6!)
    [-4.8, -5.2, 0, 0.58, -0.8],
    [4.4, -6.1, 0.05, 0.56, 0.9],
    [-6.2, 3.4, 0, 0.48, -0.4],
    [8.6, 1.2, 0.02, 0.62, 0.3]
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
    [-7.1, 5.4, 0, 1.28, 0.25],
    [11.8, -4.2, 3.8, 1.55, -0.35],
    // Signature crown above cave-opening (REF1/REF5/REF6 top-right!)
    [-6.9, 6.2, -0.05, 0.72, 0.35],
    [7.4, 5.8, -0.05, 0.66, -0.45],
    [-7.8, -6.6, 0.1, 0.92, 0.8],
    [9.4, -7.8, 1.4, 0.88, -0.5],
    [9.2, 3.4, 0, 0.75, 0.6],
    [-5.8, 0.6, 0, 0.68, -0.25]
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
  const isNearBlockedHeroFace = (x, z) => {
    if (Math.hypot(x - -5, z - 4.7) < 1.15) return true;
    if (Math.hypot(x - -1.15, z - 5.15) < 0.85) return true;
    if (Math.hypot(x - OCEAN_STAR.spawn.x, z - OCEAN_STAR.spawn.z) < 1.15) return true;
    return false;
  };
  const coreGrassSpots = [
    [-6, 4.9, 1.02],
    [-5.6, 5.8, 1],
    [-4.9, 5.4, 0.95],
    [-4.3, 5.5, 0.9],
    [-3.8, 5.1, 0.88],
    [-2.7, 5.8, 0.92],
    [-2.5, 6.2, 0.85],
    [-1.8, 6.4, 0.82],
    [-0.6, 6.7, 0.86],
    [-0.1, 7.2, 0.95],
    [0.4, 6.9, 0.95],
    [1.5, 7.1, 0.92],
    [2.2, 7.2, 1.05],
    [2.8, 6.3, 0.92],
    [3.1, 6.9, 1.02],
    [4.1, 6.9, 1.15],
    [4.5, 6.5, 1.1],
    [5.2, 4.3, 0.85],
    [5.8, 6, 0.95],
    [6.1, 5.4, 0.9],
    [6.9, 5.4, 1],
    [7.8, 4.1, 0.9],
    [7.8, 2.8, 1],
    [8.4, 2.2, 0.95],
    [7.4, -0.4, 0.88],
    [6.4, 1.4, 0.95],
    [6.2, -3.2, 0.9],
    [5.6, -2.2, 0.92],
    [4.4, -6.2, 0.88],
    [4.4, -7.8, 0.9],
    [3.8, -5.2, 0.85],
    [2.4, -7, 0.82],
    [2.2, -2.4, 0.78],
    [0.5, -4.2, 0.8],
    [-1.2, -2.2, 0.78],
    [-1.8, -5.8, 0.9],
    [-2.6, -4.6, 0.85],
    [-3.6, -1.5, 0.88],
    [-3.9, -2.5, 0.92],
    [-4.4, 0.2, 0.95],
    [-4.8, 2.2, 0.95],
    [-5.2, 3, 0.9],
    [-3.1, 2.8, 0.76],
    [-2.2, 3.8, 0.75],
    [3.2, 3.5, 0.85],
    [3.8, 2.4, 0.74]
  ];
  for (let i = 0; i < coreGrassSpots.length; i++) {
    const [x, z, sc] = coreGrassSpots[i];
    addPlacement({
      name: `grass-tuft-${i + 1}`,
      kind: "grass-tuft",
      variant: i % 3,
      role: "deco",
      pos: { x, y: terrainHeightAt(x, z), z },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.85 + rng() * 0.3), z: sc },
      size: { x: sc * 0.9, y: sc * 0.55, z: sc * 0.9 }
    });
  }
  const rockAnchorsForGrass = [
    [-6.4, 5.2, 1.4],
    [-3.2, 5.5, 1.6],
    [0.85, 7.4, 1.5],
    [3.4, 7.6, 1.6],
    [4.9, 5.7, 1.7],
    [6.7, 6.4, 1.8],
    [9.8, 1.6, 1.8],
    [6.2, -0.4, 1.3],
    [-5.2, -4.4, 1.5],
    [-4.2, 1.8, 1.2],
    [3.9, -5.8, 1.3],
    [-2.4, -2.6, 1.2],
    [5.2, -7, 2.2],
    [7.8, -3, 2]
  ];
  let grassIdx = coreGrassSpots.length;
  for (const [rx, rz, rad] of rockAnchorsForGrass) {
    for (let k = 0; k < 2; k++) {
      const a = rng() * Math.PI * 2;
      const dist = rad * (0.78 + rng() * 0.42);
      const gx = rx + Math.cos(a) * dist;
      const gz = rz + Math.sin(a) * dist;
      if (isNearBlockedHeroFace(gx, gz)) continue;
      const sc = 0.62 + rng() * 0.45;
      addPlacement({
        name: `grass-tuft-${++grassIdx}`,
        kind: "grass-tuft",
        variant: grassIdx % 3,
        role: "deco",
        pos: { x: gx, y: terrainHeightAt(gx, gz), z: gz },
        rotY: rng() * Math.PI * 2,
        scale: { x: sc, y: sc * (0.85 + rng() * 0.35), z: sc },
        size: { x: sc * 0.85, y: sc * 0.5, z: sc * 0.85 }
      });
    }
  }
  const seagrassBandSpecs = [
    {
      id: "seagrass-band-core",
      biome: "core",
      zone: "mid-meadow",
      phaseOffset: 0.45,
      swayAmp: 0.18,
      flowDir: { ...SEABED_CURRENT_DIR },
      points: [
        { x: -6.8, z: 4.4, scale: 1.1 },
        { x: -6.2, z: 3.2, scale: 0.95 },
        { x: -6.6, z: 0.9, scale: 1.05 },
        { x: -6.4, z: -1.6, scale: 1.1 },
        { x: -5.2, z: 2, scale: 0.9 },
        { x: -4.4, z: -0.8, scale: 0.88 },
        { x: -3.6, z: 3.9, scale: 0.84 },
        { x: -4.8, z: 6.1, scale: 1 },
        { x: -5.4, z: 5.2, scale: 0.92 },
        { x: -4.2, z: 4.8, scale: 0.88 },
        { x: 4.4, z: 4.4, scale: 0.92 },
        { x: 4.2, z: 5.1, scale: 0.82 },
        { x: 4, z: 2.6, scale: 0.86 },
        { x: 4.4, z: -1.8, scale: 0.84 }
      ]
    },
    {
      id: "seagrass-band-north",
      biome: "north",
      zone: "deep-reef",
      phaseOffset: 2.15,
      swayAmp: 0.24,
      flowDir: { ...SEABED_CURRENT_DIR },
      points: [
        { x: -6.8, z: -4.6, scale: 1.15 },
        { x: -6, z: -5.6, scale: 1.08 },
        { x: -5.5, z: -6.8, scale: 1.04 },
        { x: -4.4, z: -7.4, scale: 1.12 },
        { x: -3.8, z: -8.5, scale: 0.98 },
        { x: -2.8, z: -9, scale: 1.06 },
        { x: -1.8, z: -9.4, scale: 1.05 },
        { x: -0.4, z: -7.4, scale: 0.92 },
        { x: 0.6, z: -8.6, scale: 1.02 },
        { x: 1.6, z: -9.2, scale: 0.95 },
        { x: 2.4, z: -7.8, scale: 0.92 },
        { x: 3.6, z: -7.6, scale: 0.94 },
        { x: 3.2, z: -6, scale: 0.9 },
        { x: -3.9, z: -4.8, scale: 0.88 },
        { x: -5.2, z: -8.8, scale: 1.1 },
        { x: -6.4, z: -7.8, scale: 1.14 },
        { x: -2.2, z: -6.2, scale: 0.96 },
        { x: 1.4, z: -6.4, scale: 0.94 }
      ]
    },
    {
      id: "seagrass-band-south",
      biome: "south",
      zone: "shallow-shoal",
      phaseOffset: 4.05,
      swayAmp: 0.13,
      flowDir: { ...SEABED_CURRENT_DIR },
      points: [
        { x: -6.8, z: 8.4, scale: 1.05 },
        { x: -6.2, z: 10, scale: 0.98 },
        { x: -5, z: 11.4, scale: 0.94 },
        { x: -3.4, z: 12.6, scale: 0.92 },
        { x: -1.4, z: 13.4, scale: 0.9 },
        { x: 1.2, z: 13.6, scale: 0.9 },
        { x: 3.4, z: 13, scale: 0.94 },
        { x: 5.4, z: 11.8, scale: 0.98 },
        { x: 6.8, z: 10.2, scale: 1.02 },
        { x: 7.4, z: 8.6, scale: 1.04 },
        { x: 6.8, z: 6.8, scale: 0.96 },
        { x: -7.2, z: 6.8, scale: 1.08 }
      ]
    }
  ];
  let sgIdx = 0;
  for (let bIdx = 0; bIdx < seagrassBandSpecs.length; bIdx++) {
    const band = seagrassBandSpecs[bIdx];
    for (let i = 0; i < band.points.length; i++) {
      const pt = band.points[i];
      const jx = pt.x + (rng() - 0.5) * 0.38;
      const jz = pt.z + (rng() - 0.5) * 0.38;
      addPlacement({
        name: `seagrass-blade-${++sgIdx}`,
        kind: "seagrass-blade",
        variant: bIdx,
        // 0=core band, 1=north band, 2=south band -> 3 real InstancedMesh groups!
        role: "deco",
        biome: band.biome,
        bandId: band.id,
        pos: { x: jx, y: terrainHeightAt(jx, jz), z: jz },
        rotY: Math.atan2(band.flowDir.x, band.flowDir.z) + (rng() - 0.5) * 0.35,
        scale: { x: pt.scale, y: pt.scale * (0.9 + rng() * 0.35), z: pt.scale },
        size: { x: pt.scale * 0.7, y: pt.scale * 1.15, z: pt.scale * 0.7 }
      });
    }
  }
  const smallCoralSpots = [
    [-4.5, 4.9, 0.72],
    [-3.1, 4.8, 0.65],
    [-5.4, 1.2, 0.78],
    [-4.8, -1.8, 0.74],
    [-5.8, -4.8, 0.85, 0],
    [-4, -7.2, 0.82, 1],
    [-2.2, -8.4, 0.78, 0],
    [0.6, -8.2, 0.76, 1],
    [2.8, -7.2, 0.72, 0],
    [4.6, -5.6, 0.74, 1],
    [6.4, -3.6, 0.78, 3],
    [7.6, -1.8, 0.72, 3],
    [7.8, 0.8, 0.76, 3],
    [4.2, 6.2, 0.68],
    [2.4, 6.4, 0.62],
    [-0.4, 6.4, 0.6],
    [-2.4, 6.1, 0.64],
    [-4.2, -3, 0.66],
    [-2.8, -1.2, 0.58],
    [3.6, -1.8, 0.62],
    [4.4, 1.8, 0.64],
    [3.4, 4.4, 0.6],
    [-3.4, 1.6, 0.66],
    [1.4, -4.8, 0.58, 0],
    [-6.2, -6.8, 0.84, 1],
    // Dense North Coral Forest saturated pink/purple coral undergrowth (strictly z <= -6.8, lightweight stylized meshes!)
    [-6.6, -6.8, 0.96, 0],
    [-5.4, -6.9, 0.92, 1],
    [-4.4, -7, 0.88, 0],
    [-3.2, -7.1, 0.86, 1],
    [-6, -7.4, 0.94, 0],
    [-4.8, -7.8, 0.9, 1],
    [-3.6, -7.6, 0.84, 0],
    [-2.4, -7.4, 0.8, 1],
    [-5.6, -8.2, 0.96, 0],
    [-4.4, -8.4, 0.92, 1],
    [-3.2, -8.2, 0.86, 0],
    [-1.8, -8, 0.78, 1],
    [-6.4, -8.8, 0.96, 1],
    [-5, -9.2, 0.92, 0],
    [-3.8, -9.4, 0.88, 1],
    [-2.6, -9.2, 0.84, 0],
    [-1.2, -9.6, 0.8, 1],
    [0.2, -7.4, 0.78, 0],
    [1.6, -7.6, 0.84, 1],
    [2.4, -7, 0.8, 0],
    [3.4, -7.2, 0.82, 1],
    [1.8, -8.8, 0.86, 0],
    [3.2, -8.8, 0.84, 1],
    [0.8, -9.4, 0.8, 0],
    [-5.8, -9.8, 0.94, 1],
    [-4.6, -10.4, 0.94, 1],
    [-3, -10.2, 0.88, 0],
    [-6.8, -8, 0.96, 0],
    [-4, -8.8, 0.86, 0],
    [-5.2, -8.6, 0.92, 1],
    [-6, -9.2, 0.94, 0],
    [-3.4, -9.8, 0.88, 1]
  ];
  for (let i = 0; i < smallCoralSpots.length; i++) {
    const [cx, cz, sc, forcedVar] = smallCoralSpots[i];
    addPlacement({
      name: `small-coral-${i + 1}`,
      kind: "small-coral",
      variant: forcedVar ?? i % 4,
      // 0=pink-fan, 1=purple-cluster, 2=orange-bud, 3=cyan-tube
      role: "deco",
      pos: { x: cx, y: terrainHeightAt(cx, cz), z: cz },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.85 + rng() * 0.3), z: sc },
      size: { x: sc * 0.8, y: sc * 0.75, z: sc * 0.8 }
    });
  }
  let pebbleCount = 0;
  for (const r of accentRocks) {
    const rockBiome = biomeAt(r.x, r.z);
    const repeats = rockBiome === "north" ? 4 : rockBiome === "core" ? 3 : 1;
    for (let k = 0; k < repeats; k++) {
      const a = rng() * Math.PI * 2;
      const dist = Math.max(r.sx, r.sz) * (0.72 + rng() * 0.55);
      const px = r.x + Math.cos(a) * dist;
      const pz = r.z + Math.sin(a) * dist;
      if (px < -10.5 || px > 10.5 || pz < -11.5 || pz > 9) continue;
      const sc = 0.42 + rng() * 0.72;
      addPlacement({
        name: `pebble-${++pebbleCount}`,
        kind: "pebble",
        variant: pebbleCount % 4,
        role: "deco",
        pos: { x: px, y: terrainHeightAt(px, pz) - 0.01, z: pz },
        rotY: rng() * Math.PI * 2,
        scale: { x: sc, y: sc * (0.55 + rng() * 0.35), z: sc * (0.78 + rng() * 0.36) },
        size: { x: sc * 0.45, y: sc * 0.22, z: sc * 0.4 }
      });
    }
  }
  for (let i = 0; i < 92; i++) {
    const z = i < 42 ? -10.6 + rng() * 6 : -4.4 + rng() * 11;
    const side = i % 2 === 0 ? -1 : 1;
    const pathX = pathCenterXAt(z);
    const offset = side * (1 + rng() * 5.2);
    const px = clamp(pathX + offset, -8.8, 7.6);
    const b = biomeAt(px, z);
    if ((b === "east" || b === "south") && i % 4 !== 0) continue;
    if (isNearBlockedHeroFace(px, z)) continue;
    const sc = 0.34 + rng() * 0.84;
    addPlacement({
      name: `pebble-${++pebbleCount}`,
      kind: "pebble",
      variant: pebbleCount % 4,
      role: "deco",
      pos: { x: px, y: terrainHeightAt(px, z) - 0.01, z },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.52 + rng() * 0.38), z: sc * (0.72 + rng() * 0.42) },
      size: { x: sc * 0.45, y: sc * 0.22, z: sc * 0.4 }
    });
  }
  const seashellSpots = [
    [-2.05, 5.45, 0.85],
    [-0.35, 5.85, 0.72],
    [1.65, 5.65, 0.78],
    [2.85, 4.95, 0.82],
    [3.95, 4.15, 0.76],
    [2.15, 3.25, 0.7],
    [-2.45, 3.55, 0.74],
    [-3.45, 2.35, 0.8],
    [-1.85, 1.15, 0.68],
    [1.95, 1.35, 0.72],
    [4.35, 0.85, 0.78],
    [-2.15, -0.85, 0.75],
    [3.35, -1.45, 0.7],
    [-3.25, -2.95, 0.8],
    [0.85, -3.45, 0.72],
    [3.15, -4.85, 0.78],
    [-1.35, -5.15, 0.82],
    [2.45, -6.15, 0.76],
    [-4.25, -5.85, 0.74],
    [0.25, 3.85, 0.66],
    [-1.55, 6.25, 0.78],
    [3.55, 6.05, 0.84],
    [-0.85, 2.65, 0.62],
    [1.15, 4.35, 0.68],
    [2.65, 2.05, 0.64],
    [-2.95, 0.45, 0.72],
    [0.45, -1.25, 0.65],
    [-0.65, -3.65, 0.7],
    [3.85, -2.85, 0.66],
    [1.45, 0.25, 0.6],
    [-1.45, 4.05, 0.64],
    // Sparse open South Sand Plain drift shells (keeps South low-density & open!)
    [-1.8, 9.6, 0.76],
    [2.2, 11.2, 0.74],
    [-0.6, 12.6, 0.72]
  ];
  for (let i = 0; i < seashellSpots.length; i++) {
    const [sx, sz, sc] = seashellSpots[i];
    addPlacement({
      name: `seashell-${i + 1}`,
      kind: "seashell",
      variant: i % 2,
      role: "deco",
      pos: { x: sx, y: terrainHeightAt(sx, sz) + 0.015, z: sz },
      rotY: rng() * Math.PI * 2,
      scale: { x: sc, y: sc, z: sc },
      size: { x: sc * 0.42, y: sc * 0.22, z: sc * 0.36 }
    });
  }
  const worldRng = mulberry32(9027);
  const isInRef1CameraPocket = (x, z) => Math.abs(x - 0.2) < 6.2 && z > 8.2 && z < 17.8;
  const isInCoreClearing = (x, z) => Math.hypot(x, z - 1) < 13.8;
  const proximityLandmarks = [
    // South sector (directly addresses phone feedback screenshot looking south!)
    { id: "pl-south-arch", name: "south-coral-arch", kind: "reef-arch", sector: "S", pos: { x: 0.5, y: terrainHeightAt(0.5, 31.5), z: 31.5 }, rotY: 0.14, scale: 1.15, switchDist: 25, walkableApproach: { x: 0.5, z: 24.5 } },
    { id: "pl-south-coral", name: "south-coral-forest", kind: "coral-forest", sector: "S", pos: { x: -7.5, y: terrainHeightAt(-7.5, 29), z: 29 }, rotY: 0.5, scale: 1.1, switchDist: 24, walkableApproach: { x: -5.5, z: 23 } },
    { id: "pl-south-kelp", name: "south-kelp-grove", kind: "kelp-forest", sector: "S", pos: { x: 8.8, y: terrainHeightAt(8.8, 28.5), z: 28.5 }, rotY: -0.35, scale: 1.15, switchDist: 24, walkableApproach: { x: 8.5, z: 25 } },
    // South-West sector
    { id: "pl-sw-gate", name: "sw-sunken-gate", kind: "ruin-gate", sector: "SW", pos: { x: -20.5, y: terrainHeightAt(-20.5, 25), z: 25 }, rotY: 0.72, scale: 1.05, switchDist: 26, walkableApproach: { x: -16.5, z: 21 } },
    { id: "pl-sw-spire", name: "sw-reef-spire", kind: "rock-spire", sector: "SW", pos: { x: -26, y: terrainHeightAt(-26, 17.5), z: 17.5 }, rotY: 0.4, scale: 1.15, switchDist: 26, walkableApproach: { x: -21, z: 15.5 } },
    // West sector
    { id: "pl-west-arch", name: "west-reef-arch", kind: "reef-arch", sector: "W", pos: { x: -29.5, y: terrainHeightAt(-29.5, 6.5), z: 6.5 }, rotY: 1.48, scale: 1.1, switchDist: 26, walkableApproach: { x: -23.5, z: 7 } },
    { id: "pl-west-kelp", name: "west-kelp-forest", kind: "kelp-forest", sector: "W", pos: { x: -26.5, y: terrainHeightAt(-26.5, -4.5), z: -4.5 }, rotY: 0.85, scale: 1.2, switchDist: 26, walkableApproach: { x: -22.5, z: -4 } },
    // North-West sector (beyond pitted-cliff flank)
    { id: "pl-nw-coral", name: "nw-coral-forest", kind: "coral-forest", sector: "NW", pos: { x: -24.5, y: terrainHeightAt(-24.5, -13), z: -13 }, rotY: 0.65, scale: 1.1, switchDist: 26, walkableApproach: { x: -25, z: -6.5 } },
    { id: "pl-nw-spire", name: "nw-reef-spire", kind: "rock-spire", sector: "NW", pos: { x: -19, y: terrainHeightAt(-19, -17.5), z: -17.5 }, rotY: -0.4, scale: 1, switchDist: 26, walkableApproach: { x: -24, z: -7.5 } },
    // North outer flank (framed beside the sandstone staircase right flank without overlapping treads)
    { id: "pl-north-east-arch", name: "ne-outer-arch", kind: "reef-arch", sector: "N", pos: { x: 20.5, y: terrainHeightAt(20.5, -13.5), z: -13.5 }, rotY: -0.62, scale: 1, switchDist: 25, walkableApproach: { x: 20, z: -9 } },
    // North-East sector (around cave-opening flank)
    { id: "pl-ne-crystal", name: "ne-crystal-reef", kind: "crystal-reef", sector: "NE", pos: { x: 25.5, y: terrainHeightAt(25.5, -11.5), z: -11.5 }, rotY: -0.75, scale: 1.15, switchDist: 26, walkableApproach: { x: 23.5, z: -8.5 } },
    { id: "pl-ne-spire", name: "ne-reef-spire", kind: "rock-spire", sector: "NE", pos: { x: 29, y: terrainHeightAt(29, -3.5), z: -3.5 }, rotY: -1.1, scale: 1.1, switchDist: 26, walkableApproach: { x: 24.5, z: -2 } },
    // East sector
    { id: "pl-east-arch", name: "east-coral-arch", kind: "reef-arch", sector: "E", pos: { x: 30, y: terrainHeightAt(30, 7.5), z: 7.5 }, rotY: -1.45, scale: 1.15, switchDist: 26, walkableApproach: { x: 24, z: 7.5 } },
    { id: "pl-east-coral", name: "east-coral-forest", kind: "coral-forest", sector: "E", pos: { x: 24.5, y: terrainHeightAt(24.5, 14.5), z: 14.5 }, rotY: -0.85, scale: 1.15, switchDist: 25, walkableApproach: { x: 20, z: 12.5 } },
    // South-East sector
    { id: "pl-se-gate", name: "se-ruin-gate", kind: "ruin-gate", sector: "SE", pos: { x: 21, y: terrainHeightAt(21, 24), z: 24 }, rotY: -0.72, scale: 1.08, switchDist: 26, walkableApproach: { x: 16.5, z: 20 } },
    { id: "pl-se-crystal", name: "se-crystal-grotto", kind: "crystal-reef", sector: "SE", pos: { x: 14.5, y: terrainHeightAt(14.5, 29.5), z: 29.5 }, rotY: -0.45, scale: 1.1, switchDist: 25, walkableApproach: { x: 11.5, z: 27.5 } },
    // Mid-lagoon interior landmarks (add rich landmarks across the open sand dunes)
    { id: "pl-mid-sw-kelp", name: "mid-sw-kelp-patch", kind: "kelp-forest", sector: "SW", pos: { x: -13.5, y: terrainHeightAt(-13.5, 19.5), z: 19.5 }, rotY: 0.32, scale: 1, switchDist: 22, walkableApproach: { x: -9.5, z: 18 } },
    { id: "pl-mid-se-coral", name: "mid-se-coral-reef", kind: "coral-forest", sector: "SE", pos: { x: 14, y: terrainHeightAt(14, 17.5), z: 17.5 }, rotY: -0.58, scale: 1, switchDist: 22, walkableApproach: { x: 10, z: 16.5 } }
  ];
  for (let i = 0; i < proximityLandmarks.length; i++) {
    const lm = proximityLandmarks[i];
    if (lm.kind === "rock-spire" || lm.kind === "crystal-reef") {
      const p = addPlacement({
        name: `landmark-base-${lm.id}`,
        kind: lm.kind === "rock-spire" ? "boulder-blue" : "boulder-grey",
        variant: i % 6,
        role: "solid",
        tier: "mid",
        pos: { x: lm.pos.x, y: lm.pos.y - 0.12, z: lm.pos.z },
        rotY: lm.rotY,
        scale: { x: 2.1 * lm.scale, y: 1.6 * lm.scale, z: 2 * lm.scale },
        size: { x: 3.4 * lm.scale, y: 3.2 * lm.scale, z: 3.4 * lm.scale }
      });
      addCyl(p.id, lm.pos.x, lm.pos.z, 1.65 * lm.scale, -1, lm.pos.y + 5);
    }
  }
  const midReefClusters = [
    [-11.5, 15, 1.9, false],
    [10.5, 13.5, 1.8, false],
    [-2.5, 22.5, 2.2, true],
    [5.8, 22, 2, false],
    [-10.5, 23, 2, true],
    [-16.5, 11.5, 2.1, true],
    [18.5, 9.5, 2.2, true],
    [-21.5, 1.5, 2.3, true],
    [22, 1, 2.2, false],
    [-19.5, -7.5, 2, false],
    [21, -5.5, 2.1, true],
    [-15.5, 27, 2.1, false],
    [13.5, 24.5, 2, true],
    [-6, 32.5, 2.2, true],
    [7.5, 33, 2.1, false]
  ];
  let midRockIdx = 0;
  let midCoralIdx = 0;
  let midKelpIdx = 0;
  for (const [cx, cz, rad, isBlue] of midReefClusters) {
    const sy = 1.15 + worldRng() * 0.95;
    const sx = rad * (0.85 + worldRng() * 0.35);
    const sz = rad * (0.8 + worldRng() * 0.35);
    const cy = terrainHeightAt(cx, cz) - 0.14;
    const bp = addPlacement({
      name: `mid-reef-rock-${++midRockIdx}`,
      kind: isBlue ? "boulder-blue" : "boulder-grey",
      variant: midRockIdx % 6,
      role: "solid",
      tier: "mid",
      pos: { x: cx, y: cy, z: cz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sx, y: sy, z: sz },
      size: { x: sx * 1.5, y: sy * 1.2, z: sz * 1.5 }
    });
    addCyl(bp.id, cx, cz, Math.max(sx, sz) * 0.72, -1, cy + sy * 1.5 + 1);
    for (let k = 0; k < 2; k++) {
      const a = worldRng() * Math.PI * 2;
      const d = rad * (1.05 + worldRng() * 0.55);
      const rx = cx + Math.cos(a) * d;
      const rz = cz + Math.sin(a) * d;
      if (isInRef1CameraPocket(rx, rz) || lagoonNormalizedRadius(rx, rz) > 0.92) continue;
      const sc = 0.75 + worldRng() * 0.75;
      addPlacement({
        name: `mid-reef-rock-${++midRockIdx}`,
        kind: "boulder-grey",
        variant: midRockIdx % 6,
        role: "deco",
        tier: "mid",
        pos: { x: rx, y: terrainHeightAt(rx, rz) - 0.08, z: rz },
        rotY: worldRng() * Math.PI * 2,
        scale: { x: sc * 1.1, y: sc * 0.62, z: sc * 0.95 },
        size: { x: sc * 1.4, y: sc * 0.8, z: sc * 1.3 }
      });
    }
    for (let k = 0; k < 3; k++) {
      const a = worldRng() * Math.PI * 2;
      const d = rad * (0.95 + worldRng() * 1.15);
      const kx = cx + Math.cos(a) * d;
      const kz = cz + Math.sin(a) * d;
      if (isInRef1CameraPocket(kx, kz) || lagoonNormalizedRadius(kx, kz) > 0.94) continue;
      const kindPick = midCoralIdx++ % 6;
      const kind = kindPick === 0 ? "pink-coral" : kindPick === 1 ? "purple-coral" : kindPick === 2 ? "blue-coral" : kindPick === 3 ? "orange-tuft" : "small-coral";
      const sc = kind === "small-coral" ? 0.72 + worldRng() * 0.45 : 0.85 + worldRng() * 0.55;
      addPlacement({
        name: `mid-coral-${midCoralIdx}`,
        kind,
        variant: midCoralIdx % 4,
        role: "deco",
        tier: "mid",
        pos: { x: kx, y: terrainHeightAt(kx, kz), z: kz },
        rotY: worldRng() * Math.PI * 2,
        scale: { x: sc, y: sc * (0.9 + worldRng() * 0.25), z: sc },
        size: { x: sc * 1.2, y: sc * 1.5, z: sc * 1.2 }
      });
    }
    for (let k = 0; k < 3; k++) {
      const a = worldRng() * Math.PI * 2;
      const d = rad * (0.9 + worldRng() * 1.45);
      const gx = cx + Math.cos(a) * d;
      const gz = cz + Math.sin(a) * d;
      if (isInRef1CameraPocket(gx, gz) || lagoonNormalizedRadius(gx, gz) > 0.94) continue;
      const isAgave = k === 0 && midKelpIdx % 3 === 0;
      const sc = isAgave ? 0.82 + worldRng() * 0.45 : 0.95 + worldRng() * 0.55;
      addPlacement({
        name: `mid-kelp-${++midKelpIdx}`,
        kind: isAgave ? "agave-tuft" : "seagrass-blade",
        variant: midKelpIdx % 3,
        role: "deco",
        tier: "mid",
        pos: { x: gx, y: terrainHeightAt(gx, gz), z: gz },
        rotY: worldRng() * Math.PI * 2,
        scale: { x: sc, y: sc * (1 + worldRng() * 0.35), z: sc },
        size: { x: sc * 0.9, y: sc * 1.4, z: sc * 0.9 }
      });
    }
  }
  for (let i = 0; i < 42; i++) {
    const ang = worldRng() * Math.PI * 2;
    const frac = 0.44 + worldRng() * 0.46;
    const bp = lagoonBoundaryPointAt(ang);
    const mx = bp.x * frac;
    const mz = 9.5 + (bp.z - 9.5) * frac;
    if (isInCoreClearing(mx, mz) || isInRef1CameraPocket(mx, mz)) continue;
    const sc = 0.65 + worldRng() * 0.55;
    addPlacement({
      name: `mid-grass-${i + 1}`,
      kind: i % 3 === 0 ? "seagrass-blade" : "grass-tuft",
      variant: i % 3,
      role: "deco",
      tier: "mid",
      pos: { x: mx, y: terrainHeightAt(mx, mz), z: mz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sc, y: sc * (0.9 + worldRng() * 0.3), z: sc },
      size: { x: sc * 0.8, y: sc * 0.7, z: sc * 0.8 }
    });
  }
  for (let i = 0; i < 56; i++) {
    const ang = worldRng() * Math.PI * 2;
    const frac = 0.4 + worldRng() * 0.5;
    const bp = lagoonBoundaryPointAt(ang);
    const px = bp.x * frac;
    const pz = 9.5 + (bp.z - 9.5) * frac;
    if (isInCoreClearing(px, pz) || isInRef1CameraPocket(px, pz)) continue;
    const kind = i % 7 === 0 ? "seashell" : i % 9 === 0 ? "mushroom-cluster" : i % 11 === 0 ? "crystal-cluster" : "pebble";
    const sc = kind === "pebble" ? 0.55 + worldRng() * 0.85 : 0.72 + worldRng() * 0.45;
    addPlacement({
      name: `mid-scatter-${i + 1}`,
      kind,
      variant: i % 4,
      role: "deco",
      tier: "mid",
      pos: { x: px, y: terrainHeightAt(px, pz), z: pz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sc, y: sc * (kind === "pebble" ? 0.65 : 1), z: sc },
      size: { x: sc * 0.7, y: sc * 0.6, z: sc * 0.7 }
    });
  }
  for (let i = 0; i < 28; i++) {
    const nx = -8.6 + worldRng() * 7.8;
    const nz = -11.6 + worldRng() * 4.4;
    if (biomeAt(nx, nz) !== "north") continue;
    const kind = i % 3 === 0 ? "small-coral" : i % 3 === 1 ? "pebble" : "grass-tuft";
    const sc = kind === "pebble" ? 0.45 + worldRng() * 0.55 : 0.6 + worldRng() * 0.35;
    addPlacement({
      name: `north-undergrowth-${i + 1}`,
      kind,
      variant: i % 4,
      role: "deco",
      tier: "near",
      biome: "north",
      pos: { x: nx, y: terrainHeightAt(nx, nz), z: nz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sc, y: sc * (kind === "pebble" ? 0.65 : 0.95), z: sc },
      size: { x: sc * 0.65, y: sc * 0.55, z: sc * 0.65 }
    });
  }
  for (let i = 0; i < 84; i++) {
    const cx = -27.5 + worldRng() * 15.5;
    const cz = -5 + worldRng() * 12.2;
    if (biomeAt(cx, cz) !== "core" || lagoonNormalizedRadius(cx, cz) > 0.92) continue;
    const kind = i % 4 === 0 ? "small-coral" : i % 2 === 0 ? "grass-tuft" : "pebble";
    const sc = kind === "pebble" ? 0.52 + worldRng() * 0.68 : 0.64 + worldRng() * 0.42;
    addPlacement({
      name: `west-core-shoal-${i + 1}`,
      kind,
      variant: i % 4,
      role: "deco",
      tier: "mid",
      biome: "core",
      pos: { x: cx, y: terrainHeightAt(cx, cz), z: cz },
      rotY: worldRng() * Math.PI * 2,
      scale: { x: sc, y: sc * (kind === "pebble" ? 0.65 : 0.95), z: sc },
      size: { x: sc * 0.7, y: sc * 0.6, z: sc * 0.7 }
    });
  }
  let farIdx = 0;
  const farRings = [
    { count: 44, rMin: 48, rMax: 74, scaleMin: 2.8, scaleMax: 5.4 },
    { count: 36, rMin: 76, rMax: 108, scaleMin: 4.2, scaleMax: 7.8 }
  ];
  for (const ring of farRings) {
    for (let i = 0; i < ring.count; i++) {
      const ang = (i + (worldRng() - 0.5) * 0.65) / ring.count * Math.PI * 2;
      const dist = ring.rMin + worldRng() * (ring.rMax - ring.rMin);
      const fx = Math.sin(ang) * dist;
      const fz = 6 + Math.cos(ang) * dist;
      if (fz < -14 && Math.abs(fx) < 46) continue;
      const sc = ring.scaleMin + worldRng() * (ring.scaleMax - ring.scaleMin);
      const roll = farIdx % 5;
      const kind = roll === 0 || roll === 2 ? "boulder-grey" : roll === 1 ? "boulder-blue" : roll === 3 ? "small-coral" : "seagrass-blade";
      addPlacement({
        name: `far-horizon-${++farIdx}`,
        kind,
        variant: farIdx % 6,
        role: "backdrop",
        tier: "far",
        pos: { x: fx, y: terrainHeightAt(fx, fz) - 0.35, z: fz },
        rotY: worldRng() * Math.PI * 2,
        scale: {
          x: sc * (kind === "seagrass-blade" ? 0.72 : 1),
          y: sc * (kind === "seagrass-blade" ? 1.55 : kind === "small-coral" ? 1.25 : 0.88),
          z: sc * (kind === "seagrass-blade" ? 0.72 : 1)
        },
        size: { x: sc * 1.8, y: sc * 2, z: sc * 1.8 }
      });
    }
  }
  const bubbleSources = [
    {
      id: "bubble-crevice-cliff-nw",
      biome: "north",
      anchorType: "reef-crevice",
      anchorRef: "pitted-cliff",
      x: -7.6,
      y: terrainHeightAt(-7.6, -5.8) + 0.28,
      z: -5.8,
      spanY: 12.5,
      count: 12,
      rippleRadius: 0.72,
      ripplePeriodSec: 2.3
    },
    {
      id: "bubble-crevice-north-grove",
      biome: "north",
      anchorType: "reef-crevice",
      anchorRef: "perimeter-rock-2",
      x: -4.8,
      y: terrainHeightAt(-4.8, -10.4) + 0.35,
      z: -10.4,
      spanY: 13,
      count: 12,
      rippleRadius: 0.68,
      ripplePeriodSec: 2.5
    },
    {
      id: "bubble-crevice-orange-root",
      biome: "north",
      anchorType: "reef-crevice",
      anchorRef: "orange-coral",
      x: -1.4,
      y: terrainHeightAt(-1.4, -11.4) + 0.24,
      z: -11.4,
      spanY: 13.2,
      count: 12,
      rippleRadius: 0.74,
      ripplePeriodSec: 2.1
    },
    {
      id: "bubble-crevice-east-terrace",
      biome: "east",
      anchorType: "reef-crevice",
      anchorRef: "sandstone-terrace",
      x: 6.4,
      y: terrainHeightAt(6.4, -8.6) + 0.42,
      z: -8.6,
      spanY: 12.8,
      count: 12,
      rippleRadius: 0.78,
      ripplePeriodSec: 2.4
    },
    {
      id: "bubble-crevice-east-cave",
      biome: "east",
      anchorType: "reef-crevice",
      anchorRef: "cave-opening",
      x: 9.2,
      y: terrainHeightAt(9.2, -2.2) + 0.32,
      z: -2.2,
      spanY: 11.5,
      count: 12,
      rippleRadius: 0.8,
      ripplePeriodSec: 2
    },
    {
      id: "bubble-crevice-emblem-seam",
      biome: "core",
      anchorType: "reef-crevice",
      anchorRef: "emblem-slab",
      x: -5.2,
      y: terrainHeightAt(-5.2, 3.6) + 0.18,
      z: 3.6,
      spanY: 10,
      count: 10,
      rippleRadius: 0.64,
      ripplePeriodSec: 2.2
    },
    {
      id: "bubble-sand-core-swale",
      biome: "core",
      anchorType: "sand-vent",
      anchorRef: "core-sand-floor",
      x: -0.8,
      y: terrainHeightAt(-0.8, 1.4),
      z: 1.4,
      spanY: 9.5,
      count: 10,
      rippleRadius: 0.66,
      ripplePeriodSec: 2.6
    },
    {
      id: "bubble-sand-east-trench",
      biome: "east",
      anchorType: "sand-vent",
      anchorRef: "east-trench-floor",
      x: 7.4,
      y: terrainHeightAt(7.4, 2.2),
      z: 2.2,
      spanY: 11,
      count: 10,
      rippleRadius: 0.7,
      ripplePeriodSec: 2.3
    },
    {
      id: "bubble-sand-south-plain",
      biome: "south",
      anchorType: "sand-vent",
      anchorRef: "south-sand-plain",
      x: 0.8,
      y: terrainHeightAt(0.8, 10.2),
      z: 10.2,
      spanY: 8.8,
      count: 10,
      rippleRadius: 0.68,
      ripplePeriodSec: 2.7
    },
    // Expanded 360° outer lagoon bubble vents (S, SW, W, E, SE, NE)
    {
      id: "bubble-outer-south",
      biome: "south",
      anchorType: "sand-vent",
      anchorRef: "outer-south-lagoon",
      x: -1,
      y: terrainHeightAt(-1, 27.5),
      z: 27.5,
      spanY: 13.5,
      count: 8,
      rippleRadius: 0.65,
      ripplePeriodSec: 2.4
    },
    {
      id: "bubble-outer-sw",
      biome: "south",
      anchorType: "reef-crevice",
      anchorRef: "outer-sw-reef",
      x: -19,
      y: terrainHeightAt(-19, 21.5) + 0.16,
      z: 21.5,
      spanY: 13,
      count: 8,
      rippleRadius: 0.68,
      ripplePeriodSec: 2.5
    },
    {
      id: "bubble-outer-west",
      biome: "core",
      anchorType: "reef-crevice",
      anchorRef: "outer-west-arch",
      x: -25.5,
      y: terrainHeightAt(-25.5, 4.5) + 0.16,
      z: 4.5,
      spanY: 13,
      count: 8,
      rippleRadius: 0.68,
      ripplePeriodSec: 2.3
    },
    {
      id: "bubble-outer-east",
      biome: "east",
      anchorType: "reef-crevice",
      anchorRef: "outer-east-arch",
      x: 26.5,
      y: terrainHeightAt(26.5, 5.5) + 0.18,
      z: 5.5,
      spanY: 13,
      count: 8,
      rippleRadius: 0.7,
      ripplePeriodSec: 2.2
    },
    {
      id: "bubble-outer-se",
      biome: "south",
      anchorType: "sand-vent",
      anchorRef: "outer-se-lagoon",
      x: 18.5,
      y: terrainHeightAt(18.5, 22),
      z: 22,
      spanY: 13,
      count: 8,
      rippleRadius: 0.66,
      ripplePeriodSec: 2.6
    },
    {
      id: "bubble-outer-ne",
      biome: "east",
      anchorType: "reef-crevice",
      anchorRef: "outer-ne-crystal",
      x: 22.5,
      y: terrainHeightAt(22.5, -10.5) + 0.22,
      z: -10.5,
      spanY: 13,
      count: 8,
      rippleRadius: 0.7,
      ripplePeriodSec: 2.1
    }
  ];
  const fishSchools = [
    // Depth Layer 0: Shallow upper-water pelagic schools (y ~ 7.8–9.2m, near sunlit Snell rays)
    {
      id: "fish-loop-shallow-core",
      biome: "core",
      depthLayer: "shallow",
      center: { x: -1.6, y: 8.1, z: -8.6 },
      radiusX: 5.2,
      radiusZ: 2.8,
      angularSpeed: 0.26,
      count: 16,
      scatterRadius: 4.6,
      scatterStrength: 2.3,
      scaleRange: [0.48, 0.78],
      bobAmp: 0.22,
      phaseOffset: 0.35
    },
    {
      id: "fish-loop-south",
      biome: "south",
      depthLayer: "shallow",
      center: { x: -4, y: 8.4, z: 26.5 },
      radiusX: 5.4,
      radiusZ: 3.4,
      angularSpeed: 0.17,
      count: 16,
      scatterRadius: 4.8,
      scatterStrength: 2.4,
      scaleRange: [0.52, 0.86],
      bobAmp: 0.2,
      phaseOffset: 1.85
    },
    // Depth Layer 1: Mid-water reef cruiser schools (y ~ 4.5–6.2m, around orange-coral & terrace)
    {
      id: "fish-loop-north",
      biome: "north",
      depthLayer: "mid",
      center: { x: -3.4, y: 5.8, z: -12.6 },
      radiusX: 4.8,
      radiusZ: 2.4,
      angularSpeed: -0.2,
      count: 18,
      scatterRadius: 4.8,
      scatterStrength: 2.6,
      scaleRange: [0.58, 1.02],
      bobAmp: 0.2,
      phaseOffset: 2.95
    },
    {
      id: "fish-loop-east",
      biome: "east",
      depthLayer: "mid",
      center: { x: 7.4, y: 4.6, z: -1.8 },
      radiusX: 2.6,
      radiusZ: 4,
      angularSpeed: 0.22,
      count: 16,
      scatterRadius: 4.6,
      scatterStrength: 2.5,
      scaleRange: [0.54, 0.92],
      bobAmp: 0.18,
      phaseOffset: 4.2
    },
    // Depth Layer 2: Deep benthic/low-reef schools (y ~ 1.7–2.9m, skimming coral & wet sand clearing)
    {
      id: "fish-loop-core",
      biome: "core",
      depthLayer: "deep",
      center: { x: -1.4, y: 2.35, z: -1.2 },
      radiusX: 3.9,
      radiusZ: 2.7,
      angularSpeed: 0.24,
      count: 18,
      scatterRadius: 4.5,
      scatterStrength: 2.4,
      scaleRange: [0.52, 0.88],
      bobAmp: 0.15,
      phaseOffset: 0.92
    },
    {
      id: "fish-loop-deep-reef",
      biome: "north",
      depthLayer: "deep",
      center: { x: 2, y: 2.05, z: -7 },
      radiusX: 3.3,
      radiusZ: 2.3,
      angularSpeed: -0.23,
      count: 14,
      scatterRadius: 4.4,
      scatterStrength: 2.3,
      scaleRange: [0.46, 0.78],
      bobAmp: 0.14,
      phaseOffset: 5.15
    }
  ];
  const smallFishShoals = [
    {
      id: "fry-shoal-core-left",
      biome: "core",
      depthLayer: "deep",
      center: { x: -3.4, y: 1.65, z: 0.8 },
      radiusX: 1.9,
      radiusZ: 1.5,
      angularSpeed: 0.56,
      count: 22,
      spreadRadius: 0.52,
      scaleRange: [0.22, 0.34],
      phaseOffset: 0.4
    },
    {
      id: "fry-shoal-core-right",
      biome: "core",
      depthLayer: "mid",
      center: { x: 3.8, y: 2.95, z: -2.6 },
      radiusX: 2.2,
      radiusZ: 1.7,
      angularSpeed: -0.52,
      count: 22,
      spreadRadius: 0.58,
      scaleRange: [0.2, 0.32],
      phaseOffset: 1.7
    },
    {
      id: "fry-shoal-coral-canopy",
      biome: "north",
      depthLayer: "mid",
      center: { x: -0.8, y: 4.35, z: -10.2 },
      radiusX: 2.8,
      radiusZ: 1.8,
      angularSpeed: 0.48,
      count: 22,
      spreadRadius: 0.65,
      scaleRange: [0.22, 0.34],
      phaseOffset: 3.1
    },
    {
      id: "fry-shoal-upper-sun",
      biome: "core",
      depthLayer: "shallow",
      center: { x: 1.4, y: 7.2, z: -6.2 },
      radiusX: 3.2,
      radiusZ: 2,
      angularSpeed: -0.44,
      count: 18,
      spreadRadius: 0.72,
      scaleRange: [0.2, 0.3],
      phaseOffset: 4.5
    },
    {
      id: "fry-shoal-east-cave",
      biome: "east",
      depthLayer: "deep",
      center: { x: 7.8, y: 2.4, z: 0.6 },
      radiusX: 2,
      radiusZ: 2.2,
      angularSpeed: 0.5,
      count: 16,
      spreadRadius: 0.55,
      scaleRange: [0.2, 0.31],
      phaseOffset: 5.4
    }
  ];
  const jellyfishAnchors = [
    ["core", "mid", -2.4, 5.2, -5.8, 0.72, 0.2],
    ["core", "shallow", 1.8, 6.4, -7.4, 0.68, 0.78],
    ["core", "mid", -5.1, 4.8, -4.2, 0.74, 0.85],
    ["core", "mid", 4.6, 5, -5.6, 0.72, 0.3],
    ["core", "deep", -3.6, 2.8, 0.8, 0.52, 0.25],
    ["core", "deep", 3.8, 3, 0.6, 0.54, 0.75],
    ["north", "mid", -6.8, 5.6, -14.2, 0.78, 0.9],
    ["north", "shallow", 0.2, 7.6, -13.6, 0.68, 0.45],
    ["north", "mid", 4.8, 6.2, -15.4, 0.76, 0.7],
    ["north", "deep", -1.8, 3.5, -10.4, 0.56, 0.55],
    ["east", "mid", 9.2, 5.2, -3.2, 0.72, 0.2],
    ["east", "shallow", 11.4, 8.2, -6.5, 0.78, 0.4],
    ["east", "deep", 8.6, 3.1, 2.4, 0.58, 0.6],
    ["south", "shallow", -2.4, 6.8, 18.5, 0.68, 0.3],
    ["south", "mid", 3.8, 4.9, 16.2, 0.64, 0.8],
    ["south", "mid", -7.2, 5.4, 12.8, 0.68, 0.5],
    ["core", "shallow", -6.6, 7.1, -3.2, 0.65, 0.15],
    ["east", "mid", 12.5, 6.1, 4.2, 0.7, 0.95]
  ];
  const jellyfish = jellyfishAnchors.map(([biome, depthLayer, x, y, z, scale, tintMix], idx) => ({
    id: `jellyfish-${idx + 1}`,
    biome,
    depthLayer,
    anchor: { x, y, z },
    driftRadiusX: 0.42 + idx % 4 * 0.14,
    driftRadiusZ: 0.38 + (idx + 2) % 4 * 0.13,
    bobAmp: 0.34 + idx % 3 * 0.12,
    pulseFreq: 1.55 + idx % 5 * 0.19,
    phase: idx * 1.13 + 0.27,
    scale,
    tintMix
  }));
  const algaeRibbons = [];
  for (let i = 0; i < 44; i++) {
    const goldenAng = i * 2.399963 + 0.4;
    const isCoreRing = i < 24;
    const rad = isCoreRing ? 2.4 + i / 24 * 10.5 : 13 + (i - 24) / 20 * 14;
    const ax = Math.cos(goldenAng) * rad * 1.05;
    const az = -2.2 + Math.sin(goldenAng) * rad * 0.95;
    const bedY = terrainHeightAt(ax, az);
    const ay = bedY + 1.15 + i * 37 % 10 * 0.58;
    algaeRibbons.push({
      id: `algae-ribbon-${i + 1}`,
      biome: biomeAt(ax, az),
      anchor: { x: ax, y: ay, z: az },
      length: 0.62 + i % 5 * 0.16,
      width: 0.045 + i % 3 * 0.014,
      driftAmp: 0.26 + i % 4 * 0.09,
      waveFreq: 1.35 + i % 6 * 0.22,
      phase: i * 0.89 + 0.31,
      tintMix: i % 7 / 6
    });
  }
  const bubbleColumns = bubbleSources.map((s) => ({
    x: s.x,
    z: s.z,
    minY: s.y,
    spanY: s.spanY,
    count: s.count
  }));
  const ecology = {
    fishSchools,
    smallFishShoals,
    jellyfish,
    algaeRibbons,
    seagrassBands: seagrassBandSpecs,
    bubbleSources,
    coralPulse: CORAL_PULSE_SPEC,
    waterDepthBands: WATER_DEPTH_BANDS,
    currentDir: { ...SEABED_CURRENT_DIR }
  };
  const atmosphere = {
    bubbleColumns,
    bubbleCount: bubbleColumns.reduce((acc, c) => acc + c.count, 0),
    fishCount: fishSchools.reduce((acc, s) => acc + s.count, 0),
    moteCount: 320
  };
  const spawnY = supportHeightAt(OCEAN_STAR.spawn.x, OCEAN_STAR.spawn.z, {
    placements,
    colliders,
    steps,
    anchors,
    spawn: OCEAN_STAR.spawn,
    atmosphere,
    proximityLandmarks,
    ecology,
    biomes: BIOME_SPECS
  });
  return {
    id: OCEAN_STAR.id,
    placements,
    colliders,
    steps,
    anchors,
    spawn: { ...OCEAN_STAR.spawn, y: spawnY },
    atmosphere,
    proximityLandmarks,
    ecology,
    biomes: BIOME_SPECS
  };
}
function buildCameraObstacles(world2) {
  const out = [];
  for (const col of world2.colliders) {
    if (col.kind === "cylinder") {
      out.push({
        kind: "cylinder",
        id: col.id,
        isCollider: true,
        x: col.x,
        z: col.z,
        radius: col.radius,
        halfX: col.radius,
        halfZ: col.radius,
        rotY: 0,
        minY: col.minY,
        maxY: col.maxY
      });
    } else {
      out.push({
        kind: "box",
        id: col.id,
        isCollider: true,
        x: col.cx,
        z: col.cz,
        radius: Math.hypot(col.halfX, col.halfZ),
        halfX: col.halfX,
        halfZ: col.halfZ,
        rotY: col.rotY,
        minY: col.minY,
        maxY: col.maxY
      });
    }
  }
  for (const p of world2.placements) {
    if (p.role === "solid" || p.role === "hybrid" || p.role === "backdrop" || p.kind === "grass-tuft" || p.kind === "seagrass-blade" || p.kind === "pebble" || p.kind === "seashell" || p.kind === "starfish" || p.kind === "ridge-backdrop") {
      continue;
    }
    const minPropHeight = p.kind === "boulder-blue" || p.kind === "boulder-grey" ? 0.42 : 0.65;
    if (p.size.y < minPropHeight) continue;
    const rad = Math.max(p.size.x, p.size.z) * 0.38;
    out.push({
      kind: "cylinder",
      id: `prop:${p.name}`,
      isCollider: false,
      x: p.pos.x,
      z: p.pos.z,
      radius: rad,
      halfX: rad,
      halfZ: rad,
      rotY: 0,
      minY: p.pos.y,
      maxY: p.pos.y + p.size.y * 0.88
    });
  }
  for (const fg of world2.id === "deep" ? [] : FOREGROUND_FRAME_SPECS) {
    const gy = terrainHeightAt(fg.x, fg.z);
    out.push({
      kind: "cylinder",
      id: fg.id,
      isCollider: false,
      x: fg.x,
      z: fg.z,
      radius: fg.radius * 0.68,
      halfX: fg.radius * 0.68,
      halfZ: fg.radius * 0.68,
      rotY: 0,
      minY: gy,
      maxY: gy + fg.rockScale.y * 0.72
    });
  }
  return out;
}
function cameraVolumeSignedDist(px, py, pz, vol) {
  let horizDist;
  if (vol.kind === "cylinder") {
    horizDist = Math.hypot(px - vol.x, pz - vol.z) - vol.radius;
  } else {
    const { lx, lz } = worldToLocalXZ(px - vol.x, pz - vol.z, vol.rotY);
    const ox = Math.abs(lx) - vol.halfX;
    const oz = Math.abs(lz) - vol.halfZ;
    horizDist = ox > 0 || oz > 0 ? Math.hypot(Math.max(ox, 0), Math.max(oz, 0)) : Math.max(ox, oz);
  }
  let vertDist;
  if (py < vol.minY) vertDist = vol.minY - py;
  else if (py > vol.maxY) vertDist = py - vol.maxY;
  else vertDist = -Math.min(py - vol.minY, vol.maxY - py);
  if (horizDist > 0 && vertDist > 0) return Math.hypot(horizDist, vertDist);
  return Math.max(horizDist, vertDist);
}
var CLEARANCE_FOOTPRINT = Array.from({ length: 8 }, (_, i) => {
  const angle = i / 8 * Math.PI * 2;
  return [Math.cos(angle), Math.sin(angle)];
});
function maxSupportHeightAround(px, pz, radius, world2) {
  let maxY = supportHeightAt(px, pz, world2);
  for (let i = 0; i < CLEARANCE_FOOTPRINT.length; i++) {
    const offset = CLEARANCE_FOOTPRINT[i];
    const sy = supportHeightAt(px + offset[0] * radius, pz + offset[1] * radius, world2);
    if (sy > maxY) maxY = sy;
  }
  return maxY;
}
var OceanStarWalker = class {
  x;
  y;
  z;
  heading;
  speed = 0;
  /** Smoothly damped vertical swim velocity (m/s); decays cleanly to 0 within <=0.4s on release. */
  vy = 0;
  grounded = true;
  /** Exact physical support height beneath the walker (m). */
  groundY;
  /** Unit surface normal of the ground under the walker ({0,1,0} on flat treads). */
  surfaceNormal = { x: 0, y: 1, z: 0 };
  /** Current ground slope angle in degrees (0° on flat treads, <= 50° on walkable slopes). */
  slopeDeg = 0;
  /** Vertical visual elevation change during the latest update tick (m). */
  lastStepDeltaY = 0;
  /** True whenever hero is off the seabed in 3D underwater swim/hover mode. */
  swimming = false;
  /** Current vertical locomotion state for HUD, posture tilt & trails. */
  swimState = "ground";
  /** Smooth 0..1 sprint blend (rises on hold, decays smoothly <= 0.3s on release). */
  sprintBlend = 0;
  /** Smooth 0..1 buoyancy hover blend (rises when suspended with ~0 vertical velocity). */
  hoverWeight = 0;
  /** Continuous phase (rad) for gentle sinusoidal buoyancy bobbing while hovering. */
  hoverPhase = 0;
  /** Gentle visual buoyancy offset (m) around y while hovering (does not jitter vy). */
  hoverBobY = 0;
  /** Height above seabed support surface at current (x, z). */
  altitude = 0;
  /** Fired on the single frame hero smoothly settles back onto seabed from swimming. */
  justLanded = false;
  /** 1..0 soft touchdown cushion envelope triggered on seabed settle. */
  landCrouch = 0;
  walkPhase = 0;
  steps = 0;
  zone = "center-path";
  biome = "core";
  stepAccum = 0;
  constructor(spawn) {
    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;
    this.groundY = spawn.y;
    this.heading = spawn.heading;
    this.zone = zoneAt(this.x, this.z);
    this.biome = biomeAt(this.x, this.z);
  }
  reset(pos, heading = Math.PI) {
    this.x = pos.x;
    this.y = pos.y;
    this.z = pos.z;
    this.groundY = pos.y;
    this.surfaceNormal = { x: 0, y: 1, z: 0 };
    this.slopeDeg = 0;
    this.lastStepDeltaY = 0;
    this.heading = heading;
    this.speed = 0;
    this.vy = 0;
    this.grounded = true;
    this.swimming = false;
    this.swimState = "ground";
    this.sprintBlend = 0;
    this.hoverWeight = 0;
    this.hoverPhase = 0;
    this.hoverBobY = 0;
    this.altitude = 0;
    this.justLanded = false;
    this.landCrouch = 0;
    this.walkPhase = 0;
    this.stepAccum = 0;
    this.zone = zoneAt(this.x, this.z);
    this.biome = biomeAt(this.x, this.z);
  }
  /**
   * Evaluate whether a horizontal substep from (px, pz) to (rx, rz) is traversable
   * considering auto-step limit (<= 0.35m), walkable slope limit (<= 50°), and mid-air clearance.
   */
  canEnterPoint(px, pz, rx, rz, curSupY, world2) {
    const candSupY = supportHeightAt(rx, rz, world2);
    const candOnStep = isOnWalkStep(rx, rz, world2);
    if (!this.grounded) {
      if (candSupY <= this.y + 0.12) {
        return { ok: true, candSupY, candOnStep, blockNormX: 0, blockNormZ: 0 };
      }
      const g2 = this.supportGradNormal(rx, rz, world2);
      return { ok: false, candSupY, candOnStep, blockNormX: -g2.x, blockNormZ: -g2.z };
    }
    const refY = Math.max(this.y, curSupY);
    const rise = candSupY - refY;
    if (candOnStep) {
      if (rise <= OCEAN_STAR.maxStepHeight + 1e-4) {
        return { ok: true, candSupY, candOnStep, blockNormX: 0, blockNormZ: 0 };
      }
      const g2 = this.supportGradNormal(rx, rz, world2);
      return { ok: false, candSupY, candOnStep, blockNormX: -g2.x, blockNormZ: -g2.z };
    }
    const goingUphill = candSupY > curSupY + 1e-4;
    if (!goingUphill) {
      return { ok: true, candSupY, candOnStep, blockNormX: 0, blockNormZ: 0 };
    }
    const segDist = Math.hypot(rx - px, rz - pz);
    const dirX = segDist > 1e-5 ? (rx - px) / segDist : 0;
    const dirZ = segDist > 1e-5 ? (rz - pz) / segDist : 0;
    const slopeHere = worldTerrainSlopeAt(rx, rz, world2);
    const slopeAhead = worldTerrainSlopeAt(rx + dirX * 0.08, rz + dirZ * 0.08, world2);
    const segSlopeDeg = segDist > 1e-4 ? Math.atan((candSupY - curSupY) / segDist) * 180 / Math.PI : 0;
    const effSlopeDeg = Math.max(slopeHere, slopeAhead, segSlopeDeg);
    if (isSlopeWalkable(effSlopeDeg) && rise <= OCEAN_STAR.maxStepHeight + 1e-4) {
      return { ok: true, candSupY, candOnStep, blockNormX: 0, blockNormZ: 0 };
    }
    const n = terrainNormalAt(rx + dirX * 0.08, rz + dirZ * 0.08, world2);
    const hLen = Math.hypot(n.x, n.z);
    if (hLen > 1e-5) {
      return { ok: false, candSupY, candOnStep, blockNormX: n.x / hLen, blockNormZ: n.z / hLen };
    }
    const g = this.supportGradNormal(rx, rz, world2);
    return { ok: false, candSupY, candOnStep, blockNormX: -g.x, blockNormZ: -g.z };
  }
  supportGradNormal(x, z, world2) {
    const e = 0.14;
    const gx = supportHeightAt(x + e, z, world2) - supportHeightAt(x - e, z, world2);
    const gz = supportHeightAt(x, z + e, world2) - supportHeightAt(x, z - e, world2);
    const len = Math.hypot(gx, gz);
    return len > 1e-5 ? { x: gx / len, z: gz / len } : { x: 0, z: 0 };
  }
  refreshSurfaceMetrics(world2) {
    this.groundY = supportHeightAt(this.x, this.z, world2);
    if (isOnWalkStep(this.x, this.z, world2)) {
      this.surfaceNormal = { x: 0, y: 1, z: 0 };
      this.slopeDeg = 0;
    } else {
      const n = terrainNormalAt(this.x, this.z, world2);
      this.surfaceNormal = n;
      this.slopeDeg = Math.acos(clamp(n.y, -1, 1)) * 180 / Math.PI;
    }
  }
  applyPlanarConstraint(x, z, speed, world2) {
    this.x = x;
    this.z = z;
    this.speed = Math.min(this.speed, speed);
    this.refreshSurfaceMetrics(world2);
    this.altitude = Math.max(0, this.y - this.groundY);
    this.zone = zoneAt(x, z);
    this.biome = biomeAt(x, z);
  }
  update(dt2, input, world2) {
    const safeDt = Math.max(0, dt2);
    const prevVisualY = this.y;
    this.justLanded = false;
    const ascendHeld = Boolean(input.ascend);
    const descendHeld = Boolean(input.descend);
    const vertDir = (ascendHeld ? 1 : 0) - (descendHeld ? 1 : 0);
    const mag = Math.hypot(input.moveX, input.moveY);
    const wantsRun = Boolean(input.run) && mag > 0.05;
    const sprintTau = wantsRun ? OCEAN_STAR.sprintRiseTau : OCEAN_STAR.sprintFallTau;
    const sprintAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / Math.max(1e-4, sprintTau)) : 0;
    this.sprintBlend += ((wantsRun ? 1 : 0) - this.sprintBlend) * sprintAlpha;
    if (!wantsRun && this.sprintBlend < 2e-3) this.sprintBlend = 0;
    if (wantsRun && this.sprintBlend > 0.998) this.sprintBlend = 1;
    const baseWalk = input.baseWalkSpeed ?? OCEAN_STAR.walkSpeed;
    const maxSpeed = baseWalk * (1 + (OCEAN_STAR.sprintMultiplier - 1) * this.sprintBlend);
    const groundBefore = supportHeightAt(this.x, this.z, world2);
    if (this.grounded && vertDir > 0) {
      const takeoffY = Math.max(this.y, groundBefore);
      this.y = takeoffY;
      this.groundY = takeoffY;
      this.grounded = false;
      this.swimming = true;
      this.landCrouch = 0;
    }
    if (!this.grounded) {
      let targetVy = 0;
      if (vertDir > 0) {
        const distToCeiling = Math.max(0, OCEAN_STAR.maxSwimY - this.y);
        const ceilingFactor = clamp(distToCeiling / Math.max(0.1, OCEAN_STAR.swimCeilingCushion), 0, 1);
        targetVy = OCEAN_STAR.swimAscendSpeed * ceilingFactor;
      } else if (vertDir < 0) {
        targetVy = -OCEAN_STAR.swimDescendSpeed;
      }
      const vertTau = targetVy === 0 ? OCEAN_STAR.swimStopTau : OCEAN_STAR.swimAccelTau;
      const vertAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / Math.max(1e-4, vertTau)) : 0;
      const prevVy = this.vy;
      this.vy += (targetVy - this.vy) * vertAlpha;
      if (targetVy === 0 && Math.abs(this.vy) < 0.018) {
        this.vy = 0;
      }
      const activeSwimCeil = this.y > OCEAN_STAR.maxSwimY + 0.05 ? Math.min(OCEAN_STAR.waterSurfaceY - 0.65, Math.max(this.y, groundBefore)) : OCEAN_STAR.maxSwimY;
      if (vertDir > 0 && this.y >= activeSwimCeil - 1e-4 && this.vy > 0) {
        this.vy = 0;
      }
      this.y += 0.5 * (prevVy + this.vy) * safeDt;
      if (this.y > activeSwimCeil) {
        this.y = activeSwimCeil;
        if (this.vy > 0) this.vy = 0;
      }
    } else {
      this.vy = 0;
      this.swimming = false;
      if (this.y < groundBefore - OCEAN_STAR.maxStepHeight - 0.05) this.y = groundBefore;
    }
    if (mag > 0.05) {
      const ix = input.moveX / mag;
      const iy = input.moveY / mag;
      const sy = Math.sin(input.camYaw);
      const cy = Math.cos(input.camYaw);
      const wx = ix * cy - iy * sy;
      const wz = -ix * sy - iy * cy;
      const moveSpeed = maxSpeed * Math.min(1, mag);
      let slopeSpeedScale = 1;
      if (this.grounded && !isOnWalkStep(this.x, this.z, world2)) {
        const n = terrainNormalAt(this.x, this.z, world2);
        const dirTan = -(n.x * wx + n.z * wz) / Math.max(0.2, n.y);
        slopeSpeedScale = 1 / Math.sqrt(1 + dirTan * dirTan);
      }
      const totalDist = moveSpeed * slopeSpeedScale * safeDt;
      const subSteps = Math.max(1, Math.ceil(totalDist / 0.14));
      const subDx = wx * totalDist / subSteps;
      const subDz = wz * totalDist / subSteps;
      const startX = this.x;
      const startZ = this.z;
      let px = this.x;
      let pz = this.z;
      const swimBounds = world2.swimBounds === void 0 ? OCEAN_STAR.swimBounds : world2.swimBounds;
      for (let s = 0; s < subSteps; s++) {
        const curSupY = supportHeightAt(px, pz, world2);
        const colY = this.grounded ? Math.max(this.y, curSupY) : this.y;
        const targetX = !this.grounded && swimBounds ? clamp(px + subDx, swimBounds.minX, swimBounds.maxX) : px + subDx;
        const targetZ = !this.grounded && swimBounds ? clamp(pz + subDz, swimBounds.minZ, swimBounds.maxZ) : pz + subDz;
        let res = resolveCollisions(targetX, targetZ, colY, OCEAN_STAR.playerRadius, world2);
        if (res.collided && res.smallRockHit) {
          const movedSub = Math.hypot(res.x - px, res.z - pz);
          const wantedSub = Math.hypot(subDx, subDz);
          if (wantedSub > 1e-5 && movedSub < wantedSub * 0.28) {
            const dotN = (subDx * res.normalX + subDz * res.normalZ) / wantedSub;
            if (dotN < -0.92) {
              const t1x = -res.normalZ;
              const t1z = res.normalX;
              const dotT = wx * t1x + wz * t1z;
              const sign = dotT >= 0 ? 1 : -1;
              const slideX = px + t1x * sign * wantedSub * 0.85;
              const slideZ = pz + t1z * sign * wantedSub * 0.85;
              res = resolveCollisions(slideX, slideZ, colY, OCEAN_STAR.playerRadius, world2);
            }
          }
        }
        const check = this.canEnterPoint(px, pz, res.x, res.z, curSupY, world2);
        if (check.ok) {
          px = res.x;
          pz = res.z;
        } else {
          const bnx = check.blockNormX;
          const bnz = check.blockNormZ;
          const bLen = Math.hypot(bnx, bnz);
          if (bLen > 1e-4) {
            const unx = bnx / bLen;
            const unz = bnz / bLen;
            const dot = subDx * unx + subDz * unz;
            if (dot < 0) {
              const sdx = subDx - dot * unx;
              const sdz = subDz - dot * unz;
              if (Math.hypot(sdx, sdz) > 1e-5) {
                const slideRes = resolveCollisions(px + sdx, pz + sdz, colY, OCEAN_STAR.playerRadius, world2);
                const slideCheck = this.canEnterPoint(px, pz, slideRes.x, slideRes.z, curSupY, world2);
                if (slideCheck.ok) {
                  px = slideRes.x;
                  pz = slideRes.z;
                }
              }
            }
          }
        }
      }
      const moved = Math.hypot(px - startX, pz - startZ);
      this.x = px;
      this.z = pz;
      this.speed = moved / Math.max(safeDt, 1e-4);
      if (this.grounded) {
        const prevGround = this.groundY;
        this.refreshSurfaceMetrics(world2);
        const onStep = isOnWalkStep(this.x, this.z, world2);
        const drop = prevGround - this.groundY;
        if (drop > 0.55) {
          this.grounded = false;
          this.swimming = true;
          this.vy = 0;
        } else if (!onStep && Math.abs(this.groundY - this.y) <= 0.25) {
          this.y = this.groundY;
        } else {
          const alpha = 1 - Math.exp(-safeDt / 0.048);
          const desiredDelta = (this.groundY - this.y) * alpha;
          const maxStepRate = Math.max(0.065, moveSpeed * safeDt * 1.45);
          this.y += clamp(desiredDelta, -maxStepRate, maxStepRate);
          if (Math.abs(this.groundY - this.y) < 2e-3) this.y = this.groundY;
        }
        this.stepAccum += moved;
        const strideLen = 1.35 * (1 - 0.14 * this.sprintBlend);
        if (this.stepAccum >= strideLen) {
          this.stepAccum -= strideLen;
          this.steps++;
        }
        this.walkPhase += moved * 2.6;
      } else {
        this.walkPhase += moved * 2.2;
      }
      const targetHeading = Math.atan2(wx, wz);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, safeDt * 12);
    } else {
      this.speed = Math.max(0, this.speed - safeDt * 18);
      if (this.grounded) {
        this.refreshSurfaceMetrics(world2);
        const alpha = 1 - Math.exp(-safeDt / 0.048);
        this.y += (this.groundY - this.y) * alpha;
        if (Math.abs(this.groundY - this.y) < 1e-3) this.y = this.groundY;
      } else {
        const res = resolveCollisions(this.x, this.z, this.y, OCEAN_STAR.playerRadius, world2);
        this.x = res.x;
        this.z = res.z;
      }
    }
    const groundY = supportHeightAt(this.x, this.z, world2);
    this.groundY = groundY;
    if (!this.grounded) {
      if (this.y <= groundY + 1e-4 && vertDir <= 0) {
        const impactSpeed = Math.abs(this.vy);
        this.y = groundY;
        this.vy = 0;
        this.grounded = true;
        this.swimming = false;
        this.justLanded = true;
        this.landCrouch = clamp(impactSpeed / 3.4, 0.28, 0.72);
        this.refreshSurfaceMetrics(world2);
      } else if (this.y < groundY) {
        this.y = groundY;
      }
    } else if (this.landCrouch > 0) {
      this.landCrouch = Math.max(0, this.landCrouch - safeDt / OCEAN_STAR.landCrouchDuration);
    }
    this.lastStepDeltaY = this.y - prevVisualY;
    this.altitude = Math.max(0, this.y - groundY);
    if (this.grounded) {
      this.swimming = false;
      this.swimState = "ground";
    } else {
      this.swimming = true;
      if (vertDir > 0 || this.vy > 0.14) {
        this.swimState = "ascending";
      } else if (vertDir < 0 || this.vy < -0.14) {
        this.swimState = "descending";
      } else {
        this.swimState = "hovering";
      }
    }
    const wantHover = !this.grounded && vertDir === 0 && Math.abs(this.vy) < 0.25 ? 1 : 0;
    const hoverAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / 0.16) : 0;
    this.hoverWeight += (wantHover - this.hoverWeight) * hoverAlpha;
    if (wantHover === 0 && this.hoverWeight < 4e-3) this.hoverWeight = 0;
    if (this.hoverWeight > 1e-3) {
      this.hoverPhase += safeDt * OCEAN_STAR.hoverBobFreq;
      const rawBob = Math.sin(this.hoverPhase) * OCEAN_STAR.hoverBobAmp * this.hoverWeight;
      const maxUp = Math.max(0, OCEAN_STAR.maxSwimY - this.y);
      const maxDown = Math.max(0, this.y - groundY);
      this.hoverBobY = clamp(rawBob, -maxDown, maxUp);
    } else {
      this.hoverBobY = 0;
    }
    this.zone = zoneAt(this.x, this.z);
    this.biome = biomeAt(this.x, this.z);
  }
};

// src/game/ocean-star-pets.ts
var COMPANION = {
  height: 0.78,
  radius: 0.49,
  // Horizontal envelope with the model's animated pitch.
  heroClearance: 0.35,
  slotDistance: 1.48,
  maxDistance: 2.65,
  speedRatio: 1.35
};
var COMPANION_MIN_DISTANCE = OCEAN_STAR.playerRadius + COMPANION.radius + COMPANION.heroClearance;
var COMPANION_CEILING = OCEAN_STAR.waterSurfaceY - COMPANION.height - 0.04;
var HOVER_HEIGHT = 0.22;
var SLOT_BEARING = -0.6;
var SLOT_TURNS = [0, ...Array.from({ length: 11 }, (_, i) => (i + 1) * Math.PI / 12).flatMap((turn) => [turn, -turn]), Math.PI];
var STEER_TURNS = [0, 0.36, -0.36, 0.76, -0.76, 1.18, -1.18, 1.57, -1.57, 2.05, -2.05];
function petVolumeIsClear(x, y, z, radius, height, obstacles) {
  for (const volume of obstacles) {
    if (y >= volume.maxY || y + height <= volume.minY) continue;
    const reach = volume.radius + radius;
    if (Math.abs(volume.x - x) >= reach || Math.abs(volume.z - z) >= reach) continue;
    if (cameraVolumeSignedDist(x, (volume.minY + volume.maxY) * 0.5, z, volume) < radius) return false;
  }
  return true;
}
var CompanionMotion = class {
  position = { x: 0, y: 0, z: 0 };
  heading = 0;
  pitch = 0;
  world;
  obstacles;
  lastHero = { x: 0, y: 0, z: 0 };
  heroVelocity = { x: 0, y: 0, z: 0 };
  velocity = { x: 0, y: 0, z: 0 };
  bearing = 0;
  yawSpeed = 0;
  recentHeroSpeed = 0;
  phase = 0;
  wasGrounded = true;
  takeoffAge = Infinity;
  constructor(world2, obstacles) {
    this.world = world2;
    this.obstacles = obstacles;
    this.reset(world2.spawn, world2.spawn.heading);
  }
  reset(hero, heading) {
    this.bearing = heading + SLOT_BEARING;
    const slot = this.findSlot(hero, this.bearing) ?? this.findSlot(hero, this.bearing, COMPANION.maxDistance, 1.65);
    if (slot) {
      this.bearing = slot.bearing;
      this.position.x = slot.x;
      this.position.y = slot.y;
      this.position.z = slot.z;
    }
    Object.assign(this.lastHero, hero);
    Object.assign(this.heroVelocity, { x: 0, y: 0, z: 0 });
    Object.assign(this.velocity, { x: 0, y: 0, z: 0 });
    this.heading = Math.atan2(hero.x - this.position.x, hero.z - this.position.z);
    this.pitch = 0;
    this.yawSpeed = 0;
    this.recentHeroSpeed = 0;
    this.phase = 0;
    this.wasGrounded = true;
    this.takeoffAge = Infinity;
  }
  floor(x, z) {
    return maxSupportHeightAround(x, z, COMPANION.radius, this.world) + 0.045;
  }
  clear(x, y, z) {
    return petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, this.obstacles) && y >= this.floor(x, z);
  }
  overLowObstacles(x, y, z, limit) {
    for (const volume of this.obstacles) {
      const top = volume.maxY + 0.045;
      if (top <= y || top > limit || volume.minY >= y + COMPANION.height) continue;
      const reach = volume.radius + COMPANION.radius;
      if (Math.abs(volume.x - x) >= reach || Math.abs(volume.z - z) >= reach) continue;
      if (cameraVolumeSignedDist(x, (volume.minY + volume.maxY) * 0.5, z, volume) < COMPANION.radius) y = top;
    }
    return y;
  }
  findSlot(hero, preferred, distance = COMPANION.slotDistance, maxRise = 1.05) {
    let best;
    let bestScore = Infinity;
    for (const turn of SLOT_TURNS) {
      if (Math.abs(turn) >= bestScore) break;
      const bearing = preferred + turn;
      const score = Math.abs(turn) + 0.56 * Math.abs(angleDelta(this.bearing, bearing));
      if (score >= bestScore) continue;
      const x = hero.x + Math.sin(bearing) * distance;
      const z = hero.z + Math.cos(bearing) * distance;
      const floor = this.floor(x, z);
      const y = Math.min(COMPANION_CEILING, this.overLowObstacles(x, Math.max(hero.y, floor) + HOVER_HEIGHT, z, hero.y + 0.72));
      if (y < floor || y - hero.y > maxRise || !petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, this.obstacles)) continue;
      best = { x, y, z, bearing };
      bestScore = score;
    }
    return best;
  }
  update(hero, heroHeading, dt2, grounded = true) {
    if (dt2 <= 0) return;
    const vx = (hero.x - this.lastHero.x) / dt2;
    const vy = (hero.y - this.lastHero.y) / dt2;
    const vz = (hero.z - this.lastHero.z) / dt2;
    const lead = this.heroVelocity;
    const velocityBlend = damp(18, dt2);
    lead.x += (vx - lead.x) * velocityBlend;
    lead.y += (vy - lead.y) * velocityBlend;
    lead.z += (vz - lead.z) * velocityBlend;
    this.recentHeroSpeed = Math.max(Math.hypot(vx, vy, vz), this.recentHeroSpeed * (1 - damp(4, dt2)));
    const budget = Math.min(0.5, Math.max(0.46, this.recentHeroSpeed * COMPANION.speedRatio) * dt2);
    const pet = this.position;
    const velocity = this.velocity;
    const slot = this.findSlot(hero, heroHeading + SLOT_BEARING);
    if (slot) this.bearing += clamp(angleDelta(this.bearing, slot.bearing) * damp(6, dt2), -2.8 * dt2, 2.8 * dt2);
    const aimX = hero.x + Math.sin(this.bearing) * COMPANION.slotDistance + lead.x * 0.055 - pet.x;
    const aimZ = hero.z + Math.cos(this.bearing) * COMPANION.slotDistance + lead.z * 0.055 - pet.z;
    velocity.x += (0.78 * vx + 5 * aimX - velocity.x) * damp(15, dt2);
    velocity.z += (0.78 * vz + 5 * aimZ - velocity.z) * damp(15, dt2);
    const gap = Math.hypot(pet.x - hero.x, pet.z - hero.z);
    const away = gap > 1e-5 ? Math.atan2(pet.x - hero.x, pet.z - hero.z) : heroHeading + SLOT_BEARING;
    const awayX = Math.sin(away);
    const awayZ = Math.cos(away);
    const closingSpeed = (vx - velocity.x) * awayX + (vz - velocity.z) * awayZ;
    const repel = Math.max(0, closingSpeed + (COMPANION_MIN_DISTANCE + 0.12 - gap) * 7);
    velocity.x += awayX * repel;
    velocity.z += awayZ * repel;
    const speed = Math.hypot(velocity.x, velocity.z);
    const direction = speed > 0.01 ? Math.atan2(velocity.x, velocity.z) : this.heading;
    if (!grounded && this.wasGrounded) this.takeoffAge = 0;
    this.wasGrounded = grounded;
    this.takeoffAge += dt2;
    const airPhase = clamp((this.takeoffAge - 0.07) / 0.68, 0, 1);
    const lift = 0.22 * Math.sin(Math.PI * airPhase) ** 2;
    const pace = clamp(Math.hypot(lead.x, lead.z) / 3, 0, 1);
    this.phase += dt2 * (2.7 + pace * 2);
    const hover = HOVER_HEIGHT + (0.027 + 0.012 * pace) * Math.sin(this.phase);
    const lookahead = Math.min(0.56, speed * 0.2);
    const aheadX = pet.x + Math.sin(direction) * lookahead;
    const aheadZ = pet.z + Math.cos(direction) * lookahead;
    const aheadFloor = this.floor(aheadX, aheadZ);
    const floor = this.floor(pet.x, pet.z);
    const hoverY = Math.max(hero.y, floor, Math.min(aheadFloor, hero.y + 0.72)) + hover;
    const targetY = Math.min(COMPANION_CEILING, this.overLowObstacles(aheadX, hoverY, aheadZ, hero.y + 0.72) + lift);
    const targetVy = (targetY - pet.y) * (grounded ? 8 : 5.5) + lead.y * 0.64;
    velocity.y += (targetVy - velocity.y) * damp(15, dt2);
    const clearanceStep = Math.min(budget, Math.max(0, COMPANION_MIN_DISTANCE + 0.012 - gap));
    const verticalBudget = Math.sqrt(Math.max(0, budget ** 2 - clearanceStep ** 2));
    const rise = clamp(velocity.y * dt2, -verticalBudget, verticalBudget);
    const proposedY = Math.min(COMPANION_CEILING, pet.y + rise);
    const nextY = proposedY >= floor && petVolumeIsClear(pet.x, proposedY, pet.z, COMPANION.radius, COMPANION.height, this.obstacles) ? proposedY : pet.y;
    const horizontalBudget = Math.sqrt(Math.max(0, budget ** 2 - (nextY - pet.y) ** 2));
    const travel = Math.min(horizontalBudget, Math.max(speed * dt2, clearanceStep));
    const side = angleDelta(direction, Math.atan2(aimX, aimZ)) < 0 ? -1 : 1;
    const step = this.steer(hero, nextY, travel, direction, side) ?? this.steer(hero, nextY, travel * 0.5, direction, side) ?? (clearanceStep > 0 ? this.steer(hero, nextY, horizontalBudget, away, side) : void 0);
    const stepX = step?.x ?? 0;
    const stepZ = step?.z ?? 0;
    const advance = step ? 1 : this.heroAdvance(hero, 0, 0);
    const constrained = advance < 1 ? {
      x: this.lastHero.x + (hero.x - this.lastHero.x) * advance,
      y: hero.y,
      z: this.lastHero.z + (hero.z - this.lastHero.z) * advance
    } : void 0;
    Object.assign(this.lastHero, constrained ?? hero);
    velocity.x = stepX / dt2;
    velocity.y = (nextY - pet.y) / dt2;
    velocity.z = stepZ / dt2;
    pet.x += stepX;
    pet.z += stepZ;
    pet.y = nextY;
    const moving = clamp(Math.hypot(velocity.x, velocity.z) / 1.25, 0, 1);
    const idleHeading = Math.atan2(this.lastHero.x - pet.x, this.lastHero.z - pet.z);
    const travelHeading = Math.atan2(stepX, stepZ);
    const desiredHeading = idleHeading + angleDelta(idleHeading, travelHeading) * moving;
    const turnSpeed = clamp(angleDelta(this.heading, desiredHeading) * 7, -4.8, 4.8);
    this.yawSpeed += (turnSpeed - this.yawSpeed) * damp(16, dt2);
    this.heading += this.yawSpeed * dt2;
    const pitch = clamp(0.035 * pace - 0.12 * velocity.y, -0.25, 0.23);
    this.pitch += (pitch - this.pitch) * damp(10, dt2);
    return constrained;
  }
  steer(hero, y, travel, direction, side) {
    if (travel < 1e-5) return;
    const pet = this.position;
    for (const turn of STEER_TURNS) {
      const angle = direction + turn * side;
      const dx = Math.sin(angle) * travel;
      const dz = Math.cos(angle) * travel;
      const x = pet.x + dx;
      const z = pet.z + dz;
      if (this.heroAdvance(hero, dx, dz) < 1) continue;
      if (!this.clear(x, y, z)) continue;
      if (travel > 0.1 && !this.clear(pet.x + dx * 0.5, (pet.y + y) * 0.5, pet.z + dz * 0.5)) continue;
      return { x: dx, z: dz };
    }
  }
  heroAdvance(hero, stepX, stepZ) {
    const x = this.lastHero.x - this.position.x;
    const z = this.lastHero.z - this.position.z;
    const dx = hero.x - this.lastHero.x - stepX;
    const dz = hero.z - this.lastHero.z - stepZ;
    const approach = x * dx + z * dz;
    if (approach >= 0) return 1;
    const lengthSq = dx * dx + dz * dz;
    const separationSq = x * x + z * z - (COMPANION_MIN_DISTANCE + 1e-6) ** 2;
    const discriminant = approach * approach - lengthSq * separationSq;
    if (discriminant <= 0) return 1;
    return clamp((-approach - Math.sqrt(discriminant)) / lengthSq, 0, 1);
  }
};
var BEIER_HABITATS = [
  { habitat: "reef", biome: "core", count: 5, spreadX: 2.2, spreadZ: 2.7 },
  { habitat: "coral-forest", biome: "north", count: 3, spreadX: 3.1, spreadZ: 3.5 },
  { habitat: "sand-flat", biome: "south", count: 4, spreadX: 2.7, spreadZ: 2.5 }
];
var BEIER = {
  radius: 0.43,
  height: 0.61,
  approach: 1.85,
  relax: 2.35,
  homeSpacing: 1.06,
  roamRadius: 1.08,
  roamSpeed: 0.23,
  retreatSpeed: 0.62
};
function buildBeierHomes(world2, obstacles) {
  const rng = mulberry32(530175);
  const homes = [];
  for (const { habitat, biome, count, spreadX, spreadZ } of BEIER_HABITATS) {
    const center = world2.biomes[biome].waypoint;
    let placed = 0;
    for (let i = 0; i < 240 && placed < count; i++) {
      const angle = rng() * Math.PI * 2;
      const radial = Math.sqrt(rng());
      const x = center.x + Math.cos(angle) * radial * spreadX;
      const z = center.z + Math.sin(angle) * radial * spreadZ;
      if (biomeAt(x, z) !== biome || Math.hypot(x - world2.spawn.x, z - world2.spawn.z) < 1.95) continue;
      if (habitat === "reef" && Math.abs(x - pathCenterXAt(z)) < 0.52) continue;
      if (homes.some((home) => Math.hypot(x - home.x, z - home.z) < BEIER.homeSpacing)) continue;
      const y = maxSupportHeightAround(x, z, BEIER.radius, world2) + 0.018;
      if (y - supportHeightAt(x, z, world2) > 0.16 || !petVolumeIsClear(x, y, z, BEIER.radius, BEIER.height, obstacles)) continue;
      homes.push({
        habitat,
        x,
        y,
        z,
        height: 0.49 + rng() * 0.1,
        heading: Math.atan2(world2.spawn.x - x, world2.spawn.z - z) + (rng() - 0.5) * 0.94,
        phase: rng() * Math.PI * 2
      });
      placed++;
    }
    if (placed < count) throw new Error(`Beier habitat ${habitat} has only ${placed}/${count} clear sites`);
  }
  return homes;
}
var BeierMotion = class {
  home;
  radius = BEIER.radius;
  position;
  heading;
  pitch = 0;
  roll = 0;
  tuck = 0;
  retreating = false;
  hasApproached = false;
  phase;
  vx = 0;
  vz = 0;
  constructor(home) {
    this.home = home;
    this.position = { x: home.x, y: home.y, z: home.z };
    this.heading = home.heading;
    this.phase = home.phase;
  }
  update(hero, dt2, world2, obstacles, neighbors, companion) {
    if (dt2 <= 0) return;
    const pet = this.position;
    const awayX = pet.x - hero.x;
    const awayZ = pet.z - hero.z;
    const heroDistance = Math.hypot(awayX, awayZ, Math.max(0, Math.abs(pet.y - hero.y) - 0.55));
    if (!this.hasApproached && heroDistance >= BEIER.approach) return;
    this.hasApproached = true;
    this.retreating = heroDistance < (this.retreating ? BEIER.relax : BEIER.approach);
    this.tuck += ((this.retreating ? 1 : 0) - this.tuck) * damp(this.retreating ? 8 : 3.2, dt2);
    this.phase += dt2 * 0.59;
    let aimX = this.home.x + Math.cos(this.phase) * 0.43 - pet.x;
    let aimZ = this.home.z + Math.sin(this.phase * 0.83) * 0.33 - pet.z;
    let speed = BEIER.roamSpeed;
    if (this.retreating) {
      const away = heroDistance > 0.01 ? Math.atan2(awayX, awayZ) : this.home.heading + Math.PI;
      aimX = Math.sin(away);
      aimZ = Math.cos(away);
      speed = BEIER.retreatSpeed;
    }
    const gain = Math.min(1.8, speed / Math.max(1e-3, Math.hypot(aimX, aimZ)));
    this.vx += (aimX * gain - this.vx) * damp(5.5, dt2);
    this.vz += (aimZ * gain - this.vz) * damp(5.5, dt2);
    const travel = Math.hypot(this.vx, this.vz) * dt2;
    const angle = Math.atan2(this.vx, this.vz);
    let facing = this.home.heading + Math.sin(this.phase) * 0.36;
    for (const turn of STEER_TURNS) {
      const x = pet.x + Math.sin(angle + turn) * travel;
      const z = pet.z + Math.cos(angle + turn) * travel;
      if (Math.hypot(this.home.x - x, this.home.z - z) > BEIER.roamRadius) continue;
      if (neighbors.some((other) => other !== this && Math.hypot(x - other.position.x, z - other.position.z) < BEIER.radius * 2)) continue;
      if (companion && Math.abs(companion.y - pet.y) < BEIER.height && Math.hypot(x - companion.x, z - companion.z) < BEIER.radius + COMPANION.radius) continue;
      const y = maxSupportHeightAround(x, z, BEIER.radius, world2) + 0.018;
      if (Math.abs(y - pet.y) > travel * 0.72 + 1e-3 || !petVolumeIsClear(x, y, z, BEIER.radius, BEIER.height, obstacles)) continue;
      pet.x = x;
      pet.y = y;
      pet.z = z;
      if (this.retreating) facing = angle + turn;
      break;
    }
    this.heading += clamp(angleDelta(this.heading, facing) * damp(4.2, dt2), -2.7 * dt2, 2.7 * dt2);
    this.pitch = Math.sin(this.phase * 2.6) * (0.045 - this.tuck * 0.03) - this.tuck * 0.07;
    this.roll = Math.cos(this.phase * 2) * (0.06 - this.tuck * 0.044);
  }
};

// src/game/ocean-star-pets.test.ts
var world = buildOceanStarWorld();
var flatWorld = {
  ...world,
  terrainHeight: () => 0,
  colliders: [],
  steps: [],
  spawn: { x: 0, y: 0, z: 0, heading: Math.PI }
};
var dt = 1 / 60;
test("A61 companion bounds 3D follow distance and speed over ten continuous seconds", () => {
  const hero = new OceanStarWalker(flatWorld.spawn);
  const follow = new CompanionMotion(flatWorld, []);
  const distances = [];
  let peakHeroSpeed = 0;
  let maxStep = 0;
  let overlapFrames = 0;
  for (let frame = 0; frame < 600; frame++) {
    const prevHero = { x: hero.x, y: hero.y, z: hero.z };
    const prevPet = { ...follow.position };
    const yaw = follow.heading;
    const turning = frame >= 205 && frame < 245;
    const doublingBack = frame >= 245 && frame < 283;
    const moving = frame >= 24 && frame < 500;
    const moveY = doublingBack ? -0.88 : turning ? 0.2 : frame < 283 ? 0.9 : frame < 390 ? 0.7 : 0.27;
    hero.update(dt, {
      moveX: turning ? 0.98 : 0,
      moveY: moving ? moveY : 0,
      camYaw: 0,
      run: frame >= 118 && frame < 224,
      ascend: frame >= 305 && frame < 328 || frame >= 393 && frame < 448,
      descend: frame >= 341 && frame < 369 || frame >= 453 && frame < 520
    }, flatWorld);
    follow.update(hero, hero.heading, dt, hero.grounded);
    const { x, y, z } = follow.position;
    const gap = Math.hypot(x - hero.x, z - hero.z);
    distances.push(Math.hypot(gap, y - hero.y));
    if (gap - OCEAN_STAR.playerRadius - COMPANION.radius < 0.35) overlapFrames++;
    peakHeroSpeed = Math.max(peakHeroSpeed, Math.hypot(hero.x - prevHero.x, hero.y - prevHero.y, hero.z - prevHero.z) / dt);
    maxStep = Math.max(maxStep, Math.hypot(x - prevPet.x, y - prevPet.y, z - prevPet.z));
    assert.ok(Math.abs(angleDelta(yaw, follow.heading)) <= 4.8 * dt + 1e-8, `frame ${frame}: yaw stepped too far`);
  }
  const mean = distances.reduce((sum, distance) => sum + distance, 0) / distances.length;
  const deviation = Math.sqrt(distances.reduce((sum, distance) => sum + (distance - mean) ** 2, 0) / distances.length);
  const peakPetSpeed = maxStep / dt;
  assert.ok(deviation <= 0.25, `ten-second distance deviation: ${deviation}m`);
  assert.ok(peakPetSpeed <= peakHeroSpeed * 1.35 + 1e-8, `speed peaks: pet ${peakPetSpeed}m/s, hero ${peakHeroSpeed}m/s`);
  assert.ok(maxStep <= 0.5, `largest single-frame step: ${maxStep}m`);
  assert.equal(overlapFrames, 0, "frames with less than 0.35m clearance between the models");
});
test("short takeoff gives the companion its own delayed apex, followed by a steady idle hover", () => {
  const hero = new OceanStarWalker(flatWorld.spawn);
  const follow = new CompanionMotion(flatWorld, []);
  let heroPeak = { frame: 0, y: hero.y };
  let petPeak = { frame: 0, y: follow.position.y };
  const idleHeights = [];
  for (let frame = 0; frame < 280; frame++) {
    const before = { ...follow.position };
    hero.update(dt, {
      moveX: 0,
      moveY: frame < 72 ? 0.65 : 0,
      run: false,
      camYaw: 0,
      baseWalkSpeed: 2.15,
      ascend: frame >= 10 && frame < 34,
      descend: frame >= 45 && frame < 73
    }, flatWorld);
    follow.update(hero, hero.heading, dt, hero.grounded);
    const { x, y, z } = follow.position;
    if (hero.y > heroPeak.y) heroPeak = { frame, y: hero.y };
    if (y > petPeak.y) petPeak = { frame, y };
    if (frame === 72) assert.ok(Math.hypot(x - before.x, z - before.z) > 0.01, "coasts on releasing movement");
    if (frame > 140) {
      assert.ok(Math.hypot(x - before.x, z - before.z) < 2e-3, "settles horizontally");
      idleHeights.push(y);
    }
  }
  assert.ok(hero.grounded && heroPeak.y > 0.55);
  assert.ok(petPeak.frame > heroPeak.frame && petPeak.y - heroPeak.y > 0.32);
  const bob = Math.max(...idleHeights) - Math.min(...idleHeights);
  assert.ok(bob > 0.04 && bob < 0.08, `idle bob: ${bob}m`);
});
test("the companion keeps clearance along the sandstone stairs and the coral wall", () => {
  const obstacles = buildCameraObstacles(world);
  const stairPoint = (s) => terraceLocalToWorld(sandstoneTerraceCenterU(s), s);
  const stairTarget = stairPoint(9);
  const stairYaw = (hero) => Math.atan2(hero.x - stairTarget.x, hero.z - stairTarget.z);
  for (const route of [
    { start: stairPoint(-0.38), yaw: stairYaw, climb: 2 },
    { start: { x: 3.6, z: 7.4 }, yaw: () => -0.55, climb: 0 }
  ]) {
    const { x, z } = route.start;
    const start = { x, z, y: supportHeightAt(x, z, world), heading: Math.PI - route.yaw(route.start) };
    const hero = new OceanStarWalker(start);
    const follow = new CompanionMotion(world, obstacles);
    follow.reset(start, start.heading);
    for (let frame = 0; frame < 250; frame++) {
      hero.update(dt, { moveX: 0, moveY: 0.97, camYaw: route.yaw(hero), run: false, baseWalkSpeed: 2.15 }, world);
      follow.update(hero, hero.heading, dt, hero.grounded);
      const pet = follow.position;
      assert.ok(petVolumeIsClear(pet.x, pet.y, pet.z, COMPANION.radius, COMPANION.height, obstacles));
      assert.ok(pet.y >= maxSupportHeightAround(pet.x, pet.z, COMPANION.radius, world));
      const gap = Math.hypot(pet.x - hero.x, pet.z - hero.z);
      assert.ok(gap <= COMPANION.maxDistance && gap - OCEAN_STAR.playerRadius - COMPANION.radius >= 0.35);
    }
    if (route.climb) assert.ok(hero.y - start.y >= route.climb && follow.position.y - start.y >= route.climb);
  }
});
test("a boxed-in companion reserves clearance without jumping away from the player", () => {
  const wall = (x, z, halfX, halfZ) => ({
    kind: "box",
    id: "corridor-wall",
    isCollider: true,
    x,
    z,
    halfX,
    halfZ,
    radius: Math.hypot(halfX, halfZ),
    rotY: 0,
    minY: -1,
    maxY: 3
  });
  const obstacles = [wall(-1.32, -1, 0.68, 4), wall(1.32, -1, 0.68, 4), wall(0, -2.45, 0.64, 0.18)];
  const hero = { ...flatWorld.spawn };
  const follow = new CompanionMotion(flatWorld, obstacles);
  let constrainedFrames = 0;
  for (let i = 0; i < 100; i++) {
    const previous = { ...follow.position };
    hero.z -= 2.15 * dt;
    const allowed = follow.update(hero, hero.heading, dt);
    if (allowed) {
      Object.assign(hero, allowed);
      constrainedFrames++;
    }
    const { x, y, z } = follow.position;
    assert.ok(Math.hypot(x - hero.x, z - hero.z) - OCEAN_STAR.playerRadius - COMPANION.radius >= 0.35);
    assert.ok(Math.hypot(x - previous.x, y - previous.y, z - previous.z) <= 0.5);
    assert.ok(petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, obstacles));
  }
  assert.ok(constrainedFrames > 0 && hero.z < -0.4);
});
test("Beier populate three unequal habitat clusters on clear seabed", () => {
  const obstacles = buildCameraObstacles(world);
  const homes = buildBeierHomes(world, obstacles);
  const habitats = { reef: { biome: "core", count: 0 }, "coral-forest": { biome: "north", count: 0 }, "sand-flat": { biome: "south", count: 0 } };
  assert.deepEqual(homes, buildBeierHomes(world, obstacles));
  assert.ok(homes.length >= 10);
  for (const [index, home] of homes.entries()) {
    const habitat = habitats[home.habitat];
    habitat.count++;
    assert.equal(biomeAt(home.x, home.z), habitat.biome);
    const center = world.biomes[biomeAt(home.x, home.z)].waypoint;
    assert.ok(Math.hypot(home.x - center.x, home.z - center.z) < 3.6);
    assert.ok(petVolumeIsClear(home.x, home.y, home.z, BEIER.radius, BEIER.height, obstacles));
    assert.ok(homes.slice(index + 1).every((other) => Math.hypot(home.x - other.x, home.z - other.z) >= BEIER.homeSpacing));
  }
  assert.deepEqual(Object.values(habitats).map(({ count }) => count), [5, 3, 4]);
});
test("nearby players trigger a slow Beier retreat and the shell relaxes once they leave", () => {
  const pet = new BeierMotion({ x: 0, y: 0.018, z: 0, phase: 1, heading: 0, height: 0.54, habitat: "reef" });
  const hero = { x: 0, y: 2.7, z: -1.15 };
  const companion = { x: 20, y: 0, z: 20 };
  pet.update(hero, dt, flatWorld, [], [pet], companion);
  assert.equal(pet.retreating, false);
  hero.y = 0;
  for (let i = 0; i < 55; i++) {
    const previous = { ...pet.position };
    pet.update(hero, dt, flatWorld, [], [pet], companion);
    assert.equal(pet.retreating, true);
    assert.ok(Math.hypot(previous.x - pet.position.x, previous.z - pet.position.z) <= BEIER.retreatSpeed * dt + 1e-8);
  }
  assert.ok(pet.position.z > 0.3 && pet.tuck > 0.9);
  hero.z = -4;
  for (let i = 0; i < 120; i++) pet.update(hero, dt, flatWorld, [], [pet], companion);
  assert.equal(pet.retreating, false);
  assert.ok(pet.tuck < 0.01);
  assert.ok(Math.hypot(pet.position.x, pet.position.z) < BEIER.roamRadius);
});
