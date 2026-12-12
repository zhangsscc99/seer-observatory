import * as THREE from 'three';
import { mulberry32 } from '../game/rng.ts';
import { BATTLE_NOISE_GLSL } from './battle-skill-shaders.ts';

type ParticleKind = 'spark' | 'ember' | 'smoke' | 'flame';

export const BATTLE_PARTICLE_PHYSICS = {
  spark: { speed: 4.8, acceleration: -7.8, drag: 1.55, turbulence: 1.8, restitution: 0.36, lifetime: 0.84 },
  ember: { speed: 1.35, acceleration: 1.9, drag: 1.15, turbulence: 2.05, restitution: 0, lifetime: 0.72 },
  smoke: { speed: 0.55, acceleration: 0.58, drag: 1.4, turbulence: 0.96, restitution: 0, lifetime: 0.96 },
  flame: { speed: 1.55, acceleration: 3.6, drag: 2.8, turbulence: 2.05, restitution: 0, lifetime: 0.48 },
} as const;

const KINDS = Object.keys(BATTLE_PARTICLE_PHYSICS) as ParticleKind[];
const CAPACITY = 448;
const STEP = 1 / 120;

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  kind: ParticleKind;
  size: number;
  phase: number;
  age: number;
  life: number;
  floor: number;
  bounces: number;
  floorCheck: number;
}

export class BattleSkillParticles {
  private readonly states: Particle[] = Array.from({ length: CAPACITY }, () => ({
    position: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'spark',
    size: 0, phase: 0, age: 0, life: 0, floor: 0, bounces: 0, floorCheck: 0,
  }));
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly position = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
  private readonly velocity = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
  private readonly life = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      attribute vec3 aVelocity;
      attribute vec4 aLife;
      varying vec2 vParticle;
      varying vec4 vLife;
      void main() {
        vec4 center = modelViewMatrix * vec4(aCenter, 1.0);
        vec2 dir = (modelViewMatrix * vec4(aVelocity, 0.0)).xy + vec2(0.0001, 0.0);
        float speed = length(dir);
        dir /= speed;
        vec2 side = vec2(dir.y, -dir.x);
        float elongation = aLife.z < 0.5 ? 1.0 + min(6.0, speed * 1.24)
                         : aLife.z > 2.5 ? 1.55 + speed * 0.34 : 1.0;
        float size = aLife.x * (aLife.z > 1.5 && aLife.z < 2.5 ? (0.65 + aLife.y * 1.04) : 1.0);
        center.xy += (position.x * side + position.y * dir * elongation) * size;
        vParticle = position.xy;
        vLife = aLife;
        gl_Position = projectionMatrix * center;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vParticle;
      varying vec4 vLife;
      ${BATTLE_NOISE_GLSL}
      void main() {
        float r = dot(vParticle, vParticle);
        float fade = 1.0 - smoothstep(0.20, 1.0, vLife.y);
        float halo = exp(-3.8 * r) * (1.0 - smoothstep(0.55, 1.0, r));
        if (vLife.z > 1.5 && vLife.z < 2.5) {
          float curl = battleNoise(vec3(vParticle * 2.1 + vLife.w, uTime * 1.9));
          float density = halo * smoothstep(0.22, 0.63, curl) * fade;
          gl_FragColor = vec4(mix(vec3(0.043, 0.026, 0.024), vec3(0.41, 0.18, 0.07), 0.4 * fade), density * 0.42);
        } else {
          float core = exp(-13.0 * r);
          if (vLife.z < 0.5) {
            // A pointed, velocity-aligned glint with a longer tail than head.
            float tip = abs(vParticle.x) * 3.1 + abs(vParticle.y - 0.18) * 1.25;
            core = 1.0 - smoothstep(0.20, 0.97, tip);
          }
          vec3 orange = vec3(2.0, 0.21, 0.014);
          vec3 hot = mix(vec3(2.1, 0.68, 0.09), vec3(3.7, 2.40, 0.88), max(core, 0.28 * fade));
          float spark = 0.84 + 0.16 * cos(uTime * 39.0 + vLife.w);
          if (vLife.z > 2.5) {
            float swirl = battleNoise(vec3(vParticle * vec2(1.9, 3.3) + vLife.w, uTime * 5.0));
            halo *= smoothstep(0.17, 0.64, swirl);
          }
          gl_FragColor = vec4(mix(orange, hot, clamp(core + fade * 0.62, 0.0, 1.0)), max(halo * 0.56, core) * fade * spark);
        }
      }
    `,
    transparent: true, depthWrite: false,
  });
  readonly mesh = new THREE.Mesh(this.geometry, this.material);
  private random = mulberry32(0);
  private remainder = 0;
  count = 0;
  bounces = 0;

  constructor() {
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    this.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.geometry.setAttribute('aCenter', this.position.setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aVelocity', this.velocity.setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aLife', this.life.setUsage(THREE.DynamicDrawUsage));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 13;
    this.reset(0);
  }

  reset(seed: number): void {
    this.count = this.bounces = this.remainder = 0;
    this.geometry.instanceCount = 0;
    this.mesh.visible = false;
    this.random = mulberry32(seed);
  }

  emit(kind: ParticleKind, count: number, origin: THREE.Vector3, spread: number, energy: number,
    lifeScale: number, floor: (x: number, z: number) => number, bias?: THREE.Vector3): void {
    const motion = BATTLE_PARTICLE_PHYSICS[kind];
    const random = this.random;
    for (let i = 0; i < count && this.count < CAPACITY; i++) {
      const particle = this.states[this.count++];
      const angle = random() * Math.PI * 2;
      const distance = spread * Math.sqrt(random());
      const outward = motion.speed * energy * (0.19 + 0.81 * random() ** 1.3);
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      particle.kind = kind;
      particle.position.set(origin.x + x * distance, origin.y + spread * random() * 0.38, origin.z + z * distance);
      particle.velocity.set(x * outward, outward * (0.22 + random() * 0.94), z * outward);
      if (bias) particle.velocity.add(bias);
      particle.life = motion.lifetime * lifeScale * (0.52 + random() * 0.48);
      particle.phase = random() * Math.PI * 2;
      particle.age = particle.bounces = particle.floorCheck = 0;
      particle.floor = kind === 'spark' ? floor(particle.position.x, particle.position.z) : -Infinity;
      const size = 0.37 + random() * 0.63;
      particle.size = kind === 'smoke' ? (0.13 + spread * 0.58) * size
        : kind === 'flame' ? (0.046 + spread * 0.23) * size : (0.011 + 0.020 * size) * Math.min(1.8, Math.sqrt(energy));
    }
  }

  advance(seconds: number, floor: (x: number, z: number) => number): void {
    this.remainder = Math.min(0.083, this.remainder + Math.max(0, seconds));
    while (this.remainder >= STEP) {
      this.remainder -= STEP;
      for (let i = this.count - 1; i >= 0; i--) {
        const p = this.states[i];
        p.age += STEP;
        const { drag, acceleration, turbulence, restitution } = BATTLE_PARTICLE_PHYSICS[p.kind];
        const { velocity, position } = p;
        const flow = p.age * 11.2 + p.phase;
        velocity.x += Math.sin(flow + position.z * 0.86) * turbulence * STEP;
        velocity.z += Math.cos(flow * 0.78 - position.x * 0.92) * turbulence * STEP;
        velocity.y += (acceleration + Math.sin(flow * 1.23) * turbulence * 0.38) * STEP;
        velocity.multiplyScalar(1 - STEP * drag);
        position.addScaledVector(velocity, STEP);
        if (p.kind === 'spark' && velocity.y < 0 && position.y < p.floor + 0.21) {
          if (p.age >= p.floorCheck) {
            p.floor = floor(position.x, position.z);
            p.floorCheck = p.age + 0.04;
          }
          if (position.y < p.floor + 0.016) {
            position.y = p.floor + 0.016;
            velocity.y *= -restitution;
            velocity.x *= 0.59;
            velocity.z *= 0.59;
            p.bounces++;
            this.bounces++;
            p.life = Math.min(p.life, p.age + (p.bounces === 1 ? 0.16 : 0.035));
          }
        }
        if (p.age >= p.life) {
          this.states[i] = this.states[--this.count];
          this.states[this.count] = p;
        }
      }
    }
  }

  updateMesh(time: number): void {
    this.mesh.visible = this.count > 0;
    this.geometry.instanceCount = this.count;
    if (!this.count) return;
    this.material.uniforms.uTime.value = time;
    for (let i = 0; i < this.count; i++) {
      const { position, velocity, size, age, life, kind, phase } = this.states[i];
      this.position.setXYZ(i, position.x, position.y, position.z);
      this.velocity.setXYZ(i, velocity.x, velocity.y, velocity.z);
      this.life.setXYZW(i, size, age / life, KINDS.indexOf(kind), phase);
    }
    for (const attribute of [this.position, this.velocity, this.life]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  contactLights(lights: readonly THREE.Vector4[]): void {
    for (const [index, light] of lights.entries()) {
      if (index < this.count) {
        const { position: { x, y, z }, age, life } = this.states[index];
        light.set(x, y, z, 1 - age / life);
      } else light.set(0, 0, 0, 0);
    }
  }
}
