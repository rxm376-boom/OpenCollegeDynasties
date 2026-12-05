// The playbook's football: legal formations, a job for every player, and defenses that fit every
// gap and see every receiver.
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { load } = require('../scripts/football-test-build.cjs')();
const P = load('plays/index.js'),
  PB = load('playbook.js');

const OL = ['LT', 'LG', 'C', 'RG', 'RT'];

test('every formation is legal: eleven, one quarterback, seven on the line, strength to the right', () => {
  for (const f of P.FORMATIONS) {
    const spots = f.players.map((p) => p.spot);
    assert.equal(f.players.length, 11, f.id);
    assert.equal(new Set(spots).size, 11, f.id + ' spots are unique');
    assert.equal(f.players.filter((p) => p.position === 'QB').length, 1, f.id);
    assert.equal(f.players.filter((p) => p.onLine).length, 7, f.id + ' has seven on the line');
    // the line stands on the ball; everyone else is a full step off it (under center is behind it)
    for (const p of f.players)
      assert.ok(p.onLine ? p.at.x >= -0.8 : p.at.x <= -1, `${f.id} ${p.spot}`);
    for (const s of OL) assert.ok(f.players.find((p) => p.spot === s).onLine, f.id + ' ' + s);
    for (const [label, spot] of Object.entries(f.labels))
      assert.ok(spots.includes(spot), `${f.id} ${label}`);
    const right = f.players.filter(
        (p) => p.position !== 'OL' && p.position !== 'QB' && p.at.z > 3.2,
      ).length,
      left = f.players.filter(
        (p) => p.position !== 'OL' && p.position !== 'QB' && p.at.z < -3.2,
      ).length;
    assert.ok(right >= left, f.id + ' is drawn with its strength to the right');
  }
});

test('every play gives each player one job that fits his spot', () => {
  const QB = ['pass', 'rpo', 'hand', 'option', 'carry', 'sneak', 'kneel', 'spike'];
  for (const p of P.OFFENSE_PLAYS) {
    const spots = p.formation.players.map((x) => x.spot);
    assert.deepEqual(
      Object.keys(p.assignments).sort(),
      [...spots].sort(),
      p.id + ' assigns exactly its eleven',
    );
    for (const s of OL)
      assert.ok(['block', 'protect'].includes(p.assignments[s].do), `${p.id} ${s}`);
    assert.ok(QB.includes(p.assignments.QB.do), p.id + ' quarterback');
    const jobs = Object.values(p.assignments),
      qb = p.assignments.QB;
    if (qb.do === 'pass' || qb.do === 'rpo')
      for (const r of qb.reads)
        assert.equal(p.assignments[r]?.do, 'route', `${p.id} reads ${r}, who runs a route`);
    if (PB.playOf(p.id).kind === 'run')
      assert.ok(
        jobs.some((a) => ['carry', 'option', 'sneak'].includes(a.do)),
        p.id + ' has a ball carrier',
      );
    // the ball carrier on a handoff is a player in the formation
    if (qb.do === 'hand') assert.ok(spots.includes(qb.to), p.id);
  }
});

test('every defensive call fits every gap and the force on both sides, once each', () => {
  for (const c of P.DEFENSE_CALLS) {
    assert.equal(c.players.length, 11, c.id);
    assert.equal(new Set(c.players.map((p) => p.spot)).size, 11, c.id);
    if (c.structure === 'prevent') continue;
    const owners = new Map(),
      own = (gap, side, who) =>
        owners.set(gap + ':' + side, [...(owners.get(gap + ':' + side) ?? []), who]);
    for (const [s, a] of Object.entries(c.assignments)) {
      if (a.do === 'rush' && !a.drop) own(a.loop ?? a.gap, a.side, s);
      if (a.do === 'blitz') own(a.gap, a.side, s);
      if ((a.do === 'rush' || a.do === 'blitz') && a.contain && !a.drop) own('contain', a.side, s);
      if (a.fit) own(a.fit.gap, a.fit.side, s);
    }
    for (const side of ['strong', 'weak']) {
      for (const gap of ['A', 'B', 'C'])
        assert.equal(
          owners.get(gap + ':' + side)?.length,
          1,
          `${c.id} ${gap} ${side}: ${owners.get(gap + ':' + side)}`,
        );
      assert.ok(
        owners.has('force:' + side) || owners.has('contain:' + side),
        `${c.id} force ${side}`,
      );
      assert.ok((owners.get('force:' + side)?.length ?? 0) <= 1, `${c.id} one force ${side}`);
      // the force comes from his own side of the ball
      for (const s of owners.get('force:' + side) ?? [])
        assert.ok(
          c.players.find((p) => p.spot === s).at.z * (side === 'strong' ? 1 : -1) > -0.6,
          `${c.id} ${s} forces ${side} from across the ball`,
        );
    }
  }
});

test('every coverage accounts for every receiver it can face', () => {
  for (const c of P.DEFENSE_CALLS) {
    if (c.structure === 'goal-line') continue;
    const seen = new Set();
    for (const a of Object.values(c.assignments)) {
      if (a.do === 'man') a.on.forEach((l) => seen.add(l));
      if (a.do === 'zone')
        [...a.eyes, ...(a.match ?? []).map((m) => m.on)].forEach((l) => seen.add(l));
      if (a.do === 'rush' && a.drop) (a.eyes ?? []).forEach((l) => seen.add(l));
    }
    for (const l of ['S1', 'S2', 'S3', 'W1', 'W2', 'B'])
      assert.ok(seen.has(l), `${c.id} sees ${l}`);
  }
});

test('the defense lines up on the formation in front of it', () => {
  const trips = P.FORMATION['gun-trips'],
    call = P.DEFENSE_CALLS.find((c) => c.id === 'nickel-over--cover-1'),
    placed = P.alignAgainst(call, trips),
    z = (spot) => trips.players.find((p) => p.spot === spot).at.z;
  // the man over the widest receiver to each side stands over him
  for (const [corner, label] of [
    ['RC', 'S1'],
    ['LC', 'W1'],
  ])
    assert.ok(
      Math.abs(placed.find((p) => p.spot === corner).at.z - z(trips.labels[label])) < 1.5,
      corner,
    );
});

test('every kicking unit has eleven, and every system sheet runs and throws from each formation it lists', () => {
  for (const u of P.SPECIAL_UNITS) assert.equal(u.players.length, 11, u.id);
  for (const system of Object.keys(P.OFFENSE_SHEETS)) {
    const plays = PB.playsFor(system);
    assert.ok(plays.some((p) => p.kind === 'run') && plays.some((p) => p.kind === 'pass'), system);
    for (const f of P.OFFENSE_SHEETS[system].formations)
      assert.ok(
        plays.some((p) => p.formationId === f),
        `${system} calls plays from ${f}`,
      );
  }
  for (const system of Object.keys(P.DEFENSE_SHEETS)) {
    const calls = PB.callsFor(system);
    assert.ok(calls.some((c) => c.pressure) && calls.some((c) => !c.pressure), system);
  }
});
