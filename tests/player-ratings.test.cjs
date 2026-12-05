// Player ratings in both sports: every player carries his sport's full set, and the ratings are
// the truth: a position's overall is computed from them, growth and the editor change them, each
// moment of a game reads the ratings it is about (football reads every rating a position's
// overall counts), basketball matchups decide each shot, and stamina moves minutes without
// putting a lower-rated player ahead of a better one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const F = require('../' + out + '/football.js');
const RT = require('../' + out + '/ratings.js');
const T = require('../' + out + '/hoops/types.js');
const HP = require('../' + out + '/hoops/players.js');
const SIM = require('../' + out + '/hoops/sim.js');
const SE = require('../' + out + '/hoops/season.js');
const rng = require('../' + out + '/hoops/recruiting.js').rngFor;
const w = newWorld({ name: 'Ratings', user: 'Coral Gables', seed: 'player-ratings' });

test('every rating set blends into the overall, and each position counts its own ratings', async () => {
  const FS = await import('../lib/dynasty/football-schema.mjs'),
    S = await import('../lib/dynasty/schema.mjs');
  assert.equal(FS.FOOTBALL_RATING_COUNT, RT.RATING_COUNT, 'football saves check every rating');
  assert.equal(S.HOOPS_RATING_COUNT, T.RATING_COUNT, 'basketball saves check every rating');
  assert.ok(RT.RATING_COUNT >= 25 && T.RATING_COUNT >= 18, 'both sports rate in depth');
  for (const [pos, weights] of Object.entries(RT.POSITION_WEIGHTS)) {
    assert.equal(weights.length, RT.RATING_COUNT);
    assert.ok(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-9, pos);
  }
  for (const [pos, weights] of Object.entries(HP.POS_WEIGHTS)) {
    assert.equal(weights.length, T.RATING_COUNT);
    assert.ok(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-9, pos);
  }
  assert.ok(T.RATING_LABELS.includes('Dunk'));
  // football: every player and prospect stores his ratings, and his overall is their blend
  const whole = (r) =>
    r.length === RT.RATING_COUNT && r.every((x) => Number.isInteger(x) && x >= 1 && x <= 99);
  for (const p of w.players) {
    assert.ok(whole(p.ratings), p.id);
    assert.equal(p.ability, RT.overall(p.position, p.ratings), p.position + ' ' + p.id);
    assert.ok(p.ability <= p.potential, p.id);
  }
  for (const p of [...w.recruits, ...w.transfers]) {
    assert.ok(whole(p.ratings), p.id);
    assert.ok(RT.overall(p.position, p.ratings) <= p.potential, p.id);
  }
  // each position stands out where it should: corners are faster than linemen at the same overall
  const typical = (pos) => RT.typical(pos, 70);
  assert.ok(typical('CB')[RT.R.SPD] > typical('OL')[RT.R.SPD] + 20);
  assert.ok(typical('OL')[RT.R.STR] > typical('CB')[RT.R.STR] + 20);
  assert.ok(typical('QB')[RT.R.DAC] > typical('LB')[RT.R.DAC] + 25);
  // a heavier player at the same overall is stronger and a step slower
  const light = RT.typical('RB', 70, 190),
    heavy = RT.typical('RB', 70, 235);
  assert.ok(heavy[RT.R.STR] > light[RT.R.STR] && heavy[RT.R.SPD] < light[RT.R.SPD]);
  // a year's growth goes into his ratings; the overall follows them and never passes his ceiling
  const grown = structuredClone(w),
    PL = require('../' + out + '/planning.js');
  for (const p of grown.players.filter((p) => p.ability <= 75).slice(0, 2000)) {
    const before = p.ratings.slice();
    p.potential = Math.max(p.potential, p.ability + 3);
    PL.growRatings(grown, p, 3);
    assert.ok(
      p.ratings.every((x, i) => x >= before[i]),
      'ratings never fall',
    );
    assert.equal(p.ability, RT.overall(p.position, p.ratings));
    assert.ok(
      Math.abs(RT.overallOf(p.position, p.ratings) - RT.overallOf(p.position, before) - 3) < 0.5,
    );
  }
  // basketball: a player's overall is his position's blend
  const s = SE.createSport('mbb', 'player-ratings', 2026, 0);
  for (const p of s.players.slice(0, 300)) {
    assert.equal(p.r.length, T.RATING_COUNT);
    assert.equal(p.ovr, HP.overall(p.pos, p.r));
  }
});

/** One football player of each side, rated `n` in the given ratings (for this game only). */
function rate(m, school, position, slots, n) {
  for (const p of m.teams[school].players.filter((p) => p.position === position)) {
    p.ratings = p.ratings.slice();
    for (const i of slots) p.ratings[i] = n;
  }
}
/** Stat totals over a few games of the user's opener, for the user's side (`us`) and the
 * opponent's (`them`), after `make` changes the ratings on the field. */
function seasonOf(make, games = 6) {
  const STAT = require('../' + out + '/statistics.js'),
    totals = { us: {}, them: {} };
  for (let i = 0; i < games; i++) {
    const g = w.season.games.find((g) => g.home === 'Coral Gables' || g.away === 'Coral Gables'),
      m = F.startMatch(w, { ...g, id: g.id + ':' + i });
    make(m);
    F.simulateMatch(m);
    for (const [, , , school, v] of Object.values(m.stats)) {
      const t = totals[school === 'Coral Gables' ? 'us' : 'them'];
      STAT.STAT_KEYS.forEach((k, j) => (t[k] = (t[k] || 0) + (v[j] || 0)));
    }
  }
  return totals;
}

test('speed comes by position: backs, receivers and corners fastest, linemen slowest, quarterbacks the widest spread', () => {
  const by = {};
  for (const p of w.players) (by[p.position] ??= []).push(p.ratings[RT.R.SPD]);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length,
    sd = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2))),
    avg = (pos) => mean(by[pos]);
  for (const fast of ['RB', 'WR', 'CB'])
    for (const slow of ['QB', 'TE', 'DL', 'OL'])
      assert.ok(avg(fast) > avg(slow) + 8, `${fast} ${avg(fast)} vs ${slow} ${avg(slow)}`);
  assert.ok(avg('OL') < avg('DL') - 10, 'tackles and guards are the slowest men on the field');
  for (const pos of Object.keys(by))
    if (pos !== 'QB' && by[pos].length > 50)
      assert.ok(sd(by.QB) > sd(by[pos]) + 4, `QB spread ${sd(by.QB)} vs ${pos} ${sd(by[pos])}`);
  const qb = [...by.QB].sort((a, b) => a - b);
  assert.ok(
    qb[Math.floor(qb.length * 0.05)] < avg('OL') - 5 &&
      qb[Math.floor(qb.length * 0.95)] > avg('RB') + 5,
    'a pocket passer slower than a tackle and a running quarterback faster than a back both turn up',
  );
});

test('speed is mostly there at eighteen: a class apart is a point or so of it, and a year of growth adds none to three', () => {
  const PL = require('../' + out + '/planning.js'),
    by = {};
  for (const p of w.players)
    if (p.year >= 0 && p.year <= 3)
      (by[p.position] ??= [[], [], [], []])[p.year].push(p.ratings[RT.R.SPD]);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const pos of ['RB', 'WR', 'CB', 'LB', 'OL']) {
    const [fr, , , sr] = by[pos].map(mean);
    assert.ok(sr - fr < 6, `${pos}: freshmen ${fr.toFixed(1)}, seniors ${sr.toFixed(1)}`);
  }
  for (const p of w.players.filter((p) => p.position === 'RB' && p.ability < 70).slice(0, 200)) {
    const q = structuredClone(p),
      before = q.ratings[RT.R.SPD];
    PL.growRatings(w, q, 4);
    const gain = q.ratings[RT.R.SPD] - before;
    assert.ok(gain >= 0 && gain <= 3, `speed grew ${gain}`);
    assert.ok(Math.abs(q.ability - p.ability - 4) <= 1, `overall grew ${q.ability - p.ability}`);
  }
});

test("a usual man's speed is where the ratings put a real one's at that level", () => {
  // (the picture of a man a side hasn't seen once had speed follow the overall all the way while
  // real men's follow it halfway: a usual corner on a strong side read a few points too fast)
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const pos of ['CB', 'RB', 'OL'])
    for (const level of [55, 85]) {
      const real = mean(
          Array.from(
            { length: 300 },
            (_, i) => RT.generate(`usual-${pos}-${level}-${i}`, pos, level)[RT.R.SPD],
          ),
        ),
        usual = RT.typical(pos, level)[RT.R.SPD];
      assert.ok(
        Math.abs(real - usual) < 3,
        `${pos} at ${level}: real ${real.toFixed(1)}, usual ${usual}`,
      );
    }
});

test('ratings drive the stats: the rated player makes the play', () => {
  const R = RT.R,
    us = 'Coral Gables',
    them = (m) => (m.home === us ? m.away : m.home);
  // football: accurate passers complete more; a secure ball carrier fumbles less
  const sharp = seasonOf((m) => rate(m, us, 'QB', [R.SAC, R.MAC, R.DAC], 95)),
    wild = seasonOf((m) => rate(m, us, 'QB', [R.SAC, R.MAC, R.DAC], 35));
  const pct = (t) => t.us.completions / t.us.passAttempts;
  assert.ok(pct(sharp) > pct(wild) + 0.04, `${pct(sharp)} vs ${pct(wild)}`);
  const secure = seasonOf((m) => {
      for (const s of [m.home, m.away])
        for (const pos of ['QB', 'RB', 'WR', 'TE']) rate(m, s, pos, [R.BSC], 99);
    }, 8),
    loose = seasonOf((m) => {
      for (const s of [m.home, m.away])
        for (const pos of ['QB', 'RB', 'WR', 'TE']) rate(m, s, pos, [R.BSC], 15);
    }, 8);
  const fumbles = (t) => t.us.fumbles + t.them.fumbles;
  assert.ok(fumbles(loose) > fumbles(secure), `${fumbles(loose)} vs ${fumbles(secure)}`);
  // a pass rush that beats protection gets sacks
  const rush = seasonOf((m) => {
      rate(m, them(m), 'DL', [R.PRS, R.ACC], 99);
      rate(m, us, 'OL', [R.PBK], 30);
    }),
    held = seasonOf((m) => {
      rate(m, them(m), 'DL', [R.PRS, R.ACC], 30);
      rate(m, us, 'OL', [R.PBK], 99);
    });
  assert.ok(rush.them.sacks > held.them.sacks, `${rush.them.sacks} vs ${held.them.sacks}`);

  // basketball: shooters shoot what they're good at, and the event goes to the rated player
  const s = SE.createSport('mbb', 'player-ratings', 2026, 0),
    leagueCalib = SE.calibOf(s),
    // Use the league's raw tendency as the baseline to isolate a player's shot selection.
    calib = { ...leagueCalib, s3: leagueCalib.norms.s3 },
    side = (t) => ({
      school: t,
      players: s.players.filter((p) => p.school === t).map((p) => structuredClone(p)),
      style: { pace: 68, three: 1, defense: 'man' },
      game: 70,
    }),
    a = side('Durham'),
    b = side('Kansas'),
    starters = HP.rotation(a.players).slice(0, 5),
    [shooter, slasher, thief] = starters.filter((p) => p.pos !== 'PG'),
    // the man whose job is to have the ball
    sloppy = starters.find((p) => p.pos === 'PG'),
    H = T.R;
  assert.ok(sloppy, 'Durham starts a point guard');
  Object.assign(shooter.r, { [H.THR]: 95, [H.INS]: 40, [H.PST]: 30, [H.DNK]: 30, [H.MID]: 60 });
  Object.assign(slasher.r, { [H.THR]: 25, [H.INS]: 92, [H.DNK]: 95, [H.PST]: 85, [H.MID]: 50 });
  Object.assign(thief.r, { [H.STL]: 99 });
  Object.assign(sloppy.r, { [H.HAN]: 25, [H.IQ]: 30 });
  for (const p of starters) p.ovr = HP.overall(p.pos, p.r);
  // the coach keeps these five as his starters whatever their new overalls
  a.order = starters.map((p) => p.id);
  const sum = {};
  const add = (id, k, n) => {
    sum[id] ??= {};
    sum[id][k] = (sum[id][k] || 0) + n;
  };
  for (let i = 0; i < 200; i++) {
    const g = SIM.playGame(calib, a, b, false, rng('ratings' + i));
    for (const l of g.home) {
      add(l.id, 'fga', l.s[T.FGA]);
      add(l.id, 'tpa', l.s[T.TPA]);
      add(l.id, 'fgm', l.s[T.FGM]);
      add(l.id, 'tpm', l.s[T.TPM]);
      add(l.id, 'stl', l.s[T.STL]);
      add(l.id, 'tov', l.s[T.TOV]);
      add(l.id, 'min', l.s[T.MIN]);
    }
  }
  const share3 = (p) => sum[p.id].tpa / sum[p.id].fga,
    twoPct = (p) => (sum[p.id].fgm - sum[p.id].tpm) / (sum[p.id].fga - sum[p.id].tpa),
    per = (p, k) => sum[p.id][k] / sum[p.id].min;
  assert.ok(share3(shooter) > 0.6, 'the shooter lives behind the arc: ' + share3(shooter));
  assert.ok(share3(slasher) < 0.1, 'the slasher attacks the rim: ' + share3(slasher));
  assert.ok(twoPct(slasher) > twoPct(shooter) + 0.05, 'rim shots and dunks go in more');
  const others = starters.filter((p) => p !== thief);
  assert.ok(
    others.every((p) => per(thief, 'stl') > per(p, 'stl')),
    'steals go to the thief',
  );
  assert.ok(
    starters.filter((p) => p !== sloppy).every((p) => per(sloppy, 'tov') > per(p, 'tov') * 0.9),
    'the loose handler turns it over most',
  );
});

test('the football game reads every rating each position’s overall counts', () => {
  const read = {};
  for (let i = 0; i < 6; i++) {
    const g = w.season.games.filter((g) => g.week === 1)[i],
      m = F.startMatch(w, { ...g, id: g.id + ':reads' });
    for (const team of Object.values(m.teams))
      for (const p of team.players) {
        const seen = (read[p.position] ??= new Set());
        p.ratings = new Proxy(p.ratings.slice(), {
          get(target, key) {
            if (typeof key === 'string' && /^\d+$/.test(key)) seen.add(Number(key));
            return target[key];
          },
        });
      }
    F.simulateMatch(m);
  }
  for (const [pos, weights] of Object.entries(RT.POSITION_WEIGHTS)) {
    const unread = weights
      .map((x, i) => (x > 0 && !read[pos]?.has(i) ? RT.RATING_LABELS[i] : null))
      .filter(Boolean);
    assert.deepEqual(unread, [], pos + ' ratings the game never reads');
  }
});

test('the games read players only through skills, the same skills each overall is built from', () => {
  const fs = require('node:fs'),
    src = (f) => fs.readFileSync(__dirname + '/../lib/dynasty/' + f, 'utf8');
  // no rating slot is read outside the skill tables: football's one rating read is inside the
  // skill blend, basketball's game, minutes and awards read skills
  const football = src('football.ts');
  assert.equal(
    (football.match(/\.ratings\[/g) || []).length,
    1,
    'football reads ratings only in skill()',
  );
  assert.ok(
    !/\bF\.[A-Z]{3}\b|\bR\.[A-Z]{3}\b/.test(football),
    'no raw rating slots in the football game',
  );
  assert.ok(!/\bFR\.[A-Z]{3}\b/.test(src('statistics.ts')), 'quick results read skills');
  const ts = require('typescript'),
    players = src('hoops/players.ts'),
    tree = ts.createSourceFile('players.ts', players, ts.ScriptTarget.Latest, true),
    development = tree.statements.find(
      (s) => ts.isFunctionDeclaration(s) && s.name?.text === 'develop',
    );
  assert.ok(development, 'the offseason ratings writer is present');
  const gameplay = [
    ['hoops/sim.ts', src('hoops/sim.ts')],
    ['hoops/season.ts', src('hoops/season.ts')],
    ['hoops/players.ts', players.slice(0, development.getStart()) + players.slice(development.end)],
  ];
  for (const [file, source] of gameplay)
    assert.ok(!/\.r\[(T\.)?R\.[A-Z]{2,3}\]/.test(source), file + ' reads skills, not rating slots');
});

test('basketball: each shot is the shooter against his defender, never his teammates', () => {
  const s = SE.createSport('mbb', 'player-ratings', 2026, 0),
    // the scoreboard pulls shooting only against how the game was expected to go, so teammates
    // who change the score never change his shot
    calib = SE.calibOf(s),
    copy = (t) => s.players.filter((p) => p.school === t).map((p) => structuredClone(p)),
    side = (players) => ({
      school: 'x',
      players,
      style: { pace: 68, three: 1, defense: 'man' },
      game: 70,
    }),
    ours = copy('Durham'),
    order = HP.rotation(ours).map((p) => p.id),
    shooter = ours.find((p) => p.id === order[0]),
    // set ratings without moving anyone's place in the rotation
    withRatings = (list, pick, slots, n) =>
      list.map((p) => (pick(p) ? { ...p, r: p.r.map((x, k) => (slots.includes(k) ? n : x)) } : p)),
    // his threes over enough games that his own tries tell a .03 gap from chance: with great
    // shooting teammates he takes about three a game, and 300 games of them leave the allowance
    // under two standard errors
    threes = (home, away, games = 1500) => {
      let made = 0,
        tried = 0;
      for (let i = 0; i < games; i++) {
        const g = SIM.playGame(calib, { ...home, order }, away, true, rng('matchup' + i));
        const line = g.home.find((l) => l.id === shooter.id).s;
        made += line[T.TPM];
        tried += line[T.TPA];
      }
      return made / tried;
    },
    // A controlled defender baseline keeps the contrast comparable across roster generations.
    them = withRatings(copy('Kansas'), () => true, [T.R.PER], 55);
  const base = threes(side(ours), side(them)),
    // great shooting teammates don't make him a better shooter
    mates = threes(
      side(withRatings(ours, (p) => p.id !== shooter.id, [T.R.THR, T.R.PAS], 99)),
      side(them),
    ),
    // great perimeter defenders do make his shots harder
    locked = threes(side(ours), side(withRatings(them, () => true, [T.R.PER], 99)), 300);
  assert.ok(Math.abs(mates - base) < 0.03, `teammates ${mates} vs ${base}`);
  assert.ok(base - locked > 0.03, `defended ${locked} vs ${base}`);
});

test('stamina moves minutes but never past a better player', () => {
  const s = SE.createSport('mbb', 'player-ratings', 2026, 0),
    list = HP.rotation(s.players.filter((p) => p.school === 'Durham'))
      .slice(0, 10)
      .map((p) => structuredClone(p)),
    minutes = (l) => HP.minutesFor(l).map((x) => x.min),
    total = (m) => m.reduce((a, b) => a + b, 0),
    set = (i, n) =>
      list.map((p, j) => (j === i ? { ...p, r: p.r.map((x, k) => (k === T.R.STA ? n : x)) } : p));
  const order = HP.minutesFor(list).map((x) => x.p.id),
    star = order[0],
    at = list.findIndex((p) => p.id === star);
  const tired = minutes(set(at, 30)),
    fresh = minutes(set(at, 99));
  assert.ok(fresh[0] > tired[0] + 2, `${fresh[0]} vs ${tired[0]}`);
  for (const m of [tired, fresh]) {
    assert.ok(Math.abs(total(m) - 200) < 1e-6);
    assert.ok(m.every((x) => x <= 38 + 1e-9));
    for (let i = 1; i < m.length; i++)
      assert.ok(m[i] <= m[i - 1] + 1e-6, 'never past the player ahead');
  }
  // the order, and so who starts, stays by overall
  assert.deepEqual(
    HP.minutesFor(set(list.length - 1, 99)).map((x) => x.p.id),
    order,
  );
});
/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
