// Commissioner mode: the TV market (named networks, counteroffers, escalators), the conference
// network, grant of rights, bowl tie-ins and title game money. Only the conference a commissioner
// runs uses any of this; CPU conferences keep the plain media model in media.ts.
import type { World, Conference, Action } from './engine';
import { newsId } from './engine';
import { money, seeded } from './engine';
import * as TV from './media';
import * as O from './office';
import * as PS from './postseason';
import * as COMM from './commissioner';
import * as PED from './pedigree';

export type Partner = 'broadcast' | 'cable' | 'digital';
export const NETWORKS: Record<Partner, { name: string; detail: string }> = {
  broadcast: {
    name: 'Summit Broadcasting',
    detail: 'Over-the-air network: the widest reach, the smallest checks.',
  },
  cable: {
    name: 'Gridiron Sports Network',
    detail: 'Cable sports channel: the standard package.',
  },
  digital: {
    name: 'Fieldpass',
    detail: 'Streaming service: pays the most, reaches the fewest fans.',
  },
};
export type Market = {
  year: number;
  /** Agreed counteroffers, by "partner-years": the raise the network accepted. */
  raises: Record<string, number>;
  /** Networks that ended talks after a rejected counter this year. */
  walked: Partner[];
};
export type Network = { since: number; ready: number };

export const ESCALATOR = 0.03;
/** The yearly raise of a TV deal with an escalator. */
export const escalatorOf = (c: Conference) => (O.owns(c, 'escalator-clause') ? 0.05 : ESCALATOR);
export const ESCALATOR_DISCOUNT = 0.94;
export const ASKS = [0.05, 0.1, 0.15];

const key = (partner: string, years: number) => partner + '-' + years;

/** How much each network wants college football this year, 0.92–1.08. */
export function appetite(w: World, partner: Partner) {
  return 0.92 + seeded(w.seed + ':appetite:' + w.year + ':' + partner)() * 0.16;
}
export const appetiteLabel = (n: number) => (n >= 1.03 ? 'Eager' : n >= 0.97 ? 'Steady' : 'Tight');

function market(c: Conference, year: number): Market {
  const o = c.office!;
  if (!o.market || o.market.year !== year) o.market = { year, raises: {}, walked: [] };
  return o.market;
}

/** The multiplier on a commissioner conference's offers: network appetite and agreed raises. */
export function offerFactor(w: World, c: Conference, partner: string, years: number) {
  if (!c.office) return 1;
  const m = c.office.market?.year === w.year ? c.office.market : undefined,
    raise = m?.raises[key(partner, years)] ?? 0,
    walked = m?.walked.includes(partner as Partner) ? 0.97 : 1;
  return (
    appetite(w, partner as Partner) *
    (1 + raise) *
    walked *
    (O.owns(c, 'media-day') ? 1.03 : 1) *
    (O.owns(c, 'blue-blood-pitch') ? 1 + 0.01 * PED.tierFor(w, c.id).index : 1)
  );
}

/** The chance a network takes a counteroffer: lower for bigger asks and tight budgets. */
export function counterChance(w: World, c: Conference, partner: Partner, ask: number) {
  const health = O.health(w, c).score;
  return Math.max(
    0.05,
    Math.min(
      0.95,
      1.05 -
        ask * 5 +
        (appetite(w, partner) - 1) * 4 +
        (health - 67) / 100 +
        (O.owns(c, 'bargaining-table') ? 0.1 : 0),
    ),
  );
}

// ---------------------------------------------------------------------------------------------
// Grant of rights and the network

/** Extra exit cost while a grant of rights holds a school's TV rights to the conference. */
export function rightsFee(w: World, c: Conference, annual: number) {
  const end = c.office?.rights ?? 0;
  return end > w.year ? Math.round(annual * Math.min(5, end - w.year) * 0.5) : 0;
}
export function networkCost(c: Conference) {
  return Math.round((c.tv?.annual ?? 0) * 0.1 * (O.owns(c, 'network-launch') ? 0.6 : 1));
}
/** Yearly network income once it is on the air: 2% of the TV pool, growing to 10%. */
export function networkIncome(w: World, c: Conference) {
  const n = c.office?.network;
  if (!n || w.year < n.ready) return 0;
  return Math.round(
    (c.tv?.annual ?? 0) *
      Math.min(0.1, 0.02 + 0.01 * (w.year - n.ready)) *
      (O.owns(c, 'national-brand') ? 1.5 : 1),
  );
}

// ---------------------------------------------------------------------------------------------
// Bowls

/** Bowls a conference can tie into, with whether it is strong enough for each. */
export function bowlOptions(w: World, c: Conference) {
  const alliance =
      (O.owns(c, 'bowl-alliance') ? 20 : 0) +
      (O.owns(c, 'legacy-bowls') ? 5 * PED.tierFor(w, c.id).index : 0),
    strength = O.health(w, c).parts.strength + alliance,
    power = c.tier === 'power';
  return PS.BOWLS.map(([name, site, payout]) => ({
    name,
    site,
    payout,
    open:
      payout >= 4000000
        ? power || strength >= 88
        : payout >= 2000000
          ? power || strength >= 77
          : true,
    need:
      payout >= 4000000
        ? 'A power conference or strength ' + (88 - alliance)
        : payout >= 2000000
          ? 'Strength ' + (77 - alliance)
          : '',
  }));
}
export const tieInLimit = (c: Conference) =>
  Math.max(1, Math.min(4, Math.floor(c.teams.length / 3))) + (O.owns(c, 'scheduling-desk') ? 1 : 0);

/** Tie-ins for scheduleBowls: each run conference and the bowls that take its members first. */
export function tieIns(w: World) {
  return COMM.offices(w)
    .map((id) => w.conferences.find((c) => c.id === id))
    .filter((c): c is Conference => !!c?.office?.tieIns?.length)
    .map((c) => ({ conference: c, bowls: c.office!.tieIns! }));
}

// ---------------------------------------------------------------------------------------------
// Actions

export function marketAction(w: World, a: Action) {
  switch (a.type) {
    case 'commCounter': {
      const c = O.requireOffice(w),
        partner = String(a.partner) as Partner,
        years = Number(a.years),
        ask = Number(a.ask);
      if (!(partner in NETWORKS) || ![3, 5, 7].includes(years) || !ASKS.includes(ask))
        throw Error('Choose an offer and a counter.');
      if (c.tv!.end > w.year) throw Error('Counteroffers are for an open TV agreement.');
      const m = market(c, w.year);
      if (m.walked.includes(partner))
        throw Error(NETWORKS[partner].name + ' has ended talks this year.');
      if (m.raises[key(partner, years)] !== undefined)
        throw Error('That offer was already countered.');
      const yes =
        seeded(w.seed + ':counter:' + w.year + ':' + partner + ':' + years + ':' + ask)() <
        counterChance(w, c, partner, ask);
      if (yes) {
        m.raises[key(partner, years)] = ask;
        news(
          w,
          NETWORKS[partner].name + ' accepts the counter',
          'The ' + years + '-year offer rises ' + Math.round(ask * 100) + '%.',
        );
      } else {
        m.walked.push(partner);
        news(
          w,
          NETWORKS[partner].name + ' ends talks',
          'The network rejected the counter. Its offers stand 3% lower for the rest of the year.',
        );
      }
      TV.clearMediaCache(w);
      return true;
    }
    case 'commSign': {
      const c = O.requireOffice(w),
        years = Number(a.years),
        partner = String(a.partner);
      const p = TV.signMedia(w, c, years, partner);
      c.office!.escalator = a.escalator === true;
      if (c.office!.escalator) {
        TV.setDeal(c.tv!, Math.round(p.annual * ESCALATOR_DISCOUNT));
        c.media = Math.round(c.tv!.annual / Math.max(1, c.teams.length));
      }
      c.office!.market = undefined;
      TV.clearMediaCache(w);
      news(
        w,
        c.name + ' signs with ' + (NETWORKS[partner as Partner]?.name || partner),
        money(c.tv!.annual) +
          ' a year through ' +
          c.tv!.end +
          (c.office!.escalator ? ', rising ' + escalatorOf(c) * 100 + '% each season.' : '.'),
      );
      return true;
    }
    case 'commNetwork': {
      const c = O.requireOffice(w);
      if (c.office!.network) throw Error('The conference network is already running.');
      const cost = networkCost(c);
      O.spend(w, c, cost, 'launching the network', 'Network launch');
      c.office!.network = { since: w.year, ready: w.year + 2 };
      news(
        w,
        c.name + ' Network announced',
        money(cost) +
          ' to build. On the air in ' +
          (w.year + 2) +
          ', paying the treasury each year after.',
      );
      return true;
    }
    case 'commRights': {
      const c = O.requireOffice(w),
        years = Number(a.years);
      if (![0, 5, 10].includes(years)) throw Error('Choose no grant, 5 years or 10 years.');
      c.office!.rights = years ? w.year + years : 0;
      news(
        w,
        years ? 'Grant of rights through ' + (w.year + years) : 'Grant of rights ended',
        years
          ? 'Members assign their TV rights to the conference. Leaving costs half a year of TV money for each year left, up to five.'
          : 'Members can leave with the standard exit settlement.',
      );
      return true;
    }
    case 'commBowls': {
      const c = O.requireOffice(w),
        list = Array.isArray(a.bowls) ? (a.bowls as unknown[]).map(String) : [],
        options = bowlOptions(w, c);
      if (new Set(list).size !== list.length || list.length > tieInLimit(c))
        throw Error('Choose up to ' + tieInLimit(c) + ' different bowls.');
      for (const b of list) {
        const o = options.find((x) => x.name === b);
        if (!o) throw Error('Choose a listed bowl.');
        if (!o.open) throw Error(b + ' needs ' + o.need.toLowerCase() + '.');
      }
      c.office!.tieIns = list;
      news(
        w,
        'Bowl tie-ins set',
        list.length ? list.join(', ') + ' take ' + c.name + ' teams first.' : 'No bowl tie-ins.',
      );
      return true;
    }
  }
  return false;
}

/** Season money from the market: the escalator, the network and the title game. */
export function settleMarket(
  w: World,
  c: Conference,
  titleGame?: { neutral: boolean; winner: string | null },
) {
  const o = c.office!;
  let line = '';
  const income = networkIncome(w, c);
  if (income) {
    O.book(w, c, 'Conference network', income);
    line += ' · network ' + money(income);
  }
  if (titleGame?.winner) {
    const gate = Math.round(
      (c.tier === 'power' ? 12000000 : c.tier === 'fcs' ? 1000000 : 3000000) *
        (titleGame.neutral ? 1 : 0.5) *
        (O.owns(c, 'primetime-pact') ? 1.5 : 1),
    );
    O.book(w, c, 'Title game', gate);
    line += ' · title game ' + money(gate);
  }
  if (o.escalator && c.tv && c.tv.end > w.year + 1) {
    TV.movePool(c.tv, Math.round(c.tv.annual * (1 + escalatorOf(c))), 'raised');
    c.media = Math.round(c.tv.annual / Math.max(1, c.teams.length));
    TV.clearMediaCache(w);
  }
  return line;
}

function news(w: World, title: string, detail = '') {
  w.news.unshift({
    id: newsId(w, 'm'),
    year: w.year,
    title,
    detail,
  });
  w.news = w.news.slice(0, 70);
}
