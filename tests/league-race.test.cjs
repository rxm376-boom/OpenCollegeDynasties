// A member's change that races the league to later steps (lib/dynasty/league-race.ts): it lands
// on the newest step with no error, however many steps ran, or is dropped quietly.
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const { settleChange } = require('../' + dir + '/league-race.js');

/** A league that runs `advances` more steps on its own while the member's change is in flight. */
function league(advances, fits = () => true) {
  const L = { revision: 5, shown: 5, advancing: false, queued: [], advances };
  return {
    L,
    run: () =>
      settleChange({
        current: () => ({ view: { step: L.shown }, revision: L.shown, advancing: L.advancing }),
        act: async (view) => {
          if (!fits(view.step)) throw Error('That choice no longer applies.');
          return { step: view.step, chose: true };
        },
        queue: async (revision) => {
          if (L.advances > 0) {
            L.advances--;
            L.revision++;
          }
          if (revision !== L.revision)
            throw Object.assign(Error('The league moved on.'), { status: 409 });
          L.queued.push(revision);
        },
        refresh: async () => {
          L.shown = L.revision;
        },
        wait: async () => {},
      }),
  };
}

for (const n of [0, 1, 2, 3, 6])
  test(`a change made while the league advances ${n} time(s) lands on the newest step`, async () => {
    const { L, run } = league(n);
    const r = await run();
    assert.equal(r.queued, true);
    assert.deepEqual(L.queued, [5 + n], 'queued once, for the newest step');
    assert.deepEqual(r.view, { step: 5 + n, chose: true }, 'the view shows the newest step');
  });

test('a change that no longer fits the newest step is dropped without an error', async () => {
  const { L, run } = league(2, (step) => step === 5);
  const r = await run();
  assert.equal(r.queued, false);
  assert.deepEqual(L.queued, []);
  assert.deepEqual(r.view, { step: 6 }, 'the member sees the step that loaded');
});

test('a league that never settles drops the change quietly instead of erroring', async () => {
  const { L, run } = league(1000);
  const r = await run();
  assert.equal(r.queued, false);
  assert.ok(L.revision > 5);
});

test('a waiting step: the retry waits for it to finish, then applies', async () => {
  const L = { revision: 1, shown: 1, advancing: false, queued: [] };
  let first = true;
  const r = await settleChange({
    current: () => ({ view: { step: L.shown }, revision: L.shown, advancing: L.advancing }),
    act: async (v) => v,
    queue: async (rev) => {
      if (first) {
        first = false;
        L.advancing = true;
        throw Object.assign(Error('moved'), { status: 409 });
      }
      if (rev !== L.revision) throw Object.assign(Error('moved'), { status: 409 });
      L.queued.push(rev);
    },
    refresh: async () => {
      if (L.advancing && L.shown === L.revision) {
        // first reload sees the step still running; the next one sees it done
        L.revision++;
        return;
      }
      L.advancing = false;
      L.shown = L.revision;
    },
    wait: async () => {},
  });
  assert.equal(r.queued, true);
  assert.deepEqual(L.queued, [2]);
});

test('other errors still reach the member', async () => {
  await assert.rejects(
    settleChange({
      current: () => ({ view: {}, revision: 1, advancing: false }),
      act: async () => {
        throw Error('Not enough money.');
      },
      queue: async () => {},
      refresh: async () => {},
    }),
    /Not enough money/,
  );
});
