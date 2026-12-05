// Basketball game records (docs/LIVE_GAME.md, Basketball real games): the record plays the game
// again exactly and plays back to where it stood. The whole real game is in
// live-hoops-game.test.cjs; the leagues and the brackets are in live-hoops-seasons.test.cjs.

const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { dir, thumbs, play, same } = require('./live-hoops-play.cjs');
const HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  G = require(path.resolve(dir, 'live/hoops-game.js')),
  R = require(path.resolve(dir, 'live/hoops-record.js')),
  S = require(path.resolve(dir, 'live/sample.js'));

test('a record plays the game again exactly: inputs, calls, subs, help and a sim from mid-stretch', () => {
  const opts = () => ({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    neutral: false,
    seed: 'tape',
    people: ['Home'],
  });
  const game = new G.HoopsGame(opts()),
    tape = new R.Tape('Home'),
    pad = thumbs(11);
  play(game, tape, 20, pad, (g, n) => {
    if (n === 3) g.call('Home', 'defense:2-3');
    if (n === 6) g.help('Home', false);
    if (n === 9) g.staffSubsFor('Home', false);
    if (n === 12 && g.subsOpen) {
      const out = g.floor.Home[1],
        inn = g.bench('Home')[0]?.id;
      if (inn) assert.ok(g.swap('Home', out, inn), 'the person checks a man in');
    }
    if (n === 15) g.matchup('Home', 1, 3);
    if (n === 18) g.guard('Home', 2, 'face');
  });
  // Sim to Halftime from the middle of a stretch: the stretch starts over under the staffs
  const setup = game.begin(),
    e = new HE.HoopsLive();
  e.start(setup);
  for (let k = 0; k < 90 && !e.result; k++) e.step([tape.take(pad(e.now.tick + 1, 'Home'))]);
  game.help('Home', true); // changed during the stretch, before the sim
  game.sim('half');
  tape.drop();
  assert.equal(game.simming, 'half');
  // (a few stretches under it: the record keeps the sim and where it came, not a half of play)
  play(game, tape, 6, pad, () => {});
  const record = tape.record(game);
  assert.equal(record.stretches, game.stretches);
  assert.ok(record.log.some((c) => c.op === 'sim'));
  const again = R.replay(opts(), JSON.parse(JSON.stringify(record)));
  same(again, game, 'the replay');
  assert.deepEqual(again.log, game.log, 'the same choices, in the same places');
  assert.throws(
    () => R.replay(opts(), { ...record, sides: { Away: record.sides.Home } }),
    /another school/,
  );
});

test('a record plays back to where it stood and plays on the same, and can do nothing the screen couldn’t', () => {
  const opts = () => ({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    neutral: false,
    seed: 'resume',
    people: ['Home'],
  });
  const game = new G.HoopsGame(opts()),
    tape = new R.Tape('Home');
  play(game, tape, 8, thumbs(4));
  // a choice made at the break, then the record as it stands
  game.staffSubsFor('Home', false);
  const kept = JSON.parse(JSON.stringify(tape.record(game)));
  const back = R.replay(opts(), kept),
    again = R.Tape.from(kept, back, 'Home');
  same(back, game, 'the game played back');
  assert.deepEqual(back.autoSubs, [], 'the choice made at the break holds');
  // both play on from the break the same
  play(game, tape, 4, thumbs(5));
  play(back, again, 4, thumbs(5));
  same(back, game, 'played on');
  assert.deepEqual(again.record(back), tape.record(game));

  // what a record can't do: choose for the other team, swap with play under way, or carry junk
  const away = game.team('Away'),
    hostile = {
      ...kept,
      log: [
        {
          at: 0,
          live: false,
          op: 'swap',
          school: 'Away',
          out: away.starters[0],
          in: away.roster[9].player.id,
        },
        { at: 0, live: false, op: 'call', school: 'Away', call: 'pace:push' },
        { at: 1, live: false, op: 'call', school: 'Home', call: 5 },
        { at: 1, live: false, op: 'matchup', school: 'Home', defender: 'x', takes: null },
        {
          at: 2,
          live: true,
          op: 'swap',
          school: 'Home',
          out: game.team('Home').starters[0],
          in: 'nobody',
        },
        null,
        ...kept.log,
      ],
    };
  // none of it takes: the game is the one played, and the replay carries on past the junk
  // only as far as its log lines up
  const replayed = R.replay(opts(), hostile),
    plain = R.replay(opts(), kept);
  assert.deepEqual(replayed.floor, plain.floor);
  same(replayed, R.replay(opts(), { ...kept, log: [] }), 'none of it took');
  assert.equal(replayed.calls.Away.pace, plain.calls.Away.pace);
  assert.throws(() => R.replay(opts(), { ...kept, stands: '1:0:0:0' }), /doesn’t match/);
  assert.throws(() => R.replay({ ...opts(), seed: 'other' }, kept), /another game/);
});
