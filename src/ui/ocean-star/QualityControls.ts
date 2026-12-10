import type { QualityTier } from '../../render/quality.ts';
import { iconPulse, iconSettings } from './icons.ts';

const LABELS = { low: '低', medium: '中', high: '高' } as const;
const FPS_WINDOW_MS = 1000;

export class QualityControls {
  readonly settings = document.createElement('button');
  readonly panel = document.createElement('section');
  readonly fps = document.createElement('button');
  private readonly fpsLabel = document.createElement('span');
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
    this.settings.setAttribute('popovertarget', 'osQualityPanel');
    this.settings.title = '画质设置';
    this.settings.append(iconSettings());

    this.panel.id = 'osQualityPanel';
    this.panel.className = 'os-quality-panel os-glass';
    this.panel.setAttribute('popover', 'auto');
    this.panel.setAttribute('aria-labelledby', 'osQualityTitle');
    const title = document.createElement('h2');
    title.id = 'osQualityTitle';
    title.textContent = '画质';
    const row = document.createElement('div');
    row.className = 'os-quality-options';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-labelledby', title.id);
    for (const value of Object.keys(LABELS) as QualityTier[]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'os-btn os-quality-option';
      button.dataset.quality = value;
      button.textContent = LABELS[value];
      button.addEventListener('click', () => onSelect(value));
      this.choices.push(button);
      row.append(button);
    }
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
    this.restoreFps.type = 'button';
    this.restoreFps.className = 'os-btn os-restore-fps';
    this.restoreFps.textContent = '显示帧率';
    this.restoreFps.addEventListener('click', () => {
      this.setFpsMode('fps');
      this.fps.focus({ preventScroll: true });
    });
    this.panel.append(title, row, this.restoreFps);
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
