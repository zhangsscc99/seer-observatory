// Unified white glassmorphism overlays: loading screen, transient toast bar, and error alert.
// All surfaces consume the exact same design tokens from ./theme.ts via CSS custom properties.
import { OCEAN_STAR } from '../../game/ocean-star.ts';
import { iconAlert, iconReset } from './icons.ts';

export interface ErrorAlertOptions {
  title: string;
  detail?: string;
  retryLabel?: string;
  dismissLabel?: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}

export class LoadingOverlay {
  readonly el: HTMLDivElement;
  private readonly statusEl: HTMLDivElement;
  private readonly detailEl: HTMLDivElement;
  private readonly fillEl: HTMLDivElement;
  private hideTimer: number | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'osLoadingOverlay';
    this.el.className = 'os-overlay is-hidden';
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');

    const card = document.createElement('div');
    card.id = 'osLoadingCard';
    card.className = 'os-loading-card os-glass';

    const header = document.createElement('div');
    header.className = 'os-loading-header';

    const spinner = document.createElement('span');
    spinner.className = 'os-spinner';
    spinner.setAttribute('aria-hidden', 'true');

    const title = document.createElement('div');
    title.className = 'os-loading-title';
    title.textContent = OCEAN_STAR.title;

    header.append(spinner, title);

    this.statusEl = document.createElement('div');
    this.statusEl.id = 'osLoadingText';
    this.statusEl.className = 'os-loading-status';
    this.statusEl.textContent = '正在准备海底浅滩…';

    const track = document.createElement('div');
    track.className = 'os-progress-track';
    this.fillEl = document.createElement('div');
    this.fillEl.id = 'osLoadingProgress';
    this.fillEl.className = 'os-progress-fill';
    track.appendChild(this.fillEl);

    this.detailEl = document.createElement('div');
    this.detailEl.className = 'os-loading-detail';
    this.detailEl.textContent = '0%';

    card.append(header, this.statusEl, track, this.detailEl);
    this.el.appendChild(card);
  }

  show(progress: number, status?: string, detail?: string): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
    this.fillEl.style.width = `${Math.round(clamped * 100)}%`;
    if (status !== undefined) this.statusEl.textContent = status;
    this.detailEl.textContent = detail ?? `${Math.round(clamped * 100)}%`;
    this.el.classList.remove('is-hidden');
    this.el.setAttribute('aria-hidden', 'false');
  }

  hide(immediate = false): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.fillEl.style.width = '100%';
    if (immediate) {
      this.el.style.transition = 'none';
      this.el.classList.add('is-hidden');
      this.el.setAttribute('aria-hidden', 'true');
      void this.el.offsetHeight;
      this.el.style.transition = '';
      return;
    }
    this.el.classList.add('is-hidden');
    this.el.setAttribute('aria-hidden', 'true');
  }

  destroy(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }
}

export class ToastBar {
  readonly el: HTMLDivElement;
  private timer: number | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'osToast';
    this.el.className = 'os-toast os-glass is-hidden';
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    this.el.setAttribute('aria-hidden', 'true');
  }

  show(message: string, durationMs = 1800): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.el.textContent = message;
    this.el.classList.remove('is-hidden');
    this.el.setAttribute('aria-hidden', 'false');
    if (durationMs > 0) {
      this.timer = window.setTimeout(() => this.hide(), durationMs);
    }
  }

  hide(): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.el.classList.add('is-hidden');
    this.el.setAttribute('aria-hidden', 'true');
  }

  destroy(): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

export class ErrorAlert {
  readonly el: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly detailEl: HTMLDivElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly dismissBtn: HTMLButtonElement;
  private onRetry: (() => void) | null = null;
  private onDismiss: (() => void) | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'osErrorAlert';
    this.el.className = 'os-overlay is-hidden';
    this.el.setAttribute('role', 'alertdialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-hidden', 'true');

    const card = document.createElement('div');
    card.id = 'osErrorCard';
    card.className = 'os-error-card os-glass';

    const header = document.createElement('div');
    header.className = 'os-error-header';
    const icon = iconAlert(20);
    this.titleEl = document.createElement('div');
    this.titleEl.id = 'osErrorTitle';
    this.titleEl.className = 'os-error-title';
    header.append(icon, this.titleEl);

    this.detailEl = document.createElement('div');
    this.detailEl.id = 'osErrorDetail';
    this.detailEl.className = 'os-error-detail';

    const actions = document.createElement('div');
    actions.className = 'os-error-actions';

    this.retryBtn = document.createElement('button');
    this.retryBtn.type = 'button';
    this.retryBtn.id = 'osErrorRetryBtn';
    this.retryBtn.className = 'os-btn os-btn-action os-glass';
    const retryTxt = document.createElement('span');
    retryTxt.textContent = '重新加载';
    this.retryBtn.append(iconReset(16), retryTxt);
    this.retryBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.onRetry) {
        this.onRetry();
      } else {
        window.location.reload();
      }
    });

    this.dismissBtn = document.createElement('button');
    this.dismissBtn.type = 'button';
    this.dismissBtn.id = 'osErrorDismissBtn';
    this.dismissBtn.className = 'os-btn os-btn-action os-glass';
    this.dismissBtn.textContent = '继续浏览';
    this.dismissBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.hide();
      this.onDismiss?.();
    });

    actions.append(this.retryBtn, this.dismissBtn);
    card.append(header, this.detailEl, actions);
    this.el.appendChild(card);
  }

  show(opts: ErrorAlertOptions): void {
    this.titleEl.textContent = opts.title;
    this.detailEl.textContent = opts.detail ?? '请检查网络连接或刷新页面重试。';
    const retrySpan = this.retryBtn.querySelector('span');
    if (retrySpan) retrySpan.textContent = opts.retryLabel ?? '重新加载';
    this.dismissBtn.textContent = opts.dismissLabel ?? '继续浏览';
    this.dismissBtn.hidden = opts.onDismiss === undefined;
    this.onRetry = opts.onRetry ?? null;
    this.onDismiss = opts.onDismiss ?? null;
    this.el.classList.remove('is-hidden');
    this.el.setAttribute('aria-hidden', 'false');
  }

  hide(): void {
    this.el.classList.add('is-hidden');
    this.el.setAttribute('aria-hidden', 'true');
  }
}
