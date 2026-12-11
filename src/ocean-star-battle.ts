import * as THREE from 'three';
import { BATTLE_INTRO_MS, BeierBattle, battleIntro, smoothstep, type BattleCommand } from './game/ocean-star-battle.ts';
import type { Inventory } from './game/inventory.ts';
import { OCEAN_STAR, supportHeightAt } from './game/ocean-star.ts';
import type { Controls } from './input/controls.ts';
import type { Sfx } from './audio/sfx.ts';
import type { OceanStarController, OceanStarBattleFrame } from './render/ocean-star.ts';
import { beierEncounterId } from './render/ocean-star-pets.ts';
import type { OceanStarBattleCamera } from './render/ocean-star-battle-camera.ts';
import type { OceanStarPostPipeline } from './render/postprocess.ts';
import { BattleHud } from './ui/ocean-star/BattleHud.ts';

const RETURN_MS = 880;
const DAMAGE_MS = 720;

interface Encounter {
  readonly index: number;
  readonly rounds: BeierBattle;
  readonly shot: OceanStarBattleCamera;
  readonly startedAt: number;
  readonly heroStart: THREE.Vector3;
  readonly heroHeading: number;
  readonly enemyStart: THREE.Vector3;
  readonly enemyHeading: number;
  readonly axis: THREE.Vector3;
  introMs?: number;
  returnAt?: number;
}

interface BattleOptions {
  mount: HTMLElement;
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  hero: THREE.Object3D;
  oceanStar: OceanStarController;
  post: OceanStarPostPipeline;
  inventory: Inventory;
  controls: Controls;
  sfx: Sfx;
  canStart: () => boolean;
}

export class OceanStarBattle {
  private session?: Encounter;
  private readonly hud: BattleHud;
  private readonly screen = new THREE.Vector2();
  private readonly flashCenter = new THREE.Vector2();
  private readonly heroPosition = new THREE.Vector3();
  private readonly enemyPosition = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();
  private returnFinished = false;

  constructor(private readonly options: BattleOptions) {
    const { mount, controls, oceanStar, inventory } = options;
    this.hud = new BattleHud(mount, (command) => this.choose(command), () => this.leave(performance.now()));
    oceanStar.pets.restoreCaptures(inventory.snapshot.captures.filter(({ pet }) => pet === 'beier').map(({ encounterId }) => encounterId));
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
      returning: session.returnAt !== undefined,
      rounds: session.rounds.snapshot,
    } : null;
  }

  private pick(event: PointerEvent): number | undefined {
    const { canvas, camera, canStart, oceanStar } = this.options;
    if (this.active || !canStart()) return;
    const rect = canvas.getBoundingClientRect();
    this.screen.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    return oceanStar.pickBeier(camera, this.screen, rect.height, event.pointerType !== 'mouse');
  }

  private start(index: number): void {
    const { camera, hero, oceanStar, controls, sfx, canStart } = this.options;
    if (this.active || !canStart()) return;
    const startedAt = performance.now();
    if (!oceanStar.pets.beginEncounter(index)) return;
    controls.setSuspended(true);
    const shot = oceanStar.createBattleCamera(camera, index);
    const enemy = oceanStar.pets.beier[index];
    const enemyStart = new THREE.Vector3().copy(enemy.position);
    const axis = shot.hero.clone().sub(enemyStart).setY(0).normalize();
    this.session = {
      index, shot, startedAt, rounds: new BeierBattle(), axis,
      heroStart: hero.position.clone(), heroHeading: hero.rotation.y,
      enemyStart, enemyHeading: enemy.heading,
    };
    this.hud.begin();
    sfx.play('prompt');
  }

  private choose(command: BattleCommand): void {
    const now = performance.now();
    if (!this.session?.introMs || this.session.returnAt !== undefined || !this.session.rounds.choose(command, now)) return;
    this.syncRound(this.session, now);
  }

  private leave(now: number): void {
    if (!this.session || this.session.returnAt !== undefined) return;
    this.session.returnAt = now;
    this.hud.hide();
  }

  private syncRound(session: Encounter, now: number): void {
    const { inventory, oceanStar, sfx } = this.options;
    const state = session.rounds.snapshot;
    if (state.outcome === 'fled' || state.outcome === 'defeat') {
      this.leave(now);
      return;
    }
    if (state.outcome === 'victory') {
      inventory.recordPetCapture('beier', beierEncounterId(session.index));
      oceanStar.pets.captureParticipant();
      sfx.play('confirm');
    } else if (state.hit?.at === now) {
      this.hud.showDamage(state.hit);
      sfx.play('land');
    }
    this.hud.update(state);
  }

  prepareFrame(now: number): OceanStarBattleFrame | undefined {
    const session = this.session;
    if (!session) return;
    const { camera, oceanStar, post } = this.options;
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
    const push = returning ? 1 - smoothstep((progress - 0.39) / 0.61) : opening.push;
    const pair = returning ? 1 - smoothstep(progress / 0.39) : opening.pair;
    const opacity = returning ? smoothstep((progress - 0.35) / 0.65) : opening.otherOpacity;
    const staged = returning ? 1 - smoothstep((progress - 0.34) / 0.66) : smoothstep((elapsed - 240) / 640);
    const tilt = returning ? 0 : opening.shake;

    const focusDistance = session.shot.apply(push, pair, tilt);
    this.heroPosition.copy(session.heroStart).lerp(session.shot.hero, staged);
    if (staged > 0 && staged < 1 && session.heroStart.distanceToSquared(session.shot.hero) > 0.01) {
      this.heroPosition.y = Math.max(this.heroPosition.y, supportHeightAt(this.heroPosition.x, this.heroPosition.z, oceanStar.world));
    }
    this.enemyPosition.copy(session.enemyStart);

    const { hit } = session.rounds.snapshot;
    const hitAge = !returning && hit ? Math.max(0, now - hit.at) : Infinity;
    if (hit && hitAge < DAMAGE_MS) {
      const impact = Math.sin(Math.PI * Math.min(1, hitAge / 350));
      const heroAttacks = hit.target === 'beier';
      this.heroPosition.addScaledVector(session.axis, (heroAttacks ? -0.24 : 0.12) * impact);
      this.enemyPosition.addScaledVector(session.axis, (heroAttacks ? -0.12 : 0.22) * impact);
    } else {
      this.hud.clearDamage();
    }

    const facing = Math.atan2(-session.axis.x, -session.axis.z);
    const enemyFacing = Math.atan2(session.axis.x, session.axis.z);
    const enemyView = Math.atan2(camera.position.x - session.enemyStart.x, camera.position.z - session.enemyStart.z);
    const profile = Math.atan2(Math.sin(enemyView - enemyFacing), Math.cos(enemyView - enemyFacing));
    const cheek = Math.sign(profile) * Math.min(Math.PI / 3, Math.max(0, Math.abs(profile) - Math.PI / 3) * 0.85);
    const heroHeading = this.turnToward(session.heroHeading, facing, staged);
    const enemyHeading = this.turnToward(session.enemyHeading, enemyFacing + cheek * pair, staged);
    oceanStar.pets.showBattleFrame(opacity, this.enemyPosition, enemyHeading);

    camera.updateMatrixWorld();
    if (session.introMs === undefined) {
      this.projected.copy(session.shot.target).project(camera);
      this.flashCenter.set(this.projected.x * 0.5 + 0.5, this.projected.y * 0.5 + 0.5);
      post.setBattleLens(opening, this.flashCenter);
    } else if (hit && hitAge < DAMAGE_MS) {
      const height = hit.target === 'seer' ? OCEAN_STAR.heroVisualHeight : oceanStar.pets.beier[session.index].home.height;
      const target = hit.target === 'seer' ? this.heroPosition : this.enemyPosition;
      this.projected.copy(target);
      this.projected.y += height + 0.10;
      this.projected.project(camera);
      this.hud.positionDamage(50 + 50 * this.projected.x, 50 - 50 * this.projected.y);
      this.projected.copy(target);
      this.projected.y += height * 0.48;
      this.projected.project(camera);
      this.flashCenter.set(this.projected.x * 0.5 + 0.5, this.projected.y * 0.5 + 0.5);
      post.setBattleLens({
        distortion: 1, vignette: 0, flash: (hit.skill ? 0.39 : 0.24) * (1 - smoothstep(hitAge / 290)),
        shockRadius: 0.03 + hitAge * 0.00075,
      }, this.flashCenter);
    } else {
      post.setBattleLens();
    }
    this.returnFinished = returning && progress >= 1;
    return { heroPosition: this.heroPosition, heroHeading, focusDistance };
  }

  finishFrame(): void {
    if (!this.returnFinished) return;
    this.returnFinished = false;
    this.session = undefined;
    this.options.oceanStar.pets.endEncounter();
    this.options.controls.setSuspended(false);
    this.hud.end();
  }

  private turnToward(from: number, to: number, progress: number): number {
    const delta = to - from;
    return from + Math.atan2(Math.sin(delta), Math.cos(delta)) * progress;
  }
}
