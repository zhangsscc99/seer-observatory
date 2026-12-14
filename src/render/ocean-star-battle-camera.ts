import * as THREE from 'three';
import { CAMERA_COLLISION, evaluateCameraClearance, maxSupportHeightAround, supportHeightAt, sweepCameraTerrainCrest } from '../game/ocean-star.ts';
import type { CameraObstacleVolume, OceanStarWorld, Vec3 } from '../game/ocean-star.ts';
import { smoothstep } from '../game/ocean-star-battle.ts';
import { COMPANION, petVolumeIsClear, type WildPetMotion } from '../game/ocean-star-pets.ts';
import type { BattleShot } from './ocean-star-battle-occlusion.ts';

const UP = new THREE.Vector3(0, 1, 0);

export interface OceanStarBattleFrame {
  focusDistance: number;
  occlusionShot?: BattleShot;
  returnAt?: number;
}

interface Shot {
  player: THREE.Vector3;
  push: THREE.QuadraticBezierCurve3;
  pair: THREE.QuadraticBezierCurve3;
  aim: THREE.Vector3;
  fov: number;
}

export class OceanStarBattleCamera {
  readonly original;
  readonly target: THREE.Vector3;
  readonly player: THREE.Vector3;
  private readonly foot: THREE.Vector3;
  private readonly battleTarget: THREE.Vector3;
  private readonly shot: Shot;
  private readonly enemyRadius: number;
  private readonly targetRotation = new THREE.Quaternion();
  private readonly aim = new THREE.Vector3();
  private readonly sample = new THREE.Vector3();
  private readonly lastSample = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    player: THREE.Vector3,
    enemy: WildPetMotion,
    private readonly world: OceanStarWorld,
    private readonly obstacles: readonly CameraObstacleVolume[],
    private readonly occluded: (from: THREE.Vector3, to: THREE.Vector3) => boolean,
    enemyLift = 0,
  ) {
    this.original = {
      position: camera.position.clone(), rotation: camera.quaternion.clone(),
      fov: camera.fov, filmOffset: camera.filmOffset, aspect: camera.aspect,
    };
    this.foot = new THREE.Vector3().copy(enemy.position);
    this.target = this.foot.clone();
    this.target.y += enemy.home.height * 0.51;
    this.battleTarget = this.target.clone().addScaledVector(UP, enemyLift);
    this.enemyRadius = enemy.radius;
    this.shot = this.planShot(player, enemy.position);
    this.player = this.shot.player;
  }

  apply(push: number, pair: number, shake: number, skillZoom = 0, lift = 0): number {
    const { camera, original, shot, target } = this;
    // The eye stays on the tested path. Pan only as the gap closes, especially on phones.
    const zoom = skillZoom * (0.35 + 0.65 * smoothstep((camera.aspect - 0.45) / 1.05));
    const follow = smoothstep(zoom / 18) * 0.79;
    this.aim.copy(target).lerp(shot.aim, pair * (1 - follow));
    if (push <= 0) {
      camera.position.copy(original.position);
      camera.quaternion.copy(original.rotation);
    } else {
      if (pair > 0) shot.pair.getPoint(pair, camera.position);
      else shot.push.getPoint(push, camera.position);
      camera.lookAt(this.aim);
      this.targetRotation.copy(camera.quaternion);
      camera.quaternion.copy(original.rotation).slerp(this.targetRotation, smoothstep(push * 1.6));
      camera.rotateZ(shake);
      camera.rotateX(shake * 0.5);
    }
    const closeFov = Math.min(42, original.fov * 0.87);
    // Widen the two-shot if the phone rotates into a narrower aspect during the encounter.
    const fit = Math.max(1, original.aspect / camera.aspect);
    const pairFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(shot.fov / 2)) * fit));
    const fov = THREE.MathUtils.lerp(THREE.MathUtils.lerp(original.fov, closeFov, push), pairFov, pair) - zoom;
    if (pair > 0 && camera.aspect > 1) {
      // Raise the combatants into the space between the status cards and the command panel.
      camera.rotateX(-Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * 0.33 * pair * (1 - smoothstep(zoom / 16) * 0.92)));
    }
    if (lift > 0) {
      // Keep the tested eye position. Frame the foot just inside the lower edge as the plume rises.
      this.targetRotation.copy(camera.quaternion);
      camera.lookAt(this.foot);
      camera.rotateX(Math.atan((camera.aspect < 1 ? 0.986 : 0.95) * Math.tan(THREE.MathUtils.degToRad(fov / 2))));
      camera.quaternion.slerp(this.targetRotation, 1 - lift);
    }
    const filmOffset = original.filmOffset * (1 - push);
    if (camera.fov !== fov || camera.filmOffset !== filmOffset) {
      camera.fov = fov;
      camera.filmOffset = filmOffset;
      camera.updateProjectionMatrix();
    }
    return camera.position.distanceTo(this.aim);
  }

  private planShot(player: THREE.Vector3, enemy: Vec3): Shot {
    const start = this.original.position;
    const fromTarget = start.clone().sub(this.target);
    const distance = fromTarget.length();
    fromTarget.normalize();
    const distances = new Set([1.82, 2.45, 3.3, 4.4, distance * 0.78].map((near) => Math.min(near, distance * 0.85)));
    const paths = [...distances].sort((a, b) => a - b).flatMap((near) => {
      const path = this.path(start, this.target.clone().addScaledVector(fromTarget, near), player);
      return path ? [path] : [];
    });
    const hold = new THREE.QuadraticBezierCurve3(start, start, start);
    let stationary: Shot | undefined;
    const fromEnemy = player.clone().sub(enemy).setY(0);
    const separation = fromEnemy.length();
    if (separation < 0.01) fromEnemy.copy(fromTarget).setY(0);
    if (fromEnemy.lengthSq() < 1e-4) fromEnemy.set(0, 0, 1);
    fromEnemy.normalize();

    // Keep the companion close to its current pose when it already fits the encounter.
    const stances = separation >= 1.3 && separation <= 3.3 && Math.abs(player.y - enemy.y) <= 1.15 ? [player] : [];
    const heightGap = Math.max(0.8, enemy.y - supportHeightAt(enemy.x, enemy.z, this.world));
    for (const angle of [0, 45, -45, 90, -90, 135, -135, 180]) {
      const spot = fromEnemy.clone().applyAxisAngle(UP, THREE.MathUtils.degToRad(angle)).multiplyScalar(1.95).add(enemy);
      spot.y = maxSupportHeightAround(spot.x, spot.z, COMPANION.radius, this.world) + 0.13;
      if (Math.abs(spot.y - enemy.y) <= heightGap &&
        petVolumeIsClear(spot.x, spot.y, spot.z, COMPANION.radius, COMPANION.height, this.obstacles)) {
        stances.push(spot);
      }
    }

    const baseFov = this.camera.aspect < 1 ? 52 : 56;
    for (const angle of [45, 60, 70, -45, -60, -70]) {
      for (const stance of stances) {
        const playerCenter = stance.clone().addScaledVector(UP, COMPANION.height * 0.5);
        const axis = stance.clone().sub(enemy).setY(0);
        const gap = axis.length();
        axis.normalize();
        const aim = playerCenter.clone().lerp(this.battleTarget, 0.52).addScaledVector(UP, 0.10);
        const azimuth = THREE.MathUtils.degToRad(angle);
        const spread = gap * Math.abs(Math.sin(azimuth)) * 0.5 + 0.38;
        const halfWidth = Math.tan(THREE.MathUtils.degToRad(baseFov / 2)) * this.camera.aspect;
        const radius = Math.max(3.05, spread / (halfWidth * 0.9) + gap * 0.19);
        const side = axis.clone().applyAxisAngle(UP, azimuth);
        const eye = aim.clone().addScaledVector(side, radius);
        eye.y = Math.min(CAMERA_COLLISION.maxCameraY, Math.max(eye.y + 0.68, supportHeightAt(eye.x, eye.z, this.world) + 0.82));
        if (!this.hasClearance(eye) || !this.canSee(eye, this.battleTarget) || !this.canSee(eye, playerCenter)) continue;
        for (const push of paths) {
          const pair = this.path(push.v2, eye, stance);
          if (pair) return { player: stance, push, pair, aim, fov: baseFov };
        }
        if (!stationary) {
          const pair = this.path(start, eye, stance);
          if (pair) stationary = { player: stance, push: hold, pair, aim, fov: baseFov };
        }
      }
    }

    // If the encounter is viewed through a tight crevice, use the clear opening
    // along the incoming camera ray and widen to include the nearest clear stance.
    if (stationary) return stationary;
    const push = paths[0] ?? hold;
    const stance = stances.find((spot) => this.canSee(push.v2, spot.clone().addScaledVector(UP, COMPANION.height * 0.55))) ?? player;
    const aim = stance.clone().addScaledVector(UP, COMPANION.height * 0.55).lerp(this.battleTarget, 0.5);
    return { player: stance, push, pair: new THREE.QuadraticBezierCurve3(push.v2, push.v2, push.v2), aim, fov: Math.max(baseFov, 64) };
  }

  private canSee(eye: THREE.Vector3, target: THREE.Vector3): boolean {
    return sweepCameraTerrainCrest(eye.x, eye.y, eye.z, target.x, target.y, target.z, this.world, 0.06) <= 0 &&
      !this.occluded(eye, target);
  }

  private hasClearance(point: THREE.Vector3): boolean {
    return point.y <= CAMERA_COLLISION.maxCameraY &&
      evaluateCameraClearance(point.x, point.y, point.z, this.world, this.obstacles).minClearance >= CAMERA_COLLISION.minClearance;
  }

  private path(from: THREE.Vector3, to: THREE.Vector3, player: THREE.Vector3): THREE.QuadraticBezierCurve3 | undefined {
    const distance = from.distanceTo(to);
    if (distance < 1e-5) return new THREE.QuadraticBezierCurve3(from, from, to);
    for (const rise of [0, 1.4, 3.2, 5.2]) {
      const middle = from.clone().lerp(to, 0.5);
      middle.y += rise;
      const curve = new THREE.QuadraticBezierCurve3(from, middle, to);
      const checks = Math.min(190, Math.max(10, Math.ceil((distance + rise) / 0.24)));
      let clear = true;
      this.lastSample.copy(from);
      for (let i = 1; i <= checks; i++) {
        curve.getPoint(i / checks, this.sample);
        const height = this.sample.y - player.y;
        const intersectsPlayer = height > -0.13 && height < COMPANION.height + 0.13 &&
          Math.hypot(this.sample.x - player.x, this.sample.z - player.z) < COMPANION.radius + 0.13;
        const intersectsEnemy = Math.min(this.sample.distanceToSquared(this.target),
          this.sample.distanceToSquared(this.battleTarget)) < (this.enemyRadius + 0.13) ** 2;
        if (intersectsPlayer || intersectsEnemy || !this.hasClearance(this.sample) || this.occluded(this.lastSample, this.sample)) {
          clear = false;
          break;
        }
        this.lastSample.copy(this.sample);
      }
      if (clear) return curve;
    }
  }
}
