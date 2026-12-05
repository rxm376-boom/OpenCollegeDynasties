// Every read that pictures another man, held against what that man really did (the whole
// game's book, tests/live-football-book.cjs). Spot reads against where the man really got to,
// time reads against when it really happened, yes/no reads against what really happened. A
// read kind off past its margin fails the game: its counts, its miss and the worst ticks.
//
// The reads, and where their picture holds (what each read says it pictures):
// - `ahead(r, t)`: where a man on a route is `t` from now. Holds while the passer still has the
//   ball, up to the throw's release (from there the man plays the ball).
// - `routeSeen(d, r, n, lag)`: where a man playing a route sees the man on it `n` ticks from
//   now. Holds the same.
// - `played(r, d, seen, t)`: where the passer pictures a defender `t` from now (his picture
//   `seen` and the way the defender's play takes him from it). Holds while the passer has the
//   ball, and once he starts a throw, up to the defender's reaction to it.
// - `rushClock(qb)`, a free rusher: how long his legs take to get him in a tackle's reach of
//   the passer. Held against the tick he really gets there, while the passer has the ball.
// - `rushClock(qb)`, a rusher in a block: the odds his tries get him off it in the next second.
//   Held against how many really are off it a second later.
// - `handsFirst(d, r, until)`: the tick a man's hands get to a pass in the air. Held against
//   the tick his catch had his hands on it (his catch move's start and its `secure` marker).
// - `takesHigh(r, ...)` as a defender reads it (under `handsFirst`): whether the man takes it up
//   high. Held against the catch he went up for.
// - `throwOdds(qb, r, ...)` for the throw he makes, as he starts it: the odds it is picked off,
//   and caught by his own side. Held against what came of it.
// - `windowFor(qb, r, ...)` for the throw he makes, as he starts it: when and where it is caught
//   (against when the man's hands had it, and where the ball was then); where the ball is at
//   that time (against the real ball then, on the flight he threw it on: the flight itself; a
//   ball a hand has touched since is on a flight of its own); each defender's room on it
//   (how far short of his hands' reach of it he is, against the nearest his hands really got
//   to it while it was low enough to play).
// - `releaseSpot(qb, ...)` under that window: where the ball leaves his hand. Held against where
//   it really left it.
// - `usualKick()`: the kick as its rushers and cover read it (its swing given), booked by its
//   flight's length and where it comes down. Held against the real kick's hang and landing.
// - `onWay(c, x, z, vx, vz, t)` from where the man is now, as another man pictures him (a man
//   weighing his own way pictures no other man): where he is `t` on, running on his way.
//   Held against where he really got to, while he stays on his way: on his feet, out of a block,
//   nobody of the other side in a tackle's reach of him, in a live snap.
// - `see(p, o)`: where a man sees another now. Held against where the man is now.
// - `judgedAt(p, t)`: where a man's eyes have the ball in the air at tick `t`. Held against the
//   ball then, while it is still on that flight.
// - `cutOffIn(p, c, ...)` from where the man is now: how long till the chaser meets him on his
//   way. Held against the tick the chaser really had him in reach, when he did.
// - `shedOdds(d, ...)`, a man in a block: the odds his tries get him off it in the next second.
//   Held against whether he really is off it a second later; a run read's, of a spot the ball
//   may get to, against whether he was off it when the ball got there.
// - `kickIn()`, `placeIn()`, `kickoffIn()`: how long till the foot meets the ball. Held against
//   the tick it did.
// - `snapLeft(to)` on a kick: how long till the snap gets to the man it goes to. Held against the
//   tick it got to his hands.
//
// The run, held from the man with the ball's own reads:
// - `runOn` under his look at the line (`pickStep`), his way in the open field (`openWay`) and a
//   passer's lanes on the run (`laneStep`), for the lane or way he takes: the yards it reads
//   (each man who meets him on it, the tackle there, the yards each leaves), against the yards
//   he really got from the same spot (held at the goal line), while he runs that way up to the
//   first try on him in a second (a read is of the way it pictures); when the first man gets to him,
//   against the first tick a man of the other side had him in a tackle's reach with nobody of
//   the carrier's between them; and each man
//   it has getting to him within a second (his share of it: the odds he is still up by then),
//   against whether the man really did while he was still up (one there only after a tackle
//   brought him down is not), the men it never had who did as much.
// - The tackle: `heldHere` is the contest if the tackler commits now, within one windup.
//   The run read's own odds and the yards after a hold are matched over the run it pictures.
// - `tackleIn(d, c, wait)`: whether a man gets to contact within the wait and the tackle's steps.
//   A broken grip counts as contact. A whiff does not.
// - `blockedReach(p)`: when a man in a block has him in his arm's reach. Held against the tick
//   one did.
// - `diveMakes(p, ...)`: whether his dive gets him to the sticks or the goal line. Held against
//   where the ball stopped, when he dove.
// - `afterCatch` for the throw he makes (as he starts it): the run after the catch. Held against
//   the yards the catcher really ran on from the catch. `returnRun`: a returner's run from where
//   he fields it, against the yards he really ran back.
// - `coverOn`: when the first cover man is on a returner fielding a kick at its spot. Held against
//   the tick one was in a jar's reach of him while he was still there; with nobody on him by the
//   time he has it and has run off the spot, only a read that had a man there sooner is held
//   (against that tick, the soonest the real time can be). And whether one is on him at all
//   before he is off the spot, as the read has it, against whether one was.
//
// The option and the mesh:
// - `give(qb, ...)`, the read at the mesh (its key, `keyShows`): the give says the back beats the
//   key to his way at the line, the keep that the key gets there first. Held against the race
//   itself, as the end's own call is (`edgeRead`): whether the key, free of blocks, had the back
//   in reach before the back was over the line (or brought down by another man first).
// - `edgeRead(p)` (the end's own call, the snap's `edge`): squeezing the dive, he gets to the
//   back's way first. Held against whether he had the back in reach before the back was over the
//   line. `squeezes(p)` as another man reads it: against the end's own call.
// - `meshSeen(p)`: the back a defender sees at the mesh. Held against the snap's mesh back.
// - `pitchThreat(p, c)`: the pitch man a defender takes. Held against the man a pitch went to.
// - `keyOnHim(p, key, ...)`: the key on the passer before a ball he starts would be gone. Held
//   against whether the key had him in reach by then.
//
// The defense:
// - `reads` (the run or pass call, `keyRead`) once the play shows it: the ball thrown, or the man
//   with it at the line. Held against what the play was.
// - `flow` (the run's side, `flowSeen`) as the man with it gets to the line. Held against the
//   side the run went.
// - `meetRun` (the run that hurts most: the carrier squared to the goal, or on along a way, at
//   his full stride; a deep chaser's leverage spot, `meetSpot`, is the better of two of these): a
//   chaser's spot on the carrier. Held against where he really had him (his tackle started on
//   him, or a wrap's lineup and his arm off him, as the read and `pursue` have it), when he was
//   the first to within a second and a half with the carrier running that run flat out. (A chaser's cut-off,
//   `cutSpot`, is the man on his way, `onWay`, at the cut-off's time, `cutOffIn`: both held.)
// - `blockerComing(p, ...)`: the blocker a man sees coming. Held against whether that blocker
//   was on him within a second.
//
// The line, the receivers, the catch:
// - `pickRusher(p, ...)`: the rusher a lineman takes. Held against whether that man rushed
//   (over the line into the backfield, or in a block with the line) within a second and a half,
//   while the passer still has it in his pocket (a man not come when the play or the pocket ends
//   has shown nothing either way).
//   `climbTo(...)`: the backer a lineman climbs to, against the next man off the line the play
//   sends him after within two (a man of the line coming into his gap is his rule's block first,
//   not the climb's).
// - `readCover(p)`: man or zone at the top of the stem. Held against whether a man was on him in
//   man coverage, past the misses his reading gives (the odds he reads it right, booked with it).
// - `aloneOdds(r, ...)` for the throw he makes: the odds the man catches it with nobody on it.
//   Held against his catch, when he went for it and no defender touched it.
const fs = require('node:fs'),
  zlib = require('node:zlib'),
  readline = require('node:readline');

const HZ = 60;
/** A read made on a tick sees the men as the tick before left them (the tick counts on first,
 *  then the men move): its "now". */
const OFF = -1;
/** A spot read whose mean miss along the man's own way, or across it, is past this fails, yards.
 *  @rule: half a yard, under a stride: the miss a man feels in a throw's window or a chase */
const SPOT_MARGIN = 0.5;
/** A time read whose mean miss is past this fails, seconds. @rule: under a reaction */
const TIME_MARGIN = 0.15;
/** A yes/no or odds read whose rate is off the real rate by more than this fails.
 *  @rule: one call in ten */
const RATE_MARGIN = 0.1;
/** And only when its miss is this many standard errors out (the snaps' own spread), so the dice
 *  and a man's read error (his margin, from his awareness) don't fail it. @rule */
const SURE = 3;
/** A yards read (a run's) whose mean miss is past this fails, yards. @rule: a yard, the least
 *  a run's yards are felt by */
const GAIN_MARGIN = 1;
/** A call (one of two or more ways a man reads the play, with no odds of its own) wrong more
 *  often than this, once the play has shown it, fails. @rule: one call in five */
const CALL_MARGIN = 0.2;
/** A way's step in the open field (`openWay`: a quarter turn over six ways), radians: a man
 *  running within it of a way is running that way. */
const WAY_STEP = Math.PI / 2 / 6;
/** How far on a run read's men are held: the men it has getting to him within this, seconds.
 *  @rule: a second, before his next looks have changed the lane */
const MEET_WITHIN = 1;
/** A tackle tried on a man within this of a read of it, seconds. @rule: a tackle's own steps */
const TACKLE_WITHIN = 1;
/** Snaps a read kind needs before it can fail. @rule */
const LEAST = 8;
/** A free rusher's clock is held only up to this far out, seconds. @rule: a pocket's life */
const CLOCK_MOST = 4;
/** Catch moves up high and at the chest or under it (the high-catch read's yes and no). */
const HIGH = new Set(['catch-high', 'catch-leap']),
  LOW = new Set(['catch-chest', 'catch-run', 'catch-low', 'catch-dive']);

const slotOf = (v) => (typeof v === 'string' && v[0] === '#' ? Number(v.slice(1)) : -1);

/** A kind's tally: each sample's miss by its snap, so the spread is the snaps' own. */
function tally() {
  return { n: 0, snaps: new Map(), worst: [], sum: 0, sq: 0, sumB: 0 };
}
function add(t, snap, miss, ex, extra = 0) {
  t.n++;
  t.sum += miss;
  t.sq += miss * miss;
  t.sumB += extra;
  const row = t.snaps.get(snap) ?? [0, 0];
  row[0] += miss;
  row[1]++;
  t.snaps.set(snap, row);
  t.worst.push([Math.abs(miss), ex]);
  if (t.worst.length > 64) {
    t.worst.sort((a, b) => b[0] - a[0]);
    t.worst.length = 8;
  }
}
/** The mean miss and its standard error over the snaps (each snap's own mean, weighed alike). */
function summary(t) {
  const means = [...t.snaps.values()].map(([s, n]) => s / n),
    m = means.reduce((a, b) => a + b, 0) / (means.length || 1),
    v = means.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, means.length - 1),
    se = Math.sqrt(v / Math.max(1, means.length));
  t.worst.sort((a, b) => b[0] - a[0]);
  return {
    n: t.n,
    snaps: means.length,
    miss: m,
    se,
    rms: Math.sqrt(t.sq / (t.n || 1)),
    worst: t.worst.slice(0, 5).map((w) => w[1]),
  };
}

/**
 * Reads the book at `file` and holds every read in it against the play. `MOVES` gives the catch
 * moves' `secure` markers, `reach` a tackle's reach (TACKLE_REACH). Returns each kind's counts
 * and miss, and the kinds that fail.
 */
async function mismatch(
  file,
  {
    MOVES,
    reach,
    reachUp = 2.75,
    height: avgHeight = 74 / 36,
    lineFront = 1,
    neutral = 0.6,
    downDepth = 0.5,
    lineup = 1,
    keyLine = 2.5,
    half = 50,
  },
) {
  const contactWindow =
    (1 +
      Math.max(
        ...Object.entries(MOVES)
          .filter(([move]) => move.startsWith('tackle-'))
          .map(([, move]) => move.markers?.contact ?? 0),
      )) /
    HZ;
  const kinds = {
    'ahead (along)': tally(),
    'ahead (across)': tally(),
    'routeSeen (along)': tally(),
    'routeSeen (across)': tally(),
    'played (along)': tally(),
    'played (across)': tally(),
    'rushClock free legs': tally(),
    'rushClock shed odds': tally(),
    handsFirst: tally(),
    takesHigh: tally(),
    'throwOdds pick': tally(),
    'throwOdds caught': tally(),
    'windowFor catch time': tally(),
    'windowFor catch spot (along)': tally(),
    'windowFor catch spot (across)': tally(),
    'windowFor ball at the catch time (along)': tally(),
    'windowFor ball at the catch time (across)': tally(),
    'windowFor defender room': tally(),
    'releaseSpot (along)': tally(),
    'releaseSpot (across)': tally(),
    'usualKick hang': tally(),
    'usualKick landing (along)': tally(),
    'usualKick landing (across)': tally(),
    'onWay (along)': tally(),
    'onWay (across)': tally(),
    'see (along)': tally(),
    'see (across)': tally(),
    'judgedAt (along)': tally(),
    'judgedAt (across)': tally(),
    'cutOffIn meet time': tally(),
    'shedOdds off in a second': tally(),
    'kick contact time': tally(),
    'snapLeft on a kick': tally(),
    'runOn yards: at the line (pickStep)': tally(),
    'runOn yards: in the open field (openWay)': tally(),
    'runOn yards: a passer on the run (laneStep)': tally(),
    'runOn first hit time': tally(),
    'runOn men it has getting to him': tally(),
    'runOn the first man to him, one it never had': tally(),
    'heldOdds the tackle holds (run read)': tally(),
    'heldHere the tackle holds': tally(),
    'slideOn yards after the hit': tally(),
    'tackleIn his arms on him': tally(),
    'blockedReach a blocked arm on him': tally(),
    'diveMakes the dive gets there': tally(),
    'afterCatch yards after the catch (the throw made)': tally(),
    'returnRun yards on the return': tally(),
    'coverOn first cover man on the returner': tally(),
    'coverOn a cover man on him while he fields it': tally(),
    'give the key first to the back, as read': tally(),
    'edgeRead the end first to the back': tally(),
    'squeezes the end squeezing, as another reads him': tally(),
    'meshSeen the back at the mesh': tally(),
    'pitchThreat the pitch man': tally(),
    'keyOnHim the key on the passer': tally(),
    'keyRead run or pass, once it shows': tally(),
    'flowSeen the run side': tally(),
    'meetRun spot (along)': tally(),
    'meetRun spot (across)': tally(),
    'blockerComing the blocker on him': tally(),
    'pickRusher the man he takes rushes': tally(),
    'climbTo the backer he climbs to': tally(),
    'readCover man or zone': tally(),
    'aloneOdds an open man catches it': tally(),
  };
  const unit = {
    'rushClock free legs': 's',
    'rushClock shed odds': 'rate',
    handsFirst: 's',
    takesHigh: 'rate',
    'throwOdds pick': 'rate',
    'throwOdds caught': 'rate',
    'windowFor catch time': 's',
    'usualKick hang': 's',
    'cutOffIn meet time': 's',
    'shedOdds off in a second': 'rate',
    'kick contact time': 's',
    'snapLeft on a kick': 's',
    'runOn yards: at the line (pickStep)': 'gain',
    'runOn yards: in the open field (openWay)': 'gain',
    'runOn yards: a passer on the run (laneStep)': 'gain',
    'runOn first hit time': 's',
    'runOn men it has getting to him': 'rate',
    'runOn the first man to him, one it never had': 'rate',
    'heldOdds the tackle holds (run read)': 'rate',
    'heldHere the tackle holds': 'rate',
    'slideOn yards after the hit': 'gain',
    'tackleIn his arms on him': 'rate',
    'blockedReach a blocked arm on him': 's',
    'diveMakes the dive gets there': 'rate',
    'afterCatch yards after the catch (the throw made)': 'gain',
    'returnRun yards on the return': 'gain',
    'coverOn first cover man on the returner': 's',
    'coverOn a cover man on him while he fields it': 'rate',
    'give the key first to the back, as read': 'rate',
    'edgeRead the end first to the back': 'rate',
    'squeezes the end squeezing, as another reads him': 'call',
    'meshSeen the back at the mesh': 'call',
    'pitchThreat the pitch man': 'call',
    'keyOnHim the key on the passer': 'rate',
    'keyRead run or pass, once it shows': 'call',
    'flowSeen the run side': 'call',
    'blockerComing the blocker on him': 'rate',
    'pickRusher the man he takes rushes': 'rate',
    'climbTo the backer he climbs to': 'rate',
    'readCover man or zone': 'call',
    'aloneOdds an open man catches it': 'rate',
  };
  let f = null,
    I = null,
    snap = -1,
    lastK = Infinity,
    ticks = [],
    react = new Map(),
    build = new Map();
  const secure = (m) => (MOVES[m]?.markers?.secure ?? 0) | 0;

  const flushSnap = () => {
    if (ticks.length) judge(ticks, snap);
    ticks = [];
  };

  /** One snap: every read in it against its own play. */
  function judge(T, sn) {
    const at = new Map();
    T.forEach((t, i) => at.set(t.k, i));
    const pos = (k, slot) => {
      const i = at.get(k);
      return i === undefined ? null : T[i].men.get(slot);
    };
    // the throw: its windup's first tick (the man it is meant for picked) and its release
    let W = -1,
      R = -1;
    for (const t of T) {
      if (W < 0 && t.intended >= 0 && t.phase === 'live') W = t.k;
      if (R < 0 && t.state === 'pass') R = t.k;
    }
    // the passer has the ball from `k` through `to`, with the snap live
    const holds = (k, to) => {
      const i0 = at.get(k);
      if (i0 === undefined) return false;
      const qb = T[i0].qb;
      for (let k2 = k; k2 <= to; k2++) {
        const i = at.get(k2);
        if (i === undefined) return false;
        const t = T[i];
        if (t.phase !== 'live' || t.state !== 'held' || t.holder !== qb) return false;
      }
      return true;
    };
    // a catch move started in this flight: the man, the tick, the move
    // and when his hands had it: the tick he caught it, or his catch move's `secure` marker
    const caught = new Map();
    for (let i = 1; i < T.length; i++) {
      const t = T[i];
      if (T[i - 1].state !== 'pass') continue;
      for (const [slot, m] of t.men)
        if (m.move?.startsWith('catch-') && !caught.has(slot)) {
          const mine = t.state === 'held' && t.holder === slot && t.catchTick >= 0;
          caught.set(slot, [t.k, m.move, mine ? t.catchTick : t.k + secure(m.move)]);
        }
    }

    throwReads(T, sn, at, W, R, caught);
    runReads(T, sn, at, W, R, caught, pos);
    kickReads(T, sn);
    manReads(T, sn, at, pos);

    for (const t of T) {
      const now = t.k + OFF;
      let lastDepth = [];
      const done = new Set();
      for (const row of t.c) {
        const [depth, name, , args, out] = row;
        lastDepth[depth] = name;
        if (
          name !== 'ahead' &&
          name !== 'routeSeen' &&
          name !== 'played' &&
          name !== 'rushClock' &&
          name !== 'handsFirst' &&
          name !== 'takesHigh'
        )
          continue;
        const key = name + JSON.stringify(args);
        if (done.has(key)) continue;
        done.add(key);
        const ex = { snap: sn, tick: t.k, read: name, args, out };
        if (name === 'ahead' || name === 'routeSeen' || name === 'played') {
          let man, to, px, pz;
          if (name === 'ahead') {
            man = slotOf(args[0]);
            to = now + Math.round(args[1] * HZ);
            [px, pz] = out;
          } else if (name === 'routeSeen') {
            man = slotOf(args[1]);
            to = now + args[2];
            [px, pz] = out;
          } else {
            man = slotOf(args[1]);
            to = now + Math.round(args[3] * HZ);
            px = args[2].x + out[0];
            pz = args[2].z + out[1];
          }
          if (man < 0 || !Number.isFinite(px) || to <= now) continue;
          // a man the offense sees rushing it pictures on his way only as far as his reaction to a
          // throw now (`played`: from there he goes after the ball, which the throw's own reads
          // run); past it there is nothing of his rush to hold the read to
          if (name === 'played' && t.rushing.has(man) && args[3] * HZ > (react.get(man) ?? 0))
            continue;
          // where his picture holds
          if (name === 'played' ? W >= 0 && to > W + (react.get(man) ?? 0) : R >= 0 && to > R)
            continue;
          if (!holds(t.k, R >= 0 ? Math.min(to, R - 1) : to)) continue;
          const a = pos(now, man),
            b = pos(to, man);
          if (!a || !b || a.down || b.down) continue;
          // along his own way from here to there, and across it
          const wx = b.x - a.x,
            wz = b.z - a.z,
            wl = Math.hypot(wx, wz);
          const ex2 = { ...ex, man, to: to + 1, real: [b.x, b.z] };
          if (wl < 0.25) {
            add(kinds[name + ' (along)'], sn, Math.hypot(px - b.x, pz - b.z), ex2);
            continue;
          }
          const ux = wx / wl,
            uz = wz / wl,
            ex_ = px - b.x,
            ez = pz - b.z;
          add(kinds[name + ' (along)'], sn, ex_ * ux + ez * uz, ex2);
          // across it, on the side his way bends to from the way he was going (more is a read
          // that has him turning farther than he did, less one that misses his turn)
          const turn = a.vx * wz - a.vz * wx,
            nx = turn >= 0 ? -uz : uz,
            nz = turn >= 0 ? ux : -ux;
          if (Math.hypot(a.vx, a.vz) > 1)
            add(kinds[name + ' (across)'], sn, ex_ * nx + ez * nz, ex2);
        } else if (name === 'rushClock') {
          const qb = slotOf(args[0]);
          for (const r of out ?? []) {
            if (!r || typeof r !== 'object') continue;
            if (!r.block) {
              if (!(r.legs > 0 && r.legs <= CLOCK_MOST)) continue;
              // the tick he is in reach of the passer, while the passer has it
              let real = -1,
                cut = -1;
              for (let k2 = t.k; k2 <= t.k + CLOCK_MOST * HZ + 60; k2++) {
                const i = at.get(k2);
                if (i === undefined) break;
                const tt = T[i];
                if (tt.phase !== 'live' || tt.state !== 'held' || tt.holder !== qb) {
                  cut = k2;
                  break;
                }
                const q = tt.men.get(qb),
                  m = tt.men.get(r.slot);
                if (q && m && Math.hypot(q.x - m.x, q.z - m.z) <= reach) {
                  real = k2;
                  break;
                }
              }
              const pred = now + r.legs * HZ;
              // (the passer rid of it first: held only when the read had him there well before)
              if (real < 0) {
                if (cut < 0 || cut < pred + 30) continue;
                real = cut;
              }
              add(kinds['rushClock free legs'], sn, (pred - real) / HZ, {
                ...ex,
                out: r,
                man: r.slot,
                real: real,
              });
            } else {
              const b = r.block;
              if ((r.need ?? 1) > 1 || !(b.every > 0)) continue;
              const to = now + HZ;
              if (!holds(t.k, to)) continue;
              const i = at.get(t.k),
                j = at.get(to);
              if (i === undefined || j === undefined) continue;
              // in a block now, as the play has him
              if (!T[i].bl.some((e) => e.includes(r.slot))) continue;
              let stay = 1;
              for (let n = 0, ti = b.first; ti <= 1; n++, ti += b.every)
                stay *= 1 - Math.min(1, Math.max(0, b.odds + n * (b.rise ?? 0)));
              const off = shed(T[i], T[j], r.slot);
              add(kinds['rushClock shed odds'], sn, 1 - stay - off, {
                ...ex,
                out: r,
                man: r.slot,
                real: off,
              });
            }
          }
        } else if (name === 'handsFirst') {
          const man = slotOf(args[1]);
          if (!(out >= 0) || t.state !== 'pass') continue;
          const c = caught.get(man);
          if (!c || c[0] < t.k) continue;
          const real = c[2];
          add(kinds.handsFirst, sn, (out - real) / HZ, { ...ex, man, real, move: c[1] });
        } else if (name === 'takesHigh') {
          // a defender's read of him (under his read of the man's hands), not the man's own
          if (lastDepth[depth - 1] !== 'handsFirst' || t.state !== 'pass') continue;
          const man = slotOf(args[0]),
            c = caught.get(man);
          if (!c || c[0] < t.k || !(HIGH.has(c[1]) || LOW.has(c[1]))) continue;
          add(kinds.takesHigh, sn, (out ? 1 : 0) - (HIGH.has(c[1]) ? 1 : 0), {
            ...ex,
            man,
            real: c[1],
          });
        }
      }
    }
  }

  /** Whether a man in a block on tick `a` has got off it by tick `b`: out of every block, with
   *  a man more he has got by or a shed stamped by him in between (a block that ends as the ball
   *  goes past him, or with him down, is no shed). */
  function shed(a, b, man) {
    if (b.bl.some((e) => e.includes(man))) return 0;
    const m0 = a.men.get(man),
      m1 = b.men.get(man);
    if (!m0 || !m1 || m1.down) return 0;
    if (m1.beat > m0.beat) return 1;
    // (or a move or a shed that won, stamped on its tick)
    const T = a.snapTicks,
      k0 = T[0].k;
    for (let k = a.k + 1; k <= b.k; k++) {
      const t = T[k - k0];
      if (t?.k === k && t.ev.some((x) => x[0] === 'shed' && x[1] === man)) return 1;
    }
    return 0;
  }
  /** A miss split along a way (`ux`, `uz`, a unit) and across it, into two kinds. */
  function split(base, sn, px, pz, rx, rz, ux, uz, ex) {
    const ex_ = px - rx,
      ez = pz - rz;
    add(kinds[base + ' (along)'], sn, ex_ * ux + ez * uz, ex);
    add(kinds[base + ' (across)'], sn, -ex_ * uz + ez * ux, ex);
  }
  /** The throw he made: its odds, its window and its hand as he started it, against the play. */
  function throwReads(T, sn, at, W, R, caught) {
    if (W < 0 || R < 0) return;
    const tw = T[at.get(W)],
      tr = T[at.get(R)],
      intended = tw.intended,
      kind = tr.thrownKind,
      f = tr.flight;
    if (!(intended >= 0) || !f) return;
    const now = W + OFF,
      me = '#' + intended,
      offense = build.get(tw.qb)?.side;
    // what came of it: the first man to hold it after it is out (his side), or nobody's
    let holder = -1;
    for (let k = R; ; k++) {
      const i = at.get(k);
      if (i === undefined) break;
      const t = T[i];
      if (t.state === 'held' && t.holder >= 0) {
        holder = t.holder;
        break;
      }
      if (t.phase !== 'live' || (t.state !== 'pass' && t.state !== 'loose')) break;
    }
    const side = holder >= 0 ? build.get(holder)?.side : -1,
      picked = holder >= 0 && side !== offense ? 1 : 0,
      kept = holder >= 0 && side === offense ? 1 : 0;
    // the ball's way, from his hand to where it is aimed
    const way = (x, z) => {
      const l = Math.hypot(x - f.from[0], z - f.from[2]) || 1;
      return [(x - f.from[0]) / l, (z - f.from[2]) / l];
    };
    let odds = null,
      win = null,
      winDepth = -1;
    for (const row of tw.c) {
      const [depth, name, , args, out] = row;
      if (name === 'throwOdds' && !odds && args[1] === me && args[3] === 0 && !args[5]) {
        if (out && (out.kind === kind || (Array.isArray(args[4]) && args[4].length === 1)))
          odds = out;
      } else if (
        name === 'windowFor' &&
        !win &&
        args[1] === me &&
        // (the kind asked, or none: the one the passer puts on it, given, `kindOn`)
        (args[3] === kind || (args[3] === null && out?.kind === kind)) &&
        args[4] === 0 &&
        out?.at
      ) {
        win = out;
        winDepth = depth;
      } else if (name === 'releaseSpot' && win && winDepth >= 0 && depth === winDepth + 1) {
        const [ux, uz] = way(win.at[0], win.at[1]);
        split('releaseSpot', sn, out[0], out[1], f.from[0], f.from[2], ux, uz, {
          snap: sn,
          tick: tw.k,
          read: name,
          args,
          out,
          real: f.from,
        });
        winDepth = -1;
      }
    }
    if (odds) {
      const ex = { snap: sn, tick: tw.k, read: 'throwOdds', args: [me, kind], out: odds };
      add(kinds['throwOdds pick'], sn, odds.pick - picked, { ...ex, real: picked });
      add(kinds['throwOdds caught'], sn, odds.complete - kept, { ...ex, real: kept });
    }
    if (!win) return;
    const [cx, cz, Tc] = win.at,
      [ux, uz] = way(cx, cz),
      ex = { snap: sn, tick: tw.k, read: 'windowFor', args: [me, kind], out: win.at };
    // caught by the man it is thrown to: when his hands had it, and where the ball was then
    const c = caught.get(intended);
    if (holder === intended && c) {
      const real = c[2];
      add(kinds['windowFor catch time'], sn, (now + Tc * HZ - real) / HZ, { ...ex, real });
      const i = at.get(real);
      if (i !== undefined) {
        const b = T[i].ball;
        split('windowFor catch spot', sn, cx, cz, b.x, b.z, ux, uz, { ...ex, real: [b.x, b.z] });
      }
    }
    // the ball itself at that time, still in the air on the flight he threw it on (one a hand
    // has touched since flies on a flight of its own: no read's)
    const P = now + Math.round(Tc * HZ),
      ip = at.get(P);
    if (ip !== undefined && T[ip].state === 'pass' && T[ip].flight?.start === f.start) {
      const b = T[ip].ball;
      split('windowFor ball at the catch time', sn, cx, cz, b.x, b.z, ux, uz, {
        ...ex,
        real: [b.x, b.z],
      });
    }
    // each defender's room on it: the nearest his hands got to it while it was low enough to
    // play and still in the air (a room past his reach, his hands on it, is no nearer than that)
    for (const n of win.near ?? []) {
      const slot = slotOf(n.d),
        bd = build.get(slot);
      if (slot < 0 || !bd || bd.side === offense || !Number.isFinite(n.room)) continue;
      const up = reachUp + (bd.height - avgHeight);
      let best = Infinity;
      for (let k = R; ; k++) {
        const i = at.get(k);
        if (i === undefined) break;
        const t = T[i];
        if (t.state !== 'pass') break;
        const m = t.men.get(slot);
        if (!m || m.down || t.ball.y > up) continue;
        best = Math.min(best, Math.hypot(m.x - t.ball.x, m.z - t.ball.z) - bd.arm);
      }
      if (!Number.isFinite(best)) continue;
      add(kinds['windowFor defender room'], sn, Math.max(n.room, -bd.arm) - best, {
        ...ex,
        man: slot,
        out: { room: n.room, lane: n.lane, front: n.front, behind: n.behind },
        real: best,
      });
    }
  }
  /** The reads of a man on his way, how a man sees another, the ball in a man's eyes, a
   *  chaser's meet, a man's odds off a block, and a kick's clock: each against the play. */
  function manReads(T, sn, at, pos) {
    // the snap live and the man on his way from `k` through `to`: up, out of a block, and no man
    // of the other side in a tackle's reach of him (from there the tackle plays him, not his legs)
    const free = (k, to, man) => {
      const side = build.get(man)?.side;
      for (let k2 = k; k2 <= to; k2++) {
        const i = at.get(k2);
        if (i === undefined) return false;
        const t = T[i],
          m = t.men.get(man);
        if (t.phase !== 'live' || !m || m.down) return false;
        if (k2 === k || k2 === to) if (t.bl.some((e) => e.includes(man))) return false;
        for (const [slot, o] of t.men)
          if (
            !o.down &&
            build.get(slot)?.side !== side &&
            Math.hypot(o.x - m.x, o.z - m.z) <= reach
          )
            return false;
      }
      return true;
    };
    const live = (k, to) => {
      for (let k2 = k; k2 <= to; k2++) {
        const i = at.get(k2);
        if (i === undefined || T[i].phase !== 'live') return false;
      }
      return true;
    };
    // the kick's contact and the snap's arrival, as they really came
    let contact = -1,
      snapAt = -1;
    for (const t of T) {
      if (contact < 0 && t.kickAt >= 0) contact = t.kickAt;
      if (snapAt < 0 && t.state === 'snap' && t.flight) snapAt = t.flight.arrive;
    }
    for (const t of T) {
      const now = t.k + OFF,
        done = new Set();
      // (the men each call is made under: the man of each call above it)
      const above = [];
      for (const row of t.c) {
        const [depth, name, slot, args, out] = row;
        above[depth] = slot ?? -1;
        if (
          name !== 'onWay' &&
          name !== 'see' &&
          name !== 'judgedAt' &&
          name !== 'cutOffIn' &&
          name !== 'shedOdds' &&
          name !== 'kickIn' &&
          name !== 'placeIn' &&
          name !== 'kickoffIn' &&
          name !== 'snapLeft'
        )
          continue;
        const key = name + JSON.stringify(args);
        if (done.has(key)) continue;
        done.add(key);
        const ex = { snap: sn, tick: t.k, read: name, args, out };
        if (name === 'onWay') {
          const man = slotOf(args[0]),
            [x, z, vx, vz, dt] = args.slice(1, 6),
            a = pos(now, man);
          if (man < 0 || !a || !Array.isArray(out) || !(dt > 0)) continue;
          // (a man weighing his own way, a way he may take or not, pictures no other man)
          if (above.slice(1, row[0]).includes(man)) continue;
          // (from where he is now, going the way he is: a picture of a man somewhere else, or
          // of a way he might take, is a what-if)
          if (Math.hypot(x - a.x, z - a.z) > 0.3 || Math.hypot(vx - a.vx, vz - a.vz) > 0.5)
            continue;
          const to = now + Math.round(dt * HZ);
          if (to <= now || !free(now, to, man)) continue;
          const b = pos(to, man),
            wx = b.x - a.x,
            wz = b.z - a.z,
            wl = Math.hypot(wx, wz),
            ex2 = { ...ex, man, to, real: [b.x, b.z] };
          if (wl < 0.25) {
            add(kinds['onWay (along)'], sn, Math.hypot(out[0] - b.x, out[1] - b.z), ex2);
            continue;
          }
          split('onWay', sn, out[0], out[1], b.x, b.z, wx / wl, wz / wl, ex2);
        } else if (name === 'see') {
          const man = slotOf(args[1]),
            a = pos(now, man);
          if (man < 0 || !a || a.down || !out || !Number.isFinite(out.x)) continue;
          const v = Math.hypot(a.vx, a.vz),
            ex2 = { ...ex, man, real: [a.x, a.z] };
          if (v < 1) {
            add(kinds['see (along)'], sn, Math.hypot(out.x - a.x, out.z - a.z), ex2);
            continue;
          }
          split('see', sn, out.x, out.z, a.x, a.z, a.vx / v, a.vz / v, ex2);
        } else if (name === 'judgedAt') {
          const tk = args[1],
            i = at.get(tk),
            f = t.flight;
          if (!Array.isArray(out) || i === undefined || !f || !(tk > now)) continue;
          const r = T[i];
          if (!r.flight || r.flight.start !== f.start || (r.state !== 'pass' && r.state !== 'kick'))
            continue;
          const v = Math.hypot(f.v[0], f.v[2]) || 1;
          split('judgedAt', sn, out[0], out[2], r.ball.x, r.ball.z, f.v[0] / v, f.v[2] / v, {
            ...ex,
            real: [r.ball.x, r.ball.z],
          });
        } else if (name === 'cutOffIn') {
          const p = slotOf(args[0]),
            c = slotOf(args[1]),
            [x, z, vx, vz, after, most, reach] = args.slice(2, 9),
            a = pos(now, c);
          if (p < 0 || c < 0 || !a || !(out >= 0) || !Number.isFinite(out) || after !== 0) continue;
          if (Math.hypot(x - a.x, z - a.z) > 0.3 || Math.hypot(vx - a.vx, vz - a.vz) > 0.5)
            continue;
          // the tick the chaser really had him in reach (or their bodies met), while it played on
          const near = Math.max(
            reach ?? 0,
            (build.get(p)?.radius ?? 0) + (build.get(c)?.radius ?? 0),
          );
          let real = -1;
          for (let k2 = now; k2 <= now + (most ?? 3) * HZ + 30; k2++) {
            const i = at.get(k2);
            if (i === undefined || T[i].phase !== 'live') break;
            const mp = T[i].men.get(p),
              mc = T[i].men.get(c);
            if (!mp || !mc || mc.down) break;
            if (Math.hypot(mp.x - mc.x, mp.z - mc.z) <= near) {
              real = k2;
              break;
            }
          }
          if (real < 0) continue;
          add(kinds['cutOffIn meet time'], sn, out - (real - now) / HZ, { ...ex, man: c, real });
        } else if (name === 'shedOdds') {
          const d = slotOf(args[0]);
          if (d < 0 || !out || (out.need ?? 1) > 1 || !(out.every > 0)) continue;
          const to = now + HZ,
            i = at.get(now),
            j = at.get(to);
          if (i === undefined || j === undefined || !live(now, to)) continue;
          const initial = T[i].bl.find((block) => block.includes(d));
          if (!initial) continue;
          // a run read asks it of a spot on a way the man with the ball may run: whether he is
          // off it by the time the ball is there, as he works to get off it with the ball coming
          // near him. Held only when the ball got there (within a tackle's reach of the spot,
          // inside the second), and to the tick it did
          // (both held to then: the tries the read has by the time the ball is there, against
          // whether he really was off by then)
          let end = to;
          if (args[4] === true) {
            const b = slotOf(args[1]),
              [sx, sz] = [args[2], args[3]];
            let came = -1;
            for (let k2 = now; k2 <= to && came < 0; k2++) {
              const tk = T[at.get(k2)],
                m = tk?.men.get(b);
              // (the man with the ball there: a read of a man yet to catch it, its run after
              // the catch, is held only once he has it)
              if (!m || tk.state !== 'held' || tk.holder !== b) break;
              if (Math.hypot(m.x - sx, m.z - sz) <= reach) came = k2;
            }
            if (came < 0) continue;
            end = came;
          }
          const je = at.get(end);
          if (je === undefined) continue;
          let stay = 1;
          for (let n = 0, ti = out.first; ti <= (end - now) / HZ; n++, ti += out.every)
            stay *= 1 - Math.min(1, Math.max(0, out.odds + n * (out.rise ?? 0)));
          const off = out.screen
            ? Number(
                T.slice(i + 1, je + 1).some(
                  (t) =>
                    !t.bl.some(
                      (block) =>
                        block.includes(d) && initial.some((p) => p !== d && block.includes(p)),
                    ),
                ),
              )
            : shed(T[i], T[je], d);
          add(kinds['shedOdds off in a second'], sn, 1 - stay - off, { ...ex, man: d, real: off });
        } else if (name === 'snapLeft') {
          if (!(out >= 0) || !Number.isFinite(out) || snapAt < 0 || snapAt < now) continue;
          add(kinds['snapLeft on a kick'], sn, out - (snapAt - now) / HZ, { ...ex, real: snapAt });
        } else {
          if (!(out >= 0) || !Number.isFinite(out) || contact < 0 || contact < now) continue;
          add(kinds['kick contact time'], sn, out - (contact - now) / HZ, { ...ex, real: contact });
        }
      }
    }
  }
  /** Every run, option, defense, line, receiver and kick read in the snap, against the play. */
  function runReads(T, sn, at, W, R, caught, pos) {
    const slot = (v) =>
      typeof v === 'string' && (v[0] === '#' || v[0] === '~') ? Number(v.slice(1)) : -1;
    const sideOf = (m) => build.get(m)?.side;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const relX = (t, x) => (x - t.los) * t.attack;
    const relZ = (t, z) => (z - t.hash) * t.across;
    const tick = (k) => {
      const i = at.get(k);
      return i === undefined ? null : T[i];
    };
    const holds = (t, man) => !!t && t.phase === 'live' && t.state === 'held' && t.holder === man;
    // where the man with the ball's run ends from `k`: the first tick he no longer has it live
    const runEnd = (k, man) => {
      let i = at.get(k);
      if (i === undefined) return null;
      for (; i < T.length; i++) if (!holds(T[i], man)) return T[i];
      return T[T.length - 1];
    };
    // tackles tried in the snap: [tick, tackler, carrier, held, touched]
    const tries = [];
    for (const t of T)
      for (const e of t.ev) {
        if (e[0] === 'tackle' || e[0] === 'big-hit' || e[0] === 'sack')
          tries.push([t.k, e[1], e[2], 1, true]);
        else if (e[0] === 'missed-tackle') tries.push([t.k, e[1], e[2], 0, false]);
        else if (e[0] === 'broken-tackle') tries.push([t.k, e[2], e[1], 0, true]);
      }
    // the first tick from `k` (within `most` seconds) a man of the other side gets to `man`
    // while he has it live (or `who`, that man only): a man out of a block with him in a
    // tackle's reach, or any man's tackle tried on him (a man in a block whose arm gets onto
    // him tries one); -1 for none
    // a man free to go into a tackle, as the play has it (`tryTackle`): his move played out (or
    // a loop, or still inside its cancel window, `K.free`) and his reaction after it gone
    const freeAt = (m, k) => {
      const def = MOVES?.[m.move];
      if (!def) return true;
      const free =
        def.kind === 'loop' || m.cursor >= def.ticks || m.cursor < (def.cancelUntil ?? 0);
      return free && !(m.cool > k);
    };
    // nobody of the carrier's between a man and him, as the play has it before a tackle
    // (`clearTo`): a man at his shoulder is beside him, not in the way
    const clear = (t, o, man) => {
      const p = t.men.get(o),
        c = t.men.get(man),
        L = dist(p, c),
        pr = build.get(o)?.radius ?? 0;
      if (L <= pr) return true;
      const ux = (c.x - p.x) / L,
        uz = (c.z - p.z) / L,
        side = sideOf(man);
      for (const [q, m] of t.men) {
        if (q === man || q === o || sideOf(q) !== side || m.down) continue;
        const qx = m.x - p.x,
          qz = m.z - p.z,
          along = qx * ux + qz * uz;
        if (along <= pr || along >= L) continue;
        if (Math.abs(-qx * uz + qz * ux) < (build.get(q)?.radius ?? 0) + pr) return false;
      }
      return true;
    };
    const reached = (k, man, most, who = -1, within = reach, atWindup = false) => {
      const side = sideOf(man);
      for (let k2 = k; k2 <= k + most * HZ; k2++) {
        const t = tick(k2);
        if (!holds(t, man)) return [-1, -1];
        const c = t.men.get(man);
        for (const x of tries)
          if (x[0] === k2 && x[2] === man && (who < 0 || x[1] === who) && (!atWindup || x[4]))
            return [k2, x[1]];
        if (atWindup) {
          // A solo windup is recorded in tackles. The partner is linked only once a hold lands.
          const attempt = t.tackles.find(
            (a) => a.made === null && a.on === man && (who < 0 || a.by === who),
          );
          if (attempt) return [k2, attempt.by];
        }
        for (const [o, m] of t.men) {
          if (who >= 0 ? o !== who : sideOf(o) === side || m.down) continue;
          if (t.bl.some((e) => e.includes(o))) continue;
          // in his tackle on him; or in reach with nobody of the carrier's between them, his
          // move and his reaction after it letting him go into one (`tryTackle`)
          if (m.partner === man && String(m.move).startsWith('tackle-')) return [k2, o];
          const w = typeof within === 'function' ? within(o) : within;
          if (m && dist(m, c) <= w && freeAt(m, k2) && clear(t, o, man)) return [k2, o];
        }
      }
      return [-1, -1];
    };
    // whether a man going (vx, vz) at `k` stays on that way, within a fifth of a right angle,
    // through `k2` (a read of a man running on his way holds only while he does)
    // a man brought down or in another's tackle: his race to the line is over (`give`,
    // `edgeRead`: a key who gets to him then is piling on, not first to his way)
    const stopped = (m) => m.down || /^(tackled|pile)/.test(String(m.move ?? ''));
    const onHisWay = (man, k, k2, hx, hz) => {
      const hl = Math.hypot(hx, hz);
      if (hl < 1e-6) return false;
      for (let j = k; j <= k2; j++) {
        const m = tick(j)?.men.get(man);
        if (!m) return false;
        const v = Math.hypot(m.vx, m.vz);
        if (v < 1) continue;
        if ((m.vx * hx + m.vz * hz) / (v * hl) < Math.cos(Math.PI / 10)) return false;
      }
      return true;
    };
    const tryOn = (k, d, c, most, contactOnly = false) =>
      tries.find(
        ([at, by, on, , touched]) =>
          at >= k && at <= k + most * HZ && by === d && on === c && (!contactOnly || touched),
      );
    const moved = (k, k2, c) => {
      for (let j = k; j <= k2; j++) {
        const t = tick(j);
        if (t?.ev.some((e) => e[0] === 'carrier-move' && e[1] === c)) return true;
      }
      return false;
    };
    // the snap's first tick with the ball over the line in a runner's hands, and the throw
    let over = -1,
      overMan = -1;
    for (const t of T)
      if (
        over < 0 &&
        t.phase === 'live' &&
        t.state === 'held' &&
        t.holder >= 0 &&
        sideOf(t.holder) === 0 &&
        t.poss === 0 &&
        R < 0 &&
        relX(t, t.ball.x) > neutral
      ) {
        over = t.k;
        overMan = t.holder;
      }
    const t0 = T[0];
    let gave = false;
    // (the first tackle that held on each carrier: where it was made)
    const firstHeld = new Map();
    for (const x of tries) if (x[3] && !firstHeld.has(x[2])) firstHeld.set(x[2], x);

    for (const t of T) {
      const now = t.k + OFF,
        rows = t.c;
      for (let i = 0; i < rows.length; i++) {
        const [depth, name, , args, out] = rows[i];
        const ex = { snap: sn, tick: t.k, read: name, args, out };
        if (name === 'pickStep' || name === 'openWay' || name === 'laneStep') {
          // the run reads under this look, and the one he takes
          const kids = [];
          for (let j = i + 1; j < rows.length && rows[j][0] > depth; j++)
            if (rows[j][1] === 'runOn' && rows[j][0] === depth + 1) kids.push(rows[j]);
          const look = args[1],
            best = name === 'openWay' ? out?.way : name === 'pickStep' ? look?.best : look?.z;
          if (!Number.isFinite(best)) continue;
          const kid = kids.find((r) => Math.abs((r[3][3] ?? NaN) - best) < 0.006);
          if (!kid || !kid[4]) continue;
          const c = slot(kid[3][0]),
            me = pos(now, c);
          if (c < 0 || !me || !holds(tick(t.k), c)) continue;
          // (a passer weighs his lanes in the pocket too, a run he may never make: held once he
          // is running one)
          if (name === 'laneStep' && !t.scramble) continue;
          const end = runEnd(t.k, c);
          if (!end) continue;
          const g = t.poss === 0 ? 1 : -1,
            goal = g * half - t.los * t.attack,
            ex2 = { ...ex, args: [kid[3][0], best], out: kid[4], man: c };
          let ref, real;
          const endX =
            g > 0 ? Math.min(relX(t, end.ball.x), goal) : Math.max(relX(t, end.ball.x), goal);
          if (name === 'pickStep') [ref, real] = [lineFront, endX - lineFront];
          else if (name === 'laneStep') [ref, real] = [neutral, endX - neutral];
          else real = (endX - relX(t, me.x)) * g;
          void ref;
          // the men it has meeting him, soonest first, and his share still up by each: a man in a
          // block met at more than one spot on the way, a share of the times at each (`p`), is
          // one man getting to him by the last of them as often as the shares have it
          const meet = (kid[3][1] ?? []).filter((m) => m && typeof m === 'object');
          const odds = kid[4].odds ?? [];
          let up = 1;
          const had = new Set(),
            gets = new Map();
          for (let n = 0; n < meet.length; n++) {
            const m = meet[n],
              d = slot(m.d);
            if (d < 0) continue;
            had.add(d);
            if (m.t <= MEET_WITHIN) {
              const g2 = gets.get(d) ?? { share: 0, t: 0 };
              g2.share += up * (m.p ?? 1);
              g2.t = m.t;
              gets.set(d, g2);
            }
            up -= odds[n] ?? 0;
          }
          // (a share is of the times he is still up when the man gets there: one who gets there
          // after a tackle has already brought him down is not one of them)
          let downAt = Infinity;
          for (const x of tries)
            if (x[2] === c && x[3] === 1 && x[0] >= t.k && x[0] < downAt) downAt = x[0];
          for (const [d, g2] of gets) {
            let [k2] = reached(t.k, c, g2.t + TACKLE_WITHIN / 2, d);
            if (k2 > downAt) k2 = -1;
            add(kinds['runOn men it has getting to him'], sn, g2.share - (k2 >= 0 ? 1 : 0), {
              ...ex2,
              man: d,
              real: k2,
            });
          }
          // the first man to him: one the read never had is a man it missed. A read is of the
          // way it pictures him running: held only while he runs it (his heading within a way's
          // step of it each tick he is going, up to the man getting to him). A way in the open
          // field runs straight on; a lane at the line runs to its spot a step past the line till
          // the play hands him to the open field past the down linemen (`laneRun`), then the way
          // the read took from there (its meetings' way; none met on it, straight up the field)
          const [k1, o1] = reached(t.k, c, 3);
          // (whether he runs the way the read pictures from now up to tick `k2`)
          const ranTo = (kEnd) => {
            const front = name === 'pickStep' ? lineFront : neutral,
              onWay = meet.find((m) => m.w > downDepth - front + 1e-6 && Number.isFinite(m.hx)),
              wayX = onWay ? onWay.hx * t.attack * g : 1,
              wayZ = onWay ? onWay.hz * t.across : 0,
              wayL = Math.hypot(wayX, wayZ) || 1;
            for (let k2 = t.k + 1; k2 <= kEnd; k2++) {
              const m = pos(k2, c);
              if (!m) break;
              const v = Math.hypot(m.vx, m.vz);
              if (v <= 1) continue;
              let hx, hz;
              if (name === 'openWay') [hx, hz] = [Math.cos(best), Math.sin(best)];
              else {
                const rx = relX(t, m.x),
                  rz = relZ(t, m.z);
                [hx, hz] = rx < downDepth ? [front - rx, best - rz] : [wayX / wayL, wayZ / wayL];
                const L = Math.hypot(hx, hz) || 1;
                [hx, hz] = [hx / L, hz / L];
              }
              // (his heading as the read has it: up the field his side's way, across as the
              // field runs)
              const ux = m.vx * t.attack * g,
                uz = m.vz * t.across;
              if ((ux * hx + uz * hz) / v < Math.cos(WAY_STEP)) return false;
            }
            return true;
          };
          const ranIt = k1 < 0 || ranTo(k1);
          // the yards it reads on that way, held while he runs it: up to the first try on him in
          // the time it reads men getting to him, or that time with none
          {
            let ft = -1;
            for (const x of tries)
              if (
                x[2] === c &&
                x[0] >= t.k &&
                x[0] <= t.k + MEET_WITHIN * HZ &&
                (ft < 0 || x[0] < ft)
              )
                ft = x[0];
            if (ranTo(ft >= 0 ? ft : t.k + MEET_WITHIN * HZ))
              add(
                kids.length && name === 'pickStep'
                  ? kinds['runOn yards: at the line (pickStep)']
                  : name === 'openWay'
                    ? kinds['runOn yards: in the open field (openWay)']
                    : kinds['runOn yards: a passer on the run (laneStep)'],
                sn,
                kid[4].yards - real,
                { ...ex2, real },
              );
          }
          if (ranIt && k1 >= 0 && k1 - now <= MEET_WITHIN * HZ)
            add(kinds['runOn the first man to him, one it never had'], sn, had.has(o1) ? 0 : 1, {
              ...ex2,
              man: o1,
              real: k1,
            });
          // (when the first man gets to him as the read has it: each meeting's share of being the
          // first, its man there then (`p`, of what is left of him) and nobody there before)
          let none = 1,
            sumP = 0,
            sumT = 0;
          const there = new Map();
          for (const m of meet) {
            const d = slot(m.d),
              before = there.get(d) ?? 0,
              p = Math.min(1, (m.p ?? 1) / Math.max(1e-9, 1 - before));
            sumP += none * p;
            sumT += none * p * m.t;
            none *= 1 - p;
            there.set(d, before + (m.p ?? 1));
          }
          const firstT = sumP > 0 ? sumT / sumP : NaN;
          if (ranIt && sumP >= 0.5 && k1 >= 0 && firstT <= 3)
            add(kinds['runOn first hit time'], sn, firstT - (k1 - now) / HZ, {
              ...ex2,
              man: o1,
              real: k1,
            });
          // the tackle each man it has tries, as it reads it, and the yards on once one holds
          for (let n = 0; n < meet.length; n++) {
            const m = meet[n],
              d = slot(m.d),
              tr = tryOn(t.k, d, c, Math.min(MEET_WITHIN, m.t + TACKLE_WITHIN / 2));
            if (!tr || moved(t.k, tr[0], c)) continue;
            const held = kid[4].held?.[n] ?? NaN,
              // (the read's hold at a meeting is his tackle on a man still up past the ones
              // before: a try on a man another tackle already has down is none of its)
              first = firstHeld.get(c),
              wrapped = !!first && first !== tr && first[1] !== d && first[0] <= tr[0];
            // (and a read is of the way it pictures him running: held only while he runs it, up
            // to the try, as the first man to him is)
            if (Number.isFinite(held) && !wrapped && ranTo(tr[0]))
              add(kinds['heldOdds the tackle holds (run read)'], sn, held - tr[3], {
                ...ex2,
                man: d,
                real: tr,
              });
            if (tr[3] && first === tr && tr[0] - now <= (MEET_WITHIN * HZ) / 2) {
              const hit = tick(tr[0]),
                e2 = runEnd(tr[0], c) ?? end;
              if (hit) {
                const slide = (kid[4].gains[n] ?? NaN) - m.w,
                  realSlide = (relX(t, e2.ball.x) - relX(t, hit.ball.x)) * g;
                if (Number.isFinite(slide))
                  add(kinds['slideOn yards after the hit'], sn, slide - realSlide, {
                    ...ex2,
                    man: d,
                    real: realSlide,
                  });
              }
            }
          }
        } else if (name === 'heldHere') {
          const c = slot(args[0]),
            d = slot(args[1]);
          if (c < 0 || d < 0 || !(out >= 0) || !holds(t, c)) continue;
          const tr = tryOn(t.k, d, c, contactWindow);
          if (!tr || moved(t.k + 1, tr[0], c)) continue;
          const committed = (frame) =>
            frame?.tackles.some((attempt) => attempt.by === d && attempt.on === c);
          if (tr[0] > t.k + 1 && !committed(t) && !committed(tick(t.k + 1))) continue;
          add(kinds['heldHere the tackle holds'], sn, out - tr[3], { ...ex, man: d, real: tr });
        } else if (name === 'tackleIn') {
          const d = slot(args[0]),
            c = slot(args[1]),
            wait = args[2] ?? 0;
          if (c < 0 || d < 0 || typeof out !== 'boolean' || !holds(t, c)) continue;
          // (the wait, then the tackle's own steps to its contact, and a tick)
          const most = wait + ((MOVES['tackle-wrap']?.markers?.contact ?? 0) + 1) / HZ,
            last = tick(now + Math.round(most * HZ));
          if (!last) continue;
          const tr = tryOn(t.k, d, c, most, true);
          if (!tr && !holds(last, c)) continue;
          add(kinds['tackleIn his arms on him'], sn, (out ? 1 : 0) - (tr ? 1 : 0), {
            ...ex,
            man: d,
            real: tr ?? null,
          });
        } else if (name === 'blockedReach') {
          const c = slot(args[0]);
          if (c < 0 || !(out >= 0) || !Number.isFinite(out) || out > 2 || !holds(t, c)) continue;
          // the first tick a man in a block has him in his arm's reach
          let real = -1;
          for (let k2 = now; k2 <= now + 3 * HZ; k2++) {
            const tt = tick(k2);
            if (!holds(tt, c)) break;
            const m = tt.men.get(c);
            for (const [o, d] of tt.men) {
              if (sideOf(o) === sideOf(c) || d.down || !tt.bl.some((e) => e.includes(o))) continue;
              const b = build.get(o);
              if (dist(d, m) <= (b?.arm ?? 0) + (b?.radius ?? 0) + (build.get(c)?.radius ?? 0)) {
                real = k2;
                break;
              }
            }
            if (real >= 0) break;
          }
          if (real < 0) continue;
          add(kinds['blockedReach a blocked arm on him'], sn, out - (real - now) / HZ, {
            ...ex,
            real,
          });
        } else if (name === 'diveMakes') {
          const c = slot(args[0]);
          if (c < 0 || typeof out !== 'boolean' || !out || !holds(t, c)) continue;
          // only the dive he took on it
          let dove = false;
          for (let k2 = t.k; k2 <= t.k + 2 && !dove; k2++)
            dove = !!tick(k2)?.ev.some((e) => e[0] === 'carrier-move' && e[1] === c);
          if (!dove) continue;
          const end = runEnd(t.k, c);
          if (!end) continue;
          const g = t.poss === 0 ? 1 : -1,
            made = (end.ball.x - t.ball.x) * t.attack * g >= args[1] - 0.05;
          add(kinds['diveMakes the dive gets there'], sn, 1 - (made ? 1 : 0), {
            ...ex,
            real: made,
          });
        } else if (name === 'returnRun') {
          // the returner's read of his run from where he fields it, while the kick is in the air
          const p = slot(args[0]);
          if (p < 0 || !Number.isFinite(out) || t.state !== 'kick') continue;
          const x = args[1],
            z = args[2],
            g = args[4];
          // fielded where he read it (within two yards), and run back
          let k2 = -1;
          for (let j = at.get(t.k); j < T.length; j++)
            if (T[j].state === 'held' && T[j].holder === p) {
              k2 = T[j].k;
              break;
            } else if (T[j].state !== 'kick') break;
          const f = tick(k2);
          if (!f || f.fair || Math.hypot(f.ball.x - x, f.ball.z - z) > 2) continue;
          const end = runEnd(k2, p);
          if (!end) continue;
          // the way it reads best (its ways, `afterCatch` each, under it), held while he runs it
          // from the catch: up to the first try on him in a second, or that second with none,
          // as a run read is (`ranTo`)
          let lane = NaN,
            top = -Infinity;
          for (let j = i + 1; j < rows.length && rows[j][0] > depth; j++)
            if (rows[j][0] === depth + 1 && rows[j][1] === 'afterCatch' && rows[j][4] > top) {
              top = rows[j][4];
              lane = rows[j][3][6] ?? 0;
            }
          if (!Number.isFinite(lane)) continue;
          let ft = -1;
          for (const x of tries)
            if (x[2] === p && x[0] >= k2 && x[0] <= k2 + MEET_WITHIN * HZ && (ft < 0 || x[0] < ft))
              ft = x[0];
          const hx = g * Math.cos(lane),
            hz = Math.sin(lane);
          let ran = true;
          for (let k3 = k2 + 1; k3 <= (ft >= 0 ? ft : k2 + MEET_WITHIN * HZ) && ran; k3++) {
            const m = pos(k3, p);
            if (!m) break;
            const v = Math.hypot(m.vx, m.vz);
            if (v > 1 && (m.vx * hx + m.vz * hz) / v < Math.cos(WAY_STEP)) ran = false;
          }
          if (!ran) continue;
          const real = (end.ball.x - f.ball.x) * g;
          add(kinds['returnRun yards on the return'], sn, out - real, { ...ex, real });
        } else if (name === 'coverOn') {
          const p = slot(args[0]);
          if (p < 0 || !Array.isArray(out) || !(out[0] >= 0) || out[0] > 4) continue;
          // the first tick a man of the kicking side is in a jar's reach of him while he is
          // still fielding it where the read has him (`args[1..2]`): once he has it and has run
          // off that spot, the read's picture of him there is over, and a man on him later is no
          // answer to it. Nobody on him by then: the read is held only if it had a man there
          // sooner (`gone`, the most the real time is known to be)
          const cx = args[1],
            cz = args[2];
          let real = -1,
            gone = -1;
          for (let k2 = now; k2 <= now + 5 * HZ && real < 0; k2++) {
            const tt = tick(k2);
            if (!tt || tt.phase !== 'live') break;
            const m = tt.men.get(p);
            if (
              m &&
              (tt.holder === p || tt.state !== 'kick') &&
              Math.hypot(m.x - cx, m.z - cz) > lineup
            ) {
              gone = k2;
              break;
            }
            for (const [o, d] of tt.men)
              if (
                sideOf(o) !== sideOf(p) &&
                !d.down &&
                dist(d, m) <= lineup + (build.get(o)?.arm ?? 0)
              ) {
                real = k2;
                break;
              }
          }
          // and whether one is on him before he is off the spot at all, as the read has it: the
          // fair catch's own question
          if (real >= 0 || gone >= 0)
            add(
              kinds['coverOn a cover man on him while he fields it'],
              sn,
              (gone < 0 || out[0] < (gone - now) / HZ ? 1 : 0) - (real >= 0 ? 1 : 0),
              { ...ex, real: [real, gone] },
            );
          if (real < 0 && !(gone >= 0 && out[0] < (gone - now) / HZ)) continue;
          if (real < 0) real = gone;
          add(kinds['coverOn first cover man on the returner'], sn, out[0] - (real - now) / HZ, {
            ...ex,
            real,
          });
        } else if (name === 'give') {
          // the read at the mesh (an option's: its key raced to the two lanes), the first call
          if (gave || typeof out !== 'boolean' || t.phase !== 'live') continue;
          gave = true;
          const ks = rows.find((r) => r[1] === 'keyShows');
          if (!ks) continue;
          const key = slot(ks[3][0]);
          if (key < 0) continue;
          // the race he reads the key by (`edgeMargin`, the key's own read of the mesh): whether
          // the key had the back in reach before the back was over the line, as the end's own
          // call is held (`edgeRead`). Given, the key should not have; kept, he should have. (What
          // the key does after the ball is out, chasing whoever has it, is his own play then,
          // not the read's)
          const back = t.meshBack;
          if (back < 0) continue;
          let first = false,
            k2 = t.k;
          for (; k2 <= t.k + 2 * HZ; k2++) {
            const tt = tick(k2);
            if (!tt || tt.phase !== 'live') break;
            const b = tt.men.get(back),
              e = tt.men.get(key);
            if (!b || !e || relX(tt, b.x) > neutral || stopped(b)) break;
            if (dist(b, e) <= reach && !tt.bl.some((x) => x.includes(key))) {
              first = true;
              break;
            }
          }
          add(
            kinds['give the key first to the back, as read'],
            sn,
            (out ? 0 : 1) - (first ? 1 : 0),
            { ...ex, man: key, real: [back, first ? k2 : -1] },
          );
        } else if (name === 'squeezes') {
          if (typeof out !== 'boolean' || t.edgeBy < 0 || slot(args[0]) === t.edgeBy) continue;
          add(
            kinds['squeezes the end squeezing, as another reads him'],
            sn,
            out === (t.edge === 'dive') ? 0 : 1,
            { ...ex, real: t.edge },
          );
        } else if (name === 'meshSeen') {
          const b = slot(out);
          if (b < 0 || t.meshBack < 0) continue;
          add(kinds['meshSeen the back at the mesh'], sn, b === t.meshBack ? 0 : 1, {
            ...ex,
            real: t.meshBack,
          });
        } else if (name === 'pitchThreat') {
          const pm = slot(out);
          if (pm < 0) continue;
          let to = -1;
          for (let j = at.get(t.k); j < T.length && to < 0; j++)
            if (T[j].pitchTo >= 0) to = T[j].pitchTo;
          if (to < 0) continue;
          add(kinds['pitchThreat the pitch man'], sn, pm === to ? 0 : 1, { ...ex, real: to });
        } else if (name === 'keyOnHim') {
          const p = slot(args[0]),
            key = slot(args[1]);
          if (p < 0 || key < 0 || typeof out !== 'boolean' || !holds(t, p)) continue;
          const mv = MOVES[args[2]],
            within = ((mv?.markers?.release ?? 0) + (react.get(p) ?? 0)) / HZ,
            last = tick(now + Math.round(within * HZ));
          if (!last) continue;
          const [k2] = reached(t.k, p, within, key, lineup + (build.get(key)?.arm ?? 0));
          if (k2 < 0 && !holds(last, p)) continue;
          add(kinds['keyOnHim the key on the passer'], sn, (out ? 1 : 0) - (k2 >= 0 ? 1 : 0), {
            ...ex,
            real: k2,
          });
        } else if (name === 'meetRun') {
          const p = slot(args[0]),
            c = slot(args[1]);
          if (p < 0 || c < 0 || !Array.isArray(out) || !holds(t, c)) continue;
          // (the first man to him, at the most of his pace: the run that hurts most is a run at
          // the carrier's full stride, nobody else on him first. On him where the read has him
          // on him and the play takes him into the tackle: his tackle started on him, or a wrap's
          // lineup and his arm off him, `pursue`; not a dive's reach)
          const [k2, o2] = reached(t.k, c, 1.5, -1, (o) => lineup + (build.get(o)?.arm ?? 0), true);
          if (k2 < 0 || o2 !== p) continue;
          const a0 = pos(now, c),
            mk = tick(k2).men.get(c);
          if (!a0 || Math.hypot(mk.vx, mk.vz) < 0.85 * (build.get(c)?.top ?? 0)) continue;
          // the run it reads: up the field for the goal or along `way` (`meetRun`), or on his
          // way as he is going (`cutSpot`); held while the carrier ran it
          const g = args[2],
            way = args[3],
            [hx, hz] = Number.isFinite(way) ? [Math.cos(way), Math.sin(way)] : [g > 0 ? 1 : -1, 0];
          if (!onHisWay(c, now, k2, hx, hz)) continue;
          const a = pos(now, c),
            b = tick(k2).men.get(c),
            wx = b.x - a.x,
            wz = b.z - a.z,
            wl = Math.hypot(wx, wz),
            ex2 = { ...ex, man: c, real: [b.x, b.z] };
          if (wl < 0.25) {
            add(kinds[name + ' spot (along)'], sn, Math.hypot(out[0] - b.x, out[1] - b.z), ex2);
            continue;
          }
          split(name + ' spot', sn, out[0], out[1], b.x, b.z, wx / wl, wz / wl, ex2);
        } else if (name === 'blockerComing') {
          const p = slot(args[0]),
            b = slot(out);
          if (p < 0 || b < 0 || t.phase !== 'live') continue;
          // what the blocker means to do: the man he is after (his `target`), or on him within a
          // second
          let on = t.men.get(b)?.target === p;
          for (let k2 = t.k; k2 <= t.k + HZ && !on; k2++) {
            const tt = tick(k2);
            if (!tt || tt.phase !== 'live') break;
            on = tt.bl.some((e) => e.includes(p) && e.includes(b));
          }
          if (!tick(t.k + HZ) && !on) continue;
          add(kinds['blockerComing the blocker on him'], sn, 1 - (on ? 1 : 0), { ...ex, real: on });
        } else if (name === 'pickRusher' || name === 'climbTo') {
          const p = slot(args[name === 'pickRusher' ? 0 : 1]),
            d = typeof out === 'number' ? out : slot(out);
          if (p < 0 || !(d >= 0) || t.phase !== 'live') continue;
          if (name === 'climbTo') {
            // the backer he climbs to is the play's own pick of the man he goes after: the next
            // man the play sends him after (his `target` changing), inside two seconds, is the
            // one it picked, unless the play picked again first. One who stays on the man he
            // has never climbs: nothing to hold the pick to
            // (once a man is wrapping the runner up, the play is over and nobody is left to
            // climb to: a block picked then is no pick of the climb)
            const wrap = (tt) =>
              [...tt.men.values()].some((m) => /^(tackle|pile)/.test(m.move ?? ''));
            if (wrap(t)) continue;
            const had0 = t.men.get(p)?.target ?? -1;
            let to = -1,
              again = false;
            for (let k2 = t.k + 1; k2 <= t.k + 2 * HZ && to < 0 && !again; k2++) {
              const tt = tick(k2);
              if (!tt || tt.phase !== 'live' || wrap(tt)) break;
              again = tt.c.some((r) => r[1] === 'climbTo' && slot(r[3]?.[1]) === p);
              const tg = tt.men.get(p)?.target ?? -1;
              if (tg >= 0 && tg !== had0) to = tg;
            }
            // (the man he goes after next is a climb only if he lined up off the line, where a
            // climb goes: a man of the line who came into his gap is the block his rule takes
            // first, `pickBlock`, not a pick of the climb)
            const lined = to >= 0 ? tick(t.k)?.men.get(to)?.lined : null;
            if (to >= 0 && to !== d && lined && relX(t, lined[0]) < keyLine) continue;
            if (to < 0 && had0 === d) to = d;
            if (to < 0) continue;
            add(kinds['climbTo the backer he climbs to'], sn, to === d ? 0 : 1, {
              ...ex,
              man: d,
              real: to,
            });
            continue;
          }
          const most = name === 'pickRusher' ? 1.5 : 2;
          // (a rush is on the passer in his pocket: once the ball is gone from it, thrown, handed
          // off or run with, nobody rushes him; a man not come by then has shown nothing)
          const pocket = (tt) =>
            name !== 'pickRusher' ||
            (!tt.scramble && (tt.state === 'snap' || (tt.state === 'held' && tt.holder === tt.qb)));
          if (!pocket(t)) continue;
          let yes = false,
            cut = false;
          for (let k2 = t.k; k2 <= t.k + most * HZ && !yes; k2++) {
            const tt = tick(k2);
            if (!tt) break;
            if (tt.phase !== 'live' || !pocket(tt)) {
              cut = true;
              break;
            }
            const m = tt.men.get(d);
            if (!m) break;
            yes =
              name === 'pickRusher'
                ? relX(tt, m.x) < 0 ||
                  tt.bl.some((e) => e.includes(d) && e.some((o) => sideOf(o) === 0))
                : tt.bl.some((e) => e.includes(d) && e.includes(p));
          }
          // (cut short, a man whose job was never the rush has shown he isn't coming; a rusher not
          // there yet has shown nothing)
          const job = t.men.get(d)?.cover?.kind;
          if (!yes && ((cut && job === 'rush') || (!cut && !tick(t.k + Math.round(most * HZ)))))
            continue;
          add(
            kinds[
              name === 'pickRusher'
                ? 'pickRusher the man he takes rushes'
                : 'climbTo the backer he climbs to'
            ],
            sn,
            1 - (yes ? 1 : 0),
            { ...ex, man: d, real: yes },
          );
        } else if (name === 'readCover') {
          const r = slot(args[0]);
          if (r < 0 || typeof out?.man !== 'boolean' || !(out.right >= 0)) continue;
          let man = false;
          for (const [o, m] of t.men)
            if (sideOf(o) === 1 && m.cover?.kind === 'man' && m.cover.on === r) man = true;
          // (the miss over the odds of one his reading gives: his reading's own misses are his)
          add(kinds['readCover man or zone'], sn, (out.man === man ? 0 : 1) - (1 - out.right), {
            ...ex,
            real: man,
          });
        } else if (name === 'aloneOdds') {
          // the throw he makes, as he starts it
          if (t.k !== W || R < 0) continue;
          const r = slot(args[0]);
          if (r < 0 || r !== t.intended || !(out >= 0)) continue;
          const c = caught.get(r);
          if (!c) continue;
          let touched = false,
            held = false;
          for (let j = at.get(R); j < T.length; j++) {
            const tt = T[j];
            if (tt.ev.some((e) => e[0] === 'deflect' || e[0] === 'interception')) touched = true;
            if (tt.state === 'held') {
              held = tt.holder === r;
              break;
            }
            if (tt.phase !== 'live' || (tt.state !== 'pass' && tt.state !== 'loose')) break;
          }
          if (touched) continue;
          add(kinds['aloneOdds an open man catches it'], sn, out - (held ? 1 : 0), {
            ...ex,
            real: held,
          });
        }
      }
    }
    // the run after the catch the throw he made was priced with, against the run after it
    if (W >= 0 && R >= 0) {
      const tw = tick(W),
        r = tw?.intended,
        kind = tick(R)?.thrownKind;
      // the window of the throw he made (`windowFor`, the kind thrown, thrown now), and the run
      // after the catch priced at that window: the best of its lanes (the way he would take it)
      // at its catch spot and time, not the best of the later throws he weighed
      let win = null;
      for (const c of tw?.c ?? [])
        if (
          c[1] === 'windowFor' &&
          c[3]?.[1] === '#' + r &&
          (c[3][3] === kind || (c[3][3] === null && c[4]?.kind === kind)) &&
          c[3][4] === 0 &&
          c[4]?.at
        ) {
          win = c[4].at;
          break;
        }
      let best = -Infinity,
        row = null;
      for (const c of win ? tw.c : [])
        if (
          c[1] === 'afterCatch' &&
          slot(c[3][0]) === r &&
          Number.isFinite(c[4]) &&
          c[4] > best &&
          // (the same spot to within a few centimetres, the same time to within a tick)
          Math.abs(c[3][3] - win[2]) <= 1 / HZ &&
          Math.hypot(c[3][1] - win[0], c[3][2] - win[1]) < 0.05
        ) {
          best = c[4];
          row = c;
        }
      const cg = caught.get(r);
      if (row && cg) {
        const ct = tick(cg[2]) ?? tick(cg[0]);
        if (ct && holds(ct, r)) {
          const end = runEnd(ct.k, r);
          if (end) {
            const real = (end.ball.x - ct.ball.x) * ct.attack;
            add(kinds['afterCatch yards after the catch (the throw made)'], sn, best - real, {
              snap: sn,
              tick: W,
              read: 'afterCatch',
              args: row[3].slice(0, 5),
              out: best,
              real,
            });
          }
        }
      }
    }
    // the edge's own call, and the defense's calls once the play shows them
    let edgeDone = false;
    for (const t of T) {
      if (!edgeDone && t.edgeBy >= 0 && t.meshBack >= 0 && t.phase === 'live') {
        edgeDone = true;
        const end = t.edgeBy,
          back = t.meshBack;
        let first = false;
        for (let k2 = t.k; k2 <= t.k + 2 * HZ; k2++) {
          const tt = tick(k2);
          if (!tt || tt.phase !== 'live') break;
          const b = tt.men.get(back),
            e = tt.men.get(end);
          if (!b || !e || relX(tt, b.x) > neutral || stopped(b)) break;
          if (dist(b, e) <= reach && !tt.bl.some((x) => x.includes(end))) {
            first = true;
            break;
          }
        }
        add(
          kinds['edgeRead the end first to the back'],
          sn,
          (t.edge === 'dive' ? 1 : 0) - (first ? 1 : 0),
          {
            snap: sn,
            tick: t.k,
            read: 'edgeRead',
            args: ['#' + end],
            out: t.edge,
            real: first,
          },
        );
      }
    }
    // run or pass: as the ball is thrown (pass), or as the man with it gets to the line (run)
    const show = R >= 0 ? tick(R) : over >= 0 ? tick(over) : null;
    if (show) {
      const run = R < 0;
      for (const [o, m] of show.men) {
        if (sideOf(o) !== 1 || (m.reads !== 'run' && m.reads !== 'pass')) continue;
        add(kinds['keyRead run or pass, once it shows'], sn, (m.reads === 'run') === run ? 0 : 1, {
          snap: sn,
          tick: show.k,
          read: 'keyRead',
          args: ['#' + o],
          out: m.reads,
          real: run ? 'run' : 'pass',
        });
      }
    }
    // the run's side, as the ball is handed off and a reaction on: the side the run is designed
    // to go (its aiming point), as his keys show it (a counter's step and pull read the way it is
    // meant to)
    const hand = T.find((t) => t.handedAt >= 0 && t.designed && t.phase === 'live');
    if (hand && Math.abs(hand.aimZ) > 1)
      for (const [o] of hand.men) {
        if (sideOf(o) !== 1) continue;
        const tt = tick(hand.handedAt + (react.get(o) ?? 0)),
          m = tt?.men.get(o);
        if (!m || !m.flow) continue;
        add(
          kinds['flowSeen the run side'],
          sn,
          Math.sign(m.flow) === Math.sign(hand.aimZ) ? 0 : 1,
          {
            snap: sn,
            tick: tt.k,
            read: 'flowSeen',
            args: ['#' + o],
            out: m.flow,
            real: Math.sign(hand.aimZ),
          },
        );
      }
  }
  /** The kick he swung, against the kick its rushers and cover read (`usualKick`). */
  function kickReads(T, sn) {
    let f = null,
      t0 = null;
    for (const t of T)
      if (t.state === 'kick' && t.flight) {
        f = t.flight;
        t0 = t;
        break;
      }
    if (!f || !t0.land) return;
    let read = null;
    for (const t of T) {
      if (t.k > f.start) break;
      for (const row of t.c)
        if (row[1] === 'usualKick' && row[4]?.end) read = { tick: t.k, out: row[4] };
    }
    if (!read) return;
    const hang = (f.arrive - f.start) / HZ,
      [lx, , lz] = read.out.end,
      l = Math.hypot(t0.land[0] - f.from[0], t0.land[1] - f.from[2]) || 1,
      ux = (t0.land[0] - f.from[0]) / l,
      uz = (t0.land[1] - f.from[2]) / l,
      ex = { snap: sn, tick: read.tick, read: 'usualKick', args: [], out: read.out };
    add(kinds['usualKick hang'], sn, read.out.ticks / HZ - hang, { ...ex, real: hang });
    split('usualKick landing', sn, lx, lz, t0.land[0], t0.land[1], ux, uz, {
      ...ex,
      real: t0.land,
    });
  }

  const rl = readline.createInterface({
    input: fs.createReadStream(file).pipe(zlib.createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const text of rl) {
    if (!text) continue;
    const l = JSON.parse(text);
    if (l.f) {
      f = l.f;
      I = Object.fromEntries(f.map((k, i) => [k, i]));
    }
    if (l.n || l.k <= lastK) {
      flushSnap();
      snap++;
    }
    lastK = l.k;
    if (l.n) {
      react = new Map(l.n.map((b, i) => [l.m[i][I.slot], b.react ?? 0]));
      build = new Map(
        l.n.map((b, i) => [
          l.m[i][I.slot],
          {
            side: b.side,
            arm: b.arm ?? 0,
            height: b.height,
            radius: b.radius ?? 0,
            top: b.top ?? 0,
          },
        ]),
      );
    }
    const st = l.st,
      men = new Map();
    for (const r of l.m)
      men.set(r[I.slot], {
        x: r[I.x],
        z: r[I.z],
        down: !!r[I.down],
        vx: r[I.vx],
        vz: r[I.vz],
        move: r[I.move],
        cursor: r[I.cursor] ?? 0,
        cool: r[I.cool] ?? -1,
        partner: r[I.partner] ?? -1,
        beat: Array.isArray(r[I.beat]) ? r[I.beat].length : 0,
        reads: r[I.reads] ?? null,
        target: r[I.target] ?? -1,
        lined: r[I.lined] ?? null,
        flow: r[I.flow] ?? 0,
        cover: r[I.cover] && typeof r[I.cover] === 'object' ? r[I.cover] : null,
      });
    ticks.push({
      k: l.k,
      phase: st.phase,
      state: st.ball?.state,
      holder: st.ball?.holder,
      qb: st.qbSlot,
      intended: st.intended,
      catchTick: st.catchTick,
      thrownKind: st.thrownKind,
      // the men the offense sees rushing (the book's `sh`: the engine's `shown` rush flag)
      rushing: new Set((l.sh ?? []).flatMap((v, i) => (v > 0.5 ? [i] : []))),
      ball: { x: st.ball?.x, y: st.ball?.y, z: st.ball?.z },
      flight: st.ball?.flight
        ? {
            from: st.ball.flight.from,
            start: st.ball.flight.start,
            arrive: st.ball.flight.arrive,
            v: st.ball.flight.v,
          }
        : null,
      land: Number.isFinite(st.ball?.landX) ? [st.ball.landX, st.ball.landZ] : null,
      kickAt: st.kick?.at ?? -1,
      kickKind: st.kick?.kind ?? null,
      returner: st.kick?.returner ?? -1,
      fair: !!st.kick?.fair,
      los: st.los,
      attack: st.attack,
      across: st.across,
      hash: st.hash,
      poss: st.poss,
      toGain: st.toGain,
      meshBack: st.meshBack,
      edge: st.edge,
      edgeBy: st.edgeBy,
      handedTo: st.handedTo,
      pitchTo: st.pitchTo,
      tackles: st.tackles ?? [],
      scramble: !!st.scramble,
      aimZ: st.aim?.z ?? 0,
      designed: !!st.designed,
      handedAt: st.handedAt ?? -1,
      bl: l.bl ?? [],
      ev: l.ev ?? [],
      snapTicks: ticks,
      men,
      c: l.c ?? [],
    });
  }
  flushSnap();

  const report = [],
    failing = [];
  for (const [kind, t] of Object.entries(kinds)) {
    const s = summary(t),
      u = unit[kind] ?? 'yd',
      margin =
        u === 's'
          ? TIME_MARGIN
          : u === 'rate'
            ? RATE_MARGIN
            : u === 'gain'
              ? GAIN_MARGIN
              : u === 'call'
                ? CALL_MARGIN
                : SPOT_MARGIN,
      fails = s.snaps >= LEAST && Math.abs(s.miss) > margin && Math.abs(s.miss) > SURE * s.se;
    const row = { kind, unit: u, margin, ...s, fails };
    report.push(row);
    if (fails) failing.push(row);
  }
  return { report, failing };
}

/** The report as lines: each kind's count, its miss against its margin, and a failing kind's
 *  worst ticks. */
function lines({ report }) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const out = [];
  for (const k of report) {
    out.push(
      `${k.fails ? 'FAIL' : 'ok  '} ${k.kind}: ${k.n} reads over ${k.snaps} snaps, mean miss ` +
        `${r2(k.miss)} ${k.unit} (±${r2(k.se)}, margin ${k.margin}), rms ${r2(k.rms)}`,
    );
    if (k.fails)
      for (const w of k.worst)
        out.push(
          `     snap ${w.snap} tick ${w.tick} ${w.read}(${JSON.stringify(w.args)}) -> ` +
            `${JSON.stringify(w.out)}; real ${JSON.stringify(w.real)}`,
        );
  }
  return out;
}

module.exports = { mismatch, lines };
