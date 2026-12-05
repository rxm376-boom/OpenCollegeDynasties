// The numbers a football test run reads out of the snaps its own tests play (the whole game,
// the playbook pass): no measuring run of its own. Written to the system temp folder as
// cfb-readout/<name>.txt for the loop's report; nothing here asserts.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');

const PASSES = ['completion', 'incomplete', 'interception'],
  CARRIES = ['run', 'rush'];

/** The field goals (not the tries) that went one way: the kick's own event says which. */
const kicks = (snaps, t) =>
  snaps.filter(
    ({ event: e, events = [] }) => e?.type === 'field-goal' && events.some((x) => x.t === t),
  ).length;
/** What the staffs did on fourth down (a scrimmage down: no try or kick play), and how many
 *  onside kicks. */
function fourths(snaps) {
  const out = { punt: 0, kick: 0, go: 0, made: 0 };
  let onside = 0;
  for (const { event: e } of snaps) {
    if (!e) continue;
    if (e.offenseCall.startsWith('onside')) onside++;
    if (e.down !== 4 || e.type === 'kickoff' || e.type === 'onside' || e.type === 'try') continue;
    if (e.offenseCall.startsWith('punt')) out.punt++;
    else if (e.offenseCall === 'field-goal') out.kick++;
    else {
      out.go++;
      if (e.afterPossession === e.offense) out.made++;
    }
  }
  return `fourth downs: punted ${out.punt}, kicked ${out.kick}, went for it ${out.go} (made ${out.made}); onside kicks ${onside}`;
}

/** What the field looked like at a throw, a catch, a sack or a scramble (`look`, called by the test's loop
 *  as the engine stamps it): the seconds since the snap, how near the nearest rusher was to
 *  the passer and how many were within two yards, how far down the field the ball was going,
 *  and how open the man was (the nearest defender to him), in yards. */
function look(e, ev, snapTick) {
  const s = e.s,
    by = ev.t === 'throw' ? ev.from : ev.by,
    qb = s.players[ev.t === 'sack' ? ev.on : by],
    man = ev.t === 'throw' ? s.players[ev.target] : ev.t === 'catch' ? s.players[ev.by] : null,
    them = s.players.filter((p) => qb && p.side !== qb.side && !p.down),
    gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
    near = (to) => (to && them.length ? Math.min(...them.map((d) => gap(d, to))) : NaN),
    at = ((ev.tick - snapTick) / 60).toFixed(2),
    f = (x) => (Number.isFinite(x) ? x.toFixed(1) : '-');
  if (ev.t === 'throw') {
    const deep = man ? (man.x - s.los) * s.attack : NaN;
    // the man nearest the line from the passer to the target, short of the target
    let lane = NaN,
      by = '-';
    if (man && qb) {
      const lx = man.x - qb.x,
        lz = man.z - qb.z,
        l2 = lx * lx + lz * lz || 1;
      for (const d of them) {
        const u = ((d.x - qb.x) * lx + (d.z - qb.z) * lz) / l2;
        if (u <= 0 || u >= 1) continue;
        const off = Math.hypot(qb.x + u * lx - d.x, qb.z + u * lz - d.z);
        if (!(off >= lane)) [lane, by] = [off, `${d.position} ${f(u * Math.sqrt(l2))} out`];
      }
    }
    return `${at}s throw${ev.target < 0 ? ' away' : ''}: rush ${f(near(qb))} (${
      them.filter((d) => gap(d, qb) < 2).length
    } within 2), to ${man ? man.position : '-'} ${f(deep)} deep, open by ${f(near(man))}, lane ${f(lane)} (${by}), ${s.thrownKind ?? '-'}${qb ? `; ${lineDepth(e, qb)}` : ''}`;
  }
  if (ev.t === 'catch') return `${at}s catch: open by ${f(near(man))}`;
  if (ev.t === 'interception') {
    const p = s.players[ev.by],
      t = s.target >= 0 ? s.players[s.target] : null;
    return `${at}s pick: ${p ? p.position : '-'}, ${t && p ? f(gap(p, t)) : '-'} from the target, ${
      t ? f((t.x - s.ball.x) * s.attack) : '-'
    } short of him`;
  }
  // the first tick a rusher on his feet is within two yards of the passer with the ball in his
  // hands: the pocket gone
  if (ev.t === 'pocket')
    return `${at}s pocket gone: ${them.find((d) => gap(d, qb) < 2)?.position ?? '-'} on him`;
  if (ev.t === 'scramble') {
    // the passer takes off: how near the rush was, whether he was through his reads, the
    // yards his legs saw and the best throw he had weighed (in his eyes, as yards of field), and
    // the rush as he felt it: when he had a man even money on him, and each rusher's clock (his
    // legs to the passer, his block's first try, how often and its odds, the pile's collapse)
    const best = s.eyed.reduce((b, w, k) => (s.eyedAt[k] >= 0 && w > b ? w : b), -Infinity),
      close = them.reduce((b, d) => (!b || gap(d, qb) < gap(b, qb) ? d : b), null),
      // (only the clock he already worked out this tick: working it out here would move the play)
      clock = qb && e.clockTick >= s.tick - 1 && e.clockState === s && e.clockOf ? e.clockOf : [],
      felt = clock
        .map((r) => {
          const d = s.players[r.slot],
            b = r.block;
          return `${d.position} ${f(gap(d, qb))} off, legs ${f(r.legs)}${
            b ? `, block ${f(b.first)}/${f(b.every)}@${(b.odds * 100).toFixed(0)}%` : ', free'
          }${Number.isFinite(r.collapse) ? `, pile in ${f(r.collapse)} at ${Math.round(r.pile * 100)}%` : ''}`;
        })
        .join('; ');
    return `${at}s scramble: rush ${f(near(qb))} (${
      them.filter((d) => gap(d, qb) < 2).length
    } within 2; nearest ${close ? `${close.position}, ${status(e, close)}` : '-'}), reads ${
      s.look >= s.reads.length ? 'done' : `${s.look}/${s.reads.length}`
    }, legs saw ${f(s.legs.room)}, best throw ${f(best)}; felt on him in ${f(
      clock.length ? e.onHimBy(clock) : NaN,
    )} (lead ${f(qb ? e.lead(qb) : NaN)}): ${felt}`;
  }
  const sacker = s.players[ev.by];
  return `${at}s sack by ${sacker ? `${sacker.position} (${status(e, sacker)})` : '-'}; ${qb ? lineDepth(e, qb) : '-'}`;
}

/** `snaps`: each snap's result event and its engine events; `ticks`: ms each engine step took;
 *  `worst`: where the slowest of them was. */
/** One snap of the play-by-play: its clock, score, down and spot, both calls, what the engine
 *  stamped (counts by kind) and the call's text. */
function playLine(i, e, events = [], looks = []) {
  if (!e) return `${i}`;
  const clock = (c) => `${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}`,
    kinds = {};
  for (const x of events) kinds[x.t] = (kinds[x.t] ?? 0) + 1;
  return [
    i,
    `Q${e.quarter} ${clock(e.clock)}`,
    `${e.homeScore}-${e.awayScore}`,
    // (a kickoff has no down: the down and distance the match holds are the last snap's)
    /^(kickoff|onside)/.test(e.offenseCall)
      ? `kickoff to ${e.offense}`
      : `${e.offense} ${e.down}&${e.distance} at ${e.spot}`,
    `${e.offenseCall} v ${e.defenseCall}`,
    `${e.type} ${e.gain ?? 0}`,
    Object.entries(kinds)
      .filter(([t]) => !['snap', 'block', 'move'].includes(t))
      .map(([t, k]) => (k > 1 ? `${t}x${k}` : t))
      .join(' '),
    e.text,
    ...looks,
  ].join(' | ');
}
module.exports = function readout(name, snaps, ticks = [], worst = null) {
  const n = {},
    gains = {},
    moves = {};
  let missed = 0,
    tackles = 0;
  for (const { event, events = [] } of snaps) {
    if (!event) continue;
    n[event.type] = (n[event.type] ?? 0) + 1;
    (gains[event.type] ??= []).push(event.gain ?? 0);
    for (const e of events) {
      if (e.t === 'missed-tackle') missed++;
      if (e.t === 'tackle') tackles++;
      if (e.t === 'carrier-move') moves[e.move] = (moves[e.move] ?? 0) + 1;
    }
  }
  const c = (t) => n[t] ?? 0,
    pass = PASSES.reduce((a, t) => a + c(t), 0),
    drop = pass + c('sack') + c('scramble'),
    runs = CARRIES.flatMap((t) => gains[t] ?? []).sort((a, b) => a - b),
    share = (k, of) => (of ? `${((100 * k) / of).toFixed(1)}%` : '-'),
    caught = gains.completion ?? [],
    lines = [
      `snaps ${snaps.length}: ${Object.entries(n)
        .map(([t, k]) => `${t} ${k}`)
        .join(', ')}`,
      `completion ${share(c('completion'), pass)} (${c('completion')}/${pass}), yards per completion ${
        caught.length ? (caught.reduce((a, b) => a + b, 0) / caught.length).toFixed(1) : '-'
      }, interceptions ${share(c('interception'), pass)}`,
      `sacks per dropback ${share(c('sack'), drop)} (${c('sack')}/${drop}), scrambles ${c('scramble')}`,
      runs.length
        ? `carries ${runs.length}: per carry ${(runs.reduce((a, b) => a + b, 0) / runs.length).toFixed(2)}, median ${
            runs[runs.length >> 1]
          }, loss ${share(runs.filter((g) => g < 0).length, runs.length)}, no gain ${share(
            runs.filter((g) => g === 0).length,
            runs.length,
          )}, 10+ ${share(runs.filter((g) => g >= 10).length, runs.length)}, 20+ ${share(
            runs.filter((g) => g >= 20).length,
            runs.length,
          )}`
        : 'carries 0',
      `field goals ${kicks(snaps, 'kick-good')} made, ${kicks(snaps, 'kick-missed')} missed`,
      fourths(snaps),
      `missed tackles ${missed} of ${missed + tackles}; carrier moves ${Object.entries(moves)
        .map(([m, k]) => `${m} ${k}`)
        .join(', ')}`,
    ];
  // each sack and each carry for a loss: whose tackle it was, whether anyone ever blocked him
  // (unblocked), got hands on him and lost him (shed), or neither, and how long after the snap
  const why = (pick) => {
    const out = { unblocked: 0, shed: 0, held: 0 },
      secs = [];
    for (const { event, events = [] } of snaps) {
      if (!event || !pick(event)) continue;
      const tk = [...events]
          .reverse()
          .find((e) => e.t === 'tackle' || e.t === 'sack' || e.t === 'big-hit'),
        sn = events.find((e) => e.t === 'snap');
      if (!tk) continue;
      const by = tk.by,
        blocked = events.some((e) => e.t === 'block' && e.on === by),
        shed = events.some((e) => e.t === 'shed' && e.by === by);
      out[!blocked ? 'unblocked' : shed ? 'shed' : 'held']++;
      if (sn) secs.push((tk.tick - sn.tick) / 60);
    }
    secs.sort((a, b) => a - b);
    return `unblocked ${out.unblocked}, shed his block ${out.shed}, blocked and not shed ${out.held}${
      secs.length ? `; seconds after the snap: median ${secs[secs.length >> 1].toFixed(2)}` : ''
    }`;
  };
  lines.push(`sacks by: ${why((e) => e.type === 'sack')}`);
  lines.push(`carries for a loss by: ${why((e) => CARRIES.includes(e.type) && (e.gain ?? 0) < 0)}`);
  if (ticks.length) {
    const t = [...ticks].sort((a, b) => a - b),
      q = (f) => t[Math.min(t.length - 1, Math.floor(t.length * f))].toFixed(2);
    lines.push(
      `frame ${t.length} ticks: mean ${(t.reduce((a, b) => a + b, 0) / t.length).toFixed(3)} ms, p99 ${q(
        0.99,
      )}, p99.9 ${q(0.999)}, worst ${t[t.length - 1].toFixed(1)}`,
    );
    if (worst) lines.push(`worst tick: ${JSON.stringify(worst)}`);
  }
  // the whole play-by-play beside it, so every question about the run is answered from it: each
  // snap's clock, score, down and spot, both calls, what the engine stamped (counts by kind) and
  // the call's text
  const plays = snaps.map(({ event, events = [], looks = [] }, i) =>
    playLine(i, event, events, looks),
  );
  const dir = path.join(os.tmpdir(), 'cfb-readout');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.txt`), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, `${name}-plays.txt`), plays.join('\n') + '\n');
};
module.exports.look = look;
/** The play-by-play as the game is played, a snap at a time, so a long run is never watched
 *  blind: `<name>-live.txt` in the readout folder, started afresh at snap 0, each line also
 *  printed. */
module.exports.live = function live(name, i, event, events, looks, e = null) {
  const dir = path.join(os.tmpdir(), 'cfb-readout'),
    file = path.join(dir, `${name}-live.txt`),
    line = playLine(i, event, events, looks) + (e ? '\n' + onField(name, i, e, events) : '');
  fs.mkdirSync(dir, { recursive: true });
  if (i === 0) fs.writeFileSync(file, '');
  fs.appendFileSync(file, line + '\n');
  process.stdout.write(`[play] ${line}\n`);
};
/** Who was on the field each snap (`e`, the engine as the snap ended), side by side: each man's
 *  spot, name and energy at the whistle (and its change since his last snap), what the engine
 *  stamped him doing, and who came on and went off since that side's last snap. */
const lastOn = new Map();
function onField(name, i, e, events) {
  const s = e.s,
    did = new Map();
  for (const x of events)
    for (const k of ['by', 'from', 'on', 'to', 'target']) {
      const slot = x[k];
      if (typeof slot !== 'number' || slot < 0 || !s.players[slot]) continue;
      const id = s.players[slot].id,
        l = did.get(id) ?? {};
      const t = x.t === 'carrier-move' ? x.move : x.t;
      if (t === 'snap' || t === 'block' || t === 'move') continue;
      l[t] = (l[t] ?? 0) + 1;
      did.set(id, l);
    }
  const key = (school) => `${name}:${school}`;
  if (i === 0) for (const k of [...lastOn.keys()]) if (k.startsWith(`${name}:`)) lastOn.delete(k);
  const out = [];
  for (const school of [...new Set(s.players.map((p) => p.school))]) {
    const men = s.players.filter((p) => p.school === school),
      was = lastOn.get(key(school)) ?? new Map(),
      now = new Map(men.map((p) => [p.id, { name: p.name, spot: p.spot, energy: p.energy }]));
    const on = men.filter((p) => !was.has(p.id)),
      off = [...was.entries()].filter(([id]) => !now.has(id));
    const row = men
      .map((p) => {
        const w = was.get(p.id),
          change = w ? Math.round((p.energy - w.energy) * 100) : null,
          acts = Object.entries(did.get(p.id) ?? {})
            .map(([t, k]) => (k > 1 ? `${t}x${k}` : t))
            .join(',');
        return `${p.spot} ${p.name} ${Math.round(p.energy * 100)}%${
          change !== null && change !== 0 ? `(${change > 0 ? '+' : ''}${change})` : ''
        }${acts ? ` [${acts}]` : ''}`;
      })
      .join('; ');
    out.push(
      `    ${school}${men[0]?.side === s.poss ? ' (ball)' : ''}: ${row}` +
        (was.size
          ? `\n      subs in: ${on.map((p) => `${p.spot} ${p.name}`).join(', ') || '-'}; out: ${
              off.map(([, w]) => `${w.spot} ${w.name} ${Math.round(w.energy * 100)}%`).join(', ') ||
              '-'
            }`
          : ''),
    );
    lastOn.set(key(school), now);
  }
  return out.join('\n');
}
/** The passer's side of a snap as it goes (`watch`, called each tick by the test's loop): the
 *  looks for the tick the pocket goes and the tick he takes off for the line. */
const LINE = ['LT', 'LG', 'C', 'RG', 'RT'];
/** A defender's state as a look gives it: in a block (on whom), round the men he beat, or never
 *  blocked. */
function status(e, d) {
  const s = e.s,
    blk = e.blockOf(d),
    pos = (k) => s.players[k]?.spot ?? s.players[k]?.position ?? '-';
  if (blk) {
    const on = blk.members.filter((m) => m.side !== d.side).map((m) => pos(m.slot));
    return `in a block on ${on.join('+') || '-'}`;
  }
  if (d.beat && d.beat.length) return `beat ${d.beat.map(pos).join('+')}`;
  return 'unblocked';
}
/** Each offensive lineman's depth behind the line (yards) and the passer's: how far the line has
 *  been walked back. */
function lineDepth(e, qb) {
  const s = e.s,
    back = (p) => ((s.los - p.x) * s.attack).toFixed(1),
    line = LINE.map((k) => s.players.find((p) => p.side === qb.side && p.spot === k))
      .filter(Boolean)
      .map((p) => `${p.spot} ${back(p)}`);
  return `line back ${line.join(', ')}; QB ${back(qb)}`;
}
/** The passer's and the carrier's side of a snap as it goes (`watch`, called each tick by the
 *  test's loop): the tick the pocket goes (who, how he got there, how far the line was walked
 *  back), the line at one and two seconds, the tick the passer takes off for the line, and a
 *  carrier's first contact (when, where, by whom and how that man got there). */
module.exports.watch = function watch(e, w, snapTick, looks) {
  const s = e.s;
  if (!s || s.qbSlot < 0 || s.snap < 0 || s.tick < snapTick || !snapTick) return;
  const qb = s.players[s.qbSlot],
    at = ((s.tick - snapTick) / 60).toFixed(2),
    gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z),
    dropping =
      s.ball.holder === s.qbSlot &&
      s.kind !== 'kneel' &&
      s.kind !== 'spike' &&
      (qb.x - s.los) * s.attack < 0;
  if (dropping && !w.ran) {
    for (const mark of [60, 120])
      if (s.tick - snapTick === mark) looks.push(`${at}s ${lineDepth(e, qb)}`);
    if (!w.pocket) {
      const on = s.players.filter((d) => d.side !== qb.side && !d.down && gap(d, qb) < 2);
      if (on.length) {
        w.pocket = true;
        looks.push(
          `${at}s pocket gone: ${on
            .map((d) => `${d.position} ${gap(d, qb).toFixed(1)} off (${status(e, d)})`)
            .join(', ')}; ${lineDepth(e, qb)}`,
        );
      }
    }
  }
  if (!w.ran && (s.scramble || s.takeoff != null)) {
    w.ran = true;
    looks.push(look(e, { t: 'scramble', tick: s.tick, by: s.qbSlot }, snapTick));
  }
  // a carrier's first contact: a man on his feet within his arms' reach of him
  const ci = e.carrier();
  if (!w.contact && ci >= 0 && s.ball.holder === ci && (ci !== s.qbSlot || !dropping)) {
    const c = s.players[ci],
      d = s.players.find(
        (o) => o.side !== c.side && !o.down && gap(o, c) < o.arm + o.radius + c.radius,
      );
    if (d) {
      w.contact = true;
      looks.push(
        `${at}s first contact: ${c.position} ${((c.x - s.los) * s.attack).toFixed(1)} past the line, by ${
          d.position
        } (${status(e, d)})`,
      );
    }
  }
};
