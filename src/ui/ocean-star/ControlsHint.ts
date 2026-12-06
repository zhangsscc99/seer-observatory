// Lightweight bottom-left glassmorphism controls hint tailored to desktop vs touch input.

export class ControlsHint {
  readonly el: HTMLDivElement;

  constructor(isTouch: boolean) {
    this.el = document.createElement('div');
    this.el.className = 'os-hint os-glass';
    this.el.id = 'osControlsHint';
    if (isTouch) {
      this.el.textContent = '左半屏摇杆移动 · 右半屏滑动转视角';
    } else {
      this.el.innerHTML =
        '<kbd>WASD</kbd> 移动 · <kbd>Shift</kbd> 奔跑 · 拖拽转视角 · <kbd>R</kbd> 回起点';
    }
  }
}
