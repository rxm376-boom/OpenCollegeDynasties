// Home's quick views for football: this week's top games, the latest results, the poll with its
// movement and a conference standings snapshot. Everything here reads the world and never
// changes it. A view with nothing real to show returns null so Home can leave it out.
import * as E from './engine';
import * as PS from './postseason';
import * as DM from './det-math';

export type HubSide = { name: string; rank?: number; score?: number };
export type HubGame = {
  id: string;
  week: number;
  /** Bowl or title game name; empty for a regular-season game. */
  label: string;
  away: HubSide;
  home: HubSide;
  neutral: boolean;
  winner: string | null;
  /** The user's school plays in it (always false for a commissioner). */
  mine: boolean;
  /** Played, and the loser was ranked well ahead of the winner. */
  upset: boolean;
};
export type HubSlate = { label: string; games: HubGame[] };
/** Who a quick view is about: the whole country, or one conference's members. */
export type HubScope = { teams?: string[] };

type Raw = {
  id: string;
  week: number;
  home: string;
  away: string;
  winner: string | null;
  homeScore?: number;
  awayScore?: number;
  neutral?: boolean;
  name?: string;
  kind: 'regular' | 'championship' | 'bowl';
};

const IN_SEASON = ['regular', 'early', 'championship', 'playoff'];

function slate(w: E.World): Raw[] {
  const ps = PS.postseasonOf(w);
  return [
    ...w.season.games.map((g) => ({ ...g, kind: 'regular' as const })),
    ...(ps?.titleGames || []),
    ...(ps?.bowls || []),
  ].map((g) => ({
    id: g.id,
    week: g.week,
    home: g.home,
    away: g.away,
    winner: g.winner,
    homeScore: g.homeScore,
    awayScore: g.awayScore,
    neutral: !!g.neutral,
    name: 'name' in g ? g.name : undefined,
    kind: g.kind === 'championship' || g.kind === 'bowl' ? g.kind : 'regular',
  }));
}

/** Poll ranks going into `week`: the latest poll released after an earlier week. */
function ranksBefore(w: E.World, week: number) {
  const polls = PS.rankingsOf(w)?.polls || [],
    before = polls.filter((p) => p.week < week);
  const poll = before.length ? before[before.length - 1] : PS.preseasonPoll(w);
  return new Map(poll.teams.map((t, i) => [t, i + 1]));
}

function inScope(g: Raw, scope: HubScope) {
  return !scope.teams || scope.teams.includes(g.home) || scope.teams.includes(g.away);
}

function toHub(w: E.World, g: Raw, ranks: Map<string, number>): HubGame {
  const ar = ranks.get(g.away),
    hr = ranks.get(g.home),
    loser = g.winner ? (g.winner === g.home ? g.away : g.home) : null,
    lr = loser ? ranks.get(loser) : undefined,
    wr = g.winner ? ranks.get(g.winner) : undefined;
  return {
    id: g.id,
    week: g.week,
    label: g.name || '',
    away: { name: g.away, rank: ar, score: g.winner ? g.awayScore : undefined },
    home: { name: g.home, rank: hr, score: g.winner ? g.homeScore : undefined },
    neutral: !!g.neutral,
    winner: g.winner,
    mine: !w.commissioner && (g.home === w.user || g.away === w.user),
    upset: !!lr && (!wr || wr > lr + 3),
  };
}

/** How much a game matters at a glance: ranked teams first, then program strength. */
function interest(w: E.World, g: HubGame) {
  const r = (s: HubSide) => (s.rank ? 30 - s.rank : 0);
  return r(g.away) + r(g.home) + (E.power(w, g.away.name) + E.power(w, g.home.name)) / 20;
}

function weekLabel(g: Raw) {
  return g.kind === 'bowl'
    ? 'Bowl season'
    : g.kind === 'championship'
      ? 'Championship week'
      : 'Week ' + g.week;
}

/**
 * The biggest games still to play this week, by poll rank and program strength. The user's own
 * game is left out because Home shows it on its own. Null outside the season or when nothing is
 * left to play.
 */
export function topGames(w: E.World, scope: HubScope = {}, limit = 5): HubSlate | null {
  if (!IN_SEASON.includes(w.phase)) return null;
  const open = slate(w).filter((g) => !g.winner && inScope(g, scope));
  const week =
    w.phase === 'regular'
      ? open.filter((g) => g.kind === 'regular' && g.week === w.week)
      : open.filter((g) => g.kind !== 'regular');
  if (!week.length) return null;
  const first = Math.min(...week.map((g) => g.week)),
    now = week.filter((g) => g.week === first),
    ranks = ranksBefore(w, first + 1),
    games = now
      .map((g) => toHub(w, g, ranks))
      .filter((g) => !g.mine)
      .sort((a, b) => interest(w, b) - interest(w, a) || DM.byText(a.id, b.id))
      .slice(0, limit);
  return games.length ? { label: weekLabel(now[0]), games } : null;
}

export type PollRow = { name: string; rank: number; record: string; move: number | null };
/**
 * The latest media poll's top `limit`, each with its record and movement since the poll before
 * (null when new to the poll or when this is the first poll). `extra` holds rows outside the top
 * that the reader cares about: their own school, or a commissioner's ranked members.
 */
export function pollBoard(w: E.World, scope: HubScope = {}, limit = 10) {
  const polls = PS.rankingsOf(w)?.polls || [],
    poll = PS.latestPoll(w),
    prev = polls.length >= 2 ? polls[polls.length - 2] : null,
    before = prev ? new Map(prev.teams.map((t, i) => [t, i + 1])) : null;
  const row = (name: string, i: number): PollRow => {
    const r = PS.record(w, name),
      was = before?.get(name);
    return {
      name,
      rank: i + 1,
      record: r.wins + r.losses ? r.wins + '–' + r.losses : '',
      move: before ? (was ? was - (i + 1) : null) : null,
    };
  };
  const wanted = scope.teams || (w.commissioner ? [] : [w.user]);
  return {
    label: poll.label,
    rows: poll.teams.slice(0, limit).map(row),
    extra: poll.teams
      .map((t, i) => [t, i] as const)
      .filter(([t, i]) => i >= limit && wanted.includes(t))
      .map(([t, i]) => row(t, i)),
  };
}

export type StandingRow = { name: string; conf: string; overall: string; mine: boolean };
/**
 * A conference's standings, in standings order. Null until the conference has played a league
 * game, so the early weeks never show a column of zeros.
 */
export function standingsSnapshot(w: E.World, conferenceId: string) {
  const rows = E.conferenceStandings(w, conferenceId);
  if (!rows.some((r) => r.cw + r.cl > 0)) return null;
  const c = w.conferences.find((x) => x.id === conferenceId);
  return {
    name: c?.name || rows[0].conference,
    rows: rows.map(
      (r): StandingRow => ({
        name: r.team,
        conf: r.cw + '–' + r.cl,
        overall: r.w + '–' + r.l,
        mine: !w.commissioner && r.team === w.user,
      }),
    ),
  };
}
