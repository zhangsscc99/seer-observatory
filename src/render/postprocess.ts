// Post-processing pipeline for Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩):
// EffectComposer -> RenderPass (HDR + DepthTexture) -> ScreenSpaceOutlinePass (Sobel depth/luma)
// -> UnrealBloomPass (subtle emissive/cloud bloom) -> SMAAPass (linear AA) -> OutputPass (ACES + sRGB)
// with automatic quality-tier degradation (high / medium / low) for mobile DPR <= 2.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

export type QualityTier = 'high' | 'medium' | 'low';

export interface PostProcessStatus {
  enabled: boolean;
  tier: QualityTier;
  aces: boolean;
  bloom: boolean;
  outline: boolean;
  aa: 'smaa' | 'fxaa' | 'msaa';
  dprCap: number;
  shadowMapSize: number;
  lodScale: number;
}

const ScreenSpaceOutlineShader = {
  name: 'OceanStarOutlineShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.12 },
    uCameraFar: { value: 320.0 },
    uOutlineColor: { value: new THREE.Color(0x1b3872) },
    uDepthStrength: { value: 0.24 },
    uLumaStrength: { value: 0.08 },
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
    varying vec2 vUv;

    float getViewZ(vec2 uv) {
      float fragCoordZ = texture2D(tDepth, uv).x;
      return -perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
    }

    float getLuma(vec2 uv) {
      vec3 c = texture2D(tDiffuse, uv).rgb;
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));

      float zC = getViewZ(vUv);
      // Do not draw ink lines on distant sky dome; fade gently across far atmospheric ridges
      float distFade = 1.0 - smoothstep(14.0, 42.0, zC);
      if (distFade <= 0.001) {
        gl_FragColor = base;
        return;
      }

      // 4-tap Roberts/Sobel depth discontinuity (relative to view depth so thin lines stay crisp)
      float zL = getViewZ(vUv + vec2(-texel.x, 0.0));
      float zR = getViewZ(vUv + vec2( texel.x, 0.0));
      float zU = getViewZ(vUv + vec2(0.0,  texel.y));
      float zD = getViewZ(vUv + vec2(0.0, -texel.y));

      float dzX = abs(zR - zL);
      float dzY = abs(zU - zD);
      float relDepthEdge = (dzX + dzY) / max(zC * 0.12, 0.25);
      float depthEdge = smoothstep(0.45, 1.55, relDepthEdge) * uDepthStrength;

      // Subtle luminance-edge crease detection for stylized cel-shaded interior rock planes
      float lL = getLuma(vUv + vec2(-texel.x, 0.0));
      float lR = getLuma(vUv + vec2( texel.x, 0.0));
      float lU = getLuma(vUv + vec2(0.0,  texel.y));
      float lD = getLuma(vUv + vec2(0.0, -texel.y));
      float lumaGrad = abs(lR - lL) + abs(lU - lD);
      float lumaEdge = smoothstep(0.18, 0.48, lumaGrad) * uLumaStrength;

      float edge = clamp(max(depthEdge, lumaEdge) * distFade, 0.0, 0.48);

      // Tint outline relative to underlying hue darkened toward cool indigo-violet (Genshin-style ink)
      vec3 ink = mix(uOutlineColor * 0.65, base.rgb * uOutlineColor * 1.15, 0.55);
      gl_FragColor = vec4(mix(base.rgb, ink, edge), base.a);
    }
  `,
};

class DepthAwareOutlinePass extends ShaderPass {
  private readonly camera: THREE.PerspectiveCamera;

  constructor(camera: THREE.PerspectiveCamera) {
    super(ScreenSpaceOutlineShader);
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
  private outlinePass: DepthAwareOutlinePass;
  private bloomPass: UnrealBloomPass;
  private smaaPass: SMAAPass;
  private outputPass: OutputPass;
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
    // when DepthAwareOutlinePass samples readBuffer.depthTexture while writing to writeBuffer.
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
    this.outlinePass = new DepthAwareOutlinePass(camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.14, 0.36, 1.05);
    this.smaaPass = new SMAAPass();
    this.outputPass = new OutputPass();
    this.fxaaPass = new ShaderPass(FXAAShader);

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.outlinePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.smaaPass);
    this.composer.addPass(this.outputPass);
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
    this.outlinePass.enabled = useComposer;
    this.bloomPass.enabled = useComposer;
    this.bloomPass.strength = tier === 'high' ? 0.14 : 0.11;
    this.bloomPass.threshold = 1.05;
    this.bloomPass.radius = 0.36;
    this.smaaPass.enabled = tier === 'high';
    this.outputPass.enabled = useComposer;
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
    return {
      enabled: this.tier !== 'low',
      tier: this.tier,
      aces: this.renderer.toneMapping === THREE.ACESFilmicToneMapping,
      bloom: this.tier !== 'low' && this.bloomPass.enabled,
      outline: this.tier !== 'low' && this.outlinePass.enabled,
      aa: this.tier === 'high' ? 'smaa' : this.tier === 'medium' ? 'fxaa' : 'msaa',
      dprCap: this.getDprCap(),
      shadowMapSize: this.getShadowMapSize(),
      lodScale: this.getLodScale(),
    };
  }
}
