#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AnimationClip, Vector3 } from 'three';
import { heading, readGlb, tracksFor } from '../asset-motion-inventory.mjs';
import { atTimes, openSport } from '../review-natural-motion-playback.mjs';
import { footballBenchBank } from './football-bench.mjs';

const dir = new URL('../../public/assets/players/sequences/', import.meta.url);
const football = openSport('football');
const basketball = openSport('basketball');
const playerModel = { football: 'models/high.glb', basketball: 'models/player-high.glb' };
const floor = { football: 1.1448, basketball: -0.0166 };
const round = (n) => Number(n.toFixed(5));
const flat = (p) => [p.x, p.z];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const toward = (a, b) => Math.atan2(a[0] - b[0], a[1] - b[1]);
const writer = (name, data) => fs.writeFileSync(new URL(name, dir), data);
const format = (o) => JSON.stringify(o, null, 2) + '\n';
const ref = (bank, id) => 'football/body-' + bank + '/player/sequence_' + id;
const hoops = (bank, id) => 'basketball/' + bank + '/player/' + id;
const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const up = new Vector3(0, 1, 0);
const owned = new Map();
const used = new Map();

const authorSeat = await footballBenchBank();
writer('football-bench.glb', authorSeat.data);
const benchFile = '../sequences/football-bench.glb';
const benchBank = readGlb(new URL('football-bench.glb', dir));
for (const name of ['bench-sit', 'bench-rise']) {
  const source = benchBank.doc.animations.find((a) => a.name === name);
  const tracks = tracksFor(benchBank, source);
  const entry = {
    key: 'football/sequence/player/' + name,
    file: benchFile,
    seconds: authorSeat.duration,
    clip: name,
  };
  owned.set(entry.key, {
    entry,
    tracks,
    clip: new AnimationClip(
      name,
      authorSeat.duration,
      tracks.map((t) => t.track),
    ),
  });
}

function source(catalog, key, from, to) {
  const clip = owned.get(key) ?? catalog.clip(key);
  const close = Math.min(clip.clip.duration, to ?? clip.clip.duration);
  const start = Math.min(from ?? 0, close);
  assert(start <= close);
  const code = key + '|' + start + '|' + close;
  if (!used.has(code)) {
    const rig = catalog.model('player');
    const [first, last] = atTimes(clip, rig, [start, close]);
    used.set(code, {
      clip,
      grab: [round(start), round(close)],
      first,
      last,
      heading: heading(first) ?? 0,
    });
  }
  return used.get(code);
}

const drafts = {
  football: {
    idle: ref('13', '0014'),
    walk: ref('13', '0760'),
    jog: ref('13', '0016'),
    getup: ref('01', '0005'),
    celebrate: ref('13', '0250'),
    ready: ref('13', '0030'),
    center: ref('01', '0053'),
    quarterback: ref('02', '0356'),
    defensive: ref('13', '0093'),
    sit: 'football/sequence/player/bench-sit',
    rise: 'football/sequence/player/bench-rise',
  },
  basketball: {
    idle: hoops('common', '1BA9gh'),
    walk: hoops('passing', '4a7SSL'),
    jog: hoops('cutting', '3LG1A4'),
    celebrate: hoops('celebrations', 'yI6FS'),
    sit: hoops('bench', '4dDRQF'),
  },
};

function newActor(sport, id, team, position, facing = 0) {
  return {
    id,
    team,
    model: playerModel[sport],
    floorM: floor[sport],
    initial: { position, facing },
    segments: [],
    position,
    facing,
    clock: 0,
  };
}

function builder(sport) {
  const catalog = sport === 'football' ? football : basketball;
  const clips = drafts[sport];
  function add(actor, role, options = {}) {
    const key = clips[role] ?? role;
    const take = source(catalog, key, options.from, options.to);
    const [from, to] = take.grab;
    const [initial, final] = options.reverse ? [take.last, take.first] : [take.first, take.last];
    const seconds = round(options.seconds ?? to - from);
    assert(seconds > 0);
    const yaw = options.face ?? actor.facing;
    const mode = options.mode ?? 'hold';
    let end = options.target ?? actor.position;
    if (mode === 'native') {
      const shift = final.pelvis
        .clone()
        .sub(initial.pelvis)
        .applyAxisAngle(up, yaw - take.heading);
      end = [actor.position[0] + shift.x, actor.position[1] + shift.z];
    }
    const blend = actor.segments.length ? Math.min(options.blend ?? 0.19, seconds) : 0;
    actor.segments.push({
      cue: options.cue ?? role,
      key,
      file: take.clip.entry.file,
      clip: take.clip.entry.clip,
      clock: round(actor.clock),
      seconds,
      clipSeconds: [from, to],
      sourceFacing: round(take.heading),
      sourcePelvisXZ: flat(initial.pelvis).map(round),
      fromXZ: actor.position.map(round),
      toXZ: end.map(round),
      facingFrom: round(actor.facing),
      facingTo: round(actor.facing + angleDelta(actor.facing, yaw)),
      motion: mode,
      blendSeconds: round(blend),
      ...(options.loop ? { loop: true } : {}),
      ...(options.reverse ? { reverse: true } : {}),
      ...(options.rate ? { rate: options.rate } : {}),
    });
    actor.clock = round(actor.clock + seconds);
    actor.position = end;
    actor.facing = yaw;
  }
  function wait(actor, until, role = 'idle', face = actor.facing, cue = role) {
    if (until - actor.clock <= 0.001) return;
    add(actor, role, { seconds: until - actor.clock, face, cue, loop: true });
  }
  function move(
    actor,
    target,
    { role = 'jog', pace = sport === 'football' ? 2.2 : 2.33, cue = role, face } = {},
  ) {
    const span = distance(actor.position, target);
    if (span < 0.03) return;
    const duration = span / pace;
    const reference =
      role === 'walk' ? (sport === 'football' ? 2.25 : 2.5) : sport === 'football' ? 2.2 : 2.33;
    const newFacing = face ?? toward(actor.position, target);
    add(actor, role, {
      target,
      face: newFacing,
      seconds: duration,
      mode: 'path',
      loop: role !== 'walk' || sport === 'football',
      rate: Math.max(0.52, Math.min(1.28, pace / reference)),
      cue,
    });
  }
  return { add, wait, move };
}

function finish(id, sport, actors, cameras, beats, extras = {}) {
  const duration = Math.max(...actors.map((a) => a.clock));
  const present = actors.map(({ position, facing, clock, ...a }) => a);
  assert(beats.every((b) => b.seconds <= duration));
  return {
    id,
    sport,
    durationSeconds: round(duration),
    coordinateSystem: 'meters; Y up; a yaw of zero faces negative Z',
    actors: present,
    camera: cameras,
    beats,
    ...extras,
  };
}

const camera = (seconds, position, lookAt, fov = 40, cut = false) => ({
  seconds,
  position,
  lookAt,
  fov,
  ...(cut ? { cut: true } : {}),
});
const beat = (seconds, cue) => ({ seconds, cue });

function resetFootball() {
  const { add, wait, move } = builder('football');
  const attack = [
    ['wide-left', [-7.8, 0.55], [-3.2, 8.8], [-2.45, 6.7], 'idle'],
    ['slot-left', [-4.4, 0.73], [-2.35, 9.9], [-1.67, 7.75], 'idle'],
    ['left-tackle', [-1.61, 0.42], [-1.27, 10.5], [-1.47, 9.44], 'ready'],
    ['left-guard', [-0.81, 0.44], [-0.6, 11], [-0.55, 9.92], 'ready'],
    ['center', [0, 0.36], [0.15, 11.36], [0.46, 10.09], 'center'],
    ['right-guard', [0.81, 0.44], [0.92, 11], [1.46, 9.6], 'ready'],
    ['right-tackle', [1.62, 0.42], [1.97, 10.59], [2.16, 8.87], 'ready'],
    ['tight-end', [2.62, 0.48], [2.77, 10.17], [2.62, 7.95], 'ready'],
    ['wide-right', [7.5, 0.63], [4.3, 8.88], [2.33, 6.96], 'idle'],
    ['quarterback', [-0.18, 4.25], [-0.02, 4.1], [0.04, 7.38], 'quarterback'],
    ['back', [1.23, 5.54], [2.39, 4.82], [1.36, 6.21], 'idle'],
  ];
  const actors = attack.map(([id, slot, prior, gather, stance], i) => {
    const a = newActor('football', id, 'home', prior, 0);
    if (id === 'back') {
      add(a, 'getup', {
        from: 1.1,
        to: 3.9,
        seconds: 2.36,
        mode: 'native',
        face: 0,
        cue: 'recover-from-turf',
      });
    } else {
      wait(a, 0.28 + i * 0.075 + (id === 'tight-end' ? 0.29 : 0), 'idle', 0, 'whistle-settle');
    }
    if (id === 'tight-end')
      move(a, [3.17, 8.23], { role: 'walk', pace: 1.65, cue: 'return-to-huddle' });
    move(a, gather, { role: 'walk', pace: 1.65, cue: 'return-to-huddle' });
    wait(a, 4.6, 'idle', toward(gather, [0.08, 8.24]), 'huddle');
    // Perimeter players clear the huddle before the interior line takes its path.
    const release =
      id === 'wide-right'
        ? 5.6
        : i === 9
          ? 4.85
          : i === 10
            ? 4.64
            : i < 2 || i > 6
              ? 4.63
              : 5.02 + (i - 2) * 0.057;
    wait(a, release, 'idle', toward(gather, [0.08, 8.24]), 'huddle-listen');
    if (id === 'quarterback' || id === 'back') {
      const clear = id === 'quarterback' ? [-3.1, 5.14] : [3.78, 4.34];
      if (id === 'back')
        move(a, [1.46, 4.34], { role: 'jog', pace: 2.75, cue: 'clear-huddle-perimeter' });
      move(a, clear, {
        role: 'jog',
        pace: id === 'back' ? 2.75 : 2.1,
        cue: 'clear-huddle-perimeter',
      });
      wait(a, id === 'quarterback' ? 9.35 : 8.92, 'idle', 0, 'wait-for-line-to-clear');
      move(a, slot, { role: 'jog', pace: 2.22, cue: 'move-to-next-alignment' });
      wait(a, 11.45, stance, 0, 'next-play-ready');
      return a;
    }
    const open =
      id === 'wide-right'
        ? [4.55, 6.45]
        : [gather[0] + Math.sign(gather[0] || 1) * (i < 2 || i > 6 ? 0.56 : 0.05), gather[1] - 0.8];
    move(a, open, { role: 'walk', pace: 1.55, cue: 'break-huddle' });
    move(a, slot, { role: 'jog', pace: 2.34, cue: 'move-to-next-alignment' });
    wait(a, 11.45, stance, 0, 'next-play-ready');
    return a;
  });
  const defense = [
    [-1.47, -0.8],
    [-0.46, -0.85],
    [0.54, -0.87],
    [1.5, -0.83],
    [-3.06, -3.58],
    [0, -4.07],
    [3.02, -3.62],
    [-8.0, -3.25],
    [8.0, -3.25],
    [-5.3, -7.1],
    [5.3, -7.1],
  ];
  for (const [i, spot] of defense.entries()) {
    const side = i % 2 === 0 ? -1 : 1;
    const origin = [spot[0] + side * 0.14, spot[1] - 0.97 - (i % 3) * 0.31];
    const a = newActor('football', 'defender-' + (i + 1), 'away', origin, Math.PI);
    wait(a, 1.35 + (i % 4) * 0.36, 'idle', Math.PI, 'dead-ball-reset');
    move(a, spot, { role: 'walk', pace: 1.58, cue: 'reset-defense', face: Math.PI });
    wait(a, 11.45, i < 4 ? 'defensive' : 'idle', Math.PI, 'next-play-ready');
    actors.push(a);
  }
  return finish(
    'football-between-plays',
    'football',
    actors,
    [
      camera(0, [6.7, 4.4, 9.8], [0.4, 0.92, 5.5], 40),
      camera(3.95, [10.5, 9.3, 15.8], [0.5, 0.8, 7.0], 41),
      camera(5.3, [11.6, 11.3, 15.8], [0.4, 0.68, 5.5], 43),
      camera(8.8, [12.0, 13.2, 14.1], [0, 0.74, -0.6], 43),
      camera(11.45, [10.5, 12.3, 12.1], [0, 0.81, -0.5], 43),
    ],
    [
      beat(0, 'whistle'),
      beat(3.95, 'offense-huddles'),
      beat(4.63, 'break-huddle'),
      beat(10.9, 'next-play-alignment'),
    ],
    { layout: 'football-field', lineOfScrimmageZ: 0, nominalPlayers: [11, 11] },
  );
}

function bench(sport) {
  const { add, wait, move } = builder(sport);
  const a = newActor(sport, 'outgoing-player', 'home', [0, 4.25], 0);
  move(a, [0, 1.72], { role: 'jog', cue: 'jog-to-the-sideline' });
  move(a, [0, 0.92], { role: 'walk', pace: 1.5, cue: 'walk-into-bench-aisle' });
  for (const spot of [
    [0.22, 0.46],
    [0.69, 0.46],
    [0.95, 0.94],
  ])
    move(a, spot, { role: 'walk', pace: 1.17, cue: 'turn-in-front-of-seat' });
  add(a, 'idle', { seconds: 0.32, face: Math.PI, cue: 'settle-before-seat' });
  const dock = a.position.slice();
  if (sport === 'basketball') {
    add(a, 'sit', { from: 6.51, to: 7.7, seconds: 1.19, mode: 'native', cue: 'sit-at-bench' });
  } else {
    add(a, 'sit', { seconds: authorSeat.duration, mode: 'native', cue: 'sit-at-bench' });
  }
  const seated = a.position.slice();
  const seatedAt = a.clock;
  add(a, 'sit', {
    from: sport === 'football' ? authorSeat.duration : 7.7,
    to: sport === 'football' ? authorSeat.duration : 7.7,
    seconds: 1.33,
    cue: 'seated-hold',
  });
  if (sport === 'basketball') {
    add(a, 'sit', {
      from: 6.51,
      to: 7.7,
      seconds: 0.99,
      mode: 'native',
      reverse: true,
      cue: 'rise-from-bench',
    });
  } else add(a, 'rise', { seconds: authorSeat.duration, mode: 'native', cue: 'rise-from-bench' });
  const riseAt = a.clock;
  move(a, [1.78, 2.5], { role: 'walk', pace: 1.45, cue: 'return-to-sideline' });
  add(a, 'idle', { seconds: 0.48, cue: 'hold-at-sideline' });
  const seatHeightM = sport === 'football' ? authorSeat.placement.seatHeightM : 0.453;
  return finish(
    sport + '-bench-transition',
    sport,
    [a],
    [
      camera(0, [5.25, 2.7, 7.3], [0.38, 0.84, 2.2], 38),
      camera(2.48, [4.1, 2.38, 4.25], [0.59, 0.88, 1.0], 38),
      camera(seatedAt + 0.25, [3.3, 1.85, 3.6], [0.9, 0.82, 0.75], 37),
      camera(riseAt + 0.42, [4.35, 2.4, 5.35], [1.38, 1.0, 1.86], 38),
    ],
    [
      beat(0, 'jog-to-bench'),
      beat(seatedAt, 'seated'),
      beat(riseAt, 'standing'),
      beat(a.clock - 0.48, 'sideline-ready'),
    ],
    {
      layout: 'bench-aisle',
      bench: {
        positionXZ: [seated[0], round(seated[1] - 0.13)],
        heightM: seatHeightM,
        widthM: 1.15,
        depthM: 0.48,
        facing: Math.PI,
      },
      fit: {
        standingDockXZ: dock,
        seatedPelvisXZ: seated,
        ...(sport === 'football' ? { benchMotion: authorSeat.placement } : {}),
      },
    },
  );
}

function intro(sport) {
  const { add, wait, move } = builder(sport);
  const isFootball = sport === 'football';
  const count = isFootball ? 11 : 5;
  const spacing = isFootball ? 1.37 : 1.33;
  const laneSpacing = isFootball ? 1.38 : 1.35;
  const actors = [];
  for (const [side, team] of [
    [-1, 'home'],
    [1, 'away'],
  ]) {
    for (let i = 0; i < count; i++) {
      const row = i % 2;
      const depth = Math.floor(i / 2);
      const lineX = (i - (count - 1) / 2) * spacing * 0.7;
      const x = side * (isFootball ? 6.45 : 4.8) + (row - 0.5) * laneSpacing;
      const gateway = [x, isFootball ? 11.5 + depth * 1.36 : 8.0 + depth * 1.4];
      const a = newActor(sport, team + '-' + (i + 1), team, gateway, 0);
      wait(a, 0.18 + depth * 0.12 + row * 0.08, 'idle', 0, 'tunnel-hold');
      const march = [x, gateway[1] - (isFootball ? 5.8 : 4.4)];
      move(a, march, {
        role: 'jog',
        pace: isFootball ? 2.31 : 2.28,
        cue: 'team-entrance',
        face: 0,
      });
      const endpoint = [side * (isFootball ? 6.0 : 4.4) + lineX, -2.55 + depth * 0.075];
      const approach = [endpoint[0], endpoint[1] + 1.45 + row * 0.22];
      move(a, approach, { role: 'jog', pace: isFootball ? 2.1 : 2.06, cue: 'fan-into-lineup' });
      move(a, endpoint, { role: 'walk', pace: 1.32, cue: 'settle-in-lineup', face: 0 });
      const cueAt = a.clock + 0.2;
      if (i === 0 || i === 1) {
        wait(a, cueAt, 'idle', 0, 'captain-ready');
        add(a, 'celebrate', {
          from: 0,
          to: sport === 'football' ? 1.18 : 1.4,
          seconds: 1.18,
          face: 0,
          cue: 'captain-acknowledgment',
        });
      }
      // Later actors hold their lineup or finish their lane while the camera reveals both teams.
      wait(a, isFootball ? 11.3 : 8.75, 'idle', 0, 'lineup-reveal');
      actors.push(a);
    }
  }
  const end = Math.max(...actors.map((a) => a.clock));
  const wide = isFootball ? [17.6, 9.1, 10.3] : [12.5, 7.5, 8.2];
  return finish(
    sport + '-pregame-intro',
    sport,
    actors,
    [
      camera(
        0,
        [isFootball ? -9.3 : -6.3, 1.85, isFootball ? 7.9 : 5.7],
        [isFootball ? -6.26 : -4.95, 1.1, isFootball ? 12.8 : 9.4],
        41,
      ),
      camera(
        2.28,
        [isFootball ? -10.8 : -7.4, 2.5, isFootball ? 6.4 : 4.8],
        [isFootball ? -5.9 : -4.2, 1.24, isFootball ? 9.1 : 5.6],
        41,
      ),
      camera(
        2.38,
        [isFootball ? 10.5 : 7.7, 2.75, isFootball ? 6.4 : 4.3],
        [isFootball ? 6.25 : 4.45, 1.15, isFootball ? 9.7 : 6.0],
        41,
        true,
      ),
      camera(4.4, [isFootball ? 10.4 : 7.4, 4.2, 3.2], [isFootball ? 5.75 : 4.25, 1.04, 4.3], 42),
      camera(4.5, wide, [0.0, 1.0, 1.6], 43, true),
      camera(end, [wide[0] * 0.76, wide[1] + 1.35, wide[2] + 1.8], [0, 0.9, -1.5], 40),
    ],
    [
      beat(0, 'home-team-entrance'),
      beat(2.38, 'away-team-entrance'),
      beat(4.5, 'wide-reveal'),
      beat(end - 0.3, 'lineup-ready'),
    ],
    {
      layout: isFootball ? 'football-entrance' : 'basketball-entrance',
      nominalPlayers: [count, count],
    },
  );
}

const sequences = [
  resetFootball(),
  bench('football'),
  bench('basketball'),
  intro('football'),
  intro('basketball'),
];
const manifest = {
  sequences: sequences.map(({ id, sport, durationSeconds, actors }) => ({
    id,
    sport,
    durationSeconds,
    actors: actors.length,
    file: id + '.json',
  })),
};
for (const sequence of sequences) writer(sequence.id + '.json', format(sequence));
writer('catalog.json', format(manifest));
console.log(manifest);
