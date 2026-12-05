const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
const F = require(path.resolve(dir, 'live/football.js')),
  H = require(path.resolve(dir, 'live/hoops.js'));
const sports = [
  ['football', F.MOVES, F.BUTTON, F.ANCHORS],
  ['basketball', H.HOOPS_MOVES, H.HOOPS_BUTTON, H.ANCHORS],
];

for (const [sport, moves, buttons, anchors] of sports) {
  test(`${sport}: every paired move names a partner that starts, touches and ends with it`, () => {
    for (const [name, m] of Object.entries(moves)) {
      if (m.kind !== 'pair') continue;
      const partner = moves[m.partner];
      assert.ok(partner, `${name} pairs with ${m.partner}`);
      assert.equal(partner.ticks, m.ticks, `${name} and ${m.partner} start and end together`);
      assert.ok(m.align, `${name} says how the two line up`);
      for (const k of ['contact', 'transfer'])
        assert.equal(
          partner.markers?.[k],
          m.markers?.[k],
          `${name} and ${m.partner}: ${k} on one tick`,
        );
    }
  });

  test(`${sport}: motion data stays inside each move`, () => {
    for (const [name, m] of Object.entries(moves)) {
      const end = m.kind === 'loop' ? Infinity : m.ticks;
      for (const [k, t] of Object.entries(m.markers || {}))
        assert.ok(Number.isInteger(t) && t >= 0 && t <= end, `${name} ${k} at ${t}`);
      for (const [t, a] of m.ball || []) {
        assert.ok(t >= 0 && t <= end, `${name} ball at ${t}`);
        assert.ok(anchors[a], `${name} uses anchor ${a}`);
      }
      for (const r of m.reach || []) assert.ok(r.from <= r.to && r.from >= 0 && r.radius > 0, name);
      const [lo, hi] = m.rates;
      assert.ok(lo > 0 && lo <= 1 && hi >= 1, `${name} plays at rate 1`);
      if (m.hold) {
        assert.ok(m.hold[0] <= m.hold[1] && m.hold[1] <= end && m.holdMax > 0, `${name} hold`);
        if (m.markers?.release !== undefined)
          assert.ok(m.hold[1] < m.markers.release, `${name} holds before release`);
      }
      // (a move may be left while its cursor is short of cancelUntil, run.ts free: up to the
      // tick before the release at the latest)
      if (m.markers?.release !== undefined && m.cancelUntil > 0)
        assert.ok(
          m.cancelUntil <= m.markers.release,
          `${name}: can't cancel after the ball is gone`,
        );
      if (m.root !== 'stick') assert.equal(m.root.path[0][0], 0, `${name} travel starts at 0`);
    }
  });

  test(`${sport}: the ball sits at an anchor on every release and meets both hands on a transfer`, () => {
    const at = (m, tick) => (m.ball || []).find(([t]) => t === tick)?.[1];
    for (const [name, m] of Object.entries(moves)) {
      if (m.markers?.release !== undefined && m.ball)
        assert.ok(at(m, m.markers.release), `${name}: a keyframe on the release tick`);
      for (let i = 1; i < (m.ball || []).length; i++)
        assert.ok(m.ball[i][0] > m.ball[i - 1][0], `${name}: keyframes in order`);
      if (m.kind !== 'pair' || m.markers?.transfer === undefined) continue;
      const t = m.markers.transfer,
        partner = moves[m.partner],
        mine = anchors[at(m, t)],
        theirs = anchors[at(partner, t)];
      assert.ok(mine && theirs, `${name} and ${m.partner}: both hold an anchor at the transfer`);
      // the partner's anchor in this player's frame: his root at the offset, turned by `facing`
      const [of, , or] = m.align.offset,
        a = m.align.facing,
        [f, u, r] = theirs.at,
        there = [of + f * Math.cos(a) - r * Math.sin(a), u, or + f * Math.sin(a) + r * Math.cos(a)];
      const gap = Math.hypot(...mine.at.map((x, i) => x - there[i]));
      assert.ok(gap < 0.05, `${name}: the two anchors are ${gap.toFixed(2)} apart at the transfer`);
    }
  });

  test(`${sport}: every loop has a cycle, and every moving loop the speed it was made for`, () => {
    for (const [name, m] of Object.entries(moves)) {
      assert.ok(Number.isInteger(m.ticks) && m.ticks > 0, `${name} has a length`);
      if (m.kind !== 'loop' || m.cycleSpeed === undefined) continue;
      assert.ok(
        m.cycleSpeed > 0 && m.rates[0] < 1 && m.rates[1] > 1,
        `${name} covers a speed range`,
      );
    }
  });

  test(`${sport}: every button is its own bit`, () => {
    const bits = Object.values(buttons);
    assert.equal(new Set(bits).size, bits.length);
    for (const b of bits) assert.equal(b & (b - 1), 0);
  });
}
