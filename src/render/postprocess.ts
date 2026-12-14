// Post-processing pipeline for Ocean Star shallow water (海洋星浅水区):
// Dedicated Scene HDR + DepthTexture RT (zero WebGL2 feedback loops!)
// -> UnderwaterSSAOPass (12-sample indigo-tinted hemisphere SSAO, #09/A44)
// -> VolumetricGodRayPass (Layer 2 AdditiveBlending + depth soft fade + 6-step shadowMap occlusion, #05/A44)
// -> DepthAwareOutlinePass (clean 2-tap foreground depth+normal chromatic outline, zero lumaEdge, #11)
// -> UnrealBloomPass (selective A40 bloom)
// -> ColorGradeDofVignettePass (depth-aware 8-tap/4-tap Bokeh DOF + 8% soft vignette + A39/A40 split-toning, #11 + A38 ⑦)
// -> SMAAPass (high) -> OutputPass (CAS, ACES + sRGB) -> FXAAShader (medium)
// with three selectable quality presets.
import * as THREE from 'three';
import { FIRE_SKILL_TIMING, type BattleIntro } from '../game/ocean-star-battle.ts';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { OCEAN_STAR_COLOR_SPEC } from '../game/ocean-star.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import { DEFAULT_QUALITY_TIER, OCEAN_STAR_HIGH_BASELINE, QUALITY_PRESETS, type QualityTier } from './quality.ts';
import { RenderScaleGovernor, type FrameTarget } from './render-scale.ts';
import { DEEP_WATER_LOOK, DEEP_WATER_QUALITY, DeepWaterPass, OceanStarBloomPass, deepWaterEmission, type EmissionOcclusion } from './deep-water.ts';

export interface PostProcessHooks {
  onPrepareVolumetrics?: (
    camera: THREE.PerspectiveCamera,
    depthTex: THREE.DepthTexture | null,
    width: number,
    height: number,
  ) => void;
  getFocusDistance?: (camera: THREE.PerspectiveCamera) => number;
  renderOverlay?: (renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture | null) => {
    calls: number;
    triangles: number;
  } | undefined;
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
  ssaoScale: number;
  ssaoSize: readonly [number, number] | null;
  dof: boolean;
  dofMode: 'full' | 'lite' | 'off';
  dofStrength: number;
  dofMaxRadius: number;
  vignette: boolean;
  vignetteStrength: number;
  colorGrade: boolean;
  volumetricDepthSoft: boolean;
  volumetricShadowOcclusion: boolean;
  aa: 'smaa' | 'fxaa' | 'off';
  renderScale: number;
  adaptiveScale: number;
  dprCap: number;
  shadowMapSize: number;
  lodScale: number;
}

const VIGNETTE_STRENGTH = 0.08;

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

const aoSpiral = Array.from({ length: 12 }, (_, i) => {
  const angle = Math.fround(i * Math.fround(2.3999632));
  const radius = Math.sqrt((i + 0.5) / 12);
  return `vec2(${(radius * Math.cos(angle)).toFixed(9)}, ${(radius * Math.sin(angle)).toFixed(9)})`;
}).join(', ');

const AoKernel = /* glsl */ `
    uniform vec2 uResolution;
    uniform vec2 uTexel;
    uniform vec2 uProjScale;
    uniform vec2 uInvProjScale;
    uniform float uAoStrength;
    uniform float uAoRadius;
    const vec2 spiral[12] = vec2[12](${aoSpiral});

    vec3 reconstructViewPos(vec2 uv, float viewZ) {
      vec2 ndc = uv * 2.0 - 1.0;
      return vec3(ndc * viewZ * uInvProjScale, -viewZ);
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
      float zR = sampleViewZ(uv + vec2(uTexel.x, 0.0));
      float zU = sampleViewZ(uv + vec2(0.0, uTexel.y));
      vec3 pR = reconstructViewPos(uv + vec2(uTexel.x, 0.0), zR);
      vec3 pU = reconstructViewPos(uv + vec2(0.0, uTexel.y), zU);
      vec3 nV = normalize(cross(pR - pC, pU - pC));

      // 12 rotated spiral Poisson samples in screen space with world-radius scaling
      float angle = ign(floor(uv * uResolution) + 0.5) * 6.2831853;
      float ca = cos(angle);
      float sa = sin(angle);
      mat2 rot = mat2(ca, -sa, sa, ca);

      vec2 screenRad = clamp((uAoRadius * uProjScale) / max(zC, 0.6), 2.5 * uTexel, vec2(0.042, 0.056));
      float maxDist = uAoRadius * 2.2;

      float occ = 0.0;
      for (int i = 0; i < 12; i++) {
        vec2 suv = clamp(uv + (rot * spiral[i]) * screenRad, vec2(0.002), vec2(0.998));
        float zS = sampleViewZ(suv);
        if (abs(zS - zC) >= maxDist) continue;
        vec3 pS = reconstructViewPos(suv, zS);
        vec3 diff = pS - pC;
        float dLen = length(diff);
        if (dLen > 0.015 && dLen < maxDist) {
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

const SsaoCompositeFragment = /* glsl */ `
    ${AoDepth}
    ${AoKernel}
    #ifdef UPSAMPLE_AO
    ${SsaoResolve}
    #endif
    uniform sampler2D tSceneColor;
    uniform float uAoEnabled;
    uniform vec2 uBlazeExposure;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tSceneColor, vUv);
      if (uAoEnabled > 0.5) {
        float depth = sampleViewZ(vUv);
        #ifdef UPSAMPLE_AO
        base.rgb = resolveAO(vUv, base.rgb, depth);
        #else
        vec3 indigo = base.rgb * vec3(0.46, 0.49, 0.56) + vec3(0.010, 0.016, 0.028);
        base.rgb = mix(base.rgb, indigo, evaluateAO(vUv, depth));
        #endif
      }
      // Keep the plume in relief without pushing distant water through the
      // ACES toe. At full ignition retain at least 42% of the linear scene
      // light, before the separately depth-tested fire and bloom are added.
      if (uBlazeExposure.y > 0.0) {
        float behind = sampleViewZ(vUv) - uBlazeExposure.x;
        float far = smoothstep(-0.35, 2.6, behind);
        float light = smoothstep(0.8, 2.1, base.r - base.b) * (1.0 - smoothstep(0.9, 2.5, behind));
        float exposure = mix(0.41, 0.58, far) * (1.0 - light);
        base.rgb *= 1.0 - exposure * uBlazeExposure.y;
      }
      gl_FragColor = base;
    }
`;

class SceneAndSSAOPass extends Pass {
  private readonly fsQuad: FullScreenQuad;
  private readonly composite: THREE.ShaderMaterial;
  private readonly aoMaterial: THREE.ShaderMaterial;
  private readonly upsample: THREE.ShaderMaterial;
  private readonly aoTarget = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
    format: THREE.RGFormat,
  });
  readonly lastSceneInfo = { calls: 0, triangles: 0 };
  renderFire?: (renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture) => boolean;
  aoScale = 1;
  readonly blazeExposure = new THREE.Vector2();

  constructor(
    public scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly sceneRT: THREE.WebGLRenderTarget,
  ) {
    super();
    const material = {
      uniforms: {
        tSceneColor: { value: sceneRT.texture },
        tDepth: { value: sceneRT.depthTexture },
        tOcclusion: { value: this.aoTarget.texture },
        uAoSize: { value: new THREE.Vector2(1, 1) },
        uResolution: { value: new THREE.Vector2() },
        uTexel: { value: new THREE.Vector2() },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uProjScale: { value: new THREE.Vector2() },
        uInvProjScale: { value: new THREE.Vector2() },
        uAoEnabled: { value: 1 },
        uBlazeExposure: { value: this.blazeExposure },
        uAoStrength: { value: 0.56 },
        uAoRadius: { value: 0.82 },
      },
      vertexShader: FullscreenVertex,
      fragmentShader: SsaoCompositeFragment,
      depthTest: false,
      depthWrite: false,
    };
    this.composite = new THREE.ShaderMaterial(material);
    this.aoMaterial = new THREE.ShaderMaterial({ ...material, fragmentShader: UnderwaterSSAOFragment });
    this.upsample = new THREE.ShaderMaterial({ ...material, defines: { UPSAMPLE_AO: 1 } });
    this.fsQuad = new FullScreenQuad(this.composite);
    this.needsSwap = true;
  }

  override setSize(width: number, height: number): void {
    const scale = this.aoScale < 1 ? this.aoScale : 0;
    this.aoTarget.setSize(Math.max(1, Math.ceil(width * scale)), Math.max(1, Math.ceil(height * scale)));
    this.composite.uniforms.uAoSize.value.set(this.aoTarget.width, this.aoTarget.height);
  }

  getAoSize(): readonly [number, number] | null {
    if (!this.aoScale) return null;
    const target = this.aoScale < 1 ? this.aoTarget : this.sceneRT;
    return [target.width, target.height];
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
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

    const { uniforms } = this.composite;
    const { width, height } = this.sceneRT;
    uniforms.uResolution.value.set(width, height);
    uniforms.uTexel.value.set(1 / width, 1 / height);
    uniforms.uCameraNear.value = this.camera.near;
    uniforms.uCameraFar.value = this.camera.far;
    const projection = this.camera.projectionMatrix.elements;
    uniforms.uProjScale.value.set(projection[0], projection[5]);
    uniforms.uInvProjScale.value.set(1 / Math.max(projection[0], 1e-4), 1 / Math.max(projection[5], 1e-4));
    uniforms.uAoEnabled.value = Number(this.aoScale > 0);

    this.fsQuad.material = this.composite;
    if (this.aoScale > 0 && this.aoScale < 1) {
      this.fsQuad.material = this.aoMaterial;
      renderer.setRenderTarget(this.aoTarget);
      this.fsQuad.render(renderer);
      this.fsQuad.material = this.upsample;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
    if (this.renderFire && this.sceneRT.depthTexture) {
      try {
        renderer.autoClear = false;
        if (this.renderFire(renderer, this.camera, this.sceneRT.depthTexture)) {
          this.lastSceneInfo.calls += renderer.info.render.calls;
          this.lastSceneInfo.triangles += renderer.info.render.triangles;
        }
      } finally {
        this.camera.layers.mask = prevLayerMask;
        renderer.autoClear = prevAutoClear;
      }
    }
  }

  override dispose(): void {
    this.composite.dispose();
    this.aoMaterial.dispose();
    this.upsample.dispose();
    this.aoTarget.dispose();
    this.fsQuad.dispose();
  }
}

// ── 2. Depth-aware volumetric lighting ──
const VolumetricResolve = /* glsl */ `
    ${AoDepth}
    uniform sampler2D tVolumetrics;
    uniform vec2 uVolumetricSize;
    varying vec2 vUv;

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

    void main() {
      gl_FragColor = vec4(resolveRays(sampleViewZ(vUv)), 0.0);
    }
`;

class VolumetricGodRayPass extends Pass {
  private readonly scaledTarget: THREE.WebGLRenderTarget;
  private readonly resolve: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly clearColor = new THREE.Color();
  renderScale = 1;

  constructor(
    public scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly sceneRT: THREE.WebGLRenderTarget,
    private readonly hooks: PostProcessHooks,
  ) {
    super();
    this.scaledTarget = new THREE.WebGLRenderTarget(1, 1, { type: sceneRT.texture.type, depthBuffer: false });
    this.resolve = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: sceneRT.depthTexture },
        tVolumetrics: { value: this.scaledTarget.texture },
        uVolumetricSize: { value: new THREE.Vector2(1, 1) },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
      },
      vertexShader: FullscreenVertex,
      fragmentShader: VolumetricResolve,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.resolve);
    this.needsSwap = false;
  }

  override setSize(width: number, height: number): void {
    const scale = this.renderScale < 1 ? this.renderScale : 0;
    this.scaledTarget.setSize(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)));
    this.resolve.uniforms.uVolumetricSize.value.set(this.scaledTarget.width, this.scaledTarget.height);
  }

  getTarget(): THREE.WebGLRenderTarget {
    return this.renderScale < 1 ? this.scaledTarget : this.sceneRT;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const scaled = this.renderScale < 1;
    const target = scaled ? this.scaledTarget : readBuffer;
    this.hooks.onPrepareVolumetrics?.(this.camera, this.sceneRT.depthTexture, target.width, target.height);

    const prevAutoClear = renderer.autoClear;
    const prevBg = this.scene.background;
    const prevLayerMask = this.camera.layers.mask;
    const prevShadow = renderer.shadowMap.enabled;
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);

    try {
      renderer.autoClear = false;
      this.scene.background = null;
      renderer.shadowMap.enabled = false;
      this.camera.layers.set(2);
      renderer.setRenderTarget(!scaled && this.renderToScreen ? null : target);
      if (scaled) {
        renderer.setClearColor(0, 0);
        renderer.clear(true, false, false);
      }
      renderer.render(this.scene, this.camera);
      if (scaled) {
        this.resolve.uniforms.uCameraNear.value = this.camera.near;
        this.resolve.uniforms.uCameraFar.value = this.camera.far;
        renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
        this.quad.render(renderer);
      }
    } finally {
      renderer.setClearColor(this.clearColor, prevClearAlpha);
      this.camera.layers.mask = prevLayerMask;
      this.scene.background = prevBg;
      renderer.shadowMap.enabled = prevShadow;
      renderer.autoClear = prevAutoClear;
    }
  }

  override dispose(): void {
    this.scaledTarget.dispose();
    this.resolve.dispose();
    this.quad.dispose();
  }
}

// ── 3. Clean 2-Tap Depth + Reconstructed View-Normal Outline Pass (#11) ──
// Eliminates 4-tap double halos & high-false-positive lumaEdge that caused dirty black fringes on coral-blue!
const ScreenSpaceOutlineShader = {
  name: 'OceanStarOutlineShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.12 },
    uCameraFar: { value: 480.0 },
    uProjScale: { value: new THREE.Vector2(1.0, 1.0) },
    uOutlineColor: { value: new THREE.Color(0x3a5678) },
    uDepthStrength: { value: 0.24 },
    uNormalStrength: { value: 0.10 },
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
    uniform vec2 uProjScale;
    uniform vec3 uOutlineColor;
    uniform float uDepthStrength;
    uniform float uNormalStrength;
    varying vec2 vUv;

    float getViewZ(vec2 uv) {
      float fragCoordZ = texture2D(tDepth, uv).x;
      return -perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
    }

    vec3 viewPosAt(vec2 uv, float z) {
      vec2 ndc = uv * 2.0 - 1.0;
      return vec3(ndc.x * z / max(uProjScale.x, 1e-4), ndc.y * z / max(uProjScale.y, 1e-4), -z);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));

      float zC = getViewZ(vUv);
      // Fade gently across mid-far distance; never ink distant ridges or water surface dome
      float distFade = 1.0 - smoothstep(11.0, 34.0, zC);
      if (distFade <= 0.001) {
        gl_FragColor = base;
        return;
      }

      // Strictly 2-tap forward difference (+X, +Y) — razor-thin 1px anime contour, zero double-sided halos!
      vec2 uvR = min(vUv + vec2(texel.x, 0.0), vec2(0.999));
      vec2 uvU = min(vUv + vec2(0.0, texel.y), vec2(0.999));
      float zR = getViewZ(uvR);
      float zU = getViewZ(uvU);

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
      vec3 pC = viewPosAt(vUv, zC);
      vec3 pR = viewPosAt(uvR, zR);
      vec3 pU = viewPosAt(uvU, zU);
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

  constructor(camera: THREE.PerspectiveCamera, sceneRT: THREE.WebGLRenderTarget) {
    super(ScreenSpaceOutlineShader);
    this.camera = camera;
    this.sceneRT = sceneRT;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    this.uniforms.tDepth.value = this.sceneRT.depthTexture ?? null;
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
    uFireView: { value: new THREE.Vector4(0, 0, 0, 0) },
    uFireProjection: { value: new THREE.Vector3() },
    uFocusDist: { value: 9.5 },
    uDofStrength: { value: 1.0 },
    // 0 = off, 1 = lite 4-tap (medium tier), 2 = full 8-tap Poisson disk (high tier)
    uDofQuality: { value: 2.0 },
    uDofMaxRadius: { value: OCEAN_STAR_HIGH_BASELINE.dof.maxRadius },
    uVignetteStrength: { value: VIGNETTE_STRENGTH },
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
    uniform vec4 uFireView;
    uniform vec3 uFireProjection;
    uniform float uFocusDist;
    uniform float uDofStrength;
    uniform float uDofQuality;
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
      vec2 uv = vUv;
      if (uFireView.w > 0.0) {
        // Intersect the view ray with a shallow volume around the foot of the plume.
        vec3 ray = vec3((vUv * 2.0 - 1.0) * uFireProjection.xy, -1.0);
        float z = dot(ray, uFireView.xyz) / dot(ray, ray);
        vec3 delta = (ray * z - uFireView.xyz) * vec3(0.69, 1.28, 0.69);
        float weight = 1.0 - smoothstep(0.08, 1.0, dot(delta, delta));
        if (weight > 0.0 && z > 0.0) {
          weight *= smoothstep(0.0, 0.25, z) * smoothstep(-0.42, 0.08, getViewZ(vUv) - z);
          if (weight > 0.0) {
            float phase = delta.y * 12.0 - uFireProjection.z * 18.0;
            vec2 ripple = sin(vec2(delta.x * 23.0, delta.x * 15.0) + phase + sin(delta.x * 37.0 - phase * 0.62));
            float eddy = dot(delta.xy, vec2(78.0, 51.0)) - uFireProjection.z * 42.0;
            ripple += 0.44 * sin(vec2(eddy, eddy * 1.32) + ripple.yx * 2.8);
            uv += ripple * vec2(0.005, 0.002) * weight * uFireView.w / (uFireProjection.xy * max(1.0, z));
          }
        }
      }
      vec4 base = texture2D(tDiffuse, uv);
      vec3 col = max(base.rgb, vec3(0.0));

      // 1) Depth-Aware Bokeh DOF (#11 + A38 ⑦: 8-tap Poisson disk on high, 4-tap lite diamond on medium)
      if (uDofStrength > 0.01 && uDofQuality > 0.5) {
        float zC = getViewZ(vUv);
        float cocC = computeCoc(zC);
        if (cocC > 0.025) {
          vec2 texel = 1.0 / max(uResolution, vec2(1.0));
          float blurPx = cocC * uDofMaxRadius;
          vec2 offScale = texel * blurPx;

          vec3 accum = col;
          float wSum = 1.0;
          if (uDofQuality > 1.5) {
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
          } else {
            vec2 taps4[4];
            taps4[0] = vec2( 0.866,  0.500);
            taps4[1] = vec2(-0.500,  0.866);
            taps4[2] = vec2(-0.866, -0.500);
            taps4[3] = vec2( 0.500, -0.866);

            for (int i = 0; i < 4; i++) {
              vec2 suv = clamp(vUv + taps4[i] * offScale, vec2(0.002), vec2(0.998));
              float zS = getViewZ(suv);
              float cocS = computeCoc(zS);
              float depthWeight = zS >= zC - 1.2 ? 1.0 : smoothstep(0.0, 0.45, cocS);
              float w = (0.35 + 0.65 * cocS) * depthWeight;
              accum += max(texture2D(tDiffuse, suv).rgb, vec3(0.0)) * w;
              wSum += w;
            }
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

type BattleLens = Pick<BattleIntro, 'distortion' | 'vignette' | 'flash' | 'shockRadius'>;

class OceanStarOutputPass extends OutputPass {
  constructor() {
    super();
    this.uniforms.uTexel = { value: new THREE.Vector2() };
    this.uniforms.uStrength = { value: 0 };
    this.uniforms.uDeepWaterGrade = { value: false };
    this.uniforms.uBattleLens = { value: new THREE.Vector4(1, 0, 0, 0) };
    this.uniforms.uBattleHeat = { value: 0 };
    this.uniforms.uBattleCenter = { value: new THREE.Vector2(0.5, 0.5) };
    this.material.fragmentShader = this.material.fragmentShader
      .replace('void main() {', /* glsl */ `
    uniform vec2 uTexel;
    uniform float uStrength;
    uniform bool uDeepWaterGrade;
    uniform vec4 uBattleLens;
    uniform vec2 uBattleCenter;
    uniform float uBattleHeat;

    // A109: scale HSV S in display space, after both the ACES toe and deep-water grade.
    vec3 gradeSaturation(vec3 rgb) {
      float peak = max(rgb.r, max(rgb.g, rgb.b));
      float sat = (peak - min(rgb.r, min(rgb.g, rgb.b))) / max(peak, 1e-5);
      float gain = mix(${OCEAN_STAR_COLOR_SPEC.outputSaturationGain}, 1.0, smoothstep(0.74, 0.84, sat));
      float y = dot(rgb, vec3(0.299, 0.587, 0.114));
      // Moving along rgb - y preserves hue and luma. Solve S' = gain * S,
      // limiting the entire vector together when the brightest channel reaches white.
      float scale = gain * y / max(y - (gain - 1.0) * (peak - y), 1e-5);
      float headroom = (1.0 - y) / max(peak - y, 1e-5);
      return vec3(y) + (rgb - y) * min(scale, headroom);
    }

    vec3 contrastAdaptiveSharpen(vec3 centerColor, vec2 uv) {
      vec4 center = vec4(centerColor, 1.0);
      vec3 north = texture2D(tDiffuse, uv + vec2(0.0, uTexel.y)).rgb;
      vec3 south = texture2D(tDiffuse, uv - vec2(0.0, uTexel.y)).rgb;
      vec3 east = texture2D(tDiffuse, uv + vec2(uTexel.x, 0.0)).rgb;
      vec3 west = texture2D(tDiffuse, uv - vec2(uTexel.x, 0.0)).rgb;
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
        vec2 centered = vUv - 0.5;
        float radiusSquared = dot(centered, centered) * 2.0;
        vec2 uv = 0.5 + centered * (1.0 + (uBattleLens.x - 1.0) * radiusSquared) / uBattleLens.x;
        gl_FragColor = texture2D(tDiffuse, uv);
        if (uStrength > 0.0) gl_FragColor.rgb = contrastAdaptiveSharpen(gl_FragColor.rgb, uv);
      `)
      .replace('// color space', /* glsl */ `
        gl_FragColor.rgb *= 1.0 - uBattleLens.y * smoothstep(0.14, 0.89, radiusSquared);
        if (uBattleLens.z > 0.0) {
          vec2 glarePosition = (vUv - uBattleCenter) * vec2(uTexel.y / uTexel.x, 1.0);
          float glareDistance = length(glarePosition);
          float ring = 1.0 - smoothstep(0.009, 0.046, abs(glareDistance - uBattleLens.w));
          float core = exp(-10.0 * glareDistance * glareDistance);
          float light = uBattleLens.z * (0.16 + 0.51 * core + 0.30 * ring);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), light);
        }
      `)
      .replace('gl_FragColor = sRGBTransferOETF( gl_FragColor );', /* glsl */ `
        gl_FragColor = sRGBTransferOETF(gl_FragColor);
        if (uBattleHeat > 0.0) {
          float edge = max(abs(centered.x) * 1.92, abs(centered.y) * 1.85);
          float warmth = uBattleHeat * smoothstep(0.51, 1.0, edge);
          vec3 red = min(vec3(1.0), gl_FragColor.rgb * vec3(1.05, 0.57, 0.37) + vec3(0.085, 0.013, 0.002));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, red, warmth);
        }
        if (uDeepWaterGrade) {
          // A121 dreamy split-tone grade: velvety twilight indigo-violet depth in shadows,
          // crisp aqua-pearl clarity in midtones, zero 43% grey wash.
          float luma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          float shadowMask = 1.0 - smoothstep(0.10, 0.48, luma);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(luma), 0.15 * shadowMask);
          // Velvety sapphire-amethyst undertone in shadows + gentle contrast poise
          gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.95, 0.89, 1.12), shadowMask * 0.56);
          gl_FragColor.rgb *= mix(0.83, 1.0, smoothstep(0.0, 0.26, vUv.y));
        }
        gl_FragColor.rgb = gradeSaturation(gl_FragColor.rgb);
      `);
  }
}

export class OceanStarPostPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;

  private tier: QualityTier;
  private hooks: PostProcessHooks = {};
  private composer: EffectComposer;
  private sceneRT: THREE.WebGLRenderTarget;
  private composerRT: THREE.WebGLRenderTarget;
  private sceneSsaoPass: SceneAndSSAOPass;
  private deepWaterPass: DeepWaterPass;
  private emissionSource?: EmissionOcclusion;
  private godRayPass: VolumetricGodRayPass;
  private outlinePass: DepthAwareOutlinePass;
  private bloomPass: OceanStarBloomPass;
  private colorGradePass: ColorGradeDofVignettePass;
  private smaaPass: SMAAPass;
  private outputPass: OceanStarOutputPass;
  private fxaaPass: ShaderPass;
  private readonly governor = new RenderScaleGovernor();
  private adaptiveScale = 1;
  private frameTarget: FrameTarget = 60;
  private width = 1280;
  private height = 720;
  private overlayInfo = { calls: 0, triangles: 0 };
  private readonly emptyOverlayInfo = { calls: 0, triangles: 0 };

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    initialTier: QualityTier = DEFAULT_QUALITY_TIER,
  ) {
    this.renderer = renderer;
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
    this.deepWaterPass = new DeepWaterPass(camera, sceneDepthTexture);
    this.godRayPass = new VolumetricGodRayPass(scene, camera, this.sceneRT, this.hooks);
    this.outlinePass = new DepthAwareOutlinePass(camera, this.sceneRT);
    this.bloomPass = new OceanStarBloomPass(
      scene, camera,
      OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
      OCEAN_STAR_COLOR_SPEC.bloom.radius,
      OCEAN_STAR_COLOR_SPEC.bloom.threshold,
    );
    this.colorGradePass = new ColorGradeDofVignettePass(camera, this.sceneRT, this.hooks);
    this.smaaPass = new SMAAPass();
    this.outputPass = new OceanStarOutputPass();
    this.fxaaPass = new ShaderPass(FXAAShader);

    this.composer.addPass(this.sceneSsaoPass);
    this.composer.addPass(this.deepWaterPass);
    this.composer.addPass(this.godRayPass);
    this.composer.addPass(this.outlinePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.colorGradePass);
    this.composer.addPass(this.smaaPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.fxaaPass);

    this.setScene(scene);
  }

  get scene(): THREE.Scene {
    return this.sceneSsaoPass.scene;
  }

  setScene(scene: THREE.Scene): void {
    this.sceneSsaoPass.scene = scene;
    this.godRayPass.scene = scene;
    this.bloomPass.scene = scene;
    this.applySceneLook(deepWaterEmission.get(scene));
  }

  private applySceneLook(emission: EmissionOcclusion | undefined): void {
    this.emissionSource = emission;
    this.deepWaterPass.enabled = emission !== undefined;
    this.outputPass.uniforms.uDeepWaterGrade.value = emission !== undefined;
    this.bloomPass.setEmissionSource(emission, this.sceneRT.depthTexture!);
    if (emission) {
      this.deepWaterPass.visibility = emission.visibility.value;
      this.deepWaterPass.setTimeSource(emission.time);
    }
    this.applyTier(this.tier);
  }

  getDeepWaterVisibility(): number | null {
    return this.deepWaterPass.enabled ? this.deepWaterPass.visibility : null;
  }

  setDeepWaterVisibility(meters: number): void {
    const emission = deepWaterEmission.get(this.scene);
    if (emission && Number.isFinite(meters) && meters > 0) {
      this.deepWaterPass.visibility = meters;
      emission.visibility.value = meters;
    }
  }

  setHooks(hooks: PostProcessHooks): void {
    this.hooks.onPrepareVolumetrics = hooks.onPrepareVolumetrics;
    this.hooks.getFocusDistance = hooks.getFocusDistance;
    this.hooks.renderOverlay = hooks.renderOverlay;
  }

  setBattleLens(lens?: BattleLens, center?: THREE.Vector2): void {
    const uniforms = this.outputPass.uniforms;
    uniforms.uBattleLens.value.set(lens?.distortion ?? 1, lens?.vignette ?? 0, lens?.flash ?? 0, lens?.shockRadius ?? 0);
    if (center) uniforms.uBattleCenter.value.copy(center);
  }

  setFirePass(render?: SceneAndSSAOPass['renderFire']): void {
    this.sceneSsaoPass.renderFire = render;
  }

  setFireRefraction(light?: THREE.Vector4, time = 0): void {
    const uniforms = this.colorGradePass.uniforms;
    const center: THREE.Vector4 = uniforms.uFireView.value;
    this.sceneSsaoPass.blazeExposure.set(0, 0);
    if (!light?.w) {
      center.w = 0;
      return;
    }
    center.set(light.x, light.y - 0.16, light.z, 1).applyMatrix4(this.camera.matrixWorldInverse);
    center.w = Math.min(1, light.w * 0.25);
    if (this.getBattleHeat() > 0) {
      const { impactMs, hitStopMs } = FIRE_SKILL_TIMING['blazing-charge'];
      const rise = THREE.MathUtils.smoothstep(time * 1000 - impactMs, 0, hitStopMs);
      this.sceneSsaoPass.blazeExposure.set(-center.z, rise * THREE.MathUtils.smoothstep(light.w, 0.15, 4.3));
    }
    const projection = this.camera.projectionMatrix.elements;
    uniforms.uFireProjection.value.set(1 / projection[0], 1 / projection[5], time);
  }

  setBattleHeat(strength: number): void {
    this.outputPass.uniforms.uBattleHeat.value = strength;
  }

  getBattleHeat(): number {
    return this.outputPass.uniforms.uBattleHeat.value;
  }

  getBattleLens() {
    const { x, y, z, w } = this.outputPass.uniforms.uBattleLens.value as THREE.Vector4;
    return { distortion: x, vignette: y, flash: z, shockRadius: w };
  }

  getTier(): QualityTier {
    return this.tier;
  }

  recordFrameTime(frameMs: number): void {
    if (QUALITY_PRESETS[this.tier].adaptiveEffects && this.governor.record(frameMs)) {
      this.setRenderScale(this.governor.scale);
    }
  }

  resetFrameTimes(): void {
    this.governor.resetSamples();
  }

  setFrameTarget(fps: FrameTarget): void {
    this.frameTarget = fps;
    this.governor.setTarget(fps);
  }

  getPerformanceStatus() {
    const size = ({ width, height }: THREE.WebGLRenderTarget) => ({ width, height });
    const ao = this.sceneSsaoPass.getAoSize();
    return {
      renderScale: this.adaptiveScale,
      targetFps: this.tier === 'low' ? undefined : this.frameTarget,
      frameTime: this.governor.getStatus(),
      scene: size(this.sceneRT),
      ssao: ao ? { width: ao[0], height: ao[1] } : null,
      volumetrics: size(this.godRayPass.getTarget()),
      bloom: this.bloomPass.enabled ? size(this.bloomPass.renderTargetBright) : null,
      cas: this.outputPass.uniforms.uStrength.value > 0,
    };
  }

  private setRenderScale(scale: number): void {
    const preset = QUALITY_PRESETS[this.tier];
    this.adaptiveScale = preset.adaptiveEffects ? scale : 1;
    // Retain the scene depth grid for silhouettes and spare low-density screens coarse shafts.
    const { width, height } = this.sceneRT;
    const rayFloor = Math.min(1, 0.95 / this.renderer.getPixelRatio());
    this.godRayPass.renderScale = Math.max(this.adaptiveScale, rayFloor);
    this.godRayPass.setSize(width, height);
    const casScale = Math.min(preset.renderScale, this.godRayPass.renderScale);
    this.outputPass.uniforms.uStrength.value = (1 - casScale) * 0.10;
    if (this.bloomPass.enabled) {
      // Deep emission is drawn into its own source. Preserve its thin bright contours through the blur chain.
      const bloomScale = this.deepWaterPass.enabled ? Math.max(this.adaptiveScale, DEEP_WATER_LOOK.minBloomScale) : this.adaptiveScale;
      this.bloomPass.setSize(Math.max(2, Math.floor(width * bloomScale)), Math.max(2, Math.floor(height * bloomScale)));
    }
  }

  applyTier(tier: QualityTier): void {
    this.tier = tier;
    const preset = QUALITY_PRESETS[tier];
    this.sceneSsaoPass.aoScale = preset.ssaoScale;
    this.outlinePass.enabled = preset.outline;
    const deep = this.deepWaterPass.enabled;
    this.bloomPass.threshold = deep ? DEEP_WATER_LOOK.bloomThreshold : OCEAN_STAR_COLOR_SPEC.bloom.threshold;
    this.bloomPass.radius = deep ? DEEP_WATER_LOOK.bloomRadius : OCEAN_STAR_COLOR_SPEC.bloom.radius;
    this.bloomPass.strength = deep ? DEEP_WATER_QUALITY[tier].bloom : preset.bloomStrength;
    this.bloomPass.enabled = this.bloomPass.strength > 0;
    this.colorGradePass.uniforms.uDofStrength.value = preset.dof.strength;
    this.colorGradePass.uniforms.uDofQuality.value = preset.dof.taps / 4;
    this.colorGradePass.uniforms.uDofMaxRadius.value = preset.dof.maxRadius;
    this.smaaPass.enabled = preset.aa === 'smaa';
    this.fxaaPass.enabled = preset.aa === 'fxaa';
    this.governor.reset();
    this.adaptiveScale = 1;
    this.setSize(this.width, this.height);
  }

  setSize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const { dprCap, renderScale } = QUALITY_PRESETS[this.tier];
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap) * renderScale;
    if (this.renderer.getPixelRatio() !== dpr) this.renderer.setPixelRatio(dpr);

    const pw = Math.max(1, Math.floor(this.width * dpr));
    const ph = Math.max(1, Math.floor(this.height * dpr));
    if (this.renderer.domElement.width !== pw || this.renderer.domElement.height !== ph) {
      this.renderer.setSize(this.width, this.height, false);
    }
    this.composer.setSize(pw, ph);
    this.sceneRT.setSize(pw, ph);
    this.outputPass.uniforms.uTexel.value.set(1 / pw, 1 / ph);
    this.setRenderScale(this.adaptiveScale);
    if (this.fxaaPass.uniforms.resolution) {
      this.fxaaPass.uniforms.resolution.value.set(1 / pw, 1 / ph);
    }
  }

  render(): void {
    const emission = deepWaterEmission.get(this.scene);
    if (emission !== this.emissionSource) this.applySceneLook(emission);
    this.composer.render();
    this.overlayInfo = this.hooks.renderOverlay?.(this.renderer, this.camera, this.sceneRT.depthTexture) ?? this.emptyOverlayInfo;
  }

  getSceneRenderInfo(): { calls: number; triangles: number } {
    return {
      calls: this.sceneSsaoPass.lastSceneInfo.calls + this.overlayInfo.calls,
      triangles: this.sceneSsaoPass.lastSceneInfo.triangles + this.overlayInfo.triangles,
    };
  }

  getStatus(): PostProcessStatus {
    const preset = QUALITY_PRESETS[this.tier];
    const dofMode = preset.dof.taps === 8 ? 'full' : preset.dof.taps === 4 ? 'lite' : 'off';
    return {
      enabled: true,
      tier: this.tier,
      aces: this.renderer.toneMapping === THREE.ACESFilmicToneMapping,
      bloom: this.bloomPass.enabled,
      bloomThreshold: this.bloomPass.threshold,
      bloomStrength: this.bloomPass.strength,
      bloomRadius: this.bloomPass.radius,
      colorGrade: this.colorGradePass.enabled,
      outline: this.outlinePass.enabled,
      outlineTaps: this.outlinePass.enabled ? 2 : 0,
      ssao: this.sceneSsaoPass.aoScale > 0,
      ssaoScale: this.sceneSsaoPass.aoScale,
      ssaoSize: this.sceneSsaoPass.getAoSize(),
      dof: dofMode !== 'off',
      dofMode,
      dofStrength: this.colorGradePass.uniforms.uDofStrength.value,
      dofMaxRadius: this.colorGradePass.uniforms.uDofMaxRadius.value,
      vignette: true,
      vignetteStrength: VIGNETTE_STRENGTH,
      volumetricDepthSoft: this.godRayPass.enabled,
      volumetricShadowOcclusion: this.godRayPass.enabled && this.renderer.shadowMap.enabled,
      aa: this.smaaPass.enabled ? 'smaa' : this.fxaaPass.enabled ? 'fxaa' : 'off',
      renderScale: preset.renderScale,
      adaptiveScale: this.adaptiveScale,
      dprCap: preset.dprCap,
      shadowMapSize: Math.min(preset.shadow.mapSize, this.renderer.capabilities.maxTextureSize),
      lodScale: preset.lodScale,
    };
  }
}
