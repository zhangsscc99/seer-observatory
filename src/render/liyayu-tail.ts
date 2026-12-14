import * as THREE from 'three';
import { LIYAYU } from '../game/space.ts';

/** One relative morph lets all six fish bend independently in the existing instanced draw. */
export function addLiyayuTail(geometry: THREE.BufferGeometry): void {
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const offset = new Float32Array(positions.count * 3);
  const normalOffset = new Float32Array(normals.count * 3);
  const base = new THREE.Vector3();
  const bent = new THREE.Vector3();
  const tailRoot = -0.16;
  const tailLength = tailRoot - LIYAYU.tailZ;
  const sweep = 0.20;
  for (let i = 0; i < positions.count; i++) {
    const t = THREE.MathUtils.clamp((tailRoot - positions.getZ(i)) / tailLength, 0, 1);
    const j = i * 3;
    offset[j] = sweep * t * t;
    base.fromBufferAttribute(normals, i);
    bent.copy(base);
    bent.z += 2 * sweep * t * base.x / tailLength;
    bent.normalize().sub(base).toArray(normalOffset, j);
  }
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [new THREE.BufferAttribute(offset, 3)];
  geometry.morphAttributes.normal = [new THREE.BufferAttribute(normalOffset, 3)];
  geometry.computeBoundingSphere();
}
