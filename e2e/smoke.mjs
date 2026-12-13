// End-to-end smoke gate for Ocean Star · Coral Shoal (standalone entry).
// Verifies (§0 + GOAL-ITERATE.md):
//   1. Waits strictly on `ocean-star:ready` event (zero waitForTimeout guessing)
//   2. On first visible frame: real hero and spawn assets, ZERO primitive robot nodes,
//      loading screen (#osLoadingScreen) hidden after ready
//   3. All 8 REF1 anchors (= 1 each), walkability >= 90%, main + shadow <= 190 calls and 1.8M triangles at spawn,
//      real-time shadows + contact AO decals enabled, ground caustics uniform/map present,
//      EffectComposer postprocess (ACES + bloom + outline + SMAA) & quality tier switching
//   4. Hero movement with keyboard controls, HUD reset/mute persistence, portrait 390x844 no-scroll & >=48px
//   5. Strict §0 failure resilience: blocking hero/scene GLBs keeps loading screen visible with Retry button
//      and ZERO visible placeholders; unblocking + clicking Retry completes load and reveals the scene.
//
// Usage: node e2e/smoke.mjs   (needs ./dist; or SEER_URL=… for a live server)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { measurePassVisibility } from '../scripts/instance-lod-metrics.mjs';
import { verifyDemoSession } from './demo-session.mjs';
import { verifyInventory } from './inventory.mjs';
import { verifyLiyayu } from './liyayu.mjs';
import { verifyRoster } from './roster.mjs';
import { verifyOceanStarBattle } from './ocean-star-battle.mjs';
import { verifyBattleEffects } from './ocean-star-battle-vfx.mjs';
import { verifyBattleOcclusion } from './ocean-star-battle-occlusion.mjs';
import { verifyCompanionFollow, verifyOceanStarPets } from './ocean-star-pets.mjs';
import { verifyQualityControls } from './quality.mjs';
import { sceneShotsDir, verifySceneAccess } from './scene-switch.mjs';
import {
  captureLoadingCompletion, installLoadingProbe, verifyHudForeground, verifyLoadingProgress, verifyLoadingReveal,
  verifyNoUiEmoji, verifyPortraitHud, verifySettingsUi,
} from './ui.mjs';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uiShotsDir = process.env.SEER_UI_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots') : undefined;
verifyNoUiEmoji(ROOT);
const LAUNCH_ARGS =
  process.platform === 'darwin' && !process.env.SEER_SWIFTSHADER
    ? ['--use-gl=angle', '--use-angle=metal', '--no-sandbox']
    : [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--no-sandbox',
      ];

let BASE_URL = process.env.SEER_URL;
let server = null;

async function pingHealth(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    return r.ok;
  } catch {
    return false;
  }
}

if (!BASE_URL) {
  if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
    console.error('FAIL — dist/ missing, run `npm run build` first');
    process.exit(1);
  }
  const port = 3990 + Math.floor(Math.random() * 9);
  server = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
    env: { ...process.env, PORT: String(port), SEER_DIST: path.join(ROOT, 'dist') },
    stdio: 'ignore',
  });
  BASE_URL = `http://127.0.0.1:${port}/seer/`;
  for (let i = 0; i < 40; i++) {
    if (await pingHealth(port)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
}
process.on('exit', () => server?.kill());

const ANCHORS = [
  'pitted-cliff',
  'emblem-slab',
  'orange-coral',
  'sandstone-terrace',
  'cave-opening',
  'blob-coral',
  'starfish',
  'ridge-backdrop',
];

const errors = [];
const step = (msg) => console.log(`ok  ${msg}`);

async function launchChromium() {
  try {
    return await chromium.launch({ headless: true, args: LAUNCH_ARGS });
  } catch (e) {
    if (String(e).includes("Executable doesn't exist")) {
      return await chromium.launch({ headless: true, channel: 'chrome', args: LAUNCH_ARGS });
    }
    throw e;
  }
}

async function openOceanStarReady(url, width, height, deviceScaleFactor = 1) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const browser = await launchChromium();
    try {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, deviceScaleFactor });
      await page.addInitScript(() => {
        window.__osReadyFired = false;
        window.__osReadyFirstSnap = null;
        window.addEventListener('ocean-star:ready', (ev) => {
          const loadingEl = document.getElementById('osLoadingScreen');
          window.__osReadyFired = true;
          window.__osReadyFirstSnap = {
            detail: ev.detail,
            tier: window.__seer?.quality.tier,
            heroSource: window.__seer?.robotView?.source ?? null,
            assets: window.__seer?.oceanStar?.getAssetSummary?.() ?? null,
            spawn: window.__seer?.oceanStar?.getStreamingStatus().firstFrame ?? null,
            hasPrimitiveRobotNodes: window.__seer?.oceanStar?.detectPrimitiveRobotNodes?.() ?? true,
            loadingVisible: loadingEl ? getComputedStyle(loadingEl).display !== 'none' : true,
            revealed: Boolean(window.__seer?.oceanStar?.revealed),
          };
        });
      });
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (msg) => {
        if (msg.type() === 'error' && /WebGLProgram|GL_INVALID/.test(msg.text())) errors.push(msg.text());
      });
      const navT0 = Date.now();
      await page.goto(url, { waitUntil: 'commit', timeout: 20000 });
      await page.waitForFunction(
        () => Boolean(window.__osReadyFired) || Boolean(window.__seer?.isReady),
        undefined,
        { timeout: 120000 },
      );
      const readyMs = Date.now() - navT0;
      return { browser, page, readyMs };
    } catch (e) {
      console.log(`nav attempt ${attempt} (${url}) failed: ${String(e).split('\n')[0]}`);
      await browser.close().catch(() => {});
    }
  }
  throw new Error(`failed to open ${url} after 3 attempts`);
}

async function verifyPerformance(page) {
  const performance = await page.evaluate(() => {
    const { post, oceanStar, quality } = window.__seer;
    const governor = new post.governor.constructor();
    const transitions = [];
    let frame = 0;
    let min = 1;
    let max = 0;
    for (const [duration, ms] of [[360, 32], [360, 20], [960, 16], [360, 30], [960, 16]]) {
      for (let i = 0; i < duration; i++) {
        frame++;
        if (governor.record(ms)) transitions.push(frame);
        min = Math.min(min, governor.scale);
        max = Math.max(max, governor.scale);
      }
    }
    const percentile = new post.governor.constructor();
    for (let i = 0; i < 60; i++) percentile.record(i >= 56 ? 27 : 16);
    const p95 = percentile.getStatus();
    const fastDisplay = new post.governor.constructor();
    fastDisplay.setTarget(90);
    for (let i = 0; i < 360; i++) fastDisplay.record(1000 / 60);
    const missedTarget = fastDisplay.scale;
    for (let i = 0; i < 960; i++) fastDisplay.record(1000 / 120);
    const current = post.getPerformanceStatus();
    const reflection = oceanStar.waterReflectionRT;
    for (let i = 0; i < 360; i++) post.recordFrameTime(32);
    const scaled = post.getPerformanceStatus();
    for (let i = 0; i < 960; i++) post.recordFrameTime(16);
    return {
      current, scaled, min, max, transitions, p95, missedTarget, recoveredFastDisplay: fastDisplay.scale,
      recovered: post.getPerformanceStatus(),
      finalScale: governor.scale,
      reflection: [reflection.width, reflection.height],
      shadows: oceanStar.getShadowStatus(),
      tier: quality.tier,
      coarse: matchMedia('(pointer: coarse)').matches,
    };
  });
  assert.ok(performance.coarse && performance.tier === 'medium', 'mobile must open at medium quality');
  assert.equal(performance.min, 0.75);
  assert.equal(performance.max, 1);
  assert.equal(performance.finalScale, 1);
  assert.equal(performance.missedTarget, 0.75);
  assert.equal(performance.recoveredFastDisplay, 1);
  assert.deepEqual(performance.p95, { p95Ms: 27, samples: 60, switches: 1 });
  assert.equal(performance.transitions.filter((frame) => frame > 360 && frame <= 720).length, 0, 'hysteresis band must hold scale');
  for (const frame of performance.transitions) {
    assert.ok(performance.transitions.filter((other) => other >= frame && other < frame + 300).length <= 6);
  }
  const { scene, ssao, renderScale } = performance.current;
  assert.ok(renderScale >= 0.75 && renderScale <= 1);
  assert.deepEqual(ssao, { width: Math.ceil(scene.width / 2), height: Math.ceil(scene.height / 2) });
  assert.deepEqual(performance.reflection, [384, 216]);
  assert.deepEqual(performance.shadows, {
    enabled: true, near: { size: 2048, maxDistance: 24 }, far: { size: 1024, blendEnd: 30 },
  });
  assert.equal(performance.scaled.cas, true);
  assert.equal(performance.scaled.renderScale, 0.75);
  assert.deepEqual(performance.scaled.volumetrics, { width: Math.floor(scene.width * 0.75), height: Math.floor(scene.height * 0.75) });
  assert.ok(performance.scaled.bloom.width < performance.current.bloom.width);
  assert.ok(performance.scaled.bloom.height < performance.current.bloom.height);
  assert.deepEqual(performance.recovered.volumetrics, scene);
  assert.equal(performance.recovered.renderScale, 1);
  step('default medium, 60-frame p95, bounded scale switching, half-size RTs and blended shadow levels');
}

// ── 1. Direct root entry `/` — ready event, §0 invariants, rendering baseline, walking, HUD, portrait ──
const rootUrl = BASE_URL.split('?')[0];
// The existing visual and A48 gates exercise the main rendering baseline.
const highUrl = `${rootUrl}?quality=high`;
const s1 = await openOceanStarReady(highUrl, 844, 390);
try {
  const { page, readyMs } = s1;
  const E = (fn) => page.evaluate(fn);

  const firstSnap = await E(() => window.__osReadyFirstSnap);
  assert.ok(firstSnap, 'ocean-star:ready event did not fire');
  assert.equal(firstSnap.heroSource, 'express', `first-frame heroSource='${firstSnap.heroSource}' !== 'express'`);
  assert.ok(firstSnap.assets.expected > 0);
  assert.equal(firstSnap.assets.loaded, firstSnap.assets.expected, 'first-frame spawn GLBs must be ready');
  assert.ok(firstSnap.spawn?.ready && firstSnap.spawn.realGeometrySlots > 0, 'first-frame terrain must be ready');
  assert.equal(firstSnap.assets.failed, 0, `first-frame failed glbs=${firstSnap.assets.failed} !== 0`);
  assert.equal(firstSnap.hasPrimitiveRobotNodes, false, 'primitive robot nodes found on first frame');
  assert.equal(firstSnap.loadingVisible, false, 'loading screen still visible after ready');
  assert.equal(firstSnap.revealed, true, 'scene must be revealed on ready');
  step(`direct entry / fired ocean-star:ready in ${readyMs}ms (express hero, ${firstSnap.assets.loaded} spawn GLBs, loading hidden)`);
  const pets = await verifyOceanStarPets(page);
  step(`A53/A61 pets ${pets.count.companion}/${pets.count.beier}, floating text contrast ≥${Math.min(...pets.contrast.map(({ ratio }) => ratio)).toFixed(2)}:1, far alpha 0.60, +${pets.added.calls} calls / +${pets.added.triangles} tris`);

  const report = await E(() => window.__seer.oceanStar.verifyRuntime());
  assert.equal(report.heroSource, 'express');
  assert.equal(report.hasPrimitiveRobotNodes, false);
  assert.equal(report.revealed, true);
  assert.equal(report.assets.loaded, report.assets.expected);
  assert.equal(report.assets.failed, 0);
  assert.ok(report.walkability.reachableRatio >= 0.9, `reachable ${report.walkability.reachableRatio}`);
  assert.ok(
    report.walkability.walkableAreaM2 >= 227 * 4,
    `walkable area ${report.walkability.walkableAreaM2}m² < 4x baseline (908m²)`,
  );
  assert.ok(
    (report.worldExpansion?.expansionRatio ?? 0) >= 4.0,
    `world expansion ratio ${report.worldExpansion?.expansionRatio} < 4.0`,
  );
  assert.ok(
    (report.worldExpansion?.terrainChunks?.chunkCount ?? 0) >= 25,
    `chunked terrain count ${report.worldExpansion?.terrainChunks?.chunkCount} < 25`,
  );
  assert.ok(
    (report.worldExpansion?.tiers?.near ?? 0) > 0 &&
      (report.worldExpansion?.tiers?.mid ?? 0) > 0 &&
      (report.worldExpansion?.tiers?.far ?? 0) > 0,
    `near/mid/far solid geometry missing: ${JSON.stringify(report.worldExpansion?.tiers)}`,
  );
  assert.ok(
    (report.worldExpansion?.horizon360?.layers ?? 0) >= 4 &&
      (report.worldExpansion?.horizon360?.arches ?? 0) >= 4 &&
      (report.worldExpansion?.horizon360?.silhouettes ?? 0) >= 12,
    `360° horizon layers incomplete: ${JSON.stringify(report.worldExpansion?.horizon360)}`,
  );
  assert.ok(
    (report.worldExpansion?.godRays360Count ?? 0) >= 20,
    `360° distant god rays ${report.worldExpansion?.godRays360Count} < 20`,
  );
  // A47 assertions: extended stairs to water surface (gap <= 1.5m), ZERO >200m² zero-thickness background geometry, 3 solid distant layers!
  const a47 = report.a47StairsAndMountains;
  assert.ok(a47, 'a47StairsAndMountains runtime report missing');
  assert.ok(
    a47.heightGapM >= 0.5 && a47.heightGapM <= 1.5,
    `A47 stair top-to-water height gap ${a47.heightGapM}m outside [0.5, 1.5]m (topY=${a47.topStepY}, water=${a47.waterSurfaceY})`,
  );
  assert.ok(
    a47.walkableStepCount >= 40,
    `A47 stairs walkable step count ${a47.walkableStepCount} < 40`,
  );
  assert.equal(a47.hasEdgeGuards, true, 'A47 extended stairs must have carved stone edge guards');
  assert.equal(
    a47.backgroundFlatCardCount,
    0,
    `A47 detected zero-thickness (>200m²) background geometry: ${JSON.stringify(a47.flatCardOffenders)}`,
  );
  assert.ok(
    a47.minBackgroundThicknessM >= 1.5,
    `A47 minimum background terrain thickness ${a47.minBackgroundThicknessM}m < 1.5m`,
  );
  assert.ok(
    a47.distantLayerSolidMeshes.near >= 2 &&
      a47.distantLayerSolidMeshes.mid >= 2 &&
      a47.distantLayerSolidMeshes.far >= 2,
    `A47 all 3 distant layers must have solid 3D meshes: ${JSON.stringify(a47.distantLayerSolidMeshes)}`,
  );
  assert.ok(
    a47.realAssetPeakInstances >= 8 && a47.talusScreeInstances >= 20,
    `A47 real GLB mountain peaks (${a47.realAssetPeakInstances}) or talus scree (${a47.talusScreeInstances}) insufficient`,
  );
  step(
    `A47 stairs & real-terrain mountains ok (topY=${a47.topStepY}m gap=${a47.heightGapM}m<=1.5m, ${a47.walkableStepCount} steps, flatCards=0, minBgThick=${a47.minBackgroundThicknessM}m, 3L solid=[${a47.distantLayerSolidMeshes.near}/${a47.distantLayerSolidMeshes.mid}/${a47.distantLayerSolidMeshes.far}], glbPeaks=${a47.realAssetPeakInstances}, scree=${a47.talusScreeInstances})`,
  );
  for (const a of ANCHORS) {
    assert.equal(report.anchors[a], 1, `anchor ${a} count=${report.anchors[a]}`);
  }
  assert.ok(report.renderInfo, 'missing main + shadow draw counts');
  assert.ok(report.renderInfo.calls <= 190, `main + shadow draw calls ${report.renderInfo.calls} > 190`);
  assert.ok(report.renderInfo.triangles <= 1800000, `main + shadow triangles ${report.renderInfo.triangles} > 1.8M`);
  // Heightfield terrain, multi-scale sand ripples, Voronoi caustics, coral SSS, shell iridescence & 6 hi-poly assets
  assert.ok(report.terrain?.layers >= 3, `terrain layers ${report.terrain?.layers} < 3`);
  assert.ok(
    (report.terrain?.sandRipples?.scaleCount ?? 0) >= 3 &&
      report.terrain?.sandRipples?.singleSine === false &&
      report.terrain?.sandRipples?.domainWarped === true,
    `multi-scale sand ripples invariant failed: ${JSON.stringify(report.terrain?.sandRipples)}`,
  );
  assert.equal(report.groundCaustics?.spec?.type, 'voronoi-filament', 'caustics must use voronoi-filament');
  assert.ok((report.groundCaustics?.spec?.resolution ?? 0) >= 1024, 'caustic texture must be >= 1024px');
  assert.equal(report.materials?.coralSss?.viewDependent, true, 'corals must have view-dependent SSS');
  assert.equal(report.materials?.shellIridescence?.enabled, true, 'shells must have iridescence enabled');
  assert.ok((report.materials?.shellIridescence?.ior ?? 0) > 1.0, 'shell iridescence IOR must be > 1.0');
  assert.equal(report.materials?.hiAssets?.allHighPoly, true, `6 hi-poly assets failed: ${JSON.stringify(report.materials?.hiAssets)}`);
  assert.ok((report.shadows?.shadowMapSize ?? 0) >= 2048, `shadow map expected >= 2048, got ${report.shadows?.shadowMapSize}`);
  assert.equal(report.postProcess?.ssao, true, 'A44 SSAO pass must be enabled on high tier');
  assert.equal(report.terrain?.cc0TexturesLoaded, true, 'CC0 terrain PBR textures must load before reveal');
  assert.ok(
    report.terrain.maxWalkableSlopeDeg <= 50.0 + 1e-6,
    `walkable slope ${report.terrain.maxWalkableSlopeDeg}° > 50°`,
  );
  assert.ok(report.density?.visibleInRef1 >= 150, `visible elements in REF1 ${report.density?.visibleInRef1} < 150`);
  assert.ok(report.density?.instancedElements >= 150, `instanced elements ${report.density?.instancedElements} < 150`);
  assert.equal(report.density?.cc0ShellLoaded, true, 'CC0 lambis_shell.glb must load before reveal');
  assert.ok(
    report.camera?.ref1Fov >= 35 && report.camera?.ref1Fov <= 40,
    `REF1 FOV ${report.camera?.ref1Fov} outside 35..40`,
  );
  assert.ok(
    report.camera?.freePlayFov >= 35 && report.camera?.freePlayFov <= 40,
    `free-play FOV ${report.camera?.freePlayFov} outside 35..40`,
  );
  assert.ok(
    report.camera.heroScreenHeightFraction >= 0.18 && report.camera.heroScreenHeightFraction <= 0.25,
    `free-play hero height ${(report.camera.heroScreenHeightFraction * 100).toFixed(1)}% outside 18..25%`,
  );
  // Technical baseline assertions: shadows/AO (dual-batch radial+linear), depth caustics, water physics, height fog, 4-layer ridges, hero anim, postprocess, LoD
  assert.equal(report.shadows.shadowMapEnabled, true, 'renderer.shadowMap.enabled must be true');
  assert.ok(report.shadows.contactShadowCount >= 140, `contact shadows ${report.shadows.contactShadowCount} < 140`);
  assert.ok(report.shadows.radialContactCount >= 120, `radial contact shadows ${report.shadows.radialContactCount} < 120`);
  assert.ok(report.shadows.linearContactCount >= 10, `linear seam contact shadows ${report.shadows.linearContactCount} < 10`);
  assert.equal(report.shadows.contactShadowDrawCalls, 2, `contact shadow draw calls ${report.shadows.contactShadowDrawCalls} !== 2`);
  assert.equal(report.shadows.heroContactShadow, true, 'hero contact shadow must be present');
  assert.equal(report.groundCaustics.enabled, true, 'ground caustics must be enabled');
  assert.equal(report.groundCaustics.hasCausticMap, true, 'ground material must have uCausticMap');
  assert.equal(report.groundCaustics.depthModulated, true, 'ground caustics must be depth-modulated');
  assert.ok(report.groundCaustics.strength > 0, 'ground caustic strength must be > 0');
  assert.equal(report.postProcess?.enabled, true, 'postprocess must be enabled on default high tier');
  assert.equal(report.postProcess?.aces, true, 'ACES tone mapping must be enabled');
  assert.equal(report.postProcess?.bloom, true, 'UnrealBloomPass must be enabled');
  assert.equal(report.postProcess?.outline, true, 'screen-space outline pass must be enabled');
  assert.equal(report.postProcess?.dof, true, 'A38 subtle DOF must be enabled on high tier');
  assert.equal(report.postProcess?.dofMode, 'full', 'high tier DOF mode must be full');
  assert.equal(report.postProcess?.vignette, true, 'A38 vignette must be enabled on high tier');
  assert.equal(report.postProcess?.vignetteStrength, 0.08, 'A38 vignette strength must be 8% (0.08)');
  assert.equal(report.postProcess?.colorGrade, true, 'A38 color grading must be enabled on high tier');
  // A38 ③ live runtime material classification assertions
  assert.ok(report.materialClasses?.classCount === 5, `expected 5 material classes, got ${report.materialClasses?.classCount}`);
  {
    const presets = Object.values(report.materialClasses.presets);
    assert.equal(new Set(presets.map((p) => p.roughness)).size, 5, 'runtime material roughness must be pairwise distinct');
    assert.equal(new Set(presets.map((p) => p.metalness)).size, 5, 'runtime material metalness must be pairwise distinct');
    assert.equal(new Set(presets.map((p) => p.rimStrength)).size, 5, 'runtime material rimStrength must be pairwise distinct');
    for (const cls of ['coral', 'shell', 'rock', 'sand', 'seagrass']) {
      assert.ok(
        (report.materialClasses.sceneClassCounts?.[cls] ?? 0) > 0,
        `material class '${cls}' has 0 active meshes in scene`,
      );
    }
  }
  assert.ok(
    (report.valueHierarchy?.fgFrameRockCount ?? 0) >= 6 && (report.valueHierarchy?.fgFrameSeagrassCount ?? 0) >= 10,
    `A38 ② foreground framing props missing: ${JSON.stringify(report.valueHierarchy)}`,
  );
  assert.ok(report.lod.managedBatches >= 3, `LoD managed batches ${report.lod.managedBatches} < 3`);
  assert.equal(report.underwater?.hasWaterSurfaceDome, true, 'underwater-surface-dome must be present (§7)');
  assert.equal(report.underwater?.hasSkyDome, false, 'terrestrial ocean-star-sky dome must be removed (§7)');
  assert.equal(report.underwater?.waterPhysics?.snellWindow, true, 'Snell window must be enabled on water surface dome');
  assert.equal(report.underwater?.waterPhysics?.totalInternalReflection, true, 'TIR must be enabled on water surface dome');
  assert.equal(report.underwater?.waterPhysics?.multiFreqRipples, true, 'multi-frequency wave ripples must be enabled');
  assert.ok((report.underwater?.waterPhysics?.waveOctaves ?? 0) >= 4, 'water surface must layer >= 4 wave frequencies');
  assert.equal(report.underwater?.waterPhysics?.depthModulatedCaustics, true, 'depth-modulated caustics must be active');
  assert.equal(report.underwater?.heightFog?.enabled, true, 'seabed height fog must be enabled');
  assert.equal(report.underwater?.heightFog?.chunkPatched, true, 'Three.js fog chunk must be patched for height fog');
  assert.ok(
    report.underwater.heightFog.seabedDensity > report.underwater.heightFog.upperDensity,
    'seabed height fog must be denser near floor than upper water',
  );
  assert.ok(report.underwater?.distantLayers >= 4, `distant silhouette layers ${report.underwater?.distantLayers} < 4`);
  assert.equal(report.underwater?.hasAbyssalBasin, true, 'abyssal seabed basin must be present');
  assert.equal(report.heroAnimation?.articulatedShader, true, 'hero vertex-articulated animation shader must be active');
  assert.equal(report.heroAnimation?.state, 'idle', `initial hero animation state expected 'idle', got '${report.heroAnimation?.state}'`);
  assert.deepEqual(report.heroAnimation?.clips, ['idle', 'walk', 'run']);
  assert.ok(report.underwater.godRayCount >= 4, `godRayCount ${report.underwater.godRayCount} < 4`);
  assert.ok(report.underwater.bubbleCount >= 20, `bubbleCount ${report.underwater.bubbleCount} < 20`);
  assert.ok(report.underwater.fishCount >= 8, `fishCount ${report.underwater.fishCount} < 8`);
  assert.ok(report.underwater.moteCount >= 60, `moteCount ${report.underwater.moteCount} < 60`);
  // A29 realistic underwater bubble assertions (true Fresnel transparency, rim>center luma, >=3 size tiers, staggered phases, emission disturbance)
  const bRep = report.underwater.bubbles;
  assert.ok(bRep, 'underwater.bubbles telemetry report missing');
  assert.ok(bRep.sizeTierCount >= 3, `bubble size tiers ${bRep.sizeTierCount} < 3`);
  assert.ok(
    bRep.tierCounts[0] > bRep.tierCounts[1] && bRep.tierCounts[1] > bRep.tierCounts[2] && bRep.tierCounts[2] > 0,
    `bubble size distribution must have more small than medium than large: ${JSON.stringify(bRep.tierCounts)}`,
  );
  assert.equal(bRep.allAdjacentPhasesDistinct, true, 'adjacent bubbles must have distinct rising & sway phases');
  assert.ok(
    bRep.minAdjacentRisePhaseDelta > 0.005,
    `adjacent bubble rise phase delta too small: ${bRep.minAdjacentRisePhaseDelta}`,
  );
  assert.ok(
    bRep.minAdjacentSwayPhaseDelta > 0.05,
    `adjacent bubble sway phase delta too small: ${bRep.minAdjacentSwayPhaseDelta}`,
  );
  assert.ok(bRep.deformRatioMin < 0.96, `bubbles must be deformed (non-spherical): min oblateY=${bRep.deformRatioMin}`);
  assert.ok(
    bRep.ventCount >= 7 && bRep.rippleCount >= bRep.ventCount && bRep.sandPuffCount >= bRep.ventCount,
    `bubble emission vents must have ripples & sand-dust disturbance: vents=${bRep.ventCount}, ripples=${bRep.rippleCount}, sandPuffs=${bRep.sandPuffCount}`,
  );
  assert.equal(bRep.material.blending, 'normal', 'bubble shader must use normal blending (no milky additive dots)');
  assert.equal(bRep.material.hasSpecularPinpoint, true, 'bubble shader must include specular highlight dot');
  assert.equal(bRep.material.hasRefractionReflection, true, 'bubble shader must include reflection/refraction feel');

  const bPix = await E(() => window.__seer.oceanStar.measureRenderedBubblePixels());
  assert.ok(bPix && bPix.coveredPixels >= 400, `rendered bubble pixel probe failed: ${JSON.stringify(bPix)}`);
  assert.ok(
    bPix.alphaMedian <= 0.45,
    `bubble alpha median ${bPix.alphaMedian} > 0.45 (not transparently rendered)`,
  );
  assert.ok(
    bPix.alphaCenterMean <= 0.18,
    `bubble center alpha ${bPix.alphaCenterMean} > 0.18 (looks like solid white dot)`,
  );
  assert.ok(
    bPix.alphaRimMean > bPix.alphaCenterMean * 2.0,
    `bubble Fresnel rim alpha ${bPix.alphaRimMean} must exceed 2x center alpha ${bPix.alphaCenterMean}`,
  );
  assert.ok(
    bPix.rimLuma > bPix.centerLuma,
    `bubble edge brightness ${bPix.rimLuma} must exceed center brightness ${bPix.centerLuma}`,
  );
  assert.ok(
    bPix.rimEffectiveLuma > bPix.centerEffectiveLuma * 2.5,
    `bubble composited edge brightness ${bPix.rimEffectiveLuma} must exceed 2.5x center ${bPix.centerEffectiveLuma}`,
  );
  assert.ok(
    bPix.specMaxLuma > bPix.rimLuma && bPix.specBrightFraction > 0 && bPix.specBrightFraction < 0.25,
    `bubble specular highlight must be a small bright pinpoint: max=${bPix.specMaxLuma}, rim=${bPix.rimLuma}, frac=${bPix.specBrightFraction}`,
  );
  step(
    `A29 realistic bubbles ok (alphaMed=${bPix.alphaMedian}<=0.45, alphaCtr=${bPix.alphaCenterMean}, rimLuma=${bPix.rimLuma}>ctrLuma=${bPix.centerLuma}, eff=${bPix.rimEffectiveLuma}>${bPix.centerEffectiveLuma}, specMax=${bPix.specMaxLuma} frac=${bPix.specBrightFraction}, tiers=${bRep.sizeTierCount} [${bRep.tierCounts.join('/')}], minΔφ=${bRep.minAdjacentRisePhaseDelta}/${bRep.minAdjacentSwayPhaseDelta}, vents=${bRep.ventCount} ripples=${bRep.rippleCount} dust=${bRep.sandPuffCount})`,
  );

  // MAP-PLAN §1 (4 biomes) & §4 (ecology) runtime invariants
  assert.equal(report.biome?.biomeCount, 4, `expected 4 biomes, got ${report.biome?.biomeCount}`);
  assert.ok(
    (report.biome?.metrics?.minPairwiseHueDiffDeg ?? 0) >= 20,
    `biome minPairwiseHueDiffDeg ${report.biome?.metrics?.minPairwiseHueDiffDeg} < 20`,
  );
  assert.ok(
    (report.biome?.metrics?.minPairwiseLumaDiff ?? 0) >= 15,
    `biome minPairwiseLumaDiff ${report.biome?.metrics?.minPairwiseLumaDiff} < 15`,
  );
  assert.ok((report.ecology?.fishSchoolGroups ?? 0) >= 3, `fishSchoolGroups ${report.ecology?.fishSchoolGroups} < 3`);
  assert.ok(
    (report.ecology?.seagrassBandGroups ?? 0) >= 3,
    `seagrassBandGroups ${report.ecology?.seagrassBandGroups} < 3`,
  );
  assert.ok(
    (report.ecology?.bubbleSourceGroups ?? 0) >= 3,
    `bubbleSourceGroups ${report.ecology?.bubbleSourceGroups} < 3`,
  );
  assert.ok(
    (report.ecology?.reefCreviceSources ?? 0) >= 3 && (report.ecology?.sandVentSources ?? 0) >= 3,
    `bubble sources must bind to reef crevices & sand vents: ${JSON.stringify(report.ecology)}`,
  );
  assert.ok((report.ecology?.bubbleRippleCount ?? 0) >= 6, `bubbleRippleCount ${report.ecology?.bubbleRippleCount} < 6`);
  assert.equal(report.ecology?.coralBreathEnabled, true, 'coral breathing glow (0.9-1.1) must be enabled');
  assert.ok((report.ecology?.waterDepthBands ?? 0) >= 4, `waterDepthBands ${report.ecology?.waterDepthBands} < 4`);

  // A38 ④ Underwater Life runtime assertions: 3 fish depth layers, >=2x baseline fish count, jellyfish, small fish, zoned seagrass & algae ribbons
  assert.equal(report.ecology?.fishDepthLayers, 3, `A38 ④ expected fishDepthLayers===3, got ${report.ecology?.fishDepthLayers}`);
  const baselineFish = report.ecology?.baselineFishCount ?? 44;
  assert.ok(
    (report.ecology?.fishCount ?? 0) >= baselineFish * 2,
    `A38 ④ fishCount ${report.ecology?.fishCount} < 2x baseline (${baselineFish * 2})`,
  );
  assert.ok((report.ecology?.smallFishCount ?? 0) >= 60, `A38 ④ smallFishCount ${report.ecology?.smallFishCount} < 60`);
  assert.ok((report.ecology?.jellyfishCount ?? 0) >= 12, `A38 ④ jellyfishCount ${report.ecology?.jellyfishCount} < 12`);
  assert.ok((report.ecology?.algaeRibbonCount ?? 0) >= 24, `A38 ④ algaeRibbonCount ${report.ecology?.algaeRibbonCount} < 24`);
  assert.equal(report.ecology?.seagrassZones, 3, `A38 ④ expected 3 seagrass zones, got ${report.ecology?.seagrassZones}`);

  // A38 ⑤ Water Reflection runtime & GPU pixel detectability assertions
  const wr = report.underwater?.waterReflection;
  assert.ok(wr?.enabled && wr?.reflectsSceneContent, `A38 ⑤ water reflection layer missing: ${JSON.stringify(wr)}`);
  assert.equal(wr?.threeStageTransition, true, 'A38 ⑤ wet-sand->shallow->deep 3-stage transition missing');
  assert.equal(wr?.shorelineFoam, true, 'A38 ⑤ shoreline foam band missing');
  const reflPix = await E(() => window.__seer.oceanStar.measureWaterReflectionPixels());
  assert.ok(reflPix && reflPix.pixelDetectable, `A38 ⑤ water reflection not pixel-detectable: ${JSON.stringify(reflPix)}`);
  assert.ok(reflPix.rtCoverage >= 0.15 && reflPix.rtColorStd >= 4, `A38 ⑤ reflection RT lacks scene content: ${JSON.stringify(reflPix)}`);
  assert.ok(reflPix.domeMaxDelta >= 4 && reflPix.domeChangedFraction >= 0.08, `A38 ⑤ reflection dome delta too weak: ${JSON.stringify(reflPix)}`);

  // A38 ⑥ Camera Framing runtime assertions: default cam height lowered 0.3–0.5m, narrower FOV, foreground frame in FOV & non-blocking hero
  const fgFraming = await E(() => window.__seer.oceanStar.measureForegroundFraming());
  assert.ok(
    fgFraming.heightDropM >= 0.30 && fgFraming.heightDropM <= 0.50,
    `A38 ⑥ default cam height drop ${fgFraming.heightDropM}m outside 0.30..0.50m`,
  );
  assert.ok(fgFraming.fovNarrowedDeg > 0, `A38 ⑥ FOV was not narrowed: ${fgFraming.fovNarrowedDeg}`);
  assert.equal(fgFraming.inFov, true, `A38 ⑥ foreground frame not in FOV: ${JSON.stringify(fgFraming)}`);
  assert.equal(fgFraming.isForeground, true, `A38 ⑥ foreground frame not in front of hero: ${JSON.stringify(fgFraming)}`);
  assert.equal(fgFraming.blocksHero, false, `A38 ⑥ foreground frame blocks hero: ${JSON.stringify(fgFraming)}`);
  assert.equal(fgFraming.heroOverlap, false, `A38 ⑥ foreground frame overlaps hero: ${JSON.stringify(fgFraming)}`);
  assert.equal(fgFraming.sightlineAlignedToLandmark, true, `A38 ⑥ sightline not aligned to orange-coral: ${JSON.stringify(fgFraming)}`);
  step(
    `A38 ④⑤⑥ ok (fish=${report.ecology.fishCount}/${report.ecology.fishDepthLayers}L>=2x${baselineFish}, fry=${report.ecology.smallFishCount}, jelly=${report.ecology.jellyfishCount}, algae=${report.ecology.algaeRibbonCount}, sgZones=${report.ecology.seagrassZones}; reflVis=${reflPix.reflectionVisibilityPct}% Δ=${reflPix.domeMeanDelta}/${reflPix.domeMaxDelta} rtStd=${reflPix.rtColorStd}; camDrop=-${fgFraming.heightDropM.toFixed(3)}m fov-${fgFraming.fovNarrowedDeg}° frameInFov=${fgFraming.inFov} blocksHero=${fgFraming.blocksHero})`,
  );

  step(
    `8 anchors=1, walkable ${report.walkability.walkableAreaM2.toFixed(0)}m² (slope<=${report.terrain.maxWalkableSlopeDeg}°), density=${report.density.visibleInRef1}/${report.density.totalPlacements}, calls=${report.renderInfo?.calls ?? '?'}, tris=${report.renderInfo?.triangles ?? '?'}, heroH=${(report.camera.heroScreenHeightFraction * 100).toFixed(1)}%, shadows+AO(${report.shadows.contactShadowCount}=${report.shadows.radialContactCount}R+${report.shadows.linearContactCount}L in ${report.shadows.contactShadowDrawCalls}dc), waterPhysics(Snell+TIR+4w+depthCaustics), heightFog, ${report.underwater.distantLayers}L ridges+basin, heroAnim(${report.heroAnimation.state})`,
  );

  // Camera mode toggle smoke: free-play -> ref1-replica (FOV 35-40°, hero 18-25%) -> free-play
  await E(() => window.__seer.setCameraMode('ref1-replica', { showHero: true }));
  await page.waitForFunction(() => window.__seer.oceanStar.getCameraMode() === 'ref1-replica', undefined, {
    timeout: 15000,
  });
  const fStart = await E(() => window.__frames);
  await page.waitForFunction((t) => window.__frames >= t, fStart + 2, { timeout: 15000 });
  const refCamCheck = await E(() => window.__seer.oceanStar.verifyRuntime().camera);
  assert.equal(refCamCheck.mode, 'ref1-replica');
  assert.ok(refCamCheck.fov >= 35 && refCamCheck.fov <= 40, `ref1-replica FOV ${refCamCheck.fov} outside 35..40`);
  assert.ok(
    refCamCheck.heroScreenHeightFraction >= 0.18 && refCamCheck.heroScreenHeightFraction <= 0.25,
    `ref1-replica hero height ${(refCamCheck.heroScreenHeightFraction * 100).toFixed(1)}% outside 18..25%`,
  );
  await E(() => window.__seer.setCameraMode('free-play'));
  step(
    `camera mode toggle ok (ref1-replica fov=${refCamCheck.fov}°, heroH=${(refCamCheck.heroScreenHeightFraction * 100).toFixed(1)}% -> free-play)`,
  );

  // Quality tier switching smoke (high -> medium -> low -> high) with real rendered frames & zero errors (A38 ⑦)
  {
    const errCountBefore = errors.length;
    const tierStates = {};
    for (const tier of ['medium', 'low', 'high']) {
      tierStates[tier] = await page.evaluate((t) => window.__seer.setQuality(t), tier);
      const tf = await E(() => window.__frames);
      await page.waitForFunction((target) => window.__frames >= target, tf + 2, { timeout: 15000 });
    }
    assert.equal(errors.length, errCountBefore, `quality tier switching emitted errors: ${errors.slice(errCountBefore).join('; ')}`);
    assert.equal(tierStates.medium.aa, 'fxaa');
    assert.equal(tierStates.medium.dof, true);
    assert.equal(tierStates.medium.dofMode, 'lite');
    assert.equal(tierStates.medium.vignetteStrength, 0.08);
    assert.equal(tierStates.medium.colorGrade, true);
    assert.equal(tierStates.low.enabled, true);
    assert.equal(tierStates.low.dof, false);
    assert.equal(tierStates.low.dofMode, 'off');
    assert.equal(tierStates.low.vignette, true);
    assert.equal(tierStates.low.colorGrade, true);
    assert.equal(tierStates.high.aa, 'smaa');
    assert.equal(tierStates.high.dof, true);
    assert.equal(tierStates.high.dofMode, 'full');
    assert.equal(tierStates.high.vignetteStrength, 0.08);
    assert.equal(tierStates.high.colorGrade, true);
    step('A38 ⑦ quality tier degradation (high/medium/low -> high, DOF/vignette/grading/bloom, 0 errors) verified');
  }

  const instanceUploads = await measurePassVisibility(page);
  assert.ok(instanceUploads.offscreenFish > 0 && instanceUploads.offscreenVents > 0);
  assert.equal(instanceUploads.offscreenUploads, 0);
  assert.equal(instanceUploads.redundantStaticUploads, 0);
  assert.equal(instanceUploads.staleStaticUploads, 0);
  step('offscreen instance batches skip matrix uploads, including same-count static visibility changes');

  // A38 ② Value hierarchy pixel gate on 1280x720 ref4-hero (darkFrac 2-6%, foreground >=12% darker than midground, meanLuma 110-215)
  {
    await page.setViewportSize({ width: 1280, height: 720 });
    await E(() => {
      window.__seer.oceanStar.applyPreset('ref4-hero');
      const hud = document.getElementById('ocean-star-hud');
      if (hud) hud.style.display = 'none';
    });
    const vf = await E(() => window.__frames);
    await page.waitForFunction((target) => window.__frames >= target, vf + 2, { timeout: 15000 });
    const heroPng = await page.screenshot({ timeout: 120000 });
    const valMetrics = await page.evaluate(async (b64) => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = `data:image/png;base64,${b64}`;
      });
      const W = img.naturalWidth;
      const H = img.naturalHeight;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, W, H).data;
      let sum = 0;
      let dark = 0;
      let midSum = 0;
      let midCnt = 0;
      let fgSum = 0;
      let fgCnt = 0;
      for (let y = 0; y < H; y++) {
        const ny = y / H;
        for (let x = 0; x < W; x++) {
          const nx = x / W;
          const i = (y * W + x) * 4;
          const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          sum += l;
          if (l < 10) dark++;
          if (ny >= 0.28 && ny < 0.68 && nx >= 0.15 && nx <= 0.85) {
            midSum += l;
            midCnt++;
          }
          if (ny >= 0.76) {
            fgSum += l;
            fgCnt++;
          }
        }
      }
      const n = W * H;
      const meanLuma = sum / n;
      const darkFrac = dark / n;
      const midLuma = midSum / Math.max(1, midCnt);
      const fgLuma = fgSum / Math.max(1, fgCnt);
      const fgDropPct = ((midLuma - fgLuma) / Math.max(1e-3, midLuma)) * 100;
      return { meanLuma, darkFrac, midLuma, fgLuma, fgDropPct };
    }, heroPng.toString('base64'));
    assert.ok(
      valMetrics.meanLuma >= 135 && valMetrics.meanLuma <= 155,
      `A45 meanLuma ${valMetrics.meanLuma.toFixed(2)} outside 135..155`,
    );
    assert.ok(
      valMetrics.darkFrac <= 0.015,
      `A45 darkFrac ${(valMetrics.darkFrac * 100).toFixed(2)}% > 1.5%`,
    );
    assert.ok(
      valMetrics.fgDropPct >= 12.0,
      `A38 ② foreground avg luma (${valMetrics.fgLuma.toFixed(1)}) must be >=12% darker than midground (${valMetrics.midLuma.toFixed(1)}), got ${valMetrics.fgDropPct.toFixed(2)}%`,
    );
    await E(() => {
      const hud = document.getElementById('ocean-star-hud');
      if (hud) hud.style.display = '';
      window.__seer.oceanStar.clearCamera();
    });
    await page.setViewportSize({ width: 844, height: 390 });
    const rf = await E(() => window.__frames);
    await page.waitForFunction((target) => window.__frames >= target, rf + 2, { timeout: 15000 });
    step(
      `A45/A38 ② brightness & value hierarchy ok (1280x720 meanLuma=${valMetrics.meanLuma.toFixed(1)} in 135-155, darkFrac=${(valMetrics.darkFrac * 100).toFixed(2)}% <= 1.5%, fg=${valMetrics.fgLuma.toFixed(1)} vs mid=${valMetrics.midLuma.toFixed(1)} [-${valMetrics.fgDropPct.toFixed(1)}% >= 12%])`,
    );
  }

  // World Expansion 8-direction 360° horizon gate + Proximity-LOD silhouette->real geometry gate
  {
    const COMPASS = [
      { id: 'N', dx: 0, dz: -1 },
      { id: 'NE', dx: 0.707, dz: -0.707 },
      { id: 'E', dx: 1, dz: 0 },
      { id: 'SE', dx: 0.707, dz: 0.707 },
      { id: 'S', dx: 0, dz: 1 },
      { id: 'SW', dx: -0.707, dz: 0.707 },
      { id: 'W', dx: -1, dz: 0 },
      { id: 'NW', dx: -0.707, dz: -0.707 },
    ];
    await E(() => {
      document.getElementById('ocean-star-hud').style.display = 'none';
    });

    let maxBlankPct = 0;
    let maxCalls8 = 0;
    let maxTris8 = 0;

    for (const dir of COMPASS) {
      await page.evaluate(
        ({ dx, dz }) => {
          const cx = 0.25;
          const cy = 2.75;
          const cz = 6.0;
          window.__seer.oceanStar.setCamera([cx, cy, cz], [cx + dx * 32, cy + 0.35, cz + dz * 32], 46, false);
        },
        { dx: dir.dx, dz: dir.dz },
      );
      const f0 = await E(() => window.__frames);
      await page.waitForFunction((t) => window.__frames >= t, f0 + 2, { timeout: 15000 });
      const dirRt = await E(() => window.__seer.oceanStar.verifyRuntime());
      const png = await page.screenshot({ timeout: 60000 });
      const stats = await page.evaluate(async (b64) => {
        const img = new Image();
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
          img.src = `data:image/png;base64,${b64}`;
        });
        const W = 420;
        const H = Math.max(100, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * W));
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, W, H);
        const { data } = ctx.getImageData(0, 0, W, H);
        const luma = new Float32Array(W * H);
        let sumL = 0;
        let sumL2 = 0;
        for (let i = 0; i < W * H; i++) {
          const l = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
          luma[i] = l;
          sumL += l;
          sumL2 += l * l;
        }
        const meanL = sumL / (W * H);
        const lumaStd = Math.sqrt(Math.max(0, sumL2 / (W * H) - meanL * meanL));
        const y0 = Math.floor(H * 0.16);
        const y1 = Math.floor(H * 0.90);
        let blank = 0;
        let total = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = 2; x < W - 2; x++) {
            total++;
            const idx = (y * W + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const d = max - min;
            const sat = max > 0 ? d / max : 0;
            if (sat < 0.42 || b < r + 45 || b < g + 12) continue;
            let h = 0;
            if (d > 0) {
              if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
              else if (max === g) h = ((b - r) / d + 2) * 60;
              else h = ((r - g) / d + 4) * 60;
            }
            if (h < 192 || h > 248) continue;
            const cL = luma[y * W + x];
            const gx = Math.abs(luma[y * W + (x + 2)] - luma[y * W + (x - 2)]);
            const gy = Math.abs(luma[Math.min(H - 1, y + 2) * W + x] - luma[Math.max(0, y - 2) * W + x]);
            const gx2 = Math.abs(luma[y * W + Math.min(W - 1, x + 4)] - luma[y * W + Math.max(0, x - 4)]);
            const gy2 = Math.abs(luma[Math.min(H - 1, y + 4) * W + x] - luma[Math.max(0, y - 4) * W + x]);
            const grad = Math.max(gx, gy, gx2 * 0.6, gy2 * 0.6);
            if (grad < 4.5 && cL < 118) blank++;
          }
        }
        return { blankPct: (blank / Math.max(1, total)) * 100, lumaStd };
      }, png.toString('base64'));

      assert.ok(stats.lumaStd >= 14, `dir ${dir.id} flat/invalid render (lumaStd=${stats.lumaStd.toFixed(1)})`);
      assert.ok(stats.blankPct <= 15.0, `dir ${dir.id} blank background ${stats.blankPct.toFixed(2)}% > 15%`);
      if (dirRt.renderInfo) {
        assert.ok(dirRt.renderInfo.calls <= 190, `dir ${dir.id} draw calls ${dirRt.renderInfo.calls} > 190`);
        assert.ok(dirRt.renderInfo.triangles <= 1800000, `dir ${dir.id} tris ${dirRt.renderInfo.triangles} > 1.8M`);
        maxCalls8 = Math.max(maxCalls8, dirRt.renderInfo.calls);
        maxTris8 = Math.max(maxTris8, dirRt.renderInfo.triangles);
      }
      maxBlankPct = Math.max(maxBlankPct, stats.blankPct);
    }

    // Proximity-LOD switching check: pl-south-arch transitions from far-silhouette -> near-real when approached
    await E(() => {
      window.__seer.oceanStar.setCamera([0.5, 2.8, 1.5], [0.5, 3.2, 31.5], 40, false);
    });
    const fFar = await E(() => window.__frames);
    await page.waitForFunction((t) => window.__frames >= t, fFar + 2, { timeout: 15000 });
    const farArch = await E(() =>
      window.__seer.oceanStar.verifyRuntime().worldExpansion.proximityLod.landmarks.find((l) => l.id === 'pl-south-arch'),
    );
    assert.equal(farArch?.mode, 'far-silhouette', `expected far-silhouette at ${farArch?.distM}m, got ${farArch?.mode}`);

    await E(() => {
      window.__seer.oceanStar.teleportTo(0.5, 22.5, 0);
      window.__seer.oceanStar.setCamera([0.5, 2.4, 21.0], [0.5, 3.0, 31.5], 46, true);
    });
    const fNear = await E(() => window.__frames);
    await page.waitForFunction((t) => window.__frames >= t, fNear + 2, { timeout: 15000 });
    const nearArch = await E(() =>
      window.__seer.oceanStar.verifyRuntime().worldExpansion.proximityLod.landmarks.find((l) => l.id === 'pl-south-arch'),
    );
    assert.equal(nearArch?.mode, 'near-real', `expected near-real at ${nearArch?.distM}m, got ${nearArch?.mode}`);

    // Restore spawn, free-play camera & HUD cleanly
    await E(() => {
      window.__seer.oceanStar.resetToSpawn(window.__seer.cam);
      document.getElementById('ocean-star-hud').style.display = '';
    });
    const fRest = await E(() => window.__frames);
    await page.waitForFunction((t) => window.__frames >= t, fRest + 2, { timeout: 15000 });
    step(
      `360° 8-dir horizon & proximity-LOD ok (maxBlank=${maxBlankPct.toFixed(1)}%<=15%, maxCalls=${maxCalls8}<=190, maxTris=${maxTris8}<=1.8M, pl-south-arch ${farArch.mode}@${farArch.distM}m -> ${nearArch.mode}@${nearArch.distM}m)`,
    );
  }

  // Walk forward on the coral shoal ground and verify hero moves & animates walk state with zero footstep SFX
  const z0 = await E(() => window.__seer.walker.z);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(
    (startZ) => (window.__seer?.walker?.z ?? startZ) < startZ - 0.8,
    z0,
    { timeout: 30000 },
  );
  const walkingAnim = await E(() => window.__seer.robotView.getAnimationState());
  await page.keyboard.up('KeyW');
  const walked = await E(() => ({
    z: window.__seer.walker.z,
    y: window.__seer.walker.y,
    heroZ: window.__seer.robotView.group.position.z,
    steps: window.__seer.walker.steps,
    footstepCount: window.__seer.sfx.counts.footstep ?? 0,
  }));
  assert.ok(walked.z < z0 - 0.8, `walker did not move: ${z0.toFixed(2)} -> ${walked.z.toFixed(2)}`);
  assert.ok(walked.y >= -0.3, `walker dropped: y=${walked.y.toFixed(2)}`);
  assert.ok(Math.abs(walked.heroZ - walked.z) < 0.05, 'hero mesh tracks walker position');
  assert.ok(
    walkingAnim.state === 'walk' || walkingAnim.state === 'run',
    `expected hero animation state 'walk'|'run' while moving, got '${walkingAnim.state}'`,
  );
  assert.ok(walkingAnim.walkWeight > 0.25, `hero walkWeight too low while moving: ${walkingAnim.walkWeight}`);
  assert.equal(walked.footstepCount, 0, `footstep SFX must stay silent while walking, got ${walked.footstepCount}`);
  step(
    `hero walked z ${z0.toFixed(2)} -> ${walked.z.toFixed(2)} (y=${walked.y.toFixed(2)}, steps=${walked.steps}, footstepSfx=0, anim=${walkingAnim.state} w=${walkingAnim.walkWeight})`,
  );

  // Reset button returns hero to spawn
  await E(() =>
    document
      .getElementById('osResetBtn')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })),
  );
  await page.waitForFunction(
    () => Math.abs(window.__seer.walker.z - window.__seer.oceanStar.world.spawn.z) < 0.05,
    undefined,
    { timeout: 15000 },
  );

  // 6s continuous walking anti-jitter & smoothness gate (360 frames @ 60fps: straight, sharp 90°/180° turns,
  // half-speed continuous response, start/stop <= 0.2s transition, eased bob & staggered limbs, damped camera)
  const walkSmooth = await E(() => {
    const { oceanStar, robotView, sfx, cam } = window.__seer;
    const scene = robotView.group.parent;
    const camera = scene.children.find((c) => c.isPerspectiveCamera);
    const dt = 1 / 60;
    const ctrl = {
      moveX: 0,
      moveY: 0,
      run: false,
      consumeLook() {
        return { dx: 0, dy: 0 };
      },
    };
    const stepSim = (tSec) => oceanStar.update(tSec, dt, camera, ctrl, cam, sfx);

    const origPlay = sfx.play.bind(sfx);
    const playedEvents = [];
    const footstepCountBefore = sfx.counts.footstep ?? 0;
    sfx.play = (name) => {
      playedEvents.push(name);
      return origPlay(name);
    };

    try {
      // A) Continuous 6s walk (360 frames) with straight segments + sharp 90° and 180° turns inside clearing
      oceanStar.resetToSpawn(cam);
      const stepsBefore6s = oceanStar.walker.steps;
      let simT = 100.0;
      for (let i = 0; i < 6; i++) {
        simT += dt;
        stepSim(simT);
      }

      const samples = [];
      for (let f = 0; f < 360; f++) {
        const s = f * dt;
        if (s < 1.5) {
          ctrl.moveX = 0;
          ctrl.moveY = 1; // forward (-Z)
        } else if (s < 2.6) {
          ctrl.moveX = 1;
          ctrl.moveY = 0; // sharp 90° right (+X)
        } else if (s < 4.1) {
          ctrl.moveX = 0;
          ctrl.moveY = -1; // sharp 90° back (+Z)
        } else if (s < 5.0) {
          ctrl.moveX = -1;
          ctrl.moveY = 0; // sharp 90° left (-X)
        } else {
          ctrl.moveX = 1;
          ctrl.moveY = 0; // instant 180° reversal (+X)
        }
        ctrl.run = false;
        simT += dt;
        stepSim(simT);

        const h = robotView.group;
        const st = robotView.getAnimState();
        samples.push({
          hx: h.position.x,
          hy: h.position.y,
          hz: h.position.z,
          heading: h.rotation.y,
          phaseRad: st.walkPhaseRad,
          gait: st.gait,
          omega: st.strideOmega,
          bobY: st.bobY,
          limbs: { ...st.limbs },
          cx: camera.position.x,
          cy: camera.position.y,
          cz: camera.position.z,
        });
      }
      const walkerStepsIn6s = oceanStar.walker.steps - stepsBefore6s;

    let maxDispM = 0;
    let maxHeadingDeg = 0;
    let maxPhaseDelta = 0;
    let minPhaseDelta = Infinity;
    let maxBobDeltaM = 0;
    let maxLimbDelta = 0;
    let leftLegMin = Infinity;
    let leftLegMax = -Infinity;
    let leftArmMin = Infinity;
    let leftArmMax = -Infinity;
    const camSpeeds = [];

    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1];
      const b = samples[i];
      const disp = Math.hypot(b.hx - a.hx, b.hy - a.hy, b.hz - a.hz);
      if (disp > maxDispM) maxDispM = disp;

      let dHead = b.heading - a.heading;
      while (dHead > Math.PI) dHead -= Math.PI * 2;
      while (dHead < -Math.PI) dHead += Math.PI * 2;
      const dHeadDeg = Math.abs(dHead) * (180 / Math.PI);
      if (dHeadDeg > maxHeadingDeg) maxHeadingDeg = dHeadDeg;

      const dPhase = b.phaseRad - a.phaseRad;
      if (Math.abs(dPhase) > maxPhaseDelta) maxPhaseDelta = Math.abs(dPhase);
      if (dPhase < minPhaseDelta) minPhaseDelta = dPhase;

      const dBob = Math.abs(b.bobY - a.bobY);
      if (dBob > maxBobDeltaM) maxBobDeltaM = dBob;

      for (const k of ['leftLeg', 'rightLeg', 'leftArm', 'rightArm']) {
        const dl = Math.abs(b.limbs[k] - a.limbs[k]);
        if (dl > maxLimbDelta) maxLimbDelta = dl;
      }
      if (b.limbs.leftLeg < leftLegMin) leftLegMin = b.limbs.leftLeg;
      if (b.limbs.leftLeg > leftLegMax) leftLegMax = b.limbs.leftLeg;
      if (b.limbs.leftArm < leftArmMin) leftArmMin = b.limbs.leftArm;
      if (b.limbs.leftArm > leftArmMax) leftArmMax = b.limbs.leftArm;

      camSpeeds.push(Math.hypot(b.cx - a.cx, b.cy - a.cy, b.cz - a.cz) / dt);
    }

    const meanCamSpeed = camSpeeds.reduce((acc, v) => acc + v, 0) / Math.max(1, camSpeeds.length);
    const maxCamSpeed = Math.max(...camSpeeds);
    const camSpikeRatio = meanCamSpeed > 1e-6 ? maxCamSpeed / meanCamSpeed : Infinity;
    const totalPhaseRad = samples[samples.length - 1].phaseRad - samples[0].phaseRad;

    // B) Continuous speed-driven gait/frequency check (half stick vs full stick — not binary!)
    oceanStar.resetToSpawn(cam);
    ctrl.moveX = 0;
    ctrl.moveY = 0.45;
    for (let i = 0; i < 45; i++) {
      simT += dt;
      stepSim(simT);
    }
    const halfSt = robotView.getAnimState();

    ctrl.moveY = 1.0;
    for (let i = 0; i < 45; i++) {
      simT += dt;
      stepSim(simT);
    }
    const fullSt = robotView.getAnimState();

    // C) Start & stop <= 0.2s smooth transition check (12 frames @ 60fps = 0.20s)
    oceanStar.resetToSpawn(cam);
    ctrl.moveX = 0;
    ctrl.moveY = 0;
    simT += dt;
    stepSim(simT);
    let prevGait = robotView.getAnimState().gait;
    let maxStartGaitJump = 0;
    ctrl.moveY = 1.0;
    for (let i = 0; i < 12; i++) {
      simT += dt;
      stepSim(simT);
      const g = robotView.getAnimState().gait;
      if (Math.abs(g - prevGait) > maxStartGaitJump) maxStartGaitJump = Math.abs(g - prevGait);
      prevGait = g;
    }
    const gaitAfterStart200ms = prevGait;

    // Settle to full walk then release for 0.20s
    for (let i = 0; i < 20; i++) {
      simT += dt;
      stepSim(simT);
    }
    prevGait = robotView.getAnimState().gait;
    let maxStopGaitJump = 0;
    ctrl.moveY = 0;
    for (let i = 0; i < 12; i++) {
      simT += dt;
      stepSim(simT);
      const g = robotView.getAnimState().gait;
      if (Math.abs(g - prevGait) > maxStopGaitJump) maxStopGaitJump = Math.abs(g - prevGait);
      prevGait = g;
    }
    const gaitAfterStop200ms = prevGait;

      // D) Sprint segment (1s @ 60fps) must also emit zero locomotion SFX
      oceanStar.resetToSpawn(cam);
      ctrl.moveX = 0;
      ctrl.moveY = 1.0;
      ctrl.run = true;
      for (let i = 0; i < 60; i++) {
        simT += dt;
        stepSim(simT);
      }
      ctrl.run = false;

      // Restore spawn cleanly after simulation
      oceanStar.resetToSpawn(cam);
      simT += dt;
      stepSim(simT);

      const footstepCountTotal = sfx.counts.footstep ?? 0;
      return {
        maxDispCm: maxDispM * 100,
        maxHeadingDeg,
        maxPhaseDelta,
        minPhaseDelta,
        totalPhaseRad,
        maxBobDeltaMm: maxBobDeltaM * 1000,
        maxLimbDelta,
        leftLegSpan: leftLegMax - leftLegMin,
        leftArmSpan: leftArmMax - leftArmMin,
        meanCamSpeed,
        maxCamSpeed,
        camSpikeRatio,
        halfGait: halfSt.gait,
        fullGait: fullSt.gait,
        halfOmega: halfSt.strideOmega,
        fullOmega: fullSt.strideOmega,
        maxStartGaitJump,
        gaitAfterStart200ms,
        maxStopGaitJump,
        gaitAfterStop200ms,
        walkerStepsIn6s,
        footstepSpyCalls: playedEvents.filter((n) => n === 'footstep').length,
        walkRunSfxCalls: playedEvents.length,
        footstepCountDelta: footstepCountTotal - footstepCountBefore,
        footstepCountTotal,
      };
    } finally {
      sfx.play = origPlay;
    }
  });

  assert.ok(walkSmooth.maxDispCm <= 4.0, `adjacent frame displacement ${walkSmooth.maxDispCm.toFixed(2)}cm > 4cm`);
  assert.ok(walkSmooth.maxHeadingDeg <= 8.0, `adjacent frame heading delta ${walkSmooth.maxHeadingDeg.toFixed(2)}° > 8°`);
  assert.ok(walkSmooth.maxPhaseDelta <= 0.35, `adjacent frame phase delta ${walkSmooth.maxPhaseDelta.toFixed(3)}rad > 0.35rad`);
  assert.ok(walkSmooth.minPhaseDelta >= -1e-6, `walk phase jumped backwards: ${walkSmooth.minPhaseDelta}`);
  assert.ok(walkSmooth.totalPhaseRad > 25, `walk phase barely advanced over 6s: ${walkSmooth.totalPhaseRad.toFixed(2)}rad`);
  assert.ok(walkSmooth.camSpikeRatio <= 3.0, `camera speed spike ${walkSmooth.camSpikeRatio.toFixed(2)}x > 3x mean`);
  assert.ok(walkSmooth.maxBobDeltaMm <= 8.0, `vertical bob jumped ${walkSmooth.maxBobDeltaMm.toFixed(2)}mm/frame`);
  assert.ok(walkSmooth.maxLimbDelta <= 0.18, `limb swing snapped ${walkSmooth.maxLimbDelta.toFixed(3)}/frame`);
  assert.ok(walkSmooth.leftLegSpan > 0.8 && walkSmooth.leftArmSpan > 0.6, `limbs not animating (leg=${walkSmooth.leftLegSpan.toFixed(2)}, arm=${walkSmooth.leftArmSpan.toFixed(2)})`);
  assert.ok(
    walkSmooth.halfGait > 0.15 && walkSmooth.halfGait < walkSmooth.fullGait * 0.85,
    `gait amplitude appears binary: half=${walkSmooth.halfGait.toFixed(3)} vs full=${walkSmooth.fullGait.toFixed(3)}`,
  );
  assert.ok(
    walkSmooth.halfOmega > walkSmooth.fullOmega * 0.15 && walkSmooth.halfOmega < walkSmooth.fullOmega * 0.85,
    `step frequency appears binary: half=${walkSmooth.halfOmega.toFixed(2)} vs full=${walkSmooth.fullOmega.toFixed(2)}`,
  );
  assert.ok(walkSmooth.maxStartGaitJump < 0.35 && walkSmooth.gaitAfterStart200ms >= 0.72, `start transition invalid: jump=${walkSmooth.maxStartGaitJump.toFixed(3)}, @200ms=${walkSmooth.gaitAfterStart200ms.toFixed(3)}`);
  assert.ok(walkSmooth.maxStopGaitJump < 0.35 && walkSmooth.gaitAfterStop200ms <= 0.28, `stop transition invalid: jump=${walkSmooth.maxStopGaitJump.toFixed(3)}, @200ms=${walkSmooth.gaitAfterStop200ms.toFixed(3)}`);
  assert.ok(walkSmooth.walkerStepsIn6s > 0, `walker must advance steps during 6s walk, got ${walkSmooth.walkerStepsIn6s}`);
  assert.equal(walkSmooth.footstepSpyCalls, 0, `footstep spy calls over 6s walk = ${walkSmooth.footstepSpyCalls} !== 0`);
  assert.equal(walkSmooth.walkRunSfxCalls, 0, `unexpected SFX played during 6s walk/run: ${walkSmooth.walkRunSfxCalls}`);
  assert.equal(walkSmooth.footstepCountDelta, 0, `sfx.counts.footstep increased by ${walkSmooth.footstepCountDelta}`);
  assert.equal(walkSmooth.footstepCountTotal, 0, `sfx.counts.footstep total = ${walkSmooth.footstepCountTotal} !== 0`);
  step(
    `6s walk smoothness + silent footsteps ok (steps=${walkSmooth.walkerStepsIn6s}, footstepSfx=0, maxDisp=${walkSmooth.maxDispCm.toFixed(2)}cm<=4, maxHead=${walkSmooth.maxHeadingDeg.toFixed(2)}°<=8, maxΔφ=${walkSmooth.maxPhaseDelta.toFixed(3)}<=0.35, camSpike=${walkSmooth.camSpikeRatio.toFixed(2)}x<=3, bobΔ=${walkSmooth.maxBobDeltaMm.toFixed(2)}mm, limbΔ=${walkSmooth.maxLimbDelta.toFixed(3)})`,
  );

  // Sprint ("冲刺" 1.9x + trail) & Underwater 3D Ascend / Hover / Descend gate (A37 + A28 camera follow)
  const moveGate = await E(() => {
    const { oceanStar, robotView, sfx, cam, hud } = window.__seer;
    const camera = window.__seer.camera || robotView.group.parent.children.find((c) => c.isPerspectiveCamera);
    const dt = 1 / 60;
    const ctrl = {
      moveX: 0,
      moveY: 0,
      run: false,
      ascend: false,
      descend: false,
      consumeLook() {
        return { dx: 0, dy: 0 };
      },
    };
    const tick = (tSec) => {
      oceanStar.update(tSec, dt, camera, ctrl, cam, sfx);
      hud.setMoveState({
        running: ctrl.run,
        sprintBlend: oceanStar.walker.sprintBlend,
        swimState: oceanStar.walker.swimState,
        ascendHeld: ctrl.ascend,
        descendHeld: ctrl.descend,
        altitudeM: oceanStar.walker.altitude,
      });
    };

    // 1) Measure steady walk vs sprint (speed >= 1.8x, stride/limb boost, FOV push-in, dust/bubble trail, HUD status)
    oceanStar.resetToSpawn(cam);
    let simT = 200.0;
    ctrl.moveY = 1.0;
    ctrl.run = false;
    let walkMaxLeg = 0;
    for (let i = 0; i < 45; i++) {
      simT += dt;
      tick(simT);
      walkMaxLeg = Math.max(walkMaxLeg, Math.abs(robotView.getAnimState().limbs.leftLeg));
    }
    const walkSpeed = oceanStar.walker.speed;
    const walkOmega = robotView.getAnimState().strideOmega;
    const walkFov = camera.fov;

    // Reset to spawn and sprint forward
    oceanStar.resetToSpawn(cam);
    const dustBeforeSprint = oceanStar.getMovementTelemetry().totalDustSpawned;
    const bubBeforeSprint = oceanStar.getMovementTelemetry().totalBubblesSpawned;
    ctrl.moveY = 1.0;
    ctrl.run = true;
    let sprintMaxLeg = 0;
    for (let i = 0; i < 45; i++) {
      simT += dt;
      tick(simT);
      sprintMaxLeg = Math.max(sprintMaxLeg, Math.abs(robotView.getAnimState().limbs.leftLeg));
    }
    const sprintSpeed = oceanStar.walker.speed;
    const sprintOmega = robotView.getAnimState().strideOmega;
    const sprintFov = camera.fov;
    const sprintAnim = robotView.getAnimationState();
    const sprintTelemetry = oceanStar.getMovementTelemetry();
    const sprintBtn = document.getElementById('osSprintBtn');
    const sprintBtnActive = sprintBtn.classList.contains('is-active');
    const sprintBtnLabel = (sprintBtn.textContent || '').trim();
    const moveStatusEl = document.getElementById('osMoveStatus');
    const sprintHudVisible = !moveStatusEl.classList.contains('is-hidden') && moveStatusEl.dataset.mode === 'sprint';
    const sprintHudText = moveStatusEl.textContent || '';

    // Release sprint while still walking: smooth fallback within 0.3s (18 frames @ 60fps)
    ctrl.run = false;
    let prevSpd = sprintSpeed;
    let maxFallDelta = 0;
    for (let i = 0; i < 18; i++) {
      simT += dt;
      tick(simT);
      const curSpd = oceanStar.walker.speed;
      maxFallDelta = Math.max(maxFallDelta, Math.abs(curSpd - prevSpd));
      prevSpd = curSpd;
    }
    const speedAfter300ms = oceanStar.walker.speed;
    const fovAfter300ms = camera.fov;
    const sprintHudHiddenAfterRelease = moveStatusEl.classList.contains('is-hidden');

    // 2) Underwater ascend (3s) -> release (0.4s vy->0 & hover buoyancy bob) -> descend (3s -> seabed walk restore)
    oceanStar.resetToSpawn(cam);
    ctrl.moveX = 0;
    ctrl.moveY = 0;
    ctrl.run = false;
    ctrl.ascend = false;
    ctrl.descend = false;
    simT += dt;
    tick(simT);
    const startY = oceanStar.walker.y;
    const startCamY = camera.position.y;
    const bubBeforeAscend = oceanStar.getMovementTelemetry().totalBubblesSpawned;

    // Hold ascend for 3.0s (180 frames @ 60fps)
    ctrl.ascend = true;
    let swimMinClearance = Infinity;
    let maxSwimCamDY = 0;
    let maxSwimCamY = camera.position.y;
    let prevCamY = camera.position.y;
    let ascendLeanMin = 0;
    for (let f = 0; f < 180; f++) {
      simT += dt;
      tick(simT);
      const diag = oceanStar.getCameraDiagnostics();
      if (diag.minClearance < swimMinClearance) swimMinClearance = diag.minClearance;
      const dCamY = Math.abs(camera.position.y - prevCamY);
      if (dCamY > maxSwimCamDY) maxSwimCamDY = dCamY;
      if (camera.position.y > maxSwimCamY) maxSwimCamY = camera.position.y;
      prevCamY = camera.position.y;
      const st = robotView.getAnimState();
      if (st.leanX < ascendLeanMin) ascendLeanMin = st.leanX;
    }
    const ascendY3s = oceanStar.walker.y;
    const ascendRise3s = ascendY3s - startY;
    const ascendCamY3s = camera.position.y;
    const ascendBubblesSpawned = oceanStar.getMovementTelemetry().totalBubblesSpawned - bubBeforeAscend;
    const ascendHudMode = moveStatusEl.dataset.mode || '';
    const maxSwimY = oceanStar.getMovementTelemetry().maxSwimY;
    const waterSurfaceY = oceanStar.getMovementTelemetry().waterSurfaceY;

    // Release ascend -> verify smooth damping & vy == 0 within 0.4s (24 frames @ 60fps)
    const vyBeforeRelease = oceanStar.walker.vy;
    ctrl.ascend = false;
    simT += dt;
    tick(simT);
    const vyAfter1Frame = oceanStar.walker.vy;
    for (let f = 1; f < 24; f++) {
      simT += dt;
      tick(simT);
      const diag = oceanStar.getCameraDiagnostics();
      if (diag.minClearance < swimMinClearance) swimMinClearance = diag.minClearance;
      const dCamY = Math.abs(camera.position.y - prevCamY);
      if (dCamY > maxSwimCamDY) maxSwimCamDY = dCamY;
      prevCamY = camera.position.y;
    }
    const vyAfter04s = oceanStar.walker.vy;
    const hoverSwimState = oceanStar.walker.swimState;
    const hoverHudMode = moveStatusEl.dataset.mode || '';

    // Observe gentle hover buoyancy bobbing over 2.5s
    let hoverBobMin = Infinity;
    let hoverBobMax = -Infinity;
    for (let f = 0; f < 150; f++) {
      simT += dt;
      tick(simT);
      const b = oceanStar.walker.hoverBobY;
      if (b < hoverBobMin) hoverBobMin = b;
      if (b > hoverBobMax) hoverBobMax = b;
      const dCamY = Math.abs(camera.position.y - prevCamY);
      if (dCamY > maxSwimCamDY) maxSwimCamDY = dCamY;
      prevCamY = camera.position.y;
    }

    // Hold descend for 3.0s (180 frames @ 60fps) -> lands on seabed & restores ground walking
    const bubBeforeDescend = oceanStar.getMovementTelemetry().totalBubblesSpawned;
    ctrl.descend = true;
    let descendLeanMax = 0;
    let landed = false;
    for (let f = 0; f < 180; f++) {
      simT += dt;
      tick(simT);
      const diag = oceanStar.getCameraDiagnostics();
      if (diag.minClearance < swimMinClearance) swimMinClearance = diag.minClearance;
      const dCamY = Math.abs(camera.position.y - prevCamY);
      if (dCamY > maxSwimCamDY) maxSwimCamDY = dCamY;
      prevCamY = camera.position.y;
      const st = robotView.getAnimState();
      if (!oceanStar.walker.grounded && st.leanX > descendLeanMax) descendLeanMax = st.leanX;
      if (oceanStar.walker.grounded) landed = true;
    }
    ctrl.descend = false;
    const descendBubblesSpawned = oceanStar.getMovementTelemetry().totalBubblesSpawned - bubBeforeDescend;
    const landedGrounded = oceanStar.walker.grounded;
    const landedSwimState = oceanStar.walker.swimState;
    const landedWalkerErrCm = Math.abs(oceanStar.walker.y - startY) * 100;
    const landedHeroErrCm = Math.abs(robotView.group.position.y - startY) * 100;

    // Verify walking resumes normally after landing
    const zBeforeResume = oceanStar.walker.z;
    const stepsBeforeResume = oceanStar.walker.steps;
    ctrl.moveY = 1.0;
    for (let f = 0; f < 60; f++) {
      simT += dt;
      tick(simT);
    }
    ctrl.moveY = 0;
    const walkedAfterLand = zBeforeResume - oceanStar.walker.z;
    const stepsAfterLand = oceanStar.walker.steps - stepsBeforeResume;
    const groundedAfterResume = oceanStar.walker.grounded;

    // Sustained ascend to water surface ceiling: hero & camera must NEVER pierce waterSurfaceY
    oceanStar.resetToSpawn(cam);
    ctrl.ascend = true;
    let ceilingMaxHeroY = 0;
    let ceilingMaxCamY = 0;
    for (let f = 0; f < 600; f++) {
      simT += dt;
      tick(simT);
      if (oceanStar.walker.y > ceilingMaxHeroY) ceilingMaxHeroY = oceanStar.walker.y;
      if (camera.position.y > ceilingMaxCamY) ceilingMaxCamY = camera.position.y;
    }
    ctrl.ascend = false;

    // Restore spawn cleanly
    oceanStar.resetToSpawn(cam);
    simT += dt;
    tick(simT);

    return {
      walkSpeed,
      sprintSpeed,
      sprintRatio: sprintSpeed / Math.max(1e-4, walkSpeed),
      walkOmega,
      sprintOmega,
      walkMaxLeg,
      sprintMaxLeg,
      walkFov,
      sprintFov,
      fovAfter300ms,
      sprintAnimState: sprintAnim.state,
      sprintDustSpawned: sprintTelemetry.totalDustSpawned - dustBeforeSprint,
      sprintBubblesSpawned: sprintTelemetry.totalBubblesSpawned - bubBeforeSprint,
      sprintBtnActive,
      sprintBtnLabel,
      sprintHudVisible,
      sprintHudText,
      maxFallDelta,
      speedAfter300ms,
      sprintHudHiddenAfterRelease,
      ascendRise3s,
      ascendY3s,
      maxSwimY,
      waterSurfaceY,
      startCamY,
      ascendCamY3s,
      ascendLeanMin,
      ascendBubblesSpawned,
      ascendHudMode,
      vyBeforeRelease,
      vyAfter1Frame,
      vyAfter04s,
      hoverSwimState,
      hoverHudMode,
      hoverBobSpan: hoverBobMax - hoverBobMin,
      descendLeanMax,
      descendBubblesSpawned,
      landed,
      landedGrounded,
      landedSwimState,
      landedWalkerErrCm,
      landedHeroErrCm,
      walkedAfterLand,
      stepsAfterLand,
      groundedAfterResume,
      swimMinClearance,
      maxSwimCamDY,
      maxSwimCamY,
      ceilingMaxHeroY,
      ceilingMaxCamY,
    };
  });

  assert.equal(moveGate.sprintBtnLabel, '冲刺', `expected sprint button text '冲刺', got '${moveGate.sprintBtnLabel}'`);
  assert.ok(
    moveGate.sprintRatio >= 1.8,
    `e2e sprint ratio ${moveGate.sprintRatio.toFixed(2)}x < 1.8x (walk=${moveGate.walkSpeed.toFixed(2)}, sprint=${moveGate.sprintSpeed.toFixed(2)})`,
  );
  assert.ok(
    moveGate.sprintOmega > moveGate.walkOmega * 1.35,
    `sprint stride omega did not accelerate: walk=${moveGate.walkOmega.toFixed(2)} -> sprint=${moveGate.sprintOmega.toFixed(2)}`,
  );
  assert.ok(
    moveGate.sprintMaxLeg > moveGate.walkMaxLeg * 1.15,
    `sprint limb amplitude did not increase: walk=${moveGate.walkMaxLeg.toFixed(2)} -> sprint=${moveGate.sprintMaxLeg.toFixed(2)}`,
  );
  assert.ok(
    moveGate.walkFov - moveGate.sprintFov >= 2.0,
    `sprint FOV did not push in: walk=${moveGate.walkFov.toFixed(2)}° -> sprint=${moveGate.sprintFov.toFixed(2)}°`,
  );
  assert.ok(
    Math.abs(moveGate.fovAfter300ms - moveGate.walkFov) <= 0.6,
    `sprint FOV did not smoothly return within 0.3s: ${moveGate.fovAfter300ms.toFixed(2)}° vs ${moveGate.walkFov.toFixed(2)}°`,
  );
  assert.ok(moveGate.sprintDustSpawned >= 3, `sprint dust trail not spawned: ${moveGate.sprintDustSpawned}`);
  assert.ok(moveGate.sprintBubblesSpawned >= 3, `sprint bubble trail not spawned: ${moveGate.sprintBubblesSpawned}`);
  assert.equal(moveGate.sprintAnimState, 'run', `expected anim state 'run', got '${moveGate.sprintAnimState}'`);
  assert.equal(moveGate.sprintBtnActive, true, 'sprint button must show active HUD state');
  assert.equal(moveGate.sprintHudVisible, true, 'HUD sprint status pill must be visible during sprint');
  assert.ok(moveGate.sprintHudText.includes('冲刺'), `expected HUD sprint status to say 冲刺, got '${moveGate.sprintHudText}'`);
  assert.ok(
    moveGate.maxFallDelta < (moveGate.sprintSpeed - moveGate.walkSpeed) * 0.45,
    `sprint release snapped abruptly: maxFallDelta=${moveGate.maxFallDelta.toFixed(3)}`,
  );
  assert.ok(
    moveGate.speedAfter300ms <= moveGate.walkSpeed * 1.06,
    `sprint speed did not fall back within 0.3s: ${moveGate.speedAfter300ms.toFixed(2)} vs walk ${moveGate.walkSpeed.toFixed(2)}`,
  );
  assert.equal(moveGate.sprintHudHiddenAfterRelease, true, 'HUD sprint status pill must hide after release');

  assert.ok(
    moveGate.ascendRise3s >= 2.5,
    `3s ascend rose only ${moveGate.ascendRise3s.toFixed(2)}m < 2.5m`,
  );
  assert.ok(
    moveGate.ascendY3s <= moveGate.maxSwimY + 0.01 && moveGate.ceilingMaxHeroY <= moveGate.maxSwimY + 0.01,
    `ascend exceeded safe water surface ceiling: y3s=${moveGate.ascendY3s.toFixed(2)}, ceilY=${moveGate.ceilingMaxHeroY.toFixed(2)} > ${moveGate.maxSwimY}`,
  );
  assert.ok(
    moveGate.ceilingMaxCamY < moveGate.waterSurfaceY,
    `camera breached water surface dome: maxCamY=${moveGate.ceilingMaxCamY.toFixed(2)} >= ${moveGate.waterSurfaceY}`,
  );
  assert.ok(
    moveGate.ascendCamY3s - moveGate.startCamY >= 2.0,
    `camera did not follow hero vertically during ascend: ΔcamY=${(moveGate.ascendCamY3s - moveGate.startCamY).toFixed(2)}m`,
  );
  assert.ok(
    moveGate.ascendLeanMin <= -0.10,
    `hero posture did not tilt upward on ascend: leanMin=${moveGate.ascendLeanMin.toFixed(3)}rad`,
  );
  assert.ok(moveGate.ascendBubblesSpawned >= 8, `ascend bubble trail too sparse: ${moveGate.ascendBubblesSpawned}`);
  assert.equal(moveGate.ascendHudMode, 'ascend', `expected HUD mode 'ascend', got '${moveGate.ascendHudMode}'`);
  assert.ok(
    moveGate.vyAfter1Frame > moveGate.vyBeforeRelease * 0.4 && moveGate.vyAfter1Frame < moveGate.vyBeforeRelease,
    `vertical stop snapped abruptly instead of damping: ${moveGate.vyBeforeRelease.toFixed(2)} -> ${moveGate.vyAfter1Frame.toFixed(2)}`,
  );
  assert.ok(
    Math.abs(moveGate.vyAfter04s) <= 0.02,
    `vertical velocity did not return to 0 within 0.4s: vy=${moveGate.vyAfter04s.toFixed(4)}`,
  );
  assert.equal(moveGate.hoverSwimState, 'hovering', `expected swimState='hovering', got '${moveGate.hoverSwimState}'`);
  assert.equal(moveGate.hoverHudMode, 'hover', `expected HUD mode 'hover', got '${moveGate.hoverHudMode}'`);
  assert.ok(
    moveGate.hoverBobSpan >= 0.06 && moveGate.hoverBobSpan <= 0.24,
    `hover buoyancy bobbing span invalid: ${moveGate.hoverBobSpan.toFixed(4)}m`,
  );
  assert.ok(
    moveGate.descendLeanMax >= 0.12,
    `hero posture did not tilt downward on descend: leanMax=${moveGate.descendLeanMax.toFixed(3)}rad`,
  );
  assert.ok(moveGate.descendBubblesSpawned >= 8, `descend bubble trail too sparse: ${moveGate.descendBubblesSpawned}`);
  assert.equal(moveGate.landed, true, '3s descend did not reach seabed');
  assert.equal(moveGate.landedGrounded, true, 'hero must be grounded after 3s descend');
  assert.equal(moveGate.landedSwimState, 'ground');
  assert.ok(
    moveGate.landedWalkerErrCm <= 2.0 && moveGate.landedHeroErrCm <= 2.0,
    `seabed landing y error > 2cm (walker=${moveGate.landedWalkerErrCm.toFixed(2)}cm, hero=${moveGate.landedHeroErrCm.toFixed(2)}cm)`,
  );
  assert.ok(
    moveGate.walkedAfterLand >= 1.2 && moveGate.stepsAfterLand >= 1 && moveGate.groundedAfterResume,
    `ground walking did not resume cleanly after descend (walked=${moveGate.walkedAfterLand.toFixed(2)}m, steps=${moveGate.stepsAfterLand}, grounded=${moveGate.groundedAfterResume})`,
  );
  assert.ok(
    moveGate.swimMinClearance >= 0.35,
    `camera clipped obstacle/terrain during vertical swim: minClear=${moveGate.swimMinClearance.toFixed(3)}m < 0.35m`,
  );
  assert.ok(
    moveGate.maxSwimCamDY <= 0.09,
    `camera vertical follow jittered during swim: maxΔY=${moveGate.maxSwimCamDY.toFixed(4)}m/frame`,
  );

  // Also test real Space key + #osAscendBtn & #osDescendBtn pointer hold wiring (zero jump button!)
  const hasJumpBtn = await E(() => Boolean(document.getElementById('osJumpBtn')));
  assert.equal(hasJumpBtn, false, '#osJumpBtn must be completely removed from HUD');
  const yStartReal = await E(() => window.__seer.walker.y);
  await page.keyboard.down('Space');
  await page.waitForFunction((y0) => window.__seer.walker.y > y0 + 0.5, yStartReal, { timeout: 15000 });
  await page.keyboard.up('Space');
  await page.waitForFunction(() => Math.abs(window.__seer.walker.vy) < 0.02, undefined, { timeout: 15000 });
  const hoverAfterSpace = await E(() => ({
    y: window.__seer.walker.y,
    grounded: window.__seer.walker.grounded,
    swimState: window.__seer.walker.swimState,
  }));
  assert.equal(hoverAfterSpace.grounded, false, 'releasing Space must hover underwater, not fall like a jump');
  assert.equal(hoverAfterSpace.swimState, 'hovering');

  // Hold #osAscendBtn to rise further, then hold #osDescendBtn to return to seabed
  await E(() =>
    document
      .getElementById('osAscendBtn')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })),
  );
  await page.waitForFunction((yPrev) => window.__seer.walker.y > yPrev + 0.4, hoverAfterSpace.y, { timeout: 15000 });
  await E(() =>
    document
      .getElementById('osAscendBtn')
      .dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true })),
  );
  await E(() =>
    document
      .getElementById('osDescendBtn')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })),
  );
  await page.waitForFunction(() => window.__seer.walker.grounded === true, undefined, { timeout: 15000 });
  await E(() =>
    document
      .getElementById('osDescendBtn')
      .dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true })),
  );

  step(
    `sprint '${moveGate.sprintBtnLabel}' (${moveGate.sprintRatio.toFixed(2)}x, FOV ${moveGate.walkFov.toFixed(1)}°->${moveGate.sprintFov.toFixed(1)}°->${moveGate.fovAfter300ms.toFixed(1)}°, dust=${moveGate.sprintDustSpawned}, bub=${moveGate.sprintBubblesSpawned}) & underwater swim (3s rise=+${moveGate.ascendRise3s.toFixed(2)}m<=${moveGate.maxSwimY}m, stop@0.4s vy=${moveGate.vyAfter04s.toFixed(3)}, hoverBob=${moveGate.hoverBobSpan.toFixed(3)}m, tilt=${moveGate.ascendLeanMin.toFixed(2)}/${moveGate.descendLeanMax.toFixed(2)}, 3s descend landErr=${moveGate.landedHeroErrCm.toFixed(2)}cm, camClear=${moveGate.swimMinClearance.toFixed(2)}m, maxCamY=${moveGate.ceilingMaxCamY.toFixed(2)}m<${moveGate.waterSurfaceY}m, Space+#osAscendBtn+#osDescendBtn) ok`,
  );

  // A31/A35/A36/A37 Climb, 50°/55° Slope, Stairs Bottom->Top (>=2.5m), Ascend+Descend onto High Step, 2s Front-of-Stairs & Capsule Wall-Slide gate
  const climbGate = await E(() => {
    const { oceanStar, walker, robotView, sfx, cam } = window.__seer;
    const camera = window.__seer.camera || robotView.group.parent.children.find((c) => c.isPerspectiveCamera);
    const dt = 1 / 60;
    const ctrl = {
      moveX: 0,
      moveY: 0,
      run: false,
      ascend: false,
      descend: false,
      consumeLook: () => ({ dx: 0, dy: 0 }),
    };
    let simT = 230.0;
    const tick = () => {
      simT += dt;
      oceanStar.update(simT, dt, camera, ctrl, cam, sfx);
    };

    const telemetry = oceanStar.getMovementTelemetry();
    const terraceSteps = oceanStar.world.steps
      .filter((s) => s.tag === 'terrace-step')
      .sort((a, b) => a.topY - b.topY);
    const step1 = terraceSteps[0];
    const step2 = terraceSteps[1];
    const topStep = terraceSteps[terraceSteps.length - 1];

    // 1) Directly in front of stairs: hold forward for 2.0s (120 frames) -> must advance & climb, never stay in place!
    oceanStar.resetToSpawn(cam);
    const rotY = -0.44;
    const toWorld = (u, s) => {
      const lz = 2.65 - s;
      const c = Math.cos(rotY);
      const sn = Math.sin(rotY);
      return { x: 7.4 + u * c + lz * sn, z: -9.8 - u * sn + lz * c };
    };
    const centerU = (s) => -2.85 + s * 0.44 + Math.sin(s * 0.26) * 0.24;
    const stairStart = toWorld(centerU(-0.8), -0.8);
    const stairSummit = toWorld(centerU(11.4), 11.4);

    walker.reset({ x: stairStart.x, y: 0.35, z: stairStart.z }, Math.PI);
    ctrl.moveX = 0;
    ctrl.moveY = 0;
    for (let i = 0; i < 6; i++) tick();
    const startY = walker.y;

    let maxStallSec = 0;
    let curStallSec = 0;
    let maxHeroStepDY = 0;
    let prevHeroY = robotView.group.position.y;

    for (let f = 0; f < 120; f++) {
      const px = walker.x;
      const pz = walker.z;
      const dx = stairSummit.x - walker.x;
      const dz = stairSummit.z - walker.z;
      cam.yaw = Math.atan2(-dx, -dz);
      ctrl.moveY = 1.0;
      tick();
      const moved = Math.hypot(walker.x - px, walker.z - pz);
      if (moved < 0.004) {
        curStallSec += dt;
        if (curStallSec > maxStallSec) maxStallSec = curStallSec;
      } else {
        curStallSec = 0;
      }
      const hdy = Math.abs(robotView.group.position.y - prevHeroY);
      if (hdy > maxHeroStepDY) maxHeroStepDY = hdy;
      prevHeroY = robotView.group.position.y;
    }
    const dist2s = Math.hypot(walker.x - stairStart.x, walker.z - stairStart.z);
    const yAfter2s = walker.y;

    // 2) Continue walking from stairs bottom all the way to summit (height gain >= 2.5m, zero >0.5s stall)
    for (let f = 0; f < 460; f++) {
      const dx = stairSummit.x - walker.x;
      const dz = stairSummit.z - walker.z;
      if (Math.hypot(dx, dz) < 0.4) break;
      const px = walker.x;
      const pz = walker.z;
      cam.yaw = Math.atan2(-dx, -dz);
      ctrl.moveY = 1.0;
      tick();
      const moved = Math.hypot(walker.x - px, walker.z - pz);
      if (moved < 0.004) {
        curStallSec += dt;
        if (curStallSec > maxStallSec) maxStallSec = curStallSec;
      } else {
        curStallSec = 0;
      }
      const hdy = Math.abs(robotView.group.position.y - prevHeroY);
      if (hdy > maxHeroStepDY) maxHeroStepDY = hdy;
      prevHeroY = robotView.group.position.y;
    }
    ctrl.moveY = 0;
    for (let i = 0; i < 18; i++) tick();
    const summitY = walker.y;
    const summitHeroY = robotView.group.position.y;

    // 2b) A47 Full seabed-to-water-surface continuous walk all the way to summit platform (y = 15.48m, waterSurfaceY - y <= 1.5m, zero >0.5s stall!)
    const fullCenterU = (s) => {
      if (s <= 12.15) return -2.85 + s * 0.44 + Math.sin(s * 0.26) * 0.24;
      const baseU = -2.85 + 12.15 * 0.44 + Math.sin(12.15 * 0.26) * 0.24;
      const baseSlope = 0.44 + Math.cos(12.15 * 0.26) * 0.24 * 0.26;
      const ds = s - 12.15;
      const targetSlope = 0.2;
      const blendLen = 6.0;
      const integral = targetSlope * ds + (baseSlope - targetSlope) * blendLen * (1 - Math.exp(-ds / blendLen));
      return baseU + integral + Math.sin(ds * 0.24) * 0.16;
    };
    const worldToS = (wx, wz) => {
      const dx = wx - 7.4;
      const dz = wz - -9.8;
      const c = Math.cos(rotY);
      const sn = Math.sin(rotY);
      const lz = dx * sn + dz * c;
      return 2.65 - lz;
    };
    walker.reset({ x: stairStart.x, y: 0.35, z: stairStart.z }, Math.PI);
    ctrl.moveX = 0;
    ctrl.moveY = 0;
    for (let i = 0; i < 6; i++) tick();
    let fullMaxStallSec = 0;
    let fullCurStallSec = 0;
    for (let f = 0; f < 1700; f++) {
      const curS = worldToS(walker.x, walker.z);
      if (curS >= 31.0) break;
      const lookS = Math.min(31.4, curS + 2.2);
      const tgt = toWorld(fullCenterU(lookS), lookS);
      const px = walker.x;
      const pz = walker.z;
      cam.yaw = Math.atan2(-(tgt.x - walker.x), -(tgt.z - walker.z));
      ctrl.moveY = 1.0;
      tick();
      if (Math.hypot(walker.x - px, walker.z - pz) < 0.004) {
        fullCurStallSec += dt;
        if (fullCurStallSec > fullMaxStallSec) fullMaxStallSec = fullCurStallSec;
      } else {
        fullCurStallSec = 0;
      }
    }
    ctrl.moveY = 0;
    for (let i = 0; i < 20; i++) tick();
    const fullSummitY = walker.y;
    const fullSummitGrounded = walker.grounded;
    const fullSummitWaterGap = telemetry.waterSurfaceY - fullSummitY;
    const fullSummitCamY = camera.position.y;
    const fullSummitCamClear = oceanStar.getCameraDiagnostics().minClearance;

    // 3) Ascend then descend onto an elevated high terrace step (+0.66m from step-1 to step-3 via underwater vertical movement!)
    const swimFrom = toWorld(centerU(0.45), 0.45);
    const swimTarget = toWorld(centerU(3.35), 3.35);
    walker.reset({ x: swimFrom.x, y: step1.topY, z: swimFrom.z }, Math.PI);
    ctrl.moveX = 0;
    ctrl.moveY = 0;
    ctrl.ascend = false;
    ctrl.descend = false;
    for (let i = 0; i < 6; i++) tick();
    const swimStepBaseY = walker.y;
    const jdx = swimTarget.x - walker.x;
    const jdz = swimTarget.z - walker.z;
    cam.yaw = Math.atan2(-jdx, -jdz);
    // Ascend & swim forward over higher step (s=0.45 -> s=3.35, distance ~2.9m)
    ctrl.moveY = 1.0;
    ctrl.ascend = true;
    for (let f = 0; f < 110; f++) {
      tick();
      if (Math.hypot(swimTarget.x - walker.x, swimTarget.z - walker.z) < 0.35 && walker.y > swimStepBaseY + 0.9) break;
    }
    const swamAboveHighStep = !walker.grounded && walker.swimming && walker.y > swimStepBaseY + 0.7;
    // Descend cleanly onto elevated terrace step & restore ground walking
    ctrl.moveY = 0;
    ctrl.ascend = false;
    ctrl.descend = true;
    let swimLandedHigher = false;
    let swimLandedY = swimStepBaseY;
    for (let f = 0; f < 120; f++) {
      tick();
      if (walker.grounded) {
        swimLandedY = walker.y;
        swimLandedHigher = swimLandedY >= swimStepBaseY + 0.55;
        break;
      }
    }
    ctrl.descend = false;

    // 4) Small rock / boulder capsule wall-slide check (walk toward blob-coral at (4.9, 5.7) and accent-rock-3 at (1.55, 8.2))
    oceanStar.resetToSpawn(cam);
    walker.reset({ x: 3.6, y: 0.15, z: 7.4 }, Math.PI);
    cam.yaw = -0.55; // walk diagonally across foreground stones directly into blob-coral flank
    ctrl.moveY = 1.0;
    let rockMaxStall = 0;
    let rockCurStall = 0;
    for (let f = 0; f < 120; f++) {
      const px = walker.x;
      const pz = walker.z;
      tick();
      if (Math.hypot(walker.x - px, walker.z - pz) < 0.004) {
        rockCurStall += dt;
        if (rockCurStall > rockMaxStall) rockMaxStall = rockCurStall;
      } else {
        rockCurStall = 0;
      }
    }
    const slidPastCoralZ = walker.z;
    ctrl.moveY = 0;

    // 5) Runtime 50° slope passable vs 55° slope blocked verification on live OceanStarWalker
    const makeSlopeWorld = (deg) => {
      const tanA = Math.tan((deg * Math.PI) / 180);
      return {
        ...oceanStar.world,
        colliders: [],
        steps: [],
        terrainHeight: (_x, z) => (z < 0 ? -z * tanA : 0),
      };
    };
    const w50 = makeSlopeWorld(50);
    walker.reset({ x: 0, y: 0, z: 0.8 }, Math.PI);
    for (let f = 0; f < 120; f++) {
      walker.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, w50);
    }
    const slope50ClimbY = walker.y;
    const slope50StopZ = walker.z;
    for (let f = 0; f < 60; f++) {
      walker.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, w50);
    }
    const slope50SlipZ = Math.abs(walker.z - slope50StopZ);

    const w55 = makeSlopeWorld(55);
    walker.reset({ x: 0, y: 0, z: 0.8 }, Math.PI);
    for (let f = 0; f < 120; f++) {
      walker.update(dt, { moveX: 0, moveY: 1, run: false, camYaw: 0, baseWalkSpeed: 2.15 }, w55);
    }
    const slope55ClimbY = walker.y;

    // Restore spawn cleanly
    oceanStar.resetToSpawn(cam);
    tick();

    return {
      maxWalkableSlopeDeg: telemetry.maxWalkableSlopeDeg,
      maxAutoStepHeight: telemetry.maxAutoStepHeight,
      terraceStepCount: terraceSteps.length,
      step1TopY: step1.topY,
      step2TopY: step2.topY,
      topStepTopY: topStep.topY,
      startY,
      dist2s,
      yAfter2s,
      summitY,
      summitHeroY,
      climbGain: summitY - startY,
      maxStallSec,
      maxHeroStepDY,
      fullSummitY,
      fullSummitGrounded,
      fullSummitWaterGap,
      fullMaxStallSec,
      fullSummitCamY,
      fullSummitCamClear,
      waterSurfaceY: telemetry.waterSurfaceY,
      swimStepBaseY,
      swimLandedY,
      swimStepGain: swimLandedY - swimStepBaseY,
      swamAboveHighStep,
      swimLandedHigher,
      rockMaxStall,
      slidPastCoralZ,
      slope50ClimbY,
      slope50SlipZ,
      slope55ClimbY,
    };
  });

  assert.equal(climbGate.maxWalkableSlopeDeg, 50, `maxWalkableSlopeDeg=${climbGate.maxWalkableSlopeDeg} !== 50`);
  assert.equal(climbGate.maxAutoStepHeight, 0.35, `maxAutoStepHeight=${climbGate.maxAutoStepHeight} !== 0.35`);
  assert.ok(climbGate.slope50ClimbY >= 1.5, `runtime 50° slope failed to climb: y=${climbGate.slope50ClimbY.toFixed(2)}`);
  assert.ok(climbGate.slope50SlipZ < 0.001, `runtime 50° slope slipped on stop: dz=${climbGate.slope50SlipZ}`);
  assert.ok(climbGate.slope55ClimbY < 0.25, `runtime 55° slope must be blocked: y=${climbGate.slope55ClimbY.toFixed(2)}`);
  assert.ok(climbGate.dist2s >= 2.5, `stalled in front of stairs over 2s: dist=${climbGate.dist2s.toFixed(2)}m`);
  assert.ok(climbGate.yAfter2s > climbGate.startY + 0.5, `did not ascend stairs in 2s: ${climbGate.startY.toFixed(2)} -> ${climbGate.yAfter2s.toFixed(2)}`);
  assert.ok(climbGate.climbGain >= 2.5, `stair bottom-to-top gain ${climbGate.climbGain.toFixed(2)}m < 2.5m`);
  assert.ok(climbGate.maxStallSec <= 0.5, `stair climb stalled ${climbGate.maxStallSec.toFixed(2)}s > 0.5s`);
  assert.ok(climbGate.maxHeroStepDY <= 0.08, `hero visual Y jumped ${climbGate.maxHeroStepDY.toFixed(3)}m in 1 frame on stairs`);
  assert.equal(climbGate.swamAboveHighStep, true, 'ascend over high terrace step failed to enter swimming mode');
  assert.equal(climbGate.swimLandedHigher, true, `ascend+descend onto elevated step failed: ${climbGate.swimStepBaseY.toFixed(2)} -> ${climbGate.swimLandedY.toFixed(2)}`);
  assert.ok(climbGate.swimStepGain >= 0.55 && climbGate.swimStepGain <= 1.2, `ascend+descend step gain ${climbGate.swimStepGain.toFixed(2)}m outside 0.55..1.2m`);
  assert.ok(climbGate.rockMaxStall <= 0.5, `stalled ${climbGate.rockMaxStall.toFixed(2)}s > 0.5s against foreground coral/rock`);
  assert.equal(climbGate.fullSummitGrounded, true, 'A47 hero must be grounded on top summit platform');
  assert.ok(
    climbGate.fullSummitWaterGap <= 1.5 && climbGate.fullSummitWaterGap >= 0.5,
    `A47 full seabed-to-summit climb height gap to water surface ${climbGate.fullSummitWaterGap.toFixed(2)}m outside [0.5, 1.5]m`,
  );
  assert.ok(
    climbGate.fullMaxStallSec <= 0.5,
    `A47 full seabed-to-summit climb stalled ${climbGate.fullMaxStallSec.toFixed(2)}s > 0.5s`,
  );
  assert.ok(
    climbGate.fullSummitCamY < climbGate.waterSurfaceY && climbGate.fullSummitCamClear >= 0.35,
    `A47 summit camera breached ceiling or clearance: camY=${climbGate.fullSummitCamY.toFixed(2)}m, clear=${climbGate.fullSummitCamClear.toFixed(2)}m`,
  );

  // A47 Snell bright zone & ripples visibility check from the top stair platform (y = 15.48m -> looking up at water dome)
  {
    await E(() => {
      const a47Pos = window.__seer.oceanStar.verifyRuntime().a47StairsAndMountains.summitWorldPos;
      document.getElementById('ocean-star-hud').style.display = 'none';
      window.__seer.oceanStar.setCamera(
        [a47Pos.x, Math.min(16.0, a47Pos.y + 0.5), a47Pos.z],
        [a47Pos.x - 4.0, a47Pos.y + 4.8, a47Pos.z - 6.0],
        54,
        false,
      );
    });
    const sf = await E(() => window.__frames);
    await page.waitForFunction((t) => window.__frames >= t, sf + 2, { timeout: 15000 });
    const snellPng = await page.screenshot({ timeout: 60000 });
    const snellStats = await page.evaluate(async (b64) => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = `data:image/png;base64,${b64}`;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const { data, width: w, height: h } = ctx.getImageData(0, 0, c.width, c.height);
      const yEnd = Math.floor(h * 0.55);
      let sum = 0;
      let sum2 = 0;
      let maxL = 0;
      let brightCount = 0;
      let n = 0;
      for (let y = 0; y < yEnd; y += 2) {
        for (let x = 0; x < w; x += 2) {
          const i = (y * w + x) * 4;
          const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          sum += l;
          sum2 += l * l;
          if (l > maxL) maxL = l;
          if (l >= 175) brightCount++;
          n++;
        }
      }
      const mean = sum / Math.max(1, n);
      const std = Math.sqrt(Math.max(0, sum2 / Math.max(1, n) - mean * mean));
      return { mean, std, maxL, brightFrac: brightCount / Math.max(1, n) };
    }, snellPng.toString('base64'));
    await E(() => {
      document.getElementById('ocean-star-hud').style.display = '';
      window.__seer.oceanStar.resetToSpawn(window.__seer.cam);
    });
    assert.ok(
      snellStats.maxL >= 190 && snellStats.mean >= 135 && snellStats.brightFrac >= 0.12 && snellStats.std >= 6,
      `A47 summit water-surface Snell bright zone / ripples not visible: ${JSON.stringify(snellStats)}`,
    );
    step(
      `A47 seabed-to-summit climb & Snell water surface ok (summitY=${climbGate.fullSummitY.toFixed(2)}m, waterGap=${climbGate.fullSummitWaterGap.toFixed(2)}m<=1.5m, maxStall=${climbGate.fullMaxStallSec.toFixed(2)}s<=0.5s, Snell maxL=${snellStats.maxL.toFixed(0)} mean=${snellStats.mean.toFixed(1)} bright=${(snellStats.brightFrac * 100).toFixed(1)}% std=${snellStats.std.toFixed(1)})`,
    );
  }
  step(
    `A31/A35/A36/A37 climb+swim gate ok (50° climb=${climbGate.slope50ClimbY.toFixed(2)}m slip=0, 55° blocked=${climbGate.slope55ClimbY.toFixed(2)}m, autoStep=0.35m, 2sFront=${climbGate.dist2s.toFixed(2)}m, stairs ${climbGate.startY.toFixed(2)}->${climbGate.summitY.toFixed(2)}m [+${climbGate.climbGain.toFixed(2)}m], maxStall=${climbGate.maxStallSec.toFixed(2)}s, maxHeroΔY=${(climbGate.maxHeroStepDY * 100).toFixed(1)}cm, swimStep=+${climbGate.swimStepGain.toFixed(2)}m, rockSlideStall=${climbGate.rockMaxStall.toFixed(2)}s)`,
  );

  // Third-person camera 6-invariant gate (① no-clip >=0.35m, ② stair/slope smoothness, ③ occlusion >=12%,
  // ④ follow orbit stability & <=0.4s stop convergence, ⑤ mode/override recovery, ⑥ smooth orientation switch)
  const camGate = await E(() => {
    const { oceanStar, walker, robotView, sfx, cam, post } = window.__seer;
    const camera = window.__seer.camera || robotView.group.parent.children.find((c) => c.isPerspectiveCamera);
    const dt = 1 / 60;
    const ctrl = { moveX: 0, moveY: 0, run: false, ascend: false, descend: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
    let simT = 260.0;
    const stepSim = () => {
      simT += dt;
      oceanStar.update(simT, dt, camera, ctrl, cam, sfx);
    };

    // ① + ② + ④: Stair climb up sandstone-terrace steps & sudden stop <= 0.4s convergence
    oceanStar.resetToSpawn(cam);
    walker.x = 4.2;
    walker.z = -5.4;
    cam.yaw = -0.44;
    cam.pitch = 0.09;
    for (let i = 0; i < 45; i++) stepSim();
    let minClearance = Infinity;
    let maxStepCamDY = 0;
    let maxStepDirDeg = 0;
    let prevY = camera.position.y;
    const prevFwd = camera.position.clone();
    const curFwd = camera.position.clone();
    camera.getWorldDirection(prevFwd);
    ctrl.moveY = 1.0;
    for (let i = 0; i < 144; i++) {
      stepSim();
      const diag = oceanStar.getCameraDiagnostics();
      if (diag.minClearance < minClearance) minClearance = diag.minClearance;
      const dy = Math.abs(camera.position.y - prevY);
      if (dy > maxStepCamDY) maxStepCamDY = dy;
      prevY = camera.position.y;
      camera.getWorldDirection(curFwd);
      const deg = (Math.acos(Math.max(-1, Math.min(1, prevFwd.dot(curFwd)))) * 180) / Math.PI;
      if (deg > maxStepDirDeg) maxStepDirDeg = deg;
      prevFwd.copy(curFwd);
    }
    ctrl.moveY = 0;
    const stopPos = [];
    for (let i = 0; i < 60; i++) {
      stepSim();
      stopPos.push(camera.position.clone());
      const diag = oceanStar.getCameraDiagnostics();
      if (diag.minClearance < minClearance) minClearance = diag.minClearance;
    }
    const finalP = stopPos[stopPos.length - 1];
    const stopErrAt04s = stopPos[24].distanceTo(finalP);
    const stopSpeedAt04s = stopPos[24].distanceTo(stopPos[23]) / dt;

    // ④: Open-clearing 180° orbit stability (zero chord-cutting / tail-whip)
    oceanStar.resetToSpawn(cam);
    walker.x = 0.2;
    walker.z = -1.2;
    walker.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, oceanStar.world);
    cam.zoom = 0.58;
    for (let i = 0; i < 30; i++) stepSim();
    const orbitBase = Math.hypot(camera.position.x - robotView.group.position.x, camera.position.z - robotView.group.position.z);
    let maxOrbitDrift = 0;
    for (let i = 0; i < 60; i++) {
      cam.yaw += Math.PI / 60;
      stepSim();
      const d = Math.hypot(camera.position.x - robotView.group.position.x, camera.position.z - robotView.group.position.z);
      if (Math.abs(d - orbitBase) > maxOrbitDrift) maxOrbitDrift = Math.abs(d - orbitBase);
      const diag = oceanStar.getCameraDiagnostics();
      if (diag.minClearance < minClearance) minClearance = diag.minClearance;
    }

    // ③: Occlusion avoidance behind blob-coral & into pitted-cliff (live rendered hero pixels)
    const measureHeroVis = () => {
      const canvas = document.getElementById('game');
      const w = canvas.width;
      const h = canvas.height;
      const gl = post.renderer.getContext();
      const prevVis = robotView.group.visible;
      robotView.group.visible = true;
      post.render();
      const withHero = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, withHero);
      robotView.group.visible = false;
      post.render();
      const noHero = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, noHero);
      robotView.group.visible = prevVis;
      post.render();
      let visPx = 0;
      let minY = h;
      let maxY = -1;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          if (Math.abs(withHero[idx] - noHero[idx]) + Math.abs(withHero[idx + 1] - noHero[idx + 1]) + Math.abs(withHero[idx + 2] - noHero[idx + 2]) > 18) {
            visPx++;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      return { visPx, visHeightFrac: maxY >= minY ? (maxY - minY + 1) / Math.max(1, h) : 0 };
    };

    const occResults = [];
    for (const sc of [
      { name: 'behind-blob-coral', hx: 4.9, hz: 2.6, yaw: 0 },
      { name: 'into-pitted-cliff', hx: -5.8, hz: 0.5, yaw: -Math.PI * 0.5 },
    ]) {
      oceanStar.resetToSpawn(cam);
      walker.x = sc.hx;
      walker.z = sc.hz;
      walker.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: sc.yaw }, oceanStar.world);
      cam.yaw = sc.yaw;
      cam.pitch = 0.09;
      for (let i = 0; i < 90; i++) stepSim();
      const diag = oceanStar.getCameraDiagnostics();
      if (diag.minClearance < minClearance) minClearance = diag.minClearance;
      const hv = measureHeroVis();
      occResults.push({ name: sc.name, clearance: diag.minClearance, ...hv });
    }

    // ⑤: Mode switches (setCamera -> toggleCameraMode & applyPreset('ref4-hero') -> setCameraMode('free-play')) never lock override
    oceanStar.resetToSpawn(cam);
    stepSim();
    oceanStar.setCamera([0, 12, 12], [0, 1, 0], 50, false);
    stepSim();
    const modeAfterToggle = oceanStar.toggleCameraMode();
    for (let i = 0; i < 20; i++) stepSim();
    const pBefore = camera.position.clone();
    ctrl.moveY = 1.0;
    for (let i = 0; i < 50; i++) stepSim();
    ctrl.moveY = 0;
    const movedAfterCustom = camera.position.distanceTo(pBefore);
    const heroVisAfterCustom = robotView.group.visible;

    oceanStar.resetToSpawn(cam);
    stepSim();
    return {
      minClearance,
      maxStepCamDY,
      maxStepDirDeg,
      stopErrAt04s,
      stopSpeedAt04s,
      maxOrbitDrift,
      occResults,
      modeAfterToggle,
      movedAfterCustom,
      heroVisAfterCustom,
    };
  });

  assert.ok(camGate.minClearance >= 0.35, `camera clipped obstacle/terrain: minClearance=${camGate.minClearance.toFixed(3)}m < 0.35m`);
  assert.ok(camGate.maxStepCamDY <= 0.045 && camGate.maxStepDirDeg <= 2.5, `stair cam jump: maxΔY=${camGate.maxStepCamDY.toFixed(4)}m, maxDir=${camGate.maxStepDirDeg.toFixed(2)}°`);
  assert.ok(camGate.stopErrAt04s <= 0.06 && camGate.stopSpeedAt04s <= 0.18, `camera did not converge <=0.4s: err=${camGate.stopErrAt04s.toFixed(4)}m, v=${camGate.stopSpeedAt04s.toFixed(3)}m/s`);
  assert.ok(camGate.maxOrbitDrift <= 0.25, `camera orbit tail-whip/chord-cut: drift=${camGate.maxOrbitDrift.toFixed(3)}m`);
  for (const occ of camGate.occResults) {
    assert.ok(occ.clearance >= 0.35, `occlusion ${occ.name} clipped: ${occ.clearance.toFixed(3)}m`);
    assert.ok(occ.visHeightFrac >= 0.12 && occ.visPx > 1000, `occlusion ${occ.name} hero hidden: visH=${(occ.visHeightFrac * 100).toFixed(1)}%, px=${occ.visPx}`);
  }
  assert.equal(camGate.modeAfterToggle, 'free-play', 'setCamera -> toggleCameraMode locked override');
  assert.equal(camGate.heroVisAfterCustom, true, 'hero stayed hidden after exiting custom override');
  assert.ok(camGate.movedAfterCustom >= 1.2, `camera did not resume follow after override: moved=${camGate.movedAfterCustom.toFixed(2)}m`);
  step(
    `camera 6-invariant gate ok (minClear=${camGate.minClearance.toFixed(3)}m>=0.35, stepΔY=${camGate.maxStepCamDY.toFixed(3)}m, stop@0.4s=${camGate.stopErrAt04s.toFixed(3)}m, orbitDrift=${camGate.maxOrbitDrift.toFixed(3)}m, occVis>=${Math.min(...camGate.occResults.map((o) => Math.round(o.visHeightFrac * 100)))}%, overrideEscape=ok)`,
  );

  // Mute button toggles cleanly & persists; UI confirm SFX remains wired
  const muteState1 = await E(() => {
    const btn = document.getElementById('osMuteBtn');
    btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    return {
      stored: localStorage.getItem('oceanstar.muted'),
      sfxMuted: window.__seer.sfx.muted,
      ariaPressed: btn.getAttribute('aria-pressed'),
      hasClass: btn.classList.contains('is-muted'),
      confirmCount: window.__seer.sfx.counts.confirm ?? 0,
    };
  });
  assert.equal(muteState1.stored, '1');
  assert.equal(muteState1.sfxMuted, true);
  assert.equal(muteState1.ariaPressed, 'true');
  assert.equal(muteState1.hasClass, true);
  assert.ok(muteState1.confirmCount >= 1, `UI confirm SFX should still work, got ${muteState1.confirmCount}`);
  const muteState2 = await E(() => {
    const btn = document.getElementById('osMuteBtn');
    btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    return {
      stored: localStorage.getItem('oceanstar.muted'),
      sfxMuted: window.__seer.sfx.muted,
      ariaPressed: btn.getAttribute('aria-pressed'),
      hasClass: btn.classList.contains('is-muted'),
    };
  });
  assert.equal(muteState2.stored, '0');
  assert.equal(muteState2.sfxMuted, false);
  assert.equal(muteState2.ariaPressed, 'false');
  assert.equal(muteState2.hasClass, false);
  step('Ocean Star HUD reset, UI confirm SFX & mute toggle controls work');

  // Portrait 390x844 layout + smooth FOV/framing transition (⑥): no scroll, DPR <= 2, ZERO jump button,
  // 冲刺/上浮/下沉 3 bottom buttons all >= 48px, glassmorphism & non-overlapping, non-jumping FOV
  const fovBeforePortrait = await E(() => window.__seer.camera.fov);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => window.innerWidth === 390 && window.innerHeight === 844, undefined, {
    timeout: 15000,
  });
  const orientFovSmooth = await E(async () => {
    const fovs = [window.__seer.camera.fov];
    await new Promise((resolve) => {
      let n = 0;
      const tick = () => {
        fovs.push(window.__seer.camera.fov);
        if (++n >= 45) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    let maxStep = 0;
    for (let i = 1; i < fovs.length; i++) {
      maxStep = Math.max(maxStep, Math.abs(fovs[i] - fovs[i - 1]));
    }
    return {
      startFov: fovs[0],
      endFov: fovs[fovs.length - 1],
      maxStep,
      heroH: window.__seer.oceanStar.measureHeroScreenHeightFraction(),
      mode: window.__seer.oceanStar.getCameraMode(),
    };
  });
  assert.ok(orientFovSmooth.maxStep <= 4.5, `portrait switch jumped FOV by ${orientFovSmooth.maxStep.toFixed(2)}° in 1 frame`);
  assert.ok(orientFovSmooth.endFov >= 48 && orientFovSmooth.endFov <= 60, `portrait FOV ${orientFovSmooth.endFov.toFixed(1)}° outside 48..60°`);
  assert.ok(orientFovSmooth.heroH >= 0.16 && orientFovSmooth.heroH <= 0.28, `portrait heroH ${(orientFovSmooth.heroH * 100).toFixed(1)}% outside 16..28%`);
  assert.equal(orientFovSmooth.mode, 'free-play', 'portrait switch must keep free-play mode');
  const portraitCheck = await E(() => {
    const ids = ['osResetBtn', 'osMuteBtn', 'osMapBtn', 'osSprintBtn', 'osAscendBtn', 'osDescendBtn', 'osInventoryBtn'];
    const btns = ids.map((id) => {
      const el = document.getElementById(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        id,
        text: (el.textContent || '').trim(),
        glass: el.classList.contains('os-glass'),
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        w: r.width,
        h: r.height,
      };
    });
    const allHudButtonsText = Array.from(document.querySelectorAll('#ocean-star-hud button')).map((b) =>
      (b.textContent || '').trim(),
    );
    const bannerR = document.getElementById('osZoneBanner').getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      overflowY: document.documentElement.scrollHeight > window.innerHeight,
      dpr: window.__seer.dpr,
      vw: window.innerWidth,
      vh: window.innerHeight,
      hasJumpBtn: Boolean(document.getElementById('osJumpBtn')),
      allHudButtonsText,
      btns,
      banner: { left: bannerR.left, right: bannerR.right, top: bannerR.top, bottom: bannerR.bottom },
    };
  });
  assert.equal(portraitCheck.overflowX, false, 'portrait has horizontal scroll');
  assert.equal(portraitCheck.overflowY, false, 'portrait has vertical scroll');
  assert.ok(portraitCheck.dpr <= 2, `dpr ${portraitCheck.dpr} > 2`);
  assert.equal(portraitCheck.hasJumpBtn, false, 'portrait HUD must not have #osJumpBtn');
  assert.equal(
    portraitCheck.allHudButtonsText.some((t) => t.includes('跳跃') || t.includes('奔跑')),
    false,
    `portrait HUD contains forbidden old button text: ${JSON.stringify(portraitCheck.allHudButtonsText)}`,
  );
  const byId = Object.fromEntries(portraitCheck.btns.filter(Boolean).map((b) => [b.id, b]));
  assert.equal(byId.osSprintBtn?.text, '冲刺', `portrait sprint label expected '冲刺', got '${byId.osSprintBtn?.text}'`);
  assert.equal(byId.osAscendBtn?.text, '上浮', `portrait ascend label expected '上浮', got '${byId.osAscendBtn?.text}'`);
  assert.equal(byId.osDescendBtn?.text, '下沉', `portrait descend label expected '下沉', got '${byId.osDescendBtn?.text}'`);
  for (const b of portraitCheck.btns) {
    assert.ok(b, 'missing required HUD button in portrait');
    assert.equal(b.glass, true, `${b.id} must use glassmorphism (.os-glass)`);
    assert.ok(b.w >= 48 && b.h >= 48, `${b.id} size ${b.w}x${b.h} < 48px`);
    assert.ok(b.left >= 0 && b.right <= portraitCheck.vw + 0.5, `${b.id} outside viewport X`);
    assert.ok(b.top >= 0 && b.bottom <= portraitCheck.vh + 0.5, `${b.id} outside viewport Y`);
    const sepBanner =
      b.right <= portraitCheck.banner.left ||
      portraitCheck.banner.right <= b.left ||
      b.bottom <= portraitCheck.banner.top ||
      portraitCheck.banner.bottom <= b.top;
    assert.ok(sepBanner, `${b.id} overlaps zone banner in portrait`);
  }
  for (let i = 0; i < portraitCheck.btns.length; i++) {
    for (let j = i + 1; j < portraitCheck.btns.length; j++) {
      const a = portraitCheck.btns[i];
      const b = portraitCheck.btns[j];
      const sep = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      assert.ok(sep, `portrait buttons overlap: ${a.id} vs ${b.id}`);
    }
  }
  step(
    `portrait 390x844: no scroll, DPR <= 2, no Jump btn, 冲刺/上浮/下沉 (${byId.osSprintBtn.w}px/${byId.osAscendBtn.w}px/${byId.osDescendBtn.w}px >= 48px) glass & non-overlapping, smooth FOV ${fovBeforePortrait.toFixed(0)}°->${orientFovSmooth.endFov.toFixed(1)}° (maxStep=${orientFovSmooth.maxStep.toFixed(2)}°/f, heroH=${(orientFovSmooth.heroH * 100).toFixed(1)}%)`,
  );
} finally {
  await s1.browser.close().catch(() => {});
}

// ── 2. Direct `?scene=ocean-star` entry still works ──
const qsUrl = `${rootUrl}?scene=ocean-star`;
const s2 = await openOceanStarReady(qsUrl, 390, 844, 2);
try {
  const { page, readyMs } = s2;
  assert.equal(await page.evaluate(() => window.__seer.scene), 'ocean-star');
  assert.equal(await page.evaluate(() => window.__seer.isReady), true);
  assert.equal(await page.evaluate(() => window.__seer.oceanStar.getCameraMode()), 'free-play');
  assert.equal(await page.evaluate(() => window.__seer.oceanStar.isCameraOverridden()), false);
  step(`?scene=ocean-star direct entry ok (${readyMs}ms, free-play follow active)`);
  const shotsDir = process.env.SEER_PRESET_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots') : undefined;
  await verifyPerformance(page);
  const follow = await verifyCompanionFollow(page);
  step(`A61 10s follow: distance σ=${follow.deviation.toFixed(3)}m, peak speed=${(follow.petSpeed / follow.playerSpeed).toFixed(3)}× hero, max step=${follow.maxStep.toFixed(3)}m, clearance ≥${follow.closest.toFixed(3)}m, zero cropped portrait frames at full zoom-out`);
  await verifyPortraitHud(page, uiShotsDir);
  step('A65 portrait HUD: location, reset/sound, help and three round action buttons in reference positions');
  await verifySettingsUi(page, uiShotsDir);
  step('A62 portrait settings white glass, controls and safe area verified');
  const foreground = await verifyHudForeground(page);
  for (const [state, { count, sceneContrast, whiteContrast }] of Object.entries(foreground)) {
    step(`A64 ${state}: ${count}/${count} visible text nodes white, contrast ≥${sceneContrast.toFixed(2)}:1 in game and ≥${whiteContrast.toFixed(2)}:1 over white`);
  }
  await verifyQualityControls(page, shotsDir);
  step('A50/A51 medium default, saved tier, once-per-second FPS, 3 real rendering profiles, textured next frame and stable player/camera');
  await page.keyboard.press('Escape');
  const { frozenLayout, touchYaw, centerX, centerY, minMargin } = await verifyInventory(page,
    process.env.SEER_INVENTORY_SHOTS ? path.join(ROOT, 'e2e/shots/inventory') : undefined);
  step('A59/A60 two bag categories and owned pets, GLB codex thumbnails and links, still front poses and input isolation');
  step(`A72/A73 live GLB nodes, projected center error ≤${(100 * centerX).toFixed(2)}%/${(100 * centerY).toFixed(2)}%, margins ≥${(100 * minMargin).toFixed(1)}%, 120px drag turned ${touchYaw.toFixed(0)}°, bounded pitch, held pose and double-click/tap reset without page scroll`);
  step(`A74 ${frozenLayout.elements} elements match 6742aa6, max position/size delta ${frozenLayout.maxPosition.toFixed(2)}px/${frozenLayout.maxSize.toFixed(2)}px, same order and font sizes`);
  step(`A74 position/size delta variance ${frozenLayout.positionVariance.toFixed(4)}px²/${frozenLayout.sizeVariance.toFixed(4)}px²`);
  step('A75 both first frames contain only GLB model meshes and transparent pixels below the model');
  const { occludedBefore, occluded, matrixHash } = await verifyBattleOcclusion(page,
    process.env.SEER_A85_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a85') : undefined);
  const petPixelPercent = (fractions) => fractions.map((fraction) => `${(fraction * 100).toFixed(2)}%`).join(' / ');
  step(`A85 pet occlusion ${petPixelPercent(occludedBefore)} → ${petPixelPercent(occluded)}, two camera poses, smooth fades and exact instance/collision restore`);
  step(`A85 instance matrix SHA-256 ${matrixHash}`);
  const vfx = await verifyBattleEffects(page,
    process.env.SEER_A87_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a87') : undefined);
  step(`A96 same dash, ${vfx.scale.toFixed(2)}x visible flame height, 3D cast and spray, mesh poses, synchronized hit and cleanup`);
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
  const battle = await verifyOceanStarBattle(page,
    process.env.SEER_BATTLE_SHOTS ? path.join(ROOT, 'e2e/shots/battle') : undefined,
    process.env.SEER_CAPSULE_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a80') : undefined,
    process.env.SEER_A83_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a83') : undefined,
    process.env.SEER_A89_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a89') : undefined,
    process.env.SEER_A93_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a93') : undefined);
  step(`A66/A67 touch and mouse pick, ${battle.introMs.toFixed(0)}ms intro, portrait and landscape combat HUD, PP/damage/log, in-session capture and victory, defeat return, camera return ${battle.cameraError.toFixed(3)}m, ${battle.battleFps.toFixed(1)} battle / ${battle.explorationFps.toFixed(1)} exploration FPS`);
  step('A69/A70 four commands, Tackle and PP, potion stock and healing, flee confirmation, swipeable capsules, all four HP rates, throw effects and shared inventory');
  step('A78 direct moves, focus-only fight button, and disabled moves during animation, enemy turns and at zero PP');
  step(`A79 unchanged battle frame and feed width, no move text overflow. Portrait columns ${battle.columnWidths.map((width) => width.toFixed(2)).join(' / ')} px`);
  step(`A80 shared sRGB texture with mipmaps, 2-triangle capture billboard, ${battle.capsuleFps.toFixed(1)} flight FPS`);
  step('A83 skill, capture and item HUD fades, visible damage and capsule flight, input lock and restoration in portrait and landscape');
  step('A89 Super HP Potion restores up to 150 HP, spends one item, and matches the backpack name, icon and quantity');
  step('A92/A93 five byte-identical capsule PNGs in order, super-tier rate and stock verified, 使用 copy');
} finally {
  await s2.browser.close().catch(() => {});
}

{
  const browser = await launchChromium();
  try {
    await verifySceneAccess(browser, rootUrl, sceneShotsDir);
    step('A108 public deep links with and without dev=1 and three HUD round trips, with loading, walking and retained player state');
    step('A110 star map, locked nodes, portrait layout, contrast, input suspension and scene travel');
    const { shallow, deep, storageKeys } = await verifyDemoSession(browser, qsUrl,
      process.env.SEER_DEMO_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a84') : undefined);
    step(`A84 ${shallow.wildCount} wild Beier, ${deep.wildCount} wild Liyayu and ${deep.pickupCount} pickups, same spawn poses over two refreshes and in isolated contexts, ` +
      'initial stock and codex, preferences-only game storage');
    step(`A84 wild-coordinate SHA-256 ${shallow.coordinates}`);
    step(`A84 entity SHA-256 shallow ${shallow.entities} deep ${deep.entities}`);
    step(`A84 localStorage keys ${JSON.stringify(storageKeys)}`);
    const roster = await verifyRoster(browser, qsUrl,
      process.env.SEER_ROSTER_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a90') : undefined);
    step(`A90 ${roster.captured} unique captures, ${roster.team} party slots, individual detail, rename, lead, release, full-party replacement, codex and refresh`);
    const liyayu = await verifyLiyayu(browser, qsUrl,
      process.env.SEER_A115_SHOTS ? path.join(ROOT, 'docs/reference/oceanstar/shots/a115') : undefined);
    step(`A115 ${liyayu.count} deep-water Liyayu, ${liyayu.asset.bytes} B Meshopt GLB / ${liyayu.asset.triangles} tris per model, ` +
      `+${liyayu.calls} calls / +${liyayu.triangles} tris, ${liyayu.checkedFrames} textured frames, touch battle and capture into party and codex`);
  } finally {
    await browser.close().catch(() => {});
  }
}

// ── 3. Strict §0 failure behavior: blocked GLBs -> stay on loading screen (0 placeholders) -> Retry -> ready ──
{
  const browser = await launchChromium();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await installLoadingProbe(page, Boolean(uiShotsDir));
    await page.addInitScript(() => {
      window.__osErrFired = false;
      window.__osReadyFired = false;
      window.addEventListener('ocean-star:error', () => {
        window.__osErrFired = true;
      });
      window.addEventListener('ocean-star:ready', () => {
        window.__osReadyFired = true;
      });
    });
    page.on('pageerror', (e) => errors.push(String(e)));

    let releaseProgress;
    const heldProgress = new Promise((resolve) => { releaseProgress = resolve; });
    const blockHero = async (route) => {
      await heldProgress;
      await route.abort();
    };
    const blockStarfish = (route) => route.abort();
    const blockShell = (route) => route.abort();
    const blockGround = (route) => route.abort();
    await page.route('**/models/seer-express.glb', blockHero);
    await page.route('**/models/oceanstar/starfish.glb', blockStarfish);
    await page.route('**/models/cc0/lambis_shell.glb', blockShell);
    await page.route('**/textures/oceanstar/coast_sand_01_diff.webp', blockGround);
    await page.route('**/models/oceanstar/{arch-large,arch-small,gate-ruin,blob-green,stairs,cave-glow}.glb', async (route) => {
      await heldProgress;
      await route.continue();
    });

    try {
      await page.goto(`${rootUrl}?glassFallback=0`, { waitUntil: 'commit', timeout: 20000 });
      const contrast = await verifyLoadingProgress(page, uiShotsDir);
      step(`A58 loading white glass, progress and rotating tips verified, contrast >= ${contrast.toFixed(2)}:1`);
    } finally {
      releaseProgress();
    }
    await page.waitForFunction(() => Boolean(window.__osErrFired), undefined, { timeout: 60000 });

    const failState = await page.evaluate(() => {
      const loadingEl = document.getElementById('osLoadingScreen');
      const retryEl = document.getElementById('osRetryBtn');
      const errEl = document.getElementById('osLoadError');
      return {
        isReady: Boolean(window.__seer.isReady),
        revealed: Boolean(window.__seer.oceanStar.revealed),
        heroSource: window.__seer.robotView.source,
        hasPrimitiveRobotNodes: window.__seer.oceanStar.detectPrimitiveRobotNodes(),
        loadingVisible: getComputedStyle(loadingEl).display !== 'none',
        retryVisible: !retryEl.hidden,
        errorText: errEl.textContent || '',
      };
    });

    assert.equal(failState.isReady, false, 'must NOT become ready when assets fail');
    assert.equal(failState.revealed, false, 'must NOT reveal scene when assets fail');
    assert.equal(failState.heroSource, 'error', `expected heroSource 'error', got '${failState.heroSource}'`);
    assert.equal(failState.hasPrimitiveRobotNodes, false, 'must NOT fall back to primitive robot');
    assert.equal(failState.loadingVisible, true, 'loading screen must stay visible on failure');
    assert.equal(failState.retryVisible, true, 'retry button must be visible on failure');
    assert.ok(failState.errorText.length > 0, 'error message must be shown');

    // Ground maps and the textured shell each gate the first frame after the hero and catalog recover.
    await page.unroute('**/models/seer-express.glb', blockHero);
    await page.unroute('**/models/oceanstar/starfish.glb', blockStarfish);
    await page.click('#osRetryBtn');
    await page.waitForFunction(
      () => document.getElementById('osLoadError')?.textContent.includes('coast_sand_01_diff.webp'),
      undefined, { timeout: 30000 },
    );
    assert.equal(await page.evaluate(() => window.__seer.oceanStar.revealed), false, 'the scene must wait for the PBR maps');
    await page.unroute('**/textures/oceanstar/coast_sand_01_diff.webp', blockGround);
    await page.click('#osRetryBtn');
    await page.waitForFunction(() => window.__seer.lastLoadError?.includes('lambis_shell.glb'), undefined, { timeout: 120000 });
    assert.equal(await page.evaluate(() => window.__seer.oceanStar.revealed), false, 'the scene must wait for the textured shell');
    await page.unroute('**/models/cc0/lambis_shell.glb', blockShell);
    await page.click('#osRetryBtn');
    if (uiShotsDir) await captureLoadingCompletion(page, uiShotsDir);
    await page.waitForFunction(() => Boolean(window.__osReadyFired), undefined, { timeout: 120000 });
    await verifyLoadingReveal(page);

    const recovered = await page.evaluate(() => ({
      rt: window.__seer.oceanStar.verifyRuntime(),
      loadingVisible: getComputedStyle(document.getElementById('osLoadingScreen')).display !== 'none',
    }));
    assert.equal(recovered.rt.heroSource, 'express');
    assert.equal(recovered.rt.assets.loaded, recovered.rt.assets.expected);
    assert.equal(recovered.rt.assets.failed, 0);
    assert.equal(recovered.rt.hasPrimitiveRobotNodes, false);
    assert.equal(recovered.rt.density.cc0ShellLoaded, true);
    assert.equal(recovered.rt.postProcess.tier, 'medium', 'fresh direct entry should use medium');
    assert.equal(recovered.loadingVisible, false);
    step('startup retry kept the loading screen until the hero, ground maps and textured shell were ready');
    step('A58 loading 250ms reveal played once, CLS=0');
  } finally {
    await browser.close().catch(() => {});
  }
}

// ── 4. Deferred scene geometry under real network failure, cancellation, retries and eviction ──
{
  const browser = await launchChromium();
  let resumeDelayed;
  const delayed = new Promise((resolve) => { resumeDelayed = resolve; });
  try {
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
    page.on('pageerror', (e) => errors.push(String(e)));
    const url = '**/models/oceanstar-stream/cave-crystal-detail.glb';
    const vista = 'vista-cave-crystal-glb';
    let requests = 0;
    await page.route(url, async (route) => {
      requests++;
      if (requests === 1) return route.abort();
      if (requests === 2) await delayed;
      await route.continue().catch(() => {}); // The second request can already be cancelled by the page.
    });
    await page.goto(highUrl, { waitUntil: 'commit', timeout: 20000 });
    await page.waitForFunction(() => window.__seer?.isReady, undefined, { timeout: 120000 });
    const boot = await page.evaluate(() => ({
      status: window.__seer.oceanStar.getStreamingStatus(),
      manifest: window.__seer.oceanStar.getStreamingManifest(),
    }));
    assert.equal(requests, 0, 'spawn view should not fetch the offscreen detail GLB');
    assert.ok(boot.status.firstFrame.ready && boot.status.firstFrame.realGeometrySlots > 0);
    assert.ok(boot.status.slots.filter((slot) => slot.referenced).every((slot) => slot.displayed !== 'base'));
    assert.deepEqual(boot.status.config.radii, [
      { request: 40, unload: 48 }, { request: 80, unload: 92 }, { request: 160, unload: 184 },
    ]);
    const terrain = boot.manifest.filter((entry) => entry.kind === 'terrain');
    assert.equal(terrain.length, 25);
    assert.ok(terrain.every((entry) =>
      entry.bounds[3] - entry.bounds[0] === 48 && entry.bounds[5] - entry.bounds[2] === 48 &&
      entry.collision === 'heightfield' && entry.levels.some((level) => level.lod === 'base' && level.resident) &&
      [0, 1, 2].every((lod) => entry.levels.some((level) => level.lod === lod))));
    assert.ok(boot.manifest.some((entry) => entry.kind === 'backdrop' && entry.levels[0].resident));
    assert.ok(boot.manifest.some((entry) => entry.kind === 'landmark' && entry.levels.some((level) => !level.resident)));
    assert.ok(boot.manifest.some((entry) => entry.kind === 'prop' && entry.levels.some((level) => !level.resident)));
    assert.ok(boot.manifest.every((entry) =>
      entry.levels.every((level) => level.resident || level.bytes <= boot.status.config.maxGeometryBytes)));
    const batches = await page.evaluate(() => window.__seer.oceanStar.getInstanceLodReport().batches);
    const coral = batches.find((batch) => batch.name === 'orange-tuft-glb-instanced');
    const coralEntries = boot.manifest.filter((entry) => entry.id.startsWith(`${coral.name}:`));
    assert.equal(coralEntries.length, coral.totalCount, 'manifest must include culled resident instances');
    assert.ok(coralEntries.every((entry) => entry.reflection && entry.shadow === Boolean(coral.passes.shadow)));
    assert.ok(!boot.manifest.some((entry) => /-(main|reflection|shadow|shadowFar)-lod\d+:/.test(entry.id)),
      'renderer pass copies must not appear as separate stream entries');
    const material = boot.manifest.find((entry) => entry.id === vista).levels;
    assert.equal(material[0].material.name, 'ocean-star:cave-crystal');
    assert.deepEqual(material[0].material, material[1].material);
    assert.ok(material[0].material.textures.every((hash) => /^[0-9a-f]{64}$/.test(hash)));

    const near = () => page.evaluate(() => {
      const { oceanStar } = window.__seer;
      oceanStar.teleportTo(19, 19, 0);
      oceanStar.setCamera([19, 3, 20], [15, 2, 5], 40, true);
    });
    const leave = (keepCamera) => page.evaluate((keep) => {
      const { oceanStar } = window.__seer;
      oceanStar.teleportTo(-100, -96);
      if (!keep) oceanStar.setCamera([-100, 2, -96], [-128, 2, -111], 40, false);
    }, keepCamera);
    const status = () => page.evaluate(() => window.__seer.oceanStar.getStreamingStatus());
    const detail = (s) => s.resources.find((resource) => resource.key === 'cave-crystal');

    // A close camera cannot request detail while the player is outside the AABB radius.
    await page.evaluate(() => {
      const { oceanStar } = window.__seer;
      oceanStar.teleportTo(-100, -96);
      oceanStar.setCamera([19, 3, 20], [15, 2, 5], 40, false);
    });
    await page.waitForFunction(() => window.__seer.oceanStar.getStreamingStatus().slots
      .some((slot) => slot.id === 'vista-cave-crystal-glb' && slot.referenced && slot.distance > 92));
    assert.equal(requests, 0);

    const retry = page.waitForRequest(
      (request) => request.url().endsWith('cave-crystal-detail.glb') && requests >= 1,
      { timeout: 30000 },
    );
    await near();
    await page.waitForFunction(() => window.__seer.oceanStar.getStreamingStatus().slots
      .some((slot) => slot.id === 'vista-cave-crystal-glb' && slot.levels[0].failures === 1));
    const blocked = await status();
    const coarse = blocked.slots.find((slot) => slot.id === vista);
    assert.equal(coarse.displayed, 'base');
    assert.equal(coarse.material, material[0].material.name);
    assert.ok(coarse.maps.length >= 2);
    const coarseTriangles = await page.evaluate((id) => window.__seer.oceanStar.group.getObjectByName(id).geometry.index.count / 3, vista);
    assert.equal(coarseTriangles, 3474, 'the authored coarse mesh must keep its full triangle count');
    const start = await page.evaluate(() => ({ frames: window.__frames, x: window.__seer.walker.x, z: window.__seer.walker.z }));
    await page.keyboard.down('w');
    await page.waitForFunction(({ frames, x, z }) => window.__frames >= frames + 4 &&
      Math.hypot(x - window.__seer.walker.x, z - window.__seer.walker.z) > 0.02, start);
    await page.keyboard.up('w');
    assert.ok(await page.evaluate(() => window.__seer.isReady));

    await retry;
    // Wait until the interception callback has taken ownership of the retry before leaving.
    await page.waitForFunction(() => window.__seer.oceanStar.getStreamingStatus().resources
      .some((resource) => resource.key === 'cave-crystal' && resource.inFlight));
    assert.equal(requests, 2, 'the failed download should be retried in the background');
    const cancelCount = (await status()).cancelled;
    await leave(false);
    await page.waitForFunction((count) => window.__seer.oceanStar.getStreamingStatus().cancelled > count, cancelCount);
    assert.equal(detail(await status()).refs, 0);
    resumeDelayed();

    await near();
    const fade = await (await page.waitForFunction((id) => {
      const { oceanStar } = window.__seer;
      const active = oceanStar.getStreamingStatus().activeFade;
      if (active?.id !== id || active.progress <= 0 || active.progress >= 1) return false;
      const outgoing = oceanStar.group.getObjectByName(id);
      const incoming = oceanStar.group.getObjectByName(`${id}-stream-fade`);
      return {
        ...active,
        outgoingTriangles: outgoing.geometry.index.count / 3,
        incomingTriangles: incoming.geometry.index.count / 3,
        pairVisible: outgoing.visible && incoming.visible && !outgoing.frustumCulled && !incoming.frustumCulled,
        samePasses: outgoing.layers.mask === incoming.layers.mask && outgoing.castShadow === incoming.castShadow,
      };
    }, vista, { timeout: 30000 })).jsonValue();
    assert.ok(fade.durationMs >= 250 && fade.durationMs <= 400);
    assert.equal(fade.incoming.name, coarse.material);
    assert.deepEqual(fade.incoming, fade.outgoing);
    assert.deepEqual(fade.incoming.maps, coarse.maps);
    assert.doesNotMatch(fade.incoming.name, /default|white|gr[ae]y/i);
    assert.equal(fade.outgoingTriangles, coarseTriangles);
    assert.ok(fade.incomingTriangles > coarseTriangles);
    assert.ok(fade.pairVisible && fade.samePasses, 'both meshes must render through the fade in the same passes');
    await page.waitForFunction(() => window.__seer.oceanStar.getStreamingStatus().resources
      .some((resource) => resource.key === 'cave-crystal' && resource.refs >= 2));
    assert.equal(requests, 3, 'both placements should share the successful detail download');
    const retained = await status();
    assert.ok(retained.peakNewTriangles > 0 && retained.peakNewTriangles <= retained.config.maxNewTriangles);
    assert.ok(retained.queue.peakDownloads <= 2 && retained.queue.peakDecodes <= 1);

    // A camera reference keeps the displayed vista alive even after the unload grace period.
    await leave(true);
    await page.waitForTimeout(2150);
    assert.ok(detail(await status()).refs >= 1);
    await leave(false);
    await page.waitForFunction(() => window.__seer.oceanStar.getStreamingStatus().resources
      .some((resource) => resource.key === 'cave-crystal' && !resource.loaded && resource.refs === 0 && resource.disposals === 1),
    undefined, { timeout: 30000 });
    const unloaded = await status();
    assert.equal(unloaded.slots.find((slot) => slot.id === vista).displayed, 'base');
    assert.deepEqual(unloaded.slots.find((slot) => slot.id === vista).maps, coarse.maps);
    step('streaming kept textured geometry through failure and cancellation, shared the retry, faded and released the fine mesh');
  } finally {
    resumeDelayed();
    await browser.close().catch(() => {});
  }
}

assert.deepEqual(errors, [], `JS errors occurred:\n${errors.join('\n')}`);
console.log('SMOKE OK');
process.exit(0);
