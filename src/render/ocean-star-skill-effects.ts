import * as THREE from 'three';
import type { FireSkillEffect } from '../game/inventory.ts';
import { FIRE_SKILL_TIMING, smoothstep } from '../game/ocean-star-battle.ts';
import { mulberry32 } from '../game/rng.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import {
  EmberFragment, EmberVertex, FlameFragment, FlameVertex, GroundFragment, GroundVertex, ShockFragment, ShockVertex,
} from './ocean-star-skill-shaders.ts';
import { QUALITY_PRESETS, type QualityTier } from './quality.ts';

type ChargeEffect = Exclude<FireSkillEffect, 'spark'>;
const CHARGE_START_MS = 126;
const SPARK_LAUNCH_MS = 156;
const SPARK_ENVELOPE_MS = 215;
const DURATION_SCALE = { low: 0.83, medium: 0.92, high: 1 } as const;
const FIRE_PLUMES = {
  'flame-wheel': { radius: 0.59, height: 1.05, flames: 13, embers: 43, shake: 0.017, shakeMs: 235 },
  'blazing-charge': { radius: 1.65, height: 2.85, flames: 39, embers: 119, shake: 0.039, shakeMs: 360 },
} as const;

export function sampleCharge(elapsed: number, impactAge: number | undefined, hitStopMs: number) {
  if (impactAge === undefined) {
    const windup = smoothstep(elapsed / CHARGE_START_MS);
    const drive = THREE.MathUtils.clamp((elapsed - CHARGE_START_MS) /
      (FIRE_SKILL_TIMING['flame-wheel'].impactMs - CHARGE_START_MS), 0, 1);
    return {
      progress: -0.075 * windup + 1.075 * drive ** 2.12,
      drive,
      lift: 0.14 * Math.sin(Math.PI * drive),
      lean: -0.18 * windup + 0.55 * drive,
    };
  }
  const coast = smoothstep((impactAge - hitStopMs) / 90);
  const recover = smoothstep((impactAge - hitStopMs - 54) / 440);
  return {
    progress: (1 + 0.075 * coast) * (1 - recover),
    drive: 0,
    lift: 0.18 * Math.sin(Math.PI * recover),
    lean: (0.37 - 0.54 * coast) * (1 - recover),
  };
}

export function chargeShake(effect: ChargeEffect, impactAge: number): number {
  const { shake, shakeMs } = FIRE_PLUMES[effect];
  return shake * (1 - smoothstep(impactAge / shakeMs)) *
    (Math.sin(impactAge * 0.089) + 0.23 * Math.sin(impactAge * 0.17));
}

interface SkillFrame {
  readonly effect: FireSkillEffect;
  readonly elapsed: number;
  readonly impactAge?: number;
  readonly player: THREE.Vector3;
  readonly enemy: THREE.Vector3;
  readonly enemyHeight: number;
  readonly axis: THREE.Vector3;
  readonly drive: number;
  readonly travel: number;
}

type EffectPhase = 'idle' | 'windup' | 'dash' | 'burn' | 'wave' | 'envelope' | 'sparks';

function seededGeometry(shape: THREE.BufferGeometry, count: number): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(shape.index);
  geometry.setAttribute('position', shape.getAttribute('position'));
  geometry.setAttribute('uv', shape.getAttribute('uv'));
  const random = mulberry32(870043);
  const seeds = new Float32Array(count * 4);
  // Golden-angle spacing keeps the smaller quality budgets distributed around the full circle.
  for (let i = 0; i < count; i++) {
    seeds.set([(i * 0.61803398875) % 1, Math.sqrt(random()), random(), random()], i * 4);
  }
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = 0;
  return geometry;
}

function emberBatch(count: number) {
  return new THREE.Mesh(seededGeometry(new THREE.PlaneGeometry(2, 2), count), new THREE.ShaderMaterial({
    vertexShader: EmberVertex, fragmentShader: EmberFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uRadius: { value: 0 }, uOpacity: { value: 0 }, uSpread: { value: 0 }, uBurst: { value: 0 },
    },
  }));
}

const SPARK_COUNT = 108;
const FIRE_BURST_COUNT = 83;

export class OceanStarSkillEffects {
  private readonly group = new THREE.Group();
  private readonly flames = new THREE.Mesh(
    seededGeometry(new THREE.CylinderGeometry(1, 1, 1, 9, 12, true), FIRE_PLUMES['blazing-charge'].flames),
    new THREE.ShaderMaterial({
      vertexShader: FlameVertex, fragmentShader: FlameFragment, transparent: true, depthWrite: false,
      uniforms: {
        uTime: { value: 0 }, uRadius: { value: 0 }, uHeight: { value: 0 }, uSpread: { value: 0 },
        uOpacity: { value: 0 }, uTrail: { value: new THREE.Vector3() },
      },
    }),
  );
  private readonly embers = emberBatch(FIRE_PLUMES['blazing-charge'].embers);
  private readonly burst = emberBatch(SPARK_COUNT);
  private readonly shock = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({
    vertexShader: ShockVertex, fragmentShader: ShockFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
  }));
  private readonly ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: GroundVertex, fragmentShader: GroundFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uSpread: { value: 0 }, uOpacity: { value: 0 } },
  }));
  private readonly origin = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private phase: EffectPhase = 'idle';
  private lifetimeMs = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = 'battle-skill-effects';
    this.group.add(this.ground, this.shock, this.flames, this.embers, this.burst);
    this.group.children.forEach((mesh, index) => {
      mesh.layers.set(INSTANCE_PASS_LAYER.main);
      mesh.renderOrder = 3 + index;
    });
    this.flames.frustumCulled = this.embers.frustumCulled = this.burst.frustumCulled = false;
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = 0.026;
    this.clear();
  }

  update(frame: SkillFrame, tier: QualityTier): number {
    this.hideMeshes();
    this.phase = 'windup';
    this.lifetimeMs = FIRE_SKILL_TIMING[frame.effect].afterImpactMs * DURATION_SCALE[tier];
    const density = QUALITY_PRESETS[tier].density.particles;
    const edgeGlow = frame.effect === 'spark'
      ? this.updateSpark(frame, density, tier)
      : this.updateCharge(frame, frame.effect, density, tier);
    if (this.group.children.some((mesh) => mesh.visible)) {
      if (!this.group.parent) this.scene.add(this.group);
    } else {
      this.group.removeFromParent();
    }
    return edgeGlow;
  }

  private updateCharge(frame: SkillFrame, effect: ChargeEffect, density: number, tier: QualityTier): number {
    const { elapsed, impactAge, player, enemy, axis, drive, travel } = frame;
    const flame = this.flames.material.uniforms;
    flame.uTime.value = elapsed / 1000;
    if (impactAge === undefined) {
      if (drive <= 0.05) return 0;
      this.phase = 'dash';
      this.group.position.copy(player);
      flame.uOpacity.value = 0.88 * smoothstep(drive / 0.55);
      flame.uRadius.value = 0.24 + 0.12 * drive;
      flame.uHeight.value = 0.28 + 0.34 * drive;
      flame.uSpread.value = 0.88;
      flame.uTrail.value.copy(axis).multiplyScalar(Math.min(travel, 0.35 + 0.94 * drive));
      this.flames.geometry.instanceCount = Math.round(12 * density);
      this.flames.visible = true;
      return 0;
    }

    if (impactAge >= this.lifetimeMs) {
      this.phase = 'idle';
      return 0;
    }
    this.phase = 'burn';
    const { radius, height, flames, embers } = FIRE_PLUMES[effect];
    const ignite = smoothstep((impactAge + 12) / 162);
    const spread = 0.34 + 0.66 * smoothstep(impactAge / 445);
    const cool = 1 - smoothstep((impactAge - this.lifetimeMs * 0.46) / (this.lifetimeMs * 0.54));
    this.group.position.copy(enemy);
    flame.uOpacity.value = ignite * cool;
    flame.uRadius.value = radius;
    flame.uHeight.value = height * (0.53 + 0.47 * ignite) * (0.65 + 0.35 * cool);
    flame.uSpread.value = spread;
    flame.uTrail.value.set(0, 0, 0);
    this.flames.geometry.instanceCount = Math.round(flames * density);
    this.flames.visible = true;

    this.ground.visible = true;
    this.ground.scale.setScalar(radius * 1.36);
    this.ground.material.uniforms.uTime.value = impactAge / 1000;
    this.ground.material.uniforms.uSpread.value = spread;
    this.ground.material.uniforms.uOpacity.value = ignite * cool * (effect === 'blazing-charge' ? 0.90 : 0.55);

    const ash = this.embers.material.uniforms;
    ash.uTime.value = impactAge / (1000 * DURATION_SCALE[tier]);
    ash.uRadius.value = radius;
    ash.uOpacity.value = ignite * cool;
    ash.uSpread.value = spread;
    this.embers.geometry.instanceCount = Math.round(embers * density);
    this.embers.visible = true;

    if (effect === 'flame-wheel') return 0;
    this.showBurst((impactAge - 52) / DURATION_SCALE[tier], density, FIRE_BURST_COUNT, 1.05, 0.30);
    return ignite * (1 - smoothstep((impactAge - 260) / (this.lifetimeMs - 260)));
  }

  private updateSpark({ elapsed, impactAge, player, enemy, enemyHeight, axis }: SkillFrame, density: number, tier: QualityTier): number {
    const shell = this.shock.material.uniforms;
    const shellRadius = Math.max(0.59, enemyHeight * 1.12);
    shell.uTime.value = elapsed / 1000;
    this.target.copy(enemy);
    this.target.y += enemyHeight * 0.51;
    if (impactAge === undefined) {
      if (elapsed < SPARK_LAUNCH_MS) return 0;
      this.phase = 'wave';
      const flight = THREE.MathUtils.clamp((elapsed - SPARK_LAUNCH_MS) /
        (FIRE_SKILL_TIMING.spark.impactMs - SPARK_LAUNCH_MS), 0, 1);
      this.origin.copy(player).addScaledVector(axis, -0.39);
      this.origin.y += 0.46;
      this.group.position.copy(this.origin).lerp(this.target, flight ** 1.28);
      this.shock.rotation.y = Math.atan2(axis.x, axis.z);
      this.shock.scale.set(0.18 + flight * 0.24, 0.17 + flight * 0.22, 0.30 + flight * 0.13);
      shell.uOpacity.value = smoothstep(flight / 0.18);
      this.shock.visible = true;
      return 0;
    }

    const age = impactAge / DURATION_SCALE[tier];
    this.group.position.copy(this.target);
    if (age < SPARK_ENVELOPE_MS + 46) {
      this.phase = 'envelope';
      const radius = THREE.MathUtils.lerp(0.42, shellRadius, smoothstep(age / 126));
      this.shock.scale.set(radius, radius * 0.91, radius);
      shell.uOpacity.value = 1 - smoothstep((age - 124) / (SPARK_ENVELOPE_MS + 46 - 124));
      this.shock.visible = true;
    } else {
      this.phase = age < FIRE_SKILL_TIMING.spark.afterImpactMs ? 'sparks' : 'idle';
    }
    this.showBurst(age - SPARK_ENVELOPE_MS, density, SPARK_COUNT, 1.22, 0);
    return 0;
  }

  private showBurst(age: number, density: number, count: number, speed: number, height: number): void {
    if (age < 0 || age >= 515) return;
    const uniforms = this.burst.material.uniforms;
    uniforms.uTime.value = age / 1000;
    uniforms.uBurst.value = speed;
    uniforms.uOpacity.value = 1 - smoothstep((age - 338) / 177);
    this.burst.position.y = height;
    this.burst.geometry.instanceCount = Math.round(count * density);
    this.burst.visible = true;
  }

  private hideMeshes(): void {
    for (const mesh of this.group.children) mesh.visible = false;
    this.flames.geometry.instanceCount = this.embers.geometry.instanceCount = this.burst.geometry.instanceCount = 0;
  }

  clear(): void {
    this.group.removeFromParent();
    this.hideMeshes();
    this.phase = 'idle';
    this.lifetimeMs = 0;
  }

  dispose(): void {
    this.clear();
    for (const mesh of [this.flames, this.embers, this.burst, this.shock, this.ground]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  inspect() {
    const { uRadius, uHeight, uSpread } = this.flames.material.uniforms;
    const flames = this.flames.geometry.instanceCount;
    const embers = this.embers.geometry.instanceCount;
    const sparks = this.burst.geometry.instanceCount;
    return {
      phase: this.phase, lifetimeMs: this.lifetimeMs, inScene: this.group.parent === this.scene,
      center: this.group.position.toArray(), flames, embers, sparks,
      particleCount: flames + embers + sparks,
      flameRadius: flames ? uRadius.value * uSpread.value : 0,
      flameHeight: flames ? uHeight.value : 0,
      shockRadius: this.shock.visible ? this.shock.scale.x : 0,
    };
  }
}
