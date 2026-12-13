import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEIER, BeierMotion, buildBeierHomes, COMPANION, CompanionMotion, petVolumeIsClear } from './ocean-star-pets.ts';
import {
  biomeAt, buildCameraObstacles, buildOceanStarWorld, maxSupportHeightAround, OCEAN_STAR, OceanStarWalker,
  sandstoneTerraceCenterU, supportHeightAt, terraceLocalToWorld, type CameraObstacleVolume,
} from './ocean-star.ts';
import { angleDelta } from './rng.ts';
import { buildDeepWaterWorld } from './space.ts';

const world = buildOceanStarWorld();
const flatWorld = {
  ...world, terrainHeight: () => 0, colliders: [], steps: [],
  spawn: { x: 0, y: 0, z: 0, heading: Math.PI },
};
const dt = 1 / 60;

test('A61 companion bounds 3D follow distance and speed over ten continuous seconds', () => {
  const hero = new OceanStarWalker(flatWorld.spawn);
  const follow = new CompanionMotion(flatWorld, []);
  const distances: number[] = [];
  let peakHeroSpeed = 0;
  let maxStep = 0;
  let overlapFrames = 0;
  for (let frame = 0; frame < 600; frame++) {
    const prevHero = { x: hero.x, y: hero.y, z: hero.z };
    const prevPet = { ...follow.position };
    const yaw = follow.heading;
    const turning = frame >= 205 && frame < 245;
    const doublingBack = frame >= 245 && frame < 283;
    const moving = frame >= 24 && frame < 500;
    const moveY = doublingBack ? -0.88 : turning ? 0.20 : frame < 283 ? 0.9 : frame < 390 ? 0.7 : 0.27;
    hero.update(dt, {
      moveX: turning ? 0.98 : 0, moveY: moving ? moveY : 0, camYaw: 0,
      run: frame >= 118 && frame < 224,
      ascend: (frame >= 305 && frame < 328) || (frame >= 393 && frame < 448),
      descend: (frame >= 341 && frame < 369) || (frame >= 453 && frame < 520),
    }, flatWorld);
    follow.update(hero, hero.heading, dt, hero.grounded);
    const { x, y, z } = follow.position;
    const gap = Math.hypot(x - hero.x, z - hero.z);
    distances.push(Math.hypot(gap, y - hero.y));
    if (gap - OCEAN_STAR.playerRadius - COMPANION.radius < 0.35) overlapFrames++;
    peakHeroSpeed = Math.max(peakHeroSpeed, Math.hypot(hero.x - prevHero.x, hero.y - prevHero.y, hero.z - prevHero.z) / dt);
    maxStep = Math.max(maxStep, Math.hypot(x - prevPet.x, y - prevPet.y, z - prevPet.z));
    assert.ok(Math.abs(angleDelta(yaw, follow.heading)) <= 4.8 * dt + 1e-8, `frame ${frame}: yaw stepped too far`);
  }
  const mean = distances.reduce((sum, distance) => sum + distance, 0) / distances.length;
  const deviation = Math.sqrt(distances.reduce((sum, distance) => sum + (distance - mean) ** 2, 0) / distances.length);
  const peakPetSpeed = maxStep / dt;
  assert.ok(deviation <= 0.25, `ten-second distance deviation: ${deviation}m`);
  assert.ok(peakPetSpeed <= peakHeroSpeed * 1.35 + 1e-8, `speed peaks: pet ${peakPetSpeed}m/s, hero ${peakHeroSpeed}m/s`);
  assert.ok(maxStep <= 0.5, `largest single-frame step: ${maxStep}m`);
  assert.equal(overlapFrames, 0, 'frames with less than 0.35m clearance between the models');
});

test('short takeoff gives the companion its own delayed apex, followed by a steady idle hover', () => {
  const hero = new OceanStarWalker(flatWorld.spawn);
  const follow = new CompanionMotion(flatWorld, []);
  let heroPeak = { frame: 0, y: hero.y };
  let petPeak = { frame: 0, y: follow.position.y };
  const idleHeights: number[] = [];
  for (let frame = 0; frame < 280; frame++) {
    const before = { ...follow.position };
    hero.update(dt, {
      moveX: 0, moveY: frame < 72 ? 0.65 : 0, run: false, camYaw: 0, baseWalkSpeed: 2.15,
      ascend: frame >= 10 && frame < 34, descend: frame >= 45 && frame < 73,
    }, flatWorld);
    follow.update(hero, hero.heading, dt, hero.grounded);
    const { x, y, z } = follow.position;
    if (hero.y > heroPeak.y) heroPeak = { frame, y: hero.y };
    if (y > petPeak.y) petPeak = { frame, y };
    if (frame === 72) assert.ok(Math.hypot(x - before.x, z - before.z) > 0.01, 'coasts on releasing movement');
    if (frame > 140) {
      assert.ok(Math.hypot(x - before.x, z - before.z) < 0.002, 'settles horizontally');
      idleHeights.push(y);
    }
  }
  assert.ok(hero.grounded && heroPeak.y > 0.55);
  assert.ok(petPeak.frame > heroPeak.frame && petPeak.y - heroPeak.y > 0.32);
  const bob = Math.max(...idleHeights) - Math.min(...idleHeights);
  assert.ok(bob > 0.04 && bob < 0.08, `idle bob: ${bob}m`);
});

test('the companion keeps clearance along the sandstone stairs and the coral wall', () => {
  const obstacles = buildCameraObstacles(world);
  const stairPoint = (s: number) => terraceLocalToWorld(sandstoneTerraceCenterU(s), s);
  const stairTarget = stairPoint(9);
  const stairYaw = (hero: {x: number; z: number}) => Math.atan2(hero.x - stairTarget.x, hero.z - stairTarget.z);
  for (const route of [
    { start: stairPoint(-0.38), yaw: stairYaw, climb: 2.0 },
    { start: { x: 3.6, z: 7.4 }, yaw: () => -0.55, climb: 0 },
  ]) {
    const { x, z } = route.start;
    const start = { x, z, y: supportHeightAt(x, z, world), heading: Math.PI - route.yaw(route.start) };
    const hero = new OceanStarWalker(start);
    const follow = new CompanionMotion(world, obstacles);
    follow.reset(start, start.heading);
    for (let frame = 0; frame < 250; frame++) {
      hero.update(dt, { moveX: 0, moveY: 0.97, camYaw: route.yaw(hero), run: false, baseWalkSpeed: 2.15 }, world);
      follow.update(hero, hero.heading, dt, hero.grounded);
      const pet = follow.position;
      assert.ok(petVolumeIsClear(pet.x, pet.y, pet.z, COMPANION.radius, COMPANION.height, obstacles));
      assert.ok(pet.y >= maxSupportHeightAround(pet.x, pet.z, COMPANION.radius, world));
      const gap = Math.hypot(pet.x - hero.x, pet.z - hero.z);
      assert.ok(gap <= COMPANION.maxDistance && gap - OCEAN_STAR.playerRadius - COMPANION.radius >= 0.35);
    }
    if (route.climb) assert.ok(hero.y - start.y >= route.climb && follow.position.y - start.y >= route.climb);
  }
});

test('A118 scene travel carries the companion offset to the deep seabed and resumes steering', () => {
  const shallow = new CompanionMotion(world, buildCameraObstacles(world));
  const deepWorld = buildDeepWaterWorld(world);
  const obstacles = buildCameraObstacles(deepWorld);
  const deep = new CompanionMotion(deepWorld, obstacles);
  const offset = {
    x: shallow.position.x - world.spawn.x,
    y: shallow.position.y - world.spawn.y,
    z: shallow.position.z - world.spawn.z,
  };
  const hero = { ...deepWorld.spawn };
  deep.reset(hero, hero.heading, { offset, heading: shallow.heading, pitch: shallow.pitch });
  assert.equal(deep.heading, shallow.heading);
  assert.ok(Math.hypot(deep.position.x - hero.x - offset.x, deep.position.z - hero.z - offset.z) < 1e-6);

  const distances: number[] = [];
  const start = { ...deep.position };
  for (let frame = 0; frame < 600; frame++) {
    const previous = { ...deep.position };
    const previousYaw = deep.heading;
    if (frame < 410) {
      hero.z -= 1.8 * dt;
      hero.y = supportHeightAt(hero.x, hero.z, deepWorld);
    }
    deep.update(hero, hero.heading, dt);
    const { x, y, z } = deep.position;
    distances.push(Math.hypot(x - hero.x, y - hero.y, z - hero.z));
    assert.ok(petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, obstacles));
    assert.ok(y >= maxSupportHeightAround(x, z, COMPANION.radius, deepWorld));
    assert.ok(Math.hypot(x - previous.x, y - previous.y, z - previous.z) < 0.5);
    assert.ok(Math.abs(angleDelta(previousYaw, deep.heading)) <= 4.8 * dt + 1e-8);
  }
  assert.ok(start.z - deep.position.z > 10);
  const mean = distances.reduce((sum, x) => sum + x, 0) / distances.length;
  const deviation = Math.sqrt(distances.reduce((sum, x) => sum + (x - mean) ** 2, 0) / distances.length);
  assert.ok(deviation <= 0.25, `deep follow deviation: ${deviation}m`);

  shallow.reset(world.spawn, world.spawn.heading, {
    offset: { x: deep.position.x - hero.x, y: deep.position.y - hero.y, z: deep.position.z - hero.z },
    heading: deep.heading, pitch: deep.pitch,
  });
  assert.ok(Math.hypot(shallow.position.x - deep.position.x - world.spawn.x + hero.x,
    shallow.position.y - deep.position.y - world.spawn.y + hero.y,
    shallow.position.z - deep.position.z - world.spawn.z + hero.z) < 1.5);
});

test('a boxed-in companion reserves clearance without jumping away from the player', () => {
  const wall = (x: number, z: number, halfX: number, halfZ: number): CameraObstacleVolume => ({
    kind: 'box', id: 'corridor-wall', isCollider: true, x, z, halfX, halfZ,
    radius: Math.hypot(halfX, halfZ), rotY: 0, minY: -1, maxY: 3,
  });
  const obstacles = [wall(-1.32, -1, 0.68, 4), wall(1.32, -1, 0.68, 4), wall(0, -2.45, 0.64, 0.18)];
  const hero = { ...flatWorld.spawn };
  const follow = new CompanionMotion(flatWorld, obstacles);
  let constrainedFrames = 0;
  for (let i = 0; i < 100; i++) {
    const previous = { ...follow.position };
    hero.z -= 2.15 * dt;
    const allowed = follow.update(hero, hero.heading, dt);
    if (allowed) {
      Object.assign(hero, allowed);
      constrainedFrames++;
    }
    const { x, y, z } = follow.position;
    assert.ok(Math.hypot(x - hero.x, z - hero.z) - OCEAN_STAR.playerRadius - COMPANION.radius >= 0.35);
    assert.ok(Math.hypot(x - previous.x, y - previous.y, z - previous.z) <= 0.5);
    assert.ok(petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, obstacles));
  }
  assert.ok(constrainedFrames > 0 && hero.z < -0.4);
});

test('Beier populate three unequal habitat clusters on clear seabed', () => {
  const obstacles = buildCameraObstacles(world);
  const homes = buildBeierHomes(world, obstacles);
  const habitats = { reef: { biome: 'core', count: 0 }, 'coral-forest': { biome: 'north', count: 0 }, 'sand-flat': { biome: 'south', count: 0 } };
  assert.deepEqual(homes, buildBeierHomes(world, obstacles));
  assert.ok(homes.length >= 10);
  for (const [index, home] of homes.entries()) {
    const habitat = habitats[home.habitat];
    habitat.count++;
    assert.equal(biomeAt(home.x, home.z), habitat.biome);
    const center = world.biomes[biomeAt(home.x, home.z)].waypoint;
    assert.ok(Math.hypot(home.x - center.x, home.z - center.z) < 3.6);
    assert.ok(petVolumeIsClear(home.x, home.y, home.z, BEIER.radius, BEIER.height, obstacles));
    assert.ok(homes.slice(index + 1).every((other) => Math.hypot(home.x - other.x, home.z - other.z) >= BEIER.homeSpacing));
  }
  assert.deepEqual(Object.values(habitats).map(({ count }) => count), [5, 3, 4]);
});

test('nearby players trigger a slow Beier retreat and the shell relaxes once they leave', () => {
  const pet = new BeierMotion({ x: 0, y: 0.018, z: 0, phase: 1, heading: 0, height: 0.54, habitat: 'reef' });
  const hero = { x: 0, y: 2.7, z: -1.15 };
  const companion = { x: 20, y: 0, z: 20 };
  pet.update(hero, dt, flatWorld, [], [pet], companion);
  assert.equal(pet.retreating, false);
  hero.y = 0;
  for (let i = 0; i < 55; i++) {
    const previous = { ...pet.position };
    pet.update(hero, dt, flatWorld, [], [pet], companion);
    assert.equal(pet.retreating, true);
    assert.ok(Math.hypot(previous.x - pet.position.x, previous.z - pet.position.z) <= BEIER.retreatSpeed * dt + 1e-8);
  }
  assert.ok(pet.position.z > 0.3 && pet.tuck > 0.9);
  hero.z = -4;
  for (let i = 0; i < 120; i++) pet.update(hero, dt, flatWorld, [], [pet], companion);
  assert.equal(pet.retreating, false);
  assert.ok(pet.tuck < 0.01);
  assert.ok(Math.hypot(pet.position.x, pet.position.z) < BEIER.roamRadius);
});
