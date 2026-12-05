const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { E, F, S } = require('../scripts/football-test-build.cjs')();
const dir = require('./dynasty-build.cjs')();
const C = require(path.resolve(dir, 'commentary.js'));
const world = newWorld({
  name: 'Booth',
  user: 'Coral Gables',
  seed: 'booth',
});
function game(seed, home = 'Coral Gables', away = 'Florida') {
  const w = structuredClone(world);
  w.seed = seed;
  const m = F.startMatch(w, {
    id: 'g-' + seed,
    home,
    away,
    week: 4,
    kind: 'nonconference',
    winner: null,
  });
  return F.simulateMatch(m, 'game', {});
}
test('credit columns match the statistics schema', () => {
  assert.deepEqual(C.CREDIT_KEYS, [...S.STAT_KEYS]);
});

test('every template parses into known slots', () => {
  for (const t of C.TEMPLATES)
    for (const slot of C.slotsOf(t)) assert.doesNotThrow(() => C.slotType(slot), t.id);
  const ids = C.TEMPLATES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('a full game is called play by play', () => {
  for (const seed of ['booth-1', 'booth-2', 'booth-3', 'booth-4']) {
    const m = game(seed),
      booth = new C.Booth({
        home: m.home,
        away: m.away,
        names: C.namesFromMatch(m),
        context: {
          ranks: { Florida: 6 },
          records: { 'Coral Gables': [3, 0], Florida: [2, 1] },
          rivalry: true,
        },
      });
    const intro = booth.intro();
    assert.ok(intro.lines.length >= 3);
    let called = 0,
      lines = 0;
    m.events.forEach((e, i) => {
      const call = booth.call(m.events, i, { live: true, final: i === m.events.length - 1 });
      if (call.lines.length) called++;
      for (const l of [...call.lines, ...(i ? [] : intro.lines)]) {
        lines++;
        assert.ok(l.text && !/[{}]|undefined|NaN/.test(l.text), l.text);
      }
      // Scoring plays and turnovers always get a call.
      if (/touchdown|Fumble recovered|Turnover on downs/i.test(e.text) || e.type === 'interception')
        assert.ok(call.lines.length, e.text);
    });
    assert.ok(called / m.events.length > 0.9, seed + ' called ' + called + '/' + m.events.length);
    const last = booth.call(m.events, m.events.length - 1, { final: true });
    assert.ok(last.lines.some((l) => /wins|Final|upset|ballgame|whistle|do it/i.test(l.text)));
    assert.ok(lines > 150);
  }
});

test('lines vary and do not repeat back to back', () => {
  const m = game('booth-variety'),
    booth = new C.Booth({ home: m.home, away: m.away, names: C.namesFromMatch(m) }),
    ids = [];
  m.events.forEach((e, i) => ids.push(...booth.call(m.events, i).lines.map((l) => l.id)));
  // No line comes back within six lines of itself.
  for (let i = 0; i < ids.length; i++)
    assert.ok(!ids.slice(Math.max(0, i - 6), i).includes(ids[i]), ids[i]);
  assert.ok(new Set(ids).size > 100, new Set(ids).size + ' of ' + ids.length);
});

test('situations: scores, lead changes and down and distance', () => {
  const m = game('booth-situations'),
    booth = new C.Booth({ home: m.home, away: m.away, names: C.namesFromMatch(m) }),
    text = m.events
      .flatMap((e, i) => booth.call(m.events, i, { live: true }).lines.map((l) => l.text))
      .join('\n');
  assert.match(text, /(leads|on top|It is) \w[\w ]*, \d+–\d+\./);
  assert.match(text, /(3rd|4th) & (\d+|Goal|long)/);
  const presnap = new C.Booth({ home: m.home, away: m.away, names: C.namesFromMatch(m) }),
    third = m.events.findIndex(
      (e) => e.down === 3 && ['run', 'completion', 'incomplete'].includes(e.type),
    );
  assert.ok(presnap.call(m.events, third, { phase: 'presnap' }).lines.length);
  assert.equal(presnap.call(m.events, third, { phase: 'snap' }).lines.length, 0);
});

test('box score replays use box lines for names, and Team Builder schools are named', () => {
  const m = game('booth-box'),
    box = F.matchBox(m),
    names = C.namesFromBox(box);
  assert.ok(Object.keys(names).length > 10);
  const booth = new C.Booth({ home: 'Custom U', away: m.away, names });
  const plays = box.plays.map((e) => ({
    ...e,
    offense: e.offense === m.home ? 'Custom U' : e.offense,
    defense: e.defense === m.home ? 'Custom U' : e.defense,
  }));
  plays.forEach((e, i) => {
    for (const l of booth.call(plays, i).lines) {
      assert.ok(l.text && !/[{}]|undefined|NaN/.test(l.text), l.text);
      if (/home team|the visitors/.test(l.text)) assert.fail(l.text);
    }
  });
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
