// Composition root for Ocean Star.
// Strict §0 boot contract for Ocean Star:
//   - Displays a full-screen Ocean Star loading screen with live percentage progress.
//   - Loads seer-express.glb and the required spawn scene.
//   - Renders the complete first frame through EffectComposer before the loading
//     screen fades into it, then dispatches `ocean-star:ready` on window.
//   - On any load failure, stays on the loading screen with a Retry button (never reveals partial state).
//   - On WebGLRenderer init failure or context loss, shows the glassmorphism OceanStarHud error alert.
import * as THREE from 'three';
import { Sfx } from './audio/sfx.ts';
import { DEEP_SAMPLES, Inventory } from './game/inventory.ts';
import { OCEAN_STAR, OCEAN_STAR_CAMERAS, type CameraMode, type ZoneId } from './game/ocean-star.ts';
import { OCEAN_STAR_SCENES, type OceanStarSceneId } from './game/ocean-star-scenes.ts';
import { Controls } from './input/controls.ts';
import { OceanStarBattle } from './ocean-star-battle.ts';
import { migratePlayerStorage } from './player-preferences.ts';
import { OCEAN_STAR_STARTUP_ASSET_COUNT, OceanStarController, type OceanStarCameraState } from './render/ocean-star.ts';
import { OceanStarPostPipeline, type PostProcessStatus } from './render/postprocess.ts';
import { OCEAN_STAR_HIGH_BASELINE, readQualityTier, saveQualityTier, type QualityTier } from './render/quality.ts';
import { buildRobot } from './render/robot.ts';
import { LoadingScreen, OceanStarHud } from './ui/ocean-star/index.ts';
import { InventoryPanel } from './ui/ocean-star/InventoryPanel.ts';
import { StarMap } from './ui/ocean-star/StarMap.ts';
import type { HudMoveState } from './ui/ocean-star/OceanStarHud.ts';

declare global {
  interface Window {
    __frames: number;
    __seer: Record<string, unknown>;
  }
}

const bootStart = performance.now();
migratePlayerStorage();
window.addEventListener('pageshow', (event) => {
  if (event.persisted) window.location.reload();
});

const deepSceneId = OCEAN_STAR_SCENES.deep.id;
const sceneParams = new URLSearchParams(window.location.search);
let requestedScene: OceanStarSceneId = sceneParams.get('scene') === deepSceneId
  ? deepSceneId : OCEAN_STAR.id;
const initialSceneTitle = OCEAN_STAR_SCENES[requestedScene].title;
document.title = initialSceneTitle;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const hudMount = document.getElementById('ocean-star-hud') as HTMLElement;
const loadingRoot = document.getElementById('ocean-star-loading-root') as HTMLElement;
const sfx = new Sfx();

const initialQuality = readQualityTier();

let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    // The canvas is a fullscreen composite. The selected post AA operates on the scene image.
    antialias: false,
    powerPreference: 'high-performance',
  });
} catch {
  hudMount.classList.add('is-ready');
  const fallbackHud = new OceanStarHud({
    mount: hudMount,
    sceneTitle: initialSceneTitle,
    muted: sfx.muted,
    onToggleMute: () => sfx.muted,
    onReset: () => {},
    onSprintHold: () => {},
  });
  fallbackHud.showError({
    title: '无法初始化 3D 画面',
    detail: '当前设备或浏览器暂不支持 WebGL，请检查图形设置或刷新重试。',
  });
  throw new Error('WebGLRenderer initialization failed');
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, OCEAN_STAR_HIGH_BASELINE.dprCap));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.07;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const initW = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth || 1280));
const initH = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight || 720));
const initFov = initW < initH ? OCEAN_STAR_CAMERAS.freePlay.fovPortrait : OCEAN_STAR_CAMERAS.freePlay.fovLandscape;
const camera = new THREE.PerspectiveCamera(initFov, initW / initH, 0.12, 480);
scene.add(camera);

const post = new OceanStarPostPipeline(renderer, scene, camera, initialQuality);
const controls = new Controls(canvas);
controls.setSuspended(true);
const robotView = buildRobot();
const oceanStar = new OceanStarController();
const cam: OceanStarCameraState = { yaw: 0.0, pitch: OCEAN_STAR_CAMERAS.freePlay.defaultPitch, zoom: 1.0 };

oceanStar.mount(scene, renderer, robotView, {
  getRenderInfo: () => post.getSceneRenderInfo(),
  getPostStatus: () => post.getStatus(),
});
post.setHooks({
  onPrepareVolumetrics: (camRef, depthTex, w, h) => {
    oceanStar.syncVolumetricUniforms(camRef, depthTex, w, h);
  },
  getFocusDistance: (camRef) => oceanStar.getFocusTargetDistance(camRef),
  renderOverlay(rendererRef, camRef, depth) {
    const names = oceanStar.pets.nameplates?.render(rendererRef, camRef, depth, battle.active);
    if (!battle.active) return names;
    const capture = battle.renderCapture(rendererRef, camRef);
    if (!names || !capture) return names ?? capture;
    return { calls: names.calls + capture.calls, triangles: names.triangles + capture.triangles };
  },
});
oceanStar.applyQualityTier(initialQuality);

const hud = new OceanStarHud({
  mount: hudMount,
  sceneTitle: initialSceneTitle,
  muted: sfx.muted,
  quality: {
    tier: initialQuality,
    onSelect(tier) {
      saveQualityTier(tier);
      void setQuality(tier);
    },
  },
  onToggleMute() {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    hud.showToast(sfx.muted ? '已静音' : '声音已开启');
    return sfx.muted;
  },
  onReset() {
    sfx.unlock();
    oceanStar.resetToSpawn(cam);
    sfx.play('confirm');
    hud.showToast('已回到起点');
  },
  onSceneSwitch: () => switchScene(),
  onSprintHold(down) {
    controls.runBtn = down;
    if (down) sfx.unlock();
  },
  onAscendHold(down) {
    controls.ascendBtn = down;
    if (down) sfx.unlock();
  },
  onDescendHold(down) {
    controls.descendBtn = down;
    if (down) sfx.unlock();
  },
});
const inventory = new Inventory();
const inventoryPanel = new InventoryPanel(inventory, hud.touchPad.bottomCluster, (open) => controls.setSuspended(open));
const starMap = new StarMap(hud.touchPad.topCluster, {
  current: () => oceanStar.sceneId,
  onOpenChange(open) {
    hudMount.inert = open || !isReady;
    controls.setSuspended(hudMount.inert);
    if (open) hud.hideToast();
  },
  onTravel: switchScene,
});
const canExplore = () => isReady && !inventoryPanel.isOpen && !starMap.isOpen;
function syncCompanion(): void {
  const lead = inventory.lead;
  const companion = oceanStar.sceneId === deepSceneId && lead?.species === 'beier'
    ? inventory.snapshot.pets.find(({ species }) => species === 'yanhuohou') : lead;
  oceanStar.pets.setCompanion(companion);
}

const battle = new OceanStarBattle({
  mount: hudMount, canvas, camera, oceanStar, post, inventory, controls, sfx,
  canStart: canExplore,
  onExit(outcome, viewPet) {
    syncCompanion();
    if (viewPet) inventoryPanel.openPet(viewPet);
    if (outcome === 'fled' || outcome === 'defeat') hud.showToast(outcome === 'fled' ? '已撤离战斗' : '战斗失败 · 已返回探索');
  },
});

window.addEventListener('ocean-star:scene-change', () => {
  oceanStar.deepPickups?.updateCollected(inventory.snapshot.scans);
  syncCompanion();
});
inventory.subscribe(({ scans }) => {
  oceanStar.deepPickups?.updateCollected(scans);
  if (!battle.active) syncCompanion();
});

const pointer = new THREE.Vector2();
controls.surfaceTargets = {
  pick(event) {
    if (!canExplore() || battle.active) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    const touch = event.pointerType !== 'mouse';
    const pickup = oceanStar.pickDeepPickup(camera, pointer, rect.height, touch);
    if (pickup !== undefined) return { kind: 'pickup', index: pickup };
    const wild = oceanStar.pickWildPet(camera, pointer, rect.height, touch);
    if (wild !== undefined) return { kind: 'wild-pet', index: wild };
  },
  highlight(target, pressed) {
    oceanStar.pets.highlightWildPet(target?.kind === 'wild-pet' ? target.index : undefined, pressed);
    oceanStar.deepPickups?.highlight(target?.kind === 'pickup' ? target.index : undefined, pressed);
  },
  activate(target) {
    if (!canExplore() || battle.active) return;
    if (target.kind === 'wild-pet') {
      if (inventory.lead) battle.start(target.index);
      else hud.showToast('需要一只随行精灵才能战斗');
      return;
    }
    const sample = oceanStar.deepPickups?.sampleAt(target.index, oceanStar.walker);
    if (!sample) return;
    if (!sample.inReach) {
      hud.showToast('靠近后拾取');
      return;
    }
    if (inventory.collectSample(sample.id)) {
      sfx.play('confirm');
      hud.showToast(`已拾取 ${DEEP_SAMPLES[sample.id].name} · 图鉴已记录`);
    }
  },
};

// ── WebGL context loss/restore wiring (unified glassmorphism overlays) ─────
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  hud.showError({
    title: '画面渲染已中断',
    detail: `图形上下文丢失，请重新加载页面以恢复${OCEAN_STAR_SCENES[requestedScene].title}。`,
  });
});
canvas.addEventListener('webglcontextrestored', () => {
  hud.hideError();
  hud.showToast('画面已恢复');
});

controls.onAnyGesture = () => {
  sfx.unlock();
};
controls.onReset = () => {
  if (!isReady) return;
  oceanStar.resetToSpawn(cam);
  sfx.play('confirm');
  hud.showToast('已回到起点');
};
window.addEventListener('keydown', (e) => {
  if (!isReady || battle.active) return;
  if (starMap.isOpen) {
    if (e.key === 'Escape') starMap.close();
    return;
  }
  if (inventoryPanel.handleShortcut(e) || inventoryPanel.isOpen) return;
  if (e.code === 'KeyM') {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    hud.setMuted(sfx.muted);
    hud.showToast(sfx.muted ? '已静音' : '声音已开启');
  } else if (e.code === 'KeyC') {
    sfx.unlock();
    const nextMode = oceanStar.toggleCameraMode();
    sfx.play('confirm');
    hud.showToast(nextMode === 'ref1-replica' ? '已切换：REF1 复刻机位' : '已切换：自由游玩机位');
  }
}, { capture: true });

// ── Responsive resize (uses actual canvas CSS box + DPR cap <= 2 + visualViewport/ResizeObserver) ──
let lastViewportW = 0;
let lastViewportH = 0;
let lastDeviceDpr = 0;
const observesCanvas = typeof ResizeObserver !== 'undefined';

function readViewportSize(): { w: number; h: number; dpr: number } {
  const w = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth || 1));
  const h = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight || 1));
  const dpr = window.devicePixelRatio || 1;
  return { w, h, dpr };
}

function resize(): void {
  const { w, h, dpr } = readViewportSize();
  if (w === lastViewportW && h === lastViewportH && dpr === lastDeviceDpr) return;
  lastViewportW = w;
  lastViewportH = h;
  lastDeviceDpr = dpr;
  const nextAspect = w / Math.max(1, h);
  if (Math.abs(camera.aspect - nextAspect) > 1e-4) {
    camera.aspect = nextAspect;
    camera.updateProjectionMatrix();
  }
  post.setSize(w, h);
}

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => {
  resize();
  requestAnimationFrame(resize);
  window.setTimeout(resize, 120);
});
window.visualViewport?.addEventListener('resize', resize);
if (observesCanvas) {
  new ResizeObserver(resize).observe(canvas);
}
resize();

// ── Unified Load-Then-Reveal Gate (§0) ──────────────────────────────────────
let isReady = false;
let readyMs: number | null = null;
let lastLoadError: string | null = null;
let resolveReadyPromise!: () => void;
const readyPromise = new Promise<void>((res) => {
  resolveReadyPromise = res;
});

let loadAttemptRunning = false;
let loadStartedAt = bootStart;

const loadingScreen = new LoadingScreen({
  mount: loadingRoot,
  sceneTitle: initialSceneTitle,
  onRetry: () => {
    void runAssetLoad();
  },
});

// ── Render Loop (renders visible 3D scene only after full asset reveal) ─────
let last = performance.now();
let time = 0;
let rafStarted = false;
let lastVisibleFrame = 0;
let pendingQuality: { tier: QualityTier; resolve: Array<(status: PostProcessStatus) => void> } | undefined;
const updateHudZone = (zone: ZoneId) => hud.setZone(zone);
const hudMoveState: HudMoveState = {
  running: false, sprintBlend: 0, swimState: 'ground', ascendHeld: false, descendHeld: false, altitudeM: 0,
};
window.__frames = 0;

let cadenceProbe = 0;
function measureDisplayCadence(): void {
  const revision = ++cadenceProbe;
  let previous = 0;
  let frames = 0;
  let fast = 0;
  let highRefresh = 0;
  function observe(now: number): void {
    if (revision !== cadenceProbe || document.hidden) return;
    const interval = now - previous;
    if (previous > 0 && interval >= 4 && interval <= 12.5) {
      fast++;
      if (interval <= 9.2) highRefresh++;
    }
    previous = now;
    if (++frames < 24) requestAnimationFrame(observe);
    else post.setFrameTarget(highRefresh >= 5 ? 120 : fast >= 5 ? 90 : 60);
  }
  requestAnimationFrame(observe);
}

document.addEventListener('visibilitychange', () => {
  lastVisibleFrame = 0;
  post.resetFrameTimes();
  if (!document.hidden) measureDisplayCadence();
});
measureDisplayCadence();

function renderOneFrame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  time += dt;

  // Guard against silent canvas size or DPR changes (e.g. monitor switch / mobile URL bar collapse)
  if (!observesCanvas || (window.devicePixelRatio || 1) !== lastDeviceDpr) {
    resize();
  }

  // Resizing a drawing buffer clears it. Apply the whole change inside the frame that renders it.
  const qualityChange = pendingQuality;
  pendingQuality = undefined;
  if (qualityChange && post.getTier() !== qualityChange.tier) {
    post.applyTier(qualityChange.tier);
    oceanStar.applyQualityTier(qualityChange.tier);
    hud.quality?.setTier(qualityChange.tier);
  }

  controls.poll();
  const battleFrame = battle.prepareFrame(now);
  const inDeepWater = oceanStar.sceneId === deepSceneId;
  oceanStar.update(time, dt, camera, controls, cam, sfx, inDeepWater ? undefined : updateHudZone, now, battleFrame);

  // Reflection, scene, shafts and emission passes see the same settled transforms.
  scene.updateMatrixWorld();
  const autoUpdate = scene.matrixWorldAutoUpdate;
  scene.matrixWorldAutoUpdate = false;
  try {
    oceanStar.renderWaterReflection();
    post.render();
  } finally {
    scene.matrixWorldAutoUpdate = autoUpdate;
  }

  hudMoveState.running = controls.run;
  hudMoveState.sprintBlend = oceanStar.walker.sprintBlend;
  hudMoveState.swimState = oceanStar.walker.swimState;
  hudMoveState.ascendHeld = controls.ascend;
  hudMoveState.descendHeld = controls.descend;
  hudMoveState.altitudeM = oceanStar.walker.altitude;
  hud.setMoveState(hudMoveState);
  battle.finishFrame();
  inventoryPanel.renderPreview();
  window.__frames++;
  if (isReady) hud.quality?.recordFrame(now);
  if (qualityChange) {
    const status = post.getStatus();
    for (const resolve of qualityChange.resolve) resolve(status);
  }
}

function loop(now: number): void {
  if (isReady) {
    if (!document.hidden) {
      if (lastVisibleFrame > 0) post.recordFrameTime(now - lastVisibleFrame);
      lastVisibleFrame = now;
    }
    renderOneFrame(now);
  }
  requestAnimationFrame(loop);
}

function switchScene(destination?: OceanStarSceneId): void {
  if (!isReady || battle.active || inventoryPanel.isOpen) return;
  requestedScene = destination ?? (oceanStar.sceneId === deepSceneId ? OCEAN_STAR.id : deepSceneId);
  if (requestedScene === oceanStar.sceneId) oceanStar.resetToSpawn(cam);
  loadStartedAt = performance.now();
  isReady = false;
  readyMs = null;
  lastVisibleFrame = 0;
  post.resetFrameTimes();
  controls.setSuspended(true);
  sfx.unlock();
  hud.hideToast();
  hud.quality?.panel.hidePopover();
  canvas.classList.remove('is-ready');
  hudMount.classList.remove('is-ready');
  const sceneTitle = OCEAN_STAR_SCENES[requestedScene].title;
  document.title = sceneTitle;
  loadingScreen.show(sceneTitle);
  void runAssetLoad();
}

async function loadFirstScene(): Promise<void> {
  let heroWeight = 0;
  let sceneWeight = 0;
  const total = 1 + OCEAN_STAR_STARTUP_ASSET_COUNT;
  const updateProgress = () => loadingScreen.setProgress(heroWeight + sceneWeight, total);
  updateProgress();

  const results = await Promise.allSettled([
    robotView.load((ratio) => {
      heroWeight = ratio;
      updateProgress();
    }),
    oceanStar.loadAndAssemble((loaded) => {
      sceneWeight = loaded;
      updateProgress();
    }),
  ]);
  const failures = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);
  if (failures.length) throw new Error(failures.map((error) => error instanceof Error ? error.message : String(error)).join('；'));
  oceanStar.update(0, 0, camera, controls, cam, sfx);
  await oceanStar.prepareFirstFrame(camera);
  battle.prepareEffects();
  oceanStar.reveal();
}

async function runAssetLoad(): Promise<void> {
  if (isReady || loadAttemptRunning) return;
  loadAttemptRunning = true;
  hudMount.inert = true;
  lastLoadError = null;
  loadingScreen.clearError();
  try {
    if (!oceanStar.revealed) await loadFirstScene();
    if (oceanStar.sceneId !== requestedScene) await oceanStar.switchScene(requestedScene);

    // Render the prepared first view behind the loading screen.
    loadingScreen.setProgress(1, 1);
    const inDeepWater = oceanStar.sceneId === deepSceneId;
    hud.setSceneTitle(OCEAN_STAR_SCENES[oceanStar.sceneId].title);
    hud.setSceneDestination(inDeepWater ? '返回浅水区' : '前往深水区');
    if (inDeepWater) hud.banner.setSubtitle('海底峡谷');
    hud.hideLoading(true);
    last = performance.now();
    renderOneFrame(last);
  } catch (error) {
    loadAttemptRunning = false;
    lastLoadError = error instanceof Error ? error.message : String(error);
    loadingScreen.setError(lastLoadError);
    window.dispatchEvent(new CustomEvent('ocean-star:error', { detail: { message: lastLoadError } }));
    return;
  }

  starMap.close();
  canvas.classList.add('is-ready');
  hudMount.classList.add('is-ready');

  await loadingScreen.hide();
  last = performance.now();
  if (rafStarted) {
    const url = new URL(window.location.href);
    url.searchParams.set('scene', requestedScene);
    window.history.replaceState(window.history.state, '', url);
  }
  isReady = true;
  loadAttemptRunning = false;
  controls.setSuspended(false);
  hudMount.inert = false;
  readyMs = Math.round(performance.now() - loadStartedAt);

  if (!rafStarted) {
    rafStarted = true;
    resolveReadyPromise();
    requestAnimationFrame(loop);
  }

  window.dispatchEvent(
    new CustomEvent('ocean-star:ready', {
      detail: {
        scene: oceanStar.sceneId,
        readyMs,
        heroSource: robotView.source,
        assets: oceanStar.getAssetSummary(),
      },
    }),
  );
}

function setQuality(tier: QualityTier): Promise<PostProcessStatus> {
  return new Promise((resolve) => {
    pendingQuality ??= { tier, resolve: [] };
    pendingQuality.tier = tier;
    pendingQuality.resolve.push(resolve);
  });
}

// ── Runtime hooks for e2e & visual verification ─────────────────────────────
window.__seer = {
  get scene() { return oceanStar.sceneId; },
  oceanStar,
  walker: oceanStar.walker,
  robotView,
  camera,
  controls,
  battle,
  sfx,
  hud,
  inventory,
  inventoryPanel,
  loadingScreen,
  post,
  cam,
  ready: readyPromise,
  retryLoad: () => runAssetLoad(),
  switchScene,
  setQuality,
  setCameraMode: (mode: CameraMode, opts?: { showHero?: boolean }) => oceanStar.setCameraMode(mode, opts),
  toggleCameraMode: () => oceanStar.toggleCameraMode(),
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

// Load the hero, pets and spawn assets together.
void runAssetLoad();
