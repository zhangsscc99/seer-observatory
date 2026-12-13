import * as THREE from 'three';
import { mulberry32 } from '../game/rng.ts';
import { SOFT_DEPTH } from './battle-fire-volume.ts';
import { BATTLE_NOISE_GLSL } from './battle-skill-shaders.ts';

type ParticleKind = keyof typeof BATTLE_PARTICLE_PHYSICS;

export const VORTEX_SPEED = 2.4 * Math.PI; // rad/s, +X towards +Z

export const BATTLE_PARTICLE_PHYSICS = {
  spark: { speed: 4.8, acceleration: -7.8, drag: 1.55, turbulence: 1.8, restitution: 0.36, lifetime: 0.84 },
  ember: { speed: 1.35, acceleration: 1.9, drag: 1.15, turbulence: 2.05, restitution: 0, lifetime: 1.02 },
  smoke: { speed: 0.55, acceleration: 2.4, drag: 0.95, turbulence: 1.8, restitution: 0, lifetime: 0.96 },
  flame: { speed: 1.55, acceleration: 8.4, drag: 1.8, turbulence: 4.2, restitution: 0, lifetime: 0.48 },
  cinder: { speed: 2.45, acceleration: -8.2, drag: 0.85, turbulence: 2.6, restitution: 0, lifetime: 1.25 },
  ash: { speed: 0.75, acceleration: -1.7, drag: 0.7, turbulence: 2.2, restitution: 0, lifetime: 0.94 },
  steam: { speed: 0.81, acceleration: 1.6, drag: 2.1, turbulence: 1.3, restitution: 0, lifetime: 0.61 },
  dust: { speed: 0.52, acceleration: -0.5, drag: 0.92, turbulence: 0.8, restitution: 0, lifetime: 0.56 },
  bubble: { speed: 0.39, acceleration: 5.1, drag: 2.7, turbulence: 1.1, restitution: 0, lifetime: 0.92 },
  stone: { speed: 3.8, acceleration: -10.8, drag: 0.91, turbulence: 0.92, restitution: 0, lifetime: 1.08 },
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
  landedAt: number;
  orbit: number;
  angle: number;
  radius: number;
  radialSpeed: number;
  launchRadius: number;
}

export class BattleSkillParticles {
  private readonly states: Particle[] = Array.from({ length: CAPACITY }, () => ({
    position: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'spark',
    size: 0, phase: 0, age: 0, life: 0, floor: 0, bounces: 0, floorCheck: 0, landedAt: 0, orbit: 0, angle: 0, radius: 0,
    radialSpeed: 0, launchRadius: 0,
  }));
  private readonly axis = new THREE.Vector3();
  private waterY = Infinity;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly position = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
  private readonly velocity = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
  private readonly life = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSceneDepth: { value: null }, uClip: { value: new THREE.Vector2() } },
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
        bool mist = aLife.z > 5.5 && aLife.z < 7.5;
        float elongation = aLife.z > 7.5 ? 1.04 : mist ? 0.81 : aLife.z > 4.5 ? 1.45 : aLife.z > 3.5 ? 1.5 + min(3.2, speed * 0.4)
                         : aLife.z < 0.5 ? 1.0 + min(6.0, speed * 1.24)
                         : aLife.z > 2.5 ? 1.55 + speed * 0.34 : 1.0;
        float size = aLife.x * (mist || (aLife.z > 1.5 && aLife.z < 2.5) ? (0.68 + aLife.y * 1.92) : 1.0);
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
      ${SOFT_DEPTH}
      void main() {
        float r = dot(vParticle, vParticle);
        float fade = 1.0 - smoothstep(0.20, 1.0, vLife.y);
        if (uClip.x > 0.0) fade *= smoothstep(0.0, 0.14, sceneZ() - 1.0 / gl_FragCoord.w);
        float halo = exp(-3.8 * r) * (1.0 - smoothstep(0.55, 1.0, r));
        if (vLife.z > 8.5) {
          // Tumbling chipped basalt. Several flat faces catch the fire,
          // with a narrow incandescent rim against the unlit silhouette.
          float a = vLife.w + uTime * (6.0 + vLife.w);
          vec2 p = mat2(cos(a), sin(a), -sin(a), cos(a)) * vParticle;
          p.x *= 1.36 + 0.38 * sin(a * 1.7);
          float cut = max(max(abs(p.y + 0.21 * p.x), abs(p.x - 0.26 * p.y)),
                          max(0.96 * p.x + 0.74 * p.y, -0.92 * p.x - 0.61 * p.y));
          float face = step(0.07, p.y + 0.6 * p.x) + 0.45 * step(0.3, p.x);
          float edge = smoothstep(0.51, 0.69, cut) * max(0.0, -vParticle.x + vParticle.y);
          vec3 stone = vec3(0.016, 0.007, 0.005) + vec3(0.17, 0.035, 0.009) * face
                     + vec3(1.9, 0.31, 0.02) * edge;
          gl_FragColor = vec4(stone, (1.0 - smoothstep(0.69, 0.76, cut)) * fade);
        } else if (vLife.z > 7.5) {
          float rim = smoothstep(0.32, 0.76, r) * (1.0 - smoothstep(0.76, 1.0, r));
          vec2 offset = vParticle - vec2(-0.34, 0.49);
          float glint = exp(-17.0 * dot(offset, offset));
          gl_FragColor = vec4(vec3(0.53, 1.16, 1.42) + glint,
            (0.40 * rim + 0.72 * glint) * fade * smoothstep(0.0, 0.14, vLife.y));
        } else if (vLife.z > 5.5) {
          float billow = battleNoise(vec3(vParticle * 3.6 + vLife.w, uTime * 2.9));
          float density = halo * smoothstep(0.18, 0.72, billow) * fade * smoothstep(0.0, 0.18, vLife.y);
          vec3 mist = vLife.z > 6.5 ? vec3(0.67, 0.32, 0.105) : vec3(0.74, 1.16, 1.4);
          gl_FragColor = vec4(mist, density * 0.39);
        } else if (vLife.z > 4.5) {
          float tumble = sin(vLife.w * 3.0 + uTime * 14.0);
          float chip = abs(vParticle.x + vParticle.y * tumble * 0.5) * (1.62 + tumble * 0.62)
                     + abs(vParticle.y) * (1.0 + 0.36 * vParticle.x);
          gl_FragColor = vec4(vec3(0.11,0.048,0.026), fade * (1.0 - smoothstep(0.36,0.9,chip)));
        } else if (vLife.z > 1.5 && vLife.z < 2.5) {
          float curl = battleNoise(vec3(vParticle * 2.1 + vLife.w, uTime * 1.9));
          float density = halo * smoothstep(0.22, 0.63, curl) * fade;
          gl_FragColor = vec4(mix(vec3(0.043, 0.026, 0.024), vec3(0.41, 0.18, 0.07), 0.4 * fade), density * 0.52);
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
          if (vLife.z > 2.5 && vLife.z < 3.5) {
            float swirl = battleNoise(vec3(vParticle * vec2(1.9, 3.3) + vLife.w, uTime * 5.0));
            hot = mix(vec3(0.86, 0.022, 0.002), hot, (1.0 - vLife.y) * (1.0 - vLife.y));
            halo *= smoothstep(0.17, 0.64, swirl);
          }
          if (vLife.z > 3.5 || (vLife.z > 0.5 && vLife.z < 1.5)) {
            float cooling = smoothstep(0.14, 0.94, vLife.y);
            float pulse = sin(uTime * (23.0 + 3.2 * vLife.w) + vLife.w);
            hot = mix(vec3(4.1, 1.78 + 0.63 * pulse, 0.39), vec3(0.24,0.023,0.003), cooling);
            orange *= 1.0 - 0.92 * cooling;
            spark *= 0.82 + 0.18 * pulse;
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
    lifeScale: number, floor: (x: number, z: number) => number, bias?: THREE.Vector3, vortex?: THREE.Vector3,
    remaining = Infinity, waterY = Infinity): void {
    if (vortex) this.axis.copy(vortex);
    this.waterY = waterY;
    const motion = BATTLE_PARTICLE_PHYSICS[kind];
    const random = this.random;
    for (let i = 0; i < count && this.count < CAPACITY; i++) {
      const particle = this.states[this.count++];
      const angle = random() * Math.PI * 2;
      const mist = kind === 'steam' || kind === 'dust' || kind === 'bubble';
      const distance = spread * (mist || vortex ? 0.63 + 0.37 * random() : Math.sqrt(random()));
      const outward = motion.speed * energy * (0.19 + 0.81 * random() ** 1.3);
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      particle.kind = kind;
      particle.position.set(origin.x + x * distance, origin.y + spread * random() * 0.38, origin.z + z * distance);
      if (mist || kind === 'stone') {
        const ground = floor(particle.position.x, particle.position.z);
        particle.position.y = Math.max(ground, origin.y) + 0.055;
        particle.floor = ground;
      }
      particle.velocity.set(x * outward, outward * (0.22 + random() * 0.94), z * outward);
      if (energy < 0) particle.velocity.y = 0.12;
      if (bias) particle.velocity.add(bias);
      particle.life = lifeScale * (kind === 'ember' ? 0.26 + (motion.lifetime - 0.26) * random() ** 1.45
        : motion.lifetime * (0.52 + random() * 0.48));
      particle.orbit = vortex ? VORTEX_SPEED * (0.66 + 0.26 * random()) : 0;
      particle.angle = angle;
      particle.radius = particle.launchRadius = distance;
      if (vortex) {
        // A short pressure impulse precedes entrainment. Sand barely leaves the bed.
        const sand = kind === 'dust';
        particle.radialSpeed = outward * (sand ? 3.4 : kind === 'stone' ? 1.25 : 0.47);
        particle.orbit *= sand ? 0.55 : kind === 'smoke' || kind === 'stone' ? 0.68 : 1;
        particle.velocity.y += energy * (sand ? 0.24 : mist ? 0.86 : kind === 'ash' ? 1.28 : 2.12) * (0.75 + random());
        particle.velocity.x = x * particle.radialSpeed - z * distance * particle.orbit;
        particle.velocity.z = z * particle.radialSpeed + x * distance * particle.orbit;
      }
      particle.phase = random() * Math.PI * 2;
      // Cool each cohort over its own remaining lifetime, even at the shorter tier cutoffs.
      if (remaining < Infinity) {
        const reserve = kind === 'steam' || kind === 'dust' ? 0.15 : kind === 'smoke' ? 0.10 : 0.025;
        particle.life = Math.min(particle.life, remaining - reserve - 0.068 * particle.phase / (2 * Math.PI));
      }
      particle.age = particle.bounces = particle.floorCheck = 0;
      particle.landedAt = 0;
      if (kind === 'spark') particle.floor = floor(particle.position.x, particle.position.z);
      const size = 0.37 + random() * 0.63;
      particle.size = kind === 'stone' ? 0.037 + 0.10 * size ** 2
        : kind === 'bubble' ? 0.014 + 0.037 * size ** 2 : mist ? (0.18 + 0.15 * size) * (vortex ? 0.68 : 1)
        : kind === 'ash' ? 0.008 + 0.014 * size
        : kind === 'ember' ? 0.009 + 0.036 * size ** 2 : kind === 'smoke' ? (0.13 + spread * 0.58) * size
        : kind === 'flame' ? (0.046 + spread * 0.23) * size * (vortex ? 0.67 : 1) : (0.011 + 0.020 * size) * Math.min(1.8, Math.sqrt(Math.abs(energy)));
    }
  }

  advance(seconds: number, floor: (x: number, z: number) => number, syncAge = false): void {
    const elapsed = this.remainder + Math.max(0, seconds);
    this.remainder = Math.min(0.083, elapsed);
    // A dropped frame may skip physics steps, never the end of a charge's cooling window.
    if (syncAge && elapsed > this.remainder) {
      for (let i = 0; i < this.count; i++) this.states[i].age += elapsed - this.remainder;
    }
    while (this.remainder >= STEP) {
      this.remainder -= STEP;
      for (let i = this.count - 1; i >= 0; i--) {
        const p = this.states[i];
        p.age += STEP;
        const { drag, acceleration, turbulence, restitution } = BATTLE_PARTICLE_PHYSICS[p.kind];
        const { velocity, position } = p;
        const temperature = Math.max(0, 1 - p.age / p.life);
        const buoyancy = p.kind === 'flame' || p.kind === 'smoke' ? temperature * temperature : 1;
        const flow = p.age * 11.2 + p.phase + (p.kind === 'flame' ? position.y * 3.1 : 0);
        if (p.orbit) {
          const sand = p.kind === 'dust';
          const ash = p.kind === 'ash';
          const swirl = Math.sin(flow);
          // Drag damps the initial radial impulse. Conserve angular momentum up to
          // the inner gas speed, then release cooling flakes into the outer wake.
          const suction = sand ? 1.65 : p.kind === 'bubble' ? 1.28 : ash ? 0.86 : 0.76;
          const slip = (ash || p.kind === 'cinder') ? 1.05 * (1 - temperature) : 0;
          p.radialSpeed += (slip - suction * p.radius + 0.24 * turbulence * swirl - p.radialSpeed) * (7 * STEP);
          p.radius = Math.max(0.18, p.radius + p.radialSpeed * STEP);
          const spin = Math.min(1.48, p.launchRadius / p.radius) * (1 + 0.08 * swirl);
          // Large chips fall back ballistically. The updraft catches light
          // chips just after the shock front passes.
          const stone = p.kind === 'stone';
          const entrained = stone ? Math.min(1, Math.max(0, (p.age - 0.055) * 8)) : 1;
          p.angle += p.orbit * spin * STEP * entrained;
          const x = this.axis.x + Math.cos(p.angle) * p.radius;
          const z = this.axis.z + Math.sin(p.angle) * p.radius;
          velocity.x = (x - position.x) / STEP;
          velocity.z = (z - position.z) / STEP;
          // In the column the updraft still carries flakes after their glow
          // dies. Free sparks outside the vortex retain their ballistic path.
          const lift = stone ? Math.max(0, 20 - 160 * p.size) * entrained * temperature
            : sand ? -3.7 : ash ? 2.5 + 2.1 * temperature : p.kind === 'ember' ? 4.3 * temperature
            : p.kind === 'cinder' ? 8.2 + 1.8 * temperature : 0;
          velocity.y += (lift + acceleration * buoyancy + Math.sin(flow * 1.23) * turbulence * 0.58
            - velocity.y * (drag + (ash ? 1.2 : 0))) * STEP;
        } else {
          velocity.x += Math.sin(flow + position.z * 0.86) * turbulence * STEP;
          velocity.z += Math.cos(flow * 0.78 - position.x * 0.92) * turbulence * STEP;
          velocity.y += (acceleration * buoyancy + Math.sin(flow * 1.23) * turbulence * 0.38) * STEP;
          velocity.multiplyScalar(1 - STEP * drag);
        }
        position.addScaledVector(velocity, STEP);
        if (p.kind === 'dust' || p.kind === 'stone') {
          if (p.age >= p.floorCheck) {
            p.floor = floor(position.x, position.z);
            p.floorCheck = p.age + 0.075;
          }
          if (position.y < p.floor + 0.016) {
            if (p.kind === 'stone') p.life = p.age;
            position.y = p.floor + 0.016;
            velocity.y = 0;
            p.orbit *= 0.94;
          }
        }
        if (p.kind === 'bubble' && position.y >= this.waterY) p.life = p.age;
        if (p.kind === 'spark' && velocity.y < 0 && position.y < p.floor + 0.21) {
          if (p.age >= p.floorCheck) {
            p.floor = floor(position.x, position.z);
            p.floorCheck = p.age + 0.04;
          }
          if (position.y < p.floor + 0.016) {
            position.y = p.floor + 0.016;
            velocity.y *= -restitution;
            p.size *= p.bounces === 0 ? 1.42 : 0.57;
            velocity.x *= 0.59;
            velocity.z *= 0.59;
            if (!p.bounces) p.landedAt = p.age;
            p.bounces++;
            this.bounces++;
            p.life = Math.min(p.life, p.age + (p.bounces === 1 ? 0.205 : 0.035));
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
      const { position, velocity, size, age, life, kind, phase, landedAt } = this.states[i];
      this.position.setXYZ(i, position.x, position.y, position.z);
      this.velocity.setXYZ(i, velocity.x, velocity.y, velocity.z);
      // Re-ignite briefly on contact, then cool over the remaining bounce.
      const progress = landedAt ? (age - landedAt) / (life - landedAt) : age / life;
      this.life.setXYZW(i, size, progress, KINDS.indexOf(kind), phase);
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
