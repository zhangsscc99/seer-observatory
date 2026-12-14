import * as THREE from 'three';
import type { Sfx } from './audio/sfx.ts';
import type { Inventory, PetInstanceId } from './game/inventory.ts';
import {
  BATTLE_CAPTURE_IMPACT_MS, BATTLE_INTRO_MS, BATTLE_PUSH_MS, BATTLE_TURN_MS, FIRE_SKILL_TIMING, WildBattle, battleIntro, smoothstep,
  type BattleAction, type BattleCommand, type BattleOutcome,
} from './game/ocean-star-battle.ts';
import { COMPANION } from './game/ocean-star-pets.ts';
import { supportHeightAt } from './game/ocean-star.ts';
import { LIYAYU } from './game/space.ts';
import type { Controls } from './input/controls.ts';
import type { BattlePetFrame } from './render/battle-pet-material.ts';
import { sampleFireMotion } from './render/battle-skill-motion.ts';
import { CaptureCapsule } from './render/capture-capsule.ts';
import type { OceanStarBattleCamera, OceanStarBattleFrame } from './render/ocean-star-battle-camera.ts';
import { battleBurnMs, battleHeat, OceanStarBattleEffects } from './render/ocean-star-battle-effects.ts';
import type { OceanStarController } from './render/ocean-star.ts';
import type { OceanStarPostPipeline } from './render/postprocess.ts';
import { BattleHud } from './ui/ocean-star/BattleHud.ts';

const RETURN_MS = 880;
const HIT_FLASH_MS = 235;

interface Encounter {
  readonly index: number;
  readonly rounds: WildBattle;
  readonly shot: OceanStarBattleCamera;
  readonly startedAt: number;
  readonly playerStart: THREE.Vector3;
  readonly playerHeading: number;
  readonly enemyStart: THREE.Vector3;
  readonly enemyHeading: number;
  readonly enemyHeight: number;
  readonly enemyRadius: number;
  readonly enemyLift: number;
  readonly axis: THREE.Vector3;
  readonly sideways: THREE.Vector3;
  readonly gap: number;
  introMs?: number;
  returnAt?: number;
  viewPet?: PetInstanceId;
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
  onExit: (outcome: BattleOutcome, viewPet?: PetInstanceId) => void;
}

export class OceanStarBattle {
  private session?: Encounter;
  private readonly hud: BattleHud;
  private readonly capsule = new CaptureCapsule();
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly flashCenter = new THREE.Vector2();
  private readonly playerPosition = new THREE.Vector3();
  private readonly enemyPosition = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();
  private readonly captureOrigin = new THREE.Vector3();
  private readonly captureTarget = new THREE.Vector3();
  private returnFinished = false;
  private effects?: OceanStarBattleEffects;
  private effectAction?: BattleAction;
  private skillPhase?: {
    phase: ReturnType<typeof sampleFireMotion>['phase'] | 'legacy';
    hitstop: boolean;
    shake: number;
    travel: number;
    visualImpactAt: number | null;
  };
  private readonly floor = (x: number, z: number) => supportHeightAt(x, z, this.options.oceanStar.world);

  constructor(private readonly options: BattleOptions) {
    this.hud = new BattleHud(options.mount, (command) => this.choose(command),
      (viewPet) => this.leave(performance.now(), viewPet), (id) => this.resolveCapture(id));
  }

  prepareEffects(): void {
    if (this.effects) return;
    const { oceanStar, post } = this.options;
    // The prewarmed effects can be used in either scene's first encounter.
    this.effects = new OceanStarBattleEffects(oceanStar.group, oceanStar.mats.shared.uFireLight.value);
    this.effects.prepare(post.renderer);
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

  inspectEffects() {
    return {
      ...this.effects?.inspect(),
      motion: this.skillPhase ?? null,
      heat: this.options.post.getBattleHeat(),
    };
  }

  private clearEffects(): void {
    if (this.effectAction) this.effects?.clear();
    this.effectAction = this.skillPhase = undefined;
    this.options.post.setBattleHeat(0);
    this.options.post.setFirePass();
    this.options.post.setFireRefraction();
  }

  start(index: number): void {
    const { camera, oceanStar, controls, inventory, sfx, canStart } = this.options;
    const lead = oceanStar.pets.companionPet;
    if (this.active || !canStart() || !lead || inventory.snapshot.pendingCapture) return;
    const startedAt = performance.now();
    if (!oceanStar.pets.beginEncounter(index)) return;
    controls.setSuspended(true);
    // The first encounter was warmed under the loading screen. Later
    // encounters recreate their released buffers before command selection.
    this.prepareEffects();
    const shot = oceanStar.createBattleCamera(camera, index);
    const enemy = oceanStar.pets.wild[index];
    const { position, heading, home, radius } = enemy.motion;
    const enemyStart = new THREE.Vector3().copy(position);
    const axis = shot.player.clone().sub(enemyStart).setY(0);
    const gap = axis.length();
    axis.normalize();
    this.session = {
      index, shot, startedAt, rounds: new WildBattle(inventory, lead, enemy), axis, gap,
      sideways: new THREE.Vector3(axis.z, 0, -axis.x),
      playerStart: new THREE.Vector3().copy(oceanStar.pets.follow.position),
      playerHeading: oceanStar.pets.follow.heading,
      enemyStart, enemyHeading: heading, enemyHeight: home.height, enemyRadius: radius,
      enemyLift: enemy.species === 'liyayu' ? LIYAYU.battleLift : 0,
    };
    this.hud.begin(lead, this.session.rounds.enemy);
    sfx.play('prompt');
  }

  private choose(command: BattleCommand): boolean {
    const now = performance.now();
    const session = this.session;
    if (session?.introMs === undefined || session.returnAt !== undefined || !session.rounds.choose(command, now)) return false;
    if (command.kind === 'skill' || command.kind === 'capture' || command.kind === 'item') {
      const effect = session.rounds.animation.action?.effect;
      const timing = effect && FIRE_SKILL_TIMING[effect];
      this.hud.fadeForAction(timing ? timing.impactMs + timing.afterImpactMs
        : command.kind === 'capture' ? BATTLE_CAPTURE_IMPACT_MS : BATTLE_TURN_MS);
    }
    this.syncRound(session, now);
    return true;
  }

  private leave(now: number, viewPet?: PetInstanceId): void {
    if (!this.session || this.session.returnAt !== undefined || this.options.inventory.snapshot.pendingCapture) return;
    this.session.viewPet = viewPet;
    this.session.returnAt = now;
    this.clearEffects();
    this.hud.hide();
  }

  private resolveCapture(releaseId: PetInstanceId): void {
    const id = this.session?.rounds.snapshot.capturedId;
    const { inventory } = this.options;
    const { pendingCapture } = inventory.snapshot;
    if (!id || !pendingCapture || !inventory.resolveCapture(id, releaseId)) return;
    this.hud.showCapture(pendingCapture, inventory.snapshot.pets, releaseId === id ? 'released' : 'joined');
  }

  private syncRound(session: Encounter, now: number): void {
    const { inventory, oceanStar, sfx } = this.options;
    const state = session.rounds.snapshot;
    if (state.outcome === 'fled' || state.outcome === 'defeat') {
      this.leave(now);
      return;
    }
    if (state.outcome === 'victory' || state.outcome === 'captured') {
      oceanStar.pets.retireParticipant();
      sfx.play('confirm');
    }
    if (state.hit?.at === now) {
      this.hud.showDamage(state.hit);
      if (!state.hit.kind) sfx.play('land');
    } else if (!state.hit) {
      this.hud.clearDamage();
    }
    this.hud.update(state);
    if (state.capturedId) {
      const { pendingCapture, pets } = inventory.snapshot;
      const captured = pendingCapture ?? pets.find(({ id }) => id === state.capturedId);
      if (captured) this.hud.showCapture(captured, pets, pendingCapture ? 'pending' : 'joined');
    }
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
    const playerLift = session.rounds.player.species === 'liyayu' ? LIYAYU.battleLift : 0;
    if (session.enemyLift || playerLift) {
      opening.flash = opening.shake = 0;
      opening.push = smoothstep(elapsed / BATTLE_PUSH_MS);
    }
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
    this.playerPosition.y += playerLift * staged;
    this.enemyPosition.copy(session.enemyStart);
    this.enemyPosition.y += session.enemyLift * staged;

    const { hit, action, impactAt, knockoutAt } = session.rounds.animation;
    const hitAge = !returning && hit ? Math.max(0, now - hit.at) : Infinity;
    const flash = 1 - smoothstep(hitAge / HIT_FLASH_MS);
    if (!returning && !action?.effect && action && (action.command.kind === 'attack' || action.command.kind === 'skill')) {
      const step = Math.max(0, Math.min(1, (now - action.startedAt) / (BATTLE_TURN_MS * 0.68)));
      const lunge = 0.23 * Math.sin(Math.PI * step);
      if (action.actor === 'player') this.playerPosition.addScaledVector(session.axis, -lunge);
      else this.enemyPosition.addScaledVector(session.axis, lunge);
    }
    if (!action?.effect && hit && hitAge < HIT_FLASH_MS) {
      const shake = flash * Math.sin(hitAge * 0.091) * 0.10;
      if (hit.target === 'player') this.playerPosition.addScaledVector(session.sideways, shake);
      else this.enemyPosition.addScaledVector(session.sideways, shake);
    }

    const facing = Math.atan2(-session.axis.x, -session.axis.z);
    const playerHeading = this.turnToward(session.playerHeading, facing, staged);
    const enemyHeading = this.turnToward(session.enemyHeading, facing + Math.PI, staged);
    let meshFrame: BattlePetFrame | undefined;
    let cameraShake = 0;
    let skillZoom = 0;
    let lift = 0;
    const { player } = session.rounds;
    const move = !returning && action?.actor === 'player' && action.command.kind === 'skill'
      ? action.effect ?? (player.species === 'yanhuohou' ? 'tackle' : undefined) : undefined;
    if (move && action?.command.kind === 'skill') {
      if (this.effectAction !== action) {
        this.clearEffects();
        this.effectAction = action;
      }
      if (move === 'flame-wheel' || move === 'blazing-charge') post.setFirePass(this.effects!.renderFire);
      const moveAge = now - action.startedAt;
      const impactAge = impactAt === null ? -1 : now - impactAt;
      const height = session.enemyHeight;
      const tier = post.getTier();
      const { gap } = session;
      const travel = Math.max(0, gap - (COMPANION.radius * 0.54 + session.enemyRadius * 0.63));
      if (move === 'tackle') {
        this.skillPhase = { phase: 'legacy', hitstop: false, shake: 0, travel: 0, visualImpactAt: impactAt };
      } else {
        const motion = sampleFireMotion(move, moveAge, impactAge, knockoutAt === null ? -1 : now - knockoutAt,
          travel, player.skills[action.command.slot].power ?? 0, battleBurnMs(move, tier),
          hit?.kind === 'burn' ? hitAge : Infinity);
        const { caster, target } = motion;
        this.playerPosition.addScaledVector(session.axis, -caster.travel);
        const approach = Math.max(0, caster.travel) / Math.max(0.01, gap);
        if (caster.travel !== 0 || caster.lift !== 0) {
          const ground = this.floor(this.playerPosition.x, this.playerPosition.z);
          this.playerPosition.y = Math.max(ground + 0.036,
            THREE.MathUtils.lerp(session.shot.player.y + playerLift, session.enemyStart.y + session.enemyLift, approach) + caster.lift);
        }
        this.enemyPosition.addScaledVector(session.axis, -target.travel);
        this.enemyPosition.addScaledVector(session.sideways, target.roll * 0.16);
        this.enemyPosition.y += target.lift;
        if (hit?.kind === 'burn' && move !== 'blazing-charge') target.flash = Math.max(target.flash, flash * 0.42);
        if (!this.reducedMotion.matches) {
          cameraShake = motion.shake;
          skillZoom = motion.zoom;
          if (move === 'blazing-charge') {
            lift = smoothstep((impactAge - 36) / 218) * (1 - smoothstep((impactAge - 552) / 450));
          } else if (move === 'flame-wheel') {
            lift = 0.29 * smoothstep(impactAge / 188) * (1 - smoothstep((impactAge - 280) / 354));
          }
        }
        meshFrame = { caster, target, time: moveAge / 1000, contactAge: Infinity };
        this.skillPhase = {
          phase: motion.phase, hitstop: motion.stopped, shake: cameraShake, travel: caster.travel, visualImpactAt: impactAt,
        };
      }
      this.effects!.update({
        effect: move, tier, elapsed: moveAge, impactAge, camera,
        player: this.playerPosition, playerStart: session.shot.player, enemy: this.enemyPosition, enemyStart: session.enemyStart,
        axis: session.axis, sideways: session.sideways, travel, height, heading: facing, floor: this.floor,
        waterY: oceanStar.mats.shared.uWaterSurfaceY.value,
      });
      if (move === 'tackle' && hitAge < HIT_FLASH_MS) {
        meshFrame = { time: moveAge / 1000, contactAge: hitAge, contactLights: this.effects!.tackleLights };
      }
      post.setBattleHeat(move === 'blazing-charge' ? battleHeat(impactAge) : 0);
    } else if (this.effectAction) this.clearEffects();
    const focusDistance = session.shot.apply(push, pair, returning ? 0 : opening.shake + cameraShake, skillZoom, lift);

    oceanStar.pets.showBattleFrame(opacity, this.playerPosition, playerHeading, this.enemyPosition, enemyHeading, staged,
      hit?.target, flash, meshFrame);

    camera.updateMatrixWorld();
    if (move) post.setFireRefraction(oceanStar.mats.shared.uFireLight.value, meshFrame?.time);
    if (session.introMs === undefined) {
      this.projected.copy(session.shot.target).project(camera);
      this.flashCenter.set(this.projected.x * 0.5 + 0.5, this.projected.y * 0.5 + 0.5);
      post.setBattleLens(opening, this.flashCenter);
    } else if (hit && !returning) {
      const playerHit = hit.target === 'player';
      const height = playerHit ? oceanStar.pets.companionHeight : session.enemyHeight;
      this.projected.copy(playerHit ? this.playerPosition : this.enemyPosition);
      this.projected.y += height + 0.07;
      this.projected.project(camera);
      this.hud.positionDamage(50 + 50 * this.projected.x, 50 - 50 * this.projected.y);
    } else if (!returning && action?.command.kind === 'capture' && !this.reducedMotion.matches) {
      this.captureOrigin.copy(this.playerPosition);
      this.captureOrigin.y += oceanStar.pets.companionHeight * 0.73;
      this.captureTarget.copy(this.enemyPosition);
      this.captureTarget.y += session.enemyHeight * 0.50;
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
    const { rounds, viewPet } = this.session;
    const outcome = rounds.snapshot.outcome;
    this.returnFinished = false;
    this.session = undefined;
    this.effects?.dispose();
    this.effects = undefined;
    this.options.oceanStar.pets.endEncounter();
    this.options.controls.setSuspended(false);
    this.hud.end();
    if (outcome) this.options.onExit(outcome, viewPet);
  }

  private turnToward(from: number, to: number, progress: number): number {
    const delta = to - from;
    return from + Math.atan2(Math.sin(delta), Math.cos(delta)) * progress;
  }
}
