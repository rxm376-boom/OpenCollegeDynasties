// FCS football: the 128 real FCS schools in their conferences, FBS vs FCS games, the 24-team FCS
// playoff and Legacy Classic, and promotion to the FBS by conference invitation.
// Uses the grade winner model so a season runs in a few minutes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const DIV = require('../' + out + '/divisions.js');
const FCS = require('../' + out + '/fcs.js');
const PS = require('../' + out + '/postseason.js');
const H = require('../' + out + '/heritage.js');
const CF = require('../' + out + '/conferences.js');
const CM = require('../' + out + '/commissioner.js');
const TV = require('../' + out + '/media.js');
const L = require('../' + out + '/league.js');
const data = require('../lib/dynasty/data.json');

const fcsWorld = newWorld({
  name: 'FCS',
  user: 'State of Montana',
  seed: 'fcs-test',
  fcs: true,
});

test('data: 128 FCS schools in 10 conferences, each with campus facts', () => {
  const fcs = data.schools.filter((s) => s.division === 'FCS');
  assert.equal(fcs.length, 128);
  assert.equal(data.schools.filter((s) => s.division === 'FBS').length, 138);
  const conferences = data.alignments.fcs;
  assert.equal(Object.keys(conferences).length, 10);
  assert.deepEqual(Object.values(conferences).flat().sort(), fcs.map((s) => s.name).sort());
  assert.equal(conferences['Big Country'].length, 13);
  assert.ok(conferences.Delta.includes('State of Jackson'));
  for (const s of fcs) {
    assert.ok(s.latitude && s.longitude, s.name);
    assert.equal(
      s.logo,
      undefined,
      'badges are drawn by the game; logos come from a universe file',
    );
  }
});

test('football always plays FCS: every dynasty has 266 schools and an FCS season', () => {
  const w = newWorld({ name: 'All', user: 'State of Montana', seed: 'fcs-test' });
  assert.equal(w.schools.length, 266);
  assert.ok(w.fcs);
  assert.ok(w.conferences.some((c) => c.tier === 'fcs'));
});

test('FCS schools: 63-scholarship rosters, FCS budgets and FBS vs FCS guarantee games', () => {
  const w = fcsWorld;
  assert.equal(w.schools.length, 266);
  assert.equal(DIV.rosterLimitOf(w, 'State of Montana'), 63);
  assert.equal(DIV.rosterLimitOf(w, 'Coral Gables'), w.rosterLimit);
  const size = (n) => w.players.filter((p) => p.school === n).length;
  assert.ok(size('State of Montana') <= 63 && size('State of Montana') >= 55);
  const fcs = E.schoolOf(w, 'State of Montana'),
    fbs = E.schoolOf(w, 'Montana');
  assert.ok(fcs.nil < E.schoolOf(w, 'Coral Gables').nil / 3);
  assert.ok(fbs);
  const cross = w.season.games.filter((g) => DIV.isFcs(w, g.home) !== DIV.isFcs(w, g.away));
  assert.ok(cross.length >= 80 && cross.length <= 140, 'cross games ' + cross.length);
  assert.ok(
    cross.every((g) => !DIV.isFcs(w, g.home)),
    'FBS schools host FCS opponents',
  );
  const perFbs = new Map();
  for (const g of cross) perFbs.set(g.home, (perFbs.get(g.home) || 0) + 1);
  // One FCS opponent a season, except a few schools that also keep a series with an FCS rival.
  assert.ok([...perFbs.values()].every((n) => n <= 2));
  assert.ok([...perFbs.values()].filter((n) => n === 2).length <= 8);
});

test('every school gets an even home/away split, in conference and overall, both years', () => {
  const C = require('../' + out + '/competition.js').default,
    w = fcsWorld,
    next = C.generate(w.conferences, { ...w.season.config, year: w.season.config.year + 1 });
  for (const season of [w.season, next]) {
    const rows = {};
    for (const g of season.games)
      for (const [t, host] of [
        [g.home, true],
        [g.away, false],
      ]) {
        const r = (rows[t] ||= { confHome: 0, confAway: 0, home: 0, away: 0 });
        if (g.kind === 'conference') host ? r.confHome++ : r.confAway++;
        // FCS schools always visit for guarantee games and locked games keep their venue, so
        // the split is checked on the games that trade venues each year.
        else if (g.locked || DIV.isFcs(w, g.home) !== DIV.isFcs(w, g.away)) continue;
        host ? r.home++ : r.away++;
      }
    assert.equal(Object.keys(rows).length, 266);
    for (const [t, r] of Object.entries(rows)) {
      assert.ok(Math.abs(r.confHome - r.confAway) <= 1, t + ' conference ' + JSON.stringify(r));
      assert.ok(Math.abs(r.home - r.away) <= 2, t + ' overall ' + JSON.stringify(r));
    }
  }
});

test('a full season: FCS poll, 24-team playoff with byes, Legacy Classic and awards', () => {
  let w = fast(structuredClone(fcsWorld));
  const start = w.year,
    // Membership changes in the offseason, so check against this season's divisions.
    fcs = new Set(DIV.schoolsOf(w, 'FCS')),
    legacyClassic = new Set(
      w.conferences
        .filter((c) => ['Delta', 'Mid-Atlantic'].includes(c.name))
        .flatMap((c) => c.teams),
    );
  let fcsField,
    fbsField,
    champRecord,
    guard = 0;
  while (w.year === start && guard++ < 80) {
    const champ = w.fcs?.year === w.year && w.fcs.field.length && FCS.bracket(w).champion;
    if (champ && !champRecord) {
      const r = PS.record(w, champ),
        [wins, losses] = H.overallRecords(w).get(champ);
      champRecord = { r, wins, losses, regular: E.standings(w).find((s) => s.team === champ) };
    }
    if (w.phase === 'playoff' && !fcsField) {
      fcsField = [...w.fcs.field];
      fbsField = [...w.field];
    }
    try {
      w =
        w.phase === 'playoff' && !E.bracket(w).champion
          ? E.act(w, { type: 'simulateRound' })
          : E.act(w, { type: 'advance' });
    } catch (e) {
      if (!/FCS playoff game is next/.test(e.message)) throw e;
      w = E.act(w, { type: 'simulateRound' });
    }
  }
  assert.equal(fcsField.length, 24);
  // The shown record counts FCS playoff wins, as the overall record does.
  assert.ok(champRecord, 'the FCS champion was crowned during the season');
  assert.deepEqual(champRecord.r, { wins: champRecord.wins, losses: champRecord.losses });
  assert.ok(champRecord.r.wins >= champRecord.regular.w + 3, 'at least three playoff wins');
  assert.ok(fcsField.every((n) => fcs.has(n)));
  assert.ok(
    fbsField.every((n) => !fcs.has(n)),
    'FCS schools stay out of the FBS playoff',
  );
  assert.ok(
    fcsField.every((n) => !legacyClassic.has(n)),
    'Delta and Mid-Atlantic champions go to the Legacy Classic',
  );
  const h = w.history.find((h) => h.year === start);
  assert.ok(h.fcs.champion && fcsField.includes(h.fcs.champion));
  assert.ok(h.fcs.poll.length >= 25 && h.fcs.poll.every((n) => fcs.has(n)));
  assert.ok(
    h.poll.every((n) => !fcs.has(n)),
    'FBS poll is FBS only',
  );
  assert.equal(h.fcs.celebration[0], 'Legacy Classic');
  assert.deepEqual(h.fcs.awards.map((a) => a.id).sort(), Object.keys(FCS.AWARD_NAMES).sort());
  const champ = E.schoolOf(w, h.fcs.champion);
  assert.ok(champ.ledger.some((l) => l.label === 'FCS postseason share' && l.year === start));
  assert.ok(
    w.schools.some((s) => s.ledger.some((l) => l.label === 'Guarantee game checks')),
    'FCS schools are paid for road games at FBS schools',
  );
  E.validateWorld(w);
});

test('an online league member can play their own FCS playoff game by hand', () => {
  let w = fast(structuredClone(fcsWorld)),
    guard = 0;
  while (!(['championship', 'playoff'].includes(w.phase) && FCS.openRound(w) >= 0)) {
    assert.ok(guard++ < 40, 'the FCS playoff opens');
    w = E.act(w, { type: 'advance' });
  }
  const g = FCS.bracket(w).rounds[FCS.openRound(w)].find((g) => g.a && g.b && !g.bye && !g.winner),
    id = FCS.gameId(g.id),
    league = L.startLeague({ ...w, user: g.a }, 'fcs-league', [g.a]);
  const live = { toss: null, steps: [] };
  assert.doesNotThrow(() =>
    L.guardMemberAction(league, g.a, { type: 'footballLive', id, record: live }, false),
  );
  assert.throws(
    () =>
      L.guardMemberAction(
        league,
        g.a,
        { type: 'footballLive', id: FCS.gameId('nope'), record: live },
        false,
      ),
    /your own games/,
  );
  assert.equal(E.liveMatch({ ...league }, id).id, id);
});

test('promotion: FCS schools move up by invitation with no transition years', () => {
  const w = structuredClone(fcsWorld);
  w.phase = 'review';
  CF.initializeConferences(w);
  const big = w.conferences.find((c) => c.name === 'Big Country');
  assert.equal(
    CF.membershipBlock(w, 'State of Boise', big),
    'FBS programs do not move down to the FCS',
  );
  // An FCS school an FBS conference would take, with pro-rata media terms: the promoted
  // school's share is added to the pool, so the incumbents keep theirs apart from the small
  // performance and audience dilution a conference accepts.
  const [school, target] = DIV.schoolsOf(w, 'FCS')
    .flatMap((n) => w.conferences.filter((c) => c.tier === 'non-power').map((c) => [n, c]))
    .find(([n, c]) => CF.membershipAssessment(w, n, c).eligible);
  assert.ok(school, 'some FCS school fits an FBS conference');
  const preview = TV.movePreview(w, school, target);
  assert.ok(preview.to.afterPool > target.tv.annual);
  const before = TV.contractPayouts(w, target);
  assert.ok(
    preview.to.rows
      .filter((r) => r.name !== school)
      .every((r) => r.change >= -0.03 * before[r.name] - 1),
  );
  w.user = school;
  const cash = E.schoolOf(w, school).cash;
  CF.acceptMembership(w, CF.issueInvitation(w, school, target).id);
  assert.equal(E.conferenceOf(w, school).name, target.name);
  assert.equal(DIV.isFcsNow(w, school), false);
  assert.equal(DIV.rosterLimitOf(w, school), w.rosterLimit);
  const s = E.schoolOf(w, school);
  assert.ok(s.ledger.some((l) => l.label === 'FBS reclassification fee'));
  assert.ok(s.cash <= cash - DIV.FBS_RECLASSIFICATION_FEE);
  assert.ok(w.news.some((n) => /moves up to the FBS/.test(n.title)));
});

test('FBS conferences hold a C- standard: weaker FCS programs stay down, falling members go', () => {
  const w = structuredClone(fcsWorld);
  w.phase = 'review';
  CF.initializeConferences(w);
  const grades = DIV.schoolsOf(w, 'FCS').map((n) => E.power(w, n));
  // Most FCS programs grade D or below; only the best reach C-.
  assert.ok(grades.filter((g) => g < 55).length > grades.length * 0.6);
  assert.ok(Math.max(...grades) < 66);
  const target = w.conferences.find((c) => c.tier === 'non-power');
  const below = DIV.schoolsOf(w, 'FCS').find((n) => E.power(w, n) < DIV.FBS_STANDARD);
  assert.equal(
    CF.membershipBlock(w, below, target),
    'FBS conferences expect a C- program or better',
  );
  // A computer-run FBS conference removes a member that falls under the standard.
  const c = w.conferences.find((x) => x.tier === 'non-power' && x.teams.length > 8),
    weak = c.teams.find((n) => n !== w.user);
  // its players fall to about a 30 overall: their ratings drop, and the overall follows
  for (const p of w.players)
    if (p.school === weak) {
      p.ratings = p.ratings.map((x) => Math.max(1, x - (p.ability - 30)));
      p.ability = E.footballOverall(p.position, p.ratings);
    }
  assert.ok(E.power(w, weak) < DIV.FBS_STANDARD);
  // A school that just joined has a three-year commitment, so it isn't removed.
  E.schoolOf(w, weak).lastMove = w.year - 1;
  assert.match(CM.removalBlock(w, c, weak), /three-year membership commitment/);
  delete E.schoolOf(w, weak).lastMove;
  // A member that left on its own this offseason doesn't use up the removal.
  w.membership.responses.push({
    id: 'left',
    year: w.year,
    school: 'Left',
    from: c.id,
    to: 'elsewhere',
    kind: 'invitation',
    status: 'accepted',
  });
  CF.openMembershipWindow(w);
  assert.ok(!c.teams.includes(weak), weak + ' is removed');
  assert.ok(w.news.some((n) => n.title === c.name + ' removes ' + weak));
  assert.equal(DIV.isFcsConference(E.conferenceOf(w, weak)), false, 'it stays in the FBS');
});

test('FBS vs FCS odds follow the rating gap: B and up almost never lose, D teams sometimes do', () => {
  const G = require('../' + out + '/grades.js'),
    fcsWin = (fbs, fcs) =>
      1 -
      G.ratingWinProbability(
        G.gradeValue(fbs) + G.CROSS_DIVISION_FBS_EDGE,
        G.gradeValue(fcs),
        G.CROSS_DIVISION_ANCHORS,
      );
  assert.ok(fcsWin('A', 'C+') < 0.005);
  assert.ok(fcsWin('B', 'C') < 0.02);
  assert.ok(fcsWin('C', 'C-') < 0.1);
  const even = fcsWin('D', 'D');
  assert.ok(even > 0.1 && even < 0.3, 'FCS about 20% against an equal D team: ' + even);
  // FBS games keep the usual curve.
  assert.ok(1 - G.ratingWinProbability(78, 66) > 0.05);
});

test('an FBS and FCS dynasty saves to the account', async () => {
  (await import('../lib/identity.mjs')).configureIdentity({ trustSitesHeader: true });
  const { dynastyAPI, PACKED_TYPE } = await import('../lib/dynasty-api.mjs'),
    stored = [],
    bucket = require('./fake-bucket.cjs')(),
    db = {
      prepare: () => ({
        bind: (...args) => ({
          first: async () => null,
          all: async () => ({ results: [] }),
          run: async () => ({ meta: { changes: 1 } }),
          args,
        }),
      }),
      batch: async (qs) => {
        stored.push(...qs);
        return qs.map(() => ({ meta: { changes: 1 } }));
      },
    };
  // 266 schools carry nearly 20,000 players before the first signing day; validation must not
  // hold FCS worlds to FBS-sized limits
  assert.ok(fcsWorld.players.length > 19000);
  E.validateWorld(fcsWorld);
  const meta = {
    id: fcsWorld.id,
    version: 1,
    name: fcsWorld.name,
    user: fcsWorld.user,
    year: 2026,
  };
  const r = await dynastyAPI(
    new Request('https://game.test/api/dynasties/' + fcsWorld.id, {
      method: 'PUT',
      headers: {
        'oai-authenticated-user-id': 'owner',
        'Content-Type': PACKED_TYPE,
        'X-Dynasty-Revision': '0',
        'X-Dynasty-Meta': encodeURIComponent(JSON.stringify(meta)),
      },
      body: require('node:zlib').gzipSync(JSON.stringify(fcsWorld)),
    }),
    db,
    bucket,
  );
  assert.equal(r.status, 200, (await r.clone().json()).error);
  assert.equal(stored.length, 1, 'the dynasty row');
  assert.equal(bucket.count('dynasties/owner/'), 1, 'the compressed world');
});

test('FCS growth brakes hard above its start, so FBS leftovers and transfers do not inflate it', () => {
  const start = structuredClone(fcsWorld);
  start.phase = 'development';
  const fcs = (w, p) => p.school && DIV.divisionOf(w, p.school) === 'FCS',
    lifted = structuredClone(start);
  // a stronger FCS, as years of leftover FBS recruits and FBS transfers make it
  for (const p of lifted.players)
    if (fcs(lifted, p) && p.potential <= 94) {
      p.ability += 5;
      p.potential += 5;
    }
  const growth = (before) => {
    const after = new Map(E.act(before, { type: 'advance' }).players.map((p) => [p.id, p])),
      sum = { FBS: 0, FCS: 0 };
    for (const p of before.players)
      if (p.school) sum[fcs(before, p) ? 'FCS' : 'FBS'] += after.get(p.id).ability - p.ability;
    return sum;
  };
  const base = growth(start),
    stronger = growth(lifted);
  assert.ok(
    stronger.FCS < base.FCS * 0.25,
    `FCS growth ${stronger.FCS} after the lift vs ${base.FCS} before`,
  );
  assert.equal(stronger.FBS, base.FBS, 'FBS growth does not depend on FCS strength');
});

/** Decides games from team grades instead of playing them, to keep the test quick. */
function fast(w) {
  w = structuredClone(w);
  w.settings.simulationMode = 'grades';
  return w;
}

test('the best FCS programs open as strong as the weakest FBS programs', () => {
  const tierOf = Object.fromEntries(
      fcsWorld.conferences.flatMap((c) => c.teams.map((t) => [t, c.tier])),
    ),
    starters = {};
  for (const p of fcsWorld.players) (starters[p.school] ??= []).push(p.ability);
  const top = (s) =>
      starters[s]
        .sort((a, b) => b - a)
        .slice(0, 22)
        .reduce((a, b) => a + b, 0) / 22,
    fcs = Object.keys(starters)
      .filter((s) => tierOf[s] === 'fcs')
      .map(top),
    fbs = Object.keys(starters)
      .filter((s) => tierOf[s] && tierOf[s] !== 'fcs')
      .map(top);
  assert.ok(Math.max(...fcs) > Math.min(...fbs) + 2, Math.max(...fcs) + ' vs ' + Math.min(...fbs));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
