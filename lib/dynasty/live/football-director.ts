// The game's director (docs/LIVE_GAME.md, game presentation): after each live snap it decides what
// the screen shows before the next call. A hold on the result always; then, only when the play
// earns it, the moment on the player who made it, a celebration, the automatic replay package,
// a player card and the drive summary. It also picks the replay's angles and the moment worth
// slowing down, and a half's highlights. It reads the match and the snap's own events; it never
// draws.
import type { Match, PlayEvent } from '../football';
import { schoolAbbr } from '../logos';
import { STAT_KEYS } from '../statistics';
import type { LiveEvent } from './football';
import type { SnapRecord } from './football-game';

export type Angle = 'yours' | 'end-zone' | 'sideline' | 'all-22';

/** What follows a snap, in order. */
export type Package = {
  /** Seconds to hold on the result at the carrier's framing. */
  hold: number;
  /** A field-level shot of the player who made the play, and its kind. */
  /** The shot on the player who made the play, in slow motion around `at` (the snap's tick). */
  moment: null | {
    kind: 'touchdown' | 'takeaway' | 'safety' | 'field-goal';
    player: string;
    at: number;
  };
  /** The scorer's celebration with his teammates: a defensive score gets the defense's. */
  celebrate: null | { side: 'offense' | 'defense' };
  /** The automatic replay: its angles in order and the tick that decided the play. */
  replay: null | { angles: Angle[]; at: number };
  /** A player card over the hold, for the player who made a big play. */
  card: string | null;
  /** The drive summary after a score or a change of possession. */
  drive: null | { team: string; plays: number; yards: number; seconds: number };
};

const ix = (k: (typeof STAT_KEYS)[number]) => STAT_KEYS.indexOf(k);

/** Points each side scored on the snap. */
function scored(before: { home: number; away: number }, ev: PlayEvent) {
  return { home: ev.homeScore - before.home, away: ev.awayScore - before.away };
}

/** The tick that decided a snap: the catch, the cut, the hit, the strike. */
export function decisive(events: LiveEvent[], ev: PlayEvent): number {
  const find = (...t: string[]) => events.find((e) => t.includes(e.t));
  const last = (...t: string[]) => [...events].reverse().find((e) => t.includes(e.t));
  const e =
    (ev.type === 'interception' && find('interception')) ||
    find('fumble') ||
    (ev.type === 'sack' && find('sack')) ||
    last('touchdown') ||
    find('kick-good', 'kick-missed', 'kick-blocked') ||
    find('catch') ||
    last('broken-tackle', 'missed-tackle') ||
    last('big-hit', 'tackle') ||
    events[events.length - 1];
  return e?.tick ?? 0;
}

/**
 * What the screen shows after a live snap. `before` is the score before it, `prev` the event
 * before it in the match (for the drive), `quarterEnding` whether the half's clock has run out.
 */
export function packageFor(
  m: Match,
  rec: SnapRecord,
  events: LiveEvent[],
  before: { home: number; away: number },
): Package {
  const ev = rec.event!,
    s = scored(before, ev),
    off = rec.setup.offense,
    def = rec.setup.defense,
    offPts = off === m.home ? s.home : s.away,
    defPts = def === m.home ? s.home : s.away,
    td = offPts === 6 || defPts === 6,
    takeaway =
      ev.type === 'interception' ||
      (events.some((e) => e.t === 'recovery') &&
        ev.afterPossession !== ev.offense &&
        rec.kind === 'scrimmage'),
    safety = defPts === 2 && rec.kind === 'scrimmage',
    halfEnds = (ev.quarter === 2 || ev.quarter >= 4) && m.clock === 0,
    fieldGoal = rec.kind === 'field-goal' && offPts === 3,
    sackLate = ev.type === 'sack' && ev.down >= 3,
    big = Math.abs(ev.gain) >= 40 && ['run', 'completion', 'scramble'].includes(ev.type),
    at = decisive(events, ev);
  const player = ev.player ?? '';
  const moment: Package['moment'] = td
    ? { kind: 'touchdown', player: scorer(ev, events, rec), at }
    : takeaway
      ? { kind: 'takeaway', player: takeawayBy(events, rec), at }
      : safety
        ? { kind: 'safety', player, at }
        : fieldGoal && halfEnds
          ? { kind: 'field-goal', player, at }
          : null;
  const replay =
    td || takeaway || sackLate || big
      ? {
          // the angle that shows the decisive moment first
          angles: (ev.type === 'interception' || ev.type === 'completion'
            ? ['end-zone', 'sideline', 'yours']
            : ev.type === 'sack'
              ? ['all-22', 'end-zone']
              : ['sideline', 'end-zone', 'yours']) as Angle[],
          at,
        }
      : null;
  const card = td || takeaway || big || (sackLate && !!player) ? moment?.player || player : null;
  // the drive just ended: a score or the ball changing hands
  const ended =
    rec.kind === 'scrimmage' && (offPts > 0 || defPts > 0 || ev.afterPossession !== ev.offense);
  return {
    hold: 1,
    moment,
    celebrate: td ? { side: offPts === 6 ? 'offense' : 'defense' } : null,
    replay,
    card: card || null,
    drive: ended || fieldGoal ? driveOf(m, off, m.events.indexOf(ev)) : null,
  };
}

/** The scorer of a touchdown: the man who crossed with the ball. */
function scorer(ev: PlayEvent, events: LiveEvent[], rec: SnapRecord) {
  if (ev.type === 'completion' && ev.target) return ev.target;
  // the last man the ball reached: a handoff, a catch, a pick, a recovery
  const last = [...events]
    .reverse()
    .find((e) => ['catch', 'interception', 'recovery', 'handoff', 'pitch'].includes(e.t));
  const slot = !last ? -1 : 'to' in last ? last.to : 'by' in last ? last.by : -1;
  return slotId(rec, slot) || ev.player || '';
}
function takeawayBy(events: LiveEvent[], rec: SnapRecord) {
  const e = events.find((x) => x.t === 'interception' || x.t === 'recovery');
  return e && 'by' in e ? slotId(rec, e.by) : '';
}
/** The athlete in a slot: the offense's eleven fill slots 0 to 10, the defense's 11 to 21, in
 *  the order their lineups list them. */
export function slotId(rec: SnapRecord, slot: number) {
  if (slot < 0) return '';
  const side = slot < 11 ? rec.setup.offense : rec.setup.defense;
  return rec.setup.lineups[side]?.[slot % 11]?.athlete.id ?? '';
}

/** The drive that just ended: its plays, yards and time, from the match's events. */
export function driveOf(m: Match, team: string, last: number) {
  let plays = 0,
    yards = 0,
    first = last;
  for (let i = last; i >= 0; i--) {
    const e = m.events[i];
    if (e.offense !== team || e.type === 'kickoff' || e.type === 'try' || e.type === 'period')
      break;
    if (
      ['run', 'completion', 'incomplete', 'sack', 'scramble', 'interception', 'penalty'].includes(
        e.type,
      )
    ) {
      plays++;
      yards += e.type === 'interception' ? 0 : e.gain;
    }
    first = i;
  }
  const start = m.events[first],
    end = m.events[last],
    length = 900;
  // the clock is read before each snap: a drive across a quarter break adds the new quarter's
  const seconds =
    !start || !end
      ? 0
      : start.quarter === end.quarter
        ? start.clock - end.clock
        : start.clock + (length - end.clock);
  return { team, plays, yards, seconds };
}

/** A player's line in this game, the way a card reads it. */
export function gameLine(m: Match, id: string): { label: string; value: string }[] {
  const row = m.stats[id];
  if (!row) return [];
  const v = row[4],
    g = (k: (typeof STAT_KEYS)[number]) => v[ix(k)] ?? 0,
    pos = row[2];
  if (pos === 'QB' && g('passAttempts'))
    return [
      { label: 'Passing', value: `${g('completions')} of ${g('passAttempts')}` },
      { label: 'Yards', value: String(g('passYards')) },
      { label: 'TD', value: String(g('passTD')) },
    ];
  if (g('rushAttempts') >= g('receptions') && g('rushAttempts'))
    return [
      { label: 'Carries', value: String(g('rushAttempts')) },
      { label: 'Yards', value: String(g('rushYards')) },
      { label: 'TD', value: String(g('rushTD')) },
    ];
  if (g('receptions'))
    return [
      { label: 'Catches', value: String(g('receptions')) },
      { label: 'Yards', value: String(g('recYards')) },
      { label: 'TD', value: String(g('recTD')) },
    ];
  if (g('fieldGoalAttempts') || g('xpAttempts'))
    return [
      { label: 'Field Goals', value: `${g('fieldGoals')} of ${g('fieldGoalAttempts')}` },
      { label: 'Extra Points', value: `${g('xp')} of ${g('xpAttempts')}` },
    ];
  return [
    { label: 'Tackles', value: String(g('tackles')) },
    { label: 'Sacks', value: String(g('sacks')) },
    { label: 'Interceptions', value: String(g('interceptions')) },
  ];
}

/** The plays worth showing again from a stretch of the game: scores, takeaways and the
 *  longest gains, at most `n`, in the order they happened. */
export function highlights(snaps: SnapRecord[], from = 0, n = 4) {
  const scored = snaps
    .slice(from)
    .filter((r) => r.event && r.kind === 'scrimmage')
    .map((r) => {
      const e = r.event!;
      const w =
        (e.text.includes('touchdown') ? 60 : 0) +
        (e.type === 'interception' ? 50 : 0) +
        (e.text.toLowerCase().includes('fumble') ? 40 : 0) +
        Math.abs(e.gain);
      return { r, w };
    })
    .filter((x) => x.w >= 20)
    .sort((a, b) => b.w - a.w)
    .slice(0, n)
    .map((x) => x.r);
  return snaps.filter((r) => scored.includes(r));
}

/** The player of the game: the biggest line on the winning side. */
export function playerOfGame(m: Match) {
  const win = m.homeScore >= m.awayScore ? m.home : m.away;
  let best = '',
    top = -1;
  for (const [id, row] of Object.entries(m.stats)) {
    if (row[3] !== win) continue;
    const v = row[4],
      g = (k: (typeof STAT_KEYS)[number]) => v[ix(k)] ?? 0;
    const w =
      g('passYards') * 0.04 +
      g('passTD') * 4 +
      g('rushYards') * 0.1 +
      g('rushTD') * 6 +
      g('recYards') * 0.1 +
      g('recTD') * 6 +
      g('tackles') * 0.8 +
      g('sacks') * 4 +
      g('interceptions') * 5 +
      g('defTD') * 6 -
      g('passINT') * 4;
    if (w > top) {
      top = w;
      best = id;
    }
  }
  return best;
}

/** A game clock the way the screen shows it: minutes and seconds ("0:42"). */
export const clockText = (s: number) => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/** One button on a flag's card: what it chooses and what it says it leads to. */
export type FlagChoice = {
  accept: boolean;
  runoff?: boolean;
  save?: boolean;
  /** The points of a try kept, the foul's yards taken on the kickoff instead. */
  kick?: boolean;
  label: string;
};

/**
 * The buttons on a flag's card for the person deciding it: Accept and Decline, each with what
 * it leads to; with the 10-second runoff theirs as well, Accept splits into taking it and not,
 * each with the clock it leaves; on a foul that is enforced, only the runoff's two; on a try
 * that scored, the points kept with the foul's `kick` yards on the kickoff as well. The best one
 * for their side (as its staff reckons) is `best`.
 */
export function flagChoices(
  m: Match,
  play: PlayEvent,
  pen: { accept: PlayEvent; choice: string | null },
  mine: boolean,
  runoff: { left: number; after: number } | null,
  best: { accept: boolean; runoff: boolean; kick?: boolean },
  kick = 0,
) {
  const took = flagOutcome(m, pen.accept),
    choices: FlagChoice[] = [];
  if (runoff) {
    const yes = `${clockText(runoff.after)} Left`,
      no = `${clockText(runoff.left)} Left`;
    if (mine) {
      choices.push(
        { accept: true, runoff: true, label: `Accept + 10-Second Runoff: ${took}, ${yes}` },
        { accept: true, runoff: false, label: `Accept, No Runoff: ${took}, ${no}` },
      );
    } else
      choices.push(
        { accept: true, runoff: true, label: `10-Second Runoff: ${yes}` },
        { accept: true, runoff: false, label: `No Runoff: ${no}` },
      );
  } else choices.push({ accept: true, label: `Accept: ${took}` });
  if (mine && kick)
    choices.push({
      accept: true,
      kick: true,
      label: `On the Kickoff: Points Stand, ${kick} ${kick === 1 ? 'Yard' : 'Yards'}`,
    });
  if (mine) choices.push({ accept: false, label: `Decline: ${flagOutcome(m, play)}` });
  const at = choices.findIndex(
    (c) =>
      c.accept === best.accept &&
      !!c.kick === !!best.kick &&
      (!runoff || !c.accept || c.runoff === best.runoff),
  );
  return { choices, best: Math.max(0, at) };
}
/** The buttons on the card for a fouling person the other side takes the 10-second runoff on:
 *  a timeout that keeps the seconds, or the runoff; `best` the one their staff would take. */
export function saveChoices(save: { left: number; after: number }, best: boolean) {
  const choices: FlagChoice[] = [
    { accept: true, runoff: true, save: true, label: `Timeout: ${clockText(save.left)} Left` },
    {
      accept: true,
      runoff: true,
      save: false,
      label: `10-Second Runoff: ${clockText(save.after)} Left`,
    },
  ];
  return { choices, best: best ? 0 : 1 };
}

/**
 * One outcome of a flag, the way a choice shows it: a score, the other team's ball, or the down
 * and distance and the spot ("2nd & 20, SOU 15").
 */
export function flagOutcome(m: Match, ev: PlayEvent) {
  const pts = ev.homeScore + ev.awayScore - m.homeScore - m.awayScore,
    by = ev.homeScore > m.homeScore ? m.home : m.away,
    team = ev.afterPossession,
    rival = team === m.home ? m.away : m.home,
    spot = ev.afterSpot,
    at =
      spot === 50
        ? 'Midfield'
        : spot < 50
          ? `${schoolAbbr(team)} ${spot}`
          : `${schoolAbbr(rival)} ${100 - spot}`;
  if (pts > 0)
    return `${pts >= 6 ? 'Touchdown' : pts === 3 ? 'Field Goal' : 'Safety'}, ${schoolAbbr(by)}`;
  if (team !== ev.offense) return `${schoolAbbr(team)} Ball, ${at}`;
  const down = ['1st', '2nd', '3rd', '4th'][ev.afterDown - 1] ?? '4th',
    goal = ev.afterDistance >= 100 - spot;
  return `${down} & ${goal ? 'Goal' : ev.afterDistance}, ${at}`;
}
