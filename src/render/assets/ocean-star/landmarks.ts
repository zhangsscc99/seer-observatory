// Multi-layered 4-distance distant sculpted underwater reef silhouettes (`ridge-backdrop`)
// + seamless abyssal seabed basin adapted from `web3A/distantMountains.ts` (`createMountainBasin`, A24).
// Matches REF1 layout & REF5/REF6 smooth-beveled geological strata, rocky sweeping reef arch,
// progressive layer-by-layer underwater fogging, and unobstructed upper Snell water window.
import * as THREE from 'three';
import type { OceanStarMaterials } from './materials.ts';
import { paintVerticalGradient, safeMerge } from './props.ts';

export interface DistantBackdropMeta {
  layerCount: number;
  layerNames: string[];
  hasAbyssalBasin: boolean;
}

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
  subdivisions = 40,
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

      const waveA = Math.sin(frac * Math.PI * 6.0 + seedOffset) * 0.78;
      const waveB = Math.cos(frac * Math.PI * 11.5 - seedOffset * 0.7) * 0.42;
      const ridgeFacet = Math.sin(frac * Math.PI * 19.0 + seedOffset * 1.3) * 0.18;
      const strata = waveA + waveB + ridgeFacet;

      let x = cx;
      let y = cy;
      let z = cz;

      if (r === 0) {
        x = cx + strata * 0.35;
        y = baseY;
        z = cz + frontSpreadZ + waveA * 0.95;
      } else if (r === 1) {
        x = cx + strata * 0.44;
        y = baseY + (cy - baseY) * (0.28 + 0.045 * waveA);
        z = cz + frontSpreadZ * 0.74 + strata * 0.58;
      } else if (r === 2) {
        x = cx + strata * 0.48;
        y = baseY + (cy - baseY) * (0.56 + 0.055 * waveB);
        z = cz + frontSpreadZ * 0.44 + strata * 0.52;
      } else if (r === 3) {
        x = cx + strata * 0.28;
        y = baseY + (cy - baseY) * (0.85 + 0.03 * waveA);
        z = cz + frontSpreadZ * 0.18 + strata * 0.24;
      } else if (r === 4) {
        x = cx;
        y = cy + ridgeFacet * 0.45;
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
 * Sculpt a faceted geological underwater rock arch or horn along a 3D spline.
 * Replaces smooth "plastic pipe" TubeGeometry with beveled angular reef rock ribs,
 * grounded buttress feet, and organic craggy crest variation (REF5/REF6!).
 */
function buildSculptedRockArch(
  points: THREE.Vector3[],
  opts: {
    tubularSegs: number;
    radialSegs: number;
    baseRadiusX: number;
    baseRadiusY: number;
    midThinning: number;
    taperEnd?: number;
    cragSeed: number;
  },
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const tube = new THREE.TubeGeometry(curve, opts.tubularSegs, 1.0, opts.radialSegs, false);
  const pos = tube.attributes.position;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();
  const cols = opts.radialSegs + 1;

  for (let i = 0; i <= opts.tubularSegs; i++) {
    const t = i / opts.tubularSegs;
    curve.getPointAt(t, center);

    // Wide grounded footings at arch roots, graceful sculpted span at crown
    const archSpan = Math.sin(t * Math.PI);
    const taper = opts.taperEnd !== undefined ? Math.pow(1.0 - t * opts.taperEnd, 1.12) : 1.0;
    const footFlare = 1.0 + Math.pow(1.0 - archSpan, 3.0) * 0.65;
    const rx = (opts.baseRadiusX - archSpan * opts.midThinning) * taper * footFlare;
    const ry = (opts.baseRadiusY - archSpan * opts.midThinning * 0.82) * taper * (0.92 + footFlare * 0.12);
    const cragT =
      Math.sin(t * Math.PI * 7.0 + opts.cragSeed) * 0.14 +
      Math.cos(t * Math.PI * 13.0 - opts.cragSeed * 0.6) * 0.08;

    for (let j = 0; j < cols; j++) {
      const idx = i * cols + j;
      const theta = (j / opts.radialSegs) * Math.PI * 2;
      v.fromBufferAttribute(pos, idx).sub(center);

      // Sculpted hexagonal-beveled rock cleavage instead of circular pipe cross-section!
      const facet = 0.86 + 0.18 * Math.cos(theta * 3.0 + t * 5.0 + opts.cragSeed);
      const dorsalFin = Math.max(0, Math.sin(theta)) * (0.22 + 0.14 * Math.sin(t * Math.PI * 9.0));
      const flatBelly = v.y < 0 ? 0.78 : 1.0 + dorsalFin;
      const scaleMod = (1.0 + cragT) * facet;

      v.set(
        v.x * rx * scaleMod,
        v.y * ry * scaleMod * flatBelly,
        v.z * (rx * 0.85) * scaleMod,
      ).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }

  tube.computeVertexNormals();
  return tube;
}

/**
 * Seamless outer abyssal seabed basin floor extending beyond the 72x66m playable heightfield
 * out to 155m radius, adapted from `web3A/distantMountains.ts` (`createMountainBasin`, A24).
 * Fades smoothly into benthic height fog so no horizon seam or void ever shows.
 */
function createUnderwaterAbyssalBasin(mats: OceanStarMaterials): THREE.Mesh {
  const segments = 96;
  const innerRadius = 31.0;
  const outerRadius = 155.0;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const cx = Math.sin(angle);
    const cz = -Math.cos(angle);
    positions.push(cx * innerRadius, -2.4, cz * innerRadius + 24.5);
    positions.push(cx * outerRadius, -4.6, cz * outerRadius + 24.5);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);

  const material = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vWorldPoint;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPoint = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldPoint;
      uniform vec3 uHorizonColor;
      uniform vec3 uBasinColor;
      uniform float uNearClear;
      void main() {
        float dist = length(vWorldPoint - cameraPosition);
        float depth = 0.0175 * max(0.0, dist - uNearClear);
        float mistFactor = 1.0 - exp(-depth * depth);
        gl_FragColor = vec4(mix(uBasinColor, uHorizonColor, clamp(mistFactor, 0.0, 1.0)), 1.0);
        #include <colorspace_fragment>
      }
    `,
    uniforms: {
      uHorizonColor: { value: mats.shared.uFogFarColor.value.clone() },
      uBasinColor: { value: new THREE.Color(0x123e8c) },
      uNearClear: mats.shared.uHeightFogNearClear,
    },
    fog: false,
    depthWrite: true,
  });

  const basin = new THREE.Mesh(geometry, material);
  basin.name = 'ridge-abyssal-basin';
  basin.renderOrder = 0;
  return basin;
}

/**
 * 8. `ridge-backdrop`
 * 4-layer staggered distant underwater reef silhouettes + sculpted rock arch + abyssal seabed basin
 * with progressive layer-by-layer underwater fogging (REF1/REF2/REF5/REF6 + web3A/distantMountains.ts).
 */
export function buildRidgeBackdrop(mats: OceanStarMaterials): THREE.Group {
  const group = new THREE.Group();
  const layerNames: string[] = [];

  // ── Layer 1 (Near-mid, z_local +2..+5, world z ~ -21..-24, fogScale 0.45): Flanking sculpted sapphire reef massifs ──
  {
    const nearParts: THREE.BufferGeometry[] = [];
    nearParts.push(
      buildSculptedRidgeStrip(
        [
          [-42, 18.8, 2.2],
          [-32, 20.2, 2.8],
          [-23.5, 17.0, 3.6],
          [-16.8, 13.8, 4.4],
          [-11.8, 9.8, 4.8],
          [-7.6, 6.4, 4.6],
          [-3.0, 4.6, 4.0],
          [2.0, 5.8, 3.6],
          [6.8, 8.6, 3.0],
        ],
        6.2,
        4.6,
        -2.4,
        1.2,
        40,
      ),
    );
    nearParts.push(
      buildSculptedRidgeStrip(
        [
          [-3.0, 4.4, 1.8],
          [1.8, 6.0, 2.2],
          [6.5, 9.0, 2.5],
          [11.2, 12.8, 2.7],
          [15.6, 15.6, 2.5],
          [20.8, 14.2, 2.6],
          [26.5, 16.8, 2.2],
          [33.0, 18.6, 1.8],
          [42.0, 15.2, 1.4],
        ],
        5.8,
        4.8,
        -2.4,
        3.7,
        40,
      ),
    );

    const nearMerged = paintVerticalGradient(safeMerge(nearParts, true), 0x162b78, 0x3a5cc2, -1.5, 19.5);
    for (const g of nearParts) g.dispose();
    const nearMesh = new THREE.Mesh(nearMerged, mats.ridgeNear);
    nearMesh.name = 'ridge-layer-1-near';
    nearMesh.receiveShadow = false;
    group.add(nearMesh);
    layerNames.push(nearMesh.name);
  }

  // ── Layer 2 (Mid-far, z_local -3..-7, world z ~ -30..-34, fogScale 0.68): Sculpted geological reef arch + sweeping rock horn ──
  {
    const midParts: THREE.BufferGeometry[] = [];

    // Grounded sculpted stone reef arch (faceted rocky cross-section, NOT a smooth uniform pipe!)
    midParts.push(
      buildSculptedRockArch(
        [
          new THREE.Vector3(-14.2, 1.8, -2.4),
          new THREE.Vector3(-8.8, 8.2, -3.4),
          new THREE.Vector3(-2.4, 11.4, -4.0),
          new THREE.Vector3(4.2, 9.8, -3.5),
          new THREE.Vector3(10.8, 4.2, -2.6),
        ],
        {
          tubularSegs: 42,
          radialSegs: 10,
          baseRadiusX: 1.95,
          baseRadiusY: 1.65,
          midThinning: 0.62,
          cragSeed: 1.4,
        },
      ),
    );

    // Sweeping sculpted rocky ridge horn rising gently behind the arch toward upper-right (REF5/REF6!)
    midParts.push(
      buildSculptedRockArch(
        [
          new THREE.Vector3(-9.4, 5.2, -5.6),
          new THREE.Vector3(-3.0, 10.2, -6.2),
          new THREE.Vector3(3.6, 13.0, -6.4),
          new THREE.Vector3(10.6, 15.2, -6.2),
        ],
        {
          tubularSegs: 34,
          radialSegs: 10,
          baseRadiusX: 2.15,
          baseRadiusY: 1.85,
          midThinning: 0.28,
          taperEnd: 0.72,
          cragSeed: 3.9,
        },
      ),
    );

    // Mid-distance flanking sculpted rock shoulder linking arch roots to seabed
    midParts.push(
      buildSculptedRidgeStrip(
        [
          [-38, 16.0, -6.0],
          [-24, 14.4, -6.8],
          [-14, 9.6, -6.4],
          [-6, 6.2, -6.2],
          [4, 6.8, -6.4],
          [15, 11.8, -6.6],
          [28, 16.4, -6.0],
          [42, 14.0, -5.6],
        ],
        5.5,
        4.6,
        -2.6,
        2.5,
        36,
      ),
    );

    const midMerged = paintVerticalGradient(safeMerge(midParts, true), 0x1e388c, 0x466fd0, 1.0, 17.5);
    for (const g of midParts) g.dispose();
    const midMesh = new THREE.Mesh(midMerged, mats.ridgeMid);
    midMesh.name = 'ridge-layer-2-mid';
    group.add(midMesh);
    layerNames.push(midMesh.name);
  }

  // ── Layer 3 (Far, z_local -16..-20, world z ~ -42..-46, fogScale 0.88): Misty distant cerulean reef peaks ──
  {
    const farParts: THREE.BufferGeometry[] = [];
    farParts.push(
      buildSculptedRidgeStrip(
        [
          [-54, 16.5, -16.0],
          [-38, 20.4, -17.5],
          [-24, 17.6, -18.2],
          [-13, 15.6, -18.8],
          [-4.5, 16.4, -19.0],
          [4.0, 14.8, -18.6],
          [13.5, 18.0, -18.0],
          [26.0, 21.0, -17.0],
          [46.0, 17.4, -15.8],
        ],
        6.6,
        5.2,
        -3.0,
        6.4,
        36,
      ),
    );

    const farMerged = paintVerticalGradient(safeMerge(farParts, true), 0x1e4a9e, 0x4282d6, -1.0, 20.5);
    for (const g of farParts) g.dispose();
    const farMesh = new THREE.Mesh(farMerged, mats.ridgeFar);
    farMesh.name = 'ridge-layer-3-far';
    group.add(farMesh);
    layerNames.push(farMesh.name);
  }

  // ── Layer 4 (Ultra-far abyssal horizon, z_local -34..-40, world z ~ -60..-66, fogScale 1.0): Deep sea-mountain mist silhouettes ──
  {
    const abyssParts: THREE.BufferGeometry[] = [];
    abyssParts.push(
      buildSculptedRidgeStrip(
        [
          [-78, 21.5, -34.0],
          [-56, 26.8, -36.5],
          [-36, 23.2, -38.0],
          [-18, 21.4, -39.0],
          [-2, 19.6, -39.5],
          [14, 21.8, -38.5],
          [32, 25.8, -37.0],
          [54, 22.8, -35.5],
          [78, 19.6, -33.5],
        ],
        8.5,
        6.0,
        -4.2,
        9.1,
        32,
      ),
    );

    const abyssMerged = paintVerticalGradient(safeMerge(abyssParts, true), 0x164ea4, 0x2f7dd4, -2.0, 24.0);
    for (const g of abyssParts) g.dispose();
    const abyssMesh = new THREE.Mesh(abyssMerged, mats.ridgeAbyss);
    abyssMesh.name = 'ridge-layer-4-abyss';
    group.add(abyssMesh);
    layerNames.push(abyssMesh.name);
  }

  // Seamless outer abyssal seabed floor basin (adapted from web3A/distantMountains.ts)
  const basin = createUnderwaterAbyssalBasin(mats);
  group.add(basin);

  group.userData.distantBackdrop = {
    layerCount: layerNames.length,
    layerNames,
    hasAbyssalBasin: true,
  } satisfies DistantBackdropMeta;

  return group;
}
