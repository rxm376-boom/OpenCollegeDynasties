export type GraphicsQuality = 'auto' | 'performance' | 'balanced' | 'high';

export type GraphicsPreferences = {
  quality: GraphicsQuality;
  frameLimit: 30 | 60;
};

export const DEFAULT_GRAPHICS: GraphicsPreferences = { quality: 'auto', frameLimit: 60 };

const levels = [
  { renderScale: 100, samples: 4 },
  { renderScale: 85, samples: 4 },
  { renderScale: 70, samples: 4 },
  { renderScale: 70, samples: 2 },
  { renderScale: 70, samples: 0 },
];

const fixedLevel = { high: 0, balanced: 1, performance: levels.length - 1 };
const FRAME_TOLERANCE_MS = 1;
const SAMPLE_MS = 1000;
const RECOVERY_MS = 20000;

export function readGraphics(value: Partial<GraphicsPreferences> | null): GraphicsPreferences {
  const quality = value?.quality;
  return {
    quality:
      quality === 'high' || quality === 'balanced' || quality === 'performance' ? quality : 'auto',
    frameLimit: value?.frameLimit === 30 ? 30 : 60,
  };
}

/** Schedules pictures independently of the loop that advances gameplay and polls input. */
export class GraphicsController {
  private preferences = DEFAULT_GRAPHICS;
  private nextFrame = 0;
  private now = 0;
  private adaptive = false;
  private level = 0;
  private since: number | null = null;
  private frames = 0;
  private slowWindows = 0;
  private stableWindows = 0;
  private raiseAfter = 0;

  configure(preferences: GraphicsPreferences) {
    if (
      preferences.quality === this.preferences.quality &&
      preferences.frameLimit === this.preferences.frameLimit
    )
      return;
    this.level = preferences.quality === 'auto' ? 0 : fixedLevel[preferences.quality];
    this.nextFrame = 0;
    this.raiseAfter = 0;
    this.resetSample();
    this.preferences = preferences;
  }

  beginFrame(now: number, adaptive: boolean) {
    this.now = now;
    this.adaptive = adaptive && this.preferences.quality === 'auto';
    if (!this.adaptive) this.resetSample();
  }

  /** Returns the quality for this draw, or undefined when the frame limiter skips it. */
  draw() {
    const interval = 1000 / this.preferences.frameLimit;
    if (this.now + FRAME_TOLERANCE_MS < this.nextFrame) return;
    if (!this.nextFrame) this.nextFrame = this.now;
    const late = Math.max(0, this.now - this.nextFrame);
    this.nextFrame += (Math.floor(late / interval) + 1) * interval;
    if (this.adaptive) this.sample(interval);
    return levels[this.level];
  }

  private resetSample() {
    this.since = null;
    this.frames = this.slowWindows = this.stableWindows = 0;
  }

  private sample(interval: number) {
    if (this.since === null) {
      this.since = this.now;
      return;
    }
    this.frames++;
    const elapsed = this.now - this.since;
    if (elapsed < SAMPLE_MS) return;
    const average = elapsed / this.frames;
    this.since = this.now;
    this.frames = 0;
    this.slowWindows = average > interval * 1.12 ? this.slowWindows + 1 : 0;
    this.stableWindows = average <= interval * 1.035 ? this.stableWindows + 1 : 0;

    if (this.slowWindows >= 2 && this.level < levels.length - 1) {
      this.level++;
      this.raiseAfter = this.now + RECOVERY_MS;
      this.resetSample();
    } else if (this.level > 0 && this.stableWindows >= 8 && this.now >= this.raiseAfter) {
      // The selected frame limit hides remaining headroom. Try one step and measure again.
      this.level--;
      this.resetSample();
    }
  }
}
