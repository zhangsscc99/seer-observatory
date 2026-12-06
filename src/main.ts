// Composition root: boots directly into Ocean Star · Coral Shoal with the
// Seer hero model, standalone Ocean Star glassmorphism UI, unified controls, and WebAudio.
// Both `/` and `?scene=ocean-star` land directly in playable Ocean Star.
import * as THREE from 'three';
import { Sfx } from './audio/sfx.ts';
import { Controls } from './input/controls.ts';
import { OceanStarController, type OceanStarCameraState } from './render/ocean-star.ts';
import { buildRobot } from './render/robot.ts';
import { OceanStarHud } from './ui/ocean-star/index.ts';

declare global {
  interface Window {
    __frames: number;
    __seer: Record<string, unknown>;
  }
}

const bootStart = performance.now();

const canvas = document.getElementById('game') as HTMLCanvasElement;
const hudMount = document.getElementById('ocean-star-hud') as HTMLElement;
const sfx = new Sfx();

let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
} catch {
  const fallbackHud = new OceanStarHud({
    mount: hudMount,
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

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.12, 320);
scene.add(camera);

const controls = new Controls(canvas);
const robotView = buildRobot();
const oceanStar = new OceanStarController();
const cam: OceanStarCameraState = { yaw: 0.0, pitch: 0.22, zoom: 1.0 };

oceanStar.mount(scene, renderer, robotView, () => ({
  calls: renderer.info.render.calls,
  triangles: renderer.info.render.triangles,
}));

const hud = new OceanStarHud({
  mount: hudMount,
  muted: sfx.muted,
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
  onSprintHold(down) {
    controls.runBtn = down;
    if (down) sfx.unlock();
  },
});

// ── Loading progress & WebGL error wiring (unified glassmorphism overlays) ──
let heroSettled = false;
let assetsSettled = false;
void robotView.ready.finally(() => {
  heroSettled = true;
});

function syncLoadingHud(): void {
  if (assetsSettled) return;
  const summary = oceanStar.getAssetSummary();
  const total = summary.expected + 1;
  const done = summary.loaded + summary.fallback + (heroSettled ? 1 : 0);
  if (done >= total) {
    assetsSettled = true;
    hud.hideLoading();
    return;
  }
  const ratio = total > 0 ? done / total : 0;
  hud.setLoading(ratio, '正在加载海底浅滩资源…', `${done} / ${total}`);
}

syncLoadingHud();
void Promise.all([robotView.ready, oceanStar.waitAssetsReady()]).finally(() => {
  heroSettled = true;
  assetsSettled = true;
  hud.hideLoading();
});

canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  hud.showError({
    title: '画面渲染已中断',
    detail: '图形上下文丢失，请重新加载页面以恢复海洋星场景。',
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
  oceanStar.resetToSpawn(cam);
  sfx.play('confirm');
  hud.showToast('已回到起点');
};
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') {
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    hud.setMuted(sfx.muted);
    hud.showToast(sfx.muted ? '已静音' : '声音已开启');
  }
});

// ── Responsive resize (DPR strictly capped at <= 2) ─────────────────────────
function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);
resize();

// ── Main loop ───────────────────────────────────────────────────────────────
let last = performance.now();
let time = 0;
let firstFrameMs: number | null = null;
window.__frames = 0;

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  time += dt;

  if (!assetsSettled) syncLoadingHud();
  controls.poll();
  oceanStar.update(time, dt, camera, controls, cam, sfx, (zone) => hud.setZone(zone));
  hud.setRunning(controls.run);

  renderer.render(scene, camera);
  if (firstFrameMs === null) {
    firstFrameMs = Math.round(performance.now() - bootStart);
  }
  window.__frames++;
  requestAnimationFrame(frame);
}
// Render frame 1 immediately without waiting for an extra rAF tick
frame(performance.now());

// ── Runtime hooks for e2e & visual verification ─────────────────────────────
window.__seer = {
  scene: 'ocean-star',
  oceanStar,
  walker: oceanStar.walker,
  robotView,
  controls,
  sfx,
  hud,
  cam,
  get firstFrameMs() {
    return firstFrameMs;
  },
  get dpr() {
    return renderer.getPixelRatio();
  },
  info: () => renderer.info.render,
};
