import * as THREE from 'three';
import { PET_SPECIES } from '../game/inventory.ts';

const COMPANION_NAME = PET_SPECIES.yanhuohou.name;
const TILE_HEIGHT = 84;
const ATLAS_WIDTH = 256;
const FONT_SIZE = 58;
const FONT = `700 ${FONT_SIZE}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
const FADE_NEAR = 4.5;
const FADE_FAR = 11;

function drawName(ctx: CanvasRenderingContext2D, name: string, index: number, width: number): void {
  ctx.clearRect(0, index * TILE_HEIGHT, ATLAS_WIDTH, TILE_HEIGHT);
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#091522';
  ctx.fillStyle = '#fcfbf3';
  const { actualBoundingBoxAscent, actualBoundingBoxDescent } = ctx.measureText(name);
  const y = index * TILE_HEIGHT + (TILE_HEIGHT + actualBoundingBoxAscent - actualBoundingBoxDescent) * 0.5;
  ctx.strokeText(name, width * 0.5, y, width - 16);
  ctx.fillText(name, width * 0.5, y, width - 16);
}

type PetBody = THREE.Mesh<THREE.BufferGeometry>;
type WildLabels = { readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry>; readonly name: string };
type Label = { readonly body: PetBody; readonly tile: number; readonly wild?: WildLabels; readonly slot?: number };

/** Camera-facing text composited in one draw and masked by scene depth. */
export class OceanStarPetNames {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly names: string[];
  private readonly atlas: THREE.CanvasTexture;
  private readonly labels: Label[];
  private readonly widths: number[];
  private readonly scene = new THREE.Scene();
  private readonly occlusion: THREE.InstancedBufferAttribute;
  private readonly opacity: THREE.InstancedBufferAttribute;
  private readonly transform = new THREE.Matrix4();
  private readonly instance = new THREE.Matrix4();
  private readonly center = new THREE.Vector3();
  private readonly head = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly outputSize = new THREE.Vector2();
  private participant?: { school: WildLabels['mesh']; body: PetBody };

  constructor(private readonly companion: PetBody, private readonly wilds: readonly WildLabels[]) {
    const tileNames = [COMPANION_NAME, ...wilds.map(({ name }) => name)];
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_WIDTH;
    canvas.height = TILE_HEIGHT * tileNames.length;
    const ctx = canvas.getContext('2d')!;
    ctx.font = FONT;
    this.widths = tileNames.map((name, tile) => {
      const width = Math.min(ATLAS_WIDTH, [...name].length * FONT_SIZE + 28);
      drawName(ctx, name, tile, width);
      return width;
    });
    this.atlas = new THREE.CanvasTexture(canvas);
    this.atlas.colorSpace = THREE.SRGBColorSpace;
    this.labels = [{ body: companion, tile: 0 }, ...wilds.flatMap((wild, index) =>
      Array.from({ length: wild.mesh.instanceMatrix.count }, (_, slot) => ({ body: wild.mesh, tile: index + 1, wild, slot })))];
    this.names = this.labels.map(({ tile }) => tileNames[tile]);
    const geometry = new THREE.PlaneGeometry(1, 1);
    const tiles = this.labels.flatMap(({ tile }) => [this.widths[tile] / ATLAS_WIDTH, 1 - (tile + 1) / tileNames.length]);
    geometry.setAttribute('atlasTile', new THREE.InstancedBufferAttribute(new Float32Array(tiles), 2));
    this.occlusion = new THREE.InstancedBufferAttribute(new Float32Array(this.names.length * 4), 4);
    this.occlusion.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('petOcclusion', this.occlusion);
    this.opacity = new THREE.InstancedBufferAttribute(new Float32Array(this.names.length), 1);
    this.opacity.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('petOpacity', this.opacity);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: this.atlas },
        uTileHeight: { value: 1 / tileNames.length },
        uDepth: { value: null },
        uHasDepth: { value: false },
        uOutputSize: { value: this.outputSize },
        uCameraRange: { value: new THREE.Vector2() },
      },
      vertexShader: /* glsl */ `
        uniform float uTileHeight;
        attribute vec2 atlasTile;
        attribute vec4 petOcclusion;
        attribute float petOpacity;
        varying vec2 vAtlasUv;
        varying vec3 vPetDepth;
        varying float vOpacity;
        void main() {
          vAtlasUv = vec2(uv.x * atlasTile.x, uv.y * uTileHeight + atlasTile.y);
          vPetDepth = petOcclusion.xyz;
          vOpacity = petOpacity;
          gl_Position = petOcclusion.w > 0.5
            ? projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0)
            : vec4(2.0, 2.0, 2.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D uAtlas;
        uniform sampler2D uDepth;
        uniform bool uHasDepth;
        uniform vec2 uOutputSize;
        uniform vec2 uCameraRange;
        varying vec2 vAtlasUv;
        varying vec3 vPetDepth;
        varying float vOpacity;
        float distanceAt(float depth) {
          return -perspectiveDepthToViewZ(depth, uCameraRange.x, uCameraRange.y);
        }
        void main() {
          if (uHasDepth) {
            float sceneDistance = distanceAt(texture2D(uDepth, gl_FragCoord.xy / uOutputSize).r);
            float bodyOccluder = distanceAt(texture2D(uDepth, vPetDepth.xy).r);
            if (distanceAt(gl_FragCoord.z) > sceneDistance + 0.045 || distanceAt(vPetDepth.z) > bodyOccluder + 0.085) discard;
          }
          gl_FragColor = texture2D(uAtlas, vAtlasUv);
          gl_FragColor.a *= vOpacity;
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, this.names.length);
    this.mesh.name = 'pet-nameplates';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.mesh);
  }

  setCompanionName(name: string): void {
    if (name === this.names[0]) return;
    const ctx = (this.atlas.image as HTMLCanvasElement).getContext('2d')!;
    ctx.font = FONT;
    const width = name === COMPANION_NAME ? 3 * FONT_SIZE + 28 : Math.min(ATLAS_WIDTH, Math.ceil(ctx.measureText(name).width + 28));
    this.widths[0] = width;
    drawName(ctx, name, 0, width);
    this.atlas.needsUpdate = true;
    this.names[0] = name;
    const tiles = this.mesh.geometry.getAttribute('atlasTile');
    tiles.setX(0, width / ATLAS_WIDTH);
    tiles.needsUpdate = true;
  }

  setBattleParticipant(school?: WildLabels['mesh'], body?: PetBody): void {
    this.participant = school && body ? { school, body } : undefined;
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture | null, battle = false) {
    const empty = { calls: 0, triangles: 0 };
    if (!this.companion.parent?.visible || !this.companion.parent.parent?.visible) return empty;
    const participant = battle ? this.participant : undefined;
    const fishCompanion = battle && this.companion.geometry.userData.petHead;
    if (battle && !fishCompanion && !participant?.body.visible) return empty;

    renderer.getDrawingBufferSize(this.outputSize);
    const viewportHeight = renderer.domElement.clientHeight || this.outputSize.y;
    camera.updateMatrixWorld();
    camera.getWorldQuaternion(this.rotation);
    this.companion.updateWorldMatrix(true, false);
    for (const { mesh } of this.wilds) mesh.updateWorldMatrix(true, false);
    participant?.body.updateWorldMatrix(true, false);

    let visible = 0;
    for (let index = 0; index < this.names.length; index++) {
      const { body: source, tile, wild, slot = 0 } = this.labels[index];
      this.occlusion.setW(index, 0);
      if (battle && (wild ? wild.mesh !== participant?.school || slot !== 0 : !fishCompanion)) continue;
      const body = wild && participant ? participant.body : source;
      if (!body.visible || (!participant && wild && slot >= wild.mesh.count)) continue;
      this.transform.copy(body.matrixWorld);
      if (wild && !participant) {
        wild.mesh.getMatrixAt(slot, this.instance);
        this.transform.multiply(this.instance);
      }

      const { min, max } = body.geometry.boundingBox!;
      this.center.set(0, max.y * 0.54, 0).applyMatrix4(this.transform).project(camera);
      if (Math.abs(this.center.x) > 1.05 || Math.abs(this.center.y) > 1.05 || this.center.z <= -1 || this.center.z >= 1) continue;
      const headAnchor = body.geometry.userData.petHead as THREE.Vector3 | undefined;
      if (headAnchor) this.head.copy(headAnchor);
      else this.head.set(0, max.y, 0);
      this.head.applyMatrix4(this.transform).applyMatrix4(camera.matrixWorldInverse);
      const distance = -this.head.z;
      if (distance <= camera.near || distance > 26) continue;
      this.head.applyMatrix4(camera.projectionMatrix);

      // Use the transformed silhouette envelope to keep the text above the model as the camera tilts.
      let top = -Infinity;
      let nearest = 1;
      for (let i = 0; i < 8; i++) {
        this.corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z);
        this.corner.applyMatrix4(this.transform).project(camera);
        top = Math.max(top, this.corner.y);
        nearest = Math.min(nearest, this.corner.z);
      }

      const pixels = THREE.MathUtils.clamp(26 - 0.65 * distance, 17, 25);
      const heightNdc = 2 * pixels / viewportHeight;
      const ratio = this.widths[tile] / TILE_HEIGHT;
      const halfWidthNdc = heightNdc * ratio / camera.aspect * 0.5;
      const leftEdge = -0.985 + halfWidthNdc;
      const rightEdge = 0.985 - halfWidthNdc;
      this.head.x = THREE.MathUtils.clamp(this.head.x, leftEdge, rightEdge);
      this.head.y = top + heightNdc * 0.5 + 6 / viewportHeight;
      if (this.head.y + heightNdc * 0.5 > 1 || this.head.y < -1) continue;
      this.head.unproject(camera);
      const height = heightNdc * distance / camera.projectionMatrix.elements[5];
      this.scale.set(height * ratio, height, 1);
      this.instance.compose(this.head, this.rotation, this.scale);
      this.mesh.setMatrixAt(index, this.instance);
      this.occlusion.setXYZW(index, this.center.x * 0.5 + 0.5, this.center.y * 0.5 + 0.5, nearest * 0.5 + 0.5, 1);
      this.opacity.setX(index, THREE.MathUtils.lerp(1, 0.60, THREE.MathUtils.smoothstep(distance, FADE_NEAR, FADE_FAR)));
      visible++;
    }
    if (!visible) return empty;

    this.occlusion.needsUpdate = true;
    this.opacity.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.material.uniforms.uDepth.value = depth;
    this.mesh.material.uniforms.uHasDepth.value = depth !== null;
    this.mesh.material.uniforms.uCameraRange.value.set(camera.near, camera.far);
    const autoClear = renderer.autoClear;
    const { calls, triangles } = renderer.info.render;
    try {
      renderer.autoClear = false;
      renderer.render(this.scene, camera);
      return {
        calls: renderer.info.render.calls - (renderer.info.autoReset ? 0 : calls),
        triangles: renderer.info.render.triangles - (renderer.info.autoReset ? 0 : triangles),
      };
    } finally {
      renderer.autoClear = autoClear;
    }
  }
}
