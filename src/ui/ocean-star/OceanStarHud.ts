import './styles.css';
import type { SwimState, ZoneId } from '../../game/ocean-star.ts';
import type { QualityTier } from '../../render/quality.ts';
import { iconSceneSwitch } from './icons.ts';
import { QualityControls } from './QualityControls.ts';
import { ErrorAlert, LoadingOverlay, ToastBar, type ErrorAlertOptions } from './StatusOverlay.ts';
import { applyOceanStarTheme } from './theme.ts';
import { TouchPad, type TouchPadHandlers } from './TouchPad.ts';
import { ZoneBanner } from './ZoneBanner.ts';

export interface OceanStarHudOptions extends TouchPadHandlers {
  mount: HTMLElement;
  sceneTitle: string;
  muted: boolean;
  glassFallback?: boolean;
  quality?: { tier: QualityTier; onSelect: (tier: QualityTier) => void };
  onSceneSwitch?: () => void;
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
  readonly touchPad: TouchPad;
  readonly quality?: QualityControls;
  readonly moveStatusEl: HTMLDivElement;
  readonly loading: LoadingOverlay;
  readonly toast: ToastBar;
  readonly errorAlert: ErrorAlert;
  private readonly mount: HTMLElement;
  private readonly sceneSwitch?: HTMLButtonElement;
  private readonly moveStatusDot: HTMLSpanElement;
  private readonly moveStatusText: HTMLSpanElement;

  constructor(opts: OceanStarHudOptions) {
    this.mount = opts.mount;
    applyOceanStarTheme(document.documentElement, opts.glassFallback);

    this.banner = new ZoneBanner(opts.sceneTitle);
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
    this.toast = new ToastBar();
    this.loading = new LoadingOverlay(opts.sceneTitle);
    this.errorAlert = new ErrorAlert();
    if (opts.quality) {
      this.quality = new QualityControls(opts.quality.tier, opts.quality.onSelect);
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

    const location = document.createElement('div');
    location.className = 'os-location';
    location.append(this.banner.el);
    if (opts.onSceneSwitch) {
      this.sceneSwitch = document.createElement('button');
      this.sceneSwitch.id = 'osSceneSwitch';
      this.sceneSwitch.type = 'button';
      this.sceneSwitch.className = 'os-scene-switch os-btn os-glass';
      this.sceneSwitch.addEventListener('click', opts.onSceneSwitch);
      location.append(this.sceneSwitch);
    }
    location.append(this.moveStatusEl);

    const controlsHint = document.createElement('div');
    controlsHint.id = 'osControlsHint';
    controlsHint.className = 'os-controls-hint os-glass';
    controlsHint.textContent = '左摇杆移动 · 右滑转视角';

    const bottomRow = document.createElement('div');
    bottomRow.className = 'os-bottom-row';
    bottomRow.append(controlsHint, this.touchPad.bottomCluster);

    this.mount.replaceChildren(
      location,
      this.touchPad.topCluster,
      ...(this.quality ? [this.quality.toolbar, this.quality.panel] : []),
      bottomRow,
      this.toast.el,
      this.loading.el,
      this.errorAlert.el,
    );
  }

  setZone(zone: ZoneId): void {
    this.banner.setZone(zone);
  }

  setSceneTitle(title: string): void {
    this.banner.setTitle(title);
    this.loading.setSceneTitle(title);
  }

  setSceneDestination(label: string): void {
    this.sceneSwitch?.replaceChildren(label, iconSceneSwitch());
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

    const { swimState } = state;
    if (swimState === 'ground' && !sprinting) {
      this.updateMoveStatus('idle');
      return;
    }
    if (sprinting && (swimState === 'hovering' || swimState === 'ground')) {
      const mult = (1 + 0.9 * Math.max(0, Math.min(1, state.sprintBlend))).toFixed(1);
      if (swimState === 'hovering') this.updateMoveStatus('hover', `冲刺游动 · ${mult}×`);
      else this.updateMoveStatus('sprint', `冲刺中 · ${mult}×`);
      return;
    }
    const alt = Math.max(0, state.altitudeM).toFixed(1);
    if (swimState === 'ascending') this.updateMoveStatus('ascend', `${sprinting ? '冲刺上浮' : '上浮中'} · +${alt}m`);
    else if (swimState === 'descending') this.updateMoveStatus('descend', `下沉中 · +${alt}m`);
    else this.updateMoveStatus('hover', `水中悬浮 · +${alt}m`);
  }

  private updateMoveStatus(mode: string, label?: string): void {
    if (this.moveStatusEl.dataset.mode !== mode) {
      this.moveStatusEl.dataset.mode = mode;
      this.moveStatusEl.classList.toggle('is-hidden', mode === 'idle');
    }
    if (label !== undefined && this.moveStatusText.textContent !== label) this.moveStatusText.textContent = label;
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
