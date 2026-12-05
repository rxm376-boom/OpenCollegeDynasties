// The whole game's book, tick by tick (tests/live-football-play.test.cjs): the snap's state and
// every man's state on every tick, and every decision the engine made on it (each method the
// tick called, three calls deep: what it was asked and what it gave; every read that pictures
// another man however deep, for the read mismatch test; the blocks by their men). Written to its own file as
// gzip pieces (read it with zcat), never kept in memory; its own time is kept apart, so the
// game's cost per tick is the engine's alone.
const fs = require('node:fs'),
  zlib = require('node:zlib');

/** How deep under the tick a call is booked: the tick's steps (a man's job, the catch fight,
 *  the lanes, the officials), what they call (a man's run fit, his coverage, the passer's look),
 *  and the reads those weigh. */
const DEPTH = 3;
/** Ticks a gzip piece holds. */
const PIECE = 600;
/** The plain helpers a booked call is never: they name a side, a man or a spot. */
const PLAIN = new Set(['constructor', 'play', 'start', 'stamp', 'qb', 'carrier', 'padOf']);
/** The reads that picture another man or the ball, booked however deep under the tick they are made: what
 *  the read mismatch test (tests/live-football-mismatch.cjs) holds against what the man did.
 *  The rush clock is booked once a tick (the passer's feel of the rush, kept for the tick). */
const READS = new Set([
    'played',
    'ahead',
    'routeSeen',
    'rushClock',
    'handsFirst',
    'takesHigh',
    // the throw: its odds, its window (where and when it is caught, each man's room on it), its
    // hand at the release
    'throwOdds',
    'windowFor',
    'releaseSpot',
    // the kick as its rushers and cover read it, kept for the snap: its flight's end
    'usualKick',
    // where a man on his way is in a time; how a man sees another now; where a man's eyes have
    // the ball in the air at a tick; when a chaser meets a man on his way
    'onWay',
    'see',
    'judgedAt',
    'cutOffIn',
    // a man's odds of getting off the block he is in
    'shedOdds',
    // when the foot meets the ball on a punt, a place kick and a kickoff; when the snap gets to
    // the man it goes to on a kick
    'kickIn',
    'placeIn',
    'kickoffIn',
    'snapLeft',
    // the man with the ball: his look at the line (each lane), his way in the open field (each
    // way), a passer's lanes on the run; each one's run through the men who meet him on it and
    // the tackles there (`runOn`: who, where, when, the odds each holds, the yards each leaves);
    // the run after the catch the throw he makes is priced with, and a returner's run; the
    // tackle a man about to get to him would make where he is, whether a man gets his arms on
    // him, a blocked man's arm onto him, the dive for the sticks
    'pickStep',
    'openWay',
    'laneStep',
    'runOn',
    'afterCatch',
    'returnRun',
    'heldHere',
    'tackleIn',
    'blockedReach',
    'diveMakes',
    // the option: the give or the keep, the key's race to the two lanes, the end's squeeze or
    // sit, another man's read of it, the back a defender sees at the mesh, the pitch man a
    // defender takes, the key on the passer before a pitch goes
    'give',
    'keyShows',
    // a defender's play on the run as a run read pictures it (`runAimOf`)
    'runAimOf',
    'edgeRead',
    'squeezes',
    'meshSeen',
    'pitchThreat',
    'keyOnHim',
    // the defense on a run: the run's side, the gap he fills, his spot on the carrier (each way
    // a chaser takes one), the blocker he sees coming, the threat a zone man takes; the first
    // cover man on a returner fielding a kick
    'flowSeen',
    'fillsGap',
    'meetRun',
    'meetSpot',
    'cutSpot',
    'blockerComing',
    'zoneThreat',
    'coverOn',
    // the line: the rusher a lineman takes, the backer he climbs to
    'pickRusher',
    'climbTo',
    // a receiver's read of man or zone at the top of his stem
    'readCover',
    // odds: an open man's catch, the count's offside and false start, an arm fought free onto a
    // man
    'aloneOdds',
    'countOdds',
    'armOdds',
  ]),
  /** Reads booked only under these calls (anywhere above them): the read as the man makes it for
   *  his own play, not as another read pictures it for a what-if. */
  UNDER = {
    runOn: new Set(['pickStep', 'openWay', 'laneStep', 'afterCatch']),
    // (and each way a returner's run weighs, `returnRun`: the way he reads best)
    afterCatch: new Set(['throwOdds', 'returnRun']),
    meetRun: new Set(['pursue', 'meetSpot', 'cutSpot']),
    zoneThreat: new Set(['zonePlay']),
  },
  /** What a read leaves on the engine with its answer, booked with it: each way a run read
   *  (`runOn`) can end, the yards on and its share. */
  EXTRA = {
    // a receiver's read of the cover and the odds he reads it right (his read against the man's
    // disguise, `readOn`): a misread inside those odds is his reading, not a mismatch
    readCover: (e, out) => ({ man: out, right: Math.round(e.coverRight * 1000) / 1000 }),
    // a throw as it leaves his hand: the spot it is aimed at before its misses and the misses
    // it rolls (`thrownAs`), for the read mismatch test to hold the window's catch against
    release: (e) => {
      const a = e.thrownAs;
      return {
        aim: [r2(a.x), r2(a.z), r2(a.y), r2(a.T)],
        lead: r2(a.lead),
        along: r2(a.along),
        across: r2(a.across),
        carry: r2(a.carry),
      };
    },
    runOn: (e, out) => ({
      yards: r2(out),
      gains: Array.from(e.runGains.slice(0, e.runEnds), r2),
      odds: Array.from(e.runOdds.slice(0, e.runEnds), (v) => Math.round(v * 1000) / 1000),
      held: Array.from(e.runHeld.slice(0, e.runMet), (v) => Math.round(v * 1000) / 1000),
    }),
  },
  ONCE = new Set(['rushClock', 'usualKick', 'kickIn', 'placeIn', 'kickoffIn']),
  /** Reads that give a flight (x, y, z a tick): booked as its length in ticks and its last spot,
   *  where it comes down. */
  PATHS = new Set(['usualKick']),
  /** Reads booked once a tick for each man and what he looks at (asked again on a tick, a read
   *  gives the same): how he sees a man, where his eyes have the ball at a tick. */
  SAME = {
    see: (a) => a[0].slot * 64 + a[1].slot,
    judgedAt: (a) => `${a[0].slot}|${a[1]}`,
    runAimOf: (a) => a[0].slot,
  };
/** A flight booked by its length and where it ends. */
const pathEnd = (v) =>
  Array.isArray(v) && v.length >= 3
    ? { ticks: v.length / 3 - 1, end: v.slice(-3).map(r2) }
    : kept(v);

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : v === undefined ? null : v);
const isMan = (v) => typeof v.slot === 'number' && typeof v.side === 'number' && 'skill' in v;

/** A value as the book keeps it: a man by his slot (`#3`, a picture of him `~3` with his
 *  picture's spot and speed), numbers to the centimetre, arrays and objects a few levels in
 *  (long arrays cut at 32). */
function kept(v, depth = 0) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return r2(v);
  if (typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'function') return 'fn';
  if (typeof v !== 'object') return String(v);
  if (isMan(v)) return '#' + v.slot;
  // (the snap's whole state, as a read is handed it: its own line has it)
  if (Array.isArray(v.players) && v.ball) return '$s';
  if (ArrayBuffer.isView(v)) return Array.from(v.slice(0, 32), r2);
  if (depth >= 4) return Array.isArray(v) ? `[${v.length}]` : '{…}';
  if (Array.isArray(v)) return v.slice(0, 32).map((x) => kept(x, depth + 1));
  if (v instanceof Map)
    return [...v].slice(0, 32).map(([k, x]) => [kept(k, depth + 1), kept(x, depth + 1)]);
  if (v instanceof Set) return [...v].slice(0, 32).map((x) => kept(x, depth + 1));
  const o = {};
  for (const k in v) {
    const x = v[k];
    if (typeof x === 'function') continue;
    o[k] = kept(x, depth + 1);
  }
  return o;
}

/** A man's build, booked once a snap: what never changes on him while it plays. */
const BUILD = [
  'id',
  'name',
  'school',
  'side',
  'spot',
  'position',
  'height',
  'radius',
  'mass',
  'top',
  'accel',
  'turn',
  'reach',
  'arm',
  'backpedal',
  'slide',
  'plant',
  'spring',
  'springRun',
  'react',
  'read',
  'power',
  'steady',
  'drain',
  'recover',
  'skill',
  'readBias',
  'paceBias',
  'sizeBias',
  'wayBias',
  'gatherBias',
  'closingBias',
  'aroundRate',
  'stance',
];
const STATIC = new Set(BUILD);

/**
 * Starts the book on the engine module (`FE`) into `file`. Returns its clock (`ms`, the book's
 * own time, for the game's cost per tick to leave out), `tick(e)` to call after each engine
 * step, and `stop()`.
 */
function startBook(FE, file) {
  fs.writeFileSync(file, '');
  const P = FE.FootballLive.prototype,
    book = { ms: 0, lines: 0, bytes: 0, calls: 0 },
    put = [],
    mine = [];
  let depth = -1,
    // (the calls the one being made is under, by depth)
    stack = [],
    calls = [],
    once = new Set(),
    lastWho = '',
    lastSnap = null,
    lastEvents = null,
    evAt = 0,
    fields = null;
  const flush = () => {
    if (!put.length) return;
    const z = zlib.gzipSync(put.join('\n') + '\n', { level: zlib.constants.Z_BEST_SPEED });
    book.bytes += z.length;
    fs.appendFileSync(file, z);
    put.length = 0;
  };
  // the tick: every call under it to DEPTH, in the order made, with its depth, its name, the
  // man it is about (a man as its first argument), what it was asked and what it gave
  const play = P.play;
  mine.push([P, 'play', play]);
  P.play = function (...a) {
    depth = 0;
    try {
      return play.apply(this, a);
    } finally {
      depth = -1;
    }
  };
  for (const n of Object.getOwnPropertyNames(P)) {
    if (PLAIN.has(n)) continue;
    const d = Object.getOwnPropertyDescriptor(P, n);
    if (typeof d?.value !== 'function') continue;
    const f = d.value;
    mine.push([P, n, f]);
    // (`arguments`, not a rest list: a call passed through makes no array of its own)
    const read = READS.has(n),
      one = ONCE.has(n),
      same = SAME[n],
      under = UNDER[n],
      extra = EXTRA[n];
    P[n] = function () {
      if (depth < 0 || (depth >= DEPTH && !read) || (one && once.has(n)))
        return f.apply(this, arguments);
      if (under && !stack.slice(1, depth + 1).some((x) => under.has(x)))
        return f.apply(this, arguments);
      if (one) once.add(n);
      if (same) {
        const key = n + same(arguments);
        if (once.has(key)) return f.apply(this, arguments);
        once.add(key);
      }
      const a = Array.prototype.slice.call(arguments),
        at = ++depth,
        row = [at, n, null, null, null];
      stack[at] = n;
      calls.push(row);
      let out;
      try {
        out = f.apply(this, a);
      } finally {
        depth--;
      }
      const t0 = performance.now();
      const who = a.find((x) => x && typeof x === 'object' && isMan(x));
      row[2] = who ? who.slot : null;
      row[3] = kept(a);
      row[4] = PATHS.has(n) ? pathEnd(out) : extra ? extra(this, out) : kept(out);
      book.calls++;
      book.ms += performance.now() - t0;
      return out;
    };
  }
  book.tick = (e) => {
    const t0 = performance.now(),
      s = e.s;
    once.clear();
    if (!s) {
      calls = [];
      book.ms += performance.now() - t0;
      return;
    }
    // each man's row: every field of his that changes while the snap plays, in one order
    // (`f`, booked on the first tick), his build on the snap's first tick and whenever the men
    // change (`n`)
    fields ??= Object.keys(s.players[0]).filter(
      (k) => !STATIC.has(k) && typeof s.players[0][k] !== 'function',
    );
    const who = s.players.map((p) => p.id).join('|') + (s === lastSnap ? '' : '|new'),
      line = {
        k: s.tick,
        st: kept(
          Object.fromEntries(
            Object.entries(s).filter(([k]) => k !== 'players' && k !== 'bodies' && k !== 'setup'),
          ),
        ),
        m: s.players.map((p) => fields.map((k) => kept(p[k], 1))),
        // (how the offense sees each man rushing, the first of his four in the state's `shown`:
        // the state's own array is too long to keep whole)
        sh: s.players.map((p) => r2(s.shown?.[p.slot * 4] ?? 0)),
        // (the blocks by the men in them: the state's own rows go too deep to keep their men)
        bl: s.blocks.map((e) => e.members.map((x) => x.slot)),
        // (what the tick stamped: each event's kind, the man it is by, the man it is on)
        ev: (e.events !== lastEvents ? e.events : e.events.slice(evAt)).map((x) => [
          x.t,
          x.by ?? x.from ?? null,
          x.on ?? null,
        ]),
        c: calls,
      };
    lastEvents = e.events;
    evAt = e.events.length;
    if (book.lines === 0) line.f = fields;
    if (who !== lastWho || s !== lastSnap) {
      lastWho = who.replace('|new', '');
      lastSnap = s;
      line.n = s.players.map((p) => Object.fromEntries(BUILD.map((k) => [k, kept(p[k], 1)])));
    }
    put.push(JSON.stringify(line));
    calls = [];
    book.lines++;
    if (put.length >= PIECE) flush();
    book.ms += performance.now() - t0;
  };
  book.stop = () => {
    for (const [o, n, f] of mine) o[n] = f;
    flush();
  };
  return book;
}

module.exports = { startBook };
