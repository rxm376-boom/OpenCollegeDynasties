import type { World } from './engine';
import type { ScheduleInvitation } from './scheduling-invitations';
import { checkFootballSeasonRules, SEASON_GAMES, signedFootballLegs } from './schedule-rules';

/* Candidate filtering when opening the inbox. Only sending and signing need to run the solver. */
export function footballContractFits(w: World, proposal: ScheduleInvitation): boolean {
  const from = w.conferences.find((c) => c.teams.includes(proposal.from));
  const to = w.conferences.find((c) => c.teams.includes(proposal.to));
  if (!from || !to || from.id === to.id || !w.settings) return false;
  const rules = w.settings.rules;
  const room = (c: typeof from) =>
    SEASON_GAMES -
    Math.min(c.teams.length - 1, rules.conferenceRules?.[c.id]?.games ?? rules.conferenceGames);
  for (const leg of proposal.legs) {
    const games = [
      ...(rules.locks || []).filter((l) => l.year === undefined || l.year === leg.year),
      ...signedFootballLegs(w, leg.year)
        .filter(({ invite }) => invite.id !== proposal.id)
        .map(({ leg }) => leg),
    ];
    let fromUsed = 0,
      toUsed = 0;
    for (const g of games) {
      const other = (school: string) =>
        g.home === school ? g.away : g.away === school ? g.home : undefined;
      const fromOpponent = other(proposal.from),
        toOpponent = other(proposal.to);
      if (fromOpponent === proposal.to) return false;
      if (fromOpponent && !from.teams.includes(fromOpponent)) fromUsed++;
      if (toOpponent && !to.teams.includes(toOpponent)) toUsed++;
    }
    if (fromUsed >= room(from) || toUsed >= room(to)) return false;
  }
  return true;
}

/** Test the real generator for every promised year, including other accepted games and setup locks. */
export function validateFootballContract(w: World, proposal: ScheduleInvitation) {
  const conference = (name: string) => w.conferences.find((c) => c.teams.includes(name));
  const from = conference(proposal.from),
    to = conference(proposal.to);
  if (!from || !to || from.id === to.id)
    throw Error('Choose a football opponent outside the conference.');
  const draft: World = {
    ...w,
    scheduleInvites: [
      ...(w.scheduleInvites || []).filter((i) => i.id !== proposal.id),
      { ...proposal, status: 'accepted' },
    ],
  };
  for (const leg of proposal.legs) {
    if (leg.year <= w.year) throw Error('Choose a future football season.');
    checkFootballSeasonRules(draft, w.settings!.rules, leg.year);
  }
}

/** Publish the signed games and attach the agreement id used when the final result is settled.
 * If realignment makes the complete slate impossible, retain each feasible leg and void only
 * unplayable legs for this year. Existing fixtures and later years never pay for a voided leg. */
export function publishFootballContracts(w: World, generate: (view: World) => World['season']) {
  const active = signedFootballLegs(w, w.year);
  if (!active.length) return generate(w);
  let season: World['season'];
  try {
    season = generate(w);
  } catch {
    const activeIds = new Set(active.map(({ invite }) => invite.id));
    const view = {
      ...w,
      scheduleInvites: (w.scheduleInvites || []).filter((i) => !activeIds.has(i.id)),
    };
    season = generate(view);
    for (const { invite, leg } of active) {
      view.scheduleInvites.push(invite);
      try {
        season = generate(view);
      } catch {
        view.scheduleInvites.pop();
        leg.voidReason = 'No available game after conference realignment.';
      }
    }
  }
  for (const { invite, leg } of active) {
    if (leg.voidReason) continue;
    const game = season.games.find((g) => g.home === leg.home && g.away === leg.away);
    if (!game) throw Error('The signed football matchup could not be published.');
    game.scheduleInviteId = invite.id;
    game.locked = true;
    if (leg.neutral) game.neutral = true;
  }
  return season;
}
