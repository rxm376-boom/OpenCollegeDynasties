import type { World } from '../engine';
import type { ScheduleInvitation } from '../scheduling-invitations';
import { nextConferenceMembership } from './follow';
import {
  basketballLegs,
  checkBookingCapacity,
  scheduleRequestForYear,
  seriesKey,
} from './schedule';

/** Check the season and both sides before an invitation is sent or accepted. */
export function validateBasketballContract(w: World, invitation: ScheduleInvitation) {
  const s = w.hoops?.mbb;
  if (!s || invitation.sport !== 'mbb') throw Error('This dynasty does not play basketball.');
  const { from, to } = invitation,
    conferences = nextConferenceMembership(s);
  const mine = conferences.find((c) => c.teams.includes(from)),
    theirs = conferences.find((c) => c.teams.includes(to));
  if (!mine || !theirs || mine === theirs)
    throw Error('Choose an opponent outside your basketball conference.');
  const other = (w.scheduleInvites ?? []).filter((invite) => invite.id !== invitation.id);
  for (const leg of invitation.legs) {
    if (leg.year <= s.year) throw Error('That basketball season has already been scheduled.');
    const pair = seriesKey(from, to);
    const booked =
      basketballLegs(other, leg.year).some((g) => seriesKey(g.home, g.away) === pair) ||
      [
        [from, to],
        [to, from],
      ].some(([school, opp]) =>
        scheduleRequestForYear(s.requests?.[school], leg.year)?.games.some((g) => g.opp === opp),
      );
    if (booked)
      throw Error('These schools already have a basketball game booked for ' + leg.year + '.');
    checkBookingCapacity(
      { ...s, conferences },
      [from, to],
      [...other, { ...invitation, status: 'accepted' }],
      leg.year,
    );
  }
}
