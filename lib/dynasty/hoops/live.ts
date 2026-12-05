// Real games: a person's basketball games on the schedule played live (docs/LIVE_GAME.md,
// Basketball real games). This is where the live game meets the season: which of the person's
// games can be played now, both teams as the world has them (the roster, the rotation and its
// minutes, the jersey numbers, the staff's style), the floor, and the result written into the
// season the way a simmed game's is, from a replay of what the person did (live/hoops-record.ts).
import type { World } from '../engine';
import { appearanceWithoutPortrait } from '../player-appearance';
import * as CAL from '../calendar';
import type { GameResult } from './sim';
import type { HGame, HPlayer, HSport, HSportState, Pos } from './types';
import * as SE from './season';
import * as RC from './recruiting';
import * as RK from './rankings';
import * as PO from './postseason';
import { roundDay, roundWeek } from './schedule';
import { minutesFor, rotation, rotationMinutes } from './players';
import { hoopsNumbers } from './view';
import { context, hoopsUser, isHoopsHuman, sportState } from './index';
import { realHoops } from '../replay';
import type { GameOptions, GameTeam, HoopsGame } from '../live/hoops-game';
import { roleSpots } from '../live/hoops-ai';
import { replay, type LiveRecord } from '../live/hoops-record';

/**
 * A game a person can play live: `g<index>` for a game on the schedule, `b<id>` for a tournament
 * game (its bracket game's id), with the teams, the floor and the day.
 */
export type LiveGame = {
  key: string;
  sport: HSport;
  /** The two schools; '' for an opponent still to be decided (a round after a bye), and such a
   *  game is never ready. */
  home: string;
  away: string;
  neutral: boolean;
  /** Calendar week and day (0 Monday). */
  wk: number;
  d: number;
  /** An early-season event's name or a tournament round's. */
  ev?: string;
  kind: HGame['k'];
  /** Both schools are people's (online league members): the two play it against each other
   *  online (live/versus.ts). */
  versus?: boolean;
  /** Local Quick Play coaching choices, scoped to the picked schools. */
  lineups?: QuickBasketballLineups;
};

const SPOTS: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];
export type QuickBasketballLineups = Record<
  string,
  { starters: string[]; minutes: Record<string, number> }
>;
type QuickLineup = QuickBasketballLineups[string];
type QuickBasketballTeam = Pick<GameTeam, 'roster' | 'starters'>;

/** The same players, jersey numbers and opening roles as a default Quick Play game. */
export function quickBasketballTeam(players: HPlayer[]): QuickBasketballTeam {
  const order = rotation(players.filter((p) => !p.red));
  const five = bySpot(order.slice(0, 5));
  const starters: string[] = [];
  roleSpots(five).forEach((spot, i) => {
    starters[spot - 1] = five[i].id;
  });
  return { roster: gameRoster(order, players), starters };
}

export function quickBasketballDefault(
  team: QuickBasketballTeam,
  starters = team.starters,
): QuickLineup {
  return {
    starters,
    minutes: Object.fromEntries(
      rotationMinutes(
        team.roster.map(({ player }) => player),
        starters,
      ).map(({ p, min }) => [p.id, min]),
    ),
  };
}

/** Moving a reserve to the first unit hands him the replaced player's starter minutes. */
export function quickBasketballStarter(
  lineup: QuickLineup,
  spot: number,
  incoming: string,
): QuickLineup {
  const starters = [...lineup.starters];
  const outgoing = starters[spot];
  if (!outgoing || incoming === outgoing) return lineup;
  const other = starters.indexOf(incoming);
  starters[spot] = incoming;
  if (other >= 0) {
    starters[other] = outgoing;
    return { ...lineup, starters };
  }
  return {
    starters,
    minutes: {
      ...lineup.minutes,
      [incoming]: lineup.minutes[outgoing] ?? 1,
      [outgoing]: lineup.minutes[incoming] ?? 0,
    },
  };
}

/** Preserve the 200-minute budget when distributing an edit around the rest of the rotation. */
export function quickBasketballMinutes(
  team: QuickBasketballTeam,
  lineup: QuickLineup,
  player: string,
  assigned: number,
): QuickLineup {
  const preferred = quickBasketballDefault(team, lineup.starters).minutes;
  const ids = Object.keys(preferred);
  if (!ids.includes(player)) return lineup;
  const starters = new Set(lineup.starters);
  const minutes = Object.fromEntries(ids.map((id) => [id, lineup.minutes[id] ?? 0]));
  const minimum = (id: string) => Number(starters.has(id));
  const target = Math.max(minimum(player), Math.min(40, Math.round(assigned)));
  const step = Math.sign(target - minutes[player]);
  while (minutes[player] !== target) {
    let best: string | undefined;
    let priority = -Infinity;
    for (const id of ids) {
      if (id === player || (step > 0 ? minutes[id] <= minimum(id) : minutes[id] >= 40)) continue;
      const fit = step * (minutes[id] - preferred[id]);
      if (fit > priority) {
        priority = fit;
        best = id;
      }
    }
    if (!best) break;
    minutes[player] += step;
    minutes[best] -= step;
  }
  return { ...lineup, minutes };
}

function withQuickLineup(team: GameTeam, lineup: QuickLineup | undefined): GameTeam {
  if (!lineup) return team;
  const eligible = new Set(team.roster.map(({ player }) => player.id));
  if (
    lineup.starters.length !== SPOTS.length ||
    new Set(lineup.starters).size !== SPOTS.length ||
    lineup.starters.some((id) => !eligible.has(id) || !(lineup.minutes[id] > 0))
  )
    throw Error('Choose five eligible starters with assigned minutes.');
  const entries = Object.entries(lineup.minutes);
  if (
    entries.some(
      ([id, minutes]) =>
        !eligible.has(id) || !Number.isInteger(minutes) || minutes < 0 || minutes > 40,
    ) ||
    entries.reduce((sum, [, minutes]) => sum + minutes, 0) !== 200
  )
    throw Error('Assign all 200 team minutes in whole minutes.');
  return {
    ...team,
    starters: [...lineup.starters],
    minutes: { ...lineup.minutes },
    followMinutes: true,
    assignedSpots: true,
  };
}

/**
 * The person's next game, if it can be played live: the next one on the schedule, or in a
 * tournament week the next round they are in. `ready` says both teams are set and the week is
 * the one being played; a tournament game whose opponent is still to be decided (a bye, a round
 * later in the week) waits for the days before it.
 */
export function nextLive(w: World, sport: HSport): (LiveGame & { ready: boolean }) | null {
  const s = sportState(w, sport);
  if (!s || w.commissioner || s.offseason) return null;
  const user = hoopsUser(w);
  if (!isHoopsHuman(w, user)) return null;
  const ev = SE.currentEvent(s);
  let next: LiveGame | null = null,
    set = false;
  if (ev.key === 'conftourney' || ev.key === 'ncaa') {
    // the slots list each round as it is set, so the first of the person's is the next
    for (const slot of SE.bracketSlots(s, ev))
      if (slot.g.a === user || slot.g.b === user) {
        next = ofSlot(sport, slot);
        set = true;
        break;
      }
    if (!next) {
      const waiting = pendingRound(s, ev, user);
      next = waiting && { ...waiting, sport };
    }
  } else {
    const real = realHoops.get(s);
    const g = s.games
      .map((g, i) => ({ g, i }))
      .filter(({ g, i }) => (g.h === user || g.a === user) && !RK.played(g) && !real?.get(i))
      .filter(({ g }) => g.k === 'c' || g.k === 'n' || g.k === 'e')
      .sort((a, b) => a.g.wk - b.g.wk || a.g.d - b.g.d)[0];
    if (g) {
      next = ofGame(sport, g.g, g.i);
      set = ev.key === 'games' && ev.wk === g.g.wk;
    }
  }
  // a game that can't be played live at all (a team short of five) isn't offered
  if (!next || refused(w, s, next, user, false)) return null;
  return { ...next, ...versusOf(w, next), ready: set && !refused(w, s, next, user, true) };
}

/** The game a key names, if the person can play it live now. */
export function liveGame(w: World, sport: HSport, key: string): LiveGame {
  const s = sportState(w, sport);
  if (!s) throw Error('This dynasty has no basketball.');
  if (w.commissioner) throw Error('Commissioners watch games. Member schools play them.');
  const user = hoopsUser(w);
  if (!isHoopsHuman(w, user)) throw Error('Only a school a person runs plays live.');
  const ev = SE.currentEvent(s);
  let game: LiveGame | null = null;
  if (typeof key === 'string' && /^g\d+$/.test(key)) {
    const i = Number(key.slice(1)),
      g = s.games[i];
    if (g && !RK.played(g) && !realHoops.get(s)?.get(i) && 'cne'.includes(g.k))
      if (ev.key === 'games' && ev.wk === g.wk) game = ofGame(sport, g, i);
  } else if (
    typeof key === 'string' &&
    key.startsWith('b') &&
    (ev.key === 'conftourney' || ev.key === 'ncaa')
  ) {
    for (const slot of SE.bracketSlots(s, ev))
      if ('b' + slot.g.id === key) {
        game = ofSlot(sport, slot);
        break;
      }
  }
  if (!game) throw Error('That game isn’t ready to play.');
  const why = refused(w, s, game, user, true);
  if (why) throw Error(why);
  return { ...game, ...versusOf(w, game) };
}
/** Whether both schools are people's: the game is played online between them. */
const versusOf = (w: World, g: LiveGame) =>
  g.home && g.away && isHoopsHuman(w, g.home) && isHoopsHuman(w, g.away) ? { versus: true } : {};

/** Whether the world still has this game to play live (it hasn't been played or simmed). */
export function playable(w: World, sport: HSport, key: string) {
  try {
    liveGame(w, sport, key);
    return true;
  } catch {
    return false;
  }
}

/**
 * Why a game of the person's can't be played live: not theirs, a team without five to start, or
 * (`now`) a week the calendar isn't on.
 */
function refused(w: World, s: HSportState, game: LiveGame, user: string, now: boolean) {
  if (game.home !== user && game.away !== user) return 'Choose one of your own games.';
  if (!game.home || !game.away) return now ? 'That game’s opponent isn’t set yet.' : null;
  for (const school of [game.home, game.away])
    if ((RC.rosterOf(s).get(school) ?? []).filter((p) => !p.red).length < 5)
      return `${school} doesn’t have five players to start.`;
  if (now && w.calendar && CAL.today(w) !== CAL.abs(s.year, game.wk))
    return 'That game isn’t ready to play.';
  return null;
}

function ofGame(sport: HSport, g: HGame, i: number): LiveGame {
  return {
    key: 'g' + i,
    sport,
    home: g.h,
    away: g.a,
    neutral: !!g.n,
    wk: g.wk,
    d: g.d,
    ...(g.ev ? { ev: g.ev } : {}),
    kind: g.k,
  };
}
function ofSlot(sport: HSport, slot: SE.BracketSlot): LiveGame {
  const { home, away, neutral } = SE.slotSides(slot);
  return {
    key: 'b' + slot.g.id,
    sport,
    home,
    away,
    neutral,
    wk: slot.wk,
    d: slot.d,
    ev: slot.ev,
    kind: slot.k,
  };
}
/** The person's tournament game later this week whose opponent is still to be decided. */
function pendingRound(s: HSportState, ev: SE.HEvent, user: string): Omit<LiveGame, 'sport'> | null {
  const b =
    ev.key === 'ncaa'
      ? s.post.ncaa
      : Object.values(s.post.conf).find((x) => x.games.some((g) => g.a === user || g.b === user));
  if (!b) return null;
  const alive = !b.games.some((g) => g.w && g.w !== user && (g.a === user || g.b === user));
  const g = b.games.find((x) => !x.w && (x.a === user || x.b === user));
  if (!alive || !g) return null;
  // the round's day from the slots it will be listed in
  const c = s.conferences.find((x) => s.post.conf[x.id] === b);
  const rounds = Math.max(...b.games.map((x) => x.round)) + 1;
  const d = c ? PO.tournamentDays(c, rounds)[g.round] : roundDay(g.round),
    wk = c ? ev.wk : roundWeek(g.round);
  if (wk !== ev.wk) return null;
  return {
    key: 'b' + g.id,
    home: g.a ?? '',
    away: g.b ?? '',
    neutral: true,
    wk,
    d,
    ev: '',
    kind: c ? 't' : 'x',
  };
}

/** A team as the world has it for a game: the roster, the rotation and its minutes, numbers. */
export function liveTeam(s: HSportState, school: string): GameTeam {
  const roster = RC.rosterOf(s).get(school) ?? [],
    players = roster.filter((p) => !p.red),
    program = s.programs[school],
    order = rotation(players, program?.rotation),
    allocation = program?.minuteTargets
      ? rotationMinutes(players, program.rotation, program.minuteTargets)
      : minutesFor(order),
    minutes = Object.fromEntries(allocation.map((m) => [m.p.id, m.min]));
  if (order.length < 5) throw Error(`${school} doesn’t have five players to start.`);
  return {
    school,
    roster: gameRoster(order, roster),
    starters: bySpot(order.slice(0, 5)).map((p) => p.id),
    style: program.style,
    minutes,
    ...(program.minuteTargets && { followMinutes: true }),
  };
}

function gameRoster(order: HPlayer[], roster: HPlayer[]): GameTeam['roster'] {
  const numbers = hoopsNumbers(roster);
  return order.map((player) => ({
    player: player.appearance?.portrait
      ? { ...player, appearance: appearanceWithoutPortrait(player.appearance) }
      : player,
    number: numbers.get(player.id) ?? 0,
  }));
}
/** The starting five by spot, 1 the point through 5: by position, ties to the rotation's order. */
function bySpot(five: HPlayer[]) {
  return five
    .map((p, i) => ({ p, i }))
    .sort((a, b) => SPOTS.indexOf(a.p.pos) - SPOTS.indexOf(b.p.pos) || a.i - b.i)
    .map((x) => x.p);
}

/**
 * Everything a live game is built from: the same on every device for the same world. The people
 * are the schools people run: the person's, or both online.
 */
export function liveOptions(w: World, game: LiveGame): GameOptions {
  const s = sportState(w, game.sport)!,
    user = hoopsUser(w),
    people = versusOf(w, game).versus ? [game.home, game.away] : [user],
    lineups = game.key === 'quick' && people.length === 1 ? game.lineups : undefined;
  return {
    home: withQuickLineup(liveTeam(s, game.home), game.home === user ? lineups?.[user] : undefined),
    away: withQuickLineup(liveTeam(s, game.away), game.away === user ? lineups?.[user] : undefined),
    seed: `${w.seed}:live:${game.sport}:${s.year}:${game.key}:${game.home}:${game.away}`,
    people,
    neutral: game.neutral,
  };
}

/** A finished live game as the season's box score reads it. */
export function liveResult(g: HoopsGame): GameResult {
  const h = g.home.school,
    a = g.away.school;
  return {
    hs: g.score[h],
    as: g.score[a],
    ot: Math.max(0, g.period - 2),
    flow: [...g.flow],
    periods: [[...g.periods[0]], [...g.periods[1]]],
    home: g.lines(h),
    away: g.lines(a),
    team: [[...g.teamLine[h]], [...g.teamLine[a]]],
  };
}

/**
 * A live game goes into the season: the world builds both teams itself, plays the record again
 * (the staffs finish anything the record leaves unplayed) and keeps the result the way a simmed
 * game is kept: the score, the box, everyone's stats, the crowd, the coaches' records and the
 * rivalry, and in a tournament the winner moves on. `versus`: the game two people played online
 * (`hoopsVersus`); otherwise one person's against the computer (`hoopsLive`).
 */
export function commitLive(
  w: World,
  sport: HSport,
  key: string,
  record: LiveRecord,
  versus = false,
) {
  const game = liveGame(w, sport, key);
  if (!!game.versus !== versus)
    throw Error(
      versus
        ? 'That game isn’t between two people.'
        : 'Games between two people are played online between them.',
    );
  const opts = liveOptions(w, game),
    played = replay(opts, checked(record, opts.people), true),
    res = liveResult(played),
    ctx = context(w, sport),
    s = ctx.s,
    rosters = RC.rosterOf(s),
    calib = SE.calibOf(s);
  if (key.startsWith('g')) return SE.playOne(ctx, Number(key.slice(1)), rosters, calib, res);
  for (const slot of SE.bracketSlots(s, SE.currentEvent(s)))
    if ('b' + slot.g.id === key) return SE.playSlot(ctx, slot, rosters, calib, res);
}

/** A record from a device, in the shape a replay reads; anything else is turned away. */
function checked(r: unknown, people: string[]): LiveRecord {
  const x = r as Partial<LiveRecord> | null;
  if (
    !x ||
    typeof x !== 'object' ||
    !x.sides ||
    typeof x.sides !== 'object' ||
    Object.keys(x.sides).sort().join() !== [...people].sort().join() ||
    !Object.values(x.sides).every(
      (list) => Array.isArray(list) && list.every((i) => typeof i === 'string'),
    ) ||
    !Number.isInteger(x.stretches) ||
    typeof x.game !== 'string' ||
    typeof x.stands !== 'string' ||
    !Array.isArray(x.log) ||
    !x.log.every(
      (c) =>
        !!c &&
        typeof c === 'object' &&
        Number.isInteger(c.at) &&
        typeof c.live === 'boolean' &&
        typeof c.op === 'string' &&
        (c.op === 'sim' || people.includes(c.school)),
    )
  )
    throw Error('That game record is not valid.');
  return x as LiveRecord;
}

/** The calendar step that brings a solo dynasty to a game's day (the days before it play). */
export const toGameDay = (s: HSportState, game: LiveGame) => ({
  type: 'advance' as const,
  to: CAL.abs(s.year, game.wk),
  day: game.d,
});
