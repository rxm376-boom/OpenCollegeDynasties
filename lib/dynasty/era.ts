// Commissioner mode: the conference tree, the report card, the national power ranking of
// conferences and the commissioner's era log. Success is measured here, never by losing the job.
import type { World, Conference, Action } from './engine';
import { newsId } from './engine';
import { power, grade, bracket, money } from './engine';
import * as COMM from './commissioner';
import * as PED from './pedigree';
import * as O from './office';
import * as PS from './postseason';
import * as TV from './media';
import * as DM from './det-math';
import * as FCS from './fcs';
import { isFcsTier } from './divisions';
import { HOOPS_SPORTS } from './hoops/types';

export type Branch = 'media' | 'members' | 'competition' | 'hoops' | 'legacy';
export type TreeNode = {
  key: string;
  branch: Branch;
  tier: 1 | 2 | 3;
  label: string;
  effect: string;
};
export const BRANCHES: { key: Branch; label: string; detail: string }[] = [
  { key: 'media', label: 'Media', detail: 'TV deals, the title game and a conference network.' },
  { key: 'members', label: 'Members', detail: 'Loans, grants and keeping members happy.' },
  {
    key: 'competition',
    label: 'Competition',
    detail: 'Bowls, playoff money and a voice on the national committee.',
  },
  {
    key: 'hoops',
    label: 'Basketball',
    detail: 'TV windows and tournament money.',
  },
  {
    key: 'legacy',
    label: 'Legacy',
    detail: 'Opens as the trophy case fills: each tier needs a higher conference pedigree.',
  },
];
/**
 * Tier prices as a share of the conference's yearly TV pool, in percent, paid from the treasury.
 * A branch has three tiers and each tier holds two nodes, of which you pick one.
 */
export const TIER_SHARES = [0, 2, 3.5, 5.5];
export const NODES: TreeNode[] = [
  // Media
  {
    key: 'media-day',
    branch: 'media',
    tier: 1,
    label: 'Media days',
    effect: 'TV offers 3% higher.',
  },
  {
    key: 'bargaining-table',
    branch: 'media',
    tier: 1,
    label: 'Bargaining table',
    effect: 'Networks take your counteroffers 10 points more often.',
  },
  {
    key: 'primetime-pact',
    branch: 'media',
    tier: 2,
    label: 'Prime-time pact',
    effect: 'The title game pays the treasury 50% more.',
  },
  {
    key: 'network-launch',
    branch: 'media',
    tier: 2,
    label: 'Network partners',
    effect: 'A conference network costs 40% less to launch.',
  },
  {
    key: 'national-brand',
    branch: 'media',
    tier: 3,
    label: 'National brand',
    effect: 'The conference network earns 50% more.',
  },
  {
    key: 'escalator-clause',
    branch: 'media',
    tier: 3,
    label: 'Escalator clause',
    effect: 'A TV deal with an escalator rises 5% a season instead of 3%.',
  },
  // Members
  {
    key: 'compliance-desk',
    branch: 'members',
    tier: 1,
    label: 'Finance desk',
    effect: 'Members can borrow twice as much.',
  },
  {
    key: 'grant-match',
    branch: 'members',
    tier: 1,
    label: 'Grant matching',
    effect: 'Grants win members over twice as fast.',
  },
  {
    key: 'shared-scouting',
    branch: 'members',
    tier: 2,
    label: 'Bulk buying',
    effect: 'Shared services cost 25% less.',
  },
  {
    key: 'welcome-committee',
    branch: 'members',
    tier: 2,
    label: 'Welcome committee',
    effect: 'New members arrive happier: mood starts at 72 instead of 60.',
  },
  {
    key: 'family-first',
    branch: 'members',
    tier: 3,
    label: 'Conference family',
    effect: 'Member mood settles at 70 instead of 60.',
  },
  {
    key: 'loyalty-pact',
    branch: 'members',
    tier: 3,
    label: 'Loyalty pact',
    effect: 'Other conferences find your members twice as hard to pry away.',
  },
  // Competition
  {
    key: 'scheduling-desk',
    branch: 'competition',
    tier: 1,
    label: 'Bowl desk',
    effect: 'One more bowl tie-in.',
  },
  {
    key: 'bowl-bonus',
    branch: 'competition',
    tier: 1,
    label: 'Bowl partners',
    effect: 'Each member in a tie-in bowl pays the treasury $500K.',
  },
  {
    key: 'bowl-alliance',
    branch: 'competition',
    tier: 2,
    label: 'Bowl alliance',
    effect: 'Bigger bowls open at 20 less strength.',
  },
  {
    key: 'title-bonus',
    branch: 'competition',
    tier: 2,
    label: 'Champions’ fund',
    effect: 'A member’s national title in any sport pays the treasury $5M.',
  },
  {
    key: 'playoff-lobby',
    branch: 'competition',
    tier: 3,
    label: 'Committee seat',
    effect: 'Your committee vote counts 25% more.',
  },
  {
    key: 'agenda-setter',
    branch: 'competition',
    tier: 3,
    label: 'Agenda setter',
    effect: 'Winning a conference over on your proposals costs half as much.',
  },
  // Basketball
  {
    key: 'hoops-windows',
    branch: 'hoops',
    tier: 1,
    label: 'Hardwood TV',
    effect: 'Basketball TV windows pay members 10% more.',
  },
  {
    key: 'tourney-units',
    branch: 'hoops',
    tier: 1,
    label: 'Tournament pool',
    effect: 'Tournament units pay members 10% more.',
  },
  {
    key: 'hoops-showcase',
    branch: 'hoops',
    tier: 2,
    label: 'Bracket showcase',
    effect: 'Each National Tournament bid pays the treasury $250K.',
  },
  {
    key: 'arena-fund',
    branch: 'hoops',
    tier: 2,
    label: 'Arena fund',
    effect: 'Members’ basketball gate and donations run 5% higher.',
  },
  {
    key: 'hardwood-brand',
    branch: 'hoops',
    tier: 3,
    label: 'Hardwood brand',
    effect: 'Basketball media deals you sign pay 5 points more.',
  },
  {
    key: 'march-pedigree',
    branch: 'hoops',
    tier: 3,
    label: 'March pedigree',
    effect: 'Each national semifinalist pays the treasury $2M.',
  },
  // Legacy
  {
    key: 'trophy-room',
    branch: 'legacy',
    tier: 1,
    label: 'Trophy room',
    effect: 'Pedigree grows 10% faster in every sport.',
  },
  {
    key: 'history-office',
    branch: 'legacy',
    tier: 1,
    label: 'History office',
    effect: 'Each season the treasury earns $500K for each pedigree tier.',
  },
  {
    key: 'hall-of-champions',
    branch: 'legacy',
    tier: 2,
    label: 'Hall of champions',
    effect: 'A national title in any sport counts twice toward pedigree.',
  },
  {
    key: 'heritage-fund',
    branch: 'legacy',
    tier: 2,
    label: 'Heritage weekends',
    effect: 'Members’ mood rises each season by one per pedigree tier (up to 4).',
  },
  {
    key: 'blue-blood-pitch',
    branch: 'legacy',
    tier: 3,
    label: 'Blue-blood pitch',
    effect: 'TV offers rise 1% for each pedigree tier.',
  },
  {
    key: 'legacy-bowls',
    branch: 'legacy',
    tier: 3,
    label: 'Legacy bowls',
    effect: 'Bowls count 5 strength for each pedigree tier.',
  },
];
/** Most nodes a conference can hold: one per tier in each branch. */
export const MAX_NODES = BRANCHES.length * 3;

export type ConferenceTree = { nodes: string[] };
export type EraSeason = {
  year: number;
  health: number;
  members: string[];
  treasury: number;
  pool: number;
  champion?: string;
  playoff: string[];
  nationalChampion?: string;
  rank: number;
  /** Members in the final top 25, best first. */
  ranked: string[];
  /** Members' combined record against other conferences, postseason included. */
  wins: number;
  losses: number;
};

export const treeOf = (c: Conference): ConferenceTree => (c.office!.tree ??= { nodes: [] });
const PRICE_STEP = 50000;
/** What a tier costs the conference now. */
export const tierPrice = (c: Conference, tier: number) =>
  Math.max(
    PRICE_STEP,
    Math.round(((c.tv?.annual ?? 0) * TIER_SHARES[tier]) / 100 / PRICE_STEP) * PRICE_STEP,
  );
const held = (t: ConferenceTree, branch: Branch, tier: number) =>
  NODES.some((x) => x.branch === branch && x.tier === tier && t.nodes.includes(x.key));
/** The pedigree tier a Legacy node needs: Emerging, Established, then Proud. */
export const legacyNeed = (tier: number) => PED.TIERS[tier][1];

export function blocked(w: World, c: Conference, key: string) {
  const n = NODES.find((x) => x.key === key);
  if (!n) return 'Choose a node.';
  const t = treeOf(c);
  if (t.nodes.includes(key)) return 'Already unlocked.';
  if (held(t, n.branch, n.tier)) return 'You already chose the other node in this tier.';
  if (n.tier > 1 && !held(t, n.branch, n.tier - 1))
    return 'Unlock tier ' + (n.tier - 1) + ' of this branch first.';
  if (n.branch === 'legacy' && PED.tierFor(w, c.id).index < n.tier)
    return 'Needs a ' + legacyNeed(n.tier) + ' conference pedigree.';
  if (O.room(w, c) < tierPrice(c, n.tier)) return 'Not enough in the treasury.';
  return '';
}

/** Pays per NCAA bid (Bracket showcase) and per National Semifinals team (March pedigree). */
export const BID_BONUS = 250000;
export const FINAL_FOUR_BONUS = 2000000;
/** What a basketball season pays the treasury through the Basketball nodes. */
export function hoopsBonus(c: Conference, l: PED.PedigreeLine) {
  return (
    (O.owns(c, 'hoops-showcase') ? l[6] * BID_BONUS : 0) +
    (O.owns(c, 'march-pedigree') ? l[5] * FINAL_FOUR_BONUS : 0)
  );
}

/** The run conference's basketball leagues carry its basketball nodes. */
export function syncHoopsPerks(w: World) {
  for (const sport of HOOPS_SPORTS)
    for (const hc of w.hoops?.[sport]?.conferences || []) {
      const c = w.conferences.find((x) => x.id === PED.hoopsKey(w, hc)),
        perks = (c?.office?.tree?.nodes || []).filter((k) =>
          NODES.some((n) => n.key === k && n.branch === 'hoops'),
        );
      if (perks.length) hc.perks = perks;
      else delete hc.perks;
    }
}

/**
 * After a season in any sport is recorded: the Basketball and Legacy nodes' pedigree and money,
 * and a headline when the pedigree reaches a new tier.
 */
export function settlePedigree(
  w: World,
  sport: PED.Sport,
  added: Record<string, PED.PedigreeLine>,
) {
  for (const id of COMM.offices(w)) {
    const c = w.conferences.find((x) => x.id === id),
      line = added[id];
    if (!c?.office || !line) continue;
    const r = w.pedigree![id],
      before = PED.tierOf(PED.pointsOf(w, id) - PED.seasonPoints(line)).index;
    if (O.owns(c, 'trophy-room')) r.bonus = (r.bonus || 0) + PED.seasonPoints(line) * 0.1;
    // a title counts again, at its full weight in the season's pedigree
    if (O.owns(c, 'hall-of-champions') && line[3]) r.bonus = (r.bonus || 0) + line[3] * 12;
    const now = PED.tierFor(w, id),
      parts: string[] = [];
    if (sport !== 'football') {
      const bonus = hoopsBonus(c, line);
      if (bonus) {
        O.book(w, c, 'Basketball bonuses', bonus);
        parts.push(money(bonus) + ' basketball bonuses');
      }
      if (line[3] && O.owns(c, 'title-bonus')) {
        O.book(w, c, 'Champions’ fund', TITLE_BONUS);
        parts.push(money(TITLE_BONUS) + ' champions’ fund');
      }
    }
    if (now.index > before) parts.push('pedigree now ' + now.label);
    if (!parts.length) continue;
    w.news.unshift({
      id: newsId(w, 't'),
      year: w.year,
      title: c.name + ' ' + PED.SPORT_LABEL[sport].toLowerCase() + ' season',
      detail: [PED.seasonLine(sport, line), ...parts].join(' · ') + '.',
    });
    w.news = w.news.slice(0, 70);
  }
}
export const TITLE_BONUS = 5000000;

/** Season money and mood from Legacy and Competition nodes, at the football settlement. */
export function legacySeason(w: World, c: Conference) {
  const tier = PED.tierFor(w, c.id).index;
  let line = '';
  if (O.owns(c, 'history-office') && tier) {
    const n = tier * 500000;
    O.book(w, c, 'History office', n);
    line += ' · history office ' + money(n);
  }
  if (O.owns(c, 'heritage-fund') && tier)
    for (const t of c.teams)
      c.office!.mood[t] = Math.min(100, (c.office!.mood[t] ?? O.MOOD_START) + Math.min(4, tier));
  const champ = bracket(w).champion;
  if (O.owns(c, 'title-bonus') && champ && c.teams.includes(champ)) {
    O.book(w, c, 'Champions’ fund', TITLE_BONUS);
    line += ' · champions’ fund ' + money(TITLE_BONUS);
  }
  if (O.owns(c, 'bowl-bonus')) {
    const ties = new Set(c.office!.tieIns || []),
      n = (PS.postseasonOf(w)?.bowls || []).filter(
        (g) => ties.has(g.name) && (c.teams.includes(g.home) || c.teams.includes(g.away)),
      ).length;
    if (n) {
      O.book(w, c, 'Bowl partners', n * 500000);
      line += ' · bowl partners ' + money(n * 500000);
    }
  }
  return line;
}

export function eraAction(w: World, a: Action) {
  if (a.type !== 'commTreeBuy') return false;
  const c = O.requireOffice(w),
    key = String(a.key),
    why = blocked(w, c, key);
  if (why) throw Error(why);
  const n = NODES.find((x) => x.key === key)!,
    price = tierPrice(c, n.tier);
  O.book(w, c, n.label, -price);
  treeOf(c).nodes.push(key);
  TV.clearMediaCache(w);
  syncHoopsPerks(w);
  w.news.unshift({
    id: newsId(w, 't'),
    year: w.year,
    title: n.label + ' unlocked',
    detail: money(price) + ' from the treasury. ' + n.effect,
  });
  w.news = w.news.slice(0, 70);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Ranking and the report card

/** Every conference by strength and money per school; the commissioner's is marked. */
export function powerRanking(w: World) {
  const list = w.conferences.filter((c) => c.teams.length >= 4),
    rows = list.map((c) => {
      const strength = c.teams.reduce((n, t) => n + power(w, t), 0) / c.teams.length,
        // after the office share, as every TV screen shows it; c.media is already per school
        perSchool = c.tv ? O.perMember(c) : (c.media ?? 0);
      return { id: c.id, name: c.name, strength, perSchool, score: 0 };
    }),
    top = Math.max(...rows.map((r) => r.perSchool), 1);
  for (const r of rows) r.score = Math.round(r.strength * 0.7 + (r.perSchool / top) * 30);
  return rows.sort((a, b) => b.score - a.score || DM.byText(a.name, b.name));
}

/**
 * The conference's cut of its members' postseason trips, paid to the treasury at the season's
 * settlement: playoff berths and wins and bowl games, or FCS playoff games.
 */
export function postseasonShares(w: World, c: Conference) {
  const power = c.tier === 'power';
  if (isFcsTier(c.tier)) {
    const fcs = FCS.payouts(w).filter(([t]) => c.teams.includes(t)).length;
    return { playoff: fcs * 100000, bowls: 0 };
  }
  const field = w.field.filter((t) => c.teams.includes(t)).length,
    wins = bracket(w)
      .rounds.flat()
      .filter((g) => !g.bye && g.a && g.b && g.winner && c.teams.includes(g.winner)).length,
    bowls = (PS.postseasonOf(w)?.bowls || []).reduce(
      (n, g) => n + (c.teams.includes(g.home) ? 1 : 0) + (c.teams.includes(g.away) ? 1 : 0),
      0,
    );
  return {
    playoff: field * (power ? 4000000 : 2000000) + wins * 2000000,
    bowls: bowls * (power ? 1500000 : 750000),
  };
}
/** Books the postseason shares; returns the line for the treasury news. */
export function settlePostseason(w: World, c: Conference) {
  const s = postseasonShares(w, c);
  if (s.playoff) O.book(w, c, 'Playoff shares', s.playoff);
  if (s.bowls) O.book(w, c, 'Bowl shares', s.bowls);
  return (
    (s.playoff ? ' · playoff shares ' + money(s.playoff) : '') +
    (s.bowls ? ' · bowl shares ' + money(s.bowls) : '')
  );
}

/** Members' wins and losses against other conferences this season, postseason included. */
export function outsideRecord(w: World, c: Conference) {
  let wins = 0,
    losses = 0;
  const ps = PS.postseasonOf(w),
    games = [
      ...w.season.games.map((g) => [g.home, g.away, g.winner] as const),
      ...(ps?.bowls || []).map((g) => [g.home, g.away, g.winner] as const),
      ...bracket(w)
        .rounds.flat()
        .filter((g) => !g.bye && g.a && g.b)
        .map((g) => [g.a!, g.b!, g.winner] as const),
      ...FCS.bracket(w)
        .rounds.flat()
        .filter((g) => !g.bye && g.a && g.b)
        .map((g) => [g.a!, g.b!, g.winner] as const),
    ];
  for (const [a, b, winner] of games) {
    if (!winner || c.teams.includes(a) === c.teams.includes(b)) continue;
    if (c.teams.includes(winner)) wins++;
    else losses++;
  }
  return { wins, losses };
}

/**
 * How the members did on the field, 0–100: their record against other conferences, how many are
 * ranked, playoff teams and a national title. Before a game is played it is last season's.
 */
export function resultsScore(w: World, c: Conference) {
  const r = outsideRecord(w, c),
    last = c.office?.era?.find((e) => e.year === w.year - 1);
  if (!r.wins && !r.losses && last)
    return scoreOf(
      last.wins,
      last.losses,
      last.ranked.length,
      last.playoff.length,
      !!last.nationalChampion,
    );
  const national = COMM.divisionChampion(w, c);
  return scoreOf(
    r.wins,
    r.losses,
    COMM.rankedMembers(c, COMM.memberPoll(w, c)).length,
    COMM.playoffMembers(w, c).length,
    !!national && c.teams.includes(national),
  );
}
function scoreOf(wins: number, losses: number, ranked: number, playoff: number, title: boolean) {
  const pct = wins + losses ? wins / (wins + losses) : 0.5;
  return Math.round(
    Math.max(
      0,
      Math.min(
        100,
        20 + pct * 50 + Math.min(15, ranked * 3) + Math.min(10, playoff * 4) + (title ? 5 : 0),
      ),
    ),
  );
}

export function reportCard(w: World, c: Conference) {
  const h = O.health(w, c),
    members = c.teams,
    reachRaw =
      members.reduce((n, t) => {
        const a = TV.audience(w, t);
        return n + (a.marketReach + a.nationalAppeal) / 2;
      }, 0) / Math.max(1, members.length),
    era = c.office?.era || [],
    first = era[0]?.members || members,
    lost = first.filter((t) => !members.includes(t)).length,
    stability = Math.max(0, Math.min(100, h.parts.mood - 5 - lost * 12)),
    rows = [
      {
        key: 'strength',
        label: 'Strength',
        score: h.parts.strength,
        detail: 'Members’ power against conferences of the same level',
      },
      {
        key: 'results',
        label: 'Results',
        score: resultsScore(w, c),
        detail: 'Wins against other conferences, ranked members and playoff teams',
      },
      {
        key: 'money',
        label: 'Money',
        score: h.parts.money,
        detail: 'TV money per school against the same level',
      },
      {
        key: 'reach',
        label: 'Reach',
        score: Math.round(reachRaw),
        detail: 'Members’ markets and national appeal',
      },
      {
        key: 'stability',
        label: 'Stability',
        score: Math.round(stability),
        detail: lost
          ? lost + ' founding member' + (lost > 1 ? 's' : '') + ' gone since you took over'
          : 'No members lost on your watch',
      },
      {
        key: 'health',
        label: 'Health',
        score: h.score,
        detail: 'Strength, money, balance, mood and facilities',
      },
    ];
  return rows.map((r) => ({ ...r, grade: grade(r.score) }));
}

/** Records the season in the era log. */
export function settleEra(w: World, c: Conference) {
  const o = c.office!,
    champs = isFcsTier(c.tier) ? PS.champions(w, 'FCS') : PS.champions(w),
    rank = powerRanking(w).findIndex((r) => r.id === c.id) + 1,
    national = COMM.divisionChampion(w, c);
  o.era = [
    ...(o.era || []).filter((e) => e.year !== w.year),
    {
      year: w.year,
      health: O.health(w, c).score,
      members: [...c.teams],
      treasury: c.treasury || 0,
      pool: c.tv?.annual ?? 0,
      champion: champs.get(c.id),
      playoff: COMM.playoffMembers(w, c),
      nationalChampion: national && c.teams.includes(national) ? national : undefined,
      rank,
      ranked: COMM.rankedMembers(c, COMM.memberPoll(w, c)).map((r) => r.name),
      ...outsideRecord(w, c),
    },
  ].slice(-40);
  return ' · ranked ' + rank + nth(rank) + legacySeason(w, c);
}
const nth = (n: number) =>
  n % 10 === 1 && n !== 11
    ? 'st'
    : n % 10 === 2 && n !== 12
      ? 'nd'
      : n % 10 === 3 && n !== 13
        ? 'rd'
        : 'th';
