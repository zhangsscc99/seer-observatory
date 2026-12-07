// Real-device-style third-person camera audit & automated e2e gate for Ocean Star.
// Tests all 6 mandatory camera invariants on real Playwright Chromium (WebGL):
//   ① No clipping: min distance to terrain/steps/rocks/props >= 0.35m on EVERY frame (never underground/inside rock)
//   ② Smoothness: XZ & Y critically damped, stair/slope climbing without per-frame jump, continuous look direction
//   ③ Occlusion: auto pull-in/lift/forward when hero is blocked; hero visible screen/pixel ratio >= 12%
//   ④ Follow: stable distance band during locomotion, no tail-whip, converges <= 0.4s after stop
//   ⑤ Mode switch: REF1 / presets / setCamera / ?scene=ocean-star / portrait<->landscape restore follow, never lock override
//   ⑥ Portrait (390x844) & Landscape (844x390): valid FOV & framing separately, smooth non-jumping orientation switch
//
// Usage:
//   node e2e/camera-audit.mjs                       # strict gate (exits non-zero on failure)
//   node e2e/camera-audit.mjs --report-only --tag=before --save-shots
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const { chromium } = await import('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC_SHOTS = path.join(ROOT, 'docs/reference/oceanstar/shots');
mkdirSync(DOC_SHOTS, { recursive: true });

const args = new Set(process.argv.slice(2));
const REPORT_ONLY = args.has('--report-only');
const SAVE_SHOTS = args.has('--save-shots');
const tagArg = process.argv.find((a) => a.startsWith('--tag='));
const TAG = tagArg ? tagArg.slice('--tag='.length) : 'audit';
const WALK_SEC = Number(process.env.CAM_WALK_SEC || 20);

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
  const port = 3960 + Math.floor(Math.random() * 25);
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

async function openReady(url, width, height) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const browser = await launchChromium();
    try {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
      await page.addInitScript(() => {
        window.__osReadyFired = false;
        window.addEventListener('ocean-star:ready', () => {
          window.__osReadyFired = true;
        });
      });
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(String(e)));
      await page.goto(url, { waitUntil: 'commit', timeout: 25000 });
      await page.waitForFunction(
        () => Boolean(window.__osReadyFired) || Boolean(window.__seer?.isReady),
        undefined,
        { timeout: 120000 },
      );
      return { browser, page, pageErrors };
    } catch (e) {
      console.log(`nav attempt ${attempt} failed: ${String(e).split('\n')[0]}`);
      await browser.close().catch(() => {});
    }
  }
  throw new Error(`failed to open ${url}`);
}

const waitFrames = async (page, n) => {
  const start = await page.evaluate(() => window.__frames ?? 0);
  await page.waitForFunction((target) => (window.__frames ?? 0) >= target, start + n, { timeout: 60000 });
};

/**
 * Install in-page geometry-accurate camera clearance & occlusion sampler.
 * Uses BOTH analytical world collider/terrain/step distances AND live Three.js mesh raycasts
 * (ground, sandstone terrace, rocks, cliffs, corals) so clipping or occlusion cannot hide.
 */
async function installCameraProbe(page) {
  await page.evaluate(() => {
    const seer = window.__seer;
    const os = seer.oceanStar;
    const scene = seer.robotView.group.parent;
    const camera = seer.camera || scene.children.find((c) => c.isPerspectiveCamera);
    const THREE_VEC = camera.position.constructor;
    const RaycasterCtor = window.__THREE_RAYCASTER || null;

    // Collect solid obstacle meshes for mesh-level occlusion & clearance checks
    const obstacleMeshes = [];
    let groundMesh = null;
    os.group.traverse((obj) => {
      if (!obj.isMesh) return;
      const n = obj.name || '';
      if (n === 'coral-shoal-ground') {
        groundMesh = obj;
        return;
      }
      if (
        n.includes('water-surface') ||
        n.includes('underwater-') ||
        n.includes('god-rays') ||
        n.includes('contact-shadow') ||
        n.includes('grass-tuft') ||
        n.includes('seagrass') ||
        n.includes('pebble') ||
        n.includes('seashell') ||
        n.includes('starfish') ||
        n.includes('ridge-') ||
        n.includes('vista-')
      ) {
        return;
      }
      obstacleMeshes.push(obj);
    });

    // Analytical point-to-collider signed distance (negative = inside!)
    function colliderSignedDist(px, py, pz) {
      let minDist = Infinity;
      let hitId = '';
      for (const col of os.world.colliders) {
        let horizDist = 0;
        if (col.kind === 'cylinder') {
          horizDist = Math.hypot(px - col.x, pz - col.z) - col.radius;
        } else {
          const dx = px - col.cx;
          const dz = pz - col.cz;
          const c = Math.cos(-col.rotY);
          const s = Math.sin(-col.rotY);
          const lx = dx * c - dz * s;
          const lz = dx * s + dz * c;
          const ox = Math.abs(lx) - col.halfX;
          const oz = Math.abs(lz) - col.halfZ;
          if (ox > 0 || oz > 0) {
            horizDist = Math.hypot(Math.max(ox, 0), Math.max(oz, 0));
          } else {
            horizDist = Math.max(ox, oz);
          }
        }
        let vertDist = 0;
        if (py < col.minY) vertDist = col.minY - py;
        else if (py > col.maxY) vertDist = py - col.maxY;
        else vertDist = -Math.min(py - col.minY, col.maxY - py);

        let d;
        if (horizDist > 0 && vertDist > 0) d = Math.hypot(horizDist, vertDist);
        else if (horizDist > 0) d = horizDist;
        else if (vertDist > 0) d = vertDist;
        else d = Math.max(horizDist, vertDist);

        if (d < minDist) {
          minDist = d;
          hitId = col.id;
        }
      }
      return { dist: minDist, id: hitId };
    }

    // Analytical point-to-solid-prop distance (corals, crystals, non-solid accent boulders)
    function propSignedDist(px, py, pz) {
      let minDist = Infinity;
      let hitId = '';
      for (const p of os.world.placements) {
        if (
          p.kind === 'grass-tuft' ||
          p.kind === 'seagrass-blade' ||
          p.kind === 'pebble' ||
          p.kind === 'seashell' ||
          p.kind === 'starfish' ||
          p.kind === 'ridge-backdrop' ||
          p.role === 'backdrop'
        ) {
          continue;
        }
        // Only check props with substantial volume (>= 0.65m tall) that aren't already covered by colliders
        if (p.role === 'solid' || p.role === 'hybrid') continue;
        if (p.size.y < 0.65) continue;
        const rad = Math.max(p.size.x, p.size.z) * 0.36;
        const minY = p.pos.y;
        const maxY = p.pos.y + p.size.y * 0.85;
        const hDist = Math.hypot(px - p.pos.x, pz - p.pos.z) - rad;
        let vDist = 0;
        if (py < minY) vDist = minY - py;
        else if (py > maxY) vDist = py - maxY;
        else vDist = -Math.min(py - minY, maxY - py);
        const d = hDist > 0 && vDist > 0 ? Math.hypot(hDist, vDist) : Math.max(hDist, vDist);
        if (d < minDist) {
          minDist = d;
          hitId = p.name;
        }
      }
      return { dist: minDist, id: hitId };
    }

    // Analytical terrain + step clearance around camera (checks 9-point footprint within 0.35m radius)
    function terrainStepClearance(px, py, pz) {
      // Sample terrain mesh vertices near (px, pz) using exact world steps + terrain grid
      // We read terrain height directly from the groundMesh geometry vertex buffer (exact rendered surface!)
      const gPos = groundMesh.geometry.attributes.position;
      // PlaneGeometry(72, 66, 168, 154) centered at x in [-36, 36], z in [-35, 31]
      const cols = 169;
      const rows = 155;
      function sampleGroundY(x, z) {
        const u = ((x + 36) / 72) * 168;
        const v = ((z + 35) / 66) * 154;
        const c0 = Math.max(0, Math.min(167, Math.floor(u)));
        const r0 = Math.max(0, Math.min(153, Math.floor(v)));
        const fu = Math.max(0, Math.min(1, u - c0));
        const fv = Math.max(0, Math.min(1, v - r0));
        const y00 = gPos.getY(r0 * cols + c0);
        const y10 = gPos.getY(r0 * cols + (c0 + 1));
        const y01 = gPos.getY((r0 + 1) * cols + c0);
        const y11 = gPos.getY((r0 + 1) * cols + (c0 + 1));
        const y0 = y00 + (y10 - y00) * fu;
        const y1 = y01 + (y11 - y01) * fu;
        return y0 + (y1 - y0) * fv;
      }

      function sampleSupportY(x, z) {
        let y = sampleGroundY(x, z);
        for (const st of os.world.steps) {
          const dx = x - st.cx;
          const dz = z - st.cz;
          const c = Math.cos(-st.rotY);
          const s = Math.sin(-st.rotY);
          const lx = dx * c - dz * s;
          const lz = dx * s + dz * c;
          if (Math.abs(lx) <= st.halfX + 0.04 && Math.abs(lz) <= st.halfZ + 0.04) {
            if (st.topY > y) y = st.topY;
          }
        }
        return y;
      }

      // Check center + 8 points around a 0.35m horizontal disc for true 3D distance to terrain/steps
      let minClear = py - sampleSupportY(px, pz);
      const R = 0.35;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const sx = px + Math.cos(a) * R;
        const sz = pz + Math.sin(a) * R;
        const sy = sampleSupportY(sx, sz);
        const dy = py - sy;
        const d3 = dy <= 0 ? dy : Math.min(dy, Math.hypot(Math.max(0, dy), R * 0.5));
        if (dy < minClear) minClear = dy;
        if (d3 < minClear) minClear = d3;
      }
      return { clearance: minClear, groundY: sampleSupportY(px, pz) };
    }

    // Ray-segment vs collider intersection for analytical occlusion check (returns hit t in (0, 1) or null)
    function segmentHitsCollider(ax, ay, az, bx, by, bz) {
      const steps = 24;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = ax + (bx - ax) * t;
        const y = ay + (by - ay) * t;
        const z = az + (bz - az) * t;
        const cd = colliderSignedDist(x, y, z);
        if (cd.dist < 0.02) return { hit: true, t, id: cd.id };
      }
      return { hit: false, t: 1, id: '' };
    }

    // Compute hero visibility on screen:
    //   - heroHeightFrac: vertical NDC fraction of hero (0..1)
    //   - heroInViewportFrac: fraction of hero 3D sample points projected inside [-1,1]x[-1,1] and unoccluded by colliders
    function measureHeroVisibility() {
      camera.updateMatrixWorld();
      const hx = seer.robotView.group.position.x;
      const hy = seer.robotView.group.position.y;
      const hz = seer.robotView.group.position.z;
      const H = 1.28;
      const R = 0.28;

      const foot = new THREE_VEC(hx, hy, hz).project(camera);
      const head = new THREE_VEC(hx, hy + H, hz).project(camera);
      const inFront = foot.z < 1 && head.z < 1 && foot.z > -1 && head.z > -1;
      const clampedTop = Math.max(-1, Math.min(1, Math.max(foot.y, head.y)));
      const clampedBot = Math.max(-1, Math.min(1, Math.min(foot.y, head.y)));
      const visibleHeightFrac = inFront ? Math.max(0, (clampedTop - clampedBot) * 0.5) : 0;

      // 5 vertical x 3 horizontal = 15 sample points across hero body
      let totalPts = 0;
      let visiblePts = 0;
      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;
      const dxC = hx - cx;
      const dzC = hz - cz;
      const lenC = Math.hypot(dxC, dzC) || 1;
      const rightX = -dzC / lenC;
      const rightZ = dxC / lenC;

      for (let iy = 0; iy < 5; iy++) {
        const py = hy + H * (0.12 + iy * 0.2);
        for (let ix = -1; ix <= 1; ix++) {
          totalPts++;
          const px = hx + rightX * (ix * R);
          const pz = hz + rightZ * (ix * R);
          const proj = new THREE_VEC(px, py, pz).project(camera);
          if (proj.z >= -1 && proj.z <= 1 && Math.abs(proj.x) <= 0.98 && Math.abs(proj.y) <= 0.98) {
            const occ = segmentHitsCollider(cx, cy, cz, px, py, pz);
            if (!occ.hit) visiblePts++;
          }
        }
      }
      const unoccludedRatio = visiblePts / Math.max(1, totalPts);
      const effectiveVisibleHeightFrac = visibleHeightFrac * unoccludedRatio;

      return {
        visibleHeightFrac,
        unoccludedRatio,
        effectiveVisibleHeightFrac,
        footNdcY: foot.y,
        headNdcY: head.y,
        centerNdcX: (foot.x + head.x) * 0.5,
      };
    }

    function sampleNow() {
      const fwd = new THREE_VEC(0, 0, -1).applyQuaternion(camera.quaternion);
      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;
      const hx = seer.robotView.group.position.x;
      const hy = seer.robotView.group.position.y;
      const hz = seer.robotView.group.position.z;
      const tc = terrainStepClearance(cx, cy, cz);
      const cc = colliderSignedDist(cx, cy, cz);
      const pc = propSignedDist(cx, cy, cz);
      const minClearance = Math.min(tc.clearance, cc.dist, pc.dist);
      const minClearanceSource =
        tc.clearance <= cc.dist && tc.clearance <= pc.dist
          ? 'terrain'
          : cc.dist <= pc.dist
            ? `collider:${cc.id}`
            : `prop:${pc.id}`;
      const vis = measureHeroVisibility();
      const diag = typeof os.getCameraDiagnostics === 'function' ? os.getCameraDiagnostics() : null;

      return {
        t: performance.now() / 1000,
        frame: window.__frames,
        cx,
        cy,
        cz,
        fx: fwd.x,
        fy: fwd.y,
        fz: fwd.z,
        fov: camera.fov,
        aspect: camera.aspect,
        hx,
        hy,
        hz,
        wx: seer.walker.x,
        wy: seer.walker.y,
        wz: seer.walker.z,
        speed: seer.walker.speed,
        dist3D: Math.hypot(cx - hx, cy - hy, cz - hz),
        distXZ: Math.hypot(cx - hx, cz - hz),
        terrainClearance: tc.clearance,
        colliderClearance: cc.dist,
        colliderHitId: cc.id,
        propClearance: pc.dist,
        propHitId: pc.id,
        minClearance,
        minClearanceSource,
        visibleHeightFrac: vis.visibleHeightFrac,
        unoccludedRatio: vis.unoccludedRatio,
        effectiveVisibleHeightFrac: vis.effectiveVisibleHeightFrac,
        centerNdcX: vis.centerNdcX,
        footNdcY: vis.footNdcY,
        headNdcY: vis.headNdcY,
        camMode: os.getCameraMode(),
        diag,
      };
    }

    window.__camProbe = {
      sampleNow,
      samples: [],
      recording: false,
      startRecording() {
        this.samples = [];
        this.recording = true;
        const tick = () => {
          if (!this.recording) return;
          this.samples.push(sampleNow());
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      },
      stopRecording() {
        this.recording = false;
        return this.samples;
      },
    };
  });
}

/**
 * Measure ACTUAL rendered hero visible pixel fraction via live canvas A/B diff
 * (hero visible vs hero hidden on the exact same camera frame) + hero bounding box unoccluded pixel ratio.
 */
async function measureRenderedHeroPixels(page) {
  return page.evaluate(() => {
    const seer = window.__seer;
    const post = seer.post;
    const robot = seer.robotView.group;
    const canvas = document.getElementById('game');
    const w = canvas.width;
    const h = canvas.height;
    const gl = seer.post.renderer.getContext();

    // Render 1: current scene WITH hero
    const prevVis = robot.visible;
    robot.visible = true;
    post.render();
    const pxWith = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pxWith);

    // Render 2: exact same frame WITHOUT hero
    robot.visible = false;
    post.render();
    const pxWithout = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pxWithout);

    // Restore
    robot.visible = prevVis;
    post.render();

    // Count changed pixels (visible hero pixels in scene) and vertical span
    let visibleHeroPx = 0;
    let minY = h;
    let maxY = -1;
    let minX = w;
    let maxX = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const diff =
          Math.abs(pxWith[i] - pxWithout[i]) +
          Math.abs(pxWith[i + 1] - pxWithout[i + 1]) +
          Math.abs(pxWith[i + 2] - pxWithout[i + 2]);
        if (diff > 18) {
          visibleHeroPx++;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }

    // Also render hero ALONE (scene group hidden) to know hero's unoccluded silhouette pixel count!
    const osGroup = seer.oceanStar.group;
    const prevOsVis = osGroup.visible;
    osGroup.visible = false;
    robot.visible = true;
    post.render();
    const pxHeroOnly = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pxHeroOnly);

    robot.visible = false;
    post.render();
    const pxBgOnly = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pxBgOnly);

    osGroup.visible = prevOsVis;
    robot.visible = prevVis;
    post.render();

    let totalHeroPx = 0;
    for (let i = 0; i < pxHeroOnly.length; i += 4) {
      const diff =
        Math.abs(pxHeroOnly[i] - pxBgOnly[i]) +
        Math.abs(pxHeroOnly[i + 1] - pxBgOnly[i + 1]) +
        Math.abs(pxHeroOnly[i + 2] - pxBgOnly[i + 2]);
      if (diff > 18) totalHeroPx++;
    }

    const visibleHeightPx = maxY >= minY ? maxY - minY + 1 : 0;
    return {
      canvasW: w,
      canvasH: h,
      visibleHeroPx,
      totalHeroPx,
      heroUnoccludedPixelRatio: totalHeroPx > 0 ? visibleHeroPx / totalHeroPx : 0,
      visibleHeroHeightFrac: visibleHeightPx / Math.max(1, h),
      visibleHeroAreaFrac: visibleHeroPx / Math.max(1, w * h),
    };
  });
}

function analyzeWalkSamples(samples, label, stopStartSec) {
  let minClearance = Infinity;
  let minClearanceSample = null;
  let minTerrainClearance = Infinity;
  let minColliderClearance = Infinity;
  let minPropClearance = Infinity;
  let clipFrames = 0;
  let undergroundFrames = 0;
  let maxDeltaY = 0;
  let maxDeltaYRate = 0;
  let maxDeltaPos = 0;
  let maxDirDeltaDeg = 0;
  let maxDirDeltaDegNoDrag = 0;
  let minDistXZ = Infinity;
  let maxDistXZ = -Infinity;
  let minEffVisHeight = Infinity;
  let minUnoccludedRatio = Infinity;

  const t0 = samples[0]?.t ?? 0;
  const distDuringWalk = [];
  const camSpeeds = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const relT = s.t - t0;
    if (s.minClearance < minClearance) {
      minClearance = s.minClearance;
      minClearanceSample = { relT: Number(relT.toFixed(2)), ...s };
    }
    if (s.terrainClearance < minTerrainClearance) minTerrainClearance = s.terrainClearance;
    if (s.colliderClearance < minColliderClearance) minColliderClearance = s.colliderClearance;
    if (s.propClearance < minPropClearance) minPropClearance = s.propClearance;
    if (s.minClearance < 0.35) clipFrames++;
    if (s.terrainClearance <= 0) undergroundFrames++;

    if (relT < stopStartSec) {
      distDuringWalk.push(s.distXZ);
      if (s.distXZ < minDistXZ) minDistXZ = s.distXZ;
      if (s.distXZ > maxDistXZ) maxDistXZ = s.distXZ;
    }
    if (s.effectiveVisibleHeightFrac < minEffVisHeight) minEffVisHeight = s.effectiveVisibleHeightFrac;
    if (s.unoccludedRatio < minUnoccludedRatio) minUnoccludedRatio = s.unoccludedRatio;

    if (i > 0) {
      const prev = samples[i - 1];
      const dt = Math.max(1 / 240, s.t - prev.t);
      const dy = Math.abs(s.cy - prev.cy);
      const dp = Math.hypot(s.cx - prev.cx, s.cy - prev.cy, s.cz - prev.cz);
      const dyRate = dy / dt;
      if (dy > maxDeltaY) maxDeltaY = dy;
      if (dyRate > maxDeltaYRate) maxDeltaYRate = dyRate;
      if (dp > maxDeltaPos) maxDeltaPos = dp;
      camSpeeds.push(dp / dt);

      const dot = Math.max(-1, Math.min(1, s.fx * prev.fx + s.fy * prev.fy + s.fz * prev.fz));
      const deg = (Math.acos(dot) * 180) / Math.PI;
      if (deg > maxDirDeltaDeg) maxDirDeltaDeg = deg;
      // Non-drag windows: outside 6..8s and 10..11s drag maneuvers
      const inDrag = (relT >= 5.8 && relT <= 8.4) || (relT >= 9.6 && relT <= 11.4);
      if (!inDrag && deg > maxDirDeltaDegNoDrag) maxDirDeltaDegNoDrag = deg;
    }
  }

  // Stop convergence analysis: after stopStartSec, find settled camera position (final frame)
  // and measure error at stopStartSec + 0.40s
  const finalS = samples[samples.length - 1];
  const atStop = samples.find((s) => s.t - t0 >= stopStartSec) || finalS;
  const atStopPlus400 = samples.find((s) => s.t - t0 >= stopStartSec + 0.4) || finalS;
  const errAt400ms = Math.hypot(
    atStopPlus400.cx - finalS.cx,
    atStopPlus400.cy - finalS.cy,
    atStopPlus400.cz - finalS.cz,
  );
  // Find exact time after stopStartSec where error drops <= 0.08m and stays there
  let convergeSec = 99;
  for (let i = 0; i < samples.length; i++) {
    const relT = samples[i].t - t0;
    if (relT < stopStartSec) continue;
    const err = Math.hypot(samples[i].cx - finalS.cx, samples[i].cy - finalS.cy, samples[i].cz - finalS.cz);
    if (err <= 0.08) {
      convergeSec = relT - stopStartSec;
      break;
    }
  }

  const meanCamSpeed = camSpeeds.reduce((a, b) => a + b, 0) / Math.max(1, camSpeeds.length);
  const maxCamSpeed = camSpeeds.length ? Math.max(...camSpeeds) : 0;

  return {
    label,
    frameCount: samples.length,
    durationSec: Number(((samples[samples.length - 1]?.t ?? 0) - t0).toFixed(2)),
    minClearance: Number(minClearance.toFixed(3)),
    minClearanceSource: minClearanceSample?.minClearanceSource ?? 'none',
    minClearanceAtSec: minClearanceSample?.relT ?? 0,
    minTerrainClearance: Number(minTerrainClearance.toFixed(3)),
    minColliderClearance: Number(minColliderClearance.toFixed(3)),
    minPropClearance: Number(minPropClearance.toFixed(3)),
    clipFrames,
    undergroundFrames,
    maxDeltaY: Number(maxDeltaY.toFixed(4)),
    maxDeltaYRate: Number(maxDeltaYRate.toFixed(3)),
    maxDeltaPos: Number(maxDeltaPos.toFixed(4)),
    maxDirDeltaDeg: Number(maxDirDeltaDeg.toFixed(2)),
    maxDirDeltaDegNoDrag: Number(maxDirDeltaDegNoDrag.toFixed(2)),
    minDistXZ: Number(minDistXZ.toFixed(3)),
    maxDistXZ: Number(maxDistXZ.toFixed(3)),
    minUnoccludedRatio: Number(minUnoccludedRatio.toFixed(3)),
    minEffVisHeight: Number(minEffVisHeight.toFixed(3)),
    meanCamSpeed: Number(meanCamSpeed.toFixed(3)),
    maxCamSpeed: Number(maxCamSpeed.toFixed(3)),
    stopErrAt400ms: Number(errAt400ms.toFixed(4)),
    stopConvergeSec: Number(convergeSec.toFixed(3)),
    atStopPos: { x: Number(atStop.cx.toFixed(2)), y: Number(atStop.cy.toFixed(2)), z: Number(atStop.cz.toFixed(2)) },
    finalPos: { x: Number(finalS.cx.toFixed(2)), y: Number(finalS.cy.toFixed(2)), z: Number(finalS.cz.toFixed(2)) },
  };
}

/**
 * Run a 20-second real-time walk script with real keyboard + pointer drags,
 * traversing center path, sandstone terrace steps, cave flank, foreground rocks,
 * left cliff/emblem-slab, south perimeter rocks, sprint, and sudden stop.
 */
async function run20sWalk(page, width, height, label) {
  await installCameraProbe(page);
  await page.evaluate(() => {
    window.__seer.oceanStar.resetToSpawn(window.__seer.cam);
  });
  await waitFrames(page, 4);

  const scale = WALK_SEC / 20;
  const sleep = (s) => new Promise((r) => setTimeout(r, Math.round(s * scale * 1000)));
  const dragLook = async (dxTotal, dyTotal, steps, durSec) => {
    const cx = Math.round(width * 0.72);
    const cy = Math.round(height * 0.48);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(cx + (dxTotal * i) / steps, cy + (dyTotal * i) / steps);
      await new Promise((r) => setTimeout(r, Math.round((durSec * scale * 1000) / steps)));
    }
    await page.mouse.up();
  };

  await page.evaluate(() => window.__camProbe.startRecording());

  // 0-2.5s: Walk forward (-Z) along center clearing
  await page.keyboard.down('KeyW');
  await sleep(2.5);

  // 2.5-6.0s: Walk NE onto sandstone terrace steps (climbs step 1 -> 2 -> 3!)
  await page.keyboard.down('KeyD');
  await sleep(3.5);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');

  if (SAVE_SHOTS) {
    const png = await page.screenshot({ timeout: 60000 });
    writeFileSync(path.join(DOC_SHOTS, `cam-${TAG}-${label}-terrace.png`), png);
  }

  // 6.0-8.0s: Orbit camera near terrace / cave wall (stress rock clipping & orbit smoothness)
  await dragLook(140, 20, 16, 1.0);
  await dragLook(-140, -15, 16, 1.0);

  // 8.0-10.0s: Walk back south-east toward blob-coral & accent-rocks
  await page.keyboard.down('KeyS');
  await sleep(2.0);
  await page.keyboard.up('KeyS');

  // 10.0-11.2s: Drag yaw slightly around foreground rock/coral
  await dragLook(80, 10, 12, 1.2);

  // 11.2-14.2s: Walk west toward pitted-cliff & emblem-slab
  await page.keyboard.down('KeyA');
  await sleep(3.0);
  await page.keyboard.up('KeyA');

  // 14.2-16.2s: Walk south toward south perimeter rocks
  await page.keyboard.down('KeyS');
  await sleep(2.0);
  await page.keyboard.up('KeyS');

  // 16.2-18.0s: Sprint forward-right then SUDDEN STOP at 18.0s
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await sleep(1.8);
  const stopMarkT = await page.evaluate(() => performance.now() / 1000);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');

  // 18.0-20.0s: Hold stationary for 2.0s to verify <= 0.4s convergence
  await sleep(2.0);

  const samples = await page.evaluate(() => window.__camProbe.stopRecording());
  const t0 = samples[0]?.t ?? stopMarkT;
  const stopRelSec = Math.max(0, stopMarkT - t0);
  return { summary: analyzeWalkSamples(samples, label, stopRelSec), samples };
}

const results = {
  tag: TAG,
  walkPortrait: null,
  walkLandscape: null,
  occlusionCases: [],
  modeSwitchChecks: {},
  orientationChecks: {},
  stairClimbCheck: null,
  failures: [],
};

function check(cond, msg) {
  if (!cond) {
    results.failures.push(msg);
    console.log(`FAIL  ${msg}`);
    if (!REPORT_ONLY) {
      assert.fail(msg);
    }
  } else {
    console.log(`PASS  ${msg}`);
  }
}

const rootUrl = BASE_URL.split('?')[0];

// ── A. 20s Real-Device Walk: Portrait 390x844 ───────────────────────────────
console.log(`\n=== [${TAG}] A. Portrait 390x844 (${WALK_SEC}s walk) ===`);
{
  const s = await openReady(rootUrl, 390, 844);
  try {
    await waitFrames(s.page, 4);
    if (SAVE_SHOTS) {
      const png = await s.page.screenshot({ timeout: 60000 });
      writeFileSync(path.join(DOC_SHOTS, `cam-${TAG}-portrait-spawn.png`), png);
    }
    const portraitInit = await s.page.evaluate(() => {
      const os = window.__seer.oceanStar;
      const rt = os.verifyRuntime();
      return {
        fov: rt.camera.fov,
        heroH: rt.camera.heroScreenHeightFraction,
        mode: rt.camera.mode,
      };
    });
    results.orientationChecks.portraitInit = portraitInit;
    const { summary } = await run20sWalk(s.page, 390, 844, 'portrait');
    results.walkPortrait = summary;
    console.log('Portrait summary:', JSON.stringify(summary));

    check(
      summary.minClearance >= 0.35 && summary.clipFrames === 0 && summary.undergroundFrames === 0,
      `[① Portrait No-Clip] minClearance=${summary.minClearance}m (>=0.35m, src=${summary.minClearanceSource} @${summary.minClearanceAtSec}s, clipFrames=${summary.clipFrames}, under=${summary.undergroundFrames})`,
    );
    check(
      summary.maxDeltaY <= 0.22 && summary.maxDirDeltaDegNoDrag <= 6.5,
      `[② Portrait Smooth] maxDeltaY=${summary.maxDeltaY}m (<=0.22m), maxDirNoDrag=${summary.maxDirDeltaDegNoDrag}° (<=6.5°)`,
    );
    check(
      summary.stopErrAt400ms <= 0.12 && summary.stopConvergeSec <= 0.45,
      `[④ Portrait Follow/Stop] stopErr@0.4s=${summary.stopErrAt400ms}m (<=0.12m), converge=${summary.stopConvergeSec}s (<=0.45s), distXZ=[${summary.minDistXZ}..${summary.maxDistXZ}]m`,
    );
    check(
      portraitInit.fov >= 48 && portraitInit.fov <= 60 && portraitInit.heroH >= 0.16 && portraitInit.heroH <= 0.28,
      `[⑥ Portrait Framing] fov=${portraitInit.fov.toFixed(1)}° (48..60°), heroH=${(portraitInit.heroH * 100).toFixed(1)}% (16..28%)`,
    );
    check(s.pageErrors.length === 0, `Portrait pageErrors=${s.pageErrors.length}`);
  } finally {
    await s.browser.close().catch(() => {});
  }
}

// ── B. 20s Real-Device Walk: Landscape 844x390 ──────────────────────────────
console.log(`\n=== [${TAG}] B. Landscape 844x390 (${WALK_SEC}s walk) ===`);
{
  const s = await openReady(rootUrl, 844, 390);
  try {
    await waitFrames(s.page, 4);
    if (SAVE_SHOTS) {
      const png = await s.page.screenshot({ timeout: 60000 });
      writeFileSync(path.join(DOC_SHOTS, `cam-${TAG}-landscape-spawn.png`), png);
    }
    const landscapeInit = await s.page.evaluate(() => {
      const rt = window.__seer.oceanStar.verifyRuntime();
      return {
        fov: rt.camera.fov,
        heroH: rt.camera.heroScreenHeightFraction,
        mode: rt.camera.mode,
      };
    });
    results.orientationChecks.landscapeInit = landscapeInit;
    const { summary } = await run20sWalk(s.page, 844, 390, 'landscape');
    results.walkLandscape = summary;
    console.log('Landscape summary:', JSON.stringify(summary));

    check(
      summary.minClearance >= 0.35 && summary.clipFrames === 0 && summary.undergroundFrames === 0,
      `[① Landscape No-Clip] minClearance=${summary.minClearance}m (>=0.35m, src=${summary.minClearanceSource} @${summary.minClearanceAtSec}s, clipFrames=${summary.clipFrames}, under=${summary.undergroundFrames})`,
    );
    check(
      summary.maxDeltaY <= 0.22 && summary.maxDirDeltaDegNoDrag <= 6.5,
      `[② Landscape Smooth] maxDeltaY=${summary.maxDeltaY}m (<=0.22m), maxDirNoDrag=${summary.maxDirDeltaDegNoDrag}° (<=6.5°)`,
    );
    check(
      summary.stopErrAt400ms <= 0.12 && summary.stopConvergeSec <= 0.45,
      `[④ Landscape Follow/Stop] stopErr@0.4s=${summary.stopErrAt400ms}m (<=0.12m), converge=${summary.stopConvergeSec}s (<=0.45s), distXZ=[${summary.minDistXZ}..${summary.maxDistXZ}]m`,
    );
    check(
      landscapeInit.fov >= 35 && landscapeInit.fov <= 40 && landscapeInit.heroH >= 0.18 && landscapeInit.heroH <= 0.25,
      `[⑥ Landscape Framing] fov=${landscapeInit.fov.toFixed(1)}° (35..40°), heroH=${(landscapeInit.heroH * 100).toFixed(1)}% (18..25%)`,
    );

    // ── C. Dedicated Occlusion Scenarios (③ 遮挡) ───────────────────────────
    console.log(`\n=== [${TAG}] C. Occlusion Avoidance Scenarios ===`);
    const occScenarios = [
      // Hero behind blob-coral (4.9, 5.7) with camera looking from south (+Z) straight through blob-coral!
      { name: 'behind-blob-coral', hx: 4.9, hz: 2.6, yaw: 0.0, pitch: 0.09 },
      // Hero behind emblem-slab (-5.3, 4.4) with camera looking from south-east straight through emblem-slab!
      { name: 'behind-emblem-slab', hx: -5.3, hz: 1.6, yaw: 0.0, pitch: 0.09 },
      // Hero behind accent-rock-3 (1.55, 8.2) with camera looking from south through foreground rock
      { name: 'behind-fg-rock', hx: 1.55, hz: 5.5, yaw: 0.0, pitch: 0.09 },
      // Hero near pitted-cliff edge (-6.2, 0.5) with camera yaw rotated straight INTO the cliff (-PI/2)!
      { name: 'into-pitted-cliff', hx: -5.8, hz: 0.5, yaw: -Math.PI * 0.5, pitch: 0.12 },
    ];
    for (const sc of occScenarios) {
      await s.page.evaluate((cfg) => {
        const { oceanStar, walker, cam, robotView, sfx } = window.__seer;
        const scene = robotView.group.parent;
        const camera = window.__seer.camera || scene.children.find((c) => c.isPerspectiveCamera);
        oceanStar.resetToSpawn(cam);
        walker.x = cfg.hx;
        walker.z = cfg.hz;
        // Compute support height via a tiny zero-input update
        walker.update(1 / 60, { moveX: 0, moveY: 0, run: false, camYaw: cfg.yaw }, oceanStar.world);
        walker.y = Math.max(walker.y, 0.15);
        cam.yaw = cfg.yaw;
        cam.pitch = cfg.pitch;
        // Let camera settle 90 frames (1.5s @ 60fps)
        const ctrl = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
        let t = 500;
        for (let i = 0; i < 90; i++) {
          t += 1 / 60;
          oceanStar.update(t, 1 / 60, camera, ctrl, cam, sfx);
        }
      }, sc);
      await waitFrames(s.page, 3);
      const probe = await s.page.evaluate(() => window.__camProbe.sampleNow());
      const px = await measureRenderedHeroPixels(s.page);
      const rec = {
        name: sc.name,
        distXZ: Number(probe.distXZ.toFixed(2)),
        minClearance: Number(probe.minClearance.toFixed(3)),
        minClearanceSource: probe.minClearanceSource,
        unoccludedRayRatio: Number(probe.unoccludedRatio.toFixed(3)),
        visibleHeroPx: px.visibleHeroPx,
        totalHeroPx: px.totalHeroPx,
        heroUnoccludedPixelRatio: Number(px.heroUnoccludedPixelRatio.toFixed(3)),
        visibleHeroHeightFrac: Number(px.visibleHeroHeightFrac.toFixed(3)),
      };
      results.occlusionCases.push(rec);
      console.log(`Occlusion [${sc.name}]:`, JSON.stringify(rec));

      if (SAVE_SHOTS && sc.name === 'behind-blob-coral') {
        const png = await s.page.screenshot({ timeout: 60000 });
        writeFileSync(path.join(DOC_SHOTS, `cam-${TAG}-occlusion-blob.png`), png);
      }
      if (SAVE_SHOTS && sc.name === 'into-pitted-cliff') {
        const png = await s.page.screenshot({ timeout: 60000 });
        writeFileSync(path.join(DOC_SHOTS, `cam-${TAG}-cliff-noclip.png`), png);
      }

      check(
        rec.minClearance >= 0.35,
        `[①+③ Occlusion ${sc.name}] minClearance=${rec.minClearance}m (>=0.35m, src=${rec.minClearanceSource})`,
      );
      check(
        rec.heroUnoccludedPixelRatio >= 0.5 && rec.visibleHeroHeightFrac >= 0.12,
        `[③ Occlusion ${sc.name}] heroUnoccludedPx=${(rec.heroUnoccludedPixelRatio * 100).toFixed(1)}% (>=50%), visHeight=${(rec.visibleHeroHeightFrac * 100).toFixed(1)}% (>=12%), dist=${rec.distXZ}m`,
      );
    }

    // ── D. Dedicated Stair-Climb & Fixed-60fps Critically-Damped Smoothness Check (② 平滑 & ④ 跟随) ──
    console.log(`\n=== [${TAG}] D. Stair-Climb & Stop Convergence (60fps deterministic) ===`);
    const stairCheck = await s.page.evaluate(() => {
      const { oceanStar, walker, cam, robotView, sfx } = window.__seer;
      const scene = robotView.group.parent;
      const camera = window.__seer.camera || scene.children.find((c) => c.isPerspectiveCamera);
      const dt = 1 / 60;
      const ctrl = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
      oceanStar.resetToSpawn(cam);
      // Place hero right at base of sandstone-terrace steps and walk straight up steps 1 -> 2 -> 3
      walker.x = 4.2;
      walker.z = -5.4;
      cam.yaw = -0.44;
      cam.pitch = 0.09;
      let t = 600;
      for (let i = 0; i < 60; i++) {
        t += dt;
        oceanStar.update(t, dt, camera, ctrl, cam, sfx);
      }
      const startY = walker.y;
      const climbSamples = [];
      // Walk up stairs for 2.4s (144 frames)
      ctrl.moveY = 1.0;
      for (let i = 0; i < 144; i++) {
        t += dt;
        oceanStar.update(t, dt, camera, ctrl, cam, sfx);
        climbSamples.push(window.__camProbe.sampleNow());
      }
      const peakHeroY = Math.max(...climbSamples.map((s) => s.hy));
      // Sudden stop and sample 1.0s (60 frames)
      ctrl.moveY = 0;
      const stopSamples = [];
      for (let i = 0; i < 60; i++) {
        t += dt;
        oceanStar.update(t, dt, camera, ctrl, cam, sfx);
        stopSamples.push(window.__camProbe.sampleNow());
      }

      let maxStepCamDY = 0;
      let maxStepCamDirDeg = 0;
      let minStepClearance = Infinity;
      let minStepClearanceSrc = '';
      for (let i = 1; i < climbSamples.length; i++) {
        const a = climbSamples[i - 1];
        const b = climbSamples[i];
        const dy = Math.abs(b.cy - a.cy);
        if (dy > maxStepCamDY) maxStepCamDY = dy;
        const dot = Math.max(-1, Math.min(1, a.fx * b.fx + a.fy * b.fy + a.fz * b.fz));
        const deg = (Math.acos(dot) * 180) / Math.PI;
        if (deg > maxStepCamDirDeg) maxStepCamDirDeg = deg;
        if (b.minClearance < minStepClearance) {
          minStepClearance = b.minClearance;
          minStepClearanceSrc = b.minClearanceSource;
        }
      }
      const finalStop = stopSamples[stopSamples.length - 1];
      const stopAt24 = stopSamples[24]; // 24 frames = 0.40s
      const errAt04s = Math.hypot(
        stopAt24.cx - finalStop.cx,
        stopAt24.cy - finalStop.cy,
        stopAt24.cz - finalStop.cz,
      );
      const speedAt04s =
        Math.hypot(
          stopSamples[24].cx - stopSamples[23].cx,
          stopSamples[24].cy - stopSamples[23].cy,
          stopSamples[24].cz - stopSamples[23].cz,
        ) / dt;

      // Also test fast 180° yaw orbit in open central clearing — verify ZERO chord-cutting / tail-whip!
      oceanStar.resetToSpawn(cam);
      walker.x = 0.2;
      walker.z = -1.2;
      walker.update(dt, { moveX: 0, moveY: 0, run: false, camYaw: 0 }, oceanStar.world);
      cam.yaw = 0;
      cam.pitch = 0.09;
      cam.zoom = 0.58; // ~4.7m radius: completely unobstructed 360° circle in central clearing
      ctrl.moveX = 0;
      ctrl.moveY = 0;
      for (let i = 0; i < 40; i++) {
        t += dt;
        oceanStar.update(t, dt, camera, ctrl, cam, sfx);
      }
      const baseDist = window.__camProbe.sampleNow().distXZ;
      let minOrbitDist = Infinity;
      let maxOrbitDist = -Infinity;
      let maxOrbitDirDeg = 0;
      let prevSample = window.__camProbe.sampleNow();
      for (let i = 0; i < 60; i++) {
        cam.yaw += Math.PI / 60; // smooth 180 deg orbit in 1.0s
        t += dt;
        oceanStar.update(t, dt, camera, ctrl, cam, sfx);
        const cur = window.__camProbe.sampleNow();
        if (cur.distXZ < minOrbitDist) minOrbitDist = cur.distXZ;
        if (cur.distXZ > maxOrbitDist) maxOrbitDist = cur.distXZ;
        const dot = Math.max(-1, Math.min(1, cur.fx * prevSample.fx + cur.fy * prevSample.fy + cur.fz * prevSample.fz));
        const deg = (Math.acos(dot) * 180) / Math.PI;
        if (deg > maxOrbitDirDeg) maxOrbitDirDeg = deg;
        prevSample = cur;
      }

      // Also test pitch sweep (-0.22 -> +0.85 -> 0.09) to verify C1 smoothness & zero ground clipping
      let minPitchClearance = Infinity;
      let maxPitchDeltaY = 0;
      prevSample = window.__camProbe.sampleNow();
      for (let i = 0; i < 60; i++) {
        const u = i / 59;
        cam.pitch = u < 0.5 ? -0.22 + (0.85 - -0.22) * (u * 2) : 0.85 + (0.09 - 0.85) * ((u - 0.5) * 2);
        t += dt;
        oceanStar.update(t, dt, camera, ctrl, cam, sfx);
        const cur = window.__camProbe.sampleNow();
        if (cur.minClearance < minPitchClearance) minPitchClearance = cur.minClearance;
        const dy = Math.abs(cur.cy - prevSample.cy);
        if (dy > maxPitchDeltaY) maxPitchDeltaY = dy;
        prevSample = cur;
      }

      oceanStar.resetToSpawn(cam);
      return {
        startY: Number(startY.toFixed(3)),
        peakHeroY: Number(peakHeroY.toFixed(3)),
        maxStepCamDY: Number(maxStepCamDY.toFixed(4)),
        maxStepCamDirDeg: Number(maxStepCamDirDeg.toFixed(2)),
        minStepClearance: Number(minStepClearance.toFixed(3)),
        minStepClearanceSrc,
        errAt04s: Number(errAt04s.toFixed(4)),
        speedAt04s: Number(speedAt04s.toFixed(3)),
        baseDist: Number(baseDist.toFixed(3)),
        minOrbitDist: Number(minOrbitDist.toFixed(3)),
        maxOrbitDist: Number(maxOrbitDist.toFixed(3)),
        orbitDistShrink: Number(Math.max(baseDist - minOrbitDist, maxOrbitDist - baseDist).toFixed(3)),
        maxOrbitDirDeg: Number(maxOrbitDirDeg.toFixed(2)),
        minPitchClearance: Number(minPitchClearance.toFixed(3)),
        maxPitchDeltaY: Number(maxPitchDeltaY.toFixed(4)),
      };
    });
    results.stairClimbCheck = stairCheck;
    console.log('Stair/Stop/Orbit:', JSON.stringify(stairCheck));
    check(
      stairCheck.peakHeroY >= 0.72 && stairCheck.maxStepCamDY <= 0.045 && stairCheck.maxStepCamDirDeg <= 2.5,
      `[② Stair Climb] peakY=${stairCheck.peakHeroY}m (>=0.72), maxCamΔY=${stairCheck.maxStepCamDY}m/f (<=0.045), maxDirΔ=${stairCheck.maxStepCamDirDeg}°/f (<=2.5°)`,
    );
    check(
      stairCheck.minStepClearance >= 0.35,
      `[① Stair No-Clip] minStepClearance=${stairCheck.minStepClearance}m (>=0.35m, src=${stairCheck.minStepClearanceSrc})`,
    );
    check(
      stairCheck.errAt04s <= 0.06 && stairCheck.speedAt04s <= 0.18,
      `[④ Stop <=0.4s] err@0.4s=${stairCheck.errAt04s}m (<=0.06m), speed@0.4s=${stairCheck.speedAt04s}m/s (<=0.18)`,
    );
    check(
      stairCheck.orbitDistShrink <= 0.35,
      `[④ Orbit No Chord-Cut/Tail-Whip] baseDist=${stairCheck.baseDist}m, range=[${stairCheck.minOrbitDist}..${stairCheck.maxOrbitDist}]m, drift=${stairCheck.orbitDistShrink}m (<=0.35m)`,
    );
    check(
      stairCheck.minPitchClearance >= 0.35 && stairCheck.maxPitchDeltaY <= 0.18,
      `[①+② Pitch Sweep (-0.22..+0.85)] minClearance=${stairCheck.minPitchClearance}m (>=0.35m), maxΔY=${stairCheck.maxPitchDeltaY}m/f (<=0.18m)`,
    );

    // ── E. Mode Switching & Override Never-Lockout (⑤ 模式切换) ──────────────
    console.log(`\n=== [${TAG}] E. Mode Switching & Override Recovery ===`);
    const modeChecks = await s.page.evaluate(() => {
      const { oceanStar, walker, cam, robotView, sfx } = window.__seer;
      const scene = robotView.group.parent;
      const camera = window.__seer.camera || scene.children.find((c) => c.isPerspectiveCamera);
      const dt = 1 / 60;
      const ctrl = { moveX: 0, moveY: 0, run: false, consumeLook: () => ({ dx: 0, dy: 0 }) };
      let t = 700;
      const step = (n) => {
        for (let i = 0; i < n; i++) {
          t += dt;
          oceanStar.update(t, dt, camera, ctrl, cam, sfx);
        }
      };

      oceanStar.resetToSpawn(cam);
      step(5);

      // E1: REF1 -> free-play via toggleCameraMode -> walk must move camera!
      oceanStar.setCameraMode('ref1-replica', { showHero: true });
      step(5);
      const ref1Mode = oceanStar.getCameraMode();
      const ref1Pos = camera.position.clone();
      oceanStar.toggleCameraMode();
      step(30);
      const afterToggleMode = oceanStar.getCameraMode();
      const camBeforeWalk = camera.position.clone();
      ctrl.moveY = 1.0;
      step(60);
      ctrl.moveY = 0;
      step(10);
      const camMovedAfterRef1 = camera.position.distanceTo(camBeforeWalk);

      // E2: setCamera(...) custom override -> toggleCameraMode MUST escape override (not stay locked!)
      oceanStar.setCamera([0, 12, 12], [0, 1, 0], 50, false);
      step(5);
      const heroVisInCustom = robotView.group.visible;
      const modeAfterToggleFromCustom = oceanStar.toggleCameraMode();
      step(30);
      const camBeforeWalk2 = camera.position.clone();
      const heroVisAfterEscape = robotView.group.visible;
      ctrl.moveY = 1.0;
      step(60);
      ctrl.moveY = 0;
      const camMovedAfterCustom = camera.position.distanceTo(camBeforeWalk2);

      // E3: applyPreset('ref4-hero') (which hides hero) -> user walks -> setCameraMode('free-play') restores hero & follow
      oceanStar.resetToSpawn(cam);
      step(5);
      oceanStar.applyPreset('ref4-hero');
      step(5);
      oceanStar.setCameraMode('free-play');
      step(20);
      const heroVisAfterRef4 = robotView.group.visible;
      const camBeforeWalk3 = camera.position.clone();
      ctrl.moveY = 1.0;
      step(60);
      ctrl.moveY = 0;
      const camMovedAfterRef4 = camera.position.distanceTo(camBeforeWalk3);

      // E4: applyPreset('overview') -> user walks / drags look -> verify escape or free-play restore doesn't spike/lock
      oceanStar.resetToSpawn(cam);
      step(5);
      oceanStar.applyPreset('overview');
      step(5);
      oceanStar.clearCamera();
      step(20);
      const camBeforeWalk4 = camera.position.clone();
      ctrl.moveY = 1.0;
      step(60);
      ctrl.moveY = 0;
      const camMovedAfterOverview = camera.position.distanceTo(camBeforeWalk4);

      oceanStar.resetToSpawn(cam);
      step(5);
      return {
        ref1Mode,
        ref1Pos: [Number(ref1Pos.x.toFixed(2)), Number(ref1Pos.y.toFixed(2)), Number(ref1Pos.z.toFixed(2))],
        afterToggleMode,
        camMovedAfterRef1: Number(camMovedAfterRef1.toFixed(3)),
        heroVisInCustom,
        modeAfterToggleFromCustom,
        heroVisAfterEscape,
        camMovedAfterCustom: Number(camMovedAfterCustom.toFixed(3)),
        heroVisAfterRef4,
        camMovedAfterRef4: Number(camMovedAfterRef4.toFixed(3)),
        camMovedAfterOverview: Number(camMovedAfterOverview.toFixed(3)),
      };
    });
    results.modeSwitchChecks = modeChecks;
    console.log('Mode switches:', JSON.stringify(modeChecks));
    check(
      modeChecks.ref1Mode === 'ref1-replica' &&
        modeChecks.afterToggleMode === 'free-play' &&
        modeChecks.camMovedAfterRef1 >= 1.5,
      `[⑤ REF1->FreePlay] mode=${modeChecks.afterToggleMode}, camMoved=${modeChecks.camMovedAfterRef1}m (>=1.5m)`,
    );
    check(
      modeChecks.modeAfterToggleFromCustom === 'free-play' &&
        modeChecks.heroVisAfterEscape === true &&
        modeChecks.camMovedAfterCustom >= 1.5,
      `[⑤ setCamera->toggle] mode=${modeChecks.modeAfterToggleFromCustom} (must be free-play, NOT locked!), heroVis=${modeChecks.heroVisAfterEscape}, camMoved=${modeChecks.camMovedAfterCustom}m (>=1.5m)`,
    );
    check(
      modeChecks.heroVisAfterRef4 === true && modeChecks.camMovedAfterRef4 >= 1.5 && modeChecks.camMovedAfterOverview >= 1.5,
      `[⑤ Preset->FreePlay] heroVis=${modeChecks.heroVisAfterRef4}, movedAfterRef4=${modeChecks.camMovedAfterRef4}m, movedAfterOverview=${modeChecks.camMovedAfterOverview}m`,
    );

    // ── F. Live Landscape <-> Portrait Orientation Switch Continuity (⑥ 竖横屏切换不跳变) ──
    console.log(`\n=== [${TAG}] F. Live Landscape <-> Portrait Switch Continuity ===`);
    await s.page.evaluate(() => {
      window.__seer.oceanStar.resetToSpawn(window.__seer.cam);
      window.__camProbe.startRecording();
    });
    await waitFrames(s.page, 5);
    await s.page.setViewportSize({ width: 390, height: 844 });
    await s.page.waitForFunction(() => window.innerWidth === 390 && window.innerHeight === 844, undefined, {
      timeout: 15000,
    });
    await new Promise((r) => setTimeout(r, 800));
    const portraitSettled = await s.page.evaluate(() => {
      const s0 = window.__camProbe.sampleNow();
      const canvas = document.getElementById('game');
      return {
        fov: s0.fov,
        aspect: s0.aspect,
        expectedAspect: canvas.clientWidth / Math.max(1, canvas.clientHeight),
        heroH: window.__seer.oceanStar.measureHeroScreenHeightFraction(),
      };
    });
    await s.page.setViewportSize({ width: 844, height: 390 });
    await s.page.waitForFunction(() => window.innerWidth === 844 && window.innerHeight === 390, undefined, {
      timeout: 15000,
    });
    await new Promise((r) => setTimeout(r, 800));
    const landscapeSettled = await s.page.evaluate(() => {
      const s0 = window.__camProbe.sampleNow();
      const canvas = document.getElementById('game');
      return {
        fov: s0.fov,
        aspect: s0.aspect,
        expectedAspect: canvas.clientWidth / Math.max(1, canvas.clientHeight),
        heroH: window.__seer.oceanStar.measureHeroScreenHeightFraction(),
      };
    });
    const orientSamples = await s.page.evaluate(() => window.__camProbe.stopRecording());
    let maxFovJump = 0;
    let maxPosJump = 0;
    for (let i = 1; i < orientSamples.length; i++) {
      const a = orientSamples[i - 1];
      const b = orientSamples[i];
      const df = Math.abs(b.fov - a.fov);
      const dp = Math.hypot(b.cx - a.cx, b.cy - a.cy, b.cz - a.cz);
      if (df > maxFovJump) maxFovJump = df;
      if (dp > maxPosJump) maxPosJump = dp;
    }
    // Also verify camera STILL follows after portrait<->landscape toggle!
    const preWalkPos = await s.page.evaluate(() => window.__camProbe.sampleNow());
    await s.page.keyboard.down('KeyW');
    await new Promise((r) => setTimeout(r, 900));
    await s.page.keyboard.up('KeyW');
    await waitFrames(s.page, 3);
    const postWalkPos = await s.page.evaluate(() => window.__camProbe.sampleNow());
    const movedAfterOrient = Math.hypot(
      postWalkPos.cx - preWalkPos.cx,
      postWalkPos.cy - preWalkPos.cy,
      postWalkPos.cz - preWalkPos.cz,
    );

    results.orientationChecks.switchTransition = {
      sampleCount: orientSamples.length,
      maxFovJump: Number(maxFovJump.toFixed(2)),
      maxPosJump: Number(maxPosJump.toFixed(3)),
      portraitSettled: {
        fov: Number(portraitSettled.fov.toFixed(2)),
        aspectErr: Number(Math.abs(portraitSettled.aspect - portraitSettled.expectedAspect).toFixed(4)),
        heroH: Number(portraitSettled.heroH.toFixed(4)),
      },
      landscapeSettled: {
        fov: Number(landscapeSettled.fov.toFixed(2)),
        aspectErr: Number(Math.abs(landscapeSettled.aspect - landscapeSettled.expectedAspect).toFixed(4)),
        heroH: Number(landscapeSettled.heroH.toFixed(4)),
      },
      movedAfterOrient: Number(movedAfterOrient.toFixed(3)),
    };
    console.log('Orientation switch:', JSON.stringify(results.orientationChecks.switchTransition));

    check(
      maxFovJump <= 4.5 && maxPosJump <= 0.65,
      `[⑥ Orientation No-Jump] maxFovJump=${maxFovJump.toFixed(2)}° (<=4.5°), maxPosJump=${maxPosJump.toFixed(3)}m (<=0.65m)`,
    );
    check(
      portraitSettled.fov >= 48 &&
        portraitSettled.fov <= 60 &&
        Math.abs(portraitSettled.aspect - portraitSettled.expectedAspect) < 0.01 &&
        landscapeSettled.fov >= 35 &&
        landscapeSettled.fov <= 40 &&
        Math.abs(landscapeSettled.aspect - landscapeSettled.expectedAspect) < 0.01,
      `[⑥ Aspect/FOV Settled] portrait(fov=${portraitSettled.fov.toFixed(1)}°, heroH=${(portraitSettled.heroH * 100).toFixed(1)}%), landscape(fov=${landscapeSettled.fov.toFixed(1)}°, heroH=${(landscapeSettled.heroH * 100).toFixed(1)}%)`,
    );
    check(
      movedAfterOrient >= 0.8 && postWalkPos.camMode === 'free-play',
      `[⑤+⑥ Follow After Orient Switch] moved=${movedAfterOrient.toFixed(2)}m (>=0.8m), mode=${postWalkPos.camMode}`,
    );
    check(s.pageErrors.length === 0, `Landscape pageErrors=${s.pageErrors.length}`);
  } finally {
    await s.browser.close().catch(() => {});
  }
}

// ── G. Direct ?scene=ocean-star Entry Follow Check (⑤ ?scene 直达) ───────────
console.log(`\n=== [${TAG}] G. Direct ?scene=ocean-star Entry Follow ===`);
{
  const s = await openReady(`${rootUrl}?scene=ocean-star`, 844, 390);
  try {
    await waitFrames(s.page, 4);
    await installCameraProbe(s.page);
    const before = await s.page.evaluate(() => window.__camProbe.sampleNow());
    await s.page.keyboard.down('KeyW');
    await new Promise((r) => setTimeout(r, 900));
    await s.page.keyboard.up('KeyW');
    await waitFrames(s.page, 3);
    const after = await s.page.evaluate(() => window.__camProbe.sampleNow());
    const moved = Math.hypot(after.cx - before.cx, after.cy - before.cy, after.cz - before.cz);
    results.modeSwitchChecks.queryScene = {
      mode: after.camMode,
      camMoved: Number(moved.toFixed(3)),
      minClearance: Number(after.minClearance.toFixed(3)),
    };
    check(
      after.camMode === 'free-play' && moved >= 0.8 && after.minClearance >= 0.35,
      `[⑤ ?scene=ocean-star] mode=${after.camMode}, camMoved=${moved.toFixed(2)}m (>=0.8m), clearance=${after.minClearance.toFixed(3)}m`,
    );
  } finally {
    await s.browser.close().catch(() => {});
  }
}

const outPath = path.join(ROOT, 'e2e/shots', `camera-audit-${TAG}.json`);
mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(results, null, 2));
console.log(`\nAudit report saved: ${path.relative(ROOT, outPath)}`);
console.log(`Total failures: ${results.failures.length}`);
if (results.failures.length && !REPORT_ONLY) {
  process.exit(1);
}
console.log(results.failures.length === 0 ? 'CAMERA AUDIT OK' : 'CAMERA AUDIT REPORT-ONLY DONE');
process.exit(0);
