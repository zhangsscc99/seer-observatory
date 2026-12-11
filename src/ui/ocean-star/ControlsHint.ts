import { iconOrbit, iconStick } from './icons.ts';

export class ControlsHint {
  readonly el: HTMLDivElement;

  constructor(isTouch: boolean) {
    this.el = document.createElement('div');
    this.el.className = 'os-hint os-glass';
    this.el.id = 'osControlsHint';
    if (isTouch) {
      this.el.classList.add('os-hint--touch');
      const move = document.createElement('span');
      move.className = 'os-hint-gesture';
      const moveLabel = document.createElement('span');
      moveLabel.textContent = '左侧拖动移动';
      move.append(iconStick(), moveLabel);
      const orbit = document.createElement('span');
      orbit.className = 'os-hint-gesture';
      const orbitLabel = document.createElement('span');
      orbitLabel.textContent = '右侧拖动环顾';
      orbit.append(iconOrbit(), orbitLabel);
      this.el.append(move, orbit);
    } else {
      this.el.innerHTML =
        '<kbd>WASD</kbd> 移动 · <kbd>Shift</kbd> 冲刺 · <kbd>Space</kbd> 上浮 · <kbd>Ctrl</kbd> 下沉 · <kbd>R</kbd> 回起点';
    }
  }
}
