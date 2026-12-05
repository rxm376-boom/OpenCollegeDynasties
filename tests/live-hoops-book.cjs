// The whole game's book, tick by tick (tests/live-hoops-game.test.cjs): every man where he is
// and what he is doing on every tick, and every look any man took at the floor (each read he
// weighed from the engine and what it gave him, and what he did on it). Written to its own file
// as gzip pieces (read it with zcat), never kept in memory; its own time is kept apart, so the
// game's cost per tick is the engine's alone.
const fs = require('node:fs'),
  zlib = require('node:zlib');

/** The engine's reads a look weighs everything on, by name: every method of the engine an AI
 *  look calls (`e.<name>(` in the basketball AI modules), except these, which name a team, a rim or a
 *  spot on the floor. */
const CALLED = new Set(
  ['hoops-ai', 'hoops-team-offense', 'hoops-team-defense'].flatMap((module) => {
    const source = fs.readFileSync(
      require('node:path').resolve(__dirname, `../lib/dynasty/live/${module}.ts`),
      'utf8',
    );
    return [...source.matchAll(/\be\.([A-Za-z_]\w*)\(/g)].map((match) => match[1]);
  }),
);
const PLAIN = new Set([
  'constructor',
  'step',
  'start',
  'team',
  'other',
  'rim',
  'later',
  'court',
  'inside',
  'outside',
  'mates',
  'can',
  'thinking',
  'isThree',
  'clockLeft',
  'onFloor',
  'stopped',
  'stamp',
]);
/**
 * Every read that pictures something the play then does: where a man or the ball will be, when
 * something happens, or the chance it does. Each is booked wherever it is made, at any depth,
 * once a tick for the same question (`rd`), so the read check (live-hoops-reads.cjs) holds every
 * one against what the play really did. The pass plan's own reads are held by its own check
 * (`laneCheck`): inside it nothing more is booked.
 */
const READS = new Set([
  'flightSeen',
  'landSeen',
  'dribbleAhead',
  'heldBallAhead',
  'carried',
  'throwFrom',
  'catcherNow',
  'missNow',
  'caromFor',
  'boardSpot',
  'looseFirst',
  'firstTo',
  'goUpAt',
  'committed',
  'releaseOf',
  'finishWay',
  'getByChance',
  'helpChance',
  'risesAt',
  'callOf',
  'outOfReach',
  'reachOdds',
  'setWhenMet',
  'flyOf',
  'passReadFor',
  'boardReady',
]);
/** The pass plan: its reads are its own check's. */
const PLAN = new Set(['planPass', 'passPlan']);
/** Ticks a gzip piece holds. */
const PIECE = 600;

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : v === undefined ? null : v);

/** A value as the book keeps it: a man by his slot (`#3`), numbers to the centimetre, arrays and
 *  objects a level or two in (long arrays cut at 24). */
function kept(v, depth = 0) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return r2(v);
  if (typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'function') return 'fn';
  if (typeof v !== 'object') return String(v);
  if (typeof v.slot === 'number' && typeof v.team === 'string' && 'skill' in v) return '#' + v.slot;
  if (ArrayBuffer.isView(v)) return Array.from(v.slice(0, 24), r2);
  if (depth >= 3) return Array.isArray(v) ? `[${v.length}]` : '{…}';
  if (Array.isArray(v)) return v.slice(0, 24).map((x) => kept(x, depth + 1));
  if (v instanceof Map)
    return [...v].slice(0, 24).map(([k, x]) => [kept(k, depth + 1), kept(x, depth + 1)]);
  const o = {};
  let n = 0;
  for (const k in v) {
    if (n++ >= 24) break;
    const x = v[k];
    if (typeof x === 'function') continue;
    o[k] = kept(x, depth + 1);
  }
  return o;
}

/** Each man on a tick: slot, x, z, y, vx, vz, facing, move, its tick, the steer he asked for
 *  (toward x, z, speed), the velocity he wants, his job (what and where), his mark, the man he
 *  covers, the man he means to meet, how he plays the screen, his help spot, his planted charge
 *  spot, his read of a dribble move, the jump he is timing, his call at a shot, his board and
 *  catch play, his next look's tick, energy and balance, his call on the last pass he weighed
 *  going for (its tick, goes, his chance there, how much more than enough his legs had, his
 *  chance on its true way), and what that call weighed and the same on its true way (hoops-ai.ts
 *  laneLook), what his defense played this tick (hoops-ai.ts defend: man, help, close, lane,
 *  stop, back, zone, press), and his run to a pass thrown to him (its tick, the spot it meets
 *  him at, his pace through it: hoops-ai.ts goGet), the rated roll to stay in front, and his
 *  hands in a move that reaches (the height of its first reach and how far round it it takes a
 *  ball: `hands`), where his defense steered him and how fast that spot went as the play read
 *  it, his call on being back in front of his man, and his cushion off his man, and his
 *  steering (hoops-move push: the run asked, what steering left of it, the meeting it bent him
 *  round, when, how near and with whom, and the man whose closing it cut hardest). */
function man(p, tick, hands) {
  const j = p.job;
  return [
    p.slot,
    r2(p.x),
    r2(p.z),
    r2(p.y),
    r2(p.vx),
    r2(p.vz),
    r2(p.facing),
    p.move,
    p.cursor,
    p.toward ? [r2(p.toward[0]), r2(p.toward[1]), r2(p.toward[2])] : null,
    p.want ? [r2(p.want[0]), r2(p.want[1])] : null,
    j ? [j.act?.do ?? null, j.to ? [r2(j.to.x), r2(j.to.z)] : null, j.done ? 1 : 0] : null,
    p.mark,
    p.cover,
    p.into,
    p.through ? [p.through.how, p.through.screen, p.through.user] : null,
    p.helpAt ? p.helpAt.map(r2) : null,
    p.planted ? p.planted.map(r2) : null,
    p.lag && p.lag.until >= tick ? [r2(p.lag.x), r2(p.lag.z), r2(p.lag.vx), r2(p.lag.vz)] : null,
    p.rise ? [p.rise.move, p.rise.at] : null,
    p.onShot ? [p.onShot.man, p.onShot.call ?? null, p.onShot.went ? 1 : 0] : null,
    p.boardWhy || null,
    p.catchWhy || null,
    p.think,
    r2(p.energy),
    r2(p.balance),
    p.laidFor >= 0
      ? [p.laidFor, p.laidGo ? 1 : 0, r2(p.laidPick), r2(p.laidMargin), r2(p.laidSure)]
      : null,
    p.laidLook ? p.laidLook.map(r2) : null,
    p.laidSureLook ? p.laidSureLook.map(r2) : null,
    p.defWhy || null,
    p.getting
      ? [p.getting.for, r2(p.getting.x), r2(p.getting.z), r2(p.getting.vx), r2(p.getting.vz)]
      : null,
    // (the man on the ball's rated roll to stay in front of the man dribbling: on whom, won)
    p.front ? [p.front.on, p.front.won ? 1 : 0] : null,
    hands,
    // (where his defense steered him and how fast the play read that spot going, hoops-ai.ts
    // defAim; his call on being back in front of his man (its tick, the man, back); his cushion
    // off his man (when he last weighed it, the man, how far))
    p.defAim ? p.defAim.map(r2) : null,
    p.backed && p.backed.man >= 0 ? [p.backed.at, p.backed.man, p.backed.back ? 1 : 0] : null,
    p.cushion && p.cushion.man >= 0
      ? [Number.isFinite(p.cushion.at) ? p.cushion.at : null, p.cushion.man, r2(p.cushion.gap)]
      : null,
    p.steered ? p.steered.map((v) => (Number.isFinite(v) ? r2(v) : null)) : null,
  ];
}

/**
 * The passer's read of each throw against what each man of theirs did, pass by pass and man by
 * man (engine laneOf, hoops-ai.ts jumpLane): the read's call for him (goes for it, or stays on
 * his man) against his own in play, as the game goes (`tick(e)` after each step). A call that
 * differs is inside the read's error only when the read had him where he was on the beat of the
 * call (the read's own, or, where it found him no spot, its picture of him on the beat of his
 * call in play), within twice its
 * spread on him and his own eye on the ball (`err`), and the call was close: the chance it
 * weighed within a tenth of the line (`GO_FOR`), or, with no spot for him on one side, the other
 * side's spot only just in reach, or his own call on the ball's true way is the read's (his eye's
 * miss on it alone made it different, `laidSure`). Anything else is a mismatch: `beyond`. A man the read calls on a
 * beat after the pass was over in play (taken, or knocked away by another man first) never had
 * that call to make in play: listed apart (`over`), not compared.
 */
function laneCheck(GO_FOR) {
  const out = { passes: 0, men: 0, same: 0, within: [], beyond: [], over: [] };
  let open = null;
  const close = () => {
    if (!open) return;
    out.passes++;
    for (const r of open.reads) {
      const [slot, go, , , decide, px, pz, sd, margin, callPick] = r,
        eye = r[17] ?? 0,
        play = open.play.get(slot),
        readGo = go === 1,
        playGo = !!play?.go;
      out.men++;
      if (!play && decide >= 0 && decide > open.last) {
        out.over.push({ tick: open.tick, slot, readAt: decide, passOver: open.last });
        continue;
      }
      if (readGo === playGo) {
        out.same++;
        continue;
      }
      // (where he really was against where the read had him: at the read's call; with no spot
      // read for him, on the read's beat at his own call in play, `beats`)
      const beats = r[18],
        n = decide >= 0 ? decide : (play?.n ?? -1),
        k =
          decide < 0 && Array.isArray(beats)
            ? beats.findIndex((b, i) => i % 3 === 0 && b === n)
            : -1,
        [rx, rz] = k >= 0 ? [beats[k + 1], beats[k + 2]] : [px, pz],
        was = open.at.get(slot)?.[n],
        err = was && (decide >= 0 || k >= 0) ? Math.hypot(was[0] - rx, was[1] - rz) : Infinity,
        room = 2 * Math.hypot(sd, eye),
        // (his call on the ball's true way, his eye's miss on it aside, the read's: the call his
        // eye's miss made different, `laidSure`)
        eyed = !!play && play.sure > GO_FOR === readGo,
        close =
          eyed ||
          (go >= 0 && play
            ? Math.abs(callPick - GO_FOR) <= 0.1 || Math.abs(play.pick - GO_FOR) <= 0.1
            : go >= 0
              ? margin < room
              : play
                ? play.margin < room
                : false),
        row = {
          tick: open.tick,
          slot,
          read: readGo ? 'goes' : go === 0 ? 'stays' : 'no spot',
          play: playGo ? 'goes' : play ? 'stays' : 'no spot',
          readPick: callPick,
          playPick: play?.pick ?? null,
          readMargin: margin,
          playMargin: play?.margin ?? null,
          readAt: n,
          playAt: play?.n ?? null,
          playSure: play?.sure ?? null,
          err: Math.round(err * 100) / 100,
          room: Math.round(room * 100) / 100,
          // (what each call weighed, side by side: x, z, vx, vz, facing, y, free, ball speed,
          // spot kind, its tick on, its spot, depth, margin, hoops-ai.ts laneLook)
          readLook: Array.isArray(r[19]) ? r[19].map((v) => Math.round(v * 100) / 100) : null,
          playLook: play?.look ? play.look.map((v) => Math.round(v * 100) / 100) : null,
        };
      (err <= room && close ? out.within : out.beyond).push(row);
    }
    open = null;
  };
  const tick = (e) => {
    const s = e.st;
    for (const ev of e.events)
      if (ev.t === 'pass' && Array.isArray(ev.reads)) {
        close();
        open = {
          tick: s.tick,
          passTick: s.passTick,
          reads: ev.reads,
          play: new Map(),
          at: new Map(),
          last: 0,
        };
      }
    if (!open) return;
    if (s.passTick !== open.passTick || (s.ball.state !== 'pass' && s.tick > open.passTick))
      return close();
    const n = s.tick - open.passTick;
    open.last = n;
    for (const p of s.players) {
      let a = open.at.get(p.slot);
      if (!a) open.at.set(p.slot, (a = []));
      a[n] = [p.x, p.z];
      if (p.laidFor === open.passTick && !open.play.has(p.slot))
        open.play.set(p.slot, {
          go: p.laidGo,
          pick: p.laidPick,
          margin: p.laidMargin,
          sure: p.laidSure,
          look: p.laidLook ? [...p.laidLook] : null,
          n,
        });
    }
  };
  return { tick, close, out };
}

/**
 * Starts the book on the engine (`HE`) and the AI module (`AIM`) into `file`. Returns its
 * clock (`ms`, the book's own time, for the game's cost per tick to leave out), `tick(e)` to
 * call after each engine step, and `stop()`.
 */
function startBook(HE, AIM, file, { avgHeight }) {
  fs.writeFileSync(file, '');
  const P = HE.HoopsLive.prototype,
    book = { ms: 0, lines: 0, bytes: 0 },
    put = [],
    mine = [];
  let lastWho = '',
    look = null,
    deep = 0,
    looks = [];
  // (a man's hands in a move that reaches: its first reach's height and radius, his size, as the
  // play's hands are, engine gripAt)
  const handsOf = (p) => {
    const r = HE.MOVES[p.move]?.reach?.[0];
    if (!r) return null;
    const k = p.height / avgHeight;
    return [r2(p.y + r.at[1] * k), r2(r.radius * k)];
  };
  const flush = () => {
    if (!put.length) return;
    const z = zlib.gzipSync(put.join('\n') + '\n');
    book.bytes += z.length;
    fs.appendFileSync(file, z);
    put.length = 0;
  };
  // every engine read a man's look calls, the outermost only (what it calls inside is the
  // read's own): its name, what it was asked and what it gave
  for (const n of Object.getOwnPropertyNames(P)) {
    if (PLAIN.has(n) || !CALLED.has(n)) continue;
    const d = Object.getOwnPropertyDescriptor(P, n);
    if (typeof d?.value !== 'function') continue;
    const f = d.value;
    mine.push([P, n, f]);
    P[n] = function (...a) {
      if (!look || deep) return f.apply(this, a);
      deep++;
      let out;
      try {
        out = f.apply(this, a);
      } finally {
        deep--;
      }
      const t0 = performance.now();
      look.reads.push([n, kept(a), kept(out)]);
      book.ms += performance.now() - t0;
      return out;
    };
  }
  // every read that pictures what the play then does, wherever it is made (`READS`), once a
  // tick for the same question, outside the pass plan (`PLAN`: its own check's): who read it
  // (the man whose look made it, -1 the engine's own), its name, what it was asked and gave
  let plan = 0,
    asked = new Set(),
    rd = [];
  for (const n of PLAN) {
    const f = P[n];
    if (typeof f !== 'function') throw new Error(`book: no engine ${n}`);
    mine.push([P, n, f]);
    P[n] = function (...a) {
      plan++;
      try {
        return f.apply(this, a);
      } finally {
        plan--;
      }
    };
  }
  for (const n of READS) {
    const f = P[n];
    if (typeof f !== 'function') throw new Error(`book: no engine read ${n}`);
    mine.push([P, n, f]);
    P[n] = function (...a) {
      const out = f.apply(this, a);
      if (plan) return out;
      // (the catcher's run as the defense reads it: when he takes it, and where his body is then,
      // off what the read already worked out, `at` kept by it)
      if (n === 'catcherNow' && out) {
        const key = n + kept(a[0]);
        if (!asked.has(key)) {
          asked.add(key);
          rd.push([
            look ? look.p : -1,
            n,
            kept(a),
            { last: out.last, at: out.last >= 2 ? kept(out.at(out.last - 1)) : null },
          ]);
        }
        return out;
      }
      const t0 = performance.now(),
        args = kept(a),
        key = n + JSON.stringify(args);
      if (!asked.has(key)) {
        asked.add(key);
        rd.push([look ? look.p : -1, n, args, kept(out)]);
      }
      book.ms += performance.now() - t0;
      return out;
    };
  }
  // each man's look (AI player): the reads it weighed and what he did on it
  const think = AIM.player;
  mine.push([AIM, 'player', think]);
  AIM.player = function (e, p, ...a) {
    if (look) return think.call(this, e, p, ...a);
    const t0 = performance.now();
    const before = [p.move, p.think];
    look = { p: p.slot, reads: [] };
    book.ms += performance.now() - t0;
    let out;
    try {
      out = think.call(this, e, p, ...a);
    } finally {
      const t1 = performance.now(),
        l = look;
      look = null;
      if (l.reads.length || p.move !== before[0] || p.think !== before[1])
        looks.push([
          l.p,
          kept(out),
          p.move !== before[0] ? p.move : null,
          p.toward ? [r2(p.toward[0]), r2(p.toward[1]), r2(p.toward[2])] : null,
          l.reads,
        ]);
      book.ms += performance.now() - t1;
    }
    return out;
  };
  // the read of the throw he chose worked out again for its picture of each man of theirs
  // (engine pictureThrow): the book's own time, and none of what it calls a look's
  const readPass = P.readPass;
  mine.push([P, 'readPass', readPass]);
  P.readPass = function (...a) {
    const out = readPass.apply(this, a),
      t0 = performance.now();
    deep++;
    try {
      this.pictureThrow();
    } finally {
      deep--;
      book.ms += performance.now() - t0;
    }
    return out;
  };
  // (a stretch's start plays its warm-up off the book: its looks are none of the game's)
  const start = P.start;
  mine.push([P, 'start', start]);
  P.start = function (...a) {
    const out = start.apply(this, a);
    looks = [];
    return out;
  };
  book.tick = (e) => {
    const t0 = performance.now(),
      s = e.st,
      b = s.ball;
    put.push(
      JSON.stringify({
        k: s.tick,
        h: s.period,
        c: r2(s.clock / 60),
        sc: r2(s.shotClock / 60),
        ph: s.phase,
        o: s.possession,
        b: [
          r2(b.x),
          r2(b.y),
          r2(b.z),
          r2(b.vx),
          r2(b.vy),
          r2(b.vz),
          b.state,
          b.controller,
          b.holder,
          b.segment,
        ],
        r: s.receiver,
        t: s.touch,
        m: s.players.map((p) => man(p, s.tick, handsOf(p))),
        l: looks,
        rd,
        // (every event the tick stamped, as the play-by-play has it but by slot)
        ev: e.events.map((x) => kept(x, -2)),
        // (who is in each slot, by id and position, and his body: on every tick whose men differ from
        // the last)
        ...(() => {
          const who = s.players.map((p) => `${p.id} (${p.pos})`).join('|');
          if (who === lastWho) return {};
          lastWho = who;
          // (and each one's body: his radius and arm, metres, as the reads measure him)
          return { n: who.split('|'), zs: s.players.map((p) => [p.radius, p.arm]) };
        })(),
      }),
    );
    looks = [];
    rd = [];
    asked = new Set();
    book.lines++;
    if (put.length >= PIECE) flush();
    book.ms += performance.now() - t0;
  };
  book.stop = () => {
    for (const [o, n, f] of mine.slice().reverse()) o[n] = f;
    flush();
  };
  return book;
}

module.exports = { startBook, laneCheck };
