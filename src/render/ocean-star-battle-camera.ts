import * as THREE from 'three';
import { OCEAN_STAR, CAMERA_COLLISION, evaluateCameraClearance, supportHeightAt, sweepCameraTerrainCrest } from '../game/ocean-star.ts';
import type { CameraObstacleVolume, OceanStarWorld, Vec3 } from '../game/ocean-star.ts';
import { BEIER } from '../game/ocean-star-pets.ts';
import { smoothstep } from '../game/ocean-star-battle.ts';

const UP = new THREE.Vector3(0, 1, 0);

interface Shot {
  hero: THREE.Vector3;
  push: THREE.QuadraticBezierCurve3;
  pair: THREE.QuadraticBezierCurve3;
  aim: THREE.Vector3;
  fov: number;
}

export class OceanStarBattleCamera {
  readonly original;
  readonly target: THREE.Vector3;
  readonly hero: THREE.Vector3;
  private readonly shot: Shot;
  private readonly targetRotation = new THREE.Quaternion();
  private readonly aim = new THREE.Vector3();
  private readonly sample = new THREE.Vector3();
  private readonly lastSample = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    hero: THREE.Vector3,
    enemy: Vec3,
    enemyHeight: number,
    private readonly world: OceanStarWorld,
    private readonly obstacles: readonly CameraObstacleVolume[],
    private readonly occluded: (from: THREE.Vector3, to: THREE.Vector3) => boolean,
  ) {
    this.original = {
      position: camera.position.clone(), rotation: camera.quaternion.clone(),
      fov: camera.fov, filmOffset: camera.filmOffset, aspect: camera.aspect,
    };
    this.target = new THREE.Vector3().copy(enemy);
    this.target.y += enemyHeight * 0.51;
    this.shot = this.planShot(hero, enemy);
    this.hero = this.shot.hero;
  }

  apply(push: number, pair: number, shake: number): number {
    const { camera, original, shot, target } = this;
    if (push <= 0) {
      camera.position.copy(original.position);
      camera.quaternion.copy(original.rotation);
    } else {
      if (pair > 0) shot.pair.getPoint(pair, camera.position);
      else shot.push.getPoint(push, camera.position);
      this.aim.copy(target).lerp(shot.aim, pair);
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
    const fov = THREE.MathUtils.lerp(THREE.MathUtils.lerp(original.fov, closeFov, push), pairFov, pair);
    const filmOffset = original.filmOffset * (1 - push);
    if (camera.fov !== fov || camera.filmOffset !== filmOffset) {
      camera.fov = fov;
      camera.filmOffset = filmOffset;
      camera.updateProjectionMatrix();
    }
    return camera.position.distanceTo(this.aim.copy(target).lerp(shot.aim, pair));
  }

  private planShot(hero: THREE.Vector3, enemy: Vec3): Shot {
    const start = this.original.position;
    const fromTarget = start.clone().sub(this.target);
    const distance = fromTarget.length();
    fromTarget.normalize();
    const pushDistances = new Set([1.82, 2.45, 3.3, 4.4, distance * 0.78].map((near) => Math.min(near, distance * 0.85)));
    const paths = [...pushDistances].sort((a, b) => a - b).flatMap((near) => {
      const eye = this.target.clone().addScaledVector(fromTarget, near);
      const path = this.path(start, eye, hero);
      return path ? [path] : [];
    });
    const hold = new THREE.QuadraticBezierCurve3(start, start, start);
    let stationary: Shot | undefined;
    const fromEnemy = hero.clone().sub(enemy).setY(0);
    const separation = fromEnemy.length();
    if (separation < 0.01) fromEnemy.copy(fromTarget).setY(0);
    if (fromEnemy.lengthSq() < 1e-4) fromEnemy.set(0, 0, 1);
    fromEnemy.normalize();

    // Keep the explorer's pose when both models can be framed. For distant targets,
    // stage the existing hero beside the encounter while leaving the walker in place.
    const stances = separation >= 1.3 && separation <= 3.3 && Math.abs(hero.y - enemy.y) <= 1.15 ? [hero] : [];
    for (const angle of [0, 45, -45, 90, -90, 135, -135, 180]) {
      const spot = fromEnemy.clone().applyAxisAngle(UP, THREE.MathUtils.degToRad(angle)).multiplyScalar(2.1).add(enemy);
      spot.y = supportHeightAt(spot.x, spot.z, this.world);
      if (Math.abs(spot.y - enemy.y) <= 0.8 && this.hasClearance(this.sample.copy(spot).addScaledVector(UP, 0.65))) {
        stances.push(spot);
      }
    }

    const baseFov = this.camera.aspect < 1 ? 54 : 38;
    for (const stance of stances) {
      const heroCenter = stance.clone().addScaledVector(UP, OCEAN_STAR.heroVisualHeight * 0.5);
      const axis = stance.clone().sub(enemy).setY(0);
      const gap = axis.length();
      axis.normalize();
      const aim = heroCenter.clone().lerp(this.target, 0.46).addScaledVector(UP, 0.18);
      for (const angle of [135, 45, -45, -135, 60, -60, 70, -70]) {
        const azimuth = THREE.MathUtils.degToRad(angle);
        const spread = gap * Math.abs(Math.sin(azimuth)) * 0.5 + 0.60;
        const halfWidth = Math.tan(THREE.MathUtils.degToRad(baseFov / 2)) * this.camera.aspect;
        const radius = Math.max(3.05, spread / (halfWidth * 0.9) + gap * 0.19);
        const side = axis.clone().applyAxisAngle(UP, azimuth);
        const eye = aim.clone().addScaledVector(side, radius);
        eye.y = Math.min(CAMERA_COLLISION.maxCameraY, Math.max(eye.y + 0.95, supportHeightAt(eye.x, eye.z, this.world) + 0.82));
        if (!this.hasClearance(eye) || !this.canSee(eye, this.target) || !this.canSee(eye, heroCenter)) continue;
        for (const push of paths) {
          const pair = this.path(push.v2, eye, stance);
          if (pair) return { hero: stance, push, pair, aim, fov: baseFov };
        }
        if (!stationary) {
          const pair = this.path(start, eye, stance);
          if (pair) stationary = { hero: stance, push: hold, pair, aim, fov: baseFov };
        }
      }
    }

    // If the encounter is viewed through a tight crevice, use the clear opening
    // along the incoming camera ray and widen to include the nearest clear stance.
    if (stationary) return stationary;
    const push = paths[0] ?? hold;
    const stance = stances.find((spot) => this.canSee(push.v2, spot.clone().addScaledVector(UP, 0.65))) ?? hero;
    const aim = stance.clone().addScaledVector(UP, 0.76).lerp(this.target, 0.5);
    return { hero: stance, push, pair: new THREE.QuadraticBezierCurve3(push.v2, push.v2, push.v2), aim, fov: Math.max(baseFov, 64) };
  }

  private canSee(eye: THREE.Vector3, target: THREE.Vector3): boolean {
    return sweepCameraTerrainCrest(eye.x, eye.y, eye.z, target.x, target.y, target.z, this.world, 0.06) <= 0 &&
      !this.occluded(eye, target);
  }

  private hasClearance(point: THREE.Vector3): boolean {
    return point.y <= CAMERA_COLLISION.maxCameraY &&
      evaluateCameraClearance(point.x, point.y, point.z, this.world, this.obstacles).minClearance >= CAMERA_COLLISION.minClearance;
  }

  private path(from: THREE.Vector3, to: THREE.Vector3, hero: THREE.Vector3): THREE.QuadraticBezierCurve3 | undefined {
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
        const heroHeight = this.sample.y - hero.y;
        const overlapsHero = heroHeight > -0.13 && heroHeight < OCEAN_STAR.heroVisualHeight + 0.13 &&
          Math.hypot(this.sample.x - hero.x, this.sample.z - hero.z) < OCEAN_STAR.playerRadius + 0.13;
        const overlapsBeier = this.sample.distanceToSquared(this.target) < (BEIER.radius + 0.13) ** 2;
        if (overlapsHero || overlapsBeier || !this.hasClearance(this.sample) || this.occluded(this.lastSample, this.sample)) {
          clear = false;
          break;
        }
        this.lastSample.copy(this.sample);
      }
      if (clear) return curve;
    }
  }
}
