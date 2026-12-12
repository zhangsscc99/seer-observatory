// src/game/quality.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

// src/game/ocean-star-names.ts
var SHALLOW_WATER_TITLE = "\u6D77\u6D0B\u661F\u6D45\u6C34\u533A";

// src/game/ocean-star.ts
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
var TERRAIN_CACHE_SIZE = 2048;
var terrainCache = new Float64Array(TERRAIN_CACHE_SIZE * 3);
var terrainQuery = new Float64Array(2);
var terrainQueryBits = new Uint32Array(terrainQuery.buffer);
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
var CLEARANCE_FOOTPRINT = Array.from({ length: 8 }, (_, i) => {
  const angle = i / 8 * Math.PI * 2;
  return [Math.cos(angle), Math.sin(angle)];
});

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
var DEFAULT_QUALITY_TIER = "medium";

// src/game/quality.test.ts
test("A51 preserves the main high preset and starts new players on medium", () => {
  assert.equal(DEFAULT_QUALITY_TIER, "medium");
  assert.deepEqual(QUALITY_PRESETS.high, OCEAN_STAR_HIGH_BASELINE);
  assert.deepEqual(OCEAN_STAR_HIGH_BASELINE, {
    renderScale: 1,
    adaptiveEffects: false,
    dprCap: 2,
    ssaoScale: 1,
    reflectionSize: [768, 432],
    shadow: { mapSize: 4096, halfExtent: 115, radius: 4.5, followsPlayer: false, cascaded: false },
    bloomStrength: 0.09,
    dof: { taps: 8, strength: 1, maxRadius: 2.4 },
    outline: true,
    aa: "smaa",
    streamRadii: [{ request: 40, unload: 48 }, { request: 80, unload: 92 }, { request: 160, unload: 184 }],
    lodScale: 1,
    density: { particles: 1, fish: 1, bubbles: 1 },
    shaderLevel: 2,
    godRayCount: 32
  });
});
test("A50 presets change each render, streaming, LOD and density budget", () => {
  const tiers = Object.values(QUALITY_PRESETS);
  const values = tiers.map((p) => ({
    renderScale: p.renderScale,
    dprCap: p.dprCap,
    ssaoScale: p.ssaoScale,
    reflectionSize: JSON.stringify(p.reflectionSize),
    shadowSize: p.shadow.mapSize,
    shadowRange: p.shadow.halfExtent,
    shadowRadius: p.shadow.radius,
    bloomStrength: p.bloomStrength,
    dofTaps: p.dof.taps,
    dofStrength: p.dof.strength,
    dofRadius: p.dof.maxRadius,
    aa: p.aa,
    lodScale: p.lodScale,
    ...p.density,
    shaderLevel: p.shaderLevel,
    godRayCount: p.godRayCount,
    ...Object.fromEntries(p.streamRadii.flatMap(({ request, unload }, i) => [[`request radius ${i}`, request], [`unload radius ${i}`, unload]]))
  }));
  for (const field of Object.keys(values[0])) {
    assert.equal(new Set(values.map((value) => value[field])).size, 3, field);
  }
  assert.deepEqual(tiers.map((p) => p.outline), [false, true, true]);
  assert.deepEqual(tiers.map((p) => p.shadow.followsPlayer), [true, true, false]);
  assert.deepEqual(tiers.map((p) => p.shadow.cascaded), [false, true, false]);
  assert.deepEqual(tiers.map((p) => p.adaptiveEffects), [false, true, false]);
});
