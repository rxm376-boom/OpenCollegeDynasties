import type { Match } from './football';
import { byDepthPreference } from './schemes';

/** Starting spots at each position in a football lineup. */
const STARTERS: Record<string, number> = {
  QB: 1,
  RB: 1,
  WR: 3,
  TE: 1,
  OL: 5,
  DL: 4,
  LB: 3,
  CB: 2,
  S: 2,
  K: 1,
  P: 1,
};

/**
 * Players who appeared in a finished game, for the four-game redshirt rule: starters, the first
 * reserve at each spot (kickers and punters only when they start) and anyone with a stat line.
 */
export function appearances(m: Match, school: string) {
  const ids = new Set(
      Object.values(m.stats)
        .filter((l) => l[3] === school && l[4].some(Boolean))
        .map((l) => l[0]),
    ),
    team = m.teams[school];
  for (const [pos, n] of Object.entries(STARTERS)) {
    const prefs = team.plan.depth?.[pos] || [];
    team.players
      .filter((p) => p.position === pos)
      .sort(byDepthPreference(prefs))
      .slice(0, pos === 'K' || pos === 'P' ? n : n * 2)
      .forEach((p) => ids.add(p.id));
  }
  return ids;
}
