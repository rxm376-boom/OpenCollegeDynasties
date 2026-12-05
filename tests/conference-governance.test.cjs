const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  C = require('../' + dir + '/conferences.js'),
  TV = require('../' + dir + '/media.js'),
  DIV = require('../' + dir + '/divisions.js');
const initial = newWorld({
    name: 'Conference acceptance',
    user: 'Coral Gables',
    // A seed whose first offseason window has an invitation to accept.
    seed: 'h',
  }),
  copy = () => structuredClone(initial);
function window() {
  const w = copy();
  w.phase = 'review';
  C.openMembershipWindow(w);
  return w;
}
function fixture() {
  const w = window(),
    // an FBS school moving between FBS conferences (moving up from the FCS also pays the
    // reclassification fee)
    r = w.membership.responses.find(
      (r) =>
        r.status === 'invited' &&
        !DIV.isFcsNow(w, r.school) &&
        C.membershipAssessment(
          w,
          r.school,
          w.conferences.find((c) => c.id === r.to),
        ).affordable,
    );
  assert.ok(r);
  w.user = r.school;
  return { w, r, c: w.conferences.find((c) => c.id === r.to) };
}
test('strategic grades use geography, rivalry, market overlap and recruiting state production', () => {
  const w = copy(),
    c = E.conferenceOf(w, 'State of Ohio'),
    a = C.strategicFit(w, 'Coral Gables', c),
    b = C.strategicFit(w, 'South Bend', c);
  assert.equal(a.rows.length, 6);
  assert.ok(a.rows.every((r) => Number.isFinite(r.score) && r.score >= 0 && r.score <= 100));
  assert.ok(
    b.rows.find((r) => r.label === 'Geographic fit').score >
      a.rows.find((r) => r.label === 'Geographic fit').score,
  );
  const before = C.strategicFit(w, 'Coral Gables', c);
  w.rivalryOverrides = [{ a: 'Coral Gables', b: c.teams[0], enabled: true }];
  assert.ok(
    C.strategicFit(w, 'Coral Gables', c).rows.find((r) => r.label === 'Rivalry fit').score >
      before.rows.find((r) => r.label === 'Rivalry fit').score,
  );
  const texas = C.strategicFit(w, 'Texas', c).rows.find(
      (r) => r.label === 'Recruiting footprint',
    ).score,
    akron = C.strategicFit(w, 'Akron', c).rows.find(
      (r) => r.label === 'Recruiting footprint',
    ).score;
  assert.ok(texas > akron);
  const regional = C.strategicFit(w, 'Coral Gables', c).score;
  c.governance.strategy = 'national';
  assert.notEqual(C.strategicFit(w, 'Coral Gables', c).score, regional);
});
test('conference windows issue deterministic, bounded invitations only to qualifying candidates', () => {
  const a = window(),
    b = window();
  assert.deepEqual(a.membership.responses, b.membership.responses);
  assert.ok(a.membership.responses.length > 0);
  for (const c of a.conferences) {
    const offers = a.membership.responses.filter((r) => r.to === c.id);
    assert.ok(offers.length <= c.governance.entries);
    for (const r of offers) assert.ok(C.membershipAssessment(a, r.school, c).eligible);
  }
  const before = JSON.stringify(a.membership);
  C.openMembershipWindow(a);
  assert.equal(JSON.stringify(a.membership), before);
});
test('membership acceptance matches the financial preview and charges the fee once', () => {
  const { w, r, c } = fixture(),
    from = E.conferenceOf(w, w.user),
    cash = E.schoolOf(w).cash,
    treasury = from.treasury || 0,
    end = c.tv.end,
    partner = c.tv.partner;
  TV.settleMedia(w);
  const settled = structuredClone(w.season.mediaSettlement);
  const currentQuote = C.membershipAssessment(w, w.user, c);
  const next = E.act(w, { type: 'acceptConference', id: r.id });
  assert.equal(E.schoolOf(next).cash, cash - currentQuote.preview.exitFee);
  assert.equal(
    next.conferences.find((x) => x.id === from.id).treasury,
    treasury + currentQuote.preview.exitFee,
  );
  assert.equal(E.conferenceOf(next, next.user).id, c.id);
  assert.equal(E.conferenceOf(next, next.user).tv.annual, currentQuote.preview.to.afterPool);
  assert.equal(E.conferenceOf(next, next.user).tv.end, end);
  assert.equal(E.conferenceOf(next, next.user).tv.partner, partner);
  assert.equal(JSON.stringify(next.season.games), JSON.stringify(w.season.games));
  assert.deepEqual(next.season.mediaSettlement, settled);
  assert.equal(E.annualPayout(next, next.user), settled.payouts[next.user]);
  assert.throws(() => E.act(next, { type: 'acceptConference', id: r.id }), /no longer open/);
  assert.equal(new Set(next.conferences.flatMap((c) => c.teams)).size, 266);
  assert.ok(
    next.membership.responses.filter((x) => x.school === w.user && x.status === 'accepted')
      .length === 1,
  );
});
test('applications record approval or rejection without moving or charging the school', () => {
  let { w, r, c } = fixture();
  w.membership.responses = w.membership.responses.filter((x) => x.id !== r.id);
  const before = E.schoolOf(w).cash,
    conf = E.conferenceOf(w, w.user).id;
  w = E.act(w, { type: 'requestConference', conference: c.id });
  let answer = w.membership.responses.find((x) => x.school === w.user && x.to === c.id);
  assert.equal(answer.status, 'approved');
  assert.equal(E.schoolOf(w).cash, before);
  assert.equal(E.conferenceOf(w, w.user).id, conf);
  assert.throws(
    () => E.act(w, { type: 'requestConference', conference: c.id }),
    /already responded/,
  );
  w = E.act(w, { type: 'acceptConference', id: answer.id });
  assert.equal(E.conferenceOf(w, w.user).id, c.id);
  const x = copy();
  x.phase = 'review';
  const full = x.conferences.find((c) => !c.teams.includes(x.user));
  full.governance.target = full.teams.length;
  let y = E.act(x, { type: 'requestConference', conference: full.id });
  answer = y.membership.responses.find((r) => r.school === y.user && r.to === full.id);
  assert.equal(answer.status, 'rejected');
  assert.match(answer.reason, /target size/);
  assert.equal(E.schoolOf(y).cash, E.schoolOf(x).cash);
});
test('declines cannot be rerolled and acceptance rechecks stale policy and funding', () => {
  let { w, r, c } = fixture();
  const declined = E.act(w, { type: 'declineConference', id: r.id });
  assert.equal(declined.membership.responses.find((x) => x.id === r.id).status, 'declined');
  assert.throws(
    () => E.act(declined, { type: 'requestConference', conference: c.id }),
    /already responded/,
  );
  const closed = E.act(w, {
    type: 'conferencePolicy',
    conference: c.id,
    policy: { ...c.governance, target: c.teams.length },
  });
  assert.throws(() => E.act(closed, { type: 'acceptConference', id: r.id }), /target size/);
  const diluted = structuredClone(w);
  diluted.conferences.find((x) => x.id === c.id).tv.expansion = 'fixed';
  diluted.conferences.find((x) => x.id === c.id).governance.dilution = 0;
  assert.throws(() => E.act(diluted, { type: 'acceptConference', id: r.id }), /dilution/);
  const broke = structuredClone(w);
  E.schoolOf(broke).cash = 0;
  assert.throws(() => E.act(broke, { type: 'acceptConference', id: r.id }), /funds/);
  assert.throws(() => E.act(copy(), { type: 'requestConference', conference: c.id }), /offseason/);
  assert.throws(() => E.act(copy(), { type: 'joinConference', conference: c.id }), /Apply/);
});
test('CPU schools choose staying or the best viable offer, then expire the window', () => {
  const a = window(),
    candidate = a.membership.responses.find((r) => r.school !== a.user);
  TV.setDeal(E.conferenceOf(a, candidate.school).tv, 100000);
  TV.clearMediaCache(a);
  const b = structuredClone(a),
    before = new Map(a.schools.map((s) => [s.name, s.cash])),
    wasFcs = new Set(a.schools.filter((s) => DIV.isFcsNow(a, s.name)).map((s) => s.name)),
    funds =
      a.schools.reduce((n, s) => n + s.cash, 0) +
      a.conferences.reduce((n, c) => n + (c.treasury || 0), 0);
  C.closeMembershipWindow(a);
  C.closeMembershipWindow(b);
  assert.deepEqual(a.membership, b.membership);
  assert.deepEqual(a.conferences, b.conferences);
  // money only moves between schools and treasuries, but for the fee an FCS school pays to move up
  const promoted = a.membership.responses.filter(
    (r) => r.status === 'accepted' && wasFcs.has(r.school) && !DIV.isFcsNow(a, r.school),
  ).length;
  assert.equal(
    a.schools.reduce((n, s) => n + s.cash, 0) +
      a.conferences.reduce((n, c) => n + (c.treasury || 0), 0),
    funds - promoted * DIV.FBS_RECLASSIFICATION_FEE,
  );
  assert.ok(!a.membership.responses.some((r) => ['invited', 'approved'].includes(r.status)));
  const moves = a.membership.responses.filter((r) => r.status === 'accepted');
  assert.ok(moves.length > 0);
  assert.equal(new Set(moves.map((r) => r.school)).size, moves.length);
  assert.ok(moves.every((r) => r.school !== a.user));
  for (const c of a.conferences)
    assert.ok(moves.filter((r) => r.to === c.id).length <= c.governance.entries);
  for (const r of moves) {
    assert.ok(E.schoolOf(a, r.school).cash <= before.get(r.school));
    assert.equal(E.schoolOf(a, r.school).lastMove, a.year);
  }
  const snapshot = JSON.stringify(a);
  C.closeMembershipWindow(a);
  assert.equal(JSON.stringify(a), snapshot);
  E.validateWorld(a);
});
test('cooldowns, source-size floors, caps and per-member dilution constrain all voluntary movers', () => {
  const { w, c } = fixture();
  const s = E.schoolOf(w);
  s.lastMove = w.year;
  assert.match(C.membershipAssessment(w, w.user, c).reason, /three-year/);
  delete s.lastMove;
  const source = E.conferenceOf(w, w.user),
    rest = source.teams.filter((n) => n !== w.user).slice(5),
    other = w.conferences.find((x) => x.id !== source.id && x.id !== c.id);
  source.teams = source.teams.filter((n) => !rest.includes(n));
  other.teams.push(...rest);
  assert.match(C.membershipAssessment(w, w.user, c).reason, /six remaining/);
  const x = copy(),
    target = x.conferences.find((c) => !c.teams.includes(x.user));
  target.tv.expansion = 'fixed';
  target.governance.target = Math.min(24, target.teams.length + 2);
  const a = C.membershipAssessment(x, x.user, target);
  assert.ok(a.worstDilution > 0);
  assert.equal(a.eligible, false);
});
test('commissioner alignment expires live offers and saves keep membership state', () => {
  const { w } = fixture();
  assert.ok(w.membership.responses.length);
  // an athletic director can't redraw the map
  assert.throws(
    () => E.act(w, { type: 'alignment', conferences: structuredClone(w.conferences) }),
    /commissioner/,
  );
  w.commissioner = { conference: E.conferenceOf(w, w.user).id, since: w.year };
  delete w.conferenceBallots; // members' ballots belong to athletic director worlds
  const next = E.act(w, { type: 'alignment', conferences: structuredClone(w.conferences) });
  assert.ok(next.membership.responses.every((r) => !['invited', 'approved'].includes(r.status)));
  assert.deepEqual(E.loadWorld(JSON.parse(JSON.stringify(next))).membership, next.membership);
  const bad = structuredClone(w);
  bad.membership.responses[0].status = 'forced';
  assert.throws(() => E.validateWorld(bad), /membership/);
  const corrupt = structuredClone(w);
  corrupt.conferences[0].governance.dilution = 100;
  assert.throws(() => E.validateWorld(corrupt), /conference strategy/);
});
test('a complete next-season transition resolves CPU offers before generating membership-aware fixtures', () => {
  let w = window();
  w.settings.delegate = true;
  const oldGames = JSON.stringify(w.season.games);
  w = E.act(w, { type: 'advance' });
  assert.equal(w.year, 2027);
  assert.equal(w.phase, 'regular');
  assert.ok(w.membership.responses.every((r) => !['invited', 'approved'].includes(r.status)));
  for (const g of w.season.games.filter((g) => g.kind === 'conference'))
    assert.equal(E.conferenceOf(w, g.home).id, E.conferenceOf(w, g.away).id);
  assert.equal(new Set(w.conferences.flatMap((c) => c.teams)).size, 266);
  assert.notEqual(JSON.stringify(w.season.games), oldGames);
  E.validateWorld(w);
});
test('starting alignment accepts conference strategies before any season or offers are generated', () => {
  const alignment = E.alignments(),
    c = alignment.find((c) => c.teams.includes('Coral Gables'));
  c.governance = { strategy: 'national', target: 20, entries: 3, dilution: 0.025 };
  const w = newWorld({
    user: 'Coral Gables',
    name: 'Configured conference world',
    seed: 'configured-conference',
    alignment,
  });
  assert.deepEqual(E.conferencePolicy(w, E.conferenceOf(w, w.user)), c.governance);
  assert.equal(w.membership.window, 0);
  assert.equal(w.membership.responses.length, 0);
  assert.equal(E.validateWorld(w), true);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
