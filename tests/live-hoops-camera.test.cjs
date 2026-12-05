const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dir = require('./dynasty-build.cjs')();
const { CAMERAS, HoopsCamera, defaultSettings } = require(
  path.resolve(dir, 'live/hoops-camera.js'),
);
const { HoopsShow, freeThrowPose, fitFreeThrowPose } = require(
  path.resolve(dir, 'live/hoops-show.js'),
);
const { COURT, FT_LINE, HOOP_X, RIM_HEIGHT } = require(path.resolve(dir, 'live/hoops.js'));
const { PoseBlend, lerp3, project } = require(path.resolve(dir, 'live/view-camera.js'));

const ASPECTS = [16 / 9, 21 / 9, 9 / 16];
const point = (x, y, z) => ({ x, y, z });
const ball = (x, y, z, state, by = -1) => ({
  ...point(x, y, z),
  state,
  controller: by,
  holder: by,
  anchor: null,
  vx: 0,
  vy: 0,
  vz: 0,
  segment: 0,
});
const frame = (side = 1) => ({
  tick: 1,
  period: 1,
  clock: 77,
  shotClock: 18,
  score: { Home: 15, Away: 14 },
  teamFouls: { Home: 3, Away: 4 },
  possession: 'Home',
  control: 'Home',
  shooting: '',
  shooter: -1,
  phase: 'live',
  attack: { Home: side, Away: -side },
  players: Array.from({ length: 10 }, (_, slot) => ({
    ...point((2 + (slot % 5) * 2) * side, 0, ((slot % 5) - 2) * 2.4),
    slot,
    vx: 0,
    vy: 0,
    vz: 0,
    move: 'idle',
  })),
  officials: [],
  calls: {},
  inbound: null,
  meter: null,
  ball: ball(2 * side, 1.1, -4.8, 'held', 0),
});

function visible(pose, anchors, aspect, message) {
  for (const anchor of anchors) {
    const p = project(pose.pos, pose.look, pose.fov, aspect, anchor);
    assert.ok(
      p.front && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1,
      `${message}. Subject [${anchor}] projects to ${p.x.toFixed(2)}, ${p.y.toFixed(2)} ${p.front ? 'in front' : 'behind'}`,
    );
  }
}

const core = (subject, y = subject.y) => [subject.x, y, subject.z];

test('Low Sideline travels along the floor below Broadcast and can face either sideline', () => {
  for (const reverse of [false, true]) {
    const f = frame();
    const view = { frame: f, me: 1, team: 'Home', aspect: 16 / 9 };
    const broadcast = new HoopsCamera(defaultSettings('broadcast')).update(view, 1 / 60);
    const camera = new HoopsCamera({ ...defaultSettings('sideline'), reverse });
    const start = camera.update(view, 1 / 60);
    assert.ok(start.pos[1] < broadcast.pos[1] - 3);
    assert.equal(Math.sign(start.pos[2]), reverse ? -1 : 1);
    Object.assign(f.ball, point(11, 1.1, 3.5));
    Object.assign(f.players[0], point(11, 0, 3.5));
    for (let n = 0; n < 60; n++) camera.update(view, 1 / 60);
    const end = camera.update(view, 1 / 60);
    assert.ok(end.pos[0] > start.pos[0] + 2);
    assert.equal(end.pos[1], start.pos[1]);
    visible(end, [core(f.ball), core(f.players[1], 1.4)], view.aspect, 'Low Sideline');
  }
});

test('sideline cameras pan with a drive and keep the near corner and attacking basket in view', () => {
  for (const preset of ['broadcast', 'sideline']) {
    for (const reverse of [false, true]) {
      const f = frame();
      const side = reverse ? -1 : 1;
      const view = { frame: f, me: 0, team: 'Home', aspect: 16 / 9 };
      const camera = new HoopsCamera({ ...defaultSettings(preset), reverse });
      const drive = f.players[0];
      const corner = f.players[4];
      const rim = [HOOP_X, RIM_HEIGHT, 0];
      Object.assign(corner, point(HOOP_X, 0, (COURT.h / 2 - 0.55) * side));
      for (let n = 0; n <= 180; n++) {
        f.tick++;
        const x = -6 + Math.min(n * 0.1, 15);
        Object.assign(drive, point(x, 0, side * 3), { vx: n < 150 ? 6 : 0 });
        f.ball = ball(x + 0.25, 0.7, drive.z + (n % 2 ? 0.45 : -0.45), 'dribble', 0);
        const pose = camera.update(view, 1 / 60);
        visible(pose, [core(f.ball), core(drive, 1.6)], view.aspect, preset);
        if (x > 0) {
          visible(pose, [rim, core(corner, 0.15), core(corner, 1.8)], view.aspect, preset);
          assert.ok(
            Math.abs(pose.pos[0] - pose.look[0]) < 3,
            `${preset} stays roughly square to the sideline during a drive`,
          );
        }
      }
    }
  }
});

test('an unusually long pass does not leave a sideline camera zoomed out', () => {
  const f = frame();
  const view = { frame: f, me: -1, team: 'Home', aspect: 16 / 9 };
  const camera = new HoopsCamera(defaultSettings('sideline'));
  f.ball = ball(6, 1.25, 6.7, 'held', 0);
  Object.assign(f.players[0], point(6, 0, 6.7));
  const update = () => {
    f.tick++;
    return camera.update(view, 1 / 60);
  };
  const held = f.ball;
  const settled = update();
  f.ball = { ...ball(held.x, held.y, held.z, 'pass'), vx: -20, landX: -12, landZ: 6.8 };
  const wide = update();
  visible(wide, [core(f.ball), [-12, 1.35, 6.8]], view.aspect, 'long pass');
  assert.ok(wide.fov > settled.fov + 12);
  f.ball = held;
  for (let n = 0; n < 48; n++) update();
  assert.ok(update().fov < settled.fov + 3);
});

test('all live camera presets frame setup, pass flight, shot arc and a loose ball across aspect ratios', () => {
  for (const preset of CAMERAS) {
    for (const aspect of ASPECTS) {
      const camera = new HoopsCamera(defaultSettings(preset));
      const f = frame();
      let last;
      const update = () => {
        f.tick++;
        const pose = camera.update({ frame: f, me: 1, team: 'Home', aspect }, 1 / 60);
        if (last) {
          const step = Math.hypot(...pose.pos.map((x, i) => x - last[i]));
          assert.ok(step < 0.6, `${preset} <= 0.6 m per frame, got ${step.toFixed(2)}`);
        }
        last = pose.pos;
        return pose;
      };
      f.phase = 'set';
      f.inbound = { by: 0, count: 1 };
      Object.assign(f.players[0], point(-5, 0, 7.9));
      Object.assign(f.players[1], point(4.5, 0, -2.8));
      f.ball = ball(-5, 1.3, 7.9, 'held', 0);
      const inbound = update();
      assert.equal(camera.framing, 'inbound');
      visible(inbound, [core(f.ball), core(f.players[1], 1.4)], aspect, `${preset} inbound`);
      f.action = {
        kind: 'pass',
        phase: 'windup',
        start: f.tick,
        by: 0,
        to: 1,
        source: [-5, 1.3, 7.9],
        target: [4.5, 1.3, -2.8],
        at: f.tick,
      };
      for (let n = 0; n < 18; n++) {
        const windup = update();
        assert.equal(camera.framing, 'pass');
        visible(windup, [core(f.ball), f.action.target], aspect, `${preset} pass windup`);
      }
      f.phase = 'live';
      f.inbound = null;
      f.action.phase = 'flight';
      f.action.at = f.tick;
      f.action.arrive = f.tick + 36;
      for (let n = 0; n <= 36; n++) {
        const i = n / 36;
        f.ball = {
          ...ball(-5 + 9.5 * i, 1.3 + 4.5 * i * (1 - i), 7.9 - 10.7 * i, 'pass'),
          vx: 15.8,
          vz: -17.8,
          vy: 7.5 - 15 * i,
          landX: 4.5,
          landZ: -2.8,
        };
        visible(update(), [core(f.ball), f.action.target], aspect, `${preset} pass flight`);
      }
      f.action = { kind: 'catch', phase: 'secure', by: 1, to: -1, at: f.tick };
      f.ball = ball(4.5, 1.25, -2.8, 'held', 1);
      visible(
        update(),
        [core(f.ball), core(f.players[1], 1.85)],
        aspect,
        `${preset} secured catch`,
      );
      assert.equal(camera.framing, 'pass');
      f.action = {
        kind: 'shot',
        phase: 'windup',
        start: f.tick,
        by: 1,
        to: -1,
        source: [4.5, 1.3, -2.8],
        target: [HOOP_X, RIM_HEIGHT, 0],
      };
      f.ball = ball(4.5, 1.35, -2.8, 'held', 1);
      visible(update(), [core(f.ball), f.action.target], aspect, `${preset} shot gather`);
      assert.equal(camera.framing, 'shot');
      f.action.phase = 'flight';
      f.shooting = 'Home';
      f.shooter = 1;
      f.control = '';
      for (let n = 0; n <= 40; n++) {
        const i = n / 40;
        f.ball = {
          ...ball(
            4.5 + (HOOP_X - 4.5) * i,
            1.35 + 1.7 * i + 11 * i * (1 - i),
            -2.8 * (1 - i),
            'shot',
          ),
          vx: 12,
          vz: 4.2,
          vy: 19 - 32 * i,
        };
        visible(
          update(),
          [core(f.ball), f.action.target, core(f.players[1], 0.15)],
          aspect,
          `${preset} shot flight`,
        );
      }
      f.action = undefined;
      f.shooting = '';
      f.shooter = -1;
      f.ball = { ...ball(3.9, 0.22, -5.7, 'loose'), vx: -7, vz: -3 };
      const loose = update();
      assert.equal(camera.framing, 'loose');
      visible(loose, [core(f.ball), core(f.players[1], 1.4)], aspect, `${preset} loose ball`);
    }
  }
});

test('free throw setup, flight and transition retain the shooter and rim for every preset', () => {
  for (const preset of CAMERAS) {
    for (const side of [-1, 1]) {
      for (const aspect of ASPECTS) {
        for (const mine of [true, false]) {
          const f = frame(side);
          const settings = defaultSettings(preset);
          settings.reverse = side < 0;
          f.phase = 'free-throw';
          const x = side * (COURT.w / 2 - FT_LINE);
          const rim = [side * HOOP_X, RIM_HEIGHT, 0];
          Object.assign(f.players[0], point(x, 0, 0));
          f.ball = ball(x, 1.3, 0, 'held', 0);
          const ready = freeThrowPose(f, mine, aspect, settings);
          assert.ok(ready);
          const shooter = [x, 0.15, 0];
          visible(ready, [shooter, core(f.ball), rim], aspect, `${preset} free throw ready`);
          f.shooter = 0;
          f.shooting = 'Home';
          f.ball = { ...ball((x + rim[0]) / 2, 4.7, 0, 'shot'), vx: side * 5 };
          const air = freeThrowPose(f, mine, aspect, settings);
          assert.deepEqual(air.pos, ready.pos);
          assert.deepEqual(air.look, ready.look);
          visible(air, [shooter, core(f.ball), rim], aspect, `${preset} free throw flight`);
          const blend = new PoseBlend();
          blend.update(
            { pos: [side * -4, 9, 16], look: [side * 8, 1, 0], fov: 35 },
            'play',
            1 / 60,
          );
          const mid = fitFreeThrowPose(blend.update(air, 'free-throw', 1 / 60), f, aspect);
          visible(mid, [shooter, core(f.ball), rim], aspect, `${preset} free throw transition`);
          f.ball.state = 'rim';
          assert.equal(freeThrowPose(f, mine, aspect, settings), null);
        }
      }
    }
  }
});

test('a replay shares its elapsed frame cursor with the film camera and keeps the highlight in frame', () => {
  const show = new HoopsShow(['Home', 'Away']);
  for (let n = 0; n < 180; n++) {
    const f = frame();
    f.tick = n;
    const x = 8 + Math.min(3.9, n * 0.055);
    Object.assign(f.players[0], point(x, 0, -1.1));
    f.shooter = 0;
    f.shooting = 'Home';
    f.ball = ball(Math.min(HOOP_X, x + 0.55), Math.min(4.2, 1.2 + n * 0.045), -0.52, 'shot');
    show.record(f, n === 80 ? [{ t: 'dunk', by: 0 }] : []);
  }
  show.deadBall();
  const clip = show.now().clip;
  assert.equal(clip.kind, 'replay');
  assert.ok(clip.at(0) < clip.at(clip.seconds));
  assert.equal(clip.at(-1), clip.at(0));
  assert.equal(clip.at(clip.seconds + 1), clip.at(clip.seconds));
  for (const aspect of ASPECTS) {
    for (let s = 0; s <= 12; s++) {
      const t = (clip.seconds * s) / 12;
      const index = clip.at(t);
      const i = Math.floor(index),
        alpha = index - i;
      const f = clip.frames[i],
        g = clip.frames[Math.min(i + 1, clip.frames.length - 1)];
      const explicit = clip.pose(t, aspect, index);
      assert.deepEqual(explicit, clip.pose(t, aspect));
      visible(
        explicit,
        [
          lerp3(core(f.ball), core(g.ball), alpha),
          lerp3(core(f.players[0], 1.45), core(g.players[0], 1.45), alpha),
          [HOOP_X, RIM_HEIGHT, 0],
        ],
        aspect,
        'replay',
      );
    }
  }
});
