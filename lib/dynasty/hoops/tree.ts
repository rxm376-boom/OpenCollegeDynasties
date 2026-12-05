// The school tree for schools whose basketball keeps its own books (football off, or a
// basketball-only school). Same shape as football's tree: five branches, three tiers, one of two
// nodes per tier, each bought from department cash at a share of the program's yearly basketball
// revenue. Every effect is bounded and touches only basketball.
import type { Hoops, HSchoolState } from './types';
import type { Branch, SchoolTree } from '../school-tree';
import { BRANCHES, TIER_SHARES, tierPrice } from '../school-tree';
import { schoolFact } from './data';

export type HoopsNode = {
  key: string;
  branch: Branch;
  tier: 1 | 2 | 3;
  label: string;
  effect: string;
};
export { BRANCHES, TIER_SHARES };

export const HOOPS_NODES: HoopsNode[] = [
  {
    key: 'h-design-build',
    branch: 'facilities',
    tier: 1,
    label: 'Design-build office',
    effect: 'Arena and practice projects open a season sooner.',
  },
  {
    key: 'h-lean-upkeep',
    branch: 'facilities',
    tier: 1,
    label: 'Efficient operations',
    effect: 'Practice facility upkeep costs 30% less.',
  },
  {
    key: 'h-sports-science',
    branch: 'facilities',
    tier: 2,
    label: 'Sports science lab',
    effect: 'The practice facility adds 50% more player development.',
  },
  {
    key: 'h-premium-seating',
    branch: 'facilities',
    tier: 2,
    label: 'Courtside seating',
    effect: 'Basketball revenue rises 4%.',
  },
  {
    key: 'h-capital-campaign',
    branch: 'facilities',
    tier: 3,
    label: 'Capital campaign',
    effect: 'Arena and practice projects cost 20% less.',
  },
  {
    key: 'h-landmark-venue',
    branch: 'facilities',
    tier: 3,
    label: 'Landmark arena',
    effect: 'Official visits land harder, as if your arena held 4,000 more.',
  },
  {
    key: 'h-academic-advising',
    branch: 'academics',
    tier: 1,
    label: 'Academic advising',
    effect: 'High school recruits rate you slightly higher.',
  },
  {
    key: 'h-alumni-relations',
    branch: 'academics',
    tier: 1,
    label: 'Alumni relations',
    effect: 'Basketball revenue rises 3%.',
  },
  {
    key: 'h-degree-completion',
    branch: 'academics',
    tier: 2,
    label: 'Degree completion',
    effect: 'A quarter fewer of your players enter the portal.',
  },
  {
    key: 'h-alumni-network',
    branch: 'academics',
    tier: 2,
    label: 'Alumni network',
    effect: 'Fan support grows by a point every season.',
  },
  {
    key: 'h-scholar-athletes',
    branch: 'academics',
    tier: 3,
    label: 'Scholar-athlete program',
    effect: 'Every high school recruit rates you higher.',
  },
  {
    key: 'h-endowment',
    branch: 'academics',
    tier: 3,
    label: 'Athletics endowment',
    effect: 'Returns 8% of its price to department cash every season.',
  },
  {
    key: 'h-digital-studio',
    branch: 'brand',
    tier: 1,
    label: 'Digital studio',
    effect: 'Fan support grows 50% faster after good seasons.',
  },
  {
    key: 'h-sponsor-sales',
    branch: 'brand',
    tier: 1,
    label: 'Sponsor sales',
    effect: 'Basketball revenue rises 4%.',
  },
  {
    key: 'h-national-campaign',
    branch: 'brand',
    tier: 2,
    label: 'National campaign',
    effect: 'TV money rises 10%.',
  },
  {
    key: 'h-fan-engagement',
    branch: 'brand',
    tier: 2,
    label: 'Fan engagement',
    effect: 'Fan support falls 35% more slowly in bad seasons.',
  },
  {
    key: 'h-audience-analytics',
    branch: 'brand',
    tier: 3,
    label: 'Audience analytics',
    effect: 'Tournament unit payouts rise 10%.',
  },
  {
    key: 'h-flagship-partner',
    branch: 'brand',
    tier: 3,
    label: 'Flagship partner',
    effect: 'Basketball revenue rises a further 5%.',
  },
  {
    key: 'h-donor-collective',
    branch: 'collective',
    tier: 1,
    label: 'Donor collective',
    effect: 'Adds about a third of its price a season to department cash, scaled by fan support.',
  },
  {
    key: 'h-retention-fund',
    branch: 'collective',
    tier: 1,
    label: 'Retention fund',
    effect: 'Retention pitches count 20% more.',
  },
  {
    key: 'h-portal-network',
    branch: 'collective',
    tier: 2,
    label: 'Portal network',
    effect: 'Transfer targets rate you higher.',
  },
  {
    key: 'h-booster-match',
    branch: 'collective',
    tier: 2,
    label: 'Booster match',
    effect: 'Recruits value your NIL offers as if they were 15% larger.',
  },
  {
    key: 'h-collective-expansion',
    branch: 'collective',
    tier: 3,
    label: 'Collective expansion',
    effect: 'Adds a fifth of its price a season to department cash, scaled by fan support.',
  },
  {
    key: 'h-promise-keepers',
    branch: 'collective',
    tier: 3,
    label: 'Player relations',
    effect: 'A broken promise costs you half as much with recruits.',
  },
  {
    key: 'h-league-office',
    branch: 'influence',
    tier: 1,
    label: 'Visit coordinators',
    effect: 'Host two more prospects at your showcase.',
  },
  {
    key: 'h-media-committee',
    branch: 'influence',
    tier: 1,
    label: 'Media committee seat',
    effect: 'TV money rises 10%.',
  },
  {
    key: 'h-scheduling-office',
    branch: 'influence',
    tier: 2,
    label: 'Scheduling office',
    effect: 'Basketball revenue rises 3% from a better home slate.',
  },
  {
    key: 'h-regional-pull',
    branch: 'influence',
    tier: 2,
    label: 'Regional pull',
    effect: 'Recruits from your home region rate you higher.',
  },
  {
    key: 'h-tv-negotiator',
    branch: 'influence',
    tier: 3,
    label: 'TV negotiator',
    effect: 'TV money rises a further 5%.',
  },
  {
    key: 'h-conference-agenda',
    branch: 'influence',
    tier: 2,
    label: 'Conference agenda',
    effect:
      'You put items to your conference’s vote: conference game counts and the tournament field.',
  },
  {
    key: 'h-units-share',
    branch: 'influence',
    tier: 3,
    label: 'Tournament revenue share',
    effect: 'Tournament unit payouts rise 10%.',
  },
  {
    key: 'h-conference-rep',
    branch: 'influence',
    tier: 3,
    label: 'Conference representative',
    effect:
      'You cast your conference’s league committee vote on basketball rules, and file your own Selection Day ballot.',
  },
];
const byKey = new Map(HOOPS_NODES.map((n) => [n.key, n]));
export const nodeOf = (key: string) => byKey.get(key);

const stateOf = (h: Hoops | undefined, school: string) => h?.schools.find((x) => x.name === school);
/** Schools with a basketball tree are those keeping their own books. */
export const treeOf = (st: HSchoolState): SchoolTree => (st.tree ??= { nodes: [], paid: {} });
/** The yearly basketball revenue tree prices are a share of: the program's real figure. */
export const budgetOf = (school: string) => schoolFact(school)?.eada?.mbb?.[0] || 2_000_000;
export const tierCost = (school: string, tier: number) => tierPrice(budgetOf(school), tier);
export const cost = (school: string, key: string) => tierCost(school, nodeOf(key)?.tier ?? 1);
export function has(h: Hoops | undefined, school: string, key: string) {
  const st = stateOf(h, school);
  return !!st?.tree?.nodes.includes(key) || !!st?.linked?.includes(key);
}
/** With football on, the school's football tree pays off for basketball too: each football node
 * that has a basketball twin counts as unlocked for basketball. */
export function linkFootball(st: HSchoolState, footballNodes: string[]) {
  const linked = footballNodes.map((k) => 'h-' + k).filter((k) => byKey.has(k));
  if (linked.length) st.linked = linked;
  else delete st.linked;
}
const pick = (h: Hoops | undefined, school: string, list: [string, number][]) =>
  list.reduce((n, [k, v]) => n + (has(h, school, k) ? v : 0), 0);

// ---- Effects ------------------------------------------------------------------------------------
export const revenueBoost = (h: Hoops | undefined, t: string) =>
  1 +
  pick(h, t, [
    ['h-premium-seating', 0.04],
    ['h-alumni-relations', 0.03],
    ['h-sponsor-sales', 0.04],
    ['h-flagship-partner', 0.05],
    ['h-scheduling-office', 0.03],
  ]);
export const tvBoost = (h: Hoops | undefined, t: string) =>
  1 +
  pick(h, t, [
    ['h-national-campaign', 0.1],
    ['h-media-committee', 0.1],
    ['h-tv-negotiator', 0.05],
  ]);
export const unitsBoost = (h: Hoops | undefined, t: string) =>
  1 +
  pick(h, t, [
    ['h-audience-analytics', 0.1],
    ['h-units-share', 0.1],
  ]);
export const upkeepFactor = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-lean-upkeep') ? 0.7 : 1;
export const practiceFactor = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-sports-science') ? 1.5 : 1;
export const projectCostFactor = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-capital-campaign') ? 0.8 : 1;
export const projectSooner = (h: Hoops | undefined, t: string) => has(h, t, 'h-design-build');
export const arenaBonus = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-landmark-venue') ? 4000 : 0;
export const visitBonus = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-league-office') ? 2 : 0;
/** Fit added for high school recruits and for transfers. */
export const recruitFit = (h: Hoops | undefined, t: string) =>
  pick(h, t, [
    ['h-academic-advising', 0.015],
    ['h-scholar-athletes', 0.025],
  ]);
export const transferFit = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-portal-network') ? 0.025 : 0;
export const regionFit = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-regional-pull') ? 0.025 : 0;
export const offerFactor = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-booster-match') ? 1.15 : 1;
export const portalFactor = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-degree-completion') ? 0.75 : 1;
export const retainBoost = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-retention-fund') ? 1.2 : 1;
export const trustFactor = (h: Hoops | undefined, t: string) =>
  has(h, t, 'h-promise-keepers') ? 0.5 : 1;
/** Fan support change after a season, shaped by the brand and academics nodes. */
export function fanChange(h: Hoops | undefined, t: string, change: number) {
  let c = change;
  if (c > 0 && has(h, t, 'h-digital-studio')) c *= 1.5;
  if (c < 0 && has(h, t, 'h-fan-engagement')) c *= 0.65;
  return c + (has(h, t, 'h-alumni-network') ? 1 : 0);
}
/** Share of a node's price it adds to department cash each season, in percent (collectives
 * before fan support). */
const RETURNS: [string, number][] = [
  ['h-donor-collective', 35],
  ['h-collective-expansion', 20],
];
const ENDOWMENT_RETURN = 8;
/** Department cash the collective and endowment nodes add each season. */
export function seasonIncome(h: Hoops | undefined, t: string, fans: number) {
  const paid = stateOf(h, t)?.tree?.paid;
  if (!paid) return 0;
  const scaled =
    RETURNS.reduce((n, [k, pct]) => n + (has(h, t, k) ? ((paid[k] ?? 0) * pct) / 100 : 0), 0) *
    Math.max(0.5, Math.min(1.4, fans / 70));
  const endowment = has(h, t, 'h-endowment')
    ? ((paid['h-endowment'] ?? 0) * ENDOWMENT_RETURN) / 100
    : 0;
  return Math.round((scaled + endowment) / 5000) * 5000;
}

// ---- Buying --------------------------------------------------------------------------------------
function held(st: HSchoolState, branch: Branch, tier: number) {
  return treeOf(st).nodes.find((k) => {
    const n = nodeOf(k);
    return n && n.branch === branch && n.tier === tier;
  });
}
export function blocked(st: HSchoolState, key: string) {
  const n = nodeOf(key);
  if (!n) return 'Choose a listed school tree node.';
  const t = treeOf(st);
  if (t.nodes.includes(key)) return 'Already unlocked.';
  if (held(st, n.branch, n.tier)) return 'You already chose the other node in this tier.';
  if (n.tier > 1 && !held(st, n.branch, n.tier - 1))
    return 'Unlock a tier ' + (n.tier - 1) + ' node first.';
  if ((st.cash ?? 0) < cost(st.name, key)) return 'Not enough department funds.';
  return null;
}
/** Unlocks a node and charges its price to department cash. */
export function buy(st: HSchoolState, key: string, year: number) {
  const reason = blocked(st, key);
  if (reason) throw Error(reason);
  const t = treeOf(st),
    price = cost(st.name, key);
  t.nodes.push(key);
  t.paid[key] = price;
  st.cash = (st.cash ?? 0) - price;
  st.ledger = [{ year, label: nodeOf(key)!.label, amount: -price }, ...(st.ledger || [])].slice(
    0,
    40,
  );
  return price;
}
/**
 * Staff spend for a delegated program: the cheapest open tier, branches in a fixed order, from
 * cash above a reserve of a quarter of the program's yearly revenue.
 */
export function autoSpend(st: HSchoolState, year: number) {
  const reserve = budgetOf(st.name) / 4;
  for (let guard = 0; guard < 15; guard++) {
    const open = BRANCHES.map((b) => {
      const tier = [1, 2, 3].find((x) => !held(st, b.key, x));
      return tier ? HOOPS_NODES.find((n) => n.branch === b.key && n.tier === tier)! : null;
    })
      .filter((n): n is HoopsNode => !!n)
      .sort((a, b) => a.tier - b.tier);
    const next = open.find((n) => !blocked(st, n.key));
    if (!next || (st.cash ?? 0) - cost(st.name, next.key) < reserve) return;
    buy(st, next.key, year);
  }
}
