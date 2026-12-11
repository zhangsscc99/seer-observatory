import * as THREE from 'three';
import { smoothstep } from '../game/ocean-star-battle.ts';
import type { FireSkillEffect } from '../game/inventory.ts';
import { supportHeightAt, type OceanStarWorld } from '../game/ocean-star.ts';
import { mulberry32 } from '../game/rng.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import { BattleParticles } from './battle-particles.ts';
import { makeRibbonMaterial, makeWaveMaterial } from './battle-vfx-materials.ts';
import type { QualityTier } from './quality.ts';

export const BATTLE_VFX_QUALITY = {
  low: { particles: 0.42, duration: 0.78, trailSamples: 8 },
  medium: { particles: 0.70, duration: 0.90, trailSamples: 15 },
  high: { particles: 1, duration: 1, trailSamples: 24 },
} as const;

export const BATTLE_FIRE_PROFILES = {
  spark: { flameRadius: 0, flameHeight: 0, burnMs: 0, ringRadius: 1.09, burstSparks: 114, burstFlames: 0 },
  'flame-wheel': { flameRadius: 0.50, flameHeight: 1.04, burnMs: 1370, ringRadius: 0.78, burstSparks: 26, burstFlames: 13 },
  'blazing-charge': { flameRadius: 1.40, flameHeight: 2.82, burnMs: 1490, ringRadius: 2.18, burstSparks: 74, burstFlames: 39 },
} as const;
const SPARK_SHELL_MS = 380;
const SPARK_SCATTER_MS = 140;
const SPARK_SHELL_RADIUS = 0.71;
const TWO_PI = 2 * Math.PI;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const FORWARD = new THREE.Vector3(0, 0, 1);

function vfxMesh(geometry: THREE.BufferGeometry, material: THREE.ShaderMaterial) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = material.name;
  mesh.layers.set(INSTANCE_PASS_LAYER.main);
  mesh.visible = false;
  return mesh;
}

class SpeedRibbon {
  private readonly samples = Array.from({ length: BATTLE_VFX_QUALITY.high.trailSamples }, () => ({
    point: new THREE.Vector3(), time: 0,
  }));
  private readonly positions = new THREE.BufferAttribute(new Float32Array(this.samples.length * 6), 3)
    .setUsage(THREE.DynamicDrawUsage);
  private readonly freshness = new THREE.BufferAttribute(new Float32Array(this.samples.length * 2), 1)
    .setUsage(THREE.DynamicDrawUsage);
  private readonly geometry = new THREE.BufferGeometry();
  private readonly previous = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly mesh = vfxMesh(this.geometry, makeRibbonMaterial());
  private head = 0;
  private count = 0;
  private nextSample = 0;
  private previousTime = 0;
  segments = 0;

  constructor(group: THREE.Group) {
    const uv: number[] = [];
    const faces: number[] = [];
    for (let i = 0; i < this.samples.length; i++) {
      uv.push(0, 0, 0, 1);
      const v = i * 2;
      if (i > 0) faces.push(v - 2, v - 1, v, v, v - 1, v + 1);
    }
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('freshness', this.freshness);
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geometry.setIndex(faces);
    this.geometry.setDrawRange(0, 0);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    group.add(this.mesh);
  }

  record(now: number, point: THREE.Vector3, lifetime: number, limit: number): void {
    if (this.count === 0) {
      this.previous.copy(point);
      this.previousTime = this.nextSample = now;
    }
    const interval = lifetime / (limit - 1);
    this.nextSample = Math.max(this.nextSample, now - lifetime);
    while (this.nextSample <= now) {
      const sample = this.samples[this.head];
      const mix = (this.nextSample - this.previousTime) / Math.max(1, now - this.previousTime);
      sample.point.copy(this.previous).lerp(point, mix);
      sample.time = this.nextSample;
      this.head = (this.head + 1) % this.samples.length;
      this.count = Math.min(this.count + 1, limit);
      this.nextSample += interval;
    }
    this.previous.copy(point);
    this.previousTime = now;
  }

  update(now: number, lifetime: number, viewPosition: THREE.Vector3, hot: boolean): void {
    const sample = (i: number) => this.samples[(this.head - this.count + i + this.samples.length) % this.samples.length];
    while (this.count && now - sample(0).time >= lifetime) this.count--;
    this.segments = Math.max(0, this.count - 1);
    this.mesh.visible = this.segments > 0;
    this.geometry.setDrawRange(0, this.segments * 6);
    if (this.segments === 0) return;
    for (let i = 0; i < this.count; i++) {
      const { point, time } = sample(i);
      const before = sample(Math.max(0, i - 1)).point;
      const after = sample(Math.min(this.count - 1, i + 1)).point;
      const fresh = 1 - (now - time) / lifetime;
      const width = (hot ? 0.23 : 0.19) * fresh ** 0.63;
      this.eye.subVectors(viewPosition, point);
      this.axis.subVectors(after, before).cross(this.eye).normalize().multiplyScalar(width);
      for (let edge = 0; edge < 2; edge++) {
        const direction = 2 * edge - 1;
        this.positions.setXYZ(i * 2 + edge, point.x + this.axis.x * direction, point.y + this.axis.y * direction,
          point.z + this.axis.z * direction);
        this.freshness.setX(i * 2 + edge, fresh);
      }
    }
    this.positions.needsUpdate = this.freshness.needsUpdate = true;
    this.mesh.material.uniforms.uTime.value = now / 1000;
    this.mesh.material.uniforms.uHeat.value = Number(hot);
  }

  clear(): void {
    this.head = this.count = this.segments = 0;
    this.mesh.visible = false;
    this.geometry.setDrawRange(0, 0);
  }
}

type Profile = (typeof BATTLE_FIRE_PROFILES)[FireSkillEffect];
type Quality = (typeof BATTLE_VFX_QUALITY)[QualityTier];

export class OceanStarBattleVfx {
  private readonly group = new THREE.Group();
  private readonly particles = new BattleParticles(this.group);
  private readonly ribbon = new SpeedRibbon(this.group);
  private readonly shell = vfxMesh(new THREE.SphereGeometry(1, 40, 24), makeWaveMaterial(false));
  private readonly ring = vfxMesh(new THREE.TorusGeometry(1, 0.032, 8, 64).rotateX(-Math.PI / 2), makeWaveMaterial(true));
  private readonly emitter = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly launch = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly towardCamera = new THREE.Vector3();
  private readonly groundCache = new Map<number, number>();
  private random = mulberry32(0);
  private skill?: FireSkillEffect;
  private quality: Quality = BATTLE_VFX_QUALITY.high;
  private lastFrame = 0;
  private nextTrailParticles = 0;
  private nextFlames = 0;
  private nextSmoke = 0;
  private nextEmbers = 0;
  private impactEmitted = false;
  private sparksEmitted = false;
  private waveRadius = 0;
  private ringRadius = 0;
  private heat = 0;
  private scorch = 0;

  constructor(private readonly world: OceanStarWorld) {
    this.group.name = 'ocean-star-battle-skill-vfx';
    this.ring.renderOrder = 5;
    this.shell.renderOrder = 7;
    this.group.add(this.shell, this.ring);
  }

  begin(parent: THREE.Group, skill: FireSkillEffect, tier: QualityTier, now: number, seed: number): void {
    this.clear();
    this.skill = skill;
    this.quality = BATTLE_VFX_QUALITY[tier];
    this.lastFrame = now;
    this.random = mulberry32(seed);
    parent.add(this.group);
  }

  burnStrength(impactAge: number): number {
    const duration = this.skill ? BATTLE_FIRE_PROFILES[this.skill].burnMs * this.quality.duration : 0;
    if (!duration || impactAge < 0) return 0;
    return smoothstep(impactAge / 135) * (1 - smoothstep((impactAge / duration - 0.66) / 0.34));
  }

  update(now: number, age: number, impactAge: number, flight: number, attacker: THREE.Vector3, defender: THREE.Vector3,
    enemyHeight: number, backward: THREE.Vector3, viewPosition: THREE.Vector3): number {
    if (!this.skill) return 0;
    const dt = Math.max(0, now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const profile = BATTLE_FIRE_PROFILES[this.skill];
    const spark = this.skill === 'spark';
    const trailLife = (spark ? 146 : 204) * this.quality.duration;
    this.waveRadius = this.ringRadius = this.heat = 0;
    this.scorch = this.burnStrength(impactAge);
    this.shell.visible = this.ring.visible = false;

    if (impactAge < 0 && flight > 0) {
      if (spark) {
        this.launch.copy(attacker).addScaledVector(backward, -0.25);
        this.launch.y += 0.39;
        this.aim.copy(defender);
        this.aim.y += enemyHeight * 0.50;
        this.direction.subVectors(this.aim, this.launch).normalize();
        this.emitter.copy(this.launch).lerp(this.aim, flight ** 1.18);
        this.emitter.y += Math.sin(Math.PI * flight) * 0.09;
        const width = 0.20 + 0.25 * flight;
        this.shell.quaternion.setFromUnitVectors(FORWARD, this.direction);
        this.showShell(this.emitter, width, width * 0.86, 0.125 + 0.035 * flight, age, 0.97);
      } else {
        this.emitter.copy(attacker).addScaledVector(backward, 0.21);
        this.emitter.y += 0.32;
      }
      this.ribbon.record(now, this.emitter, trailLife, this.quality.trailSamples);
      if (age >= this.nextTrailParticles) {
        const count = Math.ceil(3 * this.quality.particles);
        for (let i = 0; i < count; i++) {
          this.velocity.copy(backward).multiplyScalar(0.9 + 2.0 * this.random());
          this.velocity.y = 0.4 + 1.0 * this.random();
          this.particles.emit(spark ? 'ember' : 'flame', this.emitter, this.velocity,
            (0.16 + 0.18 * this.random()) * this.quality.duration, spark ? 0.015 : 0.085,
            spark ? 0.045 : 0.33 + 0.22 * this.random(), this.random() * 22);
        }
        this.nextTrailParticles = age + 28;
      }
    }
    this.ribbon.update(now, trailLife, viewPosition, !spark);
    if (impactAge >= 0) {
      this.towardCamera.subVectors(viewPosition, defender).setY(0).normalize();
      this.updateImpact(profile, spark, impactAge, defender, enemyHeight);
    }
    this.particles.update(dt, this.ground);
    return this.heat;
  }

  private updateImpact(profile: Profile, spark: boolean, age: number, defender: THREE.Vector3, height: number): void {
    const { duration, particles } = this.quality;
    const heavy = this.skill === 'blazing-charge';
    const ringLife = (heavy ? 585 : 365) * duration;
    if (age < ringLife) {
      const expansion = Math.min(1, age / (365 * duration));
      const radius = profile.ringRadius * (0.22 + 0.78 * (1 - (1 - expansion) ** 2.2));
      this.ringRadius = radius;
      this.emitter.copy(defender);
      this.emitter.y = this.ground(defender.x, defender.z) + 0.12 + 0.12 * age / ringLife;
      this.ring.position.copy(this.emitter);
      this.ring.scale.set(radius, 0.76 + radius * 0.38, radius);
      this.setWave(this.ring, age, 1 - smoothstep((age / ringLife - 0.23) / 0.77), spark ? 0.18 : 1);
    }
    if (spark && age < SPARK_SHELL_MS * duration) {
      const progress = age / (SPARK_SHELL_MS * duration);
      const radius = SPARK_SHELL_RADIUS * (0.80 + 0.30 * smoothstep(progress / 0.72));
      this.aim.copy(defender);
      this.aim.y += height * 0.52;
      this.shell.quaternion.identity();
      this.showShell(this.aim, radius, Math.max(height * 0.64, radius * 0.81), radius, age,
        1 - smoothstep((progress - 0.39) / 0.61));
    }
    if (!this.sparksEmitted && age >= (spark ? SPARK_SCATTER_MS : 0) * duration) {
      this.sparksEmitted = true;
      this.scatterSparks(defender, height, Math.round(profile.burstSparks * particles), spark, heavy);
    }
    if (spark) return;

    const burnMs = profile.burnMs * duration;
    const remaining = Math.max(0, burnMs - age) / 1000;
    if (!this.impactEmitted) {
      this.impactEmitted = true;
      const count = Math.round(profile.burstFlames * particles);
      const phase = TWO_PI * this.random();
      for (let i = 0; i < count; i++) {
        const radius = profile.flameRadius * (0.19 + 0.44 * this.random());
        this.emitFlame(profile, defender, phase + i * GOLDEN_ANGLE, radius, true, remaining);
      }
    }
    if (age >= this.nextFlames && age < burnMs - 355 * duration) {
      const widening = 0.51 + 0.49 * smoothstep(age / 310);
      const rate = (heavy ? 4 : 2) * particles;
      const count = Math.ceil(rate);
      for (let i = 0; i < count; i++) {
        const radius = profile.flameRadius * widening * (0.29 + 0.71 * Math.sqrt(this.random()));
        this.emitFlame(profile, defender, this.random() * TWO_PI, radius, false, remaining);
      }
      this.nextFlames = age + 60 * count / rate;
    }
    if (age >= this.nextSmoke && age >= 120 && age < burnMs - 460 * duration) {
      this.spawnFromRing(defender, profile.flameRadius * (0.3 + 0.48 * this.random()), this.random() * TWO_PI);
      this.emitter.y += profile.flameHeight * (0.55 + this.random() * 0.27);
      this.velocity.multiplyScalar(0.3).setY(0.54 + this.random() * 0.64);
      const size = profile.flameHeight * (0.18 + this.random() * 0.14);
      const life = Math.min(remaining, (0.45 + 0.23 * this.random()) * duration);
      this.particles.emit('smoke', this.emitter, this.velocity, life, size, size * 0.91,
        this.random() * 25);
      this.nextSmoke = age + (heavy ? 66 : 110) / particles;
    }
    if (age >= this.nextEmbers && age < burnMs - 390 * duration) {
      const count = Math.ceil((heavy ? 6 : 3) * particles);
      for (let i = 0; i < count; i++) {
        this.spawnFromRing(defender, profile.flameRadius * Math.sqrt(this.random()), this.random() * TWO_PI);
        this.emitter.y += this.random() * profile.flameHeight * 0.52;
        this.velocity.multiplyScalar(0.35 + this.random() * 0.35).setY(1.0 + this.random() * (heavy ? 2.1 : 1.2));
        const size = 0.008 + this.random() * 0.018;
        const life = Math.min(remaining, (0.38 + 0.25 * this.random()) * duration);
        this.particles.emit('ember', this.emitter, this.velocity, life, size, size * 2.2,
          this.random() * 23);
      }
      this.nextEmbers = age + 59;
    }
    if (heavy) this.heat = 0.64 * smoothstep(age / 74) * (1 - smoothstep((age / burnMs - 0.18) / 0.82));
  }

  private emitFlame(profile: Profile, defender: THREE.Vector3, angle: number, radius: number, burst: boolean, remaining: number): void {
    this.spawnFromRing(defender, radius, angle);
    // Keep the fire in front of the combatant low enough to read the scorched body.
    const front = smoothstep((this.velocity.dot(this.towardCamera) - 0.10) / 0.81);
    const height = profile.flameHeight * (0.34 + 0.66 * this.random()) * (burst ? 1 : 0.82) * (1 - 0.70 * front);
    const width = height * (0.16 + this.random() * 0.16);
    const drift = burst ? profile.flameRadius * (0.6 + this.random() * 2.3) : 0.28 + this.random() * 0.22;
    this.velocity.multiplyScalar(drift).setY((burst ? 0.70 : 0.12) + this.random() * 0.54);
    const life = Math.min(remaining, (0.36 + this.random() * 0.30) * this.quality.duration);
    this.particles.emit('flame', this.emitter, this.velocity, life,
      width, height, this.random() * 19);
  }

  private scatterSparks(defender: THREE.Vector3, enemyHeight: number, count: number, spark: boolean, heavy: boolean): void {
    const phase = this.random() * TWO_PI;
    for (let i = 0; i < count; i++) {
      const angle = phase + i * GOLDEN_ANGLE;
      this.emitter.copy(defender);
      this.emitter.x += Math.cos(angle) * (0.09 + this.random() * 0.12);
      this.emitter.z += Math.sin(angle) * (0.09 + this.random() * 0.12);
      this.emitter.y += enemyHeight * (0.22 + 0.48 * this.random());
      const speed = (spark ? 2.2 : 1.6) + this.random() * (spark || heavy ? 4.65 : 2.8);
      const lift = i % 4 === 0 ? -1.55 * this.random() : 0.22 + 3.4 * this.random();
      this.velocity.set(Math.cos(angle) * speed, lift, Math.sin(angle) * speed);
      const width = (spark ? 0.010 : 0.008) + this.random() * 0.020;
      this.particles.emit('spark', this.emitter, this.velocity, (0.39 + 0.39 * this.random()) * this.quality.duration,
        width, width * (2.1 + this.random() * 3.1), this.random() * 17);
    }
  }

  private spawnFromRing(center: THREE.Vector3, radius: number, angle: number): void {
    this.velocity.set(Math.cos(angle), 0, Math.sin(angle));
    this.emitter.copy(center).addScaledVector(this.velocity, radius);
    this.emitter.y = this.ground(this.emitter.x, this.emitter.z) + 0.065;
  }

  private readonly ground = (x: number, z: number): number => {
    // Neighboring particles reuse a local terrain sample during the short cast.
    const ix = Math.round(x * 5);
    const iz = Math.round(z * 5);
    const key = ix + 65536 * iz;
    let ground = this.groundCache.get(key);
    if (ground === undefined) {
      ground = supportHeightAt(ix / 5, iz / 5, this.world);
      this.groundCache.set(key, ground);
    }
    return ground;
  };

  private showShell(center: THREE.Vector3, width: number, height: number, depth: number, age: number, strength: number): void {
    this.waveRadius = width;
    this.shell.position.copy(center);
    this.shell.scale.set(width, height, depth);
    this.setWave(this.shell, age, strength, 0);
  }

  private setWave(mesh: typeof this.shell, age: number, strength: number, heat: number): void {
    mesh.visible = true;
    mesh.material.uniforms.uTime.value = age / 1000;
    mesh.material.uniforms.uStrength.value = strength;
    mesh.material.uniforms.uHeat.value = heat;
  }

  clear(): void {
    if (!this.skill) return;
    this.skill = undefined;
    this.group.removeFromParent();
    this.particles.clear();
    this.ribbon.clear();
    this.groundCache.clear();
    this.shell.visible = this.ring.visible = false;
    this.impactEmitted = this.sparksEmitted = false;
    this.nextFlames = this.nextSmoke = this.nextEmbers = this.nextTrailParticles = 0;
    this.waveRadius = this.ringRadius = this.heat = this.scorch = 0;
  }

  inspect() {
    const profile = this.skill && BATTLE_FIRE_PROFILES[this.skill];
    return {
      skill: this.skill ?? null,
      attached: this.group.parent !== null,
      ...this.particles.inspect(),
      trailSegments: this.ribbon.segments,
      waveRadius: this.waveRadius,
      ringRadius: this.ringRadius,
      flameRadius: profile ? profile.flameRadius : 0,
      flameHeight: profile ? profile.flameHeight : 0,
      burnMs: profile ? profile.burnMs * this.quality.duration : 0,
      scorch: this.scorch,
      heat: this.heat,
    };
  }
}
