// Standalone HUD root for Ocean Star · Coral Shoal.
// Unified white semi-transparent glassmorphism (DIRECTIVES C5 / GOAL-QUALITY §5.5).
import './styles.css';
import type { ZoneId } from '../../game/ocean-star.ts';
import { ControlsHint } from './ControlsHint.ts';
import { ErrorAlert, LoadingOverlay, ToastBar, type ErrorAlertOptions } from './StatusOverlay.ts';
import { applyOceanStarTheme } from './theme.ts';
import { TouchPad, type TouchPadHandlers } from './TouchPad.ts';
import { ZoneBanner } from './ZoneBanner.ts';

export interface OceanStarHudOptions extends TouchPadHandlers {
  mount: HTMLElement;
  muted: boolean;
  isTouch?: boolean;
  glassFallback?: boolean;
}

export class OceanStarHud {
  readonly banner: ZoneBanner;
  readonly hint: ControlsHint;
  readonly touchPad: TouchPad;
  readonly loading: LoadingOverlay;
  readonly toast: ToastBar;
  readonly errorAlert: ErrorAlert;
  private readonly mount: HTMLElement;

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
      },
      opts.muted,
    );
    this.hint = new ControlsHint(Boolean(isTouch));
    this.toast = new ToastBar();
    this.loading = new LoadingOverlay();
    this.errorAlert = new ErrorAlert();

    this.mount.replaceChildren(
      this.banner.el,
      this.touchPad.topCluster,
      this.touchPad.sprintBtn,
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
    this.mount.replaceChildren();
  }
}
