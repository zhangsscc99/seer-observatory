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
var BIOME_IDS = ["core", "north", "east", "south"];
var OCEAN_STAR_CAMERAS = {
  ref1Replica: {
    name: "ref1-replica",
    label: "REF1 \u590D\u523B\u673A\u4F4D",
    pos: { x: 0.22, y: 2.48, z: 14.95 },
    lookAt: { x: 0.15, y: 2.74, z: -8.5 },
    fov: 40
  },
  freePlay: {
    fovLandscape: 39,
    fovPortrait: 54,
    distLandscape: 8.15,
    distPortrait: 5.6,
    defaultPitch: 0.09,
    eyeHeightOffset: 1.52,
    lookHeightOffset: 2.46,
    lookAheadDist: 10.5
  }
};
var OCEAN_STAR = {
  id: "ocean-star",
  title: "\u6D77\u6D0B\u661F \xB7 \u73CA\u745A\u6D45\u6EE9",
  spawn: { x: 0.25, y: 0, z: 6, heading: Math.PI },
  playerRadius: 0.42,
  playerHeight: 1.35,
  /** Scaled visible hero mesh height in Ocean Star (matches playerHeight & 18–25% REF1 framing) */
  heroVisualHeight: 1.28,
  walkSpeed: 4.8,
  runSpeed: 7.4,
  maxStepHeight: 0.45,
  maxWalkableSlopeDeg: 12,
  minSafeY: -0.3,
  /** Outer evaluation box for flood-fill leak detection (must never be reached) */
  enclosureBox: { minX: -20, maxX: 21, minZ: -21, maxZ: 22 },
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
function circularHueDiffDeg(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
var CORE_PRIMARY_RGB = { r: 108, g: 224, b: 238 };
var NORTH_PRIMARY_RGB = { r: 196, g: 82, b: 172 };
var EAST_PRIMARY_RGB = { r: 44, g: 72, b: 156 };
var SOUTH_PRIMARY_RGB = { r: 204, g: 158, b: 58 };
var BIOME_SPECS = {
  core: {
    id: "core",
    nameZh: "\u6838\u5FC3\u6D45\u6EE9",
    subtitleZh: "\u6696\u767D\u6C99 + \u9752\u84DD \xB7 \u6700\u4EAE\u6D45\u6C34\u73CA\u745A\u9053",
    waypoint: { x: 0.2, z: 2 },
    camera: {
      name: "biome-core",
      label: "\u751F\u6001\u5E26 1 \xB7 \u6838\u5FC3\u6D45\u6EE9",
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
    fogColorHex: 1865932,
    fogMidHex: 1999064,
    fogFarHex: 1463986,
    heightFogHex: 1401024,
    fogDensityMul: 0.96,
    lightIntensity: 1.18,
    sunColorHex: 16775404,
    hemiSkyHex: 5430527,
    hemiGroundHex: 2510460,
    hemiIntensity: 1.22,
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
    fogColorHex: 10240692,
    fogMidHex: 11423430,
    fogFarHex: 7744660,
    heightFogHex: 9583790,
    fogDensityMul: 1.16,
    lightIntensity: 0.78,
    sunColorHex: 16769272,
    hemiSkyHex: 16753916,
    hemiGroundHex: 9320616,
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
    fogColorHex: 789064,
    fogMidHex: 1314916,
    fogFarHex: 460340,
    heightFogHex: 723264,
    fogDensityMul: 1.78,
    lightIntensity: 0.24,
    sunColorHex: 7761151,
    hemiSkyHex: 2891960,
    hemiGroundHex: 394540,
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
    fogColorHex: 6065290,
    fogMidHex: 7249046,
    fogFarHex: 4353654,
    heightFogHex: 6984328,
    fogDensityMul: 0.78,
    lightIntensity: 0.88,
    sunColorHex: 16767102,
    hemiSkyHex: 9357498,
    hemiGroundHex: 7755808,
    hemiIntensity: 0.78,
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
function coralBreathIntensityAt(timeSec, phaseOffset = 0, spec = CORAL_PULSE_SPEC) {
  const mid = (spec.minIntensity + spec.maxIntensity) * 0.5;
  const amp = (spec.maxIntensity - spec.minIntensity) * 0.5;
  const omega = Math.PI * 2 / Math.max(0.1, spec.periodSec);
  return clamp(mid + Math.sin(timeSec * omega + phaseOffset) * amp, spec.minIntensity, spec.maxIntensity);
}
function waterDepthBandAt(worldY, waterSurfaceY = 16.5) {
  const depth = Math.max(0, waterSurfaceY - worldY);
  for (const band of WATER_DEPTH_BANDS) {
    if (depth < band.maxDepthM) return band;
  }
  return WATER_DEPTH_BANDS[WATER_DEPTH_BANDS.length - 1];
}
function evaluateFishLoopPos(school, fishIndex, timeSec) {
  const frac = fishIndex / Math.max(1, school.count);
  const baseAngle = frac * Math.PI * 2;
  const radialJitter = 0.84 + fishIndex * 37 % 10 * 0.032;
  const yOffset = (fishIndex * 53 % 11 / 10 - 0.5) * 1.05;
  const ang = timeSec * school.angularSpeed + baseAngle;
  return {
    x: school.center.x + Math.cos(ang) * school.radiusX * radialJitter,
    y: school.center.y + yOffset + Math.sin(timeSec * 1.2 + baseAngle * 2) * school.bobAmp,
    z: school.center.z + Math.sin(ang) * school.radiusZ * radialJitter
  };
}
function evaluateFishScatterOffset(fishPos, heroPos, scatterRadius, scatterStrength) {
  const dx = fishPos.x - heroPos.x;
  const dy = fishPos.y - (heroPos.y + 0.8);
  const dz = fishPos.z - heroPos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= scatterRadius || scatterRadius <= 1e-4) {
    return { x: 0, y: 0, z: 0 };
  }
  const t = 1 - dist / scatterRadius;
  const smooth = t * t * (3 - 2 * t);
  const hLen = Math.hypot(dx, dz);
  const nx = hLen > 1e-4 ? dx / hLen : 1;
  const nz = hLen > 1e-4 ? dz / hLen : 0;
  const mag = smooth * scatterStrength;
  return {
    x: nx * mag,
    y: smooth * scatterStrength * 0.42,
    z: nz * mag
  };
}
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
function rawTerrainHeightAt(x, z) {
  const pathCenter = pathCenterXAt(z);
  const pathDist = Math.abs(x - pathCenter);
  const pathMask = 1 - smoothstep(1.2, 5.4, pathDist);
  const macroDune = fbm2D(x * 0.082 + 3.1, z * 0.082 - 1.7, 3) * 0.34;
  const channelBank = smoothstep(1.6, 5.8, pathDist) * (1 - smoothstep(7.5, 13, pathDist)) * 0.16;
  const mesoDrift = fbm2D(x * 0.23 - 5.4, z * 0.21 + 2.8, 3) * 0.115;
  const scourPocket = fbm2D(x * 0.42 + 8.1, z * 0.38 - 4.6, 2) * 0.045;
  const southPlainMask = smoothstep(6.2, 10.2, z);
  const flowPhase = ((x - pathCenter * 0.32) * SEABED_CURRENT_DIR.x + z * SEABED_CURRENT_DIR.z) * 2.45 + fbm2D(x * 0.26 + 1.5, z * 0.26 - 2.3, 2) * 1.45;
  const sandRipple = (Math.sin(flowPhase) + 0.28 * Math.sin(flowPhase * 2 - 0.55)) * 0.026 * (0.45 + 0.55 * pathMask + 1.05 * southPlainMask);
  const swaleDip = -0.14 * pathMask * (1 - southPlainMask * 0.65);
  const northIncline = (1 - smoothstep(-14.5, -2, z)) * 0.3;
  const eastIncline = smoothstep(2.6, 12.5, x) * 0.26;
  const westShelf = (1 - smoothstep(-11.5, -3.8, x)) * 0.28;
  const nx = (x - 0.5) / 14.2;
  const nz = (z - 0.8) / 14.8;
  const radial = Math.hypot(nx, nz);
  const southSightlineWindow = smoothstep(5.5, 9.5, z) * (1 - smoothstep(6.2, 10.8, Math.abs(x - 0.2)));
  const rimFactor = smoothstep(0.95, 1.65, radial) * (1 - southSightlineWindow * 0.88);
  const rimHeight = rimFactor * (2.6 + fbm2D(x * 0.12 + 9.2, z * 0.12 - 4.1, 3) * 0.75);
  const farNorthRise = (1 - smoothstep(-28, -14.5, z)) * (2.8 + Math.max(0, fbm2D(x * 0.09, z * 0.09, 3)) * 1.4);
  const playableCore = 0.16 + (macroDune + mesoDrift + scourPocket) * (1 - 0.34 * pathMask) + channelBank + sandRipple + swaleDip + northIncline + eastIncline * 0.78 + westShelf * 0.72;
  return Math.max(0.01, playableCore + rimHeight + farNorthRise);
}
function terrainHeightAt(x, z) {
  const e = 0.55;
  const c = rawTerrainHeightAt(x, z);
  const n1 = rawTerrainHeightAt(x + e, z);
  const n2 = rawTerrainHeightAt(x - e, z);
  const n3 = rawTerrainHeightAt(x, z + e);
  const n4 = rawTerrainHeightAt(x, z - e);
  return Math.max(0.01, c * 0.44 + (n1 + n2 + n3 + n4) * 0.14);
}
function terrainSlopeAt(x, z) {
  const d = 0.35;
  const dhdx = (terrainHeightAt(x + d, z) - terrainHeightAt(x - d, z)) / (2 * d);
  const dhdz = (terrainHeightAt(x, z + d) - terrainHeightAt(x, z - d)) / (2 * d);
  return Math.atan(Math.hypot(dhdx, dhdz)) * 180 / Math.PI;
}
function terrainMaterialWeightsAt(x, z) {
  const y = terrainHeightAt(x, z);
  const slopeDeg = terrainSlopeAt(x, z);
  const macro = fbm2D(x * 0.14 + 11.3, z * 0.14 - 7.1, 2);
  const pathDist = Math.abs(x - pathCenterXAt(z));
  const pathWet = 1 - smoothstep(1.8, 5.6, pathDist);
  const rockSlope = smoothstep(11, 21, slopeDeg);
  const rockHeight = smoothstep(0.95, 2.25, y + macro * 0.2);
  let rock = clamp(Math.max(rockSlope, rockHeight * 0.95), 0, 1);
  const terraceProximity = 1 - smoothstep(3.2, 9.2, Math.hypot(x - 6.8, z + 7.2));
  const caveProximity = 1 - smoothstep(3, 8.2, Math.hypot(x - 9.8, z + 1.8));
  const slopeSandstone = smoothstep(5.5, 12.5, slopeDeg) * (1 - rock * 0.7);
  const heightSandstone = smoothstep(0.36, 0.92, y + macro * 0.12) * (1 - rock);
  let sandstone = clamp(
    Math.max(heightSandstone * 0.72, slopeSandstone * 0.8, terraceProximity * 0.62, caveProximity * 0.45),
    0,
    1 - rock
  );
  const sandBudget = Math.max(0, 1 - rock - sandstone);
  const wetness = clamp(
    (1 - smoothstep(0.08, 0.34, y)) * 0.65 + pathWet * 0.45 + macro * 0.18,
    0.12,
    0.92
  );
  const wetSand = sandBudget * wetness;
  const sand = sandBudget * (1 - wetness);
  const sum = sand + wetSand + sandstone + rock;
  if (sum <= 1e-6) return { sand: 0.5, wetSand: 0.5, sandstone: 0, rock: 0 };
  return {
    sand: sand / sum,
    wetSand: wetSand / sum,
    sandstone: sandstone / sum,
    rock: rock / sum
  };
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
  const wSouthRaw = smoothstep(6.5, 9.2, z + wobble * 0.65);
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
function isOnWalkStep(x, z, world2) {
  for (const st of world2.steps) {
    if (pointInOrientedBox(x, z, st.cx, st.cz, st.halfX, st.halfZ, st.rotY, 0.08)) {
      return true;
    }
  }
  return false;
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
    const full = {
      ...p,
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
      pos: { x: 7.4, y: 0, z: -9.8 },
      rotY: -0.44,
      scale: { x: 1, y: 1, z: 1 },
      size: { x: 9.6, y: 6.4, z: 10.4 }
    },
    "anchor-sandstone-terrace"
  );
  steps.push(
    { id: "step-terrace-1", tag: "terrace-step", cx: 5.2, cz: -7, halfX: 2.6, halfZ: 1.4, rotY: -0.44, topY: 0.42 },
    { id: "step-terrace-2", tag: "terrace-step", cx: 6.1, cz: -8.3, halfX: 2.5, halfZ: 1.3, rotY: -0.44, topY: 0.78 },
    { id: "step-terrace-3", tag: "terrace-step", cx: 7, cz: -9.6, halfX: 2.4, halfZ: 1.3, rotY: -0.44, topY: 1.14 }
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
  const perimeterRocks = [
    // North-west wall (between pitted-cliff and orange-coral)
    { x: -9.8, z: -8.2, sx: 3.4, sy: 2.8, sz: 3.2, rotY: 0.3, blue: true },
    { x: -7.2, z: -10.4, sx: 3.6, sy: 2.5, sz: 3, rotY: -0.4, blue: true },
    { x: -4.4, z: -12, sx: 3.2, sy: 2.1, sz: 2.6, rotY: 0.5 },
    // North-center bridge (behind orange-coral to sandstone-terrace)
    { x: 1.4, z: -13.2, sx: 3, sy: 2.2, sz: 2.6, rotY: -0.3 },
    // East-north gap (between sandstone-terrace and cave-opening)
    { x: 11.4, z: -8.6, sx: 3.6, sy: 3, sz: 3.4, rotY: 0.4, blue: true },
    // East-south wall (south of cave-opening down to South Sand Plain rim)
    { x: 11.6, z: 4.8, sx: 3.4, sy: 2.2, sz: 3.2, rotY: -0.5 },
    { x: 10.6, z: 8.2, sx: 3.2, sy: 1.75, sz: 2.9, rotY: 0.25 },
    { x: 9.6, z: 11.6, sx: 3.2, sy: 1.35, sz: 2.8, rotY: -0.2 },
    { x: 8.2, z: 14.8, sx: 3.3, sy: 1.05, sz: 2.8, rotY: 0.35 },
    // South Sand Plain outer coastal rim (low & pushed back to z=16.8..17.6 for an expansive open golden dune plain!)
    { x: 5.2, z: 16.8, sx: 3.2, sy: 0.62, sz: 2.5, rotY: -0.32 },
    { x: 1.8, z: 17.6, sx: 3.2, sy: 0.54, sz: 2.5, rotY: 0.18 },
    { x: -1.8, z: 17.6, sx: 3.2, sy: 0.54, sz: 2.5, rotY: -0.35 },
    { x: -5.2, z: 16.6, sx: 3.2, sy: 0.64, sz: 2.6, rotY: 0.42 },
    { x: -8, z: 14.4, sx: 3.2, sy: 1.05, sz: 2.8, rotY: 0.5 },
    { x: -9.2, z: 10.8, sx: 3.2, sy: 1.65, sz: 2.9, rotY: 0.28 },
    { x: -9.6, z: 7, sx: 3.2, sy: 2.3, sz: 2.9, rotY: -0.2, blue: true }
  ];
  for (let i = 0; i < perimeterRocks.length; i++) {
    const r = perimeterRocks[i];
    const y = terrainHeightAt(r.x, r.z) - 0.15;
    const p = addPlacement({
      name: `perimeter-rock-${i + 1}`,
      kind: r.blue ? "boulder-blue" : "boulder-grey",
      variant: i % 6,
      role: "solid",
      pos: { x: r.x, y, z: r.z },
      rotY: r.rotY,
      scale: { x: r.sx, y: r.sy, z: r.sz },
      size: { x: r.sx * 1.6, y: r.sy * 1.2, z: r.sz * 1.6 }
    });
    addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.78, -1, y + r.sy * 1.4 + 1.5);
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
      addCyl(p.id, r.x, r.z, Math.max(r.sx, r.sz) * 0.68, -0.5, y + r.sy * 1.2 + 0.5);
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
        { x: -2.2, z: 6.2, scale: 0.92 },
        { x: 0.6, z: 6.4, scale: 0.88 },
        { x: 3.2, z: 5.8, scale: 0.92 },
        { x: 4.2, z: 5.1, scale: 0.82 },
        { x: 4, z: 2.6, scale: 0.86 },
        { x: 4.4, z: -1.8, scale: 0.84 }
      ]
    },
    {
      id: "seagrass-band-north",
      biome: "north",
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
    }
  ];
  const fishSchools = [
    {
      id: "fish-loop-core",
      biome: "core",
      center: { x: -1.4, y: 2.8, z: -1.2 },
      radiusX: 3.8,
      radiusZ: 2.6,
      angularSpeed: 0.24,
      count: 12,
      scatterRadius: 4.5,
      scatterStrength: 2.4,
      scaleRange: [0.58, 0.98],
      bobAmp: 0.16
    },
    {
      id: "fish-loop-north",
      biome: "north",
      center: { x: -3.4, y: 6.4, z: -12.6 },
      radiusX: 4.6,
      radiusZ: 2.2,
      angularSpeed: -0.19,
      count: 12,
      scatterRadius: 4.8,
      scatterStrength: 2.6,
      scaleRange: [0.64, 1.12],
      bobAmp: 0.2
    },
    {
      id: "fish-loop-east",
      biome: "east",
      center: { x: 7.4, y: 4.6, z: -1.8 },
      radiusX: 2.4,
      radiusZ: 4,
      angularSpeed: 0.21,
      count: 10,
      scatterRadius: 4.6,
      scatterStrength: 2.5,
      scaleRange: [0.56, 0.96],
      bobAmp: 0.18
    }
  ];
  const bubbleColumns = bubbleSources.map((s) => ({
    x: s.x,
    z: s.z,
    minY: s.y,
    spanY: s.spanY,
    count: s.count
  }));
  const ecology = {
    fishSchools,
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
    moteCount: 200
  };
  const spawnY = supportHeightAt(OCEAN_STAR.spawn.x, OCEAN_STAR.spawn.z, {
    placements,
    colliders,
    steps,
    anchors,
    spawn: OCEAN_STAR.spawn,
    atmosphere,
    ecology,
    biomes: BIOME_SPECS
  });
  return {
    placements,
    colliders,
    steps,
    anchors,
    spawn: { ...OCEAN_STAR.spawn, y: spawnY },
    atmosphere,
    ecology,
    biomes: BIOME_SPECS
  };
}
function vecSub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function vecCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  };
}
function vecDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function vecNorm(a) {
  const len = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}
function projectPointToCamera(point, camPos, camLookAt, fovDeg, aspect = 16 / 9) {
  const fwd = vecNorm(vecSub(camLookAt, camPos));
  const worldUp = { x: 0, y: 1, z: 0 };
  const right = vecNorm(vecCross(fwd, worldUp));
  const up = vecCross(right, fwd);
  const rel = vecSub(point, camPos);
  const depth = vecDot(rel, fwd);
  if (depth <= 0.12) {
    return { ndcX: 0, ndcY: 0, depth, inFront: false };
  }
  const halfH = Math.tan(fovDeg * Math.PI / 180 * 0.5) * depth;
  const halfW = halfH * aspect;
  const ndcX = vecDot(rel, right) / Math.max(1e-6, halfW);
  const ndcY = vecDot(rel, up) / Math.max(1e-6, halfH);
  return { ndcX, ndcY, depth, inFront: true };
}
function estimateHeroScreenHeightFraction(camPos, camLookAt, fovDeg, heroPos, heroHeight = OCEAN_STAR.heroVisualHeight, aspect = 16 / 9) {
  const foot = projectPointToCamera(heroPos, camPos, camLookAt, fovDeg, aspect);
  const head = projectPointToCamera(
    { x: heroPos.x, y: heroPos.y + heroHeight, z: heroPos.z },
    camPos,
    camLookAt,
    fovDeg,
    aspect
  );
  if (!foot.inFront || !head.inFront) return 0;
  return Math.abs(head.ndcY - foot.ndcY) * 0.5;
}
function countPlacementsInFrustum(placements, camPos, camLookAt, fovDeg, aspect = 16 / 9) {
  let visibleCount = 0;
  const visibleAnchors = [];
  for (const p of placements) {
    const center = {
      x: p.pos.x,
      y: p.pos.y + p.size.y * 0.45,
      z: p.pos.z
    };
    const proj = projectPointToCamera(center, camPos, camLookAt, fovDeg, aspect);
    if (!proj.inFront || proj.depth > 120) continue;
    const halfH = Math.tan(fovDeg * Math.PI / 180 * 0.5) * proj.depth;
    const halfW = halfH * aspect;
    const padX = p.size.x * 0.5 / Math.max(1e-4, halfW);
    const padY = p.size.y * 0.5 / Math.max(1e-4, halfH);
    const inside = Math.abs(proj.ndcX) <= 1 + padX && Math.abs(proj.ndcY) <= 1 + padY;
    if (inside) {
      visibleCount++;
      if (p.anchor) visibleAnchors.push(p.anchor);
    }
  }
  return { visibleCount, visibleAnchors };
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
  biome = "core";
  stepAccum = 0;
  constructor(spawn) {
    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;
    this.heading = spawn.heading;
    this.zone = zoneAt(this.x, this.z);
    this.biome = biomeAt(this.x, this.z);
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
    this.biome = biomeAt(this.x, this.z);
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
    this.biome = biomeAt(this.x, this.z);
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
  let maxWalkableSlopeDeg = 0;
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
    const x = cellX(c);
    const z = cellZ(r);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (!isOnWalkStep(x, z, world2)) {
      const sl = terrainSlopeAt(x, z);
      if (sl > maxWalkableSlopeDeg) maxWalkableSlopeDeg = sl;
    }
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
    maxWalkableSlopeDeg,
    escapedEnclosureCount: escaped,
    mainChannelMinClearWidthM: mainChannelMinClearWidthM === Infinity ? 0 : mainChannelMinClearWidthM,
    zonesReachable
  };
}
function analyzeBiomeMetrics(world2, cellSize = 0.5) {
  const box = OCEAN_STAR.enclosureBox;
  const cols = Math.floor((box.maxX - box.minX) / cellSize) + 1;
  const rows = Math.floor((box.maxZ - box.minZ) / cellSize) + 1;
  const cellX = (c) => box.minX + c * cellSize;
  const cellZ = (r) => box.minZ + r * cellSize;
  const idx = (c, r) => r * cols + c;
  const walkable = new Uint8Array(cols * rows);
  const heights = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const z = cellZ(r);
    for (let c = 0; c < cols; c++) {
      const x = cellX(c);
      const y = supportHeightAt(x, z, world2);
      heights[idx(c, r)] = y;
      if (!overlapsCollider(x, z, y, OCEAN_STAR.playerRadius, world2)) {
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
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];
  let head = 0;
  while (head < queue.length) {
    const c = queue[head++];
    const r = queue[head++];
    const y = heights[idx(c, r)];
    for (const [dc, dr] of dirs) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const ni = idx(nc, nr);
      if (visited[ni] || !walkable[ni]) continue;
      if (Math.abs(heights[ni] - y) <= OCEAN_STAR.maxStepHeight) {
        visited[ni] = 1;
        queue.push(nc, nr);
      }
    }
  }
  const areaByBiome = { core: 0, north: 0, east: 0, south: 0 };
  const cellArea = cellSize * cellSize;
  for (let r = 0; r < rows; r++) {
    const z = cellZ(r);
    for (let c = 0; c < cols; c++) {
      if (visited[idx(c, r)]) {
        areaByBiome[biomeAt(cellX(c), z)] += cellArea;
      }
    }
  }
  const decoByBiome = { core: 0, north: 0, east: 0, south: 0 };
  const totalByBiome = { core: 0, north: 0, east: 0, south: 0 };
  for (const p of world2.placements) {
    if (p.role === "backdrop") continue;
    const b = p.biome ?? biomeAt(p.pos.x, p.pos.z);
    totalByBiome[b]++;
    if (p.role === "deco") decoByBiome[b]++;
  }
  const biomes = {};
  for (const id of BIOME_IDS) {
    const spec = BIOME_SPECS[id];
    const wc = clamp(Math.round((spec.waypoint.x - box.minX) / cellSize), 0, cols - 1);
    const wr = clamp(Math.round((spec.waypoint.z - box.minZ) / cellSize), 0, rows - 1);
    const area = areaByBiome[id];
    const deco = decoByBiome[id];
    biomes[id] = {
      id,
      walkableAreaM2: Number(area.toFixed(2)),
      decoCount: deco,
      totalPlacementCount: totalByBiome[id],
      scatterDensityPerM2: area > 1e-4 ? Number((deco / area).toFixed(3)) : 0,
      reachable: visited[idx(wc, wr)] === 1,
      primaryHueDeg: spec.primaryHueDeg,
      targetLuma: spec.targetLuma,
      groundRoughness: spec.groundRoughness,
      lightIntensity: spec.lightIntensity,
      godRayBoost: spec.godRayBoost
    };
  }
  let minPairwiseHueDiffDeg = Infinity;
  let minPairwiseLumaDiff = Infinity;
  for (let i = 0; i < BIOME_IDS.length; i++) {
    for (let j = i + 1; j < BIOME_IDS.length; j++) {
      const a = BIOME_SPECS[BIOME_IDS[i]];
      const b = BIOME_SPECS[BIOME_IDS[j]];
      const dh = circularHueDiffDeg(a.primaryHueDeg, b.primaryHueDeg);
      const dl = Math.abs(a.targetLuma - b.targetLuma);
      if (dh < minPairwiseHueDiffDeg) minPairwiseHueDiffDeg = dh;
      if (dl < minPairwiseLumaDiff) minPairwiseLumaDiff = dl;
    }
  }
  return {
    biomes,
    minPairwiseHueDiffDeg: Number(minPairwiseHueDiffDeg.toFixed(2)),
    minPairwiseLumaDiff: Number(minPairwiseLumaDiff.toFixed(2))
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
test("ocean-star true heightfield has walkable slope <= 12 deg and 4 blended terrain material layers", () => {
  assert.ok(
    report.maxWalkableSlopeDeg <= OCEAN_STAR.maxWalkableSlopeDeg + 1e-6,
    `maxWalkableSlopeDeg ${report.maxWalkableSlopeDeg.toFixed(2)}\xB0 > ${OCEAN_STAR.maxWalkableSlopeDeg}\xB0`
  );
  const hCenter = terrainHeightAt(0, 2);
  const hOuter = terrainHeightAt(-14, -14);
  assert.ok(hOuter - hCenter > 0.6, `terrain lacks outer rim relief: center=${hCenter}, outer=${hOuter}`);
  const samples = [
    terrainMaterialWeightsAt(0, 2),
    terrainMaterialWeightsAt(-3.2, 4.2),
    terrainMaterialWeightsAt(6.4, -6.5),
    terrainMaterialWeightsAt(-14, -14)
  ];
  let maxSand = 0;
  let maxWet = 0;
  let maxStone = 0;
  let maxRock = 0;
  for (const w of samples) {
    const sum = w.sand + w.wetSand + w.sandstone + w.rock;
    assert.ok(Math.abs(sum - 1) < 1e-5, `terrain weights do not sum to 1: ${sum}`);
    maxSand = Math.max(maxSand, w.sand);
    maxWet = Math.max(maxWet, w.wetSand);
    maxStone = Math.max(maxStone, w.sandstone);
    maxRock = Math.max(maxRock, w.rock);
  }
  assert.ok(maxSand > 0.15, `sand layer under-represented: ${maxSand}`);
  assert.ok(maxWet > 0.25, `wetSand layer under-represented: ${maxWet}`);
  assert.ok(maxStone > 0.25, `sandstone layer under-represented: ${maxStone}`);
  assert.ok(maxRock > 0.45, `rock layer under-represented: ${maxRock}`);
});
test("ocean-star layout scatter delivers >= 150 on-screen elements with all 8 REF1 anchors visible", () => {
  assert.ok(world.placements.length >= 200, `total placements ${world.placements.length} < 200`);
  const refCam = OCEAN_STAR_CAMERAS.ref1Replica;
  const vis = countPlacementsInFrustum(world.placements, refCam.pos, refCam.lookAt, refCam.fov, 16 / 9);
  assert.ok(vis.visibleCount >= 150, `visible placements in REF1 camera ${vis.visibleCount} < 150`);
  for (const name of REQUIRED_ANCHORS) {
    assert.ok(vis.visibleAnchors.includes(name), `anchor "${name}" not visible in REF1 replica camera`);
  }
  const kinds = new Set(world.placements.map((p) => p.kind));
  for (const reqKind of ["grass-tuft", "seagrass-blade", "small-coral", "pebble", "seashell", "mushroom-cluster", "crystal-cluster"]) {
    assert.ok(kinds.has(reqKind), `missing required scatter kind "${reqKind}" in layout data`);
  }
  assert.ok(world.atmosphere.bubbleCount >= 60, `bubbleCount ${world.atmosphere.bubbleCount} < 60`);
  assert.ok(world.atmosphere.moteCount >= 150, `moteCount ${world.atmosphere.moteCount} < 150`);
});
test("ocean-star REF1 replica & free-play cameras use FOV 35-40 deg, low upward tilt, and hero 18-25% height", () => {
  const refCam = OCEAN_STAR_CAMERAS.ref1Replica;
  const fp = OCEAN_STAR_CAMERAS.freePlay;
  assert.ok(refCam.fov >= 35 && refCam.fov <= 40, `REF1 FOV ${refCam.fov} outside 35..40`);
  assert.ok(fp.fovLandscape >= 35 && fp.fovLandscape <= 40, `free-play FOV ${fp.fovLandscape} outside 35..40`);
  assert.ok(refCam.lookAt.y > refCam.pos.y, `REF1 camera must tilt gently upward (${refCam.pos.y} -> ${refCam.lookAt.y})`);
  const heroFracRef = estimateHeroScreenHeightFraction(
    refCam.pos,
    refCam.lookAt,
    refCam.fov,
    world.spawn,
    OCEAN_STAR.heroVisualHeight,
    16 / 9
  );
  assert.ok(
    heroFracRef >= 0.18 && heroFracRef <= 0.25,
    `REF1 hero screen height ${(heroFracRef * 100).toFixed(1)}% outside 18..25%`
  );
  const fpPos = {
    x: world.spawn.x,
    y: world.spawn.y + fp.eyeHeightOffset + Math.sin(fp.defaultPitch) * fp.distLandscape,
    z: world.spawn.z + Math.cos(fp.defaultPitch) * fp.distLandscape
  };
  const fpLook = {
    x: world.spawn.x,
    y: world.spawn.y + fp.lookHeightOffset,
    z: world.spawn.z - fp.lookAheadDist
  };
  const heroFracFree = estimateHeroScreenHeightFraction(
    fpPos,
    fpLook,
    fp.fovLandscape,
    world.spawn,
    OCEAN_STAR.heroVisualHeight,
    844 / 390
  );
  assert.ok(
    heroFracFree >= 0.18 && heroFracFree <= 0.25,
    `free-play hero screen height ${(heroFracFree * 100).toFixed(1)}% outside 18..25%`
  );
});
test("CC0 third-party PBR textures, shell model, total public/models <= 40MB, and THIRD_PARTY_NOTICES.md are registered", () => {
  const texDir = path.resolve(process.cwd(), "public/textures/oceanstar");
  for (const base of ["coast_sand_01", "coral_ground_02", "mossy_sandstone", "coast_land_rocks_01"]) {
    for (const map of ["diff", "nor"]) {
      const f = path.join(texDir, `${base}_${map}.webp`);
      assert.equal(existsSync(f), true, `missing CC0 terrain texture: ${f}`);
      assert.ok(statSync(f).size > 1e3, `empty CC0 terrain texture: ${f}`);
    }
  }
  const shellPath = path.resolve(process.cwd(), "public/models/cc0/lambis_shell.glb");
  assert.equal(existsSync(shellPath), true, "missing CC0 lambis_shell.glb");
  assert.ok(statSync(shellPath).size > 1e4, "lambis_shell.glb unexpectedly small");
  const modelsRoot = path.resolve(process.cwd(), "public/models");
  let totalModelBytes = 0;
  const walkBytes = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkBytes(full);
      else totalModelBytes += statSync(full).size;
    }
  };
  walkBytes(modelsRoot);
  assert.ok(
    totalModelBytes <= 40 * 1024 * 1024,
    `public/models total ${(totalModelBytes / 1024 / 1024).toFixed(2)}MB > 40MB`
  );
  const noticesPath = path.resolve(process.cwd(), "THIRD_PARTY_NOTICES.md");
  assert.equal(existsSync(noticesPath), true, "missing THIRD_PARTY_NOTICES.md");
  const notices = readFileSync(noticesPath, "utf8");
  for (const token of [
    "coast_sand_01",
    "coral_ground_02",
    "mossy_sandstone",
    "coast_land_rocks_01",
    "lambis_shell",
    "CC0",
    "https://polyhaven.com/a/",
    "web3A",
    "fogRig.ts",
    "contactShadow.ts",
    "distantMountains.ts",
    "pondWater.ts"
  ]) {
    assert.ok(notices.includes(token), `THIRD_PARTY_NOTICES.md missing "${token}"`);
  }
  assert.equal(
    existsSync(path.resolve(process.cwd(), "assets-src/third-party/polyhaven/LICENSE-CC0.txt")),
    true,
    "missing assets-src/third-party/polyhaven/LICENSE-CC0.txt"
  );
});
test("6-ladder LOOK-PROMPTS methodology is enforced via dispatch template, look-round runner, and CI checker", () => {
  const root = process.cwd();
  const dispatchPath = path.resolve(root, "docs/templates/LOOK-ROUND-DISPATCH.md");
  const runnerPath = path.resolve(root, "scripts/look-round.mjs");
  const checkerPath = path.resolve(root, "scripts/check-look-workflow.mjs");
  const promptsPath = path.resolve(root, "docs/OCEAN-STAR-LOOK-PROMPTS.md");
  assert.equal(existsSync(dispatchPath), true, "missing docs/templates/LOOK-ROUND-DISPATCH.md");
  assert.equal(existsSync(runnerPath), true, "missing scripts/look-round.mjs");
  assert.equal(existsSync(checkerPath), true, "missing scripts/check-look-workflow.mjs");
  assert.equal(existsSync(promptsPath), true, "missing docs/OCEAN-STAR-LOOK-PROMPTS.md");
  const dispatch = readFileSync(dispatchPath, "utf8");
  for (const tok of ["L1", "L2", "L3", "L4", "L5", "L6", "REF5", "REF6", "BEFORE", "AFTER", "scripts/look-round.mjs"]) {
    assert.ok(dispatch.includes(tok), `LOOK-ROUND-DISPATCH.md missing "${tok}"`);
  }
  const runner = readFileSync(runnerPath, "utf8");
  for (const gate of ["tsc", "build-tests.sh", "src/game/", "shoot-ocean-star.mjs", "e2e/smoke.mjs", "measure-look.mjs"]) {
    assert.ok(runner.includes(gate), `scripts/look-round.mjs missing mandatory gate "${gate}"`);
  }
});
test("MAP-PLAN \xA71: 4 biomes have >=20 deg hue diff, >=15 luma diff, distinct roughness/fog/light, and density order", () => {
  const biomeReport = analyzeBiomeMetrics(world, 0.5);
  for (const id of BIOME_IDS) {
    const spec = BIOME_SPECS[id];
    const m = biomeReport.biomes[id];
    assert.ok(m, `missing biome metrics for "${id}"`);
    assert.equal(m.reachable, true, `biome "${id}" waypoint must be reachable from spawn`);
    assert.ok(m.walkableAreaM2 >= 25, `biome "${id}" walkable area too small: ${m.walkableAreaM2}m\xB2`);
    assert.equal(biomeAt(spec.waypoint.x, spec.waypoint.z), id, `waypoint for "${id}" must resolve to "${id}"`);
    const bw = biomeWeightsAt(spec.waypoint.x, spec.waypoint.z);
    const sum = bw.core + bw.north + bw.east + bw.south;
    assert.ok(Math.abs(sum - 1) < 1e-5, `biome weights at "${id}" do not sum to 1: ${sum}`);
    assert.ok(
      m.scatterDensityPerM2 >= spec.targetDensityMin && m.scatterDensityPerM2 <= spec.targetDensityMax,
      `biome "${id}" scatter density ${m.scatterDensityPerM2}/m\xB2 outside [${spec.targetDensityMin}, ${spec.targetDensityMax}]`
    );
  }
  for (let i = 0; i < BIOME_IDS.length; i++) {
    for (let j = i + 1; j < BIOME_IDS.length; j++) {
      const a = BIOME_SPECS[BIOME_IDS[i]];
      const b = BIOME_SPECS[BIOME_IDS[j]];
      const dh = circularHueDiffDeg(rgbToHueDeg(a.primaryColor), rgbToHueDeg(b.primaryColor));
      const dl = Math.abs(rgbToLuma(a.primaryColor) - rgbToLuma(b.primaryColor));
      assert.ok(dh >= 20, `biomes ${a.id} vs ${b.id} hue diff ${dh.toFixed(1)}\xB0 < 20\xB0`);
      assert.ok(dl >= 15, `biomes ${a.id} vs ${b.id} luma diff ${dl.toFixed(1)} < 15`);
      assert.notEqual(a.fogColorHex, b.fogColorHex, `biomes ${a.id} vs ${b.id} share identical fog color`);
      assert.notEqual(a.groundRoughness, b.groundRoughness, `biomes ${a.id} vs ${b.id} share identical roughness`);
    }
  }
  assert.ok(biomeReport.minPairwiseHueDiffDeg >= 20, `minPairwiseHueDiffDeg ${biomeReport.minPairwiseHueDiffDeg} < 20`);
  assert.ok(biomeReport.minPairwiseLumaDiff >= 15, `minPairwiseLumaDiff ${biomeReport.minPairwiseLumaDiff} < 15`);
  const dNorth = biomeReport.biomes.north.scatterDensityPerM2;
  const dCore = biomeReport.biomes.core.scatterDensityPerM2;
  const dEast = biomeReport.biomes.east.scatterDensityPerM2;
  const dSouth = biomeReport.biomes.south.scatterDensityPerM2;
  assert.ok(dNorth > dCore, `north density ${dNorth} must exceed core density ${dCore}`);
  assert.ok(dCore > dEast, `core density ${dCore} must exceed east density ${dEast}`);
  assert.ok(dCore > dSouth, `core density ${dCore} must exceed south density ${dSouth}`);
  assert.ok(BIOME_SPECS.core.lightIntensity > BIOME_SPECS.south.lightIntensity);
  assert.ok(BIOME_SPECS.south.lightIntensity > BIOME_SPECS.north.lightIntensity);
  assert.ok(BIOME_SPECS.north.lightIntensity > BIOME_SPECS.east.lightIntensity);
  assert.ok(BIOME_SPECS.east.godRayBoost > BIOME_SPECS.core.godRayBoost * 1.5);
  assert.ok(BIOME_SPECS.south.sandRippleAmp > BIOME_SPECS.core.sandRippleAmp * 1.8);
});
test("MAP-PLAN \xA74: ecology has >=3 fish loops (with approach scatter), >=3 aligned seagrass bands, >=3 bubble sources (crevice+sand+ripples), 0.9-1.1 coral breath & depth bands", () => {
  const eco = world.ecology;
  assert.ok(eco.fishSchools.length >= 3, `fishSchools count ${eco.fishSchools.length} < 3`);
  for (const school of eco.fishSchools) {
    assert.ok(school.count >= 8, `fish school ${school.id} too small: ${school.count}`);
    const p0 = evaluateFishLoopPos(school, 0, 0);
    const period = Math.PI * 2 / Math.abs(school.angularSpeed);
    const pLoop = evaluateFishLoopPos(school, 0, period);
    assert.ok(
      Math.hypot(pLoop.x - p0.x, pLoop.z - p0.z) < 0.05,
      `fish school ${school.id} must form a closed loop`
    );
    const farOff = evaluateFishScatterOffset(p0, { x: p0.x + 20, y: p0.y, z: p0.z + 20 }, school.scatterRadius, school.scatterStrength);
    assert.equal(Math.hypot(farOff.x, farOff.y, farOff.z), 0, "fish should not scatter when hero is far");
    const nearOff = evaluateFishScatterOffset(p0, { x: p0.x - 1, y: p0.y - 0.8, z: p0.z }, school.scatterRadius, school.scatterStrength);
    assert.ok(nearOff.x > 0.5 && nearOff.y > 0.1, `fish should scatter outward when hero approaches: ${JSON.stringify(nearOff)}`);
  }
  assert.ok(eco.seagrassBands.length >= 3, `seagrassBands count ${eco.seagrassBands.length} < 3`);
  for (const band of eco.seagrassBands) {
    assert.ok(band.points.length >= 10, `seagrass band ${band.id} has too few points: ${band.points.length}`);
    assert.ok(
      Math.abs(band.flowDir.x - SEABED_CURRENT_DIR.x) < 1e-6 && Math.abs(band.flowDir.z - SEABED_CURRENT_DIR.z) < 1e-6,
      `seagrass band ${band.id} flow direction diverges from SEABED_CURRENT_DIR`
    );
    const tagged = world.placements.filter((p) => p.kind === "seagrass-blade" && p.bandId === band.id);
    assert.equal(tagged.length, band.points.length, `seagrass placements for ${band.id} mismatch`);
  }
  assert.ok(eco.bubbleSources.length >= 3, `bubbleSources count ${eco.bubbleSources.length} < 3`);
  const creviceSources = eco.bubbleSources.filter((s) => s.anchorType === "reef-crevice");
  const sandSources = eco.bubbleSources.filter((s) => s.anchorType === "sand-vent");
  assert.ok(creviceSources.length >= 3, `reef-crevice bubble sources ${creviceSources.length} < 3`);
  assert.ok(sandSources.length >= 3, `sand-vent bubble sources ${sandSources.length} < 3`);
  for (const src of eco.bubbleSources) {
    const gy = terrainHeightAt(src.x, src.z);
    assert.ok(src.y >= gy - 0.05 && src.y <= gy + 0.8, `bubble source ${src.id} y=${src.y} detached from terrain ${gy}`);
    assert.ok(src.rippleRadius >= 0.5 && src.ripplePeriodSec >= 1.5, `bubble source ${src.id} missing valid ripple spec`);
  }
  assert.equal(eco.coralPulse.minIntensity, 0.9);
  assert.equal(eco.coralPulse.maxIntensity, 1.1);
  assert.ok(eco.coralPulse.periodSec >= 4, `coral breath period ${eco.coralPulse.periodSec}s too fast`);
  let minB = Infinity;
  let maxB = -Infinity;
  for (let i = 0; i <= 64; i++) {
    const t = i / 64 * CORAL_PULSE_SPEC.periodSec;
    const v = coralBreathIntensityAt(t, 0, eco.coralPulse);
    assert.ok(v >= 0.9 - 1e-6 && v <= 1.1 + 1e-6, `coral breath ${v} outside [0.9, 1.1]`);
    if (v < minB) minB = v;
    if (v > maxB) maxB = v;
  }
  assert.ok(minB <= 0.905 && maxB >= 1.095, `coral breath did not span [0.9, 1.1]: [${minB}, ${maxB}]`);
  assert.ok(WATER_DEPTH_BANDS.length >= 4, `waterDepthBands ${WATER_DEPTH_BANDS.length} < 4`);
  assert.equal(waterDepthBandAt(14, 16.5).id, "shallow");
  assert.equal(waterDepthBandAt(-2, 16.5).id, "abyss");
  for (let i = 1; i < WATER_DEPTH_BANDS.length; i++) {
    const prevL = rgbToLuma(WATER_DEPTH_BANDS[i - 1].rgb);
    const curL = rgbToLuma(WATER_DEPTH_BANDS[i].rgb);
    assert.ok(prevL > curL + 20, `water depth band ${WATER_DEPTH_BANDS[i].id} luma ${curL} not darker than ${prevL}`);
  }
});
