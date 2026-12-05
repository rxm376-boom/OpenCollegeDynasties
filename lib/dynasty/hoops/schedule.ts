// A basketball regular season: early-season events, nonconference games and the conference slate,
// placed on the athletic calendar's weeks (week 18 is the first week of November).
import type { ScheduleInvitation } from '../scheduling-invitations';
import type { HConference, HGame, HSport, HSportState } from './types';

/** Calendar weeks of the season. */
export const WEEK = {
  open: 18,
  event: 21,
  confStart: 26,
  confEnd: 35,
  confTourney: 36,
  ncaa: [37, 37, 37, 38, 38, 39, 40] as number[],
};
/**
 * A game's week as the player reads it: weeks of the season, counted from opening week. Games keep
 * the calendar week (`wk`); every label (schedule, polls, recaps) shows this one.
 */
export const seasonWeek = (wk: number) => wk - WEEK.open + 1;
/** Calendar week of each NCAA round (Opening Round, 64, 32, 16, 8, National Semifinals, title). */
export const roundWeek = (round: number) => WEEK.ncaa[round];
/** Day of the week (0 Monday) of each NCAA round. */
export const roundDay = (round: number) => [1, 3, 5, 3, 5, 5, 0][round];
export const NONCONF_WEEKS = [18, 19, 20, 22, 23, 24, 25];
/** NCAA Division I regular-season limit: 29 games, plus an early-season event's. */
export const SEASON_GAMES = 29;
/** Next season's requests can be filed from spring departures until the year rolls over. */
export function basketballSchedulingOpen(s?: HSportState): boolean {
  return !!s?.offseason;
}

/** Nonconference games a school can book itself: the season's limit less its conference games,
 * and no more than the nonconference weeks hold at two games a week. */
export function nonconferenceOpenings(
  s: { conferences: { teams: string[]; games: number }[] },
  school: string,
) {
  const own = s.conferences.find((c) => c.teams.includes(school));
  return Math.max(0, Math.min(NONCONF_WEEKS.length * 2, SEASON_GAMES - (own?.games ?? 0)));
}

export const seriesKey = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a);
/** A school's own nonconference requests: opponents and sites, and its early-season event. */
export type ScheduleRequest = NonNullable<HSportState['requests']>[string];
export function scheduleRequestForYear(request: ScheduleRequest | undefined, year?: number) {
  return request?.year === undefined || request.year === year ? request : undefined;
}
export function basketballLegs(invitations: ScheduleInvitation[] = [], year?: number) {
  return invitations
    .filter((invite) => invite.sport === 'mbb' && invite.status === 'accepted')
    .flatMap((invite) =>
      invite.legs
        .filter((leg) => leg.year === year && !leg.voidReason)
        .map((leg) => ({ ...leg, id: invite.id })),
    );
}

/** Count each reserved matchup for both schools, including bookings made by another office. */
export function checkBookingCapacity(
  s: Pick<HSportState, 'year' | 'requests' | 'conferences'>,
  teams: string[],
  invitations?: ScheduleInvitation[],
  year = s.year + 1,
) {
  const opponents = new Map(teams.map((t) => [t, new Set<string>()]));
  for (const leg of basketballLegs(invitations, year)) {
    if (s.conferences.some((c) => c.teams.includes(leg.home) && c.teams.includes(leg.away)))
      continue;
    opponents.get(leg.home)?.add(leg.away);
    opponents.get(leg.away)?.add(leg.home);
  }
  for (const [school, request] of Object.entries(s.requests ?? {})) {
    if (!scheduleRequestForYear(request, year)) continue;
    for (const game of request.games) {
      opponents.get(school)?.add(game.opp);
      opponents.get(game.opp)?.add(school);
    }
  }
  for (const [team, booked] of opponents)
    if (booked.size > nonconferenceOpenings(s, team))
      throw Error(team + ' needs ' + booked.size + ' nonconference openings for its bookings.');
}

export function checkConferenceGameBookings(
  s: HSportState,
  conference: HConference,
  games: number,
  invitations: ScheduleInvitation[] = [],
) {
  if (games <= conference.games) return;
  const years = new Set([s.year + 1]);
  for (const invite of invitations)
    if (invite.sport === 'mbb' && invite.status === 'accepted') {
      for (const leg of invite.legs) if (leg.year > s.year) years.add(leg.year);
    }
  for (const year of years)
    checkBookingCapacity(
      { year: s.year, requests: s.requests, conferences: [{ ...conference, games }] },
      conference.teams,
      invitations,
      year,
    );
}
const DAYS = [0, 2, 4, 5];

/** Invented early-season event names, so no real event is implied. */
export const EVENTS = [
  'Islands Invitational',
  'Bayside Classic',
  'Thanksgiving Shootout',
  'Holiday Hoops Showcase',
  'Desert Classic',
  'Coastal Challenge',
  'Harbor City Invitational',
  'Lakeside Tip-Off',
  'Mountain Air Classic',
  'Emerald Coast Classic',
  'Gulf Breeze Invitational',
  'Heartland Showcase',
  'Big Sky Country Classic',
  'Bluegrass Invitational',
  'Palmetto Classic',
  'Riverwalk Showcase',
  'Golden State Classic',
  'Northern Lights Invitational',
  'Crescent City Classic',
  'Atlantic Showcase',
  'Pacific Rim Classic',
  'Capital Classic',
  'Prairie Invitational',
  'Bayou Classic',
  'Empire Showcase',
  'Sunshine Classic',
  'Cascade Classic',
  'Magnolia Invitational',
  'Lone Star Shootout',
  'Great Lakes Classic',
  'Appalachian Classic',
  'Twin Cities Tip-Off',
  'Gateway Classic',
  'Music City Invitational',
  'Old Dominion Showcase',
  'Red Rock Classic',
  'Sea Breeze Classic',
  'Pinewood Invitational',
  'Keystone Classic',
  'Badlands Invitational',
  'Southwest Showcase',
  'Ocean State Classic',
  'Copper Classic',
  'Bluewater Invitational',
  'Granite State Classic',
  'Evergreen Classic',
  'Sandhills Invitational',
];

/** Circle-method double round robin: the first leg's rounds, then the return leg with home and
 * away swapped. With an odd count, a bye stands in. */
function doubleRoundRobin(teams: string[]) {
  const list = teams.length % 2 ? [...teams, ''] : [...teams],
    n = list.length,
    rounds: [string, string][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const round: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i],
        b = list[n - 1 - i];
      if (a && b) round.push(r % 2 === i % 2 ? [a, b] : [b, a]);
    }
    rounds.push(round);
    list.splice(1, 0, list.pop()!);
  }
  return [...rounds, ...rounds.map((r) => r.map(([h, a]) => [a, h] as [string, string]))];
}

/** Seat confirmed event entrants before filling vacancies from the original draw. */
function bookEventFields(
  fields: string[][],
  names: string[],
  schools: string[],
  confOf: Map<string, string>,
  requests: Record<string, ScheduleRequest>,
) {
  const groups = new Map<string, string[]>();
  // A dated booking takes precedence over an older recurring preference in an imported save.
  const entries = Object.entries(requests).sort(
    ([, a], [, b]) => Number(b.year !== undefined) - Number(a.year !== undefined),
  );
  for (const [school, req] of entries) {
    if (!req.event || !confOf.has(school)) continue;
    if (!groups.has(req.event) && groups.size < fields.length) groups.set(req.event, []);
    const group = groups.get(req.event);
    if (group && group.length < 8) group.push(school);
  }
  if (!groups.size) return;

  // In a small universe, an event can be booked even when the random draw omitted its name.
  const entrants = new Set([...groups.values()].flat()),
    targetSizes = fields.map((field) => field.length);
  for (const event of groups.keys()) {
    if (names.includes(event)) continue;
    const slot = names.findIndex((name) => !groups.has(name));
    if (slot >= 0) names[slot] = event;
  }
  fields.forEach((field, i) => {
    const group = names.indexOf(names[i]) === i ? groups.get(names[i]) : undefined;
    const remaining = field.filter((school) => !entrants.has(school));
    fields[i] = group ? [...group, ...remaining.slice(0, 8 - group.length)] : remaining;
    if (group) targetSizes[i] = 8;
  });

  const placed = new Set(fields.flat()),
    available = schools.filter((school) => !placed.has(school));
  fields.forEach((field, i) => {
    while (field.length < targetSizes[i] && available.length) {
      const index = available.findIndex((school) =>
        field.every((t) => confOf.get(t) !== confOf.get(school)),
      );
      field.push(...available.splice(Math.max(0, index), 1));
    }
  });
}

export function buildSchedule(input: {
  sport: HSport;
  conferences: HConference[];
  /** Team rating, for buy games and event seeding. */
  strength: (t: string) => number;
  r: () => number;
  /** Season year, so protected rivalries alternate home sites. */
  year?: number;
  /** The schools' rivalries (one list for every sport), hottest first. */
  rivals?: [string, string][];
  /** Players' own nonconference requests, by school. */
  requests?: Record<string, ScheduleRequest>;
  invitations?: ScheduleInvitation[];
}): HGame[] {
  const { conferences, r } = input,
    requests = Object.fromEntries(
      Object.entries(input.requests ?? {}).filter(([, req]) =>
        scheduleRequestForYear(req, input.year),
      ),
    ),
    games: HGame[] = [],
    confOf = new Map<string, string>(),
    played = new Map<string, Set<string>>(),
    count = new Map<string, number>();
  for (const c of conferences) for (const t of c.teams) confOf.set(t, c.id);
  const all = conferences.flatMap((c) => c.teams);
  for (const t of all) {
    played.set(t, new Set());
    count.set(t, 0);
  }
  const dayOf = (wk: number, d: number) => wk * 7 + d,
    dates = new Map<string, Set<number>>(),
    open = (t: string, day: number) => {
      const mine = dates.get(t);
      if (!mine) return true;
      if (mine.has(day) || mine.has(day - 1) || mine.has(day + 1)) return false;
      const wk = Math.floor(day / 7);
      let n = 0;
      for (const x of mine) if (Math.floor(x / 7) === wk) n++;
      return n < 2;
    },
    book = (t: string, day: number) => {
      if (!dates.has(t)) dates.set(t, new Set());
      dates.get(t)!.add(day);
    };
  const add = (g: HGame) => {
    games.push(g);
    book(g.h, dayOf(g.wk, g.d));
    book(g.a, dayOf(g.wk, g.d));
    played.get(g.h)!.add(g.a);
    played.get(g.a)!.add(g.h);
    count.set(g.h, count.get(g.h)! + 1);
    count.set(g.a, count.get(g.a)! + 1);
  };
  const shuffle = <T>(a: T[]) => {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const bookings = new Set<string>(),
    bookedConferenceGames = new Map<string, number>();
  // Reserve fixed dates before drawing other fixtures. Two nonadjacent dates each week give
  // both programs rest and enough dates even when each has a full nonconference slate.
  for (const leg of basketballLegs(input.invitations, input.year)) {
    const { home: h, away: a } = leg,
      pair = seriesKey(h, a);
    if (!confOf.has(h) || !confOf.has(a) || bookings.has(pair)) continue;
    const conference = confOf.get(h) === confOf.get(a);
    let reserved = false;
    for (let wk = WEEK.open; wk <= WEEK.confEnd && !reserved; wk++) {
      if (wk === WEEK.event) continue;
      for (const d of [0, 3]) {
        const day = dayOf(wk, d);
        if (!open(h, day) || !open(a, day)) continue;
        add({
          wk,
          d,
          h,
          a,
          k: conference ? 'c' : 'n',
          ...(leg.neutral ? { n: true } : {}),
          scheduleInviteId: leg.id,
        });
        bookings.add(pair);
        if (conference) {
          for (const school of [h, a])
            bookedConferenceGames.set(school, (bookedConferenceGames.get(school) ?? 0) + 1);
        }
        reserved = true;
        break;
      }
    }
    if (!reserved) throw Error('No basketball date is available for ' + h + ' and ' + a + '.');
  }
  // Conference slate: games on any day from the last week of December into March, as real
  // leagues schedule them. No school plays twice in a day, on back-to-back days or more than
  // twice in a week. A slate that can't fit (an odd conference playing everyone twice) opens
  // earlier in December.
  for (const c of conferences) {
    // Rounds in order, each game kept while both schools still need conference games. With an
    // odd count every round has a bye, so a slate of N rounds would leave schools short of N.
    const left = new Map(c.teams.map((t) => [t, c.games - (bookedConferenceGames.get(t) ?? 0)])),
      picked: { round: number; h: string; a: string }[] = [];
    doubleRoundRobin(shuffle(c.teams)).forEach((round, k) => {
      for (const [h, a] of round)
        if (left.get(h)! > 0 && left.get(a)! > 0 && !bookings.has(seriesKey(h, a))) {
          picked.push({ round: k, h, a });
          left.set(h, left.get(h)! - 1);
          left.set(a, left.get(a)! - 1);
        }
    });
    const order = [...new Set(picked.map((g) => g.round))],
      first = dayOf(WEEK.confStart, 0),
      last = dayOf(WEEK.confEnd, 6),
      // the earliest a slate may open, when the conference weeks can't hold it
      earliest = dayOf(WEEK.event + 1, 0),
      gap = (last - first + 1) / Math.max(1, order.length);
    for (const g of picked) {
      // Each round has its own date, spread over the season; a game whose schools aren't free
      // that day takes the next open day, then the nearest open one before it.
      const target = first + Math.floor(order.indexOf(g.round) * gap),
        fits = (day: number) => open(g.h, day) && open(g.a, day);
      let day = -1;
      for (let x = target; x <= last && day < 0; x++) if (fits(x)) day = x;
      for (let x = target - 1; x >= earliest && day < 0; x--) if (fits(x)) day = x;
      if (day < 0) continue;
      add({ wk: Math.floor(day / 7), d: day % 7, h: g.h, a: g.a, k: 'c' });
    }
  }
  // Early-season events: eight teams on a neutral floor, three games each.
  const order = shuffle(all).sort((a, b) => input.strength(b) - input.strength(a)),
    quarter = Math.ceil(order.length / 4),
    pots = [0, 1, 2, 3].map((k) => order.slice(k * quarter, (k + 1) * quarter)),
    fields: string[][] = [];
  const eventCount = Math.floor(all.length / 8);
  for (let e = 0; e < eventCount; e++) fields.push([]);
  // two teams from each quarter of the country's strength list, no conference repeats
  for (const pot of pots) {
    const left = shuffle(pot);
    for (let pass = 0; pass < 2; pass++)
      for (const f of fields) {
        const i = left.findIndex((t) => !f.some((x) => confOf.get(x) === confOf.get(t)));
        if (i >= 0 && f.length < 8) f.push(left.splice(i, 1)[0]);
      }
  }
  const named = shuffle(EVENTS),
    eventNames = fields.map((_, i) => named[i % named.length]);
  bookEventFields(fields, eventNames, order, confOf, requests);
  fields.forEach((f, e) => {
    if (f.length < 8) return;
    const ev = eventNames[e],
      seeds = [...f].sort((a, b) => input.strength(b) - input.strength(a)),
      pairs = [
        [0, 7],
        [3, 4],
        [1, 6],
        [2, 5],
      ];
    // Three rounds are drawn now; the bracket path is fixed by seed so the schedule is complete
    // before any game is played (winners and losers both play three times).
    for (const [x, y] of pairs)
      add({ wk: WEEK.event, d: 2, h: seeds[x], a: seeds[y], n: true, k: 'e', ev });
    for (const [x, y] of [
      [0, 3],
      [1, 2],
      [7, 4],
      [6, 5],
    ])
      add({ wk: WEEK.event, d: 3, h: seeds[x], a: seeds[y], n: true, k: 'e', ev });
    for (const [x, y] of [
      [0, 1],
      [3, 2],
      [7, 6],
      [4, 5],
    ])
      add({ wk: WEEK.event, d: 4, h: seeds[x], a: seeds[y], n: true, k: 'e', ev });
  });
  // Use the nonconference weeks first for arranged games and protected rivalries.
  const free = (t: string, wk: number, d: number) => open(t, dayOf(wk, d));
  const place = (h: string, a: string, n: boolean) => {
    for (const wk of NONCONF_WEEKS)
      for (const d of DAYS)
        if (free(h, wk, d) && free(a, wk, d)) {
          add({ wk, d, h, a, k: 'n', ...(n ? { n: true } : {}) });
          return true;
        }
    return false;
  };
  // Both offices may record the same booking. A tournament meeting is a separate fixture.
  for (const [t, request] of Object.entries(requests)) {
    if (request.year === undefined || !confOf.has(t)) continue;
    for (const g of request.games) {
      const key = seriesKey(t, g.opp);
      if (bookings.has(key) || !confOf.has(g.opp) || confOf.get(t) === confOf.get(g.opp)) continue;
      const [h, a] = g.site === 'away' ? [g.opp, t] : [t, g.opp];
      const neutral = g.site === 'neutral';
      if (!place(h, a, neutral)) {
        // When the early weeks fill, use a later open date with the same rest rules.
        for (let day = dayOf(WEEK.open, 0); day <= dayOf(WEEK.confEnd, 6); day++) {
          const wk = Math.floor(day / 7);
          if (wk === WEEK.event || !open(h, day) || !open(a, day)) continue;
          add({ wk, d: day % 7, h, a, k: 'n', ...(neutral ? { n: true } : {}) });
          break;
        }
      }
      bookings.add(key);
    }
  }
  // nonconference rivals are played every season, the two hottest for each school
  const kept = new Map<string, number>();
  for (const [x, y] of input.rivals || []) {
    if (!confOf.has(x) || !confOf.has(y) || confOf.get(x) === confOf.get(y)) continue;
    if (played.get(x)!.has(y)) continue;
    if ((kept.get(x) ?? 0) >= 2 || (kept.get(y) ?? 0) >= 2) continue;
    kept.set(x, (kept.get(x) ?? 0) + 1);
    kept.set(y, (kept.get(y) ?? 0) + 1);
    const [h, a] = (input.year ?? 0) % 2 ? [y, x] : [x, y];
    place(h, a, false);
  }
  // Legacy unversioned preferences follow protected rivalries as in older saves.
  for (const [t, req] of Object.entries(requests)) {
    if (req.year !== undefined) continue;
    for (const g of req.games) {
      if (!confOf.has(g.opp) || !confOf.has(t) || confOf.get(g.opp) === confOf.get(t)) continue;
      if (played.get(t)!.has(g.opp)) continue;
      const [h, a] = g.site === 'away' ? [g.opp, t] : [t, g.opp];
      place(h, a, g.site === 'neutral');
    }
  }
  // Nonconference games until everyone has about 30 regular-season games. Stronger programs
  // host more ("buy games"); a few are on neutral floors.
  const target = () => 30 + (r() < 0.3 ? 1 : 0);
  const want = new Map(all.map((t) => [t, target()]));
  const nonconfSlots: [number, number][] = [];
  for (const wk of NONCONF_WEEKS) for (const d of DAYS) nonconfSlots.push([wk, d]);
  for (let round = 0; round < 3; round++)
    for (const [wk, d] of nonconfSlots) {
      const needing = shuffle(all.filter((t) => count.get(t)! < want.get(t)!)).filter((t) =>
        free(t, wk, d),
      );
      const taken = new Set<string>();
      for (const t of needing) {
        if (taken.has(t)) continue;
        const opp = needing.find(
          (o) =>
            o !== t && !taken.has(o) && confOf.get(o) !== confOf.get(t) && !played.get(t)!.has(o),
        );
        if (!opp) continue;
        taken.add(t).add(opp);
        const st = input.strength(t) - input.strength(opp),
          home = r() < 0.5 + Math.max(-0.4, Math.min(0.4, st / 25)) ? t : opp,
          away = home === t ? opp : t,
          neutral = r() < 0.08;
        add({ wk, d, h: home, a: away, k: 'n', ...(neutral ? { n: true } : {}) });
      }
    }
  // Schools still short of a full season (tiny conferences) keep playing
  // nonconference games on any open date through conference season, with the same rest rules.
  for (let day = dayOf(WEEK.open, 0); day <= dayOf(WEEK.confEnd, 6); day++) {
    if (Math.floor(day / 7) === WEEK.event) continue;
    const short = shuffle(all.filter((t) => count.get(t)! < want.get(t)! && open(t, day)));
    const taken = new Set<string>();
    for (const t of short) {
      if (taken.has(t)) continue;
      const fits = (o: string) =>
          o !== t && !taken.has(o) && confOf.get(o) !== confOf.get(t) && !played.get(t)!.has(o),
        // another school short of games, or else one with room for a single game more
        opp =
          short.find(fits) ??
          shuffle(all).find((o) => fits(o) && count.get(o)! <= want.get(o)! && open(o, day));
      if (!opp) continue;
      taken.add(t).add(opp);
      const st = input.strength(t) - input.strength(opp),
        home = r() < 0.5 + Math.max(-0.4, Math.min(0.4, st / 25)) ? t : opp;
      add({ wk: Math.floor(day / 7), d: day % 7, h: home, a: home === t ? opp : t, k: 'n' });
    }
  }
  return games.sort((a, b) => a.wk - b.wk || a.d - b.d);
}
