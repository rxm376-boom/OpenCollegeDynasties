import { played } from './rankings';
import * as T from './types';

export type BasketballSeasonRow = {
  id: string;
  school: string;
  player?: string;
  pos?: T.Pos;
  games: number;
  points: number;
  allowed?: number;
  wins?: number;
  line: number[] | null;
};

function seasonPlayers(s: T.HSportState) {
  // Older games could round a reserve down to zero minutes and miss an appearance
  // even when he was credited with a free throw or rebound. Keep those totals.
  return [...s.players, ...(s.departedStats ?? [])].filter((p) =>
    p.st.some((value) => value !== 0),
  );
}

export function nationalPlayerStats(s: T.HSportState): BasketballSeasonRow[] {
  return seasonPlayers(s).map((p) => ({
    id: JSON.stringify([p.school, p.id]),
    player: p.name,
    pos: p.pos,
    school: p.school,
    games: p.st[T.GP],
    points: p.st[T.PTS],
    line: p.st,
  }));
}

function addLine(to: number[], from: number[]) {
  for (let i = 0; i < T.LINE_LENGTH; i++) to[i] += from[i] ?? 0;
}

/** Final scores are kept for every school. Player totals also cover simulated CPU games whose
 * boxes were discarded. Box-only credits (for instance a shot-clock turnover) belong to the team. */
export function nationalTeamStats(s: T.HSportState): BasketballSeasonRow[] {
  const schools = new Map<
    string,
    { games: number; points: number; allowed: number; wins: number; line: number[] }
  >();
  for (const game of s.games) {
    if (!played(game)) continue;
    const sides = [
      [game.h, game.hs!, game.as!],
      [game.a, game.as!, game.hs!],
    ] as const;
    for (const [name, us, them] of sides) {
      let school = schools.get(name);
      if (!school) {
        school = { games: 0, points: 0, allowed: 0, wins: 0, line: Array(T.LINE_LENGTH).fill(0) };
        schools.set(name, school);
      }
      school.games++;
      school.points += us;
      school.allowed += them;
      if (us > them) school.wins++;
    }
  }
  for (const p of seasonPlayers(s)) {
    const team = schools.get(p.school);
    if (team) addLine(team.line, p.st);
  }
  for (const box of s.boxes) {
    const g = s.games[box.game];
    if (!g || !played(g) || g.box !== box.id) continue;
    const home = schools.get(g.h),
      away = schools.get(g.a);
    if (home && box.team?.[0]) addLine(home.line, box.team[0]);
    if (away && box.team?.[1]) addLine(away.line, box.team[1]);
  }
  return Array.from(schools, ([school, row]) => ({
    ...row,
    id: school,
    school,
    // A real-life drop-in may have the final score but no box. Five recorded starts per
    // completed game distinguishes a complete season line from a partial one.
    line: row.line[T.GS] === 5 * row.games ? row.line : null,
  }));
}
