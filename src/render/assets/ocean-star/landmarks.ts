// Multi-layered distant sculpted underwater sapphire-cerulean ridge backdrop (`ridge-backdrop`)
// matching REF1 layout & REF5/REF6 underwater blue rock volume, reef arch & water-column depth.
// (All 7 other hero landmarks are built directly from their compressed Tripo GLB assets — zero placeholders.)
import * as THREE from 'three';
import type { OceanStarMaterials } from './materials.ts';
import { paintVerticalGradient, safeMerge } from './props.ts';

/**
 * Build a faceted 3D mountain ridge strip along an array of (x, crestY, z) control points,
 * with sculpted front-facing rock planes, crisp beveled crest, and subtle strata variation.
 */
function buildSculptedRidgeStrip(
  crestPoints: Array<[number, number, number]>,
  frontSpreadZ: number,
  backSpreadZ: number,
  baseY: number,
  seedOffset: number,
): THREE.BufferGeometry {
  const segs = crestPoints.length - 1;
  const rows = 4; // base-front -> mid-front -> crest -> back
  const cols = segs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [cx, cy, cz] = crestPoints[c];
      const frac = c / Math.max(1, segs);
      // Deterministic faceted geological ridges (no smooth rubbery tubes!)
      const facetNoise =
        Math.sin(c * 2.15 + seedOffset) * 0.95 +
        Math.cos(c * 3.7 - seedOffset * 0.6) * 0.55;

      let x = cx;
      let y = cy;
      let z = cz;

      if (r === 0) {
        // Front toe grounded firmly below horizon
        x = cx + facetNoise * 0.45;
        y = baseY;
        z = cz + frontSpreadZ + Math.sin(c * 1.8 + seedOffset) * 1.1;
      } else if (r === 1) {
        // Mid-slope stepped shoulder facet (catches directional sunlight like REF1's rock planes)
        x = cx + facetNoise * 0.6;
        y = baseY + (cy - baseY) * (0.54 + 0.08 * Math.sin(c * 2.9 + seedOffset));
        z = cz + frontSpreadZ * 0.46 + facetNoise * 0.7;
      } else if (r === 2) {
        // Sharp sunlit crest line
        x = cx;
        y = cy;
        z = cz;
      } else {
        // Back slope descending behind crest
        x = cx;
        y = baseY;
        z = cz - backSpreadZ;
      }

      positions.push(x, y, z);
      uvs.push(frac * 4.0, r / (rows - 1));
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
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/**
 * 8. `ridge-backdrop`
 * Multi-layered panoramic indigo-violet mountain ridges + sculpted arch & sweeping horn peak
 * calibrated to REF1 (left-to-right valley dip, arched sky aperture, right sweeping crest) + REF2 depth.
 */
export function buildRidgeBackdrop(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();

  // ── Layer 1: Near-mid sculpted faceted indigo-violet cliff massif (organic peaks, NO flat wedge!) ──
  const nearParts: THREE.BufferGeometry[] = [];

  // Left sculpted ridge massif descending organically behind pitted-cliff into the central valley
  nearParts.push(
    buildSculptedRidgeStrip(
      [
        [-38, 19.5, 2.5],
        [-30, 21.8, 3.0],
        [-23, 18.2, 3.8],
        [-17, 15.8, 4.6],
        [-12, 11.4, 5.0],
        [-7.5, 7.6, 4.8],
        [-3.0, 6.0, 4.2],
        [2.0, 7.4, 3.8],
        [7.0, 9.8, 3.2],
      ],
      6.0,
      4.5,
      -2.0,
      1.2,
    ),
  );

  // Right sculpted multi-peak indigo-violet range sweeping gracefully behind orange-coral & sandstone-terrace
  nearParts.push(
    buildSculptedRidgeStrip(
      [
        [-3.5, 5.6, 2.0],
        [1.5, 7.4, 2.3],
        [6.0, 10.4, 2.6],
        [10.5, 13.8, 2.8],
        [14.5, 15.6, 2.6],
        [19.0, 13.4, 2.8],
        [24.5, 16.8, 2.4],
        [31.0, 18.6, 2.0],
        [39.0, 15.2, 1.5],
      ],
      5.4,
      4.8,
      -2.0,
      3.7,
    ),
  );

  const nearMerged = paintVerticalGradient(safeMerge(nearParts, true), 0x204286, 0x427ec8, -1, 21);
  for (const g of nearParts) g.dispose();
  const nearMesh = new THREE.Mesh(nearMerged, mats.ridgeNear);
  nearMesh.name = 'ridge-layer-near';
  nearMesh.receiveShadow = false;
  group.add(nearMesh);

  // ── Layer 2: Mid-far iconic REF1 broad sweeping indigo-violet reef arch & layered crest ──
  const midParts: THREE.BufferGeometry[] = [];

  // Sweeping underwater reef arch spanning the central valley (lowered slightly so the water surface & god rays shine above!)
  const archCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-12.5, 5.2, -2.8),
    new THREE.Vector3(-7.0, 9.8, -3.4),
    new THREE.Vector3(-1.2, 12.6, -3.8),
    new THREE.Vector3(4.6, 11.4, -3.4),
    new THREE.Vector3(10.2, 8.0, -2.6),
  ]);
  const archTube = new THREE.TubeGeometry(archCurve, 22, 1.0, 6, false);
  const aPos = archTube.attributes.position;
  const aCenter = new THREE.Vector3();
  const aV = new THREE.Vector3();
  for (let i = 0; i <= 22; i++) {
    const t = i / 22;
    archCurve.getPointAt(t, aCenter);
    const rx = 2.15 - Math.sin(t * Math.PI) * 0.58;
    const ry = 1.85 - Math.sin(t * Math.PI) * 0.52;
    for (let j = 0; j <= 6; j++) {
      const idx = i * 7 + j;
      aV.fromBufferAttribute(aPos, idx).sub(aCenter);
      aV.set(aV.x * rx, aV.y * ry, aV.z * 1.15).add(aCenter);
      aPos.setXYZ(idx, aV.x, aV.y, aV.z);
    }
  }
  const archFlat = archTube.toNonIndexed();
  archFlat.computeVertexNormals();
  midParts.push(archFlat);

  // Broad sweeping organic secondary reef-horn curving up to upper-right (REF1/REF5/REF6 signature silhouette)
  const hornCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-8.5, 7.6, -4.6),
    new THREE.Vector3(-2.4, 11.6, -4.8),
    new THREE.Vector3(3.8, 14.4, -5.0),
    new THREE.Vector3(11.4, 17.2, -5.0),
  ]);
  const hornTube = new THREE.TubeGeometry(hornCurve, 18, 1.0, 6, false);
  const hPos = hornTube.attributes.position;
  const hCenter = new THREE.Vector3();
  const hV = new THREE.Vector3();
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    hornCurve.getPointAt(t, hCenter);
    const r = 2.15 * Math.pow(1 - t * 0.72, 1.05);
    for (let j = 0; j <= 6; j++) {
      const idx = i * 7 + j;
      hV.fromBufferAttribute(hPos, idx).sub(hCenter).multiplyScalar(r).add(hCenter);
      hPos.setXYZ(idx, hV.x, hV.y, hV.z);
    }
  }
  const hornFlat = hornTube.toNonIndexed();
  hornFlat.computeVertexNormals();
  midParts.push(hornFlat);

  const midMerged = paintVerticalGradient(safeMerge(midParts, true), 0x224c98, 0x4a8cd4, 4, 19);
  for (const g of midParts) g.dispose();
  const midMesh = new THREE.Mesh(midMerged, mats.ridgeMid);
  midMesh.name = 'ridge-layer-arch';
  group.add(midMesh);

  // ── Layer 3: Far underwater blue-mist ridge silhouette (deep cyan-blue water column attenuation) ──
  const farParts: THREE.BufferGeometry[] = [];
  farParts.push(
    buildSculptedRidgeStrip(
      [
        [-48, 14.5, -13.5],
        [-35, 17.5, -15.0],
        [-22, 13.2, -15.8],
        [-11, 10.2, -16.2],
        [-3, 11.4, -16.0],
        [5, 10.6, -16.2],
        [14, 14.2, -15.4],
        [26, 17.8, -14.5],
        [44, 14.8, -13.5],
      ],
      6.0,
      5.0,
      -2.0,
      6.4,
    ),
  );
  const farMerged = paintVerticalGradient(safeMerge(farParts, true), 0x2456a4, 0x4e98dc, 0, 19);
  for (const g of farParts) g.dispose();
  const farMesh = new THREE.Mesh(farMerged, mats.ridgeFar);
  farMesh.name = 'ridge-layer-far';
  group.add(farMesh);

  return group;
}
