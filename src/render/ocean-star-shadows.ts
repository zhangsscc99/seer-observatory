import * as THREE from 'three';
import { INSTANCE_PASS_LAYER, InstanceView } from './assets/ocean-star/instanceVisibility.ts';

export const NEAR_SHADOW_SIZE = 4096;
const FAR_SHADOW_SIZE = 2048;
const NEAR_DISTANCE = 40;
const BLEND_END = 48;
const FRUSTUM_SIDES = [-1, 1];

export const ShadowCascadeBlend = /* glsl */ `
  float farShadowWeight(float distanceToEye) {
    return smoothstep(${NEAR_DISTANCE}.0, ${BLEND_END}.0, distanceToEye);
  }
`;

function installShadowSampling(): void {
  // The scene's two shadow-casting directional lights share one sun. Three's native light
  // uniforms carry both depth maps, including for terrain and streamed GLTF materials.
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (chunk.includes('osFarWeight')) return;
  const lookup = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )';
  const attenuation = `directLight.color *= ( directLight.visible && receiveShadow ) ? ${lookup} : 1.0;`;
  THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll(
    'directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ]',
    'directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS == 2 ? 1 : NUM_DIR_LIGHT_SHADOWS ]',
  );
  THREE.ShaderChunk.shadowmask_pars_fragment = THREE.ShaderChunk.shadowmask_pars_fragment.replace(
    'directionalShadowMap[ i ]',
    'directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS == 2 ? 0 : UNROLLED_LOOP_INDEX ]',
  );
  const firstLight = chunk.indexOf('directionalLight = directionalLights[ i ];');
  const lastLight = chunk.indexOf('#pragma unroll_loop_end', firstLight);
  const directionalLoop = chunk.slice(firstLight, lastLight);
  THREE.ShaderChunk.lights_fragment_begin = chunk.replace(directionalLoop, directionalLoop.replace(attenuation, /* glsl */ `
    #if NUM_DIR_LIGHT_SHADOWS == 2
      if (directLight.visible && receiveShadow) {
        float osFarWeight = smoothstep(${NEAR_DISTANCE}.0, ${BLEND_END}.0, length(vViewPosition));
        float visibility = 1.0;
        if (osFarWeight < 1.0) visibility = ${lookup};
        if (osFarWeight > 0.0) {
          DirectionalLightShadow farShadow = directionalLightShadows[1];
          vec4 farCoord = vDirectionalShadowCoord[1];
          float farVisibility = 1.0;
          if (all(greaterThanEqual(farCoord.xy, vec2(0.5)))) {
            // Both cascades occupy the same depth atlas. Keep the PCF taps inside the far tile.
            farCoord.xy = max(farCoord.xy, vec2(0.5) + 4.0 / directionalLightShadow.shadowMapSize);
            farVisibility = getShadow(directionalShadowMap[0], directionalLightShadow.shadowMapSize,
              farShadow.shadowIntensity, farShadow.shadowBias, farShadow.shadowRadius, farCoord);
          }
          visibility = mix(visibility, farVisibility, osFarWeight);
        }
        directLight.color *= visibility;
      }
    #else
      ${attenuation}
    #endif
  `).replace('directionalLight =', /* glsl */ `
    #if NUM_DIR_LIGHT_SHADOWS != 2 || UNROLLED_LOOP_INDEX != 1
    directionalLight =
  `).replace(/(\n\s*}\s*)$/, '\n    #endif$1'));
}

function createShadowTarget(size: number): THREE.WebGLRenderTarget {
  const depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depthTexture.compareFunction = THREE.LessEqualCompare;
  depthTexture.minFilter = THREE.LinearFilter;
  depthTexture.magFilter = THREE.LinearFilter;
  // Native PCF samples depth; a single-channel color attachment keeps the framebuffer lean.
  return new THREE.WebGLRenderTarget(size, size, {
    format: THREE.RedFormat,
    depthTexture,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
}

export class OceanStarShadows {
  readonly nearView = new InstanceView();
  readonly farView = new InstanceView();
  readonly farLight: THREE.DirectionalLight;
  private readonly cropCamera = new THREE.OrthographicCamera();
  private readonly projectedEye = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  private readonly footprint = new THREE.Box2();
  private readonly cornerUv = new THREE.Vector2();
  private readonly nearViewport = new THREE.Vector4(0, 0, 1, 1);
  private readonly nearScissor = new THREE.Vector4();
  private readonly farViewport = new THREE.Vector4(1, 1, 1, 1);
  private readonly farFrame = new THREE.Vector2(2, 2);
  private readonly nearTransform = new THREE.Matrix4();
  private readonly nearGrid = new THREE.Matrix4();
  private readonly farTransform = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 1, 0,
    0, 0, 0, 1,
  );
  private cameraRevision = -1;

  constructor(readonly nearLight: THREE.DirectionalLight) {
    installShadowSampling();
    this.farLight = nearLight.clone();
    this.farLight.name = 'ocean-star-sun-shadow-far';
    this.farLight.intensity = 0;
    this.farLight.target = nearLight.target;
    this.farLight.shadow.camera.layers.set(INSTANCE_PASS_LAYER.shadowFar);
    this.farLight.shadow.mapSize.set(FAR_SHADOW_SIZE, FAR_SHADOW_SIZE);
    this.farLight.shadow.radius = nearLight.shadow.radius * FAR_SHADOW_SIZE / NEAR_SHADOW_SIZE;
    this.farLight.shadow.autoUpdate = false;
    this.farLight.shadow.needsUpdate = true;
    const near = nearLight.shadow;
    const far = this.farLight.shadow;
    const updateNear = near.updateMatrices.bind(near);
    const updateFar = far.updateMatrices.bind(far);
    near.getFrustum = () => this.nearView.frustum;
    near.getViewport = () => this.nearViewport;
    far.getFrameExtents = () => this.farFrame;
    far.getViewport = () => this.farViewport;
    near.updateMatrices = (light) => {
      updateNear(light);
      this.nearGrid.copy(near.matrix);
      near.matrix.premultiply(this.nearTransform);
      near.map!.scissor.copy(this.nearScissor);
    };
    far.updateMatrices = (light) => {
      updateFar(light);
      far.matrix.premultiply(this.farTransform);
      const size = far.mapSize.x;
      far.map!.scissor.set(size, size, size, size);
    };
  }

  configure(renderer: THREE.WebGLRenderer, enabled: boolean): void {
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.enabled = enabled;
    this.nearLight.castShadow = enabled;
    this.farLight.castShadow = enabled;
    if (!enabled) return;
    const near = this.nearLight.shadow;
    const far = this.farLight.shadow;
    if (!near.map) {
      const size = Math.min(NEAR_SHADOW_SIZE, renderer.capabilities.maxTextureSize);
      near.mapSize.set(size, size);
      far.mapSize.set(size / 2, size / 2);
      near.map = createShadowTarget(size);
      near.map.scissorTest = true;
      far.map = near.map;
    }
    this.farLight.shadow.needsUpdate = true;
  }

  prepare(camera: THREE.PerspectiveCamera, revision: number): void {
    if (this.cameraRevision === revision) return;
    this.cameraRevision = revision;
    const near = this.nearLight.shadow;
    const far = this.farLight.shadow;
    this.nearLight.updateWorldMatrix(true, false);
    this.farLight.updateWorldMatrix(true, false);
    this.nearLight.target.updateWorldMatrix(true, false);
    far.updateMatrices(this.farLight);
    this.farView.set(far.camera, far.mapSize.x, far.mapSize.y);

    // Keep the original world-to-shadow texel grid. Scissor the high-resolution writes
    // and cull casters outside the light-space footprint of the near receivers.
    const map = near.map!;
    const size = map.width;
    // Project the 48 m receiver frustum into light space. Casters can be outside
    // the eye frustum as long as their shadows reach its light-space footprint.
    near.updateMatrices(this.nearLight);
    const center = this.projectedEye.copy(camera.position).applyMatrix4(this.nearGrid);
    this.footprint.makeEmpty().expandByPoint(this.cornerUv.set(center.x, center.y));
    const projection = camera.projectionMatrix.elements;
    for (const x of FRUSTUM_SIDES) {
      for (const y of FRUSTUM_SIDES) {
        this.corner.set(
          (x + projection[8]) * BLEND_END / projection[0],
          (y + projection[9]) * BLEND_END / projection[5],
          -BLEND_END,
        ).applyMatrix4(camera.matrixWorld).applyMatrix4(this.nearGrid);
        this.footprint.expandByPoint(this.cornerUv.set(this.corner.x, this.corner.y));
      }
    }
    const { min, max } = this.footprint;
    const radius = BLEND_END / (near.camera.right - near.camera.left);
    const pad = 8;
    const x0 = THREE.MathUtils.clamp(Math.floor(Math.max(min.x, center.x - radius) * size) - pad, 0, size - 1);
    const y0 = THREE.MathUtils.clamp(Math.floor(Math.max(min.y, center.y - radius) * size) - pad, 0, size - 1);
    const x1 = THREE.MathUtils.clamp(Math.ceil(Math.min(max.x, center.x + radius) * size) + pad, x0 + 1, size);
    const y1 = THREE.MathUtils.clamp(Math.ceil(Math.min(max.y, center.y + radius) * size) + pad, y0 + 1, size);
    this.nearScissor.set(0, 0, x1 - x0, y1 - y0);
    this.nearViewport.set(-x0 / size, -y0 / size, 1, 1);
    this.nearTransform.makeTranslation(this.nearViewport.x, this.nearViewport.y, 0);
    near.matrix.multiplyMatrices(this.nearTransform, this.nearGrid);
    map.scissor.copy(this.nearScissor);
    this.cropCamera.copy(near.camera, false);
    this.cropCamera.setViewOffset(size, size, x0, size - y1, x1 - x0, y1 - y0);
    this.nearView.set(this.cropCamera, x1 - x0, y1 - y0);
  }

  invalidateFar(): void {
    this.farLight.shadow.needsUpdate = true;
  }

  getStatus() {
    const { shadow: near } = this.nearLight;
    const { shadow: far } = this.farLight;
    return {
      enabled: this.nearLight.castShadow,
      near: { size: near.map?.width ?? 0, maxDistance: NEAR_DISTANCE },
      far: { size: far.map ? far.mapSize.x : 0, blendEnd: BLEND_END },
    };
  }
}
