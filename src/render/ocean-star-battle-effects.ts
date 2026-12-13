import * as THREE from 'three';
import { FIRE_SKILL_TIMING, smoothstep } from '../game/ocean-star-battle.ts';
import type { FireSkillEffect } from '../game/inventory.ts';
import { INSTANCE_PASS_LAYER } from './assets/ocean-star/instanceVisibility.ts';
import { rushDistance } from './battle-skill-motion.ts';
import { BattleSkillParticles, VORTEX_SPEED } from './battle-skill-particles.ts';
import { BattleSkillRibbon } from './battle-skill-ribbon.ts';
import { spineTime } from './battle-fire-spine.ts';
import { createFireVolume } from './battle-fire-volume.ts';
import { createImpactMaterial, createShockMaterial } from './battle-skill-shaders.ts';
import type { QualityTier } from './quality.ts';

export const BATTLE_EFFECT_QUALITY = {
  high: { density: 1, life: 1, ribbon: 26, history: 0.92, wheelMs: 1290, blazeMs: 1410 },
  medium: { density: 0.70, life: 0.86, ribbon: 16, history: 0.75, wheelMs: 1160, blazeMs: 1270 },
  low: { density: 0.42, life: 0.68, ribbon: 9, history: 0.59, wheelMs: 1040, blazeMs: 1130 },
} as const satisfies Record<QualityTier, Record<string, number>>;

const FIRE_LAYER = 8;
const FIRE_STEPS = { low: 10, medium: 16, high: 28 };
const CREST_MS = 186; // The 222 ms rise starts 36 ms before contact.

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
  waterY: number;
  floor: (x: number, z: number) => number;
}

export class OceanStarBattleEffects {
  private readonly group = new THREE.Group();
  private readonly particles = new BattleSkillParticles();
  private readonly ribbon = new BattleSkillRibbon();
  private readonly flame = createFireVolume(VORTEX_SPEED);
  private readonly shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 22), createShockMaterial());
  private readonly ring = new THREE.Mesh(new THREE.RingGeometry(0.52, 1, 64).rotateX(-Math.PI / 2),
    createImpactMaterial(0xff631f));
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
    this.flame.renderOrder = 12;
    this.shell.renderOrder = 14;
    this.ring.renderOrder = 10;
    this.group.add(this.particles.mesh, this.ribbon.mesh, this.flame, this.shell, this.ring);
    for (const object of this.group.children) object.layers.set(INSTANCE_PASS_LAYER.main);
    this.flame.layers.set(FIRE_LAYER);
    this.clear();
  }

  // Metal can defer pipeline creation until the first draw, even after
  // compileAsync. Submit a clipped triangle for each material during loading.
  // Match the two HDR attachment layouts used by the scene and fire passes.
  prepare(renderer: THREE.WebGLRenderer): void {
    const previous = renderer.getRenderTarget();
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = -4; // All vertices are behind the eye.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    const colorOnly = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    try {
      for (const mesh of this.group.children) mesh.visible = true;
      this.shell.frustumCulled = this.ring.frustumCulled = this.flame.frustumCulled = false;
      this.particles.mesh.geometry.instanceCount = 1;
      this.ribbon.mesh.geometry.setDrawRange(0, 3);
      camera.layers.set(INSTANCE_PASS_LAYER.main);
      renderer.setRenderTarget(target);
      renderer.render(this.group, camera);
      this.particles.mesh.layers.set(FIRE_LAYER);
      camera.layers.set(FIRE_LAYER);
      renderer.setRenderTarget(colorOnly);
      renderer.render(this.group, camera);
    } finally {
      renderer.setRenderTarget(previous);
      target.dispose();
      colorOnly.dispose();
      this.shell.frustumCulled = this.ring.frustumCulled = this.flame.frustumCulled = true;
      this.clear();
    }
  }

  // Only these two meshes sample depth. Render into the color buffer after
  // sceneRT is unbound. No second traversal of the level or depth copy.
  readonly renderFire = (renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture) => {
    if (!this.group.parent || (!this.flame.visible && !this.particles.mesh.visible)) return false;
    for (const mesh of [this.particles.mesh, this.flame]) {
      mesh.material.uniforms.uSceneDepth.value = depth;
      mesh.material.uniforms.uClip.value.set(camera.near, camera.far);
    }
    camera.layers.set(FIRE_LAYER);
    renderer.render(this.group, camera);
    return true;
  };

  clear(): void {
    this.group.removeFromParent();
    this.flame.visible = this.shell.visible = this.ring.visible = false;
    this.flame.material.uniforms.uSteps.value = 0;
    this.flameHeight = this.flameRadius = this.light.w = 0;
    this.particles.reset(0);
    this.particles.mesh.layers.set(INSTANCE_PASS_LAYER.main);
    this.particles.mesh.material.uniforms.uClip.value.set(0, 0);
    this.particles.mesh.material.uniforms.uSceneDepth.value = null;
    this.ribbon.hide();
    for (const light of this.tackleLights) light.set(0, 0, 0, 0);
    this.move = this.tier = undefined;
    this.emitAt = this.elapsed = 0;
    this.released = false;
  }

  dispose(): void {
    this.clear();
    for (const mesh of [this.flame, this.shell, this.ring, this.particles.mesh, this.ribbon.mesh]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  inspect() {
    return {
      move: this.move ?? null, tier: this.tier ?? null, attached: this.group.parent !== null, particles: this.particles.count,
      bounces: this.particles.bounces, ribbonSegments: this.ribbon.segments,
      volumeSteps: this.flame.material.uniforms.uSteps.value, flameRadius: this.flameRadius, flameHeight: this.flameHeight, light: this.light.w,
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
    this.particles.advance((elapsed - this.elapsed) / 1000, floor, effect === 'blazing-charge');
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
    else {
      this.particles.mesh.layers.set(FIRE_LAYER);
      this.fire(frame, effect === 'blazing-charge');
    }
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
    const { life, history, ribbon } = BATTLE_EFFECT_QUALITY[tier];
    const rush = (elapsed - timing.windupMs) / (timing.impactMs - timing.windupMs);
    const seconds = elapsed / 1000;
    const burn = battleBurnMs(blaze ? 'blazing-charge' : 'flame-wheel', tier);
    const trailMs = (blaze ? 218 : 192) * life;
    if (blaze && rush < 0 && elapsed >= this.emitAt) {
      // Negative radial impulse draws the first sparks and sand into the
      // caster's feet. These particles never bind to the target's vortex.
      this.tip.copy(playerStart);
      this.tip.y = floor(playerStart.x, playerStart.z) + 0.035;
      this.emit('dust', 2, this.tip, 0.53, -3.8, frame);
      this.emit('ember', 3, this.tip, 0.48, -1.4, frame);
      this.emitAt = Math.min(elapsed + 62, timing.windupMs);
    }
    if (rush > 0 && impactAge < trailMs) {
      const alpha = smoothstep(rush / 0.52) * (1 - smoothstep(impactAge / trailMs));
      const end = Math.min(1, rush);
      const tail = Math.min(end, history);
      const turn = blaze ? smoothstep((elapsed - timing.impactMs + 30) / 108) : 0;
      this.ribbon.update(ribbon, blaze ? 2 : 3, blaze ? 0.38 : 0.31, alpha, seconds, false, sideways, (t, point) => {
        const offset = rushDistance(end - (1 - t) * tail, travel);
        point.copy(playerStart).addScaledVector(axis, -offset);
        point.y = THREE.MathUtils.lerp(playerStart.y, player.y, t) + 0.27 + Math.sin(t * Math.PI) * 0.16;
        if (turn > 0 && t > 0.52) {
          // sideways points clockwise. Bend the last knots from +axis toward -sideways.
          const hook = smoothstep((t - 0.52) / 0.48) * turn;
          const angle = hook * (1.8 + Math.max(0, impactAge) * VORTEX_SPEED / 1000);
          point.lerp(frame.enemyStart, hook)
            .addScaledVector(axis, 0.42 * hook * Math.cos(angle))
            .addScaledVector(sideways, -0.42 * hook * Math.sin(angle));
          point.y += hook * (0.22 + 0.81 * hook);
        }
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
      uniforms.uRay.value = blaze ? 1 - 0.80 * smoothstep((impactAge - 12) / 68) : 1;
      uniforms.uOpacity.value = 1 - smoothstep(burst);
    }
    if (!this.released) {
      this.tip.copy(this.shell.position);
      this.emit('spark', blaze ? 84 : 94, this.tip, 0.23, blaze ? 1.44 : 1.27, frame);
      this.emit('smoke', blaze ? 12 : 10, this.tip, 0.71, 0.8, frame);
      if (blaze) {
        this.tip.copy(frame.enemyStart);
        this.tip.y = floor(this.tip.x, this.tip.z);
        this.emit('dust', 18, this.tip, 0.64, 2.35, frame, undefined, frame.enemyStart);
        this.emit('stone', 14, this.tip, 0.83, 1.05, frame, undefined, frame.enemyStart);
      }
      this.released = true;
    }
    this.updateRing(frame, blaze ? 2.55 : 2.87, (blaze ? 710 : 548) * life, blaze ? 0xff5833 : 0xffa44b);
    if (impactAge >= burn) {
      this.flame.visible = false;
      this.flame.material.uniforms.uSteps.value = 0;
      this.flameHeight = this.flameRadius = this.light.w = 0;
      this.particles.reset(0);
      return;
    }

    const release = Math.max(0, impactAge - CREST_MS);
    // Let the column run out of fuel in place. The last few cohorts at the
    // impact point outlive the volume, including on the shortest tier.
    const volumeEnd = Math.min(890, burn - CREST_MS - 120);
    const fade = blaze
      ? Math.exp(-0.0022 * Math.max(0, release - 90)) * (1 - smoothstep((release - 680) / (volumeEnd - 680)))
      : 1 - smoothstep((impactAge - burn * 0.64) / (burn * 0.36));
    const opacity = smoothstep((impactAge + 33) / timing.hitStopMs) * fade;
    const outward = smoothstep(impactAge / 250);
    const core = frame.enemyStart;
    const cool = blaze ? smoothstep(release / 820) : smoothstep((impactAge - 310) / (burn * 0.52));
    const glow = blaze ? 0.045 * cool * smoothstep((burn - impactAge - 35) / 300) : 0;
    const strength = opacity * (1 - 0.78 * cool) + glow;
    const flicker = 0.91 + (0.06 * Math.sin(seconds * 26) + 0.03 * Math.sin(seconds * 49))
      * (blaze ? 1 - smoothstep(release / 180) : 1);
    this.light.set(core.x, core.y + 0.92, core.z, (blaze ? 7.8 : 5.2) * flicker * strength);
    if (blaze) {
      // Move the existing source with the brighter arm. The wet bed, shells
      // and coral already use receiver normals and inverse-square falloff.
      const phase = seconds * VORTEX_SPEED - 1.65;
      const orbit = 0.36 * outward * (1 - cool);
      this.light.x += orbit * Math.cos(phase);
      this.light.z += orbit * Math.sin(phase);
      this.light.y += 0.12 * Math.sin(2 * phase);
    }
    this.flame.visible = opacity > 0;
    if (!this.flameHeight) this.flameHeight = blaze ? Math.max(4.5, frame.camera.position.distanceTo(core) * 1.36) : 3.46;
    this.flameRadius = blaze ? 0.54 : 1.02;
    const uniforms = this.flame.material.uniforms;
    const rise = smoothstep((impactAge + 36) / (blaze ? CREST_MS + 36 : 159));
    const height = this.flameHeight * (0.2 + 0.8 * rise) * (blaze ? 1 + release * 0.00009 : 1 - 0.78 * cool);
    const expansion = blaze && tier === 'high' ? 1 + 0.105 * outward : 1;
    const radius = this.flameRadius * (0.42 + 0.58 * outward) * (blaze ? 2.06 * expansion : 2.18 * (1 - 0.5 * cool));
    this.flame.position.copy(core);
    this.flame.position.y += height * 0.5 - 0.08;
    this.flame.scale.set(radius, height * 0.5, radius);
    uniforms.uSteps.value = this.flame.visible ? FIRE_STEPS[tier] + (blaze ? 4 : 0) : 0;
    uniforms.uCenter.value.copy(this.flame.position);
    uniforms.uSize.value.copy(this.flame.scale);
    uniforms.uTime.value = seconds;
    uniforms.uOpacity.value = opacity;
    uniforms.uColumn.value = Number(blaze);
    uniforms.uSpin.value = blaze ? seconds * VORTEX_SPEED : 0;
    if (blaze) {
      // Keep the shoulder and crown. Detach the last filaments as the fuel runs out.
      uniforms.uSpineTime.value = spineTime(impactAge);
      uniforms.uSpineMix.value = tier === 'high' ? 1 - smoothstep((release - 285) / 320) : 0;
    }
    uniforms.uShear.value = Math.min(0.52, impactAge * 0.001 * VORTEX_SPEED * 0.092);
    uniforms.uCool.value = cool;
    if (impactAge >= timing.hitStopMs && impactAge < burn - 260 && elapsed >= this.emitAt) {
      const vortex = blaze ? core : undefined;
      this.tip.copy(core);
      this.tip.y = Math.max(floor(core.x, core.z), core.y);
      const ground = this.tip.y;
      this.emit('steam', blaze ? 3 : 8, this.tip, blaze ? 1.03 : 1.44, 0.93, frame, undefined, vortex);
      if (blaze && ground + 0.12 < frame.waterY) {
        this.emit('bubble', 3, this.tip, 0.98, 0.92, frame, undefined, vortex);
      }
      if (blaze) this.emit('dust', 5, this.tip, 1.18, 0.71, frame, undefined, vortex);
      if (ground + 0.35 < frame.waterY && core.y + height >= frame.waterY) {
        this.tip.y = frame.waterY - 0.12;
        this.emit('steam', 6, this.tip, radius, 0.78, frame, undefined, vortex);
      }
      this.tip.y = ground + 0.28;
      this.emit('ember', blaze ? 10 : 13, this.tip, blaze ? 1.09 : 0.78, 1.23, frame, undefined, vortex);
      if (blaze && impactAge < 515) {
        this.tip.y = ground;
        this.emit('stone', 2, this.tip, 1.18, 0.94, frame, undefined, vortex);
      }
      if (blaze) this.tip.y = ground + 0.09;
      this.emit('flame', blaze ? 5 : 7, this.tip, 0.76, blaze ? 0.88 - 0.72 * cool : 0.88, frame, undefined, vortex);
      this.tip.y = ground + 0.28;
      this.emit('ash', 5, this.tip, 1.08, 1.08, frame, undefined, vortex);
      this.tip.y = ground + height * 0.55;
      this.air.set(0, 1.46, 0);
      this.emit('smoke', 4, this.tip, blaze ? 0.63 : 0.88, 1.12, frame, this.air, vortex);
      if (blaze) {
        this.emit('cinder', 5, this.tip, 1.05, 1.26, frame, undefined, vortex);
        this.tip.y = ground + height * 0.79;
        this.emit('cinder', 4, this.tip, 1.42, 0.97, frame, undefined, vortex);
        this.emit('ash', 3, this.tip, 1.18, 0.91, frame, undefined, vortex);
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
    const blaze = frame.effect === 'blazing-charge';
    this.ring.material.blending = blaze ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.ring.material.uniforms.uVortex.value = blaze ? elapsed * VORTEX_SPEED / 1000 : 0;
    this.ring.material.uniforms.uColor.value.setHex(color);
    this.ring.material.uniforms.uTime.value = elapsed / 1000;
    this.ring.material.uniforms.uOpacity.value = blaze ? 1 - smoothstep((t - 0.46) / 0.54) : 0.92 * (1 - smoothstep(t));
  }

  private emit(kind: Parameters<BattleSkillParticles['emit']>[0], count: number, point: THREE.Vector3, spread: number,
    energy: number, frame: BattleEffectFrame, bias?: THREE.Vector3, vortex?: THREE.Vector3): void {
    const budget = BATTLE_EFFECT_QUALITY[frame.tier];
    const remaining = frame.effect === 'blazing-charge' && frame.impactAge >= 0
      ? (budget.blazeMs - frame.impactAge) / 1000 : Infinity;
    // Keep a few low tongues burning even on low, where the last emission
    // precedes the end of the volume. The per-particle reserve still applies.
    const life = vortex && kind === 'flame' ? 1 : budget.life;
    this.particles.emit(kind, Math.max(1, Math.round(count * budget.density)), point, spread, energy, life,
      frame.floor, bias, vortex, remaining, frame.waterY);
  }
}

export function battleHeat(impactAge: number): number {
  if (impactAge < 0) return 0;
  return 0.30 * (1 - smoothstep((impactAge - 85) / 770));
}
