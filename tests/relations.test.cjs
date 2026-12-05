// Relationships with CPU athletic directors and commissioners: everyone starts neutral, real
// conduct sours or builds standing, what each one cares about scales it, sour standing heals,
// and standing shapes series, applications, committee votes and poaching.
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  REL = require('../' + dir + '/relations.js'),
  mail = require('../' + dir + '/scheduling-invitations.js'),
  C = require('../' + dir + '/conferences.js'),
  O = require('../' + dir + '/office.js'),
  CM = require('../' + dir + '/committee.js');
const ad = newWorld({ name: 'Ties', user: 'Durham', seed: 'ties' }),
  comm = newWorld({ name: 'Ties office', user: 'Durham', seed: 'ties', commissioner: 'c3' });
const fresh = (w) => structuredClone(w);

test('everyone starts neutral and cares most about one thing', () => {
  const cards = REL.cards(ad);
  assert.ok(cards.length > 10);
  assert.ok(cards.every((c) => c.s === 0 && c.standing === 'Neutral' && !c.notes.length));
  assert.ok(cards.some((c) => c.role === 'Commissioner'));
  assert.ok(cards.some((c) => c.role === 'Athletic director'));
  const cares = new Set(cards.map((c) => c.care));
  assert.equal(cares.size, 3);
  // People never have relationships with other people.
  assert.equal(REL.isCpu(ad, ad.user), false);
});

test('conduct sours standing, scaled by what they care about, and it heals', () => {
  const w = fresh(ad),
    schools = w.schools.map((s) => s.name).filter((n) => n !== w.user),
    people = schools.find((n) => REL.careOf(w, n) === 'people'),
    other = schools.find((n) => REL.careOf(w, n) === 'tradition');
  REL.onCoachHire(w, people, 'Coach A');
  REL.onCoachHire(w, other, 'Coach B');
  assert.equal(REL.standing(w, w.user, people), -12);
  assert.equal(REL.standing(w, w.user, other), -5);
  assert.match(REL.bondOf(w, w.user, people).notes[0][2], /Hired away Coach A/);
  for (let i = 0; i < 4; i++) REL.onCoachHire(w, people, 'Coach ' + i);
  assert.equal(REL.standingOf(REL.standing(w, w.user, people)), 'Rival');
  assert.ok(w.news.some((n) => /cools on Durham/.test(n.title)));
  const before = REL.standing(w, w.user, people);
  w.year++;
  REL.settleSeason(w);
  assert.equal(REL.standing(w, w.user, people), before + REL.HEAL, 'heals with no new offense');
  const notes = w.relations[w.user][people].notes;
  assert.equal(notes[0][2], 'Time healed things', 'healing shows on the card');
  assert.equal(
    notes.reduce((t, n) => t + n[1], 0),
    REL.standing(w, w.user, people),
    'the card adds up',
  );
  E.validateWorld(w);
});

test('scheduling is goodwill (more on the road), dropping a game sours, rivals refuse', () => {
  let w = fresh(ad);
  w.phase = 'review';
  const home = E.conferenceOf(w, w.user),
    opp = w.schools.map((s) => s.name).find((n) => !home.teams.includes(n) && REL.isCpu(w, n)),
    lock = { home: opp, away: w.user, week: 0 };
  const request = {
    type: 'scheduleInvite',
    sport: 'football',
    school: w.user,
    opponent: opp,
    sites: ['away'],
    guarantees: [0],
  };
  w = E.act(w, request);
  mail.resolveScheduleMail(w);
  assert.equal(w.scheduleInvites.find((i) => i.from === w.user && i.to === opp).status, 'accepted');
  const up = REL.standing(w, w.user, opp);
  assert.ok(up >= 4, 'a road game at their place: ' + up);
  assert.ok(REL.standing(w, w.user, REL.confKey(E.conferenceOf(w, opp).id)) > 0);
  const declined = fresh(ad);
  declined.phase = 'review';
  const legacy = fresh(ad);
  legacy.phase = 'review';
  legacy.settings.rules.locks = [lock];
  const dropped = E.act(legacy, {
    type: 'footballScheduleSeries',
    locks: [],
  });
  assert.ok(REL.standing(dropped, w.user, opp) < REL.standing(legacy, w.user, opp));
  REL.onScheduled(declined, opp, true);
  declined.relations[w.user][opp].s = -60;
  const sent = E.act(declined, request);
  mail.resolveScheduleMail(sent);
  assert.equal(
    sent.scheduleInvites.find((i) => i.from === sent.user && i.to === opp).status,
    'declined',
  );
});

test('a rival commissioner turns down an application; an ally makes room', () => {
  const w = fresh(ad);
  w.phase = 'review';
  const home = E.conferenceOf(w, w.user).id,
    target = w.conferences.find(
      (c) => c.id !== home && C.applicationAssessment(w, w.user, c).eligible,
    );
  assert.ok(target, 'some conference would take the school on paper');
  const key = REL.confKey(target.id);
  (w.relations ??= {})[w.user] = { [key]: { s: -70, notes: [] } };
  const no = C.applicationAssessment(w, w.user, target);
  assert.equal(no.approved, false);
  assert.match(no.reason, /doesn’t trust/);
  w.relations[w.user][key].s = 70;
  assert.equal(C.applicationAssessment(w, w.user, target).approved, true);
});

test('commissioners: ballot favoritism sours the committee, poaching sours a conference', () => {
  const w = fresh(comm),
    me = REL.actorOf(w),
    others = w.conferences.filter(
      (c) => c.id !== 'c3' && c.teams.length >= 4 && !/independen/i.test(c.name),
    );
  REL.onBallot(w, 0, undefined);
  const fair = others.filter((c) => REL.careOf(w, REL.confKey(c.id)) === 'fairness');
  assert.ok(fair.every((c) => REL.standing(w, me, REL.confKey(c.id)) === 1));
  REL.onBallot(w, 4, 0);
  assert.ok(others.every((c) => REL.standing(w, me, REL.confKey(c.id)) < 0));
  // Poaching a school through a membership move.
  const from = others[0],
    school = from.teams[0];
  REL.onMove(w, school, from.id, 'c3');
  assert.ok(REL.standing(w, me, REL.confKey(from.id)) <= -10);
  // A school's athletic director weighs how it gets along with the office.
  const c = w.conferences.find((x) => x.id === 'c3'),
    base = O.loyalty(w, school, from, c);
  (w.relations[me] ??= {})[school] = { s: 50, notes: [] };
  assert.equal(O.loyalty(w, school, from, c), base + 5000000);
  // CPU commissioners lean toward an office they trust.
  const p = { id: 'x', by: 'c3', topic: 'playoffSize', value: 16, lobbied: [] },
    before = CM.tally(w, p).yes;
  for (const o of others) w.relations[me][REL.confKey(o.id)] = { s: 100, notes: [] };
  assert.ok(CM.tally(w, p).yes >= before);
  E.validateWorld(w);
});

test('a clean season builds a little, up to a cap', () => {
  const w = fresh(ad),
    c = E.conferenceOf(w, w.user);
  for (let i = 0; i < 40; i++) REL.settleSeason(w);
  const mates = c.teams.filter((t) => t !== w.user);
  assert.ok(mates.every((t) => REL.standing(w, w.user, t) === REL.PASSIVE_CAP));
  assert.equal(REL.standingOf(REL.PASSIVE_CAP), 'Friendly');
});

test('save checks reject broken relationships', () => {
  const w = fresh(ad);
  w.relations = { [w.user]: { 'c:c1': { s: 500, notes: [] } } };
  assert.throws(() => E.validateWorld(w), /relationships/);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
