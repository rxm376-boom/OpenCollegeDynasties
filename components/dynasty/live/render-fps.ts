import type { WebGLRenderer } from 'three';

type Stage = 'pose' | 'scene' | 'submit';
type FrameRate = {
  fps: number;
  ms: number;
  peak: number;
  main: number;
  pose: number;
  scene: number;
  submit: number;
  other: number;
  gpu: number | null;
  gpuAvailable: boolean;
  simulation: number | null;
  calls: number;
  triangles: number;
  width: number;
  height: number;
};

type TimerExtension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };
type GpuTimer = {
  gl: WebGL2RenderingContext;
  extension: TimerExtension | null;
  pending?: WebGLQuery;
  queriedAt: number;
};

const totals = () => ({
  frames: 0,
  peak: 0,
  main: 0,
  pose: 0,
  scene: 0,
  submit: 0,
  calls: 0,
  triangles: 0,
  gpu: 0,
  gpuSamples: 0,
  ticks: 0,
  simulating: false,
});

/** Measures completed render loops and the simulation ticks delivered to the presentation. */
export class RenderFps {
  private active = false;
  private since: number | null = null;
  private previous: number | null = null;
  private sum = totals();
  private frame = {
    drew: false,
    pose: 0,
    scene: 0,
    submit: 0,
    calls: 0,
    triangles: 0,
    width: 0,
    height: 0,
  };
  private timer?: GpuTimer;
  private reading: FrameRate | null = null;
  private listeners = new Set<() => void>();

  snapshot = () => this.reading;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    this.reset();
  }

  /** Start a new sample window after changing which work the renderer does. */
  reset() {
    this.since = null;
    this.previous = null;
    this.sum = totals();
    this.reading = null;
    this.disposeGpu();
    this.publish();
  }

  time() {
    return this.active ? performance.now() : undefined;
  }

  part(stage: Stage, start: number | undefined) {
    if (start === undefined) return;
    const now = performance.now();
    this.frame[stage] += now - start;
    return now;
  }

  simulation(advanced: number, running: boolean) {
    if (!this.active || (!running && !advanced)) return;
    this.sum.simulating = true;
    this.sum.ticks += advanced;
  }

  capture(now: number, step: (now: number) => void) {
    if (!this.active) return step(now);
    const f = this.frame;
    f.drew = false;
    f.pose = f.scene = f.submit = 0;
    const start = performance.now();
    try {
      step(now);
    } finally {
      if (f.drew) this.finish(start);
    }
  }

  draw(renderer: WebGLRenderer, render: () => void) {
    if (!this.active) return render();
    const start = performance.now();
    const gl = renderer.getContext();
    const timer = this.gpuTimer(gl);
    const query = timer && this.beginGpu(timer, start);
    const info = renderer.info;
    const auto = info.autoReset;
    // A composer can submit several passes to one frame. Count their draws together.
    info.autoReset = false;
    info.reset();
    try {
      render();
      const f = this.frame;
      f.drew = true;
      f.calls = info.render.calls;
      f.triangles = info.render.triangles;
      f.width = gl.drawingBufferWidth;
      f.height = gl.drawingBufferHeight;
    } finally {
      if (query && timer?.extension && !timer.gl.isContextLost()) {
        timer.gl.endQuery(timer.extension.TIME_ELAPSED_EXT);
        timer.pending = query;
      }
      info.autoReset = auto;
      this.part('submit', start);
    }
  }

  disposeGpu() {
    const timer = this.timer;
    if (timer?.pending && !timer.gl.isContextLost()) timer.gl.deleteQuery(timer.pending);
    this.timer = undefined;
  }

  private gpuTimer(gl: WebGLRenderingContext | WebGL2RenderingContext): GpuTimer | undefined {
    if (gl.isContextLost() || !('createQuery' in gl)) {
      this.disposeGpu();
      return;
    }
    if (this.timer?.gl === gl) return this.timer;
    this.disposeGpu();
    return (this.timer = {
      gl,
      extension: gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      queriedAt: -Infinity,
    });
  }

  private beginGpu(timer: GpuTimer, now: number) {
    const { gl, extension, pending } = timer;
    if (!extension || gl.isContextLost()) return;
    if (!pending && now - timer.queriedAt < 120) return;
    const disjoint = gl.getParameter(extension.GPU_DISJOINT_EXT);
    if (pending && (disjoint || gl.getQueryParameter(pending, gl.QUERY_RESULT_AVAILABLE))) {
      if (!disjoint) {
        this.sum.gpu += Number(gl.getQueryParameter(pending, gl.QUERY_RESULT)) / 1e6;
        this.sum.gpuSamples++;
      }
      gl.deleteQuery(pending);
      timer.pending = undefined;
    }
    if (disjoint || timer.pending || now - timer.queriedAt < 120) return;
    const query = gl.createQuery();
    if (!query) return;
    timer.queriedAt = now;
    gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
    return query;
  }

  private finish(start: number) {
    const now = performance.now();
    const frameTime = this.previous === null ? 0 : now - this.previous;
    this.previous = now;
    if (this.since === null) {
      this.since = now;
      this.sum = totals();
      return;
    }
    const f = this.frame;
    const s = this.sum;
    s.frames++;
    s.peak = Math.max(s.peak, frameTime);
    s.main += now - start;
    s.pose += f.pose;
    s.scene += f.scene;
    s.submit += f.submit;
    s.calls += f.calls;
    s.triangles += f.triangles;
    const elapsed = now - this.since;
    if (elapsed < 750) return;
    this.reading = {
      fps: (1000 * s.frames) / elapsed,
      ms: elapsed / s.frames,
      peak: s.peak,
      main: s.main / s.frames,
      pose: s.pose / s.frames,
      scene: s.scene / s.frames,
      submit: s.submit / s.frames,
      other: Math.max(0, s.main - s.pose - s.scene - s.submit) / s.frames,
      simulation: s.simulating ? (1000 * s.ticks) / elapsed : null,
      gpu: s.gpuSamples ? s.gpu / s.gpuSamples : null,
      gpuAvailable: !!this.timer?.extension,
      calls: Math.round(s.calls / s.frames),
      triangles: Math.round(s.triangles / s.frames),
      width: f.width,
      height: f.height,
    };
    this.since = now;
    this.sum = totals();
    this.publish();
  }

  private publish() {
    for (const listener of this.listeners) listener();
  }
}
