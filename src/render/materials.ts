// Shared materials for the Seer hero robot procedural fallback.
// Uses lightweight Lambert materials so frame-1 cold start never stalls compiling
// an extra PBR shader before seer-express.glb loads asynchronously.
import * as THREE from 'three';
import { PAL } from './palette.ts';

const lambert = (p: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial =>
  new THREE.MeshLambertMaterial(p);

/** Emissive that reads as a bright accent after ACES tone mapping. */
export function glow(
  hex: number,
  gain = 1.6,
  opts: THREE.MeshBasicMaterialParameters = {},
): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ ...opts });
  m.color.setHex(hex).multiplyScalar(gain);
  return m;
}

export const MAT = {
  hull: lambert({ color: PAL.hullWhite, side: THREE.DoubleSide }),
  hullShade: lambert({ color: PAL.hullShade, side: THREE.DoubleSide }),
  metal: lambert({ color: 0x6b7f98, side: THREE.DoubleSide }),
  visor: lambert({ color: PAL.visor }),
};
