const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const catalog = (sport) => require(path.join(root, 'public', 'audio', sport, 'cues.json'));

// These selectors only use presentation inputs. Load them without booting a simulation.
function selector(name) {
  const file = path.join(root, 'components', 'dynasty', 'live', name + '.ts');
  const source = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', source)((id) => {
    if (id.endsWith('/live/hoops')) return { HOOP_X: 12.65 };
    if (id.endsWith('/live/hoops-plays')) return { DEFENSES: {} };
    if (id.endsWith('/playbook')) return { liveCall: () => undefined, playOf: () => undefined };
    if (id.endsWith('/statistics')) return { STAT_KEYS: ['fieldGoals', 'fieldGoalAttempts'] };
    assert.ok(id.endsWith('/sound'), id);
    return {};
  }, exports);
  return exports;
}

test('each live cue bank references existing recordings and covers a majority of its archive', () => {
  for (const [sport, total] of [
    ['basketball', 5259],
    ['football', 9902],
  ]) {
    const files = new Set(Object.values(catalog(sport)).flat());
    assert.ok(files.size > total / 2, sport);
    for (const file of files)
      assert.ok(existsSync(path.join(root, 'public', 'audio', sport, file)), file);
  }
});

test('football picks exact recorded distance, spot, score, and first-down clips only when true', () => {
  const { footballAfterPlay, footballBeforeSnap } = selector('football-commentary-context');
  const setup = { offense: 'Home', spot: 24 };
  const match = {
    home: 'Home',
    homeScore: 0,
    awayScore: 0,
    quarter: 1,
    clock: 540,
    down: 1,
    distance: 10,
    phase: 'scrimmage',
    events: [],
  };
  const before = footballBeforeSnap({ setup, kind: 'scrimmage' }, match);
  assert.equal(before.topic, 'nova.down_distance.exact.1.10');
  assert.ok(before.variants.includes('nova.field_position.exact.own.24'));
  assert.ok(catalog('football')[before.topic].length > 2);

  const rec = {
    kind: 'scrimmage',
    setup,
    endZ: 0,
    event: {
      type: 'completion',
      offense: 'Home',
      afterPossession: 'Home',
      down: 3,
      distance: 5,
      spot: 24,
      afterSpot: 31,
      afterDown: 1,
      gain: 7,
      quarter: 1,
      clock: 540,
      homeScore: 0,
      awayScore: 0,
    },
  };
  const result = footballAfterPlay(
    { topic: 'nova.catch_first_down', priority: 4 },
    rec,
    [],
    { home: 0, away: 0 },
    match,
    () => 2,
  );
  assert.ok(result.variants.includes('nova.gain.7'));
  assert.ok(result.variants.includes('nova.first_down.exact.7'));
  assert.ok(!result.variants.includes('nova.run_gain_recap.exact.7'));
  assert.ok(result.analysisVariants.includes('ziggy.chains'));

  rec.event.afterDown = 4;
  rec.event.distance = 9;
  const short = footballAfterPlay(
    { topic: 'nova.gain.7', priority: 2 },
    rec,
    [],
    { home: 0, away: 0 },
    match,
    () => 2,
  );
  assert.ok(!short.variants.includes('nova.first_down.exact.7'));
});

test('basketball uses tied-score takes only when the made shot ties the game', () => {
  const { HoopsCommentaryContext } = selector('hoops-commentary-context');
  const context = new HoopsCommentaryContext();
  const frame = { clock: 48, period: 2, score: { Home: 58, Away: 58 }, players: [], attack: {} };
  const basket = { t: 'make', by: 0, points: 3, assist: 1, tick: 8000 };
  const call = { topic: 'nova.shot.three.make.ordinary', priority: 4 };
  const tied = context.event(basket, frame, undefined, call);
  assert.ok(tied.variants.includes('nova.values.tied_score.58'));
  assert.ok(tied.variants.includes('nova.shot.three.make.late_tie'));
  assert.ok(catalog('basketball')['nova.values.tied_score.58'].length);
  const continued = context.event(
    basket,
    { ...frame, score: { Home: 64, Away: 58 } },
    undefined,
    call,
  );
  assert.ok(!continued.variants.some((key) => key.startsWith('nova.values.tied_score')));
  assert.ok(continued.variants.includes('nova.values.current_margin.6'));
});

test('football Ziggy has a separate archive rotation with facts and timing checked', () => {
  const { matchingTakes } = selector('broadcast-booth');
  const data = catalog('football');
  const archived = new Set(
    Object.entries(data)
      .filter(([key]) => key.startsWith('ziggy.context.'))
      .flatMap(([, clips]) => clips),
  );
  assert.ok(archived.size >= 600);
  const signature = {
    'ziggy.context.result.completion+down-3': ['third-down-completion.ogg'],
    'ziggy.context.result.completion': ['ordinary-completion.ogg'],
    'ziggy.context.replay.completion+down-3': ['replay.ogg'],
  };
  assert.deepEqual(
    matchingTakes(signature, {
      prefix: 'ziggy.context.result.',
      facts: new Set(['completion', 'down-1']),
    }),
    ['ordinary-completion.ogg'],
  );
  assert.deepEqual(
    matchingTakes(signature, {
      prefix: 'ziggy.context.result.',
      facts: new Set(['completion', 'down-3']),
    }),
    ['third-down-completion.ogg', 'ordinary-completion.ogg'],
  );
});

test('football Ziggy gets the actual down and credited kick total, and drops results wiped out by penalties', () => {
  const { ziggyResult, ziggySetup } = selector('football-ziggy-facts');
  const m = {
    home: 'Home',
    away: 'Away',
    quarter: 4,
    clock: 80,
    down: 4,
    distance: 4,
    homeScore: 14,
    awayScore: 17,
    spot: 72,
    possession: 'Home',
    clockRunning: true,
    events: [],
    stats: { kicker: ['kicker', 'Kicker', 'K', 'Home', [2, 3]] },
    timeouts: { Home: 1, Away: 2 },
    possessions: { Home: 4, Away: 4 },
  };
  const setup = {
    offense: 'Home',
    defense: 'Away',
    spot: 72,
    attack: 1,
    lineups: { Home: [{ athlete: { id: 'kicker', position: 'K' } }], Away: [] },
  };
  const rec = {
    setup,
    kind: 'field-goal',
    event: {
      n: 34,
      type: 'field-goal',
      offense: 'Home',
      defense: 'Away',
      down: 4,
      distance: 4,
      quarter: 4,
      clock: 78,
      spot: 72,
      gain: 0,
      afterPossession: 'Away',
      homeScore: 17,
      awayScore: 17,
    },
  };
  const earlier = ziggySetup(rec, m);
  for (const expected of ['down-4', 'field-goal', 'field-goal-range', 'can-tie-three'])
    assert.ok(earlier.facts.has(expected), expected);
  assert.ok(!earlier.facts.has('kick-made'));
  const events = [
    { t: 'kick', by: 0 },
    { t: 'kick-good', by: 0 },
  ];
  const settled = ziggyResult(rec, events, { home: 14, away: 17 }, m, {});
  for (const expected of ['kick-made', 'kicker-made-2', 'kicker-attempted-3', 'tie'])
    assert.ok(settled.has(expected), expected);
  assert.ok(!settled.has('kicker-made-1'));
  const revoked = ziggyResult({ ...rec, took: true }, events, { home: 14, away: 17 }, m, {});
  assert.ok(revoked.has('penalty'));
  assert.ok(!revoked.has('kick-made'));
});

test('basketball recognizes a deep three and checks the horn before using buzzer-beater calls', () => {
  const { HoopsCommentaryContext } = selector('hoops-commentary-context');
  const context = new HoopsCommentaryContext();
  const frame = {
    clock: 65,
    period: 1,
    score: { Home: 10, Away: 15 },
    players: [],
    attack: { Home: 1, Away: -1 },
  };
  const release = { t: 'shot', by: 0, tick: 480, points: 3 };
  const shot = { by: 0, tick: 480, points: 3, move: 'three', x: 5, z: 0, line: 2, gameClock: 65 };
  const deep = context.event(release, frame, shot);
  assert.equal(deep.topic, 'nova.shot.three.attempt.deep');
  assert.ok(catalog('basketball')[deep.topic].length > 0);
  shot.gameClock = 0.8;
  assert.equal(
    context.event(release, { ...frame, clock: 0.8 }, shot).topic,
    'nova.clock.buzzer.release',
  );
  const made = { t: 'make', by: 0, tick: 515, points: 3, assist: -1 };
  const call = { topic: 'nova.shot.three.make.ordinary', priority: 4 };
  assert.ok(
    context
      .event(made, { ...frame, clock: 0 }, shot, call)
      .variants.includes('nova.clock.buzzer.made'),
  );
  assert.ok(
    !context
      .event(made, { ...frame, clock: 0.4 }, shot, call)
      .variants.includes('nova.clock.buzzer.made'),
  );
});

test('football Ziggy only calls a flag putting the offense in scoring range after enforcement', () => {
  const { ziggyResult, ziggyPlay } = selector('football-ziggy-facts');
  const { matchingTakes } = selector('broadcast-booth');
  const m = { home: 'Home', events: [], clockRunning: false };
  const score = { home: 0, away: 0 };
  const rec = {
    kind: 'scrimmage',
    setup: { attack: 1 },
    event: {
      n: 1,
      type: 'penalty',
      offense: 'Home',
      defense: 'Away',
      afterPossession: 'Home',
      spot: 62,
      afterSpot: 67,
      down: 2,
      distance: 11,
      afterDown: 2,
      afterDistance: 6,
      homeScore: 0,
      awayScore: 0,
      quarter: 1,
      clock: 780,
      gain: 5,
    },
  };
  const enforced = ziggyResult(rec, [], score, m, {});
  assert.ok(enforced.has('penalty-scoring-range'));
  assert.ok(matchingTakes(catalog('football'), ziggyPlay('result', enforced)).length);
  const behindRange = ziggyResult(
    { ...rec, event: { ...rec.event, afterSpot: 64 } },
    [],
    score,
    m,
    {},
  );
  assert.ok(!behindRange.has('penalty-scoring-range'));
  const otherSide = ziggyResult(
    { ...rec, event: { ...rec.event, afterPossession: 'Away' } },
    [],
    score,
    m,
    {},
  );
  assert.ok(!otherSide.has('penalty-scoring-range'));
  const declined = { ...rec, event: { ...rec.event, type: 'incomplete', afterSpot: 62 } };
  const clean = ziggyResult(declined, [], score, { ...m, possessions: {} }, {});
  assert.ok(!clean.has('penalty'));
});

test('football Ziggy separates early and late throws and verifies wind against the offense', () => {
  const { ziggyResult, ziggySetup } = selector('football-ziggy-facts');
  const score = { home: 7, away: 7 };
  const m = {
    home: 'Home',
    possession: 'Home',
    events: [],
    possessions: {},
    timeouts: { Home: 1 },
    score,
    homeScore: 7,
    awayScore: 7,
    quarter: 4,
    clock: 75,
    spot: 65,
    down: 1,
    distance: 10,
    weather: { wind: 18, dir: 0, sky: 'rain', temp: 50, indoor: false },
  };
  const rec = {
    kind: 'scrimmage',
    setup: { offense: 'Home', attack: -1 },
    event: {
      n: 1,
      type: 'incomplete',
      offense: 'Home',
      defense: 'Away',
      afterPossession: 'Home',
      spot: 65,
      afterSpot: 65,
      down: 1,
      distance: 10,
      afterDown: 2,
      afterDistance: 10,
      homeScore: 7,
      awayScore: 7,
      quarter: 4,
      clock: 74,
      gain: 0,
    },
  };
  const setup = ziggySetup(rec, m);
  for (const fact of ['rain', 'wet-grip', 'wind-head']) assert.ok(setup.facts.has(fact), fact);
  assert.ok(!setup.facts.has('wind-tail'));
  assert.ok(!ziggySetup(rec, { ...m, weather: { ...m.weather, indoor: true } }).facts.has('rain'));
  const observed = {
    throw: { depth: 28, across: 0, pressure: true, scramble: false, seconds: 1.2 },
  };
  const separate = ziggyResult(rec, [], score, m, observed);
  for (const fact of ['deep-pass', 'pass-pressure', 'quick-release', 'throw-missed'])
    assert.ok(separate.has(fact), fact);
  const tipped = ziggyResult(rec, [{ t: 'deflect', by: 12 }], score, m, observed);
  assert.ok(tipped.has('deflection'));
  assert.ok(!tipped.has('throw-missed'));
});
