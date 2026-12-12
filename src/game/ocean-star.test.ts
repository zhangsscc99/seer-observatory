import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { OCEAN_STAR_HIGH_BASELINE, QUALITY_PRESETS } from '../render/quality.ts';
import {
  horizontalDistanceToBounds,
  OCEAN_STAR_STREAM_DEFAULTS,
  streamRetryDelay,
  type Bounds3,
} from './ocean-star-streaming.ts';
import {
  analyzeBiomeMetrics,
  analyzeOceanStarWalkability,
  applyDistanceDesaturation,
  BASELINE_FISH_COUNT,
  BIOME_IDS,
  BIOME_SPECS,
  biomeAt,
  biomeWeightsAt,
  buildCameraObstacles,
  buildOceanStarWorld,
  buildVolumetricGodRayLayout,
  CAMERA_COLLISION,
  cameraVolumeSignedDist,
  circularHueDiffDeg,
  clampRgb01Saturation,
  clampRgbHexSaturation,
  CORAL_PULSE_SPEC,
  coralBreathIntensityAt,
  countPlacementsInFrustum,
  enforceCameraClearance,
  estimateHeroScreenHeightFraction,
  evaluateAlgaeRibbonPos,
  evaluateCameraClearance,
  evaluateDistanceDesatFactor,
  evaluateFishLoopPos,
  evaluateFishScatterOffset,
  evaluateForegroundFraming,
  evaluateJellyfishPos,
  evaluateSmallFishPos,
  FISH_DEPTH_LAYERS,
  FOREGROUND_FRAME_SPECS,
  GOD_RAY_A46_SPEC,
  isSlopeWalkable,
  MATERIAL_CLASS_IDS,
  MATERIAL_SATURATION_CAPS,
  OCEAN_STAR,
  OCEAN_STAR_CAMERA_BASELINE,
  OCEAN_STAR_CAMERAS,
  OCEAN_STAR_COLOR_SPEC,
  OCEAN_STAR_MATERIAL_CLASSES,
  OceanStarWalker,
  overlapsCollider,
  REQUIRED_ANCHORS,
  rgb01ToHsv,
  rgbHexToHsv,
  rgbToHueDeg,
  rgbToLuma,
  SANDSTONE_TERRACE_SPEC,
  SANDSTONE_TERRACE_TIERS,
  sandstoneTerraceCenterU,
  SEABED_CURRENT_DIR,
  SEAGRASS_ZONE_IDS,
  solveCameraArmOcclusion,
  supportHeightAt,
  sweepCameraRayObstacles,
  terraceLocalToWorld,
  terrainHeightAt,
  terrainMaterialWeightsAt,
  WATER_DEPTH_BANDS,
  waterDepthBandAt,
  WORLD_EXPANSION_SPEC,
  worldToTerraceLocal,
  type OceanStarWorld,
} from './ocean-star.ts';
import { mulberry32 } from './rng.ts';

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

test('ocean-star streaming measures horizontal distance to the nearest point of a 48m AABB', () => {
  const bounds: Bounds3 = [-24, -2, -24, 24, 16, 24];
  assert.equal(horizontalDistanceToBounds(24, -24, bounds), 0);
  assert.equal(horizontalDistanceToBounds(27, -28, bounds), 5);
  assert.deepEqual(OCEAN_STAR_STREAM_DEFAULTS.radii.map(({ request, unload }) => [request, unload]), [
    [40, 48], [80, 92], [160, 184],
  ]);
  for (const { request, unload } of OCEAN_STAR_STREAM_DEFAULTS.radii) {
    assert.equal(horizontalDistanceToBounds(24 + request, 0, bounds), request);
    assert.equal(horizontalDistanceToBounds(0, -24 - unload, bounds), unload);
  }
  assert.equal(OCEAN_STAR_STREAM_DEFAULTS.unloadDelayMs, 2000);
  assert.deepEqual([1, 2, 3, 6, 7].map(streamRetryDelay), [1000, 2000, 4000, 32000, 32000]);
});

test('the streamed cave geometry uses the original UV asset and exact resident PBR maps', () => {
  const catalog = JSON.parse(readFileSync('src/render/assets/ocean-star/stream-catalog.json', 'utf8'));
  const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
  const glb = (file: string) => {
    const bytes = readFileSync(path.join('public/models', file));
    const end = bytes.readUInt32LE(12) + 20;
    const json = JSON.parse(bytes.toString('utf8', 20, end));
    const view = (index: number) => {
      const { byteOffset = 0, byteLength } = json.bufferViews[index];
      return bytes.subarray(end + 8 + byteOffset, end + 8 + byteOffset + byteLength);
    };
    const primitive = json.meshes[0].primitives[0];
    const images = json.images as { bufferView: number }[] | undefined;
    return { bytes, json, primitive, textureHashes: images?.map(({ bufferView }) => sha(view(bufferView))), view };
  };
  const original = glb('oceanstar/cave-crystal.glb');
  const coarse = glb(`oceanstar-stream/${catalog.caveCrystal.coarse.file}`);
  const fine = glb(`oceanstar-stream/${catalog.caveCrystal.detail.file}`);
  assert.deepEqual(coarse.textureHashes, original.textureHashes);
  assert.deepEqual(coarse.textureHashes, catalog.glbs['cave-crystal'].textures);
  const draco = 'KHR_draco_mesh_compression';
  assert.deepEqual(fine.view(fine.primitive.extensions[draco].bufferView), original.view(original.primitive.extensions[draco].bufferView));
  assert.equal(fine.textureHashes, undefined, 'fine geometry reuses the resident maps');
  assert.ok(coarse.primitive.attributes.TEXCOORD_0 !== undefined);
  assert.ok(catalog.caveCrystal.coarse.triangles < catalog.caveCrystal.detail.triangles);
  for (const [asset, descriptor] of [[coarse, catalog.caveCrystal.coarse], [fine, catalog.caveCrystal.detail]]) {
    assert.equal(asset.bytes.length, descriptor.bytes);
    assert.equal(sha(asset.bytes), descriptor.hash);
    assert.ok(asset.bytes.length <= OCEAN_STAR_STREAM_DEFAULTS.maxGeometryBytes);
  }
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
  const worldLayout = path.join(srcDir, 'game/space.ts');
  const legacyImportRe = /from\s+['"]([^'"]*(?:space|cabin|dock|ocean-deep|saltflat|magnetar)[^'"]*)['"]/i;
  const legacyBranchRe = /['"`](?:space|cabin|dock|ocean-deep|saltflat|magnetar)['"`]/;
  const legacyIdRe = /\b(?:cabin|dock|ocean-deep|saltflat|magnetar)\b/i;
  const offenders: string[] = [];
  for (const file of walkSourceFiles(srcDir)) {
    const text = readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const importPath = legacyImportRe.exec(line)?.[1];
      // The current Ocean Star layout module shares a filename with the removed scene.
      const legacyImport = importPath && path.resolve(path.dirname(file), importPath) !== worldLayout;
      if (legacyImport || legacyBranchRe.test(line) || legacyIdRe.test(line)) {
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

test('ocean-star true heightfield has walkable slope <= 50 deg and 4 blended terrain material layers', () => {
  assert.equal(OCEAN_STAR.maxWalkableSlopeDeg, 50.0, 'maxWalkableSlopeDeg must be 50° (A36)');
  assert.equal(OCEAN_STAR.maxStepHeight, 0.35, 'maxStepHeight auto-step must be 0.35m (A31/A35)');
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

test('camera sweep broad phase preserves sampled hits, ties and refinement', () => {
  const volumes = buildCameraObstacles(world);
  // Add a duplicate before the original to exercise ties in the input order.
  volumes.unshift({ ...volumes[0], id: 'first-in-order' });
  const rng = mulberry32(107);
  let hits = 0;
  let ties = 0;
  for (let ray = 0; ray < 512; ray++) {
    const target = ray % 4 === 0 ? volumes[0] : volumes[Math.floor(rng() * volumes.length)];
    const ax = target.x + rng() * 12 - 6;
    const az = target.z + rng() * 12 - 6;
    const ay = target.minY + rng() * (target.maxY - target.minY + 2) - 1;
    const bx = target.x + rng() * 2 - 1;
    const bz = target.z + rng() * 2 - 1;
    const by = target.minY + rng() * (target.maxY - target.minY);
    const steps = ray % 2 === 0 ? 20 : 36;
    const radius = 0.16 + rng() * 0.12;
    const includeProps = ray % 3 !== 0;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const start = Math.min(0.45, 0.45 / Math.hypot(dx, dy, dz));
    const sampleT = (step: number) => start + ((1 - start) * step) / steps;
    const distance = (t: number, volume: typeof target) => cameraVolumeSignedDist(ax + dx * t, ay + dy * t, az + dz * t, volume);
    let expected: ReturnType<typeof sweepCameraRayObstacles> = { hit: false, t: 1, volume: null };
    for (let step = 1; step <= steps; step++) {
      let hi = sampleT(step);
      const volume = volumes.find((entry) => (includeProps || entry.isCollider) && distance(hi, entry) < radius);
      if (!volume) continue;
      let lo = sampleT(step - 1);
      for (let i = 0; i < 5; i++) {
        const mid = (lo + hi) * 0.5;
        if (distance(mid, volume) < radius) hi = mid;
        else lo = mid;
      }
      expected = { hit: true, t: lo, volume };
      hits++;
      if (volume === volumes[0]) ties++;
      break;
    }
    assert.deepEqual(sweepCameraRayObstacles(ax, ay, az, bx, by, bz, volumes, { steps, radius, includeProps }), expected);
  }
  assert.ok(hits > 100 && ties > 0);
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

test('ocean-star expanded world delivers >= 4x walkable area, 3-tier near/mid/far geometry with decreasing density, and 8-sector proximity landmarks', () => {
  const minTargetArea = WORLD_EXPANSION_SPEC.baselineWalkableAreaM2 * WORLD_EXPANSION_SPEC.minExpansionFactor;
  assert.ok(
    report.walkableAreaM2 >= minTargetArea,
    `walkableAreaM2 ${report.walkableAreaM2.toFixed(1)} < 4x baseline (${minTargetArea} m²)`,
  );

  // Near / Mid / Far tiers must all contain real placements and taper in spatial density
  const counts = { near: 0, mid: 0, far: 0 };
  for (const p of world.placements) {
    counts[p.tier]++;
  }
  assert.ok(counts.near >= 150, `near tier count ${counts.near} < 150`);
  assert.ok(counts.mid >= 100, `mid tier count ${counts.mid} < 100`);
  assert.ok(counts.far >= 30, `far tier count ${counts.far} < 30`);

  const nearArea = Math.PI * WORLD_EXPANSION_SPEC.nearRadiusM ** 2;
  const midArea = Math.PI * (WORLD_EXPANSION_SPEC.midRadiusM ** 2 - WORLD_EXPANSION_SPEC.nearRadiusM ** 2);
  const farArea = Math.PI * (120 ** 2 - WORLD_EXPANSION_SPEC.midRadiusM ** 2);
  const nearDensity = counts.near / nearArea;
  const midDensity = counts.mid / midArea;
  const farDensity = counts.far / farArea;
  assert.ok(nearDensity > midDensity, `expected nearDensity (${nearDensity.toFixed(4)}) > midDensity (${midDensity.toFixed(4)})`);
  assert.ok(midDensity > farDensity && farDensity > 0, `expected midDensity (${midDensity.toFixed(4)}) > farDensity (${farDensity.toFixed(5)}) > 0`);

  // All 8 compass sectors must have explorable proximity-LOD landmarks with walkable approaches
  const sectors = new Set(world.proximityLandmarks.map((l) => l.sector));
  for (const dir of ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const) {
    assert.ok(sectors.has(dir), `missing proximity-LOD landmark in compass sector ${dir}`);
  }
  for (const lm of world.proximityLandmarks) {
    const y = supportHeightAt(lm.walkableApproach.x, lm.walkableApproach.z, world);
    assert.equal(
      overlapsCollider(lm.walkableApproach.x, lm.walkableApproach.z, y, OCEAN_STAR.playerRadius, world),
      false,
      `proximity landmark ${lm.id} walkableApproach overlaps collider`,
    );
  }

  // Expanded 240m terrain heightfield must extend continuously around all 8 directions without drop-offs
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const hMid = terrainHeightAt(Math.sin(ang) * 55, 6.0 + Math.cos(ang) * 55);
    const hFar = terrainHeightAt(Math.sin(ang) * 105, 6.0 + Math.cos(ang) * 105);
    assert.ok(hMid > 0.05 && hFar > 1.0, `terrain drop-off detected at dir ${i}: hMid=${hMid}, hFar=${hFar}`);
  }
});

test('MAP-PLAN §1: 4 biomes have >=20 deg hue diff, >=15 luma diff, distinct roughness/fog/light, and density order', () => {
  const biomeReport = analyzeBiomeMetrics(world, 0.5);

  // All 4 biomes exist, are walkable & reachable from spawn, and weights always normalize to 1
  for (const id of BIOME_IDS) {
    const spec = BIOME_SPECS[id];
    const m = biomeReport.biomes[id];
    assert.ok(m, `missing biome metrics for "${id}"`);
    assert.equal(m.reachable, true, `biome "${id}" waypoint must be reachable from spawn`);
    assert.ok(m.walkableAreaM2 >= 25, `biome "${id}" walkable area too small: ${m.walkableAreaM2}m²`);
    assert.equal(biomeAt(spec.waypoint.x, spec.waypoint.z), id, `waypoint for "${id}" must resolve to "${id}"`);

    const bw = biomeWeightsAt(spec.waypoint.x, spec.waypoint.z);
    const sum = bw.core + bw.north + bw.east + bw.south;
    assert.ok(Math.abs(sum - 1) < 1e-5, `biome weights at "${id}" do not sum to 1: ${sum}`);

    // Verified scatter density falls within configured target band
    assert.ok(
      m.scatterDensityPerM2 >= spec.targetDensityMin && m.scatterDensityPerM2 <= spec.targetDensityMax,
      `biome "${id}" scatter density ${m.scatterDensityPerM2}/m² outside [${spec.targetDensityMin}, ${spec.targetDensityMax}]`,
    );
  }

  // Pairwise primary hue diff >= 20 deg and luminance diff >= 15 across ALL 6 pairs
  for (let i = 0; i < BIOME_IDS.length; i++) {
    for (let j = i + 1; j < BIOME_IDS.length; j++) {
      const a = BIOME_SPECS[BIOME_IDS[i]];
      const b = BIOME_SPECS[BIOME_IDS[j]];
      const dh = circularHueDiffDeg(rgbToHueDeg(a.primaryColor), rgbToHueDeg(b.primaryColor));
      const dl = Math.abs(rgbToLuma(a.primaryColor) - rgbToLuma(b.primaryColor));
      assert.ok(dh >= 20, `biomes ${a.id} vs ${b.id} hue diff ${dh.toFixed(1)}° < 20°`);
      assert.ok(dl >= 15, `biomes ${a.id} vs ${b.id} luma diff ${dl.toFixed(1)} < 15`);
      assert.notEqual(a.fogColorHex, b.fogColorHex, `biomes ${a.id} vs ${b.id} share identical fog color`);
      assert.notEqual(a.groundRoughness, b.groundRoughness, `biomes ${a.id} vs ${b.id} share identical roughness`);
    }
  }
  assert.ok(biomeReport.minPairwiseHueDiffDeg >= 20, `minPairwiseHueDiffDeg ${biomeReport.minPairwiseHueDiffDeg} < 20`);
  assert.ok(biomeReport.minPairwiseLumaDiff >= 15, `minPairwiseLumaDiff ${biomeReport.minPairwiseLumaDiff} < 15`);

  // Strict density ordering: north (highest) > core (medium) > east (low) & south (low)
  const dNorth = biomeReport.biomes.north.scatterDensityPerM2;
  const dCore = biomeReport.biomes.core.scatterDensityPerM2;
  const dEast = biomeReport.biomes.east.scatterDensityPerM2;
  const dSouth = biomeReport.biomes.south.scatterDensityPerM2;
  assert.ok(dNorth > dCore, `north density ${dNorth} must exceed core density ${dCore}`);
  assert.ok(dCore > dEast, `core density ${dCore} must exceed east density ${dEast}`);
  assert.ok(dCore > dSouth, `core density ${dCore} must exceed south density ${dSouth}`);

  // Lighting & god-ray biome identity: core brightest, east darkest & largest god rays, south strongest wind ripples
  assert.ok(BIOME_SPECS.core.lightIntensity > BIOME_SPECS.south.lightIntensity);
  assert.ok(BIOME_SPECS.south.lightIntensity > BIOME_SPECS.north.lightIntensity);
  assert.ok(BIOME_SPECS.north.lightIntensity > BIOME_SPECS.east.lightIntensity);
  assert.ok(BIOME_SPECS.east.godRayBoost > BIOME_SPECS.core.godRayBoost * 1.5);
  assert.ok(BIOME_SPECS.south.sandRippleAmp > BIOME_SPECS.core.sandRippleAmp * 1.8);
});

test('MAP-PLAN §4: ecology has >=3 fish loops (with approach scatter), >=3 aligned seagrass bands, >=3 bubble sources (crevice+sand+ripples), 0.9-1.1 coral breath & depth bands', () => {
  const eco = world.ecology;

  // 1) Fish schools: >= 3 fixed closed loops with outward scatter when hero approaches
  assert.ok(eco.fishSchools.length >= 3, `fishSchools count ${eco.fishSchools.length} < 3`);
  for (const school of eco.fishSchools) {
    assert.ok(school.count >= 8, `fish school ${school.id} too small: ${school.count}`);
    const p0 = evaluateFishLoopPos(school, 0, 0);
    const period = (Math.PI * 2) / Math.abs(school.angularSpeed);
    const pLoop = evaluateFishLoopPos(school, 0, period);
    assert.ok(
      Math.hypot(pLoop.x - p0.x, pLoop.z - p0.z) < 0.05,
      `fish school ${school.id} must form a closed loop`,
    );
    // Hero far away -> zero scatter
    const farOff = evaluateFishScatterOffset(p0, { x: p0.x + 20, y: p0.y, z: p0.z + 20 }, school.scatterRadius, school.scatterStrength);
    assert.equal(Math.hypot(farOff.x, farOff.y, farOff.z), 0, 'fish should not scatter when hero is far');
    // Hero close -> strong outward + upward scatter
    const nearOff = evaluateFishScatterOffset(p0, { x: p0.x - 1.0, y: p0.y - 0.8, z: p0.z }, school.scatterRadius, school.scatterStrength);
    assert.ok(nearOff.x > 0.5 && nearOff.y > 0.1, `fish should scatter outward when hero approaches: ${JSON.stringify(nearOff)}`);
  }

  // 2) Seagrass: >= 3 flowing bands, all strictly aligned to SEABED_CURRENT_DIR
  assert.ok(eco.seagrassBands.length >= 3, `seagrassBands count ${eco.seagrassBands.length} < 3`);
  for (const band of eco.seagrassBands) {
    assert.ok(band.points.length >= 10, `seagrass band ${band.id} has too few points: ${band.points.length}`);
    assert.ok(
      Math.abs(band.flowDir.x - SEABED_CURRENT_DIR.x) < 1e-6 &&
        Math.abs(band.flowDir.z - SEABED_CURRENT_DIR.z) < 1e-6,
      `seagrass band ${band.id} flow direction diverges from SEABED_CURRENT_DIR`,
    );
    const tagged = world.placements.filter((p) => p.kind === 'seagrass-blade' && p.bandId === band.id);
    assert.equal(tagged.length, band.points.length, `seagrass placements for ${band.id} mismatch`);
  }

  // 3) Bubble sources: >= 3 groups bound to both reef crevices & seabed sand vents with ripples
  assert.ok(eco.bubbleSources.length >= 3, `bubbleSources count ${eco.bubbleSources.length} < 3`);
  const creviceSources = eco.bubbleSources.filter((s) => s.anchorType === 'reef-crevice');
  const sandSources = eco.bubbleSources.filter((s) => s.anchorType === 'sand-vent');
  assert.ok(creviceSources.length >= 3, `reef-crevice bubble sources ${creviceSources.length} < 3`);
  assert.ok(sandSources.length >= 3, `sand-vent bubble sources ${sandSources.length} < 3`);
  for (const src of eco.bubbleSources) {
    const gy = terrainHeightAt(src.x, src.z);
    assert.ok(src.y >= gy - 0.05 && src.y <= gy + 0.8, `bubble source ${src.id} y=${src.y} detached from terrain ${gy}`);
    assert.ok(src.rippleRadius >= 0.5 && src.ripplePeriodSec >= 1.5, `bubble source ${src.id} missing valid ripple spec`);
  }

  // 4) Coral breathing glow: slow cycle strictly bounded within [0.9, 1.1]
  assert.equal(eco.coralPulse.minIntensity, 0.9);
  assert.equal(eco.coralPulse.maxIntensity, 1.1);
  assert.ok(eco.coralPulse.periodSec >= 4.0, `coral breath period ${eco.coralPulse.periodSec}s too fast`);
  let minB = Infinity;
  let maxB = -Infinity;
  for (let i = 0; i <= 64; i++) {
    const t = (i / 64) * CORAL_PULSE_SPEC.periodSec;
    const v = coralBreathIntensityAt(t, 0, eco.coralPulse);
    assert.ok(v >= 0.9 - 1e-6 && v <= 1.1 + 1e-6, `coral breath ${v} outside [0.9, 1.1]`);
    if (v < minB) minB = v;
    if (v > maxB) maxB = v;
  }
  assert.ok(minB <= 0.905 && maxB >= 1.095, `coral breath did not span [0.9, 1.1]: [${minB}, ${maxB}]`);

  // 5) Water depth bands: shallow bright cyan -> deep ink blue (strictly decreasing luma)
  assert.ok(WATER_DEPTH_BANDS.length >= 4, `waterDepthBands ${WATER_DEPTH_BANDS.length} < 4`);
  assert.equal(waterDepthBandAt(14.0, 16.5).id, 'shallow');
  assert.equal(waterDepthBandAt(-2.0, 16.5).id, 'abyss');
  for (let i = 1; i < WATER_DEPTH_BANDS.length; i++) {
    const prevL = rgbToLuma(WATER_DEPTH_BANDS[i - 1].rgb);
    const curL = rgbToLuma(WATER_DEPTH_BANDS[i].rgb);
    assert.ok(prevL > curL + 20, `water depth band ${WATER_DEPTH_BANDS[i].id} luma ${curL} not darker than ${prevL}`);
  }
});

function makeSyntheticWorld(opts: {
  terrainHeight?: (x: number, z: number) => number;
  steps?: OceanStarWorld['steps'];
  colliders?: OceanStarWorld['colliders'];
}): OceanStarWorld {
  return {
    placements: [],
    colliders: opts.colliders ?? [],
    steps: opts.steps ?? [],
    anchors: world.anchors,
    spawn: { x: 0, y: 0, z: 2.0, heading: Math.PI },
    atmosphere: world.atmosphere,
    proximityLandmarks: [],
    ecology: world.ecology,
    biomes: world.biomes,
    terrainHeight: opts.terrainHeight ?? (() => 0),
  };
}

test('A36 walkable slope: 50° passable (straight, diagonal, zero slip on stop) and 55° blocked', () => {
  const dt = 1 / 60;
  assert.equal(isSlopeWalkable(50.0), true, '50° must be walkable');
  assert.equal(isSlopeWalkable(55.0), false, '55° must NOT be walkable');

  // 1) Exact 50° ramp starting at z = 0 ascending toward -Z
  const tan50 = Math.tan((50 * Math.PI) / 180);
  const w50 = makeSyntheticWorld({
    terrainHeight: (_x, z) => (z < 0 ? -z * tan50 : 0),
  });
  const walker50 = new OceanStarWalker({ x: 0, y: 0, z: 1.0, heading: Math.PI });
  // Walk straight up 50° slope for 2.0s
  for (let i = 0; i < 120; i++) {
    walker50.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, w50);
  }
  assert.ok(walker50.z < -2.0, `failed to climb 50° slope: z=${walker50.z.toFixed(2)}`);
  assert.ok(walker50.y > 2.5, `insufficient height gain on 50° slope: y=${walker50.y.toFixed(2)}`);
  assert.ok(
    Math.abs(walker50.y - supportHeightAt(walker50.x, walker50.z, w50)) <= 0.02,
    `walker drifted off 50° surface normal: y=${walker50.y} vs ground=${supportHeightAt(walker50.x, walker50.z, w50)}`,
  );
  assert.equal(walker50.grounded, true, 'walker must stay grounded on 50° slope');

  // Walk diagonally up 50° slope for 1.0s
  const diagStartX = walker50.x;
  const diagStartY = walker50.y;
  for (let i = 0; i < 60; i++) {
    walker50.update(dt, { moveX: 0.707, moveY: 0.707, run: false, camYaw: 0 }, w50);
  }
  assert.ok(walker50.x > diagStartX + 1.0, `diagonal 50° climb stalled in X: ${diagStartX} -> ${walker50.x}`);
  assert.ok(walker50.y > diagStartY + 1.0, `diagonal 50° climb stalled in Y: ${diagStartY} -> ${walker50.y}`);

  // Stand still on 50° slope for 1.5s: MUST NOT slide downhill!
  const stopX = walker50.x;
  const stopY = walker50.y;
  const stopZ = walker50.z;
  for (let i = 0; i < 90; i++) {
    walker50.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, w50);
  }
  assert.equal(walker50.x, stopX, `slid in X on 50° slope: ${stopX} -> ${walker50.x}`);
  assert.equal(walker50.z, stopZ, `slid in Z on 50° slope: ${stopZ} -> ${walker50.z}`);
  assert.ok(Math.abs(walker50.y - stopY) < 0.005, `slid in Y on 50° slope: ${stopY} -> ${walker50.y}`);

  // 2) Exact 55° ramp starting at z = 0 ascending toward -Z: MUST BE BLOCKED!
  const tan55 = Math.tan((55 * Math.PI) / 180);
  const w55 = makeSyntheticWorld({
    terrainHeight: (_x, z) => (z < 0 ? -z * tan55 : 0),
  });
  const walker55 = new OceanStarWalker({ x: 0, y: 0, z: 1.0, heading: Math.PI });
  for (let i = 0; i < 120; i++) {
    walker55.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0 }, w55);
  }
  assert.ok(
    walker55.y < 0.25 && walker55.z > -0.2,
    `55° slope must be unwalkable, but climbed to z=${walker55.z.toFixed(2)}, y=${walker55.y.toFixed(2)}`,
  );

  // Diagonal input against 55° slope: slides sideways along base contour without climbing > 50° slope
  const slideStartX = walker55.x;
  for (let i = 0; i < 60; i++) {
    walker55.update(dt, { moveX: 0.707, moveY: 0.707, run: false, camYaw: 0 }, w55);
  }
  assert.ok(walker55.x > slideStartX + 1.0, `failed to slide along 55° slope contour: dx=${(walker55.x - slideStartX).toFixed(2)}`);
  assert.ok(walker55.y < 0.25, `climbed 55° slope during diagonal slide: y=${walker55.y.toFixed(2)}`);
});

test('A31/A35 stairs bottom-to-top (>=2.5m climb), front-of-stairs 2s forward never stalls, smooth <=0.35m auto-step', () => {
  const dt = 1 / 60;
  // Walkable terrace steps in real world must all be <= 0.35m rise and reach >= 2.5m elevation
  const walkableTiers = SANDSTONE_TERRACE_TIERS.filter((t) => t.walkable);
  assert.ok(walkableTiers.length >= 10, `expected >= 10 walkable stair tiers, got ${walkableTiers.length}`);
  assert.ok(
    report.maxReachableY >= 3.0,
    `flood-fill maxReachableY ${report.maxReachableY.toFixed(2)}m < 3.0m (stairs summit unreachable!)`,
  );

  // Place walker directly in front of the bottom of the sandstone stairs and walk straight up to the summit!
  const startPt = terraceLocalToWorld(sandstoneTerraceCenterU(-0.8), -0.8);
  const summitPt = terraceLocalToWorld(sandstoneTerraceCenterU(11.4), 11.4);
  const startY = supportHeightAt(startPt.x, startPt.z, world);
  const w = new OceanStarWalker({ x: startPt.x, y: startY, z: startPt.z, heading: Math.PI });

  // 1) Hold forward directly in front of stairs for 2.0s (aiming up the staircase diagonal): MUST NOT stall!
  let maxStallSec = 0;
  let curStallSec = 0;
  let maxVisualStepDeltaY = 0;
  for (let f = 0; f < 120; f++) {
    const px = w.x;
    const pz = w.z;
    const toDx = summitPt.x - w.x;
    const toDz = summitPt.z - w.z;
    const aimYaw = Math.atan2(-toDx, -toDz);
    w.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: aimYaw, baseWalkSpeed: 2.15 }, world);
    const moved = Math.hypot(w.x - px, w.z - pz);
    if (moved < 0.004) {
      curStallSec += dt;
      if (curStallSec > maxStallSec) maxStallSec = curStallSec;
    } else {
      curStallSec = 0;
    }
    if (Math.abs(w.lastStepDeltaY) > maxVisualStepDeltaY) maxVisualStepDeltaY = Math.abs(w.lastStepDeltaY);
  }
  const dist2s = Math.hypot(w.x - startPt.x, w.z - startPt.z);
  assert.ok(dist2s >= 2.5, `stalled in front of stairs during 2s forward: dist=${dist2s.toFixed(2)}m`);
  assert.ok(w.y > startY + 0.5, `did not climb stairs during 2s forward: ${startY.toFixed(2)} -> ${w.y.toFixed(2)}`);
  assert.ok(maxStallSec <= 0.5, `stalled ${maxStallSec.toFixed(2)}s > 0.5s in front of stairs`);

  // 2) Continue walking all the way to the summit terrace (height gain >= 2.5m, zero >0.5s stall, smooth Y!)
  for (let f = 0; f < 420; f++) {
    const px = w.x;
    const pz = w.z;
    const toDx = summitPt.x - w.x;
    const toDz = summitPt.z - w.z;
    const rem = Math.hypot(toDx, toDz);
    if (rem < 0.35) break;
    const aimYaw = Math.atan2(-toDx, -toDz);
    w.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: aimYaw, baseWalkSpeed: 2.15 }, world);
    const moved = Math.hypot(w.x - px, w.z - pz);
    if (moved < 0.004) {
      curStallSec += dt;
      if (curStallSec > maxStallSec) maxStallSec = curStallSec;
    } else {
      curStallSec = 0;
    }
    if (Math.abs(w.lastStepDeltaY) > maxVisualStepDeltaY) maxVisualStepDeltaY = Math.abs(w.lastStepDeltaY);
  }
  // Settle a few frames on the summit
  for (let f = 0; f < 20; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, world);
  }
  const climbGain = w.y - startY;
  assert.ok(climbGain >= 2.5, `stair climb elevation gain ${climbGain.toFixed(2)}m < 2.5m (start=${startY.toFixed(2)}, top=${w.y.toFixed(2)})`);
  assert.ok(maxStallSec <= 0.5, `stalled ${maxStallSec.toFixed(2)}s > 0.5s during stair climb`);
  assert.ok(
    maxVisualStepDeltaY <= 0.14,
    `auto-step visual Y teleported ${maxVisualStepDeltaY.toFixed(3)}m in 1 frame (> 0.14m)`,
  );
  assert.ok(
    Math.abs(w.y - supportHeightAt(w.x, w.z, world)) <= 0.02,
    `summit standing y error > 2cm: y=${w.y.toFixed(3)} vs ground=${supportHeightAt(w.x, w.z, world).toFixed(3)}`,
  );

  // 3) Walk back down from summit to stair bottom smoothly (no >0.5s stall)
  let downStallSec = 0;
  let curDownStall = 0;
  for (let f = 0; f < 540; f++) {
    const px = w.x;
    const pz = w.z;
    const toDx = startPt.x - w.x;
    const toDz = startPt.z - w.z;
    if (Math.hypot(toDx, toDz) < 0.45) break;
    const aimYaw = Math.atan2(-toDx, -toDz);
    w.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: aimYaw, baseWalkSpeed: 2.15 }, world);
    const moved = Math.hypot(w.x - px, w.z - pz);
    if (moved < 0.004) {
      curDownStall += dt;
      if (curDownStall > downStallSec) downStallSec = curDownStall;
    } else {
      curDownStall = 0;
    }
  }
  for (let f = 0; f < 20; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, world);
  }
  assert.ok(w.y < startY + 0.5, `failed to descend stairs cleanly: y=${w.y.toFixed(2)} vs start=${startY.toFixed(2)}`);
  assert.ok(downStallSec <= 0.5, `stalled ${downStallSec.toFixed(2)}s > 0.5s descending stairs`);
});

test('A35+A37 high ledges via ascend-then-descend (0.48-0.58m), auto-step <=0.35m, capsule slides past small rocks', () => {
  const dt = 1 / 60;

  // 1) Auto-step succeeds on exact 0.35m step (smooth, not instant teleport), blocked on 0.48m on ground
  const wStep = makeSyntheticWorld({
    steps: [
      { id: 's-35', tag: 'terrace-step', cx: 0, cz: -1.5, halfX: 2.0, halfZ: 1.0, rotY: 0, topY: 0.35 },
      { id: 's-48', tag: 'terrace-step', cx: 6, cz: -1.5, halfX: 2.0, halfZ: 1.0, rotY: 0, topY: 0.48 },
      { id: 's-58', tag: 'terrace-step', cx: 12, cz: -1.5, halfX: 2.0, halfZ: 1.0, rotY: 0, topY: 0.58 },
    ],
  });

  // Auto-step 0.35m
  const autoW = new OceanStarWalker({ x: 0, y: 0, z: 0.2, heading: Math.PI });
  let maxAutoJumpY = 0;
  for (let i = 0; i < 60; i++) {
    autoW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, wStep);
    maxAutoJumpY = Math.max(maxAutoJumpY, Math.abs(autoW.lastStepDeltaY));
  }
  assert.ok(autoW.z < -0.6 && Math.abs(autoW.y - 0.35) <= 0.02, `failed 0.35m auto-step: z=${autoW.z.toFixed(2)}, y=${autoW.y.toFixed(3)}`);
  assert.ok(maxAutoJumpY < 0.14, `0.35m auto-step snapped vertically: maxΔY=${maxAutoJumpY.toFixed(3)}m`);

  // Ground walk cannot auto-step 0.48m without ascending
  const walk48 = new OceanStarWalker({ x: 6, y: 0, z: 0.2, heading: Math.PI });
  for (let i = 0; i < 45; i++) {
    walk48.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, wStep);
  }
  assert.ok(walk48.y < 0.05, `should not auto-step 0.48m ledge without ascending: y=${walk48.y.toFixed(3)}`);

  // Ascend over 0.48m AND 0.58m high ledges, then descend to land squarely on top (±2cm) and restore ground walk!
  for (const [label, x0, expectedY] of [
    ['0.48m ledge', 6, 0.48],
    ['0.58m ledge', 12, 0.58],
  ] as const) {
    const sw = new OceanStarWalker({ x: x0, y: 0, z: 0.2, heading: Math.PI });
    // Phase A: ascend while moving forward until clearly over the elevated ledge
    for (let f = 0; f < 50; f++) {
      sw.update(dt, { moveX: 0, moveY: 1, run: false, ascend: true, descend: false, camYaw: 0, baseWalkSpeed: 2.6 }, wStep);
      if (sw.z < -1.1 && sw.y > expectedY + 0.25) break;
    }
    assert.equal(sw.grounded, false, `${label}: walker should be swimming above ledge before descending`);
    assert.ok(sw.z < -0.7, `${label}: failed to swim horizontally over ledge: z=${sw.z.toFixed(2)}`);

    // Phase B: descend cleanly onto the elevated ledge surface
    let landedOnLedge = false;
    for (let f = 0; f < 90; f++) {
      sw.update(dt, { moveX: 0, moveY: 0, run: false, ascend: false, descend: true, camYaw: 0, baseWalkSpeed: 2.6 }, wStep);
      if (sw.grounded && sw.z < -0.5) {
        landedOnLedge = true;
        break;
      }
    }
    assert.equal(landedOnLedge, true, `failed to ascend+descend onto ${label}: pos=(${sw.x.toFixed(2)}, ${sw.y.toFixed(2)}, ${sw.z.toFixed(2)})`);
    assert.equal(sw.swimState, 'ground', `${label}: expected swimState='ground' after landing`);
    assert.ok(
      Math.abs(sw.y - expectedY) <= 0.02,
      `${label} landing y=${sw.y.toFixed(3)} !== ${expectedY} (±2cm)`,
    );
  }

  // 2) Capsule wall-slide around small standalone rock & diagonal wall (zero >0.5s stall!)
  const wRock = makeSyntheticWorld({
    colliders: [
      { kind: 'cylinder', id: 'small-rock', placementId: 'r1', x: 0, z: -1.5, radius: 0.65, minY: -0.5, maxY: 0.9 },
      { kind: 'box', id: 'diag-wall', placementId: 'w1', cx: 6, cz: -2.0, halfX: 2.5, halfZ: 0.4, rotY: 0.4, minY: -0.5, maxY: 4.0 },
    ],
  });
  // Walk straight into small rock: capsule slides cleanly around it instead of dead-locking!
  const rockW = new OceanStarWalker({ x: 0, y: 0, z: 0.5, heading: Math.PI });
  let maxRockStall = 0;
  let curRockStall = 0;
  for (let f = 0; f < 150; f++) {
    const px = rockW.x;
    const pz = rockW.z;
    rockW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, wRock);
    if (Math.hypot(rockW.x - px, rockW.z - pz) < 0.004) {
      curRockStall += dt;
      maxRockStall = Math.max(maxRockStall, curRockStall);
    } else {
      curRockStall = 0;
    }
  }
  assert.ok(rockW.z < -2.4, `stuck on small rock: final pos=(${rockW.x.toFixed(2)}, ${rockW.z.toFixed(2)})`);
  assert.ok(maxRockStall <= 0.5, `stalled ${maxRockStall.toFixed(2)}s > 0.5s on small rock`);

  // Walk into angled wall (23°): slides smoothly along wall instead of freezing!
  const wallW = new OceanStarWalker({ x: 6, y: 0, z: 0.0, heading: Math.PI });
  let wallSlideDist = 0;
  for (let f = 0; f < 120; f++) {
    const px = wallW.x;
    const pz = wallW.z;
    wallW.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, wRock);
    wallSlideDist += Math.hypot(wallW.x - px, wallW.z - pz);
  }
  assert.ok(wallSlideDist >= 2.2, `failed to slide along angled wall: dist=${wallSlideDist.toFixed(2)}m`);
  assert.ok(Math.abs(wallW.x - 6) >= 0.8, `did not slide laterally along wall: x=${wallW.x.toFixed(2)}`);
});

test('A38 ②③⑦ material class presets are pairwise distinct and postprocess/value-hierarchy wiring is intact', () => {
  assert.deepEqual([...MATERIAL_CLASS_IDS], ['coral', 'shell', 'rock', 'sand', 'seagrass']);
  const classes = MATERIAL_CLASS_IDS.map((id) => OCEAN_STAR_MATERIAL_CLASSES[id]);

  // Every material class must own strictly distinct roughness, metalness, rimStrength, rimPower & specStrength
  assert.equal(new Set(classes.map((c) => c.roughness)).size, 5, 'roughness must differ across all 5 classes');
  assert.equal(new Set(classes.map((c) => c.metalness)).size, 5, 'metalness must differ across all 5 classes');
  assert.equal(new Set(classes.map((c) => c.rimStrength)).size, 5, 'rimStrength must differ across all 5 classes');
  assert.equal(new Set(classes.map((c) => c.rimPower)).size, 5, 'rimPower must differ across all 5 classes');
  assert.equal(new Set(classes.map((c) => c.specStrength)).size, 5, 'specStrength must differ across all 5 classes');

  // Verify each class signature optical profile (A38 ③)
  const { coral, shell, rock, sand, seagrass } = OCEAN_STAR_MATERIAL_CLASSES;
  assert.ok(coral.roughness >= 0.75 && coral.subsurfaceStrength >= 0.3, 'coral must be matte + subsurface translucent');
  assert.ok(
    shell.roughness <= 0.25 && shell.iridescenceStrength >= 0.4 && shell.metalness > rock.metalness,
    'shell must be iridescent + low roughness',
  );
  assert.ok(
    rock.roughness >= 0.85 && rock.creviceAoStrength >= 0.55,
    'rock must be high roughness + strong crevice AO',
  );
  assert.ok(
    sand.grainStrength >= 0.18 && sand.wetSpecStrength >= 0.35,
    'sand must have quartz grain sparkle + wet-zone specular',
  );
  assert.ok(
    seagrass.doubleSided === true && seagrass.translucencyStrength >= 0.45,
    'seagrass must be double-sided + translucent',
  );

  // Verify render-layer wiring in materials.ts, glb-loader.ts & postprocess.ts
  const root = process.cwd();
  const matSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/materials.ts'), 'utf8');
  const glbSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/glb-loader.ts'), 'utf8');
  const postSrc = readFileSync(path.resolve(root, 'src/render/postprocess.ts'), 'utf8');

  assert.ok(matSrc.includes('export const MATERIAL_CLASS_PRESETS'), 'materials.ts must export MATERIAL_CLASS_PRESETS');
  assert.ok(matSrc.includes('fgFrameRock') && matSrc.includes('fgFrameSeagrass'), 'materials.ts must define darkened foreground framing materials');
  assert.ok(matSrc.includes('uSubsurfaceStr') && matSrc.includes('uIridescenceStr') && matSrc.includes('uTranslucencyStr'), 'materials.ts must render SSS, iridescence, and double-sided translucency');
  assert.ok(glbSrc.includes('MATERIAL_CLASS_PRESETS') && glbSrc.includes('GLB_MATERIAL_CLASS_MAP'), 'glb-loader.ts must classify GLB materials via MATERIAL_CLASS_PRESETS');
  assert.ok(postSrc.includes('VIGNETTE_STRENGTH = 0.08'), 'postprocess.ts must configure 8% vignette');
  assert.ok(
    postSrc.includes('uDofQuality') && postSrc.includes('computeCoc') &&
      postSrc.includes('nearCoc') && postSrc.includes('farCoc') && postSrc.includes('depthWeight'),
    'postprocess.ts must implement depth-aware near/far DOF',
  );
  assert.ok(postSrc.includes('OceanStarColorGradeShader') && postSrc.includes('splitTint'),
    'postprocess.ts must implement cyan-violet shadow / warm highlight split-toning');
});

test('A39/A40/A45 color & saturation discipline: vivid clean REF6 band (1.00-1.12x), per-category caps, 8%/20m monotonic distance desat, emissive x0.7, bloom & warm-gold/cool-blue lighting', () => {
  // 1) A45 Global saturation band [1.00, 1.12] x REF6 & anti-neon high-saturation pixel area <= 2%
  assert.ok(
    OCEAN_STAR_COLOR_SPEC.globalMedianSatRatioMin >= 1.0 &&
      OCEAN_STAR_COLOR_SPEC.globalMedianSatRatioMax <= 1.12,
    `globalMedianSatRatio band [${OCEAN_STAR_COLOR_SPEC.globalMedianSatRatioMin}, ${OCEAN_STAR_COLOR_SPEC.globalMedianSatRatioMax}] outside [1.00, 1.12]`,
  );
  assert.equal(OCEAN_STAR_COLOR_SPEC.meanLumaMin, 135);
  assert.equal(OCEAN_STAR_COLOR_SPEC.meanLumaMax, 155);
  assert.ok(OCEAN_STAR_COLOR_SPEC.darkFracMax <= 0.015, `darkFracMax ${OCEAN_STAR_COLOR_SPEC.darkFracMax} > 0.015`);
  assert.ok(OCEAN_STAR_COLOR_SPEC.top1PctLumaMax <= 250, `top1PctLumaMax ${OCEAN_STAR_COLOR_SPEC.top1PctLumaMax} > 250`);
  assert.equal(OCEAN_STAR_COLOR_SPEC.highSatThreshold, 0.85);
  assert.ok(
    OCEAN_STAR_COLOR_SPEC.highSatMaxAreaFrac <= 0.02,
    `highSatMaxAreaFrac ${OCEAN_STAR_COLOR_SPEC.highSatMaxAreaFrac} > 0.02`,
  );

  // 2) Per-category material saturation caps (A45 restored clean vivid caps, well below 0.85 neon)
  assert.ok(MATERIAL_SATURATION_CAPS.coral <= 0.64, `coral cap ${MATERIAL_SATURATION_CAPS.coral} > 0.64`);
  assert.ok(MATERIAL_SATURATION_CAPS.rock <= 0.46, `rock cap ${MATERIAL_SATURATION_CAPS.rock} > 0.46`);
  assert.ok(MATERIAL_SATURATION_CAPS.sand <= 0.42, `sand cap ${MATERIAL_SATURATION_CAPS.sand} > 0.42`);
  assert.ok(MATERIAL_SATURATION_CAPS.seagrass <= 0.56, `seagrass cap ${MATERIAL_SATURATION_CAPS.seagrass} > 0.56`);

  // Verify clampRgb01Saturation & clampRgbHexSaturation preserve hue/luma and strictly enforce every category cap
  const toxicSamples = [0xff00ff, 0x00ffff, 0xff5500, 0x22ff22, 0x1144ff, 0xff22aa];
  for (const [cat, cap] of Object.entries(MATERIAL_SATURATION_CAPS)) {
    for (const hex of toxicSamples) {
      const clampedHex = clampRgbHexSaturation(hex, cap);
      const hsv = rgbHexToHsv(clampedHex);
      assert.ok(
        hsv.s <= cap + 1e-4,
        `${cat} hex clamp failed for #${hex.toString(16)}: sat=${hsv.s.toFixed(4)} > ${cap}`,
      );
      const origHsv = rgbHexToHsv(hex);
      assert.ok(
        circularHueDiffDeg(origHsv.h, hsv.h) <= 2.5,
        `${cat} hex clamp drifted hue too much: ${origHsv.h.toFixed(1)}° -> ${hsv.h.toFixed(1)}°`,
      );
    }
    const [cr, cg, cb] = clampRgb01Saturation(0.92, 0.12, 0.84, cap);
    const clampedHsv = rgb01ToHsv(cr, cg, cb);
    assert.ok(Math.abs(clampedHsv.s - cap) < 1e-4, `${cat} exact float clamp ${clampedHsv.s} !== ${cap}`);
    const origLuma = 0.2126 * 0.92 + 0.7152 * 0.12 + 0.0722 * 0.84;
    const newLuma = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
    assert.ok(Math.abs(origLuma - newLuma) < 1e-4, `${cat} clamp altered luma: ${origLuma} -> ${newLuma}`);
  }

  // 3) Distance desaturation: 8% per 20m toward fog color, strictly monotonic with distance
  assert.equal(OCEAN_STAR_COLOR_SPEC.distanceDesat.stepMeters, 20);
  assert.equal(OCEAN_STAR_COLOR_SPEC.distanceDesat.ratePerStep, 0.08);
  assert.equal(evaluateDistanceDesatFactor(0), 0);
  assert.ok(
    Math.abs(evaluateDistanceDesatFactor(20) - 0.08) < 1e-6,
    `20m desat expected 0.08, got ${evaluateDistanceDesatFactor(20)}`,
  );
  const dists = [0, 20, 40, 60, 80, 100, 140];
  let prevDesat = -1;
  let prevSat = 1.0;
  const fogRgb: [number, number, number] = [0x5c / 255, 0x74 / 255, 0x8c / 255];
  const nearCoralRgb: [number, number, number] = [0xdc / 255, 0xa2 / 255, 0x72 / 255];
  for (const d of dists) {
    const f = evaluateDistanceDesatFactor(d);
    assert.ok(f > prevDesat, `distance desat factor not strictly increasing at ${d}m: ${f} <= ${prevDesat}`);
    prevDesat = f;
    const out = applyDistanceDesaturation(nearCoralRgb, fogRgb, d);
    const outSat = rgb01ToHsv(out[0], out[1], out[2]).s;
    assert.ok(outSat < prevSat, `desaturated coral sat not strictly decreasing at ${d}m: ${outSat} >= ${prevSat}`);
    prevSat = outSat;
  }

  // 4) Emissive x0.7, raised bloom threshold (>1.05), lowered bloom strength (<0.14)
  assert.ok(
    Math.abs(OCEAN_STAR_COLOR_SPEC.emissiveScale - 0.7) < 1e-6,
    `emissiveScale expected 0.7, got ${OCEAN_STAR_COLOR_SPEC.emissiveScale}`,
  );
  assert.ok(
    OCEAN_STAR_COLOR_SPEC.bloom.threshold >= 1.20,
    `bloom threshold ${OCEAN_STAR_COLOR_SPEC.bloom.threshold} not raised >= 1.20`,
  );
  assert.ok(
    OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh <= 0.10 && OCEAN_STAR_COLOR_SPEC.bloom.strengthMedium <= 0.08,
    `bloom strength not lowered: high=${OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh}, med=${OCEAN_STAR_COLOR_SPEC.bloom.strengthMedium}`,
  );

  // 5) Low-saturation warm-gold key light + low-saturation cool-blue fill/shadow lighting
  const sunHsv = rgbHexToHsv(OCEAN_STAR_COLOR_SPEC.lighting.sunColorHex);
  const hemiSkyHsv = rgbHexToHsv(OCEAN_STAR_COLOR_SPEC.lighting.hemiSkyHex);
  const hemiGroundHsv = rgbHexToHsv(OCEAN_STAR_COLOR_SPEC.lighting.hemiGroundHex);
  const scatterHsv = rgbHexToHsv(OCEAN_STAR_COLOR_SPEC.lighting.scatterFillHex);
  assert.ok(
    sunHsv.h >= 25 && sunHsv.h <= 58 && sunHsv.s > 0.05 && sunHsv.s <= OCEAN_STAR_COLOR_SPEC.lighting.maxKeySat,
    `warm-gold key light out of low-sat warm band: hue=${sunHsv.h.toFixed(1)}°, sat=${sunHsv.s.toFixed(3)}`,
  );
  for (const [label, hsv] of [
    ['hemiSky', hemiSkyHsv],
    ['hemiGround', hemiGroundHsv],
    ['scatterFill', scatterHsv],
  ] as const) {
    assert.ok(
      hsv.h >= 190 && hsv.h <= 235 && hsv.s <= OCEAN_STAR_COLOR_SPEC.lighting.maxCoolLightSat,
      `${label} cool-blue light out of low-sat cool band: hue=${hsv.h.toFixed(1)}°, sat=${hsv.s.toFixed(3)}`,
    );
  }

  // 6) Verify material-layer shader clamp, distance desaturation & bloom wiring in rendering modules
  const matsSrc = readFileSync(path.resolve('src/render/assets/ocean-star/materials.ts'), 'utf8');
  const glbSrc = readFileSync(path.resolve('src/render/assets/ocean-star/glb-loader.ts'), 'utf8');
  const fogSrc = readFileSync(path.resolve('src/render/assets/ocean-star/fogRig.ts'), 'utf8');
  const postSrc = readFileSync(path.resolve('src/render/postprocess.ts'), 'utf8');
  assert.ok(fogSrc.includes('osClampSrgbSaturation'), 'fogRig.ts must export osClampSrgbSaturation GLSL helper');
  assert.ok(fogSrc.includes('osDesatAmt'), 'fogRig.ts must apply 8%/20m distance desaturation in GLSL');
  assert.ok(matsSrc.includes('osClampSrgbSaturation') && matsSrc.includes('uSandMaxSat'), 'materials.ts must enforce per-category shader clamp');
  assert.ok(glbSrc.includes('osClampSrgbSaturation') && glbSrc.includes('OCEAN_STAR_COLOR_SPEC.emissiveScale'), 'glb-loader.ts must clamp saturation & scale emissive x0.7');
  assert.ok(postSrc.includes('OceanStarColorGradeShader') && postSrc.includes('OCEAN_STAR_COLOR_SPEC.bloom.threshold'), 'postprocess.ts must wire ColorGradePass & A40 bloom spec');
});

test('A39/A27/A38 golden underwater sunlight, warm godrays, soft PCF shadows, and measure-look assertions are wired', () => {
  const root = process.cwd();
  const oceanStarSrc = readFileSync(path.resolve(root, 'src/render/ocean-star.ts'), 'utf8');
  const materialsSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/materials.ts'), 'utf8');
  const measureLookSrc = readFileSync(path.resolve(root, 'scripts/measure-look.mjs'), 'utf8');

  // 1) Main directional light uses warm gold within #ffb85c..#ffcf8f (R=255, G in 184..207, B in 92..143)
  const sunHexMatch = oceanStarSrc.match(/new THREE\.DirectionalLight\(0x([0-9a-fA-F]{6})/);
  assert.ok(sunHexMatch, 'expected main DirectionalLight hex color in src/render/ocean-star.ts');
  const sunHex = parseInt(sunHexMatch[1], 16);
  const sR = (sunHex >> 16) & 0xff;
  const sG = (sunHex >> 8) & 0xff;
  const sB = sunHex & 0xff;
  assert.equal(sR, 0xff, `main sun light red channel expected 0xff, got 0x${sR.toString(16)}`);
  assert.ok(sG >= 0xb8 && sG <= 0xcf, `main sun light green channel 0x${sG.toString(16)} outside #ffb85c..#ffcf8f`);
  assert.ok(sB >= 0x5c && sB <= 0x8f, `main sun light blue channel 0x${sB.toString(16)} outside #ffb85c..#ffcf8f`);

  // 2) PCF filtering with the authored softened shadow radius
  assert.ok(oceanStarSrc.includes('THREE.PCFShadowMap'), 'expected PCF shadow filtering');
  assert.ok(OCEAN_STAR_HIGH_BASELINE.shadow.radius >= 3.0, 'expected baseline soft shadow radius >= 3.0');

  // 3) Volumetric godrays use warm gold colors (R > B, not pure cyan/white)
  const grSurfMatch = materialsSrc.match(/uColorSurface:\s*\{\s*value:\s*new THREE\.Color\(0x([0-9a-fA-F]{6})\)/);
  const grDeepMatch = materialsSrc.match(/uColorDeep:\s*\{\s*value:\s*new THREE\.Color\(0x([0-9a-fA-F]{6})\)/);
  assert.ok(grSurfMatch && grDeepMatch, 'expected godray uColorSurface and uColorDeep hex colors');
  for (const [name, hexStr] of [
    ['uColorSurface', grSurfMatch[1]],
    ['uColorDeep', grDeepMatch[1]],
  ] as const) {
    const c = parseInt(hexStr, 16);
    const r = (c >> 16) & 0xff;
    const b = c & 0xff;
    assert.ok(r / Math.max(1, b) >= 1.5, `godray ${name} (0x${hexStr}) should be warm gold (R/B >= 1.5)`);
  }

  // 4) measure-look.mjs enforces all 5 golden sunlight & colorimetric assertions
  assert.ok(measureLookSrc.includes('godRayRB >= 1.15'), 'measure-look missing godRay R/B >= 1.15 assertion');
  assert.ok(measureLookSrc.includes('shadowBR >= 1.1'), 'measure-look missing shadow B/R >= 1.10 assertion');
  assert.ok(measureLookSrc.includes('sunMetrics.monotonic'), 'measure-look missing vertical monotonic brightness assertion');
  assert.ok(measureLookSrc.includes('cmp.satPass') && measureLookSrc.includes('cmp.huePass'), 'measure-look missing sat/hue gate');
});

test('A38 ④ underwater life: 3 fish depth layers with >=2x baseline count, drifting jellyfish, schooling small fish, 3 seagrass zones & algae ribbons with phase offsets', () => {
  const eco = world.ecology;

  // 1) Fish schools: 3 distinct depth layers (shallow/mid/deep) and total >= 2x original baseline (44 -> >= 88)
  const layersPresent = new Set(eco.fishSchools.map((s) => s.depthLayer));
  assert.equal(layersPresent.size, 3, `expected 3 fish depth layers, got ${layersPresent.size}`);
  for (const layer of FISH_DEPTH_LAYERS) {
    assert.ok(layersPresent.has(layer), `missing fish depth layer "${layer}"`);
  }
  const totalFish = eco.fishSchools.reduce((acc, s) => acc + s.count, 0);
  assert.ok(
    totalFish >= BASELINE_FISH_COUNT * 2,
    `fish total ${totalFish} must be >= 2x baseline (${BASELINE_FISH_COUNT * 2})`,
  );
  // Distinct phase offsets across schools
  const fishPhases = new Set(eco.fishSchools.map((s) => s.phaseOffset));
  assert.equal(fishPhases.size, eco.fishSchools.length, 'each fish school must have a distinct phaseOffset');

  // 2) Drifting jellyfish with animated motion & distinct phases
  assert.ok(eco.jellyfish.length >= 12, `jellyfish count ${eco.jellyfish.length} < 12`);
  const jPhases = new Set(eco.jellyfish.map((j) => Number(j.phase.toFixed(3))));
  assert.equal(jPhases.size, eco.jellyfish.length, 'jellyfish must have distinct phases');
  const j0 = evaluateJellyfishPos(eco.jellyfish[0], 0);
  const j1 = evaluateJellyfishPos(eco.jellyfish[0], 1.1);
  assert.ok(Math.hypot(j1.x - j0.x, j1.y - j0.y, j1.z - j0.z) > 0.08, 'jellyfish must animate/drift over time');

  // 3) Schooling small fish / fry with animated motion
  assert.ok(eco.smallFishShoals.length >= 4, `smallFishShoals ${eco.smallFishShoals.length} < 4`);
  const smallTotal = eco.smallFishShoals.reduce((acc, s) => acc + s.count, 0);
  assert.ok(smallTotal >= 60, `small fish total ${smallTotal} < 60`);
  const sf0 = evaluateSmallFishPos(eco.smallFishShoals[0], 0, 0);
  const sf1 = evaluateSmallFishPos(eco.smallFishShoals[0], 0, 1.0);
  assert.ok(Math.hypot(sf1.x - sf0.x, sf1.z - sf0.z) > 0.25, 'small fish must swim along shoal loop');

  // 4) Seagrass zonation across 3 ecological zones with distinct phase offsets
  const sgZones = new Set(eco.seagrassBands.map((b) => b.zone));
  assert.equal(sgZones.size, SEAGRASS_ZONE_IDS.length, `expected 3 seagrass zones, got ${sgZones.size}`);
  const sgPhases = new Set(eco.seagrassBands.map((b) => b.phaseOffset));
  assert.equal(sgPhases.size, eco.seagrassBands.length, 'seagrass bands must have distinct phase offsets');

  // 5) Suspended algae ribbons with staggered phases & drift motion
  assert.ok(eco.algaeRibbons.length >= 24, `algaeRibbons count ${eco.algaeRibbons.length} < 24`);
  const ar0 = evaluateAlgaeRibbonPos(eco.algaeRibbons[0], 0);
  const ar1 = evaluateAlgaeRibbonPos(eco.algaeRibbons[0], 1.2);
  assert.ok(Math.hypot(ar1.x - ar0.x, ar1.y - ar0.y, ar1.z - ar0.z) > 0.05, 'algae ribbons must drift/undulate over time');
});

test('A38 ⑤+⑥ water reflection shaders & camera framing (height lowered 0.3–0.5m, narrower FOV, foreground frame in FOV & non-blocking hero)', () => {
  const matSrc = readFileSync(path.resolve(process.cwd(), 'src/render/assets/ocean-star/materials.ts'), 'utf8');
  const renderSrc = readFileSync(path.resolve(process.cwd(), 'src/render/ocean-star.ts'), 'utf8');

  // Water reflection layer + 3-stage shore transition + shoreline foam wired
  assert.ok(matSrc.includes('uSceneReflectionMap'), 'water reflection texture uniform missing');
  assert.ok(matSrc.includes('waterTransition') && matSrc.includes('hasShorelineFoam'), '3-stage shore transition & foam metadata missing');
  assert.ok(matSrc.includes('stageWetSand') && matSrc.includes('stageShallow') && matSrc.includes('stageDeep'), '3-stage wet-sand/shallow/deep shader bands missing');
  assert.ok(matSrc.includes('foamBandMask'), 'shoreline foam band shader missing');
  assert.ok(renderSrc.includes('renderWaterReflection') && renderSrc.includes('measureWaterReflectionPixels'), 'live planar reflection pass & pixel probe missing');

  // Default camera lowered by 0.3–0.5m & FOV slightly narrowed in BOTH landscape and portrait
  const fp = OCEAN_STAR_CAMERAS.freePlay;
  const base = OCEAN_STAR_CAMERA_BASELINE;
  const landBaseY = world.spawn.y + base.eyeHeightOffset + Math.sin(base.defaultPitch) * base.distLandscape;
  const landNewY = world.spawn.y + fp.eyeHeightOffset + Math.sin(fp.defaultPitch) * fp.distLandscape;
  const landDrop = landBaseY - landNewY;
  assert.ok(landDrop >= 0.30 && landDrop <= 0.50, `landscape default cam height drop ${landDrop.toFixed(3)}m outside 0.30..0.50m`);

  const portBaseY = world.spawn.y + base.eyeHeightOffset + Math.sin(base.defaultPitch) * base.distPortrait;
  const portNewY = world.spawn.y + fp.eyeHeightOffset + Math.sin(fp.defaultPitch) * fp.distPortrait;
  const portDrop = portBaseY - portNewY;
  assert.ok(portDrop >= 0.30 && portDrop <= 0.50, `portrait default cam height drop ${portDrop.toFixed(3)}m outside 0.30..0.50m`);

  assert.ok(fp.fovLandscape < base.fovLandscape, `landscape FOV ${fp.fovLandscape} not narrowed below ${base.fovLandscape}`);
  assert.ok(fp.fovPortrait < base.fovPortrait, `portrait FOV ${fp.fovPortrait} not narrowed below ${base.fovPortrait}`);

  // Foreground framing rock+coral in FOV, in front of hero, does NOT block hero, sightline aligned to orange-coral
  assert.ok(FOREGROUND_FRAME_SPECS.length >= 1, 'FOREGROUND_FRAME_SPECS missing');
  const camPos = {
    x: world.spawn.x,
    y: landNewY,
    z: world.spawn.z + Math.cos(fp.defaultPitch) * fp.distLandscape,
  };
  const camLook = {
    x: world.spawn.x,
    y: world.spawn.y + fp.lookHeightOffset,
    z: world.spawn.z - fp.lookAheadDist,
  };
  const framing = evaluateForegroundFraming(camPos, camLook, fp.fovLandscape, 16 / 9, world.spawn, world);
  assert.equal(framing.inFov, true, `foreground frame must be visible in FOV: ${JSON.stringify(framing)}`);
  assert.equal(framing.isForeground, true, `foreground frame must sit in front of hero: ${JSON.stringify(framing)}`);
  assert.equal(framing.blocksHero, false, `foreground frame must not block hero: ${JSON.stringify(framing)}`);
  assert.equal(framing.heroOverlap, false, `foreground frame must not overlap hero AABB: ${JSON.stringify(framing)}`);
  assert.equal(framing.sightlineAlignedToLandmark, true, `sightline must point to orange-coral: ${JSON.stringify(framing)}`);
});

test('Quality review #01/#02/#03/#04/#06/#10 + A44: multi-scale sand ripples, Voronoi caustics, coral SSS, shell iridescence, zero voxel stripes, 6 hi-poly GLBs, 2048 shadows & SSAO', () => {
  const root = process.cwd();
  const matSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/materials.ts'), 'utf8');
  const glbSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/glb-loader.ts'), 'utf8');
  const lmSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/landmarks.ts'), 'utf8');
  const postSrc = readFileSync(path.resolve(root, 'src/render/postprocess.ts'), 'utf8');
  const shadowSrc = readFileSync(path.resolve(root, 'src/render/ocean-star-shadows.ts'), 'utf8');

  // #01 Multi-scale sand ripples (>=3 scales, non-single-sine, domain-warped) + rock-foot skirt blend
  assert.ok(
    matSrc.includes('scaleCount: 3') &&
      matSrc.includes('singleSine: false') &&
      matSrc.includes('domainWarped: true') &&
      matSrc.includes('macroDune') &&
      matSrc.includes('mesoRipple') &&
      matSrc.includes('microRipple'),
    'materials.ts must implement >=3-scale domain-warped non-single-sine sand ripples',
  );
  assert.ok(matSrc.includes('skirtBlend'), 'materials.ts rock shader must include seabed skirt transition blend');

  // #02 Sandstone terrace interlocking block masonry with staggered mortar joints & moss crevices
  assert.ok(
    lmSrc.includes('evalStoneBlock') && lmSrc.includes('mortarRecess') && lmSrc.includes('mossCrevice'),
    'landmarks.ts sandstone terrace must generate interlocking stone blocks with mortar joints & moss crevices',
  );

  // #03 Zero quantized voxel stripes (osHash21(floor(...))) and zero fwidth(osGeomN) low-poly creases
  assert.equal(
    glbSrc.includes('osHash21(floor('),
    false,
    'glb-loader.ts must not contain quantized osHash21(floor(...)) voxel stripes',
  );
  assert.equal(
    matSrc.includes('osHash21(floor('),
    false,
    'materials.ts must not contain quantized osHash21(floor(...)) voxel stripes',
  );
  assert.equal(
    glbSrc.includes('fwidth(osGeomN)'),
    false,
    'glb-loader.ts must not highlight low-poly triangle edges with fwidth(osGeomN)',
  );

  // #04 Coral view-dependent SSS + seashell thin-film iridescence parameters
  assert.ok(
    glbSrc.includes('subsurfaceScattering') &&
      glbSrc.includes('viewDependent: true') &&
      glbSrc.includes('dot(osViewDirW, -sssHalf)'),
    'glb-loader.ts must implement view-dependent coral subsurface scattering',
  );
  assert.ok(
    glbSrc.includes('iridescenceStrength') &&
      glbSrc.includes('iridescenceIor') &&
      glbSrc.includes('iridescenceThicknessNm') &&
      glbSrc.includes('iridSpectrum'),
    'glb-loader.ts must configure thin-film iridescence parameters on seashells',
  );

  // #06 1024px periodic Voronoi filament caustics with RGB dispersion & anti-blowout cap
  assert.ok(
    matSrc.includes("type: 'voronoi-filament'") &&
      matSrc.includes('worleyEdge') &&
      matSrc.includes('const size = 1024;') &&
      matSrc.includes('min(0.85,'),
    'materials.ts must implement 1024px Voronoi filament caustics with <=0.85 boost clamp',
  );

  // A44 quality-first: >= 2048 (4096 high / 2048 medium) shadow map & SSAO pass wired
  assert.ok(postSrc.includes('SceneAndSSAOPass'), 'postprocess.ts must wire the SSAO pass');
  assert.equal(QUALITY_PRESETS.high.ssaoScale, 1);
  assert.equal(QUALITY_PRESETS.high.shadow.mapSize, 4096);
  assert.ok(QUALITY_PRESETS.medium.shadow.mapSize >= 2048);
  // Depth-guided SSAO and the two shadow tiers used by surface lighting and light shafts.
  assert.ok(
    postSrc.includes('SceneAndSSAOPass') && postSrc.includes('guidedTap') &&
      shadowSrc.includes('nearView') && shadowSrc.includes('farView') &&
      matSrc.includes('farShadowWeight'),
    'half-size SSAO must resolve against depth and both shadow levels must reach the light shafts',
  );

  // 6 hi-poly assets active in public/models/oceanstar/ (triangle count >= 11,000 each)
  const hiFiles = [
    'rock-pitted-a.glb',
    'coral-orange.glb',
    'stone-emblem.glb',
    'plateau-a.glb',
    'cave-glow.glb',
    'stairs.glb',
  ];
  for (const file of hiFiles) {
    const buf = readFileSync(path.resolve(root, 'public/models/oceanstar', file));
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
      meshes?: Array<{ primitives?: Array<{ indices?: number; attributes?: { POSITION?: number } }> }>;
      accessors: Array<{ count: number }>;
    };
    let tris = 0;
    for (const m of json.meshes ?? []) {
      for (const p of m.primitives ?? []) {
        if (p.indices != null) tris += json.accessors[p.indices].count / 3;
        else if (p.attributes?.POSITION != null) tris += json.accessors[p.attributes.POSITION].count / 3;
      }
    }
    tris = Math.round(tris);
    assert.ok(tris >= 11000, `hi-poly asset ${file} expected >= 11000 tris, got ${tris}`);
  }
});

test('A46 organic volumetric god rays: seeded reproducibility, diameter/tilt/intensity variance, >=2 clusters, >=3 depth layers, soft edges, warm-core/cool-edge & dust motes', () => {
  const layoutA = buildVolumetricGodRayLayout(GOD_RAY_A46_SPEC.seed);
  const layoutB = buildVolumetricGodRayLayout(GOD_RAY_A46_SPEC.seed);

  // Deterministic reproducibility with fixed seed
  assert.deepEqual(layoutA.stats, layoutB.stats, 'seeded god-ray layout must be 100% deterministic');
  assert.deepEqual(layoutA.shafts, layoutB.shafts, 'seeded god-ray shafts must match identically');

  const st = layoutA.stats;
  assert.ok(st.coreCount >= 8, `coreCount ${st.coreCount} < 8`);
  assert.ok(st.totalCount >= 24, `totalCount ${st.totalCount} < 24`);
  assert.ok(st.clusterCount >= 2, `clusterCount ${st.clusterCount} < 2`);
  assert.ok(st.depthLayers.length >= 3, `depthLayers ${st.depthLayers.join(',')} < 3`);
  assert.ok(st.diameterMin <= 0.45 && st.diameterMax >= 1.75, `diameter span ${st.diameterMin}..${st.diameterMax} too narrow`);
  assert.ok(
    st.diameterNormVariance >= 0.25,
    `diameter normalized variance ${st.diameterNormVariance} < 0.25`,
  );
  assert.ok(
    st.minPairwiseDiameterDiffPct >= 5.0,
    `min pairwise diameter diff ${st.minPairwiseDiameterDiffPct}% < 5%`,
  );
  assert.ok(
    st.tiltAngleVarianceDeg >= 2.0 && st.tiltAngleStdDeg >= 2.0,
    `tilt variance=${st.tiltAngleVarianceDeg}, std=${st.tiltAngleStdDeg}° < 2.0°`,
  );
  assert.ok(
    st.intensityVariance >= 0.15 && st.intensityNormVariance >= 0.15,
    `intensity variance=${st.intensityVariance}, normVar=${st.intensityNormVariance} < 0.15`,
  );
  assert.ok(
    st.minEdgeSoftnessFrac >= 0.15,
    `min edge gradient width ${st.minEdgeSoftnessFrac} < 0.15`,
  );
  assert.ok(
    st.flickerFreqRangeHz[0] >= 0.2 && st.flickerFreqRangeHz[1] <= 0.5,
    `flicker freq range [${st.flickerFreqRangeHz.join('..')}] outside 0.2-0.5 Hz`,
  );
  assert.ok(st.dustMoteCount >= 80, `dustMoteCount ${st.dustMoteCount} < 80`);
  assert.equal(st.coreColorHex, 0xffe0b0);
  assert.equal(st.edgeColorHex, 0x9fd8ff);

  // Verify shader & measure-look wiring
  const root = process.cwd();
  const matSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/materials.ts'), 'utf8');
  const mlSrc = readFileSync(path.resolve(root, 'scripts/measure-look.mjs'), 'utf8');
  assert.ok(
    matSrc.includes('0xffe0b0') && matSrc.includes('0x9fd8ff') && matSrc.includes('createGodRayDustMaterial'),
    'materials.ts must wire warm-core (#ffe0b0) -> cool-edge (#9fd8ff) & shaft dust motes',
  );
  assert.ok(
    mlSrc.includes('diameterNormVariance') && mlSrc.includes('tiltAngleVarianceDeg') && mlSrc.includes('edgeGradFrac'),
    'measure-look.mjs must enforce A46 volumetric god-ray assertions',
  );
});

test('A47 stairs reach water surface (gap <= 1.5m, step <= 0.35m, continuous seabed-to-summit walk zero >0.5s stall) & distant mountains use real 3D volumetric terrain (zero flat cards)', () => {
  // 1) Staircase summit reaches within 1.5m of water surface dome (approx waterSurfaceY - 1.0m)
  const walkableTiers = SANDSTONE_TERRACE_TIERS.filter((t) => t.walkable);
  assert.ok(walkableTiers.length >= 40, `expected >= 40 walkable stair tiers to water surface, got ${walkableTiers.length}`);
  const topTier = walkableTiers[walkableTiers.length - 1];
  const waterGapM = OCEAN_STAR.waterSurfaceY - topTier.topY;
  assert.ok(
    waterGapM >= 0.5 && waterGapM <= 1.5,
    `stair top step gap to water surface ${waterGapM.toFixed(3)}m outside [0.5, 1.5]m (topY=${topTier.topY}, water=${OCEAN_STAR.waterSurfaceY})`,
  );
  // Every single step rise must be <= 0.35m (except initial seabed entry <= 0.45m)
  for (let i = 1; i < walkableTiers.length; i++) {
    const rise = walkableTiers[i].topY - walkableTiers[i - 1].topY;
    assert.ok(
      rise > 0 && rise <= 0.35 + 1e-6,
      `walkable stair tier ${i} rise ${rise.toFixed(3)}m exceeds 0.35m limit`,
    );
  }
  // Flood-fill must reach the full summit platform with zero enclosure leaks!
  assert.ok(
    OCEAN_STAR.waterSurfaceY - report.maxReachableY <= 1.5,
    `flood-fill maxReachableY=${report.maxReachableY.toFixed(2)}m fails to reach within 1.5m of water surface (${OCEAN_STAR.waterSurfaceY}m)`,
  );
  assert.equal(report.escapedEnclosureCount, 0, 'extended stairs must remain 100% enclosed with zero leaks');

  // 2) Continuous seabed-to-water-surface walk along the entire staircase (no >0.5s stall, smooth Y, lands within 2cm of summit)
  const dt = 1 / 60;
  const startPt = terraceLocalToWorld(sandstoneTerraceCenterU(-0.8), -0.8);
  const startY = supportHeightAt(startPt.x, startPt.z, world);
  const w = new OceanStarWalker({ x: startPt.x, y: startY, z: startPt.z, heading: Math.PI });
  let maxStallSec = 0;
  let curStallSec = 0;
  let maxVisualStepDeltaY = 0;

  for (let f = 0; f < 1800; f++) {
    const loc = worldToTerraceLocal(w.x, w.z);
    if (loc.s >= SANDSTONE_TERRACE_SPEC.summitMidS) break;
    const lookS = Math.min(SANDSTONE_TERRACE_SPEC.summitMidS + 0.4, loc.s + 2.2);
    const tgt = terraceLocalToWorld(sandstoneTerraceCenterU(lookS), lookS);
    const aimYaw = Math.atan2(-(tgt.x - w.x), -(tgt.z - w.z));
    const px = w.x;
    const pz = w.z;
    w.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: aimYaw, baseWalkSpeed: 2.6 }, world);
    const moved = Math.hypot(w.x - px, w.z - pz);
    if (moved < 0.004) {
      curStallSec += dt;
      if (curStallSec > maxStallSec) maxStallSec = curStallSec;
    } else {
      curStallSec = 0;
    }
    if (Math.abs(w.lastStepDeltaY) > maxVisualStepDeltaY) maxVisualStepDeltaY = Math.abs(w.lastStepDeltaY);
  }
  for (let f = 0; f < 24; f++) {
    w.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, world);
  }
  assert.equal(w.grounded, true, 'walker must stay grounded at the summit platform');
  assert.ok(
    OCEAN_STAR.waterSurfaceY - w.y <= 1.5,
    `seabed-to-summit walk ended too low: y=${w.y.toFixed(3)}m vs water=${OCEAN_STAR.waterSurfaceY}m`,
  );
  assert.ok(
    Math.abs(w.y - SANDSTONE_TERRACE_SPEC.summitTopY) <= 0.05,
    `summit standing height ${w.y.toFixed(3)}m !== ${SANDSTONE_TERRACE_SPEC.summitTopY}m`,
  );
  assert.ok(maxStallSec <= 0.5, `seabed-to-summit stair climb stalled ${maxStallSec.toFixed(2)}s > 0.5s`);
  assert.ok(maxVisualStepDeltaY <= 0.14, `seabed-to-summit stair climb jumped ${maxVisualStepDeltaY.toFixed(3)}m in 1 frame`);

  // 3) Distant mountains must use real 2D volumetric terrain geometry + real GLB rock peaks (NO flat cards/ribbons!)
  const root = process.cwd();
  const lmSrc = readFileSync(path.resolve(root, 'src/render/assets/ocean-star/landmarks.ts'), 'utf8');
  const renderSrc = readFileSync(path.resolve(root, 'src/render/ocean-star.ts'), 'utf8');
  const smokeSrc = readFileSync(path.resolve(root, 'e2e/smoke.mjs'), 'utf8');
  assert.equal(lmSrc.includes('buildSculptedRidgeStrip'), false, 'old thin ridge strip builder must be removed');
  assert.equal(lmSrc.includes('buildRadialSculptedRidgeArc'), false, 'old thin radial curtain builder must be removed');
  assert.ok(
    lmSrc.includes('buildVolumetricTerrainMountainBlock') &&
      lmSrc.includes('buildVolumetricRadialTerrainRing') &&
      lmSrc.includes('appendTerrainBlockSkirts'),
    'landmarks.ts must build real 2D volumetric terrain blocks/rings with closed skirts',
  );
  assert.ok(
    renderSrc.includes('collectA47AuditReport') &&
      renderSrc.includes('distant-mountain-glb-pitted-peaks') &&
      renderSrc.includes('distant-talus-scree-instanced'),
    'ocean-star.ts must wire real GLB mountain peaks, talus scree, and A47 flat-card audit',
  );
  assert.ok(
    smokeSrc.includes('backgroundFlatCardCount') && smokeSrc.includes('distantLayerSolidMeshes'),
    'e2e/smoke.mjs must assert zero >200m² zero-thickness background geometry and 3 distant solid layers',
  );
});
