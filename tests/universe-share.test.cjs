// Universe copies between players' devices (lib/dynasty/universe-share.ts): a device that needs
// the league's universe gets it from a device that has it, through a stand-in for the universe
// room (worker/universe-share.ts) that pairs devices and passes messages on, storing nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const S = require('../' + dir + '/universe-share.js');
const U = require('../' + dir + '/universe.js');

/** The room as the Durable Object runs it: pairs each waiting device with one that has the file. */
function room() {
  const devices = [];
  let n = 0;
  const deliver = (d, text) => setImmediate(() => d.open && d.ws.onmessage?.({ data: text }));
  const pair = () => {
    for (const need of devices.filter((d) => !d.have && !d.peer)) {
      const seed = devices.find((d) => d.have);
      if (!seed) {
        deliver(need, JSON.stringify({ t: 'wait' }));
        continue;
      }
      need.peer = seed.id;
      deliver(need, JSON.stringify({ t: 'pair', peer: seed.id }));
      deliver(seed, JSON.stringify({ t: 'pair', peer: need.id }));
    }
  };
  const self = {
    relayed: 0,
    open(url) {
      const have = new URL(url).searchParams.get('have') === '1',
        d = { id: 'd' + ++n, have, open: true };
      d.ws = {
        readyState: 1,
        bufferedAmount: 0,
        onopen: null,
        onmessage: null,
        onclose: null,
        send(text) {
          if (text === 'ping' || !d.open) return;
          const target = devices.find((x) => x.id === JSON.parse(text).to);
          self.relayed += text.length;
          if (target) deliver(target, d.id + '\n' + text);
        },
        close() {
          if (!d.open) return;
          d.open = false;
          d.ws.readyState = 3;
          devices.splice(devices.indexOf(d), 1);
          for (const x of devices)
            if (x.peer === d.id) {
              delete x.peer;
              deliver(x, JSON.stringify({ t: 'gone', peer: d.id }));
            }
          setImmediate(pair);
        },
      };
      devices.push(d);
      setImmediate(() => {
        d.ws.onopen?.({});
        pair();
      });
      return d.ws;
    },
  };
  return self;
}

const file = U.validateUniverse({
  format: 'cfb-dynasty-universe',
  year: 2026,
  name: 'Our league',
  schools: [{ id: 'Texas', name: 'Austin U' }],
  alignment: [{ name: 'North', tier: 'power', teams: ['Coral Gables', 'Texas'] }],
});
const key = U.fileKey(file),
  where = { league: 'lg-00000000000000000000' },
  url = (have) => 'wss://game.test/api/universe-share/live?have=' + (have ? '1' : '0');

test('a device copies the league universe from a member’s device that comes online', async () => {
  const r = room(),
    seen = [];
  const copy = S.copyUniverse(where, key, (s) => seen.push(s.state), r.open, url(false));
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(seen, ['waiting'], 'nobody with the file is online yet');
  const seed = new S.UniverseSeed(where, file, r.open, url(true));
  const got = await copy.done;
  seed.close();
  assert.deepEqual(got, file);
  assert.equal(U.fileKey(got), key);
  assert.ok(seen.includes('copying'));
  assert.ok(r.relayed > 0, 'without a direct link the copy passes through the room');
});

test('a copy that doesn’t match the league’s fingerprint is refused', async () => {
  const r = room(),
    other = U.validateUniverse({ ...file, name: 'Something else' });
  const seed = new S.UniverseSeed(where, other, r.open, url(true));
  const copy = S.copyUniverse(where, key, () => {}, r.open, url(false));
  await assert.rejects(copy.done, /didn’t match/);
  seed.close();
});

test('a sender that pushes more than a universe may hold is cut off', async () => {
  const r = room(),
    copy = S.copyUniverse(where, key, () => {}, r.open, url(false)),
    liar = r.open(url(true)),
    chunk = Buffer.alloc(900_000).toString('base64');
  liar.onmessage = ({ data }) => {
    const msg = JSON.parse(String(data).split('\n').pop());
    if (msg.t !== 'pair') return;
    // promises a small file, then keeps sending
    liar.send(JSON.stringify({ to: msg.peer, t: 'meta', size: 1000 }));
    for (let i = 0; i < 3; i++) liar.send(JSON.stringify({ to: msg.peer, t: 'chunk', d: chunk }));
  };
  await assert.rejects(copy.done, /bigger than the game accepts/);
  liar.close();
});

test('a shared universe can’t carry code: unsafe logos and special keys are refused', () => {
  const svg = (body) => 'data:image/svg+xml;base64,' + Buffer.from(body).toString('base64'),
    withLogo = (logo) => () =>
      U.validateUniverse({ ...file, schools: [{ id: 'Texas', name: 'Austin U', logo }] });
  for (const logo of [
    svg('<svg><script>alert(1)</script></svg>'),
    svg('<svg onload="alert(1)"></svg>'),
    svg('<svg><image href="https://tracker.test/p.png"/></svg>'),
    'javascript:alert(1)',
    'https://a.test/x.png");background:url(https://b.test',
    'data:image/png;base64,abc"<x',
  ])
    assert.throws(withLogo(logo), /logo must be an image/, logo.slice(0, 40));
  assert.doesNotThrow(withLogo(svg('<svg viewBox="0 0 4 4"><circle r="2" fill="url(#g)"/></svg>')));
  assert.doesNotThrow(withLogo('https://logos.test/texas.png'));
  assert.throws(
    () =>
      U.parseUniverse(
        '{"format":"cfb-dynasty-universe","name":"x","schools":[],"__proto__":{"admin":true}}',
      ),
    /doesn’t accept/,
  );
});

test('when the sending device leaves, the copy comes from another member', async () => {
  const r = room(),
    seen = [];
  // a device that has the file but drops off before sending anything
  const gone = r.open(url(true));
  const copy = S.copyUniverse(where, key, (s) => seen.push(s.state), r.open, url(false));
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(seen.at(-1), 'copying');
  gone.close();
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(seen.at(-1), 'waiting');
  const seed = new S.UniverseSeed(where, file, r.open, url(true));
  assert.deepEqual(await copy.done, file);
  seed.close();
});
