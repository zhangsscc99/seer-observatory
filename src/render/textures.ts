// Procedural contact-shadow texture reused under the Seer hero robot.
import * as THREE from 'three';

function radialTexture(stops: [number, string][], size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let cachedContactShadow: THREE.CanvasTexture | null = null;

/** Shared radial alpha contact shadow generated once for the hero robot. */
export function contactShadowTexture(): THREE.CanvasTexture {
  if (!cachedContactShadow) {
    cachedContactShadow = radialTexture(
      [
        [0, 'rgba(20, 34, 52, 0.85)'],
        [0.42, 'rgba(20, 34, 52, 0.68)'],
        [0.72, 'rgba(24, 42, 64, 0.25)'],
        [1, 'rgba(24, 42, 64, 0)'],
      ],
      128,
    );
  }
  return cachedContactShadow;
}
