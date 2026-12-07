// Procedural WebAudio for Ocean Star — zero audio files.
// Footstep taps on coral sand, gentle UI chimes, and persisted mute toggle.

export type SfxName = 'footstep' | 'prompt' | 'confirm' | 'jump' | 'land';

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
  private noise: AudioBuffer | null = null;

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

    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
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

  private burst(
    type: BiquadFilterType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    q = 1,
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loopStart = Math.random() * 0.5;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t, Math.random() * 0.5, dur + 0.05);
  }

  play(name: SfxName): void {
    this.counts[name] = (this.counts[name] ?? 0) + 1;
    if (!this.ctx || !this.master || this.muted) return;
    switch (name) {
      case 'footstep':
        this.burst('bandpass', 780 + Math.random() * 260, 280, 0.075, 0.2, 1.8);
        this.tone('sine', 175, 110, 0.055, 0.09);
        break;
      case 'prompt':
        this.tone('sine', 784, 784, 0.11, 0.14);
        this.tone('sine', 1175, 1175, 0.16, 0.12, 0.08);
        break;
      case 'confirm':
        this.tone('triangle', 587, 587, 0.08, 0.16);
        this.tone('triangle', 880, 880, 0.14, 0.15, 0.06);
        break;
      case 'jump':
        this.tone('sine', 240, 520, 0.14, 0.16);
        this.burst('bandpass', 920, 1480, 0.09, 0.14, 2.2);
        break;
      case 'land':
        this.burst('bandpass', 460, 180, 0.10, 0.24, 1.4);
        this.tone('sine', 145, 78, 0.09, 0.15);
        break;
    }
  }
}
