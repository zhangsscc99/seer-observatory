import {
  iconAscend,
  iconDescend,
  iconReset,
  iconSprint,
  iconVolumeMuted,
  iconVolumeOn,
} from './icons.ts';

export interface TouchPadHandlers {
  onToggleMute(): boolean;
  onReset(): void;
  onSprintHold(down: boolean): void;
  onAscendHold?: (down: boolean) => void;
  onDescendHold?: (down: boolean) => void;
}

export class TouchPad {
  readonly topCluster: HTMLDivElement;
  readonly bottomCluster: HTMLDivElement;
  readonly sprintBtn: HTMLButtonElement;
  readonly ascendBtn: HTMLButtonElement;
  readonly descendBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(handlers: TouchPadHandlers, muted: boolean) {
    this.topCluster = document.createElement('div');
    this.topCluster.className = 'os-top-actions';

    this.resetBtn = document.createElement('button');
    this.resetBtn.type = 'button';
    this.resetBtn.id = 'osResetBtn';
    this.resetBtn.className = 'os-btn os-btn-icon os-glass';
    this.resetBtn.setAttribute('aria-label', '重置视角并回到起点');
    this.resetBtn.title = '重置视角并回到起点 (R)';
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
    this.sprintBtn.setAttribute('aria-label', '按住冲刺');
    this.sprintBtn.title = '按住冲刺 (Shift)';
    const sprintLabel = document.createElement('span');
    sprintLabel.className = 'os-sprint-label';
    sprintLabel.textContent = '冲刺';
    this.sprintBtn.append(iconSprint(18), sprintLabel);

    this.ascendBtn = document.createElement('button');
    this.ascendBtn.type = 'button';
    this.ascendBtn.id = 'osAscendBtn';
    this.ascendBtn.className = 'os-btn os-action-pad-btn os-ascend-btn os-glass';
    this.ascendBtn.setAttribute('aria-label', '按住上浮');
    this.ascendBtn.title = '按住上浮 (Space)';
    const ascendLabel = document.createElement('span');
    ascendLabel.className = 'os-ascend-label';
    ascendLabel.textContent = '上浮';
    this.ascendBtn.append(iconAscend(18), ascendLabel);

    this.descendBtn = document.createElement('button');
    this.descendBtn.type = 'button';
    this.descendBtn.id = 'osDescendBtn';
    this.descendBtn.className = 'os-btn os-action-pad-btn os-descend-btn os-glass';
    this.descendBtn.setAttribute('aria-label', '按住下沉');
    this.descendBtn.title = '按住下沉 (Ctrl / Q)';
    const descendLabel = document.createElement('span');
    descendLabel.className = 'os-descend-label';
    descendLabel.textContent = '下沉';
    this.descendBtn.append(iconDescend(18), descendLabel);

    this.bottomCluster.append(this.sprintBtn, this.ascendBtn, this.descendBtn);

    const bindTap = (btn: HTMLButtonElement, fn: () => void): void => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
      btn.addEventListener('keydown', (e) => {
        if (e.code === 'Space') e.stopPropagation();
      });
      btn.addEventListener('click', (e) => {
        if (e.detail === 0) fn();
      });
    };

    const bindHold = (
      btn: HTMLButtonElement,
      setVisual: (down: boolean) => void,
      onChange: (down: boolean) => void,
    ): void => {
      const setState = (down: boolean) => (e: PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (down) {
          try {
            btn.setPointerCapture(e.pointerId);
          } catch {
            /* synthetic pointer events may have no active pointer */
          }
        }
        setVisual(down);
        onChange(down);
      };
      btn.addEventListener('pointerdown', setState(true));
      btn.addEventListener('pointerup', setState(false));
      btn.addEventListener('pointercancel', setState(false));
      btn.addEventListener('lostpointercapture', () => {
        setVisual(false);
        onChange(false);
      });
    };

    bindTap(this.resetBtn, () => handlers.onReset());
    bindTap(this.muteBtn, () => this.setMuted(handlers.onToggleMute()));

    bindHold(
      this.sprintBtn,
      (down) => this.setRunning(down),
      (down) => handlers.onSprintHold(down),
    );
    bindHold(
      this.ascendBtn,
      (down) => this.setAscendActive(down),
      (down) => handlers.onAscendHold?.(down),
    );
    bindHold(
      this.descendBtn,
      (down) => this.setDescendActive(down),
      (down) => handlers.onDescendHold?.(down),
    );

    this.setMuted(muted);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.replaceChildren(muted ? iconVolumeMuted(20) : iconVolumeOn(20));
    this.muteBtn.classList.toggle('is-muted', muted);
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }

  setRunning(active: boolean): void {
    this.setPressed(this.sprintBtn, active);
  }

  setAscendActive(active: boolean): void {
    this.setPressed(this.ascendBtn, active);
  }

  setDescendActive(active: boolean): void {
    this.setPressed(this.descendBtn, active);
  }

  setVerticalState(ascendActive: boolean, descendActive: boolean): void {
    this.setAscendActive(ascendActive);
    this.setDescendActive(descendActive);
  }

  private setPressed(button: HTMLButtonElement, active: boolean): void {
    const pressed = active ? 'true' : 'false';
    if (button.getAttribute('aria-pressed') === pressed) return;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', pressed);
  }
}
