// Mobile-friendly >=48px white glassmorphism buttons: reset, mute, sprint hold, and jump.
import { iconJump, iconReset, iconSprint, iconVolumeMuted, iconVolumeOn } from './icons.ts';

export interface TouchPadHandlers {
  onToggleMute(): boolean;
  onReset(): void;
  onSprintHold(down: boolean): void;
  onJumpPress?: () => void;
  onJumpRelease?: () => void;
}

export class TouchPad {
  readonly topCluster: HTMLDivElement;
  readonly bottomCluster: HTMLDivElement;
  readonly sprintBtn: HTMLButtonElement;
  readonly jumpBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(handlers: TouchPadHandlers, muted: boolean) {
    this.topCluster = document.createElement('div');
    this.topCluster.className = 'os-top-actions';

    this.resetBtn = document.createElement('button');
    this.resetBtn.type = 'button';
    this.resetBtn.id = 'osResetBtn';
    this.resetBtn.className = 'os-btn os-btn-icon os-glass';
    this.resetBtn.setAttribute('aria-label', '回到起点');
    this.resetBtn.title = '回到起点 (R)';
    this.resetBtn.appendChild(iconReset(20));

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.id = 'osMuteBtn';
    this.muteBtn.className = 'os-btn os-btn-icon os-glass';
    this.muteBtn.setAttribute('aria-label', '声音开关');
    this.muteBtn.title = '静音 / 取消静音 (M)';

    this.topCluster.append(this.resetBtn, this.muteBtn);

    this.bottomCluster = document.createElement('div');
    this.bottomCluster.className = 'os-bottom-actions';
    this.bottomCluster.id = 'osBottomActions';

    this.sprintBtn = document.createElement('button');
    this.sprintBtn.type = 'button';
    this.sprintBtn.id = 'osSprintBtn';
    this.sprintBtn.className = 'os-btn os-action-pad-btn os-sprint-btn os-glass';
    this.sprintBtn.setAttribute('aria-label', '按住奔跑');
    this.sprintBtn.title = '按住奔跑 (Shift)';
    const sprintLabel = document.createElement('span');
    sprintLabel.className = 'os-sprint-label';
    sprintLabel.textContent = '奔跑';
    this.sprintBtn.append(iconSprint(16), sprintLabel);

    this.jumpBtn = document.createElement('button');
    this.jumpBtn.type = 'button';
    this.jumpBtn.id = 'osJumpBtn';
    this.jumpBtn.className = 'os-btn os-action-pad-btn os-jump-btn os-glass';
    this.jumpBtn.setAttribute('aria-label', '跳跃');
    this.jumpBtn.title = '跳跃 (Space)';
    const jumpLabel = document.createElement('span');
    jumpLabel.className = 'os-jump-label';
    jumpLabel.textContent = '跳跃';
    this.jumpBtn.append(iconJump(16), jumpLabel);

    this.bottomCluster.append(this.sprintBtn, this.jumpBtn);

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

    const onJumpDown = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        this.jumpBtn.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointer events may have no active pointer */
      }
      this.jumpBtn.classList.add('is-active');
      this.jumpBtn.setAttribute('aria-pressed', 'true');
      handlers.onJumpPress?.();
    };
    const onJumpUp = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.jumpBtn.classList.remove('is-active');
      this.jumpBtn.setAttribute('aria-pressed', 'false');
      handlers.onJumpRelease?.();
    };
    this.jumpBtn.addEventListener('pointerdown', onJumpDown);
    this.jumpBtn.addEventListener('pointerup', onJumpUp);
    this.jumpBtn.addEventListener('pointercancel', onJumpUp);

    this.setMuted(muted);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.replaceChildren(muted ? iconVolumeMuted(20) : iconVolumeOn(20));
    this.muteBtn.classList.toggle('is-muted', muted);
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }

  setRunning(active: boolean): void {
    this.sprintBtn.classList.toggle('is-active', active);
    this.sprintBtn.setAttribute('aria-pressed', String(active));
  }

  setJumpState(active: boolean, airborne: boolean): void {
    this.jumpBtn.classList.toggle('is-active', active);
    this.jumpBtn.classList.toggle('is-airborne', airborne);
    this.jumpBtn.setAttribute('aria-pressed', String(active || airborne));
  }
}
