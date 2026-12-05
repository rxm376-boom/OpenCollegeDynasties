// Booster and fan asks: each season a school's boosters ask for one investment and back it with a
// pledge, and its fans ask for two things on the field or at the gate. The asks run one athletic
// year, July to June, and are judged at its end, once every season and offseason window they
// could be met in has passed. Meeting an ask pays the pledge and
// lifts fan support; missing one costs a little support and nothing else.
import type { World } from './engine';
import { schoolOf, seeded, money } from './engine';
import { isFcsNow, peerGroup } from './divisions';
import { isRivalry, rivals } from './matchups';
import { SUPPORT_COSTS } from './staff';
import { shareRoom, finance } from './management';
import * as HPRO from './hoops/program';
import * as V from './venue';
import * as VB from './venue-build';
import { HOOPS_SPORTS } from './hoops/types';

/** The school's basketball facilities, when it plays basketball on the school budget. */
function hoopsVenue(w: World, name: string) {
  const h = w.hoops;
  if (!h || !HOOPS_SPORTS.some((k) => h[k]?.programs[name])) return null;
  const st = h.schools.find((x) => x.name === name);
  return {
    built: st ? V.progress(st.venue) : 0,
    practice: st?.practice ?? 0,
    project: st?.project,
  };
}
/** How full the arena would be for an ordinary game, from the stronger program's fans. */
const hoopsDemand = (w: World, name: string) =>
  Math.max(
    0,
    ...HOOPS_SPORTS.map((k) => {
      const p = w.hoops?.[k]?.programs[name];
      return p ? HPRO.turnout(p, 50, false) : 0;
    }),
  );
/** The school's best basketball prestige, 0 when it plays none. */
const hoopsPrestige = (w: World, name: string) =>
  Math.max(0, ...HOOPS_SPORTS.map((k) => w.hoops?.[k]?.programs[name]?.prestige ?? 0));

export type AskKind =
  | 'training'
  | 'stadium'
  | 'strength'
  | 'performance'
  | 'revenue'
  | 'rivalry'
  | 'postseason'
  | 'expectations'
  | 'tickets'
  | 'arena'
  | 'ncaa';
export type Ask = {
  kind: AskKind;
  from: 'boosters' | 'fans';
  title: string;
  /** Booster money paid when the ask is met. */
  pledge: number;
  /** Staff level, revenue-share amount or ticket price the ask names. */
  target?: number;
  result?: 'met' | 'missed';
};
export type Agenda = {
  /** The season whose settlement judges these asks. */
  year: number;
  asks: Ask[];
  /** The school as it stood when the asks were made. */
  start: {
    project: string | null;
    /** Builds the stadium had opened or started (venue.ts progress). */
    stadium: number;
    strength: number;
    facilityAge: number;
    /** The arena's builds and the practice facility level, for schools that play basketball. */
    arena?: number;
    practice?: number;
  };
  history: { year: number; met: number; missed: number; pledges: number }[];
  /** Last season's asks as they were judged, for the moment that reports them. */
  judged?: { title: string; met: boolean }[];
};

/** Fan support for a met fan ask and a met booster ask. A missed ask only forgoes its reward. */
export const REWARD = { fans: 1, boosters: 0.5, missed: 0 };
const PROJECT_ASKS: AskKind[] = ['training', 'stadium', 'strength'];

/** What the venue's cheapest open piece costs: what boosters pledge toward. */
function cheapestBuild(w: World, sport: V.VenueSport, name: string) {
  const open = VB.plans(w, sport, name).filter((p) => !p.blocked);
  return open.length ? Math.min(...open.map((p) => p.cost)) : 0;
}
function projectCost(w: World, name: string, kind: AskKind) {
  const s = schoolOf(w, name);
  if (kind === 'stadium') return cheapestBuild(w, 'football', name);
  if (kind === 'strength') return 9000000 * (1 + (s.strength ?? 0) * 0.5);
  return 12000000 * (1 + Math.max(0, s.attributes.facilities - 65) / 50);
}
const round = (n: number) => Math.round(n / 50000) * 50000;

/** Opens the asks a school's boosters and fans make for the given season. */
export function openAgenda(w: World, name: string, year: number) {
  const s = schoolOf(w, name),
    r = seeded(w.seed + ':agenda:' + year + ':' + name),
    fcs = isFcsNow(w, name),
    performance = s.support?.performance ?? 1,
    occupancy = finance(w, name).occupancy,
    age = s.program?.facilityAge ?? 0,
    asks: Ask[] = [];
  const boosters: [AskKind, number][] = [];
  if (!s.project && s.attributes.facilities < 92 && age >= 2) boosters.push(['training', 1 + age]);
  if (!s.venue.build && occupancy > 0.85 && VB.plans(w, 'football', name).some((p) => !p.blocked))
    boosters.push(['stadium', 2]);
  if (!s.project && (s.strength ?? 0) < 3 && s.attributes.facilities >= 70)
    boosters.push(['strength', 2]);
  if (performance < 3) boosters.push(['performance', 3 - performance]);
  if (!fcs && s.nil < shareRoom(w, name) - 1000000) boosters.push(['revenue', 2]);
  const venue = hoopsVenue(w, name);
  if (venue && !venue.project && hoopsDemand(w, name) > 0.9) boosters.push(['arena', 2]);
  if (boosters.length) {
    let n = r() * boosters.reduce((t, b) => t + b[1], 0);
    const kind = boosters.find((b) => (n -= b[1]) <= 0)?.[0] ?? boosters[0][0],
      scale = fcs ? 0.15 : 1;
    if (PROJECT_ASKS.includes(kind)) {
      const cost = projectCost(w, name, kind);
      asks.push({
        kind,
        from: 'boosters',
        title:
          kind === 'training'
            ? 'Renovate the training facilities'
            : kind === 'stadium'
              ? 'Build onto the stadium'
              : 'Build out strength and nutrition',
        pledge: round(cost * (kind === 'stadium' ? 0.25 : 0.3) * (fcs ? 0.5 : 1)),
      });
    } else if (kind === 'arena') {
      asks.push({
        kind,
        from: 'boosters',
        title: 'Build onto the arena or practice facility',
        pledge: round(cheapestBuild(w, 'basketball', name) * 0.3),
      });
    } else if (kind === 'performance') {
      const target = performance + 1;
      asks.push({
        kind,
        from: 'boosters',
        title: 'Grow the performance staff',
        target,
        pledge: round(
          Math.max(
            500000,
            2 * (SUPPORT_COSTS.performance[target] - SUPPORT_COSTS.performance[performance]),
          ) * scale,
        ),
      });
    } else {
      const target = Math.min(shareRoom(w, name), round(s.nil + 1500000));
      asks.push({
        kind,
        from: 'boosters',
        title: 'Raise revenue sharing to ' + money(target),
        target,
        pledge: round((target - s.nil) * 0.5),
      });
    }
  }
  const expected = s.fans?.history.at(-1)?.expected ?? 0.5,
    fans: AskKind[] = ['expectations', 'tickets'];
  if (rivals(w, name).length) fans.push('rivalry', 'rivalry');
  if (expected >= 0.45) fans.push('postseason', 'postseason');
  if (hoopsPrestige(w, name) >= 55) fans.push('ncaa', 'ncaa');
  while (asks.filter((a) => a.from === 'fans').length < 2 && fans.length) {
    const kind = fans.splice(Math.floor(r() * fans.length), 1)[0];
    if (asks.some((a) => a.kind === kind)) continue;
    asks.push({
      kind,
      from: 'fans',
      title:
        kind === 'rivalry'
          ? 'Win a rivalry game'
          : kind === 'postseason'
            ? fcs
              ? 'Reach the FCS playoff'
              : 'Reach a bowl game'
            : kind === 'tickets'
              ? 'Keep tickets at $' + s.ticket + ' or less'
              : kind === 'ncaa'
                ? 'Make the National Tournament in basketball'
                : 'Meet expectations',
      pledge: 0,
      ...(kind === 'tickets' ? { target: s.ticket } : {}),
    });
  }
  s.agenda = {
    year,
    asks,
    start: {
      project: s.project?.kind ?? null,
      stadium: V.progress(s.venue),
      strength: s.strength ?? 0,
      facilityAge: age,
      ...(venue ? { arena: venue.built, practice: venue.practice } : {}),
    },
    history: s.agenda?.history ?? [],
  };
}
export function initializeAgendas(w: World) {
  if (!w.season) return;
  for (const s of w.schools) if (!s.agenda) openAgenda(w, s.name, w.year);
}

/** Whether an ask is met as the school stands now; judged at the end of the athletic year. */
export function met(w: World, name: string, a: Ask) {
  const s = schoolOf(w, name),
    g = s.agenda!,
    season = s.fans?.history.find((h) => h.year === w.year),
    reasons = season?.reasons ?? [];
  switch (a.kind) {
    case 'training':
      return (
        (s.project?.kind === 'training' && g.start.project !== 'training') ||
        ((s.program?.facilityAge ?? 9) < g.start.facilityAge &&
          V.progress(s.venue) === g.start.stadium)
      );
    case 'stadium':
      return V.progress(s.venue) > g.start.stadium;
    case 'strength':
      return (
        (s.project?.kind === 'strength' && g.start.project !== 'strength') ||
        (s.strength ?? 0) > g.start.strength
      );
    case 'performance':
      return (s.support?.performance ?? 1) >= (a.target ?? 3);
    case 'revenue':
      return s.nil >= (a.target ?? 0);
    case 'tickets':
      return s.ticket <= (a.target ?? 0);
    case 'arena': {
      const v = hoopsVenue(w, name);
      return (
        !!v &&
        (!!v.project ||
          v.built > (g.start.arena ?? v.built) ||
          v.practice > (g.start.practice ?? 3))
      );
    }
    case 'ncaa':
      return HOOPS_SPORTS.some(
        (k) => w.hoops?.[k]?.history?.find((r) => r.year === w.year)?.lines[name]?.[4],
      );
    case 'expectations':
      return !!season && season.score >= -5;
    case 'postseason':
      return reasons.some((x) =>
        /Bowl|Playoff berth|National champion|FCS playoff|conference title/.test(x),
      );
    case 'rivalry':
      return w.season.games.some(
        (x) => x.winner === name && isRivalry(w, x.home, x.away) && [x.home, x.away].includes(name),
      );
  }
}

/** Live status of the user's asks for the season in progress. */
export function agendaReport(w: World, name = w.user) {
  const s = schoolOf(w, name);
  return (s.agenda?.asks ?? []).map((a) => ({
    ...a,
    done: a.result ?? (met(w, name, a) ? 'met' : null),
  }));
}

/**
 * Judges every school's asks at the season's settlement (after fan support settles), pays the
 * pledges, moves fan support, and opens next season's asks. Returns each school's pledges paid.
 */
export function settleAgendas(
  w: World,
  pay: (name: string, label: string, amount: number) => void,
) {
  const settled: {
    s: (typeof w.schools)[number];
    change: number;
    done: number;
    pledges: number;
  }[] = [];
  for (const s of w.schools) {
    const g = s.agenda;
    if (!g || g.year !== w.year) {
      openAgenda(w, s.name, w.year + 1);
      continue;
    }
    let change = 0,
      pledges = 0,
      done = 0;
    for (const a of g.asks) {
      a.result = met(w, s.name, a) ? 'met' : 'missed';
      if (a.result === 'met') {
        done++;
        change += REWARD[a.from];
        if (a.pledge) {
          pledges += a.pledge;
          pay(s.name, 'Booster pledge · ' + a.title, a.pledge);
        }
      } else change += REWARD.missed;
    }
    settled.push({ s, change, done, pledges });
  }
  // Like the season itself, asks are judged against the school's peers (power conferences, the
  // rest of FBS, or FCS): meeting more of them than the peers did grows the fan base, meeting
  // fewer lets it slip a little, and each group's fan support as a whole holds steady.
  const totals = new Map<string, [number, number]>();
  for (const x of settled) {
    const t = totals.get(peerGroup(w, x.s.name)) ?? [0, 0];
    t[0] += x.change;
    t[1]++;
    totals.set(peerGroup(w, x.s.name), t);
  }
  for (const { s, change: raw, done, pledges } of settled) {
    const g = s.agenda!,
      change =
        Math.round(
          (raw - totals.get(peerGroup(w, s.name))![0] / totals.get(peerGroup(w, s.name))![1]) * 10,
        ) / 10,
      season = s.fans?.history.find((h) => h.year === w.year);
    if (s.audience && change) {
      const floor = Math.max(
        15,
        Math.min(100, (s.attributes.tradition ?? s.attributes.appeal) - 22),
      );
      s.audience.fanSupport = Math.max(floor, Math.min(100, s.audience.fanSupport + change));
      if (season) {
        season.support = Math.round(s.audience.fanSupport * 10) / 10;
        season.change = Math.round((season.change + change) * 10) / 10;
      }
    }
    if (season && season.reasons.length < 12)
      season.reasons.push(
        done === g.asks.length
          ? 'Every booster and fan ask met'
          : done
            ? 'Met ' + done + ' of ' + g.asks.length + ' booster and fan asks'
            : 'Booster and fan asks went unmet',
      );
    const history = [
      ...g.history,
      { year: w.year, met: done, missed: g.asks.length - done, pledges },
    ].slice(-6);
    openAgenda(w, s.name, w.year + 1);
    s.agenda!.history = history;
    s.agenda!.judged = g.asks.map((a) => ({ title: a.title, met: a.result === 'met' }));
  }
}

/** Booster asks a CPU school can act on with a project, cheapest first. */
export function cpuProjectAsk(w: World, name: string) {
  const g = schoolOf(w, name).agenda;
  return g?.asks.find((a) => a.from === 'boosters' && PROJECT_ASKS.includes(a.kind) && !a.result)
    ?.kind as 'training' | 'stadium' | 'strength' | undefined;
}
