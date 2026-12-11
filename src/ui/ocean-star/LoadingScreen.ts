import './loading.css';
import reefEmblem from './reef-emblem.svg?raw';

const TIPS = [
  '拖动右侧画面可以环顾周围。',
  '按住上浮，可以从高处观察地形。',
  '按住冲刺，可以快速穿过开阔水域。',
];

export interface LoadingScreenOptions {
  mount: HTMLElement;
  sceneTitle: string;
  onRetry: () => void;
}

export class LoadingScreen {
  readonly el: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly track: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly detailEl: HTMLElement;
  private readonly digits: NodeListOf<HTMLElement>;
  private readonly tips: NodeListOf<HTMLElement>;
  private readonly content: HTMLElement;
  private readonly failure: HTMLElement;
  private readonly errorEl: HTMLElement;
  private readonly retryBtn: HTMLButtonElement;
  private tipTimer: number | undefined;
  private tipIndex = 0;
  private exit: Promise<void> | null = null;

  constructor(opts: LoadingScreenOptions) {
    this.el = document.createElement('section');
    this.el.id = 'osLoadingScreen';
    this.el.className = 'os-loading';
    this.el.setAttribute('aria-labelledby', 'osLoadingTitle');

    this.el.innerHTML = `
      <div class="os-loading-bg" aria-hidden="true">
        <div class="os-loading-rays"></div>
        <div class="os-loading-floor"></div>
        <div class="os-loading-motes"></div>
        <div class="os-loading-motes os-loading-motes-near"></div>
      </div>
      <div class="os-loading-card os-glass">
        <div class="os-load-identity">
          <div class="os-loading-emblem" aria-hidden="true">${reefEmblem}</div>
          <h1 id="osLoadingTitle" class="os-loading-title"></h1>
        </div>
        <div class="os-load-stage">
          <div class="os-load-content">
            <div class="os-load-heading">
              <span class="os-load-status" role="status">载入场景资源</span>
              <span class="os-load-pct" id="osLoadPct" aria-hidden="true">
                <span class="os-load-digit" data-empty></span><span class="os-load-digit" data-empty></span><span class="os-load-digit"></span><span class="os-load-unit">%</span>
              </span>
            </div>
            <div class="os-load-bar-track" role="progressbar" aria-label="载入场景资源" aria-valuenow="0">
              <div class="os-load-bar-fill"></div>
            </div>
            <p class="os-load-detail" id="osLoadDetail"></p>
            <div class="os-load-tips">
              <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
                <path d="M12 2.5 21.5 12 12 21.5 2.5 12 12 2.5Z" stroke="currentColor" stroke-opacity=".55"/>
                <path d="m12 7.5 1.1 3.4 3.4 1.1-3.4 1.1-1.1 3.4-1.1-3.4L7.5 12l3.4-1.1L12 7.5Z" fill="currentColor"/>
              </svg>
              <div class="os-load-tip-copy">
                ${TIPS.map((tip, i) => `<p class="os-load-tip" aria-hidden="${i !== 0}">${tip}</p>`).join('')}
              </div>
            </div>
          </div>
          <div class="os-load-failure" hidden>
            <div class="os-load-error-copy" role="alert">
              <p>场景资源载入中断</p>
              <p class="os-load-error" id="osLoadError" tabindex="0"></p>
            </div>
            <button type="button" class="os-load-retry os-btn os-glass" id="osRetryBtn" hidden>重试加载</button>
          </div>
        </div>
      </div>
    `;

    this.titleEl = this.el.querySelector('#osLoadingTitle')!;
    this.track = this.el.querySelector('.os-load-bar-track')!;
    this.statusEl = this.el.querySelector('.os-load-status')!;
    this.detailEl = this.el.querySelector('#osLoadDetail')!;
    this.digits = this.el.querySelectorAll('.os-load-digit');
    this.tips = this.el.querySelectorAll('.os-load-tip');
    this.content = this.el.querySelector('.os-load-content')!;
    this.failure = this.el.querySelector('.os-load-failure')!;
    this.errorEl = this.el.querySelector('#osLoadError')!;
    this.retryBtn = this.el.querySelector('#osRetryBtn')!;
    this.retryBtn.addEventListener('click', opts.onRetry);

    this.el.hidden = true;
    opts.mount.appendChild(this.el);
    this.show(opts.sceneTitle);
  }

  show(sceneTitle: string): void {
    if (!this.el.hidden) return;
    this.exit = null;
    this.el.classList.remove('is-complete');
    this.clearError();
    this.showPercent(0);
    this.titleEl.textContent = sceneTitle;
    this.statusEl.textContent = '载入场景资源';
    this.detailEl.textContent = `正在连接${sceneTitle}…`;
    this.tips[this.tipIndex].setAttribute('aria-hidden', 'true');
    this.tipIndex = 0;
    this.tips[0].setAttribute('aria-hidden', 'false');
    this.el.hidden = false;
    this.tipTimer = window.setInterval(() => {
      this.tips[this.tipIndex].setAttribute('aria-hidden', 'true');
      this.tipIndex = (this.tipIndex + 1) % this.tips.length;
      this.tips[this.tipIndex].setAttribute('aria-hidden', 'false');
    }, 3000);
  }

  setProgress(loaded: number, total: number): void {
    const ratio = total > 0 ? Math.max(0, Math.min(1, loaded / total)) : 0;
    this.showPercent(Math.min(99, Math.round(ratio * 100)));
    this.detailEl.textContent = ratio === 1
      ? '正在准备出生点画面…'
      : `已载入 ${Math.floor(loaded)} / ${total} 项资源`;
  }

  setError(message: string): void {
    this.el.classList.add('is-error');
    this.failure.hidden = false;
    this.errorEl.textContent = message;
    this.errorEl.scrollTop = 0;
    this.retryBtn.hidden = false;
  }

  clearError(): void {
    this.el.classList.remove('is-error');
    this.failure.hidden = true;
    this.errorEl.textContent = '';
    this.retryBtn.hidden = true;
  }

  hide(): Promise<void> {
    return this.exit ??= this.finish();
  }

  isVisible(): boolean {
    return !this.el.hidden;
  }

  private showPercent(percent: number): void {
    const value = String(percent);
    if (this.track.getAttribute('aria-valuenow') === value) return;
    this.track.setAttribute('aria-valuenow', value);
    this.track.style.setProperty('--os-loaded', `${percent - 100}%`);
    const figures = value.padStart(this.digits.length);
    this.digits.forEach((digit, i) => {
      const figure = figures[i].trim();
      digit.toggleAttribute('data-empty', !figure);
      digit.style.setProperty('--os-digit', figure || '0');
    });
  }

  private async finish(): Promise<void> {
    window.clearInterval(this.tipTimer);
    this.showPercent(100);
    this.statusEl.textContent = '场景已就绪';
    this.detailEl.textContent = `正在进入${this.titleEl.textContent}…`;
    this.el.classList.add('is-complete');
    const [animation] = this.el.getAnimations();
    await animation?.finished.catch(() => {});
    this.el.hidden = true;
  }
}
