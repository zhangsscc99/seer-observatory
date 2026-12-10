// Standalone HUD root for Ocean Star · Coral Shoal.
// Unified white semi-transparent glassmorphism (DIRECTIVES C5 / GOAL-QUALITY §5.5).
import './styles.css';
import type { SwimState, ZoneId } from '../../game/ocean-star.ts';
import type { QualityTier } from '../../render/quality.ts';
import { ControlsHint } from './ControlsHint.ts';
import { QualityControls } from './QualityControls.ts';
import { ErrorAlert, LoadingOverlay, ToastBar, type ErrorAlertOptions } from './StatusOverlay.ts';
import { applyOceanStarTheme } from './theme.ts';
import { TouchPad, type TouchPadHandlers } from './TouchPad.ts';
import { ZoneBanner } from './ZoneBanner.ts';

export interface OceanStarHudOptions extends TouchPadHandlers {
  mount: HTMLElement;
  muted: boolean;
  isTouch?: boolean;
  glassFallback?: boolean;
  quality?: { tier: QualityTier; onSelect: (tier: QualityTier) => void };
}

export interface HudMoveState {
  running: boolean;
  sprintBlend: number;
  swimState: SwimState;
  ascendHeld: boolean;
  descendHeld: boolean;
  altitudeM: number;
}

export class OceanStarHud {
  readonly banner: ZoneBanner;
  readonly hint: ControlsHint;
  readonly touchPad: TouchPad;
  readonly quality?: QualityControls;
  readonly moveStatusEl: HTMLDivElement;
  readonly loading: LoadingOverlay;
  readonly toast: ToastBar;
  readonly errorAlert: ErrorAlert;
  private readonly mount: HTMLElement;
  private readonly moveStatusDot: HTMLSpanElement;
  private readonly moveStatusText: HTMLSpanElement;

  constructor(opts: OceanStarHudOptions) {
    this.mount = opts.mount;
    applyOceanStarTheme(document.documentElement, opts.glassFallback);

    const isTouch =
      opts.isTouch ??
      (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches);

    this.banner = new ZoneBanner();
    this.touchPad = new TouchPad(
      {
        onToggleMute: opts.onToggleMute,
        onReset: opts.onReset,
        onSprintHold: opts.onSprintHold,
        onAscendHold: opts.onAscendHold,
        onDescendHold: opts.onDescendHold,
      },
      opts.muted,
    );
    this.hint = new ControlsHint(Boolean(isTouch));
    this.toast = new ToastBar();
    this.loading = new LoadingOverlay();
    this.errorAlert = new ErrorAlert();
    if (opts.quality) {
      this.quality = new QualityControls(opts.quality.tier, opts.quality.onSelect);
      this.touchPad.topCluster.append(this.quality.settings);
    }

    this.moveStatusEl = document.createElement('div');
    this.moveStatusEl.id = 'osMoveStatus';
    this.moveStatusEl.className = 'os-move-status os-glass is-hidden';
    this.moveStatusEl.setAttribute('role', 'status');
    this.moveStatusEl.setAttribute('aria-live', 'polite');
    this.moveStatusEl.dataset.mode = 'idle';
    this.moveStatusDot = document.createElement('span');
    this.moveStatusDot.className = 'os-move-status-dot';
    this.moveStatusDot.setAttribute('aria-hidden', 'true');
    this.moveStatusText = document.createElement('span');
    this.moveStatusText.className = 'os-move-status-text';
    this.moveStatusEl.append(this.moveStatusDot, this.moveStatusText);

    this.mount.replaceChildren(
      this.banner.el,
      this.moveStatusEl,
      this.touchPad.topCluster,
      ...(this.quality ? [this.quality.fps, this.quality.panel] : []),
      this.touchPad.bottomCluster,
      this.hint.el,
      this.toast.el,
      this.loading.el,
      this.errorAlert.el,
    );
  }

  setZone(zone: ZoneId): void {
    this.banner.setZone(zone);
  }

  setMuted(muted: boolean): void {
    this.touchPad.setMuted(muted);
  }

  setRunning(active: boolean): void {
    this.touchPad.setRunning(active);
  }

  setMoveState(state: HudMoveState): void {
    const sprinting = state.running || state.sprintBlend > 0.15;
    this.touchPad.setRunning(sprinting);
    this.touchPad.setVerticalState(state.ascendHeld, state.descendHeld);

    const alt = Math.max(0, state.altitudeM).toFixed(1);
    const mult = (1 + 0.9 * Math.max(0, Math.min(1, state.sprintBlend))).toFixed(1);

    if (state.swimState === 'ascending') {
      this.moveStatusEl.classList.remove('is-hidden');
      this.moveStatusEl.dataset.mode = 'ascend';
      this.moveStatusText.textContent = sprinting ? `冲刺上浮 · +${alt}m` : `上浮中 · +${alt}m`;
    } else if (state.swimState === 'descending') {
      this.moveStatusEl.classList.remove('is-hidden');
      this.moveStatusEl.dataset.mode = 'descend';
      this.moveStatusText.textContent = `下沉中 · +${alt}m`;
    } else if (state.swimState === 'hovering') {
      this.moveStatusEl.classList.remove('is-hidden');
      this.moveStatusEl.dataset.mode = 'hover';
      this.moveStatusText.textContent = sprinting ? `冲刺游动 · ${mult}×` : `水中悬浮 · +${alt}m`;
    } else if (sprinting) {
      this.moveStatusEl.classList.remove('is-hidden');
      this.moveStatusEl.dataset.mode = 'sprint';
      this.moveStatusText.textContent = `冲刺中 · ${mult}×`;
    } else {
      this.moveStatusEl.classList.add('is-hidden');
      this.moveStatusEl.dataset.mode = 'idle';
    }
  }

  setLoading(progress: number, status?: string, detail?: string): void {
    this.loading.show(progress, status, detail);
  }

  hideLoading(immediate = false): void {
    this.loading.hide(immediate);
  }

  showToast(message: string, durationMs = 1800): void {
    this.toast.show(message, durationMs);
  }

  hideToast(): void {
    this.toast.hide();
  }

  showError(opts: ErrorAlertOptions): void {
    this.errorAlert.show(opts);
  }

  hideError(): void {
    this.errorAlert.hide();
  }

  setGlassFallback(enabled: boolean): void {
    applyOceanStarTheme(document.documentElement, enabled);
  }

  destroy(): void {
    this.loading.destroy();
    this.toast.destroy();
    this.quality?.destroy();
    this.mount.replaceChildren();
  }
}
