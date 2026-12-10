import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPANION, CompanionMotion, petVolumeIsClear } from './ocean-star-pets.ts';
import { buildCameraObstacles, buildOceanStarWorld, maxSupportHeightAround, OCEAN_STAR } from './ocean-star.ts';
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
