// Roster life: the NFL draft, the coaching market, support staff, facilities and
// recruiting visits. One full simulated season feeds the draft and carousel checks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const FB = require('../' + out + '/football.js');
const initial = newWorld({ name: 'Roster life', user: 'Coral Gables', seed: 'roster-life' });

let season;
function playedSeason() {
  if (season) return season;
  let w = E.act(initial, { type: 'settings', delegate: true });
  while (!(w.phase === 'playoff' && E.bracket(w).champion)) {
    w = E.act(
      w,
      w.phase === 'playoff' ? { type: 'simulateRound' } : { type: 'advance', target: w.week + 1 },
    );
  }
  const champion = w;
  w = E.act(w, { type: 'advance' });
  const beforeDepartures = w;
  w = E.act(w, { type: 'advance' });
  const afterDepartures = w;
  while (w.phase !== 'review') w = E.act(w, { type: 'advance' });
  const review = w;
  const next = E.act(w, { type: 'advance' });
  season = { champion, beforeDepartures, afterDepartures, review, next };
  return season;
}

test('the game has no injuries: every player who dressed is still available all season', () => {
  const { champion } = playedSeason();
  assert.ok(!champion.players.some((p) => 'injury' in p));
  const w = structuredClone(initial),
    game = w.season.games.find((g) => [g.home, g.away].includes(w.user)),
    best = E.roster(w)
      .filter((p) => p.position === 'QB')
      .sort((a, b) => b.ability - a.ability)[0];
  assert.ok(FB.startMatch(w, game).teams[w.user].players.some((p) => p.id === best.id));
});

test('strength and nutrition: football players fill out each year, more with the facility', () => {
  // Class years advance at departures, and players fill out right then.
  const { beforeDepartures: start } = playedSeason();
  const grow = (level) => {
    const w = structuredClone(start);
    E.schoolOf(w).strength = level;
    return E.act(w, { type: 'advance' });
  };
  const plain = grow(0),
    built = grow(3);
  let more = 0,
    lifted = 0;
  for (const p of E.roster(built)) {
    const a = plain.players.find((x) => x.id === p.id),
      b = start.players.find((x) => x.id === p.id);
    if (!a || !b || p.year === 0) continue;
    assert.ok(p.weight >= b.weight, 'weight only goes up: ' + p.name);
    assert.ok(p.height - b.height <= 1, 'an inch at most: ' + p.name);
    more += p.weight - a.weight;
    if (['OL', 'DL'].includes(p.position)) lifted += p.ability - a.ability;
  }
  assert.ok(more > 0, 'the facility adds muscle on top');
  assert.ok(lifted >= 0, 'the extra muscle never costs a lineman ability');
  E.validateWorld(built);
});

test('departures hold a seven-round NFL draft and record each pick', () => {
  const { afterDepartures: w, beforeDepartures } = playedSeason();
  const d = E.draftSummary(w);
  assert.equal(d.year, w.year);
  assert.equal(d.picks.length, 224);
  assert.deepEqual(
    d.picks.map((p) => p.n),
    Array.from({ length: 224 }, (_, i) => i + 1),
  );
  assert.ok(d.early >= 25 && d.early <= 150, 'early entrants drafted ' + d.early);
  assert.ok(d.picks.filter((p) => ['K', 'P'].includes(p.position)).length <= 6);
  // Drafted players left their schools and the archive keeps the pick.
  const drafted = new Set(d.picks.map((p) => p.id));
  assert.ok(!w.players.some((p) => drafted.has(p.id)));
  const alumni = w.alumni.filter((a) => a.year === w.year && a.draft);
  assert.equal(alumni.length, 224);
  for (const a of alumni.filter((a) => a.reason === 'NFL'))
    assert.ok(beforeDepartures.players.find((p) => p.id === a.id).year + 1 < 5);
  // Strong programs produce more picks, and recruits see that pipeline in development.
  assert.ok(d.schools[0].count >= 6);
  const top = d.schools[0].school,
    none = w.schools.find((s) => !d.schools.some((x) => x.school === s.name)).name,
    p = w.recruits[0],
    row = (school) =>
      E.fitBreakdown(w, p, { school, amount: 0, years: 1 }).rows.find(
        (r) => r.key === 'development',
      ).score;
  const plain = (school) => E.schoolOf(w, school).attributes.development;
  assert.ok(row(top) - plain(top) > row(none) - plain(none));
  assert.match(E.pickLabel(33), /Round 2, pick 1/);
  E.validateWorld(w);
});

test('unsigned players with expired deals stay on scholarship instead of leaving the sport', () => {
  const { afterDepartures, review } = playedSeason();
  const expiring = afterDepartures.players.filter(
      (p) => p.end <= afterDepartures.year + 1 && p.ability >= 60,
    ),
    stayed = expiring.filter((p) => {
      const now = review.players.find((x) => x.id === p.id);
      return now && now.school === p.school && now.salary === 0;
    });
  assert.ok(expiring.length > 100, 'expiring good players ' + expiring.length);
  assert.ok(stayed.length > 0, 'some stay unpaid');
  // Only schools over the roster limit cut, and only a few of their lowest-rated returners.
  const released = review.alumni.filter((a) => a.year === review.year && a.reason === 'Released');
  assert.ok(released.length < stayed.length / 4, released.length + ' released');
  const sizes = review.schools.map((s) => E.roster(review, s.name).length).sort((a, b) => a - b);
  assert.ok(sizes[sizes.length >> 1] >= 80, 'median roster ' + sizes[sizes.length >> 1]);
});

test('the transfer market holds portal players, not every CPU deal that ran out', () => {
  const { beforeDepartures, afterDepartures } = playedSeason();
  const cpu = (w, name) => !E.isHuman(w, name),
    before = beforeDepartures.players.filter((p) => cpu(beforeDepartures, p.school)),
    expiring = before.filter((p) => p.end <= beforeDepartures.year + 1).length,
    market = afterDepartures.transfers.filter((t) => cpu(afterDepartures, t.origin)).length;
  assert.ok(expiring > 1000, 'expiring CPU deals ' + expiring);
  assert.ok(market < expiring * 0.35, `market ${market} of ${expiring} expiring`);
  // CPU players who stayed out of the portal are signed through next season.
  const listed = new Set(afterDepartures.transfers.map((t) => t.player.id));
  assert.ok(
    afterDepartures.players.every(
      (p) =>
        !cpu(afterDepartures, p.school) || listed.has(p.id) || p.end > afterDepartures.year + 1,
    ),
  );
});

test('a player who signs with a new school through the portal counts the move', () => {
  const { afterDepartures } = playedSeason();
  assert.equal(afterDepartures.phase, 'transfers');
  const before = new Map(afterDepartures.players.map((p) => [p.id, p])),
    after = E.act(afterDepartures, { type: 'advance' }),
    moved = after.players.filter((p) => before.has(p.id) && before.get(p.id).school !== p.school);
  assert.ok(moved.length > 50, 'transfers ' + moved.length);
  for (const p of moved)
    assert.equal(p.transfers, (before.get(p.id).transfers ?? 0) + 1, p.name + ' counts the move');
  // Under the one-transfer rule those players can't enter the portal again.
  const P = require('../' + out + '/portal.js'),
    once = { ...after, settings: { ...after.settings, transferRule: 'once' } };
  assert.ok(moved.every((p) => !P.atRisk(once, p)));
});

test('staff-run programs sign transfers by position need, under any league transfer limit', () => {
  const { afterDepartures } = playedSeason(),
    user = afterDepartures.user,
    after = E.act(afterDepartures, { type: 'advance' }),
    taken = (w) => {
      const n = new Map();
      for (const t of w.transfers)
        if (t.commitment && t.commitment !== t.origin)
          n.set(t.commitment, (n.get(t.commitment) || 0) + 1);
      return n;
    };
  // Real college football has no transfer limit, so a league has none unless it picks one.
  assert.equal(after.settings.transferLimit, undefined);
  // A league that picks a limit holds every school to it, the person's included.
  const capped = E.act(E.act(afterDepartures, { type: 'settings', transferLimit: 10 }), {
    type: 'advance',
  });
  assert.ok(Math.max(...taken(capped).values()) <= 10);
  assert.throws(() => E.act(afterDepartures, { type: 'settings', transferLimit: 15 }));
  // A delegated school's staff re-signs its expiring players the way every CPU staff does, so
  // only its portal entrants are on the market.
  const own = afterDepartures.transfers.filter((t) => t.origin === user).length;
  assert.ok(own <= 20, user + ' players on the market ' + own);
  // One summary per school for the window, never a news item per signing.
  const window = after.news.filter((n) => !afterDepartures.news.some((x) => x.id === n.id));
  assert.ok(!window.some((n) => / signs with /.test(n.title)), 'no per-signing news');
  assert.ok(
    window.filter((n) => n.school === user && / adds \d+ transfers?$/.test(n.title)).length <= 1,
  );
});

test('a user roster that would collapse is flagged; staff picks wait on approval, walk-ons fill the floor', () => {
  let w = E.act(playedSeason().afterDepartures, { type: 'settings', delegate: false });
  // a school that recruited nobody: the staff's offers and signings from the season undone
  for (const p of [...w.recruits, ...w.transfers]) {
    p.offers = p.offers.filter((o) => o.school !== w.user);
    if (p.commitment === w.user && !p.player)
      Object.assign(p, { status: 'open', commitment: null });
  }
  w.players = w.players.filter(
    (p) => p.school !== 'Coral Gables' || p.position === 'QB' || p.year > 2,
  );
  assert.ok(E.roster(w).length < E.ROSTER_FLOOR - 10);
  assert.ok(E.decisionQueue(w).some((d) => /Roster projects to/.test(d.title)));
  while (w.phase !== 'final') {
    // in the transfer window the staff's retention picks lead their players' bids too
    if (w.phase === 'transfers')
      for (const x of E.staffSigningPicks(w)) {
        const mine = E.interestScore(w, x.recruit, {
          school: w.user,
          amount: x.amount,
          years: x.years,
        });
        for (const o of x.recruit.offers)
          assert.ok(mine > E.interestScore(w, x.recruit, o), x.recruit.name + ' would leave');
      }
    w = E.act(w, { type: 'advance' });
  }
  const picks = E.staffSigningPicks(w);
  assert.ok(picks.length > 0, 'the staff suggests signees');
  // every pick is a real offer: the staff never pads Approve All with $0 places
  assert.ok(
    picks.every((x) => x.amount > 0),
    'no $0 picks',
  );
  assert.equal(E.signingOutlook(w).staff, picks.length);
  // each pick leads its player's bids, so an approved pick signs
  for (const x of picks) {
    const mine = E.interestScore(w, x.recruit, {
      school: w.user,
      amount: x.amount,
      years: x.years,
    });
    for (const o of x.recruit.offers)
      assert.ok(
        mine > E.interestScore(w, x.recruit, o),
        x.recruit.name + ' would lose to ' + o.school,
      );
  }
  // the positions the roster plan is short at come first
  const short = new Set(
    E.rosterPlan(w)
      .filter((d) => d.shortage > 0)
      .map((d) => d.position),
  );
  if (picks.some((x) => short.has(x.recruit.position)))
    assert.ok(short.has(picks[0].recruit.position), 'needs lead the list');
  // a declined pick drops off the list for good, and only staff picks can be declined
  const declined = E.act(w, { type: 'declineStaff', id: picks[0].recruit.id });
  assert.ok(!E.staffSigningPicks(declined).some((x) => x.recruit.id === picks[0].recruit.id));
  assert.throws(() => E.act(declined, { type: 'declineStaff', id: picks[0].recruit.id }));
  E.validateWorld(declined);
  // nothing the staff picked signs without the person's approval
  let skipped = w;
  while (skipped.phase !== 'review') skipped = E.act(skipped, { type: 'advance' });
  const pickIds = new Set(picks.map((x) => x.recruit.id));
  assert.ok(
    !skipped.recruits.some((p) => pickIds.has(p.id) && p.commitment === w.user),
    'unapproved picks never sign',
  );
  assert.ok(!skipped.news.some((n) => /^Staff signed/.test(n.title)));
  assert.ok(E.roster(skipped).length >= E.ROSTER_FLOOR, 'walk-ons fill the floor');
  // approving them is an offer at the staff's price
  w = E.act(w, { type: 'approveStaff', kind: 'picks' });
  assert.ok(
    picks.every((x) =>
      w.recruits
        .find((p) => p.id === x.recruit.id)
        .offers.some((o) => o.school === w.user && o.amount === x.amount),
    ),
  );
  // Approve All leaves nothing pending: the list was the whole class
  assert.deepEqual(
    E.staffSigningPicks(w).map((x) => x.recruit.name),
    [],
  );
  while (w.phase !== 'review') w = E.act(w, { type: 'advance' });
  assert.deepEqual(
    w.recruits.filter((p) => pickIds.has(p.id) && p.commitment !== w.user).map((p) => p.name),
    [],
    'every approved pick signs',
  );
  assert.ok(E.roster(w).length >= E.ROSTER_FLOOR, 'roster ' + E.roster(w).length);
  assert.ok(E.depth(w).every((d) => d.players.length > 0));
  E.validateWorld(w);
});

test('expiring starters re-sign only when the person approves', () => {
  const { beforeDepartures } = playedSeason();
  const start = E.act(beforeDepartures, { type: 'settings', delegate: false }),
    suggested = E.staffResigns(start);
  assert.ok(suggested.length > 1, 'the staff suggests re-signings');
  // declining a suggestion takes him off the staff's list without re-signing him
  const declined = E.act(start, { type: 'declineStaff', id: suggested[0].id });
  assert.ok(!E.staffResigns(declined).some((p) => p.id === suggested[0].id));
  assert.ok(declined.players.find((p) => p.id === suggested[0].id).end <= start.year + 1);
  E.validateWorld(declined);
  // left alone, none of them is re-signed by the staff
  const skipped = E.act(start, { type: 'advance' });
  for (const p of suggested) {
    const now = skipped.players.find((x) => x.id === p.id);
    assert.ok(!now || now.school !== start.user || now.end <= start.year + 1, p.name);
  }
  assert.ok(!skipped.news.some((n) => /expiring starters? re-signed/.test(n.title)));
  // approved, each one re-signs for next season (an early draft entrant can still go pro)
  let w = start;
  for (const p of suggested) w = E.act(w, { type: 'resign', id: p.id });
  assert.throws(() => E.act(w, { type: 'resign', id: suggested[0].id }), /runs past next season/);
  const after = E.act(w, { type: 'advance' });
  let stayed = 0;
  for (const p of suggested) {
    const now = after.players.find((x) => x.id === p.id);
    if (now) {
      assert.equal(now.school, w.user);
      assert.equal(now.end, w.year + 2, p.name + ' re-signed');
      stayed++;
    } else
      assert.ok(
        after.alumni.some((a) => a.id === p.id && a.reason === 'NFL'),
        p.name + ' left only for the draft',
      );
  }
  assert.ok(stayed > 0);
});

test('every school has a head coach and coordinators, and the carousel moves coaches', () => {
  const w = initial;
  for (const s of w.schools) {
    const staff = E.staffOf(w, s.name);
    assert.ok(staff.HC && staff.OC && staff.DC, s.name);
    assert.equal(staff.HC.name, s.coach.name);
    assert.equal(staff.HC.rating, s.attributes.coaching);
  }
  const { review, next } = playedSeason();
  const moved = next.schools.filter(
    (s) => s.coach.name !== review.schools.find((x) => x.name === s.name).coach.name,
  );
  assert.ok(moved.length >= 1 && moved.length <= 50, 'head coach changes ' + moved.length);
  for (const s of next.schools) {
    const head = E.staffOf(next, s.name).HC;
    assert.equal(head.school, s.name);
    assert.equal(head.rating, s.attributes.coaching);
    assert.ok(head.end > next.year - 1);
  }
  const records = next.coaching.coaches.filter((c) => c.role === 'HC' && c.school);
  assert.ok(records.every((c) => c.wins + c.losses >= 12 || c.since === next.year));
  E.validateWorld(next);
});

test('hiring and extending coaches cost money and change the staff', () => {
  let w = structuredClone(initial);
  E.schoolOf(w).cash = 60000000;
  const market = E.coachingMarket(w, 'OC'),
    pick = market.find((o) => o.interested),
    cash = E.schoolOf(w).cash,
    old = E.staffOf(w).OC;
  // In season, only unattached coaches can be hired.
  assert.ok(market.every((o) => !o.coach.school));
  w = E.act(w, { type: 'hireCoach', id: pick.coach.id, role: 'OC', years: 3 });
  assert.equal(E.staffOf(w).OC.name, pick.coach.name);
  assert.equal(E.staffOf(w).OC.end, w.year + 3);
  assert.equal(
    E.schoolOf(w).cash,
    cash - Math.round(Math.max(0, old.end - w.year) * old.salary * 0.25),
  );
  assert.throws(() => E.act(w, { type: 'hireCoach', id: old.id, role: 'HC', years: 9 }));
  // An extension raises pay to the market and protects the coach from the next carousel.
  const head = E.staffOf(w).HC,
    extended = E.act(w, { type: 'extendCoach', role: 'HC', years: 5 });
  assert.equal(E.staffOf(extended).HC.end, w.year + 5);
  assert.ok(E.staffOf(extended).HC.salary >= head.salary);
  assert.equal(E.staffOf(extended).HC.retained, w.year);
  assert.equal(E.schoolOf(extended).coach.end, w.year + 5);
  // An "extension" that adds no years is refused, so it can't buy retention for free.
  assert.throws(
    () => E.act(extended, { type: 'extendCoach', role: 'HC', years: 5 }),
    /already runs through/,
  );
  // Unknown actions still fail.
  assert.throws(() => E.act(w, { type: 'coach', name: 'Old flow', score: 95 }), /Unknown action/);
});

test('support departments and new facilities are real uses for money', () => {
  let w = structuredClone(initial);
  E.schoolOf(w).cash = 100000000;
  const before = E.finance(w),
    profile = E.staffProfile(w);
  w = E.act(w, { type: 'supportStaff', department: 'performance', level: 3 });
  w = E.act(w, { type: 'supportStaff', department: 'recruiting', level: 3 });
  assert.ok(E.finance(w).spending > before.spending);
  assert.ok(E.staffProfile(w).development > profile.development);
  assert.ok(E.staffProfile(w).recruiting > profile.recruiting);
  assert.equal(E.visitSlots(w).official, 10);
  assert.throws(() => E.act(w, { type: 'supportStaff', department: 'performance', level: 5 }));

  const strength = E.act(w, { type: 'project', kind: 'strength' });
  assert.equal(E.schoolOf(strength).project.kind, 'strength');
  assert.equal(E.schoolOf(strength).cash, E.schoolOf(w).cash - E.projectQuote(w, 'strength').cost);
  const academic = E.act(w, { type: 'project', kind: 'academic' });
  assert.equal(E.schoolOf(academic).project.kind, 'academic');
  assert.throws(() => E.act(academic, { type: 'project', kind: 'strength' }), /in progress/);
  // Completed projects apply at the start of the next season.
  const { next } = playedSeason();
  assert.ok(next.schools.some((s) => s.project?.kind === 'strength' || (s.strength ?? 0) > 0));
  assert.ok(next.schools.filter((s) => s.name !== next.user).every((s) => s.support));
});

test('official visits ride on home games and lift a recruit’s view of the school', () => {
  let w = structuredClone(initial);
  const p = w.recruits.find((r) => r.stars >= 4 && r.status === 'open' && !(r.visits || []).length),
    option = E.visitOption(w, p);
  assert.equal(option.kind, 'official');
  assert.ok(option.available);
  const game = option.games[0],
    cash = E.schoolOf(w).cash,
    offer = { school: w.user, amount: 200000, years: 1 },
    fitBefore = E.fitBreakdown(w, p, offer).score;
  w = E.act(w, { type: 'visit', id: p.id, week: game.week });
  assert.equal(E.schoolOf(w).cash, cash - E.VISIT_COSTS.official);
  assert.throws(() => E.act(w, { type: 'visit', id: p.id, week: game.week }), /already/);
  w = E.act(w, { type: 'advance', target: game.week + 1 });
  const visited = w.recruits.find((r) => r.id === p.id),
    v = E.visitWith(visited, w.user);
  assert.ok(v.done);
  assert.equal(typeof v.impression, 'number');
  const fitAfter = E.fitBreakdown(w, visited, offer);
  assert.equal(fitAfter.visit, E.visitBonus(visited, w.user));
  assert.ok(Math.abs(fitAfter.score - fitBefore - fitAfter.visit) < 8);
  // CPU programs host their own blue-chip visits.
  assert.ok(initial.recruits.filter((r) => (r.visits || []).length).length > 100);
  // Standing turns the fit gap into an annual NIL figure.
  const s = E.recruitStanding(w, visited);
  assert.equal(s.exact, true);
  assert.match(E.standingText(s), /\$|lead|money alone|No competing/);
  E.validateWorld(w);
});

test('slots cap visits and campus visits resolve on national signing day', () => {
  let w = structuredClone(initial);
  const slots = E.visitSlots(w).official,
    open = w.recruits.filter((r) => r.status === 'open' && !(r.visits || []).length);
  for (const p of open.slice(0, slots)) w = E.act(w, { type: 'visit', id: p.id });
  assert.equal(E.visitsUsed(w, 'official'), slots);
  assert.equal(E.visitOption(w, open[slots]).available, false);
  assert.throws(() => E.act(w, { type: 'visit', id: open[slots].id }), /booked/);
  w = E.act(w, { type: 'cancelVisit', id: open[0].id });
  assert.equal(E.visitsUsed(w, 'official'), slots - 1);

  const { review } = playedSeason();
  const finals = review.recruits.filter((r) => (r.visits || []).some((v) => v.kind === 'campus'));
  assert.ok(finals.length > 0);
  assert.ok(finals.every((r) => r.visits.filter((v) => v.kind === 'campus').every((v) => v.done)));
});

test('a portal visit shows the real rival bids before the transfer deadline', () => {
  const { afterDepartures } = playedSeason();
  let w = structuredClone(afterDepartures);
  assert.equal(w.phase, 'transfers');
  E.schoolOf(w).cash = 100000000;
  // the staff booked this window's visits on autopilot; the player books his own here
  for (const t of w.transfers) t.visits = (t.visits || []).filter((v) => v.school !== w.user);
  const p = w.transfers.find(
    (t) =>
      t.status === 'open' &&
      !E.visitWith(t, w.user) &&
      t.offers.some((o) => o.school !== w.user) &&
      E.visitOption(w, t).available,
  );
  assert.ok(p, 'a transfer with rival offers');
  assert.ok(E.seenOffers(w, p).some((o) => !o.exact));
  w = E.act(w, { type: 'visit', id: p.id });
  const q = w.transfers.find((t) => t.id === p.id),
    v = E.visitWith(q, w.user);
  // He has visited and is still deciding, so the offer can be changed with the real numbers.
  assert.equal(w.phase, 'transfers');
  assert.equal(q.status, 'open');
  assert.ok(v.done);
  assert.equal(typeof v.impression, 'number');
  assert.ok(E.seenOffers(w, q).every((o) => o.exact));
  assert.equal(E.recruitStanding(w, q).exact, true);
  assert.equal(E.visitBonus(q, w.user), Math.max(-4, Math.min(10, v.impression)));
});

test('open offers hold their money: an offer past what is left is refused, so every offer out fits', () => {
  const { afterDepartures } = playedSeason();
  let w = structuredClone(afterDepartures);
  while (w.phase !== 'final') w = E.act(w, { type: 'advance' });
  // The staff's own board is made at the stop; take it off so the offers here are the only ones
  // holding the budget.
  for (const p of w.recruits)
    if (p.status === 'open') p.offers = p.offers.filter((o) => o.school !== w.user);
  const room = E.offerExposure(w).room,
    big = Math.floor((room * 0.6) / 1000) * 1000,
    small = Math.floor((room * 0.3) / 1000) * 1000,
    open = w.recruits
      .filter((p) => p.status === 'open')
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 60);
  // the best prospect this school can offer takes 60% of the room
  let first;
  for (const p of open)
    try {
      w = E.act(w, { type: 'offer', id: p.id, amount: big, years: 1 });
      first = p;
      break;
    } catch {
      // not eligible for this school
    }
  assert.ok(first, 'one offer fits');
  // a second 60% offer would put more out than the budget covers: it is refused
  const rest = open.filter((p) => p.id !== first.id);
  let refused = 0,
    second;
  for (const p of rest) {
    try {
      E.act(w, { type: 'offer', id: p.id, amount: big, years: 1 });
      assert.fail('an offer past what the open offers leave is refused');
    } catch (e) {
      if (/already hold/.test(e.message)) refused++;
      else continue;
    }
    // what is left still takes a smaller offer
    w = E.act(w, { type: 'offer', id: p.id, amount: small, years: 1 });
    second = p;
    break;
  }
  assert.equal(refused, 1);
  assert.ok(second, 'a smaller offer fits in what is left');
  // raising an offer counts only the others: the first can move within its own room
  w = E.act(w, { type: 'offer', id: first.id, amount: big + 1000, years: 1 });
  const x = E.offerExposure(w);
  assert.ok(x.total <= x.room, 'the offers out never pass the room');
  assert.deepEqual(x.atRisk, [], 'no offer out is at risk of running out');
  E.validateWorld(E.act(w, { type: 'advance' }));
});
test('early signing day counts and totals the same offers: the ones signing early', () => {
  let w = E.act(structuredClone(initial), { type: 'settings', delegate: true });
  const offered = [];
  for (const p of w.recruits
    .filter((p) => p.status === 'open' && !p.offers.some((o) => o.school === w.user))
    .sort((a, b) => b.rating - a.rating)) {
    if (offered.length === 3) break;
    try {
      w = E.act(w, { type: 'offer', id: p.id, amount: 100000 * (offered.length + 1), years: 1 });
      offered.push(p.id);
    } catch {
      // not eligible for this school
    }
  }
  assert.equal(offered.length, 3);
  w.phase = 'early';
  for (const p of w.recruits) if (offered.includes(p.id)) p.early = p.id === offered[1];
  const x = E.offerExposure(w);
  assert.equal(x.offers, 1);
  assert.equal(x.later, 2);
  assert.equal(x.total, 200000);
});

test('the four-game rule keeps a season for players who appear in four or fewer games', () => {
  const { champion, beforeDepartures, afterDepartures } = playedSeason();
  const mine = champion.players.filter((p) => p.school === 'Coral Gables');
  assert.ok(
    mine.some((p) => p.games >= 10),
    'starters appear in most games',
  );
  const light = mine.filter(
    (p) => !p.redshirt && !p.redshirted && p.year < 4 && (p.games || 0) <= 4,
  );
  assert.ok(light.length > 0, 'some reserves barely play');
  const settled = new Map(beforeDepartures.players.map((p) => [p.id, p]));
  for (const p of light) assert.equal(settled.get(p.id).redshirt, true, p.name + ' keeps the year');
  const heavy = mine.find((p) => !p.redshirt && (p.games || 0) > 4);
  assert.equal(settled.get(heavy.id).redshirt, false);
  assert.ok(beforeDepartures.news.some((n) => n.detail.startsWith('Four-game rule')));
  const after = new Map(afterDepartures.players.map((p) => [p.id, p]));
  for (const p of light.filter((p) => after.has(p.id))) {
    const q = after.get(p.id);
    assert.equal(q.played, p.played, 'the season does not count');
    assert.equal(q.redshirted, true);
    assert.equal(q.games, undefined);
  }
});

test('saved depth preferences survive the offseason four-game redshirt reset', () => {
  const { champion } = playedSeason();
  const light = champion.players.filter(
      (p) =>
        p.school === champion.user &&
        !p.redshirt &&
        !p.redshirted &&
        p.year < 3 &&
        (p.games || 0) <= 4 &&
        !['K', 'P'].includes(p.position),
    ),
    depth = {};
  for (const p of light) if ((depth[p.position] ??= []).length < 15) depth[p.position].push(p.id);
  let w = E.act(champion, { type: 'scheme', patch: { depth } });
  w = E.act(w, { type: 'advance' });
  // The season is archived and the four-game rule has marked them; the plan keeps them.
  assert.ok(light.some((p) => w.players.find((q) => q.id === p.id).redshirt));
  w = E.act(w, { type: 'advance' });
  const kept = w.football.teams[w.user].depth;
  const stayed = Object.values(depth)
    .flat()
    .filter((id) => w.players.some((p) => p.id === id && p.school === w.user));
  assert.ok(stayed.length > 0, 'some returning players stay');
  for (const id of stayed) {
    const p = w.players.find((p) => p.id === id);
    assert.equal(p.redshirt, false);
    assert.ok((kept[p.position] || []).includes(id), p.name + ' keeps his depth preference');
  }
});

test('a player can redshirt during the season until he has played five games', () => {
  const w = structuredClone(initial);
  w.week = 6;
  const [a, b] = w.players.filter(
    (p) => p.school === 'Coral Gables' && p.year < 4 && !p.redshirted,
  );
  a.games = 4;
  b.games = 5;
  const next = E.act(w, { type: 'redshirt', id: a.id });
  assert.equal(next.players.find((p) => p.id === a.id).redshirt, true);
  assert.throws(() => E.act(w, { type: 'redshirt', id: b.id }), /Only players with 4 or fewer/);
  assert.match(E.redshirtBlock(w, b), /Played 5 games/);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

test('the going rate never drops to zero for the best players: a staff pick is never a placeholder', () => {
  const w = structuredClone(initial),
    rates = Array.from({ length: 21 }, (_, i) => E.marketPay(w, i * 5));
  // a better player never goes for less, and the very top takes the rate of the band below it
  for (let i = 1; i < rates.length; i++) assert.ok(rates[i] >= rates[i - 1], 'band ' + i);
  assert.ok(rates[20] > 0);
  const best = [...w.recruits].sort((a, b) => b.rating - a.rating)[0];
  assert.ok(
    E.suggestedOffer(w, best) >= E.marketPay(w, 90),
    best.name + ' at ' + E.suggestedOffer(w, best),
  );
});
