import * as THREE from 'three';
import type { Sfx } from './audio/sfx.ts';
import type { Inventory } from './game/inventory.ts';
import {
  BATTLE_CAPTURE_IMPACT_MS, BATTLE_INTRO_MS, BATTLE_PUSH_MS, BATTLE_TURN_MS, FIRE_SKILL_TIMING,
  BeierBattle, battleIntro, smoothstep,
  type BattleCommand, type BattleOutcome,
} from './game/ocean-star-battle.ts';
import { COMPANION } from './game/ocean-star-pets.ts';
import { supportHeightAt } from './game/ocean-star.ts';
import type { Controls } from './input/controls.ts';
import { CaptureCapsule } from './render/capture-capsule.ts';
import type { OceanStarBattleCamera, OceanStarBattleFrame } from './render/ocean-star-battle-camera.ts';
import { CHARGE_CONTACT_GAP, fireSkillPose, type FireSkillPose } from './render/ocean-star-battle-motion.ts';
import { OceanStarBattleVfx } from './render/ocean-star-battle-vfx.ts';
import { beierEncounterId } from './render/ocean-star-pets.ts';
import type { OceanStarController } from './render/ocean-star.ts';
import type { OceanStarPostPipeline } from './render/postprocess.ts';
import { BattleHud } from './ui/ocean-star/BattleHud.ts';

const RETURN_MS = 880;
const HIT_FLASH_MS = 235;

interface Encounter {
  readonly index: number;
  readonly rounds: BeierBattle;
  readonly shot: OceanStarBattleCamera;
  readonly startedAt: number;
  readonly playerStart: THREE.Vector3;
  readonly playerHeading: number;
  readonly enemyStart: THREE.Vector3;
  readonly enemyHeading: number;
  readonly axis: THREE.Vector3;
  readonly sideways: THREE.Vector3;
  introMs?: number;
  returnAt?: number;
}

interface BattleOptions {
  mount: HTMLElement;
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  oceanStar: OceanStarController;
  post: OceanStarPostPipeline;
  inventory: Inventory;
  controls: Controls;
  sfx: Sfx;
  canStart: () => boolean;
  onExit: (outcome: BattleOutcome) => void;
}

export class OceanStarBattle {
  private session?: Encounter;
  private readonly hud: BattleHud;
  private readonly capsule = new CaptureCapsule();
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly screen = new THREE.Vector2();
  private readonly flashCenter = new THREE.Vector2();
  private readonly playerPosition = new THREE.Vector3();
  private readonly enemyPosition = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();
  private readonly captureOrigin = new THREE.Vector3();
  private readonly captureTarget = new THREE.Vector3();
  private effects?: OceanStarBattleVfx;
  private returnFinished = false;

  constructor(private readonly options: BattleOptions) {
    const { mount, controls, oceanStar } = options;
    this.hud = new BattleHud(mount, (command) => this.choose(command), () => this.leave(performance.now()));
    controls.surfaceTargets = {
      pick: (event) => this.pick(event),
      highlight: (index, pressed) => oceanStar.pets.highlightBeier(index, pressed),
      activate: (index) => this.start(index),
    };
  }

  get active(): boolean {
    return this.session !== undefined;
  }

  inspect() {
    const session = this.session;
    return session ? {
      index: session.index,
      introMs: session.introMs ?? null,
      startedAt: session.startedAt,
      returning: session.returnAt !== undefined,
      originalCamera: session.shot.original.position.toArray(),
      originalRotation: session.shot.original.rotation.toArray(),
      rounds: session.rounds.snapshot,
    } : null;
  }

  inspectSkillEffects() {
    return this.effects?.inspect() ?? null;
  }

  private pick(event: PointerEvent): number | undefined {
    const { canvas, camera, canStart, oceanStar } = this.options;
    if (this.active || !canStart()) return;
    const rect = canvas.getBoundingClientRect();
    this.screen.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    return oceanStar.pickBeier(camera, this.screen, rect.height, event.pointerType !== 'mouse');
  }

  private start(index: number): void {
    const { camera, oceanStar, controls, inventory, sfx, canStart } = this.options;
    if (this.active || !canStart()) return;
    const startedAt = performance.now();
    if (!oceanStar.pets.beginEncounter(index)) return;
    controls.setSuspended(true);
    const shot = oceanStar.createBattleCamera(camera, index);
    const enemy = oceanStar.pets.beier[index];
    const enemyStart = new THREE.Vector3().copy(enemy.position);
    const axis = shot.player.clone().sub(enemyStart).setY(0).normalize();
    this.session = {
      index, shot, startedAt, rounds: new BeierBattle(inventory), axis,
      sideways: new THREE.Vector3(axis.z, 0, -axis.x),
      playerStart: new THREE.Vector3().copy(oceanStar.pets.follow.position),
      playerHeading: oceanStar.pets.follow.heading,
      enemyStart, enemyHeading: enemy.heading,
    };
    this.hud.begin(this.session.rounds.playerLevel);
    sfx.play('prompt');
  }

  private choose(command: BattleCommand): boolean {
    const now = performance.now();
    const session = this.session;
    if (session?.introMs === undefined || session.returnAt !== undefined || !session.rounds.choose(command, now)) return false;
    const { effect } = session.rounds.animation.action ?? {};
    if (effect) {
      const { oceanStar, post } = this.options;
      const timing = FIRE_SKILL_TIMING[effect];
      this.effects ??= new OceanStarBattleVfx(oceanStar.world);
      this.effects.begin(oceanStar.group, effect, post.getTier(), now, 8700 + session.index * 31 + session.rounds.snapshot.round);
      this.hud.fadeForAction(timing.impactMs + timing.afterImpactMs);
    } else
    if (command.kind === 'skill' || command.kind === 'capture' || command.kind === 'item') {
      this.hud.fadeForAction(command.kind === 'capture' ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_TURN_MS);
    }
    this.syncRound(session, now);
    return true;
  }

  private leave(now: number): void {
    if (!this.session || this.session.returnAt !== undefined) return;
    this.session.returnAt = now;
    this.effects?.clear();
    this.options.post.setBattleHeat(0);
    this.hud.hide();
  }

  private syncRound(session: Encounter, now: number): void {
    const { inventory, oceanStar, sfx } = this.options;
    const state = session.rounds.snapshot;
    if (state.outcome === 'fled' || state.outcome === 'defeat') {
      this.leave(now);
      return;
    }
    if (state.outcome === 'victory' || state.outcome === 'captured') {
      inventory.recordPetCapture('beier', beierEncounterId(session.index), state.outcome);
      oceanStar.pets.retireParticipant();
      sfx.play('confirm');
    }
    if (state.hit?.at === now) {
      this.hud.showDamage(state.hit);
      if (state.hit.kind !== 'burn') sfx.play('land');
    } else if (!state.hit) {
      this.hud.clearDamage();
    }
    this.hud.update(state);
  }

  prepareFrame(now: number): OceanStarBattleFrame | undefined {
    const session = this.session;
    if (!session) return;
    this.capsule.hide();
    const { camera, canvas, oceanStar, post } = this.options;
    const elapsed = Math.max(0, now - session.startedAt);
    if (session.introMs === undefined && elapsed >= BATTLE_INTRO_MS) {
      session.introMs = elapsed;
      this.hud.update(session.rounds.snapshot);
      this.hud.show();
    } else if (session.introMs !== undefined && session.returnAt === undefined && session.rounds.advance(now)) {
      this.syncRound(session, now);
    }

    const returning = session.returnAt !== undefined;
    const progress = returning ? THREE.MathUtils.clamp((now - session.returnAt!) / RETURN_MS, 0, 1) : 0;
    const opening = battleIntro(elapsed);
    // Reverse the same collision-checked paths, then leave the exploration springs where they were.
    const push = returning ? 1 - smoothstep((progress - 0.39) / 0.61) : opening.push;
    const pair = returning ? 1 - smoothstep(progress / 0.39) : opening.pair;
    const opacity = returning ? smoothstep((progress - 0.35) / 0.65) : opening.otherOpacity;
    const staged = returning ? 1 - smoothstep((progress - 0.34) / 0.66) : smoothstep((elapsed - 390) / 690);
    this.playerPosition.copy(session.playerStart).lerp(session.shot.player, staged);
    if (staged > 0 && staged < 1) {
      const { x, z } = this.playerPosition;
      this.playerPosition.y = Math.max(this.playerPosition.y, supportHeightAt(x, z, oceanStar.world) + 0.08);
    }
    this.enemyPosition.copy(session.enemyStart);

    const { hit, action, impactAt } = session.rounds.animation;
    const effect = returning ? undefined : action?.effect;
    const actionAge = action ? now - action.startedAt : 0;
    const impactAge = impactAt === null ? -1 : Math.max(0, now - impactAt);
    const hitAge = !returning && hit ? (effect ? impactAge : Math.max(0, now - hit.at)) : Infinity;
    const flash = (effect === 'spark' ? 0.53 : effect ? 0.82 : 1) * (1 - smoothstep(hitAge / HIT_FLASH_MS));
    const scorch = effect ? this.effects!.burnStrength(impactAge) : 0;
    let pose: FireSkillPose | undefined;
    if (effect) {
      const gap = Math.hypot(session.shot.player.x - session.enemyStart.x, session.shot.player.z - session.enemyStart.z);
      pose = fireSkillPose(effect, actionAge, impactAge, Math.max(0, gap - CHARGE_CONTACT_GAP), scorch);
      this.playerPosition.addScaledVector(session.axis, -pose.playerTravel);
      if (effect !== 'spark' && pose.playerTravel > 0) {
        const travel = Math.min(1, pose.playerTravel / Math.max(gap, 0.01));
        const height = THREE.MathUtils.lerp(session.shot.player.y, session.enemyStart.y + 0.05, travel);
        const floor = supportHeightAt(this.playerPosition.x, this.playerPosition.z, oceanStar.world);
        this.playerPosition.y = Math.max(height, floor + 0.08) + 0.105 * Math.sin(Math.PI * travel);
      }
      this.enemyPosition.addScaledVector(session.axis, -pose.enemyPush).addScaledVector(session.sideways, pose.enemyJitter);
    } else if (!returning && action && (action.command.kind === 'attack' || action.command.kind === 'skill')) {
      const step = Math.max(0, Math.min(1, (now - action.startedAt) / (BATTLE_TURN_MS * 0.68)));
      const lunge = 0.23 * Math.sin(Math.PI * step);
      if (action.actor === 'player') this.playerPosition.addScaledVector(session.axis, -lunge);
      else this.enemyPosition.addScaledVector(session.axis, lunge);
    }
    if (!effect && hit && hitAge < HIT_FLASH_MS) {
      const shake = flash * Math.sin(hitAge * 0.091) * 0.10;
      if (hit.target === 'player') this.playerPosition.addScaledVector(session.sideways, shake);
      else this.enemyPosition.addScaledVector(session.sideways, shake);
    }

    const facing = Math.atan2(-session.axis.x, -session.axis.z);
    const playerHeading = this.turnToward(session.playerHeading, facing, staged);
    const enemyHeading = this.turnToward(session.enemyHeading, facing + Math.PI, staged);
    oceanStar.pets.showBattleFrame(opacity, this.playerPosition, playerHeading, this.enemyPosition, enemyHeading, staged,
      hit?.target, flash, pose, scorch, Math.max(0, impactAge) / 1000);

    const shake = this.reducedMotion.matches ? 0 : pose?.shake ?? 0;
    const focusDistance = session.shot.apply(push, pair, returning ? 0 : opening.shake + shake);
    const enemyHeight = oceanStar.pets.beier[session.index].home.height;
    if (pose) {
      const heat = this.effects!.update(now, actionAge, impactAge, pose.flight, this.playerPosition, this.enemyPosition,
        enemyHeight, session.axis, camera.position);
      post.setBattleHeat(heat);
    } else if (this.effects) {
      this.effects.clear();
      post.setBattleHeat(0);
    }
    camera.updateMatrixWorld();
    if (session.introMs === undefined) {
      this.projected.copy(session.shot.target).project(camera);
      this.flashCenter.set(this.projected.x * 0.5 + 0.5, this.projected.y * 0.5 + 0.5);
      post.setBattleLens(opening, this.flashCenter);
    } else if (hit && !returning) {
      const playerHit = hit.target === 'player';
      const height = playerHit ? COMPANION.height : enemyHeight;
      this.projected.copy(playerHit ? this.playerPosition : this.enemyPosition);
      this.projected.y += height + 0.07;
      this.projected.project(camera);
      this.hud.positionDamage(50 + 50 * this.projected.x, 50 - 50 * this.projected.y);
    } else if (!returning && action?.command.kind === 'capture' && !this.reducedMotion.matches) {
      this.captureOrigin.copy(this.playerPosition);
      this.captureOrigin.y += COMPANION.height * 0.73;
      this.captureTarget.copy(this.enemyPosition);
      this.captureTarget.y += enemyHeight * 0.50;
      const flash = this.capsule.update(this.hud.captureImage(action.command.id), now - action.startedAt,
        this.captureOrigin, this.captureTarget, camera, canvas);
      this.projected.copy(this.captureTarget).project(camera);
      this.hud.positionCaptureFlash(50 + 50 * this.projected.x, 50 - 50 * this.projected.y, flash);
    }
    if (session.introMs !== undefined) post.setBattleLens();
    this.returnFinished = returning && progress >= 1;
    const occlusionShot = returning || elapsed < BATTLE_PUSH_MS ? undefined : pair === 1 ? 'two-shot' : 'close-up';
    return { focusDistance, occlusionShot, returnAt: session.returnAt };
  }

  renderCapture(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    return this.capsule.render(renderer, camera);
  }

  finishFrame(): void {
    if (!this.returnFinished || !this.session) return;
    const outcome = this.session.rounds.snapshot.outcome;
    this.returnFinished = false;
    this.session = undefined;
    this.options.oceanStar.pets.endEncounter();
    this.options.controls.setSuspended(false);
    this.hud.end();
    if (outcome) this.options.onExit(outcome);
  }

  private turnToward(from: number, to: number, progress: number): number {
    const delta = to - from;
    return from + Math.atan2(Math.sin(delta), Math.cos(delta)) * progress;
  }
}
