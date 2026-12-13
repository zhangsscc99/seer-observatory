import * as THREE from 'three';
import { addBattleOpacityAttribute, enableBattleInstanceCoverage } from './battle-fade.ts';
import { selectGeometryLevel, triangleCount, type GeometryLods, type LodLevel } from './geometryLod.ts';

// Layers 0 and 2 still carry ordinary scene meshes and volumetrics.
export const INSTANCE_PASS_LAYER = { main: 3, reflection: 4, shadow: 5, shadowFar: 6 } as const;
export type InstancePass = keyof typeof INSTANCE_PASS_LAYER;

export class InstanceView {
  readonly frustum = new THREE.Frustum();
  readonly position = new THREE.Vector3();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly worldToCamera = new THREE.Matrix4();
  private readonly projection = new THREE.Matrix4();
  private readonly clipPlane = new THREE.Plane();
  private width = 0;
  private height = 0;
  private coordinateSystem?: THREE.CoordinateSystem;
  private reversedDepth = false;
  private pixelScale = 0;
  private focalPixels = 0;
  private near = 0;
  private perspective = false;
  private clip: THREE.Plane | null = null;
  revision = 0;

  set(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    width: number,
    height: number,
    clip: THREE.Plane | null = null,
  ): void {
    if (width === this.width && height === this.height && camera.near === this.near &&
        camera.coordinateSystem === this.coordinateSystem && camera.reversedDepth === this.reversedDepth &&
        this.worldToCamera.equals(camera.matrixWorldInverse) && this.projection.equals(camera.projectionMatrix) &&
        (clip ? this.clip?.equals(clip) : this.clip === null)) return;
    this.revision++;
    this.width = width;
    this.height = height;
    this.coordinateSystem = camera.coordinateSystem;
    this.reversedDepth = camera.reversedDepth;
    this.position.setFromMatrixPosition(camera.matrixWorld);
    this.worldToCamera.copy(camera.matrixWorldInverse);
    this.projection.copy(camera.projectionMatrix);
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, this.worldToCamera);
    this.frustum.setFromProjectionMatrix(this.viewProjection, camera.coordinateSystem, camera.reversedDepth);
    const p = camera.projectionMatrix.elements;
    this.perspective = 'isPerspectiveCamera' in camera;
    // Off-axis depth error also moves the projected point towards or away from the image edge.
    const projectionX = Math.hypot(p[0], p[4]);
    const projectionY = Math.hypot(p[1], p[5]);
    const gainX = this.perspective ? Math.hypot(projectionX, 1) : projectionX;
    const gainY = this.perspective ? Math.hypot(projectionY, 1) : projectionY;
    this.focalPixels = 0.5 * height * projectionY;
    this.pixelScale = Math.max(width * gainX, height * gainY) * 0.5;
    this.near = camera.near;
    this.clip = clip ? this.clipPlane.copy(clip) : null;
  }

  intersectsBox(box: THREE.Box3): boolean {
    if (this.clip) {
      const n = this.clip.normal;
      const farthest = n.x * (n.x < 0 ? box.min.x : box.max.x) +
        n.y * (n.y < 0 ? box.min.y : box.max.y) +
        n.z * (n.z < 0 ? box.min.z : box.max.z);
      if (farthest + this.clip.constant < 0) return false;
    }
    return this.frustum.intersectsBox(box);
  }

  intersectsSphere(sphere: THREE.Sphere): boolean {
    return (!this.clip || this.clip.distanceToPoint(sphere.center) >= -sphere.radius) &&
      this.frustum.intersectsSphere(sphere);
  }

  // Approximate an upright ornament by its height at the centre of its
  // bounds. Unlike the LOD error bound this does not inflate towards corners.
  projectedHeight(box: THREE.Box3): number {
    const pixels = (box.max.y - box.min.y) * this.focalPixels;
    if (!this.perspective) return pixels;
    const m = this.worldToCamera.elements;
    const depth = -0.5 * (m[2] * (box.min.x + box.max.x) + m[6] * (box.min.y + box.max.y)
      + m[10] * (box.min.z + box.max.z)) - m[14];
    return pixels / Math.max(this.near, depth);
  }

  pixelsPerUnit(box: THREE.Box3): number {
    if (!this.perspective) return this.pixelScale;
    const m = this.worldToCamera.elements;
    const nearestDepth = -(
      m[2] * (m[2] < 0 ? box.min.x : box.max.x) +
      m[6] * (m[6] < 0 ? box.min.y : box.max.y) +
      m[10] * (m[10] < 0 ? box.min.z : box.max.z) + m[14]
    );
    return this.pixelScale / Math.max(this.near, nearestDepth);
  }
}

export function uploadInstancePrefix(attribute: THREE.InstancedBufferAttribute, count: number): void {
  if (count === 0) return;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

function configurePassMesh(mesh: THREE.InstancedMesh, pass: InstancePass): void {
  mesh.layers.set(INSTANCE_PASS_LAYER[pass]);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
}

interface PassLevel {
  mesh: THREE.InstancedMesh;
  members: number[];
  next: number[];
}

interface BatchPass {
  levels: PassLevel[];
  previous: Uint8Array;
  undersized?: Uint8Array;
  locked: number[];
  view?: InstanceView;
  revision?: number;
  eye: THREE.Vector3;
  player: THREE.Vector3;
  scale: number;
  active: boolean;
}

interface InstanceCell {
  members: number[];
  bounds: THREE.Box3;
}

interface StaticBatchOptions {
  maxDistance?: number;
  minPixels?: number;
  lodDrawLimit?: 1 | 2;
  lodPixelRatio?: number;
  lods?: GeometryLods;
  mainOnly?: boolean;
  params?: THREE.InstancedBufferAttribute;
  battleFade?: boolean;
}

const CELL_SIZE_M = 24;
const NEAR_LOD0_M = 5;
const PLAYER_LOD0_M = 3.5;
// Low ornaments keep their baked contact shadows at distance.
export const FAR_SHADOW_MIN_HEIGHT_M = 1.25;

/** One compact buffer per pass and level. Neighbouring instances share a visibility test and draw batch. */
export class StaticInstanceBatch {
  readonly totalCount: number;
  private readonly maxDistance: number;
  private readonly minPixels: number;
  private readonly lodDrawLimit?: 1 | 2;
  private readonly lodPixelRatio: number;
  private readonly lods?: GeometryLods;
  private readonly matrices: THREE.Matrix4[];
  private readonly bounds: THREE.Box3[];
  private readonly battleOpacity?: Float32Array;
  private readonly scales: number[];
  private readonly cells: InstanceCell[];
  private readonly passes: Partial<Record<InstancePass, BatchPass>> = {};
  private readonly params?: {
    destination: THREE.InstancedBufferAttribute;
    source: Float32Array;
  };
  private readonly point = new THREE.Vector3();
  private readonly material: THREE.Material;
  private readonly textures: Array<[string, THREE.Texture]>;

  constructor(
    readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>,
    parent: THREE.Group,
    { maxDistance = Infinity, minPixels = 0, lodDrawLimit, lodPixelRatio = 1,
      lods, mainOnly = false, params, battleFade = false }: StaticBatchOptions = {},
  ) {
    this.maxDistance = maxDistance;
    this.minPixels = minPixels;
    this.lodDrawLimit = lodDrawLimit;
    this.lodPixelRatio = lodPixelRatio;
    this.lods = lods;
    this.totalCount = mesh.count;
    this.material = mesh.material;
    this.textures = Object.entries(mesh.material).filter((entry): entry is [string, THREE.Texture] =>
      entry[1]?.isTexture === true);
    if (params) this.params = { destination: params, source: new Float32Array(params.array) };
    const fadeDepth = battleFade && mesh.castShadow ? new THREE.MeshDepthMaterial() : undefined;
    if (battleFade) {
      this.battleOpacity = new Float32Array(this.totalCount).fill(1);
      enableBattleInstanceCoverage(this.material);
      if (fadeDepth) enableBattleInstanceCoverage(fadeDepth);
    }

    const castShadow = mesh.castShadow;
    mesh.updateWorldMatrix(true, false);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const localBounds = mesh.geometry.boundingBox!.clone();
    const horizontalSway = Number(mesh.material.userData.maxHorizontalSway ?? 0);
    localBounds.expandByVector(new THREE.Vector3(horizontalSway, 0, horizontalSway));
    const cells = new Map<string, InstanceCell>();
    const worldMatrix = new THREE.Matrix4();
    this.matrices = [];
    this.bounds = [];
    this.scales = [];
    for (let i = 0; i < this.totalCount; i++) {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      worldMatrix.multiplyMatrices(mesh.matrixWorld, matrix);
      const bounds = localBounds.clone().applyMatrix4(worldMatrix);
      this.matrices.push(matrix);
      this.bounds.push(bounds);
      this.scales.push(worldMatrix.getMaxScaleOnAxis());

      bounds.getCenter(this.point);
      const key = `${Math.floor(this.point.x / CELL_SIZE_M)},${Math.floor(this.point.z / CELL_SIZE_M)}`;
      let cell = cells.get(key);
      if (!cell) {
        cell = { members: [], bounds: new THREE.Box3() };
        cells.set(key, cell);
      }
      cell.members.push(i);
      cell.bounds.union(bounds);
    }
    this.cells = [...cells.values()];

    for (const pass of Object.keys(INSTANCE_PASS_LAYER) as InstancePass[]) {
      const shadowPass = pass === 'shadow' || pass === 'shadowFar';
      if (pass !== 'main' && (mainOnly || (shadowPass && !castShadow))) continue;
      if (pass === 'shadowFar' && !this.bounds.some((box) => box.max.y - box.min.y >= FAR_SHADOW_MIN_HEIGHT_M)) continue;
      const geometryLevels = lods?.map(({ geometry }) => geometry) ?? [mesh.geometry];
      const levels = geometryLevels.map((geometry, index): PassLevel => {
        const passMesh = pass === 'main' && index === 0
          ? mesh
          : new THREE.InstancedMesh(geometry, this.material, this.totalCount);
        if (passMesh !== mesh) {
          passMesh.name = `${mesh.name}-${pass}-lod${index}`;
          passMesh.renderOrder = mesh.renderOrder;
          passMesh.receiveShadow = mesh.receiveShadow;
          passMesh.customDepthMaterial = mesh.customDepthMaterial;
          passMesh.userData.instancePassCopy = true;
          passMesh.position.copy(mesh.position);
          passMesh.quaternion.copy(mesh.quaternion);
          passMesh.scale.copy(mesh.scale);
          parent.add(passMesh);
        }
        passMesh.castShadow = shadowPass;
        if (battleFade) addBattleOpacityAttribute(passMesh);
        if (shadowPass && fadeDepth) passMesh.customDepthMaterial = fadeDepth;
        configurePassMesh(passMesh, pass);
        return { mesh: passMesh, members: [], next: [] };
      });
      this.passes[pass] = {
        levels, previous: new Uint8Array(this.totalCount), locked: [],
        undersized: minPixels && !shadowPass ? new Uint8Array(this.totalCount) : undefined,
        eye: new THREE.Vector3(), player: new THREE.Vector3(), scale: 0, active: false,
      };
    }
  }

  select(
    pass: InstancePass,
    view: InstanceView,
    mainEye: THREE.Vector3,
    player: THREE.Vector3,
    scale: number,
    active = true,
  ): boolean {
    const state = this.passes[pass];
    if (!state) return false;
    if (!active && !state.active) return false;
    if (view.revision !== undefined && view === state.view && view.revision === state.revision &&
        active === state.active && scale === state.scale && state.eye.equals(mainEye) && state.player.equals(player)) return false;
    state.view = view;
    state.revision = view.revision;
    state.active = active;
    state.scale = scale;
    state.eye.copy(mainEye);
    state.player.copy(player);

    const range = this.maxDistance * scale;
    state.locked.length = 0;
    if (active) {
      for (const cell of this.cells) {
        if (!view.intersectsBox(cell.bounds) || cell.bounds.distanceToPoint(mainEye) > range) continue;
        for (const id of cell.members) {
          const bounds = this.bounds[id];
          if (pass === 'shadowFar' && bounds.max.y - bounds.min.y < FAR_SHADOW_MIN_HEIGHT_M) continue;
          if (!view.intersectsBox(bounds)) continue;
          const distance = bounds.distanceToPoint(mainEye);
          if (distance > range) continue;

          if (state.undersized) {
            // Hide below the cutoff, require one extra pixel to reappear.
            const small = view.projectedHeight(bounds) < this.minPixels + state.undersized[id];
            state.undersized[id] = small ? 1 : 0;
            if (small) continue;
          }

          let level: LodLevel = 0;
          if (this.lods) {
            if (distance <= NEAR_LOD0_M || bounds.distanceToPoint(player) <= PLAYER_LOD0_M) {
              state.locked.push(id);
            } else {
              const pixelsPerUnit = view.pixelsPerUnit(bounds) * this.scales[id] * scale * this.lodPixelRatio;
              level = selectGeometryLevel(state.previous[id] as LodLevel, this.lods, pixelsPerUnit);
            }
            state.previous[id] = level;
          }
          state.levels[level].next.push(id);
        }
      }
    }
    // For small populations another draw can cost more than a few extra
    // triangles. Only promote coarser members, keeping the error bound and
    // each instance's own hysteresis history intact.
    if (this.lodDrawLimit && state.levels.length === 3) {
      const [near, mid, far] = state.levels;
      const limit = pass === 'reflection' ? 1 : this.lodDrawLimit;
      if (mid.next.length && (limit === 1 || near.next.length)) {
        mid.next.push(...far.next);
        far.next.length = 0;
      }
      if (limit === 1 && near.next.length) {
        near.next.push(...mid.next, ...far.next);
        mid.next.length = far.next.length = 0;
      }
    }
    let changed = false;
    for (const level of state.levels) if (this.commit(level)) changed = true;
    return changed;
  }

  private commit(level: PassLevel): boolean {
    const { mesh, members, next } = level;
    if (next.length !== members.length || next.some((id, index) => id !== members[index])) {
      for (let i = 0; i < next.length; i++) {
        const id = next[i];
        mesh.setMatrixAt(i, this.matrices[id]);
        if (this.battleOpacity) mesh.instanceColor!.setX(i, this.battleOpacity[id]);
        if (this.params) {
          const { destination, source } = this.params;
          destination.array.set(source.subarray(id * destination.itemSize, (id + 1) * destination.itemSize), i * destination.itemSize);
        }
      }
      uploadInstancePrefix(mesh.instanceMatrix, next.length);
      if (this.battleOpacity) uploadInstancePrefix(mesh.instanceColor!, next.length);
      if (this.params) uploadInstancePrefix(this.params.destination, next.length);
      mesh.count = next.length;
      mesh.visible = next.length > 0;
      level.members = next;
      level.next = members;
      level.next.length = 0;
      return true;
    }
    level.next.length = 0;
    return false;
  }

  get visibleCount(): number {
    return this.passes.main!.levels.reduce((count, level) => count + level.mesh.count, 0);
  }

  hasPass(pass: InstancePass): boolean {
    return this.passes[pass] !== undefined;
  }

  getSourceMatrixAt(index: number, target: THREE.Matrix4): void {
    target.copy(this.matrices[index]);
  }

  forEachBattleInstance(region: THREE.Box3, visit: (id: number, worldMatrix: THREE.Matrix4) => void): void {
    if (!this.battleOpacity) return;
    const matrix = new THREE.Matrix4();
    for (const { bounds, members } of this.cells) {
      if (!region.intersectsBox(bounds)) continue;
      for (const id of members) {
        if (region.intersectsBox(this.bounds[id])) visit(id, matrix.multiplyMatrices(this.mesh.matrixWorld, this.matrices[id]));
      }
    }
  }

  setBattleOpacity(id: number, opacity: number): void {
    this.battleOpacity![id] = opacity;
    for (const { levels } of Object.values(this.passes)) {
      for (const { mesh, members } of levels) {
        const slot = members.indexOf(id);
        if (slot < 0) continue;
        const attribute = mesh.instanceColor!;
        attribute.setX(slot, opacity);
        attribute.addUpdateRange(slot * attribute.itemSize, 1);
        attribute.needsUpdate = true;
      }
    }
  }

  audit() {
    const material = this.material as unknown as Record<string, unknown>;
    const passes = Object.fromEntries(Object.entries(this.passes).map(([pass, state]) => [
      pass,
      {
        levels: state.levels.map(({ mesh, members }) => ({
          triangles: triangleCount(mesh.geometry),
          matrixVersion: mesh.instanceMatrix.version,
          members: [...members],
        })),
        locked: state.locked.length,
        lockedOutsideLod0: state.locked.filter((id) => !state.levels[0].members.includes(id)).length,
      },
    ]));
    return {
      name: this.mesh.name,
      totalCount: this.totalCount,
      triangles: this.lods?.map(({ geometry }) => triangleCount(geometry)) ?? [triangleCount(this.mesh.geometry)],
      geometryErrors: this.lods?.map(({ error }) => error) ?? [0],
      passes,
      materialReady: this.textures.every(([key, texture]) => {
        const image = texture.image as { width?: number; height?: number } | undefined;
        return material[key] === texture && Boolean(image?.width && image?.height);
      }) && Object.values(this.passes).every(({ levels }) =>
        levels.every(({ mesh }) => mesh.material === this.material && mesh.material.visible)),
      textures: this.textures.map(([key]) => key),
    };
  }
}

/** A per-pass buffer for moving instances. It uploads only the compacted prefix written this frame. */
export class AnimatedInstanceBuffer {
  readonly params: THREE.InstancedBufferAttribute;
  readonly source: Float32Array;
  private readonly battleOpacity?: Float32Array;

  constructor(readonly mesh: THREE.InstancedMesh, pass: 'main' | 'reflection', attribute: string, battleFade = false) {
    this.params = mesh.geometry.getAttribute(attribute) as THREE.InstancedBufferAttribute;
    this.source = new Float32Array(this.params.array);
    this.params.setUsage(THREE.DynamicDrawUsage);
    if (battleFade) {
      this.battleOpacity = new Float32Array(mesh.count).fill(1);
      addBattleOpacityAttribute(mesh);
    }
    configurePassMesh(mesh, pass);
  }

  begin(): void {
    this.mesh.count = 0;
  }

  append(matrix: THREE.Matrix4, x: number, y: number, z: number, w: number): void {
    const index = this.mesh.count++;
    this.mesh.setMatrixAt(index, matrix);
    this.params.setXYZW(index, x, y, z, w);
  }

  appendSource(matrix: THREE.Matrix4, member: number): void {
    const i = member * 4;
    if (this.battleOpacity) this.mesh.instanceColor!.setX(this.mesh.count, this.battleOpacity[member]);
    this.append(matrix, this.source[i], this.source[i + 1], this.source[i + 2], this.source[i + 3]);
  }

  setBattleOpacity(index: number, opacity: number): void {
    this.battleOpacity![index] = opacity;
  }

  end(): void {
    this.mesh.visible = this.mesh.count > 0;
    uploadInstancePrefix(this.mesh.instanceMatrix, this.mesh.count);
    uploadInstancePrefix(this.params, this.mesh.count);
    if (this.battleOpacity) uploadInstancePrefix(this.mesh.instanceColor!, this.mesh.count);
  }
}
