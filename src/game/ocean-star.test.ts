import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  analyzeOceanStarWalkability,
  buildCameraObstacles,
  buildOceanStarWorld,
  CAMERA_COLLISION,
  countPlacementsInFrustum,
  enforceCameraClearance,
  estimateHeroScreenHeightFraction,
  evaluateCameraClearance,
  OCEAN_STAR,
  OCEAN_STAR_CAMERAS,
  OceanStarWalker,
  overlapsCollider,
  REQUIRED_ANCHORS,
  solveCameraArmOcclusion,
  supportHeightAt,
  terrainHeightAt,
  terrainMaterialWeightsAt,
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

test('OceanStarWalker sprint is >= 1.8x walk speed and smoothly falls back within 0.3s on release', () => {
  const dt = 1 / 60;

  // Measure steady walking speed along open central path
  const walkW = new OceanStarWalker(world.spawn);
  for (let i = 0; i < 30; i++) {
    walkW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, world);
  }
  const walkSpeed = walkW.speed;
  assert.ok(walkSpeed > 4.0, `unexpectedly low walkSpeed=${walkSpeed}`);

  // Measure steady sprint speed along open central path
  const runW = new OceanStarWalker(world.spawn);
  let prevSprintSpeed = 0;
  let maxRiseStep = 0;
  for (let i = 0; i < 30; i++) {
    runW.update(dt, { moveX: 0, moveY: 1, run: true, camYaw: 0 }, world);
    if (i > 0) maxRiseStep = Math.max(maxRiseStep, Math.abs(runW.speed - prevSprintSpeed));
    prevSprintSpeed = runW.speed;
  }
  const sprintSpeed = runW.speed;
  const ratio = sprintSpeed / walkSpeed;
  assert.ok(
    ratio >= 1.8,
    `sprint/walk speed ratio ${ratio.toFixed(3)}x < 1.8x (walk=${walkSpeed.toFixed(2)}, sprint=${sprintSpeed.toFixed(2)})`,
  );
  assert.ok(
    maxRiseStep < (sprintSpeed - walkSpeed) * 0.45,
    `sprint ramp had abrupt jump: maxRiseStep=${maxRiseStep.toFixed(3)}`,
  );

  // Release sprint while continuing to walk: must fall back smoothly within 0.3s (18 frames @ 60fps)
  let prevFallSpeed = runW.speed;
  let maxFallStep = 0;
  for (let i = 0; i < 18; i++) {
    runW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, world);
    maxFallStep = Math.max(maxFallStep, Math.abs(runW.speed - prevFallSpeed));
    prevFallSpeed = runW.speed;
  }
  const speedAfter300ms = runW.speed;
  assert.ok(
    maxFallStep < (sprintSpeed - walkSpeed) * 0.45,
    `sprint release snapped abruptly: maxFallStep=${maxFallStep.toFixed(3)}`,
  );
  assert.ok(
    speedAfter300ms <= walkSpeed * 1.05 && speedAfter300ms >= walkSpeed * 0.92,
    `sprint did not smoothly return to walk within 0.3s: after300ms=${speedAfter300ms.toFixed(2)} vs walk=${walkSpeed.toFixed(2)}`,
  );
});

test('OceanStarWalker underwater ascend/hover/descend: 3s rise >=2.5m below surface, 0.4s stop, buoyancy bob, 3s descend restores ground walk', () => {
  const dt = 1 / 60;
  const w = new OceanStarWalker(world.spawn);
  const startGroundY = supportHeightAt(w.x, w.z, world);
  assert.equal(w.grounded, true);
  assert.equal(w.swimState, 'ground');

  // 1) Hold ascend for 3s (180 frames @ 60fps): smooth damped start (no snap), rises >= 2.5m, stays below safe water ceiling
  let maxAscendVyJump = 0;
  let prevVy = 0;
  for (let f = 0; f < 180; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: true, descend: false, camYaw: 0 }, world);
    maxAscendVyJump = Math.max(maxAscendVyJump, Math.abs(w.vy - prevVy));
    prevVy = w.vy;
  }
  const heightAfter3s = w.y - startGroundY;
  assert.equal(w.grounded, false, 'walker must leave seabed when holding ascend');
  assert.equal(w.swimming, true);
  assert.equal(w.swimState, 'ascending');
  assert.ok(
    heightAfter3s >= 2.5,
    `3s ascend rose only ${heightAfter3s.toFixed(3)}m < 2.5m`,
  );
  assert.ok(
    w.y <= OCEAN_STAR.maxSwimY + 1e-4 && w.y + OCEAN_STAR.playerHeight < OCEAN_STAR.waterSurfaceY,
    `3s ascend exceeded safe water surface height: y=${w.y.toFixed(3)}m vs max=${OCEAN_STAR.maxSwimY}m (surface=${OCEAN_STAR.waterSurfaceY}m)`,
  );
  assert.ok(
    maxAscendVyJump < OCEAN_STAR.swimAscendSpeed * 0.35,
    `ascend start snapped abruptly: maxAscendVyJump=${maxAscendVyJump.toFixed(3)}m/s`,
  );

  // 2) Release ascend: vertical velocity damps smoothly (no instant snap) and returns to 0 within 0.4s (24 frames)
  const vyBeforeRelease = w.vy;
  assert.ok(vyBeforeRelease > 1.0, `expected steady upward vy before release, got ${vyBeforeRelease.toFixed(3)}`);
  w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: false, camYaw: 0 }, world);
  const vyAfter1Frame = w.vy;
  assert.ok(
    vyAfter1Frame > vyBeforeRelease * 0.45 && vyAfter1Frame < vyBeforeRelease,
    `release snapped instead of smooth damping: ${vyBeforeRelease.toFixed(3)} -> ${vyAfter1Frame.toFixed(3)}`,
  );
  for (let f = 1; f < 24; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: false, camYaw: 0 }, world);
  }
  assert.ok(
    Math.abs(w.vy) <= 0.02,
    `vertical velocity did not return to 0 within 0.4s: vy=${w.vy.toFixed(4)}m/s`,
  );
  assert.equal(w.swimState, 'hovering', `expected swimState='hovering', got '${w.swimState}'`);

  // 3) Hover buoyancy bobbing: gentle sinusoidal float offset while suspended with vy === 0
  let minBob = Infinity;
  let maxBob = -Infinity;
  for (let f = 0; f < 180; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: false, camYaw: 0 }, world);
    if (w.hoverBobY < minBob) minBob = w.hoverBobY;
    if (w.hoverBobY > maxBob) maxBob = w.hoverBobY;
    assert.equal(w.vy, 0, 'hovering must keep vy === 0');
  }
  assert.ok(
    maxBob > 0.03 && minBob < -0.03 && maxBob - minBob <= 0.22,
    `hover buoyancy bobbing out of gentle range: min=${minBob.toFixed(4)}, max=${maxBob.toFixed(4)}`,
  );

  // 4) Hold descend for 3s (180 frames @ 60fps): smooth downward acceleration, lands cleanly on seabed & restores walking
  let landed = false;
  let landedFrame = -1;
  let maxDescendStartJump = 0;
  prevVy = 0;
  for (let f = 0; f < 180; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: true, camYaw: 0 }, world);
    if (f < 10 && !w.grounded) {
      maxDescendStartJump = Math.max(maxDescendStartJump, Math.abs(w.vy - prevVy));
    }
    prevVy = w.vy;
    if (w.grounded && !landed) {
      landed = true;
      landedFrame = f;
    }
  }
  assert.equal(landed, true, `3s descend failed to reach seabed (remaining y=${w.y.toFixed(3)}m)`);
  assert.ok(landedFrame >= 0 && landedFrame < 180, `unexpected landing frame ${landedFrame}`);
  assert.ok(
    maxDescendStartJump < OCEAN_STAR.swimDescendSpeed * 0.35,
    `descend start snapped abruptly: maxDescendStartJump=${maxDescendStartJump.toFixed(3)}m/s`,
  );
  assert.equal(w.grounded, true, 'walker must be grounded after 3s descend');
  assert.equal(w.swimState, 'ground');
  assert.equal(w.vy, 0);
  const endGroundY = supportHeightAt(w.x, w.z, world);
  assert.ok(
    Math.abs(w.y - endGroundY) <= 0.02,
    `post-descend landing y error ${((Math.abs(w.y - endGroundY)) * 100).toFixed(2)}cm > 2cm`,
  );

  // Verify normal ground walking resumes immediately after landing
  const zBeforeWalk = w.z;
  const stepsBeforeWalk = w.steps;
  for (let f = 0; f < 60; f++) {
    w.update(dt, { moveX: 0, moveY: 1, run: false, ascend: false, descend: false, camYaw: 0 }, world);
  }
  assert.equal(w.grounded, true, 'ground walking must stay grounded after descend landing');
  assert.ok(w.z < zBeforeWalk - 2.0, `walking did not resume after descend: z ${zBeforeWalk.toFixed(2)} -> ${w.z.toFixed(2)}`);
  assert.ok(w.steps > stepsBeforeWalk, 'ground step counter did not increment after resuming walk');

  // 5) Sustained 12s ascend must stop cleanly below water surface dome (never pierce waterSurfaceY)
  const highW = new OceanStarWalker(world.spawn);
  for (let f = 0; f < 720; f++) {
    highW.update(dt, { moveX: 0, moveY: 0, run: false, ascend: true, descend: false, camYaw: 0 }, world);
    assert.ok(
      highW.y <= OCEAN_STAR.maxSwimY + 1e-4,
      `ascend breached maxSwimY at f=${f}: y=${highW.y.toFixed(4)} > ${OCEAN_STAR.maxSwimY}`,
    );
  }
  assert.ok(highW.y >= OCEAN_STAR.maxSwimY - 0.15, `sustained ascend stopped too low: y=${highW.y.toFixed(3)}`);
  assert.ok(
    highW.y + OCEAN_STAR.playerHeight < OCEAN_STAR.waterSurfaceY,
    `hero head breached water surface dome: headY=${(highW.y + OCEAN_STAR.playerHeight).toFixed(3)} >= ${OCEAN_STAR.waterSurfaceY}`,
  );
});

test('A37 jump button/logic removed and sprint button labeled 冲刺 with ascend/descend controls', () => {
  const srcDir = path.resolve(process.cwd(), 'src');
  const forbiddenJump = /\b(?:osJumpBtn|iconJump|triggerJump|consumeJump|jumpVelocity|jumpHeld)\b/;
  const offenders: string[] = [];
  for (const file of walkSourceFiles(srcDir)) {
    const text = readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (forbiddenJump.test(lines[i])) {
        offenders.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `Found leftover jump logic/UI:\n${offenders.join('\n')}`);

  const touchPadSrc = readFileSync(path.resolve(process.cwd(), 'src/ui/ocean-star/TouchPad.ts'), 'utf8');
  assert.ok(touchPadSrc.includes("textContent = '冲刺'"), 'TouchPad sprint button label must be 冲刺');
  assert.equal(touchPadSrc.includes('奔跑'), false, 'TouchPad must not contain old 奔跑 label');
  assert.ok(touchPadSrc.includes('osAscendBtn') && touchPadSrc.includes("textContent = '上浮'"), 'TouchPad missing 上浮 button');
  assert.ok(touchPadSrc.includes('osDescendBtn') && touchPadSrc.includes("textContent = '下沉'"), 'TouchPad missing 下沉 button');
});

test('ocean-star compressed GLB pack has 20 assets, each <= 1.6MB and total <= 14MB', () => {
  const glbDir = path.resolve(process.cwd(), 'public/models/oceanstar');
  assert.equal(existsSync(glbDir), true, `missing compressed GLB dir: ${glbDir}`);
  const files = readdirSync(glbDir)
    .filter((f) => f.endsWith('.glb'))
    .sort();
  assert.equal(files.length, 20, `expected 20 compressed GLBs (including stairs.glb), got ${files.length}`);
  assert.ok(files.includes('stairs.glb'), 'stairs.glb must be present in public/models/oceanstar/');

  const maxSingle = Math.floor(1.6 * 1024 * 1024);
  const maxTotal = 14 * 1024 * 1024;
  let totalBytes = 0;
  for (const f of files) {
    const bytes = statSync(path.join(glbDir, f)).size;
    assert.ok(bytes > 0, `${f} is empty`);
    assert.ok(bytes <= maxSingle, `${f} size ${(bytes / 1024 / 1024).toFixed(2)}MB > 1.6MB`);
    totalBytes += bytes;
  }
  assert.ok(
    totalBytes <= maxTotal,
    `total GLB size ${(totalBytes / 1024 / 1024).toFixed(2)}MB > 14MB`,
  );
});

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkSourceFiles(full));
    else if (/\.(ts|tsx|css)$/.test(ent.name) && !ent.name.endsWith('.test.ts')) out.push(full);
  }
  return out;
}

test('src/ contains no legacy scene imports or branches (space|cabin|dock|ocean-deep|saltflat|magnetar)', () => {
  const srcDir = path.resolve(process.cwd(), 'src');
  const legacyImportRe = /from\s+['"][^'"]*(?:space|cabin|dock|ocean-deep|saltflat|magnetar)[^'"]*['"]/i;
  const legacyBranchRe = /['"`](?:space|cabin|dock|ocean-deep|saltflat|magnetar)['"`]/;
  const legacyIdRe = /\b(?:cabin|dock|ocean-deep|saltflat|magnetar)\b/i;
  const offenders: string[] = [];
  for (const file of walkSourceFiles(srcDir)) {
    const text = readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (legacyImportRe.test(line) || legacyBranchRe.test(line) || legacyIdRe.test(line)) {
        offenders.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${line.trim()}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `Found legacy scene references:\n${offenders.join('\n')}`);
});

test('src/ui/ocean-star/ is standalone and never imports legacy src/render/hud.ts', () => {
  const uiDir = path.resolve(process.cwd(), 'src/ui/ocean-star');
  assert.equal(existsSync(uiDir), true, 'missing src/ui/ocean-star directory');
  assert.equal(
    existsSync(path.resolve(process.cwd(), 'src/render/hud.ts')),
    false,
    'legacy src/render/hud.ts must be deleted',
  );
  const files = walkSourceFiles(uiDir);
  assert.ok(files.length >= 3, 'src/ui/ocean-star/ should contain standalone UI modules');
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.equal(
      /render\/hud/.test(text),
      false,
      `${path.relative(process.cwd(), file)} must not import legacy render/hud`,
    );
  }
});

test('src/ contains zero placeholder/fallback robot or scene swap logic (§0)', () => {
  const srcDir = path.resolve(process.cwd(), 'src');
  const forbidden = /\b(?:primitiveRig|hideProcProp|procPropBatches|oceanStarFallback|heroBuilders)\b/;
  const offenders: string[] = [];
  for (const file of walkSourceFiles(srcDir)) {
    const text = readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (forbidden.test(lines[i])) {
        offenders.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `Found forbidden placeholder logic:\n${offenders.join('\n')}`);
});

test('ocean-star true heightfield has walkable slope <= 12 deg and 4 blended terrain material layers', () => {
  assert.ok(
    report.maxWalkableSlopeDeg <= OCEAN_STAR.maxWalkableSlopeDeg + 1e-6,
    `maxWalkableSlopeDeg ${report.maxWalkableSlopeDeg.toFixed(2)}° > ${OCEAN_STAR.maxWalkableSlopeDeg}°`,
  );
  // True heightfield must have organic elevation variation across the arena & outer seabed rim
  const hCenter = terrainHeightAt(0, 2);
  const hOuter = terrainHeightAt(-14, -14);
  assert.ok(hOuter - hCenter > 0.6, `terrain lacks outer rim relief: center=${hCenter}, outer=${hOuter}`);

  // All 4 terrain material layers (sand / wetSand / sandstone / rock) must be active & sum to 1
  const samples = [
    terrainMaterialWeightsAt(0.0, 2.0),
    terrainMaterialWeightsAt(-3.2, 4.2),
    terrainMaterialWeightsAt(6.4, -6.5),
    terrainMaterialWeightsAt(-14.0, -14.0),
  ];
  let maxSand = 0;
  let maxWet = 0;
  let maxStone = 0;
  let maxRock = 0;
  for (const w of samples) {
    const sum = w.sand + w.wetSand + w.sandstone + w.rock;
    assert.ok(Math.abs(sum - 1) < 1e-5, `terrain weights do not sum to 1: ${sum}`);
    maxSand = Math.max(maxSand, w.sand);
    maxWet = Math.max(maxWet, w.wetSand);
    maxStone = Math.max(maxStone, w.sandstone);
    maxRock = Math.max(maxRock, w.rock);
  }
  assert.ok(maxSand > 0.15, `sand layer under-represented: ${maxSand}`);
  assert.ok(maxWet > 0.25, `wetSand layer under-represented: ${maxWet}`);
  assert.ok(maxStone > 0.25, `sandstone layer under-represented: ${maxStone}`);
  assert.ok(maxRock > 0.45, `rock layer under-represented: ${maxRock}`);
});

test('ocean-star layout scatter delivers >= 150 on-screen elements with all 8 REF1 anchors visible', () => {
  assert.ok(world.placements.length >= 200, `total placements ${world.placements.length} < 200`);
  const refCam = OCEAN_STAR_CAMERAS.ref1Replica;
  const vis = countPlacementsInFrustum(world.placements, refCam.pos, refCam.lookAt, refCam.fov, 16 / 9);
  assert.ok(vis.visibleCount >= 150, `visible placements in REF1 camera ${vis.visibleCount} < 150`);
  for (const name of REQUIRED_ANCHORS) {
    assert.ok(vis.visibleAnchors.includes(name), `anchor "${name}" not visible in REF1 replica camera`);
  }
  // Ensure every major seabed scatter category is populated in layout data
  const kinds = new Set(world.placements.map((p) => p.kind));
  for (const reqKind of ['grass-tuft', 'seagrass-blade', 'small-coral', 'pebble', 'seashell', 'mushroom-cluster', 'crystal-cluster'] as const) {
    assert.ok(kinds.has(reqKind), `missing required scatter kind "${reqKind}" in layout data`);
  }
  assert.ok(world.atmosphere.bubbleCount >= 60, `bubbleCount ${world.atmosphere.bubbleCount} < 60`);
  assert.ok(world.atmosphere.moteCount >= 150, `moteCount ${world.atmosphere.moteCount} < 150`);
});

test('ocean-star REF1 replica & free-play cameras use FOV 35-40 deg, low upward tilt, and hero 18-25% height', () => {
  const refCam = OCEAN_STAR_CAMERAS.ref1Replica;
  const fp = OCEAN_STAR_CAMERAS.freePlay;

  assert.ok(refCam.fov >= 35 && refCam.fov <= 40, `REF1 FOV ${refCam.fov} outside 35..40`);
  assert.ok(fp.fovLandscape >= 35 && fp.fovLandscape <= 40, `free-play FOV ${fp.fovLandscape} outside 35..40`);
  assert.ok(refCam.lookAt.y > refCam.pos.y, `REF1 camera must tilt gently upward (${refCam.pos.y} -> ${refCam.lookAt.y})`);

  const heroFracRef = estimateHeroScreenHeightFraction(
    refCam.pos,
    refCam.lookAt,
    refCam.fov,
    world.spawn,
    OCEAN_STAR.heroVisualHeight,
    16 / 9,
  );
  assert.ok(
    heroFracRef >= 0.18 && heroFracRef <= 0.25,
    `REF1 hero screen height ${(heroFracRef * 100).toFixed(1)}% outside 18..25%`,
  );

  const fpPos = {
    x: world.spawn.x,
    y: world.spawn.y + fp.eyeHeightOffset + Math.sin(fp.defaultPitch) * fp.distLandscape,
    z: world.spawn.z + Math.cos(fp.defaultPitch) * fp.distLandscape,
  };
  const fpLook = {
    x: world.spawn.x,
    y: world.spawn.y + fp.lookHeightOffset,
    z: world.spawn.z - fp.lookAheadDist,
  };
  const heroFracFree = estimateHeroScreenHeightFraction(
    fpPos,
    fpLook,
    fp.fovLandscape,
    world.spawn,
    OCEAN_STAR.heroVisualHeight,
    844 / 390,
  );
  assert.ok(
    heroFracFree >= 0.18 && heroFracFree <= 0.25,
    `free-play hero screen height ${(heroFracFree * 100).toFixed(1)}% outside 18..25%`,
  );
});

test('CC0 third-party PBR textures, shell model, total public/models <= 40MB, and THIRD_PARTY_NOTICES.md are registered', () => {
  const texDir = path.resolve(process.cwd(), 'public/textures/oceanstar');
  for (const base of ['coast_sand_01', 'coral_ground_02', 'mossy_sandstone', 'coast_land_rocks_01']) {
    for (const map of ['diff', 'nor']) {
      const f = path.join(texDir, `${base}_${map}.webp`);
      assert.equal(existsSync(f), true, `missing CC0 terrain texture: ${f}`);
      assert.ok(statSync(f).size > 1000, `empty CC0 terrain texture: ${f}`);
    }
  }
  const shellPath = path.resolve(process.cwd(), 'public/models/cc0/lambis_shell.glb');
  assert.equal(existsSync(shellPath), true, 'missing CC0 lambis_shell.glb');
  assert.ok(statSync(shellPath).size > 10000, 'lambis_shell.glb unexpectedly small');

  // Verify entire public/models tree <= 40 MB budget
  const modelsRoot = path.resolve(process.cwd(), 'public/models');
  let totalModelBytes = 0;
  const walkBytes = (dir: string) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkBytes(full);
      else totalModelBytes += statSync(full).size;
    }
  };
  walkBytes(modelsRoot);
  assert.ok(
    totalModelBytes <= 40 * 1024 * 1024,
    `public/models total ${(totalModelBytes / 1024 / 1024).toFixed(2)}MB > 40MB`,
  );

  // Verify THIRD_PARTY_NOTICES.md & license archive exist and register all CC0 + MIT + web3A adapted sources
  const noticesPath = path.resolve(process.cwd(), 'THIRD_PARTY_NOTICES.md');
  assert.equal(existsSync(noticesPath), true, 'missing THIRD_PARTY_NOTICES.md');
  const notices = readFileSync(noticesPath, 'utf8');
  for (const token of [
    'coast_sand_01',
    'coral_ground_02',
    'mossy_sandstone',
    'coast_land_rocks_01',
    'lambis_shell',
    'CC0',
    'https://polyhaven.com/a/',
    'web3A',
    'fogRig.ts',
    'contactShadow.ts',
    'distantMountains.ts',
    'pondWater.ts',
  ]) {
    assert.ok(notices.includes(token), `THIRD_PARTY_NOTICES.md missing "${token}"`);
  }
  assert.equal(
    existsSync(path.resolve(process.cwd(), 'assets-src/third-party/polyhaven/LICENSE-CC0.txt')),
    true,
    'missing assets-src/third-party/polyhaven/LICENSE-CC0.txt',
  );
});

test('6-ladder LOOK-PROMPTS methodology is enforced via dispatch template, look-round runner, and CI checker', () => {
  const root = process.cwd();
  const dispatchPath = path.resolve(root, 'docs/templates/LOOK-ROUND-DISPATCH.md');
  const runnerPath = path.resolve(root, 'scripts/look-round.mjs');
  const checkerPath = path.resolve(root, 'scripts/check-look-workflow.mjs');
  const promptsPath = path.resolve(root, 'docs/OCEAN-STAR-LOOK-PROMPTS.md');

  assert.equal(existsSync(dispatchPath), true, 'missing docs/templates/LOOK-ROUND-DISPATCH.md');
  assert.equal(existsSync(runnerPath), true, 'missing scripts/look-round.mjs');
  assert.equal(existsSync(checkerPath), true, 'missing scripts/check-look-workflow.mjs');
  assert.equal(existsSync(promptsPath), true, 'missing docs/OCEAN-STAR-LOOK-PROMPTS.md');

  const dispatch = readFileSync(dispatchPath, 'utf8');
  for (const tok of ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'REF5', 'REF6', 'BEFORE', 'AFTER', 'scripts/look-round.mjs']) {
    assert.ok(dispatch.includes(tok), `LOOK-ROUND-DISPATCH.md missing "${tok}"`);
  }
  const runner = readFileSync(runnerPath, 'utf8');
  for (const gate of ['tsc', 'build-tests.sh', 'src/game/', 'shoot-ocean-star.mjs', 'e2e/smoke.mjs', 'measure-look.mjs']) {
    assert.ok(runner.includes(gate), `scripts/look-round.mjs missing mandatory gate "${gate}"`);
  }
});

test('A29 realistic bubble shader, multi-tier streams, emission disturbance, and e2e assertions are wired', () => {
  const root = process.cwd();
  const matSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/materials.ts'), 'utf8');
  const renderSrc = readFileSync(path.resolve(root, 'src/render/ocean-star.ts'), 'utf8');
  const smokeSrc = readFileSync(path.resolve(root, 'e2e/smoke.mjs'), 'utf8');

  // Bubble material must use NormalBlending + Fresnel grazing attenuation + reflection/refraction + specular pinpoint
  const bubbleFnStart = matSrc.indexOf('function createBubbleMaterial');
  const bubbleFnEnd = matSrc.indexOf('function createBubbleRippleMaterial');
  assert.ok(bubbleFnStart >= 0 && bubbleFnEnd > bubbleFnStart, 'createBubbleMaterial / createBubbleRippleMaterial missing');
  const bubbleFn = matSrc.slice(bubbleFnStart, bubbleFnEnd);
  assert.ok(bubbleFn.includes('THREE.NormalBlending'), 'bubble material must use NormalBlending');
  assert.equal(bubbleFn.includes('THREE.AdditiveBlending'), false, 'bubble material must not use AdditiveBlending');
  assert.ok(bubbleFn.includes('refract(') && bubbleFn.includes('reflect('), 'bubble shader must model reflection & refraction');
  assert.ok(bubbleFn.includes('evalBubbleDisp'), 'bubble shader must include capillary deformation');
  assert.ok(matSrc.includes('createBubbleSandDustMaterial'), 'bubble emission sand-dust material missing');

  // Renderer must build 3 size tiers, staggered phases, emission ripples & sand puffs, and GPU pixel measurement
  assert.ok(renderSrc.includes('underwater-bubble-ripples'), 'bubble emission ripples mesh missing');
  assert.ok(renderSrc.includes('underwater-bubble-sand-puffs'), 'bubble emission sand-dust mesh missing');
  assert.ok(renderSrc.includes('measureRenderedBubblePixels'), 'bubble GPU pixel measurement helper missing');
  assert.ok(renderSrc.includes('allAdjacentPhasesDistinct'), 'bubble adjacent phase distinctness check missing');

  // e2e smoke gate must assert all 4 mandatory A29 invariants
  for (const tok of [
    'alphaMedian <= 0.45',
    'rimLuma > bPix.centerLuma',
    'sizeTierCount >= 3',
    'allAdjacentPhasesDistinct',
  ]) {
    assert.ok(smokeSrc.includes(tok), `e2e/smoke.mjs missing A29 bubble assertion "${tok}"`);
  }
});

test('ocean-star camera collision & occlusion solver enforces >= 0.35m clearance and portrait/landscape framing', () => {
  const obstacles = buildCameraObstacles(world);
  assert.ok(obstacles.length >= world.colliders.length, 'camera obstacles must include all world colliders');

  const fp = OCEAN_STAR_CAMERAS.freePlay;
  const sp = world.spawn;
  const cp = Math.cos(fp.defaultPitch);
  const sy = Math.sin(fp.defaultPitch);

  // Spawn framing & clearance in BOTH landscape (844x390) and portrait (390x844)
  for (const [label, dist, fov, aspect] of [
    ['landscape', fp.distLandscape, fp.fovLandscape, 844 / 390],
    ['portrait', fp.distPortrait, fp.fovPortrait, 390 / 844],
  ] as const) {
    const sol = solveCameraArmOcclusion(sp, sp, 0, sy, cp, fp.eyeHeightOffset, dist, world, obstacles);
    assert.equal(sol.occluded, false, `${label} spawn must not be falsely occluded (hit=${sol.hitId})`);
    assert.ok(Math.abs(sol.armDist - dist) < 0.05, `${label} spawn armDist ${sol.armDist} !== ${dist}`);
    const camPos = {
      x: sp.x,
      y: sp.y + sy * sol.armDist + fp.eyeHeightOffset + sol.extraLift,
      z: sp.z + cp * sol.armDist,
    };
    const cl = evaluateCameraClearance(camPos.x, camPos.y, camPos.z, world, obstacles);
    assert.ok(
      cl.minClearance >= CAMERA_COLLISION.minClearance,
      `${label} spawn clearance ${cl.minClearance.toFixed(3)}m < 0.35m (${cl.source})`,
    );
    const look = { x: sp.x, y: sp.y + fp.lookHeightOffset, z: sp.z - fp.lookAheadDist };
    const frac = estimateHeroScreenHeightFraction(camPos, look, fov, sp, OCEAN_STAR.heroVisualHeight, aspect);
    assert.ok(
      frac >= 0.18 && frac <= 0.26,
      `${label} spawn hero height ${(frac * 100).toFixed(1)}% outside 18..26%`,
    );
  }

  // Occlusion pull-in behind blob-coral, emblem-slab, and pitted-cliff
  const occCases = [
    { name: 'behind-blob-coral', hx: 4.9, hz: 2.6, yaw: 0 },
    { name: 'behind-emblem-slab', hx: -5.3, hz: 1.6, yaw: 0 },
    { name: 'into-pitted-cliff', hx: -5.8, hz: 0.5, yaw: -Math.PI * 0.5 },
  ];
  for (const c of occCases) {
    const hy = supportHeightAt(c.hx, c.hz, world);
    const hero = { x: c.hx, y: hy, z: c.hz };
    const ox = Math.sin(c.yaw) * cp;
    const oz = Math.cos(c.yaw) * cp;
    const sol = solveCameraArmOcclusion(hero, hero, ox, sy, oz, fp.eyeHeightOffset, fp.distLandscape, world, obstacles);
    assert.equal(sol.occluded, true, `${c.name} must detect occlusion`);
    assert.ok(sol.armDist < fp.distLandscape - 1.5, `${c.name} must pull camera closer (${sol.armDist.toFixed(2)}m)`);
    const rawPos = {
      x: hero.x + ox * sol.armDist,
      y: hero.y + sy * sol.armDist + fp.eyeHeightOffset + sol.extraLift,
      z: hero.z + oz * sol.armDist,
    };
    const safe = enforceCameraClearance(rawPos, hero, world, obstacles, CAMERA_COLLISION.safeClearance);
    const cl = evaluateCameraClearance(safe.x, safe.y, safe.z, world, obstacles);
    assert.ok(
      cl.minClearance >= CAMERA_COLLISION.minClearance,
      `${c.name} safe clearance ${cl.minClearance.toFixed(3)}m < 0.35m (${cl.source})`,
    );
  }

  // Stress test enforceCameraClearance on underground, inside-cliff, on-step, and above-water-surface positions
  const stressPts = [
    { x: 0, y: -1.0, z: 2.0 },
    { x: -11.2, y: 2.0, z: -1.2 },
    { x: 13.4, y: 2.2, z: -2.2 },
    { x: 4.9, y: 1.0, z: 5.7 },
    { x: 6.1, y: 0.5, z: -8.3 },
    { x: 0.25, y: 20.0, z: 6.0 },
  ];
  for (const pt of stressPts) {
    const safe = enforceCameraClearance(pt, sp, world, obstacles, CAMERA_COLLISION.safeClearance);
    const cl = evaluateCameraClearance(safe.x, safe.y, safe.z, world, obstacles);
    assert.ok(
      cl.minClearance >= CAMERA_COLLISION.minClearance,
      `stress point (${pt.x},${pt.y},${pt.z}) resolved clearance ${cl.minClearance.toFixed(3)}m < 0.35m (${cl.source})`,
    );
    assert.ok(
      safe.y <= CAMERA_COLLISION.maxCameraY + 1e-4,
      `stress point (${pt.x},${pt.y},${pt.z}) breached underwater camera ceiling: y=${safe.y.toFixed(3)} > ${CAMERA_COLLISION.maxCameraY}`,
    );
  }
});
