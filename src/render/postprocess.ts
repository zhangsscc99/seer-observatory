// Post-processing pipeline for Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩):
// Dedicated Scene HDR + DepthTexture RT (zero WebGL2 feedback loops!)
// -> UnderwaterSSAOPass (12-sample indigo-tinted hemisphere SSAO, #09/A44)
// -> VolumetricGodRayPass (Layer 2 AdditiveBlending + depth soft fade + 6-step shadowMap occlusion, #05/A44)
// -> DepthAwareOutlinePass (clean 2-tap foreground depth+normal chromatic outline, zero lumaEdge, #11)
// -> UnrealBloomPass (selective A40 bloom)
// -> ColorGradeDofVignettePass (depth-aware 8-tap/4-tap Bokeh DOF + 8% soft vignette + A39/A40 split-toning, #11 + A38 ⑦)
// -> SMAAPass (high) -> OutputPass (ACES + sRGB) -> FXAAShader (medium)
// with three selectable quality presets.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { OCEAN_STAR_COLOR_SPEC } from '../game/ocean-star.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import { DEFAULT_QUALITY_TIER, OCEAN_STAR_HIGH_BASELINE, QUALITY_PRESETS, type QualityTier } from './quality.ts';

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
  dprCap: number;
  shadowMapSize: number;
  lodScale: number;
}

const VIGNETTE_STRENGTH = 0.08;

// ── 1. Scene Render + 12-Sample Indigo-Tinted Underwater SSAO Pass (#09 + A44) ──
const UnderwaterSSAOShader = {
  name: 'UnderwaterSSAOShader',
  uniforms: {
    tSceneColor: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.12 },
    uCameraFar: { value: 480.0 },
    uProjScale: { value: new THREE.Vector2(1.0, 1.0) },
    uAoEnabled: { value: 1.0 },
    uAoStrength: { value: 0.56 },
    uAoRadius: { value: 0.82 },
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
    uniform sampler2D tSceneColor;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform vec2 uProjScale;
    uniform float uAoEnabled;
    uniform float uAoStrength;
    uniform float uAoRadius;
    varying vec2 vUv;

    float sampleViewZ(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return -perspectiveDepthToViewZ(d, uCameraNear, uCameraFar);
    }

    vec3 reconstructViewPos(vec2 uv, float viewZ) {
      vec2 ndc = uv * 2.0 - 1.0;
      return vec3(ndc.x * viewZ / max(uProjScale.x, 1e-4), ndc.y * viewZ / max(uProjScale.y, 1e-4), -viewZ);
    }

    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    void main() {
      #ifndef AO_ONLY
      vec4 base = texture2D(tSceneColor, vUv);
      if (uAoEnabled < 0.5) {
        gl_FragColor = base;
        return;
      }
      #endif

      float zC = sampleViewZ(vUv);
      // Skip water dome & very distant fogged silhouettes
      float distFade = 1.0 - smoothstep(18.0, 48.0, zC);
      if (distFade <= 0.001 || zC > uCameraFar * 0.92) {
        #ifdef AO_ONLY
        gl_FragColor = vec4(0.0, zC, 0.0, 1.0);
        #else
        gl_FragColor = base;
        #endif
        return;
      }

      vec3 pC = reconstructViewPos(vUv, zC);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      float zR = sampleViewZ(vUv + vec2(texel.x, 0.0));
      float zU = sampleViewZ(vUv + vec2(0.0, texel.y));
      vec3 pR = reconstructViewPos(vUv + vec2(texel.x, 0.0), zR);
      vec3 pU = reconstructViewPos(vUv + vec2(0.0, texel.y), zU);
      vec3 nV = normalize(cross(pR - pC, pU - pC));

      // 12 rotated spiral Poisson samples in screen space with world-radius scaling
      float angle = ign(gl_FragCoord.xy) * 6.2831853;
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
        vec2 suv = clamp(vUv + dir * r * screenRad, vec2(0.002), vec2(0.998));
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

      #ifdef AO_ONLY
      gl_FragColor = vec4(aoFactor, zC, 0.0, 1.0);
      #else
      // Tint crevice occlusion toward luminous cool-indigo submarine shadow (clean depth without dark mud!)
      vec3 indigoShadow = base.rgb * vec3(0.46, 0.49, 0.56) + vec3(0.010, 0.016, 0.028);
      vec3 shaded = mix(base.rgb, indigoShadow, aoFactor);
      gl_FragColor = vec4(shaded, base.a);
      #endif
    }
  `,
};

const aoUpsampleFragment = /* glsl */ `
  #include <packing>
  uniform sampler2D tSceneColor;
  uniform sampler2D tDepth;
  uniform sampler2D tAo;
  uniform vec2 uAoSize;
  uniform float uCameraNear;
  uniform float uCameraFar;
  varying vec2 vUv;

  vec2 aoTap(vec2 pixel, float weight, float depth) {
    vec2 aoDepth = texture2D(tAo, (pixel + 0.5) / uAoSize).rg;
    float depthWeight = 1.0 - smoothstep(0.12, 0.30 + depth * 0.025, abs(aoDepth.y - depth));
    float w = weight * depthWeight;
    return vec2(aoDepth.x * w, w);
  }

  void main() {
    vec4 base = texture2D(tSceneColor, vUv);
    float depth = -perspectiveDepthToViewZ(texture2D(tDepth, vUv).r, uCameraNear, uCameraFar);
    if (depth >= 48.0) {
      gl_FragColor = base;
      return;
    }
    vec2 pos = vUv * uAoSize - 0.5;
    vec2 cell = floor(pos);
    vec2 f = fract(pos);
    vec2 ao = aoTap(cell, (1.0 - f.x) * (1.0 - f.y), depth)
            + aoTap(cell + vec2(1.0, 0.0), f.x * (1.0 - f.y), depth)
            + aoTap(cell + vec2(0.0, 1.0), (1.0 - f.x) * f.y, depth)
            + aoTap(cell + vec2(1.0, 1.0), f.x * f.y, depth);
    vec3 indigoShadow = base.rgb * vec3(0.46, 0.49, 0.56) + vec3(0.010, 0.016, 0.028);
    gl_FragColor = vec4(mix(base.rgb, indigoShadow, ao.x / max(ao.y, 0.08)), base.a);
  }
`;

class SceneAndSSAOPass extends Pass {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly fsQuad: FullScreenQuad;
  private readonly mat: THREE.ShaderMaterial;
  private readonly aoMat: THREE.ShaderMaterial;
  private readonly aoUpsampleMat: THREE.ShaderMaterial;
  private readonly aoRT = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
    format: THREE.RGFormat,
  });
  readonly lastSceneInfo = { calls: 0, triangles: 0 };
  aoScale = 1;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sceneRT: THREE.WebGLRenderTarget) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.sceneRT = sceneRT;
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(UnderwaterSSAOShader.uniforms),
      vertexShader: UnderwaterSSAOShader.vertexShader,
      fragmentShader: UnderwaterSSAOShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.aoMat = this.mat.clone();
    this.aoMat.defines.AO_ONLY = 1;
    this.aoMat.uniforms = this.mat.uniforms;
    this.aoUpsampleMat = new THREE.ShaderMaterial({
      uniforms: {
        tSceneColor: this.mat.uniforms.tSceneColor,
        tDepth: this.mat.uniforms.tDepth,
        uCameraNear: this.mat.uniforms.uCameraNear,
        uCameraFar: this.mat.uniforms.uCameraFar,
        tAo: { value: this.aoRT.texture },
        uAoSize: { value: new THREE.Vector2() },
      },
      vertexShader: UnderwaterSSAOShader.vertexShader,
      fragmentShader: aoUpsampleFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.mat);
    this.needsSwap = true;
  }

  override setSize(width: number, height: number): void {
    const scale = this.aoScale < 1 ? this.aoScale : 0;
    this.aoRT.setSize(Math.max(1, Math.ceil(Math.floor(width) * scale)), Math.max(1, Math.ceil(Math.floor(height) * scale)));
    this.aoUpsampleMat.uniforms.uAoSize.value.set(this.aoRT.width, this.aoRT.height);
  }

  getAoSize(): readonly [number, number] | null {
    if (!this.aoScale) return null;
    const target = this.aoScale < 1 ? this.aoRT : this.sceneRT;
    return [target.width, target.height];
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    _readBuffer: THREE.WebGLRenderTarget,
  ): void {
    // Step 1: Render Layer 0 scene (excluding Layer 2 volumetric godrays) into dedicated sceneRT (color + depthTexture)
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    const prevLayerMask = this.camera.layers.mask;
    this.camera.layers.set(0);
    this.camera.layers.enable(INSTANCE_PASS_LAYER.main);
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear(true, true, true);
    renderer.render(this.scene, this.camera);
    this.lastSceneInfo.calls = renderer.info.render.calls;
    this.lastSceneInfo.triangles = renderer.info.render.triangles;
    this.camera.layers.mask = prevLayerMask;
    renderer.autoClear = prevAutoClear;

    // Full-resolution AO keeps the baseline single pass. Medium stores AO and view depth for upsampling.
    this.mat.uniforms.tSceneColor.value = this.sceneRT.texture;
    this.mat.uniforms.tDepth.value = this.sceneRT.depthTexture ?? null;
    this.mat.uniforms.uResolution.value.set(this.sceneRT.width, this.sceneRT.height);
    this.mat.uniforms.uCameraNear.value = this.camera.near;
    this.mat.uniforms.uCameraFar.value = this.camera.far;
    this.mat.uniforms.uProjScale.value.set(
      this.camera.projectionMatrix.elements[0],
      this.camera.projectionMatrix.elements[5],
    );
    this.mat.uniforms.uAoEnabled.value = this.aoScale > 0 ? 1.0 : 0.0;

    this.fsQuad.material = this.mat;
    if (this.aoScale > 0 && this.aoScale < 1) {
      this.fsQuad.material = this.aoMat;
      renderer.setRenderTarget(this.aoRT);
      this.fsQuad.render(renderer);
      this.fsQuad.material = this.aoUpsampleMat;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }

  override dispose(): void {
    this.mat.dispose();
    this.aoMat.dispose();
    this.aoUpsampleMat.dispose();
    this.aoRT.dispose();
    this.fsQuad.dispose();
  }
}

// ── 2. Dedicated Volumetric God-Ray Pass (Layer 2 + DepthTexture Soft Intersection + ShadowMap Occlusion, #05) ──
class VolumetricGodRayPass extends Pass {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly hooks: PostProcessHooks;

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
    // Composites directly onto readBuffer via AdditiveBlending without overwriting readBuffer
    this.needsSwap = false;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const depthTex = this.sceneRT.depthTexture ?? null;
    this.hooks.onPrepareVolumetrics?.(this.camera, depthTex, readBuffer.width, readBuffer.height);

    const prevAutoClear = renderer.autoClear;
    const prevBg = this.scene.background;
    const prevLayerMask = this.camera.layers.mask;
    const prevShadow = renderer.shadowMap.enabled;

    try {
      renderer.autoClear = false;
      // Do not clear background or re-render shadow maps during the volumetric additive overlay pass
      this.scene.background = null;
      renderer.shadowMap.enabled = false;
      this.camera.layers.set(2);
      renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
      renderer.render(this.scene, this.camera);
    } finally {
      this.camera.layers.mask = prevLayerMask;
      this.scene.background = prevBg;
      renderer.shadowMap.enabled = prevShadow;
      renderer.autoClear = prevAutoClear;
    }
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
      vec4 base = texture2D(tDiffuse, vUv);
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
  private outputPass: OutputPass;
  private fxaaPass: ShaderPass;
  private width = 1280;
  private height = 720;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    initialTier: QualityTier = DEFAULT_QUALITY_TIER,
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
    this.sceneSsaoPass = new SceneAndSSAOPass(scene, camera, this.sceneRT);
    this.godRayPass = new VolumetricGodRayPass(scene, camera, this.sceneRT, this.hooks);
    this.outlinePass = new DepthAwareOutlinePass(camera, this.sceneRT);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(1, 1),
      OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
      OCEAN_STAR_COLOR_SPEC.bloom.radius,
      OCEAN_STAR_COLOR_SPEC.bloom.threshold,
    );
    this.colorGradePass = new ColorGradeDofVignettePass(camera, this.sceneRT, this.hooks);
    this.smaaPass = new SMAAPass();
    this.outputPass = new OutputPass();
    this.fxaaPass = new ShaderPass(FXAAShader);

    this.composer.addPass(this.sceneSsaoPass);
    this.composer.addPass(this.godRayPass);
    this.composer.addPass(this.outlinePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.colorGradePass);
    this.composer.addPass(this.smaaPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.fxaaPass);

    this.applyTier(initialTier);
  }

  setHooks(hooks: PostProcessHooks): void {
    this.hooks.onPrepareVolumetrics = hooks.onPrepareVolumetrics;
    this.hooks.getFocusDistance = hooks.getFocusDistance;
  }

  getTier(): QualityTier {
    return this.tier;
  }

  applyTier(tier: QualityTier): void {
    this.tier = tier;
    const preset = QUALITY_PRESETS[tier];
    this.sceneSsaoPass.aoScale = preset.ssaoScale;
    this.outlinePass.enabled = preset.outline;
    this.bloomPass.enabled = preset.bloomStrength > 0;
    this.bloomPass.strength = preset.bloomStrength;
    this.colorGradePass.uniforms.uDofStrength.value = preset.dof.strength;
    this.colorGradePass.uniforms.uDofQuality.value = preset.dof.taps / 4;
    this.colorGradePass.uniforms.uDofMaxRadius.value = preset.dof.maxRadius;
    this.smaaPass.enabled = preset.aa === 'smaa';
    this.fxaaPass.enabled = preset.aa === 'fxaa';
    this.setSize(this.width, this.height);
  }

  setSize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const { dprCap, renderScale } = QUALITY_PRESETS[this.tier];
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap) * renderScale;
    if (this.renderer.getPixelRatio() !== dpr) {
      this.renderer.setPixelRatio(dpr);
      this.composer.setPixelRatio(dpr);
    }
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setSize(this.width, this.height);

    const pw = Math.max(1, Math.floor(this.width * dpr));
    const ph = Math.max(1, Math.floor(this.height * dpr));
    this.sceneRT.setSize(pw, ph);
    if (this.fxaaPass.uniforms.resolution) {
      this.fxaaPass.uniforms.resolution.value.set(1 / pw, 1 / ph);
    }
  }

  render(): void {
    this.composer.render();
  }

  getSceneRenderInfo(): { calls: number; triangles: number } {
    return {
      calls: this.sceneSsaoPass.lastSceneInfo.calls,
      triangles: this.sceneSsaoPass.lastSceneInfo.triangles,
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
      dprCap: preset.dprCap,
      shadowMapSize: Math.min(preset.shadow.mapSize, this.renderer.capabilities.maxTextureSize),
      lodScale: preset.lodScale,
    };
  }
}
