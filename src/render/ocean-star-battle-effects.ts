import * as THREE from 'three';
import { FIRE_SKILL_TIMING, smoothstep } from '../game/ocean-star-battle.ts';
import type { FireSkillEffect } from '../game/inventory.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import { rushDistance } from './battle-skill-motion.ts';
import { BattleSkillParticles } from './battle-skill-particles.ts';
import { BattleSkillRibbon } from './battle-skill-ribbon.ts';
import { createFlameMaterial, createImpactMaterial, createShockMaterial } from './battle-skill-shaders.ts';
import type { QualityTier } from './quality.ts';

export const BATTLE_EFFECT_QUALITY = {
  high: { density: 1, life: 1, ribbon: 26, history: 0.92, wheelMs: 1290, blazeMs: 1410 },
  medium: { density: 0.70, life: 0.86, ribbon: 16, history: 0.75, wheelMs: 1160, blazeMs: 1270 },
  low: { density: 0.42, life: 0.68, ribbon: 9, history: 0.59, wheelMs: 1040, blazeMs: 1130 },
} as const satisfies Record<QualityTier, Record<string, number>>;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function battleBurnMs(effect: FireSkillEffect, tier: QualityTier): number {
  const quality = BATTLE_EFFECT_QUALITY[tier];
  return effect === 'flame-wheel' ? quality.wheelMs : effect === 'blazing-charge' ? quality.blazeMs : 0;
}

export interface BattleEffectFrame {
  effect: FireSkillEffect | 'tackle';
  tier: QualityTier;
  camera: THREE.PerspectiveCamera;
  elapsed: number;
  impactAge: number;
  player: THREE.Vector3;
  playerStart: THREE.Vector3;
  enemy: THREE.Vector3;
  enemyStart: THREE.Vector3;
  axis: THREE.Vector3;
  sideways: THREE.Vector3;
  travel: number;
  height: number;
  heading: number;
  floor: (x: number, z: number) => number;
}

export class OceanStarBattleEffects {
  private readonly group = new THREE.Group();
  private readonly particles = new BattleSkillParticles();
  private readonly ribbon = new BattleSkillRibbon();
  private readonly flame = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1, 4, 40).translate(0, 0.5, 0), createFlameMaterial(), 32);
  private readonly shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 22), createShockMaterial());
  private readonly ring = new THREE.Mesh(new THREE.RingGeometry(0.52, 1, 64).rotateX(-Math.PI / 2),
    createImpactMaterial(0xff631f));
  private readonly stamp = new THREE.Object3D();
  private readonly center = new THREE.Vector3();
  private readonly source = new THREE.Vector3();
  private readonly tip = new THREE.Vector3();
  private readonly air = new THREE.Vector3();
  readonly tackleLights = Array.from({ length: 6 }, () => new THREE.Vector4());
  private elapsed = 0;
  private emitAt = 0;
  private released = false;
  private flameHeight = 0;
  private flameRadius = 0;
  private move?: BattleEffectFrame['effect'];
  private tier?: QualityTier;

  constructor(private readonly parent: THREE.Object3D, private readonly light: THREE.Vector4) {
    this.group.name = 'battle-skill-effects';
    this.flame.count = 0;
    this.flame.frustumCulled = false;
    this.flame.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flame.renderOrder = 12;
    this.shell.renderOrder = 14;
    this.ring.renderOrder = 10;
    this.group.add(this.particles.mesh, this.ribbon.mesh, this.flame, this.shell, this.ring);
    for (const object of this.group.children) object.layers.set(INSTANCE_PASS_LAYER.main);
    this.clear();
  }

  clear(): void {
    this.group.removeFromParent();
    this.flame.visible = this.shell.visible = this.ring.visible = false;
    this.flame.count = 0;
    this.flameHeight = this.flameRadius = this.light.w = 0;
    this.particles.reset(0);
    this.ribbon.hide();
    for (const light of this.tackleLights) light.set(0, 0, 0, 0);
    this.move = this.tier = undefined;
    this.emitAt = this.elapsed = 0;
    this.released = false;
  }

  dispose(): void {
    this.clear();
    this.flame.dispose();
    for (const mesh of [this.flame, this.shell, this.ring, this.particles.mesh, this.ribbon.mesh]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  inspect() {
    return {
      move: this.move ?? null, tier: this.tier ?? null, attached: this.group.parent !== null, particles: this.particles.count,
      bounces: this.particles.bounces, ribbonSegments: this.ribbon.segments,
      flames: this.flame.count, flameRadius: this.flameRadius, flameHeight: this.flameHeight, light: this.light.w,
      burstRadius: this.shell.visible && this.move !== 'spark' ? this.shell.scale.x : 0,
      shockRadius: this.shell.visible && this.move === 'spark' ? Math.max(this.shell.scale.x, this.shell.scale.y, this.shell.scale.z) : 0,
      ringRadius: this.ring.visible ? this.ring.scale.x : 0,
    };
  }

  update(frame: BattleEffectFrame): void {
    const { elapsed, tier, effect, floor, impactAge } = frame;
    if (!this.move) {
      this.move = effect;
      this.particles.reset(Math.round(frame.enemyStart.x * 701 + frame.enemyStart.z * 283));
    }
    this.tier = tier;
    this.particles.advance((elapsed - this.elapsed) / 1000, floor);
    this.elapsed = elapsed;
    if (effect === 'tackle') {
      // Resolve the contact plume inside the legacy white model flash. Its light is sampled by the mesh material.
      if (impactAge >= 0 && impactAge < 235 && !this.released) {
        this.tip.copy(frame.enemy).addScaledVector(frame.axis, frame.height * 0.29);
        this.tip.y += frame.height * 0.48;
        this.emit('spark', 10, this.tip, 0.08, 0.17, frame);
        this.emit('smoke', 4, this.tip, 0.06, 0.4, frame);
        this.released = true;
      }
      this.particles.contactLights(this.tackleLights);
      return;
    }

    this.center.copy(frame.enemy);
    this.center.y += frame.height * 0.50;
    this.source.copy(frame.playerStart);
    this.source.y += 0.38;
    if (effect === 'spark') this.spark(frame);
    else this.fire(frame, effect === 'blazing-charge');
    this.particles.updateMesh(elapsed / 1000);
    if (this.group.children.some((mesh) => mesh.visible)) {
      if (!this.group.parent) this.parent.add(this.group);
    } else this.group.removeFromParent();
  }

  private spark(frame: BattleEffectFrame): void {
    const { elapsed, impactAge, tier, heading, height, sideways } = frame;
    const timing = FIRE_SKILL_TIMING.spark;
    const { life, history, ribbon } = BATTLE_EFFECT_QUALITY[tier];
    const flight = (elapsed - timing.windupMs) / (timing.impactMs - timing.windupMs);
    const seconds = elapsed / 1000;
    if (flight >= 0 && impactAge < 245 * life) {
      const p = Math.min(1, flight);
      const spread = smoothstep(impactAge / 145);
      const radius = impactAge < 0 ? THREE.MathUtils.lerp(0.19, height * 0.94, p) : height * (0.94 + 0.24 * spread);
      this.shell.visible = true;
      this.shell.position.copy(this.source).lerp(this.center, p);
      this.shell.rotation.y = heading;
      this.shell.scale.set(radius, radius * (0.83 + 0.17 * spread), radius * (0.66 + 0.34 * spread));
      this.shell.material.uniforms.uTime.value = seconds;
      this.shell.material.uniforms.uOpacity.value = smoothstep(flight / 0.2) * (1 - smoothstep((impactAge - 94) / (151 * life)));
      this.shell.material.uniforms.uFlight.value = 1 - spread;
      this.shell.material.uniforms.uBurst.value = 0;
    } else this.shell.visible = false;

    if (flight > 0.04 && impactAge < 140 * life) {
      const t = Math.min(1, flight);
      const alpha = (1 - smoothstep(impactAge / (140 * life))) * smoothstep(flight / 0.28);
      this.ribbon.update(ribbon, 2, 0.18, alpha, seconds, true, sideways,
        (part, point) => point.copy(this.source).lerp(this.center, t - (1 - part) * Math.min(t, history)));
    } else this.ribbon.hide();

    if (!this.released && impactAge >= 124) {
      this.emit('spark', 126, this.center, height * 0.56, 1.10, frame);
      this.emit('ember', 20, this.center, height * 0.39, 0.85, frame);
      this.emit('smoke', 8, this.center, height * 0.52, 1, frame);
      this.released = true;
    }
    this.updateRing(frame, 1.12, 440 * life, 0x9fdfff);
  }

  private fire(frame: BattleEffectFrame, blaze: boolean): void {
    const { elapsed, impactAge, tier, travel, axis, sideways, player, playerStart, floor } = frame;
    const timing = FIRE_SKILL_TIMING[blaze ? 'blazing-charge' : 'flame-wheel'];
    const { life, history, ribbon, density } = BATTLE_EFFECT_QUALITY[tier];
    const rush = (elapsed - timing.windupMs) / (timing.impactMs - timing.windupMs);
    const seconds = elapsed / 1000;
    const burn = battleBurnMs(blaze ? 'blazing-charge' : 'flame-wheel', tier);
    const trailMs = (blaze ? 218 : 192) * life;
    if (rush > 0 && impactAge < trailMs) {
      const alpha = smoothstep(rush / 0.52) * (1 - smoothstep(impactAge / trailMs));
      const end = Math.min(1, rush);
      const tail = Math.min(end, history);
      this.ribbon.update(ribbon, 3, blaze ? 0.38 : 0.31, alpha, seconds, false, sideways, (t, point) => {
        const offset = rushDistance(end - (1 - t) * tail, travel);
        point.copy(playerStart).addScaledVector(axis, -offset);
        point.y = THREE.MathUtils.lerp(playerStart.y, player.y, t) + 0.27 + Math.sin(t * Math.PI) * 0.16;
      });
      if (elapsed >= this.emitAt && impactAge < 0) {
        this.air.copy(axis).multiplyScalar(0.95);
        this.air.y = 0.35;
        this.tip.copy(player).addScaledVector(axis, 0.17);
        this.tip.y += 0.30;
        this.emit('flame', blaze ? 5 : 4, this.tip, 0.10, 0.48, frame, this.air);
        this.emit('ember', blaze ? 7 : 6, this.tip, 0.15, 0.82, frame, this.air);
        this.emitAt = elapsed + 29;
      }
    } else this.ribbon.hide();
    if (impactAge < 0) return;

    // The two dashes use the wave mesh for a short impact corona at the contact point.
    const burst = impactAge / (timing.hitStopMs + 28);
    this.shell.visible = burst < 1;
    this.shell.position.copy(this.center).addScaledVector(axis, frame.height * 0.48);
    if (this.shell.visible) {
      this.shell.scale.setScalar((blaze ? 1.24 : 1.05) * (0.66 + 0.34 * smoothstep(burst)));
      const uniforms = this.shell.material.uniforms;
      uniforms.uBurst.value = blaze ? 2 : 1;
      uniforms.uOpacity.value = 1 - smoothstep(burst);
    }
    if (!this.released) {
      this.tip.copy(this.shell.position);
      this.emit('spark', blaze ? 116 : 94, this.tip, 0.23, blaze ? 1.44 : 1.27, frame);
      this.emit('smoke', blaze ? 12 : 10, this.tip, 0.71, 0.8, frame);
      this.released = true;
    }
    this.updateRing(frame, blaze ? 2.55 : 2.87, (blaze ? 710 : 548) * life, blaze ? 0xff5833 : 0xffa44b);
    if (impactAge >= burn) {
      this.flame.visible = false;
      this.flame.count = 0;
      this.flameHeight = this.flameRadius = this.light.w = 0;
      this.particles.reset(0);
      return;
    }

    const opacity = smoothstep((impactAge + 33) / timing.hitStopMs) *
      (1 - smoothstep((impactAge - burn * 0.64) / (burn * 0.36)));
    const outward = smoothstep(impactAge / 250);
    const core = frame.enemyStart;
    const cool = smoothstep((impactAge - (blaze ? 550 : 310)) / (burn * 0.52));
    const strength = opacity * (1 - 0.78 * cool);
    const flicker = 0.91 + 0.06 * Math.sin(seconds * 26) + 0.03 * Math.sin(seconds * 49);
    this.light.set(core.x, core.y + 0.92, core.z, (blaze ? 6.8 : 4.6) * flicker * strength);
    this.flame.visible = opacity > 0;
    this.flame.count = Math.ceil((blaze ? 32 : 21) * density);
    const distance = frame.camera.position.distanceTo(core);
    this.flameHeight = blaze ? Math.max(4.5, distance * 1.36) : 3.46;
    this.flameRadius = blaze ? 0.54 : 1.02;
    const uniforms = this.flame.material.uniforms;
    uniforms.uCenter.value.copy(core);
    uniforms.uTime.value = seconds;
    uniforms.uOpacity.value = opacity;
    uniforms.uColumn.value = Number(blaze);
    uniforms.uCool.value = cool;
    for (let i = 0; i < this.flame.count; i++) {
      const angle = i * GOLDEN_ANGLE + seconds * (blaze ? 0.54 : 0.15);
      const band = i === 0 ? 0 : 0.26 + (i % 5) * 0.18;
      const radius = this.flameRadius * band * (0.34 + 0.66 * outward) * (1 - 0.57 * cool);
      const rise = smoothstep((impactAge + 36 - (i % 4) * 22) / (blaze ? 222 : 159));
      const surge = 0.93 + 0.07 * Math.sin(seconds * 13 + i * 3.6);
      const height = this.flameHeight * (i === 0 ? 1 : 0.45 + ((i * 5) % 9) * 0.065);
      const width = (i === 0 ? 1.32 : 0.56 + (i % 3) * 0.15) * (1 - 0.36 * cool);
      this.stamp.position.set(core.x + radius * Math.cos(angle), core.y - 0.04, core.z + radius * Math.sin(angle));
      this.stamp.scale.set(width, height * (0.2 + 0.8 * rise) * surge * (1 - 0.78 * cool), width);
      this.stamp.updateMatrix();
      this.flame.setMatrixAt(i, this.stamp.matrix);
    }
    this.flame.instanceMatrix.needsUpdate = true;

    if (impactAge >= timing.hitStopMs && impactAge < burn - 260 && elapsed >= this.emitAt) {
      this.tip.copy(core);
      this.tip.y = Math.max(floor(core.x, core.z), core.y) + 0.45;
      this.emit('ember', blaze ? 15 : 13, this.tip, 0.78, 1.23, frame);
      this.emit('flame', blaze ? 9 : 7, this.tip, 0.76, 0.88, frame);
      const loft = this.flameHeight * (1 - 0.78 * cool) * outward;
      this.tip.y += loft * 0.53;
      this.emit('smoke', blaze ? 5 : 3, this.tip, 0.62, 1.12, frame);
      if (blaze) {
        this.tip.y += loft * 0.08;
        this.air.set(0, -0.64, 0);
        this.emit('cinder', 12, this.tip, 0.96, 1.18, frame, this.air);
      }
      this.emitAt = elapsed + 82;
    }
  }

  private updateRing(frame: BattleEffectFrame, radius: number, duration: number, color: number): void {
    const { impactAge, enemyStart, floor, elapsed } = frame;
    this.ring.visible = impactAge >= 0 && impactAge < duration;
    if (!this.ring.visible) return;
    const t = impactAge / duration;
    const meters = radius * (0.16 + 0.84 * (1 - (1 - t) ** 2.2));
    this.ring.position.set(enemyStart.x, floor(enemyStart.x, enemyStart.z) + 0.075, enemyStart.z);
    this.ring.scale.setScalar(meters);
    this.ring.material.uniforms.uColor.value.setHex(color);
    this.ring.material.uniforms.uTime.value = elapsed / 1000;
    this.ring.material.uniforms.uOpacity.value = 0.92 * (1 - smoothstep(t));
  }

  private emit(kind: Parameters<BattleSkillParticles['emit']>[0], count: number, point: THREE.Vector3, spread: number,
    energy: number, frame: BattleEffectFrame, bias?: THREE.Vector3): void {
    const budget = BATTLE_EFFECT_QUALITY[frame.tier];
    this.particles.emit(kind, Math.max(1, Math.round(count * budget.density)), point, spread, energy, budget.life, frame.floor, bias);
  }
}

export function battleHeat(impactAge: number): number {
  if (impactAge < 0) return 0;
  return 0.30 * (1 - smoothstep((impactAge - 85) / 770));
}
