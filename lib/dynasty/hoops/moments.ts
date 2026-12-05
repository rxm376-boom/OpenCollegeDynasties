// Basketball's full-screen moments: conference tournament titles, Selection Day's bracket
// reveal, tournament runs, the national title and awards, plus the signing day reveal. Like
// ../moments.ts, everything here reads two worlds and never changes either.
import type { Settings } from '../management';
import type { World, SigningReport } from '../engine';
import type { Moment, MomentCard } from '../moments';
import type { Bracket, BracketGame, HGame, HPoll, HSigning, HSport, HSportState } from './types';
import * as PO from './postseason';
import * as RK from './rankings';
import { standingsOf } from './season';
import { seasonWeek } from './schedule';
import { linkedConference } from './actions';
import * as DM from '../det-math';
import { SPORT_LABEL as SPORT } from '../calendar';
import { HOOPS_SPORTS as SPORTS } from './types';

export type RevealTeam = { t: string; seed: number };
/** A first-round game on the reveal's region board; a play-in slot names both teams. */
export type RevealGame = { a: RevealTeam; b: RevealTeam; playIn?: string };
export type RevealEntry = {
  t: string;
  /** In the NCAA field: seed, region, overall seed, and the first game. */
  seed?: number;
  region?: string;
  overall?: number;
  auto?: boolean;
  playIn?: boolean;
  opponent?: string;
  opponentSeed?: number;
  bubble?: 'last-in' | 'first-out';
};
export type SelectionReveal = {
  sport: HSport;
  /** Automatic and at-large bids. */
  auto: number;
  atLarge: number;
  /** The four No. 1 seeds, by region. */
  ones: { region: string; t: string }[];
  lastIn: string[];
  firstOut: string[];
  /** The school (or the commissioner's members) the reveal is about, best first. */
  mine: RevealEntry[];
  /** Commissioner reveals: the conference's name. */
  conference?: string;
  /** The region board shown last: the first school's region, or the top region. */
  region: { name: string; games: RevealGame[] };
  /** The play-in round's name for this field's size. */
  playInRound: string;
};

/** The basketball moments between two worlds. */
export function hoopsMoments(before: World, after: World): Moment[] {
  if (!after.hoops) return [];
  const out: Moment[] = [];
  for (const sport of SPORTS) {
    const a = before.hoops?.[sport],
      b = after.hoops[sport];
    if (!a || !b || a.year !== b.year) continue;
    out.push(
      ...(after.commissioner
        ? officeMoments(a, b, after.commissioner.hoops, after.settings)
        : schoolMoments(a, b, after.hoops.user ?? after.user, after.settings)),
    );
  }
  return out;
}

const gameScore = (g: BracketGame | undefined, winner: string) => {
  if (!g || g.w !== winner || g.sa === undefined || g.sb === undefined) return '';
  return `${Math.max(g.sa, g.sb)}–${Math.min(g.sa, g.sb)} over ${g.a === winner ? g.b : g.a}`;
};
/** The score of a bracket's final, when the winner took it. */
const finalScore = (bracket: Bracket | undefined, winner: string) =>
  gameScore(
    bracket?.games.reduce<BracketGame | undefined>(
      (best, g) => (g.w && (!best || g.round > best.round) ? g : best),
      undefined,
    ),
    winner,
  );
const won = (b: Bracket | undefined, id: string) => b?.games.find((g) => g.id === id)?.w;

function schoolMoments(a: HSportState, b: HSportState, u: string, rules?: Settings): Moment[] {
  const bidAt = PO.autoBidMembers(rules);
  if (!b.programs[u]) return [];
  const out: Moment[] = [],
    label = SPORT[b.sport],
    year = `${b.year}–${String((b.year + 1) % 100).padStart(2, '0')}`,
    conf = b.conferences.find((c) => c.teams.includes(u));
  // Conference: the regular-season crown when the tournament starts, then the tournament.
  if (conf && !a.post.conf[conf.id] && b.post.conf[conf.id]) {
    const rec = RK.records(b),
      order = standingsOf(b, conf),
      top = rec.get(order[0]);
    const champs = order.filter((t) => {
      const x = rec.get(t);
      return top && x && x.cw === top.cw && x.cl === top.cl;
    });
    if (champs.includes(u)) {
      const x = rec.get(u)!;
      out.push({
        id: `h:${b.sport}:regular:${b.year}`,
        kind: 'milestone',
        school: u,
        eyebrow: `${label} · ${conf.short}`,
        title:
          champs.length > 1
            ? `${u} shares the ${conf.short} regular-season title`
            : `${u} wins the ${conf.short} regular season`,
        line: `${x.cw}–${x.cl} in conference play`,
        trophy: `${conf.short} regular-season trophy`,
      });
    }
  }
  if (conf && !a.post.champions[conf.id] && b.post.champions[conf.id] === u)
    out.push({
      id: `h:${b.sport}:ct:${b.year}`,
      kind: 'conference',
      school: u,
      eyebrow: `${label} · ${conf.short} tournament`,
      title: `${u}: ${conf.short} tournament champions`,
      line:
        [
          finalScore(b.post.conf[conf.id], u),
          conf.teams.length >= bidAt ? 'automatic bid to the National Tournament' : '',
        ]
          .filter(Boolean)
          .join(' · ') ||
        (conf.teams.length >= bidAt ? 'Automatic bid to the National Tournament' : ''),
      trophy: `${conf.short} tournament trophy`,
    });
  if (!a.post.field && b.post.field) {
    const reveal = selectionReveal(b, [u]);
    const me = reveal.mine[0];
    if (me.seed || me.bubble)
      out.push({
        id: `h:${b.sport}:selection:${b.year}`,
        kind: 'selection',
        school: u,
        eyebrow: `${label} · Selection Day`,
        title: me.seed ? `${u} is in: No. ${me.seed} seed` : `${u} is among the first four out`,
        line: me.seed
          ? `${me.region} region` +
            (me.opponent ? ` · vs No. ${me.opponentSeed} ${me.opponent}` : '')
          : 'The committee left you out',
        reveal,
      });
  }
  // The tournament run: each win, the regional title, the national title.
  const ncaa = b.post.ncaa,
    seed = b.post.field?.find((f) => f.t === u);
  for (const g of ncaa?.games || []) {
    if (g.w !== u || won(a.post.ncaa, g.id)) continue;
    const score = gameScore(g, u);
    if (g.round === 6)
      out.push({
        id: `h:${b.sport}:champion:${b.year}`,
        kind: 'champion',
        school: u,
        eyebrow: `${label} · ${year} national champions`,
        title: `${u} wins it all`,
        line: score || 'National champions',
        trophy: `${label} national championship trophy`,
      });
    else if (g.round === 4)
      out.push({
        id: `h:${b.sport}:ff:${b.year}`,
        kind: 'conference',
        school: u,
        eyebrow: `${label} · ${PO.REGION_NAMES[g.region ?? 0]} regional champions`,
        title: `${u} is going to the national semifinals`,
        line: (seed ? `No. ${seed.seed} seed · ` : '') + score,
        trophy: `${PO.REGION_NAMES[g.region ?? 0]} regional trophy (${label.toLowerCase()})`,
      });
    else
      out.push({
        id: `h:${b.sport}:ncaa:${b.year}:${g.id}`,
        kind: 'playoff',
        school: u,
        eyebrow: `${label} · National Tournament · ${PO.roundNames(b.post.field)[g.round]}`,
        title:
          g.round === 5
            ? `${u} plays for the national title`
            : `${u} advances to the ${PO.roundNames(b.post.field)[g.round + 1]}`,
        line: score,
      });
  }
  out.push(...offseasonMoments(a, b, [u], u));
  return out;
}

/**
 * The offseason's big nights, for a school or a commissioner's members (`teams`, named by
 * `name`): Awards Night once the national awards are handed out, led by an award of theirs or else
 * the top award, then Draft Night once the draft is held, with who left for the pros and for the
 * transfer portal. Every season has both, so the offseason never rolls by unseen.
 */
function offseasonMoments(a: HSportState, b: HSportState, teams: string[], name: string): Moment[] {
  const out: Moment[] = [],
    label = SPORT[b.sport],
    year = `${b.year}–${String((b.year + 1) % 100).padStart(2, '0')}`,
    one = teams.length === 1;
  if (!a.awards?.length && b.awards?.length) {
    const ours = b.awards.filter((x) => teams.includes(x.school)),
      lead = ours[0] ?? b.awards[0];
    out.push({
      id: `h:${b.sport}:awards:${b.year}`,
      kind: 'awards',
      school: lead.school,
      eyebrow: `${label} · ${year} awards night`,
      title: `${lead.winner} wins ${lead.name}`,
      line:
        ours.length > 1
          ? one
            ? `${name} takes home ${ours.length} national awards`
            : `${ours.length} national awards for the ${name}`
          : lead.detail
            ? `${lead.detail} · ${lead.school}`
            : lead.school,
      ...(ours.length ? { trophy: `${lead.name} (${label.toLowerCase()})` } : {}),
    });
  }
  const draft = b.drafts?.[0];
  if (draft && draft.year === b.year && a.drafts?.[0]?.year !== b.year) {
    const ours = draft.picks.filter((x) => teams.includes(x.school)),
      lead = ours[0] ?? draft.picks[0],
      portal = b.transfers.filter((x) => x.from && teams.includes(x.from)).length,
      gone = portal ? `${portal} into the transfer portal` : '';
    if (lead)
      out.push({
        id: `h:${b.sport}:draft:${b.year}`,
        kind: 'milestone',
        school: lead.school,
        eyebrow: `${label} · ${b.year + 1} draft night`,
        title: !ours.length
          ? `${lead.name} goes No. ${lead.n}`
          : ours.length === 1
            ? `${lead.name} goes No. ${lead.n} in the draft`
            : one
              ? `${ours.length} players from ${name} are drafted`
              : `${ours.length} ${name} players are drafted`,
        line: [
          ours.length > 1
            ? `First: No. ${lead.n} ${lead.name}${one ? '' : `, ${lead.school}`}`
            : '',
          !ours.length ? lead.school : '',
          gone,
        ]
          .filter(Boolean)
          .join(' · '),
      });
  }
  return out;
}

/** A commissioner's basketball conference: its tournament, its bids and a national title. */
function officeMoments(a: HSportState, b: HSportState, short?: string, rules?: Settings): Moment[] {
  const bidAt = PO.autoBidMembers(rules),
    event = 'tournament';
  const conf = b.conferences.find((c) => c.short === short);
  if (!conf) return [];
  const out: Moment[] = [],
    label = SPORT[b.sport],
    champ = b.post.champions[conf.id];
  if (champ && !a.post.champions[conf.id])
    out.push({
      id: `h:${b.sport}:cc:${b.year}`,
      kind: 'conference',
      school: champ,
      eyebrow: `${label} · ${conf.short} ${event}`,
      title: `${champ}: ${conf.short} ${event} champions`,
      line:
        finalScore(b.post.conf[conf.id], champ) ||
        (conf.teams.length >= bidAt ? 'Automatic bid to the National Tournament' : ''),
      trophy: `${conf.short} ${event} trophy`,
    });
  if (!a.post.field && b.post.field) {
    const reveal = selectionReveal(b, conf.teams, conf.name),
      bids = reveal.mine.filter((m) => m.seed);
    out.push({
      id: `h:${b.sport}:selection:${b.year}`,
      kind: 'selection',
      school: bids[0]?.t || champ || conf.teams[0],
      eyebrow: `${label} · Selection Day`,
      title:
        bids.length === 1
          ? `One bid for the ${conf.short}`
          : `${bids.length} bids for the ${conf.short}`,
      line: bids.length
        ? `Top seed: No. ${bids[0].seed} ${bids[0].t}, ${bids[0].region} region`
        : 'No team made the field',
      reveal,
    });
  }
  const national = b.post.ncaa?.champion;
  if (national && !a.post.ncaa?.champion && conf.teams.includes(national))
    out.push({
      id: `h:${b.sport}:cc-champion:${b.year}`,
      kind: 'champion',
      school: national,
      eyebrow: `${label} · national champions`,
      title: `${national} wins it all for the ${conf.short}`,
      line: finalScore(b.post.ncaa, national) || 'A national title for the conference',
      trophy: `${label} national championship trophy`,
    });
  out.push(...offseasonMoments(a, b, conf.teams, conf.short));
  return out;
}

/** Everything Selection Day's reveal shows, for one school or a conference's members. */
export function selectionReveal(s: HSportState, schools: string[], conference?: string) {
  const field = s.post.field || [],
    ncaa = s.post.ncaa,
    bubble = s.post.bubble || { lastIn: [], firstOut: [] },
    regionName = (r: number) => PO.REGION_NAMES[r] ?? 'East',
    seedOf = new Map(field.map((f) => [f.t, f])),
    firstGames = (ncaa?.games || []).filter((g) => g.round === 1),
    playIns = (ncaa?.games || []).filter((g) => g.round === 0);
  const side = (
    t: string | null,
    gid: string,
    slot: 'a' | 'b',
  ): RevealTeam & { playIn?: string } => {
    if (t) return { t, seed: seedOf.get(t)?.seed ?? 16 };
    const p = playIns.find((x) => x.next === gid && x.slot === slot);
    return p
      ? { t: `${p.a} / ${p.b}`, seed: seedOf.get(p.a!)?.seed ?? 16, playIn: `${p.a} / ${p.b}` }
      : { t: 'TBD', seed: 16 };
  };
  // the field by overall seed, then everyone else
  const order = (e: RevealEntry) => e.overall ?? 100;
  const mine: RevealEntry[] = schools
    .map((t) => {
      const f = seedOf.get(t),
        e: RevealEntry = { t };
      if (bubble.lastIn.includes(t)) e.bubble = 'last-in';
      if (bubble.firstOut.includes(t)) e.bubble = 'first-out';
      if (f) {
        Object.assign(e, {
          seed: f.seed,
          region: regionName(f.region),
          overall: f.overall,
          auto: f.auto,
          ...(f.first4 ? { playIn: true } : {}),
        });
        const play = playIns.find((g) => g.a === t || g.b === t),
          g = play || firstGames.find((x) => x.a === t || x.b === t);
        if (g) {
          const other = g.a === t ? side(g.b, g.id, 'b') : side(g.a, g.id, 'a');
          e.opponent = other.t;
          e.opponentSeed = other.seed;
        }
      }
      return e;
    })
    .sort((x, y) => order(x) - order(y));
  const focus = mine.find((m) => m.region)?.region ?? regionName(0),
    r = PO.REGION_NAMES.indexOf(focus);
  const games: RevealGame[] = firstGames
    .filter((g) => g.region === r)
    .map((g) => {
      const a = side(g.a, g.id, 'a'),
        b = side(g.b, g.id, 'b');
      return {
        a: { t: a.t, seed: a.seed },
        b: { t: b.t, seed: b.seed },
        ...(a.playIn || b.playIn ? { playIn: a.playIn || b.playIn } : {}),
      };
    });
  const autos = field.filter((f) => f.auto).length;
  const reveal: SelectionReveal = {
    sport: s.sport,
    auto: autos,
    atLarge: field.length - autos,
    ones: field
      .filter((f) => f.seed === 1)
      .sort((x, y) => x.region - y.region)
      .map((f) => ({ region: regionName(f.region), t: f.t })),
    lastIn: bubble.lastIn,
    firstOut: bubble.firstOut,
    mine,
    region: { name: focus, games },
    playInRound: PO.playInName(PO.playInGames(field)),
    ...(conference ? { conference } : {}),
  };
  return reveal;
}

const GRADES: [number, string][] = [
  [5, 'A+'],
  [12, 'A'],
  [25, 'A-'],
  [40, 'B+'],
  [60, 'B'],
  [90, 'B-'],
  [130, 'C+'],
  [200, 'C'],
];
/** A basketball signing deadline in the shape the signing day reveal plays. */
export function hoopsSigningReport(sig: HSigning, sport: HSport, school: string): SigningReport {
  const row = (r: HSigning['rows'][number]) => ({
    id: r.id,
    name: r.name,
    position: r.pos,
    state: r.state,
    stars: r.stars,
    rating: r.rating,
    rank: r.rank,
    school: r.school,
    outcome: r.outcome,
    annual: r.amount ?? null,
    years: r.years ?? null,
    ...(r.from ? { reason: `Transfer from ${r.from}` } : {}),
    ...(r.ovr !== undefined ? { overall: r.ovr } : {}),
  });
  const mine = sig.rows.filter((r) => r.outcome === 'signed'),
    rankAfter = sig.classRank && (mine.length || sig.classRank <= 100) ? sig.classRank : null;
  return {
    id: sig.id,
    year: sig.year,
    stage: sig.stage === 'early' ? 'early' : sig.stage === 'portal' ? 'transfers' : 'final',
    sport,
    school,
    rows: sig.rows.map(row),
    national: sig.national.map(row),
    totalDecisions: sig.rows.length,
    signed: mine.length,
    retained: 0,
    missed: sig.rows.length - mine.length,
    unsigned: sig.unsigned,
    annual: mine.reduce((n, r) => n + (r.amount || 0), 0),
    rankBefore: sig.classBefore && sig.classBefore <= 100 ? sig.classBefore : null,
    rankAfter,
    classGrade: rankAfter ? (GRADES.find(([n]) => rankAfter <= n)?.[1] ?? 'C-') : '—',
  };
}

/** The newest basketball signing deadline between two worlds, ready for the reveal. */
export function newSignings(before: World, after: World): SigningReport[] {
  if (!after.hoops || after.commissioner) return [];
  const school = after.hoops.user ?? after.user;
  return SPORTS.flatMap((sport) => {
    const sig = after.hoops![sport]?.signings?.[school];
    return sig && sig.id !== before.hoops?.[sport]?.signings?.[school]?.id
      ? [hoopsSigningReport(sig, sport, school)]
      : [];
  });
}

/** One game in a basketball week recap, from the side of the school the recap follows. */
export type HoopsResult = {
  id: string;
  /** Week of the season (`seasonWeek`), as the schedule and polls number it. */
  wk: number;
  /** Calendar week of the athletic year the game was played in. */
  at: number;
  team: string;
  opponent: string;
  us: number;
  them: number;
  won: boolean;
  home: boolean;
  neutral: boolean;
  /** Poll ranks going into the step; seeds in a tournament game. */
  rank?: number;
  opponentRank?: number;
  /** Both schools are the commissioner's members. */
  conference: boolean;
  /** Event or round name for tournament games. */
  label?: string;
};
export type HoopsRecap = {
  sport: HSport;
  label: string;
  year: number;
  weeks: [number, number];
  /** The athletic director's school, or the commissioner's conference name. */
  team?: string;
  conference?: string;
  results: HoopsResult[];
  /** The school's season record, or the members' record this step against other conferences. */
  record: { wins: number; losses: number };
  /** Whether a new poll came out in this step; `ranked` and `dropped` are from it. */
  poll: boolean;
  ranked: { name: string; rank: number; move: number | null }[];
  dropped: string[];
};

/** The number beside a school in a game: its seed in a tournament game, the way the bracket
 * shows it, otherwise its poll rank going into the step. */
function markOf(s: HSportState, g: HGame, team: string, poll: Map<string, number>) {
  if (g.k === 'x') return s.post.ncaa?.seeds[team];
  if (g.k === 't')
    return Object.values(s.post.conf).find(
      (c) => c.seeds[team] && c.seeds[g.h === team ? g.a : g.h],
    )?.seeds[team];
  return poll.get(team);
}

/**
 * The basketball week recaps after a sim step: the user's school's games and
 * its poll rank, or for a commissioner every member's games and the members in the poll.
 */
export function hoopsRecaps(
  before: World,
  after: World,
  /** One calendar week of the step only (a weekly recap of a longer sim). */
  only?: number,
): HoopsRecap[] {
  if (!after.hoops) return [];
  const out: HoopsRecap[] = [];
  for (const sport of SPORTS) {
    const a = before.hoops?.[sport],
      b = after.hoops[sport];
    if (!a || !b || a.year !== b.year) continue;
    const office = after.commissioner ? linkedConference(after, b) : undefined;
    if (after.commissioner && !office) continue;
    const user = after.hoops.user ?? after.user,
      teams = office ? office.teams : [user];
    if (!office && !b.programs[user]) continue;
    const ranksOf = (p: HPoll | undefined) =>
        new Map((p?.teams || []).slice(0, 25).map((e, i) => [e.t, i + 1])),
      // a weekly recap reads the polls around its own week: the one going in and the one it made
      pollWas =
        only === undefined
          ? RK.latestPoll(a)
          : ([...b.polls].reverse().find((p) => p.wk < only) ?? RK.latestPoll(a)),
      pollNow =
        only === undefined ? RK.latestPoll(b) : [...b.polls].reverse().find((p) => p.wk === only),
      // the poll block shows only a poll taken during this step; no new poll, no poll numbers
      fresh = !!pollNow && pollNow.label !== pollWas?.label,
      was = ranksOf(pollWas),
      now = fresh ? ranksOf(pollNow) : new Map<string, number>(),
      results: HoopsResult[] = [];
    b.games.forEach((g, i) => {
      if (!RK.played(g) || (a.games[i] && RK.played(a.games[i]))) return;
      if (only !== undefined && g.wk !== only) return;
      if (a.games[i] && (a.games[i].h !== g.h || a.games[i].a !== g.a)) return;
      const home = teams.includes(g.h),
        away = teams.includes(g.a);
      if (!home && !away) return;
      const conference = home && away,
        homeWon = g.hs! > g.as!,
        // a game between two members is shown once, from the winner's side
        side = conference ? (homeWon ? g.h : g.a) : home ? g.h : g.a,
        atHome = side === g.h,
        opponent = atHome ? g.a : g.h;
      results.push({
        id: sport + ':' + b.year + ':' + i,
        wk: seasonWeek(g.wk),
        at: g.wk,
        team: side,
        opponent,
        us: atHome ? g.hs! : g.as!,
        them: atHome ? g.as! : g.hs!,
        won: atHome === homeWon,
        home: atHome && !g.n,
        neutral: !!g.n,
        rank: markOf(b, g, side, was),
        opponentRank: markOf(b, g, opponent, was),
        conference,
        label: g.k === 't' || g.k === 'x' || g.k === 'e' ? g.ev : undefined,
      });
    });
    // every game the school plays gets its recap, one game included, the same as football's
    if (!results.length) continue;
    const weeks: [number, number] = [
      Math.min(...results.map((r) => r.wk)),
      Math.max(...results.map((r) => r.wk)),
    ];
    // a basketball week has many games: the ones against ranked teams lead, newest first
    results.sort(
      (x, y) =>
        Math.min(x.opponentRank ?? 99, x.rank ?? 99) -
          Math.min(y.opponentRank ?? 99, y.rank ?? 99) ||
        y.wk - x.wk ||
        Number(y.won) - Number(x.won) ||
        DM.byText(x.team, y.team),
    );
    const counted = results.filter((r) => !r.conference),
      season = office ? undefined : RK.records(b).get(user);
    out.push({
      sport,
      label: SPORT[sport],
      year: b.year,
      weeks,
      ...(office ? { conference: office.name } : { team: user }),
      results,
      record: season
        ? { wins: season.w, losses: season.l }
        : {
            wins: counted.filter((r) => r.won).length,
            losses: counted.filter((r) => !r.won).length,
          },
      ranked: teams
        .filter((t) => now.has(t))
        .map((t) => ({
          name: t,
          rank: now.get(t)!,
          move: was.has(t) ? was.get(t)! - now.get(t)! : null,
        }))
        .sort((x, y) => x.rank - y.rank),
      dropped: fresh ? teams.filter((t) => was.has(t) && !now.has(t)) : [],
      poll: fresh,
    });
  }
  return out;
}

/** The National Tournament champion for the Home banner, once the title game is played. */
export function hoopsChampion(s: HSportState) {
  const b = s.post.ncaa;
  if (!b?.champion) return null;
  const g = b.games.find((x) => x.round === 6 && x.w === b.champion);
  return {
    sport: s.sport,
    year: s.year,
    school: b.champion,
    ...(g && g.a && g.b ? { opponent: g.a === b.champion ? g.b : g.a } : {}),
    ...(g?.sa !== undefined && g.sb !== undefined
      ? { score: `${Math.max(g.sa, g.sb)}–${Math.min(g.sa, g.sb)}` }
      : {}),
  };
}

const OFFSEASON = new Set([
  'awards',
  'retention',
  'departures',
  'portal',
  'spring',
  'carousel',
  'hire',
  'development',
  'rollover',
  'summer',
  'evaluation',
  'showcase',
  'preseason',
  'early',
]);
/** The bracket game a school lost, and the one it plays next. */
function runOf(b: Bracket, t: string) {
  const mine = b.games.filter((g) => g.a === t || g.b === t);
  return {
    out: mine.find((g) => g.w && g.w !== t),
    next: mine.find((g) => !g.w),
  };
}
const otherSide = (g: BracketGame, t: string) => (g.a === t ? g.b : g.a);
/** A played bracket game as a scoreline for school `t`: the opponent and both scores. */
const result = (g: BracketGame, t: string) =>
  g.sa !== undefined && g.sb !== undefined && otherSide(g, t)
    ? {
        badge: undefined,
        versus: otherSide(g, t)!,
        scores: (g.a === t ? [g.sa, g.sb] : [g.sb, g.sa]) as [number, number],
      }
    : {};

/**
 * The basketball moment Home leads with: the National Tournament run, the conference tournament,
 * Selection Day, then each offseason stage. `schools` are the player's (one school, or a
 * commissioner's members); `projected` is the projected field before Selection Day.
 */
export function hoopsHomeMoment(
  s: HSportState,
  schools: string[],
  ev: { key: string; title: string },
  opts: {
    conference?: { id: string; name: string; short: string };
    commissioner?: boolean;
    projected?: { field: { t: string; seed: number }[]; bubble: { lastIn: string[] } };
    /** What the conference tournament means for the school's bid, once its bracket is set. */
    stakes?: string;
    /** The league's rules, for which conferences carry an automatic bid. */
    rules?: Settings;
  } = {},
): MomentCard | null {
  const lead = schools[0],
    ncaa = s.post.ncaa,
    field = s.post.field,
    yours = schools.includes.bind(schools);
  if (!lead) return null;
  // ---- the National Tournament
  if (field && ncaa && !OFFSEASON.has(ev.key)) {
    if (ncaa.champion && yours(ncaa.champion)) return null;
    const ins = field.filter((f) => yours(f.t)).sort((a, b) => a.overall - b.overall),
      f = ins.find((x) => !runOf(ncaa, x.t).out) ?? ins[0];
    if (f) {
      const { out, next } = runOf(ncaa, f.t),
        reached = (next ?? out)?.round ?? 1,
        opp = next ? otherSide(next, f.t) : null,
        base = {
          art: 'bracket-hoops' as const,
          mark: String(f.seed),
          school: f.t,
          eyebrow: `${PO.REGION_NAMES[f.region]} region`,
          title: 'National Tournament',
          badge: `No. ${f.seed} seed`,
          mine: true,
          ...(reached >= 3
            ? { ribbon: reached === 6 ? 'National title game' : PO.roundNames(field)[reached] }
            : {}),
        };
      if (out) {
        return {
          ...base,
          ...result(out, f.t),
          line:
            out.round === 6
              ? 'National runner-up'
              : `Out in the ${PO.roundNames(field)[out.round]}`,
        };
      }
      return {
        ...base,
        ...(reached < 3 ? { line: PO.roundNames(field)[reached] } : {}),
        ...(opp ? { versus: opp, versusLine: `No. ${ncaa.seeds[opp]} seed` } : {}),
      };
    }
    if (s.post.bubble?.firstOut.some(yours))
      return {
        art: 'envelope',
        mark: '–',
        school: s.post.bubble.firstOut.find(yours)!,
        eyebrow: 'National Tournament',
        title: 'Selection Day',
        line: 'First four out',
        mine: true,
      };
  }
  // ---- conference tournaments and Selection Day
  const conf = opts.conference;
  if ((ev.key === 'conftourney' || ev.key === 'selection') && conf && !field) {
    const champ = s.post.champions[conf.id],
      autoBid =
        (s.conferences.find((c) => c.id === conf.id)?.teams.length ?? 0) >=
        PO.autoBidMembers(opts.rules),
      bracket = s.post.conf[conf.id],
      proj = opts.projected,
      seedIn = (t: string) => proj?.field.find((x) => x.t === t)?.seed,
      projText = (t: string) => {
        const seed = seedIn(t);
        return seed
          ? proj!.bubble.lastIn.includes(t)
            ? `Last four in · projected No. ${seed}`
            : `Projected No. ${seed} seed`
          : 'Outside the projected field';
      };
    if (champ && yours(champ)) {
      const fin = bracket?.games.find((g) => g.w === champ && !g.next);
      return {
        art: 'cup',
        school: champ,
        eyebrow: 'Conference tournament',
        title: `${conf.short} champions`,
        ...(fin ? result(fin, champ) : {}),
        mine: true,
        ...(autoBid ? { ribbon: 'Automatic bid' } : {}),
        celebrate: true,
      };
    }
    if (opts.commissioner) {
      const inField = schools.filter((t) => seedIn(t)).length,
        hc = s.conferences.find((c) => c.id === conf.id),
        // the office's face: its champion, else its best-placed member in the projected field,
        // else the top of its standings
        face =
          champ ??
          schools
            .filter((t) => seedIn(t))
            .sort((a, b) => seedIn(a)! - seedIn(b)! || DM.byText(a, b))[0] ??
          (hc ? standingsOf(s, hc)[0] : lead);
      return {
        art: ev.key === 'selection' ? 'envelope' : 'cup',
        mark: String(inField),
        school: face,
        eyebrow: conf.name,
        title: ev.key === 'selection' ? 'Selection Day' : `${conf.short} tournament`,
        badge: String(inField),
        badgeLabel: `projected tournament ${inField === 1 ? 'bid' : 'bids'}`,
        line: champ
          ? autoBid
            ? `${champ} won the automatic bid`
            : `${champ} won the tournament`
          : undefined,
        mine: true,
      };
    }
    const seed = bracket?.seeds[lead],
      out = bracket && runOf(bracket, lead).out;
    return ev.key === 'selection'
      ? {
          art: 'envelope',
          mark: String(seedIn(lead) ?? '?'),
          school: lead,
          eyebrow: 'National Tournament',
          title: 'Selection Day',
          ...(seedIn(lead)
            ? {
                badge: `No. ${seedIn(lead)}`,
                badgeLabel: 'projected seed',
                ...(proj!.bubble.lastIn.includes(lead) ? { line: 'Last four in' } : {}),
              }
            : { line: projText(lead) }),
          mine: true,
        }
      : {
          art: 'cup',
          school: lead,
          eyebrow: 'Conference tournament',
          title: `${conf.short} tournament`,
          // the conference seed once the bracket is set, the projected tournament seed before it
          ...(seed
            ? {
                badge: `No. ${seed}`,
                badgeLabel: 'conference seed',
                line: opts.stakes ?? projText(lead),
                ...(out ? result(out, lead) : {}),
              }
            : seedIn(lead)
              ? { badge: `No. ${seedIn(lead)}`, badgeLabel: 'projected tournament seed' }
              : { line: projText(lead) }),
          mine: true,
        };
  }
  if (!OFFSEASON.has(ev.key)) return null;
  // Recruiting, visits and roster stages belong to the schools; a commissioner's office shows the
  // awards only.
  if (opts.commissioner && ev.key !== 'awards') return null;
  // ---- the offseason, stage by stage
  const school = lead,
    // an offseason moment counts only what that stage is about, never the season record
    base = () => ({ school, title: ev.title, mine: true });
  const board = (t: string) =>
    s.boards[t]?.length ? { line: `${s.boards[t].length} on your board` } : {};
  const sig = s.signings?.[school],
    signed = sig && sig.year === s.year ? sig.rows.filter((r) => r.outcome === 'signed').length : 0;
  switch (ev.key) {
    case 'awards': {
      const won = s.awards?.find((a) => yours(a.school)),
        top = won ?? s.awards?.[0];
      return top
        ? {
            ...base(),
            art: 'medal',
            school: top.school,
            eyebrow: 'Awards',
            title: top.name,
            line: top.winner,
            mine: !!won,
            ribbon: 'Award winner',
          }
        : { ...base(), art: 'medal' };
    }
    case 'early':
    case 'spring':
      return {
        ...base(),
        art: 'sign',
        ...(sig && sig.year === s.year && sig.stage === ev.key && sig.classRank
          ? { badge: `No. ${sig.classRank}`, badgeLabel: `class · ${signed} signed` }
          : board(school)),
      };
    case 'departures':
    case 'portal': {
      const leaving = s.departures?.[school]?.length ?? 0;
      return {
        ...base(),
        art: 'portal',
        ...(leaving ? { badge: String(leaving), badgeLabel: 'leaving' } : {}),
        ...(s.transfers.length ? { line: `${s.transfers.length} in the portal` } : {}),
      };
    }
    case 'retention':
      return { ...base(), art: 'clipboard' };
    case 'carousel':
    case 'hire': {
      const poach = s.poach?.[school];
      return {
        ...base(),
        art: 'whistle',
        ...(poach ? { line: `${poach.by} wants your head coach` } : {}),
      };
    }
    case 'development': {
      const dev = s.devReport?.[school] ?? [],
        gain = dev.length
          ? Math.round(dev.reduce((n, p) => n + p.after - p.before, 0) / dev.length)
          : 0;
      return {
        ...base(),
        art: 'barbell',
        ...(dev.length ? { badge: (gain >= 0 ? '+' : '') + gain, badgeLabel: 'average gain' } : {}),
      };
    }
    case 'summer':
    case 'evaluation':
    case 'showcase':
      return { ...base(), art: 'scout', ...board(school) };
    case 'preseason':
    case 'rollover': {
      const poll = s.polls[0]?.teams.findIndex((e) => e.t === school) ?? -1;
      return {
        ...base(),
        art: 'climb',
        ...(poll >= 0 ? { badge: `No. ${poll + 1}`, badgeLabel: 'preseason poll' } : {}),
      };
    }
  }
  return null;
}
