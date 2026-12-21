export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;

export interface LoopMetrics {
  fps: number;
  frameTimeMs: number;
  simTimeMs: number;
  renderTimeMs: number;
  ticksLastFrame: number;
  totalTicks: number;
  droppedTimeSec: number;
}

export interface GameLoopCallbacks {
  onFixedTick: (fixedDt: number) => void;
  onRender: (renderAlpha: number, rawDeltaSec: number) => void;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Fixed 60 Hz simulation accumulator with spiral-of-death clamping, selective hitstop,
 * timeScale slow-mo, pause support, and render interpolation alpha.
 *
 * Works identically in browser (`start()` via rAF) and headless tests (`stepFrame(dt)`).
 */
export class GameLoop {
  public timeScale = 1.0;
  public hitstopSec = 0;
  public paused = false;

  private readonly callbacks: GameLoopCallbacks;
  private accumulator = 0;
  private _renderAlpha = 0;
  private rafId: number | null = null;
  private lastTimestampMs = 0;
  private running = false;

  private fpsAccumSec = 0;
  private fpsFrames = 0;
  private readonly metrics: LoopMetrics = {
    fps: 60,
    frameTimeMs: 16.67,
    simTimeMs: 0,
    renderTimeMs: 0,
    ticksLastFrame: 0,
    totalTicks: 0,
    droppedTimeSec: 0,
  };

  constructor(callbacks: GameLoopCallbacks) {
    this.callbacks = callbacks;
  }

  get renderAlpha(): number {
    return this._renderAlpha;
  }

  get isRunning(): boolean {
    return this.running;
  }

  getMetrics(): Readonly<LoopMetrics> {
    return this.metrics;
  }

  /** Triggers a brief real-time hitstop freeze (uses max of current and requested duration). */
  triggerHitstop(durationSec: number): void {
    if (durationSec > this.hitstopSec) {
      this.hitstopSec = durationSec;
    }
  }

  resetAccumulator(): void {
    this.accumulator = 0;
    this._renderAlpha = 0;
  }

  start(): void {
    if (this.running) return;
    if (typeof globalThis.requestAnimationFrame !== 'function') {
      throw new Error('GameLoop.start() requires requestAnimationFrame; use stepFrame() in headless Node.');
    }
    this.running = true;
    this.lastTimestampMs = nowMs();
    const tickRaf = (timestampMs: number): void => {
      if (!this.running) return;
      const rawDeltaSec = Math.max(0, (timestampMs - this.lastTimestampMs) / 1000);
      this.lastTimestampMs = timestampMs;
      this.stepFrame(rawDeltaSec);
      this.rafId = globalThis.requestAnimationFrame(tickRaf);
    };
    this.rafId = globalThis.requestAnimationFrame(tickRaf);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /**
   * Advances one display frame deterministically. Safe to invoke directly in Vitest.
   */
  stepFrame(rawDeltaSec: number): void {
    const frameStartMs = nowMs();
    let clampedDt = rawDeltaSec;
    if (clampedDt < 0) clampedDt = 0;
    if (clampedDt > MAX_FRAME_DT) {
      this.metrics.droppedTimeSec += clampedDt - MAX_FRAME_DT;
      clampedDt = MAX_FRAME_DT;
    }

    let ticks = 0;
    const simStartMs = nowMs();

    if (!this.paused) {
      if (this.hitstopSec > 0) {
        this.hitstopSec = Math.max(0, this.hitstopSec - clampedDt);
      } else {
        const scaledDt = clampedDt * Math.max(0, this.timeScale);
        this.accumulator += scaledDt;
        const maxTicksPerFrame = 4;
        while (this.accumulator >= FIXED_DT && ticks < maxTicksPerFrame) {
          this.callbacks.onFixedTick(FIXED_DT);
          this.accumulator -= FIXED_DT;
          ticks++;
          this.metrics.totalTicks++;
        }
        if (this.accumulator >= FIXED_DT * maxTicksPerFrame) {
          this.accumulator = 0;
        }
      }
      this._renderAlpha = Math.max(0, Math.min(1, this.accumulator / FIXED_DT));
    }

    const simEndMs = nowMs();
    this.callbacks.onRender(this._renderAlpha, clampedDt);
    const renderEndMs = nowMs();

    this.metrics.ticksLastFrame = ticks;
    this.metrics.simTimeMs = simEndMs - simStartMs;
    this.metrics.renderTimeMs = renderEndMs - simEndMs;
    this.metrics.frameTimeMs = clampedDt > 0 ? clampedDt * 1000 : renderEndMs - frameStartMs;

    this.fpsAccumSec += rawDeltaSec > 0 ? rawDeltaSec : FIXED_DT;
    this.fpsFrames++;
    if (this.fpsAccumSec >= 0.25) {
      this.metrics.fps = Math.round(this.fpsFrames / this.fpsAccumSec);
      this.fpsAccumSec = 0;
      this.fpsFrames = 0;
    }
  }
}
