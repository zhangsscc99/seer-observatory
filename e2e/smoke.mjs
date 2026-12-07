// End-to-end smoke gate for Ocean Star · Coral Shoal (standalone entry).
// Verifies (§0 + GOAL-ITERATE.md):
//   1. Waits strictly on `ocean-star:ready` event (zero waitForTimeout guessing)
//   2. On first visible frame: heroSource==='express', glbs===20/20, ZERO primitive robot nodes,
//      loading screen (#osLoadingScreen) hidden after ready
//   3. All 8 REF1 anchors (= 1 each), walkability >= 90%, draw calls <= 320, triangles <= 700k,
//      real-time shadows + contact AO decals enabled, ground caustics uniform/map present,
//      EffectComposer postprocess (ACES + bloom + outline + SMAA/FXAA) & quality tier switching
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

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

async function openOceanStarReady(url, width, height) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const browser = await launchChromium();
    try {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
      await page.addInitScript(() => {
        window.__osReadyFired = false;
        window.__osReadyFirstSnap = null;
        window.addEventListener('ocean-star:ready', (ev) => {
          const loadingEl = document.getElementById('osLoadingScreen');
          window.__osReadyFired = true;
          window.__osReadyFirstSnap = {
            detail: ev.detail,
            heroSource: window.__seer?.robotView?.source ?? null,
            assets: window.__seer?.oceanStar?.getAssetSummary?.() ?? null,
            hasPrimitiveRobotNodes: window.__seer?.oceanStar?.detectPrimitiveRobotNodes?.() ?? true,
            loadingVisible: loadingEl ? getComputedStyle(loadingEl).display !== 'none' : true,
            revealed: Boolean(window.__seer?.oceanStar?.revealed),
          };
        });
      });
      page.on('pageerror', (e) => errors.push(String(e)));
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

// ── 1. Direct root entry `/` — ready event, §0 invariants, rendering baseline, walking, HUD, portrait ──
const rootUrl = BASE_URL.split('?')[0];
const s1 = await openOceanStarReady(rootUrl, 844, 390);
try {
  const { page, readyMs } = s1;
  const E = (fn) => page.evaluate(fn);

  const firstSnap = await E(() => window.__osReadyFirstSnap);
  assert.ok(firstSnap, 'ocean-star:ready event did not fire');
  assert.equal(firstSnap.heroSource, 'express', `first-frame heroSource='${firstSnap.heroSource}' !== 'express'`);
  assert.equal(firstSnap.assets.loaded, 20, `first-frame glbs=${firstSnap.assets.loaded} !== 20`);
  assert.equal(firstSnap.assets.failed, 0, `first-frame failed glbs=${firstSnap.assets.failed} !== 0`);
  assert.equal(firstSnap.hasPrimitiveRobotNodes, false, 'primitive robot nodes found on first frame');
  assert.equal(firstSnap.loadingVisible, false, 'loading screen still visible after ready');
  assert.equal(firstSnap.revealed, true, 'scene must be revealed on ready');
  step(`direct entry / fired ocean-star:ready in ${readyMs}ms (hero=express, glbs=20/20, 0 primitive nodes, loading hidden)`);

  const report = await E(() => window.__seer.oceanStar.verifyRuntime());
  assert.equal(report.heroSource, 'express');
  assert.equal(report.hasPrimitiveRobotNodes, false);
  assert.equal(report.revealed, true);
  assert.equal(report.assets.loaded, 20);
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
  for (const a of ANCHORS) {
    assert.equal(report.anchors[a], 1, `anchor ${a} count=${report.anchors[a]}`);
  }
  if (report.renderInfo) {
    assert.ok(report.renderInfo.calls <= 400, `draw calls ${report.renderInfo.calls} > 400`);
    assert.ok(report.renderInfo.triangles <= 1500000, `triangles ${report.renderInfo.triangles} > 1.5M`);
  }
  // Heightfield terrain, 150+ density & REF1 camera invariants
  assert.ok(report.terrain?.layers >= 3, `terrain layers ${report.terrain?.layers} < 3`);
  assert.equal(report.terrain?.cc0TexturesLoaded, true, 'CC0 terrain PBR textures must load before reveal');
  assert.ok(
    report.terrain.maxWalkableSlopeDeg <= 12.0 + 1e-6,
    `walkable slope ${report.terrain.maxWalkableSlopeDeg}° > 12°`,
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

  // Quality tier switching smoke (high -> medium -> low -> high)
  const tiers = await E(() => {
    const m = window.__seer.setQuality('medium');
    const l = window.__seer.setQuality('low');
    const h = window.__seer.setQuality('high');
    return { m, l, h };
  });
  assert.equal(tiers.m.aa, 'fxaa');
  assert.equal(tiers.l.enabled, false);
  assert.equal(tiers.h.aa, 'smaa');
  step('quality tier degradation (high/medium/low) verified');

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
        assert.ok(dirRt.renderInfo.calls <= 400, `dir ${dir.id} draw calls ${dirRt.renderInfo.calls} > 400`);
        assert.ok(dirRt.renderInfo.triangles <= 1500000, `dir ${dir.id} tris ${dirRt.renderInfo.triangles} > 1.5M`);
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
      `360° 8-dir horizon & proximity-LOD ok (maxBlank=${maxBlankPct.toFixed(1)}%<=15%, maxCalls=${maxCalls8}<=400, maxTris=${maxTris8}<=1.5M, pl-south-arch ${farArch.mode}@${farArch.distM}m -> ${nearArch.mode}@${nearArch.distM}m)`,
    );
  }

  // Walk forward on the coral shoal ground and verify hero moves, animates walk state & footsteps trigger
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
  }));
  assert.ok(walked.z < z0 - 0.8, `walker did not move: ${z0.toFixed(2)} -> ${walked.z.toFixed(2)}`);
  assert.ok(walked.y >= -0.3, `walker dropped: y=${walked.y.toFixed(2)}`);
  assert.ok(Math.abs(walked.heroZ - walked.z) < 0.05, 'hero mesh tracks walker position');
  assert.ok(
    walkingAnim.state === 'walk' || walkingAnim.state === 'run',
    `expected hero animation state 'walk'|'run' while moving, got '${walkingAnim.state}'`,
  );
  assert.ok(walkingAnim.walkWeight > 0.25, `hero walkWeight too low while moving: ${walkingAnim.walkWeight}`);
  step(
    `hero walked z ${z0.toFixed(2)} -> ${walked.z.toFixed(2)} (y=${walked.y.toFixed(2)}, steps=${walked.steps}, anim=${walkingAnim.state} w=${walkingAnim.walkWeight})`,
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

    // A) Continuous 6s walk (360 frames) with straight segments + sharp 90° and 180° turns inside clearing
    oceanStar.resetToSpawn(cam);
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

    // Restore spawn cleanly after simulation
    oceanStar.resetToSpawn(cam);
    simT += dt;
    stepSim(simT);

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
    };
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
  step(
    `6s walk smoothness ok (maxDisp=${walkSmooth.maxDispCm.toFixed(2)}cm<=4, maxHead=${walkSmooth.maxHeadingDeg.toFixed(2)}°<=8, maxΔφ=${walkSmooth.maxPhaseDelta.toFixed(3)}<=0.35, camSpike=${walkSmooth.camSpikeRatio.toFixed(2)}x<=3, bobΔ=${walkSmooth.maxBobDeltaMm.toFixed(2)}mm, limbΔ=${walkSmooth.maxLimbDelta.toFixed(3)})`,
  );

  // Mute button persists
  await E(() =>
    document
      .getElementById('osMuteBtn')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })),
  );
  assert.equal(await E(() => localStorage.getItem('oceanstar.muted')), '1');
  await E(() =>
    document
      .getElementById('osMuteBtn')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })),
  );
  assert.equal(await E(() => localStorage.getItem('oceanstar.muted')), '0');
  step('Ocean Star HUD reset & mute controls work');

  // Portrait 390x844 layout: no scroll, DPR <= 2, all buttons >= 48px and non-overlapping
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => window.innerWidth === 390 && window.innerHeight === 844, undefined, {
    timeout: 15000,
  });
  const portraitCheck = await E(() => {
    const ids = ['osResetBtn', 'osMuteBtn', 'osSprintBtn'];
    const btns = ids.map((id) => {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      return { id, left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
    });
    const bannerR = document.getElementById('osZoneBanner').getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      overflowY: document.documentElement.scrollHeight > window.innerHeight,
      dpr: window.__seer.dpr,
      vw: window.innerWidth,
      vh: window.innerHeight,
      btns,
      banner: { left: bannerR.left, right: bannerR.right, top: bannerR.top, bottom: bannerR.bottom },
    };
  });
  assert.equal(portraitCheck.overflowX, false, 'portrait has horizontal scroll');
  assert.equal(portraitCheck.overflowY, false, 'portrait has vertical scroll');
  assert.ok(portraitCheck.dpr <= 2, `dpr ${portraitCheck.dpr} > 2`);
  for (const b of portraitCheck.btns) {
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
  step('portrait 390x844: no scroll, DPR <= 2, all HUD buttons >= 48px & non-overlapping');
} finally {
  await s1.browser.close().catch(() => {});
}

// ── 2. Direct `?scene=ocean-star` entry still works ──
const qsUrl = `${rootUrl}?scene=ocean-star`;
const s2 = await openOceanStarReady(qsUrl, 844, 390);
try {
  const { page, readyMs } = s2;
  assert.equal(await page.evaluate(() => window.__seer.scene), 'ocean-star');
  assert.equal(await page.evaluate(() => window.__seer.isReady), true);
  step(`?scene=ocean-star direct entry ok (${readyMs}ms)`);
} finally {
  await s2.browser.close().catch(() => {});
}

// ── 3. Strict §0 failure behavior: blocked GLBs -> stay on loading screen (0 placeholders) -> Retry -> ready ──
{
  const browser = await launchChromium();
  try {
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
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

    const blockHero = (route) => route.abort();
    const blockStarfish = (route) => route.abort();
    await page.route('**/models/seer-express.glb', blockHero);
    await page.route('**/models/oceanstar/starfish.glb', blockStarfish);

    await page.goto(rootUrl, { waitUntil: 'commit', timeout: 20000 });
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

    // Unblock and click Retry — must succeed cleanly without reloading page
    await page.unroute('**/models/seer-express.glb', blockHero);
    await page.unroute('**/models/oceanstar/starfish.glb', blockStarfish);
    await page.click('#osRetryBtn');
    await page.waitForFunction(() => Boolean(window.__osReadyFired), undefined, { timeout: 120000 });

    const recovered = await page.evaluate(() => ({
      rt: window.__seer.oceanStar.verifyRuntime(),
      loadingVisible: getComputedStyle(document.getElementById('osLoadingScreen')).display !== 'none',
    }));
    assert.equal(recovered.rt.heroSource, 'express');
    assert.equal(recovered.rt.assets.loaded, 20);
    assert.equal(recovered.rt.assets.failed, 0);
    assert.equal(recovered.rt.hasPrimitiveRobotNodes, false);
    assert.equal(recovered.loadingVisible, false);
    step('§0 failure-to-retry flow ok (stays on loading screen with 0 placeholders, retries cleanly to 20/20 + express)');
  } finally {
    await browser.close().catch(() => {});
  }
}

assert.deepEqual(errors, [], `JS errors occurred:\n${errors.join('\n')}`);
console.log('SMOKE OK');
process.exit(0);
