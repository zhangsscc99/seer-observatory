import * as THREE from "three";
import { WHITEBOX_SHADOW_LAYER } from "../whitebox/flag";
import { createMountainBasin, createMountainHorizon, type MountainBounds } from "./distantMountains";
import { CLOUD_LAYER_SPEEDS, createOvercastSky } from "./sky/overcastSky";
import {
  createWeatherController,
  MID_FOG_DENSITY,
  type WeatherMode,
  type WeatherParameters,
} from "./weather";

export interface WhiteboxEnvironmentExtent {
  readonly bounds: MountainBounds;
  readonly centerX: number;
  readonly centerZ: number;
  readonly radius: number;
}

export interface FogRigOptions {
  readonly whiteboxExtent?: WhiteboxEnvironmentExtent;
  readonly dualExtent?: WhiteboxEnvironmentExtent;
  readonly deferEnvironment?: boolean;
  readonly weather?: WeatherMode;
}

type WeatherLightingSnapshot = ReturnType<ReturnType<typeof createWeatherController>["getSnapshot"]> & {
  cloudLayerCount: number;
  cloudLayerSpeeds: number[];
  cloudDensity: number;
  lightTemperatureK: number;
  hemisphereIntensity: number;
  directionalIntensity: number;
  environmentIntensity: number;
  wetSkyReflection: number;
};

export interface FogRigResult {
  initializeEnvironment: () => void;
  skyDome: THREE.Mesh;
  mountains: THREE.Group;
  dirLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  updateWeather: (elapsed: number) => Readonly<WeatherParameters>;
  recordFrameTime: (now: number) => void;
  resetFrameTiming: () => void;
  setWeatherMode: (mode: WeatherMode) => boolean;
  setPanoramaActive: (active: boolean) => void;
  getWeatherSnapshot: () => WeatherLightingSnapshot;
  updateWhitebox?: (
    focusPos: THREE.Vector3,
    camPos: THREE.Vector3,
    renderer: THREE.WebGLRenderer
  ) => void;
  isExpandedActive?: () => boolean;
  dispose: () => void;
}

let fogChunkPatched = false;

/**
 * Patches Three.js's global fog_fragment once so FogExp2 starts gently after 11.5m:
 * foreground & midground retain full rich dark-to-light contrast (zero grey wash),
 * while the distant street beyond the gatehouse melts atmospherically into cool slate rain mist.
 */
export function patchNearClearFogChunk(): void {
  if (fogChunkPatched) return;
  const target = "float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );";
  if (THREE.ShaderChunk.fog_fragment.includes(target)) {
    const heightVarying = "varying float vFogDepth;\n\tvarying float vValleyFogHeight;";
    THREE.ShaderChunk.fog_pars_vertex = THREE.ShaderChunk.fog_pars_vertex.replace("varying float vFogDepth;", heightVarying);
    THREE.ShaderChunk.fog_pars_fragment = THREE.ShaderChunk.fog_pars_fragment.replace("varying float vFogDepth;", heightVarying);
    THREE.ShaderChunk.fog_vertex = THREE.ShaderChunk.fog_vertex.replace(
      "vFogDepth = - mvPosition.z;",
      "vFogDepth = - mvPosition.z;\n\tvValleyFogHeight = cameraPosition.y + dot(mvPosition.xyz, viewMatrix[1].xyz);",
    );
    THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
      target,
      `float pbFogDepth = max( 0.0, vFogDepth - 11.5 );
		float airDepth = fogDensity * pbFogDepth;
		float streetFog = 1.0 - exp(-airDepth * airDepth);
		float wideValley = max(smoothstep(75.0, 100.0, -cameraPosition.z), smoothstep(16.0, 30.0, abs(cameraPosition.x)));
		float lowAir = 1.0 - smoothstep(3.0, 25.0, mix(cameraPosition.y, vValleyFogHeight, 0.65));
		float mistDepth = airDepth * mix(0.57, 0.77, lowAir);
		float valleyMist = lowAir * 0.22 * smoothstep(22.0, 90.0, vFogDepth);
		float valleyFog = 0.93 * (1.0 - (1.0 - valleyMist) * exp(-mistDepth * mistDepth));
		float fogFactor = mix(streetFog, valleyFog, wideValley);`
    );
    fogChunkPatched = true;
  }
}

/**
 * Generates a high-contrast cool overcast sky PMREM environment map with bright sky corridor break,
 * dark architectural side walls, and warm lantern reflection bands so puddles & wet tiles mirror realistically.
 */
function createOvercastEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const width = 256;
  const height = 128;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to acquire 2D context for overcast environment map");
  }

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, "#7f8f99");
  grad.addColorStop(0.18, "#cddae2");
  grad.addColorStop(0.36, "#e6f0f5");
  grad.addColorStop(0.47, "#adb8bf");
  grad.addColorStop(0.51, "#4c545a");
  grad.addColorStop(0.62, "#22272b");
  grad.addColorStop(1.0, "#121518");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Crisp bright overcast sky break directly along the street canyon axis for dramatic wet puddle reflections
  const skySpot = ctx.createRadialGradient(width * 0.5, height * 0.28, 4, width * 0.5, height * 0.28, width * 0.30);
  skySpot.addColorStop(0.0, "rgba(250, 254, 255, 0.88)");
  skySpot.addColorStop(0.50, "rgba(216, 229, 236, 0.32)");
  skySpot.addColorStop(1.0, "rgba(216, 229, 236, 0.0)");
  ctx.fillStyle = skySpot;
  ctx.fillRect(0, 0, width, height * 0.52);

  // Darker flanking timber-pavilion shadows along left/right horizons so puddle reflections show rich tonal contrast
  ctx.fillStyle = "rgba(18, 22, 26, 0.58)";
  ctx.fillRect(width * 0.12, height * 0.30, width * 0.24, height * 0.22);
  ctx.fillRect(width * 0.64, height * 0.26, width * 0.24, height * 0.26);

  // Warm crimson-amber lantern reflection ribbons tucked near flanking eaves horizon
  const warmBounceR = ctx.createRadialGradient(width * 0.62, height * 0.48, 2, width * 0.62, height * 0.48, 20);
  warmBounceR.addColorStop(0.0, "rgba(255, 92, 48, 0.38)");
  warmBounceR.addColorStop(1.0, "rgba(255, 92, 48, 0.0)");
  ctx.fillStyle = warmBounceR;
  ctx.fillRect(0, height * 0.34, width, height * 0.26);

  const warmBounceL = ctx.createRadialGradient(width * 0.42, height * 0.49, 2, width * 0.42, height * 0.49, 16);
  warmBounceL.addColorStop(0.0, "rgba(255, 86, 44, 0.26)");
  warmBounceL.addColorStop(1.0, "rgba(255, 86, 44, 0.0)");
  ctx.fillStyle = warmBounceL;
  ctx.fillRect(0, height * 0.36, width, height * 0.24);

  const equirect = new THREE.CanvasTexture(canvas);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;
  equirect.needsUpdate = true;

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envRT = pmremGenerator.fromEquirectangular(equirect);

  equirect.dispose();
  pmremGenerator.dispose();
  return envRT;
}

/**
 * Builds 3 layered soft organic misty mountain/treeline ridge silhouettes in the upper-left horizon
 * (smooth shaded, ultra-low-poly, veiled in cool overcast rain mist).
 *
 * Placement & framing rationale:
 * - Portrait 390x844 camera at (0.2, 1.7, 9.0) -> (0, 2.2, -14), fov 55 has narrow horizontal half-FOV (~13.5 deg):
 *   at z=-70..-110m the visible upper-left quadrant outside the central gatehouse band (|px-195|<78)
 *   lies in x ∈ [-30, -10.6]m, with open sky above the gatehouse left roof slope at y ≈ 37..67m.
 * - Each ridge uses denser horizontal sampling in this hero portrait upper-left window and continues smoothly
 *   farther west (to x=-96..-145m) for uninterrupted widescreen 844x390 framing.
 * - Right feet terminate at x ≤ -10.8m (clear of distant left street buildings' west eaves at x ≥ -10.45m
 *   and clear of the central gatehouse vertical band), while bases anchor underground at y=-2.0m.
 */
export function createDistantMountains(): { group: THREE.Group; disposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group();
  group.name = "DistantMountains";
  const disposables: Array<{ dispose: () => void }> = [];

  interface RidgeLayerSpec {
    name: string;
    xFarLeft: number;
    xFocusLeft: number;
    xMax: number;
    segOuter: number;
    segInner: number;
    segY: number;
    zCenter: number;
    baseForward: number;
    zFreq: number;
    zFoldAmp: number;
    seed: number;
    color: number;
    crestHeight: (x: number) => number;
  }

  const smoothstep = (edge0: number, edge1: number, val: number): number => {
    const t = Math.max(0, Math.min(1, (val - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };

  const gauss = (x: number, center: number, sigma: number): number => {
    const d = (x - center) / sigma;
    return Math.exp(-0.5 * d * d);
  };

  const createLayeredRidge = (spec: RidgeLayerSpec): THREE.Mesh => {
    const segX = spec.segOuter + spec.segInner;
    const { segY, xFarLeft, xFocusLeft, xMax, zCenter, baseForward, zFreq, zFoldAmp, seed } = spec;

    // Build monotonically increasing world-X sample columns (finer inside hero portrait upper-left window)
    const xs: number[] = [];
    for (let i = 0; i < spec.segOuter; i++) {
      const t = i / spec.segOuter;
      // Ease slightly denser approaching xFocusLeft so column widths transition smoothly
      const eased = 1 - Math.pow(1 - t, 1.35);
      xs.push(xFarLeft + eased * (xFocusLeft - xFarLeft));
    }
    for (let i = 0; i <= spec.segInner; i++) {
      const t = i / spec.segInner;
      xs.push(xFocusLeft + t * (xMax - xFocusLeft));
    }

    const positions: number[] = [];
    const indices: number[] = [];
    const yBase = -2.0;

    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY; // 0 = grounded base, 1 = ridge crest
      // Concentrate vertical slices in the visible upper silhouette above town rooftops
      const vY = Math.pow(v, 0.58);
      for (let ix = 0; ix <= segX; ix++) {
        const x = xs[ix];
        const crestY = spec.crestHeight(x);
        const y = yBase + vY * (crestY - yBase);
        const z = zCenter + (1 - v) * baseForward + Math.sin(x * zFreq + seed) * zFoldAmp;
        positions.push(x, y, z);
      }
    }

    const stride = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iy * stride + ix;
        const b = a + 1;
        const c = (iy + 1) * stride + ix;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: 0.98,
      metalness: 0.0,
      envMapIntensity: 0.15,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = spec.name;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    disposables.push(geo, mat);
    return mesh;
  };

  // Layer 1 (Near): misty forested ridge / wooded shoulder framing the top-left sky & sloping behind left eaves
  const ridgeNear = createLayeredRidge({
    name: "UpperLeftMountainNear",
    xFarLeft: -98,
    xFocusLeft: -23.5,
    xMax: -10.8,
    segOuter: 10,
    segInner: 22,
    segY: 5,
    zCenter: -70,
    baseForward: 6.0,
    zFreq: 0.24,
    zFoldAmp: 1.8,
    seed: 0.7,
    color: 0x58666e,
    crestHeight: (x: number): number => {
      // Gentle natural diagonal slope down toward the gatehouse left wing (no sheer drop, clear of center sky)
      const rightDrop = 1 - smoothstep(-16.2, -10.4, x) * 0.38;
      const baseSlope =
        34.0 +
        6.8 * gauss(x, -20.6, 3.6) +
        3.4 * gauss(x, -14.6, 2.1) +
        5.8 * gauss(x, -46.0, 14.0) +
        7.8 * gauss(x, -82.0, 22.0);
      const ridgeWave = Math.sin(x * 0.19 + 0.5) * 1.9 + Math.cos(x * 0.41 - 1.0) * 1.1;
      // Subtle pine-treeline crown ripples along the misty ridge crest
      const treelineRipples = Math.sin(x * 1.15 + 0.4) * 0.95 + Math.cos(x * 1.95 - 0.8) * 0.55;
      return Math.max(14.0, (baseSlope + ridgeWave + treelineRipples) * rightDrop);
    },
  });
  group.add(ridgeNear);

  // Layer 2 (Mid): paler misty mountain peak emerging behind Layer 1's saddle for ink-wash depth
  const ridgeMid = createLayeredRidge({
    name: "UpperLeftMountainMid",
    xFarLeft: -120,
    xFocusLeft: -28.0,
    xMax: -11.4,
    segOuter: 8,
    segInner: 22,
    segY: 5,
    zCenter: -88,
    baseForward: 7.0,
    zFreq: 0.19,
    zFoldAmp: 2.2,
    seed: 1.9,
    color: 0x67757d,
    crestHeight: (x: number): number => {
      const rightDrop = 1 - smoothstep(-17.8, -11.0, x) * 0.40;
      // Primary summit offset to x ≈ -18.5m so it rises cleanly behind Near's saddle
      const baseSlope =
        41.0 +
        9.4 * gauss(x, -18.4, 4.0) +
        6.5 * gauss(x, -44.0, 16.0) +
        8.5 * gauss(x, -88.0, 24.0);
      const ridgeWave = Math.sin(x * 0.15 + 2.0) * 2.2 + Math.cos(x * 0.34 + 0.5) * 1.2;
      return Math.max(18.0, (baseSlope + ridgeWave) * rightDrop);
    },
  });
  group.add(ridgeMid);

  // Layer 3 (Far): faintest high mountain range behind the entire town (z < -100.5), nearly dissolved in mist
  const ridgeFar = createLayeredRidge({
    name: "DistantMountainFar",
    xFarLeft: -148,
    xFocusLeft: -34.0,
    xMax: -13.6,
    segOuter: 8,
    segInner: 20,
    segY: 5,
    zCenter: -110,
    baseForward: 8.0,
    zFreq: 0.14,
    zFoldAmp: 2.5,
    seed: 3.1,
    color: 0x738088,
    crestHeight: (x: number): number => {
      const rightDrop = 1 - smoothstep(-21.5, -13.2, x) * 0.42;
      const baseSlope =
        49.5 +
        11.8 * gauss(x, -26.2, 5.2) +
        6.2 * gauss(x, -17.8, 3.2) +
        9.5 * gauss(x, -76.0, 28.0);
      const ridgeWave = Math.sin(x * 0.12 - 0.8) * 2.6 + Math.cos(x * 0.27 + 1.4) * 1.4;
      return Math.max(22.0, (baseSlope + ridgeWave) * rightDrop);
    },
  });
  group.add(ridgeFar);

  return { group, disposables };
}

export const SCENE_FOG_COLOR = 0x9daab2;
export const SCENE_FOG_DENSITY = MID_FOG_DENSITY;
const VALLEY_FOG_COLOR = 0x7d8c94;
const PANORAMA_FOG_COLOR = 0x5d7072;

// The default street bed is centred at (0, -46), with a 64 × 140 m footprint.
const DEFAULT_TOWN_BOUNDS: MountainBounds = { minX: -32, maxX: 32, minZ: -116, maxZ: 24 };

/**
 * Applies the cool slate-grey overcast background and exponential fog to a scene.
 */
export function applySceneFog(scene: THREE.Scene): void {
  // Match the cool slate horizon and keep the foreground clear for the first 11.5 m.
  scene.background = new THREE.Color(SCENE_FOG_COLOR);
  scene.fog = new THREE.FogExp2(SCENE_FOG_COLOR, SCENE_FOG_DENSITY);
}

export function createFogRig(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  options?: FogRigOptions
): FogRigResult {
  patchNearClearFogChunk();
  applySceneFog(scene);
  const fog = scene.fog as THREE.FogExp2;

  const wb = options?.whiteboxExtent;
  const dual = !wb ? options?.dualExtent : undefined;
  let expandedActive = Boolean(wb);
  let panoramaActive = false;
  const syncHorizonColor = (): void => {
    const regionColor = expandedActive ? VALLEY_FOG_COLOR : SCENE_FOG_COLOR;
    fog.color.setHex(panoramaActive ? PANORAMA_FOG_COLOR : regionColor);
    (scene.background as THREE.Color).copy(fog.color);
  };
  syncHorizonColor();
  const skyRadius = wb ? Math.max(520, wb.radius + 340) : 240;
  const bounds = wb?.bounds ?? DEFAULT_TOWN_BOUNDS;
  const horizon = createMountainHorizon(bounds, Boolean(wb));
  const sky = createOvercastSky(skyRadius, fog.color, horizon);
  const mountainBasin = createMountainBasin(bounds, fog.color, horizon.uniforms.uSceneFogDensity, Boolean(wb));
  const skyDome = sky.mesh;
  if (wb) {
    skyDome.position.set(wb.centerX, 0, wb.centerZ);
  }
  scene.add(skyDome);

  // Merged-world secondary sky and basin (hidden while in old town).
  const dualSky = dual ? createOvercastSky(Math.max(520, dual.radius + 340), fog.color, horizon) : null;
  const dualBasin = dual ? createMountainBasin(dual.bounds, fog.color, horizon.uniforms.uSceneFogDensity, true) : null;
  if (dual && dualSky && dualBasin) {
    dualSky.mesh.position.set(dual.centerX, 0, dual.centerZ);
    dualSky.mesh.visible = false;
    dualBasin.group.visible = false;
    scene.add(dualSky.mesh);
    scene.add(dualBasin.group);
  }

  let envRT: THREE.WebGLRenderTarget | undefined;
  const initializeEnvironment = (): void => {
    if (envRT) return;
    envRT = createOvercastEnvironment(renderer);
    scene.environment = envRT.texture;
  };
  if (!options?.deferEnvironment) initializeEnvironment();

  // Diffuse fill carries most of the daylight under the cloud ceiling.
  const hemiBase = 1.14;
  const dirBase = 0.51;
  // Daylight tints at about 6130 K and 7170 K, with matched luminance within each pair.
  const hemiMild = new THREE.Color(0xcfccc7);
  const hemiCold = new THREE.Color(0xc7ccd4);
  const dirMild = new THREE.Color(0xede9e3);
  const dirCold = new THREE.Color(0xe4e9f3);
  const vistaDaylight = new THREE.Color(0xc8dcdf);
  const hemiLight = new THREE.HemisphereLight(hemiMild, 0x2c343b, hemiBase);
  hemiLight.position.set(0, 42, 0);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(dirMild, dirBase);
  const daylightOffset = new THREE.Vector3(-14, 22.5, 24);
  dirLight.target.position.set(0, 1.5, -12);
  dirLight.position.copy(dirLight.target.position).add(daylightOffset);
  dirLight.castShadow = true;
  if (wb) dirLight.shadow.camera.layers.enable(WHITEBOX_SHADOW_LAYER);
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 4;
  dirLight.shadow.camera.far = wb ? 128 : 92;
  dirLight.shadow.camera.left = wb ? -32 : -26;
  dirLight.shadow.camera.right = wb ? 32 : 26;
  dirLight.shadow.camera.top = wb ? 32 : 36;
  dirLight.shadow.camera.bottom = wb ? -32 : -36;
  dirLight.shadow.bias = -0.0004;
  dirLight.shadow.normalBias = 0.024;
  scene.add(dirLight);
  scene.add(dirLight.target);

  const weather = createWeatherController(options?.weather ?? "mid");
  const narrowScreen = typeof matchMedia === "function"
    ? matchMedia("(pointer: coarse), (max-width: 480px)")
    : undefined;
  const mobileFrameLimitMs = 1000 / (60 * 0.95);
  let previousFrame: number | undefined;
  let frameCount = 0;
  let frameMilliseconds = 0;
  let verySlowFrames = 0;
  let reduceClouds = false;
  let highDeckWeight = 1;
  let cloudDensity = weather.parameters.cloudDensity;
  let lightTemperatureK = 6650;

  const resetFrameTiming = (): void => {
    previousFrame = undefined;
    frameCount = frameMilliseconds = verySlowFrames = 0;
  };

  const recordFrameTime = (now: number): void => {
    if (reduceClouds || !narrowScreen?.matches) return;
    const interval = now - (previousFrame ?? now);
    previousFrame = now;
    if (interval <= 0) return;
    frameCount++;
    frameMilliseconds += interval;
    verySlowFrames = interval > 80 ? verySlowFrames + 1 : 0;
    if (verySlowFrames >= 3) reduceClouds = true;
    if (frameCount === 30) {
      reduceClouds ||= frameMilliseconds / frameCount > mobileFrameLimitMs;
      frameCount = frameMilliseconds = 0;
    }
  };

  const updateWeather = (elapsed: number): Readonly<WeatherParameters> => {
    const dt = weather.update(elapsed);
    const state = weather.parameters;
    const thickness = weather.bankThickness;
    const daylight = state.lightLevel * (1 + 0.08 * (1 - 2 * thickness));
    lightTemperatureK = 6650 + (2 * thickness - 1) * 520;
    hemiLight.intensity = hemiBase * daylight * (panoramaActive ? 0.70 : 1);
    hemiLight.color.copy(hemiMild).lerp(hemiCold, thickness);
    dirLight.intensity = dirBase * daylight * (panoramaActive ? 0.82 : 1);
    dirLight.color.copy(dirMild).lerp(dirCold, thickness);
    if (panoramaActive) {
      hemiLight.color.copy(vistaDaylight);
      dirLight.color.copy(vistaDaylight);
    }
    scene.environmentIntensity = daylight * (panoramaActive ? 0.88 : 1);
    fog.density = state.fogDensity * (panoramaActive ? 0.57 : 1);
    horizon.uniforms.uSceneFogDensity.value = fog.density;

    if (reduceClouds) highDeckWeight = Math.max(0, highDeckWeight - dt);
    cloudDensity = state.cloudDensity + (thickness - 0.5) * 0.13;
    const skyLight = THREE.MathUtils.lerp(1, daylight, 0.68);
    const highDeck = THREE.MathUtils.smoothstep(highDeckWeight, 0, 1);
    sky.update(weather.windSeconds, cloudDensity, skyLight, highDeck);
    dualSky?.update(weather.windSeconds, cloudDensity, skyLight, highDeck);
    return state;
  };

  const getWeatherSnapshot = (): WeatherLightingSnapshot => ({
    ...weather.getSnapshot(),
    fogDensity: fog.density,
    cloudDensity,
    cloudLayerCount: highDeckWeight > 0 ? 3 : 2,
    cloudLayerSpeeds: CLOUD_LAYER_SPEEDS
      .slice(highDeckWeight > 0 ? 0 : 1)
      .map((speed) => speed * weather.parameters.cloudSpeed),
    lightTemperatureK,
    hemisphereIntensity: hemiLight.intensity,
    directionalIntensity: dirLight.intensity,
    environmentIntensity: scene.environmentIntensity,
    wetSkyReflection: weather.parameters.wetReflection * scene.environmentIntensity,
  });

  const mountains = mountainBasin.group;
  scene.add(mountains);

  let lastShadowCellX = Number.NaN;
  let lastShadowCellZ = Number.NaN;
  const SHADOW_STEP_M = 16.0;

  const setShadowSpan = (halfWidth: number, halfHeight: number): void => {
    const camera = dirLight.shadow.camera;
    camera.left = -halfWidth;
    camera.right = halfWidth;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
  };

  const syncBackdropVisibility = (): void => {
    skyDome.visible = mountains.visible = !panoramaActive && (!dual || !expandedActive);
    if (dualSky && dualBasin) {
      dualSky.mesh.visible = dualBasin.group.visible = !panoramaActive && expandedActive;
    }
  };

  const setPanoramaActive = (active: boolean): void => {
    if (active === panoramaActive) return;
    panoramaActive = active;
    syncHorizonColor();
    syncBackdropVisibility();
    lastShadowCellX = Number.NaN;
    lastShadowCellZ = Number.NaN;
  };

  const setExpandedState = (active: boolean, ren: THREE.WebGLRenderer): void => {
    if (!dual || !dualSky || !dualBasin || expandedActive === active) return;
    expandedActive = active;
    syncHorizonColor();
    horizon.setBounds(active ? dual.bounds : bounds, active);
    syncBackdropVisibility();
    if (active) {
      dirLight.shadow.camera.layers.enable(WHITEBOX_SHADOW_LAYER);
      dirLight.shadow.camera.far = 128;
      setShadowSpan(32, 32);
      lastShadowCellX = Number.NaN;
      lastShadowCellZ = Number.NaN;
    } else {
      dirLight.shadow.camera.layers.disable(WHITEBOX_SHADOW_LAYER);
      dirLight.shadow.camera.far = 92;
      setShadowSpan(26, 36);
      dirLight.target.position.set(0, 1.5, -12);
      dirLight.position.copy(dirLight.target.position).add(daylightOffset);
      dirLight.target.updateMatrixWorld();
      lastShadowCellX = Number.NaN;
      lastShadowCellZ = Number.NaN;
      ren.shadowMap.needsUpdate = true;
    }
  };

  const updateWhitebox = wb || dual
    ? (focusPos: THREE.Vector3, camPos: THREE.Vector3, ren: THREE.WebGLRenderer): void => {
        if (dual) {
          const wantExpanded = expandedActive
            ? !(focusPos.z >= -75 && Math.abs(focusPos.x) <= 14)
            : (focusPos.z <= -85 || Math.abs(focusPos.x) >= 18);
          setExpandedState(wantExpanded, ren);
          if (!expandedActive) return;
          dualSky?.mesh.position.set(camPos.x, 0, camPos.z);
        } else {
          // SkyDome tracks active camera XZ so the horizon never clips anywhere in 420×420m+
          skyDome.position.set(camPos.x, 0, camPos.z);
        }

        // The overlook needs shadows on the valley floor in front of the lens.
        // The usual camera-centered box also submits the old town behind it.
        const shadowX = panoramaActive ? camPos.x + 8 : focusPos.x;
        const shadowZ = panoramaActive ? camPos.z - 39 : focusPos.z;
        const shadowY = panoramaActive ? 2.0 : focusPos.y + 1.5;
        const qx = Math.round(shadowX / SHADOW_STEP_M) * SHADOW_STEP_M;
        const qz = Math.round(shadowZ / SHADOW_STEP_M) * SHADOW_STEP_M;
        if (qx !== lastShadowCellX || qz !== lastShadowCellZ) {
          lastShadowCellX = qx;
          lastShadowCellZ = qz;
          const span = panoramaActive ? 24 : 32;
          if (dirLight.shadow.camera.right !== span) setShadowSpan(span, span);
          dirLight.target.position.set(qx, shadowY, qz);
          if (panoramaActive) {
            dirLight.position.set(qx - 18, shadowY + 36.5, qz + 18);
          } else {
            dirLight.position.copy(dirLight.target.position).addScaledVector(daylightOffset, 1.43);
          }
          dirLight.target.updateMatrixWorld();
          ren.shadowMap.needsUpdate = true;
        }
      }
    : undefined;

  const dispose = (): void => {
    skyDome.removeFromParent();
    sky.dispose();
    mountainBasin.dispose();
    horizon.dispose();
    dualSky?.mesh.removeFromParent();
    dualSky?.dispose();
    dualBasin?.dispose();
    envRT?.dispose();
  };

  return {
    initializeEnvironment, skyDome, mountains, dirLight, hemiLight, updateWeather, recordFrameTime, resetFrameTiming,
    setWeatherMode: weather.setMode, setPanoramaActive, getWeatherSnapshot, updateWhitebox,
    isExpandedActive: () => expandedActive,
    dispose,
  };
}
