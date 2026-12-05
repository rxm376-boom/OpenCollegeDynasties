// Basketball's big moments: conference titles, the Selection Day reveal, the tournament run,
// the national title and the signing day reveal, for a school and for a commissioner.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const SE = require('../' + out + '/hoops/season.js');
const HM = require('../' + out + '/hoops/moments.js');
const MO = require('../' + out + '/moments.js');
const E = require('../' + out + '/engine.js');
const V = require('../' + out + '/hoops/view.js');

/** A CPU season from the preseason through the awards, keeping the state after each event. */
function season(sport, seed, human = () => false) {
  const s = SE.createSport(sport, seed, 2026, 0),
    ctx = {
      s,
      h: { user: 'Durham', schools: [] },
      seed,
      human,
      delegate: true,
      budget: () => false,
    },
    steps = [structuredClone(s)];
  while (SE.currentEvent(s).key !== 'retention') {
    SE.runEvent(ctx);
    steps.push(structuredClone(s));
  }
  return steps;
}
const world = (s, user, commissioner) => ({
  user: 'Football U',
  ...(commissioner ? { commissioner } : {}),
  hoops: { user, schools: [], [s.sport]: s },
});
/** Every moment between consecutive steps, in order. */
const all = (steps, user, commissioner) =>
  steps
    .slice(1)
    .flatMap((s, i) =>
      HM.hoopsMoments(world(steps[i], user, commissioner), world(s, user, commissioner)),
    );

const mbb = season('mbb', 'hm-1');
const last = mbb[mbb.length - 1];

test("the national champion's season plays as a run of big moments", () => {
  const champ = last.post.ncaa.champion,
    ms = all(mbb, champ),
    kinds = ms.map((m) => m.kind);
  assert.ok(champ);
  const sel = ms.find((m) => m.kind === 'selection');
  assert.ok(sel && sel.reveal, 'Selection Day reveal');
  assert.match(sel.title, /is in: No\. \d+ seed/);
  const me = sel.reveal.mine[0];
  assert.equal(me.t, champ);
  assert.ok(me.seed >= 1 && me.region && me.opponent, 'seed, region and first opponent');
  assert.equal(sel.reveal.ones.length, 4);
  assert.equal(sel.reveal.auto + sel.reveal.atLarge, 68);
  assert.equal(sel.reveal.lastIn.length, 4);
  assert.equal(sel.reveal.firstOut.length, 4);
  assert.equal(sel.reveal.region.games.length, 8);
  assert.ok(
    sel.reveal.region.games.some((g) => g.a.t === champ || g.b.t === champ),
    'the region board holds your game',
  );
  // seeds in a region pair to 17
  for (const g of sel.reveal.region.games) assert.equal(g.a.seed + g.b.seed, 17);
  assert.ok(
    ms.some((m) => /national semifinals/i.test(m.title)),
    'National Semifinals',
  );
  assert.ok(ms.some((m) => /plays for the national title/.test(m.title)));
  assert.equal(kinds.filter((k) => k === 'champion').length, 1);
  assert.ok(kinds.indexOf('selection') < kinds.indexOf('champion'));
  // every win in the bracket after the Opening Round is a moment
  const wins = last.post.ncaa.games.filter((g) => g.w === champ && g.round >= 1).length;
  assert.equal(wins, 6);
  assert.equal(
    ms.filter((m) => /National Tournament|regional|national champions/.test(m.eyebrow)).length,
    6,
  );
  // ids never repeat, and nothing fires twice when the same step is presented again
  assert.equal(new Set(ms.map((m) => m.id)).size, ms.length);
  assert.deepEqual(HM.hoopsMoments(world(last, champ), world(last, champ)), []);
});

test('conference tournament champions and bubble teams get their moment', () => {
  const conf = last.conferences.find((c) => last.post.champions[c.id]),
    champ = last.post.champions[conf.id];
  const ct = all(mbb, champ).find((m) => m.id.includes(':ct:'));
  assert.ok(ct, 'conference tournament title');
  assert.equal(ct.kind, 'conference');
  assert.match(ct.title, new RegExp(conf.short + ' tournament champions'));
  assert.ok(ct.trophy);
  const out = last.post.bubble.firstOut[0],
    sel = all(mbb, out).find((m) => m.kind === 'selection');
  assert.ok(sel, 'first four out still gets Selection Day');
  assert.equal(sel.reveal.mine[0].bubble, 'first-out');
  assert.ok(!sel.reveal.mine[0].seed);
  const inn = last.post.bubble.lastIn[0],
    sel2 = all(mbb, inn).find((m) => m.kind === 'selection');
  assert.equal(sel2.reveal.mine[0].bubble, 'last-in');
  assert.ok(sel2.reveal.mine[0].seed);
  // a team nowhere near the field gets no selection screen
  const worst = Object.entries(last.history.at(-1)?.lines || {}).length
    ? null
    : [...last.conferences.flatMap((c) => c.teams)].find(
        (t) => !last.post.field.some((f) => f.t === t) && !last.post.bubble.firstOut.includes(t),
      );
  if (worst) assert.ok(!all(mbb, worst).some((m) => m.kind === 'selection'));
});

test("a commissioner's conference gets its tournament, its bids and a national title", () => {
  const champ = last.post.ncaa.champion,
    conf = last.conferences.find((c) => c.teams.includes(champ)),
    ms = all(mbb, '', { conference: 'x', hoops: conf.short });
  const sel = ms.find((m) => m.kind === 'selection');
  assert.ok(sel.reveal.conference);
  const bids = last.post.field.filter((f) => conf.teams.includes(f.t)).length;
  assert.match(sel.title, new RegExp(`${bids} bids?`));
  assert.ok(ms.some((m) => m.kind === 'conference'));
  assert.ok(ms.some((m) => m.kind === 'champion' && m.school === champ));
});

test('the offseason is never a black box: awards night and draft night, for a school and an office', () => {
  // the maintainer, Nov 11: advancing from April into June showed nothing, no basketball awards night and
  // no draft. Every season has both, for an athletic director whose school won nothing too.
  const before = structuredClone(last),
    after = structuredClone(last),
    ctx = {
      s: after,
      h: { user: 'Durham', schools: [] },
      seed: 'hm-1',
      human: () => false,
      delegate: true,
      budget: () => false,
    };
  while (SE.currentEvent(after).key !== 'portal') SE.runEvent(ctx);
  assert.ok(after.drafts?.[0]?.year === after.year, 'the draft is held at departures');
  const champ = last.post.ncaa.champion,
    conf = last.conferences.find((c) => c.teams.includes(champ)),
    nobody = last.conferences
      .flatMap((c) => c.teams)
      .find((t) => !last.awards.some((a) => a.school === t) && last.programs[t]),
    seasonOf = (u, office) =>
      all([mbb[mbb.length - 2], ...mbb.slice(-1), after], u, office).filter((m) =>
        ['awards', 'milestone'].includes(m.kind),
      );
  for (const [who, ms] of [
    ['a school with no award', seasonOf(nobody)],
    ['a commissioner', seasonOf('', { conference: 'x', hoops: conf.short })],
  ]) {
    assert.ok(
      ms.some((m) => m.kind === 'awards' && /awards night/.test(m.eyebrow)),
      `${who} sees awards night`,
    );
    assert.ok(
      ms.some((m) => m.id.includes(':draft:') && /draft night/.test(m.eyebrow)),
      `${who} sees draft night`,
    );
  }
  assert.ok(before.awards.length);
});

test('a dynasty step to Selection Day shows the reveal', () => {
  let w = newWorld({
      name: 'Bracket',
      user: 'Washington',
      hoopsSchool: 'Durham',
      seed: 'hm-3',
      sports: ['mbb'],
    }),
    prev = w;
  for (let i = 0; i < 300 && !w.hoops.mbb.post.field; i++) {
    prev = w;
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  const sel = MO.moments(prev, w).find((m) => m.kind === 'selection');
  const durham = w.hoops.mbb.post.field.find((f) => f.t === 'Durham');
  assert.ok(durham, 'a strong program makes the field');
  assert.ok(sel && sel.reveal, 'the reveal plays');
  assert.equal(sel.reveal.mine[0].seed, durham.seed);
  assert.ok(MO.moments(w, w).every((m) => m.kind !== 'selection'));
});

test('basketball signing days play the signing reveal, each member their own', () => {
  // two people's schools in one world: the reveal follows each one, not just the host's
  const people = ['Kansas', 'Kentucky'],
    steps = season('mbb', 'hm-3', (t) => people.includes(t)),
    i = steps.findIndex((s) => s.signings),
    s = steps[i];
  for (const school of people) {
    assert.ok(s.signings[school], 'early signing is recorded for ' + school);
    assert.equal(s.signings[school].stage, 'early');
    const reports = HM.newSignings(world(steps[i - 1], school), world(s, school));
    assert.equal(reports.length, 1);
    const r = reports[0];
    assert.equal(r.sport, 'mbb');
    assert.equal(r.stage, 'early');
    assert.equal(r.signed + r.missed, r.rows.length);
    assert.ok(r.national.length > 0, 'national spotlight');
    for (const d of r.rows) {
      assert.ok(d.name && d.position && d.stars >= 0);
      assert.equal(d.outcome === 'signed', d.school === school);
    }
    assert.ok(r.signed > 0, 'staff recruiting signs someone early for ' + school);
    // shown once
    assert.deepEqual(HM.newSignings(world(s, school), world(s, school)), []);
  }
});

test('a basketball recap numbers weeks the way the schedule and polls do, a lone game included', () => {
  const steps = season('mbb', 'recap-weeks'),
    SCH = require('../' + out + '/hoops/schedule.js');
  let recaps = 0;
  for (let i = 1; i < steps.length; i++) {
    const before = world(steps[i - 1], 'Durham'),
      after = world(steps[i], 'Durham');
    for (const r of HM.hoopsRecaps(before, after)) {
      recaps++;
      assert.ok(r.results.length >= 1);
      assert.ok(
        r.weeks[0] >= 1 && r.weeks[1] <= 30,
        'season weeks, not calendar weeks: ' + r.weeks,
      );
      // each game's week is the one its schedule row and the polls show
      const games = after.hoops.mbb.games;
      for (const g of r.results) {
        const at = Number(g.id.split(':').at(-1));
        assert.equal(g.wk, SCH.seasonWeek(games[at].wk));
      }
      assert.equal(r.weeks[0], Math.min(...r.results.map((g) => g.wk)));
    }
  }
  assert.ok(recaps > 3);
});

test("a tournament game's recap numbers its schools by seed", () => {
  // the champion played both tournaments: each of its tournament games names seeds, the way the
  // bracket does, and its other games poll ranks
  const champ = last.post.ncaa.champion;
  let tourney = 0,
    national = 0;
  for (let i = 1; i < mbb.length; i++)
    for (const r of HM.hoopsRecaps(world(mbb[i - 1], champ), world(mbb[i], champ)))
      for (const g of r.results) {
        const game = mbb[i].games[Number(g.id.split(':').at(-1))];
        if (game.k === 'x') {
          national++;
          assert.equal(g.rank, mbb[i].post.ncaa.seeds[champ]);
          assert.equal(g.opponentRank, mbb[i].post.ncaa.seeds[g.opponent]);
        } else if (game.k === 't') {
          tourney++;
          const b = Object.values(mbb[i].post.conf).find((x) => x.seeds[champ]);
          assert.equal(g.rank, b.seeds[champ]);
          assert.equal(g.opponentRank, b.seeds[g.opponent]);
        }
      }
  assert.ok(national >= 6, 'the national tournament run');
  assert.ok(tourney >= 1, 'the conference tournament');
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

test('the conference tournament is set before it plays: bracket, schedule and stakes', () => {
  // the step where the calendar waits before tip-off
  const at = mbb.findIndex((s) => SE.currentEvent(s).key === 'conftourney'),
    before = mbb[at];
  assert.ok(SE.currentEvent(before).deadline, 'the calendar stops before the tournaments');
  for (const c of before.conferences) {
    const b = before.post.conf[c.id];
    assert.ok(b && !b.champion, c.short + ' bracket is set and unplayed');
    assert.ok(!b.games.some((g) => g.w && g.a && g.b), c.short + ' has no games played yet');
  }
  // every seeded team sees its next game, and what is at stake
  const c = before.conferences.find((x) => x.teams.length >= 7),
    seeded = Object.keys(before.post.conf[c.id].seeds),
    stakes = seeded.map((t) => V.tournamentStakes(before, t));
  for (const t of seeded) assert.ok(V.nextTourneyGame(before, t), t + ' has a next game');
  assert.ok(stakes.every((x) => ['safe', 'bubble', 'must-win'].includes(x)));
  assert.ok(stakes.includes('must-win'), 'some teams need the automatic bid');
  // once played, the bracket that was shown is the one that decided the champion
  const after = mbb[at + 1];
  assert.deepEqual(after.post.conf[c.id].seeds, before.post.conf[c.id].seeds);
  assert.ok(after.post.conf[c.id].champion);
  assert.equal(V.tournamentStakes(after, after.post.conf[c.id].champion), undefined);
});
