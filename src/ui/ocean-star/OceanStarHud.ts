// Standalone HUD root for Ocean Star · Coral Shoal.
// Zero imports from legacy HUD modules; styled exclusively by ./styles.css.
import './styles.css';
import type { ZoneId } from '../../game/ocean-star.ts';
import { ControlsHint } from './ControlsHint.ts';
import { TouchPad, type TouchPadHandlers } from './TouchPad.ts';
import { ZoneBanner } from './ZoneBanner.ts';

export interface OceanStarHudOptions extends TouchPadHandlers {
  mount: HTMLElement;
  muted: boolean;
  isTouch?: boolean;
}

export class OceanStarHud {
  readonly banner: ZoneBanner;
  readonly hint: ControlsHint;
  readonly touchPad: TouchPad;
  private readonly mount: HTMLElement;

  constructor(opts: OceanStarHudOptions) {
    this.mount = opts.mount;
    const isTouch =
      opts.isTouch ??
      (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches);

    this.banner = new ZoneBanner();
    this.touchPad = new TouchPad(
      {
        onToggleMute: opts.onToggleMute,
        onReset: opts.onReset,
        onSprintHold: opts.onSprintHold,
      },
      opts.muted,
    );
    this.hint = new ControlsHint(Boolean(isTouch));

    this.mount.replaceChildren(
      this.banner.el,
      this.touchPad.topCluster,
      this.touchPad.sprintBtn,
      this.hint.el,
    );
  }

  setZone(zone: ZoneId): void {
    this.banner.setZone(zone);
  }

  setMuted(muted: boolean): void {
    this.touchPad.setMuted(muted);
  }

  setRunning(active: boolean): void {
    this.touchPad.setRunning(active);
  }

  destroy(): void {
    this.mount.replaceChildren();
  }
}
