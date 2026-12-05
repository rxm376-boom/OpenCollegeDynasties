// A real basketball game (docs/LIVE_GAME.md, Basketball real games): a person's scheduled game
// played live on the live engine and kept in the season, the world replaying the record and
// keeping the result like a simmed game's. Its own file so its one whole game starts with the
// run, beside the other long files; the game runner's checks read this same game.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { dir, zags, thumbs, play } = require('./live-hoops-play.cjs');
const fs = require('node:fs'),
  V8 = require('node:v8'),
  progress = require('./progress.cjs');
/** The game's play-by-play, written line by line as it happens (to watch while it plays). */
const PBP = path.resolve(__dirname, '../.sites-runtime/test-logs/live-hoops-game-pbp.txt');
/** The game's whole book, tick by tick: every man where he is and what he is doing each tick,
 *  and every look any man took with each read he weighed (tests/live-hoops-book.cjs; gzip pieces,
 *  read with zcat). */
const BOOK = path.resolve(__dirname, '../.sites-runtime/test-logs/live-hoops-game-book.jsonl.gz');
const { startBook, laneCheck } = require('./live-hoops-book.cjs');
const { readCheck } = require('./live-hoops-reads.cjs');
const E = require(path.resolve(dir, 'engine.js')),
  CAL = require(path.resolve(dir, 'calendar.js')),
  HL = require(path.resolve(dir, 'hoops/live.js')),
  T = require(path.resolve(dir, 'hoops/types.js')),
  HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  G = require(path.resolve(dir, 'live/hoops-game.js')),
  R = require(path.resolve(dir, 'live/hoops-record.js')),
  HC = require(path.resolve(dir, 'live/hoops.js'));

/**
 * Watches the game runner through every stretch of the game `run` plays (the world's own replay
 * of the person's record, the staffs finishing it): each stretch's setup, result and break, the
 * attack and the counts at halftime, and the engine's own cost per tick in that same game.
 */
/** A 60 fps frame (ms): a tick past it is a spike. */
const FRAME_MS = 16.7;
function watchRunner(run) {
  const apply = G.HoopsGame.prototype.apply,
    step = HE.HoopsLive.prototype.step,
    start = HE.HoopsLive.prototype.start,
    w = {
      game: null,
      breaks: [],
      stretches: 0,
      firstTip: null,
      attack: null,
      ticks: 0,
      ms: 0,
      // each tick's cost, and the worst one with when in the game it came
      each: [],
      worst: { ms: 0, at: '' },
      events: [],
      pbp: [],
    };
  G.HoopsGame.prototype.apply = function (setup, r) {
    const g = (w.game ??= this);
    if (g !== this) return apply.call(this, setup, r);
    if (w.stretches === 0) w.firstTip = setup.restart;
    // nobody fouled out is ever on the floor
    for (const school of [g.home.school, g.away.school])
      for (const id of g.floor[school])
        assert.ok(g.fouls[id] < 5 || setup.freeThrows, `${id} fouled out`);
    const before = { ...g.attack },
      b = apply.call(this, setup, r);
    if (w.stretches === 0) {
      assert.ok(r.tip, 'someone wins the tip');
      // (and a held ball in the same stretch went its way: it points back at the tip's winner)
      assert.equal(
        g.arrow,
        r.arrowed ? r.tip : g.other(r.tip),
        'the team that lost the tip gets the arrow',
      );
    }
    if (b?.kind === 'media')
      assert.notEqual(r.next?.restart, 'after-make', 'never a media timeout on a make');
    w.stretches++;
    if (b) w.breaks.push({ ...b, period: g.period });
    if (b?.kind === 'half') {
      w.attack = { before, after: { ...g.attack } };
      assert.ok(
        Object.values(g.timeouts).every((n) => n <= 3),
        'up to three carry over',
      );
      assert.ok(
        Object.values(g.teamFouls).every((n) => n === 0),
        'team fouls start over',
      );
    }
    return b;
  };
  let minute = null;
  fs.mkdirSync(path.dirname(PBP), { recursive: true });
  fs.writeFileSync(PBP, '');
  // V8's own log of what it compiles and throws away as the game plays, read for each spike
  // (`v8Said`): a stall that is the runtime's, not the engine's reads
  fs.writeFileSync(V8_LOG, '');
  for (const f of [
    '--trace-opt',
    '--trace-deopt',
    '--redirect-code-traces',
    `--redirect-code-traces-to=${V8_LOG}`,
  ])
    V8.setFlagsFromString(f);
  // where a spike's time went: every engine method of any size timed while it runs (its own
  // time with what it calls, the outermost call of it in the tick), named on the spike's line
  // and summed over the game's spikes (`SPIKE READS`)
  const P = HE.HoopsLive.prototype,
    timed = [],
    inTick = { m: null, n: {} },
    deep = {};
  for (const n of Object.getOwnPropertyNames(P)) {
    const d = Object.getOwnPropertyDescriptor(P, n);
    if (n === 'constructor' || n === 'step' || typeof d?.value !== 'function') continue;
    if (d.value.toString().length < 400) continue;
    const f = d.value;
    timed.push([n, f]);
    P[n] = function (...a) {
      const m = inTick.m;
      if (!m || deep[n]) return f.apply(this, a);
      deep[n] = true;
      const t = performance.now();
      try {
        return f.apply(this, a);
      } finally {
        deep[n] = false;
        m[n] = (m[n] ?? 0) + performance.now() - t;
        inTick.n[n] = (inTick.n[n] ?? 0) + 1;
      }
    };
  }
  // AI calls are timed by module. The team and player entry points can call the planners or the
  // shared actions, so nested samples are inclusive.
  const AIM = require(path.resolve(dir, 'live/hoops-ai.js')),
    aiTimed = [];
  for (const [label, module] of [
    ['ai', AIM],
    ['offense', require(path.resolve(dir, 'live/hoops-team-offense.js'))],
    ['defense', require(path.resolve(dir, 'live/hoops-team-defense.js'))],
  ]) {
    for (const n of Object.keys(module)) {
      const f = module[n];
      if (typeof f !== 'function' || f.toString().length < 400) continue;
      const k = `${label}.${n}`;
      aiTimed.push([module, n, f]);
      module[n] = function (...a) {
        const m = inTick.m;
        if (!m || deep[k]) return f.apply(this, a);
        deep[k] = true;
        const t = performance.now();
        try {
          return f.apply(this, a);
        } finally {
          deep[k] = false;
          m[k] = (m[k] ?? 0) + performance.now() - t;
          inTick.n[k] = (inTick.n[k] ?? 0) + 1;
        }
      };
    }
  }
  w.spikeReads = {};
  // how many men had a beat each tick (engine deal), the man with the ball among them or not
  w.beats = {};
  // the garbage collector: its pauses over the game, those inside spikes, and the spikes it alone
  // took over the frame
  w.gc = { ms: 0, spikeMs: 0, only: 0, kinds: {} };
  // (spikes in which the process ran under half the time that passed: the machine stopped it)
  w.stopped = 0;
  w.stoppedMs = 0;
  w.stolenMs = 0;
  // (each spike's window, for the sampling profile to name the functions it was in)
  w.spikeWin = [];
  // each stretch's start, timed: the first a device plays holds the warm-up (engine `warmUp`),
  // played before the tip and never on a tick
  w.starts = { n: 0, worst: 0 };
  HE.HoopsLive.prototype.start = function (setup) {
    const t0 = performance.now(),
      out = start.call(this, setup),
      dt = performance.now() - t0;
    w.starts.n++;
    w.starts.worst = Math.max(w.starts.worst, dt);
    return out;
  };
  // the whole book, tick by tick, its own time left out of the tick's (`startBook`)
  const book = (w.book = startBook(HE, AIM, BOOK, { avgHeight: HC.AVERAGE_HEIGHT }));
  // and every pass's read against the play, man by man (`laneCheck`)
  const lanes = (w.lanes = laneCheck(AIM.GO_FOR));
  // the byte samples, taken in stretches: one sampling over a whole long game is too big for the
  // profiler to hand back (its answer is one string), so every HEAP_EVERY_MS of the run the
  // samples so far are summed into `w.alloc` and sampling starts again, before a tick's clock
  let heapAt = performance.now();
  HE.HoopsLive.prototype.step = function (inputs) {
    if (sampled && performance.now() - heapAt > HEAP_EVERY_MS) {
      heapFlush(heap, w, true);
      heapAt = performance.now();
    }
    const bookAt = book.ms;
    inTick.m = {};
    inTick.n = {};
    // (and the garbage collector's pauses inside the tick, by kind)
    const gcp = new V8.GCProfiler();
    gcp.start();
    // (and how much of the tick the process ran: its processor time, every thread of it, and how
    // many times the machine took the processor off it, against the time that passed)
    const cpu0 = process.cpuUsage(),
      box0 = machineNow(),
      ru0 = process.resourceUsage(),
      sw0 = ru0.involuntaryContextSwitches,
      // (where V8's own log of its compiles and bail-outs stood as the tick began, `V8_LOG`)
      v8At = fs.statSync(V8_LOG, { throwIfNoEntry: false })?.size ?? 0,
      // (the tick's window on the clock the sampling profile stamps its samples with, µs)
      us0 = Number(process.hrtime.bigint() / 1000n);
    const t0 = performance.now(),
      out = step.call(this, inputs);
    const dt = performance.now() - t0 - (book.ms - bookAt),
      us1 = Number(process.hrtime.bigint() / 1000n),
      cpu = process.cpuUsage(cpu0),
      cpuMs = (cpu.user + cpu.system) / 1000,
      ru1 = process.resourceUsage(),
      box1 = machineNow(),
      switched = ru1.involuntaryContextSwitches - sw0,
      gcs = gcp.stop().statistics,
      gcMs = gcs.reduce((n, g) => n + g.cost / 1000, 0),
      took = inTick.m;
    inTick.m = null;
    w.ms += dt;
    w.ticks++;
    w.each.push(dt);
    const st0 = this.st,
      // (every man with a beat this tick: how many, the ball's among them or not)
      beats = st0.players.filter((p) => st0.beat?.by?.[p.slot]),
      ball = beats.some((p) => p.slot === st0.ball.controller || p.slot === st0.ball.holder),
      kind =
        (st0.phase !== 'live' ? st0.phase + ' ' : '') +
        (!beats.length ? 'none' : `${beats.length} men${ball ? ' with the ball' : ''}`),
      bk = (w.beats[kind] ??= { ticks: 0, ms: 0, over: 0, worst: 0 });
    w.gc.ms += gcMs;
    if (dt > FRAME_MS) {
      w.gc.spikeMs += gcMs;
      if (dt - gcMs <= FRAME_MS) w.gc.only++;
      for (const g of gcs) w.gc.kinds[g.gcType] = (w.gc.kinds[g.gcType] ?? 0) + g.cost / 1000;
    }
    bk.ticks++;
    bk.ms += dt;
    bk.worst = Math.max(bk.worst, dt);
    if (dt > FRAME_MS) bk.over++;
    const when = () => {
      const c = Math.max(0, this.st.clock / 60);
      return `H${this.st.period} ${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`;
    };
    if (dt > w.worst.ms) w.worst = { ms: dt, at: when() };
    // a tick over the frame (16.7 ms) is a spike: noted in the play-by-play where it happened
    if (dt > FRAME_MS) {
      const top = Object.entries(took)
        .filter(([, v]) => v > 3)
        .sort((x, y) => y[1] - x[1]);
      for (const [n, v] of top) {
        const r = (w.spikeReads[n] ??= { spikes: 0, ms: 0, worst: 0 });
        r.spikes++;
        r.ms += v;
        r.worst = Math.max(r.worst, v);
      }
      if (cpuMs < dt / 2) {
        w.stopped++;
        w.stoppedMs += dt;
        w.stolenMs += (box1.steal - box0.steal) * 10;
      }
      const line =
        `${when()} SPIKE ${dt.toFixed(1)} ms [${kind}]` +
        ` cpu ${cpuMs.toFixed(1)} ms (user ${(cpu.user / 1000).toFixed(1)}, system ${(cpu.system / 1000).toFixed(1)}),` +
        ` page faults ${ru1.minorPageFault - ru0.minorPageFault}/${ru1.majorPageFault - ru0.majorPageFault},` +
        ` taken off ${switched}x, waited ${ru1.voluntaryContextSwitches - ru0.voluntaryContextSwitches}x,` +
        ` load ${require('node:os').loadavg()[0].toFixed(1)},` +
        ` machine: ${machineSaid(box0, box1)},` +
        ` v8: ${v8Said(v8At)}` +
        (gcMs >= 0.5
          ? ` gc ${gcMs.toFixed(1)} ms (${[...new Set(gcs.map((g) => g.gcType))].join('/')})`
          : '') +
        ' | ' +
        top
          .slice(0, 12)
          .map(([n, v]) => `${n} ${v.toFixed(0)}x${inTick.n[n] ?? 0}`)
          .join(', ');
      w.spikeWin.push({ from: us0, to: us1, line: w.pbp.length });
      w.pbp.push(line);
      fs.appendFileSync(PBP, line + '\n');
    }
    // a milestone each game minute: the clock, the score's events so far, the cost per tick
    const at = `H${this.st.period} ${Math.ceil(Math.max(0, this.st.clock) / 60 / 60)}`;
    if (at !== minute) {
      minute = at;
      progress(
        `games: half ${this.st.period}, ${Math.ceil(Math.max(0, this.st.clock) / 3600)} min left, ` +
          `${w.stretches} stretches, ${(w.ms / w.ticks).toFixed(1)} ms/tick, ` +
          `worst ${w.worst.ms.toFixed(1)} ms (${w.worst.at}), ` +
          `${w.each.filter((d) => d > FRAME_MS).length} over ${FRAME_MS} ms`,
      );
    }
    // the game's full play-by-play, every event as it happens (`runnerChecks` keeps it)
    const st = this.st,
      // (each man with the position he plays, so a turnover or a shot reads as whose it is)
      name = (i) =>
        i >= 0 && st.players[i] ? `${st.players[i].id} (${st.players[i].pos})` : undefined;
    for (const ev of this.events) {
      const { t, by, on, tick, ...rest } = ev,
        c = Math.max(0, st.clock / 60);
      // (a man's slot where the field names one: a rebound's `from` is metres off the rim)
      for (const k of ['from', 'to', 'assist', 'contestedBy', 'won', 'bumped'])
        if (typeof rest[k] === 'number' && !(t === 'rebound' && k === 'from'))
          rest[k] = name(rest[k]) ?? rest[k];
      // (and the men named inside a field: those a pass read pictured, the man nearest its
      // line, every man at the iron and the men round a rebounder)
      if (Array.isArray(rest.pictured)) rest.pictured = rest.pictured.map((i) => name(i) ?? i);
      if (Array.isArray(rest.helping)) rest.helping = rest.helping.map((i) => name(i) ?? i);
      if (Array.isArray(rest.covers))
        rest.covers = rest.covers.map(([i, c]) => [name(i) ?? i, name(c) ?? c]);
      if (Array.isArray(rest.reads))
        rest.reads = rest.reads.map(([i, ...v]) => [name(i) ?? i, ...v]);
      // (each man's hands on a shot: as it goes, and as the shot's read pictured them)
      if (Array.isArray(rest.hands))
        rest.hands = rest.hands.map(([i, ...v]) => [name(i) ?? i, ...v]);
      if (rest.seen && Array.isArray(rest.seen.hands))
        rest.seen = {
          ...rest.seen,
          hands: rest.seen.hands.map(([i, ...v]) => [name(i) ?? i, ...v]),
        };
      if (rest.near && typeof rest.near.d === 'number')
        rest.near = { ...rest.near, d: name(rest.near.d) ?? rest.near.d };
      if (Array.isArray(rest.men))
        rest.men = rest.men.map(
          ([i, d, m, on, his, off, front, v, mark, markOff, job, ball, why]) => [
            name(i) ?? i,
            d,
            m,
            ...(on >= 0 ? ['boxing ' + name(on)] : []),
            ...(his >= 0 ? ['his ' + name(his), off, front ? 'in front' : 'behind'] : []),
            'v ' + v,
            ...(mark >= 0 ? ['guards ' + name(mark), markOff] : []),
            ...(job
              ? [job.startsWith('into ') ? 'into ' + (name(Number(job.slice(5))) ?? job) : job]
              : []),
            'ball ' + ball,
            ...(why ? ['does ' + why] : []),
          ],
        );
      // (the shooter's nearest man and the man guarding him, by name)
      for (const k of ['nearest', 'guard'])
        if (Array.isArray(rest[k])) rest[k] = [name(rest[k][0]) ?? rest[k][0], rest[k][1]];
      // (each man at a shot as it goes, by name: engine jumpsAt)
      if (Array.isArray(rest.jumps))
        rest.jumps = rest.jumps.map(([i, ...m]) => [name(i) ?? i, ...m]);
      if (Array.isArray(rest.rivals))
        rest.rivals = rest.rivals.map(([i, ...more]) => [name(i) ?? i, ...more]);
      if (Array.isArray(rest.rounds))
        rest.rounds = rest.rounds.map(([o, d, k]) => [name(o) ?? o, name(d) ?? d, k]);
      w.events.push(ev);
      const line =
        `H${st.period} ${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')} ${t}` +
        (name(by) ? ` by ${name(by)}` : '') +
        (name(on) ? ` on ${name(on)}` : '') +
        (Object.keys(rest).length ? ' ' + JSON.stringify(rest) : '');
      w.pbp.push(line);
      fs.appendFileSync(PBP, line + '\n');
    }
    book.tick(this);
    lanes.tick(this);
    return out;
  };
  // every byte the game makes, kept or thrown away, sampled by where it was made (the
  // garbage the collector's pauses clear): the engine's own, by function
  // HOOPS_SAMPLERS=0 plays the game with both samplers off, to see what they cost
  const sampled = process.env.HOOPS_SAMPLERS !== '0';
  const heap = new (require('node:inspector').Session)();
  heap.connect();
  if (sampled) heap.post('HeapProfiler.startSampling', HEAP_SAMPLING);
  // and where the processor's time goes: a sampling profile through the whole game, read for
  // each spike's window (`spikeProfiles`)
  if (sampled) {
    heap.post('Profiler.enable');
    heap.post('Profiler.setSamplingInterval', { interval: PROFILE_US });
    heap.post('Profiler.start');
  }
  try {
    w.out = run();
  } finally {
    if (sampled)
      heap.post('Profiler.stop', (err, r) => {
        if (!err && r) spikeProfiles(w, r.profile);
      });
    if (sampled) heapFlush(heap, w, false);
    heap.disconnect();
    book.stop();
    G.HoopsGame.prototype.apply = apply;
    HE.HoopsLive.prototype.step = step;
    HE.HoopsLive.prototype.start = start;
    for (const [n, f] of timed) P[n] = f;
    for (const [module, n, f] of aiTimed) module[n] = f;
    // the full play-by-play kept in the run's logs, however far the game got
    fs.writeFileSync(PBP, w.pbp.join('\n') + (w.pbp.length ? '\n' : ''));
  }
  return w;
}
/** V8's log of its compiles and bail-outs over the game (`watchRunner`). */
const V8_LOG = path.resolve(__dirname, '../.sites-runtime/test-logs/live-hoops-game-v8.txt');
/** What V8's log says happened from byte `from` on (the spike's tick): its bail-outs (function
 *  and reason), and its compiles with the longest one's time. */
// what the machine did around a tick, read from the kernel: the processor time the host took
// from this virtual machine (`steal`, 10 ms jiffies over every processor), the game thread's own
// time on a processor and waiting in line for one (ns), and the time anything waited on the
// processor, on memory or on the disk (pressure stall totals, µs)
function machineNow() {
  const read = (f) => {
    try {
      return fs.readFileSync(f, 'utf8');
    } catch {
      return '';
    }
  };
  const cpu = read('/proc/stat').split('\n')[0].trim().split(/\s+/),
    sched = read('/proc/thread-self/schedstat').trim().split(/\s+/),
    // (the process's other threads, the collector's helpers among them: their time on a processor
    // and waiting in line for one, ns)
    me = String(fs.readFileSync('/proc/thread-self/stat', 'utf8').split(' ')[0]),
    helpers = fs.readdirSync('/proc/self/task').filter((t) => t !== me),
    helped = helpers.map((t) => read(`/proc/self/task/${t}/schedstat`).trim().split(/\s+/)),
    stall = (f) => Number(/some .*total=(\d+)/.exec(read(f))?.[1] ?? 0);
  return {
    steal: Number(cpu[8] ?? 0),
    ranNs: Number(sched[0] ?? 0),
    queuedNs: Number(sched[1] ?? 0),
    helpersRanNs: helped.reduce((n, h) => n + Number(h[0] ?? 0), 0),
    helpersQueuedNs: helped.reduce((n, h) => n + Number(h[1] ?? 0), 0),
    cpuStall: stall('/proc/pressure/cpu'),
    memStall: stall('/proc/pressure/memory'),
    ioStall: stall('/proc/pressure/io'),
  };
}
function machineSaid(a, b) {
  return (
    `host took ${(b.steal - a.steal) * 10} ms, thread ran ${((b.ranNs - a.ranNs) / 1e6).toFixed(1)} ms` +
    ` and queued ${((b.queuedNs - a.queuedNs) / 1e6).toFixed(1)} ms, its helper threads ran` +
    ` ${((b.helpersRanNs - a.helpersRanNs) / 1e6).toFixed(1)} ms and queued` +
    ` ${((b.helpersQueuedNs - a.helpersQueuedNs) / 1e6).toFixed(1)} ms, stalls cpu/mem/io ` +
    [b.cpuStall - a.cpuStall, b.memStall - a.memStall, b.ioStall - a.ioStall]
      .map((u) => (u / 1000).toFixed(1))
      .join('/') +
    ' ms'
  );
}
function v8Said(from) {
  let text = '';
  try {
    const fd = fs.openSync(V8_LOG, 'r'),
      size = fs.fstatSync(fd).size,
      buf = Buffer.alloc(Math.max(0, size - from));
    fs.readSync(fd, buf, 0, buf.length, from);
    fs.closeSync(fd);
    text = buf.toString();
  } catch {
    return 'no log';
  }
  const outs = [
      ...text.matchAll(/bailout \(kind: ([^,]+), reason: ([^)]+)\).*?<JSFunction (\S*)/g),
    ].map((m) => `${m[3] || '(anon)'} ${m[1]} ${m[2]}`),
    done = [
      ...text.matchAll(
        /completed (?:compiling|optimizing) .*?<JSFunction (\S*).*?took ([\d.]+), ([\d.]+), ([\d.]+) ms/g,
      ),
    ],
    slow = done
      .map((m) => [m[1], Number(m[2]) + Number(m[3]) + Number(m[4])])
      .sort((a, b) => b[1] - a[1])[0];
  return (
    `${outs.length} bail-outs${outs.length ? ` (${outs.slice(0, 4).join('; ')})` : ''}, ` +
    `${done.length} compiles${slow ? ` (longest ${slow[0]} ${slow[1].toFixed(1)} ms)` : ''}`
  );
}
/** How the game's bytes are sampled (`play`): one sample every 32 KB, kept or thrown away. */
const HEAP_SAMPLING = {
  samplingInterval: 32768,
  includeObjectsCollectedByMinorGC: true,
  includeObjectsCollectedByMajorGC: true,
};
/** How long one stretch of byte sampling runs before its samples are summed (ms of the run). */
const HEAP_EVERY_MS = 30000;
/** The byte samples so far summed into `w.alloc` by the live engine's function, and sampling
 *  started again when `again`. */
function heapFlush(heap, w, again) {
  heap.post('HeapProfiler.stopSampling', (err, r) => {
    if (err || !r) return;
    const by = (w.alloc ??= {}),
      walk = (n) => {
        const f = n.callFrame,
          file = f.url.split('/').pop();
        if (n.selfSize && /\/live\//.test(f.url)) {
          const k = `${f.functionName || '(anonymous)'} ${file}:${f.lineNumber + 1}`;
          by[k] = (by[k] ?? 0) + n.selfSize;
        }
        for (const c of n.children) walk(c);
      };
    walk(r.profile.head);
  });
  if (again) heap.post('HeapProfiler.startSampling', HEAP_SAMPLING);
}
/** How often the game's sampling profile takes a sample (µs). */
const PROFILE_US = 200;
/**
 * Each spike's functions from the game's sampling profile: the ones its samples were in (`self`)
 * and the live engine's functions on their stacks (`in`), each with its milliseconds, put on the
 * spike's play-by-play line; and the self time summed over every spike (`SPIKE SELF`).
 */
function spikeProfiles(w, prof) {
  const nodes = new Map(),
    parent = new Map(),
    key = (n) =>
      `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
  for (const n of prof.nodes) {
    nodes.set(n.id, n);
    for (const c of n.children ?? []) parent.set(c, n.id);
  }
  const wins = w.spikeWin,
    per = wins.map(() => ({ self: {}, in: {}, n: 0 })),
    all = {};
  let t = prof.startTime,
    k = 0;
  for (let i = 0; i < prof.samples.length; i++) {
    const dt = prof.timeDeltas[i] ?? 0;
    t += dt;
    while (k < wins.length && wins[k].to < t) k++;
    if (k >= wins.length) break;
    if (t < wins[k].from) continue;
    const ms = (prof.timeDeltas[i + 1] ?? dt) / 1000,
      at = per[k],
      leaf = nodes.get(prof.samples[i]),
      self = key(leaf);
    at.n++;
    at.self[self] = (at.self[self] ?? 0) + ms;
    all[self] = (all[self] ?? 0) + ms;
    const seen = new Set();
    for (let id = leaf.id; id !== undefined; id = parent.get(id)) {
      const n = nodes.get(id);
      if (!/\/live\//.test(n.callFrame.url)) continue;
      const kk = key(n);
      if (seen.has(kk)) continue;
      seen.add(kk);
      at.in[kk] = (at.in[kk] ?? 0) + ms;
    }
  }
  const top = (m, n) =>
    Object.entries(m)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([f, v]) => `${f} ${v.toFixed(0)}`)
      .join(', ');
  wins.forEach((win, i) => {
    const p = per[i];
    w.pbp[win.line] +=
      p.n === 0 ? ' || no samples' : ` || self: ${top(p.self, 6)} | in: ${top(p.in, 10)}`;
  });
  w.spikeSelf = all;
}
/** The game runner over the whole game `watchRunner` saw: halftime, media timeouts, subs, the
 *  final, its team box and real rates, and the engine's cost per tick. */
function runnerChecks({
  game: g,
  breaks,
  firstTip,
  attack,
  ticks,
  ms,
  each,
  worst,
  events,
  spikeReads,
  beats,
  gc,
  alloc,
  stopped,
  stoppedMs,
  stolenMs,
  starts,
  spikeSelf,
  book,
}) {
  // the game's data, as it was played: the turnovers and passes counted from its play-by-play
  // (kept whole in the run's logs, `watchRunner`)
  const count = (list) => {
    const n = {};
    for (const k of list) n[k] = (n[k] ?? 0) + 1;
    return JSON.stringify(n);
  };
  console.log(`EVENTS ${count(events.map((ev) => ev.t))}`);
  console.log(
    `TURNOVERS ${count(events.filter((ev) => ev.t === 'turnover').map((ev) => ev.kind ?? '?'))}`,
  );
  // (each team timeout and what it was for: a staff's run or gassed five, else the clock or a
  // set play, hoops-game.ts staffBreak)
  console.log(
    `TIMEOUTS ${count(breaks.filter((b) => b.kind === 'timeout').map((b) => `${b.team}:${b.why ?? 'clock'}`))}`,
  );
  // every man at a shot as it went (engine jumpsAt): his calls, and of the men up at it how
  // late their hands got to the middle of the swing, how far off the shooter they were, how deep
  // into the ball the hand got, whether it was on the shooter's arm and whether he came down on him
  {
    const at = events.filter((ev) => ev.t === 'contest').flatMap((ev) => ev.jumps ?? []),
      up = at.filter((j) => j[4] > 0.05 || j[1] === 'swing'),
      mid = (v) => {
        const o = v.filter(Number.isFinite).sort((x, y) => x - y);
        return o.length ? o[o.length >> 1] : null;
      };
    console.log(
      `JUMPS calls ${count(at.map((j) => j[1]))} up ${up.length}` +
        ` late ${mid(up.map((j) => j[2]))} s feet ${mid(up.map((j) => j[3]))} m` +
        ` hand ${mid(up.map((j) => j[5]))} m (into ball ${up.filter((j) => j[5] >= 0).length},` +
        ` on it ${up.filter((j) => j[5] > -0.12).length}) on arm ${up.filter((j) => j[6] <= 0).length}` +
        ` lands on him ${up.filter((j) => j[7] <= 0).length}`,
    );
  }
  console.log(`PASSES ${events.filter((ev) => ev.t === 'pass').length}`);
  const h = g.home.school,
    a = g.away.school,
    ids = (school) => new Set(g.team(school).roster.map((r) => r.player.id));
  // the game's team box, kept in the run's log for the next engine audit to read
  const keys = [
    'PTS',
    'FGM',
    'FGA',
    'TPM',
    'TPA',
    'FTM',
    'FTA',
    'ORB',
    'DRB',
    'AST',
    'STL',
    'BLK',
    'TOV',
    'PF',
  ];
  for (const school of [h, a]) {
    const mine = ids(school),
      sum = keys.map((k) =>
        Object.entries(g.box).reduce((n, [id, l]) => n + (mine.has(id) ? l[T[k]] : 0), 0),
      );
    console.log(`BOX ${school} ${keys.map((k, i) => `${k} ${sum[i]}`).join(' ')}`);
  }
  // the engine's own cost per tick in this same game (the frame is 16.7 ms, and it must also
  // hold the models and their animation)
  console.log(`SPEED ${(ms / ticks).toFixed(2)} ms a tick over ${ticks} ticks`);
  // (the whole book's own time, left out of the ticks', and its size)
  if (book)
    console.log(
      `BOOK ${book.lines} ticks, ${(book.bytes / 1e6).toFixed(1)} MB gzip, its own ${(book.ms / ticks).toFixed(2)} ms a tick (left out of SPEED)`,
    );
  // (the stretches' starts, never a tick: the longest is the device's first, with its warm-up)
  if (starts)
    console.log(`STARTS ${starts.n}, the longest ${starts.worst.toFixed(0)} ms (the warm-up's)`);
  // and its spikes: the slowest ticks, and how many go over the budget and the frame
  const sorted = [...each].sort((a, b) => a - b),
    pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  console.log(
    `SPIKES p99 ${pct(0.99).toFixed(1)} ms, p99.9 ${pct(0.999).toFixed(1)} ms, ` +
      `worst ${worst.ms.toFixed(1)} ms at ${worst.at}, ` +
      `${each.filter((d) => d > 10).length} ticks over 10 ms, ` +
      `${each.filter((d) => d > FRAME_MS).length} over ${FRAME_MS} ms`,
  );
  // the spikes in which the process ran under half the time that passed: the machine took the
  // processor off it, not the engine's own work
  console.log(
    `SPIKES STOPPED ${stopped ?? 0} of them by the machine (process ran under half), ` +
      `${(stoppedMs ?? 0).toFixed(0)} ms in all, the host took ${(stolenMs ?? 0).toFixed(0)} ms of processor in them`,
  );
  // the functions the spikes' processor time was in, summed over them (the sampling profile)
  for (const [f, v] of Object.entries(spikeSelf ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15))
    console.log(`SPIKE SELF ${f} ${v.toFixed(1)} ms`);
  // where the spikes' time went, read by read (each read's time with what it calls)
  for (const [n, r] of Object.entries(spikeReads ?? {})
    .sort((x, y) => y[1].ms - x[1].ms)
    .slice(0, 30))
    console.log(
      `SPIKE READS ${n} in ${r.spikes} spikes, ${r.ms.toFixed(0)} ms, worst ${r.worst.toFixed(0)} ms`,
    );
  if (gc)
    console.log(
      `GC ${gc.ms.toFixed(0)} ms over the game, ${gc.spikeMs.toFixed(0)} ms inside spikes, ` +
        `${gc.only} spikes over the frame only by it; in spikes by kind ${JSON.stringify(
          Object.fromEntries(Object.entries(gc.kinds).map(([k, v]) => [k, Math.round(v)])),
        )}`,
    );
  // what the engine made over the game, by the function that made it (MB, and per tick in KB):
  // what the collector has to clear
  if (alloc) {
    const total = Object.values(alloc).reduce((n, v) => n + v, 0);
    console.log(
      `ALLOC engine ${(total / 1e6).toFixed(0)} MB over the game, ${(total / ticks / 1e3).toFixed(1)} KB a tick`,
    );
    for (const [k, v] of Object.entries(alloc)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 40))
      console.log(`ALLOC ${k} ${(v / 1e6).toFixed(0)} MB (${((100 * v) / total).toFixed(1)}%)`);
  }
  // each kind of beat: how many ticks, their cost and how many went over the frame
  for (const [k, b] of Object.entries(beats ?? {}).sort((x, y) => y[1].over - x[1].over))
    console.log(
      `BEATS ${k}: ${b.ticks} ticks, ${(b.ms / b.ticks).toFixed(2)} ms mean, ` +
        `${b.over} over ${FRAME_MS} ms, worst ${b.worst.toFixed(0)} ms`,
    );
  // the same game against the real game's rates (tests/hoops-real.cjs): one game tells a rate
  // that makes sense from one that is broken, never the real one to the percent, so the bands
  // are wide; every rate is logged for the next audit with the real one beside it
  const { rates, nearReal } = require('./hoops-real.cjs'),
    D = require(path.resolve(dir, 'hoops/data.js')),
    got = rates(Object.values(g.box), 2),
    real = D.facts('mbb').calib;
  for (const k of Object.keys(got)) console.log(`RATE ${k} ${got[k].toFixed(4)} real ${real[k]}`);
  assert.equal(firstTip, 'tip', 'the game opens with a jump ball');
  assert.ok(g.over, 'the game ends');
  assert.notEqual(g.score[h], g.score[a], 'never tied at the end');
  assert.equal(breaks.at(-1).kind, 'final');
  assert.equal(breaks.filter((b) => b.kind === 'half').length, 1);
  assert.equal(attack.after[h], -attack.before[h], 'the teams switch ends');
  for (const period of [1, 2]) {
    const media = breaks.filter((b) => b.kind === 'media' && b.period === period).length;
    assert.ok(media >= 2 && media <= 4, `half ${period}: ${media} media timeouts`);
  }
  assert.ok(g.arrow === h || g.arrow === a, 'the arrow points somewhere');
  // five on the floor the whole way: about 200 minutes a team (more with overtime)
  const regulation = breaks.some((b) => b.kind === 'overtime') ? 225 : 200;
  for (const school of [h, a]) {
    const mine = ids(school),
      lines = Object.entries(g.box).filter(([id]) => mine.has(id));
    const min = lines.reduce((n, [, l]) => n + l[T.MIN], 0);
    assert.ok(Math.abs(min - regulation) <= 6, `${school} played ${min} minutes`);
    const used = lines.filter(([, l]) => l[T.MIN] > 0).length;
    assert.ok(used > 5, `${school}: the staff subs (${used} played)`);
  }
  nearReal(
    got,
    real,
    ['poss', 'ppg', 's3', 'p3', 'p2', 'ftr', 'ft', 'tov', 'orb', 'ast', 'pf'],
    0.4,
  );
  nearReal(got, real, ['stl', 'blk'], 0.6);
}

/** The game's pass reads against its play (`laneCheck`), kept for their own test. */
let laneResult = null;
/** Whether the game was played to its end with its book written, for the read check. */
let booked = false;

test("a real game: the person's scheduled game, left before the tip, played by the staffs and kept", () => {
  let w = zags();
  for (let i = 0; i < 40 && !HL.nextLive(w, 'mbb')?.ready; i++)
    w = E.act(w, { type: 'advance', until: 'event' });
  const live = HL.nextLive(w, 'mbb');
  assert.ok(live?.ready, 'the first game is up');
  assert.ok([live.home, live.away].includes('Spokane'));
  w = E.act(w, HL.toGameDay(w.hoops.mbb, live));
  assert.equal(CAL.today(w), CAL.abs(w.hoops.mbb.year, live.wk));
  const opts = HL.liveOptions(w, live);
  for (const side of [opts.home, opts.away]) {
    assert.equal(side.starters.length, 5);
    const numbers = side.roster.map((r) => r.number);
    assert.equal(new Set(numbers).size, numbers.length, `${side.school}: one number a man`);
    const share = Object.values(side.minutes).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(share - 200) < 0.5, `${side.school}: the rotation fills 200 minutes`);
  }
  assert.deepEqual(opts, HL.liveOptions(w, live), 'the same game every time it is built');
  // the person leaves it before the tip: the world plays it all with the two staffs (the file's
  // one whole game, the engine measured staff against staff; a person's stretches played again
  // from the record are checked in live-hoops-games)
  const game = new G.HoopsGame(opts),
    tape = new R.Tape('Spokane');
  play(game, tape, 0, thumbs(3));
  const record = JSON.parse(JSON.stringify(tape.record(game)));
  // another school's game, or a record from someone else, is turned away
  assert.throws(
    () => E.act(w, { type: 'hoopsLive', sport: 'mbb', key: 'g0', record }),
    /isn’t ready|your own/,
  );
  assert.throws(
    () =>
      E.act(w, {
        type: 'hoopsLive',
        sport: 'mbb',
        key: live.key,
        record: { ...record, sides: { Washington: record.sides.Spokane } },
      }),
    /not valid/,
  );
  const before = w.hoops.mbb.players
      .filter((p) => p.school === 'Spokane')
      .map((p) => [p.id, [...p.st]]),
    coach = { ...w.hoops.mbb.programs.Spokane.coach };
  // the run's one whole game: the world plays it again from the record and the staffs finish it,
  // and the runner is watched through it, stretch by stretch (`watchRunner`)
  const watched = watchRunner(() =>
      E.act(w, { type: 'hoopsLive', sport: 'mbb', key: live.key, record }),
    ),
    after = watched.out;
  // (the pass read against the play is its own test, below: it fails or passes whatever else in
  // the game does, since what else fails may be from the very calls it checks)
  laneResult = watched.lanes;
  booked = true;
  runnerChecks(watched);
  const i = Number(live.key.slice(1)),
    g = after.hoops.mbb.games[i];
  assert.ok(g.hs !== undefined && g.as !== undefined, 'the game is finished and kept');
  const box = after.hoops.mbb.boxes.find((b) => b.id === g.box);
  assert.ok(box, 'the box score is kept');
  const points = (lines) => lines.reduce((n, l) => n + l.s[T.PTS], 0);
  assert.equal(points(box.home), g.hs, 'the home score is its men’s points');
  assert.equal(points(box.away), g.as, 'the away score is its men’s points');
  assert.equal(
    box.periods[0].reduce((a, b) => a + b, 0),
    g.hs,
    'the home periods add up to its score',
  );
  assert.ok(box.recap.includes(String(Math.max(g.hs, g.as))));
  // the staffs sub from their reads: five men the whole game, and the bench plays
  const length = 40 + Math.max(0, box.periods[0].length - 2) * 5;
  for (const [school, lines] of [
    [g.h, box.home],
    [g.a, box.away],
  ]) {
    const total = lines.reduce((n, l) => n + l.s[T.MIN], 0);
    assert.ok(Math.abs(total - 5 * length) < 0.01, `${school}: five men the whole game`);
    assert.ok(
      lines.some((l) => !l.starter && l.s[T.MIN] > 0),
      `${school}: the staff swaps from its reads`,
    );
    for (const l of lines) assert.equal(l.s[T.GP], l.s[T.MIN] > 0 || l.starter ? 1 : 0);
  }
  for (const [id, st] of before) {
    const p = after.hoops.mbb.players.find((x) => x.id === id),
      line = [...box.home, ...box.away].find((l) => l.id === id);
    assert.deepEqual(
      p.st,
      st.map((v, k) => v + (line ? line.s[k] : 0)),
      `${p.name}: his line goes into his season`,
    );
  }
  const won = g.hs > g.as === (g.h === 'Spokane'),
    c = after.hoops.mbb.programs.Spokane.coach;
  assert.equal(c.wins + c.losses, coach.wins + coach.losses + 1);
  assert.equal(c.wins, coach.wins + (won ? 1 : 0));
  E.validateWorld(after);
  // played once: it can't be played again, and the week sims everyone else's games
  assert.throws(() => E.act(after, { type: 'hoopsLive', sport: 'mbb', key: live.key, record }));
  assert.notEqual(HL.nextLive(after, 'mbb')?.key, live.key);
  const later = E.act(after, { type: 'advance', until: 'week' });
  assert.equal(later.hoops.mbb.games[i].hs, g.hs, 'the week keeps the live result');
});

// every pass's read in that same game against the play, man by man: whether each man of theirs
// goes for it or stays on his man, the read's call and his own (`laneCheck`); a call that differs
// beyond the read's error fails, on its own, whatever else the game failed on
test('the pass read calls each man of theirs as he plays it, the whole game', () => {
  assert.ok(laneResult, 'the game was played to its end');
  laneResult.close();
  const o = laneResult.out;
  console.log(
    `LANES ${o.passes} passes, ${o.men} calls, ${o.same} the same, ` +
      `${o.within.length} differ inside the read's error, ${o.beyond.length} beyond it, ` +
      `${o.over.length} read on a beat after the pass was over in play`,
  );
  for (const r of [...o.beyond, ...o.within]) console.log(`LANE ${JSON.stringify(r)}`);
  for (const r of o.over) console.log(`LANE OVER ${JSON.stringify(r)}`);
  assert.ok(o.men > 0, 'the game had passes read');
  assert.equal(
    o.beyond.length,
    0,
    `the pass read called ${o.beyond.length} men differently from the play beyond its error`,
  );
});

// every other read in that same game against the play (`readCheck`, live-hoops-reads.cjs): each
// spot read against where the man or the ball really got to, each time read against when it
// really happened, each chance read against how often it did; every kind listed, and a kind off
// past its margin fails, on its own, whatever else the game failed on
test('every read in the game holds against the play, the whole game', async () => {
  assert.ok(booked, 'the game was played to its end');
  const r = await readCheck(BOOK, {
      hoopX: HC.HOOP_X,
      rimRange: HC.AT_RIM,
      guardAngle: HE.GUARD_ANGLE,
      guardDrift: HE.GUARD_DRIFT,
    }),
    f = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
  for (const [k, s] of Object.entries(r.kinds))
    console.log(
      `READ ${s.fails ? 'FAIL' : 'ok  '} ${k}: ${s.n} reads over ${s.trips} trips, mean miss ` +
        `${f(s.miss)} ${s.unit} (se ${f(s.se)}, rms ${f(s.rms)})` +
        (s.readRate !== undefined ? `, read ${f(s.readRate)} real ${f(s.realRate)}` : '') +
        (s.fails ? ` worst ${JSON.stringify(s.worst.slice(0, 3))}` : ''),
    );
  assert.ok(Object.keys(r.kinds).length > 0, 'the game had reads to hold');
  assert.deepEqual(r.fails, [], `${r.fails.length} read kinds off the play: ${r.fails.join(', ')}`);
});
