// A whole basketball game on the live engine: the stretches (hoops-engine.ts) strung together
// from the opening tip to the final horn. The runner owns everything between stretches: the
// clock across halves and overtime, the possession arrow, which way each team attacks, team
// fouls and the bonus, timeouts and media timeouts, the five on the floor and the staff's subs,
// foul-outs, energy on the bench, the calls each team carries, and the box score. The engine owns
// everything inside a stretch. Nothing here decides an outcome on the floor.
import { fillMinutes } from '../hoops/sim';
import * as T from '../hoops/types';
import * as H from './hoops';
import { roleSpots, standInFit } from './hoops-ai';
import { FOUL_OUT } from './hoops-engine';
import { DEFENSES, INBOUNDS, SETS, callSheet } from './hoops-plays';

export const OVERTIME = H.OVERTIME;
/** Timeouts a team has for the game: three 30-second timeouts and one 60-second; up to two of the
 *  30s carry into the second half (the 60 carries if it is unused), and each overtime adds a 30. */
export const TIMEOUTS = 4;
export const SHORT = 3;
export const CARRY = 2;
/** Media timeouts: the first dead ball at or after each of these marks, in seconds left in the
 *  half; a team timeout this many seconds or less before a mark stands in for it. */
export const MEDIA = [16 * 60, 12 * 60, 8 * 60, 4 * 60];
export const MEDIA_EARLY = 30;
/** A rotation's stint (minutes): the stretch between media timeouts (`MEDIA`). A man comes out
 *  once he has played a stint more of his share than a man of the bench owed his (`rotation`). */
const STINT = (MEDIA[0] - MEDIA[1]) / 60; // @rule: the maintainer Nov 26, rotations take precedence over stamina
/** Energy a man on the bench gets back each second, and one on the floor in a timeout. */
const REST = 0.0025;
const BREATHER = 0.04;
/** A staff's own timeouts at a dead ball for its five (`staffBreak`): one to stop a run of this
 *  many points the other team scored since it last did, and one when the average energy of its
 *  five on the floor is under `GASSED`; it spends only the timeouts past the `KEEP_LATE` it keeps
 *  for the end of the game. */
const RUN_STOP = 8; // @rule: the maintainer's timeouts (Nov 26): an eight-point run is the one a staff stops
const GASSED = 0.65; // @rule: the maintainer's timeouts (Nov 26): a five a third spent needs the breather
const KEEP_LATE = 2; // @rule: the maintainer's timeouts (Nov 26): two kept for the end of the game

/** A team's players for the game, with the five who start by spot (1 the point through 5). */
export type GameTeam = {
  school: string;
  roster: { player: T.HPlayer; number: number }[];
  /** The starters' ids, by spot 1 to 5. */
  starters: string[];
  style: T.HStyle;
  /** Regulation minutes per player; also used to identify the deep bench in an automatic rotation. */
  minutes?: Record<string, number>;
  /** A coach assigned these targets. Use them to choose the five at legal substitutions. */
  followMinutes?: boolean;
  /** A Quick Play coach assigned the starters to specific spots for the opening tip. */
  assignedSpots?: boolean;
};

/**
 * Something a person did between or around the stretches, kept so the game plays again exactly
 * (hoops-record.ts): `at` is the stretch it came before, and `live` says it came while that
 * stretch was being played (it takes effect when the stretch ends, before the runner applies it).
 */
export type Command = { at: number; live: boolean } & (
  | { op: 'call'; school: string; call: string }
  | { op: 'request-swap'; school: string; out: string; in: string }
  | { op: 'swap'; school: string; out: string; in: string }
  | { op: 'help'; school: string; on: boolean }
  | { op: 'subs'; school: string; on: boolean }
  | { op: 'matchup'; school: string; defender: H.Spot5; takes: H.Spot5 }
  | { op: 'guard'; school: string; spot: H.Spot5; how: 'face' | 'sag' | 'normal' }
  | { op: 'sim'; until: SimTo }
  /** A person left the game: from the next stretch their staff plays their school. */
  | { op: 'leave'; school: string }
  | { op: 'autopilot'; school: string; on: boolean }
);
/** How far the staffs play a game on their own: to halftime, or to the final horn. */
export type SimTo = 'half' | 'end';
/** Seconds in each of the box score's flow segments (eight a regulation game). */
const SEGMENT = 5 * 60;

/** A break between stretches the screen stops for. */
export type Break =
  /** (`why`: a staff's own call for its five, `staffBreak`) */
  | { kind: 'timeout'; team: string; why?: 'run' | 'gassed' }
  | { kind: 'media' }
  | { kind: 'half' }
  | { kind: 'overtime'; period: number }
  | { kind: 'final' };

/** A swap the staff made or suggests: who comes out and who goes in at his spot. */
export type Sub = {
  team: string;
  out: string;
  in: string;
  /** Why: fouled out; or as the staff read the swap (hoops-ai.ts swapVerdict): the man coming
   *  in fresher, the risk of losing him to fouls, or the man coming in better; or the bench for
   *  a game its chance of winning can't move; or his rotation's minutes. */
  why: 'tired' | 'fouls' | 'fouled-out' | 'better' | 'decided' | 'rotation';
};

export type GameOptions = {
  home: GameTeam;
  away: GameTeam;
  seed: string;
  /** Schools a person plays. */
  people: string[];
  /** A neutral floor: no home court. */
  neutral: boolean;
  /** Of those, the ones with idle help on. */
  idleHelp?: string[];
  /** Of those, the ones whose staff subs on its own; the rest only get suggestions. */
  autoSubs?: string[];
};

/**
 * Who played the game and how, as the engine reads them: two games are the same game when their
 * ids match (a record names the game it was played in).
 */
export function gameId(o: GameOptions) {
  const team = (t: GameTeam) => [
    t.school,
    t.starters,
    t.style,
    t.minutes ?? null,
    t.roster.map((r) => [
      r.player.id,
      r.number,
      r.player.pos,
      r.player.ht,
      r.player.ovr,
      r.player.r,
    ]),
    ...(t.followMinutes ? ['assigned-minutes'] : []),
    ...(t.assignedSpots ? ['assigned-spots'] : []),
  ];
  const text = JSON.stringify([o.seed, o.people, o.neutral, team(o.home), team(o.away)]);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) + text.charCodeAt(i)) >>> 0;
  return `${o.seed}#${h.toString(36)}`;
}

export class HoopsGame {
  /** The game's id (gameId). */
  readonly id: string;
  readonly home: GameTeam;
  readonly away: GameTeam;
  people: string[];
  readonly neutral: boolean;
  idleHelp: string[];
  autoSubs: string[];
  private seed: string;
  /** The stretch number, for its seed. */
  private n = 0;
  period = 1;
  clock = H.HALF;
  clockRuns = false;
  shotClock = H.SHOT_CLOCK;
  /** Seconds of the ten-second count the next throw-in carries on from. */
  backcourt = 0;
  tick = 0;
  score: Record<string, number>;
  teamFouls: Record<string, number>;
  fouls: Record<string, number> = {};
  flagrants: Record<string, number> = {};
  /** Stretches the game clock has run in, and the count as each man last came out. */
  private runs = 0;
  private outAt: Record<string, number> = {};
  energy: Record<string, number> = {};
  timeouts: Record<string, number>;
  /** How many of each team's timeouts left are 30-second ones (the rest its 60). */
  short: Record<string, number>;
  attack: Record<string, 1 | -1>;
  /** The team the possession arrow points to: it gets the ball to start the second half. */
  arrow = '';
  /** The five on the floor for each team, player ids by spot 1 to 5. */
  floor: Record<string, string[]>;
  calls: Record<string, H.Calls>;
  /** The box score: each player's line (hoops/types.ts slots). */
  box: Record<string, number[]> = {};
  /** Each team's own line (school to hoops/types.ts slots): what no one man is credited with. */
  teamLine: Record<string, number[]> = {};
  /** Each staff's verdicts on the swaps it read at the last dead ball (hoops-ai.ts swapVerdict). */
  private swaps: Record<string, H.SwapVerdict[] | null> = {};
  /** Seconds each player has played, for minutes. */
  private played: Record<string, number> = {};
  /** Media marks already used this half. */
  private media: number[] = [];
  /** The game clock at the last media timeout this half: the clock has to run before another. */
  private mediaClock = Infinity;
  /** A team has called time this second half: the first one is media-length, standing in for no
   *  mark. */
  private calledSecond = false;
  /** The run on now: the team scoring every point since the other last scored, how many, and
   *  whether the team it is on has called time on it (`staffBreak`). */
  private run = { team: '', points: 0, stopped: false };
  /** The staffs that called time on their gassed five, until its energy is back over `GASSED`. */
  private gassed: Record<string, boolean> = {};
  /** The next stretch's restart, or null before the first and after the last. */
  private next: H.StretchResult['next'] = null;
  private last: H.Carry | null = null;
  /** Whether the next stretch starts fresh (after a break or a sub) rather than carrying on. */
  private fresh = true;
  /** Suggested subs for people who approve them, and foul-outs waiting on a choice. */
  suggested: Sub[] = [];
  /** Everything people did, in order, for a replay (Command). */
  readonly log: Command[] = [];
  /** The next stretch's setup has been handed out and its result not yet applied. */
  private started = false;
  private staff: string | null = null;

  get autopilot() {
    return this.staff !== null;
  }

  setAutopilot(school: string, on: boolean) {
    if (this.people.length !== 1 || !this.mine(school) || typeof on !== 'boolean') return;
    if (on === this.autopilot || (!on && this.started)) return;
    this.note({ op: 'autopilot', school, on });
    this.staff = on ? school : null;
  }
  readonly pendingSubs: { school: string; out: string; in: string }[] = [];

  /** A pause can fall mid-possession. Keep the choice until a stoppage permits it. */
  requestSwap(school: string, out: string, incoming: string) {
    if (
      this.over ||
      !this.mine(school) ||
      !this.floor[school].includes(out) ||
      !this.enterable(school).some((p) => p.id === incoming)
    )
      return false;
    if (this.swap(school, out, incoming)) return true;
    return this.queueSwap(school, out, incoming);
  }
  private clearPending(school: string, out: string, incoming: string) {
    for (let i = this.pendingSubs.length - 1; i >= 0; i--) {
      const sub = this.pendingSubs[i];
      if (sub.school === school && (sub.out === out || sub.in === incoming))
        this.pendingSubs.splice(i, 1);
    }
  }
  private queueSwap(school: string, out: string, incoming: string) {
    this.clearPending(school, out, incoming);
    this.pendingSubs.push({ school, out, in: incoming });
    this.note({ op: 'request-swap', school, out, in: incoming });
    return true;
  }
  /** The staff plays both teams until this break (Sim to …), or null. */
  simming: SimTo | null = null;
  /** The score's margin (home less away) at the end of each five-minute segment, then each
   *  overtime, and each team's points per period: the box score's flow and line score. */
  flow: number[] = [];
  periods: [number[], number[]] = [[0], [0]];
  /** Whether the coming restart lets anyone check in (not after a make, not between free throws,
   *  save for a man who fouled out). */
  subsOpen = false;
  /** Subs are open only for a man who fouled out (a stoppage that lets nobody else in). */
  private outOnly = false;
  over = false;

  constructor(o: GameOptions) {
    this.id = gameId(o);
    this.home = o.home;
    this.away = o.away;
    this.seed = o.seed;
    this.people = [...o.people];
    this.neutral = o.neutral;
    this.idleHelp = o.idleHelp ?? [...o.people];
    this.autoSubs = o.autoSubs ?? [...o.people];
    const h = o.home.school,
      a = o.away.school;
    this.score = { [h]: 0, [a]: 0 };
    this.teamFouls = { [h]: 0, [a]: 0 };
    this.timeouts = { [h]: TIMEOUTS, [a]: TIMEOUTS };
    this.short = { [h]: SHORT, [a]: SHORT };
    this.attack = { [h]: 1, [a]: -1 };
    this.floor = { [h]: [...o.home.starters], [a]: [...o.away.starters] };
    if (!o.home.assignedSpots) this.byRole(h);
    if (!o.away.assignedSpots) this.byRole(a);
    this.calls = {};
    for (const t of [o.home, o.away]) {
      this.teamLine[t.school] = new Array(T.LINE_LENGTH).fill(0);
      this.calls[t.school] = callSheet(t.style);
      for (const r of t.roster) {
        this.energy[r.player.id] = 1;
        this.fouls[r.player.id] = 0;
        this.played[r.player.id] = 0;
        const line = new Array(T.LINE_LENGTH).fill(0);
        if (t.starters.includes(r.player.id)) line[T.GS] = 1;
        this.box[r.player.id] = line;
      }
    }
  }

  team(school: string) {
    return school === this.home.school ? this.home : this.away;
  }
  other(school: string) {
    return school === this.home.school ? this.away.school : this.home.school;
  }
  player(id: string) {
    for (const t of [this.home, this.away]) {
      const r = t.roster.find((x) => x.player.id === id);
      if (r) return r.player;
    }
    throw new Error(`no player ${id}`);
  }
  numberOf(id: string) {
    for (const t of [this.home, this.away]) {
      const r = t.roster.find((x) => x.player.id === id);
      if (r) return r.number;
    }
    return 0;
  }
  bench(school: string) {
    return this.team(school)
      .roster.map((r) => r.player)
      .filter((p) => !this.floor[school].includes(p.id) && this.fouls[p.id] < FOUL_OUT);
  }
  /** The men of the bench who may go in now: a man taken out comes back only once the game
   *  clock has run since (Rule 3-3.1.j). */
  enterable(school: string) {
    return this.bench(school).filter((p) => this.outAt[p.id] !== this.runs);
  }

  /** The setup for the next stretch. */
  setup(): H.StretchSetup {
    const h = this.home.school,
      a = this.away.school,
      first = this.n === 0,
      next = this.next;
    const restart: H.Restart = first || !next ? 'tip' : next.restart;
    const ball = first || !next ? h : next.ball;
    const quick = !this.fresh && !!this.last && restart !== 'tip';
    const lineups: H.StretchSetup['lineups'] = {};
    for (const school of [h, a])
      lineups[school] = this.floor[school].map((id, i) => {
        const p = this.player(id);
        return {
          player: p,
          pos: p.pos,
          spot: (i + 1) as H.Spot5,
          number: this.numberOf(id),
          energy: this.energy[id],
        };
      });
    return {
      restart,
      tick: this.tick,
      seed: `${this.seed}-${this.n}`,
      game: this.seed,
      home: h,
      away: a,
      ball,
      at: next && restart !== 'tip' ? { ...next.at } : { x: H.COURT.w / 2, z: 0 },
      freeThrows: next?.freeThrows,
      jumpers: next?.jumpers,
      attack: { ...this.attack },
      period: this.period,
      clock: this.clock,
      clockRuns: quick && this.clockRuns,
      shotClock: this.shotClock,
      backcourt: this.backcourt,
      score: { ...this.score },
      teamFouls: { ...this.teamFouls },
      fouls: { ...this.fouls },
      flagrants: { ...this.flagrants },
      lineups,
      bench: Object.fromEntries(
        [h, a].map((school) => [
          school,
          this.bench(school).map((p) => ({
            player: p,
            pos: p.pos,
            number: this.numberOf(p.id),
            energy: this.energy[p.id],
          })),
        ]),
      ),
      played: { ...this.played },
      calls: structuredClone(this.calls),
      // a sim hands both teams to their staffs
      people: this.simming ? [] : this.people.filter((s) => s !== this.staff),
      idleHelp: this.idleHelp.filter((s) => s !== this.staff && this.people.includes(s)),
      timeouts: { ...this.timeouts },
      arrow: this.arrow,
      from: quick ? this.last! : undefined,
    };
  }
  /** The setup for the next stretch, handed to the engine: the stretch is under way. */
  begin(): H.StretchSetup {
    // a person's man who fouled out is never still on the floor when play goes on: the screen
    // asks for his replacement first, and a record that skips it gets the staff's pick
    for (const sub of this.suggested.filter((x) => x.why === 'fouled-out'))
      if (this.floor[sub.team].includes(sub.out)) this.change(sub.team, sub.out, sub.in);
    const setup = this.setup();
    this.started = true;
    return setup;
  }

  /** A stretch is over: the game moves on. Returns the break the screen stops for, if any. */
  apply(setup: H.StretchSetup, r: H.StretchResult): Break | null {
    const brk = this.applyStretch(setup, r);
    // a sim ends at the break it was played to
    const s = this.simming;
    if (
      brk &&
      s &&
      (brk.kind === 'final' || (s === 'half' && brk.kind !== 'timeout' && brk.kind !== 'media'))
    )
      this.simming = null;
    return brk;
  }
  /** Stretches played so far. */
  get stretches() {
    return this.n;
  }
  /** Where the game stands after its last stretch: the period, the clock and the score. */
  get stands() {
    return `${this.period}:${this.clock}:${this.score[this.home.school]}:${this.score[this.away.school]}`;
  }
  private applyStretch(setup: H.StretchSetup, r: H.StretchResult): Break | null {
    this.n++;
    this.started = false;
    const before = { ...this.score };
    this.tick = r.last.frame.tick;
    for (const [id, slot, k] of r.credits) if (this.box[id]) this.box[id][slot] += k;
    for (const [school, slot, k] of r.teamCredits) this.teamLine[school][slot] += k;
    for (const [id, e] of Object.entries(r.energy)) this.energy[id] = e;
    if (r.seconds > 0) this.runs++;
    for (const school of [this.home.school, this.away.school])
      for (const id of this.floor[school]) this.played[id] += r.seconds;
    for (const p of this.allPlayers())
      if (!this.floor[p.team].includes(p.id))
        this.energy[p.id] = Math.min(1, this.energy[p.id] + r.seconds * REST);
    for (const id of Object.keys(this.box)) {
      this.box[id][T.MIN] = Math.round(this.played[id] / 60);
      this.box[id][T.GP] = this.played[id] > 0 ? 1 : 0;
    }
    const after = r.after;
    this.clock = after.clock;
    this.clockRuns = after.clockRuns;
    this.shotClock = after.shotClock;
    this.backcourt = after.backcourt ?? 0;
    this.score = { ...after.score };
    this.teamFouls = { ...after.teamFouls };
    Object.assign(this.fouls, after.fouls);
    Object.assign(this.flagrants, after.flagrants);
    this.calls = structuredClone(r.calls);
    this.swaps = r.swaps;
    this.last = r.last;
    this.next = r.next;
    this.fresh = false;
    const h = this.home.school,
      a = this.away.school,
      at = this.period - 1;
    this.periods[0][at] += this.score[h] - before[h];
    this.periods[1][at] += this.score[a] - before[a];
    // the run: only one team scored this stretch, on top of its run or starting its own
    const got = [h, a].filter((t) => this.score[t] > before[t]);
    if (got.length > 1) this.run = { team: '', points: 0, stopped: false };
    else if (got.length === 1) {
      const t = got[0],
        pts = this.score[t] - before[t];
      this.run =
        this.run.team === t
          ? { ...this.run, points: this.run.points + pts }
          : { team: t, points: pts, stopped: false };
    }
    // the flow: the margin as each five-minute segment of regulation ends
    if (this.period <= 2) {
      const done = at * 4 + Math.min(4, Math.floor((H.HALF - Math.max(0, after.clock)) / SEGMENT));
      while (this.flow.length < done) this.flow.push(this.score[h] - this.score[a]);
    }
    // the opening tip: the team that lost it gets the arrow
    if (setup.restart === 'tip' && this.period === 1 && !this.arrow && r.tip)
      this.arrow = this.other(r.tip);
    // a held ball went the arrow's way: it points the other way now
    if (r.arrowed && this.arrow) this.arrow = this.other(this.arrow);

    // free throws earned as the period ran out are shot with nothing on the clock first
    if ((r.periodOver || after.clock <= 0) && r.next?.restart !== 'free-throw')
      return this.endPeriod();
    let brk: Break | null = null;
    // a timeout: a person's, a staff's the engine weighed (hoops-engine.ts staffTimeout,
    // deadBallTimeout), or a staff's for its five (`staffBreak`)
    const own = r.timeout ? null : this.staffBreak(r.next),
      called = r.timeout || own?.team;
    if (called) {
      // a 30 first while it has one; one past them all is the engine's technical
      if (this.short[called] > 0) this.short[called]--;
      this.timeouts[called] = Math.max(0, this.timeouts[called] - 1);
      // a timeout starts the ten-second count over (Rule 9-10)
      this.backcourt = 0;
      // a team timeout at or after a media mark, or just before it, stands in for it
      this.useMedia(true);
      brk = own
        ? { kind: 'timeout', team: called, why: own.why }
        : { kind: 'timeout', team: called };
    } else if (this.next && this.next.restart !== 'after-make' && this.useMedia())
      // a media timeout waits for a stoppage: never on a made basket, where the clock runs
      brk = { kind: 'media' };
    if (brk) this.rest(BREATHER);
    this.substitute(!!brk, r.subs);
    if (brk) this.fresh = true;
    return brk;
  }

  private *allPlayers() {
    for (const t of [this.home, this.away])
      for (const r of t.roster) yield { id: r.player.id, team: t.school };
  }

  /** The first media mark reached and not yet used this half (`team`: for a team's timeout, up
   *  to `MEDIA_EARLY` seconds before it), one mark a stoppage: the clock runs between two. */
  private useMedia(team = false) {
    if (this.period > 2) return false;
    // (the first team timeout of the second half is media-length but takes no mark's place)
    if (team && this.period === 2 && !this.calledSecond) {
      this.calledSecond = true;
      return false;
    }
    const mark = this.dueMark(team);
    if (mark === undefined) return false;
    this.media.push(mark);
    this.mediaClock = this.clock;
    return true;
  }
  /** The media mark this stoppage reaches (`useMedia`), if any, without using it. */
  private dueMark(team: boolean) {
    if (this.period > 2 || this.clock >= this.mediaClock) return undefined;
    return MEDIA.find((m) => this.clock <= m + (team ? MEDIA_EARLY : 0) && !this.media.includes(m));
  }
  /**
   * A staff's own timeout for its five at this dead ball (a person's team calls its own): to stop
   * a run of `RUN_STOP` points or more the other team has scored since it last did (once a run),
   * or when the average energy of its five on the floor is under `GASSED` (once, until it is back
   * over), the team with the ball next looking first. It spends only timeouts past the
   * `KEEP_LATE` it keeps for the end, and never while a media timeout is due.
   */
  private staffBreak(
    next: H.StretchResult['next'],
  ): { team: string; why: 'run' | 'gassed' } | null {
    if (!next) return null;
    for (const t of [this.home.school, this.away.school]) {
      const five = this.floor[t];
      if (five.reduce((e, id) => e + this.energy[id], 0) / five.length >= GASSED)
        this.gassed[t] = false;
    }
    // (a media timeout due gives every man his breather anyway)
    if (this.dueMark(true) !== undefined) return null;
    for (const t of [next.ball, this.other(next.ball)]) {
      if ((this.people.includes(t) && !this.simming) || this.timeouts[t] <= KEEP_LATE) continue;
      if (this.run.team === this.other(t) && this.run.points >= RUN_STOP && !this.run.stopped) {
        this.run.stopped = true;
        return { team: t, why: 'run' };
      }
      const five = this.floor[t];
      if (
        !this.gassed[t] &&
        five.reduce((e, id) => e + this.energy[id], 0) / five.length < GASSED
      ) {
        this.gassed[t] = true;
        return { team: t, why: 'gassed' };
      }
    }
    return null;
  }
  private rest(k: number) {
    for (const id of Object.keys(this.energy)) this.energy[id] = Math.min(1, this.energy[id] + k);
  }

  private endPeriod(): Break {
    const h = this.home.school,
      a = this.away.school;
    this.fresh = true;
    this.last = null;
    this.media = [];
    this.mediaClock = Infinity;
    if (this.period > 2) this.flow.push(this.score[h] - this.score[a]);
    if (this.period >= 2 && this.score[h] !== this.score[a]) {
      this.over = true;
      this.next = null;
      return { kind: 'final' };
    }
    this.period++;
    this.periods[0].push(0);
    this.periods[1].push(0);
    this.clockRuns = false;
    this.shotClock = H.SHOT_CLOCK;
    this.backcourt = 0;
    if (this.period === 2) {
      // halftime: the teams switch ends, team fouls reset, up to two 30-second timeouts and an
      // unused 60 carry over,
      // and the arrow's team takes it out at half court
      this.attack = { [h]: -this.attack[h] as 1 | -1, [a]: -this.attack[a] as 1 | -1 };
      this.teamFouls = { [h]: 0, [a]: 0 };
      for (const s of [h, a]) {
        const long = this.timeouts[s] - this.short[s];
        this.short[s] = Math.min(CARRY, this.short[s]);
        this.timeouts[s] = this.short[s] + long;
      }
      this.clock = H.HALF;
      const ball = this.arrow || h;
      this.arrow = this.other(ball);
      this.next = {
        restart: 'inbound-backcourt',
        ball,
        at: { x: H.COURT.w / 2 + 0.6, z: -H.COURT.h / 2 },
      };
      this.rest(0.5);
      this.substitute(true);
      return { kind: 'half' };
    }
    // overtime: a jump ball, same ends as the second half, a 30-second timeout more each
    this.clock = OVERTIME;
    for (const s of [h, a]) {
      this.timeouts[s] += 1;
      this.short[s] += 1;
    }
    this.next = null;
    this.rest(0.15);
    this.substitute(true);
    return { kind: 'overtime', period: this.period };
  }

  /**
   * The staff's subs at a dead ball (`staffSubs`): a fouled-out man always comes out, and every
   * swap the staff read that raises its chance of winning. They come in when the dead ball's
   * rule lets them (`subs`, engine subsNow: not after a made field goal, on personal-foul free
   * throws only before the last) or at a break, but a man who fouls out leaves at any stoppage. A
   * person's team gets them as suggestions unless its staff subs on its own; a foul-out waits for
   * the person's choice.
   */
  private substitute(brk: boolean, subs = true) {
    // (a break lets them in; otherwise the dead ball's own rule: engine subsNow)
    const deadBall = brk || (this.next !== null && subs);
    const schools = [this.home.school, this.away.school];
    this.suggested = [];
    // a man who fouls out leaves at once, whatever the stoppage: then only he can be swapped
    this.outOnly = !deadBall;
    this.subsOpen =
      deadBall || schools.some((s) => this.floor[s].some((id) => this.fouls[id] >= FOUL_OUT));
    if (!this.subsOpen) return;
    for (const school of schools) {
      const person = this.people.includes(school) && school !== this.staff && !this.simming,
        auto = !person || this.autoSubs.includes(school);
      const incoming = new Set<string>();
      for (const sub of [...this.pendingSubs]) {
        if (sub.school !== school || !this.canRelease(sub.out)) continue;
        this.pendingSubs.splice(this.pendingSubs.indexOf(sub), 1);
        if (this.people.includes(school) && this.change(school, sub.out, sub.in))
          incoming.add(sub.in);
      }
      for (const sub of this.staffSubs(school)) {
        if (incoming.has(sub.out)) continue;
        if (this.outOnly && sub.why !== 'fouled-out') continue;
        if (sub.why === 'fouled-out' && person) {
          this.suggested.push(sub);
          continue;
        }
        if (auto) this.change(school, sub.out, sub.in);
        else this.suggested.push(sub);
      }
    }
  }
  /**
   * What the staff wants: a fouled-out man out for the man of the bench who fits his spot best
   * (hoops-ai.ts standInFit), and each swap it read at the dead ball (hoops-ai.ts swapVerdict)
   * that raises its chance of winning. A game its chance can't move either way goes to the
   * bench (`emptyBench`), except for a person still chasing it: his staff leaves the comeback
   * to him.
   */
  staffSubs(school: string): Sub[] {
    const out: Sub[] = [],
      team = this.team(school),
      plan = team.minutes,
      shooter = (id: string) => this.next?.freeThrows?.shooter === id && this.fouls[id] < FOUL_OUT;
    for (const id of this.floor[school]) {
      if (this.fouls[id] < FOUL_OUT) continue;
      const pos = this.player(id).pos,
        pick = this.enterable(school)
          .filter((b) => !out.some((o) => o.in === b.id))
          .sort((x, y) => {
            if (team.followMinutes && plan) {
              const inRotation = Number(plan[y.id] > 0) - Number(plan[x.id] > 0);
              if (inRotation) return inRotation;
            }
            return standInFit(pos, y) - standInFit(pos, x);
          })[0];
      if (pick) out.push({ team: school, out: id, in: pick.id, why: 'fouled-out' });
    }
    if (team.followMinutes && plan) {
      // Compare actual seconds with each player's share through the next short stint.
      // Looking ahead keeps high-minute starters on at the tip and extends the same shares in OT.
      const elapsed =
          this.period <= 2
            ? this.period * H.HALF - this.clock
            : 2 * H.HALF + (this.period - 2) * OVERTIME - this.clock,
        horizon = elapsed + Math.min(this.clock, 120),
        owed = (id: string) => ((plan[id] ?? 0) / 40) * horizon - this.played[id],
        bench = this.enterable(school)
          .filter((p) => plan[p.id] > 0 && !out.some((s) => s.in === p.id))
          .sort((a, b) => owed(b.id) - owed(a.id)),
        going = this.floor[school]
          .filter((id) => this.fouls[id] < FOUL_OUT && !shooter(id))
          .sort((a, b) => owed(a) - owed(b));
      // Require a minute's difference before swapping back, except as the period runs out.
      for (let i = 0; i < Math.min(going.length, bench.length); i++) {
        if (owed(bench[i].id) - owed(going[i]) <= Math.min(this.clock, 60)) break;
        out.push({ team: school, out: going[i], in: bench[i].id, why: 'rotation' });
      }
      return out;
    }
    const vs = this.swaps[school];
    if (vs?.[0]?.settled) {
      const behind = this.score[school] < this.score[this.other(school)];
      if (behind && this.people.includes(school) && school !== this.staff && !this.simming)
        return out;
      return [
        ...out,
        ...this.emptyBench(school, plan, shooter).filter(
          (s) => s.why !== 'fouled-out' && !out.some((o) => o.out === s.out || o.in === s.in),
        ),
      ];
    }
    // its rotation first: a man who has played a stint more than his share of the game so far
    // sits for the man of the bench owed the most of his, best at his spot (`rotation`)
    out.push(...this.rotation(school, plan, out, shooter));
    if (!vs?.length) return out;
    // then, inside the rotation, every swap that raises its chance of winning, the most first (a
    // man of the bench in for one man only): never a man the rotation has playing past his
    // share for one it owes a stint more than him (`owed`)
    const owed = this.owed(school, plan);
    for (const v of [...vs].sort((x, y) => y.gain - x.gain))
      if (
        v.gain > 0 &&
        owed(v.in) >= 0 &&
        owed(v.out) - owed(v.in) <= STINT &&
        this.floor[school].includes(v.out) &&
        this.fouls[v.out] < FOUL_OUT &&
        !shooter(v.out) &&
        this.enterable(school).some((b) => b.id === v.in) &&
        !out.some((o) => o.in === v.in || o.out === v.out)
      )
        out.push({ team: school, out: v.out, in: v.in, why: v.why });
    return out;
  }
  /** How far each man of a team is behind his rotation's share of the game so far (minutes;
   *  ahead of it below 0): his minutes over 40 (`minutes`, hoops/players.ts minutesFor) as a
   *  share of what the game has played, less what he has played. */
  private owed(school: string, plan: Record<string, number> | undefined) {
    // (what the game has played: its five's seconds, five on the floor the whole way)
    const game =
      this.team(school).roster.reduce((n, r) => n + (this.played[r.player.id] ?? 0), 0) / 5 / 60;
    return (id: string) => ((plan?.[id] ?? 0) * game) / 40 - (this.played[id] ?? 0) / 60;
  }
  /** The staff's rotation at a dead ball (`staffSubs`): each man of its five, the one furthest
   *  past his share first, who has played a stint (`STINT`) more of it than the man of the bench
   *  owed the most comes out for the man of the bench owed a stint more than him who fits his
   *  spot best (hoops-ai.ts standInFit). */
  private rotation(
    school: string,
    plan: Record<string, number> | undefined,
    taken: Sub[],
    shooter: (id: string) => boolean,
  ): Sub[] {
    if (!plan) return [];
    const owed = this.owed(school, plan),
      out: Sub[] = [],
      used = (id: string) => [...taken, ...out].some((o) => o.in === id || o.out === id);
    for (const id of [...this.floor[school]].sort((a, b) => owed(a) - owed(b))) {
      if (used(id) || shooter(id) || this.fouls[id] >= FOUL_OUT) continue;
      const pos = this.player(id).pos,
        pick = this.enterable(school)
          .filter((b) => !used(b.id) && owed(b.id) - owed(id) > STINT)
          .sort((x, y) => standInFit(pos, y) - standInFit(pos, x) || owed(y.id) - owed(x.id))[0];
      if (pick) out.push({ team: school, out: id, in: pick.id, why: 'rotation' });
    }
    return out;
  }
  /** The bench plays out a decided game: the men with the most minutes in the rotation come out
   *  for the men with the fewest, a fouled-out man's place first. */
  private emptyBench(
    school: string,
    plan: Record<string, number> | undefined,
    shooter: (id: string) => boolean,
  ): Sub[] {
    const share = (id: string) => plan?.[id] ?? 0,
      bench = this.enterable(school).sort(
        (a, b) => share(a.id) - share(b.id) || (a.id < b.id ? -1 : 1),
      ),
      out: Sub[] = [];
    const going = [...this.floor[school]]
      .filter((id) => !shooter(id))
      .sort(
        (a, b) =>
          Number(this.fouls[b] >= FOUL_OUT) - Number(this.fouls[a] >= FOUL_OUT) ||
          share(b) - share(a) ||
          (a < b ? -1 : 1),
      );
    for (const id of going) {
      const pick = bench.find((b) => share(b.id) < share(id) || this.fouls[id] >= FOUL_OUT);
      if (!pick) break;
      bench.splice(bench.indexOf(pick), 1);
      out.push({
        team: school,
        out: id,
        in: pick.id,
        why: this.fouls[id] >= FOUL_OUT ? 'fouled-out' : 'decided',
      });
    }
    return out;
  }
  teamOf(id: string) {
    return this.home.roster.some((r) => r.player.id === id) ? this.home.school : this.away.school;
  }
  /** A person's swap at a spot: the man coming in takes the spot of the man going out. */
  private canRelease(id: string) {
    return this.fouls[id] >= FOUL_OUT || (!this.outOnly && this.next?.freeThrows?.shooter !== id);
  }
  swap(school: string, outId: string, inId: string) {
    // only at a dead ball that allows subs, before the next stretch starts
    if (!this.mine(school) || !this.subsOpen || this.started) return false;
    if (typeof outId !== 'string' || typeof inId !== 'string') return false;
    if (!this.canRelease(outId)) return false;
    const ok = this.change(school, outId, inId);
    if (ok) this.note({ op: 'swap', school, out: outId, in: inId });
    return ok;
  }
  private change(school: string, outId: string, inId: string) {
    const i = this.floor[school].indexOf(outId);
    if (i < 0 || this.floor[school].includes(inId)) return false;
    if (!this.enterable(school).some((p) => p.id === inId)) return false;
    this.clearPending(school, outId, inId);
    this.floor[school][i] = inId;
    this.byRole(school);
    this.outAt[outId] = this.runs;
    this.suggested = this.suggested.filter((s) => s.out !== outId);
    this.fresh = true;
    return true;
  }
  /** A five put in the order of its spots in the sets, from its ratings (hoops-ai.ts
   *  roleSpots): each time it changes, every man takes the spot his role is. */
  private byRole(school: string) {
    const five = this.floor[school],
      spots = roleSpots(five.map((id) => this.player(id))),
      next = [...five];
    five.forEach((id, i) => (next[spots[i] - 1] = id));
    this.floor[school] = next;
  }
  /** Whether a team still has to replace a fouled-out man before play goes on. */
  waiting() {
    return this.suggested.some((s) => s.why === 'fouled-out' && this.floor[s.team].includes(s.out));
  }

  /** A call made between stretches, from the timeout sheet (as hoops-controls.ts call). */
  call(school: string, c: string) {
    if (!this.mine(school) || typeof c !== 'string') return false;
    const ok = this.setCall(school, c);
    if (ok) this.note({ op: 'call', school, call: c });
    return ok;
  }
  private setCall(school: string, c: string) {
    const calls = this.calls[school],
      at = c.indexOf(':'),
      kind = c.slice(0, at),
      v = c.slice(at + 1);
    if (!calls || at < 0) return false;
    switch (kind) {
      case 'set':
        if (!SETS[v] && !INBOUNDS[v]) return false;
        if (SETS[v]) calls.set = v;
        return true;
      case 'defense':
        if (!DEFENSES[v]) return false;
        calls.defense = v;
        return true;
      case 'coverage':
        if (!(H.COVERAGES as readonly string[]).includes(v)) return false;
        calls.coverage = v as H.Calls['coverage'];
        return true;
      case 'pressure':
        if (!(H.PRESSURES as readonly string[]).includes(v)) return false;
        calls.pressure = v as H.Calls['pressure'];
        return true;
      case 'pace':
        if (!(H.PACES as readonly string[]).includes(v)) return false;
        calls.pace = v as H.Calls['pace'];
        return true;
      case 'go-to': {
        // 0: the sets go to nobody in particular
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > 5) return false;
        if (n) calls.goTo = n as H.Spot5;
        else delete calls.goTo;
        return true;
      }
    }
    return false;
  }
  /** Idle help on or off for a person's team. */
  help(school: string, on: boolean) {
    if (!this.mine(school) || typeof on !== 'boolean') return;
    this.note({ op: 'help', school, on });
    this.idleHelp = this.idleHelp.filter((s) => s !== school).concat(on ? [school] : []);
  }
  /** Whether a person's staff subs on its own, or only suggests. */
  staffSubsFor(school: string, on: boolean) {
    if (!this.mine(school) || typeof on !== 'boolean') return;
    this.note({ op: 'subs', school, on });
    this.autoSubs = this.autoSubs.filter((s) => s !== school).concat(on ? [school] : []);
  }
  /** Who guards whom, and who to face-guard or sag off (the Matchups tab). */
  matchup(school: string, defender: H.Spot5, takes: H.Spot5) {
    const c = this.calls[school];
    if (
      !c ||
      !this.mine(school) ||
      ![1, 2, 3, 4, 5].includes(defender) ||
      ![1, 2, 3, 4, 5].includes(takes)
    )
      return;
    this.note({ op: 'matchup', school, defender, takes });
    const m = { ...(c.matchups ?? {}) };
    // the man who had him takes the defender's old man, so everyone has one
    const was =
      (Object.keys(m) as unknown as H.Spot5[]).find((d) => (m[d] ?? d) === takes) ??
      ([1, 2, 3, 4, 5] as H.Spot5[]).find((d) => (m[d] ?? d) === takes);
    const mine = m[defender] ?? defender;
    if (was !== undefined) m[was] = mine;
    m[defender] = takes;
    c.matchups = m;
    this.fresh = true;
  }
  guard(school: string, spot: H.Spot5, how: 'face' | 'sag' | 'normal') {
    const c = this.calls[school];
    if (
      !c ||
      !this.mine(school) ||
      ![1, 2, 3, 4, 5].includes(spot) ||
      !['face', 'sag', 'normal'].includes(how)
    )
      return;
    this.note({ op: 'guard', school, spot, how });
    c.faceGuard = (c.faceGuard ?? []).filter((s) => s !== spot);
    c.sagOff = (c.sagOff ?? []).filter((s) => s !== spot);
    if (how === 'face') c.faceGuard.push(spot);
    if (how === 'sag') c.sagOff.push(spot);
  }

  /**
   * The staffs play both teams on to halftime or the final horn. Called while a stretch is being
   * played, that stretch starts over under the staffs (the caller begins it again): whatever was
   * changed during it now comes before it.
   */
  sim(until: SimTo) {
    if (this.over || !['half', 'end'].includes(until)) return;
    if (until === 'half' && this.period >= 2) until = 'end';
    if (this.started) {
      for (const c of this.log) if (c.at === this.n) c.live = false;
      this.started = false;
    }
    this.log.push({ op: 'sim', until, at: this.n, live: false });
    this.simming = until;
  }
  /** A person left: from the next stretch their school's staff plays it, subs and all. */
  leave(school: string) {
    if (!this.mine(school) || this.started) return;
    this.note({ op: 'leave', school });
    this.people = this.people.filter((s) => s !== school);
    if (this.staff === school) this.staff = null;
    this.idleHelp = this.idleHelp.filter((s) => s !== school);
    this.autoSubs = this.autoSubs.filter((s) => s !== school);
    // a foul-out that waited on their choice gets the staff's pick at the next stretch
  }
  private note(c: DistributiveOmit<Command, 'at' | 'live'>) {
    this.log.push({ ...c, at: this.n, live: this.started } as Command);
  }
  /** Whether a person plays this school: only their own team takes their choices. */
  private mine(school: string) {
    return typeof school === 'string' && this.people.includes(school);
  }
  /**
   * Applies a command from a replay's log, the way the person's own call would have: through
   * the same checks, so a record can do nothing the screen couldn't.
   */
  replay(c: Command) {
    if (!c || typeof c !== 'object') return;
    switch (c.op) {
      case 'call':
        return void this.call(c.school, c.call);
      case 'request-swap':
        if (
          this.mine(c.school) &&
          this.floor[c.school].includes(c.out) &&
          this.enterable(c.school).some((p) => p.id === c.in)
        )
          this.queueSwap(c.school, c.out, c.in);
        return;
      case 'swap':
        return void this.swap(c.school, c.out, c.in);
      case 'help':
        return void this.help(c.school, c.on);
      case 'subs':
        return void this.staffSubsFor(c.school, c.on);
      case 'matchup':
        return void this.matchup(c.school, c.defender, c.takes);
      case 'guard':
        return void this.guard(c.school, c.spot, c.how);
      case 'sim':
        return void this.sim(c.until);
      case 'leave':
        return void this.leave(c.school);
      case 'autopilot':
        return void this.setAutopilot(c.school, c.on);
    }
  }

  /**
   * Read the scoreboard through the visible tick. A finished stretch is already in the
   * game totals, so its frame never adds the same credits a second time.
   */
  boxScore(frame?: H.HoopsFrame) {
    const current =
      this.started &&
      frame?.stats?.startTick === this.tick &&
      frame.period === this.period &&
      frame.tick >= this.tick
        ? frame
        : undefined;
    const score = current?.score ?? this.score;
    const stats = current?.stats;
    const players = Object.fromEntries(
      Object.entries(this.box).map(([id, line]) => [id, [...line]]),
    );
    const teamLines = Object.fromEntries(
      Object.entries(this.teamLine).map(([school, line]) => [school, [...line]]),
    );
    for (const [id, slot, amount] of stats?.credits ?? []) {
      if (players[id]) players[id][slot] += amount;
    }
    for (const [school, slot, amount] of stats?.teamCredits ?? []) {
      if (teamLines[school]) teamLines[school][slot] += amount;
    }
    const active = new Set(current?.players.map(({ id }) => id));
    const teams = [this.home, this.away].map((team, index) => {
      const school = team.school;
      const byPeriod = [...this.periods[index]];
      byPeriod[this.period - 1] += score[school] - this.score[school];
      const total = teamLines[school];
      const rows = team.roster.map(({ player, number }) => {
        const { id } = player;
        const starts = team.starters.includes(id);
        const secondsPlayed = this.played[id] + (active.has(id) ? (stats?.seconds ?? 0) : 0);
        const line = players[id];
        for (let i = T.PTS; i < T.LINE_LENGTH; i++) total[i] += line[i];
        return { player, number, starts, secondsPlayed, line };
      });
      return { school, score: score[school], byPeriod, total, rows };
    });
    return { home: teams[0], away: teams[1] };
  }

  /**
   * Each team's box score lines: everyone who played, the starters first, with whole minutes
   * that add up to five men the whole game (hoops/sim.ts fillMinutes).
   */
  lines(school: string): T.HBoxLine[] {
    const length = 40 + Math.max(0, this.period - 2) * 5,
      t = this.team(school),
      men = t.roster.filter(
        (r) => this.played[r.player.id] > 0 || t.starters.includes(r.player.id),
      ),
      mins = fillMinutes(
        men.map((r) => {
          const line = this.box[r.player.id];
          return {
            raw: this.played[r.player.id] / 60,
            least: line[T.FGA] + line[T.FTA] + line[T.PF] > 0 ? 1 : 0,
          };
        }),
        length,
      );
    return men
      .map((r, i) => {
        const s = [...this.box[r.player.id]];
        s[T.MIN] = mins[i];
        s[T.GP] = mins[i] > 0 || this.played[r.player.id] > 0 ? 1 : 0;
        return {
          id: r.player.id,
          name: r.player.name,
          pos: r.player.pos,
          starter: t.starters.includes(r.player.id),
          s,
        };
      })
      .sort((a, b) => Number(b.starter) - Number(a.starter) || b.s[T.MIN] - a.s[T.MIN]);
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
