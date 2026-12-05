// Real basketball games in a season's shared places (docs/LIVE_GAME.md, Basketball real games):
// a league member's live game, replayed by every device, and live games in the tournaments.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { dir, zags, thumbs, play } = require('./live-hoops-play.cjs');
const E = require(path.resolve(dir, 'engine.js')),
  L = require(path.resolve(dir, 'league.js')),
  HL = require(path.resolve(dir, 'hoops/live.js')),
  G = require(path.resolve(dir, 'live/hoops-game.js')),
  R = require(path.resolve(dir, 'live/hoops-record.js'));

test('a league member plays live: the league replays the record; a member’s own game only', () => {
  let w = zags();
  for (let i = 0; i < 40 && !HL.nextLive(w, 'mbb')?.ready; i++)
    w = E.act(w, { type: 'advance', until: 'event' });
  const live = HL.nextLive(w, 'mbb'),
    opponent = live.home === 'Spokane' ? live.away : live.home,
    // another member, playing someone else this week
    other = w.hoops.mbb.games.find(
      (g) => g.wk === live.wk && ![g.h, g.a].includes('Spokane') && ![g.h, g.a].includes(opponent),
    ).h;
  const league = L.startLeague(w, 'lg-live', ['Spokane', other]);
  const game = new G.HoopsGame(HL.liveOptions(league, live)),
    tape = new R.Tape('Spokane');
  play(game, tape, 6, thumbs(5));
  const record = JSON.parse(JSON.stringify(tape.record(game))),
    action = { type: 'hoopsLive', sport: 'mbb', key: live.key, record };
  // every member's device replays the record to the same game
  const a = L.applyMemberAction(league, 'Spokane', action),
    b = L.applyMemberAction(structuredClone(league), 'Spokane', action),
    i = Number(live.key.slice(1));
  assert.ok(a.hoops.mbb.games[i].hs !== undefined, 'the game is kept');
  assert.deepEqual(a.hoops.mbb.games[i], b.hoops.mbb.games[i]);
  assert.deepEqual(
    a.hoops.mbb.boxes.find((x) => x.id === a.hoops.mbb.games[i].box),
    b.hoops.mbb.boxes.find((x) => x.id === b.hoops.mbb.games[i].box),
  );
  assert.equal(a.hoops.user, league.hoops.user, 'the host school stays in place');
  // one member can't play another's game, and two members' game is never played alone: Home
  // offers it as an online game between them
  assert.throws(() => L.applyMemberAction(league, other, action), /your own|not valid/);
  const both = L.startLeague(w, 'lg-both', ['Spokane', opponent]);
  assert.throws(() => L.applyMemberAction(both, 'Spokane', action), /two people/);
  assert.equal(HL.nextLive(both, 'mbb')?.versus, true, 'and Home offers it online');
});

test('tournament games: the days before a round play first, and a live result moves the winner on', () => {
  let w = zags();
  // to the conference tournament week
  for (let i = 0; i < 200 && E.act && w.hoops.mbb.step < 999; i++) {
    const ev = require(path.resolve(dir, 'hoops/season.js')).currentEvent(w.hoops.mbb);
    if (ev.key === 'conftourney') break;
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  const SE = require(path.resolve(dir, 'hoops/season.js'));
  assert.equal(SE.currentEvent(w.hoops.mbb).key, 'conftourney');
  const live = HL.nextLive(w, 'mbb');
  assert.ok(live, 'the person has a tournament game');
  assert.ok(live.key.startsWith('b'));
  w = E.act(w, HL.toGameDay(w.hoops.mbb, live));
  const now = HL.nextLive(w, 'mbb');
  assert.equal(now.key, live.key);
  assert.ok(now.ready, 'on its day both teams are set');
  // every game of an earlier day is played; nothing on or after it is
  const s = w.hoops.mbb;
  for (const x of s.games.filter((g) => g.k === 't'))
    assert.ok(x.d < now.d, 'only earlier days played');
  const game = new G.HoopsGame(HL.liveOptions(w, now)),
    tape = new R.Tape('Spokane');
  game.sim('end');
  play(game, tape, 2000, thumbs(1));
  const after = E.act(w, {
    type: 'hoopsLive',
    sport: 'mbb',
    key: now.key,
    record: tape.record(game),
  });
  const bg = Object.values(after.hoops.mbb.post.conf)
    .flatMap((b) => b.games)
    .find((g) => 'b' + g.id === now.key);
  const winner = game.score[now.home] > game.score[now.away] ? now.home : now.away;
  assert.equal(bg.w, winner, 'the winner moves on');
  const kept = after.hoops.mbb.games[bg.g];
  assert.equal(kept.k, 't');
  assert.equal(kept.hs, game.score[kept.h]);
  E.validateWorld(after);
});
