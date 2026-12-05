// Online head to head (docs/LIVE_GAME.md, online head to head): two people on two devices play one
// live game, each device running the whole game. Play itself goes through rollback (netplay.ts):
// only inputs cross the wire. Everything between stretches is a **stop**: a coin toss, the calls
// before a snap, a flag's choice, a timeout or the half, a substitution. A stop waits for each
// person it needs, and both devices apply the same parts in the same order, so the two games never
// part.
//
// - **Sealed parts.** A call the other side mustn't see before it calls (a play) goes out as a
//   hash of the part and a secret; once both sides have decided, both reveal and each checks the
//   other's hash. A part with nothing to hide (a timeout, the coin, a sub) goes out open.
// - **Forcing.** An open part can end a sealed stop early (a timeout before the snap): the other
//   side then decides at once with its staff's part, which the timeout makes moot.
// - **Time.** Every stop gives each person a time to decide; past it their device decides with
//   their staff's part (`Flow.fallback`).
// - **Away.** A device quiet for `DROP_MS` is away: the game waits. Away `FILL_MS` in a stretch,
//   their player stands for the rest of it (`Rollback.fill`) so play reaches its dead ball; at a
//   stop, their part is their staff's once the stop's time is up. Away `AWAY_MS` at once or
//   `AWAY_TOTAL_MS` in all, their staff takes their school for the rest of the game (`Flow.leave`).
// - **Coming back.** A device that comes back (or reloads) says where it is (`hello`). If nothing
//   was decided for it, play goes on; otherwise the other device sends the game so far at the next
//   stop (`sync`), and it plays the record again to the same place.
// - **Leaving.** A person who leaves says so (`left`); their staff takes their school.
//
// Nothing here draws or knows a sport. A sport's flow (football-versus.ts, hoops-versus.ts) says
// what the game needs next, and the screen shows it.
import type { Input } from './core';
import { Rollback, delayFor, type InputsWire, type Sim } from './netplay';
import { sha256 } from './sha256';

/** A stop: what the game waits on between stretches. The same on both devices. */
export type Stop = {
  /** The stop's number in the game. */
  k: number;
  /** The sport's name for it ('ready', 'toss', 'call', 'flag', 'break', 'subs' ...). */
  kind: string;
  /** The schools whose person decides it. */
  needs: string[];
  /** Whether a part is sealed until both have decided. */
  sealed: boolean;
  /** Seconds a person has to decide. */
  seconds: number;
  /** Anything the screen needs to show it. */
  info?: unknown;
};
/** What the game needs next. */
export type Next = { stop: Omit<Stop, 'k'> } | { stretch: Sim; people: string[] } | { over: true };

/** A sport's game as online play drives it. Everything here must come out the same on both
 *  devices from the same parts and inputs. */
export interface Flow {
  /** The schools people play now. */
  readonly people: string[];
  next(): Next;
  /** Both people's parts for a stop (a school that doesn't decide it has none). */
  resolve(stop: Stop, parts: Record<string, unknown>): void;
  /** The part a school's staff gives for a person who didn't decide in time or left. */
  fallback(stop: Stop, school: string): unknown;
  /** Whether a part is one the person could have given; anything else gets the staff's. */
  valid(stop: Stop, school: string, part: unknown): boolean;
  /** Whether a part goes out open in a sealed stop and ends it early (a timeout). */
  forces(stop: Stop, part: unknown): boolean;
  /** The stretch is over: each person's inputs for it. */
  ended(inputs: Record<string, Input[]>): void;
  /** A person left: their staff plays their school from the next stretch. */
  leave(school: string): void;
  /** The game so far, for a device that plays it again to catch up; null at a stop it can't be
   *  sent from (the catch-up waits for the next). */
  record(): unknown | null;
}

/**
 * A message between the two devices. `e` is the game's catch-up count: each time one device
 * sends the other its record to play again, it goes up, and anything from before it is stale.
 */
export type Wire = { e?: number } & (
  | InputsWire
  | { t: 'seal'; k: number; hash: string; r?: 1 }
  | { t: 'open'; k: number; part: unknown; secret?: string; r?: 1 }
  | { t: 'ping'; at: number }
  | { t: 'pong'; at: number }
  | { t: 'hello'; k: number; s: number; fresh: boolean }
  | { t: 'sync'; k: number; s: number; record: unknown }
  | { t: 'left' }
  | { t: 'gone' }
);

/** Quiet this long and the other device is away; this long in a stretch and its player stands. */
export const DROP_MS = 3000,
  FILL_MS = 8000;
/** Away this long at once, or this long in all, and their staff takes their school. */
export const AWAY_MS = 60_000,
  AWAY_TOTAL_MS = 120_000;
const PING_MS = 1000,
  RESEND_MS = 1000;

/** This side's decision on a stop, and the other side's as it arrives. */
type Mine = { open: unknown } | { sealed: unknown; secret: string; hash: string; shown: boolean };
type Theirs = { open: unknown } | { hash: string; part?: unknown };

type Options = {
  flow: Flow;
  me: string;
  them: string;
  send: (msg: Wire) => void;
  /** Plays a sent record again: the flow for the game as it stands at that stop. */
  rebuild: (record: unknown) => Flow;
  now?: () => number;
  secret?: () => string;
  /** Something the screen shows changed. */
  onChange?: () => void;
  /** Every tick played, and every rewind, as Rollback hears them. */
  onTick?: (frame: unknown, events: unknown[], again: boolean) => void;
  onRewind?: (tick: number) => void;
  /** The stretch under way began (its first frame is up). */
  onStretch?: (sim: Sim) => void;
  /** The stretch under way is over, its result from known inputs only; the game moves on from
   *  it right after (a football snap is applied to the match). */
  onEnded?: () => void;
  /** The game was played again from the other device's record (this one came back to it). */
  onSync?: () => void;
};

function randomSecret() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const sealText = (k: number, part: unknown, secret: string) => JSON.stringify([k, part, secret]);

export class Versus {
  flow: Flow;
  readonly me: string;
  readonly them: string;
  /** Stops resolved and stretches started so far: the numbers every message is about. */
  k = 0;
  s = 0;
  phase: 'stop' | 'stretch' | 'over' = 'stop';
  stop: Stop | null = null;
  rollback: Rollback | null = null;
  /** The other person left or stayed away: their staff has their school. */
  solo = false;
  /** The other device is quiet right now. */
  away = false;
  /** This device's person left. */
  gone = false;
  /** The other device must play the game again from this one's record before it rejoins. */
  private owesSync = false;
  /** Catch-ups so far (Wire `e`). */
  private epoch = 0;
  /** A frame check failed: the two games came apart. */
  diverged = false;
  /** The link's round trip (ms), smoothed. */
  rtt = 120;
  private mine: Mine | null = null;
  /** The last stop resolved here and this side's part in it: sent again if the other device
   *  shows it never got it. */
  private prev: { k: number; mine: Mine } | null = null;
  private theirs: Theirs | null = null;
  /** When this stop began on this device, for its time. */
  private stopAt = 0;
  private lastHeard: number;
  private lastPing = 0;
  private lastResend = 0;
  private awaySince = 0;
  private awayTotal = 0;
  private finishing: Rollback[] = [];
  private early: InputsWire[] = [];
  private o: Options;

  constructor(o: Options) {
    this.o = o;
    this.flow = o.flow;
    this.me = o.me;
    this.them = o.them;
    this.lastHeard = this.now();
    this.advance();
  }
  private now() {
    return this.o.now ? this.o.now() : Date.now();
  }
  private send(msg: Wire) {
    if (!this.gone) this.o.send({ ...msg, e: this.epoch });
  }
  private changed() {
    this.o.onChange?.();
  }
  /** Seconds left for this person to decide the stop (0 when they have or it isn't theirs). */
  get left() {
    if (this.phase !== 'stop' || !this.stop || this.mine) return 0;
    return Math.max(0, Math.ceil(this.stop.seconds - (this.now() - this.stopAt) / 1000));
  }
  /** This person has decided the stop and waits on the other. */
  get waiting() {
    return this.phase === 'stop' && !!this.mine && !this.theirs;
  }
  /** Seconds until the other person's staff takes their school, while they are away. */
  get awayLeft() {
    if (!this.away) return 0;
    const t = this.now() - this.awaySince;
    return Math.max(0, Math.ceil(Math.min(AWAY_MS - t, AWAY_TOTAL_MS - this.awayTotal - t) / 1000));
  }
  /** The other person has decided the stop under way (or it isn't theirs). */
  get theyDecided() {
    return this.phase === 'stop' && !!this.theirs;
  }
  /** Whether this person decides the stop under way. */
  get mineToDecide() {
    return this.phase === 'stop' && !!this.stop?.needs.includes(this.me) && !this.mine;
  }

  // ---- the game's order ------------------------------------------------------------------------

  /** Moves the game on until it needs a stop decided or plays a stretch. */
  private advance() {
    for (;;) {
      const next = this.flow.next();
      if ('over' in next) {
        this.phase = 'over';
        this.stop = null;
        this.rollback = null;
        this.changed();
        return;
      }
      if ('stretch' in next) {
        this.phase = 'stretch';
        this.stop = null;
        const they = !this.solo && next.people.includes(this.them);
        this.rollback = new Rollback({
          sim: next.stretch,
          stretch: this.s,
          me: this.me,
          them: this.them,
          delay: delayFor(this.rtt),
          theyPlay: they,
          send: (msg) => this.send(msg),
          onTick: this.o.onTick,
          onRewind: this.o.onRewind,
        });
        this.s++;
        this.o.onStretch?.(next.stretch);
        // their inputs that came before this device reached the stretch
        const early = this.early.filter((m) => m.s === this.rollback!.stretch);
        this.early = this.early.filter((m) => m.s > this.rollback!.stretch);
        for (const m of early) this.rollback.receive(m);
        this.changed();
        return;
      }
      this.phase = 'stop';
      this.stop = { ...next.stop, k: this.k };
      this.mine = this.theirs = null;
      this.stopAt = this.now();
      if (!this.stop.needs.includes(this.me)) this.mine = { open: null };
      if (!this.stop.needs.includes(this.them) || this.solo) this.theirs = this.theirPart();
      if (this.owesSync) this.sendSync();
      this.changed();
      if (this.tryResolve()) continue;
      return;
    }
  }
  /** The other side's part when their person doesn't decide (not theirs, gone, out of time). */
  private theirPart(): Theirs {
    const stop = this.stop!;
    return {
      open: stop.needs.includes(this.them) ? this.flow.fallback(stop, this.them) : null,
    };
  }

  // ---- stops -----------------------------------------------------------------------------------

  /** This person's part for the stop under way. */
  decide(part: unknown) {
    const stop = this.stop;
    if (this.phase !== 'stop' || !stop || this.mine || !stop.needs.includes(this.me)) return;
    if (!this.flow.valid(stop, this.me, part)) part = this.flow.fallback(stop, this.me);
    const k = this.k;
    if (!stop.sealed || this.flow.forces(stop, part) || this.solo) {
      this.mine = { open: part };
      this.send({ t: 'open', k, part });
    } else {
      const secret = (this.o.secret ?? randomSecret)(),
        hash = sha256(sealText(k, part, secret));
      this.mine = { sealed: part, secret, hash, shown: false };
      this.send({ t: 'seal', k, hash });
    }
    this.changed();
    this.tryResolve(true);
  }
  /** Both sides have decided: reveal what's sealed, and once everything is in, resolve. */
  private tryResolve(go = false): boolean {
    const stop = this.stop,
      mine = this.mine,
      theirs = this.theirs;
    if (this.phase !== 'stop' || !stop || !mine || !theirs) return false;
    // a sealed part of this side's shows once the other side has decided
    if ('sealed' in mine && !mine.shown) {
      mine.shown = true;
      this.send({ t: 'open', k: stop.k, part: mine.sealed, secret: mine.secret });
    }
    if ('hash' in theirs && !('part' in theirs)) return false;
    const parts: Record<string, unknown> = {};
    for (const school of stop.needs) {
      const part =
        school === this.me
          ? 'open' in mine
            ? mine.open
            : mine.sealed
          : 'open' in theirs
            ? theirs.open
            : theirs.part;
      parts[school] = this.flow.valid(stop, school, part) ? part : this.flow.fallback(stop, school);
    }
    this.flow.resolve(stop, parts);
    this.prev = { k: stop.k, mine };
    this.k++;
    this.stop = null;
    this.mine = this.theirs = null;
    if (this.pendingLeave) this.takeOver();
    if (go) this.advance();
    return true;
  }

  // ---- play ------------------------------------------------------------------------------------

  /**
   * One screen frame: plays up to `ticks` ticks of the stretch under way, `sample` giving this
   * person's input for each. Returns the ticks played. Also runs the clocks (`tick`).
   */
  frame(ticks: number, sample: (tick: number) => Input): number {
    this.tick();
    for (const r of this.finishing) r.flush();
    this.finishing = this.finishing.filter((r) => !r.delivered);
    const r = this.rollback;
    if (this.phase !== 'stretch' || !r) return 0;
    const played = r.advance(ticks, sample);
    if (r.diverged) this.diverged = true;
    if (r.over) this.endStretch();
    return played;
  }
  private endStretch() {
    const r = this.rollback!;
    r.close();
    this.o.onEnded?.();
    this.flow.ended({ [this.me]: r.inputs(this.me), [this.them]: r.inputs(this.them) });
    if (!r.delivered && !r.filled) this.finishing.push(r);
    this.rollback = null;
    // a person away for good leaves between stretches
    if (this.pendingLeave) this.takeOver();
    this.advance();
  }
  private pendingLeave = false;

  // ---- the link --------------------------------------------------------------------------------

  /** Keeps the link alive, notices when the other device goes quiet and runs out the stop's
   *  time. Call every frame (frame() does). */
  tick() {
    if (this.phase === 'over' || this.gone) return;
    const t = this.now();
    if (!this.solo && t - this.lastPing >= PING_MS) {
      this.lastPing = t;
      this.send({ t: 'ping', at: t });
    }
    if (!this.solo) {
      if (!this.away && t - this.lastHeard > DROP_MS) {
        this.away = true;
        this.awaySince = this.lastHeard;
        this.changed();
      }
      if (this.away) {
        const gone = t - this.awaySince;
        if (gone >= AWAY_MS || this.awayTotal + gone >= AWAY_TOTAL_MS) this.leaveThem();
        else if (
          gone >= FILL_MS &&
          this.phase === 'stretch' &&
          this.rollback &&
          !this.rollback.filled
        ) {
          this.rollback.fill();
          this.owesSync = true;
        }
      }
    }
    // a stop's messages go again now and then until it resolves: one lost on the way (a link
    // switching between direct and the room) never holds the game
    if (this.phase === 'stop' && this.mine && !this.solo && t - this.lastResend >= RESEND_MS) {
      this.lastResend = t;
      this.resendStop();
    }
    // this person's time on the stop runs out: their staff's part
    if (this.mineToDecide && this.left <= 0) this.decide(this.flow.fallback(this.stop!, this.me));
    // the other person's, when they are away: their staff's, and they catch up from the record
    if (
      this.phase === 'stop' &&
      this.stop &&
      !this.theirs &&
      this.away &&
      t - this.stopAt > this.stop.seconds * 1000
    ) {
      this.theirs = this.theirPart();
      this.owesSync = true;
      if (this.mine) this.tryResolve(true);
    }
  }
  /** The other device's message. */
  receive(msg: Wire) {
    if (!msg || typeof msg !== 'object' || this.gone) return;
    const t = this.now();
    if (msg.t === 'gone') {
      // the other device's staff has this school: this person's game is over here
      this.gone = true;
      this.phase = 'over';
      this.changed();
      return;
    }
    if (this.solo) {
      // they come back after their staff took over: the game went on without them
      if (msg.t === 'hello') this.o.send({ t: 'gone' });
      return;
    }
    // anything from before the last catch-up is stale (the link's own messages aside)
    const stale = (msg.e ?? 0) !== this.epoch;
    if (stale && !['ping', 'pong', 'hello', 'sync', 'left'].includes(msg.t)) {
      this.lastHeard = t;
      return;
    }
    if (this.away) {
      this.awayTotal += t - this.awaySince;
      this.away = false;
      this.changed();
    }
    this.lastHeard = t;
    switch (msg.t) {
      case 'ping':
        this.send({ t: 'pong', at: msg.at });
        return;
      case 'pong':
        if (Number.isFinite(msg.at) && msg.at <= t)
          this.rtt = Math.round(this.rtt * 0.8 + (t - msg.at) * 0.2);
        return;
      case 'in': {
        if (this.owesSync) return;
        const r = this.rollback;
        if (r && msg.s === r.stretch) {
          r.receive(msg);
          if (r.diverged) this.diverged = true;
          if (this.phase === 'stretch' && r.over) this.endStretch();
        } else if (msg.s >= this.s) this.early.push(msg);
        else for (const old of this.finishing) if (old.stretch === msg.s) old.receive(msg);
        return;
      }
      case 'hello':
        // the other device came back: where it stands. One that reloaded mid-game, or missed a
        // catch-up, plays the game again from this one's record
        if ((msg.fresh && (this.k > 0 || this.s > 0)) || stale) this.owesSync = true;
        if (this.owesSync) {
          if (this.phase === 'stretch' && this.rollback && !this.rollback.filled)
            this.rollback.fill();
          if (this.phase === 'stop') this.sendSync();
          return;
        }
        // what it may have missed of this stop
        this.resendStop();
        return;
      case 'sync':
        if ((msg.e ?? 0) <= this.epoch && msg.k < this.k) return;
        this.catchUp(msg.record, msg.k, msg.s, msg.e ?? 0);
        return;
      case 'left':
        this.leaveThem();
        return;
      case 'seal':
        // the other device is still on the stop this one just resolved: it missed this side's part.
        // An answer (`r`) to this side's own resend gets none back, so the two never echo.
        if (msg.k === this.prev?.k) return void (msg.r || this.resendStop(msg.k, true));
        if (this.owesSync || msg.k !== this.k || this.phase !== 'stop') return;
        if (!this.theirs) this.theirs = { hash: String(msg.hash) };
        this.forced();
        this.tryResolve(true);
        return;
      case 'open': {
        if (msg.k === this.prev?.k) return void (msg.r || this.resendStop(msg.k, true));
        if (this.owesSync || msg.k !== this.k || this.phase !== 'stop') return;
        const stop = this.stop!;
        if (msg.secret !== undefined) {
          // a reveal: it must match the seal it promised
          const d = this.theirs;
          if (!d || !('hash' in d) || 'part' in d) return;
          const honest = sha256(sealText(msg.k, msg.part, String(msg.secret))) === d.hash;
          d.part = honest ? msg.part : this.flow.fallback(stop, this.them);
        } else {
          if (this.theirs) return;
          this.theirs = { open: msg.part };
          if (this.flow.forces(stop, msg.part)) this.forced(true);
        }
        this.tryResolve(true);
        return;
      }
    }
  }
  /** The other side's decision is in and forces this one now (a timeout), when it hasn't decided. */
  private forced(always = false) {
    const stop = this.stop;
    if (!stop || this.mine || !stop.needs.includes(this.me)) return;
    const theirs = this.theirs;
    if (always || (theirs && 'open' in theirs && this.flow.forces(stop, theirs.open)))
      this.decide(this.flow.fallback(stop, this.me));
  }
  /** Sends this side's part of stop `k` again; `answer`: to the other device still on it. */
  private resendStop(k = this.k, answer = false) {
    const mine =
      k === this.k && this.phase === 'stop'
        ? this.mine
        : this.prev?.k === k
          ? this.prev.mine
          : null;
    if (!mine) return;
    const r = answer ? { r: 1 as const } : {};
    if ('open' in mine) this.send({ t: 'open', k, part: mine.open, ...r });
    else if ('sealed' in mine) {
      this.send({ t: 'seal', k, hash: mine.hash, ...r });
      if (mine.shown) this.send({ t: 'open', k, part: mine.sealed, secret: mine.secret, ...r });
    }
  }
  private sendSync() {
    const record = this.flow.record();
    if (record === null) return;
    this.owesSync = false;
    this.epoch++;
    this.send({ t: 'sync', k: this.k, s: this.s, record });
    // the stop starts over for both: this side's part goes again once they are in it
    this.resendStop();
  }
  /** Plays the other device's record again and picks the game up at its stop. */
  private catchUp(record: unknown, k: number, s: number, e: number) {
    this.flow = this.o.rebuild(record);
    this.k = k;
    this.s = s;
    this.epoch = e;
    this.mine = this.theirs = null;
    this.rollback = null;
    this.finishing = [];
    this.early = [];
    this.o.onSync?.();
    this.advance();
  }

  /** Tells the other device this one is here: on connecting, and on coming back. A device
   *  that reloaded (`fresh`) knows nothing of the game and catches up from the other's record. */
  hello(fresh = false) {
    this.send({ t: 'hello', k: this.k, s: this.s, fresh });
    this.resendStop();
  }
  /** This person leaves: their staff takes their school on the other device. */
  leave() {
    this.send({ t: 'left' });
    this.gone = true;
    this.phase = 'over';
    this.changed();
  }
  /** The other person is gone for good: their staff takes their school, at the next stop. */
  private leaveThem() {
    if (this.solo) return;
    this.away = false;
    this.solo = true;
    this.pendingLeave = true;
    if (this.phase === 'stretch' && this.rollback) {
      // the stretch plays out alone now; their staff takes over at its end
      if (!this.rollback.filled) this.rollback.fill();
      if (this.rollback.over) this.endStretch();
    } else if (this.phase === 'stop' && this.stop) {
      // the stop under way: their part is their staff's, then their staff takes over
      const d = this.theirs;
      if (!d || !('open' in d || 'part' in d)) this.theirs = this.theirPart();
      if (!this.tryResolve(true)) this.changed();
      return;
    } else this.takeOver();
    this.changed();
  }
  private takeOver() {
    this.pendingLeave = false;
    if (this.flow.people.includes(this.them)) this.flow.leave(this.them);
  }
}
