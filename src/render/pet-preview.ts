import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import beierUrl from '../../assets-src/models/pets/beier.glb?url';
import yanhuohouUrl from '../../assets-src/models/pets/yanhuohou.glb?url';
import type { PetId } from '../game/inventory.ts';

const modelUrls: Record<PetId, string> = { yanhuohou: yanhuohouUrl, beier: beierUrl };
// Align the faces of the source meshes to the camera on +Z.
const frontYaw: Record<PetId, number> = { yanhuohou: -1.27, beier: -1.23 };
const frameMargin = 0.10;
const yawPerPixel = THREE.MathUtils.degToRad(1.2);
const pitchPerPixel = THREE.MathUtils.degToRad(0.4);
const maxPitch = THREE.MathUtils.degToRad(25);

interface PreviewModel {
  root: THREE.Group;
  glb: THREE.Group;
  triangles: number;
  thumbnailOffset: THREE.Vector3;
}

function projectModel(root: THREE.Object3D, camera: THREE.Camera) {
  const bounds = new THREE.Box2();
  const vertex = new THREE.Vector3();
  const point = new THREE.Vector2();
  let floor = Infinity;
  root.traverseVisible((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (let i = 0; i < object.geometry.attributes.position.count; i++) {
      object.getVertexPosition(i, vertex).applyMatrix4(object.matrixWorld);
      floor = Math.min(floor, vertex.y);
      vertex.project(camera);
      bounds.expandByPoint(point.set(vertex.x, vertex.y));
    }
  });
  return { bounds, floor };
}

export class PetPreview {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly pivot = new THREE.Group();
  private readonly platform = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private readonly models = new Map<PetId, Promise<PreviewModel>>();
  private readonly drawingSize = new THREE.Vector2();
  private readonly host: HTMLElement;
  private pet: PetId | null = null;
  private model: PreviewModel | null = null;
  private needsDraw = true;
  private dpr = 0;
  private yaw = 0;
  private pitch = 0;
  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  private lastTap: { type: string; x: number; y: number; time: number } | null = null;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const canvas = this.renderer.domElement;
    canvas.className = 'inventory-stage-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    host.append(canvas);
    canvas.addEventListener('pointerdown', this.startDrag);
    canvas.addEventListener('pointermove', this.moveDrag);
    canvas.addEventListener('pointerup', this.endDrag);
    canvas.addEventListener('pointercancel', this.cancelDrag);
    canvas.addEventListener('lostpointercapture', this.cancelDrag);
    canvas.addEventListener('webglcontextrestored', () => { this.needsDraw = true; });

    const key = new THREE.DirectionalLight(0xffebd3, 2.75);
    key.position.set(-2.3, 4.2, 3.6);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    key.shadow.camera.left = key.shadow.camera.bottom = -1.75;
    key.shadow.camera.right = key.shadow.camera.top = 1.75;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 9;
    key.shadow.normalBias = 0.018;
    key.shadow.radius = 4;
    const fill = new THREE.DirectionalLight(0xbcdcff, 1.7);
    fill.position.set(3, 2.1, 1.8);
    const rim = new THREE.DirectionalLight(0xffd4a0, 2.2);
    rim.position.set(0.7, 2.3, -3.1);
    const ambient = new THREE.HemisphereLight(0xe2efff, 0x9a7c67, 1.9);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06, 1.12, 0.11, 64),
      new THREE.MeshStandardMaterial({ color: 0x283c45, roughness: 0.78, metalness: 0.24 }),
    );
    pedestal.position.y = -0.055;
    pedestal.receiveShadow = true;
    const inlay = new THREE.Mesh(
      new THREE.RingGeometry(1.005, 1.017, 64),
      new THREE.MeshBasicMaterial({ color: 0xc5c7b6, transparent: true, opacity: 0.62 }),
    );
    inlay.rotation.x = -Math.PI / 2;
    inlay.position.y = 0.002;
    this.platform.add(pedestal, inlay);
    this.platform.scale.set(0.82, 1, 0.5);
    this.scene.add(this.pivot, this.platform, key, fill, rim, ambient);
  }

  select(id: PetId): void {
    if (id === this.pet) return;
    this.pet = id;
    this.model = null;
    this.pivot.clear();
    this.resetPose();
    this.host.dataset.preview = 'loading';

    void this.modelFor(id).then((model) => {
      if (id === this.pet) this.model = model;
    }, () => {
      if (id !== this.pet) return;
      this.host.dataset.preview = 'unavailable';
      this.pet = null;
    });
  }

  pause(): void {
    this.needsDraw = true;
    this.stopDrag();
    this.lastTap = null;
  }

  resetPose(): void {
    this.yaw = this.pitch = 0;
    this.pause();
  }

  render(): void {
    if (!this.model) return;
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    const ratio = Math.min(dpr, 1.5);
    const size = this.renderer.getSize(this.drawingSize);
    const resize = this.dpr !== dpr || size.x !== width || size.y !== height || this.renderer.getPixelRatio() !== ratio;
    if (!resize && !this.needsDraw) return;
    if (resize) {
      this.renderer.setDrawingBufferSize(width, height, ratio);
      this.dpr = dpr;
    }
    this.draw(this.model, width, height, true);
    this.needsDraw = false;
    if (this.host.dataset.preview !== 'ready') this.host.dataset.preview = 'ready';
  }

  async renderThumbnail(id: PetId, canvas: HTMLCanvasElement): Promise<void> {
    if (canvas.dataset.preview === 'ready') return;
    try {
      const model = await this.modelFor(id);
      if (!canvas.getClientRects().length || canvas.dataset.preview === 'ready') return;
      const context = canvas.getContext('2d');
      if (!context) return;

      // Capture a still on the shared renderer while the stage is hidden.
      this.host.dataset.preview = 'loading';
      this.needsDraw = true;
      this.renderer.setDrawingBufferSize(canvas.width, canvas.height, 1);
      this.draw(model, canvas.width, canvas.height, false);
      context.drawImage(this.renderer.domElement, 0, 0);
      canvas.dataset.preview = 'ready';
    } catch {
      // Keep the built-in front portrait and retry on the next visit.
    }
  }

  inspect() {
    if (!this.model || !this.pet || this.host.dataset.preview !== 'ready') return null;
    const { min, max } = projectModel(this.model.root, this.camera).bounds;
    return {
      id: this.pet,
      source: modelUrls[this.pet],
      node: this.scene.getObjectById(this.model.glb.id)?.name,
      triangles: this.model.triangles,
      matrix: this.model.root.matrixWorld.toArray(),
      cameraDirection: this.camera.getWorldDirection(new THREE.Vector3()).toArray(),
      yaw: this.pivot.rotation.y,
      pitch: this.pivot.rotation.x,
      bounds: { left: (1 + min.x) / 2, right: (1 + max.x) / 2, top: (1 - max.y) / 2, bottom: (1 - min.y) / 2 },
    };
  }

  private startDrag = (event: PointerEvent): void => {
    if (!event.isPrimary || event.button !== 0 || this.drag) return;
    event.preventDefault();
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };

  private moveDrag = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.moved = true;
    this.yaw = THREE.MathUtils.euclideanModulo(this.yaw + dx * yawPerPixel + Math.PI, 2 * Math.PI) - Math.PI;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * pitchPerPixel, -maxPitch, maxPitch);
    this.needsDraw = true;
  };

  private endDrag = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    this.stopDrag();
    const previous = this.lastTap;
    if (drag.moved) {
      this.lastTap = null;
    } else if (previous?.type === event.pointerType && event.timeStamp - previous.time <= 350
      && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 16) {
      this.resetPose();
    } else {
      this.lastTap = { type: event.pointerType, x: event.clientX, y: event.clientY, time: event.timeStamp };
    }
  };

  private cancelDrag = (event: PointerEvent): void => {
    if (this.drag?.id !== event.pointerId) return;
    this.stopDrag();
    this.lastTap = null;
  };

  private stopDrag(): void {
    if (!this.drag) return;
    const { id } = this.drag;
    this.drag = null;
    const canvas = this.renderer.domElement;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  private draw(model: PreviewModel, width: number, height: number, stage: boolean): void {
    if (model.root.parent !== this.pivot) {
      this.pivot.clear();
      this.pivot.add(model.root);
    }
    const camera = this.camera;
    camera.aspect = width / height;
    camera.clearViewOffset();
    this.platform.visible = stage;
    if (stage) {
      this.pivot.position.set(0, 0, 0);
      this.pivot.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      this.pivot.updateMatrixWorld(true);
      camera.position.set(0, 0, 4.1);
      camera.updateMatrixWorld();
      const { bounds, floor } = projectModel(model.root, camera);
      const center = bounds.getCenter(new THREE.Vector2());
      const size = bounds.getSize(new THREE.Vector2());
      const span = Math.max(size.x, size.y) / (2 * (1 - 2 * frameMargin));
      // Fit the perspective projection around the silhouette at the current angle.
      camera.setViewOffset(width, height, width * (1 + center.x - span) / 2,
        height * (1 - center.y - span) / 2, width * span, height * span);
      this.platform.position.y = floor;
    } else {
      this.pivot.position.copy(model.thumbnailOffset);
      this.pivot.rotation.set(0, 0, 0);
      camera.position.set(0, 0.86, 3.85 / Math.min(1, camera.aspect / 1.02));
    }
    this.renderer.render(this.scene, camera);
  }

  private modelFor(id: PetId): Promise<PreviewModel> {
    let loading = this.models.get(id);
    if (!loading) {
      loading = this.load(id).catch((error: unknown) => {
        this.models.delete(id);
        throw error;
      });
      this.models.set(id, loading);
    }
    return loading;
  }

  private async load(id: PetId): Promise<PreviewModel> {
    const { scene: glb } = await this.loader.loadAsync(modelUrls[id]);
    glb.name = `inventory-preview-${id}`;
    const sourceBounds = new THREE.Box3().setFromObject(glb, true);
    const size = sourceBounds.getSize(new THREE.Vector3());
    const groundCenter = sourceBounds.getCenter(new THREE.Vector3());
    groundCenter.y = sourceBounds.min.y;
    const root = new THREE.Group();
    root.rotation.y = frontYaw[id];
    root.add(glb);
    const bounds = new THREE.Box3().setFromObject(root, true);
    const center = bounds.getCenter(new THREE.Vector3());
    let triangles = 0;
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
    });
    if (!(size.y > 0) || !triangles) throw new Error('Pet GLB contains no visible mesh');
    const scale = Math.min(1.70 / size.y, 1.81 / Math.hypot(size.x, size.z));
    root.position.copy(center).multiplyScalar(-scale);
    root.scale.setScalar(scale);
    // The codex keeps its original floor-based framing.
    const thumbnailOffset = center.sub(groundCenter.applyQuaternion(root.quaternion)).multiplyScalar(scale);
    return { root, glb, triangles, thumbnailOffset };
  }
}
