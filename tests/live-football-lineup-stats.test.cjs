const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dir = require('./dynasty-build.cjs')();
const E = require(path.resolve(dir, 'engine.js'));
const FB = require(path.resolve(dir, 'football.js'));
const G = require(path.resolve(dir, 'live/football-game.js'));
const Q = require(path.resolve(dir, 'live/football-lineup.js'));
const { jerseyNumber } = require(path.resolve(dir, 'portraits.js'));
const { footballBoxScore } = require(path.resolve(dir, 'live/football-box-score.js'));

const home = 'Coral Gables',
  away = 'Florida',
  calls = { offense: 'gun-doubles--stick', defense: 'over--cover-1' };

let cached;
function quick(seed = 'quick-lineups') {
  cached ??= E.quickGame({ home, away, user: home, seed });
  const match = structuredClone(cached.start.match);
  const numberOf = (id) => cached.start.numbers[id] ?? 0;
  return { match, numberOf, game: new G.LiveFootballGame(match, [home], numberOf) };
}

test('quick football depth edits reach the next snap without changing a school roster', () => {
  const { match, game } = quick();
  const players = E.quickLineup('football', home).players;
  const fcs = cached.world.schools.find(({ name }) => E.schoolFact(name).division === 'FCS').name;
  for (const school of [home, fcs]) {
    assert.deepEqual(
      E.quickLineup('football', school).players,
      E.roster(cached.world, school)
        .filter((p) => !p.redshirt)
        .map((p) => ({
          id: p.id,
          name: p.name,
          position: p.position,
          ability: p.ability,
          number: jerseyNumber(cached.world, p),
        })),
    );
  }
  const [first, backup, third] = Q.footballQuickOrder(players, 'QB');
  assert.ok(first && backup && third);
  assert.equal(Q.moveFootballQuickPlayer(players, 'WR', undefined, backup.id, 0), undefined);
  const swap = Q.moveFootballQuickPlayer(players, 'QB', undefined, backup.id, 0);
  assert.deepEqual(Q.footballQuickOrder(players, 'QB', swap).slice(0, 2), [backup, first]);
  const depth = Q.moveFootballQuickPlayer(players, 'QB', swap, third.id, 1);
  assert.deepEqual(Q.footballQuickOrder(players, 'QB', depth).slice(0, 3), [backup, third, first]);

  Q.applyFootballQuickDepth(match, depth);
  assert.deepEqual(match.teams[home].plan.depth, depth);
  assert.equal(cached.start.match.teams[home].plan.depth?.QB, undefined);
  assert.equal(match.teams[away].plan.depth?.QB, undefined);
  match.phase = 'scrimmage';
  match.possession = home;
  assert.equal(game.setup(calls).lineups[home].find((p) => p.spot === 'QB').athlete.id, backup.id);
  Q.applyFootballQuickDepth(match, swap);
  assert.deepEqual(match.teams[home].plan.depth, depth);
});

test('football keeps the on-field special teams player visible while a reserve is queued', () => {
  const { match, numberOf, game } = quick();
  const initial = structuredClone(match);
  game.toss(game.tossPicker(true) ? { heads: true, pick: 'receive' } : { heads: true });
  const ready = game.prepare();
  const setup = game.play({
    [home]: game.sides().offense === home ? 'kickoff' : game.staffDefense(ready.offense),
  });
  assert.equal(game.personnelUnit(home), 'special');
  const special = game.personnelSpecialCall(home);
  const lineup = game.personnelView(home, 'special', special);
  const occupied = new Set(lineup.map((slot) => slot.athlete.id));
  const slot = lineup.find((s) =>
    match.teams[home].players.some(
      (p) => p.position === s.alignment.position && !occupied.has(p.id),
    ),
  );
  assert.ok(slot);
  const reserve = match.teams[home].players.find(
    (p) => p.position === slot.alignment.position && !occupied.has(p.id),
  );
  const pick = { school: home, unit: 'special', spot: slot.spot, player: reserve.id };
  assert.equal(game.setPersonnel(pick), true);
  const queued = game.personnelView(home, 'special', special).find((s) => s.spot === slot.spot);
  assert.equal(queued.athlete.id, slot.athlete.id);
  assert.equal(queued.pending.athlete.id, reserve.id);
  assert.equal(setup.lineups[home].find((p) => p.spot === slot.spot).athlete.id, slot.athlete.id);

  for (let i = 0; i < 2_000 && !game.engine.result; i++) game.step([]);
  assert.ok(game.engine.result);
  game.finish();
  assert.deepEqual(game.record.steps.at(-1), { personnel: pick });
  const replayed = G.replayGame(initial, JSON.parse(JSON.stringify(game.record)), [home], numberOf);
  assert.equal(
    replayed.personnelLineup(home, 'special', special).find((s) => s.spot === slot.spot).athlete.id,
    reserve.id,
  );

  replayed.m.phase = 'kickoff';
  replayed.m.kickTeam = setup.offense;
  const next = replayed.setup({ offense: setup.offensePlay, defense: setup.defensePlay });
  assert.equal(next.lineups[home].find((s) => s.spot === slot.spot).athlete.id, reserve.id);
});

test('paused football stats count official receiving credits and scoring by period', () => {
  const { match, game } = quick();
  assert.equal(match.clock, 300);
  assert.equal(game.record.quarterSeconds, 300);
  match.clock = 0;
  assert.ok(game.endPeriod());
  assert.equal(match.quarter, 2);
  assert.equal(match.clock, 300);
  match.phase = 'scrimmage';
  match.possession = home;
  match.down = 3;
  match.distance = 7;
  const qb = match.teams[home].players.find((p) => p.position === 'QB');
  const wr = match.teams[home].players.find((p) => p.position === 'WR');
  const setup = game.setup(calls);
  const snap = { setup, kind: 'scrimmage', event: null };
  game.snaps.push(snap);
  const report = footballBoxScore(game);
  assert.deepEqual(report.teams[1].byPeriod, [0, 0, null, null]);
  assert.deepEqual(report.categories.find((g) => g.id === 'receiving').rows, []);

  const event = {
    n: 1,
    quarter: 2,
    clock: 164,
    offense: home,
    defense: away,
    spot: 83,
    down: 3,
    distance: 7,
    offenseCall: calls.offense,
    defenseCall: calls.defense,
    type: 'pass',
    gain: 17,
    text: 'Touchdown',
    homeScore: 6,
    awayScore: 0,
    afterSpot: 97,
    afterDown: 1,
    afterDistance: 3,
    afterPossession: home,
    target: wr.id,
    credits: [
      [qb, 'passAttempts', 1],
      [qb, 'completions', 1],
      [qb, 'passYards', 17],
      [qb, 'passTD', 1],
      [wr, 'receptions', 1],
      [wr, 'recYards', 17],
      [wr, 'recTD', 1],
    ].map(([player, key, n]) => [player.id, home, E.STAT_KEYS.indexOf(key), n]),
  };
  FB.applyLive(match, 'scrimmage', event, { seconds: 5, clock: 'snap', used: 0 });
  snap.event = match.events.at(-1);
  const result = footballBoxScore(game);
  assert.deepEqual(result.teams[1].byPeriod, [0, 6, null, null]);
  assert.equal(result.teams[1].score, 6);
  assert.deepEqual(result.comparison.find((r) => r.label === 'Third Downs').home, {
    text: '1/1',
    sort: 1,
  });
  const receiver = result.categories.find((g) => g.id === 'receiving').rows[0];
  assert.equal(receiver.id, wr.id);
  assert.equal(receiver.values.receptions, 1);
  assert.equal(receiver.values.recYards, 17);
  assert.equal(receiver.values.targets, 1);

  match.phase = 'final';
  const final = footballBoxScore(game),
    dynastyBox = FB.matchBox(match);
  assert.equal(final.normalized, true);
  assert.equal(final.teams[1].score, 6);
  assert.equal(dynastyBox.homeScore, 6);
  assert.equal(final.categories.find((g) => g.id === 'receiving').rows[0].values.recYards, 51);
  const recYards = E.STAT_KEYS.indexOf('recYards');
  assert.equal(dynastyBox.lines.find(([id]) => id === wr.id)[4][recYards], 51);
  assert.equal(match.stats[wr.id][4][recYards], 17);
  assert.equal(match.events.at(-1).gain, 17);
  const old = FB.matchBox({ ...match, liveQuarter: undefined });
  assert.equal(old.lines.find(([id]) => id === wr.id)[4][recYards], 17);
});
