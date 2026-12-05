const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const {
  AnimationClip,
  BoxGeometry,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} = require('three');
const ts = require('typescript');
const build = require('./dynasty-build.cjs');
const output = build();
const { plantFrame, PoseHistory, FOOT_PLANT_LOOKBACK } = require(
  path.resolve(output, 'live/pose-history.js'),
);
const { HoopsShow } = require(path.resolve(output, 'live/hoops-show.js'));
const { HoopsCamera, defaultSettings } = require(path.resolve(output, 'live/hoops-camera.js'));

test('the court waits for the players and officials before drawing its first frame', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { CourtView } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/court-view.ts'),
  );
  let frames = 0;
  const players = { prepared: false, ready: Promise.resolve(true) };
  const loadCrew = Promise.withResolvers();
  const officials = { prepared: false, ready: loadCrew.promise };
  const court = Object.assign(Object.create(CourtView.prototype), {
    t: 0,
    players,
    officials,
    renderShot: () => frames++,
  });
  const frame = { tick: 1 };
  const pose = { pos: [0, 5, 15], look: [0, 1, 0], fov: 40 };
  court.draw(frame, frame, 1, pose, {}, 1 / 60);
  assert.equal(frames, 0);
  assert.equal(court.lastShot, undefined);
  players.prepared = true;
  court.draw(frame, frame, 1, pose, {}, 1 / 60);
  assert.equal(frames, 0, 'a pending official rig still holds the picture');
  let ready = false;
  const settled = court.ready.then((state) => (ready = state));
  await Promise.resolve();
  assert.equal(ready, false);
  officials.prepared = true;
  loadCrew.resolve(false);
  await settled;
  assert.equal(ready, true, 'the game may continue if the officials are unavailable');
  court.draw(frame, frame, 1, pose, {}, 1 / 60);
  assert.equal(frames, 1);
});

test('the basketball crew loads its model and animation together and appears as a complete rig', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const root = path.resolve(__dirname, '../components/dynasty/live/players');
  const { BasketballOfficials } = localTypescript(path.join(root, 'basketball-officials.ts'));
  const { officialRig, officialPhases, officialWalk, officialPickup } = localTypescript(
    path.join(root, 'basketball-official-binding.ts'),
  );
  const model = Promise.withResolvers();
  const bank = Promise.withResolvers();
  const requested = [];
  const crew = new BasketballOfficials({
    loadAsync(url) {
      requested.push(url);
      return (url === officialRig.model ? model : bank).promise;
    },
  });
  assert.deepEqual(requested, [officialRig.bank, officialRig.model]);
  const source = new Object3D();
  source.add(new Mesh(new BoxGeometry(1, 1.85, 1)));
  for (const side of ['L', 'R']) {
    for (const part of ['Arm', 'Forearm', 'Hand', 'HandBallSnap']) {
      const bone = new Object3D();
      bone.name = officialRig.prefix + 'Hips_' + side + part;
      source.add(bone);
    }
    for (const shape of ['hifiveShape', 'fistShape', 'threeSignalShape', 'thumbSignalShape']) {
      const hand = new Object3D();
      hand.name = officialRig.prefix + side.toLowerCase() + shape;
      source.add(hand);
    }
  }
  model.resolve({ scene: source });
  await Promise.resolve();
  assert.equal(crew.prepared, false);
  assert.equal(crew.group.children.length, 0);
  const names = new Set(
    Object.values(officialPhases)
      .flat()
      .map(({ clip }) => clip),
  );
  names.add(officialWalk.clip);
  names.add(officialPickup.clip);
  bank.resolve({ animations: [...names].map((name) => new AnimationClip(name, 1, [])) });
  assert.equal(await crew.ready, true);
  assert.equal(crew.prepared, true);
  assert.deepEqual(
    crew.group.children.map((actor) => actor.name),
    Array(3).fill('basketball-official'),
  );
  crew.dispose();
});

test('a stalled official pack releases the court and discards a late model', async (t) => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const root = path.resolve(__dirname, '../components/dynasty/live/players');
  const { BasketballOfficials } = localTypescript(path.join(root, 'basketball-officials.ts'));
  const { officialRig } = localTypescript(path.join(root, 'basketball-official-binding.ts'));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const model = Promise.withResolvers();
  const bank = Promise.withResolvers();
  const crew = new BasketballOfficials({
    loadAsync: (url) => (url === officialRig.model ? model.promise : bank.promise),
  });
  t.mock.timers.runAll();
  assert.equal(await crew.ready, false);
  assert.equal(crew.prepared, true);
  const geometry = new BoxGeometry();
  let discarded = false;
  geometry.addEventListener('dispose', () => (discarded = true));
  const source = new Object3D();
  source.add(new Mesh(geometry));
  model.resolve({ scene: source });
  bank.resolve({ animations: [] });
  await Promise.resolve();
  assert.equal(discarded, true);
  assert.equal(crew.group.children.length, 0);
  crew.dispose();
});

test('a basketball player stays opaque when the camera turns across the ball sightline', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { CourtView } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/court-view.ts'),
  );
  const transparency = [];
  const court = Object.assign(Object.create(CourtView.prototype), {
    t: 0,
    diagnostics: { pose: false, sharedPlayerDraws: true },
    controlRing: new Object3D(),
    players: {
      prepared: true,
      opacity: (values) => transparency.push(...values.filter((value) => value < 1)),
      shareDraws() {},
    },
    officials: { prepared: true },
    camera: new PerspectiveCamera(),
    bokeh: {},
    after: {},
    composer: { render() {} },
  });
  const ball = { x: 0, y: 1, z: 0 };
  const frame = { ball, players: [{ slot: 0, x: -1.2, y: 0.35, z: 0 }] };
  const view = { frame, me: -1, aspect: 16 / 9 };
  for (const [preset, height] of [
    ['close', 3],
    ['sideline', 5],
  ]) {
    const camera = new HoopsCamera(defaultSettings(preset));
    for (const angle of [-0.5, 0, 0.5]) {
      const pose = { pos: [-10, height, 10 * Math.sin(angle)], look: [0, 1, 0], fov: 40 };
      // Reproduce the live draw request made by a camera that supplies a sightline fade.
      const fade = camera.fade?.(view, pose);
      court.draw(frame, frame, 1, pose, fade ? { fade } : {}, 1 / 60);
    }
  }
  assert.deepEqual(transparency, []);
});

test('a close ball reach preserves the elbow hinge and the wrist’s local rotation', () => {
  const source = path.resolve(__dirname, '../components/dynasty/live/players/fit-limb.ts');
  const { outputText } = ts.transpileModule(readFileSync(source, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const limb = {};
  new Function('exports', 'require', outputText)(limb, (id) =>
    id === 'three' ? require(id) : require(path.resolve(output, 'live/clips.js')),
  );

  const root = new Object3D();
  const shoulder = new Object3D();
  const elbow = new Object3D();
  const wrist = new Object3D();
  root.add(shoulder);
  shoulder.add(elbow);
  elbow.add(wrist);
  elbow.position.set(0, -0.32, 0);
  wrist.position.set(0.28, 0, 0);
  wrist.rotateX(0.2);

  const position = (joint) => joint.getWorldPosition(new Vector3());
  const directions = () => [
    position(elbow).sub(position(shoulder)).normalize(),
    position(wrist).sub(position(elbow)).normalize(),
  ];
  const hinge = () => {
    const [upper, forearm] = directions();
    return upper
      .cross(forearm)
      .normalize()
      .applyQuaternion(elbow.getWorldQuaternion(new Quaternion()).invert());
  };
  const authoredHinge = hinge();
  const authoredWrist = wrist.quaternion.clone();
  const minimumElbowAngle = Math.PI / 3;
  limb.fitLimb([shoulder, elbow, wrist], new Vector3(0.02, -0.03, 0.05), 1, 0.6, () => {}, {
    pole: new Vector3(-0.12, -0.28, 0.24),
    rotation: 0,
    minimumElbowAngle,
    alignElbow: true,
  });
  const [upper, forearm] = directions();
  assert.ok(upper.negate().angleTo(forearm) >= minimumElbowAngle - 1e-6);
  assert.ok(hinge().angleTo(authoredHinge) < 1e-6);
  assert.ok(wrist.quaternion.angleTo(authoredWrist) < 1e-6);
});

test('a forward stride advances across the walk and jog blend without holding the outgoing leg', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { basketballPoseLayers } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-pose-blend.ts'),
  );
  const { basketballLocomotionSamples } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-footwork.ts'),
  );
  const old = { id: 'wing', slot: 2, move: 'walk', since: 4, instance: 1, dir: 0, cursor: 35 };
  const next = {
    ...old,
    move: 'jog',
    since: 12,
    instance: 2,
    cursor: 40,
    blend: { from: 'walk', dir: 0, instance: 1, cursor: 35, vel: [2.5, 0], start: 12, ticks: 9 },
  };
  const velocity = [2.5, 0];
  assert.deepEqual(
    basketballLocomotionSamples('jog', next.cursor, velocity),
    basketballLocomotionSamples('walk', old.cursor, velocity),
  );
  const layers = basketballPoseLayers(
    next,
    next.cursor + 2,
    velocity,
    14,
    (t) => (t === 11 ? old : undefined),
    true,
  );
  assert.deepEqual(
    layers.map(({ from, cursor, weight }) => [from, cursor, weight]),
    [['jog', 42, 1]],
  );
});

test('jogging back after a score carries the live stride phase across the restart', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { courtPicture } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-presentation.ts'),
  );
  const ball = { state: 'dead', controller: -1, holder: -1 };
  const p = {
    id: 'wing',
    slot: 0,
    move: 'jog',
    cursor: 16,
    instance: 5,
    since: 5,
    dir: 0,
    x: 0,
    z: 0,
    y: 0,
    facing: 0,
    vx: 3.5,
    vz: 0,
  };
  const prior = { tick: 21, ball, players: [p] };
  const next = {
    ...prior,
    tick: 22,
    phase: 'set',
    players: [{ ...p, move: 'jog-back', cursor: 0, instance: 6, since: 22 }],
  };
  assert.ok(
    Math.abs(courtPicture(next, prior, courtPicture(prior)).frame.players[0].cursor - 16) < 1e-6,
  );
  assert.equal(next.players[0].cursor, 0);
});

test('a change of direction opens the hips with a bounded lean and returns to neutral at rest', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { basketballTravelAngles } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-footwork.ts'),
  );
  const left = basketballTravelAngles([2, -3], [3, 0], -0.4, 0);
  const right = basketballTravelAngles([2, 3], [3, 0], 0.4, 0);
  const guard = basketballTravelAngles([2, 3], [3, 0], 0.4, 1);
  assert.ok(right.hip < -0.3 && Math.abs(right.hip) <= 0.64);
  assert.equal(left.hip, -right.hip);
  assert.equal(left.bank, -right.bank);
  assert.ok(Math.abs(guard.hip) < Math.abs(right.hip));
  for (const angle of Object.values(basketballTravelAngles([0, 0], [4, 2], 0.7, 1)))
    assert.ok(angle === 0);
});

test('a moving transfer follows through before the receiving hand shapes the catch', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { transferArmBlend } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-dribble.ts'),
  );
  const transfer = { start: 100, floor: 110, secure: 120 };
  assert.deepEqual(transferArmBlend(transfer, 100), { sending: 1, receiving: 0 });
  const goingDown = transferArmBlend(transfer, 105);
  const offFloor = transferArmBlend(transfer, 114);
  assert.ok(goingDown.sending > 0 && goingDown.sending < 1);
  assert.ok(offFloor.receiving > 0 && offFloor.receiving < 1 && offFloor.sending === 0);
  assert.deepEqual(transferArmBlend(transfer, 120), { sending: 0, receiving: 1 });
});

test('the first bounce leaves the held pocket through the sending hand', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { firstDribbleGrip } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-dribble.ts'),
  );
  assert.deepEqual(firstDribbleGrip(0, true), { guide: 1, push: 1 });
  const next = firstDribbleGrip(1, true);
  assert.ok(next.guide < next.push && next.push > 0.8);
  assert.ok(firstDribbleGrip(3, true).push > 0);
  assert.equal(firstDribbleGrip(3, true).guide, 0);
  assert.equal(firstDribbleGrip(4, true), undefined);
  assert.equal(firstDribbleGrip(1, false), undefined);
});

test('motion changes play an authored first step and braking step with a fixed support foot', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { gaitSample, gaitTransitionFeet, nextGaitTransition } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-gait.ts'),
  );
  const p = {
    id: 'wing',
    move: 'walk',
    instance: 1,
    since: 4,
    cursor: 5,
    dir: 0,
    x: 0,
    y: 0,
    z: 0,
    facing: 0,
    vx: 0.71,
    vz: 0.04,
  };
  const moving = { ...p, vx: 0.93 };
  const gaitTransition = nextGaitTransition(moving, p, p, 10);
  assert.equal(gaitTransition?.kind, 'start');
  const active = { ...moving, gaitTransition };
  const poses = (t) => ({ ...p, x: t * 0.025, z: t * 0.01 });
  const one = gaitSample(active, 16);
  const two = gaitSample(active, 22);
  assert.equal(one.clip, '2uMwNv');
  assert.ok(two.seconds > one.seconds);
  const foot = gaitTransitionFeet(one, poses, p, 0, 1);
  const later = gaitTransitionFeet(two, poses, p, 0, 1);
  assert.equal(foot.length, 1);
  assert.deepEqual(foot[0].pos, later[0].pos, 'the world support follows the touch, not the body');
  assert.equal(gaitSample(active, 31), undefined);

  const running = { ...p, move: 'run', vx: 3.2, cursor: 36 };
  const slowing = { ...running, vx: 2.95 };
  const brake = nextGaitTransition(slowing, running, running, 40);
  assert.equal(brake?.kind, 'brake');
  const sliding = { ...slowing, move: 'slide', vx: 1.6, vz: 1.3 };
  assert.equal(nextGaitTransition(sliding, running, running, 40)?.kind, 'brake');
  const reaccelerated = nextGaitTransition(
    running,
    slowing,
    { ...slowing, gaitTransition: brake },
    49,
  );
  assert.equal(reaccelerated.interrupted, 49);
  assert.equal(gaitSample({ gaitTransition: brake }, 50).clip, '4KKXVi');
  const shot = { ...slowing, move: 'jumper' };
  const interrupted = nextGaitTransition(shot, slowing, { ...slowing, gaitTransition: brake }, 49);
  assert.ok(gaitSample({ gaitTransition: interrupted }, 51).weight < one.weight);
  assert.equal(gaitSample({ gaitTransition: interrupted }, 54), undefined);
});

async function courtPlayerRig() {
  const { readGlb, makeRig } = await import('../scripts/asset-motion-inventory.mjs');
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const root = path.resolve(__dirname, '..');
  const renderer = path.join(root, 'components/dynasty/live/players');
  const { CourtPlayer, shotReleasePoint } = localTypescript(
    path.join(renderer, 'basketball-players.ts'),
  );
  const { basketballRig } = localTypescript(path.join(renderer, 'basketball-binding.ts'));
  const { doc } = readGlb(path.join(root, 'public', basketballRig.model));
  return { actor: new CourtPlayer(makeRig(doc).root, 4, undefined, 0), shotReleasePoint };
}

test('multiple reaches in a guarded pickup do not lower the next pose', async () => {
  const { actor } = await courtPlayerRig();
  const neutral = actor.model.position.clone();

  for (let frame = 0; frame < 4; frame++) {
    actor.reachLowDribble('right', 0.1, 0.75);
    const firstDip = neutral.y - actor.model.position.y;
    assert.ok(firstDip > 0, 'the pose layer lowers the model to reach the dribble');
    actor.reachLowDribble('right', 0.1, 0.75);
    const totalDip = neutral.y - actor.model.position.y;
    assert.ok(totalDip > firstDip, 'the ball contact layer requests another reach');

    actor.restorePose();
    assert.deepEqual(actor.model.position.toArray(), neutral.toArray());
    assert.ok(totalDip <= 0.19 + 1e-6, 'both reaches share the same floor-relative dip limit');
  }
});

test('moving dribble styles lower the whole body under pressure without losing the stride', async () => {
  const { readGlb, tracksFor } = await import('../scripts/asset-motion-inventory.mjs');
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { actor } = await courtPlayerRig();
  const root = path.resolve(__dirname, '..');
  const { basketballDribble, basketballRig } = localTypescript(
    path.join(root, 'components/dynasty/live/players/basketball-binding.ts'),
  );
  const bank = readGlb(path.join(root, 'public', basketballRig.clips));
  const tracks = (name) =>
    tracksFor(
      bank,
      bank.doc.animations.find((clip) => clip.name === name),
    ).map(({ track }) => track);
  const stride = '3LG1A4';
  const names = [
    stride,
    basketballDribble.stationary[0].clip,
    basketballDribble.stationary[0].clip + '-mirror',
    ...basketballDribble.moving.flatMap(({ clip }) => [clip, clip + '-mirror']),
  ];
  const clips = new Map(names.map((name) => [name, new AnimationClip(name, -1, tracks(name))]));
  const parts = [{ clip: stride, tick: 10, length: 40, weight: 1 }];
  const layers = [{ from: 'jog', dir: 0, instance: 1, cursor: 10, vel: [3.5, 0], weight: 1 }];
  const player = { slot: 0, move: 'jog', since: 0 };
  const position = (bone) => bone.getWorldPosition(new Vector3());
  const run = (moving, hand, pressure, bounce) => {
    actor.pose(parts, clips, {
      player,
      cursor: 10,
      tick: 12,
      bounce: bounce
        ? { hand, entry: false, guard: false, top: 0.95, period: 23, floor: 12, push: 0 }
        : null,
      pressure,
      carry: false,
      dribbleWeight: 1,
      styles: { stationary: 0, moving },
      layers,
    });
    return {
      hips: position(actor.hips),
      chest: actor.chest.quaternion.clone(),
      guideHand: actor.ballSocket(hand === 'left' ? 'right' : 'left'),
      feet: ['left', 'right'].map((side) => position(actor.legs[side][2])),
    };
  };
  for (const hand of ['left', 'right']) {
    const unladen = run(0, hand, 0, false);
    for (let moving = 0; moving < basketballDribble.moving.length; moving++) {
      const open = run(moving, hand, 0, true);
      const guarded = run(moving, hand, 0.85, true);
      assert.ok(guarded.hips.y < open.hips.y - 0.06, 'contact lowers the center of gravity');
      assert.ok(guarded.chest.angleTo(unladen.chest) > 0.03, 'the authored torso leans into it');
      assert.ok(
        guarded.guideHand.distanceTo(unladen.guideHand) > 0.09,
        'the guide arm participates',
      );
      for (const [i, foot] of guarded.feet.entries())
        assert.ok(
          foot.distanceTo(unladen.feet[i]) < 0.02,
          'the running footwork survives the bend',
        );
    }
  }
});

test('a defensive slide reversal retains its plant and blends from the previous direction', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { courtPicture } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-presentation.ts'),
  );
  const { basketballPoseLayers } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-pose-blend.ts'),
  );
  const { HOOPS_MOVES } = require(path.resolve(output, 'live/hoops.js'));
  const prior = {
    slot: 0,
    id: 'guard',
    move: 'slide',
    instance: 1,
    since: 1,
    dir: 1,
    cursor: 6,
    facing: 0,
    vx: 0,
    vz: 2,
  };
  const ball = { state: 'flight', holder: -1, controller: -1 };
  const before = { tick: 10, phase: 'live', ball, players: [prior] };
  const next = { ...prior, dir: -1, cursor: 7, vz: -2 };
  const now = { ...before, tick: 11, players: [next] };
  const shown = courtPicture(now, before, courtPicture(before)).frame.players[0];
  const contacts = require('../components/dynasty/live/players/basketball-foot-plants.json').slide;
  const [left, right] = contacts;
  const progress = (7 / HOOPS_MOVES.slide.ticks - left.start) / (left.end - left.start);
  const phase = right.start + progress * (right.end - right.start);
  assert.ok(Math.abs(shown.cursor / HOOPS_MOVES.slide.ticks - phase) < 1e-6);
  const third = { ...now, tick: 12, players: [{ ...next, cursor: 8 }] };
  assert.equal(
    courtPicture(third, now, courtPicture(now, before, courtPicture(before))).frame.players[0]
      .cursor,
    shown.cursor + 1,
  );
  const history = (tick) => (tick === 11 ? shown : tick === 10 ? prior : undefined);
  const layers = basketballPoseLayers(shown, shown.cursor, [0, -2], 11.5, history);
  assert.ok(layers.some((layer) => layer.dir === 1 && layer.cursor === prior.cursor));
});

test('presentation uses the worker’s hand-transfer arc on the first frame of a replay', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { courtPicture } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-presentation.ts'),
  );
  const { dribbleSpinYaw, transferGrip } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-dribble.ts'),
  );
  const player = {
    slot: 0,
    id: 'guard',
    move: 'spin-move',
    dribble: {
      push: 96,
      period: 12,
      floor: 6,
      hand: 'left',
      transfer: { fromY: 0.77, floorX: -0.42, floorZ: 0 },
    },
  };
  const ball = { state: 'dribble', controller: 0, holder: -1, x: -0.3, y: 0.29, z: -0.14 };
  const picture = courtPicture({ tick: 100, phase: 'live', ball, players: [player] });
  assert.deepEqual(picture.frame.ball, ball);
  const { transfer } = picture.frame.players[0];
  assert.equal(transfer.sending, 'right');
  assert.equal(transfer.receiving, 'left');
  assert.equal(transfer.floor, 102);
  assert.equal(transfer.secure, 108);
  assert.deepEqual(transferGrip(transfer, transfer.start), { push: 1, catch: 0 });
  assert.deepEqual(transferGrip(transfer, transfer.floor), { push: 0, catch: 0 });
  assert.deepEqual(transferGrip(transfer, transfer.secure), { push: 0, catch: 1 });
  assert.equal(dribbleSpinYaw(0, -1), 0);
  assert.ok(dribbleSpinYaw(8, -1) < Math.PI * 0.3, 'first step loads the turn');
  assert.ok(dribbleSpinYaw(26, -1) < Math.PI * 2, 'the exit stride completes the turn');
  assert.equal(dribbleSpinYaw(34, -1), Math.PI * 2);
  assert.equal(dribbleSpinYaw(34, 1), -Math.PI * 2);
});

test('an inbound hold and a low catch keep the displayed ball between both hands', async () => {
  const { actor } = await courtPlayerRig();
  actor.root.rotation.y = Math.PI / 3;
  const hips = actor.model.getObjectByName('basketball_player_Hips_Hips');
  const standing = hips.position.y;
  for (const [pocket, crouch] of [
    [new Vector3(0.32, 1.3, 0), 0],
    [new Vector3(0.29, 0.94, 0.14), 0.24],
  ]) {
    hips.position.y = standing - crouch;
    const ball = actor.root.localToWorld(pocket.clone());
    assert.deepEqual(actor.twoHandGrip(ball, 0.12, 1, 0).toArray(), ball.toArray());
    actor.restorePose();

    const held = actor.twoHandGrip(ball, 0.12, 1, 1);
    for (const side of ['left', 'right']) {
      assert.ok(actor.ballSocket(side).distanceTo(held) < 0.02, side + ' hand meets the hold');
    }
    actor.restorePose();
  }
});

test('dribble transfers use the authored hand and keep the ball clear of the planted leg', async () => {
  const { readGlb, tracksFor } = await import('../scripts/asset-motion-inventory.mjs');
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { actor } = await courtPlayerRig();
  const { transferGrip } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-dribble.ts'),
  );
  const root = path.resolve(__dirname, '..');
  const { basketballDribbleMirrors } = localTypescript(
    path.join(root, 'components/dynasty/live/players/basketball-players.ts'),
  );
  const { basketballRig, basketballBinding, basketballPhases, mirroredBasketballClip } =
    localTypescript(path.join(root, 'components/dynasty/live/players/basketball-binding.ts'));
  const { HOOPS_DRIBBLE_BEATS, HOOPS_MOVES } = localTypescript(
    path.join(root, 'lib/dynasty/live/hoops.ts'),
  );
  const bank = readGlb(path.join(root, 'public', basketballRig.clips));
  for (const [move, beat] of Object.entries(HOOPS_DRIBBLE_BEATS)) {
    for (const take of basketballBinding.moves[move].clips) {
      for (const mirror of [false, true]) {
        const sending = mirror ? 'right' : 'left';
        const receiving = beat.switchHand ? (mirror ? 'left' : 'right') : sending;
        if (!beat.switchHand) assert.equal(basketballDribbleMirrors(move, sending), mirror);
        const [send, impact, receive] = basketballPhases[take];
        const markers = HOOPS_MOVES[move].markers;
        assert.deepEqual([send.end, impact.end, receive.end], [
          markers.release,
          markers.bounce,
          markers.secure,
        ]);
        const transfer = {
          move,
          worker: true,
          start: 20,
          floor: 24,
          secure: 28,
          sending,
          receiving,
        };
        const dribble = { hand: receiving, transfer };
        for (const [phase, tick, hand] of [
          [send, 20, sending],
          [receive, 28, receiving],
        ]) {
          const id =
            mirror !== Boolean(phase.mirror) ? mirroredBasketballClip(phase.clip) : phase.clip;
          const authored = bank.doc.animations.find(({ name }) => name === id);
          const clip = new AnimationClip(
            id,
            -1,
            tracksFor(bank, authored).map(({ track }) => track),
          );
          actor.restorePose();
          actor.animation.pose([{ clip, seconds: phase.to, weight: 1 }]);
          const ball = new Vector3(0.3, 0.8, hand === 'left' ? -0.35 : 0.35);
          const weight = transferGrip(transfer, tick);
          actor.bindDribbleContact(hand, ball, tick === transfer.start ? weight.push : weight.catch);
          assert.ok(ball.distanceTo(actor.ballSocket(hand)) < 1e-6, take + ' ' + hand);
          assert.ok(ball.y >= 0.12);
        }
        const floor = new Vector3(1.4, 0.12, 0);
        assert.deepEqual(actor.dribblePath(floor, dribble, 24, 0.12, move, 7), floor);
        const shin = actor.legs[receiving][1].getWorldPosition(new Vector3());
        const ankle = actor.legs[receiving][2].getWorldPosition(new Vector3());
        const inside = shin.lerp(ankle, 0.7);
        const clear = actor.dribblePath(inside, dribble, 24, 0.12, move, 7);
        assert.equal(clear.y, inside.y, 'clearance preserves the bounce height');
        assert.ok(clear.distanceTo(inside) >= 0.12, take + ' ball clears the shin');
        assert.ok(transferGrip(transfer, 29).catch > 0);
        assert.equal(transferGrip(transfer, 32).catch, 0);
      }
    }
  }
});

test('an overhead pass keeps both hands at release and blends out of the grip', async () => {
  const { readGlb, tracksFor } = await import('../scripts/asset-motion-inventory.mjs');
  const { actor } = await courtPlayerRig();
  const bank = readGlb(
    path.resolve(__dirname, '../public/assets/players/basketball/animations/live-player.glb'),
  );
  const id = '1SfbY7';
  const tracks = tracksFor(
    bank,
    bank.doc.animations.find((clip) => clip.name === id),
  );
  const clip = new AnimationClip(
    id,
    -1,
    tracks.map(({ track }) => track),
  );
  actor.animation.pose([{ clip, seconds: 23 / 60, weight: 1 }]);
  const release = actor.root.localToWorld(new Vector3(0.45, 1.87, 0));
  const miss = () =>
    Math.max(...['left', 'right'].map((side) => actor.ballSocket(side).distanceTo(release)));
  const before = miss();
  assert.deepEqual(actor.twoHandGrip(release, 0.12, 1, 0).toArray(), release.toArray());
  const full = miss();
  assert.ok(full < 0.04, 'both hands meet the overhead ball');

  actor.restorePose();
  actor.twoHandGrip(release, 0.12, 0.5, 0);
  const fading = miss();
  assert.ok(full < fading && fading < before, 'the hands ease back toward the clip');
  actor.restorePose();
  actor.twoHandGrip(release, 0.12, 0, 0);
  assert.equal(miss(), before);
});

test('a secured rebound comes down to the chest without dropping out of both hands', async () => {
  const { actor } = await courtPlayerRig();
  actor.root.rotation.y = Math.PI / 4;
  const overhead = actor.root.localToWorld(new Vector3(0.35, 2.07, 0));
  assert.deepEqual(actor.overheadCatchGrip(overhead, 0.12, 0).toArray(), overhead.toArray());
  actor.restorePose();

  const halfway = actor.overheadCatchGrip(overhead, 0.12, 0.5);
  actor.restorePose();
  const settled = actor.overheadCatchGrip(overhead, 0.12, 1);
  assert.ok(overhead.y > halfway.y && halfway.y > settled.y);
  assert.ok(settled.y > 1.1 && settled.y < 1.4);
  for (const hand of ['left', 'right'])
    assert.ok(actor.ballSocket(hand).distanceTo(settled) < 0.025, hand + ' hand holds the rebound');
});

test('a layup keeps a two-hand gather and meets the flight at the finishing hand', async () => {
  const { readGlb, tracksFor } = await import('../scripts/asset-motion-inventory.mjs');
  const { actor } = await courtPlayerRig();
  const { ANCHORS } = require(path.resolve(output, 'live/hoops.js'));
  const bank = readGlb(
    path.resolve(__dirname, '../public/assets/players/basketball/animations/live-player.glb'),
  );
  const clip = (name) =>
    new AnimationClip(
      name,
      -1,
      tracksFor(
        bank,
        bank.doc.animations.find((take) => take.name === name),
      ).map(({ track }) => track),
    );
  actor.root.rotation.y = Math.PI / 3;
  actor.animation.pose([{ clip: clip('2t2Q4U'), seconds: 0.1, weight: 1 }]);
  const gather = actor.root.localToWorld(new Vector3(0.33, 1.25, 0));
  assert.deepEqual(actor.finishingGrip(gather, 'right', 0, 0, 0.12).toArray(), gather.toArray());
  for (const hand of ['left', 'right'])
    assert.ok(actor.ballSocket(hand).distanceTo(gather) < 0.06, hand + ' hand gathers the ball');

  actor.restorePose();
  actor.animation.pose([{ clip: clip('2t2Q4V'), seconds: 8 / 60, weight: 1 }]);
  const release = actor.root.localToWorld(new Vector3(...ANCHORS['layup-release'].at));
  const guide = actor.ballSocket('left');
  assert.ok(actor.finishingGrip(release, 'right', 1, 1, 0.12).distanceTo(release) < 1e-6);
  assert.ok(actor.ballSocket('right').distanceTo(release) < 0.06, 'finishing hand meets release');
  assert.ok(actor.ballSocket('left').distanceTo(guide) < 1e-6, 'guide hand drops away');
});

test('a live scoop brings a loose ball off the floor continuously', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { courtPicture } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-presentation.ts'),
  );
  const player = { slot: 0, id: 'player', move: 'scoop-loose-ball' };
  const floor = { tick: 5, players: [player], ball: { holder: -1, x: 0.4, y: 0.12, z: 0 } };
  const held = { ...floor.ball, holder: 0, x: 0.3, y: 1.3 };
  const taken = { ...floor, tick: 6, ball: held };
  const catchPicture = courtPicture(taken, floor);
  assert.equal(catchPicture.frame.ball.y, floor.ball.y);
  const lifting = courtPicture({ ...taken, tick: 11 }, taken, catchPicture);
  assert.ok(lifting.frame.ball.y > floor.ball.y && lifting.frame.ball.y < held.y);
  const secure = courtPicture({ ...taken, tick: 16 }, taken, lifting);
  assert.deepEqual(secure.frame.ball, held);
});

test('shot and pass follow-through use the launch point after the airborne ball has moved away', async () => {
  const { shotReleasePoint } = await courtPlayerRig();
  const ball = { x: 2, y: 2.4, z: 0.1, segment: 2, holder: -1, state: 'shot' };
  const frames = [
    { ...ball, state: 'held', holder: 0, segment: 1, y: 2.38 },
    ball,
    { ...ball, x: 2.1, y: 2.5 },
    { ...ball, x: 2.2, y: 2.6 },
  ];
  const read = (tick) => frames[tick];
  assert.deepEqual(shotReleasePoint(frames[1], 1, 0, read).toArray(), [2, 2.4, 0.1]);
  assert.deepEqual(shotReleasePoint(frames[3], 3, 0, read).toArray(), [2, 2.4, 0.1]);
  assert.equal(shotReleasePoint(frames[3], 3, 1, read), undefined);
  assert.equal(
    shotReleasePoint(frames[3], 3, 0, () => undefined),
    undefined,
  );
  const pass = frames.map((frame) => ({ ...frame, state: frame.holder === 0 ? 'held' : 'pass' }));
  assert.deepEqual(shotReleasePoint(pass[3], 3, 0, (tick) => pass[tick]).toArray(), [2, 2.4, 0.1]);
});

test('the shooting wrist relaxes extreme flex on either hand while keeping the forearm in place', async () => {
  const { actor } = await courtPlayerRig();
  for (const hand of ['left', 'right']) {
    const [, elbow, wrist] = actor.arms[hand];
    const point = () => wrist.getWorldPosition(new Vector3());
    const at = point();
    const forearm = at.clone().sub(elbow.getWorldPosition(new Vector3())).normalize();
    const fingers = () =>
      new Vector3(1, 0, 0).applyQuaternion(
        wrist
          .getWorldQuaternion(new Quaternion())
          .multiply(actor.dribbleHandBasis[hand].clone().invert()),
      );
    const across = new Vector3(0, 0, 1).cross(forearm).normalize();
    const flick = new Quaternion().setFromUnitVectors(fingers(), across);
    wrist.quaternion.copy(
      elbow
        .getWorldQuaternion(new Quaternion())
        .invert()
        .multiply(flick)
        .multiply(wrist.getWorldQuaternion(new Quaternion())),
    );

    actor.easeShootingWrist(hand, 1);
    assert.ok(point().distanceTo(at) < 1e-6);
    assert.ok(Math.abs(fingers().angleTo(forearm) - (70 * Math.PI) / 180) < 1e-6);
  }
});

test('basketball foot plant data matches the packed footwork', () => {
  execFileSync(process.execPath, ['scripts/measure-basketball-foot-plants.mjs', '--check'], {
    cwd: path.resolve(__dirname, '..'),
  });
});

test('the locomotion blend samples both walk steps and uses the matching planted foot', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { basketballFootTargets, basketballLocomotionSamples } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-footwork.ts'),
  );
  const velocity = [1.4, 0];
  const walk = (cursor) =>
    basketballLocomotionSamples('jog', cursor, velocity).find(({ clip }) => clip === 'walk:0');
  assert.deepEqual(walk(0), { clip: 'walk:0', tick: 35, length: 70, weight: 1 });
  assert.equal(walk(10).tick, 52.5);
  assert.equal(walk(20).tick, 0);

  const frame = (tick) => ({
    id: 'guard',
    move: 'jog',
    instance: 1,
    since: 0,
    dir: 0,
    cursor: tick,
    x: (1.4 * tick) / 60,
    y: 0,
    z: 0,
    facing: 0,
    vx: 1.4,
    vz: 0,
  });
  for (const [foot, tick] of [
    ['left', 6],
    ['right', 26],
  ]) {
    const [contact] = basketballFootTargets(frame, frame(tick), 0, tick, tick, 1);
    const [following] = basketballFootTargets(frame, frame(tick + 1), 0, tick + 1, tick + 1, 1);
    assert.equal(contact.foot, foot);
    assert.ok(contact.weight > 0.99);
    assert.ok(following.pos.distanceTo(contact.pos) < 1e-6);
  }
});

test('a hands-up defender presents both palms without bending the wrists backward', async () => {
  const { actor } = await courtPlayerRig();
  actor.root.rotation.y = Math.PI / 4;
  const forward = new Vector3(1, 0, 0).applyQuaternion(actor.root.quaternion);
  actor.guardArms('hands-up', 1, 5, 1, 0.35, new Map());

  for (const side of ['left', 'right']) {
    const [, elbow, wrist] = actor.arms[side];
    const hand = wrist
      .getWorldQuaternion(new Quaternion())
      .multiply(actor.dribbleHandBasis[side].clone().invert());
    const palm = new Vector3(0, 1, 0).applyQuaternion(hand);
    const fingers = new Vector3(1, 0, 0).applyQuaternion(hand);
    const forearm = wrist
      .getWorldPosition(new Vector3())
      .sub(elbow.getWorldPosition(new Vector3()))
      .normalize();
    assert.ok(palm.dot(forward) > 0.75, `${side} palm faces play`);
    assert.ok(fingers.dot(forearm) > 0.95, `${side} hand follows its forearm`);
  }
});

test('a deny stance reaches with the arm on the passing lane side', async () => {
  const { actor } = await courtPlayerRig();
  for (const move of ['stance-deny', 'post-front']) {
    for (const active of ['left', 'right']) {
      actor.restorePose();
      const other = active === 'left' ? 'right' : 'left';
      const near = actor.ballSocket(active);
      const far = actor.ballSocket(other);
      actor.guardArms(
        move,
        move === 'stance-deny' ? 1 : 0,
        5,
        1,
        active === 'left' ? -0.65 : 0.65,
        new Map(),
      );
      assert.ok(actor.ballSocket(active).distanceTo(near) > 0.05);
      assert.ok(actor.ballSocket(other).distanceTo(far) < 1e-6);
    }
  }
});

test('slides and backpedals play their authored arm motion throughout the step', async () => {
  const { readGlb, tracksFor } = await import('../scripts/asset-motion-inventory.mjs');
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { actor } = await courtPlayerRig();
  const root = path.resolve(__dirname, '..');
  const { basketballBinding, basketballRig } = localTypescript(
    path.join(root, 'components/dynasty/live/players/basketball-binding.ts'),
  );
  const bank = readGlb(path.join(root, 'public', basketballRig.clips));
  for (const move of ['slide', 'backpedal']) {
    const [id] = basketballBinding.moves[move].clips;
    const source = bank.doc.animations.find(({ name }) => name === id);
    const clip = new AnimationClip(
      id,
      -1,
      tracksFor(bank, source).map(({ track }) => track),
    );
    const samples = [];
    for (const phase of [0.15, 0.35, 0.55, 0.75]) {
      actor.restorePose();
      actor.animation.pose([{ clip, seconds: phase * clip.duration, weight: 1 }]);
      const arm = actor.arms.right[0];
      const authored = arm.quaternion.clone();
      actor.guardArms(move, 1, phase * 30, 1, 0.3, new Map([[id, clip]]));
      assert.deepEqual(arm.quaternion.toArray(), authored.toArray());
      samples.push(authored.normalize());
    }
    assert.ok(
      samples.some((arm) => arm.angleTo(samples[0]) > 0.06),
      move + ' swings the arm',
    );
  }
});

test('basketball binds every published player and official move to its packed rig', () => {
  execFileSync(process.execPath, ['scripts/build-basketball-engine-map.mjs', '--check'], {
    cwd: path.resolve(__dirname, '..'),
  });
});

test('a steal takes a low step into the dribble and withdraws the correct hand on both sides', async () => {
  const { readGlb, makeRig, landmarks, tracksFor, evaluator } = await import(
    '../scripts/asset-motion-inventory.mjs'
  );
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const root = path.resolve(__dirname, '..');
  const { basketballBinding, basketballPhases, basketballRig, mirroredBasketballClip } =
    localTypescript(path.join(root, 'components/dynasty/live/players/basketball-binding.ts'));
  const { HOOPS_MOVES } = require(path.resolve(output, 'live/hoops.js'));
  const rig = makeRig(readGlb(path.join(root, 'public', basketballRig.model)).doc);
  const { points, travel } = landmarks('basketball', 'player', rig);
  const bank = readGlb(path.join(root, 'public', basketballRig.clips));
  const [take] = basketballBinding.moves['steal-reach'].clips;
  const [approach, recovery] = basketballPhases[take];
  assert.equal(approach.end, HOOPS_MOVES['steal-reach'].markers.contact);
  assert.equal(approach.clip, recovery.clip);
  assert.equal(approach.to, recovery.from);
  for (const [hand, name] of [
    ['right', approach.clip],
    ['left', mirroredBasketballClip(approach.clip)],
  ]) {
    rig.reset();
    const clip = bank.doc.animations.find(({ name: id }) => id === name);
    const sample = evaluator(rig, points, travel, tracksFor(bank, clip));
    const grip = (at) => {
      const frame = sample(at);
      return [frame[hand + 'BallGrip'], frame];
    };
    const [entry] = grip(approach.from);
    const [contact, pose] = grip(approach.to);
    const [exit] = grip(recovery.to);
    assert.ok(contact.x > entry.x + 0.35 && contact.x > exit.x + 0.17);
    assert.ok(contact.y > 0.55 && contact.y < 0.85);
    assert.ok((hand === 'right' ? contact.z : -contact.z) > 0.25);
    assert.ok(Math.abs(pose.leftFoot.y - pose.rightFoot.y) < 0.06);
  }
});

test('the chase-down keeps one source through the block and each jumper uses its own landing', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { basketballBinding, basketballPhases } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-binding.ts'),
  );
  const { HOOPS_MOVES } = require(path.resolve(output, 'live/hoops.js'));
  const phases = (move) =>
    basketballBinding.moves[move].clips.map((clip) => basketballPhases[clip]);
  const [chase] = phases('block-chase');
  const { leave, contact, land } = HOOPS_MOVES['block-chase'].markers;
  assert.deepEqual(chase.map((phase) => phase.end).slice(0, 3), [leave, contact, land]);
  assert.deepEqual([...new Set(chase.map((phase) => phase.clip))], ['4B11ZE']);
  assert.equal(chase[1].to, 33 / 60);
  assert.equal(chase[1].to, chase[2].from);
  for (const move of ['jumper', 'three', 'pull-up', 'fadeaway']) {
    const { release, land } = HOOPS_MOVES[move].markers;
    const takes = phases(move);
    const landings = new Set();
    for (const take of takes) {
      const i = take.findIndex((phase) => phase.end === release);
      assert.ok(i >= 0, move);
      assert.equal(take[i].clip, take[i + 1].clip, move);
      assert.equal(take[i].to, take[i + 1].from, move);
      const landing = take.find((phase) => phase.end === land);
      assert.ok(landing, move);
      landings.add(landing.clip);
    }
    assert.equal(landings.size, takes.length, move);
  }
  for (const move of ['overhead-pass', 'entry-pass', 'lob-pass', 'alley-oop-throw', 'no-look-pass']) {
    const [take] = phases(move);
    const i = take.findIndex((phase) => phase.end === HOOPS_MOVES[move].markers.release);
    assert.ok(i >= 0, move);
    assert.equal(take[i].clip, take[i + 1].clip, move);
    assert.equal(take[i].to, take[i + 1].from, move);
  }
});

test('both bounce passes keep a grounded step from the release into recovery', async () => {
  const { readGlb, makeRig, landmarks, tracksFor, evaluator } = await import(
    '../scripts/asset-motion-inventory.mjs'
  );
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const root = path.resolve(__dirname, '..');
  const { basketballBinding, basketballPhases, basketballRig } = localTypescript(
    path.join(root, 'components/dynasty/live/players/basketball-binding.ts'),
  );
  const rig = makeRig(readGlb(path.join(root, 'public', basketballRig.model)).doc);
  const { points, travel } = landmarks('basketball', 'player', rig);
  const bank = readGlb(path.join(root, 'public', basketballRig.clips));
  const floor = 0.15;
  for (const take of basketballBinding.moves['bounce-pass'].clips) {
    let end = 0;
    let previous;
    for (const phase of basketballPhases[take]) {
      rig.reset();
      const clip = bank.doc.animations.find(({ name }) => name === phase.clip);
      const tracks = tracksFor(bank, clip);
      const sample = evaluator(rig, points, travel, tracks);
      const from = phase.from ?? 0;
      const to = phase.to ?? Math.max(...tracks.map(({ times }) => times.at(-1)));
      if (previous) {
        const first = sample(from);
        for (const foot of ['leftFoot', 'rightFoot'])
          assert.ok(first[foot].distanceTo(previous[foot]) < 0.025, take + ' step seam');
      }
      for (let tick = end; tick <= phase.end; tick++) {
        const at = sample(from + (to - from) * ((tick - end) / (phase.end - end)));
        assert.ok(Math.min(at.leftFoot.y, at.rightFoot.y) <= floor, take + ' floated');
      }
      if (phase === basketballPhases[take].at(-1))
        assert.ok(
          Math.abs((to - from) * 60 - (phase.end - end)) < 0.01,
          take + ' recovery sped up',
        );
      previous = sample(to);
      end = phase.end;
    }
  }
});

test('the side pass reaches the ball on the same side as its mirrored release anchor', async () => {
  const { readGlb, makeRig, landmarks, tracksFor, evaluator } = await import(
    '../scripts/asset-motion-inventory.mjs'
  );
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const root = path.resolve(__dirname, '..');
  const { basketballBinding, basketballPhases, basketballRig, mirroredBasketballClip } =
    localTypescript(path.join(root, 'components/dynasty/live/players/basketball-binding.ts'));
  const rig = makeRig(readGlb(path.join(root, 'public', basketballRig.model)).doc);
  const { points, travel } = landmarks('basketball', 'player', rig);
  const bank = readGlb(path.join(root, 'public', basketballRig.clips));
  const [take] = basketballBinding.moves['side-pass'].clips;
  const [release] = basketballPhases[take];
  const { ANCHORS, HOOPS_MOVES } = require(path.resolve(output, 'live/hoops.js'));
  assert.equal(release.end, HOOPS_MOVES['side-pass'].markers.release);
  const [x, y, z] = ANCHORS['side-pass-release'].at;
  for (const hand of ['right', 'left']) {
    rig.reset();
    const right = hand === 'right';
    const key = right ? release.clip : mirroredBasketballClip(release.clip);
    const clip = bank.doc.animations.find(({ name }) => name === key);
    const pose = evaluator(rig, points, travel, tracksFor(bank, clip))(release.to);
    const ball = new Vector3(x, y, right ? z : -z);
    assert.ok(pose[hand + 'BallGrip'].distanceTo(ball) < 0.1, hand + ' hand reaches the release');
  }
});

test('the opening tip official eases from the toss into the retreat at the visible pace', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { presentOpeningTip } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-tip.ts'),
  );
  const tip = { start: 0, release: 90, slot: 0, jumpers: [0, 5] };
  const official = { x: 0, z: -7, facing: 0.5, vx: 0, vz: 0 };
  const at = (tick) =>
    presentOpeningTip({ tick, phase: 'live', officials: [official], players: [] }, tip)
      .officials[0];
  const endOfToss = at(104);
  const startOfRetreat = at(105);
  assert.equal(startOfRetreat.move, 'ref-run');
  assert.equal(startOfRetreat.facing, endOfToss.facing);
  assert.equal(startOfRetreat.vz, 0);
  assert.ok(at(125).vz < -1);
  assert.ok(Math.abs(at(125).vz - ((at(126).z - at(124).z) * 60) / 2) < 0.01);
  assert.ok(Math.abs(at(189).vz) < 0.4);
});

test('the renderer finds the same foot plant in a live stretch and a replay seek after rollback', () => {
  const history = new PoseHistory();
  const frames = new Map();
  const frame = (tick, x = (tick - 100) * 0.08) => ({
    tick,
    players: [
      {
        id: 'player-one',
        move: 'run',
        instance: 7,
        since: 100,
        dir: 0,
        cursor: (tick - 100) * 1.25,
        x,
        y: 0,
        z: 2,
        vx: 4.8,
        vz: 0,
        facing: Math.PI * (tick % 2 ? 0.99 : -0.99),
      },
    ],
  });
  for (let tick = 100; tick <= 118; tick++) {
    const f = frame(tick);
    frames.set(tick, f);
    history.push(f);
  }
  const read = (tick, slot) => frames.get(tick)?.players[slot];
  const find = (source) => plantFrame(source, read(118, 0), 0, 118, 13);
  const live = find(history.player);
  assert.deepEqual(live, find(read));
  assert.ok(Math.abs(live.x - 0.832) < 1e-8);
  assert.ok(Math.abs(live.facing) > 3, 'facing follows the short turn across pi');
  history.rewind(110);
  assert.equal(history.frame(110), undefined);
  assert.equal(history.frame(109).tick, 109);
  for (let tick = 110; tick <= 118; tick++) {
    const updated = frame(tick, frame(tick).players[0].x + 0.01);
    frames.set(tick, updated);
    history.push(updated);
  }
  const replayed = find(history.player);
  assert.deepEqual(replayed, find(read));
  assert.ok(replayed.x > live.x, 'rollback selects the corrected motion');
  assert.equal(
    plantFrame(history.player, { ...read(118, 0), id: 'substitute' }, 0, 118, 13),
    undefined,
  );
});

test('a basketball replay keeps the frames needed by a foot planted before the visible clip', () => {
  const show = new HoopsShow(['Home', 'Away']);
  const tickOfBlock = 210;
  const attack = { Home: 1, Away: -1 };
  const players = Array.from({ length: 10 }, (_, slot) => ({ slot, x: 12, y: 0, z: 0 }));
  for (let tick = 0; tick <= tickOfBlock + 85; tick++) {
    show.record(
      { tick, clock: 500, period: 1, attack, players },
      tick === tickOfBlock ? [{ t: 'block', by: 5, on: 0, tick }] : [],
    );
  }
  show.deadBall();
  const { clip } = show.now();
  assert.equal(clip.kind, 'replay');
  assert.equal(clip.footHistory.length, FOOT_PLANT_LOOKBACK);
  assert.equal(clip.footHistory.at(-1).tick, clip.frames[0].tick - 1);
  assert.ok(clip.at(0) >= 0 && clip.at(clip.seconds) < clip.frames.length);
});

test('a dunk meets the release with its filmed hand count on either end of the court', async () => {
  const { readGlb, tracksFor } = await import('../scripts/asset-motion-inventory.mjs');
  const { actor } = await courtPlayerRig();
  const bank = readGlb(
    path.resolve(__dirname, '../public/assets/players/basketball/animations/live-player.glb'),
  );
  for (const [id, seconds, single] of [
    ['4He3rz', 0.35, 1],
    ['435atW', 0.2667, 0],
  ]) {
    const tracks = tracksFor(
      bank,
      bank.doc.animations.find((clip) => clip.name === id),
    );
    const clip = new AnimationClip(
      id,
      -1,
      tracks.map(({ track }) => track),
    );
    for (const facing of [0, Math.PI]) {
      actor.restorePose();
      actor.root.rotation.y = facing;
      actor.root.position.y = 0.86;
      actor.animation.pose([{ clip, seconds, weight: 1 }]);
      const release = actor.root.localToWorld(new Vector3(0.5, 2.5, 0));
      const guide = actor.arms.left.map((bone) => bone.quaternion.toArray());
      const grip = actor.dunkGrip(release, single, 1);
      assert.ok(grip.distanceTo(release) < 0.15, id + ' reaches the launch point');
      if (single) {
        assert.deepEqual(
          actor.arms.left.map((bone) => bone.quaternion.toArray()),
          guide,
        );
      } else {
        assert.ok(actor.ballSocket('left').distanceTo(release) < 0.15);
        assert.ok(actor.ballSocket('right').distanceTo(release) < 0.15);
      }
      assert.equal(actor.root.position.y, 0.86);
      assert.ok(actor.model.position.length() <= 0.26 + 1e-8);
    }
  }
  actor.restorePose();
  assert.equal(actor.model.position.length(), 0);
});

test('a cold finish keeps its original take for the whole action, including replays', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const dir = path.resolve(__dirname, '../components/dynasty/live/players');
  const { BasketballFinishBank } = localTypescript(path.join(dir, 'basketball-finish-bank.ts'));
  const { basketballFinishPhases } = localTypescript(path.join(dir, 'basketball-binding.ts'));
  const [id, phases] = Object.entries(basketballFinishPhases)[0];
  const bank = new BasketballFinishBank();
  bank.warm = () => {};
  assert.equal(bank.plays(id, 'wing', 5, 250), false);
  for (const { clip } of phases) {
    bank.clips.set(clip, new AnimationClip(clip));
    bank.clips.set(clip + '-mirror', new AnimationClip(clip + '-mirror'));
  }
  assert.equal(bank.plays(id, 'wing', 5, 250), false);
  assert.equal(bank.plays(id, 'wing', 6, 298), true);
  assert.equal(bank.plays(id, 'center', 5, 377), true);
  assert.equal(bank.plays(id, 'wing', 5, 250), false);
  // Instance counters restart in a later stretch, but the game clock's absolute ticks advance.
  assert.equal(bank.plays(id, 'wing', 5, 1872), true);
  bank.dispose();
});

test('every finish style plays on the real rig through each takeoff, release and landing', async () => {
  const { rimFinishes } = await import('../lib/dynasty/live/basketball-rim-finishes.mjs');
  const { readGlb, tracksFor } = await import('../scripts/asset-motion-inventory.mjs');
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const root = path.resolve(__dirname, '..');
  const renderer = path.join(root, 'components/dynasty/live/players');
  const { basketballStyleMotion } = localTypescript(path.join(renderer, 'basketball-players.ts'));
  const { basketballFinishBanks, basketballFinishPhases } = localTypescript(
    path.join(renderer, 'basketball-binding.ts'),
  );
  const { ANCHORS, HOOPS_MOVES } = require(path.resolve(output, 'live/hoops.js'));
  const { actor } = await courtPlayerRig();
  const clips = new Map();
  for (const bank of basketballFinishBanks) {
    const glb = readGlb(path.join(root, 'public', bank));
    for (const source of glb.doc.animations) {
      clips.set(
        source.name,
        new AnimationClip(
          source.name,
          -1,
          tracksFor(glb, source).map(({ track }) => track),
        ),
      );
    }
  }
  for (const finish of rimFinishes) {
    const { id, style, move } = finish;
    const { leave, secure, release, land } = HOOPS_MOVES[move].markers;
    const playback = basketballStyleMotion({ style, choice: id }, clips);
    const joints = (t) => {
      actor.animation.pose(playback.pose(t));
      actor.root.position.y = playback.lift(t);
      return [actor.ballSocket('left'), actor.ballSocket('right')];
    };
    assert.equal(playback.finish.release, release / 60, id);
    assert.equal(playback.finish.secure, (secure ?? 0) / 60, id);
    assert.equal(playback.lift(leave / 60), 0, id);
    assert.equal(playback.lift(land / 60), 0, id);
    assert.ok(playback.lift(release / 60) > 0, id);
    for (const phase of basketballFinishPhases[id]) {
      const t = phase.end / 60;
      const before = joints(t - 0.001);
      const after = joints(Math.min(t + 0.001, playback.duration));
      for (const [hand, position] of after.entries()) {
        assert.ok(
          position.distanceTo(before[hand]) < 0.18,
          `${id} hand jumps at tick ${phase.end}`,
        );
      }
    }
    const releaseTime = playback.finish.release;
    const anchor = ANCHORS[HOOPS_MOVES[move].ball.at(-1)[1]].at;
    for (const mirror of [false, true]) {
      actor.restorePose();
      actor.root.position.y = playback.lift(releaseTime);
      const hand =
        mirror && finish.hand !== 'both'
          ? finish.hand === 'left'
            ? 'right'
            : 'left'
          : finish.hand;
      actor.animation.pose(
        playback
          .pose(releaseTime)
          .map((part) =>
            mirror ? { ...part, clip: clips.get(part.clip.name + '-mirror') } : part,
          ),
      );
      const target = actor.root.localToWorld(
        new Vector3(anchor[0], anchor[1], (hand === 'left' ? -1 : 1) * Math.abs(anchor[2])),
      );
      if (style === 'dunk')
        actor.dunkGrip(target, hand === 'both' ? 0 : 1, 1, hand === 'left' ? 'left' : 'right');
      else actor.finishingGrip(target, hand, 1, 1, 0.12, 1);
      assert.ok(
        actor.ballSocket(hand).distanceTo(target) <= 0.12,
        `${id} ${hand} must touch the release ball`,
      );
    }
    actor.restorePose();
  }
});

test('drive contact braces and recoils before phase-matched recovery steps', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { basketballDriveRecovery, basketballDriveLean } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-drive-contact.ts'),
  );
  const { basketballFootTargets } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-footwork.ts'),
  );
  const handler = { since: 15, bearing: 0, stopped: 2.5, incoming: 0 };
  const defender = { since: 15, bearing: Math.PI, stopped: 0, incoming: 2.5 };
  for (const [move, hit] of [
    ['absorb-bump', handler],
    ['body-up', defender],
  ]) {
    assert.equal(basketballDriveRecovery(move, 3, [0, 2], false).recovering, 0);
    assert.ok(basketballDriveLean(move, 2, hit) > 0);
    assert.ok(basketballDriveLean(move, 6, hit) < 0);
    assert.equal(basketballDriveLean(move, 14, hit), 0);
  }
  const left = basketballDriveRecovery('absorb-bump', 11, [0, -2], true);
  const right = basketballDriveRecovery('absorb-bump', 11, [0, 2], false);
  assert.ok(left.sideways > 0.5 && right.sideways > 0.5);
  assert.equal(left.forward + right.backward, 0);
  assert.equal(left.slidePhase, right.slidePhase);
  assert.equal(left.slideMirror, !right.slideMirror);
  const back = basketballDriveRecovery('body-up', 11, [-2, 0], false);
  assert.equal(back.backward, back.recovering);
  assert.equal(
    basketballDriveRecovery('body-up', 11, [-2, -0.04], false).backPhase,
    basketballDriveRecovery('body-up', 11, [-2, 0.04], false).backPhase,
  );
  assert.equal(basketballDriveRecovery('body-up', 13, [0, 0], false).recovering, 0);

  const plant = (move, dir, vz, cursor) => {
    const frame = (at) => {
      if (at < 15) return;
      return {
        id: 'player',
        move,
        dir,
        instance: 1,
        since: 15,
        cursor: at - 15,
        x: 4,
        y: 0,
        z: 2 + (vz * (at - 15)) / 60,
        vx: 0,
        vz,
        facing: 0,
      };
    };
    return basketballFootTargets(frame, frame(15 + cursor), 0, cursor, 15 + cursor, 1);
  };
  const near = plant('absorb-bump', 1, 1.3, 4);
  const mirrored = plant('absorb-bump', -1, -1.3, 4);
  assert.deepEqual(
    near.map(({ foot }) => foot),
    ['right'],
  );
  assert.deepEqual(
    mirrored.map(({ foot }) => foot),
    ['left'],
  );
  assert.ok(Math.abs(near[0].pos.z + mirrored[0].pos.z - 4) < 1e-7);
  assert.deepEqual(plant('body-up', 0, 0, 4), plant('body-up', 0, 0, 8));
});

test('free throw lane walking uses its authored two-step cycle and planted soles', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { basketballFootTargets, basketballFreeThrowWalkSample } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-footwork.ts'),
  );
  const pace = 1.4;
  const step = basketballFreeThrowWalkSample(55, [pace, 0]);
  assert.deepEqual(step, { clip: 'free-throw-walk', tick: 7, length: 48, weight: 1 });
  assert.equal(basketballFreeThrowWalkSample(55, [0, 0]).weight, 0);

  const source = (direction) => (tick) => {
    if (tick < 20) return;
    return {
      id: 'lane-player',
      move: 'walk',
      instance: 1,
      dir: 0,
      since: 20,
      cursor: tick - 20,
      x: (direction * ((tick - 20) * pace)) / 60,
      y: 0,
      z: 0,
      vx: direction * pace,
      vz: 0,
      facing: direction > 0 ? 0 : Math.PI,
    };
  };
  const target = (direction, cursor, lane = true) => {
    const history = source(direction);
    return basketballFootTargets(
      history,
      history(20 + cursor),
      0,
      cursor,
      20 + cursor,
      1,
      [pace, 0],
      lane,
    )[0];
  };
  assert.equal(target(1, 5).foot, 'left');
  assert.equal(target(1, 5, false).foot, 'right', 'a regular walk keeps its existing lead foot');
  assert.deepEqual(target(1, 19).pos, target(1, 20).pos, 'the right shoe stays at its landing');
  assert.equal(target(1, 19).foot, 'right');
  assert.ok(Math.abs(target(1, 19).pos.x + target(-1, 19).pos.x) < 1e-7);
});

test('free throw routines play at their filmed pace with separate ball bounces', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { freeThrowBounce } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-players.ts'),
  );
  const { HOOPS_MOVES } = require(path.resolve(output, 'live/hoops.js'));
  assert.equal(HOOPS_MOVES['free-throw-routine'].ticks, 180);
  for (const [style, count] of [3, 2, 3, 3].entries()) {
    let bounces = 0;
    for (let tick = 0; tick < 180; tick++) {
      const bounce = freeThrowBounce(style, tick);
      assert.ok(bounce >= 0 && bounce <= 1);
      if (bounce > 0 && freeThrowBounce(style, tick - 1) === 0) bounces++;
    }
    assert.equal(bounces, count);
    assert.equal(freeThrowBounce(style, 180), 0, 'the ball is back in both hands for the shot');
  }
});
