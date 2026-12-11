import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OCEAN_STAR, OceanStarWalker, isSlopeWalkable, overlapsCollider, resolveCollisions,
  supportHeightAt, worldTerrainSlopeAt,
} from './ocean-star.ts';
import { OCEAN_STAR_SCENES } from './ocean-star-scenes.ts';
import {
  buildDeepSupplySites, DEEP_SUPPLY, DEEP_WATER, DEEP_WATER_LANDMARKS, deepTerrainHeightAt, deepTerrainMaterialWeightsAt,
} from './space.ts';

const world = OCEAN_STAR_SCENES.deep.buildWorld();
const dt = 1 / 60;
const input = { moveX: 0, moveY: 0, camYaw: 0, run: false };

test('A86 both scenes expose their full display names under the existing IDs', () => {
  assert.equal(OCEAN_STAR_SCENES['ocean-star'].title, '海洋星浅水区');
  assert.equal(OCEAN_STAR_SCENES.deep.title, '海洋星深水区');
});

test('A84 deep supply sites have fixed poses on clear, walkable ground away from spawn', () => {
  const sites = buildDeepSupplySites();
  assert.equal(sites.length, 3);
  assert.deepEqual(sites, buildDeepSupplySites());
  for (const { x, y, z } of sites) {
    assert.equal(y, supportHeightAt(x, z, world));
    assert.ok(isSlopeWalkable(worldTerrainSlopeAt(x, z, world)));
    assert.equal(overlapsCollider(x, z, y, OCEAN_STAR.playerRadius, world), false);
    assert.ok(Math.hypot(x - world.spawn.x, z - world.spawn.z) > DEEP_SUPPLY.radius);
  }
});

function walk(x: number, z: number, dx: number, dz: number, seconds: number) {
  const walker = new OceanStarWalker({ x, z, y: supportHeightAt(x, z, world), heading: Math.PI });
  const speed = OCEAN_STAR.walkSpeed / Math.hypot(dx, dz);
  let longestStall = 0;
  let stall = 0;
  let peakY = walker.y;
  let contacts = 0;
  for (let i = 0; i < seconds / dt; i++) {
    const { x: oldX, y, z: oldZ } = walker;
    if (resolveCollisions(oldX + dx * speed * dt, oldZ + dz * speed * dt, y, OCEAN_STAR.playerRadius, world).collided) contacts++;
    walker.update(dt, { ...input, moveX: dx, moveY: -dz }, world);
    assert.ok(!overlapsCollider(walker.x, walker.z, walker.y, OCEAN_STAR.playerRadius - 0.002, world),
      'capsule penetrated a rock');
    assert.ok(walker.grounded, 'the walking routes stay grounded');
    assert.ok(Math.abs(walker.y - y) <= OCEAN_STAR.maxStepHeight);
    peakY = Math.max(peakY, walker.y);
    stall = Math.hypot(walker.x - oldX, walker.z - oldZ) >= 0.004 ? 0 : stall + 1;
    longestStall = Math.max(longestStall, stall * dt);
  }
  assert.ok(longestStall <= 0.5, `movement stalled for ${longestStall.toFixed(2)}s`);
  return { walker, peakY, contacts };
}

test('A68 registers deep water with a clear, supported spawn and a 25m+ canyon', () => {
  assert.equal(world.id, DEEP_WATER.id);
  assert.ok(Object.hasOwn(OCEAN_STAR_SCENES, OCEAN_STAR.id));
  const { x, y, z } = world.spawn;
  const walker = new OceanStarWalker(world.spawn);
  walker.update(dt, input, world);
  assert.equal(walker.y, y);
  assert.ok(walker.grounded && isSlopeWalkable(walker.slopeDeg));
  assert.equal(supportHeightAt(x, z, world), y);
  assert.equal(overlapsCollider(x, z, y, OCEAN_STAR.playerRadius, world), false);
  const canyonDepth = Math.min(deepTerrainHeightAt(-30, -24), deepTerrainHeightAt(30, -24)) - deepTerrainHeightAt(0, -24);
  assert.ok(canyonDepth >= 25, `canyon relief is only ${canyonDepth.toFixed(1)}m`);
  console.log(`A68 canyon cross-section relief ${canyonDepth.toFixed(1)}m`);
  assert.ok(DEEP_WATER_LANDMARKS.runes.find(({ id }) => id === 'deep-obelisk-rune')?.emissionColor);
  assert.ok(DEEP_WATER_LANDMARKS.reefAssets.find(({ id, asset }) => id === 'deep-yellow-crystal-cluster' && asset === 'crystal'));
});

test('A68 continuous heightfield closes eight sightlines and contains swimmers behind real cliffs', () => {
  assert.equal(world.swimBounds, null);
  const edge = DEEP_WATER.terrainSizeM / 2;
  for (let across = -edge; across <= edge; across += 0.5) {
    for (const [x, z] of [[across, -edge], [across, edge], [-edge, across], [edge, across]]) {
      assert.ok(deepTerrainHeightAt(x, z) >= OCEAN_STAR.waterSurfaceY);
    }
  }
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const dx = Math.sin(angle);
    const dz = -Math.cos(angle);
    const { x, y, z } = world.spawn;
    const distances = Array.from({ length: 160 }, (_, index) => (index + 1) * 0.5);
    assert.ok(distances.some((distance) => deepTerrainHeightAt(x + dx * distance, z + dz * distance) > y + 1.55));
    const swimmer = new OceanStarWalker({ ...world.spawn, y: OCEAN_STAR.maxSwimY - 0.05 });
    swimmer.grounded = false;
    swimmer.swimming = true;
    for (let frame = 0; frame < 30 / dt; frame++) {
      swimmer.update(dt, { ...input, moveX: dx, moveY: -dz, ascend: true }, world);
      assert.ok(Math.max(Math.abs(swimmer.x), Math.abs(swimmer.z)) < edge);
    }
  }
});

test('A68 the walker follows the canyon ramp, auto-steps a stone crossing and slides along rock', () => {
  assert.equal(isSlopeWalkable(50), true);
  assert.equal(isSlopeWalkable(50.01), false);
  const { x, z } = world.spawn;
  const forward = walk(x, z, 0, -1, 5.5).walker;
  assert.ok(forward.z < -8 && forward.y < world.spawn.y - 3);
  const upslope = walk(forward.x, forward.z, 0, 1, 4).walker;
  assert.ok(upslope.y > forward.y + 3);

  const stair = DEEP_WATER.stairway;
  const crossing = walk(stair.x, stair.z + stair.run * 0.65, 0, -1, 2.1);
  assert.ok(crossing.peakY > world.spawn.y + 0.55 && crossing.walker.z < world.steps.at(-1)!.cz);

  const slide = walk(4, 13, 0.8, -0.6, 2.2);
  assert.ok(slide.contacts > 10 && slide.walker.z < 9, 'diagonal input should slide past the crystal ledge');

  const wall = new OceanStarWalker({ x: 13, y: supportHeightAt(13, 0, world), z: 0, heading: Math.PI / 2 });
  for (let i = 0; i < 120; i++) wall.update(dt, { ...input, moveX: 1 }, world);
  assert.ok(wall.x > 14 && wall.x < 19 && worldTerrainSlopeAt(wall.x, wall.z, world) <= 50.1);
  const blockedX = wall.x;
  for (let i = 0; i < 30; i++) wall.update(dt, { ...input, moveX: -1 }, world);
  assert.ok(wall.x < blockedX - 1, 'the walker can immediately back away from the cliff');
});

test('A68 sediment, wet sand, stone and dark rock blend with normalized weights', () => {
  const totals = [0, 0, 0, 0];
  for (const z of [-30, -7, 0, 15]) {
    for (let x = -27; x <= 27; x += 1) {
      const weights = Object.values(deepTerrainMaterialWeightsAt(x, z));
      assert.ok(weights.every((weight) => weight >= 0 && weight <= 1));
      assert.ok(Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 1) < 1e-6);
      weights.forEach((weight, index) => { totals[index] = Math.max(totals[index], weight); });
    }
  }
  assert.ok(totals.every((weight) => weight >= 0.5));
});
