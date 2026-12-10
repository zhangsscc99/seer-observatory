// Post-processing pipeline for Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩):
// Dedicated Scene HDR + DepthTexture RT (zero WebGL2 feedback loops!)
// -> UnderwaterSSAOPass (12-sample indigo-tinted hemisphere SSAO, #09/A44)
// -> VolumetricGodRayPass (Layer 2 AdditiveBlending + depth soft fade + 6-step shadowMap occlusion, #05/A44)
// -> DepthAwareOutlinePass (clean 2-tap foreground depth+normal chromatic outline, zero lumaEdge, #11)
// -> UnrealBloomPass (selective A40 bloom)
// -> ColorGradeDofVignettePass (depth-aware 8-tap/4-tap Bokeh DOF + 8% soft vignette + A39/A40 split-toning, #11 + A38 ⑦)
// -> SMAAPass -> OutputPass (CAS + ACES + sRGB)
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { OCEAN_STAR_COLOR_SPEC } from '../game/ocean-star.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import { RenderScaleGovernor } from './render-scale.ts';
import { NEAR_SHADOW_SIZE } from './ocean-star-shadows.ts';

export type QualityTier = 'high' | 'medium' | 'low';

export interface PostProcessHooks {
  onPrepareVolumetrics?: (
    camera: THREE.PerspectiveCamera,
    depthTex: THREE.DepthTexture | null,
    width: number,
    height: number,
  ) => void;
  getFocusDistance?: (camera: THREE.PerspectiveCamera) => number;
}

export interface PostProcessStatus {
  enabled: boolean;
  tier: QualityTier;
  aces: boolean;
  bloom: boolean;
  bloomThreshold: number;
  bloomStrength: number;
  bloomRadius: number;
  outline: boolean;
  outlineTaps: number;
  ssao: boolean;
  dof: boolean;
  dofMode: 'full' | 'lite' | 'off';
  vignette: boolean;
  vignetteStrength: number;
  colorGrade: boolean;
  volumetricDepthSoft: boolean;
  volumetricShadowOcclusion: boolean;
  aa: 'smaa' | 'msaa';
  dprCap: number;
  shadowMapSize: number;
  lodScale: number;
  renderScale: number;
}

export const POST_PROCESS_DEFAULTS = {
  bloomThresholdHigh: OCEAN_STAR_COLOR_SPEC.bloom.threshold,
  bloomStrengthHigh: OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
  bloomRadiusHigh: OCEAN_STAR_COLOR_SPEC.bloom.radius,
  vignetteStrength: 0.08,
  dofMaxRadiusHigh: 2.4,
} as const;

// ── 1. Scene Render + 12-Sample Indigo-Tinted Underwater SSAO Pass (#09 + A44) ──
const FullscreenVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AoDepth = /* glsl */ `
    #include <packing>
    uniform sampler2D tDepth;
    uniform float uCameraNear;
    uniform float uCameraFar;
    float sampleViewZ(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return -perspectiveDepthToViewZ(d, uCameraNear, uCameraFar);
    }

`;

const AoKernel = /* glsl */ `
    uniform vec2 uResolution;
    uniform vec2 uProjScale;
    uniform float uAoStrength;
    uniform float uAoRadius;

    vec3 reconstructViewPos(vec2 uv, float viewZ) {
      vec2 ndc = uv * 2.0 - 1.0;
      return vec3(ndc.x * viewZ / max(uProjScale.x, 1e-4), ndc.y * viewZ / max(uProjScale.y, 1e-4), -viewZ);
    }

    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    float evaluateAO(vec2 uv, float zC) {
      // Skip water dome & very distant fogged silhouettes
      float distFade = 1.0 - smoothstep(18.0, 48.0, zC);
      if (distFade <= 0.001 || zC > uCameraFar * 0.92) {
        return 0.0;
      }

      vec3 pC = reconstructViewPos(uv, zC);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      float zR = sampleViewZ(uv + vec2(texel.x, 0.0));
      float zU = sampleViewZ(uv + vec2(0.0, texel.y));
      vec3 pR = reconstructViewPos(uv + vec2(texel.x, 0.0), zR);
      vec3 pU = reconstructViewPos(uv + vec2(0.0, texel.y), zU);
      vec3 nV = normalize(cross(pR - pC, pU - pC));

      // 12 rotated spiral Poisson samples in screen space with world-radius scaling
      float angle = ign(floor(uv * uResolution) + 0.5) * 6.2831853;
      float ca = cos(angle);
      float sa = sin(angle);
      mat2 rot = mat2(ca, -sa, sa, ca);

      float screenRadX = clamp((uAoRadius * uProjScale.x) / max(zC, 0.6), 2.5 * texel.x, 0.042);
      float screenRadY = clamp((uAoRadius * uProjScale.y) / max(zC, 0.6), 2.5 * texel.y, 0.056);
      vec2 screenRad = vec2(screenRadX, screenRadY);

      float occ = 0.0;
      const float GOLDEN = 2.3999632;
      for (int i = 0; i < 12; i++) {
        float fi = (float(i) + 0.5) / 12.0;
        float r = sqrt(fi);
        float th = float(i) * GOLDEN;
        vec2 dir = rot * vec2(cos(th), sin(th));
        vec2 suv = clamp(uv + dir * r * screenRad, vec2(0.002), vec2(0.998));
        float zS = sampleViewZ(suv);
        vec3 pS = reconstructViewPos(suv, zS);
        vec3 diff = pS - pC;
        float dLen = length(diff);
        if (dLen > 0.015 && dLen < uAoRadius * 2.2) {
          float nDot = dot(nV, diff / dLen);
          float rangeAtten = 1.0 - smoothstep(uAoRadius * 0.45, uAoRadius * 2.1, dLen);
          occ += max(0.0, nDot - 0.14) * rangeAtten;
        }
      }
      float aoFactor = clamp((occ / 12.0) * 2.55 * uAoStrength * distFade, 0.0, 0.66);
      // Keep sunlit horizontal sand warm & bright while giving caves, overhangs & rock crevices rich sculpted depth (#09/A45)
      aoFactor *= mix(0.26, 1.0, 1.0 - max(0.0, nV.y));

      return aoFactor;
    }
`;

const UnderwaterSSAOFragment = /* glsl */ `
    ${AoDepth}
    ${AoKernel}
    varying vec2 vUv;
    void main() {
      // Use one actual scene pixel per half-resolution sample, including on odd-sized buffers.
      vec2 uv = (floor(vUv * uResolution) + 0.5) / uResolution;
      float z = sampleViewZ(uv);
      gl_FragColor = vec4(evaluateAO(uv, z), z, 0.0, 1.0);
    }
`;

const SsaoResolve = /* glsl */ `
    uniform sampler2D tOcclusion;
    uniform vec2 uAoSize;

    vec3 guidedTap(vec2 pixel, float spatial, float depth, float tolerance) {
      vec2 ao = texture2D(tOcclusion, (pixel + 0.5) / uAoSize).rg;
      float guide = 1.0 - smoothstep(tolerance, tolerance * 3.0, abs(ao.y - depth));
      float weight = spatial * guide;
      return vec3(ao.x * weight, weight, ao.x * guide);
    }

    vec3 resolveAO(vec2 uv, vec3 base, float depth) {
      if (depth >= 48.0) return base;
      vec2 p = uv * uAoSize - 0.5;
      vec2 i = floor(p);
      vec2 f = fract(p);
      float tolerance = max(0.035, depth * 0.012);
      vec3 a = guidedTap(i, (1.0 - f.x) * (1.0 - f.y), depth, tolerance);
      vec3 b = guidedTap(i + vec2(1.0, 0.0), f.x * (1.0 - f.y), depth, tolerance);
      vec3 c = guidedTap(i + vec2(0.0, 1.0), (1.0 - f.x) * f.y, depth, tolerance);
      vec3 d = guidedTap(i + 1.0, f.x * f.y, depth, tolerance);
      vec3 sum = a + b + c + d;
      float ao = sum.x / max(sum.y, 1e-5);
      // Strong contact shadows and thin depth discontinuities retain the original pixel kernel.
      float peak = max(max(a.z, b.z), max(c.z, d.z));
      if (peak > 0.017 || sum.y < 0.82) ao = evaluateAO(uv, depth);
      vec3 indigo = base * vec3(0.46, 0.49, 0.56) + vec3(0.010, 0.016, 0.028);
      return mix(base, indigo, ao);
    }
`;

class SceneAndSSAOPass extends Pass {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly fsQuad: FullScreenQuad;
  readonly aoTarget = new THREE.WebGLRenderTarget(1, 1, {
    format: THREE.RGFormat,
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });
  private readonly aoMaterial: THREE.ShaderMaterial;
  readonly lastSceneInfo = { calls: 0, triangles: 0 };
  aoEnabled = true;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sceneRT: THREE.WebGLRenderTarget) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.sceneRT = sceneRT;
    this.aoMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: sceneRT.depthTexture },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uResolution: { value: new THREE.Vector2() },
        uProjScale: { value: new THREE.Vector2() },
        uAoStrength: { value: 0.56 },
        uAoRadius: { value: 0.82 },
      },
      vertexShader: FullscreenVertex,
      fragmentShader: UnderwaterSSAOFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.aoMaterial);
    this.needsSwap = false;
  }

  override render(renderer: THREE.WebGLRenderer): void {
    const prevAutoClear = renderer.autoClear;
    const prevLayerMask = this.camera.layers.mask;
    try {
      renderer.autoClear = true;
      this.camera.layers.set(0);
      this.camera.layers.enable(INSTANCE_PASS_LAYER.main);
      renderer.setRenderTarget(this.sceneRT);
      renderer.render(this.scene, this.camera);
      this.lastSceneInfo.calls = renderer.info.render.calls;
      this.lastSceneInfo.triangles = renderer.info.render.triangles;
    } finally {
      this.camera.layers.mask = prevLayerMask;
      renderer.autoClear = prevAutoClear;
    }

    if (this.aoEnabled) {
      const { uniforms } = this.aoMaterial;
      uniforms.uResolution.value.set(this.sceneRT.width, this.sceneRT.height);
      uniforms.uCameraNear.value = this.camera.near;
      uniforms.uCameraFar.value = this.camera.far;
      uniforms.uProjScale.value.set(this.camera.projectionMatrix.elements[0], this.camera.projectionMatrix.elements[5]);
      renderer.setRenderTarget(this.aoTarget);
      this.fsQuad.render(renderer);
    }

  }

  override setSize(width: number, height: number): void {
    this.aoTarget.setSize(Math.max(1, Math.ceil(width / 2)), Math.max(1, Math.ceil(height / 2)));
  }

  override dispose(): void {
    this.aoTarget.dispose();
    this.aoMaterial.dispose();
    this.fsQuad.dispose();
  }
}

// ── 2. Dedicated Volumetric God-Ray Pass (Layer 2 + DepthTexture Soft Intersection + ShadowMap Occlusion, #05) ──
class VolumetricGodRayPass extends Pass {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly hooks: PostProcessHooks;
  readonly scaledTarget: THREE.WebGLRenderTarget;
  renderScale = 1;
  private readonly clearColor = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sceneRT: THREE.WebGLRenderTarget,
    hooks: PostProcessHooks,
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.sceneRT = sceneRT;
    this.hooks = hooks;
    this.scaledTarget = new THREE.WebGLRenderTarget(1, 1, { type: sceneRT.texture.type, depthBuffer: false });
    this.needsSwap = false;
  }

  override render(renderer: THREE.WebGLRenderer): void {
    const target = this.scaledTarget;
    const depthTex = this.sceneRT.depthTexture ?? null;
    this.hooks.onPrepareVolumetrics?.(this.camera, depthTex, target.width, target.height);

    const prevAutoClear = renderer.autoClear;
    const prevBg = this.scene.background;
    const prevLayerMask = this.camera.layers.mask;
    const prevShadow = renderer.shadowMap.enabled;
    const prevClearAlpha = renderer.getClearAlpha();

    try {
      renderer.autoClear = false;
      // Do not clear background or re-render shadow maps during the volumetric additive overlay pass
      this.scene.background = null;
      renderer.shadowMap.enabled = false;
      this.camera.layers.set(2);
      renderer.setRenderTarget(target);
      renderer.getClearColor(this.clearColor);
      renderer.setClearColor(0, 0);
      renderer.clear(true, false, false);
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.setClearColor(this.clearColor, prevClearAlpha);
      this.camera.layers.mask = prevLayerMask;
      this.scene.background = prevBg;
      renderer.shadowMap.enabled = prevShadow;
      renderer.autoClear = prevAutoClear;
    }
  }

  override setSize(width: number, height: number): void {
    this.scaledTarget.setSize(
      Math.max(1, Math.floor(width * this.renderScale)),
      Math.max(1, Math.floor(height * this.renderScale)),
    );
  }

  override dispose(): void {
    this.scaledTarget.dispose();
  }
}

// ── 3. Clean 2-Tap Depth + Reconstructed View-Normal Outline Pass (#11) ──
// Eliminates 4-tap double halos & high-false-positive lumaEdge that caused dirty black fringes on coral-blue!
const ScreenSpaceOutlineShader = {
  name: 'OceanStarOutlineShader',
  uniforms: {
    tSceneColor: { value: null as THREE.Texture | null },
    tOcclusion: { value: null as THREE.Texture | null },
    uAoSize: { value: new THREE.Vector2() },
    uAoStrength: { value: 0.56 },
    uAoRadius: { value: 0.82 },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.12 },
    uCameraFar: { value: 480.0 },
    uProjScale: { value: new THREE.Vector2(1.0, 1.0) },
    uOutlineColor: { value: new THREE.Color(0x3a5678) },
    uDepthStrength: { value: 0.24 },
    uNormalStrength: { value: 0.10 },
    tVolumetrics: { value: null as THREE.Texture | null },
    uVolumetricSize: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    ${AoDepth}
    ${AoKernel}
    ${SsaoResolve}
    uniform sampler2D tSceneColor;
    uniform vec3 uOutlineColor;
    uniform float uDepthStrength;
    uniform float uNormalStrength;
    uniform sampler2D tVolumetrics;
    uniform vec2 uVolumetricSize;
    varying vec2 vUv;

    #ifdef SCALED_VOLUMETRICS
    vec4 rayTap(vec2 pixel, float spatial, float z, float tolerance) {
      vec2 uv = (clamp(pixel, vec2(0.0), uVolumetricSize - 1.0) + 0.5) / uVolumetricSize;
      float weight = spatial * (1.0 - smoothstep(tolerance, tolerance * 3.0, abs(sampleViewZ(uv) - z)));
      return vec4(texture2D(tVolumetrics, uv).rgb * weight, weight);
    }

    vec3 resolveRays(float z) {
      vec2 p = vUv * uVolumetricSize - 0.5;
      vec2 i = floor(p);
      vec2 f = fract(p);
      float tolerance = max(0.06, z * 0.025);
      vec4 sum = rayTap(i, (1.0 - f.x) * (1.0 - f.y), z, tolerance)
               + rayTap(i + vec2(1.0, 0.0), f.x * (1.0 - f.y), z, tolerance)
               + rayTap(i + vec2(0.0, 1.0), (1.0 - f.x) * f.y, z, tolerance)
               + rayTap(i + 1.0, f.x * f.y, z, tolerance);
      return sum.rgb / max(sum.a, 1e-5);
    }
    #endif

    void main() {
      vec4 base = texture2D(tSceneColor, vUv);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));

      float zC = sampleViewZ(vUv);
      base.rgb = resolveAO(vUv, base.rgb, zC);
      #ifdef SCALED_VOLUMETRICS
      base.rgb += resolveRays(zC);
      #else
      base.rgb += texture2D(tVolumetrics, vUv).rgb;
      #endif
      // Fade gently across mid-far distance; never ink distant ridges or water surface dome
      float distFade = 1.0 - smoothstep(11.0, 34.0, zC);
      if (distFade <= 0.001) {
        gl_FragColor = base;
        return;
      }

      // Strictly 2-tap forward difference (+X, +Y) — razor-thin 1px anime contour, zero double-sided halos!
      vec2 uvR = min(vUv + vec2(texel.x, 0.0), vec2(0.999));
      vec2 uvU = min(vUv + vec2(0.0, texel.y), vec2(0.999));
      float zR = sampleViewZ(uvR);
      float zU = sampleViewZ(uvU);

      // Foreground-only depth edge: only ink the closer occluding edge (prevents thick muddy outlines around thin twigs!)
      float dzR = max(0.0, zR - zC);
      float dzU = max(0.0, zU - zC);
      float denom = max(zC * 0.14, 0.28);
      float relR = dzR / denom;
      float relU = dzU / denom;
      float maxRel = max(relR, relU);
      // Thin-branch guard: if both axes jump sharply (1-2px fine coral twigs/bubbles), soften outline to avoid dirty black clutter
      float thinTwigGuard = mix(1.0, 0.34, smoothstep(0.65, 1.85, min(relR, relU)));
      float depthEdge = smoothstep(0.55, 1.75, maxRel) * uDepthStrength * thinTwigGuard;

      // Subtle grazing-normal silhouette crease from the exact same 2 taps (zero extra texture fetches!)
      vec3 pC = reconstructViewPos(vUv, zC);
      vec3 pR = reconstructViewPos(uvR, zR);
      vec3 pU = reconstructViewPos(uvU, zU);
      vec3 nC = normalize(cross(pR - pC, pU - pC));
      float grazing = smoothstep(0.76, 0.96, 1.0 - abs(nC.z));
      float normalCrease = grazing * smoothstep(0.22, 0.72, maxRel) * uNormalStrength * thinTwigGuard;

      float edge = clamp(max(depthEdge, normalCrease) * distFade, 0.0, 0.32);

      // Chromatic Genshin-style deep ocean ink derived from surface hue (NEVER dirty black!)
      vec3 chromaInk = max(base.rgb * vec3(0.46, 0.56, 0.74), vec3(0.032, 0.064, 0.120));
      vec3 ink = mix(chromaInk, base.rgb * uOutlineColor * 1.12, 0.35);
      gl_FragColor = vec4(mix(base.rgb, ink, edge), base.a);
    }
  `,
};

class DepthAwareOutlinePass extends ShaderPass {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sceneRT: THREE.WebGLRenderTarget;

  constructor(
    camera: THREE.PerspectiveCamera,
    sceneRT: THREE.WebGLRenderTarget,
    private readonly aoTarget: THREE.WebGLRenderTarget,
    private readonly godRays: VolumetricGodRayPass,
  ) {
    super(ScreenSpaceOutlineShader);
    this.camera = camera;
    this.sceneRT = sceneRT;
    this.uniforms.tSceneColor.value = sceneRT.texture;
    this.uniforms.tDepth.value = sceneRT.depthTexture;
    this.uniforms.tOcclusion.value = aoTarget.texture;
    this.uniforms.tVolumetrics.value = godRays.scaledTarget.texture;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    const scaled = this.godRays.renderScale < 1;
    if (scaled !== Boolean(this.material.defines.SCALED_VOLUMETRICS)) {
      this.material.defines = scaled ? { SCALED_VOLUMETRICS: 1 } : {};
      this.material.needsUpdate = true;
    }
    const rays = this.godRays.scaledTarget;
    this.uniforms.uVolumetricSize.value.set(rays.width, rays.height);
    this.uniforms.uAoSize.value.set(this.aoTarget.width, this.aoTarget.height);
    this.uniforms.uCameraNear.value = this.camera.near;
    this.uniforms.uCameraFar.value = this.camera.far;
    this.uniforms.uResolution.value.set(readBuffer.width, readBuffer.height);
    this.uniforms.uProjScale.value.set(
      this.camera.projectionMatrix.elements[0],
      this.camera.projectionMatrix.elements[5],
    );
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

// ── 4. Depth-Aware 8-Tap Bokeh DOF + Soft Focus Vignette + A39/A40 Color Grading Pass (#11) ──
const OceanStarColorGradeShader = {
  name: 'OceanStarColorGradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.12 },
    uCameraFar: { value: 480.0 },
    uFocusDist: { value: 9.5 },
    uDofStrength: { value: 1.0 },
    // 0 = off, 1 = lite 4-tap (medium tier), 2 = full 8-tap Poisson disk (high tier)
    uDofMinCoc: { value: 0.025 },
    uDofMaxRadius: { value: POST_PROCESS_DEFAULTS.dofMaxRadiusHigh },
    uVignetteStrength: { value: POST_PROCESS_DEFAULTS.vignetteStrength },
    uGlobalSat: { value: 1.66 },
    uWarmHighlightTint: { value: new THREE.Vector3(1.105, 1.036, 0.888) },
    uCoolShadowTint: { value: new THREE.Vector3(0.936, 0.978, 1.064) },
    uSoftSatKnee: { value: 0.65 },
    uSoftSatCap: { value: 0.785 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uFocusDist;
    uniform float uDofStrength;
    uniform float uDofMinCoc;
    uniform float uDofMaxRadius;
    uniform float uVignetteStrength;
    uniform float uGlobalSat;
    uniform vec3 uWarmHighlightTint;
    uniform vec3 uCoolShadowTint;
    uniform float uSoftSatKnee;
    uniform float uSoftSatCap;
    varying vec2 vUv;

    float getViewZ(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return -perspectiveDepthToViewZ(d, uCameraNear, uCameraFar);
    }

    float computeCoc(float z) {
      // Generous crisp focus band around hero & midground landmarks; gentle near-field & silky far aquatic bokeh
      float farCoc = smoothstep(max(uFocusDist + 11.0, 22.0), 82.0, z) * 0.85;
      float nearCoc = (1.0 - smoothstep(1.1, max(2.6, uFocusDist * 0.36), z)) * 0.65;
      return clamp(max(farCoc, nearCoc) * uDofStrength, 0.0, 1.0);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = max(base.rgb, vec3(0.0));

      // Depth-aware bokeh. Medium skips subpixel blur within the same focus band.
      if (uDofStrength > 0.01) {
        float zC = getViewZ(vUv);
        float cocC = computeCoc(zC);
        if (cocC > uDofMinCoc) {
          vec2 texel = 1.0 / max(uResolution, vec2(1.0));
          float blurPx = cocC * uDofMaxRadius;
          vec2 offScale = texel * blurPx;

          vec3 accum = col;
          float wSum = 1.0;
          vec2 taps[8];
          taps[0] = vec2( 0.94,  0.34);
          taps[1] = vec2(-0.88,  0.47);
          taps[2] = vec2( 0.36, -0.93);
          taps[3] = vec2(-0.42, -0.90);
          taps[4] = vec2( 0.56,  0.52);
          taps[5] = vec2(-0.54,  0.48);
          taps[6] = vec2( 0.48, -0.45);
          taps[7] = vec2(-0.50, -0.42);

          for (int i = 0; i < 8; i++) {
            vec2 suv = clamp(vUv + taps[i] * offScale, vec2(0.002), vec2(0.998));
            float zS = getViewZ(suv);
            float cocS = computeCoc(zS);
            // Depth-bleed guard: prevent crisp foreground hero/coral from bleeding into blurred background or vice versa
            float depthWeight = zS >= zC - 1.2 ? 1.0 : smoothstep(0.0, 0.45, cocS);
            float w = (0.35 + 0.65 * cocS) * depthWeight;
            accum += max(texture2D(tDiffuse, suv).rgb, vec3(0.0)) * w;
            wSum += w;
          }
          col = mix(col, accum / max(wSum, 1e-4), smoothstep(0.025, 0.18, cocC));
        }
      }

      // 2) Warm-gold highlight & cool-indigo shadow split-toning (A39+A45) + natural underwater downwelling depth gradient + highlight rolloff (p99 <= 250)
      float downwellGrad = mix(0.91, 1.08, smoothstep(0.18, 0.64, vUv.y));
      col *= 1.15 * downwellGrad;
      float lumLin = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float hiWeight = smoothstep(0.20, 0.72, lumLin);
      float shWeight = 1.0 - smoothstep(0.02, 0.26, lumLin);
      vec3 splitTint = mix(vec3(1.0), uCoolShadowTint, shWeight * 0.64);
      splitTint = mix(splitTint, uWarmHighlightTint, hiWeight * 0.80);
      col *= splitTint;
      // Soft highlight knee prevents top 1% overexposure clipping while letting warm golden sunbeam cores shine
      vec3 hiExcess = max(col - vec3(1.16), vec3(0.0));
      col = min(col, vec3(1.16)) + hiExcess / (vec3(1.0) + hiExcess * 0.50);

      // 3) Soft cinematic luminance vignette (~8.5% gentle corner framing, hue-preserving on foreground sand, never harsh black!) (#11)
      if (uVignetteStrength > 0.001) {
        vec2 centered = (vUv - 0.5) * vec2(1.12, 1.0);
        float r2 = dot(centered, centered);
        float vig = smoothstep(0.22, 0.88, r2);
        vec3 vigMul = mix(vec3(1.0), vec3(1.0 - uVignetteStrength * 1.04, 1.0 - uVignetteStrength * 1.00, 1.0 - uVignetteStrength * 0.92), vig);
        col *= vigMul;
      }

      // 4) Luminance-aware global saturation + ACES-toe-compensated soft saturation shoulder (A45: vivid clean REF6 midtones, zero >0.85 neon or dark-toe spikes!)
      vec3 srgb = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
      float sLuma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
      float midtoneMask = smoothstep(0.14, 0.36, sLuma);
      float satMul = mix(1.04, uGlobalSat, midtoneMask);
      srgb = max(mix(vec3(sLuma), srgb, satMul), vec3(0.0));
      sLuma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));

      float mx = max(srgb.r, max(srgb.g, srgb.b));
      float mn = min(srgb.r, min(srgb.g, srgb.b));
      float delta = mx - mn;
      if (mx > 1e-5) {
        float sat = delta / mx;
        float localKnee = mix(0.46, uSoftSatKnee, midtoneMask);
        float localCap = mix(0.58, uSoftSatCap, midtoneMask);
        if (sat > localKnee) {
          float excess = sat - localKnee;
          float span = max(localCap - localKnee, 1e-4);
          float targetSat = localKnee + span * (excess / (excess + span));
          float denom = max(delta - targetSat * (mx - sLuma), 1e-5);
          float k = clamp((targetSat * sLuma) / denom, 0.0, 1.0);
          srgb = mix(vec3(sLuma), srgb, k);
        }
      }

      col = pow(max(srgb, vec3(0.0)), vec3(2.2));
      gl_FragColor = vec4(col, base.a);
    }
  `,
};

/** Alias preserving A38 ⑦ split-toning + vignette shader export alongside unified round5 ColorGradeDofVignettePass. */
export const ColorGradeVignetteShader = OceanStarColorGradeShader;

class ColorGradeDofVignettePass extends ShaderPass {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly hooks: PostProcessHooks;

  constructor(camera: THREE.PerspectiveCamera, sceneRT: THREE.WebGLRenderTarget, hooks: PostProcessHooks) {
    super(OceanStarColorGradeShader);
    this.camera = camera;
    this.sceneRT = sceneRT;
    this.hooks = hooks;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    this.uniforms.tDepth.value = this.sceneRT.depthTexture ?? null;
    this.uniforms.uResolution.value.set(readBuffer.width, readBuffer.height);
    this.uniforms.uCameraNear.value = this.camera.near;
    this.uniforms.uCameraFar.value = this.camera.far;
    if (this.hooks.getFocusDistance) {
      this.uniforms.uFocusDist.value = this.hooks.getFocusDistance(this.camera);
    }
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

export function detectDefaultQualityTier(): QualityTier {
  if (typeof window === 'undefined') return 'high';
  const qs = new URLSearchParams(window.location.search);
  const forced = qs.get('quality');
  if (forced === 'high' || forced === 'medium' || forced === 'low') {
    return forced;
  }
  const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const smallViewport = Math.min(window.innerWidth, window.innerHeight) <= 520;
  const desktopModeIPad = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || desktopModeIPad || (coarsePointer && smallViewport)) {
    return 'medium';
  }
  return 'high';
}

class OceanStarOutputPass extends OutputPass {
  constructor() {
    super();
    this.uniforms.uTexel = { value: new THREE.Vector2() };
    this.uniforms.uStrength = { value: 0 };
    this.material.fragmentShader = this.material.fragmentShader
      .replace('void main() {', /* glsl */ `
    uniform vec2 uTexel;
    uniform float uStrength;

    vec3 contrastAdaptiveSharpen(vec3 centerColor) {
      vec4 center = vec4(centerColor, 1.0);
      vec3 north = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
      vec3 south = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
      vec3 east = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
      vec3 west = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;
      vec3 lo = min(center.rgb, min(min(north, south), min(east, west)));
      vec3 hi = max(center.rgb, max(max(north, south), max(east, west)));
      // CAS cross filter: adapt the negative lobe to the available local contrast headroom.
      vec3 contrast = clamp(min(lo, 1.0 - hi) / max(hi, vec3(1e-4)), 0.0, 1.0);
      vec3 w = -uStrength * sqrt(contrast);
      vec3 sharp = (center.rgb + w * (north + south + east + west)) / (1.0 + 4.0 * w);
      // Preserve the native silhouettes and the original range of the local signal.
      return clamp(sharp, lo, hi);
    }
    void main() {`)
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', /* glsl */ `
        gl_FragColor = texture2D(tDiffuse, vUv);
        if (uStrength > 0.0) gl_FragColor.rgb = contrastAdaptiveSharpen(gl_FragColor.rgb);
      `);
  }
}

export class OceanStarPostPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private tier: QualityTier;
  private hooks: PostProcessHooks = {};
  private composer: EffectComposer;
  private sceneRT: THREE.WebGLRenderTarget;
  private composerRT: THREE.WebGLRenderTarget;
  private sceneSsaoPass: SceneAndSSAOPass;
  private godRayPass: VolumetricGodRayPass;
  private outlinePass: DepthAwareOutlinePass;
  private bloomPass: UnrealBloomPass;
  private colorGradePass: ColorGradeDofVignettePass;
  private smaaPass: SMAAPass;
  private outputPass: OceanStarOutputPass;
  private readonly governor = new RenderScaleGovernor();
  private renderScale = 1;
  private width = 1280;
  private height = 720;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    initialTier: QualityTier = detectDefaultQualityTier(),
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.tier = initialTier;

    const isWebGL2 = renderer.capabilities.isWebGL2;
    const rtType = isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const sceneDepthTexture = new THREE.DepthTexture(1, 1);
    sceneDepthTexture.format = THREE.DepthFormat;
    sceneDepthTexture.type = isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
    sceneDepthTexture.minFilter = THREE.NearestFilter;
    sceneDepthTexture.magFilter = THREE.NearestFilter;

    // Dedicated read-only scene color+depth target (eliminates WebGL2 depth feedback loops across SSAO/GodRay/Outline/DOF!)
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, {
      type: rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: sceneDepthTexture,
    });

    this.composerRT = new THREE.WebGLRenderTarget(1, 1, {
      type: rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });

    this.composer = new EffectComposer(renderer, this.composerRT);
    this.composer.setPixelRatio(1);
    this.sceneSsaoPass = new SceneAndSSAOPass(scene, camera, this.sceneRT);
    this.godRayPass = new VolumetricGodRayPass(scene, camera, this.sceneRT, this.hooks);
    this.outlinePass = new DepthAwareOutlinePass(camera, this.sceneRT, this.sceneSsaoPass.aoTarget, this.godRayPass);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(1, 1),
      OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
      OCEAN_STAR_COLOR_SPEC.bloom.radius,
      OCEAN_STAR_COLOR_SPEC.bloom.threshold,
    );
    this.colorGradePass = new ColorGradeDofVignettePass(camera, this.sceneRT, this.hooks);
    this.smaaPass = new SMAAPass();
    this.outputPass = new OceanStarOutputPass();

    this.composer.addPass(this.sceneSsaoPass);
    this.composer.addPass(this.godRayPass);
    this.composer.addPass(this.outlinePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.colorGradePass);
    this.composer.addPass(this.smaaPass);
    this.composer.addPass(this.outputPass);

    this.applyTier(initialTier);
  }

  setHooks(hooks: PostProcessHooks): void {
    this.hooks.onPrepareVolumetrics = hooks.onPrepareVolumetrics;
    this.hooks.getFocusDistance = hooks.getFocusDistance;
  }

  getTier(): QualityTier {
    return this.tier;
  }

  getDprCap(): number {
    return this.tier === 'low' ? 1 : 2;
  }

  getLodScale(): number {
    return this.tier === 'low' ? 0.65 : 1;
  }

  getShadowMapSize(): number {
    if (this.tier === 'low') return 0;
    return Math.min(NEAR_SHADOW_SIZE, this.renderer.capabilities.maxTextureSize);
  }

  recordFrameTime(frameMs: number): void {
    if (this.tier !== 'low' && this.governor.record(frameMs)) this.setRenderScale(this.governor.scale);
  }

  resetFrameTimes(): void {
    this.governor.resetSamples();
  }

  getPerformanceStatus() {
    const { sceneRT, sceneSsaoPass, godRayPass } = this;
    const size = ({ width, height }: THREE.WebGLRenderTarget) => ({ width, height });
    return {
      renderScale: this.renderScale,
      frameTime: this.governor.getStatus(),
      scene: size(sceneRT),
      ssao: size(sceneSsaoPass.aoTarget),
      volumetrics: size(godRayPass.scaledTarget),
      bloom: size(this.bloomPass.renderTargetBright),
      cas: this.outputPass.uniforms.uStrength.value > 0,
    };
  }

  private setRenderScale(scale: number): void {
    this.renderScale = scale;
    // At low pixel density the shafts need a denser grid to retain their silhouettes.
    // Bloom still follows every governor step at these densities.
    const rayFloor = Math.min(1, 0.95 / this.renderer.getPixelRatio());
    this.godRayPass.renderScale = Math.max(scale, rayFloor);
    this.godRayPass.setSize(this.sceneRT.width, this.sceneRT.height);
    this.outputPass.uniforms.uStrength.value = (1 - this.godRayPass.renderScale) * 0.10;
    this.resizeBloom();
  }

  applyTier(tier: QualityTier): void {
    this.tier = tier;
    const useComposer = tier !== 'low';
    this.sceneSsaoPass.aoEnabled = useComposer;
    this.godRayPass.enabled = useComposer;
    this.outlinePass.enabled = useComposer;
    this.bloomPass.enabled = useComposer;
    this.bloomPass.strength = OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh;
    this.bloomPass.threshold = OCEAN_STAR_COLOR_SPEC.bloom.threshold;
    this.bloomPass.radius = OCEAN_STAR_COLOR_SPEC.bloom.radius;
    this.colorGradePass.enabled = useComposer;
    this.colorGradePass.uniforms.uDofStrength.value = useComposer ? 1 : 0;
    this.colorGradePass.uniforms.uDofMinCoc.value = tier === 'medium' ? 0.065 : 0.025;
    this.colorGradePass.uniforms.uVignetteStrength.value = useComposer ? POST_PROCESS_DEFAULTS.vignetteStrength : 0.0;
    this.smaaPass.enabled = useComposer;
    this.outputPass.enabled = useComposer;

    this.renderScale = useComposer ? this.governor.scale : 1;
    this.setSize(this.width, this.height);
    this.resetFrameTimes();
  }

  setSize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const dpr = Math.min(window.devicePixelRatio || 1, this.getDprCap());
    if (this.renderer.getPixelRatio() !== dpr) this.renderer.setPixelRatio(dpr);
    const pw = Math.max(1, Math.floor(this.width * dpr));
    const ph = Math.max(1, Math.floor(this.height * dpr));
    if (this.renderer.domElement.width !== pw || this.renderer.domElement.height !== ph) {
      this.renderer.setSize(this.width, this.height, false);
    }
    this.composer.setSize(pw, ph);
    this.sceneRT.setSize(pw, ph);
    this.sceneSsaoPass.setSize(pw, ph);
    this.outputPass.uniforms.uTexel.value.set(1 / pw, 1 / ph);
    this.setRenderScale(this.renderScale);
  }

  private resizeBloom(): void {
    const scale = this.renderScale * (this.tier === 'medium' ? 0.85 : 1);
    const width = Math.max(2, Math.floor(this.sceneRT.width * scale));
    const height = Math.max(2, Math.floor(this.sceneRT.height * scale));
    this.bloomPass.setSize(width, height);
  }

  render(): void {
    if (this.tier === 'low') {
      const prevMask = this.camera.layers.mask;
      this.hooks.onPrepareVolumetrics?.(this.camera, null, this.width, this.height);
      this.camera.layers.enable(0);
      this.camera.layers.enable(2);
      this.camera.layers.enable(INSTANCE_PASS_LAYER.main);
      this.renderer.render(this.scene, this.camera);
      this.sceneSsaoPass.lastSceneInfo.calls = this.renderer.info.render.calls;
      this.sceneSsaoPass.lastSceneInfo.triangles = this.renderer.info.render.triangles;
      this.camera.layers.mask = prevMask;
      return;
    }
    this.composer.render();
  }

  getSceneRenderInfo(): { calls: number; triangles: number } {
    return {
      calls: this.sceneSsaoPass.lastSceneInfo.calls,
      triangles: this.sceneSsaoPass.lastSceneInfo.triangles,
    };
  }

  getStatus(): PostProcessStatus {
    const enabled = this.tier !== 'low';
    const dofMode: 'full' | 'lite' | 'off' = this.tier === 'high' ? 'full' : this.tier === 'medium' ? 'lite' : 'off';
    return {
      enabled,
      tier: this.tier,
      aces: this.renderer.toneMapping === THREE.ACESFilmicToneMapping,
      bloom: enabled && this.bloomPass.enabled,
      bloomThreshold: this.bloomPass.threshold,
      bloomStrength: this.bloomPass.strength,
      bloomRadius: this.bloomPass.radius,
      colorGrade: enabled && this.colorGradePass.enabled,
      outline: enabled && this.outlinePass.enabled,
      outlineTaps: 2,
      ssao: enabled && this.sceneSsaoPass.aoEnabled,
      dof: enabled && this.colorGradePass.enabled && dofMode !== 'off' && (this.colorGradePass.uniforms.uDofStrength.value as number) > 0.01,
      dofMode,
      vignette: enabled && (this.colorGradePass.uniforms.uVignetteStrength.value as number) > 0.001,
      vignetteStrength: enabled ? POST_PROCESS_DEFAULTS.vignetteStrength : 0,
      volumetricDepthSoft: enabled,
      volumetricShadowOcclusion: enabled && this.renderer.shadowMap.enabled,
      aa: enabled ? 'smaa' : 'msaa',
      dprCap: this.getDprCap(),
      shadowMapSize: this.getShadowMapSize(),
      lodScale: this.getLodScale(),
      renderScale: this.renderScale,
    };
  }
}
