// Rankings: a rating like the NCAA's NET (who won and by how much, margins capped),
// the weekly media poll, quadrant records and the résumé the selection committee reads.
import type { HGame, HPoll, HSportState, PollEntry } from './types';
import { gauss } from './players';
import * as DM from '../det-math';
import * as PM from '../poll-memory';

/** Games of evidence the preseason view is worth in the rating. */
const PRIOR_GAMES = 3;
export const played = (g: HGame) => g.hs !== undefined && g.as !== undefined;
/** Regular season and conference tournaments; the National Tournament doesn't count toward seeding. */
const counts = (g: HGame) => played(g) && g.k !== 'x';

/** Ratings in points better than an average team on a neutral floor, fitted to results: each
 * game counts half its result and half its margin (capped at 15), after a home-court constant. Starts from the preseason prior and moves
 * off it as games are played. */
/** What a win is worth in the NET, in points of margin. */
const RESULT = 10;
export function netRatings(
  s: HSportState,
  hca: number,
  prior: (t: string) => number,
  /** Count every game played, the National Tournament too (a finished season's full results). */
  all = false,
) {
  const teams = s.conferences.flatMap((c) => c.teams),
    r = new Map(teams.map((t) => [t, 0])),
    gamesOf = new Map<string, { opp: string; m: number }[]>(teams.map((t) => [t, []]));
  for (const g of s.games)
    if (all ? played(g) : counts(g)) {
      // each game counts half its result and half its margin, the way the real NET weighs who
      // won as well as by how much: a close loss is a loss
      const raw = g.hs! - g.as! - (g.n ? 0 : hca),
        m = (Math.max(-15, Math.min(15, raw)) + (g.hs! > g.as! ? RESULT : -RESULT)) / 2;
      gamesOf.get(g.h)?.push({ opp: g.a, m });
      gamesOf.get(g.a)?.push({ opp: g.h, m: -m });
    }
  // a prior worth a few games keeps early-season numbers sane
  const weight = PRIOR_GAMES;
  for (let it = 0; it < 30; it++) {
    for (const t of teams) {
      const list = gamesOf.get(t)!;
      let sum = prior(t) * weight;
      for (const x of list) sum += x.m + r.get(x.opp)!;
      r.set(t, sum / (list.length + weight));
    }
    const mean = teams.reduce((n, t) => n + r.get(t)!, 0) / teams.length;
    for (const t of teams) r.set(t, r.get(t)! - mean);
  }
  return r;
}
export function rankOf(r: Map<string, number>) {
  const order = [...r.keys()].sort((a, b) => r.get(b)! - r.get(a)!);
  return new Map(order.map((t, i) => [t, i + 1]));
}

export type Record_ = { w: number; l: number; cw: number; cl: number };
export function records(s: HSportState) {
  const out = new Map<string, Record_>();
  for (const t of s.conferences.flatMap((c) => c.teams)) out.set(t, { w: 0, l: 0, cw: 0, cl: 0 });
  for (const g of s.games) {
    if (!played(g)) continue;
    const hw = g.hs! > g.as!,
      h = out.get(g.h),
      a = out.get(g.a);
    if (!h || !a) continue;
    if (hw) {
      h.w++;
      a.l++;
    } else {
      a.w++;
      h.l++;
    }
    if (g.k === 'c') {
      if (hw) {
        h.cw++;
        a.cl++;
      } else {
        a.cw++;
        h.cl++;
      }
    }
  }
  return out;
}

/** Quadrant of a game from the opponent's NET rank and where it was played. */
export function quadrant(oppRank: number, site: 'home' | 'neutral' | 'away') {
  const cut = { home: [30, 75, 160], neutral: [50, 100, 200], away: [75, 135, 240] }[site];
  return oppRank <= cut[0] ? 1 : oppRank <= cut[1] ? 2 : oppRank <= cut[2] ? 3 : 4;
}
export type Resume = {
  t: string;
  w: number;
  l: number;
  net: number;
  rating: number;
  q: [number, number][];
  sos: number;
  score: number;
};
export function resumes(s: HSportState, hca: number, prior: (t: string) => number) {
  const r = netRatings(s, hca, prior),
    rank = rankOf(r),
    rec = records(s),
    out = new Map<string, Resume>();
  for (const t of r.keys()) {
    const x = rec.get(t)!;
    out.set(t, {
      t,
      w: x.w,
      l: x.l,
      net: rank.get(t)!,
      rating: r.get(t)!,
      q: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
      sos: 0,
      score: 0,
    });
  }
  const opps = new Map<string, number[]>();
  for (const g of s.games) {
    if (!counts(g)) continue;
    for (const [me, opp, site, won] of [
      [g.h, g.a, g.n ? 'neutral' : 'home', g.hs! > g.as!],
      [g.a, g.h, g.n ? 'neutral' : 'away', g.as! > g.hs!],
    ] as [string, string, 'home' | 'neutral' | 'away', boolean][]) {
      const res = out.get(me),
        or = rank.get(opp);
      if (!res || !or) continue;
      res.q[quadrant(or, site) - 1][won ? 0 : 1]++;
      (opps.get(me) ?? opps.set(me, []).get(me)!).push(r.get(opp)!);
    }
  }
  for (const res of out.values()) {
    const o = opps.get(res.t) || [];
    res.sos = o.length ? o.reduce((a, b) => a + b, 0) / o.length : 0;
    // The committee's read: strength first, then the record, quality wins (with diminishing
    // returns, so a pile of Q1 chances can't outweigh a winning résumé) and the losses.
    const games = res.w + res.l || 1;
    res.score =
      res.rating * 1.6 +
      Math.min(res.q[0][0], 12) * 0.45 +
      res.q[1][0] * 0.15 -
      res.q[0][1] * 0.15 -
      res.q[1][1] * 0.4 -
      res.q[2][1] * 1.2 -
      res.q[3][1] * 2.2 +
      res.sos * 0.15 +
      (res.w / games - 0.6) * 14;
  }
  return out;
}

/** Rating points for about a 73% favourite: how a rating gap turns into a win chance. */
const SOR_SCALE = 6;
/**
 * What voters see in each team (poll-memory.ts), the way football's voters read it: the record
 * against who the team played first, then its rating, blended with the preseason view until the
 * team's own games outweigh it. A mid-season drop-in's real poll adds its lift, fading the same way.
 */
function pollScores(s: HSportState, strength: (t: string) => number, hca: number, anchored = true) {
  const teams = s.conferences.flatMap((c) => c.teams),
    rec = records(s),
    anchor = anchored && s.anchor?.year === s.year ? s.anchor.by : undefined,
    bar = PM.barOf(teams.map(strength)),
    games = new Map<string, PM.ResumeGame[]>(teams.map((t) => [t, []]));
  for (const g of s.games)
    if (played(g)) {
      const edge = g.n ? 0 : hca;
      games.get(g.h)?.push({ opp: strength(g.a), edge, won: g.hs! > g.as! });
      games.get(g.a)?.push({ opp: strength(g.h), edge: -edge, won: g.as! > g.hs! });
    }
  return new Map(
    teams.map((t) => {
      const list = games.get(t)!,
        gp = list.length,
        a = anchor?.[t],
        x = rec.get(t)!;
      return [
        t,
        PM.resumeRating(
          strength(t),
          PM.strengthOfRecord(list, bar, SOR_SCALE),
          gp,
          PRIOR_GAMES,
          x.l,
        ) + (a ? (a[0] * (a[1] + PRIOR_GAMES)) / (gp + PRIOR_GAMES) : 0),
      ];
    }),
  );
}
/**
 * Carries a real poll (best first) into the polls that follow: its teams take the computed
 * scores in its order and teams it leaves out drop just below them; the lift fades as each
 * team plays.
 */
export function anchorPoll(
  s: HSportState,
  teams: string[],
  strength: (t: string) => number,
  hca: number,
) {
  const raw = pollScores(s, strength, hca, false),
    rec = records(s),
    pool = [...raw.entries()].sort((a, b) => b[1] - a[1] || DM.byText(a[0], b[0])),
    ranked = teams.filter((t) => raw.has(t));
  if (!ranked.length) return;
  const target = new Map(ranked.map((t, i) => [t, pool[i][1]])),
    floor = pool[ranked.length - 1][1] - 0.5;
  pool
    .filter(([t, v]) => !target.has(t) && v > floor)
    .forEach(([t], i) => target.set(t, floor - 0.01 * (i + 1)));
  const by: Record<string, [number, number]> = {};
  for (const [t, v] of target) {
    const x = rec.get(t)!;
    by[t] = [Math.round((v - raw.get(t)!) * 100) / 100, x.w + x.l];
  }
  s.anchor = { year: s.year, by };
}

/** The media poll: 62 voters rank teams by their resumes, each with a little noise. Once the
 * national tournament is decided, voters put its champion first, as in football's final poll. */
export function poll(
  s: HSportState,
  label: string,
  wk: number,
  strength: (t: string) => number,
  hca: number,
  r: () => number,
  champion?: string,
): HPoll {
  // the National Tournament's field by how far each team got, the way football's playoff reads
  const out = new Map<string, number>();
  for (const g of s.post.ncaa?.games ?? [])
    if (g.a && g.b && g.w) out.set(g.w === g.a ? g.b : g.a, g.round);
  // every result so far, in the order played, for head-to-head between teams side by side
  const base = PM.placeScores(
    PM.bracketOrder(
      PM.voterOrder(
        pollScores(s, strength, hca),
        PM.weekOf(
          s.games
            .filter((g) => played(g) && g.wk <= wk)
            .sort((a, b) => a.wk - b.wk || a.d - b.d)
            .map((g) => [g.h, g.a, g.hs! > g.as! ? g.h : g.a]),
        ),
      ),
      (s.post.field ?? []).map((f) => f.t),
      out,
    ),
  );
  const pool = [...base.entries()].sort((a, b) => b[1] - a[1]).slice(0, 45),
    pts = new Map<string, PollEntry>();
  for (let v = 0; v < 62; v++) {
    const ballot = pool
      .map(([t, b]) => [t, b + gauss(r) * 1.4 + (t === champion ? 1000 : 0)] as [string, number])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25);
    ballot.forEach(([t], i) => {
      const e = pts.get(t) ?? pts.set(t, { t, pts: 0, first: 0 }).get(t)!;
      e.pts += 25 - i;
      if (!i) e.first++;
    });
  }
  const teamsOut = [...pts.values()].sort((a, b) => b.pts - a.pts || b.first - a.first);
  return { wk, label, teams: teamsOut.slice(0, 25) };
}
export const latestPoll = (s: HSportState) => s.polls[s.polls.length - 1];
export function pollRank(s: HSportState, t: string) {
  const p = latestPoll(s);
  const i = p ? p.teams.findIndex((e) => e.t === t) : -1;
  return i >= 0 ? i + 1 : 0;
}
