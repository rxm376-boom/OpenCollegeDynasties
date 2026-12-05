// Rollback for online play (docs/LIVE_GAME.md, online head to head). Two devices play one stretch
// of a live game (a football snap, a basketball run of play) from the same setup, each with its
// own person's inputs at once and the other person's as they arrive. The engines are exact
// (core.ts Determinism), so the same inputs give the same game on both.
//
// - **Input delay.** This person's input sampled for the next tick plays `delay` ticks later, and
//   goes to the other device at once. When the other device's inputs arrive within the delay,
//   nothing ever has to be played again. Each device picks its own delay from the link's round
//   trip at the start of each stretch (`delayFor`), never changing it inside one; the ticks
//   before its first delayed input are at rest and go over the wire like any other.
// - **Prediction.** A tick the other person's input hasn't reached yet plays with their last
//   known one (held buttons and the stick kept, one-tick taps and picks dropped), so this person's
//   play never waits on the network.
// - **Rewind.** When the real input arrives and differs from the guess, the stretch goes back to
//   the tick before it (`save()`/`restore()`) and plays forward again to now with what is known.
//   The screen hears every tick played (`onTick`) and every rewind (`onRewind`), so it can drop
//   frames and events that never happened; an event's id says whether it already played.
// - **The window.** This device never runs more than `WINDOW` ticks past the other person's last
//   known input: past that it waits, so a rewind is never longer than the window.
// - **Time sync.** Each device tells the other how far it has played; the one ahead holds back a
//   tick now and then, so both guess about equally and neither rewinds far.
// - **The end.** A stretch is over once its result comes from known inputs only: every input up
//   to the result's tick, from both people, is in. Both devices then hold the same inputs, which
//   go into the game's record as each side's own tape.
// - **Checks.** Every `CHECK` ticks of known play each device sends a hash of the frame; a
//   mismatch means the two games have come apart (`diverged`).
import type { Input } from './core';
import { TICK } from './core';
import { cleanInput } from './run';
import { packInputs, rest, sameInput, unpackInputs } from './tape';

/** What rollback drives: one stretch of a live game on this device. */
export interface Sim<F = unknown, Ev = unknown> {
  /** The last tick played. */
  readonly tick: number;
  /** The stretch has ended (nothing more to play). */
  readonly done: boolean;
  /** Plays the next tick with both sides' inputs for it. */
  step(inputs: Input[]): void;
  save(): unknown;
  restore(state: unknown): void;
  /** The frame and events of the tick just played, for the screen and the checks. */
  readonly now: F;
  readonly events: Ev[];
}

/** Most ticks this device plays past the other person's last known input. */
export const WINDOW = 12;
/** Ticks of known play between frame checks. */
export const CHECK = 60;
/** The least and most input delay, in ticks. */
export const MIN_DELAY = 2,
  MAX_DELAY = 6;
/** Most ticks one message carries. */
const MAX_SEND = 240;
/** Ticks the kept state may fall behind what is known before it is kept again. */
const REBASE = 8;

/**
 * The input delay for a round trip (ms): the one-way time in ticks, rounded up, plus one for the
 * frame the input waits on, within MIN_DELAY and MAX_DELAY. Past that the rewind covers it.
 */
export function delayFor(rttMs: number) {
  const oneWay = Math.max(0, rttMs) / 2 / (TICK * 1000);
  return Math.max(MIN_DELAY, Math.min(MAX_DELAY, Math.ceil(oneWay) + 1));
}

/** Inputs for one stretch on the wire: this side's from `from`, how far it has played, and the
 *  last of the other side's it has. */
export type InputsWire = {
  t: 'in';
  /** The stretch (the game's own count of stretches started). */
  s: number;
  /** The first tick in `k`. */
  from: number;
  /** This side's inputs from `from`, packed (tape.ts). */
  k: string;
  /** The sender's last tick played. */
  at: number;
  /** How far the sender is past the receiver, as the sender sees it (ticks; time sync). */
  adv: number;
  /** The last of the receiver's inputs the sender has, all before it too. */
  ack: number;
  /** A frame check: the tick and the hash of the sender's known frame on it. */
  h?: [number, number];
};

/** The other person's next input as guessed from their last: held and steered the same, with
 *  nothing that only lasts one tick (a pick, a call, a command). */
export function predict(last: Input | undefined, tick: number, side: string): Input {
  if (!last) return rest(tick, side);
  return { ...last, tick, pick: -1, call: '', cmd: undefined };
}

/** A small hash of anything plain (a frame), the same on every device. */
export function hashOf(x: unknown) {
  const text = JSON.stringify(x);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

type Options<F, Ev> = {
  sim: Sim<F, Ev>;
  /** The stretch's number, the same on both devices. */
  stretch: number;
  me: string;
  them: string;
  delay: number;
  send: (msg: InputsWire) => void;
  /** Every tick played, first time or again after a rewind. */
  onTick?: (frame: F, events: Ev[], again: boolean) => void;
  /** The game went back to just before `tick`: anything shown from it on is gone. */
  onRewind?: (tick: number) => void;
  /** Whether the other person plays this stretch at all (false: their side is the staff's and
   *  sends nothing, so their inputs are known to be none). */
  theyPlay?: boolean;
};

export class Rollback<F = unknown, Ev = unknown> {
  readonly first: number;
  readonly delay: number;
  readonly me: string;
  readonly them: string;
  readonly stretch: number;
  /** This person's inputs by tick, as played. */
  private mine = new Map<number, Input>();
  /** The other person's inputs by tick, as received. */
  private theirs = new Map<number, Input>();
  /** The other person's input each tick played since the base used, real or guessed. */
  private used = new Map<number, Input>();
  /** The state after the last tick both people's inputs were in for when it was kept: every
   *  rewind starts here. Kept again only when it has fallen `REBASE` ticks behind, since keeping
   *  a state costs several ticks of play. */
  private base: { tick: number; state: unknown };
  /** Every other-person input up to here is known. */
  private known: number;
  /** The last tick this side scheduled an input for. */
  private scheduled: number;
  /** The other device's last tick played, and the last of this side's inputs it has. */
  private peerAt: number;
  private peerAck: number;
  /** Frame checks: this side's final hashes not yet matched, those still to go out, the other
   *  side's, and the ticks already worked out. */
  private final = new Map<number, number>();
  /** Frame-check hashes of ticks played but not all known yet. */
  private hashes = new Map<number, number>();
  private toSend: [number, number][] = [];
  private peerChecks = new Map<number, number>();
  private checked = new Set<number>();
  /** How far the other device says it is past this one. */
  private peerAdv = 0;
  /** Frames since time sync last held a tick back. */
  private sinceHold = 0;
  /** The two games came apart (a frame check failed). */
  diverged = false;
  /** The other side's inputs were filled in at rest (fill). */
  filled = false;
  /** The stretch's last tick, once it is over and closed (close): the game has moved on, and
   *  this only finishes passing its inputs to the other device. */
  private end: number | null = null;
  /** Rewinds made, and the most ticks played again in one, for the link readout and tests. */
  rewinds = 0;
  deepest = 0;
  private o: Options<F, Ev>;

  constructor(o: Options<F, Ev>) {
    this.o = o;
    this.first = o.sim.tick + 1;
    this.delay = o.delay;
    this.me = o.me;
    this.them = o.them;
    this.stretch = o.stretch;
    this.known = o.theyPlay === false ? Infinity : this.first - 1;
    this.peerAt = this.first - 1;
    this.peerAck = this.first - 1;
    this.base = { tick: this.first - 1, state: o.sim.save() };
    // the first ticks of the stretch come before this person's delayed input: at rest. The
    // other device does the same with its own delay and sends them like any other.
    this.scheduled = this.first - 1 + o.delay;
    for (let t = this.first; t <= this.scheduled; t++) this.mine.set(t, rest(t, o.me));
  }

  /** Ticks this device is past the other person's last known input. */
  get ahead() {
    return this.o.sim.tick - this.known;
  }
  /** The last tick both people's inputs are in for. */
  get confirmed() {
    return Math.min(this.known, this.o.sim.tick);
  }
  /** The stretch is over, and its result came from known inputs only. */
  get over() {
    return this.end !== null || (this.o.sim.done && this.o.sim.tick <= this.known);
  }
  /** The last tick played: the stretch's end once closed. */
  private get last() {
    return this.end ?? this.o.sim.tick;
  }
  /**
   * The stretch is over and the game moves on to whatever comes next on the same engine: from
   * here this never touches it again, and only sends this side's inputs until the other device
   * has them all.
   */
  close() {
    if (!this.over) throw Error('The stretch is not over.');
    this.end = this.o.sim.tick;
    this.used.clear();
    this.base = { tick: this.end, state: null };
  }
  /** Each side's inputs for the whole stretch, once it is over: first tick to the last. */
  inputs(side: string): Input[] {
    const from = side === this.me ? this.mine : this.theirs,
      out: Input[] = [];
    for (let t = this.first; t <= this.last; t++) out.push(from.get(t) ?? rest(t, side));
    return out;
  }
  /** How far this device is past the other, as this one sees it: ticks played past theirs. */
  private get adv() {
    return this.last - this.peerAt;
  }

  /**
   * Plays up to `ticks` ticks this frame. Before each, `sample` gives this person's input, which
   * plays `delay` ticks on. Fewer are played when the window is full (waiting on the other
   * device) or when this device is ahead of it (time sync). Returns the ticks played.
   */
  advance(ticks: number, sample: (tick: number) => Input): number {
    const sim = this.o.sim;
    if (this.end !== null) return 0;
    // time sync: each side's view of the other cancels the time on the wire; half the difference
    // is how far ahead this device really is. A tick or more ahead, one is held back, at most
    // every fourth frame so the hold never shows.
    this.sinceHold++;
    if (
      ticks > 0 &&
      this.known !== Infinity &&
      (this.adv - this.peerAdv) / 2 >= 1 &&
      this.sinceHold >= 4
    ) {
      ticks--;
      this.sinceHold = 0;
    }
    let played = 0;
    for (let k = 0; k < ticks && !sim.done; k++) {
      const t = sim.tick + 1;
      if (t > this.known + WINDOW) break;
      const at = ++this.scheduled;
      // kept the way the engine reads it, as the other device and the record will have it
      this.mine.set(at, cleanInput({ ...sample(t), tick: at, side: this.me }));
      this.play(t, false, true);
      played++;
    }
    this.flush();
    return played;
  }

  /** The other person's input for a tick: as received, at rest once filled, else a guess. */
  private theirsFor(t: number): Input {
    let i = this.theirs.get(t);
    if (!i && this.filled) {
      i = rest(t, this.them);
      this.theirs.set(t, i);
    }
    return i ?? predict(this.lastTheirs(t), t, this.them);
  }
  private lastTheirs(t: number) {
    for (let k = Math.min(t - 1, this.known); k >= this.first; k--) {
      const i = this.theirs.get(k);
      if (i) return i;
    }
    return undefined;
  }
  /** Plays tick `t`; `show`: the screen hears it. */
  private play(t: number, again: boolean, show: boolean) {
    const sim = this.o.sim,
      mine = this.mine.get(t) ?? rest(t, this.me);
    if (this.known === Infinity && !this.filled) sim.step([mine]);
    else {
      const theirs = this.theirsFor(t);
      this.used.set(t, theirs);
      sim.step([mine, theirs]);
    }
    // a frame check: its hash counts once every input up to it is known (promote)
    if ((t - this.first + 1) % CHECK === 0 && !this.checked.has(t))
      this.hashes.set(t, hashOf(sim.now));
    if (show) this.o.onTick?.(sim.now, sim.events, again);
  }
  /** Frame checks whose ticks are all known now: once settled, they were played as they stand. */
  private promote() {
    for (const [t, h] of this.hashes) {
      if (t > this.known) continue;
      this.hashes.delete(t);
      this.checked.add(t);
      this.final.set(t, h);
      this.toSend.push([t, h]);
    }
  }

  /** The other device's message: their inputs, how far they've played, a frame check. */
  receive(msg: InputsWire) {
    if (msg.t !== 'in' || msg.s !== this.stretch || this.known === Infinity) return;
    if (Number.isFinite(msg.at)) this.peerAt = Math.max(this.peerAt, msg.at);
    if (Number.isFinite(msg.adv)) this.peerAdv = msg.adv;
    if (Number.isFinite(msg.ack)) this.peerAck = Math.max(this.peerAck, msg.ack);
    if (Array.isArray(msg.h)) this.peerChecks.set(msg.h[0], msg.h[1]);
    let list: Input[];
    try {
      list = unpackInputs(msg.k, this.them, MAX_SEND, msg.from);
    } catch {
      // nothing a device could have sent: dropped, and the window waits for a good copy
      return;
    }
    // a closed stretch's inputs are all in: only the acks and checks matter now
    if (this.end !== null) return this.matchChecks();
    for (const i of list)
      if (i.tick >= this.first && !this.theirs.has(i.tick)) this.theirs.set(i.tick, i);
    while (this.theirs.has(this.known + 1)) this.known++;
    this.settle();
    this.promote();
    this.matchChecks();
  }

  /**
   * Brings the game in line with what is known: from the first tick played on a wrong guess, it
   * goes back to the base and plays forward again. The base moves up to the last known tick
   * then, or whenever it has fallen REBASE ticks behind.
   */
  private settle() {
    const sim = this.o.sim,
      to = sim.tick;
    let wrong = Infinity;
    for (const [t, guess] of this.used) {
      const real = this.theirs.get(t);
      if (real && t < wrong && !sameInput(guess, real)) wrong = t;
    }
    const newBase = Math.min(this.known, to);
    if (wrong === Infinity && newBase - this.base.tick < REBASE) return;
    // every guess right and nothing played past what is known: this state is the base already
    if (wrong === Infinity && newBase === to) {
      this.base = { tick: to, state: sim.save() };
      this.used.clear();
      return;
    }
    sim.restore(this.base.state);
    if (wrong !== Infinity) {
      this.rewinds++;
      this.deepest = Math.max(this.deepest, to - wrong + 1);
      this.o.onRewind?.(wrong);
    }
    for (let t = this.base.tick + 1; t <= to && !sim.done; t++) {
      this.play(t, true, t >= wrong);
      if (t === newBase) {
        this.base = { tick: t, state: sim.save() };
        for (const k of [...this.used.keys()]) if (k <= t) this.used.delete(k);
      }
    }
  }

  /**
   * The other device has gone quiet: their inputs from here to the end of the stretch are at rest
   * (their player stands; everyone else plays on), so this device can finish it alone. Ticks
   * already played on a guess that wasn't rest are played again.
   */
  fill() {
    if (this.known === Infinity || this.end !== null) return;
    this.filled = true;
    for (let t = this.known + 1; t <= this.o.sim.tick; t++)
      if (!this.theirs.has(t)) this.theirs.set(t, rest(t, this.them));
    this.known = Infinity;
    this.settle();
    this.promote();
  }
  /** The other device has every input of this side's for the stretch (it can finish it too). */
  get delivered() {
    return this.over && this.peerAck >= this.last;
  }

  /** Sends this side's inputs the other device doesn't have yet, and any known frame check. */
  flush() {
    this.matchChecks();
    const from = this.peerAck + 1,
      to = Math.min(this.scheduled, from + MAX_SEND - 1),
      list: Input[] = [];
    for (let t = from; t <= to; t++) list.push(this.mine.get(t) ?? rest(t, this.me));
    const check = this.toSend.shift();
    this.o.send({
      t: 'in',
      s: this.stretch,
      from,
      k: packInputs(list),
      at: this.last,
      adv: this.adv,
      ack: this.known === Infinity ? this.last : Math.min(this.known, this.last),
      ...(check ? { h: check } : {}),
    });
  }
  private matchChecks() {
    for (const [t, theirs] of this.peerChecks) {
      const mine = this.final.get(t);
      if (mine === undefined) continue;
      if (mine !== theirs) this.diverged = true;
      this.peerChecks.delete(t);
      this.final.delete(t);
    }
  }
}

/** A live engine as rollback drives it (run.ts Live): its tick is its frame's. */
export function engineSim<F extends { tick: number }, Ev>(e: {
  readonly now: F;
  readonly events: Ev[];
  readonly result: unknown;
  step(inputs: Input[]): void;
  save(): unknown;
  restore(state: unknown): void;
}): Sim<F, Ev> {
  return {
    get tick() {
      return e.now.tick;
    },
    get done() {
      return e.result !== null;
    },
    get now() {
      return e.now;
    },
    get events() {
      return e.events;
    },
    step: (inputs) => e.step(inputs),
    save: () => e.save(),
    restore: (s) => e.restore(s),
  };
}
