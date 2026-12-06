// Full-screen production-grade Ocean Star loading screen.
// Shown while seer-express.glb + all 20 oceanstar GLBs load; hides only once
// every asset is ready and the complete scene has rendered. On any load error,
// stays visible with an error message and a retry button (zero placeholders).
export interface LoadingScreenOptions {
  mount: HTMLElement;
  onRetry: () => void;
}

export class LoadingScreen {
  readonly el: HTMLElement;
  private readonly barFill: HTMLElement;
  private readonly pctEl: HTMLElement;
  private readonly detailEl: HTMLElement;
  private readonly errorEl: HTMLElement;
  private readonly retryBtn: HTMLButtonElement;
  private visible = true;

  constructor(opts: LoadingScreenOptions) {
    this.el = document.createElement('div');
    this.el.id = 'osLoadingScreen';
    this.el.className = 'os-loading';
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');

    this.el.innerHTML = `
      <div class="os-loading-bg" aria-hidden="true">
        <div class="os-loading-rays"></div>
        <div class="os-loading-bubble os-b1"></div>
        <div class="os-loading-bubble os-b2"></div>
        <div class="os-loading-bubble os-b3"></div>
      </div>
      <div class="os-loading-card">
        <div class="os-loading-emblem" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="52" height="52" fill="none">
            <circle cx="32" cy="32" r="28" fill="url(#osEmblemBg)" stroke="rgba(255,250,240,0.9)" stroke-width="2.5"/>
            <path d="M32 48V18M32 16C36 22 36 27 32 31C28 27 28 22 32 16Z" stroke="#62f4ec" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M32 34C24 31 20 25 23 22C26 21 29 26 32 34Z" stroke="#62f4ec" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M32 34C40 31 44 25 41 22C38 21 35 26 32 34Z" stroke="#62f4ec" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M32 42C25 40 21 35 24 32" stroke="#ffd88e" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M32 42C39 40 43 35 40 32" stroke="#ffd88e" stroke-width="2.2" stroke-linecap="round"/>
            <defs>
              <linearGradient id="osEmblemBg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
                <stop stop-color="#3c8ad6"/>
                <stop offset="1" stop-color="#5a56a6"/>
              </linearGradient>
            </defs>
          </svg>
        </div>
        <h1 class="os-loading-title">海洋星 · 珊瑚浅滩</h1>
        <p class="os-loading-sub">浅滩暖阳与珊瑚生态正在就绪</p>
        <div class="os-load-bar-row">
          <div class="os-load-bar-track">
            <div class="os-load-bar-fill" id="osLoadBarFill"></div>
          </div>
          <span class="os-load-pct" id="osLoadPct">0%</span>
        </div>
        <div class="os-load-detail" id="osLoadDetail">正在载入主角与场景资源 (0 / 21)…</div>
        <div class="os-load-error" id="osLoadError" hidden></div>
        <button type="button" class="os-load-retry" id="osRetryBtn" hidden>重试加载</button>
      </div>
    `;

    this.barFill = this.el.querySelector('#osLoadBarFill') as HTMLElement;
    this.pctEl = this.el.querySelector('#osLoadPct') as HTMLElement;
    this.detailEl = this.el.querySelector('#osLoadDetail') as HTMLElement;
    this.errorEl = this.el.querySelector('#osLoadError') as HTMLElement;
    this.retryBtn = this.el.querySelector('#osRetryBtn') as HTMLButtonElement;

    this.retryBtn.addEventListener('click', () => {
      this.clearError();
      opts.onRetry();
    });

    opts.mount.appendChild(this.el);
  }

  setProgress(loaded: number, total: number, label?: string): void {
    const ratio = total > 0 ? Math.max(0, Math.min(1, loaded / total)) : 0;
    const pct = Math.round(ratio * 100);
    this.barFill.style.width = `${pct}%`;
    this.pctEl.textContent = `${pct}%`;
    this.detailEl.textContent =
      label ?? (pct >= 100 ? '资源已全部就绪，正在点亮珊瑚浅滩…' : `正在载入主角与场景资源 (${Math.floor(loaded)} / ${total})…`);
  }

  setError(message: string): void {
    this.el.classList.add('is-error');
    this.errorEl.textContent = message;
    this.errorEl.hidden = false;
    this.retryBtn.hidden = false;
    this.detailEl.textContent = '部分资源加载失败，已停止展示半成品画面';
  }

  clearError(): void {
    this.el.classList.remove('is-error');
    this.errorEl.hidden = true;
    this.errorEl.textContent = '';
    this.retryBtn.hidden = true;
    this.detailEl.textContent = '正在重新连接海洋星资源…';
  }

  hide(): void {
    this.visible = false;
    this.el.classList.add('is-hidden');
    this.el.setAttribute('aria-hidden', 'true');
  }

  isVisible(): boolean {
    return this.visible && !this.el.classList.contains('is-hidden');
  }
}
