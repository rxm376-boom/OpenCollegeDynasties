import type { Match, Athlete } from './football';
import { seeded } from './engine';
import { rivalryRatingGap } from './grades';
import * as DM from './det-math';
const cache = new WeakMap<Match, { seed: string; adjust: Record<string, number> }>();
const offense = new Set(['QB', 'RB', 'WR', 'TE', 'OL']);
/** Diminishing returns for stacking an entire roster's skill advantage. Individual role differences remain. */
export function matchupEdge(delta: number) {
  const a = Math.abs(delta),
    anchors = [
      [0, 0],
      [4, 4],
      [12, 9],
      [24, 11],
      [38, 12],
      [60, 13],
    ];
  let edge = 13 + (a - 60) * 0.05;
  for (let i = 1; i < anchors.length; i++) {
    const [x, y] = anchors[i],
      [px, py] = anchors[i - 1];
    if (a <= x) {
      edge = py + ((y - py) * (a - px)) / (x - px);
      break;
    }
  }
  return Math.sign(delta) * edge;
}
const normal = (r: () => number) =>
  Math.max(
    -2.5,
    Math.min(2.5, Math.sqrt(-2 * DM.log(Math.max(0.0001, r()))) * DM.cos(2 * Math.PI * r())),
  );
export function executionAdjustment(m: Match, p: Athlete) {
  if (p.position === 'K' || p.position === 'P') return 0;
  let found = cache.get(m);
  if (!found || found.seed !== m.seed) {
    const values: Record<string, number> = {},
      adjust: Record<string, number> = {};
    for (const s of [m.home, m.away])
      for (const unit of ['offense', 'defense']) {
        const ps = m.teams[s].players.filter(
          (x) =>
            (offense.has(x.position) ? 'offense' : 'defense') === unit &&
            x.position !== 'K' &&
            x.position !== 'P',
        );
        values[s + unit] = ps.length ? ps.reduce((n, x) => n + x.ability, 0) / ps.length : 22;
      }
    for (const [s, role] of [
      [m.home, 'home'],
      [m.away, 'away'],
    ]) {
      const r = seeded(m.seed + ':execution:' + role),
        day = normal(r) * 1.5;
      for (const unit of ['offense', 'defense']) {
        const opponent = s === m.home ? m.away : m.home,
          other = unit === 'offense' ? 'defense' : 'offense',
          gap = values[s + unit] - values[opponent + other];
        adjust[s + unit] =
          (matchupEdge(m.rivalry ? rivalryRatingGap(gap) : gap) - gap) / 2 + day + normal(r) * 2;
      }
    }
    for (const s of [m.home, m.away])
      for (const player of m.teams[s].players)
        adjust[player.id] = adjust[s + (offense.has(player.position) ? 'offense' : 'defense')];
    found = { seed: m.seed, adjust };
    cache.set(m, found);
  }
  return found.adjust[p.id] || 0;
}
