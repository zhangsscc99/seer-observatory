// src/game/ocean-star-deep.test.ts
import assert from "node:assert/strict";
import test from "node:test";

// src/game/ocean-star-names.ts
var SHALLOW_WATER_TITLE = "\u6D77\u6D0B\u661F\u6D45\u6C34\u533A";
var DEEP_WATER_TITLE = "\u6D77\u6D0B\u661F\u6DF1\u6C34\u533A";

// src/game/inventory.ts
var BASIC_ATTACK_POWER = 32;
var PET_SPECIES = {
  yanhuohou: {
    name: "\u708E\u706B\u7334",
    number: "008",
    element: "\u706B\u7CFB",
    temperament: "\u52C7\u6562",
    role: "\u73A9\u5BB6\u7CBE\u7075",
    habitat: "\u968F\u73A9\u5BB6\u63A2\u7D22",
    habits: "\u52C7\u6562\u597D\u52A8\uFF0C\u5E38\u8E66\u8DF3\u7740\u8DDF\u968F\u73A9\u5BB6\u3002",
    starter: { level: 18, xp: 680, xpNext: 1e3 },
    skills: [
      { name: "\u706B\u82B1", power: 40, pp: 25, effect: "spark" },
      { name: "\u70C8\u7130\u51B2\u649E", power: 125, pp: 20, effect: "blazing-charge" },
      { name: "\u649E\u51FB", power: BASIC_ATTACK_POWER, pp: 20 },
      { name: "\u706B\u7130\u8F66", power: 95, pp: 25, effect: "flame-wheel" }
    ],
    abilities: { \u4F53\u529B: 64, \u653B\u51FB: 52, \u9632\u5FA1: 36, \u7279\u653B: 48, \u7279\u9632: 34, \u901F\u5EA6: 56 }
  },
  beier: {
    name: "\u8D1D\u5C14",
    number: "019",
    element: "\u6C34\u7CFB",
    temperament: "\u6C89\u7740",
    role: "\u91CE\u751F\u7CBE\u7075",
    habitat: SHALLOW_WATER_TITLE,
    habits: "\u5E38\u5728\u73CA\u745A\u95F4\u7F13\u6E38\uFF0C\u9047\u5230\u52A8\u9759\u4F1A\u7F29\u8FDB\u58F3\u91CC\u3002",
    starter: { level: 8, xp: 0, xpNext: 300 },
    wildLevels: [8, 8],
    skills: [
      { name: "\u6C34\u67AA", power: 40, pp: 25 },
      { name: "\u7F29\u58F3", power: null, pp: 30 },
      { name: "\u51B2\u649E", power: 35, pp: 35 },
      { name: "\u6CE1\u6CAB", power: 20, pp: 30 }
    ],
    abilities: { \u4F53\u529B: 37, \u653B\u51FB: 24, \u9632\u5FA1: 32, \u7279\u653B: 29, \u7279\u9632: 32, \u901F\u5EA6: 21 }
  },
  liyayu: {
    name: "\u5229\u7259\u9C7C",
    number: "044",
    element: "\u6C34\u7CFB",
    temperament: "\u673A\u8B66",
    role: "\u91CE\u751F\u7CBE\u7075",
    habitat: DEEP_WATER_TITLE,
    habits: "\u5728\u6D77\u5E95\u7684\u5CA9\u68DA\u65C1\u7ED3\u7FA4\u6E38\u52A8\uFF0C\u53D7\u60CA\u65F6\u4F1A\u6536\u9CCD\u95EA\u907F\u3002",
    starter: { level: 12, xp: 0, xpNext: 450 },
    wildLevels: [11, 14],
    skills: [
      { name: "\u5229\u9F7F", power: 34, pp: 30 },
      { name: "\u6C34\u6D41\u7A81\u88AD", power: 42, pp: 25 },
      { name: "\u6025\u6D41\u6446\u5C3E", power: 50, pp: 20 },
      { name: "\u6DF1\u6F5C\u6495\u54AC", power: 58, pp: 15 }
    ],
    abilities: { \u4F53\u529B: 48, \u653B\u51FB: 38, \u9632\u5FA1: 29, \u7279\u653B: 35, \u7279\u9632: 31, \u901F\u5EA6: 44 }
  }
};
var nameCharacters = new Intl.Segmenter("zh", { granularity: "grapheme" });
var FIELD_SUPPLIES = "\u8D5B\u5C14\u53F7 \xB7 \u63A2\u7D22\u8865\u7ED9";
var BATTLE_POTIONS = {
  "small-potion": { name: "\u5C0F\u578B\u4F53\u529B\u836F\u5242", heal: 20, description: "\u4E3A\u51FA\u6218\u7CBE\u7075\u6062\u590D 20 \u70B9\u4F53\u529B\u3002", source: FIELD_SUPPLIES },
  potion: { name: "\u4F53\u529B\u836F\u5242", heal: 50, description: "\u4E3A\u51FA\u6218\u7CBE\u7075\u6062\u590D 50 \u70B9\u4F53\u529B\u3002", source: FIELD_SUPPLIES },
  "full-potion": { name: "\u8D85\u7EA7\u4F53\u529B\u836F\u5242", heal: 150, description: "\u4E3A\u51FA\u6218\u7CBE\u7075\u6062\u590D 150 \u70B9\u4F53\u529B\u3002", source: FIELD_SUPPLIES }
};
var CAPSULES = {
  "basic-capsule": { name: "\u666E\u901A\u80F6\u56CA", bonus: 0, maxRate: 100, description: "\u7528\u4E8E\u6355\u6349\u91CE\u5916\u7CBE\u7075\u3002\u76EE\u6807\u4F53\u529B\u8D8A\u4F4E\uFF0C\u6210\u529F\u7387\u8D8A\u9AD8\u3002", source: FIELD_SUPPLIES },
  "advanced-capsule": { name: "\u4E2D\u7EA7\u80F6\u56CA", bonus: 10, maxRate: 100, description: "\u6355\u6349\u6210\u529F\u7387\u63D0\u9AD8 10 \u4E2A\u767E\u5206\u70B9\u3002", source: FIELD_SUPPLIES },
  "high-capsule": { name: "\u9AD8\u7EA7\u80F6\u56CA", bonus: 15, maxRate: 97, description: "\u6355\u6349\u6210\u529F\u7387\u63D0\u9AD8 15 \u4E2A\u767E\u5206\u70B9\uFF0C\u6700\u9AD8\u53EF\u8FBE 97%\u3002", source: FIELD_SUPPLIES },
  "super-capsule": {
    name: "\u8D85\u7EA7\u7CBE\u7075\u80F6\u56CA",
    shortName: "\u8D85\u7EA7\u80F6\u56CA",
    bonus: 30,
    maxRate: 99,
    description: "\u6355\u6349\u6210\u529F\u7387\u63D0\u9AD8 30 \u4E2A\u767E\u5206\u70B9\uFF0C\u6700\u9AD8\u53EF\u8FBE 99%\u3002",
    source: FIELD_SUPPLIES
  },
  "ultimate-capsule": { name: "\u65E0\u654C\u80F6\u56CA", bonus: 100, maxRate: 100, description: "\u6355\u6349\u91CE\u5916\u7CBE\u7075\u7684\u6210\u529F\u7387\u4E3A 100%\u3002", source: FIELD_SUPPLIES }
};
var DEEP_SAMPLES = {
  "canyon-shard": { name: "\u6F6E\u5149\u6676\u7247", description: "\u5CE1\u8C37\u5165\u53E3\u7684\u84DD\u6676\u788E\u7247\uFF0C\u65AD\u9762\u4ECD\u900F\u51FA\u9752\u5149\u3002", source: DEEP_WATER_TITLE },
  "luminous-spore": { name: "\u5E7D\u5149\u83CC\u5B62", description: "\u53D1\u5149\u83CC\u843D\u91CA\u653E\u7684\u5B62\u5B50\uFF0C\u5728\u6C34\u4E2D\u6563\u7740\u67D4\u548C\u7EFF\u5149\u3002", source: DEEP_WATER_TITLE },
  "abyssal-gold": { name: "\u88C2\u9699\u91D1\u6676", description: "\u6DF1\u6E0A\u88C2\u9699\u8FB9\u7684\u91D1\u8272\u7ED3\u6676\uFF0C\u6676\u68F1\u4FDD\u7559\u7740\u7EC6\u5BC6\u7684\u6C89\u79EF\u7EB9\u3002", source: DEEP_WATER_TITLE }
};
var INVENTORY_ITEMS = {
  ...DEEP_SAMPLES,
  ...BATTLE_POTIONS,
  ...CAPSULES,
  potion: { ...BATTLE_POTIONS.potion, description: "\u4E3A\u7CBE\u7075\u8865\u5145\u4F53\u529B\u7684\u4FBF\u643A\u836F\u5242\u3002" },
  chip: { name: "\u7ECF\u9A8C\u82AF\u7247", description: "\u50A8\u5B58\u8BAD\u7EC3\u7ECF\u9A8C\u7684\u6676\u7247\uFF0C\u53EF\u7528\u4E8E\u7CBE\u7075\u57F9\u517B\u3002", source: "\u8D5B\u5C14\u53F7 \xB7 \u8BAD\u7EC3\u8865\u7ED9" }
};
var SCAN_SITES = {
  ...DEEP_SAMPLES,
  "coral-forest": { name: "\u73CA\u745A\u6797", description: "\u5C42\u53E0\u7684\u73CA\u745A\u679D\u4E3A\u6D45\u6D77\u9C7C\u7FA4\u63D0\u4F9B\u85CF\u8EAB\u5904\u3002" },
  "sand-flat": { name: "\u6C99\u539F", description: "\u6D0B\u6D41\u5728\u7EC6\u6C99\u4E0A\u7559\u4E0B\u7F13\u6162\u53D8\u52A8\u7684\u7EB9\u8DEF\u3002" },
  "crystal-cave": { name: "\u6D77\u5E95\u6D1E\u7A74", description: "\u5CA9\u58C1\u95F4\u7684\u6676\u7C07\u5728\u6D77\u6C34\u4E2D\u6298\u5C04\u5FAE\u5149\u3002" }
};

// src/game/ocean-star-battle.ts
var FIRE_DASH_TIMING = { windupMs: 224, impactMs: 426 };
var FIRE_SKILL_TIMING = {
  spark: { windupMs: 216, impactMs: 480, afterImpactMs: 730, hitStopMs: 54 },
  "flame-wheel": { ...FIRE_DASH_TIMING, afterImpactMs: 1320, hitStopMs: 90 },
  "blazing-charge": { ...FIRE_DASH_TIMING, afterImpactMs: 1450, hitStopMs: 138 }
};
function smoothstep(progress) {
  const t = Math.max(0, Math.min(1, progress));
  return t * t * (3 - 2 * t);
}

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
function smoothstep2(edge0, edge1, x) {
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
    const centerFactor = 1 - smoothstep2(7, 22, Math.abs(x));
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
  const coreMask = 1 - smoothstep2(8, 19, coreDist);
  const pathMask = (1 - smoothstep2(1.2, 5.4, pathDist)) * (0.35 + 0.65 * coreMask);
  const coreMacroDune = coreMask === 0 ? 0 : fbm2D(x * 0.082 + 3.1, z * 0.082 - 1.7, 3) * 0.34;
  const outerLagoonDune = coreMask === 1 ? 0 : 0.1 + fbm2D(x * 0.034 + 2.1, z * 0.034 - 3.4, 3) * 0.58 + fbm2D(x * 0.074 - 4.2, z * 0.074 + 1.9, 2) * 0.16;
  const macroDune = coreMacroDune * coreMask + outerLagoonDune * (1 - coreMask);
  const channelBank = smoothstep2(1.6, 5.8, pathDist) * (1 - smoothstep2(7.5, 13, pathDist)) * 0.16 * coreMask;
  const mesoDrift = fbm2D(x * 0.23 - 5.4, z * 0.21 + 2.8, 3) * (0.115 * coreMask + 0.08 * (1 - coreMask));
  const scourPocket = coreMask === 0 ? 0 : fbm2D(x * 0.42 + 8.1, z * 0.38 - 4.6, 2) * 0.045 * coreMask;
  const southPlainMask = smoothstep2(6.2, 10.2, z);
  const flowPhase = ((x - pathCenter * 0.32 * coreMask) * SEABED_CURRENT_DIR.x + z * SEABED_CURRENT_DIR.z) * 2.45 + fbm2D(x * 0.26 + 1.5, z * 0.26 - 2.3, 2) * 1.45;
  const sandRipple = (Math.sin(flowPhase) + 0.28 * Math.sin(flowPhase * 2 - 0.55)) * 0.026 * (0.45 + 0.55 * pathMask + 1.05 * southPlainMask * (0.35 + 0.65 * coreMask)) * (0.55 + 0.45 * coreMask);
  const swaleDip = -0.14 * pathMask * (1 - southPlainMask * 0.65 * coreMask);
  const northIncline = (1 - smoothstep2(-14.5, -2, z)) * 0.3 * coreMask;
  const eastIncline = smoothstep2(2.6, 12.5, x) * 0.26 * coreMask;
  const westShelf = (1 - smoothstep2(-11.5, -3.8, x)) * 0.28 * coreMask;
  const nwGate = (1 - smoothstep2(-16.5, -10.5, x)) * (1 - smoothstep2(-16.5, -10.5, z));
  const nwShoulder = nwGate * 1.38;
  const uLagoon = lagoonNormalizedRadius(x, z);
  const rimMask = smoothstep2(1.06, 1.68, uLagoon);
  const amphitheaterMask = smoothstep2(1.48, 2.75, uLagoon);
  const northMask = 1 - smoothstep2(-72, -32, z);
  let outerRimRise = 0;
  let farAmphitheater = 0;
  let farNorthRise = 0;
  if (rimMask !== 0 || amphitheaterMask !== 0 || northMask !== 0) {
    const northArchValley = (1 - smoothstep2(-58, -14, z)) * (1 - smoothstep2(14, 34, Math.abs(x)));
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
        const flankMask = (1 - smoothstep2(0.4, 9.5, sideDist)) * smoothstep2(9, 16.5, tLoc.s) * (1 - smoothstep2(35, 39.5, tLoc.s));
        if (flankMask > 1e-3) {
          const shoulderTarget = Math.min(15.6, Math.max(totalH, (stairY - 1.1) * (0.72 + 0.28 * (1 - smoothstep2(0, 5.5, sideDist)))));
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
  const wNorthRaw = (1 - smoothstep2(-8.2, -5.2, z + wobble * 0.65)) * (1 - smoothstep2(4, 6.6, x + wobble * 0.55));
  const wEastRaw = smoothstep2(4, 6.8, x + wobble * 0.7) * (1 - smoothstep2(6.2, 8.8, z + wobble * 0.55));
  const wSouthRaw = smoothstep2(7.8, 10.6, z + wobble * 0.65);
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
  update(dt2, input2, world2) {
    const safeDt = Math.max(0, dt2);
    const prevVisualY = this.y;
    this.justLanded = false;
    const ascendHeld = Boolean(input2.ascend);
    const descendHeld = Boolean(input2.descend);
    const vertDir = (ascendHeld ? 1 : 0) - (descendHeld ? 1 : 0);
    const mag = Math.hypot(input2.moveX, input2.moveY);
    const wantsRun = Boolean(input2.run) && mag > 0.05;
    const sprintTau = wantsRun ? OCEAN_STAR.sprintRiseTau : OCEAN_STAR.sprintFallTau;
    const sprintAlpha = safeDt > 0 ? 1 - Math.exp(-safeDt / Math.max(1e-4, sprintTau)) : 0;
    this.sprintBlend += ((wantsRun ? 1 : 0) - this.sprintBlend) * sprintAlpha;
    if (!wantsRun && this.sprintBlend < 2e-3) this.sprintBlend = 0;
    if (wantsRun && this.sprintBlend > 0.998) this.sprintBlend = 1;
    const baseWalk = input2.baseWalkSpeed ?? OCEAN_STAR.walkSpeed;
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
      const ix = input2.moveX / mag;
      const iy = input2.moveY / mag;
      const sy = Math.sin(input2.camYaw);
      const cy = Math.cos(input2.camYaw);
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
var SLOT_TURNS = [0, ...Array.from({ length: 11 }, (_, i) => (i + 1) * Math.PI / 12).flatMap((turn) => [turn, -turn]), Math.PI];
function petVolumeIsClear(x, y, z, radius, height, obstacles) {
  for (const volume of obstacles) {
    if (y >= volume.maxY || y + height <= volume.minY) continue;
    const reach = volume.radius + radius;
    if (Math.abs(volume.x - x) >= reach || Math.abs(volume.z - z) >= reach) continue;
    if (cameraVolumeSignedDist(x, (volume.minY + volume.maxY) * 0.5, z, volume) < radius) return false;
  }
  return true;
}

// src/game/space.ts
var DEEP_WATER = {
  id: "deep",
  title: DEEP_WATER_TITLE,
  terrainSizeM: 120,
  chunkGrid: 5,
  chunkSizeM: 24,
  skirtDepthM: 6,
  segments: [48, 24, 12],
  // Keep the bottom edges of the backdrop behind the canyon rim even at floor level.
  horizon: { scale: [0.64, 0.67, 0.87], offset: [0, -8.7, -4.5], yaw: Math.PI },
  ridge: { scale: [0.69, 0.88, 0.76], offset: [0, -13.2, -49] },
  spawn: { x: 0, z: 16.5, heading: Math.PI },
  seabedMinY: -31,
  stairway: { x: 3.6, z: 16.5, width: 1.8, run: 1.15, rises: [0.24, 0.48, 0.72, 0.48, 0.24] },
  // Views of the same playable world, taken above the entrance shelf.
  captureHeroXZ: [1.05, 4],
  views: {
    landscape: { from: [0.3, -5.9, 20.6], to: [0, -14.4, -18], fov: 46 },
    portrait: { from: [4, -6.8, 21], to: [3.4, -14, -16], fov: 60 }
  }
};
function deepChannelCenter(z) {
  return 1.55 * Math.sin(z * 0.092) - 0.8 * Math.sin(z * 0.176);
}
function smoothstep3(low, high, value) {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}
var DEEP_FISSURE = { x: 4.6, headZ: -21.8, tailZ: -34.6, halfWidth: 1.25, depth: 3.5 };
function deepFissureCenter(z) {
  return DEEP_FISSURE.x + 0.54 * Math.sin(z * 0.65) + 0.29 * Math.sin(z * 1.58);
}
function deepTerrainHeightAt(x, z) {
  const across = x - deepChannelCenter(z);
  const grain = fbm2D(x * 0.12 + 4, z * 0.12 - 7, 3);
  const strata = fbm2D(x * 0.074 - 12, z * 0.039 + 8, 3);
  const shelf = smoothstep3(-34, 8, z);
  const floor = -26 + 11 * shelf + grain * (1.55 - shelf * 1.32);
  const eastFoot = 9.8 + 2 * Math.sin(z * 0.16 + 0.8) + 0.8 * Math.sin(z * 0.39);
  const westFoot = 8.2 + 1.75 * Math.sin(z * 0.14 - 0.55) + 1.05 * Math.sin(z * 0.29);
  const northFoot = 40 + 2.4 * Math.sin(x * 0.21);
  const southFoot = 28 + 2 * Math.sin(x * 0.25);
  const inset = Math.max(across - eastFoot, -across - westFoot, -z - northFoot, z - southFoot);
  const toe = smoothstep3(0, 4.7, inset);
  const ledge = smoothstep3(3.2, 7.6, inset);
  const scarp = smoothstep3(6.2, 14.3, inset);
  const lowerCliff = floor + toe * (2.4 + strata * 2) + ledge * (6.5 + grain * 2.8);
  const rim = 19.8 + strata * 2 + grain * 1.2;
  const { headZ, tailZ, halfWidth, depth } = DEEP_FISSURE;
  const ends = smoothstep3(tailZ, tailZ + 2.6, z) * (1 - smoothstep3(headZ - 2.7, headZ, z));
  const cleft = (1 - smoothstep3(0.2, halfWidth, Math.abs(x - deepFissureCenter(z)))) * ends;
  return lowerCliff + (rim - lowerCliff) * scarp - depth * cleft;
}
function deepTerrainMaterialWeightsAt(x, z) {
  const height = deepTerrainHeightAt(x, z);
  const eps = 0.35;
  const rise = Math.hypot(
    deepTerrainHeightAt(x + eps, z) - deepTerrainHeightAt(x - eps, z),
    deepTerrainHeightAt(x, z + eps) - deepTerrainHeightAt(x, z - eps)
  ) / (2 * eps);
  const sediment = (1 - smoothstep3(0.28, 1.1, rise)) * (1 - smoothstep3(-16, -9, height));
  const wet = smoothstep3(2, 9.5, Math.abs(x - deepChannelCenter(z))) * 0.7 + smoothstep3(-15, -42, z) * 0.24;
  const dark = 0.22 + 0.7 * smoothstep3(0.42, 2.05, rise);
  return {
    sand: sediment * (1 - wet),
    wetSand: sediment * wet,
    sandstone: (1 - sediment) * (1 - dark),
    rock: (1 - sediment) * dark
  };
}
var column = (id, x, z, width, height, depth, turn, shape) => ({
  id,
  pos: { x, y: deepTerrainHeightAt(x, z) - 0.45, z },
  width,
  height,
  depth,
  turn,
  shape
});
var columns = [
  column("deep-obelisk", -1.8, -14, 4.1, 21, 3.8, 0, "obelisk"),
  column("deep-west-needle", -7.4, -6.4, 2.8, 13.2, 3.2, -0.17, "spire"),
  column("deep-west-broken", -5.8, -14.6, 2.9, 9.6, 3.1, 0.46, "broken"),
  column("deep-west-stump", -5.8, -20.6, 2, 6, 2.3, 0.07, "broken"),
  column("deep-west-column-drum", -5.2, -24.3, 1.75, 2.15, 1.65, 0.57, "broken"),
  column("deep-west-fallen-drum", -7.6, -23.5, 2.5, 1.18, 1.48, -0.32, "broken"),
  column("deep-west-split-stump", -7.9, -20, 1.43, 3.25, 1.52, -0.12, "broken"),
  column("deep-west-fork", -8.7, -29.4, 4.1, 17.5, 3.8, -0.18, "spire"),
  column("deep-east-fin", 6.1, -15.9, 3.25, 18.9, 3.4, 0.3, "spire"),
  column("deep-east-stump", 4.1, -22.4, 3, 8.6, 3.3, -0.18, "broken"),
  column("deep-east-needle", 9, -27.4, 4.8, 24.7, 4.1, 0.22, "spire"),
  column("deep-rear-crown", 1.2, -32.2, 4.2, 23.7, 4, 0.51, "broken"),
  column("deep-rear-broken", -4.1, -36.2, 3.2, 13.1, 3.5, 0.12, "broken"),
  column("deep-rear-fin", 6.4, -39.5, 3.8, 18.2, 3.3, -0.3, "spire"),
  column("deep-west-cliff-flank", -11.6, -0.7, 6.8, 15.2, 6.2, 0.23, "broken"),
  column("deep-east-cliff-flank", 13.5, 4.8, 6.3, 13.2, 6.2, -0.42, "broken"),
  column("deep-left-rune-table", -7.5, 7.2, 5.5, 3.3, 4.9, 0.18, "slab"),
  column("deep-right-rune-table", 9.7, -8.2, 6.3, 9.1, 6, -0.38, "slab"),
  column("deep-crystal-ledge", 6.8, 10.4, 5, 3.2, 4.9, 0.18, "slab")
];
var reef = (id, asset, x, z, width, height, depth, turn, { y = deepTerrainHeightAt(x, z) - 0.22, solid = false } = {}) => ({ id, asset, pos: { x, y, z }, size: { x: width, y: height, z: depth }, turn, solid });
var slabTop = (id) => {
  const slab = columns.find((part) => part.id === id);
  return slab.pos.y + slab.height;
};
var reefAssets = [
  reef("deep-left-lip-rock", "rock-pitted-b", -9.1, 12.5, 4.8, 4.1, 4.25, -0.54, { solid: true }),
  reef("deep-right-lip-rock", "rock-pitted-b", 9.5, 14.7, 4.5, 3.9, 4.4, 0.85, { solid: true }),
  reef(
    "deep-left-first-terrace",
    "plateau-round",
    -13.1,
    -2.6,
    9,
    12.5,
    7.4,
    0.13,
    { y: deepTerrainHeightAt(-13.1, -2.6) - 3.1, solid: true }
  ),
  reef(
    "deep-right-first-terrace",
    "plateau-round",
    12.4,
    3.8,
    8.2,
    8.4,
    6,
    0.62,
    { y: deepTerrainHeightAt(12.4, 3.8) - 1.9, solid: true }
  ),
  reef("deep-west-scree", "rock-pitted-b", -7.5, -1.3, 3.6, 2.8, 4.2, 0.14, { solid: true }),
  reef("deep-east-scree", "rock-pitted-b", 7.4, -6.1, 3.4, 2.2, 4, -0.38, { solid: true }),
  reef("deep-rear-left-terrace", "plateau-round", -11.5, -23, 9.5, 13.2, 7, 1.16, { solid: true }),
  reef("deep-rear-right-scree", "rock-pitted-b", 10.8, -35.2, 7, 8.9, 6.7, -1.22, { solid: true }),
  reef("deep-broken-column-coral", "coral-blue", -7.3, -10, 1.85, 2.2, 1.6, 0.82),
  reef("deep-far-coral", "coral-blue", 7.8, -25.8, 1.9, 2.75, 2.3, 0.21),
  reef("deep-left-kelp", "seaweed-green", -6.2, 11, 1.25, 2.15, 1.55, -0.37),
  reef("deep-west-kelp", "seaweed-green", -6.2, -2.9, 1.35, 2.7, 1.8, 0.52),
  reef("deep-west-spire-kelp", "seaweed-green", -4.45, -9.1, 1.25, 1.5, 1.65, 0.52),
  reef("deep-east-kelp", "seaweed-green", 5.65, 4.8, 1.25, 2.6, 1.6, 0.55),
  reef("deep-left-table-kelp", "seaweed-green", -8.4, 6.25, 1.45, 2.1, 1.45, 0.34, { y: slabTop("deep-left-rune-table") - 0.1 }),
  reef("deep-right-table-kelp", "seaweed-green", 7.82, 9.65, 1.6, 2.3, 1.45, -0.67, { y: slabTop("deep-crystal-ledge") - 0.1 }),
  reef("deep-east-rim-kelp", "seaweed-green", 10.85, -9, 1.4, 2, 1.45, -0.58, { y: slabTop("deep-right-rune-table") - 0.18 })
];
var sharedReefLandmarks = [
  // Low-growing reef life on the entrance banks and canyon floor.
  reef("deep-entrance-blob", "blob-green", 2.6, 12.1, 1.55, 0.86, 1.22, 0.5),
  reef("deep-west-bank-blob", "blob-green", -4.3, 9, 1.55, 0.76, 1.28, -0.5),
  reef("deep-rift-bank-blob", "blob-green", -3.1, -22.3, 1.48, 0.7, 1.16, 0.7),
  reef(
    "deep-entrance-starfish",
    "starfish",
    -1.85,
    11.9,
    0.77,
    0.22,
    0.75,
    0.42,
    { y: deepTerrainHeightAt(-1.85, 11.9) - 0.035 }
  ),
  reef(
    "deep-east-bank-starfish",
    "starfish",
    3.1,
    6.4,
    0.68,
    0.19,
    0.64,
    -0.7,
    { y: deepTerrainHeightAt(3.1, 6.4) - 0.035 }
  ),
  reef(
    "deep-rift-bank-starfish",
    "starfish",
    -2.65,
    -23.1,
    0.7,
    0.21,
    0.68,
    1.1,
    { y: deepTerrainHeightAt(-2.65, -23.1) - 0.035 }
  ),
  reef("deep-pitted-flank", "rock-pitted-a", -6.9, 19.4, 4.3, 3.15, 3.55, -0.15, { solid: true }),
  reef(
    "deep-table-emblem",
    "stone-emblem",
    -6.9,
    8.1,
    1.25,
    1.23,
    0.85,
    0.4,
    { y: slabTop("deep-left-rune-table") - 0.18 }
  ),
  reef(
    "deep-crystal-shelf",
    "cave-crystal",
    8.1,
    10.7,
    3.7,
    2.9,
    2.9,
    -0.65,
    { y: slabTop("deep-crystal-ledge") - 0.42 }
  ),
  // The larger silhouettes sit on the canyon shoulders, clear of the route and samples.
  reef("deep-east-plateau", "plateau-a", 11.7, -12.8, 6.4, 4.1, 5.6, 0.65, { solid: true }),
  reef("deep-east-reef-arch", "arch-large", 12.9, -19.6, 6.1, 5.8, 3.5, -0.62, { solid: true }),
  reef("deep-west-reef-arch", "arch-small", -8.9, -26.7, 3.5, 3.05, 2.35, 0.36, { solid: true }),
  reef("deep-cave-mouth", "cave-glow", -10.9, -25.2, 4.3, 3.55, 2.75, 0.61, { solid: true }),
  reef("deep-rear-gate", "gate-ruin", 8.1, -33.5, 4.3, 4.85, 2.5, -0.62, { solid: true })
];
function reefCollider({ id, pos, size }) {
  return {
    kind: "cylinder",
    id,
    placementId: id,
    x: pos.x,
    z: pos.z,
    radius: Math.min(size.x, size.z) * 0.36,
    minY: pos.y,
    maxY: pos.y + size.y * 0.84
  };
}
var OUTLINE = [
  [-0.32, 0.5],
  [0.32, 0.5],
  [0.5, 0.26],
  [0.49, -0.29],
  [0.21, -0.5],
  [-0.28, -0.49],
  [-0.5, -0.21],
  [-0.5, 0.29]
];
var PROFILES = {
  spire: [
    [0, 1.14, 1.02, 0],
    [0.15, 0.93, 0.92, -0.04],
    [0.42, 0.88, 0.81, 0.05],
    [0.5, 0.73, 0.72, 0.08],
    [0.74, 0.64, 0.6, 0.12],
    [0.92, 0.34, 0.39, 0.19],
    [1, 0.07, 0.13, 0.26]
  ],
  broken: [
    [0, 1.13, 1.12, 0],
    [0.24, 0.9, 0.86, 0],
    [0.53, 0.76, 0.75, -0.1],
    [0.75, 0.91, 0.89, -0.09],
    [1, 0.78, 0.77, -0.15]
  ],
  obelisk: [
    [0, 0.67, 0.83, 0],
    [0.17, 0.77, 0.75, -0.08],
    [0.27, 0.49, 0.56, -0.03],
    [0.38, 0.59, 0.61, 0],
    [0.48, 1.03, 0.87, 0],
    [0.69, 1.03, 0.87, 0],
    [0.74, 0.77, 0.71, 0],
    [0.8, 1.18, 1.12, 0.02],
    [0.91, 1.23, 0.96, 0.01],
    [1, 0.49, 0.4, 0.06]
  ],
  slab: [
    [0, 0.61, 0.6, 0],
    [0.3, 0.75, 0.72, 0.04],
    [0.83, 1, 1.02, 0.02],
    [0.97, 1.03, 1.02, 0],
    [1, 0.9, 0.9, 0]
  ]
};
var deepStoneSeed = (index) => index * 2.39996;
function deepStoneRings(shape, seed = 0) {
  const profile = PROFILES[shape];
  return profile.map(([y, sx, sz, lean], ringIndex) => OUTLINE.map(([x, z], corner) => {
    const brokenTop = shape === "broken" && ringIndex === profile.length - 1 ? (Math.sin(corner * 1.6) - 1) * 0.075 : 0;
    const joint = (shape === "spire" || shape === "broken") && ringIndex !== 0 ? Math.sin(ringIndex * 4.1 + corner * 3.4 + seed) * 0.067 : 0;
    return [x * sx + lean + joint, y + brokenTop + joint * 0.42, z * sz + joint];
  }));
}
function deepPlateCorals() {
  const random = mulberry32(9511);
  const colonies = [];
  for (const [index, stone] of columns.entries()) {
    if (stone.shape === "obelisk") continue;
    const slab = stone.shape === "slab";
    const rings = deepStoneRings(stone.shape, deepStoneSeed(index));
    const cos = Math.cos(stone.turn), sin = Math.sin(stone.turn);
    for (const face of [0, stone.pos.x < 0 ? 1 : 7, stone.pos.x < 0 ? 2 : 6]) {
      const flank = stone.id.endsWith("cliff-flank") && face === 0;
      if (!slab && !flank && random() < 0.38) continue;
      for (let group = 0; group < (slab || stone.height < 10 ? 1 : 2); group++) {
        const ring = slab ? 1 : flank ? group : group + (random() < 0.5 ? 0 : 2);
        const a = rings[ring][face], b = rings[ring][(face + 1) % rings[ring].length];
        const c = rings[ring + 1][face], d = rings[ring + 1][(face + 1) % rings[ring].length];
        const start = 0.08 + random() * 0.46;
        const centre = flank ? group ? 0.06 : 0.51 : 0.19 + random() * 0.5;
        const count = 3 + Math.floor(random() * 4);
        for (let i = 0; i < count; i++) {
          const u = start + random() * 0.4;
          const v = centre + 0.25 * i / count + random() * 0.05;
          const t = Math.max(0, u + v - 1);
          const point = a.map((n, k) => n * (1 - u - v + t) + b[k] * (u - t) + c[k] * (v - t) + d[k] * t);
          const x = point[0] * stone.width, z = point[2] * stone.depth;
          const size = Math.min(stone.width * 0.24, 0.74) * (0.35 + random() * 0.8);
          colonies.push({
            pos: {
              x: stone.pos.x + x * cos + z * sin,
              y: stone.pos.y + point[1] * stone.height,
              z: stone.pos.z + z * cos - x * sin
            },
            scale: { x: size, y: size * (0.7 + random() * 0.6), z: size * 0.87 },
            turn: random() * Math.PI * 2
          });
        }
      }
    }
  }
  for (const { pos, kind, scale } of DEEP_ACCENTS) {
    if (pos.y - deepTerrainHeightAt(pos.x, pos.z) < 1) continue;
    const count = kind.endsWith("coral") ? 5 : 8;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4;
      const radius = scale.x * (0.22 + random() * 0.23);
      const size = 0.12 + random() * 0.28;
      colonies.push({
        pos: { x: pos.x + Math.cos(angle) * radius, y: pos.y + 0.039, z: pos.z + Math.sin(angle) * radius },
        scale: { x: size, y: size * 1.6, z: size * 0.86 },
        turn: angle
      });
    }
  }
  return colonies.filter(({ pos, scale }) => pos.y > deepTerrainHeightAt(pos.x, pos.z) && pos.y < OCEAN_STAR.waterSurfaceY && DEEP_PICKUP_SITES.every(({ x, z }) => Math.hypot(pos.x - x, pos.z - z) > scale.x + 0.85));
}
function accent(id, kind, x, z, width, height, turn, slab) {
  const y = slab ? slabTop(slab) - 0.035 : deepTerrainHeightAt(x, z) - 0.05;
  return { id, kind, pos: { x, y, z }, scale: { x: width, y: height, z: width }, turn };
}
var DEEP_ACCENTS = [
  accent("deep-left-fan-coral", "pink-coral", -8.48, 7.75, 1.78, 1.58, 0.5, "deep-left-rune-table"),
  accent("deep-left-table-purple", "purple-coral", -8.96, 6.15, 1.51, 1.55, -0.3, "deep-left-rune-table"),
  accent("deep-coral-shelf", "pink-coral", 5.36, 9.92, 1.7, 1.59, 1.5, "deep-crystal-ledge"),
  accent("deep-right-rim-coral", "purple-coral", 8.4, -6.52, 2.28, 2.33, 0.34, "deep-right-rune-table"),
  accent("deep-entrance-coral", "purple-coral", -4.28, 12.2, 1.37, 1.26, -0.9),
  accent("deep-west-coral", "pink-coral", -6.2, 0.55, 1.92, 1.78, 0.45),
  accent("deep-obelisk-coral", "pink-coral", 0.35, -12.05, 1.34, 1.55, -1),
  accent("deep-approach-pink", "pink-coral", -4.6, 9.7, 1.58, 1.36, 0.52),
  accent("deep-column-pink", "pink-coral", -3.85, -23.1, 1.67, 1.63, -0.15),
  accent("deep-fissure-coral", "purple-coral", 2.3, -25.5, 1.57, 1.55, 0.56),
  accent("deep-arch-purple", "purple-coral", 2.72, -4.5, 1.16, 1.46, -0.47),
  accent("deep-left-table-fringe", "purple-coral", -6.28, 6.46, 0.97, 0.82, 0.2, "deep-left-rune-table"),
  accent("deep-right-table-fringe", "purple-coral", 7.52, 11.15, 1.12, 0.86, 0.63, "deep-crystal-ledge"),
  accent("deep-rift-purple", "purple-coral", 6.15, -33.4, 1.41, 1.64, 0.81),
  accent("deep-left-table-blue", "blue-crystal", -6.78, 5.95, 1.16, 1.46, 0.36, "deep-left-rune-table"),
  accent("deep-right-shelf-blue", "blue-crystal", 6.76, 8.9, 1.32, 2.05, -0.54, "deep-crystal-ledge"),
  accent("deep-right-rim-blue", "blue-crystal", 10.37, -8.95, 1.31, 1.91, 0.56, "deep-right-rune-table"),
  accent("deep-arch-blue", "blue-crystal", 6.95, -1, 0.94, 1.5, 0.1),
  accent("deep-obelisk-blue", "blue-crystal", -0.02, -11.42, 1.3, 2.08, -0.63),
  accent("deep-west-blue", "blue-crystal", -5.18, -5.75, 0.97, 1.66, 0.7),
  accent("deep-fissure-blue", "blue-crystal", 3.05, -22.95, 1.13, 1.39, 1.05),
  accent("deep-rear-blue", "blue-crystal", 5.92, -35.9, 1.2, 2.3, 0.14),
  accent("deep-yellow-crystal-cluster", "gold-crystal", 6.68, 10.87, 1.51, 1.64, 0.32, "deep-crystal-ledge"),
  accent("deep-left-table-gold", "gold-crystal", -5.95, 7.65, 0.72, 0.76, -0.57, "deep-left-rune-table"),
  accent("deep-right-rim-gold", "gold-crystal", 8.26, -8.7, 0.85, 1.02, 0.25, "deep-right-rune-table"),
  accent("deep-entrance-gold", "gold-crystal", 4.65, 7.2, 0.88, 0.78, -0.86),
  accent("deep-arch-gold", "gold-crystal", 7.74, -1.62, 1.04, 0.97, 0.6),
  accent("deep-obelisk-gold", "gold-crystal", -3.68, -12.36, 0.94, 0.94, -0.15),
  accent("deep-west-gold", "gold-crystal", -4.9, -22.6, 0.79, 1.17, -1.07),
  accent("deep-fissure-gold", "gold-crystal", 6.55, -30.2, 0.85, 1.21, 0.47)
];
var DEEP_RUIN_ARCH = {
  x: 5.08,
  z: -2.55,
  rotation: -0.16,
  innerRadius: 1.71,
  outerRadius: 2.46,
  springHeight: 2.57,
  depth: 1.32,
  stones: 9
};
function deepArchPart(localX) {
  const { x, z, rotation } = DEEP_RUIN_ARCH;
  const wx = x + localX * Math.cos(rotation);
  const wz = z - localX * Math.sin(rotation);
  return { x: wx, y: deepTerrainHeightAt(wx, wz), z: wz };
}
var DEEP_LANDMARK_GROUPS = {
  "broken-column-field": { route: [[-3.7, -18], [-3.5, -26.3], [-7.1, -26.45]] },
  "ruin-arch": { route: [[5.1, 0.3], [5.1, -5], [2, -4.9], [2, 0.3], [5.1, 0.3]] },
  "abyssal-fissure": { route: [[2.5, -23.1], [-1.1, -28], [-1.1, -33.3], [0.5, -35], [6.6, -35], [6.6, -30.5]] },
  "luminous-fungi": { route: [[-3.4, 6], [-4.35, 4.25], [-7.5, 4.2], [-7.5, 2.45], [-3.4, 2.1], [-3.4, 6]] }
};
var DEEP_FUNGUS_PATCHES = [
  [-6.45, 4.42, 1.1],
  [-5.48, 3.7, 1.25],
  [-5.82, 4.85, 0.83],
  [-4.97, 3.12, 0.95],
  [-6.13, 3.1, 0.78],
  [-5.16, 5.29, 0.69],
  [-6.89, 2.85, 0.83],
  [-6.9, 5.22, 0.7]
];
var LIYAYU = {
  length: 1.08,
  radius: 0.51,
  height: 0.37,
  hover: 0.3,
  maxHover: 0.45,
  battleLift: 0.36,
  // The normalized GLB's belly, fins and tail sweep fit inside this footprint.
  bellyY: -0.052,
  halfWidth: 0.41,
  tailZ: -0.52,
  noseZ: 0.49,
  head: [0, 0.21, 0.35]
};
var DEEP_WILD_SLOTS = [
  { id: "west-shelf", habitat: "shelf", x: -2.1, z: 16.52, lift: 0.71, heading: 1.22 },
  { id: "east-shelf", habitat: "shelf", x: -2.6, z: 15.15, lift: 0.8, heading: 1 },
  { id: "shelf-crest", habitat: "shelf", x: -3.76, z: 15.52, lift: 1.29, heading: 1.31 },
  { id: "shelf-channel", habitat: "shelf", x: -2.9, z: 13.8, lift: 0.96, heading: 0.95 },
  { id: "ruins-entry", habitat: "ruins", x: -0.43, z: -16.45, lift: 0.82, heading: 1.05 },
  { id: "outer-columns", habitat: "ruins", x: 0.74, z: -18.7, lift: 1.05, heading: -0.68 },
  { id: "rift-west", habitat: "rift", x: -2.62, z: -26.3, lift: 0.9, heading: -0.3 },
  { id: "rift-end", habitat: "rift", x: 0.18, z: -36.3, lift: 0.7, heading: 0.1 }
];
var DEEP_PICKUP_REACH = 3.2;
var DEEP_PICKUP_SITES = [
  { id: "canyon-shard", x: -1, z: 12.1, color: 6740479 },
  { id: "luminous-spore", x: -4.57, z: 4.4, color: 10420169 },
  { id: "abyssal-gold", x: 2.4, z: -20.55, color: 16765039 }
];
var DEEP_ECOLOGY_BANDS = [
  { id: "entrance-shelf", minZ: 6, maxZ: 21, sourceMinZ: 1, sourceMaxZ: 21, offsets: [2.9, 8.1], grass: 34, worms: 8 },
  { id: "canyon-shelves", minZ: -16, maxZ: 6, sourceMinZ: -8, sourceMaxZ: 1, offsets: [2.9, 8.3], grass: 39, worms: 12 },
  { id: "abyssal-bed", minZ: -38, maxZ: -16, sourceMinZ: -38, sourceMaxZ: -8, offsets: [2.6, 8.4], grass: 31, worms: 12 }
];
var DEEP_SEABED_SCATTER_AREA = { minX: -12, maxX: 12, minZ: -38, maxZ: 21 };
var DEEP_OUTER_ECOLOGY = [
  { minX: -18.8, maxX: -12, minZ: -38, maxZ: 26 },
  { minX: 12, maxX: 18.8, minZ: -38, maxZ: 26 },
  { minX: -14, maxX: 14, minZ: -46.2, maxZ: -38 },
  { minX: -14, maxX: 14, minZ: 21, maxZ: 36.8 }
];
function buildDeepSeabedProps(shallow, colliders, steps) {
  const { minX, maxX } = DEEP_SEABED_SCATTER_AREA;
  const random = mulberry32(81082);
  const halfTerrain = DEEP_WATER.terrainSizeM / 2;
  const props = shallow.placements.filter(({ anchor, pos }) => !anchor && Math.max(Math.abs(pos.x), Math.abs(pos.z)) < halfTerrain);
  const localProps = props.filter(({ tier }) => tier !== "far");
  const protectedSites = [
    ...DEEP_PICKUP_SITES.map(({ x, z }) => ({ x, z, radius: 0.85 })),
    ...DEEP_FUNGUS_PATCHES.map(([x, z]) => ({ x, z, radius: 0.47 })),
    ...DEEP_ACCENTS.filter(({ pos }) => pos.y - deepTerrainHeightAt(pos.x, pos.z) < 0.75).map(({ pos, scale }) => ({ x: pos.x, z: pos.z, radius: Math.min(1.1, scale.x * 0.4) })),
    ...steps.map(({ cx, cz, halfX, halfZ }) => ({ x: cx, z: cz, radius: Math.hypot(halfX, halfZ) })),
    ...colliders.map((collider) => collider.kind === "box" ? { x: collider.cx, z: collider.cz, radius: Math.min(collider.halfX, collider.halfZ) } : { x: collider.x, z: collider.z, radius: collider.radius })
  ];
  const seagrass = localProps.filter(({ kind }) => kind === "seagrass-blade");
  const worms = localProps.filter(({ kind, variant }) => kind === "small-coral" && variant === 3);
  const placements = [];
  const canPlace = (x, z, clearance) => !protectedSites.some((site) => Math.hypot(x - site.x, z - site.z) < site.radius + clearance) && !placements.some(({ pos }) => Math.hypot(x - pos.x, z - pos.z) < clearance);
  const place = (source, id, x, z, scale, tier, bandId) => {
    placements.push({
      ...source,
      id,
      role: "deco",
      tier,
      biome: "core",
      bandId,
      pos: { x, y: deepTerrainHeightAt(x, z), z },
      scale: { x: source.scale.x * scale, y: source.scale.y * scale, z: source.scale.z * scale },
      size: { x: source.size.x * scale, y: source.size.y * scale, z: source.size.z * scale }
    });
  };
  const used = /* @__PURE__ */ new Set();
  for (const [index, band] of DEEP_ECOLOGY_BANDS.entries()) {
    const { sourceMinZ, sourceMaxZ, minZ, maxZ, offsets } = band;
    const samples = localProps.filter(({ pos }) => pos.x >= minX && pos.x < maxX && pos.z >= sourceMinZ && pos.z < sourceMaxZ);
    for (const sample of samples) used.add(sample);
    for (const [pool, count] of [[seagrass, band.grass], [worms, band.worms]]) {
      const countInBand = samples.filter((sample) => pool.includes(sample)).length;
      for (let i = countInBand; i < count; i++) samples.push(pool[(index * 29 + i * 7) % pool.length]);
    }
    for (const [i, sample] of samples.entries()) {
      const isSmall = sample.kind === "pebble" || sample.kind === "seashell";
      const isRock = sample.kind === "boulder-grey" || sample.kind === "boulder-blue";
      const footprint = isSmall ? 0.15 : isRock ? 0.54 : 0.26;
      const scale = isRock ? 0.68 : 1;
      const xFraction = clamp(Math.abs(sample.pos.x) / maxX, 0, 1);
      const zFraction = (sample.pos.z - sourceMinZ) / (sourceMaxZ - sourceMinZ);
      const side = sample.pos.x < 0 ? -1 : 1;
      const offset = (isSmall ? offsets[0] - 0.95 : offsets[0]) + (offsets[1] - offsets[0]) * xFraction;
      for (let attempt = 0; attempt < 40; attempt++) {
        const z = minZ + (attempt === 0 && zFraction >= 0 && zFraction < 1 ? zFraction : random()) * (maxZ - minZ);
        const across = attempt === 0 ? side * offset : (random() < 0.5 ? side : -side) * (offsets[0] + random() * (offsets[1] - offsets[0] + 0.6));
        const x = deepChannelCenter(z) + across;
        if (z < DEEP_FISSURE.headZ && z > DEEP_FISSURE.tailZ && Math.abs(x - deepFissureCenter(z)) < 1.5) continue;
        if (!canPlace(x, z, footprint)) continue;
        place(sample, `${band.id}:${i}`, x, z, scale, "near", sample.kind === "seagrass-blade" ? band.id : void 0);
        break;
      }
    }
  }
  for (const [index, sample] of props.entries()) {
    if (used.has(sample)) continue;
    const { x: sourceX, z: sourceZ } = sample.pos;
    const side = Math.abs(sourceX) >= Math.abs(sourceZ) ? sourceX < 0 ? 0 : 1 : sourceZ < 0 ? 2 : 3;
    for (let attempt = 0; attempt < 32; attempt++) {
      const outer = DEEP_OUTER_ECOLOGY[(side + attempt) % DEEP_OUTER_ECOLOGY.length];
      const x = outer.minX + (outer.maxX - outer.minX) * random();
      const z = outer.minZ + (outer.maxZ - outer.minZ) * random();
      const y = deepTerrainHeightAt(x, z);
      const relief = Math.max(Math.abs(y - deepTerrainHeightAt(x + 0.45, z)), Math.abs(y - deepTerrainHeightAt(x, z + 0.45)));
      if (y > 10.5 || relief > 0.92 || !canPlace(x, z, 0.42)) continue;
      place(sample, `deep-outer:${index}`, x, z, 0.82, sample.tier === "far" ? "far" : "mid");
      break;
    }
  }
  const rubble = localProps.filter(({ kind }) => kind === "pebble");
  const shells = localProps.filter(({ kind }) => kind === "seashell");
  for (let drift = 0; drift < 30; drift++) {
    const head = 18 - drift * 1.85 + random();
    const side = drift % 2 ? -1 : 1;
    const bank = 1.55 + random() * 1.45;
    for (let i = 0; i < 7; i++) {
      const z = head + random() * 1.85;
      const x = deepChannelCenter(z) + side * (bank + (random() - 0.5) * 1.25);
      if (!canPlace(x, z, 0.19) || z < DEEP_FISSURE.headZ && Math.abs(x - deepFissureCenter(z)) < 1.5) continue;
      const pool = i === 0 ? shells : i < 3 ? seagrass : rubble;
      const size = pool === shells ? 0.86 : 0.38 + random() * 0.42;
      place(pool[Math.floor(random() * pool.length)], `drift-${drift}-${i}`, x, z, size, "near");
    }
  }
  const blocks = placements.filter((p) => p.kind === "boulder-grey" && p.tier === "near");
  for (const blade of placements.filter((p) => p.kind === "seagrass-blade" && p.tier === "near")) {
    for (const { pos, scale } of blocks) {
      const dx = blade.pos.x - pos.x, dz = blade.pos.z - pos.z;
      const r = Math.max(scale.x, scale.z);
      if (Math.hypot(dx, dz) >= r) continue;
      const angle = Math.atan2(dz, dx);
      for (const turn of [0, 0.5, -0.5, 1, -1]) {
        const x = pos.x + (r + 0.26) * Math.cos(angle + turn);
        const z = pos.z + (r + 0.26) * Math.sin(angle + turn);
        if (!canPlace(x, z, 0.21) || Math.abs(x - deepChannelCenter(z)) < 1.6 || z < DEEP_FISSURE.headZ && Math.abs(x - deepFissureCenter(z)) < 1.5) continue;
        blade.pos = { x, y: deepTerrainHeightAt(x, z), z };
        break;
      }
    }
  }
  const driftRng = mulberry32(119);
  const cover = placements.filter(({ kind }) => kind === "seagrass-blade" || kind.includes("coral"));
  const seeds = placements.filter(({ kind, pos, scale, tier }) => kind === "pebble" && tier === "near" && scale.x > 0.54 && cover.some(({ pos: q }) => Math.hypot(q.x - pos.x, q.z - pos.z) < 0.95));
  for (let i = seeds.length - 1; i > 0; i--) {
    const j = Math.floor(driftRng() * (i + 1));
    [seeds[i], seeds[j]] = [seeds[j], seeds[i]];
  }
  let chips = 0;
  for (const seed of seeds) {
    if (chips >= 96 || driftRng() < 0.24) continue;
    const direction = driftRng() * Math.PI * 2;
    const count = 2 + Math.floor(driftRng() * 3);
    for (let i = 0; i < count && chips < 96; i++) {
      const angle = direction + (driftRng() - 0.5) * 3.6;
      const r = 0.23 * seed.scale.x + 0.1 + driftRng() * 0.31;
      const x = seed.pos.x + r * Math.cos(angle), z = seed.pos.z + r * Math.sin(angle);
      if (!canPlace(x, z, 0.16) || deepTerrainMaterialWeightsAt(x, z).rock > 0.1 || z < DEEP_FISSURE.headZ && Math.abs(x - deepFissureCenter(z)) < 1.5) continue;
      const source = rubble[Math.floor(driftRng() * rubble.length)];
      const scale = (0.21 + 0.26 * driftRng() ** 2) / source.scale.x;
      const id = `reef-chip-${++chips}`;
      place({ ...source, name: id, rotY: driftRng() * Math.PI * 2 }, id, x, z, scale, "near");
    }
  }
  return placements;
}
var fishGlyph = [
  [[-1, 0.02], [0.73, 0.03]],
  [[-1, 0.02], [-0.69, 0.25], [-0.72, -0.21], [-1, 0.02]],
  [[-0.52, 0.31], [-0.38, 0.02], [-0.53, -0.25]],
  [[-0.25, 0.41], [0, 0.02], [-0.2, -0.34]],
  [[0.07, 0.45], [0.3, 0.03], [0.12, -0.35]],
  [[0.36, 0.42], [0.93, 0.2], [0.96, -0.06], [0.68, -0.28], [0.36, 0.42]],
  [[0.68, 0.15], [0.76, 0.12], [0.77, 0.04], [0.7, 0.02], [0.65, 0.08], [0.68, 0.15]]
];
var obelisk = columns[0];
var DEEP_WATER_RUNES = [
  {
    id: "deep-obelisk-rune",
    position: {
      x: obelisk.pos.x,
      y: obelisk.pos.y + obelisk.height * 0.58,
      z: obelisk.pos.z + obelisk.depth * 0.435 + 0.015
    },
    plane: "stone-face",
    rotationY: 0,
    scale: 1.61,
    emissionColor: 4388840,
    strokes: [
      [[0, 0.92], [0.28, 0.6], [0, 0.3], [-0.28, 0.6], [0, 0.92]],
      [[0, 0.28], [0.32, -0.1], [0, -0.48], [-0.32, -0.1], [0, 0.28]],
      [[0, -0.48], [0, -1.02]],
      [[-0.62, 0.42], [-0.55, -0.08], [-0.31, -0.43], [0, -0.6], [0.31, -0.43], [0.55, -0.08], [0.62, 0.42]]
    ]
  },
  {
    id: "deep-left-table-engraving",
    position: { x: -7.35, y: slabTop("deep-left-rune-table") + 8e-3, z: 7.1 },
    plane: "stone-top",
    rotationY: -0.2,
    scale: 1.38,
    strokes: fishGlyph
  },
  {
    id: "deep-right-table-engraving",
    position: { x: 9.68, y: slabTop("deep-right-rune-table") + 8e-3, z: -8.3 },
    plane: "stone-top",
    rotationY: 0.48,
    scale: 1.6,
    strokes: fishGlyph
  }
];
function buildDeepWaterWorld(shallow = buildOceanStarWorld()) {
  const colliders = columns.map(({ id, pos, width: width2, depth: depth2, height, shape, turn }) => shape === "slab" ? {
    kind: "box",
    id,
    placementId: id,
    cx: pos.x,
    cz: pos.z,
    rotY: turn,
    halfX: width2 * 0.4,
    halfZ: depth2 * 0.39,
    minY: pos.y,
    maxY: pos.y + height
  } : {
    kind: "cylinder",
    id,
    placementId: id,
    x: pos.x,
    z: pos.z,
    radius: Math.min(width2, depth2) * 0.43,
    minY: pos.y,
    maxY: pos.y + height
  });
  colliders.push(...reefAssets.filter(({ solid }) => solid).map(reefCollider));
  const { innerRadius, outerRadius, springHeight, depth, rotation } = DEEP_RUIN_ARCH;
  const legX = (innerRadius + outerRadius) * 0.5;
  for (const sign of [-1, 1]) {
    const pos = deepArchPart(sign * legX);
    const id = `deep-arch-leg-${sign}`;
    colliders.push({
      kind: "box",
      id,
      placementId: id,
      cx: pos.x,
      cz: pos.z,
      rotY: rotation,
      halfX: (outerRadius - innerRadius) * 0.56,
      halfZ: depth * 0.48,
      minY: pos.y - 0.15,
      maxY: deepArchPart(0).y + springHeight + 0.9
    });
  }
  const arch = deepArchPart(0);
  colliders.push({
    kind: "box",
    id: "deep-arch-crown",
    placementId: "deep-arch-crown",
    cx: arch.x,
    cz: arch.z,
    rotY: rotation,
    halfX: innerRadius * 0.72,
    halfZ: depth * 0.48,
    minY: arch.y + springHeight + innerRadius * 0.74,
    maxY: arch.y + springHeight + outerRadius
  });
  const { x, z, width, run, rises } = DEEP_WATER.stairway;
  const steps = rises.map((rise, i) => {
    const cz = z - i * run;
    return {
      tag: "terrace-step",
      id: `deep-stair-${i + 1}`,
      cx: x,
      cz,
      rotY: 0,
      halfX: width / 2,
      halfZ: run / 2,
      topY: deepTerrainHeightAt(x, cz) + rise
    };
  });
  const spawn = DEEP_WATER.spawn;
  const bubbleSources = buildDeepBubbleSources();
  const placements = buildDeepSeabedProps(shallow, colliders, steps);
  colliders.push(...sharedReefLandmarks.filter(({ solid }) => solid).map(reefCollider));
  const suspendedAnchor = (anchor, index, lift) => {
    const band = DEEP_ECOLOGY_BANDS[index % DEEP_ECOLOGY_BANDS.length];
    const z2 = (band.minZ + band.maxZ) * 0.5 + Math.sin(anchor.z * 0.43 + index * 2.4) * (band.maxZ - band.minZ) * 0.43;
    const x2 = deepChannelCenter(z2) + Math.sin(anchor.x * 0.55) * 7.2;
    return { x: x2, y: deepTerrainHeightAt(x2, z2) + lift, z: z2 };
  };
  return {
    id: DEEP_WATER.id,
    terrainHeight: deepTerrainHeightAt,
    swimBounds: null,
    placements,
    colliders,
    steps,
    anchors: {},
    spawn: { ...spawn, y: deepTerrainHeightAt(spawn.x, spawn.z) },
    proximityLandmarks: [],
    biomes: BIOME_SPECS,
    atmosphere: {
      bubbleColumns: bubbleSources.map(({ x: x2, z: z2, y, spanY, count }) => ({ x: x2, z: z2, minY: y, spanY, count })),
      bubbleCount: bubbleSources.reduce((total, source) => total + source.count, 0),
      fishCount: DEEP_FISH_SCHOOLS.reduce((total, school) => total + school.count, 0),
      moteCount: DEEP_WATER_LIFE.motes.count
    },
    ecology: {
      fishSchools: DEEP_FISH_SCHOOLS,
      smallFishShoals: DEEP_SMALL_FISH_SHOALS,
      jellyfish: shallow.ecology.jellyfish.map((spec, index) => ({
        ...spec,
        anchor: suspendedAnchor(spec.anchor, index, 5.5 + index % 5 * 1.5),
        scale: spec.scale * 0.78,
        tintMix: 0.62 + spec.tintMix * 0.36,
        depthLayer: "deep"
      })),
      algaeRibbons: shallow.ecology.algaeRibbons.map((spec, index) => ({
        ...spec,
        anchor: suspendedAnchor(spec.anchor, index, 1.8 + index % 4 * 1.2),
        length: spec.length * 0.82,
        tintMix: 0.6 + spec.tintMix * 0.38
      })),
      seagrassBands: DEEP_ECOLOGY_BANDS.map((band, index) => ({
        id: band.id,
        biome: "core",
        zone: "deep-reef",
        phaseOffset: index * 1.8,
        swayAmp: 0.23,
        flowDir: SEABED_CURRENT_DIR,
        points: placements.filter((prop) => prop.bandId === band.id).map(({ pos, scale }) => ({ x: pos.x, z: pos.z, scale: scale.x }))
      })),
      bubbleSources,
      coralPulse: CORAL_PULSE_SPEC,
      waterDepthBands: WATER_DEPTH_BANDS,
      currentDir: SEABED_CURRENT_DIR
    }
  };
}
var DEEP_WATER_LANDMARKS = { columns, reefAssets: [...reefAssets, ...sharedReefLandmarks], runes: DEEP_WATER_RUNES };
var DEEP_CONTACT_SEAMS = [
  [-8.1, 11.3, 4.1, 1.45, -0.48],
  [8, 13.7, 4, 1.45, 0.71],
  [-7.4, 7, 4.8, 1.6, 0.2],
  [6.6, 9.7, 4.2, 1.52, 0.18],
  [-8.2, -2.1, 5.1, 1.7, -1.45],
  [8.9, -5.1, 4.6, 1.5, -1.3],
  [-7.1, -23.3, 4.8, 1.9, -0.64],
  [8.4, -27.2, 4.6, 1.8, -0.52]
].map(([x, z, length, depth, rotY]) => ({ x, z, length, depth, rotY }));
var DEEP_WATER_LOOK_VIEWS = {
  landscape: { from: [0.75, -5.8, 24.4], to: [0.4, -8.6, -14], fov: 46 },
  portrait: { from: [5.8, -6.3, 25.8], to: [0.8, -9.1, -13], fov: 62 }
};
var DEEP_WATER_CAPTURE_VIEWS = {
  "01-overview": DEEP_WATER_LOOK_VIEWS.portrait,
  "02-obelisk": { from: [1.7, -12.3, 1], to: [-1.25, -13.7, -13], fov: 55 },
  "03-coral-crystals": { from: [3.2, -9.7, 17.2], to: [6, -12.2, 9.2], fov: 49 },
  "04-pickup": { from: [0.5, -12.75, 17.1], to: [-1, -14.25, 12.1], fov: 52 },
  landscape: DEEP_WATER_LOOK_VIEWS.landscape,
  floor: { from: [1.8, -18.6, -12], to: [0.5, -23, -31], fov: 53 },
  surface: { from: [-3.4, -9.6, 7.5], to: [0.5, 1.2, -15], fov: 54 }
};
var DEEP_WATER_LIFE = {
  sunPosition: [-23, 123.7, 29],
  shafts: [
    // Frame the obelisk cleanly on east & west shoulders without washing out the rune face
    { x: 2.8, z: -12.6, bottom: -24.8, radius: 1.38, tilt: 0.13, strength: 1.56 },
    { x: 7, z: -13.8, bottom: -26, radius: 1.42, tilt: 0.115, strength: 1.48 },
    { x: -7.4, z: -4.2, bottom: -24.2, radius: 1.18, tilt: 0.1, strength: 1.44 },
    // Entrance flanking beam & crystal ledge diagonal accent
    { x: -5.4, z: 6.2, bottom: -17.8, radius: 1.12, tilt: 0.115, strength: 1.24 },
    { x: 5.8, z: 4, bottom: -21, radius: 1.14, tilt: 0.105, strength: 1.28 },
    // Pillar forest & broken-column deep shafts
    { x: -4.2, z: -22.6, bottom: -27.8, radius: 1.22, tilt: 0.14, strength: 1.46 },
    { x: 1.6, z: -24.4, bottom: -28, radius: 1.12, tilt: 0.125, strength: 1.34 },
    // Abyssal fissure & far canyon veil beams
    { x: 5.2, z: -29, bottom: -28.6, radius: 1.06, tilt: 0.155, strength: 1.36 },
    { x: -4.8, z: -33.4, bottom: -28.4, radius: 0.92, tilt: 0.08, strength: 1.3 }
  ],
  shaftPriority: [0, 3, 8, 5, 7, 12, 22, 10, 14, 18],
  shaftSpread: { x: 0.6, z: 0.83, offsetZ: -8 },
  motes: { count: 384, halfWidth: 11, maxLift: 19 },
  bubbleVents: [
    { x: -4.8, z: 13.3, spanY: 15, count: 18, biome: "south" },
    { x: 4.6, z: 6.5, spanY: 17, count: 17, biome: "east" },
    { x: -6.9, z: 1.2, spanY: 17, count: 17, biome: "core" },
    { x: 2.2, z: -6.5, spanY: 20, count: 20, biome: "core", sand: true },
    { x: 1.9, z: -17.1, spanY: 26, count: 19, biome: "north" },
    { x: -3.3, z: -33.2, spanY: 28, count: 19, biome: "north" },
    { x: -6, z: 8.6, spanY: 16, count: 10, biome: "south" },
    { x: 5.2, z: 0.1, spanY: 24, count: 11, biome: "east" },
    { x: -4.7, z: -17.7, spanY: 28, count: 12, biome: "north" },
    { x: 6.4, z: -31.2, spanY: 31.5, count: 12, biome: "north" },
    { x: 2.9, z: 9.6, spanY: 12, count: 10, biome: "south", sand: true },
    { x: -3.8, z: -4.7, spanY: 18, count: 12, biome: "core", sand: true },
    { x: 4.8, z: -11.1, spanY: 22, count: 10, biome: "east" },
    { x: -3.1, z: -26.4, spanY: 22, count: 9, biome: "north", sand: true }
  ]
};
function buildDeepGodRayLayout() {
  const source = buildVolumetricGodRayLayout();
  const { shaftPriority, shafts: featured, shaftSpread } = DEEP_WATER_LIFE;
  const priorities = new Set(shaftPriority);
  const ordered = [...shaftPriority.map((index) => source.shafts[index]), ...source.shafts.filter((shaft) => !priorities.has(shaft.id))];
  const shafts = ordered.map((shaft, id) => {
    const site = featured.at(id);
    const x = site?.x ?? shaft.pos[0] * shaftSpread.x;
    const z = site?.z ?? shaft.pos[2] * shaftSpread.z + shaftSpread.offsetZ;
    const startY = site ? OCEAN_STAR.waterSurfaceY : shaft.startY;
    const bottom = site?.bottom ?? deepTerrainHeightAt(x, z) + 0.6;
    const height = Math.max(11, startY - bottom);
    return {
      ...shaft,
      id,
      pos: [x, startY - height * 0.5, z],
      startY,
      height,
      diameterScale: site?.radius ?? shaft.diameterScale * 0.74,
      rotX: site?.tilt ?? shaft.rotX,
      rotZ: site ? -site.tilt * 0.51 : shaft.rotZ,
      intensity: site?.strength ?? shaft.intensity * 0.39,
      colorTemp: clamp(shaft.colorTemp * 0.48 - 0.55, -1, 1)
    };
  });
  const random = mulberry32(9503);
  const dustMotes = shafts.slice(0, shaftPriority.length).flatMap((shaft) => {
    const count = shaft.id < 5 ? 60 : 28;
    return Array.from({ length: count }, (_, i) => {
      const fraction = (i + random()) / count;
      const h = (fraction - 0.5) * shaft.height * 0.94;
      const radius = Math.sqrt(random()) * shaft.diameterScale * (1.35 - fraction * 0.7);
      const theta = random() * 2 * Math.PI;
      const x = radius * Math.cos(theta);
      const z = radius * Math.sin(theta);
      const y = x * Math.sin(shaft.rotZ) + h * Math.cos(shaft.rotZ);
      return {
        shaftId: shaft.id,
        x: shaft.pos[0] + x * Math.cos(shaft.rotZ) - h * Math.sin(shaft.rotZ),
        y: shaft.pos[1] + y * Math.cos(shaft.rotX) - z * Math.sin(shaft.rotX),
        z: shaft.pos[2] + y * Math.sin(shaft.rotX) + z * Math.cos(shaft.rotX),
        size: 0.032 + random() * 0.052,
        phase: random() * Math.PI * 2,
        twinkleHz: 0.28 + random() * 0.57,
        warmth: 0.14 + random() * 0.42
      };
    });
  });
  return { shafts, dustMotes, stats: analyzeGodRayLayout(shafts, dustMotes.length) };
}
var DEEP_FISH_SCHOOLS = [
  {
    id: "canyon-mouth",
    biome: "core",
    depthLayer: "mid",
    center: { x: 3.8, y: -5.9, z: -15 },
    radiusX: 2.9,
    radiusZ: 4.4,
    angularSpeed: 0.27,
    count: 9,
    scatterRadius: 3.2,
    scatterStrength: 1.7,
    scaleRange: [0.35, 0.78],
    bobAmp: 0.7,
    phaseOffset: 1.5
  },
  {
    id: "canyon-floor",
    biome: "core",
    depthLayer: "deep",
    center: { x: -2.5, y: -14.5, z: -9 },
    radiusX: 2.5,
    radiusZ: 4.4,
    angularSpeed: -0.23,
    count: 8,
    scatterRadius: 3.2,
    scatterStrength: 1.4,
    scaleRange: [0.38, 0.72],
    bobAmp: 0.6,
    phaseOffset: 3.4
  },
  {
    id: "canyon-far",
    biome: "core",
    depthLayer: "deep",
    center: { x: -2.8, y: -7.5, z: -29 },
    radiusX: 3.2,
    radiusZ: 5.8,
    angularSpeed: 0.19,
    count: 10,
    scatterRadius: 3.5,
    scatterStrength: 1.2,
    scaleRange: [0.38, 0.71],
    bobAmp: 0.95,
    phaseOffset: 5.1
  },
  {
    id: "entrance-current",
    biome: "south",
    depthLayer: "mid",
    center: { x: -2.2, y: -9.4, z: 8.9 },
    radiusX: 2.1,
    radiusZ: 4.1,
    angularSpeed: -0.24,
    count: 9,
    scatterRadius: 3.1,
    scatterStrength: 1.45,
    scaleRange: [0.35, 0.67],
    bobAmp: 0.65,
    phaseOffset: 2.7
  },
  {
    id: "fissure-current",
    biome: "north",
    depthLayer: "deep",
    center: { x: 2.7, y: -19.6, z: -27.4 },
    radiusX: 2.5,
    radiusZ: 5,
    angularSpeed: 0.23,
    count: 8,
    scatterRadius: 3.4,
    scatterStrength: 1.34,
    scaleRange: [0.39, 0.73],
    bobAmp: 0.72,
    phaseOffset: 4.4
  }
];
var reefFishSites = [
  [-3.8, 8.4, 1.4],
  [3.8, 5.1, 3.35],
  [-4.9, -2, 3.4],
  [4.8, -5.2, 2.9],
  [2.5, -16.4, 4.4],
  [-3.85, -22.5, 3.6],
  [1.1, -31.6, 4.8]
];
var DEEP_SMALL_FISH_SHOALS = reefFishSites.map(([x, z, lift], index) => ({
  id: `canyon-reef-shoal-${index + 1}`,
  biome: "core",
  depthLayer: "deep",
  center: { x, y: deepTerrainHeightAt(x, z) + lift, z },
  radiusX: 1.15 + index % 3 * 0.26,
  radiusZ: 2.2 + index % 3 * 0.33,
  angularSpeed: (index % 2 ? -1 : 1) * (0.32 + index * 0.023),
  count: 14 + index % 3,
  spreadRadius: 0.66,
  scaleRange: [0.3, 0.51],
  phaseOffset: index * 1.7
}));
function buildDeepBubbleSources() {
  return DEEP_WATER_LIFE.bubbleVents.map((vent, i) => ({
    ...vent,
    id: `canyon-vent-${i + 1}`,
    anchorType: "sand" in vent ? "sand-vent" : "reef-crevice",
    anchorRef: "canyon",
    y: deepTerrainHeightAt(vent.x, vent.z) + 0.12,
    rippleRadius: 0.58,
    ripplePeriodSec: 3.4
  }));
}

// src/game/liyayu-motion.ts
var CRUISE_SPEED = 0.68;
var SPRINT_SPEED = 1.74;
var TURN_LIMIT = 2.7;
var TAU = 2 * Math.PI;
var DEG = Math.PI / 180;
var FOOTPRINT_X = [-LIYAYU.halfWidth, 0, LIYAYU.halfWidth].map((x) => x * LIYAYU.length);
var FOOTPRINT_Z = [LIYAYU.tailZ, LIYAYU.tailZ / 2, 0, LIYAYU.noseZ / 2, LIYAYU.noseZ].map((z) => z * LIYAYU.length);
var BELLY_Y = LIYAYU.bellyY * LIYAYU.length;
function liyayuTerrainAttitude(x, z, heading, world2) {
  if (isOnWalkStep(x, z, world2)) return { pitch: 0, roll: 0 };
  const normal = terrainNormalAt(x, z, world2);
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  const along = normal.x * sin + normal.z * cos;
  const across = normal.x * cos - normal.z * sin;
  return { pitch: Math.atan2(along, normal.y), roll: Math.atan2(-across, Math.hypot(normal.y, along)) };
}
var LiyayuMotion = class {
  home;
  position;
  radius = LIYAYU.radius;
  heading;
  course;
  pitch = 0;
  roll = 0;
  tuck = 0;
  bank = 0;
  tailBend = 0;
  retreating = false;
  patrolPhase;
  tailPhase;
  hoverPhase;
  clock;
  speed = 0;
  constructor(x, z, heading, phase, world2) {
    this.heading = this.course = heading;
    this.patrolPhase = this.tailPhase = this.hoverPhase = phase;
    this.clock = phase * 0.13;
    const pose = this.samplePose(x, z, heading, LIYAYU.hover, world2);
    this.position = { x, y: pose.y, z };
    this.home = { ...this.position, height: LIYAYU.height, heading };
    this.pitch = pose.pitch;
    this.roll = pose.roll;
  }
  update(hero, dt2, world2, obstacles, neighbors) {
    if (dt2 <= 0) return;
    const { position: pet, home, radius } = this;
    const awayX = pet.x - hero.x;
    const awayZ = pet.z - hero.z;
    const distance = Math.hypot(awayX, pet.y + LIYAYU.height * 0.5 - (hero.y + 0.63), awayZ);
    this.retreating = distance < (this.retreating ? 2.65 : 1.95);
    this.tuck += (Number(this.retreating) - this.tuck) * damp(this.retreating ? 9 : 3, dt2);
    this.clock += dt2;
    const cycle = this.clock % 12;
    const patrol = 1 - smoothstep((cycle - 7.8) / 0.6) + smoothstep((cycle - 11) / 0.6);
    const drive = Math.max(patrol, this.tuck);
    this.patrolPhase += dt2 * drive * 1.12;
    const escape = Math.atan2(awayX, awayZ);
    const retreat = 1.68 * this.tuck;
    const dx = home.x + Math.sin(this.patrolPhase) * 0.6 + Math.sin(escape) * retreat - pet.x;
    const dz = home.z + Math.cos(this.patrolPhase) * 0.53 + Math.cos(escape) * retreat - pet.z;
    const bearing = Math.atan2(dx, dz);
    const turn = clamp(angleDelta(this.course, bearing) * 5, -TURN_LIMIT, TURN_LIMIT) * drive;
    this.course += turn * dt2;
    const speedLimit = CRUISE_SPEED + (SPRINT_SPEED - CRUISE_SPEED) * this.tuck;
    const advance = Math.min(speedLimit * dt2, Math.hypot(dx, dz)) * drive * Math.max(0, Math.cos(angleDelta(this.course, bearing)));
    const x = pet.x + advance * Math.sin(this.course);
    const z = pet.z + advance * Math.cos(this.course);
    const lean = Math.min(1, Math.abs(turn) / 0.6) * (5 + 7 * clamp((Math.abs(turn) - 0.6) / (TURN_LIMIT - 0.6), 0, 1));
    this.bank += (-Math.sign(turn) * lean * DEG - this.bank) * damp(8, dt2);
    const pace = clamp(this.speed / CRUISE_SPEED, 0, 1);
    const power = clamp(this.speed / SPRINT_SPEED, 0, 1);
    this.tailPhase += dt2 * TAU * (1.38 + 0.92 * power);
    this.hoverPhase += dt2 * (2.1 + 1.2 * pace);
    const wave = Math.sin(this.tailPhase);
    const heading = this.course + wave * (0.068 * pace + 0.13 * power);
    this.tailBend = Math.sin(this.tailPhase - 0.85) * (0.04 + 0.96 * power);
    const hover = LIYAYU.hover + Math.sin(this.hoverPhase) * (5e-3 + 0.025 * pace);
    const proposed = this.samplePose(x, z, heading, hover, world2);
    const accepted = proposed.y <= proposed.limit && Math.abs(proposed.y - pet.y) <= 1.8 * dt2 && petVolumeIsClear(x, proposed.y + BELLY_Y, z, radius, home.height - BELLY_Y, obstacles) && neighbors.every((other) => other === this || proposed.y + home.height <= other.position.y || other.position.y + other.home.height <= proposed.y || Math.hypot(other.position.x - x, other.position.z - z) >= radius + other.radius);
    const pose = accepted ? proposed : this.samplePose(pet.x, pet.z, heading, hover, world2);
    if (pose.y <= pose.limit && Math.abs(pose.y - pet.y) <= 1.8 * dt2) {
      if (accepted) {
        pet.x = x;
        pet.z = z;
      }
      pet.y = pose.y;
      this.heading = heading;
      this.pitch = pose.pitch;
      this.roll = pose.roll;
    }
    this.speed += ((accepted ? advance / dt2 : 0) - this.speed) * damp(10, dt2);
  }
  samplePose(x, z, heading, hover, world2) {
    const floor = supportHeightAt(x, z, world2);
    const { pitch, roll: slopeRoll } = liyayuTerrainAttitude(x, z, heading, world2);
    const roll = slopeRoll + this.bank;
    const sinR = Math.sin(roll), cosR = Math.cos(roll);
    const sinP = Math.sin(pitch), cosP = Math.cos(pitch);
    const sinH = Math.sin(heading), cosH = Math.cos(heading);
    let y = floor + hover;
    for (const localX of FOOTPRINT_X) {
      const px = localX * cosR - BELLY_Y * sinR;
      const py = localX * sinR + BELLY_Y * cosR;
      for (const localZ of FOOTPRINT_Z) {
        const pz = py * sinP + localZ * cosP;
        const offsetY = py * cosP - localZ * sinP;
        const bed = supportHeightAt(x + px * cosH + pz * sinH, z - px * sinH + pz * cosH, world2);
        y = Math.max(y, bed - offsetY + 0.018);
      }
    }
    return { y, limit: floor + LIYAYU.maxHover, pitch, roll };
  }
};

// src/game/deep-wildlife.ts
var speciesById = /* @__PURE__ */ new Map();
var habitats = new Set(DEEP_WILD_SLOTS.map((slot) => slot.habitat));
function registerDeepWildSpecies(species) {
  const { id, heightM } = species;
  if (!Object.hasOwn(PET_SPECIES, id) || !("wildLevels" in PET_SPECIES[id]) || speciesById.has(id) || !Number.isFinite(heightM) || heightM <= 0 || !species.habitats.length || species.habitats.some((habitat) => !habitats.has(habitat))) {
    throw new RangeError(`Invalid or duplicate deep-water species ${id}`);
  }
  const entry = { ...species, habitats: [...species.habitats] };
  speciesById.set(id, entry);
  return () => {
    if (speciesById.get(id) === entry) speciesById.delete(id);
  };
}
registerDeepWildSpecies({ id: "liyayu", heightM: LIYAYU.height, habitats: ["shelf", "ruins"] });
function buildDeepWildSpawns(world2) {
  if (world2.id !== DEEP_WATER.id) return [];
  const species = [...speciesById.values()];
  const next = { shelf: 0, ruins: 0, rift: 0 };
  return DEEP_WILD_SLOTS.flatMap(({ id, habitat, x, z, lift, heading }, index) => {
    const available = species.filter((entry) => entry.habitats.includes(habitat));
    if (!available.length) return [];
    const { id: speciesId, heightM } = available[next[habitat]++ % available.length];
    const [min, max] = PET_SPECIES[speciesId].wildLevels;
    const phase = index * 2.39996;
    return [{
      id: `${DEEP_WATER.id}:${id}:${speciesId}`,
      species: speciesId,
      level: min + index % (max - min + 1),
      motion: speciesId === "liyayu" ? new LiyayuMotion(x, z, heading, phase, world2) : new DeepSwimMotion({
        x,
        y: maxSupportHeightAround(x, z, heightM * 0.55, world2) + lift,
        z,
        height: heightM,
        heading
      }, phase)
    }];
  });
}
var DeepSwimMotion = class {
  constructor(home, phase) {
    this.home = home;
    this.phase = phase;
    const { x, y, z, height, heading } = home;
    this.position = { x, y, z };
    this.radius = height * 0.55;
    this.heading = heading;
  }
  position;
  radius;
  heading;
  pitch = 0;
  roll = 0;
  tuck = 0;
  retreating = false;
  update(hero, dt2, world2, obstacles, neighbors) {
    if (dt2 <= 0) return;
    const { home, position: pet, radius } = this;
    const away = Math.hypot(pet.x - hero.x, pet.z - hero.z);
    const distance = Math.hypot(away, pet.y + home.height * 0.5 - (hero.y + 0.63));
    this.retreating = distance < (this.retreating ? 2.65 : 1.95);
    this.tuck += (Number(this.retreating) - this.tuck) * damp(this.retreating ? 10 : 3, dt2);
    this.phase += dt2 * (0.97 + this.tuck * 3.2);
    const phase = this.phase;
    const escape = away > 0.01 ? Math.atan2(pet.x - hero.x, pet.z - hero.z) : home.heading;
    const retreat = 1.25 * this.tuck;
    const dx = home.x + Math.sin(phase) * 0.43 + Math.sin(escape) * retreat - pet.x;
    const dz = home.z + Math.cos(phase * 0.78) * 0.36 + Math.cos(escape) * retreat - pet.z;
    const speed = 0.51 + 1.08 * this.tuck;
    const advance = Math.min(dt2 * 3, speed * dt2 / Math.max(1e-3, Math.hypot(dx, dz)));
    const x = pet.x + dx * advance;
    const z = pet.z + dz * advance;
    const desiredY = home.y + Math.sin(phase * 0.68) * 0.17 + this.tuck * 0.29;
    const y = Math.max(
      maxSupportHeightAround(x, z, radius, world2) + 0.24,
      pet.y + clamp(desiredY - pet.y, -speed * dt2, speed * dt2)
    );
    if (Math.abs(y - pet.y) <= speed * dt2 + 1e-6 && petVolumeIsClear(x, y, z, radius, home.height, obstacles) && neighbors.every((other) => other === this || y + home.height <= other.position.y || other.position.y + other.home.height <= y || Math.hypot(other.position.x - x, other.position.z - z) >= radius + other.radius)) {
      pet.x = x;
      pet.y = y;
      pet.z = z;
    }
    const facing = this.retreating ? escape : home.heading + Math.sin(phase * 0.72) * 0.55;
    this.heading += clamp(angleDelta(this.heading, facing) * damp(5, dt2), -4 * dt2, 4 * dt2);
    this.pitch = Math.sin(phase) * 0.08 - this.tuck * 0.15;
    this.roll = Math.sin(phase * 1.9) * (0.11 + 0.08 * this.tuck);
  }
};

// src/game/ocean-star-scenes.ts
var OCEAN_STAR_SCENES = {
  [OCEAN_STAR.id]: {
    id: OCEAN_STAR.id,
    title: OCEAN_STAR.title,
    terrain: WORLD_EXPANSION_SPEC,
    buildWorld: buildOceanStarWorld
  },
  [DEEP_WATER.id]: {
    id: DEEP_WATER.id,
    title: DEEP_WATER.title,
    terrain: DEEP_WATER,
    buildWorld: buildDeepWaterWorld
  }
};

// src/game/ocean-star-deep.test.ts
var world = OCEAN_STAR_SCENES.deep.buildWorld();
var dt = 1 / 60;
var input = { moveX: 0, moveY: 0, camYaw: 0, run: false };
test("A86 both scenes expose their full display names under the existing IDs", () => {
  assert.equal(OCEAN_STAR_SCENES["ocean-star"].title, "\u6D77\u6D0B\u661F\u6D45\u6C34\u533A");
  assert.equal(OCEAN_STAR_SCENES.deep.title, "\u6D77\u6D0B\u661F\u6DF1\u6C34\u533A");
});
function walk(x, z, dx, dz, seconds) {
  const walker = new OceanStarWalker({ x, z, y: supportHeightAt(x, z, world), heading: Math.PI });
  const speed = OCEAN_STAR.walkSpeed / Math.hypot(dx, dz);
  let longestStall = 0;
  let stall = 0;
  let peakY = walker.y;
  let contacts = 0;
  for (let i = 0; i < seconds / dt; i++) {
    const { x: oldX, y, z: oldZ } = walker;
    if (resolveCollisions(oldX + dx * speed * dt, oldZ + dz * speed * dt, y, OCEAN_STAR.playerRadius, world).collided) contacts++;
    walker.update(dt, { ...input, moveX: dx, moveY: -dz }, world);
    assert.ok(
      !overlapsCollider(walker.x, walker.z, walker.y, OCEAN_STAR.playerRadius - 2e-3, world),
      "capsule penetrated a rock"
    );
    assert.ok(walker.grounded, "the walking routes stay grounded");
    assert.ok(Math.abs(walker.y - y) <= OCEAN_STAR.maxStepHeight);
    peakY = Math.max(peakY, walker.y);
    stall = Math.hypot(walker.x - oldX, walker.z - oldZ) >= 4e-3 ? 0 : stall + 1;
    longestStall = Math.max(longestStall, stall * dt);
  }
  assert.ok(longestStall <= 0.5, `movement stalled for ${longestStall.toFixed(2)}s`);
  return { walker, peakY, contacts };
}
test("A68 registers deep water with a clear, supported spawn and a 25m+ canyon", () => {
  assert.equal(world.id, DEEP_WATER.id);
  assert.ok(Object.hasOwn(OCEAN_STAR_SCENES, OCEAN_STAR.id));
  const { x, y, z } = world.spawn;
  const walker = new OceanStarWalker(world.spawn);
  walker.update(dt, input, world);
  assert.equal(walker.y, y);
  assert.ok(walker.grounded && isSlopeWalkable(walker.slopeDeg));
  assert.equal(supportHeightAt(x, z, world), y);
  assert.equal(overlapsCollider(x, z, y, OCEAN_STAR.playerRadius, world), false);
  const canyonDepth = Math.min(deepTerrainHeightAt(-30, -24), deepTerrainHeightAt(30, -24)) - deepTerrainHeightAt(0, -24);
  assert.ok(canyonDepth >= 25, `canyon relief is only ${canyonDepth.toFixed(1)}m`);
  console.log(`A68 canyon cross-section relief ${canyonDepth.toFixed(1)}m`);
  assert.ok(DEEP_WATER_LANDMARKS.runes.find(({ id }) => id === "deep-obelisk-rune")?.emissionColor);
  assert.ok(DEEP_ACCENTS.some(({ id, kind }) => id === "deep-yellow-crystal-cluster" && kind === "gold-crystal"));
});
test("A68 continuous heightfield closes eight sightlines and contains swimmers behind real cliffs", () => {
  assert.equal(world.swimBounds, null);
  const edge = DEEP_WATER.terrainSizeM / 2;
  for (let across = -edge; across <= edge; across += 0.5) {
    for (const [x, z] of [[across, -edge], [across, edge], [-edge, across], [edge, across]]) {
      assert.ok(deepTerrainHeightAt(x, z) >= OCEAN_STAR.waterSurfaceY);
    }
  }
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const dx = Math.sin(angle);
    const dz = -Math.cos(angle);
    const { x, y, z } = world.spawn;
    const distances = Array.from({ length: 160 }, (_, index) => (index + 1) * 0.5);
    assert.ok(distances.some((distance) => deepTerrainHeightAt(x + dx * distance, z + dz * distance) > y + 1.55));
    const swimmer = new OceanStarWalker({ ...world.spawn, y: OCEAN_STAR.maxSwimY - 0.05 });
    swimmer.grounded = false;
    swimmer.swimming = true;
    for (let frame = 0; frame < 30 / dt; frame++) {
      swimmer.update(dt, { ...input, moveX: dx, moveY: -dz, ascend: true }, world);
      assert.ok(Math.max(Math.abs(swimmer.x), Math.abs(swimmer.z)) < edge);
    }
  }
});
test("A68 the walker follows the canyon ramp, auto-steps a stone crossing and slides along rock", () => {
  assert.equal(isSlopeWalkable(50), true);
  assert.equal(isSlopeWalkable(50.01), false);
  const { x, z } = world.spawn;
  const forward = walk(x, z, 0, -1, 5.5).walker;
  assert.ok(forward.z < -8 && forward.y < world.spawn.y - 3);
  const upslope = walk(forward.x, forward.z, 0, 1, 4).walker;
  assert.ok(upslope.y > forward.y + 3);
  const stair = DEEP_WATER.stairway;
  const crossing = walk(stair.x, stair.z + stair.run * 0.65, 0, -1, 2.1);
  assert.ok(crossing.peakY > world.spawn.y + 0.55 && crossing.walker.z < world.steps.at(-1).cz);
  const slide = walk(4, 13, 0.8, -0.6, 2.2);
  assert.ok(slide.contacts > 10 && slide.walker.z < 9, "diagonal input should slide past the crystal ledge");
  const wall = new OceanStarWalker({ x: 13, y: supportHeightAt(13, 0, world), z: 0, heading: Math.PI / 2 });
  for (let i = 0; i < 120; i++) wall.update(dt, { ...input, moveX: 1 }, world);
  assert.ok(wall.x > 14 && wall.x < 19 && worldTerrainSlopeAt(wall.x, wall.z, world) <= 50.1);
  const blockedX = wall.x;
  for (let i = 0; i < 30; i++) wall.update(dt, { ...input, moveX: -1 }, world);
  assert.ok(wall.x < blockedX - 1, "the walker can immediately back away from the cliff");
});
test("A68 sediment, wet sand, stone and dark rock blend with normalized weights", () => {
  const totals = [0, 0, 0, 0];
  for (const z of [-30, -7, 0, 15]) {
    for (let x = -27; x <= 27; x += 1) {
      const weights = Object.values(deepTerrainMaterialWeightsAt(x, z));
      assert.ok(weights.every((weight) => weight >= 0 && weight <= 1));
      assert.ok(Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 1) < 1e-6);
      weights.forEach((weight, index) => {
        totals[index] = Math.max(totals[index], weight);
      });
    }
  }
  assert.ok(totals.every((weight) => weight >= 0.5));
});
test("A81 each coral and crystal color has 6\u201310 clusters", () => {
  for (const kind of ["pink-coral", "purple-coral", "blue-crystal", "gold-crystal"]) {
    const count = DEEP_ACCENTS.filter((accent2) => accent2.kind === kind).length;
    assert.ok(count >= 6 && count <= 10, `${kind}: ${count} clusters`);
  }
});
test("A115 Liyayu occupies two deep-water schools and is absent from shallow water", () => {
  const fish = buildDeepWildSpawns(world);
  const { name, wildLevels: [min, max] } = PET_SPECIES.liyayu;
  assert.equal(name, "\u5229\u7259\u9C7C");
  assert.ok(fish.length >= 6);
  assert.equal(new Set(fish.map(({ id }) => id)).size, fish.length);
  assert.deepEqual(buildDeepWildSpawns(world), fish);
  assert.deepEqual(buildDeepWildSpawns(OCEAN_STAR_SCENES["ocean-star"].buildWorld()), []);
  const obstacles = buildCameraObstacles(world);
  const distance = (a, b) => {
    const p = a.motion.position, q = b.motion.position;
    return Math.hypot(p.x - q.x, p.z - q.z);
  };
  for (const pet of fish) {
    const { x, y, z } = pet.motion.position;
    assert.equal(pet.species, "liyayu");
    assert.ok(pet.level >= min && pet.level <= max);
    assert.ok(fish.some((other) => other !== pet && distance(pet, other) < 2.8));
    assert.ok(fish.some((other) => distance(pet, other) > 20));
    const clearance = y - supportHeightAt(x, z, world);
    assert.ok(clearance >= 0.15 && clearance <= 0.45);
    assert.ok(petVolumeIsClear(x, y, z, pet.motion.radius, pet.motion.home.height, obstacles));
  }
});
test("A82 compatible species can register for unused deep-water habitats", (t) => {
  const baseline = buildDeepWildSpawns(world);
  const sample = { id: "beier", heightM: 0.75, habitats: ["rift"] };
  const unregister = registerDeepWildSpecies(sample);
  t.after(unregister);
  assert.throws(() => registerDeepWildSpecies(sample), /duplicate/);
  assert.deepEqual(buildDeepWildSpawns(OCEAN_STAR_SCENES["ocean-star"].buildWorld()), []);
  const slots = DEEP_WILD_SLOTS.filter(({ habitat }) => habitat === "rift");
  assert.deepEqual(
    buildDeepWildSpawns(world).filter(({ species }) => species === sample.id).map(({ id }) => id),
    slots.map(({ id }) => `deep:${id}:beier`)
  );
  unregister();
  assert.deepEqual(buildDeepWildSpawns(world), baseline);
});
test("A115 Liyayu swims above the floor, tucks and moves away on approach", () => {
  const school = buildDeepWildSpawns(world).map(({ motion }) => motion);
  const fish = school[0];
  const obstacles = buildCameraObstacles(world);
  const distantHero = { ...world.spawn, z: world.spawn.z + 4 };
  const starts = school.map(({ position }) => ({ ...position }));
  const advance = (hero2, frames) => {
    for (let frame = 0; frame < frames; frame++) {
      for (const pet of school) pet.update(hero2, dt, world, obstacles, school);
      school.forEach(({ position: { x, y, z }, radius, home: { height } }, index) => {
        assert.ok(y > supportHeightAt(x, z, world) && petVolumeIsClear(x, y, z, radius, height, obstacles));
        for (const other of school.slice(index + 1)) {
          const { x: ox, y: oy, z: oz } = other.position;
          if (y + height <= oy || oy + other.home.height <= y) continue;
          assert.ok(Math.hypot(x - ox, z - oz) >= radius + other.radius);
        }
      });
    }
  };
  advance(distantHero, 60);
  school.forEach(({ position, tuck }, index) => {
    const start = starts[index];
    assert.ok(Math.hypot(position.x - start.x, position.z - start.z, position.y - start.y) > 0.1);
    assert.equal(tuck, 0);
  });
  assert.ok(Math.abs(fish.position.y - starts[0].y) > 0.02);
  const hero = { ...fish.position, z: fish.position.z + 0.75 };
  advance(hero, 45);
  assert.ok(fish.tuck > 0.65);
  assert.ok(Math.hypot(fish.position.x - hero.x, fish.position.z - hero.z) > 1.12);
  advance(distantHero, 120);
  assert.ok(school.every(({ tuck }) => tuck < 0.02));
});
test("A122 Liyayu banks and swims along a 24\xB0 bed, then hovers steadily", () => {
  const slope = Math.tan(24 * Math.PI / 180);
  const inclined = { ...world, terrainHeight: (x) => x * slope, steps: [] };
  const fish = new LiyayuMotion(0, 0, Math.PI / 2, 0, inclined);
  const hero = { x: 30, y: 0, z: 30 };
  let yaw = 0;
  let cycles = 0;
  let peakBank = 0;
  let bob = 0;
  let rest;
  for (let frame = 1; frame <= 660; frame++) {
    const prev = { ...fish.position };
    fish.update(hero, dt, inclined, [], [fish]);
    const { x, y, z } = fish.position;
    const gap = y - supportHeightAt(x, z, inclined);
    assert.ok(gap >= 0.15 && gap <= 0.45);
    bob = Math.max(bob, Math.abs(gap - LIYAYU.hover));
    const { pitch, roll } = liyayuTerrainAttitude(x, z, fish.heading, inclined);
    assert.ok(Math.abs(fish.pitch - pitch) < 1e-9);
    assert.ok(Math.abs(fish.roll - roll - fish.bank) < 1e-9);
    peakBank = Math.max(peakBank, Math.abs(fish.bank) * 180 / Math.PI);
    if (Math.hypot(x - prev.x, z - prev.z) > 1e-3) {
      assert.ok(Math.abs(angleDelta(fish.heading, Math.atan2(x - prev.x, z - prev.z))) < 0.21);
    }
    if (frame >= 90 && frame <= 270) {
      const nextYaw = angleDelta(fish.course, fish.heading);
      if (yaw < 0 && nextYaw >= 0) cycles++;
      yaw = nextYaw;
    }
    if (frame === 540) rest = { x, y, z };
    if (rest) assert.ok(Math.hypot(x - rest.x, y - rest.y, z - rest.z) < 0.02);
  }
  assert.ok(cycles >= 3, `${cycles} swim cycles over 3s`);
  assert.ok(peakBank >= 5 && peakBank <= 12, `${peakBank}\xB0 peak bank`);
  assert.ok(bob >= 0.024 && bob <= 0.030001, `${bob}m peak bob`);
});
test("A122 Liyayu increases its tail sweep when it darts away", () => {
  const level = { ...world, terrainHeight: () => 0, steps: [] };
  const fish = new LiyayuMotion(0, 0, 0, 0, level);
  let cruise = 0;
  let sprint = 0;
  for (let frame = 0; frame < 180; frame++) {
    fish.update({ x: 5, y: 0, z: 5 }, dt, level, [], [fish]);
    cruise = Math.max(cruise, Math.abs(fish.tailBend));
  }
  for (let frame = 0; frame < 90; frame++) {
    const { x, y, z } = fish.position;
    const hero = { x: x - Math.sin(fish.course), y, z: z - Math.cos(fish.course) };
    fish.update(hero, dt, level, [], [fish]);
    sprint = Math.max(sprint, Math.abs(fish.tailBend));
  }
  assert.ok(cruise > 0.24 && sprint > 1.9 * cruise, JSON.stringify({ cruise, sprint }));
});
test("A82 landmark routes and sample sites are walkable", () => {
  assert.equal(Object.keys(DEEP_LANDMARK_GROUPS).length, 4);
  for (const [name, { route }] of Object.entries(DEEP_LANDMARK_GROUPS)) {
    for (let i = 1; i < route.length; i++) {
      const [x, z] = route[i - 1];
      const [endX, endZ] = route[i];
      const distance = Math.hypot(endX - x, endZ - z);
      const steps = Math.ceil(distance / OCEAN_STAR.playerRadius);
      for (let step = 0; step <= steps; step++) {
        const px = x + (endX - x) * step / steps;
        const pz = z + (endZ - z) * step / steps;
        assert.ok(isSlopeWalkable(worldTerrainSlopeAt(px, pz, world)), `${name}: steep path at (${px}, ${pz})`);
        assert.ok(
          !overlapsCollider(px, pz, supportHeightAt(px, pz, world), OCEAN_STAR.playerRadius, world),
          `${name}: obstructed path at (${px}, ${pz})`
        );
      }
    }
  }
  assert.equal(DEEP_PICKUP_SITES.length, 3);
  for (const { id, x, z } of DEEP_PICKUP_SITES) {
    assert.ok(isSlopeWalkable(worldTerrainSlopeAt(x, z, world)), id);
    assert.ok(!overlapsCollider(x, z, supportHeightAt(x, z, world), OCEAN_STAR.playerRadius, world), id);
    assert.ok(Math.hypot(x - world.spawn.x, z - world.spawn.z) > DEEP_PICKUP_REACH, `${id}: within reach at spawn`);
  }
});
test("A82 each ecology band is populated and the five counts reach 60% of shallow water", () => {
  const shallow = OCEAN_STAR_SCENES["ocean-star"].buildWorld();
  const isWorm = ({ kind, variant }) => kind === "small-coral" && variant === 3;
  for (const { minZ, maxZ, id } of DEEP_ECOLOGY_BANDS) {
    const props = world.placements.filter(({ pos }) => pos.z >= minZ && pos.z < maxZ);
    assert.ok(props.some(({ kind }) => kind === "seagrass-blade") && props.some(isWorm) && props.some(({ kind }) => kind === "pebble"), id);
  }
  const countFish = (scene) => scene.ecology.smallFishShoals.reduce((sum, shoal) => sum + shoal.count, 0);
  const counts = [
    [
      "seagrass",
      world.placements.filter(({ kind }) => kind === "seagrass-blade").length,
      shallow.placements.filter(({ kind }) => kind === "seagrass-blade").length
    ],
    ["tube worms", world.placements.filter(isWorm).length, shallow.placements.filter(isWorm).length],
    [
      "rubble",
      world.placements.filter(({ kind }) => kind === "pebble").length,
      shallow.placements.filter(({ kind }) => kind === "pebble").length
    ],
    ["plankton", world.atmosphere.moteCount, shallow.atmosphere.moteCount],
    ["small fish", countFish(world), countFish(shallow)]
  ];
  for (const [kind, deepCount, shallowCount] of counts) assert.ok(deepCount >= shallowCount * 0.6, `${kind}: ${deepCount}/${shallowCount}`);
});
test("A91 reuses shallow seabed props at equal or higher density over the canyon footprint", () => {
  const shallow = OCEAN_STAR_SCENES["ocean-star"].buildWorld();
  const { minX, maxX, minZ, maxZ } = DEEP_SEABED_SCATTER_AREA;
  const inArea = ({ pos: { x, z } }) => x >= minX && x < maxX && z >= minZ && z < maxZ;
  const inTerrain = ({ pos: { x, z } }) => Math.max(Math.abs(x), Math.abs(z)) < DEEP_WATER.terrainSizeM / 2;
  const shallowProps = shallow.placements.filter(inArea);
  const deepProps = world.placements.filter(inArea);
  assert.ok(deepProps.length >= shallowProps.length, `${deepProps.length} deep / ${shallowProps.length} shallow`);
  assert.ok(world.placements.filter(inTerrain).length >= shallow.placements.filter(inTerrain).length);
  for (const kind of ["seagrass-blade", "small-coral", "seashell", "pebble", "mushroom-cluster"]) {
    assert.ok(deepProps.filter((prop) => prop.kind === kind).length >= shallowProps.filter((prop) => prop.kind === kind).length, kind);
  }
  assert.ok(deepProps.every(({ pos, anchor }) => !anchor && pos.y === deepTerrainHeightAt(pos.x, pos.z)));
  assert.ok(DEEP_PICKUP_SITES.every((site) => deepProps.every(({ pos }) => Math.hypot(pos.x - site.x, pos.z - site.z) > 0.85)));
});
test("A95 deep particle populations match the shallows and light dust follows its beam", () => {
  const shallow = OCEAN_STAR_SCENES["ocean-star"].buildWorld();
  assert.ok(world.atmosphere.moteCount >= shallow.atmosphere.moteCount);
  assert.ok(world.atmosphere.bubbleCount >= shallow.atmosphere.bubbleCount);
  const { shafts, dustMotes } = buildDeepGodRayLayout();
  assert.ok(dustMotes.length >= buildVolumetricGodRayLayout().dustMotes.length);
  for (const [i, mote] of dustMotes.entries()) {
    const shaft = shafts[mote.shaftId];
    assert.ok(i === 0 || mote.shaftId >= dustMotes[i - 1].shaftId);
    assert.ok(Math.abs(mote.y - shaft.pos[1]) < shaft.height / 2);
  }
});
test("A95 plate coral colonies are deterministic, submerged and clear of the pickup sites", () => {
  const plates = deepPlateCorals();
  assert.ok(plates.length > 0);
  assert.deepEqual(plates, deepPlateCorals());
  for (const { pos, scale } of plates) {
    assert.ok(pos.y < OCEAN_STAR.waterSurfaceY && pos.y > deepTerrainHeightAt(pos.x, pos.z));
    assert.ok(DEEP_PICKUP_SITES.every(({ x, z }) => Math.hypot(pos.x - x, pos.z - z) > scale.x + 0.85));
  }
});
test("A119 small limestone chips cluster in cover, clear of pickup sites", () => {
  const chips = world.placements.filter(({ id }) => id.startsWith("reef-chip-"));
  const cover = world.placements.filter(({ kind }) => kind.includes("coral") || kind === "seagrass-blade");
  const stones = world.placements.filter(({ kind, scale }) => kind === "pebble" && scale.x > 0.54);
  assert.ok(chips.length > 60 && chips.length <= 96);
  for (const { pos, scale } of chips) {
    const nearby = ({ pos: p }) => Math.hypot(pos.x - p.x, pos.z - p.z);
    assert.ok(scale.x < 0.48 && stones.some((p) => nearby(p) < 0.75));
    assert.ok(cover.some((p) => nearby(p) < 1.7));
    assert.ok(DEEP_PICKUP_SITES.every((p) => Math.hypot(pos.x - p.x, pos.z - p.z) > 1));
  }
  for (const { minZ, maxZ } of DEEP_ECOLOGY_BANDS) {
    assert.ok(chips.some(({ pos }) => pos.z >= minZ && pos.z < maxZ));
  }
});
