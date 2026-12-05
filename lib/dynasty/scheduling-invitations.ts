// A signed invitation is the agreement used by both schedule generators and the game-day books.
import { footballOffseason, type Action, type World } from './engine';
import { type Sport, hasSport } from './calendar';
import competition from './competition';
import { isFcsConference } from './divisions';
import { hoopsHumans, hoopsUser } from './hoops';
import { linkedConference } from './hoops/actions';
import { basketballSchedulingOpen } from './hoops/schedule';
import { validateBasketballContract } from './hoops/contracts';
import { footballContractFits, validateFootballContract } from './football-contracts';
import { scheduleGameEstimate } from './scheduling-money';
import * as REL from './relations';

export type ScheduleLeg = {
  year: number;
  home: string;
  away: string;
  neutral: boolean;
  /** Whole dollars the designated host pays the visitor on game day. */
  guarantee: number;
  voidReason?: string;
  paid?: boolean;
};
export type ScheduleInvitation = {
  id: string;
  sport: Sport;
  from: string;
  to: string;
  legs: ScheduleLeg[];
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
};

export const scheduleYear = (w: World, sport: Sport) =>
  sport === 'mbb' ? (w.hoops?.mbb?.year ?? w.year) : w.year;
export const guaranteeLimit = (sport: Sport) => (sport === 'football' ? 5_000_000 : 1_000_000);

function conferences(w: World, sport: Sport) {
  return sport === 'football' ? w.conferences : (w.hoops?.mbb?.conferences ?? []);
}
function windowOpen(w: World, sport: Sport) {
  return (
    hasSport(w, sport) &&
    (sport === 'football' ? footballOffseason(w) : basketballSchedulingOpen(w.hoops?.mbb))
  );
}
export function canScheduleFor(w: World, sport: Sport, school: string) {
  if (!windowOpen(w, sport)) return false;
  const c = conferences(w, sport).find((c) => c.teams.includes(school));
  if (!c) return false;
  if (!w.commissioner) return school === (sport === 'football' ? w.user : hoopsUser(w));
  return sport === 'football'
    ? c.id === w.commissioner.conference
    : linkedConference(w, w.hoops!.mbb!)?.id === c.id;
}
/** All human-run offices, independent of whose chair the league view currently occupies. */
function humanOffices(w: World, sport: Sport): Set<string> {
  if (!w.commissioner)
    return new Set(sport === 'mbb' ? hoopsHumans(w) : (w.league?.humans ?? [w.user]));
  const offices = w.league?.commissioners ?? [w.commissioner.conference];
  if (sport === 'football')
    return new Set(w.conferences.filter((c) => offices.includes(c.id)).flatMap((c) => c.teams));
  const s = w.hoops?.mbb;
  if (!s) return new Set();
  return new Set(
    offices.flatMap((id) => {
      const hoops =
        w.league?.hoopsOffices?.[id] ??
        (id === w.commissioner!.conference ? w.commissioner!.hoops : undefined);
      return (
        linkedConference({ ...w, commissioner: { ...w.commissioner!, conference: id, hoops } }, s)
          ?.teams ?? []
      );
    }),
  );
}

export function scheduleOpponents(w: World, sport: Sport, school: string): string[] {
  const all = conferences(w, sport),
    own = all.find((c) => c.teams.includes(school));
  return !own
    ? []
    : all.filter((c) => c !== own && c.id !== '__unassigned').flatMap((c) => c.teams);
}

function draw(w: World, sport: Sport, school: string) {
  return sport === 'mbb'
    ? (w.hoops?.mbb?.programs[school]?.prestige ?? 50)
    : (w.schools.find((s) => s.name === school)?.attributes.appeal ?? 50);
}

/** A negotiating price, separate from the gate. An FBS home buy pays more than a peer visit. */
export function recommendedGuarantee(w: World, sport: Sport, home: string, away: string) {
  const host = draw(w, sport, home),
    visitor = draw(w, sport, away);
  if (sport === 'mbb') return Math.round((30_000 + host * 900 + visitor * 150) / 5_000) * 5_000;
  const homeConf = w.conferences.find((c) => c.teams.includes(home));
  const awayConf = w.conferences.find((c) => c.teams.includes(away));
  const base = isFcsConference(homeConf)
    ? isFcsConference(awayConf)
      ? 50_000
      : 900_000
    : isFcsConference(awayConf)
      ? homeConf?.tier === 'power'
        ? 825_000
        : 425_000
      : 250_000;
  return (
    Math.round((base + host * (isFcsConference(homeConf) ? 800 : 3_000) + visitor * 500) / 25_000) *
    25_000
  );
}

function checkFixtures(w: World, invite: ScheduleInvitation) {
  if (invite.sport === 'mbb') validateBasketballContract(w, invite);
  else validateFootballContract(w, invite);
}
function seasonOffers(w: World, sport: Sport, school: string) {
  const year = scheduleYear(w, sport);
  return (w.scheduleInvites ?? []).filter(
    (i) =>
      i.sport === sport &&
      (i.from === school || i.to === school) &&
      (i.status === 'accepted' ? i.legs.some((l) => l.year > year) : i.legs[0].year === year + 1),
  );
}
function offerId(sport: Sport, year: number, from: string, to: string, serial: number | 'cpu') {
  return [sport, year, encodeURIComponent(from), encodeURIComponent(to), serial].join(':');
}
type Site = 'home' | 'away' | 'neutral';
function makeLeg(
  from: string,
  to: string,
  year: number,
  site: Site,
  guarantee: number,
): ScheduleLeg {
  return {
    year,
    home: site === 'away' ? to : from,
    away: site === 'away' ? from : to,
    neutral: site === 'neutral',
    guarantee,
  };
}

/** A seeded incoming slate. Opening a screen consumes no simulation RNG and writes no save. */
function incoming(w: World, sport: Sport, school: string, recorded: ScheduleInvitation[]) {
  if (
    !windowOpen(w, sport) ||
    recorded.some(
      (i) =>
        i.to === school && i.id.endsWith(':cpu') && i.legs[0].year === scheduleYear(w, sport) + 1,
    )
  )
    return [];
  const people = humanOffices(w, sport);
  const year = scheduleYear(w, sport) + 1,
    random = competition.rng(JSON.stringify([w.seed, sport, school, year, 'invitations'])),
    candidates = scheduleOpponents(w, sport, school)
      .filter((t) => !people.has(t))
      .map((t) => ({ t, roll: random(), appeal: draw(w, sport, t) }));
  const offers: ScheduleInvitation[] = [];
  const appeal = draw(w, sport, school);
  // One road payday, a return series with a peer, and a home or neutral invitation.
  for (let slot = 0; slot < 3 && candidates.length; slot++) {
    const score = (c: (typeof candidates)[number]) =>
      c.roll * 32 + (slot === 0 ? c.appeal : slot === 1 ? -Math.abs(c.appeal - appeal) : -c.appeal);
    candidates.sort((a, b) => score(b) - score(a));
    const { t: from } = candidates.shift()!;
    if (REL.standing(w, school, from) <= -50) continue;
    const id = offerId(sport, year, from, school, 'cpu');
    if (
      recorded.some(
        (i) =>
          i.id === id ||
          ((i.status === 'pending' || i.status === 'accepted') &&
            (i.from === from || i.to === from) &&
            i.legs.some((leg) => leg.year === year)),
      )
    )
      continue;
    const sites: Site[] =
      slot === 0
        ? random() < 0.25
          ? ['home', 'home']
          : ['home']
        : slot === 1
          ? random() < 0.5
            ? ['away', 'home']
            : ['home', 'away']
          : [random() < 0.35 ? 'neutral' : 'away'];
    const legs = sites.map((site, i) => {
      const leg = makeLeg(from, school, year + i, site, 0);
      if (!leg.neutral && sites.every((s) => s === site))
        leg.guarantee = recommendedGuarantee(w, sport, leg.home, leg.away);
      return leg;
    });
    const invite: ScheduleInvitation = { id, sport, from, to: school, status: 'pending', legs };
    if (sport === 'football') {
      if (!footballContractFits(w, invite)) continue;
    } else {
      try {
        validateBasketballContract(w, invite);
      } catch {
        continue;
      }
    }
    offers.push(invite);
  }
  return offers;
}
export function schedulingInvitations(w: World, sport: Sport, school: string) {
  if (!canScheduleFor(w, sport, school)) return [];
  const recorded = seasonOffers(w, sport, school);
  return [...recorded, ...incoming(w, sport, school, recorded)];
}

/** The CPU values a return home date and compares a one-way trip with its market guarantee. */
function willingToSign(w: World, i: ScheduleInvitation) {
  if (REL.standing(w, i.from, i.to) <= -50) return false;
  let value = 0;
  let netReceipts = 0;
  const paysGuarantee = i.legs.some((leg) => leg.home === i.to && leg.guarantee > 0);
  for (const leg of i.legs) {
    if (paysGuarantee) {
      const receipts = scheduleGameEstimate(w, i.sport, leg);
      netReceipts += leg.home === i.to ? receipts.hostNet : receipts.visitorNet;
    }
    const price = recommendedGuarantee(w, i.sport, leg.home, leg.away);
    if (leg.neutral) {
      value += (leg.away === i.to ? leg.guarantee : -leg.guarantee) + price * 0.1;
    } else if (leg.home === i.to) value += price * 1.25 - leg.guarantee;
    else value += leg.guarantee - price * 0.75;
  }
  return value >= 0 && netReceipts >= 0;
}
function sign(w: World, i: ScheduleInvitation) {
  checkFixtures(w, i);
  i.status = 'accepted';
  if (!w.commissioner && i.sport === 'football' && !w.league) {
    const other = w.user === i.from ? i.to : i.from;
    REL.onScheduled(
      w,
      other,
      i.legs.some((l) => !l.neutral && l.home === other),
    );
  }
}

/** Resolve computer mail before advancing, including on the final day of the scheduling window. */
export function resolveScheduleMail(w: World) {
  const offices = new Map<Sport, Set<string>>();
  for (const i of w.scheduleInvites ?? []) {
    if (i.status !== 'pending') continue;
    if (!offices.has(i.sport)) offices.set(i.sport, humanOffices(w, i.sport));
    if (offices.get(i.sport)!.has(i.to)) continue;
    if (i.legs[0].year !== scheduleYear(w, i.sport) + 1 || !windowOpen(w, i.sport)) continue;
    if (willingToSign(w, i)) {
      try {
        sign(w, i);
        continue;
      } catch {
        /* Another accepted offer may have filled the date. */
      }
    }
    i.status = 'declined';
  }
}

/** Deliver the season's incoming offers to each user-controlled school when its window opens. */
export function deliverScheduleMail(w: World) {
  if (w.scheduleInvites?.length) {
    // Keep signed terms for game-day accounting and history. Unanswered mail expires at rollover.
    w.scheduleInvites = w.scheduleInvites.filter(
      (i) => i.status === 'accepted' || i.legs[0].year > scheduleYear(w, i.sport),
    );
  }
  for (const sport of ['football', 'mbb'] as const) {
    if (!windowOpen(w, sport)) continue;
    for (const school of humanOffices(w, sport)) {
      const mail = incoming(w, sport, school, seasonOffers(w, sport, school));
      if (mail.length) (w.scheduleInvites ??= []).push(...mail);
    }
  }
}

export function handleScheduleInvitation(w: World, a: Action) {
  const sport = a.sport,
    school = a.school;
  if (
    (sport !== 'football' && sport !== 'mbb') ||
    typeof school !== 'string' ||
    !canScheduleFor(w, sport, school)
  )
    throw Error('Choose a school you manage during its offseason.');
  const year = scheduleYear(w, sport) + 1;
  const recorded = seasonOffers(w, sport, school);
  // Older saves already in this window can see mail before the first advance. Freeze the terms
  // shown to this school with its first successful scheduling action.
  const generated = incoming(w, sport, school, recorded);
  const offers = [...recorded, ...generated];
  if (a.type === 'scheduleInvite') {
    const opponent = a.opponent,
      sites = a.sites,
      guarantees = a.guarantees;
    if (typeof opponent !== 'string' || !scheduleOpponents(w, sport, school).includes(opponent))
      throw Error('Choose a nonconference opponent.');
    if (
      !Array.isArray(sites) ||
      sites.length < 1 ||
      sites.length > 2 ||
      !Array.isArray(guarantees) ||
      sites.length !== guarantees.length ||
      !sites.every((s) => s === 'home' || s === 'away' || s === 'neutral') ||
      !guarantees.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= guaranteeLimit(sport))
    )
      throw Error('Choose a site and a valid guarantee for each season.');
    if (offers.some((i) => i.status === 'pending' && (i.from === opponent || i.to === opponent)))
      throw Error('Answer or withdraw the open invitation between these schools first.');
    const serial = recorded.filter((i) => i.from === school && i.to === opponent).length;
    const invite: ScheduleInvitation = {
      id: offerId(sport, year, school, opponent, serial),
      from: school,
      to: opponent,
      sport,
      status: 'pending',
      legs: sites.map((site, i) => makeLeg(school, opponent, year + i, site, guarantees[i])),
    };
    checkFixtures(w, invite);
    (w.scheduleInvites ??= []).push(...generated, invite);
    return;
  }
  const item = offers.find((i) => i.id === a.id);
  if (!item || item.status !== 'pending' || item.legs[0].year !== year)
    throw Error('This invitation is no longer open.');
  if (a.decision === 'withdraw' && item.from === school) item.status = 'withdrawn';
  else if (a.decision === 'decline' && item.to === school) item.status = 'declined';
  else if (a.decision === 'accept' && item.to === school) sign(w, item);
  else throw Error('Only the receiving school can answer an invitation.');
  if (generated.length) (w.scheduleInvites ??= []).push(...generated);
}
