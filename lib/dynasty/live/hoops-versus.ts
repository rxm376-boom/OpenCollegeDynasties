// A basketball game two people play online (versus.ts): stretch after stretch through rollback,
// with a stop only where the game really stops.
//
// - **Ready.** Both people say they are in (or their time runs out) before the tip.
// - **Play runs on.** A dead ball that nobody stops for (a make, an out of bounds) goes straight
//   into the next stretch on both devices: there is no pause, only the rollback's own.
// - **Breaks.** A timeout, a media timeout, the half and overtime stop for both people, who make
//   their calls and subs on the break's sheet and say when they're done (or the break's time
//   runs out).
// - **Subs.** At a dead ball that lets anyone check in, a person stops the game for their subs
//   when a man of theirs fouled out, when they asked for the strip during play (an `ask:subs`
//   call, which the engine itself ignores), or when their staff only suggests and has a
//   suggestion.
// - Each person's choices at a stop are a list of commands, applied home first, through the
//   runner's own checks (hoops-game.ts).
// Everything ends up in the game's record (hoops-record.ts LiveRecord), the same on both devices.
import type { Input } from './core';
import * as H from './hoops';
import { HoopsLive } from './hoops-engine';
import { HoopsGame, type Break, type GameOptions } from './hoops-game';
import { Tape, recordOf, replay, type LiveRecord } from './hoops-record';
import { engineSim, type Sim } from './netplay';
import { packInputs } from './tape';
import type { Flow, Next, Stop } from './versus';

/** The call a person sends during play to stop at the next dead ball for their subs. */
export const ASK_SUBS = 'ask:subs';
/** Seconds a person has for each stop. */
export const SECONDS = {
  ready: 90,
  subs: 20,
  timeout: 30,
  media: 30,
  half: 60,
  overtime: 45,
} as const;
/** The most commands a person sends at one stop. */
const MOST = 40;

/** A command a person makes at a stop (hoops-game.ts Command, for their own school). */
export type Cmd =
  | { op: 'swap'; out: string; in: string }
  | { op: 'call'; call: string }
  | { op: 'help'; on: boolean }
  | { op: 'subs'; on: boolean }
  | { op: 'matchup'; defender: H.Spot5; takes: H.Spot5 }
  | { op: 'guard'; spot: H.Spot5; how: 'face' | 'sag' | 'normal' };
export type StopPart = { cmds: Cmd[] };

/** A versus game's record: the game's own, and whether both were in. */
export type VersusRecord = { game: LiveRecord; ready: boolean; stop: Omit<Stop, 'k'> | null };

export class HoopsFlow implements Flow {
  game: HoopsGame;
  readonly tapes: Record<string, Tape>;
  readonly engine = new HoopsLive();
  readonly sim: Sim<H.HoopsFrame, H.HoopsEvent>;
  private ready = false;
  private setup: H.StretchSetup | null = null;
  /** The stop the last stretch ended in, until it is resolved. */
  private after: Omit<Stop, 'k'> | null = null;
  /** The break the last stretch ended in, for the screen. */
  lastBreak: Break | null = null;
  /** People who left during a stretch: their staff takes over once it's done. */
  private leaving: string[] = [];
  /** This device's person's school: their choices at a stop show here at once (preview). */
  me = '';
  /** This person's commands at the stop under way, already shown on this game, and the game as
   *  it stood before them: put back before the stop resolves, so both devices apply every
   *  command in the same order. */
  private draft: Cmd[] = [];
  private before: Record<string, unknown> | null = null;

  constructor(readonly opts: GameOptions) {
    this.game = new HoopsGame(opts);
    this.tapes = Object.fromEntries(opts.people.map((p) => [p, new Tape(p)]));
    this.sim = engineSim(this.engine);
  }
  /** The flow for a record sent by the other device, played again to where it stands. */
  static from(opts: GameOptions, rec: unknown) {
    const r = rec as VersusRecord;
    if (!r || typeof r !== 'object' || !r.game) throw Error('Not a game record.');
    const f = new HoopsFlow(opts);
    f.game = replay(opts, r.game);
    for (const side of Object.keys(r.game.sides)) f.tapes[side] = Tape.from(r.game, f.game, side);
    f.ready = !!r.ready;
    f.after = r.stop ?? null;
    return f;
  }

  get people() {
    return this.game.people;
  }

  next(): Next {
    const game = this.game;
    if (!this.ready)
      return {
        stop: { kind: 'ready', needs: [...game.people], sealed: false, seconds: SECONDS.ready },
      };
    if (this.setup && !this.engine.result) return { stretch: this.sim, people: this.setup.people };
    if (this.after) return { stop: this.after };
    if (game.over) return { over: true };
    this.setup = game.begin();
    this.engine.start(this.setup);
    return { stretch: this.sim, people: this.setup.people };
  }

  ended(inputs: Record<string, Input[]>) {
    const game = this.game,
      setup = this.setup!,
      r = this.engine.result!;
    for (const side of setup.people) this.tapes[side]?.add(packInputs(inputs[side] ?? []));
    // a side nobody played this stretch (a sim, a person gone) has no inputs in it
    for (const [side, tape] of Object.entries(this.tapes))
      if (!setup.people.includes(side)) tape.add('');
    const asked = new Set(
      setup.people.filter((s) => (inputs[s] ?? []).some((i) => i.call === ASK_SUBS)),
    );
    const brk = game.apply(setup, r);
    this.setup = null;
    for (const s of this.leaving.splice(0)) game.leave(s);
    this.lastBreak = brk;
    if (brk && brk.kind === 'final') return;
    if (brk) {
      this.after = {
        kind: 'break',
        needs: [...game.people],
        sealed: false,
        seconds: SECONDS[brk.kind],
        info: brk,
      };
      return;
    }
    if (!game.subsOpen) return;
    const needs = game.people.filter(
      (p) =>
        asked.has(p) ||
        game.suggested.some(
          (s) => s.team === p && (s.why === 'fouled-out' || !game.autoSubs.includes(p)),
        ),
    );
    if (needs.length) this.after = { kind: 'subs', needs, sealed: false, seconds: SECONDS.subs };
  }

  resolve(stop: Stop, parts: Record<string, unknown>) {
    this.after = null;
    this.unshow();
    if (stop.kind === 'ready') {
      this.ready = true;
      return;
    }
    const game = this.game;
    for (const school of [game.home.school, game.away.school]) {
      const part = parts[school] as StopPart | undefined;
      for (const c of part?.cmds ?? []) apply(game, school, c);
    }
  }

  fallback(stop: Stop, school: string): StopPart {
    // a person out of time keeps what they had done on the sheet; a staff changes nothing a
    // person would (a foul-out gets its pick when play goes on)
    return { cmds: school === this.me ? [...this.draft] : [] };
  }

  /** A command of this person's at the stop under way, shown at once (the sheets read the game)
   *  and kept for their part. Returns what the game's own method does. */
  preview(c: Cmd) {
    if (!this.before) this.before = snapshot(this.game);
    this.draft.push(c);
    return apply(this.game, this.me, c);
  }
  /** This person's part at the stop: everything they did on the sheet. */
  part(): StopPart {
    return { cmds: [...this.draft] };
  }
  /** Puts the game back to before this person's preview. */
  private unshow() {
    if (this.before) restore(this.game, this.before);
    this.before = null;
    this.draft = [];
  }
  /** The stretch being played, for the screen. */
  get stretch() {
    return this.setup;
  }

  valid(stop: Stop, school: string, part: unknown): boolean {
    if (stop.kind === 'ready') return true;
    const p = part as StopPart | null;
    return (
      !!p &&
      typeof p === 'object' &&
      Array.isArray(p.cmds) &&
      p.cmds.length <= MOST &&
      p.cmds.every((c) => !!c && typeof c === 'object' && typeof c.op === 'string')
    );
  }

  forces() {
    return false;
  }

  leave(school: string) {
    if (this.setup) this.leaving.push(school);
    else this.game.leave(school);
  }

  /** The game so far: always at a stop, where every stretch is finished. */
  record(): VersusRecord {
    // the record is the game as both devices have it, never this person's preview
    if (this.before) {
      const shown = snapshot(this.game);
      restore(this.game, this.before);
      const r = this.record();
      restore(this.game, shown);
      return r;
    }
    return {
      game: recordOf(this.game, Object.values(this.tapes)),
      ready: this.ready,
      stop: this.after,
    };
  }
}

/** A person's command, through the runner's own checks (a record can do nothing a screen
 *  couldn't). */
function apply(game: HoopsGame, school: string, c: Cmd): unknown {
  switch (c.op) {
    case 'swap':
      return game.swap(school, c.out, c.in);
    case 'call':
      return game.call(school, c.call);
    case 'help':
      return game.help(school, c.on);
    case 'subs':
      return game.staffSubsFor(school, c.on);
    case 'matchup':
      return game.matchup(school, c.defender, c.takes);
    case 'guard':
      return game.guard(school, c.spot, c.how);
  }
}

/** What a game's play changes (its fixed teams and league aside), copied, and put back. */
const FIXED = new Set(['id', 'home', 'away', 'league']);
function snapshot(game: HoopsGame) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(game)) if (!FIXED.has(k)) out[k] = structuredClone(v);
  return out;
}
function restore(game: HoopsGame, kept: Record<string, unknown>) {
  Object.assign(game, structuredClone(kept));
}
