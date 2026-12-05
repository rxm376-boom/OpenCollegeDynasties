// The athletic department across sports: the all-sports cup, the department's year-by-year
// history, and adding or dropping a sport at the start of a year (in a league, only when every
// member agrees). The cup and history are read from each sport's own season records, so they
// add nothing to a save.
import type { World } from './engine';
import * as E from './engine';
import * as CAL from './calendar';
import * as HO from './hoops';
import * as SE from './hoops/season';
import * as PO from './hoops/postseason';
import type { HSeasonRecord, HSport } from './hoops/types';
import * as DM from './det-math';
import { HOOPS_SPORTS } from './hoops/types';

// ---- The all-sports cup -------------------------------------------------------------------------
export type CupRow = { school: string; points: number; by: Partial<Record<CAL.Sport, number>> };
const cap = (n: number) => Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;

/** Football points for a season: record, final poll, playoff, bowls and the title. */
function footballPoints(w: World, year: number) {
  const h = w.history.find((x) => x.year === year),
    out = new Map<string, number>();
  if (!h?.records) return out;
  const poll = h.poll || [],
    field = new Set(h.field || []),
    bowlWins = new Set((h.bowls || []).map((b) => b[1]));
  for (const r of h.records) {
    const games = r.wins + r.losses,
      rank = poll.indexOf(r.team) + 1;
    out.set(
      r.team,
      cap(
        (games ? (40 * r.wins) / games : 0) +
          (rank ? 26 - rank : 0) +
          (field.has(r.team) ? 15 : 0) +
          (bowlWins.has(r.team) ? 5 : 0) +
          (h.champion === r.team ? 30 : 0),
      ),
    );
  }
  return out;
}
/** Basketball points for a season: record, final poll, NCAA seed and wins, the title. */
function hoopsPoints(rec: HSeasonRecord | undefined) {
  const out = new Map<string, number>();
  if (!rec) return out;
  for (const [t, l] of Object.entries(rec.lines)) {
    const games = l[0] + l[1],
      rank = rec.poll.indexOf(t) + 1;
    out.set(
      t,
      cap(
        (games ? (40 * l[0]) / games : 0) +
          (rank ? 26 - rank : 0) +
          (l[4] ? 15 + 6 * l[5] : 0) +
          (rec.champion === t ? 10 : 0),
      ),
    );
  }
  return out;
}
/** Each basketball sport's season records, including a dropped sport's archive. */
export function hoopsRecords(w: World, sport: HSport): HSeasonRecord[] {
  return [...(w.hoops?.past?.[sport] || []), ...(w.hoops?.[sport]?.history || [])];
}
/**
 * A basketball season's points for the cup: its closed record, or, while that year's season is
 * still being played, the record as it stands, so the cup counts every sport all year.
 */
function hoopsYear(w: World, sport: HSport, year: number) {
  const done = hoopsRecords(w, sport).find((r) => r.year === year);
  if (done) return done;
  const s = w.hoops?.[sport];
  return s && s.year === year && s.games.some((g) => g.hs !== undefined)
    ? SE.seasonSoFar(s)
    : undefined;
}
/** The cup for an athletic year: every school's points from each sport it played that year. */
export function cup(w: World, year: number): CupRow[] {
  const sources: [CAL.Sport, Map<string, number>][] = [
      ['football', footballPoints(w, year)],
      ['mbb', hoopsPoints(hoopsYear(w, 'mbb', year))],
    ],
    rows = new Map<string, CupRow>();
  for (const [sport, pts] of sources)
    for (const [t, n] of pts) {
      const row = rows.get(t) ?? rows.set(t, { school: t, points: 0, by: {} }).get(t)!;
      row.by[sport] = n;
      row.points = Math.round((row.points + n) * 10) / 10;
    }
  return [...rows.values()].sort((a, b) => b.points - a.points || DM.byText(a.school, b.school));
}
/** Athletic years with any finished season, newest first. */
export function cupYears(w: World) {
  const years = new Set<number>();
  for (const h of w.history) if (h.records) years.add(h.year);
  for (const sp of HOOPS_SPORTS) for (const r of hoopsRecords(w, sp)) years.add(r.year);
  return [...years].sort((a, b) => b - a);
}

// ---- Department history -------------------------------------------------------------------------
export type DepartmentYear = {
  year: number;
  football?: { record: string; finish: string };
  mbb?: { record: string; finish: string };
  cup?: { rank: number; of: number; points: number };
};
const ROUNDS = [
  'First Round',
  'Second Round',
  'Regional Semifinals',
  'Regional Finals',
  'National Semifinals',
  'Final',
];
function hoopsFinish(rec: HSeasonRecord, t: string) {
  const l = rec.lines[t];
  if (rec.champion === t) return 'National champion';
  if (l[4]) {
    const lost = rec.firstFour?.includes(t)
      ? PO.playInName(rec.firstFour.length)
      : ROUNDS[Math.min(5, l[5])];
    return `No. ${l[4]} seed, lost in the ${lost}`;
  }
  const rank = rec.poll.indexOf(t) + 1;
  return rank ? `Final poll No. ${rank}` : 'No postseason';
}
export function departmentHistory(w: World, school: string): DepartmentYear[] {
  return cupYears(w).map((year) => {
    const row: DepartmentYear = { year },
      h = w.history.find((x) => x.year === year),
      fr = h?.records?.find((r) => r.team === school);
    if (fr) {
      const rank = (h!.poll || []).indexOf(school) + 1,
        bowl = (h!.bowls || []).find((b) => b[1] === school || b[2] === school);
      row.football = {
        record: `${fr.wins}–${fr.losses}`,
        finish:
          h!.champion === school
            ? 'National champion'
            : (h!.field || []).includes(school)
              ? 'Playoff'
              : bowl
                ? (bowl[1] === school ? 'Won the ' : 'Lost the ') + bowl[0]
                : rank
                  ? `Final poll No. ${rank}`
                  : 'No postseason',
      };
    }
    for (const sp of HOOPS_SPORTS) {
      const rec = hoopsRecords(w, sp).find((r) => r.year === year),
        l = rec?.lines[school];
      if (rec && l) row[sp] = { record: `${l[0]}–${l[1]}`, finish: hoopsFinish(rec, school) };
    }
    const table = cup(w, year),
      i = table.findIndex((r) => r.school === school);
    if (i >= 0) row.cup = { rank: i + 1, of: table.length, points: table[i].points };
    return row;
  });
}

// ---- Adding and dropping sports -----------------------------------------------------------------
/** Why the sports can't change now, or null at the start of an athletic year. */
export function sportsWindow(w: World): string | null {
  // football is either waiting on last year's review (it runs first thing in the new year) or
  // at the first week of the new season
  const reviewPending = w.phase === 'review' && !!w.calendar && w.calendar.year === w.year + 1;
  if (CAL.hasSport(w, 'football') && !reviewPending && (w.phase !== 'regular' || w.week !== 1))
    return 'Sports change at the start of a year, before the football season.';
  if (w.calendar && w.calendar.week >= 3)
    return 'Sports change at the start of a year, before July’s evaluation events.';
  for (const sp of HO.hoopsSports(w)) {
    const s = w.hoops?.[sp];
    if (s && (s.offseason || s.year !== (w.calendar?.year ?? s.year)))
      return 'Sports change at the start of a year.';
  }
  return null;
}
const same = (a: CAL.Sport[], b: CAL.Sport[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** Changes the dynasty's sports in place. Offline this is the player's call; leagues vote. */
export function changeSports(w: World, list: unknown) {
  const next = CAL.validSports(list),
    prev = CAL.sportsOf(w);
  if (same(next, prev)) throw Error('Those are the sports you already play.');
  const reason = sportsWindow(w);
  if (reason) throw Error(reason);
  const footballBefore = prev.includes('football'),
    footballAfter = next.includes('football');
  if (w.commissioner && footballBefore !== footballAfter)
    throw Error('A commissioner dynasty keeps its football conference.');
  // last year's football review runs first, so football sits at the new season either way
  if (footballBefore && w.phase === 'review') E.advance(w, w.week + 1);
  const year = w.calendar?.year ?? w.year,
    hoops = HO.hoopsSports(w);
  // dropped basketball sports keep their season records for the department history
  for (const sp of hoops)
    if (!next.includes(sp)) {
      const h = w.hoops!,
        s = h[sp]!;
      h.past = { ...h.past, [sp]: [...(h.past?.[sp] || []), ...s.history].slice(-60) };
      delete h[sp];
    }
  if (!footballBefore && footballAfter) addFootball(w, year);
  const added = next.filter((sp): sp is HSport => sp !== 'football' && !hoops.includes(sp));
  if (!next.includes('mbb')) {
    // football only again: the dynasty steps by football phase
    delete w.sports;
    delete w.calendar;
  } else {
    w.sports = next;
    if (!w.calendar) CAL.startCalendar(w);
  }
  if (added.length) addHoops(w, added);
  HO.ensurePrograms(w);
  E.validateWorld(w);
}

function addHoops(w: World, sports: HSport[]) {
  const at = w.calendar!,
    football = CAL.hasSport(w, 'football');
  w.hoops ??= { user: football ? w.user : HO.hoopsUser(w), schools: [] };
  if (football) w.hoops.user = w.user;
  const humans = HO.hoopsHumans(w);
  for (const sp of sports) {
    const s = SE.createSport(sp, `${w.seed}:${sp}:${at.year}`, at.year, at.week, HO.rivalsAmong(w));
    for (const t of humans) if (!s.programs[t]) throw Error(`${t} doesn’t play basketball.`);
    // season records from an earlier run of this sport come back with it
    if (w.hoops.past?.[sp]) {
      s.history = [...w.hoops.past[sp]!, ...s.history];
      const { [sp]: _, ...rest } = w.hoops.past;
      w.hoops.past = rest;
    }
    if (w.league)
      for (const p of [...s.recruits, ...s.transfers])
        p.offers = p.offers.filter((o) => !humans.includes(o.school));
    w.hoops[sp] = s;
  }
}

/** Football starts fresh in the current year: its own schools, rosters and schedule. */
function addFootball(w: World, year: number) {
  const user = HO.hoopsUser(w),
    humans = w.league ? HO.hoopsHumans(w) : [user];
  for (const t of humans)
    if (!E.footballDivision(t)) throw Error(`${t} doesn’t play Division I football.`);
  const fresh = E.createWorld({
      name: w.name,
      user,
      seed: `${w.seed}:football:${year}`,
      startYear: year,
    }),
    keep = new Set([
      'id',
      'name',
      'revision',
      'sports',
      'calendar',
      'hoops',
      'league',
      'settings',
      'seed',
      'version',
      'createdAt',
      'history',
      'news',
    ]),
    target = w as unknown as Record<string, unknown>,
    source = fresh as unknown as Record<string, unknown>,
    // basketball offices keep their own records, apart from the new football conferences
    offices = w.league?.hoopsOffices
      ? w.conferences.filter((c) => c.id in w.league!.hoopsOffices!)
      : [];
  for (const k of Object.keys(target)) if (!keep.has(k) && !(k in source)) delete target[k];
  for (const k of Object.keys(source)) if (!keep.has(k)) target[k] = source[k];
  if (offices.length && w.league?.hoopsOffices) {
    const moved: Record<string, string> = {},
      was = w.commissioner?.conference;
    let n = w.conferences.length;
    for (const c of offices) {
      while (w.conferences.some((x) => x.id === 'c' + n)) n++;
      const id = 'c' + n++;
      moved[c.id] = id;
      w.conferences.push({ ...c, id, teams: [], groups: undefined, tv: undefined });
    }
    w.league.hoopsOffices = Object.fromEntries(
      Object.entries(w.league.hoopsOffices).map(([k, v]) => [moved[k] ?? k, v]),
    );
    w.league.commissioners = w.league.commissioners?.map((k) => moved[k] ?? k);
    if (w.commissioner && was && moved[was]) w.commissioner.conference = moved[was];
  }
  w.settings = { ...fresh.settings!, delegate: w.settings!.delegate };
  if (w.league) {
    w.league.boards = {};
    for (const p of [...w.recruits, ...w.transfers])
      p.offers = p.offers.filter((o) => o.school === user || !humans.includes(o.school));
  }
  // the basketball schools now share their football school's budget
  if (w.hoops)
    for (const t of humans) {
      const st = w.hoops.schools.find((x) => x.name === t);
      if (st) {
        delete st.cash;
        delete st.ledger;
      }
    }
  E.news(w, 'Football is back', `${user} starts a football program in ${year}.`);
}

// ---- League votes -------------------------------------------------------------------------------
/** A league member's vote: propose these sports or agree to the open proposal. Proposing the
 * sports the league already plays withdraws the proposal. */
export function vote(w: World, voter: string, list: unknown) {
  if (!w.league) throw Error('Votes are for online leagues.');
  const next = CAL.validSports(list);
  if (same(next, CAL.sportsOf(w))) {
    delete w.league.sportsVote;
    return;
  }
  const reason = sportsWindow(w);
  if (reason) throw Error(reason);
  const open = w.league.sportsVote;
  if (open && same(open.sports, next)) {
    if (!open.yes.includes(voter)) open.yes.push(voter);
  } else w.league.sportsVote = { sports: next, yes: [voter] };
}
/** Applies a proposal everyone agreed to; a proposal left open when the window closes lapses. */
export function settleVote(w: World, voters: string[]): World {
  const v = w.league?.sportsVote;
  if (!v) return w;
  const out: World = JSON.parse(JSON.stringify(w));
  if (sportsWindow(out)) {
    delete out.league!.sportsVote;
    return out;
  }
  if (!voters.length || !voters.every((x) => v.yes.includes(x))) return w;
  delete out.league!.sportsVote;
  changeSports(out, v.sports);
  E.news(
    out,
    'The league changed its sports',
    'Every member agreed: the league now plays ' +
      CAL.sportsOf(out)
        .map((s) => CAL.SPORT_LABEL[s] ?? s)
        .join(', ') +
      '.',
  );
  return out;
}
/** A commissioner member's seat: 'conf:<id>', or 'conf:h:<short>' for a basketball office. */
export const officeSeat = (w: World, id: string) =>
  w.league?.hoopsOffices?.[id] !== undefined ? 'conf:h:' + w.league.hoopsOffices[id] : 'conf:' + id;
/** The school a seated league world votes for. */
export const voterOf = (w: World) =>
  w.league?.commissioners
    ? officeSeat(w, w.commissioner!.conference)
    : CAL.hasSport(w, 'football')
      ? w.user
      : HO.hoopsUser(w);
