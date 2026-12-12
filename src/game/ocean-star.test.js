// src/game/ocean-star.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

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
var BIOME_IDS = ["core", "north", "east", "south"];
var FISH_DEPTH_LAYERS = ["shallow", "mid", "deep"];
var BASELINE_FISH_COUNT = 44;
var SEAGRASS_ZONE_IDS = ["shallow-shoal", "mid-meadow", "deep-reef"];
var OCEAN_STAR_CAMERA_BASELINE = {
  fovLandscape: 39,
  fovPortrait: 54,
  distLandscape: 8.15,
  distPortrait: 5.6,
  defaultPitch: 0.09,
  eyeHeightOffset: 1.52,
  lookHeightOffset: 2.46,
  lookAheadDist: 10.5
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
var OCEAN_STAR_CAMERAS = {
  ref1Replica: {
    name: "ref1-replica",
    label: "REF1 \u590D\u523B\u673A\u4F4D",
    pos: { x: 0.22, y: 2.48, z: 14.95 },
    lookAt: { x: 0.15, y: 2.74, z: -8.5 },
    fov: 40
  },
  freePlay: {
    fovLandscape: 36.5,
    fovPortrait: 51,
    distLandscape: 8.55,
    distPortrait: 5.85,
    defaultPitch: 0.088,
    eyeHeightOffset: 1.12,
    lookHeightOffset: 2.66,
    lookAheadDist: 10.5
  }
};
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
function circularHueDiffDeg(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
var MATERIAL_SATURATION_CAPS = {
  coral: 0.64,
  rock: 0.46,
  sand: 0.42,
  seagrass: 0.56
};
var OCEAN_STAR_COLOR_SPEC = {
  /** A45: Global rendered median HSV saturation target band [1.00, 1.12] x REF6 (clean & vivid, not neon) */
  globalMedianSatRatioMin: 1,
  globalMedianSatRatioMax: 1.12,
  /** A45: Target frame mean luminance band [135, 155], darkFrac <= 1.5%, top 1% luma <= 250 */
  meanLumaMin: 135,
  meanLumaMax: 155,
  darkFracMax: 0.015,
  top1PctLumaMax: 250,
  /** Pixel area with HSV saturation > 0.85 must stay <= 2% (forbids neon/toxic-mushroom look) */
  highSatThreshold: 0.85,
  highSatMaxAreaFrac: 0.02,
  /** Per-category material-layer saturation caps */
  categoryCaps: MATERIAL_SATURATION_CAPS,
  /** Distance desaturation: 8% toward fog color per 20m, monotonic into distant mist */
  distanceDesat: {
    stepMeters: 20,
    ratePerStep: 0.08,
    maxDesat: 0.9
  },
  /** Global self-emissive multiplier (x0.7) to eliminate neon/fluorescent blowouts */
  emissiveScale: 0.7,
  /** Selective bloom threshold & restrained strength (zero big fluorescent halos) */
  bloom: {
    threshold: 1.24,
    strengthHigh: 0.09,
    strengthMedium: 0.07,
    radius: 0.26
  },
  /** A45: Prominent warm-gold sunlight (+15~25% vs baseline 2.88) + clean azure-aqua cool fill */
  lighting: {
    sunColorHex: 16761966,
    sunIntensityCore: 3.6,
    hemiSkyHex: 10803446,
    hemiGroundHex: 6457010,
    scatterFillHex: 9750252,
    maxKeySat: 0.58,
    maxCoolLightSat: 0.45
  }
};
function rgb01ToHsv(r, g, b) {
  const rf = Math.max(0, Math.min(1, r));
  const gf = Math.max(0, Math.min(1, g));
  const bf = Math.max(0, Math.min(1, b));
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  const s = max > 1e-6 ? d / max : 0;
  let h = 0;
  if (d > 1e-6) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  return { h: (h % 360 + 360) % 360, s, v: max };
}
function rgbHexToHsv(hex) {
  const r = (hex >> 16 & 255) / 255;
  const g = (hex >> 8 & 255) / 255;
  const b = (hex & 255) / 255;
  return rgb01ToHsv(r, g, b);
}
function clampRgb01Saturation(r, g, b, maxSat) {
  const rf = Math.max(0, Math.min(1, r));
  const gf = Math.max(0, Math.min(1, g));
  const bf = Math.max(0, Math.min(1, b));
  const cap = Math.max(0, Math.min(1, maxSat));
  const mx = Math.max(rf, gf, bf);
  const mn = Math.min(rf, gf, bf);
  const delta = mx - mn;
  if (mx <= 1e-6 || delta <= mx * cap) {
    return [rf, gf, bf];
  }
  const luma = 0.2126 * rf + 0.7152 * gf + 0.0722 * bf;
  const denom = Math.max(delta - cap * (mx - luma), 1e-6);
  const k = Math.max(0, Math.min(1, cap * luma / denom));
  return [
    luma + (rf - luma) * k,
    luma + (gf - luma) * k,
    luma + (bf - luma) * k
  ];
}
function clampRgbHexSaturation(hex, maxSat) {
  const r = (hex >> 16 & 255) / 255;
  const g = (hex >> 8 & 255) / 255;
  const b = (hex & 255) / 255;
  const safeCap = Math.max(0, maxSat - 4e-3);
  const [cr, cg, cb] = clampRgb01Saturation(r, g, b, safeCap);
  let ri = Math.max(0, Math.min(255, Math.round(cr * 255)));
  let gi = Math.max(0, Math.min(255, Math.round(cg * 255)));
  let bi = Math.max(0, Math.min(255, Math.round(cb * 255)));
  for (let guard = 0; guard < 4; guard++) {
    const mx = Math.max(ri, gi, bi);
    const mn = Math.min(ri, gi, bi);
    if (mx === 0 || (mx - mn) / mx <= maxSat) break;
    if (ri === mn) ri = Math.min(mx, ri + 1);
    if (gi === mn) gi = Math.min(mx, gi + 1);
    if (bi === mn) bi = Math.min(mx, bi + 1);
  }
  return ri << 16 | gi << 8 | bi;
}
function evaluateDistanceDesatFactor(distanceM) {
  const d = Math.max(0, distanceM);
  const { stepMeters, ratePerStep, maxDesat } = OCEAN_STAR_COLOR_SPEC.distanceDesat;
  const raw = 1 - Math.pow(1 - ratePerStep, d / stepMeters);
  return Math.max(0, Math.min(maxDesat, raw));
}
function applyDistanceDesaturation(rgb, fogRgb, distanceM) {
  const t = evaluateDistanceDesatFactor(distanceM);
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const fogLuma = Math.max(1e-4, 0.2126 * fogRgb[0] + 0.7152 * fogRgb[1] + 0.0722 * fogRgb[2]);
  const scale = luma / fogLuma * 0.45 + 0.55;
  const target = [
    luma * 0.52 + Math.min(1, fogRgb[0] * scale) * 0.48,
    luma * 0.52 + Math.min(1, fogRgb[1] * scale) * 0.48,
    luma * 0.52 + Math.min(1, fogRgb[2] * scale) * 0.48
  ];
  return [
    rgb[0] + (target[0] - rgb[0]) * t,
    rgb[1] + (target[1] - rgb[1]) * t,
    rgb[2] + (target[2] - rgb[2]) * t
  ];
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
  const baseAngle = frac * Math.PI * 2 + school.phaseOffset;
  const radialJitter = 0.8 + fishIndex * 37 % 11 * 0.036;
  const yOffset = (fishIndex * 53 % 11 / 10 - 0.5) * 1.15;
  const ang = timeSec * school.angularSpeed + baseAngle;
  return {
    x: school.center.x + Math.cos(ang) * school.radiusX * radialJitter,
    y: school.center.y + yOffset + Math.sin(timeSec * 1.35 + baseAngle * 2) * school.bobAmp,
    z: school.center.z + Math.sin(ang) * school.radiusZ * radialJitter
  };
}
function evaluateJellyfishPos(jelly, timeSec) {
  const pulsePhase = timeSec * jelly.pulseFreq + jelly.phase;
  const driftPhase = timeSec * 0.24 + jelly.phase * 1.3;
  const surge = Math.sin(pulsePhase) * 0.65 + Math.sin(pulsePhase * 2 - 0.8) * 0.18;
  return {
    x: jelly.anchor.x + Math.sin(driftPhase) * jelly.driftRadiusX + SEABED_CURRENT_DIR.x * Math.cos(driftPhase * 0.6) * 0.28,
    y: jelly.anchor.y + surge * jelly.bobAmp,
    z: jelly.anchor.z + Math.cos(driftPhase * 0.85) * jelly.driftRadiusZ + SEABED_CURRENT_DIR.z * Math.sin(driftPhase * 0.5) * 0.28
  };
}
function evaluateSmallFishPos(shoal, fishIndex, timeSec) {
  const frac = fishIndex / Math.max(1, shoal.count);
  const baseAng = timeSec * shoal.angularSpeed + shoal.phaseOffset;
  const trailAng = baseAng - frac * 0.92;
  const leadX = shoal.center.x + Math.cos(trailAng) * shoal.radiusX;
  const leadZ = shoal.center.z + Math.sin(trailAng) * shoal.radiusZ;
  const h1 = Math.sin(fishIndex * 12.9898 + shoal.phaseOffset) * 43758.5453;
  const r1 = h1 - Math.floor(h1);
  const h2 = Math.sin(fishIndex * 78.233 + shoal.phaseOffset * 2.1) * 24634.6345;
  const r2 = h2 - Math.floor(h2);
  const h3 = Math.sin(fishIndex * 39.425 + shoal.phaseOffset * 0.7) * 19283.4123;
  const r3 = h3 - Math.floor(h3);
  const dart = Math.sin(timeSec * 2.9 + fishIndex * 1.17 + shoal.phaseOffset) * 0.14;
  return {
    x: leadX + (r1 - 0.5) * 2 * shoal.spreadRadius + Math.cos(trailAng) * dart,
    y: shoal.center.y + (r2 - 0.5) * 1.15 * shoal.spreadRadius + Math.sin(timeSec * 2.1 + fishIndex * 0.95) * 0.12,
    z: leadZ + (r3 - 0.5) * 2 * shoal.spreadRadius + Math.sin(trailAng) * dart
  };
}
function evaluateAlgaeRibbonPos(ribbon, timeSec) {
  const ph = timeSec * ribbon.waveFreq * 0.45 + ribbon.phase;
  const sway = Math.sin(ph) * ribbon.driftAmp;
  const bob = Math.cos(ph * 0.72 + 0.6) * ribbon.driftAmp * 0.48;
  return {
    x: ribbon.anchor.x + SEABED_CURRENT_DIR.x * sway - SEABED_CURRENT_DIR.z * Math.cos(ph * 0.85) * ribbon.driftAmp * 0.35,
    y: ribbon.anchor.y + bob,
    z: ribbon.anchor.z + SEABED_CURRENT_DIR.z * sway + SEABED_CURRENT_DIR.x * Math.cos(ph * 0.85) * ribbon.driftAmp * 0.35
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
  const uLagoon = lagoonNormalizedRadius(x, z);
  const rockSlope = smoothstep(10.5, 19.5, slopeDeg);
  const rockHeight = smoothstep(1.15, 2.45, y + macro * 0.2);
  const outerReefRock = smoothstep(1.06, 1.48, uLagoon) * 0.92;
  let rock = clamp(Math.max(rockSlope, rockHeight * 0.95, outerReefRock), 0, 1);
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
function overlapsCollider(x, z, y, r, world2) {
  for (const col of world2.colliders) {
    const effR = capsuleEffectiveRadius(y, r, col.minY, col.maxY);
    if (effR <= 1e-4) continue;
    if (col.kind === "cylinder") {
      const dx = x - col.x;
      const dz = z - col.z;
      const rr = col.radius + effR;
      if (dx * dx + dz * dz < rr * rr) return true;
    } else {
      const { lx, lz } = worldToLocalXZ(x - col.cx, z - col.cz, col.rotY);
      const clx = clamp(lx, -col.halfX, col.halfX);
      const clz = clamp(lz, -col.halfZ, col.halfZ);
      const ex = lx - clx;
      const ez = lz - clz;
      if (ex * ex + ez * ez < effR * effR) return true;
    }
  }
  return false;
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
var CAMERA_COLLISION = {
  /** Mandatory minimum clearance (m) from terrain, steps, rocks, cliffs & substantial props. */
  minClearance: 0.35,
  /** Solver safety clearance (m) providing cushion above the 0.35m floor. */
  safeClearance: 0.42,
  /** Minimum third-person spring-arm distance (m) when pulled in to avoid occlusion/walls. */
  minArmDist: 1.85,
  /** Safe underwater ceiling for camera Y so camera never pierces above the 16.5m water surface dome. */
  maxCameraY: 16.15
};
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
function obstacleExtent(vol) {
  return vol.kind === "box" ? vol.halfX + vol.halfZ : vol.radius;
}
function maxSupportHeightAround(px, pz, radius, world2) {
  let maxY = supportHeightAt(px, pz, world2);
  for (let i = 0; i < CLEARANCE_FOOTPRINT.length; i++) {
    const offset = CLEARANCE_FOOTPRINT[i];
    const sy = supportHeightAt(px + offset[0] * radius, pz + offset[1] * radius, world2);
    if (sy > maxY) maxY = sy;
  }
  return maxY;
}
function evaluateCameraClearance(px, py, pz, world2, obstacles) {
  const maxSurfY = maxSupportHeightAround(px, pz, CAMERA_COLLISION.minClearance, world2);
  const terrainClearance = py - maxSurfY;
  let obstacleClearance = Infinity;
  let obsId = "";
  for (let i = 0; i < obstacles.length; i++) {
    const volume = obstacles[i];
    const extent = obstacleExtent(volume);
    const margin = Math.max(0, obstacleClearance) + 1e-9;
    if (Math.abs(px - volume.x) > extent + margin || Math.abs(pz - volume.z) > extent + margin || py < volume.minY - margin || py > volume.maxY + margin) continue;
    const d = cameraVolumeSignedDist(px, py, pz, volume);
    if (d < obstacleClearance) {
      obstacleClearance = d;
      obsId = volume.id;
    }
  }
  if (terrainClearance <= obstacleClearance) {
    return { minClearance: terrainClearance, terrainClearance, obstacleClearance, source: "terrain" };
  }
  return { minClearance: obstacleClearance, terrainClearance, obstacleClearance, source: obsId };
}
function sweepCameraRayObstacles(ax, ay, az, bx, by, bz, obstacles, opts = {}) {
  const r = opts.radius ?? 0.22;
  const includeProps = opts.includeProps ?? true;
  const steps = opts.steps ?? 36;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return { hit: false, t: 1, volume: null };
  const startT = Math.min(0.45, 0.45 / len);
  const span = 1 - startT;
  const margin = Math.max(0, r) + 1e-9;
  const minX = Math.min(ax, bx) - margin;
  const maxX = Math.max(ax, bx) + margin;
  const minY = Math.min(ay, by) - margin;
  const maxY = Math.max(ay, by) + margin;
  const minZ = Math.min(az, bz) - margin;
  const maxZ = Math.max(az, bz) + margin;
  let firstStep = steps + 1;
  let hitVolume = null;
  for (const vol of obstacles) {
    if (!includeProps && !vol.isCollider) continue;
    if (vol.minY > maxY || vol.maxY < minY) continue;
    const extent = obstacleExtent(vol);
    if (vol.x - extent > maxX || vol.x + extent < minX || vol.z - extent > maxZ || vol.z + extent < minZ) continue;
    for (let i = 1; i <= steps && i < firstStep; i++) {
      const t = startT + span * i / steps;
      const py = ay + dy * t;
      if (py < vol.minY - margin || py > vol.maxY + margin) continue;
      const px = ax + dx * t;
      const pz = az + dz * t;
      if (Math.abs(px - vol.x) > extent + margin || Math.abs(pz - vol.z) > extent + margin) continue;
      if (cameraVolumeSignedDist(px, py, pz, vol) < r) {
        firstStep = i;
        hitVolume = vol;
        break;
      }
    }
  }
  if (!hitVolume) return { hit: false, t: 1, volume: null };
  let lo = startT + span * (firstStep - 1) / steps;
  let hi = startT + span * firstStep / steps;
  for (let k = 0; k < 5; k++) {
    const mid = (lo + hi) * 0.5;
    if (cameraVolumeSignedDist(ax + dx * mid, ay + dy * mid, az + dz * mid, hitVolume) < r) hi = mid;
    else lo = mid;
  }
  return { hit: true, t: lo, volume: hitVolume };
}
function enforceCameraClearance(pos, heroPos, world2, obstacles, minClear = CAMERA_COLLISION.safeClearance) {
  let px = pos.x;
  let py = pos.y;
  let pz = pos.z;
  const radius = Math.max(0.36, minClear * 0.9);
  const margin = Math.max(0, minClear) + 1e-9;
  let supportX = px;
  let supportZ = pz;
  let surfY = maxSupportHeightAround(px, pz, radius, world2);
  for (let pass = 0; pass < 4; pass++) {
    if (px !== supportX || pz !== supportZ) {
      supportX = px;
      supportZ = pz;
      surfY = maxSupportHeightAround(px, pz, radius, world2);
    }
    if (py < surfY + minClear) {
      py = surfY + minClear;
    }
    let moved = false;
    for (let i = 0; i < obstacles.length; i++) {
      const vol = obstacles[i];
      if (py < vol.minY - margin || py > vol.maxY + margin) continue;
      const extent = obstacleExtent(vol) + margin;
      if (Math.abs(px - vol.x) > extent || Math.abs(pz - vol.z) > extent) continue;
      let horizDist;
      let hDirX = 0;
      let hDirZ = 0;
      if (vol.kind === "cylinder") {
        const dx = px - vol.x;
        const dz = pz - vol.z;
        const rawLen = Math.hypot(dx, dz);
        horizDist = rawLen - vol.radius;
        if (rawLen >= 1e-4) {
          hDirX = dx / rawLen;
          hDirZ = dz / rawLen;
        } else {
          const hx = heroPos.x - vol.x;
          const hz = heroPos.z - vol.z;
          const hLen = Math.hypot(hx, hz) || 1;
          hDirX = hx / hLen;
          hDirZ = hz / hLen;
        }
      } else {
        const { lx, lz } = worldToLocalXZ(px - vol.x, pz - vol.z, vol.rotY);
        const ox = Math.abs(lx) - vol.halfX;
        const oz = Math.abs(lz) - vol.halfZ;
        let nlx = 0;
        let nlz = 0;
        if (ox > 0 || oz > 0) {
          const ex = Math.max(ox, 0) * (lx >= 0 ? 1 : -1);
          const ez = Math.max(oz, 0) * (lz >= 0 ? 1 : -1);
          horizDist = Math.hypot(ex, ez);
          nlx = horizDist > 1e-5 ? ex / horizDist : 1;
          nlz = horizDist > 1e-5 ? ez / horizDist : 0;
        } else if (ox > oz) {
          horizDist = ox;
          nlx = lx >= 0 ? 1 : -1;
        } else {
          horizDist = oz;
          nlz = lz >= 0 ? 1 : -1;
        }
        const dirW = localToWorldXZ(nlx, nlz, vol.rotY);
        hDirX = dirW.x;
        hDirZ = dirW.z;
      }
      const topDist = py - vol.maxY;
      const botDist = vol.minY - py;
      const vertDist = topDist >= botDist ? topDist : botDist;
      const d = horizDist > 0 && vertDist > 0 ? Math.hypot(horizDist, vertDist) : Math.max(horizDist, vertDist);
      if (d >= minClear) continue;
      moved = true;
      const push = minClear + 0.01 - d;
      if (horizDist > 0 && topDist > 0) {
        const inv = 1 / Math.max(1e-5, d);
        px += hDirX * (horizDist * inv) * push;
        pz += hDirZ * (horizDist * inv) * push;
        py += topDist * inv * push;
      } else if (topDist >= horizDist && py >= vol.minY) {
        py += push;
      } else {
        px += hDirX * push;
        pz += hDirZ * push;
      }
    }
    if (!moved) break;
  }
  const finalSurfY = px === supportX && pz === supportZ ? surfY : maxSupportHeightAround(px, pz, radius, world2);
  if (py < finalSurfY + minClear) {
    py = finalSurfY + minClear;
  }
  if (py > CAMERA_COLLISION.maxCameraY) {
    py = Math.max(finalSurfY + minClear, CAMERA_COLLISION.maxCameraY);
  }
  return { x: px, y: py, z: pz };
}
function sweepCameraTerrainCrest(ax, ay, az, bx, by, bz, world2, margin = 0.16, steps = 16) {
  let maxPen = 0;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = ax + (bx - ax) * t;
    const py = ay + (by - ay) * t;
    const pz = az + (bz - az) * t;
    const surfY = supportHeightAt(px, pz, world2);
    const pen = surfY + margin - py;
    if (pen > maxPen) maxPen = pen;
  }
  return maxPen;
}
function solveCameraArmOcclusion(heroPos, pivot, orbitDirX, orbitDirY, orbitDirZ, eyeHeightOffset, nominalDist, world2, obstacles) {
  const safeClear = CAMERA_COLLISION.safeClearance;
  const minDist = CAMERA_COLLISION.minArmDist;
  const camAt = (dist, lift) => ({
    x: pivot.x + orbitDirX * dist,
    y: pivot.y + orbitDirY * dist + eyeHeightOffset + lift,
    z: pivot.z + orbitDirZ * dist
  });
  const idealPos = camAt(nominalDist, 0);
  const terrainPen = sweepCameraTerrainCrest(
    heroPos.x,
    heroPos.y + 0.34,
    heroPos.z,
    idealPos.x,
    idealPos.y,
    idealPos.z,
    world2,
    0.16,
    16
  );
  const hitLower = sweepCameraRayObstacles(
    heroPos.x,
    heroPos.y + 0.34,
    heroPos.z,
    idealPos.x,
    idealPos.y,
    idealPos.z,
    obstacles,
    { radius: 0.18, includeProps: true }
  );
  const hitTorso = sweepCameraRayObstacles(
    heroPos.x,
    heroPos.y + 0.62,
    heroPos.z,
    idealPos.x,
    idealPos.y,
    idealPos.z,
    obstacles,
    { radius: 0.24, includeProps: true }
  );
  const hitHead = sweepCameraRayObstacles(
    heroPos.x,
    heroPos.y + 1.04,
    heroPos.z,
    idealPos.x,
    idealPos.y,
    idealPos.z,
    obstacles,
    { radius: 0.22, includeProps: true }
  );
  const endClear = evaluateCameraClearance(idealPos.x, idealPos.y, idealPos.z, world2, obstacles);
  let worstHitT = 1;
  let hitVol = null;
  if (hitTorso.hit && hitTorso.t < worstHitT) {
    worstHitT = hitTorso.t;
    hitVol = hitTorso.volume;
  }
  if (hitHead.hit && hitHead.t < worstHitT) {
    worstHitT = hitHead.t;
    hitVol = hitHead.volume;
  }
  if (hitLower.hit && hitLower.t < worstHitT) {
    worstHitT = hitLower.t;
    hitVol = hitLower.volume;
  }
  if (!hitVol && (endClear.minClearance < safeClear || terrainPen > 0.02)) {
    const endpointLift = endClear.minClearance < safeClear ? safeClear - endClear.minClearance + 0.04 : 0;
    const crestLift = terrainPen > 0.02 ? terrainPen * 1.45 + 0.08 : 0;
    const neededLift = clamp(Math.max(endpointLift, crestLift), 0, 1.45);
    const liftedPos = camAt(nominalDist, neededLift);
    const liftedClear = evaluateCameraClearance(liftedPos.x, liftedPos.y, liftedPos.z, world2, obstacles);
    if (liftedClear.minClearance >= safeClear - 0.02) {
      return { armDist: nominalDist, extraLift: neededLift, occluded: false, hitId: terrainPen > 0.02 ? "terrain-crest" : endClear.source };
    }
    for (let s = 1; s <= 18; s++) {
      const testDist = nominalDist - (nominalDist - minDist) * s / 18;
      const p = camAt(testDist, 0.15);
      if (evaluateCameraClearance(p.x, p.y, p.z, world2, obstacles).minClearance >= safeClear) {
        return { armDist: testDist, extraLift: 0.15, occluded: true, hitId: endClear.source };
      }
    }
    return { armDist: minDist, extraLift: 0.25, occluded: true, hitId: endClear.source };
  }
  if (!hitVol) {
    return { armDist: nominalDist, extraLift: 0, occluded: false, hitId: "" };
  }
  if (!hitVol.isCollider || hitVol.maxY <= idealPos.y + 1.15 && hitVol.maxY <= heroPos.y + 2.9) {
    const targetLift = clamp(
      Math.max(hitVol.maxY + safeClear - idealPos.y + 0.3, terrainPen * 1.45 + 0.12),
      0.32,
      2.35
    );
    for (const tryLift of [targetLift, Math.min(2.45, targetLift + 0.55)]) {
      const liftedPos = camAt(nominalDist, tryLift);
      if (liftedPos.y > CAMERA_COLLISION.maxCameraY - 0.15) continue;
      const reLower = sweepCameraRayObstacles(
        heroPos.x,
        heroPos.y + 0.34,
        heroPos.z,
        liftedPos.x,
        liftedPos.y,
        liftedPos.z,
        obstacles,
        { radius: 0.16, includeProps: true }
      );
      const reTorso = sweepCameraRayObstacles(
        heroPos.x,
        heroPos.y + 0.62,
        heroPos.z,
        liftedPos.x,
        liftedPos.y,
        liftedPos.z,
        obstacles,
        { radius: 0.22, includeProps: true }
      );
      const reClear = evaluateCameraClearance(liftedPos.x, liftedPos.y, liftedPos.z, world2, obstacles);
      if (!reTorso.hit && !reLower.hit && reClear.minClearance >= safeClear) {
        return { armDist: nominalDist, extraLift: tryLift, occluded: true, hitId: hitVol.id };
      }
    }
  }
  const hitDist = nominalDist * worstHitT;
  let pulledDist = clamp(hitDist - safeClear - 0.1, minDist, nominalDist);
  const pullFrac = clamp(1 - (pulledDist - minDist) / Math.max(0.5, nominalDist - minDist), 0, 1);
  let extraLift = pullFrac * 0.22;
  for (let iter = 0; iter < 12; iter++) {
    const p = camAt(pulledDist, extraLift);
    const cl = evaluateCameraClearance(p.x, p.y, p.z, world2, obstacles);
    const reHit = sweepCameraRayObstacles(
      heroPos.x,
      heroPos.y + 0.68,
      heroPos.z,
      p.x,
      p.y,
      p.z,
      obstacles,
      { radius: 0.16, includeProps: true, steps: 20 }
    );
    if (cl.minClearance >= safeClear && !reHit.hit) break;
    if (pulledDist <= minDist + 0.05) {
      extraLift = Math.min(0.85, extraLift + 0.14);
      continue;
    }
    pulledDist = Math.max(minDist, pulledDist - 0.26);
  }
  return { armDist: pulledDist, extraLift, occluded: true, hitId: hitVol.id };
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
function evaluateForegroundFraming(camPos, camLookAt, fovDeg, aspect, heroPos, world2, primarySpec = FOREGROUND_FRAME_SPECS[0]) {
  const groundY = terrainHeightAt(primarySpec.x, primarySpec.z);
  const halfR = primarySpec.radius * 0.85;
  const framePts = [
    { x: primarySpec.x - halfR, y: groundY + 0.25, z: primarySpec.z },
    { x: primarySpec.x + halfR, y: groundY + 0.25, z: primarySpec.z },
    { x: primarySpec.x - halfR * 0.7, y: groundY + primarySpec.totalHeight, z: primarySpec.z },
    { x: primarySpec.x + halfR * 0.7, y: groundY + primarySpec.totalHeight, z: primarySpec.z },
    { x: primarySpec.x, y: groundY + primarySpec.totalHeight * 0.65, z: primarySpec.z - halfR * 0.6 },
    { x: primarySpec.x, y: groundY + primarySpec.totalHeight * 0.65, z: primarySpec.z + halfR * 0.6 }
  ];
  let fMinX = Infinity;
  let fMaxX = -Infinity;
  let fMinY = Infinity;
  let fMaxY = -Infinity;
  let anyInFov = false;
  let frameDepthSum = 0;
  let frameDepthCount = 0;
  for (const pt of framePts) {
    const p = projectPointToCamera(pt, camPos, camLookAt, fovDeg, aspect);
    if (!p.inFront) continue;
    frameDepthSum += p.depth;
    frameDepthCount++;
    if (p.ndcX < fMinX) fMinX = p.ndcX;
    if (p.ndcX > fMaxX) fMaxX = p.ndcX;
    if (p.ndcY < fMinY) fMinY = p.ndcY;
    if (p.ndcY > fMaxY) fMaxY = p.ndcY;
    if (p.ndcX >= -1 && p.ndcX <= 1 && p.ndcY >= -1 && p.ndcY <= 1) {
      anyInFov = true;
    }
  }
  const frameDepthM = frameDepthCount > 0 ? frameDepthSum / frameDepthCount : 99;
  const boxIntersectsFov = frameDepthCount > 0 && fMaxX >= -1 && fMinX <= 1 && fMaxY >= -1 && fMinY <= 1;
  const inFov = anyInFov || boxIntersectsFov;
  const hr = OCEAN_STAR.playerRadius;
  const hh = OCEAN_STAR.heroVisualHeight;
  const heroPts = [
    { x: heroPos.x - hr, y: heroPos.y, z: heroPos.z },
    { x: heroPos.x + hr, y: heroPos.y, z: heroPos.z },
    { x: heroPos.x - hr, y: heroPos.y + hh, z: heroPos.z },
    { x: heroPos.x + hr, y: heroPos.y + hh, z: heroPos.z }
  ];
  let hMinX = Infinity;
  let hMaxX = -Infinity;
  let hMinY = Infinity;
  let hMaxY = -Infinity;
  let heroDepthSum = 0;
  let heroDepthCount = 0;
  for (const pt of heroPts) {
    const p = projectPointToCamera(pt, camPos, camLookAt, fovDeg, aspect);
    if (!p.inFront) continue;
    heroDepthSum += p.depth;
    heroDepthCount++;
    if (p.ndcX < hMinX) hMinX = p.ndcX;
    if (p.ndcX > hMaxX) hMaxX = p.ndcX;
    if (p.ndcY < hMinY) hMinY = p.ndcY;
    if (p.ndcY > hMaxY) hMaxY = p.ndcY;
  }
  const heroDepthM = heroDepthCount > 0 ? heroDepthSum / heroDepthCount : 99;
  const isForeground = frameDepthM > 0.4 && frameDepthM < heroDepthM;
  const heroOverlap = frameDepthCount > 0 && heroDepthCount > 0 && !(fMaxX < hMinX || hMaxX < fMinX || fMaxY < hMinY || hMaxY < fMinY);
  const landmarkAnchor = world2.anchors["orange-coral"];
  const landmarkCenter = {
    x: landmarkAnchor.pos.x,
    y: landmarkAnchor.pos.y + landmarkAnchor.size.y * 0.52,
    z: landmarkAnchor.pos.z
  };
  const lmProj = projectPointToCamera(landmarkCenter, camPos, camLookAt, fovDeg, aspect);
  const sightlineAlignedToLandmark = lmProj.inFront && Math.abs(lmProj.ndcX) <= 0.35 && Math.abs(lmProj.ndcY) <= 0.45;
  const isPortrait = aspect < 1;
  const baseDist = isPortrait ? OCEAN_STAR_CAMERA_BASELINE.distPortrait : OCEAN_STAR_CAMERA_BASELINE.distLandscape;
  const baseCamY = world2.spawn.y + OCEAN_STAR_CAMERA_BASELINE.eyeHeightOffset + Math.sin(OCEAN_STAR_CAMERA_BASELINE.defaultPitch) * baseDist;
  const heightDropM = baseCamY - camPos.y;
  const baseFov = isPortrait ? OCEAN_STAR_CAMERA_BASELINE.fovPortrait : OCEAN_STAR_CAMERA_BASELINE.fovLandscape;
  const fovNarrowedDeg = baseFov - fovDeg;
  return {
    primaryId: primarySpec.id,
    inFov,
    isForeground,
    blocksHero: heroOverlap && isForeground,
    heroOverlap,
    sightlineAlignedToLandmark,
    frameNdcBox: {
      minX: Number((Number.isFinite(fMinX) ? fMinX : -2).toFixed(3)),
      maxX: Number((Number.isFinite(fMaxX) ? fMaxX : -2).toFixed(3)),
      minY: Number((Number.isFinite(fMinY) ? fMinY : -2).toFixed(3)),
      maxY: Number((Number.isFinite(fMaxY) ? fMaxY : -2).toFixed(3))
    },
    heroNdcBox: {
      minX: Number((Number.isFinite(hMinX) ? hMinX : 0).toFixed(3)),
      maxX: Number((Number.isFinite(hMaxX) ? hMaxX : 0).toFixed(3)),
      minY: Number((Number.isFinite(hMinY) ? hMinY : 0).toFixed(3)),
      maxY: Number((Number.isFinite(hMaxY) ? hMaxY : 0).toFixed(3))
    },
    landmarkNdc: {
      x: Number(lmProj.ndcX.toFixed(3)),
      y: Number(lmProj.ndcY.toFixed(3)),
      depth: Number(lmProj.depth.toFixed(2))
    },
    frameDepthM: Number(frameDepthM.toFixed(2)),
    heroDepthM: Number(heroDepthM.toFixed(2)),
    heightDropM: Number(heightDropM.toFixed(3)),
    fovNarrowedDeg: Number(fovNarrowedDeg.toFixed(2))
  };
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
  update(dt, input, world2) {
    const safeDt = Math.max(0, dt);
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
      const nx = cellX(nc);
      const nz = cellZ(nr);
      const canCrossStep = dy <= OCEAN_STAR.maxStepHeight + 1e-6;
      const canCrossSlope = !isOnWalkStep(x, z, world2) && !isOnWalkStep(nx, nz, world2) && isSlopeWalkable(worldTerrainSlopeAt(nx, nz, world2)) && isSlopeWalkable(Math.atan(dy / cellSize) * 180 / Math.PI);
      if (canCrossStep || canCrossSlope) {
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
var MATERIAL_CLASS_IDS = [
  "coral",
  "shell",
  "rock",
  "sand",
  "seagrass"
];
var OCEAN_STAR_MATERIAL_CLASSES = {
  coral: {
    id: "coral",
    label: "\u73CA\u745A\uFF08\u54D1\u5149+\u6B21\u8868\u9762\u900F\u5149\uFF09",
    roughness: 0.82,
    metalness: 0.02,
    rimColor: 16766668,
    rimStrength: 0.36,
    rimPower: 2.6,
    specStrength: 0.06,
    subsurfaceStrength: 0.44,
    iridescenceStrength: 0,
    creviceAoStrength: 0.22,
    wetSpecStrength: 0,
    grainStrength: 0.04,
    doubleSided: false,
    translucencyStrength: 0.38
  },
  shell: {
    id: "shell",
    label: "\u8D1D\u58F3\uFF08\u8679\u5F69+\u4F4E\u7C97\u7CD9\uFF09",
    roughness: 0.18,
    metalness: 0.28,
    rimColor: 14219519,
    rimStrength: 0.48,
    rimPower: 4.2,
    specStrength: 0.46,
    subsurfaceStrength: 0.08,
    iridescenceStrength: 0.54,
    creviceAoStrength: 0.16,
    wetSpecStrength: 0.36,
    grainStrength: 0.01,
    doubleSided: false,
    translucencyStrength: 0.06
  },
  rock: {
    id: "rock",
    label: "\u5CA9\u4F53\uFF08\u9AD8\u7C97\u7CD9+\u7F1D\u9699AO\uFF09",
    roughness: 0.9,
    metalness: 0,
    rimColor: 9364223,
    rimStrength: 0.18,
    rimPower: 3.4,
    specStrength: 0.1,
    subsurfaceStrength: 0,
    iridescenceStrength: 0,
    creviceAoStrength: 0.64,
    wetSpecStrength: 0.08,
    grainStrength: 0.09,
    doubleSided: false,
    translucencyStrength: 0
  },
  sand: {
    id: "sand",
    label: "\u6C99\u5730\uFF08\u9897\u7C92+\u6E7F\u533A\u9AD8\u5149\uFF09",
    roughness: 0.62,
    metalness: 0.05,
    rimColor: 16770744,
    rimStrength: 0.12,
    rimPower: 3,
    specStrength: 0.28,
    subsurfaceStrength: 0.04,
    iridescenceStrength: 0,
    creviceAoStrength: 0.28,
    wetSpecStrength: 0.44,
    grainStrength: 0.24,
    doubleSided: false,
    translucencyStrength: 0
  },
  seagrass: {
    id: "seagrass",
    label: "\u6D77\u8349\uFF08\u53CC\u9762\u900F\u5149\uFF09",
    roughness: 0.46,
    metalness: 0.08,
    rimColor: 12121748,
    rimStrength: 0.42,
    rimPower: 2.1,
    specStrength: 0.16,
    subsurfaceStrength: 0.3,
    iridescenceStrength: 0,
    creviceAoStrength: 0.12,
    wetSpecStrength: 0.14,
    grainStrength: 0.02,
    doubleSided: true,
    translucencyStrength: 0.56
  }
};
var GOD_RAY_A46_SPEC = {
  seed: 1330856246,
  coreColorHex: 16769200,
  edgeColorHex: 10475775,
  minCoreCount: 8,
  minClusterCount: 2,
  minDepthLayers: 3,
  minDiameterNormVariance: 0.25,
  minTiltAngleVarianceDeg: 2,
  minIntensityVariance: 0.15,
  minEdgeGradientFrac: 0.15,
  minPairwiseDiameterDiffPct: 5
};
function buildVolumetricGodRayLayout(seed = GOD_RAY_A46_SPEC.seed) {
  const rng = mulberry32(seed);
  const randRange = (lo, hi) => lo + (hi - lo) * rng();
  const degToRad = (d) => d * Math.PI / 180;
  const coreDiameters = [0.4, 0.43, 0.47, 0.52, 0.58, 0.66, 0.82, 1.04, 1.26, 1.46, 1.64, 1.8];
  const coreTemplates = [
    // Cluster 0: Primary Snell Sunbreak (center-left, fanning organically from overhead Snell window)
    { clusterId: 0, depthLayer: "mid", diamIdx: 0, xBase: -4.6, xJitter: 0.45, zBase: -14.8, zJitter: 0.8, tiltOffsetDeg: -7.6, intensityBase: 1.54, edgeSoftness: 0.28 },
    { clusterId: 0, depthLayer: "mid", diamIdx: 3, xBase: -2.8, xJitter: 0.45, zBase: -15.6, zJitter: 0.9, tiltOffsetDeg: -3.2, intensityBase: 1.66, edgeSoftness: 0.3 },
    { clusterId: 0, depthLayer: "mid", diamIdx: 7, xBase: -6.1, xJitter: 0.55, zBase: -16.8, zJitter: 1, tiltOffsetDeg: -10.8, intensityBase: 1.32, edgeSoftness: 0.34 },
    { clusterId: 0, depthLayer: "near", diamIdx: 11, xBase: -3.6, xJitter: 0.6, zBase: -9.2, zJitter: 0.9, tiltOffsetDeg: -1.4, intensityBase: 0.54, edgeSoftness: 0.5 },
    { clusterId: 0, depthLayer: "far", diamIdx: 9, xBase: -1.2, xJitter: 0.55, zBase: -25.2, zJitter: 1.4, tiltOffsetDeg: 2.8, intensityBase: 0.4, edgeSoftness: 0.46 },
    // Cluster 1: Secondary Terrace Sunbreak (fanning softly right-downward over warm stairs, wide open water gap from Cluster 0!)
    { clusterId: 1, depthLayer: "mid", diamIdx: 1, xBase: 5, xJitter: 0.45, zBase: -15.6, zJitter: 0.8, tiltOffsetDeg: 7.4, intensityBase: 1.4, edgeSoftness: 0.3 },
    { clusterId: 1, depthLayer: "mid", diamIdx: 5, xBase: 7.1, xJitter: 0.5, zBase: -17.6, zJitter: 1, tiltOffsetDeg: 11.6, intensityBase: 1.16, edgeSoftness: 0.34 },
    { clusterId: 1, depthLayer: "near", diamIdx: 8, xBase: 4.4, xJitter: 0.55, zBase: -10.4, zJitter: 0.9, tiltOffsetDeg: 5.2, intensityBase: 0.46, edgeSoftness: 0.48 },
    { clusterId: 1, depthLayer: "far", diamIdx: 10, xBase: 8.6, xJitter: 0.65, zBase: -26.8, zJitter: 1.5, tiltOffsetDeg: 12.4, intensityBase: 0.32, edgeSoftness: 0.46 },
    // Cluster 2: Left Edge Afterglow (separated from Cluster 0 by breathing gap x ~ -11.5..-6.8)
    { clusterId: 2, depthLayer: "mid", diamIdx: 2, xBase: -12.6, xJitter: 0.5, zBase: -18, zJitter: 1, tiltOffsetDeg: -13.2, intensityBase: 0.92, edgeSoftness: 0.35 },
    { clusterId: 2, depthLayer: "near", diamIdx: 4, xBase: -11.4, xJitter: 0.55, zBase: -11.4, zJitter: 0.9, tiltOffsetDeg: -9.8, intensityBase: 0.5, edgeSoftness: 0.46 },
    { clusterId: 2, depthLayer: "far", diamIdx: 6, xBase: -15, xJitter: 0.65, zBase: -25.4, zJitter: 1.4, tiltOffsetDeg: -11.4, intensityBase: 0.28, edgeSoftness: 0.48 }
  ];
  const baseSlantDeg = -1.5;
  const shafts = [];
  for (let i = 0; i < coreTemplates.length; i++) {
    const t = coreTemplates[i];
    const diam = coreDiameters[t.diamIdx];
    const x = t.xBase + randRange(-t.xJitter, t.xJitter);
    const z = t.zBase + randRange(-t.zJitter, t.zJitter);
    const startY = randRange(16.6, 19.6);
    const height = t.depthLayer === "near" ? randRange(16, 19.5) : t.depthLayer === "mid" ? randRange(18.2, 22.8) : randRange(21.5, 25.5);
    const centerY = startY - height * 0.44;
    const tiltDeg = baseSlantDeg + t.tiltOffsetDeg + randRange(-0.45, 0.45);
    const tiltXDeg = randRange(-4.8, 4.8);
    const depthWeight = t.depthLayer === "near" ? randRange(0.46, 0.62) : t.depthLayer === "mid" ? randRange(0.95, 1.32) : randRange(0.28, 0.44);
    const intensity = Math.max(0.24, t.intensityBase + randRange(-0.08, 0.08));
    const flickerFreqHz = Number(randRange(0.21, 0.49).toFixed(3));
    const colorTemp = Number(randRange(-0.85, 0.95).toFixed(3));
    const edgeSoftness = Number(clamp(t.edgeSoftness + randRange(-0.02, 0.03), 0.2, 0.54).toFixed(3));
    shafts.push({
      id: i,
      scope: "core",
      clusterId: t.clusterId,
      depthLayer: t.depthLayer,
      pos: [Number(x.toFixed(3)), Number(centerY.toFixed(3)), Number(z.toFixed(3))],
      diameterScale: diam,
      height: Number(height.toFixed(2)),
      startY: Number(startY.toFixed(2)),
      tiltDeg: Number(tiltDeg.toFixed(2)),
      rotZ: Number(degToRad(tiltDeg).toFixed(4)),
      rotX: Number(degToRad(tiltXDeg).toFixed(4)),
      phase: Number(randRange(0, Math.PI * 2).toFixed(3)),
      flickerFreqHz,
      depthWeight: Number(depthWeight.toFixed(3)),
      swayAmp: Number(randRange(0.18, 0.38).toFixed(3)),
      intensity: Number(intensity.toFixed(3)),
      colorTemp,
      edgeSoftness
    });
  }
  const midClusterCenters = [-Math.PI * 0.56, -Math.PI * 0.14, Math.PI * 0.28, Math.PI * 0.66];
  for (let i = 0; i < 10; i++) {
    const cIdx = i % midClusterCenters.length;
    const ang = midClusterCenters[cIdx] + randRange(-0.18, 0.18);
    const rad = randRange(29, 44.5);
    const x = Math.sin(ang) * rad;
    const z = 6 + Math.cos(ang) * rad;
    const height = randRange(21.5, 27.5);
    const startY = randRange(17.5, 21);
    const diam = Number(randRange(0.95, 2.35).toFixed(2));
    const tiltDeg = Math.sin(ang) * 9 + randRange(-7.5, 7.5);
    const tiltXDeg = Math.cos(ang) * 7 + randRange(-4.5, 4.5);
    shafts.push({
      id: shafts.length,
      scope: "mid360",
      clusterId: 3 + cIdx,
      depthLayer: i % 3 === 0 ? "near" : "mid",
      pos: [Number(x.toFixed(2)), Number((startY - height * 0.44).toFixed(2)), Number(z.toFixed(2))],
      diameterScale: diam,
      height: Number(height.toFixed(2)),
      startY: Number(startY.toFixed(2)),
      tiltDeg: Number(tiltDeg.toFixed(2)),
      rotZ: Number(degToRad(tiltDeg).toFixed(4)),
      rotX: Number(degToRad(tiltXDeg).toFixed(4)),
      phase: Number(randRange(0, Math.PI * 2).toFixed(3)),
      flickerFreqHz: Number(randRange(0.2, 0.48).toFixed(3)),
      depthWeight: Number(randRange(0.55, 0.92).toFixed(3)),
      swayAmp: Number(randRange(0.24, 0.42).toFixed(3)),
      intensity: Number(randRange(0.54, 1.05).toFixed(3)),
      colorTemp: Number(randRange(-0.9, 0.85).toFixed(3)),
      edgeSoftness: Number(randRange(0.32, 0.48).toFixed(3))
    });
  }
  const farClusterCenters = [-Math.PI * 0.7, -Math.PI * 0.3, Math.PI * 0.12, Math.PI * 0.52, Math.PI * 0.86];
  for (let i = 0; i < 10; i++) {
    const cIdx = i % farClusterCenters.length;
    const ang = farClusterCenters[cIdx] + randRange(-0.2, 0.2);
    const rad = randRange(65, 100);
    const x = Math.sin(ang) * rad;
    const z = 6 + Math.cos(ang) * rad;
    const height = randRange(33, 43);
    const startY = randRange(24, 31);
    const diam = Number(randRange(2.1, 3.85).toFixed(2));
    const tiltDeg = Math.sin(ang) * 8 + randRange(-7, 7);
    const tiltXDeg = Math.cos(ang) * 6 + randRange(-4, 4);
    shafts.push({
      id: shafts.length,
      scope: "far360",
      clusterId: 7 + cIdx,
      depthLayer: "far",
      pos: [Number(x.toFixed(2)), Number((startY - height * 0.44).toFixed(2)), Number(z.toFixed(2))],
      diameterScale: diam,
      height: Number(height.toFixed(2)),
      startY: Number(startY.toFixed(2)),
      tiltDeg: Number(tiltDeg.toFixed(2)),
      rotZ: Number(degToRad(tiltDeg).toFixed(4)),
      rotX: Number(degToRad(tiltXDeg).toFixed(4)),
      phase: Number(randRange(0, Math.PI * 2).toFixed(3)),
      flickerFreqHz: Number(randRange(0.2, 0.45).toFixed(3)),
      depthWeight: Number(randRange(0.32, 0.56).toFixed(3)),
      swayAmp: Number(randRange(0.32, 0.52).toFixed(3)),
      intensity: Number(randRange(0.35, 0.72).toFixed(3)),
      colorTemp: Number(randRange(-0.85, 0.65).toFixed(3)),
      edgeSoftness: Number(randRange(0.4, 0.54).toFixed(3))
    });
  }
  const dustMotes = [];
  const coreShafts = shafts.filter((s) => s.scope === "core");
  for (const shaft of coreShafts) {
    const moteCount = shaft.depthLayer === "mid" ? 20 : shaft.depthLayer === "near" ? 16 : 9;
    const halfH = shaft.height * 0.42;
    const sinZ = Math.sin(shaft.rotZ);
    const cosZ = Math.cos(shaft.rotZ);
    for (let k = 0; k < moteCount; k++) {
      const yFrac = randRange(-0.82, 0.78);
      const localY = yFrac * halfH;
      const coneRad = (0.55 + (0.5 - yFrac * 0.5) * 0.95) * shaft.diameterScale;
      const r = Math.sqrt(rng()) * coneRad * 0.82;
      const theta = rng() * Math.PI * 2;
      const lx = Math.cos(theta) * r;
      const lz = Math.sin(theta) * r;
      const wx = shaft.pos[0] + lx * cosZ - localY * sinZ;
      const wy = Math.max(1, Math.min(15.2, shaft.pos[1] + lx * sinZ + localY * cosZ));
      const wz = shaft.pos[2] + lz;
      dustMotes.push({
        shaftId: shaft.id,
        x: Number(wx.toFixed(3)),
        y: Number(wy.toFixed(3)),
        z: Number(wz.toFixed(3)),
        size: Number(randRange(0.036, 0.095).toFixed(3)),
        phase: Number(randRange(0, Math.PI * 2).toFixed(3)),
        twinkleHz: Number(randRange(0.28, 0.85).toFixed(3)),
        warmth: Number(clamp(0.55 + shaft.colorTemp * 0.25 + randRange(-0.15, 0.15), 0.15, 1).toFixed(3))
      });
    }
  }
  const stats = analyzeGodRayLayout(shafts, dustMotes.length, seed);
  return { shafts, dustMotes, stats };
}
function analyzeGodRayLayout(shafts, dustMoteCount, seed = GOD_RAY_A46_SPEC.seed) {
  const core = shafts.filter((s) => s.scope === "core");
  const n = Math.max(1, core.length);
  const diams = core.map((s) => s.diameterScale);
  const meanDiam = diams.reduce((a, b) => a + b, 0) / n;
  const normDiams = diams.map((d) => d / Math.max(1e-5, meanDiam));
  const diamNormVar = normDiams.reduce((a, x) => a + (x - 1) ** 2, 0) / n;
  const diamNormStd = Math.sqrt(diamNormVar);
  let minPairDiff = Infinity;
  for (let i = 0; i < diams.length; i++) {
    for (let j = i + 1; j < diams.length; j++) {
      const rel = Math.abs(diams[i] - diams[j]) / Math.max(diams[i], diams[j], 1e-5);
      if (rel < minPairDiff) minPairDiff = rel;
    }
  }
  if (!Number.isFinite(minPairDiff)) minPairDiff = 0;
  const tilts = core.map((s) => s.tiltDeg);
  const meanTilt = tilts.reduce((a, b) => a + b, 0) / n;
  const tiltVar = tilts.reduce((a, t) => a + (t - meanTilt) ** 2, 0) / n;
  const tiltStd = Math.sqrt(tiltVar);
  const ints = core.map((s) => s.intensity);
  const meanInt = ints.reduce((a, b) => a + b, 0) / n;
  const intVar = ints.reduce((a, v) => a + (v - meanInt) ** 2, 0) / n;
  const intStd = Math.sqrt(intVar);
  const intNormVar = ints.reduce((a, v) => a + (v / Math.max(1e-5, meanInt) - 1) ** 2, 0) / n;
  const clusters = new Set(core.map((s) => s.clusterId));
  const layers = Array.from(new Set(core.map((s) => s.depthLayer)));
  const minEdgeSoftness = core.reduce((m, s) => Math.min(m, s.edgeSoftness), 1);
  const minFreq = core.reduce((m, s) => Math.min(m, s.flickerFreqHz), Infinity);
  const maxFreq = core.reduce((m, s) => Math.max(m, s.flickerFreqHz), 0);
  return {
    seed,
    coreCount: core.length,
    totalCount: shafts.length,
    clusterCount: clusters.size,
    depthLayers: layers,
    diameterMin: Number(Math.min(...diams).toFixed(3)),
    diameterMax: Number(Math.max(...diams).toFixed(3)),
    diameterNormVariance: Number(diamNormVar.toFixed(4)),
    diameterNormStd: Number(diamNormStd.toFixed(4)),
    minPairwiseDiameterDiffPct: Number((minPairDiff * 100).toFixed(2)),
    tiltAngleVarianceDeg: Number(tiltVar.toFixed(2)),
    tiltAngleStdDeg: Number(tiltStd.toFixed(2)),
    tiltRangeDeg: [Number(Math.min(...tilts).toFixed(2)), Number(Math.max(...tilts).toFixed(2))],
    intensityVariance: Number(intVar.toFixed(4)),
    intensityStd: Number(intStd.toFixed(4)),
    intensityNormVariance: Number(intNormVar.toFixed(4)),
    minEdgeSoftnessFrac: Number(minEdgeSoftness.toFixed(3)),
    flickerFreqRangeHz: [Number(minFreq.toFixed(3)), Number(maxFreq.toFixed(3))],
    dustMoteCount,
    coreColorHex: GOD_RAY_A46_SPEC.coreColorHex,
    edgeColorHex: GOD_RAY_A46_SPEC.edgeColorHex
  };
}

// src/game/ocean-star-streaming.ts
var OCEAN_STAR_STREAM_DEFAULTS = {
  radii: [
    { request: 40, unload: 48 },
    { request: 80, unload: 92 },
    { request: 160, unload: 184 }
  ],
  unloadDelayMs: 2e3,
  fadeMs: 320,
  frameCpuMs: 2,
  maxNewTriangles: 16384,
  maxGeometryBytes: 512 * 1024,
  prefetchM: 12
};
function horizontalDistanceToBounds(x, z, bounds) {
  const dx = Math.max(bounds[0] - x, 0, x - bounds[3]);
  const dz = Math.max(bounds[2] - z, 0, z - bounds[5]);
  return Math.hypot(dx, dz);
}
function streamRetryDelay(attempt) {
  return Math.min(32e3, 1e3 * 2 ** Math.max(0, attempt - 1));
}

// src/render/quality.ts
var OCEAN_STAR_HIGH_BASELINE = {
  renderScale: 1,
  adaptiveEffects: false,
  dprCap: 2,
  ssaoScale: 1,
  reflectionSize: [768, 432],
  shadow: { mapSize: 4096, halfExtent: 115, radius: 4.5, followsPlayer: false, cascaded: false },
  bloomStrength: OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
  dof: { taps: 8, strength: 1, maxRadius: 2.4 },
  outline: true,
  aa: "smaa",
  streamRadii: OCEAN_STAR_STREAM_DEFAULTS.radii,
  lodScale: 1,
  density: { particles: 1, fish: 1, bubbles: 1 },
  shaderLevel: 2,
  godRayCount: 32
};
var QUALITY_PRESETS = {
  low: {
    renderScale: 0.75,
    adaptiveEffects: false,
    dprCap: 1,
    ssaoScale: 0,
    reflectionSize: null,
    shadow: { mapSize: 1024, halfExtent: 30, radius: 2, followsPlayer: true, cascaded: false },
    bloomStrength: 0,
    dof: { taps: 0, strength: 0, maxRadius: 0 },
    outline: false,
    aa: "off",
    streamRadii: [{ request: 30, unload: 36 }, { request: 60, unload: 69 }, { request: 120, unload: 138 }],
    lodScale: 0.7,
    density: { particles: 0.45, fish: 0.45, bubbles: 0.4 },
    shaderLevel: 0,
    godRayCount: 14
  },
  medium: {
    renderScale: 0.9,
    adaptiveEffects: true,
    dprCap: 1.5,
    ssaoScale: 0.5,
    reflectionSize: [384, 216],
    shadow: { mapSize: 2048, halfExtent: 64, radius: 3.2, followsPlayer: true, cascaded: true },
    bloomStrength: OCEAN_STAR_COLOR_SPEC.bloom.strengthMedium,
    dof: { taps: 4, strength: 0.65, maxRadius: 1.35 },
    outline: true,
    aa: "fxaa",
    streamRadii: [{ request: 36, unload: 43 }, { request: 72, unload: 83 }, { request: 144, unload: 166 }],
    lodScale: 0.9,
    density: { particles: 0.8, fish: 0.85, bubbles: 0.75 },
    shaderLevel: 1,
    godRayCount: 24
  },
  high: OCEAN_STAR_HIGH_BASELINE
};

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
test("OceanStarWalker sprint is >= 1.8x walk speed and smoothly falls back within 0.3s on release", () => {
  const dt = 1 / 60;
  const walkW = new OceanStarWalker(world.spawn);
  for (let i = 0; i < 30; i++) {
    walkW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, world);
  }
  const walkSpeed = walkW.speed;
  assert.ok(walkSpeed > 4, `unexpectedly low walkSpeed=${walkSpeed}`);
  const runW = new OceanStarWalker(world.spawn);
  let prevSprintSpeed = 0;
  let maxRiseStep = 0;
  for (let i = 0; i < 30; i++) {
    runW.update(dt, { moveX: 0, moveY: 1, run: true, camYaw: 0 }, world);
    if (i > 0) maxRiseStep = Math.max(maxRiseStep, Math.abs(runW.speed - prevSprintSpeed));
    prevSprintSpeed = runW.speed;
  }
  const sprintSpeed = runW.speed;
  const ratio = sprintSpeed / walkSpeed;
  assert.ok(
    ratio >= 1.8,
    `sprint/walk speed ratio ${ratio.toFixed(3)}x < 1.8x (walk=${walkSpeed.toFixed(2)}, sprint=${sprintSpeed.toFixed(2)})`
  );
  assert.ok(
    maxRiseStep < (sprintSpeed - walkSpeed) * 0.45,
    `sprint ramp had abrupt jump: maxRiseStep=${maxRiseStep.toFixed(3)}`
  );
  let prevFallSpeed = runW.speed;
  let maxFallStep = 0;
  for (let i = 0; i < 18; i++) {
    runW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, world);
    maxFallStep = Math.max(maxFallStep, Math.abs(runW.speed - prevFallSpeed));
    prevFallSpeed = runW.speed;
  }
  const speedAfter300ms = runW.speed;
  assert.ok(
    maxFallStep < (sprintSpeed - walkSpeed) * 0.45,
    `sprint release snapped abruptly: maxFallStep=${maxFallStep.toFixed(3)}`
  );
  assert.ok(
    speedAfter300ms <= walkSpeed * 1.05 && speedAfter300ms >= walkSpeed * 0.92,
    `sprint did not smoothly return to walk within 0.3s: after300ms=${speedAfter300ms.toFixed(2)} vs walk=${walkSpeed.toFixed(2)}`
  );
});
test("OceanStarWalker underwater ascend/hover/descend: 3s rise >=2.5m below surface, 0.4s stop, buoyancy bob, 3s descend restores ground walk", () => {
  const dt = 1 / 60;
  const w = new OceanStarWalker(world.spawn);
  const startGroundY = supportHeightAt(w.x, w.z, world);
  assert.equal(w.grounded, true);
  assert.equal(w.swimState, "ground");
  let maxAscendVyJump = 0;
  let prevVy = 0;
  for (let f = 0; f < 180; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: true, descend: false, camYaw: 0 }, world);
    maxAscendVyJump = Math.max(maxAscendVyJump, Math.abs(w.vy - prevVy));
    prevVy = w.vy;
  }
  const heightAfter3s = w.y - startGroundY;
  assert.equal(w.grounded, false, "walker must leave seabed when holding ascend");
  assert.equal(w.swimming, true);
  assert.equal(w.swimState, "ascending");
  assert.ok(
    heightAfter3s >= 2.5,
    `3s ascend rose only ${heightAfter3s.toFixed(3)}m < 2.5m`
  );
  assert.ok(
    w.y <= OCEAN_STAR.maxSwimY + 1e-4 && w.y + OCEAN_STAR.playerHeight < OCEAN_STAR.waterSurfaceY,
    `3s ascend exceeded safe water surface height: y=${w.y.toFixed(3)}m vs max=${OCEAN_STAR.maxSwimY}m (surface=${OCEAN_STAR.waterSurfaceY}m)`
  );
  assert.ok(
    maxAscendVyJump < OCEAN_STAR.swimAscendSpeed * 0.35,
    `ascend start snapped abruptly: maxAscendVyJump=${maxAscendVyJump.toFixed(3)}m/s`
  );
  const vyBeforeRelease = w.vy;
  assert.ok(vyBeforeRelease > 1, `expected steady upward vy before release, got ${vyBeforeRelease.toFixed(3)}`);
  w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: false, camYaw: 0 }, world);
  const vyAfter1Frame = w.vy;
  assert.ok(
    vyAfter1Frame > vyBeforeRelease * 0.45 && vyAfter1Frame < vyBeforeRelease,
    `release snapped instead of smooth damping: ${vyBeforeRelease.toFixed(3)} -> ${vyAfter1Frame.toFixed(3)}`
  );
  for (let f = 1; f < 24; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: false, camYaw: 0 }, world);
  }
  assert.ok(
    Math.abs(w.vy) <= 0.02,
    `vertical velocity did not return to 0 within 0.4s: vy=${w.vy.toFixed(4)}m/s`
  );
  assert.equal(w.swimState, "hovering", `expected swimState='hovering', got '${w.swimState}'`);
  let minBob = Infinity;
  let maxBob = -Infinity;
  for (let f = 0; f < 180; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: false, camYaw: 0 }, world);
    if (w.hoverBobY < minBob) minBob = w.hoverBobY;
    if (w.hoverBobY > maxBob) maxBob = w.hoverBobY;
    assert.equal(w.vy, 0, "hovering must keep vy === 0");
  }
  assert.ok(
    maxBob > 0.03 && minBob < -0.03 && maxBob - minBob <= 0.22,
    `hover buoyancy bobbing out of gentle range: min=${minBob.toFixed(4)}, max=${maxBob.toFixed(4)}`
  );
  let landed = false;
  let landedFrame = -1;
  let maxDescendStartJump = 0;
  prevVy = 0;
  for (let f = 0; f < 180; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: true, camYaw: 0 }, world);
    if (f < 10 && !w.grounded) {
      maxDescendStartJump = Math.max(maxDescendStartJump, Math.abs(w.vy - prevVy));
    }
    prevVy = w.vy;
    if (w.grounded && !landed) {
      landed = true;
      landedFrame = f;
    }
  }
  assert.equal(landed, true, `3s descend failed to reach seabed (remaining y=${w.y.toFixed(3)}m)`);
  assert.ok(landedFrame >= 0 && landedFrame < 180, `unexpected landing frame ${landedFrame}`);
  assert.ok(
    maxDescendStartJump < OCEAN_STAR.swimDescendSpeed * 0.35,
    `descend start snapped abruptly: maxDescendStartJump=${maxDescendStartJump.toFixed(3)}m/s`
  );
  assert.equal(w.grounded, true, "walker must be grounded after 3s descend");
  assert.equal(w.swimState, "ground");
  assert.equal(w.vy, 0);
  const endGroundY = supportHeightAt(w.x, w.z, world);
  assert.ok(
    Math.abs(w.y - endGroundY) <= 0.02,
    `post-descend landing y error ${(Math.abs(w.y - endGroundY) * 100).toFixed(2)}cm > 2cm`
  );
  const zBeforeWalk = w.z;
  const stepsBeforeWalk = w.steps;
  for (let f = 0; f < 60; f++) {
    w.update(dt, { moveX: 0, moveY: 1, run: false, ascend: false, descend: false, camYaw: 0 }, world);
  }
  assert.equal(w.grounded, true, "ground walking must stay grounded after descend landing");
  assert.ok(w.z < zBeforeWalk - 2, `walking did not resume after descend: z ${zBeforeWalk.toFixed(2)} -> ${w.z.toFixed(2)}`);
  assert.ok(w.steps > stepsBeforeWalk, "ground step counter did not increment after resuming walk");
  const highW = new OceanStarWalker(world.spawn);
  for (let f = 0; f < 720; f++) {
    highW.update(dt, { moveX: 0, moveY: 0, run: false, ascend: true, descend: false, camYaw: 0 }, world);
    assert.ok(
      highW.y <= OCEAN_STAR.maxSwimY + 1e-4,
      `ascend breached maxSwimY at f=${f}: y=${highW.y.toFixed(4)} > ${OCEAN_STAR.maxSwimY}`
    );
  }
  assert.ok(highW.y >= OCEAN_STAR.maxSwimY - 0.15, `sustained ascend stopped too low: y=${highW.y.toFixed(3)}`);
  assert.ok(
    highW.y + OCEAN_STAR.playerHeight < OCEAN_STAR.waterSurfaceY,
    `hero head breached water surface dome: headY=${(highW.y + OCEAN_STAR.playerHeight).toFixed(3)} >= ${OCEAN_STAR.waterSurfaceY}`
  );
});
test("A37 jump button/logic removed and sprint button labeled \u51B2\u523A with ascend/descend controls", () => {
  const srcDir = path.resolve(process.cwd(), "src");
  const forbiddenJump = /\b(?:osJumpBtn|iconJump|triggerJump|consumeJump|jumpVelocity|jumpHeld)\b/;
  const offenders = [];
  for (const file of walkSourceFiles(srcDir)) {
    const text = readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (forbiddenJump.test(lines[i])) {
        offenders.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `Found leftover jump logic/UI:
${offenders.join("\n")}`);
  const touchPadSrc = readFileSync(path.resolve(process.cwd(), "src/ui/ocean-star/TouchPad.ts"), "utf8");
  assert.ok(touchPadSrc.includes("textContent = '\u51B2\u523A'"), "TouchPad sprint button label must be \u51B2\u523A");
  assert.equal(touchPadSrc.includes("\u5954\u8DD1"), false, "TouchPad must not contain old \u5954\u8DD1 label");
  assert.ok(touchPadSrc.includes("osAscendBtn") && touchPadSrc.includes("textContent = '\u4E0A\u6D6E'"), "TouchPad missing \u4E0A\u6D6E button");
  assert.ok(touchPadSrc.includes("osDescendBtn") && touchPadSrc.includes("textContent = '\u4E0B\u6C89'"), "TouchPad missing \u4E0B\u6C89 button");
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
test("ocean-star streaming measures horizontal distance to the nearest point of a 48m AABB", () => {
  const bounds = [-24, -2, -24, 24, 16, 24];
  assert.equal(horizontalDistanceToBounds(24, -24, bounds), 0);
  assert.equal(horizontalDistanceToBounds(27, -28, bounds), 5);
  assert.deepEqual(OCEAN_STAR_STREAM_DEFAULTS.radii.map(({ request, unload }) => [request, unload]), [
    [40, 48],
    [80, 92],
    [160, 184]
  ]);
  for (const { request, unload } of OCEAN_STAR_STREAM_DEFAULTS.radii) {
    assert.equal(horizontalDistanceToBounds(24 + request, 0, bounds), request);
    assert.equal(horizontalDistanceToBounds(0, -24 - unload, bounds), unload);
  }
  assert.equal(OCEAN_STAR_STREAM_DEFAULTS.unloadDelayMs, 2e3);
  assert.deepEqual([1, 2, 3, 6, 7].map(streamRetryDelay), [1e3, 2e3, 4e3, 32e3, 32e3]);
});
test("the streamed cave geometry uses the original UV asset and exact resident PBR maps", () => {
  const catalog = JSON.parse(readFileSync("src/render/assets/ocean-star/stream-catalog.json", "utf8"));
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const glb = (file) => {
    const bytes = readFileSync(path.join("public/models", file));
    const end = bytes.readUInt32LE(12) + 20;
    const json = JSON.parse(bytes.toString("utf8", 20, end));
    const view = (index) => {
      const { byteOffset = 0, byteLength } = json.bufferViews[index];
      return bytes.subarray(end + 8 + byteOffset, end + 8 + byteOffset + byteLength);
    };
    const primitive = json.meshes[0].primitives[0];
    const images = json.images;
    return { bytes, json, primitive, textureHashes: images?.map(({ bufferView }) => sha(view(bufferView))), view };
  };
  const original = glb("oceanstar/cave-crystal.glb");
  const coarse = glb(`oceanstar-stream/${catalog.caveCrystal.coarse.file}`);
  const fine = glb(`oceanstar-stream/${catalog.caveCrystal.detail.file}`);
  assert.deepEqual(coarse.textureHashes, original.textureHashes);
  assert.deepEqual(coarse.textureHashes, catalog.glbs["cave-crystal"].textures);
  const draco = "KHR_draco_mesh_compression";
  assert.deepEqual(fine.view(fine.primitive.extensions[draco].bufferView), original.view(original.primitive.extensions[draco].bufferView));
  assert.equal(fine.textureHashes, void 0, "fine geometry reuses the resident maps");
  assert.ok(coarse.primitive.attributes.TEXCOORD_0 !== void 0);
  assert.ok(catalog.caveCrystal.coarse.triangles < catalog.caveCrystal.detail.triangles);
  for (const [asset, descriptor] of [[coarse, catalog.caveCrystal.coarse], [fine, catalog.caveCrystal.detail]]) {
    assert.equal(asset.bytes.length, descriptor.bytes);
    assert.equal(sha(asset.bytes), descriptor.hash);
    assert.ok(asset.bytes.length <= OCEAN_STAR_STREAM_DEFAULTS.maxGeometryBytes);
  }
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
  const worldLayout = path.join(srcDir, "game/space.ts");
  const legacyImportRe = /from\s+['"]([^'"]*(?:space|cabin|dock|ocean-deep|saltflat|magnetar)[^'"]*)['"]/i;
  const legacyBranchRe = /['"`](?:space|cabin|dock|ocean-deep|saltflat|magnetar)['"`]/;
  const legacyIdRe = /\b(?:cabin|dock|ocean-deep|saltflat|magnetar)\b/i;
  const offenders = [];
  for (const file of walkSourceFiles(srcDir)) {
    const text = readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const importPath = legacyImportRe.exec(line)?.[1];
      const legacyImport = importPath && path.resolve(path.dirname(file), importPath) !== worldLayout;
      if (legacyImport || legacyBranchRe.test(line) || legacyIdRe.test(line)) {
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
test("ocean-star true heightfield has walkable slope <= 50 deg and 4 blended terrain material layers", () => {
  assert.equal(OCEAN_STAR.maxWalkableSlopeDeg, 50, "maxWalkableSlopeDeg must be 50\xB0 (A36)");
  assert.equal(OCEAN_STAR.maxStepHeight, 0.35, "maxStepHeight auto-step must be 0.35m (A31/A35)");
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
test("A29 realistic bubble shader, multi-tier streams, emission disturbance, and e2e assertions are wired", () => {
  const root = process.cwd();
  const matSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/materials.ts"), "utf8");
  const renderSrc = readFileSync(path.resolve(root, "src/render/ocean-star.ts"), "utf8");
  const smokeSrc = readFileSync(path.resolve(root, "e2e/smoke.mjs"), "utf8");
  const bubbleFnStart = matSrc.indexOf("function createBubbleMaterial");
  const bubbleFnEnd = matSrc.indexOf("function createBubbleRippleMaterial");
  assert.ok(bubbleFnStart >= 0 && bubbleFnEnd > bubbleFnStart, "createBubbleMaterial / createBubbleRippleMaterial missing");
  const bubbleFn = matSrc.slice(bubbleFnStart, bubbleFnEnd);
  assert.ok(bubbleFn.includes("THREE.NormalBlending"), "bubble material must use NormalBlending");
  assert.equal(bubbleFn.includes("THREE.AdditiveBlending"), false, "bubble material must not use AdditiveBlending");
  assert.ok(bubbleFn.includes("refract(") && bubbleFn.includes("reflect("), "bubble shader must model reflection & refraction");
  assert.ok(bubbleFn.includes("evalBubbleDisp"), "bubble shader must include capillary deformation");
  assert.ok(matSrc.includes("createBubbleSandDustMaterial"), "bubble emission sand-dust material missing");
  assert.ok(renderSrc.includes("underwater-bubble-ripples"), "bubble emission ripples mesh missing");
  assert.ok(renderSrc.includes("underwater-bubble-sand-puffs"), "bubble emission sand-dust mesh missing");
  assert.ok(renderSrc.includes("measureRenderedBubblePixels"), "bubble GPU pixel measurement helper missing");
  assert.ok(renderSrc.includes("allAdjacentPhasesDistinct"), "bubble adjacent phase distinctness check missing");
  for (const tok of [
    "alphaMedian <= 0.45",
    "rimLuma > bPix.centerLuma",
    "sizeTierCount >= 3",
    "allAdjacentPhasesDistinct"
  ]) {
    assert.ok(smokeSrc.includes(tok), `e2e/smoke.mjs missing A29 bubble assertion "${tok}"`);
  }
});
test("camera sweep broad phase preserves sampled hits, ties and refinement", () => {
  const volumes = buildCameraObstacles(world);
  volumes.unshift({ ...volumes[0], id: "first-in-order" });
  const rng = mulberry32(107);
  let hits = 0;
  let ties = 0;
  for (let ray = 0; ray < 512; ray++) {
    const target = ray % 4 === 0 ? volumes[0] : volumes[Math.floor(rng() * volumes.length)];
    const ax = target.x + rng() * 12 - 6;
    const az = target.z + rng() * 12 - 6;
    const ay = target.minY + rng() * (target.maxY - target.minY + 2) - 1;
    const bx = target.x + rng() * 2 - 1;
    const bz = target.z + rng() * 2 - 1;
    const by = target.minY + rng() * (target.maxY - target.minY);
    const steps = ray % 2 === 0 ? 20 : 36;
    const radius = 0.16 + rng() * 0.12;
    const includeProps = ray % 3 !== 0;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const start = Math.min(0.45, 0.45 / Math.hypot(dx, dy, dz));
    const sampleT = (step) => start + (1 - start) * step / steps;
    const distance = (t, volume) => cameraVolumeSignedDist(ax + dx * t, ay + dy * t, az + dz * t, volume);
    let expected = { hit: false, t: 1, volume: null };
    for (let step = 1; step <= steps; step++) {
      let hi = sampleT(step);
      const volume = volumes.find((entry) => (includeProps || entry.isCollider) && distance(hi, entry) < radius);
      if (!volume) continue;
      let lo = sampleT(step - 1);
      for (let i = 0; i < 5; i++) {
        const mid = (lo + hi) * 0.5;
        if (distance(mid, volume) < radius) hi = mid;
        else lo = mid;
      }
      expected = { hit: true, t: lo, volume };
      hits++;
      if (volume === volumes[0]) ties++;
      break;
    }
    assert.deepEqual(sweepCameraRayObstacles(ax, ay, az, bx, by, bz, volumes, { steps, radius, includeProps }), expected);
  }
  assert.ok(hits > 100 && ties > 0);
});
test("ocean-star camera collision & occlusion solver enforces >= 0.35m clearance and portrait/landscape framing", () => {
  const obstacles = buildCameraObstacles(world);
  assert.ok(obstacles.length >= world.colliders.length, "camera obstacles must include all world colliders");
  const fp = OCEAN_STAR_CAMERAS.freePlay;
  const sp = world.spawn;
  const cp = Math.cos(fp.defaultPitch);
  const sy = Math.sin(fp.defaultPitch);
  for (const [label, dist, fov, aspect] of [
    ["landscape", fp.distLandscape, fp.fovLandscape, 844 / 390],
    ["portrait", fp.distPortrait, fp.fovPortrait, 390 / 844]
  ]) {
    const sol = solveCameraArmOcclusion(sp, sp, 0, sy, cp, fp.eyeHeightOffset, dist, world, obstacles);
    assert.equal(sol.occluded, false, `${label} spawn must not be falsely occluded (hit=${sol.hitId})`);
    assert.ok(Math.abs(sol.armDist - dist) < 0.05, `${label} spawn armDist ${sol.armDist} !== ${dist}`);
    const camPos = {
      x: sp.x,
      y: sp.y + sy * sol.armDist + fp.eyeHeightOffset + sol.extraLift,
      z: sp.z + cp * sol.armDist
    };
    const cl = evaluateCameraClearance(camPos.x, camPos.y, camPos.z, world, obstacles);
    assert.ok(
      cl.minClearance >= CAMERA_COLLISION.minClearance,
      `${label} spawn clearance ${cl.minClearance.toFixed(3)}m < 0.35m (${cl.source})`
    );
    const look = { x: sp.x, y: sp.y + fp.lookHeightOffset, z: sp.z - fp.lookAheadDist };
    const frac = estimateHeroScreenHeightFraction(camPos, look, fov, sp, OCEAN_STAR.heroVisualHeight, aspect);
    assert.ok(
      frac >= 0.18 && frac <= 0.26,
      `${label} spawn hero height ${(frac * 100).toFixed(1)}% outside 18..26%`
    );
  }
  const occCases = [
    { name: "behind-blob-coral", hx: 4.9, hz: 2.6, yaw: 0 },
    { name: "behind-emblem-slab", hx: -5.3, hz: 1.6, yaw: 0 },
    { name: "into-pitted-cliff", hx: -5.8, hz: 0.5, yaw: -Math.PI * 0.5 }
  ];
  for (const c of occCases) {
    const hy = supportHeightAt(c.hx, c.hz, world);
    const hero = { x: c.hx, y: hy, z: c.hz };
    const ox = Math.sin(c.yaw) * cp;
    const oz = Math.cos(c.yaw) * cp;
    const sol = solveCameraArmOcclusion(hero, hero, ox, sy, oz, fp.eyeHeightOffset, fp.distLandscape, world, obstacles);
    assert.equal(sol.occluded, true, `${c.name} must detect occlusion`);
    assert.ok(sol.armDist < fp.distLandscape - 1.5, `${c.name} must pull camera closer (${sol.armDist.toFixed(2)}m)`);
    const rawPos = {
      x: hero.x + ox * sol.armDist,
      y: hero.y + sy * sol.armDist + fp.eyeHeightOffset + sol.extraLift,
      z: hero.z + oz * sol.armDist
    };
    const safe = enforceCameraClearance(rawPos, hero, world, obstacles, CAMERA_COLLISION.safeClearance);
    const cl = evaluateCameraClearance(safe.x, safe.y, safe.z, world, obstacles);
    assert.ok(
      cl.minClearance >= CAMERA_COLLISION.minClearance,
      `${c.name} safe clearance ${cl.minClearance.toFixed(3)}m < 0.35m (${cl.source})`
    );
  }
  const stressPts = [
    { x: 0, y: -1, z: 2 },
    { x: -11.2, y: 2, z: -1.2 },
    { x: 13.4, y: 2.2, z: -2.2 },
    { x: 4.9, y: 1, z: 5.7 },
    { x: 6.1, y: 0.5, z: -8.3 },
    { x: 0.25, y: 20, z: 6 }
  ];
  for (const pt of stressPts) {
    const safe = enforceCameraClearance(pt, sp, world, obstacles, CAMERA_COLLISION.safeClearance);
    const cl = evaluateCameraClearance(safe.x, safe.y, safe.z, world, obstacles);
    assert.ok(
      cl.minClearance >= CAMERA_COLLISION.minClearance,
      `stress point (${pt.x},${pt.y},${pt.z}) resolved clearance ${cl.minClearance.toFixed(3)}m < 0.35m (${cl.source})`
    );
    assert.ok(
      safe.y <= CAMERA_COLLISION.maxCameraY + 1e-4,
      `stress point (${pt.x},${pt.y},${pt.z}) breached underwater camera ceiling: y=${safe.y.toFixed(3)} > ${CAMERA_COLLISION.maxCameraY}`
    );
  }
});
test("ocean-star expanded world delivers >= 4x walkable area, 3-tier near/mid/far geometry with decreasing density, and 8-sector proximity landmarks", () => {
  const minTargetArea = WORLD_EXPANSION_SPEC.baselineWalkableAreaM2 * WORLD_EXPANSION_SPEC.minExpansionFactor;
  assert.ok(
    report.walkableAreaM2 >= minTargetArea,
    `walkableAreaM2 ${report.walkableAreaM2.toFixed(1)} < 4x baseline (${minTargetArea} m\xB2)`
  );
  const counts = { near: 0, mid: 0, far: 0 };
  for (const p of world.placements) {
    counts[p.tier]++;
  }
  assert.ok(counts.near >= 150, `near tier count ${counts.near} < 150`);
  assert.ok(counts.mid >= 100, `mid tier count ${counts.mid} < 100`);
  assert.ok(counts.far >= 30, `far tier count ${counts.far} < 30`);
  const nearArea = Math.PI * WORLD_EXPANSION_SPEC.nearRadiusM ** 2;
  const midArea = Math.PI * (WORLD_EXPANSION_SPEC.midRadiusM ** 2 - WORLD_EXPANSION_SPEC.nearRadiusM ** 2);
  const farArea = Math.PI * (120 ** 2 - WORLD_EXPANSION_SPEC.midRadiusM ** 2);
  const nearDensity = counts.near / nearArea;
  const midDensity = counts.mid / midArea;
  const farDensity = counts.far / farArea;
  assert.ok(nearDensity > midDensity, `expected nearDensity (${nearDensity.toFixed(4)}) > midDensity (${midDensity.toFixed(4)})`);
  assert.ok(midDensity > farDensity && farDensity > 0, `expected midDensity (${midDensity.toFixed(4)}) > farDensity (${farDensity.toFixed(5)}) > 0`);
  const sectors = new Set(world.proximityLandmarks.map((l) => l.sector));
  for (const dir of ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]) {
    assert.ok(sectors.has(dir), `missing proximity-LOD landmark in compass sector ${dir}`);
  }
  for (const lm of world.proximityLandmarks) {
    const y = supportHeightAt(lm.walkableApproach.x, lm.walkableApproach.z, world);
    assert.equal(
      overlapsCollider(lm.walkableApproach.x, lm.walkableApproach.z, y, OCEAN_STAR.playerRadius, world),
      false,
      `proximity landmark ${lm.id} walkableApproach overlaps collider`
    );
  }
  for (let i = 0; i < 8; i++) {
    const ang = i / 8 * Math.PI * 2;
    const hMid = terrainHeightAt(Math.sin(ang) * 55, 6 + Math.cos(ang) * 55);
    const hFar = terrainHeightAt(Math.sin(ang) * 105, 6 + Math.cos(ang) * 105);
    assert.ok(hMid > 0.05 && hFar > 1, `terrain drop-off detected at dir ${i}: hMid=${hMid}, hFar=${hFar}`);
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
function makeSyntheticWorld(opts) {
  return {
    placements: [],
    colliders: opts.colliders ?? [],
    steps: opts.steps ?? [],
    anchors: world.anchors,
    spawn: { x: 0, y: 0, z: 2, heading: Math.PI },
    atmosphere: world.atmosphere,
    proximityLandmarks: [],
    ecology: world.ecology,
    biomes: world.biomes,
    terrainHeight: opts.terrainHeight ?? (() => 0)
  };
}
test("A36 walkable slope: 50\xB0 passable (straight, diagonal, zero slip on stop) and 55\xB0 blocked", () => {
  const dt = 1 / 60;
  assert.equal(isSlopeWalkable(50), true, "50\xB0 must be walkable");
  assert.equal(isSlopeWalkable(55), false, "55\xB0 must NOT be walkable");
  const tan50 = Math.tan(50 * Math.PI / 180);
  const w50 = makeSyntheticWorld({
    terrainHeight: (_x, z) => z < 0 ? -z * tan50 : 0
  });
  const walker50 = new OceanStarWalker({ x: 0, y: 0, z: 1, heading: Math.PI });
  for (let i = 0; i < 120; i++) {
    walker50.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, w50);
  }
  assert.ok(walker50.z < -2, `failed to climb 50\xB0 slope: z=${walker50.z.toFixed(2)}`);
  assert.ok(walker50.y > 2.5, `insufficient height gain on 50\xB0 slope: y=${walker50.y.toFixed(2)}`);
  assert.ok(
    Math.abs(walker50.y - supportHeightAt(walker50.x, walker50.z, w50)) <= 0.02,
    `walker drifted off 50\xB0 surface normal: y=${walker50.y} vs ground=${supportHeightAt(walker50.x, walker50.z, w50)}`
  );
  assert.equal(walker50.grounded, true, "walker must stay grounded on 50\xB0 slope");
  const diagStartX = walker50.x;
  const diagStartY = walker50.y;
  for (let i = 0; i < 60; i++) {
    walker50.update(dt, { moveX: 0.707, moveY: 0.707, run: false, camYaw: 0 }, w50);
  }
  assert.ok(walker50.x > diagStartX + 1, `diagonal 50\xB0 climb stalled in X: ${diagStartX} -> ${walker50.x}`);
  assert.ok(walker50.y > diagStartY + 1, `diagonal 50\xB0 climb stalled in Y: ${diagStartY} -> ${walker50.y}`);
  const stopX = walker50.x;
  const stopY = walker50.y;
  const stopZ = walker50.z;
  for (let i = 0; i < 90; i++) {
    walker50.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, w50);
  }
  assert.equal(walker50.x, stopX, `slid in X on 50\xB0 slope: ${stopX} -> ${walker50.x}`);
  assert.equal(walker50.z, stopZ, `slid in Z on 50\xB0 slope: ${stopZ} -> ${walker50.z}`);
  assert.ok(Math.abs(walker50.y - stopY) < 5e-3, `slid in Y on 50\xB0 slope: ${stopY} -> ${walker50.y}`);
  const tan55 = Math.tan(55 * Math.PI / 180);
  const w55 = makeSyntheticWorld({
    terrainHeight: (_x, z) => z < 0 ? -z * tan55 : 0
  });
  const walker55 = new OceanStarWalker({ x: 0, y: 0, z: 1, heading: Math.PI });
  for (let i = 0; i < 120; i++) {
    walker55.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, w55);
  }
  assert.ok(
    walker55.y < 0.25 && walker55.z > -0.2,
    `55\xB0 slope must be unwalkable, but climbed to z=${walker55.z.toFixed(2)}, y=${walker55.y.toFixed(2)}`
  );
  const slideStartX = walker55.x;
  for (let i = 0; i < 60; i++) {
    walker55.update(dt, { moveX: 0.707, moveY: 0.707, run: false, camYaw: 0 }, w55);
  }
  assert.ok(walker55.x > slideStartX + 1, `failed to slide along 55\xB0 slope contour: dx=${(walker55.x - slideStartX).toFixed(2)}`);
  assert.ok(walker55.y < 0.25, `climbed 55\xB0 slope during diagonal slide: y=${walker55.y.toFixed(2)}`);
});
test("A31/A35 stairs bottom-to-top (>=2.5m climb), front-of-stairs 2s forward never stalls, smooth <=0.35m auto-step", () => {
  const dt = 1 / 60;
  const walkableTiers = SANDSTONE_TERRACE_TIERS.filter((t) => t.walkable);
  assert.ok(walkableTiers.length >= 10, `expected >= 10 walkable stair tiers, got ${walkableTiers.length}`);
  assert.ok(
    report.maxReachableY >= 3,
    `flood-fill maxReachableY ${report.maxReachableY.toFixed(2)}m < 3.0m (stairs summit unreachable!)`
  );
  const startPt = terraceLocalToWorld(sandstoneTerraceCenterU(-0.8), -0.8);
  const summitPt = terraceLocalToWorld(sandstoneTerraceCenterU(11.4), 11.4);
  const startY = supportHeightAt(startPt.x, startPt.z, world);
  const w = new OceanStarWalker({ x: startPt.x, y: startY, z: startPt.z, heading: Math.PI });
  let maxStallSec = 0;
  let curStallSec = 0;
  let maxVisualStepDeltaY = 0;
  for (let f = 0; f < 120; f++) {
    const px = w.x;
    const pz = w.z;
    const toDx = summitPt.x - w.x;
    const toDz = summitPt.z - w.z;
    const aimYaw = Math.atan2(-toDx, -toDz);
    w.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: aimYaw, baseWalkSpeed: 2.15 }, world);
    const moved = Math.hypot(w.x - px, w.z - pz);
    if (moved < 4e-3) {
      curStallSec += dt;
      if (curStallSec > maxStallSec) maxStallSec = curStallSec;
    } else {
      curStallSec = 0;
    }
    if (Math.abs(w.lastStepDeltaY) > maxVisualStepDeltaY) maxVisualStepDeltaY = Math.abs(w.lastStepDeltaY);
  }
  const dist2s = Math.hypot(w.x - startPt.x, w.z - startPt.z);
  assert.ok(dist2s >= 2.5, `stalled in front of stairs during 2s forward: dist=${dist2s.toFixed(2)}m`);
  assert.ok(w.y > startY + 0.5, `did not climb stairs during 2s forward: ${startY.toFixed(2)} -> ${w.y.toFixed(2)}`);
  assert.ok(maxStallSec <= 0.5, `stalled ${maxStallSec.toFixed(2)}s > 0.5s in front of stairs`);
  for (let f = 0; f < 420; f++) {
    const px = w.x;
    const pz = w.z;
    const toDx = summitPt.x - w.x;
    const toDz = summitPt.z - w.z;
    const rem = Math.hypot(toDx, toDz);
    if (rem < 0.35) break;
    const aimYaw = Math.atan2(-toDx, -toDz);
    w.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: aimYaw, baseWalkSpeed: 2.15 }, world);
    const moved = Math.hypot(w.x - px, w.z - pz);
    if (moved < 4e-3) {
      curStallSec += dt;
      if (curStallSec > maxStallSec) maxStallSec = curStallSec;
    } else {
      curStallSec = 0;
    }
    if (Math.abs(w.lastStepDeltaY) > maxVisualStepDeltaY) maxVisualStepDeltaY = Math.abs(w.lastStepDeltaY);
  }
  for (let f = 0; f < 20; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, world);
  }
  const climbGain = w.y - startY;
  assert.ok(climbGain >= 2.5, `stair climb elevation gain ${climbGain.toFixed(2)}m < 2.5m (start=${startY.toFixed(2)}, top=${w.y.toFixed(2)})`);
  assert.ok(maxStallSec <= 0.5, `stalled ${maxStallSec.toFixed(2)}s > 0.5s during stair climb`);
  assert.ok(
    maxVisualStepDeltaY <= 0.14,
    `auto-step visual Y teleported ${maxVisualStepDeltaY.toFixed(3)}m in 1 frame (> 0.14m)`
  );
  assert.ok(
    Math.abs(w.y - supportHeightAt(w.x, w.z, world)) <= 0.02,
    `summit standing y error > 2cm: y=${w.y.toFixed(3)} vs ground=${supportHeightAt(w.x, w.z, world).toFixed(3)}`
  );
  let downStallSec = 0;
  let curDownStall = 0;
  for (let f = 0; f < 540; f++) {
    const px = w.x;
    const pz = w.z;
    const toDx = startPt.x - w.x;
    const toDz = startPt.z - w.z;
    if (Math.hypot(toDx, toDz) < 0.45) break;
    const aimYaw = Math.atan2(-toDx, -toDz);
    w.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: aimYaw, baseWalkSpeed: 2.15 }, world);
    const moved = Math.hypot(w.x - px, w.z - pz);
    if (moved < 4e-3) {
      curDownStall += dt;
      if (curDownStall > downStallSec) downStallSec = curDownStall;
    } else {
      curDownStall = 0;
    }
  }
  for (let f = 0; f < 20; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, world);
  }
  assert.ok(w.y < startY + 0.5, `failed to descend stairs cleanly: y=${w.y.toFixed(2)} vs start=${startY.toFixed(2)}`);
  assert.ok(downStallSec <= 0.5, `stalled ${downStallSec.toFixed(2)}s > 0.5s descending stairs`);
});
test("A35+A37 high ledges via ascend-then-descend (0.48-0.58m), auto-step <=0.35m, capsule slides past small rocks", () => {
  const dt = 1 / 60;
  const wStep = makeSyntheticWorld({
    steps: [
      { id: "s-35", tag: "terrace-step", cx: 0, cz: -1.5, halfX: 2, halfZ: 1, rotY: 0, topY: 0.35 },
      { id: "s-48", tag: "terrace-step", cx: 6, cz: -1.5, halfX: 2, halfZ: 1, rotY: 0, topY: 0.48 },
      { id: "s-58", tag: "terrace-step", cx: 12, cz: -1.5, halfX: 2, halfZ: 1, rotY: 0, topY: 0.58 }
    ]
  });
  const autoW = new OceanStarWalker({ x: 0, y: 0, z: 0.2, heading: Math.PI });
  let maxAutoJumpY = 0;
  for (let i = 0; i < 60; i++) {
    autoW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, wStep);
    maxAutoJumpY = Math.max(maxAutoJumpY, Math.abs(autoW.lastStepDeltaY));
  }
  assert.ok(autoW.z < -0.6 && Math.abs(autoW.y - 0.35) <= 0.02, `failed 0.35m auto-step: z=${autoW.z.toFixed(2)}, y=${autoW.y.toFixed(3)}`);
  assert.ok(maxAutoJumpY < 0.14, `0.35m auto-step snapped vertically: max\u0394Y=${maxAutoJumpY.toFixed(3)}m`);
  const walk48 = new OceanStarWalker({ x: 6, y: 0, z: 0.2, heading: Math.PI });
  for (let i = 0; i < 45; i++) {
    walk48.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, wStep);
  }
  assert.ok(walk48.y < 0.05, `should not auto-step 0.48m ledge without ascending: y=${walk48.y.toFixed(3)}`);
  for (const [label, x0, expectedY] of [
    ["0.48m ledge", 6, 0.48],
    ["0.58m ledge", 12, 0.58]
  ]) {
    const sw = new OceanStarWalker({ x: x0, y: 0, z: 0.2, heading: Math.PI });
    for (let f = 0; f < 50; f++) {
      sw.update(dt, { moveX: 0, moveY: 1, run: false, ascend: true, descend: false, camYaw: 0, baseWalkSpeed: 2.6 }, wStep);
      if (sw.z < -1.1 && sw.y > expectedY + 0.25) break;
    }
    assert.equal(sw.grounded, false, `${label}: walker should be swimming above ledge before descending`);
    assert.ok(sw.z < -0.7, `${label}: failed to swim horizontally over ledge: z=${sw.z.toFixed(2)}`);
    let landedOnLedge = false;
    for (let f = 0; f < 90; f++) {
      sw.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: true, camYaw: 0, baseWalkSpeed: 2.6 }, wStep);
      if (sw.grounded && sw.z < -0.5) {
        landedOnLedge = true;
        break;
      }
    }
    assert.equal(landedOnLedge, true, `failed to ascend+descend onto ${label}: pos=(${sw.x.toFixed(2)}, ${sw.y.toFixed(2)}, ${sw.z.toFixed(2)})`);
    assert.equal(sw.swimState, "ground", `${label}: expected swimState='ground' after landing`);
    assert.ok(
      Math.abs(sw.y - expectedY) <= 0.02,
      `${label} landing y=${sw.y.toFixed(3)} !== ${expectedY} (\xB12cm)`
    );
  }
  const wRock = makeSyntheticWorld({
    colliders: [
      { kind: "cylinder", id: "small-rock", placementId: "r1", x: 0, z: -1.5, radius: 0.65, minY: -0.5, maxY: 0.9 },
      { kind: "box", id: "diag-wall", placementId: "w1", cx: 6, cz: -2, halfX: 2.5, halfZ: 0.4, rotY: 0.4, minY: -0.5, maxY: 4 }
    ]
  });
  const rockW = new OceanStarWalker({ x: 0, y: 0, z: 0.5, heading: Math.PI });
  let maxRockStall = 0;
  let curRockStall = 0;
  for (let f = 0; f < 150; f++) {
    const px = rockW.x;
    const pz = rockW.z;
    rockW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, wRock);
    if (Math.hypot(rockW.x - px, rockW.z - pz) < 4e-3) {
      curRockStall += dt;
      maxRockStall = Math.max(maxRockStall, curRockStall);
    } else {
      curRockStall = 0;
    }
  }
  assert.ok(rockW.z < -2.4, `stuck on small rock: final pos=(${rockW.x.toFixed(2)}, ${rockW.z.toFixed(2)})`);
  assert.ok(maxRockStall <= 0.5, `stalled ${maxRockStall.toFixed(2)}s > 0.5s on small rock`);
  const wallW = new OceanStarWalker({ x: 6, y: 0, z: 0, heading: Math.PI });
  let wallSlideDist = 0;
  for (let f = 0; f < 120; f++) {
    const px = wallW.x;
    const pz = wallW.z;
    wallW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, wRock);
    wallSlideDist += Math.hypot(wallW.x - px, wallW.z - pz);
  }
  assert.ok(wallSlideDist >= 2.2, `failed to slide along angled wall: dist=${wallSlideDist.toFixed(2)}m`);
  assert.ok(Math.abs(wallW.x - 6) >= 0.8, `did not slide laterally along wall: x=${wallW.x.toFixed(2)}`);
});
test("A38 \u2461\u2462\u2466 material class presets are pairwise distinct and postprocess/value-hierarchy wiring is intact", () => {
  assert.deepEqual([...MATERIAL_CLASS_IDS], ["coral", "shell", "rock", "sand", "seagrass"]);
  const classes = MATERIAL_CLASS_IDS.map((id) => OCEAN_STAR_MATERIAL_CLASSES[id]);
  assert.equal(new Set(classes.map((c) => c.roughness)).size, 5, "roughness must differ across all 5 classes");
  assert.equal(new Set(classes.map((c) => c.metalness)).size, 5, "metalness must differ across all 5 classes");
  assert.equal(new Set(classes.map((c) => c.rimStrength)).size, 5, "rimStrength must differ across all 5 classes");
  assert.equal(new Set(classes.map((c) => c.rimPower)).size, 5, "rimPower must differ across all 5 classes");
  assert.equal(new Set(classes.map((c) => c.specStrength)).size, 5, "specStrength must differ across all 5 classes");
  const { coral, shell, rock, sand, seagrass } = OCEAN_STAR_MATERIAL_CLASSES;
  assert.ok(coral.roughness >= 0.75 && coral.subsurfaceStrength >= 0.3, "coral must be matte + subsurface translucent");
  assert.ok(
    shell.roughness <= 0.25 && shell.iridescenceStrength >= 0.4 && shell.metalness > rock.metalness,
    "shell must be iridescent + low roughness"
  );
  assert.ok(
    rock.roughness >= 0.85 && rock.creviceAoStrength >= 0.55,
    "rock must be high roughness + strong crevice AO"
  );
  assert.ok(
    sand.grainStrength >= 0.18 && sand.wetSpecStrength >= 0.35,
    "sand must have quartz grain sparkle + wet-zone specular"
  );
  assert.ok(
    seagrass.doubleSided === true && seagrass.translucencyStrength >= 0.45,
    "seagrass must be double-sided + translucent"
  );
  const root = process.cwd();
  const matSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/materials.ts"), "utf8");
  const glbSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/glb-loader.ts"), "utf8");
  const postSrc = readFileSync(path.resolve(root, "src/render/postprocess.ts"), "utf8");
  assert.ok(matSrc.includes("export const MATERIAL_CLASS_PRESETS"), "materials.ts must export MATERIAL_CLASS_PRESETS");
  assert.ok(matSrc.includes("fgFrameRock") && matSrc.includes("fgFrameSeagrass"), "materials.ts must define darkened foreground framing materials");
  assert.ok(matSrc.includes("uSubsurfaceStr") && matSrc.includes("uIridescenceStr") && matSrc.includes("uTranslucencyStr"), "materials.ts must render SSS, iridescence, and double-sided translucency");
  assert.ok(glbSrc.includes("MATERIAL_CLASS_PRESETS") && glbSrc.includes("GLB_MATERIAL_CLASS_MAP"), "glb-loader.ts must classify GLB materials via MATERIAL_CLASS_PRESETS");
  assert.ok(postSrc.includes("VIGNETTE_STRENGTH = 0.08"), "postprocess.ts must configure 8% vignette");
  assert.ok(
    postSrc.includes("uDofQuality") && postSrc.includes("computeCoc") && postSrc.includes("nearCoc") && postSrc.includes("farCoc") && postSrc.includes("depthWeight"),
    "postprocess.ts must implement depth-aware near/far DOF"
  );
  assert.ok(
    postSrc.includes("OceanStarColorGradeShader") && postSrc.includes("splitTint"),
    "postprocess.ts must implement cyan-violet shadow / warm highlight split-toning"
  );
});
test("A39/A40/A45 color & saturation discipline: vivid clean REF6 band (1.00-1.12x), per-category caps, 8%/20m monotonic distance desat, emissive x0.7, bloom & warm-gold/cool-blue lighting", () => {
  assert.ok(
    OCEAN_STAR_COLOR_SPEC.globalMedianSatRatioMin >= 1 && OCEAN_STAR_COLOR_SPEC.globalMedianSatRatioMax <= 1.12,
    `globalMedianSatRatio band [${OCEAN_STAR_COLOR_SPEC.globalMedianSatRatioMin}, ${OCEAN_STAR_COLOR_SPEC.globalMedianSatRatioMax}] outside [1.00, 1.12]`
  );
  assert.equal(OCEAN_STAR_COLOR_SPEC.meanLumaMin, 135);
  assert.equal(OCEAN_STAR_COLOR_SPEC.meanLumaMax, 155);
  assert.ok(OCEAN_STAR_COLOR_SPEC.darkFracMax <= 0.015, `darkFracMax ${OCEAN_STAR_COLOR_SPEC.darkFracMax} > 0.015`);
  assert.ok(OCEAN_STAR_COLOR_SPEC.top1PctLumaMax <= 250, `top1PctLumaMax ${OCEAN_STAR_COLOR_SPEC.top1PctLumaMax} > 250`);
  assert.equal(OCEAN_STAR_COLOR_SPEC.highSatThreshold, 0.85);
  assert.ok(
    OCEAN_STAR_COLOR_SPEC.highSatMaxAreaFrac <= 0.02,
    `highSatMaxAreaFrac ${OCEAN_STAR_COLOR_SPEC.highSatMaxAreaFrac} > 0.02`
  );
  assert.ok(MATERIAL_SATURATION_CAPS.coral <= 0.64, `coral cap ${MATERIAL_SATURATION_CAPS.coral} > 0.64`);
  assert.ok(MATERIAL_SATURATION_CAPS.rock <= 0.46, `rock cap ${MATERIAL_SATURATION_CAPS.rock} > 0.46`);
  assert.ok(MATERIAL_SATURATION_CAPS.sand <= 0.42, `sand cap ${MATERIAL_SATURATION_CAPS.sand} > 0.42`);
  assert.ok(MATERIAL_SATURATION_CAPS.seagrass <= 0.56, `seagrass cap ${MATERIAL_SATURATION_CAPS.seagrass} > 0.56`);
  const toxicSamples = [16711935, 65535, 16733440, 2293538, 1131775, 16720554];
  for (const [cat, cap] of Object.entries(MATERIAL_SATURATION_CAPS)) {
    for (const hex of toxicSamples) {
      const clampedHex = clampRgbHexSaturation(hex, cap);
      const hsv = rgbHexToHsv(clampedHex);
      assert.ok(
        hsv.s <= cap + 1e-4,
        `${cat} hex clamp failed for #${hex.toString(16)}: sat=${hsv.s.toFixed(4)} > ${cap}`
      );
      const origHsv = rgbHexToHsv(hex);
      assert.ok(
        circularHueDiffDeg(origHsv.h, hsv.h) <= 2.5,
        `${cat} hex clamp drifted hue too much: ${origHsv.h.toFixed(1)}\xB0 -> ${hsv.h.toFixed(1)}\xB0`
      );
    }
    const [cr, cg, cb] = clampRgb01Saturation(0.92, 0.12, 0.84, cap);
    const clampedHsv = rgb01ToHsv(cr, cg, cb);
    assert.ok(Math.abs(clampedHsv.s - cap) < 1e-4, `${cat} exact float clamp ${clampedHsv.s} !== ${cap}`);
    const origLuma = 0.2126 * 0.92 + 0.7152 * 0.12 + 0.0722 * 0.84;
    const newLuma = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
    assert.ok(Math.abs(origLuma - newLuma) < 1e-4, `${cat} clamp altered luma: ${origLuma} -> ${newLuma}`);
  }
  assert.equal(OCEAN_STAR_COLOR_SPEC.distanceDesat.stepMeters, 20);
  assert.equal(OCEAN_STAR_COLOR_SPEC.distanceDesat.ratePerStep, 0.08);
  assert.equal(evaluateDistanceDesatFactor(0), 0);
  assert.ok(
    Math.abs(evaluateDistanceDesatFactor(20) - 0.08) < 1e-6,
    `20m desat expected 0.08, got ${evaluateDistanceDesatFactor(20)}`
  );
  const dists = [0, 20, 40, 60, 80, 100, 140];
  let prevDesat = -1;
  let prevSat = 1;
  const fogRgb = [92 / 255, 116 / 255, 140 / 255];
  const nearCoralRgb = [220 / 255, 162 / 255, 114 / 255];
  for (const d of dists) {
    const f = evaluateDistanceDesatFactor(d);
    assert.ok(f > prevDesat, `distance desat factor not strictly increasing at ${d}m: ${f} <= ${prevDesat}`);
    prevDesat = f;
    const out = applyDistanceDesaturation(nearCoralRgb, fogRgb, d);
    const outSat = rgb01ToHsv(out[0], out[1], out[2]).s;
    assert.ok(outSat < prevSat, `desaturated coral sat not strictly decreasing at ${d}m: ${outSat} >= ${prevSat}`);
    prevSat = outSat;
  }
  assert.ok(
    Math.abs(OCEAN_STAR_COLOR_SPEC.emissiveScale - 0.7) < 1e-6,
    `emissiveScale expected 0.7, got ${OCEAN_STAR_COLOR_SPEC.emissiveScale}`
  );
  assert.ok(
    OCEAN_STAR_COLOR_SPEC.bloom.threshold >= 1.2,
    `bloom threshold ${OCEAN_STAR_COLOR_SPEC.bloom.threshold} not raised >= 1.20`
  );
  assert.ok(
    OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh <= 0.1 && OCEAN_STAR_COLOR_SPEC.bloom.strengthMedium <= 0.08,
    `bloom strength not lowered: high=${OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh}, med=${OCEAN_STAR_COLOR_SPEC.bloom.strengthMedium}`
  );
  const sunHsv = rgbHexToHsv(OCEAN_STAR_COLOR_SPEC.lighting.sunColorHex);
  const hemiSkyHsv = rgbHexToHsv(OCEAN_STAR_COLOR_SPEC.lighting.hemiSkyHex);
  const hemiGroundHsv = rgbHexToHsv(OCEAN_STAR_COLOR_SPEC.lighting.hemiGroundHex);
  const scatterHsv = rgbHexToHsv(OCEAN_STAR_COLOR_SPEC.lighting.scatterFillHex);
  assert.ok(
    sunHsv.h >= 25 && sunHsv.h <= 58 && sunHsv.s > 0.05 && sunHsv.s <= OCEAN_STAR_COLOR_SPEC.lighting.maxKeySat,
    `warm-gold key light out of low-sat warm band: hue=${sunHsv.h.toFixed(1)}\xB0, sat=${sunHsv.s.toFixed(3)}`
  );
  for (const [label, hsv] of [
    ["hemiSky", hemiSkyHsv],
    ["hemiGround", hemiGroundHsv],
    ["scatterFill", scatterHsv]
  ]) {
    assert.ok(
      hsv.h >= 190 && hsv.h <= 235 && hsv.s <= OCEAN_STAR_COLOR_SPEC.lighting.maxCoolLightSat,
      `${label} cool-blue light out of low-sat cool band: hue=${hsv.h.toFixed(1)}\xB0, sat=${hsv.s.toFixed(3)}`
    );
  }
  const matsSrc = readFileSync(path.resolve("src/render/assets/ocean-star/materials.ts"), "utf8");
  const glbSrc = readFileSync(path.resolve("src/render/assets/ocean-star/glb-loader.ts"), "utf8");
  const fogSrc = readFileSync(path.resolve("src/render/assets/ocean-star/fogRig.ts"), "utf8");
  const postSrc = readFileSync(path.resolve("src/render/postprocess.ts"), "utf8");
  assert.ok(fogSrc.includes("osClampSrgbSaturation"), "fogRig.ts must export osClampSrgbSaturation GLSL helper");
  assert.ok(fogSrc.includes("osDesatAmt"), "fogRig.ts must apply 8%/20m distance desaturation in GLSL");
  assert.ok(matsSrc.includes("osClampSrgbSaturation") && matsSrc.includes("uSandMaxSat"), "materials.ts must enforce per-category shader clamp");
  assert.ok(glbSrc.includes("osClampSrgbSaturation") && glbSrc.includes("OCEAN_STAR_COLOR_SPEC.emissiveScale"), "glb-loader.ts must clamp saturation & scale emissive x0.7");
  assert.ok(postSrc.includes("OceanStarColorGradeShader") && postSrc.includes("OCEAN_STAR_COLOR_SPEC.bloom.threshold"), "postprocess.ts must wire ColorGradePass & A40 bloom spec");
});
test("A39/A27/A38 golden underwater sunlight, warm godrays, soft PCF shadows, and measure-look assertions are wired", () => {
  const root = process.cwd();
  const oceanStarSrc = readFileSync(path.resolve(root, "src/render/ocean-star.ts"), "utf8");
  const materialsSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/materials.ts"), "utf8");
  const measureLookSrc = readFileSync(path.resolve(root, "scripts/measure-look.mjs"), "utf8");
  const sunHexMatch = oceanStarSrc.match(/new THREE\.DirectionalLight\(0x([0-9a-fA-F]{6})/);
  assert.ok(sunHexMatch, "expected main DirectionalLight hex color in src/render/ocean-star.ts");
  const sunHex = parseInt(sunHexMatch[1], 16);
  const sR = sunHex >> 16 & 255;
  const sG = sunHex >> 8 & 255;
  const sB = sunHex & 255;
  assert.equal(sR, 255, `main sun light red channel expected 0xff, got 0x${sR.toString(16)}`);
  assert.ok(sG >= 184 && sG <= 207, `main sun light green channel 0x${sG.toString(16)} outside #ffb85c..#ffcf8f`);
  assert.ok(sB >= 92 && sB <= 143, `main sun light blue channel 0x${sB.toString(16)} outside #ffb85c..#ffcf8f`);
  assert.ok(oceanStarSrc.includes("THREE.PCFShadowMap"), "expected PCF shadow filtering");
  assert.ok(OCEAN_STAR_HIGH_BASELINE.shadow.radius >= 3, "expected baseline soft shadow radius >= 3.0");
  const grSurfMatch = materialsSrc.match(/uColorSurface:\s*\{\s*value:\s*new THREE\.Color\(0x([0-9a-fA-F]{6})\)/);
  const grDeepMatch = materialsSrc.match(/uColorDeep:\s*\{\s*value:\s*new THREE\.Color\(0x([0-9a-fA-F]{6})\)/);
  assert.ok(grSurfMatch && grDeepMatch, "expected godray uColorSurface and uColorDeep hex colors");
  for (const [name, hexStr] of [
    ["uColorSurface", grSurfMatch[1]],
    ["uColorDeep", grDeepMatch[1]]
  ]) {
    const c = parseInt(hexStr, 16);
    const r = c >> 16 & 255;
    const b = c & 255;
    assert.ok(r / Math.max(1, b) >= 1.5, `godray ${name} (0x${hexStr}) should be warm gold (R/B >= 1.5)`);
  }
  assert.ok(measureLookSrc.includes("godRayRB >= 1.15"), "measure-look missing godRay R/B >= 1.15 assertion");
  assert.ok(measureLookSrc.includes("shadowBR >= 1.1"), "measure-look missing shadow B/R >= 1.10 assertion");
  assert.ok(measureLookSrc.includes("sunMetrics.monotonic"), "measure-look missing vertical monotonic brightness assertion");
  assert.ok(measureLookSrc.includes("cmp.satPass") && measureLookSrc.includes("cmp.huePass"), "measure-look missing sat/hue gate");
});
test("A38 \u2463 underwater life: 3 fish depth layers with >=2x baseline count, drifting jellyfish, schooling small fish, 3 seagrass zones & algae ribbons with phase offsets", () => {
  const eco = world.ecology;
  const layersPresent = new Set(eco.fishSchools.map((s) => s.depthLayer));
  assert.equal(layersPresent.size, 3, `expected 3 fish depth layers, got ${layersPresent.size}`);
  for (const layer of FISH_DEPTH_LAYERS) {
    assert.ok(layersPresent.has(layer), `missing fish depth layer "${layer}"`);
  }
  const totalFish = eco.fishSchools.reduce((acc, s) => acc + s.count, 0);
  assert.ok(
    totalFish >= BASELINE_FISH_COUNT * 2,
    `fish total ${totalFish} must be >= 2x baseline (${BASELINE_FISH_COUNT * 2})`
  );
  const fishPhases = new Set(eco.fishSchools.map((s) => s.phaseOffset));
  assert.equal(fishPhases.size, eco.fishSchools.length, "each fish school must have a distinct phaseOffset");
  assert.ok(eco.jellyfish.length >= 12, `jellyfish count ${eco.jellyfish.length} < 12`);
  const jPhases = new Set(eco.jellyfish.map((j) => Number(j.phase.toFixed(3))));
  assert.equal(jPhases.size, eco.jellyfish.length, "jellyfish must have distinct phases");
  const j0 = evaluateJellyfishPos(eco.jellyfish[0], 0);
  const j1 = evaluateJellyfishPos(eco.jellyfish[0], 1.1);
  assert.ok(Math.hypot(j1.x - j0.x, j1.y - j0.y, j1.z - j0.z) > 0.08, "jellyfish must animate/drift over time");
  assert.ok(eco.smallFishShoals.length >= 4, `smallFishShoals ${eco.smallFishShoals.length} < 4`);
  const smallTotal = eco.smallFishShoals.reduce((acc, s) => acc + s.count, 0);
  assert.ok(smallTotal >= 60, `small fish total ${smallTotal} < 60`);
  const sf0 = evaluateSmallFishPos(eco.smallFishShoals[0], 0, 0);
  const sf1 = evaluateSmallFishPos(eco.smallFishShoals[0], 0, 1);
  assert.ok(Math.hypot(sf1.x - sf0.x, sf1.z - sf0.z) > 0.25, "small fish must swim along shoal loop");
  const sgZones = new Set(eco.seagrassBands.map((b) => b.zone));
  assert.equal(sgZones.size, SEAGRASS_ZONE_IDS.length, `expected 3 seagrass zones, got ${sgZones.size}`);
  const sgPhases = new Set(eco.seagrassBands.map((b) => b.phaseOffset));
  assert.equal(sgPhases.size, eco.seagrassBands.length, "seagrass bands must have distinct phase offsets");
  assert.ok(eco.algaeRibbons.length >= 24, `algaeRibbons count ${eco.algaeRibbons.length} < 24`);
  const ar0 = evaluateAlgaeRibbonPos(eco.algaeRibbons[0], 0);
  const ar1 = evaluateAlgaeRibbonPos(eco.algaeRibbons[0], 1.2);
  assert.ok(Math.hypot(ar1.x - ar0.x, ar1.y - ar0.y, ar1.z - ar0.z) > 0.05, "algae ribbons must drift/undulate over time");
});
test("A38 \u2464+\u2465 water reflection shaders & camera framing (height lowered 0.3\u20130.5m, narrower FOV, foreground frame in FOV & non-blocking hero)", () => {
  const matSrc = readFileSync(path.resolve(process.cwd(), "src/render/assets/ocean-star/materials.ts"), "utf8");
  const renderSrc = readFileSync(path.resolve(process.cwd(), "src/render/ocean-star.ts"), "utf8");
  assert.ok(matSrc.includes("uSceneReflectionMap"), "water reflection texture uniform missing");
  assert.ok(matSrc.includes("waterTransition") && matSrc.includes("hasShorelineFoam"), "3-stage shore transition & foam metadata missing");
  assert.ok(matSrc.includes("stageWetSand") && matSrc.includes("stageShallow") && matSrc.includes("stageDeep"), "3-stage wet-sand/shallow/deep shader bands missing");
  assert.ok(matSrc.includes("foamBandMask"), "shoreline foam band shader missing");
  assert.ok(renderSrc.includes("renderWaterReflection") && renderSrc.includes("measureWaterReflectionPixels"), "live planar reflection pass & pixel probe missing");
  const fp = OCEAN_STAR_CAMERAS.freePlay;
  const base = OCEAN_STAR_CAMERA_BASELINE;
  const landBaseY = world.spawn.y + base.eyeHeightOffset + Math.sin(base.defaultPitch) * base.distLandscape;
  const landNewY = world.spawn.y + fp.eyeHeightOffset + Math.sin(fp.defaultPitch) * fp.distLandscape;
  const landDrop = landBaseY - landNewY;
  assert.ok(landDrop >= 0.3 && landDrop <= 0.5, `landscape default cam height drop ${landDrop.toFixed(3)}m outside 0.30..0.50m`);
  const portBaseY = world.spawn.y + base.eyeHeightOffset + Math.sin(base.defaultPitch) * base.distPortrait;
  const portNewY = world.spawn.y + fp.eyeHeightOffset + Math.sin(fp.defaultPitch) * fp.distPortrait;
  const portDrop = portBaseY - portNewY;
  assert.ok(portDrop >= 0.3 && portDrop <= 0.5, `portrait default cam height drop ${portDrop.toFixed(3)}m outside 0.30..0.50m`);
  assert.ok(fp.fovLandscape < base.fovLandscape, `landscape FOV ${fp.fovLandscape} not narrowed below ${base.fovLandscape}`);
  assert.ok(fp.fovPortrait < base.fovPortrait, `portrait FOV ${fp.fovPortrait} not narrowed below ${base.fovPortrait}`);
  assert.ok(FOREGROUND_FRAME_SPECS.length >= 1, "FOREGROUND_FRAME_SPECS missing");
  const camPos = {
    x: world.spawn.x,
    y: landNewY,
    z: world.spawn.z + Math.cos(fp.defaultPitch) * fp.distLandscape
  };
  const camLook = {
    x: world.spawn.x,
    y: world.spawn.y + fp.lookHeightOffset,
    z: world.spawn.z - fp.lookAheadDist
  };
  const framing = evaluateForegroundFraming(camPos, camLook, fp.fovLandscape, 16 / 9, world.spawn, world);
  assert.equal(framing.inFov, true, `foreground frame must be visible in FOV: ${JSON.stringify(framing)}`);
  assert.equal(framing.isForeground, true, `foreground frame must sit in front of hero: ${JSON.stringify(framing)}`);
  assert.equal(framing.blocksHero, false, `foreground frame must not block hero: ${JSON.stringify(framing)}`);
  assert.equal(framing.heroOverlap, false, `foreground frame must not overlap hero AABB: ${JSON.stringify(framing)}`);
  assert.equal(framing.sightlineAlignedToLandmark, true, `sightline must point to orange-coral: ${JSON.stringify(framing)}`);
});
test("Quality review #01/#02/#03/#04/#06/#10 + A44: multi-scale sand ripples, Voronoi caustics, coral SSS, shell iridescence, zero voxel stripes, 6 hi-poly GLBs, 2048 shadows & SSAO", () => {
  const root = process.cwd();
  const matSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/materials.ts"), "utf8");
  const glbSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/glb-loader.ts"), "utf8");
  const lmSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/landmarks.ts"), "utf8");
  const postSrc = readFileSync(path.resolve(root, "src/render/postprocess.ts"), "utf8");
  const shadowSrc = readFileSync(path.resolve(root, "src/render/ocean-star-shadows.ts"), "utf8");
  assert.ok(
    matSrc.includes("scaleCount: 3") && matSrc.includes("singleSine: false") && matSrc.includes("domainWarped: true") && matSrc.includes("macroDune") && matSrc.includes("mesoRipple") && matSrc.includes("microRipple"),
    "materials.ts must implement >=3-scale domain-warped non-single-sine sand ripples"
  );
  assert.ok(matSrc.includes("skirtBlend"), "materials.ts rock shader must include seabed skirt transition blend");
  assert.ok(
    lmSrc.includes("evalStoneBlock") && lmSrc.includes("mortarRecess") && lmSrc.includes("mossCrevice"),
    "landmarks.ts sandstone terrace must generate interlocking stone blocks with mortar joints & moss crevices"
  );
  assert.equal(
    glbSrc.includes("osHash21(floor("),
    false,
    "glb-loader.ts must not contain quantized osHash21(floor(...)) voxel stripes"
  );
  assert.equal(
    matSrc.includes("osHash21(floor("),
    false,
    "materials.ts must not contain quantized osHash21(floor(...)) voxel stripes"
  );
  assert.equal(
    glbSrc.includes("fwidth(osGeomN)"),
    false,
    "glb-loader.ts must not highlight low-poly triangle edges with fwidth(osGeomN)"
  );
  assert.ok(
    glbSrc.includes("subsurfaceScattering") && glbSrc.includes("viewDependent: true") && glbSrc.includes("dot(osViewDirW, -sssHalf)"),
    "glb-loader.ts must implement view-dependent coral subsurface scattering"
  );
  assert.ok(
    glbSrc.includes("iridescenceStrength") && glbSrc.includes("iridescenceIor") && glbSrc.includes("iridescenceThicknessNm") && glbSrc.includes("iridSpectrum"),
    "glb-loader.ts must configure thin-film iridescence parameters on seashells"
  );
  assert.ok(
    matSrc.includes("type: 'voronoi-filament'") && matSrc.includes("worleyEdge") && matSrc.includes("const size = 1024;") && matSrc.includes("min(0.85,"),
    "materials.ts must implement 1024px Voronoi filament caustics with <=0.85 boost clamp"
  );
  assert.ok(postSrc.includes("SceneAndSSAOPass"), "postprocess.ts must wire the SSAO pass");
  assert.equal(QUALITY_PRESETS.high.ssaoScale, 1);
  assert.equal(QUALITY_PRESETS.high.shadow.mapSize, 4096);
  assert.ok(QUALITY_PRESETS.medium.shadow.mapSize >= 2048);
  assert.ok(
    postSrc.includes("SceneAndSSAOPass") && postSrc.includes("guidedTap") && shadowSrc.includes("nearView") && shadowSrc.includes("farView") && matSrc.includes("farShadowWeight"),
    "half-size SSAO must resolve against depth and both shadow levels must reach the light shafts"
  );
  const hiFiles = [
    "rock-pitted-a.glb",
    "coral-orange.glb",
    "stone-emblem.glb",
    "plateau-a.glb",
    "cave-glow.glb",
    "stairs.glb"
  ];
  for (const file of hiFiles) {
    const buf = readFileSync(path.resolve(root, "public/models/oceanstar", file));
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
    let tris = 0;
    for (const m of json.meshes ?? []) {
      for (const p of m.primitives ?? []) {
        if (p.indices != null) tris += json.accessors[p.indices].count / 3;
        else if (p.attributes?.POSITION != null) tris += json.accessors[p.attributes.POSITION].count / 3;
      }
    }
    tris = Math.round(tris);
    assert.ok(tris >= 11e3, `hi-poly asset ${file} expected >= 11000 tris, got ${tris}`);
  }
});
test("A46 organic volumetric god rays: seeded reproducibility, diameter/tilt/intensity variance, >=2 clusters, >=3 depth layers, soft edges, warm-core/cool-edge & dust motes", () => {
  const layoutA = buildVolumetricGodRayLayout(GOD_RAY_A46_SPEC.seed);
  const layoutB = buildVolumetricGodRayLayout(GOD_RAY_A46_SPEC.seed);
  assert.deepEqual(layoutA.stats, layoutB.stats, "seeded god-ray layout must be 100% deterministic");
  assert.deepEqual(layoutA.shafts, layoutB.shafts, "seeded god-ray shafts must match identically");
  const st = layoutA.stats;
  assert.ok(st.coreCount >= 8, `coreCount ${st.coreCount} < 8`);
  assert.ok(st.totalCount >= 24, `totalCount ${st.totalCount} < 24`);
  assert.ok(st.clusterCount >= 2, `clusterCount ${st.clusterCount} < 2`);
  assert.ok(st.depthLayers.length >= 3, `depthLayers ${st.depthLayers.join(",")} < 3`);
  assert.ok(st.diameterMin <= 0.45 && st.diameterMax >= 1.75, `diameter span ${st.diameterMin}..${st.diameterMax} too narrow`);
  assert.ok(
    st.diameterNormVariance >= 0.25,
    `diameter normalized variance ${st.diameterNormVariance} < 0.25`
  );
  assert.ok(
    st.minPairwiseDiameterDiffPct >= 5,
    `min pairwise diameter diff ${st.minPairwiseDiameterDiffPct}% < 5%`
  );
  assert.ok(
    st.tiltAngleVarianceDeg >= 2 && st.tiltAngleStdDeg >= 2,
    `tilt variance=${st.tiltAngleVarianceDeg}, std=${st.tiltAngleStdDeg}\xB0 < 2.0\xB0`
  );
  assert.ok(
    st.intensityVariance >= 0.15 && st.intensityNormVariance >= 0.15,
    `intensity variance=${st.intensityVariance}, normVar=${st.intensityNormVariance} < 0.15`
  );
  assert.ok(
    st.minEdgeSoftnessFrac >= 0.15,
    `min edge gradient width ${st.minEdgeSoftnessFrac} < 0.15`
  );
  assert.ok(
    st.flickerFreqRangeHz[0] >= 0.2 && st.flickerFreqRangeHz[1] <= 0.5,
    `flicker freq range [${st.flickerFreqRangeHz.join("..")}] outside 0.2-0.5 Hz`
  );
  assert.ok(st.dustMoteCount >= 80, `dustMoteCount ${st.dustMoteCount} < 80`);
  assert.equal(st.coreColorHex, 16769200);
  assert.equal(st.edgeColorHex, 10475775);
  const root = process.cwd();
  const matSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/materials.ts"), "utf8");
  const mlSrc = readFileSync(path.resolve(root, "scripts/measure-look.mjs"), "utf8");
  assert.ok(
    matSrc.includes("0xffe0b0") && matSrc.includes("0x9fd8ff") && matSrc.includes("createGodRayDustMaterial"),
    "materials.ts must wire warm-core (#ffe0b0) -> cool-edge (#9fd8ff) & shaft dust motes"
  );
  assert.ok(
    mlSrc.includes("diameterNormVariance") && mlSrc.includes("tiltAngleVarianceDeg") && mlSrc.includes("edgeGradFrac"),
    "measure-look.mjs must enforce A46 volumetric god-ray assertions"
  );
});
test("A47 stairs reach water surface (gap <= 1.5m, step <= 0.35m, continuous seabed-to-summit walk zero >0.5s stall) & distant mountains use real 3D volumetric terrain (zero flat cards)", () => {
  const walkableTiers = SANDSTONE_TERRACE_TIERS.filter((t) => t.walkable);
  assert.ok(walkableTiers.length >= 40, `expected >= 40 walkable stair tiers to water surface, got ${walkableTiers.length}`);
  const topTier = walkableTiers[walkableTiers.length - 1];
  const waterGapM = OCEAN_STAR.waterSurfaceY - topTier.topY;
  assert.ok(
    waterGapM >= 0.5 && waterGapM <= 1.5,
    `stair top step gap to water surface ${waterGapM.toFixed(3)}m outside [0.5, 1.5]m (topY=${topTier.topY}, water=${OCEAN_STAR.waterSurfaceY})`
  );
  for (let i = 1; i < walkableTiers.length; i++) {
    const rise = walkableTiers[i].topY - walkableTiers[i - 1].topY;
    assert.ok(
      rise > 0 && rise <= 0.35 + 1e-6,
      `walkable stair tier ${i} rise ${rise.toFixed(3)}m exceeds 0.35m limit`
    );
  }
  assert.ok(
    OCEAN_STAR.waterSurfaceY - report.maxReachableY <= 1.5,
    `flood-fill maxReachableY=${report.maxReachableY.toFixed(2)}m fails to reach within 1.5m of water surface (${OCEAN_STAR.waterSurfaceY}m)`
  );
  assert.equal(report.escapedEnclosureCount, 0, "extended stairs must remain 100% enclosed with zero leaks");
  const dt = 1 / 60;
  const startPt = terraceLocalToWorld(sandstoneTerraceCenterU(-0.8), -0.8);
  const startY = supportHeightAt(startPt.x, startPt.z, world);
  const w = new OceanStarWalker({ x: startPt.x, y: startY, z: startPt.z, heading: Math.PI });
  let maxStallSec = 0;
  let curStallSec = 0;
  let maxVisualStepDeltaY = 0;
  for (let f = 0; f < 1800; f++) {
    const loc = worldToTerraceLocal(w.x, w.z);
    if (loc.s >= SANDSTONE_TERRACE_SPEC.summitMidS) break;
    const lookS = Math.min(SANDSTONE_TERRACE_SPEC.summitMidS + 0.4, loc.s + 2.2);
    const tgt = terraceLocalToWorld(sandstoneTerraceCenterU(lookS), lookS);
    const aimYaw = Math.atan2(-(tgt.x - w.x), -(tgt.z - w.z));
    const px = w.x;
    const pz = w.z;
    w.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: aimYaw, baseWalkSpeed: 2.6 }, world);
    const moved = Math.hypot(w.x - px, w.z - pz);
    if (moved < 4e-3) {
      curStallSec += dt;
      if (curStallSec > maxStallSec) maxStallSec = curStallSec;
    } else {
      curStallSec = 0;
    }
    if (Math.abs(w.lastStepDeltaY) > maxVisualStepDeltaY) maxVisualStepDeltaY = Math.abs(w.lastStepDeltaY);
  }
  for (let f = 0; f < 24; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, world);
  }
  assert.equal(w.grounded, true, "walker must stay grounded at the summit platform");
  assert.ok(
    OCEAN_STAR.waterSurfaceY - w.y <= 1.5,
    `seabed-to-summit walk ended too low: y=${w.y.toFixed(3)}m vs water=${OCEAN_STAR.waterSurfaceY}m`
  );
  assert.ok(
    Math.abs(w.y - SANDSTONE_TERRACE_SPEC.summitTopY) <= 0.05,
    `summit standing height ${w.y.toFixed(3)}m !== ${SANDSTONE_TERRACE_SPEC.summitTopY}m`
  );
  assert.ok(maxStallSec <= 0.5, `seabed-to-summit stair climb stalled ${maxStallSec.toFixed(2)}s > 0.5s`);
  assert.ok(maxVisualStepDeltaY <= 0.14, `seabed-to-summit stair climb jumped ${maxVisualStepDeltaY.toFixed(3)}m in 1 frame`);
  const root = process.cwd();
  const lmSrc = readFileSync(path.resolve(root, "src/render/assets/ocean-star/landmarks.ts"), "utf8");
  const renderSrc = readFileSync(path.resolve(root, "src/render/ocean-star.ts"), "utf8");
  const smokeSrc = readFileSync(path.resolve(root, "e2e/smoke.mjs"), "utf8");
  assert.equal(lmSrc.includes("buildSculptedRidgeStrip"), false, "old thin ridge strip builder must be removed");
  assert.equal(lmSrc.includes("buildRadialSculptedRidgeArc"), false, "old thin radial curtain builder must be removed");
  assert.ok(
    lmSrc.includes("buildVolumetricTerrainMountainBlock") && lmSrc.includes("buildVolumetricRadialTerrainRing") && lmSrc.includes("appendTerrainBlockSkirts"),
    "landmarks.ts must build real 2D volumetric terrain blocks/rings with closed skirts"
  );
  assert.ok(
    renderSrc.includes("collectA47AuditReport") && renderSrc.includes("distant-mountain-glb-pitted-peaks") && renderSrc.includes("distant-talus-scree-instanced"),
    "ocean-star.ts must wire real GLB mountain peaks, talus scree, and A47 flat-card audit"
  );
  assert.ok(
    smokeSrc.includes("backgroundFlatCardCount") && smokeSrc.includes("distantLayerSolidMeshes"),
    "e2e/smoke.mjs must assert zero >200m\xB2 zero-thickness background geometry and 3 distant solid layers"
  );
});
