// Player portraits and the player editor: looks drawn from each player's id, jersey numbers that
// fit the position and never repeat on a roster, and commissioner edits to any player's
// portrait, identity, physical profile, ratings, development trait and contract.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const initial = newWorld({
  name: 'Player editor',
  user: 'Coral Gables',
  seed: 'player-editor',
});
/** A commissioner's dynasty: the full editor. */
const fresh = () => {
  const w = structuredClone(initial);
  w.commissioner = { conference: E.conferenceOf(w, w.user).id, since: w.year };
  return w;
};
const starter = (w, pos = 'QB') =>
  E.roster(w, 'Coral Gables')
    .filter((p) => p.position === pos)
    .sort((a, b) => b.ability - a.ability)[0];

test('every player has a stable portrait drawn from his id, with varied parts', () => {
  const ps = initial.players.slice(0, 400);
  for (const p of ps) {
    const look = E.lookArray(E.defaultLook(p.id));
    assert.deepEqual(look, E.lookArray(E.defaultLook(p.id)));
    E.PORTRAIT_PARTS.forEach((part, i) => assert.ok(look[i] >= 0 && look[i] < part.options.length));
  }
  E.PORTRAIT_PARTS.forEach((part, i) => {
    const seen = new Set(ps.map((p) => E.lookArray(E.defaultLook(p.id))[i]));
    assert.ok(seen.size >= Math.min(4, part.options.length), part.key + ' should vary');
  });
  for (const part of E.PORTRAIT_PARTS) assert.ok(part.options.length >= 4);
  assert.ok(E.PORTRAIT_PARTS.filter((part) => part.options.length >= 8).length >= 9);
});

test('generated portraits resolve to shipped images for both sports and follow basketball recruits into the roster', () => {
  const {
    basketballFaces,
    basketballTones,
    basketballHairStyles,
    footballFaces,
    playerPortraitUrl,
  } = require('../' + out + '/player-appearance.js');
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '../public/assets/players/portraits');
  const expected = {
    football: footballFaces.map((i) => i + '.webp'),
    basketball: basketballFaces.flatMap((_, f) =>
      basketballTones.flatMap((_, t) =>
        basketballHairStyles.map((_, h) => [f, t, h].join('-') + '.webp'),
      ),
    ),
  };
  for (const [sport, files] of Object.entries(expected)) {
    assert.deepEqual(fs.readdirSync(path.join(root, sport)).sort(), files.sort());
    const urls = initial.players.slice(0, 100).map((p) => {
      const src = playerPortraitUrl(sport, p.id);
      assert.equal(playerPortraitUrl(sport, p.id), src);
      assert.ok(fs.existsSync(path.join(__dirname, '../public', src)));
      return src;
    });
    assert.ok(new Set(urls).size > 1);
  }
  assert.equal(
    playerPortraitUrl('basketball', 'mbb-r-2027-12'),
    playerPortraitUrl('basketball', 'mbb-p-2027-12'),
  );
});

test('build follows height and weight', () => {
  const lineman = E.portraitBuild(77, 320),
    corner = E.portraitBuild(71, 185);
  assert.ok(lineman.shoulders > corner.shoulders + 6);
  assert.ok(lineman.neck > corner.neck);
});

// College rules let an offensive and a defensive player share a number, which a 105-man roster needs.
const { sideOf } = require('../' + out + '/portraits.js');
test('jersey numbers fit the position and never repeat on one side of the ball', () => {
  for (const s of initial.schools.slice(0, 30)) {
    const ps = E.roster(initial, s.name);
    for (const side of ['offense', 'defense']) {
      const nums = ps
        .filter((p) => sideOf(p.position) === side)
        .map((p) => E.jerseyNumber(initial, p));
      assert.equal(new Set(nums).size, nums.length, s.name + ' has duplicate ' + side + ' numbers');
    }
    for (const p of ps) {
      const n = E.jerseyNumber(initial, p);
      assert.ok(Number.isInteger(n) && n >= 0 && n <= 99);
    }
  }
  const qbs = E.roster(initial, 'Coral Gables').filter((p) => p.position === 'QB');
  assert.ok(qbs.every((p) => E.jerseyNumber(initial, p) <= 19));
  const ol = E.roster(initial, 'Coral Gables').filter((p) => p.position === 'OL');
  assert.ok(ol.filter((p) => E.jerseyNumber(initial, p) >= 50).length >= ol.length - 2);
});

test('the editor changes portrait, identity, physicals, ratings, trait and contract', () => {
  const w = fresh(),
    p = starter(w),
    // his own ratings, with his best rating raised and a rating his position doesn't count lowered
    top = E.keyRatings(p.position)[0],
    unused = E.weightsOf(p.position).findIndex((x) => x === 0),
    ratings = p.ratings.map((x, i) => (i === top ? Math.min(99, x + 6) : i === unused ? 1 : x)),
    look = E.PORTRAIT_PARTS.map((part) => part.options.length - 1),
    used = new Set(
      E.roster(w, 'Coral Gables')
        .filter((x) => sideOf(x.position) === sideOf(p.position))
        .map((x) => E.jerseyNumber(w, x)),
    ),
    free = [...Array(20).keys()].find((n) => !used.has(n)),
    next = E.act(w, {
      type: 'editPlayer',
      id: p.id,
      patch: {
        name: 'Rafa Molina',
        hometown: 'Hialeah',
        state: 'FL',
        year: 2,
        height: 76,
        weight: 228,
        number: free,
        ratings,
        potential: 95,
        dev: 'elite',
        salary: 750000,
        end: w.year + 3,
        look,
      },
    }),
    q = next.players.find((x) => x.id === p.id);
  assert.equal(q.name, 'Rafa Molina');
  assert.equal(q.hometown, 'Hialeah');
  assert.equal(q.year, 2);
  assert.equal(q.height, 76);
  assert.equal(q.weight, 228);
  assert.equal(E.jerseyNumber(next, q), free);
  // the ratings are saved as set, and the overall is their blend
  assert.deepEqual(q.ratings, ratings);
  assert.equal(q.ability, E.footballOverall(p.position, ratings));
  assert.ok(q.ability >= p.ability);
  // a new position keeps his ratings, and his overall is the new position's blend of them
  const moved = E.act(next, { type: 'editPlayer', id: p.id, patch: { position: 'LB' } }),
    lb = moved.players.find((x) => x.id === p.id);
  assert.deepEqual(lb.ratings, ratings);
  assert.equal(lb.ability, E.footballOverall('LB', ratings));
  assert.equal(E.devTrait(next, q), 'elite');
  assert.equal(q.potential, 95);
  assert.equal(q.salary, 750000);
  assert.deepEqual(E.lookArray(E.lookOf(q)), look);
  assert.equal(next.news[0].title, 'Commissioner edit');
  // The original world is untouched and the edited save still validates.
  assert.notEqual(w.players.find((x) => x.id === p.id).name, 'Rafa Molina');
  assert.equal(E.validateWorld(next), true);
  const auto = E.act(next, { type: 'editPlayer', id: p.id, patch: { dev: 'auto' } });
  assert.equal(auto.players.find((x) => x.id === p.id).dev, undefined);
});

test('the editor works on any school and rejects values a save cannot hold', () => {
  const w = fresh(),
    other = E.roster(w, 'State of Ohio')[0],
    edited = E.act(w, { type: 'editPlayer', id: other.id, patch: { position: 'S' } });
  assert.equal(edited.players.find((x) => x.id === other.id).position, 'S');
  const p = starter(w),
    mate = starter(w, 'WR'),
    taken = E.jerseyNumber(w, mate);
  const bad = [
    [{ number: taken }, /already belongs/],
    [{ ratings: [80, 80, 80] }, /1–99/],
    [{ ratings: p.ratings.map((x, i) => (i ? x : 100)) }, /1–99/],
    [{ ratings: p.ratings.map((x, i) => (i ? x : 70.5)) }, /1–99/],
    [{ look: [1, 2, 3] }, /portrait part/],
    [{ look: E.PORTRAIT_PARTS.map(() => 9) }, /portrait part/],
    [{ name: '  ' }, /1–60/],
    [{ state: 'Florida' }, /two-letter/],
    [{ height: 95 }, /Height/],
    [{ weight: 90 }, /Weight/],
    [{ year: 6 }, /1–5/],
    [{ end: w.year + 9 }, /six years/],
    [{ dev: 'legend' }, /development trait/],
  ];
  for (const [patch, error] of bad)
    assert.throws(() => E.act(w, { type: 'editPlayer', id: p.id, patch }), error);
  assert.throws(() => E.act(w, { type: 'editPlayer', id: 'nobody', patch: {} }), /not found/);
});

test('an athletic director edits only looks, names, hometowns and numbers', () => {
  const w = structuredClone(initial),
    p = starter(w),
    look = E.PORTRAIT_PARTS.map(() => 0),
    next = E.act(w, {
      type: 'editPlayer',
      id: p.id,
      patch: { name: 'New Name', hometown: 'Hialeah', look },
    });
  assert.equal(next.players.find((x) => x.id === p.id).name, 'New Name');
  assert.equal(next.news.length, w.news.length);
  for (const patch of [
    { ratings: p.ratings.map(() => 99) },
    { potential: 99 },
    { end: w.year + 3 },
  ])
    assert.throws(() => E.act(w, { type: 'editPlayer', id: p.id, patch }), /commissioner/);
  assert.throws(
    () => E.act(w, { type: 'editRecruit', id: w.recruits[0].id, patch: { stars: 5 } }),
    /commissioner/,
  );
});

test('edits are off in online leagues', () => {
  const w = fresh();
  w.league = { id: 'league-1' };
  assert.throws(
    () => E.act(w, { type: 'editPlayer', id: starter(w).id, patch: { name: 'X' } }),
    /online leagues/,
  );
});

test('saves with bad portrait or number fields are rejected', () => {
  const w = fresh(),
    p = w.players[0];
  p.look = [0, 0, 0];
  assert.throws(() => E.validateWorld(w));
  p.look = undefined;
  p.number = 140;
  assert.throws(() => E.validateWorld(w));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

test('one appearance survives save validation and drives the roster portrait', () => {
  const { resolveAppearance, playerPortraitUrl, validAppearance } = require(
    '../' + out + '/player-appearance.js',
  );
  const w = fresh(),
    p = starter(w);
  const thumb =
    'data:image/webp;base64,' +
    require('node:fs')
      .readFileSync(
        require('node:path').join(__dirname, '../public/assets/players/portraits/football/12.webp'),
      )
      .toString('base64');
  const appearance = {
    face: 12,
    tone: 2,
    hair: 27,
    hairColor: 1,
    eyeColor: 2,
    facialHair: 5,
    facialHairColor: 3,
    features: { upperLip: 50, eyeSpacing: -25 },
    portrait: thumb,
  };
  const next = E.act(w, { type: 'editPlayer', id: p.id, patch: { appearance } });
  assert.equal(E.validateWorld(next), true);
  const saved = JSON.parse(JSON.stringify(next.players.find((other) => other.id === p.id)));
  assert.deepEqual(resolveAppearance('football', p.id, saved.appearance), appearance);
  assert.equal(playerPortraitUrl('football', p.id, saved.appearance), thumb);
  assert.equal(p.appearance, undefined);
  const FB = require('../' + out + '/football.js');
  const match = FB.startMatch(
    next,
    next.season.games.find((g) => g.home === p.school || g.away === p.school),
  );
  const actor = match.teams[p.school].players.find((a) => a.id === p.id);
  const { portrait, ...renderChoices } = appearance;
  assert.deepEqual(actor.appearance, renderChoices);
  assert.notEqual(saved.appearance.features, appearance.features);
  for (const bad of [
    { ...appearance, face: 233 },
    { ...appearance, features: { eyeSpacing: 101 } },
    { ...appearance, features: { eyeSpacing: 1.1 } },
    { ...appearance, features: { unknownFeature: 5 } },
    { ...appearance, features: ['noseWidth'] },
    { ...appearance, hair: 43 },
    { ...appearance, hairColor: -1 },
    { ...appearance, facialHair: 0, facialHairColor: 4 },
    { ...appearance, eyeColor: 99 },
    { ...appearance, tone: 7 },
    { ...appearance, portrait: 'https://example.com/face.png' },
    { ...appearance, portrait: thumb.slice(0, -4) },
  ]) {
    assert.equal(validAppearance('football', bad), false);
    assert.throws(() => E.previewPlayerEdit(w, p, { appearance: bad }), /appearance/);
  }
});

test('basketball edits keep the chosen appearance and reserve a unique game jersey', () => {
  const { baseRoster } = require('../' + out + '/hoops/season.js');
  const { hoopsNumbers } = require('../' + out + '/hoops/numbers.js');
  const { applyHoopsPatch } = require('../' + out + '/hoops/editor.js');
  const { playerPortraitUrl, resolveAppearance } = require('../' + out + '/player-appearance.js');
  const roster = baseRoster('mbb', 'Michigan'),
    [player, mate] = roster;
  const appearance = { face: 5, tone: 6, hair: 2 };
  const numbers = hoopsNumbers(roster);
  assert.throws(
    () => applyHoopsPatch(player, { number: numbers.get(mate.id) }, roster),
    /teammate/,
  );
  const edited = applyHoopsPatch(player, { appearance, number: 98, wt: 200 }, roster);
  assert.equal(hoopsNumbers([edited, ...roster.slice(1)]).get(player.id), 98);
  assert.equal(edited.wt, 200);
  assert.equal(player.number, undefined);
  assert.equal(
    playerPortraitUrl('basketball', player.id, edited.appearance),
    '/assets/players/portraits/basketball/5-6-2.webp',
  );
  assert.deepEqual(resolveAppearance('basketball', mate.id, appearance), appearance);
  assert.throws(
    () => applyHoopsPatch(player, { appearance: { ...appearance, face: 6 } }),
    /appearance/,
  );
  const occupied = Array.from({ length: 25 }, (_, i) => ({
    ...player,
    id: 'reserve-' + i,
    number: i === 0 || i === 1 ? 98 : undefined,
  }));
  assert.equal(new Set(hoopsNumbers(occupied).values()).size, occupied.length);
});

test('editing one feature preserves the original face and complexion source', () => {
  const {
    resolveAppearance,
    withSkinTone,
    requiresCustomPortrait,
    sameAppearance,
    playerPortraitUrl,
    validAppearance,
  } = require('../' + out + '/player-appearance.js');
  const { FACE_FEATURES } = require('../' + out + '/face-features.mjs');
  for (const sport of ['football', 'basketball']) {
    const id = 'player-014';
    const original = resolveAppearance(sport, id);
    const nextTone = (original.tone + 1) % 7;
    const moved = withSkinTone(sport, original, nextTone);
    assert.equal(moved.face, original.face);
    assert.equal(moved.hair, original.hair);
    assert.equal(moved.baseTone, sport === 'basketball' ? original.tone : undefined);
    assert.equal(requiresCustomPortrait(sport, original), false);
    assert.equal(requiresCustomPortrait(sport, moved), true);
    assert.deepEqual(withSkinTone(sport, moved, original.tone), original);
    for (const { key } of FACE_FEATURES) {
      for (const value of [-100, 100]) {
        const sculpted = { ...original, features: { [key]: value } };
        assert.ok(validAppearance(sport, sculpted));
        assert.equal(sameAppearance(sculpted, original), false);
        assert.equal(sameAppearance({ ...original, features: { [key]: 0 } }, original), true);
        assert.equal(requiresCustomPortrait(sport, sculpted), true);
      }
    }
    const portrait =
      'data:image/webp;base64,' +
      require('node:fs')
        .readFileSync(
          require('node:path').join(
            __dirname,
            '../public/assets/players/portraits/basketball/2-3-1.webp',
          ),
        )
        .toString('base64');
    const custom = { ...moved, hair: 42, features: { noseWidth: 25, upperLip: -50 }, portrait };
    assert.ok(validAppearance(sport, custom));
    assert.equal(playerPortraitUrl(sport, id, custom), portrait);
    assert.ok(sameAppearance(custom, { ...custom, features: { upperLip: -50, noseWidth: 25 } }));
    const fallback = playerPortraitUrl(sport, id, { ...custom, portrait: undefined });
    assert.ok(
      require('node:fs').existsSync(require('node:path').join(__dirname, '../public', fallback)),
    );
  }
});
