// A live football game: the match (football.ts) keeps the game, the live engine plays every snap.
// This file joins them: it builds each snap's setup from the match and the calls, runs the engine
// tick by tick with the people's inputs, applies the result to the match and keeps every snap's
// setup and inputs, so any snap can be played again exactly for a replay or a highlight.
//
// A whole game is kept the same way (`GameRecord`): the coin toss, each snap's calls with each
// person's inputs and the choice on a flag a person owned, their timeouts and any part handed to
// the staffs. One person plays against the computer; two play each other online (versus.ts), and
// the record is the same shape. A game quit part way keeps nothing: it is played fresh next time.
// Everything else (the other sideline's calls, its timeouts, every bounce) follows from the match
// and the record, so `replayGame` plays the same game again from the scheduled matchup: that is
// how a game played on the screen goes into the season, and how a league takes a member's game
// without trusting the score their device shows.
// Nothing here draws or reads a device; the screen (components/dynasty/live/) does that.
import { FOUL_RULE, type ClockStart, type Foul } from './football';
import * as FV from './football-value';
import * as FB from '../football';
import { livePlay, liveCall, playsFor, callsFor, playOf } from '../playbook';
import { alignAgainst, DEFENSE_CALLS, FORMATIONS } from '../plays';
import { SPECIAL } from '../plays/special';
import { FIELD } from '../broadcast';
import { seeded } from '../engine';
import type { Input } from './core';
import type { HostSport, HostStretch, Job } from './live-link';
import { packInputs, rest, tickLists, unpackInputs } from './tape';
import { FootballLive, LONGEST_SNAP } from './football-engine';
import {
  type Alignment,
  type Frame,
  type LiveEvent,
  type SnapResult,
  type SnapSetup,
} from './football';
type PlayEvent = FB.PlayEvent;

/** A foul whose penalty takes the down from the offense (an illegal forward pass, grounding). */
const lossOfDown = (foul: string) => foul in FOUL_RULE && FOUL_RULE[foul as Foul].lossOfDown;

export type Calls = { offense: string; defense: string };

/** A snap to play out to its end: from its setup, each tick with the people's inputs for it
 *  (none once the list runs out), on this device or on the live worker (live-link.ts). */
export type SnapJob = Job<SnapSetup>;
/** What a game keeps of a snap played out (`LiveFootballGame.ran`): each tick's inputs, the
 *  ticks before the snap (`presnapTicks`), and from the worker the engine as the snap ended (on
 *  this device the game's own engine is already there). */
export type SnapEnd = { inputs: Input[][]; presnap: number; state?: unknown };
/** A step of a game played a snap at a time (`simming`, `replaying`): a snap to play out, which
 *  the driver hands back played, or nothing between steps. */
export type GameJob = Generator<SnapJob | undefined, void, SnapEnd | null | undefined>;

/** One tick of a snap with these inputs (already stamped for the tick they play), kept on `end`:
 *  the inputs, and a tick in the huddle or at the line counted before the snap. */
export function stepSnap(e: FootballLive, inputs: Input[], end: SnapEnd) {
  e.step(inputs);
  end.inputs.push(inputs);
  // (the huddle is in the seconds to the line, `line`: only the time at it is the offense's)
  if (e.now.phase === 'set') end.presnap++;
}
/** Plays a started snap out to its end: each tick with the job's inputs for it, stamped for the
 *  tick. Throws on a snap that never ends. */
export function playSnap(e: FootballLive, job: SnapJob, end: SnapEnd = { inputs: [], presnap: 0 }) {
  for (let n = 0; !e.result; n++) {
    if (n >= MAX_SNAP_TICKS)
      throw Error(job.record ? 'That game record is not valid.' : 'A snap did not end.');
    const tick = e.now.tick + 1;
    stepSnap(
      e,
      (job.ticks[n] ?? []).map((i) => ({ ...i, tick })),
      end,
    );
  }
  return end;
}
/** A snap on the live worker: the same engine, played tick by tick or out to its end. */
function hostSnap(setup: SnapSetup): HostStretch<Frame, LiveEvent, SnapEnd> {
  const e = new FootballLive(),
    end: SnapEnd = { inputs: [], presnap: 0 };
  e.start(setup);
  return {
    get now() {
      return e.now;
    },
    get done() {
      return !!e.result;
    },
    step(inputs) {
      const tick = e.now.tick + 1;
      stepSnap(
        e,
        inputs.map((i) => ({ ...i, tick })),
        end,
      );
      return e.events;
    },
    playOut: (job) => void playSnap(e, job as SnapJob, end),
    end: () => (e.result ? { ...end, state: e.save() } : null),
  };
}
/** Football's warm-up on the live worker: the staffs' worth of the next snap's downs
 *  (`LiveFootballGame.nextSeen`), then the practice snaps (`practiceSetups`), the first `first`
 *  of them before the page goes on. */
export type FootballWarm = {
  seen: [FV.SideSeen, FV.SideSeen][];
  practice: SnapSetup[];
  first: number;
};
function* warming(job: FootballWarm) {
  for (const [a, b] of job.seen) while (!FV.warmWorth(a, b)) yield;
  for (let i = 0; i < job.practice.length; i++) {
    if (i === job.first) yield 'ready';
    const e = new FootballLive();
    e.start(job.practice[i]);
    for (let n = 0; !e.result && n <= LONGEST_SNAP; n++) {
      e.step([]);
      yield;
    }
  }
}
/** Football as the live worker plays it (football-worker.ts). */
export const footballHost: HostSport<Frame, LiveEvent, SnapEnd, FootballWarm> = {
  begin: (setup) => hostSnap(setup as SnapSetup),
  warm: (job) => warming(job),
};

/** One snap as it was played: enough to play it again tick for tick. */
export type SnapRecord = {
  setup: SnapSetup;
  /** The people's inputs, one list a tick from the first tick after the start. */
  inputs: Input[][];
  kind: FB.LiveKind;
  result: SnapResult | null;
  /** The match's event for the snap once it is applied. */
  event: FB.PlayEvent | null;
  /** Where the ball ended across the field, for the next snap's hash. */
  endZ: number;
  /** Where the ball ended past its whole yard, for the next snap of the series (`SnapSetup.mark`). */
  endMark: number;
  /** A flag on the snap was taken (enforced or accepted); false when it was declined. */
  took?: boolean;
  /** The 10-second runoff a flag offered was taken. */
  runoff?: boolean;
  /** The fouling school called a timeout to keep the ten seconds the runoff would take. */
  saved?: boolean;
  /** A foul on a try that scored, taken on the kickoff with the points kept. */
  onKick?: boolean;
  /** Each person's call on the snap, for the people on the field. */
  calls?: Record<string, string>;
  /** The person handed this snap to their school's staff. */
  staffTakeover?: string;
};

/**
 * The coin toss: the call (heads or tails), what the winner took, and the goal if they deferred.
 * The person calls it against the computer; online the visitors call it. A winning person picks;
 * a losing person against the computer receives (its captain defers), online the winner picks.
 */
export type Toss = { heads: boolean; pick?: 'receive' | 'kick' | 'defer'; left?: boolean };
/** One thing the people did, in the order they did it. */
export type PersonnelUnit = 'offense' | 'defense' | 'special';
type PersonnelPick = { school: string; unit: PersonnelUnit; spot: string; player: string };
type PersonnelEntry = SnapSetup['lineups'][string][number] & {
  alignment: Alignment;
  energy: number;
};
const personnelUnits: readonly PersonnelUnit[] = ['offense', 'defense', 'special'];
const personnelPositions = Object.fromEntries(
  (
    [
      ['offense', FORMATIONS],
      ['defense', DEFENSE_CALLS],
      ['special', Object.values(SPECIAL)],
    ] as const
  ).map(([unit, forms]) => [
    unit,
    new Set(
      forms.flatMap(({ players }) => players.map(({ spot, position }) => `${spot}:${position}`)),
    ),
  ]),
) as Record<PersonnelUnit, Set<string>>;
export type Step =
  | { personnel: PersonnelPick }
  /** A snap: each person on the field's call and inputs (tape.ts), and the choices on a flag a
   *  person owned: to take it, and to take the 10-second runoff with it; and the fouling
   *  person's timeout to keep the seconds a runoff taken on them would take. */
  | {
      calls: Record<string, string>;
      inputs: Record<string, string>;
      accept?: boolean;
      runoff?: boolean;
      save?: boolean;
      kick?: boolean;
      staffTakeover?: string;
    }
  /** A school's timeout before the next snap. */
  | { timeout: string }
  /** A person left the game: from the next snap their staff plays their school. */
  | { leave: string }
  | { staff: string; on: boolean; prepared?: true }
  /** The rest of the half or of the game handed to the staffs. */
  | { sim: 'half' | 'end' }
  /** Before an overtime period's first snap: the visitors' call of its toss (the first period's,
   *  when a person has the visitors) and the order the side with the choice took. */
  | OtChoice;
/** An overtime period's toss and choice as the people made them (`LiveFootballGame.overtime`). */
export type OtChoice = { overtime: 'offense' | 'defense'; heads?: boolean };
/** A whole live game as the people played it. */
export type GameRecord = { toss: Toss | null; steps: Step[]; quarterSeconds?: 300 | 900 };

/** The play clock a snap starts with. */
export const PLAY_CLOCK = FB.PLAY_CLOCK;
/** The most a record may hold: a game's steps, and ticks a snap (the engine's own bound on a snap,
 *  so any snap a device plays fits). */
const MAX_STEPS = 1500,
  MAX_SNAP_TICKS = LONGEST_SNAP;

/** The way a team attacks (`FB.attackOf`). */
export const attackOf = FB.attackOf;

/** Up to four plays from the same formation as the call, for audibles at the line. */
export function audiblesFor(system: string, call: string, most = 4) {
  const play = playOf(call);
  if (!play || play.kind === 'special') return [];
  return playsFor(system)
    .filter((p) => p.formationId === play.formationId && p.id !== play.id && livePlay(p.id))
    .sort((a, b) => (b.systems[system] ?? 0) - (a.systems[system] ?? 0))
    .slice(0, most)
    .map((p) => p.id);
}

/** Whether a play is in a system's book (what its call sheet offers). */
const inBook = (system: string, call: string) =>
  !!livePlay(call) && playsFor(system).some((p) => p.id === call);
const inDefenseBook = (system: string, call: string) =>
  !!liveCall(call) && callsFor(system).some((c) => c.id === call);

/**
 * Whether a call fits the side and the moment: a kicking or return unit on a kickoff, the kick or a
 * two-point play on a try (only two-point from the second overtime), a play or a kick on offense,
 * and on defense the unit for the kick it faces or a call. A play or a defensive call must be in
 * the school's own book, the one its call sheet offers.
 */
export function callFits(m: FB.Match, offense: boolean, call: string, facing = '') {
  const units = FB.LIVE_UNITS as Record<string, readonly string[]>;
  if (m.phase === 'kickoff') return units[offense ? 'kickoff' : 'receive'].includes(call);
  const { offense: o, defense: d } = FB.liveSides(m);
  if (offense) {
    const book = m.teams[o].plan.offense;
    if (m.phase === 'try') {
      if (call === 'extra-point') return m.otRound < 2;
      return inBook(book, call);
    }
    return FB.PUNTS.includes(call) || FB.PLACE_KICKS.includes(call) || inBook(book, call);
  }
  const kind = FB.liveKind(m, facing);
  if (kind === 'punt') return units['punt-return'].includes(call);
  if (kind === 'field-goal' || kind === 'extra-point')
    return units['field-goal-block'].includes(call);
  return inDefenseBook(m.teams[d].plan.defense, call);
}

/**
 * How the clock goes on after the snap as it is applied: a foul taken starts it on the ready
 * signal, unless the play itself stopped it till the snap (an incompletion, a score, a change of
 * possession); a foul before the snap leaves it as it stood.
 */
function clockAfter(c: ClockStart, took: boolean, wasRunning: boolean) {
  if (c === 'as-was') return wasRunning ? 'ready' : 'snap';
  if (!took || c === 'snap') return c;
  return 'ready';
}

/**
 * Whether a defense could send out a call for the next snap before it knows what the offense
 * will do: a call of its own book, or a return or block unit for a kick (online, both sides call
 * at once). On a kickoff it is the receiving units.
 */
export function defenseMayCall(m: FB.Match, call: string) {
  if (m.phase === 'kickoff') return callFits(m, false, call);
  const units = FB.LIVE_UNITS as Record<string, readonly string[]>,
    { defense } = FB.liveSides(m);
  return (
    units['punt-return'].includes(call) ||
    units['field-goal-block'].includes(call) ||
    inDefenseBook(m.teams[defense].plan.defense, call)
  );
}

/**
 * The practice snaps played behind the pregame (`practiceSetups`): each kind of play (a dropback,
 * a run, an option and a run-pass option, a screen, play action, a scramble's boot, the deep
 * shots) against the fronts and coverages that bring out each kind of defense (man, zone, the
 * blitz), and every kick: [kind, offense call, defense call]. In the order the game is likely to
 * need them, since a kind of play whose code has not run yet costs several frames the first time
 * it does: the first two (a dropback, which runs the passer's reads and most of the engine, and
 * the kickoff that opens every game) behind the loading spinner, then a run and the try after a
 * touchdown, and so on.
 */
const PRACTICE: [FB.LiveKind, string, string][] = [
  ['scrimmage', 'gun-doubles--stick', 'over--cover-1'],
  ['kickoff', 'kickoff', 'return-middle'],
  ['scrimmage', 'gun-trips-te--inside-zone', 'over--two-man'],
  ['extra-point', 'extra-point', 'fg-block-middle'],
  ['scrimmage', 'pistol-doubles--rpo-slant', 'nickel-under--safety-insert'],
  ['punt', 'punt', 'punt-return'],
  ['scrimmage', 'gun-trips--tunnel', 'bear--zero'],
  ['field-goal', 'field-goal', 'fg-block-middle'],
  ['scrimmage', 'gun-y-off--rpo-bubble', 'tite--double-a-fire'],
  ['scrimmage', 'gun-bunch-te--pa-flood', 'under--cover-3-spy'],
  ['scrimmage', 'i-form-pro--counter', 'dime--boundary-cat'],
  ['scrimmage', 'empty-quads--qb-power', 'stack-nickel--cat'],
  ['scrimmage', 'pistol-wing--four-verts', 'over--two-man'],
  ['scrimmage', 'split-backs--post-wheel', 'tite--double-a-fire'],
  ['scrimmage', 'singleback-trips--dagger', 'bear--zero'],
  ['scrimmage', 'gun-doubles-te--shallow', 'nickel-under--safety-insert'],
];

export class LiveFootballGame {
  readonly engine = new FootballLive();
  readonly snaps: SnapRecord[] = [];
  /** Everything the person did, for playing the game again. */
  readonly record: GameRecord = { toss: null, steps: [] };
  /** The game tick: each snap starts where the last one ended. */
  tick = 0;
  private current: SnapRecord | null = null;
  private presnapTicks = 0;
  /** Where the home team attacks in the first quarter: the goal the toss gave it (the match's
   *  own, `FB.Match.homeFirst`, which its staffs read the wind by). */
  get homeFirst(): 1 | -1 {
    return this.m.homeFirst;
  }
  set homeFirst(v: 1 | -1) {
    this.m.homeFirst = v;
  }
  /** The next snap's clock decisions are made and the other sideline's offense call is in. */
  private prepared: { offense?: string } | null = null;
  /** Both staffs are playing (a sim to halftime or the end): nobody is at the controls. */
  private staffOnly = false;
  private staff: string | null = null;

  get autopilot() {
    return this.staff !== null;
  }

  setAutopilot(school: string, on: boolean) {
    if (this.people.length !== 1 || !this.people.includes(school) || on === this.autopilot) return;
    if (!on && this.current) return;
    const prepared = this.prepared !== null;
    this.staff = on ? school : null;
    this.prepared = null;
    if (this.current) this.current.staffTakeover = school;
    else this.record.steps.push({ staff: school, on, ...(prepared ? { prepared: true } : {}) });
  }
  /** The last overtime period whose toss and choice are in. */
  private otDone = 0;

  /** The schools people play: one against the computer, both online. A person who leaves goes. */
  readonly people: string[];

  constructor(
    readonly m: FB.Match,
    people: string[],
    /** Each player's jersey number. */
    readonly numberOf: (id: string) => number,
    quarterSeconds: 300 | 900 = m.liveQuarter ?? FB.LIVE_QUARTER_SECONDS,
  ) {
    FB.playsLive(m, quarterSeconds);
    this.record.quarterSeconds = quarterSeconds;
    this.people = [...people];
  }

  get snap() {
    return this.current;
  }
  /** The schools people play right now. */
  private get playing() {
    return this.staffOnly
      ? []
      : this.staff
        ? this.people.filter((s) => s !== this.staff)
        : this.people;
  }
  /** What the next snap needs before it can start: the offense's and defense's calls. */
  sides() {
    return FB.liveSides(this.m);
  }
  /** The people on the field for the next snap. */
  peopleOn() {
    const { offense, defense } = this.sides();
    return this.playing.filter((p) => p === offense || p === defense);
  }
  /** The person on the field for the next snap, if any (the first, online). */
  personOn() {
    return this.peopleOn()[0] ?? null;
  }
  /** A person left: from the next snap their school's staff plays it. */
  leave(school: string) {
    if (this.current) throw Error('A snap is under way.');
    const at = this.people.indexOf(school);
    if (at < 0) throw Error('That school has no one playing it.');
    this.people.splice(at, 1);
    if (this.staff === school) this.staff = null;
    this.prepared = null;
    this.record.steps.push({ leave: school });
  }
  /** The staff's calls for a side a person doesn't play. */
  staffOffense() {
    return FB.liveStaffOffense(this.m, String(this.snaps.length));
  }
  staffDefense(offenseCall: string) {
    return FB.liveStaffDefense(this.m, offenseCall, String(this.snaps.length));
  }

  /** Whether calling heads (or tails) wins the toss. */
  tossWon(heads: boolean) {
    return seeded(this.m.seed + ':live-toss')() < 0.5 === heads;
  }
  /** Who calls the coin toss: the person, or online the visitors. */
  get tossCaller() {
    return this.people.length > 1 ? this.m.away : (this.people[0] ?? null);
  }
  /** Who picks after the toss: the winner when a person has that school, else nobody (the other
   *  captain defers). */
  tossPicker(heads: boolean) {
    const caller = this.tossCaller;
    if (!caller) return null;
    const winner = this.tossWon(heads)
      ? caller
      : caller === this.m.home
        ? this.m.away
        : this.m.home;
    return this.people.includes(winner) ? winner : null;
  }
  /**
   * The coin toss. The winner receives, kicks, or defers and picks the goal their team defends
   * first; a computer captain who wins defers, so the person receives. Only a deferral keeps
   * the winner's choice for the second half: after receive or kick the loser has it, and
   * receives.
   */
  toss(t: Toss) {
    const m = this.m,
      caller = this.tossCaller;
    if (this.record.toss || this.snaps.length || !caller) throw Error('The toss is over.');
    const won = this.tossWon(t.heads),
      winner = won ? caller : caller === m.home ? m.away : m.home,
      picker = this.tossPicker(t.heads);
    if (picker && !t.pick) throw Error('Choose to receive, kick or defer.');
    if (!picker && (t.pick || t.left !== undefined)) throw Error('The other captain chooses.');
    const loser = winner === m.home ? m.away : m.home,
      receiver = !picker || t.pick === 'receive' ? (picker ? winner : loser) : loser;
    m.openingReceiver = receiver;
    // the second half's choice is the other captain's unless the winner deferred it; a winner
    // who chose to kick gave it to the loser, who takes the ball again
    m.halfReceiver = picker && t.pick === 'kick' ? loser : receiver === m.home ? m.away : m.home;
    m.possession = receiver;
    m.kickTeam = m.halfReceiver;
    if (picker && t.pick === 'defer') this.homeFirst = !!t.left === (picker === m.home) ? 1 : -1;
    this.record.toss = { ...t };
    this.recordPersonnel();
    return { won, receiver };
  }

  /** Whether calling heads (or tails) wins the overtime toss. */
  otWon(heads: boolean) {
    return seeded(this.m.seed + ':live-ot-toss')() < 0.5 === heads;
  }
  /** Who calls the overtime toss: before the first period, the visitors when a person has them. */
  get otCaller() {
    const m = this.m;
    return this.otOpen && m.otRound === 1 && this.playing.includes(m.away) ? m.away : null;
  }
  /** Who chooses offense or defense first this overtime period, when a person has that school:
   *  after the call `heads` the visitors made, if they made it. */
  otPicker(heads?: boolean) {
    const m = this.m;
    if (!this.otOpen) return null;
    const won =
        heads !== undefined && this.otCaller ? (this.otWon(heads) ? m.away : m.home) : m.otToss!,
      chooser = FB.otChooser({ ...m, otToss: won });
    return this.playing.includes(chooser) ? chooser : null;
  }
  /** An overtime period that has not had its first snap or its toss and choice. */
  private get otOpen() {
    const m = this.m;
    return (
      m.otRound > 0 &&
      this.otDone < m.otRound &&
      m.otPossessions === 0 &&
      m.phase !== 'final' &&
      !this.current
    );
  }
  /** A person has the overtime toss to call or the choice to make before the next snap. */
  get otPending() {
    return !!this.otCaller || !!this.otPicker();
  }
  /**
   * The overtime toss and choice: the visitors' call before the first period (when a person has
   * them), then offense or defense first for the side with the choice (when a person has it; a
   * staff takes defense). Returns the school that has the ball first.
   */
  overtime(c: { heads?: boolean; pick?: 'offense' | 'defense' }) {
    const m = this.m,
      caller = this.otCaller;
    if (!this.otPending) throw Error('No overtime choice now.');
    if (!caller !== (c.heads === undefined)) throw Error('The visitors call the overtime toss.');
    const picker = this.otPicker(c.heads);
    if (!picker !== (c.pick === undefined)) throw Error('Choose offense or defense.');
    const won = caller ? (this.otWon(c.heads!) ? m.away : m.home) : m.otToss;
    FB.overtimeChoice(m, c.pick ?? 'defense', won);
    this.otDone = m.otRound;
    this.prepared = null;
    this.record.steps.push({
      overtime: c.pick ?? 'defense',
      ...(c.heads !== undefined ? { heads: c.heads } : {}),
    });
    return m.otFirst;
  }

  /**
   * Before the next snap's calls, once: the staffs manage the clock, and when the person is on
   * defense the other sideline's offense is called (they see it line up before they call).
   */
  prepare() {
    if (this.prepared) return this.prepared;
    const m = this.m;
    if (m.phase === 'final') throw Error('The game is over.');
    FB.liveStaffTimeouts(m, this.playing);
    const { offense, defense } = this.sides();
    this.prepared =
      this.playing.includes(defense) && !this.playing.includes(offense)
        ? { offense: this.staffOffense() }
        : {};
    return this.prepared;
  }
  /**
   * The worth of every down that the next snap's staffs will reckon with (each staff's, from
   * what it has seen today), worked out a slice a call (`FV.warmWorth`: a round of settling,
   * a couple of milliseconds) so that none of it lands on a single frame: called between snaps,
   * a frame at a time, it is ready when the snap is set (`FV.worthOf` keeps them). True once
   * both are.
   */
  warmNext() {
    if (this.m.phase === 'final' || this.current) return true;
    // a slice of the work a call (one a frame), so no frame carries all of it
    for (const [a, b] of this.nextSeen()) if (!FV.warmWorth(a, b)) return false;
    return true;
  }
  /** What each sideline of the next snap has seen today of itself and of the other (`FV.worthOf`
   *  works each staff's worth out from it): the offense's, then the defense's. */
  nextSeen(): [FV.SideSeen, FV.SideSeen][] {
    const m = this.m,
      { offense, defense } = FB.liveSides(m);
    return [
      [FB.seenOf(m, offense), FB.seenOf(m, defense)],
      [FB.seenOf(m, defense), FB.seenOf(m, offense)],
    ];
  }
  /**
   * The practice snaps (`PRACTICE`) with today's two sides, for the live worker to play on an
   * engine of its own (`footballHost.warm`) so the live engine's code is compiled before the
   * first real snap: a browser compiles a piece of code the first times it runs, and that work
   * would land on the ticks of the first snap to use it. Nothing of the game is touched.
   */
  practiceSetups(): SnapSetup[] {
    return PRACTICE.map(([kind, offense, defense]) => {
      const setup = this.setup({ offense, defense }, { kind });
      return { ...setup, seed: `${setup.seed}:practice`, people: [] };
    });
  }
  /** Whether a person (the one on the field, by default) can call a timeout before the next
   *  snap: in any dead ball (before a try or a kickoff too), never two of theirs in one. */
  canTimeout(school = this.personOn()) {
    return (
      !this.current &&
      !!school &&
      this.peopleOn().includes(school) &&
      FB.canCallTimeout(this.m, school)
    );
  }
  /** A person's timeout before the next snap. */
  timeout(school = this.personOn()) {
    this.prepare();
    if (!school || !this.canTimeout(school)) throw Error('No timeout is available.');
    FB.timeout(this.m, school);
    this.prepared = null;
    this.record.steps.push({ timeout: school });
  }

  /**
   * Starts the next snap from the calls of the people on the field (none when nobody is): a side
   * nobody plays is its staff's call, and a staff ices a person's kick to tie or win late with a
   * timeout.
   */
  play(calls: Record<string, string> = {}): SnapSetup {
    const m = this.m;
    if (this.current) throw Error('A snap is under way.');
    if (this.otPending) throw Error('The overtime toss comes first.');
    const ready = this.prepare(),
      { offense, defense } = this.sides(),
      on = this.peopleOn(),
      mine = (school: string) => {
        const call = calls[school] ?? '';
        if (typeof call !== 'string') throw Error('No call');
        return call;
      };
    for (const school of Object.keys(calls))
      if (!on.includes(school)) throw Error(`${school} isn't on the field.`);
    const o = on.includes(offense)
      ? mine(offense)
      : on.includes(defense)
        ? ready.offense!
        : this.staffOffense();
    if (on.includes(offense) && !callFits(m, true, o))
      throw Error(`${o || 'No call'} can't be called now.`);
    const d = on.includes(defense) ? mine(defense) : this.staffDefense(o);
    if (on.includes(defense) && !callFits(m, false, d, o))
      throw Error(`${d || 'No call'} can't be called now.`);
    const both: Calls = { offense: o, defense: d };
    const iced =
      on.includes(offense) &&
      !on.includes(defense) &&
      FB.liveKind(m, o) === 'field-goal' &&
      FB.canCallTimeout(m, defense) &&
      FB.staffIces(m, defense);
    if (iced) FB.timeout(m, defense);
    const setup = this.setup(both, { iced });
    this.begin(setup);
    if (on.length || (this.autopilot && !this.staffOnly))
      this.current!.calls = Object.fromEntries(on.map((p) => [p, p === offense ? o : d]));
    return setup;
  }

  /** Where across the field the next snap comes from: a down from scrimmage (a punt or a field
   *  goal too) where the last play ended, between the hashes (NCAA); a free kick, a try, and the
   *  game's first snap from the middle. */
  private nextHash() {
    const last = this.snaps[this.snaps.length - 1];
    return this.m.phase !== 'scrimmage' || !last
      ? 0
      : Math.max(-FIELD.hash, Math.min(FIELD.hash, last.endZ));
  }
  /** The snap's setup from the match and both calls. */
  setup(calls: Calls, o: { iced?: boolean; kind?: FB.LiveKind } = {}): SnapSetup {
    const m = this.m,
      { offense, defense } = FB.liveSides(m),
      kind = o.kind ?? FB.liveKind(m, calls.offense),
      spot = FB.liveSpot(m),
      last = this.snaps[this.snaps.length - 1],
      kick = kind !== 'scrimmage' && kind !== 'two-point',
      hash = this.nextHash(),
      // the same side keeping the ball on the same series of downs: the inches the last down
      // left it at carry on; any new possession or kick starts from the whole yard
      series =
        !kick &&
        m.phase === 'scrimmage' &&
        !!last &&
        last.kind === 'scrimmage' &&
        last.setup.offense === offense &&
        last.event?.afterPossession === offense,
      // (a walk-off after the last play to the inch, `FB.Match.mark`, puts it there)
      mark = !kick && m.mark !== undefined ? m.mark : series ? last!.endMark : 0,
      // the chains: set ten yards from the ball itself as a series starts, where they were
      // for the rest of it
      line = m.down === 1 ? mark : series ? last!.setup.line : 0,
      lineups = kick
        ? this.unitLineups(offense, defense, calls)
        : this.playLineups(offense, defense, calls);
    const play = kick ? null : livePlay(calls.offense);
    return {
      kind,
      tick: this.tick,
      seed: m.seed + ':live:' + this.snaps.length,
      offense,
      defense,
      home: m.home,
      score: { [m.home]: m.homeScore, [m.away]: m.awayScore },
      quarter: m.quarter,
      n: m.events.length + 1,
      spot,
      mark,
      line,
      ...(!kick && m.halving?.on === defense ? { halving: m.halving.n } : {}),
      hash,
      attack: attackOf(m, offense, this.homeFirst),
      down: m.phase === 'scrimmage' ? m.down : 1,
      distance: m.phase === 'scrimmage' ? m.distance : m.phase === 'try' ? 3 : 10,
      clock: m.clock,
      // (on the 25-second clock, what is left of it by the time the offense is at the line)
      playClock: FB.lineClock(
        m,
        kick || this.playing.includes(offense) ? FB.HUDDLE : FB.staffBetween(m, offense).line,
      ),
      // a person's offense huddles; a staff's as long as its tempo lets it (`line`)
      ...(kick
        ? {}
        : {
            huddle: this.playing.includes(offense) ? FB.HUDDLE : FB.staffBetween(m, offense).line,
          }),
      offensePlay: calls.offense,
      defensePlay: calls.defense,
      // a person gets four to pick from; the staff checks to anything in its book from the set
      ...(play
        ? {
            audibles: audiblesFor(
              m.teams[offense].plan.offense,
              calls.offense,
              this.playing.includes(offense) ? 4 : Infinity,
            ),
          }
        : {}),
      ...(o.iced ? { iced: true } : {}),
      lineups,
      drivesLeft: FB.drivesToAnswer(m),
      people: this.playing.filter((p) => p === offense || p === defense),
      weather: m.weather,
      noise: FB.crowdNoiseFor(m, offense),
      seen: {
        [offense]: { own: FB.seenOf(m, offense), them: FB.seenOf(m, defense) },
        [defense]: { own: FB.seenOf(m, defense), them: FB.seenOf(m, offense) },
      },
      clockWants: {
        [offense]: FB.staffClockWant(m, offense),
        [defense]: FB.staffClockWant(m, defense),
      },
    };
  }
  private readonly assignments = new Map<string, Map<string, string>>();
  private deferredPicks: PersonnelPick[] = [];

  personnelUnit(school: string) {
    const snap = this.current;
    const sides = snap?.setup ?? this.sides();
    return (
      snap ? SPECIAL[snap.setup.offensePlay] : this.m.phase === 'kickoff' || this.m.phase === 'try'
    )
      ? 'special'
      : sides.offense === school
        ? 'offense'
        : 'defense';
  }

  personnelSpecialCall(school: string) {
    const snap = this.current;
    const call = snap?.setup.offense === school ? snap.setup.offensePlay : snap?.setup.defensePlay;
    if (call && SPECIAL[call]) return call;
    if (this.m.phase === 'try')
      return this.sides().offense === school ? 'field-goal' : 'fg-block-middle';
    return this.sides().offense === school ? 'kickoff' : 'return-middle';
  }

  private personnelSpots(school: string, unit: PersonnelUnit, special?: string) {
    if (unit === 'special')
      return (SPECIAL[special ?? this.personnelSpecialCall(school)] ?? SPECIAL.kickoff).players;
    const setup = this.current?.setup;
    const playing = setup && !SPECIAL[setup.offensePlay];
    const formation = livePlay(playing ? setup.offensePlay : 'gun-doubles--stick')!.formation;
    return unit === 'offense'
      ? formation.players
      : alignAgainst(liveCall(playing ? setup.defensePlay : 'over--cover-1')!, formation);
  }
  personnelLineup(school: string, unit: PersonnelUnit, special?: string): PersonnelEntry[] {
    const spots = this.personnelSpots(school, unit, special);
    const projected = new Map(this.assignments.get(unit + school));
    for (const pick of this.deferredPicks)
      if (pick.school === school && pick.unit === unit) this.assignSpot(projected, pick);
    return FB.liveLineup(this.m, school, spots, this.numberOf, projected).map((entry, i) => ({
      ...entry,
      alignment: spots[i],
    }));
  }

  personnelView(
    school: string,
    unit: PersonnelUnit,
    special?: string,
  ): (PersonnelEntry & { pending?: PersonnelEntry })[] {
    const projected = this.personnelLineup(school, unit, special);
    const snap = this.current;
    if (
      !snap ||
      unit !== this.personnelUnit(school) ||
      (unit === 'special' && special && special !== this.personnelSpecialCall(school))
    )
      return projected;
    return projected.map((entry) => {
      const active = snap.setup.lineups[school]?.find((p) => p.spot === entry.spot);
      if (!active || active.athlete.id === entry.athlete.id) return entry;
      return { ...entry, ...active, energy: active.energy ?? entry.energy, pending: entry };
    });
  }
  /** A substitution follows this spot in formations using the same roster position. */
  setPersonnel(pick: PersonnelPick) {
    const { school, unit, spot, player } = pick;
    if (
      !this.people.includes(school) ||
      this.m.phase === 'final' ||
      !personnelUnits.includes(unit) ||
      this.m.ejected.includes(player)
    )
      return false;
    const athlete = this.m.teams[school].players.find((p) => p.id === player);
    if (!athlete || !personnelPositions[unit].has(`${spot}:${athlete.position}`)) return false;
    // Save a live request after this snap's inputs, when its ejections are known.
    this.deferredPicks.push({ ...pick });
    if (!this.current && this.record.toss) this.recordPersonnel();
    return true;
  }
  private assignSpot(assignments: Map<string, string>, pick: PersonnelPick) {
    for (const [slot, id] of assignments) if (id === pick.player) assignments.delete(slot);
    assignments.set(pick.spot, pick.player);
  }
  private recordPersonnel() {
    for (const personnel of this.deferredPicks) {
      if (this.m.phase === 'final' || this.m.ejected.includes(personnel.player)) continue;
      const key = personnel.unit + personnel.school;
      const assignments = this.assignments.get(key) ?? new Map<string, string>();
      this.assignSpot(assignments, personnel);
      this.assignments.set(key, assignments);
      this.record.steps.push({ personnel });
    }
    this.deferredPicks = [];
  }

  private playLineups(offense: string, defense: string, calls: Calls) {
    const play = livePlay(calls.offense),
      call = liveCall(calls.defense);
    if (!play) throw Error(`No play ${calls.offense}`);
    if (!call) throw Error(`No defensive call ${calls.defense}`);
    return {
      [offense]: FB.liveLineup(
        this.m,
        offense,
        play.formation.players,
        this.numberOf,
        this.assignments.get('offense' + offense),
      ),
      [defense]: FB.liveLineup(
        this.m,
        defense,
        alignAgainst(call, play.formation),
        this.numberOf,
        this.assignments.get('defense' + defense),
      ),
    };
  }
  private unitLineups(offense: string, defense: string, calls: Calls) {
    const kicking = SPECIAL[calls.offense],
      receiving = SPECIAL[calls.defense];
    if (!kicking) throw Error(`No unit ${calls.offense}`);
    if (!receiving) throw Error(`No unit ${calls.defense}`);
    return {
      [offense]: FB.liveLineup(
        this.m,
        offense,
        kicking.players,
        this.numberOf,
        this.assignments.get('special' + offense),
      ),
      [defense]: FB.liveLineup(
        this.m,
        defense,
        receiving.players,
        this.numberOf,
        this.assignments.get('special' + defense),
      ),
    };
  }

  /** Starts a snap. */
  begin(setup: SnapSetup) {
    this.engine.start(setup);
    this.presnapTicks = 0;
    this.prepared = null;
    this.current = {
      setup,
      inputs: [],
      kind: setup.kind as FB.LiveKind,
      result: null,
      event: null,
      endZ: 0,
      endMark: 0,
    };
    this.snaps.push(this.current);
    return this.engine.now;
  }
  /** The snap under way as it stands, to come back to (online play's rewind, netplay.ts). */
  saveSnap() {
    return {
      engine: this.engine.save(),
      inputs: this.current?.inputs.length ?? 0,
      presnap: this.presnapTicks,
    };
  }
  restoreSnap(state: unknown) {
    const s = state as ReturnType<LiveFootballGame['saveSnap']>;
    this.engine.restore(s.engine);
    if (this.current) this.current.inputs.length = s.inputs;
    this.presnapTicks = s.presnap;
  }
  /** Plays one tick with the people's inputs for it. */
  step(inputs: Input[]): { frame: Frame; events: LiveEvent[] } {
    const e = this.engine;
    if (!this.current || e.result) return { frame: e.now, events: [] };
    const end: SnapEnd = { inputs: [], presnap: 0 };
    stepSnap(e, inputs, end);
    this.ran(end);
    return { frame: e.now, events: e.events };
  }
  /** The snap under way played on (here, or out to its end on the live worker): its ticks'
   *  inputs kept, its time at the line counted, and the worker's engine as it ended taken. */
  ran(end: SnapEnd) {
    const snap = this.current;
    if (!snap) throw Error('No snap is under way.');
    if (end.state !== undefined) this.engine.restore(end.state);
    snap.inputs.push(...end.inputs);
    this.presnapTicks += end.presnap;
  }
  /** Plays the snap under way out to its end on this device's own engine. */
  playOut(job: SnapJob) {
    if (!this.current) throw Error('No snap is under way.');
    this.ran(playSnap(this.engine, job));
  }
  /** Runs a game job (`simming`, `replaying`) to its end on this device, every snap it plays
   *  played out here. */
  drive(job: GameJob) {
    for (let s = job.next(); !s.done; ) {
      if (s.value) this.playOut(s.value);
      s = job.next();
    }
  }
  /** The tick the next input is for. */
  get nextTick() {
    return this.engine.now.tick + 1;
  }
  /** A flag on the finished snap that a person accepts or declines before it is applied. */
  get flag() {
    const p = this.engine.result?.penalty;
    return p && p.choice && this.playing.includes(p.choice) ? p : null;
  }
  /**
   * The school offered the 10-second runoff on the finished snap, or null: a foul taken in the
   * last minute of a half that stopped a clock that would have kept running (from where the
   * play ended, or from the ready signal) gives the school that didn't commit it the choice of
   * ten seconds off the clock. Not on a kick, a try or in overtime, and not with no clock left.
   */
  get runoff() {
    const r = this.engine.result,
      snap = this.current,
      m = this.m,
      pen = r?.penalty;
    if (!r || !snap || !pen || pen.foul === 'offsetting' || snap.kind !== 'scrimmage') return null;
    if (m.otRound || (m.quarter !== 2 && m.quarter !== 4)) return null;
    if (r.clock === 'snap' || (r.clock === 'as-was' && !m.clockRunning)) return null;
    const left = FB.liveClockLeft(m, this.used(snap), r.seconds, this.line(snap));
    if (left <= 0 || left >= 60) return null;
    return pen.on === snap.setup.offense ? snap.setup.defense : snap.setup.offense;
  }
  /** The runoff's choice when it is a person's: the school, and the clock each way leaves. */
  get runoffChoice() {
    const by = this.runoff,
      r = this.engine.result,
      snap = this.current;
    if (!by || !r || !snap || !this.playing.includes(by)) return null;
    const left = FB.liveClockLeft(this.m, this.used(snap), r.seconds, this.line(snap));
    return { school: by, left, after: Math.max(0, left - FB.RUNOFF) };
  }
  /**
   * On a try that scored, the other side's foul during it: the yards the scoring school can take
   * on the kickoff instead, keeping the points (NCAA), or 0 when there is no such choice (a try
   * that didn't score, the scoring side's own foul, offsetting fouls, overtime with no kickoff).
   */
  get tryKick() {
    const r = this.engine.result,
      snap = this.current,
      m = this.m,
      pen = r?.penalty;
    if (!r || !snap || !pen || m.otRound || m.phase !== 'try') return 0;
    if (snap.kind !== 'extra-point' && snap.kind !== 'two-point') return 0;
    if (pen.foul === 'offsetting' || pen.foul === 'delay-of-game' || pen.on === m.tryTeam) return 0;
    return tryPoints(m, r.event) > 0 ? FOUL_RULE[pen.foul].yards : 0;
  }
  /**
   * The fouling school's choice when the runoff is taken on a person by the other side's staff:
   * a timeout of theirs keeps the ten seconds. The school, and the clock each way leaves; null
   * when it isn't theirs to make (the runoff isn't the staff's to take, or it won't, or they
   * have no timeout to call).
   */
  get runoffSave() {
    const by = this.runoff,
      r = this.engine.result,
      snap = this.current;
    if (!by || !r || !snap || this.playing.includes(by)) return null;
    const fouler = r.penalty!.on,
      left = FB.liveClockLeft(this.m, this.used(snap), r.seconds, this.line(snap));
    if (!this.playing.includes(fouler) || !FB.canCallTimeout(this.m, fouler)) return null;
    if (!staffRunoff(this.m, by, left)) return null;
    return { school: fouler, left, after: Math.max(0, left - FB.RUNOFF) };
  }
  /** The seconds the offense used before the snap: a staff's offense the time the game calls
   *  for (`staffRunoff`, less the huddle); a person's, the seconds they took at the line. */
  private used(snap: SnapRecord) {
    return snap.setup.people.includes(snap.setup.offense)
      ? this.presnapTicks / 60
      : FB.staffBetween(this.m, snap.setup.offense).used;
  }
  /** The seconds from the whistle to the offense at the line: a person's offense huddles; a
   *  staff's skips the huddle when it is going faster than one lets it (`staffBetween`). */
  private line(snap: SnapRecord) {
    return snap.setup.people.includes(snap.setup.offense)
      ? FB.HUDDLE
      : FB.staffBetween(this.m, snap.setup.offense).line;
  }
  /**
   * Applies the finished snap to the match. A flag is taken or not as `accept` says (a person's
   * choice) or as the staff of the school that chooses decides, and the 10-second runoff it
   * offers as `runoff` says or that school's staff decides. Declining the flag declines the
   * runoff; a runoff declined starts the clock on the snap. A runoff taken, the fouling school
   * can keep the ten seconds with a timeout, as `save` says when it is a person's (none called
   * when they didn't say) or as its staff decides (`staffSaves`).
   */
  finish(accept?: boolean, runoff?: boolean, save?: boolean, kick?: boolean) {
    const e = this.engine,
      snap = this.current;
    if (!snap || !e.result) throw Error('The snap has not ended.');
    const r = e.result,
      pen = r.penalty,
      owned = !!this.flag,
      tryKick = this.tryKick,
      // a try's points kept with the foul on the kickoff: the person's choice, or the staff's
      // whenever playing the try again is worth no more than the points it has
      onKick =
        tryKick > 0 &&
        (owned
          ? !!kick
          : !(tryAgain(this.m, pen!.choice!, pen!.accept) > tryPoints(this.m, r.event))),
      took =
        !!pen &&
        !onKick &&
        (pen.choice === null ||
          ((owned ? accept : undefined) ?? staffAccepts(this.m, pen.choice, r.event, pen.accept)));
    const used = this.used(snap),
      by = took ? this.runoff : null,
      mine = !!by && this.playing.includes(by),
      ten =
        !!by &&
        ((mine ? runoff : undefined) ??
          staffRunoff(
            this.m,
            by,
            FB.liveClockLeft(this.m, this.used(snap), r.seconds, this.line(snap)),
          )),
      fouler = pen?.on ?? '',
      kept =
        ten &&
        FB.canCallTimeout(this.m, fouler) &&
        (this.playing.includes(fouler)
          ? !!save
          : staffSaves(
              this.m,
              fouler,
              FB.liveClockLeft(this.m, this.used(snap), r.seconds, this.line(snap)),
            ));
    snap.result = r;
    if (pen) snap.took = took || onKick;
    if (onKick) snap.onKick = true;
    if (ten && !kept) snap.runoff = true;
    if (kept) snap.saved = true;
    // a foul taken goes back to where the snap started, or where the run it is taken from ended
    snap.endZ = took && !pen!.fromEnd ? snap.setup.hash : e.spotZ;
    // (half the distance to a goal is walked off to the inch)
    snap.endMark = took
      ? (pen!.mark ?? (!pen!.fromEnd ? snap.setup.mark : e.spotMark))
      : e.spotMark;
    this.tick = e.now.tick;
    const quarter = this.m.quarter;
    FB.applyLive(this.m, snap.kind, took ? pen!.accept : r.event, {
      seconds: r.seconds,
      clock: by && (!ten || kept) ? 'snap' : clockAfter(r.clock, took, this.m.clockRunning),
      used,
      line: this.line(snap),
      runoff: ten && !kept,
      penalties: took ? pen!.counts : [],
      // a foul during the play, taken, extends a period that ran out on it, except the
      // offense's own foul that costs it the down
      untimed:
        took &&
        (pen!.choice !== null || pen!.foul === 'offsetting') &&
        !(pen!.on === snap.setup.offense && lossOfDown(pen!.foul)),
    });
    snap.event = this.m.events[this.m.events.length - 1];
    // the defense's fouls in a row that halve the distance to its goal (NCAA unfair acts): any
    // other snap ends the run of them
    const halves = took && !!pen && pen.on === snap.setup.defense && pen.mark !== undefined;
    if (halves && this.m.possession === snap.setup.offense && this.m.phase === 'scrimmage')
      this.m.halving = { on: pen!.on, n: (snap.setup.halving ?? 0) + 1 };
    else delete this.m.halving;
    // a foul's walk-off with the clock to start at the ready signal: the 25-second play clock
    if (took && this.m.onReady) this.m.shortClock = true;
    // the points stand and the foul's yards go on the kickoff
    if (onKick && pen!.foul !== 'offsetting' && pen!.foul !== 'delay-of-game')
      FB.applyLateFoul(this.m, { foul: pen!.foul, on: pen!.on, player: pen!.player });
    // the fouling school's timeout that kept the runoff's seconds, charged in the dead ball after
    if (kept) FB.timeout(this.m, fouler);
    // a man flagged for targeting is out of the game, whatever became of the flag
    for (const id of r.ejected ?? []) {
      this.m.ejected.push(id);
      // in the second half (or overtime) he sits the next game's first half as well
      if (quarter >= 3) (this.m.sitNext ??= []).push(id);
      const who = Object.values(this.m.teams)
        .flatMap((t) => t.players)
        .find((p) => p.id === id);
      if (who) snap.event.text += ` ${who.name} is ejected.`;
    }
    FB.spendLive(this.m, r.energy, r.seconds, quarter);
    // fouls after the play as it stands: walked off after it, in turn
    // (from the ball to the inch where it is the same side's: where the play left it, and the
    // chains where the series has them)
    const same = this.m.possession === snap.setup.offense && this.m.phase === 'scrimmage',
      ball = same
        ? { mark: snap.endMark, line: this.m.down === 1 ? snap.endMark : snap.setup.line }
        : { mark: 0, line: 0 };
    for (const f of r.after ?? []) FB.applyLateFoul(this.m, f, ball);
    this.m.hash = this.nextHash();
    if (snap.calls)
      this.record.steps.push({
        calls: snap.calls,
        inputs: tapesOf(snap),
        ...(snap.staffTakeover ? { staffTakeover: snap.staffTakeover } : {}),
        ...(owned && accept !== undefined ? { accept } : {}),
        ...(mine && runoff !== undefined ? { runoff } : {}),
        ...(ten && this.playing.includes(fouler) && save !== undefined ? { save } : {}),
        ...(owned && tryKick > 0 && kick !== undefined ? { kick } : {}),
      });
    this.current = null;
    this.recordPersonnel();
    return snap.event;
  }
  /** Turns the period over when its clock has run out; true when it did. */
  endPeriod() {
    const m = this.m;
    // a staff's offense that can't get its next snap off before a running clock runs out (the
    // seconds it takes between snaps, `staffRunoff`, after any timeout its staff calls to stop
    // it): the period is over before the snap, with no snap
    if (!this.current && m.phase === 'scrimmage' && m.clockRunning && !m.otRound && m.clock > 0) {
      const { offense } = this.sides();
      if (!this.playing.includes(offense)) {
        FB.liveStaffTimeouts(m, this.playing);
        if (m.clockRunning && m.clock <= FB.staffRunoff(m, offense)) m.clock = 0;
      }
    }
    return FB.liveEndPeriod(m);
  }

  /**
   * Hands the rest of the half (`half`: up to the third quarter's kickoff) or of the game to both
   * staffs, played on the live engine with nobody at the controls.
   */
  sim(to: 'half' | 'end') {
    this.drive(this.simming(to));
  }
  /** The sim a snap at a time, for a screen that keeps drawing while it runs: each snap is
   *  played out by whoever drives it (`drive` here, the live worker on the screen). */
  *simming(to: 'half' | 'end'): GameJob {
    const m = this.m;
    if (this.current) throw Error('A snap is under way.');
    if (m.phase === 'final' || (to === 'half' && m.quarter >= 3))
      throw Error('There is nothing left to sim.');
    // the clock decisions before this snap are made as they would be with the person there, then
    // the staffs make the calls again
    this.prepare();
    this.record.steps.push({ sim: to });
    this.prepared = null;
    this.staffOnly = true;
    // the match changes under each snap; read its phase fresh each time round
    while ((m.phase as string) !== 'final') {
      if (this.endPeriod()) continue;
      if (to === 'half' && m.quarter >= 3) break;
      const setup = this.play(),
        end = yield { setup, ticks: [] };
      if (end) this.ran(end);
      this.finish();
      yield;
    }
    this.staffOnly = false;
  }
}

/** Each person's inputs on a snap, packed (tape.ts): a tick with none of theirs is at rest. */
function tapesOf(snap: SnapRecord): Record<string, string> {
  const out: Record<string, string> = {};
  for (const side of Object.keys(snap.calls ?? {}))
    out[side] = packInputs(
      snap.inputs.map((l, k) => l.find((i) => i.side === side) ?? rest(k, side)),
    );
  return out;
}
const plainCalls = (x: unknown): x is Record<string, string> =>
  !!x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length <= 2 &&
  Object.values(x).every((c) => typeof c === 'string' && c.length <= 60);

/** Whether something is a game record in the shape `replayGame` reads. */
export function validRecord(x: unknown): x is GameRecord {
  if (!x || typeof x !== 'object') return false;
  const r = x as GameRecord,
    t = r.toss;
  if (
    t !== null &&
    (typeof t !== 'object' ||
      typeof t.heads !== 'boolean' ||
      (t.pick !== undefined && !['receive', 'kick', 'defer'].includes(t.pick)) ||
      (t.left !== undefined && typeof t.left !== 'boolean'))
  )
    return false;
  if (
    r.quarterSeconds !== undefined &&
    r.quarterSeconds !== FB.LIVE_QUARTER_SECONDS &&
    r.quarterSeconds !== FB.NCAA_QUARTER_SECONDS
  )
    return false;
  if (!Array.isArray(r.steps) || r.steps.length > MAX_STEPS) return false;
  // every game starts with the toss the person called
  if (t === null && r.steps.some((s) => !s || typeof s !== 'object' || !('staff' in s)))
    return false;
  return r.steps.every((s) => {
    if (!s || typeof s !== 'object') return false;
    if ('personnel' in s) {
      const p = s.personnel;
      return (
        !!p &&
        typeof p === 'object' &&
        personnelUnits.includes(p.unit) &&
        [p.school, p.spot, p.player].every((v) => typeof v === 'string') &&
        Object.keys(s).length === 1
      );
    }
    if ('timeout' in s) return typeof s.timeout === 'string' && Object.keys(s).length === 1;
    if ('leave' in s) return typeof s.leave === 'string' && Object.keys(s).length === 1;
    if ('staff' in s)
      return (
        typeof s.staff === 'string' &&
        typeof s.on === 'boolean' &&
        (s.prepared === undefined || (s.prepared === true && t !== null)) &&
        Object.keys(s).length === (s.prepared === true ? 3 : 2)
      );
    if ('sim' in s) return (s.sim === 'half' || s.sim === 'end') && Object.keys(s).length === 1;
    if ('overtime' in s)
      return (
        (s.overtime === 'offense' || s.overtime === 'defense') &&
        (s.heads === undefined || typeof s.heads === 'boolean') &&
        Object.keys(s).length === (s.heads === undefined ? 1 : 2)
      );
    if (!plainCalls(s.calls)) return false;
    const inputs = (s as { inputs?: unknown }).inputs;
    return (
      !!inputs &&
      typeof inputs === 'object' &&
      Object.keys(inputs).join() === Object.keys(s.calls).join() &&
      Object.values(inputs).every((t) => typeof t === 'string') &&
      (s.accept === undefined || typeof s.accept === 'boolean') &&
      (s.runoff === undefined || typeof s.runoff === 'boolean') &&
      (s.save === undefined || typeof s.save === 'boolean') &&
      (s.kick === undefined || typeof s.kick === 'boolean') &&
      (s.staffTakeover === undefined || typeof s.staffTakeover === 'string')
    );
  });
}

/**
 * Plays a recorded game again from its first snap: the toss, every snap with the person's call and
 * inputs, their timeouts, their flag choices and the parts handed to the staffs. The match must be
 * the one the game started from; it ends where the record ends. Throws on a record that could
 * not have been played.
 */
export function replayGame(
  m: FB.Match,
  rec: unknown,
  people: string[],
  numberOf: (id: string) => number,
) {
  if (!validRecord(rec)) throw Error('That game record is not valid.');
  const g = new LiveFootballGame(
    m,
    people,
    numberOf,
    rec.quarterSeconds ?? FB.NCAA_QUARTER_SECONDS,
  );
  g.drive(replaying(g, rec));
  return g;
}
/** `replayGame` a step at a time, on a game just made from the kickoff, for a screen that keeps
 *  drawing while it runs. */
export function* replaying(g: LiveFootballGame, rec: unknown): GameJob {
  if (!validRecord(rec)) throw Error('That game record is not valid.');
  const m = g.m;
  if (rec.toss) g.toss(rec.toss);
  for (const s of rec.steps) {
    if ('staff' in s) {
      // The old staff may already have made a clock decision when the calls came up.
      if (s.prepared) {
        g.endPeriod();
        g.prepare();
      }
      g.setAutopilot(s.staff, s.on);
      yield;
      continue;
    }
    if ('personnel' in s) {
      if (!g.setPersonnel(s.personnel)) throw Error('That substitution is not valid.');
      yield;
      continue;
    }
    g.endPeriod();
    if ((m.phase as string) === 'final') throw Error('That game record is not valid.');
    if ('timeout' in s) g.timeout(s.timeout);
    else if ('leave' in s) g.leave(s.leave);
    else if ('sim' in s) yield* g.simming(s.sim);
    else if ('overtime' in s)
      g.overtime({
        ...(s.heads !== undefined ? { heads: s.heads } : {}),
        ...(g.otPicker(s.heads) ? { pick: s.overtime } : {}),
      });
    else {
      if (!g.autopilot && !Object.keys(s.calls).length) throw Error('No school called the play.');
      const setup = g.play(s.calls),
        tapes = Object.entries(s.inputs).map(([side, text]) =>
          unpackInputs(text, side, MAX_SNAP_TICKS),
        ),
        end = yield { setup, ticks: tickLists(tapes), record: true };
      if (end) g.ran(end);
      if (s.staffTakeover) g.setAutopilot(s.staffTakeover, true);
      g.finish(s.accept, s.runoff, s.save, s.kick);
    }
    yield;
  }
}

/** A recorded game played to its final: whatever the person left unplayed goes to the staffs. */
export function finishGame(
  m: FB.Match,
  rec: unknown,
  people: string[],
  numberOf: (id: string) => number,
) {
  const g = replayGame(m, rec, people, numberOf);
  g.endPeriod();
  if (m.phase !== 'final') g.sim('end');
  return g;
}

/**
 * Whether a staff takes the 10-second runoff, `left` seconds on the clock after the play: when
 * the seconds off it leave it better odds of winning than the time does (`FB.clockSwing`). One
 * that takes the first half's last seconds takes its last snap with them, and nothing after it
 * at the half can change the score: the side with the ball keeps its shot at points, the other
 * side takes it away, whoever leads.
 */
export function staffRunoff(m: FB.Match, school: string, left = m.clock) {
  if (m.quarter === 2 && !m.otRound && left <= FB.RUNOFF) return school !== m.possession;
  return FB.clockSwing(m, school, FB.RUNOFF) > 0;
}
/**
 * Whether a fouling school's staff calls a timeout to keep the ten seconds a runoff taken on it
 * would take, `left` seconds on the clock after the play: when those seconds are worth more to
 * it now than the timeout is later, where it stops the clock for the time the offense takes
 * between snaps (`FB.staffRunoff`) — so with the runoff ending the half or the game, whenever
 * the time is its friend. One that would end the first half keeps the last snap for the side
 * with the ball.
 */
export function staffSaves(m: FB.Match, school: string, left = m.clock) {
  if (m.quarter === 2 && !m.otRound && left <= FB.RUNOFF) return school === m.possession;
  const now = FB.clockSwing(m, school, FB.RUNOFF);
  return now < 0 && now <= FB.clockSwing(m, school, FB.staffRunoff(m, m.possession));
}

/**
 * Whether a staff takes a flag: the outcome worth more to the school choosing, on points and
 * where the next snap is and whose ball it is.
 */
/** A try to be played again from where a flag leaves it, as the staff `school` reckons it: the
 *  points the scoring side expects from it, the kick or two whichever its staff would take. */
export function tryAgain(m: FB.Match, school: string, accept: PlayEvent) {
  const v = worth(m, school, accept);
  return school === m.tryTeam ? v : -v;
}
/** The points a try that was played scored for the side trying it. */
export function tryPoints(m: FB.Match, play: PlayEvent) {
  return m.tryTeam === m.home ? play.homeScore - m.homeScore : play.awayScore - m.awayScore;
}
export function staffAccepts(m: FB.Match, school: string, play: PlayEvent, accept: PlayEvent) {
  return worth(m, school, accept) > worth(m, school, play);
}
function worth(m: FB.Match, school: string, ev: PlayEvent) {
  // a try to be played again from where the flag leaves it: the kick or two points from there,
  // whichever its staff would take, as it reckons them today
  if (m.phase === 'try' && ev.type === 'penalty' && ev.afterPossession === m.tryTeam) {
    const toGoal = 100 - ev.afterSpot,
      w = FB.staffWorth(m, m.tryTeam, school),
      v = Math.max(w.seen.fg[toGoal] ?? 0, 2 * FV.surelyMade(w, toGoal, toGoal));
    return school === m.tryTeam ? v : -v;
  }
  const other = school === m.home ? m.away : m.home;
  return outcomeWorth(
    FB.staffWorth(m, school),
    FB.staffWorth(m, other, school),
    school,
    school === m.home,
    { home: m.homeScore, away: m.awayScore },
    ev,
  );
}
/**
 * What an outcome is worth to a school choosing on a flag, as its staff reckons it (`own` what
 * a down is worth to it with the ball, `other` to the other side): the points each side scored
 * on it from the score `before`, and the down it leaves, by what it is worth to the side that
 * has it. The film settles its flags by it too.
 */
export function outcomeWorth(
  own: FV.Worth,
  other: FV.Worth,
  school: string,
  home: boolean,
  before: { home: number; away: number },
  ev: PlayEvent,
) {
  const mine = home ? ev.homeScore - before.home : ev.awayScore - before.away,
    theirs = home ? ev.awayScore - before.away : ev.homeScore - before.home,
    ours = ev.afterPossession === school,
    snap = FV.downWorth(ours ? own : other, ev.afterDown, ev.afterDistance, 100 - ev.afterSpot);
  return mine - theirs + (ours ? snap : -snap);
}

/**
 * Plays a recorded snap again from its setup with the same inputs: the same frames and events,
 * tick for tick, for a replay from any angle. `each` sees every frame with its events.
 */
export function replaySnap(
  rec: SnapRecord,
  each: (frame: Frame, events: LiveEvent[], before: Frame) => void,
) {
  const e = new FootballLive();
  e.start(rec.setup);
  each(e.now, [], e.now);
  for (const inputs of rec.inputs) {
    if (e.result) break;
    e.step(inputs);
    each(e.now, e.events, e.before);
  }
  return e.result;
}

/** A recorded snap's frames (the first before any tick) and every event, played again. */
export function snapFrames(rec: SnapRecord) {
  const frames: Frame[] = [],
    events: LiveEvent[] = [];
  replaySnap(rec, (f, e) => {
    frames.push(f);
    events.push(...e);
  });
  return { frames, events };
}
