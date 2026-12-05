// A live basketball game kept so it plays again exactly: the seed and both teams come from the
// world, so all a game adds is what the people did: each person's inputs stretch by stretch, tick
// by tick (one person against the computer, two online), and the choices made around the
// stretches (hoops-game.ts Command). The world commits a game a person
// played by playing the record again (hoops/live.ts), on every device the same, and a game left
// partway resumes the same way. Nothing in a record is trusted: a replay reads it through the
// engine's own input rules and the runner's own checks, and a record that runs long simply ends.
import type { Input } from './core';
import type * as H from './hoops';
import { HoopsLive } from './hoops-engine';
import { HoopsGame, type Command, type GameOptions, type SimTo } from './hoops-game';
import { cleanInput } from './hoops-run';
import type { HostSport, HostStretch, Job } from './live-link';
import { packInputs, tickLists, unpackInputs } from './tape';

export type LiveRecord = {
  /** The game it was played in (hoops-game.ts gameId). */
  game: string;
  /** Where the game stood after the last stretch (HoopsGame.stands): a replay that comes out
   *  anywhere else isn't this record's game. */
  stands: string;
  /** Stretches finished. */
  stretches: number;
  /** Each person's school and their inputs in each finished stretch, packed (tape.ts); a
   *  stretch the staffs played has none. */
  sides: Record<string, string[]>;
  log: Command[];
};

/** Most stretches a game can take, and ticks one stretch can run, before a replay gives up on
 *  the record and lets the staffs finish. A real game uses about 160 and a few thousand. */
export const MAX_STRETCHES = 1200;
export const MAX_TICKS = 20000;
/** Most commands a record can carry. */
export const MAX_LOG = 4000;

/**
 * The person's inputs as they play: every tick the engine steps gets one, cleaned the way the
 * engine reads it (run.ts cleanInput), and the step plays the cleaned one, so the tape and the
 * game never disagree.
 */
export class Tape {
  private runs: number[][] = [];
  private stretch: Input[] = [];
  readonly inputs: string[] = [];
  constructor(readonly side: string) {}
  /** The input for this tick, as the engine will read it and as the tape keeps it. */
  take(i: Input): Input {
    const c = cleanInput({ ...i, side: this.side });
    this.stretch.push(c);
    return c;
  }
  /** A stretch the staffs played (a sim): it has no inputs. */
  skip() {
    this.stretch = [];
    this.inputs.push('');
  }
  /** The stretch under way starts over (a sim from the middle of it): its inputs go. */
  drop() {
    this.stretch = [];
  }
  /** The stretch is over: its inputs are packed. */
  close() {
    this.inputs.push(packInputs(this.stretch));
    this.stretch = [];
    this.runs = [];
  }
  /** A finished stretch's inputs that came from elsewhere (online, the other person's). */
  add(packed: string) {
    this.inputs.push(packed);
  }
  /** The record up to the last finished stretch. */
  record(game: HoopsGame): LiveRecord {
    return recordOf(game, [this]);
  }
  /** Starts again from a record and the game it plays again to (a resumed game). */
  static from(r: LiveRecord, game: HoopsGame, side: string) {
    const t = new Tape(side);
    t.inputs.push(...(r.sides[side] ?? []).slice(0, game.stretches));
    return t;
  }
}

/** The record of a game from each person's tape, up to the last stretch all of them finished. */
export function recordOf(game: HoopsGame, tapes: Tape[]): LiveRecord {
  const stretches = Math.min(...tapes.map((t) => t.inputs.length));
  return {
    game: game.id,
    stands: game.stands,
    stretches,
    sides: Object.fromEntries(tapes.map((t) => [t.side, t.inputs.slice(0, stretches)])),
    // what was done while the unfinished stretch played belongs to it, and goes with it
    log: game.log.filter((c) => c.at < stretches || (c.at === stretches && !c.live)),
  };
}

/** A stretch to play out: from its setup, each tick with the people's inputs for it (none once
 *  the list runs out), to its dead ball, on this device or on the live worker (live-link.ts). */
export type StretchJob = Job<H.StretchSetup>;
/** A game played a stretch at a time (`replaying`, `finishing`): each stretch it asks for comes
 *  back played, its result, or null when it never reached a dead ball. */
export type GameJob<T> = Generator<StretchJob, T, H.StretchResult | null | undefined>;

/** A stretch on an engine of its own: tick by tick, or out to its dead ball (at most MAX_TICKS). */
function stretchOn(
  setup: H.StretchSetup,
): HostStretch<H.HoopsFrame, H.HoopsEvent, H.StretchResult> {
  const e = new HoopsLive();
  e.start(setup);
  const step = (inputs: Input[]) => {
    const tick = e.now.tick + 1;
    e.step(inputs.map((i) => ({ ...i, tick })));
    return e.events;
  };
  return {
    get now() {
      return e.now;
    },
    get done() {
      return !!e.result;
    },
    step,
    playOut(job) {
      for (let k = 0; k < MAX_TICKS && !e.result; k++) step(job.ticks[k] ?? []);
    },
    end: () => e.result,
  };
}
/** Basketball as the live worker plays it (hoops-worker.ts). */
export const hoopsHost: HostSport<H.HoopsFrame, H.HoopsEvent, H.StretchResult, never> = {
  begin: (setup) => stretchOn(setup as H.StretchSetup),
};
/** Runs a game job to its end on this device, every stretch played out here. */
export function drive<T>(job: GameJob<T>): T {
  let s = job.next();
  while (s.done !== true) {
    const st = stretchOn(s.value.setup);
    st.playOut(s.value);
    s = job.next(st.end());
  }
  return s.value;
}

/**
 * Plays a record again from the start: the same game, stretch for stretch. With `finish`, the
 * staffs play on from where the record ends to the final horn (a game left partway, or a
 * record that ran out). `progress` hears each finished stretch, for a screen that waits on it.
 */
export function replay(
  o: GameOptions,
  r: LiveRecord,
  finish = false,
  progress?: (game: HoopsGame) => void,
): HoopsGame {
  return drive(replaying(o, r, finish, progress));
}
/** `replay` a stretch at a time, each stretch played by whoever drives it (`drive` here, the
 *  live worker on the screen). */
export function* replaying(
  o: GameOptions,
  r: LiveRecord,
  finish = false,
  progress?: (game: HoopsGame) => void,
): GameJob<HoopsGame> {
  const game = new HoopsGame(o);
  if (r.game !== game.id) throw Error('That record is from another game.');
  const sides = r.sides && typeof r.sides === 'object' ? Object.entries(r.sides) : [];
  if (!sides.length || sides.some(([s, list]) => !o.people.includes(s) || !Array.isArray(list)))
    throw Error('That game was played by another school.');
  const log = Array.isArray(r.log) ? r.log.slice(0, MAX_LOG) : [],
    stretches = Math.min(MAX_STRETCHES, Math.max(0, Math.floor(Number(r.stretches) || 0)));
  let next = 0;
  const commands = (n: number, live: boolean) => {
    while (next < log.length && log[next]?.at === n && !!log[next].live === live)
      game.replay(log[next++]);
  };
  for (let n = 0; n < stretches && !game.over; n++) {
    commands(n, false);
    const setup = game.begin(),
      tapes = sides.map(([side, list]) =>
        unpackInputs(typeof list[n] === 'string' ? list[n] : '', side, MAX_TICKS),
      ),
      result = yield { setup, ticks: tickLists(tapes), record: true };
    // a stretch that never reached a dead ball isn't a game anyone played: the staffs finish
    if (!result) break;
    commands(n, true);
    game.apply(setup, result);
    progress?.(game);
  }
  // the same game stands where the record says, or it isn't the game the person played
  if (game.stretches !== stretches || game.stands !== r.stands)
    throw Error('That record doesn’t match this game.');
  // what the person chose after the last stretch they played still counts
  commands(game.stretches, false);
  if (finish && !game.over) yield* finishing(game, 'end', progress);
  return game;
}

/** The staffs play a game on to a break with nobody at the controls. */
export function finishGame(game: HoopsGame, until: SimTo, progress?: (game: HoopsGame) => void) {
  drive(finishing(game, until, progress));
}
/** `finishGame` a stretch at a time. */
export function* finishing(
  game: HoopsGame,
  until: SimTo,
  progress?: (game: HoopsGame) => void,
): GameJob<void> {
  game.sim(until);
  for (let n = 0; game.simming && !game.over && n < MAX_STRETCHES; n++) {
    const setup = game.begin(),
      result = yield { setup, ticks: [] };
    if (!result) throw Error('A stretch never reached a dead ball.');
    game.apply(setup, result);
    progress?.(game);
  }
}
