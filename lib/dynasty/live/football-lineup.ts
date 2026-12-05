import type { Match } from '../football';
import { byDepthPreference } from '../schemes';

export type FootballDepth = NonNullable<Match['teams'][string]['plan']['depth']>;

type DepthPlayer = { id: string; ability: number; position: string };

export function footballQuickOrder<T extends DepthPlayer>(
  roster: readonly T[],
  position: string,
  depth?: FootballDepth,
): T[] {
  return roster
    .filter((p) => p.position === position)
    .sort(byDepthPreference(depth?.[position] ?? []));
}

/** Moving a player to an occupied depth slot swaps the players in those slots. */
export function moveFootballQuickPlayer(
  roster: readonly DepthPlayer[],
  position: string,
  depth: FootballDepth | undefined,
  player: string,
  rank: number,
): FootballDepth | undefined {
  const order = footballQuickOrder(roster, position, depth).map((p) => p.id);
  const from = order.indexOf(player);
  if (!Number.isInteger(rank) || rank < 0 || rank >= order.length || from < 0 || from === rank)
    return depth;
  [order[rank], order[from]] = [order[from], order[rank]];
  return { ...depth, [position]: order };
}

/** A pregame edit belongs to the local coach and is read from the first snap onward. */
export function applyFootballQuickDepth(match: Match, depth?: FootballDepth) {
  if (!depth || match.id !== 'quick' || match.events.length || match.phase !== 'kickoff') return;
  match.teams[match.user].plan.depth = structuredClone(depth);
}
