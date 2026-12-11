import * as THREE from 'three';
import { BATTLE_NOISE_GLSL } from './battle-skill-shaders.ts';

const SEGMENTS = 26;
const STRIPS = 3;
const STRIP_ANGLES = [0.26, 2.27, -1.21] as const;

export class BattleSkillRibbon {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly positions = new THREE.BufferAttribute(new Float32Array(STRIPS * (SEGMENTS + 1) * 6), 3);
  private readonly uvs = new THREE.BufferAttribute(new Float32Array(STRIPS * (SEGMENTS + 1) * 4), 2);
  private readonly indices = new THREE.BufferAttribute(new Uint16Array(STRIPS * SEGMENTS * 6), 1);
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uShock: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vStrip;
      varying vec3 vWorld;
      void main() {
        vStrip = uv;
        vWorld = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vStrip;
      varying vec3 vWorld;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uShock;
      ${BATTLE_NOISE_GLSL}
      void main() {
        float breakup = battleNoise(vec3(vWorld.xz * 7.0, vStrip.x * 5.0 + uTime * 7.0));
        float width = abs(vStrip.y * 2.0 - 1.0);
        float profile = 1.0 - smoothstep(0.16, 1.0, width + breakup * (0.39 - uShock * 0.17));
        float edge = exp(-6.0 * width) * 0.70;
        vec3 col = mix(vec3(1.52, 0.092, 0.008), vec3(2.4, 1.23, 0.32), edge);
        col = mix(col, vec3(0.30, 0.95, 1.48), uShock * (0.69 - edge * 0.48));
        float along = smoothstep(0.0, 0.17, vStrip.x) * (1.0 - smoothstep(0.91, 1.0, vStrip.x));
        gl_FragColor = vec4(col, along * profile * (0.39 + 0.54 * breakup) * uOpacity);
      }
    `,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
  });
  readonly mesh = new THREE.Mesh(this.geometry, this.material);
  private readonly point = new THREE.Vector3();
  private loadedSegmentCount = 0;
  private loadedStripCount = 0;
  segments = 0;

  constructor() {
    this.geometry.setAttribute('position', this.positions.setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv', this.uvs.setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(this.indices.setUsage(THREE.DynamicDrawUsage));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.hide();
  }

  hide(): void {
    this.mesh.visible = false;
    this.segments = 0;
    this.geometry.setDrawRange(0, 0);
  }

  update(segments: number, strips: number, width: number, opacity: number, time: number, shock: boolean,
    sideways: THREE.Vector3, sample: (t: number, point: THREE.Vector3) => void): void {
    this.segments = segments * strips;
    this.mesh.visible = opacity > 0;
    this.material.uniforms.uOpacity.value = opacity;
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uShock.value = Number(shock);
    const reindex = segments !== this.loadedSegmentCount || strips !== this.loadedStripCount;
    this.loadedSegmentCount = segments;
    this.loadedStripCount = strips;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      sample(t, this.point);
      const breadth = width * (0.24 + 0.76 * t) * (0.85 + 0.15 * Math.sin(t * 19.0 - time * 19.0));
      for (let strip = 0; strip < strips; strip++) {
        const angle = STRIP_ANGLES[strip];
        const side = Math.cos(angle) * breadth;
        const rise = Math.sin(angle) * breadth;
        const vertex = (strip * (segments + 1) + i) * 2;
        const { x, y, z } = this.point;
        this.positions.setXYZ(vertex, x - sideways.x * side, y - rise, z - sideways.z * side);
        this.positions.setXYZ(vertex + 1, x + sideways.x * side, y + rise, z + sideways.z * side);
        this.uvs.setXY(vertex, t, 0);
        this.uvs.setXY(vertex + 1, t, 1);
        if (reindex && i < segments) this.indices.array.set([vertex, vertex + 1, vertex + 2, vertex + 2, vertex + 1, vertex + 3],
          (strip * segments + i) * 6);
      }
    }
    this.positions.needsUpdate = this.uvs.needsUpdate = true;
    if (reindex) this.indices.needsUpdate = true;
    this.geometry.setDrawRange(0, this.segments * 6);
  }
}
