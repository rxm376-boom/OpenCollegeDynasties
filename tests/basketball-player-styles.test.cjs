const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const build = path.resolve(root, require('./dynasty-build.cjs')());
const {
  basketballStyleOptions,
  eligibleBasketballFinish,
  generateBasketballStyles,
  resolveBasketballStyles,
  restoreBasketballStyles,
  validBasketballStyles,
} = require(path.join(build, 'hoops/player-styles.js'));

test('basketball styles vary on generated players and stay with them in live games', () => {
  const { quickHoopsGame, quickLineup } = require(path.join(build, 'engine.js'));
  const { liveOptions } = require(path.join(build, 'hoops/live.js'));
  const home = 'Spokane',
    away = 'Durham';
  const { world, live } = quickHoopsGame({ home, away, user: home, seed: 'styles' });
  const game = liveOptions(world, live);
  for (const team of [game.home, game.away]) {
    const lineup = quickLineup('mbb', team.school).team;
    const byId = new Map(lineup.roster.map(({ player }) => [player.id, player.styles]));
    for (const { player } of team.roster) {
      assert.ok(validBasketballStyles(player.styles));
      assert.deepEqual(player.styles, generateBasketballStyles(player.id, player.r));
      assert.deepEqual(player.styles, byId.get(player.id));
    }
    assert.ok(new Set(team.roster.map(({ player }) => JSON.stringify(player.styles))).size > 1);
  }
});

test('basketball edits validate and preserve a recruit’s chosen styles when he signs', () => {
  const { makeClass, enroll } = require(path.join(build, 'hoops/recruiting.js'));
  const { applyHoopsPatch } = require(path.join(build, 'hoops/player-patch.js'));
  const { validateRosterEdits } = require(path.join(build, 'universe-roster.js'));
  const recruits = makeClass('mbb', 2027, 100);
  for (const [style, { options }] of Object.entries(basketballStyleOptions)) {
    const choices = new Set(recruits.map((p) => p.styles[style]));
    if (style === 'dunk' || style === 'layup') {
      assert.ok(choices.size > 1, style);
      assert.ok(
        [...choices].every((choice) => options.some(([id]) => id === choice)),
        style,
      );
    } else assert.equal(choices.size, options.length, style);
  }
  const [recruit] = recruits;
  assert.deepEqual(recruit.styles, generateBasketballStyles(recruit.id, recruit.r));
  const jumper = recruit.styles.jumper === 'standard' ? 'early' : 'standard';
  const styles = { ...recruit.styles, jumper };
  const edited = applyHoopsPatch(recruit, { styles });
  const player = enroll({ year: 2027 }, { ...edited, commit: 'Durham' });
  assert.deepEqual(player.styles, styles);
  assert.notEqual(recruit.styles.jumper, player.styles.jumper);
  const transfer = { ...recruit, player, commit: 'Spokane' };
  assert.deepEqual(enroll({ year: 2028 }, transfer).styles, styles);
  const rosterEdits = { Durham: { mbb: { 0: { styles } } } };
  assert.deepEqual(validateRosterEdits(rosterEdits, new Set(['Durham']), new Set()), rosterEdits);
  assert.throws(
    () => applyHoopsPatch(recruit, { styles: { ...styles, jumper: 'unknown' } }),
    /animation styles/,
  );
});

test('generated finishing preferences use the individual dunk and inside ratings', async () => {
  const { rimFinishes } = await import('../lib/dynasty/live/basketball-rim-finishes.mjs');
  const { R } = require(path.join(build, 'hoops/types.js'));
  for (const ratings of [
    [40, 90],
    [65, 65],
    [90, 40],
  ]) {
    for (const style of ['dunk', 'layup']) {
      const records = rimFinishes.filter((f) => f.style === style);
      const rating = ratings[style === 'dunk' ? R.DNK : R.INS];
      const eligible = records.filter((f) => eligibleBasketballFinish(f.difficulty, rating));
      // A catalog without a basic finish can still supply a signature for the editor.
      const athletic = records.filter((f) => eligibleBasketballFinish(f.difficulty, 65));
      const pool = eligible.length ? eligible : athletic.length ? athletic : records;
      const ids = new Set(pool.map((f) => f.id));
      for (let i = 0; i < 48; i++) {
        const generated = generateBasketballStyles('test-athlete-' + i, ratings);
        assert.ok(ids.has(generated[style]), generated[style]);
      }
    }
  }
});

test('legacy basketball preferences fill once and follow the athlete from the portal', () => {
  const ratings = [45, 50];
  const id = 'mbb-p-2027-46';
  const generated = generateBasketballStyles(id, ratings);
  assert.deepEqual(generated, generateBasketballStyles('mbb-r-2027-46', ratings));
  const { dunk, layup, ...oldProfile } = generated;
  oldProfile.jumper = 'forward';
  assert.ok(validBasketballStyles(oldProfile));
  assert.ok(!validBasketballStyles({ ...oldProfile, dunk: 'unknown-take' }));
  assert.ok(!validBasketballStyles({ ...oldProfile, other: 'anything' }));
  const oldPlayer = { id, r: ratings, styles: oldProfile };
  const transfer = {
    id: 'portal-guest',
    r: ratings,
    player: { ...oldPlayer, styles: { ...oldProfile, layup } },
    styles: { dunk },
  };
  const recruit = { id: 'mbb-r-2027-88', r: ratings };
  const sport = { players: [oldPlayer], recruits: [recruit], transfers: [transfer] };
  restoreBasketballStyles(sport);
  const expected = { ...generated, jumper: 'forward' };
  assert.deepEqual(oldPlayer.styles, expected);
  assert.deepEqual(transfer.styles, expected);
  assert.deepEqual(transfer.player.styles, expected);
  assert.deepEqual(recruit.styles, generateBasketballStyles(recruit.id, ratings));
  const alternateDunk = basketballStyleOptions.dunk.options.find(([id]) => id !== dunk)[0];
  const wrapper = { ...expected, dunk: alternateDunk };
  const fromWrapper = {
    ...transfer,
    styles: wrapper,
    player: { ...oldPlayer, styles: { ...oldProfile, layup } },
  };
  restoreBasketballStyles({ players: [], recruits: [], transfers: [fromWrapper] });
  assert.equal(fromWrapper.styles, wrapper);
  assert.deepEqual(fromWrapper.player.styles, wrapper);
  const persisted = oldPlayer.styles;
  oldPlayer.r = [99, 99];
  restoreBasketballStyles(sport);
  assert.equal(oldPlayer.styles, persisted);
  assert.equal(resolveBasketballStyles(id, persisted, [99, 99]), persisted);
});

test('each editable basketball style is bound to a packed take with matching action cues', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const {
    basketballBinding,
    basketballDribble,
    basketballPhases,
    basketballStyleMoves,
    basketballFinishPhases,
    basketballFinishBankForClip,
  } = localTypescript(path.join(root, 'components/dynasty/live/players/basketball-binding.ts'));
  const { HOOPS_MOVES } = require(path.join(build, 'live/hoops.js'));
  const { readGlb } = await import('../scripts/asset-motion-inventory.mjs');
  const { doc } = readGlb(
    path.join(root, 'public/assets/players/basketball/animations/live-player.glb'),
  );
  const clips = new Map(
    doc.animations.map((animation) => [
      animation.name,
      Math.max(...animation.samplers.map((s) => doc.accessors[s.input].max[0])),
    ]),
  );
  const { rimFinishes } = await import('../lib/dynasty/live/basketball-rim-finishes.mjs');
  const banks = new Map();
  for (const [style, { options }] of Object.entries(basketballStyleOptions)) {
    if (style === 'layup' || style === 'dunk') {
      const records = rimFinishes.filter((finish) => finish.style === style);
      assert.ok(records.length > 0);
      assert.deepEqual(
        options,
        records.map(({ id, label }) => [id, label]),
      );
      assert.equal(new Set(records.map((f) => f.id)).size, records.length);
      for (const finish of records) {
        const phases = basketballFinishPhases[finish.id];
        assert.equal(phases.at(-1).end, HOOPS_MOVES[finish.move].ticks, finish.id);
        for (const { clip } of phases) {
          const file = basketballFinishBankForClip[clip];
          assert.ok(file, clip);
          if (!banks.has(file)) {
            const { doc } = readGlb(path.join(root, 'public', file));
            banks.set(file, new Set(doc.animations.map((a) => a.name)));
          }
          assert.ok(banks.get(file).has(clip), clip);
          assert.ok(banks.get(file).has(clip + '-mirror'), clip);
        }
      }
      continue;
    }
    if (style === 'stationary' || style === 'moving') {
      assert.equal(basketballDribble[style].length, options.length);
      for (const { clip, push, floor } of basketballDribble[style]) {
        assert.ok(push < floor && floor <= clips.get(clip), clip);
        assert.ok(clips.has(clip + '-mirror'), clip);
      }
      continue;
    }
    for (const move of basketballStyleMoves[style]) {
      const { ticks, markers } = HOOPS_MOVES[move];
      const takes = basketballBinding.moves[move].clips;
      assert.equal(takes.length, options.length, move);
      for (const take of takes) {
        const phases = basketballPhases[take];
        if (!phases) {
          assert.ok(clips.has(take), take);
          continue;
        }
        assert.equal(phases.at(-1).end, ticks, take);
        for (const phase of phases) assert.ok(clips.has(phase.clip), phase.clip);
        if (style === 'jumper') assert.equal(phases[2].end, markers.release, take);
        if (style === 'crossover' || style === 'betweenLegs') {
          assert.equal(phases[0].end, markers.release, take);
          assert.equal(phases[1].end, markers.secure, take);
        }
      }
    }
  }
});
