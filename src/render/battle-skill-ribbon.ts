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
        float profile = 1.0 - smoothstep(0.44, 0.98, width + (breakup - 0.4) * 0.42);
        float core = 1.0 - smoothstep(0.02, 0.38, width);
        vec3 outer = mix(vec3(1.38, 0.043, 0.003), vec3(0.01, 0.54, 1.40), uShock);
        vec3 col = mix(outer, vec3(3.7, 1.76, 0.28), core * (0.40 + 0.60 * breakup));
        float along = smoothstep(0.0, 0.26, vStrip.x) * (1.0 - smoothstep(0.86, 1.0, vStrip.x));
        gl_FragColor = vec4(col, along * profile * (0.53 + 0.45 * breakup) * uOpacity);
      }
    `,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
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
      const breadth = width * (0.06 + 0.44 * t);
      const spread = width * Math.sin(t * Math.PI) * (shock ? 0.62 : 0.51);
      for (let strip = 0; strip < strips; strip++) {
        const angle = STRIP_ANGLES[strip] + t * (shock ? 6.4 : 3.5) - time * 10;
        const shift = Math.cos(angle) * spread;
        const riseOffset = Math.sin(angle) * spread;
        const side = Math.cos(angle + 0.6) * breadth;
        const rise = Math.sin(angle + 0.6) * breadth;
        const vertex = (strip * (segments + 1) + i) * 2;
        const x = this.point.x + sideways.x * shift;
        const y = this.point.y + riseOffset;
        const z = this.point.z + sideways.z * shift;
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
