import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  analyzeBiomeMetrics,
  analyzeOceanStarWalkability,
  BIOME_IDS,
  BIOME_SPECS,
  biomeAt,
  biomeWeightsAt,
  buildOceanStarWorld,
  circularHueDiffDeg,
  CORAL_PULSE_SPEC,
  coralBreathIntensityAt,
  countPlacementsInFrustum,
  estimateHeroScreenHeightFraction,
  evaluateFishLoopPos,
  evaluateFishScatterOffset,
  OCEAN_STAR,
  OCEAN_STAR_CAMERAS,
  OceanStarWalker,
  overlapsCollider,
  REQUIRED_ANCHORS,
  rgbToHueDeg,
  rgbToLuma,
  SEABED_CURRENT_DIR,
  supportHeightAt,
  terrainHeightAt,
  terrainMaterialWeightsAt,
  WATER_DEPTH_BANDS,
  waterDepthBandAt,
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
