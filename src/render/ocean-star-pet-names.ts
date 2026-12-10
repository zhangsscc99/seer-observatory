import * as THREE from 'three';

const NAMES = ['炎火猴', '贝尔'] as const;
const TILE_HEIGHT = 96;
const ATLAS_WIDTH = 256;
const TILE_WIDTHS = [232, 176] as const;
const ATLAS_HEIGHT = TILE_HEIGHT * NAMES.length;
const FONT = '700 49px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

function makeAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = ATLAS_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  NAMES.forEach((name, index) => {
    const y = index * TILE_HEIGHT;
    const width = TILE_WIDTHS[index];
    const accent = index === 0 ? '#f2c692' : '#afe8d9';
    ctx.beginPath();
    ctx.roundRect(5, y + 6, width - 10, TILE_HEIGHT - 12, 24);
    ctx.fillStyle = 'rgba(15, 27, 46, 0.94)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = accent;
    ctx.stroke();

    ctx.font = FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#081421';
    ctx.strokeText(name, width * 0.5, y + 50);
    ctx.fillStyle = index === 0 ? '#fff7e5' : '#eefff9';
    ctx.fillText(name, width * 0.5, y + 50);
  });
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  return atlas;
}

type PetBody = THREE.Mesh<THREE.BufferGeometry>;

/** One draw of camera-plane sprites, composited over the finished frame with scene depth. */
export class OceanStarPetNames {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly names: ReadonlyArray<typeof NAMES[number]>;
  private readonly scene = new THREE.Scene();
  private readonly occlusion: THREE.InstancedBufferAttribute;
  private readonly transform = new THREE.Matrix4();
  private readonly instance = new THREE.Matrix4();
  private readonly center = new THREE.Vector3();
  private readonly head = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly outputSize = new THREE.Vector2();

  constructor(private readonly companion: PetBody, private readonly wild: THREE.InstancedMesh<THREE.BufferGeometry>) {
    this.names = [NAMES[0], ...Array<typeof NAMES[1]>(wild.count).fill(NAMES[1])];
    const geometry = new THREE.PlaneGeometry(1, 1);
    const tiles = this.names.flatMap((_, i) => [TILE_WIDTHS[i === 0 ? 0 : 1] / ATLAS_WIDTH, i === 0 ? 0.5 : 0]);
    geometry.setAttribute('atlasTile', new THREE.InstancedBufferAttribute(new Float32Array(tiles), 2));
    this.occlusion = new THREE.InstancedBufferAttribute(new Float32Array(this.names.length * 4), 4);
    this.occlusion.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('petOcclusion', this.occlusion);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: makeAtlas() },
        uDepth: { value: null },
        uHasDepth: { value: false },
        uOutputSize: { value: this.outputSize },
        uCameraRange: { value: new THREE.Vector2() },
      },
      vertexShader: /* glsl */ `
        attribute vec2 atlasTile;
        attribute vec4 petOcclusion;
        varying vec2 vAtlasUv;
        varying vec3 vPetDepth;
        void main() {
          vAtlasUv = vec2(uv.x * atlasTile.x, uv.y * 0.5 + atlasTile.y);
          vPetDepth = petOcclusion.xyz;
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

  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture | null) {
    const empty = { calls: 0, triangles: 0 };
    if (!this.wild.parent?.visible || !this.wild.parent.parent?.visible) return empty;

    renderer.getDrawingBufferSize(this.outputSize);
    const viewportHeight = renderer.domElement.clientHeight || this.outputSize.y;
    camera.updateMatrixWorld();
    camera.getWorldQuaternion(this.rotation);
    this.companion.updateWorldMatrix(true, false);
    this.wild.updateWorldMatrix(true, false);

    let visible = 0;
    for (let index = 0; index < this.names.length; index++) {
      const isCompanion = index === 0;
      const body = isCompanion ? this.companion : this.wild;
      this.occlusion.setW(index, 0);
      if (!body.visible) continue;
      this.transform.copy(body.matrixWorld);
      if (!isCompanion) {
        this.wild.getMatrixAt(index - 1, this.instance);
        this.transform.multiply(this.instance);
      }

      const { min, max } = body.geometry.boundingBox!;
      this.center.set(0, max.y * 0.54, 0).applyMatrix4(this.transform).project(camera);
      if (Math.abs(this.center.x) > 1.05 || Math.abs(this.center.y) > 1.05 || this.center.z <= -1 || this.center.z >= 1) continue;
      this.head.set(0, max.y, 0).applyMatrix4(this.transform).applyMatrix4(camera.matrixWorldInverse);
      const distance = -this.head.z;
      if (distance <= camera.near || distance > 26) continue;
      this.head.applyMatrix4(camera.projectionMatrix);

      // Use the transformed silhouette envelope to keep the bottom of the plate above the model during camera pitch.
      let top = -Infinity;
      let nearest = 1;
      for (let i = 0; i < 8; i++) {
        this.corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z);
        this.corner.applyMatrix4(this.transform).project(camera);
        top = Math.max(top, this.corner.y);
        nearest = Math.min(nearest, this.corner.z);
      }

      const pixels = THREE.MathUtils.clamp(31 - 0.9 * distance, 19, 29);
      const heightNdc = 2 * pixels / viewportHeight;
      const ratio = TILE_WIDTHS[isCompanion ? 0 : 1] / TILE_HEIGHT;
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
      visible++;
    }
    if (!visible) return empty;

    this.occlusion.needsUpdate = true;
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
