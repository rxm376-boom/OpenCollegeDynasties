// The national committee. The league rules chosen at setup (league-rules.ts) change only through
// committee votes among the conferences each rule affects, weighted by conference strength and
// money. It meets in both game modes. A commissioner sits on it for their conference from the
// start; an athletic director sits on it only as their conference's representative (school tree).
// Everyone else at the table is the computer. God mode can still edit the settings offline.
import type { World, Conference, Action } from './engine';
import { newsId } from './engine';
import { power, money, seeded, conferenceOf, schoolOf, logLedger } from './engine';
import { has as treeHas } from './school-tree';
import * as HTREE from './hoops/tree';
import * as O from './office';
import * as PS from './postseason';
import * as COMM from './commissioner';
import { isFcsConference } from './divisions';
import * as FCS from './fcs';
import * as REL from './relations';
import * as CAL from './calendar';
import * as HPO from './hoops/postseason';
import * as HPR from './hoops/program';
import * as DM from './det-math';
import * as LR from './league-rules';

export type Topic = LR.RuleKey;
export type Proposal = {
  id: string;
  year: number;
  /** Conference that brought it. */
  by: string;
  topic: Topic;
  value: number | string;
  /** Conferences the player lobbied for this proposal: each one is bought to a yes. */
  lobbied: string[];
  /** Each run conference's vote on someone else's proposal, by conference id. */
  stances?: Record<string, boolean>;
  result?: {
    yes: number;
    no: number;
    /** The committee's share that sat out: seats of a division the rule doesn't touch. */
    out: number;
    passed: boolean;
    votes: Record<string, boolean>;
    /** Every seat on the record (the proposer and each voter) by its name when it voted: a
     * basketball conference can fold later, and the record still names it. */
    names: Record<string, string>;
    /** Each seat's share of its committee when it voted (the whole committee sums to 100). */
    shares: Record<string, number>;
  };
  /** The proposer called the vote before the meeting. */
  called?: boolean;
  /** A passed proposal's rule was written into the league settings (at the meeting). */
  applied?: boolean;
};
export type Committee = {
  proposals: Proposal[];
  /** Proposals each conference has ever made, so a withdrawn proposal's id is never reused. */
  made?: Record<string, number>;
};

/** The least a lobbying campaign costs: the price of a conference that already leans yes. */
export const LOBBY_COST = 1000000;
export const TOPIC_LABELS = Object.fromEntries(
  LR.RULE_KEYS.map((k) => [k, LR.RULES[k].name]),
) as Record<Topic, string>;
/** A proposal in words: "FBS playoff size: 12 teams". */
export function describe(p: Pick<Proposal, 'topic' | 'value'>) {
  return LR.RULES[p.topic].name + ': ' + valueLabel(p.topic, p.value).toLowerCase();
}
/** How a value reads in a proposal picker. */
export function valueLabel(topic: Topic, value: number | string) {
  return LR.RULES[topic].label(value);
}

/** Who votes on a rule: the FBS or FCS conferences on their own playoff rules, the football
 * conferences on the rest of football's, the basketball conferences on basketball's. A rule for
 * both sports seats the football conferences, or the basketball ones with football off. */
export const electorate = (w: World, topic: Topic): 'fbs' | 'fcs' | 'hoops' | 'football' => {
  const r = LR.RULES[topic];
  if (r.division) return r.division;
  if (r.sport === 'mbb' || (r.sport === 'both' && !CAL.hasSport(w, 'football'))) return 'hoops';
  return 'football';
};
const hoopsVote = (w: World, topic: Topic) => electorate(w, topic) === 'hoops';
/** Whether a football conference votes on a rule. */
export const affects = (c: Conference, topic: Topic) => {
  const division = LR.RULES[topic].division;
  return !division || (division === 'fcs') === isFcsConference(c);
};
/** One seat on the committee. Football settings seat the football conferences; the basketball
 * tournament seats the basketball conferences. A conference a person runs keeps its office id,
 * so their proposals and votes are theirs in both sports; the rest are 'h:<id>'. */
export type Voter = {
  id: string;
  name: string;
  power: boolean;
  /** Its members' average strength on the 0–100 scale: football power, basketball prestige. */
  strength: number;
  /** Its media money a year in the sport that votes. */
  pool: number;
  raw: number;
  conf?: Conference;
};
const HOOPS_SEAT = 'h:';
/** A seat's raw committee weight, the same in both sports: strength above the floor, and media
 * money (square-rooted, so the richest league doesn't drown the rest). `boost` is a conference
 * perk that adds weight. */
const seatWeight = (strength: number, pool: number, boost = 1) =>
  (Math.max(1, strength - 40) * 2 + Math.sqrt(pool / 1e6) * 3) * boost;
/** The basketball conference an office runs: its own with football off, else its football
 * conference's. */
function hoopsOfficeOf(w: World, office: string) {
  const s = w.hoops?.mbb;
  if (!s) return undefined;
  const short =
    w.league?.hoopsOffices?.[office] ??
    (w.commissioner?.hoops && w.commissioner.conference === office ? w.commissioner.hoops : '');
  if (short) return s.conferences.find((c) => c.short === short);
  const fb = w.conferences.find((c) => c.id === office);
  return fb && s.conferences.find((c) => c.football === fb.id || c.short === fb.name);
}
/** Which committee a rule goes to: the football committee (every football conference, each
 * division's own playoff rules voted by that division's seats) or the basketball committee. */
export const committeeOf = (w: World, topic: Topic): 'football' | 'hoops' =>
  hoopsVote(w, topic) ? 'hoops' : 'football';
/** The seats that vote on a rule; with `whole`, every seat on its committee. */
function voting(w: World, topic: Topic, whole = false): Voter[] {
  if (hoopsVote(w, topic)) {
    const s = w.hoops?.mbb;
    if (!s) return [];
    const run = new Map(
      COMM.offices(w).flatMap((id) => {
        const hc = hoopsOfficeOf(w, id);
        return hc ? [[hc.id, id] as const] : [];
      }),
    );
    return s.conferences
      .filter((c) => c.teams.length >= 4)
      .map((c) => {
        const strength =
            c.teams.reduce((n, t) => n + (s.programs[t]?.prestige ?? 0), 0) / c.teams.length,
          pool = c.teams.length * HPR.tvOf(c) * HPR.tvValue('mbb', c, s.year);
        return {
          id: run.get(c.id) ?? HOOPS_SEAT + c.id,
          name: c.short,
          power: !!c.power,
          strength,
          pool,
          raw: seatWeight(strength, pool),
        };
      });
  }
  return w.conferences
    .filter((c) => c.teams.length >= 4 && (whole || affects(c, topic)))
    .map((c) => {
      const strength = c.teams.reduce((n, t) => n + power(w, t), 0) / c.teams.length,
        pool = c.tv?.annual ?? c.media ?? 0;
      return {
        id: c.id,
        name: c.name,
        power: c.tier === 'power',
        strength,
        pool,
        conf: c,
        raw: seatWeight(strength, pool, O.owns(c, 'playoff-lobby') ? 1.25 : 1),
      };
    });
}
/**
 * Every seat on a rule's committee with what its weight is made of, heaviest first: its
 * strength, its media money and its share of the committee (the shares sum to 100).
 */
export function seats(w: World, topic: Topic) {
  const share = committeeShares(w, topic);
  return voting(w, topic, true)
    .map((v) => ({
      id: v.id,
      name: v.name,
      strength: Math.round(v.strength),
      pool: v.pool,
      share: share[v.id] ?? 0,
    }))
    .sort((a, b) => b.share - a.share || DM.byText(a.name, b.name));
}
/** A committee seat's name: a conference in either sport. */
export function voterName(w: World, id: string) {
  if (id.startsWith(HOOPS_SEAT)) {
    const hid = id.slice(HOOPS_SEAT.length);
    const c = w.hoops?.mbb?.conferences.find((c) => c.id === hid);
    if (c) return c.short;
  } else {
    const office = hoopsOfficeOf(w, id);
    // with football off, an office is known by its basketball conference
    if (office && !CAL.hasSport(w, 'football')) return office.short;
    const fb = w.conferences.find((c) => c.id === id);
    if (fb) return fb.name;
  }
  // open business is always before seated conferences; decided business reads seatName
  throw Error('No committee seat ' + id + '.');
}
/** A seat's name on a proposal: as it voted, once decided (the conference may have folded since),
 * otherwise as it sits today. */
export const seatName = (w: World, p: Pick<Proposal, 'result'>, id: string) =>
  p.result ? p.result.names[id] : voterName(w, id);
/** A seat's conference as its mark is drawn: its football conference, or its basketball one. */
export function voterMark(
  w: World,
  id: string,
  /** The seat's name on the record, for a decided vote whose conference may have folded. */
  recorded?: string,
): Pick<Conference, 'id' | 'name' | 'logo' | 'color' | 'teams'> {
  const fb = w.conferences.find((c) => c.id === id);
  if (fb && CAL.hasSport(w, 'football'))
    return { id: fb.id, name: fb.name, logo: fb.logo, color: fb.color, teams: fb.teams };
  const h = id.startsWith(HOOPS_SEAT)
    ? w.hoops?.mbb?.conferences.find((c) => c.id === id.slice(HOOPS_SEAT.length))
    : hoopsOfficeOf(w, id);
  const linked = h && w.conferences.find((c) => c.id === h.football),
    name = recorded ?? voterName(w, id);
  if (linked)
    return { id: linked.id, name, logo: linked.logo, color: linked.color, teams: h!.teams };
  return { id, name, teams: h?.teams ?? fb?.teams ?? [] };
}
/** The rules a conference votes on, for the sports the world plays. */
export function topicsFor(w: World, c: Conference): Topic[] {
  return LR.VOTE_KEYS.filter((k) => {
    const sport = LR.RULES[k].sport;
    if (sport !== 'both' && !CAL.hasSport(w, sport)) return false;
    return hoopsVote(w, k) ? voting(w, k).some((v) => v.id === c.id) : affects(c, k);
  });
}
/** Whether the athletic director is their conference's representative for a rule's sport. */
export function represents(w: World, school: string, topic: Topic) {
  if (hoopsVote(w, topic))
    return HTREE.has(w.hoops, school, 'h-conference-rep') || treeHas(w, school, 'conference-rep');
  return treeHas(w, school, 'conference-rep');
}
/** The basketball conference a school plays in. */
const hoopsHome = (w: World, school: string) =>
  w.hoops?.mbb?.conferences.find((c) => c.teams.includes(school));
/**
 * The seat the player votes from on a rule: their office in commissioner mode, or, for an
 * athletic director who represents their conference, that conference's seat. Undefined when
 * the player has no say on it.
 */
export function seatOf(w: World, topic: Topic): string | undefined {
  const sport = LR.RULES[topic].sport;
  if (sport !== 'both' && !CAL.hasSport(w, sport)) return undefined;
  if (w.commissioner) {
    const c = O.managedOffice(w);
    if (!c) return undefined;
    if (hoopsVote(w, topic)) return voting(w, topic).some((v) => v.id === c.id) ? c.id : undefined;
    return affects(c, topic) ? c.id : undefined;
  }
  if (!represents(w, w.user, topic)) return undefined;
  if (hoopsVote(w, topic)) {
    const h = hoopsHome(w, w.user);
    return h && voting(w, topic).find((v) => v.id === HOOPS_SEAT + h.id)?.id;
  }
  const c = conferenceOf(w, w.user);
  return c && voting(w, topic).some((v) => v.id === c.id) ? c.id : undefined;
}
/** The rules the player can propose and vote on. */
export const seatTopics = (w: World) => LR.VOTE_KEYS.filter((k) => !!seatOf(w, k));
/** Whether the player sits on the committee for any rule. */
export const seated = (w: World) => seatTopics(w).length > 0;
/** Money the player's side can spend lobbying: the office treasury's free money (what open
 * membership offers have coming is held back), or the school's funds. */
export function lobbyFunds(w: World) {
  const c = O.managedOffice(w);
  return w.commissioner ? (c ? O.room(w, c) : 0) : schoolOf(w, w.user).cash;
}
/** The player's seat on a rule, refused when they have none. */
function member(w: World, topic: Topic) {
  const id = seatOf(w, topic);
  if (id) return id;
  if (!w.commissioner)
    throw Error('Only your conference’s representative votes on the league committee.');
  const c = O.requireOffice(w);
  if (hoopsVote(w, topic)) throw Error('Your conference doesn’t play basketball.');
  throw Error(
    isFcsConference(c)
      ? 'FBS playoff rules are voted on by FBS conferences only.'
      : 'The FCS playoff is voted on by FCS conferences only.',
  );
}

/** A conference's committee weight on a setting: its strength and its money, normalized to sum
 * to 100 across the conferences that vote on it. */
/**
 * Each voting seat's share of its committee, the same in every vote the committee takes: shares
 * are counted over every seat on the committee (they sum to 100 there), so a rule only one
 * division votes on carries each of its seats at the weight the Committee Weights table shows.
 */
export function weights(w: World, topic: Topic) {
  const seated = new Set(voting(w, topic).map((v) => v.id)),
    all = committeeShares(w, topic);
  return Object.fromEntries(Object.entries(all).filter(([id]) => seated.has(id)));
}
function committeeShares(w: World, topic: Topic) {
  const raw = voting(w, topic, true).map((v) => [v.id, v.raw] as const),
    total = raw.reduce((n, [, v]) => n + v, 0) || 1,
    // Shares in whole tenths of a point. Rounding each one on its own can leave the sum at
    // 100.1 or 99.9, so hand the leftover tenths to the largest remainders and the sum is
    // exactly 1000 tenths.
    exact = raw.map(([id, v]) => ({ id, x: (v / total) * 1000 })),
    tenths = new Map(exact.map(({ id, x }) => [id, Math.floor(x)]));
  let left = raw.length ? 1000 - [...tenths.values()].reduce((n, v) => n + v, 0) : 0;
  for (const { id } of [...exact].sort(
    (a, b) => b.x - Math.floor(b.x) - (a.x - Math.floor(a.x)) || (a.id < b.id ? -1 : 1),
  )) {
    if (left-- <= 0) break;
    tenths.set(id, tenths.get(id)! + 1);
  }
  return Object.fromEntries([...tenths].map(([id, t]) => [id, t / 10]));
}

/** How a conference leans on a proposal, in rough points; above zero votes yes. */
function lean(w: World, v: Voter, p: Pick<Proposal, 'topic' | 'value'>) {
  const power5 = v.power,
    c = v.conf!;
  if (p.topic === 'fcsPlayoffSize') {
    // Strong FCS leagues already get several bids and like a tighter field; the rest want room.
    const strong = FCS.conferenceBids(w, c) >= 3,
      bigger = Number(p.value) > FCS.playoffSize(w);
    return bigger ? (strong ? -1 : 2.5) : strong ? 1.5 : -2.5;
  }
  if (p.topic === 'transferRule') {
    // Power schools restock from the portal; everyone else loses its best players to it.
    const once = p.value === 'once';
    return power5 ? (once ? -2.5 : 2) : once ? 2 : -1.5;
  }
  const now = current(w, p.topic),
    next = p.value;
  // Rules that hold players and money in place help the many schools below the top; the power
  // conferences want the room to restock and to spend.
  if (p.topic === 'transferLimit' || p.topic === 'hoopsTransferLimit') {
    const strict = (v: number | string) => Number(v) || 99,
      tighter = strict(next) < strict(now);
    return power5 ? (tighter ? -2.5 : 2) : tighter ? 2 : -1.5;
  }
  if (p.topic === 'hoopsTransferRule') {
    const once = next === 'once';
    return power5 ? (once ? -2.5 : 2) : once ? 2 : -1.5;
  }
  if (p.topic === 'revenueCap') {
    const higher = Number(next) > Number(now);
    return power5 ? (higher ? 2.5 : -2.5) : higher ? -2 : 2;
  }
  if (p.topic === 'hoopsAutoBids') {
    const all = next === 'all';
    return power5 ? (all ? -2.5 : 2) : all ? 2.5 : -2;
  }
  if (p.topic === 'hoopsFieldSize') {
    // Power leagues want room for their bubble teams; the rest guard their automatic bids from
    // more play-in games.
    const bigger = Number(p.value) > HPO.fieldSize(w.settings);
    return power5 ? (bigger ? 2 : -2) : bigger ? -1 : 1;
  }
  if (p.topic === 'playoffSize') {
    const now = PS.playoffSize(w),
      next = Number(p.value),
      bigger = next > now;
    // Power leagues like a 12- or 16-team field: room for their at-large teams without
    // diluting the bids. A field under 12 shuts their own teams out.
    if (power5) return next < 12 ? -2 : next <= 16 ? 1 : bigger ? -1 : 0;
    return bigger ? 2.5 : -3;
  }
  const rule = String(p.value);
  if (power5) return rule === 'at-large' ? 2 : rule === 'power-plus-one' ? 1 : -2.5;
  return rule === 'all-champions' ? 3 : rule === 'power-plus-one' ? 1 : -2;
}

/** The committee tally today: each conference's vote and the weighted result. */
export function tally(
  w: World,
  p: Pick<Proposal, 'topic' | 'value' | 'by' | 'id'> & {
    lobbied?: string[];
    stances?: Record<string, boolean>;
  },
) {
  const wts = weights(w, p.topic),
    votes: Record<string, boolean> = {};
  let yes = 0,
    no = 0;
  for (const c of voting(w, p.topic)) {
    const stance = p.stances?.[c.id];
    // A conference that was lobbied took the deal: it votes yes.
    const v =
      c.id === p.by ||
      (stance !== undefined ? stance : !!p.lobbied?.includes(c.id) || score(w, c, p) > 0);
    votes[c.id] = v;
    // Count in whole tenths, so the two sides add up to exactly the weight that voted.
    if (v) yes += Math.round(wts[c.id] * 10);
    else no += Math.round(wts[c.id] * 10);
  }
  // a majority of the weight that votes: all of the committee, or one division's seats; the
  // rest of the committee's 100 sits out a rule only one division votes on
  return { yes: yes / 10, no: no / 10, out: (1000 - yes - no) / 10, passed: yes > no, votes };
}

/** A conference's own lean on a proposal, in rough points: its interest, how it regards the
 * office that brought it, and its own read of the question. Above zero votes yes. */
function score(w: World, c: Voter, p: Pick<Proposal, 'topic' | 'value' | 'by' | 'id'>) {
  return (
    lean(w, c, p) +
    // CPU commissioners lean toward an office they trust and away from one they don't.
    REL.standing(w, REL.confKey(p.by), REL.confKey(c.id)) / 25 +
    (seeded(w.seed + ':committee:' + p.id + ':' + c.id)() - 0.5) * 2
  );
}

/**
 * What it costs to win a conference over on a proposal: more the harder it leans against it and
 * the more committee weight it carries (a share above the average seat costs more). The agenda
 * setter perk halves it.
 */
export function lobbyPrice(
  w: World,
  p: Pick<Proposal, 'topic' | 'value' | 'by' | 'id'>,
  conference: string,
) {
  const list = voting(w, p.topic),
    v = list.find((x) => x.id === conference);
  if (!v) return LOBBY_COST;
  const share = weights(w, p.topic)[conference] ?? 0,
    seat = 100 / Math.max(1, list.length),
    against = Math.max(0, -score(w, v, p)),
    by = w.conferences.find((c) => c.id === p.by),
    price = LOBBY_COST * (1 + against) * Math.max(0.5, share / seat);
  return Math.round((price * (by && O.owns(by, 'agenda-setter') ? 0.5 : 1)) / 50000) * 50000;
}

function committee(w: World) {
  return (w.committee ??= { proposals: [] });
}
const open = (w: World) => committee(w).proposals.filter((p) => !p.result);

/** The values a rule can take. */
export const options = (topic: Topic): readonly (number | string)[] => LR.RULES[topic].options;
const numeric = (topic: Topic) => typeof LR.RULES[topic].default === 'number';
const validValue = (w: World, topic: Topic, value: unknown) =>
  options(topic).includes(numeric(topic) ? Number(value) : String(value));
export function current(w: World, topic: Topic): number | string {
  if (topic === 'playoffSize') return PS.playoffSize(w);
  if (topic === 'fcsPlayoffSize') return FCS.playoffSize(w);
  if (topic === 'hoopsFieldSize') return HPO.fieldSize(w.settings);
  return LR.ruleValue(w.settings, topic);
}
const apply = (w: World, p: Proposal) => {
  LR.writeRule(w.settings!, p.topic, p.value);
  p.applied = true;
};

/**
 * The date the committee meets on a rule, as [year, calendar week]: football's rules once the
 * football season settles after the title game, basketball's once the National Tournament's
 * awards are out. A meeting already held this season moves to next season's.
 */
export function meeting(w: World, topic: Topic): [year: number, week: number] {
  if (hoopsVote(w, topic)) return CAL.hoopsSettles(w);
  const settled = !['regular', 'early', 'championship', 'playoff'].includes(w.phase);
  return [settled ? w.year + 1 : w.year, CAL.footballSettleWeek(w)];
}
/** The committee's meeting date on a rule, "Jan 24". */
export const meetingDate = (w: World, topic: Topic) => CAL.dateOf(meeting(w, topic));

export function committeeAction(w: World, a: Action) {
  switch (a.type) {
    case 'commPropose': {
      const topic = String(a.topic) as Topic;
      if (!LR.VOTE_KEYS.includes(topic) || !validValue(w, topic, a.value))
        throw Error('Choose a league setting and a new value.');
      const seat = member(w, topic),
        value = numeric(topic) ? Number(a.value) : String(a.value);
      if (value === current(w, topic)) throw Error('That is already the league setting.');
      if (open(w).some((p) => p.by === seat))
        throw Error('Your conference already has a proposal before the committee.');
      // The id must not depend on other members' actions, so a lobby queued in the same turn
      // still finds the proposal when the league replays everyone's choices. It counts every
      // proposal the conference ever made, so a vote on a withdrawn one never lands on its
      // replacement.
      const made = (committee(w).made ??= {}),
        n = made[seat] || 0;
      made[seat] = n + 1;
      committee(w).proposals.unshift({
        id: w.year + '-' + seat + '-' + topic + '-' + n,
        year: w.year,
        by: seat,
        topic,
        value,
        lobbied: [],
      });
      trim(w);
      news(
        w,
        voterName(w, seat) + ' proposes ' + describe({ topic, value }),
        'The committee votes ' + meetingDate(w, topic) + '.',
      );
      return true;
    }
    case 'commCommitteeLobby': {
      const p = open(w).find((p) => p.id === a.id);
      if (!p) throw Error('Choose an open proposal and a voting conference.');
      const seat = member(w, p.topic),
        target = voting(w, p.topic).find((x) => x.id === a.conference);
      if (p.by !== seat || !target || target.id === seat)
        throw Error('Choose an open proposal and a voting conference.');
      if (p.lobbied.includes(target.id)) throw Error(target.name + ' was already lobbied on this.');
      const price = lobbyPrice(w, p, target.id);
      if (lobbyFunds(w) < price)
        throw Error('Winning over the ' + target.name + ' costs ' + money(price) + '.');
      if (w.commissioner)
        O.spend(
          w,
          O.requireOffice(w),
          price,
          'winning over the ' + target.name,
          'Committee lobbying',
        );
      else logLedger(schoolOf(w, w.user), w.year, 'Committee lobbying', -price);
      p.lobbied.push(target.id);
      return true;
    }
    case 'commCommitteeVote': {
      const p = open(w).find((p) => p.id === a.id);
      const seat = p && member(w, p.topic);
      if (!p || p.by === seat) throw Error('Choose an open proposal from another conference.');
      (p.stances ??= {})[seat!] = a.yes === true;
      return true;
    }
    case 'commCallVote': {
      // The proposer calls the vote now instead of waiting for the meeting. A passed rule still
      // takes effect at the meeting, so the season being played keeps its rules.
      const p = open(w).find((p) => p.id === a.id);
      if (!p || p.by !== seatOf(w, p.topic)) throw Error('Choose your open proposal.');
      decide(w, p);
      p.called = true;
      return true;
    }
    case 'commWithdrawProposal': {
      const list = committee(w).proposals,
        i = list.findIndex(
          (p) => p.id === a.id && !p.result && p.by === seatOf(w, p.topic) && !!p.by,
        );
      if (i < 0) throw Error('Choose your open proposal.');
      list.splice(i, 1);
      return true;
    }
  }
  return false;
}

/**
 * After the football season: CPU commissioners sometimes bring proposals, then the committee
 * votes on everything open. Passed changes apply to the next season. The basketball tournament
 * is voted on after the basketball season instead (settleHoopsCommittee).
 */
export function settleCommittee(w: World) {
  cpuAgenda(w, (t) => !hoopsVote(w, t));
  settle(w, (p) => !hoopsVote(w, p.topic));
}
/** After the basketball season (the National Tournament is over): the basketball conferences vote on
 * basketball's rules, and on the shared ones when football is off. */
export function settleHoopsCommittee(w: World) {
  if (!w.hoops?.mbb) return;
  cpuAgenda(w, (t) => hoopsVote(w, t));
  settle(w, (p) => hoopsVote(w, p.topic));
}
/** Seats athletic directors hold as their conferences' representatives: the computer never
 * brings a proposal for them. */
function repSeats(w: World) {
  if (w.commissioner) return [];
  const people = w.league?.humans ?? [w.user],
    out: string[] = [];
  for (const school of people) {
    if (treeHas(w, school, 'conference-rep')) {
      const c = conferenceOf(w, school);
      if (c) out.push(c.id);
    }
    const h = hoopsHome(w, school);
    if (
      h &&
      (HTREE.has(w.hoops, school, 'h-conference-rep') || treeHas(w, school, 'conference-rep'))
    )
      out.push(HOOPS_SEAT + h.id);
  }
  return out;
}
/** The change a CPU conference wants most on a topic, and how much it wants it. */
function cpuWant(w: World, by: Voter, topic: Topic) {
  return options(topic)
    .filter((v) => v !== current(w, topic))
    .map((value) => ({ value, score: lean(w, by, { topic, value }) }))
    .sort((a, b) => b.score - a.score)[0];
}
/**
 * CPU commissioners bring a proposal when they want a change and count the votes to pass it: of
 * every change some CPU conference wants, the committee takes up the one that would pass with
 * the widest margin, when the proposer cares about it and it carries a clear majority. A topic
 * the committee decided in the last two years rests. One CPU proposal
 * a meeting at most, so the rules move a step at a time.
 */
function cpuAgenda(w: World, sport: (t: Topic) => boolean) {
  const people = [...COMM.offices(w), ...repSeats(w)],
    recent = new Set(
      committee(w)
        .proposals.filter((p) => p.year >= w.year - 2)
        .map((p) => p.topic),
    );
  let best: { proposal: Proposal; margin: number } | null = null;
  for (const topic of LR.VOTE_KEYS.filter((t) => sport(t) && !recent.has(t)))
    for (const by of voting(w, topic)) {
      if (people.includes(by.id) || (by.conf && by.conf.teams.length < 4)) continue;
      // only a change the conference cares about, not a slight preference
      const want = cpuWant(w, by, topic);
      if (!want || want.score < 2) continue;
      const proposal: Proposal = {
          id: w.year + '-cpu-' + by.id + '-' + topic,
          year: w.year,
          by: by.id,
          topic,
          value: want.value,
          lobbied: [],
        },
        t = tally(w, proposal);
      // it brings only what carries a clear majority (60%), not a coin flip
      if (t.passed && t.yes >= 0.6 * (t.yes + t.no) && (!best || t.yes - t.no > best.margin))
        best = { proposal, margin: t.yes - t.no };
    }
  if (best) committee(w).proposals.unshift(best.proposal);
}
/** The committee meets: it votes on every open proposal and writes the rules that passed this
 * season, called votes included, into the league settings for next season. */
function settle(w: World, which: (p: Proposal) => boolean) {
  for (const p of open(w).filter(which)) decide(w, p);
  for (const p of committee(w).proposals)
    if (which(p) && p.year === w.year && p.result?.passed && !p.applied) apply(w, p);
  trim(w);
}
/** The vote on one proposal: its tally becomes its result, and the conferences remember it. */
function decide(w: World, p: Proposal) {
  const t = tally(w, p);
  p.result = {
    ...t,
    shares: weights(w, p.topic),
    names: Object.fromEntries([p.by, ...Object.keys(t.votes)].map((id) => [id, voterName(w, id)])),
  };
  // Votes cast by the people playing count with the conferences they went for or against.
  for (const id of COMM.offices(w)) {
    const mine = id === p.by ? true : p.stances?.[id];
    if (mine === undefined) continue;
    for (const c of voting(w, p.topic)) {
      const l = lean(w, c, p);
      if (Math.abs(l) >= 2 && c.id !== id && !c.id.startsWith(HOOPS_SEAT))
        REL.onVote(w, REL.confKey(id), REL.confKey(c.id), mine !== l > 0);
    }
  }
  news(
    w,
    'Committee ' + (t.passed ? 'adopts' : 'rejects') + ' ' + describe(p),
    'Proposed by the ' +
      voterName(w, p.by) +
      '. Weighted vote ' +
      t.yes +
      '–' +
      t.no +
      (t.passed ? '. Applies next season.' : '.'),
  );
}
function trim(w: World) {
  committee(w).proposals = committee(w).proposals.slice(0, 30);
}

export function openProposals(w: World) {
  return open(w);
}

function news(w: World, title: string, detail = '') {
  w.news.unshift({
    id: newsId(w, 'n'),
    year: w.year,
    title,
    detail,
  });
  w.news = w.news.slice(0, 70);
}
