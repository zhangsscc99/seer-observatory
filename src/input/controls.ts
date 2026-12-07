// Unified input for Ocean Star: keyboard + mouse drag + touch (floating left
// joystick styled by Ocean Star UI, right half drag-to-look, touch sprint btn).
// Produces plain numbers; knows nothing about Three.js.

export class Controls {
  /** -1..1 */
  moveX = 0;
  moveY = 0;
  /** true when Shift is held or touch sprint button is held */
  run = false;
  /** set by touch sprint button in src/ui/ocean-star/TouchPad.ts */
  runBtn = false;
  /** true while Space or touch jump button is currently depressed */
  jumpHeld = false;
  onReset: () => void = () => {};
  onAnyGesture: () => void = () => {};

  private keys = new Set<string>();
  private jumpQueued = false;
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
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private static readonly STICK_R = 56;

  constructor(surface: HTMLElement) {
    this.base = document.createElement('div');
    this.base.className = 'os-stick';
    this.knob = document.createElement('div');
    this.knob.className = 'os-stick-knob';
    this.base.appendChild(this.knob);
    document.body.appendChild(this.base);

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.onAnyGesture();
      if (e.code === 'KeyR') this.onReset();
      if (e.code === 'Space') {
        this.jumpQueued = true;
        this.jumpHeld = true;
      }
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.jumpHeld = false;
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.runBtn = false;
      this.jumpHeld = false;
      this.jumpQueued = false;
    });

    surface.addEventListener('pointerdown', (e) => {
      this.onAnyGesture();
      surface.setPointerCapture(e.pointerId);
      const leftHalf = e.clientX < window.innerWidth * 0.5;
      if (e.pointerType !== 'mouse' && leftHalf && this.stickId < 0) {
        this.stickId = e.pointerId;
        this.stickOX = e.clientX;
        this.stickOY = e.clientY;
        this.stickX = this.stickY = 0;
        this.base.style.display = 'block';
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
      }
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.stickId) {
        this.stickId = -1;
        this.stickX = this.stickY = 0;
        this.base.style.display = 'none';
      }
      if (e.pointerId === this.lookId) this.lookId = -1;
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private key(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }

  /** Call once per frame before reading movement state. */
  poll(): void {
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
  }

  /** Trigger a rising-edge jump (called by touch jump button). */
  triggerJump(): void {
    this.onAnyGesture();
    this.jumpQueued = true;
    this.jumpHeld = true;
  }

  /** Release touch jump button hold state. */
  releaseJump(): void {
    this.jumpHeld = this.key('Space');
  }

  /** Consume pending rising-edge jump request once per press. */
  consumeJump(): boolean {
    const out = this.jumpQueued;
    this.jumpQueued = false;
    return out;
  }

  /** Accumulated look drag in CSS px since the last call. */
  consumeLook(): { dx: number; dy: number } {
    const out = { dx: this.lookDX, dy: this.lookDY };
    this.lookDX = this.lookDY = 0;
    return out;
  }
}
