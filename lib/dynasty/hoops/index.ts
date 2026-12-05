// Basketball inside a dynasty: creation, the calendar steppers for each sport, calendar entries,
// and who runs which program. Football never imports this module's internals; the engine calls
// `initHoops` on creation and `hoopsAct` for basketball actions.
import {
  schedulePayments,
  settleScheduleGuarantee,
  settleSeasonGuarantees,
} from '../scheduling-money';
import { outbid } from '../outbid';
import type { World } from '../engine';
import * as CAL from '../calendar';
import type { HSport, HSportState, Hoops } from './types';
import type { SeasonSnapshot } from '../universe';
import * as DROP from '../drop-in';
import * as SE from './season';
import * as CMTE from '../committee';
import * as CV from '../conference-votes';
import * as COM from './committee';
import * as RC from './recruiting';
import * as RK from './rankings';
import * as TREE from './tree';
import * as PRO from './program';
import { schoolFact } from './data';
import { followFootball } from './follow';
import * as PED from '../pedigree';
import * as ERA from '../era';
import * as HER from '../heritage';
import { isRivalry } from '../matchups';
import * as VB from '../venue-build';

export const hoopsSports = (w: Pick<World, 'sports'>): HSport[] =>
  CAL.sportsOf(w).filter((s): s is HSport => s === 'mbb');
export const sportState = (w: World, sport: HSport): HSportState | undefined => w.hoops?.[sport];
/** The school the player runs in basketball (falls back to the football school). */
export const hoopsUser = (w: World) => w.hoops?.user ?? w.user;

/** Basketball programs players control: the dynasty's school, or every member's in a league.
 * Commissioners shape conferences and run no program. */
export function hoopsHumans(w: World): string[] {
  if (w.commissioner) return [];
  if (w.league) return [...new Set([...w.league.humans, ...(w.league.hoopsHumans || [])])];
  return [hoopsUser(w)];
}
/** Schools whose basketball money runs through a football budget: any school playing football
 * in this world (FBS or FCS). Everyone else keeps basketball's own department cash. */
export const onFootballBudget = (w: World, t: string) =>
  CAL.hasSport(w, 'football') && w.schools.some((s) => s.name === t);

export const isHoopsHuman = (w: World, t: string) => hoopsHumans(w).includes(t);

export function context(w: World, sport: HSport): SE.Ctx {
  const h = w.hoops!,
    humans = new Set(hoopsHumans(w));
  linkTrees(w);
  return {
    s: h[sport]!,
    h,
    seed: w.seed,
    human: (t) => humans.has(t),
    delegate: !!w.settings?.delegate,
    settings: w.settings,
    invitations: w.scheduleInvites,
    postedGuarantees: (school, year) => schedulePayments(w, school, year, sport),
    settleBooking: (year, g) =>
      settleScheduleGuarantee(
        w,
        sport,
        year,
        g.h,
        g.a,
        !!g.n,
        g.hs !== undefined && g.as !== undefined,
        g.scheduleInviteId,
      ),
    budget: (t) => onFootballBudget(w, t),
    facility: (t) =>
      (onFootballBudget(w, t)
        ? w.schools.find((s) => s.name === t)?.strength
        : h.schools.find((x) => x.name === t)?.strength) ?? 0,
    rivals: () => rivalsAmong(w)(new Set(Object.keys(h[sport]!.programs))),
    rival: (a, b) => isRivalry(w, a, b),
  };
}
/** The world's rivalries among a sport's schools: a school's rivals are the same in every sport. */
export const rivalsAmong = (w: World) => (schools: Set<string>) => HER.allRivalries(w, schools);
/** Players' schools on a football budget: their football tree counts for basketball. */
export function linkTrees(w: World) {
  if (!w.hoops || !CAL.hasSport(w, 'football')) return;
  for (const t of hoopsHumans(w)) {
    if (!onFootballBudget(w, t)) continue;
    const fb = w.schools.find((s) => s.name === t);
    TREE.linkFootball(PRO.schoolState(w.hoops, t, true), fb?.tree?.nodes ?? []);
  }
}
/** Gives every human basketball school its program state (new league members, added sports). */
export function ensurePrograms(w: World) {
  if (w.hoops) for (const t of hoopsHumans(w)) PRO.schoolState(w.hoops, t, onFootballBudget(w, t));
}

export function initHoops(
  w: World,
  input: {
    hoopsSchool?: string;
    /** A real season in progress: its schedule replaces the generated one. */
    season?: SeasonSnapshot;
  },
) {
  const sports = hoopsSports(w);
  if (!sports.length) return;
  if (input.hoopsSchool && CAL.hasSport(w, 'football') && input.hoopsSchool !== w.user)
    throw Error('With football on, your basketball school is your football school.');
  const user = input.hoopsSchool || w.user;
  if (!schoolFact(user)) throw Error('Choose a Division I basketball school.');
  const at = w.calendar ?? { year: w.year, week: 0 },
    h: Hoops = { user, schools: [] };
  for (const sport of sports) {
    const s = SE.createSport(sport, w.seed, at.year, at.week, rivalsAmong(w));
    if (!s.programs[user]) throw Error('That school does not play this sport in Division I.');
    const real = input.season?.[sport];
    // Basketball starts from the dynasty's football alignment.
    if (followFootball(w, s, true).length)
      SE.rebuildSchedule(
        s,
        w.seed,
        rivalsAmong(w)(new Set(Object.keys(s.programs))),
        w.scheduleInvites,
      );
    if (real) DROP.hoopsSeason(s, real);
    h[sport] = s;
  }
  w.hoops = h;
  for (const t of hoopsHumans(w)) PRO.schoolState(h, t, onFootballBudget(w, t));
}

/**
 * Basketball follows a football realignment the moment the membership window closes. The
 * basketball year turns over in late June, before the window closes in July, so a season that
 * hasn't tipped off takes the new alignment and a new schedule now; one already under way lists
 * the movers as joining for the next season.
 */
export function followRealignment(w: World) {
  for (const sport of hoopsSports(w)) {
    const s = sportState(w, sport);
    if (!s) continue;
    const now = !s.games.some(RK.played);
    if (followFootball(w, s, now).length && now)
      SE.rebuildSchedule(
        s,
        w.seed,
        rivalsAmong(w)(new Set(Object.keys(s.programs))),
        w.scheduleInvites,
      );
  }
}

/** Absolute calendar week a sport's next event falls on. */
export function hoopsDue(w: World, sport: HSport) {
  const s = sportState(w, sport);
  if (!s) return Infinity;
  return CAL.abs(s.year, SE.currentEvent(s).wk);
}
const steppers: Partial<Record<HSport, CAL.Stepper>> = {};
/** The calendar asks for these lazily, so module load order never matters. */
export function hoopsStepper(sport: HSport): CAL.Stepper {
  return (steppers[sport] ??= stepper(sport));
}
function stepper(sport: HSport): CAL.Stepper {
  return {
    sport,
    due: (w) => hoopsDue(w, sport),
    deadline: (w) => {
      const s = sportState(w, sport);
      if (!s) return false;
      const humans = new Set(hoopsHumans(w));
      return humans.size > 0 && SE.isDeadline(s, (t) => humans.has(t));
    },
    deadlineAhead: (w, now) => {
      const s = sportState(w, sport);
      if (!s || !hoopsHumans(w).length) return false;
      const list = SE.events(sport);
      for (let i = s.step; i < list.length && CAL.abs(s.year, list[i].wk) <= now; i++)
        if (list[i].deadline) return true;
      return false;
    },
    step: (w) => {
      const s = sportState(w, sport);
      if (!s) return;
      if (SE.currentEvent(s).key === 'awards') settleSeasonGuarantees(w, sport);
      if (SE.currentEvent(s).key === 'rollover') {
        settleSeasonGuarantees(w, sport);
        followFootball(w, s, false);
      }
      const seasons = s.history.length,
        rollover = SE.currentEvent(s).key === 'rollover';
      SE.runEvent(context(w, sport));
      // once the new season starts (and last season's builds have opened), staff-run programs
      // weigh a build for their arena, as football's do at its new season
      if (rollover) {
        const humans = new Set(hoopsHumans(w)),
          ctx = context(w, sport);
        VB.cpuHoops(w, Object.keys(s.programs), (t) => humans.has(t) && !ctx.delegate);
        for (const t of Object.keys(s.programs))
          if (!(humans.has(t) && !ctx.delegate)) VB.staffHoopsPrice(w, s, t);
      }
      // A finished season goes into every conference's trophy case.
      if (s.history.length > seasons) {
        ERA.settlePedigree(w, sport, PED.recordHoops(w, sport, s, s.history.at(-1)!));
        // its rivalry games heat up the same rivalries as football's; with no football, the
        // year's last basketball season to finish also cools and fades them
        const done = hoopsSports(w).every(
          (x) => w.hoops![x]!.history.length > 0 && w.hoops![x]!.history.at(-1)!.year === s.year,
        );
        HER.settleHoopsRivalries(w, s, done && !CAL.hasSport(w, 'football'));

        // the national committee votes on the tournament once it is over
        if (sport === 'mbb') {
          CMTE.settleHoopsCommittee(w);
          CV.settleHoops(w);
        }
      }
      if (w.commissioner) ERA.syncHoopsPerks(w);
      if (!CAL.hasSport(w, 'football'))
        w.year = Math.max(w.year, ...hoopsSports(w).map((x) => w.hoops![x]!.year));
    },
  };
}
/**
 * Plays the current week's games that fall before `day` (0 Monday), for a sim that stops on a
 * day partway through the week. Every screen reads a game's day from the schedule (`g.d`).
 */
export function playBeforeDay(w: World, sport: HSport, day: number) {
  const s = sportState(w, sport);
  // a game week, or a tournament week whose rounds are spread over its days
  if (!s || !['games', 'conftourney', 'ncaa'].includes(SE.currentEvent(s).key)) return;
  if (hoopsDue(w, sport) !== CAL.today(w)) return;
  SE.playEarly(context(w, sport), SE.currentEvent(s).wk, (g) => g.d < day);
}
export function hoopsEntries(w: World, year: number): CAL.CalendarEntry[] {
  const out: CAL.CalendarEntry[] = [];
  for (const sport of hoopsSports(w)) {
    const s = sportState(w, sport);
    if (!s) continue;
    const base = year * CAL.WEEKS,
      user = hoopsUser(w);
    const league = w.commissioner
      ? (s.conferences.find((c) => PED.hoopsKey(w, c) === w.commissioner!.conference) ??
        s.conferences.find((c) => c.short === w.commissioner!.hoops))
      : undefined;
    if (s.year === year && league) {
      const members = new Set(league.teams);
      for (const [wk, games] of CAL.byWeek(
        s.games.filter((g) => members.has(g.h) && members.has(g.a)),
        (g) => g.wk,
      ))
        out.push({
          at: base + wk,
          day: Math.max(...games.map((g) => g.d)),
          sport,
          kind: games.some((g) => g.k === 't') ? 'postseason' : 'game',
          title: games.length + ' ' + league.name + ' game' + (games.length === 1 ? '' : 's'),
          detail: games
            .map((g) => (RK.played(g) ? `${g.a} ${g.as}, ${g.h} ${g.hs}` : `${g.a} at ${g.h}`))
            .join(' · '),
          destination: 'world',
        });
    } else if (s.year === year)
      for (const g of s.games) {
        if (g.h !== user && g.a !== user) continue;
        const home = g.h === user,
          opp = home ? g.a : g.h,
          result = RK.played(g)
            ? ((home ? g.hs! > g.as! : g.as! > g.hs!) ? 'W ' : 'L ') +
              (home ? `${g.hs}–${g.as}` : `${g.as}–${g.hs}`)
            : undefined;
        out.push({
          at: base + g.wk,
          day: g.d,
          sport,
          kind: g.k === 'x' || g.k === 't' ? 'postseason' : 'game',
          title: (g.n ? 'vs ' : home ? 'vs ' : 'at ') + opp,
          opponent: opp,
          detail: result ?? g.ev,
          destination: 'world',
          section: 'schedule',
          game: {
            site: g.n ? 'neutral' : home ? 'home' : 'away',
            tag: g.ev ?? (g.k === 'c' ? 'Conference' : g.k === 'n' ? 'Non-conference' : undefined),
            rank: !RK.played(g) && RK.pollRank(s, opp) ? RK.pollRank(s, opp) : undefined,
            result: RK.played(g) ? ((home ? g.hs! > g.as! : g.as! > g.hs!) ? 'W' : 'L') : undefined,
            score: RK.played(g) ? (home ? `${g.hs}–${g.as}` : `${g.as}–${g.hs}`) : undefined,
          },
        });
      }
    for (const ev of SE.events(sport)) {
      if (ev.key === 'games' || ev.key === 'rollover' || ev.key === 'hire') continue;
      if (
        ev.key === 'ncaa' &&
        out.some(
          (e) => e.sport === sport && e.title === 'National Tournament' && e.at === base + ev.wk,
        )
      )
        continue;
      out.push({
        at: base + ev.wk,
        sport,
        kind:
          SE.isDeadline(s, (t) => t === user) && SE.currentEvent(s) === ev
            ? 'deadline'
            : ev.deadline
              ? 'deadline'
              : ev.key === 'ncaa' || ev.key === 'conftourney' || ev.key === 'selection'
                ? 'postseason'
                : 'event',
        title: ev.key === 'ncaa' ? ncaaTitle(ev.wk) : ev.title,
        day: ev.key === 'selection' ? 6 : ev.deadline ? CAL.DEADLINE_DAY : undefined,
        destination:
          ev.key === 'retention' || ev.key === 'carousel'
            ? 'team'
            : ev.key in POSTSEASON_TAB
              ? 'world'
              : ev.deadline || ev.key === 'summer'
                ? 'recruiting'
                : ev.key === 'development' || ev.key === 'departures'
                  ? 'team'
                  : 'world',
        ...(ev.key in POSTSEASON_TAB
          ? { section: POSTSEASON_TAB[ev.key] }
          : ev.key in TEAM_TAB
            ? { section: TEAM_TAB[ev.key] }
            : {}),
      });
    }
  }
  return out;
}
/** The Team tab each offseason stop opens: the pitches to stay, or the coaching staff. */
export const TEAM_TAB: Partial<Record<string, string>> = {
  retention: 'retention',
  carousel: 'staff',
  hire: 'staff',
};
/** Whether a stage is a postseason stop: the calendar waits there for tip-off, not a decision. */
export const isPostseasonStop = (key: string) => key in POSTSEASON_TAB;
/** The Season tab each postseason stop opens: its bracket, the field, the awards. */
const POSTSEASON_TAB: Partial<Record<string, string>> = {
  conftourney: 'conference',
  selection: 'net',
  ncaa: 'ncaa',
  awards: 'awards',
};
function ncaaTitle(wk: number) {
  if (wk === 37) return 'National Tournament: first weekend';
  if (wk === 38) return 'National Tournament: regionals';
  if (wk === 39) return 'National Tournament: semifinals';
  return 'National championship';
}

/** Basketball items for the department's one decision list, tagged by sport. */
export function hoopsDecisions(w: World) {
  const school = hoopsUser(w),
    out: { title: string; detail: string; sport: HSport; section?: string }[] = [];
  if (w.commissioner) return out;
  for (const sport of hoopsSports(w)) {
    const s = w.hoops?.[sport];
    if (!s?.programs[school]) continue;
    const label = CAL.SPORT_LABEL[sport],
      ev = SE.currentEvent(s),
      roster = s.players.filter((p) => p.school === school),
      spots = RC.openSpots(s, school, roster),
      offered = [...s.recruits, ...s.transfers].filter(
        (p) => p.status === 'open' && p.offers.some((o) => o.school === school),
      ).length;
    if (ev && ['early', 'spring', 'portal'].includes(ev.key) && spots > 0)
      out.push({
        title: `${label}: ${ev.title.toLowerCase()}`,
        detail: `${spots} open roster ${spots === 1 ? 'spot' : 'spots'} and ${offered} open ${offered === 1 ? 'offer' : 'offers'}. Signings settle at this deadline.`,
        sport,
        section: 'recruiting',
      });
    else if (spots >= 3 && !offered && ev && !['games', 'conftourney', 'ncaa'].includes(ev.key))
      out.push({
        title: `${label}: fill the roster`,
        detail: `${spots} open spots next season · 0 offers out`,
        sport,
        section: 'recruiting',
      });
    // Offers out where another school now leads, from the standing the board shows, at a signing
    // deadline: that is when the board settles, so a lead that moves between weeks is no chore.
    const deadline = !!ev && ['early', 'spring', 'portal'].includes(ev.key),
      alert =
        deadline &&
        outbid(
          [...s.recruits, ...s.transfers],
          school,
          (p) => (p.standing?.some((r) => r.school === school) ? p.standing[0].school : undefined),
          label,
        );
    if (alert) out.push({ title: alert.title, detail: alert.detail, sport, section: 'recruiting' });
    if (
      TREE.has(w.hoops, school, 'h-conference-rep') &&
      COM.ballotOpen(s, ev?.wk) &&
      !COM.filedFor(s, ev!.wk).some((b) => b.by === school)
    )
      out.push(
        ev!.wk >= COM.SELECTION_WEEK
          ? {
              title: `${label}: Selection Day ballot due`,
              detail: `File your top ${COM.SELECTION_BALLOT_SIZE}. Without it your seat follows the computed order.`,
              sport,
              section: 'season',
            }
          : {
              title: `${label}: committee ballot due`,
              detail: `File your top ${COM.BALLOT_SIZE} for this week’s committee rankings. Without it your seat follows the computed order.`,
              sport,
              section: 'season',
            },
      );
    if (ev?.key === 'retention' || ev?.key === 'hire')
      out.push({
        title: `${label}: ${ev.title.toLowerCase()}`,
        detail:
          ev.key === 'hire'
            ? 'Coaching jobs are being filled this week.'
            : 'Players are deciding whether to return.',
        sport,
        section: TEAM_TAB[ev.key],
      });
  }
  return out;
}
