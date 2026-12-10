import * as THREE from 'three';
import {
  horizontalDistanceToBounds,
  OCEAN_STAR_STREAM_DEFAULTS,
  streamRetryDelay,
  type Bounds3,
  type OceanStarStreamConfig,
  type StreamLod,
} from '../../../game/ocean-star-streaming.ts';
import { oceanStarAssetQueueStats } from './asset-queue.ts';
import type { InstanceView } from './instanceVisibility.ts';
import { createStreamFadeMaterials, type FadeMaterials } from './stream-fade.ts';

interface StreamViews {
  main: InstanceView;
  reflection?: InstanceView;
  shadow?: InstanceView;
}

export type StreamCollision = 'heightfield' | 'solid' | 'none';

export interface StreamMaterialDependency {
  name: string;
  textures: readonly string[];
}

export interface StreamAssetInfo {
  url: string | null;
  bytes: number;
  hash?: string;
  lod: StreamLod | 'base';
  resident: boolean;
  material: StreamMaterialDependency;
}

export interface StreamManifestEntry {
  id: string;
  kind: 'terrain' | 'landmark' | 'prop' | 'backdrop';
  bounds: Bounds3;
  collision: StreamCollision;
  camera: boolean;
  reflection: boolean;
  shadow: boolean;
  levels: readonly StreamAssetInfo[];
}

export interface DecodedStreamGeometry {
  assemble: () => THREE.BufferGeometry;
  discard?: () => void;
}

export interface StreamSource {
  key: string;
  url: string | null;
  hash?: string;
  bytes: number;
  triangles: number;
  load: (signal: AbortSignal) => Promise<DecodedStreamGeometry>;
}

interface Resource {
  source: StreamSource;
  version: number;
  abort?: AbortController;
  decoded?: DecodedStreamGeometry;
  geometry?: THREE.BufferGeometry;
  refs: number;
  disposals: number;
  failures: number;
  retryAt: number;
  priority: number;
}

interface Level {
  lod: StreamLod;
  resource: Resource;
  pinned: boolean;
  held: boolean;
  unloadAt?: number;
  lastUsed: number;
}

type StreamMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;

interface Slot {
  info: StreamManifestEntry;
  box: THREE.Box3;
  mesh: StreamMesh;
  material: THREE.MeshToonMaterial;
  textures: readonly THREE.Texture[];
  base: THREE.BufferGeometry;
  levels: Level[];
  selected: () => StreamLod;
  displayed?: Level;
  priority: number;
  referenced: boolean;
  distance: number;
}

interface Fade {
  slot: Slot;
  to?: Level;
  twin: StreamMesh;
  materials: FadeMaterials;
  started: number;
  direction: 1 | -1;
  frustumCulled: boolean;
}

type Disposable = THREE.BufferGeometry | THREE.Texture | THREE.Material;

class ResourceReferences {
  private readonly counts = new Map<Disposable, number>();

  retain(resource: Disposable): void {
    this.counts.set(resource, (this.counts.get(resource) ?? 0) + 1);
  }

  release(resource: Disposable): number {
    const next = (this.counts.get(resource) ?? 1) - 1;
    if (next === 0) {
      this.counts.delete(resource);
      resource.dispose();
    } else {
      this.counts.set(resource, next);
    }
    return next;
  }

}

export function geometryBounds(box: THREE.Box3): Bounds3 {
  return [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z];
}

export function materialTextureBindings(material: THREE.Material): THREE.Texture[] {
  return Object.values(material).filter((val): val is THREE.Texture => Boolean(val?.isTexture));
}

function visibleInHierarchy(object: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node && node !== root; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

export class OceanStarStreaming {
  private readonly manifest = new Map<string, StreamManifestEntry>();
  private readonly resources = new Map<string, Resource>();
  private readonly slots: Slot[] = [];
  private readonly refs = new ResourceReferences();
  private readonly fadeMaterials = new Map<THREE.Material, FadeMaterials>();
  private readonly scene: THREE.Object3D;
  private readonly shadowBox = new THREE.Box3();
  private readonly shadowEnd = new THREE.Vector3();
  private readonly bootCamera = new THREE.Vector3();
  private readonly bootDirection = new THREE.Quaternion();
  private readonly bootPlayer = new THREE.Vector2();
  private readonly warmTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly warmScene = new THREE.Scene();
  private readonly warmCamera = new THREE.Camera();
  private readonly emptyGeometry = new THREE.BufferGeometry();
  private readonly warmMesh = new THREE.Mesh(this.emptyGeometry, new THREE.MeshBasicMaterial());
  private limits: OceanStarStreamConfig;
  private limitVisibleDetail = false;
  private fade?: Fade;
  shadowRevision = 0;
  private awake = false;
  private bootReady = false;
  private bootGeometry = 0;
  private trianglesThisFrame = 0;
  private peakTriangles = 0;
  private peakCpuMs = 0;
  private cpuOverruns = 0;
  private transitions = 0;
  private uploads = 0;
  private cancelled = 0;
  private stale = 0;
  private failures = 0;
  private unloads = 0;
  private lastRelease?: { key: string; references: number; geometryReferences: number };

  constructor(scene: THREE.Object3D, config: OceanStarStreamConfig = OCEAN_STAR_STREAM_DEFAULTS) {
    this.scene = scene;
    this.limits = config;
    if (config.fadeMs < 250 || config.fadeMs > 400) throw new RangeError('Ocean Star fade must be 250–400 ms');
    this.warmMesh.frustumCulled = false;
    this.warmScene.add(this.warmMesh);
  }

  setRadii(radii: OceanStarStreamConfig['radii'], limitVisibleDetail: boolean): void {
    if (this.limits.radii === radii && this.limitVisibleDetail === limitVisibleDetail) return;
    this.limits = { ...this.limits, radii };
    this.limitVisibleDetail = limitVisibleDetail;
    if (this.bootReady) this.awake = true;
  }

  addResident(info: StreamManifestEntry): void {
    this.manifest.set(info.id, info);
  }

  register(
    info: Omit<StreamManifestEntry, 'levels'>,
    mesh: StreamMesh,
    base: Omit<StreamAssetInfo, 'lod' | 'resident'>,
    sources: ReadonlyArray<{ lod: StreamLod; source: StreamSource; pinned?: boolean }>,
    selected: () => StreamLod,
    textures = materialTextureBindings(mesh.material),
  ): void {
    const entry: StreamManifestEntry = {
      ...info,
      levels: [
        { ...base, lod: 'base', resident: true },
        ...sources.map(({ lod, source, pinned }) => ({
          lod,
          url: source.url,
          bytes: source.bytes,
          resident: Boolean(pinned),
          material: base.material,
          hash: source.hash,
        })),
      ],
    };
    const levels = sources.map(({ lod, source, pinned }): Level => {
      if (source.bytes > this.limits.maxGeometryBytes || source.triangles > this.limits.maxNewTriangles) {
        throw new RangeError(`Ocean Star geometry exceeds the per-chunk budget: ${source.key}`);
      }
      const key = source.hash ?? source.key;
      let resource = this.resources.get(key);
      if (!resource) {
        resource = { source, version: 0, refs: 0, disposals: 0, failures: 0, retryAt: 0, priority: Infinity };
        this.resources.set(key, resource);
      }
      return { lod, resource, pinned: Boolean(pinned), held: false, lastUsed: 0 };
    });
    const slot: Slot = {
      info: entry,
      box: new THREE.Box3(
        new THREE.Vector3(info.bounds[0], info.bounds[1], info.bounds[2]),
        new THREE.Vector3(info.bounds[3], info.bounds[4], info.bounds[5]),
      ),
      mesh,
      material: mesh.material,
      textures: [...new Set(textures)],
      base: mesh.geometry,
      levels,
      selected,
      priority: Infinity,
      referenced: false,
      distance: Infinity,
    };
    this.addResident(entry);
    this.slots.push(slot);
    this.retain(slot, slot.base);
    if (!this.fadeMaterials.has(slot.material)) {
      this.fadeMaterials.set(slot.material, createStreamFadeMaterials(slot.material, info.kind === 'terrain'));
    }
    if (mesh.castShadow) mesh.customDepthMaterial = this.fadeMaterials.get(slot.material)!.stableDepth;
  }

  getManifest(): StreamManifestEntry[] {
    return [...this.manifest.values()];
  }

  get firstFrameReady(): boolean {
    return this.bootReady;
  }

  isFadingWithin(group: THREE.Object3D): boolean {
    for (let node: THREE.Object3D | null = this.fade?.slot.mesh ?? null; node; node = node.parent) {
      if (node === group) return true;
    }
    return false;
  }

  async prepareFirstFrame(
    player: { x: number; z: number },
    camera: THREE.Camera,
    views: StreamViews,
    light: THREE.DirectionalLight,
    seabedMinY: number,
    renderer: THREE.WebGLRenderer,
  ): Promise<void> {
    if (this.bootReady) return;
    const required = this.slots.flatMap((slot) => {
      this.inspect(slot, player, views, light, seabedMinY);
      const selected = slot.selected();
      const visible = slot.referenced && slot.levels.find((level) => this.limitVisibleDetail
        ? level.lod >= selected && slot.distance <= this.limits.radii[level.lod].request
        : level.lod === selected);
      return slot.levels.filter((level) => level.pinned || level === visible)
        .map((level) => ({ slot, level, show: level === visible || (level.pinned && level.lod === selected && !visible) }));
    });
    // A shared mesh can be required by several visible placements.
    const promises = new Map<Resource, Promise<THREE.BufferGeometry>>();
    const loads = await Promise.allSettled(required.map(async ({ slot, level, show }) => {
      const resource = level.resource;
      if (!resource.geometry) {
        let promise = promises.get(resource);
        if (!promise) {
          promise = resource.source.load(new AbortController().signal).then((decoded) => decoded.assemble());
          promises.set(resource, promise);
        }
        resource.geometry = await promise;
      }
      this.hold(slot, level, performance.now());
      if (show) this.show(slot, level);
    }));
    const failure = loads.find((result) => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    this.bootGeometry = required.length;
    this.bootPlayer.set(player.x, player.z);
    this.bootCamera.copy(camera.position);
    this.bootDirection.copy(camera.quaternion);
    this.warm(renderer, this.slots[0].base);
    this.bootReady = true;
  }

  private retain(slot: Slot, geometry: THREE.BufferGeometry): void {
    this.refs.retain(geometry);
    this.refs.retain(slot.material);
    for (const texture of slot.textures) this.refs.retain(texture);
  }

  private hold(slot: Slot, level: Level, now: number): void {
    if (level.held || !level.resource.geometry) return;
    level.held = true;
    level.lastUsed = now;
    level.resource.refs++;
    this.retain(slot, level.resource.geometry);
  }

  private release(slot: Slot, level: Level): void {
    const resource = level.resource;
    if (!level.held || !resource.geometry) return;
    const geometryReferences = this.refs.release(resource.geometry);
    this.refs.release(slot.material);
    for (const texture of slot.textures) this.refs.release(texture);
    level.held = false;
    resource.refs--;
    if (resource.refs === 0) {
      resource.geometry = undefined;
      resource.disposals++;
    }
    this.lastRelease = { key: resource.source.key, references: resource.refs, geometryReferences };
    this.unloads++;
  }

  private inspect(
    slot: Slot,
    player: { x: number; z: number },
    views: StreamViews,
    light: THREE.DirectionalLight,
    seabedMinY: number,
  ): void {
    slot.distance = horizontalDistanceToBounds(player.x, player.z, slot.info.bounds);
    const shown = visibleInHierarchy(slot.mesh, this.scene);
    const main = shown && slot.info.camera && views.main.intersectsBox(slot.box);
    const mirror = shown && slot.info.reflection && Boolean(views.reflection?.intersectsBox(slot.box));
    let shadow = false;
    if (shown && slot.info.shadow && views.shadow?.intersectsBox(slot.box)) {
      // A caster behind the camera can still affect a visible receiver. Test the projected volume down to the seabed.
      const reach = Math.max(0, slot.box.max.y - seabedMinY) / Math.max(1, light.position.y - light.target.position.y);
      this.shadowEnd.subVectors(light.target.position, light.position).multiplyScalar(reach);
      this.shadowBox.copy(slot.box);
      this.shadowBox.min.addScaledVector(this.shadowEnd, 1).min(slot.box.min);
      this.shadowBox.max.addScaledVector(this.shadowEnd, 1).max(slot.box.max);
      shadow = views.main.intersectsBox(this.shadowBox) || Boolean(views.reflection?.intersectsBox(this.shadowBox));
    }
    // Gameplay collisions use the resident heightfield/colliders. Keep solid mesh raycast detail near the camera arm.
    const collision = slot.info.collision === 'solid' && shown && slot.distance <= this.limits.prefetchM;
    slot.referenced = main || mirror || shadow || collision;
    slot.priority = slot.distance - (main ? 24 : mirror ? 16 : shadow ? 8 : 0);
  }

  private request(resource: Resource): void {
    const abort = new AbortController();
    const version = ++resource.version;
    resource.abort = abort;
    resource.source.load(abort.signal).then((decoded) => {
      if (version !== resource.version) {
        decoded.discard?.();
        this.stale++;
        return;
      }
      resource.decoded = decoded;
      resource.abort = undefined;
    }, () => {
      if (version !== resource.version) return;
      resource.abort = undefined;
      this.backOff(resource);
    });
  }

  private backOff(resource: Resource): void {
    resource.retryAt = performance.now() + streamRetryDelay(++resource.failures);
    this.failures++;
  }

  private warm(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry): void {
    const previous = renderer.getRenderTarget();
    const { start, count } = geometry.drawRange;
    // WebGLRenderer uploads the attributes and index before checking the draw range.
    geometry.setDrawRange(0, 0);
    this.warmMesh.geometry = geometry;
    try {
      renderer.setRenderTarget(this.warmTarget);
      renderer.render(this.warmScene, this.warmCamera);
    } finally {
      geometry.setDrawRange(start, count);
      this.warmMesh.geometry = this.emptyGeometry;
      renderer.setRenderTarget(previous);
    }
  }

  private show(slot: Slot, level?: Level): void {
    slot.displayed = level;
    slot.mesh.geometry = level?.resource.geometry ?? slot.base;
    slot.mesh.material = slot.material;
    slot.mesh.customDepthMaterial = slot.mesh.castShadow ? this.fadeMaterials.get(slot.material)!.stableDepth : undefined;
    // The far cache tracks the committed geometry. The near tier renders the live fade.
    if (slot.mesh.castShadow) this.shadowRevision++;
  }

  private startFade(slot: Slot, to: Level | undefined, now: number): void {
    const materials = this.fadeMaterials.get(slot.material)!;
    materials.progress.value = 0;
    const twin = new THREE.Mesh(to?.resource.geometry ?? slot.base, materials.incoming);
    twin.name = `${slot.mesh.name}-stream-fade`;
    twin.position.copy(slot.mesh.position);
    twin.quaternion.copy(slot.mesh.quaternion);
    twin.scale.copy(slot.mesh.scale);
    twin.layers.mask = slot.mesh.layers.mask;
    twin.castShadow = slot.mesh.castShadow;
    twin.receiveShadow = slot.mesh.receiveShadow;
    twin.customDepthMaterial = twin.castShadow ? materials.incomingDepth : undefined;
    // Keep both surfaces in each pass through the transition, including along frustum edges.
    const frustumCulled = slot.mesh.frustumCulled;
    slot.mesh.frustumCulled = false;
    twin.frustumCulled = false;
    slot.mesh.material = materials.outgoing;
    slot.mesh.customDepthMaterial = slot.mesh.castShadow ? materials.outgoingDepth : undefined;
    slot.mesh.parent!.add(twin);
    this.fade = { slot, to, twin, materials, started: now, direction: 1, frustumCulled };
    this.transitions++;
  }

  private desired(slot: Slot, now: number): Level | undefined {
    const lod = slot.selected();
    const candidate = slot.levels.find((level) => level.held && level.lod >= lod && !this.canUnload(slot, level, now));
    if (candidate) return candidate;
    if (slot.displayed && !this.canUnload(slot, slot.displayed, now)) return slot.displayed;
    return undefined;
  }

  private canUnload(slot: Slot, level: Level, now: number): boolean {
    if (level.unloadAt === undefined || now <= level.unloadAt || level.pinned) return false;
    if (level === slot.displayed && slot.referenced && !this.limitVisibleDetail) return false;
    return true;
  }

  private advanceFade(now: number): void {
    const fade = this.fade;
    if (!fade) return;
    const { slot, to, materials, twin } = fade;
    const next = this.desired(slot, now);
    const progress = THREE.MathUtils.clamp((now - fade.started) / this.limits.fadeMs, 0, 1);
    const weight = fade.direction === 1 ? progress : 1 - progress;
    const direction = next === slot.displayed ? -1 : 1;
    if (direction !== fade.direction) {
      fade.direction = direction;
      fade.started = now - (direction === 1 ? weight : 1 - weight) * this.limits.fadeMs;
    }
    materials.progress.value = weight;
    if ((fade.direction === 1 && weight >= 1) || (fade.direction === -1 && weight <= 0)) {
      twin.removeFromParent();
      slot.mesh.frustumCulled = fade.frustumCulled;
      this.show(slot, fade.direction === 1 ? to : slot.displayed);
      this.fade = undefined;
    }
  }

  update(
    now: number,
    player: { x: number; z: number },
    camera: THREE.Camera,
    views: StreamViews,
    light: THREE.DirectionalLight,
    seabedMinY: number,
    renderer: THREE.WebGLRenderer,
  ): void {
    if (!this.bootReady) return;
    const started = performance.now();
    const deadline = started + this.limits.frameCpuMs;
    this.trianglesThisFrame = 0;
    if (!this.awake) {
      this.awake = this.bootCamera.distanceToSquared(camera.position) > 1
        || this.bootDirection.angleTo(camera.quaternion) > 0.10
        || this.slots.some((slot) => slot.referenced && slot.selected() !== slot.displayed?.lod)
        || Math.hypot(player.x - this.bootPlayer.x, player.z - this.bootPlayer.y) > 1;
      if (!this.awake) return;
    }

    for (const resource of this.resources.values()) resource.priority = Infinity;
    for (const slot of this.slots) {
      this.inspect(slot, player, views, light, seabedMinY);
      const selected = slot.selected();
      const wanted = slot.referenced || slot.distance <= this.limits.prefetchM
        ? slot.levels.find((level) => level.lod >= selected && slot.distance <= this.limits.radii[level.lod].request &&
          (level.held || now >= level.resource.retryAt))
        : undefined;
      for (const level of slot.levels) {
        const range = this.limits.radii[level.lod];
        const inside = slot.distance <= range.unload;
        if (inside) {
          level.unloadAt = undefined;
        } else if (level.unloadAt === undefined) {
          level.unloadAt = now + this.limits.unloadDelayMs;
        }
        if (level === wanted) {
          const resource = level.resource;
          resource.priority = Math.min(slot.priority, resource.priority);
          this.hold(slot, level, now);
        }
        if (inside && level.held) level.lastUsed = now;
      }
    }

    let backlog = 0;
    let nextRequest: Resource | undefined;
    let decoded: Resource | undefined;
    for (const resource of this.resources.values()) {
      if (!Number.isFinite(resource.priority)) {
        if (resource.abort) {
          resource.version++;
          resource.abort.abort();
          resource.abort = undefined;
          this.cancelled++;
        }
        resource.decoded?.discard?.();
        resource.decoded = undefined;
        continue;
      }
      if (resource.abort || resource.decoded) backlog++;
      if (resource.decoded && (!decoded || resource.priority < decoded.priority)) decoded = resource;
      if (!resource.abort && !resource.decoded && !resource.geometry && now >= resource.retryAt &&
          (!nextRequest || resource.priority < nextRequest.priority)) {
        nextRequest = resource;
      }
    }

    if (nextRequest && backlog < 3 && performance.now() < deadline) this.request(nextRequest);
    this.advanceFade(now);
    let eviction: { slot: Slot; level: Level } | undefined;
    let switchTo: { slot: Slot; level?: Level } | undefined;
    for (const slot of this.slots) {
      if (this.fade?.slot === slot) continue;
      const desired = this.desired(slot, now);
      if (desired !== slot.displayed && (!switchTo || slot.priority < switchTo.slot.priority)) {
        switchTo = { slot, level: desired };
      }
      for (const level of slot.levels) {
        if (level.held && level !== slot.displayed && this.canUnload(slot, level, now) &&
            (!eviction || level.lastUsed < eviction.level.lastUsed)) {
          eviction = { slot, level };
        }
      }
    }

    if (switchTo && !this.fade && performance.now() < deadline) {
      const { slot, level } = switchTo;
      const geometry = level?.resource.geometry ?? slot.base;
      const triangles = (geometry.index?.count ?? geometry.attributes.position.count) / 3;
      if (triangles <= this.limits.maxNewTriangles) {
        if (visibleInHierarchy(slot.mesh, this.scene)) this.startFade(slot, level, now);
        else this.show(slot, level);
        this.trianglesThisFrame += triangles;
      }
    }

    // Assemble and pre-upload at most one small batch with the remaining frame budget.
    if (decoded?.decoded && performance.now() < deadline - this.limits.frameCpuMs / 2 &&
        decoded.source.triangles + this.trianglesThisFrame <= this.limits.maxNewTriangles) {
      const result = decoded.decoded;
      decoded.decoded = undefined;
      let geometry: THREE.BufferGeometry | undefined;
      try {
        geometry = result.assemble();
        this.warm(renderer, geometry);
        decoded.geometry = geometry;
        decoded.failures = 0;
        this.trianglesThisFrame += decoded.source.triangles;
        this.uploads++;
      } catch {
        if (geometry) geometry.dispose();
        else result.discard?.();
        this.backOff(decoded);
      }
    }
    if (eviction && performance.now() < deadline) this.release(eviction.slot, eviction.level);
    // A just-uploaded result can lose all consumers before any slot takes a reference.
    for (const resource of this.resources.values()) {
      if (resource.geometry && resource.refs === 0 && !Number.isFinite(resource.priority)) {
        resource.geometry.dispose();
        resource.geometry = undefined;
        resource.disposals++;
      }
    }
    this.peakTriangles = Math.max(this.peakTriangles, this.trianglesThisFrame);
    const cpuMs = performance.now() - started;
    this.peakCpuMs = Math.max(this.peakCpuMs, cpuMs);
    if (cpuMs > this.limits.frameCpuMs) this.cpuOverruns++;
  }

  getStatus() {
    return {
      config: this.limits,
      queue: oceanStarAssetQueueStats(),
      firstFrame: { ready: this.bootReady, realGeometrySlots: this.bootGeometry },
      transitions: this.transitions,
      activeFade: this.fade ? {
        id: this.fade.slot.info.id,
        durationMs: this.limits.fadeMs,
        progress: this.fade.materials.progress.value,
        outgoing: { name: this.fade.slot.mesh.material.name, maps: materialTextureBindings(this.fade.slot.mesh.material).map((tex) => tex.uuid) },
        incoming: { name: this.fade.twin.material.name, maps: materialTextureBindings(this.fade.twin.material).map((tex) => tex.uuid) },
      } : null,
      uploaded: this.uploads,
      unloaded: this.unloads,
      failures: this.failures,
      cancelled: this.cancelled,
      stale: this.stale,
      peakNewTriangles: this.peakTriangles,
      peakCpuMs: this.peakCpuMs,
      cpuOverruns: this.cpuOverruns,
      lastRelease: this.lastRelease,
      resources: [...this.resources.values()].map((resource) => ({
        key: resource.source.key,
        refs: resource.refs,
        loaded: Boolean(resource.geometry),
        inFlight: Boolean(resource.abort),
        disposals: resource.disposals,
      })),
      slots: this.slots.map((slot) => ({
        id: slot.info.id,
        distance: slot.distance,
        displayed: slot.displayed?.lod ?? 'base',
        material: slot.mesh.material.name,
        maps: slot.textures.map((texture) => texture.uuid),
        referenced: slot.referenced,
        levels: slot.levels.map((level) => ({
          lod: level.lod,
          held: level.held,
          refs: level.resource.refs,
          failures: level.resource.failures,
        })),
      })),
    };
  }
}
