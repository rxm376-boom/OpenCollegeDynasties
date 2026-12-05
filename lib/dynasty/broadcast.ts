// Turns a recorded play-by-play log into broadcast "shots": where each snap happens on the
// field, where the ball ends up, who scores and what the score bug shows. The sim stays the
// source of truth: every end spot comes from the logged result, so the picture always matches
// the box score. Pure data, no rendering; broadcast-motion.ts adds player movement.
import type { PlayEvent } from './football';
import { playOf, callOf } from './playbook';

/** Field x in yards: 0 is midfield, ±50 the goal lines, ±60 the end lines. z is across the field. */
export const FIELD = { half: 50, endzone: 10, width: 160 / 3, hash: 20 / 3 } as const;
export type ShotKind =
  | 'scrimmage'
  | 'kickoff'
  | 'onside'
  | 'punt'
  | 'field-goal'
  | 'extra-point'
  | 'two-point'
  | 'penalty'
  | 'card';
export type Board = {
  homeScore: number;
  awayScore: number;
  quarter: number;
  clock: number;
  possession: string;
  down: number;
  distance: number;
  /** Ball spot in the possessing team's yards (0 own goal line, 100 opponent goal line). */
  spot: number;
  timeouts: Record<string, number>;
  /** What the down-and-distance box reads, such as "3rd & 7", "Kickoff" or "PAT". */
  situation: string;
  /** The kind of snap the situation describes ('kickoff', 'try' or '' for scrimmage). */
  type: string;
};
export type Shot = {
  i: number;
  event: PlayEvent;
  kind: ShotKind;
  /** Scrimmage play family as logged: run, completion, incomplete, sack, scramble, kneel, spike, interception. */
  play: string;
  offense: string;
  defense: string;
  /** +1 when the offense (the receiving team on kickoffs) attacks toward +x. */
  dir: 1 | -1;
  /** All spots below are in the offense's yards (see Board.spot); toField() converts them. */
  los: number;
  lineToGain: number | null;
  /** Where the ball is finally dead, in the offense's yards (beyond 100 or below 0 is an end zone). */
  end: number;
  /** Air yards to the catch or target point for passes; landing point for kicks. */
  air: number;
  /** Where the ball changed hands (fumble spot, interception catch, kick catch). */
  change: number | null;
  /** The team that has the ball when the play ends. */
  finalTeam: string;
  turnover: boolean;
  fumble: boolean;
  touchdown: string | null;
  safety: boolean;
  touchback: boolean;
  good: boolean | null;
  firstDown: boolean;
  outOfBounds: boolean;
  big: boolean;
  /** Lateral field position (z) of the ball at the snap and where it ends. */
  z0: number;
  z1: number;
  personnel: string;
  formation: string;
  /** The called formation and defensive call: where all 22 line up at the snap. */
  formationId?: string;
  callId?: string;
  side: number;
  depth: number;
  family: string;
  defensePersonnel: string;
  shell: number;
  carrier?: string;
  target?: string;
  seed: number;
  before: Board;
  after: Board;
  /** Headline for graphics: TOUCHDOWN, INTERCEPTION, FLAG and so on. */
  banner: string | null;
  /** Title for a full-screen card (timeouts, period breaks, final). */
  card: string | null;
  /** Drive summary shown after a scoring drive. */
  drive: { team: string; plays: number; yards: number; seconds: number; result: string } | null;
};

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : '4th');
/** Teams switch ends each quarter; in overtime both attack the same end zone. */
export function attacksRight(team: string, home: string, quarter: number) {
  if (quarter > 4) return true;
  return (team === home) === (quarter % 2 === 1);
}
/** Converts a spot in a team's yards to field x. */
export function toField(spot: number, dir: 1 | -1) {
  return dir * (spot - 50);
}
export function hashSeed(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}
export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
function spotLabel(spot: number, team: string, other: string, abbr: (s: string) => string) {
  const s = Math.round(spot);
  if (s === 50) return 'Midfield';
  return s < 50 ? abbr(team) + ' ' + s : abbr(other) + ' ' + (100 - s);
}
export function situation(
  e: Pick<PlayEvent, 'down' | 'distance' | 'spot'>,
  type: string,
  team: string,
  other: string,
  abbr: (s: string) => string = (s) => s,
) {
  if (type === 'kickoff' || type === 'onside') return 'Kickoff';
  if (type === 'try') return 'PAT';
  const goal = e.distance >= 100 - e.spot;
  return (
    ordinal(e.down) +
    ' & ' +
    (goal ? 'Goal' : e.distance < 1 ? 'Inches' : Math.round(e.distance)) +
    ' · ' +
    spotLabel(e.spot, team, other, abbr)
  );
}

/** Builds every shot of a game, in log order. abbr shortens school names for graphics. */
export function buildBroadcast(
  plays: PlayEvent[],
  home: string,
  away: string,
  abbr: (s: string) => string = (s) => s,
): Shot[] {
  const shots: Shot[] = [],
    timeouts: Record<string, number> = { [home]: 3, [away]: 3 };
  let homeScore = 0,
    awayScore = 0,
    z = 0,
    half = 1,
    drive: { team: string; plays: number; start: number; clock: number; quarter: number } | null =
      null;
  const other = (s: string) => (s === home ? away : home);
  for (let i = 0; i < plays.length; i++) {
    const e = plays[i],
      next = plays[i + 1],
      off = e.offense,
      def = e.defense || other(off),
      dir: 1 | -1 = attacksRight(off, home, e.quarter) ? 1 : -1,
      text = e.text || '',
      seed = hashSeed(home + away + ':' + e.n),
      r = random(seed),
      call = playOf(e.offenseCall),
      dcall = callOf(e.defenseCall),
      scored = e.homeScore + e.awayScore > homeScore + awayScore,
      scorer =
        e.homeScore > homeScore ? home : e.awayScore > awayScore ? away : (null as string | null),
      td = scored && / Touchdown\.| Returned for a touchdown\./.test(text);
    const quarterHalf = e.quarter <= 2 ? 1 : e.quarter <= 4 ? 2 : 3;
    if (quarterHalf !== half) {
      half = quarterHalf;
      timeouts[home] = timeouts[away] = half === 3 ? 1 : 3;
    }
    const before: Board = {
      homeScore,
      awayScore,
      quarter: e.quarter,
      clock: e.clock,
      possession: off,
      down: e.down,
      distance: e.distance,
      spot: e.spot,
      timeouts: { ...timeouts },
      situation: situation(e, e.type, off, def, abbr),
      type: e.type === 'kickoff' || e.type === 'onside' || e.type === 'try' ? e.type : '',
    };
    let kind: ShotKind = 'scrimmage',
      play = e.type,
      los = e.spot,
      end = e.spot,
      air = 0,
      change: number | null = null,
      turnover = false,
      fumble = false,
      safety = false,
      touchback = false,
      good: boolean | null = null,
      firstDown = false,
      banner: string | null = null,
      card: string | null = null;
    // A spot in the after-play possession's yards, converted to the offense's yards.
    const finalTeam = e.afterPossession || off;
    const afterEnd = () => (e.afterPossession === off ? e.afterSpot : 100 - e.afterSpot);
    switch (e.type) {
      case 'timeout':
        kind = 'card';
        card = 'Timeout · ' + text.replace(' calls timeout.', '');
        for (const s of [home, away])
          if (text.startsWith(s + ' calls')) timeouts[s] = Math.max(0, timeouts[s] - 1);
        break;
      case 'two-minute':
        kind = 'card';
        card = 'Two-minute timeout';
        break;
      case 'period':
        kind = 'card';
        card = text.startsWith('Final')
          ? 'Final'
          : text.startsWith('Overtime')
            ? 'Overtime'
            : e.quarter === 2
              ? 'Halftime'
              : 'End of ' + ordinal(e.quarter) + ' quarter';
        break;
      case 'kickoff': {
        kind = 'kickoff';
        los = 65;
        touchback = text.startsWith('Touchback');
        const start = td ? 100 : e.afterSpot;
        end = touchback ? -4 : td ? 103 : start;
        air = touchback ? -6 : clamp(start - e.gain, 0, 15);
        change = air;
        break;
      }
      case 'onside': {
        kind = 'onside';
        los = 65;
        end = afterEnd();
        air = 54;
        change = 54;
        turnover = e.afterPossession !== off;
        break;
      }
      case 'punt': {
        kind = 'punt';
        const landing = e.spot + e.gain;
        touchback = landing >= 100;
        air = touchback ? Math.min(landing, 105) : landing;
        change = air;
        end = td ? -3 : touchback ? air : afterEnd();
        if (!touchback && !td) end = Math.min(end, air);
        break;
      }
      case 'field-goal': {
        kind = 'field-goal';
        good = text.includes('is good');
        end = good ? e.spot : afterEnd();
        air = 110;
        banner = good ? 'Field goal good' : 'No good';
        break;
      }
      case 'try': {
        if (e.offenseCall === 'Two-point pass' || e.offenseCall === 'Two-point run') {
          const run = e.offenseCall === 'Two-point run';
          kind = 'two-point';
          good = scored;
          play = run ? 'run' : good ? 'completion' : 'incomplete';
          air = run ? 0 : good ? 4 : 5;
          end = good ? 101 : e.spot;
          banner = good ? 'Two-point good' : 'Two-point no good';
        } else {
          kind = 'extra-point';
          good = scored;
          air = 110;
          end = e.spot;
        }
        los = e.spot;
        break;
      }
      case 'penalty': {
        kind = 'penalty';
        end = afterEnd();
        banner = 'Flag';
        break;
      }
      default: {
        // Scrimmage plays: run, completion, incomplete, sack, scramble, kneel, spike, interception.
        const line = e.spot + e.gain;
        fumble = text.includes('Fumble recovered by');
        if (e.type === 'interception') {
          const depth = call ? Math.max(6, call.depth) : 12,
            estimate = clamp(e.spot + depth + (r() - 0.5) * 8, e.spot + 3, 104);
          turnover = true;
          end = td ? -3 : e.afterSpot === 20 && estimate >= 99 ? estimate : afterEnd();
          air = Math.max(end, Math.min(estimate, 99)) - e.spot;
          if (end > 99) {
            air = end - e.spot;
            touchback = true;
          }
          change = e.spot + air;
          banner = td ? 'Pick six' : 'Interception';
        } else if (fumble) {
          turnover = true;
          change = line;
          end = td ? -3 : afterEnd();
          banner = td ? 'Fumble · Touchdown' : 'Fumble';
        } else if (e.type === 'incomplete' || e.type === 'spike') {
          end = e.spot;
          air =
            e.type === 'spike'
              ? 1
              : clamp((call ? call.depth : 10) + (r() - 0.5) * 8, 2, 104 - e.spot);
        } else if (td) {
          end = 100 + clamp(line - 100 + 1 + r() * 2, 1, 6);
        } else if (line <= 0) {
          safety = true;
          end = -1 - r();
        } else end = line;
        if (e.type === 'completion') {
          const depth = call ? call.depth : 8;
          air = clamp(
            depth < 0 ? depth : Math.min(e.gain, depth + (r() - 0.5) * 6),
            -6,
            Math.min(e.gain, 100 - e.spot + 4),
          );
          if (e.gain <= 0) air = Math.min(air, e.gain - 1);
        }
        if (text.includes('Turnover on downs')) banner = 'Turnover on downs';
        else if (e.type === 'sack') banner = 'Sack';
        firstDown =
          !turnover &&
          !td &&
          e.afterPossession === off &&
          e.afterDown === 1 &&
          e.type !== 'incomplete' &&
          line >= e.spot + e.distance - 0.01;
      }
    }
    if (td) banner = banner && banner !== 'Fumble' ? banner : 'Touchdown';
    if (safety || (scored && /Safety\./.test(text))) {
      safety = true;
      banner = 'Safety';
    }
    const line = e.spot + e.distance;
    const z0 = clamp(z, -FIELD.hash, FIELD.hash);
    let z1 = z0;
    if (kind === 'scrimmage' || kind === 'kickoff' || kind === 'punt' || kind === 'onside') {
      const travel = Math.abs(end - (kind === 'scrimmage' ? los : (change ?? los)));
      z1 = z0 + (r() - 0.5) * Math.min(34, 6 + travel * 0.8);
      if (kind !== 'scrimmage') z1 = (r() - 0.5) * 30;
    }
    const outOfBounds =
      kind === 'scrimmage' &&
      !td &&
      !turnover &&
      ['run', 'completion', 'scramble'].includes(play) &&
      r() < 0.13;
    if (outOfBounds) z1 = Math.sign(z1 || 1) * (FIELD.width / 2 + 0.6);
    z1 = clamp(z1, -FIELD.width / 2 - 1, FIELD.width / 2 + 1);
    if (kind !== 'card') z = kind === 'field-goal' || kind === 'extra-point' ? 0 : z1;
    if (e.afterPossession !== off || td || scored) z = 0;
    homeScore = e.homeScore;
    awayScore = e.awayScore;
    // Drive bookkeeping for the post-score summary.
    let summary: Shot['drive'] = null;
    if (kind === 'scrimmage' || kind === 'penalty' || kind === 'field-goal') {
      if (!drive || drive.team !== off)
        drive = { team: off, plays: 0, start: e.spot, clock: e.clock, quarter: e.quarter };
      if (kind !== 'penalty') drive.plays++;
      if (scored && scorer === off) {
        const left = next && next.quarter === e.quarter ? next.clock : e.clock;
        summary = {
          team: off,
          plays: drive.plays,
          yards: Math.round(Math.min(100, end) - drive.start),
          seconds:
            e.quarter > 4 ? 0 : Math.max(0, (e.quarter - drive.quarter) * 900 + drive.clock - left),
          result: td ? 'Touchdown' : 'Field goal',
        };
      }
      if (e.afterPossession !== off || scored) drive = null;
    } else if (kind !== 'card') drive = null;
    const afterTeam = e.afterPossession || off,
      afterType = ['kickoff', 'onside', 'try'].includes(next?.type || '') ? next!.type : '',
      after: Board = {
        homeScore,
        awayScore,
        quarter: next ? next.quarter : e.quarter,
        clock: next ? next.clock : e.clock,
        possession: afterTeam,
        down: e.afterDown,
        distance: e.afterDistance,
        spot: e.afterSpot,
        timeouts: { ...timeouts },
        situation:
          e.type === 'period' && text.startsWith('Final')
            ? 'Final'
            : situation(
                { down: e.afterDown, distance: e.afterDistance, spot: e.afterSpot },
                afterType,
                afterTeam,
                other(afterTeam),
                abbr,
              ),
        type: afterType,
      };
    const gainedBig =
      (kind === 'scrimmage' && Math.abs(end - los) >= 20 && !turnover) ||
      ((kind === 'kickoff' || kind === 'punt') &&
        !touchback &&
        Math.abs(end - (change ?? 0)) >= 35);
    shots.push({
      i,
      event: e,
      kind,
      play,
      offense: off,
      defense: def,
      dir,
      los,
      lineToGain: kind === 'scrimmage' || kind === 'penalty' ? (line >= 100 ? null : line) : null,
      end,
      air,
      change,
      finalTeam,
      turnover,
      fumble,
      touchdown: td ? scorer : null,
      safety,
      touchback,
      good,
      firstDown,
      outOfBounds,
      big: td || turnover || safety || gainedBig,
      z0,
      z1,
      personnel: call?.personnel || '11',
      formation: call?.formation || 'Shotgun',
      ...(call && call.kind !== 'special' ? { formationId: call.formationId } : {}),
      ...(dcall ? { callId: dcall.id } : {}),
      side: call?.side || (r() < 0.5 ? -1 : 1),
      depth: call?.depth ?? 8,
      family: call?.family || 'zone',
      defensePersonnel: dcall?.personnel || '4–2–5',
      shell: dcall?.shell ?? 2,
      carrier: e.player,
      target: e.target,
      seed,
      before,
      after,
      banner,
      card,
      drive: summary,
    });
  }
  return shots;
}

/** The team that possesses the ball at the dead spot of a shot, and that spot in its own yards. */
export function deadBall(s: Shot) {
  const swap = s.finalTeam !== s.offense;
  return { team: s.finalTeam, spot: swap ? 100 - s.end : s.end };
}
