import * as THREE from "three";
import { GATEHOUSE_POST_ROWS } from "./gatehouseLayout";
import { getContactShadowTextures } from "./textures";

export interface ContactShadowResult {
  group: THREE.Group;
  dispose: () => void;
}

interface RadialShadowSpec {
  x: number;
  z: number;
  sx: number;
  sz: number;
  rotY?: number;
}

interface LinearShadowSpec {
  x: number;
  z: number;
  length: number;
  depth: number;
  rotY: number; // 0 = dark edge at -Z fading to +Z; PI/2 = dark edge at -X fading to +X; -PI/2 = dark edge at +X fading to -X
}

/**
 * Adds soft alpha-gradient contact AO shadow decals at building-to-ground seams,
 * pillar stone plinths, street props (handcart, crates, barrels, baskets, jars),
 * and beneath the foreground swordsman's feet — grounding every object and eliminating CG floating.
 * Total cost: only 2 draw calls!
 */
export function createContactShadows(maxAnisotropy: number): ContactShadowResult {
  const group = new THREE.Group();
  group.name = "ContactShadows";
  const disposables: Array<{ dispose: () => void }> = [];

  const { radial: radialTex, linear: linearTex } = getContactShadowTextures(maxAnisotropy);

  const radialSpecs: RadialShadowSpec[] = [
    ...GATEHOUSE_POST_ROWS.flatMap(({ xs, z }) =>
      xs.map(x => ({ x, z, sx: 1.5, sz: 1.5 }))
    ),

    // Hero large spoked-wheel handcart (backed past Paifang at 4.92, -16.85, rotY 0.06)
    { x: 4.92, z: -16.85, sx: 2.1, sz: 2.8, rotY: 0.06 },
    // Right foreground-midground crates, barrels, lumber, baskets & wine jars tucked along shop1 (x=3.30m),
    // stepped-back shop2 (x=4.65m), and stepped-back inn (x=3.85m)
    { x: 2.96, z: 4.12, sx: 1.35, sz: 1.45 },
    { x: 2.98, z: 3.35, sx: 1.25, sz: 1.35 },
    { x: 2.94, z: 3.78, sx: 1.0, sz: 1.0 },
    { x: 2.98, z: 4.92, sx: 1.05, sz: 1.05 },
    { x: 4.30, z: 5.55, sx: 1.0, sz: 1.0 },
    { x: 2.96, z: 0.25, sx: 1.05, sz: 1.1 },
    { x: 3.53, z: -0.58, sx: 1.05, sz: 1.05 },
    { x: 3.49, z: -1.05, sx: 1.05, sz: 1.25, rotY: 1.48 },
    { x: 3.51, z: -1.65, sx: 1.35, sz: 1.45 },
    { x: 3.53, z: -2.55, sx: 1.25, sz: 1.3 },
    { x: 3.53, z: -5.85, sx: 1.15, sz: 1.4 },
    { x: 3.52, z: -7.25, sx: 1.25, sz: 2.5 },
    { x: 3.52, z: -8.35, sx: 1.3, sz: 1.4 },

    // West street-wall shrine & sparse prop cluster + main-entry waymarker base
    { x: -3.08, z: -3.20, sx: 1.15, sz: 1.25 },
    { x: -2.99, z: -8.50, sx: 1.15, sz: 1.85 },
    { x: -3.02, z: -7.62, sx: 0.90, sz: 0.90 },
    { x: -2.86, z: -9.55, sx: 0.95, sz: 0.95 },

    // Foreground swordsman standing at (-1.1, 4.5)
    { x: -1.10, z: 4.50, sx: 1.45, sz: 1.25, rotY: -0.14 },
  ];

  const linearSpecs: LinearShadowSpec[] = [
    // Right pavilion wall-to-ground contact AO strips (aligned to stepped-back facades)
    { x: 4.15, z: 8.75, length: 7.0, depth: 1.45, rotY: -Math.PI / 2 },
    { x: 2.85, z: 2.50, length: 5.8, depth: 1.45, rotY: -Math.PI / 2 },
    { x: 3.40, z: -4.70, length: 8.8, depth: 1.45, rotY: -Math.PI / 2 },
    { x: 5.20, z: -20.0, length: 10.2, depth: 1.75, rotY: -Math.PI / 2 },

    // West street-front wall-to-ground contact AO strip (faces +X into street)
    { x: -2.85, z: 0.2, length: 20.6, depth: 1.45, rotY: Math.PI / 2 },
    { x: -5.75, z: -19.3, length: 10.5, depth: 1.65, rotY: Math.PI / 2 },

    // Paifang outer bay stone threshold curbs contact strips
    { x: -4.65, z: -12.0, length: 3.2, depth: 1.8, rotY: Math.PI / 2 },
    { x: 4.65, z: -12.0, length: 3.2, depth: 1.8, rotY: -Math.PI / 2 },
    // Shadow beneath the cross-street gallery
    { x: 0.0, z: -12.0, length: 6.6, depth: 4.6, rotY: 0 },
  ];

  const planeGeo = new THREE.PlaneGeometry(1, 1);
  planeGeo.rotateX(-Math.PI / 2);
  disposables.push(planeGeo);

  const radialMat = new THREE.MeshBasicMaterial({
    map: radialTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const linearMat = new THREE.MeshBasicMaterial({
    map: linearTex,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  disposables.push(radialMat, linearMat);

  const dummy = new THREE.Object3D();

  const radialInst = new THREE.InstancedMesh(planeGeo, radialMat, radialSpecs.length);
  radialInst.name = "RadialContactShadows";
  radialInst.renderOrder = 1;
  radialSpecs.forEach((s, i) => {
    dummy.position.set(s.x, 0.039, s.z);
    dummy.rotation.set(0, s.rotY ?? 0, 0);
    dummy.scale.set(s.sx, 1, s.sz);
    dummy.updateMatrix();
    radialInst.setMatrixAt(i, dummy.matrix);
  });
  radialInst.instanceMatrix.needsUpdate = true;

  const linearInst = new THREE.InstancedMesh(planeGeo, linearMat, linearSpecs.length);
  linearInst.name = "LinearContactShadows";
  linearInst.renderOrder = 1;
  linearSpecs.forEach((s, i) => {
    dummy.position.set(s.x, 0.038, s.z);
    dummy.rotation.set(0, s.rotY, 0);
    dummy.scale.set(s.length, 1, s.depth);
    dummy.updateMatrix();
    linearInst.setMatrixAt(i, dummy.matrix);
  });
  linearInst.instanceMatrix.needsUpdate = true;

  group.add(radialInst, linearInst);

  const dispose = (): void => {
    for (const d of disposables) d.dispose();
  };

  return { group, dispose };
}
