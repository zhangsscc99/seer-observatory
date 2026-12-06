// Mobile-friendly >=48px buttons for Ocean Star: mute, reset-to-spawn, and sprint hold.

export interface TouchPadHandlers {
  onToggleMute(): boolean;
  onReset(): void;
  onSprintHold(down: boolean): void;
}

export class TouchPad {
  readonly topCluster: HTMLDivElement;
  readonly sprintBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(handlers: TouchPadHandlers, muted: boolean) {
    this.topCluster = document.createElement('div');
    this.topCluster.className = 'os-top-actions';

    this.resetBtn = document.createElement('button');
    this.resetBtn.type = 'button';
    this.resetBtn.id = 'osResetBtn';
    this.resetBtn.className = 'os-btn os-btn-icon';
    this.resetBtn.setAttribute('aria-label', '回到起点');
    this.resetBtn.title = '回到起点 (R)';
    this.resetBtn.textContent = '↺';

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.id = 'osMuteBtn';
    this.muteBtn.className = 'os-btn os-btn-icon';
    this.muteBtn.setAttribute('aria-label', '声音开关');
    this.muteBtn.title = '静音 / 取消静音 (M)';

    this.topCluster.append(this.resetBtn, this.muteBtn);

    this.sprintBtn = document.createElement('button');
    this.sprintBtn.type = 'button';
    this.sprintBtn.id = 'osSprintBtn';
    this.sprintBtn.className = 'os-btn os-sprint-btn';
    this.sprintBtn.setAttribute('aria-label', '按住奔跑');
    this.sprintBtn.textContent = '奔跑';

    const bindTap = (btn: HTMLButtonElement, fn: () => void): void => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
    };

    bindTap(this.resetBtn, () => handlers.onReset());
    bindTap(this.muteBtn, () => this.setMuted(handlers.onToggleMute()));

    const setSprint = (down: boolean) => (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (down) {
        try {
          this.sprintBtn.setPointerCapture(e.pointerId);
        } catch {
          /* synthetic pointer events may have no active pointer */
        }
      }
      this.setRunning(down);
      handlers.onSprintHold(down);
    };
    this.sprintBtn.addEventListener('pointerdown', setSprint(true));
    this.sprintBtn.addEventListener('pointerup', setSprint(false));
    this.sprintBtn.addEventListener('pointercancel', setSprint(false));

    this.setMuted(muted);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '✕' : '♪';
    this.muteBtn.classList.toggle('is-muted', muted);
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }

  setRunning(active: boolean): void {
    this.sprintBtn.classList.toggle('is-active', active);
  }
}
