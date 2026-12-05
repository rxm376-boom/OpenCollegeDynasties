// A reference athlete built from a sport's motion data alone: a stick-figure rig and one clip per
// move that fits the model and animation contract (lib/dynasty/live/clips.ts) exactly. It proves
// the clip check runs over every move the engine has and passes a library that fits, so the
// check's own tests can break one thing at a time and see it caught. It is never shipped.
const path = require('node:path');

module.exports = function reference(dir, sport) {
  const R = require(path.resolve(dir, 'live/run.js')),
    C = require(path.resolve(dir, 'live/clips.js'));
  const u = 1 / sport.unit,
    TICK = 1 / 60;
  const flip = ([f, y, r]) => [f, y, -r];
  const side3 = ([f, y, r], s) => [f, y, r * s];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const turn = ([f, y, r], a) => [
    f * Math.cos(a) - r * Math.sin(a),
    y,
    f * Math.sin(a) + r * Math.cos(a),
  ];
  const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);

  const moves = sport.moves,
    anchors = sport.anchors;
  const engineRoot = (def, t, s) => {
    const [f, r] = R.travelAt(def, t);
    return [f, def.kind === 'loop' ? 0 : R.liftAt(def, t, sport.gravity), r * s];
  };
  // where the ball sits: on the move's eased keyframe path, at the first keyframe before it; a
  // loop keeps it on its one keyframe all cycle
  const ballAt = (def, t) => {
    const keys = def.ball || [];
    if (!keys.length) return [0.3 * u, 1.1 * u, 0];
    if (def.kind === 'loop') return anchors[keys[0][1]].at;
    if (t <= keys[0][0]) return anchors[keys[0][1]].at;
    const i = keys.findIndex(([k]) => k > t);
    if (i < 0) return anchors[keys[keys.length - 1][1]].at;
    const [t0, a] = keys[i - 1],
      [t1, b] = keys[i];
    return mix(anchors[a].at, anchors[b].at, R.ease((t - t0) / (t1 - t0)));
  };
  // a foot on a moving loop: planted for half the cycle while the root runs over it, then up;
  // a blend space's sample runs at its own speed and heading
  const footAt = (def, t, lead, right) => {
    const T = def.ticks,
      step = (def.cycleSpeed || 0) * TICK,
      span = (step * T) / 2,
      phase = (((t + (lead ? 0 : T / 2)) % T) + T) % T,
      x0 = span / 2,
      a = def.angle || 0,
      at = (d, y) => [d * Math.cos(a), y, right + d * Math.sin(a)];
    if (!step) return [0, 0, right];
    if (phase <= T / 2) return at(x0 - step * phase, 0);
    return at(x0 - span + span * ((phase - T / 2) / (T / 2)), 0.08 * u);
  };
  // the legs and arms as two-bone chains: long bones, so the reference's strides stay in reach
  const HIP = 0.95 * u,
    THIGH = 1 * u,
    kneeOf = (foot, right) => {
      const hip = [0, HIP, right],
        rest = C.twoBone(hip, [0.2 * u, HIP - THIGH, right], [0, HIP - 2 * THIGH, right], foot, [
          2 * u,
          HIP,
          right,
        ]);
      return rest.mid;
    };

  const reachCount = Math.max(0, ...Object.values(moves).map((m) => (m.reach || []).length));
  const nodes = {
    root: '',
    pelvis: 'root',
    spine: 'pelvis',
    head: 'spine',
    'shoulder-l': 'spine',
    'shoulder-r': 'spine',
    'elbow-l': 'shoulder-l',
    'elbow-r': 'shoulder-r',
    'hand-l': 'elbow-l',
    'hand-r': 'elbow-r',
    'hip-l': 'pelvis',
    'hip-r': 'pelvis',
    'knee-l': 'hip-l',
    'knee-r': 'hip-r',
    'foot-l': 'knee-l',
    'foot-r': 'knee-r',
    'ball-left': 'hand-l',
    'ball-right': 'hand-r',
    'ball-both': 'spine',
  };
  for (let i = 0; i < reachCount; i++) nodes[`reach-${i}`] = 'spine';

  // each engaging move's contact point on itself and on its partner
  const engages = Object.entries(moves).filter(([, m]) => m.align);
  for (const [name] of engages) {
    nodes[`contact:${name}`] = 'spine';
    nodes[`contact:${name}/p`] = 'spine';
  }
  const contact = {},
    roles = {}; // move -> [{ pair, role: 'self' | 'partner' }]
  for (const [name, m] of engages) {
    const other = m.kind === 'pair' ? m.partner : name;
    contact[name] = { self: `contact:${name}`, partner: `contact:${name}/p` };
    if (m.kind !== 'pair') contact[name].against = name;
    (roles[name] ??= []).push({ pair: name, role: 'self' });
    (roles[other] ??= []).push({ pair: name, role: 'partner' });
  }
  // the meeting point of a pair on a tick, in the first player's frame, and its place in each
  const meeting = (pairName, t, s) => {
    const a = moves[pairName],
      b = a.kind === 'pair' ? moves[a.partner] : a,
      bs = b.sided ? s : 1,
      offset = side3(a.align.offset, s),
      facing = a.align.facing * s,
      tb = b.kind === 'loop' ? t % b.ticks : t,
      ra = engineRoot(a, t, s),
      rb = add(offset, turn(engineRoot(b, tb, bs), facing)),
      m = add(mix(ra, rb, 0.5), [0, 1 * u, 0]);
    return { self: sub(m, ra), partner: sub(turn(sub(m, offset), -facing), engineRoot(b, tb, bs)) };
  };

  function clipFor(name, def, s) {
    const node = (n, t) => {
      switch (n) {
        case 'root':
          return [0, 0, 0];
        case 'pelvis':
          return [0, 0.95 * u, 0];
        case 'spine':
          return [0, 1.45 * u, 0];
        case 'head':
          return [0, 1.75 * u, 0];
        case 'hand-l':
          return [0.35 * u, 1 * u, -0.3 * u];
        case 'hand-r':
          return [0.35 * u, 1 * u, 0.3 * u];
        case 'foot-l':
          return footAt(def, t, true, -0.15 * u);
        case 'foot-r':
          return footAt(def, t, false, 0.15 * u);
        case 'hip-l':
          return [0, HIP, -0.15 * u];
        case 'hip-r':
          return [0, HIP, 0.15 * u];
        case 'knee-l':
          return kneeOf(footAt(def, t, true, -0.15 * u), -0.15 * u);
        case 'knee-r':
          return kneeOf(footAt(def, t, false, 0.15 * u), 0.15 * u);
        case 'shoulder-l':
          return [0, 1.45 * u, -0.2 * u];
        case 'shoulder-r':
          return [0, 1.45 * u, 0.2 * u];
        case 'elbow-l':
          return [0.1 * u, 1.2 * u, -0.3 * u];
        case 'elbow-r':
          return [0.1 * u, 1.2 * u, 0.3 * u];
        case 'ball-left':
        case 'ball-right':
        case 'ball-both':
          return ballAt(def, t);
      }
      if (n.startsWith('reach-')) {
        const r = (def.reach || [])[+n.slice(6)];
        return r ? side3(r.at, s) : [0.3 * u, 1.2 * u, 0];
      }
      if (n.startsWith('contact:')) {
        const partner = n.endsWith('/p'),
          pair = n.slice(8).replace(/\/p$/, ''),
          role = (roles[name] || []).find((x) => x.pair === pair);
        if (!role) return [0.3 * u, 1 * u, 0];
        // a pair's partner meets it on the pair's own tick; an engaging loop is its own partner
        const where = meeting(pair, t, s);
        if (moves[pair].kind !== 'pair') return partner ? where.partner : where.self;
        return role.role === 'self' ? where.self : where.partner;
      }
      return [0, 1 * u, 0];
    };
    return {
      ticks: def.ticks,
      targets: Object.keys(nodes),
      root: (t) => ({ at: engineRoot(def, t, s), facing: 0 }),
      at: node,
    };
  }

  const clips = {},
    bindMoves = {},
    mirrorSafe = [];
  for (const [name, def] of Object.entries(moves)) {
    clips[name] = clipFor(name, def, 1);
    bindMoves[name] = { clips: [name] };
    if (!def.sided) continue;
    // a mirror would put an off-centre ball in the other hand: those get a left clip
    const offCentre = (def.ball || []).some(([, a]) => Math.abs(anchors[a].at[2]) > 1e-9);
    if (offCentre) {
      clips[`${name}:left`] = clipFor(name, def, -1);
      bindMoves[name].left = [`${name}:left`];
    } else mirrorSafe.push(name);
  }
  const hold = {};
  for (const [a, anchor] of Object.entries(anchors)) {
    const still = clipFor('idle', { kind: 'loop', ticks: 60, ball: [], root: 'stick' }, 1);
    clips[`hold:${a}`] = {
      ...still,
      at: (n, t) => (n.startsWith('ball-') ? anchor.at : still.at(n, t)),
    };
    hold[a] = `hold:${a}`;
  }

  // a blend space over the first plain moving loop: its slowest and fastest speeds straight on,
  // and a drift to his right at the fastest
  const spaces = {},
    [runName, runDef] = Object.entries(moves).find(
      ([, m]) => m.kind === 'loop' && m.cycleSpeed && !m.align && !m.sided,
    );
  const sample = (speed, angle) => {
    const name = `space:${speed.toFixed(3)}:${angle.toFixed(2)}`;
    clips[name] = clipFor(
      name,
      { kind: 'loop', ticks: runDef.ticks, cycleSpeed: speed, angle, root: 'stick' },
      1,
    );
    return { clip: name, speed, angle };
  };
  spaces.run = {
    moves: [runName],
    samples: [
      sample(runDef.cycleSpeed * runDef.rates[0], 0),
      sample(runDef.cycleSpeed * runDef.rates[1], 0),
      sample(runDef.cycleSpeed * runDef.rates[1], Math.PI / 2),
    ],
  };

  const joints = ['pelvis', 'spine', 'head', 'hand-l', 'hand-r', 'foot-l', 'foot-r'];
  const lib = {
    rig: {
      nodes,
      skins: [
        {
          mesh: 'body',
          joints,
          indices: joints.flatMap((_, i) => [i, 0, 0, 0]),
          weights: joints.flatMap(() => [1, 0, 0, 0]),
        },
      ],
    },
    clips,
  };
  const ball = {};
  for (const [a, anchor] of Object.entries(anchors))
    ball[a] = anchor.hand === 'both' ? 'ball-both' : `ball-${anchor.hand}`;
  const binding = {
    root: 'root',
    pelvis: 'pelvis',
    head: 'head',
    spine: 'spine',
    feet: ['foot-l', 'foot-r'],
    hands: ['hand-l', 'hand-r'],
    ball,
    reach: Object.fromEntries(
      Object.entries(moves)
        .filter(([, m]) => m.reach && m.reach.length)
        .map(([n, m]) => [n, m.reach.map((_, i) => `reach-${i}`)]),
    ),
    contact,
    body: [
      { from: 'pelvis', to: 'spine', radius: 0.1 * u },
      { from: 'spine', to: 'head', radius: 0.08 * u },
    ],
    limbs: ['hand-l', 'hand-r', 'foot-l', 'foot-r'],
    mirror: {
      'hand-l': 'hand-r',
      'hand-r': 'hand-l',
      'foot-l': 'foot-r',
      'foot-r': 'foot-l',
      'ball-left': 'ball-right',
      'ball-right': 'ball-left',
      'hip-l': 'hip-r',
      'hip-r': 'hip-l',
      'knee-l': 'knee-r',
      'knee-r': 'knee-l',
      'shoulder-l': 'shoulder-r',
      'shoulder-r': 'shoulder-l',
      'elbow-l': 'elbow-r',
      'elbow-r': 'elbow-l',
    },
    mirrorSafe,
    moves: bindMoves,
    hold,
    spaces,
    chains: {
      legs: [
        ['hip-l', 'knee-l', 'foot-l'],
        ['hip-r', 'knee-r', 'foot-r'],
      ],
      arms: [
        ['shoulder-l', 'elbow-l', 'hand-l'],
        ['shoulder-r', 'elbow-r', 'hand-r'],
      ],
    },
  };
  return { binding, lib, flip };
};
