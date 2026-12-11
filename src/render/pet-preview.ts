import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import beierUrl from '../../assets-src/models/pets/beier.glb?url';
import yanhuohouUrl from '../../assets-src/models/pets/yanhuohou.glb?url';
import type { PetId } from '../game/inventory.ts';

const modelUrls: Record<PetId, string> = { yanhuohou: yanhuohouUrl, beier: beierUrl };
// Align the faces of the source meshes to the camera on +Z.
const frontYaw: Record<PetId, number> = { yanhuohou: -1.27, beier: -1.23 };

interface PreviewModel {
  root: THREE.Group;
  triangles: number;
}

export class PetPreview {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly pivot = new THREE.Group();
  private readonly platform = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private readonly models = new Map<PetId, Promise<PreviewModel>>();
  private readonly host: HTMLElement;
  private pet: PetId | null = null;
  private model: PreviewModel | null = null;
  private lastFrame: number | null = null;
  private elapsed = 0;
  private needsResize = true;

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
    new ResizeObserver(() => { this.needsResize = true; }).observe(host);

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
    this.scene.add(this.pivot, this.platform, key, fill, rim, ambient);
  }

  select(id: PetId): void {
    if (id === this.pet) return;
    this.pet = id;
    this.model = null;
    this.elapsed = 0;
    this.pause();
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
    this.lastFrame = null;
    this.needsResize = true;
  }

  render(now: number): void {
    if (!this.model || (this.lastFrame !== null && now - this.lastFrame < 1000 / 30)) return;
    if (this.needsResize) {
      const { clientWidth: width, clientHeight: height } = this.host;
      if (!width || !height) return;
      this.resize(width, height, Math.min(window.devicePixelRatio || 1, 1.5), 'stage');
      this.needsResize = false;
    }

    const dt = this.lastFrame === null ? 0 : Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.elapsed += dt;
    this.draw(this.model, 0.032 + Math.sin(this.elapsed * 1.7) * 0.009, true);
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
      this.needsResize = true;
      this.resize(canvas.width, canvas.height, 1, 'thumbnail');
      this.draw(model, 0, false);
      context.drawImage(this.renderer.domElement, 0, 0);
      canvas.dataset.preview = 'ready';
    } catch {
      // Keep the built-in front portrait and retry on the next visit.
    }
  }

  inspect() {
    if (!this.model || !this.pet || this.host.dataset.preview !== 'ready') return null;
    return {
      id: this.pet,
      source: modelUrls[this.pet],
      triangles: this.model.triangles,
      matrix: this.model.root.matrixWorld.toArray(),
      cameraDirection: this.camera.getWorldDirection(new THREE.Vector3()).toArray(),
    };
  }

  private resize(width: number, height: number, pixelRatio: number, framing: 'stage' | 'thumbnail'): void {
    const aspect = width / height;
    const cameraHeight = framing === 'stage' ? 0.71 : 0.86;
    const distance = (framing === 'stage' ? 4.1 : 3.85) / Math.min(1, aspect / 1.02);
    this.camera.aspect = aspect;
    this.camera.position.set(0, cameraHeight, distance);
    this.camera.lookAt(0, cameraHeight, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
  }

  private draw(model: PreviewModel, y: number, showPlatform: boolean): void {
    if (model.root.parent !== this.pivot) {
      this.pivot.clear();
      this.pivot.add(model.root);
    }
    this.pivot.position.y = y;
    this.platform.visible = showPlatform;
    this.renderer.render(this.scene, this.camera);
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
    const { scene: root } = await this.loader.loadAsync(modelUrls[id]);
    const bounds = new THREE.Box3().setFromObject(root, true);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    let triangles = 0;
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
    });
    if (!(size.y > 0) || !triangles) throw new Error('Pet GLB contains no visible mesh');
    const normalized = new THREE.Group();
    const scale = Math.min(1.70 / size.y, 1.81 / Math.hypot(size.x, size.z));
    root.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
    normalized.scale.setScalar(scale);
    normalized.rotation.y = frontYaw[id];
    normalized.add(root);
    return { root: normalized, triangles };
  }
}
