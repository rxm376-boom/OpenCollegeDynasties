// Basketball Home's quick views, in the same shapes as football's (../hub.ts): this week's top
// games, the latest results and the poll with its movement. Read-only; a view with nothing real
// to show returns null.
import type { HubGame, HubSlate, PollRow } from '../hub';
import type { HGame, HSportState } from './types';
import * as RK from './rankings';
import { recordOf } from './view';
import * as DM from '../det-math';

/** Poll ranks going into `wk`: the latest poll released before it. */
function ranksBefore(s: HSportState, wk: number) {
  const polls = s.polls.filter((p) => p.wk < wk),
    poll = polls[polls.length - 1];
  return new Map((poll?.teams || []).map((e, i) => [e.t, i + 1]));
}

const inScope = (g: HGame, teams?: string[]) =>
  !teams || teams.includes(g.h) || teams.includes(g.a);

/** Game ids are the game's index in the season, so a view can open its box score. */

function toHub(g: HGame, i: number, ranks: Map<string, number>, user: string): HubGame {
  const done = RK.played(g),
    winner = done ? (g.hs! > g.as! ? g.h : g.a) : null,
    loser = winner ? (winner === g.h ? g.a : g.h) : null,
    lr = loser ? ranks.get(loser) : undefined,
    wr = winner ? ranks.get(winner) : undefined;
  return {
    id: 'h' + i,
    week: g.wk,
    label: g.ev || '',
    away: { name: g.a, rank: ranks.get(g.a), score: done ? g.as : undefined },
    home: { name: g.h, rank: ranks.get(g.h), score: done ? g.hs : undefined },
    neutral: !!g.n,
    winner,
    mine: !!user && (g.h === user || g.a === user),
    upset: !!lr && (!wr || wr > lr + 3),
  };
}

function interest(g: HubGame) {
  const r = (rank?: number) => (rank ? 30 - rank : 0);
  return r(g.away.rank) + r(g.home.rank);
}

/**
 * The biggest games still to play in calendar week `wk`. `user` (empty for a commissioner) is
 * left out because Home lists the user's own games on their own. Unranked weeks still show a
 * few games, so the early season is not empty.
 */
export function hoopsTopGames(
  s: HSportState,
  wk: number,
  user: string,
  teams?: string[],
  limit = 5,
): HubSlate | null {
  const ranks = ranksBefore(s, wk + 1),
    games = s.games
      .map((g, i) => [g, i] as const)
      .filter(([g]) => g.wk === wk && !RK.played(g) && inScope(g, teams))
      .map(([g, i]) => toHub(g, i, ranks, user))
      .filter((g) => !g.mine && (teams || g.away.rank || g.home.rank))
      .sort((a, b) => interest(b) - interest(a) || DM.byText(a.id, b.id))
      .slice(0, limit);
  return games.length ? { label: 'This week', games } : null;
}

/**
 * A commissioner's week on the Office stage: every game the members play in calendar week `wk`,
 * finals and games still to play alike, the biggest first. Null in a week with no member games.
 */
export function hoopsMemberWeek(
  s: HSportState,
  wk: number,
  teams: string[],
  limit = 8,
): HubSlate | null {
  const ranks = ranksBefore(s, wk + 1),
    games = s.games
      .map((g, i) => [g, i] as const)
      .filter(([g]) => g.wk === wk && inScope(g, teams))
      .sort(([a], [b]) => a.d - b.d)
      .map(([g, i]) => toHub(g, i, ranks, ''))
      .sort((a, b) => interest(b) - interest(a))
      .slice(0, limit);
  return games.length ? { label: 'This week', games } : null;
}

/** The latest poll's top `limit` with records and movement; null before the first poll. */
export function hoopsPollBoard(s: HSportState, wanted: string[], limit = 10) {
  const poll = s.polls[s.polls.length - 1];
  if (!poll) return null;
  const prev = s.polls[s.polls.length - 2],
    before = prev ? new Map(prev.teams.map((e, i) => [e.t, i + 1])) : null;
  const row = (t: string, i: number): PollRow => {
    const r = recordOf(s, t),
      was = before?.get(t);
    return {
      name: t,
      rank: i + 1,
      record: r.w + r.l ? r.w + '–' + r.l : '',
      move: before ? (was ? was - (i + 1) : null) : null,
    };
  };
  return {
    label: poll.label,
    rows: poll.teams.slice(0, limit).map((e, i) => row(e.t, i)),
    extra: poll.teams
      .map((e, i) => [e.t, i] as const)
      .filter(([t, i]) => i >= limit && wanted.includes(t))
      .map(([t, i]) => row(t, i)),
  };
}
