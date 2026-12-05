// The live engine off the page (docs/LIVE_GAME.md, the live worker). A live game's engine runs in
// a Web Worker of its own, so a tick's work (up to 10 ms) never lands on the page's frame: the
// page reads the devices, draws and runs the game's flow, and the worker plays the stretches.
//
// - **Live play.** The page starts a stretch, then every frame asks for the ticks its own pace
//   (run.ts pace) says are due, one list of inputs a tick, sampled from the newest frame it has.
//   The worker plays each the moment it arrives and sends back every tick's frame, events and the
//   inputs it played; the page draws between the last two frames it has. A press is never lost:
//   each tick gets exactly the input the page sampled for it. When the worker falls behind by
//   MAX_CATCH_UP ticks the page stops asking until it catches up, so the game slows rather than
//   lags. A stretch over, the worker sends what the page keeps of it (`End`).
// - **Whole stretches.** A sim, a game played again on resume, a replay: the page sends a job (a
//   setup and each tick's inputs) and the worker plays it to its end at full speed.
// - **Warm-up.** Work the sport does ahead (football's practice snaps and the staffs' tables), a
//   slice at a time while no stretch is live.
//
// The worker never decides anything the page's game doesn't: it is the same engine on the same
// setups and inputs, so every frame, result and record is what playing on the page would give.
import { MAX_CATCH_UP, type Input } from './core';

/** A stretch to play to its end: from its setup, each tick with its inputs (`ticks[n]` for the
 *  n-th tick, none once the list runs out). `record`: the inputs come from a game's record, so a
 *  stretch that never ends is a record that could not have been played. */
export type Job<Setup = unknown> = { setup: Setup; ticks: Input[][]; record?: boolean };

/** One tick played: the frame, its events and the inputs it played. */
export type Tick<F, Ev> = { frame: F; events: Ev[]; inputs: Input[] };

/** A stretch on the worker. */
export interface HostStretch<F, Ev, End> {
  readonly now: F;
  readonly done: boolean;
  /** One tick with these inputs, stamped for the tick they play. Its events. */
  step(inputs: Input[]): Ev[];
  /** Plays a job out to its end. */
  playOut(job: Job): void;
  /** What the page keeps of the stretch once it is over, or null when it isn't. */
  end(): End | null;
}

/** A sport as the live worker plays it. */
export interface HostSport<F, Ev, End, Warm> {
  begin(setup: unknown): HostStretch<F, Ev, End>;
  /** Work done ahead, a step at a time: it yields `'ready'` once the part the page waits on is
   *  done, and anything else between steps. */
  warm?(job: Warm): Iterator<unknown>;
}

export type ToHost =
  | { op: 'start'; id: number; setup: unknown }
  | { op: 'step'; id: number; inputs: Input[][] }
  | { op: 'stop'; id: number }
  | { op: 'run'; id: number; job: Job }
  | { op: 'warm'; id: number; job: unknown };

export type FromHost =
  | { op: 'start'; id: number; frame: unknown }
  | { op: 'ticks'; id: number; ticks: Tick<unknown, unknown>[]; end: unknown }
  | { op: 'ran'; id: number; end: unknown; frame: unknown }
  | { op: 'warmed'; id: number }
  | { op: 'error'; id: number; message: string };

/** Longest a slice of warm-up runs before the worker reads its messages again, ms. The newest
 *  warm-up goes first. */
const SLICE_MS = 4;

/** The worker's side: one live stretch at a time, whole stretches on request, warm-up between. */
export class LiveHost<F, Ev, End, Warm> {
  private live: { id: number; s: HostStretch<F, Ev, End> } | null = null;
  private warming: { id: number; it: Iterator<unknown>; told: boolean }[] = [];
  private scheduled = false;

  constructor(
    private readonly sport: HostSport<F, Ev, End, Warm>,
    private readonly post: (m: FromHost) => void,
    private readonly later: (fn: () => void) => void = (fn) => void setTimeout(fn, 0),
    private readonly clock: () => number = () => performance.now(),
  ) {}

  handle(m: ToHost) {
    try {
      switch (m.op) {
        case 'start': {
          const s = this.sport.begin(m.setup);
          this.live = { id: m.id, s };
          return this.post({ op: 'start', id: m.id, frame: s.now });
        }
        case 'step':
          return this.step(m.id, m.inputs);
        case 'stop':
          if (this.live?.id === m.id) this.live = null;
          return this.schedule();
        case 'run':
          return this.run(m.id, m.job);
        case 'warm': {
          const it = this.sport.warm?.(m.job as Warm);
          if (!it) return this.post({ op: 'warmed', id: m.id });
          this.warming.push({ id: m.id, it, told: false });
          return this.schedule();
        }
      }
    } catch (e) {
      if (m.op === 'start' || m.op === 'step') this.live = null;
      this.post({ op: 'error', id: m.id, message: e instanceof Error ? e.message : String(e) });
    }
  }

  private step(id: number, inputs: Input[][]) {
    const live = this.live;
    // a stretch that is over, or one the page has left: its late ticks are nothing
    if (!live || live.id !== id) return;
    const ticks: Tick<F, Ev>[] = [];
    for (const list of inputs) {
      if (live.s.done) break;
      const events = live.s.step(list);
      ticks.push({ frame: live.s.now, events, inputs: list });
    }
    const end = live.s.done ? live.s.end() : null;
    if (end) {
      this.live = null;
      this.schedule();
    }
    this.post({ op: 'ticks', id, ticks, end });
  }

  private run(id: number, job: Job) {
    const s = this.sport.begin(job.setup);
    s.playOut(job);
    this.post({ op: 'ran', id, end: s.end(), frame: s.now });
  }

  /** Warm-up goes on in slices while no stretch is live, so a tick never waits on it long. */
  private schedule() {
    if (this.scheduled || this.live || !this.warming.length) return;
    this.scheduled = true;
    this.later(() => {
      this.scheduled = false;
      this.slice();
    });
  }
  private slice() {
    const until = this.clock() + SLICE_MS;
    while (!this.live && this.warming.length && this.clock() < until) {
      // the newest first: it is what the page needs next (the next snap's tables before the
      // rest of the practice snaps)
      const w = this.warming[this.warming.length - 1];
      let r: IteratorResult<unknown>;
      try {
        r = w.it.next();
      } catch (e) {
        this.warming.pop();
        this.post({ op: 'error', id: w.id, message: e instanceof Error ? e.message : String(e) });
        continue;
      }
      if (r.done || r.value === 'ready') {
        if (!w.told) this.post({ op: 'warmed', id: w.id });
        w.told = true;
      }
      if (r.done) this.warming.pop();
    }
    this.schedule();
  }
}

/** Wires a sport to the worker it runs in (each sport's worker file calls it). */
export function serve<F, Ev, End, Warm>(sport: HostSport<F, Ev, End, Warm>) {
  const scope = self as unknown as {
    onmessage: ((e: MessageEvent<ToHost>) => void) | null;
    postMessage(m: FromHost): void;
  };
  const host = new LiveHost(sport, (m) => scope.postMessage(m));
  scope.onmessage = (e) => host.handle(e.data);
}

/** What the page needs of a worker (a real Worker, or a stand-in in the tests). */
export interface WorkerLike {
  postMessage(m: ToHost): void;
  onmessage: ((e: MessageEvent<FromHost>) => void) | null;
  terminate(): void;
}

type Waiting = { resolve: (v: never) => void; reject: (e: Error) => void };

/** The page's side: the live stretch's ticks as they come back, and whole stretches on request. */
export class LiveLink<F, Ev, End> {
  private next = 0;
  /** The live stretch: its id, the ticks asked for and those back. */
  private id = 0;
  private asked = 0;
  private got = 0;
  private first: F | null = null;
  private ticks: Tick<F, Ev>[] = [];
  private ended: End | null = null;
  private failed: Error | null = null;
  private waiting = new Map<number, Waiting>();

  constructor(private readonly worker: WorkerLike) {
    worker.onmessage = (e) => this.heard(e.data);
  }

  private heard(m: FromHost) {
    if (m.op === 'start' || m.op === 'ticks' || (m.op === 'error' && m.id === this.id)) {
      if (m.id !== this.id) return;
      if (m.op === 'start') this.first = m.frame as F;
      else if (m.op === 'ticks') {
        this.got += m.ticks.length;
        this.ticks.push(...(m.ticks as Tick<F, Ev>[]));
        if (m.end) this.ended = m.end as End;
      } else this.failed = Error(m.message);
      return;
    }
    const w = this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id);
    if (m.op === 'error') w.reject(Error(m.message));
    else if (m.op === 'ran') w.resolve({ end: m.end, frame: m.frame } as never);
    else w.resolve(undefined as never);
  }

  /** Starts a live stretch; any stretch before it is left. */
  start(setup: unknown) {
    this.stop();
    this.id = ++this.next;
    this.asked = this.got = 0;
    this.worker.postMessage({ op: 'start', id: this.id, setup });
  }
  /** How many more ticks the live stretch takes now: none once it is over, and never so many
   *  that the worker is more than MAX_CATCH_UP behind (the page samples only these, so nothing
   *  a person pressed is sampled for a tick that won't be played). */
  get room() {
    return this.id && !this.ended ? Math.max(0, MAX_CATCH_UP - this.behind) : 0;
  }
  /** The live stretch's next ticks, one list of inputs a tick (at most `room`). */
  step(inputs: Input[][]) {
    if (!inputs.length) return;
    if (inputs.length > this.room) throw Error('More ticks than the stretch has room for.');
    this.asked += inputs.length;
    this.worker.postMessage({ op: 'step', id: this.id, inputs });
  }
  /** Ticks asked for and not back yet. */
  get behind() {
    return this.asked - this.got;
  }
  /** The live stretch's first frame once the worker has started it, and every tick back since
   *  the last take, in order, with the stretch's end once it came. */
  take(): { first: F | null; ticks: Tick<F, Ev>[]; end: End | null } {
    if (this.failed) {
      const e = this.failed;
      this.failed = null;
      throw e;
    }
    const out = { first: this.first, ticks: this.ticks, end: this.ended };
    this.first = null;
    this.ticks = [];
    if (this.ended) {
      this.ended = null;
      this.id = 0;
    }
    return out;
  }
  /** Leaves the live stretch: anything still coming for it is dropped. */
  stop() {
    if (this.id) this.worker.postMessage({ op: 'stop', id: this.id });
    this.id = 0;
    this.first = null;
    this.ticks = [];
    this.ended = null;
  }
  /** A whole stretch played to its end: what the page keeps of it, and its last frame. */
  run(job: Job): Promise<{ end: End | null; frame: F }> {
    const id = ++this.next;
    this.worker.postMessage({ op: 'run', id, job });
    return new Promise((resolve, reject) => this.waiting.set(id, { resolve, reject } as Waiting));
  }
  /**
   * Plays a game's job a stretch at a time (a sim, a game played again): every stretch it asks
   * for is played on the worker and its end handed back. Between them the page keeps drawing.
   * Null when `gone` says the page went away first.
   */
  async drive<T>(
    job: Generator<Job | undefined, T, End | null | undefined>,
    gone: () => boolean = () => false,
  ): Promise<T | null> {
    let s = job.next(),
      until = performance.now() + 12;
    while (s.done !== true) {
      let back: End | null | undefined;
      if (s.value) {
        back = (await this.run(s.value)).end;
        until = performance.now() + 12;
      } else if (performance.now() >= until) {
        await new Promise((go) => setTimeout(go, 0));
        until = performance.now() + 12;
      }
      if (gone()) return null;
      s = job.next(back);
    }
    return s.value;
  }
  /** The sport's warm-up; resolves once the part the page waits on is done. */
  warm(job: unknown): Promise<void> {
    const id = ++this.next;
    this.worker.postMessage({ op: 'warm', id, job });
    return new Promise((resolve, reject) => this.waiting.set(id, { resolve, reject } as Waiting));
  }
  dispose() {
    this.stop();
    this.worker.onmessage = null;
    this.worker.terminate();
    // what was still on its way never comes: whoever waits on it has gone with the page
    this.waiting.clear();
  }
}
