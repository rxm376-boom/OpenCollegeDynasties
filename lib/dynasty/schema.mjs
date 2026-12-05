import { validBasketballStyles } from './hoops/style-options.mjs';
import { validAppearance } from './appearance-schema.mjs';
import { validateFootball, FOOTBALL_RATING_COUNT } from './football-schema.mjs';
import { validateStatistics } from './statistics-schema.mjs';
// The earliest season a universe file can start in: dated records are never older.
const Y0 = 1900;
const validGrade = (g) => typeof g === 'string' && /^(?:[ABCD][+-]?|F)$/.test(g);
const phases = new Set([
  'regular',
  'early',
  'championship',
  'playoff',
  'departures',
  'transfers',
  'development',
  'final',
  'review',
]);
const positions = new Set(['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P']);
const playoffSizes = [4, 8, 12, 16, 24];
// League rules and their options (league-rules.ts): each is a setting, and most a committee topic.
const committeeValues = {
  playoffSize: playoffSizes,
  fcsPlayoffSize: [12, 16, 24],
  hoopsFieldSize: [64, 68, 72, 76],
  bidRule: ['at-large', 'power-plus-one', 'all-champions'],
  hoopsAutoBids: ['seven', 'all'],
  transferLimit: [0, 10, 20, 30],
  hoopsTransferLimit: [0, 3, 5, 7],
  transferRule: ['open', 'once'],
  hoopsTransferRule: ['open', 'once'],
  realignment: ['on', 'off'],
  revenueCap: [15000000, 20500000, 25000000, 30000000],
};
/** FBS schools, plus the FCS schools in a dynasty that plays FCS football, plus the schools its
 * universe adds (FCS ones only with FCS football). */
const FBS_SCHOOLS = 138,
  FCS_SCHOOLS = 128;
export const schoolCount = (w) => {
  const added = w?.universe?.founded ?? [],
    fbs = added.filter((f) => f.division === 'FBS').length;
  return FBS_SCHOOLS + fbs + (w?.fcs ? FCS_SCHOOLS + added.length - fbs : 0);
};
/** A universe can leave schools out; each one it removes leaves at most one fewer. */
const fewestSchools = (w) => schoolCount(w) - (w?.universe?.removed?.length ?? 0);
const tiers = ['power', 'non-power', 'fcs'];
const fail = (message) => {
  throw Error('Invalid dynasty save: ' + message + '.');
};
const finite = (n, min = -1e12, max = 1e12) =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const physical = (p) => {
  if (
    (p.appearance !== undefined && !validAppearance('football', p.appearance)) ||
    (p.physicalAge !== undefined && !integer(p.physicalAge, 0, 4)) ||
    (p.physicalGrowth !== undefined && !finite(p.physicalGrowth, 0, 12)) ||
    (p.physicalRole !== undefined && !text(p.physicalRole, 20)) ||
    (p.height !== undefined && !integer(p.height, 60, 88)) ||
    (p.weight !== undefined && !integer(p.weight, 130, 420)) ||
    (p.grew !== undefined && p.grew !== true) ||
    (p.hometown !== undefined && !text(p.hometown, 200)) ||
    (p.physicalVersion !== undefined && !text(p.physicalVersion, 80))
  )
    fail('player physical profile');
};
const text = (v, max = 120) => typeof v === 'string' && v.length > 0 && v.length <= max;
/** What a school tree paid for its nodes: non-negative amounts, only for nodes it holds. */
const paidOk = (t) =>
  !!t.paid &&
  typeof t.paid === 'object' &&
  !Array.isArray(t.paid) &&
  Object.entries(t.paid).every(([k, v]) => t.nodes.includes(k) && finite(v, 0, 1e10));
export function validateSnapshot(w) {
  if (
    !w ||
    w.version !== 1 ||
    !/^d-[a-zA-Z0-9-]{1,90}$/.test(w.id) ||
    !text(w.name, 80) ||
    !text(w.seed, 200) ||
    !integer(w.year, Y0, 9999) ||
    !integer(w.week, 1, 25) ||
    !phases.has(w.phase) ||
    !integer(w.revision, 0, 1e9) ||
    w.rosterLimit !== 105
  )
    fail('header');
  if (
    (w.sports !== undefined &&
      (!Array.isArray(w.sports) ||
        !w.sports.length ||
        w.sports.length > 2 ||
        new Set(w.sports).size !== w.sports.length ||
        w.sports.some((s) => !['football', 'mbb'].includes(s)))) ||
    (w.calendar !== undefined &&
      (!w.calendar ||
        !integer(w.calendar.year, Y0, 9999) ||
        !integer(w.calendar.week, 0, 51) ||
        (w.calendar.day !== undefined && !integer(w.calendar.day, 1, 6))))
  )
    fail('sports and calendar');
  if (
    !Array.isArray(w.schools) ||
    w.schools.length > schoolCount(w) ||
    w.schools.length < fewestSchools(w) ||
    !Array.isArray(w.conferences) ||
    w.conferences.length > w.schools.length
  )
    fail('schools');
  const count = w.schools.length;
  const schools = new Set(w.schools.map((s) => s.name));
  if (schools.size !== w.schools.length || !schools.has(w.user)) fail('school identity');
  if (w.fcs !== undefined) validateFcs(w, schools);
  if (w.customSchools !== undefined) {
    const hex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
    if (
      !Array.isArray(w.customSchools) ||
      w.customSchools.length > 4 ||
      w.customSchools.some(
        (c) =>
          !c ||
          !text(c.name, 40) ||
          !schools.has(c.name) ||
          !text(c.replaces, 80) ||
          (c.replaces !== c.name && schools.has(c.replaces)) ||
          !hex(c.primary) ||
          !hex(c.secondary) ||
          (c.nickname !== undefined && typeof c.nickname !== 'string') ||
          (c.city !== undefined && typeof c.city !== 'string') ||
          (c.grade !== undefined && !text(c.grade, 2)),
      )
    )
      fail('custom schools');
  }
  for (const s of w.schools) {
    if (
      !text(s.name) ||
      !s.attributes ||
      !['coaching', 'development', 'appeal', 'facilities', 'resources'].every((k) =>
        finite(s.attributes[k], 0, 100),
      ) ||
      !finite(s.cash) ||
      !finite(s.nil, 0) ||
      !finite(s.ticket, 10, 250) ||
      !venueOk(s.venue, 'football') ||
      !s.coach ||
      !text(s.coach.name) ||
      !finite(s.coach.salary, 0) ||
      !integer(s.coach.end, Y0, 10020) ||
      !Array.isArray(s.ledger) ||
      s.ledger.length > 1000 ||
      s.ledger.some((l) => !integer(l.year, Y0, 9999) || !text(l.label, 200) || !finite(l.amount))
    )
      fail('school finances or attributes');
    if (
      ['academics', 'recentSuccess', 'tradition'].some(
        (k) => s.attributes[k] !== undefined && !finite(s.attributes[k], 0, 100),
      )
    )
      fail('school recruiting attributes');
    if (
      s.project &&
      (!['training', 'strength', 'academic'].includes(s.project.kind) ||
        !finite(s.project.cost, 0) ||
        (s.project.donors !== undefined && !finite(s.project.donors, 0, s.project.cost)) ||
        !integer(s.project.finish, Y0, 10020))
    )
      fail('facility project');
  }
  for (const s of w.schools) {
    if (
      s.coach.style !== undefined &&
      !['recruiter', 'developer', 'balanced'].includes(s.coach.style)
    )
      fail('staff specialty');
    if (
      (s.strength !== undefined && !integer(s.strength, 0, 3)) ||
      (s.support !== undefined &&
        (!s.support ||
          !integer(s.support.recruiting, 0, 3) ||
          !integer(s.support.performance, 0, 3)))
    )
      fail('support staff');
    if (s.treasury !== undefined) {
      const t = s.treasury;
      if (
        !t ||
        !finite(t.endowment, 0) ||
        (t.drawn !== undefined && !integer(t.drawn, Y0, 9999)) ||
        (t.gifted !== undefined && typeof t.gifted !== 'boolean') ||
        !Array.isArray(t.loans) ||
        t.loans.length > 50 ||
        t.loans.some(
          (l) =>
            !l ||
            !text(l.id, 60) ||
            !text(l.label, 80) ||
            !finite(l.amount, 0) ||
            !finite(l.balance, 0, l.amount) ||
            !integer(l.rate, 0, 20) ||
            !integer(l.years, 1, 10) ||
            !integer(l.start, Y0, 9999),
        )
      )
        fail('loans and endowment');
    }
    if (s.agenda !== undefined) {
      const g = s.agenda;
      if (
        !g ||
        !integer(g.year, Y0, 9999) ||
        !Array.isArray(g.asks) ||
        g.asks.length > 6 ||
        g.asks.some(
          (a) =>
            !a ||
            !text(a.kind, 20) ||
            !['boosters', 'fans'].includes(a.from) ||
            !text(a.title, 80) ||
            !finite(a.pledge, 0, 50000000) ||
            (a.target !== undefined && !finite(a.target, 0, 50000000)) ||
            (a.result !== undefined && !['met', 'missed'].includes(a.result)),
        ) ||
        !g.start ||
        !integer(g.start.stadium, 0, 100000) ||
        (g.start.arena !== undefined && !integer(g.start.arena, 0, 100000)) ||
        !integer(g.start.strength, 0, 3) ||
        !integer(g.start.facilityAge, 0, 10000) ||
        !Array.isArray(g.history) ||
        g.history.length > 6 ||
        (g.judged !== undefined &&
          (!Array.isArray(g.judged) ||
            g.judged.length > 6 ||
            g.judged.some((a) => !a || !text(a.title, 80) || typeof a.met !== 'boolean')))
      )
        fail('booster and fan asks');
    }
    if (
      s.coachingTree !== undefined &&
      (!Array.isArray(s.coachingTree) ||
        s.coachingTree.length > 30 ||
        s.coachingTree.some(
          (c) => !c || !integer(c.year, Y0, 9999) || !text(c.name, 80) || !text(c.to, 80),
        ))
    )
      fail('coaching tree');
    if (s.tree !== undefined) {
      const t = s.tree;
      if (
        !t ||
        !Array.isArray(t.nodes) ||
        t.nodes.length > 15 ||
        t.nodes.some((k) => !text(k, 40)) ||
        new Set(t.nodes).size !== t.nodes.length ||
        !paidOk(t)
      )
        fail('school tree');
    }
    if (
      s.traditions !== undefined &&
      (!Array.isArray(s.traditions) ||
        s.traditions.length > 3 ||
        new Set(s.traditions.map((t) => t?.[0])).size !== s.traditions.length ||
        s.traditions.some(
          (t) =>
            !Array.isArray(t) ||
            t.length !== 3 ||
            !text(t[0], 40) ||
            !finite(t[1], 0, 100) ||
            !integer(t[2], 0, 9999),
        ))
    )
      fail('traditions');
    if (s.fans !== undefined) {
      const f = s.fans;
      if (
        !f ||
        !finite(f.base, 0, 100) ||
        !Array.isArray(f.history) ||
        f.history.length > 6 ||
        f.history.some(
          (h) =>
            !integer(h.year, Y0, 9999) ||
            !integer(h.wins, 0, 30) ||
            !integer(h.losses, 0, 30) ||
            !finite(h.expected, 0, 1) ||
            !finite(h.score, -40, 40) ||
            !finite(h.change, -10, 10) ||
            !finite(h.support, 0, 100) ||
            !Array.isArray(h.reasons) ||
            h.reasons.length > 12 ||
            h.reasons.some((r) => !text(r, 80)),
        )
      )
        fail('fan support');
    }
    if (s.program) {
      const p = s.program;
      if (
        !['contender', 'builder', 'value'].includes(p.style) ||
        !finite(p.risk, 0, 1) ||
        !integer(p.patience, 2, 4) ||
        !integer(p.since, Y0, 9999) ||
        !integer(p.reviewed, Y0, 9999) ||
        !integer(p.baseCapacity, 1, 1000000) ||
        !integer(p.facilityAge, 0, 10000) ||
        !finite(p.support, 0, 8000000) ||
        !text(p.reason, 200)
      )
        fail('program strategy');
    }
  }
  const memberships = [],
    confIds = new Set();
  for (const c of w.conferences) {
    if (
      !text(c.id) ||
      confIds.has(c.id) ||
      !text(c.name, 60) ||
      !tiers.includes(c.tier) ||
      !Array.isArray(c.teams)
    )
      fail('conference');
    if (
      (c.color !== undefined && !/^#[a-f0-9]{6}$/i.test(c.color)) ||
      (c.logo !== undefined &&
        (typeof c.logo !== 'string' ||
          c.logo.length > 100000 ||
          !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(c.logo)))
    )
      fail('conference identity');
    if (c.titleGame !== undefined && typeof c.titleGame !== 'boolean')
      fail('conference title game');
    if (
      c.quote !== undefined &&
      (!text(c.quote.key, 20000) || !Number.isFinite(c.quote.value) || c.quote.value < 0)
    )
      fail('conference media price');
    confIds.add(c.id);
    memberships.push(...c.teams);
    if (c.groups) {
      const members = c.groups.flatMap((g) => g.teams || []);
      if (new Set(members).size !== members.length || members.some((n) => !c.teams.includes(n)))
        fail('divisions');
    }
  }
  for (const c of w.conferences)
    if (c.governance) {
      const p = c.governance;
      if (
        !['balanced', 'regional', 'national', 'competitive', 'stability'].includes(p.strategy) ||
        !integer(p.target, 6, 24) ||
        !integer(p.entries, 1, 4) ||
        !finite(p.dilution, 0, 0.1)
      )
        fail('conference strategy');
    }
  for (const s of w.schools)
    if (s.lastMove !== undefined && !integer(s.lastMove, Y0, w.year)) fail('membership commitment');
  if (w.membership) {
    const m = w.membership,
      ids = new Set();
    if (!integer(m.window, 0, w.year) || !Array.isArray(m.responses) || m.responses.length > 600)
      fail('membership window');
    for (const r of m.responses) {
      if (
        !text(r.id, 250) ||
        ids.has(r.id) ||
        !integer(r.year, Y0, w.year) ||
        !schools.has(r.school) ||
        !text(r.from) ||
        !text(r.to) ||
        r.from === r.to ||
        !['invitation', 'application', 'removal'].includes(r.kind) ||
        !['invited', 'applied', 'approved', 'rejected', 'declined', 'accepted', 'expired'].includes(
          r.status,
        ) ||
        !text(r.reason, 600) ||
        !validGrade(r.grade) ||
        !integer(r.rank, 1, 139) ||
        !integer(r.created, 0, 1e9) ||
        (r.resolved !== undefined && !integer(r.resolved, 0, 1e9))
      )
        fail('membership response');
      ids.add(r.id);
    }
  }
  if (
    w.commissioner !== undefined &&
    (!w.commissioner ||
      !confIds.has(w.commissioner.conference) ||
      (w.commissioner.hoops !== undefined && !text(w.commissioner.hoops, 80)) ||
      !integer(w.commissioner.since, Y0, w.year))
  )
    fail('commissioner');
  const run = w.league?.commissioners;
  if (
    run !== undefined &&
    (!w.commissioner ||
      !Array.isArray(run) ||
      new Set(run).size !== run.length ||
      run.some((id) => !confIds.has(id)) ||
      w.league.humans.length)
  )
    fail('league commissioners');
  const offices = w.league?.hoopsOffices;
  if (
    offices !== undefined &&
    (!run ||
      !offices ||
      typeof offices !== 'object' ||
      Object.entries(offices).some(([id, short]) => !confIds.has(id) || !text(short, 80)) ||
      new Set(Object.values(offices)).size !== Object.keys(offices).length)
  )
    fail('league basketball offices');
  const vote = w.league?.sportsVote;
  if (
    vote !== undefined &&
    (!vote ||
      !Array.isArray(vote.sports) ||
      !vote.sports.length ||
      vote.sports.length > 2 ||
      vote.sports.some((x) => !['football', 'mbb'].includes(x)) ||
      !Array.isArray(vote.yes) ||
      vote.yes.length > 64 ||
      vote.yes.some((x) => !text(x, 90)))
  )
    fail('league vote');
  // An office's ballots and moods cover its basketball members too, who may not play football.
  const officeMembers = new Set([...schools, ...Object.keys(w.hoops?.mbb?.programs ?? {})]);
  for (const c of w.conferences) if (c.office !== undefined) validateOffice(w, c, officeMembers);
  if (w.committee !== undefined) {
    const p = w.committee?.proposals,
      made = w.committee?.made,
      // the basketball tournament seats basketball conferences no one runs as 'h:<id>'
      seats = new Set([...confIds, ...(w.hoops?.mbb?.conferences ?? []).map((c) => 'h:' + c.id)]),
      // A basketball conference whose members all leave folds, but the votes it cast and the
      // proposals it made stay on the record: decided business may name a seat that is gone.
      // Open business is always before seated conferences.
      former = (id) =>
        typeof id === 'string' && id.startsWith('h:') && id.length > 2 && id.length <= 80,
      seat = (id, decided) => seats.has(id) || (decided && former(id));
    if (
      !Array.isArray(p) ||
      (made !== undefined &&
        (!made ||
          typeof made !== 'object' ||
          Object.entries(made).some(([id, n]) => !seat(id, true) || !integer(n, 0, 100000)))) ||
      p.length > 30 ||
      p.some(
        (x) =>
          typeof x.id !== 'string' ||
          x.id.length > 80 ||
          !integer(x.year, Y0, 9999) ||
          !seat(x.by, x.result !== undefined) ||
          !(committeeValues[x.topic] || []).includes(x.value) ||
          (x.stances !== undefined &&
            (!x.stances ||
              typeof x.stances !== 'object' ||
              Object.entries(x.stances).some(
                ([id, v]) => !seat(id, x.result !== undefined) || typeof v !== 'boolean',
              ))) ||
          !Array.isArray(x.lobbied) ||
          x.lobbied.some((id) => !seat(id, x.result !== undefined)) ||
          (x.result !== undefined &&
            (!x.result ||
              !finite(x.result.yes, 0, 100) ||
              !finite(x.result.no, 0, 100) ||
              !finite(x.result.out, 0, 100) ||
              typeof x.result.passed !== 'boolean' ||
              !x.result.votes ||
              Object.entries(x.result.votes).some(
                ([id, v]) => !seat(id, true) || typeof v !== 'boolean',
              ) ||
              !x.result.names ||
              typeof x.result.names !== 'object' ||
              [x.by, ...Object.keys(x.result.votes)].some(
                (id) => typeof x.result.names[id] !== 'string' || !x.result.names[id],
              ) ||
              !x.result.shares ||
              typeof x.result.shares !== 'object' ||
              Object.keys(x.result.votes).some((id) => !finite(x.result.shares[id], 0, 100)))),
      )
    )
      fail('committee');
  }
  if (w.conferenceBallots !== undefined) {
    const hoopsConfs = new Set((w.hoops?.mbb?.conferences ?? []).map((c) => c.id)),
      kinds = ['invite', 'remove', 'games', 'tv', 'payout', 'hoopsGames', 'hoopsField', 'title'],
      known = (n) => schools.has(n) || !!(w.hoops?.mbb?.programs ?? {})[n],
      people = (v) =>
        !v ||
        typeof v !== 'object' ||
        Object.entries(v).some(([n, x]) => !known(n) || typeof x !== 'boolean'),
      names = (list) =>
        !Array.isArray(list) || list.length > 40 || list.some((n) => typeof n !== 'string');
    if (
      !Array.isArray(w.conferenceBallots) ||
      // a commissioner's world holds no ballots: commissioners decide in their own office
      (w.commissioner && w.conferenceBallots.length > 0) ||
      w.conferenceBallots.length > 60 ||
      w.conferenceBallots.some(
        (b) =>
          !b ||
          !text(b.id, 120) ||
          !integer(b.year, Y0, 9999) ||
          !['football', 'mbb'].includes(b.sport) ||
          !(b.sport === 'mbb' ? hoopsConfs.has(b.conference) : confIds.has(b.conference)) ||
          !kinds.includes(b.kind) ||
          (b.by !== 'office' && !known(b.by)) ||
          (b.school !== undefined && !schools.has(b.school)) ||
          (b.value !== undefined && !integer(b.value, 0, 30)) ||
          (b.kind === 'tv') !== (b.deal !== undefined) ||
          (b.deal !== undefined &&
            (!integer(b.deal.years, 1, 15) ||
              !['broadcast', 'cable', 'digital'].includes(b.deal.partner) ||
              !finite(b.deal.annual, 0, 1e10) ||
              !finite(b.deal.reach, 0, 5) ||
              !finite(b.deal.value, 0, 1e10))) ||
          (b.weights !== undefined &&
            ['equal', 'audience', 'performance'].some((k) => !finite(b.weights[k], 0, 100))) ||
          (b.expansion !== undefined && !['fixed', 'value'].includes(b.expansion)) ||
          (b.factor !== undefined && !finite(b.factor, 0, 1)) ||
          people(b.votes) ||
          (b.result !== undefined &&
            (!b.result ||
              names(b.result.yes) ||
              names(b.result.no) ||
              !integer(b.result.need, 0, 40) ||
              typeof b.result.passed !== 'boolean')),
      )
    )
      fail('conference ballots');
  }
  for (const s of w.schools)
    if (s.audience) {
      const a = s.audience;
      if (
        !text(a.market, 200) ||
        !text(a.marketId) ||
        !finite(a.population, 1, 50000000) ||
        !finite(a.alumni, 1, 10000000) ||
        !finite(a.baseViewers, 1, 15000000) ||
        !['fanSupport', 'nationalAppeal', 'growthPotential', 'marketReach', 'penetration'].every(
          (k) => finite(a[k], 0, 100),
        ) ||
        !integer(a.sampleGames, 0, 1000) ||
        (a.sampleAverage !== null && !finite(a.sampleAverage, 0, 50000000)) ||
        !Array.isArray(a.history) ||
        a.history.length > 5 ||
        a.history.some(
          (h) =>
            !integer(h.year, Y0, 9999) ||
            !finite(h.audience, 0, 1e10) ||
            !finite(h.performance, 0, 100),
        )
      )
        fail('audience profile');
    }
  for (const c of w.conferences)
    if (c.tv) {
      const t = c.tv;
      if (
        !finite(t.annual, 0, 1e12) ||
        !integer(t.start, Y0, 9999) ||
        !integer(t.end, t.start, 10020) ||
        !['broadcast', 'cable', 'digital'].includes(t.partner) ||
        !finite(t.reach, 0.1, 2) ||
        !t.weights ||
        !['equal', 'audience', 'performance'].every((k) => finite(t.weights[k], 0, 100)) ||
        Math.abs(t.weights.equal + t.weights.audience + t.weights.performance - 100) > 1e-7 ||
        !['fixed', 'value'].includes(t.expansion) ||
        !finite(t.expansionFactor, 0, 1) ||
        !Array.isArray(t.members) ||
        t.members.some((n) => !schools.has(n)) ||
        !finite(t.signingValue, 0, 1e12) ||
        !finite(t.signed, 0, 1e12) ||
        !finite(t.raised, 0, 1e12) ||
        !finite(t.moved, -1e12, 1e12) ||
        t.signed + t.raised + t.moved !== t.annual ||
        (c.treasury !== undefined && !finite(c.treasury, 0, 1e12))
      )
        fail('TV contract');
    }
  if (
    memberships.length !== count ||
    new Set(memberships).size !== count ||
    memberships.some((n) => !schools.has(n))
  )
    fail('conference membership');
  if (
    !Array.isArray(w.players) ||
    w.players.length > count * 105 ||
    !Array.isArray(w.recruits) ||
    w.recruits.length > (count * 6000) / FBS_SCHOOLS ||
    !Array.isArray(w.transfers) ||
    w.transfers.length > 12000
  )
    fail('player population');
  const ids = new Set(),
    counts = {};
  for (const p of w.players) {
    physical(p);
    if (
      !text(p.id) ||
      ids.has(p.id) ||
      !text(p.name) ||
      !positions.has(p.position) ||
      !schools.has(p.school) ||
      !integer(p.year, 0, 4) ||
      !integer(p.played, 0, 4) ||
      p.played > p.year ||
      !finite(p.ability, 0, 100) ||
      !finite(p.potential, p.ability, 100) ||
      !finite(p.salary, 0) ||
      !integer(p.end, Y0, 10020) ||
      typeof p.redshirt !== 'boolean' ||
      typeof p.redshirted !== 'boolean' ||
      (p.games !== undefined && !integer(p.games, 0, 30)) ||
      (p.sitsHalf !== undefined && p.sitsHalf !== true) ||
      (p.transfers !== undefined && !integer(p.transfers, 1, 10))
    )
      fail('player state');
    if (
      (p.entryStars !== undefined && !integer(p.entryStars, 1, 5)) ||
      (p.entryRating !== undefined && !finite(p.entryRating, 0, 100))
    )
      fail('entry evaluation');
    if (
      !footballRatings(p.ratings) ||
      (p.focus !== undefined && !integer(p.focus, 0, FOOTBALL_RATING_COUNT - 1)) ||
      (p.starts !== undefined && !integer(p.starts, 0, 30)) ||
      (p.promised !== undefined && !integer(p.promised, Y0, 9999)) ||
      (p.promisedBefore !== undefined && !integer(p.promisedBefore, Y0, 9999)) ||
      (p.raised !== undefined && !integer(p.raised, Y0, 9999)) ||
      (p.number !== undefined && !integer(p.number, 0, 99)) ||
      (p.dev !== undefined && !['normal', 'impact', 'star', 'elite'].includes(p.dev)) ||
      (p.look !== undefined &&
        (!Array.isArray(p.look) || p.look.length !== 12 || p.look.some((n) => !integer(n, 0, 9))))
    )
      fail('player development');
    ids.add(p.id);
    counts[p.school] = (counts[p.school] || 0) + 1;
    if (counts[p.school] > w.rosterLimit) fail('roster limit');
  }
  // players cut outside the transfer window wait, off every roster, for the next one
  if (
    w.cuts !== undefined &&
    (!Array.isArray(w.cuts) ||
      w.cuts.length > count * 105 ||
      w.cuts.some(
        (p) =>
          !p ||
          !text(p.id) ||
          ids.has(p.id) ||
          !text(p.name) ||
          !positions.has(p.position) ||
          !schools.has(p.school) ||
          !integer(p.year, 0, 4) ||
          !integer(p.played, 0, 4) ||
          !finite(p.ability, 0, 100) ||
          !finite(p.potential, p.ability, 100) ||
          !footballRatings(p.ratings) ||
          (p.appearance !== undefined && !validAppearance('football', p.appearance)) ||
          p.salary !== 0,
      ))
  )
    fail('cut players');
  for (const pool of [w.recruits, w.transfers]) {
    const ids = new Set();
    for (const p of pool) {
      physical(p);
      if (p.player) physical(p.player);
      if (
        !text(p.id) ||
        ids.has(p.id) ||
        !positions.has(p.position) ||
        !finite(p.rating, 0, 100) ||
        !finite(p.potential, 0, 100) ||
        !['open', 'signed'].includes(p.status) ||
        !Array.isArray(p.offers) ||
        p.offers.length > count + 1 ||
        !p.preferences ||
        !finite(p.preferences.money, 0, 1) ||
        !Array.isArray(p.interest) ||
        !finite(p.fee, 0) ||
        (p.cut !== undefined && (p.cut !== true || !p.player || !schools.has(p.origin)))
      )
        fail('prospect');
      if (
        (p.preferences.tier !== undefined &&
          !['power', 'non-power', 'any'].includes(p.preferences.tier)) ||
        (p.preferences.favorite !== undefined && !schools.has(p.preferences.favorite))
      )
        fail('geographic preference');
      if (
        p.preferences.factors &&
        Object.values(p.preferences.factors).some((v) => !finite(v, 0, 100))
      )
        fail('player preference');
      if (
        !footballRatings(p.ratings) ||
        (p.dev !== undefined && !['normal', 'impact', 'star', 'elite'].includes(p.dev)) ||
        (p.look !== undefined &&
          (!Array.isArray(p.look) || p.look.length !== 12 || p.look.some((n) => !integer(n, 0, 9))))
      )
        fail('prospect edits');
      if (
        p.visits !== undefined &&
        (!Array.isArray(p.visits) ||
          p.visits.length > 30 ||
          p.visits.some(
            (v) =>
              !v ||
              !schools.has(v.school) ||
              !integer(v.year, Y0, 9999) ||
              !integer(v.week, 0, 30) ||
              !['official', 'campus', 'portal'].includes(v.kind) ||
              typeof v.done !== 'boolean' ||
              (v.impression !== undefined && !finite(v.impression, -20, 20)),
          ))
      )
        fail('recruiting visit');
      ids.add(p.id);
      const bidders = new Set();
      for (const o of p.offers) {
        if (
          !schools.has(o.school) ||
          bidders.has(o.school) ||
          !finite(o.amount, 0) ||
          !integer(o.years, 1, 5)
        )
          fail('offer');
        bidders.add(o.school);
      }
      if (
        p.commitment !== null &&
        (!schools.has(p.commitment) || p.status !== 'signed' || !bidders.has(p.commitment))
      )
        fail('commitment');
    }
  }
  // rivalries are the same in every sport, so a basketball school can be in one
  const rivalSchools = new Set([...schools, ...Object.keys(w.hoops?.mbb?.programs ?? {})]);
  if (
    w.rivalryOverrides !== undefined &&
    (!Array.isArray(w.rivalryOverrides) ||
      w.rivalryOverrides.length > 9500 ||
      w.rivalryOverrides.some(
        (p) =>
          !rivalSchools.has(p.a) ||
          !rivalSchools.has(p.b) ||
          p.a === p.b ||
          typeof p.enabled !== 'boolean',
      ) ||
      new Set(w.rivalryOverrides.map((p) => [p.a, p.b].sort().join('|'))).size !==
        w.rivalryOverrides.length)
  )
    fail('rivalries');
  if (
    w.staffDeclined !== undefined &&
    (!w.staffDeclined ||
      typeof w.staffDeclined !== 'object' ||
      Object.entries(w.staffDeclined).some(
        ([school, ids]) =>
          !rivalSchools.has(school) ||
          !Array.isArray(ids) ||
          ids.length > 200 ||
          ids.some((id) => typeof id !== 'string'),
      ))
  )
    fail('staff declined');
  if (
    w.noWalkOns !== undefined &&
    (!Array.isArray(w.noWalkOns) ||
      w.noWalkOns.length > schoolCount(w) ||
      w.noWalkOns.some((n) => !rivalSchools.has(n)))
  )
    fail('walk-on setting');
  if (w.heritage !== undefined) validateHeritage(w.heritage);
  if (w.pedigree !== undefined) validatePedigree(w.pedigree);
  if (w.relations !== undefined) validateRelations(w.relations);
  if (
    !w.season ||
    !Array.isArray(w.season.games) ||
    w.season.games.length > 2000 ||
    !w.season.config
  )
    fail('season');
  const games = new Set();
  for (const g of w.season.games) {
    if (
      !text(g.id) ||
      (g.scheduleInviteId !== undefined && !text(g.scheduleInviteId, 2048)) ||
      games.has(g.id) ||
      !schools.has(g.home) ||
      !schools.has(g.away) ||
      g.home === g.away ||
      !integer(g.week, 1, Number(w.season.config.weeks) || 14) ||
      (g.day !== undefined && !integer(g.day, 0, 6)) ||
      (g.winner !== null && ![g.home, g.away].includes(g.winner))
    )
      fail('fixture');
    if (g.ticketPrice !== undefined && !finite(g.ticketPrice, 10, 250)) fail('game ticket price');
    if (
      g.gate &&
      (!text(g.gate.signature, 300) ||
        !finite(g.gate.price, 10, 250) ||
        !integer(g.gate.capacity, 1, 1000000) ||
        !integer(g.gate.attendance, 0, g.gate.capacity) ||
        !finite(g.gate.tickets, 0, 250000000) ||
        !finite(g.gate.extras, 0, 12000000) ||
        g.gate.tickets !== Math.round(g.gate.attendance * g.gate.price) ||
        // every fan spends the standard extras; the concourse and premium seats add to it
        g.gate.extras < g.gate.attendance * 12 ||
        !Number.isInteger(g.gate.extras) ||
        !finite(g.gate.demand, 0.15, 1.5) ||
        !integer(g.gate.turnedAway, 0, 1000000) ||
        !Array.isArray(g.gate.drivers) ||
        g.gate.drivers.length > 10 ||
        g.gate.drivers.some((x) => !text(x)))
    )
      fail('game gate');
    if (
      g.tvSlot !== undefined &&
      ![
        'Prime time',
        'Afternoon',
        'Noon',
        'Late national',
        'Cable',
        'Regional / streaming',
      ].includes(g.tvSlot)
    )
      fail('TV window');
    if (
      g.telecast &&
      (!text(g.telecast.signature, 300) ||
        !finite(g.telecast.viewers, 0, 1e9) ||
        !finite(g.telecast.expected, 0, 1e9) ||
        !text(g.telecast.slot, 60) ||
        !finite(g.telecast.reach, 0.01, 3) ||
        !finite(g.telecast.homeDraw, 0, 1e9) ||
        !finite(g.telecast.awayDraw, 0, 1e9))
    )
      fail('telecast');
    games.add(g.id);
  }
  if (
    !Array.isArray(w.field) ||
    ![0, ...playoffSizes].includes(w.field.length) ||
    new Set(w.field).size !== w.field.length ||
    w.field.some((n) => !schools.has(n)) ||
    !w.picks ||
    typeof w.picks !== 'object' ||
    Object.keys(w.picks).length > 100 ||
    !Array.isArray(w.history) ||
    w.history.length > 100 ||
    !Array.isArray(w.news) ||
    w.news.length > 500 ||
    !Array.isArray(w.board) ||
    w.board.length > 18000
  )
    fail('competition or history');
  if (
    w.settings &&
    (typeof w.settings.delegate !== 'boolean' ||
      !w.settings.rules ||
      !integer(w.settings.rules.conferenceGames, 0, 16))
  )
    fail('settings');
  if (w.settings) {
    const r = w.settings.rules;
    if (
      r.games !== undefined ||
      r.weeks !== undefined ||
      !integer(r.baseYear, 1900, 2200) ||
      (r.seed !== undefined && (typeof r.seed !== 'string' || r.seed.length > 200)) ||
      (r.locks !== undefined &&
        (!Array.isArray(r.locks) ||
          r.locks.length > 1000 ||
          r.locks.some(
            (l) =>
              !schools.has(l.home) ||
              !schools.has(l.away) ||
              l.home === l.away ||
              (l.year !== undefined && !integer(l.year, 1900, 2200)) ||
              !integer(l.week, 0, 14) ||
              (l.venue !== undefined && !['alternate', 'neutral', 'fixed'].includes(l.venue)),
          ))) ||
      (r.conferenceRules !== undefined &&
        (typeof r.conferenceRules !== 'object' ||
          Object.entries(r.conferenceRules).length > count ||
          Object.values(r.conferenceRules).some(
            (v) =>
              !v ||
              !integer(v.games, 0, 16) ||
              !['none', 'divisions', 'pods'].includes(v.structure) ||
              typeof v.playGroupAnnually !== 'boolean' ||
              !Array.isArray(v.protected) ||
              v.protected.length > 200 ||
              v.protected.some(
                (p) =>
                  !schools.has(p.a) || !schools.has(p.b) || p.a === p.b || !integer(p.week, 0, 14),
              ),
          )))
    )
      fail('schedule rules');
  }
  if (w.settings?.simulationMode && !['roster', 'grades'].includes(w.settings.simulationMode))
    fail('simulation settings');
  // every stored league rule holds one of its options
  for (const [key, values] of Object.entries(committeeValues))
    if (w.settings?.[key] !== undefined && !values.includes(w.settings[key]))
      fail('league rule ' + key);
  validatePostseason(w, schools);
  if (w.season.mediaSettlement) {
    const m = w.season.mediaSettlement;
    if (
      m.year !== w.year ||
      !['payouts', 'audience', 'performance'].every(
        (k) =>
          m[k] &&
          Object.entries(m[k]).length === count &&
          Object.entries(m[k]).every(([name, n]) => schools.has(name) && finite(n, 0, 1e12)),
      )
    )
      fail('media settlement');
  }
  if (w.developmentReport) {
    const r = w.developmentReport;
    if (
      !integer(r.year, Y0, 9999) ||
      !schools.has(r.school) ||
      !text(r.coach) ||
      !finite(r.development, 0, 100) ||
      !finite(r.facilities, 0, 100) ||
      !Array.isArray(r.rows) ||
      r.rows.length > w.rosterLimit ||
      new Set(r.rows.map((p) => p.id)).size !== r.rows.length ||
      r.rows.some(
        (p) =>
          !text(p.id) ||
          !text(p.name) ||
          !positions.has(p.position) ||
          !finite(p.before, 0, 100) ||
          !finite(p.after, p.before, 100) ||
          !finite(p.potential, p.after, 100) ||
          !finite(p.base, 0, 5) ||
          !finite(p.variation, 0, 3) ||
          ![0.5, 1].includes(p.ageFactor) ||
          !finite(p.pull, 0.55, 1.05) ||
          typeof p.ceilingLimited !== 'boolean',
      )
    )
      fail('development report');
  }
  if (w.signingDay) {
    const r = w.signingDay,
      valid = (d) =>
        (d.reason === undefined || text(d.reason, 400)) &&
        text(d.id) &&
        text(d.name) &&
        positions.has(d.position) &&
        text(d.state, 10) &&
        integer(d.stars, 1, 5) &&
        finite(d.rating, 0, 100) &&
        integer(d.rank, 1, 20000) &&
        schools.has(d.school) &&
        ['signed', 'retained', 'missed'].includes(d.outcome) &&
        (d.annual === null || finite(d.annual, 0)) &&
        (d.years === null || integer(d.years, 1, 5));
    if (
      !text(r.id, 200) ||
      !integer(r.year, Y0, 9999) ||
      !['early', 'final', 'transfers'].includes(r.stage) ||
      !schools.has(r.school) ||
      !Array.isArray(r.rows) ||
      r.rows.length > 250 ||
      r.rows.some((d) => !valid(d)) ||
      !Array.isArray(r.national) ||
      r.national.length > 40 ||
      r.national.some((d) => !valid(d)) ||
      !['totalDecisions', 'signed', 'retained', 'missed', 'unsigned'].every((k) =>
        integer(r[k], 0, 18000),
      ) ||
      !finite(r.annual, 0) ||
      !['rankBefore', 'rankAfter'].every((k) => r[k] === null || integer(r[k], 1, count)) ||
      !(r.classGrade === '—' || validGrade(r.classGrade))
    )
      fail('signing recap');
  }
  if (w.alumni && (!Array.isArray(w.alumni) || w.alumni.length > 12000)) fail('career archive');
  validateStatistics(w);
  validateFootball(w);
  validateHoops(w);
  validateScheduleInvites(w, schools);
  return true;
}

function validatePoll(p, schools) {
  if (
    !p ||
    !text(p.label, 40) ||
    !integer(p.week, 0, 40) ||
    !Array.isArray(p.teams) ||
    p.teams.length > 25 ||
    new Set(p.teams).size !== p.teams.length ||
    p.teams.some((t) => !schools.has(t)) ||
    !Array.isArray(p.points) ||
    p.points.length > 25 ||
    p.points.some((n) => !finite(n, -1e4, 1e4)) ||
    !Array.isArray(p.first) ||
    p.first.length > 25 ||
    p.first.some((n) => !integer(n, 0, 1000))
  )
    fail('poll');
}
function validateAward(a, schools) {
  const person = (x) =>
    x &&
    text(x.name) &&
    schools.has(x.school) &&
    text(x.detail, 200) &&
    (x.id === undefined || text(x.id)) &&
    (x.position === undefined || positions.has(x.position)) &&
    (x.points === undefined || integer(x.points, 0, 1e5)) &&
    (x.first === undefined || integer(x.first, 0, 1e5));
  if (
    !a ||
    !text(a.id, 20) ||
    !text(a.name, 80) ||
    !person(a.winner) ||
    !Array.isArray(a.finalists) ||
    a.finalists.length > 10 ||
    !a.finalists.every(person)
  )
    fail('award');
}
const allAmerican = (r, schools) =>
  Array.isArray(r) &&
  r.length === 4 &&
  text(r[0]) &&
  text(r[1]) &&
  positions.has(r[2]) &&
  schools.has(r[3]);
function validatePostseason(w, schools) {
  const r = w.rankings;
  if (r !== undefined) {
    if (
      !r ||
      !integer(r.year, Y0, w.year) ||
      !r.prior ||
      typeof r.prior !== 'object' ||
      Object.entries(r.prior).length > schoolCount(w) ||
      Object.entries(r.prior).some(([n, v]) => !schools.has(n) || !finite(v, -1000, 1000)) ||
      !Array.isArray(r.polls) ||
      r.polls.length > 40 ||
      !Array.isArray(r.committee) ||
      r.committee.length > 40 ||
      (r.ballots !== undefined &&
        (!Array.isArray(r.ballots) ||
          r.ballots.length > 2000 ||
          r.ballots.some(
            (b) =>
              !b ||
              !text(b.by, 80) ||
              !integer(b.week, 1, 30) ||
              !Array.isArray(b.teams) ||
              b.teams.length !== 25 ||
              b.teams.some((t) => !schools.has(t)) ||
              (b.lift !== undefined && !integer(b.lift, 1, 500)),
          )))
    )
      fail('rankings');
    for (const p of [...r.polls, ...r.committee]) validatePoll(p, schools);
  }
  const p = w.postseason;
  if (p !== undefined) {
    if (
      !p ||
      !integer(p.year, Y0, w.year) ||
      !Array.isArray(p.titleGames) ||
      p.titleGames.length > schoolCount(w) ||
      !Array.isArray(p.bowls) ||
      p.bowls.length > 69 ||
      !Array.isArray(p.awards) ||
      p.awards.length > 20 ||
      !Array.isArray(p.allAmerica) ||
      p.allAmerica.length > 40 ||
      !p.allAmerica.every((x) => allAmerican(x, schools))
    )
      fail('postseason');
    const ids = new Set(),
      busy = new Set();
    for (const g of [...p.titleGames, ...p.bowls]) {
      if (
        !/^(title|bowl):[a-zA-Z0-9_-]{1,80}$/.test(g.id) ||
        ids.has(g.id) ||
        !text(g.name, 80) ||
        !text(g.site, 80) ||
        !['championship', 'bowl'].includes(g.kind) ||
        g.id.startsWith('title:') !== (g.kind === 'championship') ||
        !integer(g.week, 1, 40) ||
        !schools.has(g.home) ||
        !schools.has(g.away) ||
        g.home === g.away ||
        typeof g.neutral !== 'boolean' ||
        (!g.neutral && g.kind !== 'championship') ||
        (g.payout !== undefined && !finite(g.payout, 0, 1e8)) ||
        (g.at !== undefined && !integer(g.at, 0, 60)) ||
        (g.day !== undefined && !integer(g.day, 0, 6)) ||
        (g.winner !== null && ![g.home, g.away].includes(g.winner)) ||
        (g.homeScore !== undefined && !integer(g.homeScore, 0, 500)) ||
        (g.awayScore !== undefined && !integer(g.awayScore, 0, 500)) ||
        busy.has(g.kind + g.home) ||
        busy.has(g.kind + g.away)
      )
        fail('postseason game');
      ids.add(g.id);
      busy.add(g.kind + g.home);
      busy.add(g.kind + g.away);
    }
    for (const a of p.awards) validateAward(a, schools);
  }
  for (const h of w.history) {
    if (
      (h.poll !== undefined &&
        (!Array.isArray(h.poll) || h.poll.length > 25 || h.poll.some((t) => !schools.has(t)))) ||
      (h.champions !== undefined &&
        (typeof h.champions !== 'object' ||
          Object.entries(h.champions).length > schoolCount(w) ||
          Object.entries(h.champions).some(([c, t]) => !text(c, 80) || !schools.has(t)))) ||
      (h.wonBy !== undefined &&
        (typeof h.wonBy !== 'object' ||
          Object.entries(h.wonBy).length > schoolCount(w) ||
          Object.entries(h.wonBy).some(([c, t]) => !text(c, 80) || !text(t, 60)))) ||
      (h.bowls !== undefined &&
        (!Array.isArray(h.bowls) ||
          h.bowls.length > 69 ||
          h.bowls.some(
            (b) =>
              !Array.isArray(b) ||
              b.length !== 5 ||
              !text(b[0], 80) ||
              !schools.has(b[1]) ||
              !schools.has(b[2]) ||
              !integer(b[3], 0, 500) ||
              !integer(b[4], 0, 500),
          ))) ||
      (h.awards !== undefined && (!Array.isArray(h.awards) || h.awards.length > 20)) ||
      (h.fcs !== undefined &&
        (!h.fcs ||
          (h.fcs.champion !== undefined && !schools.has(h.fcs.champion)) ||
          !Array.isArray(h.fcs.poll) ||
          h.fcs.poll.length > 25 ||
          h.fcs.poll.some((t) => !schools.has(t)) ||
          !Array.isArray(h.fcs.awards) ||
          h.fcs.awards.length > 10 ||
          (h.fcs.celebration !== undefined &&
            (!Array.isArray(h.fcs.celebration) ||
              h.fcs.celebration.length !== 5 ||
              !schools.has(h.fcs.celebration[1]) ||
              !schools.has(h.fcs.celebration[2]))))) ||
      (h.allAmerica !== undefined &&
        (!Array.isArray(h.allAmerica) ||
          h.allAmerica.length > 40 ||
          !h.allAmerica.every((x) => allAmerican(x, schools))))
    )
      fail('season history');
    for (const a of [...(h.awards || []), ...(h.fcs?.awards || [])]) validateAward(a, schools);
  }
}

// Relationships (see relations.ts): by actor, then CPU party, a standing and a few notes.
function validateRelations(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).length > 400)
    fail('relationships');
  for (const [actor, map] of Object.entries(r)) {
    if (!text(actor, 90) || !map || typeof map !== 'object' || Array.isArray(map))
      fail('relationships');
    if (Object.keys(map).length > 600) fail('relationships');
    for (const [party, b] of Object.entries(map))
      if (
        !text(party, 90) ||
        !b ||
        !integer(b.s, -100, 100) ||
        (b.off !== undefined && !integer(b.off, 1900, 9999)) ||
        !Array.isArray(b.notes) ||
        b.notes.length > 6 ||
        b.notes.some(
          (n) =>
            !Array.isArray(n) ||
            n.length !== 3 ||
            !integer(n[0], 1900, 9999) ||
            !integer(n[1], -100, 100) ||
            !text(n[2], 120),
        )
      )
        fail('relationships');
  }
}

// Conference pedigree (see pedigree.ts): per conference, its seasons in each sport.
function validatePedigree(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).length > 400)
    fail('conference pedigree');
  for (const [key, r] of Object.entries(p))
    if (
      !text(key, 90) ||
      !r ||
      !text(r.name, 80) ||
      (r.bonus !== undefined && !finite(r.bonus, 0, 1e6)) ||
      !Array.isArray(r.lines) ||
      r.lines.length > 300 ||
      r.lines.some(
        (l) =>
          !Array.isArray(l) ||
          l.length !== 11 ||
          !integer(l[0], 1900, 9999) ||
          ![0, 1].includes(l[1]) ||
          !l.slice(2, 10).every((n) => integer(n, 0, 1000)) ||
          ![0, 1].includes(l[10]),
      )
    )
      fail('conference pedigree');
}

const AREAS = ['membership', 'revenue', 'title', 'games', 'tv', 'bowls', 'treasury', 'policies'];
const TREE_KEYS = [
  'media-day',
  'bargaining-table',
  'primetime-pact',
  'network-launch',
  'national-brand',
  'escalator-clause',
  'compliance-desk',
  'grant-match',
  'shared-scouting',
  'welcome-committee',
  'family-first',
  'loyalty-pact',
  'scheduling-desk',
  'bowl-bonus',
  'bowl-alliance',
  'title-bonus',
  'playoff-lobby',
  'agenda-setter',
  'hoops-windows',
  'tourney-units',
  'hoops-showcase',
  'arena-fund',
  'hardwood-brand',
  'march-pedigree',
  'trophy-room',
  'history-office',
  'hall-of-champions',
  'heritage-fund',
  'blue-blood-pitch',
  'legacy-bowls',
];
const SERVICE_KEYS = [
  'sports-science',
  'portal-network',
  'degree-completion',
  'digital-studio',
  'audience-analytics',
];
function validateOffice(w, c, schools) {
  const o = c.office,
    num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi,
    int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi,
    names = (list, max) =>
      Array.isArray(list) && list.length <= max && list.every((n) => schools.has(n));
  if (
    !w.commissioner ||
    !o ||
    typeof o !== 'object' ||
    !num(o.cut, 0, 0.1) ||
    !num(o.need, 0, 0.25) ||
    !o.votes ||
    Object.keys(o.votes).length !== AREAS.length ||
    !AREAS.every((k) => typeof o.votes[k] === 'boolean') ||
    !Array.isArray(o.services) ||
    new Set(o.services).size !== o.services.length ||
    o.services.some((k) => !SERVICE_KEYS.includes(k)) ||
    (o.stopped !== undefined &&
      (!Array.isArray(o.stopped) ||
        new Set(o.stopped).size !== o.stopped.length ||
        o.stopped.some((k) => !SERVICE_KEYS.includes(k) || o.services.includes(k)))) ||
    !Array.isArray(o.loans) ||
    o.loans.length > 100 ||
    o.loans.some(
      (l) =>
        !schools.has(l.school) ||
        !num(l.balance, 0, 1e9) ||
        !num(l.payment, 0, 1e9) ||
        !int(l.year, Y0, 9999),
    ) ||
    !Array.isArray(o.support) ||
    o.support.length > 400 ||
    o.support.some(
      (g) =>
        !schools.has(g.school) ||
        !['facilities', 'recruiting', 'operations', 'loan', 'lobby'].includes(g.kind) ||
        !num(g.amount, 0, 1e9) ||
        !int(g.year, Y0, 9999),
    ) ||
    !o.mood ||
    Object.entries(o.mood).some(([n, m]) => !schools.has(n) || !num(m, 0, 100)) ||
    !names(o.courted, 40) ||
    !Array.isArray(o.ballots) ||
    o.ballots.length > 40 ||
    o.ballots.some(
      (b) =>
        typeof b.id !== 'string' ||
        !int(b.year, Y0, 9999) ||
        (b.area !== undefined && !AREAS.includes(b.area)) ||
        (b.area === undefined && b.vote !== false) ||
        typeof b.title !== 'string' ||
        b.title.length > 200 ||
        !names(b.yes, 40) ||
        !names(b.no, 40) ||
        typeof b.passed !== 'boolean' ||
        typeof b.vote !== 'boolean',
    ) ||
    !Array.isArray(o.health) ||
    o.health.length > 30 ||
    o.health.some((h) => !int(h.year, Y0, 9999) || !num(h.score, 0, 100)) ||
    !['auto', 'top2', 'groups', 'none'].includes(o.title) ||
    !['neutral', 'host'].includes(o.site) ||
    (o.market !== undefined &&
      (!o.market ||
        !int(o.market.year, Y0, 9999) ||
        !o.market.raises ||
        Object.entries(o.market.raises).some(
          ([k, v]) => !/^(broadcast|cable|digital)-(3|5|7)$/.test(k) || !num(v, 0, 0.15),
        ) ||
        !Array.isArray(o.market.walked) ||
        o.market.walked.some((p) => !['broadcast', 'cable', 'digital'].includes(p)))) ||
    (o.escalator !== undefined && typeof o.escalator !== 'boolean') ||
    (o.network !== undefined &&
      (!o.network || !int(o.network.since, Y0, 9999) || !int(o.network.ready, Y0, 9999))) ||
    (o.rights !== undefined && o.rights !== 0 && !int(o.rights, Y0, 10100)) ||
    (o.away !== undefined &&
      (!o.away ||
        !Array.isArray(o.away.steps) ||
        o.away.steps.length > 30 ||
        o.away.steps.some((t) => !text(t, 200)) ||
        (o.away.shown !== undefined && typeof o.away.shown !== 'boolean'))) ||
    (o.books !== undefined &&
      (!Array.isArray(o.books) ||
        o.books.length > 2000 ||
        o.books.some(
          (b) =>
            !b ||
            !int(b.year, 1900, 9999) ||
            !text(b.label, 120) ||
            !num(b.amount, -1e12, 1e12) ||
            (b.at !== undefined && (!int(b.at, 0, 1e7) || !int(b.day, 0, 6))),
        ))) ||
    (o.tree !== undefined &&
      (!o.tree ||
        !Array.isArray(o.tree.nodes) ||
        o.tree.nodes.length > 15 ||
        new Set(o.tree.nodes).size !== o.tree.nodes.length ||
        o.tree.nodes.some((k) => !TREE_KEYS.includes(k)))) ||
    (o.era !== undefined &&
      (!Array.isArray(o.era) ||
        o.era.length > 40 ||
        o.era.some(
          (e) =>
            !int(e.year, Y0, 9999) ||
            !num(e.health, 0, 100) ||
            !names(e.members, 40) ||
            !num(e.treasury, 0, 1e12) ||
            !num(e.pool, 0, 1e12) ||
            (e.champion !== undefined && !schools.has(e.champion)) ||
            !names(e.playoff, 40) ||
            (e.nationalChampion !== undefined && !schools.has(e.nationalChampion)) ||
            !int(e.rank, 0, 200) ||
            !names(e.ranked, 25) ||
            !int(e.wins, 0, 1000) ||
            !int(e.losses, 0, 1000),
        ))) ||
    (o.bonuses !== undefined &&
      (!Array.isArray(o.bonuses) ||
        o.bonuses.length > 20 ||
        o.bonuses.some(
          (b) =>
            !schools.has(b.school) ||
            !num(b.amount, 0, 20000000) ||
            !int(b.year, Y0, 9999) ||
            ![0, 0.5, 1].includes(b.share) ||
            (b.cover !== undefined &&
              (!int(b.cover, 1, 3) ||
                !b.covered ||
                typeof b.covered !== 'object' ||
                Object.entries(b.covered).some(([n, v]) => !schools.has(n) || !num(v, 0, 1e10)))),
        ))) ||
    (o.retention !== undefined &&
      (!Array.isArray(o.retention) ||
        o.retention.length > 30 ||
        o.retention.some(
          (b) => !schools.has(b.school) || !num(b.amount, 0, 1e10) || !int(b.year, Y0, 9999),
        ))) ||
    (o.tieIns !== undefined &&
      (!Array.isArray(o.tieIns) ||
        o.tieIns.length > 5 ||
        o.tieIns.some((b) => typeof b !== 'string' || b.length > 80)))
  )
    fail('conference office');
}

const meeting = (m) =>
  Array.isArray(m) &&
  m.length === 5 &&
  integer(m[0], 1900, 9999) &&
  [0, 1, 2].includes(m[1]) &&
  integer(m[2], -1, 500) &&
  integer(m[3], -1, 500) &&
  ['r', 'c', 'b', 'p'].includes(m[4]);
const pairOf = (k) => {
  const p = typeof k === 'string' ? k.split('|') : [];
  // Schools may leave a universe (Team Builder), so history only needs well-formed names.
  return p.length === 2 && p[0] < p[1] && text(p[0]) && text(p[1]);
};
function validateHeritage(h) {
  const schools = { has: (n) => text(n) };
  if (
    !h ||
    h.version !== 1 ||
    !integer(h.settled, 0, 9999) ||
    (h.drafted !== undefined && !integer(h.drafted, 0, 9999)) ||
    ['series', 'heat', 'seasons', 'coaches', 'hall'].some(
      (k) => !h[k] || typeof h[k] !== 'object' || Array.isArray(h[k]),
    ) ||
    Object.keys(h.series).length > 9500 ||
    Object.keys(h.heat).length > 9500
  )
    fail('heritage');
  for (const [k, x] of Object.entries(h.series))
    if (
      !pairOf(k) ||
      !x ||
      !Array.isArray(x.w) ||
      x.w.length !== 3 ||
      !x.w.every((n) => integer(n, 0, 10000)) ||
      !Array.isArray(x.s) ||
      x.s.length !== 2 ||
      !integer(x.s[0], 0, 1) ||
      !integer(x.s[1], 0, 10000) ||
      !Array.isArray(x.l) ||
      x.l.length !== 3 ||
      !integer(x.l[0], 0, 1) ||
      !integer(x.l[1], 0, 10000) ||
      !integer(x.l[2], 0, 9999) ||
      !Array.isArray(x.m) ||
      x.m.length > 10 ||
      !x.m.every(meeting) ||
      !finite(x.i, 0, 100) ||
      (x.p !== undefined && ![0, 1].includes(x.p)) ||
      (x.t !== undefined && !text(x.t, 40)) ||
      (x.born !== undefined && !integer(x.born, 1900, 9999))
    )
      fail('rivalry series');
  for (const [k, v] of Object.entries(h.heat))
    if (!pairOf(k) || !finite(v, 0, 1000)) fail('rivalry heat');
  if (h.gained !== undefined) {
    if (!h.gained || typeof h.gained !== 'object' || Array.isArray(h.gained)) fail('rivalry heat');
    if (Object.keys(h.gained).length > 9500) fail('rivalry heat');
    for (const [k, v] of Object.entries(h.gained))
      if (!pairOf(k) || !finite(v, 0, 1000)) fail('rivalry heat');
  }
  if (h.met !== undefined) {
    if (!h.met || typeof h.met !== 'object' || Array.isArray(h.met)) fail('rivalry meetings');
    if (Object.keys(h.met).length > 9500) fail('rivalry meetings');
    for (const [k, v] of Object.entries(h.met))
      if (!pairOf(k) || !integer(v, 1900, 9999)) fail('rivalry meetings');
  }
  for (const [school, lines] of Object.entries(h.seasons))
    if (
      !schools.has(school) ||
      !Array.isArray(lines) ||
      lines.length > 150 ||
      lines.some(
        (l) =>
          !Array.isArray(l) ||
          l.length < 7 ||
          l.length > 9 ||
          !integer(l[0], 1900, 9999) ||
          !integer(l[1], 0, 30) ||
          !integer(l[2], 0, 30) ||
          !integer(l[3], 0, 25) ||
          !integer(l[4], 0, 63) ||
          !text(l[5], 80) ||
          !text(l[6], 120) ||
          (l[7] !== undefined && typeof l[7] !== 'string') ||
          (l[8] !== undefined && !integer(l[8], 0, 10)),
      )
    )
      fail('program seasons');
  for (const [school, list] of Object.entries(h.coaches))
    if (
      !schools.has(school) ||
      !Array.isArray(list) ||
      list.length > 150 ||
      list.some(
        (t) =>
          !Array.isArray(t) ||
          t.length < 3 ||
          t.length > 4 ||
          !text(t[0], 120) ||
          !integer(t[1], 1900, 9999) ||
          !integer(t[2], t[1], 9999) ||
          (t[3] !== undefined && !text(t[3], 120)),
      )
    )
      fail('coaching history');
  for (const [school, list] of Object.entries(h.hall))
    if (
      !schools.has(school) ||
      !Array.isArray(list) ||
      list.length > 120 ||
      list.some(
        (p) =>
          !p ||
          !text(p.id, 120) ||
          !text(p.name, 120) ||
          !text(p.role, 20) ||
          !integer(p.year, 1900, 9999) ||
          !Array.isArray(p.honors) ||
          p.honors.length > 12 ||
          p.honors.some((x) => !text(x, 120)),
      )
    )
      fail('hall of fame');
}

/** Agreements persist with both schools and the financial terms of each dated game. */
function validateScheduleInvites(w, footballSchools) {
  const list = w.scheduleInvites === undefined ? [] : w.scheduleInvites;
  if (!Array.isArray(list) || list.length > 50000) fail('scheduling invitations');
  const ids = new Map(),
    booked = new Set();
  const basketball = w.hoops?.mbb?.programs;
  for (const invite of list) {
    if (
      !invite ||
      !text(invite.id, 2048) ||
      ids.has(invite.id) ||
      !['football', 'mbb'].includes(invite.sport) ||
      !text(invite.from, 80) ||
      !text(invite.to, 80) ||
      invite.from === invite.to ||
      !['pending', 'accepted', 'declined', 'withdrawn'].includes(invite.status) ||
      !Array.isArray(invite.legs) ||
      invite.legs.length < 1 ||
      invite.legs.length > 2
    )
      fail('scheduling invitation');
    ids.set(invite.id, invite);
    const validSchool = (school) =>
      invite.sport === 'football'
        ? footballSchools.has(school)
        : !basketball || Object.hasOwn(basketball, school);
    if (!validSchool(invite.from) || !validSchool(invite.to)) fail('scheduling invitation schools');
    const limit = invite.sport === 'football' ? 5_000_000 : 1_000_000;
    for (const [i, leg] of invite.legs.entries()) {
      if (
        !leg ||
        !integer(leg.year, Y0, 10001) ||
        (i && leg.year !== invite.legs[i - 1].year + 1) ||
        !(
          (leg.home === invite.from && leg.away === invite.to) ||
          (leg.away === invite.from && leg.home === invite.to)
        ) ||
        typeof leg.neutral !== 'boolean' ||
        !integer(leg.guarantee, 0, limit) ||
        (leg.voidReason !== undefined && !text(leg.voidReason, 500)) ||
        (leg.paid !== undefined && typeof leg.paid !== 'boolean') ||
        (leg.paid && (leg.voidReason || invite.status !== 'accepted'))
      )
        fail('scheduling invitation game');
      if (invite.status === 'accepted' && !leg.voidReason) {
        const pair = [leg.home, leg.away].sort();
        const key = JSON.stringify([invite.sport, leg.year, ...pair]);
        if (booked.has(key)) fail('duplicate signed game');
        booked.add(key);
      }
    }
  }
  // Only games explicitly created for a contract settle its guarantee. Reject duplicate
  // markers or a marker attached to an unrelated fixture when loading a save.
  function checkFixtures(sport, year, games) {
    const seen = new Set();
    for (const g of games) {
      if (g.scheduleInviteId === undefined) continue;
      const invite = ids.get(g.scheduleInviteId);
      const leg = invite?.legs.find((entry) => entry.year === year);
      const football = sport === 'football';
      const finished = football ? !!g.winner : g.hs !== undefined && g.as !== undefined;
      if (
        !invite ||
        seen.has(invite.id) ||
        invite.status !== 'accepted' ||
        invite.sport !== sport ||
        !leg ||
        leg.voidReason ||
        leg.home !== (football ? g.home : g.h) ||
        leg.away !== (football ? g.away : g.a) ||
        leg.neutral !== !!(football ? g.neutral : g.n) ||
        (leg.paid && !finished)
      )
        fail('scheduled game agreement');
      seen.add(invite.id);
    }
  }
  checkFixtures('football', w.year, w.season.games);
  if (w.hoops?.mbb) checkFixtures('mbb', w.hoops.mbb.year, w.hoops.mbb.games);
}

/** FCS football: this season's FCS playoff, poll, awards and the Legacy Classic. */
function validateFcs(w, schools) {
  const f = w.fcs,
    game = (g) =>
      g &&
      /^fcs:[a-z0-9-]{1,40}$/.test(g.id) &&
      text(g.name, 80) &&
      text(g.site, 80) &&
      schools.has(g.home) &&
      schools.has(g.away) &&
      g.home !== g.away &&
      integer(g.week, 1, 40) &&
      (g.winner === null || [g.home, g.away].includes(g.winner)) &&
      (g.homeScore === undefined || integer(g.homeScore, 0, 500)) &&
      (g.awayScore === undefined || integer(g.awayScore, 0, 500));
  if (
    !f ||
    typeof f !== 'object' ||
    !integer(f.year, Y0, 9999) ||
    !Array.isArray(f.field) ||
    f.field.length > 24 ||
    new Set(f.field).size !== f.field.length ||
    f.field.some((n) => !schools.has(n)) ||
    !Array.isArray(f.automatic) ||
    f.automatic.some((n) => !f.field.includes(n)) ||
    !f.picks ||
    typeof f.picks !== 'object' ||
    Object.keys(f.picks).length > 30 ||
    Object.values(f.picks).some((p) => !p || !schools.has(p.winner) || !text(p.pair, 200)) ||
    !Array.isArray(f.polls) ||
    f.polls.length > 40 ||
    !Array.isArray(f.awards) ||
    f.awards.length > 10 ||
    (f.celebration !== undefined && !game(f.celebration))
  )
    fail('FCS season');
  for (const p of f.polls) validatePoll(p, schools);
  for (const a of f.awards) validateAward(a, schools);
}
// ---- Basketball (see hoops/types.ts): every field the engine reads, by type and range. ----
/** Basketball ratings per player (hoops/types.ts RATING_COUNT; a test keeps them equal). */
export const HOOPS_RATING_COUNT = 19;
const hfail = (message) => fail('basketball ' + message);
const HPOS = new Set(['PG', 'SG', 'SF', 'PF', 'C']);
const HKINDS = new Set(['c', 'n', 'e', 't', 'x']);
const HDEV = new Set(['normal', 'impact', 'star', 'elite']);
const hoopsNumbers = (a, len, min, max) =>
  Array.isArray(a) && a.length === len && a.every((x) => finite(x, min, max));

/** A football player's or prospect's ratings: every rating, a whole number 1–99. */
function footballRatings(r) {
  return (
    Array.isArray(r) && r.length === FOOTBALL_RATING_COUNT && r.every((x) => integer(x, 1, 99))
  );
}
function hoopsPlayer(p, schools) {
  if (
    !p ||
    (p.appearance !== undefined && !validAppearance('basketball', p.appearance)) ||
    (p.styles !== undefined && !validBasketballStyles(p.styles)) ||
    !text(p.id, 80) ||
    !text(p.name, 80) ||
    !schools.has(p.school) ||
    !HPOS.has(p.pos) ||
    !integer(p.year, 0, 4) ||
    !integer(p.ht, 58, 92) ||
    !integer(p.wt, 150, 360) ||
    (p.number !== undefined && !integer(p.number, 0, 99)) ||
    (p.grew !== undefined && p.grew !== true) ||
    (p.focus !== undefined && !integer(p.focus, 0, HOOPS_RATING_COUNT - 1)) ||
    !hoopsNumbers(p.r, HOOPS_RATING_COUNT, 0, 99) ||
    !finite(p.ovr, 0, 99) ||
    !finite(p.pot, 0, 99) ||
    !integer(p.stars, 0, 5) ||
    !finite(p.sal, 0, 1e8) ||
    !integer(p.end, 0, 9999) ||
    !HDEV.has(p.dev) ||
    !hoopsNumbers(p.st, 17, 0, 1e5) ||
    (p.car !== undefined && !hoopsNumbers(p.car, 17, 0, 1e6)) ||
    typeof p.state !== 'string'
  )
    hfail('player');
}
function hoopsProspect(p, schools) {
  if (
    !p ||
    (p.appearance !== undefined && !validAppearance('basketball', p.appearance)) ||
    (p.styles !== undefined && !validBasketballStyles(p.styles)) ||
    !text(p.id, 80) ||
    !text(p.name, 80) ||
    !HPOS.has(p.pos) ||
    !hoopsNumbers(p.r, HOOPS_RATING_COUNT, 0, 99) ||
    !finite(p.rating, 0, 1) ||
    !integer(p.rank, 0, 5000) ||
    !['open', 'signed'].includes(p.status) ||
    (p.enrolled !== undefined && (p.enrolled !== true || p.status !== 'signed')) ||
    (p.commit !== null && !schools.has(p.commit)) ||
    !Array.isArray(p.offers) ||
    p.offers.length > 400 ||
    p.offers.some(
      (o) =>
        !schools.has(o.school) ||
        !finite(o.amount, 0, 1e8) ||
        !integer(o.years, 1, 5) ||
        (o.promise !== undefined && o.promise !== true),
    ) ||
    (p.standing !== undefined &&
      (!Array.isArray(p.standing) ||
        p.standing.length > 400 ||
        p.standing.some((x) => !x || !schools.has(x.school) || !integer(x.pct, 0, 100)))) ||
    !p.prefs ||
    !['money', 'minutes', 'winning', 'home', 'development', 'prestige'].every((k) =>
      finite(p.prefs[k], 0, 1),
    )
  )
    hfail('prospect');
  if (p.player) hoopsPlayer(p.player, schools);
}
// A saved plan may still name a graduate or transfer until the coach next edits the rotation.
function validHoopsMinutes(targets, order) {
  if (
    !targets ||
    typeof targets !== 'object' ||
    Array.isArray(targets) ||
    !Array.isArray(order) ||
    order.length < 5
  )
    return false;
  const entries = Object.entries(targets);
  return (
    entries.length <= 12000 &&
    entries.every(([id, min]) => text(id, 80) && integer(min, 0, 40)) &&
    entries.reduce((sum, [, min]) => sum + min, 0) === 200 &&
    order.slice(0, 5).every((id) => Object.hasOwn(targets, id) && targets[id] > 0)
  );
}
function hoopsSport(s, key) {
  if (
    !s ||
    s.sport !== key ||
    !integer(s.year, Y0, 9999) ||
    !integer(s.step, 0, 60) ||
    !Array.isArray(s.conferences) ||
    s.conferences.length < 1 ||
    s.conferences.length > 40 ||
    !s.programs ||
    typeof s.programs !== 'object'
  )
    hfail('season');
  const schools = new Set(Object.keys(s.programs));
  if (schools.size < 8 || schools.size > 420) hfail('programs');
  const seen = new Set();
  for (const c of s.conferences) {
    if (
      !text(c.id, 40) ||
      !text(c.name, 80) ||
      !Array.isArray(c.teams) ||
      c.teams.some((t) => !schools.has(t) || seen.has(t)) ||
      !integer(c.games, 0, 40) ||
      !c.format ||
      !integer(c.format.size, 0, 40) ||
      !integer(c.format.byes ?? 0, 0, 8) ||
      !['neutral', 'rotating', 'campus'].includes(c.format.site) ||
      (c.perks !== undefined &&
        (!Array.isArray(c.perks) ||
          c.perks.length > 3 ||
          c.perks.some((k) => !TREE_KEYS.includes(k))))
    )
      hfail('conference');
    c.teams.forEach((t) => seen.add(t));
  }
  if (seen.size !== schools.size) hfail('conference membership');
  for (const prog of Object.values(s.programs)) {
    const c = prog && prog.coach;
    if (
      !c ||
      !text(c.name, 80) ||
      !['rating', 'dev', 'rec', 'game'].every((k) => finite(c[k], 0, 100)) ||
      !prog.style ||
      !finite(prog.style.pace, 55, 85) ||
      !finite(prog.style.three, 0.5, 1.6) ||
      !['man', 'zone', 'press'].includes(prog.style.defense) ||
      !finite(prog.prestige, 0, 100) ||
      !finite(prog.nil, 0, 1e9) ||
      (prog.money !== undefined && (!Array.isArray(prog.money) || prog.money.length > 40)) ||
      (prog.promises !== undefined &&
        (!Array.isArray(prog.promises) || prog.promises.length > 200)) ||
      (prog.rotation !== undefined &&
        (!Array.isArray(prog.rotation) ||
          prog.rotation.length > (prog.minuteTargets === undefined ? 15 : 12000) ||
          new Set(prog.rotation).size !== prog.rotation.length ||
          prog.rotation.some((x) => !text(x, 80)))) ||
      (prog.minuteTargets !== undefined && !validHoopsMinutes(prog.minuteTargets, prog.rotation)) ||
      (c.stints !== undefined && (!Array.isArray(c.stints) || c.stints.length > 8)) ||
      (prog.coaches !== undefined &&
        (!Array.isArray(prog.coaches) ||
          prog.coaches.length > 20 ||
          prog.coaches.some((x) => !x || !text(x.name, 80) || !integer(x.w, 0, 5000)))) ||
      (prog.staff !== undefined &&
        (!prog.staff ||
          typeof prog.staff !== 'object' ||
          Object.entries(prog.staff).some(
            ([k, a]) =>
              !['rec', 'dev'].includes(k) ||
              !a ||
              !text(a.name, 80) ||
              !finite(a.rating, 0, 100) ||
              !finite(a.salary, 0, 1e8),
          ))) ||
      (prog.support !== undefined &&
        (!prog.support ||
          !integer(prog.support.recruiting, 0, 3) ||
          !integer(prog.support.performance, 0, 3))) ||
      (prog.buyout !== undefined && !finite(prog.buyout, 0, 1e9)) ||
      (prog.ticket !== undefined && !finite(prog.ticket, 0.7, 1.4)) ||
      (prog.fanScores !== undefined &&
        (!Array.isArray(prog.fanScores) ||
          prog.fanScores.length > 3 ||
          prog.fanScores.some((x) => !finite(x, -200, 200))))
    )
      hfail('program');
  }
  if (!Array.isArray(s.players) || s.players.length > 12000) hfail('players');
  for (const p of s.players) hoopsPlayer(p, schools);
  if (
    s.departedStats !== undefined &&
    (!Array.isArray(s.departedStats) ||
      s.departedStats.length > 12000 ||
      s.departedStats.some(
        (p) =>
          !p ||
          !text(p.id, 80) ||
          !text(p.name, 80) ||
          !schools.has(p.school) ||
          !HPOS.has(p.pos) ||
          !hoopsNumbers(p.st, 17, 0, 1e5),
      ))
  )
    hfail('departed statistics');
  for (const list of [s.recruits, s.transfers]) {
    if (!Array.isArray(list) || list.length > 6000) hfail('prospects');
    for (const p of list) hoopsProspect(p, schools);
  }
  if (!Array.isArray(s.games) || s.games.length > 9000) hfail('games');
  for (const g of s.games)
    if (
      !g ||
      !integer(g.wk, 0, 51) ||
      !integer(g.d, 0, 6) ||
      !schools.has(g.h) ||
      !schools.has(g.a) ||
      !HKINDS.has(g.k) ||
      (g.gate !== undefined && !integer(g.gate, 0, Number.MAX_SAFE_INTEGER)) ||
      (g.scheduleInviteId !== undefined && !text(g.scheduleInviteId, 2048)) ||
      (g.hs !== undefined && !integer(g.hs, 0, 300)) ||
      (g.as !== undefined && !integer(g.as, 0, 300)) ||
      (g.ot !== undefined && !integer(g.ot, 0, 12))
    )
      hfail('game');
  if (!Array.isArray(s.boxes) || s.boxes.length > 600) hfail('box scores');
  if (!Array.isArray(s.polls) || s.polls.length > 60) hfail('polls');
  if (!Array.isArray(s.committee) || s.committee.length > 20) hfail('committee rankings');
  if (!Array.isArray(s.history) || s.history.length > 500) hfail('history');
  if (!s.post || typeof s.post !== 'object' || !s.post.conf || !s.post.champions)
    hfail('postseason');
  if (!s.boards || typeof s.boards !== 'object') hfail('boards');
  if (s.requests !== undefined) {
    if (!s.requests || typeof s.requests !== 'object') hfail('schedule requests');
    for (const [t, q] of Object.entries(s.requests))
      if (
        !schools.has(t) ||
        !q ||
        !Array.isArray(q.games) ||
        q.games.length > 14 ||
        (q.year !== undefined && !integer(q.year, Y0, 9999)) ||
        q.games.some(
          (g) => !g || !schools.has(g.opp) || !['home', 'away', 'neutral'].includes(g.site),
        ) ||
        (q.event !== undefined && !text(q.event, 80))
      )
        hfail('schedule requests');
  }
  if (s.series !== undefined) {
    if (!s.series || typeof s.series !== 'object') hfail('series');
    for (const v of Object.values(s.series))
      if (
        !v ||
        !Array.isArray(v.w) ||
        v.w.length !== 2 ||
        !v.w.every((x) => integer(x, 0, 10000)) ||
        !Array.isArray(v.s) ||
        v.s.length !== 2 ||
        ![0, 1].includes(v.s[0]) ||
        !integer(v.s[1], 0, 10000) ||
        !Array.isArray(v.l) ||
        v.l.length !== 3 ||
        ![0, 1].includes(v.l[0]) ||
        !integer(v.l[1], 0, 10000) ||
        !integer(v.l[2], 0, 9999) ||
        !Array.isArray(v.m) ||
        v.m.length > 5 ||
        !v.m.every(
          (m) =>
            Array.isArray(m) &&
            m.length === 5 &&
            integer(m[0], 1900, 9999) &&
            [0, 1].includes(m[1]) &&
            integer(m[2], 0, 300) &&
            integer(m[3], 0, 300) &&
            ['c', 'n', 'e', 't', 'x'].includes(m[4]),
        )
      )
        hfail('series');
  }
  if (
    s.records !== undefined &&
    (!s.records ||
      !Array.isArray(s.records.season) ||
      !Array.isArray(s.records.career) ||
      s.records.season.length > 200 ||
      s.records.career.length > 200)
  )
    hfail('record book');
  if (
    s.alumni !== undefined &&
    (!Array.isArray(s.alumni) ||
      s.alumni.length > 400 ||
      s.alumni.some((a) => !a || !text(a.name, 80) || !Array.isArray(a.line)))
  )
    hfail('alumni');
  if (s.news !== undefined) {
    if (!s.news || typeof s.news !== 'object') hfail('news');
    for (const [t, list] of Object.entries(s.news))
      if (!schools.has(t) || !Array.isArray(list) || list.length > 40) hfail('news');
  }
  if (s.candidates !== undefined && (typeof s.candidates !== 'object' || !s.candidates))
    hfail('candidates');
  // the league's average player in each event (hoops/sim.ts): every value a rating or a share
  if (
    !s.norms ||
    typeof s.norms !== 'object' ||
    Object.values(s.norms).some((v) => !finite(v, 0, 99)) ||
    !['three', 'contest3', 'rimD', 'take', 's3', 'rim', 'dunk'].every((k) => k in s.norms)
  )
    hfail('norms');
  // the league's average rotation player in each skill (hoops/types.ts skills): every one a rating
  if (
    !s.skills ||
    typeof s.skills !== 'object' ||
    Object.values(s.skills).some((v) => !finite(v, 0, 99)) ||
    !['three', 'finish', 'dunk', 'contest', 'oreb', 'dreb', 'ft'].every((k) => k in s.skills)
  )
    hfail('skills');
  for (const [t, b] of Object.entries(s.boards))
    if (!schools.has(t) || !Array.isArray(b) || b.length > 40 || b.some((x) => !text(x, 80)))
      hfail('board');
}
const VENUE_ZONES = ['south', 'north', 'east', 'west'];
const VENUE_PIECES = ['deck', 'premium', 'students', 'renovation', 'board', 'concourse', 'lounge'];
/** A stadium or arena, zone by zone (venue.ts). */
function venueOk(v, sport) {
  return (
    !!v &&
    v.sport === sport &&
    integer(v.base, 500, 200000) &&
    !!v.zones &&
    Object.keys(v.zones).length === 4 &&
    VENUE_ZONES.every(
      (z) =>
        v.zones[z] &&
        integer(v.zones[z].deck, 0, 2) &&
        integer(v.zones[z].premium, 0, 2) &&
        finite(v.zones[z].age, 0, 10000),
    ) &&
    (v.students === null ? v.section === 0 : ['east', 'west'].includes(v.students)) &&
    integer(v.section, v.students === null ? 0 : 1, 2) &&
    integer(v.board, 0, 3) &&
    integer(v.concourse, 0, 3) &&
    integer(v.lounge, 0, 3) &&
    integer(v.opened, 0, 100000) &&
    (v.build === null ||
      (!!v.build &&
        (VENUE_ZONES.includes(v.build.slot) ||
          ['board', 'concourse', 'lounge'].includes(v.build.slot)) &&
        VENUE_PIECES.includes(v.build.piece) &&
        integer(v.build.level, 1, 3) &&
        finite(v.build.cost, 0) &&
        integer(v.build.finish, Y0, 10020) &&
        (v.build.donors === undefined || finite(v.build.donors, 0, v.build.cost)) &&
        (v.build.raising === undefined || v.build.raising === true)))
  );
}
function validateHoops(w) {
  const h = w.hoops;
  if (h === undefined) return;
  const sports = (w.sports || ['football']).filter((s) => s !== 'football');
  if (!h || !text(h.user, 80) || !Array.isArray(h.schools) || h.schools.length > 1000)
    hfail('state');
  for (const st of h.schools)
    if (
      !st ||
      !text(st.name, 80) ||
      !venueOk(st.venue, 'basketball') ||
      (st.project !== undefined &&
        (!st.project ||
          !['practice', 'strength'].includes(st.project.kind) ||
          !finite(st.project.cost, 0) ||
          !integer(st.project.finish, Y0, 10020))) ||
      (st.cash !== undefined && !finite(st.cash, -1e10, 1e10)) ||
      (st.ledger !== undefined && (!Array.isArray(st.ledger) || st.ledger.length > 2000)) ||
      (st.practice !== undefined && !integer(st.practice, 0, 3)) ||
      (st.strength !== undefined && !integer(st.strength, 0, 3)) ||
      (st.linked !== undefined &&
        (!Array.isArray(st.linked) ||
          st.linked.length > 15 ||
          st.linked.some((k) => !text(k, 40)))) ||
      (st.tree !== undefined &&
        (!st.tree ||
          !Array.isArray(st.tree.nodes) ||
          st.tree.nodes.length > 15 ||
          st.tree.nodes.some((k) => !text(k, 40)) ||
          !paidOk(st.tree)))
    )
      hfail('school state');
  if (h.past !== undefined) {
    if (!h.past || typeof h.past !== 'object') hfail('archive');
    for (const [k, list] of Object.entries(h.past))
      if (k !== 'mbb' || !Array.isArray(list) || list.length > 60) hfail('archive');
  }
  if (sports.includes('mbb') !== (h.mbb !== undefined)) hfail('sports');
  if (h.mbb) {
    hoopsSport(h.mbb, 'mbb');
    if (!h.mbb.programs[h.user]) hfail('school');
  }
}
