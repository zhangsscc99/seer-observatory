// Composition root for Ocean Star · Coral Shoal (海洋星 · 珊瑚浅滩).
// Strict §0 boot contract:
//   - Displays a full-screen Ocean Star loading screen with live percentage progress.
//   - Loads seer-express.glb + all 20 oceanstar GLBs in parallel (zero visible placeholders).
//   - Only once ALL 21 assets succeed does it reveal the scene & HUD, render the complete
//     first frame through EffectComposer (ACES + Outline + Bloom + SMAA/FXAA), and dispatch
//     `ocean-star:ready` on window.
//   - On any load failure, stays on the loading screen with a Retry button (never reveals partial state).
import * as THREE from 'three';
import { Sfx } from './audio/sfx.ts';
import { Controls } from './input/controls.ts';
import { OceanStarController, type OceanStarCameraState } from './render/ocean-star.ts';
import {
  detectDefaultQualityTier,
  OceanStarPostPipeline,
  type PostProcessStatus,
  type QualityTier,
} from './render/postprocess.ts';
import { buildRobot } from './render/robot.ts';
import { LoadingScreen, OceanStarHud } from './ui/ocean-star/index.ts';

declare global {
  interface Window {
    __frames: number;
    __seer: Record<string, unknown>;
  }
}

const bootStart = performance.now();

const canvas = document.getElementById('game') as HTMLCanvasElement;
const hudMount = document.getElementById('ocean-star-hud') as HTMLElement;
const loadingRoot = document.getElementById('ocean-star-loading-root') as HTMLElement;

const initialQuality = detectDefaultQualityTier();

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.07;
renderer.shadowMap.enabled = initialQuality !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.12, 320);
scene.add(camera);

const post = new OceanStarPostPipeline(renderer, scene, camera, initialQuality);

const sfx = new Sfx();
const controls = new Controls(canvas);
const robotView = buildRobot();
const oceanStar = new OceanStarController();
const cam: OceanStarCameraState = { yaw: 0.0, pitch: 0.22, zoom: 1.0 };

oceanStar.mount(scene, renderer, robotView, {
  getRenderInfo: () => post.getSceneRenderInfo(),
  getPostStatus: () => post.getStatus(),
  getLodScale: () => post.getLodScale(),
});
oceanStar.applyQualityTier(initialQuality);

const hud = new OceanStarHud({
  mount: hudMount,
  muted: sfx.muted,
  onToggleMute() {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    return sfx.muted;
  },
  onReset() {
    sfx.unlock();
    oceanStar.resetToSpawn(cam);
    sfx.play('confirm');
  },
  onSprintHold(down) {
    controls.runBtn = down;
    if (down) sfx.unlock();
  },
});

controls.onAnyGesture = () => {
  sfx.unlock();
};
controls.onReset = () => {
  if (!isReady) return;
  oceanStar.resetToSpawn(cam);
  sfx.play('confirm');
};
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    hud.setMuted(sfx.muted);
  }
});

// ── Responsive resize (DPR strictly capped at <= 2 via quality tier) ────────
function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  post.setSize(w, h);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);
resize();

// ── Unified Load-Then-Reveal Gate (§0) ──────────────────────────────────────
let isReady = false;
let readyMs: number | null = null;
let lastLoadError: string | null = null;
let resolveReadyPromise!: () => void;
const readyPromise = new Promise<void>((res) => {
  resolveReadyPromise = res;
});

const TOTAL_ASSETS = 21; // 1 hero (seer-express.glb) + 20 ocean-star GLBs
let heroWeight = 0;
let sceneWeight = 0;
let loadAttemptRunning = false;

const loadingScreen = new LoadingScreen({
  mount: loadingRoot,
  onRetry: () => {
    void runAssetLoad();
  },
});

function updateLoadingProgress(): void {
  loadingScreen.setProgress(heroWeight + sceneWeight, TOTAL_ASSETS);
}

// ── Render Loop (renders visible 3D scene only after full asset reveal) ─────
let last = performance.now();
let time = 0;
let rafStarted = false;
window.__frames = 0;

function renderOneFrame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  time += dt;

  controls.poll();
  oceanStar.update(time, dt, camera, controls, cam, sfx, (zone) => hud.setZone(zone));
  hud.setRunning(controls.run);

  post.render();
  window.__frames++;
}

function loop(now: number): void {
  if (isReady) {
    renderOneFrame(now);
  }
  requestAnimationFrame(loop);
}

async function runAssetLoad(): Promise<void> {
  if (isReady || loadAttemptRunning) return;
  loadAttemptRunning = true;
  lastLoadError = null;
  loadingScreen.clearError();
  updateLoadingProgress();

  const [heroRes, sceneRes] = await Promise.allSettled([
    robotView.load((r) => {
      heroWeight = r;
      updateLoadingProgress();
    }),
    oceanStar.loadAndAssemble((loadedW) => {
      sceneWeight = loadedW;
      updateLoadingProgress();
    }),
  ]);

  loadAttemptRunning = false;

  if (heroRes.status === 'rejected' || sceneRes.status === 'rejected') {
    const msgs: string[] = [];
    if (heroRes.status === 'rejected') {
      msgs.push(heroRes.reason instanceof Error ? heroRes.reason.message : String(heroRes.reason));
    }
    if (sceneRes.status === 'rejected') {
      msgs.push(sceneRes.reason instanceof Error ? sceneRes.reason.message : String(sceneRes.reason));
    }
    lastLoadError = msgs.join('；');
    loadingScreen.setError(lastLoadError);
    window.dispatchEvent(new CustomEvent('ocean-star:error', { detail: { message: lastLoadError } }));
    return;
  }

  // All 21 assets succeeded: reveal scene & HUD atomically, render first complete frame, hide overlay!
  heroWeight = 1;
  sceneWeight = 20;
  updateLoadingProgress();

  oceanStar.reveal();
  canvas.classList.add('is-ready');
  hudMount.classList.add('is-ready');

  last = performance.now();
  renderOneFrame(last);

  loadingScreen.hide();
  isReady = true;
  readyMs = Math.round(performance.now() - bootStart);
  resolveReadyPromise();

  if (!rafStarted) {
    rafStarted = true;
    requestAnimationFrame(loop);
  }

  window.dispatchEvent(
    new CustomEvent('ocean-star:ready', {
      detail: {
        readyMs,
        heroSource: robotView.source,
        assets: oceanStar.getAssetSummary(),
      },
    }),
  );
}

function setQuality(tier: QualityTier): PostProcessStatus {
  post.applyTier(tier);
  oceanStar.applyQualityTier(tier);
  resize();
  return post.getStatus();
}

// ── Runtime hooks for e2e & visual verification ─────────────────────────────
window.__seer = {
  scene: 'ocean-star',
  oceanStar,
  walker: oceanStar.walker,
  robotView,
  controls,
  sfx,
  hud,
  loadingScreen,
  post,
  cam,
  ready: readyPromise,
  retryLoad: () => runAssetLoad(),
  setQuality,
  get isReady() {
    return isReady;
  },
  get readyMs() {
    return readyMs;
  },
  get lastLoadError() {
    return lastLoadError;
  },
  get quality() {
    return post.getStatus();
  },
  get dpr() {
    return renderer.getPixelRatio();
  },
  info: () => post.getSceneRenderInfo(),
};

// Start loading all 21 assets immediately
void runAssetLoad();
