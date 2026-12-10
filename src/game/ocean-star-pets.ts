import {
  biomeAt, cameraVolumeSignedDist, maxSupportHeightAround, OCEAN_STAR, pathCenterXAt, supportHeightAt,
  type CameraObstacleVolume,
  type OceanStarWorld, type Vec3,
} from './ocean-star.ts';
import { angleDelta, clamp, damp, mulberry32 } from './rng.ts';

export const COMPANION = {
  height: 0.78,
  radius: 0.49, // Horizontal envelope with the model's animated pitch.
  heroClearance: 0.35,
  slotDistance: 1.40,
  maxDistance: 2.65,
  maxSpeed: 12.4,
} as const;

const COMPANION_MIN_DISTANCE = OCEAN_STAR.playerRadius + COMPANION.radius + COMPANION.heroClearance;
const SLOT_BEARING = -0.86; // Forward flank keeps the companion in the narrow portrait view.
const SLOT_TURNS = [0, Math.PI / 3, -Math.PI / 3, Math.PI * 2 / 3, -Math.PI * 2 / 3, Math.PI];
const STEER_TURNS = [0, 0.68, -0.68, 1.24, -1.24, 1.72, -1.72];

export function petVolumeIsClear(
  x: number, y: number, z: number, radius: number, height: number, obstacles: readonly CameraObstacleVolume[],
): boolean {
  for (const volume of obstacles) {
    if (y >= volume.maxY || y + height <= volume.minY) continue;
    const reach = volume.radius + radius;
    if (Math.abs(volume.x - x) >= reach || Math.abs(volume.z - z) >= reach) continue;
    if (cameraVolumeSignedDist(x, (volume.minY + volume.maxY) * 0.5, z, volume) < radius) return false;
  }
  return true;
}

export class CompanionMotion {
  readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  heading = 0;
  pitch = 0;
  private readonly world: OceanStarWorld;
  private readonly obstacles: readonly CameraObstacleVolume[];
  private readonly lastHero: Vec3 = { x: 0, y: 0, z: 0 };
  private bearing = 0;
  private vx = 0;
  private vz = 0;
  private phase = 0;

  constructor(world: OceanStarWorld, obstacles: readonly CameraObstacleVolume[]) {
    this.world = world;
    this.obstacles = obstacles;
    this.reset(world.spawn, world.spawn.heading);
  }

  reset(hero: Vec3, heading: number): void {
    this.bearing = heading + SLOT_BEARING;
    Object.assign(this.position, this.slot(hero));
    Object.assign(this.lastHero, hero);
    this.heading = Math.atan2(hero.x - this.position.x, hero.z - this.position.z);
    this.pitch = 0;
    this.vx = 0;
    this.vz = 0;
    this.phase = 0;
  }

  private floor(x: number, z: number): number {
    return maxSupportHeightAround(x, z, COMPANION.radius, this.world) + 0.045;
  }

  private clear(x: number, y: number, z: number): boolean {
    return petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, this.obstacles) && y >= this.floor(x, z);
  }

  private slot(hero: Vec3): Vec3 {
    const ceiling = OCEAN_STAR.waterSurfaceY - COMPANION.height - 0.04;
    for (const turn of SLOT_TURNS) {
      const bearing = this.bearing + turn;
      const x = hero.x + Math.sin(bearing) * COMPANION.slotDistance;
      const z = hero.z + Math.cos(bearing) * COMPANION.slotDistance;
      const y = Math.min(ceiling, Math.max(hero.y, this.floor(x, z)) + 0.25);
      if (y - hero.y < 1.1 && petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, this.obstacles)) {
        return { x, y, z };
      }
    }
    return { ...this.position };
  }

  update(hero: Vec3, heroHeading: number, dt: number): void {
    if (dt <= 0) return;
    const heroVx = (hero.x - this.lastHero.x) / dt;
    const heroVz = (hero.z - this.lastHero.z) / dt;
    Object.assign(this.lastHero, hero);
    const heroSpeed = Math.hypot(heroVx, heroVz);
    const pace = clamp(heroSpeed / OCEAN_STAR.walkSpeed, 0, 1);
    const pet = this.position;
    this.bearing += angleDelta(this.bearing, heroHeading + SLOT_BEARING) * damp(6, dt);
    const goal = this.slot(hero);
    const goalDist = Math.hypot(goal.x - pet.x, goal.z - pet.z);
    const pull = goalDist > 0.04 ? 5.2 * (goalDist - 0.04) / goalDist : 0;
    this.vx += (heroVx + (goal.x - pet.x) * pull - this.vx) * damp(14, dt);
    this.vz += (heroVz + (goal.z - pet.z) * pull - this.vz) * damp(14, dt);
    const gap = Math.hypot(pet.x - hero.x, pet.z - hero.z);
    const separating = gap < COMPANION_MIN_DISTANCE;
    const clearanceStep = separating ? COMPANION_MIN_DISTANCE - gap + 0.012 : 0;
    const travel = Math.min(Math.max(Math.hypot(this.vx, this.vz) * dt, clearanceStep), COMPANION.maxSpeed * dt);
    const direction = Math.atan2(this.vx, this.vz);

    this.phase += dt * (2.5 + pace * 5.4);
    const float = 0.19 + (1 - Math.cos(this.phase)) * (0.032 + pace * 0.055);
    const lookahead = Math.min(goalDist, travel + 0.24);
    const aheadFloor = this.floor(pet.x + Math.sin(direction) * lookahead, pet.z + Math.cos(direction) * lookahead);
    const floor = this.floor(pet.x, pet.z);
    const ceiling = OCEAN_STAR.waterSurfaceY - COMPANION.height - 0.04;
    const targetY = Math.min(ceiling, Math.max(hero.y, floor, Math.min(aheadFloor, hero.y + 0.68)) + float);
    const rise = clamp((targetY - pet.y) * damp(13, dt), -3.0 * dt, 3.6 * dt);
    const nextY = this.clear(pet.x, pet.y + rise, pet.z) ? pet.y + rise : pet.y;

    let stepX = 0;
    let stepZ = 0;
    if (travel > 1e-5) {
      const away = Math.atan2(pet.x - hero.x, pet.z - hero.z);
      const turns = separating
        ? [away, away + 0.65, away - 0.65, direction]
        : [...STEER_TURNS.map((turn) => direction + turn), away];
      for (const turn of turns) {
        const dx = Math.sin(turn) * travel;
        const dz = Math.cos(turn) * travel;
        const x = pet.x + dx;
        const z = pet.z + dz;
        const nextGap = Math.hypot(x - hero.x, z - hero.z);
        if (nextGap < COMPANION_MIN_DISTANCE && (!separating || nextGap <= gap)) continue;
        if (!this.clear(x, nextY, z)) continue;
        if (travel > 0.12 && !this.clear(pet.x + dx * 0.5, (pet.y + nextY) * 0.5, pet.z + dz * 0.5)) continue;
        stepX = dx;
        stepZ = dz;
        break;
      }
    }

    pet.x += stepX;
    pet.z += stepZ;
    pet.y = nextY;
    const moving = clamp(Math.hypot(stepX, stepZ) / dt / 1.8, 0, 1);
    const idleHeading = Math.atan2(hero.x - pet.x, hero.z - pet.z);
    const travelHeading = Math.atan2(stepX, stepZ);
    const desiredHeading = idleHeading + angleDelta(idleHeading, travelHeading) * moving;
    this.heading += clamp(angleDelta(this.heading, desiredHeading) * damp(9, dt), -5.6 * dt, 5.6 * dt);
    this.pitch += ((Math.sin(this.phase) * 0.024 + pace * 0.044) - this.pitch) * damp(8, dt);
  }
}

const BEIER_HABITATS = [
  { habitat: 'reef', biome: 'core', count: 5, spreadX: 2.2, spreadZ: 2.7 },
  { habitat: 'coral-forest', biome: 'north', count: 3, spreadX: 3.1, spreadZ: 3.5 },
  { habitat: 'sand-flat', biome: 'south', count: 4, spreadX: 2.7, spreadZ: 2.5 },
] as const;

type BeierHabitat = typeof BEIER_HABITATS[number]['habitat'];

export const BEIER = {
  radius: 0.43,
  height: 0.61,
  approach: 1.85,
  relax: 2.35,
  homeSpacing: 1.06,
  roamRadius: 1.08,
  roamSpeed: 0.23,
  retreatSpeed: 0.62,
} as const;

export interface BeierHome extends Vec3 {
  habitat: BeierHabitat;
  height: number;
  heading: number;
  phase: number;
}

export function buildBeierHomes(world: OceanStarWorld, obstacles: readonly CameraObstacleVolume[]): BeierHome[] {
  const rng = mulberry32(530175);
  const homes: BeierHome[] = [];
  for (const { habitat, biome, count, spreadX, spreadZ } of BEIER_HABITATS) {
    const center = world.biomes[biome].waypoint;
    let placed = 0;
    for (let i = 0; i < 240 && placed < count; i++) {
      const angle = rng() * Math.PI * 2;
      const radial = Math.sqrt(rng());
      const x = center.x + Math.cos(angle) * radial * spreadX;
      const z = center.z + Math.sin(angle) * radial * spreadZ;
      if (biomeAt(x, z) !== biome || Math.hypot(x - world.spawn.x, z - world.spawn.z) < 1.95) continue;
      if (habitat === 'reef' && Math.abs(x - pathCenterXAt(z)) < 0.52) continue;
      if (homes.some((home) => Math.hypot(x - home.x, z - home.z) < BEIER.homeSpacing)) continue;
      const y = maxSupportHeightAround(x, z, BEIER.radius, world) + 0.018;
      if (y - supportHeightAt(x, z, world) > 0.16 || !petVolumeIsClear(x, y, z, BEIER.radius, BEIER.height, obstacles)) continue;
      homes.push({
        habitat, x, y, z,
        height: 0.49 + rng() * 0.10,
        heading: Math.atan2(world.spawn.x - x, world.spawn.z - z) + (rng() - 0.5) * 0.94,
        phase: rng() * Math.PI * 2,
      });
      placed++;
    }
    if (placed < count) throw new Error(`Beier habitat ${habitat} has only ${placed}/${count} clear sites`);
  }
  return homes;
}

export class BeierMotion {
  readonly home: BeierHome;
  readonly position: Vec3;
  heading: number;
  pitch = 0;
  roll = 0;
  tuck = 0;
  retreating = false;
  private phase: number;
  private vx = 0;
  private vz = 0;

  constructor(home: BeierHome) {
    this.home = home;
    this.position = { x: home.x, y: home.y, z: home.z };
    this.heading = home.heading;
    this.phase = home.phase;
  }

  update(
    hero: Vec3, dt: number, world: OceanStarWorld, obstacles: readonly CameraObstacleVolume[],
    neighbors: readonly BeierMotion[], companion: Vec3,
  ): void {
    if (dt <= 0) return;
    const pet = this.position;
    const awayX = pet.x - hero.x;
    const awayZ = pet.z - hero.z;
    const heroDistance = Math.hypot(awayX, awayZ, Math.max(0, Math.abs(pet.y - hero.y) - 0.55));
    this.retreating = heroDistance < (this.retreating ? BEIER.relax : BEIER.approach);
    this.tuck += ((this.retreating ? 1 : 0) - this.tuck) * damp(this.retreating ? 8 : 3.2, dt);

    this.phase += dt * 0.59;
    let aimX = this.home.x + Math.cos(this.phase) * 0.43 - pet.x;
    let aimZ = this.home.z + Math.sin(this.phase * 0.83) * 0.33 - pet.z;
    let speed: number = BEIER.roamSpeed;
    if (this.retreating) {
      const away = heroDistance > 0.01 ? Math.atan2(awayX, awayZ) : this.home.heading + Math.PI;
      aimX = Math.sin(away);
      aimZ = Math.cos(away);
      speed = BEIER.retreatSpeed;
    }
    const gain = Math.min(1.8, speed / Math.max(0.001, Math.hypot(aimX, aimZ)));
    this.vx += (aimX * gain - this.vx) * damp(5.5, dt);
    this.vz += (aimZ * gain - this.vz) * damp(5.5, dt);
    const travel = Math.hypot(this.vx, this.vz) * dt;
    const angle = Math.atan2(this.vx, this.vz);
    let facing = this.home.heading + Math.sin(this.phase) * 0.36;
    for (const turn of STEER_TURNS) {
      const x = pet.x + Math.sin(angle + turn) * travel;
      const z = pet.z + Math.cos(angle + turn) * travel;
      if (Math.hypot(this.home.x - x, this.home.z - z) > BEIER.roamRadius) continue;
      if (neighbors.some((other) => other !== this && Math.hypot(x - other.position.x, z - other.position.z) < BEIER.radius * 2)) continue;
      if (Math.abs(companion.y - pet.y) < BEIER.height && Math.hypot(x - companion.x, z - companion.z) < BEIER.radius + COMPANION.radius) continue;
      const y = maxSupportHeightAround(x, z, BEIER.radius, world) + 0.018;
      if (Math.abs(y - pet.y) > travel * 0.72 + 0.001 || !petVolumeIsClear(x, y, z, BEIER.radius, BEIER.height, obstacles)) continue;
      pet.x = x;
      pet.y = y;
      pet.z = z;
      if (this.retreating) facing = angle + turn;
      break;
    }
    this.heading += clamp(angleDelta(this.heading, facing) * damp(4.2, dt), -2.7 * dt, 2.7 * dt);
    this.pitch = Math.sin(this.phase * 2.6) * (0.045 - this.tuck * 0.03) - this.tuck * 0.07;
    this.roll = Math.cos(this.phase * 2.0) * (0.06 - this.tuck * 0.044);
  }
}
