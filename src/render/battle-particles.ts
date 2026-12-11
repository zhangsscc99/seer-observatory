import * as THREE from 'three';
import { smoothstep } from '../game/ocean-star-battle.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import { makeParticleMaterial } from './battle-vfx-materials.ts';

type ParticleKind = 'flame' | 'smoke' | 'spark' | 'ember';
type ParticleMesh = 'flame' | 'smoke' | 'spark';
const CAPACITY = { flame: 96, smoke: 24, spark: 160 } as const;
const UP = new THREE.Vector3(0, 1, 0);

export const BATTLE_PARTICLE_PHYSICS = {
  flame: { gravity: 1.8, buoyancy: 4.5, drag: 3.4, turbulence: 2.6 },
  smoke: { gravity: 1.3, buoyancy: 2.05, drag: 1.4, turbulence: 0.60 },
  spark: { gravity: 9.8, buoyancy: 0, drag: 1.85, turbulence: 0.74 },
  ember: { gravity: 1.8, buoyancy: 2.25, drag: 1.1, turbulence: 1.6 },
} as const;
const SPARK_RESTITUTION = 0.37;

interface Particle {
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  kind: ParticleKind;
  age: number;
  life: number;
  width: number;
  height: number;
  seed: number;
  bounces: number;
  settled: boolean;
}

class ParticleBatch {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly state: THREE.InstancedBufferAttribute;
  private readonly particles: Particle[];
  private readonly transform = new THREE.Object3D();
  private readonly direction = new THREE.Vector3();
  private count = 0;
  bounces = 0;

  constructor(private readonly kind: ParticleMesh) {
    const capacity = CAPACITY[kind];
    this.particles = Array.from({ length: capacity }, () => ({
      position: new THREE.Vector3(), velocity: new THREE.Vector3(), kind,
      age: 0, life: 0, width: 0, height: 0, seed: 0, bounces: 0, settled: false,
    }));
    const geometry = kind === 'spark'
      ? new THREE.OctahedronGeometry(1)
      : new THREE.SphereGeometry(1, 12, kind === 'flame' ? 12 : 8);
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
      .setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('particleState', this.state);
    this.mesh = new THREE.InstancedMesh(geometry, makeParticleMaterial(kind), capacity);
    this.mesh.name = `battle-${kind}-particles`;
    this.mesh.layers.set(INSTANCE_PASS_LAYER.main);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = { smoke: 5, flame: 6, spark: 8 }[kind];
    this.clear();
  }

  emit(kind: ParticleKind, position: THREE.Vector3, velocity: THREE.Vector3,
    life: number, width: number, height: number, seed: number): void {
    if (this.count >= this.particles.length) return;
    const p = this.particles[this.count++];
    p.position.copy(position);
    p.velocity.copy(velocity);
    p.kind = kind;
    p.age = 0;
    p.life = life;
    p.width = width;
    p.height = height;
    p.seed = seed;
    p.bounces = 0;
    p.settled = false;
  }

  update(dt: number, ground: (x: number, z: number) => number): void {
    const steps = Math.max(1, Math.ceil(Math.min(dt, 0.072) * 120));
    const step = Math.min(dt, 0.072) / steps;
    for (let i = 0; i < this.count;) {
      const p = this.particles[i];
      if (p.age + dt < p.life && !p.settled) {
        for (let j = 0; j < steps && !p.settled; j++) this.simulate(p, p.age + step * j, step, ground);
      }
      p.age += dt;
      if (p.age >= p.life) {
        this.particles[i] = this.particles[--this.count];
        this.particles[this.count] = p;
      } else {
        this.writeInstance(i++, p);
      }
    }
    this.mesh.visible = this.count > 0;
    this.mesh.count = this.count;
    if (this.count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.state.needsUpdate = true;
    }
  }

  clear(): void {
    this.mesh.visible = false;
    this.mesh.count = this.count = this.bounces = 0;
  }

  countKind(kind: ParticleKind): number {
    let total = 0;
    for (let i = 0; i < this.count; i++) total += Number(this.particles[i].kind === kind);
    return total;
  }

  private simulate(p: Particle, t: number, dt: number, ground: (x: number, z: number) => number): void {
    const { gravity, buoyancy, drag, turbulence } = BATTLE_PARTICLE_PHYSICS[p.kind];
    const swirl = p.seed + t * (p.kind === 'flame' ? 19.0 : 11.0);
    p.velocity.x += Math.sin(swirl + p.position.z * 3.1) * turbulence * dt;
    p.velocity.z += Math.cos(swirl * 0.83 + p.position.x * 2.9) * turbulence * dt;
    p.velocity.y += (buoyancy - gravity + Math.sin(swirl * 0.64) * turbulence * 0.36) * dt;
    p.velocity.multiplyScalar(1 / (1 + drag * dt));
    p.position.addScaledVector(p.velocity, dt);

    if (p.kind !== 'spark' || p.velocity.y >= 0) return;
    const floor = ground(p.position.x, p.position.z) + 0.024;
    if (p.position.y > floor) return;
    p.position.y = floor;
    if (p.bounces === 0 && p.velocity.y < -0.62) {
      this.bounces++;
      p.bounces++;
      p.velocity.y *= -SPARK_RESTITUTION;
      p.velocity.x *= 0.47;
      p.velocity.z *= 0.47;
      p.life = Math.min(p.life, t + 0.27);
    } else {
      p.settled = true;
      p.velocity.set(0, 0, 0);
      p.life = Math.min(p.life, t + 0.075);
    }
  }

  private writeInstance(index: number, p: Particle): void {
    const age = p.age / p.life;
    const fade = 1 - smoothstep((age - 0.48) / 0.52);
    const birth = 0.36 + 0.64 * smoothstep(age * (p.kind === 'spark' ? 19 : 7));
    const size = birth * (p.kind === 'smoke' ? 0.7 + age * 0.8 : 0.85 + 0.15 * fade);
    this.transform.position.copy(p.position);
    if (this.kind === 'spark' && p.velocity.lengthSq() > 1e-5) {
      this.transform.quaternion.setFromUnitVectors(UP, this.direction.copy(p.velocity).normalize());
    } else {
      this.transform.rotation.set(0, p.seed + p.age * 0.9, 0);
    }
    const length = this.kind === 'spark' ? Math.min(1.4, 0.58 + p.velocity.length() * 0.15) : 1;
    this.transform.scale.set(p.width * size, p.height * size * length, p.width * size);
    this.transform.updateMatrix();
    this.mesh.setMatrixAt(index, this.transform.matrix);
    this.state.setXYZ(index, age, fade * birth * (p.bounces ? 0.72 : 1), p.seed);
  }
}

export class BattleParticles {
  private readonly flame = new ParticleBatch('flame');
  private readonly smoke = new ParticleBatch('smoke');
  private readonly spark = new ParticleBatch('spark');
  private readonly batches = [this.smoke, this.flame, this.spark];

  constructor(group: THREE.Group) {
    group.add(...this.batches.map(({ mesh }) => mesh));
  }

  emit(kind: ParticleKind, position: THREE.Vector3, velocity: THREE.Vector3,
    life: number, width: number, height: number, seed: number): void {
    this[kind === 'ember' ? 'spark' : kind].emit(kind, position, velocity, life, width, height, seed);
  }

  update(dt: number, ground: (x: number, z: number) => number): void {
    for (const batch of this.batches) batch.update(dt, ground);
  }

  clear(): void {
    for (const batch of this.batches) batch.clear();
  }

  inspect() {
    return {
      flames: this.flame.mesh.count, smoke: this.smoke.mesh.count,
      sparks: this.spark.countKind('spark'), embers: this.spark.countKind('ember'),
      bounces: this.spark.bounces,
    };
  }
}
