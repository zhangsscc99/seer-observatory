// Dual-Batch Soft Contact Shadows & Seam AO Decals for Ocean Star · Coral Shoal.
// Adapted from internal reference `web3A/contactShadow.ts` (A24):
//   - Renders ALL seabed prop/rock/coral/landmark contact shadows in strictly 2 draw calls:
//     1) `RadialContactShadows` — soft radial deep-ocean indigo AO decals under rocks, corals,
//        mushrooms, crystals, small corals, and seabed shell clusters.
//     2) `LinearContactShadows` — directional seam-gradient AO strips tucked along cliff bases
//        (`pitted-cliff`), `sandstone-terrace` risers, `cave-opening` rock ledges, and reef walls.
//   - Upgraded over flat-street web3A with heightfield terrain-normal alignment (`terrainHeightAt`
//     central-difference slope normal) + `polygonOffset` (-3, -3) to prevent clipping or floating on slopes.
import * as THREE from 'three';
import { terrainHeightAt } from '../../../game/ocean-star.ts';

export interface RadialContactSpec {
  x: number;
  z: number;
  sx: number;
  sz: number;
  rotY?: number;
  yOffset?: number;
  sediment?: boolean;
}

export interface LinearContactSpec {
  x: number;
  z: number;
  length: number;
  depth: number;
  rotY: number; // 0 = dark edge at -Z fading to +Z; PI/2 = dark edge at -X fading to +X
  yOffset?: number;
}

export interface OceanStarContactShadowResult {
  group: THREE.Group;
  radialCount: number;
  linearCount: number;
  totalCount: number;
  drawCalls: number;
  dispose: () => void;
}

let cachedRadialTex: THREE.CanvasTexture | null = null;
let cachedLinearTex: THREE.CanvasTexture | null = null;

export function createUnderwaterContactTextures(): { radial: THREE.CanvasTexture; linear: THREE.CanvasTexture } {
  if (!cachedRadialTex) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 3, 64, 64, 62);
    // Soft deep underwater indigo-violet AO (REF5/REF6 shadow hue, never muddy black!)
    g.addColorStop(0, 'rgba(14, 34, 78, 0.80)');
    g.addColorStop(0.38, 'rgba(18, 44, 92, 0.56)');
    g.addColorStop(0.70, 'rgba(24, 56, 108, 0.20)');
    g.addColorStop(1, 'rgba(24, 56, 108, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    cachedRadialTex = new THREE.CanvasTexture(c);
    cachedRadialTex.colorSpace = THREE.SRGBColorSpace;
    cachedRadialTex.anisotropy = 4;
    cachedRadialTex.needsUpdate = true;
  }

  if (!cachedLinearTex) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    // Directional wall-to-seabed seam shadow: dense along top (-Z) edge, smoothly fading outward,
    // with soft tapered horizontal ends so strips never show hard rectangular corners.
    const gradV = ctx.createLinearGradient(0, 0, 0, 128);
    gradV.addColorStop(0.0, 'rgba(14, 34, 78, 0.78)');
    gradV.addColorStop(0.32, 'rgba(18, 44, 94, 0.48)');
    gradV.addColorStop(0.68, 'rgba(24, 58, 112, 0.16)');
    gradV.addColorStop(1.0, 'rgba(24, 58, 112, 0.0)');
    ctx.fillStyle = gradV;
    ctx.fillRect(0, 0, 128, 128);

    // Taper left & right ends smoothly using destination-in mask
    ctx.globalCompositeOperation = 'destination-in';
    const gradH = ctx.createLinearGradient(0, 0, 128, 0);
    gradH.addColorStop(0.0, 'rgba(255,255,255,0)');
    gradH.addColorStop(0.14, 'rgba(255,255,255,1)');
    gradH.addColorStop(0.86, 'rgba(255,255,255,1)');
    gradH.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradH;
    ctx.fillRect(0, 0, 128, 128);
    ctx.globalCompositeOperation = 'source-over';

    cachedLinearTex = new THREE.CanvasTexture(c);
    cachedLinearTex.colorSpace = THREE.SRGBColorSpace;
    cachedLinearTex.anisotropy = 4;
    cachedLinearTex.needsUpdate = true;
  }

  return { radial: cachedRadialTex, linear: cachedLinearTex };
}

/** Compute local terrain surface normal at (x, z) so contact shadow decals conform to sloped seabed. */
function sampleTerrainNormal(heightAt: typeof terrainHeightAt, x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const eps = 0.35;
  const hL = heightAt(x - eps, z);
  const hR = heightAt(x + eps, z);
  const hD = heightAt(x, z - eps);
  const hU = heightAt(x, z + eps);
  return out.set(hL - hR, 2 * eps, hD - hU).normalize();
}

/**
 * Default directional cliff/terrace/cave wall-to-seabed seam AO strips for Ocean Star's
 * major architectural/geological features (mirrors web3A `linearSpecs` wall seam decals).
 */
export function buildDefaultOceanStarLinearSeams(): LinearContactSpec[] {
  return [
    // Left `pitted-cliff` base-to-sand contact seam strips curving along left edge
    { x: -7.4, z: 3.6, length: 5.4, depth: 2.3, rotY: Math.PI * 0.42 },
    { x: -8.0, z: -0.6, length: 6.4, depth: 2.5, rotY: Math.PI * 0.50 },
    { x: -7.6, z: -5.4, length: 5.8, depth: 2.4, rotY: Math.PI * 0.62 },
    // `emblem-slab` rear/base seam into cliff skirt
    { x: -5.2, z: 4.1, length: 2.8, depth: 1.5, rotY: 0.24 },
    // `sandstone-terrace` ascending step-base seam shadows (grounds the cream steps onto wet sand!)
    { x: 5.1, z: -7.0, length: 5.2, depth: 1.85, rotY: -Math.PI * 0.32 },
    { x: 6.3, z: -8.6, length: 5.0, depth: 1.75, rotY: -Math.PI * 0.32 },
    { x: 7.4, z: -10.3, length: 5.2, depth: 1.85, rotY: -Math.PI * 0.32 },
    // `cave-opening` lower rock apron & cave mouth floor threshold seams
    { x: 8.6, z: -2.0, length: 5.8, depth: 2.3, rotY: -Math.PI * 0.56 },
    { x: 9.4, z: -5.0, length: 4.8, depth: 2.0, rotY: -Math.PI * 0.44 },
    { x: 8.2, z: 1.6, length: 4.6, depth: 1.9, rotY: -Math.PI * 0.68 },
    // Midground reef margin behind orange-coral & north basin seam
    { x: -1.0, z: -13.4, length: 7.2, depth: 2.2, rotY: 0.04 },
    { x: -5.8, z: -11.4, length: 5.2, depth: 1.9, rotY: 0.28 },
  ];
}

/**
 * Builds the dual-batch InstancedMesh contact shadow group (`RadialContactShadows` + `LinearContactShadows`).
 * Total render cost: strictly 2 draw calls for 160+ grounded AO decals!
 */
export function createOceanStarContactShadows(
  radialSpecs: RadialContactSpec[],
  linearSpecs: LinearContactSpec[],
  heightAt = terrainHeightAt,
  sunDirection?: { value: THREE.Vector3 },
): OceanStarContactShadowResult {
  const group = new THREE.Group();
  group.name = 'OceanStarContactShadows';
  const disposables: Array<{ dispose: () => void }> = [];

  const { radial: radialTex, linear: linearTex } = createUnderwaterContactTextures();

  // Horizontal unit plane facing +Y (conforms to terrain normal via quaternion)
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  planeGeo.rotateX(-Math.PI / 2);
  disposables.push(planeGeo);

  const radialMat = new THREE.MeshBasicMaterial({
    map: radialTex,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const linearMat = new THREE.MeshBasicMaterial({
    map: linearTex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  disposables.push(radialMat, linearMat);

  const UP = new THREE.Vector3(0, 1, 0);
  const surfN = new THREE.Vector3();
  const qTilt = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const dummy = new THREE.Object3D();

  let drawCalls = 0;

  if (radialSpecs.length > 0) {
    // The upstream face of each silt lip catches light. Keep the lee side
    // in contact shade and fade both into the existing sand texture.
    planeGeo.setAttribute('sediment', new THREE.InstancedBufferAttribute(
      Float32Array.from(radialSpecs, (s) => s.sediment ? 1 : 0), 1,
    ));
    radialMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSiltSun = sunDirection ?? { value: new THREE.Vector3(0, 1, 0) };
      // The sun stays in world space as individual stones turn. Carry the
      // signed exposure across the quad so the lip tapers into the lee.
      shader.vertexShader = /* glsl */ `
        attribute float sediment;
        uniform vec3 uSiltSun;
        varying float vSediment;
        varying float vExposure;
      ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        vSediment = sediment;
        vec3 radial = normalize(instanceMatrix[0].xyz) * position.x
                    + normalize(instanceMatrix[2].xyz) * position.z;
        vExposure = dot(uSiltSun, radial);
      `);
      shader.fragmentShader = 'varying float vSediment; varying float vExposure;\n' + shader.fragmentShader.replace(
        '#include <map_fragment>', /* glsl */ `
          #include <map_fragment>
          if (vSediment > 0.5) {
            vec2 uv = vMapUv * 2.0 - 1.0;
            float r = length(uv) + 0.035 * sin(uv.y * 11.0 + uv.x * 6.0);
            float lip = smoothstep(0.49, 0.66, r) * (1.0 - smoothstep(0.66, 0.92, r));
            float sun = smoothstep(-0.11, 0.11, vExposure);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.91, 0.79, 0.52), lip * sun);
            diffuseColor.a = opacity * (0.89 * (1.0 - smoothstep(0.31, 0.72, r)) + lip * (0.08 + 0.08 * sun));
          }`,
      );
    };
    const radialInst = new THREE.InstancedMesh(planeGeo, radialMat, radialSpecs.length);
    radialInst.name = 'RadialContactShadows';
    radialInst.renderOrder = 1;
    for (let i = 0; i < radialSpecs.length; i++) {
      const s = radialSpecs[i];
      const y = heightAt(s.x, s.z) + (s.yOffset ?? 0.024);
      sampleTerrainNormal(heightAt, s.x, s.z, surfN);
      qTilt.setFromUnitVectors(UP, surfN);
      qYaw.setFromAxisAngle(UP, s.rotY ?? 0);
      dummy.position.set(s.x, y, s.z);
      dummy.quaternion.copy(qTilt).multiply(qYaw);
      dummy.scale.set(s.sx, 1, s.sz);
      dummy.updateMatrix();
      radialInst.setMatrixAt(i, dummy.matrix);
    }
    radialInst.instanceMatrix.needsUpdate = true;
    group.add(radialInst);
    drawCalls++;
  }

  if (linearSpecs.length > 0) {
    const linearInst = new THREE.InstancedMesh(planeGeo, linearMat, linearSpecs.length);
    linearInst.name = 'LinearContactShadows';
    linearInst.renderOrder = 1;
    for (let i = 0; i < linearSpecs.length; i++) {
      const s = linearSpecs[i];
      const y = heightAt(s.x, s.z) + (s.yOffset ?? 0.028);
      sampleTerrainNormal(heightAt, s.x, s.z, surfN);
      qTilt.setFromUnitVectors(UP, surfN);
      qYaw.setFromAxisAngle(UP, s.rotY);
      dummy.position.set(s.x, y, s.z);
      dummy.quaternion.copy(qTilt).multiply(qYaw);
      dummy.scale.set(s.length, 1, s.depth);
      dummy.updateMatrix();
      linearInst.setMatrixAt(i, dummy.matrix);
    }
    linearInst.instanceMatrix.needsUpdate = true;
    group.add(linearInst);
    drawCalls++;
  }

  const dispose = (): void => {
    for (const d of disposables) d.dispose();
  };

  return {
    group,
    radialCount: radialSpecs.length,
    linearCount: linearSpecs.length,
    totalCount: radialSpecs.length + linearSpecs.length,
    drawCalls,
    dispose,
  };
}
