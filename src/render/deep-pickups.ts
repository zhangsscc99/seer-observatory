import * as THREE from 'three';
import type { ScanId } from '../game/inventory.ts';
import { supportHeightAt, type OceanStarWorld } from '../game/ocean-star.ts';
import { DEEP_PICKUP_REACH, DEEP_PICKUP_SITES } from '../game/space.ts';
import { crystalGeometry } from './assets/ocean-star/deep-ecology.ts';

export class DeepWaterPickups {
  readonly group = new THREE.Group();
  readonly sites;
  private readonly ray = new THREE.Raycaster();
  private readonly center = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private hovered?: number;
  private pressed = false;

  constructor(world: OceanStarWorld) {
    this.group.name = 'deep-water-pickups';
    const shard = crystalGeometry(true);
    const gold = crystalGeometry(false);
    const spore = new THREE.IcosahedronGeometry(0.24, 1);
    const markerShape = new THREE.OctahedronGeometry(0.18);
    this.sites = DEEP_PICKUP_SITES.map(({ id, x, z, color }) => {
      const group = new THREE.Group();
      group.name = `pickup-${id}`;
      group.position.set(x, supportHeightAt(x, z, world), z);
      const sample = new THREE.Mesh(
        id === 'luminous-spore' ? spore : id === 'abyssal-gold' ? gold : shard,
        new THREE.MeshToonMaterial({
          color, vertexColors: id !== 'luminous-spore', emissive: color, emissiveIntensity: 0.26,
        }),
      );
      sample.scale.set(0.65, 0.59, 0.65);
      sample.position.y = id === 'luminous-spore' ? 0.20 : 0.036;
      sample.receiveShadow = true;
      const marker = new THREE.Mesh(markerShape, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.88, depthWrite: false,
      }));
      marker.scale.y = 1.4;
      marker.position.y = 0.83;
      group.add(sample, marker);
      this.group.add(group);
      return { id, group, marker };
    });
  }

  updateCollected(scans: readonly ScanId[]): void {
    for (const { id, group } of this.sites) group.visible = !scans.includes(id);
  }

  highlight(index: number | undefined, pressed: boolean): void {
    this.hovered = index;
    this.pressed = pressed;
  }

  animate(time: number): void {
    for (const [i, { group, marker }] of this.sites.entries()) {
      if (!group.visible) continue;
      const active = i === this.hovered;
      marker.rotation.y = time * 1.18 + i * 0.7;
      marker.position.y = 0.88 + Math.sin(time * 2.15 + i * 1.16) * 0.085;
      marker.material.opacity = active ? 1 : 0.78 + Math.sin(time * 2.15 + i * 1.16) * 0.14;
      const scale = active ? (this.pressed ? 1.34 : 1.18) : 1;
      marker.scale.set(scale, 1.4 * scale, scale);
    }
  }

  pick(
    camera: THREE.PerspectiveCamera, ndc: THREE.Vector2, viewportHeight: number, touch: boolean,
    occluded: (from: THREE.Vector3, to: THREE.Vector3) => boolean,
  ): number | undefined {
    if (!this.group.parent?.visible) return;
    camera.updateMatrixWorld();
    this.ray.setFromCamera(ndc, camera);
    const ray = this.ray.ray;
    const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    let best: number | undefined;
    let bestDistance = Infinity;
    for (const [i, { group }] of this.sites.entries()) {
      if (!group.visible) continue;
      const point = this.center.copy(group.position);
      point.y += 0.52;
      const distance = this.offset.subVectors(point, ray.origin).dot(ray.direction);
      if (distance <= camera.near || distance >= Math.min(camera.far, bestDistance)) continue;
      const radius = Math.max(0.47, (2 * halfFov * distance / viewportHeight) * (touch ? 21 : 8));
      if (ray.distanceSqToPoint(point) > radius ** 2 || occluded(ray.origin, point)) continue;
      best = i;
      bestDistance = distance;
    }
    return best;
  }

  sampleAt(index: number, player: { x: number; y: number; z: number }) {
    const site = this.sites[index];
    if (!site?.group.visible) return;
    const { x, y, z } = site.group.position;
    return { id: site.id, inReach: Math.hypot(player.x - x, player.y - y, player.z - z) <= DEEP_PICKUP_REACH };
  }
}
