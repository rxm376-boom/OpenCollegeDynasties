// March: conference tournaments, Selection Day, the National Tournament and the season's awards.
import type { Settings } from '../management';
import * as LR from '../league-rules';
import type {
  Bracket,
  BracketGame,
  FieldTeam,
  HConference,
  HSportState,
  TourneyFormat,
} from './types';
import type { Resume } from './rankings';
import * as DM from '../det-math';

/** Seed order for a bracket of `size` (1 v size, then the halves that keep top seeds apart). */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** A single-elimination bracket for seeds 1..m (team list in seed order). Seeds past m are byes:
 * the higher seed starts in the next round. */
export function singleElim(id: string, teams: string[], hostTop = false, byes = 0): Bracket {
  if (byes > 1 && (byes & (byes - 1)) === 0 && teams.length > 2 * byes)
    return byeBracket(id, teams, hostTop, byes);
  const m = teams.length,
    size = DM.pow(2, Math.ceil(DM.log2(Math.max(2, m)))),
    order = seedOrder(size),
    rounds = DM.log2(size),
    games: BracketGame[] = [],
    seeds: Record<string, number> = {};
  teams.forEach((t, i) => (seeds[t] = i + 1));
  for (let k = 0; k < rounds; k++) {
    const count = size / DM.pow(2, k + 1);
    for (let i = 0; i < count; i++)
      games.push({
        id: `${id}-${k}-${i}`,
        round: k,
        a: null,
        b: null,
        ...(k < rounds - 1
          ? { next: `${id}-${k + 1}-${Math.floor(i / 2)}`, slot: i % 2 ? 'b' : 'a' }
          : {}),
      } as BracketGame);
  }
  const byId = new Map(games.map((g) => [g.id, g]));
  for (let i = 0; i < size / 2; i++) {
    const g = byId.get(`${id}-0-${i}`)!,
      sa = order[2 * i],
      sb = order[2 * i + 1];
    g.a = sa <= m ? teams[sa - 1] : null;
    g.b = sb <= m ? teams[sb - 1] : null;
    if (hostTop && g.a) g.host = g.a;
    if (!g.b && g.a) advance({ seeds, games }, g, g.a);
  }
  return { seeds, games };
}
/**
 * A bracket where the top `byes` seeds skip ahead to the round of 2×byes (the quarterfinals for
 * four): everyone else plays down to `byes` winners first, the next seeds getting the usual byes.
 */
function byeBracket(id: string, teams: string[], hostTop: boolean, byes: number): Bracket {
  const rest = teams.slice(byes),
    keep = DM.log2(DM.pow(2, Math.ceil(DM.log2(rest.length))) / byes),
    sub = singleElim(id + 'p', rest, hostTop).games.filter((g) => g.round < keep),
    core = singleElim(id, teams.slice(0, 2 * byes), hostTop).games,
    seeds: Record<string, number> = {},
    byId = new Map([...sub, ...core].map((g) => [g.id, g]));
  teams.forEach((t, i) => (seeds[t] = i + 1));
  for (const g of sub) {
    delete g.w;
    if (g.round > 0) g.a = g.b = null;
  }
  // each of seeds byes+1..2×byes heads one part of the early rounds; its part's winner meets a top seed
  for (const lead of teams.slice(byes, 2 * byes)) {
    let g = sub.find((x) => x.round === 0 && (x.a === lead || x.b === lead))!;
    while (g.round < keep - 1) g = byId.get(g.next!)!;
    const target = core.find((x) => x.round === 0 && x.b === lead)!;
    g.next = target.id;
    g.slot = 'b';
  }
  for (const g of core) {
    if (g.round === 0) g.b = null;
    g.round += keep;
  }
  const b: Bracket = { seeds, games: [...sub, ...core] };
  for (const g of sub) if (g.round === 0 && g.a && !g.b) advance(b, g, g.a);
  return b;
}
/** Records a winner and moves the team into its next game. */
export function advance(b: Bracket, g: BracketGame, winner: string) {
  g.w = winner;
  if (!g.next) {
    b.champion = winner;
    return;
  }
  const next = b.games.find((x) => x.id === g.next);
  if (next) next[g.slot || 'a'] = winner;
}
/** A bye: a team moved on with no opponent and no game played. */
export const isBye = (g: BracketGame) => !!g.w && (!g.a || !g.b) && g.g === undefined;
export const ready = (g: BracketGame) => !!g.a && !!g.b && !g.w;
export const roundCount = (b: Bracket) => Math.max(...b.games.map((g) => g.round)) + 1;

export const DEFAULT_FORMAT: TourneyFormat = { size: 0, byes: 0, site: 'neutral' };
/** Big tournaments (13 or more teams) send their top four seeds straight to the quarterfinals,
 * as the ACC, Big Ten, SEC, Big 12 and Atlantic 10 do. */
export const defaultByes = (field: number) => (field >= 13 ? 4 : 0);
/**
 * Day of Selection Day's week (0 Monday) a conference tournament's final is played, and so
 * each round's day counting back one a day. The power leagues and the big multi-bid leagues play
 * to Saturday, some to Sunday afternoon; one-bid leagues finish earlier in the week, each on its
 * own night. No tournament opens on Monday, the day after the regular season can end.
 */
export function tournamentDays(
  c: { id: string; power?: boolean; teams: string[] },
  rounds: number,
) {
  let h = 0;
  for (const ch of c.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const big = c.power || c.teams.length >= 14,
    wanted = big ? (h % 3 === 0 ? 6 : 5) : 2 + (h % 4),
    final = Math.min(6, Math.max(wanted, rounds)),
    first = Math.max(1, final - (rounds - 1));
  // more rounds than days left: the early rounds share the opening day
  return Array.from({ length: rounds }, (_, k) => Math.max(first, final - (rounds - 1 - k)));
}
/** The conference tournament field, best seeds first, from the final standings. */
export function conferenceField(c: HConference, order: string[]) {
  const size = c.format.size > 0 ? Math.min(c.format.size, order.length) : order.length;
  return order.slice(0, size);
}

// ---- Selection ------------------------------------------------------------------------------

/** National Tournament sizes a league can choose: 64 bracket places plus one play-in game for each
 * team past 64. 68 (four Opening Round games) until the league changes it. */
export const FIELD_SIZES = [64, 68, 72, 76] as const;
export type FieldSize = (typeof FIELD_SIZES)[number];
export const DEFAULT_FIELD_SIZE: FieldSize = 68;
export const fieldSize = (settings?: { hoopsFieldSize?: number }): FieldSize =>
  (FIELD_SIZES as readonly number[]).includes(Number(settings?.hoopsFieldSize))
    ? (settings!.hoopsFieldSize as FieldSize)
    : DEFAULT_FIELD_SIZE;
/** The play-in round's name, however many games it has. */
export const playInName = (_games: number) => 'Opening round';
/** Play-in games in a field. */
export const playInGames = (field: FieldTeam[] | undefined) =>
  (field || []).filter((f) => f.first4).length / 2;
/** The NCAA round names for a field: round 0 is its play-in round. */
export const roundNames = (field?: FieldTeam[]) => [
  playInName(field ? playInGames(field) : 4),
  ...ROUND_NAMES.slice(1),
];
/** Members a conference needs for its tournament champion's automatic bid, as the NCAA requires. */
export const AUTO_BID_MEMBERS = 7;
/** Members a conference needs for the automatic bid under the league's rule: every conference
 * champion when the league says so, else the NCAA's seven. */
export const autoBidMembers = (settings?: Settings) =>
  LR.ruleValue(settings, 'hoopsAutoBids') === 'all' ? 1 : AUTO_BID_MEMBERS;
/** Conference id → tournament champion, for the conferences whose champion gets the bid. */
export function automaticBids(
  conferences: HConference[],
  champions: Record<string, string>,
  members = AUTO_BID_MEMBERS,
) {
  return Object.fromEntries(
    conferences
      .filter((c) => c.teams.length >= members && champions[c.id])
      .map((c) => [c.id, champions[c.id]]),
  );
}
/** Selection Day: an automatic bid for each qualifying conference's tournament champion, and
 * at-large teams for the rest of the field, chosen and seeded on the S-curve. Each team past 64
 * adds a play-in game: half of them for the last at-large teams wherever they sit on the curve,
 * half for the lowest automatic qualifiers on the bottom lines. However many leagues there are,
 * the field keeps the league's size. */
export function selectField(
  champions: Record<string, string>,
  res: Map<string, Resume>,
  confOf: Map<string, string>,
  size: number = DEFAULT_FIELD_SIZE,
) {
  const autos = new Set(Object.values(champions)),
    places = Math.max(0, size - autos.size),
    // At-large teams need a winning record; a NET top-30 team is never left out. Only when too
    // few winning teams are left does the committee look past that.
    lock = (x: Resume) => (x.net <= 30 ? 1 : 0),
    winning = (x: Resume) => (x.w > x.l ? 1 : 0),
    pool = [...res.values()]
      .filter((x) => !autos.has(x.t))
      .sort((a, b) => lock(b) - lock(a) || winning(b) - winning(a) || b.score - a.score),
    atLarge = pool.slice(0, places),
    games = Math.max(0, autos.size + atLarge.length - 64),
    autoGames = Math.min(Math.floor(games / 2), Math.floor(autos.size / 2)),
    atLargeGames = Math.min(games - autoGames, Math.floor(atLarge.length / 2)),
    lastIn = atLarge.slice(-4).map((x) => x.t),
    playInAtLarge = atLargeGames ? atLarge.slice(-2 * atLargeGames).map((x) => x.t) : [],
    firstOut = pool.slice(places, places + 4).map((x) => x.t),
    field = [...autos]
      .map((t) => res.get(t)!)
      .concat(atLarge)
      .sort((a, b) => b.score - a.score);
  // Play-in round: the lowest-rated automatic qualifiers pair off for the bottom lines, and the
  // last at-large teams pair off for lines wherever they sit on the curve.
  const lowAutos = [...autos]
    .map((t) => res.get(t)!)
    .sort((a, b) => a.score - b.score)
    .slice(0, 2 * autoGames)
    .map((x) => x.t);
  const pairOf = new Map<string, number>();
  [...playInAtLarge]
    .sort((a, b) => res.get(b)!.score - res.get(a)!.score)
    .forEach((t, i) => pairOf.set(t, Math.floor(i / 2)));
  [...lowAutos]
    .sort((a, b) => res.get(b)!.score - res.get(a)!.score)
    .forEach((t, i) => pairOf.set(t, atLargeGames + Math.floor(i / 2)));
  const lines: { t: string[]; ff: boolean }[] = [],
    open = new Map<number, { t: string[]; ff: boolean }>();
  for (const x of field) {
    const p = pairOf.get(x.t);
    if (p === undefined) lines.push({ t: [x.t], ff: false });
    else if (open.has(p)) open.get(p)!.t.push(x.t);
    else {
      const line = { t: [x.t], ff: true };
      open.set(p, line);
      lines.push(line);
    }
  }
  // the play-in pairs of automatic qualifiers always sit on the bottom lines
  const autoLines = lines.filter((l) => l.ff && lowAutos.includes(l.t[0]));
  const rest = lines.filter((l) => !autoLines.includes(l));
  lines.length = 0;
  lines.push(...rest.slice(0, 64 - autoLines.length), ...autoLines);
  // regions: snake the S-curve, keeping a conference's top teams apart
  const regions: (typeof lines)[] = [[], [], [], []],
    confIn: Set<string>[] = [new Set(), new Set(), new Set(), new Set()];
  for (let s = 0; s < 16; s++) {
    const rowLines = lines.slice(s * 4, s * 4 + 4),
      order = s % 2 ? [3, 2, 1, 0] : [0, 1, 2, 3],
      free = [...order];
    for (const line of rowLines) {
      const conf = confOf.get(line.t[0]) || '';
      const pick = (s < 4 ? free.find((r) => !confIn[r].has(conf)) : undefined) ?? free[0];
      free.splice(free.indexOf(pick), 1);
      regions[pick].push(line);
      confIn[pick].add(conf);
    }
  }
  const out: FieldTeam[] = [];
  let overall = 0;
  for (let s = 0; s < 16; s++)
    for (let reg = 0; reg < 4; reg++) {
      const line = regions[reg][s];
      for (const t of line.t)
        out.push({
          t,
          seed: s + 1,
          region: reg,
          overall: ++overall,
          auto: autos.has(t),
          ...(line.ff ? { first4: true } : {}),
        });
    }
  return { field: out, bubble: { lastIn, firstOut } };
}

export const REGION_NAMES = ['East', 'West', 'South', 'Midwest'];
export const ROUND_NAMES = [
  'Opening round',
  'First round',
  'Second round',
  'Regional semifinals',
  'Regional finals',
  'National semifinals',
  'Championship',
];

/** The NCAA bracket from the field: the play-in round (round 0), then six rounds. */
export function ncaaBracket(field: FieldTeam[]): Bracket {
  const games: BracketGame[] = [],
    seeds: Record<string, number> = {};
  for (const f of field) seeds[f.t] = f.seed;
  const order = seedOrder(16);
  // rounds 1-4 inside each region, 5 national semifinals, 6 title
  for (let reg = 0; reg < 4; reg++)
    for (let k = 1; k <= 4; k++) {
      const count = 16 / DM.pow(2, k);
      for (let i = 0; i < count; i++)
        games.push({
          id: `ncaa-${k}-${reg * count + i}`,
          round: k,
          region: reg,
          a: null,
          b: null,
          next:
            k < 4
              ? `ncaa-${k + 1}-${Math.floor((reg * count + i) / 2)}`
              : `ncaa-5-${Math.floor(reg / 2)}`,
          slot: k < 4 ? (i % 2 ? 'b' : 'a') : reg % 2 ? 'b' : 'a',
        });
    }
  games.push(
    { id: 'ncaa-5-0', round: 5, a: null, b: null, next: 'ncaa-6-0', slot: 'a' },
    { id: 'ncaa-5-1', round: 5, a: null, b: null, next: 'ncaa-6-0', slot: 'b' },
    { id: 'ncaa-6-0', round: 6, a: null, b: null },
  );
  const byId = new Map(games.map((g) => [g.id, g]));
  let ff = 0;
  for (let reg = 0; reg < 4; reg++)
    for (let i = 0; i < 8; i++) {
      const g = byId.get(`ncaa-1-${reg * 8 + i}`)!;
      for (const [side, seed] of [
        ['a', order[2 * i]],
        ['b', order[2 * i + 1]],
      ] as ['a' | 'b', number][]) {
        const teams = field.filter((f) => f.region === reg && f.seed === seed);
        if (teams.length === 1) g[side] = teams[0].t;
        else if (teams.length === 2) {
          games.push({
            id: `ncaa-0-${ff++}`,
            round: 0,
            region: reg,
            a: teams[0].t,
            b: teams[1].t,
            next: g.id,
            slot: side,
          });
        }
      }
    }
  return { seeds, games: games.sort((a, b) => a.round - b.round) };
}
export function confById(s: HSportState) {
  return new Map(s.conferences.map((c) => [c.id, c]));
}
