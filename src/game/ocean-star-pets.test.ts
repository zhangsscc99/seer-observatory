import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEIER, BeierMotion, buildBeierHomes, COMPANION, CompanionMotion, petVolumeIsClear } from './ocean-star-pets.ts';
import { biomeAt, buildCameraObstacles, buildOceanStarWorld, maxSupportHeightAround, OCEAN_STAR } from './ocean-star.ts';
import { angleDelta } from './rng.ts';

const world = buildOceanStarWorld();
const dt = 1 / 60;

test('the companion keeps a gap when starting, sprinting, doubling back and ascending', () => {
  const flatWorld = { ...world, terrainHeight: () => 0, colliders: [], steps: [] };
  const follow = new CompanionMotion(flatWorld, []);
  const hero = { ...flatWorld.spawn };
  let lowIdleY = Infinity;
  let highIdleY = -Infinity;
  for (let frame = 0; frame < 430; frame++) {
    let heading = Math.PI;
    let speed = 0;
    if (frame >= 100 && frame < 145) speed = OCEAN_STAR.walkSpeed;
    if (frame >= 145 && frame < 205) speed = OCEAN_STAR.runSpeed;
    if (frame >= 205 && frame < 250) {
      heading = Math.PI / 2;
      speed = OCEAN_STAR.runSpeed;
    }
    if (frame >= 250 && frame < 305) {
      heading = Math.PI * 1.5;
      speed = OCEAN_STAR.walkSpeed;
    }
    hero.x += Math.sin(heading) * speed * dt;
    hero.z += Math.cos(heading) * speed * dt;
    if (frame >= 330) hero.y += OCEAN_STAR.swimAscendSpeed * dt;

    const previous = { ...follow.position };
    const yaw = follow.heading;
    follow.update(hero, heading, dt);
    const { x, y, z } = follow.position;
    const gap = Math.hypot(x - hero.x, z - hero.z);
    const clearance = gap - OCEAN_STAR.playerRadius - COMPANION.radius;
    assert.ok(clearance >= COMPANION.heroClearance - 1e-8, `frame ${frame}: ${clearance}m gap`);
    assert.ok(gap <= COMPANION.maxDistance, `frame ${frame}: ${gap}m follow distance`);
    assert.ok(Math.hypot(x - previous.x, z - previous.z) <= COMPANION.maxSpeed * dt + 1e-8);
    assert.ok(Math.abs(y - previous.y) <= 3.6 * dt + 1e-8);
    assert.ok(Math.abs(angleDelta(yaw, follow.heading)) <= 5.6 * dt + 1e-8);

    if (frame < 100) {
      lowIdleY = Math.min(lowIdleY, y);
      highIdleY = Math.max(highIdleY, y);
      assert.ok(Math.hypot(x - flatWorld.spawn.x, z - flatWorld.spawn.z) < 1.41);
    }
  }
  assert.ok(highIdleY - lowIdleY > 0.04 && highIdleY - lowIdleY < 0.14);
  assert.ok(Math.abs(follow.position.y - hero.y) < 0.32);
});

test('the companion stays clear of the seabed, steps and reef obstacles along the spawn route', () => {
  const obstacles = buildCameraObstacles(world);
  const follow = new CompanionMotion(world, obstacles);
  const hero = { ...world.spawn };
  for (let frame = 0; frame < 200; frame++) {
    hero.z -= 1.8 * dt;
    const heading = frame < 100 ? Math.PI : Math.PI * 0.7;
    follow.update(hero, heading, dt);
    const { x, y, z } = follow.position;
    assert.ok(petVolumeIsClear(x, y, z, COMPANION.radius, COMPANION.height, obstacles));
    assert.ok(y >= maxSupportHeightAround(x, z, COMPANION.radius, world));
    const distance = Math.hypot(x - hero.x, z - hero.z);
    assert.ok(distance <= COMPANION.maxDistance && distance >= OCEAN_STAR.playerRadius + COMPANION.radius + COMPANION.heroClearance - 1e-8);
  }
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
  const flatWorld = { ...world, terrainHeight: () => 0, colliders: [], steps: [] };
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
