// Sample matchups for the live engines: two made-up teams of players drawn at a level, set up
// for one football snap or one basketball stretch. The engine tests and the sample clips use
// them; a real game builds its setups from the match.
import type { Athlete } from '../football';
import { generate } from '../ratings';
import type { HPlayer, Pos } from '../hoops/types';
import { ratingsFor } from '../hoops/players';
import { seeded } from '../engine';
import { liveCall, livePlay } from '../playbook';
import { alignAgainst } from '../plays';
import { SPECIAL } from '../plays/special';
import type { Alignment, Position, SnapKind, SnapSetup } from './football';
import { COURT, type Spot5, type StretchSetup } from './hoops';
import type { GameTeam } from './hoops-game';
import { CALM, density } from '../weather';
import { sideOf, TEMPO_BETWEEN, usualDriveSeconds } from './football-value';

/** What each sample staff knows of the kickers: each side's kicker and punter at its level. */
const seenAt = (level: number[]) => {
  const at = (l: number) => sideOf({ power: l, accuracy: l }, l, density(CALM));
  return {
    Home: { own: at(level[0]), them: at(level[1]) },
    Away: { own: at(level[1]), them: at(level[0]) },
  };
};
/** The drives a sample snap's game has left from its quarter and clock: the time left in
 *  regulation (four quarters of fifteen minutes, NCAA) at a usual drive's pace; in overtime, the
 *  other side's turn. */
const drivesAt = (quarter: number, clock: number) =>
  quarter > 4
    ? 1
    : (Math.max(0, 4 - quarter) * 900 + clock) / usualDriveSeconds(TEMPO_BETWEEN.plain); // @rule: four quarters of fifteen minutes

/** The sample snap: shotgun inside zone against a four-down Cover 3. */
const PLAY = 'gun-doubles--inside-zone',
  CALL = 'over--cover-3-sky';

/** The height (inches) and weight each position is drawn at. */
const BODY: Record<Position, [number, number]> = {
  QB: [75, 220],
  RB: [70, 210],
  WR: [73, 192],
  TE: [77, 250],
  OL: [77, 310],
  DL: [75, 285],
  LB: [74, 232],
  CB: [71, 187],
  S: [72, 203],
  K: [72, 195],
  P: [74, 205],
};

/** The first jersey number each position wears here, counting up man by man: in the ranges
 *  that make a man eligible for a pass or not (0-49 and 80-99 are). */
const NUMBER_FROM: Record<Position, number> = {
  QB: 7,
  RB: 21,
  WR: 1,
  TE: 85,
  OL: 50,
  DL: 90,
  LB: 40,
  CB: 20,
  S: 30,
  K: 38,
  P: 39,
};

function eleven(school: string, players: Alignment[], level: number) {
  const worn: Partial<Record<Position, number>> = {};
  return players.map((a) => {
    const [height, weight] = BODY[a.position];
    const id = `${school}-${a.spot}`;
    const athlete: Athlete = {
      id,
      name: `${school} ${a.spot}`,
      position: a.position,
      ability: level,
      ratings: generate(id, a.position, level, weight),
      fit: 1,
      height,
      weight,
    };
    const n = (worn[a.position] = (worn[a.position] ?? -1) + 1);
    return { athlete, spot: a.spot, number: NUMBER_FROM[a.position] + n * 2 };
  });
}

/** One snap: inside zone against Cover 3 from the offense's own 35. */
export function sampleSnap(
  seed = 'sample',
  o: Partial<SnapSetup> = {},
  level = [78, 78],
): SnapSetup {
  const play = livePlay(o.offensePlay ?? PLAY)!,
    call = liveCall(o.defensePlay ?? CALL)!;
  return {
    kind: 'scrimmage',
    tick: 0,
    seed,
    offense: 'Home',
    defense: 'Away',
    home: 'Home',
    score: { Home: 0, Away: 0 },
    quarter: 1,
    n: 1,
    spot: 35,
    mark: 0,
    line: 0,
    hash: 0,
    attack: 1,
    down: 1,
    distance: 10,
    clock: 900,
    playClock: 25,
    offensePlay: play.id,
    defensePlay: call.id,
    lineups: {
      Home: eleven('Home', play.formation.players, level[0]),
      Away: eleven('Away', alignAgainst(call, play.formation), level[1]),
    },
    drivesLeft: drivesAt(o.quarter ?? 1, o.clock ?? 900),
    people: [],
    weather: CALM,
    noise: 0,
    seen: seenAt(level),
    ...o,
  };
}

/** The units each sample kick uses, and where the ball is (the kicking team's yards). */
const KICKS: Partial<Record<SnapKind, [kicking: string, receiving: string, spot: number]>> = {
  kickoff: ['kickoff', 'return-middle', 35],
  onside: ['onside', 'hands-team', 35],
  punt: ['punt', 'punt-return', 30],
  'field-goal': ['field-goal', 'fg-block-middle', 75],
  'extra-point': ['extra-point', 'fg-block-middle', 97],
};

/** One kick: a kickoff from the 35, a punt from the 30, a field goal from the 25 (a 42-yarder)
 *  or a try. `o` can name other units (offensePlay for the kicking team, defensePlay for the
 *  receiving team). */
export function sampleKick(
  kind: SnapKind,
  seed = 'sample',
  o: Partial<SnapSetup> = {},
  level = [78, 78],
): SnapSetup {
  const [k, r, spot] = KICKS[kind]!,
    kicking = SPECIAL[o.offensePlay ?? k],
    receiving = SPECIAL[o.defensePlay ?? r];
  return {
    kind,
    tick: 0,
    seed,
    offense: 'Home',
    defense: 'Away',
    home: 'Home',
    score: { Home: 0, Away: 0 },
    quarter: 1,
    n: 1,
    spot,
    mark: 0,
    line: 0,
    hash: 0,
    attack: 1,
    down: kind === 'punt' || kind === 'field-goal' ? 4 : 1,
    distance: kind === 'extra-point' ? 3 : 10,
    clock: 900,
    playClock: 25,
    offensePlay: kicking.id,
    defensePlay: receiving.id,
    lineups: {
      Home: eleven('Home', kicking.players, level[0]),
      Away: eleven('Away', receiving.players, level[1]),
    },
    drivesLeft: drivesAt(o.quarter ?? 1, o.clock ?? 900),
    people: [],
    weather: CALM,
    noise: 0,
    seen: seenAt(level),
    ...o,
  };
}

const HOOPS_BODY: Record<Pos, [number, number]> = {
  PG: [74, 185],
  SG: [77, 200],
  SF: [79, 215],
  PF: [81, 230],
  C: [84, 250],
};
const FIVE: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function five(school: string, level: number) {
  const r = seeded(school + level);
  return FIVE.map((pos, i) => {
    const [ht, wt] = HOOPS_BODY[pos];
    // each position's shape: guards handle and shoot, bigs rebound and protect the rim
    const ratings = ratingsFor(pos, level, r);
    const player = {
      id: `${school}-${pos}`,
      name: `${school} ${pos}`,
      school,
      pos,
      year: 2,
      ht,
      wt,
      r: ratings,
      pot: level,
      ovr: level,
      state: '',
    } as unknown as HPlayer;
    return { player, pos, spot: (i + 1) as Spot5, number: 1 + i * 11, energy: 1 };
  });
}

/** One stretch: the home team inbounds after the away team scored. */
export function sampleStretch(
  seed = 'sample',
  o: Partial<StretchSetup> = {},
  level = [75, 75],
): StretchSetup {
  return {
    restart: 'after-make',
    tick: 0,
    seed,
    game: seed,
    home: 'Home',
    away: 'Away',
    ball: 'Home',
    at: { x: COURT.w, z: -2 },
    attack: { Home: 1, Away: -1 },
    period: 1,
    clock: 1100,
    clockRuns: true,
    shotClock: 30,
    score: { Home: 20, Away: 22 },
    teamFouls: { Home: 2, Away: 3 },
    fouls: {},
    lineups: { Home: five('Home', level[0]), Away: five('Away', level[1]) },
    bench: { Home: [], Away: [] },
    played: {},
    calls: {
      Home: {
        set: 'four-out',
        defense: 'man-over',
        sets: ['four-out', 'high-pick', 'horns', 'ucla'],
        tempo: 70,
      },
      Away: {
        set: 'high-pick',
        defense: 'man-switch',
        sets: ['five-out', 'spread-pop', 'flex', 'post-up'],
        tempo: 70,
      },
    },
    people: [],
    ...o,
  };
}

/** A sample team for a whole live game: ten players, the first five starting by spot, the bench
 *  a few points below them. */
export function sampleTeam(school: string, level = 75): GameTeam {
  const starters = five(school, level),
    bench = five(`${school}-B`, level - 6).map((b) => ({
      ...b,
      player: { ...b.player, id: `${school}-B-${b.pos}`, school },
      number: b.number + 2,
    }));
  const style = { pace: 69, three: 1, defense: 'man' as const };
  return {
    school,
    roster: [...starters, ...bench].map((r) => ({ player: r.player, number: r.number })),
    starters: starters.map((r) => r.player.id),
    style,
  };
}
