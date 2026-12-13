// Unified input for Ocean Star: keyboard + mouse drag + touch (floating left
// joystick styled by Ocean Star UI, right half drag-to-look, touch sprint / ascend / descend).
// Produces plain numbers; knows nothing about Three.js.

export interface SurfaceTarget {
  kind: 'wild-pet' | 'pickup';
  index: number;
}

interface SurfaceTargets {
  pick(event: PointerEvent): SurfaceTarget | undefined;
  highlight(target: SurfaceTarget | undefined, pressed: boolean): void;
  activate(target: SurfaceTarget): void;
}

export class Controls {
  /** -1..1 */
  moveX = 0;
  moveY = 0;
  /** true when Shift is held or touch sprint ("冲刺") button is held */
  run = false;
  /** set by touch sprint button in src/ui/ocean-star/TouchPad.ts */
  runBtn = false;
  /** true while Space or touch ascend ("上浮") button is held */
  ascend = false;
  /** set by touch ascend button in src/ui/ocean-star/TouchPad.ts */
  ascendBtn = false;
  /** true while Ctrl / Q or touch descend ("下沉") button is held */
  descend = false;
  /** set by touch descend button in src/ui/ocean-star/TouchPad.ts */
  descendBtn = false;
  onReset: () => void = () => {};
  onAnyGesture: () => void = () => {};

  private keys = new Set<string>();
  private lookDX = 0;
  private lookDY = 0;
  private stickId = -1;
  private stickX = 0;
  private stickY = 0;
  private stickOX = 0;
  private stickOY = 0;
  private lookId = -1;
  private lastX = 0;
  private lastY = 0;
  private readonly surface: HTMLElement;
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private inputSuspended = false;
  surfaceTargets?: SurfaceTargets;
  private targetPress?: { target: SurfaceTarget; pointerId: number; x: number; y: number };
  private highlighted?: SurfaceTarget;
  private targetPressed = false;
  private static readonly STICK_R = 56;

  constructor(surface: HTMLElement) {
    this.surface = surface;
    this.base = document.createElement('div');
    this.base.className = 'os-stick os-glass';
    this.knob = document.createElement('div');
    this.knob.className = 'os-stick-knob os-glass';
    this.base.appendChild(this.knob);
    document.body.appendChild(this.base);

    window.addEventListener('keydown', (e) => {
      if (this.inputSuspended || e.repeat || e.defaultPrevented) return;
      if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
      this.keys.add(e.code);
      this.onAnyGesture();
      if (e.code === 'KeyR') this.onReset();
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.clearInput());

    surface.addEventListener('pointerdown', (e) => {
      if (this.inputSuspended) return;
      this.onAnyGesture();
      surface.setPointerCapture(e.pointerId);
      if (e.button === 0 && !this.targetPress && this.stickId < 0 && this.lookId < 0) {
        const target = this.surfaceTargets?.pick(e);
        if (target) {
          this.targetPress = { target, pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        }
        this.highlight(target, target !== undefined);
      }
      const leftHalf = e.clientX < window.innerWidth * 0.5;
      if (e.pointerType !== 'mouse' && leftHalf && this.stickId < 0) {
        this.stickId = e.pointerId;
        this.stickOX = e.clientX;
        this.stickOY = e.clientY;
        this.stickX = this.stickY = 0;
        this.base.style.display = this.targetPress?.pointerId === e.pointerId ? 'none' : 'block';
        this.base.style.left = `${e.clientX}px`;
        this.base.style.top = `${e.clientY}px`;
        this.knob.style.transform = 'translate(-50%, -50%)';
      } else if (this.lookId < 0) {
        this.lookId = e.pointerId;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
      e.preventDefault();
    });
    surface.addEventListener('pointermove', (e) => {
      if (this.inputSuspended) return;
      const press = this.targetPress;
      if (press?.pointerId === e.pointerId) {
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= (e.pointerType === 'mouse' ? 6 : 10)) return;
        this.targetPress = undefined;
        this.highlight(undefined, false);
        if (e.pointerId === this.stickId) this.base.style.display = 'block';
      }
      if (e.pointerId === this.stickId) {
        let dx = e.clientX - this.stickOX;
        let dy = e.clientY - this.stickOY;
        const len = Math.hypot(dx, dy);
        const R = Controls.STICK_R;
        if (len > R) {
          dx *= R / len;
          dy *= R / len;
        }
        this.stickX = dx / R;
        this.stickY = -dy / R;
        this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      } else if (e.pointerId === this.lookId) {
        this.lookDX += e.clientX - this.lastX;
        this.lookDY += e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else if (e.pointerType === 'mouse' && !this.targetPress) {
        this.highlight(this.surfaceTargets?.pick(e), false);
      }
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.stickId) {
        this.stickId = -1;
        this.stickX = this.stickY = 0;
        this.base.style.display = 'none';
      }
      if (e.pointerId === this.lookId) this.lookId = -1;
      if (this.targetPress?.pointerId === e.pointerId) {
        const { target, x, y } = this.targetPress;
        const tapped = e.type === 'pointerup' && Math.hypot(e.clientX - x, e.clientY - y) <= (e.pointerType === 'mouse' ? 6 : 10);
        this.targetPress = undefined;
        this.highlight(undefined, false);
        if (tapped) this.surfaceTargets?.activate(target);
      }
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    surface.addEventListener('lostpointercapture', end);
    surface.addEventListener('pointerleave', () => {
      if (!this.targetPress) this.highlight(undefined, false);
    });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get suspended(): boolean {
    return this.inputSuspended;
  }

  setSuspended(suspended: boolean): void {
    if (suspended === this.inputSuspended) return;
    this.inputSuspended = suspended;
    this.clearInput();
  }

  private clearInput(): void {
    this.keys.clear();
    this.moveX = this.moveY = this.lookDX = this.lookDY = 0;
    this.run = this.ascend = this.descend = false;
    this.runBtn = this.ascendBtn = this.descendBtn = false;
    this.targetPress = undefined;
    this.highlight(undefined, false);
    for (const id of [this.stickId, this.lookId]) {
      if (id >= 0 && this.surface.hasPointerCapture(id)) this.surface.releasePointerCapture(id);
    }
    this.stickId = this.lookId = -1;
    this.stickX = this.stickY = 0;
    this.base.style.display = 'none';
  }

  private highlight(target: SurfaceTarget | undefined, pressed: boolean): void {
    if (target?.kind === this.highlighted?.kind && target?.index === this.highlighted?.index &&
        pressed === this.targetPressed) return;
    this.highlighted = target;
    this.targetPressed = pressed;
    this.surface.style.cursor = target ? 'pointer' : '';
    this.surfaceTargets?.highlight(target, pressed);
  }

  private key(primary: string, secondary?: string, tertiary?: string): boolean {
    return this.keys.has(primary) || (secondary !== undefined && this.keys.has(secondary)) ||
      (tertiary !== undefined && this.keys.has(tertiary));
  }

  /** Call once per frame before reading movement state. */
  poll(): void {
    if (this.inputSuspended) return;
    let x = (this.key('KeyD', 'ArrowRight') ? 1 : 0) - (this.key('KeyA', 'ArrowLeft') ? 1 : 0);
    let y = (this.key('KeyW', 'ArrowUp') ? 1 : 0) - (this.key('KeyS', 'ArrowDown') ? 1 : 0);
    const stickLen = Math.hypot(this.stickX, this.stickY);
    if (stickLen > 0.12) {
      x = this.stickX;
      y = this.stickY;
    }
    this.moveX = x;
    this.moveY = y;
    this.run = this.key('ShiftLeft', 'ShiftRight') || this.runBtn;
    this.ascend = this.key('Space') || this.ascendBtn;
    this.descend = this.key('ControlLeft', 'ControlRight', 'KeyQ') || this.descendBtn;
  }

  /** Accumulated look drag in CSS px since the last call. */
  consumeLook(out = { dx: 0, dy: 0 }): { dx: number; dy: number } {
    out.dx = this.lookDX;
    out.dy = this.lookDY;
    this.lookDX = this.lookDY = 0;
    return out;
  }
}
