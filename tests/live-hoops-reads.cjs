// Every basketball read that pictures something the play then does, held against what the play
// really did, over the whole game's book (tests/live-hoops-book.cjs). Spot reads against where
// the man or the ball really got to, time reads against when it really happened, chance reads
// against how often it really did. A read kind off past its margin fails the game: its counts,
// its mean miss, its spread and its worst ticks are listed for every kind, failing or not.
//
// The reads, what each pictures, and where its picture holds:
// - `flightSeen(p, T)`: the ball in the air at tick T as his eyes have it. Held against the ball
//   then, while it is still on the flight he read.
// - `landSeen(p)`: where the ball in the air comes down. Held against where it first gets down
//   to the floor on that flight.
// - `dribbleAhead(h, n, vx, vz)`, `heldBallAhead(h, n)`: the ball `n` ticks on with the man going
//   on as he is. Held while he does: the same man has it, the same move, the same steer, and
//   the way the read had him going is the way he was going (a reader's late eye apart).
// - `carried(m, lag, t)`: where a man is `t` from now going on as he is, up to his reaction.
//   Held up to `lag`, while his move and his steer stay the same.
// - `throwFrom(p, windup)`: where he stands as his throw leaves his hands. Held against where he
//   stood as it did, on the throw he started on that tick.
// - `releaseOf(p, move)`: where and when the shot leaves his hands. Held against the shot he
//   started with that move on that tick: the ball where it was let go, and when.
// - `finishWay(p)`: where and when he starts the finish he goes up with. Held against where he
//   stood and the tick he started it, read by the last read of him from a step before it.
// - `missNow()`: where and when the miss comes down to the hands. Held against where and when
//   the first man got his hands on it, on a miss nobody touched first.
// - `boardSpot(p)`, `caromFor(p)`: where and when he gets his hands on a ball nobody has. Held
//   against where and when he did, for the man who got it, on the flight he read.
// - `looseFirst(team)`: the first tick a man of `team` gets his hands on the loose ball. Held
//   against the tick one did, when one did, while it stayed loose.
// - `firstTo(...)`: whether his team gets to a loose ball first. Held against the team that did.
// - `goUpAt(p, y)`: the ticks from his jump's start to his hands as high as `y`. Held against his
//   hands in the jump for a pass he called and started (catch-high), and whether they got there.
// - `catcherNow(to)`: the man a pass is thrown to as the defense reads him, the tick he takes it
//   and where he is then. Held against his catch, nobody's hands on it first.
// - `passReadFor(p)`: the man a pass is going to as a defender reads it. Held against the man it
//   was thrown to.
// - `boardReady(p, move)`: a move after a ball nobody has, started now, has it in its hands.
//   Held against whether his hands got it in that move, nobody's first.
// - `committed(o)`: how long till a man is out of a move he can't leave. Held against the tick
//   his move ended.
// - `getByChance(p, man)`, read as a drive starts: the chance he gets by his man. Held against
//   whether he did on that drive.
// - `helpChance(p, man)`, read as a drive starts: the chance help gets in front of him first.
//   Held against whether another of theirs did.
// - `risesAt(p, d)`, `outOfReach(p, d)`, read as the shot goes up: each man's call at it (up,
//   down with his hands up, with his own man, no call). Held against the call he made.
// - `reachOdds(d, m)`: where the ball is when his hand gets there, and how often it gets it.
//   Held against the ball then and the reaches he made.
// - `setWhenMet(p, o, x, z)`: whether a help man is there set when the driver gets to him. Held
//   against whether he was standing there when they met.
// - `flyOf(move, l, to, by)`: seconds from starting a pass to the ball at a man standing that far
//   off. Held against the pass he started on that tick to a man standing there, to his catch.
// - The shot's own read as it goes (the shot event): its make, its block and the contest on it.
//   Held against the made shots, the blocks and the contest it really had.
// - The pass's own read as it goes (the pass event): where it meets the man, how long it flies,
//   how likely it is picked off and how likely it doesn't get to him clean. Held against where
//   and when he took it and what came of it.
const fs = require('node:fs'),
  zlib = require('node:zlib'),
  readline = require('node:readline');

const HZ = 60;
/** A read made on a tick sees the floor as the tick before left it (the tick counts on first,
 *  then the men move, run.ts step): its "now". */
const OFF = -1;
/** A spot read whose mean miss along the way, across it or up, is past this fails, metres.
 *  @rule: a ball's width and a hand: the miss a man feels on a catch or a reach */
const SPOT_MARGIN = 0.3;
/** A time read whose mean miss is past this fails, seconds. @rule: under a reaction */
const TIME_MARGIN = 0.1;
/** A chance read whose rate is off the real rate by more than this fails. @rule: one in ten */
const RATE_MARGIN = 0.1;
/** And only when its miss is this many standard errors out (the trips' own spread), so the dice
 *  and a man's read error (his IQ's margin) don't fail it. @rule */
const SURE = 3;
/** Trips a read kind needs before it can fail. @rule */
const LEAST = 8;
/** How far ahead a read is followed, ticks. @rule: a long loose ball */
const AHEAD = 6 * HZ;

// the book's man row (live-hoops-book.cjs man)
const MX = 1,
  MZ = 2,
  MVX = 4,
  MVZ = 5,
  MMOVE = 7,
  MCUR = 8,
  MTOW = 9,
  MRISE = 19,
  MON = 20,
  MFRONT = 31,
  MHANDS = 32;

const slotOf = (v) => (typeof v === 'string' && v[0] === '#' ? Number(v.slice(1)) : -1);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** A kind's tally: each sample's miss by its trip, so the spread is the trips' own. */
function tally(unit) {
  return { unit, n: 0, trips: new Map(), worst: [], sq: 0, read: 0, real: 0 };
}
function add(t, trip, miss, ex, read = 0, real = 0) {
  if (!Number.isFinite(miss)) return;
  t.n++;
  t.sq += miss * miss;
  t.read += read;
  t.real += real;
  const row = t.trips.get(trip) ?? [0, 0];
  row[0] += miss;
  row[1]++;
  t.trips.set(trip, row);
  t.worst.push([Math.abs(miss), ex]);
  if (t.worst.length > 64) {
    t.worst.sort((a, b) => b[0] - a[0]);
    t.worst.length = 8;
  }
}
/** The mean miss and its standard error over the trips (each trip's own mean, weighed alike). */
function summary(t) {
  const means = [...t.trips.values()].map(([s, n]) => s / n),
    m = means.reduce((a, b) => a + b, 0) / (means.length || 1),
    v = means.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, means.length - 1),
    se = Math.sqrt(v / Math.max(1, means.length)),
    margin = t.unit === 'm' ? SPOT_MARGIN : t.unit === 's' ? TIME_MARGIN : RATE_MARGIN;
  t.worst.sort((a, b) => b[0] - a[0]);
  return {
    unit: t.unit,
    n: t.n,
    trips: means.length,
    miss: m,
    se,
    rms: Math.sqrt(t.sq / (t.n || 1)),
    ...(t.unit === 'rate' ? { readRate: t.read / (t.n || 1), realRate: t.real / (t.n || 1) } : {}),
    fails: means.length >= LEAST && Math.abs(m) > margin && Math.abs(m) > SURE * se,
    worst: t.worst.slice(0, 5).map((w) => w[1]),
  };
}

/** Streams the book's lines (gzip pieces one after another). */
async function lines(file, each) {
  const r = readline.createInterface({
    input: fs.createReadStream(file).pipe(zlib.createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const l of r) if (l) each(JSON.parse(l));
}

/**
 * Reads the book at `file` and holds every read in it against the play. `hoopX`: how far each
 * rim is from the half line (H.HOOP_X); `rimRange` is the range where the engine picks a rim
 * finish (H.AT_RIM). `guardAngle` and `guardDrift` are the referee's set (engine GUARD_ANGLE,
 * GUARD_DRIFT). Returns every kind's summary and the kinds that fail.
 */
async function readCheck(file, { hoopX, rimRange, guardAngle, guardDrift }) {
  // ---- first pass: the floor every tick, and every event ----
  const T0 = { k: -1 },
    cols = { x: [], z: [], vx: [], vz: [], f: [] },
    move = [],
    cur = [],
    tow = [],
    onShot = new Map(),
    front = new Map(),
    rise = new Map(),
    hands = new Map(),
    recv = [],
    ball = [],
    phase = [],
    poss = [],
    events = [],
    names = [],
    sizes = [];
  let n = 0;
  await lines(file, (j) => {
    if (T0.k < 0) T0.k = j.k;
    const i = j.k - T0.k;
    n = i + 1;
    if (j.n) names[i] = j.n;
    if (j.zs) sizes[i] = j.zs;
    for (const m of j.m) {
      const s = m[0];
      cols.x[i * 10 + s] = m[MX];
      cols.z[i * 10 + s] = m[MZ];
      cols.vx[i * 10 + s] = m[MVX];
      cols.vz[i * 10 + s] = m[MVZ];
      cols.f[i * 10 + s] = m[6];
      move[i * 10 + s] = m[MMOVE];
      cur[i * 10 + s] = m[MCUR];
      tow[i * 10 + s] = m[MTOW] ? m[MTOW].join(',') : '';
      if (m[MON]) onShot.set(i * 10 + s, m[MON]);
      if (m[MFRONT]) front.set(i * 10 + s, m[MFRONT]);
      if (m[MRISE]) rise.set(i * 10 + s, m[MRISE]);
      if (m[MHANDS]) hands.set(i * 10 + s, m[MHANDS]);
    }
    recv[i] = j.r;
    ball[i] = j.b;
    phase[i] = j.ph;
    poss[i] = j.o;
    if (j.ev?.length) for (const e of j.ev) events.push({ ...e, i });
  });
  const X = Float32Array.from(cols.x),
    Z = Float32Array.from(cols.z),
    VX = Float32Array.from(cols.vx),
    VZ = Float32Array.from(cols.vz);
  const FACE = Float32Array.from(cols.f);
  cols.x = cols.z = cols.vx = cols.vz = cols.f = null;
  // (each slot's team, by the names the book gives and the side with the ball)
  const teamOf = new Array(10).fill('');
  {
    const teams = [...new Set(poss.filter(Boolean))];
    const first = names.find(Boolean) ?? [];
    for (let s = 0; s < 10; s++) {
      const id = String(first[s] ?? '').toLowerCase();
      teamOf[s] = teams.find((t) => id.includes(t.toLowerCase().replace(/[^a-z0-9]+/g, '-'))) ?? '';
    }
  }
  const at = (i, s) => [X[i * 10 + s], Z[i * 10 + s]];
  const bAt = (i) => ball[i];
  // (each man's body on a tick: the last sizes the book gave by then, [radius, arm])
  const sizeTicks = Object.keys(sizes).map(Number);
  const sizeAt = (i, s) => {
    let best = -1;
    for (const t of sizeTicks) if (t <= i && t > best) best = t;
    return best >= 0 ? sizes[best][s] : null;
  };
  // (a trip: each change of the side with the ball counts on, for the spread)
  const trip = new Int32Array(n);
  for (let i = 1, t = 0; i < n; i++) {
    if (poss[i] !== poss[i - 1]) t++;
    trip[i] = t;
  }
  const BSEG = 9,
    BC = 7;
  // (the line the ball first gets into hands after `i`: its controller then)
  const nextControl = (i, to = i + AHEAD) => {
    for (let k = i + 1; k < Math.min(n, to); k++) if (ball[k][BC] >= 0) return k;
    return -1;
  };
  const sameFlight = (a, b) => {
    if (b >= n || a < 0) return false;
    const seg = ball[a][BSEG];
    for (let k = a; k <= b; k++)
      if (ball[k][BSEG] !== seg || ball[k][BC] >= 0 || ball[k][6] === 'dead') return false;
    return true;
  };
  // (whether a man goes on as he was from line a through line b: same move, same steer)
  const goesOn = (s, a, b) => {
    if (b >= n) return false;
    const m = move[a * 10 + s],
      w = tow[a * 10 + s];
    for (let k = a + 1; k <= b; k++)
      if (move[k * 10 + s] !== m || tow[k * 10 + s] !== w || phase[k] !== 'live') return false;
    return true;
  };

  // (the first hands on the ball after line `i`: a board, a loose ball scooped, a catch, a
  // steal, a block or a tip)
  const HANDS = new Set(['rebound', 'recover', 'caught', 'steal', 'block', 'tip']);
  const firstHands = (i) => {
    const e = events.find((x) => x.i > i && x.i < i + AHEAD && HANDS.has(x.t));
    if (!e) return null;
    // (none once the ball is dead: a make, or out of bounds)
    for (let k = i; k < e.i; k++) if (ball[k][6] === 'dead') return null;
    return e;
  };
  // (whether man `s` started `mv` on line `i`: in it then, not on the line before)
  const startsOn = (s, mv, i) =>
    i > 0 && i < n && move[i * 10 + s] === mv && move[(i - 1) * 10 + s] !== mv;
  // events by kind
  const by = {};
  for (const e of events) (by[e.t] ??= []).push(e);
  const evAt = (t, i) => (by[t] ?? []).filter((e) => e.i === i);

  const kinds = {};
  const K = (name, unit) => (kinds[name] ??= tally(unit));
  // a spot read: along the real way the thing went from now (more: the read has it farther on),
  // across it on the side that way bends to from the way it was going (more: the read has it
  // turning farther than it did, less: it misses the turn), and up; a thing that went nowhere,
  // its miss on the floor's own two ways, signed (`still x`, `still z`: a read with no lean either
  // way misses as much one way as the other, however far each miss is)
  const spot = (name, tr, px, pz, rx, rz, ax, az, ex, py, ry, avx = 0, avz = 0) => {
    const wx = rx - ax,
      wz = rz - az,
      wl = Math.hypot(wx, wz),
      dx = px - rx,
      dz = pz - rz,
      e2 = { ...ex, real: [rx, rz] };
    if (wl < 0.25) {
      add(K(name + ' (still x)', 'm'), tr, dx, e2);
      add(K(name + ' (still z)', 'm'), tr, dz, e2);
    } else {
      const ux = wx / wl,
        uz = wz / wl;
      add(K(name + ' (along)', 'm'), tr, dx * ux + dz * uz, e2);
      if (Math.hypot(avx, avz) > 1) {
        const turn = avx * wz - avz * wx,
          nx = turn >= 0 ? -uz : uz,
          nz = turn >= 0 ? ux : -ux;
        add(K(name + ' (across)', 'm'), tr, dx * nx + dz * nz, e2);
      }
    }
    if (num(py) && num(ry)) add(K(name + ' (up)', 'm'), tr, py - ry, e2);
  };
  const vOf = (i, s) => [VX[i * 10 + s], VZ[i * 10 + s]];
  const bV = (i) => [ball[i][3], ball[i][5]];
  const time = (name, tr, readTicks, realTicks, ex) =>
    add(K(name, 's'), tr, (readTicks - realTicks) / HZ, ex);
  const rate = (name, tr, read, real, ex) =>
    add(K(name, 'rate'), tr, read - real, ex, read, real ? 1 : 0);

  // ---- the events' own reads: the shot's and the pass's ----
  {
    const shots = by.shot ?? [];
    const ends = [...(by.make ?? []), ...(by.miss ?? [])].sort((a, b) => a.i - b.i);
    for (const sh of shots) {
      const tr = trip[sh.i],
        ex = { tick: sh.i + T0.k, read: 'shot', by: sh.by, move: sh.move };
      const end = ends.find((e) => e.i >= sh.i && (e.by === undefined || e.by === sh.by));
      if (end && num(sh.make)) {
        const made = end.t === 'make';
        rate('shot make', tr, sh.make, made, { ...ex, made });
        rate(`shot make (${sh.move})`, tr, sh.make, made, { ...ex, made });
      }
      const next = shots.find((o) => o.i > sh.i)?.i ?? n;
      const blocked = (by.block ?? []).some((b) => b.i >= sh.i && b.i < next && b.on === sh.by);
      if (sh.seen && num(sh.seen.block)) rate('shot block', tr, sh.seen.block, blocked, ex);
      const c = (by.contest ?? []).find((o) => o.i >= sh.i && o.i < next && o.by === sh.by);
      if (c && sh.seen && num(sh.seen.c) && num(c.cover))
        add(
          K('shot contest', 'rate'),
          tr,
          sh.seen.c - c.cover,
          { ...ex, real: c.cover },
          sh.seen.c,
          c.cover,
        );
    }
    const passes = by.pass ?? [];
    for (const p of passes) {
      if (p.move === 'hand-off') continue;
      const tr = trip[p.i],
        ex = { tick: p.i + T0.k, read: 'pass', from: p.from, to: p.to, move: p.move };
      const next = passes.find((o) => o.i > p.i)?.i ?? n;
      const got = (by.caught ?? []).find((c) => c.i > p.i && c.i <= next);
      const stolen = (by.steal ?? []).some((s) => s.i > p.i && s.i <= next);
      const clean = !!got && got.by === p.to;
      if (num(p.lost)) rate('pass picked off', tr, p.lost, stolen, ex);
      if (num(p.risk)) rate('pass not clean', tr, p.risk, !clean, ex);
      // (where the passer read the man he threw to when it gets there, his body, every pass,
      // caught or not: the man himself then, from where he was as it left the hands)
      const to = slotOf(`#${p.to}`) >= 0 ? p.to : -1,
        due = num(p.air) ? p.i + Math.round(p.air * HZ) : -1;
      if (to >= 0 && Array.isArray(p.meet) && due > p.i && due < n)
        spot(
          'pass catcher where it gets there',
          tr,
          p.meet[0],
          p.meet[1],
          X[due * 10 + to],
          Z[due * 10 + to],
          X[p.i * 10 + to],
          Z[p.i * 10 + to],
          ex,
          undefined,
          undefined,
          ...vOf(p.i, to),
        );
      if (clean && Array.isArray(p.lead) && Array.isArray(got.at)) {
        const rel = Array.isArray(p.released) ? p.released : p.lead;
        spot(
          'pass meet',
          tr,
          p.lead[0],
          p.lead[1],
          got.at[0],
          got.at[1],
          rel[0],
          rel[1],
          ex,
          undefined,
          undefined,
          ...(Array.isArray(p.body?.v) ? p.body.v : [0, 0]),
        );
        // (the pass is booked as it leaves his hands: its time in the air to his hands)
        if (num(p.air)) time('pass flies', tr, p.air * HZ, got.i - p.i, ex);
      }
    }
    const reaches = by.reach ?? [];
    for (const r of reaches) {
      if (!num(r.ball) || !num(r.ahead)) continue;
      // (his hand to the ball before the man takes it away, engine contact: the ball knocked out
      // of the man's hands, loose, as his hand gets there. A reach given up for another move
      // before his hand got there (a foul to stop the clock) never got there to be held)
      const c = r.i + r.ahead;
      if (c >= n || move[c * 10 + r.by] !== 'steal-reach') continue;
      let hit = false;
      for (let k = r.i + 1; k <= Math.min(n - 1, c + 2); k++)
        if (ball[k][6] === 'loose' && ball[k - 1][BC] === r.on) {
          hit = true;
          break;
        }
      rate('reach gets to the ball', trip[r.i], r.ball, hit, {
        tick: r.i + T0.k,
        by: r.by,
        on: r.on,
      });
    }
  }

  // ---- second pass: every read in the book against what came after ----
  const lastFinish = new Map(),
    finishBefore = new Map();
  await lines(file, (j) => {
    const i = j.k - T0.k,
      now = i + OFF,
      tr = trip[Math.max(0, i)];
    if (now < 0) return;
    const rows = [];
    for (const L of j.l ?? [])
      for (const [name, args, out] of L[4]) rows.push([L[0], name, args, out]);
    for (const r of j.rd ?? []) rows.push(r);
    const done = new Set();
    // (drives started this tick, by the man: the looks that started them)
    const starts = new Set();
    for (const L of j.l ?? [])
      for (const [name] of L[4]) if (name === 'startDrive') starts.add(L[0]);
    for (const [who, name, args, out] of rows) {
      const key = name + JSON.stringify(args);
      if (done.has(key)) continue;
      done.add(key);
      const ex = { tick: j.k, who, read: name, args, out };
      switch (name) {
        case 'flightSeen': {
          const T = args[1] - T0.k;
          if (!Array.isArray(out) || !(T > now) || !sameFlight(now, T)) break;
          const b = bAt(T),
            a = bAt(now);
          spot(
            'flightSeen',
            tr,
            out[0],
            out[2],
            b[0],
            b[2],
            a[0],
            a[2],
            ex,
            out[1],
            b[1],
            ...bV(now),
          );
          break;
        }
        case 'landSeen': {
          // (a pass in the air: where it comes down, its flight's end on the floor)
          if (!Array.isArray(out) || ball[now][6] !== 'pass' || ball[now][BC] >= 0) break;
          let k = now + 1;
          while (k < Math.min(n, now + AHEAD) && ball[k][6] === 'pass' && ball[k][BC] < 0) k++;
          // (where it comes down: a pass caught on the way never got there, nothing to hold)
          if (k >= n || k === now + 1 || ball[k][BC] >= 0 || ball[k - 1][1] > 0.3) break;
          const b = bAt(k - 1),
            a = bAt(now);
          spot(
            'landSeen',
            tr,
            out[0],
            out[1],
            b[0],
            b[2],
            a[0],
            a[2],
            ex,
            undefined,
            undefined,
            ...bV(now),
          );
          break;
        }
        case 'dribbleAhead':
        case 'heldBallAhead': {
          const h = slotOf(args[0]),
            ahead = args[1],
            to = now + ahead;
          if (h < 0 || !Array.isArray(out) || !(ahead > 0) || to >= n) break;
          let ok = goesOn(h, now, to);
          for (let k = now; ok && k <= to; k++) if (ball[k][BC] !== h) ok = false;
          // (as a reader saw him going: held only where that was the way he was going)
          if (ok && name === 'dribbleAhead' && num(args[2]))
            ok = Math.hypot(args[2] - VX[now * 10 + h], args[3] - VZ[now * 10 + h]) < 0.3;
          if (!ok) break;
          const b = bAt(to),
            a = bAt(now);
          spot(name, tr, out[0], out[2], b[0], b[2], a[0], a[2], ex, out[1], b[1], ...vOf(now, h));
          break;
        }
        case 'carried': {
          const m = slotOf(args[0]),
            lag = args[1],
            t = args[2],
            to = now + Math.round(t * HZ);
          if (m < 0 || !Array.isArray(out) || !(t > 0) || t > lag + 1e-9 || !goesOn(m, now, to))
            break;
          const [rx, rz] = at(to, m),
            [ax, az] = at(now, m);
          spot(
            'carried',
            tr,
            out[0],
            out[1],
            rx,
            rz,
            ax,
            az,
            ex,
            undefined,
            undefined,
            ...vOf(now, m),
          );
          break;
        }
        case 'throwFrom': {
          const p = slotOf(args[0]);
          // (the throw he started now: booked as it leaves his hands, a windup on)
          const w = Math.round(args[1] * HZ),
            pass = (by.pass ?? []).find((e) => e.from === p && e.i > now && e.i <= now + w + 2);
          if (p < 0 || !Array.isArray(out) || !pass) break;
          if (Math.abs(pass.i - (now + w)) > 2) break;
          // (where he stands as it goes: his body, the line before the ball is away)
          const [ax, az] = at(now, p),
            [rx, rz] = at(pass.i - 1, p);
          spot(
            'throwFrom',
            tr,
            out[0],
            out[1],
            rx,
            rz,
            ax,
            az,
            ex,
            undefined,
            undefined,
            ...vOf(now, p),
          );
          break;
        }
        case 'releaseOf': {
          const p = slotOf(args[0]),
            mv = args[1];
          // (his shot with that move, started now or already under way with the ball still his;
          // a read of a shot not taken has nothing to hold against)
          const sh = [...(by.shot ?? [])]
            .reverse()
            .find((e) => e.by === p && e.i <= i && e.i > i - 2 * HZ);
          // (the shooter's own read: a defender reads the shot off the man as his eyes had him a
          // reaction ago, his awareness, `seen`)
          if (
            p < 0 ||
            who !== p ||
            !out ||
            !sh ||
            sh.move !== mv ||
            !num(out.t) ||
            ball[now][BC] !== p
          )
            break;
          // (the line the ball leaves his hands: it is nobody's)
          let k = i;
          for (; k < Math.min(n, i + AHEAD); k++) if (ball[k][BC] !== p) break;
          if (k >= n) break;
          time('releaseOf time', tr, out.t * HZ, k - now, ex);
          const b = bAt(k),
            [ax, az] = at(now, p);
          spot(
            'releaseOf ball',
            tr,
            out.x,
            out.z,
            b[0],
            b[2],
            ax,
            az,
            ex,
            out.y,
            b[1],
            ...vOf(now, p),
          );
          break;
        }
        case 'finishWay': {
          const p = slotOf(args[0]);
          if (p < 0 || !out || !Array.isArray(out.from)) break;
          // (the last read of him from a step before this one kept beside it: a shot started in
          // this step is held against the read before it)
          const cur = lastFinish.get(p);
          if (cur && cur.i < i) finishBefore.set(p, cur);
          lastFinish.set(p, { i, now, tr, out, ex });
          break;
        }
        case 'missNow': {
          if (!out || !num(out.tick)) break;
          const shotI = [...(by.iron ?? [])].reverse().find((e) => e.i <= i)?.i ?? -1;
          if (shotI < 0) break;
          const reb = (by.rebound ?? []).find((e) => e.i > shotI && e.i < shotI + AHEAD);
          const touched = [...(by.block ?? []), ...(by.tip ?? [])].some(
            (e) => e.i > shotI && reb && e.i < reb.i,
          );
          if (!reb || touched || !Array.isArray(reb.at) || i > reb.i) break;
          const k = `${shotI}`;
          if (done.has('miss' + k)) break;
          done.add('miss' + k);
          time('missNow when', tr, out.tick - T0.k, reb.i, ex);
          const b = bAt(reb.i);
          spot('missNow where', tr, out.x, out.z, b[0], b[2], hoopX * Math.sign(b[0]), 0, ex);
          break;
        }
        case 'boardSpot':
        case 'caromFor': {
          const p = slotOf(args[0]);
          if (p < 0 || !out || !num(out.tick) || ball[now][BC] >= 0) break;
          // (the first hands on it after now: his, on the flight he read, the one the ball is on
          // as he gets it, seen a reaction before)
          const e = firstHands(now);
          if (!e || e.by !== p || e.t === 'caught' || !sameFlight(Math.max(0, now - 15), e.i - 1))
            break;
          // (a shot he still sees going up, a reaction ago: boardSpot is caromFor's read, where
          // its misses come down, and is held as that)
          const seenShot =
            name === 'boardSpot' &&
            [now, Math.max(0, now - 15)].some((k) => ball[k] && ball[k][6] === 'shot');
          const kind = seenShot ? 'caromFor' : name;
          time(kind + ' when', tr, out.tick - T0.k, e.i, ex);
          const b = bAt(e.i),
            [ax, az] = at(now, p);
          // (caromFor: the point of the ring the misses come down on nearest him, his own pick of
          // where on it to go: held for how far out from the rim the ring is)
          if (kind === 'caromFor') {
            const rx = hoopX * Math.sign(b[0]);
            add(
              K('caromFor how far out', 'm'),
              tr,
              Math.hypot(out.x - rx, out.z) - Math.hypot(b[0] - rx, b[2]),
              { ...ex, real: [b[0], b[2]] },
            );
          } else
            spot(
              kind + ' where',
              tr,
              out.x,
              out.z,
              b[0],
              b[2],
              ax,
              az,
              { ...ex, got: e.i + T0.k, how: e.t },
              undefined,
              undefined,
              ...vOf(now, p),
            );
          break;
        }
        case 'looseFirst': {
          const team = args[0];
          if (!num(out) || ball[now][BC] >= 0) break;
          const k = nextControl(now);
          if (k < 0 || !sameFlight(now, k - 1)) break;
          const got = teamOf[ball[k][BC]];
          // (their man first: the tick ours would have had it isn't known, unless it is past)
          if (got !== team) {
            if (out - T0.k > k) break;
            time('looseFirst', tr, out - T0.k, k, { ...ex, got });
            break;
          }
          time('looseFirst', tr, out - T0.k, k, ex);
          break;
        }
        case 'firstTo': {
          const team = args[1];
          if (!num(out) || out === 0.5) break;
          // (the ball coming loose within a second, nobody throwing or shooting it, near the spot
          // the read had it: the side whose man had it first)
          let k0 = now;
          while (k0 < Math.min(n, now + HZ) && ball[k0][BC] >= 0) k0++;
          if (k0 >= Math.min(n, now + HZ)) break;
          if ([...(by.pass ?? []), ...(by.shot ?? [])].some((e) => e.i > now && e.i <= k0)) break;
          if (num(args[2]) && Math.hypot(ball[k0][0] - args[2], ball[k0][2] - args[3]) > 2) break;
          const k = nextControl(k0);
          if (k < 0) break;
          rate('firstTo', tr, out, teamOf[ball[k][BC]] === team, ex);
          break;
        }
        case 'goUpAt': {
          // (his jump up for a pass, called on this tick (`rise`, catch-high at its tick) and
          // started then: the ticks from its start to his hands as high as the ball, as his
          // hands in it really went, held against the read's; a jump whose hands never get there
          // is held as a miss of it)
          const p = slotOf(args[0]),
            y = args[1];
          if (p < 0 || !num(out) || out < 0 || !num(y)) break;
          const r = rise.get(i * 10 + p);
          if (!r || r[0] !== 'catch-high') break;
          const ks = r[1] - T0.k;
          if (!startsOn(p, 'catch-high', ks)) break;
          let k = ks;
          for (; k < n && move[k * 10 + p] === 'catch-high'; k++) {
            const h = hands.get(k * 10 + p);
            if (h && Math.abs(y - h[0]) <= h[1]) break;
          }
          const got = k < n && move[k * 10 + p] === 'catch-high';
          rate('goUpAt hands get there', tr, 1, got, ex);
          if (got) time('goUpAt', tr, out, k - ks, ex);
          break;
        }
        case 'catcherNow': {
          // (the man a pass is thrown to as the defense reads him: the tick he takes it and
          // where his body is then, held against his catch of it, nobody's hands on it first)
          const p = slotOf(args[0]);
          if (p < 0 || !out || !num(out.last) || out.last < 1) break;
          const e = firstHands(i);
          if (!e || e.t !== 'caught' || e.by !== p || !sameFlight(i, e.i - 1)) break;
          time('catcherNow when', tr, out.last, e.i - i, ex);
          const k = i + out.last - 1;
          if (!out.at || k >= n || k < 0) break;
          const [rx, rz] = at(k, p),
            [ax, az] = at(now, p);
          spot(
            'catcherNow where',
            tr,
            out.at[0],
            out.at[1],
            rx,
            rz,
            ax,
            az,
            ex,
            undefined,
            undefined,
            ...vOf(now, p),
          );
          break;
        }
        case 'passReadFor': {
          // (the man a pass is going to as a defender reads it: the man it was thrown to)
          if (!out || ball[i]?.[6] !== 'pass') break;
          rate('passReadFor', tr, 1, slotOf(out) === recv[i], ex);
          break;
        }
        case 'boardReady': {
          // (a move after a ball nobody has, started on this tick on his read that it has the
          // ball in its hands: whether his hands got it in that move, nobody's first)
          const p = slotOf(args[0]),
            mv = args[1];
          if (p < 0 || !num(out) || !startsOn(p, mv, i)) break;
          const e = firstHands(i);
          if (!e) break;
          if (e.by !== p) break;
          rate(
            'boardReady gets it',
            tr,
            1,
            move[e.i * 10 + p] === mv || move[(e.i - 1) * 10 + p] === mv,
            ex,
          );
          break;
        }
        case 'committed': {
          const o = slotOf(args[0]);
          if (o < 0 || !num(out) || out <= 0) break;
          const m = move[now * 10 + o],
            c = cur[now * 10 + o];
          let k = now + 1;
          for (; k < Math.min(n, now + AHEAD); k++) {
            const c2 = cur[k * 10 + o];
            if (move[k * 10 + o] !== m || c2 < c) break;
          }
          if (k >= n) break;
          time('committed', tr, out * HZ, k - now, ex);
          break;
        }
        case 'getByChance':
        case 'helpChance': {
          const p = slotOf(args[0]),
            man = slotOf(args[1]);
          if (p < 0 || !num(out) || !starts.has(p)) break;
          const dk = p * 1e6 + i;
          if (done.has(name + dk)) break;
          done.add(name + dk);
          const rx = hoopX * Math.sign(args[3] ?? 1),
            d0 = Math.hypot(X[now * 10 + p] - rx, Z[now * 10 + p]);
          const ps = sizeAt(now, p),
            ms = man >= 0 ? sizeAt(now, man) : null;
          if (name === 'getByChance' && (!ps || (man >= 0 && !ms))) break;
          // (nobody on him: nobody to get by, as the read has it)
          let byHim = man < 0,
            help = false,
            k = now + 1;
          for (; k < Math.min(n, now + 3 * HZ); k++) {
            if (ball[k][BC] !== p || phase[k] !== 'live') break;
            const dp = Math.hypot(X[k * 10 + p] - rx, Z[k * 10 + p]);
            // (by him as the read has it, engine getByChance: the man no longer between him and
            // the rim, behind him on his way or off it by more than their two bodies and his arm)
            if (man >= 0 && ms && ps) {
              const px = X[k * 10 + p],
                pz = Z[k * 10 + p],
                ax = rx - px,
                az = -pz,
                l2 = ax * ax + az * az || 1,
                a = ((X[k * 10 + man] - px) * ax + (Z[k * 10 + man] - pz) * az) / l2,
                c = Math.min(1, Math.max(0, a)),
                off = Math.hypot(px + ax * c - X[k * 10 + man], pz + az * c - Z[k * 10 + man]);
              if (a <= 0 || off > ms[0] + ps[0] + ms[1]) byHim = true;
            }
            // (a step in front of the rim on his way)
            const fx = rx + ((X[k * 10 + p] - rx) / (dp || 1)) * 1.5,
              fz = (Z[k * 10 + p] / (dp || 1)) * 1.5;
            for (let s = 0; s < 10; s++)
              if (
                s !== man &&
                teamOf[s] !== teamOf[p] &&
                Math.hypot(X[k * 10 + s] - fx, Z[k * 10 + s] - fz) < 1.2 &&
                dp > 1.5
              )
                help = true;
            if (dp < 1.5) break;
          }
          if (d0 < 2) break;
          if (name === 'getByChance') rate('drive gets by his man', tr, out, byHim, ex);
          else rate('drive help gets there', tr, out, help, ex);
          break;
        }
        case 'risesAt':
        case 'callOf':
        case 'outOfReach': {
          const p = slotOf(args[0]),
            d = slotOf(args[1]);
          // (the shooter's own read of each man as he goes up: the defender's own call is the play)
          const sh = evAt('shot', i).find((e) => e.by === p),
            rel = args[2];
          if (p < 0 || d < 0 || who !== p || !sh || !rel || typeof rel !== 'object') break;
          // (on the shot he took: its move, let go where it was; a look weighs other shots too)
          if (rel.move !== sh.move || !Array.isArray(rel.up) || !Array.isArray(sh.relAt)) break;
          if (Math.hypot(rel.up[0] - sh.relAt[0], rel.up[1] - sh.relAt[1]) > 0.15) break;
          // (his call as the shot left the shooter's hands; a man who made none had not seen it
          // go up in time, nothing to hold)
          const c = (by.contest ?? []).find((e) => e.by === p && e.i >= i && e.i < i + 2 * HZ);
          const row = c && Array.isArray(c.jumps) ? c.jumps.find((r) => r[0] === d) : null;
          if (!row) break;
          const real = row[1];
          if (name === 'outOfReach')
            rate('shot call: out of reach', tr, out ? 1 : 0, real === 'out', { ...ex, real });
          else if (out && typeof out === 'object' && real !== 'out') {
            rate('shot call: goes up', tr, out.rise ? 1 : 0, real === 'up', { ...ex, real });
            rate('shot call: stays with his own man', tr, out.home ? 1 : 0, real === 'home', {
              ...ex,
              real,
            });
          }
          break;
        }
        case 'reachOdds': {
          const d = slotOf(args[0]),
            m = slotOf(args[1]);
          if (d < 0 || m < 0 || !out || !Array.isArray(out.at) || !(out.ahead > 0)) break;
          const to = now + out.ahead;
          let ok = goesOn(m, now, to);
          for (let k = now; ok && k <= to; k++) if (ball[k][BC] !== m) ok = false;
          if (!ok) break;
          const b = bAt(to),
            a = bAt(now);
          spot(
            'reachOdds ball',
            tr,
            out.at[0],
            out.at[2],
            b[0],
            b[2],
            a[0],
            a[2],
            ex,
            out.at[1],
            b[1],
            ...vOf(now, m),
          );
          break;
        }
        case 'setWhenMet': {
          const p = slotOf(args[0]),
            o = slotOf(args[1]),
            x = args[2],
            z = args[3];
          if (p < 0 || o < 0 || typeof out !== 'boolean') break;
          // (the spot ahead of him, the help man on his way to it: held when the driver gets there,
          // the ball still his, a body's width off it, where the help man stands to take it; a
          // driver who stops short, shoots or throws it never had that meeting)
          if (Math.hypot(X[now * 10 + p] - x, Z[now * 10 + p] - z) < 1.5) break;
          const w = tow[now * 10 + o].split(',').map(Number);
          if (!(Math.hypot(w[0] - x, w[1] - z) < 0.05)) break;
          let k = now + 1,
            met = false;
          for (; k < Math.min(n, now + 3 * HZ); k++) {
            if (ball[k][BC] !== p) break;
            if (Math.hypot(X[k * 10 + p] - x, Z[k * 10 + p] - z) < 1.2) {
              met = true;
              break;
            }
          }
          // (a man who went up at him instead, for the block, made the other call: the read is of
          // the man who goes to the spot to take it)
          if (!met || /block|contest|jump|leap|swat/.test(move[k * 10 + o] ?? '')) break;
          // (set as the referee sees it, engine setFor: square to the man or standing, and not
          // stepping up into him; there, at the spot the read had him going to)
          const vx = VX[k * 10 + o],
            vz = VZ[k * 10 + o],
            hx = X[k * 10 + p] - X[k * 10 + o],
            hz = Z[k * 10 + p] - Z[k * 10 + o],
            hl = Math.hypot(hx, hz) || 1,
            face = FACE[k * 10 + o],
            turn = Math.abs(
              Math.atan2(Math.sin(Math.atan2(hz, hx) - face), Math.cos(Math.atan2(hz, hx) - face)),
            ),
            square = turn < guardAngle || Math.hypot(vx, vz) < guardDrift,
            into = Math.max(0, (vx * hx + vz * hz) / hl),
            set =
              Math.hypot(X[k * 10 + o] - x, Z[k * 10 + o] - z) < 0.6 && square && into < guardDrift;
          rate('help set when met', tr, out ? 1 : 0, set, { ...ex, met: k + T0.k });
          break;
        }
        case 'flyOf': {
          // (a pass he starts on this tick, to a man standing there: from its start to the
          // man's hands on it, nobody's first)
          const mv = args[0],
            l = args[1],
            to = slotOf(args[2]),
            p = slotOf(args[3]);
          if (to < 0 || p < 0 || !num(out) || !startsOn(p, mv, i)) break;
          if (Math.hypot(VX[now * 10 + to], VZ[now * 10 + to]) > 0.5) break;
          if (
            Math.abs(
              Math.hypot(X[now * 10 + to] - X[now * 10 + p], Z[now * 10 + to] - Z[now * 10 + p]) -
                l,
            ) > 0.5
          )
            break;
          const e = firstHands(i);
          if (!e || e.t !== 'caught' || e.by !== to) break;
          if (!(by.pass ?? []).some((x) => x.i >= i && x.i <= e.i && x.from === p && x.to === to))
            break;
          // (every throw, and each kind of throw on its own)
          const fx = {
            ...ex,
            real: (e.i - i) / HZ,
            seen: (by.pass ?? []).find((x) => x.i >= i && x.i <= e.i && x.from === p)?.flies,
          };
          time('flyOf', tr, out * HZ, e.i - i, fx);
          time(`flyOf (${mv})`, tr, out * HZ, e.i - i, fx);
          break;
        }
      }
    }
    // the finish he started, as the last read of him from a step before it had it: where and
    // when the move starts (`from`, `start`), held against where he stood and the tick he
    // started it (the shot's own line, `commitShot`)
    for (const e of j.ev ?? [])
      if (e.t === 'shot') {
        const last = lastFinish.get(e.by),
          f = last && last.i < i ? last : finishBefore.get(e.by);
        lastFinish.delete(e.by);
        finishBefore.delete(e.by);
        if (!f || f.i >= i || e.move !== f.out.move || i - f.i > 2 * HZ || !Array.isArray(e.at))
          continue;
        // A short-range layup can have the same move name as the forecasted rim finish.
        // Pair the forecast with the play only when the player actually reaches that area.
        const [startX, startZ] = at(i + OFF, e.by);
        if (Math.hypot(Math.abs(startX) - hoopX, startZ) >= rimRange) continue;
        // (only a man running at it then: one in a gather step, or already in it, goes up off
        // that move)
        const was = move[f.now * 10 + e.by];
        if (was === e.move || was === 'euro-step' || was === 'hop-step') continue;
        const [ax, az] = at(f.now, e.by);
        spot(
          'finishWay start',
          f.tr,
          f.out.from[0],
          f.out.from[1],
          e.at[0],
          e.at[1],
          ax,
          az,
          f.ex,
          undefined,
          undefined,
          ...vOf(f.now, e.by),
        );
        if (num(f.out.start)) time('finishWay start time', f.tr, f.out.start * HZ, i - f.now, f.ex);
      }
  });

  const out = {};
  for (const [k, t] of Object.entries(kinds)) out[k] = summary(t);
  return { kinds: out, fails: Object.keys(out).filter((k) => out[k].fails) };
}

module.exports = { readCheck, SPOT_MARGIN, TIME_MARGIN, RATE_MARGIN, SURE, LEAST };
