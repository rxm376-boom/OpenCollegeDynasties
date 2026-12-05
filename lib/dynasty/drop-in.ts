// Mid-season drop-ins: a universe file can carry a real season in progress (see SeasonSnapshot
// in universe.ts). A dynasty made from it plays the real schedule. The games already played are
// replayed with their real scores, week by week through the normal calendar, so standings,
// money, fan support, polls and everything else follow from them the way they would from
// simulated games; then the real polls are laid on top, and the player takes over from the next
// game. Rosters are always the game's base ones, so box scores are dealt out from the real scores. Every mode makes its world through createWorld, so AD, commissioner,
// football, basketball, offline and online leagues all start the same way, and the same file
// gives every device of a league the same world.
import type { Game, World } from './engine';
import * as E from './engine';
import * as UNI from './universe';
import type { SeasonSnapshot, SnapshotGame, SnapshotSport } from './universe';
import * as ST from './statistics';
import * as PS from './postseason';
import * as CAL from './calendar';
import * as FCS from './fcs';
import competition from './competition';
import { scheduleConfig } from './schedule-rules';
import type { HPoll, HSportState } from './hoops/types';
import { seasonWeek, WEEK } from './hoops/schedule';
import { realHoops } from './replay';
import * as RK from './hoops/rankings';
import { calibOf } from './hoops/season';
import * as DM from './det-math';
import { HOOPS_SPORTS } from './hoops/types';

/** The season a dynasty created in `year` starts from, when the file has one for that year. */
export const snapshotFor = (file: UNI.UniverseFile | undefined, year: number) =>
  file?.year === year ? file.season : undefined;

/** Whether any real result is in: a file can carry only the real schedule, from preseason. */
export const underway = (snap: SeasonSnapshot) =>
  CAL.SPORTS.some((k) => snap[k]?.games.some((g) => g.hs !== undefined));
/** The day after the last results: the first day the player runs. */
export function startDate(snap: SeasonSnapshot) {
  return new Date(Date.parse(snap.through + 'T12:00:00Z') + 864e5);
}
/** Absolute calendar week and day (0 Monday) of the first day the player runs. */
export function startAt(snap: SeasonSnapshot) {
  const d = startDate(snap);
  return { at: CAL.weekOf(d), day: (d.getUTCDay() + 6) % 7 };
}
/** The football week the player starts on: the first one not yet finished. */
export const startWeek = (snap: SeasonSnapshot) =>
  CAL.fromAbs(startAt(snap).at).week - CAL.footballWeek(0);

/** One line on what a file's season in progress holds, for the universe screens. */
export function dropInSummary(file: UNI.UniverseFile | undefined) {
  const snap = file?.season;
  if (!snap) return undefined;
  const span = `${file.year}–${String(file.year + 1).slice(2)}`;
  const sports = CAL.SPORTS.filter((k) => snap[k]).map((k) => CAL.SPORT_LABEL[k].toLowerCase());
  if (!underway(snap))
    return `Plays the real ${span} schedule (${sports.join(', ')}) in its first season.`;
  return (
    `Starts mid-season: the real ${span} season through ` +
    CAL.shortDate(new Date(Date.parse(snap.through + 'T12:00:00Z'))) +
    ` (${sports.join(', ')}), with its real results, polls and stats. Its first season plays ` +
    'the real schedule.'
  );
}

const realFootball = new WeakMap<World, Map<string, SnapshotGame>>();

// ---- Football --------------------------------------------------------------------------------

/** The season's real schedule in place of a generated one: every game between two schools in
 * this world, in its real week. */
export function footballSeason(w: World, snap: SnapshotSport): World['season'] {
  const confOf = new Map(w.conferences.flatMap((c) => c.teams.map((t) => [t, c.id]))),
    seen = new Set<string>(),
    games: Game[] = [],
    real = new Map<string, SnapshotGame>(),
    count = new Map<string, number>();
  for (const g of snap.games) {
    const home = UNI.active(g.h),
      away = UNI.active(g.a);
    if (!confOf.has(home) || !confOf.has(away)) continue;
    let id = competition.pair(home, away);
    if (seen.has(id)) id += ':' + g.week;
    seen.add(id);
    games.push({
      id,
      home,
      away,
      week: g.week!,
      kind: confOf.get(home) === confOf.get(away) ? 'conference' : 'nonconference',
      locked: false,
      protected: false,
      groupGame: '',
      protectedWeek: 0,
      ...(g.n ? { neutral: true } : {}),
      ...(g.date ? { day: (new Date(g.date + 'T12:00:00Z').getUTCDay() + 6) % 7 } : {}),
      winner: null,
    } as Game);
    for (const t of [home, away]) count.set(t, (count.get(t) || 0) + 1);
    if (g.hs !== undefined) real.set(id, g);
  }
  fillFootball(w, snap.weeks!, games, count, confOf);
  games.sort((a, b) => a.week - b.week || DM.byText(a.home, b.home));
  realFootball.set(w, real);
  const confs = JSON.parse(JSON.stringify(w.conferences.filter((c) => c.teams.length))),
    cfg = scheduleConfig(w, w.settings!.rules);
  return {
    config: {
      ...cfg,
      year: w.year,
      weeks: snap.weeks!,
      games: Math.max(1, ...count.values()),
      locks: [],
      conferenceRules: {},
    },
    conferences: confs,
    signature: competition.signature(confs),
    games,
    notes: [],
  } as unknown as World['season'];
}

/**
 * A school the real schedule doesn't list (one the player founded) still plays a season: each
 * week it meets a school of its own division that is off that week, from its own conference
 * first, until it has a full schedule.
 */
function fillFootball(
  w: World,
  weeks: number,
  games: Game[],
  count: Map<string, number>,
  confOf: Map<string, string>,
) {
  const missing = [...confOf.keys()].filter((t) => !count.has(t)).sort(DM.byText);
  if (!missing.length) return;
  const busy = new Set(games.map((g) => g.week + '|' + g.home)),
    met = new Set<string>();
  for (const g of games) busy.add(g.week + '|' + g.away);
  const division = (t: string) => E.footballDivision(t);
  for (const t of missing) {
    let n = 0;
    for (let week = 1; week <= weeks && n < 11; week++) {
      if (busy.has(week + '|' + t)) continue;
      const opp = [...confOf.keys()]
        .filter(
          (o) =>
            o !== t &&
            !busy.has(week + '|' + o) &&
            !met.has(t + '|' + o) &&
            division(o) === division(t),
        )
        .sort(
          (a, b) =>
            +(confOf.get(b) === confOf.get(t)) - +(confOf.get(a) === confOf.get(t)) ||
            DM.byText(a, b),
        )[0];
      if (!opp) continue;
      const home = n % 2 ? opp : t,
        away = home === t ? opp : t;
      games.push({
        id: competition.pair(home, away),
        home,
        away,
        week,
        kind: confOf.get(t) === confOf.get(opp) ? 'conference' : 'nonconference',
        locked: false,
        protected: false,
        groupGame: '',
        protectedWeek: 0,
        winner: null,
      } as Game);
      busy.add(week + '|' + t);
      busy.add(week + '|' + opp);
      met.add(t + '|' + opp).add(opp + '|' + t);
      count.set(t, (count.get(t) || 0) + 1);
      n++;
    }
  }
}

/** Plays a scheduled game with its real result, when it has one: the real score, with a box score
 * the game deals out from it. Returns false for games still to play. */
export function playRealFootball(w: World, g: Game) {
  const real = realFootball.get(w)?.get(g.id);
  if (!real) return false;
  const flip = UNI.active(real.h) !== g.home;
  g.homeScore = flip ? real.as : real.hs;
  g.awayScore = flip ? real.hs : real.as;
  g.winner = g.homeScore! > g.awayScore! ? g.home : g.away;
  ST.trackGame(w, g);
  const ids = new Set(ST.initializeStatistics(w).boxes[g.id]?.lines.map((l) => l[0]));
  for (const school of [g.home, g.away])
    for (const p of E.roster(w, school)) if (ids.has(p.id)) p.games = (p.games || 0) + 1;
  return true;
}

// ---- Basketball ------------------------------------------------------------------------------

/**
 * A basketball season's real schedule in place of the generated one. Games before the season
 * opens or after the conference season move to its first or last week. Real schedules are often
 * published a few weeks at a time, so the generated games stay where the real schedule has
 * nothing yet: a generated game is kept in a week when neither school has a real game that week,
 * and a conference's generated games go once the real schedule lists most of every member's.
 */
export function hoopsSeason(s: HSportState, snap: SnapshotSport) {
  const confOf = new Map(s.conferences.flatMap((c) => c.teams.map((t) => [t, c.id]))),
    found: { g: HSportState['games'][number]; real?: SnapshotGame }[] = [],
    confGames = new Map<string, number>();
  for (const real of snap.games) {
    const h = UNI.active(real.h),
      a = UNI.active(real.a);
    if (!s.programs[h] || !s.programs[a]) continue;
    const d = new Date(Date.parse(real.date + 'T12:00:00Z')),
      at = CAL.fromAbs(CAL.weekOf(d));
    if (at.year !== s.year) continue;
    const wk = Math.max(WEEK.open, Math.min(WEEK.confEnd, at.week)),
      conf = confOf.get(h) === confOf.get(a);
    found.push({
      g: {
        wk,
        d: (d.getUTCDay() + 6) % 7,
        h,
        a,
        ...(real.n ? { n: true } : {}),
        k: conf ? 'c' : 'n',
      },
      ...(real.hs !== undefined ? { real } : {}),
    });
    if (conf) for (const t of [h, a]) confGames.set(t, (confGames.get(t) || 0) + 1);
  }
  // A conference plays its real league schedule when the file holds most of every member's.
  // Otherwise its members aren't the real conference's (basketball follows football, so a school
  // can be in a conference real life doesn't have it in): the game's own conference schedule is
  // played instead, and the members' real games once conference play opens belong to schedules
  // they no longer play.
  const listed = new Set(
      s.conferences
        .filter((c) => c.teams.every((t) => (confGames.get(t) || 0) >= 0.8 * c.games))
        .map((c) => c.id),
    ),
    stale = (g: HSportState['games'][number]) =>
      [g.h, g.a].some(
        (t) => !listed.has(confOf.get(t)!) && (g.k === 'c' || g.wk >= WEEK.confStart),
      ),
    list = found.filter((x) => !stale(x.g)),
    busy = new Set(list.flatMap((x) => [x.g.wk + '|' + x.g.h, x.g.wk + '|' + x.g.a]));
  for (const g of s.games)
    if (
      (g.k === 'c' || g.k === 'n' || g.k === 'e') &&
      !(g.k === 'c' && listed.has(confOf.get(g.h)!)) &&
      !busy.has(g.wk + '|' + g.h) &&
      !busy.has(g.wk + '|' + g.a)
    )
      list.push({ g });
  list.sort((x, y) => x.g.wk - y.g.wk || x.g.d - y.g.d || DM.byText(x.g.h, y.g.h));
  s.games = list.map((x) => x.g);
  s.real = s.year;
  const real = new Map<number, SnapshotGame>();
  list.forEach((x, i) => x.real && real.set(i, x.real));
  realHoops.set(s, real);
}

// ---- Starting the dynasty -------------------------------------------------------------------

const MAX_STEPS = 600;
/**
 * Brings a new world up to the day after the file's last results: replays the played games
 * with their real results through the normal weekly steps, then lays the real polls on top. Decisions that come due on the way are made the way CPU schools make them.
 */
export function catchUp(w: World, snap: SeasonSnapshot) {
  const { at, day } = startAt(snap);
  E.progressText('Replaying the season so far');
  if (w.calendar) {
    for (let i = 0; i < MAX_STEPS && CAL.today(w) < at; i++) CAL.advanceCalendar(w, at);
    if (CAL.today(w) >= at) CAL.advanceCalendar(w, at, day);
  } else {
    const week = startWeek(snap);
    for (let i = 0; i < MAX_STEPS && w.week < week && ['regular', 'early'].includes(w.phase); i++)
      E.advance(w, w.phase === 'early' ? undefined : w.week + 1);
  }
  realFootball.delete(w);
  for (const sport of HOOPS_SPORTS) {
    const s = w.hoops?.[sport];
    if (s) realHoops.delete(s);
  }
  if (snap.football && w.season) footballPolls(w, snap.football);
  for (const sport of HOOPS_SPORTS) {
    const s = w.hoops?.[sport];
    if (s && snap[sport]) hoopsPolls(s, snap, snap[sport]!);
  }
  if (underway(snap))
    E.news(
      w,
      'The season is underway',
      'Every game through ' +
        CAL.shortDate(new Date(Date.parse(snap.through + 'T12:00:00Z'))) +
        ' was played as it was in real life. The rest of the season is yours.',
    );
}

/** A real poll as the game keeps one. */
function asPoll(p: UNI.SnapshotPoll, label: string, week: number): PS.Poll {
  const teams = p.teams.map(UNI.active);
  return {
    label,
    week,
    teams,
    points: p.points ?? teams.map((_, i) => (25 - i) * 62),
    first: p.first ?? teams.map((_, i) => (i ? 0 : 62)),
  };
}
const pollLabel = (w: World, week: number) =>
  week <= 0 ? 'Preseason' : week > E.seasonWeeks(w) ? 'Championship week' : 'Week ' + week;
function put(list: PS.Poll[], poll: PS.Poll) {
  const out = list.filter((p) => p.week !== poll.week);
  out.push(poll);
  return out.sort((a, b) => a.week - b.week);
}
function footballPolls(w: World, snap: SnapshotSport) {
  const rk = PS.initializeRankings(w),
    last = w.week - 1,
    known = (p: UNI.SnapshotPoll) => (p.week ?? 0) <= last;
  const fbs = (snap.polls ?? []).filter(known),
    fcs = (snap.fcsPolls ?? []).filter(known),
    committee = (snap.committee ?? []).filter(known);
  for (const p of fbs) rk.polls = put(rk.polls, asPoll(p, pollLabel(w, p.week!), p.week!));
  for (const p of committee)
    rk.committee = put(rk.committee, asPoll(p, pollLabel(w, p.week!), p.week!));
  const season = FCS.fcsSeason(w);
  if (season)
    for (const p of fcs)
      season.polls = put(season.polls, asPoll(p, pollLabel(w, p.week!), p.week!));
  // Later polls start from the real one: each ranked team's place carries over and fades as
  // its own results come in.
  if (fbs.length) PS.anchorPoll(w, fbs[fbs.length - 1].teams.map(UNI.active), 'FBS');
  if (season && fcs.length) PS.anchorPoll(w, fcs[fcs.length - 1].teams.map(UNI.active), 'FCS');
}
function hoopsPolls(s: HSportState, file: SeasonSnapshot, snap: SnapshotSport) {
  // A poll released in a week ranks the games played through the week before; the preseason
  // poll comes out before the season opens.
  const start = startAt(file).at,
    polls = (snap.polls ?? [])
      .map((p) => {
        const at = CAL.weekOf(new Date(Date.parse(p.date + 'T12:00:00Z')));
        return { p, at, wk: CAL.fromAbs(at).week - 1 };
      })
      .filter((x) => x.at <= start && CAL.fromAbs(x.at).year === s.year);
  if (!polls.length) return;
  for (const { p, wk } of polls) {
    const pre = wk < WEEK.open,
      poll: HPoll = {
        wk: pre ? (s.polls[0]?.wk ?? wk) : wk,
        label: pre ? 'Preseason' : `Week ${seasonWeek(wk)}`,
        teams: p.teams.map((t, i) => ({
          t: UNI.active(t),
          pts: p.points?.[i] ?? (25 - i) * 62,
          first: p.first?.[i] ?? (i ? 0 : 62),
        })),
      };
    const i = pre ? 0 : s.polls.findIndex((x) => x.wk === wk && x.label === poll.label);
    if (pre && s.polls.length && s.polls[0].label === 'Preseason') s.polls[0] = poll;
    else if (i >= 0 && !pre) s.polls[i] = poll;
    else {
      s.polls.push(poll);
      s.polls.sort((a, b) => a.wk - b.wk);
    }
  }
  const latest = polls[polls.length - 1].p.teams.map(UNI.active),
    calib = calibOf(s),
    net = RK.netRatings(s, calib.hca, (t) => s.prior?.[t] ?? 0);
  RK.anchorPoll(s, latest, (t) => net.get(t) || 0, calib.hca);
}
