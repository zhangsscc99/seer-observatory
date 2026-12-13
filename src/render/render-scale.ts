export type FrameTarget = 60 | 90 | 120;

const WINDOW_FRAMES = 60;
export const EFFECT_SCALES = [0.75, 0.8, 0.85, 0.9, 0.95, 1] as const;

export class RenderScaleGovernor {
  private readonly samples = new Float32Array(WINDOW_FRAMES);
  private readonly sorted = new Float32Array(WINDOW_FRAMES);
  private level = EFFECT_SCALES.length - 1;
  private nextSample = 0;
  private sampleCount = 0;
  private frame = 0;
  private lastSwitch = 0;
  private fastSince = 0;
  private p95 = 0;
  private switches = 0;
  private targetFps: FrameTarget = 60;

  setTarget(fps: FrameTarget): void {
    if (this.targetFps === fps) return;
    this.targetFps = fps;
    this.resetSamples();
  }

  get scale(): number {
    return EFFECT_SCALES[this.level];
  }

  getStatus() {
    return { p95Ms: this.p95, samples: this.sampleCount, switches: this.switches };
  }

  resetSamples(): void {
    this.sampleCount = 0;
    this.nextSample = 0;
    this.fastSince = 0;
    this.p95 = 0;
  }

  reset(): void {
    this.level = EFFECT_SCALES.length - 1;
    this.frame = 0;
    this.lastSwitch = 0;
    this.switches = 0;
    this.resetSamples();
  }

  record(frameMs: number): boolean {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return false;
    this.frame++;
    this.samples[this.nextSample] = frameMs;
    this.nextSample = (this.nextSample + 1) % WINDOW_FRAMES;
    this.sampleCount = Math.min(this.sampleCount + 1, WINDOW_FRAMES);
    if (this.sampleCount < WINDOW_FRAMES || this.frame % 10 !== 0) return false;

    this.sorted.set(this.samples);
    this.sorted.sort();
    this.p95 = this.sorted[Math.ceil(WINDOW_FRAMES * 0.95) - 1];
    const budget = 1000 / this.targetFps;
    if (this.p95 <= budget * 1.08) {
      this.fastSince ||= this.frame;
    } else {
      this.fastSince = 0;
    }

    // A 60-frame dwell also limits switching across pause/resume and viewport changes.
    if (this.frame - this.lastSwitch < WINDOW_FRAMES) return false;
    // A limited number of spikes should not trigger a resize on a fixed-rate display.
    const lower = this.p95 > budget * 1.32 && this.level > 0;
    const raise = this.fastSince > 0 && this.frame - this.fastSince >= 120 && this.level < EFFECT_SCALES.length - 1;
    if (!lower && !raise) return false;

    this.level += lower ? -1 : 1;
    this.lastSwitch = this.frame;
    this.fastSince = 0;
    this.switches++;
    return true;
  }
}
