import type { QualityTier } from '../../render/quality.ts';
import { iconCheck, iconClose, iconPulse, iconQualityLayers, iconSettings } from './icons.ts';

const PRESETS = {
  low: { label: '低', summary: '流畅优先', detail: '降低渲染分辨率，关闭实时反射和景深。', layers: 1 },
  medium: { label: '中', summary: '平衡画质', detail: '保留反射和景深，动态调节渲染负载。', layers: 2 },
  high: { label: '高', summary: '细节优先', detail: '启用最高精度的反射、阴影和景深。', layers: 3 },
} as const satisfies Record<QualityTier, { label: string; summary: string; detail: string; layers: number }>;
const FPS_WINDOW_MS = 1000;

export class QualityControls {
  readonly toolbar = document.createElement('div');
  readonly settings = document.createElement('button');
  readonly panel = document.createElement('section');
  readonly fps = document.createElement('button');
  private readonly fpsLabel = document.createElement('span');
  private readonly detail = document.createElement('p');
  private readonly restoreFps = document.createElement('button');
  private readonly choices: HTMLButtonElement[] = [];
  private readonly frames: number[] = [];
  private fpsMode: 'fps' | 'detailed' | 'hidden' = 'fps';
  private frameTime: number | null = null;
  private lastSample: number | null = null;
  private readonly listeners = new AbortController();

  constructor(tier: QualityTier, onSelect: (tier: QualityTier) => void) {
    this.settings.type = 'button';
    this.settings.id = 'osQualityBtn';
    this.settings.className = 'os-btn os-btn-icon os-glass';
    this.settings.setAttribute('aria-label', '画质设置');
    this.settings.setAttribute('aria-controls', 'osQualityPanel');
    this.settings.setAttribute('aria-expanded', 'false');
    this.settings.setAttribute('popovertarget', 'osQualityPanel');
    this.settings.title = '画质设置';
    this.settings.append(iconSettings());

    this.panel.id = 'osQualityPanel';
    this.panel.className = 'os-quality-panel os-glass';
    this.panel.setAttribute('popover', 'auto');
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-labelledby', 'osQualityTitle');
    this.panel.addEventListener('toggle', () => {
      this.settings.setAttribute('aria-expanded', String(this.panel.matches(':popover-open')));
    });

    const header = document.createElement('header');
    header.className = 'os-quality-header';
    const title = document.createElement('h2');
    title.id = 'osQualityTitle';
    title.textContent = '画质设置';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'os-btn os-btn-icon os-glass os-quality-close';
    close.setAttribute('aria-label', '关闭画质设置');
    close.setAttribute('popovertarget', this.panel.id);
    close.setAttribute('popovertargetaction', 'hide');
    close.append(iconClose());
    header.append(iconSettings(24), title, close);

    const row = document.createElement('div');
    row.className = 'os-quality-options';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', '画质档位');
    for (const value of Object.keys(PRESETS) as QualityTier[]) {
      const preset = PRESETS[value];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'os-btn os-quality-option os-glass';
      button.dataset.quality = value;
      button.setAttribute('aria-label', preset.label);
      const label = document.createElement('span');
      label.textContent = preset.label;
      const summary = document.createElement('span');
      summary.className = 'os-quality-summary';
      summary.id = `osPresetSummary-${value}`;
      summary.textContent = preset.summary;
      button.setAttribute('aria-describedby', summary.id);
      const check = iconCheck();
      check.classList.add('os-quality-check');
      button.append(iconQualityLayers(preset.layers), label, summary, check);
      button.addEventListener('click', () => onSelect(value));
      this.choices.push(button);
      row.append(button);
    }
    this.detail.className = 'os-quality-detail';
    this.detail.setAttribute('role', 'status');
    this.setTier(tier);

    this.fps.type = 'button';
    this.fps.id = 'osFps';
    this.fps.className = 'os-btn os-fps os-glass';
    this.fpsLabel.className = 'os-fps-label';
    this.fps.append(iconPulse(), this.fpsLabel);
    this.fps.addEventListener('click', () => {
      this.setFpsMode(this.fpsMode === 'fps' ? 'detailed' : 'hidden');
      if (this.fps.hidden) this.settings.focus({ preventScroll: true });
    });
    this.toolbar.className = 'os-quality-toolbar';
    this.toolbar.append(this.fps, this.settings);

    this.restoreFps.type = 'button';
    this.restoreFps.className = 'os-btn os-restore-fps os-glass';
    this.restoreFps.append(iconPulse(), '显示帧率');
    this.restoreFps.addEventListener('click', () => {
      this.setFpsMode('fps');
      this.fps.focus({ preventScroll: true });
    });
    this.panel.append(header, row, this.detail, this.restoreFps);
    this.setFpsMode('fps');

    for (const control of [this.settings, this.fps, this.panel]) {
      control.addEventListener('keydown', (event) => {
        if (event.code === 'Space') event.stopPropagation();
      });
    }
    document.addEventListener('visibilitychange', () => {
      this.frames.length = 0;
      this.lastSample = null;
    }, { signal: this.listeners.signal });
  }

  setTier(tier: QualityTier): void {
    for (const button of this.choices) {
      button.setAttribute('aria-pressed', String(button.dataset.quality === tier));
    }
    this.detail.textContent = PRESETS[tier].detail;
  }

  recordFrame(now: number): void {
    if (document.hidden || this.frames.at(-1) === now) return;
    this.frames.push(now);
    this.lastSample ??= now;
    const cutoff = now - FPS_WINDOW_MS;
    while (this.frames.length > 1 && this.frames[1] <= cutoff) this.frames.shift();
    if (now - this.lastSample < FPS_WINDOW_MS) return;

    // Count the portion of the oldest frame interval that overlaps the last second.
    const [first, second] = this.frames;
    const intervals = this.frames.length - 2 + (second - Math.max(first, cutoff)) / (second - first);
    this.frameTime = FPS_WINDOW_MS / intervals;
    this.lastSample = now;
    this.updateFpsLabel();
  }

  destroy(): void {
    this.listeners.abort();
  }

  private setFpsMode(mode: typeof this.fpsMode): void {
    this.fpsMode = mode;
    this.fps.hidden = mode === 'hidden';
    this.fps.toggleAttribute('data-detailed', mode === 'detailed');
    this.restoreFps.hidden = mode !== 'hidden';
    this.fps.title = mode === 'fps' ? '显示帧时间' : '隐藏帧率';
    this.updateFpsLabel();
  }

  private updateFpsLabel(): void {
    if (this.fps.hidden) return;
    const fps = this.frameTime === null ? '—' : Math.round(FPS_WINDOW_MS / this.frameTime);
    const ms = this.frameTime === null ? '—' : this.frameTime.toFixed(1);
    this.fpsLabel.textContent = this.fpsMode === 'detailed' ? `${fps} FPS · ${ms} ms` : `${fps} FPS`;
  }
}
