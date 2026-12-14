import {
  biomeAt, cameraVolumeSignedDist, maxSupportHeightAround, OCEAN_STAR, pathCenterXAt, supportHeightAt,
  type CameraObstacleVolume,
  type OceanStarWorld, type Vec3,
} from './ocean-star.ts';
import { angleDelta, clamp, damp, mulberry32 } from './rng.ts';
import type { WildEncounter } from './inventory.ts';

export interface WildPetMotion {
  readonly home: { readonly height: number };
  readonly radius: number;
  readonly position: Vec3;
  readonly heading: number;
  readonly pitch: number;
  readonly roll: number;
  readonly tuck: number;
  readonly tailBend?: number;
  update(hero: Vec3, dt: number, world: OceanStarWorld, obstacles: readonly CameraObstacleVolume[],
    neighbors: readonly WildPetMotion[], companion?: Vec3): void;
}

export interface WildPet extends WildEncounter {
  readonly motion: WildPetMotion;
}

export const COMPANION = {
  height: 0.78,
  radius: 0.49, // Horizontal envelope with the model's animated pitch.
  heroClearance: 0.35,
  slotDistance: 1.48,
  maxDistance: 2.65,
  speedRatio: 1.35,
} as const;

const COMPANION_MIN_DISTANCE = OCEAN_STAR.playerRadius + COMPANION.radius + COMPANION.heroClearance;
const COMPANION_CEILING = OCEAN_STAR.waterSurfaceY - COMPANION.height - 0.04;
const HOVER_HEIGHT = 0.22;
const SLOT_BEARING = -0.60;
const SLOT_TURNS = [0, ...Array.from({ length: 11 }, (_, i) => (i + 1) * Math.PI / 12)
  .flatMap((turn) => [turn, -turn]), Math.PI];
const STEER_TURNS = [0, 0.36, -0.36, 0.76, -0.76, 1.18, -1.18, 1.57, -1.57, 2.05, -2.05];

export interface CompanionArrival {
  offset: Vec3;
  heading: number;
  pitch: number;
}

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
  private readonly heroVelocity: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly velocity: Vec3 = { x: 0, y: 0, z: 0 };
  private bearing = 0;
  private yawSpeed = 0;
  private recentHeroSpeed = 0;
  private phase = 0;
  private wasGrounded = true;
  private takeoffAge = Infinity;

  constructor(world: OceanStarWorld, obstacles: readonly CameraObstacleVolume[]) {
    this.world = world;
    this.obstacles = obstacles;
    this.reset(world.spawn, world.spawn.heading);
  }

  reset(hero: Vec3, heading: number, arrival?: CompanionArrival): void {
    this.bearing = arrival ? Math.atan2(arrival.offset.x, arrival.offset.z) : heading + SLOT_BEARING;
    const slot = (arrival && this.arrivalSlot(hero, arrival.offset)) ?? this.findSlot(hero, this.bearing)
      ?? this.findSlot(hero, this.bearing, COMPANION.maxDistance, 1.65);
    if (slot) {
      this.bearing = slot.bearing;
      this.position.x = slot.x;
      this.position.y = slot.y;
      this.position.z = slot.z;
    }
    Object.assign(this.lastHero, hero);
    Object.assign(this.heroVelocity, { x: 0, y: 0, z: 0 });
    Object.assign(this.velocity, { x: 0, y: 0, z: 0 });
    this.heading = arrival?.heading ?? Math.atan2(hero.x - this.position.x, hero.z - this.position.z);
    this.pitch = arrival?.pitch ?? 0;
    this.yawSpeed = 0;
    this.recentHeroSpeed = 0;
    this.phase = 0;
    this.wasGrounded = true;
    this.takeoffAge = Infinity;
  }

  private arrivalSlot(hero: Vec3, offset: Vec3) {
    const distance = Math.hypot(offset.x, offset.z);
    if (distance < COMPANION_MIN_DISTANCE || distance > COMPANION.maxDistance) return;
    const x = hero.x + offset.x;
    const z = hero.z + offset.z;
    const y = Math.max(hero.y + offset.y, this.floor(x, z));
    if (y <= COMPANION_CEILING && this.clear(x, y, z)) return { x, y, z, bearing: this.bearing };
  }

  private floor(x: number, z: number): number {
    return maxSupportHeightAround(x, z, COMPANION.radius, this.world) + 0.045;
  }

  private clear(x: number, y: number, z: number): boolean {
    return petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, this.obstacles) && y >= this.floor(x, z);
  }

  private overLowObstacles(x: number, y: number, z: number, limit: number): number {
    for (const volume of this.obstacles) {
      const top = volume.maxY + 0.045;
      if (top <= y || top > limit || volume.minY >= y + COMPANION.height) continue;
      const reach = volume.radius + COMPANION.radius;
      if (Math.abs(volume.x - x) >= reach || Math.abs(volume.z - z) >= reach) continue;
      if (cameraVolumeSignedDist(x, (volume.minY + volume.maxY) * 0.5, z, volume) < COMPANION.radius) y = top;
    }
    return y;
  }

  private findSlot(hero: Vec3, preferred: number, distance: number = COMPANION.slotDistance, maxRise = 1.05) {
    let best: (Vec3 & { bearing: number }) | undefined;
    let bestScore = Infinity;
    for (const turn of SLOT_TURNS) {
      if (Math.abs(turn) >= bestScore) break;
      const bearing = preferred + turn;
      const score = Math.abs(turn) + 0.56 * Math.abs(angleDelta(this.bearing, bearing));
      if (score >= bestScore) continue;
      const x = hero.x + Math.sin(bearing) * distance;
      const z = hero.z + Math.cos(bearing) * distance;
      const floor = this.floor(x, z);
      const y = Math.min(COMPANION_CEILING, this.overLowObstacles(x, Math.max(hero.y, floor) + HOVER_HEIGHT, z, hero.y + 0.72));
      if (y < floor || y - hero.y > maxRise || !petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, this.obstacles)) continue;
      best = { x, y, z, bearing };
      bestScore = score;
    }
    return best;
  }

  update(hero: Vec3, heroHeading: number, dt: number, grounded = true): Vec3 | undefined {
    if (dt <= 0) return;
    const vx = (hero.x - this.lastHero.x) / dt;
    const vy = (hero.y - this.lastHero.y) / dt;
    const vz = (hero.z - this.lastHero.z) / dt;
    const lead = this.heroVelocity;
    const velocityBlend = damp(18, dt);
    lead.x += (vx - lead.x) * velocityBlend;
    lead.y += (vy - lead.y) * velocityBlend;
    lead.z += (vz - lead.z) * velocityBlend;
    // Retain a little of the last pace on braking for a smooth stop. The idle allowance also covers the hover.
    this.recentHeroSpeed = Math.max(Math.hypot(vx, vy, vz), this.recentHeroSpeed * (1 - damp(4, dt)));
    const budget = Math.min(0.5, Math.max(0.46, this.recentHeroSpeed * COMPANION.speedRatio) * dt);
    const pet = this.position;
    const velocity = this.velocity;

    const slot = this.findSlot(hero, heroHeading + SLOT_BEARING);
    if (slot) this.bearing += clamp(angleDelta(this.bearing, slot.bearing) * damp(6, dt), -2.8 * dt, 2.8 * dt);
    const aimX = hero.x + Math.sin(this.bearing) * COMPANION.slotDistance + lead.x * 0.055 - pet.x;
    const aimZ = hero.z + Math.cos(this.bearing) * COMPANION.slotDistance + lead.z * 0.055 - pet.z;
    velocity.x += (0.78 * vx + 5.0 * aimX - velocity.x) * damp(15, dt);
    velocity.z += (0.78 * vz + 5.0 * aimZ - velocity.z) * damp(15, dt);

    const gap = Math.hypot(pet.x - hero.x, pet.z - hero.z);
    const away = gap > 1e-5 ? Math.atan2(pet.x - hero.x, pet.z - hero.z) : heroHeading + SLOT_BEARING;
    const awayX = Math.sin(away);
    const awayZ = Math.cos(away);
    const closingSpeed = (vx - velocity.x) * awayX + (vz - velocity.z) * awayZ;
    // Reserve room to turn aside before the moving hero reaches the companion.
    const repel = Math.max(0, closingSpeed + (COMPANION_MIN_DISTANCE + 0.12 - gap) * 7);
    velocity.x += awayX * repel;
    velocity.z += awayZ * repel;
    const speed = Math.hypot(velocity.x, velocity.z);
    const direction = speed > 0.01 ? Math.atan2(velocity.x, velocity.z) : this.heading;

    if (!grounded && this.wasGrounded) this.takeoffAge = 0;
    this.wasGrounded = grounded;
    this.takeoffAge += dt;
    const airPhase = clamp((this.takeoffAge - 0.07) / 0.68, 0, 1);
    const lift = 0.22 * Math.sin(Math.PI * airPhase) ** 2;
    const pace = clamp(Math.hypot(lead.x, lead.z) / 3, 0, 1);
    this.phase += dt * (2.7 + pace * 2.0);
    const hover = HOVER_HEIGHT + (0.027 + 0.012 * pace) * Math.sin(this.phase);
    const lookahead = Math.min(0.56, speed * 0.20);
    const aheadX = pet.x + Math.sin(direction) * lookahead;
    const aheadZ = pet.z + Math.cos(direction) * lookahead;
    const aheadFloor = this.floor(aheadX, aheadZ);
    const floor = this.floor(pet.x, pet.z);
    const hoverY = Math.max(hero.y, floor, Math.min(aheadFloor, hero.y + 0.72)) + hover;
    const targetY = Math.min(COMPANION_CEILING, this.overLowObstacles(aheadX, hoverY, aheadZ, hero.y + 0.72) + lift);
    const targetVy = (targetY - pet.y) * (grounded ? 8 : 5.5) + lead.y * 0.64;
    velocity.y += (targetVy - velocity.y) * damp(15, dt);

    const clearanceStep = Math.min(budget, Math.max(0, COMPANION_MIN_DISTANCE + 0.012 - gap));
    const verticalBudget = Math.sqrt(Math.max(0, budget ** 2 - clearanceStep ** 2));
    const rise = clamp(velocity.y * dt, -verticalBudget, verticalBudget);
    const proposedY = Math.min(COMPANION_CEILING, pet.y + rise);
    const nextY = proposedY >= floor && petVolumeIsClear(pet.x, proposedY, pet.z, COMPANION.radius, COMPANION.height, this.obstacles)
      ? proposedY : pet.y;
    const horizontalBudget = Math.sqrt(Math.max(0, budget ** 2 - (nextY - pet.y) ** 2));
    const travel = Math.min(horizontalBudget, Math.max(speed * dt, clearanceStep));
    const side = angleDelta(direction, Math.atan2(aimX, aimZ)) < 0 ? -1 : 1;
    const step = this.steer(hero, nextY, travel, direction, side)
      ?? this.steer(hero, nextY, travel * 0.5, direction, side)
      ?? (clearanceStep > 0 ? this.steer(hero, nextY, horizontalBudget, away, side) : undefined);
    const stepX = step?.x ?? 0;
    const stepZ = step?.z ?? 0;
    const advance = step ? 1 : this.heroAdvance(hero, 0, 0);
    const constrained = advance < 1 ? {
      x: this.lastHero.x + (hero.x - this.lastHero.x) * advance,
      y: hero.y,
      z: this.lastHero.z + (hero.z - this.lastHero.z) * advance,
    } : undefined;
    Object.assign(this.lastHero, constrained ?? hero);

    velocity.x = stepX / dt;
    velocity.y = (nextY - pet.y) / dt;
    velocity.z = stepZ / dt;
    pet.x += stepX;
    pet.z += stepZ;
    pet.y = nextY;

    const moving = clamp(Math.hypot(velocity.x, velocity.z) / 1.25, 0, 1);
    const idleHeading = Math.atan2(this.lastHero.x - pet.x, this.lastHero.z - pet.z);
    const travelHeading = Math.atan2(stepX, stepZ);
    const desiredHeading = idleHeading + angleDelta(idleHeading, travelHeading) * moving;
    const turnSpeed = clamp(angleDelta(this.heading, desiredHeading) * 7, -4.8, 4.8);
    this.yawSpeed += (turnSpeed - this.yawSpeed) * damp(16, dt);
    this.heading += this.yawSpeed * dt;
    const pitch = clamp(0.035 * pace - 0.12 * velocity.y, -0.25, 0.23);
    this.pitch += (pitch - this.pitch) * damp(10, dt);
    return constrained;
  }

  private steer(hero: Vec3, y: number, travel: number, direction: number, side: number) {
    if (travel < 1e-5) return;
    const pet = this.position;
    for (const turn of STEER_TURNS) {
      const angle = direction + turn * side;
      const dx = Math.sin(angle) * travel;
      const dz = Math.cos(angle) * travel;
      const x = pet.x + dx;
      const z = pet.z + dz;
      if (this.heroAdvance(hero, dx, dz) < 1) continue;
      if (!this.clear(x, y, z)) continue;
      if (travel > 0.10 && !this.clear(pet.x + dx * 0.5, (pet.y + y) * 0.5, pet.z + dz * 0.5)) continue;
      return { x: dx, z: dz };
    }
  }

  private heroAdvance(hero: Vec3, stepX: number, stepZ: number): number {
    // Sweep the two horizontal envelopes in relative space so a turn cannot cut through either body.
    const x = this.lastHero.x - this.position.x;
    const z = this.lastHero.z - this.position.z;
    const dx = hero.x - this.lastHero.x - stepX;
    const dz = hero.z - this.lastHero.z - stepZ;
    const approach = x * dx + z * dz;
    if (approach >= 0) return 1;
    const lengthSq = dx * dx + dz * dz;
    const separationSq = x * x + z * z - (COMPANION_MIN_DISTANCE + 1e-6) ** 2;
    const discriminant = approach * approach - lengthSq * separationSq;
    if (discriminant <= 0) return 1;
    return clamp((-approach - Math.sqrt(discriminant)) / lengthSq, 0, 1);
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

export class BeierMotion implements WildPetMotion {
  readonly home: BeierHome;
  readonly radius = BEIER.radius;
  readonly position: Vec3;
  heading: number;
  pitch = 0;
  roll = 0;
  tuck = 0;
  retreating = false;
  private hasApproached = false;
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
    neighbors: readonly WildPetMotion[], companion?: Vec3,
  ): void {
    if (dt <= 0) return;
    const pet = this.position;
    const awayX = pet.x - hero.x;
    const awayZ = pet.z - hero.z;
    const heroDistance = Math.hypot(awayX, awayZ, Math.max(0, Math.abs(pet.y - hero.y) - 0.55));
    // Keep the seeded pose until a player approaches, independent of boot time or frame rate.
    if (!this.hasApproached && heroDistance >= BEIER.approach) return;
    this.hasApproached = true;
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
      if (companion && Math.abs(companion.y - pet.y) < BEIER.height &&
        Math.hypot(x - companion.x, z - companion.z) < BEIER.radius + COMPANION.radius) continue;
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
