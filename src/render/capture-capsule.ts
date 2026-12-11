import * as THREE from 'three';
import type { CapsuleId } from '../game/inventory.ts';

export const CAPSULE_RENDER_SIZE = 112;
const PALETTES = {
  'basic-capsule': { upper: 0xf3faff, lower: 0x9daaba, metal: 0x687b8c, light: 0xd8edff },
  'advanced-capsule': { upper: 0x44eaec, lower: 0x428cdf, metal: 0x507087, light: 0x82f7ff },
  'super-capsule': { upper: 0xffc951, lower: 0xfff2d9, metal: 0xb28d4c, light: 0xffdf8b },
} as const satisfies Record<CapsuleId, Record<string, number>>;

function shell(transmission: number, roughness: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    transmission, roughness, clearcoat: 1, clearcoatRoughness: 0.16, ior: 1.38,
    thickness: 0.56, attenuationDistance: 0.58, emissiveIntensity: 0.12,
  });
}

export class CaptureCapsule {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
  private readonly model = new THREE.Group();
  private readonly upper = shell(0.91, 0.18);
  private readonly lower = shell(0.87, 0.23);
  private readonly band = new THREE.MeshPhysicalMaterial({ metalness: 0.82, roughness: 0.22, clearcoat: 0.8 });
  private readonly button = new THREE.MeshPhysicalMaterial({ metalness: 0.30, roughness: 0.24, clearcoat: 1 });
  private readonly core = new THREE.MeshPhysicalMaterial({ roughness: 0.26, clearcoat: 0.65 });
  private readonly trim = new THREE.MeshPhysicalMaterial({ roughness: 0.25, clearcoat: 0.7, emissiveIntensity: 0.45 });
  private renderer?: THREE.WebGLRenderer;
  private variant?: CapsuleId;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const upper = new THREE.Mesh(new THREE.SphereGeometry(0.48, 16, 5, 0, 2 * Math.PI, 0, Math.PI / 2), this.upper);
    const lower = new THREE.Mesh(new THREE.SphereGeometry(0.48, 16, 5, 0, 2 * Math.PI, Math.PI / 2, Math.PI / 2), this.lower);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.50, 0.16, 16), this.band);
    const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.503, 0.503, 0.025, 16, 1, true), this.trim);
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.19, 0.105, 16), this.button);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.245, 12, 6), this.core);
    upper.position.y = 0.075;
    lower.position.y = -0.075;
    button.position.y = 0.557;
    this.model.add(upper, lower, band, trim, button, core);

    const key = new THREE.DirectionalLight(0xffffff, 3.4);
    key.position.set(-3, 4, 5);
    const rim = new THREE.DirectionalLight(0xe3f5ff, 2.7);
    rim.position.set(3, 1.4, 0.6);
    this.scene.add(this.model, key, rim, new THREE.HemisphereLight(0xffffff, 0x677b99, 1.55));
    this.camera.position.set(0, 0.22, 2.75);
    this.camera.lookAt(0, 0.025, 0);
  }

  paintIcon(id: CapsuleId, canvas: HTMLCanvasElement): void {
    this.draw(id, 0.32, -0.22, 0.65);
    const context = canvas.getContext('2d');
    context?.drawImage(this.canvas, 0, 0, canvas.width, canvas.height);
  }

  animate(id: CapsuleId, flight: number, flash: number): void {
    const spin = flight * Math.PI * 2;
    const pitch = 0.32 + spin;
    const glow = 0.65 + 3 * flash;
    if (this.variant !== id || this.model.rotation.x !== pitch || this.core.emissiveIntensity !== glow) {
      this.draw(id, pitch, -0.22 + spin, glow);
    }
  }

  private draw(id: CapsuleId, pitch: number, yaw: number, glow: number): void {
    this.select(id);
    this.model.rotation.set(pitch, yaw, -0.57);
    this.core.emissiveIntensity = glow;
    if (!this.renderer) {
      // A small separate pass keeps glass transmission from redrawing the ocean.
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
      this.renderer.setSize(CAPSULE_RENDER_SIZE, CAPSULE_RENDER_SIZE, false);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.transmissionResolutionScale = 0.75;
    }
    this.renderer.render(this.scene, this.camera);
  }

  private select(id: CapsuleId): void {
    if (id === this.variant) return;
    this.variant = id;
    const colors = PALETTES[id];
    this.upper.color.setHex(colors.upper);
    this.upper.attenuationColor.setHex(colors.upper);
    this.upper.emissive.setHex(colors.upper);
    this.lower.color.setHex(colors.lower);
    this.lower.attenuationColor.setHex(colors.lower);
    this.lower.emissive.setHex(colors.lower);
    this.band.color.setHex(colors.metal);
    this.button.color.setHex(colors.light);
    this.core.color.setHex(colors.light);
    this.core.emissive.setHex(colors.light);
    this.trim.color.setHex(colors.light);
    this.trim.emissive.setHex(colors.light);
  }
}
