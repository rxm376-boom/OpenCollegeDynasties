const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(
  path.join(__dirname, '../components/dynasty/live/hoops-feedback.ts'),
  'utf8',
);
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const feedbackModule = {};
new Function('exports', js)(feedbackModule);
const { HoopsFeedback } = feedbackModule;

const players = Array.from({ length: 10 }, (_, slot) => ({
  id: `p${slot}`,
  slot,
  number: slot === 5 ? 24 : slot,
  x: slot,
  y: 0,
  z: 2,
}));
const frame = { players, attack: { Home: 1, Away: -1 } };
const cue = (fields, tick = 100) => ({ id: 1, tick, ...fields });
const feedback = () =>
  new HoopsFeedback(
    (id) => (id === 'p5' ? 'Reed' : undefined),
    ['Home', 'Away'],
    (school) => (school === 'Away' ? 'WEST' : 'KENT'),
  );

test('basketball feedback reads confirmed events and awards', () => {
  const hud = feedback();
  for (const points of [2, 3]) {
    assert.equal(hud.record([cue({ t: 'make', by: 0, points })], frame, 100), true);
    const score = hud.read(100).score;
    assert.equal(score.points, points);
    assert.equal(score.school, 'Home');
    assert.equal(score.attack, 1);
  }
  hud.record([cue({ t: 'free-throw', by: 5, made: false })], frame, 110);
  assert.equal(hud.read(110).score.school, 'Home');
  hud.record([cue({ t: 'free-throw', by: 5, made: true })], frame, 120);
  assert.equal(hud.read(120).score.points, 1);
  assert.equal(hud.read(120).score.attack, -1);
  assert.equal(hud.read(1000).score.points, 1);
  assert.equal(hud.read(1170).score, undefined);

  hud.record([cue({ t: 'foul', by: 5, on: 0, kind: 'shooting' })], frame, 1000);
  assert.equal(hud.read(1000).foul.label, 'Shooting Foul');
  assert.equal(hud.read(1000).foul.player, '#24 Reed');
  assert.equal(hud.read(1000).foul.award, undefined);
  hud.settle({ restart: 'free-throw', ball: 'Home', freeThrows: { count: 3 } }, 1200);
  assert.equal(hud.read(1200).foul.award, '3 Free Throws');
  assert.equal(hud.settle({ ball: 'Away' }, 1210), false);
  assert.equal(hud.read(3300).foul, undefined);
});

test('a made shot through a foul uses one and-one call and a separate points pop', () => {
  const hud = feedback();
  hud.record([cue({ t: 'foul', by: 5, on: 0, kind: 'shooting' })], frame, 100);
  const before = hud.read(100).foul.key;
  hud.record(
    [cue({ t: 'make', by: 0, points: 2 }, 115), cue({ t: 'and-one', by: 0 }, 115)],
    frame,
    340,
  );
  hud.settle({ restart: 'free-throw', ball: 'Home', freeThrows: { count: 1 } }, 500);
  assert.equal(hud.read(500).score.points, 2);
  assert.equal(hud.read(500).foul.label, 'And One');
  assert.equal(hud.read(500).foul.kind, 'and-one');
  assert.equal(hud.read(500).foul.award, '1 Free Throw');
  assert.notEqual(hud.read(500).foul.key, before);
});

test('charge, loose-ball foul, and one-and-one use their actual rulings', () => {
  const hud = feedback();
  hud.record(
    [
      cue({ t: 'foul', by: 0, on: 5, kind: 'offensive' }),
      cue({ t: 'turnover', by: 0, kind: 'charge' }),
    ],
    frame,
    100,
  );
  hud.settle({ restart: 'inbound-side', ball: 'Away' }, 120);
  assert.equal(hud.read(120).foul.label, 'Charge');
  assert.equal(hud.read(120).foul.award, 'WEST Ball');

  hud.record([cue({ t: 'foul', by: 0, on: 5, kind: 'loose-ball' })], frame, 150);
  hud.settle(
    { restart: 'free-throw', ball: 'Away', freeThrows: { count: 1, oneAndOne: true } },
    160,
  );
  assert.equal(hud.read(160).foul.label, 'Loose Ball Foul');
  assert.equal(hud.read(160).foul.award, 'One and One');
});

test('blocks and steals use the credited defender and clear on rewind, and a waved-off basket clears', () => {
  const hud = feedback();
  hud.record([cue({ t: 'block', by: 5, on: 0 })], frame, 200);
  assert.equal(hud.read(200).defense.label, 'Block');
  assert.equal(hud.read(200).defense.school, 'Away');
  assert.deepEqual(hud.read(200).defense.at, [5, 2.3, 2]);
  hud.record([cue({ t: 'steal', by: 0, on: 5 }, 102)], frame, 250);
  assert.equal(hud.read(250).defense.label, 'Steal');
  hud.rewind(102);
  assert.equal(hud.read(250).defense, undefined);

  hud.record([cue({ t: 'make', by: 0, points: 3 })], frame, 300);
  hud.record([cue({ t: 'no-basket', by: 0 })], frame, 310);
  assert.equal(hud.read(310).score, undefined);
});
