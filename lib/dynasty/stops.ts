// Where the calendar stops for the people playing. A stop is a reason to act: a signing or
// portal deadline, a committee ballot that is owed, a commissioner's urgent agenda item, the
// close of the offseason review, or the stop date a league's host set. Online leagues also stop
// for football's weekly games and basketball's postseason weeks with people's teams in them;
// dates with nothing for anyone pass inside one turn.
import type { World } from './engine';
import * as E from './engine';
import type { Bracket, HSportState } from './hoops/types';
import * as SE from './hoops/season';
import * as CAL from './calendar';
import * as COMM from './commissioner';
import * as HOA from './hoops/actions';
import { hoopsHumans, hoopsSports } from './hoops';

const footballOn = (w: World) => CAL.hasSport(w, 'football');

/** The conferences people run: a league's offices, or the solo commissioner's. */
const offices = (w: World) =>
  w.league?.commissioners ?? (w.commissioner ? [w.commissioner.conference] : []);

const urgentIds = (w: World, id: string) =>
  COMM.asConference(w, id, () =>
    COMM.agenda(w)
      .filter((i) => i.urgent)
      .map((i) => i.id),
  );
/**
 * Whether a commissioner's office has something new it must decide: an urgent item it hasn't
 * had a stop for yet. An item still open from the last stop (a bridge TV year, an unhappy
 * member) stays on the agenda without stopping the calendar again.
 */
export function officeNeeded(w: World, id: string) {
  const seen = new Set(w.conferences.find((c) => c.id === id)?.office?.seen ?? []);
  return urgentIds(w, id).some((x) => !seen.has(x));
}
/** Records that each office has had its stop for the urgent items open now. */
export function markSeen(w: World) {
  for (const id of offices(w)) {
    const o = w.conferences.find((c) => c.id === id)?.office;
    if (!o) continue;
    const ids = urgentIds(w, id);
    if (ids.length) o.seen = ids;
    else delete o.seen;
  }
}
/** The last week of the offseason review, when the membership window closes. */
export const reviewCloses = (w: World) =>
  footballOn(w) && w.phase === 'review' && CAL.footballDue(w) <= CAL.today(w);

/**
 * Each sport's season opener as [absolute week, sport] while it is still ahead: a solo dynasty
 * stops there before the first games, so the player sees the new schedule and new members first.
 * An online league's turns already stop for game weeks, and its members' turns are their own.
 */
function openers(w: World): [number, CAL.Sport][] {
  const out: [number, CAL.Sport][] = [];
  if (w.league) return out;
  if (footballOn(w) && w.phase === 'regular' && w.week === 1)
    out.push([CAL.footballDue(w), 'football']);
  for (const sport of hoopsSports(w)) {
    const s = w.hoops?.[sport];
    if (!s) continue;
    const list = SE.events(sport),
      first = list.findIndex((e) => e.key === 'games');
    if (s.step <= first) out.push([CAL.abs(s.year, list[first].wk), sport]);
  }
  return out;
}
/** What needs a person today, in plain words (empty when nothing does). */
export function reasons(w: World): string[] {
  const out: string[] = [],
    now = CAL.today(w);
  if (w.league?.stopAt === now) out.push('The league’s stop date');
  for (const [at, sport] of openers(w))
    if (at === now) out.push(CAL.SPORT_LABEL[sport] + ' season opens');
  if (w.commissioner) {
    for (const id of offices(w))
      if (officeNeeded(w, id))
        out.push(
          (w.conferences.find((c) => c.id === id)?.name ?? 'A conference') + ' has a decision',
        );
    if (reviewCloses(w)) out.push('The membership window closes');
    return out;
  }
  for (const sport of CAL.deadlinesToday(w)) out.push(CAL.SPORT_LABEL[sport] + ' deadline');
  for (const sport of hoopsSports(w)) {
    const s = w.hoops?.[sport];
    if (s && HOA.ballotsOwed(w, s).length)
      out.push(CAL.SPORT_LABEL[sport] + ' Selection Day ballot');
  }
  return out;
}
/** Whether the calendar should stop here for a decision. */
export const decisionDue = (w: World) => reasons(w).length > 0;

/**
 * The postseason weeks on the calendar from `from` on: conference title games, bowl season and
 * the national championship in football; conference tournaments, Selection Day and each National
 * Tournament weekend in basketball. A solo dynasty stops at each one, athletic director and
 * commissioner alike, so To Next Stop never plays a postseason past the player. An online
 * league's turns stop for postseason weeks with people's teams in them (leagueStops).
 */
function postseasonWeeks(w: World, from: number): { at: number; title: string }[] {
  if (w.league || !w.calendar) return [];
  const { year } = CAL.fromAbs(from),
    seen = new Set<string>();
  return (
    [...CAL.entries(w, year), ...CAL.entries(w, year + 1)]
      // the season's own postseason steps, not the games on them
      .filter(
        (e) =>
          e.kind === 'postseason' && e.at >= from && e.sport !== 'school' && !e.game && !e.detail,
      )
      .map((e) => ({
        at: e.at,
        title: CAL.SPORT_LABEL[e.sport as CAL.Sport] + ' ' + e.title.toLowerCase(),
      }))
      .filter((e) => !seen.has(e.at + e.title) && !!seen.add(e.at + e.title))
  );
}
/** The postseason events this week that a solo dynasty stops for (empty when none). */
export function postseasonToday(w: World): string[] {
  if (!w.calendar) return [];
  const now = CAL.today(w);
  return postseasonWeeks(w, now)
    .filter((e) => e.at === now)
    .map((e) => e.title);
}

/** Whether a bracket still has a team in it: in the field and not yet beaten. */
const alive = (b: Bracket | undefined, t: string) =>
  !!b &&
  !b.champion &&
  t in b.seeds &&
  !b.games.some((g) => g.w && (g.a === t || g.b === t) && g.w !== t);
/** The basketball conference a commissioner's office runs in one sport, if any. */
function officeLeague(w: World, s: HSportState, id: string) {
  const short =
    w.league?.hoopsOffices?.[id] ??
    (id === w.commissioner?.conference ? w.commissioner.hoops : undefined);
  if (short) return s.conferences.find((c) => c.short === short);
  const fb = w.conferences.find((c) => c.id === id);
  return (
    fb &&
    s.conferences.find(
      (c) => c.football === id || c.short === fb.name || c.name === fb.name || c.id === fb.id,
    )
  );
}
/** The basketball schools people have in one sport: athletic directors' own teams, or the
 * members of a commissioner's conference (`office`, or every office people run). */
function peopleTeams(w: World, s: HSportState, office?: string) {
  if (!w.commissioner) return hoopsHumans(w);
  return (office ? [office] : offices(w)).flatMap((id) => officeLeague(w, s, id)?.teams ?? []);
}
/**
 * Whether a basketball postseason step falls today with a team people run in it: conference
 * tournament week (every school plays one) and Selection Day, then each National Tournament week
 * while one of their teams is still alive. A commissioner's teams are their
 * conference's members; `office` narrows that to one conference.
 */
export function hoopsPostseason(w: World, now = CAL.today(w), office?: string) {
  return hoopsSports(w).some((sport) => {
    const s = w.hoops?.[sport],
      ev = s && SE.currentEvent(s);
    if (!s || !ev || CAL.abs(s.year, ev.wk) !== now) return false;
    const teams = peopleTeams(w, s, office);
    if (!teams.length) return false;
    if (ev.key === 'conftourney' || ev.key === 'selection') return true;
    if (ev.key !== 'ncaa') return false;
    return teams.some((t) => alive(s.post.ncaa, t));
  });
}

/**
 * Whether an online league's turn ends on this date: a decision, or (athletic directors) a week
 * football plays, a basketball postseason week with one of their teams in it, or any week
 * basketball plays when football is off.
 */
export function leagueStops(w: World) {
  if (!w.calendar || decisionDue(w)) return true;
  const now = CAL.today(w);
  if (hoopsPostseason(w, now)) return true;
  if (w.commissioner) return false;
  if (footballOn(w)) return CAL.footballDue(w) <= now;
  return hoopsSports(w).some((sport) => {
    const s = w.hoops?.[sport];
    return !!s && s.games.some((g) => CAL.abs(s.year, g.wk) === now);
  });
}

/**
 * The next scheduled stop after today, for showing where an advance is headed: the next
 * deadline, or the host's stop date, and in an online league (`league`) also football's next
 * step and the next basketball postseason week a member's team plays. A commissioner's urgent
 * items can't be scheduled, so their advance may stop sooner. With `league` false it is the next
 * decision: where a member who submits through stops deciding for themselves again.
 */
export function nextStop(w: World, league = !!w.league): { at: number; title: string } | null {
  if (!w.calendar) return null;
  const now = CAL.today(w),
    { year } = CAL.fromAbs(now),
    list: { at: number; title: string }[] = w.commissioner
      ? []
      : [...CAL.entries(w, year), ...CAL.entries(w, year + 1)].filter(
          (e) => e.at > now && e.kind === 'deadline',
        ),
    stop = w.league?.stopAt;
  if (stop !== undefined && stop > now) list.push({ at: stop, title: 'League stop date' });
  for (const [at, sport] of openers(w))
    if (at > now) list.push({ at, title: CAL.SPORT_LABEL[sport] + ' season opens' });
  for (const e of postseasonWeeks(w, now + 1)) list.push(e);
  if (w.commissioner && footballOn(w) && w.phase === 'review')
    list.push({ at: Math.max(now + 1, CAL.footballDue(w)), title: 'Membership window closes' });
  if (league) {
    if (!w.commissioner && footballOn(w)) {
      const next = footballNext(w, now);
      if (next) list.push(next);
    }
    for (const sport of hoopsSports(w)) {
      const s = w.hoops?.[sport],
        ev = s && SE.currentEvent(s),
        teams = s ? peopleTeams(w, s) : [];
      if (!s || !ev || !teams.length) continue;
      const at = CAL.abs(s.year, ev.wk);
      if (
        at > now &&
        (ev.key === 'conftourney' ||
          (ev.key === 'ncaa' && teams.some((t) => alive(s.post.ncaa, t))))
      )
        list.push({ at, title: CAL.SPORT_LABEL[sport] + ' ' + ev.title.toLowerCase() });
    }
  }
  if (!list.length) return null;
  const at = Math.min(...list.map((e) => e.at)),
    { year: y, week } = CAL.fromAbs(at),
    titles = [...new Set(list.filter((e) => e.at === at).map((e) => e.title))];
  return { at, title: CAL.weekLabel(y, week) + ' · ' + titles.join(', ') };
}
/** Football's next step after today. When today's step is still to play, that is the week after
 * it in the regular season; other stages have no fixed next date until today's step is played. */
function footballNext(w: World, now: number): { at: number; title: string } | null {
  const due = CAL.footballDue(w);
  if (due > now) return { at: due, title: footballStep(w) };
  if (w.phase !== 'regular' && w.phase !== 'early') return null;
  const weeks = E.seasonWeeks(w);
  if (w.week >= weeks) return { at: due + 1, title: 'Football championship week' };
  return { at: due + 1, title: 'Football week ' + (w.week + 1) };
}
/** Football's step in a few words: its week's games, a playoff round, or the offseason stage. */
function footballStep(w: World) {
  if (w.phase === 'regular' || w.phase === 'early') return 'Football week ' + w.week;
  if (w.phase === 'championship') return 'Football championship week';
  if (w.phase === 'playoff') return 'Football playoff and bowls';
  return 'Football ' + (E.phaseLabel[w.phase] ?? w.phase).toLowerCase();
}

/** Today for each sport the dynasty plays: what it holds, and how many deadlines are due. */
export function todayBySport(
  w: World,
): { sport: CAL.Sport; text: string; due: boolean; count: number }[] {
  if (!w.calendar) return [];
  const now = CAL.today(w),
    { year } = CAL.fromAbs(now),
    today = CAL.entries(w, year).filter((e) => e.at === now),
    due = new Set(CAL.deadlinesToday(w));
  return CAL.sportsOf(w).map((sport) => {
    const deadlines = [
      ...new Set(
        today.filter((e) => e.sport === sport && e.kind === 'deadline').map((e) => e.title),
      ),
    ];
    if (due.has(sport) || deadlines.length)
      return {
        sport,
        text: deadlines.join(', ') || 'Deadline',
        due: true,
        count: deadlines.length || 1,
      };
    // football plays or moves on this week: a game day, a playoff round, an offseason stage
    if (sport === 'football' && footballOn(w) && CAL.footballDue(w) <= now)
      return {
        sport,
        text: footballStep(w)
          .replace(/^Football /, '')
          .replace(/^./, (c) => c.toUpperCase()),
        due: false,
        count: 0,
      };
    const s = sport === 'football' ? undefined : w.hoops?.[sport];
    if (s && HOA.ballotsOwed(w, s).length)
      return { sport, text: 'Selection Day ballot', due: true, count: 1 };
    const plays = today.some(
      (e) => e.sport === sport && (e.kind === 'game' || e.kind === 'postseason'),
    );
    return { sport, text: plays ? 'Games this week' : 'Nothing due', due: false, count: 0 };
  });
}
