// Football game days. Most games are on Saturday, but a real season spreads its slate: an opening
// Thursday and Friday, a Sunday and a Labor Day Monday game on the first weekends, a Thursday
// and a few Friday nights every week, Tuesday and Wednesday nights between non-power conference
// rivals once November comes, and rivalry games the day after Thanksgiving. Days count from
// Monday (0) of the game's calendar week; a game without one is on Saturday.
import { FOOTBALL_START, yearStart } from './schedule-rules';

export const SATURDAY = 5;
export const dayOf = (g: { day?: number }) => g.day ?? SATURDAY;
export const DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const DAY = 864e5;
function shuffle<T>(a: T[], r: () => number) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
type Fixture = {
  home: string;
  away: string;
  week: number;
  kind: string;
  day?: number;
  winner: string | null;
};
type Facts = {
  year: number;
  /** Conference id of every school, and whether that conference is a power conference. */
  conferenceOf: (t: string) => { id: string; power: boolean; fcs: boolean } | undefined;
  rivalry: (a: string, b: string) => boolean;
  random: () => number;
  /** Keep the days games already have (real dates), setting only the rest. */
  keep?: boolean;
};
/** Monday of season week k. */
const monday = (year: number, week: number) =>
  new Date(+yearStart(year) + (FOOTBALL_START + week) * 7 * DAY);
/** Season week holding a date (its Monday-to-Sunday calendar week). */
const weekHolding = (year: number, d: Date) =>
  Math.floor(Math.round((+d - +yearStart(year)) / DAY) / 7) - FOOTBALL_START;
function nthWeekday(year: number, month: number, weekday: number, n: number) {
  const first = new Date(Date.UTC(year, month, 1, 12)),
    offset = (weekday - first.getUTCDay() + 7) % 7;
  return new Date(+first + (offset + (n - 1) * 7) * DAY);
}
/** The season's special dates: Labor Day (first Monday of September) and Thanksgiving. */
export function holidays(year: number) {
  const labor = nthWeekday(year, 8, 1, 1),
    thanks = nthWeekday(year, 10, 4, 4);
  return { laborWeek: weekHolding(year, labor), thanksgivingWeek: weekHolding(year, thanks) };
}
/** Whether season week k's Saturday falls in November. */
const november = (year: number, week: number) =>
  new Date(+monday(year, week) + SATURDAY * DAY).getUTCMonth() === 10;

/**
 * Sets each regular-season game's day. A school always has at least five days between games
 * (Saturday to Thursday), so a weeknight game only follows a week off or another weeknight game.
 */
export function assignDays(games: Fixture[], weeks: number, f: Facts) {
  // played games keep their day; the rest are set again
  for (const g of games) if (!g.winner && !f.keep) delete g.day;
  const { laborWeek, thanksgivingWeek } = holidays(f.year),
    played = new Map<string, number[]>(),
    at = (g: Fixture) => g.week * 7 + dayOf(g),
    byWeek = new Map<number, Fixture[]>(),
    // a kept Saturday has no day field, so remember which games came with theirs
    fixed = new Set(
      f.keep ? games.filter((g) => g.day !== undefined || g.winner) : games.filter((g) => g.winner),
    );
  for (const g of games) byWeek.set(g.week, [...(byWeek.get(g.week) || []), g]);
  const rested = (g: Fixture, day: number) =>
    [g.home, g.away].every((t) =>
      (played.get(t) || []).every((x) => Math.abs(x - (g.week * 7 + day)) >= 5),
    );
  const nonPower = (g: Fixture) =>
    [g.home, g.away].every((t) => {
      const c = f.conferenceOf(t);
      return !!c && !c.power && !c.fcs;
    });
  const fbs = (g: Fixture) => [g.home, g.away].every((t) => !f.conferenceOf(t)?.fcs);
  const sameConference = (g: Fixture) =>
    !!f.conferenceOf(g.home) && f.conferenceOf(g.home)?.id === f.conferenceOf(g.away)?.id;
  for (let week = 1; week <= weeks; week++) {
    const list = shuffle([...(byWeek.get(week) || [])], f.random),
      move = (pick: (g: Fixture) => boolean, day: number, count: number) => {
        let n = 0;
        for (const g of list)
          if (
            n < count &&
            !g.winner &&
            g.day === undefined &&
            !fixed.has(g) &&
            pick(g) &&
            rested(g, day)
          ) {
            g.day = day;
            n++;
          }
      };
    // the opening weekend: Thursday and Friday kickoffs and a Sunday game
    if (week === 1) {
      move(fbs, 3, 3);
      move(fbs, 4, 2);
      move(fbs, 6, 1);
    }
    // Labor Day Monday: a nonconference game between two schools coming off a week without one
    if (week === laborWeek) move((g) => fbs(g) && !sameConference(g), 0, 1);
    if (week === thanksgivingWeek) {
      // Thanksgiving night, then rivalry games the day after
      move((g) => fbs(g) && f.rivalry(g.home, g.away), 4, 6);
      move(fbs, 3, 1);
      move((g) => fbs(g) && sameConference(g), 4, 3);
    } else if (week > 1) {
      move(fbs, 3, f.random() < 0.4 ? 2 : 1);
      move((g) => nonPower(g) || (fbs(g) && f.random() < 0.15), 4, 1 + Math.floor(f.random() * 3));
    }
    // November weeknights between non-power conference rivals
    if (november(f.year, week) && week !== thanksgivingWeek) {
      move((g) => nonPower(g) && sameConference(g), 1, 2);
      move((g) => nonPower(g) && sameConference(g), 2, 2);
    }
    for (const g of list)
      for (const t of [g.home, g.away]) played.set(t, [...(played.get(t) || []), at(g)]);
  }
}
