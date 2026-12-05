const { test } = require('node:test'),
  assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js'),
  X = require('../' + out + '/experience.js'),
  { GameSound, soundPreferences } = require('../' + out + '/sound.js');
const initial = newWorld({
    name: 'Experience test',
    user: 'Coral Gables',
    seed: 'experience-regression',
  }),
  copy = () => structuredClone(initial),
  find = (p, label) => p.rows.find((r) => r.label === label);
test('decision previews do not mutate the world or reserve unsigned bids', () => {
  const w = copy(),
    before = JSON.stringify(w),
    r = w.recruits[0],
    amount = 100000,
    years = 3,
    p = E.previewDecision(w, { type: 'offer', id: r.id, amount, years });
  assert.equal(p.canConfirm, true);
  assert.equal(p.years.length, 3);
  for (let i = 0; i < 3; i++)
    assert.equal(p.years[i].remaining, E.futureBudget(w, w.user, i) - amount);
  assert.equal(JSON.stringify(w), before);
  assert.equal(E.budget(w).signed, 0);
});
test('offers preview every eligibility year and block unaffordable or invalid alternatives', () => {
  const w = copy(),
    r = w.recruits[0];
  assert.equal(
    E.previewDecision(w, { type: 'offer', id: r.id, amount: 1e10, years: 5 }).canConfirm,
    false,
  );
  assert.equal(
    E.previewDecision(w, { type: 'offer', id: r.id, amount: 1000, years: 6 }).canConfirm,
    false,
  );
  const player = w.players.find((p) => p.school === w.user && p.year === 0);
  player.end = 2029;
  player.salary = 150000;
  w.transfers = [
    {
      ...r,
      id: 'retention-preview',
      origin: w.user,
      player,
      fee: 100000,
      offers: [],
      status: 'open',
      commitment: null,
    },
  ];
  const p = E.previewDecision(w, {
    type: 'offer',
    id: 'retention-preview',
    amount: 200000,
    years: 2,
  });
  assert.equal(p.years[0].remaining, E.futureBudget(w, w.user, 0) + player.salary - 200000);
  assert.ok(!find(p, 'Upfront transfer termination'));
});
test('project and staff previews match immediate cash costs and grade changes', () => {
  let w = copy();
  E.schoolOf(w).cash = 100000000;
  for (const kind of ['training', 'strength', 'academic']) {
    const p = E.previewDecision(w, { type: 'project', kind }),
      after = E.act(w, { type: 'project', kind });
    assert.equal(find(p, 'School funds').after, E.money(E.schoolOf(after).cash));
    assert.equal(find(p, 'Construction completes').after, String(E.schoolOf(after).project.finish));
  }
  const candidate = E.coachingMarket(w, 'HC').find((o) => o.interested),
    hire = { type: 'hireCoach', id: candidate.coach.id, role: 'HC', years: 5 },
    p = E.previewDecision(w, hire),
    after = E.act(w, hire);
  assert.equal(find(p, 'School funds').after, E.money(E.schoolOf(after).cash));
  assert.equal(find(p, 'Coaching').after, E.grade(E.schoolOf(after).attributes.coaching));
  assert.equal(find(p, 'Game preparation').after, E.grade(E.staffProfile(after).coaching));
  assert.equal(E.schoolOf(after).coach.name, candidate.coach.name);
  const deck = { type: 'venueBuild', sport: 'football', slot: 'east', piece: 'deck' },
    p2 = E.previewDecision(w, deck),
    built = E.act(w, deck);
  assert.equal(find(p2, 'School funds').after, E.money(E.schoolOf(built).cash));
  assert.equal(find(p2, 'Opens').after, String(E.schoolOf(built).venue.build.finish));
  assert.equal(
    E.previewDecision(initial, deck).canConfirm,
    E.schoolOf(initial).cash >= E.venuePlan(initial, 'football', initial.user, 'east', 'deck').cost,
  );
});
test('price previews preserve played gates and match the resulting revenue forecast', () => {
  let w = E.act(initial, { type: 'advance', target: 2 });
  const cash = E.schoolOf(w).cash,
    p = E.previewDecision(w, { type: 'ticket', amount: 90 }),
    after = E.act(w, { type: 'ticket', amount: 90 });
  assert.equal(find(p, 'Season ticket income').after, E.money(E.finance(after).tickets));
  assert.equal(E.schoolOf(after).cash, cash);
  assert.deepEqual(
    after.season.games.filter((g) => g.gate).map((g) => g.gate),
    w.season.games.filter((g) => g.gate).map((g) => g.gate),
  );
  assert.equal(E.previewDecision(w, { type: 'ticket', amount: 999 }).canConfirm, false);
});
test('allocation previews distinguish a spending ceiling from an immediate payment', () => {
  const w = copy(),
    n = Math.min(E.schoolOf(w).nil + 1000000, E.revenueShareCap(w)),
    p = E.previewDecision(w, { type: 'nil', amount: n }),
    after = E.act(w, { type: 'nil', amount: n });
  assert.equal(find(p, 'School funds now').before, find(p, 'School funds now').after);
  assert.equal(find(p, 'Open for next season').after, E.money(E.budget(after).available));
  assert.equal(E.schoolOf(after).cash, E.schoolOf(w).cash);
});
test('cut preview matches the contract payout and reports a vacated position', () => {
  const w = copy(),
    player = w.players.find((p) => p.school === w.user && p.position === 'QB');
  w.players = w.players.filter(
    (p) => p.school !== w.user || p.position !== 'QB' || p.id === player.id,
  );
  const p = E.previewDecision(w, { type: 'cut', id: player.id }),
    after = E.act(w, { type: 'cut', id: player.id });
  assert.equal(find(p, 'School funds').after, E.money(E.schoolOf(after).cash));
  assert.ok(p.notes.some((n) => n.includes('no QB')));
});
test('a cut player leaves the roster, waits for the portal and only other schools can sign him', () => {
  let w = copy();
  w.phase = 'departures';
  const player = E.roster(w)
      .filter((p) => p.year < 2 && p.salary > 0)
      .sort((a, b) => b.ability - a.ability)[0],
    fee = E.termination(w, player),
    cash = E.schoolOf(w).cash;
  w = E.act(w, { type: 'cut', id: player.id });
  assert.ok(!w.players.some((p) => p.id === player.id), 'off the roster');
  assert.equal(E.schoolOf(w).cash, cash - fee, 'his contract is paid out');
  assert.equal(w.cuts.length, 1);
  E.validateWorld(w);
  w = E.act(w, { type: 'advance' });
  assert.equal(w.phase, 'transfers');
  assert.equal(w.cuts, undefined);
  const entry = w.transfers.find((t) => t.player?.id === player.id);
  assert.ok(entry && entry.cut && entry.fee === 0 && entry.origin === w.user, 'in the portal');
  assert.equal(entry.player.year, player.year + 1, 'a year older');
  E.validateWorld(w);
  assert.ok(
    !E.previewDecision(w, { type: 'offer', id: entry.id, amount: 50000, years: 1 }).canConfirm,
  );
  w = E.act(w, { type: 'advance' });
  const signed = w.players.find((p) => p.id === player.id),
    gone = (w.alumni ?? []).some((a) => a.id === player.id && a.reason === 'Cut');
  assert.ok(signed ? signed.school !== w.user : gone, 'signs elsewhere or leaves');
  E.validateWorld(w);
});
test('a player cut in the transfer window enters the portal at once', () => {
  let w = copy();
  w.phase = 'departures';
  w = E.act(w, { type: 'advance' });
  const player = E.roster(w).find(
    (p) => p.end > w.year + 1 && !w.transfers.some((t) => t.player?.id === p.id),
  );
  w = E.act(w, { type: 'cut', id: player.id });
  const entry = w.transfers.find((t) => t.player?.id === player.id);
  assert.ok(entry?.cut && entry.status === 'open');
  assert.ok(!w.players.some((p) => p.id === player.id));
  E.validateWorld(w);
});
test('TV distribution previews conserve the pool and expose the managed-school share', () => {
  const w = copy(),
    c = E.conferenceOf(w, w.user),
    weights = { equal: 60, audience: 25, performance: 15 },
    p = E.previewDecision(w, { type: 'mediaRules', conference: c.id, weights }),
    after = E.act(w, {
      type: 'mediaRules',
      conference: c.id,
      weights,
      expansion: 'value',
      factor: 0.5,
    });
  assert.equal(find(p, 'Annual conference pool').before, find(p, 'Annual conference pool').after);
  assert.equal(
    find(p, 'Your projected annual share').after,
    E.money(E.contractPayouts(after, E.conferenceOf(after, w.user))[w.user]),
  );
});
test('signing reports preserve stars, distinguish retained / won / missed, and hide rival bid amounts', () => {
  const before = copy(),
    after = copy(),
    [a, b] = after.recruits;
  for (const p of before.recruits.slice(0, 2))
    p.offers.push({ school: before.user, amount: 200000, years: 2 });
  a.status = 'signed';
  a.commitment = after.user;
  a.offers = [{ school: after.user, amount: 200000, years: 2 }];
  b.status = 'signed';
  b.commitment = 'Upstate Carolina';
  b.offers = [{ school: 'Upstate Carolina', amount: 999999, years: 3 }];
  before.phase = 'early';
  const report = X.signingReport(before, after);
  assert.equal(report.signed, 1);
  assert.equal(report.missed, 1);
  assert.equal(report.rows.find((r) => r.id === a.id).stars, a.stars);
  assert.equal(report.rows.find((r) => r.id === b.id).annual, null);
  assert.equal(report.annual, 200000);
  assert.ok(report.rankAfter);
});
test('real signing resolution persists a replayable recap without rerunning outcomes', () => {
  let w = E.act(initial, { type: 'advance', target: 15 });
  assert.equal(w.phase, 'early');
  const before = structuredClone(w),
    after = E.act(w, { type: 'advance' });
  assert.ok(after.signingDay);
  assert.equal(after.signingDay.id, E.loadWorld(after).signingDay.id);
  assert.equal(after.signingDay.stage, 'early');
  const json = JSON.stringify(after);
  X.signingReport(before, after);
  assert.equal(JSON.stringify(after), json);
  assert.equal(E.act(after, { type: 'advance', target: 12 }).signingDay.id, after.signingDay.id);
  const broken = structuredClone(after);
  broken.signingDay.rows.push({ id: 'bad' });
  assert.throws(() => E.validateWorld(broken));
});
test('sound is on by default, validated and independent of simulation settings', () => {
  assert.deepEqual(soundPreferences(null), {
    enabled: true,
    commentary: true,
    effects: 0.5,
    music: 0.2,
    ambience: 0,
  });
  assert.equal(soundPreferences({ enabled: false }).enabled, false);
  assert.deepEqual(soundPreferences({ enabled: true, effects: 2, music: -1, ambience: NaN }), {
    enabled: true,
    commentary: true,
    effects: 1,
    music: 0,
    ambience: 0,
  });
  assert.equal(soundPreferences({ enabled: 'true' }).enabled, false);
  assert.equal(soundPreferences({ commentary: false }).enabled, true);
  assert.equal(soundPreferences({ commentary: false }).commentary, false);
  assert.equal(soundPreferences({ enabled: false }).commentary, true);
});
test('audio creates no context before a gesture, rate-limits cues and suspends when hidden', async () => {
  const old = {
      window: global.window,
      document: global.document,
      localStorage: global.localStorage,
    },
    events = {},
    osc = [];
  class Context {
    constructor() {
      this.currentTime = 1;
      this.state = 'suspended';
      this.destination = {};
    }
    createGain() {
      return {
        gain: {
          value: 0,
          setTargetAtTime() {},
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {},
      };
    }
    createOscillator() {
      const o = {
        frequency: { value: 0 },
        connect() {},
        disconnect() {},
        start() {
          osc.push(o);
        },
        stop() {},
      };
      return o;
    }
    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    suspend() {
      this.state = 'suspended';
      return Promise.resolve();
    }
  }
  try {
    global.window = { AudioContext: Context, addEventListener() {} };
    global.document = { hidden: false, addEventListener: (n, fn) => (events[n] = fn) };
    global.localStorage = { getItem: () => null, setItem() {} };
    const audio = new GameSound();
    audio.hydrate();
    audio.play('signed');
    assert.equal(osc.length, 0);
    audio.set({ enabled: true, music: 0 });
    await Promise.resolve();
    audio.play('signed');
    const signed = osc.length;
    assert.ok(signed >= 4);
    audio.play('signed');
    assert.equal(osc.length, signed);
    document.hidden = true;
    events.visibilitychange();
    assert.equal(audio.context.state, 'suspended');
    audio.play('champion');
    assert.equal(osc.length, signed);
    audio.set({ enabled: false });
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete global[k];
      else global[k] = v;
    }
  }
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
