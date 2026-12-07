import * as THREE from "three";
import type { LanternsResult } from "./lanterns";

export type AmbientFxMode = "on" | "low" | "off";
export type AmbientLayerName = "vapour" | "lantern";

export interface AmbientParticlesOptions {
  readonly lanterns: LanternsResult;
  readonly initialMode?: AmbientFxMode;
}

export interface AmbientParticlesSnapshot {
  readonly mode: AmbientFxMode;
  readonly drawCalls: number;
  readonly vapourCount: number;
  readonly vapourMaxCount: number;
  readonly lanternMoteCount: number;
  readonly lanternMoteMaxCount: number;
  readonly motesPerLantern: number;
  readonly layersVisible: {
    readonly vapour: boolean;
    readonly lantern: boolean;
  };
}

export interface AmbientParticlesHandle {
  readonly group: THREE.Group;
  readonly getMode: () => AmbientFxMode;
  readonly setMode: (mode: AmbientFxMode) => void;
  readonly setLayerVisible: (layer: AmbientLayerName, visible: boolean) => void;
  readonly getSnapshot: () => AmbientParticlesSnapshot;
  readonly update: (
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    viewportWidth: number,
    viewportHeight: number,
    pixelRatio: number
  ) => void;
  readonly dispose: () => void;
}

export function parseAmbientFxModeFromSearch(search: string): AmbientFxMode {
  try {
    const params = new URLSearchParams(search);
    const raw = (params.get("fx") ?? "").trim().toLowerCase();
    if (raw === "off" || raw === "0" || raw === "false") return "off";
    if (raw === "low") return "low";
    return "on";
  } catch {
    return "on";
  }
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

// ============================================================================
// Constants (Visible-First Ambient Particle Spec — TASK-AMBIENT-V2.md)
// ============================================================================
const VAPOUR_COUNT_ON = 64; // in [40, 80]
const VAPOUR_COUNT_LOW = Math.round(VAPOUR_COUNT_ON * 0.5); // 50% under ?fx=low

const MOTES_PER_LANTERN = 5; // in [3, 6] per lantern (preserved under ?fx=low)

// ============================================================================
// 1. Ambient Rain Water Vapour Shaders (0..1.2m Ground/Eaves/Puddles, 100% GPU)
//    0.25..0.60m billboards, alpha 0.15..0.30, screen diameter >= 6 px
// ============================================================================
const AMBIENT_VAPOUR_VERT = /* glsl */ `
  attribute vec4 aAnchor; // x: baseX, y: baseY (0.04..0.18), z: baseZ, w: phase
  attribute vec4 aParams; // x: sizeM (0.28..0.58), y: riseSpeed (0.14..0.28), z: baseAlpha (0.18..0.28), w: seed

  uniform float uTime;
  uniform vec3 uCamPos;
  uniform vec2 uResolution;
  uniform float uPixelRatio;

  varying vec2 vUv;
  varying float vAlpha;
  varying float vSeed;
  varying float vCycle;

  void main() {
    vUv = uv;
    float phase = aAnchor.w;
    float sizeM = aParams.x;
    float riseSpeed = aParams.y;
    float baseAlpha = aParams.z;
    vSeed = aParams.w;

    // Wrap vapour patches along street Z around the camera so wet flagstones & eaves stay misty everywhere
    float spanZ = 22.0;
    float centerZ = uCamPos.z - 6.5;
    float relZ = mod(aAnchor.z - centerZ + spanZ * 0.5, spanZ) - spanZ * 0.5;
    float wx = aAnchor.x + sin(uTime * 0.45 + vSeed * 21.0) * 0.18;
    float wz = centerZ + relZ + cos(uTime * 0.38 + vSeed * 17.0) * 0.14;

    // Slow continuous rise from 0.05m -> 1.15m with fade-out as it ascends
    float cycle = fract(phase + uTime * riseSpeed);
    vCycle = cycle;
    float wy = aAnchor.y + cycle * 1.08;

    vec3 worldCenter = vec3(wx, wy, wz);

    // Keep outdoor rain vapour out of roofed shop interiors (same indoorMask as rain.ts)
    float inRightShops = step(5.60, worldCenter.x) * step(-0.45, worldCenter.z) * step(worldCenter.z, 12.35) * step(worldCenter.y, 3.85);
    float inLeftShop = step(worldCenter.x, -6.40) * step(2.25, worldCenter.z) * step(worldCenter.z, 8.35) * step(worldCenter.y, 4.75);
    float indoorMask = 1.0 - max(inRightShops, inLeftShop);

    vec4 clipCenter = projectionMatrix * viewMatrix * vec4(worldCenter, 1.0);
    if (clipCenter.w <= 0.3 || indoorMask < 0.5) {
      vAlpha = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    // Billboard grows gently as vapour rises; ensure minimum >= 7.5px on screen (>= 6px spec)
    float curDiamM = sizeM * (0.85 + 0.35 * cycle);
    float projPx = curDiamM * (projectionMatrix[1][1] * 0.5 * uResolution.y) / clipCenter.w;
    float screenPx = max(projPx, 7.5 * uPixelRatio);

    float riseFade = smoothstep(0.0, 0.18, cycle) * (1.0 - smoothstep(0.42, 1.0, cycle));
    float dist = distance(uCamPos, worldCenter);
    float distFade = smoothstep(1.2, 2.4, dist) * (1.0 - smoothstep(14.5, 20.5, dist));

    vAlpha = riseFade * distFade * baseAlpha * indoorMask;

    vec2 clipOffset = position.xy * (2.0 * screenPx / max(uResolution, vec2(1.0))) * clipCenter.w;
    gl_Position = clipCenter + vec4(clipOffset, 0.0, 0.0);
  }
`;

const AMBIENT_VAPOUR_FRAG = /* glsl */ `
  uniform float uTime;

  varying vec2 vUv;
  varying float vAlpha;
  varying float vSeed;
  varying float vCycle;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    if (vAlpha <= 0.004) discard;
    vec2 p = vUv * 2.0 - 1.0;
    // Slightly wide organic mist wisp shape
    vec2 ep = vec2(p.x * 0.92, p.y * 1.15);
    float r = length(ep);
    if (r >= 1.0) discard;

    float n1 = vnoise(vUv * 3.4 + vec2(vSeed * 13.1 + uTime * 0.22, vSeed * 9.7 - uTime * 0.28));
    float n2 = vnoise(vUv * 6.8 - vec2(uTime * 0.30, vCycle * 2.5));
    float wisp = pow(max(0.0, 1.0 - r), 1.35) * (0.62 + 0.38 * (n1 * 0.65 + n2 * 0.35));
    float alpha = clamp(wisp * vAlpha, 0.0, 0.30);
    if (alpha <= 0.004) discard;

    // Linear-space mist color so HDR post-process linearToSRGB matches original subtle wet-street vapour
    vec3 mistCol = vec3(0.18, 0.21, 0.24);
    gl_FragColor = vec4(mistCol, alpha);
  }
`;

// ============================================================================
// 2. Ambient Lantern Warm Motes Shaders (5 motes/lantern within 1.5m, 100% GPU)
//    Warm amber color so blended screen pixels read R/B >= 1.6
// ============================================================================
const LANTERN_MOTE_VERT = /* glsl */ `
  attribute vec3 aLanternPos;
  attribute vec4 aOrbit; // x: radiusM (0.34..1.25), y: yOffsetM (-0.34..0.34), z: angSpeed, w: phase

  uniform float uTime;
  uniform vec2 uResolution;
  uniform float uPixelRatio;

  varying vec2 vUv;
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    vUv = uv;
    float rad = aOrbit.x;
    float yOff = aOrbit.y;
    float angSpeed = aOrbit.z;
    float phase = aOrbit.w;

    float ang = phase * 6.2831853 + uTime * angSpeed;
    float bob = sin(uTime * 1.35 + phase * 17.0) * 0.08;
    vec3 worldCenter = aLanternPos + vec3(
      cos(ang) * rad,
      yOff + bob,
      sin(ang) * rad
    );

    vec4 clipCenter = projectionMatrix * viewMatrix * vec4(worldCenter, 1.0);
    if (clipCenter.w <= 0.2) {
      vAlpha = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float dist = distance(cameraPosition, worldCenter);
    float distFade = smoothstep(0.6, 1.4, dist) * (1.0 - smoothstep(28.0, 44.0, dist));
    float flicker = 0.84 + 0.16 * sin(uTime * 4.2 + phase * 29.0);
    vAlpha = distFade * flicker;
    vWarmth = 0.5 + 0.5 * sin(phase * 13.7);

    // Crisp visible warm speck around each lantern (4.2..6.8 px)
    float projPx = 0.052 * (projectionMatrix[1][1] * 0.5 * uResolution.y) / clipCenter.w;
    float screenPx = clamp(projPx, 4.4 * uPixelRatio, 6.8 * uPixelRatio);

    vec2 clipOffset = position.xy * (2.0 * screenPx / max(uResolution, vec2(1.0))) * clipCenter.w;
    gl_Position = clipCenter + vec4(clipOffset, 0.0, 0.0);
  }
`;

const LANTERN_MOTE_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying float vAlpha;
  varying float vWarmth;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r >= 1.0) discard;

    float core = smoothstep(1.0, 0.18, r);
    float alpha = core * vAlpha * 0.94;
    if (alpha <= 0.01) discard;

    // Saturated warm lantern amber-gold (R >> B, ensuring blended R/B >= 1.6 on screen)
    vec3 col = mix(vec3(1.00, 0.50, 0.09), vec3(1.00, 0.64, 0.14), vWarmth);
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Visible-First Persistent Ambient Particle System (2 draw calls total, 100% GPU-instanced):
 * 1. AmbientWaterVapour: 64 low-lying wet-street/eave/puddle wisps (0.28..0.58m, alpha 0.15..0.30, >= 6 px)
 * 2. AmbientLanternMotes: 5 warm orbiting motes per lantern within 1.5m (R/B >= 1.6)
 *
 * Supports `?fx=on` (default), `?fx=low` (vapour 50%, lantern 100%), and `?fx=off` (all off).
 */
export function createAmbientParticles(options: AmbientParticlesOptions): AmbientParticlesHandle {
  const { lanterns } = options;
  let currentMode: AmbientFxMode = options.initialMode ?? "on";

  const group = new THREE.Group();
  group.name = "AmbientParticles";
  const disposables: Array<{ dispose: () => void }> = [];
  // Preserve the existing vapour and lantern layouts by starting at their original RNG state.
  const rand = seededRand(179262280);

  const layerOverrides = { vapour: true, lantern: true };

  // =========================================================================
  // 1. Ambient Water Vapour (1 DC, 64 instances, 100% GPU)
  // =========================================================================
  const vapourBaseQuad = new THREE.PlaneGeometry(1, 1);
  const vapourGeo = new THREE.InstancedBufferGeometry();
  vapourGeo.index = vapourBaseQuad.index;
  vapourGeo.attributes.position = vapourBaseQuad.attributes.position;
  vapourGeo.attributes.uv = vapourBaseQuad.attributes.uv;
  vapourGeo.instanceCount = VAPOUR_COUNT_ON;

  const vapourAnchor = new Float32Array(VAPOUR_COUNT_ON * 4);
  const vapourParams = new Float32Array(VAPOUR_COUNT_ON * 4);

  // Curated street zones: foreground puddles, flagstone seams, left/right eaves
  const vapourZones: Array<[number, number, number]> = [
    [0.95, 4.35, 1.4], // hero puddle 1
    [-1.95, 2.35, 1.2], // puddle 2
    [-0.6, -1.75, 1.5], // mid puddle 3
    [1.8, -4.85, 1.3], // mid-right puddle 4
    [-0.15, -8.65, 1.5], // gate puddle 5
    [3.85, 2.4, 0.7], // right eave foreground
    [3.85, -2.5, 0.7], // right eave mid
    [-3.7, 1.2, 0.7], // left wall/eave
    [0.0, 5.2, 2.2], // foreground flagstone seams
    [0.0, 0.5, 2.4], // mid flagstone seams
  ];

  for (let i = 0; i < VAPOUR_COUNT_ON; i++) {
    const zSpec = vapourZones[i % vapourZones.length];
    const bx = THREE.MathUtils.clamp(zSpec[0] + (rand() - 0.5) * zSpec[2] * 2.0, -4.6, 4.6);
    const by = 0.05 + rand() * 0.14;
    const bz = zSpec[1] + (rand() - 0.5) * 4.2;

    vapourAnchor[i * 4] = bx;
    vapourAnchor[i * 4 + 1] = by;
    vapourAnchor[i * 4 + 2] = bz;
    vapourAnchor[i * 4 + 3] = rand(); // phase

    vapourParams[i * 4] = 0.30 + rand() * 0.28; // sizeM: 0.30..0.58m (in [0.25, 0.60])
    vapourParams[i * 4 + 1] = 0.14 + rand() * 0.12; // riseSpeed
    vapourParams[i * 4 + 2] = 0.20 + rand() * 0.09; // baseAlpha: 0.20..0.29 (in [0.15, 0.30])
    vapourParams[i * 4 + 3] = rand(); // noise seed
  }

  vapourGeo.setAttribute("aAnchor", new THREE.InstancedBufferAttribute(vapourAnchor, 4));
  vapourGeo.setAttribute("aParams", new THREE.InstancedBufferAttribute(vapourParams, 4));
  vapourGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 120);

  const vapourMat = new THREE.ShaderMaterial({
    vertexShader: AMBIENT_VAPOUR_VERT,
    fragmentShader: AMBIENT_VAPOUR_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3(0.2, 1.7, 9.0) },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uPixelRatio: { value: 1.0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const vapourMesh = new THREE.Mesh(vapourGeo, vapourMat);
  vapourMesh.name = "AmbientWaterVapour";
  vapourMesh.frustumCulled = false;
  vapourMesh.renderOrder = 6;
  group.add(vapourMesh);
  disposables.push(vapourBaseQuad, vapourGeo, vapourMat);

  // =========================================================================
  // 2. Ambient Lantern Warm Motes (1 DC, 5 motes per lantern, 100% GPU)
  // =========================================================================
  const lanternAnchors = lanterns.getLanternPositions();
  const lanternMoteMaxCount = lanternAnchors.length * MOTES_PER_LANTERN;

  const moteBaseQuad = new THREE.PlaneGeometry(1, 1);
  const moteGeo = new THREE.InstancedBufferGeometry();
  moteGeo.index = moteBaseQuad.index;
  moteGeo.attributes.position = moteBaseQuad.attributes.position;
  moteGeo.attributes.uv = moteBaseQuad.attributes.uv;
  moteGeo.instanceCount = lanternMoteMaxCount;

  const moteLanternPos = new Float32Array(lanternMoteMaxCount * 3);
  const moteOrbit = new Float32Array(lanternMoteMaxCount * 4);

  let mIdx = 0;
  for (let l = 0; l < lanternAnchors.length; l++) {
    const anchor = lanternAnchors[l];
    for (let k = 0; k < MOTES_PER_LANTERN; k++) {
      moteLanternPos[mIdx * 3] = anchor.x;
      moteLanternPos[mIdx * 3 + 1] = anchor.y;
      moteLanternPos[mIdx * 3 + 2] = anchor.z;

      // 3 inner motes (0.34..0.54m) stay right inside a 60x60 ROI around visible lanterns;
      // 2 outer motes (0.64..1.25m) extend gently within the 1.5m halo
      const isInner = k < 3;
      const orbitR = isInner ? 0.35 + (k / 3) * 0.18 + rand() * 0.04 : 0.64 + rand() * 0.58;
      const yOff = isInner ? (k - 1) * 0.16 + (rand() - 0.5) * 0.08 : (rand() - 0.5) * 0.68;
      const angSpeed = (k % 2 === 0 ? 1 : -1) * (0.42 + rand() * 0.45);
      const phase = (k / MOTES_PER_LANTERN) + rand() * 0.12;

      moteOrbit[mIdx * 4] = orbitR;
      moteOrbit[mIdx * 4 + 1] = yOff;
      moteOrbit[mIdx * 4 + 2] = angSpeed;
      moteOrbit[mIdx * 4 + 3] = phase;
      mIdx++;
    }
  }

  moteGeo.setAttribute("aLanternPos", new THREE.InstancedBufferAttribute(moteLanternPos, 3));
  moteGeo.setAttribute("aOrbit", new THREE.InstancedBufferAttribute(moteOrbit, 4));
  moteGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, -15), 90);

  const moteMat = new THREE.ShaderMaterial({
    vertexShader: LANTERN_MOTE_VERT,
    fragmentShader: LANTERN_MOTE_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uPixelRatio: { value: 1.0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const moteMesh = new THREE.Mesh(moteGeo, moteMat);
  moteMesh.name = "AmbientLanternMotes";
  moteMesh.frustumCulled = false;
  moteMesh.renderOrder = 7;
  group.add(moteMesh);
  disposables.push(moteBaseQuad, moteGeo, moteMat);

  const applyModeAndVisibility = (): void => {
    if (currentMode === "off") {
      vapourGeo.instanceCount = 0;
      moteGeo.instanceCount = 0;
      vapourMesh.visible = false;
      moteMesh.visible = false;
      return;
    }

    const vapourTarget = currentMode === "low" ? VAPOUR_COUNT_LOW : VAPOUR_COUNT_ON;
    const moteTarget = lanternMoteMaxCount; // preserved under ?fx=low

    vapourGeo.instanceCount = layerOverrides.vapour ? vapourTarget : 0;
    moteGeo.instanceCount = layerOverrides.lantern ? moteTarget : 0;

    vapourMesh.visible = layerOverrides.vapour && vapourGeo.instanceCount > 0;
    moteMesh.visible = layerOverrides.lantern && moteGeo.instanceCount > 0;
  };

  applyModeAndVisibility();

  const setMode = (mode: AmbientFxMode): void => {
    currentMode = mode;
    applyModeAndVisibility();
  };

  const setLayerVisible = (layer: AmbientLayerName, visible: boolean): void => {
    layerOverrides[layer] = Boolean(visible);
    applyModeAndVisibility();
  };

  const getSnapshot = (): AmbientParticlesSnapshot => {
    const dc = Number(vapourMesh.visible) + Number(moteMesh.visible);
    return {
      mode: currentMode,
      drawCalls: dc,
      vapourCount: vapourMesh.visible ? vapourGeo.instanceCount : 0,
      vapourMaxCount: VAPOUR_COUNT_ON,
      lanternMoteCount: moteMesh.visible ? moteGeo.instanceCount : 0,
      lanternMoteMaxCount,
      motesPerLantern: MOTES_PER_LANTERN,
      layersVisible: {
        vapour: vapourMesh.visible,
        lantern: moteMesh.visible,
      },
    };
  };

  const update = (
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    viewportWidth: number,
    viewportHeight: number,
    pixelRatio: number
  ): void => {
    if (currentMode === "off") return;

    const safePr = Math.max(1, pixelRatio || 1);
    const resW = Math.max(1, viewportWidth * safePr);
    const resH = Math.max(1, viewportHeight * safePr);

    if (vapourMesh.visible) {
      vapourMat.uniforms.uTime.value = elapsed;
      vapourMat.uniforms.uCamPos.value.copy(camera.position);
      vapourMat.uniforms.uResolution.value.set(resW, resH);
      vapourMat.uniforms.uPixelRatio.value = safePr;
    }

    if (moteMesh.visible) {
      moteMat.uniforms.uTime.value = elapsed;
      moteMat.uniforms.uResolution.value.set(resW, resH);
      moteMat.uniforms.uPixelRatio.value = safePr;
    }
  };

  const dispose = (): void => {
    for (const d of disposables) d.dispose();
  };

  return {
    group,
    getMode: () => currentMode,
    setMode,
    setLayerVisible,
    getSnapshot,
    update,
    dispose,
  };
}
