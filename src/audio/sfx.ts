// Procedural WebAudio for Ocean Star — zero audio files.
// Gentle UI chimes and persisted mute toggle (hero walking/running footsteps intentionally silent).

export type SfxName = 'prompt' | 'confirm';

const MUTE_KEY = 'oceanstar.muted';

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export class Sfx {
  muted = readMuted();
  unlocked = false;
  /** per-event play counts (for e2e) */
  readonly counts: Record<string, number> = {};
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.75;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.unlocked = true;
  }

  setMuted(v: boolean): void {
    this.muted = v;
    try {
      localStorage.setItem(MUTE_KEY, v ? '1' : '0');
    } catch {
      /* private mode */
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v ? 0 : 0.75, this.ctx.currentTime, 0.03);
    }
  }

  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    delay = 0,
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  play(name: SfxName): void {
    this.counts[name] = (this.counts[name] ?? 0) + 1;
    if (!this.ctx || !this.master || this.muted) return;
    switch (name) {
      case 'prompt':
        this.tone('sine', 784, 784, 0.11, 0.14);
        this.tone('sine', 1175, 1175, 0.16, 0.12, 0.08);
        break;
      case 'confirm':
        this.tone('triangle', 587, 587, 0.08, 0.16);
        this.tone('triangle', 880, 880, 0.14, 0.15, 0.06);
        break;
    }
  }
}
