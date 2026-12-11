import * as THREE from 'three';
import normal from '../../assets/ui/capsules/capsule-normal.png?url';
import mid from '../../assets/ui/capsules/capsule-mid.png?url';
import high from '../../assets/ui/capsules/capsule-high.png?url';
import superCapsule from '../../assets/ui/capsules/capsule-super.png?url';
import ultimate from '../../assets/ui/capsules/capsule-ultimate.png?url';
import type { CapsuleId } from '../game/inventory.ts';
import { BATTLE_CAPTURE_FLIGHT_MS, BATTLE_CAPTURE_IMPACT_MS, smoothstep } from '../game/ocean-star-battle.ts';

export const CAPSULE_IMAGES = {
  'basic-capsule': normal,
  'advanced-capsule': mid,
  'high-capsule': high,
  'super-capsule': superCapsule,
  'ultimate-capsule': ultimate,
} as const satisfies Record<CapsuleId, string>;

function spriteTexture(icon: HTMLImageElement): THREE.DataTexture {
  const { naturalWidth: width, naturalHeight: height } = icon;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.drawImage(icon, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);

  // Weight RGB by alpha in linear light before the GPU filters the mip levels.
  const color = new THREE.Color();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0 || data[i + 3] === 255) continue;
    const alpha = data[i + 3] / 255;
    color.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace)
      .multiplyScalar(alpha).getRGB(color, THREE.SRGBColorSpace);
    data[i] = color.r * 255;
    data[i + 1] = color.g * 255;
    data[i + 2] = color.b * 255;
  }
  const texture = new THREE.DataTexture(new Uint8Array(data.buffer), width, height);
  texture.name = icon.currentSrc;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  // The decoded image rows start at the top, while the sprite's UVs start at the bottom.
  texture.offset.y = 1;
  texture.repeat.y = -1;
  texture.needsUpdate = true;
  return texture;
}

export class CaptureCapsule {
  private readonly scene = new THREE.Scene();
  private readonly material = new THREE.SpriteMaterial({
    sizeAttenuation: false, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  });
  private readonly sprite = new THREE.Sprite(this.material);
  private readonly textures = new WeakMap<HTMLImageElement, THREE.DataTexture>();

  constructor() {
    this.sprite.visible = false;
    this.sprite.frustumCulled = false;
    this.scene.add(this.sprite);
    this.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        #ifdef USE_MAP
          diffuseColor.rgb /= max(sampledDiffuseColor.a, 0.00001);
        #endif
      `);
    };
  }

  update(icon: HTMLImageElement, elapsed: number, from: THREE.Vector3, to: THREE.Vector3,
    camera: THREE.PerspectiveCamera, viewport: HTMLCanvasElement): number {
    const flight = THREE.MathUtils.clamp(elapsed / BATTLE_CAPTURE_FLIGHT_MS, 0, 1);
    const impact = THREE.MathUtils.clamp((elapsed - BATTLE_CAPTURE_FLIGHT_MS) /
      (BATTLE_CAPTURE_IMPACT_MS - BATTLE_CAPTURE_FLIGHT_MS), 0, 1);
    const flash = impact < 0.60 ? Math.sin(Math.PI * impact / 0.60) : 0;
    this.sprite.visible = impact < 1 && icon.complete && icon.naturalWidth > 0;
    if (!this.sprite.visible) return flash;

    let map = this.textures.get(icon);
    if (!map) {
      map = spriteTexture(icon);
      this.textures.set(icon, map);
    }
    if (!this.material.map) this.material.needsUpdate = true;
    this.material.map = map;

    const arc = Math.sin(Math.PI * flight);
    this.sprite.position.lerpVectors(from, to, 1 - (1 - flight) ** 2);
    this.sprite.position.y += 0.45 * arc;
    const pixels = THREE.MathUtils.clamp(viewport.clientWidth * 0.30, 112, 142);
    const pulse = 1 + 0.10 * arc - 0.72 * smoothstep(impact);
    const height = 2 * pixels * pulse / (viewport.clientHeight * camera.projectionMatrix.elements[5]);
    this.sprite.scale.set(height * icon.naturalWidth / icon.naturalHeight, height, 1);
    this.material.rotation = -0.25 + 0.55 * flight + 0.09 * flash;
    this.material.color.setScalar(1 + 0.24 * flash);
    this.material.opacity = 1 - smoothstep((impact - 0.66) / 0.34);
    return flash;
  }

  hide(): void {
    this.sprite.visible = false;
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    if (!this.sprite.visible) return;
    const autoClear = renderer.autoClear;
    const { calls, triangles } = renderer.info.render;
    try {
      // Composite after the water and color grade to preserve the PNG colors.
      renderer.autoClear = false;
      renderer.render(this.scene, camera);
      return {
        calls: renderer.info.render.calls - (renderer.info.autoReset ? 0 : calls),
        triangles: renderer.info.render.triangles - (renderer.info.autoReset ? 0 : triangles),
      };
    } finally {
      renderer.autoClear = autoClear;
    }
  }
}
