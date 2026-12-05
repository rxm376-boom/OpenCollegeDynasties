// School trees: long-term progression for the school itself, bought with the athletic budget.
// Five branches of three tiers; in each tier the school picks one node (of two, or of three in
// Conference influence's upper tiers). A node is an office, program or partnership the school
// funds once; its price is a share of the school's own yearly operating budget, so a node costs
// a Power program and a Group of Five program the same share of what they spend. Every effect is
// bounded.
import * as OFFICE from './office';
import * as TR from './treasury';
import * as M from './management';
import type { World, School } from './engine';
import { power, schoolOf, staffRuns } from './engine';

export type Branch = 'facilities' | 'academics' | 'brand' | 'collective' | 'influence';
export type TreeNode = {
  key: string;
  branch: Branch;
  tier: 1 | 2 | 3;
  label: string;
  effect: string;
};
export type SchoolTree = {
  nodes: string[];
  /** What the school paid for each node it holds, for the half refund when a pick changes. */
  paid: Record<string, number>;
};

export const BRANCHES: { key: Branch; label: string; detail: string }[] = [
  {
    key: 'facilities',
    label: 'Facilities',
    detail: 'Build faster and cheaper, and get more from the venues you have.',
  },
  {
    key: 'academics',
    label: 'Academics',
    detail: 'A slower, steadier path: retention, alumni and academic-first recruits.',
  },
  {
    key: 'brand',
    label: 'Brand & media',
    detail: 'Audience growth, TV value and sponsorship. Pays most under audience-based payouts.',
  },
  {
    key: 'collective',
    label: 'NIL collective',
    detail: 'Donor money for player pay and pull in the portal. Most sensitive to fan support.',
  },
  {
    key: 'influence',
    label: 'Conference influence',
    detail: 'A voice in realignment, payouts and scheduling. Helps the conference you are in.',
  },
];
/** A node's price as a share of the school's yearly operating budget, by tier (in percent). */
export const TIER_SHARES = [0, 6, 14, 25];
/** Prices round to this. */
const PRICE_STEP = 50000;
/** Share of what a collective node cost that donors add to player pay each season, in percent,
 * before fan support: the first pays back in about three seasons, the expansion in five. */
const COLLECTIVE_RETURN: Record<string, number> = {
  'donor-collective': 35,
  'collective-expansion': 20,
};

export const NODES: TreeNode[] = [
  // Facilities
  {
    key: 'design-build',
    branch: 'facilities',
    tier: 1,
    label: 'Design-build office',
    effect: 'Facility projects finish one season sooner.',
  },
  {
    key: 'lean-upkeep',
    branch: 'facilities',
    tier: 1,
    label: 'Efficient operations',
    effect: 'Stadium and facility upkeep costs 30% less.',
  },
  {
    key: 'sports-science',
    branch: 'facilities',
    tier: 2,
    label: 'Sports science lab',
    effect: 'Training projects add 50% more facilities and development.',
  },
  {
    key: 'premium-seating',
    branch: 'facilities',
    tier: 2,
    label: 'Premium seating',
    effect: 'Each fan spends $6 more on game day.',
  },
  {
    key: 'capital-campaign',
    branch: 'facilities',
    tier: 3,
    label: 'Capital campaign',
    effect: 'Facility projects cost 20% less.',
  },
  {
    key: 'landmark-venue',
    branch: 'facilities',
    tier: 3,
    label: 'Landmark venue',
    effect: 'Home ticket demand rises and facilities age half as fast.',
  },
  // Academics
  {
    key: 'academic-advising',
    branch: 'academics',
    tier: 1,
    label: 'Academic advising',
    effect: 'Recruits who value academics rate you up to 4 points higher.',
  },
  {
    key: 'alumni-relations',
    branch: 'academics',
    tier: 1,
    label: 'Alumni relations',
    effect: 'Donations rise 10%.',
  },
  {
    key: 'degree-completion',
    branch: 'academics',
    tier: 2,
    label: 'Degree completion',
    effect: 'Half as many players under contract leave for the portal.',
  },
  {
    key: 'alumni-network',
    branch: 'academics',
    tier: 2,
    label: 'Alumni network',
    effect: 'Your alumni base grows twice as fast, and donations rise 5%.',
  },
  {
    key: 'scholar-athletes',
    branch: 'academics',
    tier: 3,
    label: 'Scholar-athlete standard',
    effect: 'Every recruit scores your academics 10 points higher.',
  },
  {
    key: 'endowment',
    branch: 'academics',
    tier: 3,
    label: 'Athletics endowment',
    effect:
      'Half the price seeds the athletics endowment; donations rise 15% and no longer fall when fan support drops.',
  },
  // Brand & media
  {
    key: 'digital-studio',
    branch: 'brand',
    tier: 1,
    label: 'Digital content studio',
    effect: 'Market penetration and national appeal grow 50% faster.',
  },
  {
    key: 'sponsor-sales',
    branch: 'brand',
    tier: 1,
    label: 'Sponsorship sales team',
    effect: 'Sponsorship offers are 15% higher.',
  },
  {
    key: 'national-campaign',
    branch: 'brand',
    tier: 2,
    label: 'National brand campaign',
    effect: 'Your games draw 6% more TV viewers.',
  },
  {
    key: 'fan-engagement',
    branch: 'brand',
    tier: 2,
    label: 'Fan engagement',
    effect: 'Fan support falls 35% more slowly in bad seasons.',
  },
  {
    key: 'audience-analytics',
    branch: 'brand',
    tier: 3,
    label: 'Audience analytics',
    effect: 'Your audience counts 8% more in audience-weighted payouts.',
  },
  {
    key: 'flagship-partner',
    branch: 'brand',
    tier: 3,
    label: 'Flagship partner',
    effect: 'Sponsorship offers are a further 20% higher.',
  },
  // NIL collective
  {
    key: 'donor-collective',
    branch: 'collective',
    tier: 1,
    label: 'Donor collective',
    effect:
      'Adds about a third of its price a year to player pay, scaled by fan support. Donations fall 10%.',
  },
  {
    key: 'retention-fund',
    branch: 'collective',
    tier: 1,
    label: 'Retention fund',
    effect: 'Your own players rate your renewal offers 4 points higher.',
  },
  {
    key: 'portal-network',
    branch: 'collective',
    tier: 2,
    label: 'Portal network',
    effect: 'Transfer targets rate your offers 3 points higher.',
  },
  {
    key: 'booster-match',
    branch: 'collective',
    tier: 2,
    label: 'Booster match',
    effect: 'Recruits value your offers as if they were 15% larger.',
  },
  {
    key: 'collective-expansion',
    branch: 'collective',
    tier: 3,
    label: 'Collective expansion',
    effect: 'Adds a fifth of its price a year to player pay, scaled by fan support.',
  },
  {
    key: 'buyout-relief',
    branch: 'collective',
    tier: 3,
    label: 'Buyout insurance',
    effect: 'Releasing a player under contract costs half the buyout.',
  },
  // Conference influence
  {
    key: 'league-office',
    branch: 'influence',
    tier: 1,
    label: 'League office ties',
    effect: 'Conferences rate your strategic fit 8 points higher in membership reviews.',
  },
  {
    key: 'media-committee',
    branch: 'influence',
    tier: 1,
    label: 'Media committee seat',
    effect: 'Your results count 8% more in performance-weighted payouts.',
  },
  {
    key: 'exit-terms',
    branch: 'influence',
    tier: 2,
    label: 'Negotiated exit terms',
    effect: 'Conference exit fees are halved.',
  },
  {
    key: 'marquee-weeks',
    branch: 'influence',
    tier: 2,
    label: 'Marquee scheduling',
    effect: 'Your home games are first in line for the best TV windows.',
  },
  {
    key: 'conference-agenda',
    branch: 'influence',
    tier: 2,
    label: 'Conference agenda',
    effect:
      'You put items to your conference’s vote: invitations, game counts, the TV deal and its payout split, in both sports.',
  },
  {
    key: 'rivalry-protection',
    branch: 'influence',
    tier: 3,
    label: 'Protected rivalries',
    effect: 'Rivalry games draw 10% more viewers and stronger ticket demand.',
  },
  {
    key: 'tv-negotiator',
    branch: 'influence',
    tier: 3,
    label: 'TV negotiating seat',
    effect: 'Your conference’s TV offers are 3% higher.',
  },
  {
    key: 'conference-rep',
    branch: 'influence',
    tier: 3,
    label: 'Conference representative',
    effect:
      'You cast your conference’s league committee vote in both sports, and file your own weekly top-25 ballot from midseason.',
  },
];
const byKey = new Map(NODES.map((n) => [n.key, n]));
export const node = (key: string) => byKey.get(key);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

const blank = (): SchoolTree => ({ nodes: [], paid: {} });
export function initializeTrees(w: World) {
  for (const s of w.schools) s.tree ??= blank();
}
export function treeOf(s: School): SchoolTree {
  return (s.tree ??= blank());
}
/** Whether a school has a node. Safe on any school, with or without a tree. */
export function has(w: World, name: string, key: string) {
  return !!schoolOf(w, name)?.tree?.nodes.includes(key) || OFFICE.serves(w, name, key);
}
/** The yearly operating budget tree prices are a share of. */
export const budgetOf = (w: World, name: string) => M.finance(w, name).recurring;
/** A tier's price for a school with this operating budget. */
export const tierPrice = (budget: number, tier: number) =>
  Math.max(PRICE_STEP, Math.round((budget * TIER_SHARES[tier]) / 100 / PRICE_STEP) * PRICE_STEP);
/** What a node costs the school now. */
export function price(w: World, name: string, key: string) {
  return tierPrice(budgetOf(w, name), node(key)?.tier ?? 1);
}
/** The node a school holds in a branch tier, if any. */
export function held(s: School, branch: Branch, tier: number) {
  return treeOf(s).nodes.find((k) => {
    const n = node(k)!;
    return n.branch === branch && n.tier === tier;
  });
}
/** Why a school cannot buy a node now, or null. */
export function blocked(w: World, name: string, key: string) {
  const n = node(key);
  if (!n) return 'Choose a listed school tree node.';
  const s = schoolOf(w, name),
    t = treeOf(s);
  if (t.nodes.includes(key)) return 'Already unlocked.';
  if (held(s, n.branch, n.tier)) return 'You already chose the other node in this tier.';
  if (n.tier > 1 && !held(s, n.branch, n.tier - 1))
    return 'Unlock a tier ' + (n.tier - 1) + ' node first.';
  if (s.cash < price(w, name, key)) return 'Not enough school funds.';
  return null;
}
/** Unlocks a node. Returns it and its price, which the caller charges to the school's ledger. */
export function buy(w: World, name: string, key: string) {
  const reason = blocked(w, name, key);
  if (reason) throw Error(reason);
  const s = schoolOf(w, name),
    t = treeOf(s),
    cost = price(w, name, key);
  t.nodes.push(key);
  t.paid[key] = cost;
  seed(s, key, cost);
  return { node: node(key)!, price: cost };
}
/** The endowment node puts half its price into the endowment, once per school. */
function seed(s: School, key: string, cost: number) {
  if (key !== 'endowment') return;
  const t = TR.treasuryOf(s);
  if (t.gifted) return;
  t.endowment += Math.round(cost / 2);
  t.gifted = true;
}
/** Nodes a refund of `key` would remove: it and every deeper node in its branch. */
export function refundSet(w: World, name: string, key: string) {
  const n = node(key);
  if (!n) return [];
  return treeOf(schoolOf(w, name)).nodes.filter((k) => {
    const m = node(k)!;
    return m.branch === n.branch && m.tier >= n.tier;
  });
}
/** Half of what the school paid for these nodes. */
export function refundValue(w: World, name: string, keys: string[]) {
  const paid = treeOf(schoolOf(w, name)).paid;
  return keys.reduce((n, k) => n + Math.round((paid[k] ?? 0) / 2), 0);
}
/**
 * Changing a pick is allowed only at the offseason review and returns half the money paid.
 * Returns the removed nodes and the refund, which the caller credits to the school's ledger.
 */
export function refund(w: World, name: string, key: string) {
  if (w.phase !== 'review') throw Error('Change school tree picks during the offseason review.');
  const t = treeOf(schoolOf(w, name));
  if (!t.nodes.includes(key)) throw Error('That node is not unlocked.');
  const keys = refundSet(w, name, key),
    amount = refundValue(w, name, keys);
  t.nodes = t.nodes.filter((k) => !keys.includes(k));
  for (const k of keys) delete t.paid[k];
  return { keys, amount };
}

const PREFERENCES: Record<string, Branch[]> = {
  contender: ['brand', 'collective', 'facilities', 'influence', 'academics'],
  builder: ['facilities', 'academics', 'collective', 'brand', 'influence'],
  value: ['academics', 'influence', 'facilities', 'brand', 'collective'],
};
/** Nodes that pay for themselves in money; the rest make the program better on the field. */
const MONEY_NODES = new Set([
  'lean-upkeep',
  'premium-seating',
  'landmark-venue',
  'alumni-relations',
  'alumni-network',
  'endowment',
  'sponsor-sales',
  'national-campaign',
  'flagship-partner',
  'audience-analytics',
  'donor-collective',
  'collective-expansion',
  'media-committee',
  'marquee-weeks',
  'tv-negotiator',
  'rivalry-protection',
]);
/** How much a school needs a branch (0–20): its weakest areas first. */
function branchNeed(w: World, s: School, branch: Branch) {
  const a = s.attributes,
    short = (v: number | undefined) => clamp(70 - (v ?? 60), 0, 30) * (2 / 3);
  switch (branch) {
    case 'facilities':
      return short(a.facilities);
    case 'academics':
      return short(a.academics);
    case 'brand':
      return short(s.audience?.fanSupport ?? a.appeal);
    case 'collective':
      // a team below the program's own standard needs player money most
      return clamp((a.tradition ?? a.appeal) - power(w, s.name), 0, 20);
    case 'influence':
      return 0;
  }
}
/**
 * The next node a CPU school wants. Each open branch is weighed by the school's strategy and by
 * what it lacks (its weakest areas first), and cheaper tiers come before dearer ones. Within a
 * tier a school short of cash takes the node that earns money, otherwise the one that makes the
 * team better.
 */
export function cpuNext(w: World, s: School) {
  const order = PREFERENCES[s.program?.style || 'builder'],
    tight = s.cash < budgetOf(w, s.name) * 0.25;
  let best: { score: number; branch: Branch; tier: number } | null = null;
  order.forEach((branch, i) => {
    const tier = [1, 2, 3].find((t) => !held(s, branch, t));
    if (!tier) return;
    const score = (order.length - i) * 4 + branchNeed(w, s, branch) - tier * 3;
    if (!best || score > best.score) best = { score, branch, tier };
  });
  if (!best) return null;
  const { branch, tier } = best as { branch: Branch; tier: number },
    options = NODES.filter((n) => n.branch === branch && n.tier === tier);
  return options.find((n) => MONEY_NODES.has(n.key) === tight) ?? options[0];
}
/**
 * CPU schools (and people who hand the dynasty to their staff) fund their tree from cash above
 * their reserve, along their contender, builder or value strategy. `charge` books each price.
 */
export function cpuSpend(
  w: World,
  reserve: (name: string) => number,
  charge: (s: School, label: string, amount: number) => void,
) {
  for (const s of w.schools) {
    if (!staffRuns(w, s.name)) continue;
    const keep = reserve(s.name);
    for (let guard = 0; guard < 15; guard++) {
      const next = cpuNext(w, s);
      if (!next || s.cash - price(w, s.name, next.key) < keep) break;
      const bought = buy(w, s.name, next.key);
      charge(s, bought.node.label, -bought.price);
    }
  }
}

/** Annual donor collective money for player pay, scaled by fan support. */
export function collective(w: World, name: string) {
  const s = schoolOf(w, name),
    paid = s?.tree?.paid;
  if (!paid) return 0;
  const base = Object.entries(COLLECTIVE_RETURN).reduce(
    (n, [k, pct]) => n + (has(w, name, k) ? ((paid[k] ?? 0) * pct) / 100 : 0),
    0,
  );
  if (!base) return 0;
  const fans = s.audience?.fanSupport ?? s.attributes.appeal;
  return Math.round((base * clamp(fans / 70, 0.5, 1.4)) / 5000) * 5000;
}
/** Donation multiplier from tree nodes. */
export function donationBonus(w: World, name: string) {
  return (
    1 +
    (has(w, name, 'alumni-relations') ? 0.1 : 0) +
    (has(w, name, 'alumni-network') ? 0.05 : 0) +
    (has(w, name, 'endowment') ? 0.15 : 0) -
    (has(w, name, 'donor-collective') ? 0.1 : 0)
  );
}
export function sponsorBonus(w: World, name: string) {
  return (
    1 + (has(w, name, 'sponsor-sales') ? 0.15 : 0) + (has(w, name, 'flagship-partner') ? 0.2 : 0)
  );
}

export function summary(w: World, name = w.user) {
  const s = schoolOf(w, name),
    t = treeOf(s),
    budget = budgetOf(w, name);
  return {
    nodes: t.nodes,
    cash: s.cash,
    branches: BRANCHES.map((b) => ({
      ...b,
      tiers: [1, 2, 3].map((tier) => ({
        tier,
        price: tierPrice(budget, tier),
        held: held(s, b.key, tier),
        options: NODES.filter((n) => n.branch === b.key && n.tier === tier),
      })),
    })),
  };
}
/** A coach hired away to a bigger job joins the school's coaching tree. */
export function joinCoachingTree(
  w: World,
  from: string,
  entry: { name: string; role: string; to: string; toRole: string },
) {
  const s = schoolOf(w, from);
  s.coachingTree = [...(s.coachingTree ?? []), { year: w.year, ...entry }].slice(-30);
}
