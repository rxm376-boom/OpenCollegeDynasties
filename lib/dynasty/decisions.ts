import * as E from './engine';
import { hoopsUser } from './hoops/index';
/** One fact before and after. With `max`, the two sides are levels out of it, shown as pips. */
export type DecisionRow = { label: string; before: string; after: string; max?: number };
export type DecisionPreview = {
  title: string;
  rows: DecisionRow[];
  years: { year: number; commitment: number; remaining: number }[];
  notes: string[];
  errors: string[];
  canConfirm: boolean;
};
export function previewDecision(w: E.World, action: E.Action): DecisionPreview {
  const s = E.schoolOf(w),
    b = E.budget(w),
    offseason = ['departures', 'transfers', 'development', 'final', 'review'].includes(w.phase),
    offset = offseason ? 1 : 0,
    p: DecisionPreview = {
      title: 'Decision preview',
      rows: [],
      years: [],
      notes: [],
      errors: [],
      canConfirm: true,
    },
    row = (label: string, before: string | number, after: string | number, max?: number) =>
      p.rows.push({ label, before: String(before), after: String(after), max }),
    cash = (cost: number) => {
      row('School funds', E.money(s.cash), E.money(s.cash - cost));
      if (cost > s.cash) p.errors.push('School funds do not cover the upfront cost.');
    },
    num = Number(action.amount),
    scenario = (school: E.School) => ({
      ...w,
      schools: w.schools.map((x) => (x.name === s.name ? school : x)),
    }),
    base = () => E.finance(w, w.user, offset),
    // Donor campaign and loan rows shared by every facility project.
    funding = (cost: number) => {
      const campaign = action.campaign === true,
        share = campaign ? E.campaignShare(s.audience?.fanSupport ?? s.attributes.appeal) : 0,
        donors = Math.round((cost * share) / 100),
        owed = cost - donors,
        loanYears = Number(action.loanYears) || 0;
      if (campaign) row('Donor campaign', '—', share + '% (' + E.money(donors) + ')');
      if (loanYears) {
        const borrowed = Math.ceil(owed / 1000000) * 1000000,
          limit = E.loanLimit(base().income),
          owedNow = E.loanDebt(s),
          rate = E.loanRate(E.conferenceOf(w, w.user)?.tier === 'power', owedNow, limit);
        row('Loan', '—', E.money(borrowed) + ' · ' + loanYears + ' yrs at ' + rate + '%');
        row(
          'Yearly loan payment',
          '—',
          E.money(Math.ceil(borrowed / loanYears) + Math.round((borrowed * rate) / 100)),
        );
        if (owedNow + borrowed > limit)
          p.errors.push('Your school can owe up to one season’s income (' + E.money(limit) + ').');
      } else cash(owed);
      return { campaign };
    };
  switch (action.type) {
    case 'offer': {
      p.title = 'If this player accepts';
      const recruit = [...w.recruits, ...w.transfers].find((r) => r.id === action.id),
        amount = Math.round(Number(action.amount)),
        years = Number(action.years);
      if (!recruit) {
        p.errors.push('This player is no longer available.');
        break;
      }
      if (
        !Number.isFinite(amount) ||
        amount < 0 ||
        !Number.isInteger(years) ||
        years < 1 ||
        years > E.maxTerm(recruit.player || null)
      ) {
        p.errors.push('Choose a valid annual amount and eligible contract length.');
        break;
      }
      if (recruit.cut && recruit.origin === w.user) {
        p.errors.push('You cut this player. Only other schools can sign him.');
        break;
      }
      const own = recruit.origin === w.user,
        fee = own ? 0 : recruit.fee,
        old = recruit.offers.find((o) => o.school === w.user);
      row('Annual package', old ? E.money(old.amount) : 'No offer', E.money(amount));
      row('Total package', '—', E.money(amount * years));
      row('Roster openings', b.spots, own ? b.spots : b.spots - 1);
      if (!own && b.spots <= 0) p.errors.push('There is no future roster place for this player.');
      if (fee) {
        row('Upfront transfer termination', E.money(0), E.money(fee));
        cash(fee);
        row('Net player pay / year', '—', E.money(Math.max(0, amount - fee / years)));
      }
      for (let i = 0; i < years; i++) {
        const credit =
            own && recruit.player && recruit.player.end > w.year + 1 + i
              ? recruit.player.salary
              : 0,
          remaining = E.financialBidRoom(w, w.user, i) + credit - amount;
        p.years.push({ year: w.year + 1 + i, commitment: amount, remaining });
        if (remaining < 0) p.errors.push('The ' + (w.year + 1 + i) + ' player budget is exceeded.');
      }
      break;
    }
    case 'nil': {
      p.title = 'Player budget allocation';
      if (!Number.isFinite(num) || num < 0 || num > Math.max(0, s.cash) + s.nil)
        p.errors.push('Choose an allocation within school resources.');
      if (num > E.shareRoom(w, w.user)) p.errors.push(E.capMessage(w, w.user));
      const floor = Math.max(
        b.current - E.collectiveIncome(w, w.user),
        ...Array.from({ length: 5 }, (_, i) => s.nil - E.futureBudget(w, w.user, i)),
      );
      if (num < floor)
        p.errors.push(
          'Existing player commitments must remain funded: at least ' + E.money(floor) + '.',
        );
      const collective = E.collectiveIncome(w, w.user),
        most = Math.min(E.shareRoom(w, w.user), Math.max(0, s.cash) + s.nil);
      row('School revenue sharing', E.money(s.nil), E.money(num));
      row('Booster collective (on top)', E.money(collective), E.money(collective));
      row('Total for player pay', E.money(s.nil + collective), E.money(num + collective));
      row('Open for next season', E.money(b.available), E.money(b.available + num - s.nil));
      row('School funds now', E.money(s.cash), E.money(s.cash));
      p.notes.push('You can set ' + E.money(Math.max(0, floor)) + ' to ' + E.money(most) + '.');
      break;
    }
    case 'ticket':
    case 'gameTicket': {
      p.title = 'Ticket pricing outlook';
      if (!Number.isFinite(num) || num < 10 || num > 250) {
        p.errors.push('Ticket prices must be $10–$250.');
        break;
      }
      let after = scenario({ ...s, ticket: num });
      if (action.type === 'gameTicket') {
        const g = w.season.games.find((g) => g.id === action.id);
        if (!g || g.home !== w.user || g.week < w.week || g.gate || w.phase !== 'regular') {
          p.errors.push('Choose an upcoming home game.');
          break;
        }
        after = {
          ...w,
          season: {
            ...w.season,
            games: w.season.games.map((x) => (x.id === g.id ? { ...x, ticketPrice: num } : x)),
          },
        };
        row('Game ticket price', '$' + (g.ticketPrice ?? s.ticket), '$' + num);
      } else row('Default ticket price', '$' + s.ticket, '$' + num);
      const a = base(),
        f = E.finance(after, w.user, offset);
      row('Season ticket income', E.money(a.tickets), E.money(f.tickets));
      row(
        'Average home attendance',
        a.attendance.toLocaleString('en-US'),
        f.attendance.toLocaleString('en-US'),
      );
      row('Projected season net', E.money(a.net), E.money(f.net));
      break;
    }
    case 'hoopsProject': {
      const v = E.arenaProject(w, action.kind === 'strength' ? 'strength' : 'practice');
      p.title = v.label;
      if (v.blocked) p.errors.push(v.blocked);
      const { campaign } = funding(v.cost);
      row('Opens', '—', String(v.finish + (campaign ? 1 : 0)));
      row(v.what, v.before, v.after, 3);
      break;
    }
    case 'venueBuild': {
      const sport: E.VenueSport = action.sport === 'basketball' ? 'basketball' : 'football',
        school = sport === 'football' ? w.user : hoopsUser(w),
        q = E.venuePlan(w, sport, school, action.slot as E.VenueSlot, action.piece as E.VenuePiece),
        v = E.venueOf(w, sport, school);
      p.title = E.VENUE_NAME[sport] + ' ' + q.label;
      if (q.blocked) p.errors.push(q.blocked);
      const { campaign } = funding(q.cost);
      row('Opens', '—', String(q.finish + (campaign ? 1 : 0)));
      if (q.closes) row('Seats closed while it is built', '—', q.closes.toLocaleString('en-US'));
      const seatsNow = E.venueSeats(v);
      if (q.seats)
        row(
          'Seats',
          seatsNow.toLocaleString('en-US'),
          (seatsNow + q.seats).toLocaleString('en-US'),
        );
      else if (q.piece !== 'renovation' && q.piece !== 'students')
        row(q.label + ' level', q.level - 1, q.level, E.VENUE_MAX[q.piece]);
      const lift = E.venueOpeningLift(v, { ...q, cost: q.cost });
      if (lift.facilities) row('Facilities', '—', '+' + lift.facilities);
      if (lift.fans) row('Fan support', '—', '+' + lift.fans);
      row('Added annual upkeep', E.money(0), E.money(q.upkeep));
      const lost = q.lost,
        payback = E.venuePayback(q.worth, campaign ? q.cost - q.donors : q.cost, lost);
      if (lost) row('Gate lost while it is built', '—', E.money(lost));
      row('Yearly value once open', '—', E.money(q.worth));
      row(
        'Payback',
        '—',
        payback ? payback + (payback === 1 ? ' season' : ' seasons') : 'Doesn’t pay back',
      );
      break;
    }
    case 'project': {
      const kind = E.PROJECT_KINDS.includes(action.kind as E.ProjectKind)
          ? (action.kind as E.ProjectKind)
          : 'training',
        q = E.projectQuote(w, kind),
        blocked = E.projectAvailable(w, kind);
      p.title = E.PROJECT_LABELS[kind];
      if (blocked) p.errors.push(blocked);
      const { campaign } = funding(q.cost);
      row('Construction completes', '—', String(q.finish + (campaign ? 1 : 0)));
      if (kind === 'strength')
        row('Strength and nutrition level', s.strength ?? 0, (s.strength ?? 0) + 1, 3);
      else if (kind === 'academic')
        row(
          'Academics grade',
          E.grade(s.attributes.academics ?? 64),
          E.grade(Math.min(97, (s.attributes.academics ?? 64) + q.gain)),
        );
      else {
        row(
          'Facilities grade',
          E.grade(s.attributes.facilities),
          E.grade(Math.min(100, s.attributes.facilities + q.gain)),
        );
        row(
          'Development grade',
          E.grade(s.attributes.development),
          E.grade(Math.min(100, s.attributes.development + Math.max(1, Math.round(q.gain / 2)))),
        );
      }
      row('Added annual upkeep', E.money(0), E.money(q.maintenance));
      p.notes.push(
        kind === 'strength'
          ? 'Each level adds 2 pounds of muscle a year to every player, in both sports.'
          : kind === 'academic'
            ? 'Academics is a recruiting priority for many prospects. The center is endowed, with no upkeep.'
            : campaign
              ? 'Boosters cover their share; the project opens a season later. Upkeep begins on completion.'
              : 'Construction is paid now. Facilities and upkeep begin on completion.',
      );
      break;
    }
    case 'hireCoach': {
      const role = String(action.role || 'HC') as E.CoachRole,
        years = Number(action.years) || (role === 'HC' ? 5 : 3),
        t = E.hireTerms(w, String(action.id), role, years);
      p.title = E.ROLE_LABELS[role] + ' hire';
      p.errors.push(...t.errors);
      if (!t.coach) break;
      cash(t.release + t.fee);
      if (t.current)
        row('Termination payment', E.money(0), E.money(t.release) + ' to ' + t.current.name);
      if (t.fee) row('Buyout paid to ' + t.coach.school, E.money(0), E.money(t.fee));
      row(E.ROLE_LABELS[role], t.current?.name || 'Vacant', t.coach.name);
      row('Annual salary', E.money(t.current?.salary || 0), E.money(t.salary));
      row(
        role === 'HC' ? 'Coaching' : 'Coordinator rating',
        t.current ? E.grade(t.current.rating) : '—',
        E.grade(t.coach.rating),
      );
      const after = E.hireScenario(w, t.coach.id, role);
      row(
        'Game preparation',
        E.grade(E.staffProfile(w).coaching),
        E.grade(E.staffProfile(after).coaching),
      );
      if (role === 'HC') {
        row('Staff specialty', E.staffProfile(w).style, E.staffProfile(after).style);
        row(
          'Recruiting evaluation',
          E.grade(E.staffProfile(w).recruiting),
          E.grade(E.staffProfile(after).recruiting),
        );
        row(
          'Development environment',
          E.grade(E.staffProfile(w).development),
          E.grade(E.staffProfile(after).development),
        );
      }
      row('Contract ends', t.current?.end ?? '—', w.year + years);
      break;
    }
    case 'promiseRole':
    case 'retentionRaise': {
      const player = w.players.find((x) => x.id === action.id && x.school === w.user),
        raise = action.type === 'retentionRaise';
      p.title = raise ? 'Retention raise' : 'Promise a bigger role';
      if (!player || !E.retentionOpen(w)) {
        p.errors.push('Retention talks happen after the regular season, before departures.');
        break;
      }
      const amount = Math.round(num),
        before = E.portalRisk(w, player),
        after = E.portalRisk(
          w,
          player,
          raise ? { salary: player.salary + amount, raised: w.year } : E.promiseRole(w, player),
        ),
        pct = (n: number) => Math.round(n * 100) + '%';
      row('Chance he enters the portal', pct(before.chance), pct(after.chance));
      if (raise) {
        const years = E.raiseYears(w, player);
        row('Annual pay', E.money(player.salary), E.money(player.salary + amount));
        row('Raise over the contract', '—', E.money(amount * years));
        if (player.raised === w.year) p.errors.push('He already received a raise this year.');
        if (!Number.isFinite(amount) || amount < E.minimumRaise(player))
          p.errors.push('A raise must be at least ' + E.money(E.minimumRaise(player)) + ' a year.');
        else if (amount > E.raiseRoom(w, player))
          p.errors.push('The raise does not fit the player budget for every remaining year.');
        p.notes.push(
          `Pays from next season through ${player.end - 1}. Going rate for his ability: ${E.money(E.marketPay(w, player.ability))} a year.`,
        );
      } else {
        const used = E.promisesUsed(w);
        row('Promises made this year', used, used + 1);
        if (player.promised === w.year) p.errors.push('You already made him this promise.');
        if (used >= E.PROMISES)
          p.errors.push(`You can make ${E.PROMISES} promises of a bigger role a year.`);
        p.notes.push(
          'If he does not start most games next season, he is much more likely to leave the year after.',
        );
      }
      break;
    }
    case 'extendCoach': {
      const role = String(action.role || 'HC') as E.CoachRole,
        t = E.extensionTerms(w, role, Number(action.years) || 4);
      p.title = 'Contract extension';
      p.errors.push(...t.errors);
      if (!t.coach) break;
      row('Annual salary', E.money(t.coach.salary), E.money(t.salary));
      row('Contract ends', t.coach.end, t.end);
      if (E.hotCoach(t.coach))
        p.notes.push('Bigger programs are watching. An extension keeps him through the carousel.');
      break;
    }
    case 'supportStaff': {
      const dept = String(action.department) as 'recruiting' | 'performance',
        level = Number(action.level),
        current = E.supportOf(s)[dept];
      p.title = dept === 'recruiting' ? 'Recruiting department' : 'Performance staff';
      if (!(dept in E.SUPPORT_COSTS) || ![0, 1, 2, 3].includes(level)) {
        p.errors.push('Choose a department and a level.');
        break;
      }
      row('Staffing', E.SUPPORT_LEVELS[current], E.SUPPORT_LEVELS[level]);
      row(
        'Annual cost vs standard',
        E.money(E.SUPPORT_COSTS[dept][current]),
        E.money(E.SUPPORT_COSTS[dept][level]),
      );
      break;
    }
    case 'cut': {
      const player = w.players.find((x) => x.id === action.id && x.school === w.user);
      p.title = 'Cut player';
      if (!player) {
        p.errors.push('Choose a player on your roster.');
        break;
      }
      const fee = E.termination(w, player);
      cash(fee);
      row('Contract payout', E.money(0), E.money(fee));
      row('Roster size', E.roster(w).length, E.roster(w).length - 1);
      row('Player annual salary', E.money(player.salary), E.money(0));
      if (E.roster(w).filter((x) => x.position === player.position).length === 1)
        p.notes.push('This leaves no ' + player.position + ' on your roster.');
      break;
    }
    case 'sponsor': {
      const years = Number(action.years),
        income = E.sponsorOffer(w, w.user, years);
      p.title = 'Sponsorship agreement';
      if (![1, 3, 5].includes(years) || (s.sponsor && s.sponsor.end > w.year))
        p.errors.push('The selected sponsorship is unavailable.');
      row(
        'Annual sponsorship',
        E.money(s.sponsor && s.sponsor.end > w.year ? s.sponsor.annual : 0),
        E.money(income),
      );
      row('Contract ends', s.sponsor?.end || '—', w.year + years);
      break;
    }
    case 'media': {
      const c = w.conferences.find((c) => c.id === action.conference) || E.conferenceOf(w, w.user)!,
        proposal = E.mediaProposals(w, c).find(
          (x) => x.years === Number(action.years) && x.partner === (action.partner || 'cable'),
        );
      p.title = 'TV agreement';
      if (!proposal) {
        p.errors.push('Choose a listed offer.');
        break;
      }
      if (c.tv!.end > w.year) p.errors.push('The current TV agreement is still active.');
      row('Annual conference pool', E.money(c.tv!.annual), E.money(proposal.annual));
      if (c.teams.includes(w.user))
        row(
          'Your projected annual TV share',
          E.money(E.contractPayouts(w, c)[w.user] || 0),
          E.money(E.proposalPayout(w, c, proposal.annual, proposal.reach)[w.user] || 0),
        );
      row('Contract ends', c.tv!.end, w.year + proposal.years);
      row(
        'Audience reach',
        c.tv!.reach > 1 ? 'Wider' : c.tv!.reach < 1 ? 'Narrower' : 'Standard',
        proposal.reach > 1 ? 'Wider' : proposal.reach < 1 ? 'Narrower' : 'Standard',
      );
      break;
    }
    case 'mediaRules': {
      const c = w.conferences.find((c) => c.id === action.conference),
        weights = action.weights as { equal: number; audience: number; performance: number };
      p.title = 'Conference distribution';
      if (
        !c ||
        !weights ||
        Object.values(weights).some((n) => !Number.isFinite(n) || n < 0) ||
        Math.abs(weights.equal + weights.audience + weights.performance - 100) > 0.00001
      ) {
        p.errors.push('Payout weights must total 100%.');
        break;
      }
      const next = { ...c, tv: { ...c.tv!, weights } },
        before = E.contractPayouts(w, c),
        after = E.distributePool(w, next);
      row('Annual conference pool', E.money(c.tv!.annual), E.money(c.tv!.annual));
      if (c.teams.includes(w.user))
        row(
          'Your projected annual share',
          E.money(before[w.user] || 0),
          E.money(after[w.user] || 0),
        );
      row(
        'Distribution',
        c.tv!.weights.equal + ' / ' + c.tv!.weights.audience + ' / ' + c.tv!.weights.performance,
        weights.equal + ' / ' + weights.audience + ' / ' + weights.performance,
      );
      p.notes.push('Percentages are equal / audience / results.');
      break;
    }
    case 'requestConference':
    case 'acceptConference':
    case 'joinConference': {
      const response = w.membership?.responses.find(
          (r) => r.id === action.id && r.school === w.user && r.year === w.year,
        ),
        target = w.conferences.find((c) => c.id === (response?.to || action.conference));
      p.title =
        action.type === 'requestConference' ? 'Membership application' : 'Conference membership';
      if (!target || target.teams.includes(w.user)) {
        p.errors.push('Choose another conference.');
        break;
      }
      const a = E.applicationAssessment(w, w.user, target),
        m = a.preview;
      row('Conference', E.conferenceOf(w, w.user)!.name, target.name);
      row('Annual TV share', E.money(m.before), E.money(m.after));
      row('Destination annual TV pool', E.money(m.to.beforePool), E.money(m.to.afterPool));
      row('Source annual TV pool', E.money(m.from.beforePool), E.money(m.from.afterPool));
      row('Incumbent average change', '—', (m.memberGain >= 0 ? '+' : '') + E.money(m.memberGain));
      row('Exit settlement', '—', E.money(m.exitFee));
      if (w.phase !== 'review') p.errors.push('Membership decisions open during offseason review.');
      if (action.type === 'requestConference') {
        row('School funds now', E.money(s.cash), E.money(s.cash));
      } else {
        cash(m.exitFee);
        if (
          !response ||
          !['invited', 'approved'].includes(response.status) ||
          response.from !== E.conferenceOf(w, w.user)!.id
        )
          p.errors.push('An open invitation or approved application is required.');
        if (!a.eligible) p.errors.push(a.reason);
      }
      break;
    }
    case 'schedulePlan':
    case 'editGame':
    case 'undoSchedule':
    case 'rules':
      p.title = 'Published schedule';
      p.errors.push('The published schedule is locked. Plan next season in offseason scheduling.');
      break;
    case 'advance': {
      p.title = 'Signing-day review';
      const pool = w.phase === 'transfers' ? w.transfers : w.recruits,
        offers = pool.filter(
          (r) => r.status === 'open' && r.offers.some((o) => o.school === w.user),
        );
      row('Outstanding offers', '—', offers.length);
      row('Future roster openings', '—', b.spots);
      row('Player budget next season', '—', E.money(b.available));
      row('Signed incoming commitments', '—', E.money(b.signed));
      if (!offers.length && b.spots > 0)
        p.notes.push('No offers are out. Only walk-ons join you on signing day.');
      break;
    }
    default:
      p.title = 'Review your decision';
  }
  p.errors = [...new Set(p.errors)];
  p.canConfirm = p.errors.length === 0;
  return p;
}
