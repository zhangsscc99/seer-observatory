import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDeepWildSpawns, registerDeepWildSpecies } from './deep-wildlife.ts';
import { PET_SPECIES } from './inventory.ts';
import { LiyayuMotion, liyayuTerrainAttitude } from './liyayu-motion.ts';
import { petVolumeIsClear } from './ocean-star-pets.ts';
import {
  OCEAN_STAR, OceanStarWalker, buildCameraObstacles, buildVolumetricGodRayLayout, isSlopeWalkable, overlapsCollider, resolveCollisions,
  supportHeightAt, worldTerrainSlopeAt, type Vec3,
} from './ocean-star.ts';
import { OCEAN_STAR_SCENES } from './ocean-star-scenes.ts';
import { angleDelta } from './rng.ts';
import {
  DEEP_ACCENTS, DEEP_ECOLOGY_BANDS, DEEP_LANDMARK_GROUPS, DEEP_PICKUP_REACH, DEEP_PICKUP_SITES, DEEP_SEABED_SCATTER_AREA, DEEP_WATER,
  DEEP_WATER_LANDMARKS, DEEP_WILD_SLOTS, LIYAYU, buildDeepGodRayLayout, deepPlateCorals, deepTerrainHeightAt, deepTerrainMaterialWeightsAt,
} from './space.ts';

const world = OCEAN_STAR_SCENES.deep.buildWorld();
const dt = 1 / 60;
const input = { moveX: 0, moveY: 0, camYaw: 0, run: false };

test('A86 both scenes expose their full display names under the existing IDs', () => {
  assert.equal(OCEAN_STAR_SCENES['ocean-star'].title, '海洋星浅水区');
  assert.equal(OCEAN_STAR_SCENES.deep.title, '海洋星深水区');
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
  assert.ok(DEEP_ACCENTS.some(({ id, kind }) => id === 'deep-yellow-crystal-cluster' && kind === 'gold-crystal'));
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

test('A81 each coral and crystal color has 6–10 clusters', () => {
  for (const kind of ['pink-coral', 'purple-coral', 'blue-crystal', 'gold-crystal']) {
    const count = DEEP_ACCENTS.filter((accent) => accent.kind === kind).length;
    assert.ok(count >= 6 && count <= 10, `${kind}: ${count} clusters`);
  }
});

test('A115 Liyayu occupies two deep-water schools and is absent from shallow water', () => {
  const fish = buildDeepWildSpawns(world);
  const { name, wildLevels: [min, max] } = PET_SPECIES.liyayu;
  assert.equal(name, '利牙鱼');
  assert.ok(fish.length >= 6);
  assert.equal(new Set(fish.map(({ id }) => id)).size, fish.length);
  assert.deepEqual(buildDeepWildSpawns(world), fish);
  assert.deepEqual(buildDeepWildSpawns(OCEAN_STAR_SCENES['ocean-star'].buildWorld()), []);
  const obstacles = buildCameraObstacles(world);
  const distance = (a: typeof fish[number], b: typeof fish[number]) => {
    const p = a.motion.position, q = b.motion.position;
    return Math.hypot(p.x - q.x, p.z - q.z);
  };
  for (const pet of fish) {
    const { x, y, z } = pet.motion.position;
    assert.equal(pet.species, 'liyayu');
    assert.ok(pet.level >= min && pet.level <= max);
    assert.ok(fish.some((other) => other !== pet && distance(pet, other) < 2.8));
    assert.ok(fish.some((other) => distance(pet, other) > 20));
    const clearance = y - supportHeightAt(x, z, world);
    assert.ok(clearance >= 0.15 && clearance <= 0.45);
    assert.ok(petVolumeIsClear(x, y, z, pet.motion.radius, pet.motion.home.height, obstacles));
  }
});

test('A82 compatible species can register for unused deep-water habitats', (t) => {
  const baseline = buildDeepWildSpawns(world);
  const sample = { id: 'beier', heightM: 0.75, habitats: ['rift'] } as const;
  const unregister = registerDeepWildSpecies(sample);
  t.after(unregister);
  assert.throws(() => registerDeepWildSpecies(sample), /duplicate/);
  assert.deepEqual(buildDeepWildSpawns(OCEAN_STAR_SCENES['ocean-star'].buildWorld()), []);
  const slots = DEEP_WILD_SLOTS.filter(({ habitat }) => habitat === 'rift');
  assert.deepEqual(buildDeepWildSpawns(world).filter(({ species }) => species === sample.id).map(({ id }) => id),
    slots.map(({ id }) => `deep:${id}:beier`));
  unregister();
  assert.deepEqual(buildDeepWildSpawns(world), baseline);
});

test('A115 Liyayu swims above the floor, tucks and moves away on approach', () => {
  const school = buildDeepWildSpawns(world).map(({ motion }) => motion);
  const fish = school[0];
  const obstacles = buildCameraObstacles(world);
  const distantHero = { ...world.spawn, z: world.spawn.z + 4 };
  const starts = school.map(({ position }) => ({ ...position }));
  const advance = (hero: Vec3, frames: number) => {
    for (let frame = 0; frame < frames; frame++) {
      for (const pet of school) pet.update(hero, dt, world, obstacles, school);
      school.forEach(({ position: { x, y, z }, radius, home: { height } }, index) => {
        assert.ok(y > supportHeightAt(x, z, world) && petVolumeIsClear(x, y, z, radius, height, obstacles));
        for (const other of school.slice(index + 1)) {
          const { x: ox, y: oy, z: oz } = other.position;
          if (y + height <= oy || oy + other.home.height <= y) continue;
          assert.ok(Math.hypot(x - ox, z - oz) >= radius + other.radius);
        }
      });
    }
  };
  advance(distantHero, 60);
  school.forEach(({ position, tuck }, index) => {
    const start = starts[index];
    assert.ok(Math.hypot(position.x - start.x, position.z - start.z, position.y - start.y) > 0.1);
    assert.equal(tuck, 0);
  });
  assert.ok(Math.abs(fish.position.y - starts[0].y) > 0.02);

  const hero = { ...fish.position, z: fish.position.z + 0.75 };
  advance(hero, 45);
  assert.ok(fish.tuck > 0.65);
  assert.ok(Math.hypot(fish.position.x - hero.x, fish.position.z - hero.z) > 1.12);
  advance(distantHero, 120);
  assert.ok(school.every(({ tuck }) => tuck < 0.02));
});

test('A122 Liyayu banks and swims along a 24° bed, then hovers steadily', () => {
  const slope = Math.tan(24 * Math.PI / 180);
  const inclined = { ...world, terrainHeight: (x: number) => x * slope, steps: [] };
  const fish = new LiyayuMotion(0, 0, Math.PI / 2, 0, inclined);
  const hero = { x: 30, y: 0, z: 30 };
  let yaw = 0;
  let cycles = 0;
  let peakBank = 0;
  let bob = 0;
  let rest: Vec3 | undefined;
  for (let frame = 1; frame <= 660; frame++) {
    const prev = { ...fish.position };
    fish.update(hero, dt, inclined, [], [fish]);
    const { x, y, z } = fish.position;
    const gap = y - supportHeightAt(x, z, inclined);
    assert.ok(gap >= 0.15 && gap <= 0.45);
    bob = Math.max(bob, Math.abs(gap - LIYAYU.hover));
    const { pitch, roll } = liyayuTerrainAttitude(x, z, fish.heading, inclined);
    assert.ok(Math.abs(fish.pitch - pitch) < 1e-9);
    assert.ok(Math.abs(fish.roll - roll - fish.bank) < 1e-9);
    peakBank = Math.max(peakBank, Math.abs(fish.bank) * 180 / Math.PI);
    if (Math.hypot(x - prev.x, z - prev.z) > 0.001) {
      assert.ok(Math.abs(angleDelta(fish.heading, Math.atan2(x - prev.x, z - prev.z))) < 0.21);
    }
    if (frame >= 90 && frame <= 270) {
      const nextYaw = angleDelta(fish.course, fish.heading);
      if (yaw < 0 && nextYaw >= 0) cycles++;
      yaw = nextYaw;
    }
    if (frame === 540) rest = { x, y, z };
    if (rest) assert.ok(Math.hypot(x - rest.x, y - rest.y, z - rest.z) < 0.02);
  }
  assert.ok(cycles >= 3, `${cycles} swim cycles over 3s`);
  assert.ok(peakBank >= 5 && peakBank <= 12, `${peakBank}° peak bank`);
  assert.ok(bob >= 0.024 && bob <= 0.030001, `${bob}m peak bob`);
});

test('A122 Liyayu increases its tail sweep when it darts away', () => {
  const level = { ...world, terrainHeight: () => 0, steps: [] };
  const fish = new LiyayuMotion(0, 0, 0, 0, level);
  let cruise = 0;
  let sprint = 0;
  for (let frame = 0; frame < 180; frame++) {
    fish.update({ x: 5, y: 0, z: 5 }, dt, level, [], [fish]);
    cruise = Math.max(cruise, Math.abs(fish.tailBend));
  }
  for (let frame = 0; frame < 90; frame++) {
    const { x, y, z } = fish.position;
    const hero = { x: x - Math.sin(fish.course), y, z: z - Math.cos(fish.course) };
    fish.update(hero, dt, level, [], [fish]);
    sprint = Math.max(sprint, Math.abs(fish.tailBend));
  }
  assert.ok(cruise > 0.24 && sprint > 1.9 * cruise, JSON.stringify({ cruise, sprint }));
});

test('A82 landmark routes and sample sites are walkable', () => {
  assert.equal(Object.keys(DEEP_LANDMARK_GROUPS).length, 4);
  for (const [name, { route }] of Object.entries(DEEP_LANDMARK_GROUPS)) {
    for (let i = 1; i < route.length; i++) {
      const [x, z] = route[i - 1];
      const [endX, endZ] = route[i];
      const distance = Math.hypot(endX - x, endZ - z);
      const steps = Math.ceil(distance / OCEAN_STAR.playerRadius);
      for (let step = 0; step <= steps; step++) {
        const px = x + (endX - x) * step / steps;
        const pz = z + (endZ - z) * step / steps;
        assert.ok(isSlopeWalkable(worldTerrainSlopeAt(px, pz, world)), `${name}: steep path at (${px}, ${pz})`);
        assert.ok(!overlapsCollider(px, pz, supportHeightAt(px, pz, world), OCEAN_STAR.playerRadius, world),
          `${name}: obstructed path at (${px}, ${pz})`);
      }
    }
  }
  assert.equal(DEEP_PICKUP_SITES.length, 3);
  for (const { id, x, z } of DEEP_PICKUP_SITES) {
    assert.ok(isSlopeWalkable(worldTerrainSlopeAt(x, z, world)), id);
    assert.ok(!overlapsCollider(x, z, supportHeightAt(x, z, world), OCEAN_STAR.playerRadius, world), id);
    assert.ok(Math.hypot(x - world.spawn.x, z - world.spawn.z) > DEEP_PICKUP_REACH, `${id}: within reach at spawn`);
  }
});

test('A82 each ecology band is populated and the five counts reach 60% of shallow water', () => {
  const shallow = OCEAN_STAR_SCENES['ocean-star'].buildWorld();
  const isWorm = ({ kind, variant }: typeof world.placements[number]) => kind === 'small-coral' && variant === 3;
  for (const { minZ, maxZ, id } of DEEP_ECOLOGY_BANDS) {
    const props = world.placements.filter(({ pos }) => pos.z >= minZ && pos.z < maxZ);
    assert.ok(props.some(({ kind }) => kind === 'seagrass-blade') && props.some(isWorm) &&
      props.some(({ kind }) => kind === 'pebble'), id);
  }
  const countFish = (scene: typeof world) => scene.ecology.smallFishShoals.reduce((sum, shoal) => sum + shoal.count, 0);
  const counts: [string, number, number][] = [
    ['seagrass', world.placements.filter(({ kind }) => kind === 'seagrass-blade').length,
      shallow.placements.filter(({ kind }) => kind === 'seagrass-blade').length],
    ['tube worms', world.placements.filter(isWorm).length, shallow.placements.filter(isWorm).length],
    ['rubble', world.placements.filter(({ kind }) => kind === 'pebble').length,
      shallow.placements.filter(({ kind }) => kind === 'pebble').length],
    ['plankton', world.atmosphere.moteCount, shallow.atmosphere.moteCount],
    ['small fish', countFish(world), countFish(shallow)],
  ];
  for (const [kind, deepCount, shallowCount] of counts) assert.ok(deepCount >= shallowCount * 0.60, `${kind}: ${deepCount}/${shallowCount}`);
});

test('A91 reuses shallow seabed props at equal or higher density over the canyon footprint', () => {
  const shallow = OCEAN_STAR_SCENES['ocean-star'].buildWorld();
  const { minX, maxX, minZ, maxZ } = DEEP_SEABED_SCATTER_AREA;
  const inArea = ({ pos: { x, z } }: typeof world.placements[number]) => x >= minX && x < maxX && z >= minZ && z < maxZ;
  const inTerrain = ({ pos: { x, z } }: typeof world.placements[number]) => Math.max(Math.abs(x), Math.abs(z)) < DEEP_WATER.terrainSizeM / 2;
  const shallowProps = shallow.placements.filter(inArea);
  const deepProps = world.placements.filter(inArea);
  assert.ok(deepProps.length >= shallowProps.length, `${deepProps.length} deep / ${shallowProps.length} shallow`);
  assert.ok(world.placements.filter(inTerrain).length >= shallow.placements.filter(inTerrain).length);
  for (const kind of ['seagrass-blade', 'small-coral', 'seashell', 'pebble', 'mushroom-cluster']) {
    assert.ok(deepProps.filter((prop) => prop.kind === kind).length >= shallowProps.filter((prop) => prop.kind === kind).length, kind);
  }
  assert.ok(deepProps.every(({ pos, anchor }) => !anchor && pos.y === deepTerrainHeightAt(pos.x, pos.z)));
  assert.ok(DEEP_PICKUP_SITES.every((site) => deepProps.every(({ pos }) => Math.hypot(pos.x - site.x, pos.z - site.z) > 0.85)));
});

test('A95 deep particle populations match the shallows and light dust follows its beam', () => {
  const shallow = OCEAN_STAR_SCENES['ocean-star'].buildWorld();
  assert.ok(world.atmosphere.moteCount >= shallow.atmosphere.moteCount);
  assert.ok(world.atmosphere.bubbleCount >= shallow.atmosphere.bubbleCount);
  const { shafts, dustMotes } = buildDeepGodRayLayout();
  assert.ok(dustMotes.length >= buildVolumetricGodRayLayout().dustMotes.length);
  for (const [i, mote] of dustMotes.entries()) {
    const shaft = shafts[mote.shaftId];
    assert.ok(i === 0 || mote.shaftId >= dustMotes[i - 1].shaftId);
    assert.ok(Math.abs(mote.y - shaft.pos[1]) < shaft.height / 2);
  }
});

test('A95 plate coral colonies are deterministic, submerged and clear of the pickup sites', () => {
  const plates = deepPlateCorals();
  assert.ok(plates.length > 0);
  assert.deepEqual(plates, deepPlateCorals());
  for (const { pos, scale } of plates) {
    assert.ok(pos.y < OCEAN_STAR.waterSurfaceY && pos.y > deepTerrainHeightAt(pos.x, pos.z));
    assert.ok(DEEP_PICKUP_SITES.every(({ x, z }) => Math.hypot(pos.x - x, pos.z - z) > scale.x + 0.85));
  }
});

test('A119 small limestone chips cluster in cover, clear of pickup sites', () => {
  const chips = world.placements.filter(({ id }) => id.startsWith('reef-chip-'));
  const cover = world.placements.filter(({ kind }) => kind.includes('coral') || kind === 'seagrass-blade');
  const stones = world.placements.filter(({ kind, scale }) => kind === 'pebble' && scale.x > 0.54);
  assert.ok(chips.length > 60 && chips.length <= 96);
  for (const { pos, scale } of chips) {
    const nearby = ({ pos: p }: typeof chips[number]) => Math.hypot(pos.x - p.x, pos.z - p.z);
    assert.ok(scale.x < 0.48 && stones.some((p) => nearby(p) < 0.75));
    assert.ok(cover.some((p) => nearby(p) < 1.7));
    assert.ok(DEEP_PICKUP_SITES.every((p) => Math.hypot(pos.x - p.x, pos.z - p.z) > 1));
  }
  for (const { minZ, maxZ } of DEEP_ECOLOGY_BANDS) {
    assert.ok(chips.some(({ pos }) => pos.z >= minZ && pos.z < maxZ));
  }
});
