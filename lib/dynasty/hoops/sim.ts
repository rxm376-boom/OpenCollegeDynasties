// Basketball game simulation: possession by possession, with every shot, free throw, rebound,
// assist, steal, block, turnover and foul credited to a player. There is no play-by-play to
// watch; a game produces a score, a box score and the margin through the night.
//
// Every event is decided by the players in it. A shot is the shooter's ratings against his
// defender's (and, at the rim, the help defender's); a turnover is the ball handler's handle
// against his defender's hands; a rebound is the two players going for it; a free throw is the
// shooter alone. A team's scoring, turnovers and rebounding are what its players produce in
// those matchups, so one player's ratings never change another's chances.
//
// Calibration: the league's real rates (pace, shot mix, shooting, turnovers, rebounding, fouls)
// are what an average matchup produces. The season's norms (season.ts) are the league's average
// shooter, defender, handler and rebounder in each event, so an average player against an
// average defender shoots the real percentage, and the gap between players moves it.
import type { HPlayer, HStyle, HBoxLine, Pos } from './types';
import * as T from './types';
import { gameRotation, gauss } from './players';
import { SKILL_KEYS, skillOf, HANDLE_ROLE, PASS_ROLE, type Skill } from './skills';
import * as DM from '../det-math';
import { habits } from './model';

export type SportCalib = {
  /** Possessions per 40 minutes, points per game. */
  poss: number;
  ppg: number;
  /** Share of field goal attempts from three; three- and two-point percentages. */
  s3: number;
  p3: number;
  p2: number;
  /** Free throw attempts per field goal attempt, and free throw percentage. */
  ftr: number;
  ft: number;
  /** Turnovers per possession; offensive rebound rate on misses. */
  tov: number;
  orb: number;
  /** Assisted share of made field goals; steals per possession; blocks per two-point try. */
  ast: number;
  stl: number;
  blk: number;
  /** Personal fouls per team per game. */
  pf: number;
  /** Home court, in points per game. */
  hca: number;
  /** The league's average player in each event this season (see leagueNorms). */
  norms: Norms;
};

export type Side = {
  school: string;
  players: HPlayer[];
  order?: string[];
  minuteTargets?: Record<string, number>;
  style: HStyle;
  /** Coach's in-game rating, 40–99. */
  game: number;
};
export type GameResult = {
  hs: number;
  as: number;
  ot: number;
  flow: number[];
  /** Points per half, then overtimes. */
  periods: [number[], number[]];
  home: HBoxLine[];
  away: HBoxLine[];
  /** Each team's own line (home, away): what no one man is credited with. */
  team: [number[], number[]];
};

/**
 * The league's average player in each event: the shooters, handlers, passers and rebounders as
 * often as they act, and the defenders as often as they guard each kind of play (contesting a
 * three, a mid-range jumper, protecting the rim with the help defender, taking the ball). Then
 * the shot mix: the share of shots from three, of twos at the rim and of rim tries that are
 * dunks.
 */
type Defense = 'contest3' | 'contestMid' | 'rimD' | 'take' | 'disc' | 'steal' | 'block';
type Offense =
  | 'three'
  | 'mid'
  | 'finish'
  | 'dunk'
  | 'keep'
  | 'draw'
  | 'ft'
  | 'oreb'
  | 'dreb'
  | 'pass';
/** The average man at each event, the league's shot mix (threes per shot, twos at the rim,
 * and rim tries that are dunks), and the share of the league's games played against a press and
 * against a zone. */
export type Norms = Record<Offense | Defense, number> &
  /** How widely each event's matchups spread around the average one, in rating points: the
   *  attacker's value less his defender's, as the games pair them (a rebound's two men are
   *  picked apart, so its spread is both sides' own). */
  Record<`${SpreadEvent}Sd`, number> & {
    s3: number;
    rim: number;
    dunks: number;
    press: number;
    zone: number;
  };

/**
 * How far the players' ratings spread the game: every matchup's edge (`edge`) is this many times
 * its event's scale. Set so a team a rating standard deviation better than another (its real
 * rating, `ratingSd` points a game, built into its rotation by `LEVEL_SD` level points) wins by
 * about that many points: a level point is worth `ratingSd / LEVEL_SD` points a game.
 */
const TALENT = 3;
/**
 * Log-odds a 10-point gap in the matchup moves each event. Shots read the shooter against his
 * defender; free throws read the shooter alone.
 */
const SHOT = 0.1,
  HANDLE = 0.122,
  FOUL = 0.074,
  BOARD = 0.132,
  FREE = 0.3,
  PASS = 0.15,
  BLOCK = 0.25,
  STEAL = 0.25;

type Man = {
  p: HPlayer;
  pos: number;
  min: number;
  starter: boolean;
  /** His value in each event. */
  k: Record<Skill, number>;
  /** How often he shoots twos and threes, how often a two of his is at the rim (the rest are
   * mid-range jumpers), and how often a rim try of his is a dunk. */
  use2: number;
  use3: number;
  shots: number;
  rim: number;
  dunk: number;
  /** How often the ball is in his hands when a chance ends: his shots and his handling. */
  handle: number;
  touch: number;
  /** Weights for who goes for rebounds, sets up teammates, protects the rim, and fouls. */
  pass: number;
  orb: number;
  drb: number;
  blk: number;
  foul: number;
  line: number[];
  /** Share of the game played when he fouled out. */
  out?: number;
};
type Team = { men: Man[]; style: HStyle };
const ex = (x: number) => DM.exp(x);
const sig = (x: number) => 1 / (1 + DM.exp(-x));
const logit = (p: number) => DM.log(p / (1 - p));
const POS: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function build(side: Side): Team {
  const men = gameRotation(side.players, side.order, side.minuteTargets).map(
    ({ p, min, starter }) => {
      const r = p.r,
        k = Object.fromEntries(SKILL_KEYS.map((x) => [x, skillOf(r, x)])) as Record<Skill, number>,
        // how much of the offense runs through him and where his shots come from (model.ts, the
        // same habits the live engine plays him by)
        h = habits(k, p),
        scorer = h.scorer,
        lean3 = h.three,
        rim = h.rim,
        dunk = h.dunk,
        use2 = min * scorer * (1 - lean3),
        use3 = min * scorer * lean3 * side.style.three;
      return {
        p,
        pos: POS.indexOf(p.pos),
        min,
        starter,
        k,
        use2,
        use3,
        shots: 0,
        rim,
        dunk,
        // the ball is in the guards' hands when a possession breaks down, the shooter's when it
        // ends in a shot: who brings it up is his position's job, how well is his ratings'
        handle: min * 0.3 * HANDLE_ROLE[POS.indexOf(p.pos)],
        touch: 0,
        // setting up teammates is his position's job, how well his ratings'
        pass: min * PASS_ROLE[POS.indexOf(p.pos)] * ex((k.pass - 60) / 20),
        orb: min * ex((k.oreb - 60) / BOARD_SPREAD),
        drb: min * ex((k.dreb - 60) / BOARD_SPREAD),
        blk: min * ex((k.block - 60) / 13),
        foul: min * ex((60 - k.disc) / 30),
        line: new Array(T.LINE_LENGTH).fill(0),
      };
    },
  );
  // No one takes much more than a third of the shots while on the floor.
  const total = men.reduce((n, m) => n + m.use2 + m.use3, 0);
  for (const m of men) {
    const cap = (m.min / 200) * 5 * 0.34 * total,
      mine = m.use2 + m.use3;
    if (mine > cap) {
      m.use2 *= cap / mine;
      m.use3 *= cap / mine;
    }
    m.shots = m.use2 + m.use3;
    m.touch = m.shots + m.handle;
  }
  return { men, style: side.style };
}

/**
 * The league's average player in each event, from every team's rotation: the shooters weighted
 * by the shots they take, the defenders by their minutes, and so on, the way the games pick them.
 */
export function leagueNorms(sides: Side[]): Norms {
  const sum: Record<string, number> = {},
    weight: Record<string, number> = {},
    // each event's matchups: the attacker's value less his defender's, squared, and its weight
    pairs: Record<string, number> = {},
    pairWeight: Record<string, number> = {};
  let shots = 0,
    threes = 0,
    twos = 0,
    rims = 0,
    dunks = 0,
    press = 0,
    zone = 0;
  const add = (x: Offense | Defense, v: number, w: number) => {
    sum[x] = (sum[x] || 0) + v * w;
    weight[x] = (weight[x] || 0) + w;
  };
  const pair = (x: Offense, gap: number, w: number) => {
    pairs[x] = (pairs[x] || 0) + gap * gap * w;
    pairWeight[x] = (pairWeight[x] || 0) + w;
  };
  for (const side of sides) {
    const t = build(side),
      // who guards whom: a team's own players stand in for the opponents it defends
      g = guards(t, t);
    if (side.style.defense === 'press') press++;
    if (side.style.defense === 'zone') zone++;
    // the help defender at the rim, as often as he protects it
    const help =
      t.men.reduce((x, m) => x + m.blk * m.k.rimD, 0) / (t.men.reduce((x, m) => x + m.blk, 0) || 1);
    t.men.forEach((a, i) => {
      const two = a.use2,
        three = a.use3,
        rim = two * a.rim;
      shots += two + three;
      threes += three;
      twos += two;
      rims += rim;
      dunks += rim * a.dunk;
      add('three', a.k.three, three);
      add('mid', a.k.mid, two - rim);
      add('finish', a.k.finish, rim * (1 - a.dunk));
      add('dunk', a.k.dunk, rim * a.dunk);
      add('keep', a.k.keep, a.touch);
      add('draw', a.k.draw, a.touch);
      add('ft', a.k.ft, a.touch);
      add('oreb', a.k.oreb, a.orb);
      add('dreb', a.k.dreb, a.drb);
      pair('ft', a.k.ft, a.touch);
      pair('oreb', a.k.oreb, a.orb);
      pair('dreb', a.k.dreb, a.drb);
      add('pass', a.k.pass, a.pass);
      add('block', a.k.block, a.blk);
      const total = g[i].reduce((x, y) => x + y, 0) || 1;
      t.men.forEach((d, j) => {
        const w = g[i][j] / total;
        const rimD = d.k.rimD * (1 - HELP) + help * HELP;
        add('contest3', d.k.contest, three * w);
        add('contestMid', d.k.contest, (two - rim) * w);
        add('rimD', rimD, rim * w);
        add('take', d.k.take, a.touch * w);
        add('disc', d.k.disc, a.touch * w);
        add('steal', d.k.steal, a.touch * w);
        pair('three', a.k.three - d.k.contest, three * w);
        pair('mid', a.k.mid - d.k.contest, (two - rim) * w);
        pair('finish', a.k.finish - rimD, rim * (1 - a.dunk) * w);
        pair('dunk', a.k.dunk - rimD, rim * a.dunk * w);
        pair('keep', a.k.keep - d.k.take, a.touch * w);
        pair('draw', a.k.draw - d.k.disc, a.touch * w);
      });
    });
  }
  const round = (x: number) => Math.round(x * 100) / 100,
    out = Object.fromEntries(
      Object.keys(sum).map((x) => [x, round(sum[x] / (weight[x] || 1))]),
    ) as Record<Offense | Defense, number>,
    // a matchup's spread: its gaps' mean square less the average gap's (the two norms') square
    spread = (x: Offense, gap: number) =>
      round(Math.sqrt(Math.max(0, pairs[x] / (pairWeight[x] || 1) - gap * gap)));
  const sd = {
    threeSd: spread('three', out.three - out.contest3),
    midSd: spread('mid', out.mid - out.contestMid),
    finishSd: spread('finish', out.finish - out.rimD),
    dunkSd: spread('dunk', out.dunk - out.rimD),
    keepSd: spread('keep', out.keep - out.take),
    drawSd: spread('draw', out.draw - out.disc),
    ftSd: spread('ft', out.ft),
    // the two men on a board are picked apart: both sides' own spreads
    orebSd: round(DM.hypot(spread('oreb', out.oreb), spread('dreb', out.dreb))),
  };
  const share = (a: number, b: number) => Math.round((a / (b || 1)) * 1e4) / 1e4;
  return {
    ...out,
    ...sd,
    s3: share(threes, shots),
    rim: share(rims, twos),
    dunks: share(dunks, rims),
    press: share(press, sides.length),
    zone: share(zone, sides.length),
  };
}

/** Make chance at the rim and from mid-range against the league's two-point rate (a league
 * takes about 60% of its twos at the rim, 15% of those dunks), and a dunk against a layup. */
const RIM_K = 1.13,
  MID_K = 0.674,
  DUNK_K = 1.5;
/** A missed two is blocked this much more often at the rim (less on a dunk) than from range. */
const BLOCK_RIM = 1.45,
  BLOCK_DUNK = 0.5,
  BLOCK_MID = 0.7;
/** Rating points that make a man e times as likely as another to be the one who goes up for a
 *  rebound: a center about 1.75 times a point guard, the best rebounders a third again an
 *  average big. */
const BOARD_SPREAD = 42;
/** The help defender's share of guarding a shot at the rim. */
const HELP = 0.4;
const AND1 = 0.075;
/** How much more often than the average make a make at the rim is an and-one, and how much less
 *  often one from mid-range. */
const AND1_RIM = 1.4,
  AND1_MID = 0.4;
/** Points a game per point of coaching rating gap (about 3 points for a 40-point gap). */
const COACH_SCALE = 20;
/** The full-court press: more turnovers, but the offense that breaks it gets more fouls and a
 * better look, a shot with the defense still getting back (log-odds). On average it gives up more
 * than it takes. */
const PRESS_TOV = 0.2,
  PRESS_LOOK = 0.1,
  PRESS_FOUL = 0.6;
/** A zone gives up more threes and more offensive rebounds. */
const ZONE_THREE = 1.1,
  ZONE_BOARD = 1.06;
/** Leaders ease off and trailing teams press: shooting moves a little against a scoreboard that
 * has run ahead of how the game was expected to go (the matchups, home court, the coaches), which
 * keeps single-game margins as tight as real ones without pulling the better team back. */
const LEAD_DAMP = 0.006;

/** The league's chances: per chance (a possession, or its extension after an offensive rebound),
 * how often it ends in a turnover, a trip to the line or a shot, and the base make rates. */
function league(c: SportCalib) {
  const n = c.norms,
    pressed = n.press,
    // the two-point rate splits into rim and mid-range at the league's own shot mix
    rimShare = n.rim,
    two = c.p2 / (rimShare * RIM_K * (1 + (DUNK_K - 1) * n.dunks) + (1 - rimShare) * MID_K),
    // and-ones per two-point try: contact comes at the rim, on the makes there and from mid-range
    andOnes =
      AND1 *
      (rimShare * two * RIM_K * (1 + (DUNK_K - 1) * n.dunks) * AND1_RIM +
        (1 - rimShare) * two * MID_K * AND1_MID),
    miss = 1 - (c.s3 * c.p3 + (1 - c.s3) * c.p2),
    fgaPoss = c.ppg / c.poss / (2 * (1 - c.s3) * c.p2 + 3 * c.s3 * c.p3 + c.ftr * c.ft),
    chances = 1 + fgaPoss * miss * c.orb,
    // trips to the line a possession: the free throws that are not and-ones, two a trip
    trips = Math.max(0, c.ftr * fgaPoss - fgaPoss * (1 - c.s3) * andOnes) / 2,
    // the fouls that send no one to the line: the rest of the league's fouls a possession
    quiet = Math.max(0, c.pf / c.poss - trips - fgaPoss * (1 - c.s3) * andOnes);
  let g = fgaPoss / chances,
    tc = c.tov / chances,
    fc = trips / chances;
  const sum = g + tc + fc;
  g /= sum;
  tc /= sum;
  fc /= sum;
  // The real rates are the whole league's, the presses and zones in it too: the plain chances are
  // the ones that, with a press's extra turnovers and fouls and a zone's extra threes and boards on
  // the games played against them, come to the league's.
  // And the real rates are the whole league's men, not only its average ones: an event's chance at
  // the average matchup is set so the league's spread of matchups around it (`Norms` ...Sd) comes
  // to the real rate (the logistic over a spread of edges, `widen`).
  // a shot's chance, with the better looks against a press in the league's games
  const looks = (rate: number, w: number) =>
      solveLogit((x) => (1 - pressed) * sig(x / w) + pressed * sig((x + PRESS_LOOK) / w), rate),
    takes = widen(c, HANDLE, 'keep'),
    draws = widen(c, FOUL, 'draw'),
    tov = solveLogit(
      (x) => (1 - pressed) * sig(x / takes) + pressed * sig((x + PRESS_TOV) / takes),
      tc,
    ),
    trip = solveLogit(
      (y) =>
        (1 - pressed) * (1 - sig(tov / takes)) * sig(y / draws) +
        pressed * (1 - sig((tov + PRESS_TOV) / takes)) * sig((y + PRESS_FOUL) / draws),
      fc,
    );
  return {
    shotRate: g,
    tripRate: fc,
    /** Fouls a chance that send no one to the line. */
    quietFoul: quiet / chances,
    tov,
    trip,
    /** What a shooter's own lean to the three is scaled by, so the league's threes come to its
     *  real share with a zone's extra threes in it. */
    threeLift: c.s3 / (n.s3 * (1 + n.zone * (ZONE_THREE - 1))),
    p3: looks(c.p3, widen(c, SHOT, 'three')),
    rim: looks(two * RIM_K, widen(c, SHOT, 'finish')),
    dunk: looks(Math.min(0.97, two * RIM_K * DUNK_K), widen(c, SHOT, 'dunk')),
    mid: looks(two * MID_K, widen(c, SHOT, 'mid')),
    ft: logit(c.ft) * widen(c, FREE / TALENT, 'ft'),
    orb: logit(c.orb / (1 + n.zone * (ZONE_BOARD - 1))) * widen(c, BOARD, 'oreb'),
    ast: logit(c.ast),
    stl: logit(c.stl / c.tov),
    blk: c.blk / (1 - c.p2),
    // points a game per unit of log-odds on every shot: turns home court and coaching into
    // shooting
    // (a shift moves the league's spread of matchups less than one average matchup: `widen`)
    perLogit:
      fgaPoss *
      ((c.s3 * c.p3 * (1 - c.p3) * 3) / widen(c, SHOT, 'three') +
        ((1 - c.s3) * c.p2 * (1 - c.p2) * 2) /
          (rimShare * widen(c, SHOT, 'finish') + (1 - rimShare) * widen(c, SHOT, 'mid'))),
  };
}
type League = ReturnType<typeof league>;
/**
 * How much a spread of matchups around the average flattens an event's chance: the average of
 * the logistic over normally spread edges is the logistic at the average shrunk by this
 * (`sqrt(1 + pi v / 8)`, v the edges' variance in log-odds: the attacker's and defender's spreads
 * at the event's scale, `edge`).
 */
function widen(c: SportCalib, scale: number, event: SpreadEvent) {
  const sd = (TALENT * scale * c.norms[`${event}Sd`]) / 10;
  return Math.sqrt(1 + (Math.PI / 8) * sd * sd);
}
type SpreadEvent = 'three' | 'mid' | 'finish' | 'dunk' | 'keep' | 'draw' | 'ft' | 'oreb';
/** The log-odds `x` at which an increasing chance `f(x)` comes to `target`. */
function solveLogit(f: (x: number) => number, target: number) {
  let lo = -12,
    hi = 12;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** How the defenders split guarding a man: mostly the one at his position, by minutes. */
function guards(off: Team, def: Team) {
  return off.men.map((a) => def.men.map((d) => d.min * ex(-1.2 * Math.abs(a.pos - d.pos))));
}
function pickBy<K extends 'shots' | 'touch' | 'pass' | 'orb' | 'drb' | 'blk' | 'foul'>(
  men: Man[],
  key: K,
  r: () => number,
  not?: Man,
) {
  let total = 0;
  for (const m of men) if (m !== not && m.out === undefined) total += m[key];
  let x = r() * total;
  for (const m of men) if (m !== not && m.out === undefined && (x -= m[key]) < 0) return m;
  return men.find((m) => m !== not && m.out === undefined) || men[0];
}
function pickFrom(men: Man[], weights: number[], r: () => number) {
  let total = 0;
  for (let i = 0; i < men.length; i++) if (men[i].out === undefined) total += weights[i];
  let x = r() * total;
  for (let i = 0; i < men.length; i++)
    if (men[i].out === undefined && (x -= weights[i]) < 0) return men[i];
  return men.find((m) => m.out === undefined) || men[0];
}
/** A matchup's edge, in log-odds: the attacker's value over the league's against the
 * defender's over the league's, per 10 points, scaled by how much the event reads it. */
const edge = (n: Norms, scale: number, a: number, ak: Offense, d: number, dk: Defense | 'dreb') =>
  (TALENT * scale * (a - n[ak] - (d - n[dk]))) / 10;

/** Plays one game. `neutral` drops home court. */
export function playGame(
  c: SportCalib,
  home: Side,
  away: Side,
  neutral: boolean,
  r: () => number,
  /** Extra game-day swing per team, in points: tournament games on neutral floors against
   * unfamiliar opponents are measurably less predictable than the regular season. */
  shock = 0,
): GameResult {
  const H = build(home),
    A = build(away),
    L = league(c),
    n = c.norms,
    pace = Math.max(56, c.poss * ((home.style.pace + away.style.pace) / 2 / 70) + gauss(r) * 2.5),
    hca = neutral ? 0 : c.hca,
    coach = (home.game - away.game) / COACH_SCALE,
    // the night's shooting: home court, the coaches' game-day calls and, in the tournament, the
    // unfamiliar floor, in log-odds on every shot
    perGame = pace * L.perLogit,
    lift = [
      (hca / 2 + coach / 2 + gauss(r) * shock) / perGame,
      (-hca / 2 - coach / 2 + gauss(r) * shock) / perGame,
    ],
    guarded = [guards(H, A), guards(A, H)],
    // the home side's margin the matchups, home court and the coaches make for the whole game
    expected = pace * (pointsPer(c, L, H, A) - pointsPer(c, L, A, H)) + hca + coach;
  /** Where the expected lead is counted from: the tip, or an overtime's start (level). */
  let since = 0;
  // A custom rotation accrues the assigned shares as the clock runs. Reallocate future
  // playing time when a player fouls out; a zero-minute reserve only enters if five are needed.
  const planned = new Map<Team, { side: Side; at: number; minutes: Map<Man, number> }>();
  for (const [team, side] of [
    [H, home],
    [A, away],
  ] as const)
    if (side.minuteTargets) planned.set(team, { side, at: 0, minutes: new Map() });

  let progress = 0,
    elapsed = 0;
  function recordMinutes(t: Team) {
    const plan = planned.get(t);
    if (!plan) return;
    const duration = elapsed - plan.at;
    for (const m of t.men)
      plan.minutes.set(m, (plan.minutes.get(m) ?? 0) + (duration * m.min) / 40);
    plan.at = elapsed;
  }
  const foul = (team: Team, m: Man) => {
    m.line[T.PF]++;
    if (m.line[T.PF] < 5 || m.out !== undefined) return;
    const plan = planned.get(team);
    if (!plan) {
      m.out = progress;
      return;
    }
    const available = team.men.filter((other) => other !== m && other.out === undefined);
    if (available.length < 5) return; // no legal fifth player on this short roster
    recordMinutes(team);
    m.out = progress;
    const next = available.filter((other) => other.min > 0);
    for (const other of available) {
      if (next.length >= 5) break;
      if (!next.includes(other)) next.push(other);
    }
    const replacements = build({
      ...plan.side,
      players: next.map((other) => other.p),
      order: next.map((other) => other.p.id),
      minuteTargets: Object.fromEntries(next.map((other) => [other.p.id, other.min])),
    });
    m.min = 0;
    for (const updated of replacements.men) {
      const previous = next.find((other) => other.p === updated.p)!;
      Object.assign(previous, updated, { starter: previous.starter, line: previous.line });
    }
    guarded[0] = guards(H, A);
    guarded[1] = guards(A, H);
  };
  const score = [0, 0],
    flow: number[] = [],
    periods: [number[], number[]] = [[], []],
    mark = [0, 0];
  const closePeriod = () => {
    periods[0].push(score[0] - mark[0]);
    periods[1].push(score[1] - mark[1]);
    mark[0] = score[0];
    mark[1] = score[1];
  };
  const freeThrows = (who: Man, side: 0 | 1, shots: number) => {
    const p = sig(L.ft + (FREE * (who.k.ft - n.ft)) / 10);
    let last = false;
    for (let i = 0; i < shots; i++) {
      who.line[T.FTA]++;
      last = r() < p;
      if (last) {
        who.line[T.FTM]++;
        who.line[T.PTS]++;
        score[side]++;
      }
    }
    return last;
  };
  /** A missed shot's rebound: the offense's crasher against the defense's man on the glass. */
  const rebound = (off: Team, def: Team, zone: boolean, chance = 1) => {
    const o = pickBy(off.men, 'orb', r),
      d = pickBy(def.men, 'drb', r),
      win = sig(
        logit(Math.min(0.6, sig(L.orb) * (zone ? ZONE_BOARD : 1))) +
          edge(n, BOARD, o.k.oreb, 'oreb', d.k.dreb, 'dreb'),
      );
    if (r() < win * chance) {
      o.line[T.ORB]++;
      return true;
    }
    d.line[T.DRB]++;
    return false;
  };

  function possession(side: 0 | 1) {
    const off = side ? A : H,
      def = side ? H : A,
      press = def.style.defense === 'press',
      zone = def.style.defense === 'zone',
      shift = lift[side],
      // how far the scoreboard has run ahead of how the game was expected to go by now
      ahead =
        score[side] - score[side ? 0 : 1] - (side ? -1 : 1) * ((expected * (elapsed - since)) / 40),
      damp = 1 - LEAD_DAMP * Math.max(-20, Math.min(20, ahead));
    for (let chance = 0; chance < 6; chance++) {
      if (r() < L.quietFoul) foul(def, pickBy(def.men, 'foul', r));
      // the man with the ball when the chance ends, and the man guarding him
      const who = pickBy(off.men, 'touch', r),
        guard = pickFrom(def.men, guarded[side][off.men.indexOf(who)], r);
      if (
        r() <
        sig(
          L.tov -
            edge(n, HANDLE, who.k.keep, 'keep', guard.k.take, 'take') +
            (press ? PRESS_TOV : 0),
        )
      ) {
        who.line[T.TOV]++;
        if (r() < sig(L.stl + (STEAL * (guard.k.steal - n.steal)) / 10)) guard.line[T.STL]++;
        return;
      }
      if (
        r() <
        sig(
          L.trip +
            edge(n, FOUL, who.k.draw, 'draw', guard.k.disc, 'disc') +
            (press ? PRESS_FOUL : 0),
        )
      ) {
        foul(def, guard);
        if (freeThrows(who, side, 2) || !rebound(off, def, zone, 0.6)) return;
        continue;
      }
      // the shot: a three, or a two at the rim (a layup or a dunk) or from mid-range, by the
      // shooter's own tendencies
      // he shoots it or finds the teammate who does
      const shooter = pickBy(off.men, 'shots', r),
        defender =
          shooter === who ? guard : pickFrom(def.men, guarded[side][off.men.indexOf(shooter)], r),
        threeShare = Math.min(
          0.85,
          (shooter.use3 / (shooter.shots || 1)) * L.threeLift * (zone ? ZONE_THREE : 1),
        ),
        three = r() < threeShare,
        atRim = !three && r() < shooter.rim,
        dunk = atRim && r() < shooter.dunk,
        help = atRim ? pickBy(def.men, 'blk', r, defender) : defender,
        rimD = defender.k.rimD * (1 - HELP) + help.k.rimD * HELP,
        odds = three
          ? L.p3 + edge(n, SHOT, shooter.k.three, 'three', defender.k.contest, 'contest3')
          : dunk
            ? L.dunk + edge(n, SHOT, shooter.k.dunk, 'dunk', rimD, 'rimD')
            : atRim
              ? L.rim + edge(n, SHOT, shooter.k.finish, 'finish', rimD, 'rimD')
              : L.mid + edge(n, SHOT, shooter.k.mid, 'mid', defender.k.contest, 'contestMid'),
        p = Math.max(0.05, Math.min(0.98, sig(odds + (press ? PRESS_LOOK : 0) + shift) * damp));
      shooter.line[T.FGA]++;
      if (three) shooter.line[T.TPA]++;
      if (r() < p) {
        const pts = three ? 3 : 2;
        shooter.line[T.FGM]++;
        if (three) shooter.line[T.TPM]++;
        shooter.line[T.PTS] += pts;
        score[side] += pts;
        const passer = pickBy(off.men, 'pass', r, shooter);
        if (r() < sig(L.ast + (PASS * (passer.k.pass - n.pass)) / 10)) passer.line[T.AST]++;
        // contact comes at the rim: most and-ones are there
        if (!three && r() < AND1 * (atRim ? AND1_RIM : AND1_MID)) {
          foul(def, defender);
          freeThrows(shooter, side, 1);
        }
        return;
      }
      if (!three) {
        const blocker = atRim ? help : defender;
        if (
          r() <
          L.blk *
            (dunk ? BLOCK_DUNK : atRim ? BLOCK_RIM : BLOCK_MID) *
            ex((BLOCK * (blocker.k.block - n.block)) / 10)
        )
          blocker.line[T.BLK]++;
      }
      if (!rebound(off, def, zone)) return;
    }
  }

  const play = (count: number, duration: number) => {
    const start = elapsed;
    // alternate, with the odd possession going to a coin flip
    let side: 0 | 1 = r() < 0.5 ? 0 : 1;
    for (let i = 0; i < count; i++) {
      elapsed = start + duration * ((i + 1) / count);
      possession(side);
      side = side ? 0 : 1;
    }
  };
  const perSeg = pace / 8;
  let carry = 0;
  for (let s = 0; s < 8; s++) {
    carry += perSeg * 2;
    const count = Math.floor(carry);
    carry -= count;
    // late in a close game the trailing team fouls and the leader shoots free throws
    if (s === 7 && Math.abs(score[0] - score[1]) <= 8 && Math.abs(score[0] - score[1]) >= 3)
      lateFouls(score[0] > score[1] ? 0 : 1);
    play(count, 5);
    progress = (s + 1) / 8;
    flow.push(score[0] - score[1]);
    if (s === 3 || s === 7) closePeriod();
  }
  function lateFouls(leader: 0 | 1) {
    const off = leader ? A : H,
      def = leader ? H : A;
    const trips = 1 + Math.floor(r() * 3);
    for (let i = 0; i < trips; i++) {
      // the leader puts the ball in its handlers' hands
      const who = pickBy(off.men, 'pass', r);
      foul(def, pickBy(def.men, 'foul', r));
      freeThrows(who, leader, 2);
      possession(leader ? 0 : 1);
    }
  }
  let ot = 0;
  while (score[0] === score[1] && ot < 9) {
    ot++;
    since = elapsed;
    play(Math.max(4, Math.round((pace / 8) * 2 + gauss(r))), 5);
    flow.push(score[0] - score[1]);
    if (score[0] === score[1] && ot >= 9) score[r() < 0.5 ? 0 : 1]++;
    closePeriod();
  }

  const length = 40 + ot * 5;
  const lines = (t: Team) => {
    recordMinutes(t);
    const plan = planned.get(t);
    // minutes a fouled-out player didn't play go to the teammates still on the floor
    const lost = t.men.reduce((s, m) => s + (m.out !== undefined ? m.min * (1 - m.out) : 0), 0),
      left = t.men.reduce((s, m) => s + (m.out === undefined ? m.min : 0), 0) || 1;
    const played = t.men.map((m) => {
      const share = m.out !== undefined ? m.min * m.out : m.min * (1 + lost / left);
      // a fouled-out player's minutes are what he played; everyone else's fill the rest
      return {
        raw: plan
          ? (plan.minutes.get(m) ?? 0)
          : Math.max(0, (share * length) / 40 + gauss(r) * 2.5),
        fixed: m.out !== undefined,
        // anyone who took a shot or committed a foul was on the floor for at least a minute
        least: (plan && m.starter) || m.line[T.FGA] + m.line[T.PF] > 0 ? 1 : 0,
      };
    });
    const minutes = fillMinutes(played, length);
    return t.men.map((m, i) => {
      m.line[T.MIN] = minutes[i];
      // A brief appearance can round down to zero minutes. Any credited play (including
      // a free throw) or starting assignment still counts as a game played.
      m.line[T.GP] = m.starter || m.line.some((value) => value > 0) ? 1 : 0;
      m.line[T.GS] = m.starter ? 1 : 0;
      if (m.line[T.PF] > 5) m.line[T.PF] = 5;
      return { id: m.p.id, name: m.p.name, pos: m.p.pos, starter: m.starter, s: m.line };
    });
  };
  return {
    hs: score[0],
    as: score[1],
    ot,
    flow,
    periods,
    home: lines(H),
    away: lines(A),
    team: [new Array(T.LINE_LENGTH).fill(0), new Array(T.LINE_LENGTH).fill(0)],
  };
}

/**
 * Expected points per possession for an offense against a defense, from the same matchups a game
 * plays: each man with the ball against the defenders who guard him. With no defense, against
 * the league's average defender (and with no offense given, the reverse is done by the caller).
 */
function pointsPer(c: SportCalib, L: League, off: Team, def: Team | null) {
  const n = c.norms,
    press = def?.style.defense === 'press',
    zone = def?.style.defense === 'zone',
    weights = def ? guards(off, def) : null,
    // the rebounders and the rim protector, on average
    avgOf = (men: Man[], key: 'orb' | 'drb' | 'blk', k: Skill) =>
      men.reduce((s, m) => s + m[key] * m.k[k], 0) / (men.reduce((s, m) => s + m[key], 0) || 1),
    board = sig(
      logit(Math.min(0.6, sig(L.orb) * (zone ? ZONE_BOARD : 1))) +
        edge(
          n,
          BOARD,
          avgOf(off.men, 'orb', 'oreb'),
          'oreb',
          def ? avgOf(def.men, 'drb', 'dreb') : n.dreb,
          'dreb',
        ),
    ),
    helpD = def ? avgOf(def.men, 'blk', 'rimD') : 0;
  const touch = off.men.reduce((s, m) => s + m.touch, 0) || 1,
    shots = off.men.reduce((s, m) => s + m.shots, 0) || 1,
    against = (i: number) => {
      const ws = weights?.[i],
        total = ws ? ws.reduce((x, y) => x + y, 0) || 1 : 1;
      // each defender's value against this man, or the league's average defender
      return def && ws
        ? def.men.map(
            (d, j) =>
              [
                {
                  take: d.k.take,
                  disc: d.k.disc,
                  contest3: d.k.contest,
                  contestMid: d.k.contest,
                  rimD: d.k.rimD * (1 - HELP) + helpD * HELP,
                },
                ws[j] / total,
              ] as const,
          )
        : [
            [
              {
                take: n.take,
                disc: n.disc,
                contest3: n.contest3,
                contestMid: n.contestMid,
                rimD: n.rimD,
              },
              1,
            ] as const,
          ];
    };
  // the man with the ball: a turnover, or a trip to the line, or a shot by whoever takes it
  let tripPoints = 0,
    tripMisses = 0,
    shot = 0;
  off.men.forEach((a, i) => {
    const share = a.touch / touch,
      ft = sig(L.ft + (FREE * (a.k.ft - n.ft)) / 10);
    for (const [d, w] of against(i)) {
      const tov = sig(
          L.tov - edge(n, HANDLE, a.k.keep, 'keep', d.take, 'take') + (press ? PRESS_TOV : 0),
        ),
        trip =
          (1 - tov) *
          sig(L.trip + edge(n, FOUL, a.k.draw, 'draw', d.disc, 'disc') + (press ? PRESS_FOUL : 0));
      tripPoints += share * w * trip * 2 * ft;
      tripMisses += share * w * trip * (1 - ft);
      shot += share * w * (1 - tov - trip);
    }
  });
  // the shot, by the shooters' own tendencies against the men guarding them
  let value = 0,
    made = 0;
  off.men.forEach((a, i) => {
    const share = a.shots / shots,
      three = Math.min(0.85, (a.use3 / (a.shots || 1)) * L.threeLift * (zone ? ZONE_THREE : 1)),
      rim = a.rim,
      look = press ? PRESS_LOOK : 0,
      ft = sig(L.ft + (FREE * (a.k.ft - n.ft)) / 10);
    for (const [d, w] of against(i)) {
      const p3 = sig(L.p3 + look + edge(n, SHOT, a.k.three, 'three', d.contest3, 'contest3')),
        pd = sig(L.dunk + look + edge(n, SHOT, a.k.dunk, 'dunk', d.rimD, 'rimD')),
        pr = sig(L.rim + look + edge(n, SHOT, a.k.finish, 'finish', d.rimD, 'rimD')),
        pm = sig(L.mid + look + edge(n, SHOT, a.k.mid, 'mid', d.contestMid, 'contestMid')),
        p2 = rim * (a.dunk * pd + (1 - a.dunk) * pr) + (1 - rim) * pm;
      made += share * w * (three * p3 + (1 - three) * p2);
      value +=
        share *
        w *
        (three * p3 * 3 +
          (1 - three) * p2 * (2 + AND1 * (rim * AND1_RIM + (1 - rim) * AND1_MID) * ft));
    }
  });
  const points = tripPoints + shot * value,
    extend = shot * (1 - made) * board + tripMisses * board * 0.6;
  // a chance that ends in an offensive rebound is followed by another
  return points / (1 - extend);
}
/** The league's average team: five average players, one at each position. */
function averageTeam(c: SportCalib): Team {
  const n = c.norms,
    k = {
      ...Object.fromEntries(SKILL_KEYS.map((x) => [x, n[x as Offense] ?? 0])),
      contest: n.contest3,
      rimD: n.rimD,
      take: n.take,
      disc: n.disc,
      steal: n.steal,
      block: n.block,
    } as Record<Skill, number>;
  return {
    style: { pace: 70, three: 1, defense: 'man' },
    men: POS.map((_, pos) => ({
      p: {} as HPlayer,
      pos,
      min: 40,
      starter: true,
      k,
      use2: 1 - n.s3,
      use3: n.s3,
      shots: 1,
      rim: n.rim,
      dunk: n.dunks,
      handle: 0.3,
      touch: 1.3,
      pass: 1,
      orb: 1,
      drb: 1,
      blk: 1,
      foul: 1,
      line: [],
    })),
  };
}
/** A team's expected margin over another per game, in points, before home court. */
export function expectedMargin(c: SportCalib, a: Side, b: Side) {
  const A = build(a),
    B = build(b),
    L = league(c),
    pace = c.poss * ((a.style.pace + b.style.pace) / 2 / 70);
  return pace * (pointsPer(c, L, A, B) - pointsPer(c, L, B, A)) + (a.game - b.game) / COACH_SCALE;
}
/** A team's expected margin per game against the league's average team, in points. */
export function teamRating(c: SportCalib, side: Side) {
  const T0 = build(side),
    avg = averageTeam(c),
    L = league(c),
    pace = c.poss * ((side.style.pace + 70) / 2 / 70);
  return (
    pace * (pointsPer(c, L, T0, null) - pointsPer(c, L, avg, T0)) + (side.game - 70) / COACH_SCALE
  );
}

/**
 * Whole minutes for a team's box score that add up to five players on the floor for the whole
 * game (200 in regulation, 25 more per overtime). Each player keeps his share of the time, no one
 * plays more than the game's length, and anyone who took a shot or fouled gets at least a minute.
 */
export function fillMinutes(
  list: { raw: number; fixed?: boolean; least?: number }[],
  length: number,
): number[] {
  const total = 5 * length,
    want = list.map((x) => Math.min(length, Math.max(x.least ?? 0, x.raw)));
  // scale the free players' time so the floor is always full, respecting the cap
  for (let pass = 0; pass < 6; pass++) {
    const fixed = want.reduce((n, m, i) => n + (list[i].fixed || m >= length ? m : 0), 0),
      free = want.reduce((n, m, i) => n + (list[i].fixed || m >= length ? 0 : m), 0);
    if (!free) break;
    const k = (total - fixed) / free;
    if (Math.abs(k - 1) < 1e-9) break;
    want.forEach((m, i) => {
      if (!list[i].fixed && m < length)
        want[i] = Math.min(length, Math.max(list[i].least ?? 0, m * k));
    });
  }
  // whole minutes by largest remainder, so the column adds up exactly
  const out = want.map((m) => Math.floor(m));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = want
    .map((m, i) => ({ i, f: m - Math.floor(m) }))
    .sort((a, b) => b.f - a.f || a.i - b.i);
  for (let pass = 0; left !== 0 && pass < 4; pass++)
    for (const { i } of order) {
      if (!left) break;
      if (left > 0 && out[i] < length && (out[i] > 0 || want[i] > 0)) {
        out[i]++;
        left--;
      } else if (left < 0 && out[i] > (list[i].least ?? 0)) {
        out[i]--;
        left++;
      }
    }
  return out;
}
