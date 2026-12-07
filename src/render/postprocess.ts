// Post-processing pipeline for Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩):
// EffectComposer -> RenderPass (HDR + DepthTexture)
// -> DepthAwareOutlineAndDofPass (Sobel depth/luma ink + subtle near/far depth-of-field)
// -> UnrealBloomPass (fine-tuned threshold for Snell glints, runes & cave crystals)
// -> SMAAPass (high-tier linear AA)
// -> OutputPass (ACES Filmic + sRGB)
// -> ColorGradeVignettePass (cyan-violet shadows / warm highlights split-toning + 8% vignette)
// -> FXAAShader (medium-tier display AA)
// with automatic 3-tier quality degradation (high / medium / low) for mobile DPR <= 2.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { OCEAN_STAR_COLOR_SPEC } from '../game/ocean-star.ts';

export type QualityTier = 'high' | 'medium' | 'low';

export interface PostProcessStatus {
  enabled: boolean;
  tier: QualityTier;
  aces: boolean;
  bloom: boolean;
  bloomThreshold: number;
  bloomStrength: number;
  bloomRadius: number;
  outline: boolean;
  dof: boolean;
  dofMode: 'full' | 'lite' | 'off';
  vignette: boolean;
  vignetteStrength: number;
  colorGrade: boolean;
  aa: 'smaa' | 'fxaa' | 'msaa';
  dprCap: number;
  shadowMapSize: number;
  lodScale: number;
}

export const POST_PROCESS_DEFAULTS = {
  bloomThresholdHigh: OCEAN_STAR_COLOR_SPEC.bloom.threshold,
  bloomThresholdMedium: OCEAN_STAR_COLOR_SPEC.bloom.threshold,
  bloomStrengthHigh: OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
  bloomStrengthMedium: OCEAN_STAR_COLOR_SPEC.bloom.strengthMedium,
  bloomRadiusHigh: OCEAN_STAR_COLOR_SPEC.bloom.radius,
  bloomRadiusMedium: OCEAN_STAR_COLOR_SPEC.bloom.radius,
  vignetteStrength: 0.08,
  dofNearStart: 6.2,
  dofNearEnd: 2.2,
  dofFarStart: 32.0,
  dofFarEnd: 92.0,
  dofMaxRadiusHigh: 2.15,
  dofMaxRadiusMedium: 1.25,
} as const;

/**
 * Low-saturation filmic color grading pass (A40 + A39):
 * - Hue-driven low-saturation warm-gold highlight + cool-blue shadow split-toning
 * - Global saturation restraint & soft high-saturation shoulder preventing >0.85 neon artifacts
 */
const OceanStarColorGradeShader = {
  name: 'OceanStarColorGradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uGlobalSat: { value: 0.95 },
    uWarmHighlightTint: { value: new THREE.Vector3(1.038, 1.010, 0.952) },
    uCoolShadowTint: { value: new THREE.Vector3(0.915, 0.972, 1.080) },
    uSoftSatKnee: { value: 0.64 },
    uSoftSatCap: { value: 0.78 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uGlobalSat;
    uniform vec3 uWarmHighlightTint;
    uniform vec3 uCoolShadowTint;
    uniform float uSoftSatKnee;
    uniform float uSoftSatCap;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = max(base.rgb, vec3(0.0));

      // Hue-driven warm-gold highlight & cool-blue-violet shadow split-toning (A39+A40 grading layer)
      float lumLin = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float hiWeight = smoothstep(0.22, 0.74, lumLin);
      float shWeight = 1.0 - smoothstep(0.02, 0.28, lumLin);
      float deepGuard = smoothstep(0.004, 0.035, lumLin);
      vec3 splitTint = mix(vec3(1.0), uCoolShadowTint, shWeight * 0.68 * deepGuard);
      splitTint = mix(splitTint, uWarmHighlightTint, hiWeight * 0.68);
      col *= splitTint;

      // Global saturation calm + soft shoulder preventing toxic neon (>0.85) artifacts
      vec3 srgb = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
      float sLuma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
      srgb = mix(vec3(sLuma), srgb, uGlobalSat);

      float mx = max(srgb.r, max(srgb.g, srgb.b));
      float mn = min(srgb.r, min(srgb.g, srgb.b));
      float delta = mx - mn;
      if (mx > 1e-5) {
        float sat = delta / mx;
        if (sat > uSoftSatKnee) {
          float excess = sat - uSoftSatKnee;
          float span = max(uSoftSatCap - uSoftSatKnee, 1e-4);
          float targetSat = uSoftSatKnee + span * (excess / (excess + span));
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

const ScreenSpaceOutlineAndDofShader = {
  name: 'OceanStarOutlineAndDofShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.12 },
    uCameraFar: { value: 480.0 },
    uOutlineColor: { value: new THREE.Color(0x3a4e68) },
    uDepthStrength: { value: 0.22 },
    uLumaStrength: { value: 0.07 },
    // Subtle near/far DOF controls (0 = off, 1 = lite 4-tap, 2 = full 8-tap)
    uDofQuality: { value: 2.0 },
    uDofNearStart: { value: POST_PROCESS_DEFAULTS.dofNearStart },
    uDofNearEnd: { value: POST_PROCESS_DEFAULTS.dofNearEnd },
    uDofFarStart: { value: POST_PROCESS_DEFAULTS.dofFarStart },
    uDofFarEnd: { value: POST_PROCESS_DEFAULTS.dofFarEnd },
    uDofMaxRadius: { value: POST_PROCESS_DEFAULTS.dofMaxRadiusHigh },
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
    uniform vec3 uOutlineColor;
    uniform float uDepthStrength;
    uniform float uLumaStrength;
    uniform float uDofQuality;
    uniform float uDofNearStart;
    uniform float uDofNearEnd;
    uniform float uDofFarStart;
    uniform float uDofFarEnd;
    uniform float uDofMaxRadius;
    varying vec2 vUv;

    float getViewZ(vec2 uv) {
      float fragCoordZ = texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))).x;
      return -perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
    }

    float getLuma(vec2 uv) {
      vec3 c = texture2D(tDiffuse, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    float computeCoc(float z) {
      float nearCoc = smoothstep(uDofNearStart, uDofNearEnd, z) * 0.92;
      float farCoc = smoothstep(uDofFarStart, uDofFarEnd, z) * 0.88;
      return clamp(max(nearCoc, farCoc), 0.0, 1.0);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      float zC = getViewZ(vUv);

      vec3 col = base.rgb;

      // 1) Subtle depth-aware near/far DOF (keeps 6.2m..32m hero & midground razor sharp)
      if (uDofQuality > 0.5) {
        float cocC = computeCoc(zC);
        float blurPx = cocC * uDofMaxRadius;
        if (blurPx > 0.12) {
          vec3 accum = col;
          float wSum = 1.0;
          if (uDofQuality > 1.5) {
            // 8-tap rotated golden-angle bokeh disk (high tier)
            vec2 offs[8];
            offs[0] = vec2( 0.965,  0.259);
            offs[1] = vec2( 0.259,  0.965);
            offs[2] = vec2(-0.707,  0.707);
            offs[3] = vec2(-0.965, -0.259);
            offs[4] = vec2(-0.259, -0.965);
            offs[5] = vec2( 0.707, -0.707);
            offs[6] = vec2( 0.500, -0.320);
            offs[7] = vec2(-0.500,  0.320);
            for (int i = 0; i < 8; i++) {
              float ring = (i >= 6) ? 0.55 : 1.0;
              vec2 sUv = clamp(vUv + offs[i] * texel * blurPx * ring, vec2(0.001), vec2(0.999));
              float zS = getViewZ(sUv);
              // Prevent crisp midground foreground edges from bleeding into far background bokeh
              float cocS = computeCoc(zS);
              float depthAccept = (zS < zC - 1.5) ? cocS : 1.0;
              float w = mix(0.25, 1.0, depthAccept);
              accum += texture2D(tDiffuse, sUv).rgb * w;
              wSum += w;
            }
          } else {
            // 4-tap lightweight diamond bokeh (medium tier)
            vec2 offs4[4];
            offs4[0] = vec2( 0.866,  0.500);
            offs4[1] = vec2(-0.500,  0.866);
            offs4[2] = vec2(-0.866, -0.500);
            offs4[3] = vec2( 0.500, -0.866);
            for (int i = 0; i < 4; i++) {
              vec2 sUv = clamp(vUv + offs4[i] * texel * blurPx, vec2(0.001), vec2(0.999));
              float zS = getViewZ(sUv);
              float cocS = computeCoc(zS);
              float w = mix(0.3, 1.0, (zS < zC - 1.5) ? cocS : 1.0);
              accum += texture2D(tDiffuse, sUv).rgb * w;
              wSum += w;
            }
          }
          col = mix(col, accum / wSum, clamp(cocC * 0.78, 0.0, 0.78));
        }
      }

      // 2) Screen-space Sobel depth/luma cel-shaded ink outline (fades gently across far atmospheric ridges)
      float distFade = 1.0 - smoothstep(14.0, 42.0, zC);
      if (distFade > 0.001) {
        float zL = getViewZ(vUv + vec2(-texel.x, 0.0));
        float zR = getViewZ(vUv + vec2( texel.x, 0.0));
        float zU = getViewZ(vUv + vec2(0.0,  texel.y));
        float zD = getViewZ(vUv + vec2(0.0, -texel.y));

        float dzX = abs(zR - zL);
        float dzY = abs(zU - zD);
        float relDepthEdge = (dzX + dzY) / max(zC * 0.12, 0.25);
        float depthEdge = smoothstep(0.45, 1.55, relDepthEdge) * uDepthStrength;

        float lL = getLuma(vUv + vec2(-texel.x, 0.0));
        float lR = getLuma(vUv + vec2( texel.x, 0.0));
        float lU = getLuma(vUv + vec2(0.0,  texel.y));
        float lD = getLuma(vUv + vec2(0.0, -texel.y));
        float lumaGrad = abs(lR - lL) + abs(lU - lD);
        float lumaEdge = smoothstep(0.18, 0.48, lumaGrad) * uLumaStrength;

        float edge = clamp(max(depthEdge, lumaEdge) * distFade, 0.0, 0.48);
        vec3 ink = mix(uOutlineColor * 0.65, col * uOutlineColor * 1.15, 0.55);
        col = mix(col, ink, edge);
      }

      gl_FragColor = vec4(col, base.a);
    }
  `,
};

/**
 * A38 ⑦ Display-space Split-Toning Color Grading + 8% Vignette:
 *  - Shadows shifted gently toward cool cyan-violet (preserving deep crevices l < 0.03)
 *  - Highlights shifted gently toward warm sunlit golden-cream
 *  - Smooth 8% radial elliptical vignette framing the viewport
 */
const ColorGradeVignetteShader = {
  name: 'OceanStarColorGradeVignetteShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignetteStrength: { value: POST_PROCESS_DEFAULTS.vignetteStrength },
    uShadowGradeStrength: { value: 0.35 },
    uHighlightGradeStrength: { value: 0.28 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignetteStrength;
    uniform float uShadowGradeStrength;
    uniform float uHighlightGradeStrength;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 c = base.rgb;

      float luma = dot(c, vec3(0.299, 0.587, 0.114));

      // Split-toning color grading:
      // 1) Cool cyan-violet shadows (guarded near 0 so deep framing darks stay crisp without violet drift)
      float shMask = pow(1.0 - smoothstep(0.05, 0.50, luma), 1.35) * uShadowGradeStrength;
      float deepGuard = smoothstep(0.065, 0.20, luma);
      vec3 shadowMul = mix(vec3(1.0), vec3(0.955, 0.990, 1.045), shMask * deepGuard);
      vec3 shadowTint = vec3(0.000, 0.002, 0.005) * shMask * deepGuard;
      c = c * shadowMul + shadowTint;

      // 2) Warm sunlit highlights (golden-cream lift on warm/neutral highlights without turning cyan water green)
      float hiMask = pow(smoothstep(0.48, 0.92, luma), 1.25) * uHighlightGradeStrength;
      float warmBias = smoothstep(-0.22, 0.14, c.r - c.b);
      vec3 hiTint = mix(vec3(1.016, 1.005, 0.985), vec3(1.038, 1.014, 0.952), warmBias);
      c *= mix(vec3(1.0), hiTint, hiMask);

      // 3) Subtle 8% elliptical corner vignette framing the scene
      vec2 centered = (vUv - vec2(0.5)) * vec2(1.0, 0.92);
      float rad = length(centered);
      float vigMask = smoothstep(0.32, 0.84, rad);
      c *= (1.0 - vigMask * uVignetteStrength);

      gl_FragColor = vec4(clamp(c, 0.0, 1.0), base.a);
    }
  `,
};

class DepthAwareOutlineAndDofPass extends ShaderPass {
  private readonly camera: THREE.PerspectiveCamera;

  constructor(camera: THREE.PerspectiveCamera) {
    super(ScreenSpaceOutlineAndDofShader);
    this.camera = camera;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    this.uniforms.tDepth.value = readBuffer.depthTexture ?? null;
    this.uniforms.uCameraNear.value = this.camera.near;
    this.uniforms.uCameraFar.value = this.camera.far;
    this.uniforms.uResolution.value.set(readBuffer.width, readBuffer.height);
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
  const smallViewport = Math.min(window.innerWidth || 1280, window.innerHeight || 720) <= 520;
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 8;
  if (coarsePointer && smallViewport && cores <= 4) return 'medium';
  return 'high';
}

export class OceanStarPostPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private tier: QualityTier;
  private composer: EffectComposer;
  private renderTarget: THREE.WebGLRenderTarget;
  private renderPass: RenderPass;
  private outlineDofPass: DepthAwareOutlineAndDofPass;
  private bloomPass: UnrealBloomPass;
  private colorGradePass: ShaderPass;
  private smaaPass: SMAAPass;
  private outputPass: OutputPass;
  private gradeVignettePass: ShaderPass;
  private fxaaPass: ShaderPass;
  private width = 1280;
  private height = 720;
  private lastSceneInfo = { calls: 0, triangles: 0 };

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
    const depthTexture = new THREE.DepthTexture(1, 1);
    depthTexture.format = THREE.DepthFormat;
    depthTexture.type = isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;

    this.renderTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture,
    });

    this.composer = new EffectComposer(renderer, this.renderTarget);
    // Give renderTarget2 its own independent DepthTexture to prevent WebGL2 feedback loops
    // when DepthAwareOutlineAndDofPass samples readBuffer.depthTexture while writing to writeBuffer.
    const depthTexture2 = new THREE.DepthTexture(1, 1);
    depthTexture2.format = THREE.DepthFormat;
    depthTexture2.type = isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
    this.composer.renderTarget2.depthTexture = depthTexture2;
    this.renderPass = new RenderPass(scene, camera);
    // Capture true scene draw calls & triangles right after RenderPass finishes,
    // before post-processing fullscreen passes reset renderer.info.render.
    const origRenderPass = this.renderPass.render.bind(this.renderPass);
    this.renderPass.render = (r, wb, rb, dt, mask) => {
      origRenderPass(r, wb, rb, dt, mask);
      this.lastSceneInfo.calls = r.info.render.calls;
      this.lastSceneInfo.triangles = r.info.render.triangles;
    };
    this.outlineDofPass = new DepthAwareOutlineAndDofPass(camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(1, 1),
      OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
      OCEAN_STAR_COLOR_SPEC.bloom.radius,
      OCEAN_STAR_COLOR_SPEC.bloom.threshold,
    );
    this.colorGradePass = new ShaderPass(OceanStarColorGradeShader);
    this.smaaPass = new SMAAPass();
    this.outputPass = new OutputPass();
    this.gradeVignettePass = new ShaderPass(ColorGradeVignetteShader);
    this.fxaaPass = new ShaderPass(FXAAShader);

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.outlineDofPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.colorGradePass);
    this.composer.addPass(this.smaaPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.gradeVignettePass);
    this.composer.addPass(this.fxaaPass);

    this.applyTier(initialTier);
  }

  getTier(): QualityTier {
    return this.tier;
  }

  getDprCap(): number {
    if (this.tier === 'low') return 1.0;
    if (this.tier === 'medium') return 1.5;
    return 2.0;
  }

  getLodScale(): number {
    if (this.tier === 'low') return 0.65;
    if (this.tier === 'medium') return 0.8;
    return 1.0;
  }

  getShadowMapSize(): number {
    if (this.tier === 'low') return 0;
    if (this.tier === 'medium') return 512;
    return 1024;
  }

  applyTier(tier: QualityTier): void {
    this.tier = tier;
    const useComposer = tier !== 'low';
    this.outlineDofPass.enabled = useComposer;
    this.outlineDofPass.uniforms.uDofQuality.value = tier === 'high' ? 2.0 : tier === 'medium' ? 1.0 : 0.0;
    this.outlineDofPass.uniforms.uDofMaxRadius.value =
      tier === 'high' ? POST_PROCESS_DEFAULTS.dofMaxRadiusHigh : POST_PROCESS_DEFAULTS.dofMaxRadiusMedium;

    this.bloomPass.enabled = useComposer;
    this.bloomPass.strength =
      tier === 'high' ? OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh : OCEAN_STAR_COLOR_SPEC.bloom.strengthMedium;
    this.bloomPass.threshold = OCEAN_STAR_COLOR_SPEC.bloom.threshold;
    this.bloomPass.radius = OCEAN_STAR_COLOR_SPEC.bloom.radius;
    this.colorGradePass.enabled = useComposer;
    this.smaaPass.enabled = tier === 'high';
    this.outputPass.enabled = useComposer;
    this.gradeVignettePass.enabled = useComposer;
    this.gradeVignettePass.uniforms.uVignetteStrength.value = POST_PROCESS_DEFAULTS.vignetteStrength;
    this.fxaaPass.enabled = tier === 'medium';

    // Re-sync DPR cap & render target dimensions immediately
    const dpr = Math.min(window.devicePixelRatio || 1, this.getDprCap());
    this.renderer.setPixelRatio(dpr);
    this.composer.setPixelRatio(dpr);
    this.setSize(this.width, this.height);
  }

  setSize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const dpr = Math.min(window.devicePixelRatio || 1, this.getDprCap());
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.width, this.height);

    const pw = Math.max(1, Math.floor(this.width * dpr));
    const ph = Math.max(1, Math.floor(this.height * dpr));
    if (this.fxaaPass.uniforms.resolution) {
      this.fxaaPass.uniforms.resolution.value.set(1 / pw, 1 / ph);
    }
  }

  render(): void {
    if (this.tier === 'low') {
      this.renderer.render(this.scene, this.camera);
      this.lastSceneInfo.calls = this.renderer.info.render.calls;
      this.lastSceneInfo.triangles = this.renderer.info.render.triangles;
      return;
    }
    this.composer.render();
  }

  getSceneRenderInfo(): { calls: number; triangles: number } {
    return { calls: this.lastSceneInfo.calls, triangles: this.lastSceneInfo.triangles };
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
      outline: enabled && this.outlineDofPass.enabled,
      dof: enabled && this.outlineDofPass.enabled && dofMode !== 'off',
      dofMode,
      vignette: enabled && this.gradeVignettePass.enabled,
      vignetteStrength: enabled ? POST_PROCESS_DEFAULTS.vignetteStrength : 0,
      colorGrade: enabled && this.colorGradePass.enabled && this.gradeVignettePass.enabled,
      aa: this.tier === 'high' ? 'smaa' : this.tier === 'medium' ? 'fxaa' : 'msaa',
      dprCap: this.getDprCap(),
      shadowMapSize: this.getShadowMapSize(),
      lodScale: this.getLodScale(),
    };
  }
}
