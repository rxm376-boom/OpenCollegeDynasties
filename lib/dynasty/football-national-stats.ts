import { boxTotals, bracket, type World } from './engine';
import { bracket as fcsBracket } from './fcs';
import { postseasonOf } from './postseason';
import { add, emptyStats, type GameBox, type Vector } from './statistics';

type Result = {
  home: string;
  away: string;
  winner: string;
  homeScore?: number;
  awayScore?: number;
  box?: GameBox;
};
export type FootballSeasonTeam = {
  school: string;
  games: number;
  wins: number;
  losses: number;
  scoredGames: number;
  boxedGames: number;
  pointsFor: number;
  pointsAgainst: number;
  totals: Vector;
  allowed: Vector;
};

/** Older saves can carry a result without a box, including a playoff pick with no final score. */
export function footballSeasonResults(w: World): Result[] {
  const results = new Map<string, Result>();
  for (const box of Object.values(w.statistics?.boxes ?? {})) {
    if (box.year !== w.year) continue;
    const { home, away, homeScore, awayScore } = box;
    results.set(box.id, {
      home,
      away,
      homeScore,
      awayScore,
      winner: homeScore > awayScore ? home : away,
      box,
    });
  }
  function record(
    id: string,
    home: string,
    away: string,
    winner: string | null,
    homeScore?: number,
    awayScore?: number,
  ) {
    if (!winner) return;
    const prior = results.get(id);
    const box = prior?.box;
    const same = box?.home === home && box.away === away;
    const reversed = box?.home === away && box.away === home;
    results.set(id, {
      home,
      away,
      winner,
      homeScore: homeScore ?? (same ? box.homeScore : reversed ? box.awayScore : undefined),
      awayScore: awayScore ?? (same ? box.awayScore : reversed ? box.homeScore : undefined),
      box: same || reversed ? box : undefined,
    });
  }
  const post = postseasonOf(w);
  for (const g of [
    ...w.season.games,
    ...(post?.titleGames ?? []),
    ...(post?.bowls ?? []),
    ...(w.fcs?.celebration ? [w.fcs.celebration] : []),
  ]) {
    record(g.id, g.home, g.away, g.winner, g.homeScore, g.awayScore);
  }
  for (const [prefix, rounds] of [
    ['playoff:', w.field.length ? bracket(w).rounds : []],
    ['fcs:', w.fcs?.field.length ? fcsBracket(w).rounds : []],
  ] as const) {
    for (const round of rounds)
      for (const g of round) {
        if (!g.bye && g.a && g.b && g.winner) record(prefix + g.id, g.a, g.b, g.winner);
      }
  }
  return [...results.values()];
}

/** Both sides of each final count once. A box also contributes its unassigned production. */
export function footballSeasonTeams(results: Result[]): FootballSeasonTeam[] {
  const teams = new Map<string, FootballSeasonTeam>();
  function side(school: string) {
    let team = teams.get(school);
    if (!team) {
      team = {
        school,
        games: 0,
        wins: 0,
        losses: 0,
        scoredGames: 0,
        boxedGames: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        totals: emptyStats(),
        allowed: emptyStats(),
      };
      teams.set(school, team);
    }
    return team;
  }
  for (const g of results) {
    const home = side(g.home),
      away = side(g.away);
    home.games++;
    away.games++;
    if (g.winner === g.home) {
      home.wins++;
      away.losses++;
    } else {
      away.wins++;
      home.losses++;
    }
    if (g.homeScore !== undefined && g.awayScore !== undefined) {
      home.scoredGames++;
      away.scoredGames++;
      home.pointsFor += g.homeScore;
      away.pointsAgainst += g.homeScore;
      away.pointsFor += g.awayScore;
      home.pointsAgainst += g.awayScore;
    }
    if (g.box) {
      const h = boxTotals(g.box, g.home),
        a = boxTotals(g.box, g.away);
      home.boxedGames++;
      away.boxedGames++;
      add(home.totals, h);
      add(away.allowed, h);
      add(away.totals, a);
      add(home.allowed, a);
    }
  }
  return [...teams.values()];
}
