import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { smoothstep } from '../game/ocean-star-battle.ts';
import { fadeBattleMesh } from './assets/ocean-star/battle-fade.ts';

const FADE_MS = 240;
const SCREEN_COVERAGE = 0.06;
const PET_BOX_COVERAGE = 0.30;
const PET_EDGE_COVERAGE = 0.10;
const PET_SAMPLES_PER_AXIS = 12;

export type BattleShot = 'close-up' | 'two-shot';

export interface BattleProp {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  matrixWorld: THREE.Matrix4;
  index?: number;
  setOpacity?: (value: number) => void;
  castsShadow?: boolean;
}

interface Fade {
  name: string;
  index?: number;
  setOpacity: (value: number) => void;
  castsShadow: boolean;
  opacity: number;
  from: number;
  target: number;
  started: number;
}

interface PetSample {
  ray: THREE.Ray;
  boxDepth: number;
  bodyDepth: number;
}

function geometryBounds(geometry: THREE.BufferGeometry): THREE.Box3 {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

function area(box: THREE.Box2): number {
  return box.isEmpty() ? 0 : (box.max.x - box.min.x) * (box.max.y - box.min.y);
}

// Probe the authored geometry in local space, clipping the ray before the pet.
class Surface {
  private readonly inverse: THREE.Matrix4;
  private readonly linear: THREE.Matrix3;
  private readonly bounds: THREE.Box3;
  private readonly ray = new THREE.Ray();
  private readonly hit = new THREE.Vector3();

  constructor(private readonly geometry: THREE.BufferGeometry, transform: THREE.Matrix4,
    private readonly side: THREE.Side, private readonly trees: WeakMap<THREE.BufferGeometry, MeshBVH>) {
    this.inverse = transform.clone().invert();
    this.linear = new THREE.Matrix3().setFromMatrix4(this.inverse);
    this.bounds = geometryBounds(geometry);
  }

  boxDepth(ray: THREE.Ray): number {
    const scale = this.localRay(ray);
    if (this.bounds.containsPoint(this.ray.origin)) return 0;
    return this.ray.intersectBox(this.bounds, this.hit) ? this.hit.distanceTo(this.ray.origin) / scale : Infinity;
  }

  depth(ray: THREE.Ray, far = Infinity): number {
    const scale = this.localRay(ray);
    if (!this.ray.intersectsBox(this.bounds)) return Infinity;
    let tree = this.trees.get(this.geometry);
    if (!tree) {
      // Keep the index buffer and triangle order shared with the render meshes intact.
      tree = new MeshBVH(this.geometry, { indirect: true });
      this.trees.set(this.geometry, tree);
    }
    const hit = tree.raycastFirst(this.ray, this.side, 0, far * scale);
    return hit ? hit.distance / scale : Infinity;
  }

  private localRay(ray: THREE.Ray): number {
    this.ray.origin.copy(ray.origin).applyMatrix4(this.inverse);
    this.ray.direction.copy(ray.direction).applyMatrix3(this.linear);
    const scale = this.ray.direction.length();
    this.ray.direction.divideScalar(scale);
    return scale;
  }
}

export class OceanStarBattleOcclusion {
  private readonly fades = new Map<string, Fade>();
  private readonly lastCamera = new THREE.Matrix4();
  private readonly lastProjection = new THREE.Matrix4();
  private readonly cameraSpace = new THREE.Matrix4();
  private readonly corners = Array.from({ length: 8 }, () => new THREE.Vector3());
  private readonly point = new THREE.Vector3();
  private readonly projected = new THREE.Box2();
  private readonly screen = new THREE.Box2(new THREE.Vector2(-1, -1), new THREE.Vector2(1, 1));
  private shot?: BattleShot;

  constructor(private readonly trees: WeakMap<THREE.BufferGeometry, MeshBVH>) {}

  get active(): boolean {
    return this.shot !== undefined || this.fades.size > 0;
  }

  update(now: number, shot: BattleShot | undefined, camera: THREE.PerspectiveCamera,
    bodies: readonly THREE.Mesh<THREE.BufferGeometry, THREE.Material>[],
    visitProps: (region: THREE.Box3, offer: (prop: BattleProp) => void) => void, returnAt?: number): boolean {
    const shotChanged = shot !== this.shot;
    this.shot = shot;
    if (!shot) {
      if (shotChanged) this.reconcile(returnAt ?? now, new Map());
      return this.advance(now);
    }
    const shadowChanged = this.advance(now);

    // Sample the close-up once while the camera leads into the two-shot.
    // A settled two-shot is checked again when its pose or projection changes.
    camera.updateMatrixWorld();
    if (shotChanged || (shot === 'two-shot' && (!this.lastCamera.equals(camera.matrixWorld) ||
        !this.lastProjection.equals(camera.projectionMatrix)))) {
      this.lastCamera.copy(camera.matrixWorld);
      this.lastProjection.copy(camera.projectionMatrix);
      this.reconcile(now, this.findBlockedProps(camera, bodies, visitProps));
    }
    return shadowChanged;
  }

  audit() {
    return Array.from(this.fades.values(), ({ name, index, opacity, target, started }) =>
      ({ name, index, opacity, target, started }));
  }

  private advance(now: number): boolean {
    let shadowChanged = false;
    for (const [key, fade] of this.fades) {
      const opacity = THREE.MathUtils.lerp(fade.from, fade.target, smoothstep((now - fade.started) / FADE_MS));
      if (opacity !== fade.opacity) {
        fade.setOpacity(opacity);
        fade.opacity = opacity;
        shadowChanged ||= fade.castsShadow;
      }
      if (fade.target === 1 && opacity === 1) this.fades.delete(key);
    }
    return shadowChanged;
  }

  private reconcile(now: number, blocked: Map<string, BattleProp>): void {
    for (const [key, fade] of this.fades) {
      const target = blocked.has(key) ? 0 : 1;
      if (target === fade.target) continue;
      fade.from = fade.opacity;
      fade.target = target;
      fade.started = now;
    }
    for (const [key, { mesh, index, setOpacity, castsShadow }] of blocked) {
      if (this.fades.has(key)) continue;
      this.fades.set(key, {
        name: mesh.name || mesh.parent?.name || String(mesh.id), index,
        setOpacity: setOpacity ?? fadeBattleMesh(mesh), castsShadow: castsShadow ?? mesh.castShadow,
        opacity: 1, from: 1, target: 0, started: now,
      });
    }
  }

  private findBlockedProps(camera: THREE.PerspectiveCamera, bodies: readonly THREE.Mesh<THREE.BufferGeometry, THREE.Material>[],
    visitProps: (region: THREE.Box3, offer: (prop: BattleProp) => void) => void): Map<string, BattleProp> {
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const region = new THREE.Box3().expandByPoint(eye);
    const worldBounds = new THREE.Box3();
    const pets = bodies.filter((body) => body.visible).map((body) => {
      body.updateWorldMatrix(true, false);
      const bounds = geometryBounds(body.geometry);
      region.union(worldBounds.copy(bounds).applyMatrix4(body.matrixWorld));
      const screen = this.projectBounds(bounds, body.matrixWorld, camera).clone();
      return { body, screen, area: area(screen), samples: undefined as PetSample[] | undefined };
    }).filter((pet) => pet.area > 0);

    const blocked = new Map<string, BattleProp>();
    if (!pets.length) return blocked;
    const overlap = new THREE.Box2();
    visitProps(region, (prop) => {
      const { mesh, matrixWorld } = prop;
      const bounds = geometryBounds(mesh.geometry);
      if (!region.intersectsBox(worldBounds.copy(bounds).applyMatrix4(matrixWorld))) return;
      const screen = this.projectBounds(bounds, matrixWorld, camera);
      const largeOnScreen = area(screen) > SCREEN_COVERAGE * 4;
      let surface: Surface | undefined;
      for (const pet of pets) {
        const intersection = area(overlap.copy(screen).intersect(pet.screen));
        if (intersection === 0 || (!largeOnScreen && intersection <= pet.area * PET_BOX_COVERAGE)) continue;
        surface ??= new Surface(mesh.geometry, matrixWorld, mesh.material.side, this.trees);
        pet.samples ??= this.samplePet(pet.body, pet.screen, eye, camera);
        let blockedBox = 0;
        let blockedBody = 0;
        let bodyPixels = 0;
        for (const { ray, boxDepth, bodyDepth } of pet.samples) {
          const onBody = Number.isFinite(bodyDepth);
          bodyPixels += Number(onBody);
          const far = onBody ? bodyDepth : boxDepth;
          if (Number.isFinite(far) && surface.depth(ray, far) < far) {
            blockedBox++;
            blockedBody += Number(onBody);
          }
        }
        // The box is a broad phase. Leave empty branches and minor edge overlaps in place.
        if (blockedBody > bodyPixels * PET_EDGE_COVERAGE &&
            (largeOnScreen || blockedBox > pet.samples.length * PET_BOX_COVERAGE)) {
          blocked.set(`${mesh.id}:${prop.index ?? ''}`, prop);
          break;
        }
      }
    });
    return blocked;
  }

  private samplePet(body: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, screen: THREE.Box2,
    eye: THREE.Vector3, camera: THREE.PerspectiveCamera): PetSample[] {
    const count = PET_SAMPLES_PER_AXIS;
    const samples: PetSample[] = [];
    const surface = new Surface(body.geometry, body.matrixWorld, body.material.side, this.trees);
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        const origin = new THREE.Vector3(
          THREE.MathUtils.lerp(screen.min.x, screen.max.x, (x + 0.5) / count),
          THREE.MathUtils.lerp(screen.min.y, screen.max.y, (y + 0.5) / count), -1,
        ).unproject(camera);
        const ray = new THREE.Ray(origin, origin.clone().sub(eye).normalize());
        samples.push({ ray, boxDepth: surface.boxDepth(ray), bodyDepth: surface.depth(ray) });
      }
    }
    return samples;
  }

  private projectBounds(bounds: THREE.Box3, transform: THREE.Matrix4, camera: THREE.PerspectiveCamera): THREE.Box2 {
    this.projected.makeEmpty();
    if (bounds.isEmpty()) return this.projected;
    this.cameraSpace.multiplyMatrices(camera.matrixWorldInverse, transform);
    for (const [i, corner] of this.corners.entries()) {
      corner.set(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y,
        i & 4 ? bounds.max.z : bounds.min.z).applyMatrix4(this.cameraSpace);
    }
    const near = -camera.near;
    const addPoint = (point: THREE.Vector3) => {
      this.point.copy(point).applyMatrix4(camera.projectionMatrix);
      this.projected.min.x = Math.min(this.projected.min.x, this.point.x);
      this.projected.min.y = Math.min(this.projected.min.y, this.point.y);
      this.projected.max.x = Math.max(this.projected.max.x, this.point.x);
      this.projected.max.y = Math.max(this.projected.max.y, this.point.y);
    };
    for (const [i, corner] of this.corners.entries()) {
      if (corner.z > near) continue;
      addPoint(corner);
      // Include the intersections of box edges with the near plane.
      for (const axis of [1, 2, 4]) {
        const other = this.corners[i ^ axis];
        if (other.z <= near) continue;
        const cut = this.point.lerpVectors(corner, other, (near - corner.z) / (other.z - corner.z));
        addPoint(cut);
      }
    }
    return this.projected.intersect(this.screen);
  }
}
