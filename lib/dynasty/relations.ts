// Relationships between the people playing and the CPU athletic directors and commissioners.
// Everyone starts neutral. Standing changes only from real conduct: poaching, leaving a
// conference, breaking a series or favoring your own schools sours it; scheduling someone,
// protecting a rivalry, fair ballots and seasons of clean conduct build it. A soured
// relationship heals on its own once the conduct stops. Nothing here is a chore, and standing
// never takes earned progress away: it shapes series, committee votes and ballots, and how
// conferences and schools treat your membership moves.
import type { World } from './engine';
import { seeded, isHuman, humanSchools, conferenceOf, isRivalry } from './engine';
import * as COMM from './commissioner';
import * as DM from './det-math';
import { seriesSwaps, type ScheduleLock } from './schedule-rules';

/** What a CPU athletic director or commissioner cares about most. */
export type Care = 'tradition' | 'fairness' | 'people';
export const CARES: Record<Care, { label: string; detail: string }> = {
  tradition: {
    label: 'Tradition',
    detail: 'Rivalries, series and conference loyalty matter most.',
  },
  fairness: {
    label: 'Fairness',
    detail: 'Ballots, votes and favoritism matter most.',
  },
  people: {
    label: 'Their people',
    detail: 'Schools and coaches leaving them matter most.',
  },
};
/** Kinds of conduct and the care each one speaks to. */
export type Kind =
  | 'ballot'
  | 'vote'
  | 'leave'
  | 'poach'
  | 'series'
  | 'schedule'
  | 'admit'
  | 'season';
const KIND_CARE: Record<Kind, Care | null> = {
  ballot: 'fairness',
  vote: 'fairness',
  leave: 'tradition',
  poach: 'people',
  series: 'tradition',
  schedule: 'tradition',
  admit: 'people',
  season: null,
};
/** One remembered act: year, change in standing, what happened. */
export type Note = [number, number, string];
export type Bond = { s: number; notes: Note[]; off?: number };
/** By the person acting ("c:" and a conference id for a commissioner, else a school), then by
 * the CPU party (a school's athletic director, or "c:" and a conference id). */
export type Relations = Record<string, Record<string, Bond>>;

export const NOTES = 6;
/** Standing a season of clean conduct alone can build; beyond it takes real acts. */
export const PASSIVE_CAP = 40;
/** How much a sour relationship heals in a season with no new offense. */
export const HEAL = 6;

export const STANDINGS: [number, string][] = [
  [50, 'Ally'],
  [10, 'Friendly'],
  [-9, 'Neutral'],
  [-49, 'Cold'],
  [-100, 'Rival'],
];
export const standingOf = (s: number) => STANDINGS.find(([at]) => s >= at)![1];

const clamp = (n: number) => Math.max(-100, Math.min(100, Math.round(n)));
export const confKey = (id: string) => 'c:' + id;
const confId = (party: string) => (party.startsWith('c:') ? party.slice(2) : undefined);

/** The person acting right now: the office a commissioner runs, else the school. */
export const actorOf = (w: World) => (w.commissioner ? confKey(w.commissioner.conference) : w.user);
/** Everyone the people play as: their schools and the offices they run. */
export function actors(w: World) {
  return [...humanSchools(w), ...COMM.offices(w).map(confKey)];
}
/** Only CPU athletic directors and commissioners keep relationships. */
export function isCpu(w: World, party: string) {
  const id = confId(party);
  if (id !== undefined)
    return !COMM.offices(w).includes(id) && w.conferences.some((c) => c.id === id);
  return !isHuman(w, party) && w.schools.some((s) => s.name === party);
}
export function careOf(w: World, party: string): Care {
  const r = seeded(w.seed + ':care:' + party)();
  return r < 1 / 3 ? 'tradition' : r < 2 / 3 ? 'fairness' : 'people';
}
export const bondOf = (w: World, actor: string, party: string): Bond | undefined =>
  w.relations?.[actor]?.[party];
export const standing = (w: World, actor: string, party: string) => bondOf(w, actor, party)?.s ?? 0;
/** The display name of a party: a school, or a conference's commissioner. */
export function partyName(w: World, party: string) {
  const id = confId(party);
  return id ? (w.conferences.find((c) => c.id === id)?.name ?? id) : party;
}

/**
 * Records an act by `actor` toward a CPU party. The base change is scaled up when the act is
 * what the party cares about most, and down when it isn't.
 */
export function change(
  w: World,
  party: string,
  kind: Kind,
  base: number,
  text: string,
  actor = actorOf(w),
) {
  if (!base || party === actor || !isCpu(w, party)) return 0;
  const care = careOf(w, party),
    want = KIND_CARE[kind],
    d = Math.round(base * (want === null ? 1 : care === want ? 1.5 : 0.6));
  if (!d) return 0;
  const all = (w.relations ??= {}),
    mine = (all[actor] ??= {}),
    b = (mine[party] ??= { s: 0, notes: [] }),
    before = standingOf(b.s);
  b.s = clamp(b.s + d);
  if (d < 0) b.off = w.year;
  const same = b.notes[0];
  if (same && same[0] === w.year && same[2] === text) same[1] = clamp(same[1] + d);
  else b.notes = [[w.year, d, text] as Note, ...b.notes].slice(0, NOTES);
  const after = standingOf(b.s);
  if (after !== before) headline(w, actor, party, before, after);
  return d;
}
function headline(w: World, actor: string, party: string, before: string, after: string) {
  const who = partyRole(w, party),
    up = STANDINGS.findIndex(([, l]) => l === after) < STANDINGS.findIndex(([, l]) => l === before);
  w.news.unshift({
    id: 'rel-' + w.year + '-' + w.revision + '-' + party + '-' + w.news.length,
    year: w.year,
    title: up ? who + ' warms to ' + partyName(w, actor) : who + ' cools on ' + partyName(w, actor),
    detail: 'Standing now ' + after + '.',
    ...(confId(actor) ? { conference: confId(actor)! } : { school: actor }),
  });
  w.news = w.news.slice(0, 150);
}
export function partyRole(w: World, party: string) {
  const id = confId(party);
  return id ? 'The ' + partyName(w, party) + ' commissioner' : party + '’s athletic director';
}

// ---------------------------------------------------------------------------------------------
// Conduct hooks (called from the actions that do these things)

/** A school moved conferences: its athletic director left one, a commissioner may have poached. */
export function onMove(w: World, school: string, fromId: string, toId: string) {
  const from = w.conferences.find((c) => c.id === fromId);
  if (isHuman(w, school)) {
    change(w, confKey(fromId), 'leave', -12, 'Left the conference', school);
    for (const t of from?.teams ?? [])
      if (t !== school) change(w, t, 'leave', -4, 'Left the conference', school);
  }
  if (COMM.offices(w).includes(toId)) {
    const actor = confKey(toId);
    change(w, confKey(fromId), 'poach', -10, 'Took ' + school + ' from the conference', actor);
  }
}
/** A commissioner removed a member: its athletic director and the receiving conference notice. */
export function onRemoved(w: World, school: string, fromId: string) {
  change(w, school, 'leave', -20, 'Removed from the conference');
  for (const t of w.conferences.find((c) => c.id === fromId)?.teams ?? [])
    if (isRivalry(w, t, school)) change(w, t, 'leave', -4, 'Removed rival ' + school);
}
/** A head coach or coordinator hired away from a CPU school. */
export function onCoachHire(w: World, from: string, coach: string) {
  change(w, from, 'poach', -8, 'Hired away ' + coach);
}
/** A game against a CPU school was added to the schedule; a road game at their place counts more. */
export function onScheduled(w: World, opponent: string, atTheirPlace: boolean) {
  change(
    w,
    opponent,
    'schedule',
    atTheirPlace ? 7 : 4,
    atTheirPlace ? 'Played at our place' : 'Scheduled us',
  );
  const c = conferenceOf(w, opponent);
  if (c) change(w, confKey(c.id), 'schedule', 2, 'Scheduled one of our schools');
}
/**
 * Saved schedule locks changed: new games against CPU schools are goodwill, dropped ones are a
 * broken series. A rival's athletic director won't agree to a new game.
 */
export function onLocks(w: World, before: ScheduleLock[], after: ScheduleLock[]) {
  if (w.commissioner) return;
  const me = w.user,
    key = (l: ScheduleLock) => [l.home, l.away].sort().join('|'),
    had = new Set(before.map(key)),
    has = new Set(after.map(key));
  for (const l of after)
    if (!had.has(key(l)) && [l.home, l.away].includes(me)) {
      const opp = l.home === me ? l.away : l.home;
      if (isCpu(w, opp) && standing(w, me, opp) <= -50)
        throw Error(opp + '’s athletic director won’t schedule you right now.');
    }
  for (const l of after)
    if (!had.has(key(l)) && [l.home, l.away].includes(me)) {
      const opp = l.home === me ? l.away : l.home;
      const host = seriesSwaps(l.venue, w.year + 1, w.settings!.rules.baseYear) ? l.away : l.home;
      onScheduled(w, opp, l.venue !== 'neutral' && host === opp);
    }
  for (const l of before)
    if (!has.has(key(l)) && [l.home, l.away].includes(me))
      onSeriesDropped(w, l.home === me ? l.away : l.home);
}
/** A scheduled game against a CPU school was dropped. */
export function onSeriesDropped(w: World, opponent: string) {
  change(w, opponent, 'series', -6, 'Dropped a scheduled game');
}
export function onRivalryProtected(w: World, other: string, on: boolean) {
  change(
    w,
    other,
    'series',
    on ? 6 : -8,
    on ? 'Protected our rivalry' : 'Stopped protecting our rivalry',
  );
}
export function onRivalryEnded(w: World, other: string) {
  change(w, other, 'series', -8, 'Ended our rivalry');
}
/** A commissioner admitted a school that applied. */
export function onAdmitted(w: World, school: string) {
  change(w, school, 'admit', 5, 'Admitted us to the conference');
}
/**
 * A committee ballot. Lifting your own schools above the computed order sours every other seat
 * on the committee; a fair ballot earns a little with those who care about fairness.
 */
export function onBallot(w: World, lift: number, before: number | undefined) {
  const seats = w.conferences.filter((c) => c.teams.length >= 4);
  if (before === undefined && !lift)
    for (const c of seats) change(w, confKey(c.id), 'ballot', 0.7, 'Filed a fair committee ballot');
  const extra = lift - (before ?? 0);
  if (extra > 0)
    for (const c of seats)
      change(
        w,
        confKey(c.id),
        'ballot',
        -Math.min(6, extra),
        'Ranked its own schools up on a ballot',
      );
}
/** A rule vote that went against a conference's members on something they cared about. */
export function onVote(w: World, actor: string, party: string, against: boolean) {
  change(
    w,
    party,
    'vote',
    against ? -4 : 1,
    against ? 'Voted against our members on the committee' : 'Voted with us on the committee',
    actor,
  );
}

/**
 * Season's end: sour relationships heal without new offenses, and a clean season builds a
 * little with every commissioner and with the athletic directors of your own conference.
 */
export function settleSeason(w: World) {
  for (const actor of actors(w)) {
    const mine = w.relations?.[actor] ?? {},
      clean = !Object.values(mine).some((b) => b.off === w.year);
    for (const [party, b] of Object.entries(mine))
      if (b.off !== w.year && b.s < 0)
        change(w, party, 'season', Math.min(HEAL, -b.s), 'Time healed things', actor);
    if (!clean) continue;
    const id = confId(actor),
      home = id ? w.conferences.find((c) => c.id === id) : conferenceOf(w, actor),
      parties = [
        ...w.conferences.filter((c) => c.teams.length >= 4).map((c) => confKey(c.id)),
        ...(home?.teams ?? []),
      ];
    for (const p of parties) {
      if (p === actor || !isCpu(w, p)) continue;
      const care = careOf(w, p),
        gain = care === (id ? 'fairness' : 'tradition') ? 3 : 2,
        now = standing(w, actor, p);
      if (now >= PASSIVE_CAP) continue;
      change(w, p, 'season', Math.min(gain, PASSIVE_CAP - now), 'A season of fair dealing', actor);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Reading

/** Schools whose athletic directors a CPU party counts as allies. */
export function allySchools(w: World, party: string) {
  if (w.commissioner) return [];
  return humanSchools(w).filter((t) => standing(w, t, party) >= 50);
}
export const anyAllySchool = (w: World) =>
  !w.commissioner &&
  humanSchools(w).some((t) => Object.values(w.relations?.[t] ?? {}).some((b) => b.s >= 50));

export type Card = {
  party: string;
  name: string;
  role: 'Commissioner' | 'Athletic director';
  care: Care;
  s: number;
  standing: string;
  notes: Note[];
};
/** Everyone the person playing has dealings with: every commissioner, and the athletic
 * directors of their conference, their rivals and anyone they have history with. */
export function cards(w: World, actor = actorOf(w)): Card[] {
  const mine = w.relations?.[actor] ?? {},
    id = confId(actor),
    home = id ? w.conferences.find((c) => c.id === id) : conferenceOf(w, actor),
    parties = new Set<string>([
      ...w.conferences.filter((c) => c.teams.length >= 4).map((c) => confKey(c.id)),
      ...(home?.teams ?? []),
      ...Object.keys(mine),
    ]);
  return [...parties]
    .filter((p) => p !== actor && isCpu(w, p))
    .map((p) => {
      const b = mine[p];
      return {
        party: p,
        name: partyName(w, p),
        role: (confId(p) ? 'Commissioner' : 'Athletic director') as Card['role'],
        care: careOf(w, p),
        s: b?.s ?? 0,
        standing: standingOf(b?.s ?? 0),
        notes: b?.notes ?? [],
      };
    })
    .sort(
      (a, b) =>
        Number(!!b.notes.length) - Number(!!a.notes.length) ||
        Math.abs(b.s) - Math.abs(a.s) ||
        DM.byText(a.name, b.name),
    );
}
