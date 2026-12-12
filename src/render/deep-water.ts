import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OCEAN_STAR } from '../game/ocean-star.ts';
import { HEIGHT_FOG_DEFAULTS } from './assets/ocean-star/fogRig.ts';
import { SurfaceSwell } from './assets/ocean-star/surface-optics.ts';
import type { QualityTier } from './quality.ts';

export const DEEP_WATER_LOOK = {
  ambientScale: 0.76,
  visibilityScale: 0.96,
  fogColor: 0x155694,
  surfaceColor: 0x43cef3,
  moteSize: 0.155,
  moteColor: 0xb6d8f2,
  bubbleSizeScale: 0.71,
  bubbleRiseScale: 0.47,
  bubbleTint: 0xc5e6ff,
  bloomThreshold: 0.14,
  bloomRadius: 0.095,
  minBloomScale: 0.9,
} as const;

export const DEEP_WATER_QUALITY = {
  low: { shafts: 3, bloom: 0, samples: 4 },
  medium: { shafts: 5, bloom: 0.18, samples: 6 },
  high: { shafts: 8, bloom: 0.23, samples: 8 },
} as const satisfies Record<QualityTier, { shafts: number; bloom: number; samples: number }>;

export const DEEP_EMISSION_LAYER = 7;

const fullscreenVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export class DeepWaterPass extends Pass {
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(private readonly camera: THREE.PerspectiveCamera, sceneDepth: THREE.DepthTexture) {
    super();
    this.enabled = false;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: sceneDepth },
        uInverseProjection: { value: camera.projectionMatrixInverse },
        uCameraWorld: { value: camera.matrixWorld },
        uFogColor: { value: new THREE.Color(DEEP_WATER_LOOK.fogColor) },
        uSurfaceColor: { value: new THREE.Color(DEEP_WATER_LOOK.surfaceColor) },
        uVisibility: { value: HEIGHT_FOG_DEFAULTS.fogFarEnd * DEEP_WATER_LOOK.visibilityScale },
        uSurfaceY: { value: OCEAN_STAR.waterSurfaceY },
        uTime: { value: 0 },
      },
      vertexShader: fullscreenVertex,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform mat4 uInverseProjection;
        uniform mat4 uCameraWorld;
        uniform vec3 uFogColor;
        uniform vec3 uSurfaceColor;
        uniform float uVisibility;
        uniform float uSurfaceY;
        uniform float uTime;
        ${SurfaceSwell}

        void main() {
          vec3 radiance = texture2D(tDiffuse, vUv).rgb;
          float depth = texture2D(tDepth, vUv).r;
          vec4 view = uInverseProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec3 offset = mat3(uCameraWorld) * (view.xyz / view.w);
          vec3 eye = uCameraWorld[3].xyz;
          float distanceM = length(offset);
          vec3 direction = offset / max(distanceM, 0.001);
          float cameraDepth = max(0.0, uSurfaceY - eye.y);

          // Rays without a solid hit see the same pelagic water plus the live refracting surface.
          if (depth > 0.999999) {
            float up = smoothstep(-0.10, 0.45, direction.y);
            float surfaceDistance = cameraDepth / max(direction.y, 0.045);
            float surface = smoothstep(-0.015, 0.36, direction.y) * exp(-surfaceDistance * 0.0065);
            vec2 surfaceXZ = eye.xz + direction.xz * surfaceDistance;
            vec4 swell = oceanSwell(surfaceXZ, uTime);
            float crest = smoothstep(0.43, 0.73, swell.w) * surface;
            float ridge = (1.0 - smoothstep(0.016, 0.11, abs(swell.z - 0.06 + swell.x * 0.14))) * surface;
            float aperture = smoothstep(-0.10, 0.68, dot(direction, normalize(vec3(-0.12, 0.65, -0.75))));
            vec3 openWater = mix(uFogColor * 0.56, uSurfaceColor, up * (0.42 + aperture * 0.37));
            vec3 ceiling = radiance * vec3(0.42, 0.90, 1.03) * surface * (0.86 + aperture * 0.91);
            vec3 glow = vec3(0.073, 0.139, 0.155) * surface + vec3(0.058, 0.22, 0.29) * crest;
            gl_FragColor = vec4(openWater + ceiling + glow + vec3(0.045, 0.16, 0.19) * ridge, 1.0);
            return;
          }

          float objectDepth = max(0.0, cameraDepth - offset.y);
          float upperLight = exp(-objectDepth * 0.022);
          float pathLight = exp(-max(0.0, cameraDepth - offset.y * 0.5) * 0.047);
          // Visibility is the distance at which an object's contrast falls to five percent.
          float opticalDepth = 2.995732 * distanceM / uVisibility;
          vec3 transmittance = exp(-opticalDepth * vec3(1.17, 1.0, 0.92));
          float height = smoothstep(-18.0, 2.0, eye.y + offset.y);
          vec3 water = mix(uFogColor * (0.34 + 0.70 * pathLight + 0.12 * height), uSurfaceColor, pathLight * height * 0.38);
          water *= mix(vec3(0.82, 0.88, 1.16), vec3(0.96, 1.15, 1.07), height);
          vec3 filtered = radiance * (0.66 + 1.06 * upperLight) * vec3(0.94, 1.02, 1.03);
          gl_FragColor = vec4(mix(water, filtered, transmittance), 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  get visibility(): number { return this.material.uniforms.uVisibility.value; }
  set visibility(meters: number) { this.material.uniforms.uVisibility.value = meters; }
  setTimeSource(time: { value: number }): void { this.material.uniforms.uTime = time; }

  override render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    this.material.uniforms.tDiffuse.value = read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}

/** These uniforms are shared by the source meshes. The bloom pass owns their depth binding. */
export interface EmissionOcclusion {
  depth: { value: THREE.DepthTexture | null };
  size: { value: THREE.Vector2 };
  near: { value: number };
  far: { value: number };
  time: { value: number };
  visibility: { value: number };
}

export const deepWaterEmission = new WeakMap<THREE.Scene, EmissionOcclusion>();

export class OceanStarBloomPass extends UnrealBloomPass {
  private emissionTarget?: THREE.WebGLRenderTarget;
  private readonly previousClearColor = new THREE.Color();
  private readonly composite = new FullScreenQuad(this.blendMaterial);
  private occlusion?: EmissionOcclusion;

  setEmissionSource(source: EmissionOcclusion | undefined, sceneDepth: THREE.DepthTexture): void {
    this.occlusion = source;
    if (source) {
      source.depth.value = sceneDepth;
      this.emissionTarget ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    } else {
      this.emissionTarget?.dispose();
      this.emissionTarget = undefined;
    }
  }

  override setSize(width: number, height: number): void {
    super.setSize(width, height);
    this.emissionTarget?.setSize(width, height);
    this.occlusion?.size.value.set(width, height);
  }

  constructor(
    public scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    strength: number,
    radius: number,
    threshold: number,
  ) {
    super(new THREE.Vector2(1, 1), strength, radius, threshold);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    write: THREE.WebGLRenderTarget,
    read: THREE.WebGLRenderTarget,
    dt: number,
    maskActive: boolean,
  ): void {
    const source = this.emissionTarget;
    if (!source) {
      super.render(renderer, write, read, dt, maskActive);
      return;
    }

    const occlusion = this.occlusion!;
    occlusion.near.value = this.camera.near;
    occlusion.far.value = this.camera.far;

    const { background } = this.scene;
    const layerMask = this.camera.layers.mask;
    const shadowEnabled = renderer.shadowMap.enabled;
    const autoClear = renderer.autoClear;
    const clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.previousClearColor);
    try {
      this.scene.background = null;
      this.camera.layers.set(DEEP_EMISSION_LAYER);
      renderer.shadowMap.enabled = false;
      renderer.autoClear = false;
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(source);
      renderer.clear();
      renderer.render(this.scene, this.camera);
      super.render(renderer, write, source, dt, maskActive);
      renderer.setRenderTarget(read);
      this.composite.render(renderer);
    } finally {
      this.scene.background = background;
      this.camera.layers.mask = layerMask;
      renderer.shadowMap.enabled = shadowEnabled;
      renderer.autoClear = autoClear;
      renderer.setClearColor(this.previousClearColor, clearAlpha);
    }
  }

  override dispose(): void {
    this.emissionTarget?.dispose();
    this.composite.dispose();
    super.dispose();
  }
}
