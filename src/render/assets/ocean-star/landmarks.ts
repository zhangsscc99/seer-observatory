// Multi-layered distant sculpted underwater sapphire-cerulean ridge backdrop (`ridge-backdrop`)
// matching REF1 layout & REF5/REF6 smooth-beveled geological strata, sweeping reef arch & depth.
import * as THREE from 'three';
import type { OceanStarMaterials } from './materials.ts';
import { paintVerticalGradient, safeMerge } from './props.ts';

/**
 * Build a high-resolution smooth-beveled 3D seabed ridge massif along CatmullRom crest points,
 * with sculpted stepped rock strata shoulders (NO jagged paper-cut triangles!).
 */
function buildSculptedRidgeStrip(
  controlPoints: Array<[number, number, number]>,
  frontSpreadZ: number,
  backSpreadZ: number,
  baseY: number,
  seedOffset: number,
  subdivisions = 36,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  const cols = subdivisions + 1;
  const rows = 6; // base-front -> lower-terrace -> mid-strata -> upper-shoulder -> crest -> back-toe
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const frac = c / subdivisions;
      curve.getPointAt(frac, pt);
      const cx = pt.x;
      const cy = pt.y;
      const cz = pt.z;

      const waveA = Math.sin(frac * Math.PI * 6.0 + seedOffset) * 0.72;
      const waveB = Math.cos(frac * Math.PI * 11.0 - seedOffset * 0.7) * 0.36;
      const strata = waveA + waveB;

      let x = cx;
      let y = cy;
      let z = cz;

      if (r === 0) {
        x = cx + strata * 0.35;
        y = baseY;
        z = cz + frontSpreadZ + waveA * 0.9;
      } else if (r === 1) {
        x = cx + strata * 0.42;
        y = baseY + (cy - baseY) * (0.28 + 0.04 * waveA);
        z = cz + frontSpreadZ * 0.72 + strata * 0.55;
      } else if (r === 2) {
        x = cx + strata * 0.45;
        y = baseY + (cy - baseY) * (0.56 + 0.05 * waveB);
        z = cz + frontSpreadZ * 0.44 + strata * 0.48;
      } else if (r === 3) {
        x = cx + strata * 0.25;
        y = baseY + (cy - baseY) * (0.84 + 0.03 * waveA);
        z = cz + frontSpreadZ * 0.18 + strata * 0.22;
      } else if (r === 4) {
        x = cx;
        y = cy;
        z = cz;
      } else {
        x = cx;
        y = baseY;
        z = cz - backSpreadZ;
      }

      positions.push(x, y, z);
      uvs.push(frac * 5.0, r / (rows - 1));
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = r * cols + (c + 1);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + (c + 1);
      indices.push(a, b, e, a, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 8. `ridge-backdrop`
 * Multi-layered panoramic sapphire-indigo underwater mountain ridges + smooth-sweeping reef arch & horn
 * calibrated to REF1 layout + REF5/REF6 sculptural smoothness & water-column depth.
 */
export function buildRidgeBackdrop(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();

  // ── Layer 1: Near-mid sculpted sapphire-blue reef cliff massif ──
  const nearParts: THREE.BufferGeometry[] = [];

  nearParts.push(
    buildSculptedRidgeStrip(
      [
        [-40, 19.2, 2.5],
        [-31, 20.6, 3.0],
        [-23, 17.6, 3.8],
        [-16.5, 14.8, 4.5],
        [-11.5, 10.6, 4.9],
        [-7.2, 7.2, 4.8],
        [-2.8, 5.8, 4.2],
        [2.2, 7.0, 3.8],
        [7.2, 9.6, 3.2],
      ],
      6.4,
      4.5,
      -2.2,
      1.2,
      36,
    ),
  );

  nearParts.push(
    buildSculptedRidgeStrip(
      [
        [-3.5, 5.4, 2.0],
        [1.5, 7.0, 2.3],
        [6.2, 9.8, 2.6],
        [10.8, 13.4, 2.8],
        [15.2, 15.8, 2.6],
        [20.2, 14.4, 2.7],
        [26.0, 17.0, 2.3],
        [32.5, 18.8, 1.9],
        [40.0, 15.4, 1.5],
      ],
      5.8,
      4.8,
      -2.2,
      3.7,
      36,
    ),
  );

  const nearMerged = paintVerticalGradient(safeMerge(nearParts, true), 0x1c327c, 0x3e62be, -1, 20);
  for (const g of nearParts) g.dispose();
  const nearMesh = new THREE.Mesh(nearMerged, mats.ridgeNear);
  nearMesh.name = 'ridge-layer-near';
  nearMesh.receiveShadow = false;
  group.add(nearMesh);

  // ── Layer 2: Mid-far iconic REF1/REF5/REF6 smooth-sweeping reef arch & curved horn ──
  const midParts: THREE.BufferGeometry[] = [];

  const archCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-12.5, 4.8, -2.8),
    new THREE.Vector3(-6.8, 9.4, -3.4),
    new THREE.Vector3(-1.0, 12.0, -3.8),
    new THREE.Vector3(4.8, 10.8, -3.4),
    new THREE.Vector3(10.5, 7.2, -2.6),
  ]);
  const archTube = new THREE.TubeGeometry(archCurve, 34, 1.0, 10, false);
  const aPos = archTube.attributes.position;
  const aCenter = new THREE.Vector3();
  const aV = new THREE.Vector3();
  for (let i = 0; i <= 34; i++) {
    const t = i / 34;
    archCurve.getPointAt(t, aCenter);
    const rx = 2.05 - Math.sin(t * Math.PI) * 0.56;
    const ry = 1.72 - Math.sin(t * Math.PI) * 0.48;
    for (let j = 0; j <= 10; j++) {
      const idx = i * 11 + j;
      aV.fromBufferAttribute(aPos, idx).sub(aCenter);
      aV.set(aV.x * rx, aV.y * ry, aV.z * 1.15).add(aCenter);
      aPos.setXYZ(idx, aV.x, aV.y, aV.z);
    }
  }
  archTube.computeVertexNormals();
  midParts.push(archTube);

  const hornCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-8.2, 7.2, -4.6),
    new THREE.Vector3(-2.0, 11.2, -4.8),
    new THREE.Vector3(4.2, 13.8, -5.0),
    new THREE.Vector3(11.8, 16.6, -5.0),
  ]);
  const hornTube = new THREE.TubeGeometry(hornCurve, 28, 1.0, 10, false);
  const hPos = hornTube.attributes.position;
  const hCenter = new THREE.Vector3();
  const hV = new THREE.Vector3();
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    hornCurve.getPointAt(t, hCenter);
    const r = 2.05 * Math.pow(1 - t * 0.72, 1.08);
    for (let j = 0; j <= 10; j++) {
      const idx = i * 11 + j;
      hV.fromBufferAttribute(hPos, idx).sub(hCenter).multiplyScalar(r).add(hCenter);
      hPos.setXYZ(idx, hV.x, hV.y, hV.z);
    }
  }
  hornTube.computeVertexNormals();
  midParts.push(hornTube);

  const midMerged = paintVerticalGradient(safeMerge(midParts, true), 0x223c8e, 0x4670c8, 4, 18);
  for (const g of midParts) g.dispose();
  const midMesh = new THREE.Mesh(midMerged, mats.ridgeMid);
  midMesh.name = 'ridge-layer-arch';
  group.add(midMesh);

  // ── Layer 3: Far underwater blue-mist ridge silhouette ──
  const farParts: THREE.BufferGeometry[] = [];
  farParts.push(
    buildSculptedRidgeStrip(
      [
        [-48, 14.2, -13.5],
        [-35, 16.8, -15.0],
        [-22, 12.8, -15.8],
        [-11, 9.8, -16.2],
        [-3, 10.8, -16.0],
        [5, 10.2, -16.2],
        [14, 13.8, -15.4],
        [26, 17.2, -14.5],
        [44, 14.5, -13.5],
      ],
      6.2,
      5.0,
      -2.2,
      6.4,
      32,
    ),
  );
  const farMerged = paintVerticalGradient(safeMerge(farParts, true), 0x24469a, 0x4c82d4, 0, 18);
  for (const g of farParts) g.dispose();
  const farMesh = new THREE.Mesh(farMerged, mats.ridgeFar);
  farMesh.name = 'ridge-layer-far';
  group.add(farMesh);

  return group;
}
