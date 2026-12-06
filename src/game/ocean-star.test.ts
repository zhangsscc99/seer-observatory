import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeOceanStarWalkability,
  buildOceanStarWorld,
  OCEAN_STAR,
  OceanStarWalker,
  overlapsCollider,
  REQUIRED_ANCHORS,
  supportHeightAt,
} from './ocean-star.ts';

const world = buildOceanStarWorld();
const report = analyzeOceanStarWalkability(world, 0.5);

test('ocean-star has all 8 required anchors with exact 1 instance each', () => {
  for (const name of REQUIRED_ANCHORS) {
    const matches = world.placements.filter((p) => p.name === name);
    assert.equal(matches.length, 1, `anchor "${name}" count ${matches.length} !== 1`);
    assert.equal(world.anchors[name]?.name, name, `anchor map missing "${name}"`);
  }
});

test('ocean-star spawn is on ground and flood fill reaches >= 90% of walkable cells', () => {
  const sp = world.spawn;
  const supY = supportHeightAt(sp.x, sp.z, world);
  assert.ok(Math.abs(sp.y - supY) < 0.02, `spawn y ${sp.y} !== ground ${supY}`);
  assert.equal(
    overlapsCollider(sp.x, sp.z, sp.y, OCEAN_STAR.playerRadius, world),
    false,
    'spawn must not overlap any collider',
  );
  assert.ok(report.totalWalkableCells >= 200, `too few walkable cells: ${report.totalWalkableCells}`);
  assert.ok(
    report.reachableRatio >= 0.9,
    `reachable ratio ${(report.reachableRatio * 100).toFixed(1)}% < 90%`,
  );
});

test('ocean-star has no y < -0.30 drop-off and step height <= 0.45m', () => {
  assert.ok(
    report.minReachableY >= -0.3,
    `minReachableY ${report.minReachableY.toFixed(3)} < -0.30`,
  );
  assert.ok(
    report.maxStepDiffM <= 0.45 + 1e-6,
    `maxStepDiffM ${report.maxStepDiffM.toFixed(3)} > 0.45`,
  );
  // Also verify every walkable terrace step transition is <= 0.45m
  const sortedSteps = world.steps
    .filter((s) => s.tag === 'terrace-step')
    .sort((a, b) => a.topY - b.topY);
  assert.ok(sortedSteps.length >= 3, 'sandstone-terrace has >= 3 walkable tiers');
  let prevY = 0;
  for (const st of sortedSteps) {
    assert.ok(st.topY - prevY <= 0.45 + 1e-6, `step ${st.id} rise ${(st.topY - prevY).toFixed(2)}m > 0.45m`);
    prevY = st.topY;
  }
});

test('ocean-star main channel clear width >= 2.0m and all 3 zones are mutually reachable', () => {
  assert.ok(
    report.mainChannelMinClearWidthM >= 2.0,
    `mainChannelMinClearWidthM ${report.mainChannelMinClearWidthM.toFixed(2)} < 2.0`,
  );
  assert.equal(report.zonesReachable['left-cliff'], true, 'left-cliff zone must be reachable');
  assert.equal(report.zonesReachable['center-path'], true, 'center-path zone must be reachable');
  assert.equal(report.zonesReachable['right-terrace'], true, 'right-terrace zone must be reachable');
});

test('ocean-star boundary is enclosed by physical terrain/rock colliders with zero invisible walls', () => {
  assert.equal(
    report.escapedEnclosureCount,
    0,
    `flood fill escaped enclosure at ${report.escapedEnclosureCount} cells`,
  );
  // Every collider must link 1:1 to a real visible solid/hybrid placement (no invisible walls!)
  const byId = new Map(world.placements.map((p) => [p.id, p]));
  for (const col of world.colliders) {
    const p = byId.get(col.placementId);
    assert.ok(p, `ghost/invisible-wall collider ${col.id} has no placement`);
    assert.ok(
      p.role === 'solid' || p.role === 'hybrid',
      `collider ${col.id} attached to non-solid placement ${p.id}`,
    );
  }
});

test('OceanStarWalker walks across clearing, climbs sandstone terrace step, and stops at pitted-cliff', () => {
  const w = new OceanStarWalker(world.spawn);
  // Walk forward (-Z) along central path for 1.5s
  for (let i = 0; i < 90; i++) {
    w.update(1 / 60, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, world);
  }
  assert.ok(w.z < world.spawn.z - 3.0, `walker did not advance: z=${w.z}`);
  assert.ok(w.y >= -0.3, `walker dropped below -0.3: y=${w.y}`);
  assert.ok(w.steps >= 2, `walker steps=${w.steps}`);

  // Walk left (-X) toward pitted-cliff for 4s — must be physically stopped by the cliff
  for (let i = 0; i < 240; i++) {
    w.update(1 / 60, { moveX: -1, moveY: 0, run: true, camYaw: 0 }, world);
  }
  assert.ok(w.x > -10.0, `walker clipped through pitted-cliff: x=${w.x}`);
});
