import type { Match } from '../../../lib/dynasty/football';
import type { LiveEvent } from '../../../lib/dynasty/live/football';
import type { SnapRecord } from '../../../lib/dynasty/live/football-game';

export type FootballFeedback = {
  key: number;
  kind: 'touchdown' | 'first-down' | 'fumble' | 'interception';
  title: string;
  school: string;
  detail?: string;
  award?: string;
  scoringSchool?: string;
};

/** Use the settled snap for the scoreboard and let the tick events describe what happened. */
export function footballFeedback(
  rec: SnapRecord,
  events: readonly LiveEvent[],
  before: { home: number; away: number },
  match: Pick<Match, 'home' | 'away'>,
): FootballFeedback | null {
  const e = rec.event;
  if (!e || e.type === 'penalty' || (rec.took && !rec.onKick)) return null;
  const key = e.n;
  const fumble = events.findLast((event) => event.t === 'fumble');
  const interception = e.type === 'interception';
  const scoringSchool =
    e.homeScore - before.home === 6
      ? match.home
      : e.awayScore - before.away === 6
        ? match.away
        : null;
  if (scoringSchool) {
    const detail = interception
      ? 'Pick Six'
      : fumble && scoringSchool !== e.offense
        ? 'Fumble Return'
        : rec.kind === 'kickoff' || rec.kind === 'punt'
          ? 'Return Touchdown'
          : e.type === 'completion'
            ? 'Passing Touchdown'
            : undefined;
    return {
      key,
      kind: 'touchdown',
      title: 'Touchdown',
      school: scoringSchool,
      detail,
      award: '+6',
      scoringSchool,
    };
  }
  if (fumble) {
    const lostBy = fumble.by < 0 ? null : fumble.by < 11 ? e.offense : e.defense;
    return {
      key,
      kind: 'fumble',
      title: 'Fumble',
      school: e.afterPossession,
      detail: lostBy === e.afterPossession ? 'Possession Retained' : undefined,
      award: lostBy && lostBy !== e.afterPossession ? 'Turnover' : 'Ball',
    };
  }
  if (interception && e.afterPossession === e.defense)
    return {
      key,
      kind: 'interception',
      title: 'Interception',
      school: e.defense,
      award: 'Turnover',
    };
  if (
    rec.kind === 'scrimmage' &&
    e.afterPossession === e.offense &&
    e.afterDown === 1 &&
    events.some((event) => event.t === 'first-down')
  )
    return {
      key,
      kind: 'first-down',
      title: 'First Down',
      school: e.offense,
      award: `+${e.gain} YDS`,
    };
  return null;
}
