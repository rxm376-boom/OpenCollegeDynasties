const { test } = require('node:test');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');

test('the live football packs cover every worker move and match their catalog sources', () => {
  for (const script of [
    'pack-football-live-clips.mjs',
    'measure-football-foot-plants.mjs',
    'measure-football-tackle-travel.mjs',
  ])
    execFileSync(process.execPath, [`scripts/${script}`, '--check'], { cwd: root });
});

test('alternate ball motions keep their release, secure and strike cues on the live ticks', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballPlayers } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  for (const [move, markers] of [
    ['snap', ['release']],
    ['throw', ['release']],
    ['throw-run', ['release']],
    ['throw-away', ['release']],
    ['throw-touch', ['release']],
    ['throw-lob', ['release']],
    ['throw-off-platform', ['release']],
    ['catch-high', ['secure']],
    ['catch-low', ['secure']],
    ['catch-run', ['secure']],
    ['catch-leap', ['secure']],
    ['jump-ball', ['secure']],
    ['down-punt', ['secure']],
    ['punt', ['release', 'contact']],
  ]) {
    const names = footballPlayers.binding.moves[move].clips;
    assert.ok(names.length > 1, move);
    const cues = footballPlayers.moves[move].markers;
    for (const name of names) {
      const phases = footballPlayers.phases.get(name);
      for (const marker of markers) {
        const i = phases.findIndex((phase) => phase.end === cues[marker]);
        assert.ok(i >= 0, name + ' ' + marker);
        assert.equal(phases[i].to, phases[i + 1].from, name + ' cue continuity');
      }
    }
  }
});

test('high catches stay grounded and dives and tackles finish on the turf', async () => {
  const { readGlb, makeRig, landmarks, tracksFor, evaluator } = await import(
    '../scripts/asset-motion-inventory.mjs'
  );
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballPlayers, footballTackleLeads, footballRig, footballClipName } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const rig = makeRig(readGlb(path.join(root, 'public', footballRig.model)).doc);
  const { points, travel } = landmarks('football', 'player', rig);
  const bank = readGlb(path.join(root, 'public', footballRig.clips));
  const pose = (phase, seconds) => {
    const source = footballClipName(phase.source, false);
    const clip = bank.doc.animations.find((a) => a.name === source);
    rig.reset();
    return evaluator(rig, points, travel, tracksFor(bank, clip))(seconds);
  };
  const [idle] = footballPlayers.phases.get('idle');
  const neutral = pose(idle, idle.from);
  const floor = Math.min(neutral.leftFoot.y, neutral.rightFoot.y);
  for (const name of footballPlayers.binding.moves['catch-high'].clips) {
    const [phase] = footballPlayers.phases.get(name);
    const secure = pose(phase, phase.to);
    assert.ok(Math.max(secure.leftFoot.y, secure.rightFoot.y) < floor + 0.14, name);
  }
  const dive = footballPlayers.phases.get('catch-dive').at(-1);
  const resting = pose(dive, dive.to);
  assert.ok(resting.pelvis.y < floor + 0.5);
  assert.ok(Math.max(resting.leftFoot.y, resting.rightFoot.y) < floor + 0.3);
  for (const move of Object.keys(footballTackleLeads)) {
    for (const name of footballPlayers.binding.moves[move].clips) {
      const phase = footballPlayers.phases.get(name).at(-1);
      const end = pose(phase, phase.to);
      if (move === 'shoved-out') {
        assert.ok(end.pelvis.y > floor + 0.8, `${name} stays upright`);
      } else {
        const supports = [end.leftFoot, end.rightFoot, end.leftKnee, end.rightKnee, end.pelvis];
        assert.ok(end.pelvis.y < floor + 0.56 && end.head.y < floor + 0.75, name);
        assert.ok(Math.min(...supports.map(({ y }) => y)) < floor + 0.15, `${name} has support`);
      }
    }
  }
});

test('each tackle reaction uses the recorded tackler’s take when the carrier joins', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballPlayers, footballTackleLeads, footballTackleReaction } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const { variant } = localTypescript(path.join(root, 'lib/dynasty/live/pose-history.ts'));
  for (const [reaction, move] of Object.entries(footballTackleLeads)) {
    const leads = footballPlayers.binding.moves[move].clips;
    const reactions = footballPlayers.binding.moves[reaction].clips;
    assert.equal(reactions.length, leads.length);
    assert.ok(leads.length);
    const seen = new Set();
    for (let instance = 0; instance < 40; instance++) {
      const lead = { id: 'defender', move, instance, partner: 3 };
      const take = variant(lead.id, lead.instance, leads.length);
      const react = footballTackleReaction(reaction, 3, lead);
      seen.add(react);
      assert.equal(react, reactions[take]);
      assert.equal(footballTackleReaction(reaction, 4, lead), reactions[0]);
      assert.equal(footballTackleReaction(reaction, 3, { ...lead, move: 'idle' }), reactions[0]);
      const contact = footballPlayers.moves[move].markers.contact;
      assert.equal(footballPlayers.phases.get(leads[take])[0].end, contact);
      assert.equal(footballPlayers.phases.get(react)[0].end, contact);
    }
    assert.equal(seen.size, reactions.length);
  }
});

test('grounded rest keeps the same tackle take when the carrier and defender have different variants', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballGroundPose, footballTackleReaction } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const { variant } = localTypescript(path.join(root, 'lib/dynasty/live/pose-history.ts'));
  const carrier = {
    id: 'carrier',
    slot: 2,
    partner: 7,
    since: 20,
    move: 'tackled-front',
    dir: 0,
    cursor: 42,
    instance: 87,
  };
  const defender = { id: 'defender', partner: 2, move: 'tackle-wrap', instance: 0 };
  const own = variant(carrier.id, carrier.instance, 3);
  while (variant(defender.id, defender.instance, 3) === own) defender.instance++;
  const rest = { ...carrier, move: 'on-ground', since: 56 };
  const history = (tick, slot) =>
    tick === 55 && slot === 2 ? carrier : tick === 20 && slot === 7 ? defender : undefined;
  assert.deepEqual(footballGroundPose(rest, 2, history), {
    clip: footballTackleReaction('tackled-front', 2, defender),
    cursor: 42,
    mirror: false,
  });
});

test('a diving pair uses its takeoff direction for both lead and reaction', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballDiveTake, footballTackleReaction } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const { footballDiveWindup } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-tackle-motion.ts'),
  );
  const lead = { id: 'defender', move: 'tackle-dive', partner: 2, instance: 1, since: 24 };
  const takeoff = [null, { ...lead, x: 0, z: 0 }, { x: 2.4, z: 0, facing: 0.37 }];
  const history = (tick, slot) => (tick === 24 ? takeoff[slot] : undefined);
  const sameWay = footballDiveTake(lead, 1, history);
  assert.equal(sameWay, 0);
  assert.equal(footballTackleReaction('tackled-legs', 2, lead, sameWay), 'tackled-legs');
  takeoff[2].facing = -2.19;
  const opposite = footballDiveTake(lead, 1, history);
  assert.equal(opposite, 1);
  assert.equal(footballTackleReaction('tackled-legs', 2, lead, opposite), 'tackled-legs-2');
  assert.equal(footballDiveWindup(2), 0);
  assert.ok(footballDiveWindup(8) > 0.8, 'the lunge is visible before the hit is made');
  assert.equal(footballDiveWindup(10), 1);
});

test('football holds the recorded landing and rises from the same side in replay', async () => {
  const { Vector3 } = await import('three');
  const { readGlb, makeRig, landmarks, tracksFor, evaluator } = await import(
    '../scripts/asset-motion-inventory.mjs'
  );
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const {
    footballGroundPose,
    footballPlayers,
    footballClipName,
    footballRig,
    footballTackleReaction,
  } = localTypescript(path.join(root, 'components/dynasty/live/players/football-binding.ts'));
  const { FootballReel } = localTypescript(path.join(root, 'lib/dynasty/live/football-reel.ts'));
  const rig = makeRig(readGlb(path.join(root, 'public', footballRig.model)).doc);
  const { points, travel } = landmarks('football', 'player', rig);
  const bank = readGlb(path.join(root, 'public', footballRig.clips));
  function sample(name, mirror = false, end = false) {
    const phase = footballPlayers.phases.get(name).at(end ? -1 : 0);
    const source = footballClipName(phase.source, mirror);
    const clip = bank.doc.animations.find((a) => a.name === source);
    assert.ok(clip, source);
    const tracks = tracksFor(bank, clip);
    const duration = Math.max(...tracks.map(({ track }) => track.times.at(-1)));
    rig.reset();
    return evaluator(rig, points, travel, tracks)(end ? (phase.to ?? duration) : phase.from);
  }
  const landmarksOf = [
    'head',
    'pelvis',
    'leftShoulder',
    'rightShoulder',
    'leftHand',
    'rightHand',
    'leftKnee',
    'rightKnee',
    'leftFoot',
    'rightFoot',
  ];
  const gap = (a, b) =>
    Math.sqrt(
      landmarksOf.reduce((sum, k) => sum + a[k].distanceToSquared(b[k]), 0) / landmarksOf.length,
    );
  const oldRise = sample('get-up');
  const stance = sample('idle');
  const floor = Math.min(stance.leftFoot.y, stance.rightFoot.y);
  const cases = [
    { move: 'tackled-side', lead: 'tackle-side', dir: 1 },
    { move: 'tackled-side', lead: 'tackle-side', dir: -1 },
    { move: 'tackled-legs', lead: 'tackle-dive', second: true, dir: 1 },
    { move: 'sacked', lead: 'tackle-sack', dir: 1 },
    { move: 'pancaked', hold: true, dir: 0 },
    { move: 'cut-down', hold: true, dir: 0 },
  ];
  const starts = new Set();
  for (const { move, dir, lead, second, hold } of cases) {
    const reel = new FootballReel();
    const since = 100;
    const ticks = footballPlayers.moves[move].ticks;
    const player = {
      slot: 0,
      id: 'carrier',
      number: 24,
      x: 10,
      y: 0,
      z: 0,
      facing: 0,
      vx: 0,
      vz: 0,
      move,
      since,
      cursor: 0,
      instance: 1,
      dir,
      partner: 1,
      down: true,
      blend: null,
    };
    const defender = { ...player, slot: 1, id: 'defender', move: lead ?? 'idle', partner: 0 };
    if (second) {
      const instances = Array.from({ length: 40 }, (_, i) => i);
      const instance = instances.find(
        (i) => footballTackleReaction(move, 0, { ...defender, instance: i }) === `${move}-2`,
      );
      assert.notEqual(instance, undefined, move);
      defender.instance = instance;
    }
    const tape = new Map();
    for (let t = 0; t <= ticks + 1; t++) {
      const current = { ...player, cursor: t };
      if (hold && t === ticks)
        Object.assign(current, { move: 'on-ground', since: since + t, cursor: 0 });
      if (t === ticks + 1)
        Object.assign(current, { move: 'get-up', since: since + t, cursor: 0, down: false });
      const players = [current, defender];
      tape.set(since + t, players);
      reel.push({
        tick: since + t,
        phase: 'live',
        kind: 'scrimmage',
        players,
        officials: [],
        ahead: [],
        ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, holder: -1, controller: -1, segment: 0 },
      });
    }
    const latest = tape.get(since + ticks + 1)[0];
    const grounded = lead ? footballTackleReaction(move, 0, defender) : move;
    const landed = sample(grounded, dir < 0, true);
    const rise = footballGroundPose(latest, 0, (tick, slot) => tape.get(tick)?.[slot]);
    assert.deepEqual(footballGroundPose(latest, 0, reel.footFrame), rise, move);
    starts.add(rise.clip);
    const first = sample(rise.clip, rise.mirror);
    if (rise.yaw) {
      const up = new Vector3(0, 1, 0);
      for (const joint of Object.values(first)) joint.applyAxisAngle(up, rise.yaw);
    }
    assert.ok(
      gap(landed, first) < gap(landed, oldRise) * 0.9,
      `${move} recovers from the actual fall`,
    );
    assert.ok(
      sample(rise.clip, rise.mirror, true).pelvis.y > first.pelvis.y + 0.5,
      `${move} stands`,
    );
    if (hold) {
      assert.ok(
        Math.max(landed.leftFoot.y, landed.rightFoot.y) < floor + 0.42,
        `${move} finishes its fall before resting`,
      );
      const rest = tape.get(since + ticks)[0];
      assert.deepEqual(footballGroundPose(rest, 0, reel.footFrame), {
        clip: move,
        mirror: false,
        cursor: ticks,
      });
    }
  }
  assert.ok(starts.size >= 3);
});

test('the authored fall keeps the defender close through the loaded half of a dive tackle', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballTackleSpacing } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-tackle-motion.ts'),
  );
  const lead = {
    move: 'tackle-dive',
    id: 'Away-DB',
    instance: 11,
    facing: 0,
    dir: 0,
    x: -1,
    z: 0,
  };
  const carrier = { ...lead, move: 'tackled-legs', id: 'Home-WR', x: 0 };
  const contact = { ...lead, x: -2 };
  const load = footballTackleSpacing(lead, carrier, contact, carrier, 18, 1, 1);
  assert.ok(
    Math.hypot(lead.x + load[0], lead.z + load[1]) <= 1 + 1e-9,
    'the follow-through cannot pull the defender out of the grip',
  );
  const landing = footballTackleSpacing(lead, carrier, contact, carrier, 40, 1, 1);
  assert.ok(landing[0] < -0.05, 'the authored fall can separate the two at the end');
});

test('the side-tackle lunge closes the entry gap and settles when the pads are in reach', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballContactLunge } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-tackle-motion.ts'),
  );
  assert.equal(footballContactLunge(0.57, 'side', true), 0);
  assert.ok(footballContactLunge(0.83, 'side', false) > 0.2);
  assert.equal(footballContactLunge(1.5, 'side', true), 0.24);
});

test('the full reach and grip survive a long grapple and release through the authored fall', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballContactLunge, footballPairedContact, footballTackleLanding } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-tackle-motion.ts'),
  );
  const { variant } = localTypescript(path.join(root, 'lib/dynasty/live/pose-history.ts'));
  const take = (index) => {
    const role = { move: 'tackle-dive', id: 'defender', instance: 0 };
    while (variant(role.id, role.instance, 2) !== index) role.instance++;
    return role;
  };
  const later = take(0);
  const earlier = take(1);
  assert.ok(footballContactLunge(1.36, 'dive', true) > 0.8);
  assert.equal(footballContactLunge(1.36, 'dive', false), 0.25);
  assert.equal(footballPairedContact(earlier, 10, true), 1);
  assert.equal(footballPairedContact(earlier, 17, true), 1);
  assert.equal(footballPairedContact(earlier, 17, false), 1);
  assert.ok(footballPairedContact(earlier, 24, false) < 0.5);
  assert.equal(footballPairedContact(later, 24, false), 1);
  assert.equal(footballPairedContact(later, 40, false), 0);
  assert.equal(footballTackleLanding('tackled-legs', 10), 0);
  assert.equal(footballTackleLanding('tackled-legs', 40), 1);
});

test('the run and sprint takes use the same player selection and matching measured foot phases', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballStrideTake } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const plants = require('../components/dynasty/live/players/football-foot-plants.json');
  const seen = new Set();
  for (const id of ['player-a', 'player-b', 'player-c', 'player-d']) {
    const run = footballStrideTake('run', id);
    const sprint = footballStrideTake('sprint', id);
    seen.add(run);
    assert.equal(run === 'run', sprint === 'sprint');
    assert.deepEqual(
      plants[run].map(({ foot, start, end }) => [foot, start, end]),
      plants[sprint].map(({ foot, start, end }) => [foot, start, end]),
    );
  }
  assert.equal(seen.size, 2);
});

test('set shotgun quarterbacks, split receivers and defensive backs hold planted ready poses', async () => {
  const { readGlb, makeRig, landmarks, tracksFor, evaluator } = await import(
    '../scripts/asset-motion-inventory.mjs'
  );
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballPlayers, footballClipName, footballRig } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const rig = makeRig(readGlb(path.join(root, 'public', footballRig.model)).doc);
  const { points, travel } = landmarks('football', 'player', rig);
  const bank = readGlb(path.join(root, 'public', footballRig.clips));
  for (const move of ['stance-qb-gun', 'stance-receiver', 'stance-db', 'stance-press']) {
    for (const name of footballPlayers.binding.moves[move].clips) {
      const [phase] = footballPlayers.phases.get(name);
      const source = footballClipName(phase.source, false);
      const clip = bank.doc.animations.find((clip) => clip.name === source);
      assert.ok(clip, name);
      rig.reset();
      const pose = evaluator(rig, points, travel, tracksFor(bank, clip))(phase.from);
      const shoulder = (pose.leftShoulder.y + pose.rightShoulder.y) / 2;
      const wrists = [pose.leftHand.y, pose.rightHand.y];
      assert.ok(Math.max(...wrists) < shoulder - 0.1, `${name} has both hands below the pads`);
      assert.ok(Math.abs(pose.leftFoot.y - pose.rightFoot.y) < 0.1, `${name} is planted`);
      if (move === 'stance-receiver') {
        const floor = Math.min(pose.leftFoot.y, pose.rightFoot.y);
        assert.ok(Math.min(...wrists) > floor + 0.46, `${name} has two points of contact`);
      }
    }
  }
});

test('football closes the mismatched authored loop boundaries without changing engine phases', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballLoopSeam, footballPlayers, footballOfficials } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const { moves } = footballPlayers;
  const seams = [
    'run',
    'sprint',
    'backpedal',
    'shuffle',
    'dropback',
    'protect-ball',
    'block-drive',
    'block-pass-set',
  ];
  for (const [move, def] of [
    ...seams.map((move) => [move, moves[move]]),
    ['official-run', footballOfficials.moves['official-run']],
  ]) {
    const { ticks } = def;
    assert.equal(def.kind, 'loop', move);
    assert.deepEqual(footballLoopSeam(move, 0, ticks), footballLoopSeam(move, ticks, ticks), move);
    const edge = footballLoopSeam(move, 0, ticks);
    assert.deepEqual(edge, { from: ticks, to: 0, weight: 0.5, current: 0.5 }, move);
    assert.ok(footballLoopSeam(move, ticks - 0.5, ticks).weight < 0.5, move);
    assert.ok(footballLoopSeam(move, 0.5, ticks).weight > 0.5, move);
    assert.equal(footballLoopSeam(move, ticks / 2, ticks), undefined, move);
  }
  assert.equal(footballLoopSeam('stance-two', 0, moves['stance-two'].ticks), undefined);
  assert.equal(footballLoopSeam('catch-kick', 0, moves['catch-kick'].ticks), undefined);
});

test('football kick returns catch at chest height, with grounded feet at the secure marker', async () => {
  const { readGlb, makeRig, landmarks, tracksFor, evaluator } = await import(
    '../scripts/asset-motion-inventory.mjs'
  );
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballPlayers, footballClipName, footballRig } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const rig = makeRig(readGlb(path.join(root, 'public', footballRig.model)).doc);
  const { points, travel } = landmarks('football', 'player', rig);
  const bank = readGlb(path.join(root, 'public', footballRig.clips));
  function pose(phase, seconds) {
    const source = footballClipName(phase.source, false);
    const clip = bank.doc.animations.find((clip) => clip.name === source);
    assert.ok(clip, source);
    rig.reset();
    return evaluator(rig, points, travel, tracksFor(bank, clip))(seconds);
  }
  const [idle] = footballPlayers.phases.get('idle');
  const neutral = pose(idle, idle.from);
  const floor = Math.min(neutral.leftFoot.y, neutral.rightFoot.y);
  const [catchKick] = footballPlayers.phases.get('catch-kick');
  assert.equal(catchKick.end, footballPlayers.moves['catch-kick'].markers.secure);
  const secure = pose(catchKick, catchKick.to);
  assert.ok(Math.max(secure.leftFoot.y, secure.rightFoot.y) < floor + 0.1);
  for (const { y } of [secure.leftBallGrip, secure.rightBallGrip]) {
    assert.ok(y - floor > 0.98 && y - floor < 1.35, 'the ball meets a grounded cradle');
  }
});

test('football extends the authored hands of pass interceptors and special teams catchers', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballCatchHands } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  assert.equal(footballCatchHands('catch-leap', 0, 'pass'), 'both');
  assert.equal(footballCatchHands('jump-ball', 0, 'pass'), 'both');
  assert.equal(footballCatchHands('catch-one-hand', -1, 'pass'), 'left');
  assert.equal(footballCatchHands('catch-one-hand', 1, 'pass'), 'right');
  assert.equal(footballCatchHands('catch-snap', 0, 'snap'), 'both');
  assert.equal(footballCatchHands('catch-kick', 0, 'kick'), 'both');
  assert.equal(footballCatchHands('catch-pitch', 0, 'pitch'), 'both');
  assert.equal(footballCatchHands('catch-snap', 0, 'pass'), undefined);
  assert.equal(footballCatchHands('swat-high', 0, 'pass'), undefined);
});
