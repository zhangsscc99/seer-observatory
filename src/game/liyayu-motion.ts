import { smoothstep } from './ocean-star-battle.ts';
import { petVolumeIsClear, type WildPetMotion } from './ocean-star-pets.ts';
import { isOnWalkStep, supportHeightAt, terrainNormalAt, type CameraObstacleVolume, type OceanStarWorld, type Vec3 } from './ocean-star.ts';
import { angleDelta, clamp, damp } from './rng.ts';
import { LIYAYU } from './space.ts';

const CRUISE_SPEED = 0.68;
const SPRINT_SPEED = 1.74;
const TURN_LIMIT = 2.7;
const TAU = 2 * Math.PI;
const DEG = Math.PI / 180;
const FOOTPRINT_X = [-LIYAYU.halfWidth, 0, LIYAYU.halfWidth].map((x) => x * LIYAYU.length);
const FOOTPRINT_Z = [LIYAYU.tailZ, LIYAYU.tailZ / 2, 0, LIYAYU.noseZ / 2, LIYAYU.noseZ].map((z) => z * LIYAYU.length);
const BELLY_Y = LIYAYU.bellyY * LIYAYU.length;

/** YXZ angles with the nose tangent to the bed in the requested travel direction. */
export function liyayuTerrainAttitude(x: number, z: number, heading: number, world: OceanStarWorld) {
  if (isOnWalkStep(x, z, world)) return { pitch: 0, roll: 0 };
  const normal = terrainNormalAt(x, z, world);
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  const along = normal.x * sin + normal.z * cos;
  const across = normal.x * cos - normal.z * sin;
  return { pitch: Math.atan2(along, normal.y), roll: Math.atan2(-across, Math.hypot(normal.y, along)) };
}

export class LiyayuMotion implements WildPetMotion {
  readonly home: Vec3 & { height: number; heading: number };
  readonly position: Vec3;
  readonly radius = LIYAYU.radius;
  heading: number;
  course: number;
  pitch = 0;
  roll = 0;
  tuck = 0;
  bank = 0;
  tailBend = 0;
  private retreating = false;
  private patrolPhase: number;
  private tailPhase: number;
  private hoverPhase: number;
  private clock: number;
  private speed = 0;

  constructor(x: number, z: number, heading: number, phase: number, world: OceanStarWorld) {
    this.heading = this.course = heading;
    this.patrolPhase = this.tailPhase = this.hoverPhase = phase;
    this.clock = phase * 0.13;
    const pose = this.samplePose(x, z, heading, LIYAYU.hover, world);
    this.position = { x, y: pose.y, z };
    this.home = { ...this.position, height: LIYAYU.height, heading };
    this.pitch = pose.pitch;
    this.roll = pose.roll;
  }

  update(hero: Vec3, dt: number, world: OceanStarWorld, obstacles: readonly CameraObstacleVolume[],
    neighbors: readonly WildPetMotion[]): void {
    if (dt <= 0) return;
    const { position: pet, home, radius } = this;
    const awayX = pet.x - hero.x;
    const awayZ = pet.z - hero.z;
    const distance = Math.hypot(awayX, pet.y + LIYAYU.height * 0.5 - (hero.y + 0.63), awayZ);
    this.retreating = distance < (this.retreating ? 2.65 : 1.95);
    this.tuck += (Number(this.retreating) - this.tuck) * damp(this.retreating ? 9 : 3, dt);

    this.clock += dt;
    const cycle = this.clock % 12;
    const patrol = 1 - smoothstep((cycle - 7.8) / 0.6) + smoothstep((cycle - 11.0) / 0.6);
    const drive = Math.max(patrol, this.tuck);
    this.patrolPhase += dt * drive * 1.12;
    const escape = Math.atan2(awayX, awayZ);
    const retreat = 1.68 * this.tuck;
    const dx = home.x + Math.sin(this.patrolPhase) * 0.60 + Math.sin(escape) * retreat - pet.x;
    const dz = home.z + Math.cos(this.patrolPhase) * 0.53 + Math.cos(escape) * retreat - pet.z;
    const bearing = Math.atan2(dx, dz);
    const turn = clamp(angleDelta(this.course, bearing) * 5, -TURN_LIMIT, TURN_LIMIT) * drive;
    this.course += turn * dt;

    const speedLimit = CRUISE_SPEED + (SPRINT_SPEED - CRUISE_SPEED) * this.tuck;
    const advance = Math.min(speedLimit * dt, Math.hypot(dx, dz)) * drive * Math.max(0, Math.cos(angleDelta(this.course, bearing)));
    const x = pet.x + advance * Math.sin(this.course);
    const z = pet.z + advance * Math.cos(this.course);

    const lean = Math.min(1, Math.abs(turn) / 0.60) * (5 + 7 * clamp((Math.abs(turn) - 0.60) / (TURN_LIMIT - 0.60), 0, 1));
    this.bank += (-Math.sign(turn) * lean * DEG - this.bank) * damp(8, dt);
    const pace = clamp(this.speed / CRUISE_SPEED, 0, 1);
    const power = clamp(this.speed / SPRINT_SPEED, 0, 1);
    this.tailPhase += dt * TAU * (1.38 + 0.92 * power);
    this.hoverPhase += dt * (2.1 + 1.2 * pace);
    const wave = Math.sin(this.tailPhase);
    const heading = this.course + wave * (0.068 * pace + 0.13 * power);
    this.tailBend = Math.sin(this.tailPhase - 0.85) * (0.04 + 0.96 * power);
    const hover = LIYAYU.hover + Math.sin(this.hoverPhase) * (0.005 + 0.025 * pace);

    const proposed = this.samplePose(x, z, heading, hover, world);
    const accepted = proposed.y <= proposed.limit && Math.abs(proposed.y - pet.y) <= 1.8 * dt &&
      petVolumeIsClear(x, proposed.y + BELLY_Y, z, radius, home.height - BELLY_Y, obstacles) &&
      neighbors.every((other) => other === this || proposed.y + home.height <= other.position.y ||
        other.position.y + other.home.height <= proposed.y ||
        Math.hypot(other.position.x - x, other.position.z - z) >= radius + other.radius);
    const pose = accepted ? proposed : this.samplePose(pet.x, pet.z, heading, hover, world);
    if (pose.y <= pose.limit && Math.abs(pose.y - pet.y) <= 1.8 * dt) {
      if (accepted) {
        pet.x = x;
        pet.z = z;
      }
      pet.y = pose.y;
      this.heading = heading;
      this.pitch = pose.pitch;
      this.roll = pose.roll;
    }
    this.speed += ((accepted ? advance / dt : 0) - this.speed) * damp(10, dt);
  }

  private samplePose(x: number, z: number, heading: number, hover: number, world: OceanStarWorld) {
    const floor = supportHeightAt(x, z, world);
    const { pitch, roll: slopeRoll } = liyayuTerrainAttitude(x, z, heading, world);
    const roll = slopeRoll + this.bank;
    const sinR = Math.sin(roll), cosR = Math.cos(roll);
    const sinP = Math.sin(pitch), cosP = Math.cos(pitch);
    const sinH = Math.sin(heading), cosH = Math.cos(heading);
    let y = floor + hover;
    // Rotate the lower footprint in the same YXZ order as the mesh. The banked fin
    // and the uphill end need room even when the terrain curves under the fish.
    for (const localX of FOOTPRINT_X) {
      const px = localX * cosR - BELLY_Y * sinR;
      const py = localX * sinR + BELLY_Y * cosR;
      for (const localZ of FOOTPRINT_Z) {
        const pz = py * sinP + localZ * cosP;
        const offsetY = py * cosP - localZ * sinP;
        const bed = supportHeightAt(x + px * cosH + pz * sinH, z - px * sinH + pz * cosH, world);
        y = Math.max(y, bed - offsetY + 0.018);
      }
    }
    return { y, limit: floor + LIYAYU.maxHover, pitch, roll };
  }
}
